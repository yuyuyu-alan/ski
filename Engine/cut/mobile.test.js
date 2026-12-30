import test from 'node:test'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import * as T from 'three'
import {createRider} from './rider.js'
import {Ride,launch,exhibition,floor} from './game.js'
import {follow} from './camera.js'
import {silhouette} from './silhouette.js'
import {makeMocap,sampleMocap,sampleDouble} from './mocap.js'
import fit from './motion/wildcat/solve.json' with {type:'json'}
import keys from './motion/wildcat/sample.json' with {type:'json'}

test('video fit supplies the complete turn and board-space 3D joint targets',()=>{
  assert.equal(fit.fps,24)
  assert.equal(fit.xyz.length,99)
  assert.equal(keys.length,81)
  const m=makeMocap()
  for(let i=0;i<keys.length;i++){
    sampleMocap(m,i/(keys.length-1))
    assert.equal(m.turn,keys[i][0])
    assert.deepEqual(m.hip,keys[i].slice(3,6))
    assert.deepEqual(m.head,keys[i].slice(-3))
    assert.deepEqual(m.rightWrist,keys[i].slice(17,20))
    assert.ok(i===0||m.turn>keys[i-1][0])
  }
  assert.equal(m.turn,1)
  assert.equal(m.grip+m.tuck+m.weight,0)
  // The edit has speed changes. The offline filter removes local jitter
  // before the fit is sampled at 81 knots. Independently reconstruct the
  // expected channels at every shared time (7 input / 8 output frames).
  const filter=(a,sigma)=>{
    const radius=Math.round(4*sigma),w=[]
    for(let j=-radius;j<=radius;j++)w.push(Math.exp(-.5*(j/sigma)**2))
    const sum=w.reduce((v,x)=>v+x,0)
    return a.map((_,i)=>w.reduce((v,x,k)=>{
      const j=i+k-radius,mirror=j<0?-1-j:j>=a.length?2*a.length-1-j:j
      return v+x*a[mirror]
    },0)/sum)
  }
  const turn=filter(filter(fit.boardZYX.map(a=>a[0]),1.65),1.8)
  for(let k=0;k<=10;k++){
    const frame=fit.first+k*7
    sampleMocap(m,k/10)
    const u=(turn[frame]-turn[fit.first])/(turn[fit.contact]-turn[fit.first])
    assert.ok(Math.abs(m.turn-u)<1e-6)
    for(const [values,source] of [[m.hip,fit.xyz.map(p=>p[6])],[m.pelvis,fit.pelvisYZ],
       [m.neck,fit.neckZX],[m.rightElbow,fit.xyz.map(p=>p[9])],[m.leftElbow,fit.xyz.map(p=>p[10])]]){
      values.forEach((v,j)=>assert.ok(Math.abs(v-filter(source.map(a=>a[j]),1.65)[frame])<1.1e-6))
    }
  }
})

test('the trailing glove holds the toe edge throughout the linked revolutions',()=>{
  const {root,pose}=createRider(T,false,null,true)
  const board=root.getObjectByName('Board'), hand=root.getObjectByName('Left wrist')
  const inverse=new T.Matrix4(),tip=new T.Vector3()
  for(const linked of [false,true]){
    const tape=exhibition().slice(0,linked?2:1)
    if(!linked)tape[0].trick.compact=true
    const ride=new Ride(tape)
    let held=0
    for(let i=0;i<=245;i++){
      ride.advance(launch+i/120-ride.time)
      pose(ride)
      root.updateMatrixWorld(true)
      inverse.copy(board.matrixWorld).invert()
      // Centre of the curled fingertips, from gear/gloves.json in metres.
      tip.set(.036,-.164,0).applyMatrix4(hand.matrixWorld).applyMatrix4(inverse)
      if(tip.y<.225&&Math.abs(tip.z)<.17) {
        assert.ok(Math.abs(tip.x)<.18,'fingers must stay between the bindings')
      }
      if(ride.mocap.weight*ride.mocap.grip<.9999)continue
      held++
      assert.ok(Math.abs(tip.x)<.038)
      assert.ok(Math.abs(tip.y)<.03 && Math.abs(tip.z+.125)<.029)
    }
    assert.ok(held>=(linked?120:12))
  }
})

