import * as T from 'three';
import {floor, clamp, smooth, launch, distanceAt, touch} from './game.js';

const mix = (a,b,t) => a+(b-a)*t;
const output = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

// Keep pending ring writes until Three actually uploads them. Several snow
// samples (or the whole cover warmup) can precede a single rendered frame.
function ringUpload(attr,capacity,extra=0) {
  const stride=attr.array.length/capacity;
  const head={start:0,count:0}, tail={start:0,count:0};
  let uploaded=0,pending=0;
  attr.onUpload(()=>{uploaded=pending;attr.clearUpdateRanges()});
  return total=>{
    if(!total){uploaded=pending=0;attr.clearUpdateRanges();return;}
    if(total===pending)return;
    pending=total;
    const start=uploaded%capacity;
    const count=Math.min(capacity,total-uploaded+extra);
    const first=Math.min(count,capacity-start);
    tail.start=start*stride;tail.count=first*stride;
    head.count=(count-first)*stride;
    attr.clearUpdateRanges();
    if(head.count)attr.updateRanges.push(head);
    attr.updateRanges.push(tail);
    attr.needsUpdate=true;
  };
}

// One small, irregular feathered stamp. Unlike a plain radial gradient these
// leave little eddies where several overlapping puffs disperse.
function stamp() {
  const pixels=new Uint8Array(64*64*4);
  for(let i=0;i<64*64;i++) {
    const x=(i%64-31.5)/32, y=((i>>6)-31.5)/32;
    const curl=Math.sin(7*x+Math.sin(11*y))*Math.cos(8*y+Math.cos(9*x))
      +.42*Math.sin(21*x+13*y)*Math.cos(17*y-14*x)+.22*Math.sin(43*x+36*y);
    const r=Math.hypot(x,y);
    // Bake broken sunward ridges and a harder chipped-ice mask into
    // separate channels. Both particle types still use one texture fetch.
    // A few larger sunlit fragments separate from the fine spray at
    // impact. Give them an irregular taper and a shaded fracture face.
    const facet=x+.38*y-.12;
    const edge=Math.max(Math.abs(x+.36*y)*1.33,Math.abs(y-.21*x),.92*Math.abs(x-y),.84*(x+y));
    pixels[4*i]=255*clamp((1-smooth(r))*(.8+.27*curl));
    pixels[4*i+1]=255*clamp(.48+.38*(y-x)+.22*curl+.19*Math.cos(12*r+curl));
    pixels[4*i+2]=255*(1-smooth((edge+.065*curl-.51)/.20));
    pixels[4*i+3]=255*clamp(.43+.49*(y-x)+.18*Math.sign(facet)+.16*Math.sign(curl));
  }
  const map=new T.DataTexture(pixels,64,64,T.RGBAFormat);
  map.magFilter=map.minFilter=T.LinearFilter;
  map.needsUpdate=true;
  return map;
}

// In a mist billboard both the vertical light gradient and the curl
// modulation are fixed in UV space. Bake them once for the sRGB canvas.
// The crystal brush remains linear for its velocity-dependent highlights.
function litMist(brush) {
  const src=brush.image.data,pixels=new Uint8Array(src.length),color=new T.Color();
  for(let i=0;i<src.length;i+=4) {
    const v=((i>>8)+.5)/64,k=.83+.39*src[i+1]/255;
    color.setRGB((.52+.72*v)*k,(.67+.52*v)*k,(.87+.22*v)*k).convertLinearToSRGB();
    pixels[i]=Math.min(255,Math.round(color.r*255));
    pixels[i+1]=Math.min(255,Math.round(color.g*255));
    pixels[i+2]=Math.min(255,Math.round(color.b*255));
    pixels[i+3]=src[i];
  }
  const map=new T.DataTexture(pixels,64,64,T.RGBAFormat);
  map.magFilter=map.minFilter=T.LinearFilter;
  map.needsUpdate=true;
  return map;
}

