import {createHalfpipe,sampleHalfpipe} from './halfpipe.js';
import {makeMocap,sampleMocap,sampleDouble,sampleLayout,linkLayout,clearMocap} from './mocap.js';
// One 140 m line. Time and distance have a closed-form relationship, so the
// position of the lip and the length of a run do not vary with display rate.
export const runtime=10, rampD=54, finish=140, hz=120;
export const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
export function smooth(v){v=clamp(v);return v*v*(3-2*v)}
const mix=(a,b,t)=>a+(b-a)*t;
export const distanceAt=t=>12*t+.2*t*t;
export const launch=Math.sqrt(900+5*rampD)-30, airtime=2.13, touch=launch+airtime;
const {sin,cos,PI,abs,atan,exp}=Math;
export function slope(z){return .2*z+.27*sin(.109*z)+.15*sin(.164*z)}
export function lip(d){
  if(d<42||d>=59)return 0;
  return 2.6*(d<=54?((d-42)/12)**2:1-smooth((d-54)/5));
}
export function floor(x,z){
  if(abs(x)<=4)return slope(z)+lip(-z);
  const bank=smooth((abs(x)-4)/3.8);
  return slope(z)+lip(-z)*(1-bank)+bank*(.74+.22*sin(.5*z+1.6*x)+.21*cos(x*2+.27*z));
}
function grade(d){
  const g=.2+.27*.109*cos(.109*d)+.15*.164*cos(.164*d);
  return atan(g-(d<42||d>54?0:5.2*(d-42)/144));
}
const pitchOut=grade(rampD),pitchIn=grade(distanceAt(touch));
const liftY=slope(-rampD)+2.6, landY=slope(-distanceAt(touch));
const rotationTime=.94;
export const layoutTime=1.97;
const linkWindow=.46,transition=.325;
// A preloaded single gets the full laid-out arc. Later presses keep the
// shorter grab, leaving room for the existing under-rotation and recovery.
const extended=a=>a&&!a.compact&&!a.fail&&a.start+layoutTime<=touch-.045;
const pulse=(t,a,b,c)=>smooth((t-a)/(b-a))*(1-smooth((t-b)/(c-b)));
const up=t=>smooth((t-launch+1.1)/.82);
const down=t=>smooth((touch+.49-t)/.49);
export class Ride {
  constructor(events=null,notify=()=>{}){
    this.tape=events||[];
    this.mocap=makeMocap();
    this.previousPose=makeMocap();
    this.snowboard=createHalfpipe();
    this.playback=!!events;
    this.notify=notify;
    this.commands=0; this.step=0;
    this.speed=12; this.time=this.distance=this.v=this.lean=this.lane=0;
    this.axis=0;this.auto=true;
    this.tricks=[];this.landed=0;this.score=0;this.miss=false;
    this.pose();
  }
  get safe(){return this.nextTick+rotationTime<=touch-.045}
  get nextTick(){return Math.max(launch+.054,this.time,this.tricks.at(-1)?.end||0)}
  get canFlip(){
    const first=this.tricks[0];
    return this.tricks.length<2&&this.nextTick<touch-.48&&
      (!extended(first)||this.time<=first.start+linkWindow);
  }
  steer(value){
    if(this.playback||this.time>=runtime)return;
    value=clamp(value,-1,1);
    if(this.auto||value!==this.axis){
      this.auto=false;this.axis=value;this.tape.push({at:this.step,value});
    }
  }
  flipNow(){
    if(this.playback||!this.canFlip)return false;
    const start=this.nextTick,fail=!this.safe;
    const first=this.tricks[0];
    const link=!!first&&!fail&&this.time<=first.start+.5*rotationTime;
    const trick={start,end:fail?touch:start+rotationTime,fail,link};
    if(link&&extended(first)&&this.time>first.start)trick.join=this.time;
    this.tape.push({at:this.step,trick});
    this.tricks.push(trick);
    this.notify('queue');
    return true;
  }
  // Steering on snow follows a damped lateral velocity. Immediately after
  // takeoff momentum dominates and available edge force drops to zero.
  integrate(){
    const h=1/hz,t=this.step/hz;
    if(this.playback){
      while(this.tape[this.commands]?.at===this.step){
        const cmd=this.tape[this.commands++];
        if(cmd.trick)this.tricks.push(cmd.trick);
        else {this.axis=cmd.value;this.auto=false}
      }
    }
    const grounded=t<launch||t>=touch;
    const s=t<launch?t:t-touch;
    const target=(t<launch?1:-1)*2.07*sin(s*1.86)*(1-up(t)*down(t));
    const want=this.auto?clamp((target-this.lane)*6,-4,4):this.axis*4.9;
    const limit=3.35-abs(this.lane);
    const damp=want*this.lane>0?smooth(limit/(grounded?1.15:2)):1;
    const accel=grounded?8.8:1.6;
    const old=this.v;
    this.v+=(want*damp*(grounded?1:.18)-this.v)*(1-exp(-h*accel));
    this.lane=clamp(this.lane+(old+this.v)*.5*h,-3.38,3.38);
    const bend=clamp(.158*this.v+.036*(this.v-old)/h,-1,1);
    this.lean+=(bend-this.lean)*(1-exp(-h*(grounded?8:4)));
    this.step++;
  }
  advance(dt){
    if(dt<=0||this.time>=runtime)return;
    const prev=this.time;
    this.time=Math.min(runtime,this.time+dt);
    while(this.step<Math.floor(this.time*hz+1e-6))this.integrate();
    if(prev<launch&&this.time>=launch)this.notify('jump');
    if(prev<touch&&this.time>=touch){
      this.miss=this.tricks.some(a=>a.fail);
      this.landed=this.miss?0:this.tricks.length;
      this.score=[0,500,1250][this.landed];
      this.notify(this.miss?'crash':'land');
    }
    this.pose();
  }
  pose(){
    const t=this.time,d=this.distance=distanceAt(t);
    this.speed=12+.4*t;
    const first=this.tricks[0],second=this.tricks[1];
    const layout=this.layout=!!extended(first)&&!second;
    sampleHalfpipe(this.snowboard,t-launch,t-touch,!!first&&!this.tricks.at(-1).fail,layout);
    this.heading=atan(this.v/this.speed);
    this.grounded=t<launch||t>=touch;
    this.sinceLand=t>=touch?t-touch:Infinity;
    const f=clamp((t-launch)/airtime);
    this.flight=this.grounded?0:f;
    this.air=4*f*(1-f);
    // Free flight in world space. Never sample the steep back of the kicker.
    this.y=.015+(this.grounded?floor(this.lane,-d):mix(liftY,landY,f)+.5*9.81*airtime*airtime*f*(1-f));
    this.worldPitch=this.grounded?grade(d):mix(pitchOut,pitchIn,smooth(f));
    this.prepare=pulse(t,launch-.73,launch-.26,launch+.016);
    this.pop=pulse(t,launch-.25,launch+.03,launch+.36);
    const dt=t-touch;
    this.impact=this.landing=pulse(dt,0,.143,.565);
    this.recovery=pulse(dt,.18,.52,.95);
    this.stumble=this.miss?pulse(dt,0,.175,.88):0;
    this.flip=this.tuck=this.mocap.weight=0;
    if(layout){
      const u=(t-first.start)/layoutTime;
      if(u>=0&&u<=1){
        const m=sampleLayout(this.mocap,u);
        this.flip=m.turn;
        this.tuck=m.tuck;
      }else clearMocap(this.mocap);
      return;
    }
    if(t>(second||first)?.end)clearMocap(this.mocap);
    for(const a of this.tricks){
      if(t<a.start)break;
      if(t<=a.end){
        const u=clamp((t-a.start)/(a.end-a.start));
        const m=this.tricks[1]?.link
          ?sampleDouble(this.mocap,(t-this.tricks[0].start)/rotationTime)
          :sampleMocap(this.mocap,a.fail?1-(1-u)**1.27:u);
        if(second?.join&&t<second.join+transition){
          sampleLayout(this.previousPose,(t-first.start)/layoutTime);
          linkLayout(m,this.previousPose,(t-second.join)/transition);
        }
        this.flip=(a.fail?.85:1)*m.turn;
        this.tuck=m.tuck;
        break;
      }
      // A late press toes into the slope early. Carry residual rotation
      // through the impact instead of resetting the head by a half turn.
      if(a.fail&&dt<.35)this.flip=.85+.15*smooth(dt/.35);
    }
  }
}
export function exhibition(){
  return [0,1].map(i=>{
    const start=launch+.054+i*rotationTime;
    return {at:340+i*144,trick:{start,end:start+rotationTime,fail:false,link:i===1}};
  });
}

// Replay an actual late tap, with just enough time to ride out the grab.
// The demo, inspector and export must use the same release-to-snow gap.
export function wildcat(){
  const ride=new Ride()
  ride.advance(touch-rotationTime-.075)
  ride.flipNow()
  return ride.tape
}
