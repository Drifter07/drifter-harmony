// Short-time Fourier transform with Hann windows. Display lower harmonics in
// blue and teal, using the original F0 estimate for the foreground trace.
function spectrum(x) {
  const width=Math.min(3600,Math.max(768,Math.round(x.length/RATE*166)));
  const bins=1024,n=2*bins,stop=236;
  const pixels=new Uint8ClampedArray(width*stop*4),sample=new Float32Array(n);
  const real=new Float32Array(n),imag=new Float32Array(n),reorder=new Uint16Array(n);
  const cos=new Float32Array(bins),sin=new Float32Array(bins);
  for(let i=0;i<n;i++){
    let j=i, r=0;
    for(let s=1;s<n;s*=2){r=(r<<1)|(j&1);j>>=1;}
    reorder[i]=r;
    sample[i]=.5-.5*Math.cos(2*Math.PI*i/n);
    if(i<bins){cos[i]=Math.cos(2*Math.PI*i/n);sin[i]=-Math.sin(2*Math.PI*i/n);}
  }
  for(let col=0;col<width;col++){
    const at=Math.round(x.length*col/width)-bins;
    imag.fill(0);
    for(let j=0;j<n;j++)real[reorder[j]]=(x[at+j]||0)*sample[j];
    for(let half=1;half<n;half*=2){
      const step=bins/half;
      for(let i=0;i<n;i+=half*2)for(let j=0;j<half;j++){
        const idx=j*step,a=i+j,b=a+half;
        const u=real[b]*cos[idx]-imag[b]*sin[idx],v=real[b]*sin[idx]+imag[b]*cos[idx];
        real[b]=real[a]-u;imag[b]=imag[a]-v;real[a]+=u;imag[a]+=v;
      }
    }
    for(let j=0;j<stop;j++){
      const power=real[j]*real[j]+imag[j]*imag[j];
      const level=Math.min(1,Math.max(0,(10*Math.log10(power+1e-8)+30+Math.min(14,j*.12))/68));
      const ix=4*((stop-1-j)*width+col);
      pixels[ix]=6+135*level**5;
      pixels[ix+1]=15+231*level**1.72;
      pixels[ix+2]=27+215*Math.min(1,level*1.38)**1.5;
      pixels[ix+3]=255;
    }
  }
  return {pixels,width,stop};
}
