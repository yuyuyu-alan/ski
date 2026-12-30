import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {Ride,wildcat,touch,hz,exhibition} from './game.js'
import {makeMocap,sampleMocap} from './mocap.js'
import solve from './motion/wildcat/solve.json' with {type:'json'}
import keys from './motion/wildcat/sample.json' with {type:'json'}
import recovery from './motion/wildcat/exit.json' with {type:'json'}
import {follow} from './camera.js'
import {createRider} from './rider.js'

test('the grab replays the 24 fps Wildcat, with board contact aligned to display frame 90',()=>{
  assert.equal(solve.fps,24)
  assert.equal(solve.xyz.length,99)
  assert.equal(solve.sourceStart+solve.first,20)
  assert.equal(solve.sourceStart+solve.contact,90)
  assert.equal(solve.stats.anchors.count,619)
  assert.equal(solve.stats.all.count,1035)
  assert.equal(recovery.length,29)
  assert.equal(keys.length,81)
  const pose=makeMocap()
  for(const [i,k] of keys.entries()){
    sampleMocap(pose,i/80)
    assert.deepEqual(pose.leftWrist,k.slice(20,23))
    assert.equal(pose.turn,k[0])
    if(i>0)assert.ok(k[0]>keys[i-1][0])
  }
})

test('a late single tap and the Wildcat demo follow the same path on different clocks',()=>{
  const tape=wildcat(), demo=new Ride(tape), tap=new Ride()
  tap.advance(tape[0].trick.start)
  assert.ok(tap.flipNow())
  assert.deepEqual(tap.tape,tape)
  let peak=0
  for(let i=0;i<=95;i++){
    const now=tape[0].trick.start+i/60
    tap.advance(now-tap.time)
    for(let k=0;k<2;k++)demo.advance((now-demo.time)/(2-k))
    assert.ok(Math.abs(tap.flip-demo.flip)<1e-7)
    peak=Math.max(peak,tap.mocap.grip)
    assert.equal(demo.layout,false)
    assert.equal(tap.score,now<touch?0:500)
  }
  assert.equal(peak,1)
  assert.equal(demo.landed,1)
})

test('the free hand and the grabbing glove clear both knees in a single and double',()=>{
  const {root,pose}=createRider(T,true)
  const get=name=>root.getObjectByName(name)
  const sides=['Left ','Right ']
  const p=new T.Vector3(),q=p.clone()
  for(const events of [wildcat(),exhibition()]){
    const ride=new Ride(events)
    let min=Infinity,contacts=0
    for(let j=0;j<=Math.ceil((touch+.05)*hz);j++){
      ride.advance(1/hz)
      if(ride.tuck<=.2)continue
      pose(ride)
      root.updateMatrixWorld(true)
      for(const side of sides)for(const knee of sides){
        get(knee+'knee').getWorldPosition(q)
        for(const y of [0,-.07,-.135]){
          p.set(0,y,0).applyMatrix4(get(side+'wrist').matrixWorld)
          min=Math.min(min,p.distanceTo(q))
        }
      }
      if(ride.mocap.grip>.96){
        get('Board').worldToLocal(p.set(0,-.104,0).applyMatrix4(get('Left wrist').matrixWorld))
        if(Math.abs(p.x)<.19&&p.y<.115&&p.z<-.065)contacts++
      }
    }
    assert.ok(min>.14,'minimum glove clearance '+min)
    assert.ok(contacts>15,'grab near toe edge, ticks '+contacts)
  }
})

test('the camera smooths vertical speed at touchdown without changing board contact',()=>{
  for(const mode of ['ride','demo']){
    const r=new Ride(wildcat()),cam=new T.PerspectiveCamera()
    const y=[]
    for(let i=-1;i<=1;i++){
      r.advance(touch+i/hz-r.time)
      follow(cam,390,844,r,mode)
      y.push(cam.position.y)
      assert.equal(r.grounded,i>=0)
    }
    const change=hz*Math.abs(y[2]-2*y[1]+y[0])
    assert.ok(change<2.1,'vertical speed change in m/s '+change)
  }
})

test('only a clean grab transfers the observed hip and neck recovery after contact',()=>{
  for(const tape of [[],exhibition().slice(0,1),exhibition(),wildcat()]){
    const r=new Ride(tape)
    const grab=tape.length===2||tape[0]?.trick.start>touch-1.1
    for(const frame of [0,3,7,12,17,20,35]){
      const dt=frame/48
      r.advance(touch+dt-r.time)
      const cap=r.snowboard
      const w=cap.catchWeight*Math.min(1,(dt+.09)/.13)**2*(3-2*Math.min(1,(dt+.09)/.13))
      for(let j=0;j<4;j++){
        const expected=grab&&frame<=20?w*(recovery[8+frame][18+j]-recovery[8][18+j]):0
        assert.ok(Math.abs(cap.settle[j]-expected)<1e-6)
      }
    }
  }
})

test('double landing keeps the board in view as the camera tracks beside it',()=>{
  const r=new Ride(exhibition()),cam=new T.PerspectiveCamera(),v=new T.Vector3()
  let last=null
  for(let k=-60;k<=168;k++){
    r.advance(touch+k/hz-r.time)
    follow(cam,390,844,r,'ride')
    cam.updateMatrixWorld()
    if(last!==null)assert.ok(Math.abs(cam.rotation.y-last)<.02)
    last=cam.rotation.y
    if(k===0)assert.ok(Math.abs(last)>1)
    for(const s of [-1,1]){
      v.set(r.lane,r.y-.78*s*Math.sin(r.worldPitch),-r.distance-.78*s*Math.cos(r.worldPitch)).project(cam)
      assert.ok(Math.abs(v.x)<.96&&Math.abs(v.y)<.96)
    }
  }
})
