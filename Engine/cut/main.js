import {phoneCadence} from './budget.js';
import {Ride,exhibition,wildcat,runtime,launch,touch,clamp} from './game.js';
import {createRenderer} from './render.js';
import {ambience} from './audio.js';
import {frameStats,runPhases,landingLog} from './frameStats.js';

const ui=Object.fromEntries(Array.from(document.querySelectorAll('[id]'),v=>[v.id,v]));
const text=(n,s)=>{if(n.textContent!==s)n.textContent=s};
const enabled=(n,on)=>{if(n.hidden===on)n.hidden=!on};
const audio=ambience();
const cadence=phoneCadence(navigator.maxTouchPoints>0);
const intervals=[],laps=[],phases=runPhases();
const log=landingLog(),stages={pose:0,scene:0,draw:0};
let entered=0;
const lapCount=6;
const tricks={
  grab:{name:'抓板单周后空翻',next:'double',button:'看双周',tape:wildcat},
  double:{name:'抓板双周后空翻',next:'layout',button:'看直体',tape:exhibition},
  layout:{name:'直体单周后空翻',next:'grab',button:'看抓板',tape:()=>exhibition().slice(0,1)}
};
let lapOffset=0,demo='double',benchFlips=2,callbackMs=0;
const benchTape=()=>benchFlips===3?wildcat():exhibition().slice(0,benchFlips);
let mode='loading',paused=false,engine,run,record=null,raf=0,last=null;
let held=null,origin=0,dir=0,arrowL=false,arrowR=false;
const film=()=>mode==='demo'||mode==='replay';
const running=()=>!paused&&(mode==='ride'||mode==='bench'||film());
function event(action){
  window.webkit?.messageHandlers?.haptic?.postMessage(action==='queue'?'crystal':action);
}
function hud(){
  if(film()){
    ui.filmTime.style.transform='scaleX('+run.time/runtime+')';
    return;
  }
  text(ui.speed,String(Math.round(run.speed*3.6)));
  text(ui.time,(runtime-run.time).toFixed(1)+' s');
  ui.progress.style.transform='scaleX('+run.time/runtime+')';
  if(mode==='bench'){
    text(ui.cue,(benchFlips===3?'抓板测试　':benchFlips===1?'单周测试　':'双周测试　')+(laps.length+1)+' / '+lapCount);
    enabled(ui.cue,true);
    ui.cue.classList.remove('ok');
    return;
  }
  const n=run.tricks.length, t=run.time, canFlip=run.canFlip;
  let cue='',label=n?'再翻一周':'后空翻';
  if(t>=touch){
    if(t<touch+2.25)cue=run.miss?'出手太晚，提前点按':n?(n===2?'双周':'单周')+'后空翻　+'+run.score:'平稳落地';
    label='滑出';
  }else if(t<launch){
    cue=n===2?'已准备双周后空翻':n===1?'已准备单周，再点一次挑战双周':t<2.15?'左右拖动转向':'即将起跳，点按后空翻';
  }else{
    if(n===2||!canFlip)label=run.flip?'翻转中':'落地';
    if(run.flip)cue=n===2?'双周后空翻':run.layout?'直体后空翻':'抓板后空翻';
    else cue=canFlip?(t>launch+.12?'点按抓板后翻':'点按翻转'):'准备落地';
    if(canFlip&&!run.safe)cue='剩余高度不足';
  }
  if(n===2&&t<launch)label='已就绪';
  if(ui.flip.getAttribute('aria-disabled')!==String(!canFlip)){
    ui.flip.classList.toggle('active',canFlip);
    ui.flip.setAttribute('aria-disabled',String(!canFlip));
  }
  ui.flip.classList.toggle('warn',canFlip&&!run.safe);
  ui.cue.classList.toggle('ok',!!run.score);
  text(ui.label,label);text(ui.cue,cue);enabled(ui.cue,!!cue);
}
function layout(){
  enabled(ui.home,mode==='home');
  enabled(ui.about,mode==='home');
  const bench=mode==='bench',report=mode==='report';
  enabled(ui.hud,mode==='ride'||bench);
  enabled(ui.controls,!bench);
  enabled(ui.cancelTest,bench);
  enabled(ui.other,!report);
  enabled(ui.playback,film());
  enabled(ui.changeTrick,mode==='demo');
  enabled(ui.pause,running());
  enabled(ui.full,mode==='home'&&!!document.fullscreenEnabled);
  enabled(ui.modal,paused||mode==='end'||report);
  enabled(ui.lapChart,report);
  enabled(ui.phaseMetrics,report);
  enabled(ui.landingDetail,report);
  enabled(ui.frameReport,(mode==='end'||report)&&!!record?.frames);
  if(film()){
    text(ui.filmName,mode==='demo'?tricks[demo].name:'本局回放');
    text(ui.changeTrick,tricks[demo].button);
    text(ui.leave,mode==='demo'?'开始滑行':'退出回放');
  }
  if(paused||mode==='end'||report){
    const {landed,miss,score,frames}=record||{};
    if(!paused&&frames){
      text(ui.avgFps,frames.fps.toFixed(1));
      text(ui.p95,frames.p95.toFixed(1));
      text(ui.slowFrames,String(frames.slow));
    }
    if(report){
      text(ui.heading,'六局流畅度');
      text(ui.result,'首局 '+laps[0].fps.toFixed(1)+'　末局 '+laps.at(-1).fps.toFixed(1)+'　最低 '+Math.min(...laps.map(l=>l.fps)).toFixed(1)+' FPS');
      const phaseStats=phases.stats();
      const landing=phaseStats[2];
      const {early,late,offset,callback}=phases.detail();
      const fps=m=>m?m.fps.toFixed(1)+' FPS':'—';
      text(ui.landingDetail,landing
        ?'前 180 ms  '+fps(early)+'　回弹  '+fps(late)+'\n'+
         '落地慢帧 '+landing.slow+' / '+phases.landingCount+'　最长 '+phases.worst.toFixed(1)+' ms\n'+
         '触雪后 +'+offset.toFixed(1)+' ms　绘制回调 '+callback.toFixed(1)+' ms　详情 ›'
        :'未采集到落地帧');
      for(const [i,cell] of [ui.glideMetric,ui.flightMetric,ui.landMetric].entries()){
        const metric=phaseStats[i];
        text(cell.querySelector('b'),metric?metric.fps.toFixed(1)+' FPS':'—');
        text(cell.querySelector('small'),metric?'P95 '+metric.p95.toFixed(1)+' ms':'');
      }
      ui.lapChart.replaceChildren(...laps.map((lap,i)=>{
        const col=document.createElement('div'),bar=document.createElement('i');
        col.setAttribute('aria-label','第'+(i+1)+'局 '+lap.fps.toFixed(1)+' FPS');
        bar.style.setProperty('--ratio',Math.min(1,lap.fps/60));
        col.append(bar,lap.fps.toFixed(1));
        return col;
      }));
      text(ui.resume,'再测一次');
      return;
    }
    text(ui.heading,paused?'已暂停':miss?'失去平衡':landed===2?'双周后空翻':landed?'单周后空翻':'顺利滑完');
    text(ui.result,paused?(film()?'镜头已暂停':'剩余 '+(runtime-run.time).toFixed(1)+' 秒'):miss?'再早点按翻转，给落地留出时间':landed?'10 秒　/　140 米　/　'+score+' 分':'下次试试在起跳前点按后空翻');
    text(ui.resume,paused?'继续':'再滑一次');
    text(ui.other,paused?'重新开始':'本局回放');
  }
}
function stop(){
  if(raf)cancelAnimationFrame(raf);
  raf=0;last=null;cadence.reset();
  audio.stop();
}
function frame(stamp){
  raf=0;
  if(!running())return;
  if(!cadence.due(stamp,last)){raf=requestAnimationFrame(frame);return}
  const ms=last===null?0:Math.max(0,stamp-last);
  last=stamp;
  if(ms>1000){pause();return}
  // stop() clears the timestamp, excluding paused time and resume callbacks.
  if((mode==='ride'||mode==='bench')&&ms>0)intervals.push(ms);
  // Pair the previous frame's work with its rAF interval. This wall
  // time includes submission, never an explicit GPU synchronisation.
  const began=mode==='bench'?performance.now():0;
  if(mode==='bench'){
    phases.add(ms,run.grounded,run.sinceLand,callbackMs);
    log.add(ms,laps.length+1,run.time-touch,began-entered,callbackMs,ui.gl.width,stages);
    entered=began;
  }
  const rate=film()&&run.time>=launch-.1&&run.time<=touch+.2?.59:1;
  // Use simulation time so a paused ride never fires a wall-clock timer.
  // A test run stays free of UIKit messages. Skip a missed warm-up if
  // resuming directly onto the snow.
  if(mode!=='bench'&&run.time<touch-.32){
    const next=run.time+ms/1000*rate;
    if(next>=touch-.32&&next<touch)event('prepareLanding');
  }
  run.advance(ms/1000*rate);
  engine.draw(run,mode,ms,mode==='bench'&&run.time>=touch-.36&&run.time<=touch+1.11?stages:null);
  audio.update(run,rate);
  hud();
  if(mode==='bench')callbackMs=performance.now()-began;
  if(run.time>=runtime){
    if(mode==='bench'){
      // Keep the rAF clock, adaptive quality and the intervening frame times
      // across all six passes. Never count paused wall time in the report.
      laps.push(frameStats(intervals.slice(lapOffset)));
      lapOffset=intervals.length;
      if(laps.length<lapCount){
        run=new Ride(benchTape());
        raf=requestAnimationFrame(frame);
        return;
      }
      stop();
      record={frames:frameStats(intervals)};
      mode='report';layout();return;
    }
    stop();release();
    if(mode==='demo'){home();return}
    if(mode==='ride'){
      const {landed,miss,score,tape}=run;
      record={landed,miss,score,tape,frames:frameStats(intervals)};
    }
    mode='end';layout();
  } else raf=requestAnimationFrame(frame);
}
function start(next='ride'){
  stop();release();
  mode=next;paused=false;
  if(mode==='ride'||mode==='bench'){
    record=null;intervals.length=laps.length=lapOffset=0;phases.clear();log.clear();
  }
  if(mode==='bench')run=new Ride(benchTape());
  else run=new Ride(mode==='ride'?null:mode==='demo'?tricks[demo].tape():record.tape,event);
  audio.start();
  hud();layout();
  raf=requestAnimationFrame(frame);
}
function home(){
  stop();release();
  mode='home';paused=false;run=null;
  engine.cover();layout();
}
function pause(){
  if(!running())return;
  stop();release();paused=true;layout();
}
function resume(){
  if(!paused)return;
  paused=false;layout();audio.start();raf=requestAnimationFrame(frame);
}
ui.about.onclick=()=>{
  ui.credits.showModal();
  ui.details.scrollTop=0;
};
ui.benchmark.onclick=()=>{benchFlips=Number(ui.benchMode.value);ui.credits.close();start('bench')};
ui.cancelTest.onclick=home;
ui.dismiss.onclick=()=>ui.credits.close();
ui.landingDetail.onclick=()=>{
  text(ui.worstInfo,log.summary());
  ui.samples.value=log.csv();
  text(ui.copyLog,'复制逐帧数据');
  ui.diagnostics.showModal();
  ui.diagnostics.scrollTop=0;
};
ui.closeLog.onclick=()=>ui.diagnostics.close();
ui.copyLog.onclick=async()=>{
  try{
    await navigator.clipboard.writeText(ui.samples.value);
    text(ui.copyLog,'已复制');
  }catch{
    ui.samples.focus();ui.samples.select();
    text(ui.copyLog,'已选中，请长按复制');
  }
};
ui.start.onclick=()=>start();
ui.demo.onclick=()=>{demo='double';start('demo')};
ui.changeTrick.onclick=()=>{
  if(mode!=='demo'||paused)return;
  demo=tricks[demo].next;
  // Switch at the same timestamp so the release can be compared directly.
  // A fresh tape causes a clean cloth reset on a mid-flight switch.
  const target=run.time;
  run=new Ride(tricks[demo].tape());
  run.advance(target);
  layout();
};
ui.pause.onclick=pause;
ui.resume.onclick=()=>paused?resume():start(mode==='report'?'bench':'ride');
ui.other.onclick=()=>start(paused?(mode==='bench'?'bench':'ride'):'replay');
ui.back.onclick=home;
ui.leave.onclick=()=>{
  if(mode==='demo'){start();return}
  stop();mode='end';layout();
};
ui.sound.onclick=()=>ui.sound.setAttribute('aria-pressed',String(audio.toggle(running())));
ui.full.onclick=async()=>{
  try{
    if(document.fullscreenElement)await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  }catch{ui.full.hidden=true}
};
function flip(){
  if(!paused&&mode==='ride'&&run.flipNow())hud();
}
ui.flip.onpointerdown=e=>{if(e.button===0){e.preventDefault();flip()}};
ui.flip.onclick=e=>{if(e.detail===0)flip()};
function steer(v){
  dir=clamp(v,-1,1);
  run.steer(dir);
  ui.knob.style.transform='translateX('+Math.round(dir*(ui.wheel.clientWidth-54)/2)+'px)';
  ui.wheel.setAttribute('aria-valuenow',String(Math.round(dir*100)));
}
function release(){
  arrowL=arrowR=false;
  if(dir&&run)steer(0);
  held=null;
}
function drag(e){if(e.pointerId===held)steer((e.clientX-origin)/52)}
function take(e){
  if(held!==null||mode!=='ride'||paused||e.button!==0)return;
  held=e.pointerId;
  const box=ui.wheel.getBoundingClientRect();
  origin=e.target===ui.gl?e.clientX:box.x+box.width/2;
  e.currentTarget.setPointerCapture(held);
  if(e.target!==ui.gl)drag(e);
}
for(const pad of [ui.gl,ui.wheel]){
  pad.onpointerdown=take;pad.onpointermove=drag;
  pad.onpointerup=pad.onpointercancel=pad.onlostpointercapture=e=>{if(e.pointerId===held)release()};
}
function key(e){
  if(e.repeat||ui.credits.open||ui.diagnostics.open)return;
  const down=e.type==='keydown';
  if(down&&e.code==='Escape'){paused?resume():pause();return}
  if(paused)return;
  if(down&&e.code==='Space'){
    if(mode==='home'&&document.activeElement?.tagName==='BUTTON')return;
    e.preventDefault();
    if(mode==='ride')flip();
    else if(mode==='home'||mode==='end')start();
    return;
  }
  if(mode!=='ride')return;
  if(e.code==='ArrowLeft')arrowL=down;
  else if(e.code==='ArrowRight')arrowR=down;
  else return;
  steer(Number(arrowR)-Number(arrowL));
}
addEventListener('keydown',key);addEventListener('keyup',key);
addEventListener('resize',()=>{
  if(!engine||mode==='loading')return;
  engine.resize();
  if(mode==='home')engine.cover();else if(run)engine.draw(run,mode);
});
window.skyPause=pause;
addEventListener('blur',release);
addEventListener('pagehide',pause);
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
function error(e) {
  stop();console.error(e);
  ui.status.textContent='无法载入 3D 雪道，请检查 WebGL 2 支持';
  ui.bar.hidden=true;ui.retry.hidden=false;ui.loading.hidden=false;
}
ui.retry.onclick=()=>location.reload();
ui.gl.addEventListener('webglcontextlost',e=>{e.preventDefault();pause();error('Graphics context lost')});
async function init(){
  try{
    engine=createRenderer(ui.gl);
    await engine.ready;
    home();ui.loading.hidden=true;
  }catch(e){error(e)}
}
init();
