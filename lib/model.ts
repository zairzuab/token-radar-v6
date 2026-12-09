import {clamp,mean,median,dot,sigmoid,huber,logistic,metrics,folds,rng,quantile} from './stats.ts';
import {upgradeValidation,prepare} from './upgrade.ts';
import {fixValidation} from './fix.ts';
import {round2Validation} from './round2.ts';
import {v6BuildValidation} from './v6build.ts';

export const SETTINGS={version:'radar-6',seeds:[50117,90529],folds:5,huber_delta:1.345,shrink_k:5,min_category_n:3,prior_min:0.05,prior_max:1,bootstrap:120,bootstrap_seed:550019,odds_ridge_numeric:0.5,odds_ridge_category:2,value_ridge_category:5,unknown_age_days:365};
export const DISCLAIMER="These steps are suggested research and experimentation, not verified protocol features. Check the protocol's official documentation before acting. Capital figures are illustrative estimates for sizing a position, not the protocol's requirements. Farming does not guarantee an airdrop or any reward.";
const SECTORS:Record<string,string[]>={
  credit:['Lending','CDP','Collateral Markets','Collateral Management','CDP Manager','Uncollateralized Lending','Interest Rate Derivatives'],
  trading:['Dexs','Derivatives','Options','Basis Trading','Prediction Market','NFT Marketplace','Options Vault','Synthetics'],
  yield:['Yield','Yield Aggregator','Leveraged Farming','Liquidity Manager','Farm'],
  staking:['Liquid Staking','Liquid Restaking','Restaking','Staking Pool'],
  bridges:['Bridge','Canonical Bridge','Cross Chain Bridge'],
  allocation:['Risk Curators','Onchain Capital Allocator','Indexes'],
  realworld:['RWA','Reserve Currency','Algo-Stables','Stablecoin Issuer','Stablecoin Wrapper','Dual-Token Stablecoin','Token Locker'],
  infrastructure:['Chain','Decentralized AI','AI Agents','DOR','Anchor BTC','Decentralized BTC','Restaked BTC','Crypto Card Issuer','Privacy'],
  centralized:['CEX','CeDeFi','OTC Marketplace'],
  residual:['Launchpad','Payments','Insurance','Governance Incentives']
};
export const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
export const pre=(p:any)=>p.gecko_id===null&&p.symbol===null;
export const age=(p:any,date:string)=>p.listed_at===null?null:Math.max(0,(Date.parse(date+'T00:00:00Z')-Date.parse(p.listed_at+'T00:00:00Z'))/86400000);
export const versioned=(p:any)=>/\s(?:[Vv]\d+(?:\.\d+)?|\d+\.\d+)$/.test(p.name);
const excludedCategories=new Set(['Bridge','Canonical Bridge','Liquid Staking','Liquid Restaking','Restaked BTC','CEX']);
export function eligible(p:any){return pre(p)&&!excludedCategories.has(p.category)&&!versioned(p)&&!/\b(?:wrapped|staked|staking)\b/i.test(p.name)&&!/^(?:Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)/i.test(p.name);}
const sector=(category:string)=>Object.keys(SECTORS).find(k=>SECTORS[k].includes(category))??'residual';
export function categoryPrior(train:any[],categories:string[]) {
  const ratios=train.map(p=>p.mcap_usd/p.tvl_usd),global=median(ratios);
  return categories.map(category=>{
    const peers=train.filter(p=>p.category===category),group=train.filter(p=>sector(p.category)===sector(category));
    const n=peers.length,raw=n?median(peers.map(p=>p.mcap_usd/p.tvl_usd)):null;
    const prior=group.length>=3?median(group.map(p=>p.mcap_usd/p.tvl_usd)):global;
    const multiple=Math.round(clamp(n>=3?(n*raw+5*prior)/(n+5):prior,0.05,1)*1e4)/1e4;
    return {category,n,raw,sector:sector(category),sector_n:group.length,prior,multiple};
  });
}
function rawFeature(p:any,key:string,date:string) {
  if(key==='age')return Math.log1p(age(p,date)??365);
  if(key==='tvl')return Math.log(p.tvl_usd);
  if(key==='growth')return Math.asinh(clamp(p.change_7d??0,-75,150)/10);
  throw new Error('Unknown feature '+key);
}
export function design(train:any[],terms:string[],date:string,kind:string) {
  const numeric=terms.filter(t=>t!=='category'),categories=terms.includes('category')?[...new Set(train.map(p=>p.category))].sort(compare):[];
  const means=numeric.map(k=>mean(train.map(p=>rawFeature(p,k,date))));
  const scales=numeric.map((k,j)=>Math.max(1e-6,Math.sqrt(mean(train.map(p=>(rawFeature(p,k,date)-means[j])**2)))));
  const names=['intercept',...numeric,...categories.map(c=>'category:'+c)];
  const penalties=names.map((n,i)=>i===0?1e-7:n.startsWith('category:')?(kind==='odds'?2:5):kind==='odds'?0.5:1e-6);
  const vector=(p:any)=>[1,...numeric.map((k,j)=>(rawFeature(p,k,date)-means[j])/scales[j]),...categories.map(c=>Number(p.category===c))];
  return {numeric,categories,means,scales,names,penalties,vector};
}
export function fitOdds(train:any[],terms:string[],date:string) {
  const d=design(train,terms,date,'odds'),y=train.map(p=>Number(p.mcap_usd>0));
  const b=logistic(train.map(d.vector),y,d.penalties);
  return {d,b,predict:(p:any)=>sigmoid(dot(d.vector(p),b))};
}
export function fitValue(train:any[],terms:string[],date:string) {
  const d=design(train,terms,date,'value'),f=huber(train.map(d.vector),train.map(p=>Math.log(p.mcap_usd)),d.penalties);
  return {d,b:f.b,scale:f.scale,predict:(p:any)=>Math.exp(clamp(dot(d.vector(p),f.b),0,Math.log(1e14)))};
}
function serialFit(f:any) {return {names:f.d.names,coefficients:f.b,means:f.d.means,scales:f.d.scales,categories:f.d.categories,numeric:f.d.numeric,scale:f.scale??null};}
function oddsCV(rows:any[],terms:string[],date:string) {
  return SETTINGS.seeds.map(seed=>{
    const y:number[]=[],pred:number[]=[],nullP:number[]=[],observations:any[]=[];
    for(const [fold,split] of folds(rows,seed,p=>Number(p.mcap_usd>0)).entries()) {
      const model=fitOdds(split.train,terms,date),base=mean(split.train.map(p=>Number(p.mcap_usd>0)));
      for(const p of split.test){y.push(Number(p.mcap_usd>0));pred.push(model.predict(p));nullP.push(base);observations.push({slug:p.slug,fold,y:y[y.length-1],p:pred[pred.length-1],null_p:base});}
    }
    return {seed,...metrics(y,pred,nullP),observations};
  });
}
function valueCV(rows:any[],terms:string[],date:string) {
  return SETTINGS.seeds.map(seed=>{
    const errors:number[]=[],baseline:number[]=[],observations:any[]=[];
    for(const [fold,split] of folds(rows,seed,()=>1).entries()) {
      const model=fitValue(split.train,terms,date),priors=categoryPrior(split.train,[...new Set(rows.map(p=>p.category))]);
      for(const p of split.test){const v=model.predict(p),base=p.tvl_usd*priors.find(c=>c.category===p.category).multiple;
        const error=Math.abs(Math.log(v/p.mcap_usd)),nullError=Math.abs(Math.log(base/p.mcap_usd));
        errors.push(error);baseline.push(nullError);observations.push({slug:p.slug,fold,actual:p.mcap_usd,predicted:v,baseline:base});}
    }
    return {seed,mae_log:mean(errors),baseline_mae_log:mean(baseline),median_absolute_log_error:median(errors),observations};
  });
}
function legacyValidation(snapshot:any) {
  const all=snapshot.protocols,date=snapshot.as_of,comps=all.filter(p=>p.mcap_usd>0),oddsRows=all.filter(p=>p.mcap_usd>0||pre(p));
  let oddsTerms:string[]=[],oddsResult=oddsCV(oddsRows,[],date);
  const oddsTests:any[]=[];
  for(const term of ['age','tvl','category','growth']) {
    const candidate=oddsCV(oddsRows,[...oddsTerms,term],date);
    const retained=candidate.every((r,i)=>r.brier<oddsResult[i].brier&&r.brier<r.null_brier&&r.auc>0.5);
    oddsTests.push({term,retained,results:candidate.map(({observations,...r})=>r)});
    if(retained){oddsTerms.push(term);oddsResult=candidate;}
  }
  // Global TVL curve is the primary preregistered fit; category is an optional residual term.
  let valueTerms=['tvl'],valueResult=valueCV(comps,valueTerms,date);
  const curveRetained=valueResult.every(r=>r.mae_log<r.baseline_mae_log);
  const valueTests:any[]=[{term:'tvl',retained:curveRetained,results:valueResult.map(({observations,...r})=>r)}];
  if(curveRetained)for(const term of ['category','age','growth']){
    const candidate=valueCV(comps,[...valueTerms,term],date),retained=candidate.every((r,i)=>r.mae_log<valueResult[i].mae_log&&r.mae_log<r.baseline_mae_log);
    valueTests.push({term,retained,results:candidate.map(({observations,...r})=>r)});
    if(retained){valueTerms.push(term);valueResult=candidate;}
  }
  if(!curveRetained)valueTerms=[];
  const odds=fitOdds(oddsRows,oddsTerms,date),value=fitValue(comps,valueTerms.length?valueTerms:['tvl'],date);
  return {odds,value,comps,oddsRows,report:{settings:SETTINGS,training:{value:comps.length,odds:oddsRows.length,positive:comps.length,negative:oddsRows.length-comps.length},odds_terms:oddsTerms,value_terms:valueTerms,curve_retained:curveRetained,odds_tests:oddsTests,value_tests:valueTests,odds_cv:oddsResult,value_cv:valueResult,odds_fit:serialFit(odds),value_fit:serialFit(value),warning:'Held-out tests discriminate current token-record status, NOT future issuance. No launch dates, 12-month outcomes or personal reward allocations exist in the snapshot. Feature selection uses these same folds; performance is selection-conditioned, not nested external validation.'}};
}
export function action(p:any) {
  const c=p.category;
  if(['Lending','CDP','CDP Manager','Collateral Markets','Uncollateralized Lending','Interest Rate Derivatives'].includes(c))return 'test an unleveraged supply position; do not borrow';
  if(c==='Dexs')return 'test a small balanced liquidity position and inspect impermanent-loss exposure';
  if(['Derivatives','Basis Trading'].includes(c))return 'inspect margin rules in a simulator first; skip live leverage';
  if(['Yield','Yield Aggregator','Leveraged Farming','Liquidity Manager','Farm'].includes(c))return 'inspect vault strategy and withdrawal terms, then test a small deposit';
  if(['Risk Curators','Onchain Capital Allocator','Indexes'].includes(c))return 'inspect vault assets, curator permissions and exit liquidity before a small deposit';
  if(c==='RWA')return 'check jurisdiction, KYC and redemption eligibility before any asset mint';
  if(['Chain','Anchor BTC','Decentralized BTC','Cross Chain Bridge'].includes(c))return 'verify supported routes and finality, then test one small transfer';
  if(['Staking Pool','Restaking'].includes(c))return 'check slashing and unbonding periods before a small staking experiment';
  if(['Stablecoin Wrapper','Dual-Token Stablecoin'].includes(c))return 'check collateral and redemption rules before a small stable-asset mint';
  if(c==='CeDeFi')return 'check custody, withdrawal and counterparty terms before a small deposit';
  if(c==='Payments')return 'test one small payment and verify the destination receipt';
  if(c==='Governance Incentives')return 'inspect eligibility and test a non-financial governance action';
  if(c==='Insurance')return 'compare exclusions and obtain a quote; do not buy cover just for points';
  if(c==='Crypto Card Issuer')return 'check country eligibility and card fees before one small load';
  if(c==='Prediction Market')return 'read market resolution rules; use a simulator before risking a position';
  if(c==='OTC Marketplace')return 'check access restrictions and request a quote without committing funds';
  throw new Error('Unspecified action category: '+c);
}
export function farm(p:any,daysOld:number|null) {
  const capital=p.tvl_usd>=5e9?250:p.tvl_usd>=1e9?150:p.tvl_usd>=1e8?100:50;
  const hold=daysOld===null?30:daysOld<180?60:daysOld<365?45:30,weeks=Math.ceil(hold/7),gas=capital>=150?8:4;
  const fees=3+gas+2*weeks,active=50+10*weeks,opportunity=capital*0.05*hold/365;
  const steps=[
    'Use a fresh wallet and keep the seed offline. Verify the chain before funding gas. Cost: budget $3 gas. Time: 5 min.',
    'VERIFY official documentation: does the proposed category action exist, are you eligible, and is any points or reward programme actually published? Stop if not confirmed. Cost: $0 to read. Time: 15 min.',
    `Suggested on ${p.chains[0]}: ${action(p)}. Cost: $${capital} capital, $${gas} gas. Time: 15 min. ${DISCLAIMER}`,
    `If docs support it, review or repeat one suitable action weekly; never manufacture volume. Cost: $2 gas/week, ${weeks} weeks = $${2*weeks}. Time: 10 min/week.`,
    `Hold only while suitable, review exit conditions. Cost: $${capital} stays at risk; illustrative 5% annual opportunity cost $${opportunity.toFixed(2)}. Time: ${hold} calendar days, 0 extra active min. ${DISCLAIMER}`,
    "Claim safely only through the protocol's own verified published link; never pay a third party to unlock rewards. Cost: $0 to check; claim gas unknown and excluded. Time: 10 min.",
    'Log documentation, wallet, dates, fees, transaction IDs and the final unwind. Cost: $0 for a local log. Time: 5 min.'
  ];
  return {capital,hold_days:hold,weeks,gas_budget_usd:fees,opportunity_cost_usd:opportunity,active_minutes:active,farm_steps:steps};
}
const rank=(rows:any[])=>rows.sort((a,b)=>b.implied_value_usd-a.implied_value_usd||compare(a.slug,b.slug)).map((r,i)=>({...r,rank:i+1}));
export function build(snapshot:any) {
  const fitted=validateModels(snapshot),{odds,value,comps,oddsRows,report}=fitted,date=snapshot.as_of;
  snapshot={...snapshot,protocols:fitted.rows};
  const watch=new Set(snapshot.watchlist),categories=[...new Set(snapshot.protocols.map(p=>p.category))].sort(compare) as string[],priors=categoryPrior(comps,categories);
  const chosen=snapshot.protocols.filter(p=>watch.has(p.slug)||eligible(p)),excluded=snapshot.protocols.filter(p=>!chosen.some(c=>c.slug===p.slug));
  let board=rank(chosen.map(p=>{
    const prior=priors.find(c=>c.category===p.category),probability=odds.predict(p),launched=report.curve_retained?value.predict(p):p.tvl_usd*prior.multiple;
    const implied=Math.max(1,Math.round(launched*probability)),plan=farm(p,age(p,date));
    const terms=odds.d.vector(p).map((x,i)=>({feature:odds.d.names[i],contribution:x*odds.b[i]}));
    const flags=[...(prior.n<3?['thin category n='+prior.n]:[]),...(p.listed_at===null?['tracking age missing; 365d imputed']:[]),...(p.change_7d===null?['growth missing; 0 imputed']:[]),...(!watch.has(p.slug)&&p.tvl_usd>=snapshot.floor_usd?['above-floor non-watchlist; independence unverified']:[]),...(p.category==='Cross Chain Bridge'?['bridge product; independent launch unverified']:[])];
    const hours=plan.active_minutes/60,netCost=plan.gas_budget_usd+plan.opportunity_cost_usd;
    // User-requested second probability factor is a conservative stress, NOT expected user income.
    const rawIndex=implied*probability/hours,breakEven=netCost/implied;
    return {...p,watchlist:watch.has(p.slug),token_status:'records no token',age_days:age(p,date),p_launch:probability,value_if_launched_usd:launched,category_crosscheck_usd:p.tvl_usd*prior.multiple,prior,odds_contributions:terms,implied_value_usd:implied,flags,confidence:prior.n<3||p.listed_at===null?'Low':'Medium',...plan,
      economics:{raw_double_odds_index_usd_hour:rawIndex,net_double_odds_index_usd_hour:rawIndex-netCost/hours,personal_net_per_hour:null,break_even_allocation_share:breakEven,scenario_share:0.000001,scenario_net_per_hour:(implied*0.000001-netCost)/hours,verdict:'Research only; personal allocation unknown. Do not farm solely for rewards.'}};
  }));
  const random=rng(SETTINGS.bootstrap_seed),ranges=new Map(board.map(r=>[r.slug,[] as number[]]));
  for(let b=0;b<SETTINGS.bootstrap;b++) {
    const sampled=(rows:any[])=>Array.from({length:rows.length},()=>rows[Math.floor(random()*rows.length)]);
    const o=sharedFit(sampled(oddsRows),report.odds_terms,report.odds_fit.kind),v=sharedFit(sampled(comps),report.value_terms,'value');
    const bootPrior=report.curve_retained?null:categoryPrior(sampled(comps),categories);
    const scored=rank(chosen.map(p=>({slug:p.slug,implied_value_usd:Math.round(o.predict(p)*(report.curve_retained?v.predict(p):p.tvl_usd*bootPrior.find(c=>c.category===p.category).multiple))})));
    for(const r of scored)ranges.get(r.slug).push(r.rank);
  }
  const engine=(globalThis as any).RadarEngine;
  board=board.map(r=>({...r,rank_range:[quantile(ranges.get(r.slug),0.05),quantile(ranges.get(r.slug),0.95)],value_bands:Object.fromEntries(['p10','p25','p75','p90'].map((key,i)=>[key,r.value_if_launched_usd*Math.exp(report.range.residual_quantiles[i])])),farm_scenario:engine.scenario(r)}));
  const conservative=rank(board.filter(r=>r.watchlist||r.tvl_usd<snapshot.floor_usd)),strict=rank(board.filter(r=>r.category!=='Cross Chain Bridge'));
  const summary=(r:any)=>({slug:r.slug,rank:r.rank,implied_value_usd:r.implied_value_usd});
  const commonIds=new Set(conservative.map(r=>r.slug));
  const commonPrimary=board.filter(r=>commonIds.has(r.slug));
  const primaryRanks=new Map(commonPrimary.map((r,i)=>[r.slug,i+1]));
  const a=conservative.map(r=>primaryRanks.get(r.slug)),b=conservative.map((_,i)=>i+1);
  const center=(conservative.length+1)/2;
  const covariance=a.reduce((sum,x,i)=>sum+(x-center)*(b[i]-center),0);
  const spearman=covariance/Math.sqrt(a.reduce((sum,x)=>sum+(x-center)**2,0)*b.reduce((sum,x)=>sum+(x-center)**2,0));
  const shifts=conservative.map(r=>board.find(p=>p.slug===r.slug).rank-r.rank);
  const sensitivity={primary:board.length,v4_set:conservative.length,strict_bridge_set:strict.length,primary_top10:board.slice(0,10).map(summary),v4_top10:conservative.slice(0,10).map(summary),top10_overlap:board.slice(0,10).filter(r=>conservative.slice(0,10).some(s=>s.slug===r.slug)).length,additions:board.filter(r=>!conservative.some(s=>s.slug===r.slug)).map(summary),common_reranked_spearman:spearman,common_rank_shift:{median:median(shifts),max:Math.max(...shifts)},watchlist_top40:{primary:board.slice(0,40).filter(r=>r.watchlist).length,v4:conservative.slice(0,40).filter(r=>r.watchlist).length}};
  const buckets={ranked:board.length,token_recorded:excluded.filter(p=>!pre(p)).length,above_floor_category:excluded.filter(p=>pre(p)&&p.tvl_usd>=snapshot.floor_usd&&excludedCategories.has(p.category)).length,above_floor_versioned:excluded.filter(p=>pre(p)&&p.tvl_usd>=snapshot.floor_usd&&!excludedCategories.has(p.category)&&versioned(p)).length,below_floor_rejected:excluded.filter(p=>pre(p)&&p.tvl_usd<snapshot.floor_usd).length};
  const exclusions=excluded.map(p=>({...p,reason:!pre(p)?'Token recorded; not a future-token candidate':p.tvl_usd<snapshot.floor_usd?'Below-floor: category/product/name exclusion':excludedCategories.has(p.category)?'Above-floor: bridge/staking/CEX category exclusion':'Above-floor: versioned name'}));
  const top=board[0],contributions=top.odds_contributions.filter(c=>c.feature!=='intercept'),total=contributions.reduce((s,c)=>s+Math.abs(c.contribution),0),dominance=Math.max(...contributions.map(c=>Math.abs(c.contribution)))/total;
  const leaderCheck={slug:top.slug,watchlist:top.watchlist,category_n:top.prior.n,largest_odds_contribution_share:dominance,flag:!top.watchlist&&(top.prior.n<3||dominance>0.8),review:'Global size curve drives value; category prior is only a cross-check. Thin evidence is flagged, not hidden. No name-based overrides.'};
  if(board.length!==198||conservative.length!==178||Object.values(buckets).reduce((a,b)=>a+b,0)!==snapshot.protocols.length)throw new Error('Candidate accounting mismatch '+JSON.stringify(buckets));
  for(const r of board)if(r.farm_steps.length!==7||r.farm_steps.some(s=>s.trim().length<20||s.trim().length>600))throw new Error('Step length '+r.slug);
  const live=snapshot.protocols.filter(p=>!pre(p)&&p.mcap_usd>0).sort((a,b)=>b.mcap_usd-a.mcap_usd||compare(a.slug,b.slug)).slice(0,24);
  return {board,report:{...report,category_table:priors,sensitivity,buckets,leader_check:leaderCheck},data:{as_of:date,source:snapshot.source,rows:board,live,exclusions,snapshot_rows:fitted.rows,category_table:priors,settings:SETTINGS,validation:report,sensitivity,buckets,leader_check:leaderCheck,disclaimer:DISCLAIMER}};
}
export const validateModels=(snapshot:any)=>v6BuildValidation(snapshot);
function sharedFit(rows:any[],terms:string[],kind:string){const E=(globalThis as any).RadarEngine,f=E.fit(rows,terms,kind);return {predict:(p:any)=>E.predict(p,f)};}
