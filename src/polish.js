// Restorative track processing runs once, in the rendering worker.
// Keep an untouched copy for both A/B monitoring and repeat exports.
(() => {
  const tau=2*Math.PI;
  const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
  const ease=x=>x<=0?0:x>=1?1:x*x*(3-2*x);
  function filter(x, rate, type, hz, q, db=0) {
    const w=tau*hz/rate, c=Math.cos(w), a=Math.sin(w)/(2*q), A=10**(db/40);
    let b0,b1,b2,a0=1+a,a1=-2*c,a2=1-a;
    if(type==='hp'){b0=b2=(1+c)*.5;b1=-1-c;}
    else if(type==='lp'){b0=b2=(1-c)*.5;b1=1-c;}
    else{b0=1+a*A;b1=-2*c;b2=1-a*A;a0=1+a/A;a2=1-a/A;}
    b0/=a0;b1/=a0;b2/=a0;a1/=a0;a2/=a0;
    let s1=0,s2=0;
    for(let i=0;i<x.length;i++){
      const y=b0*x[i]+s1;
      s1=b1*x[i]-a1*y+s2;
      s2=b2*x[i]-a2*y;
      x[i]=y;
    }
  }

  function contourGain(x,rate,points){
    if(!points?.length)return;
    let k=0;
    for(let i=0;i<x.length;i++){
      const t=i/rate;
      while(k<points.length-1 && points[k+1][0]<=t)k++;
      const a=points[k], b=points[k+1]||a;
      const u=ease((t-a[0])/Math.max(.001,b[0]-a[0]));
      x[i]*=a[1]+u*(b[1]-a[1]);
    }
  }
  // Interpolate the compressor curve at 1/1024 of the reference level.
  // Use the original formula above the table instead of clipping loud inputs.
  const curves=[-.135,-.16].map(exponent=>Float64Array.from({length:4097},
    (_,i)=>(.24+.76*(i/1024)**2)**exponent));
  function finish(x, rate, analysis, index, gainPoints) {
    const lead=index===0;
    filter(x,rate,'hp',lead?68:[0,49,78,110,135,95][index],.71);
    // Leave the centre clear. The lead owns the intelligibility band.
    filter(x,rate,'bell',lead?345:460,.92,lead?-1.45:-2.05);
    if(lead){
      filter(x,rate,'bell',3100,.73,1.75);
      filter(x,rate,'bell',8050,.69,1.68);
    }else{
      filter(x,rate,'bell',2680,.82,-2.1);
      filter(x,rate,'lp',[0,4650,7300,8200,8300,6100][index],.68);
    }
    const first=analysis.notes[0].start, last=analysis.notes.at(-1).end;
    const levels=analysis.levels;
    const reference=clamp(levels[Math.floor(levels.length*.7)]||.1,.02,.3);
    const curve=curves[lead?0:1], scale=1024/reference;
    let rms=0,level=1,low=0,high=0;
    const attack=1-Math.exp(-1/(rate*.014)), release=1-Math.exp(-1/(rate*.14));
    const sibilance=1-Math.exp(-tau*4800/rate);
    for(let i=0;i<x.length;i++){
      const t=i/rate;
      const y=x[i],power=y*y;
      rms+=(power-rms)*(power>rms?attack:release);
      const at=Math.sqrt(rms)*scale, j=Math.floor(at);
      const desired=j<4096 ? curve[j]+(at-j)*(curve[j+1]-curve[j])
        : (.24+.76*(at/1024)**2)**(lead?-.135:-.16);
      level+=(desired-level)*(desired<level?attack:release);
      low+=sibilance*(y-low);
      high+=((y-low)**2-high)*attack;
      const deEss=clamp((Math.sqrt(high)-.009)*12,0,.51);
      const edge=lead ? ease((t-first+.9)/.38)*ease((last+.68-t)/.4) : 1;
      const fade=ease(Math.min(i,x.length-1-i)/rate/(lead?.024:.054));
      x[i]=(y-deEss*(y-low))*level*fade*edge;
    }
    contourGain(x,rate,gainPoints);
    return x;
  }
  globalThis.HarmonyPolish={finish};
})();
