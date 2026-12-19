// Pitch-synchronous correction on voiced regions only. The clock stays fixed.
(() => {
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const smooth=z=>(z=clamp(z,0,1),z*z*(3-2*z));
  function retune(input,rate,analysis,reference=input) {
    const {notes,guide,frames,correction}=analysis;
    const shift=new Float32Array(frames.length);

    // Correct toward the same note centres Bloom used to choose intervals.
    for(const note of guide||notes) {
      const duration=note.end-note.start;
      if(duration<.15)continue;
      const from=Math.ceil((note.start+.035)*100);
      const to=Math.min(frames.length,Math.floor((note.end-.022)*100));
      const values=[];
      for(let i=from;i<to;i++){
        const m=frames[i].midi;
        if(m!=null&&Math.abs(m-note.midi)<.75)values.push(100*(note.midi-m));
      }
      if(values.length<Math.max(7,(to-from)*.58))continue;
      values.sort((a,b)=>a-b);
      const median=values[values.length>>1];
      const spread=values[Math.floor(values.length*.75)]-values[Math.floor(values.length*.25)];
      const confidence=smooth((84-spread)/45)*smooth((duration-.15)/.1);
      // Only correct a consistent offset. Leave a small amount of natural drift.
      const cents=clamp(median,-34,34)*.76*confidence*smooth((Math.abs(median)-3)/10);
      for(let i=from;i<to;i++){
        const f=frames[i];
        if(f.midi==null)continue;
        const stable=smooth((1.05-Math.abs(f.midi-note.midi))/.5);
        shift[i]=cents*stable*smooth((i-from+1)/4)*smooth((to-i)/4);
      }
    }
    // No realignment of the backing tracks on the unvoiced parts.
    // Leave the clipped release and the first instant of a word uncorrected.
    for(let i=0;i<frames.length;i++){
      const f=frames[i],left=frames[i-1],right=frames[i+1];
      const voiced=f.midi!=null && left?.midi!=null && right?.midi!=null;
      const certainty=smooth(((f.confidence??1)-.68)/.20);
      const tail=smooth(((frames.length-i)/100-.14)/.16);
      shift[i]=voiced ? shift[i]*certainty*tail : 0;
    }
    // Use exactly the same decision on a cached re-render without audio.
    // Make negligible corrections a no-op when a whole-cycle adjustment
    // would change their size too much.
    let first=0;
    for(let end=0;end<=frames.length;end++){
      if(frames[end]?.midi!=null)continue;
      let phase=0, mass=0;
      for(let i=first;i<end;i++){
        const cycles=4.4*2**((frames[i].midi-69)/12);
        const d=cycles*(2**(shift[i]/1200)-1);
        phase+=d;
        mass+=Math.abs(d);
      }
      const bias=mass?(Math.round(phase)-phase)/mass:0;
      for(let i=first;i<end;i++){
        const d=2**(shift[i]/1200)-1;
        shift[i]=mass<.55 || Math.abs(bias)>.32 ? 0 :
          1200*Math.log2(1+d+Math.abs(d)*bias);
      }
      first=end+1;
    }
    // The score is expressed in semitones, while shift is stored in cents.
    if(correction)for(let i=0;i<frames.length;i++)correction[i]=shift[i]/100;
    return input ? HarmonyVoice.shiftLead(input,rate,analysis,shift,reference) : null;
  }

  // Follow the singer's local dynamics over each line, separating breaths
  // from tiny breaks such as a dental consonant. Build one slow envelope
  // for each harmony instead of copying every syllable's attack.
  function dynamics({notes,frames,levels},index) {
    const lines=[];
    for(const n of notes){
      const line=lines.at(-1);
      if(!line||n.start-line.end>.225)lines.push({start:n.start,end:n.end,notes:[n]});
      else {line.end=n.end;line.notes.push(n);}
    }
    const ref=levels[Math.floor(levels.length*.74)]||.1;
    const high=notes.map(n=>n.midi).sort((a,b)=>a-b)[Math.floor(notes.length*.75)];
    const points=[];
    let n=0;
    for(let i=0;i<frames.length;i+=5){
      const t=frames[i].t;
      while(n<lines.length-1 && t>(lines[n].end+lines[n+1].start)/2)n++;
      const {start,end,notes:lineNotes}=lines[n];
      const phase=clamp((t-start)/(end-start),0,1);
      let energy=0,count=0;
      for(let j=Math.max(0,i-14);j<Math.min(frames.length,i+15);j++){
        if(frames[j].midi!=null){energy+=frames[j].rms**2;count++;}
      }
      const loud=clamp(Math.sqrt(energy/Math.max(1,count))/ref,0,1.2);
      const swell=Math.sin(Math.PI*phase);
      const note=lineNotes.find(p=>t>=p.start && t<p.end);
      const lift=note&&note.midi>=high&&note.end-note.start>.38 ? smooth((t-note.start)/.22)*smooth((note.end-t)/.14):0;
      const late=smooth((t-start)/(.32+index*.055));
      const body=.63+.12*swell+.12*late+.14*loud;
      const color=(.8+.25*late)*(1+.26*lift+.07*phase);
      const blend=index===0?1:index===1?.85+.17*late:index===2?1:color;
      const release=.70+.30*smooth((end-t)/.18);
      // If the file ends mid-vowel, give the singers a gentle shared cutoff.
      const remaining=frames.length/100-t;
      const clipped=frames.length/100-notes.at(-1).end<.095;
      const tail=clipped?smooth(remaining/Math.min(.19,frames.length*.0026)):1;
      const lead=1+.045*swell-.055*lift;
      // Leave headroom around the stressed syllable. A different part can
      // swell into the release without covering the singer's next attack.
      const focus=[0,.42,.32,.64,.78,.69][index];
      const swellAt=Math.exp(-(((phase-focus)/.27)**2));
      const recess=1-.18*smooth((loud-.62)/.48);
      const support=[1,.79,.87,.86,.71,.79][index]*(.89+.23*swellAt)*recess;
      points.push([t,(index===0?lead:body*blend*release*support)*tail]);
    }
    return points;
  }
  globalThis.HarmonyPhrasing={retune,dynamics};
})();
