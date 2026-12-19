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
    if(prev && midi===prev.midi && start-prev.end<.086)prev.end=end;
    else part.push({start,end,midi});
  }
  // Keep common tones across syllables, but let a large melodic leap or
  // a sustained dissonance trigger a new inversion inside the same chord.
  function groups(phrase, plan){
    const result=[];
    for(let i=0;i<phrase.length;){
      const {base:root,tones,name}=plan[i];
      let j=i+1;
      while(j<phrase.length && plan[j]===plan[i]){
        const n=phrase[j], elapsed=n.start-phrase[i].start;
        const step=Math.abs(n.midi-phrase[j-1].midi);
        if(elapsed>=.18 && duration(n)>=.16 && (step>=5 ||
          (step && (duration(n)>=.34 || duration(phrase[j-1])>=.43))))break;
        if(elapsed>=1.13 && phrase.at(-1).end-n.start>=.49)break;
        j++;
      }
      result.push({start:phrase[i].start,end:phrase[j-1].end,notes:phrase.slice(i,j),root,tones,name});
      i=j;
    }
    return result;
  }

  // On long tonic spans leading to V, use a related chord if it
  // supports the next landing. Leave passing notes on the lead alone.
  function approach(phrase, plan, harmony){
    const {scale,chords}=harmony;
    for(let i=0;i<plan.length;){
      let j=i+1;
      while(plan[j]===plan[i])j++;
      if(plan[i]===chords[0] && plan[j]?.degree===4 && phrase[j-1].end-phrase[i].start>1.9){
        const dominant=phrase[j].start;
        let split=i+1;
        while(split<j && (phrase[split].start-phrase[i].start<.65 ||
          (duration(phrase[split])<.34 && Math.abs(phrase[split].midi-phrase[split-1].midi)<4)))split++;
        if(split<j && dominant-phrase[split].start>=.45){
          for(const [a,b] of [[i,split],[split,j]]){
            const candidates=chords.filter(c=>[0,1,2,3,5].includes(c.degree));
            const part=phrase.slice(a,b);
            const chord=choose(candidates,c=>{
              const seventh=scale[(c.degree+6)%7];
              let cost=c.degree===0?.21:0;
              if(a===i && c.tones.includes(pc(part[0].midi)))cost-=.16;
              if(a===split && [1,3].includes(c.degree))cost-=.38;
              if(c.degree===5)cost-=.10;
              if(a>0 && c===plan[a-1])cost+=.32;
              for(const n of part){
                const tone=pc(n.midi);
                const rub=duration(n)>=.18 && c.tones.some(m=>[1,6,11].includes(pc(tone-m)));
                cost+=duration(n)*(c.tones.includes(tone)?0:tone===seventh?.38:rub?5:1.7);
              }
              return cost;
            });
            plan.fill(chord,a,b);
          }
        }
      }
      i=j;
    }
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
    const result=notes.slice();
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

  // Joint search across the three foundation parts, with a short phrase
  // history. An inversion is cheaper than a wide leap or a held dissonance.
  function voicings(spans,entrances){
    let prev=[];
    for(const s of spans){
      const len=s.notes.reduce((v,n)=>v+duration(n),0);
      const center=s.notes.reduce((v,n)=>v+n.midi*duration(n),0)/len;
      const ranges=[-10.7,-4.6,4.2].map((delta,j)=>{
        const rows=[],desired=center+delta;
        for(let m=Math.max(20,Math.floor(desired)-7);m<=Math.min(108,desired+7);m++){
          if(!s.tones.includes(pc(m)))continue;
          let cost=.21*Math.abs(m-desired)+(j===0 && pc(m)!==s.root ? 1.45 : 0);
          for(const n of s.notes){
            const span=(n.midi-m)*(j===2?-1:1);
            const time=Math.max(0,n.end-Math.max(entrances[j],n.start));
            const clash=span<0?13:span===0?8:span===1?14:span===2?2.4:0;
            // A wide major seventh above the root is intentional colour.
            const seventh=j===0 && span===11 && pc(m)===s.root && duration(n)>.38 &&
              s.tones.includes(pc(s.root+4));
            const tension=seventh?.35:[1,11].includes(pc(span))?16:pc(span)===6?13:0;
            cost+=(clash+tension+1.2*Math.max(0,span-[12,8,8][j]))*time/len;
          }
          rows.push({m,cost});
        }
        return rows;
      });
      const rows=[];
      for(const l of ranges[0])for(const m of ranges[1])for(const h of ranges[2]){
        if(m.m-l.m<3 || h.m-m.m<4)continue;
        const pitches=[l.m,m.m,h.m],heard=new Set(pitches.map(pc));
        let cost=l.cost+m.cost+h.cost+.8*(3-heard.size);
        for(const n of s.notes)for(const tone of s.tones)
          if(!heard.has(tone)&&pc(n.midi)!==tone)cost+=.92*duration(n)/len;
        let move=Infinity,parent;
        for(const a of prev){
          let penalty=a.cost;
          for(let j=0;j<3;j++){
            const step=Math.abs(pitches[j]-a.pitches[j]);
            penalty+=.13*step+1.8*Math.max(0,step-5)+(step ? .24 : 0);
          }
          if(penalty<move){move=penalty;parent=a;}
        }
        rows.push({cost:cost+(parent?move:0),pitches,parent});
      }
      // Very low and very high input can fall outside the supported register.
      if(!rows.length)rows.push({cost:0,pitches:[-10,-4,4].map(d=>Math.min(108,Math.max(20,Math.round(center)+d))),
        parent:prev.length?choose(prev,p=>p.cost):null});
      prev=rows;
    }
    const path=[];
    for(let a=choose(prev,p=>p.cost);a;a=a.parent)path.push(a.pitches);
    return path.reverse();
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
      if(s.notes.some(n=>pc(n.midi)===seventh && duration(n)>.34) && scale.includes(ninth)){
        extension=ninth;suffix='maj9';
      }else{extension=seventh;suffix='maj7';}
    }
    if(extension==null)return;
    if(s.tones.some(v=>[1,11].includes(pc(v-extension))))return;
    const safe=s.notes.filter(n=>![1,6,11].includes(pc(n.midi-extension)));
    if(!safe.some(n=>duration(n)>=.19))return;
    return {extension,suffix};
  }

  // Sing a connected answer over the tail of a line. A short slide or
  // consonant is part of the word, not an instruction to re-attack it.
  function answer(s,part,pitches,tint,from){
    if(s.end<=from+.17)return;
    const start=Math.max(from,s.start);
    const group=s.notes.filter(n=>n.end>start);
    const anchor=choose(group,n=>-duration(n));
    const last=part.at(-1);
    const prior=last && start-last.end<.24 ? last.midi:anchor.midi-4;
    const options=tint?[tint.extension,...s.tones]:s.tones;
    const choices=[];
    for(let m=Math.max(20,pitches[0]+1,anchor.midi-11);m<=Math.min(108,anchor.midi+8);m++){
      if(!options.includes(pc(m)) || pitches.includes(m))continue;
      if(pitches.some(p=>[1,11].includes(pc(p-m))))continue;
      if(group.some(n=>[1,6,11].includes(pc(n.midi-m))))continue;
      let cost=.24*Math.abs(m-prior)+.16*Math.abs(m-anchor.midi+3);
      if(pc(m)===tint?.extension)cost-=.93;
      for(const n of group)if(m===n.midi)cost+=5*duration(n);
      choices.push({m,cost});
    }
    if(!choices.length)return;
    const {m,cost}=choose(choices,x=>x.cost);
    if(cost>6.4)return;
    put(part,start,s.end,m);
    if(pc(m)===tint?.extension)s.name+=tint.suffix;
  }

  function ornament(s,part,pitches,scale,answers){
    const n=choose(s.notes,n=>-duration(n));
    if(duration(n)<.47 || (part.length && n.start-part.at(-1).end<1.05))return;
    const occupied=[...pitches,...answers.filter(x=>x.end>n.start && x.start<n.end).map(x=>x.midi)];
    const safe=v=>v>n.midi+1 && v<=Math.min(n.midi+9,108) && scale.includes(pc(v)) &&
      ![6,11].includes(pc(v-n.midi)) && occupied.every(p=>p!==v && ![1,11].includes(pc(v-p)));
    const values=[3,4,5,7,8,9].map(d=>n.midi+d).filter(v=>safe(v)&&s.tones.includes(pc(v)));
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

  function arrange(notes,key='auto'){
    const {key:resolved,harmony,phrases}=HarmonyArrange.plan(notes,key,true);
    const {scale}=harmony;
    const parts=[[],[],[],[],[]],chords=[];
    for(const {phrase:line,plan} of phrases){
      approach(line,plan,harmony);
      const phrase=groups(line,plan);
      const start=line[0].start,d=line.at(-1).end-start;
      const delays=chords.length===0?[.29,.13,.2]:[.018,.059,.14];
      const entries=line.map(n=>n.start);
      const entrances=delays.map((f,j)=>{
        const time=start+Math.min(f*d,[1.06,.48,.73][j]);
        const onset=choose(entries,t=>Math.abs(t-time));
        return Math.abs(onset-time)<.23?onset:time;
      });
      const path=voicings(phrase,entrances);
      const echo=choose(entries,t=>Math.abs(t-(start+d-Math.min(d*.64,3.3))));
      const focus=choose(phrase,s=>-Math.max(...s.notes.map(duration))-.11*(s.end-start)/d);
      const order=phrase.map((s,k)=>k).sort((a,b)=>
        Math.abs(phrase[a].start-focus.start)-Math.abs(phrase[b].start-focus.start));
      for(let k=0;k<phrase.length;k++){
        const s=phrase[k],ending=k===phrase.length-1;
        const pitches=path[k];
        for(let j=0;j<3;j++){
          const at=Math.max(entrances[j],s.start);
          // Do not drag in an entire chord when the lead leaps through it.
          if(s.end-at<.19 && k===0 && phrase.length>1)continue;
          if(s.end-at>=Math.min(.145,d*.14))put(parts[j],at,s.end,pitches[j]);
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
