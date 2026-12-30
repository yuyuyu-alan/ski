import * as T from 'three'
import grab from '../motion/wildcat/solve.json' with {type:'json'}
import layout from '../motion/layout/solve.json' with {type:'json'}
import {createRider} from '../rider.js'
import {Ride,exhibition,wildcat,touch,layoutTime} from '../game.js'
const $=s=>document.querySelector(s)
const v=(...a)=>new T.Vector3(...a), Q=()=>new T.Quaternion(), up=v(0,1,0)
const lerp=T.MathUtils.lerp, clamp=T.MathUtils.clamp
const {PI,sin,cos}=Math
const canvas=$('canvas'),view=$('.stage')
const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true})
renderer.setPixelRatio(clamp(devicePixelRatio,1.25,2))
renderer.setScissorTest(true)
const camera=new T.OrthographicCamera(-1,1,1,-1,.1,24)
const {root,pose}=createRider(T,true)
const board=root.getObjectByName('Board')
const names=['Right ankle','Left ankle','Right knee','Left knee','Pelvis','Right shoulder','Left shoulder','Right elbow','Left elbow','Right wrist','Left wrist','Helmet']
const bones=names.map(n=>root.getObjectByName(n))
const forward=Q().setFromAxisAngle(up,-PI/2)
const single=exhibition().slice(0,1)
const rotation=single[0].trick
const compact=wildcat()
// The solve is indexed relative to the first measured frame.
const grabContact=grab.contact
const clips={
  layout:{data:layout,first:layout.first,last:layout.contact,tape:single,duration:layoutTime},
  flip:{data:grab,first:grab.first,last:grabContact,tape:compact,duration:rotation.end-rotation.start},
  layoutLanding:{data:layout,first:layout.contact-18,last:layout.xyz.length-1,
    contact:layout.contact,gameRate:100,tape:single},
  grabLanding:{data:grab,first:grabContact-8,last:grab.xyz.length-1,
    contact:grabContact,gameRate:48,tape:compact},
  double:{data:grab,first:grabContact-8,last:grab.xyz.length-1,
    contact:grabContact,gameRate:48,tape:exhibition()}
}
if(layout.stats?.anchors&&layout.stats?.all) {
  const {anchors,all}=layout.stats
  $('#fit-stats').textContent=`完整拟合覆盖 ${layout.xyz.length} 帧，含 ${anchors.count} 个人工标注点。加入光流跟踪后共有 ${all.count} 个观测点。人工标注点的二维重投影误差中位数为 ${anchors.median} 像素，均方根误差为 ${anchors.rms} 像素。画面上的拟合误差无法验证三维深度。`
}
let clip,ride
function game(time){
  if(!ride||time<ride.time)ride=new Ride(clip.tape)
  ride.advance(time-ride.time)
  root.position.set(ride.lane,ride.y,-ride.distance)
  root.rotation.x=-ride.worldPitch
  pose(ride)
  root.updateMatrixWorld(true)
  const rot=forward.clone().multiply(root.quaternion.clone().invert())
  const origin=board.getWorldPosition(v())
  const q=rot.clone().multiply(board.getWorldQuaternion(Q()))
  const p=[v(.782,.075,0).applyQuaternion(q),v(-.782,.075,0).applyQuaternion(q)]
  for(const b of bones)p.push(b.getWorldPosition(v()).sub(origin).applyQuaternion(rot))
  // Compare glove centres, rather than the narrower wrist pivots.
  for(let i=11;i<=12;i++)p[i].add(v(0,-.085,0).applyQuaternion(bones[i-2].getWorldQuaternion(Q())).applyQuaternion(rot))
  for(const side of ['Right','Left'])p.push(root.getObjectByName(side+' hip').getWorldPosition(v()).sub(origin).applyQuaternion(rot))
  // Use the same boot-shell landmarks on both sides. The anatomical
  // ankles remain separate points (16, 17) for the shin segments.
  p.push(p[2],p[3])
  for(const k of [0,1])p[2+k]=v(k?-.285:.285,.108,.015).applyQuaternion(q)
  return {p,q}
}
function estimate(lift,f){
  const i=Math.min(lift.xyz.length-2,Math.floor(f)), t=f-i
  const angles=track=>track[i].map((a,n)=>lerp(a,track[i+1][n],t))
  const [z,y,x]=angles(lift.boardZYX)
  const q=Q().setFromEuler(new T.Euler(x,y,z,'ZYX'))
  const p=lift.xyz[i].map((a,n)=>v(...a).lerp(v(...lift.xyz[i+1][n]),t))
  const [twist,bank]=angles(lift.pelvisYZ)
  const pelvis=Q().setFromEuler(new T.Euler(0,twist,bank,'YZX'))
  for(const s of [1,-1])p.push(v(.112*s,0,.004).applyQuaternion(pelvis).add(p[6]))
  for(const s of [1,-1])p.push(v(.285*s,.17,.034))
  p.forEach(b=>b.applyQuaternion(q))
  return {p,q}
}
function model(color,light){
  const scene=new T.Scene(),body=new T.Group()
  scene.add(body,new T.HemisphereLight(0xffffff,0xb7d2eb,1.76))
  for(const [x,y,z,power] of [[3,6,-4,2.2],[-3,1,5,1.45]]){
    const key=new T.DirectionalLight(0xffffff,power)
    key.position.set(x,y,z);scene.add(key)
  }
  const material=c=>new T.MeshStandardMaterial({color:c,roughness:.48,metalness:.09})
  const paint=material(color),ice=material(0xf7ffff),navy=material(0x183149),inset=material(0x345169),accent=material(light)
  const ballGeo=new T.SphereGeometry(1,24,16)
  function mesh(geometry,mat,parent=body){
    const m=new T.Mesh(geometry,mat);parent.add(m);return m
  }
  function ball(r,mat,parent=body){
    const m=mesh(ballGeo,mat,parent);m.scale.setScalar(r);return m
  }
  const deck=new T.Group()
  body.add(deck)
  // A curved, continuous deck rim, dark base and a painted nose stripe.
  const coords=[],colors=[]
  const strip=(a,b,c,d,material)=>{
    for(const pt of [a,b,c,c,d,a]){
      coords.push(...pt)
      colors.push(...material.color.toArray())
    }
  }
  const cuts=Array.from({length:97},(_,i)=>.782*Math.sin((i/96-.5)*PI))
  let prev
  for(const x of cuts){
    const s=Math.abs(x)
    const y=.075*Math.max(0,(s-.57)/.212)**2
    const w=(.128+.014*(x/.782)**2)*Math.sqrt(Math.max(0,1-(Math.max(0,s-.64)/.142)**2))
    const pts=[[x,y,-w],[x,y,w],[x,y+.018,w],[x,y+.018,-w],[x,y+.033,w],[x,y+.033,-w]]
    if(prev){
      const stripe=x>.42&&x<.49||x>.52&&x<.55||x<-.47&&x>-.51
      const edge=stripe?ice:paint
      const cap=stripe?ice:x>.55?paint:navy
      for(const [i,j,m] of [[0,1,cap],[4,5,edge],[1,2,navy],[2,4,edge],[3,0,navy],[5,3,edge]])
        strip(prev[i],pts[i],pts[j],prev[j],m)
    }
    prev=pts
  }
  const slab=new T.BufferGeometry()
  slab.setAttribute('position',new T.Float32BufferAttribute(coords,3))
  slab.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  slab.computeVertexNormals()
  mesh(slab,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide}),deck)
  const helmet=ball(.13,ice)
  const goggle=ball(1,navy,helmet)
  goggle.position.set(0,.01,-.5);goggle.scale.set(1.015,.375,.64)
  const lens=ball(1,paint,helmet)
  lens.position.set(0,.055,-.69);lens.scale.set(.92,.28,.51)
  const boots=[0,1].map(k=>{
    const foot=ball(1,navy,deck)
    foot.rotation.y=k?.15:-.27;foot.scale.set(.083,.08,.162)
    return foot
  })
  const pts=[4,5,6,7,8,9,10,11,12,14,15,16,17].map(i=>{
    const tip=i===11||i===12
    const node=ball(tip?.072:i===6?.08:.061,tip?navy:ice)
    return [i,node]
  })
  const shoulder=18
  const links=[
    [14,15,.052,inset],[6,shoulder,.058,navy],[shoulder,13,.044,navy],[7,8,.049,inset],
    [16,4,.048,paint],[17,5,.048,paint],[4,14,.058,paint],[5,15,.058,paint],
    [7,9,.042,paint],[8,10,.042,paint],[9,11,.038,paint],[10,12,.038,paint],
    [7,6,.017,accent],[8,6,.017,accent]
  ].map(([i,j,r,c])=>[i,j,mesh(new T.CylinderGeometry(r*.83,r,1,16),c)])
  // Orbit guides carry the same scale and orientation in both panels.
  const ring=new T.RingGeometry(.942,.946,96)
  const guide=mesh(ring,new T.MeshBasicMaterial({color:0xb4c7d3,side:T.DoubleSide}),scene)
  guide.rotation.x=-PI/2;guide.position.y=-1.065
  const shade=mesh(new T.CircleGeometry(1,64),new T.ShaderMaterial({
    vertexShader:'varying vec2 st;void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying vec2 st;void main(){gl_FragColor=vec4(.055,.18,.28,.18*pow(max(0.,1.-length(st-.5)*2.),2.));}',
    transparent:true,depthWrite:false,side:T.DoubleSide}),scene)
  shade.rotation.x=-PI/2;shade.position.y=-1.06
  return {scene,update({p,q}){
    deck.quaternion.copy(q)
    const inverse=q.clone().invert()
    for(const [k,boot] of boots.entries())boot.position.copy(p[2+k]).applyQuaternion(inverse)
    p[shoulder]=p[7].clone().lerp(p[8],.5)
    const mid=p[6].clone().multiplyScalar(.43).addScaledVector(p[shoulder],.33).addScaledVector(p[2],.12).addScaledVector(p[3],.12)
    body.position.copy(mid).negate()
    for(const [i,node] of pts)node.position.copy(p[i])
    for(const [i,j,b] of links){
      const axis=p[j].clone().sub(p[i])
      b.scale.y=axis.length()
      b.quaternion.setFromUnitVectors(up,axis.normalize())
      b.position.copy(p[i]).lerp(p[j],.5)
    }
    helmet.position.copy(p[13])
    const x=p[7].clone().sub(p[8]).normalize()
    const z=x.clone().cross(p[13].clone().sub(p[shoulder])).normalize()
    helmet.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(x,z.clone().cross(x),z))
  }}
}
const models=[model(0x029a8d,0x66c9bd),model(0xfa581c,0xffae72)]
let u=0, playing=false, rate=1, yaw=-.46, pitch=.13, last=0
const scrub=$('#scrub'), play=$('#play')
let intervals=0
function render(){
  const w=view.clientWidth/2,h=view.clientHeight
  const size=Math.max(1.16,1.16*h/w)
  Object.assign(camera,{left:-size*w/h,right:size*w/h,top:size,bottom:-size})
  camera.position.set(sin(yaw)*cos(pitch)*6,sin(pitch)*6,-cos(yaw)*cos(pitch)*6)
  camera.lookAt(0,0,0);camera.updateProjectionMatrix()
  for(const [i,m] of models.entries()){
    renderer.setViewport(i*w,0,w,h)
    renderer.setScissor(i*w,0,w,h)
    renderer.render(m.scene,camera)
  }
}
function seek(t) {
  u=clamp(t,0,1)
  const {data,first,last,duration,contact,gameRate}=clip
  const landing=contact!==undefined
  const frame=first+u*intervals
  const offset=data.sourceStart??0
  const zero=landing?contact:data===layout?-offset:first
  const videoTime=(frame-zero)/data.fps
  // Both landing clocks have the same zero, but the layout's slow
  // playback frames map to game samples at a different cadence.
  const gameTime=landing?(frame-contact)/gameRate:u*duration
  const reference=estimate(data,frame)
  models[0].update(reference)
  models[1].update(game((landing?touch:clip.tape[0].trick.start)+gameTime))
  scrub.value=u*scrub.max
  scrub.style.setProperty('--progress',u*100+'%')
  const clock=s=>(landing&&s>0?'+':'')+s.toFixed(3)+' s'
  $('#a').textContent=clock(videoTime)
  $('#b').textContent=clock(gameTime)
  $('#frame').textContent=data===layout?'播放器第 '+(offset+Math.round(frame))+' 帧':
    '第 '+String(Math.round(frame)+offset)+' / '+(last+offset)+' 帧'
  const phase=landing?(frame<contact?'触雪前':frame===contact?'触雪':gameTime<.143?'屈膝缓冲':'回弹')
    :data===layout?(u===0?'起跳':u===1?'视频触雪':v(0,1,0).applyQuaternion(reference.q).y<-.6?'倒置':u<.5?'后仰':'转向落地')
    :(u<.07?'起跳':u<.17?'收腿':u<.84?'抓板':u<.95?'松手':'展开')
  $('#phase').textContent=phase+'　'+Math.round(u*100)+'%'
  scrub.setAttribute('aria-valuetext',$('#frame').textContent)
  render()
}
function step(now){
  if(!playing)return
  const t=u+Math.min(.09,(now-last)/1000)*rate*clip.data.fps/intervals
  last=now
  seek(t>1?t-1:t)
  raf=requestAnimationFrame(step)
}
let raf
function setPlaying(on){
  cancelAnimationFrame(raf)
  playing=on;last=performance.now()
  $('#glyph').setAttribute('d',on?'M6 4h4v16H6zM14 4h4v16h-4z':'M6 4v16l13-8z')
  play.setAttribute('aria-label',on?'暂停':'播放')
  if(on)raf=requestAnimationFrame(step)
}
function move(n){setPlaying(false);seek((Math.round(u*intervals)+n)/intervals)}
scrub.oninput=()=>{setPlaying(false);seek(scrub.value/scrub.max)}
play.onclick=()=>setPlaying(!playing)
$('#prev').onclick=()=>move(-1)
$('#next').onclick=()=>move(1)
document.onkeydown=e=>{
  if(e.altKey||e.ctrlKey||e.metaKey)return
  if(e.key===' '){e.preventDefault();setPlaying(!playing)}
  if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();move(e.key==='ArrowLeft'?-1:1)}
}
const selected=(key,btn)=>document.querySelectorAll('[data-'+key+']').forEach(b=>b.setAttribute('aria-pressed',b===btn))
function choose(btn){
  setPlaying(false)
  selected('clip',btn)
  const key=btn.dataset.clip
  clip=key==='landing'?(clip?.data===grab?clips.grabLanding:clips.layoutLanding):clips[key]
  ride=null
  const {data,first,last,duration,contact,gameRate}=clip
  const landing=contact!==undefined,laidOut=data===layout
  const double=clip===clips.double
  $('h1').textContent=double?'双周落地缓冲':'单周后空翻'
  $('#origin').textContent=double?'单周实拍估算':'视频估算'
  $('#target').textContent=double?'游戏双周':'游戏骨架'
  $('[data-clip="landing"]').textContent=laidOut?'直体落地':'抓板落地'
  intervals=last-first
  scrub.max=intervals*100
  // Thin the tick marks on long high-density tracks. The controls still
  // advance by one player frame and support interpolation between frames.
  $('.rail').style.setProperty('--steps',intervals/Math.ceil(intervals/32))
  if(landing)$('.rail').style.setProperty('--touch',(contact-first)/intervals)
  $('.rail').classList.toggle('landing',landing)
  const offset=data.sourceStart??0
  const span='第 '+(first+offset)+'–'+(last+offset)+' 帧'
  $('#sync').textContent=span+(landing?'，触雪时刻为 0 秒。':'，按翻转进度对齐。')
  $('#video-label').textContent=landing?'相对触雪':laidOut?'播放器时间':'视频进度'
  $('#game-label').textContent=landing?'相对触雪':'游戏进度'
  $('#layout-source').hidden=!laidOut
  $('#grab-source').hidden=laidOut
  const seconds=(intervals/data.fps).toFixed(3)
  $('#timing').textContent=double
    ? '左图取自单周实拍，右图是游戏双周的落地动作。第二圈由游戏生成。两边以触雪为零点，游戏中的缓冲用时为视频播放时长的一半。'
    : landing
    ? (laidOut?'直体':'抓板')+'落地以第 '+(contact+offset)+' 帧为触雪点。左图每秒 '+data.fps+' 帧，右图按游戏每秒 '+gameRate+' 个样本对齐。负值表示触雪前。'
    : (laidOut?'慢动作播放':'视频')+'每秒 '+data.fps+' 帧，片段中的 '+seconds+' 秒对应游戏中的 '+duration.toFixed(3)+' 秒。'
  $('#contact').hidden=!landing
  seek((landing?contact-first:Math.floor(intervals/2))/intervals)
}
for(const btn of document.querySelectorAll('[data-clip]'))btn.onclick=()=>choose(btn)
$('#contact').onclick=()=>{setPlaying(false);seek((clip.contact-clip.first)/intervals)}
for(const btn of document.querySelectorAll('[data-s]'))btn.onclick=()=>{
  rate=+btn.dataset.s;selected('s',btn)
}
for(const btn of document.querySelectorAll('[data-v]'))btn.onclick=()=>{
  const k=+btn.dataset.v
  yaw=[-.46,0,PI/2][k];pitch=k===0?.13:0
  selected('v',btn);render()
}
let drag
canvas.onpointerdown=e=>{
  canvas.setPointerCapture(e.pointerId)
  drag=[e.clientX,e.clientY,yaw,pitch]
}
canvas.onpointermove=e=>{
  if(!drag)return
  yaw=drag[2]-(e.clientX-drag[0])*.009
  pitch=clamp(drag[3]+(e.clientY-drag[1])*.009,-1.36,1.36)
  selected('v',null);render()
}
canvas.onlostpointercapture=()=>drag=null
function resize(){renderer.setSize(view.clientWidth,view.clientHeight,false);render()}
new ResizeObserver(resize).observe(view)
resize();choose($(location.hash==='#double'?'[data-clip="double"]':'[data-clip="layout"]'))
