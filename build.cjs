'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

function build() {
  const read = name => fs.readFileSync(path.join(__dirname,'src',name),'utf8');
  const join = list => list.split(' ').map(name=>read(name+'.js')
    .replace(/^[ \t]*\/\/.*$/gm,'').replace(/^[ \t]+/gm,'')).join('\n');
  const settings = "try { if (localStorage.getItem('drifter-harmony.language') === 'zh') currentLocale = 'zh'; } catch {}";
  const sections = {
    styles: ['drifter.css','studio.css','tracks.css','dialogs.css','motion.css'].map(read).join('\n'),
    worker: join('locale pitch arrange expressive voice polish phrasing demo spectrum engine'),
    client: [join('locale'), settings, join('mixer loudness release mp4 portrait audio contour session scope timeline visuals performance views motion track-motion capture take language studio')].join('\n')
  };
  for (const part of [sections.client,sections.worker]) {
    assert(!/<\/script/i.test(part));
    new Function(part);
  }
  // Embed the favicon so downloaded interactive projects keep the same icon offline.
  const html = read('studio.html')
    .replace('href="./favicon.svg"', () => 'href="data:image/svg+xml,'+encodeURIComponent(read('favicon.svg'))+'"')
    .replace(/<!-- (styles|worker|client) -->/g,(_,key)=>sections[key]);
  assert(html.includes('<script type="application/json" id="embedded"></script>'), 'Publish only a blank project');
  assert(!/\/Users\/|[a-zA-Z0-9+/]{512,}|Harmony Lab|VOCAL SCOPE|Vocal Scope/.test(html), 'Unexpected private path, embedded media or old product name');
  // Only bundle local, licensed web fonts after the empty-project check.
  const fonts = [
    ['Cormorant Garamond','cormorant-garamond',400,'normal'],
    ['Cormorant Garamond','cormorant-garamond',300,'italic'],
    ['IBM Plex Mono','ibm-plex-mono',400,'normal']
  ].map(([name,id,weight,style])=>{
    const file = path.join(__dirname,'src/fonts',`${id}-latin-${weight}-${style}.woff2`);
    const bytes = fs.readFileSync(file);
    assert.equal(bytes.toString('ascii',0,4),'wOF2');
    return `@font-face{font-family:"${name}";font-weight:${weight};font-style:${style};font-display:swap;src:url(data:font/woff2;base64,${bytes.toString('base64')}) format('woff2')}`;
  });
  const licenses = ['CormorantGaramond','IBMPlexMono'].map(id=>read(`fonts/OFL-${id}.txt`));
  return html.replace('<style>',()=>`<style>/* ${licenses.join('\n')} */\n${fonts.join('\n')}\n`);
}
if (require.main===module) {
  const out = path.join(__dirname,'dist');
  fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'index.html'),build());
  for (const file of ['favicon.svg','favicon.ico']) {
    fs.copyFileSync(path.join(__dirname,'src',file),path.join(out,file));
  }
}
module.exports = build;
