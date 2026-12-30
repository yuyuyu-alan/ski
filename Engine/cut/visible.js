import {Box3,BufferAttribute,Matrix4,Vector3} from 'three'

// A camera-centred sky sphere only needs the wedge between its extreme
// horizontal view rays. Keep the exact curved surface and interpolants.
// Repeat the longitude order across the UV seam to retain one draw call.
export function skyWedge(g) {
  const columns=g.parameters.widthSegments, rows=g.parameters.heightSegments
  const stride=(rows-1)*6, src=g.index.array, total=src.length
  const order=new src.constructor(2*total), offsets=new Uint32Array(columns)
  for(let i=0;i<total;i+=3) {
    const col=Math.min(src[i]%(columns+1),src[i+1]%(columns+1),src[i+2]%(columns+1))
    const start=col*stride+offsets[col]
    order[start]=src[i];order[start+1]=src[i+1];order[start+2]=src[i+2]
    offsets[col]+=3
  }
  order.set(order.subarray(0,total),total)
  g.setIndex(new BufferAttribute(order,1))
  g.setDrawRange(0,total)
  const rays=new Matrix4(), units=columns/(2*Math.PI)
  return camera=>{
    // The four corner rays bound a convex cone. Include the off-axis
    // projection and roll used for the portrait cover and replay.
    const m=rays.copy(camera.matrixWorld).setPosition(0,0,0)
      .multiply(camera.projectionMatrixInverse).elements
    const x=-m[12],z=m[14], centre=Math.atan2(z,x)*units
    let left=0,right=0
    for(let i=-1;i<=1;i+=2)for(let j=-1;j<=1;j+=2) {
      const u=x-i*m[0]-j*m[4], v=z+i*m[2]+j*m[6]
      const dot=u*x+v*z
      if(dot<=0) {g.setDrawRange(0,total);return} // view may include a pole
      const delta=Math.atan2(x*v-z*u,dot)*units
      left=Math.min(left,delta);right=Math.max(right,delta)
    }
    const first=Math.floor(centre+left-.001),last=Math.ceil(centre+right+.001)
    g.setDrawRange(((first+columns)%columns)*stride,Math.min(columns,last-first)*stride)
  }
}

// Terrain rows span both flanks of the mountain. Reorder whole cells into
// strips, retaining the exact winding and normals of the original triangles.
export function partition(g,width,columns=4){
  const position=g.attributes.position,index=g.index.array
  const rows=position.count/width-1
  const src=index.slice(),point=new Vector3(),bins=[]
  let offset=0
  for(let x=0;x<width-1;x+=columns) {
    const end=Math.min(width-1,x+columns),bounds=new Box3(),start=offset
    for(let j=0;j<=rows;j++){
      for(let k=x;k<=end;k++)bounds.expandByPoint(point.fromBufferAttribute(position,j*width+k))
      if(j===rows)break
      const first=(j*(width-1)+x)*6,count=(end-x)*6
      index.set(src.subarray(first,first+count),offset)
      offset+=count
    }
    bins.push({bounds:bounds.expandByScalar(.005),start,end:offset})
  }
  return visibleRange(g,bins)
}

// A two-level search skips groups of off-screen trees or terrain strips.
// Leave any gaps within the range intact to retain one draw per batch.
export function visibleRange(g,bins) {
  const groups=[],size=6
  for(let i=0;i<bins.length;i++) {
    if(i%size===0)groups.push(new Box3())
    groups[groups.length-1].union(bins[i].bounds)
  }
  return frustum=>{
    let a=0,b=groups.length-1
    while(a<=b&&!frustum.intersectsBox(groups[a]))a++
    if(a>b)return false
    while(b>a&&!frustum.intersectsBox(groups[b]))b--
    let lo=a*size,hi=Math.min(bins.length,(b+1)*size)-1
    while(lo<=hi&&!frustum.intersectsBox(bins[lo].bounds))lo++
    if(lo>hi)return false
    while(hi>lo&&!frustum.intersectsBox(bins[hi].bounds))hi--
    g.setDrawRange(bins[lo].start,bins[hi].end-bins[lo].start)
    return true
  }
}
