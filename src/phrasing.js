// Gentle intonation by continuously varying read speed on stable vowels.
// No oscillator bank, pitch grid quantisation or re-triggering at note edges.
(() => {
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const smooth=z=>(z=clamp(z,0,1),z*z*(3-2*z));
  function retune(input,rate,{notes,frames,correction}) {
    const step=rate/100, shift=new Float32Array(frames.length+2);

    for(const note of notes) {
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
    const motion=new Float64Array(shift.length);
    let offset=0, cents=0;
    for(let i=0;i<shift.length-1;i++){
      cents+=.52*(shift[i]-cents);
      // Catch up between notes. Keep the offset small on long unbroken vowels.
      const voiced=frames[i]?.midi!=null;
      offset+=step*(2**(cents/1200)-1);
      offset*=voiced?.991:.875;
      motion[i+1]=rate*.009*Math.tanh(offset/(rate*.009));
    }
    // Actual rate of the read head, including the catch-up between notes.
    // Preserve the original tuning control and expose no change to the lead.
    if(correction)for(let i=1;i<frames.length;i++)
      correction[i]=12*Math.log2(1+(motion[i+1]-motion[i-1])/(2*step));
    if(!input)return null;
    const result=new Float32Array(input.length);
    // Interpolate a differentiable time map and sample the original waveform
    // at fractional positions. Keep the endpoints and the sample count fixed.
    const cubic=(a,b,c,d,u)=>b+.5*u*(c-a+u*(2*a-5*b+4*c-d+u*(3*(b-c)+d-a)));
    for(let k=0;k<input.length;k++){
      const t=k/step,i=Math.floor(t);
      const delta=cubic(motion[i-1]||0,motion[i],motion[i+1],motion[i+2]??motion[i+1],t-i);
      const p=k+delta*smooth((input.length-k-1)/(rate*.145));
      const j=Math.floor(p);
      result[k]=j<1||j+2>=input.length?input[k]:cubic(input[j-1],input[j],input[j+1],input[j+2],p-j);
    }
    return result;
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
