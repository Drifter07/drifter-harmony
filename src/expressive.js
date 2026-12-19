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
    const start=Math.max(from,s.start);
    const last=part.at(-1);
    const connected=last && start-last.end<.24;
    const prior=connected ? last.midi:s.midi-4;
    const options=tint?[tint.extension,...s.tones]:s.tones;
    const choices=[];
    for(let m=Math.max(20,pitches[0]+1,s.midi-10);m<=Math.min(108,s.midi+8);m++){
      if(!options.includes(pc(m)) || pitches.includes(m))continue;
      if(connected && Math.abs(m-prior)>5)continue;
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
    if(pc(m)===tint?.extension)s.name+=tint.suffix;
  }

  function ornament(n,part,pitches,scale,answers){
    if(duration(n)<.47 || (part.length && n.start-part.at(-1).end<1.05))return;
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
      const echo=choose(entries,t=>Math.abs(t-(start+d-Math.min(d*.64,3.3))));
      const focus=choose(phrase,s=>-duration(s)-.11*(s.end-start)/d);
      const order=phrase.map((s,k)=>k).sort((a,b)=>
        Math.abs(phrase[a].start-focus.start)-Math.abs(phrase[b].start-focus.start));
      for(let k=0;k<phrase.length;k++){
        const s=phrase[k],ending=k===phrase.length-1;
        const pitches=path[k];
        for(let j=0;j<3;j++){
          const at=Math.max(entrances[j],s.start);
          // Do not drag in an entire chord when the lead leaps through it.
          if(s.end-at<.19 && k===0 && phrase.length>1)continue;
          if(s.end-at>=Math.min(.095,d*.1))put(parts[j],at,s.end,pitches[j]);
        }
        const tint=colour(s,scale,ending);
        answer(s,parts[4],pitches,tint,echo);
        const last=chords.at(-1);
        if(last && last.name===s.name && s.start-last.end<.24)last.end=s.end;
        else chords.push({start:s.start,end:s.end,name:s.name});
      }
      const seen=parts[3].length;
      for(const k of order){
        const s=phrase[k];
        if(s.end>entrances[2]+.38 && s.start>=start+Math.min(d*.12,.63))
          ornament(s,parts[3],path[k],scale,parts[4]);
        if(parts[3].length>seen)break;
      }
    }
    // On a very short take, double a compatible foundation pitch instead
    // of inserting an ornament from a different chord progression.
    if(!parts[3].length && parts[2].length)parts[3].push({...choose(parts[2],n=>-duration(n))});
    if(!parts[4].length && parts[1].length)parts[4].push({...choose(parts[1],n=>-duration(n))});
    return {key:resolved,parts,chords};
  }
  globalThis.HarmonyExpressive={arrange,guide};
})();
