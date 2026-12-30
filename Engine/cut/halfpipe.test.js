import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {Ride,launch,touch,hz,exhibition} from './game.js'
import {createRider} from './rider.js'
import recovery from './motion/wildcat/exit.json' with {type:'json'}
import data from './motion/halfpipe/sample.json' with {type:'json'}

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`)

for(const [name,event,row,sourceFrame] of [['takeoff',launch,180,3318],['landing',touch,42,3590]]) {
  test(`${name} fades smoothly and aligns with the captured event`,()=>{
    const clip=data[name], ride=new Ride()
    assert.equal(clip.eventFrame,sourceFrame)
    close(-clip.start*data.hz,row)
    const at=index=>{
      ride.advance(event+clip.start+index/data.hz-ride.time)
      return ride.snowboard.weight
    }
    close(at(0),0)
    const first=at(1), rising=at(10)
    assert.ok(first>0 && first<.02 && rising>first && rising<1)
    close(at(row),1)
    for(const [i,value] of clip.rows[row].entries())close(ride.snowboard.joints[i],value)
    at(row+.5)
    for(const [i,value] of clip.rows[row].entries()){
      close(ride.snowboard.joints[i],(value+clip.rows[row+1][i])/2)
    }
    const last=clip.rows.length-1, falling=at(last-10), end=at(last-1)
    assert.ok(end>0 && end<.02 && falling>end && falling<1)
    close(at(last),0)
    close(at(last+1),0)
  })
}

test('snowboard capture changes the linked pose, then releases it during the flip',()=>{
  const {root,pose}=createRider(T)
  const grab=exhibition().slice(0,1)
  grab[0].trick.compact=true
  const ride=new Ride(grab)
  const names=['Chest','Helmet','Left wrist','Right wrist','Left knee','Right knee']
  function measure(snowboard){
    pose({...ride,snowboard})
    root.updateMatrixWorld()
    return names.map(name=>new T.Vector3().setFromMatrixPosition(root.getObjectByName(name).matrixWorld))
  }
  for(const at of [launch,launch+.5,touch,touch+.2]){
    ride.advance(at-ride.time)
    const inFlip=at===launch+.5
    if(inFlip)assert.ok(ride.tuck>.5 && ride.snowboard.weight===0)
    const base=measure(null), captured=measure(ride.snowboard)
    for(const [i,p] of captured.entries()){
      const delta=p.distanceTo(base[i])
      if(inFlip) close(delta,0)
      else assert.ok(delta>.002,`${names[i]} did not move at ${at}`)
    }
  }
})

test('both ankles and boots remain locked through a hard carve, double flip and recovery',()=>{
  const {root,pose}=createRider(T)
  const board=root.getObjectByName('Board')
  const bindings=['Left ankle','Right ankle','Rear boot','Lead boot'].map(name=>root.getObjectByName(name))
  const inverse=new T.Matrix4()
  for(const side of [-1,1]){
    const ride=new Ride()
    ride.advance(launch-.45)
    ride.steer(side)
    assert.ok(ride.flipNow() && ride.flipNow())
    let anchors
    for(let step=0;ride.time<touch+1.55;step++){
      root.position.set(ride.lane,ride.y,-ride.distance)
      root.rotation.x=-ride.worldPitch
      pose(ride)
      root.updateMatrixWorld()
      inverse.copy(board.matrixWorld).invert()
      const local=bindings.map(obj=>new T.Matrix4().multiplyMatrices(inverse,obj.matrixWorld))
      if(!anchors)anchors=local
      for(const [i,matrix] of local.entries()) {
        matrix.elements.forEach((v,k)=>close(v,anchors[i].elements[k]))
      }
      if(step===Math.round(.45*hz))assert.ok(ride.lean*side>.5)
      if(ride.time<touch && ride.time+1/hz>=touch)ride.steer(-side)
      ride.advance(1/hz)
    }
    assert.equal(ride.landed,2)
    assert.equal(ride.snowboard.weight,0)
  }
})

test('recorded snowboard pose is independent of replay refresh rate',()=>{
  const live=new Ride(), snapshots=[]
  const {root,pose}=createRider(T,true)
  const joints=['Left wrist','Right wrist','Helmet'].map(name=>root.getObjectByName(name))
  function read(ride){
    pose(ride)
    root.updateMatrixWorld()
    return [ride.snowboard.weight,ride.lean,...joints.flatMap(b=>b.matrixWorld.elements)]
  }
  live.flipNow()
  for(let i=0;i<80;i++){
    if(i===36)live.steer(1)
    if(i===61)live.steer(-1)
    live.advance(.1)
    if(live.snowboard.weight>0)snapshots.push([i,read(live)])
  }
  assert.ok(snapshots.length>30)
  for(const rate of [30,60,120]){
    const replay=new Ride(live.tape)
    for(const [i,expected] of snapshots){
      const stop=(i+1)/10
      while(replay.time<stop-1e-8)replay.advance(1/rate)
      read(replay).forEach((v,k)=>close(v,expected[k]))
    }
  }
})

test('recovery uses the trailing arm sweep after a successful flip only',()=>{
  assert.equal(data.sourceHz,240)
  assert.equal(data.hz,120)
  assert.equal(data.takeoff.rows.length+data.landing.rows.length,440)
  const grab=exhibition().slice(0,1)
  grab[0].trick.compact=true
  const straight=new Ride(),clean=new Ride(grab),late=new Ride()
  late.advance(touch-.61)
  late.flipNow()
  for(const dt of [-.21,3/48,9/48,.7]){
    for(const r of [straight,clean,late])r.advance(touch+dt-r.time)
    const arm=r=>r.snowboard.arms[0].wrist
    assert.deepEqual(arm(straight),arm(late))
    if(dt<0||dt>.68)assert.deepEqual(arm(straight),arm(clean))
    else {
      const frame=8+Math.round(dt*48)
      const q=Math.min(1,(.53-dt)/.35)
      close(clean.snowboard.catchWeight,.79*q*q*(3-2*q))
      assert.equal(straight.snowboard.catchWeight,0)
      assert.equal(late.snowboard.catchWeight,0)
      clean.snowboard.catchAngles.forEach((angle,k)=>close(angle,recovery[frame][12+k]))
      for(let j=0;j<3;j++){
        close(arm(clean)[j],.13*arm(straight)[j]+.87*recovery[frame][6+j])
      }
    }
  }
})
