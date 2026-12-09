// V6 closest-spec validation. No model search: the 90-spec search is closed
// (68 odds trials + 22 value trials + 6 hybrids, 0 retained). This module refits
// the closest spec -- logistic tvl+age+growth on recorded-plus-ranked-dated
// (n=518) -- and the V5 value model from the snapshot, using the same evaluate()
// the search used, so every number is recomputed from data, not copied.
// The closed search record is loaded as data (lib/search-record.json).
import '../dashboard/engine.js';
import {prepare,UPGRADE} from './upgrade.ts';
import {folds,mean,median,metrics,quantile} from './stats.ts';
import {calibrate} from './fix.ts';
import {round2Validation} from './round2.ts';
import {readFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const E=(globalThis as any).RadarEngine,SEEDS=[50117,90529],slim=({observations,...r}:any)=>r;
const eligible=(p:any)=>!E.label(p)&&!UPGRADE.value_excluded.includes(p.category)&&!/\b(?:wrapped|staked|staking)\b/i.test(p.name)&&!/\s(?:[Vv]\d+(?:\.\d+)?|\d+\.\d+)$/.test(p.name)&&!/^(?:Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)/i.test(p.name);
function chronological(rows:any[],fractions:number[]){const d=rows.filter(p=>p.listed_at!==null).slice().sort((a,b)=>a.listed_at.localeCompare(b.listed_at)||a.slug.localeCompare(b.slug));return fractions.map((x,i)=>{const cutoff=d[Math.floor(x*d.length)].listed_at,end=i+1<fractions.length?d[Math.floor(fractions[i+1]*d.length)].listed_at:'9999';return {train:d.filter(p=>p.listed_at<cutoff),test:d.filter(p=>p.listed_at>=cutoff&&p.listed_at<end),cutoff,end};});}
// Same evaluate() as lib/v6.ts (the search reference): 5-fold CV on all rows
// filtered by population ids (seeds 50117/90529); chronological walk [.6,.8]
// for odds, [.4,.6,.8] for value. Every fold refits its own preprocessing.
function evaluate(rows:any[],comps:any[],restricted:any[],pop:any[],terms:string[],kind:string,mode='cv',bands=false):any[]{
  const value=kind==='value',ids=new Set(pop.map(p=>p.slug)),source=mode==='cv'?SEEDS.map(s=>folds(value?comps:rows,s,value?()=>1:E.label)):chronological(value?comps:rows,value?[.4,.6,.8]:[.6,.8]).map(s=>[s]);
  return source.map((splits:any[],i:number)=>{const observations:any[]=[],cutoffs:any[]=[],solvers:any[]=[];
   for(const [fold,s] of splits.entries()){
    const train=s.train.filter(p=>ids.has(p.slug)),test=s.test.filter(p=>ids.has(p.slug)),testIds=new Set(test.map(p=>p.slug)),peers=restricted.filter(p=>!testIds.has(p.slug)&&(mode==='cv'||p.listed_at!==null&&p.listed_at<s.cutoff)),f=E.fit(train,terms,kind,peers),rate=mean(train.map(E.label));
    if(f.solver)solvers.push(f.solver);if(s.cutoff)cutoffs.push({cutoff:s.cutoff,end:s.end,train:train.length,test:test.length});
    const errors=bands?SEEDS.flatMap(seed=>{const obs:any[]=[];for(const split of folds(train,seed,()=>1)){const held=new Set(split.test.map(p=>p.slug)),fit=E.fit(split.train,terms,'value',peers.filter(p=>!held.has(p.slug)));for(const p of split.test)obs.push(Math.log(p.mcap_usd/E.predict(p,fit)));}return obs;}):[],q=[.1,.25,.75,.9].map(x=>quantile(errors,x));
    for(const p of test)if(!value)observations.push({slug:p.slug,fold,y:E.label(p),p:E.predict(p,f,true),horizon_scenario:E.predict(p,f),null_p:rate});else{
     const group=train.filter(r=>r.category===p.category),g=median(train.map(r=>r.mcap_usd/r.tvl_usd)),c=group.length?median(group.map(r=>r.mcap_usd/r.tvl_usd)):g,predicted=E.predict(p,f);
     observations.push({slug:p.slug,fold,actual:p.mcap_usd,predicted,baseline:p.tvl_usd*Math.max(.05,Math.min(1,(group.length*c+5*g)/(group.length+5))),...(bands?Object.fromEntries(q.map((v,j)=>[['p10','p25','p75','p90'][j],predicted*Math.exp(v)])): {})});
    }
   }
   const common={seed:SEEDS[i]??0,mode,n:observations.length,cutoffs,observations,...(solvers.length?{solvers}:{})};if(!value)return {...common,...metrics(observations.map(p=>p.y),observations.map(p=>p.p),observations.map(p=>p.null_p))};
   const errors=observations.map(p=>Math.abs(Math.log(p.predicted/p.actual))),nullErrors=observations.map(p=>Math.abs(Math.log(p.baseline/p.actual)));return {...common,mae_log:mean(errors),median_absolute_log_error:median(errors),median_miss:Math.exp(median(errors)),baseline_mae_log:mean(nullErrors),baseline_median_miss:Math.exp(median(nullErrors))};
  });
}
export function v6BuildValidation(snapshot:any){
 const rows:any[]=prepare(snapshot),comps=rows.filter(p=>p.mcap_usd>0&&!UPGRADE.value_excluded.includes(p.category)),chosen=rows.filter(p=>p.watchlist||eligible(p)),ranked=new Set(chosen.map(p=>p.slug)),restricted=rows.filter(p=>E.label(p)||ranked.has(p.slug));
 const popRows=restricted.filter(p=>p.listed_at!==null);
 const oddsTerms=['tvl','age','growth'],valueTerms=['tvl','chains','curve2'];
 const oddsCV=evaluate(rows,comps,restricted,popRows,oddsTerms,'logistic');
 const oddsWalk=evaluate(rows,comps,restricted,popRows,oddsTerms,'logistic','walk');
 const valueCV=evaluate(rows,comps,restricted,comps,valueTerms,'value');
 const valueWalk=evaluate(rows,comps,restricted,comps,valueTerms,'value','walk',true);
 const oddsFit=E.fit(popRows,oddsTerms,'logistic'),valueFit=E.fit(comps,valueTerms,'value');
 const range=calibrate(comps,valueTerms,valueWalk);
 const cover=(obs:any[])=>({n:obs.length,measured50:obs.filter(p=>p.actual>=p.p25&&p.actual<=p.p75).length/obs.length,measured80:obs.filter(p=>p.actual>=p.p10&&p.actual<=p.p90).length/obs.length});
 Object.assign(range,{walk_independent:cover(valueWalk.flatMap(r=>r.observations)),walk_stable:cover(valueWalk.flatMap(r=>r.observations)),...cover(valueWalk.flatMap(r=>r.observations))});
 const control=(term:string)=>{const cv=evaluate(rows,comps,restricted,popRows,[...oddsTerms,term],'logistic');return {term,retained:false,passes_metric_gate:cv.every((r,i)=>r.brier<oddsCV[i].brier&&r.auc>oddsCV[i].auc),results:cv.map(slim),reason:'Negative control; never admitted. Both-repeat improvement determines diagnostic pass.'};};
 const placebo=control('placebo'),chainshare=control('chainshare');
 const searchRecord=JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)),'search-record.json'),'utf8'));
 const hybridsRecord=JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)),'hybrids-record.json'),'utf8'));
 const warning='No issuance dates exist. q predicts snapshot token-record status; p365=1-(1-q)^(365/max(1,tracking age)) is an unvalidated constant-hazard scenario. Tracking starts are not token dates. CV and fixed cohort metrics are selection-conditioned; snapshot-time features prevent historical backtesting. No name overrides, watchlist bonuses, external data or probability caps. Failed targets are not forced.';
 const report={settings:{...UPGRADE,version:'radar-6',bootstrap:120,bootstrap_seed:550019},training:{value:comps.length,odds:popRows.length,positive:popRows.filter(E.label).length,negative:popRows.filter(p=>!E.label(p)).length},curve_retained:true,odds_terms:oddsTerms,value_terms:valueTerms,odds_fit:oddsFit,value_fit:valueFit,odds_cv:oddsCV,odds_walk:oddsWalk,value_cv:valueCV,value_walk:valueWalk,value_walk_stable:valueWalk,odds_tests:searchRecord.odds_tests,value_tests:searchRecord.value_tests,placebo,hybrids:hybridsRecord.hybrids,range,warning,v6:{odds_tests:searchRecord.odds_tests,value_tests:searchRecord.value_tests,value_baseline:searchRecord.value_baseline,chainshare,selection_warning:warning},fix:{population:'recorded-plus-ranked-dated',population_slugs:popRows.map(p=>p.slug),link:'logistic',population_tests:[],link_tests:[],odds_retests:[],category_tests:[],selection_warning:warning},round2:{value_tests:[],weighting:{retained:false,cv:[],walk:[]},selection_warning:warning}};
 const wrap=(f:any)=>({d:{...f,vector:(p:any)=>E.vector(p,f)},b:f.coefficients,scale:f.scale,predict:(p:any)=>E.predict(p,f)});
 const base={rows,comps,oddsRows:popRows,odds:wrap(oddsFit),value:wrap(valueFit),report};
 // Round-2 diagnostics (value losses + recency weighting) against the closest-spec
 // report. The closest-spec board is fixed by the closed search: no round-2 change
 // is adopted, even if a trial passes its gate; the trial outcome is recorded.
 const r2=round2Validation(base);
 r2.report.odds_terms=oddsTerms;r2.report.value_terms=valueTerms;r2.report.odds_fit=oddsFit;r2.report.value_fit=valueFit;r2.report.odds_cv=oddsCV;r2.report.odds_walk=oddsWalk;r2.report.value_cv=valueCV;r2.report.value_walk=valueWalk;r2.report.value_walk_stable=valueWalk;r2.report.range=range;r2.report.curve_retained=true;
 r2.report.round2.adopted=false;r2.report.round2.adoption_note='Round-two trials are diagnostics only for V6: the closest-spec board is fixed by the closed 90-spec search. No round-two change is adopted, even if a trial passes its gate.';
 r2.odds=wrap(oddsFit);r2.value=wrap(valueFit);
 return r2;
}
