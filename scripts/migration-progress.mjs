import { readFile, writeFile, access } from 'node:fs/promises'
import { resolve, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const manifest = JSON.parse(await readFile(resolve(root, 'migration-tracker.json'), 'utf8'))
const allowed = new Set(['planned', 'in-progress', 'prototype', 'converted'])
if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.groups)) throw new Error('Unsupported tracker format')
const names = new Set()
for (const group of manifest.groups) {
  if (!group.name || !Array.isArray(group.units) || !group.units.length) throw new Error('Every group needs a name and units')
  for (const unit of group.units) {
    const id = `${group.name}/${unit.name}`
    if (!unit.name || names.has(id) || !allowed.has(unit.status) || !unit.note || !Array.isArray(unit.evidence)) throw new Error(`Invalid unit: ${id}`)
    names.add(id)
    if (unit.status === 'converted' && !unit.evidence.length) throw new Error(`Converted unit requires evidence: ${id}`)
    unit.missingEvidence = []
    for (const path of unit.evidence) {
      if (typeof path !== 'string' || !path) throw new Error(`Invalid evidence path: ${id}`)
      const full = resolve(root, path)
      const rel = relative(root, full)
      if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || resolve(rel) === rel) throw new Error(`Evidence must be inside the project: ${path}`)
      try { await access(full) } catch { unit.missingEvidence.push(path) }
    }
  }
}
const data = JSON.stringify({ ...manifest, generated: new Date().toISOString() }).replace(/</g, '\\u003c')
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>App-R migration tracker</title>
<style>
:root{color-scheme:dark;font-family:system-ui,sans-serif;background:#0d121a;color:#e6eef4}*{box-sizing:border-box}body{margin:0}main{max-width:1250px;margin:auto;padding:32px 24px 60px}h1{font-size:clamp(25px,4vw,38px);margin:4px 0 8px;letter-spacing:-.04em}.eyebrow{color:#6fd6a0;font-size:12px;text-transform:uppercase;letter-spacing:.16em;font-weight:700}.sub{color:#9eaebc;line-height:1.6;max-width:850px}.stats{display:flex;flex-wrap:wrap;gap:12px;margin:24px 0}.stat{background:#18222d;border:1px solid #2d3c49;border-radius:10px;padding:14px 18px;min-width:140px}.stat strong{display:block;font-size:25px}.stat span{color:#a8b7c3;font-size:12px}.toolbar{display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin:24px 0 12px}input,select{background:#17212b;color:#edf6f8;border:1px solid #40515e;border-radius:7px;padding:10px;font:inherit}input{flex:1;min-width:200px}.legend{display:flex;gap:14px;flex-wrap:wrap;color:#b6c5ce;font-size:12px;margin:14px 0}.legend i{display:inline-block;width:10px;height:10px;margin-right:5px;border-radius:2px}.map{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:4px;background:#0a0e13;padding:4px;border:1px solid #33424d}.group{background:#1a2730;border:1px solid #394a55;min-width:0;padding:8px}.group h2{font-size:14px;margin:1px 0 7px}.group small{color:#9caeba}.tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px}.tile{min-height:70px;text-align:left;color:#e7f0f3;border:1px solid #52636b;padding:8px;font:inherit;font-size:12px;cursor:pointer;overflow-wrap:anywhere;background-color:#29343d;background-image:radial-gradient(#68757b55 .7px,transparent .8px);background-size:4px 4px}.tile:hover,.tile:focus-visible{outline:2px solid #fff;outline-offset:-2px}.tile b{display:block;margin-bottom:5px}.tile span{font-size:10px;color:#d0dfe4}.planned{background-color:#29343d}.in-progress{background-color:#52502b}.prototype{background-color:#285769}.converted{background-color:#1e6c46}.details{margin-top:18px;background:#18222d;border:1px solid #344755;border-radius:10px;padding:20px;line-height:1.6}.details h2{margin:0 0 8px;font-size:20px}.details p{color:#bdcbd4;margin:8px 0}.details code{overflow-wrap:anywhere}.warn{color:#ffcc82!important}.foot{color:#96a8b4;font-size:12px;line-height:1.6;margin-top:24px}button{font-family:inherit}@media(max-width:480px){main{padding:24px 14px}.map{grid-template-columns:1fr 1fr}.tile{min-height:85px}}
</style></head><body><main><div class="eyebrow">My Printer App-R · development</div><h1>Rust migration tracker</h1><p class="sub" id="scope"></p><div class="stats" id="stats"></div><div class="toolbar"><input id="search" type="search" aria-label="Search units" placeholder="Search migration units"><select id="filter" aria-label="Filter by status"><option value="all">All statuses</option><option value="planned">Planned</option><option value="in-progress">In progress</option><option value="prototype">Prototype</option><option value="converted">Converted and verified</option></select></div><div class="legend" id="legend"></div><div class="map" id="map" aria-label="Migration progress map"></div><section class="details" aria-live="polite" id="details"><h2>Select a tile</h2><p>See its status, evidence and next consideration here.</p></section><p class="foot" id="foot"></p></main>
<script id="tracker-data" type="application/json">${data}</script><script>
const data=JSON.parse(document.getElementById('tracker-data').textContent), labels={'planned':'Planned','in-progress':'In progress','prototype':'Prototype','converted':'Converted and verified'}, all=data.groups.flatMap(g=>g.units.map(u=>({...u,group:g.name}))), verified=u=>u.status==='converted'&&!u.missingEvidence.length, count=all.filter(verified).length;
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
document.getElementById('scope').textContent=data.scope;
const stats=document.getElementById('stats');for(const [value,label] of [[(all.length?(count/all.length*100):0).toFixed(1)+'%','Verified units'],[count+' / '+all.length,'Units converted'],[all.filter(u=>u.status==='prototype'||u.status==='in-progress').length,'In progress / prototype'],[all.filter(u=>u.missingEvidence.length).length,'Units with missing evidence']]){const box=el('div','stat');box.append(el('strong','',value),el('span','',label));stats.append(box)}
const legend=document.getElementById('legend');for(const [key,label] of Object.entries(labels)){const item=el('span');item.append(el('i',key),document.createTextNode(label));legend.append(item)}
const details=document.getElementById('details');function show(u){details.replaceChildren(el('h2','',u.name),el('p','',u.group+' · '+labels[u.status]),el('p','',u.note));if(u.evidence.length){details.append(el('p','','Evidence (project paths):'));const list=el('ul');for(const path of u.evidence){const li=el('li');li.append(el('code','',path));if(u.missingEvidence.includes(path))li.append(document.createTextNode(' — missing'));list.append(li)}details.append(list)}else details.append(el('p','','No evidence recorded yet.'));if(u.missingEvidence.length)details.append(el('p','warn','Evidence is missing; this unit cannot count as verified.'))}
function render(){const q=document.getElementById('search').value.toLowerCase().trim(),f=document.getElementById('filter').value,map=document.getElementById('map');map.replaceChildren();for(const g of data.groups){const units=g.units.filter(u=>(f==='all'||u.status===f)&&(g.name+' '+u.name+' '+u.note).toLowerCase().includes(q));if(!units.length)continue;const group=el('section','group'),heading=el('h2','',g.name),small=el('small','',g.units.filter(verified).length+'/'+g.units.length+' verified');group.append(heading,small);const tiles=el('div','tiles');for(const u of units){const tile=el('button','tile '+u.status);tile.type='button';tile.append(el('b','',u.name),el('span','',labels[u.status]+(u.missingEvidence.length?' · evidence missing':'')));tile.addEventListener('click',()=>show({...u,group:g.name}));tiles.append(tile)}group.append(tiles);map.append(group)}if(!map.children.length)map.append(el('p','','No matching units.'))}
document.getElementById('search').addEventListener('input',render);document.getElementById('filter').addEventListener('change',render);render();document.getElementById('foot').textContent='Snapshot generated '+data.generated+' · Manifest last reviewed '+data.updated+'. Percentages count equally weighted tracked units, not code, effort, or overall app completion. Evidence paths are checked when the snapshot is generated; existence alone does not prove correctness. Update the manifest and regenerate after review.';
</script></body></html>`
const output = resolve(root, 'docs/migration-progress.html')
await writeFile(output, html, 'utf8')
console.log(`Generated ${output}: ${names.size} tracked units`)
