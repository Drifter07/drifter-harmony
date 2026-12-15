// Choreograph changes around the existing controls. All focus, clicks and
// key presses continue to target the actual control, even during a transition.
const easeOut='cubic-bezier(.19,1,.24,1)';
const turns=new Map();
function reveal(el,frames,duration,delay=0){
  if(!el?.animate||lessMotion.matches)return;
  turns.get(el)?.cancel();
  const move=el.animate(frames,{duration,delay,easing:easeOut,fill:'backwards'});
  turns.set(el,move);
  const done=()=>{if(turns.get(el)===move)turns.delete(el);};
  move.onfinish=move.oncancel=done;
  return move;
}
function sequence(first=false){
  reveal($('title'),[
    {opacity:.1,clipPath:'inset(-10% -10% 101%)',transform:'translateY(.3em)'},
    {opacity:1,clipPath:'inset(-10% -10% -20%)',transform:'none'}
  ],first?720:420,first?48:42);
  const lift=[{opacity:0,transform:'translateY(10px)'},{opacity:1,transform:'none'}];
  reveal(document.querySelector('.meta'),lift,400,first?162:76);
  rows.forEach((el,i)=>reveal(el,[
    {opacity:.12,transform:isDisc()?'translateX(16px)':'translateY(14px)'},
    {opacity:1,transform:'none'}
  ],first?470:325,(first?165:72)+i*(first?47:24)));
  reveal(document.querySelector('.summary'),lift,365,first?414:185);
  if(!isDisc())reveal(document.querySelector('.mixbar'),lift,360,232);
}
function introduce(){
  if(!lessMotion.matches){
    sequence(true);
    reveal($('graphic'),[{opacity:0},{opacity:1}],570);
    reveal(document.querySelector('footer'),[{opacity:.25,translate:'0 8px'},{opacity:1,translate:'none'}],480,170);
  }
}
let departing;
function takeImprint(){
  clearPreview();
  const art=$('artwork');
  const alpha=getComputedStyle(art).opacity;
  turns.get(art)?.cancel();
  const interrupted=Boolean(departing);
  departing?.remove();departing=null;
  if(interrupted||!chartGeometry||lessMotion.matches||!art.animate||!motion.visible)return;
  const a=art.getBoundingClientRect(),root=$('work').getBoundingClientRect();
  if(!a.width||!a.height)return;
  // Do not bend a circle into fictitious pitches. Keep a brief optical
  // impression of the old view as the new drawing enters in its own space.
  const img=document.createElement('canvas');
  img.width=Math.round(a.width);img.height=Math.round(a.height);
  const c=img.getContext('2d');
  c.drawImage(plot.canvas,0,0,img.width,img.height);
  c.drawImage(cursor.canvas,0,0,img.width,img.height);
  img.setAttribute('aria-hidden','true');
  img.className='imprint';
  img.style.left=a.left-root.left+'px';img.style.top=a.top-root.top+'px';
  img.style.opacity=alpha;
  departing=img;
}
function completeTurn(zoom=false){
  if(lessMotion.matches||!motion.visible||!$('artwork').animate)return;
  const img=departing;
  if(img){
    $('work').append(img);
    const exit=img.animate([{opacity:Number(img.style.opacity),transform:'scale(1)'},
      {opacity:0,transform:zoom?'scale(1.045)':'scale(.94)'}],{duration:240,easing:'ease-out'});
    exit.oncancel=exit.onfinish=()=>{img.remove();if(departing===img)departing=null;};
  }
  const art=$('artwork');
  reveal(art,[{opacity:.05,scale:zoom?'.88':'.945'},{opacity:1,scale:'1'}],400);
  sequence();
}
function focusMode(value){
  const studio=$('studio');
  if(value===studio.classList.contains('theater'))return;
  takeImprint();
  studio.classList.toggle('theater',value);
  $('theater').setAttribute('aria-pressed',value);
  $('theater').querySelector('path').setAttribute('d',value?
    'M3 9H9V3M15 3V9H21M21 15H15V21M9 21V15H3':'M4 9V4H9M15 4H20V9M20 15V20H15M9 20H4V15');
  if(value)window.scrollTo(0,0);
  if(!value&&!$('details').hidden)layout();
  refreshGraphic();completeTurn(true);
}
function updateSpindle(chord){
  const text=$('hubChord'),same=text.textContent===(chord||'');
  if(!same){
    text.textContent=chord||'';
    text.classList.toggle('wide',chord?.length>2);
    if(chord&&isDisc())reveal(text,[{opacity:.5,translate:'0 .1em'},{opacity:1,translate:'none'}],175);
  }
}
const scope=$('miniature').getContext('2d');
function drawMiniature(){
  if(!project||!levels.length)return;
  const {width:w,height:h}=scope.canvas.getBoundingClientRect();
  if(w<1||h<1)return;
  scope.canvas.width=w*2;scope.canvas.height=h*2;
  scope.setTransform(2,0,0,2,0,0);
  const n=Math.max(12,Math.floor((w-12)/3));
  scope.lineCap='round';scope.beginPath();
  for(let j=0;j<n;j++){
    const p=(j+.5)/n,x=6+p*(w-12);
    let peak=0;
    for(let k=0;k<4;k++){
      let power=0;
      for(let i=0;i<levels.length;i++){
        if(!monitored(i))continue;
        const ch=player.mix.raw?6:i;
        power+=(strength(levels[i],(j+k/4)/n)*trackGain(player.mix,ch))**2;
      }
      peak=Math.max(peak,Math.sqrt(power));
    }
    if(peak<.003)continue;
    const extent=(h/2-2)*Math.min(1,peak*.88);
    scope.moveTo(x,h/2-extent);scope.lineTo(x,h/2+extent);
  }
  stroke(scope,ivory,1.45,.85);
}
let miniFrame;
function mixFeedback(){
  if(!miniFrame)miniFrame=requestAnimationFrame(()=>{miniFrame=0;drawMiniature();});
}
function highlightVoice(i){
  if(motion.focus===i)return;
  motion.focus=i;
  rows.forEach((row,k)=>row.classList.toggle('lit',k===i));
  if(lessMotion.matches)renderStage(performance.now());
}
function clearPreview(){
  $('cue').hidden=true;$('seekTip').hidden=true;
  motion.preview=null;
  motion.hoverX=motion.hoverY=0;
  highlightVoice(-1);
  if(lessMotion.matches)renderStage(performance.now());
}
function nearestVoice(g,x,y,t){
  let index=-1,dist=isDisc()?g.size*.029:Math.max(14,g.axis*.06);
  for(let i=0;i<levels.length;i++){
    const j=currentIndex(project.notes[i],t);
    if(!isDisc()&&j<0)continue;
    const d=isDisc()?Math.abs(Math.hypot(x-g.width/2,y-g.height/2)-g.radius(i)):
      Math.abs(y-notePoint(g,i,j,t)[1]);
    if(d<dist){dist=d;index=i;}
  }
  return index;
}
function previewGraphic(e){
  if(!chartGeometry||e.pointerType==='touch'||e.target.closest('#spindle'))return;
  const box=$('artwork').getBoundingClientRect(),g=chartGeometry;
  const x=(e.clientX-box.left)*g.width/box.width,y=(e.clientY-box.top)*g.height/box.height;
  const time=g.timeAt(x,y,isDisc());
  if(time==null){clearPreview();return;}
  const i=nearestVoice(g,x,y,time);
  motion.hoverX=x/g.width-.5;motion.hoverY=y/g.height-.5;
  motion.preview={time,i};
  highlightVoice(i);
  const chord=project.chords[currentIndex(project.chords,time)]?.name;
  const note=i>=0?project.notes[i][currentIndex(project.notes[i],time)]:null;
  const cue=$('cue');
  cue.hidden=false;
  cue.style.setProperty('--ink-cue',i>=0?colors[i]:gold);
  const what=i<0?(chord||''):names[i]+'  '+(note?noteName(note.midi):tr('Rest','休止'));
  cue.textContent=(what?what+'  ·  ':'')+timeLabel(time);
  const gutter=Math.min(116,g.width/2);
  cue.style.left=clamp(x,gutter,g.width-gutter)+'px';
  cue.style.top=(y<62?y+24:y-56)+'px';
  if(lessMotion.matches)renderStage(performance.now());
}
function previewSeek(e){
  const rect=$('seek').getBoundingClientRect();
  const x=clamp(e.clientX-rect.left,6,rect.width-6),time=project.duration*(x-6)/(rect.width-12);
  const tip=$('seekTip');
  tip.hidden=false;tip.textContent=timeLabel(time);
  tip.style.left=clamp(x,40,rect.width-40)+'px';
  motion.preview={time,i:-1};
  if(lessMotion.matches)renderStage(performance.now());
}
function confirmPoint(e){
  if(lessMotion.matches)return;
  const b=$('artwork').getBoundingClientRect();
  motion.pulse={x:e.clientX-b.left,y:e.clientY-b.top,start:performance.now(),ink:colors[motion.focus]||gold};
}
function meter(row,i,t,note,live){
  const enabled=live&&note&&monitored(i)&&!lessMotion.matches;
  const strengthAt=offset=>strength(levels[i],clamp((t-offset)/project.duration,0,1));
  const active=Boolean(enabled&&strengthAt(0)>.001);
  if(row.classList.toggle('sounding',active)){
    const gain=Math.min(1,trackGain(player.mix,player.mix.raw?6:i)**.6);
    const bars=row.querySelector('.meter').children;
    for(let k=0;k<bars.length;k++){
      const v=strengthAt(k*.033)*gain*(k%2?.63:1);
      bars[k].style.transform='scaleY('+(.16+.84*v).toFixed(2)+')';
    }
  }
}
function setupMotion(){
  const art=$('artwork'),hub=$('spindle');
  $('theater').onclick=()=>focusMode(!$('studio').classList.contains('theater'));
  hub.onpointerenter=clearPreview;
  hub.onclick=e=>{e.stopPropagation();togglePlay();};
  art.addEventListener('pointermove',previewGraphic);
  art.addEventListener('pointerleave',clearPreview);
  art.addEventListener('pointercancel',clearPreview);
  art.addEventListener('pointerdown',e=>{if(!e.target.closest('#spindle')&&motion.preview)confirmPoint(e);});
  $('seek').addEventListener('pointermove',previewSeek);
  $('seek').addEventListener('pointerleave',clearPreview);
  $('seek').addEventListener('pointerup',e=>{if(e.pointerType==='touch')clearPreview();});
  for(const [i,row] of rows.entries()){
    const name=row.querySelector('.name');
    name.insertAdjacentHTML('beforeend','<i class="meter" aria-hidden="true"><b></b><b></b><b></b><b></b><b></b></i>');
    installAudition(row.querySelector('.solo'),i);
    row.onpointerenter=e=>{if(e.pointerType!=='touch')highlightVoice(i);};
    row.onpointerleave=()=>highlightVoice(-1);
    row.onfocusin=e=>{if(e.target.matches(':focus-visible'))highlightVoice(i);};
    row.onfocusout=()=>highlightVoice(-1);
    row.onpointerdown=e=>{
      if(e.target.type==='range')row.classList.add('adjusting');
    };
    row.querySelector('input').addEventListener('change',()=>row.classList.remove('adjusting'));
  }
  window.addEventListener('pointerup',()=>rows.forEach(r=>r.classList.remove('adjusting')));
  window.addEventListener('blur',clearPreview);
  new ResizeObserver(drawMiniature).observe(scope.canvas);
  new IntersectionObserver(([entry])=>{
    motion.visible=entry.isIntersecting;
    if(motion.visible){renderStage(performance.now());scheduleStage();}
  }).observe(art);
  lessMotion.addEventListener('change',()=>{
    if(lessMotion.matches){
      for(const animation of turns.values())animation.cancel();
      departing?.remove();
      motion.pulse=null;
    }
    updatePosition();
  });
}

