async function decode(file, recording=false) {
  if(!file.size) throw Error(tr('This recording is empty. Record again or choose an audio file.','录音为空，请重新录制或选择音频。'));
  if(file.size > 80*1024*1024) throw Error(tr('Choose a recording up to 80 MB.','文件太大，请导入 80 MB 以内的短录音。'));
  const ctx=new OfflineAudioContext(1,1,RATE);
  let decoded;
  try { decoded=await ctx.decodeAudioData(await file.arrayBuffer()); }
  catch { throw Error(tr('Your browser cannot read this audio. Try a WAV, MP3 or another supported format.','浏览器无法解码这段声音。请尝试 WAV、MP3 或浏览器支持的其他音频文件。')); }
  if(!recording && decoded.duration>60.001) throw Error(tr('Trim your recording to 60 seconds or less and try again.','目前支持 60 秒以内的片段，请先截取想练的一段。'));
  const samples=new Float32Array(Math.min(decoded.length,60*RATE));
  for(let ch=0; ch<decoded.numberOfChannels; ch++) {
    const x=decoded.getChannelData(ch);
    for(let k=0; k<samples.length; k++) samples[k]+=x[k]/decoded.numberOfChannels;
  }
  return samples;
}

class Player {
  constructor() {
    this.speed=1;
    this.offset=0;
    this.sources=[];
    this.loop=null;
    this.buffers=[];
  }
  activate() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master=masterBus(this.ctx);
      this.bus=this.master.trim;
    }
    if(this.ctx.state!=='running') this.ctx.resume().catch(()=>{});
  }
  load(tracks,speed=1) {
    this.pause();
    this.speed=speed;
    this.buffers=tracks.map(x=>{
      const buf=new AudioBuffer({length:x.length,numberOfChannels:1,sampleRate:RATE});
      buf.copyToChannel(x,0);
      return buf;
    });
  }
  get playing() {return this.sources.length>0;}
  get time() {return this.playing?this.timeAt(this.ctx.currentTime):this.offset;}
  timeAt(when) {
    let t=this.offset+Math.max(0,when-this.started)*this.speed;
    if(this.loop && t>=this.loop[1]) t=this.loop[0]+(t-this.loop[0])%(this.loop[1]-this.loop[0]);
    return Math.min(this.duration,t);
  }
  play() {
    if(this.playing || !this.buffers.length) return;
    this.activate();
    this.stopPreview();
    if(this.loop && (this.offset>=this.loop[1] || this.offset<this.loop[0])) this.offset=this.loop[0];
    if(this.offset>=this.duration-.001) this.offset=0;
    this.started=this.ctx.currentTime+.018;
    this.sources=this.buffers.map((_,i)=>this.channelAt(i,this.started));
    const first=this.sources[0].src;
    first.onended=()=>{
      if(this.sources[0]?.src!==first) return;
      this.sources=[]; this.offset=this.duration;
      this.onend?.();
    };
  }
  channelAt(i,when) {
    const ch=channel(this.ctx,this.master,this.buffers[i],i,this.mix,when);
    const {src}=ch;
    if(this.loop) {
      src.loop=true;
      src.loopStart=this.loop[0]/this.speed;
      src.loopEnd=this.loop[1]/this.speed;
    }
    src.start(when,this.timeAt(when)/this.speed);
    return ch;
  }
  // Web Audio snapshots a playing buffer. Crossfade only the changed voices
  // at the same sample time, even if the transport wraps during the switch.
  swapPair(pair){
    pair.forEach((x,j)=>this.buffers[j+2].copyToChannel(x,0));
    if(!this.playing)return;
    const when=Math.max(this.started,this.ctx.currentTime+.012);
    if(!this.loop&&this.timeAt(when)>=this.duration)return;
    for(const i of [2,3]){
      const {src,g}=this.sources[i];
      g.gain.setValueAtTime(trackGain(this.mix,i),when);
      g.gain.linearRampToValueAtTime(0,when+.009);
      src.stop(when+.010);
      this.sources[i]=this.channelAt(i,when);
    }
  }
  update() {
    this.sources.forEach(ch=>ch.state(this.mix));
  }
  pause() {
    this.stopPreview();
    this.offset=this.time;
    this.sources.forEach(({src,g})=>{
      src.onended=null;
      const now=this.ctx.currentTime;
      g.gain.cancelScheduledValues(now);
      g.gain.setTargetAtTime(0,now,.003);
      src.stop(now+.018);
    });
    this.sources=[];
  }
  seek(t, resume=this.playing) {
    this.pause();
    this.offset=clamp(t,0,this.duration);
    if(resume) this.play();
  }
  stopPreview() {
    for(const osc of this.tones || []) osc.stop();
    this.tones=[];
  }
  preview(midi,main) {
    this.activate();
    this.stopPreview();
    const now=this.ctx.currentTime;
    const tone=(pitch,delay,length)=>{
      const osc=this.ctx.createOscillator(), g=this.ctx.createGain(), at=now+delay;
      this.tones.push(osc);
      osc.frequency.value=440*2**((pitch-69)/12);
      osc.type='triangle';
      g.gain.setValueAtTime(0,at);
      g.gain.linearRampToValueAtTime(.21,at+.02);
      g.gain.exponentialRampToValueAtTime(.10,at+length*.65);
      g.gain.exponentialRampToValueAtTime(.001,at+length);
      osc.connect(g).connect(this.bus);
      osc.start(at); osc.stop(at+length+.01);
    };
    if(main==null)tone(midi,0,.96);
    else{
      tone(main,0,.68);
      tone(midi,.72,.68);
      tone(main,1.44,1.36);
      tone(midi,1.44,1.36);
    }
  }
}
