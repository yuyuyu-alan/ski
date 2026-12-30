import test from 'node:test';
import assert from 'node:assert/strict';
import {Run, ramps, crystals, finish, lip} from './game.js';

function wait(run, seconds, hz=60) {
  for(let i=0;i<Math.round(seconds*hz);i++) run.advance(1/hz);
}

test('flat jump and backflip are two distinct taps; award points on contact',()=>{
  const log=[], run=new Run(e=>log.push(e));
  run.action();
  assert.equal(run.duration,1.78);
  assert.equal(run.rotation,0);
  wait(run,.2); run.action(); wait(run,1);
  assert.equal(run.turns,1);
  assert.equal(run.canSpin,false);
  assert.equal(run.score,0);
  wait(run,.62);
  assert.equal(run.score,500);
  assert.deepEqual(log,['jump','flip','land']);
});

test('a late rotation breaks the combo and temporarily reduces speed',()=>{
  const run=new Run();
  run.combo=3;
  run.action(); wait(run,1.05);
  assert.ok(run.risky);run.action();wait(run,.8);
  assert.equal(run.combo,0);
  assert.ok(run.stumble>0 && run.speed<7);
  assert.equal(run.landed,0);
  run.action();
  assert.equal(run.duration,0);
  wait(run,.82);
  assert.ok(run.speed>11);
});

test('each ramp has an aligned takeoff, a second spin window and a safe landing',()=>{
  for(const [d,x] of ramps) {
    const r=new Run();
    r.distance=d-.1;r.lane=x;r.nextCrystal=crystals.findIndex(c=>c[0]>d);
    if(r.nextCrystal===-1)r.nextCrystal=crystals.length;
    r.start();wait(r,.05);
    assert.equal(r.duration,2.55);
    assert.equal(lip(d,x),1.42);
    assert.equal(lip(d,x+3),0);
    r.action();wait(r,1);r.action();wait(r,.95);
    assert.equal(r.turns,2);assert.equal(r.canSpin,false);
    wait(r,.7);
    assert.equal(r.landed,2);
    assert.equal(r.score,1250);
  }
});

test('pause freezes the entire jump and clamps steering to the course',()=>{
  const run=new Run();run.action();run.action();run.steer=1;
  wait(run,.3);
  run.pause();
  const snapshot=JSON.stringify(run);
  run.action();wait(run,3);
  assert.equal(JSON.stringify(run),snapshot);
  run.start();run.steer=1;wait(run,4);
  assert.equal(run.landed,1);
  assert.equal(run.lane,3.9);
  assert.equal(run.duration,0);
});

test('full run, scoring, and finish are stable across rendering rates',()=>{
  for(const hz of [10,24,30,60,90,120]){
    let finishes=0;
    const r=new Run(e=>{if(e==='finish')finishes++;});
    r.start();
    for(let i=0;i<55*hz;i++){
      if(r.canSpin&&!r.risky) r.action();
      r.advance(1/hz);
    }
    assert.equal(r.distance,finish);
    assert.equal(r.phase,'finished');
    assert.equal(r.landed,4);
    assert.equal(r.crystals,11);
    assert.equal(r.score,3150);
    assert.equal(finishes,1);
  }
});