// Cull the whole billboard before instancing. The camera is already in
// world space at this point, and every corner of the quad has the same
// view depth. Preserve the original order for alpha compositing.
function visibleSpray(geo,camera,source,motion){
  const {count}=source
  const attribute=()=>new T.InstancedBufferAttribute(new Float32Array(4*count),4).setUsage(T.StreamDrawUsage)
  const out=attribute(),vel=attribute()
  geo.setAttribute('source',out);geo.setAttribute('motion',vel)
  const a=source.array,b=motion.array
  const range={start:0,count:0}
  return (clock,n)=>{
    const v=camera.matrixWorldInverse.elements,p=camera.projectionMatrix.elements
    let used=0
    for(let j=0;j<4*n;j+=4){
      const age=clock-a[j+3],w=b[j+3],mist=w<0
      if(age>(mist?.75:.59)+.00001)continue
      const travel=.345*(1-Math.exp(-2.9*age))
      const x=a[j]+b[j]*travel,z=a[j+2]+b[j+2]*travel
      const y=a[j+1]+b[j+1]*travel+age*(mist?.22:.35*b[j+1]-4.9*age)
      const depth=-(v[2]*x+v[6]*y+v[10]*z+v[14])
      if(depth<.699)continue
      // Allow the full curl and the asymmetric ice streak, plus a mm
      // for differences between the CPU and the shader's float math.
      const size=mist?Math.min(-w*(.38+1.52*age/.75),.187*depth):w
      const pad=size+.001+(mist?0:.00175*(Math.abs(b[j])+1.35*Math.abs(b[j+1])+Math.abs(b[j+2])+6))
      const u=v[0]*x+v[4]*y+v[8]*z+v[12]
      if(Math.abs(p[0]*u-p[8]*depth)>depth+p[0]*(pad+(mist?.26*age/.75:0)))continue
      const h=v[1]*x+v[5]*y+v[9]*z+v[13]
      if(Math.abs(p[5]*h-p[9]*depth)>depth+p[5]*pad)continue
      out.setXYZW(used,a[j],a[j+1],a[j+2],a[j+3])
      vel.setXYZW(used++,b[j],b[j+1],b[j+2],w)
    }
    if(used){
      range.count=used*4
      out.updateRanges[0]=range;vel.updateRanges[0]=range
      out.needsUpdate=vel.needsUpdate=true
    }
    return used
  }
}

