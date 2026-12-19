'use strict';
const RATE=48000;
const PAN=[0,-.16,-.66,.7,-.91,.92];
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const onTrack=(mix,i)=>mix.solo<0?mix.on[i]:mix.solo===i;
const trackGain=(mix,i)=>{
  if(mix.raw)return i===6?.94:0;
  if(i===6||!onTrack(mix,i))return 0;
  const f=mix.level[i]/100;
  if(mix.solo>=0)return f===0?0:Math.sqrt(f)*1.13;
  return f*(i>0?(mix.harmony??72)*.01:1)*1.07;
};
const pan=(mix,i)=>mix.solo>=0||i===6 ? 0 : PAN[i]*(mix.width??72)*.01;
const tail=1.75;
const roomMix=mix=>mix.raw||mix.solo>=0?0:(mix.room??30)/100;
const freshMix=mode=>mode==='bloom'?
  {on:Array(6).fill(true),level:[92,43,51,41,22,27],solo:-1,harmony:80,room:28,width:76,raw:false}:
  {on:[true,true,true,true,false,false],level:[89,39,43,37,22,28],solo:-1,harmony:72,room:28,width:74,raw:false};
const limit=x=>Math.abs(x)<=.70?x:Math.sign(x)*(.70+.22*Math.tanh((Math.abs(x)-.70)/.22));

// Short, offset wall reflections followed by a damped, decorrelated stereo field.
// Unit-energy normalisation keeps the wet dial independent of the sample rate.
function makeRoom(ctx){
  const rate=ctx.sampleRate,length=Math.round(tail*rate);
  const ir=ctx.createBuffer(2,length,rate);
  let seed=87123;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2147483648-1);
  for(let ch=0;ch<2;ch++){
    const x=ir.getChannelData(ch);
    let dark=0,bass=0,energy=0;
    for(let i=0;i<length;i++){
      const t=i/rate-.028;
      if(t<0)continue;
      const r=random();
      dark+=(r-dark)*(.45*Math.exp(-t*3)+.09);
      bass+=(dark-bass)*.045;
      x[i]=(dark-bass)*Math.min(1,t/.038)*Math.exp(-t*4.25);
      energy+=x[i]*x[i];
    }
    const normalize=.64/Math.sqrt(energy);
    for(let i=0;i<length;i++)x[i]*=normalize;
    for(const [ms,g] of [[16,.147],[29,-.117],[41,.1],[52,-.084],[67,.063],[81,.054],[95,-.038]]){
      x[Math.round((ms+ch*3.3+random()*2)*.001*rate)]=g;
    }
  }
  return ir;
}
function masterBus(ctx) {
  const trim=ctx.createGain(), limiter=ctx.createWaveShaper(), room=ctx.createConvolver();
  room.normalize=false;
  room.buffer=makeRoom(ctx);
  room.connect(trim);
  trim.gain.value=.25;
  limiter.curve=Float32Array.from({length:16385},(_,k)=>limit((k-8192)/2048));
  trim.connect(limiter).connect(ctx.destination);
  const splitter=ctx.createChannelSplitter(2);
  limiter.connect(splitter);
  const meters=[0,1].map(ch=>{
    const m=ctx.createAnalyser();
    m.fftSize=2048;splitter.connect(m,ch);
    return m;
  });
  return {trim,room,meters};
}
function channel(ctx,bus,buffer,i,mix,when,offline=false) {
  const src=ctx.createBufferSource(),g=ctx.createGain(),p=ctx.createStereoPanner(),send=ctx.createGain();
  src.buffer=buffer;
  src.connect(g).connect(p).connect(bus.trim);
  p.connect(send).connect(bus.room);
  const state=(m,initial=false)=>{
    const v=trackGain(m,i), stereo=pan(m,i), wet=roomMix(m)*(i===0?.56:1.22);
    if(initial){
      g.gain.setValueAtTime(offline?v:0,when);
      if(!offline)g.gain.linearRampToValueAtTime(v,when+.009);
      p.pan.value=stereo;send.gain.value=wet;
    }else{
      const now=Math.max(when+.01,ctx.currentTime);
      g.gain.setTargetAtTime(v,now,.012);
      p.pan.setTargetAtTime(stereo,now,.012);
      send.gain.setTargetAtTime(wet,now,.02);
    }
  };
  state(mix,true);
  return {src,g,state};
}
function pcmWav(channels,rate=RATE){
  const length=channels[0].length, stride=3*channels.length, bytes=new ArrayBuffer(44+length*stride);
  const v=new DataView(bytes);
  const put=(off,str)=>{for(let i=0;i<str.length;i++)v.setUint8(off+i,str.charCodeAt(i));};
  const u32=(off,n)=>v.setUint32(off,n,true),u16=(off,n)=>v.setUint16(off,n,true);
  put(0,'RIFF');u32(4,bytes.byteLength-8);put(8,'WAVEfmt ');u32(16,16);
  u16(20,1);u16(22,channels.length);u32(24,rate);u32(28,rate*stride);u16(32,stride);u16(34,24);
  put(36,'data');u32(40,bytes.byteLength-44);
  const out=new Uint8Array(bytes);
  for(let i=0,k=44;i<length;i++){
    for(const x of channels){
      const n=Math.round(clamp(x[i],-1,1)*8388607);
      out[k++]=n;out[k++]=n>>8;out[k++]=n>>16;
    }
  }
  return new Blob([bytes],{type:'audio/wav'});
}
async function mixChannels(tracks,mix){
  const samples=tracks[0].length;
  const length=samples+(roomMix(mix)>0?Math.round(RATE*tail):0);
  const ctx=new OfflineAudioContext(2,length,RATE), bus=masterBus(ctx);
  tracks.forEach((track,i)=>{
    if(trackGain(mix,i)<=0)return;
    const b=ctx.createBuffer(1,samples,RATE);
    b.copyToChannel(track,0);
    channel(ctx,bus,b,i,mix,0,true).src.start();
  });
  const result=await ctx.startRendering();
  return [result.getChannelData(0),result.getChannelData(1)];
}
