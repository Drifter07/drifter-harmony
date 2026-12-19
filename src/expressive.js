// A second, phrase-led arrangement. Reuse the stable key and harmonic rhythm
// of the basic arrangement, but score backing lines independently of its notes.
(() => {
  'use strict';
  const pc=n=>((n%12)+12)%12;
  const duration=n=>n.end-n.start;
  const choose=(items,cost)=>items.reduce((a,b)=>cost(a)<=cost(b)?a:b);
  function put(part,start,end,midi) {
    if(end<=start)return;
    const prev=part[part.length-1];
    if(prev && midi===prev.midi && start-prev.end<.035)prev.end=end;
    else part.push({start,end,midi});
  }
  // Re-evaluate only strings of sustained notes near a rounding boundary.
  // A shared tuning offset explains real intervals without moving the lead.
  function guide({notes,frames},key) {
    const root=Number(key.split(':')[0]);
    const scale=(key.endsWith('min')?[0,2,3,5,7,8,10]:[0,2,4,5,7,9,11]);
    const inKey=m=>scale.includes(pc(m-root));
    const mids=notes.map(n=>{
      if(duration(n)<.32)return;
      const v=frames.slice(Math.ceil((n.start+.04)*100),Math.floor((n.end-.04)*100))
        .filter(f=>f.confidence>.8 && f.midi!=null).map(f=>f.midi).sort((a,b)=>a-b);
      if(v.length>=duration(n)*53 && v[Math.floor(.75*v.length)]-v[Math.floor(.25*v.length)]<.55)return v[v.length>>1];
    });
    // Estimate local tuning from nearby, settled in-key notes. A note
    // just across a rounding boundary is weak evidence for a new chord.
    // Leave centred chromatic notes and the original F0 frames intact.
    const result=notes.map((n,i)=>{
      const center=mids[i];
      if(center==null || inKey(n.midi) || Math.abs(center-n.midi)<.35)return n;
      const offsets=[];
      for(let j=Math.max(0,i-6);j<=Math.min(i+6,notes.length-1);j++){
        if(!inKey(notes[j].midi) || mids[j]==null || Math.abs(n.start-notes[j].start)>5)continue;
        const drift=mids[j]-notes[j].midi;
        if(Math.abs(drift)<.45)offsets.push(drift);
      }
      if(offsets.length<3)return n;
      const offset=offsets.sort((a,b)=>a-b)[offsets.length>>1];
      const midi=Math.round(center-offset);
      return inKey(midi) && Math.abs(midi-n.midi)===1 && Math.abs(center-midi)<.68 &&
        Math.abs(center-offset-midi)<.47 ? {...n,midi} : n;
    });
    for(let i=0;i+2<notes.length;i++){
      const q=mids.slice(i,i+3),line=notes.slice(i,i+3);
      if(q.some(v=>v==null)||line.slice(1).some((n,k)=>n.start-line[k].end>.1))continue;
      const d=q.map((v,k)=>v-line[k].midi);
      if(Math.max(...d)-Math.min(...d)<.64 || Math.min(...d.map(Math.abs))<.27)continue;
      const score=ms=>{
        const err=q.map((v,j)=>v-ms[j]);
        const spread=Math.max(...err)-Math.min(...err);
        return spread*3+ms.filter(m=>!inKey(m)).length*.45+Math.max(...err.map(Math.abs));
      };
      const choices=[line.map(n=>n.midi),q.map(Math.floor),q.map(Math.ceil)];
      const pick=choose(choices,score);
      if(score(pick)+.55>=score(choices[0])||pick.some((m,k)=>Math.abs(q[k]-m)>.68))continue;
      pick.forEach((m,k)=>{result[i+k]={...line[k],midi:m};});
      i+=2;
    }
    return result;
  }

  function colour(s,scale,leadEnd){
    const degree=scale.indexOf(s.root);
    const ninth=pc(s.root+2),seventh=scale[(degree+6)%7];
    if(degree<0 || duration(s)<.46)return;
    let extension,suffix;
    if(degree===0 && scale.includes(ninth) && leadEnd){
      extension=ninth;suffix='add9';
    }else if(degree===4 && duration(s)>.83 && pc(seventh-s.root)===10){
      extension=seventh;suffix='7';
    }else if(s.name.endsWith('m') && pc(seventh-s.root)===10){
      extension=seventh;suffix='7';
    }else if(degree===3 && duration(s)>.68 && pc(seventh-s.root)===11){
      if(pc(s.midi)===seventh && scale.includes(ninth)){
        extension=ninth;suffix='maj9';
      }else{extension=seventh;suffix='maj7';}
    }
    if(extension==null)return;
    if(s.tones.some(v=>[1,11].includes(pc(v-extension))))return;
    if([0,1,2,6,10,11].includes(pc(s.midi-extension)) && suffix!=='add9')return;
    return {extension,suffix};
  }

  // Sing a connected answer over the tail of a line. A short slide or
  // consonant is part of the word, not an instruction to re-attack it.
  function answer(s,part,pitches,tint,from){
    if(s.end<=from+.17 || duration(s)<.26)return;
    // Let a long vowel settle before answering it. A response is a short
    // phrase ending, not another singer doubling the entire held chord.
    const start=Math.max(from,s.start,duration(s)>1.6 ? s.end-1.1 : s.start);
    const last=part.at(-1);
    const connected=last && start-last.end<.24;
    const prior=connected ? last.midi:s.midi-4;
    const options=tint?[tint.extension,...s.tones]:s.tones;
    const choices=[];
    for(let m=Math.max(20,pitches[0]+1,s.midi-10);m<=Math.min(108,s.midi+8);m++){
      if(!options.includes(pc(m)) || pitches.includes(m))continue;
      if(connected && Math.abs(m-prior)>5)continue;
      // Never place a close second immediately above a low bass.
      if(pitches[0]<55 && m-pitches[0]<=2)continue;
      if(pitches.some(p=>[1,11].includes(pc(p-m))))continue;
      // Keep the ninth below a held final tonic, never a second
      // immediately beside the lead.
      const ninth=tint?.suffix==='add9' && s.midi-m===10 && duration(s)>=.75;
      if(!ninth && (s.midi===m || [1,2,6,10,11].includes(pc(s.midi-m))))continue;
      let cost=.24*Math.abs(m-prior)+.16*Math.abs(m-s.midi+3);
      if(pc(m)===tint?.extension)cost-=ninth?1.8:.93;
      choices.push({m,cost});
    }
    if(!choices.length)return;
    const {m,cost}=choose(choices,x=>x.cost);
    if(cost>6.4)return;
    put(part,start,s.end,m);
    if(pc(m)===tint?.extension)return {start,name:s.name+tint.suffix};
  }

  function ornament(n,part,pitches,scale,answers){
    if(duration(n)<.38 || (part.length && n.start-part.at(-1).end<1.05))return;
    // Stagger the two moving lines when a long note has room for both.
    const reply=answers.find(a=>a.end>n.start && a.start<n.end);
    if(reply && duration(n)>1.6){
      if(reply.start-n.start<.5)return;
      n={...n,end:reply.start-.06};
    }
    const occupied=[...pitches,...answers.filter(x=>x.end>n.start && x.start<n.end).map(x=>x.midi)];
    const safe=v=>v>n.midi+2 && v<=Math.min(n.midi+9,108) && scale.includes(pc(v)) &&
      ![6,11].includes(pc(v-n.midi)) && occupied.every(p=>p!==v && ![1,11].includes(pc(v-p)));
    const values=[3,4,5,7,8,9].map(d=>n.midi+d).filter(v=>safe(v)&&n.tones.includes(pc(v)));
    if(!values.length)return;
    const target=choose(values,x=>Math.abs(x-(part.at(-1)?.midi??(n.midi+5))));
    const step=[2,-2,1,-1].map(d=>target+d).find(safe);
    const len=Math.min(1.46,duration(n)),t=n.end-len;
    const pivot=t+len*(.46+.1*Math.sin(n.start));
    if(step==null){put(part,t,n.end,target);return;}
    put(part,t,pivot,target);
    put(part,pivot,pivot+Math.min(len*.23,.23),step);
    put(part,pivot+Math.min(len*.23,.23),n.end,target);
  }

  function arrange(notes,key='auto',frames){
    const {key:resolved,harmony,phrases}=HarmonyArrange.plan(notes,key,true,frames);
    const {scale}=harmony;
    const parts=[[],[],[],[],[]],chords=[];
    // Identify stable vowels, ornamental lead motion and repeated entries.
    // A rapid turn stays in the lead. The choir can hold or rest.
    const supports=n=>{
      if(!frames?.length)return 1;
      let total=0, voiced=0;
      const lo=Math.ceil(100*(n.start+.025)),hi=Math.floor(100*(n.end-.025));
      for(let j=lo;j<=hi;j++){
        total++;
        const f=frames[j];
        if(f?.midi!=null && f.confidence>=.72 && Math.abs(f.midi-n.midi)<.82)voiced++;
      }
      return total ? voiced/total : 0;
    };
    const addChord=(start,end,name)=>{
      const last=chords.at(-1);
      if(last && last.name===name && start-last.end<.24)last.end=end;
      else chords.push({start,end,name});
    };
    for(const {phrase:line,plan} of phrases){
      // Voice every note before tying repeats. A single inversion for an
      // entire word can leave a singer on the wrong side of a moving lead.
      const phrase=line.map((n,i)=>({...n,
        tones:plan[i].tones,root:plan[i].base,name:plan[i].name}));
      const start=line[0].start,d=line.at(-1).end-start;
      const delays=chords.length===0?[.29,.13,.2]:[.018,.059,.14];
      const entries=line.map(n=>n.start);
      const entrances=delays.map((f,j)=>{
        const time=start+Math.min(f*d,[1.06,.48,.73][j]);
        const onset=choose(entries,t=>Math.abs(t-time));
        return Math.abs(onset-time)<.23?onset:time;
      });
      const path=HarmonyArrange.voicing(line,plan,harmony,true);
      const echo=choose(entries,t=>Math.abs(t-(start+d-Math.min(d*.53,2.5))));
      const confidence=phrase.map(supports);
      const focus=choose(phrase,s=>-duration(s)-.11*(s.end-start)/d);
      const order=phrase.map((s,k)=>k).sort((a,b)=>
        Math.abs(phrase[a].start-focus.start)-Math.abs(phrase[b].start-focus.start));
      for(let k=0;k<phrase.length;k++){
        const s=phrase[k],ending=k===phrase.length-1;
        const pitches=path[k];
        const uncertain=confidence[k]<.46;
        const fast=duration(s)<.19;
        const isolated=phrase.length===1 && d<.39;
        const absent=s.tones.slice(0,2).every(v=>v!==pc(s.midi) && !pitches.some(p=>pc(p)===v));
        for(let j=0;j<3;j++){
          const last=parts[j].at(-1);
          const tied=last && last.midi===pitches[j] && s.start-last.end<.035;
          // Keep only a compatible common tone over a passing syllable.
          // Prefer a single answering line to an unrelated block chord.
          if(!tied && (isolated || uncertain || (fast && phrase.length>1)))continue;
          if(absent && !tied && j!==1)continue;
          if(!tied && j===2 && !ending && d>1.4 && s.start-start<Math.min(d*.26,.78))continue;
          const at=Math.max(entrances[j],s.start);
          // Do not drag in an entire chord when the lead leaps through it.
          if(s.end-at<.19 && k===0 && phrase.length>1)continue;
          if(s.end-at>=Math.min(.095,d*.1))put(parts[j],at,s.end,pitches[j]);
        }
        const tint=colour(s,scale,ending);
        const extension=!absent && !isolated && confidence[k]>=.62 && (ending || duration(s)>=.38)
          ? answer(s,parts[4],pitches,tint,echo) : null;
        // Reveal an extension at the entrance of the voice singing it.
        if(!extension)addChord(s.start,s.end,s.name);
        else{
          if(extension.start>s.start)addChord(s.start,extension.start,s.name);
          addChord(extension.start,s.end,extension.name);
        }
      }
      const seen=parts[3].length;
      for(const k of order){
        const s=phrase[k];
        const compatible=s.tones.includes(pc(s.midi)) && confidence[k]>=.72;
        if(compatible && s.end>entrances[2]+.38 && s.start>=start+Math.min(d*.27,.96))
          ornament(s,parts[3],path[k],scale,parts[4]);
        if(parts[3].length>seen)break;
      }
    }
    // Keep the six lanes, but never clone a note simply to fill an empty one.
    return {key:resolved,parts,chords};
  }
  // Align the 10 ms planning grid to the signal, then translate events
  // back. Digital padding must not choose a key by moving a 10 ms grid.
  // Keep the absolute analysis for DSP, waveform display and exports.
  function planningOffset(samples,rate,analysis){
    let peak=0;
    for(let i=0;i<samples.length;i++)peak=Math.max(peak,Math.abs(samples[i]));
    // Find the same edge with or without a low-level recording prefix.
    // A fixed fraction of the take's peak is independent of import gain.
    const threshold=peak*.005;
    let edge=0;
    while(edge<samples.length && Math.abs(samples[edge])<=threshold)edge++;
    if(!edge || edge===samples.length)return 0;
    // A very soft but voiced pickup takes precedence over the noise gate.
    if(analysis.notes[0]?.start+.035<edge/rate)return 0;
    // Use the actual beginning of a digital fade from silence, even if
    // the attack takes many milliseconds to reach the threshold.
    const quiet=Math.round(rate*.001);
    let zeros=0;
    for(let i=edge-1;i>=0;i--){
      zeros=samples[i]===0 ? zeros+1 : 0;
      if(zeros===quiet){
        const start=i+quiet;
        if(start+quiet<edge && Math.abs(samples[start])<peak*1e-5)return start-1;
        break;
      }
    }
    return edge;
  }
  function score(samples,rate,analysis,requested='auto',pair=null){
    if(pair?.guide)return pair;
    // A key or tuning change needs a new score, never a second pitch pass
    // on the same audio. Cache only the analysis when its grid differs.
    if(!analysis.planning){
      const offset=planningOffset(samples,rate,analysis);
      const aligned=offset ? HarmonyPitch.analyze(samples.subarray(offset),rate) : null;
      analysis.planning=aligned?.notes.length ? {offset,aligned} : {offset:0};
    }
    const {offset,aligned}=analysis.planning;
    const plan=aligned || analysis;
    const key=requested==='auto'?HarmonyArrange.guessKey(plan.notes):requested;
    const lead=guide(plan,key);
    const shift=plan===analysis?0:offset/rate;
    // Two detections of a boundary on the same sample describe the same
    // instant. Reuse its original timestamp for exact timeline lookups.
    const edges=new Map();
    if(shift)for(const n of analysis.notes)for(const t of [n.start,n.end]){
      edges.set(Math.round(t*rate),t);
    }
    const translate=t=>edges.get(Math.round((t+shift)*rate))??Math.min(samples.length/rate,t+shift);
    const move=ns=>shift?ns.map(n=>({...n,start:translate(n.start),end:translate(n.end)})):ns;
    if(pair)return {...pair,guide:move(lead)};
    const result=arrange(lead,key,plan.frames);
    return {key:result.key,chords:move(result.chords),parts:result.parts.map(move),guide:move(lead)};
  }
  globalThis.HarmonyExpressive={arrange,guide,score};
})();
