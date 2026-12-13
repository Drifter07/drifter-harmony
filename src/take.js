// The recording view and the arrangement are two states of the same session.
let takeSession;
const recStage=$('take').firstElementChild;
const recCanvas=$('liveWave');

function writeInput(status,detail,alert=false){
  $('signalState').textContent=status;
  $('recInfo').classList.toggle('alert',alert);
  $('recInfo').textContent=detail;
}
function closeTake(focus=true){
  if(!takeSession)return;
  takeSession.device?.cancel();
  cancelAnimationFrame(takeSession.frame);
  takeSession=null;
  $('studio').classList.remove('capturing','hot');
  if(focus)$('record').focus({preventScroll:true});
}
function takeError(t,message){
  if(t!==takeSession)return;
  t.device?.cancel();t.phase='error';
  $('studio').classList.remove('hot');
  recStage.classList.add('error');
  $('againRec').disabled=false;
  $('rescue').hidden=!t.samples?.length;
  writeInput(tr('Recording incomplete','录音未完成'),message,true);
}

// Show a provisional fundamental from the most recent 48 ms. The complete
// take is reanalysed in the worker, which also sees preceding and later notes.
function liveF0(t){
  const count=Math.min(t.used,Math.round(.048*t.rate));
  if(count<.038*t.rate)return null;
  const stride=Math.max(1,Math.floor(t.rate/8500));
  const rate=t.rate/stride, length=Math.floor(count/stride);
  if(t.window?.length!==length)t.window=new Float32Array(length);
  const x=t.window;
  x.fill(0);
  let mean=0;
  for(let i=0;i<x.length;i++){
    for(let j=0;j<stride;j++)x[i]+=t.tail[t.tail.length-count+i*stride+j]/stride;
    mean+=x[i];
  }
  mean/=x.length;
  for(let i=0;i<x.length;i++)x[i]-=mean;
  const lo=Math.floor(rate/1100),hi=Math.floor(rate/62);
  const corr=t.corr??=new Float32Array(hi+2);
  let best=0;
  for(let lag=lo-1;lag<=hi+1;lag++){
    let aa=0,ab=0,bb=0;
    for(let i=0;i<x.length-hi-1;i++){
      const a=x[i],b=x[i+lag];aa+=a*a;bb+=b*b;ab+=a*b;
    }
    corr[lag]=ab/Math.sqrt(aa*bb+1e-16);
    best=Math.max(best,corr[lag]);
  }
  for(let k=lo;k<=hi;k++){
    const a=corr[k-1],b=corr[k],c=corr[k+1];
    if(b<Math.max(.72,best-.095)||a>=b||c>b)continue;
    return rate/(k+.5*(a-c)/(a-2*b+c));
  }
  return null;
}

function waveView(t,overview=false) {
  const dpr=Math.min(2,devicePixelRatio||1);
  const w=recCanvas.clientWidth,h=recCanvas.clientHeight;
  if(!w||!h)return;
  if(recCanvas.width!==Math.round(w*dpr)||recCanvas.height!==Math.round(h*dpr)){
    recCanvas.width=Math.round(w*dpr);recCanvas.height=Math.round(h*dpr);
  }
  const c=recCanvas.getContext('2d');
  c.setTransform(dpr,0,0,dpr,0,0);
  const margin=w<600?14:25,span=overview?Math.max(.35,t.time):w<600?4:8;
  const begin=Math.max(0,t.time-span*.94)*(overview?0:1);
  const width=w-2*margin,mid=h*.54;
  const x=s=>margin+width*(s-begin)/span;
  const grad=c.createLinearGradient(0,0,0,h);
  grad.addColorStop(0,'#08111d');grad.addColorStop(.54,'#0b2133');grad.addColorStop(1,'#07121e');
  c.fillStyle=grad;c.fillRect(0,0,w,h);
  c.textAlign='center';c.font='11px Menlo,monospace';
  const step=[.1,.2,.5,1,2,5,10,15,30].find(z=>z*width/span>65)||30;
  for(let k=Math.ceil(begin*10/step);k*step/10<=begin+span+.00001;k++){
    const xx=x(k*step/10);
    c.fillStyle=k%10===0?'#304457':'#1c3243';
    c.fillRect(xx,30,1,k%10===0?h:k%5===0?10:5);
    if(k%10===0){
      c.fillStyle='#a4b7c9';
      c.fillText(timeLabel(k*step/10,step<1),clamp(xx,20,w-20),15);
    }
  }
  c.fillStyle='#1b3449';
  for(const r of [-.25,.25])c.fillRect(0,mid+r*h,w,1);
  c.fillStyle='#3d6374';c.fillRect(margin,mid,width,1);
  const now=x(t.time);
  const fill=c.createLinearGradient(0,mid-h*.4,0,mid+h*.4);
  for(const [k,v] of [[0,'#d2ff79'],[.29,'#44d7e0'],[.5,'#2f7bd3'],[.71,'#44d7e0'],[1,'#d2ff79']])fill.addColorStop(k,v);
  // Per-column min/max rather than single-point sampling preserves transients.
  const px=span/width;
  c.fillStyle=fill;
  for(let j=0;j<now-margin;j++){
    const first=Math.floor((begin+j*px)*240);
    const stop=Math.ceil((begin+(j+1)*px)*240);
    let hi=0,lo=0;
    for(let k=first;k<stop && k<t.peaks.length;k++){
      hi=Math.max(hi,t.peaks[k][0]);lo=Math.min(lo,t.peaks[k][1]);
    }
    const top=Math.pow(hi,.60)*h*.4,bottom=Math.pow(-lo,.60)*h*.4;
    c.fillStyle=Math.max(hi,-lo)>.985?'#ff8084':fill;
    c.fillRect(margin+j,mid-top,1.08,Math.max(1.25,top+bottom));
  }
  // The pitch trace is broken at breaths. Its scale is fixed for the take.
  c.lineWidth=1.85;c.strokeStyle='#ccff69';c.lineJoin='round';c.shadowColor='#affb42';c.shadowBlur=5;
  c.beginPath();
  let prev=null;
  for(const f of t.contour){
    if(f.time<begin||f.midi==null){prev=null;continue;}
    const v=mid-clamp((f.midi-59)/38,-.385,.36)*h;
    if(prev==null||Math.abs(prev-f.midi)>5)c.moveTo(x(f.time),v);else c.lineTo(x(f.time),v);
    prev=f.midi;
  }
  c.lineWidth=4.5;c.shadowBlur=0;c.strokeStyle='#081d467a';c.stroke();
  c.lineWidth=1.85;c.strokeStyle='#dbff69';c.shadowBlur=5;c.stroke();c.shadowBlur=0;
  c.fillStyle='#c9fc66';c.fillRect(now-1,28,1.5,h-28);
  c.beginPath();c.arc(now,29,4,0,Math.PI*2);c.fill();
}

