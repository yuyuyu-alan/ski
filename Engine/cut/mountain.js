import {carveTexture,compactPowder} from './powder.js';
import * as T from 'three';
import firURL from '../fir.png';
import skyURL from '../peaks.webp';
import {floor,clamp,smooth,slope,rampD,finish} from './game.js';
import {forest,rng} from './forest.js';
import {partition,skyWedge} from './visible.js';

const {abs,sin,cos,PI}=Math;
export const light=new T.Vector3(-1,.85,-.52).normalize();

// Extend the panorama around the whole horizon. Opposite ends overlap
// gradually, and above the source clouds the atmosphere fades to zenith blue.
function dome(scene,software,cached) {
  const sky=new T.TextureLoader().load(skyURL);
  sky.colorSpace=T.SRGBColorSpace;
  sky.generateMipmaps=true;
  // A slightly softer distant ridge keeps the rider in focus during
  // fast pans. Choose one mip on touch devices for a single linear tap.
  sky.minFilter=cached?T.LinearMipmapNearestFilter:T.LinearMipmapLinearFilter;
  const material=new T.ShaderMaterial({
    defines:cached?{COMPACT_SKY:1}:{},
    depthWrite:false,side:T.BackSide,
    uniforms:{panorama:{value:sky},sun:{value:light}},
    vertexShader:`
      varying vec2 atlasUV;
      varying float toSun;
      uniform vec3 sun;
      void main() {
        atlasUV=vec2(2.025-2.*uv.x,.584+(uv.y-.5)*2.59);
        toSun=dot(position,sun);
        // Rotation only. Render after opaque models, at maximum depth.
        vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
        gl_Position=clip.xyww;
      }`,
    fragmentShader:`
      uniform sampler2D panorama;
      varying vec2 atlasUV;
      varying float toSun;
      void main() {
        float x=fract(atlasUV.x),v=atlasUV.y;
        vec3 rgb=textureLod(panorama,vec2(.94*x,v),1.0).rgb;
        if(x<.064) {
          vec3 left=textureLod(panorama,vec2(.94+.94*x,v),1.0).rgb;
          rgb=mix(left,rgb,smoothstep(0.,.064,x));
        }
        rgb=mix(rgb,vec3(.004,.065,.255),smoothstep(.923,1.12,v));
        rgb=mix(vec3(.112,.223,.355),rgb,smoothstep(-.02,.18,v));
        // Valleys pick up more blue skylight than the sunlit upper ridges.
        float depth=1.-smoothstep(.37,.65,v);
        rgb=mix(rgb,vec3(.60,.734,.91),.34*depth);
        float glow=max(toSun,0.);
        #ifdef COMPACT_SKY
        // All three lobes have integer exponents. Reuse the repeated
        // squares and skip the calculation on the unlit hemisphere.
        if(glow>0.) {
          float g2=glow*glow,g4=g2*g2,g8=g4*g4,g16=g8*g8;
          float g32=g16*g16,g64=g32*g32,g128=g64*g64;
          rgb+=vec3(1.,.88,.67)*(.17*g4*g2*glow+.64*g32+4.*g128*g64*g8*g4*glow);
        }
        #else
        rgb+=vec3(1.,.88,.67)*(.17*pow(glow,7.)+.64*pow(glow,32.)+4.*pow(glow,205.));
        #endif
        gl_FragColor=vec4(rgb,1.);
        #include <colorspace_fragment>
      }`
  });
  const mesh=new T.Mesh(software?new T.SphereGeometry(1,48,20):new T.SphereGeometry(1,64,28),material);
  mesh.frustumCulled=false; mesh.renderOrder=900;
  scene.add(mesh);
  // The sun, haze and panorama are fixed in world space. Bake in sphere
  // UVs at load time, before the first frame. Match the dome's triangles
  // so the angular lighting still interpolates as on the original mesh.
  function bake(renderer) {
    if(!cached||mesh.material!==material)return;
    const {widthSegments:w,heightSegments:h}=mesh.geometry.parameters;
    const grid=new T.PlaneGeometry(2,2,w,h);
    grid.attributes.position.copyArray(mesh.geometry.attributes.position.array);
    // The source uses mip 1, repeated twice around the horizon. One
    // bilinear lookup in the display colour space replaces both the
    // linear-light overlap and the per-pixel atmospheric lighting.
    const buffer=new T.WebGLRenderTarget(2048,1024,{depthBuffer:false,
      minFilter:T.LinearFilter,wrapS:T.RepeatWrapping});
    const bakeMaterial=new T.ShaderMaterial({
      defines:material.defines,uniforms:material.uniforms,
      vertexShader:material.vertexShader.replace('gl_Position=clip.xyww;','gl_Position=vec4(uv*2.-1.,0.,1.);'),
      fragmentShader:material.fragmentShader.replace('#include <colorspace_fragment>',
        'gl_FragColor=sRGBTransferOETF(gl_FragColor);')
    });
    const quad=new T.Mesh(grid,bakeMaterial);
    quad.frustumCulled=false;
    const prior=renderer.getRenderTarget();
    renderer.setRenderTarget(buffer);
    renderer.render(quad,new T.Camera());
    renderer.setRenderTarget(prior);
    grid.dispose();bakeMaterial.dispose();
    mesh.material=new T.ShaderMaterial({
      uniforms:{litSky:{value:buffer.texture}},side:T.BackSide,depthWrite:false,
      vertexShader:`varying vec2 skyUV;
        void main(){
          skyUV=uv;
          vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
          gl_Position=clip.xyww;
        }`,
      fragmentShader:`uniform sampler2D litSky;varying vec2 skyUV;
        void main(){gl_FragColor=texture2D(litSky,skyUV);}`
    });
    material.dispose();
  }
  return {sky,bake,wedge:cached?skyWedge(mesh.geometry):null};
}

