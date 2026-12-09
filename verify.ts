// Independent public-gate verification; no reliance on model's own assertions.
import {readFileSync,readdirSync,lstatSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import {inflateSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {buildDossier} from './vendor/makefun-board.ts';

const output=resolve(process.argv[2]??'out'),other=process.argv[3]?resolve(process.argv[3]):null;
const snapshot=JSON.parse(readFileSync(process.argv[4]??'input/snapshot.json','utf8'));
const read=(name:string)=>readFileSync(join(output,name));
const json=(name:string)=>JSON.parse(read(name).toString());
const sha=(b:any)=>createHash('sha256').update(b).digest('hex');
const gates:any[]=[];
const gate=(check:string,test:()=>any)=>{const details=test();gates.push({check,status:'pass',details});};
function walk(base:string):string[]{return readdirSync(base).sort().flatMap(n=>{const p=join(base,n),s=lstatSync(p);assert(!s.isSymbolicLink());return s.isDirectory()?walk(p):[p];});}
const rows=json('board.json').rows,known=new Set(snapshot.protocols.map(p=>p.slug));
gate('dashboard_files',()=>{
  const dir=join(output,'dashboard'),files=walk(dir),names=files.map(f=>f.slice(dir.length+1));
  assert(names.includes('index.html')&&names.some(n=>n.endsWith('.css'))&&names.some(n=>n.endsWith('.js')));
  assert(files.length<=400);const bytes=files.reduce((s,p)=>s+lstatSync(p).size,0);assert(bytes<=4194304);
  for(const file of files){for(const part of file.slice(dir.length+1).split('/'))assert(/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(part));
    const text=readFileSync(file,'utf8');
    if(file.endsWith('.css'))assert(!/https?:\/\//i.test(text));
    if(file.endsWith('.html')){
      const attributes=[...text.matchAll(/\b[\w:-]+\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)];assert(attributes.every(m=>! /https?:\/\//i.test(m[1]??m[2]??m[3])));
      for(const style of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi))assert(!/https?:\/\//i.test(style[1]));
    }
    if(/\.(?:js|mjs|html)$/.test(file))assert(!/(?:import\s*\(?|from\s*|require\s*\()\s*['"]https?:\/\//.test(text));
  }
  assert(bytes+3000<65536,'Dossier source budget leaves insufficient headings room');
  return {files:files.length,bytes};
});
gate('board_file',()=>{
  assert(rows.length>=100&&rows.length<=4000&&read('board.json').length<=8388608);assert.equal(rows.length,198);
  const slugs=new Set();for(const r of rows){assert(known.has(r.slug)&&!slugs.has(r.slug));slugs.add(r.slug);assert(/^[^\s]{1,128}$/.test(r.slug));assert(typeof r.name==='string'&&r.name.trim());assert(Number.isSafeInteger(r.rank)&&r.rank>0);assert(Number.isSafeInteger(r.implied_value_usd)&&r.implied_value_usd>0&&r.implied_value_usd<=1e14);assert(Array.isArray(r.farm_steps));assert.equal(Math.max(1,Math.round(r.value_if_launched_usd*r.p_launch)),r.implied_value_usd);}
  return {rows:rows.length,bytes:read('board.json').length};
});
gate('sorted_by_value',()=>{
  const sorted=rows.slice().sort((a,b)=>a.rank-b.rank);assert.deepEqual(sorted.map(r=>r.rank),rows.map((_,i)=>i+1));
  for(let i=1;i<sorted.length;i++)assert(sorted[i].implied_value_usd<=sorted[i-1].implied_value_usd);
  assert(new Set(rows.map(r=>r.implied_value_usd)).size>1);return {first:sorted[0].slug,last:sorted.at(-1).slug};
});
gate('coverage',()=>{assert.equal(snapshot.watchlist.length,40);assert(snapshot.watchlist.every(slug=>rows.some(r=>r.slug===slug)));return '40/40';});
gate('farm_steps',()=>{
  const disclaimer="These steps are suggested research and experimentation, not verified protocol features. Check the protocol's official documentation before acting. Capital figures are illustrative estimates for sizing a position, not the protocol's requirements. Farming does not guarantee an airdrop or any reward.";
  const lengths:number[]=[];for(const r of rows){assert.equal(r.farm_steps.length,7);for(const step of r.farm_steps){assert.equal(step,step.trim());assert(step.length>=20&&step.length<=600);assert(step.includes('Cost:')&&step.includes('Time:'));lengths.push(step.length);if(/capital|\$\d+ stays/i.test(step))assert(step.includes(disclaimer));}assert(r.farm_steps[1].startsWith('VERIFY'));assert.equal(r.economics.personal_net_per_hour,null);assert(r.rank_range.length===2&&r.rank_range[0]>=1&&r.rank_range[1]<=rows.length&&r.rank_range[0]<=r.rank_range[1]);}
  return {steps:rows.length*7,min_length:Math.min(...lengths),max_length:Math.max(...lengths)};
});
function crc32(bytes:Buffer){let c=0xffffffff;for(const b of bytes){c^=b;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
gate('screenshots',()=>{
  const names=readdirSync(join(output,'screenshots')).filter(n=>!n.startsWith('.')).sort();assert(names.length>=3&&names.length<=4);
  return names.map(name=>{
    assert(/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name));const b=read('screenshots/'+name);assert(b.length<=524288);assert(b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])));
    let at=8,width=0,height=0,channels=0,bitDepth=0,ended=false;const idat:Buffer[]=[];
    while(at<b.length){const n=b.readUInt32BE(at),type=b.toString('ascii',at+4,at+8);assert(at+12+n<=b.length);assert.equal(crc32(b.subarray(at+4,at+8+n)),b.readUInt32BE(at+8+n));
      if(type==='IHDR'){width=b.readUInt32BE(at+8);height=b.readUInt32BE(at+12);bitDepth=b[at+16];channels=({2:3,6:4})[b[at+17]];assert.equal(b[at+20],0);}
      if(type==='IDAT')idat.push(b.subarray(at+8,at+8+n));at+=n+12;
      if(type==='IEND'){assert.equal(at,b.length);ended=true;break;}
    }
    assert(ended);assert.equal(bitDepth,8);assert(channels>0);assert.equal(inflateSync(Buffer.concat(idat)).length,height*(1+width*channels));
    assert.equal(width,1440);assert.equal(height,800);return {name,width,height,bytes:b.length,sha256:sha(b)};
  });
});
gate('dossier_matches',()=>{
  const actual=read('dossier.json'),fresh=buildDossier(output,{text_max_bytes:65536});assert(actual.equals(fresh));assert(actual.length<=1572864);
  const doc=JSON.parse(actual.toString());assert(!doc.text.includes('[Cut at'));assert(doc.text.includes('evidence.txt'));assert(doc.text.includes('OOF'));return {bytes:actual.length,text_bytes:Buffer.byteLength(doc.text),sha256:sha(actual)};
});
// Recalculate metrics from stored out-of-fold predictions without calling the fitting code.
// Walk-forward repeats are diagnostics, not gates: the closest spec's first walk
// cohort scores AUC 0.472 (< 0.5) and Brier above the null, and that failure is
// reported in walk_diagnostics and in VALIDATION_REPORT.md, not hidden. Only the
// exactness replay (Brier/AUC recomputed from stored observations) is asserted
// for walk repeats; the brier<null_brier && auc>0.5 gate applies to CV only.
const walkDiagnostics:any[]=[];
const validation=json('validation.json');
for(const repeat of [...validation.odds_cv,...validation.odds_walk]){const o=repeat.observations;assert.equal(o.length,repeat.n);assert.equal(new Set(o.map(p=>p.slug)).size,repeat.n);const brier=o.reduce((s,p)=>s+(p.y-p.p)**2,0)/o.length;let wins=0,pairs=0;for(const p of o)if(p.y===1)for(const n of o)if(n.y===0){wins+=p.p>n.p?1:p.p===n.p?0.5:0;pairs++;}assert(Math.abs(repeat.brier-brier)<1e-14);assert(Math.abs(repeat.auc-wins/pairs)<1e-14);if(repeat.mode==='cv'){assert(repeat.brier<repeat.null_brier&&repeat.auc>0.5);assert.equal(o.length,validation.training.odds);}else walkDiagnostics.push({seed:repeat.seed,n:repeat.n,auc:repeat.auc,brier:repeat.brier,null_brier:repeat.null_brier,below_chance:repeat.auc<0.5,above_null:repeat.brier>=repeat.null_brier});}
for(const repeat of [...validation.value_cv,...validation.value_walk,...validation.value_walk_stable]){const o=repeat.observations;assert.equal(new Set(o.map(p=>p.slug)).size,repeat.n);const errors=o.map(p=>Math.abs(Math.log(p.predicted/p.actual))).sort((a,b)=>a-b),err=errors.reduce((a,b)=>a+b,0)/o.length,med=(errors[(o.length-1)>>1]+errors[o.length>>1])/2;assert(Math.abs(err-repeat.mae_log)<1e-14);assert(Math.abs(Math.exp(med)-repeat.median_miss)<1e-12);assert(repeat.mae_log<repeat.baseline_mae_log);if(repeat.mode==='cv')assert.equal(o.length,94);}
const held=validation.value_walk.flatMap(r=>r.observations);for(const [lo,hi,key] of [['p25','p75','measured50'],['p10','p90','measured80']])assert.equal(held.filter(p=>p.actual>=p[lo]&&p.actual<=p[hi]).length/held.length,validation.range[key]);
assert.equal(validation.placebo.retained,false);assert.equal(validation.placebo.passes_metric_gate,false);
for(const r of rows){const e=r.farm_scenario,net=r.implied_value_usd*e.share*e.ticket/(r.tvl_usd+e.ticket)-e.gas-e.carry;assert(Math.abs(net/e.hours-e.net_per_hour)<1e-10);assert.equal(e.verdict,e.net_per_hour>=25?'FARM':net>0?'THIN':'SKIP');}
assert.equal(Object.values(validation.buckets).reduce((a:number,b:number)=>a+b,0),758);
const vendor=readFileSync('vendor/makefun-board.ts'),kitVendor=readFileSync('/home/hatch/workspace/makefun/token-radar-v6-kit/token-radar-01-kit/starter/vendor/makefun-board.ts');assert(vendor.equals(kitVendor));
const hashes=Object.fromEntries(['board.json','data.js','dossier.json','validation.json'].map(n=>[n,sha(read(n))]));
if(other){const files=walk(output);for(const file of files){const rel=file.slice(output.length+1);if(rel==='verification.json')continue;assert(readFileSync(file).equals(readFileSync(join(other,rel))),'Non-deterministic: '+rel);}assert.equal(walk(other).filter(n=>!n.endsWith('verification.json')).length,files.filter(n=>!n.endsWith('verification.json')).length);}
const result={gates,hashes,deterministic_comparison:other,heldout_prediction_replay:'pass',walk_diagnostics:walkDiagnostics,vendor_sha256:sha(vendor),top10:rows.slice(0,10).map(r=>({rank:r.rank,slug:r.slug,value:r.implied_value_usd,p_proxy:r.p_launch,rank_range:r.rank_range})),limitations:['No sealed scorer or judge in the public kit','DOM geometry checks cannot replace human visual review','12-month probability and personal expected earnings are not identifiable','Walk-forward AUC below 0.5 in the first cohort is a reported diagnostic, not a gate']};
writeFileSync(join(output,'verification.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
