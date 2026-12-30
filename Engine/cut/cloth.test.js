import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {WebGLAttributes} from 'three/src/renderers/webgl/WebGLAttributes.js'
import {createRider} from './rider.js'
import {Ride,exhibition} from './game.js'
import {contactStats,createContacts} from './contact.js'

function fixture(reduced=false,mobile=false) {
  const {root,pose}=createRider(T,reduced,null,mobile)
  const garments=[]
  root.traverse(m=>{
    if(!m.isSkinnedMesh)return
    const pos=m.geometry.attributes.position.array
    garments.push({pos,rest:pos.slice(),normal:m.geometry.attributes.normal.array})
  })
  const jacket=garments.find(m=>m.rest.some((v,i)=>i%3===1 && v>.5))
  return {root,pose,garments,jacket}
}

function peak(a,b,lo=-1,hi=1) {
  let max=0
  for(let i=0;i<a.length;i+=3) {
    if(b[i+1]<lo || b[i+1]>hi)continue
    max=Math.max(max,Math.hypot(a[i]-b[i],a[i+1]-b[i+1],a[i+2]-b[i+2]))
  }
  return max
}

test('phone cloth uploads every changed component in one span per attribute',t=>{
  const {root,pose}=createRider(T,false,null,true)
  const attrs=[],buffers=new Map()
  let bytes=0,calls=0
  // Exercise Three's real range merging and clearing with a CPU stand-in
  // for WebGL2. Compare the entire resulting buffer, including fixed seams.
  const gpu=WebGLAttributes({
    createBuffer(){return {}},bindBuffer(){},
    bufferData(_,array){buffers.set(array,array.slice())},
    bufferSubData(_,offset,array,first=0,count=array.length) {
      buffers.get(array).set(array.subarray(first,first+count),offset/array.BYTES_PER_ELEMENT)
      bytes+=count*array.BYTES_PER_ELEMENT
      calls++
    }
  })
  root.traverse(m=>{
    if(!m.isSkinnedMesh)return
    const {position,normal}=m.geometry.attributes
    attrs.push(position,normal)
  })
  const full=attrs.reduce((total,a)=>total+a.array.byteLength,0)
  function draw() {
    bytes=calls=0
    for(const a of attrs) {
      gpu.update(a)
      const copy=buffers.get(a.array)
      assert.ok(copy.every((v,i)=>v===a.array[i]))
    }
  }
  pose({time:0})
  draw()
  for(const time of [1,1.02,0]) {
    pose({time,tuck:.9})
    pose({time:time+1/60,tuck:.8})
    draw()
    assert.equal(calls,attrs.length)
    assert.ok(bytes>0 && bytes<full*.7)
  }
  t.diagnostic(`${bytes} of ${full} position and normal bytes/frame, ${calls} uploads`)
  pose({time:1/60,tuck:.8})
  draw()
  assert.equal(calls,0)
})

test('restoring force, velocity memory, pinned seams and replay resets',()=>{
  const {pose,jacket:{pos,rest}}=fixture()
  pose({time:2,speed:0,tape:[]})
  const still=pos.slice()
  pose({time:2,speed:16})
  const inflated=pos.slice()
  assert.ok(peak(inflated,still)>.012)
  assert.equal(peak(inflated,rest,.26,.36),0)
  pose({time:2+1/120,speed:0})
  // Taking away the airflow must not snap the cloth straight to rest.
  assert.ok(peak(pos,still)>.01)
  assert.ok(peak(pos,inflated)<.007)
  for(let i=2;i<=92;i++)pose({time:2+i/120,speed:0})
  assert.ok(peak(pos,still)<.005)
  pose({time:2,speed:16}) // backward seek
  assert.equal(peak(pos,inflated),0)
  pose({time:2,speed:16}) // paused
  assert.equal(peak(pos,inflated),0)
  pose({time:2,speed:0,tape:[]}) // a new run at the same cover timestamp
  assert.equal(peak(pos,still),0)
  pose({time:0,tape:[]})
  assert.equal(peak(pos,rest),0)
})

