// All distances are in metres. One vertex-coloured mesh per articulated part.
export function createRider(THREE, reduced=false) {
  const { sin, cos, PI, abs, max, sqrt } = Math
  const V = (x=0, y=0, z=0) => new THREE.Vector3(x,y,z)
  const orange = 0xff450b, sun = 0xff5911, red = 0xc12a0b
  const ink = 0x101724, black = 0x070d19, blue = 0x23324c
  const cream = 0xfff5da, grey = 0x708298, gold = 0xffad1a, cyan = 0x09d2dc
  const group = parent => {
    const g = new THREE.Group()
    if (parent) parent.add(g)
    return g
  }
  const root = group(), spin = group(root), board = group(spin)
  const shell = group(board), head = group(board)
  const cloth = new THREE.MeshStandardMaterial({vertexColors:true, roughness:0.82})
  const polymer = new THREE.MeshStandardMaterial({vertexColors:true, roughness:0.34, metalness:0.18})
  const glass = new THREE.MeshPhongMaterial({vertexColors:true, shininess:65, specular:0xfff3c0})
  const palette = new Map()
  let coords = [], colors = [], indices = []
  function vertex(x,y,z,rgb,shade=1) {
    if (!palette.has(rgb)) palette.set(rgb, new THREE.Color(rgb))
    const c = palette.get(rgb)
    colors.push(c.r*shade,c.g*shade,c.b*shade)
    coords.push(x,y,z)
    return coords.length/3-1
  }
  function mesh(parent, material=cloth) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(coords,3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors,3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    const m = new THREE.Mesh(geometry, material)
    parent.add(m)
    coords=[]; colors=[]; indices=[]
    return m
  }
  const quad = (a,b,c,d) => indices.push(a,b,d,b,c,d)

  // Sweep elliptical rings along Y. Offset the rings and crease the surface
  // before computing normals, so the folds respond to camera and sun motion.
  function loft(rows, n=24, fold=0, warp=null) {
    if(reduced)n=Math.max(8,Math.round(n*.66))
    let last=null, lastColor=null
    function ring(i, color) {
      const [y,w,d,,z=0,x=0] = rows[i]
      const start = coords.length/3
      for (let j=0; j<n; ++j) {
        const a=2*PI*j/n, u=sin(a), v=cos(a)
        const phase = 5*a+21*y
        const wrinkle = fold*(.48*sin(phase)+.25*cos(8*a-43*y)+.27*sin(3*a+49*y)+.14*cos(11*a-33*y))
        const y1 = y + fold*(.9*sin(2*a+23*y)+.46*sin(4*a-17*y)+.5*cos(7*a+11*y))
        const pt = [x+w*u+u*wrinkle,y1,z+d*v+v*wrinkle]
        if(warp) warp(pt,u,v,y)
        vertex(...pt,color,1+wrinkle*19)
      }
      return start
    }
    for(let i=1;i<rows.length;i++) {
      const color=rows[i][3]
      if(color!==lastColor) last=ring(i-1,color)
      const next=ring(i,color)
      for(let j=0;j<n;j++){
        const k=(j+1)%n
        quad(last+j,last+k,next+k,next+j)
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

  // A cambered, rounded twin-tip board. Stripes run through the curved tips.
  let prev
  for (let i=0;i<=72;i++) {
    const x=(i-36)*.022, f=abs(x)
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
  mesh(board, polymer)
  const legs=[]
  for (const s of [-1,1]) {
    const boot=group(board)
    boot.position.set(.285*s,.02,0)
    boot.rotation.y=-s*.21-.06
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
    mesh(boot, polymer)

    // Local +Y runs from the lower joint to the upper joint.
    loft([[-.064,0,0],[-.05,.061,.055,ink],[-.022,.089,.091,blue],[.018,.099,.099,blue],
      [.045,.096,.096,blue],[.061,.089,.091,blue],[.073,.095,.101,blue],
      [.092,.096,.103,blue],[.113,.088,.098,blue],[.125,.09,.103,blue],
      [.164,.101,.113,blue],[.205,.098,.109,blue],[.25,.111,.118,blue],
      [.289,.104,.117,blue],[.31,.109,.124,blue],[.34,.109,.115,blue],
      [.4,.097,.11,blue],[.423,.07,.09,blue],[.432,0,0,ink]],24,.009)
    box(.098*s,.217,.006,.019,.136,.145,0x1a273f)
    box(.109*s,.269,.006,.018,.046,.147,0x334561)
    box(.12*s,.281,.034,.004,.014,.052,ink)
    const thigh=mesh(board)
    loft([[-.023,0,0],[-.017,.088,.086,ink],[.004,.097,.096,ink],[.023,.096,.097,blue],
      [.046,.086,.095,blue],[.061,.098,.106,blue],[.082,.094,.102,blue],
      [.095,.085,.091,blue],[.111,.097,.099,blue],[.124,.086,.091,blue],
      [.149,.087,.092,blue],[.188,.079,.083,blue],[.208,.085,.088,blue],
      [.226,.082,.089,blue],[.249,.093,.091,blue],[.26,.084,.088,blue],
      [.28,.092,.09,blue],[.305,.097,.097,blue],[.333,.091,.091,blue],
      [.361,.069,.069,blue],[.38,0,0,blue]],24,.01)
    legs.push({s,thigh,shin:mesh(board),ankle:V(.285*s,.17,.034)})
  }

  ellipsoid(0,-.024,.006,.195,.091,.15,blue,24)
  // Shell, elastic hem, diagonal bands and folded hood.
  loft([[-.095,0,0],[-.094,.206,.154,ink,.016],[-.074,.221,.16,ink,.016],
    [-.073,.233,.169,red,.018],[-.044,.239,.173,orange,.017],[-.005,.239,.168,orange],
    [.016,.219,.154,orange],[.029,.232,.171,orange],[.05,.221,.155,orange],
    [.067,.214,.149,orange],[.081,.224,.165,orange],[.097,.219,.163,orange],
    [.117,.21,.153,orange],[.14,.224,.156,orange],[.169,.218,.16,orange],
    [.192,.209,.157,orange],[.207,.215,.166,orange],[.227,.219,.168,orange],
    [.258,.226,.17,orange],[.27,.228,.175,orange],[.288,.232,.177,ink],
    [.347,.24,.178,cream],[.36,.243,.177,ink],[.379,.246,.171,orange],
    [.404,.245,.167,orange],[.438,.232,.146,sun],[.466,.192,.127,sun],
    [.485,.15,.119,sun],[.491,0,0,red]],36,.008,(p,u,v,y)=>{
      p[1]+= (abs(u)*.12-.068)*max(0,1-abs(y-.307)*6)
      p[2]+=.033*v*max(0,1-abs(y-.37)*8)
      const hem=max(0,1-abs(y+.045)*10)
      p[2]+=.026*v*hem; p[0]+=.016*u*hem; p[1]+=.05*abs(u)*hem
    })
  loft([[.382,0,0],[.408,.142,.166,red,.062],[.429,.178,.172,orange,.062],
    [.461,.185,.181,sun,.058],[.472,.174,.157,orange,.045],
    [.489,.165,.173,sun,.038],[.51,.157,.154,sun,.032],[.526,.153,.149,orange,.033],
    [.535,.149,.138,orange,.027],[.515,.132,.127,red,.02],[.47,0,0,black]],28,.009,
    (p,u,v)=>{ p[1]-=.046*max(0,v) })
  box(0,.113,-.159,.014,.394,.026,ink)
  box(0,.372,-.197,.014,.175,.026,ink)
  for (const s of [-1,1]) {
    box(s*.025,.175,.17,.059,.011,.015,cream,0,0,-s*.84)
    box(s*.014,.167,.17,.029,.007,.012,cream,0,0,-s*.84)
  }
  mesh(shell)
  const arms=[]
  for(const s of [-1,1]) {
    loft([[-.062,0,0],[-.047,.062,.06,red],[-.02,.079,.078,orange],[.011,.085,.083,orange],
      [.034,.08,.085,orange],[.049,.072,.073,orange],[.064,.086,.092,orange],
      [.079,.078,.079,orange],[.105,.088,.094,orange],[.127,.09,.092,orange],
      [.14,.091,.094,ink],[.194,.094,.096,cream],[.206,.097,.098,ink],
      [.24,.099,.102,orange],[.275,.099,.105,orange],[.31,.093,.097,sun],
      [.345,.069,.072,sun],[.364,0,0,sun]],22,.006)
    const upper=mesh(board)
    loft([[-.02,0,0],[-.018,.058,.061,ink],[.011,.061,.066,ink],
      [.013,.072,.077,red],[.028,.077,.076,orange],[.064,.076,.079,orange],
      [.086,.078,.076,orange],[.109,.071,.072,orange],[.141,.08,.083,orange],
      [.164,.077,.081,orange],[.179,.083,.082,orange],[.201,.079,.079,orange],
      [.221,.084,.084,orange],[.244,.081,.083,orange],[.273,.071,.072,orange],
      [.296,.054,.057,orange],[.31,0,0,orange]],22,.006)
    ellipsoid(0,-.054,0,.042,.086,.059,ink)
    ellipsoid(s*.017,-.059,-.043,.025,.055,.03,black)
    for(let j=0;j<4;j++) ellipsoid(0,-.112,-.031+j*.022,.034,.038,.015,black,10)
    box(.034*s,-.057,0,.014,.054,.065,blue)
    box(.042*s,-.056,0,.008,.01,.031,grey)
    arms.push({s,upper,lower:mesh(board)})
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
  }
  loft([[-.03,.138,.159],[-.025,.141,.161,black],[.006,.141,.16,cream],
    [.01,.14,.161,black]],34)
  box(0,-.011,.164,.044,.05,.01,blue,-.08)
  box(0,-.011,.171,.021,.008,.006,cream)
  ellipsoid(0,-.014,-.119,.112,.058,.058,black)
  mesh(head,polymer)
  prev=null
  for(let i=0;i<=36;i++) {
    const a=(i/36-.5)*2.82, w=sin(a), edge=abs(w)**8
    const x=.145*w, z=-.063-.141*cos(a), start=coords.length/3
    const jag=.008*sin(i*.74)+.004*sin(i*1.8)
    const bridge=.018*Math.exp(-120*w*w)
    vertex(x*.83,-.047+bridge,z+.054,black)
    for (const [y,c] of [[-.064,0x942207],[-.053,0xff7409],[-.031,0xffda23],
      [-.015+jag,0xfff1a4],[-.012+jag,0xfe9702],[.008,0xff9d00],[.03,0xe43700],[.039,0x93220b]]) {
      vertex(x,y*(1-.36*edge)-.01+bridge,z+.014*(y*19)**2,c)
    }
    vertex(x*.84,.019,z+.054,black)
    if(i) for(let j=0;j<9;j++) quad(prev+j,prev+j+1,start+j+1,start+j)
    if (i===0 || i===36) {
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

  const vUp=V(0,1,0), axis=V(), low=V(), high=V(), joint=V(), delta=V()
  const right=V(), forward=V(), offset=V()
  // Two-bone solve with a pole vector. Neither ankle moves in board space.
  function solve(a,b,bend,la,lb,m1,m2) {
    axis.subVectors(b,a)
    const d=max(.0001,axis.length())
    axis.multiplyScalar(1/d)
    const along=(d*d+la*la-lb*lb)/(2*d)
    const h=sqrt(max(0,la*la-along*along))
    bend.addScaledVector(axis,-bend.dot(axis)).normalize()
    joint.copy(a).addScaledVector(axis,along).addScaledVector(bend,h)
    setLimb(m1,a,joint,la)
    setLimb(m2,joint,b,lb)
  }
  function setLimb(m,a,b,len) {
    m.position.copy(a)
    delta.subVectors(b,a)
    m.scale.y=delta.length()/len
    m.quaternion.setFromUnitVectors(vUp,delta.normalize())
  }

  // Board space: X points along the deck to the nose, -Z is the toe edge.
  // Lean and weight transfer are relative to the direction of travel.
  function pose({lean=0, air=0, flip=0, time=0, landing=0, stumble=0, speed=12}={}) {
    const tuck=air*(.39+.61*sin(PI*flip))
    const carve=lean*(1-.75*tuck)
    const wobble=stumble*sin(24*time)
    const bounce=sin(5.4*time)*.013+sin(12*time)*.006*speed/12
    const yaw=.86-.42*carve+.045*sin(2.5*time)+.26*wobble-.16*tuck
    const edge=.155*carve+.04*wobble
    spin.position.y=.79
    // A compact tuck increases angular velocity around the mass centre.
    const phase=2*PI*flip
    spin.quaternion.setFromAxisAngle(axis.set(.89,0,.456).normalize(),phase-.33*sin(phase))
    board.position.y=-.79+.12*abs(edge)+.16*tuck
    board.rotation.set(.11*air,yaw,-.16*air,'YXZ')
    board.rotation.x+=edge
    right.set(cos(yaw),0,sin(yaw))
    forward.set(sin(yaw),0,-cos(yaw))
    const bend=.15*landing+.25*tuck+.06*abs(carve)+.14*stumble
    shell.position.set(-.025,.776+bounce-bend,.133+.14*bend)
    shell.position.addScaledVector(right,.102*carve+.075*wobble)
    shell.position.addScaledVector(forward,.03*sin(3*time))
    shell.rotation.set(-.36-.74*bend-.078*sin(3.1*time),-.36+.09*sin(time*1.72),
      -.122*carve-.22*wobble+.02*sin(3.8*time),'YZX')
    head.position.set(0,.638,-.011).applyQuaternion(shell.quaternion).add(shell.position)
    head.rotation.set(-.095-.29*bend+.043*cos(time*2.1),-1.48-.08*lean-.13*cos(time*1.35),
      -.085*lean-.2*wobble,'YZX')

    for(const {s,thigh,shin,ankle} of legs) {
      high.set(.117*s,0,0).add(shell.position)
      offset.set(.43*s+.15*carve,0,-1)
      solve(ankle,high,offset,.34,.41,shin,thigh)
    }
    for(const {s,upper,lower} of arms) {
      high.set(.207*s,.392,.01).applyQuaternion(shell.quaternion).add(shell.position)
      low.set(s*(.58+.068*s+.039*air-.18*tuck),.761-.016*s-.135*carve*s-.36*tuck-.20*landing,
        -.042+.137*s-.052*sin(time*2.3+s)-.06*tuck)
      low.addScaledVector(right,.082*carve+.18*wobble)
      low.y+=.05*sin(3*time+s)+.12*air+.22*stumble
      delta.subVectors(low,high).clampLength(0,.527)
      low.copy(high).add(delta)
      offset.set(s,.23,.59)
      solve(low,high,offset,.245,.292,lower,upper)
    }
  }
  pose()
  return {root,pose}
}
