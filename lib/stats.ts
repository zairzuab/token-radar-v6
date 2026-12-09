// Deterministic, dependency-free numerical routines. Every fold fits its own preprocessing.
export const clamp = (x:number, lo:number, hi:number) => Math.max(lo, Math.min(hi, x));
export const mean = (a:number[]) => a.reduce((s,x)=>s+x,0)/a.length;
export function median(a:number[]) {
  const b=a.slice().sort((x,y)=>x-y), n=b.length;
  return n ? (b[Math.floor((n-1)/2)]+b[Math.floor(n/2)])/2 : 0;
}
export function rng(seed:number) {
  let s=seed>>>0;
  return () => {s=(Math.imul(1664525,s)+1013904223)>>>0;return s/4294967296;};
}
export function shuffled<T>(items:T[], seed:number):T[] {
  const a=items.slice(), random=rng(seed);
  for(let i=a.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}
  return a;
}
export function solve(matrix:number[][], rhs:number[]) {
  // Cholesky solve of a positive definite penalized normal equation.
  const n=rhs.length,L=Array.from({length:n},()=>Array(n).fill(0));
  for(let i=0;i<n;i++) for(let j=0;j<=i;j++) {
    let v=matrix[i][j]; for(let k=0;k<j;k++)v-=L[i][k]*L[j][k];
    L[i][j]=i===j?Math.sqrt(Math.max(v,1e-10)):v/L[j][j];
  }
  const y=Array(n).fill(0),b=Array(n).fill(0);
  for(let i=0;i<n;i++){let v=rhs[i];for(let j=0;j<i;j++)v-=L[i][j]*y[j];y[i]=v/L[i][i];}
  for(let i=n-1;i>=0;i--){let v=y[i];for(let j=i+1;j<n;j++)v-=L[j][i]*b[j];b[i]=v/L[i][i];}
  return b;
}
export const dot=(x:number[],b:number[])=>x.reduce((s,v,i)=>s+v*b[i],0);
export const sigmoid=(z:number)=>1/(1+Math.exp(-clamp(z,-30,30)));
export function weightedFit(X:number[][], y:number[], w:number[], penalties:number[]) {
  const d=X[0].length,A=Array.from({length:d},()=>Array(d).fill(0)),r=Array(d).fill(0);
  for(let k=0;k<X.length;k++) {
    const x=X[k],v=w[k];
    for(let i=0;i<d;i++) {r[i]+=v*x[i]*y[k];for(let j=0;j<=i;j++)A[i][j]+=v*x[i]*x[j];}
  }
  for(let i=0;i<d;i++){for(let j=0;j<i;j++)A[j][i]=A[i][j];A[i][i]+=penalties[i]+1e-8;}
  return solve(A,r);
}
export function huber(X:number[][],y:number[],penalties:number[]) {
  let b=weightedFit(X,y,y.map(()=>1),penalties),scale=1;
  for(let t=0;t<40;t++) {
    const residual=y.map((v,i)=>v-dot(X[i],b));
    const center=median(residual);
    scale=Math.max(0.1,1.4826*median(residual.map(r=>Math.abs(r-center))));
    const w=residual.map(r=>Math.min(1,1.345*scale/Math.max(1e-10,Math.abs(r))));
    const next=weightedFit(X,y,w,penalties),change=Math.max(...b.map((v,i)=>Math.abs(v-next[i])));
    b=next;if(change<1e-7)break;
  }
  return {b,scale};
}
export function logistic(X:number[][],y:number[],penalties:number[]) {
  let b=Array(X[0].length).fill(0);b[0]=Math.log((mean(y)+1e-6)/(1-mean(y)+1e-6));
  for(let t=0;t<35;t++) {
    const z=X.map(x=>dot(x,b)),p=z.map(sigmoid),w=p.map(v=>Math.max(1e-5,v*(1-v)));
    const target=y.map((v,i)=>z[i]+(v-p[i])/w[i]);
    const next=weightedFit(X,target,w,penalties),delta=Math.max(...b.map((v,i)=>Math.abs(next[i]-v)));
    b=next;if(delta<1e-7)break;
  }
  return b;
}
export function auc(y:number[],p:number[]) {
  const positive=y.filter(v=>v===1).length,negative=y.length-positive;
  let wins=0;
  for(let i=0;i<y.length;i++)if(y[i]===1)for(let j=0;j<y.length;j++)if(y[j]===0)wins+=p[i]>p[j]?1:p[i]===p[j]?0.5:0;
  return wins/(positive*negative);
}
export function metrics(y:number[],p:number[],nullP:number[]) {
  return {brier:mean(y.map((v,i)=>(v-p[i])**2)),auc:auc(y,p),null_brier:mean(y.map((v,i)=>(v-nullP[i])**2))};
}
export function folds(rows:any[],seed:number,label:(p:any)=>number) {
  const groups=[0,1].map(v=>shuffled(rows.filter(p=>label(p)===v),seed+v*7919));
  const assignments=new Map<string,number>();
  groups.forEach(group=>group.forEach((p,i)=>assignments.set(p.slug,i%5)));
  return Array.from({length:5},(_,f)=>({train:rows.filter(p=>assignments.get(p.slug)!==f),test:rows.filter(p=>assignments.get(p.slug)===f)}));
}
export function quantile(a:number[],p:number) {
  const b=a.slice().sort((x,y)=>x-y);return b[Math.floor((b.length-1)*p)];
}
