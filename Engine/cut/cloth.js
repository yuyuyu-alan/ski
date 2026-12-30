import {createContacts} from './contact.js'

// Reduced-order garment dynamics. Each panel has an elastic ring of masses
// around the body. The sewn edges are fixed and displacement fades to zero
// there. At each mass we solve radial puffing and axial sliding separately.
const hz=120, h=1/hz, n=8, arc=2*Math.PI/n
const {sin,cos,abs,max,min}=Math
const limit=(x,m)=>max(-m,min(x,m))
const ring=()=>new Float32Array(n)
const sx=ring(),sz=ring()
for(let i=0;i<n;i++) { sx[i]=sin(i*arc); sz[i]=cos(i*arc) }

function panel(T,bone,localY,profile,radius,extension,elasticity) {
  const vector=()=>new T.Vector3()
  return {
    bone,localY,profile,radius,extension,elasticity,
    damping:Math.sqrt(elasticity)*.66,
    d:ring(), v:ring(), lift:ring(), vy:ring(),
    anchor:vector(), velocity:vector(), wind:vector(), accel:vector(),
    oldWind:vector(), oldAccel:vector()
  }
}

// The detailed suit mixes fixed features and moving fabric throughout the
// index buffer. Pack each panel once, leaving the static vertices at the end.
// Triangle order, skin weights and pose correctives all stay in lockstep.
function pack(g,panels) {
  const dest=new Int32Array(g.attributes.position.count).fill(-1)
  let count=0
  for(const band of panels) {
    const w=band.weights
    band.start=count*3
    for(let k=0;k<w.length;k+=8) {
      const src=w[k]/3
      if(dest[src]!==-1)throw new Error('Cloth panels must have disjoint support')
      dest[src]=count
      w[k]=3*count++
    }
  }
  const range={start:0,count:3*count}
  for(let i=0;i<dest.length;i++)if(dest[i]===-1)dest[i]=count++
  const attributes=Object.values(g.attributes).concat(Object.values(g.morphAttributes).flat())
  for(const {array,itemSize} of attributes) {
    const source=array.slice()
    for(let i=0;i<dest.length;i++) {
      const j=dest[i]*itemSize
      for(let k=0;k<itemSize;k++)array[j+k]=source[i*itemSize+k]
    }
  }
  const index=g.index.array
  for(let i=0;i<index.length;i++)index[i]=dest[index[i]]
  return range
}

function dirty(attr,range) {
  // Three clears the ranges on upload. Reuse the same descriptor even
  // when multiple poses arrive before the renderer consumes this frame.
  attr.updateRanges[0]=range
  attr.needsUpdate=true
}

// Cached support functions let the small physical cage deform the detailed
// geometry and attachments (zipper, seams, pockets) without new draw calls.
function garment(T,mesh,panels,reduced) {
  const g=mesh.geometry, p=g.attributes.position, normal=g.attributes.normal
  const positions=p.array,normals=normal.array
  p.setUsage(T.DynamicDrawUsage)
  if(!reduced)normal.setUsage(T.DynamicDrawUsage)
  // The existing pose-corrective blend shape must add to the moving base.
  if(!g.morphTargetsRelative) {
    for(const key of ['position','normal']) {
      const base=g.attributes[key].array
      for(const attr of g.morphAttributes[key]||[]) {
        for(let i=0;i<base.length;i++)attr.array[i]-=base[i]
      }
    }
    g.morphTargetsRelative=true
  }
  for(const band of panels) {
    // Vertices sharing a pair of spring masses form one contiguous run.
    // Their displacement gradients are identical throughout the sector.
    const sectors=Array.from({length:n},()=>[])
    let length=0
    for(let i=0;i<positions.length;i+=3) {
      const x=positions[i], y=positions[i+1], z=positions[i+2]
      const r=Math.hypot(x,z)
      if(r<.001)continue
      const u=x/r, w=z/r
      const support=band.profile(y,r,w)
      if(support<=0)continue
      const da=(band.profile(y+.002,r,w)-band.profile(y-.002,r,w))/.004
      const j=Math.atan2(x,z)/arc+n, sector=Math.floor(j)%n
      sectors[sector].push(i,sector,j-Math.floor(j),u,w,support,da,
        normals[i]*u+normals[i+2]*w)
      length+=8
    }
    band.weights=new Float32Array(length)
    band.ends=new Uint32Array(n)
    let offset=0
    for(let j=0;j<n;j++) {
      band.weights.set(sectors[j],offset)
      offset+=sectors[j].length
      band.ends[j]=offset
    }
  }
  const range=pack(g,panels)
  return {mesh,p,normal,panels,range}
}

