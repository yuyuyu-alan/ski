export const finish = 540;
export const ramps = [[32,0],[116,-2.4],[201,2.2],[289,-2.5],[383,2.6],[478,0]];
export const crystals = [[13,-3.25],[19,-2.05],[25,-.85]];
export const spinTime = .86;
for (let i=1; i<ramps.length; i++) {
  const [z,x] = ramps[i];
  for (let j=0; j<6; j++) crystals.push([z-43+7*j, ramps[i-1][1]*(1-j/5)+x*j/5]);
}
export const clamp = (x,l=0,h=1)=>Math.min(h,Math.max(l,x));
export function smooth(t) { t=clamp(t); return t*t*(3-2*t); }

// Vertical profile shared with terrain rendering and the collision surface.
export function slope(z) {
  return .15*z + .64*Math.sin(z*.085)+.32*Math.sin(z*.135);
}
export function lip(distance,x) {
  for (const [d,lane] of ramps) {
    const pos=distance-d;
    if (pos < -8 || pos > 3) continue;
    const shoulder = smooth((2.86-Math.abs(x-lane))/.76);
    return 1.42*shoulder*(pos<=0 ? (1+pos/8)**2 : 1-smooth(pos/3));
  }
  return 0;
}

export class Run {
  constructor(event=()=>{}) {
    this.event=event;
    this.phase='ready';
    this.time=this.distance=this.lean=this.lane=this.steer=0;
    this.score=this.crystals=this.landed=this.combo=0;
    this.notice=''; this.noticeLife=0;
    this.duration=this.flight=this.rotation=this.turns=this.takeOff=0;
    this.stumble=this.landing=this.nextCrystal=0;
  }
  get speed() { return (11.2+3.8*this.distance/finish)*(this.stumble>0?.52:1); }
  get air() { const f=this.duration?this.flight/this.duration:0; return 4*f*(1-f); }
  get lift() {
    if(!this.duration) return lip(this.distance,this.lane);
    // Treat the slope as an inclined plane during flight. The end height
    // follows the actual track if the player jumps onto a kicker.
    const t=this.flight/this.duration;
    const above=this.air*(this.duration>2?4.45:2.36)+this.takeOff*(1-t);
    return Math.max(above,lip(this.distance,this.lane));
  }
  get canSpin() { return this.turns<(this.duration>2?2:1) && !this.rotation && this.duration-this.flight>=.38; }
  get risky() { return this.canSpin && this.duration-this.flight<spinTime; }
  get actionLabel() {
    if (this.stumble) return '调整';
    if (!this.duration) return '起跳';
    if (this.rotation) return '翻转中';
    return !this.canSpin?'落地':this.turns?'再翻':'后空翻';
  }
  start() { if(this.phase==='ready' || this.phase==='paused') this.phase='riding'; }
  pause() {
    if(this.phase==='riding' || this.phase==='ready') this.phase='paused';
    this.steer=0;
  }
  action() {
    if(this.phase==='ready') this.start();
    if(this.phase!=='riding'||this.stumble) return;
    if(!this.duration) this.launch(lip(this.distance,this.lane)>.19);
    else if(this.canSpin) {
      this.rotation=.0001;
      this.event('flip');
    }
  }
  launch(ramp) {
    this.duration=ramp?2.55:1.78;
    this.takeOff=lip(this.distance,this.lane);
    this.turns=this.rotation=this.flight=this.noticeLife=this.landing=0;
    this.event('jump');
  }
  land() {
    this.duration=this.flight=0;
    this.landing=.36;
    this.noticeLife=1.3;
    if(this.rotation>0) {
      this.stumble=.78; this.combo=0;
      this.notice='失去平衡 · 下次早点翻转';
      this.event('crash');
    } else if(this.turns) {
      this.landed+=this.turns;
      const gain=500*this.turns+(this.turns>1?250:0)+Math.min(5,this.combo)*100;
      this.combo++; this.score+=gain;
      this.notice=(this.turns>1?'双周后空翻':'后空翻')+'  +'+gain;
      this.event('land');
    } else {
      this.combo=0;
      this.notice='腾空后再点一次';
    }
    this.rotation=this.turns=0;
  }
  advance(seconds) {
    if(this.phase!=='riding') return;
    // Real elapsed time, bounded integration step independent of display Hz.
    let remaining=Math.min(.2,seconds);
    while(remaining>1e-9 && this.phase==='riding') {
      const dt=Math.min(remaining,1/120);
      this.step(dt);
      remaining-=dt;
    }
  }
  step(dt) {
    this.time+=dt;
    this.stumble=Math.max(0,this.stumble-dt);
    this.landing=Math.max(0,this.landing-dt);
    this.noticeLife=Math.max(0,this.noticeLife-dt);
    const last=this.distance;
    this.distance=Math.min(finish,last+this.speed*dt);
    this.lean+=((this.stumble?0:this.steer)-this.lean)*(1-Math.exp(-11*dt));
    this.lane=clamp(this.lane+this.lean*dt*(this.duration?2.9:5.2),-3.9,3.9);
    const gem=crystals[this.nextCrystal];
    if (gem && this.distance>=gem[0]) {
      this.nextCrystal++;
      if(Math.abs(this.lane-gem[1])<.95 && this.air<.5 && !this.stumble) {
        this.score+=50; this.crystals++; this.event('crystal');
      }
    }
    if(this.duration) {
      this.flight+=dt;
      if(this.rotation>0) {
        this.rotation+=dt/spinTime;
        if(this.rotation>=1) { this.turns++; this.rotation=0; }
      }
      if(this.flight>=this.duration) this.land();
    } else if(!this.stumble) {
      for(const [d,x] of ramps) {
        if(last<d && this.distance>=d && Math.abs(this.lane-x)<=2.1) { this.launch(true); break; }
      }
    }
    if(this.distance>=finish && !this.duration) {
      this.phase='finished'; this.event('finish');
    }
  }
}
