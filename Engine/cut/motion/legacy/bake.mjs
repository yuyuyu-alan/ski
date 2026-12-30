// Offline preprocessing only. See CREDITS.txt for the exact source and command.
import {readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {AnimationMixer, Vector3, Quaternion, Matrix4, Euler} from 'three';
import {BVHLoader} from 'three/examples/jsm/loaders/BVHLoader.js';

const source=await readFile(process.argv[2]);
if(createHash('sha256').update(source).digest('hex')!=='64ce3e437ee856b735a02bfecfbb712dcdf486ed6689d7cccec7105449dac9ea')
  throw new Error('Use the unmodified CMU 87_04.bvh file linked in CREDITS.txt');
const {skeleton,clip}=new BVHLoader().parse(source.toString('utf8'));
const root=skeleton.bones[0], mixer=new AnimationMixer(root);
mixer.clipAction(clip).play();
const point=name=>skeleton.getBoneByName(name).getWorldPosition(new Vector3());
const rotation=name=>skeleton.getBoneByName(name).getWorldQuaternion(new Quaternion());
const middle=joint=>point('Left'+joint).lerp(point('Right'+joint),.5);
const yAxis=new Vector3(0,1,0);
function pose(frame) {
  mixer.setTime(clip.tracks[0].times[frame]);
  root.updateMatrixWorld(true);
}

// Frame 0 is the converter's T-pose. Use the first captured stance to
// establish the gymnast's axes and remove neutral spine and neck alignment.
pose(1);
const right=point('RightArm').sub(point('LeftArm')).setY(0).normalize();
const back=right.clone().cross(yAxis);
const toLocal=new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right,yAxis,back)).invert();
const local=(parent,child)=>rotation(parent).invert().multiply(rotation(child));
const neutralChest=local('Hips','Spine1').invert();
const neutralHead=local('Spine1','Head').invert();
function correction(q,gain,limit) {
  // The source's local +Z faces forward, while our rider faces -Z.
  const e=new Euler().setFromQuaternion(q,'XYZ');
  return new Vector3(-e.x,e.y,-e.z).multiplyScalar(gain).clampLength(0,limit).toArray();
}
function hand(side) {
  // Strip root motion and shoulder translation, then align with the rider's
  // open stance. Absolute wrist positions would pull his hands off the grab.
  const reach=point(side+'Hand').sub(point(side+'Arm')).applyQuaternion(rotation('Spine1').invert());
  const sign=side==='Left'?-1:1;
  return new Vector3(-reach.x,reach.y,-reach.z).multiplyScalar(.05)
    .sub(new Vector3(.16*sign,-.15,-.16))
    .applyAxisAngle(yAxis,-.48).multiplyScalar(.68).clampLength(0,.24).toArray();
}
function pitch(axis) {
  axis.applyQuaternion(toLocal);
  return Math.atan2(axis.z,axis.y);
}

// Native 120 Hz samples. Include the final push and extension, excluding
// the approach and landing squat handled by the snowboard controller.
const rows=[];
let previous=0;
for(let frame=116;frame<=156;frame++){
  pose(frame);
  const shoulders=middle('Arm');
  // A blend of the shoulder-to-ankle axis and pelvis stays well defined
  // even as the actor folds at the waist. Unwrap the sagittal rotation.
  const body=pitch(shoulders.clone().sub(middle('Foot')));
  const hips=pitch(yAxis.clone().applyQuaternion(rotation('Hips')));
  const angle=Math.atan2(.68*Math.sin(body)+.32*Math.sin(hips),
                         .68*Math.cos(body)+.32*Math.cos(hips));
  previous+=Math.atan2(Math.sin(angle-previous),Math.cos(angle-previous));
  rows.push([previous,shoulders.distanceTo(middle('Leg')),
    ...correction(local('Hips','Spine1').multiply(neutralChest),.25,.175),
    ...correction(local('Spine1','Head').multiply(neutralHead),.185,.215),
    ...hand('Left'),...hand('Right')]);
}

// Five-sample binomial filter reduces single-frame marker jitter.
const last=rows.length-1;
const keys=rows.map((row,i)=>row.map((_,j)=>[1,4,6,4,1].reduce((sum,k,n)=>
  sum+k*rows[Math.min(last,Math.max(0,i+n-2))][j],0)/16));
const sep=keys.map(k=>k[1]), wide=Math.max(...sep), tight=Math.min(...sep);
function smooth(x){ x=Math.min(1,Math.max(0,x));return x*x*(3-2*x); }
let turn=0;
for(let i=0;i<keys.length;i++){
  const u=i/last;
  // Remove tiny reverse movements and ease angular speed at both seams.
  const speed=i?Math.max(0,keys[i][0]-previous):0;
  previous=keys[i][0];
  turn+=speed*smooth(Math.min(i-.5,last-i+.5)/(last*.12));
  keys[i][0]=turn;
  // Unfold earlier than the standing gymnast to clear the attached board.
  keys[i][1]=smooth((wide-sep[i])/(wide-tight))*smooth((u-.10)/.13)*smooth((1-u)/.44);
}
const tuck=Math.max(...keys.map(k=>k[1]));
for(const key of keys){
  key[0]/=turn;
  key[1]/=tuck;
  for(let j=0;j<key.length;j++)key[j]=Number(key[j].toFixed(5));
}
await writeFile(new URL('./sample.json',import.meta.url),'[\n'+keys.map(row=>JSON.stringify(row)).join(',\n')+'\n]\n');
