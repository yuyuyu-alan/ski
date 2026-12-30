import {glove} from './gear/gloves.js'
import {suit} from './scan/suit.js'
import {createCloth} from './cloth.js'

// Each clothing vertex has exactly two influences. On small devices the
// whole palette fits in 68 vertex uniform vectors (WebGL2 guarantees 256).
// Reuse Three's per-frame matrix storage without sampling a bone texture.
function compactSkin(material,skeleton) {
  // Allocate once here so Three won't replace boneMatrices on first draw.
  skeleton.computeBoneTexture()
  const count=skeleton.bones.length
  const palette=skeleton.boneMatrices.subarray(0,16*count)
  const decorate=material.onBeforeCompile
  material.onBeforeCompile=function(shader,renderer) {
    decorate.call(this,shader,renderer)
    shader.uniforms.riderBones={value:palette}
    shader.vertexShader=shader.vertexShader
      // The suit uses a single relative pressure shape. Read its static
      // deltas directly alongside each vertex, keeping Three's per-panel
      // weight, without indexing a separate texture array for every draw.
      .replace('#include <morphtarget_pars_vertex>',`
        #ifdef USE_MORPHTARGETS
          attribute vec3 pressurePosition, pressureNormal;
          uniform float morphTargetInfluences[1];
        #endif`)
      .replace('#include <morphnormal_vertex>',`
        #ifdef USE_MORPHNORMALS
          objectNormal += pressureNormal * morphTargetInfluences[0];
        #endif`)
      .replace('#include <morphtarget_vertex>',`
        #ifdef USE_MORPHTARGETS
          transformed += pressurePosition * morphTargetInfluences[0];
        #endif`)
      .replace('#include <skinning_pars_vertex>',`
        #ifdef USE_SKINNING
          uniform mat4 bindMatrix;
          uniform mat4 riderBones[${count}];
        #endif`)
      .replace('#include <skinbase_vertex>',`
        #ifdef USE_SKINNING
          mat4 jointBlend = riderBones[int(skinIndex.x)] * skinWeight.x
                          + riderBones[int(skinIndex.y)] * skinWeight.y;
        #endif`)
      .replace('#include <skinnormal_vertex>',`
        #ifdef USE_SKINNING
          // The bind pose is translation only for every garment.
          vec3 worldFabricNormal = mat3(jointBlend) * objectNormal;
        #endif`)
      .replace('#include <defaultnormal_vertex>',`
        #ifdef USE_SKINNING
          vec3 transformedNormal = mat3(viewMatrix) * worldFabricNormal;
        #else
          #include <defaultnormal_vertex>
        #endif`)
      .replace('#include <skinning_vertex>',`
        #ifdef USE_SKINNING
          vec4 worldFabric = jointBlend * vec4(transformed + bindMatrix[3].xyz,1.);
        #endif`)
      // The palette is already in world coordinates. Avoid going back to
      // garment space only to multiply by the same model matrix again.
      .replace('#include <project_vertex>',`
        #ifdef USE_SKINNING
          vec4 mvPosition = viewMatrix * worldFabric;
          gl_Position = projectionMatrix * mvPosition;
        #else
          #include <project_vertex>
        #endif`)
  }
}

// The compact renderer projects the rider onto the snow using its own
// silhouette. These materials do not receive the cached terrain shadows.
// Exclude their shadow varyings and matrix work at compile time.
function compactLights(material) {
  const decorate=material.onBeforeCompile
  const key=material.customProgramCacheKey()
  material.customProgramCacheKey=()=>key+'-compact-lighting'
  material.onBeforeCompile=function(shader,renderer) {
    decorate.call(this,shader,renderer)
    shader.vertexShader='#undef USE_SHADOWMAP\n'+shader.vertexShader
    shader.fragmentShader='#undef USE_SHADOWMAP\n'+shader.fragmentShader
  }
}

