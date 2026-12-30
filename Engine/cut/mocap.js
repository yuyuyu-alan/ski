import layout from './motion/layout/sample.json' with {type:'json'}
import keys from './motion/wildcat/sample.json' with {type:'json'}

// Each offline fit follows one real jump. All positions here are in the
// deck's moving frame (+X nose, +Y up, −Z toe edge). Reuse the same
// buffers for every tick. No video decoding or inference runs on device.
const clamp=t=>Math.min(1,Math.max(0,t))
const smooth=t=>clamp(t)**2*(3-2*clamp(t))
const vec=()=>[0,0,0]
export function makeMocap(){
  return {
    video:true,channels:new Float64Array(keys[0].length),pelvis:[0,0],neck:[0,0],hip:vec(),chest:vec(),head:vec(),poles:[0,0],
    leftWrist:vec(),rightWrist:vec(),leftElbow:vec(),rightElbow:vec(),
    weight:0,turn:0,tuck:0,grip:0,edge:0,yaw:0
  }
}

// Monotone cubic interpolation keeps velocity continuous between samples,
// without overshoot on channels that reverse near a binding or a knee.
// Tangents are calculated once. Both sides of a linked trick use them.
const scale=keys.length-1
const derivatives=track=>track.map((row,i)=>row.map((value,j)=>{
  if(!i||i===track.length-1)return 0
  const a=value-track[i-1][j],b=track[i+1][j]-value
  return a*b<=0?0:2*a*b/(a+b)
}))
const slopes=derivatives(keys),straight=derivatives(layout)
function vector(out,src,i){
  out[0]=src[i];out[1]=src[i+1];out[2]=src[i+2]
}
function sample(m,progress,keys,slopes,extended){
  const scale=keys.length-1
  const u=clamp(progress),q=u*scale,i=Math.min(scale-1,Math.floor(q)),t=q-i
  const a=keys[i],b=keys[i+1],da=slopes[i],db=slopes[i+1],v=m.channels
  const alpha=t*t*(3-2*t),left=t*(1-t)*(1-t),right=t*t*(t-1)
  for(let j=0;j<v.length;j++)v[j]=(1-alpha)*a[j]+alpha*b[j]+left*da[j]+right*db[j]
  m.weight=extended?smooth(u/.145)*smooth((1-u)/.128):smooth(u/.205)*smooth((1-u)/.223)
  m.turn=v[0];m.edge=v[1];m.yaw=v[2]
  vector(m.hip,v,3)
  vector(m.chest,v,6)
  m.poles[1]=v[9];m.poles[0]=v[10]
  vector(m.rightElbow,v,11)
  vector(m.leftElbow,v,14)
  vector(m.rightWrist,v,17)
  vector(m.leftWrist,v,20)
  m.pelvis[0]=v[23];m.pelvis[1]=v[24]
  m.neck[0]=v[25];m.neck[1]=v[26]
  vector(m.head,v,27)
  if(extended){
    // The layout has a small knee break, without a board grab. Most of
    // the extension is already in the hip and pole targets.
    m.tuck=.12*m.weight*smooth((.811-m.hip[1])/.1)
    m.grip=0
    return m
  }
  // Hip compression drives the board lift, rather than a generic tuck
  // envelope. Hand to board proximity spans roughly frames 30–80.
  m.tuck=m.weight*smooth((.793-m.hip[1])/.329)
  m.grip=smooth((u-.062)/.16)*smooth((.943-u)/.096)
  return m
}

export function sampleMocap(m,progress){
  return sample(m,progress,keys,slopes,false)
}

export function sampleLayout(m,progress){
  return sample(m,progress,layout,straight,true)
}

// If the player asks for a second rotation just after takeoff, switch
// poses on the flight path, not at the instant of the tap. This blend
// ends before sampleDouble wraps its turn counter for the first time.
const groups=['hip','pelvis','poles','neck','chest','head','leftElbow','rightElbow','leftWrist','rightWrist']
const scalar=['edge','yaw','weight','turn','grip','tuck']
export function clearMocap(m){
  // Retire the final sample once. A 60 Hz and a 120 Hz replay generally
  // leave the clip on different samples even though both weights are zero.
  if(!m.turn)return
  for(const group of groups)m[group].fill(0)
  for(const k of scalar)m[k]=0
  m.channels.fill(0)
}
export function linkLayout(m,from,blend){
  const t=smooth(blend)
  for(const field of groups){
    const a=m[field],b=from[field]
    for(let j=0;j<a.length;j++)a[j]=b[j]+(a[j]-b[j])*t
  }
  for(const k of scalar)m[k]=from[k]+(m[k]-from[k])*t
  return m
}

// Preserve the exact first half up to the last opportunity to link.
// This extra revolution is authored, not a second observation. Bridge
// angular velocities while continuing through the measured compact pose.
const first=.50,last=.55,span=1+last-first
const rate=i=>scale*slopes[i][0]
const start=keys[40][0],finish=1+keys[44][0]
const tangentIn=span*rate(40),tangentOut=span*rate(44)
export function sampleDouble(m,progress){
  if(progress<=first||progress>=1+last)return sampleMocap(m,progress<=first?progress:progress-1)
  const u=(progress-first)/span,check=Math.sin(Math.PI*u)**2
  // The compact pose moves into the hold, briefly counter-rotates and
  // flows out at the recorded speed. Match the time derivative at both
  // splices as well as the orientation and angular velocity.
  const pump=span*(u*(1-u)**7-(1-u)*u**7)
  sampleMocap(m,first+(last-first)*smooth(u)+pump)
  m.turn=start+u*(tangentIn+u*(3*(finish-start)-2*tangentIn-tangentOut
    +u*(tangentIn+tangentOut-2*(finish-start))))
  if(m.turn>=1)m.turn-=1
  m.chest[1]-=.135*check
  m.chest[2]+=.061*check
  m.yaw+=.26*check
  m.rightWrist[0]+=.094*check
  m.rightWrist[1]+=.087*check
  // A small secondary pump keeps the free arm and knees alive through
  // the inserted turn. The correction and its slope vanish at the joins.
  const shift=Math.sin(2*Math.PI*u)*check
  m.poles[0]+=.134*shift
  m.poles[1]-=.077*shift
  m.hip[1]+=.024*shift
  m.pelvis[0]+=.13*check
  m.rightElbow[2]-=.076*shift
  m.neck[1]+=.12*check
  return m
}
