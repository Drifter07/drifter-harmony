'use strict';
const RATE = 48000;

// WSOLA for practice playback. Keep the windows at their natural sample
// rate and align each new one with the tail of its predecessor.
function stretch(x, speed) {
  const hop = 1152, radius = 576;
  const y = new Float32Array(Math.round(x.length / speed));
  y.set(x.subarray(0, 2*hop));
  for (let dst = hop; dst < y.length; dst += hop) {
    const ideal = Math.round(dst * speed);
    const min = Math.max(0, ideal-radius), max = Math.min(x.length - hop, ideal + radius);
    const end = Math.min(hop, y.length-dst);
    let best = ideal, bestScore = -Infinity;
    // A coarse search followed by a small full-resolution refinement.
    const compare = (from, to, step, stride) => {
      for (let p=from; p<=to; p+=step) {
        let dot=0, power=1e-10;
        for (let k=0; k<end; k+=stride) {
          const a=y[dst+k], b=x[p+k];
          dot+=a*b;
          power+=a*a+b*b;
        }
        const match = (2*dot/power) - .035*Math.abs(p-ideal)/radius;
        if(match > bestScore) { best=p; bestScore=match; }
      }
    };
    if(max>=min) {
      compare(min,max,12,16);
      bestScore=-Infinity;
      compare(Math.max(min,best-11),Math.min(max,best+11),1,3);
    }
    for(let k=0;k<end;k++) {
      const fade=k/hop;
      y[dst+k] += fade * ((x[best+k] || 0) - y[dst+k]);
      if(dst+k+hop<y.length) y[dst+k+hop] = x[best+k+hop] || 0;
    }
  }
  return y;
}

self.onmessage = ({ data }) => {
  currentLocale = data.locale === 'zh' ? 'zh' : 'en';
  try {
    if (data.inspect) {
      const {frames}=HarmonyPitch.analyze(data.inspect,RATE);
      const curve=Float32Array.from(frames,f=>f.midi!=null && f.confidence>=.7 ? f.midi : NaN);
      self.postMessage({curve},[curve.buffer]);
      return;
    }
    if (data.speed) {
      const tracks = data.tracks.map(x => stretch(x, data.speed));
      self.postMessage({tracks}, tracks.map(x=>x.buffer));
      return;
    }
    const samples = data.samples || summerNight(RATE);
    if (samples.length < RATE*.35) throw Error(tr('Try a longer take. Sing for at least one second.','这段录音太短了。试着清唱一句，至少持续一秒。'));
    if (samples.length > RATE*60) throw Error(tr('Trim the recording to 60 seconds or less.','目前支持 60 秒以内的片段，请先截取想练的一段。'));
    if(!data.analysis){
      let peak=0;
      for(const v of samples)peak=Math.max(peak,Math.abs(v));
      if(!(peak>.0001))throw Error(tr('The recording is nearly silent. Check your microphone or try another take.','这段音频几乎没有声音，请检查麦克风或换一段录音。'));
      if(!data.normalized){
        const gain=Math.min(25,.8/peak);
        for(let i=0;i<samples.length;i++)samples[i]*=gain;
      }
    }
    const analysis=data.analysis ?? HarmonyPitch.analyze(samples,RATE);
    // The UI shows the contextual guide in bloom. On a mode/key change
    // recover the raw note centres from cached frames, never from the guide.
    if(data.analysis) analysis.notes=HarmonyPitch.segmentFrames(analysis.frames,analysis.hop,samples.length/RATE);
    const voiced = analysis.notes.reduce((t,n)=>t+n.end-n.start,0);
    if (voiced < .16) throw Error(tr('No stable pitch detected. Try singing or humming in a quieter room.','没听清稳定的音高。请在安静的地方清唱，或试一段持续的哼唱。'));
    const bloom=data.mode==='bloom'&&!data.score;
    const requested=data.pair?.key || data.key || 'auto';
    const plan=bloom?HarmonyExpressive.score(samples,RATE,analysis,requested,data.pair)
        :data.score||HarmonyArrange.arrange(analysis.notes,requested);
    const {key,chords,parts}=plan;
    const guide=bloom?plan.guide:analysis.notes;
    analysis.guide=bloom?guide:null;
    analysis.levels=analysis.frames.filter(f=>f.midi!=null).map(f=>f.rms).sort((a,b)=>a-b);
    // A slide comparison shares the exact score, lead, bass, responses and mix.
    const pair=data.pair;
    const leadEnv=bloom&&!pair?HarmonyPhrasing.dynamics(analysis,0):data.score?.envelopes?.[0];
    const tracks = pair?[]:[HarmonyPolish.finish(samples.slice(),RATE,analysis,0,leadEnv)];
    analysis.correction=bloom && data.tune!==false ? new Float32Array(analysis.frames.length) : null;
    // Bloom rebuilds the accompaniment when tuning is enabled. Defer the
    // unused full-length pitch shift until then. Close switches in place.
    const defer=bloom && data.tune===false && (data.deferTuning || pair);
    const tuned=defer ? null : HarmonyPhrasing.retune(tracks[0],RATE,analysis,samples);
    parts.forEach((notes, i) => {
      if(pair && i!==1 && i!==2)return;
      if(!pair)self.postMessage({progress:i+1});
      const voice=HarmonyVoice.render(samples,RATE,analysis,notes,i,bloom&&data.linked&&(i===1||i===2));
      const setting=data.score?.vowels?.[i];
      const amount=bloom ? 0 : setting ? setting[0] : i===4 ? .78 : i===0 ? .37 : 0;
      if(amount && notes.some(n=>n.end-n.start>(data.mode==='classic'?.19:.14))){
        const body=HarmonyVoice.sustain(samples,RATE,analysis,notes,i,setting?.slice(1));
        if(body)for(let k=0;k<voice.length;k++)voice[k]=voice[k]*(1-amount)+body[k]*amount;
      }
      const envelope=bloom?HarmonyPhrasing.dynamics(analysis,i+1):data.score?.envelopes?.[i+1];
      tracks.push(HarmonyPolish.finish(voice,RATE,analysis,i+1,envelope));
    });
    const transfers=tracks.map(x=>x.buffer);
    if(pair){self.postMessage({tracks},transfers);return;}
    const result={caution:HarmonyPitch.caution(analysis.frames),key,chords,notes:[guide,...parts],tracks,tuned,duration:samples.length/RATE,voiced};
    if(!data.analysis){
      result.image=spectrum(samples);
      result.raw=samples;
      result.frames=analysis.frames;
      result.hop=analysis.hop;
      transfers.push(samples.buffer,result.image.pixels.buffer);
    }
    if(!data.analysis?.planning)result.planning=analysis.planning;
    if(tuned)transfers.push(tuned.buffer);
    self.postMessage(result,transfers);
  } catch (err) {
    self.postMessage({error:err.message});
  }
};
