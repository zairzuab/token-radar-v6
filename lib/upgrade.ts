// Upgrade validation: current-status hazard, clean value comps and listing-cohort tests.
import '../dashboard/engine.js';
import {folds,mean,median,metrics,quantile} from './stats.ts';
const E=(globalThis as any).RadarEngine;
export const UPGRADE={seeds:[50117,90529],horizon_days:365,value_excluded:['Bridge','Canonical Bridge','Liquid Staking','Liquid Restaking','Restaked BTC','CEX'],odds_order:['age','tvl','growth','share','chains','family','offlist'],value_order:['tvl','category','chains','curve2','robust','growth','age']};
export function prepare(snapshot:any){const watch=new Set(snapshot.watchlist);return snapshot.protocols.map(p=>({...p,watchlist:watch.has(p.slug),age_days:p.listed_at===null?null:Math.max(0,(Date.parse(snapshot.as_of+'T00:00:00Z')-Date.parse(p.listed_at+'T00:00:00Z'))/86400000)}));}
const strip=({observations,...r}:any)=>r;
function walk(rows:any[]){
 const dated=rows.filter(p=>p.listed_at!==null).sort((a,b)=>a.listed_at.localeCompare(b.listed_at)||a.slug.localeCompare(b.slug));
 return [.6,.8].map((fraction,i)=>{const cutoff=dated[Math.floor(dated.length*fraction)].listed_at,end=i===0?dated[Math.floor(dated.length*.8)].listed_at:'9999';return {train:dated.filter(p=>p.listed_at<cutoff),test:dated.filter(p=>p.listed_at>=cutoff&&p.listed_at<end),cutoff,end};});
}
function splits(rows:any[],kind:string,mode:string,seed:number,index:number){return mode==='cv'?folds(rows,seed,p=>kind==='odds'?E.label(p):1):[walk(rows)[index]];}
function baseline(train:any[],p:any){const peers=train.filter(r=>r.category===p.category),global=median(train.map(r=>r.mcap_usd/r.tvl_usd)),cat=peers.length?median(peers.map(r=>r.mcap_usd/r.tvl_usd)):global;return p.tvl_usd*Math.max(.05,Math.min(1,(peers.length*cat+5*global)/(peers.length+5)));}
function intervalResiduals(train:any[],terms:string[]){
 const dated=train.slice().sort((a,b)=>(a.listed_at??'9999').localeCompare(b.listed_at??'9999')||a.slug.localeCompare(b.slug)),n=Math.max(10,Math.floor(dated.length*.8)),f=E.fit(dated.slice(0,n),terms,'value');
 return dated.slice(n).map(p=>Math.log(p.mcap_usd/E.predict(p,f))).sort((a,b)=>a-b);
}
export function evaluate(rows:any[],terms:string[],kind:string,mode='cv',bands=false){
 return UPGRADE.seeds.map((seed,index)=>{
  const observations:any[]=[],cutoffs:any[]=[];
  for(const [fold,split] of splits(rows,kind,mode,seed,index).entries()){
   const f=E.fit(split.train,terms,kind),base=mean(split.train.map(E.label)),residual=kind==='value'&&bands?intervalResiduals(split.train,terms):null;
   if(split.cutoff)cutoffs.push({cutoff:split.cutoff,end:split.end,train:split.train.length,test:split.test.length});
   for(const p of split.test){
    if(kind==='odds')observations.push({slug:p.slug,fold,y:E.label(p),p:E.predict(p,f,true),horizon_scenario:E.predict(p,f),null_p:base});
    else {const predicted=E.predict(p,f),baseValue=baseline(split.train,p),bounds=residual?{p10:predicted*Math.exp(quantile(residual,.1)),p25:predicted*Math.exp(quantile(residual,.25)),p75:predicted*Math.exp(quantile(residual,.75)),p90:predicted*Math.exp(quantile(residual,.9))}:{};observations.push({slug:p.slug,fold,actual:p.mcap_usd,predicted,baseline:baseValue,...bounds});}
   }
  }
  if(kind==='odds')return {seed,mode,n:observations.length,...metrics(observations.map(o=>o.y),observations.map(o=>o.p),observations.map(o=>o.null_p)),cutoffs,observations};
  const errors=observations.map(o=>Math.abs(Math.log(o.predicted/o.actual))),nullErrors=observations.map(o=>Math.abs(Math.log(o.baseline/o.actual)));
  return {seed,mode,n:observations.length,mae_log:mean(errors),median_absolute_log_error:median(errors),median_miss:Math.exp(median(errors)),baseline_mae_log:mean(nullErrors),baseline_median_miss:Math.exp(median(nullErrors)),cutoffs,observations};
 });
}
export function upgradeValidation(snapshot:any){
 const rows=prepare(snapshot),comps=rows.filter(p=>p.mcap_usd>0&&!UPGRADE.value_excluded.includes(p.category)),oddsRows=rows;
 let oddsTerms:string[]=[],oddsResult=evaluate(oddsRows,[],'odds');const oddsTests:any[]=[];
 for(const term of UPGRADE.odds_order){
  const results=evaluate(oddsRows,[...oddsTerms,term],'odds'),passes=results.every((r,i)=>r.brier<oddsResult[i].brier&&r.auc>oddsResult[i].auc&&r.brier<r.null_brier&&r.auc>.5);
  // Watchlist was defined using the no-token label. It is not a permissible predictor.
  const retained=passes&&term!=='offlist';oddsTests.push({term,retained,passes_metric_gate:passes,reason:term==='offlist'?'Rejected: watchlist membership is label-derived and leaks eligibility':passes?'Both repeats improve Brier AND AUC':'Does not improve both Brier and AUC in both repeats',results:results.map(strip)});
  if(retained){oddsTerms.push(term);oddsResult=results;}
 }
 const placeboResults=evaluate(oddsRows,[...oddsTerms,'placebo'],'odds');
 const placeboPass=placeboResults.every((r,i)=>r.brier<oddsResult[i].brier&&r.auc>oddsResult[i].auc);
 let valueTerms:string[]=[],valueResult=evaluate(comps,[],'value');const valueTests:any[]=[];
 for(const term of UPGRADE.value_order){const results=evaluate(comps,[...valueTerms,term],'value'),retained=results.every((r,i)=>r.median_miss<valueResult[i].median_miss&&r.median_miss<r.baseline_median_miss);valueTests.push({term,retained,results:results.map(strip)});if(retained){valueTerms.push(term);valueResult=results;}}
 const valueCV=evaluate(comps,valueTerms,'value','cv',true),valueWalk=evaluate(comps,valueTerms,'value','walk',true),oddsWalk=evaluate(oddsRows,oddsTerms,'odds','walk');
 const heldout=valueWalk.flatMap(r=>r.observations),coverage=(lo:string,hi:string)=>heldout.filter(o=>o.actual>=o[lo]&&o.actual<=o[hi]).length/heldout.length;
 const residual=intervalResiduals(comps,valueTerms),range={n:heldout.length,measured50:coverage('p25','p75'),measured80:coverage('p10','p90'),nominal50:.5,nominal80:.8,residual_quantiles:[.1,.25,.75,.9].map(q=>quantile(residual,q)),method:'Training-only chronological 80/20 residual calibration; final fit uses all training rows. Held-out listing cohorts, not temporal market-cap histories.'};
 const oddsFit=E.fit(oddsRows,oddsTerms,'odds'),valueFit=E.fit(comps,valueTerms,'value');
 const wrap=(f:any)=>({d:{...f,names:f.names,vector:(p:any)=>E.vector({...p,age_days:p.age_days??prepare({protocols:[p],watchlist:snapshot.watchlist,as_of:snapshot.as_of})[0].age_days},f)},b:f.coefficients,scale:f.scale,predict:(p:any)=>E.predict({...p,age_days:p.age_days??prepare({protocols:[p],watchlist:snapshot.watchlist,as_of:snapshot.as_of})[0].age_days},f)});
 return {rows,comps,oddsRows,odds:wrap(oddsFit),value:wrap(valueFit),report:{settings:{...UPGRADE,bootstrap:120,bootstrap_seed:550019},training:{value:comps.length,odds:oddsRows.length,positive:oddsRows.filter(p=>E.label(p)).length,negative:oddsRows.filter(p=>!E.label(p)).length},odds_terms:oddsTerms,value_terms:valueTerms,curve_retained:true,odds_tests:oddsTests,value_tests:valueTests,odds_cv:oddsResult,value_cv:valueCV,odds_walk:oddsWalk,value_walk:valueWalk,odds_fit:oddsFit,value_fit:valueFit,placebo:{term:'slug length',retained:false,passes_metric_gate:placeboPass,reason:placeboPass?'Negative control unexpectedly passes; model-selection fragility warning. Not admitted as an economic predictor.':'Rejected by repeated held-out gate',results:placeboResults.map(strip)},range,warning:'No token-record dates exist. Current-status complementary-log-log model treats recorded events as interval-censored between listing and snapshot, not at listing. 365-day conditional probability assumes current hazard stays constant. Brier/AUC validate status at snapshot, NOT future 12-month issuance. Listing-cohort walk-forward uses snapshot-time features/caps/status and is not a historical backtest. Watchlist/off-list excluded as label leakage. Selection reuses CV folds.'}};
}
