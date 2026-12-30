import baked from './gloves.json' with {type:'json'}

// One right glove in tenths of a millimetre. Reflect in wrist space for
// the opposite hand and reverse winding to keep the outer normals outward.
const colors = [
  0x202633, 0x10131a, 0x343e52, 0x12253c, 0x414f68,
  0x0d1626, 0xff6020, 0xeee8d8, 0x293753
]

// Coarsen only the low-power mesh. Keep palm and finger silhouette,
// but combine sub-pixel creases on each side of a padded finger.
function coarsen() {
  const {points:p,faces:f}=baked
  const points=[], faces=[], codes=new Map(), ids=[]
  for(let i=0;i<p.length;i+=5) {
    const code=((Math.round(p[i]/131)+8)*32+(Math.round(p[i+1]/139)+18))*32+Math.round(p[i+2]/115)
    if(!codes.has(code)) {
      codes.set(code,points.length/5)
      points.push(p[i],p[i+1],p[i+2],p[i+3],p[i+4])
    }
    ids.push(codes.get(code))
  }
  for(let i=0;i<f.length;i+=3) {
    const a=ids[f[i]],b=ids[f[i+1]],c=ids[f[i+2]]
    if(a!==b&&a!==c&&b!==c)faces.push(a,b,c)
  }
  return {points,faces}
}
let proxy
export function glove(side, vertex, triangle, reduced=false) {
  const {points, faces}=reduced?(proxy??=coarsen()):baked
  const indices=[]
  for(let i=0;i<points.length;i+=5) {
    indices.push(vertex(
      side*points[i]*.0001, points[i+1]*.0001, points[i+2]*.0001,
      colors[points[i+3]], points[i+4]/100
    ))
  }
  for(let i=0;i<faces.length;i+=3) {
    const a=indices[faces[i]], b=indices[faces[i+1]], c=indices[faces[i+2]]
    if(side>0) triangle(a,b,c)
    else triangle(a,c,b)
  }
}
