import test from 'node:test'
import assert from 'node:assert/strict'
import {frameBudget,phoneCadence} from './budget.js'

test('phone cover and first frame share a bounded high-DPI buffer in either orientation',()=>{
  const b=frameBudget(false,true)
  for(const [w,h] of [[390,844],[932,430],[1024,1366]]){
    const ratio=b.ratio(w,h,3,true)
    assert.equal(ratio,b.ratio(w,h,3,false))
    assert.ok(w*h*ratio*ratio<=880001)
  }
})

test('frame control ignores pauses and isolated spikes, responds to missed 60 Hz deadlines',()=>{
  const b=frameBudget(false,true)
  const scale=()=>b.ratio(390,844,3,false)
  const full=scale()
  for(const ms of [0,400,...Array(60).fill(16.67),86,...Array(40).fill(16.67)])assert.ok(!b.sample(ms))
  assert.equal(scale(),full)
  for(let i=0;i<160;i++)b.sample(i%3?16.66:33.33)
  assert.ok(scale()<=full*.71 && scale()>=full*.62)
  const stable=scale()
  for(let i=0;i<80;i++)b.sample(1000/60)
  assert.equal(stable,scale())
})

test('a sustained recovery can raise quality after a transient load',()=>{
  const b=frameBudget(true,true)
  const ratio=()=>b.ratio(390,844,1,false)
  const previous=ratio()
  for(let i=0;i<180;i++)b.sample(1000/60)
  assert.ok(ratio()>previous)
})


test('sustained 120 Hz phone callbacks are paired and the simulation clock is preserved',()=>{
  for(const touch of [true,false])for(const hz of [30,60,90,120]){
    const gate=phoneCadence(touch)
    let last=null,elapsed=0,count=0
    for(let i=0;i<=hz*5;i++){
      const now=i*1000/hz
      if(!gate.due(now,last))continue
      if(last!==null) {
        if(i>12)assert.ok(Math.abs(now-last-1000/(touch&&hz===120?60:hz))<.0001)
        elapsed+=now-last
        count++
      }
      last=now
    }
    assert.ok(Math.abs(elapsed-5000)<9)
    assert.ok(Math.abs(count-5*(touch&&hz===120?60:hz))<4)
    gate.reset()
    assert.ok(gate.due(0,null)&&gate.due(8,0))
  }
})

test('persistent variable stalls can borrow one lower tier and recover without penalising capped phones',()=>{
  for(const throttled of [false,true]){
    const b=frameBudget(false,true)
    const ratio=()=>b.ratio(390,844,3,false)
    const start=ratio()
    for(let i=0;i<64;i++)b.sample(33.3)
    assert.equal(ratio(),.63*start)
    for(let i=0;i<180;i++)b.sample(throttled||i%2?33.3:16.67)
    assert.equal(ratio(),(throttled?.63:.56)*start)
    for(let i=0;i<170;i++)b.sample(16.67)
    assert.equal(ratio(),.63*start)
  }
})

test('a missed ProMotion callback does not start a burst of 120 fps work',()=>{
  const cadence=phoneCadence(true)
  let now=0,last=0
  function tick(ms){
    now+=ms
    const draw=cadence.due(now,last)
    if(draw)last=now
    return draw
  }
  for(let i=0;i<16;i++)tick(1000/120)
  for(const gap of [2,3,2,2,3]){
    assert.ok(tick(gap*1000/120))
    for(let i=0;i<8;i++)assert.equal(tick(1000/120),i%2===1)
  }
  for(let i=0;i<10;i++)assert.ok(tick(1000/90))
  for(let i=0;i<10;i++)assert.ok(tick(1000/60))
  assert.ok(tick(1000/120))
})

test('variable catch stalls reserve the next tier before landing without resizing during impact',()=>{
  for(const [phone,pattern,learn] of [[true,'mixed',true],[true,'clean',false],
    [true,'throttled',false],[true,'spike',false],[false,'mixed',false]]){
    const b=frameBudget(false,phone),size=()=>b.ratio(390,844,3,false),full=size()
    let now=-.1
    for(let n=0;now<.62;n++){
      const stall=pattern==='mixed'?n%3===1:pattern==='throttled'||pattern==='spike'&&n===8
      const delta=stall?1000/30:1000/60
      now+=delta*.001
      const switched=b.sample(delta,now)
      if(phone)assert.equal(switched,false)
    }
    if(!phone)continue
    assert.equal(size(),full)
    b.sample(0,-6.3)
    assert.equal(b.sample(16.67,-.52),false)
    assert.equal(b.sample(16.67,-.41),learn)
    assert.equal(size(),full*(learn?.89:1))
    assert.equal(b.sample(16.67,-.32),false)
    b.reset()
    for(let i=-12;i<=38;i++)assert.equal(b.sample(1000/60,i/60),false)
    for(let i=0;i<180;i++)b.sample(1000/60,.66+i/60)
    assert.equal(size(),full)
    assert.equal(b.sample(16.67,-.38),false)
  }
})

test('two clustered misses at contact pre-empt the next catch even if rebound is clean',()=>{
  for(const early of [true,false]){
    const b=frameBudget(false,true)
    let time=-.01
    b.sample(0,time)
    for(let i=0;time<.66;i++){
      const dt=(i===(early?2:16)||i===(early?4:18))?33.3:16.67
      time+=dt*.001
      b.sample(dt,time)
    }
    b.sample(0,-6)
    assert.equal(b.sample(16.67,-.37),early)
    for(let j=-10;j<=35;j++)assert.equal(b.sample(16.67,j/60),false)
  }
})