// Short clicks keep their normal solo toggle. A hold temporarily auditions
// the part on the running audio graph. Release, cancellation and focus loss
// all restore the previous monitor, including dry mode and a prior solo.
function installAudition(button,i){
  let press=null,skipClick=false;
  function finish(e){
    if(!press||(e.pointerId!=null&&press.id!==e.pointerId))return;
    const {timer,restore}=press;
    press=null;
    clearTimeout(timer);
    if(!restore)return;
    skipClick=true;
    button.classList.remove('held');
    if(restore.mix===player.mix&&player.mix.solo===i){
      player.mix.raw=restore.raw;
      player.mix.solo=restore.solo;
      focusTrack=restore.focus;
      updateMix();
    }
  }
  button.addEventListener('pointerdown',e=>{
    skipClick=false;
    if(!player.playing||!e.isPrimary||e.button!==0||press)return;
    const mix=player.mix;
    button.setPointerCapture(e.pointerId);
    press={id:e.pointerId,timer:setTimeout(()=>{
      if(!press||player.mix!==mix||!player.playing||busy||panel.open)return;
      press.restore={mix,raw:mix.raw,solo:mix.solo,focus:focusTrack};
      focusTrack=i;
      mix.raw=false;mix.solo=i;
      button.classList.add('held');
      updateMix();
    },290)};
  });
  button.addEventListener('click',e=>{
    if(skipClick&&e.detail!==0){e.preventDefault();e.stopImmediatePropagation();}
    skipClick=false;
  },true);
  for(const event of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(event,finish);
  window.addEventListener('blur',finish);
  document.addEventListener('visibilitychange',finish);
}
