import {frameBudget} from './budget.js';
import {silhouette} from './silhouette.js';
import * as T from 'three';
import {landscape,light} from './mountain.js';
import {createRider} from './rider.js';
import {createSnow} from './snow.js';
import {follow} from './camera.js';
import {Ride,exhibition,touch} from './game.js';

const {max}=Math;
export function createRenderer(canvas) {
  const renderer=new T.WebGLRenderer({canvas,alpha:false,antialias:false,powerPreference:'high-performance'});
  const gl=renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');
  const software=!!ext&&/SwiftShader|llvmpipe|software renderer/i.test(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
  const mobile=navigator.maxTouchPoints>0;
  const cached=software||mobile;
  const budget=frameBudget(software,mobile);
  const camera=new T.PerspectiveCamera(48,1,.09,182);
  const scene=new T.Scene();
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=cached?T.BasicShadowMap:T.PCFSoftShadowMap;
  const env=landscape(scene,camera,cached,software);
  const rider=createRider(T,software,env.textures[0],mobile,mobile&&!software);
  const cast=cached?silhouette(rider.root,light):null;
  if(cast)env.install(cast);
  const snow=createSnow(scene,software,mobile,camera);
  rider.root.traverse(obj=>{
    if(!obj.isMesh)return;
    obj.castShadow=!cached;
    obj.receiveShadow=!cached;
    // On mobile draw the opaque rider before the slope. Its depth can
    // reject the snow grain, shadow and dye work underneath the silhouette.
    // Leave the rider's relative order and the blended spray pass intact.
    if(cached&&!obj.material.transparent&&obj.material.depthWrite)obj.renderOrder=-1;
  });
  scene.add(rider.root);
  let w=1,h=1,hero=false;
  function size(){
    w=max(canvas.clientWidth,1); h=max(canvas.clientHeight,1);
    const ratio=budget.ratio(w,h,devicePixelRatio,hero);
    const pw=max(2,Math.floor(w*ratio)), ph=max(2,Math.floor(h*ratio));
    if(pw!==canvas.width||ph!==canvas.height)renderer.setSize(pw,ph,false);
    camera.aspect=w/h;
    budget.reset();
  }
  function draw(r,mode,ms=0,timing=null){
    const cover=mode==='cover';
    if(cover!==hero){hero=cover;size()}
    if(!cover&&budget.sample(ms,(mode==='ride'||mode==='bench')?r.time-touch:null))size();
    follow(camera,w,h,r,mode);
    const begin=timing?performance.now():0;
    rider.root.position.set(r.lane,r.y,-r.distance);
    rider.root.rotation.x=-r.worldPitch;
    rider.pose(r);
    const posed=timing?performance.now():0;
    cast?.update();
    env.update(r,camera.rotation.y,cover);
    snow(r);
    const readyToDraw=timing?performance.now():0;
    renderer.render(scene,camera);
    if(timing){
      timing.pose=posed-begin;
      timing.scene=readyToDraw-posed;
      timing.draw=performance.now()-readyToDraw;
    }
  }
  function cover() {
    // Prime the track and loose snow for the opening still using game time.
    const r=new Ride(exhibition());
    r.advance(.99);
    for(let i=0;i<33;i++){r.advance(1/60);snow(r)}
    draw(r,'cover');
  }
  const ready=new Promise((resolve,reject)=>{
    const end=performance.now()+14000;
    function check(){
      if(env.textures.every(tx=>tx.image))resolve();
      else if(performance.now()>end)reject(new Error('Texture loading timeout'));
      else setTimeout(check,20);
    }
    check();
  }).then(()=>env.bake(renderer));
  size();
  return {draw,cover,resize:size,ready};
}
