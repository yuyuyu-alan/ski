import * as T from 'three';
import {visibleRange} from './visible.js';

export function rng(seed) {
  return ()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
}

// The silhouettes taper from the snowline to the top shoot. Bend the cards
// along the trunk to give the near boughs depth as the camera swings around.
const crown = [[0,1],[.36,.81],[.69,.57],[.92,.31],[1,.14]];
export function forest(scene,ground,finish,software,firURL,selectors=null) {
  const atlas=new T.TextureLoader().load(firURL);
  atlas.colorSpace=T.SRGBColorSpace;
  const material=new T.MeshBasicMaterial({
    map:atlas,side:T.DoubleSide,vertexColors:true,alphaTest:.40
  });
  // Keep the tapered canopy broad in profile when the camera passes around
  // the rider. Its root stays in world space; the depth pass remains fixed.
  material.onBeforeCompile=shader=>{
    shader.vertexShader='attribute vec4 trunk;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>', `
        vec2 front=normalize(cameraPosition.xz-trunk.xy);
        vec2 flank=vec2(front.y,-front.x);
        vec2 xz=trunk.xy+flank*trunk.z+front*trunk.w;
        vec3 transformed=vec3(xz.x,position.y,xz.y);
      `);
  };
  const random=rng(134816);
  for(let start=-40;start<finish+40;start+=40) {
    const xyz=[],uv=[],rgb=[],indices=[],trunks=[],trees=[];
    function fir(x,z,h,farRow=false) {
      const y=ground(x,z)-.32, width=h*(.232+.084*random());
      const lean=(random()-.5)*h*.065;
      const tint=.76+random()*.33;
      const sprite=Math.floor(random()*4), flip=random()<.5?1:-1;
      const angle=Math.sign(x)*(.48+random()*.25)+(x>0 && -z<28 ? .65:0);
      const dx=Math.cos(angle)*width, dz=Math.sin(angle)*width;
      // Leave a window across the upper ridge into the valley behind the start.
      if(software&&farRow)return;
      if(x>0 && Math.abs(-z+.55*x-26)<5.6) return;
      if(selectors) {
        // Cover every camera-facing rotation, the bent centreline and the
        // original non-rotating silhouette used to cache the sun shadow.
        const r=width+.003;
        const bounds=new T.Box3(
          new T.Vector3(x-r+Math.min(0,lean),y-.003,z-r),
          new T.Vector3(x+r+Math.max(0,lean),y+h+.003,z+r));
        trees.push({x,z,bounds,start:indices.length});
      }
      for (const [v,radius] of crown) {
        if(software&&(v===.36||v===.69))continue;
        const light=(.51+.64*Math.min(v*1.85,1))*tint;
        for (let i=-1;i<=1;i++) {
          const r=radius*i;
          const depth=v>0 && v<1 && i===0 ? .35*radius : 0;
          const j=xyz.length/3;
          xyz.push(x+r*dx+lean*v-depth*dz,y+v*h,z+r*dz+depth*dx);
          trunks.push(x+lean*v,z,r*width,depth*width);
          uv.push((sprite+.5+.5*r*flip)/4,v);
          rgb.push(light*.97,light,light*1.06);
          if (v>0 && i>-1) indices.push(j-4,j-3,j-1,j-1,j-3,j);
        }
      }
    }

    for (const side of [-1,1]) {
      for(let row=0;row<5;row++) {
        for(let i=0;i<9;i++) {
          const d=start+(i+.10+.80*random())*40/9;
          const x=8.6+row*4.25+random()*3.9;
          const stand=Math.sin(d*.16+side*1.7+x*.12)+Math.cos(d*.075-side*x*.22);
          if (random()>.61+.31*stand) continue;
          // The takeoff is a natural break in the stand at the crest.
          const clearing=Math.min(1,Math.max(0,(d-33)/12),Math.max(0,(109-d)/14));
          if (x<8.6+clearing*13) continue;
          const height=(random()<.16?2.2+random()*2.9:5.6+random()*7.8);
          fir(side*x,-d,height,row>1 && (row!==3||i%2===0));
        }
      }
    }
    // A broken group on the west bank throws long shadows across the approach.
    if(start===0) {
      fir(-9.3,-17,12.5);
      fir(-11.2,-15.8,7.8);
      fir(-8.7,-27.8,12.2);
      fir(-9.6,-37.8,9.4);
      fir(9.4,-36.5,8.7);
      fir(8.2,-30.1,5.7);
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
    g.setAttribute('trunk',new T.Float32BufferAttribute(trunks,4));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
    g.setIndex(indices);
    const batch=new T.Mesh(g,material);
    batch.castShadow=true;
    scene.add(batch);
    if(trees.length)selectors.push(standRange(batch,trees));
  }
  return atlas;
}

// Keep a single opaque draw for each stand. Consecutive trees on each
// flank make it possible to trim both the far bank and passed trees.
function standRange(batch,trees) {
  const g=batch.geometry, index=g.index.array, original=index.slice();
  const stride=index.length/trees.length;
  trees.sort((a,b)=>Math.sign(a.x)-Math.sign(b.x)||a.z-b.z);
  for(let i=0;i<trees.length;i++) {
    const start=trees[i].start;
    index.set(original.subarray(start,start+stride),i*stride);
    trees[i].start=i*stride;
    trees[i].end=(i+1)*stride;
  }
  const select=visibleRange(g,trees);
  return view=>{
    if(!view) {
      // A refreshed shadow map must also see off-camera casters.
      batch.visible=true;batch.frustumCulled=true;
      g.setDrawRange(0,index.length);
      return;
    }
    batch.frustumCulled=false;
    batch.visible=select(view);
  };
}
