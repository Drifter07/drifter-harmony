// Standalone WebCodecs exporter. MP4 movie and both tracks use the audio
// sample clock, including the final partial video frame and the AAC edit.
(() => {
  'use strict';
  const FPS=30, RATE=48000, WIDTH=1080, HEIGHT=1920;
  const videoConfig={codec:'avc1.420028', width:WIDTH, height:HEIGHT,
    framerate:FPS, bitrate:12000000, avc:{format:'avc'}};
  const audioConfig={codec:'mp4a.40.2', numberOfChannels:2, sampleRate:RATE, bitrate:256000};
  async function supported() {
    try {
      if (!globalThis.VideoFrame || !globalThis.AudioData) return false;
      const [v,a]=await Promise.all([VideoEncoder.isConfigSupported(videoConfig),
        AudioEncoder.isConfigSupported(audioConfig)]);
      return v.supported && a.supported;
    } catch { return false; }
  }

  const bytes=(...v)=>Uint8Array.of(...v);
  const zeros=n=>new Uint8Array(n);
  const word=v=>bytes(v>>>8,v);
  const uint=v=>bytes(v>>>24,v>>>16,v>>>8,v);
  const text=s=>new TextEncoder().encode(s);
  function join(...parts) {
    const b=zeros(parts.reduce((n,x)=>n+x.length,0));
    let pos=0;
    for(const p of parts){b.set(p,pos);pos+=p.length;}
    return b;
  }
  function box(id,...parts) {
    return join(uint(8+parts.reduce((n,x)=>n+x.length,0)),text(id),...parts);
  }
  const full=(id,flags,...parts)=>box(id,uint(flags),...parts);
  const matrix=join(uint(65536),zeros(12),uint(65536),zeros(12),uint(0x40000000));
  function descriptor(tag,...fields) {
    let n=fields.reduce((sum,x)=>sum+x.length,0);
    const size=[n&127];
    while(n>>=7)size.unshift(128|(n&127));
    return join(bytes(tag,...size),...fields);
  }
  function sampleEntry(track) {
    const base=join(zeros(6),word(1));
    if(track.video) {
      return box('avc1',base,zeros(16),word(WIDTH),word(HEIGHT),
        uint(72<<16),uint(72<<16),uint(0),word(1),zeros(32),word(24),word(65535),
        box('avcC',track.description));
    }
    const specific=descriptor(5,track.description || bytes(0x11,0x90));
    const decoder=descriptor(4,bytes(0x40,0x15),zeros(3),
      uint(audioConfig.bitrate),uint(audioConfig.bitrate),specific);
    const esds=full('esds',0,descriptor(3,word(2),bytes(0),decoder,descriptor(6,bytes(2))));
    return box('mp4a',base,zeros(8),word(2),word(16),uint(0),uint(RATE*65536),esds);
  }
  function vector(records,fn) {
    const out=zeros(records.length*4), view=new DataView(out.buffer);
    records.forEach((s,i)=>view.setUint32(i*4,fn(s,i)));
    return out;
  }
  function trackBox(t,length,base) {
    const v=t.video, samples=t.samples, n=samples.length;
    const tkhd=full('tkhd',7,zeros(8),uint(v?1:2),uint(0),uint(length),
      zeros(12),word(v?0:256),word(0),matrix,uint(v?WIDTH<<16:0),uint(v?HEIGHT<<16:0));
    const mdhd=full('mdhd',0,zeros(8),uint(RATE),uint(v?length:n*1024),word(0x55c4),word(0));
    const hdlr=full('hdlr',0,uint(0),text(v?'vide':'soun'),zeros(12),text(v?'Video\0':'Audio\0'));
    const dinf=box('dinf',full('dref',0,uint(1),full('url ',1)));
    const header=v?full('vmhd',1,zeros(8)):full('smhd',0,zeros(4));
    const step=v?RATE/FPS:1024, last=v?length-step*(n-1):step;
    const stts=n>1&&last!==step ?
      full('stts',0,uint(2),uint(n-1),uint(step),uint(1),uint(last)) :
      full('stts',0,uint(1),uint(n),uint(last));
    const keys=v?samples.filter(s=>s.key):[];
    const stbl=box('stbl',full('stsd',0,uint(1),sampleEntry(t)),stts,
      v?full('stss',0,uint(keys.length),vector(keys,s=>s.number)):zeros(0),
      full('stsc',0,uint(1),uint(1),uint(1),uint(1)),
      full('stsz',0,uint(0),uint(n),vector(samples,s=>s.length)),
      full('stco',0,uint(n),vector(samples,s=>base+s.offset)));
    const edit=v?zeros(0):box('edts',full('elst',0,uint(1),uint(length),uint(t.skip),word(1),word(0)));
    return box('trak',tkhd,edit,box('mdia',mdhd,hdlr,box('minf',header,dinf,stbl)));
  }
  function mux(video,audio,length) {
    if(!video.description || !video.samples[0]?.key || !audio.samples.length)
      throw Error(tr('The browser returned incomplete MP4 encoding data.','浏览器没有返回完整的 MP4 编码信息。'));
    const ftyp=box('ftyp',text('isom'),uint(512),text('isomiso2avc1mp41'));
    const mvhd=full('mvhd',0,zeros(8),uint(RATE),uint(length),uint(65536),word(256),
      zeros(10),matrix,zeros(24),uint(3));
    // One encoded sample per chunk, interleaved by presentation time.
    const ordered=video.samples.concat(audio.samples).sort((a,b)=>a.time-b.time);
    let offset=0;
    for(const s of ordered){s.offset=offset;offset+=s.length;}
    const moov=base=>box('moov',mvhd,trackBox(video,length,base),trackBox(audio,length,base));
    const base=ftyp.length+moov(0).length+8;
    const head=join(ftyp,moov(base),uint(8+offset),text('mdat'));
    return new Blob([head,...ordered.map(s=>s.blob)],{type:'video/mp4'});
  }

  async function encode({channels,rate=RATE,canvas,draw,onProgress=()=>{},signal}) {
    const n=channels?.[0]?.length;
    if(!n || rate!==RATE || channels.length!==2 || channels[1].length!==n ||
       canvas.width!==WIDTH || canvas.height!==HEIGHT)
      throw Error(tr('MP4 export requires 48 kHz stereo audio and a 1080 × 1920 canvas.','导出需要 48 kHz 双声道音频和 1080 × 1920 画布。'));
    const video={video:true,samples:[]}, audio={video:false,samples:[]};
    let ve,ae,failed,total=0;
    const close=()=>{ for(const encoder of [ve,ae]) if(encoder && encoder.state!=='closed') encoder.close(); };
    const check=()=>{
      if(signal?.aborted) throw new DOMException(tr('Video export canceled.','已取消视频导出。'),'AbortError');
      if(failed) throw failed;
    };
    check();
    if(!await supported())throw Error(tr('Your browser cannot encode H.264 video and AAC audio.','当前浏览器不支持 H.264 和 AAC 编码。'));
    check();
    const output=t=>(chunk,meta)=>{
      if(failed || signal?.aborted)return;
      try{
        if((total+=chunk.byteLength)>192*1024*1024)throw Error(tr('The video is too large. Try a shorter clip.','视频文件过大，请缩短片段。'));
        if(meta?.decoderConfig?.description) t.description=new Uint8Array(meta.decoderConfig.description).slice();
        if(t.video && chunk.timestamp<=(t.samples.at(-1)?.time??-1))throw Error(tr('The video encoder returned frames out of order.','视频编码器未按时间顺序输出。'));
        const buffer=zeros(chunk.byteLength);
        chunk.copyTo(buffer);
        t.samples.push({time:chunk.timestamp,key:chunk.type==='key',number:t.samples.length+1,
          length:buffer.length,blob:new Blob([buffer])});
      }catch(e){failed=e;}
    };
    const error=e=>{failed=e;};
    const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
    async function capacity(enc,limit) {
      const start=performance.now();
      while(enc.encodeQueueSize>=limit){
        check();
        if(performance.now()-start>30000)throw Error(tr('The encoder stopped responding. Try again.','编码器无响应，请重试。'));
        await pause();
      }
      check();
    }
    signal?.addEventListener('abort',close,{once:true});
    try {
      ve=new VideoEncoder({output:output(video),error});
      ae=new AudioEncoder({output:output(audio),error});
      ve.configure(videoConfig);
      ae.configure(audioConfig);
      onProgress(0);
      const count=Math.ceil(n*FPS/RATE);
      let pos=0;
      for(let i=0;i<count;i++) {
        const end=Math.min(n,(i+1)*RATE/FPS);
        while(pos<end){
          await capacity(ae,12);
          const len=Math.min(1024,n-pos);
          const data=new Float32Array(2*len);
          data.set(channels[0].subarray(pos,pos+len));
          data.set(channels[1].subarray(pos,pos+len),len);
          const frame=new AudioData({format:'f32-planar',sampleRate:RATE,numberOfChannels:2,
            numberOfFrames:len,timestamp:Math.round(pos*1e6/RATE),data});
          try{ae.encode(frame);}finally{frame.close();}
          pos+=len;
        }
        await capacity(ve,5);
        draw(i/FPS);
        check();
        const frame=new VideoFrame(canvas,{timestamp:Math.round(i*1e6/FPS),
          duration:Math.round(end*1e6/RATE)-Math.round(i*1e6/FPS)});
        try{ve.encode(frame,{keyFrame:i%(2*FPS)===0});}finally{frame.close();}
        onProgress(.97*(i+1)/count);
        if(i%5===4)await pause();
      }
      check();
      await Promise.all([ve.flush(),ae.flush()]);
      check();
      if(video.samples.length!==count)throw Error(tr('The encoder dropped video frames.','编码器丢失了视频帧。'));
      const extra=audio.samples.length*1024-n;
      if(extra<0)throw Error(tr('The encoder returned incomplete audio.','编码器未完整输出音频。'));
      // AudioToolbox AAC-LC priming is 2112 samples. Encoders which emit
      // one extra packet instead use 1024. Use an edit, never trim the PCM.
      audio.skip=extra>=2112 ? 2112 : extra>=1024 ? 1024 : 0;
      const result=mux(video,audio,n);
      onProgress(1);
      return result;
    } catch(e) {
      check();
      throw e;
    } finally {
      signal?.removeEventListener('abort',close);
      close();
    }
  }
  globalThis.HarmonyMP4={supported,encode};
})();
