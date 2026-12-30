import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {partition,skyWedge} from './visible.js'
import {forest} from './forest.js'

test('terrain culling keeps every possibly visible triangle in a single range',()=>{
  for(const columns of [1,4])for(const width of [3,13,22,39]){
    const geo=new T.PlaneGeometry(146,24,width-1,8)
    geo.rotateX(-Math.PI/2)
    const p=geo.attributes.position,index=geo.index.array
    for(let j=0;j<p.count;j++)p.setY(j,.2*p.getZ(j)+Math.sin(p.getX(j)))
    const original=index.slice()
    const choose=partition(geo,width,columns)
    const triangles=array=>{
      const set=[]
      for(let i=0;i<array.length;i+=3)set.push(array.slice(i,i+3).join(','))
      return set.sort()
    }
    assert.deepEqual(triangles(index),triangles(original))
    const camera=new T.PerspectiveCamera(46,.46,.09,182)
    const frustum=new T.Frustum(), matrix=new T.Matrix4()
    const point=new T.Vector3(),bounds=new T.Box3()
    let partial=0,hidden=0
    for(let j=0;j<24;j++){
      camera.position.set(7,j===0?25:3,-3)
      camera.lookAt(7+14*Math.sin(j*.46),j===0?45:-2,-3+14*Math.cos(j*.46))
      camera.updateMatrixWorld()
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
      const drawn=choose(frustum)
      const {start,count}=geo.drawRange
      if(!drawn)hidden++
      if(drawn&&count<index.length)partial++
      assert.ok(!drawn||start%6===0&&count%6===0&&count+start<=index.length)
      for(let i=0;i<index.length;i+=3){
        if(drawn&&i>=start&&i<start+count)continue
        bounds.makeEmpty()
        for(let n=i;n<i+3;n++)bounds.expandByPoint(point.fromBufferAttribute(p,index[n]))
        assert.ok(!frustum.intersectsBox(bounds))
      }
    }
    if(width>12)assert.ok(partial>0&&hidden>0)
  }
})

test('sky draw spans the visible rays through roll, off-axis shots, seam and poles',()=>{
  for(const [cols,rows] of [[48,20],[64,28]]) {
    const g=new T.SphereGeometry(1,cols,rows), select=skyWedge(g)
    const camera=new T.PerspectiveCamera(51,1,.09,182)
    const ray=new T.Vector3()
    let narrow=0,seam=false
    const stride=(rows-1)*6
    for(let j=0;j<90;j++) {
      const w=j%3===0?844:390,h=w===390?844:390
      camera.setViewOffset(w,h,.19*w*Math.sin(j),.14*h*Math.cos(j),w,h)
      camera.position.set(7,-30,-122)
      camera.rotation.set(j>86?1.54:.42*Math.sin(j),j*.4,.22*Math.cos(j),'YXZ')
      camera.updateMatrixWorld()
      select(camera)
      const {start,count}=g.drawRange
      assert.ok(start>=0&&count>0&&start+count<=g.index.count)
      if(count<cols*stride*.25)narrow++
      if(start+count>cols*stride)seam=true
      for(let y=-1;y<=1;y+=.125)for(let x=-1;x<=1;x+=.125) {
        ray.set(x,y,0).unproject(camera).sub(camera.position)
        const u=Math.atan2(ray.z,-ray.x)/(2*Math.PI)
        const bin=Math.floor((u+1)*cols)%cols
        assert.ok((bin+cols-start/stride)%cols<count/stride)
      }
      // The actual triangle order must agree with the longitude bins.
      const idx=g.index.array
      for(let i=start;i<start+count;i+=3) {
        const col=Math.min(idx[i]%(cols+1),idx[i+1]%(cols+1),idx[i+2]%(cols+1))
        assert.equal(col,Math.floor(i/stride)%cols)
      }
    }
    assert.ok(narrow>30&&seam)
  }
})

test('forest selection covers the rotated cards and restores every shadow caster',t=>{
  t.mock.method(T.TextureLoader.prototype,'load',()=>new T.Texture())
  for(const reduced of [true,false]) {
    const scene=new T.Scene(),selectors=[]
    forest(scene,()=>0,140,reduced,null,selectors)
    const camera=new T.PerspectiveCamera(50,.46,.09,182)
    const frustum=new T.Frustum(),matrix=new T.Matrix4(),point=new T.Vector3()
    let full=0,drawn=0
    for(let j=0;j<32;j++){
      camera.position.set(4*Math.sin(j),3,4-j*4.5)
      camera.rotation.set(.08*Math.cos(j),j*.71,.04,'YXZ')
      camera.updateMatrixWorld()
      frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
      for(const select of selectors)select(frustum)
      for(const m of scene.children) {
        const g=m.geometry, {position,trunk}=g.attributes
        const {start,count}=g.drawRange
        full+=g.index.count
        if(m.visible)drawn+=Math.min(g.index.count,count)
        for(let i=0;i<g.index.count;i++) {
          if(m.visible&&i>=start&&i<start+count)continue
          const v=g.index.getX(i),x=trunk.getX(v),z=trunk.getY(v)
          const dx=camera.position.x-x,dz=camera.position.z-z,r=Math.hypot(dx,dz)
          const flank=trunk.getZ(v)/r,front=trunk.getW(v)/r
          point.set(x+dz*flank+dx*front,position.getY(v),z-dx*flank+dz*front)
          assert.ok(!frustum.containsPoint(point))
        }
      }
    }
    assert.ok(drawn<full*.4)
    for(const select of selectors)select(null)
    for(const m of scene.children) {
      assert.ok(m.visible&&m.castShadow)
      assert.equal(m.geometry.drawRange.start,0)
      assert.ok(m.geometry.drawRange.count>=m.geometry.index.count)
    }
  }
})
