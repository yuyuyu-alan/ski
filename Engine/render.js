import * as T from 'three';
import {floor, landscape,rng} from './mountain.js';
import {clamp, crystals, slope, lip,smooth} from './game.js';
import {createRider} from './rider.js';
import {createForest} from './forest.js';

function softDisc() {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=64;
  const ctx=canvas.getContext('2d'), grad=ctx.createRadialGradient(32,32,1,32,32,31);
  grad.addColorStop(0,'#fff');grad.addColorStop(.4,'#ffffff95');grad.addColorStop(1,'#ffffff00');
  ctx.fillStyle=grad;ctx.fillRect(0,0,64,64);
  return new T.CanvasTexture(canvas);
}

function gems(scene,disc) {
  const halo=new T.SpriteMaterial({map:disc,color:0xffc013,transparent:true,opacity:.44,depthWrite:false});
  const geo=new T.OctahedronGeometry(.265);
  const p=geo.attributes.position;
  const colors=[];
  for(let i=0;i<p.count;i++) {
    const rgb=new T.Color([0xffae00,0xffeb61,0xffce06,0xfe8400][Math.floor(i/3)%4]);
    colors.push(rgb.r,rgb.g,rgb.b);
  }
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  const mat=new T.MeshPhongMaterial({vertexColors:true,emissive:0x9e3c00,shininess:18,specular:0xffce56});
  const list=crystals.map(([d,x])=>{
    const gem=new T.Mesh(geo,mat);gem.position.set(x,floor(x,-d)+.78,-d);gem.scale.y=1.35;
    gem.castShadow=true;scene.add(gem);
    const aura=new T.Sprite(halo); aura.scale.setScalar(1.26);gem.add(aura);
    return gem;
  });
  return run=>{
    for(let i=0;i<list.length;i++){
      const gem=list[i];
      gem.visible=i>=run.nextCrystal && -gem.position.z-run.distance <60;
      if(!gem.visible)continue;
      gem.rotation.y=run.time*2.65+i*.51;
      gem.position.y=floor(gem.position.x,gem.position.z)+.76+.07*Math.sin(i*2+run.time*4);
    }
  };
}

function powder(scene,disc) {
  const random=rng(8274);
  const amount=240,coords=new Float32Array(amount*3),velocity=new Float32Array(amount*3),born=new Float32Array(amount);
  const geo=new T.BufferGeometry(), pos=new T.BufferAttribute(coords,3).setUsage(T.DynamicDrawUsage);
  geo.setAttribute('position',pos);
  const mat=new T.PointsMaterial({size:.235,color:0xffffff,opacity:.95,map:disc,transparent:true,depthWrite:false});
  const dust=new T.Points(geo,mat);dust.frustumCulled=false;scene.add(dust);
  const density = 54, edges=new Float32Array(density*6),ind=[];
  const track=new T.BufferGeometry();
  const tpos=new T.BufferAttribute(edges,3).setUsage(T.DynamicDrawUsage);
  track.setAttribute('position',tpos);
  for(let j=0;j<density-1;j++){ const k=j*2;ind.push(k,k+1,k+2,k+1,k+3,k+2); }
  track.setIndex(ind);
  const rut=new T.Mesh(track,new T.MeshBasicMaterial({color:0x7395b8,opacity:.23,transparent:true,
    depthWrite:false,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-3}));
  rut.frustumCulled=false;scene.add(rut);
  const shade=new T.Mesh(new T.PlaneGeometry(1.9,.8),
    new T.MeshBasicMaterial({map:disc,color:0x25466a,opacity:.65,transparent:true,depthWrite:false}));
  shade.rotation.order='YXZ';scene.add(shade);
  let tick=0,count=0,distance=-1,previous=0,carry=0;
  function reset() {
    tick=count=previous=carry=0;distance=-1;born.fill(-1);coords.fill(-1000);
  }
  reset();
  return (run,y,angle)=>{
    if(run.time<previous)reset();
    const dt=run.time-previous;previous=run.time;
    const lane=run.lane,d=run.distance;
    shade.visible=!run.duration || run.air<.1;
    shade.position.set(lane,floor(lane,-d)+.037,-d);
    shade.rotation.set(-Math.PI/2-angle,.84-.4*run.lean,0);
    if(run.duration) count=0;
    if(!run.duration && d-distance>.10){
      distance=d;
      edges.copyWithin(6,0,edges.length-6);
      for(let i=0;i<2;i++){
        const x=lane+(i-.5)*(.12+.16*Math.abs(run.lean));
        tpos.setXYZ(i,x,floor(x,-d)+.008,-d);
      }
      count=Math.min(count+1,density);
      tpos.needsUpdate=true;
    }
    track.setDrawRange(0,Math.max(0,count-1)*6);
    if(!run.duration && dt>0) {
      carry+=dt*(146+Math.abs(run.lean)*130+run.landing*600);
      const n=Math.min(amount,Math.floor(carry));carry-=n;
      for(let i=0;i<n;i++){
        const j=tick%amount;tick++;
        const t=random()*dt,side=random()-.5;
        const vigor=.88+Math.abs(run.lean)*.48+run.landing*2.75;
        born[j]=run.time-t;
        pos.setXYZ(j,lane-.36+side*.59,y+.04+random()*.06,-d+.46+run.speed*t);
        velocity[j*3]=(side*4.8-1.64-run.lean*2.8)*vigor;
        velocity[j*3+1]=random()*2.95*vigor;
        velocity[j*3+2]=2+random()*1.86;
      }
    }
    for(let i=0;i<amount;i++) {
      if(born[i]<0)continue;
      if(run.time-born[i]>.45) { born[i]=-1;pos.setXYZ(i,0,-1000,0);continue; }
      const k=i*3;
      coords[k]+=velocity[k]*dt;
      coords[k+1]+=velocity[k+1]*dt;
      velocity[k+1]-=9.8*dt;
      coords[k+2]+=velocity[k+2]*dt;
    }
    pos.needsUpdate=true; dust.visible=run.time>0;
  };
}

