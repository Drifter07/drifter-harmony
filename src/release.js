// Render the selected mix once for audition, release, and untrimmed export.
function finishMix(channels,rate) {
  const hop=Math.round(rate*.01), length=channels[0].length;
  const power=[];
  let high=0;
  for(let i=0;i<length;i+=hop){
    let sum=0;
    for(let j=i;j<Math.min(length,i+hop);j++)
      sum+=channels[0][j]**2+channels[1][j]**2;
    power.push(sum);high=Math.max(high,sum);
  }
  if(!high)throw Error(tr('This mix is silent. Turn on a part and try again.','当前组合没有声音，请切换声部。'));
  const start=Math.max(0,(power.findIndex(v=>v>high*.000013)-10)*hop);
  let last=power.length-1;
  while(last>0 && power[last]<=high*.00000025)last--;
  const end=Math.min(length,(last+19)*hop);
  const trimmed=channels.map(x=>{
    const y=x.slice(start,end);
    const attack=Math.min(Math.round(rate*(start?.042:.004)),y.length>>2);
    const release=Math.min(Math.round(rate*(end<length?.14:.023)),y.length>>2);
    for(let i=0;i<attack;i++)y[i]*=.5-.5*Math.cos(Math.PI*i/attack);
    for(let i=0;i<release;i++)y[y.length-1-i]*=.5-.5*Math.cos(Math.PI*i/release);
    return y;
  });
  return {...HarmonyLoudness.master(trimmed,rate),start:start/rate,end:end/rate};
}

// Store the media Blobs directly in the ZIP. Only the checksum needs to
// read their contents, one MiB at a time, including for the encoded movie.
const zipCrcTable=Uint32Array.from({length:256},(_,v)=>{
  for(let i=0;i<8;i++)v=(v>>>1)^((v&1)?0xedb88320:0);
  return v;
});
async function zipChecksum(file){
  let sum=-1;
  const block=1024*1024;
  for(let pos=0;pos<file.size;pos+=block){
    const bytes=new Uint8Array(await file.slice(pos,pos+block).arrayBuffer());
    for(let i=0;i<bytes.length;i++)sum=(sum>>>8)^zipCrcTable[(sum^bytes[i])&255];
  }
  return ~sum;
}

// Stored ZIP32, UTF-8 filenames, no library or network required.
async function storedZip(files){
  const entries=[],dir=[],encoder=new TextEncoder();
  const now=new Date();
  const date=((now.getFullYear()-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate();
  const time=(now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1);
  function header(...values){
    const out=new Uint8Array(values.reduce((n,[size])=>n+size,0));
    let at=0;
    for(let [size,x] of values){
      while(size--){out[at++]=x&255;x>>>=8;}
    }
    return out;
  }
  let offset=0, dirSize=0, count=0;
  for(const [path,file] of files){
    const name=encoder.encode(path);
    // Local record, central directory record and end-of-directory record.
    const size=offset+file.size+dirSize+2*name.length+30+46+22;
    if(name.length>65535 || ++count>=65535 || size>=0xffffffff)
      throw Error(tr('This project exceeds the ZIP size limit. Export the files separately.','作品超出 ZIP 文件大小限制，请分别导出。'));
    const crc=await zipChecksum(file);
    const common=[[2,20],[2,2048],[2,0],[2,time],[2,date],[4,crc],[4,file.size],[4,file.size],[2,name.length],[2,0]];
    const local=header([4,0x04034b50],...common);
    const index=header([4,0x02014b50],[2,20],...common,[2,0],[2,0],[2,0],[4,0],[4,offset]);
    entries.push(local,name,file);
    dir.push(index,name);
    dirSize+=index.length+name.length;
    offset+=local.length+name.length+file.size;
  }
  const end=header([4,0x06054b50],[4,0],[2,count],[2,count],[4,dirSize],[4,offset],[2,0]);
  return new Blob([...entries,...dir,end],{type:'application/zip'});
}

function zipName(input,fallback){
  const safe=String(input??'').normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'_');
  const name=Array.from(safe).slice(0,54).join('').replace(/^[. ]+|[. ]+$/g,'')||fallback;
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name)?'_'+name:name;
}
function* stemFiles(tracks,labels,folder=''){
  for(let i=0;i<tracks.length;i++){
    const name=String(i).padStart(2,'0')+' '+zipName(labels[i],tr('Part','声部'))+'.wav';
    yield [folder+name,pcmWav([tracks[i]])];
  }
}
async function stemsZip(tracks,labels){
  return storedZip(stemFiles(tracks,labels));
}