function ingest(t,samples,rate,total) {
  if(takeSession!==t)return;
  t.time=total/rate;t.rate=rate;
  const from=total-samples.length;
  let level=0;
  for(let k=0;k<samples.length;k++){
    const v=samples[k],idx=Math.floor((from+k)*240/rate);
    const peak=t.peaks[idx]??(t.peaks[idx]=[0,0]);
    peak[0]=Math.max(peak[0],v);peak[1]=Math.min(peak[1],v);
    level=Math.max(level,Math.abs(v));
  }
  if(!t.tail)t.tail=new Float32Array(Math.round(rate*.048));
  const prev=t.tail.length;
  const input=samples.subarray(Math.max(0,samples.length-prev));
  t.tail.copyWithin(0,input.length);
  t.tail.set(input,prev-input.length);t.used=Math.min(prev,t.used+input.length);
  const hz=level>.003?liveF0(t):null;
  const midi=hz==null?null:69+12*Math.log2(hz/440);
  t.contour.push({time:t.time,midi,hz});
  if(level>.005)t.lastInput=t.time;
  if(level>.985)t.clip=t.time;
  t.peak=Math.max(level,t.peak*.90);
  if(t.frame)return;
  t.frame=requestAnimationFrame(()=>{
    t.frame=0;
    if(t!==takeSession||t.phase!=='recording')return;
    const {hz,midi}=t.contour.at(-1);
    $('recClock').textContent=timeLabel(t.time);
    $('recBtn').disabled=t.time<.35;
    $('recNote').textContent=hz?noteName(Math.round(midi)):'—';
    $('recFreq').textContent=hz?hz.toFixed(1)+' Hz':'— Hz';
    const db=20*Math.log10(t.peak);
    $('recMeter').style.setProperty('--level',clamp((db+60)/60,0,1)*100+'%');
    $('recDb').textContent=(db>-60?db.toFixed(1):'−∞')+' dBFS';
    let info=tr('Tap “Use take” to add five harmony parts.','唱完点「确认录音」，五个声部会依次加入。');
    const warning=t.time-t.clip<1 || t.time-t.lastInput>2.4;
    if(t.time-t.clip<1)info=tr('Too loud. Move a little away from the mic.','输入偏响，试着离麦克风稍远一点。');
    else if(t.time-t.lastInput>2.4)info=tr('Too quiet. Check the mic or move closer.','输入很轻，检查一下麦克风或靠近一点。');
    else if(t.time>=54){
      const left=Math.ceil(60-t.time);
      info=tr(left+' s left. Harmonies start at 60 s.','还可录 '+left+' 秒，满一分钟后自动生成。');
    }
    if($('recInfo').textContent!==info)writeInput(tr('Recording','正在录音'),info,warning);
    waveView(t);
  });
}