for(const reduced of [false,true]) {
  test('finite bounded cloth on a captured double flip, reduced='+reduced,()=>{
    const {root,pose,jacket,garments}=fixture(reduced)
    const run=new Ride(exhibition())
    const seen=new Set()
    let hem=0,hood=0
    for(let step=0;step<300;step++) {
      run.advance(1/30)
      root.position.set(run.lane,run.y,-run.distance)
      root.rotation.x=-run.worldPitch
      pose(run)
      if(step%7)continue
      for(const g of garments) {
        const displacement=peak(g.pos,g.rest)
        assert.ok(displacement<(g===jacket ? .057 : .024))
        assert.ok(g.normal.every(Number.isFinite))
        if(displacement>.004)seen.add(g)
      }
      hem=Math.max(hem,peak(jacket.pos,jacket.rest,-.1,.03))
      hood=Math.max(hood,peak(jacket.pos,jacket.rest,.42,.55))
    }
    assert.equal(seen.size,9)
    assert.ok(hem>.01 && hood>.01)
  })
}

test('30 Hz and 120 Hz displays produce comparable motion at the same times',()=>{
  const slow=fixture(),fast=fixture()
  const a=new Ride(exhibition()),b=new Ride(exhibition())
  let total=0
  for(let i=0;i<300;i++) {
    a.advance(1/30)
    slow.pose(a)
    for(let j=0;j<4;j++){b.advance(1/120);fast.pose(b)}
    total+=peak(slow.jacket.pos,fast.jacket.pos)
  }
  assert.ok(total/300<.006,'mean maximum displacement error '+total/300)
})

test('coincident opposing patches separate bilaterally, preserving tangential velocity',()=>{
  const root=new T.Group(),bone=new T.Bone(),skeleton=new T.Skeleton([bone])
  // One inward-moving contact sample from each of two opposed folds.
  function fold(sign) {
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute([sign*.125,0,0],3))
    g.setAttribute('skinIndex',new T.Uint16BufferAttribute([0,0,0,0],4))
    g.setAttribute('skinWeight',new T.Float32BufferAttribute([1,0,0,0],4))
    const mesh=new T.SkinnedMesh(g)
    mesh.position.x=-sign*.125
    root.add(mesh)
    mesh.bind(skeleton)
    const array=()=>new Float32Array(8)
    const panel={bone,localY:0,radius:.1,extension:.1,
      weights:[0,0,0,sign,0,1,0,1],d:array(),lift:array(),v:array(),vy:array()}
    panel.v[0]=1
    panel.vy[0]=.5
    return {mesh,panels:[panel]}
  }
  const folds=[fold(1),fold(-1)]
  const solver=createContacts(T,root,folds,false)
  solver.sample(true)
  for(let i=0;i<10;i++)solver.solve(1)
  const [a,b]=folds.map(f=>f.panels[0])
  // World-space X coordinates are d[0] and -d[0] respectively.
  assert.ok(-b.d[0]-a.d[0]>.035)
  assert.equal(a.d[0],b.d[0])
  for(const side of [a,b]) {
    assert.ok(side.v[0]>=0 && side.v[0]<.05)
    assert.equal(side.vy[0],.5)
    assert.equal(side.d[1],0)
  }
})

