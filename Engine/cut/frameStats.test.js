import test from 'node:test';
import assert from 'node:assert/strict';
import {frameStats,runPhases,landingLog} from './frameStats.js';

test('average FPS uses real elapsed time, including stutters',()=>{
  const sample=[50,10,10,10];
  assert.deepEqual(frameStats(sample),{fps:50,p95:50,slow:1});
  assert.deepEqual(sample,[50,10,10,10]);
});

test('P95 uses nearest rank and slow frames strictly exceed 20 ms',()=>{
  const samples=[130,20,...Array(18).fill(16)];
  assert.deepEqual(frameStats(samples),{fps:20000/438,p95:20,slow:1});
  const stats=frameStats([...samples,20.1]);
  assert.equal(stats.p95,20.1);
  assert.equal(stats.slow,2);
});

test('empty and zero intervals after starting or resuming are not frames',()=>{
  assert.equal(frameStats([]),null);
  assert.equal(frameStats([0,0,-1,NaN,Infinity]),null);
  assert.deepEqual(frameStats([0,8,0,8]),{fps:125,p95:8,slow:0});
});

test('phase report separates flight and the first 565 ms of landing and resets cleanly',()=>{
  const report=runPhases();
  report.add(0,true,Infinity);
  report.add(10,true,Infinity);
  report.add(40,false,Infinity);
  report.add(20,true,0);
  report.add(60,true,.564);
  report.add(30,true,.565);
  assert.deepEqual(report.stats(),[
    {fps:50,p95:30,slow:1},{fps:25,p95:40,slow:1},{fps:25,p95:60,slow:1}
  ]);
  report.clear();
  assert.deepEqual(report.stats(),[null,null,null]);
});

test('landing counters include a stall extending beyond the catch, never the pause or following glide',()=>{
  const phases=runPhases()
  phases.add(0,true,0)
  phases.add(51,false,Infinity)
  phases.add(16,true,.002)
  phases.add(33,true,.223)
  phases.add(50,true,.552)
  phases.add(71,true,.603)
  assert.equal(phases.landingCount,3)
  assert.equal(phases.worst,50)
  assert.equal(phases.stats()[2].slow,2)
  phases.clear()
  assert.equal(phases.landingCount,0)
  assert.equal(phases.worst,0)
})

test('a long callback crossing 180 ms belongs to the frame it started on',()=>{
  const phases=runPhases()
  phases.add(222,false,Infinity,15)
  phases.add(0,true,.001,0)
  phases.add(16,true,.005,4)
  phases.add(80,true,.179,7)
  phases.add(16,true,.18,3)
  phases.add(133.4,true,.3811,12.4)
  phases.add(150,true,.565,20)
  const {early,late,offset,callback}=phases.detail()
  assert.deepEqual(early,frameStats([16,80]))
  assert.deepEqual(late,frameStats([16,133.4]))
  assert.equal(callback,12.4)
  assert.ok(Math.abs(offset-381.1)<1e-6)
  assert.equal(phases.worst,133.4)
  phases.clear()
  assert.deepEqual(phases.detail(),{early:null,late:null,offset:0,callback:0})
})

test('diagnostic log pairs the preceding submitted frame with both clocks',()=>{
  const log=landingLog(), stages={pose:1,scene:2,draw:3}
  const frame=(t,dt,actual)=>log.add(dt,4,t,actual,9,240,stages)
  frame(-.400,200,180)
  frame(-.003,83.3,71)
  frame(.08,16.6,19)
  frame(.4977,150,145)
  stages.pose=2
  frame(.6477,150,152)
  frame(1.101,170,185)
  frame(.205,0,172)
  const rows=log.csv().split('\n')
  assert.equal(rows.length,5)
  assert.equal(rows[3],'4,497.70,150.00,145.00,9.00,136.00,1.00,2.00,3.00,240')
  assert.match(log.summary(),/497.7 ms/)
  assert.match(log.summary(),/回调外 136.0 ms/)
  log.clear()
  assert.equal(log.csv().split('\n').length,1)
  assert.equal(log.summary(),'未采集到落地帧')
})
