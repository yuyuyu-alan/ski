import * as T from 'three';
import skyURL from './peaks.webp';
import {clamp,smooth,slope,lip,ramps,finish} from './game.js';

const sin=Math.sin, cos=Math.cos, abs=Math.abs;
export function rng(seed) {
  return ()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
}
export function floor(x,z) {
  const a=abs(x), b=a-4.65;
  if(b<=0) return slope(z)+lip(-z,x);
  const drift=.42*sin(z*.52+x*.7)+.24*cos(x*1.75-z*.33)+.4*cos(z*.31)+.15*sin(x*3+z*1.9);
  return slope(z)+smooth(b/2.8)*(1.12+drift)+b*(.17+.14*sin(z*.078+x*.1));
}

export function landscape(scene, camera, software) {
  const sky = new T.TextureLoader().load(skyURL);
  sky.colorSpace=T.SRGBColorSpace;
  scene.background=sky;
  const shade = new T.Color(0x9ebdd9);
  scene.fog=new T.FogExp2(shade,.014);
  const sun = new T.DirectionalLight(0xffe6c8,2.17);
  scene.add(sun,sun.target,new T.HemisphereLight(0xc4dfff,0xe0edff,1.87));
  sun.castShadow=true;
  sun.shadow.mapSize.setScalar(software ? 640 : 1024);
  Object.assign(sun.shadow.camera,{left:-10,right:10,bottom:-12,top:12,near:.8,far:55});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias=.021; sun.shadow.bias=-.00033; sun.shadow.radius=1.45;

  const snow = snowMaterial(software);
  const parts=[];
  for(let z=24; z>-666;z-=24) {
    // Coarser longitudinal samples at distance. Both resolutions retain
    // every vertex on shared boundaries, so no daylight shows through.
    const near=section(z,snow,1),far=section(z,snow,4);
    scene.add(near,far); parts.push({near,far,d:-z});
  }
  const decor = features(scene);
  const cable = tram(scene);
  return (run,yaw,pitch)=>{
    const d=run.distance;
    // Distant peaks are an infinity backdrop. Follow the camera's optical
    // axis without letting the image slide with the nearby meshes.
    const f=Math.tan(camera.fov*Math.PI/360);
    const ry=Math.min(2.02,f*3.06), rx=Math.min(.94,ry*camera.aspect/2.5);
    sky.repeat.set(rx,ry);
    sky.offset.set(clamp(.5-rx*.5-yaw*.29-d*.000035,0,1-rx), .382-ry*.55+(pitch-.17)*-.80);
    for (const part of parts) {
      const dz=part.d-d;
      const inFront=dz>-31 && dz<101;
      part.near.visible=inFront && dz<25;
      part.far.visible=inFront && dz>=25;
    }
    const tz=-d-5, ty=slope(tz);
    sun.target.position.set(0,ty,tz);
    sun.position.set(-14,ty+22,tz-10);
    decor(d,run.time);
    cable(d,run.time);
  };
}