function plume(scene,software,compact,camera) {
  // Instanced billboards clip smoothly as they enter and leave the frame.
  // Only initial conditions are uploaded. Replays sample the very same arcs.
  const capacity=software?384:768;
  const source=new T.InstancedBufferAttribute(new Float32Array(4*capacity),4).setUsage(T.DynamicDrawUsage);
  const motion=new T.InstancedBufferAttribute(new Float32Array(4*capacity),4).setUsage(T.DynamicDrawUsage);
  const writeSource=ringUpload(source,capacity),writeMotion=ringUpload(motion,capacity);
  const geo=new T.InstancedBufferGeometry();
  const corners=[-1,-1,0,1,-1,0,1,1,0,-1,1,0],indices=[0,1,2,0,2,3];
  geo.setAttribute('position',new T.Float32BufferAttribute(corners,3));
  geo.setIndex(indices);
  geo.setDrawRange(0,6);
  geo.setAttribute('source',source);
  geo.setAttribute('motion',motion);
  const cull=compact&&camera?visibleSpray(geo,camera,source,motion):null;
  geo.instanceCount=0;
  const brush=stamp(),uniforms={clock:{value:0},brush:{value:brush}};
  if(compact)uniforms.powder={value:litMist(brush)};
  const mat=new T.ShaderMaterial({
    transparent:true, depthWrite:false,
    uniforms,defines:compact?{COMPACT_MIST:1}:{},
    vertexShader:`
      attribute vec4 source;
      attribute vec4 motion;
      uniform float clock;
      varying vec2 coord;
      varying vec4 tint;
      varying float chunk;
      void main(){
        float age=clock-source.w;
        bool mist=motion.w<0.;
        float life=mist?.75:.59;
        if(age<0.||age>=life||(mist&&age==0.)){gl_Position=vec4(2.,2.,2.,1.);return;}
        float t=age/life;
        float decay=exp(-age*2.9);
        float travel=(1.-decay)*.345;
        vec3 p=source.xyz+motion.xyz*travel;
        p.y+=mist?.22*age:age*(motion.y*.35-4.9*age);
        vec4 eye=modelViewMatrix*vec4(p,1.);
        // All four corners share eye.z. Reject the entire quad in the
        // zero-opacity part of the lens fade, before it can fill the screen.
        if(eye.z>=-.7){gl_Position=vec4(2.,2.,2.,1.);return;}
        chunk=smoothstep(.036,.057,motion.w);
        float size=abs(motion.w)*(mist?(.38+1.52*t):1.-.47*t);
        float alpha=smoothstep(.7,2.3,-eye.z)*(1.-smoothstep(.21,1.,t));
        coord=position.xy;
        if(mist) {
          alpha*=.73*smoothstep(0.,.105,t);
          // Looking down the fall line the camera catches the cloud
          // from behind. Dissipate broad, close puffs before the lens
          // passes through them. Bound their projected size *before*
          // rasterization; distant powder and fast crystals are unchanged.
          float spread=size/-eye.z;
          // Smoothly saturate the angular radius. A hard clamp makes
          // the leading edge visibly stop as the camera overtakes it.
          float excess=max(0.,spread-.115);
          size-=(-eye.z)*excess*excess/(.072+excess);
          alpha*=1.-.59*smoothstep(.145,.52,spread);
          #ifdef COMPACT_MIST
            // The stamp fades quadratically at its perimeter. Tighten
            // bounds as it dissolves, but keep the original UV scale.
            if(alpha<.0078125){gl_Position=vec4(2.,2.,2.,1.);return;}
            // coverage <= 4*(1-radius)^2, plus a half-texel diagonal
            // allowance for filtering. Fade only the last two alpha steps.
            coord*=min(1.,1.023-sqrt(.001953125/alpha));
          #endif
        }
        // Frozen powder has a short, velocity-aligned streak, while
        // the slower backlit mist curls up and out from the carving edge.
        vec2 quad=coord*size;
        if(!mist){
          vec3 vel=motion.xyz*decay;
          vel.y+=motion.y*.35-9.8*age;
          vec2 streak=(mat3(modelViewMatrix)*vel).xy;
          quad+=streak*clamp(dot(coord,streak)*.17,-1.,1.)*.00175;
        }else{
          eye.x+=sin(source.w*77.+age*6.)*.26*t;
        }
        eye.xy+=quad;
        gl_Position=projectionMatrix*eye;
        if(mist){
          if(motion.x<0.)coord.x=-coord.x;
          #ifdef COMPACT_MIST
            chunk=-1.;
            tint=vec4(1.,1.,1.,alpha);
          #else
            tint=vec4(mix(vec3(.52,.67,.87),vec3(1.24,1.19,1.09),.5+.5*coord.y),alpha);
          #endif
        }else{
          tint=vec4(vec3(1.48,1.53,1.57),alpha*.95);
        }
      }`,
    fragmentShader:`
      uniform sampler2D brush;
      #ifdef COMPACT_MIST
        uniform sampler2D powder;
      #endif
      varying vec2 coord;
      varying vec4 tint;
      varying float chunk;
      void main(){
        #ifdef COMPACT_MIST
          if(chunk<0.){
            vec4 haze=texture2D(powder,.5+.5*coord);
            haze.a*=tint.a;
            if(haze.a<.0078125)discard;
            haze.a*=smoothstep(.0078125,.012,haze.a);
            gl_FragColor=haze;
            return;
          }
        #endif
        vec4 texel=texture2D(brush,.5+.5*coord);
        float coverage=mix(texel.r,texel.b,chunk);
        // Keep even the faintest nonzero wisps. Empty stamp borders
        // need neither output colour conversion nor a blend operation.
        if(coverage<=0.)discard;
        vec3 color=tint.rgb*(.83+.39*texel.g);
        if(chunk>0.){
          vec3 ice=mix(vec3(.42,.59,.79),vec3(1.75,1.72,1.6),texel.a);
          color=mix(color,ice,chunk);
        }
        gl_FragColor=vec4(color,tint.a*coverage);
        ${output}
      }`
  });
  const cloud=new T.Mesh(geo,mat);
  cloud.renderOrder=3;
  cloud.frustumCulled=false;
  scene.add(cloud);
  let total=0,seed=0,lastBirth=-1;
  function random() {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  }
  function clear(){
    total=0;lastBirth=-1;
    writeSource(0);writeMotion(0);
  }
  function emit(t,x,z,angle,lean,speed,impact) {
    if(total&&t-lastBirth>.75)clear();
    const turn=Math.abs(lean), power=.18+.82*turn+.85*impact;
    const dx=Math.cos(angle),dz=Math.sin(angle);
    const count=(software ? .53 : 1)*(3.2+4.5*turn+9*impact);
    const n=Math.floor(count+random());
    for(let i=0;i<n;i++) {
      const mist=i===0 && random()<(software ? .45 : .67)+power*.33;
      // A carving edge throws most of its snow outside the turn. On impact
      // both sides bite simultaneously, sending a wider fan off the tail.
      const side=random()<.5+.46*lean*(1-impact)?-1:1;
      const lateral=side*(.084+.044*random());
      const back=.12+.56*random();
      const px=x+dx*lateral-dz*back,pz=z+dz*lateral+dx*back;
      const ground=floor(px,pz);
      const chunk=!mist && (i===1 || i===5)?impact:0;
      const drift=side*(.55+chunk*1.4+(1.28+power*6.6)*random());
      const push=speed*(.23+.51*random());
      // The fast edge produces a low planar spray, followed by a
      // softer cloud lifting clear of it. Impact kicks up both layers.
      const rise=(.76+4.05*power)*(.14+.91*random())*(1-.41*chunk)
        *(mist?1.22:.78+.25*impact);
      const size=mist?-(.24+.26*random()+.37*power):.011+.026*random()**2+.034*chunk;
      const cursor=total++%capacity;
      source.setXYZW(cursor,px,ground+.035+random()*.044,pz,t);
      motion.setXYZW(cursor,dx*drift+dz*push,rise,dz*drift-dx*push,size);
    }
    lastBirth=t;
  }
  function begin(sample) { seed=(Math.imul(sample,2654435761)^0x76543)>>>0; }
  function draw(t) {
    cloud.visible=total>0 && t-lastBirth<.75;
    mat.uniforms.clock.value=t;
    // After wrapping, the final slot is the newest of the old tail.
    const expired=total>=capacity && t-source.getW(capacity-1)>.75;
    geo.instanceCount=!cloud.visible?0:expired?total%capacity:Math.min(total,capacity);
    if(cull){
      geo.instanceCount=cull(t,geo.instanceCount);
      cloud.visible=geo.instanceCount>0;
    }else{
      writeSource(total);writeMotion(total);
    }
  }
  return {clear,begin,emit,draw};
}

