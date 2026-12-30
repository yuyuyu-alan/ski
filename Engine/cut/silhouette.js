import * as T from 'three'

// One sun-space mask for the whole rider. Project a capsule chain onto a
// plane perpendicular to sunlight. The fragment lookup uses the *actual*
// terrain position, including the curved lip. This avoids another pass over
// every skinned triangle and all the trees on a phone.
export function silhouette(root,sun) {
  const n=96, span=2.46, scale=n/span
  const pixels=new Uint8Array(n*n)
  const map=new T.DataTexture(pixels,n,n,T.RedFormat)
  map.minFilter=map.magFilter=T.LinearFilter
  const right=new T.Vector3().crossVectors(sun,new T.Vector3(0,1,0)).normalize()
  const up=new T.Vector3().crossVectors(right,sun)
  const origin=new T.Vector3()
  const lines=[],points=[],joints=new Map()
  const joint=name=>root.getObjectByName(name)
  function point(name,x=0,y=0,z=0) {
    const p={node:joint(name),local:new T.Vector3(x,y,z),x:0,y:0}
    points.push(p)
    return p
  }
  function endpoint(p) {
    if(typeof p!=='string')return p
    if(!joints.has(p))joints.set(p,point(p))
    return joints.get(p)
  }
  function link(a,b,radius){
    const r=radius*scale
    lines.push({a:endpoint(a),b:endpoint(b),extent:r+1,outer:(r+1)**2,feather:255/(4*r)})
  }
  link('Pelvis','Chest',.188)
  link('Chest','Neck',.176)
  link('Neck','Helmet',.109)
  link('Helmet','Helmet',.141)
  for(const side of ['Left ','Right ']){
    link('Chest',side+'shoulder',.11)
    link(side+'shoulder',side+'elbow',.092)
    link(side+'elbow',point(side+'wrist',0,-.103,0),.079)
    link(side+'hip',side+'knee',.114)
    link(side+'knee',side+'ankle',.093)
    link(side+'ankle',point(side+'ankle',0,-.085,-.092),.094)
  }
  link(point('Board',-.661,.057),point('Board',.661,.057),.126)
  const v=new T.Vector3()
  function project(p){
    v.copy(p.local).applyMatrix4(p.node.matrixWorld).sub(origin)
    p.x=v.dot(right)*scale+.5*n-.5
    p.y=v.dot(up)*scale+.5*n-.5
  }
  function update(){
    // cloth.step has already calculated the live skin matrices.
    origin.setFromMatrixPosition(jointPelvis.matrixWorld)
    pixels.fill(0)
    for(let k=0;k<points.length;k++)project(points[k])
    for(let k=0;k<lines.length;k++){
      const {a,b,extent,outer,feather}=lines[k]
      const dx=b.x-a.x, dy=b.y-a.y, inv=1/(dx*dx+dy*dy+.0001)
      const x0=Math.max(0,Math.ceil(Math.min(a.x,b.x)-extent))
      const y0=Math.max(0,Math.ceil(Math.min(a.y,b.y)-extent))
      const x1=Math.min(n-1,Math.floor(Math.max(a.x,b.x)+extent))
      const y1=Math.min(n-1,Math.floor(Math.max(a.y,b.y)+extent))
      // Intersect the AABB with a strip around the capsule axis. A tilted
      // snowboard otherwise visits the entire rectangle between its tips.
      const crop=Math.abs(dy)>extent && Math.abs(dx)>extent
      const slope=crop?dx/dy:0
      const span=extent*Math.sqrt(1+slope*slope)
      for(let y=y0;y<=y1;y++){
        const h=y-a.y
        const center=a.x+h*slope
        const left=crop?Math.max(x0,Math.ceil(center-span)):x0
        const right=crop?Math.min(x1,Math.floor(center+span)):x1
        for(let x=left,i=y*n+left;x<=right;x++,i++){
          if(pixels[i]===255)continue
          const w=x-a.x,t=Math.min(1,Math.max(0,(w*dx+h*dy)*inv))
          const q=(w-t*dx)**2+(h-t*dy)**2
          const value=(outer-q)*feather
          if(value>pixels[i])pixels[i]=Math.min(255,value)
        }
      }
    }
    map.needsUpdate=true
  }
  const jointPelvis=joint('Pelvis')
  function inject(shader){
    shader.uniforms.bodyMask={value:map}
    shader.uniforms.bodyOrigin={value:origin}
    shader.uniforms.shadowU={value:right.clone().multiplyScalar(1/span)}
    shader.uniforms.shadowV={value:up.clone().multiplyScalar(1/span)}
    shader.vertexShader='uniform vec3 bodyOrigin,shadowU,shadowV; varying vec2 sunUV;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`#include <begin_vertex>
        vec3 relativeSun=position-bodyOrigin;
        sunUV=vec2(dot(relativeSun,shadowU),dot(relativeSun,shadowV))+.5;`)
    shader.fragmentShader='uniform sampler2D bodyMask; varying vec2 sunUV;\n'+shader.fragmentShader.replace(
      '#include <lights_fragment_end>',`#include <lights_fragment_end>
        if(max(abs(sunUV.x-.5),abs(sunUV.y-.5))<.5)
          reflectedLight.directDiffuse*=1.-.85*texture2D(bodyMask,sunUV).r;`)
  }
  return {update,inject,map}
}
