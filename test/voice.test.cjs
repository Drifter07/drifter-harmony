const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/voice.js');
require('../src/phrasing.js');

const rate = 48000;
function take(pitch, seconds=2, gap = -1) {
  const frames = Array.from({length:seconds*100}, (_,i)=>({
    midi:i===gap ? null : pitch(i/100), t:i/100, confidence:1, rms:.3
  }));
  const notes = [{start:0, end:seconds, midi:60}];
  let phase=0;
  const samples=Float32Array.from({length:seconds*rate},(_,i)=>{
    const t=i/rate;
    phase+=2*Math.PI*440*2**((pitch(t)-69)/12)/rate;
    if (Math.round(100*t)===gap) return .13*Math.sin(t*2*Math.PI*5520);
    return .4*Math.sin(phase)+.12*Math.sin(2*phase+.3);
  });
  return {samples,analysis:{frames,hop:.01,notes,guide:notes,correction:new Float32Array(frames.length)}};
}

// Interpolate rising zero crossings to measure the synthetic vowel independently.
function midi(x,t) {
  const start=Math.round((t-.021)*rate);
  let first, last, cycles=0;
  for(let i=start;i<start+rate*.042;i++){
    if (x[i]>=0 && x[i-1]<0) {
      last=i-x[i]/(x[i]-x[i-1]);
      first??=last;
      cycles++;
    }
  }
  assert.ok(cycles>=4);
  return 69+12*Math.log2((cycles-1)*rate/(last-first)/440);
}

test('a steady vowel cut mid-note stays near the singer at both tuning extremes',()=>{
  for(const offset of [-.34,.34]){
    const {samples,analysis}=take(()=>60+offset,3);
    const lead=HarmonyPhrasing.retune(samples,rate,analysis);
    const part=HarmonyVoice.render(samples,rate,analysis,[{start:0,end:3,midi:55}],1);
    const cached = {...analysis, correction:new Float32Array(analysis.frames.length)};
    HarmonyPhrasing.retune(null,rate,cached);
    assert.deepEqual(cached.correction,analysis.correction);
    for(let i=286;i<=297;i++){
      const m=midi(lead,i/100);
      assert.ok(Math.abs(m-60-offset)<.1);
      assert.ok(Math.abs(m-midi(part,i/100)-5)<.15);
    }
  }
});

test('Bloom keeps the harmonic interval during vibrato across independent articulation delays',()=>{
  const {samples,analysis}=take(t=>60+.48*Math.sin(2*Math.PI*6.3*t));
  const lead=HarmonyPhrasing.retune(samples,rate,analysis);
  for(const [index,target] of [48,55,64,67,57].entries()){
    const notes=[{start:0,end:2,midi:target}];
    const part=HarmonyVoice.render(samples,rate,analysis,notes,index);
    const errors=[];
    for(let i=15;i<185;i++){
      errors.push(100*Math.abs(midi(part,i/100)-midi(lead,i/100)-(target-60)));
    }
    errors.sort((a,b)=>a-b);
    assert.ok(errors[Math.floor(errors.length*.9)]<12);
  }
});

test('a 10 ms fricative survives the most delayed Bloom part',()=>{
  const {samples,analysis}=take(()=>60,1,50);
  const part=HarmonyVoice.render(samples,rate,analysis,[{start:0,end:1,midi:57}],4);
  const gap=part.subarray(.495*rate,.505*rate);
  const power=gap.reduce((sum,x)=>sum+x*x,0)/gap.length;
  assert.ok(power>.0001);
  assert.equal(Math.abs(gap[0]),0);
  assert.equal(Math.abs(gap.at(-1)),0);
});

test('Linked follows more of a large scoop on the same held note',()=>{
  const {samples,analysis}=take(t=>60+1.6*Math.exp(-(((t-.8)/.06)**2)));
  const notes=[{start:0,end:2,midi:64}];
  const regular=HarmonyVoice.render(samples,rate,analysis,notes,2,false);
  const linked=HarmonyVoice.render(samples,rate,analysis,notes,2,true);
  assert.ok(midi(linked,.8)>midi(regular,.8)+.1);
  assert.ok(Math.abs(midi(linked,1.5)-midi(regular,1.5))<.02);
});

test('the contextual note centre also determines the direction of gentle tuning',()=>{
  const {samples,analysis}=take(()=>60.54,4);
  analysis.notes=[{start:0,end:4,midi:61}];
  const lead=HarmonyPhrasing.retune(samples,rate,analysis);
  assert.ok(midi(lead,.25)<60.45);
});

test('pitch-synchronous tuning follows its correction and leaves unshifted edges intact',()=>{
  for(const note of [48,60,72]){
    const {samples,analysis}=take(()=>note+.3,3,150);
    analysis.notes=analysis.guide=[
      {start:0,end:1.495,midi:note}, {start:1.505,end:3,midi:note}
    ];
    const tuned=HarmonyPhrasing.retune(samples,rate,analysis);
    for(const t of [.5,1,2,2.5]){
      const shift=analysis.correction[Math.round(t*100)];
      assert.ok(shift<-.15);
      assert.ok(Math.abs(midi(tuned,t)-(note+.3+shift))<.02);
    }
    for(const [a,b] of [[0,.02],[1.495,1.505],[2.92,3]]){
      const start=Math.round(a*rate);
      assert.ok(tuned.subarray(start,Math.round(b*rate)).every((x,i)=>x===samples[start+i]));
    }
  }
});

test('a continuous voiced run cannot pull Bloom into the previous word or a scored rest',()=>{
  const {samples,analysis}=take(()=>60,1);
  analysis.notes=analysis.guide=[
    {start:0,end:.2,midi:60}, {start:.2,end:.46,midi:60}, {start:.57,end:1,midi:60}
  ];
  const part=HarmonyVoice.render(samples,rate,analysis,[
    {start:.2,end:.46,midi:55}, {start:.57,end:1,midi:59}
  ],1);
  for(const [start,end] of [[0,.2],[.46,.57]]) {
    assert.ok(part.subarray(Math.round(rate*start),Math.round(rate*end)).every(v=>v===0));
  }
  assert.ok(Math.abs(midi(part,.34)-55)<.1);
  assert.ok(Math.abs(midi(part,.78)-59)<.1);
});

test('a bass change under a sustained lead lands on both sides of the transition',()=>{
  const {samples,analysis}=take(()=>60,1);
  const part=HarmonyVoice.render(samples,rate,analysis,[
    {start:0,end:.5,midi:48}, {start:.5,end:1,midi:53}
  ],0);
  assert.ok(Math.abs(midi(part,.45)-48)<.18);
  assert.ok(Math.abs(midi(part,.55)-53)<.18);
});
