import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {WebGLAttributes} from 'three/src/renderers/webgl/WebGLAttributes.js'
import {createSnow} from './snow.js'
import {Ride,exhibition,smooth,touch,floor} from './game.js'
import {follow} from './camera.js'

function snowProfile(software,mobile) {
  const scene=new T.Scene(),update=createSnow(scene,software,mobile)
  const cloud=scene.children.find(m=>m.geometry.isInstancedBufferGeometry)
  return {update,cloud,shade:scene.children.find(m=>m.renderOrder===2)}
}

test('compact mist preserves the lit powder profile and filters only its soft tail',()=>{
  for(const sw of [false,true]) {
    const {cloud}=snowProfile(sw,!sw)
    const {uniforms,defines}=cloud.material
    assert.equal(defines.COMPACT_MIST,1)
    const src=uniforms.brush.value.image.data
    const {width,height,data}=uniforms.powder.value.image
    assert.equal(data.length,src.length)
    const color=new T.Color()
    for(let i=0;i<data.length;i+=4) {
      assert.equal(data[i+3],src[i])
      const t=(Math.floor(i/(4*width))+.5)/height
      color.setRGB(.52+.72*t,.67+.52*t,.87+.22*t)
        .multiplyScalar(.83+.39*src[i+1]/255).convertLinearToSRGB()
      for(const [j,value] of color.toArray().entries())
        assert.ok(Math.abs(data[i+j]-Math.min(255,255*value))<=.501)
      // For all opacities where the texel contributes, the cropped quad
      // still contains the full bilinear footprint of this sample.
      const minAlpha=.0078125/(data[i+3]/255)
      if(minAlpha<=1) {
        const x=(i/4%width+.5)/width
        const radius=Math.max(Math.abs(2*x-1),Math.abs(2*t-1))
        const bound=1.023-Math.sqrt(.001953125/minAlpha)
        assert.ok(radius<=bound)
      }
    }
  }
})

test('phone and desktop emit identical ice and mist trajectories through touchdown',()=>{
  const desktop=snowProfile(false,false),phone=snowProfile(false,true)
  assert.ok(!desktop.cloud.material.uniforms.powder)
  const ride=new Ride(exhibition())
  ride.advance(touch-.25)
  let emitted=0
  for(let i=0;i<150;i++) {
    ride.advance(1/120)
    desktop.update(ride);phone.update(ride)
    const a=desktop.cloud.geometry,b=phone.cloud.geometry
    assert.equal(a.instanceCount,b.instanceCount)
    emitted=Math.max(emitted,b.instanceCount)
    for(const k of ['source','motion']){
      const x=a.attributes[k].array,y=b.attributes[k].array
      assert.ok(x.every((v,i)=>v===y[i]))
    }
    if(phone.shade.visible) {
      // The compact contact grid has fewer rows and columns. All nine
      // shared sites must coincide and all vertices must follow the piste.
      const x=desktop.shade.geometry.attributes.position
      const y=phone.shade.geometry.attributes.position
      for(const grid of [x,y])for(let j=0;j<grid.count;j++)
        assert.ok(Math.abs(grid.getY(j)-floor(grid.getX(j),grid.getZ(j))-.012)<.00001)
      for(let row=0;row<3;row++)for(let col=0;col<3;col++)
        assert.deepEqual(new T.Vector3().fromBufferAttribute(x,25*row+2*col),
          new T.Vector3().fromBufferAttribute(y,9*row+col))
      assert.equal(phone.shade.material.uniforms.strength.value,desktop.shade.material.uniforms.strength.value)
    } else if(desktop.shade.visible) {
      assert.ok(.66*desktop.shade.material.uniforms.strength.value<.5/255)
    }
  }
  assert.ok(emitted>100)
})