test('two-sided patch bounds preserve all contacts between moving folds',()=>{
  const root=new T.Group(),bones=[new T.Bone(),new T.Bone()]
  root.add(...bones)
  const skeleton=new T.Skeleton(bones)
  const pieces=bones.map((bone,side)=>{
    const g=new T.BufferGeometry(),positions=[],indices=[],skin=[],weights=[]
    for(let i=0;i<16;i++) {
      positions.push(i*.01+side*.18,0,0)
      indices.push(side,0,0,0)
      skin.push(1,0,0,0)
      weights.push(i*3,i>>1,(i%2)*.5,side?-1:1,0,1,0,1)
    }
    g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    g.setAttribute('skinIndex',new T.Uint16BufferAttribute(indices,4))
    g.setAttribute('skinWeight',new T.Float32BufferAttribute(skin,4))
    const mesh=new T.SkinnedMesh(g)
    root.add(mesh)
    mesh.bind(skeleton)
    const panel={bone,localY:0,radius:.1,weights,d:new Float32Array(8),lift:new Float32Array(8)}
    return {mesh,panels:[panel]}
  })
  const solver=createContacts(T,root,pieces,false), stats=contactStats(root)
  stats.enabled=false
  solver.sample(true)
  const [a,b]=pieces.map(p=>p.mesh.geometry.attributes.position)
  let from=0
  for(const to of [-.064,.08,-.018]) {
    bones[1].position.x=to
    root.updateMatrixWorld()
    solver.sample(false)
    for(const t of [.25,.5,.75,1]) {
      solver.solve(t)
      let hits=0,depth=0
      const gap=2*(.013+.052*.1)
      for(let i=0;i<a.count;i++)for(let j=0;j<b.count;j++) {
        const start=Math.fround(b.getX(j)+from),end=Math.fround(b.getX(j)+to)
        const d=Math.abs(a.getX(i)-Math.fround(start+(end-start)*t))
        if(d<gap){hits++;depth+=gap-d}
      }
      assert.equal(stats.contacts,hits)
      assert.ok(Math.abs(stats.depth-depth)<1e-8)
      assert.ok(stats.tests<a.count*b.count/2)
    }
    from=to
  }
})

// The detector sees the spring prediction *before* this tick's projection.
// Only corrections to the actual state in earlier ticks can improve it.
function measureContact(reduced,enabled,mobile) {
  const {root,pose,garments}=fixture(reduced,mobile)
  const stats=contactStats(root), ride=new Ride(exhibition())
  stats.enabled=enabled
  let depth=0,airDepth=0,maxTests=0,maxMovement=0,totalMovement=0,frames=0
  const panels=new Set()
  const begin=performance.now()
  for(let i=0;i<1200;i++) {
    ride.advance(1/120)
    root.position.set(ride.lane,ride.y,-ride.distance)
    root.rotation.x=-ride.worldPitch
    pose(ride)
    if(stats.contacts)frames++
    depth+=stats.depth
    if(ride.tuck>.35)airDepth+=stats.depth
    maxTests=Math.max(maxTests,stats.tests)
    stats.hitsByPanel.forEach((count,k)=>{if(count)panels.add(stats.names[k])})
    if(enabled) {
      // Consecutive displacements of the actual garment before skinning.
      let step=0
      for(const {pos,rest:prev} of garments) {
        for(let j=0;j<pos.length;j+=3) {
          const x=pos[j]-prev[j],y=pos[j+1]-prev[j+1],z=pos[j+2]-prev[j+2]
          step=Math.max(step,x*x+y*y+z*z)
        }
        prev.set(pos)
      }
      maxMovement=Math.max(maxMovement,Math.sqrt(step))
      totalMovement+=Math.sqrt(step)
    }
  }
  const ms=(performance.now()-begin)/1200
  return {frames,panels,depth,airDepth,maxTests,sites:stats.sites,maxMovement,mean:totalMovement/1200,ms}
}

for(const level of ['full','phone','software']) {
  test('self-contact reduces skinned panel overlap during the run and tuck, '+level,t=>{
    const reduced=level==='software',mobile=level==='phone'
    const off=measureContact(reduced,false,mobile),on=measureContact(reduced,true,mobile)
    assert.ok(on.frames>0 && on.panels.size>=4)
    assert.ok(on.depth<.9*off.depth && on.airDepth<off.airDepth)
    assert.ok(on.maxMovement<.022 && on.mean<.006)
    // Enforce peak narrow-phase work, independent of host/CI timing.
    assert.ok(on.maxTests<.15*on.sites*(on.sites-1)/2)
    t.diagnostic(`Overlap reduced by ${(100*(1-on.depth/off.depth)).toFixed(1)}%, `+
      `${(100*(1-on.airDepth/off.airDepth)).toFixed(1)}% in tuck, ${on.sites} sites, peak ${on.maxTests} candidate pairs, `+
      `${on.ms.toFixed(3)} ms/tick including rider, game and vertex checks`)
  })
}