// Once contact sites have been selected, replace the setup records with a
// single sequential stream per panel. Fold the support into each radial
// direction once. Software needs only the first seven values per vertex.
function bake({p,normal,panels},reduced) {
  const pos=p.array,norm=normal.array,stride=reduced?7:12
  for(const band of panels) {
    const w=band.weights, data=band.data=new Float32Array(w.length/8*stride)
    for(let j=0;j<n;j++)band.ends[j]=band.ends[j]/8*stride
    for(let k=0,j=0,i=band.start;k<w.length;k+=8,j+=stride,i+=3) {
      data[j]=w[k+2]
      data[j+1]=w[k+3]*w[k+5]; data[j+2]=w[k+5]; data[j+3]=w[k+4]*w[k+5]
      data[j+4]=pos[i]; data[j+5]=pos[i+1]; data[j+6]=pos[i+2]
      if(!reduced) {
        data[j+7]=w[k+6]; data[j+8]=w[k+7]
        data[j+9]=norm[i]; data[j+10]=norm[i+1]; data[j+11]=norm[i+2]
      }
    }
    band.weights=null
  }
}

function deform(garment,reduced) {
  const {p,normal,panels,range}=garment, pos=p.array, norm=normal.array
  for(let a=0;a<panels.length;a++) {
    const {data,d,lift,radius,start,ends}=panels[a], invSpacing=1/(arc*radius)
    let k=0,i=start
    for(let j=0;j<n;j++) {
      const next=(j+1)&7,end=ends[j]
      const r=d[j],y=lift[j],dr=d[next]-r,dy=lift[next]-y
      if(reduced) {
        for(;k<end;k+=7,i+=3) {
          const t=data[k], push=r+t*dr
          pos[i]=data[k+4]+data[k+1]*push
          pos[i+1]=data[k+5]+data[k+2]*(y+t*dy)
          pos[i+2]=data[k+6]+data[k+3]*push
        }
        continue
      }
      for(;k<end;k+=12,i+=3) {
        const t=data[k],x=data[k+1],w=data[k+2],z=data[k+3]
        const push=r+t*dr, rise=y+t*dy
        pos[i]=data[k+4]+x*push
        pos[i+1]=data[k+5]+w*rise
        pos[i+2]=data[k+6]+z*push
        // First-order inverse-transpose of the panel displacement field.
        // Fragment shading normalizes it, retaining the sculpted wrinkles.
        const nr=data[k+8], ny=data[k+10]
        const turn=(nr*dr+ny*dy)*invSpacing
        norm[i]=data[k+9]-z*turn
        norm[i+1]=ny-data[k+7]*(nr*push+ny*rise)
        norm[i+2]=data[k+11]+x*turn
      }
    }
  }
  dirty(p,range)
  if(!reduced)dirty(normal,range)
}

