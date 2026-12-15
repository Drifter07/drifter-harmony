const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const build = require('../build.cjs');

const source = name => fs.readFileSync(path.join(__dirname,'../src',name+'.js'),'utf8');
const Player = new Function(source('audio')+'\nreturn Player;')();
// Load just the state helpers, without starting the browser UI.
const timeline = source('timeline');
const helper = name => timeline.match(new RegExp('^function '+name+'\\([\\s\\S]*?^}', 'm'))[0];
const currentIndex = new Function('return '+helper('currentIndex'))();

test('the demo changes from five voices to six on the 10.625 s boundary', () => {
  const code=build().split('id="worker">')[1].split('</script>')[0];
  let result;
  const self={postMessage(message){ if(!message.progress) result=message; }};
  new Function('self',code)(self);
  self.onmessage({data:{mode:'bloom'}});
  assert.ifError(result.error);
  const {notes,chords,duration}=result;
  const at=(list,t)=>list[currentIndex(list,t)];
  const pitches=t=>notes.map(part=>at(part,t)?.midi);
  assert.equal(duration,16);
  assert.equal(at(chords,10.4).name,'G');
  assert.deepEqual(pitches(10.4),[74,62,71,79,undefined,67]);
  assert.equal(at(chords,10.625).name,'Cadd9');
  assert.deepEqual(pitches(10.625),[72,60,67,76,79,62]);
});

test('note lookup includes the start, excludes the end and leaves rests empty', () => {
  const notes=[{start:1,end:2},{start:2,end:3},{start:4,end:5}];
  assert.deepEqual([0,1,2,3,4,5].map(t=>currentIndex(notes,t)),[-1,0,1,-1,2,-1]);
  assert.equal(currentIndex([],0),-1);
});

test('the clock wraps at the loop end, including at practice speed', () => {
  const player=new Player();
  Object.assign(player,{duration:16,loop:[8,12],offset:9,started:1,speed:.75});
  assert.equal(player.timeAt(0),9);
  assert.equal(player.timeAt(5),8);
  assert.equal(player.timeAt(17),9);
  player.loop=null;
  assert.equal(player.timeAt(17),16);
});

test('natural completion holds the end position until replay', () => {
  const player=new Player();
  player.duration=16;
  player.buffers=[{}];
  player.ctx={state:'running',currentTime:0};
  player.channelAt=()=>({src:{}});
  player.play();
  player.sources[0].src.onended();
  assert.equal(player.playing,false);
  assert.equal(player.time,16);
  player.play();
  assert.equal(player.time,0);
});

test('a manual mute exits solo and changes only the requested voice', () => {
  const mix={raw:false,solo:3,on:[true,true,false,true,false,true]};
  const togglePart=new Function('player','names','updateMix',
    'let focusTrack; return '+helper('togglePart'))({mix},mix.on,()=>{});
  togglePart(1);
  assert.equal(mix.solo,-1);
  assert.deepEqual(mix.on,[true,false,false,true,false,true]);
});

const visualMath=source('visuals').split("const plot=$('graphic')")[0];
const {geometry,envelope,ribbonY}=new Function('RATE','clamp',
  visualMath+'\nreturn {geometry,envelope,ribbonY};')(48000,(v,a,b)=>Math.min(b,Math.max(a,v)));

test('record and ribbon positions round trip on both the demo and a shorter track list', () => {
  for(const [duration,time,parts,degrees] of [[16,10.4,6,234],[24,6,3,90]]){
    const g=geometry(700,680,duration,Array.from({length:parts},()=>[]));
    const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8);
    near(g.angle(time)*180/Math.PI,degrees);
    near(g.timeAt(...g.point(g.radius(0),time),true),time);
    near(g.timeAt(g.x(time),0,false),time);
    near((g.x(time)-g.x(0))/(g.x(duration)-g.x(0)),time/duration);
    assert.equal(g.timeAt(350,340,true),null);
    assert.ok(g.radius(0)>g.radius(parts-1));
  }
});

test('per-voice RMS preserves silence and is independent of other voices', () => {
  const wave=new Float32Array(1024);
  wave.set([3,4,0,0,6,8]);
  const levels=envelope(wave);
  assert.deepEqual(Array.from(levels.slice(0,3)),[.5,0,1]);
  assert.deepEqual(envelope(wave.map(v=>v/8)),levels);
  assert.ok(envelope(new Float32Array(512)).every(x=>x===0));
  assert.equal(envelope(null),null);
});

test('the ribbon shares one pitch scale and never bends into the next phrase across a rest', () => {
  const notes=[{start:0,end:.5,midi:60},{start:.7,end:1,midi:72}];
  const g=geometry(900,350,1,[notes]);
  assert.ok(g.y(72)<g.y(60));
  assert.equal(ribbonY(g,notes,0,1),g.y(60));
  assert.equal(ribbonY(g,notes,1,0),g.y(72));
  notes[1].start=.5;
  assert.equal(ribbonY(g,notes,0,1),ribbonY(g,notes,1,0));
});
