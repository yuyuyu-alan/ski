// Contact is solved in the same radial/axial coordinates as cloth.js. Each
// site samples a real skinned vertex, and spreads its impulse to the two
// spring masses that deform that vertex. Distances are in metres.
const {min,max,sqrt}=Math
const diagnostics=new WeakMap()
// Last 120 Hz tick. depth is the sum (metres) of overlapping distances
// before projection. Setting enabled=false keeps detection on for A/B tests.
export const contactStats = root=>diagnostics.get(root)

// Sample three latitudes, excluding the sewn ends. Select from the garment
// itself so authored folds, anchors and the reduced LOD follow the same rule.
function samples(mesh,band,reduced) {
  const {position,skinIndex,skinWeight}=mesh.geometry.attributes
  const morph=mesh.geometry.morphAttributes.position?.[0]
  const sectors=reduced?12:16, bins=new Array(3*sectors)
  const w=band.weights
  const centre=band.localY+band.bone.matrixWorld.elements[13]-mesh.position.y
  for(let k=0;k<w.length;k+=8) {
    const i=w[k]/3, a=w[k+1], b=(a+1)%8
    const t=w[k+2], support=w[k+5]
    if(support<.25)continue
    const x=position.getX(i),y=position.getY(i),z=position.getZ(i)
    const phase=(a+t)*sectors/8, col=Math.round(phase)
    const row=max(-1,min(1,Math.round((y-centre)/.044)))
    const bin=(row+1)*sectors+col%sectors
    const score=(phase-col)**2+((y-centre-.044*row)/.044)**2
    if(bins[bin]&&score>=bins[bin].score)continue
    bins[bin]={
      score,band,a,b,wa:(1-t)*support,wb:t*support,
      boneA:skinIndex.getX(i),boneB:skinIndex.getY(i),blend:skinWeight.getY(i),
      x:x+mesh.position.x,y:y+mesh.position.y,z:z+mesh.position.z,
      dx:morph?.getX(i)||0,dy:morph?.getY(i)||0,dz:morph?.getZ(i)||0,
      ux:w[k+3],uz:w[k+4]
    }
  }
  return bins.filter(Boolean)
}

function patch(mesh,band,reduced) {
  const sites=samples(mesh,band,reduced)
  // Padded fabric contact discs represented by small spheres. The span
  // reflects the denser sampling of the limb panels vs the torso.
  const radius=min(.023,.013+.052*band.radius)
  const basis=()=>new Float32Array(sites.length*9)
  return {mesh,sites,band,radius,old:basis(),now:basis(),scratch:basis(),frame:null,
    near:new Uint16Array(sites.length),
    xyz:new Float32Array(sites.length*3),dr:new Float32Array(8),dy:new Float32Array(8),
    count:new Float32Array(8),x0:0,x1:0,y0:0,y1:0,z0:0,z1:0}
}

// Interpolate attachment positions and their two displacement axes in
// board space, keeping large flips and downhill translation out of the solve.
function capture(p,skin,reset) {
  const prior=p.old
  p.old=p.now
  p.now=prior
  const m=p.mesh.morphTargetInfluences?.[0]||0,out=p.now
  for(let j=0,k=0;j<p.sites.length;j++,k+=9) {
    const s=p.sites[j],a=skin[s.boneA].elements,b=skin[s.boneB].elements
    const t=s.blend,h=1-t
    const x=s.x+m*s.dx,y=s.y+m*s.dy,z=s.z+m*s.dz
    for(let r=0;r<3;r++) {
      const u=h*a[r]+t*b[r],v=h*a[r+4]+t*b[r+4],w=h*a[r+8]+t*b[r+8]
      out[k+r]=u*x+v*y+w*z+h*a[r+12]+t*b[r+12]
      out[k+r+3]=u*s.ux+w*s.uz
      out[k+r+6]=v
    }
  }
  if(reset)p.old.set(out)
}

function locate(p,t) {
  const {xyz,band,now,old}=p, {d,lift}=band
  // At the latest sample the solver can read the attachment frame directly.
  const frame=p.frame=t===1?now:p.scratch
  if(t!==1)for(let k=0;k<frame.length;k++)frame[k]=old[k]+(now[k]-old[k])*t
  let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity
  for(let j=0,k=0;j<p.sites.length;j++,k+=9) {
    const {a,b,wa,wb}=p.sites[j]
    const push=d[a]*wa+d[b]*wb,rise=lift[a]*wa+lift[b]*wb
    const x=frame[k]+push*frame[k+3]+rise*frame[k+6]
    const y=frame[k+1]+push*frame[k+4]+rise*frame[k+7]
    const z=frame[k+2]+push*frame[k+5]+rise*frame[k+8]
    xyz[3*j]=x; xyz[3*j+1]=y; xyz[3*j+2]=z
    x0=min(x0,x);x1=max(x1,x);y0=min(y0,y);y1=max(y1,y);z0=min(z0,z);z1=max(z1,z)
  }
  p.x0=x0;p.x1=x1;p.y0=y0;p.y1=y1;p.z0=z0;p.z1=z1
  p.dr.fill(0);p.dy.fill(0);p.count.fill(0)
}

function displace(p,s,r,y,scale) {
  const {a,b,wa,wb}=s
  p.dr[a]+=r*scale*wa;p.dr[b]+=r*scale*wb
  p.dy[a]+=y*scale*wa;p.dy[b]+=y*scale*wb
  p.count[a]+=wa;p.count[b]+=wb
}