// Keep the physics surface under the board. Outside the run the windward
// bank rises into drifts before falling away into the valley on either side.
function ground(x,z) {
  const a=abs(x), d=-z;
  if(a<4.4 && d>-23 && d<finish+18) return floor(x,z);
  const drift=.26*sin(z*.73+x*1.12)+.12*cos(x*2.35-z*.52)+.5*cos(z*.27)+.09*sin(x*4+z*.85);
  const wind=.31*sin(.55*x+.14*z)+.21*sin(.32*x-.18*z)+.09*sin(1.6*x+.32*z);
  const fall=Math.max(0,a-8.6);
  const end=Math.max(0,d-finish-18,-23-d);
  const saddle=x>0 ? 1.48*(1-smooth(abs(d-21)/13)) : 0;
  return floor(x,z)+smooth((a-4.4)/3.5)*(.54+drift-saddle)
    -fall*smooth(fall/9)*(.48+.14*cos(z*.084+x*.1)+wind*.36)
    -end*smooth(end/24)*(.42+.24*sin(.13*x));
}

// Pack stratified powder, ski-area grooming and glint noise in one mip chain.
// Derivatives thin out the corduroy before the lines become subpixel.
function snow(cached,software,shadows) {
  const n=512, data=new Uint8Array(n*n*4), random=rng(25215);
  // Separate the column and row phases with the trig addition formulas.
  // Only the nonlinear gust term needs a sine per texel. Preserve the
  // original sample order, bytes and mip chain on every device.
  const angles=new Float64Array(n*11);
  for(let i=0;i<n;i++) {
    const a=i*2*PI/n,k=i*11,curve=2*a-cos(3*a);
    angles[k]=sin(6*a);angles[k+1]=cos(6*a);
    angles[k+2]=cos(13*a);angles[k+3]=sin(13*a);
    angles[k+4]=sin(curve);angles[k+5]=cos(curve);
    angles[k+6]=cos(104*a);angles[k+7]=sin(104*a);
    const wind=43*a+sin(7*a);
    angles[k+8]=cos(wind);angles[k+9]=sin(wind);
    angles[k+10]=27*a;
  }
  for(let j=0,p=0;j<n;j++) {
    const b=j*2*PI/n, bend=cos(2*b), wave=5*b+sin(4*b);
    const track=.24*sin(b),ridge=3*b;
    const c=cos(b*3),c1=cos(bend)*c,s1=sin(bend)*c,c2=cos(wave),s2=sin(wave);
    const c3=cos(9*b),s3=sin(9*b),c4=cos(track),s4=sin(track),c5=cos(ridge),s5=sin(ridge);
    for(let k=0;k<angles.length;k+=11,p+=4) {
      const gust=angles[k]*c1+angles[k+1]*s1+angles[k+2]*c2-angles[k+3]*s2
        +angles[k+4]*c3+angles[k+5]*s3;
      data[p]=clamp(127+(random()-.5)*141+gust*17,0,255);
      data[p+1]=128+107*(angles[k+6]*c4-angles[k+7]*s4);
      data[p+2]=random()*255;
      // Wind combs fine ridges at a shallower angle across old tracks.
      data[p+3]=clamp(128+55*sin(angles[k+10]+6*b+.84*gust)+43*(angles[k+8]*c5-angles[k+9]*s5),0,255);
    }
  }
  carveTexture(data,n);
  const grain=new T.DataTexture(data,n,n);
  grain.wrapS=grain.wrapT=T.RepeatWrapping;
  grain.generateMipmaps=true;grain.minFilter=software?T.LinearMipmapNearestFilter:T.LinearMipmapLinearFilter;
  grain.magFilter=T.LinearFilter;grain.anisotropy=software?1:cached?2:4;grain.needsUpdate=true;
  const m=new T.MeshLambertMaterial({vertexColors:true,map:grain});
  if(cached)m.defines={...m.defines,COMPACT_SNOW:1};
  m.onBeforeCompile=shader=>{
    shadows.cast?.inject(shader);
    if(cached)compactPowder(shader,light);
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      vec2 p=vMapUv;
      vec4 grain=texture2D(map,p);
      vec4 drift=texture2D(map,.194*p);
      float hollow=drift.a-.5;
      float groomed=1.-smoothstep(.92,1.16,abs(p.x));
      float groove=(grain.g-.5)*groomed;
      float powder=drift.r-.5;

      // Keep static blue shadows, but let small snow crystals catch the
      // light differently as the camera moves. Mip levels filter the
      // grain before the specular threshold to avoid distant shimmer.
      #ifdef COMPACT_SNOW
      float glint=snowLight.z;
      #else
      float glint=clamp(dot(normalize(vNormal),normalize(vViewPosition)),0.,1.);
      #endif
      float gloss=smoothstep(.80,.99,grain.b+.12*glint-.078);
      gloss*=.54+1.18*(1.-glint);
      diffuseColor.rgb*=.974+.17*(grain.r-.5)+.245*powder+.289*groove;
      diffuseColor.rgb+=vec3(.46,.39,.265)*hollow*groomed;
      float wind=3.5*(grain.a-.5);
      diffuseColor.rgb+=.52*gloss+.092*wind*mix(1.,.29,groomed);
      diffuseColor.rgb*=mix(vec3(.924,.968,1.),vec3(1.025,1.014,1.),
                            smoothstep(-.22,.12,powder+wind*.25));
      // Powder-blue dye follows the rising snow lip, feathered by ski tracks.
      float gate=${rampD.toFixed(3)}+p.y*4.;
      #ifdef COMPACT_SNOW
      // Outside this strip both masks are identically zero, including
      // the +/- 8 cm noise displacement of the takeoff stripe.
      if(gate>-.08 && gate<14. && abs(p.x)<=3.06) {
      #endif
      float lip=1.-smoothstep(.022,.162,abs(gate-.17+powder*.16));
      float edge=1.-smoothstep(.024,.104,abs(abs(p.x*4.)-3.04+powder*.15));
      float dye=max(edge*(1.-smoothstep(10.,14.,gate))*step(0.,gate),lip*step(abs(p.x),3.06));
      diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.022,.223,.85),dye*.93);
      #ifdef COMPACT_SNOW
      }
      #endif
    `);
  };
  return m;
}

function ridge(scene,cached,software,shadows) {
  const material=snow(cached,software,shadows);
  const xs=[0,1,2,3,3.4,3.8,4,4.3,4.55,4.8,5,5.25,5.55,5.9,6.4,7,7.7,8.5,9.4,10.5,12,14,16,19,22,26,30,37,46,57,73];
  xs.unshift(...xs.slice(1).reverse().map(x=>-x));
  if(cached)for(let i=xs.length-1;i>0;i--)if(i%2&&Math.abs(xs[i])>4.8)xs.splice(i,1);
  const n=xs.length;
  const segments=[];
  for(let start=-72; start<finish+76; start+=24) {
    const pos=[],cols=[],uv=[],idx=[];
    const lipSection=start+24>=rampD-12 && start<=rampD+5;
    const outer=start < -24 || start>finish+10;
    const rows=lipSection ? (cached?32:48) : outer ? 8 : software ? 12 : cached ? 20 : 36;
    for(let row=0;row<=rows;row++) {
      const z=-start-row*24/rows;
      for(let i=0;i<n;i++) {
        const x=xs[i], a=abs(x), y=ground(x,z);
        const drift=smooth((a-3.85)/2.45);
        const light=1-drift*(.13+.066*sin(x*1.9+z*.71)+.055*cos(z*.31));
        pos.push(x,y,z);uv.push(x*.25,z*.25);
        cols.push(light*(1-.092*drift),light*(1-.045*drift),light);
        if(row<rows && i<n-1) {
          const j=row*n+i;
          idx.push(j,j+1,j+n,j+n,j+1,j+n+1);
        }
      }
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    g.setAttribute('color',new T.Float32BufferAttribute(cols,3));
    g.setIndex(idx);g.computeVertexNormals();
    const chunk=new T.Mesh(g,material);
    chunk.receiveShadow=true;
    scene.add(chunk);
    g.computeBoundingBox();
    segments.push({chunk,select:cached?partition(g,n,1):null});
  }
  // A slope section is nearly 150 m wide. Three's enclosing sphere
  // therefore intersects the frustum long after the rider has passed it.
  // Test its actual box as well, before submitting the indexed rows.
  const frustum=new T.Frustum(), clip=new T.Matrix4();
  return camera=>{
    camera.updateMatrixWorld();
    clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(clip);
    for(const {chunk,select} of segments) {
      chunk.visible=frustum.intersectsBox(chunk.geometry.boundingBox)&&(!select||select(frustum));
    }
    return frustum;
  };
}

function markers(scene) {
  const c=document.createElement('canvas');
  c.width=256;c.height=640;
  const ctx=c.getContext('2d');
  const grad=ctx.createLinearGradient(0,0,210,640);
  grad.addColorStop(0,'#0f9cff');grad.addColorStop(.5,'#0956e1');grad.addColorStop(1,'#053180');
  ctx.fillStyle=grad;ctx.fillRect(0,0,256,640);
  ctx.fillStyle='#ffffff';ctx.fillRect(0,15,256,9);
  for (let i=0;i<3;i++) {
    const y=80+i*119;
    ctx.globalAlpha=1-.24*i;
    ctx.beginPath();ctx.moveTo(36,y+146);ctx.lineTo(128,y);ctx.lineTo(220,y+146);
    ctx.lineTo(128,y+75);ctx.closePath();ctx.fill();
  }
  ctx.globalAlpha=1;ctx.fillStyle='#ffab20';ctx.fillRect(0,579,256,35);
  const flagMap=new T.CanvasTexture(c);
  flagMap.colorSpace=T.SRGBColorSpace;
  const fabric=new T.MeshLambertMaterial({map:flagMap,side:T.DoubleSide,emissive:0x011246});
  const pole=new T.CylinderGeometry(.024,.033,1,7);
  const steel=new T.MeshLambertMaterial({color:0x163252});
  const flagData=[];
  const finishMap=document.createElement('canvas');
  finishMap.width=128;finishMap.height=512;
  const f=finishMap.getContext('2d');
  f.fillStyle='#0b2959';f.fillRect(0,0,128,512);f.fillStyle='#fff';
  for(let j=0;j<16;j++)for(let i=0;i<4;i++)if((i+j)%2===0)f.fillRect(i*32,j*32,32,32);
  const checks=new T.CanvasTexture(finishMap);checks.colorSpace=T.SRGBColorSpace;
  const finishCloth=new T.MeshBasicMaterial({map:checks,side:T.DoubleSide});

  const posts=new T.InstancedMesh(pole,steel,12), dummy=new T.Object3D();
  const tips=new T.InstancedMesh(pole,new T.MeshBasicMaterial({color:0xff5124}),8);
  let n=0,k=0;
  function stake(x,d,h) {
    const y=ground(x,-d);
    dummy.position.set(x,y+h*.5-.09,-d);dummy.scale.y=h+.24;
    dummy.updateMatrix();posts.setMatrixAt(n++,dummy.matrix);
    if(h<2) {
      dummy.position.y=y+h-.16;dummy.scale.set(1.38,.41,1.38);
      dummy.updateMatrix();tips.setMatrixAt(k++,dummy.matrix);dummy.scale.setScalar(1);
    }
    return y;
  }
  for(const side of [-1,1]) {
    for(const d of [8,30,103,126])stake(5.92*side,d,1.05);
    for(const d of [rampD-1.3,finish]) {
      const ramp=d<finish,x=(ramp?8.05:5.8)*side;
      const h=ramp?4.56:3.18,w=ramp?1.34:.70;
      const base=stake(x,d,h);
      const flag=new T.Mesh(new T.PlaneGeometry(w,h-.84,9,4),ramp?fabric:finishCloth);
      flag.position.set(x+side*w*.5,base+h*.5+.4,-d);
      flag.castShadow=true;
      // Include full wind excursion, even if the first pose is nearly flat.
      flag.geometry.computeBoundingSphere();
      flag.geometry.boundingSphere.radius+=.30;
      scene.add(flag);
      const a=flag.geometry.attributes.position;
      const bounds=flag.geometry.boundingSphere.clone().translate(flag.position);
      flagData.push({a,side,w,d,bounds});
    }
  }
  posts.castShadow=true;
  scene.add(posts,tips);
  const finishStrip=new T.Mesh(new T.PlaneGeometry(8.8,.19),
    new T.MeshBasicMaterial({color:0x4784bc,transparent:true,opacity:.66}));
  finishStrip.rotation.x=-PI/2-.2;
  finishStrip.position.set(0,slope(-finish)+.02,-finish);
  scene.add(finishStrip);
  return (run,view)=>{
    for(const {a,side,w,d,bounds} of flagData) {
      if(abs(run.distance-d)>80 || (view&&!view.intersectsSphere(bounds)))continue;
      for(let i=0;i<a.count;i++) {
        const u=.5+side*a.getX(i)/w;
        a.setZ(i,u*(.17*sin(9*u-5.2*run.time+side+.64*a.getY(i))-.12));
      }
      a.needsUpdate=true;
    }
  };
}

export function landscape(scene,camera,cached,software) {
  scene.fog=new T.FogExp2(0x9ebbd8,.0108);
  const {sky,wedge,bake}=dome(scene,software,cached);
  const sun=new T.DirectionalLight(0xffe4c1,3.14);
  scene.add(sun,sun.target,new T.HemisphereLight(0xc7dfff,0xd3e8ff,1.57));
  sun.castShadow=true;
  sun.shadow.mapSize.setScalar(1024);
  // Static scenery can use the same depth tiles throughout a run on a
  // phone or software device. The board contact pass still follows live animation.
  if(cached) {
    sun.shadow.autoUpdate=false;
    sun.shadow.needsUpdate=true;
    sun.shadow.mapSize.set(2048,768);
    sun.target.position.set(0,slope(-70),-70);
    sun.position.copy(sun.target.position).addScaledVector(light,110);
  }
  Object.assign(sun.shadow.camera,{left:-13,right:13,bottom:-14,top:14,near:.4,far:68});
  if(cached)Object.assign(sun.shadow.camera,{left:-85,right:85,bottom:-59,top:59,near:.1,far:221});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias=.023;sun.shadow.bias=-.00037;
  const shadows={};
  const cull=ridge(scene,cached,software,shadows);
  const selectors=cached?[]:null;
  const firs=forest(scene,ground,finish,software,firURL,selectors);
  const flutter=markers(scene);
  function update(run,yaw,cover) {
    const z=-run.distance-3*cos(yaw);
    if(cached){
      // The course-wide shadow texels are too coarse for a close-up.
      // Keep the soft board contact shadow under the rider in the menu.
      sun.shadow.intensity=cover?0:.74;
    }else{
      sun.target.position.set(0,slope(z),z);
      sun.position.copy(sun.target.position).addScaledVector(light,35);
    }
    const view=cull(camera);
    const activeView=cached&&!sun.shadow.needsUpdate?view:null;
    if(cached) {
      wedge(camera);
      for(let i=0;i<selectors.length;i++)selectors[i](activeView);
    }
    flutter(run,activeView);
  }
  return {update,bake,install:cast=>{shadows.cast=cast},textures:[sky,firs]};
}
