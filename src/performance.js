// The transport owns musical time. This clock only moves the surface light,
// transitions and thread highlights. It never advances a note or a playhead.
const lessMotion=matchMedia('(prefers-reduced-motion: reduce)');
const tau=2*Math.PI;
const smooth=x=>x*x*(3-2*x);
const motion={
  field:[],focus:-1,weights:[],preview:null,visible:true,frame:0,at:0,spin:0,
  appear:-Infinity,source:null,reading:null,phase:0,pulse:null,
  live:false,hoverX:0,hoverY:0,tiltX:0,tiltY:0
};
function lightSprite(color){
  const img=document.createElement('canvas');
  img.width=img.height=128;
  const c=img.getContext('2d'),g=c.createRadialGradient(64,64,0,64,64,64);
  for(const [p,a] of [[0,'ff'],[.09,'af'],[.23,'61'],[.48,'1d'],[.8,'05'],[1,'00']])
    g.addColorStop(p,color+a);
  c.fillStyle=g;c.fillRect(0,0,128,128);
  return img;
}
const glimmers=[...colors,gold,ivory].map(lightSprite);
function bloom(i,x,y,r,a){
  cursor.globalAlpha=a;
  cursor.drawImage(glimmers[i],x-r,y-r,2*r,2*r);
  cursor.globalAlpha=1;
}
function grooves(g,i){
  const r=g.radius(i),n=Math.max(40,Math.round(tau*r/clamp(g.size*.0044,1.85,4)));
  const path=new Path2D(),bars=[];
  for(let k=0;k<n;k++){
    const p=(k+.5)/n,a=tau*p,h=g.size*.021*strength(levels[i],p);
    const x=Math.sin(a),y=-Math.cos(a);
    if(h<.2){bars.push(null);continue;}
    const px=g.width/2+r*x,py=g.height/2+r*y;
    path.moveTo(px-h*x,py-h*y);path.lineTo(px+h*x,py+h*y);
    bars.push({x,y,px,py,h});
  }
  return {path,r,bars};
}
function silk(g,i){
  const points=[],notes=project.notes[i];
  for(const [j,note] of notes.entries()){
    const duration=note.end-note.start;
    const steps=Math.max(3,Math.ceil(duration*(g.width-20)/(1.65*g.duration)));
    for(let k=0;k<=steps;k++){
      const u=k/steps,t=note.start+u*duration,p=t/g.duration;
      const wing=Math.min(.095,g.duration*.008);
      let energy=0;
      for(let s=-4;s<=4;s++)energy+=strength(levels[i],p+s*wing/(4*g.duration))*(5-Math.abs(s))/25;
      // Taper at the ends of phrases. A connected slur keeps its width
      // across the pitch change rather than pinching each note to zero.
      const rise=j&&Math.abs(notes[j-1].end-note.start)<.00001?1:Math.min(1,(t-note.start)/wing);
      const fall=notes[j+1]&&Math.abs(notes[j+1].start-note.end)<.00001?1:Math.min(1,(note.end-t)/wing);
      const spread=clamp(g.axis*.065,7,32)*energy**.72*Math.sqrt(rise*fall)*(.78+.22*Math.sin(Math.PI*u));
      points.push({x:g.x(t),y:ribbonY(g,notes,j,u),start:k===0,spread,p,
        phase:p*41+1.15*i,twist:Math.sin(u*Math.PI),width:0,curl:0});
    }
  }
  return points;
}
function prepareMotion(g){
  const art=$('artwork');
  art.style.setProperty('--diameter',g.size+'px');
  motion.field=levels.map((_,i)=>isDisc()?grooves(g,i):silk(g,i));
  if(motion.source!==project.notes){
    motion.source=project.notes;
    motion.appear=performance.now();
    motion.preview=motion.pulse=null;
    motion.focus=-1;motion.weights=levels.map(()=>1);
    $('cue').hidden=true;
    introduce();
  }
  mixFeedback();
}
function drawGleam(g,phase){
  const {size:d,width,height}=g;
  const x=width/2,y=height/2;
  if(!cursor.createConicGradient)return;
  const beam=cursor.createConicGradient(phase,x,y);
  for(let j=0;j<2;j++){
    for(const [p,ink] of [[0,'#dfdbff00'],[.048,'#ababff22'],[.06,'#95cbff36'],
        [.075,'#fee3c927'],[.09,'#ffbd8912'],[.15,'#d1898100'],[.27,'#ffd9ac00'],
        [.315,'#ffcc9910'],[.345,'#ffeac922'],[.39,'#abcaf500']])
      beam.addColorStop(p+j*.5,ink);
  }
  cursor.beginPath();
  cursor.arc(x,y,.425*d,0,tau);cursor.arc(x,y,.064*d,0,tau,true);
  cursor.fillStyle=beam;cursor.fill();
}
// Light on the cut does not move the time coordinate of an engraving.
function drawRecord(g,t,now,playing){
  const {size:d,width,height,duration,point}=g;
  const cx=width/2,cy=height/2;
  const phase=motion.spin+motion.tiltX*.48+motion.tiltY*.29;
  if($('studio').classList.contains('theater'))soundField(g,t);
  drawGleam(g,phase);
  cursor.save();
  cursor.lineCap='round';
  for(const [i,{r,path,bars}] of motion.field.entries()){
    const weight=motion.weights[i],color=colors[i];
    if(!levels[i])continue;
    const open=lessMotion.matches?1:smooth(clamp((now-motion.appear-37*i)/660,0,1));
    if(open<=0)continue;
    cursor.save();
    if(open<1){
      cursor.beginPath();cursor.moveTo(cx,cy);
      cursor.arc(cx,cy,d*.43,-Math.PI/2,tau*open-Math.PI/2);cursor.closePath();cursor.clip();
    }
    const pen=clamp(d*.00242,1,2.25);
    cursor.strokeStyle=color;cursor.globalAlpha=.095*weight;
    cursor.lineWidth=pen*3.2;cursor.stroke(path);
    cursor.globalAlpha=weight;cursor.lineWidth=pen;cursor.stroke(path);
    cursor.restore();
    if(weight<.4)continue;
    // Two narrow reflections pick out the texture of each ring.
    const count=bars.length;
    for(const centre of [phase/tau+.06,phase/tau+.56]){
      const head=Math.round(centre*count);
      cursor.beginPath();
      for(let k=-Math.ceil(count*.025);k<=count*.025;k++){
        const b=bars[(head+k+count*2)%count];
        if(!b||open<1)continue;
        const reach=b.h*(1-Math.abs(k/(count*.026)));
        cursor.moveTo(b.px-b.x*reach,b.py-b.y*reach);
        cursor.lineTo(b.px+b.x*reach,b.py+b.y*reach);
      }
      stroke(cursor,ivory,pen,.44*weight);
    }
    if(motion.focus===i){
      cursor.beginPath();cursor.arc(cx,cy,r,0,tau);stroke(cursor,color,1.1,.7);
      if(motion.preview&&!lessMotion.matches){
        // Lens the selected engraving under the pointer. The ring centre
        // and angular time stay fixed, including at the twelve o’clock seam.
        const mid=Math.floor(count*motion.preview.time/duration);
        const countSide=Math.ceil(count*.032);
        cursor.beginPath();
        for(let j=-countSide;j<=countSide;j++){
          const b=bars[(mid+j+count)%count];
          if(!b)continue;
          const h=Math.min(.028*d,b.h*(1+.66*smooth(1-Math.abs(j/countSide))));
          cursor.moveTo(b.px-b.x*h,b.py-b.y*h);cursor.lineTo(b.px+b.x*h,b.py+b.y*h);
        }
        stroke(cursor,color,pen*1.24);
      }
    }
    if(!playing||!monitored(i))continue;
    // Pick up the last fraction of a second of *this* channel, including
    // its rests. Never wrap the trail across a loop boundary.
    const k1=Math.floor(t/duration*count);
    const floor=Math.max(player.loop?.[0]||0,t-Math.min(1.4,duration*.09));
    const k0=Math.floor(floor/duration*count);
    const gain=clamp(Math.sqrt(trackGain(player.mix,i)),0,1);
    for(let k=k0;k<=k1;k++){
      const b=bars[k];
      if(!b)continue;
      const a=((k-k0+1)/(k1-k0+1))**1.7*gain;
      const h=Math.min(.027*d,b.h*(1+.55*a));
      line(cursor,[b.px-b.x*h,b.py-b.y*h],[b.px+b.x*h,b.py+b.y*h],color,pen*1.78,a*.89*weight);
      line(cursor,[b.px-b.x*h*.7,b.py-b.y*h*.7],[b.px+b.x*h*.7,b.py+b.y*h*.7],ivory,pen,a*weight);
    }
  }
  cursor.restore();
  if(t>0){
    cursor.beginPath();cursor.arc(cx,cy,d*.43,-Math.PI/2,g.angle(t)-Math.PI/2);
    stroke(cursor,gold,1.25,.87);
  }
  const head=point(d*.455,t);
  line(cursor,point(d*.063,t),head,gold,1.3,.96);
  bloom(6,...head,d*.037,.54);
  dot(cursor,...head,Math.max(3,d*.0066),gold);
}
function drawSilk(g,t,now,playing){
  const {width,axis,duration,x}=g,phase=motion.phase;
  const strands=width<500?5:width>1200?9:7;
  const p=t/duration;
  const probe=lessMotion.matches?null:motion.preview;
  cursor.save();
  cursor.lineJoin='round';cursor.lineCap='round';
  cursor.globalCompositeOperation='lighter';
  for(const [i,thread] of motion.field.entries()){
    const opacity=motion.weights[i];
    const focused=motion.focus===i;
    const live=playing&&monitored(i);
    const amp=live?Math.sqrt(trackGain(player.mix,i)):0;
    const open=lessMotion.matches?1:smooth(clamp((now-motion.appear-38*i)/680,0,1));
    const tint=colors[i];
    cursor.strokeStyle=tint;
    for(const pt of thread){
      // Phase offsets give the bundle depth without moving its pitch axis.
      const u=pt.phase-phase;
      const impulse=live&&pt.p<=p&&pt.p*duration>=(player.loop?.[0]||0)?
        Math.max(0,1-(p-pt.p)*12)**2:0;
      const distance=probe&&focused?Math.abs(pt.x-x(probe.time)):Infinity;
      const lift=distance<76?smooth(1-distance/76):0;
      pt.width=pt.spread*(.84+.24*Math.sin(u*.89)+impulse*amp*.25+lift*.72);
      pt.curl=pt.spread*.35*Math.cos(u*.92+pt.twist*.32);
    }
    for(let k=-strands;k<=strands;k++){
      const z=k/strands,edge=Math.abs(z);
      const shift=Math.cos(phase-i+z*3.55);
      const a=z*(.94+.085*shift);
      const bend=Math.sin(z*3.6+phase*.62)*(.7+.28*shift);
      cursor.beginPath();
      for(let j=0;j<thread.length;j++){
        const pt=thread[j];
        if(pt.p>open)break;
        const y=pt.y+a*pt.width+bend*pt.curl;
        if(pt.start)cursor.moveTo(pt.x,y);
        else cursor.lineTo(pt.x,y);
      }
      cursor.lineWidth=k===0?1.5:width<540?.7:.9;
      cursor.globalAlpha=opacity*(k===0?.58:.47-.24*edge);
      cursor.stroke();
    }
    // A diffuse body beneath the individual filaments, plus a satin edge.
    cursor.beginPath();
    for(const pt of thread){
      if(pt.p>open)break;
      if(pt.start)cursor.moveTo(pt.x,pt.y);else cursor.lineTo(pt.x,pt.y);
    }
    cursor.globalAlpha=.068*opacity;cursor.lineWidth=focused?15:8;cursor.stroke();
    cursor.globalAlpha=.24*opacity;cursor.lineWidth=1.8;cursor.stroke();
    if(live){
      const trail=Math.min(1.65,duration*.13),a=Math.max(player.loop?.[0]||0,t-trail);
      const light=cursor.createLinearGradient(x(a)-.01,0,x(t),0);
      light.addColorStop(0,tint+'00');light.addColorStop(.7,tint);light.addColorStop(1,ivory);
      cursor.beginPath();let start=true;
      for(const pt of thread){
        if(pt.p*duration<a)continue;
        if(pt.p>Math.min(p,open))break;
        if(start||pt.start)cursor.moveTo(pt.x,pt.y);
        else cursor.lineTo(pt.x,pt.y);
        start=false;
      }
      cursor.strokeStyle=light;cursor.globalAlpha=amp*.72*opacity;cursor.lineWidth=2.5;cursor.stroke();
    }
  }
  cursor.restore();
  line(cursor,[10,axis],[x(t),axis],gold,1.4);
  line(cursor,[x(t),10],[x(t),axis],ivory,1,.84);
  dot(cursor,x(t),axis,4.5,gold);
}
function notePoint(g,i,j,t){
  if(isDisc())return g.point(g.radius(i),t);
  const notes=project.notes[i],n=notes[j];
  return [g.x(t),ribbonY(g,notes,j,(t-n.start)/(n.end-n.start))];
}
function playLights(g,t,markers,live){
  const d=g.size,r=clamp(d*.006,3,5);
  for(const [i,j] of markers){
    const [px,py]=notePoint(g,i,j,t);
    const color=colors[i],alpha=motion.weights[i];
    if(live){
      const note=project.notes[i][j],age=t-note.start;
      const level=strength(levels[i],t/g.duration)*Math.min(1,Math.sqrt(trackGain(player.mix,i)));
      const hit=1-clamp(age/.38,0,1);
      // Energy controls light radius, never the note's location or duration.
      cursor.globalCompositeOperation='lighter';
      bloom(i,px,py,(22+d*.036)*(1+level*.82),alpha*(.34+.55*level));
      bloom(i,px,py,13+19*level,alpha*.55);
      // A few hot fibres peel off on attack, travelling along the actual
      // note just behind the playhead. No trail can cross a rest.
      for(let k=0;k<7;k++){
        const u=(age*2.55+k*.143+i*.27)%1;
        const back=t-u*.26;
        if(back<note.start||back<(player.loop?.[0]||0))continue;
        const [x,y]=notePoint(g,i,j,back);
        const reach=Math.sin(k*4.71+i*2.53)*Math.sqrt(u)*(.28+level)*Math.min(24,d*.049);
        const dx=isDisc()?Math.sin(g.angle(back))*reach:0;
        const dy=isDisc()?-Math.cos(g.angle(back))*reach:reach;
        dot(cursor,x+dx,y+dy,Math.max(.52,r*.35*(1-u*.55)),color,alpha*(1-u)*.93);
      }
      if(hit>0){
        cursor.beginPath();cursor.arc(px,py,r+(1-hit)*r*4,0,tau);stroke(cursor,color,1,hit*.8*alpha);
      }
      cursor.globalCompositeOperation='source-over';
    }
    dot(cursor,px,py,r+1,'#020509',alpha);dot(cursor,px,py,r,color,alpha);
    if(live)dot(cursor,px,py,r*.55,ivory,alpha);
  }
}
function guide(g,now){
  const peek=motion.preview;
  if(peek){
    const {time,i}=peek;
    const ink=i<0?gold:colors[i];
    cursor.save();cursor.setLineDash([3,5]);
    if(isDisc())line(cursor,g.point(g.size*.064,time),g.point(g.size*.458,time),ink,1,.85);
    else line(cursor,[g.x(time),6],[g.x(time),g.axis],ink,1,.85);
    cursor.restore();
    if(i>=0){
      const j=currentIndex(project.notes[i],time);
      const xy=isDisc()?g.point(g.radius(i),time):j>=0?notePoint(g,i,j,time):null;
      if(xy){
        bloom(i,...xy,35,.77);
        cursor.beginPath();cursor.arc(...xy,7,0,tau);stroke(cursor,ink,1.3);
        dot(cursor,...xy,2.4,ivory);
      }
    }
  }
  const pulse=motion.pulse;
  if(!pulse||lessMotion.matches)return;
  const p=clamp((now-pulse.start)/420,0,1);
  cursor.beginPath();cursor.arc(pulse.x,pulse.y,5+32*(1-(1-p)**3),0,tau);
  stroke(cursor,pulse.ink,1.6,1-p);
  if(p===1)motion.pulse=null;
}
function renderStage(now){
  const g=chartGeometry,read=motion.reading;
  if(!read||!g||!motion.visible||document.hidden||takeSession)return;
  const {t,markers}=read;
  const reduced=lessMotion.matches;
  const live=motion.live&&!reduced;
  const dt=clamp((now-motion.at)*.001,0,.08);
  motion.at=now;
  const follow=reduced?1:1-Math.exp(-dt*18);
  motion.tiltX+=follow*(motion.hoverX-motion.tiltX);
  motion.tiltY+=follow*(motion.hoverY-motion.tiltY);
  if(!reduced){
    motion.phase=(motion.phase+dt*(live?3.6:1.24))%(tau*100);
    motion.spin=(motion.spin+dt*(live?.94:.26))%tau;
  }
  for(let i=0;i<levels.length;i++){
    const target=(motion.focus===i?1:motion.focus<0?1:.35)*(monitored(i)?1:.22);
    motion.weights[i]=reduced||motion.weights[i]==null?target:motion.weights[i]+follow*(target-motion.weights[i]);
  }
  cursor.clearRect(0,0,g.width,g.height);
  if(isDisc())drawRecord(g,t,now,live);
  else drawSilk(g,t,now,live);
  playLights(g,t,markers,live);
  guide(g,now);
}
function idleStage(now){
  motion.frame=0;
  if(motion.live||lessMotion.matches||!motion.visible||document.hidden||takeSession)return;
  if(now-motion.at>=31||now-motion.appear<950||motion.pulse||motion.focus>=0)renderStage(now);
  scheduleStage();
}
function scheduleStage(){
  if(!motion.frame&&!motion.live&&!lessMotion.matches&&motion.visible&&!document.hidden&&!takeSession)
    motion.frame=requestAnimationFrame(idleStage);
}
function paintCursor(t,chord,markers){
  if(!chartGeometry)return;
  motion.reading={t,markers};
  const live=Boolean(player.playing&&player.ctx?.state==='running');
  if(live!==motion.live){
    motion.live=live;
    $('studio').classList.toggle('playing',live);
    $('hubIcon').innerHTML=svg(live?'pause':'play');
  }
  updateSpindle(chord);
  renderStage(performance.now());
  scheduleStage();
}