// Project the contact normal onto the four degrees of freedom on each
// side. A little compliance avoids singularities at grazing incidence.
function pair(a,b,stats) {
  const gap=a.radius+b.radius, sq=gap*gap
  if(a.x0>b.x1+gap||b.x0>a.x1+gap||a.y0>b.y1+gap||b.y0>a.y1+gap||
     a.z0>b.z1+gap||b.z0>a.z1+gap)return
  const u=a.frame,v=b.frame,p=a.xyz,q=b.xyz
  const x0=b.x0-gap,x1=b.x1+gap,y0=b.y0-gap,y1=b.y1+gap,z0=b.z0-gap,z1=b.z1+gap
  const near=b.near
  let count=0
  const before=stats.contacts
  for(let i=0;i<p.length;i+=3) {
    const x=p[i],y=p[i+1],z=p[i+2]
    if(x<x0||x>x1||y<y0||y>y1||z<z0||z>z1)continue
    if(!count) {
      // Clip the other side once too, preserving the order of impulses.
      // The extra micron covers Float32 rounding of board-space points.
      const pad=gap+1e-6
      const u0=a.x0-pad,u1=a.x1+pad,v0=a.y0-pad,v1=a.y1+pad,w0=a.z0-pad,w1=a.z1+pad
      for(let k=0;k<q.length;k+=3) {
        if(q[k]<u0||q[k]>u1||q[k+1]<v0||q[k+1]>v1||q[k+2]<w0||q[k+2]>w1)continue
        near[count++]=k
      }
      if(!count)return
    }
    stats.tests+=count
    for(let f=0;f<count;f++) {
      const j=near[f]
      const dx=x-q[j],dy=y-q[j+1],dz=z-q[j+2],d2=dx*dx+dy*dy+dz*dz
      if(d2>=sq)continue
      const s=a.sites[i/3],t=b.sites[j/3]
      const k=i*3,l=j*3
      const dist=sqrt(d2)
      // If two sites coincide exactly, use the first patch's inward
      // radial direction. Interpolated skin transforms can shorten it.
      const coincident=dist<1e-6
      const length=coincident?max(1e-6,sqrt(u[k+3]**2+u[k+4]**2+u[k+5]**2)):dist
      const nx=(coincident?-u[k+3]:dx)/length
      const ny=(coincident?-u[k+4]:dy)/length
      const nz=(coincident?-u[k+5]:dz)/length
      const ar=nx*u[k+3]+ny*u[k+4]+nz*u[k+5]
      const ay=nx*u[k+6]+ny*u[k+7]+nz*u[k+8]
      const br=nx*v[l+3]+ny*v[l+4]+nz*v[l+5]
      const by=nx*v[l+6]+ny*v[l+7]+nz*v[l+8]
      const mobility=(s.wa*s.wa+s.wb*s.wb)*(ar*ar+ay*ay)
                    +(t.wa*t.wa+t.wb*t.wb)*(br*br+by*by)
      const amount=(gap-dist)/(mobility+.13)
      displace(a,s,ar,ay,amount)
      displace(b,t,br,by,-amount)
      stats.contacts++;stats.depth+=gap-dist
    }
  }
  if(before!==stats.contacts) {
    stats.hitsByPanel[a.index]+=stats.contacts-before
    stats.hitsByPanel[b.index]+=stats.contacts-before
  }
}

// Compliant Jacobi projection. Limit the change per tick, keep seams
// pinned, and remove incoming normal velocity instead of bouncing fabric.
function apply(p) {
  const {d,lift,v,vy,extension}=p.band
  for(let i=0;i<8;i++) {
    if(!p.count[i])continue
    const scale=.82/max(1,p.count[i])
    const r=max(-.004,min(.004,p.dr[i]*scale))
    const y=max(-.004,min(.004,p.dy[i]*scale))
    d[i]=max(-.22*extension,min(extension,d[i]+r))
    lift[i]=max(-.76*extension,min(.76*extension,lift[i]+y))
    const incoming=min(0,v[i]*r+vy[i]*y)/(r*r+y*y+1e-7)
    v[i]-=.88*r*incoming;vy[i]-=.88*y*incoming
  }
}

export function createContacts(T,root,garments,reduced) {
  const patches=[]
  for(const {mesh,panels} of garments)for(const band of panels)patches.push(patch(mesh,band,reduced))
  const {bones,boneInverses}=patches[0].mesh.skeleton
  const local=new T.Matrix4(),skin=bones.map(()=>new T.Matrix4())
  patches.forEach((p,i)=>p.index=i)
  const stats={enabled:true,contacts:0,depth:0,tests:0,sites:patches.reduce((n,p)=>n+p.sites.length,0),
    hitsByPanel:new Uint32Array(patches.length),names:patches.map(p=>p.band.bone.name)}
  diagnostics.set(root,stats)
  function sample(reset) {
    local.copy(patches[0].mesh.parent.matrixWorld).invert()
    for(let i=0;i<bones.length;i++)skin[i].multiplyMatrices(local,bones[i].matrixWorld).multiply(boneInverses[i])
    for(let i=0;i<patches.length;i++)capture(patches[i],skin,reset)
    if(reset)clear()
  }
  function clear() {
    stats.contacts=stats.depth=stats.tests=0
    stats.hitsByPanel.fill(0)
  }
  function solve(t) {
    clear()
    for(let i=0;i<patches.length;i++)locate(patches[i],t)
    // Adjacent samples on one angular ring are sewn together. Only test
    // distinct patches, including disconnected folds of one garment.
    for(let i=0;i<patches.length;i++)for(let j=i+1;j<patches.length;j++)pair(patches[i],patches[j],stats)
    if(stats.enabled&&stats.contacts)for(let i=0;i<patches.length;i++)apply(patches[i])
  }
  return {sample,solve}
}
