// The first five columns are shared with scope001/analysis/contour.csv.
// Use film time for cropped videos, so a late source offset does not add silence.
function fromContour(text) {
  const [header,...lines]=text.trim().split(/\r?\n/);
  const columns=header.trim().split(',');
  const time=columns.includes('film_s')?columns.indexOf('film_s'):columns.indexOf('source_s');
  const freq=columns.includes('f0_display_hz')?columns.indexOf('f0_display_hz'):columns.indexOf('f0_raw_hz');
  const rms=columns.indexOf('mix_rms_dbfs');
  if(time<0 || freq<0 || lines.length>40000)throw Error(tr('Choose a pitch contour CSV with time and fundamental frequency columns.','请导入带时间和基频的音高曲线 CSV。'));
  const values=[];
  for(const line of lines) {
    if(!line.trim())continue;
    const cells=line.split(','), t=Number(cells[time]);
    if(!Number.isFinite(t)||!cells[time]?.trim()||t<0)continue;
    if(t>=60.0001)throw Error(tr('Trim the pitch contour to 60 seconds or less.','曲线时长超过 60 秒，请先截取一段。'));
    if(values.length && t<=values.at(-1).t)throw Error(tr('Each timestamp must be later than the previous one.','曲线时间必须递增。'));
    const f=Number(cells[freq]);
    const hz=f>=53 && f<=1200 ? f : 0;
    const db=cells[rms] ? Number(cells[rms]) : -16;
    const gain=hz?10**(clamp(Number.isFinite(db)?db:-16,-72,0)/20):0;
    values.push({t,hz,gain});
  }
  if(values.length<2)throw Error(tr('The pitch contour has too few valid points.','曲线中缺少有效数据。'));
  const hop=clamp(values[1].t-values[0].t,.001,.04);
  const x=new Float32Array(Math.round(RATE*Math.min(60,values.at(-1).t+hop)));
  let phase=0, gain=0, frequency=0, j=0;
  for(let i=0;i<x.length;i++){
    const t=i/RATE;
    while(j+1<values.length && values[j+1].t<=t)j++;
    const v=values[j], next=values[j+1];
    const voiced=v.hz && t>=v.t && t-v.t<2*hop;
    gain+=((voiced?v.gain:0)-gain)*.018;
    if(voiced) {
      frequency=v.hz;
      if(next?.hz && next.t-v.t<2*hop)frequency+=(next.hz-v.hz)*(t-v.t)/(next.t-v.t);
    }
    phase=(phase+2*Math.PI*frequency/RATE)%(Math.PI*2);
    x[i]=gain*(Math.sin(phase)+.25*Math.sin(2*phase)+.11*Math.sin(3*phase));
  }
  return x;
}

function contourFile(frames) {
  const output=['source_s,film_s,mix_rms_dbfs,f0_raw_hz,f0_display_hz'];
  for(const f of frames) {
    const time=f.t.toFixed(3);
    const hz=f.midi==null?'':(440*2**((f.midi-69)/12)).toFixed(3);
    const level=(20*Math.log10(Math.max(f.rms,1e-6))).toFixed(2);
    output.push([time,time,level,hz,hz].join(','));
  }
  return new Blob([output.join('\r\n')+'\r\n'],{type:'text/csv;charset=utf-8'});
}
