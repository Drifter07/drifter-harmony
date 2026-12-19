const embedded=$('embedded').textContent;
$('embedded').textContent='';
const cleanPage='<!doctype html>\n'+document.documentElement.outerHTML;
const panel=$('panel'), content=$('content');
const workerURL=URL.createObjectURL(new Blob([$('worker').textContent],{type:'text/javascript'}));
let busy=false, toastTimer, frameId, cleanup=null;
function toast(text) {
  clearTimeout(toastTimer);
  $('toast').hidden=false;
  $('toast').textContent=text;
  toastTimer=setTimeout(()=>$('toast').hidden=true,4600);
}
function showBusy(message) {
  busy=Boolean(message);
  $('studio').inert=busy;
  $('busy').hidden=!busy||Boolean(takeSession);
  if(busy&&takeSession)writeInput(tr('Arranging','正在编配'),message);
  $('busy').firstElementChild.textContent=message||'';
}
function closePanel(){
  if(cleanup)cleanup();
  player.stopPreview();
  cleanup=null;
  if(!panel.open)return;
  // Release modal focus and audio immediately, but keep the outgoing frame
  // intact during the native dialog's fade. A new panel owns its own nodes.
  const previous=content.firstElementChild;
  panel.close();
  panel.inert=true;
  const clear=()=>{
    if(panel.open||content.firstElementChild!==previous)return;
    panel.classList.remove('publishing','noMix');
    content.replaceChildren();
  };
  const fade=panel.getAnimations?.().find(animation=>animation.transitionProperty==='opacity');
  if(fade)fade.finished.then(clear,clear);
  else clear();
}
function showPanel(title,html,wide=false) {
  closePanel();
  panel.classList.remove('publishing','noMix');
  content.style.removeProperty('--color');
  $('paneltitle').textContent=title;
  content.innerHTML=html;
  panel.classList.toggle('wide',wide);
  panel.inert=false;
  panel.showModal();
}
$('close').onclick=closePanel;
panel.oncancel=e=>{e.preventDefault();closePanel();};
panel.onclick=e=>{
  if(e.target===panel){
    const b=panel.getBoundingClientRect();
    if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)closePanel();
  }
};
function runWorker(data) {
  return new Promise((resolve,reject)=>{
    const worker=new Worker(workerURL);
    worker.onerror=()=>{worker.terminate();reject(Error(tr('Audio processing failed. Try opening this file in a recent version of Chrome or Safari.','声音处理未完成，请用新版 Chrome 或 Safari 打开此文件。')));};
    worker.onmessage=e=>{
      if(e.data.progress){
        showBusy(tr(`Rendering ${names[e.data.progress]}…`,`正在生成${names[e.data.progress]}…`));
        return;
      }
      worker.terminate();
      if(e.data.error)reject(Error(e.data.error));
      else resolve(e.data);
    };
    worker.postMessage({...data,locale:currentLocale});
  });
}
const styleLabel={
  get bloom(){return tr('Bloom','渐入合唱');},
  get classic(){return tr('Close','贴唱');},
  get chart(){return tr('Custom','手编');}
};
function refreshProjectTitle(){
  const labels={
    '示例':tr('Synth demo','合成示例'),'录音':tr('Recording','录音'),'导入':tr('Import','导入'),
    '曲线试听':tr('Contour','曲线试听'),'作品':tr('Project','作品')
  };
  if(project.defaultTitle){
    project.title=project.kind==='示例'?tr('Summer Echoes','夏夜回声'):tr('My vocal','我的清唱');
  }
  const demo=project.defaultTitle && project.kind==='示例';
  const title=$('title');
  title.textContent=demo?'Summer Echoes':project.title;
  title.lang=/[\u3400-\u9fff]/.test(title.textContent)?'zh-CN':'en';
  title.classList.toggle('long',title.textContent.length>(title.lang==='en'?23:10));
  $('subtitle').hidden=!demo||currentLocale!=='zh';
  $('kind').textContent=labels[project.kind]||project.kind;
  document.title=project.title+' · Drifter Harmony';
}
function refreshStudioLabels(){
  for(const option of $('key').options)
    option.textContent=option.value==='auto'?tr('Auto','自动识别'):keyName(option.value);
  if(!project)return;
  refreshProjectTitle();
  showStyle();
  $('play').setAttribute('aria-label',player.playing?tr('Pause','暂停'):tr('Play','播放'));
}
function audibleTracks(p=project){
  const tracks=p.tracks.slice();
  if(p.tune)tracks[0]=p.tuned;
  return [...tracks,p.raw];
}
function showStyle(){
  $('chart').hidden=!project.authored;
  for(const id of Object.keys(styleLabel))$(id).setAttribute('aria-pressed',project.mode===id);
  $('tune').setAttribute('aria-checked',project.tune);
  $('key').value=project.key;
  $('bloom').lastChild.textContent=project.linked?tr('Linked','协同合唱'):styleLabel.bloom;
}
// Bloom's pitch contour follows the audible lead. Keep tuned and original
// backing tracks separate when switching modes, keys or linked slides.
function arrangementId(mode,linked,tune,key){
  return mode+(linked?'+':'')+(mode==='bloom'&&!tune?'-':'')+key;
}
async function openProject({source,title=tr('Summer Echoes','夏夜回声'),kind='示例',key='auto',mix,score,
  authored=score,chartMix,mode=score?'chart':'bloom',tune=false,keep=false,linked=false}={}) {
  if(busy)return;
  const prior=project;
  $('loadIssue').hidden=true;
  const resume=keep && player.playing;
  player.pause();updatePlay();
  const speed=keep?player.speed:1, previous=player.offset;
  showBusy(keep?tr('Arranging…','正在编配…'):tr('Detecting melody and pitch…','正在提取旋律与音高…'));
  try{
    const csv=source instanceof File && /\.csv$/i.test(source.name);
    if(csv && source.size>8*1024*1024)throw Error(tr('Import a pitch contour up to 8 MB.','请导入 8 MB 以内的 Drifter Harmony 曲线。'));
    const samples=csv?fromContour(await source.text()):source instanceof Blob ? await decode(source,kind==='录音') : source;
    if(csv)kind='曲线试听';
    const versions=keep?prior.versions:new Map();
    const cache=keep?prior.cache:new Map();
    let result=cache.get(arrangementId(mode,linked,tune,key));
    if(!result){
      const analysis=keep?leadAnalysis(prior):null;
      result=await runWorker({samples,key,score,mode,linked,tune,analysis,deferTuning:true,normalized:kind==='作品'});
      if(keep)Object.assign(result,{planning:prior.planning??result.planning,frames:prior.frames,hop:prior.hop,raw:prior.raw,spectrum:prior.spectrum});
      else{
        result.spectrum=spectrumPlane(result.image);
        delete result.image;
      }
      remember(cache,arrangementId(mode,linked,tune,result.key),result);
    }
    const all=audibleTracks({...result,tune});
    const tracks=speed===1?all:(await runWorker({tracks:all,speed})).tracks;
    player.load(tracks,speed);
    player.duration=result.duration;
    const changing=keep&&prior.mode!==mode;
    if(changing)versions.set(prior.mode,{mix:player.mix,initial:prior.initial,tune:prior.tune,linked:prior.linked});
    const saved=versions.get(mode);
    player.mix=mix||saved?.mix||(mode==='chart'&&chartMix?structuredClone(chartMix):freshMix(mode));
    const guarded=!keep && !mix && !score && result.caution;
    if(guarded)player.mix.on=[true,false,true,false,false,false];
    if(!keep){
      focusTrack=1;player.loop=null;scrollpane.scrollLeft=0;
      player.offset=0;hint();
    } else player.offset=previous;
    const initial=keep&&!changing?prior.initial:saved?.initial||structuredClone(player.mix);
    project={...result,title,kind,score,authored,chartMix,initial,tune,mode,versions,cache,
      linked,autoKey:mode==='chart'?(keep?prior.autoKey:result.key):result.key};
    project.defaultTitle=keep?prior.defaultTitle:kind==='示例'||kind==='录音';
    refreshProjectTitle();
    $('total').textContent=timeLabel(project.duration,!Number.isInteger(project.duration));
    setDuration(project.duration);
    showStyle();
    $('speed').value=String(speed);
    const ghost=takeSession?dockTake():null;
    fillBars();drawSelection();updateMix();layout();
    if(ghost)await revealTake(ghost);
    if(keep) hint(styleLabel[mode]+' · '+keyName(result.key)+' · '+project.chords.length+tr(project.chords.length===1?' chord':' chords',' 段和弦'));
    else if(guarded)toast(tr('Uncertain pitch. Start with Lead + Mid, or try an isolated vocal. Other parts remain available.','音高不够稳定，先听主唱与中声部。可手动打开其他轨，或换一段清唱。'));
    else if(kind==='录音')hint(tr('Arrangement ready · ','编配完成 · ')+keyName(result.key)+tr(' · Press Space to play',' · 空格播放'));
    else if(kind==='曲线试听')toast(tr('This preview uses synthesized notes. The pitch contour contains no recorded voice.','已按曲线合成示范音，不包含原始人声。'));
    else if(kind!=='示例' && kind!=='作品')toast(result.voiced/result.duration<.16?tr('Very little singing detected. Try a clearer solo vocal.','有声片段较少，请检查原唱或尝试更清晰的清唱。'):tr('Arrangement ready · ','编配完成 · ')+keyName(result.key));
  }catch(err){
    if(takeSession){takeError(takeSession,err.message);}
    else if(prior){
      showStyle();
      if(!keep)showImportIssue(err.message);
      else toast(err.message);
    }else{
      showPanel(tr('Could not open project','未能打开作品'),`<p id="loadError"></p><button id="retry" class="primary">${tr('Load demo','打开内置示例')}</button>`);
      $('loadError').textContent=err.message;
      $('retry').onclick=()=>{closePanel();openProject();};
    }
  }finally{
    showBusy();
    if(resume)player.play();
    updatePlay();
  }
}
function updatePlay(){
  cancelAnimationFrame(frameId);
  const glyph=player.playing?'pause':'play';
  if($('play').dataset.glyph!==glyph){
    $('play').dataset.glyph=glyph;
    $('play').innerHTML=svg(glyph);
    reveal($('play').firstElementChild,[{opacity:.2,scale:'.54'},{opacity:1,scale:'1'}],240);
  }
  $('play').setAttribute('aria-label',player.playing?tr('Pause','暂停'):tr('Play','播放'));
  if($('scorePlay'))$('scorePlay').textContent=player.playing?tr('Pause','暂停'):tr('Play','播放');
  const tick=()=>{
    updatePosition(true);
    if(player.playing)frameId=requestAnimationFrame(tick);
  };
  tick();
}
function togglePlay(){
  if(!project || busy)return;
  if(player.playing)player.pause();
  else {
    if(!player.mix.raw&&!names.some((_,i)=>trackGain(player.mix,i)>0)){
      if(panel.open)closePanel();
      toast(tr('Turn on at least one part and raise its volume.','请先开启一个声部并调高音量。'));return;
    }
    player.play();
  }
  updatePlay();
}
function loopBetween(loop,play=player.playing) {
  player.pause();
  player.loop=loop;
  if(loop)player.offset=loop[0];
  drawSelection();
  if(play)player.play();
  updatePlay();
}
player.onend=updatePlay;
$('play').onclick=togglePlay;
$('reset').onclick=()=>position(player.loop?.[0]||0);
$('repeat').onclick=()=>{
  const t=player.time, running=player.playing;
  player.pause();
  player.loop=player.loop?null:[0,project.duration];
  position(t,running);drawSelection();
  hint(player.loop?tr('Looping the full track','整段循环已开启'):tr('Loop off','已关闭循环'));
};
$('speed').onchange=async e=>{
  const speed=Number(e.target.value), running=player.playing;
  player.pause();updatePlay();
  showBusy(tr('Changing speed while preserving pitch…','正在调整速度，保持音高…'));
  try{
    const all=audibleTracks();
    const tracks=speed===1?all:(await runWorker({tracks:all,speed})).tracks;
    player.load(tracks,speed);
  }catch(err){e.target.value=String(player.speed);toast(err.message);}
  finally{
    showBusy();if(running)player.play();updatePlay();
  }
};
function listenNote(note,i) {
  focusTrack=i;
  position(note.start,false);
  player.preview(note.midi);
  const info=describe(note,i);
  hint(info);
  if($('noteInfo'))$('noteInfo').textContent=info;
}
// A singer can anticipate a chord, or enter in the gap just before a vowel.
function atEntrance(n,list){
  const end=Math.min(n.start+.08,n.end);
  let best, score=-.1;
  for(const x of list){
    if(x.start>end+.1)break;
    const overlap=Math.min(end,x.end)-Math.max(n.start,x.start);
    if(overlap>score){best=x;score=overlap;}
  }
  return best;
}
function describe(n,i) {
  const main=atEntrance(n,project.notes[0]);
  const chord=atEntrance(n,project.chords);
  let label=names[i]+' '+noteName(n.midi);
  if(i && main) {
    const distance=n.midi-main.midi;
    const intervals=tr(
      ['Unison','Minor 2nd','Major 2nd','Minor 3rd','Major 3rd','Perfect 4th','Tritone','Perfect 5th',
        'Minor 6th','Major 6th','Minor 7th','Major 7th','Octave','Minor 9th','Major 9th','Minor 10th','Major 10th','Perfect 11th'],
      ['同音','小二度','大二度','小三度','大三度','纯四度','三全音','纯五度','小六度','大六度','小七度','大七度','纯八度','小九度','大九度','小十度','大十度','纯十一度']);
    const interval=intervals[Math.abs(distance)]||Math.abs(distance)+tr(' semitones',' 半音');
    const direction=distance>0?tr('above','上方'):distance<0?tr('below','下方'):tr('with','');
    const lead=noteName(main.midi);
    label+=tr(` · ${interval} ${direction} lead ${lead}`,` · 主旋律 ${lead} ${direction}${interval}`);
  }
  if(chord)label+=' · '+chord.name+tr(' chord',' 和弦');
  return label;
}
function menu() {
  showPanel(tr('Project & parts','作品与声部'),`
    <label class="field">${tr('Project name','作品名称')}<input id="rename" type="text" maxlength="60" autocomplete="off"></label>
    <p>${tr('Record or import up to 60 seconds of solo singing. Close follows your melody. Bloom brings voices in one by one. Export your work before closing.','录下或导入 60 秒以内的清唱。贴唱紧跟旋律，渐入合唱让各声部依次加入。关闭前请导出保存。')}</p>
    <div id="slides" ${project.mode==='bloom'?'':'hidden'}>
      <div class="split">${tr('Mid & high slides','中高声部滑音')}<div class="takes" role="group" aria-label="${tr('Mid & high slides','中高声部滑音')}">
        <button id="original" aria-pressed="${!project.linked}">${tr('Original','原版')}</button>
        <button id="linked" aria-pressed="${project.linked}">${tr('Linked','协同')}</button>
      </div></div>
      <p>${tr('Linked lets the mid and high parts follow more of the lead’s slides. Press H during playback to compare.','协同让中、高声部更多地跟随主唱滑音。播放时按 H 原位对比。')}</p>
    </div>
    <div class="footbuttons compact"><button class="outline" id="combo13">01 ＋ 03</button><button class="outline" id="combo24">02 ＋ 04</button><button class="outline" id="combo0">${tr('Reset mix','还原混音')}</button></div>
    <p>${tr('Each pair includes the lead. Mute the first row to hear just the harmonies. Press 1–5 to toggle harmonies, 0 for the lead and Space to play or pause.','组合会保留主旋律。想听纯和声，关掉第一行即可。数字键 1 到 5 切换和声，0 切换主旋律，空格播放或暂停。')}</p>
    <p>${tr('Summer Echoes uses synthesized vowels. When you import a vocal, Drifter Harmony keeps it as the lead and uses pitch detection, chord analysis and pitch shifting to create the harmonies.','示例《夏夜回声》用合成元音演唱。导入后，主唱保留你的录音，和声由音高分析、和弦规则和原声变调生成。')}</p>
    <div class="footbuttons"><button class="outline" id="demo">${tr('Load demo','载入示例')}</button><button class="primary" id="done">${tr('Done','完成')}</button></div>`);
  $('rename').value=project.title;
  const rename=()=>{
    const title=$('rename').value.trim()||project.title;
    if(title!==project.title)project.defaultTitle=false;
    project.title=title;
    refreshProjectTitle();
    closePanel();
  };
  $('done').onclick=rename;
  for(const id of ['original','linked'])$(id).onclick=()=>{
    rename();
    if((id==='linked')!==project.linked)compareSlides();
  };
  $('rename').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)rename();};
  $('demo').onclick=()=>{closePanel();openProject();};
  for(const pair of ['13','24','0'])$('combo'+pair).onclick=()=>{
    player.mix.raw=false;
    if(pair==='0')player.mix=structuredClone(project.initial);
    else{player.mix.solo=-1;player.mix.on=names.map((_,i)=>i===0||pair.includes(String(i)));}
    rename();updateMix();
  };
}
$('project').onclick=menu;
for(const key of ['auto',...['maj','min'].flatMap(mode=>roots.map((_,i)=>i+':'+mode))]){
  $('key').add(new Option(key==='auto'?tr('Auto','自动识别'):keyName(key),key));
}
function nextTake(){
  if(!project || project.mode==='chart')return {};
  const {mode,linked}=project;
  return {mode,tune:false,linked};
}
function leadAnalysis(p){return {frames:p.frames,planning:p.planning,hop:p.hop};}
function remember(cache,id,data){
  if(data.duration>24)return;
  cache.set(id,data);
  if(cache.size>3)cache.delete(cache.keys().next().value);
}
async function compareSlides(){
  if(busy || project.mode!=='bloom')return;
  const p=project,linked=!p.linked, id=arrangementId('bloom',linked,p.tune,p.key);
  busy=true;
  $('studio').inert=true;
  try{
    let changed=p.cache.get(id);
    if(!changed){
      hint(tr('Adjusting middle and high parts…','正在调整中高声部…'));
      const pair={key:p.key,guide:p.notes[0],chords:p.chords,parts:p.notes.slice(1)};
      const result=await runWorker({mode:'bloom',linked,tune:p.tune,analysis:{frames:p.frames,hop:p.hop},pair,samples:p.raw});
      const {key,notes,chords,raw,spectrum,duration,voiced,frames,hop,tuned,caution}=p;
      const tracks=p.tracks.slice();
      tracks.splice(2,2,...result.tracks);
      changed={planning:p.planning,key,notes,chords,raw,spectrum,duration,voiced,frames,hop,tuned,tracks,caution};
      remember(p.cache,id,changed);
    }
    let tracks=changed.tracks.slice(2,4);
    if(player.speed!==1)tracks=(await runWorker({tracks,speed:player.speed})).tracks;
    player.swapPair(tracks);
    p.tracks=changed.tracks;
    p.linked=linked;
    showStyle();inspectPart();refreshGraphic();
    hint(linked?tr('Linked slides · Press H for original','协同滑音 · 按 H 对照原版'):tr('Original slides · Press H for linked','原版滑音 · 按 H 对照协同'));
  }catch(e){toast(e.message);}
  finally{busy=false;$('studio').inert=false;}
}
function switchStyle(mode,key=project.autoKey){
  if(!project||busy)return;
  const {authored,title,kind,raw,chartMix}=project;
  const saved=mode===project.mode?project:project.versions.get(mode);
  const linked=saved?.linked??false;
  const tune=saved?.tune??false;
  const score=mode==='chart'?authored:undefined;
  if(mode==='chart'&&!score)return;
  openProject({source:raw,title,kind,score,authored,chartMix,tune,mode,linked,
    key:score?.key||key,mix:mode===project.mode?player.mix:undefined,keep:true});
}
for(const id of Object.keys(styleLabel))$(id).onclick=()=>{
  if(id!==project.mode)switchStyle(id);
  else if(id==='bloom')compareSlides();
};
$('key').onchange=e=>switchStyle(project.mode==='chart'?'bloom':project.mode,e.target.value);
$('tune').onclick=async()=>{
  const next=!project.tune, playing=player.playing;
  if(project.mode==='bloom'){
    const {raw,title,kind,key,authored,chartMix,linked}=project;
    await openProject({source:raw,title,kind,key,authored,chartMix,linked,mode:'bloom',
      tune:next,keep:true,mix:{...player.mix,raw:false}});
    return;
  }
  const track=next?project.tuned:project.tracks[0];
  player.pause();updatePlay();
  try{
    if(player.speed!==1)showBusy(tr('Adjusting the lead…','正在调整主唱…'));
    const src=player.speed===1?track:(await runWorker({tracks:[track],speed:player.speed})).tracks[0];
    player.buffers[0].copyToChannel(src,0);
    project.tune=next;
    player.mix.raw=false;
    showStyle();updateMix();
    hint(next?tr('Gentle tuning on · The spectrum shows your original vocal','轻修音已开启 · 声谱显示原唱'):tr('Original lead pitch restored','已恢复主唱的原始音高'));
  }catch(err){toast(err.message);}
  finally{showBusy();if(playing)player.play();updatePlay();}
};
function showImportIssue(message){
  $('issueText').textContent=message;
  $('loadIssue').hidden=false;
  $('loadIssue').scrollIntoView({block:'nearest'});
}
$('dismissIssue').onclick=()=>{
  $('loadIssue').hidden=true;
  $('import').focus({preventScroll:true});
};
$('chooseAgain').onclick=$('import').onclick=()=>$('file').click();
async function importFile(file){
  if(!file || busy || panel.open||takeSession)return;
  if(/\.html?$/i.test(file.name)){
    try{
      if(file.size>24000000)throw Error(tr('This project file is too large.','互动文件过大。'));
      const loaded=await readSession((await file.text()).trim());
      return await openProject(loaded);
    }catch(e){showImportIssue(tr('Could not read this file. Choose an interactive Drifter Harmony project.','无法读取互动作品，请确认文件来自 Drifter Harmony。'));return;}
  }
  if(file&&!busy&&!panel.open) openProject({source:file,title:file.name.replace(/\.[^.]+$/,'').slice(0,60)||tr('My vocal','我的清唱'),kind:'导入',...nextTake()});
}
$('file').onchange=e=>{importFile(e.target.files[0]);e.target.value='';};
let dragDepth=0;
window.addEventListener('dragenter',e=>{
  if(!e.dataTransfer.types.includes('Files'))return;
  dragDepth++;
  if(!busy&&!panel.open&&!takeSession)$('drop').hidden=false;
});
window.addEventListener('dragover',e=>e.preventDefault());
window.addEventListener('dragleave',()=>{if(--dragDepth<=0){dragDepth=0;$('drop').hidden=true;}});
window.addEventListener('drop',e=>{
  e.preventDefault();dragDepth=0;$('drop').hidden=true;importFile(e.dataTransfer.files[0]);
});
document.addEventListener('keydown',e=>{
  if(takeSession){
    if(!busy&&!e.repeat&&e.code==='Escape'){e.preventDefault();closeTake();}
    else if(!busy&&!e.repeat&&e.code==='Space'&&!$('recBtn').disabled){
      e.preventDefault();confirmTake(takeSession);
    }
    return;
  }
  if(panel.open||busy||!project||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||e.repeat)return;
  if(e.target.matches('select,textarea,input:not([type=range]),[contenteditable]'))return;
  if(e.code==='KeyF'){focusMode(!$('studio').classList.contains('theater'));return;}
  if(e.code==='Escape'&&$('studio').classList.contains('theater')){focusMode(false);return;}
  if(e.code==='KeyV'){setView(isDisc()?'ribbon':'disc');return;}
  if(e.target.tagName==='INPUT')return;
  if(e.code==='Space'){
    if(e.target.tagName==='BUTTON'&&e.target.matches(':focus-visible')&&e.target.id!=='play')return;
    e.preventDefault();togglePlay();
  }else if(e.code==='KeyH')compareSlides();
  else if(e.code==='KeyL')$('repeat').click();
  else if(/^[0-5]$/.test(e.key))togglePart(Number(e.key));
});

