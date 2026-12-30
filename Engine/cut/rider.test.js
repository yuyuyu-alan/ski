import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {createRider} from './rider.js'
import {Ride, floor, touch, runtime, hz, exhibition} from './game.js'

test('the first quarter-turn raises the nose and tips the rider backwards',()=>{
  const {root,pose} = createRider(T)
  const board = root.getObjectByName('Board')
  for(const heading of [-.35,0,.35]) {
    pose({air:1,flight:.5,flip:.25,tuck:.74,heading})
    root.updateMatrixWorld()
    const nose = new T.Vector3(1,0,0).transformDirection(board.matrixWorld)
    const up = new T.Vector3(0,1,0).transformDirection(board.matrixWorld)
    const travel = new T.Vector3(Math.sin(heading),0,-Math.cos(heading))
    assert.ok(nose.y>.95)
    assert.ok(up.dot(travel)<-.95)
  }
})

for(const scenario of ['straight','layout','double','late']) {
  test('contact and continuity over the ten-second line, '+scenario,()=>{
    const ride = new Ride(scenario==='double'?exhibition():null)
    if(scenario==='layout')ride.flipNow()
    const {root,pose} = createRider(T,scenario==='straight')
    const head = root.getObjectByName('Helmet'), deck = root.getObjectByName('Deck')
    const boots = ['Lead boot','Rear boot'].map(n=>root.getObjectByName(n))
    const prev = new T.Vector3(), p = new T.Vector3(), q = new T.Vector3()
    const xyz = deck.geometry.attributes.position
    let lowest=Infinity, largestStep=0
    for(let i=0;i<=runtime*hz;i++){
      if (scenario==='late' && !ride.tricks.length && ride.time>=touch-.63) {
        assert.ok(ride.flipNow())
      }
      root.position.set(ride.lane,ride.y,-ride.distance)
      root.rotation.x=-ride.worldPitch
      pose(ride)
      root.updateMatrixWorld()
      p.setFromMatrixPosition(head.matrixWorld).sub(root.position)
      if(i) largestStep=Math.max(largestStep,p.distanceTo(prev))
      prev.copy(p)
      const spacing=p.setFromMatrixPosition(boots[0].matrixWorld)
        .distanceTo(q.setFromMatrixPosition(boots[1].matrixWorld))
      assert.ok(Math.abs(spacing-.57)<1e-6)
      for(let j=0;j<xyz.count;j++) {
        p.fromBufferAttribute(xyz,j).applyMatrix4(deck.matrixWorld)
        lowest=Math.min(lowest,p.y-floor(p.x,p.z))
      }
      ride.advance(1/hz)
    }
    assert.ok(largestStep<.1,'helmet jumped '+largestStep+' m relative to rider')
    assert.ok(lowest>-.012,'board clearance fell to '+lowest+' m')
    assert.equal(ride.miss,scenario==='late')
  })
}

test('one linked skeleton deforms the clothing while each boot stays fixed',()=>{
  const {root,pose}=createRider(T)
  const garments=[]
  root.traverse(m=>{ if(m.isSkinnedMesh)garments.push(m) })
  assert.equal(garments.length,9)
  for(const m of garments){
    assert.equal(m.skeleton,garments[0].skeleton)
    const w=m.geometry.attributes.skinWeight
    let blended=false
    for(let i=0;i<w.count;i++){
      assert.ok(Math.abs(w.getX(i)+w.getY(i)-1)<1e-6)
      if(w.getX(i)>.1 && w.getY(i)>.1) blended=true
    }
    assert.ok(blended)
  }
  const ride=new Ride(exhibition())
  const feet=['Left ankle','Right ankle'].map(n=>root.getObjectByName(n))
  const board=root.getObjectByName('Board')
  const point=new T.Vector3(),inverse=new T.Matrix4()
  const targets=[new T.Vector3(-.285,.17,.034),new T.Vector3(.285,.17,.034)]
  for(let i=0;i<=runtime*hz;i++){
    pose(ride);root.updateMatrixWorld()
    inverse.copy(board.matrixWorld).invert()
    for(let j=0;j<2;j++){
      point.setFromMatrixPosition(feet[j].matrixWorld).applyMatrix4(inverse)
      assert.ok(point.distanceTo(targets[j])<.0001)
    }
    ride.advance(1/hz)
  }
})

test('motion offsets move the upper body and wrists and blend back to zero',()=>{
  const {root,pose}=createRider(T)
  const measure=weight=>{
    pose({mocap:{weight,chest:[.14,.23,0],head:[.08,.12,-.2],
      leftWrist:[-.15,.09,0],rightWrist:[.11,-.13,.07]}})
    root.updateMatrixWorld()
    return ['Chest','Helmet','Left wrist','Right wrist'].map(n=>root.getObjectByName(n).matrixWorld.clone())
  }
  const base=measure(0), moved=measure(1), reset=measure(0)
  for(let i=0;i<base.length;i++){
    assert.ok(!base[i].equals(moved[i]))
    assert.ok(base[i].equals(reset[i]))
  }
})

test('linked double flip keeps gloves outside both knees without abrupt joint jumps',()=>{
  const {root,pose}=createRider(T)
  const ride=new Ride(exhibition())
  const limbs=['Left','Right'].map(side=>({
    wrist:root.getObjectByName(side+' wrist'), knee:root.getObjectByName(side+' knee')
  }))
  const tracked=[]
  root.traverse(bone=>{if(bone.isBone)tracked.push({bone,previous:new T.Vector3()})})
  const p=new T.Vector3(),center=new T.Vector3()
  let minDistance=Infinity, largestStep=0
  for(let i=0;i<=runtime*hz;i++){
    pose(ride)
    root.updateMatrixWorld()
    for(const {bone,previous} of tracked){
      p.setFromMatrixPosition(bone.matrixWorld)
      if(i>0)largestStep=Math.max(largestStep,p.distanceTo(previous))
      previous.copy(p)
    }
    if(ride.tuck>.2)for(const {wrist,knee} of limbs){
      center.setFromMatrixPosition(knee.matrixWorld)
      for(const y of [0,-.07,-.135]){
        p.set(0,y,0).applyMatrix4(wrist.matrixWorld)
        minDistance=Math.min(minDistance,p.distanceTo(center))
      }
    }
    ride.advance(1/hz)
  }
  assert.ok(Number.isFinite(minDistance) && minDistance>.14,'glove to knee '+minDistance+' m')
  assert.ok(largestStep<.1,'largest joint step '+largestStep+' m')
})