// Contact and spring integration still run at 120 Hz. On a phone, stream
// the 88 sector endpoints and gradients instead of rewriting both vertex
// buffers of each skinned mesh while previous frames may still use them.
function bindFabric(T,garments,bands) {
  const sectors=new Float32Array(bands.length*n*4)
  for(const {mesh,p,panels} of garments){
    const push=new Float32Array(p.count*4),bend=new Float32Array(p.count*4)
    for(const band of panels){
      const w=band.weights,base=bands.indexOf(band)*n
      for(let k=0;k<w.length;k+=8){
        const i=4*w[k]/3
        push[i]=w[k+3]*w[k+5]; push[i+1]=w[k+5]; push[i+2]=w[k+4]*w[k+5]
        push[i+3]=base+w[k+1]
        bend[i]=w[k+2]; bend[i+1]=w[k+6]; bend[i+2]=w[k+7]; bend[i+3]=1/(arc*band.radius)
      }
      band.weights=null
    }
    mesh.geometry.setAttribute('fabricPush',new T.BufferAttribute(push,4))
    mesh.geometry.setAttribute('fabricBend',new T.BufferAttribute(bend,4))
  }
  const mat=garments[0].mesh.material, decorate=mat.onBeforeCompile,key=mat.customProgramCacheKey()
  mat.customProgramCacheKey=()=>key+'-fabric-'+sectors.length
  mat.onBeforeCompile=function(shader,renderer) {
    decorate.call(this,shader,renderer)
    shader.uniforms.fabricSectors={value:sectors}
    shader.vertexShader=`
      uniform vec4 fabricSectors[${sectors.length/4}];
      attribute vec4 fabricPush, fabricBend;
    `+shader.vertexShader
      .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
        vec4 sector=fabricSectors[int(fabricPush.w)];
        vec2 movement=sector.xy+fabricBend.x*sector.zw;
        vec2 facing=vec2(fabricBend.z,objectNormal.y);
        float turn=dot(facing,sector.zw)*fabricBend.w;
        objectNormal.xz+=vec2(-fabricPush.z,fabricPush.x)*turn;
        objectNormal.y-=fabricBend.y*dot(facing,movement);`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        transformed+=fabricPush.xyz*movement.xyx;`)
      .replace('localFabric = position;', 'localFabric = transformed;')
  }
  return ()=>{
    let k=0
    for(let i=0;i<bands.length;i++){
      const {d,lift}=bands[i]
      for(let j=0;j<n;j++){
        const b=(j+1)&7
        sectors[k++]=d[j];sectors[k++]=lift[j]
        sectors[k++]=d[b]-d[j];sectors[k++]=lift[b]-lift[j]
      }
    }
  }
}

function integrate(b,t,blend,index) {
  const {d,v,lift,vy,wind,accel,oldWind,oldAccel,elasticity:k,damping,extension}=b
  const a=1-blend
  const wx=oldWind.x*a+wind.x*blend, wy=oldWind.y*a+wind.y*blend, wz=oldWind.z*a+wind.z*blend
  const ax=oldAccel.x*a+accel.x*blend, ay=oldAccel.y*a+accel.y*blend, az=oldAccel.z*a+accel.z*blend
  // Quadratic air pressure with time-varying wake turbulence. Downwind
  // panels puff out; windward cloth is constrained by padded body contact.
  const windSpeed=Math.sqrt(wx*wx+wy*wy+wz*wz)
  const wake=sin(t*31+index)*.24+sin(t*47+index*2)*.11
  const pressure=windSpeed*(.098+.04*wake)
  for(let i=0;i<n;i++) {
    const before=(i+7)&7, after=(i+1)&7
    const facing=wx*sx[i]+wz*sz[i]
    const liftForce=pressure*(wy*.72+abs(facing)*(.37+wake))
    const outward=pressure*(facing+windSpeed*(.19+wake*.48))+ax*sx[i]+az*sz[i]
    const tension=295*(d[before]+d[after]-2*d[i])
    const shear=255*(lift[before]+lift[after]-2*lift[i])
    v[i]+=h*(outward+tension-k*d[i]-damping*v[i])
    vy[i]+=h*(liftForce+ay+shear-.86*k*lift[i]-damping*vy[i])
  }
  // Semi-implicit Euler followed by unilateral contact and stretch limits.
  for(let i=0;i<n;i++) {
    const r=d[i]+h*v[i], y=lift[i]+h*vy[i]
    const bounded=max(-extension*.22,min(extension,r)), slide=limit(y,extension*.76)
    d[i]=bounded; lift[i]=slide
    if(r!==bounded)v[i]*=-.09
    if(y!==slide)vy[i]*=-.09
  }
}

