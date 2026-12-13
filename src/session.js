// Data-only reader for v1/v2/v3 projects, including user-authored scores.
const embeddedMarker='<script type="application/json" id="embedded">';
async function readSession(text){
  if(text.startsWith('<')){
    const at=text.indexOf(embeddedMarker);
    if(at<0)throw Error(tr('Choose an interactive project exported from Drifter Harmony.','请选择 Drifter Harmony 导出的互动作品。'));
    text=text.slice(at+embeddedMarker.length,text.indexOf('<'+'/script>',at));
  }
  const pack=JSON.parse(text);
  const rate=pack.rate??24000;
  const check=(ok)=>{if(!ok)throw Error(tr('The interactive project data is incomplete.','互动作品的数据不完整。'));};
  check([24000,48000].includes(rate) && typeof pack.audio==='string' && pack.audio.length<16000000);
  const bytes=Uint8Array.fromBase64 ? Uint8Array.fromBase64(pack.audio)
    : Uint8Array.from(atob(pack.audio),c=>c.charCodeAt(0));
  check(bytes.length%4===0 && bytes.length<=rate*60*4 && bytes.length>=rate*.35*4);
  let source=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
  check(source.every(v=>Number.isFinite(v)&&Math.abs(v)<20));
  const duration=source.length/rate;
  if(rate!==RATE){
    const offline=new OfflineAudioContext(1,Math.round(duration*RATE),RATE);
    const b=offline.createBuffer(1,source.length,rate);
    b.copyToChannel(source,0);
    const src=offline.createBufferSource();
    src.buffer=b;src.connect(offline.destination);src.start();
    source=(await offline.startRendering()).getChannelData(0).slice();
  }
  const {score,key}=pack;
  const mode=score && (!pack.mode||pack.mode==='chart')?'chart':
    pack.mode==='bloom'||(!pack.rate&&!pack.mode)?'bloom':'classic';
  function readMix(saved,style){
  const mix=freshMix(style);
  if(saved?.on?.length===6 && Array.isArray(saved.on) && (pack.rate||saved.on.some(Boolean)||saved.solo>=0)){
    mix.on=saved.on.map(Boolean);
    if(Array.isArray(saved.level)&&saved.level.length===6&&saved.level.every(Number.isFinite))
      mix.level=saved.level.map(n=>clamp(n,0,100));
    if(Number.isInteger(saved.solo))mix.solo=clamp(saved.solo,-1,5);
    for(const name of ['harmony','width','room'])if(Number.isFinite(saved[name]))mix[name]=clamp(saved[name],0,100);
  }
  return mix;
  }
  const mix=readMix(pack.mix,mode);
  check((mode!=='chart' && key==='auto') || (typeof key==='string' && /^(?:[0-9]|10|11):(maj|min)$/.test(key)));
  if(score){
    const timed=(list,fn)=>Array.isArray(list) && list.length<=2000 && list.every((n,i)=>
      n && Number.isFinite(n.start) && Number.isFinite(n.end) && n.start>=0 && n.start<n.end &&
      n.end<=duration+.001 && (!i||list[i-1].end<=n.start+.00001) && fn(n));
    check(typeof score.key==='string' && /^(?:[0-9]|10|11):(maj|min)$/.test(score.key));
    check((mode!=='chart'||score.key===key) && timed(score.chords,n=>typeof n.name==='string' && n.name.length<20));
    check(Array.isArray(score.parts)&&score.parts.length===5 &&
      score.parts.every(part=>timed(part,n=>Number.isInteger(n.midi)&&n.midi>=20&&n.midi<=108)));
    check(!score.vowels || (Array.isArray(score.vowels)&&score.vowels.length===5&&score.vowels.every(x=>
      !x || (Array.isArray(x)&&x.length===3&&x.every(Number.isFinite)&&x[0]>=0&&x[0]<=1&&x[1]>=0&&x[2]<=duration))));
    check(!score.envelopes || (Array.isArray(score.envelopes)&&score.envelopes.length===6&&
      score.envelopes.every(a=>Array.isArray(a)&&a.length<2000&&a.every(x=>Array.isArray(x)&&x.length===2&&
        x.every(Number.isFinite)&&x[1]>=0&&x[1]<=2))));
  }
  const chartMix=score?readMix(pack.chartMix||pack.mix,'bloom'):undefined;
  return {source,score:mode==='chart'?score:undefined,authored:score,chartMix,mode,key,
    linked:mode==='bloom'&&pack.linked===true,
    tune:typeof pack.tune==='boolean'?pack.tune:mode==='bloom',
    title:String(pack.title||tr('My vocal','我的清唱')).slice(0,60),mix,kind:'作品'};
}
function saveSession(project,mix,cleanPage){
  const data=new Uint8Array(project.raw.buffer,project.raw.byteOffset,project.raw.byteLength);
  let audio;
  if(data.toBase64)audio=data.toBase64();
  else{
    let binary='';
    for(let i=0;i<data.length;i+=16384)binary+=String.fromCharCode(...data.subarray(i,i+16384));
    audio=btoa(binary);
  }
  const pack=JSON.stringify({title:project.title,kind:'作品',key:project.key,rate:RATE,
    mode:project.mode,tune:project.tune,linked:project.linked,score:project.authored,chartMix:project.chartMix,
    mix:{...mix,raw:false},audio}).replace(/</g,'\\u003c');
  return new Blob([cleanPage.replace(embeddedMarker,()=>embeddedMarker+pack)],{type:'text/html;charset=utf-8'});
}