// In wide focus mode the empty sides carry the outgoing voices. Each bank
// of threads takes its envelope from the preceding 0.9 seconds of that part.
function soundField(g,t){
  const {width:w,height:h,size:d}=g;
  const clockWidth=(g.duration%4===0?2:5)*clamp(d*.022,10,18)*.61;
  const edge=d*.46+clockWidth+24;
  const span=w*.5-edge-4;
  if(span<135||lessMotion.matches)return;
  const cy=h/2,n=Math.ceil(span/4);
  const samples=new Float32Array(n+1);
  const phase=motion.phase;
  cursor.save();
  cursor.globalCompositeOperation='lighter';
  for(const [i,source] of levels.entries()){
    if(!source||!monitored(i))continue;
    const gain=Math.sqrt(trackGain(player.mix,player.mix.raw?6:i));
    const alpha=motion.weights[i];
    let total=0;
    for(let k=0;k<=n;k++){
      const at=t-.9*k/n;
      if(at<(player.loop?.[0]||0))break;
      const rms=strength(source,at/g.duration);
      samples[k]=rms;total+=rms;
    }
    if(!total)continue;
    const amp=clamp(total/n*gain*2,0,1),tint=colors[i];
    cursor.strokeStyle=tint;
    for(const side of [-1,1]){
      const centre=w*.5+side*edge;
      const seed=i*1.31+side*.54;
      cursor.beginPath();
      for(let j=0;j<8;j++){
        const a=(j-3.5)/3.5;
        let y=0;
        for(let k=0;k<=n;k++){
          const u=k/n;
          const position=centre+side*u*span;
          const strength=samples[k]*gain;
          y+=(strength-y)*.13;
          const taper=Math.sin(Math.PI*u);
          const spanY=.11*(i-2.5)*(.8+.2*Math.cos(u*6+phase))*(1-u)
            +.1*Math.sin(5.4*u+seed-phase*.72)+.068*Math.sin(8*u-seed-phase)
            +a*(.045+.06*Math.cos(u*10+seed-phase));
          const py=cy+d*taper*spanY*(.14+Math.sqrt(y));
          if(!k)cursor.moveTo(position,py);else cursor.lineTo(position,py);
        }
      }
      cursor.lineWidth=.8;cursor.globalAlpha=(.08+.28*amp)*alpha;cursor.stroke();
      bloom(i,centre+side*span*.38,cy+d*.072*(i-2.5),Math.min(span*.48,d*.29),alpha*.105*amp);
    }
    samples.fill(0);
  }
  cursor.restore();
}