export function createCloth(T,reduced,{root,hips,chest,lumbar,jacket,rig,arms,legs},usePalette=false) {
  const garments=[], bands=[]
  const attach=(mesh,...list)=>{
    garments.push(garment(T,mesh,list,reduced))
    bands.push(...list)
  }
  const bell=(centre,width)=>y=>{
    const u=max(0,1-abs(y-centre)/width)
    return u*u*(3-2*u)
  }
  // Support is disjoint across panel boundaries. Leave the front placket
  // taut and limit hood travel near the helmet and neck.
  const hem=bell(-.066,.135), waist=bell(.151,.081), hood=bell(.479,.09)
  attach(jacket,
    panel(T,hips,-.063,(y,r,z)=>hem(y)*min(1,r/.185)*(1+.61*min(0,z)),.21,.044,647),
    panel(T,lumbar,.078,(y,r,z)=>waist(y)*(1+.55*min(0,z)),.18,.018,1290),
    panel(T,chest,.207,(y,r,z)=>hood(y)*min(1,r/.165)*max(0,z*.67+.33),.17,.038,720))
  for(let i=0;i<2;i++) {
    const {arm,forearm,thigh,shin}=rig[i]
    attach(arms[i].upper,panel(T,arm,-.176,bell(.116,.123),.091,.017,1280))
    attach(arms[i].lower,panel(T,forearm,-.105,bell(.14,.093),.078,.015,1590))
    attach(legs[i].thigh,panel(T,thigh,-.191,bell(.219,.166),.106,.017,1550))
    attach(legs[i].shin,panel(T,shin,-.237,bell(.103,.101),.091,.018,1280))
  }

  const contacts=createContacts(T,root,garments,reduced)
  const upload=usePalette?bindFabric(T,garments,bands):null
  if(!upload)for(const garment of garments)bake(garment,reduced)
  const point=new T.Vector3(),velocity=new T.Vector3(),inverse=new T.Quaternion()
  let last=-1,tick=0,source,altitude
  function step(frame) {
    const {time=0,speed=12,heading=0,worldPitch=0,tape}=frame
    const dt=time-last
    const reset=last<0||time<last||dt>.25||source!==tape
    if(!reset&&dt===0)return
    // Rebase after seeks, restarts, entering replay or returning to the
    // cover. Never turn a camera cut or a paused tab into a force impulse.
    if(reset)tick=Math.floor(time*hz+1e-7)
    const next=Math.floor(time*hz+1e-7)
    hips.updateWorldMatrix(true,true)
    contacts.sample(reset)
    const vertical=!reset&&Number.isFinite(frame.y)&&Number.isFinite(altitude)
      ? (frame.y-altitude)/dt : -speed*sin(worldPitch)
    altitude=frame.y
    const lateral=speed*Math.tan(heading)
    for(let i=0;i<bands.length;i++) {
      const b=bands[i]
      point.set(0,b.localY,0).applyMatrix4(b.bone.matrixWorld).sub(root.position)
      inverse.setFromRotationMatrix(b.bone.matrixWorld).invert()
      if(reset) {
        b.d.fill(0); b.v.fill(0); b.lift.fill(0); b.vy.fill(0)
        b.velocity.set(lateral,vertical,-speed)
      }
      velocity.subVectors(point,b.anchor).multiplyScalar(reset?0:1/dt)
      velocity.x+=lateral; velocity.y+=vertical; velocity.z-=speed
      b.anchor.copy(point)
      b.oldAccel.copy(b.accel); b.oldWind.copy(b.wind)
      // Track the velocity of each moving attachment rather than injecting
      // a scripted landing impulse. The low-pass also filters capture noise.
      b.accel.subVectors(b.velocity,velocity).multiplyScalar(1/(.067+max(0,dt))).clampLength(0,46)
      b.accel.y-=9.81
      b.accel.applyQuaternion(inverse)
      b.velocity.lerp(velocity,reset?1:dt/(.067+dt))
      b.wind.copy(b.velocity).negate().applyQuaternion(inverse)
      if(reset) { b.oldWind.copy(b.wind);b.oldAccel.copy(b.accel) }
    }
    // A short wind-only warmup settles an isolated cover or seek frame.
    const first=reset?max(1,next-17):tick+1
    for(let j=first;j<=next;j++) {
      const t=j*h, blend=reset?1:min(1,max(0,(t-last)/dt))
      for(let i=0;i<bands.length;i++)integrate(bands[i],t,blend,i)
      contacts.solve(blend)
    }
    if(next!==tick||reset){
      if(upload)upload()
      else for(let i=0;i<garments.length;i++)deform(garments[i],reduced)
    }
    tick=next;source=tape;last=time
  }
  return {step}
}
