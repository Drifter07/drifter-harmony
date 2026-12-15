// On the first visit only. Keep the exported project's clean HTML free of
// transient labels and do not run a second animation loop for the editor.
const paintTrackMotion=(()=>{
  const points=new WeakMap();
  let probe,caption,what,when,locale,parts,chords;
  const groups=[];
  const stamp=n=>n.toFixed(3);

  function clear(){
    probe.hidden=true;
    caption.classList.remove('inspecting');
    what.style.color='';
    what.textContent=tr('Select a note to hear it','点音符试听');
    when.textContent=tr('← → to browse','← → 切换');
  }
  function preview(t,point){
    // The pointer snaps to the same attack as the native note/chord button.
    // In empty space the existing score handler seeks to the exact pointer.
    const at=point?point.event.start:t;
    const color=point?.part?colors[point.part]:gold;
    probe.style.transform='translateX('+(edge+at*scale)+'px)';
    probe.style.width=(point?(point.event.end-at)*scale:0)+'px';
    probe.style.color=what.style.color=color;
    probe.hidden=false;
    caption.classList.add('inspecting');
    const label=point?point.label:tr('Seek','定位');
    const times=stamp(at)+(point?' – '+stamp(point.event.end):'')+tr(' s',' 秒');
    if(what.textContent!==label)what.textContent=label;
    if(when.textContent!==times)when.textContent=times;
  }
  function browse(e){
    const p=points.get(e.target);
    if(!p||e.altKey||e.metaKey||e.ctrlKey||e.isComposing)return;
    const buttons=groups[p.part].buttons;
    const step={ArrowLeft:p.index-1,ArrowRight:p.index+1,Home:0,End:buttons.length-1}[e.key];
    if(step===undefined)return;
    e.preventDefault();
    buttons[clamp(step,0,buttons.length-1)].focus();
  }
  function mount(){
    probe=document.createElement('div');
    probe.className='trackProbe';
    probe.setAttribute('aria-hidden','true');
    score.append(probe);
    caption=document.createElement('div');
    caption.className='trackCaption';
    // The real buttons carry the full names and durations. A pointer sweep
    // must not cause a stream of time announcements for assistive technology.
    caption.setAttribute('aria-hidden','true');
    what=document.createElement('span');
    when=document.createElement('span');
    caption.append(what,when);
    $('tune').before(caption);
    function pointAt(e){
      const p=points.get(e.target);
      if(p)preview(null,p);
      else preview(clamp((e.clientX-score.getBoundingClientRect().left-edge)/scale,0,project.duration));
    }
    score.addEventListener('pointermove',e=>{
      if(e.pointerType!=='touch'&&e.isPrimary)pointAt(e);
    });
    score.addEventListener('pointerdown',e=>{if(e.isPrimary)pointAt(e);});
    score.addEventListener('pointerleave',e=>{if(e.pointerType!=='touch')clear();});
    score.addEventListener('pointercancel',clear);
    score.addEventListener('focusin',e=>{
      const p=points.get(e.target);
      if(!p)return;
      const group=groups[p.part];
      group.entry.tabIndex=-1;
      group.entry=e.target;
      group.entry.tabIndex=0;
      preview(null,p);
    });
    score.addEventListener('focusout',clear);
    score.addEventListener('keydown',browse);
    scrollpane.addEventListener('scroll',()=>{
      if(!points.has(document.activeElement))clear();
    });
    window.addEventListener('blur',clear);
    document.addEventListener('keydown',e=>{if(e.key==='Escape')clear();});
  }
  function indexScore(t){
    locale=currentLocale;
    parts=bars[1];
    chords=$('harmonyLine').firstElementChild;
    clear();
    // One Tab stop per part, even for long imports. Arrow keys move focus
    // without playing anything. Enter and Space retain native activation.
    for(let i=0;i<lanes.length;i++){
      const container=i?lanes[i].firstElementChild:$('harmonyLine');
      const list=i?project.notes[i]:project.chords;
      const buttons=Array.from(container.children);
      const name=i?names[i]:tr('Chords','和弦');
      container.setAttribute('role','group');
      container.setAttribute('aria-label',name);
      const entry=buttons.find(b=>b===document.activeElement)||buttons[currentIndex(list,t)]||buttons[0];
      groups[i]={entry,buttons};
      buttons.forEach((button,index)=>{
        const event=list[index];
        if(!event)return;
        const label=i?name+' · '+noteName(event.midi):event.name;
        points.set(button,{part:i,index,label,event});
        button.tabIndex=button===entry?0:-1;
        button.removeAttribute('title');
        button.setAttribute('aria-keyshortcuts','ArrowLeft ArrowRight Home End');
        button.setAttribute('aria-description',tr('Duration ','时长 ')+stamp(event.end-event.start)+tr(' seconds. Left and right to browse.',' 秒。左右键切换。'));
      });
    }
  }
  return function paint(t){
    if(!probe)mount();
    if(locale!==currentLocale||parts!==bars[1]||chords!==$('harmonyLine').firstElementChild)indexScore(t);
    const playing=player.playing&&player.ctx?.state==='running';
    for(let i=0;i<lanes.length;i++){
      const lane=lanes[i],head=trackLabels[i],notes=project.notes[i];
      const index=currentIndex(notes,t),note=notes[index];
      const on=monitored(i);
      const pitch=note?noteName(note.midi):'—';
      if(head.dataset.pitch!==pitch)head.dataset.pitch=pitch;
      const status=rows[i].dataset.status;
      if(status&&head.getAttribute('aria-description')!==status)head.setAttribute('aria-description',status);
      head.classList.toggle('off',!on);
      head.classList.toggle('sounding',Boolean(playing&&on&&note&&strength(levels[i],t/project.duration)>.001));
      lane.classList.toggle('unheard',!on);
      const bar=bars[i]?.[index]?.button;
      if(!bar||!on)continue;
      // The input geometry leaves a small gap between adjacent notes.
      // Use pixels from the attack rather than stretching across that gap.
      bar.style.setProperty('--played',(scale*(t-note.start)).toFixed(2)+'px');
    }
  };
})();
