import {Run,finish,clamp} from './game.js';
import {createRenderer} from './render.js';

const el=Object.fromEntries(Array.from(document.querySelectorAll('[id]'),n=>[n.id,n]));
const text=(node,s)=>{ if(node.textContent!==s)node.textContent=s; };
const hide=(node,hidden)=>{ if(node.hidden!==hidden)node.hidden=hidden; };
let engine,run=new Run(event),best=0,lastTime=0,frame=0,steerId=null;
let left=false,right=false,flash=0,ready=false;
const scoreKey='skybound.peakScore';
try{best=Math.max(0,Number(localStorage.getItem(scoreKey))||0);}catch{}
function event(name){
  if(name==='finish') {
    best=Math.max(best,run.score);
    try{localStorage.setItem(scoreKey,String(best));}catch{}
  }else if(name!=='flip'){
    window.webkit?.messageHandlers?.haptic?.postMessage(name);
  }
  if(name==='crystal'||name==='land') flash=run.time+.32;
}
function message() {
  if(run.noticeLife>0)return run.notice;
  if(run.duration) {
    if(run.rotation)return '后空翻';
    if(!run.canSpin||run.risky)return '准备落地';
    return run.turns?'再翻一圈？':'点按后空翻';
  }
  if(run.time<2.3&&!run.landed)return '对准蓝旗，自动腾空';
  return '';
}
function hud() {
  const start=run.phase==='ready', end=run.phase==='finished', overlay=end||run.phase==='paused';
  hide(el.hud,overlay);hide(el.overlay,!overlay);
  if(overlay) {
    text(el.heading,end?'抵达终点！':'已暂停');
    text(el.result,String(run.score));
    text(el.landed,String(run.landed));text(el.crystals,String(run.crystals));text(el.best,String(best));
    text(el.instruction,end?'落稳单周 +500，双周 +1250。连续成功有额外加分。':'左手拖动转向，右手起跳。腾空后趁按钮变黄，再点一次完成后空翻。');
    text(el.resume,end?'再滑一次':'继续滑行');
    hide(el.restart,end);return;
  }
  el.hud.classList.toggle('ready',start);
  hide(el.distance,start);hide(el.speed,start);hide(el.brand,!start);hide(el.hint,!start);hide(el.play,!start);
  text(el.score,String(run.score));el.points.classList.toggle('flash',flash>run.time);
  text(el.metres,Math.floor(run.distance)+' / '+finish+' m');
  el.progress.style.transform='scaleX('+Math.max(.025,run.distance/finish)+')';
  text(el.km,String(Math.round(run.speed*3.6)));
  const flying=run.duration>0;
  el.jump.style.display=flying?'none':'';
  el.spin.style.display=flying?'':'none';
  el.action.classList.toggle('lit',run.canSpin&&!run.risky);
  el.action.classList.toggle('risk',run.risky);
  text(el.label,run.actionLabel);
  const notice=start?'':message();
  hide(el.message,!notice);
  if(notice) {
    text(el.notice,notice);
    el.message.classList.toggle('box',run.noticeLife>0);
    el.message.classList.toggle('missed',!!run.stumble);
    hide(el.air,!flying);
    if(flying) {
      el.airleft.style.transform='scaleX('+(1-run.flight/run.duration)+')';
      el.airleft.classList.toggle('danger',run.risky);
    }
  }
}
function tick(now) {
  frame=0;
  if(!ready)return;
  const elapsed=lastTime?(now-lastTime)/1000:0;
  lastTime=now;
  if(elapsed>1.3&&run.phase==='riding')pause();
  run.advance(elapsed);
  engine.draw(run,now);
  hud();
  if(run.phase==='riding')schedule();
}
function schedule(){ if(!frame && ready)frame=requestAnimationFrame(tick); }
function start() {
  if(run.phase!=='riding') { run.start();lastTime=0; }
  schedule();
}
function steer(value) {
  run.steer=clamp(value,-1,1);
  el.knob.style.transform='translateX('+run.steer*65+'%)';
  el.steer.classList.toggle('active',value!==0);
}
function resetControls() {steerId=null;left=right=false;steer(0);}
function pause() {if(run.phase==='finished')return;run.pause();resetControls();hud();}
function restart() {resetControls();run=new Run(event);flash=0;start();}
function action(){if(run.phase==='ready')start();run.action();hud();}
window.skyPause=()=>{if(run.phase==='riding')pause();};
document.addEventListener('visibilitychange',()=>{if(document.hidden)window.skyPause();});
window.addEventListener('pagehide',window.skyPause);
window.addEventListener('blur',resetControls);
el.pause.onclick=pause;
el.resume.onclick=()=>run.phase==='finished'?restart():start();
el.restart.onclick=restart;
el.play.onclick=start;
// React on contact so the air-time window doesn't include the wait for touch-up.
el.action.addEventListener('pointerdown',e=>{if(e.button===0)action();});
el.action.onclick=e=>{if(e.detail===0)action();};
function motion(e) {
  if(steerId!==e.pointerId)return;
  const r=el.steer.getBoundingClientRect();
  steer(((e.clientX-r.left)/r.width-.5)*3.9);
}
el.steer.onpointerdown=e=>{
  if(steerId!==null||e.button!==0)return;
  if(run.phase==='ready')start();
  steerId=e.pointerId;el.steer.setPointerCapture(steerId);motion(e);
};
el.steer.onpointermove=motion;
el.steer.onlostpointercapture=el.steer.onpointerup=el.steer.onpointercancel=e=>{
  if(steerId===e.pointerId){steerId=null;steer(0);}
};
function keys(e) {
  if(!ready||e.repeat)return;
  const down=e.type==='keydown';
  if(e.code==='Escape' && down) {
    if(run.phase==='paused')start();else pause();return;
  }
  if(run.phase==='paused'||run.phase==='finished')return;
  if(e.code==='Space'){
    e.preventDefault();if(down)action();
  } else if(e.code==='ArrowLeft'||e.code==='ArrowRight'){
    e.preventDefault();if(down)start();
    if(e.code==='ArrowLeft')left=down;else right=down;
    steer(Number(right)-Number(left));
  }
}
window.addEventListener('keydown',keys);
window.addEventListener('keyup',keys);
window.addEventListener('resize',()=>{if(ready){engine.resize();schedule();}});
function failure(message) {
  ready=false;hide(el.loading,false);hide(el.retry,false);text(el.status,message);
}
el.retry.onclick=()=>location.reload();
el.gl.addEventListener('webglcontextlost',e=>{
  e.preventDefault();window.skyPause();failure('图形设备暂不可用');
});
el.gl.addEventListener('webglcontextrestored',()=>{
  ready=true;engine.resize();schedule();hide(el.loading,true);
});
async function load(){
  try{
    engine=createRenderer(el.gl);
    await engine.ready;
    engine.resize();engine.draw(run,0);hud();
    ready=true;hide(el.loading,true);
  }catch(error){
    console.error(error);
    failure('无法载入雪道，请使用支持 WebGL 2 的浏览器');
  }
}
load();
