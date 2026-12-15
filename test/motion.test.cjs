const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const source=file=>fs.readFileSync(path.join(__dirname,'../src',file+'.js'),'utf8');
const read=(file,name)=>source(file).match(new RegExp('^function '+name+'\\([\\s\\S]*?^}', 'm'))[0];
const clamp=(v,a,b)=>Math.min(Math.max(v,a),b);
const {geometry,ribbonY}=new Function('clamp',source('visuals').split("const plot=$('graphic')")[0]+
  '\nreturn {geometry,ribbonY}')(clamp);

test('voice preview selects the nearest groove or pitch and leaves silence empty',()=>{
  const project={notes:[[{start:0,end:4,midi:60}],[{start:2,end:6,midi:72}],[]]};
  const g=geometry(640,550,8,project.notes);
  let disc=true;
  const pick=new Function('levels','project','isDisc','ribbonY',
    [read('timeline','currentIndex'),read('performance','notePoint'),read('motion','nearestVoice'),
      'return nearestVoice'].join('\n'))([1,1,1],project,()=>disc,ribbonY);
  for(let i=0;i<3;i++){
    const [x,y]=g.point(g.radius(i),2.4);
    assert.equal(pick(g,x,y,2.4),i);
  }
  disc=false;
  assert.equal(pick(g,g.x(3),g.y(60),3),0);
  assert.equal(pick(g,g.x(3),g.y(72),3),1);
  assert.equal(pick(g,g.x(4),g.y(60),4),-1);
  assert.equal(pick(g,g.x(6),g.y(72),6),-1);
});

test('a hold restores the exact monitor on release, cancellation or focus loss',()=>{
  function target(){
    const events={};
    return {addEventListener(k,fn){events[k]=fn;},emit(k,params={}){events[k](params);},
      setPointerCapture(){},classList:{add(){},remove(){}}};
  }
  for(const end of ['pointerup','pointercancel','lostpointercapture','blur','visibilitychange']){
    const button=target(),win=target(),doc=target();
    const mix={raw:end==='blur',on:[true,true,false,true,true,false],solo:1};
    const before=structuredClone(mix);
    let tick,updates=0,suppressed=false;
    const install=new Function('window','document','player','setTimeout','clearTimeout','updateMix',
      'let focusTrack=1,busy=false,panel={open:false};return '+read('motion','installAudition'))(
        win,doc,{mix,playing:true},fn=>{tick=fn},()=>{tick=null},()=>updates++);
    install(button,3);
    const down=()=>button.emit('pointerdown',{button:0,isPrimary:true,pointerId:17});
    down();button.emit('pointerup',{pointerId:17});
    assert.equal(tick,null);assert.equal(updates,0);
    down();tick();
    assert.equal(mix.solo,3);assert.equal(mix.raw,false);
    button.emit('pointerup',{pointerId:18});
    assert.equal(mix.solo,3);
    const origin=end==='blur'?win:end==='visibilitychange'?doc:button;
    origin.emit(end);
    assert.deepEqual(mix,before);
    button.emit('click',{detail:1,preventDefault(){},stopImmediatePropagation(){suppressed=true}});
    assert(suppressed);
    assert.equal(updates,2);
  }
});
