const $=id=>document.getElementById(id);
const svg=name=>`<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const trackNames=()=>[tr('Lead','主旋律'),tr('Low','低音和声'),tr('Mid','中音和声'),
  tr('High','高音和声'),tr('Runs','转音和声'),tr('Free','自由和声')];
let names=trackNames();
// Project and audio channels have a fixed role order, independent of visual order.
const roles=['lead','low','mid','high','runs','free'];
const token=name=>getComputedStyle(document.body).getPropertyValue('--drifter-color-'+name).trim();
const voiceColors=Object.fromEntries(roles.map(role=>[role,token('voice-'+role)]));
const colors=roles.map(role=>voiceColors[role]);
const roots='C D♭ D E♭ E F G♭ G A♭ A B♭ B'.split(' ');
const sharpRoots='C C♯ D D♯ E F F♯ G G♯ A A♯ B'.split(' ');
const keyName=k=>roots[Number(k.split(':')[0])] + (k.endsWith('min')?tr(' minor',' 小调'):tr(' major',' 大调'));
const noteName=n=>{
  const useSharps=[2,4,7,9,11].includes((Number(project.key.split(':')[0])+(project.key.endsWith('min')?3:0))%12);
  return (useSharps?sharpRoots:roots)[n%12]+(Math.floor(n/12)-1);
};
const pad=n=>String(n).padStart(2,'0');
const timeLabel=(t,decimal=true)=>{
  const tenths=Math.floor(t*100+.001);
  return pad(Math.floor(tenths/6000))+':'+pad(Math.floor(tenths%6000/100))+(decimal?'.'+pad(tenths%100):'');
};
const player=new Player();
let project, focusTrack=1;
let scale=1, edge=0, lastFollow=0, paneWidth=0, scrollable=false;
const rows=[],lanes=[],bars=[];
const scrollpane=$('scroll'), score=$('score');
const grid=document.createElement('div');
grid.className='gridlines';

let guideTimer;
const timelineTip=()=>tr('Tap headphones to solo a part, or a note to sing along.','点击耳机独听声部，点击音符跟唱');
let tipDefault=timelineTip();
const soloTip=i=>tr(`Soloing ${names[i]}. Tap the headphones again to restore the mix.`,`正在独听${names[i]}，再点耳机恢复组合`);
const volumeLabel=i=>tr(`${names[i]} volume`,`${names[i]}音量`);
const allLabel=()=>player.mix?.solo<0 && player.mix.on.every(Boolean)?tr('All off','全部关闭'):tr('All on','全部开启');
function hint(message) {
  clearTimeout(guideTimer);
  $('hint').textContent=message || tipDefault;
  $('hint').parentElement.classList.toggle('detail',Boolean(message));
  if(message) guideTimer=setTimeout(()=>hint(),5200);
}
function togglePart(i) {
  player.mix.raw=false;
  player.mix.solo=-1;
  player.mix.on[i]=!player.mix.on[i];
  if(i>0) focusTrack=i;
  updateMix();
}
function solo(i) {
  player.mix.raw=false;
  player.mix.solo=player.mix.solo===i ? -1 : i;
  focusTrack=i;
  updateMix();
  hint(player.mix.solo<0?tr('Previous mix restored.','已恢复之前的组合'):soloTip(i));
}
function updateMix() {
  const {mix}=player;
  hint();
  if(!mix.raw&&mix.on.some((_,i)=>trackGain(mix,i)>0))$('toast').hidden=true;
  rows.forEach((row,i)=>{
    const enabled=mix.raw?i===0:onTrack(mix,i);
    const selected=!mix.raw&&mix.solo===i;
    const slider=row.querySelector('input');
    slider.value=mix.level[i];
    slider.style.setProperty('--v',slider.value+'%');
    slider.title=volumeLabel(i)+' '+slider.value+'%';
    slider.setAttribute('aria-valuetext',slider.value+'%');
    row.querySelector('.pct').textContent=slider.value+'%';
    row.querySelector('.solo').setAttribute('aria-pressed',selected);
    row.querySelector('.name').setAttribute('aria-pressed',mix.on[i]);
    row.classList.toggle('quiet',!enabled);
    trackLabels[i].setAttribute('aria-pressed',selected);
    lanes[i].classList.toggle('muted',!enabled);
  });
  $('all').textContent=allLabel();
  paintMix();player.update();inspectPart();mixFeedback();
  refreshGraphic();
}
function labelBar(button,note,i){
  button.title=`${names[i]} · ${noteName(note.midi)} · ${timeLabel(note.start)}`;
  button.setAttribute('aria-label',button.title);
}
// Update in place so playback, focus, scroll, solo traces and note events survive.
function refreshTimelineLabels(){
  names=trackNames();
  tipDefault=timelineTip();
  const tip=$('hint'),mix=player.mix;
  if(tip.parentElement.classList.contains('detail') && mix?.raw)tip.textContent=dryTip();
  else if(tip.parentElement.classList.contains('detail') && mix?.solo>=0)tip.textContent=soloTip(mix.solo);
  else hint();
  $('all').textContent=allLabel();
  rows.forEach((row,i)=>{
    const name=names[i],label=row.querySelector('.name');
    const soloButton=row.querySelector('.solo'),slider=row.querySelector('input');
    label.title=tr(`Mute or restore ${name} (${i})`,`静音或恢复${name}（${i}）`);
    trackLabels[i].textContent=name;
    label.querySelector('span').textContent=name;
    soloButton.setAttribute('aria-label',tr(`Solo ${name}`,`独听${name}`));
    soloButton.title=tr(`Solo ${name}. Tap again to restore. Hold during playback to audition.`,`独听${name}，再点恢复。播放时按住试听，松开还原`);
    trackLabels[i].title=soloButton.title;
    trackLabels[i].setAttribute('aria-label',soloButton.getAttribute('aria-label'));
    slider.setAttribute('aria-label',volumeLabel(i));
    slider.title=volumeLabel(i)+' '+slider.value+'%';
  });
  const chordLabel=$('heads').querySelector('.chordLabel');
  if(chordLabel)chordLabel.innerHTML=tr('Chords','和弦');
  lanes[0]?.firstElementChild.setAttribute('aria-label',tr('Lead waveform','主旋律波形'));
  bars.forEach((list,i)=>list.forEach(({button,note})=>labelBar(button,note,i)));
  refreshPitchLabels();
  if(project){
    previousTime=-1;
    drawSelection();
    updatePosition();
  }
}
const trackLabels=[];
function controls() {
  score.append(grid);
  names.forEach((name,i)=>{
    const row=document.createElement('div');
    row.className='row';
    row.dataset.role=roles[i];
    row.style.setProperty('--color',voiceColors[roles[i]]);
    row.innerHTML=`<button class="name"><span></span></button>
      <input type="range" min="0" max="100">
      <span class="pct"></span><span class="read"></span>
      <button class="solo">${svg('phones')}<span class="state"></span></button>`;
    row.querySelector('.name').onclick=()=>togglePart(i);
    const head=document.createElement('button');
    head.className='trackLabel';
    head.dataset.role=roles[i];
    head.style.setProperty('--color',voiceColors[roles[i]]);
    head.onclick=()=>solo(i);
    $('heads').append(head);
    trackLabels.push(head);
    row.querySelector('.solo').onclick=()=>solo(i);
    row.querySelector('input').oninput=e=>{
      player.mix.raw=false;
      player.mix.level[i]=Number(e.target.value);
      updateMix();
    };
    $('rows').append(row);
    if(!i)$('heads').insertAdjacentHTML('beforeend','<div class="chordLabel"></div>');
    rows.push(row);
    const lane=document.createElement('div');
    lane.className='lane';
    lane.style.setProperty('--color',colors[i]);
    lane.innerHTML=i?'<div class="notes"></div>':'<canvas></canvas>';
    $('lanes').append(lane);
    if(!i)$('lanes').insertAdjacentHTML('beforeend','<div id="chordStrip"><div id="harmonyLine"></div></div>');
    lanes.push(lane);
  });
  refreshTimelineLabels();
  $('all').onclick=()=>{
    player.mix.raw=false;
    const on=player.mix.solo>=0 || !player.mix.on.every(Boolean);
    player.mix.solo=-1;
    player.mix.on.fill(on);
    updateMix();
  };
}
function pitchY(low,high,midi){
  return 50+((low+high)/2-midi)*Math.min(61/Math.max(1,high-low),8);
}
function fillBars() {
  previousTime=-1;
  activeBars.length=0;
  activeChord=null;
  bars.length=0;
  project.notes.forEach((notes,i)=>{
    const list=[];
    bars.push(list);
    if(i===0) return;
    const pitches=notes.map(n=>n.midi), low=Math.min(...pitches), high=Math.max(...pitches);
    const container=lanes[i].firstElementChild;
    container.replaceChildren();
    for(const note of notes) {
      const button=document.createElement('button');
      button.className='bar';
      const y=pitchY(low,high,note.midi);
      button.style.top=y+'%';
      button.style.left=100*note.start/project.duration+'%';
      button.style.width=`max(3px, calc(${100*(note.end-note.start)/project.duration}% - 3px))`;
      labelBar(button,note,i);
      button.onclick=e=>{e.stopPropagation();listenNote(note,i);};
      container.append(button);
      list.push({note,button});
    }
  });
}
function layout() {
  if(!project||takeSession||$('details').hidden)return;
  paneWidth=scrollpane.clientWidth;
  const minWidth=Math.ceil(48*project.duration+42);
  scrollable=minWidth>paneWidth;
  score.style.width=Math.max(paneWidth,minWidth)+'px';
  edge=parseFloat(getComputedStyle(lanes[1].firstElementChild).left);
  const w=score.clientWidth-2*edge;
  scale=w/project.duration;
  const step=[.1,.2,.5,1,2,5,10].find(s=>s*scale>=59) || 10;
  grid.style.left=grid.style.right=edge+'px';
  grid.style.setProperty('--step',scale*step+'px');score.style.setProperty('--micro',scale*step/10+'px');score.style.setProperty('--half',scale*step/2+'px');
  $('ruler').replaceChildren();
  for(let k=0;k*step<=project.duration+.0001;k++){
    const tick=document.createElement('span');
    tick.className='tick';
    tick.style.left=(edge+k*step*scale)+'px';
    tick.textContent=timeLabel(k*step,step<1);
    $('ruler').append(tick);
  }
  $('ruler').setAttribute('aria-valuemax',project.duration);
  bars.flat().forEach(({button,note})=>{
    const label=noteName(note.midi);
    const fits=(note.end-note.start)*scale>=(label.length===3?34:25);
    const short=label.slice(0,-1);
    button.textContent=fits?label:((note.end-note.start)*scale>=(short.length===1?16:24)?short:'');
  });
  drawAnalysis(lanes[0].firstElementChild);drawChords();drawSolo();
  previousTime=-1;
  drawSelection();
  updatePosition();
}
function drawSelection() {
  const selected=player.loop && (player.loop[0]>0 || player.loop[1]<project.duration);
  $('range').setAttribute('aria-pressed',Boolean(selected));
  $('repeat').setAttribute('aria-pressed',Boolean(player.loop));
  syncLoop();
  $('shade').hidden=!selected;
  if(selected){
    $('shade').style.left=(edge+scale*player.loop[0])+'px';
    $('shade').style.width=scale*(player.loop[1]-player.loop[0])+'px';
  }
}
// The notes of each voice, including uploaded scores, are sorted and disjoint.
function currentIndex(list,t){
  let lo=0,hi=list.length;
  while(lo<hi){
    const mid=(lo+hi)>>>1;
    if(list[mid].end<=t)lo=mid+1;else hi=mid;
  }
  return list[lo]?.start<=t?lo:-1;
}
const activeBars=[];
let previousTime=-1,activeChord;
function light(old,next,cls){
  if(old!==next){old?.classList.remove(cls);next?.classList.add(cls);}
  return next;
}
function updatePosition(follow=false) {
  if(!project)return;
  const t=player.time, x=edge+t*scale, clock=timeLabel(t);
  drawView(t);
  if(follow && !$('details').hidden && scrollable && Date.now()>lastFollow){
    const left=scrollpane.scrollLeft,width=paneWidth;
    if(x<left || x>left+width-10)scrollpane.scrollLeft=Math.max(0,x-width*.18);
  }
  $('cursor').style.transform=`translateX(${x-1}px)`;
  if($('now').textContent!==clock || previousTime<0){
    $('now').textContent=clock;
    $('ruler').setAttribute('aria-valuenow',t.toFixed(2));
    $('ruler').setAttribute('aria-valuetext',clock);
  }
  if(Math.abs(t-previousTime)>.02 || !player.playing || t===0) {
    for(let i=1;i<bars.length;i++){
      const j=currentIndex(project.notes[i],t);
      activeBars[i]=light(activeBars[i],bars[i][j]?.button,'active');
    }
    previousTime=t;
    const index=currentIndex(project.chords,t);
    activeChord=light(activeChord,$('harmonyLine').children[index],'selected');
    readMeter(t,project.chords[index]);
    if($('phrases'))highlightScore(t);
  }
}
function position(t,resume=player.playing) {
  if(player.loop && (t<player.loop[0] || t>=player.loop[1])) {
    player.loop=null;
    drawSelection();
  }
  player.seek(t,resume);
  lastFollow=0;
  updatePlay();
}
score.onclick=e=>position(clamp((e.clientX-score.getBoundingClientRect().left-edge)/scale,0,project.duration));
$('ruler').onkeydown=e=>{
  if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
    e.preventDefault();
    position(e.key==='Home'?0:e.key==='End'?project.duration:player.time+(e.key==='ArrowLeft'?-.5:.5));
  }
};
for(const type of ['wheel','touchstart'])scrollpane.addEventListener(type,()=>lastFollow=Date.now()+3000,{passive:true});
new ResizeObserver(layout).observe(scrollpane);
