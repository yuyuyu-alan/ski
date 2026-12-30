import layoutArms from './motion/layout/exit.json' with {type:'json'}
import grabArms from './motion/wildcat/exit.json' with {type:'json'}
import data from './motion/halfpipe/sample.json' with {type:'json'}

const {sin,cos,atan2,min,max,tanh}=Math
const ease=x=>(x=min(1,max(0,x)),x*x*(3-2*x))
const limb=()=>({wrist:[0,0,0],elbow:[0,0,0],bend:0})

// One buffer per run. Kit proportions differ from the athlete, so the rig
// uses the capture for reach and bend directions, never for bone lengths.
export function createHalfpipe() {
  return {weight:0,catchWeight:0,catchAngles:[0,0,0],settle:new Float64Array(4),
    joints:new Float32Array(30),arms:[limb(),limb()],
    lateral:0,rise:0,seat:0,hinge:0,bank:0,twist:0,look:0}
}

export function sampleHalfpipe(out, fromLip, fromTouch, fromFlip=false, layout=false) {
  const arms=layout?layoutArms:grabArms
  out.catchWeight=0
  out.settle.fill(0)
  const launch=fromLip<.5
  const clip=launch?data.takeoff:data.landing
  const t=launch?fromLip:fromTouch
  const p=(t-clip.start)*data.hz
  const count=clip.rows.length
  if(p<=0||p>=count-1) {
    out.weight=0
    return
  }
  // Blend out before the video pose reaches full tuck. The landing weight
  // is additionally attenuated on a delayed flip by the rider.
  // Blending is in seconds and independent of the bake frequency.
  const seconds=p/data.hz,tail=(count-1-p)/data.hz
  out.weight=ease(seconds/(launch?.40:.30))*ease(tail/(launch?16/60:29/60))
  const i=Math.floor(p), a=clip.rows[i], b=clip.rows[i+1], q=out.joints
  for(let k=0;k<30;k++) q[k]=a[k]+(p-i)*(b[k]-a[k])
  // Match the timing of the load transfer and shoulder counter-rotation
  // without inheriting the lateral travel or spin of the halfpipe 360.
  const azimuth=atan2(q[11]-q[8],q[9]-q[6])
  out.lateral=.062*tanh((q[0]+(launch?.145:.042))*9)
  out.rise=.046*tanh((q[1]-(launch?.752:.792))*15)
  out.seat=.049*tanh((q[2]-(launch?-.03:.095))*6)
  out.hinge=.148*tanh((q[2]-q[5]-.103)*6)
  out.bank=.145*tanh((q[10]-q[7])*10)
  out.twist=-.245*tanh((azimuth-.49)*1.48)
  out.look=.14*tanh((q[3]-q[0]) * 7)
  // Bring wrist and elbow vectors into a snowboarder's open stance.
  const c=cos(.51-azimuth),s=sin(.51-azimuth)
  for(let j=0;j<2;j++) {
    const shoulder=6+j*3, arm=out.arms[j]
    for(let k=0;k<2;k++) {
      const idx=shoulder+6+6*k, target=k?arm.wrist:arm.elbow
      const x=q[idx]-q[shoulder], z=q[idx+2]-q[shoulder+2]
      target[0]=c*x-s*z
      target[1]=q[idx+1]-q[shoulder+1]
      target[2]=s*x+c*z
    }
    arm.bend=.2*tanh((q[24+3*j]-q[0]+(j?-.15:.15))*8)
    // At the end of the flip the leading arm reaches down, then lifts
    // while the trailing arm drops. Use the actual fitted postures for
    // this sweep and retain the IMU track for loading and balance.
    if(fromFlip&&!launch&&t>-.18&&t<.68){
      const w=.87*ease((t+.18)/.22)*ease((.68-t)/.36)
      // Wildcat frames 82–110 span the catch. Frame 90 is the
      // estimated board contact. Retiming preserves 417 ms of follow-through.
      const f=min(arms.length-1,max(0,layout?18+t*100:8+t*48)),i=min(arms.length-2,Math.floor(f))
      if(j===0){
        // The torso starts flexing ahead of the leg compression. Preserve
        // a component of the on-snow IMU lean to match our steeper landing.
        out.catchWeight=.79*ease((t+.18)/.18)*ease((.53-t)/.35)
        // Add only the measured pelvic travel relative to contact.
        // The IMU and game already supply the main compression impulse.
        if(!layout){
          const w=out.catchWeight*ease((t+.09)/.13)
          const h=arms[i],n=arms[i+1],base=arms[8]
          out.lateral+=w*.23*(h[15]+(n[15]-h[15])*(f-i)-base[15])
          out.rise+=w*.29*(h[16]+(n[16]-h[16])*(f-i)-base[16])
          out.seat+=w*.18*(h[17]+(n[17]-h[17])*(f-i)-base[17])
          // Preserve changes in pelvis yaw/roll and neck pitch/roll
          // relative to first contact. Do not inherit the source stance
          // or guess the direction of the eyes from the back of a helmet.
          for(let k=0;k<4;k++){
            const c=18+k
            out.settle[k]=w*(h[c]+(n[c]-h[c])*(f-i)-base[c])
          }
        }
        for(let k=0;k<3;k++){
          const a=arms[i][12+k],b=arms[i+1][12+k]
          out.catchAngles[k]=a+(b-a)*(f-i)
        }
      }
      for(let k=0;k<6;k++) {
        const c=(j?0:6)+k,v=k<3?arm.wrist:arm.elbow
        const pos=arms[i][c]+(arms[i+1][c]-arms[i][c])*(f-i)
        v[k%3]+=w*(pos-v[k%3])
      }
    }
  }
}
