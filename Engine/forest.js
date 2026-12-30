import firURL from './fir.png';

// Four procedurally rendered alpine firs with sunlight baked into the snow.
// Taper around the canopy to reduce alpha-tested pixels on mobile.
const profile = [[0,1],[.36,.81],[.69,.57],[.92,.31],[1,.14]];
const sectionLength = 32;

export function createForest(THREE, scene, floor) {
  const atlas = new THREE.TextureLoader().load(firURL);
  atlas.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({
    map:atlas, side:THREE.DoubleSide, vertexColors:true,
    alphaTest:.4, toneMapped:false
  });

  let seed=32087;
  function random() {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  }

  const sections = [];
  // Each draw covers both banks of one section, split at the shadow boundary.
  for (let start=-15; start<650; start+=sectionLength) {
    for (const near of [true,false]) {
      const xyz=[], uv=[], rgb=[], indices=[];
      function tree(x,z,h) {
        const y=floor(x,z)-.12;
        const width=h*(.224+.067*random());
        const lean=(random()-.5)*h*.079;
        const tint=.79+random()*.29;
        const sprite=Math.floor(random()*4), flip=random()<.5?1:-1;
        const angle=Math.sign(x)*(.29+random()*.43);
        const dx=Math.cos(angle)*width, dz=Math.sin(angle)*width;
        // A shallow convex crown gives close trees parallax as the camera
        // orbits. Keep the trunk base fixed and the distant silhouettes flat.
        const across=near?2:1;
        for (const [v,radius] of profile) {
          const light=(.62+.48*Math.min(v*1.85,1))*tint;
          for (let i=0;i<=across;i++) {
            const r=radius*(2*i/across-1);
            const depth=v>0 && v<1 && r===0 ? .38*radius : 0;
            const j=xyz.length/3;
            xyz.push(x+r*dx+lean*v-depth*dz,y+v*h,z+r*dz+depth*dx);
            uv.push((sprite+.5+.5*r*flip)/4,v);
            rgb.push(light*.97,light,light*1.04);
            if (v>0 && i>0) {
              const prev=j-across-1;
              indices.push(prev-1,prev,j-1, j-1,prev,j);
            }
          }
        }
      }

      for (const side of [-1,1]) {
        // Jittered stands broken by glades. Keep a few low saplings at the
        // snowline and leave the middle of the run open to the skyline.
        const rows=near?4:8;
        for(let row=0;row<rows;row++) {
          const count=near?8:6;
          for(let i=0;i<count;i++) {
            const distance=start+(i+.08+.84*random())*sectionLength/count;
            if (distance>650) break;
            const x=near?6.55+row*4+random()*3.3:22.6+row*5.25+random()*4.85;
            const glade=Math.sin(distance*.097+side*1.8+x*.14)
              +Math.cos(distance*.041-side*x*.22);
            if (random()>(near?.65:.76)+.31*glade) continue;
            const height=random()<.18?1.65+random()*3.2:5.6+random()*7.3;
            tree(side*x,-distance,height);
          }
        }
      }

      if(!indices.length) continue;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
      geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
      geometry.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));
      geometry.setIndex(indices);
      const mesh = new THREE.Mesh(geometry,material);
      scene.add(mesh);
      sections.push({mesh,start,near});
    }
  }

  return function update(distance,camera) {
    for(const {mesh,start,near} of sections) {
      const ahead=start-distance;
      mesh.visible=!!atlas.image && ahead+sectionLength> -22 && ahead<146;
      mesh.castShadow=near && ahead<54;
    }
  };
}
