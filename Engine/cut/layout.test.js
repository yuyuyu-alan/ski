import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Ride,exhibition,launch,touch,layoutTime} from './game.js'
import {makeMocap,sampleLayout} from './mocap.js'
import layout from './motion/layout/solve.json' with {type:'json'}
import keys from './motion/layout/sample.json' with {type:'json'}
import exit from './motion/layout/exit.json' with {type:'json'}

test('the laid-out flip has its own tracked trajectory and releases the board',()=>{
  const raw=readFileSync(new URL('./motion/layout/landmarks.csv',import.meta.url),'utf8')
  const lines=raw.trim().split('\n').slice(1)
  assert.equal(lines.length,layout.xyz.length)
  assert.equal(layout.fps,30)
  assert.equal(layout.sourceStart,276)
  assert.equal(layout.contact+layout.sourceStart,468)
  assert.equal(keys.length,193)
  assert.equal(exit.length,61)
  assert.equal(lines.filter(line=>line.split(',').slice(1).every(p=>!p)).join('').split(',')[0],'450')
  assert.equal(lines.reduce((n,l)=>n+l.split(',').slice(1).filter(Boolean).length,0),2736)
  assert.equal(layout.stats.anchors.count,496)
  assert.ok(layout.stats.anchors.rms<3.2&&layout.stats.anchors.median<2.3)
  const m=makeMocap()
  let angle=-1
  for(let i=0;i<keys.length;i++){
    sampleLayout(m,i/(keys.length-1))
    assert.equal(m.grip,0)
    assert.ok(m.turn>angle && m.tuck<=.12)
    angle=m.turn
    assert.deepEqual(m.hip,keys[i].slice(3,6))
    assert.deepEqual(m.rightWrist,keys[i].slice(17,20))
    assert.deepEqual(m.leftWrist,keys[i].slice(20,23))
  }
  assert.equal(angle,1)
})

test('a single holds the layout through the apex and uses its own touchdown arm sweep',()=>{
  const r=new Ride()
  assert.ok(r.flipNow())
  const start=exhibition()[0].trick.start
  r.advance(start+layoutTime/2)
  assert.ok(r.layout&&r.flip>.4&&r.flip<.55&&r.mocap.weight===1)
  assert.ok(!r.canFlip&&!r.flipNow())
  r.advance(start+layoutTime-.15-r.time)
  assert.ok(r.flip>.9&&r.flip<1)
  for(const i of [0,7,21,37]){
    r.advance(touch+i/100-r.time)
    assert.equal(r.score,500)
    r.snowboard.catchAngles.forEach((v,j)=>assert.ok(Math.abs(v-exit[18+i][12+j])<1e-6))
  }
})

test('adding a double during a layout preserves rotation, joint positions and replay timing',()=>{
  for(const delay of [.003,.15,.35,.459]){
    const r=new Ride()
    r.flipNow()
    r.advance(exhibition()[0].trick.start+delay)
    const pose=ride=>[ride.flip,ride.mocap.weight,...ride.mocap.hip,...ride.mocap.rightWrist,...ride.mocap.leftWrist]
    const before=pose(r)
    assert.ok(r.flipNow())
    r.pose()
    assert.deepEqual(pose(r),before)
    const replay=new Ride(r.tape)
    replay.advance(r.time)
    let prev=r.flip,rotations=0
    for(let i=0;i<90;i++){
      r.advance(1/60)
      for(let j=0;j<4;j++)replay.advance(1/240)
      pose(r).forEach((v,j)=>assert.ok(Math.abs(v-pose(replay)[j])<1e-8))
      const change=r.flip-prev
      rotations+=change+(change<-.5?1:0)
      assert.ok(change>=-1e-5||change<-.9)
      prev=r.flip
    }
    assert.ok(rotations>1.3)
    r.advance(3)
    assert.equal(r.score,1250)
  }
})

test('deck pitch during inversion follows the fitted rotation, with no turn reversal at the ramp',()=>{
  const turns=keys.map(row=>row[0])
  let worst=0
  for(let i=1;i<turns.length;i++){
    const delta=turns[i]-turns[i-1]
    assert.ok(delta>0&&delta<.01)
    if(i>=93&&i<=126)worst=Math.max(worst,Math.abs(2*Math.PI*turns[i]-layout.boardZYX[i][0]))
  }
  assert.ok(worst<.025,'inversion error '+worst)
})