async function releaseZip({title,wave,film,tracks,labels,data,master,full}){
  // audibleTracks also carries an unprocessed reference at index 6.
  // A release must contain only the six production tracks and their mix.
  if(data.mix?.raw)throw Error(tr('Switch from Dry to Mix before creating a project bundle.','请先退出原声对比，再打包作品。'));
  if(tracks.length!==6 || labels.length!==6 ||
     !tracks.every(x=>x instanceof Float32Array && x.length && x.length===tracks[0].length))
    throw Error(tr('The project needs six stems of equal length.','需要六条等长的制作分轨。'));
  if(!wave?.size || !full?.size || (film!=null && !film.size))throw Error(tr('The master is empty. Export it again.','成品文件为空，请重新导出。'));
  const name=zipName(title,tr('Harmony project','和声作品'));
  const {start,end,loudness,peakDb}=master;
  const info=[
    tr(name,'《'+name+'》')+' · Drifter Harmony',
    '',
    tr('Only share the files in the “For sharing” folder publicly.','对外分享时，请只发送“可分享成品”里的文件。'),
    film?tr('The WAV is the audio master. The vertical MP4 uses the same mix.','WAV 是成品音频，MP4 是配有同一版混音的竖屏视频。'):tr('This bundle includes the WAV master without video.','本包提供成品 WAV，未包含视频。'),
    tr('The master covers '+start.toFixed(2)+' s to '+end.toFixed(2)+' s of the full mix.',
       '成品取自全长混音的第 '+start.toFixed(2)+' 秒至第 '+end.toFixed(2)+' 秒。'),
    tr('Integrated loudness '+loudness.toFixed(1)+' LUFS, true peak '+peakDb.toFixed(1)+' dBTP.',
       '综合响度 '+loudness.toFixed(1)+' LUFS，真峰值 '+peakDb.toFixed(1)+' dBTP。'),
    '',
    tr('The “Production” folder contains the lead and all harmony stems, including muted parts. Share it only with collaborators.','“制作素材”包含可单独播放的主唱和全部和声，包括混音时静音的声部。请仅交给参与制作的人。'),
    tr('Import all six mono WAV files at the same starting point in your DAW. They retain vocal processing, before fader levels, panning and reverb.','把六条单声道 WAV 从同一起点导入音频工作站。分轨保留声部处理，不含推子、声像和混响。'),
    tr('The full mix and analysis follow the original recording timeline. All WAV files are 48 kHz, 24-bit.','全长混音和分析数据沿用录音时间轴。所有 WAV 均为 48 kHz、24 bit。'),
    tr('The original dry recording and interactive page are excluded from this bundle.','本包不含未经处理的原声备份和互动网页。'),''
  ].join('\r\n');
  const analysis=JSON.stringify(data,(key,value)=>{
    if(value instanceof ArrayBuffer || ArrayBuffer.isView(value) || value instanceof Blob)return undefined;
    if(['audio','embedded','samples','html'].includes(key) || (key==='raw' && typeof value!=='boolean'))return undefined;
    return value;
  });
  function* files(){
    yield [tr('Readme.txt','交付说明.txt'),new Blob(['\ufeff',info])];
    yield [tr('For sharing/','可分享成品/')+name+tr(' · Master.wav',' · 成品.wav'),wave];
    if(film)yield [tr('For sharing/','可分享成品/')+name+tr(' · Vertical.mp4',' · 竖屏.mp4'),film];
    yield [tr('Production/Full mix.wav','制作素材/全长混音.wav'),full];
    yield [tr('Production/Part analysis.json','制作素材/声部分析.json'),new Blob([analysis])];
    yield* stemFiles(tracks,labels,tr('Production/Vocal stems/','制作素材/人声分轨/'));
  }
  return storedZip(files());
}