// All distances are in metres. One vertex-coloured mesh per articulated part.
export function createRider(THREE, reduced=false, panorama=null, mobile=false, usePalette=false) {
  const compact=reduced||mobile
  const { sin, cos, PI, abs, max, sqrt } = Math
  const V = (x=0, y=0, z=0) => new THREE.Vector3(x,y,z)
  const orange = 0xef4a15, sun = 0xff5911, red = 0xad2e10
  const ink = 0x101724, black = 0x070d19, blue = 0x273544
  const cream = 0xf3eed8, grey = 0x708298, gold = 0xffad1a, cyan = 0x09d2dc
  const group = parent => {
    const g = new THREE.Group()
    if (parent) parent.add(g)
    return g
  }
  const root = group(), spin = group(root), board = group(spin)
  board.name = 'Board'
  const bones=[]
  function bone(name,parent,x,y,z) {
    const b=new THREE.Bone()
    b.position.set(x,y,z)
    b.name=name
    bones.push(b)
    parent.add(b)
    return b
  }
  // Bind pose in board space, arms and legs extended downwards. The
  // helmet is a rigid accessory under the neck, unlike the cloth panels.
  const hips=bone('Pelvis',board,0,0,0)
  const lumbar=bone('Spine',hips,0,.084,0)
  const chest=bone('Chest',lumbar,0,.165,0)
  const neck=bone('Neck',chest,0,.246,0)
  const head=bone('Helmet',neck,.014,.132,-.012)
  const rig=[-1,1].map((s,i)=>{
    const label=i?'Right':'Left'
    const thigh=bone(label+' hip',hips,s*.112,0,.004)
    const shin=bone(label+' knee',thigh,0,-.41,0)
    const ankle=bone(label+' ankle',shin,0,-.34,0)
    const arm=bone(label+' shoulder',chest,s*.207,.143,.01)
    const forearm=bone(label+' elbow',arm,0,-.292,0)
    const hand=bone(label+' wrist',forearm,0,-.245,0)
    return {thigh,shin,ankle,arm,forearm,hand}
  })
  board.updateMatrixWorld(true)
  const skeleton=new THREE.Skeleton(bones)
  const clamp=x=>Math.max(0,Math.min(1,x))
  const smooth=x=>clamp(x)**2*(3-2*clamp(x))
  // Moving occluders darken the spaces between knees, sleeves and the
  // front of the shell. Only the vertex shader evaluates the falloff.
  const shades=[head,chest,rig[0].shin,rig[1].shin,rig[0].hand,rig[1].hand]
  const centres=shades.map(()=>V())
  const cloth = reduced ? new THREE.MeshLambertMaterial({vertexColors:true}) : new THREE.MeshStandardMaterial({vertexColors:true, roughness:0.86})
  // The fabric weave belongs in object space, staying on the moving cloth.
  // Its contrast fades at distance to suppress pixel crawl on the phone.
  if(!reduced) cloth.onBeforeCompile = shader => {
    shader.uniforms.occluders={value:centres}
    shader.vertexShader = `varying vec3 localFabric;
      uniform vec3 occluders[6];
      varying float shellLight;
      float cover(vec3 d,vec3 normal,float r){
        float d2=dot(d,d)+.0002;
        float invD=inversesqrt(d2);
        float toward=max(dot(d,normal)*invD,0.);
        #ifdef COMPACT_RIDER
          float angularRadius=r*invD;
          return toward * min(.76,angularRadius*angularRadius);
        #else
          return toward * min(.76,r*r/d2);
        #endif
      }
    ` + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nlocalFabric = position;').replace('#include <project_vertex>',`
      #include <project_vertex>
      #if defined(USE_SKINNING) && defined(COMPACT_RIDER)
        vec3 P=worldFabric.xyz;
        vec3 N=normalize(worldFabricNormal);
      #else
        vec3 P=(modelMatrix*vec4(transformed,1.)).xyz;
        vec3 N=inverseTransformDirection(transformedNormal,viewMatrix);
      #endif
      float occ=cover(occluders[0]-P,N,.143)+cover(occluders[1]-P,N,.17)
               +cover(occluders[2]-P,N,.115)+cover(occluders[3]-P,N,.115)
               +cover(occluders[4]-P,N,.084)+cover(occluders[5]-P,N,.084);
      shellLight=1.-min(.56,.52*occ);
    `)
    shader.fragmentShader = 'varying float shellLight; varying vec3 localFabric;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
        float weave = dot(localFabric,vec3(920.0,1620.0,1110.0));
        float detail = 1.0-smoothstep(1.5,5.5,fwidth(weave));
        float thread = 0.;
        #ifdef COMPACT_RIDER
          // Skip the high-frequency weave when its antialiasing weight is zero.
          if(detail>0.)
        #endif
        thread = sin(weave)*sin(dot(localFabric,vec3(1090.0,-880.0,1230.0)));
        float crinkle = dot(localFabric,vec3(88.,163.,-71.));
        float nap = .072*sin(crinkle+1.95*sin(dot(localFabric,vec3(41.,-16.,72.))))
                         * sin(.53*crinkle-.93*cos(dot(localFabric,vec3(38.,44.,15.))));
        diffuseColor.rgb *= 1.0 + 0.122 * detail * thread + nap;
      `)
    // Fine back-lit fibres catch light on grazing surfaces.
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      outgoingLight*=shellLight;
      float grazing=pow(clamp(1.0-dot(normal,normalize(vViewPosition)),0.,1.),3.4);
      outgoingLight+=grazing*(vec3(.046,.062,.08)+diffuseColor.rgb*.145);
      #include <opaque_fragment>
    `)
  }
  if(compact) {
    cloth.defines={...cloth.defines,COMPACT_RIDER:1}
    compactSkin(cloth,skeleton)
  }
  const polymer = compact ? new THREE.MeshPhongMaterial({vertexColors:true,shininess:24,specular:0x373e46}) : new THREE.MeshStandardMaterial({vertexColors:true, roughness:0.34, metalness:0.18})
  const glass = new THREE.MeshPhongMaterial({vertexColors:true, shininess:65, specular:0xfff3c0})
  // Rough gold mirror. The bright snow line and dark ridge in the lens
  // move with the head and lens normal, independent of the painted frame.
  glass.onBeforeCompile = shader => {
    shader.uniforms.mountains={value:panorama}
    shader.fragmentShader='uniform sampler2D mountains;\n'+shader.fragmentShader
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 ray = inverseTransformDirection(reflect(-normalize(vViewPosition), normal), viewMatrix);
      vec2 t=vec2(fract(atan(ray.z,ray.x)*.31831+.025),
                  .54+asin(clamp(ray.y,-1.,1.))*.69);
      vec3 view=textureLod(mountains,t,3.35).rgb;
      float facing=abs(dot(normalize(vViewPosition),normal));
      float sky=smoothstep(.33,.74,t.y);
      vec3 tint=mix(vec3(.28,.024,.011),vec3(1.15,.53,.049),sky);
      tint*=.34+1.93*pow(view.r,.77);
      tint=mix(tint,vec3(.36,.051,.016),smoothstep(.74,1.,t.y));
      tint+=vec3(.11,.09,.14)*pow(1.-facing,3.);
      tint+=vec3(.42,.15,.027)*smoothstep(.28,.69,view.b);
      float mirror = smoothstep(.13,.44,diffuseColor.r);
      outgoingLight = mix(outgoingLight,tint+.051*outgoingLight,.963*mirror);
      #include <opaque_fragment>
    `)
  }
  const palette = new Map()
  let coords = [], colors = [], indices = []
  function vertex(x,y,z,rgb,shade=1) {
    if (!palette.has(rgb)) palette.set(rgb, new THREE.Color(rgb))
    const c = palette.get(rgb)
    colors.push(c.r*shade,c.g*shade,c.b*shade)
    coords.push(x,y,z)
    return coords.length/3-1
  }
  function mesh(parent, material=cloth,skin=null) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(coords,3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors,3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    const m=skin ? new THREE.SkinnedMesh(geometry,material) : new THREE.Mesh(geometry,material)
    parent.add(m)
    if(skin) {
      const joints=[],weights=[]
      for(let i=1;i<coords.length;i+=3) {
        const [a,b,u]=skin.weights(coords[i])
        joints.push(bones.indexOf(a),bones.indexOf(b),0,0)
        weights.push(1-u,u,0,0)
      }
      const JointIndex=compact?THREE.Uint8BufferAttribute:THREE.Uint16BufferAttribute
      geometry.setAttribute('skinIndex',new JointIndex(joints,4))
      geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute(weights,4))
      m.position.copy(skin.origin)
      m.updateMatrixWorld()
      m.bind(skeleton,m.matrixWorld)
      // Avoid CPU skinning to update culling bounds during the tight chase.
      m.boundingSphere=new THREE.Sphere(V(0,.75,0).sub(m.position),1.6)
    }
    coords=[]; colors=[]; indices=[]
    return m
  }
  // Adjacent panels share a continuous 14 cm transition across each bend.
  // Keep cuffs and boots out of the elbow and knee weights.
  function limbSkin(lower,upper,parent,length,distal=false) {
    return {origin:lower.getWorldPosition(V()),weights(y) {
      if(y>.16) {
        if(distal) return [upper,parent,smooth((y-length+.069)/.138)]
        return [upper,parent,.41*smooth((y-length+.089)/.134)]
      }
      if(distal) return [lower,upper,.83*smooth((y+.057)/.115)]
      return [lower,upper,smooth((y+.069)/.138)]
    }}
  }
  const quad = (a,b,c,d) => indices.push(a,b,d,b,c,d)

  // Sweep elliptical rings along Y. Offset the rings and crease the surface
  // before computing normals, so the folds respond to camera and sun motion.
  function loft(rows, n=24, fold=0, warp=null, rings=null) {
    if(compact)n=Math.max(8,Math.round(n*.66))
    let last=null, lastColor=null
    function ring(i, color) {
      const [y,w,d,,z=0,x=0] = rows[i]
      const start = coords.length/3
      if (rings) rings[i]=[]
      for (let j=0; j<n; ++j) {
        const a=2*PI*j/n, u=sin(a), v=cos(a)
        const phase = 5*a+21*y
        const wrinkle = fold*(.48*sin(phase)+.25*cos(8*a-43*y)+.27*sin(3*a+49*y)+.14*cos(11*a-33*y))
        const y1 = y + fold*(.9*sin(2*a+23*y)+.46*sin(4*a-17*y)+.5*cos(7*a+11*y))
        const pt = [x+w*u+u*wrinkle,y1,z+d*v+v*wrinkle]
        if(warp) warp(pt,u,v,y)
        if (rings) rings[i].push(pt)
        vertex(...pt,color,1+wrinkle*23)
      }
      return start
    }
    for(let i=1;i<rows.length;i++) {
      const color=rows[i][3]
      if(color!==lastColor) last=ring(i-1,color)
      const next=ring(i,color)
      // A closed pole has one real triangle per sector. Keep both for
      // warped or wrinkled caps where the nominal pole can spread out.
      const pole=compact&&!warp&&!fold
      const lower=pole&&rows[i-1][1]<1e-10&&rows[i-1][2]<1e-10
      const upper=pole&&rows[i][1]<1e-10&&rows[i][2]<1e-10
      for(let j=0;j<n;j++){
        const k=(j+1)%n
        if(!lower)indices.push(last+j,last+k,next+j)
        if(!upper)indices.push(last+k,next+k,next+j)
      }
      last=next; lastColor=color
    }
  }
  function ellipsoid(x,y,z,rx,ry,rz,color,n=16) {
    const rows=[]
    for(let i=0;i<=8;i++) {
      const a=PI*(i/8-.5)
      rows.push([y+ry*sin(a),rx*cos(a),rz*cos(a),color,z,x])
    }
    loft(rows,n)
  }
  function box(x,y,z,w,h,d,c,rx=0,ry=0,rz=0) {
    const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(rx,ry,rz))
    const p=V()
    for (const f of [[0,2,3,1],[4,5,7,6],[0,4,6,2],[1,3,7,5],[2,6,7,3],[0,1,5,4]]) {
      const base=coords.length/3
      for(const k of f) {
        p.set(k&1?w/2:-w/2,k&2?h/2:-h/2,k&4?d/2:-d/2).applyQuaternion(q)
        vertex(p.x+x,p.y+y,p.z+z,c)
      }
      quad(base,base+1,base+2,base+3)
    }
  }

  // Tubular piping follows the actual cut of each garment panel.
  function piping(points,radius,color) {
    const path=new THREE.CatmullRomCurve3(points.map(p=>V(...p)))
    const tube=new THREE.TubeGeometry(path,points.length*(compact?1:2),radius,compact?4:6,false)
    const xyz=tube.attributes.position, first=coords.length/3
    for (let i=0;i<xyz.count;i++) vertex(xyz.getX(i),xyz.getY(i),xyz.getZ(i),color)
    for(const i of tube.index.array) indices.push(i+first)
    tube.dispose()
  }
  function pressureShape(m, y0, width, depth) {
    if(reduced) return
    // A single blend shape pinches shell folds on compression. It has its
    // own normals, and runs on the GPU without rebuilding geometry per frame.
    const geo=m.geometry, rest=geo.attributes.position
    const squeezed=rest.clone()
    for(let i=0;i<rest.count;i++) {
      const x=rest.getX(i), y=rest.getY(i), z=rest.getZ(i)
      const k=Math.max(0,1-Math.abs(y-y0)/width)
      const fold=depth*k*k*(.5+Math.sin(y*83+x*16-z*11))
      squeezed.setXYZ(i,x+x*fold,y-.014*k,z+z*fold)
    }
    const g=new THREE.BufferGeometry()
    g.setAttribute('position',squeezed)
    g.setIndex(geo.index)
    g.computeVertexNormals()
    geo.morphAttributes.position=[squeezed]
    geo.morphAttributes.normal=[g.attributes.normal]
    m.updateMorphTargets()
  }
  // A cambered, rounded twin-tip board. Stripes run through the curved tips.
  let prev
  for (let i=0;i<=72;i++) {
    const x=(i-36)*.022, f=abs(x)
    // The centre has constant stripe colours and very little camber.
    // A 44 mm span here differs from the full profile by under 0.04 mm.
    if(compact&&f<.44&&i%2)continue
    const nose=max(0,(f-.582)/.21)
    const y=.018+.105*nose*nose+.006*cos(x*5)
    const width=(.125+.032*f*f)*sqrt(max(.00001,1-max(0,(f-.67)/.122)**2))
    const start=coords.length/3
    const stripe=f>.74 ? gold : f>.69 ? ink : f>.635 ? cyan : f>.525 ? ink : f>.49 ? cream : blue
    for(const [z,dy,c] of [[1,0,cyan],[.92,.002,stripe],[.48,.002,stripe],[.38,.002,f>.5?cream:cyan],
      [.28,.002,stripe],[-.94,.002,stripe],[-1,0,cyan],[-1,-.018,ink],[1,-.018,ink]]) {
      vertex(x,y+dy,z*width,c)
    }
    if(i) for(let j=0;j<9;j++) quad(prev+j,start+j,start+(j+1)%9,prev+(j+1)%9)
    prev=start
  }
  // Chevron decals on the running surface flash into view during a flip.
  for(const x of [-.37,-.19,-.01,.17,.35]) {
    for(const side of [-1,1]) {
      const start=coords.length/3
      for(const [dx,z] of [[0,0],[-.092,.115],[-.172,.115],[-.08,0]]) {
        const u=x+dx
        vertex(u,.006*cos(5*u)-.0015,z*side,x<0 ? cyan : cream)
      }
      if(side>0) quad(start,start+1,start+2,start+3)
      else quad(start,start+3,start+2,start+1)
    }
  }
  // Small irregular deposits sit next to the bindings. Use the local
  // deck coordinates so the grains never slide over the glossy topsheet.
  const deck=polymer.clone()
  const deflection=new THREE.Vector2()
  if(compact&&!reduced)deck.defines={...deck.defines,BOOT_START:coords.length/3}
  deck.onBeforeCompile=shader=>{
    // Cantilever outside the bindings. Differentiate the bend for the
    // lighting normal. Boots on the mobile draw stay in the rigid section.
    shader.uniforms.tipRise={value:deflection}
    shader.vertexShader='uniform vec2 tipRise;\n'+shader.vertexShader
      .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
        float span=max(0.,abs(position.x)-.44)/.352;
        float rise=position.x>0.?tipRise.x:tipRise.y;
        objectNormal.x-=objectNormal.y*sign(position.x)*2.*span*rise/.352;`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        transformed.y+=span*span*rise;`)
    if(reduced)return
    shader.vertexShader='varying vec3 deckCoord;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`#include <begin_vertex>
      deckCoord=position;
      #ifdef BOOT_START
        if(gl_VertexID>=BOOT_START)deckCoord.y=0.;
      #endif`)
    shader.fragmentShader='varying vec3 deckCoord;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>',`#include <color_fragment>
      vec2 st=deckCoord.xz;
      vec2 p=fract(floor(st*248.)*vec2(.1031,.1391));
      p+=dot(p,p.yx+33.33);
      float ice=fract((p.x+p.y)*p.y);
      float edge=smoothstep(.093,.13,abs(st.y));
      float boot=1.-smoothstep(.062,.195,abs(abs(st.x)-.285));
      float fade=1.-smoothstep(.46,.67,abs(st.x));
      float mask=step(.011,deckCoord.y)*fade*(.10+.38*boot+.25*edge);
      float rime=mask*smoothstep(.55,1.,ice+mask*.53);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.76,.88,.95),rime);
    `)
  }
  if(!compact)mesh(board, deck).name = "Deck"
  for (const s of [-1,1]) {
    const first=coords.length
    const boot=group(board)
    boot.position.set(.285*s,.02,0)
    boot.rotation.y=-s*.21-.06
    boot.name=s>0?"Lead boot":"Rear boot"
    box(0,.014,0,.15,.024,.286,black)
    box(0,.027,0,.145,.012,.29,cyan)
    loft([[.025,0,0],[.026,.073,.156,black,-.008],[.05,.076,.16,ink,-.01],
      [.074,.074,.153,blue,-.012],[.096,.069,.127,black,.005],[.139,.064,.083,ink,.036],
      [.19,.071,.087,ink,.04],[.194,0,0,ink,.04]],20)
    box(0,.132,.119,.114,.185,.027,black,-.18)
    box(0,.143,.134,.068,.148,.01,blue,-.18)
    box(0,.17,.144,.045,.012,.012,cream,-.18)
    box(0,.065,-.108,.155,.036,.052,black,.48)
    box(0,.088,-.115,.094,.009,.024,grey,.48)
    for(const side of [-1,1]) {
      box(.067*side,.07,.016,.022,.064,.184,ink,.34)
      box(.081*side,.083,.036,.011,.034,.061,orange,.34)
      box(.087*side,.09,.04,.006,.018,.034,grey,.34)
    }
    for (let j=0; j<3; ++j) {
      box(0,.073+j*.024,.148-j*.004,.075,.008,.009,grey,-.18)
      box(0,.097+j*.011,-.091+j*.017,.099,.009,.016,j===2?cyan:grey,.49,0,.08)
    }
    // Bindings never move relative to the board. Bake their rigid vertices
    // into the deck's draw on mobile, retaining the two named attachment nodes.
    if(compact) {
      boot.updateMatrix()
      const point=V()
      for(let i=first;i<coords.length;i+=3)point.fromArray(coords,i).applyMatrix4(boot.matrix).toArray(coords,i)
    } else mesh(boot, polymer)
  }
  if(compact)mesh(board, deck).name = "Deck"
  const triangle=(a,b,c)=>indices.push(a,b,c)
  const surface=suit({vertex,quad,triangle,reduced,compact,orange,cream,red,ink,blue})
  const legs=[]
  for (const s of [-1,1]) {
    // Local +Y runs from the lower joint to the upper joint.
    const trouser=surface('thigh',s)
    const outside=s>0?.25:.75
    const panel=[50,52,54,56,58,60].map(i=>trouser(i,outside,.004))
    piping(panel,.004,ink)
    const [px,py,pz]=trouser(58,outside,.007)
    box(px,py,pz,.011,.031,.014,ink,0,0,.09)
    box(px+.006*s,py+.008,pz,.006,.008,.009,grey)
    const chain=rig[legs.length]
    const thigh=mesh(board,cloth,limbSkin(chain.shin,chain.thigh,hips,.41))
    pressureShape(thigh,.085,.082,.082)
    surface('shin',s)
    // The flexible insert covers the back of the joint at deep flexion.
    ellipsoid(0,.324,-.005,.083,.081,.084,0x23313f,18)
    const shin=mesh(board,cloth,limbSkin(chain.ankle,chain.shin,chain.thigh,.34,true))
    pressureShape(shin,.241,.105,.078)
    legs.push({s,thigh,shin,ankle:V(.285*s,.17,.034),knee:V()})
  }

  ellipsoid(0,-.022,.006,.195,.089,.15,blue,24)
  const panel=surface('shell')
  // Gathered storm hood with a contrasting nylon lining.
  loft([[.382,0,0],[.408,.142,.166,red,.062],[.429,.178,.172,orange,.062],
    [.461,.185,.181,sun,.058],[.472,.174,.157,orange,.045],
    [.489,.165,.173,sun,.038],[.51,.157,.154,sun,.032],[.526,.153,.149,orange,.033],
    [.535,.149,.138,orange,.027],[.515,.132,.127,red,.02],[.47,0,0,black]],28,.009,
    (p,u,v)=>{ p[1]-=.046*max(0,v) })
  const zipper=Array.from({length:27},(_,i)=>panel(2*i+2,.5,.004))
  piping(zipper,.007,ink)
  piping(zipper.map(([x,y,z])=>[x,y,z-.005]),.0024,grey)
  const [px,py,pz]=zipper[zipper.length-2]
  box(px,py,pz-.01,.018,.025,.01,grey)
  piping([[px,py,pz-.016],[px+.006,py-.022,pz-.032],[px+.009,py-.042,pz-.042]],.004,ink)
  for(const side of [-1,1]) {
    const pocket=[6,8,10,12,14,16,18,20].map((r,i)=>panel(r,.5+side*(.133-i*.005),.004))
    piping(pocket,.005,0x831c0c)
    const [x,y,z]=pocket[6]
    box(x,y,z-.006,.011,.033,.01,ink,0,-side*.75,-side*.32)
    const collar=panel(48,.5+side*.105)
    piping([collar,[collar[0],collar[1]-.025,collar[2]-.028],
      [collar[0]+.012*side,collar[1]-.065,collar[2]-.053]],.0035,ink)
    const seam=[4,8,12,16,20,24,28,32].map(r=>panel(r,.227*side,.002))
    piping(seam,.0024,0xc53b10)
    piping([panel(24,side*.046,.004),panel(28,0,.004)],.006,cream)
    piping([panel(23,side*.021,.004),panel(25,0,.004)],.004,cream)
  }
  piping([panel(42,.552,.006),panel(45,.569,.006),panel(42,.586,.006)],.004,cream)
  const jacket=mesh(board,cloth,{origin:V(),weights(y){
    if(y<.157) return [hips,lumbar,smooth((y+.015)/.172)]
    if(y<.414) return [lumbar,chest,smooth((y-.157)/.201)]
    return [chest,neck,.13*smooth((y-.414)/.11)]
  }})
  pressureShape(jacket,.09,.178,.054)
  const arms=[]
  for(const s of [-1,1]) {
    const sleeve=surface('upper',s)
    const [x,y,z]=sleeve(46,s>0?.25:.75,.002)
    if(s<0) {
      box(x,y,z,.012,.045,.059,ink)
      box(x-.007,y,z,.004,.011,.033,cream)
      box(x-.01,y,z-.006,.004,.011,.009,orange)
    }
    const chain=rig[arms.length]
    const upper=mesh(board,cloth,limbSkin(chain.forearm,chain.arm,chest,.292))
    pressureShape(upper,.065,.08,.074)
    surface('lower',s)
    glove(s,vertex,triangle,compact)
    const lower=mesh(board,cloth,limbSkin(chain.hand,chain.forearm,chain.arm,.245,true))
    pressureShape(lower,.19,.076,.083)
    arms.push({s,upper,lower})
  }

  // Fleece balaclava, shell, vents, strap, goggles with a sunset reflection.
  ellipsoid(0,-.047,-.014,.108,.125,.122,ink,22)
  ellipsoid(0,-.096,-.069,.085,.065,.09,black)
  ellipsoid(0,-.137,0,.094,.092,.088,black)
  mesh(head)
  loft([[-.087,0,0],[-.084,.104,.127,ink],[-.063,.127,.148,ink],[-.04,.134,.152,black],
    [.015,.138,.16,ink],[.048,.138,.16,ink],[.079,.129,.148,ink],
    [.106,.112,.131,ink],[.125,.093,.106,ink],[.141,.067,.078,ink],
    [.151,.037,.044,ink],[.154,0,0,ink]],36,0,(p,u,v,y)=>{
      p[1]+=max(-v,0)*max(0,.06-y)*.76
      p[2]-=.02*max(0,-v)
    })
  for(const s of [-1,1]) {
    ellipsoid(.115*s,-.058,.002,.025,.063,.054,black)
    ellipsoid(.135*s,-.058,.002,.008,.045,.035,blue)
    for (let j=0;j<2;j++) {
      box(.056*s,.141-.009*j,-.032+j*.09,.016,.009,.054,black,-.26+.59*j,0,-s*.44)
    }
    box(.084*s,.081,.111,.034,.01,.006,grey,-.46,.69*s)
    box(.14*s,-.012,-.04,.01,.054,.047,black,0,-.31*s)
    box(.146*s,-.012,-.04,.006,.015,.024,cream,0,-.31*s)
    box(.145*s,-.012,-.011,.006,.017,.012,orange,0,-.09*s)
  }
  loft([[-.03,.138,.159],[-.025,.141,.161,black],[.006,.141,.16,cream],
    [.01,.14,.161,black]],34)
  box(0,-.011,.164,.044,.05,.01,blue,-.08)
  box(0,-.011,.171,.021,.008,.006,cream)
  ellipsoid(0,-.014,-.119,.112,.058,.058,black)
  // Curved front intake, ridges and small shield vents on both sides.
  for(const s of [-1,1]) {
    piping([[s*.119,.058,-.080],[s*.109,.068,-.106],[s*.091,.076,-.128],
      [s*.064,.081,-.153],[s*.029,.081,-.163]],.004,0x354454)
    for(let i=0;!reduced&&i<3;i++) {
      const h=.069+.011*i
      piping([[s*(.13-.005*i),h,.015],[s*(.128-.005*i),h-.004,.047],
        [s*(.123-.004*i),h-.012,.074]],.0043,i===2?0x4c596a:0x02060a)
    }
    piping([[s*.033,.151,-.009],[s*.041,.142,-.05],[s*.057,.114,-.10]],.003,0x3c4758)
  }
  loft([[.026,.138,.160],[.035,.140,.163,0x2b3949],[.041,.14,.163,black]],34,0,
    (p,u,v)=>{p[1]+=.014*max(-v,0);p[2]-=.02*max(0,-v)})
  const helmet=polymer.clone()
  if(compact)helmet.shininess=12
  else helmet.roughness=.55
  mesh(head,helmet)
  prev=null
  const lensSteps=reduced?18:36
  for(let i=0;i<=lensSteps;i++) {
    const a=(i/lensSteps-.5)*2.82, w=sin(a), edge=abs(w)**8
    const x=.145*w, z=-.063-.141*cos(a), start=coords.length/3
    const bridge=.018*Math.exp(-120*w*w)
    vertex(x*.83,-.047+bridge,z+.054,black)
    for (const [y,c] of [[-.064,0x942207],[-.053,0xff7409],[-.031,0xffda23],
      [-.015,0xfff1a4],[-.012,0xfe9702],[.008,0xff9d00],[.03,0xe43700],[.039,0x93220b]]) {
      vertex(x,y*(1-.36*edge)-.01+bridge,z+.018*(y*18)**2,c)
    }
    vertex(x*.84,.019,z+.054,black)
    if(i) for(let j=0;j<9;j++) quad(prev+j,prev+j+1,start+j+1,start+j)
    if (i===0 || i===lensSteps) {
      for(let j=0;j<9;j++) {
        const a=start+j, b=a+1
        const a2=vertex(x*.80,coords[a*3+1],z+.06,ink)
        const b2=vertex(x*.80,coords[b*3+1],z+.06,ink)
        if(i===0) quad(a2,b2,b,a)
        else quad(a,b,b2,a2)
      }
    }
    prev=start
  }
  mesh(head,glass)
  if(compact) {
    for(const mat of [cloth,helmet,glass,deck])compactLights(mat)
    // Shell, binding and helmet vertices never move relative to their
    // owning node. Only the parent matrices need recomposition each frame.
    root.traverse(node=>{
      if(node.isMesh) {
        node.updateMatrix()
        node.matrixAutoUpdate=false
      }
    })
  }
  // Equipment is sized to an adult head inside a lined shell.
  head.scale.setScalar(.89)

  const vUp=V(0,1,0), axis=V(), low=V(), high=V(), joint=V(), delta=V()
  const offset=V(), chestOrigin=V()
  const rotation=()=>new THREE.Quaternion()
  const pelvis=rotation(), mid=rotation(), thorax=rotation(), gaze=rotation()
  const proximalQ=rotation(), distalQ=rotation(), twistQ=rotation()
  const angles=new THREE.Euler()
  // Two-bone solve in board coordinates. Convert absolute segment
  // orientations to hierarchical rotations without scaling the limbs.
  function solve(a,b,bend,la,lb,proximal,distal,parentQ) {
    axis.subVectors(b,a)
    const d=max(.0001,axis.length())
    axis.multiplyScalar(1/d)
    const along=(d*d+la*la-lb*lb)/(2*d)
    const h=sqrt(max(0,la*la-along*along))
    bend.addScaledVector(axis,-bend.dot(axis)).normalize()
    joint.copy(a).addScaledVector(axis,along).addScaledVector(bend,h)
    proximalQ.setFromUnitVectors(vUp,delta.subVectors(b,joint).normalize())
    distalQ.setFromUnitVectors(vUp,delta.subVectors(joint,a).normalize())
    proximal.quaternion.copy(parentQ).invert().multiply(proximalQ)
    distal.quaternion.copy(proximalQ).invert().multiply(distalQ)
  }
  function addRotation(q,xyz,w) {
    if(!xyz||!w) return
    twistQ.setFromEuler(angles.set(w*xyz[0],w*xyz[1],w*xyz[2],'XYZ'))
    q.multiply(twistQ)
  }

  // The athlete faces the toe edge (-Z in board space). +X is the nose.
  // The hip and shoulder girdles turn independently to anticipate a carve.
  // The camera looks across the toe edge at takeoff. Anatomical right
  // leads (+X) and reaches the front binding, while left (−X) balances.
  const garments=createCloth(THREE,reduced,{root,hips,chest,lumbar,jacket,rig,arms,legs},usePalette&&mobile&&!reduced)
  if(mobile&&!reduced) {
    // Install aliases only after createCloth has packed the vertices and
    // converted the authored shape and its normals to relative deltas.
    for(const mesh of board.children)if(mesh.isSkinnedMesh) {
      const g=mesh.geometry
      g.setAttribute('pressurePosition',g.morphAttributes.position[0])
      g.setAttribute('pressureNormal',g.morphAttributes.normal[0])
    }
  }
  function pose(frame={}) {
    const {time=0, speed=12, lean=0, heading=0, air=0, flight=0, flip=0, tuck=0,
           prepare=0, pop=0, landing=0, stumble=0, recovery=0, mocap=null}=frame
    const cap=frame.snowboard
    // A short flexural mode rides on top of the slower knee compression.
    // Sample at simulation time so uneven frames or a replay seek don't
    // inject energy or leave residual bend in the next run.
    const dt=frame.sinceLand
    if(dt>=0&&dt<.565){
      const shock=Math.exp(-9*dt)*sin(36*dt)*clamp((.565-dt)/.13)
      deflection.set(.014*landing+.019*shock,.018*landing+.027*shock)
    }else deflection.set(0,0)
    const snow=(cap?.weight||0)*(1-tuck)*(1-.8*stumble)
    const weight=mocap?clamp(mocap.weight??1):0
    const film=mocap?.video?weight:0
    const grip=film*(mocap?.grip||0)
    const glide=1-air, carve=lean*glide
    const chatter=sin(17*time+.37*sin(6*time))*glide*speed/14
    const unsteady=stumble*sin(14*time)
    const drive=sin(3.67*time+.27*sin(4.4*time))
    const load=clamp(.81*prepare + landing + .46*stumble)
    const edge=(.36*carve+.07*unsteady+.01*chatter)*(1-.64*load)
    const slip=glide*(.05+.043*carve+.020*drive+.23*unsteady)
    const yaw=PI/2-heading-slip-.065*air
    const advance=sin(PI*flip)
    const pitchLead=.105*pop*smooth(air/.15)+.12*air*(1-2*flight)-.05*advance
    const spot=smooth((flip-.38)/.22)*(1-smooth((flip-.8)/.2))
    const open=(1-tuck)*smooth(flip/.15)*(1-smooth((flip-.19)/.19))
    // Positive pitch lifts the nose. The lateral spin axis follows the
    // velocity, independently of small board slippage and edge angles.
    const angle=2*PI*flip
    // On an under-rotation the leading contact patch hits first. Raise the
    // pivot by the remaining nose drop while the tail comes back to snow.
    const catchWindow=smooth((.21-air)/.21)*smooth((flip-.63)/.19)
    const noseDrop=.70*abs(sin(angle+pitchLead))-.807*(1-cos(angle))
    const failed=frame.tricks?.at(-1)?.fail
    // Preload a missed landing over the final 230 ms. Solving only the
    // instantaneous tip penetration caused a sharp upward kick on contact.
    const missAngle=.85*2*PI
    const support=failed&&air>0?smooth((.39-air)/.39)*
      (.70*abs(sin(missAngle))-.807*(1-cos(missAngle))):0
    spin.position.y=.819+max(support,catchWindow*max(0,noseDrop))
    spin.quaternion.setFromAxisAngle(axis.set(cos(heading),0,sin(heading)),angle)
    board.position.y=-.819+.13*abs(edge)+.222*tuck+.048*grip+.028*air
    // Camera and twist are partly ambiguous in one view. Keep the full
    // measured turn, attenuating out-of-plane rotation for the game line.
    const bank=film?.60*film*mocap.edge:0
    const turn=film?.43*film*mocap.yaw:0
    board.rotation.set(edge+bank,yaw+turn,pitchLead,'YXZ')

    const squat=.164*load+.1*abs(carve)*(1-.5*load)+.301*tuck+.056*grip+.026*air
    const ankleDrive=.081*pop+.027*recovery
    const rise=.009*drive+.004*chatter
    const hipY=.773+rise-squat+ankleDrive
    const seat=.096+.069*load+.036*tuck+.02*grip+.116*carve-.051*pop
    const shift=.013+.022*drive-.058*prepare-.052*pop-.037*open+.047*landing
    hips.position.set(shift,hipY,seat)
    if(snow) {
      hips.position.x+=snow*cap.lateral
      hips.position.y+=snow*cap.rise
      hips.position.z+=snow*cap.seat
    }
    if(film) {
      const [x,y,z]=mocap.hip
      // Bring the rider over this board's centre line. The thicker boots
      // and the padded jacket require extra knee and glove clearance.
      offset.set((.84-.29*grip)*x,y-.04*grip,.62*z)
      hips.position.lerp(offset,film)
    }
    const hinge=.348-.16*carve+.232*load+.391*tuck+.178*grip-.091*pop-.14*open+.024*drive
    const twist=-.56-.072*drive-.257*lean+.294*tuck+.075*load
    const chestRoll=.085-.114*carve+.24*open-.219*load-.17*tuck+.097*unsteady
    thorax.setFromEuler(angles.set(-hinge*1.13,twist,chestRoll,'YZX'))
    if(snow) thorax.setFromEuler(angles.set(-hinge*1.13-snow*cap.hinge,
      twist+snow*cap.twist,chestRoll+snow*cap.bank,'YZX'))
    if(snow&&cap.catchWeight) {
      const [x,y,z]=cap.catchAngles
      twistQ.setFromEuler(angles.set(x,y-.115,z,'YZX'))
      thorax.slerp(twistQ,snow*cap.catchWeight)
    }
    if(film) {
      const [tilt,twist,roll]=mocap.chest
      twistQ.setFromEuler(angles.set(tilt+.15*grip,twist-.115,roll-.066*grip,'YZX'))
      thorax.slerp(twistQ,film)
    }else addRotation(thorax,mocap?.chest,weight)
    const settle=snow&&cap.settle?snow*(1-film):0
    const socketYaw=(film?film*(mocap.pelvis[0]+.122):0)+(settle?.72*settle*cap.settle[0]:0)
    const socketTilt=(film?film*mocap.pelvis[1]:0)+(settle?.78*settle*cap.settle[1]:0)
    pelvis.setFromEuler(angles.set(-.056-.153*squat,-.122-.063*lean+socketYaw,.08*unsteady+socketTilt,'YZX'))
    // Uphill reaches in the original capture used a narrower stance.
    // Keep both bindings reachable at full extension on the wider board.
    for(let i=0;i<2;i++) {
      const foot=legs[i].ankle
      high.copy(rig[i].thigh.position).applyQuaternion(pelvis).add(hips.position)
      const reach=sqrt(max(0,.748**2-(foot.x-high.x)**2-(foot.z-high.z)**2))
      hips.position.y-=max(0,high.y-foot.y-reach)
    }
    mid.copy(pelvis).slerp(thorax,.595)
    hips.quaternion.copy(pelvis)
    lumbar.quaternion.copy(pelvis).invert().multiply(mid)
    chest.quaternion.copy(mid).invert().multiply(thorax)
    chestOrigin.copy(lumbar.position).applyQuaternion(pelvis).add(hips.position)
    chestOrigin.add(offset.copy(chest.position).applyQuaternion(mid))

    if(grip){
      // Bring the shoulder within reach of the toe edge. Compress only
      // the excess height instead of stretching the hand or leg bones.
      high.copy(rig[0].arm.position).applyQuaternion(thorax).add(chestOrigin)
      const reach=sqrt(max(0,.506**2-(high.x+.045)**2-(high.z+.143)**2))
      const press=grip*max(0,high.y-.155-reach)
      hips.position.y-=press
      chestOrigin.y-=press
    }

    // A chin lift initiates rotation; the eyes pick up the landing ahead
    // of the board, then settle as the hips take the impact.
    gaze.setFromEuler(angles.set(-.094+.20*pop+.31*open-.372*spot-.14*load-.128*tuck-.21*grip+.022*drive+(settle?.69*settle*cap.settle[2]:0),
      -PI/2-.14*lean+.07*drive+.19*tuck+.08*stumble-(snow?snow*cap.look:0),
      -.092*carve+.037*drive-.114*unsteady+(settle?.7*settle*cap.settle[3]:0),'YZX'))
    if(film) {
      // Match the estimated head-to-pelvis line. The line of sight is a
      // separate anticipation cue, invisible on the back of the helmet.
      const dx=mocap.head[0]-mocap.hip[0],dz=mocap.head[2]-mocap.hip[2]
      twistQ.setFromEuler(angles.set(-.05+.45*dz-.32*spot+.27*open+.55*mocap.neck[1],
        -1.39+.48*grip-.18*spot,-.55*dx+.62*mocap.neck[0],'YZX'))
      gaze.slerp(twistQ,film)
    }else addRotation(gaze,mocap?.head,weight)
    mid.copy(thorax).slerp(gaze,.48)
    neck.quaternion.copy(thorax).invert().multiply(mid)
    head.quaternion.copy(mid).invert().multiply(gaze)

    if(!reduced) jacket.morphTargetInfluences[0]=clamp(load+.83*tuck+.11*drive+.09*chatter)
    for(let i=0;i<2;i++) {
      const {s,thigh,shin,ankle,knee}=legs[i], chain=rig[i]
      high.copy(chain.thigh.position).applyQuaternion(pelvis).add(hips.position)
      offset.set((.37-.56*tuck)*s+.106*carve+.088+(snow?snow*cap.arms[i].bend:0),0,-1)
      if(film) {
        const angle=mocap.poles[i]
        offset.x+=(sin(angle)-offset.x)*film
        offset.z+=(1-cos(angle))*film
      }
      solve(ankle,high,offset,.34,.41,chain.thigh,chain.shin,pelvis)
      chain.ankle.quaternion.copy(distalQ).invert()
      knee.copy(joint)
      if(!reduced) shin.morphTargetInfluences[0]=thigh.morphTargetInfluences[0]=clamp(.16+.72*load+.82*tuck+s*carve*.17)
    }

    // Reach targets are expressed about the shoulder. The downhill arm
    // follows the lip. In the air, use the board-relative video targets.
    for(let i=0;i<2;i++) {
      const {s,upper,lower}=arms[i], chain=rig[i]
      high.copy(chain.arm.position).applyQuaternion(thorax).add(chestOrigin)
      const wind=.108*prepare-.065*pop+.036*drive
      const fly=.104*air+.134*open
      const reach=.338+.021*s+.095*fly-.093*load-.168*tuck+.051*glide*abs(carve)
      low.set(high.x+s*reach-.032*drive-wind,
              high.y-.319+.037*s+.072*sin(3.47*time+s)+fly+.099*stumble-.026*load-.202*tuck-.106*lean*s,
              high.z-.121+.031*s+.065*sin(2.61*time+s)-.091*load-.207*tuck-.154*carve+.083*carve*s)
      if(snow) {
        const {wrist}=cap.arms[i]
        offset.fromArray(wrist).multiplyScalar(.94)
        // Avoid dragging a glove through the jacket during the source spin.
        offset.x=s*max(.062,offset.x*s)
        low.lerp(offset.add(high),snow*.67)
      }
      const wrist=s<0?mocap?.leftWrist:mocap?.rightWrist
      if(film){
        offset.fromArray(wrist)
        // Widen the free arm in the compressed pose to stay outside the
        // padded knee. Preserve the observed sweep into and out of the grab.
        if(frame.layout) {
          offset.x+=s*(s>0?.033:.11)*tuck
          if(s<0){offset.y+=.091*tuck;offset.z-=.082*tuck}
          else offset.x+=max(0,.477-offset.x)*smooth((.57-offset.y)/.22)
        }else if(s>0) {
          offset.x=max(offset.x+.095*tuck,high.x+.226)
          offset.y+=.066*tuck
          offset.z-=.064*tuck
        }else{
          // The Wildcat reaches between the bindings with the trailing
          // hand. Keep the cuff in the channel as it passes the knees.
          offset.lerp(delta.set(-.045,.155,-.143),grip)
          const channel=smooth((.73-offset.y)/.326)*smooth(tuck/.275)
          offset.x+=(-.036-offset.x)*channel
          offset.z-=.126*channel*(1-grip)
        }
        low.lerp(offset,film)
        // Late grabs begin from a wider mid-air balance pose. Route the
        // reaching hand around the shin before it closes on the edge.
        if(s<0&&!frame.layout&&frame.tricks?.length===1){
          const approach=smooth(flight/.46)*smooth(tuck/.35)*(1-grip)
          low.z-=.103*approach
          low.x+=.076*approach
        }
        // As the linked grab opens, the forearm must clear the outside
        // of the rising rear knee before the glove sweeps back. Match
        // the grip at full hold and blend out before the catch.
        if(s<0&&frame.tricks?.[1]?.link){
          const release=smooth((flight-.66)/.11)*smooth(tuck/.24)*(1-grip)
          low.z-=.115*release
          low.x+=.058*release
        }
      }else if(wrist&&weight)low.addScaledVector(offset.fromArray(wrist),weight)
      // Gradually asymptote to full reach. A hard stop produces a visible
      // change of elbow velocity when the swing starts to reverse.
      delta.subVectors(low,high)
      const distance=delta.length()
      if(distance>.45) delta.multiplyScalar((.45+.07*Math.tanh((distance-.45)/.07))/distance)
      else if(distance<.19) delta.setLength(.19)
      low.copy(high).add(delta)
      // The measured elbow selects the bend plane. Keep a small lateral
      // bias near extension where a straight limb has no unique pole.
      offset.set(.75*s,-.4*glide+.074,.96)
      if(film) {
        const elbow=s<0?mocap.leftElbow:mocap.rightElbow
        delta.fromArray(elbow).addScaledVector(low,-.5).addScaledVector(high,-.5)
        offset.addScaledVector(delta,film*3.05)
        offset.z-=.31*grip
      }
      if(snow){
        const {elbow,wrist}=cap.arms[i]
        delta.fromArray(elbow).addScaledVector(axis.fromArray(wrist),-.5)
        offset.addScaledVector(delta,snow*2.45)
      }
      solve(low,high,offset,.245,.292,chain.arm,chain.forearm,thorax)
      chain.hand.rotation.set(-.092-.178*tuck,.135*s+.082*drive,.081*s*carve)
      if(s<0&&grip) {
        // Absolute wrist frame in board space, independent of elbow swivel.
        twistQ.setFromEuler(angles.set(-.08,.06,-.08))
        distalQ.invert().multiply(twistQ)
        chain.hand.quaternion.slerp(distalQ,grip)
      }
      if(!reduced) upper.morphTargetInfluences[0]=lower.morphTargetInfluences[0]=clamp((.52-low.distanceTo(high))/.28)
    }
    garments.step(frame)
    if(!reduced)for(let i=0;i<centres.length;i++)
      centres[i].setFromMatrixPosition(shades[i].matrixWorld)
  }
  pose()
  return {root,pose}
}
