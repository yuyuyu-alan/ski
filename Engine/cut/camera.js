import {launch,touch,smooth,floor,airtime,distanceAt,slope,rampD} from './game.js';
const {sin,cos,atan2,PI,max}=Math;
// At contact the board sheds its downward speed in a single physics tick.
// Round that corner for the lens alone. The compact cubic rejoins the real
// camera path with zero offset, velocity and acceleration at both ends.
const landDrop=(slope(-rampD)+2.6-slope(-distanceAt(touch)))/airtime+9.81*airtime*.5
const sweep=(t,start,stop)=>smooth((t-start)/(stop-start));

// The horizon stays level through the rotation. A second virtual camera
// follows the same simulation tape from in front of the board on replay.
export function follow(camera,w,h,r,mode){
  const cover=mode==='cover',film=mode==='replay'||mode==='demo';
  const t=r.time,aspect=w/h,wide=aspect>1.08;
  // A linked backflip is already committed well before the descent.
  // Stay alongside the board through compression, then sweep behind the
  // rider once the first burst of snow has passed. Do not cut the camera
  // when the second button is pressed, or on a failed late attempt.
  const linked=r.tricks?.[1]?.link&&!film&&!cover;
  const arc=sweep(t,launch-.48,launch+.83)*(1-sweep(t,touch-(linked?.26:.71),touch+(linked?1.19:.56)));
  const airborne=smooth(r.air);
  // Low-frequency response of a trailing operator. Follow a fraction of
  // the load in the suspension. Let the rest play out inside the frame.
  const landing=t-touch;
  const recoil=landing>0?Math.sin(15*landing)*Math.exp(-4.4*landing)*smooth(landing/.073):0;
  let yaw=-.48+.10*sin(t*1.45)-.12*r.lean-.097*r.lane-.73*arc;
  let radius=(wide?4.8:4.52)-.54*arc;
  let eye=1.94-.95*airborne-.15*arc-.11*r.impact;
  let target=.77+.04*airborne-.04*r.impact;
  // Settle alongside the bindings before contact. Leave the operator
  // low through the first compression, looking past the spray at the ridge.
  if(linked){
    const low=sweep(landing,-.74,-.04)*(1-sweep(landing,.19,.94));
    eye-=.89*low;
    target-=.077*low;
  }
  let fov=(wide?43:49)+2*arc;
  let cx=.5,cy=(wide?.566:.553)-.056*arc;
  let roll=-.033*r.lean;
  if(film){
    if(t<2.26) {
      const slide=sweep(t,0,2.26);
      yaw=-2.73+.82*slide; radius=3.76+.47*cos(t*1.47);eye=1.32-.74*slide;
    } else if(t<launch-.24) {
      const chase=sweep(t,2.26,launch-.24);
      yaw=-.28-.51*chase;eye=1.28+.29*chase;radius=4.3-.78*chase;
    } else if(t<touch+.82){
      // Drop below the board at the apex then settle near the landing
      // plane, holding the horizon level instead of following the spin.
      yaw=-1.47-.93*sweep(t,launch-.24,touch+.62);
      radius=3.64-.23*airborne;
      eye=1.06-1.17*airborne-.24*r.impact-.32*sweep(t,touch-.44,touch+.20);
    } else {
      const out=sweep(t,touch+.82,10);
      yaw=-.87+.72*out;radius=3.46+2.32*out;eye=.97+1.49*out;
    }
    // Looking across the fall line, leave room in front of the nose.
    cx=wide?.45+.052*sin(.89*t):.5;
    fov=wide?40:50;cy=.5;roll-=.044*sin(.94*t);
  }
  if(cover){
    yaw=-2.07;
    fov=wide?36:46;
    radius=wide?3.82:4.28;
    eye=1.1;target=.79;
    cx=wide?.742:.54;cy=wide?.493:.38;
    roll=.095;
  }
  if(!cover){
    eye-=.086*recoil+.042*r.prepare;
    target-=.062*recoil+.038*r.prepare;
    roll+=.007*recoil;
    if(Math.abs(landing)<.148){
      const groundSpeed=r.speed*Math.tan(r.worldPitch);
      const cushion=(landDrop-groundSpeed)*.148/6*(1-Math.abs(landing)/.148)**3;
      eye+=cushion;
      target+=cushion*.70;
    }
  }
  // Keep the full board and glove span in the portrait safe area.
  radius=max(radius, (cover?.89:1.015+.227*sweep(t,launch-.36,launch+.46)*(1-sweep(t,touch-.44,touch+.40)))/(aspect*Math.tan(fov*PI/360)));
  const x=r.lane+radius*sin(yaw),z=-r.distance+radius*cos(yaw);
  // Low tracking shots can pass behind the crest. Ease the lens up before
  // the near plane intersects snow, keeping the same aim on the rider.
  const need=floor(x,z)+.38-r.y-eye;
  if(need>-.18)eye+=need>=.18?need:(need+.18)**2/.72;
  const pitch=atan2(eye-target,radius);
  camera.position.set(x,r.y+eye,z);
  camera.rotation.set(-pitch,yaw,roll,'YXZ');
  camera.fov=fov;
  camera.setViewOffset(w,h,(.5-cx)*w,(.5-cy)*h,w,h);
}