// Both the pressure mark and the board's contact shadow conform to the
// actual slope. The small depth bias avoids shimmer on distant facets.
function decal(scene,geo,frag,order) {
  const mat=new T.ShaderMaterial({
    uniforms:{strength:{value:1}},
    transparent:true,depthWrite:false,side:T.DoubleSide,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2,
    vertexShader:`
      varying vec2 v;
      void main(){
        v=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 v;
      uniform float strength;
      void main(){
        ${frag}
        ${output}
      }`
  });
  mat.forceSinglePass=true;
  const m=new T.Mesh(geo,mat);
  m.frustumCulled=false;
  m.renderOrder=order;
  scene.add(m);
  return m;
}

function contact(scene,compact) {
  const geo=new T.PlaneGeometry(1,1,compact?2:4,compact?6:10);
  const {uv,position}=geo.attributes;
  position.setUsage(T.DynamicDrawUsage);
  // Keep the contact falloff analytic. Clip only the exterior where the
  // footprint has faded below half a step in the 8-bit colour buffer.
  const shade=decal(scene,geo,`
    vec2 q=2.*v-1.;
    float core=(1.-smoothstep(.34,.89,abs(q.y)))*(1.-smoothstep(.01,.49,abs(q.x)));
    float soft=1.-smoothstep(.04,1.,dot(q,q));
    gl_FragColor=vec4(.039,.095,.18,(.29*core+.37*soft)*strength);
    ${compact?'if(gl_FragColor.a<.00195)discard;':''}
  `,2);
  return run=>{
    const z=-run.distance,x=run.lane;
    const gap=run.grounded?0:Math.max(0,run.y-floor(x,z));
    const strength=1-smooth(gap/1.35);
    shade.visible=strength>(compact?.0029:0);
    if(!shade.visible)return;
    shade.material.uniforms.strength.value=strength;
    const dx=Math.cos(run.heading),dz=Math.sin(run.heading);
    const width=.84+gap*.91+run.impact*.12,length=2.25+.61*gap;
    for(let i=0;i<position.count;i++) {
      const u=(uv.getX(i)-.5)*width;
      const v=(uv.getY(i)-.5)*length;
      const px=x+u*dx-v*dz, pz=z+u*dz+v*dx;
      position.setXYZ(i,px,floor(px,pz)+.012,pz);
    }
    position.needsUpdate=true;
  };
}