test('phone geometry stays light and the live shadow reacts to a tuck',()=>{
  const {root,pose}=createRider(T,false,null,true)
  let triangles=0
  root.traverse(m=>{if(m.isMesh)triangles+=m.geometry.index.count/3})
  assert.ok(triangles<33000)
  const shadow=silhouette(root,new T.Vector3(-1,.85,-.52).normalize())
  const ride=new Ride(exhibition())
  const pixels=shadow.map.image.data
  pose(ride)
  shadow.update()
  assert.ok(pixels.some(x=>x===255))
  const standing=pixels.slice()
  ride.advance(launch+.5)
  pose(ride)
  shadow.update()
  assert.notDeepEqual(pixels,standing)
  assert.ok(pixels.some(x=>x===255))
  assert.equal(shadow.map.version,2)
})

test('portrait camera retains both tips in play and replay, including a late flip',()=>{
  const {root,pose}=createRider(T,true), camera=new T.PerspectiveCamera()
  const deck=root.getObjectByName('Deck'), pos=deck.geometry.attributes.position
  const point=new T.Vector3()
  for(const tricks of [1,2,'late']) {
    const r=new Ride()
    r.steer(1)
    if(tricks!== 'late')r.flipNow()
    if(tricks===2)r.flipNow()
    r.advance(3.68)
    for(let i=0;i<185;i++){
      if(tricks==='late'&&!r.tricks.length&&r.time>5.72)r.flipNow()
      root.rotation.x=-r.worldPitch
      root.position.set(r.lane,r.y,-r.distance)
      pose(r)
      root.updateMatrixWorld(true)
      for(const mode of ['ride','replay']){
        follow(camera,390,844,r,mode)
        camera.updateMatrixWorld()
        for(let j=0;j<pos.count;j+=3){
          point.fromBufferAttribute(pos,j).applyMatrix4(deck.matrixWorld).project(camera)
          assert.ok(Math.abs(point.x)<.99 && Math.abs(point.y)<.99)
        }
      }
      r.advance(1/60)
    }
  }
})

test('reproject the 3D fit onto all the visible image observations',t=>{
  const path=new URL('./motion/wildcat/landmarks.csv',import.meta.url)
  const [header,...rows]=readFileSync(path,'utf8').trim().split(/\r?\n/)
  assert.deepEqual(header.split(',').slice(1),fit.joints)
  assert.equal(rows.length,fit.xyz.length)
  const dist=[]
  for(const [i,row] of rows.entries()){
    const [frame,...marks]=row.split(',')
    assert.equal(+frame,i+fit.sourceStart)
    const [cx,cy,scale,az,el]=fit.camera[i]
    const [turn,yaw,edge]=fit.boardZYX[i]
    const board=new T.Euler(edge,yaw,turn,'ZYX'),camera=new T.Euler(el,az+Math.PI,0,'XYZ')
    for(const [j,pixels] of marks.entries()){
      const p=new T.Vector3(...fit.xyz[i][j]).applyEuler(board).applyEuler(camera)
      assert.ok(Number.isFinite(p.length()))
      if(!pixels)continue
      const [u,v]=pixels.split(' ').map(Number)
      const k=scale/(1-p.z*scale/fit.focal)
      dist.push(Math.hypot(cx-p.x*k-u,cy-p.y*k-v))
    }
  }
  dist.sort((a,b)=>a-b)
  assert.equal(dist.length,1035)
  const median=dist[Math.floor(dist.length/2)]
  const rms=Math.sqrt(dist.reduce((s,d)=>s+d*d,0)/dist.length)
  t.diagnostic(`Median ${median.toFixed(2)} px, RMS ${rms.toFixed(2)} px`)
  assert.ok(Math.abs(median-fit.stats.all.median)<.001 && Math.abs(rms-fit.stats.all.rms)<.001)
  assert.ok(median<3.25&&rms<5.75)
})

test('both joins of the linked trick preserve angular and body velocities',()=>{
  const state=makeMocap()
  function capture(t){
    const m=sampleDouble(state,t)
    return [m.turn,...m.hip,...m.chest,...m.poles,...m.neck,...m.pelvis,...m.leftWrist,...m.rightWrist]
  }
  for(const t of [.5,1.55]){
    const h=1e-6,a=capture(t-h),b=capture(t),c=capture(t+h)
    for(let j=0;j<a.length;j++)assert.ok(Math.abs(a[j]-2*b[j]+c[j])/h<.002)
  }
})

test('low camera never crosses the snow at the crest or on the run-out',()=>{
  const camera=new T.PerspectiveCamera()
  for(const side of [-1,0,1]) {
    const ride=new Ride()
    if(side)ride.steer(side)
    for(let i=0;i<=600;i++){
      for(const mode of ['ride','demo']){
        follow(camera,1280,720,ride,mode)
        const {x,y,z}=camera.position
        assert.ok(y>=floor(x,z)+.379)
      }
      ride.advance(1/60)
    }
  }
})
