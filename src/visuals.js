// Shared time geometry. The backing canvas only changes with the score, mix,
// size or selection. The other canvas follows the existing Web Audio clock.
const energies=new WeakMap();
function envelope(samples){
  if(!samples?.length)return null;
  if(energies.has(samples))return energies.get(samples);
  const bins=Math.min(samples.length,Math.max(512,Math.ceil(samples.length/(RATE*.01))));
  const levels=new Float32Array(bins);
  let peak=0;
  for(let j=0;j<bins;j++){
    const start=Math.floor(j*samples.length/bins),end=Math.floor((j+1)*samples.length/bins);
    let power=0;
    for(let k=start;k<end;k++)power+=samples[k]*samples[k];
    levels[j]=Math.sqrt(power/(end-start));
    peak=Math.max(peak,levels[j]);
  }
  if(peak)for(let j=0;j<bins;j++)levels[j]/=peak;
  energies.set(samples,levels);
  return levels;
}
function strength(levels,p){
  if(!levels)return 0;
  const x=clamp(p*levels.length-.5,0,levels.length-1);
  const j=Math.floor(x);
  return levels[j]+(x-j)*((levels[j+1]??levels[j])-levels[j]);
}
function geometry(width,height,duration,notes){
  // Leave room beyond the ticks for the longest quarter-time label.
  const precision=duration%4===0?2:5;
  const size=Math.max(1,Math.min((width-2*(precision*clamp(width*.014,6,11)+6))/.92,height-5));
  const tau=2*Math.PI;
  const angle=t=>tau*clamp(t/duration,0,1);
  const point=(radius,t)=>[width/2+radius*Math.sin(angle(t)),height/2-radius*Math.cos(angle(t))];
  const radius=i=>size*(.389-i*.294/Math.max(1,notes.length-1));
  const axis=height-38;
  const x=t=>10+(width-20)*t/duration;
  const pitches=notes.flat().map(n=>n.midi);
  const lo=pitches.length?Math.min(...pitches):0,hi=pitches.length?Math.max(...pitches):0;
  const margin=clamp(axis*.078,18,48);
  const step=(axis-2*margin)/Math.max(12,hi-lo);
  const y=m=>axis/2+((hi+lo)/2-m)*step;
  function timeAt(px,py,disc){
    if(!disc)return duration*clamp((px-10)/(width-20),0,1);
    const dx=px-width/2,dy=height/2-py;
    const r=Math.hypot(dx,dy);
    if(r<size*.062||r>size*.5)return null;
    return duration*((Math.atan2(dx,dy)/tau+1)%1);
  }
  return {width,height,duration,size,angle,point,radius,x,y,axis,timeAt};
}
// Smooth only at touching notes. The centerline uses the same pitch scale for
// all parts. The fine strands either side describe the local energy envelope.
function ribbonY(g,notes,j,u){
  const note=notes[j],prev=notes[j-1],next=notes[j+1];
  let pitch=note.midi;
  if(prev && Math.abs(note.start-prev.end)<.00001)
    pitch+=(prev.midi-note.midi)*.5*(1-u)**4;
  if(next && Math.abs(next.start-note.end)<.00001)
    pitch+=(next.midi-note.midi)*.5*u**4;
  return g.y(pitch);
}
const plot=$('graphic').getContext('2d'),cursor=$('playhead').getContext('2d');
const gold=token('action-primary'),ivory=token('text-primary'),silver=token('text-secondary');
const isDisc=()=>$('studio').dataset.view==='disc';
let chartGeometry,levels=[];
function activeAudio(i){
  return player.mix.raw&&i===0?project.raw:
    i===0&&project.tune?project.tuned:project.tracks[i];
}
function monitored(i){
  return trackGain(player.mix,player.mix.raw&&i===0?6:i)>0;
}
function stroke(c,color,width=1,alpha=1){
  c.globalAlpha=alpha;c.strokeStyle=color;c.lineWidth=width;c.stroke();c.globalAlpha=1;
}
function line(c,a,b,color,width,alpha){
  c.beginPath();c.moveTo(...a);c.lineTo(...b);stroke(c,color,width,alpha);
}
function dot(c,x,y,r,color,alpha=1){
  c.beginPath();c.arc(x,y,r,0,Math.PI*2);
  c.globalAlpha=alpha;c.fillStyle=color;c.fill();c.globalAlpha=1;
}
function label(c,text,x,y,size,color,align='center',face='"IBM Plex Mono", monospace',maxWidth=c.canvas.width){
  c.font='400 '+size+'px '+face;c.textBaseline='middle';c.textAlign=align;c.fillStyle=color;
  c.fillText(text,x,y,maxWidth);
}
function plotDisc(g){
  const {width,height,size:d,angle,point,radius,duration}=g;
  const cx=width/2,cy=height/2;
  function arc(r,color,alpha=1,range=[0,duration],width=1){
    plot.beginPath();
    plot.arc(cx,cy,r,angle(range[0])-Math.PI/2,angle(range[1])-Math.PI/2);
    stroke(plot,color,width,alpha);
  }
  const vinyl=plot.createRadialGradient(cx,cy,d*.05,cx,cy,d*.43);
  vinyl.addColorStop(0,'#0c131e');vinyl.addColorStop(.76,'#090c14');vinyl.addColorStop(1,'#04060b');
  dot(plot,cx,cy,d*.43,vinyl);
  // Grooves form the stationary register beneath the moving reflection.
  for(let i=0;i<128;i++)arc(d*(.068+i*.00282),i%2?ivory:'#010308',i%5===0?.078:.041,undefined,.7);
  arc(d*.43,token('border-subtle'));
  arc(d*.426,ivory,.14);
  for(let i=0;i<128;i++){
    const t=duration*i/128,major=i%8===0;
    line(plot,point(d*.441,t),point(d*(major ? .46 : .449),t),major?gold:silver,major?1.5:1,major?1:.75);
  }
  for(let j=0;j<4;j++){
    const t=j*duration/4;
    const mark=Number.isInteger(t)?pad(t):String(+t.toFixed(d<420?1:2));
    const side=j%2;
    label(plot,mark,...point(d*.46+(side?6:Math.max(9,d*.018)),t),
      clamp(d*.022,10,18),silver,j===1?'left':j===3?'right':'center');
  }
  if(player.loop)arc(d*.43,gold,1,player.loop,3);
  for(const [i,power] of levels.entries()){
    if(power)arc(radius(i),colors[i], .17,undefined,.8);
  }
  dot(plot,cx,cy,d*.063,token('surface-default'));
  arc(d*.063,gold,.85);
}
function plotRibbon(g){
  const {width,height,axis,x,duration}=g;
  if(player.loop){
    const a=x(player.loop[0]),b=x(player.loop[1]);
    plot.fillStyle=gold+'0e';plot.fillRect(a,10,b-a,axis-10);
    for(const at of [a,b])line(plot,[at,10],[at,axis],gold,1,.52);
  }
  line(plot,[10,axis],[width-10,axis],silver,1,.48);
  for(let i=0;i<=4;i++){
    const t=duration*i/4;
    label(plot,axisLabel(t,duration),x(t),height-12,12,silver,i===0?'left':i===4?'right':'center');
  }
}
// Gain, solo and mute are applied to the live layer, never to the engraving.
let backing;
function refreshGraphic(){
  if(!project||takeSession||!(project.duration>0))return;
  // Measure layout pixels, independent of the arrival animation's scale.
  const {clientWidth:width,clientHeight:height}=$('artwork');
  if(!width||!height)return;
  const dpr=clamp(devicePixelRatio||1,1.5,2);
  const sources=project.notes.map((_,i)=>activeAudio(i));
  const key=[width,height,dpr,isDisc(),player.loop,document.fonts.status].join('|');
  if(backing?.key===key && backing.notes===project.notes &&
     sources.every((source,i)=>source===backing.sources[i])){
    drawView(player.time);
    return;
  }
  backing={key,notes:project.notes,sources};
  for(const c of [plot,cursor]){
    const canvas=c.canvas;
    const w=Math.round(width*dpr),h=Math.round(height*dpr);
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    c.setTransform(w/width,0,0,h/height,0,0);c.clearRect(0,0,width,height);
  }
  chartGeometry=geometry(width,height,project.duration,project.notes);
  levels=sources.map(envelope);
  prepareMotion(chartGeometry);
  if(isDisc())plotDisc(chartGeometry);
  else plotRibbon(chartGeometry);
  drawView(player.time);
}
