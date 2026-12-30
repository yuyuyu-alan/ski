import profiles from './profile.json' with {type:'json'}

const {PI,cos,sin,min,max,abs} = Math
const TWO=2*PI
const clamp=t=>min(1,max(0,t))
const smooth=t=>clamp(t)**2*(3-2*clamp(t))
const cap=(t,width)=>smooth(t/width)
const blend=(a,b,f)=>a+(b-a)*f

// The same scan stations on both sides of every cut keep the wrinkles
// continuous. The overlapping ends tuck inside the next panel at the bend.
const pieces={
  shell: [0,56,-.096,.491],
  thigh: [34,72,-.036,.431],
  shin: [0,38,-.007,.366],
  upper: [23,56,-.041,.36],
  lower: [0,29,.005,.275]
}

export function suit({vertex,quad,triangle,reduced,compact,orange,cream,red,ink,blue}) {
  function build(piece,side=0) {
    const body=piece==='shell', leg=piece==='thigh'||piece==='shin', arm=!body&&!leg
    const table=profiles[body?'shell':(side<0?'left':'right')+(leg?'Leg':'Arm')]
    const [start,stop,lo,hi]=pieces[piece]
    const segments=(table[0].length-2)/2
    const stride=reduced?2:1, count=segments/stride
    const rings=[]
    // Add the insulation allowance after undoing the mannequin's stance.
    function point(i,k) {
      const row=table[i], a=TWO*k/segments, u=sin(a), v=cos(a)
      const t=(i-start)/(stop-start)
      const h=blend(lo,hi,t)
      let y=h,r=(1+row[2+k]/250),shade=1+row[2+segments+k]/105
      let w=row[0]*.001,d=row[1]*.001,offset=0
      // Bias cloth outwards at the lower hem, gather the sleeve near
      // the wrist and cut the trouser cuff to fit around the bindings.
      if(body){
        const hem=1-smooth((h+.1)/.135)
        const collar=smooth((h-.399)/.095)
        offset=.014*hem
        w+=.025+.019*hem+.018*smooth((h-.15)/.165)
        d+=.012+.019*hem-.004*collar
        r*=1-.166*collar
        // Let the shell ride up over both thighs as the rider crouches.
        const lap=smooth((.168-h)/.268)
        y+=(.021*abs(u)+.116*smooth((-v+.22)*1.5))*lap
        r+=.069*lap
        y+=.078*(abs(u)-.51)*max(0,1-abs(h-.27)*5)
        shade*=1-.47*collar-.28*(1-smooth((t-.012)*26))
        // Contact occlusion under sleeves, raised collar and taped seams.
        shade*=1-.38*max(0,(abs(u)-.75)*4)*smooth(h*4)
        shade*=1-.23*max(0,-v)**20
      } else if(arm) {
        const upper=piece==='upper'
        w+=.019;d+=.012
        const capY=upper?smooth((h-.283)/.077):smooth((h-.23)/.047)
        r*=1-.49*capY
        if(upper)r*=(.87+.13*cap(t,.095))*(1+.11*smooth((t-.5)/.24))
        if(!upper)r*=.94+.06*cap(t,.11)
        shade*=1-.27*max(0,-side*u)*smooth(t)
      } else {
        const thigh=piece==='thigh'
        w+=.016;d+=.008
        r*=1-(thigh?.28:.34)*smooth((t-.9)/.1)
        if(thigh) {
          r*=.77+.23*cap(t,.10)
          r*=1-.225*smooth((t-.61)/.39)
        }
        shade*=1-.27*max(0,-side*u)-.35*(thigh?smooth((t-.65)*3):1-cap(t,.18))
      }
      // Relax isolated depth spikes on the scan's occluded inner edges.
      y+=.0026*sin(2*a+21*h)+.002*sin(4*a-17*h)+.0018*cos(7*a+11*h)
      return [w*u*r,y,d*v*r+offset,shade]
    }
    function fabric(i) {
      const h=blend(lo,hi,(i-start)/(stop-start))
      if(body) {
        if(i<=1)return ink
        if(i===2)return red
        if(i===32||i===37)return 0x2b3032
        if(i>32&&i<37)return cream
        if(i>=51)return red
        return orange
      }
      if(piece==='upper'){
        if(i===38||i===43)return ink
        if(i>38&&i<43)return cream
      }
      if(piece==='lower'){
        if(i<=2)return ink
        if(i<=5)return red
      }
      if(piece==='shin'&&h<.045)return ink
      return leg?blue:orange
    }
    function ring(i,c) {
      const samples=rings[i]??=Array.from({length:count},(_,k)=>point(i,k*stride))
      let first
      for(const [x,y,z,shade] of samples) {
        const id=vertex(x,y,z,c,shade)
        first??=id
      }
      return first
    }
    let last,prev,lastRow=start
    function connect(a,b) {
      for(let j=0;j<count;j++) {
        const k=(j+1)%count
        quad(a+j,a+k,b+k,b+j)
      }
    }
    function end(i,c,top) {
      const center=vertex(0,(top?hi+.005:lo-.005),0,c,.69)
      const first=ring(i,c)
      for(let j=0;j<count;j++) {
        const a=first+j,b=first+(j+1)%count
        if(top)triangle(a,b,center)
        else triangle(b,a,center)
      }
    }
    end(start,fabric(start+1),false)
    for(let i=start+1;i<=stop;i++) {
      const c=fabric(i)
      if((reduced||(compact&&!body))&&i<stop&&i%2&&fabric(i+1)===c)continue
      if(c!==prev)last=ring(lastRow,c)
      const next=ring(i,c)
      connect(last,next)
      prev=c;last=next;lastRow=i
    }
    end(stop,prev,true)
    // Barycentric location on a ring for panel-bound pockets and closures.
    return (i,fraction,lift=.002)=>{
      const k=(fraction+1)*count,j=Math.floor(k)
      const a=rings[i]||rings[i-1]||rings[i+1]
      const p=a[j%count],q=a[(j+1)%count]
      return [blend(p[0],q[0],k-j)+lift*sin(TWO*fraction),
              blend(p[1],q[1],k-j),
              blend(p[2],q[2],k-j)+lift*cos(TWO*fraction)]
    }
  }
  return build
}
