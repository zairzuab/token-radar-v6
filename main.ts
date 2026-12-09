// radar-6 artifact writer. Runtime writes are restricted to the chosen output tree.
import {readFileSync,writeFileSync,mkdirSync,existsSync,readdirSync,lstatSync,chmodSync,statSync} from 'node:fs';
import {resolve,join,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build,validateModels} from './lib/model.ts';
import {buildDossier} from './vendor/makefun-board.ts';

const root=fileURLToPath(new URL('.',import.meta.url));
function option(key:string,defaultValue:string){
  const args=process.argv.slice(2),i=args.indexOf('--'+key),inline=args.find(a=>a.startsWith('--'+key+'='));
  if(i>=0){if(!args[i+1]||args[i+1].startsWith('--'))throw new Error('Missing '+key);return args[i+1];}
  return inline?inline.slice(key.length+3):defaultValue;
}
const input=resolve(option('input','/input/snapshot.json'));
const snapshot=JSON.parse(readFileSync(statSync(input).isDirectory()?join(input,'snapshot.json'):input,'utf8'));
const out=resolve(process.env.MAKEFUN_OUTPUT_DIR??'/output');
// Never change, remove, rename or chmod the root output mount.
if(out===resolve(root)||out.startsWith(resolve(root,'dashboard')+sep)||out===resolve(root,'dashboard')||out===resolve(root,'screenshots'))throw new Error('Output overlaps source');
if(!existsSync(out))mkdirSync(out,{recursive:true});
const put=(path:string,bytes:any)=>{const target=join(out,path);writeFileSync(target,bytes);chmodSync(target,0o644);};
if(process.argv.includes('--validate-only')){
  const result=validateModels(snapshot).report;
  put('validation-fresh.json',JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify({odds:result.odds_cv.map(({observations,...r})=>r),value:result.value_cv.map(({observations,...r})=>r)}));
  process.exit(0);
}
const {board,report,data}=build(snapshot);
function copyTree(from:string,to:string){
  const destination=join(out,to);if(!existsSync(destination))mkdirSync(destination,{recursive:true});chmodSync(destination,0o755);
  for(const name of readdirSync(from).sort()){
    if(name.startsWith('.'))continue;
    const source=join(from,name),s=lstatSync(source);
    if(s.isDirectory())copyTree(source,join(to,name));
    else if(s.isFile())put(join(to,name),readFileSync(source));
    else throw new Error('Non-regular asset '+relative(root,source));
  }
}
put('board.json',JSON.stringify({model_version:'radar-6-closest-spec',model_upgrade_accepted:false,rows:board})+'\n');
put('data.js','window.RADAR='+JSON.stringify(data).replace(/</g,'\\u003c')+';\n');
put('validation.json',JSON.stringify(report,null,2)+'\n');
copyTree(join(root,'dashboard'),'dashboard');
// Compact computed evidence; full precision fits/predictions stay in data.js.
const rounded=(x:number)=>Number(x.toFixed(6));
const score=(r:any)=>[r.n,...[r.brier??r.median_miss,r.auc??r.mae_log].map(rounded)];
// Compact ledger: per-test metrics as short "auc/brier" and "median miss" strings
// (full precision stays in validation.json/data.js). Keeps the dashboard source
// inside the dossier's 65536-byte text budget.
const f4=(x:number)=>Number(x.toFixed(4)),f3=(x:number)=>Number(x.toFixed(3)),bit=(b:boolean)=>b?1:0;
const oddsRow=(t:any,i:number)=>[i,bit(t.passes_metric_gate),bit(t.improves_both_repeats),bit(t.passes_rank_gate),bit(t.retained),t.results.map((r:any)=>f4(r.auc)+'/'+f4(r.brier)).join(',')];
const valueRow=(t:any)=>[t.term,bit(t.retained),t.results.map((r:any)=>f3(r.median_miss)).join(','),t.walk.map((r:any)=>f3(r.median_miss)).join(',')];
const hybridRow=(h:any)=>[h.short,h.auc.map(f4).join('/'),h.brier.map(f4).join('/'),h.audit_in20,h.audit_max,h.top10_watchlist,...h.farm,h.total_musd,bit(h.retained)];
put('dashboard/evidence.txt',JSON.stringify({note:'V6 closest-spec board: logistic tvl+age+growth on recorded-plus-ranked-dated (n=518). 90-spec search (68 odds, 22 value) + 6 hybrids: 0 retained. CV AUC 0.754/0.762, Brier 0.197/0.194 -- FAILS the metric gate (AUC >=0.80, Brier <=0.18). Walk AUC 0.472/0.551. Audit 5/6 in top 20 (Plume 44); top-10 watchlist 7/10; FARM 11. H6 ensemble beats V5 on CV metrics (AUC 0.859, Brier 0.150) but only 2/6 audit in top 20. Odds rows: [index, metric_gate, improves_both, rank_gate, retained, "auc/brier,auc/brier"]. Value rows: [term, retained, "cv_miss,cv_miss", "walk_miss,walk_miss,walk_miss"]. Hybrid rows: [label, "auc/auc", "brier/brier", audit_in20, audit_max, top10_watchlist, FARM, THIN, SKIP, total_$M, retained]. OOF evidence, full-precision trials and audit ranks are in ../data.js and ../validation.json. Score arrays: [n,Brier,AUC] or [n,median miss,mean log error].',training:report.training,terms:{odds:report.odds_terms,value:report.value_terms},cv:report.odds_cv.map(score),walk:report.odds_walk.map(score),value_cv:report.value_cv.map(score),value_walk:report.value_walk_stable.map(score),coverage:{cv:report.range.cv_independent,walk:report.range.walk_independent},controls:[report.placebo,report.v6.chainshare].map(t=>[t.term,t.retained,t.passes_metric_gate,t.results.map(score)]),value_tests:report.value_tests.map(valueRow),odds_tests:report.odds_tests.map(oddsRow),hybrids:report.hybrids.map(hybridRow),warning:report.warning})+'\n');
if(existsSync(join(root,'screenshots')))copyTree(join(root,'screenshots'),'screenshots');
if(process.argv.includes('--preview')){
  console.log('Preview only: no dossier until genuine Chrome screenshots exist.');
}else{
  const shots=readdirSync(join(out,'screenshots')).filter(n=>!n.startsWith('.'));
  if(shots.length<3||shots.length>4)throw new Error('Need 3–4 real screenshots');
  put('dossier.json',buildDossier(out,{text_max_bytes:65536,screenshots:{max:4,max_bytes:524288},dashboard:{max_files:400,max_bytes:4194304}}));
}
console.log(JSON.stringify({rows:board.length,watchlist:board.filter(r=>r.watchlist).length,accounting:report.buckets,leader_check:report.leader_check,top10:report.sensitivity.primary_top10}));
