// Presentation state only. Both layouts use the same player, mixer controls
// and time indices, including during keyboard navigation and loop playback.
function axisLabel(t,duration){
  // Fractional quarters on user recordings must agree with the transport.
  if(duration%4!==0)return Math.floor(t*100+.001)/100+'s';
  return timeLabel(t,false).slice(1);
}
function setDuration(duration){
  $('seek').max=duration;
  const ticks=$('ticks');
  ticks.replaceChildren();
  for(let i=0;i<=4;i++){
    const span=document.createElement('span');
    span.textContent=axisLabel(duration*i/4,duration);
    ticks.append(span);
  }
}
function syncLoop(){
  const range=player.loop,region=$('region'),clear=$('clearRegion');
  clear.hidden=region.hidden=!range;
  $('ticks').hidden=Boolean(range);
  if(range){
    region.style.left=100*range[0]/project.duration+'%';
    region.style.width=100*(range[1]-range[0])/project.duration+'%';
    const times=range.map(n=>n.toFixed(2)).join(' – ')+tr(' s',' 秒');
    clear.innerHTML=times+svg('x');
    clear.title=tr('Stop loop','取消循环');
    clear.setAttribute('aria-label',clear.title+' '+times);
  }
  refreshGraphic();
}
function drawView(t){
  const {mix}=player;
  const end=t>=project.duration;
  const running=player.playing&&player.ctx?.state==='running';
  const seek=$('seek');
  seek.value=end?seek.max:t;
  seek.style.setProperty('--v',100*t/project.duration+'%');
  seek.setAttribute('aria-valuetext',timeLabel(t)+' / '+timeLabel(project.duration));
  const chord=project.chords[currentIndex(project.chords,t)]?.name;
  const markers=[];
  let scored=0;
  for(const [i,row] of rows.entries()){
    const notes=project.notes[i],j=currentIndex(notes,t),note=notes[j];
    const soloed=!mix.raw&&mix.solo===i;
    const excluded=mix.solo>=0&&!soloed;
    const muted=!mix.raw&&!soloed&&!mix.on[i];
    const rest=tr('Rest','休止');
    const read=row.querySelector('.read'),state=row.querySelector('.state');
    const pitch=note?noteName(note.midi):rest;
    if(note)scored++;
    const hasAudio=Boolean(levels[i]),enabled=monitored(i);
    const monitor=!hasAudio?tr('No audio','无数据'):
      mix.raw?(i===0?tr('Dry','原声'):tr('Out','未监听')):excluded?tr('Out','未独听'):
      muted?tr('Muted','静音'):!enabled?tr('Silent','无声'):
      soloed?tr('Solo','独听'):note?tr('Mix','合听'):rest;
    if(note&&enabled&&hasAudio&&strength(levels[i],t/project.duration)>.001)markers.push([i,j]);
    const noteText=(note||monitor!==rest)?pitch:'—';
    if(read.textContent!==noteText){
      read.textContent=noteText;
      if(note&&running&&enabled)reveal(read,[{opacity:.61,translate:'0 3px'},{opacity:1,translate:'none'}],150);
    }
    meter(row,i,t,note,running);
    if(state.textContent!==monitor)state.textContent=monitor;
    row.classList.toggle('rest',!note);
    row.classList.toggle('silent',!enabled);
    const status=monitor===pitch?pitch:monitor+' · '+pitch;
    if(row.dataset.status!==status){
      row.dataset.status=status;
      row.querySelector('.solo').setAttribute('aria-description',status);
    }
  }
  writeLabel('chord',chord?chord+tr(' chord',' 和弦'):'');
  writeLabel('count',end?'':pad(running?markers.length:scored)+' / '+pad(rows.length));
  writeLabel('activity',end?tr('Ended','已播完'):running?tr('voices sounding','个声部正在发声'):tr('parts with notes','个声部有音符'));
  paintCursor(t,chord,markers);
  if(!$('details').hidden)paintTrackMotion(t);
}
function describeView(){
  $('graphic').setAttribute('aria-label',isDisc()?tr('Voice record','声纹唱片'):tr('Pitch ribbons','演出光带'));
  $('graphicInfo').textContent=(isDisc()
    ?tr('Clockwise from the top. Each ring shows the relative level of one voice, from the lead inward.',
      '从十二点顺时针读取，由外向内与声部顺序一致。每环表示同一轨内的相对强弱。')
    :tr('Score contour, left to right. Solo a voice in Mix & tracks for its measured dry pitch.',
      '光带展示编配音符。打开混音与轨道，独听某一轨可看原速干声实测音高。'))+
    tr(' Use the seek slider to move.','可用播放进度条定位。');
}
function setView(view){
  const studio=$('studio');
  if(studio.dataset.view===view)return;
  const group=$('views'),focused=group.contains(document.activeElement);
  takeImprint();
  studio.dataset.view=view;
  for(const button of group.children){
    button.setAttribute('aria-pressed',button.id===view);
    button.tabIndex=button.id===view?0:-1;
  }
  if(focused)$(view).focus({preventScroll:true});
  describeView();
  refreshGraphic();
  completeTurn();
}
function toggleDetails(open){
  const button=$('more');
  button.setAttribute('aria-expanded',open);
  $('details').hidden=!open;
  $('studio').classList.toggle('expanded',open);
  if(open){
    layout();paintTrackMotion(player.time);
    document.querySelector('.mixbar').scrollIntoView({block:'start'});
  }else{
    button.focus({preventScroll:true});
    $('work').scrollIntoView({block:'nearest'});
  }
}
function setupViews(){
  describeView();setupMotion();
  const group=$('views');
  for(const button of group.children)button.onclick=()=>setView(button.id);
  group.onkeydown=e=>{
    if(e.altKey||e.metaKey||e.ctrlKey)return;
    const next=isDisc()?'ribbon':'disc';
    const target={ArrowLeft:next,ArrowRight:next,Home:'disc',End:'ribbon'}[e.key];
    if(target){e.preventDefault();setView(target);}
  };
  $('more').onclick=()=>toggleDetails($('details').hidden);
  $('hideDetails').onclick=()=>toggleDetails(false);
  $('clearRegion').onclick=()=>$('repeat').click();
  $('seek').oninput=e=>position(Math.min(e.target.valueAsNumber,project.duration));
  const art=$('artwork');
  function locate(e){
    const rect=art.getBoundingClientRect();
    const g=chartGeometry;
    const at=g?.timeAt((e.clientX-rect.left)*g.width/rect.width,(e.clientY-rect.top)*g.height/rect.height,isDisc());
    if(at==null)return false;
    position(at);
    return true;
  }
  let touching=false;
  art.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0||e.target.closest('#spindle'))return;
    // A vertical touch scroll must not change a song or discard a loop.
    touching=e.pointerType==='touch';
    if(touching||locate(e))art.setPointerCapture(e.pointerId);
  };
  art.onpointerup=e=>{
    if(touching&&art.hasPointerCapture(e.pointerId)&&locate(e))confirmPoint(e);
    touching=false;
  };
  art.onpointermove=e=>{
    if(!touching&&art.hasPointerCapture(e.pointerId))locate(e);
  };
  art.onpointercancel=()=>{touching=false;};
  new ResizeObserver(refreshGraphic).observe(art);
  document.fonts.ready.then(()=>{backing=null;refreshGraphic();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)updatePosition(true);});
}
