// Loop filtered noise, not a recorded soundtrack. The two moving filters
// follow actual edge pressure and speed, including slow-motion playback.
export function ambience(){
  let ctx,master,wind,edge,cut,enabled=true;
  function start(){
    if(!enabled)return;
    try {
      if(!ctx){
        ctx=new AudioContext();
        master=ctx.createGain();master.gain.value=0;master.connect(ctx.destination);
        const noise=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);
        const data=noise.getChannelData(0);
        for(let j=0;j<data.length;j++)data[j]=2*Math.random()-1;
        function band(freq,q) {
          const src=ctx.createBufferSource(),gain=ctx.createGain(),filter=ctx.createBiquadFilter();
          src.buffer=noise;src.loop=true;
          filter.type='bandpass';filter.frequency.value=freq;filter.Q.value=q;
          gain.gain.value=0;
          src.connect(filter).connect(gain).connect(master);
          src.start(0,Math.random());
          return {gain:gain.gain,freq:filter.frequency};
        }
        wind=band(225,.54);edge=band(1370,.93);cut=band(105,.62);
      }
      ctx.resume().catch(()=>{});
      master.gain.setTargetAtTime(.46,ctx.currentTime,.08);
    }catch{enabled=false}
  }
  function stop(){if(master)master.gain.setTargetAtTime(0,ctx.currentTime,.03)}
  function update(r,rate) {
    if(!ctx||!enabled||!wind)return;
    const t=ctx.currentTime;
    wind.gain.setTargetAtTime(.4+.09*r.air,t,.09);
    wind.freq.setTargetAtTime((r.speed*17+32*r.flip)*rate,t,.09);
    edge.gain.setTargetAtTime(r.grounded?.086+.24*Math.abs(r.lean)+r.impact*.23:0,t,.045);
    edge.freq.setTargetAtTime((1040+530*Math.abs(r.lean)+120*Math.sin(18*r.time))*rate,t,.046);
    cut.gain.setTargetAtTime(r.impact*1.65+.17*r.pop+.44*r.stumble,t,.025);
  }
  return {start,stop,update,toggle(active){enabled=!enabled;if(enabled&&active)start();else stop();return enabled}};
}
