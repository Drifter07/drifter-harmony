// Each ribbon follows the recorded energy of its own part. The lower score
// retains the complete time axis of the trimmed mix, including room decay.
function portrait(p,tracks,mix,master) {
  const layer=()=>{const el=document.createElement('canvas');el.width=1080;el.height=1920;return el;};
  const canvas=layer(),back=layer();
  const c=canvas.getContext('2d',{alpha:false}), b=back.getContext('2d',{alpha:false});
  const pi=Math.PI, tau=2*pi, cx=540,cy=831;
  const ink=['#caff56','#709aff','#49fbe9','#ffb353','#ff689c','#bf83ff'];
  const serif='"Songti SC","STSong","Noto Serif CJK SC",serif';
  const sans='"Avenir Next","Helvetica Neue","PingFang SC",sans-serif';
  const mono='Menlo,Consolas,monospace';
  const duration=master.end-master.start;
  const left=226,right=935;
  const at=t=>left+(t-master.start)/duration*(right-left);
  function text(g,msg,x,y,font,color,space=0,limit=920){
    g.textAlign='center';g.textBaseline='middle';g.font=font;
    if('letterSpacing' in g)g.letterSpacing=space+'px';
    g.fillStyle=color;
    g.fillText(msg,x+space*.5,y,limit);
  }
  function line(g,x1,y1,x2,y2,color,width=1){
    g.strokeStyle=color;g.lineWidth=width;
    g.beginPath();g.moveTo(x1,y1);g.lineTo(x2,y2);g.stroke();
  }
  function circle(g,x,y,r,col){
    g.beginPath();g.arc(x,y,r,0,tau);g.fillStyle=col;g.fill();
  }
  const glow=b.createRadialGradient(cx,cy,36,cx,cy,940);
  glow.addColorStop(0,'#0e1e33');glow.addColorStop(.48,'#091324');glow.addColorStop(1,'#030710');
  b.fillStyle=glow;b.fillRect(0,0,1080,1920);
  let seed=8434;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let j=0;j<1100;j++){
    const a=rand()*tau,r=130+rand()*569;
    const x=cx+r*Math.cos(a),y=cy+r*Math.sin(a)*.72;
    circle(b,x,y,.32+rand()*1.25,'rgba(181,213,255,'+(.07+rand()*.43)+')');
  }
  for(let j=0;j<180;j++){
    const a=j*tau/180,r=431,q=r+(j%15===0?15:j%5===0?9:4);
    line(b,cx+r*Math.sin(a),cy-r*Math.cos(a),cx+q*Math.sin(a),cy-q*Math.cos(a),'#466481',j%5===0?2:1);
  }
  const chars=Array.from(p.title);
  const title=chars.length>29?chars.slice(0,28).join('')+'…':p.title;
  text(b,title,cx,217,'600 '+clamp(850/chars.length-12,44,103)+'px '+serif,'#f7faff',chars.length>11?3:14,907);
  text(b,'Drifter Harmony',cx,330,'500 25px '+sans,'#a5b9d2',5);
  const rows=[];
  const step=RATE/100, hop=Math.round(step);
  for(let i=0;i<6;i++){
    const selected=mix.raw?i===0:trackGain(mix,i)>0;
    if(!selected)continue;
    const wave=tracks[mix.raw?6:i],levels=[];
    let peak=0;
    for(let start=0;start<wave.length;start+=hop){
      let sum=0;
      for(let j=start;j<Math.min(wave.length,start+hop);j++)sum+=wave[j]*wave[j];
      const rms=Math.sqrt(sum/hop);
      peak=Math.max(peak,rms);levels.push(rms);
    }
    const strength=mix.raw||mix.solo>=0?1:clamp(Math.sqrt(trackGain(mix,i)*2.1),.24,1);
    let energy=0;
    const data=Float32Array.from({length:Math.ceil(master.end*100)+35},(_,k)=>{
      const target=Math.min(1,Math.sqrt((levels[k]||0)/Math.max(.0001,peak*.74)))*strength;
      energy+=(target-energy)*(target>energy?.37:.105);
      return energy;
    });
    const notes=p.notes[i],mid=notes.reduce((a,n)=>a+n.midi,0)/Math.max(1,notes.length);
    rows.push({i,notes,data,mid});
  }
  const gap=Math.min(80,336/rows.length);
  const first=1530-(rows.length-1)*gap/2;
  const yOf=(row,n)=>row.y+clamp((row.mid-n.midi)*2,-17,17);
  const labels=[tr('Lead','主唱'),tr('Low','低音'),tr('Mid','中音'),
    tr('High','高音'),tr('Runs','转音'),tr('Free','自由')];
  for(const [j,row] of rows.entries()){
    const {i,notes}=row, y=row.y=first+j*gap;
    line(b,left,y,right,y,'#223249',1.4);
    text(b,labels[i],153,y+1,'500 26px '+sans,'#cedeef',3);
    for(const n of notes){
      const x1=clamp(at(n.start),left,right),x2=clamp(at(n.end),left,right);
      if(x2<=x1)continue;
      const yy=yOf(row,n);
      line(b,x1,yy,Math.max(x1+1,x2-3),yy,ink[i]+'85',8);
    }
  }
  const base=keyName(p.key).split(' ')[0],keyType=p.key.endsWith('min')?tr('MINOR','小调'):tr('MAJOR','大调');
  const sin=Math.sin,cos=Math.cos;
  const size=256;
  const xx=Float32Array.from({length:size+1},(_,i)=>cos(tau*i/size));
  const yy=Float32Array.from({length:size+1},(_,i)=>sin(tau*i/size));
  function ribbon(row,t,k,level){
    const {i,data}=row, color=ink[i];
    const phase=t*.85+i*1.64,stretch=level*.6+.4;
    const paths=[];
    const first=rows[0]===row;
    if(!first && level<.004)return;
    const a0=first?.47+.50*level:.94*level;
    // Project a folded strip, adding the recent vocal envelope around its rim.
    const n=20;
    for(let h=0;h<=n;h++)paths.push(new Path2D());
    for(let j=0;j<=size;j++){
      const angle=tau*j/size;
      const history=data[Math.max(0,k-Math.round(28-28*cos(angle-phase)))]||0;
      const crest=sin(3*angle-phase*1.7);
      const twist=angle*3+phase+sin(2*angle+phase*.4);
      const ridge=(53*crest+35*cos(2*angle+phase*1.5)+17*sin(5*angle+phase))*stretch;
      const r=274+ridge+(history-.33)*38+7*i;
      const w=(38+14*sin(5*angle+phase*.6)+16*history)*(.72+level*.28);
      const depth=cos(twist)*w, bend=sin(twist)*w*.75;
      for(let h=0;h<=n;h++){
        const s=h*2/n-1;
        const radius=r+s*depth+s*s*10*crest;
        const x=cx+radius*xx[j]-yy[j]*bend*s, y=cy+radius*yy[j]+xx[j]*bend*s;
        const path=paths[h];
        if(!j)path.moveTo(x,y);else path.lineTo(x,y);
      }
    }
    c.strokeStyle=color;
    for(let h=0;h<=n;h++){
      const edge=h===0||h===n;
      if(edge){
        c.globalAlpha=a0*.044;c.lineWidth=24;c.stroke(paths[h]);
        c.globalAlpha=a0*.09;c.lineWidth=8;c.stroke(paths[h]);
      }
      c.globalAlpha=a0*(edge?.79:.21+.26*Math.abs(h/n-.5));
      c.lineWidth=edge?2.3:1.25;
      c.stroke(paths[h]);
    }
    c.globalAlpha=1;
  }
  function draw(seconds){
    const t=seconds+master.start,k=Math.round(t*100);
    const u=seconds/duration;
    c.drawImage(back,0,0);
    c.globalCompositeOperation='lighter';
    for(const row of rows)ribbon(row,t,k,row.data[k]||0);
    c.globalCompositeOperation='source-over';
    const chord=!mix.raw&&mix.solo<0&&rows.length>1&&p.chords.find(n=>t>=n.start&&t<n.end);
    const pitch=p.frames[k]?.midi;
    const note=Number.isFinite(pitch)?noteName(Math.round(pitch)):null;
    const monoNote=rows.length===1&&rows[0].i?rows[0].notes.find(n=>t>=n.start&&t<n.end):undefined;
    const center=chord?.name||(monoNote?noteName(monoNote.midi):rows[0]?.i===0&&note)||base;
    const caption=chord?tr('CHORD','和弦'):monoNote||rows[0]?.i===0&&note?tr('NOTE','音符'):keyType;
    text(c,center,cx,816,'500 78px '+sans,'#f4fbff',1,245);
    text(c,caption,cx,892,'500 20px '+sans,'#96b0d1',5);
    const alpha=Math.min(1,(1-u)*12);
    c.globalAlpha=alpha;
    c.fillStyle='#e8f4ff';
    circle(c,cx+431*sin(tau*u),cy-431*cos(tau*u),5,'#ebf6ff');
    const x=at(t);
    line(c,x,first-26,x,rows.at(-1).y+26,'#ecf4ffac',2);
    for(const row of rows){
      const {i,notes,data,y}=row, energy=data[k]||0;
      circle(c,93,y,5+energy*3,ink[i]);
      for(const n of notes){
        if(n.start>t)break;
        if(n.end<master.start)continue;
        const yy=yOf(row,n),x1=Math.max(left,at(n.start)),x2=Math.max(x1+1,at(n.end)-3);
        line(c,x1,yy,Math.min(x,x2),yy,ink[i],8);
        if(t<n.end){
          circle(c,x,yy,13+energy*3,ink[i]+'55');
          circle(c,x,yy,7,'#fff');
        }
      }
    }
    c.globalAlpha=1;
  }
  return {canvas,draw};
}
