// Stateless analysis view. Fill in all values from the recording or its actual output bus.
function paintMix(){
  const mix=player.mix;
  $('dry').setAttribute('aria-pressed',mix.raw);
  $('blend').setAttribute('aria-pressed',!mix.raw);
  for(const id of ['harmony','room','width']){
    const slider=$(id);
    slider.value=mix[id];slider.setAttribute('aria-valuetext',mix[id]+'%');slider.style.setProperty('--v',mix[id]+'%');
    $(id+'Value').textContent=mix[id]+'%';
  }
}
const dryTip=()=>tr('Playing the dry vocal. Tap Mix to hear the harmonies.','正在对照原声，点「合唱」恢复混音');
function setupInspector(){
  $('dry').onclick=()=>{player.mix.raw=true;updateMix();hint(dryTip());};
  $('blend').onclick=()=>{
    player.mix.raw=false;
    if(player.mix.solo>=0)player.mix.solo=-1;
    if(!player.mix.on.some(Boolean))player.mix.on=freshMix().on;
    updateMix();hint();
  };
  for(const id of ['harmony','room','width'])$(id).oninput=e=>{
    player.mix.raw=false;
    player.mix.solo=-1;
    player.mix[id]=Number(e.target.value);
    updateMix();
  };
}
const meterSamples=new Float32Array(2048);
// Measure rendered PCM only on demand. Keep one worker at most and key
// each result by audio identity so an earlier take cannot paint over a new one.
const readings=new WeakMap();
const trace=document.createElement('canvas');
trace.style.pointerEvents='none';
trace.style.zIndex='2';
let inspecting,observer;
function refreshPitchLabels(unavailable=inspecting&&!observer&&!readings.has(inspecting)){
  const tag=$('pitchSource');
  const name=inspecting?names[player.mix.solo]:tr('Input','输入');
  tag.textContent=unavailable?tr('N/A','未测得'):name;
  tag.title=inspecting?tr('Measured pitch of the dry part at normal speed. Gaps indicate breath or uncertain pitch.','该声部原速干声的实测音高，气声及不明确处留空'):
    tr('Fundamental frequency of the original lead','主唱原声基频');
  if(inspecting)trace.setAttribute('aria-label',tr(`Measured pitch of the dry ${name} part at normal speed`,`${name}原速干声实测音高`));
}
function inspectPart(){
  const i=player.mix.raw?-1:player.mix.solo;
  const track=i>=0?activeAudio(i):null;
  if(inspecting===track)return;
  observer?.terminate();observer=null;
  trace.remove();
  inspecting=track;
  const tag=$('pitchSource');
  $('liveNote').style.color=track?colors[i]:'';
  tag.style.color=track?colors[i]:'';
  refreshPitchLabels(false);
  previousTime=-1;
  if(!track || readings.has(track)){drawSolo();updatePosition();return;}
  const worker=observer=new Worker(workerURL);
  worker.onmessage=({data})=>{
    worker.terminate();
    if(worker!==observer)return;
    observer=null;
    if(data.curve){readings.set(track,data.curve);drawSolo();updatePosition();}
    else refreshPitchLabels();
  };
  worker.onerror=()=>{worker.terminate();if(worker===observer){observer=null;refreshPitchLabels();}};
  worker.postMessage({inspect:track});
  updatePosition();
}
function drawSolo(){
  const curve=readings.get(inspecting);
  if(!curve||$('details').hidden)return;
  const i=player.mix.solo,lane=lanes[i],w=score.clientWidth-2*edge,h=lane.clientHeight;
  const notes=project.notes[i].map(n=>n.midi);
  if(!notes.length || w<=0 || h<=0)return;
  const low=Math.min(...notes),high=Math.max(...notes),dpr=Math.min(2,devicePixelRatio||1);
  trace.width=Math.round(w*dpr);trace.height=h*dpr;
  trace.style.width=w+'px';trace.style.left=edge+'px';
  const ctx=trace.getContext('2d');
  ctx.scale(dpr,dpr);
  ctx.beginPath();
  let prev=NaN;
  for(let j=0;j<curve.length;j++){
    const m=curve[j];
    if(!Number.isFinite(m)){prev=NaN;continue;}
    const x=j*scale/100,y=i===0 ? h*(1-clamp((m-low+3)/(high-low+6),.05,.95)) :
      pitchY(low,high,m)*h/100+Math.min(13,h*.16);
    if(!Number.isFinite(prev)||Math.abs(m-prev)>4)ctx.moveTo(x,y);else ctx.lineTo(x,y);
    prev=m;
  }
  ctx.lineJoin='round';
  ctx.lineWidth=3.6;ctx.strokeStyle='#070e18';ctx.stroke();
  ctx.lineWidth=1.65;ctx.strokeStyle=i?colors[i]:'#ffffff';ctx.stroke();
  lane.append(trace);
}
function writeLabel(id,value){
  const el=$(id);
  if(el.textContent!==value)el.textContent=value;
}
function readMeter(t,chord){
  const j=Math.round(t*100);
  const v=inspecting?readings.get(inspecting)?.[j]:project.frames[j]?.midi;
  const pitched=Number.isFinite(v);
  const cents=pitched?Math.round((v-Math.round(v))*100):0;
  writeLabel('liveNote',pitched?noteName(Math.round(v)):'—');
  writeLabel('liveHz',pitched?(440*2**((v-69)/12)).toFixed(1)+' Hz':'— Hz');
  $('needle').style.left=(50+cents)+'%';
  if($('needle').hidden===pitched)$('needle').hidden=!pitched;
  writeLabel('cents',pitched?(cents>0?'+':'')+cents+' ct':'— ct');
  writeLabel('chordName',chord?chord.name:'—');
  writeLabel('pitchNote',$('liveNote').textContent);
  writeLabel('pitchHz',$('liveHz').textContent);
  writeLabel('pitchChord',chord?' / '+chord.name+tr('',' 和弦'):'');
  if($('details').hidden)return;
  for(const [ch,l] of ['L','R'].entries()){
    let peak=0;
    if(player.master && player.playing){
      player.master.meters[ch].getFloatTimeDomainData(meterSamples);
      for(const y of meterSamples)peak=Math.max(peak,Math.abs(y));
    }
    const db=20*Math.log10(peak);
    $('m'+l).style.setProperty('--peak',clamp((db+48)/48*100,0,100)+'%');
    writeLabel('db'+l,peak>.001?db.toFixed(1):'−∞');
  }
}
function drawChords(){
  const box=$('harmonyLine');box.replaceChildren();
  for(const chord of project.chords){
    const b=document.createElement('button');
    b.className='chord';
    b.style.left=chord.start*scale+'px';
    const width=Math.max(1,(chord.end-chord.start)*scale-2);
    b.style.width=width+'px';
    const root=chord.name.match(/^[A-G][♭♯#b]?m?(?!aj)/)?.[0]||chord.name[0];
    b.textContent=width>=chord.name.length*6.5+4?chord.name:width>=root.length*6.5+3?root:'';
    if(width<b.textContent.length*9.7+6)b.style.fontSize='10.5px';
    b.title=chord.name+' · '+timeLabel(chord.start);
    b.setAttribute('aria-label',b.title);
    b.onclick=e=>{e.stopPropagation();position(chord.start);};
    box.append(b);
  }
}
function spectrumPlane({pixels,width,stop}) {
  const plane=document.createElement('canvas');
  plane.width=width;plane.height=stop;
  plane.getContext('2d').putImageData(new ImageData(pixels,width,stop),0,0);
  return plane;
}
function drawAnalysis(canvas){
  const w=score.clientWidth-2*edge,h=lanes[0].clientHeight;
  const dpr=Math.min(2,window.devicePixelRatio||1);
  canvas.style.left=edge+'px';canvas.style.width=w+'px';
  canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
  const c=canvas.getContext('2d');
  c.scale(dpr,dpr);
  c.drawImage(project.spectrum,0,0,w,h);
  const notes=project.notes[0].map(n=>n.midi);
  const low=Math.min(...notes)-3,high=Math.max(...notes)+3;
  const y=m=>h*(1-clamp((m-low)/(high-low),.05,.95));
  c.font='10px ui-monospace,monospace';
  for(let i=0;i<4;i++){
    const pos=(i+.5)/4*h;
    c.fillStyle='rgba(167,201,223,.14)';c.fillRect(0,pos,w,1);
  }
  c.beginPath();
  let prev=null;
  for(const f of project.frames){
    if(f.midi==null){prev=null;continue;}
    const x=f.t*scale;
    if(prev==null||Math.abs(f.midi-prev)>4)c.moveTo(x,y(f.midi));
    else c.lineTo(x,y(f.midi));
    prev=f.midi;
  }
  c.strokeStyle=colors[0];c.lineJoin='round';c.lineWidth=1.9;c.shadowColor=colors[0];c.shadowBlur=7;c.stroke();
  c.shadowBlur=0;
  c.fillStyle=colors[0];
  c.font='bold 10px Menlo,monospace';
  let prevX=-45;
  for(const n of project.notes[0]){
    const x=(n.start+n.end)*.5*scale;
    if(x-prevX<36||(n.end-n.start)*scale<21)continue;
    const label=noteName(n.midi),ly=Math.max(12,y(n.midi)-10);
    c.fillText(label,x-c.measureText(label).width*.5,ly);
    prevX=x;
  }
}