test('compact spray keeps all visible centres, order and a fixed quad through rebound',()=>{
  for(const software of [true,false])for(const mode of ['ride','replay']){
    const camera=new T.PerspectiveCamera(48,390/844,.09,182)
    const scene=new T.Scene(),visible=createSnow(scene,software,true,camera)
    const {update,cloud}=snowProfile(software,true)
    const g=scene.children.find(o=>o.geometry.isInstancedBufferGeometry).geometry
    const ride=new Ride(exhibition())
    const world=new T.Vector3(),eye=new T.Vector3(),ndc=new T.Vector3()
    let examined=0,culled=0
    for(let i=0;i<=510;i++){
      ride.advance(i/60-ride.time)
      follow(camera,390,844,ride,mode)
      camera.updateMatrixWorld()
      visible(ride);update(ride)
      if(ride.time<touch)continue
      const {source,motion}=cloud.geometry.attributes
      let k=0
      for(let j=0;j<cloud.geometry.instanceCount;j++){
        const age=ride.time-source.getW(j),mist=motion.getW(j)<0
        const shown=k<g.instanceCount&&source.getX(j)===g.attributes.source.getX(k)&&source.getW(j)===g.attributes.source.getW(k)
        if(shown){
          for(let t=0;t<4;t++)assert.equal(motion.array[4*j+t],g.attributes.motion.array[4*k+t])
          k++
        }else if(age<(mist?.75:.59)){
          world.fromBufferAttribute(source,j).addScaledVector(eye.fromBufferAttribute(motion,j),.345*(1-Math.exp(-2.9*age)))
          world.y+=age*(mist?.22:.35*motion.getY(j)-4.9*age)
          eye.copy(world).applyMatrix4(camera.matrixWorldInverse)
          if(mist)eye.x+=Math.sin(77*source.getW(j)+6*age)*.26*age/.75
          ndc.copy(eye).applyMatrix4(camera.projectionMatrix)
          assert.ok(eye.z>=-.7||Math.abs(ndc.x)>1||Math.abs(ndc.y)>1)
          culled++
        }
        examined++
      }
      assert.equal(k,g.instanceCount)
      assert.equal(g.drawRange.count,6)
    }
    assert.ok(examined>1000 && culled>0)
  }
})

test('spray rejects only fully transparent billboards and filter footprints',t=>{
  const scene=new T.Scene(),snow=createSnow(scene,false)
  const cloud=scene.children.find(o=>o.geometry.isInstancedBufferGeometry)
  const {source,motion}=cloud.geometry.attributes
  const {vertexShader,fragmentShader,uniforms}=cloud.material
  assert.match(vertexShader,/if\(eye.z>=-\.7\)/)
  assert.match(fragmentShader,/if\(coverage<=0\.\)discard/)
  // An entire bilinear footprint is empty only if all four neighbours
  // contribute zero, even when mixing the ice and powder channels.
  const {data,width,height}=uniforms.brush.value.image
  let empty=0
  for(let y=1;y<height;y++)for(let x=1;x<width;x++) {
    const i=4*(y*width+x)
    if([i,i-4,i-4*width,i-4*width-4].every(k=>!data[k]&&!data[k+2]))empty++
  }
  assert.ok(empty>.15*(width-1)*(height-1))
  const ride=new Ride(exhibition()),cam=new T.PerspectiveCamera(48,390/844,.09,182)
  const p=new T.Vector3()
  let footprint=0,saved=0
  for(let f=0;f<600;f++){
    ride.advance(1/60)
    snow(ride)
    follow(cam,390,844,ride,'ride')
    cam.updateMatrixWorld()
    const m=cam.projectionMatrix.elements
    for(let i=0;i<cloud.geometry.instanceCount;i++){
      const size=motion.getW(i),age=Math.fround(ride.time)-source.getW(i)
      if(size>=0||age<0||age>=.75)continue
      const d=(1-Math.exp(-2.9*age))*.345,u=age/.75
      p.set(source.getX(i)+d*motion.getX(i),source.getY(i)+d*motion.getY(i)+.22*age,
        source.getZ(i)+d*motion.getZ(i)).applyMatrix4(cam.matrixWorldInverse)
      if(-p.z<cam.near)continue
      p.x+=Math.sin(source.getW(i)*77+age*6)*.26*u
      const r=-size*(.38+1.52*u)
      const span=(x,k,b)=>Math.max(0,Math.min(1,(x+r)*k-b)-Math.max(-1,(x-r)*k-b))
      const area=span(p.x,m[0]/-p.z,m[8])*span(p.y,m[5]/-p.z,m[9])
      footprint+=area
      if(p.z>=-.7||age===0) {
        assert.equal(smooth((-p.z-.7)/1.6)*smooth(u/.105),0)
        saved+=area
      }
    }
  }
  assert.ok(saved>.03*footprint)
  t.diagnostic(`${(100*saved/footprint).toFixed(1)}% of projected mist area removed before rasterization`)
})

