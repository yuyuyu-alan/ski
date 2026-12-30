import test from 'node:test';
import assert from 'node:assert/strict';
import {Ride,exhibition,slope,lip,rampD,launch,touch,runtime,finish,hz} from './game.js';
import {makeMocap,sampleMocap} from './mocap.js';

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);

test('10 s run, takeoff tangent and full gravity flight at every refresh rate',()=>{
  for(const rate of [12,24,30,50,60,90,120,144]){
    const ride=new Ride(exhibition());
    let d=0;
    for(let i=0;i<rate*runtime;i++){
      ride.advance(1/rate);
      assert.ok(ride.distance>=d);
      assert.ok(Math.abs(ride.lane)<3.39);
      d=ride.distance;
    }
    close(ride.distance,finish);
    assert.equal(ride.landed,2);
    assert.equal(ride.score,1250);
  }
  const s=new Ride();
  s.advance(launch-.001);
  const p=s.worldPitch;
  s.advance(.001);
  close(s.distance,rampD);
  close(s.y,slope(-rampD)+lip(rampD)+.015);
  s.advance(.133);
  assert.ok(Math.abs(s.worldPitch-p)<.01);
  const a=s.y;
  s.advance(.1);const b=s.y;
  s.advance(.1);close((s.y-2*b+a)/.01,-9.81);
  s.advance(touch-s.time);
  close(s.y,slope(-s.distance)+.015);
  close(s.impact,0);
  s.advance(.143);
  close(s.impact,1);
});

test('press twice before the lip, only score on touchdown, reject third input',()=>{
  const s=new Ride();
  s.advance(.3);
  assert.ok(s.flipNow());assert.ok(s.flipNow());assert.ok(!s.flipNow());
  s.advance(touch-s.time-.025);
  assert.equal(s.score,0);
  s.advance(.05);
  assert.equal(s.score,1250);
  assert.ok(!s.flipNow());
});

test('a late flip keeps rotation through the impact instead of snapping upright',()=>{
  const s=new Ride();
  s.advance(touch-.69);
  assert.ok(!s.safe&&s.flipNow());
  s.advance(.689);
  const before=s.flip;
  s.advance(.002);
  assert.ok(s.miss&&s.score===0);
  assert.ok(Math.abs(before-s.flip)<.01);
  s.advance(.51);
  assert.equal(s.flip,0);
});

test('a recorded steering and flip sequence replays at another frame rate',()=>{
  const s=new Ride();
  const points=[];
  for(let k=0;k<100;k++){
    if(k===4)s.steer(.8);
    if(k===13)s.steer(-1);
    if(k===32)s.steer(0);
    if(k===43)s.flipNow();
    if(k===61)s.steer(.43);
    s.advance(.1);
    points.push([s.lane,s.heading,s.lean,s.flip,s.impact,s.mocap.weight,s.score]);
  }
  const r=new Ride(s.tape);
  for(const expected of points){
    for(let j=0;j<6;j++)r.advance(1/60);
    [r.lane,r.heading,r.lean,r.flip,r.impact,r.mocap.weight,r.score].forEach((v,i)=>close(v,expected[i]));
  }
  assert.equal(r.landed,1);
  assert.equal(r.flipNow(),false);
});

test('filmed turn and fitted joint tracks drive body, tuck and continuous rotation through a full circle',()=>{
  const m=makeMocap();
  let last=0,peak=0;
  for(let i=0;i<=hz;i++){
    sampleMocap(m,i/hz);
    assert.ok(m.turn>=last&&m.turn-last<.035);
    assert.ok(m.tuck>=0&&m.tuck<=1);
    if(i===0||i===hz)close(m.weight+m.tuck,0);
    if(i===hz/2)assert.ok(m.weight===1&&m.head.some(k=>Math.abs(k)>.015));
    peak=Math.max(m.tuck,peak);last=m.turn;
  }
  close(last,1);assert.ok(peak>.98);
});
