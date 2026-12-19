// Short-time Fourier transform with Hann windows. Display lower harmonics in
// blue and teal, using the original F0 estimate for the foreground trace.
function spectrum(x) {
  const width=Math.min(3600,Math.max(768,Math.round(x.length/RATE*166)));
  const bins=1024,n=2*bins,stop=236;
  const pixels=new Uint8ClampedArray(width*stop*4),sample=new Float32Array(n);
  const real=new Float32Array(n),imag=new Float32Array(n),reorder=new Uint16Array(bins);
  const cos=new Float32Array(bins),sin=new Float32Array(bins);
  for(let i=0;i<n;i++){
    sample[i]=.5-.5*Math.cos(2*Math.PI*i/n);
    if(i>=bins)continue;
    reorder[i]=(reorder[i>>1]>>1)|((i&1)*bins);
    cos[i]=Math.cos(2*Math.PI*i/n);sin[i]=-Math.sin(2*Math.PI*i/n);
  }
  for(let col=0;col<width;col++){
    const at=Math.round(x.length*col/width)-bins;
    // The two window halves land in adjacent slots after bit reversal.
    // Do the first real butterfly here, retaining float32 window rounding.
    for(let j=0;j<bins;j++){
      const k=reorder[j],p=at+j,q=p+bins;
      const a=Math.fround((p<0||p>=x.length?0:x[p]||0)*sample[j]);
      const b=Math.fround((q>=x.length?0:x[q]||0)*sample[j+bins]);
      real[k]=a+b;real[k+1]=a-b;
    }
    // Each real subtransform is conjugate symmetric. Keep DC and Nyquist
    // real, and store the conjugate of the negative bin directly at split-j.
    for(let half=2;half<n;half*=2){
      const step=bins/half,limit=Math.min(half/2,stop);
      for(let i=0;i<n;i+=half*2){
        const split=i+half,mid=i+half/2;
        const dc=real[i],pair=real[split];
        real[i]=dc+pair;real[split]=dc-pair;
        imag[mid]=-real[mid+half];
        for(let j=1;j<limit;j++){
          const idx=j*step,a=i+j,b=split+j,c=split-j;
          const u=real[b]*cos[idx]-imag[b]*sin[idx],v=real[b]*sin[idx]+imag[b]*cos[idx];
          real[c]=real[a]-u;imag[c]=v-imag[a];real[a]+=u;imag[a]+=v;
        }
      }
    }
    for(let j=0;j<stop;j++){
      const power=real[j]*real[j]+imag[j]*imag[j];
      const level=Math.min(1,Math.max(0,(10*Math.log10(power+1e-8)+30+Math.min(14,j*.12))/68));
      const ix=4*((stop-1-j)*width+col);
      const squared=level*level,blue=Math.min(1,level*1.38);
      pixels[ix]=6+135*squared*squared*level;
      pixels[ix+1]=15+231*level**1.72;
      pixels[ix+2]=27+215*blue*Math.sqrt(blue);
      pixels[ix+3]=255;
    }
  }
  return {pixels,width,stop};
}