// Pixel grain and directional grooves are packed once; no runtime canvas
// uploads. Mipmapping removes shimmer in the high-frequency corduroy.
function snowMaterial(software) {
  const n=512, pixels=new Uint8Array(n*n*4), random=rng(3719);
  for(let i=0;i<n*n;i++){
    const x=i%n,y=i>>9, p=i*4;
    const a=x*2*Math.PI/n,b=y*2*Math.PI/n;
    const wind=sin(6*a+sin(4*b))*cos(7*b)+cos(11*a+cos(3*b)*2)+sin(15*b+3*a+cos(a));
    pixels[p]=clamp(137+(random()-.5)*145+wind*13,0,255);
    pixels[p+1]=128+95*cos(93*a+sin(b)*.27);
    pixels[p+2]=random()*255;
    pixels[p+3]=255;
  }
  const grain=new T.DataTexture(pixels,n,n);
  grain.wrapS=grain.wrapT=T.RepeatWrapping;
  grain.generateMipmaps=true; grain.minFilter=T.LinearMipMapLinearFilter;
  grain.magFilter=T.LinearFilter; grain.anisotropy=software?1:4; grain.needsUpdate=true;
  const m=new T.MeshLambertMaterial({color:0xffffff,vertexColors:true,map:grain});
  m.onBeforeCompile=(shader)=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      vec3 ice=texture2D(map,vMapUv).rgb;
      float powder=texture2D(map,vMapUv*0.215).r-.52;
      float cord=1.-smoothstep(.97,1.64,abs(vMapUv.x));
      float groove=(ice.g-.5)*cord;
      diffuseColor.rgb*=.98+.135*(ice.r-.52)+.14*powder+.145*groove;
      diffuseColor.rgb+=.48*smoothstep(.91,.99,ice.b);
      float line=abs(fract(vMapUv.x*2.0+.032*sin(1.5*vMapUv.y))-.5);
      diffuseColor.rgb*=1.-.042*cord*(1.-smoothstep(0.,.016,line));
    `);
  };
  return m;
}
function section(start,material,stride) {
  const xs=[-60,-42,-28,-21,-17,-14,-12,-10,-9,-8,-7.3,-6.7,-6.2,-5.8,-5.4,-5,-4.7];
  const outer=xs.slice().reverse().map(n=>-n);
  for(let i=-15;i<=15;i++) xs.push(i*.3);
  xs.push(...outer);
  const pos=[],uv=[],colors=[],indices=[],count=xs.length;
  for(let row=0;row<=48;row+=stride) {
    const z=start-row*.5;
    for(let i=0;i<count;i++) {
      const x=xs[i],y=floor(x,z);
      const edge=smooth((abs(x)-4.6)/3.6);
      const v=.995-edge*(.145+.11*sin(x*1.6+z*.7)+.045*cos(z*.2));
      const track=smooth((abs(x)-2.55)/2.3);
      pos.push(x,y,z);
      uv.push(x*.32,z*.32);
      colors.push(v*(1-.09*track),v*(1-.045*track),Math.min(1,v+track*.08));
      if(row<48 && i<count-1) {
        const k=row/stride*count+i;
        indices.push(k,k+1,k+count,k+count,k+1,k+1+count);
      }
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geo.setIndex(indices); geo.computeVertexNormals();
  const m=new T.Mesh(geo,material);
  m.receiveShadow=true;
  return m;
}

function texture(w,h,draw) {
  const c=document.createElement('canvas');
  c.width=w;c.height=h; draw(c.getContext('2d'));
  const t=new T.CanvasTexture(c); t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;
  return t;
}
function features(scene) {
  const flagImg=texture(128,384,c=>{
    c.fillStyle='#0845c0';c.fillRect(0,0,128,384);
    c.fillStyle='#3382ff';c.fillRect(5,0,5,384);
    c.fillStyle='#ffe236';c.fillRect(0,332,128,9);
    c.fillStyle='white';c.beginPath();c.moveTo(20,95);c.lineTo(62,28);c.lineTo(105,95);c.lineTo(76,95);c.lineTo(56,63);c.lineTo(39,95);c.fill();
    c.translate(48,313);c.rotate(-Math.PI/2);
    c.font='italic 900 35px sans-serif';c.fillText('SKYBOUND',0,28);
  });
  const flag=new T.MeshBasicMaterial({map:flagImg,side:T.DoubleSide});
  const steel=new T.MeshLambertMaterial({color:0x323f59});
  const blue=new T.MeshBasicMaterial({color:0x1261ea});
  const orange=new T.MeshBasicMaterial({color:0xff4621});
  const pole=new T.CylinderGeometry(.027,.043,1,6);
  const items=[];
  for(const [d,x] of ramps){
    const g=new T.Group();scene.add(g);items.push({d,g});
    for(const side of [-1,1]){
      const px=x+side*2.24,py=floor(px,-d);
      const p=new T.Mesh(pole,steel);p.scale.y=3.27;
      p.position.set(px,py+1.45,-d); p.castShadow=true; g.add(p);
      const cut=new T.PlaneGeometry(.77,2.24,7,4);
      const a=cut.attributes.position;
      for(let i=0;i<a.count;i++)a.setZ(i,.115*sin(7*a.getX(i)+.73*a.getY(i))-.08);
      const f=new T.Mesh(cut,flag);f.position.set(px+side*.393,py+1.94,-d);
      f.castShadow=true;g.add(f);
      const v=[];
      for(let j=0;j<16;j++)for(const [u,q] of [[0,0],[1,0],[1,1],[0,0],[1,1],[0,1]]) {
        const xx=x+side*(1.88+u*.096),z=-d+(j+q)*.5;
        v.push(xx,floor(xx,z)+.019,z);
      }
      const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(v,3));
      const line=new T.Mesh(geo,blue);blue.side=T.DoubleSide;g.add(line);
    }
    const tip=new T.Mesh(new T.BoxGeometry(4,.02,.12),blue);
    tip.position.set(x,floor(x,-d)+.017,-d);g.add(tip);
  }
  const banner=texture(768,96,c=>{
    c.fillStyle='#112039'; c.fillRect(0,0,768,96); c.fillStyle='white';
    for(let i=0;i<7;i++)for(let j=0;j<4;j++)if((i+j)%2===0)for(const offset of [0,600])c.fillRect(offset+i*24,j*24,24,24);
    c.textAlign='center';c.font='italic 900 64px sans-serif';c.fillText('FINISH',384,73);
  });
  const gate=new T.Group();scene.add(gate);items.push({d:finish,g:gate});
  gate.position.set(0,slope(-finish),-finish);
  const b=new T.Mesh(new T.PlaneGeometry(10,1.25),new T.MeshBasicMaterial({map:banner,side:T.DoubleSide}));b.position.y=5.2; gate.add(b);
  for(const side of [-1,1]) {
    const p=new T.Mesh(pole,steel);p.position.set(side*5,2.8,0);p.scale.set(3,6,3);gate.add(p);
  }
  const posts=new T.InstancedMesh(pole,orange,80), tmp=new T.Object3D();
  let count=0;
  for(let z=6;z>-550;z-=15)for(const side of [-1,1]){
    const x=side*5.35;
    tmp.position.set(x,floor(x,z)+.48,z);tmp.scale.y=1.15;tmp.rotation.z=-side*.05;tmp.updateMatrix();
    posts.setMatrixAt(count++,tmp.matrix);
  }
  posts.count=count;scene.add(posts);
  return d=>{for(const item of items)item.g.visible=item.d-d<98 && item.d-d>-9};
}

function tram(scene) {
  const tramway=new T.Group();
  const dark=new T.MeshBasicMaterial({color:0x0a101e});
  const metal=new T.MeshBasicMaterial({color:0xe53616});
  const trim=new T.MeshBasicMaterial({color:0xf8f2db});
  const top=new T.MeshLambertMaterial({color:0x435266});
  const glass=new T.MeshPhongMaterial({color:0x09233f,specular:0x7088b5,shininess:3});
  function box(parent,m,x,y,z,w,h,depth) {
    const obj=new T.Mesh(new T.BoxGeometry(w,h,depth),m);
    obj.position.set(x,y,z);parent.add(obj);return obj;
  }
  for(const n of [0,.32]) box(tramway,dark,0,n,0,130,.045,.05);
  const cabins=[];
  for(let i=0;i<3;i++) {
    const cabin=new T.Group();tramway.add(cabin);cabins.push(cabin);
    box(cabin,dark,0,.12,0,.75,.18,.17);
    box(cabin,dark,0,-.62,0,.104,1.39,.14);
    box(cabin,top,0,-1.12,0,2.32,.14,1.68);
    box(cabin,trim,0,-2.76,0,2.68,.09,1.89);
    box(cabin,metal,0,-2.2,0,2.66,2,1.86);
    box(cabin,glass,0,-2.05,0,2.7,1.1,1.90);
    box(cabin,dark,0,-3.24,0,2.44,.16,1.73);
    for(const x of [-1.27,-.49,.49,1.27])box(cabin,dark,x,-2,0,.078,1.2,1.94);
    cabin.rotation.z=-.11;
    cabin.rotation.y=-.22;
  }
  scene.add(tramway);
  tramway.rotation.z=.094;tramway.rotation.y=.16;
  return (d,t)=>{
    const along=42+Math.floor((d+18)/118)*118;
    tramway.position.set(0,slope(-along)+11.8,-along);
    for(let i=0;i<3;i++)cabins[i].position.x=((i*32+49.3-t*2.45)%96+96)%96-48;
  };
}