function groove(scene) {
  const count=128,contactD=distanceAt(touch);
  const geo=new T.BufferGeometry();
  const pos=new T.BufferAttribute(new Float32Array(6*count),3).setUsage(T.DynamicDrawUsage);
  const uv=new T.BufferAttribute(new Float32Array(4*count),2).setUsage(T.DynamicDrawUsage);
  const index=new T.BufferAttribute(new Uint16Array(6*count),1).setUsage(T.DynamicDrawUsage);
  // mark() also clears the following index slot to break the old strip.
  const writePos=ringUpload(pos,count),writeUV=ringUpload(uv,count),writeIndex=ringUpload(index,count,1);
  geo.setAttribute('position',pos);
  geo.setAttribute('uv',uv);
  geo.setIndex(index);
  const trail=decal(scene,geo,`
    // Stamp compressed snow into the trail at the point of contact. The
    // wet centre and raised rims stay on the snow as the rider moves on.
    float d=v.y-${distanceAt(touch).toFixed(5)};
    float load=smoothstep(-.04,1.9,d)*(1.-smoothstep(2.1,8.3,d));
    float ripple=sin(25.*v.y+v.x)+.6*sin(61.*v.y+v.x*5.);
    float edge=abs(v.x-.5)*2.+.025*ripple;
    float furrow=1.-smoothstep(.0,.15,abs(edge-.58));
    float lip=1.-smoothstep(.0,.20,abs(edge-.76));
    float age=strength-v.y;
    float fade=1.-smoothstep(7.,13.,age);
    float pressure=(.08+.08*load+(.18+.19*load)*furrow)*(1.-smoothstep(.55,.82,edge));
    gl_FragColor=vec4(mix(vec3(.072,.17,.29),vec3(1.36,1.45,1.5),lip),
                      (pressure+(.22+.085*load+.075*ripple)*lip)*fade);
  `,1);
  let total=0,linked=false,last=-1;
  function clear(){ total=0;linked=false;last=-1;writePos(0);writeUV(0);writeIndex(0); }
  function mark(d,x,heading,lean) {
    if(d-last<.13 && linked)return;
    const j=total%count,a=j*2,b=(a+2*count-2)%(2*count);
    // The weighted edge cuts a narrower off-centre track during a
    // carve. Keep the last snow contact outside the jump gap.
    const impact=1-smooth(Math.abs(d-contactD-1.95)/2.5);
    const radius=.184+.056*(1-Math.abs(lean))+.048*impact;
    for(let k=0;k<2;k++) {
      const offset=(2*k-1)*radius+.095*lean;
      const px=x+offset*Math.cos(heading),pz=-d+offset*Math.sin(heading);
      pos.setXYZ(a+k,px,floor(px,pz)+.009,pz);
      uv.setXY(a+k,k,d);
    }
    const off=6*j;
    if(linked)index.array.set([b,b+1,a,a,b+1,a+1],off);
    else index.array.fill(0,off,off+6);
    // The next slot is now the oldest point. Never connect it to the newest.
    const next=(off+6)%index.count;
    index.array.fill(0,next,next+6);
    total++;last=d;linked=true;
  }
  function draw(run){
    // After a jump the entire old strip is outside the fade distance.
    // Retire it in the air instead of submitting 128 slots on first contact.
    if(total&&run.distance-last>=13)clear();
    linked=linked&&run.grounded;
    trail.visible=total>1;
    if(!trail.visible)return;
    trail.material.uniforms.strength.value=run.distance;
    geo.setDrawRange(0,6*Math.min(total,count));
    writePos(total);writeUV(total);writeIndex(total);
  }
  return {mark,clear,draw};
}

export function createSnow(scene,software,mobile=false,camera=null) {
  const compact=software||mobile;
  const spray=plume(scene,software,compact,camera), trail=groove(scene), shadow=contact(scene,compact);
  const previous={time:NaN};
  return function update(run) {
    const dt=run.time-previous.time;
    if(!(dt>=0 && dt<=.35)) {
      spray.clear();
      trail.clear();
    } else if(dt>0 && (run.grounded || previous.grounded)) {
      // Fixed simulation-time samples keep density and motion independent
      // of display rate. Never draw a streak across a flight or replay seek.
      const first=Math.max(previous.time,run.time-run.sinceLand);
      const last=run.grounded ? run.time : launch;
      const hz=96;
      for(let j=Math.floor(first*hz)+1;j<=Math.floor(last*hz);j++){
        const t=j/hz,f=clamp((t-previous.time)/dt);
        const d=mix(previous.distance,run.distance,f);
        const x=mix(previous.lane,run.lane,f);
        const a=mix(previous.heading,run.heading,f);
        const lean=mix(previous.lean,run.lean,f);
        const hit=Math.max(mix(previous.impact,run.impact,f),1-smooth((run.sinceLand-run.time+t)/.21));
        spray.begin(j);
        spray.emit(t,x,-d,a,lean,run.speed,hit);
        trail.mark(d,x,a,lean);
      }
    }
    spray.draw(run.time);
    trail.draw(run);
    shadow(run);
    previous.time=run.time;previous.distance=run.distance;
    previous.lane=run.lane;previous.heading=run.heading;previous.lean=run.lean;
    previous.impact=run.impact;previous.grounded=run.grounded;
  };
}
