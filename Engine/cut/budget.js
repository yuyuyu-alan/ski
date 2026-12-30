// rAF is the observable delivery cadence under WKWebView. Wait for several
// missed deadlines before shrinking buffers. Recover much more slowly, and
// keep the cap learned in a run for the next run instead of hunting.
export function frameBudget(software=false,mobile=false) {
  let step=software?2:0, age=0, slow=0, excess=0, clean=0, best=0, sinceChange=0
  // Only permit a last-resort step after sustained misses at the
  // ordinary quality floor. A 30 Hz callback cap cannot be fixed by
  // lowering resolution, so require some genuinely faster intervals.
  const scales=[1,.89,.79,.7,.63,.56]
  let delayed=0, responsive=0, streak=0
  function reset(){
    age=slow=excess=clean=delayed=responsive=streak=0
  }
  // Measure the last catch at the resolution used for it. On a later run
  // with the same or higher quality, reserve one tier before the powder
  // burst if there were both fast callbacks and sustained misses. Hold the
  // backing store steady through compression and the first rebound.
  let target=0, applied=false, misses=0,fast=0,earlyMisses=0,previous=null
  function sample(ms,fromTouch=null){
    const before=previous
    previous=fromTouch
    const track=mobile&&fromTouch!==null
    if(!track||before===null||fromTouch<before){
      applied=false
      misses=fast=earlyMisses=0
    }
    if(!(ms>0)||ms>250)return false
    if(track){
      if(!applied&&fromTouch>=-.46&&fromTouch<-.21){
        applied=true
        if(step<target){
          step++
          sinceChange=0
          reset()
          return true
        }
      }
      // Use the phase of the frame which started the measured interval.
      if(before!==null&&before>=0&&before<.565&&fromTouch>=before){
        if(ms>20){
          misses++
          if(before<.18)earlyMisses++
        }
        if(ms<19)fast++
        if(fromTouch>=.565&&misses+fast>=12){
          // Two misses in the first ten frames can be hidden by a clean
          // rebound. Use the existing emergency tier only if the display
          // also proved it can deliver genuinely fast callbacks.
          if(earlyMisses>=2&&fast>=6)target=Math.min(5,step+1)
          else if(misses>=3&&fast>=6)target=Math.min(4,step+1)
          else if(!misses)target=0
        }
      }
      if(fromTouch>=-.21&&fromTouch<=.65)return false
    }
    ++age; ++sinceChange
    if(ms>20)++slow
    excess+=Math.max(0,Math.min(ms,50)-17)
    if(ms<18.8)++clean
    else clean=0
    if(step===4&&(mobile||software)){
      if(ms>24)delayed++
      if(ms<19)responsive++
      if(++streak>=60){
        if(delayed>=24&&responsive>=8){
          step++
          sinceChange=0
          reset()
          return true
        }
        streak=delayed=responsive=0
      }
    }
    if(age>=12 && (slow>=3 || excess>60 && slow>=2) && step<4){
      // Avoid immediately re-entering the level that just failed.
      if(sinceChange<55)best=Math.max(best,step+1)
      step++
      sinceChange=0
      reset()
      return true
    }
    if(age===24)age=excess=slow=0
    if(clean>=165 && step>best && !(track&&applied&&fromTouch<.65)){
      step--
      sinceChange=0
      reset()
      return true
    }
    return false
  }
  function ratio(w,h,dpr,cover){
    const cap=software?315000:mobile?880000:1450000
    if(cover&&!mobile)return Math.min(2.25,Math.sqrt(2000000/(w*h)))
    // The menu and first race on a phone share the same backing buffer.
    return Math.min(dpr||1,mobile?1.65:2,Math.sqrt(cap/(w*h)))*scales[step]
  }
  return {sample,reset,ratio}
}

// On a 120 Hz phone one paint every other refresh still gives the full
// 60 Hz target. Only engage after a sustained string of 120 Hz callbacks.
// A 60/90 Hz screen, a single short callback or a dropped refresh never
// waits for another slot. The caller retains elapsed time between paints.
export function phoneCadence(touch) {
  let last=null,rapid=0,gaps=0
  return {
    reset(){last=null;rapid=gaps=0},
    due(now,painted) {
      if(!touch)return true
      const dt=last===null?0:now-last
      last=now
      const fast=dt>7.1&&dt<9.6
      if(fast){
        rapid=Math.min(6,rapid+1)
        gaps=0
      }else if(rapid===6&&dt>=14&&dt<27&&gaps<2){
        // A 120 Hz display occasionally delivers two refreshes together.
        // Paint immediately, then keep pairing subsequent 8 ms callbacks.
        // Forget the mode on a persistent switch or a 90 Hz interval.
        gaps++
      }else{
        rapid=gaps=0
      }
      return rapid<6||painted===null||now-painted>=12
    }
  }
}