export function createRenderer(canvas) {
  const renderer=new T.WebGLRenderer({canvas,antialias:false,alpha:false,powerPreference:'high-performance'});
  const scene=new T.Scene();
  const camera=new T.PerspectiveCamera(56,1,.09,175);
  // Software WebGL needs a smaller geometry and fill budget than Metal.
  const gpu=renderer.getContext();
  const info=gpu.getExtension('WEBGL_debug_renderer_info');
  const software=!!info && /SwiftShader|llvmpipe|software renderer/i.test(gpu.getParameter(info.UNMASKED_RENDERER_WEBGL));
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=software?T.BasicShadowMap:T.PCFSoftShadowMap;
  const bg=landscape(scene,camera,software);
  const forest=createForest(T,scene,floor);
  const disc=softDisc();
  const particles=powder(scene,disc);
  const pickUps=gems(scene,disc);
  const rider=createRider(T,software);
  rider.root.traverse(m=>{if(m.isMesh) m.castShadow=true;});
  scene.add(rider.root);
  let scale=1, width=0,height=0, last=0,average=16, samples=0,cover=true;
  // Cap the fragment budget, keeping DOM controls at native panel resolution.
  // Change size with hysteresis, never on every frame.
  function resize() {
    width=canvas.clientWidth; height=canvas.clientHeight;
    const pixels=width*height;
    if(!pixels)return;
    camera.aspect=width/height;
    camera.fov=clamp(57/Math.sqrt(Math.max(1,camera.aspect)),42,57);
    camera.updateProjectionMatrix();
    const dpr=window.devicePixelRatio||1;
    const cap=software?430000:1420000;
    const ratio=cover ? Math.min(2,Math.sqrt(1600000/pixels))
      : Math.min(dpr,2,Math.sqrt(cap/pixels))*scale;
    renderer.setSize(Math.max(1,Math.floor(width*ratio)),Math.max(1,Math.floor(height*ratio)),false);
    samples=0;
  }
  resize();

  function draw(run,stamp) {
    if(!width||!height)return;
    if(cover && run.phase==='riding') {cover=false;resize();}
    const {distance:d,lane:x,time:t,air,lean}=run;
    if(run.phase==='riding' && last && stamp-last<500) {
      average+=((stamp-last)-average)*.10;
      if(++samples>14) {
        if(average>23 && scale>.67) {scale=Math.max(.67,scale-.17);resize();}
        else if(average<17.4 && samples>180 && scale<1) {scale=Math.min(1,scale+.08);resize();}
      }
    }
    last=run.phase==='riding'?stamp:0;
    const z=-d,y=slope(z)+run.lift+.015;
    const grade=Math.atan((floor(x,z+.28)-floor(x,z-.28))/.56);
    const worldPitch=grade*(1-smooth(air*2.15));
    const bend=run.landing/.36;
    rider.root.position.set(x,y,z);
    rider.root.rotation.x=-worldPitch;
    rider.pose({lean,air,time:t,flip:run.rotation,landing:bend,stumble:run.stumble/.78,speed:run.speed});
    // Orbit on takeoff, keeping the athlete over the same spot on screen.
    const intro=1-smooth(t/1.15);
    const arc=smooth(air);
    const wide=camera.aspect>1;
    const radius=(wide?5.75:5.34)-intro*.64+arc*.29;
    const yaw=.022+.096*intro+.42*arc-.11*lean-x*.024;
    const lookOff=(intro*.01+.065)*Math.min(1,camera.aspect*1.8);
    const eye=2.13-intro*.18-arc*1.26;
    const cy=y+eye-lip(d,x)*.38-bend*.08;
    const targetFraction=.708-(wide?.054:.119)*arc;
    const pitch=Math.atan2(cy-y,radius)-Math.atan(2*(targetFraction-.5)*Math.tan(camera.fov*Math.PI/360));
    camera.position.set(x-lookOff+radius*Math.sin(yaw),cy,z+radius*Math.cos(yaw));
    camera.rotation.set(-pitch,yaw,-.033*lean,'YXZ');
    bg(run,yaw,pitch);
    forest(d,camera);
    pickUps(run);
    particles(run,y,grade);
    renderer.render(scene,camera);
  }
  const ready=new Promise((resolve,reject)=>{
    const textures=[scene.background,...scene.children.map(n=>n.material?.map).filter(Boolean)];
    const until=performance.now()+12000;
    function check(){
      if(textures.every(t=>t.image))resolve();
      else if(performance.now()>until)reject(new Error('Texture loading timed out'));
      else setTimeout(check,25);
    }
    check();
  });
  return {draw,resize,ready};
}