for(const software of [false,true]) {
  test('snow ring uploads survive cover, replay, wrap and skipped draws, software='+software,t=>{
    const scene=new T.Scene(),update=createSnow(scene,software)
    const spray=scene.children.find(o=>o.geometry.isInstancedBufferGeometry)
    const trail=scene.children.find(o=>o.geometry.index.usage===T.DynamicDrawUsage)
    const {source,motion}=spray.geometry.attributes
    const buffers=new Map()
    let bytes=0,full=0,chunk=false,expired=false,wrap=false
    const gpu=WebGLAttributes({
      createBuffer(){return {}},bindBuffer(){},
      bufferData(_,a){buffers.set(a,a.slice())},
      bufferSubData(_,offset,a,first=0,count=a.length){
        buffers.get(a).set(a.subarray(first,first+count),offset/a.BYTES_PER_ELEMENT)
        bytes+=count*a.BYTES_PER_ELEMENT
      }
    })
    function check(attr,length) {
      assert.ok(attr.updateRanges.length<=2)
      if(attr.updateRanges.length===2)wrap=true
      if(buffers.has(attr.array))full+=attr.array.byteLength
      gpu.update(attr)
      const copy=buffers.get(attr.array)
      for(let i=0;i<length;i++)if(copy[i]!==attr.array[i])assert.fail('stale buffer at '+i)
    }
    function draw(run) {
      if(spray.visible) {
        const n=spray.geometry.instanceCount
        assert.ok(n>0&&n<=source.count)
        check(source,4*n)
        check(motion,4*n)
        for(let i=0;i<n;i++) {
          if(source.getW(i)>run.time+1e-5)assert.fail('stale particle after rewind')
          if(run.impact>.5&&motion.getW(i)>.045&&run.time-source.getW(i)<.1)chunk=true
        }
      }else if(!run.grounded)expired=true
      if(trail.visible) {
        const g=trail.geometry,n=g.drawRange.count
        check(g.attributes.position,n)
        check(g.attributes.uv,4*n/6)
        check(g.index,n)
      }
    }
    const cover=new Ride(exhibition())
    cover.advance(.99)
    for(let j=0;j<33;j++){cover.advance(1/60);update(cover)}
    draw(cover)
    const run=new Ride(exhibition())
    update(run)
    assert.equal(spray.geometry.instanceCount,0)
    for(let j=0;j<600;j++){
      run.advance(1/60)
      update(run)
      if(j%7)draw(run)
    }
    assert.ok(chunk&&expired&&wrap)
    assert.ok(bytes>0&&bytes<full*.05)
    const before=bytes
    update(run)
    draw(run)
    assert.equal(bytes,before)
    t.diagnostic(`${bytes} bytes updated for spray and trail`)
  })
}

test('first 180 ms of the double only submit fresh track rows',()=>{
  for(const hz of [30,60,120]) {
    const scene=new T.Scene(),update=createSnow(scene,false,true)
    const trail=scene.children.find(o=>o.geometry.index.usage===T.DynamicDrawUsage)
    const shade=scene.children.find(o=>o.renderOrder===2)
    const run=new Ride(exhibition())
    let visits=0
    for(let i=0;i/hz<touch+.18;i++){
      run.advance(i/hz-run.time)
      update(run)
      if(!run.grounded || run.sinceLand>=.18 || !trail.visible)continue
      const g=trail.geometry,slots=g.drawRange.count/6
      assert.ok(slots>1 && slots<=18)
      for(let j=0;j<slots*2;j++)assert.ok(g.attributes.uv.getY(j)>79)
      assert.equal(shade.geometry.index.count/3,24)
      visits++
    }
    assert.ok(visits>=4)
  }
})
