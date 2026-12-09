// Finite requested round-two experiments; no hyperparameter search.
import '../dashboard/engine.js';
import {folds,metrics,median,mean,quantile} from './stats.ts';
import {calibrate,oof} from './fix.ts';
const E=(globalThis as any).RadarEngine,SEEDS=[50117,90529],slim=({observations,...r}:any)=>r;
export function round2Validation(base:any){
 const {rows,comps,oddsRows}=base,old=base.report,oldValue=old.value_terms.slice(),oldOdds=old.odds_terms.slice();
 const bands=(train:any[],terms:string[])=>{const errors=SEEDS.flatMap(seed=>oof(train,terms,seed)).map(p=>Math.log(p.actual/p.predicted));return [.1,.25,.75,.9].map(q=>quantile(errors,q));};
 function evaluate(pop:any[],terms:string[],kind:string,mode:string,oldWalk=false,withBands=false){
  const value=kind==='value',ids=new Set(pop.map(p=>p.slug));
  const sources=mode==='cv'?SEEDS.map(seed=>folds(value?comps:rows,seed,value?()=>1:E.label)):(value?(oldWalk?old.value_walk:old.value_walk_stable):old.odds_walk).map(r=>r.cutoffs.map(c=>({...c,train:pop.filter(p=>p.listed_at!==null&&p.listed_at<c.cutoff),test:pop.filter(p=>p.listed_at!==null&&p.listed_at>=c.cutoff&&p.listed_at<c.end)})));
  return sources.map((splits:any[],i:number)=>{const observations:any[]=[],cutoffs:any[]=[],solvers:any[]=[];
   for(const [fold,s] of splits.entries()){
    const train=s.train.filter(p=>ids.has(p.slug)),test=s.test.filter(p=>ids.has(p.slug)),testIds=new Set(test.map(p=>p.slug)),peers=oddsRows.filter(p=>!testIds.has(p.slug)&&(mode==='cv'||(p.listed_at!==null&&p.listed_at<s.cutoff))),f=E.fit(train,terms,kind,peers),q=withBands?bands(train,terms):[],rate=mean(train.map(E.label));
    if(s.cutoff)cutoffs.push({cutoff:s.cutoff,end:s.end,train:train.length,test:test.length});
    if(f.solver)solvers.push(f.solver);
    for(const p of test)if(!value)observations.push({slug:p.slug,fold,y:E.label(p),p:E.predict(p,f,true),horizon_scenario:E.predict(p,f),null_p:rate});else{
     const peers=train.filter(r=>r.category===p.category),g=median(train.map(r=>r.mcap_usd/r.tvl_usd)),c=peers.length?median(peers.map(r=>r.mcap_usd/r.tvl_usd)):g,predicted=E.predict(p,f);
     observations.push({slug:p.slug,fold,actual:p.mcap_usd,predicted,baseline:p.tvl_usd*Math.max(.05,Math.min(1,(peers.length*c+5*g)/(peers.length+5))),...Object.fromEntries(q.map((x,j)=>[['p10','p25','p75','p90'][j],predicted*Math.exp(x)]))});
    }
   }
   const common={seed:SEEDS[i]??0,mode,n:observations.length,cutoffs,observations,...(solvers.length?{solvers}:{})};
   if(!value)return {...common,...metrics(observations.map(p=>p.y),observations.map(p=>p.p),observations.map(p=>p.null_p))};
   const errors=observations.map(p=>Math.abs(Math.log(p.predicted/p.actual))),errors0=observations.map(p=>Math.abs(Math.log(p.baseline/p.actual)));
   return {...common,mae_log:mean(errors),median_absolute_log_error:median(errors),median_miss:Math.exp(median(errors)),baseline_mae_log:mean(errors0),baseline_median_miss:Math.exp(median(errors0))};
  });
 }
 let valueTerms=oldValue.slice(),valueCV=old.value_cv,valueWalk=old.value_walk_stable;
 const tests:any[]=[];
 function trial(name:string,terms:string[]){const cv=evaluate(comps,terms,'value','cv'),walk=evaluate(comps,terms,'value','walk'),retained=cv.every((r,i)=>r.median_miss<valueCV[i].median_miss)&&median(walk.map(r=>r.median_miss))<=median(valueWalk.map(r=>r.median_miss));
  tests.push({name,terms,retained,cv:cv.map(slim),walk:walk.map(slim),walk_median:median(walk.map(r=>r.median_miss)),reason:retained?'Both CV medians improve and walk median does not worsen':'Joint CV and walk-median gate fails'});if(retained){valueTerms=terms;valueCV=cv;valueWalk=walk;}}
 // Both alternative losses are compared to the original fixed numeric specification.
 trial('LAD median regression',[...oldValue,'lad']);
 trial('Training-target winsorization P05/P95',[...oldValue,'winsor']);
 trial('TVL × chains interaction',[...valueTerms,'tvlchains']);
 trial('TVL × category-share interaction',[...valueTerms,'tvlshare']);
 if(valueTerms.includes('lad')||valueTerms.includes('winsor'))trial('Huber on retained alternative loss',[...valueTerms,'robust']);
 const weightedTerms=[...oldOdds,'recency'],weightedCV=evaluate(oddsRows,weightedTerms,'logistic','cv'),weightedWalk=evaluate(oddsRows,weightedTerms,'logistic','walk');
 const dominates=(a:any[],b:any[])=>a.every((r,i)=>r.brier<=b[i].brier&&r.auc>=b[i].auc),strict=weightedWalk.every((r,i)=>r.brier<old.odds_walk[i].brier&&r.auc>old.odds_walk[i].auc);
 const keepWeight=dominates(weightedCV,old.odds_cv)&&strict;
 let oddsTerms=oldOdds.slice(),oddsCV=old.odds_cv,oddsWalk=old.odds_walk;const forward:any[]=[];
 if(keepWeight){oddsTerms=['recency'];oddsCV=evaluate(oddsRows,oddsTerms,'logistic','cv');for(const term of ['age','tvl','growth','share','chains','family']){const candidate=evaluate(oddsRows,[...oddsTerms,term],'logistic','cv'),retained=candidate.every((r,i)=>r.brier<oddsCV[i].brier&&r.auc>oddsCV[i].auc);forward.push({term,retained,results:candidate.map(slim)});if(retained){oddsTerms.push(term);oddsCV=candidate;}}oddsWalk=evaluate(oddsRows,oddsTerms,'logistic','walk');}
 const changedValue=JSON.stringify(valueTerms)!==JSON.stringify(oldValue),changedOdds=keepWeight;
 let range=old.range,walkOld=old.value_walk;
 if(changedValue){walkOld=evaluate(comps,valueTerms,'value','walk',true,true);valueWalk=evaluate(comps,valueTerms,'value','walk',false,true);range=calibrate(comps,valueTerms,walkOld);const cover=(o:any[])=>({n:o.length,measured50:o.filter(p=>p.actual>=p.p25&&p.actual<=p.p75).length/o.length,measured80:o.filter(p=>p.actual>=p.p10&&p.actual<=p.p90).length/o.length});Object.assign(range,{walk_independent:cover(walkOld.flatMap(r=>r.observations)),walk_stable:cover(valueWalk.flatMap(r=>r.observations)),...cover(walkOld.flatMap(r=>r.observations))});}
 const oddsFit=changedOdds?E.fit(oddsRows,oddsTerms,'logistic'):old.odds_fit,valueFit=changedValue?E.fit(comps,valueTerms,'value'):old.value_fit;
 const wrap=(f:any)=>({d:{...f,vector:(p:any)=>E.vector(p,f)},b:f.coefficients,scale:f.scale,predict:(p:any)=>E.predict(p,f)});
 const report={...old,odds_terms:oddsTerms,value_terms:valueTerms,odds_fit:oddsFit,value_fit:valueFit,odds_cv:oddsCV,odds_walk:oddsWalk,value_cv:valueCV,value_walk:walkOld,value_walk_stable:valueWalk,range,round2:{value_baseline:{terms:oldValue,cv:old.value_cv.map(slim),walk:old.value_walk_stable.map(slim)},value_tests:tests,weighting:{rule:'Training-only date midrank: .5+.5*rank/(n_dated-1); missing date=.5. Fit weights only; unweighted encoding/normalization. No half-life search.',retained:keepWeight,cv:weightedCV.map(slim),walk:weightedWalk.map(slim),forward},changed_value:changedValue,changed_odds:changedOdds,selection_warning:'Requested walk metrics now participate in acceptance gates: selection-conditioned cohort diagnostics, not an untouched test. No cutoff/hyperparameter search. LAD minimizes SUM absolute log residuals, not the reported MEDIAN absolute log residual.'}};
 return {...base,odds:wrap(oddsFit),value:wrap(valueFit),report};
}