$('range').onclick=()=>{
  player.pause();updatePlay();
  const max=project.duration, start=player.loop?.[0]??Math.min(Math.max(0,max-1),player.time);
  const end=player.loop?.[1]??Math.min(max,start+4);
  showPanel(tr('Loop selection','循环选段'),`
    <p>${tr('Set the start and end in seconds or choose a phrase in the score to practice.','选择要反复跟唱的起止时间，单位为秒。你也可以在乐谱里直接选一句来练。')}</p>
    <label class="field">${tr('Start','开始')}<input type="number" id="a" aria-describedby="rangeInfo" min="0" max="${max}" step=".01"></label>
    <input type="range" aria-label="${tr('Adjust start time','调整开始时间')}" id="ar" min="0" max="${max}" step=".01">
    <label class="field">${tr('End','结束')}<input type="number" id="b" aria-describedby="rangeInfo" min="0" max="${max}" step=".01"></label>
    <input type="range" aria-label="${tr('Adjust end time','调整结束时间')}" id="br" min="0" max="${max}" step=".01">
    <p id="rangeInfo" role="status"></p>
    <div class="footbuttons"><button class="outline" id="clearLoop">${tr('Stop loop','取消循环')}</button><button class="primary" id="startLoop">${tr('Play loop','循环播放')}</button></div>`);
  const valid=()=>{
    const a=$('a').valueAsNumber, b=$('b').valueAsNumber;
    const okay=a>=0 && b<=max+.0051 && b-a>=.199;
    $('rangeInfo').textContent=okay?tr('Selection ','选段时长 ')+(b-a).toFixed(2)+tr(' s',' 秒'):tr('Select at least 0.2 seconds within the recording.','请选取录音内至少 0.2 秒的片段。');
    for(const id of ['a','b']){
      const slider=$(id+'r');
      slider.style.setProperty('--v',100*slider.valueAsNumber/max+'%');
      $(id).setAttribute('aria-invalid',!okay);
    }
    $('startLoop').disabled=!okay;
  };
  ['a','b'].forEach((id,i)=>{
    const num=$(id), range=$(id+'r');
    num.value=range.value=(i?end:start).toFixed(2);
    num.oninput=()=>{range.value=num.value;valid();};
    range.oninput=()=>{num.value=range.value;valid();};
  });
  valid();
  $('startLoop').onclick=()=>{
    const a=$('a').valueAsNumber,b=$('b').valueAsNumber;
    closePanel();loopBetween([a,Math.min(b,max)],true);
  };
  $('clearLoop').onclick=()=>{closePanel();loopBetween(null,false);};
};
const lessons=()=>[
  tr('Listen to the lead and notice where each breath falls. The detected notes appear below.','先听主旋律，留意每句在哪里换气。下方显示识别出的音名。'),
  tr('Hum the first low note of each phrase. Hold it steady and listen to how the lead moves above it.','低声部给出和弦的支撑。先哼稳每句第一个低音，再听主唱怎样从它上方经过。'),
  tr('The middle part fills out the chord. Find the first note that differs from the lead, then follow the changes.','中声部填充和弦。先唱准与主旋律不同的第一个音，再跟着它一起换音。'),
  tr('Solo the high part first. Bring the lead back in and try to hold your pitch above it.','高声部在主旋律上方。先独听这一行，再打开主旋律，试着保持自己的音高。'),
  tr('A turn moves from a held note to a neighbor and back. Slow down to 0.75× and sing the three notes separately.','转音在长音上绕到相邻音再回来。把速度调到 0.75 倍，分开练三个音。'),
  tr('This part comes in later. Listen to the lead through the rests and join on the next note.','自由声部会晚一点进入。在留白处听主唱，等到下一个音出现再接进去。')
];
function highlightScore(t){
  if(!panel.open||!$('phrases'))return;
  const idx=currentIndex(project.notes[focusTrack],t);
  const current=project.notes[focusTrack][idx];
  const active=$('phrases').querySelector('.chip.active');
  if(!current&&!active)return;
  const next=Number(active?.dataset.index)===idx?active:$('phrases').querySelector(`[data-index="${idx}"]`);
  if(active!==next){
    active?.classList.remove('active');
    active?.removeAttribute('aria-current');
    next?.classList.add('active');
    next?.setAttribute('aria-current','true');
    if(current)$('noteInfo').textContent=describe(current,focusTrack);
  }
  // Follow the transport through seeks, pauses and speed changes.
  if(next&&current)next.style.setProperty('--elapsed',clamp((t-current.start)/(current.end-current.start),0,1));
}
function phraseGroups(melody) {
  const groups=[];
  for(const n of melody){
    const last=groups.at(-1);
    if(!last || n.start-last.end>=.225 || n.start-last.start>=6)groups.push({start:n.start,end:n.end});
    else last.end=n.end;
  }
  return groups;
}
function fillScore(){
  const i=focusTrack, notes=project.notes[i];
  $('compare').hidden=i===0||!notes.length;
  content.style.setProperty('--color',colors[i]);
  $('lesson').textContent=lessons()[i];
  $('scoreSolo').textContent=player.mix.solo===i?tr('Back to mix','恢复合唱'):tr('Solo this part','独听这一部');
  $('scorePlay').textContent=player.playing?tr('Pause','暂停'):tr('Play','播放');
  $('noteInfo').textContent=notes.length?tr('Tap a note to hear its pitch or tap a phrase number to loop it.','点音名听标准音高，点句首循环练习。'):tr('This part has no notes here. Choose another part.','本段没有安排这一声部，请选择其他声部。');
  $('phrases').replaceChildren();
  const groups=phraseGroups(project.notes[0]);
  groups.forEach(({start,end},index)=>{
    const lo=index?(groups[index-1].end+start)/2:0;
    const hi=groups[index+1]?(end+groups[index+1].start)/2:Infinity;
    const members=notes.map((n,k)=>({n,k})).filter(({n})=>n.start>=lo && n.start<hi);
    if(!members.length)return;
    start=Math.min(start,members[0].n.start);
    end=Math.max(end,members.at(-1).n.end);
    const row=document.createElement('div'), loop=document.createElement('button');
    row.className='phrase';
    loop.innerHTML=svg('loop')+tr(`Phrase ${index+1}`,`第 ${index+1} 句`);
    loop.title=tr(`Loop ${timeLabel(start)} to ${timeLabel(end)}`,`循环 ${timeLabel(start)} 至 ${timeLabel(end)}`);
    loop.onclick=()=>{
      loopBetween([Math.max(0,start-.025),Math.min(project.duration,Math.max(start+.2,end+.045))],true);
      $('unloop').hidden=false;
    };
    row.append(loop);
    members.forEach(({n,k})=>{
      const b=document.createElement('button');
      b.className='chip';b.dataset.index=k;b.title=describe(n,i);
      b.innerHTML=`${noteName(n.midi)}<span>${(n.end-n.start).toFixed(2)}s</span>`;
      b.onclick=()=>{listenNote(n,i);$('unloop').hidden=!player.loop;};
      row.append(b);
    });
    if(row.children.length>1)$('phrases').append(row);
  });
  highlightScore(player.time);
}
$('learn').onclick=()=>{
  if(player.mix.solo>=0)focusTrack=player.mix.solo;
  showPanel(tr('Part practice','分声部乐谱'),`
    <div class="split compact"><select id="choosePart" aria-label="${tr('Practice part','学习声部')}"></select>
      <button class="outline" id="scoreSolo"></button></div>
    <p id="lesson"></p>
    <div id="phrases"></div><div id="noteInfo"></div>
    <div class="footbuttons"><button class="outline" id="compare">${tr('Hear both notes','听两个音怎样合在一起')}</button><button class="outline" id="unloop">${tr('Stop loop','取消循环')}</button><button class="outline" id="scoreStart">${tr('Back to start','回到起点')}</button><button class="primary" id="scorePlay">${tr('Play','播放')}</button></div>`,true);
  names.forEach((n,i)=>$('choosePart').add(new Option(n,String(i))));
  $('choosePart').value=String(focusTrack);
  $('choosePart').onchange=e=>{
    focusTrack=Number(e.target.value);
    if(player.mix.solo>=0){player.mix.solo=focusTrack;updateMix();}
    fillScore();
  };
  $('scoreSolo').onclick=()=>{solo(focusTrack);$('scoreSolo').textContent=player.mix.solo===focusTrack?tr('Back to mix','恢复合唱'):tr('Solo this part','独听这一部');};
  $('scorePlay').onclick=togglePlay;
  $('compare').onclick=()=>{
    const t=player.time;
    const part=project.notes[focusTrack];
    const note=part.find(n=>n.end>t) || part[0];
    if(!note)return;
    const main=atEntrance(note,project.notes[0]);
    if(!main){$('noteInfo').textContent=tr('The lead rests here. You hear only harmony.','这处主旋律休止，只有和声。');return;}
    position(note.start,false);
    player.preview(note.midi,main.midi);
    $('noteInfo').textContent=describe(note,focusTrack)+tr(
      `. Listen to ${noteName(main.midi)}, then ${noteName(note.midi)}, then both together.`,
      `。先听 ${noteName(main.midi)}，再听 ${noteName(note.midi)}，最后听两个音同时响起。`);
    $('unloop').hidden=!player.loop;
  };
  $('scoreStart').onclick=()=>position(player.loop?.[0]||0);
  $('unloop').hidden=!player.loop;
  $('unloop').onclick=()=>{loopBetween(null);$('unloop').hidden=true;};
  fillScore();
};
setupTake();
window.addEventListener('pagehide',()=>{if(cleanup)closePanel();player.pause();updatePlay();});
function download(blob,ext,title=project.title){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);
  a.download=(title.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_')||tr('Drifter Harmony','和声作品'))+' · '+ext;
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function scopeData(){
  const {title,key,duration,frames,notes,chords}=project;
  return {
    schema:'vocal-scope/harmony-1',engine:'0.2.0',caution:project.caution,title,duration,key,mode:project.mode,tune:project.tune,linked:project.linked,sampleRate:RATE,timeUnit:'s',pitchUnit:'midi',
    phrases:phraseGroups(notes[0]),chords,mix:player.mix,tracks:names.map((name,i)=>({name,notes:notes[i]})),frames
  };
}
$('export').onclick=()=>{
  const active=player.mix.raw?[tr('Dry','原声')]:names.filter((_,i)=>trackGain(player.mix,i)>0);
  player.pause();updatePlay();
  showPanel(tr('Export','导出作品'),`
    <button id="cover" disabled aria-pressed="false" title="${tr('Play or pause master preview','播放或暂停成品预览')}" aria-label="${tr('Play or pause master preview','播放或暂停成品预览')}"></button>
    <p id="selection"></p>
    <section class="delivery" id="delivery">
      <div class="listen">
      <h3 id="releaseStatus" aria-live="polite">${tr('Rendering master…','正在渲染成品…')}</h3>
      <div id="masterValues"></div>
      <progress max="1" aria-labelledby="releaseStatus"></progress>
      <audio controls preload="metadata" id="masterAudio" hidden></audio>
      <div class="outputFiles">
        <button class="primary" id="movie" disabled>${tr('Vertical MP4','竖屏 MP4')}</button>
        <button class="outline" id="releaseWave" disabled>${tr('Master WAV','成品 WAV')}</button></div>
      </div>
    </section>
    <button class="choice" id="bundle" disabled><span>${svg('down')}${tr('Full package · ZIP','全部打包 · ZIP')}</span><small id="packageInfo">${tr('Master and source files, including muted parts.','含成品和制作素材，包括静音声部。')}</small></button>
    <div class="pair">
      <button class="choice" id="saveWave">${tr('Full mix · WAV','全长混音 · WAV')}<small>${tr('Original speed, current levels and full reverb tail.','原速全段，保留混响尾音和当前电平。')}</small></button>
      <button class="choice" id="saveStems">${tr('Six stems · ZIP','六条分轨 · ZIP')}<small>${tr('Lead and harmonies in mono, before faders and reverb.','含主唱及全部和声。单声道，无推子和混响。')}</small></button>
      <button class="choice" id="saveDry">${tr('Dry vocal · WAV','原声备份 · WAV')}<small>${tr('Original timing and pitch.','保留导入时的时间轴与原始音高。')}</small></button>
      <button class="choice" id="savePage">${tr('Interactive project · HTML','互动作品 · HTML')}<small>${tr('Includes your full recording, even when muted.','含完整清唱，即使静音也能重新打开原声。')}</small></button>
      <button class="choice" id="saveCurve">${tr('Pitch contour · CSV','主旋律曲线 · CSV')}<small>${tr('Time, level and lead pitch only.','仅含时间、音量和原唱基频。')}</small></button>
      <button class="choice" id="saveData">${tr('Analysis · JSON','分析数据 · JSON')}<small>${tr('Phrases, chords and individual notes. No audio.','乐句、和弦及各声部音符，不含录音。')}</small></button>
    </div>`);
  panel.classList.add('publishing');
  panel.classList.toggle('noMix',!active.length);
  $('selection').textContent=active.length?(active.length===6?tr('All six parts active','六个声部全部开启'):active.join(tr(', ','、')))+tr(' · Automatic fade and loudness adjustment',' · 自动收尾与响度调整'):tr('Turn on a part and raise its volume to export a mix.','请先开启声部并调高音量，再导出混音。');
  const preview=$('masterAudio'),status=$('releaseStatus'),save=$('releaseWave');
  const delivery=$('delivery'),cover=$('cover'),progress=delivery.querySelector('progress');
  const movie=$('movie'),bundle=$('bundle');
  if(player.mix.raw)$('packageInfo').textContent=tr('Switch from Dry to Mix to export the full package.','当前为原声对照。请切回合唱后打包。');
  let audition,closed=false,cancel,frame,film;
  cleanup=()=>{
    closed=true;
    cancel?.abort();
    cancelAnimationFrame(frame);
    preview.pause();
    if(audition){
      // WebKit can still be reading metadata when the panel starts closing.
      // Detach the audio and stop pending reads before releasing its blob.
      preview.removeAttribute('src');
      preview.load();
      setTimeout(()=>URL.revokeObjectURL(audition),1000);
    }
  };
  delivery.hidden=!active.length;
  delivery.setAttribute('aria-busy',Boolean(active.length));
  $('saveWave').disabled=!active.length;
  const mix=structuredClone(player.mix), tracks=audibleTracks();
  const render=active.length?mixChannels(tracks,mix):null;
  if(render)render.then(channels=>{
    if(closed)return;
    const result=finishMix(channels,RATE);
    const file=pcmWav(result.channels);
    status.textContent=tr('Master preview · 48 kHz / 24 bit','成品试听 · 48 kHz / 24 bit');
    for(const value of [(result.end-result.start).toFixed(2)+' s',result.loudness.toFixed(1)+' LUFS',result.peakDb.toFixed(1)+' dBTP']){
      const el=document.createElement('span');
      el.textContent=value;
      $('masterValues').append(el);
    }
    preview.src=audition=URL.createObjectURL(file);
    preview.hidden=false;
    delivery.setAttribute('aria-busy','false');
    save.disabled=false;
    save.onclick=()=>download(file,tr('Master.wav','成品.wav'));
    const view=portrait(project,tracks,mix,result);
    const highlight=project.notes[0].reduce((a,b)=>b.midi+Math.min(1,b.end-b.start)*4>a.midi+Math.min(1,a.end-a.start)*4?b:a);
    view.draw(clamp((highlight.start+highlight.end)/2-result.start,0,result.end-result.start));
    cover.append(view.canvas);
    cover.disabled=false;
    cover.onclick=()=>{
      if(cancel)return;
      if(preview.paused)preview.play().catch(()=>{});else preview.pause();
    };
    let last=0;
    const animate=t=>{
      if(closed||preview.paused||cancel)return;
      if(t-last>54){last=t;view.draw(preview.currentTime);}
      frame=requestAnimationFrame(animate);
    };
    preview.onplay=()=>{
      cover.setAttribute('aria-pressed','true');
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(animate);
    };
    preview.onpause=()=>cover.setAttribute('aria-pressed','false');
    preview.onseeked=()=>{if(!cancel&&!closed)view.draw(preview.currentTime);};
    let canFilm=false;
    HarmonyMP4.supported().catch(()=>false).then(ready=>{
      if(closed)return;
      canFilm=ready;
      movie.disabled=!ready;
      if(!mix.raw){
        bundle.disabled=false;
        $('packageInfo').textContent=(ready?tr('Vertical video, ','竖屏视频、'):'')+tr('Master, full mix, six stems and analysis. Includes muted parts.','成品音频、全长混音、六条分轨与分析。含静音声部。');
      }
      if(!ready){
        movie.title=tr('This browser lacks H.264 or AAC encoding. Try desktop Chrome.','当前浏览器缺少 H.264 或 AAC 编码，请用桌面 Chrome 打开。');
        movie.textContent=tr('MP4 unavailable','MP4 暂不可用');
      }
    });
    async function publish(pack){
      if(cancel){cancel.abort();return;}
      if(film&&!pack){download(film,tr('Mix.mp4','合唱.mp4'));return;}
      cancel=new AbortController();
      preview.pause();preview.style.visibility='hidden';
      delivery.setAttribute('aria-busy','true');
      cover.disabled=true;
      bundle.disabled=true;
      movie.disabled=false;
      movie.textContent=tr('Cancel','取消');
      try{
        if(!film&&canFilm){
          film=await HarmonyMP4.encode({...view,channels:result.channels,rate:RATE,signal:cancel.signal,
            onProgress:p=>{
              if(closed)return;
              progress.value=p;
              const label=tr('Encoding video · ','正在生成短片 · ')+Math.round(100*p)+'%';
              if(status.textContent!==label)status.textContent=label;
            }});
        }
        if(closed||cancel.signal.aborted){film=null;return;}
        if(pack){
          progress.removeAttribute('value');
          status.textContent=tr('Packing the master and source files…','正在整理成品和制作素材…');
          const archive=await releaseZip({title:project.title,wave:file,film,tracks:tracks.slice(0,6),
            labels:names,data:scopeData(),master:result,full:pcmWav(channels)});
          if(closed||cancel.signal.aborted){status.textContent=tr('Packaging canceled','已取消打包');return;}
          download(archive,tr('Project.zip','作品包.zip'));
          status.textContent=tr('Project package ready','作品包已生成');
        }else{
          status.textContent=tr('Vertical video · 1080 × 1920','竖屏短片 · 1080 × 1920');
          download(film,tr('Mix.mp4','合唱.mp4'));
        }
      }catch(err){
        if(cancel.signal.aborted)status.textContent=tr('Export canceled','已取消导出');
        else if(canFilm&&!film){
          canFilm=false;
          status.textContent=tr('Video encoding failed. You can still export audio.','视频编码失败，可继续打包音频');
          if(!mix.raw)bundle.querySelector('small').textContent=tr('Master, full mix, six stems and analysis. Video excluded.','含成品音频、全长混音、六条分轨与分析，不含视频。');
        }else status.textContent=tr('Packaging failed. Export the files individually.','打包未完成，请单独导出');
      }finally{
        cancel=null;
        progress.removeAttribute('value');
        delivery.setAttribute('aria-busy','false');
        cover.disabled=false;
        preview.style.visibility='';
        movie.disabled=!canFilm;
        bundle.disabled=Boolean(mix.raw);
        movie.textContent=film?tr('Save MP4 again','再存 MP4'):canFilm?tr('Vertical MP4','竖屏 MP4'):tr('MP4 unavailable','MP4 暂不可用');
        if(!closed)view.draw(preview.currentTime);
      }
    }
    movie.onclick=()=>publish(false);
    bundle.onclick=()=>publish(true);
  }).catch(err=>{
    if(closed)return;
    delivery.setAttribute('aria-busy','false');
    status.textContent=err.message||tr('Could not render the master. Try exporting the full mix.','成品渲染失败，请尝试全长混音。');
  });
  $('saveWave').onclick=async()=>{
    closePanel();showBusy(tr('Exporting full mix…','正在导出全长混音…'));
    try{download(pcmWav(await render),(active.length===1?active[0]:tr('Mix','合唱'))+'.wav');}
    catch{toast(tr('Mix export failed. Free up memory or try a shorter clip.','混音导出失败，请检查可用内存或尝试短一些的片段。'));}
    finally{showBusy();}
  };
  $('saveStems').onclick=async()=>{
    closePanel();showBusy(tr('Packing six stems…','正在打包六条人声…'));
    try{download(await stemsZip(tracks.slice(0,6),names),tr('Stems.zip','六轨.zip'));}
    catch{toast(tr('Stem export failed. Check your available memory.','分轨导出失败，请检查可用内存。'));}
    finally{showBusy();}
  };

  $('saveDry').onclick=()=>{download(pcmWav([project.raw]),tr('Dry.wav','原声.wav'));closePanel();};
  $('savePage').onclick=()=>{download(saveSession(project,player.mix,cleanPage),tr('Drifter Harmony.html','互动和声.html'));closePanel();};
  $('saveCurve').onclick=()=>{download(contourFile(project.frames),'contour.csv');closePanel();};
  $('saveData').onclick=()=>{
    download(new Blob([JSON.stringify(scopeData(),(_,v)=>typeof v==='number'?Math.round(v*1e6)/1e6:v)],{type:'application/json'}),'Drifter Harmony.json');
    closePanel();
  };
};
setupLanguage();
controls();setupInspector();setupViews();
$('flatMix').onclick=()=>{player.mix=structuredClone(project.initial);updateMix();};
if(embedded){
  readSession(embedded).then(openProject).catch(()=>{openProject();toast(tr('Could not read the saved project. The demo is open instead.','作品数据无法读取，已打开示例。'));});
}else openProject();
