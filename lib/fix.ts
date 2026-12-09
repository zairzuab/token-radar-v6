// Fixed, predeclared experiments. No walk result participates in model selection.
import '../dashboard/engine.js';
import {folds,mean,median,metrics,quantile} from './stats.ts';
const E=(globalThis as any).RadarEngine,SEEDS=[50117,90529];
const slim=({observations,...x}:any)=>x;
const quantiles=(a:number[])=>[.1,.25,.75,.9].map(q=>quantile(a,q));
export function oof(rows:any[],terms:string[],seed:number){const observations:any[]=[];for(const split of folds(rows,seed,()=>1)){const f=E.fit(split.train,terms,'value');for(const p of split.test)observations.push({slug:p.slug,actual:p.mcap_usd,predicted:E.predict(p,f)});}return observations;}
const residuals=(o:any[])=>o.map(p=>Math.log(p.actual/p.predicted));
export function bandCoverage(obs:any[],q:number[]){const hits=(a:number,b:number)=>obs.filter(p=>{const e=Math.log(p.actual/p.predicted);return e>=a&&e<=b;}).length;return {n:obs.length,hits50:hits(q[1],q[2]),hits80:hits(q[0],q[3]),measured50:hits(q[1],q[2])/obs.length,measured80:hits(q[0],q[3])/obs.length};}
function addBands(obs:any[],q:number[]){return obs.map(p=>({...p,...Object.fromEntries(['p10','p25','p75','p90'].map((k,i)=>[k,p.predicted*Math.exp(q[i])]))}));}
export function calibrate(comps:any[],terms:string[],walk:any[]){
 const cv=SEEDS.map(seed=>oof(comps,terms,seed)),q=quantiles(residuals(cv.flat())),apparent=cv.map(o=>bandCoverage(o,q));
 // Nested OOF calibration: every outer test row is absent from ALL calibration fits/residuals.
 const independent=SEEDS.map(seed=>{const obs:any[]=[];for(const split of folds(comps,seed,()=>1)){const inner=SEEDS.flatMap(s=>oof(split.train,terms,s)),iq=quantiles(residuals(inner)),f=E.fit(split.train,terms,'value');obs.push(...addBands(split.test.map(p=>({slug:p.slug,actual:p.mcap_usd,predicted:E.predict(p,f)})),iq));}return obs;});
 const measured=(obs:any[])=>({n:obs.length,measured50:obs.filter(p=>p.actual>=p.p25&&p.actual<=p.p75).length/obs.length,measured80:obs.filter(p=>p.actual>=p.p10&&p.actual<=p.p90).length/obs.length});
 const walkObs=walk.flatMap(r=>r.observations);
 return {residual_quantiles:q,cv_calibration:apparent,cv_independent:independent.map(measured),walk_diagnostic:bandCoverage(walkObs,q),method:'Final bands use two-repeat OOF residual quantiles, 94 unique caps. CV calibration coverage reuses residuals and is descriptive, not independent. Nested CV and training-only OOF walk bands evaluate held-out coverage separately.',nominal50:.5,nominal80:.8};
}
export function rangeExperiment(base:any){return calibrate(base.comps,base.report.value_terms,base.report.value_walk);}
function summarize(obs:any[],kind:string,seed:number,mode:string,cutoffs:any[]=[]){
 if(kind!=='value')return {seed,mode,n:obs.length,...metrics(obs.map(p=>p.y),obs.map(p=>p.p),obs.map(p=>p.null_p)),cutoffs,observations:obs};
 const errors=obs.map(p=>Math.abs(Math.log(p.predicted/p.actual))),base=obs.map(p=>Math.abs(Math.log(p.baseline/p.actual)));
 return {seed,mode,n:obs.length,mae_log:mean(errors),median_absolute_log_error:median(errors),median_miss:Math.exp(median(errors)),baseline_mae_log:mean(base),baseline_median_miss:Math.exp(median(base)),cutoffs,observations:obs};
}
function chronological(rows:any[],fractions:number[]){const dated=rows.filter(p=>p.listed_at!==null).slice().sort((a,b)=>a.listed_at.localeCompare(b.listed_at)||a.slug.localeCompare(b.slug));return fractions.map((f,i)=>{const cutoff=dated[Math.floor(f*dated.length)].listed_at,end=i+1<fractions.length?dated[Math.floor(fractions[i+1]*dated.length)].listed_at:'9999';return {train:dated.filter(p=>p.listed_at<cutoff),test:dated.filter(p=>p.listed_at>=cutoff&&p.listed_at<end),cutoff,end};});}
export function fixValidation(snapshot:any,base:any){
 const {rows,comps}=base,ranked=new Set(rows.filter(p=>p.watchlist||candidate(p,snapshot.floor_usd)).map(p=>p.slug));
 if(ranked.size!==198)throw Error('Fix population does not match candidate policy');
 const cvSplits=SEEDS.map(seed=>folds(rows,seed,E.label)),oddsWalk=chronological(rows,[.6,.8]),valueWalk=chronological(comps,[.4,.6,.8]);
 const populations=[{name:'all-758',rows},{name:'recorded-plus-ranked',rows:rows.filter(p=>E.label(p)||ranked.has(p.slug))},{name:'recorded-plus-ranked-dated',rows:rows.filter(p=>(E.label(p)||ranked.has(p.slug))&&p.listed_at!==null)},{name:'all-dated',rows:rows.filter(p=>p.listed_at!==null)}];
 function evaluate(pop:any[],terms:string[],kind:string,mode='cv',stable=false,bands=false){
  const ids=new Set(pop.map(p=>p.slug)),source=mode==='cv'?(kind==='value'?SEEDS.map(s=>folds(comps,s,()=>1)):cvSplits):(kind==='value'?(stable?valueWalk:chronological(comps,[.6,.8])):oddsWalk).map(s=>[s]);
  return source.map((splits:any[],i:number)=>{const obs:any[]=[],cuts:any[]=[];for(const [fold,s] of splits.entries()){
   const train=s.train.filter(p=>ids.has(p.slug)),test=s.test.filter(p=>ids.has(p.slug)),f=E.fit(train,terms,kind),rate=mean(train.map(E.label)),q=bands?quantiles(residuals(SEEDS.flatMap(seed=>oof(train,terms,seed)))):[];
   if(s.cutoff)cuts.push({cutoff:s.cutoff,end:s.end,train:train.length,test:test.length});
   for(const p of test)if(kind!=='value')obs.push({slug:p.slug,fold,y:E.label(p),p:E.predict(p,f,true),horizon_scenario:E.predict(p,f),null_p:rate});else{
    const peers=train.filter(r=>r.category===p.category),g=median(train.map(r=>r.mcap_usd/r.tvl_usd)),c=peers.length?median(peers.map(r=>r.mcap_usd/r.tvl_usd)):g,predicted=E.predict(p,f),item={slug:p.slug,fold,actual:p.mcap_usd,predicted,baseline:p.tvl_usd*Math.max(.05,Math.min(1,(peers.length*c+5*g)/(peers.length+5)))};
    obs.push(bands?addBands([item],q)[0]:item);
   }
  }return summarize(obs,kind,SEEDS[i]??0,mode,cuts);});
 }
 const better=(a:any[],b:any[])=>a.every((r,i)=>r.brier<b[i].brier&&r.auc>b[i].auc);
 function select(pop:any[],kind:string,order:string[]){let terms:string[]=[],result=evaluate(pop,terms,kind);const tests:any[]=[];for(const term of order){const trial=evaluate(pop,[...terms,term],kind),retained=better(trial,result);tests.push({term,retained,passes_metric_gate:retained,reason:retained?'Both CV repeats improve Brier and AUC':'Repeated metric gate fails',results:trial.map(slim)});if(retained){terms.push(term);result=trial;}}return {terms,result,tests};}
 // B(i): freeze old terms to isolate the population effect, never choose by walk scores.
 const populationTests=populations.map(p=>({name:p.name,n:p.rows.length,positive:p.rows.filter(E.label).length,negative:p.rows.filter(r=>!E.label(r)).length,cv:evaluate(p.rows,base.report.odds_terms,'odds'),walk:evaluate(p.rows,base.report.odds_terms,'odds','walk')}));
 let winner=0;for(let i=1;i<populationTests.length;i++)if(better(populationTests[i].cv,populationTests[winner].cv))winner=i;
 const pop=populations[winner],clog=select(pop.rows,'odds',['age','tvl','growth','share','chains','family']),logistic=select(pop.rows,'logistic',['age','tvl','growth','share','chains','family']);
 // B(ii): material improvement defined before seeing results: >=.002 Brier and >=.005 AUC in BOTH repeats.
 const switchLog=logistic.result.every((r,i)=>r.brier<=clog.result[i].brier-.002&&r.auc>=clog.result[i].auc+.005),kind=switchLog?'logistic':'odds',initial=switchLog?logistic:clog;
 let oddsTerms=initial.terms.slice(),oddsCV=initial.result;const retests:any[]=[];
 for(const term of ['age','tvl','growth','chainshare']){if(oddsTerms.includes(term)){retests.push({term,retained:true,reason:'Already retained by repeated forward gate',results:oddsCV.map(slim)});continue;}const trial=evaluate(pop.rows,[...oddsTerms,term],kind),retained=better(trial,oddsCV);retests.push({term,retained,reason:retained?'Both CV repeats improve':'Repeated metric gate fails',results:trial.map(slim)});if(retained){oddsTerms.push(term);oddsCV=trial;}}
 const placebo=evaluate(pop.rows,[...oddsTerms,'placebo'],kind),placeboPass=better(placebo,oddsCV);
 // C: each category candidate is added to the SAME retained numeric baseline; alternative tests are not stacked.
 const oldTerms=base.report.value_terms.filter(k=>!['category','sector','category2','category10'].includes(k)),valueBase=evaluate(comps,oldTerms,'value');
 const treatments=['sector','category2','category10'].map(term=>({term,results:evaluate(comps,[...oldTerms,term],'value')}));
 let valueTerms=oldTerms.slice(),valueCV=valueBase,chosen='cross-check only';const categoryTests:any[]=[];
 for(const t of treatments){const passes=t.results.every((r,i)=>r.median_miss<valueBase[i].median_miss),retained=passes&&t.results.every((r,i)=>r.median_miss<valueCV[i].median_miss);categoryTests.push({term:t.term,passes,retained,results:t.results.map(slim)});if(retained){valueTerms=[...oldTerms,t.term];valueCV=t.results;chosen=t.term;}}
 const valueRetests:any[]=[];for(const term of ['robust','growth','age']){const trial=evaluate(comps,[...valueTerms,term],'value'),retained=trial.every((r,i)=>r.median_miss<valueCV[i].median_miss);valueRetests.push({term,retained,results:trial.map(slim)});if(retained){valueTerms.push(term);valueCV=trial;}}
 const oldWalk=evaluate(comps,valueTerms,'value','walk',false,true),stableWalk=evaluate(comps,valueTerms,'value','walk',true,true),range=calibrate(comps,valueTerms,oldWalk);
 const cover=(o:any[])=>({n:o.length,measured50:o.filter(p=>p.actual>=p.p25&&p.actual<=p.p75).length/o.length,measured80:o.filter(p=>p.actual>=p.p10&&p.actual<=p.p90).length/o.length});
 Object.assign(range,{walk_independent:cover(oldWalk.flatMap(r=>r.observations)),walk_stable:cover(stableWalk.flatMap(r=>r.observations)),n:oldWalk.reduce((n,r)=>n+r.n,0),measured50:cover(oldWalk.flatMap(r=>r.observations)).measured50,measured80:cover(oldWalk.flatMap(r=>r.observations)).measured80});
 const oddsFit=E.fit(pop.rows,oddsTerms,kind),valueFit=E.fit(comps,valueTerms,'value'),wrap=(f:any)=>({d:{...f,vector:(p:any)=>E.vector(p,f)},b:f.coefficients,scale:f.scale,predict:(p:any)=>E.predict(p,f)});
 for(const t of categoryTests)t.walk=evaluate(comps,[...oldTerms,t.term],'value','walk',true).map(slim);
 for(const t of valueRetests)t.walk=evaluate(comps,[...oldTerms,...(chosen==='cross-check only'?[]:[chosen]),t.term],'value','walk',true).map(slim);
 base.report.warning='No token event dates. Final model is logistic peer token status, NOT future issuance. Convert q to p365=1-(1-q)^(365/max(1,age_days)) under constant hazard; missing age=365. 614 peers exclude 144 set-aside negatives, not proven never-token protocols. CV validates status, not conversion. Listing-cohort diagnostics use snapshot features, not historical observations. Selection reuses CV; walk scores never select terms. OOF band calibration and retrospective replay are not independent coverage; nested CV and train-only OOF walk coverage are separate.';
 const experiment=(x:any)=>({...x,cv:x.cv?.map(slim),walk:x.walk?.map(slim)});
 return {...base,oddsRows:pop.rows,odds:wrap(oddsFit),value:wrap(valueFit),report:{...base.report,training:{value:comps.length,odds:pop.rows.length,positive:pop.rows.filter(E.label).length,negative:pop.rows.filter(p=>!E.label(p)).length},odds_terms:oddsTerms,value_terms:valueTerms,odds_fit:oddsFit,value_fit:valueFit,odds_cv:oddsCV,odds_walk:evaluate(pop.rows,oddsTerms,kind,'walk'),value_cv:valueCV,value_walk:oldWalk,value_walk_stable:stableWalk,range,odds_tests:initial.tests,value_tests:[...categoryTests,...valueRetests],placebo:{term:'slug length',retained:false,passes_metric_gate:placeboPass,reason:placeboPass?'Unexpected placebo pass; excluded a priori, fragility warning':'Rejected by repeated held-out gate',results:placebo.map(slim)},fix:{range_first:rangeExperiment(base),population_tests:populationTests.map(experiment),population:pop.name,population_slugs:pop.rows.map(p=>p.slug),link:kind,material_gate:{brier:.002,auc:.005},link_tests:[{name:'cloglog',terms:clog.terms,cv:clog.result.map(slim),walk:evaluate(pop.rows,clog.terms,'odds','walk').map(slim)},{name:'logistic',terms:logistic.terms,cv:logistic.result.map(slim),walk:evaluate(pop.rows,logistic.terms,'logistic','walk').map(slim)}],switch_logistic:switchLog,odds_retests:retests,category_tests:categoryTests,category_treatment:chosen,value_retests:valueRetests,value_walk_median_across_folds:median(stableWalk.map(r=>r.median_miss)),value_primary:'CV: cohort folds small and snapshot-only',selection_warning:'Same CV reused for finite predeclared selection; not nested model-selection validation. Population changes alter test composition. Fold membership and chronological cutoffs fixed before population filtering; no walk result selects a model.'}}};
}
function candidate(p:any,floor:number){return p.gecko_id===null&&p.symbol===null&&!['Bridge','Canonical Bridge','Liquid Staking','Liquid Restaking','Restaked BTC','CEX'].includes(p.category)&&!/\b(?:wrapped|staked|staking)\b/i.test(p.name)&&!/\s(?:[Vv]\d+(?:\.\d+)?|\d+\.\d+)$/.test(p.name)&&!/^(?:Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)/i.test(p.name);}
