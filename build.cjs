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
    styles: read('studio.css'),
    worker: join('locale pitch arrange expressive voice polish phrasing demo spectrum engine'),
    client: [join('locale'), settings, join('mixer loudness release mp4 portrait audio contour session scope timeline capture take language studio')].join('\n')
  };
  for (const part of [sections.client,sections.worker]) {
    assert(!/<\/script/i.test(part));
    new Function(part);
  }
  const html = read('studio.html').replace(/<!-- (styles|worker|client) -->/g,(_,key)=>sections[key]);
  assert(html.includes('<script type="application/json" id="embedded"></script>'), 'Publish only a blank project');
  assert(!/\/Users\/|[a-zA-Z0-9+/]{512,}|Harmony Lab|VOCAL SCOPE|Vocal Scope/.test(html), 'Unexpected private path, embedded media or old product name');
  return html;
}
if (require.main===module) {
  const out = path.join(__dirname,'dist');
  fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'index.html'),build());
}
module.exports = build;
