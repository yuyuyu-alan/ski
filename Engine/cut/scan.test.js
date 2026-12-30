import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {createRider} from './rider.js'
import {Ride,exhibition,launch,touch} from './game.js'
import {forest} from './forest.js'
import {makeMocap,sampleDouble} from './mocap.js'

test('the early double keeps turning in a tuck with no stand-up between flips',()=>{
  let last=0, wraps=0
  const m=makeMocap()
  for(let i=0;i<=480;i++){
    const t=i/240
    sampleDouble(m,t)
    if(m.turn<last-.5) wraps++
    const d=m.turn-last+(m.turn<last-.5?1:0)
    assert.ok(d>=0&&d<.01,`turn step ${d}`)
    if(t>.55&&t<1.6) {
      assert.ok(m.tuck>.74)
      assert.ok(d>.0014)
    }
    last=m.turn
  }
  assert.equal(wraps,1)
  assert.equal(last,1)
  assert.equal(m.tuck,0)
})

test('only an early second tap links the flips, including in a replay',()=>{
  const a=new Ride()
  a.flipNow()
  a.advance(launch+.26)
  const angle=a.flip
  a.flipNow()
  a.pose()
  assert.ok(Math.abs(angle-a.flip)<1e-12)
  assert.ok(a.tricks[1].link)
  const b=new Ride()
  // A short grab called in mid-air still permits two separate flips.
  b.advance(launch+.15)
  assert.ok(b.flipNow())
  b.advance(.60)
  const partial=b.flip
  assert.ok(b.flipNow())
  b.pose()
  assert.equal(partial,b.flip)
  assert.equal(b.tricks[1].link,false)
  a.advance(touch-a.time)
  const r=new Ride(a.tape)
  r.advance(touch)
  assert.equal(r.score,1250)
  assert.equal(r.score,a.score)
  assert.deepEqual(r.tricks,a.tricks)
  const demo=exhibition().map(x=>x.trick)
  assert.deepEqual(a.tricks,[demo[0],{...demo[1],join:launch+.26}])
})

test('both mobile meshes have finite attributes and in-bounds indices',()=>{
  let full
  for(const reduced of [false,true]){
    const {root}=createRider(T,reduced)
    let triangles=0
    root.traverse(obj=>{
      if(!obj.isMesh)return
      const g=obj.geometry
      triangles+=g.index.count/3
      for(const a of Object.values(g.attributes)){
        assert.equal(a.count,g.attributes.position.count)
        assert.ok(a.array.every(Number.isFinite))
      }
      assert.ok(g.index.array.every(i=>i<g.attributes.position.count))
    })
    assert.ok(triangles<50000)
    if(reduced)assert.ok(triangles<full*.5)
    else full=triangles
  }
})

test('each visible tree vertex has a billboard pivot that stays out of the run',t=>{
  t.mock.method(T.TextureLoader.prototype,'load',()=>new T.Texture())
  for(const reduced of [true,false]){
    const scene=new T.Scene()
    forest(scene,()=>0,140,reduced)
    let trees=0
    for(const batch of scene.children) {
      const {position,trunk,uv}=batch.geometry.attributes
      assert.equal(position.count,trunk.count)
      assert.equal(position.count,uv.count)
      for(let i=0;i<trunk.count;i++)assert.ok(Math.abs(trunk.getX(i))>7)
      trees+=position.count
    }
    assert.ok(trees>0)
  }
})
