// Shared deterministic fitting engine: executed by Node and by the offline browser.
(()=>{
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
const med=a=>{const b=a.slice().sort((x,y)=>x-y),n=b.length;return n?(b[(n-1)>>1]+b[n>>1])/2:0;};
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const label=p=>Number(!(p.gecko_id===null&&p.symbol===null));
const family=p=>p.name.toLowerCase().replace(/[^a-z0-9 ]/g,' ').trim().split(/\s+/)[0];
const age=p=>p.age_days??365;
function context(rows){const cats={},families={},chainShares={};let total=0;for(const p of rows){const y=label(p),c=cats[p.category]??=[0,0],f=families[family(p)]??=[0,0],h=chainShares[p.chains[0]??'unknown']??=[0,0];c[0]+=y;c[1]++;f[0]+=y;f[1]++;h[0]+=y;h[1]++;total+=y;}return {cats,families,chainShares,rate:total/rows.length,tvls:rows.map(p=>p.tvl_usd).sort((a,b)=>a-b)};}
function sector(p){const c=p.category??'Unknown';return /lend|debt|cdp|credit/i.test(c)?'Credit':/dex|derivative|option|perp|trading|orderbook/i.test(c)?'Trading':/yield|farm|vault|aggregator|asset management/i.test(c)?'Yield':/stable|rwa|treasury|reserve/i.test(c)?'Money':/bridge|chain|rollup|infrastructure/i.test(c)?'Infrastructure':'Other';}
function raw(p,k,c,own=false){
 if(k==='age')return Math.log1p(age(p));if(k==='tvl')return Math.log(p.tvl_usd);if(k==='curve2')return (Math.log(p.tvl_usd)-18)**2;
 if(k==='growth')return Math.asinh(clamp(p.change_7d??0,-75,150)/10);if(k==='chains')return Math.log1p(p.chains.length);
 if(k==='share'){const q=c.cats[p.category]??[0,0];return (q[0]-(own?label(p):0)+5*c.rate)/(q[1]-(own?1:0)+5);}
 if(k==='family'){const q=c.families[family(p)]??[0,0];return Number(q[0]-(own?label(p):0)>0);}
 if(k==='chainshare'){const q=c.chainShares[p.chains[0]??'unknown']??[0,0];return (q[0]-(own?label(p):0)+5*c.rate)/(q[1]-(own?1:0)+5);}
 if(k==='tvlchains')return Math.log(p.tvl_usd)*Math.log1p(p.chains.length);
 if(k==='tvlshare')return Math.log(p.tvl_usd)*raw(p,'share',c,own);
 if(k==='tvlage')return (Math.log(p.tvl_usd)-18)*(Math.log1p(age(p))-6);
 if(k==='tvlgrowth')return (Math.log(p.tvl_usd)-18)*raw(p,'growth',c,own);
 if(k==='percentile')return c.tvls.reduce((n,x)=>n+(x<p.tvl_usd?1:x===p.tvl_usd?.5:0),0)/c.tvls.length;
 if(k==='young')return Number(age(p)<180);if(k==='middleage')return Number(age(p)>=180&&age(p)<730);
 if(k==='oldage')return Number(age(p)>=730);if(k==='missingage')return Number(p.age_days===null);
 if(k==='offlist')return Number(!p.watchlist);if(k==='placebo')return p.slug.length;
 throw Error('Unknown feature '+k);
}
function design(rows,terms,kind,peers){
 const catTerm=terms.find(k=>['category','category2','category10','category50','catslope','sector'].includes(k)),numeric=terms.filter(k=>!['category','category2','category10','category50','catslope','sector','robust','lad','winsor','recency','shrink'].includes(k)),categories=catTerm?[...new Set(rows.map(p=>catTerm==='sector'?sector(p):p.category))].sort():[],c=context(terms.includes('tvlshare')?peers??rows:rows);
 const train=rows.map(p=>numeric.map(k=>raw(p,k,c,true))),means=numeric.map((_,i)=>avg(train.map(x=>x[i]))),scales=numeric.map((_,i)=>Math.max(1e-6,Math.sqrt(avg(train.map(x=>(x[i]-means[i])**2)))));
 const names=['intercept',...numeric,...categories.map(c=>'category:'+c),...(catTerm==='catslope'?categories.map(c=>'slope:'+c):[])];
 const d={numeric,categories,catTerm,context:c,means,scales,names,kind,terms:terms.slice()};
 return {...d,X:rows.map((p,i)=>[1,...train[i].map((x,j)=>(x-means[j])/scales[j]),...categories.map(c=>Number((catTerm==='sector'?sector(p):p.category)===c)),...(catTerm==='catslope'?categories.map(c=>p.category===c?(Math.log(p.tvl_usd)-18):0):[])])};
}
function vector(p,d){return [1,...d.numeric.map((k,i)=>(raw(p,k,d.context)-d.means[i])/d.scales[i]),...d.categories.map(c=>Number((d.catTerm==='sector'?sector(p):p.category)===c)),...(d.catTerm==='catslope'?d.categories.map(c=>p.category===c?(Math.log(p.tvl_usd)-18):0):[])];}
function solve(X,y,w,penalty){
 const n=X[0].length,A=Array.from({length:n},()=>Array(n).fill(0)),b=Array(n).fill(0);
 for(let r=0;r<X.length;r++)for(let i=0;i<n;i++){b[i]+=w[r]*X[r][i]*y[r];for(let j=0;j<=i;j++)A[i][j]+=w[r]*X[r][i]*X[r][j];}
 const L=Array.from({length:n},()=>Array(n).fill(0));
 for(let i=0;i<n;i++){A[i][i]+=penalty[i]+1e-8;for(let j=0;j<=i;j++){let v=A[i][j];for(let k=0;k<j;k++)v-=L[i][k]*L[j][k];L[i][j]=i===j?Math.sqrt(Math.max(v,1e-10)):v/L[j][j];}}
 const z=Array(n).fill(0),out=Array(n).fill(0);for(let i=0;i<n;i++){let v=b[i];for(let j=0;j<i;j++)v-=L[i][j]*z[j];z[i]=v/L[i][i];}
 for(let i=n-1;i>=0;i--){let v=z[i];for(let j=i+1;j<n;j++)v-=L[j][i]*out[j];out[i]=v/L[i][i];}return out;
}
const cumulative=z=>clamp(-Math.expm1(-Math.exp(clamp(z,-20,5))),1e-8,1-1e-8);
function fit(rows,terms,kind,peers){
 const d=design(rows,terms,kind,peers),X=d.X,y=rows.map(p=>kind!=='value'?label(p):Math.log(p.mcap_usd)),penalty=d.names.map((n,i)=>i===0?1e-7:terms.includes('shrink')&&['share','family'].includes(n)?100:n.startsWith('slope:')?10:n.startsWith('category:')?(d.catTerm==='category2'?2:d.catTerm==='category10'?10:d.catTerm==='category50'?50:5):kind!=='value'?2:1e-5);
 if(kind==='value'&&terms.includes('winsor')){const a=y.slice().sort((a,b)=>a-b),lo=a[Math.floor((a.length-1)*.05)],hi=a[Math.floor((a.length-1)*.95)];for(let i=0;i<y.length;i++)y[i]=clamp(y[i],lo,hi);}
 const weights=rows.map(()=>1);
 if(terms.includes('recency')){const dated=rows.filter(p=>p.listed_at!==null).map(p=>p.listed_at).sort();for(let i=0;i<rows.length;i++){const date=rows[i].listed_at;if(date===null){weights[i]=.5;continue;}const lo=dated.indexOf(date),hi=dated.lastIndexOf(date);weights[i]=.5+.5*((lo+hi)/2)/Math.max(1,dated.length-1);}}
 let b=kind==='value'?solve(X,y,y.map(()=>1),penalty):Array(d.names.length).fill(0),scale=1;
 // ADMM solves convex LAD (sum absolute residuals, not median error).
 // Fixed rho=1, 100000 iterations maximum, infinity tolerance 1e-7.
 if(kind==='value'&&terms.includes('lad')){
  let z=y.map((v,i)=>v-dot(X[i],b)),u=y.map(()=>0),rho=1,solver;
  for(let step=0;step<100000;step++){
   b=solve(X,y.map((v,i)=>v-z[i]+u[i]),y.map(()=>rho),penalty);
   const r=y.map((v,i)=>v-dot(X[i],b)),old=z;
   z=r.map((v,i)=>Math.sign(v+u[i])*Math.max(0,Math.abs(v+u[i])-1/rho));u=u.map((v,i)=>v+r[i]-z[i]);
   const primal=Math.max(...r.map((v,i)=>Math.abs(v-z[i]))),dual=rho*Math.max(...b.map((_,j)=>Math.abs(X.reduce((s,x,i)=>s+x[j]*(z[i]-old[i]),0))));
   solver={iterations:step+1,primal,dual,converged:primal<1e-7&&dual<1e-7};if(solver.converged)break;

  }
  if(!terms.includes('robust')){const {X:unused,...spec}=d;return {...spec,coefficients:b,scale,iterations_limit:100000,solver};}
 }
 if(kind!=='value')b[0]=-1;
 for(let iter=0;iter<60;iter++){
  let w,target;
  if(kind!=='value'){
   const offsets=rows.map(p=>kind==='logistic'?0:Math.log(Math.max(1,age(p))/365)),z=X.map((x,i)=>dot(x,b)+offsets[i]),p=z.map(kind==='logistic'?v=>clamp(1/(1+Math.exp(-v)),1e-8,1-1e-8):cumulative),derivative=z.map((v,i)=>{const h=Math.exp(clamp(v,-20,5));return Math.max(1e-6,kind==='logistic'?p[i]*(1-p[i]):h*Math.exp(-h));});
   w=p.map((v,i)=>Math.max(1e-6,derivative[i]**2/(v*(1-v))));target=y.map((v,i)=>dot(X[i],b)+clamp((v-p[i])/derivative[i],-10,10));
  }else{if(!terms.includes('robust'))break;const residual=y.map((v,i)=>v-dot(X[i],b)),center=med(residual);scale=Math.max(.1,1.4826*med(residual.map(v=>Math.abs(v-center))));w=residual.map(v=>Math.min(1,1.345*scale/Math.max(1e-10,Math.abs(v))));target=y;}
  let next=solve(X,target,w.map((v,i)=>v*weights[i]),penalty);if(kind!=='value')next=next.map((x,i)=>b[i]+clamp(x-b[i],-1,1));
  const delta=Math.max(...b.map((x,i)=>Math.abs(x-next[i])));b=next;if(delta<1e-7)break;
 }
 const {X:unused,...spec}=d;return {...spec,coefficients:b,scale,iterations_limit:60};
}
function predict(p,f,status=false){const z=dot(vector(p,f),f.coefficients);if(f.kind==='value')return Math.exp(clamp(z,0,Math.log(1e14)));if(f.kind==='logistic'){const q=clamp(1/(1+Math.exp(-z)),1e-8,1-1e-8);return status?q:-Math.expm1(Math.log1p(-q)*365/Math.max(1,age(p)));}return cumulative(z+(status?Math.log(Math.max(1,age(p))/365):0));}
function scenario(r,ticket=5000,share=.07,weeks=12){
 const eth=r.chains.includes('Ethereum'),gas=(eth?12:2)*(2+weeks),carry=ticket*.04*weeks/52,hours=(50+10*weeks)/60;
 const allocation=ticket/(r.tvl_usd+ticket),gross=r.implied_value_usd*share*allocation,net=gross-gas-carry,perHour=net/hours;
 return {ticket,share,weeks,tbill:.04,wage:25,gas,carry,hours,allocation,gross,net,net_per_hour:perHour,verdict:perHour>=25?'FARM':net>0?'THIN':'SKIP'};
}
globalThis.RadarEngine={fit,predict,vector,label,context,scenario,median:med,mean:avg};
})();
