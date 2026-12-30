import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {Ride,exhibition} from './game.js'
import {createRider} from './rider.js'
import {silhouette} from './silhouette.js'

function meshes(root) {
  const all=[]
  root.traverse(m=>{if(m.isMesh)all.push(m)})
  return all
}

function clothProgram(m) {
  const base=m.material.isMeshLambertMaterial?T.ShaderLib.lambert:T.ShaderLib.standard
  const shader={vertexShader:base.vertexShader,fragmentShader:base.fragmentShader,uniforms:{}}
  m.material.onBeforeCompile(shader)
  return shader
}

test('desktop keeps independent boots and stock skinning',()=>{
  const {root}=createRider(T)
  const all=meshes(root)
  for(const name of ['Lead boot','Rear boot'])assert.equal(meshes(root.getObjectByName(name)).length,1)
  const cloth=all.find(m=>m.isSkinnedMesh)
  assert.match(clothProgram(cloth).vertexShader,/#include <skinbase_vertex>/)
  assert.ok(!cloth.geometry.attributes.pressurePosition)
  assert.doesNotMatch(clothProgram(cloth).vertexShader,/#undef USE_SHADOWMAP/)
})

test('clipped shadow scanlines match the full mask as the board rotates',()=>{
  // Collapse the body to a central disk. Keep a separate board at the
  // original dimensions to isolate its long, narrow shadow.
  const body=new T.Group(),board=new T.Group(),sun=new T.Vector3(0,0,1)
  body.scale.setScalar(0)
  body.updateMatrixWorld()
  const shadow=silhouette({getObjectByName:name=>name==='Board'?board:body},sun)
  const {width:n,data}=shadow.map.image
  const s=n/2.46,mid=(n-1)/2
  function project(x) {
    const p=new T.Vector3(x,.057,0).applyMatrix4(board.matrixWorld)
    return [mid-p.x*s,mid+p.y*s]
  }
  for(let i=0;i<24;i++) {
    board.rotation.z=i*Math.PI/12
    board.updateMatrixWorld()
    shadow.update()
    const [ax,ay]=project(-.661),[bx,by]=project(.661)
    const dx=bx-ax,dy=by-ay,inv=1/(dx*dx+dy*dy+.0001)
    const fade=(q,r)=>((r+1)**2-q)*(255/(4*r))
    for(let y=0;y<n;y++)for(let x=0;x<n;x++) {
      const w=x-ax,h=y-ay,t=Math.min(1,Math.max(0,(w*dx+h*dy)*inv))
      const deck=fade((w-t*dx)**2+(h-t*dy)**2,.126*s)
      const torso=fade((x-mid)**2+(y-mid)**2,.188*s)
      const expected=Math.trunc(Math.min(255,Math.max(0,deck,torso)))
      assert.equal(data[y*n+x],expected)
    }
  }
})

for(const reduced of [false,true]) {
  test('one board draw and a live two-joint palette, reduced='+reduced,t=>{
    const {root,pose}=createRider(T,reduced,null,true)
    const all=meshes(root),garments=all.filter(m=>m.isSkinnedMesh)
    assert.equal(garments.length,9)
    assert.ok(all.length<=13)
    const triangles=all.reduce((sum,m)=>sum+m.geometry.index.count/3,0)
    assert.ok(triangles<(reduced?16000:26700))
    const deck=root.getObjectByName('Deck').geometry.attributes.position
    for(const side of [-1,1]) {
      const boot=root.getObjectByName(side<0?'Rear boot':'Lead boot')
      assert.equal(meshes(boot).length,0)
      // The binding highback is now part of the rigid board mesh.
      assert.ok(deck.array.some((y,i)=>i%3===1&&y>.19&&Math.abs(deck.array[i-1]-.285*side)<.1))
    }
    const shader=clothProgram(garments[0])
    assert.doesNotMatch(shader.vertexShader,/getBoneMatrix|bindMatrixInverse|#include <(?:skin(?:base|ning|normal)|morphtarget)/)
    assert.match(shader.vertexShader,/viewMatrix \* worldFabric/)
    assert.match(shader.vertexShader,/#undef USE_SHADOWMAP/)
    assert.match(shader.fragmentShader,/#undef USE_SHADOWMAP/)
    const palette=shader.uniforms.riderBones.value
    const skeleton=garments[0].skeleton
    assert.equal(palette.length,skeleton.bones.length*16)
    let vertices=0
    for(const m of garments) {
      const {skinIndex,skinWeight}=m.geometry.attributes
      if(!reduced) {
        const {attributes,morphAttributes}=m.geometry
        assert.ok(m.geometry.morphTargetsRelative)
        assert.equal(attributes.pressurePosition,morphAttributes.position[0])
        assert.equal(attributes.pressureNormal,morphAttributes.normal[0])
      }
      vertices+=skinIndex.count
      assert.ok(skinIndex.array instanceof Uint8Array)
      assert.equal(m.skeleton,skeleton)
      assert.ok(m.bindMatrix.equals(new T.Matrix4().makeTranslation(m.position)))
      for(let i=0;i<skinIndex.count;i++) {
        assert.equal(skinWeight.getZ(i),0)
        assert.equal(skinWeight.getW(i),0)
        assert.ok(skinIndex.getX(i)<skeleton.bones.length&&skinIndex.getY(i)<skeleton.bones.length)
      }
    }
    // Compare the uniform shader's matrix blend with Three's reference
    // skinning on the actual cloth, including the pressure morph.
    const run=new Ride(exhibition())
    const a=new T.Matrix4(),b=new T.Matrix4(),p=new T.Vector3(),q=new T.Vector3(),delta=new T.Vector3()
    const world=new T.Vector4()
    let error=0
    for(let frame=0;frame<600;frame++) {
      run.advance(1/60)
      root.position.set(run.lane,run.y,-run.distance)
      root.rotation.x=-run.worldPitch
      pose(run)
      if(frame%17)continue
      root.updateMatrixWorld(true)
      skeleton.update()
      for(const m of garments) {
        const {position,skinIndex,skinWeight}=m.geometry.attributes
        for(let i=frame%37;i<position.count;i+=37) {
          a.fromArray(palette,16*skinIndex.getX(i))
          b.fromArray(palette,16*skinIndex.getY(i))
          for(let k=0;k<16;k++)a.elements[k]=a.elements[k]*skinWeight.getX(i)+b.elements[k]*skinWeight.getY(i)
          p.fromBufferAttribute(position,i)
          if(!reduced)p.addScaledVector(delta.fromBufferAttribute(m.geometry.attributes.pressurePosition,i),m.morphTargetInfluences[0])
          p.add(m.position)
          world.set(p.x,p.y,p.z,1).applyMatrix4(a)
          p.set(world.x,world.y,world.z)
          error=Math.max(error,p.distanceTo(m.getVertexPosition(i,q).applyMatrix4(m.matrixWorld)))
        }
      }
    }
    assert.ok(error<.00003,'palette drift in metres '+error)
    t.diagnostic(`${all.length} draws, ${triangles} triangles, ${vertices} skinned vertices, maximum error ${(error*1e6).toFixed(2)} µm`)
  })
}

test('tips flex at impact and settle without disturbing the binding zone',()=>{
  for(const [software,phone] of [[true,true],[false,true],[false,false]]){
    const {root,pose}=createRider(T,software,null,phone)
    const deck=root.getObjectByName('Deck')
    const shader=clothProgram(deck)
    assert.match(shader.vertexShader,/transformed.y\+=span\*span\*rise/)
    const rise=shader.uniforms.tipRise.value
    const ride=new Ride(exhibition())
    const peak=new T.Vector2()
    for(let i=0;i<=840;i++){
      ride.advance(i/120-ride.time)
      if(i<730)continue
      pose(ride)
      if(ride.sinceLand>=.565)assert.equal(rise.length(),0)
      else {
        peak.max(rise)
        assert.ok(Math.max(Math.abs(rise.x),Math.abs(rise.y))<.03)
      }
    }
    assert.ok(peak.x>.012 && peak.y>peak.x)
    pose({})
    assert.equal(rise.length(),0)
    if(phone&&!software){
      const pos=deck.geometry.attributes.position
      for(let i=deck.material.defines.BOOT_START;i<pos.count;i++)
        assert.ok(Math.abs(pos.getX(i))<=.44)
    }
  }
})

test('phone fabric palette reproduces the CPU cloth including rebound normals',t=>{
  const ref=createRider(T,false,null,true)
  const gpu=createRider(T,false,null,true,true)
  const cloth=r=>meshes(r.root).filter(m=>m.isSkinnedMesh)
  const a=cloth(ref), b=cloth(gpu)
  // Mesh creation can already mark computed normals for their initial upload.
  const initial=b.map(({geometry:{attributes:g}})=>[g.position.version,g.normal.version])
  const shader=clothProgram(b[0])
  const palette=shader.uniforms.fabricSectors.value
  assert.equal(palette.length,88*4)
  assert.match(shader.vertexShader,/transformed\+=fabricPush.xyz\*movement.xyx/)
  assert.match(shader.vertexShader,/localFabric = transformed/)
  assert.equal(b.length,9)
  const run=new Ride(exhibition())
  let maxPosition=0,maxNormal=0,travel=0
  for(const dt of [1,3,1.3,.63,.2,.16,.06,.016,.05,.06,.03,.15,.15,.15,.15,.15,.15]){
    run.advance(dt)
    for(const r of [ref,gpu]){
      r.root.position.set(run.lane,run.y,-run.distance)
      r.root.rotation.x=-run.worldPitch
      r.pose(run)
    }
    for(let m=0;m<b.length;m++){
      const {position,normal,fabricPush:P,fabricBend:B}=b[m].geometry.attributes
      const dst=a[m].geometry.attributes
      assert.equal(position.version,initial[m][0])
      assert.equal(normal.version,initial[m][1])
      assert.equal(b[m].material,b[0].material)
      for(let i=0;i<position.count;i++){
        const j=P.getW(i)*4
        const dr=palette[j+2],dy=palette[j+3],k=B.getX(i)
        const push=palette[j]+k*dr,rise=palette[j+1]+k*dy
        const x=P.getX(i),z=P.getZ(i),ny=normal.getY(i),nr=B.getZ(i)
        const turn=(nr*dr+ny*dy)*B.getW(i)
        travel=Math.max(travel,Math.abs(push*P.getY(i)))
        maxPosition=Math.max(maxPosition,
          Math.abs(position.getX(i)+x*push-dst.position.getX(i)),
          Math.abs(position.getY(i)+P.getY(i)*rise-dst.position.getY(i)),
          Math.abs(position.getZ(i)+z*push-dst.position.getZ(i)))
        maxNormal=Math.max(maxNormal,
          Math.abs(normal.getX(i)-z*turn-dst.normal.getX(i)),
          Math.abs(ny-B.getY(i)*(nr*push+ny*rise)-dst.normal.getY(i)),
          Math.abs(normal.getZ(i)+x*turn-dst.normal.getZ(i)))
      }
    }
  }
  assert.ok(travel>.004)
  t.diagnostic('float buffer vs CPU maximum errors '+maxPosition+' m, '+maxNormal+' normal')
  assert.ok(maxPosition<1e-6&&maxNormal<1e-6)
})
