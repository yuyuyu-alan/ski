// From Engine: node cut/motion/export.mjs /output/directory
// Composite game animation, in metres, Y up and −Z downhill. Include the
// layout, wildcat and halfpipe credits when distributing the exported clips.
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import * as T from 'three'
import {BVHLoader} from 'three/addons/loaders/BVHLoader.js'
import {Ride,exhibition,wildcat} from '../game.js'
import {createRider} from '../rider.js'

const out=process.argv[2], fps=60, start=3.5, frames=241
if(!out) throw Error('Usage: node cut/motion/export.mjs /output/directory | --check')
const checkOnly=out==='--check'
const position=o=>o.getWorldPosition(new T.Vector3())
const orientation=o=>o.getWorldQuaternion(new T.Quaternion()).normalize()
const number=v=>v.toFixed(7).replace(/\.?0+$/,'').replace(/^-0$/,'0')

function hierarchy(root,lines,joints) {
  // The board is rigid relative to the right ankle. Attaching it there
  // keeps Pelvis the sole translated joint even while the rider crouches.
  function visit(node,parent=null,indent='') {
    const name=node.name.replace(/ (.)/g,(_,c)=>c.toUpperCase())
    const offset=parent?parent.worldToLocal(position(node)):new T.Vector3()
    // The extended left arm and the grabbing right arm approach different
    // Euler singularities. Keep the same channels across both clips.
    const order=!parent?'XZY':name==='LeftElbow'?'YXZ':name==='RightElbow'?'ZYX':'XYZ'
    const channels=[...order].map(axis=>axis+'rotation')
    if(!parent) channels.unshift('Xposition','Yposition','Zposition')
    joints.push({node,parent,name,order})
    const line=s=>lines.push(indent+s)
    line((parent?'JOINT ':'ROOT ')+name)
    line('{')
    line('  OFFSET '+offset.toArray().map(number).join(' '))
    line('  CHANNELS '+channels.length+' '+channels.join(' '))
    const children=node.children.filter(o=>name==='Board'?o.name.endsWith(' boot'):o.isBone)
    if(name==='RightAnkle') children.push(root.getObjectByName('Board'))
    for(const child of children) visit(child,node,indent+'  ')
    if(!children.length) {
      // Unanimated display tips at the helmet, gloves and toes.
      const tip=name==='Helmet'?'0 0.13 0':name.endsWith('Wrist')?'0 -0.13 0':
        name.endsWith('Boot')?'0 0.05 -0.17':'0 -0.10 -0.18'
      line('  End Site')
      line('  {')
      line('    OFFSET '+tip)
      line('  }')
    }
    line('}')
  }
  visit(root.getObjectByName('Pelvis'))
}

function verify(text,joints,poses) {
  // Replay the serialized clip through Three's actual loader and mixer.
  const {skeleton,clip}=new BVHLoader().parse(text)
  assert.equal(clip.tracks[0].times.length,frames)
  assert.equal(clip.duration,(frames-1)/fps)
  const root=skeleton.bones[0], mixer=new T.AnimationMixer(root)
  const action=mixer.clipAction(clip).setLoop(T.LoopOnce,1)
  action.clampWhenFinished=true
  action.play()
  let metres=0,radians=0
  const bones=joints.map(j=>skeleton.getBoneByName(j.name))
  for(const [i,pose] of poses.entries()) {
    mixer.setTime(clip.tracks[0].times[i])
    root.updateMatrixWorld(true)
    for(const [k,{p,q}] of pose.entries()) {
      metres=Math.max(metres,position(bones[k]).distanceTo(p))
      radians=Math.max(radians,orientation(bones[k]).angleTo(q))
    }
  }
  assert.ok(metres<1e-5&&radians<2e-6,`Round trip drift: ${metres} m, ${radians} rad`)
  return `max errors ${metres.toExponential(2)} m and ${radians.toExponential(2)} rad`
}

function exportClip(count,file,tape=exhibition().slice(0,count)) {
  const {root,pose}=createRider(T,true), ride=new Ride(tape)
  const lines=['HIERARCHY'], joints=[], poses=[]
  for(let i=0;i<frames;i++) {
    ride.advance(start+i/fps-ride.time)
    root.position.set(ride.lane,ride.y,-ride.distance)
    root.rotation.x=-ride.worldPitch
    pose(ride)
    root.updateMatrixWorld(true)
    if(i===0) {
      hierarchy(root,lines,joints)
      lines.push('MOTION','Frames: '+frames,'Frame Time: '+1/fps)
    }
    const values=[]
    poses.push(joints.map(j=>{
      const p=position(j.node),q=orientation(j.node)
      if(!j.parent) values.push(...p.toArray())
      const local=j.parent?orientation(j.parent).invert().multiply(q):q
      const euler=new T.Euler().setFromQuaternion(local,j.order)
      j.angles=[...j.order].map((axis,k)=>{
        const deg=T.MathUtils.radToDeg(euler[axis.toLowerCase()])
        const previous=j.angles?.[k]??deg
        const angle=deg+360*Math.round((previous-deg)/360)
        assert.ok(Math.abs(angle-previous)<45,`Discontinuity at ${j.name} frame ${i}`)
        return angle
      })
      values.push(...j.angles)
      return {p,q}
    }))
    lines.push(values.map(number).join(' '))
  }
  assert.equal(ride.landed,count)
  const text=lines.join('\n')+'\n'
  const report=verify(text,joints,poses)
  if(!checkOnly)writeFileSync(join(out,file),text)
  console.log(`${file} — ${frames} frames, ${joints.length} joints, ${report}`)
}

if(!checkOnly)mkdirSync(out,{recursive:true})
exportClip(1,'single.bvh')
exportClip(2,'double.bvh')
exportClip(1,'wildcat.bvh',wildcat())
