// Compute once on the results screen. A slow interval must count at its
// full duration, so divide by elapsed time instead of averaging reciprocals.
export function frameStats(intervals) {
  const sorted=intervals.filter(ms=>ms>0 && Number.isFinite(ms)).sort((a,b)=>a-b);
  if(!sorted.length)return null;
  let elapsed=0,slow=0;
  for(const ms of sorted){
    elapsed+=ms;
    if(ms>20)slow++;
  }
  return {
    fps:1000*sorted.length/elapsed,
    p95:sorted[Math.ceil(sorted.length*.95)-1],
    slow
  };
}

// Only keep the short diagnostic window. No string formatting, storage
// or GPU queries during the six runs. The entry clock and the display
// timestamp run on separate schedules, so retain both intervals.
export function landingLog(){
  const rows=[],stride=10
  let peak=-1
  return {
    clear(){rows.length=0;peak=-1},
    add(ms,lap,fromTouch,elapsed,callback,width,stages){
      if(!(ms>0&&fromTouch>=-.35&&fromTouch<1.1))return
      if(fromTouch>=0&&fromTouch<.565&&(peak<0||ms>rows[peak+2]))peak=rows.length
      rows.push(lap,fromTouch*1000,ms,elapsed,callback,Math.max(0,elapsed-callback),
        stages.pose,stages.scene,stages.draw,width)
    },
    summary(){
      if(peak<0)return '未采集到落地帧'
      const [lap,at,ms,elapsed,callback,outside,pose,scene,draw,width]=rows.slice(peak,peak+stride)
      return '第 '+lap+' 局　触雪后 +'+at.toFixed(1)+' ms　'+width+' px\n'+
        '最长间隔 '+ms.toFixed(1)+' ms　实际回调间隔 '+elapsed.toFixed(1)+' ms\n'+
        '回调内 '+callback.toFixed(1)+' ms　回调外 '+outside.toFixed(1)+' ms\n'+
        '姿态 '+pose.toFixed(1)+'　雪景 '+scene.toFixed(1)+'　绘制 '+draw.toFixed(1)+' ms'
    },
    csv(){
      const lines=['局,距触雪_ms,刷新间隔_ms,回调起点间隔_ms,回调内_ms,回调外_ms,姿态与布料_ms,雪景_ms,绘制提交_ms,画布宽_px']
      for(let i=0;i<rows.length;i+=stride)
        lines.push(rows.slice(i,i+stride).map((v,j)=>j===0||j===9?v:v.toFixed(2)).join(','))
      return lines.join('\n')
    }
  }
}

// Attribute the full rAF interval to the frame that was actually submitted
// at its beginning, even when the next callback crosses a phase boundary.
export function runPhases() {
  const glide=[],flight=[],landing=[],catchFrames=[],rebound=[];
  let worst=0,offset=0,callback=0;
  return {
    add(ms,grounded,sinceLand,callbackMs=0){
      if(!(ms>0&&Number.isFinite(ms)))return;
      if(!grounded){flight.push(ms);return}
      if(!(sinceLand>=0&&sinceLand<.565)){glide.push(ms);return}
      landing.push(ms);
      (sinceLand<.18?catchFrames:rebound).push(ms);
      if(ms>worst){worst=ms;offset=1000*sinceLand;callback=callbackMs}
    },
    get landingCount(){return landing.length},
    get worst(){return worst},
    detail(){return {early:frameStats(catchFrames),late:frameStats(rebound),offset,callback}},
    clear(){
      glide.length=flight.length=landing.length=catchFrames.length=rebound.length=0;
      worst=offset=callback=0;
    },
    stats(){return [glide,flight,landing].map(frameStats)}
  };
}