async function startTake(){
  if(busy||panel.open)return;
  const wasRecording=Boolean(takeSession);
  closeTake(false);
  player.pause();updatePlay();
  const t=takeSession={time:0,phase:'starting',peaks:[],contour:[],peak:0,used:0,clip:-2,lastInput:0};
  $('toast').hidden=true;
  $('studio').classList.add('capturing');
  recStage.classList.remove('error');
  $('recBtn').disabled=$('againRec').disabled=true;
  $('recClock').textContent='00:00.00';
  $('recNote').textContent='—';$('recFreq').textContent='— Hz';
  $('recDb').textContent='−∞ dBFS';$('recMeter').style.setProperty('--level','0%');
  writeInput(tr('Getting ready','准备录音'),tr('Allow microphone access to start recording.','正在连接麦克风，请允许浏览器使用麦克风。'));
  if(!wasRecording)window.scrollTo(0,0);
  $('cancelRec').focus({preventScroll:true});
  waveView(t);
  try{
    t.device=HarmonyCapture.create({onFrame:(...args)=>ingest(t,...args),
      onEnd:()=>confirmTake(t),onError:error=>takeError(t,error.message)});
    await t.device.start();
    if(t!==takeSession)return;
    t.phase='recording';
    $('studio').classList.add('hot');
    $('againRec').disabled=false;
    writeInput(tr('Recording','正在录音'),tr('You can start singing now.','现在可以开始唱了。'));
  }catch(error){
    if(t===takeSession)takeError(t,error.name==='NotAllowedError'?tr('Allow microphone access and tap Retake, or import a recording.','麦克风权限未开启。允许访问后点重录，或导入已有清唱。'):tr('Microphone unavailable. Check your input device or import audio.','麦克风不可用，请检查输入设备或导入音频。'));
  }
}

async function confirmTake(t){
  if(t!==takeSession||t?.phase!=='recording')return;
  t.phase='finishing';
  $('studio').classList.remove('hot');
  $('recBtn').disabled=$('againRec').disabled=true;
  writeInput(tr('Recorded','录音完成'),tr('Preparing the lead…','正在整理主旋律…'));
  try{
    t.samples=await t.device.finish();
    if(t!==takeSession)return;
    t.time=t.samples.length/RATE;
    $('recClock').textContent=timeLabel(t.time);
    waveView(t,true);
    t.phase='analysis';
    await openProject({source:t.samples,title:tr('My vocal','我的清唱'),kind:'录音',...nextTake()});
  }catch(error){takeError(t,error.message);}
}

// Carry the actual waveform into its final position. Start each lane at the
// playhead side, after the analysis has provided its real notes.
function dockTake(){
  const rect=recCanvas.getBoundingClientRect();
  const ghost=document.createElement('canvas');
  ghost.width=recCanvas.width;ghost.height=recCanvas.height;
  ghost.getContext('2d').drawImage(recCanvas,0,0);
  Object.assign(ghost.style,{position:'fixed',pointerEvents:'none',zIndex:'7',
    left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px',transformOrigin:'0 0'});
  closeTake(false);
  document.body.append(ghost);
  return ghost;
}
async function revealTake(ghost){
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(reduced||!ghost.animate){ghost.remove();return;}
  const rect=ghost.getBoundingClientRect();
  const target=lanes[0].firstElementChild.getBoundingClientRect();
  const screen=scrollpane.getBoundingClientRect();
  const dx=target.left-rect.left,dy=target.top-rect.top;
  const width=Math.min(target.width,screen.right-target.left);
  const move=`translate(${dx}px,${dy}px) scale(${width/rect.width},${target.height/rect.height})`;
  const jobs=[];
  function animate(el,frames,duration,delay=0){
    // Keep the temporary recording surface transparent while the slower
    // staggered lanes finish. It is removed once the last track is in place.
    const a=el.animate(frames,{duration,delay,
      easing:el===ghost?'cubic-bezier(.3,.35,.33,1)':'cubic-bezier(.21,.74,.18,1)',
      fill:el===ghost?'both':'backwards'});
    jobs.push(a.finished.catch(()=>{}));
  }
  animate(ghost,[{opacity:1,transform:'none'},{opacity:1,transform:move,offset:.74},{opacity:0,transform:move}],705);
  animate(lanes[0],[{opacity:0},{opacity:1}],290,340);
  for(const node of [rows[0],$('ruler'),document.querySelector('.inspector'),$('harmonyLine'),document.querySelector('.chordLabel')])
    animate(node,[{opacity:0},{opacity:1}],330,255);
  for(let i=1;i<6;i++){
    const delay=465+(i-1)*148;
    animate(rows[i],[{opacity:0,transform:'translateY(8px)'},{opacity:1,transform:'none'}],335,delay);
    animate(lanes[i],[{opacity:0,clipPath:'inset(0 100% 0 0)'},{opacity:1,clipPath:'inset(0 0 0 0)'}],480,delay);
  }
  try{await Promise.all(jobs);}finally{ghost.remove();}
}

function setupTake(){
  $('record').onclick=startTake;
  $('againRec').onclick=startTake;
  $('cancelRec').onclick=()=>closeTake();
  $('recBtn').onclick=()=>confirmTake(takeSession);
  $('recImport').onclick=()=>{closeTake();$('file').click();};
  $('rescue').onclick=()=>download(pcmWav([takeSession.samples]),tr('Recording backup.wav','录音备份.wav'),tr('My vocal','我的清唱'));
  new ResizeObserver(()=>{if(takeSession)waveView(takeSession,takeSession.phase==='analysis');}).observe(recCanvas);
  window.addEventListener('pagehide',()=>closeTake(false));
}
