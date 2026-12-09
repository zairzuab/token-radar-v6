'use strict';
// Read-only exploration: never mutate snapshot rows, fitted coefficients or board ranks.
(()=>{
  const picked=new Set(),bySlug=new Map(DATA.rows.map(r=>[r.slug,r]));
  const panel=document.createElement('section');panel.className='explore';
  panel.innerHTML='<div class="compare-tray"><strong>EXPLORE / COMPARE 3</strong><span id="picked" aria-live="polite">Select up to 3 candidates in the board.</span><button id="compare-open" disabled>Compare (0/3)</button><button id="compare-clear">Clear</button></div><details><summary>Scatter / size × discounted value / all 198 candidates</summary><p class="scatter-key">365-day scenario odds: <span>● Low &lt;25%</span> <span>● Medium 25–50%</span> <span>● High ≥50%</span> · outlined = watchlist · hover to inspect, click to open</p><canvas id="scatter" width="1300" height="180" aria-label="Log TVL versus log implied value for all 198 candidates. Use board buttons for keyboard access."></canvas><div id="scatter-tip" aria-live="polite">All points use the frozen board values.</div></details>';
  $('board').before(panel);
  const dialog=document.createElement('dialog');dialog.id='comparison';dialog.setAttribute('aria-labelledby','compare-title');
  dialog.innerHTML='<div class="drawer-bar"><h2 id="compare-title">COMPARE / FROZEN BOARD</h2><button id="compare-close">Close ×</button></div><div id="compare-cards"></div><p>Scenario proxy, not validated future launch odds. Farm costs are illustrative, not protocol requirements. Compare does not change ranks.</p>';
  document.body.append(dialog);
  function sync(){
    document.querySelectorAll('#rows [data-open]').forEach(b=>{
      if(!bySlug.has(b.dataset.open)||b.parentElement.querySelector('[data-compare]'))return;
      const input=document.createElement('input');input.type='checkbox';input.dataset.compare=b.dataset.open;input.setAttribute('aria-label','Compare '+b.textContent);input.className='compare-pick';b.before(input);
    });
    document.querySelectorAll('[data-compare]').forEach(b=>{b.checked=picked.has(b.dataset.compare);b.disabled=picked.size===3&&!b.checked;});
    $('picked').textContent=picked.size?[...picked].map(s=>bySlug.get(s).name).join(' / '):'Select up to 3 candidates in the board.';
    $('compare-open').disabled=picked.size===0;$('compare-open').textContent=`Compare (${picked.size}/3)`;
  }
  document.addEventListener('change',e=>{const s=e.target.dataset.compare;if(!s)return;if(e.target.checked&&picked.size<3)picked.add(s);else picked.delete(s);sync();});
  $('compare-clear').onclick=()=>{picked.clear();sync();if(dialog.open)dialog.close();};
  $('compare-close').onclick=()=>dialog.close();
  $('compare-open').onclick=()=>{
    const fields=[['Implied value',r=>money(r.implied_value_usd)],['Value if launched',r=>money(r.value_if_launched_usd)],['Odds proxy / p_launch',r=>(100*r.p_launch).toFixed(2)+'%'],['TVL',r=>money(r.tvl_usd)],['7d growth',r=>percent(r.change_7d)],['Tracking age',r=>r.age_days===null?'unknown':r.age_days+' days'],['Bootstrap rank band',r=>r.rank_range.join('–')],['Category cross-check',r=>money(r.category_crosscheck_usd)],['Farm capital / gas',r=>money(r.capital)+' / '+money(r.gas_budget_usd)],['Active time / hold',r=>r.active_minutes+' min / '+r.hold_days+' days']];
    $('compare-cards').innerHTML=[...picked].map(s=>{const r=bySlug.get(s);return `<article><h3>${escape(r.name)}</h3><p>#${r.rank} · ${escape(r.category)}</p><dl>${fields.map(([label,get])=>`<dt>${label}</dt><dd>${escape(get(r))}</dd>`).join('')}</dl></article>`;}).join('');dialog.showModal();
  };
  function whatIf(){
    const r=bySlug.get(state.detail);if(!r||$('what-if'))return;
    const box=document.createElement('section');box.id='what-if';box.className='what-if';
    box.innerHTML='<h3>What-If / hypothetical, not a new ranking</h3><div class="what-controls"><label>TVL multiplier <output id="wi-tvl-label"></output><input id="wi-tvl" type="range" min="0.5" max="2" step="0.01" value="1"></label><label>Growth adjustment <output id="wi-growth-label"></output><input id="wi-growth" type="range" min="-20" max="20" step="0.5" value="0"></label><label>Tracking age (days)<input id="wi-age" type="number" min="0" max="1825" step="1"></label></div><p id="wi-result" aria-live="polite"></p><button id="wi-reset">Reset scenario</button><p class="subtle">Same retained fits and constant-hazard conversion, no refit or rank update. Age 0 uses 1-day exposure floor; missing growth=0, age=365. Changes are hypothetical, not causal.</p>';
    $('detail-body').querySelector('.detail-kpis').after(box);
    const age=Math.max(0,r.age_days??365);$('wi-age').max=Math.max(1825,age);$('wi-age').value=age;
    function update(){
      const mult=Number($('wi-tvl').value),growth=Number($('wi-growth').value),input=$('wi-age');
      if(input.value===''||!input.checkValidity()){$('wi-result').textContent='Enter a whole age from 0 to '+input.max+' days.';return;}
      const p={...r,tvl_usd:r.tvl_usd*mult,change_7d:(r.change_7d??0)+growth,age_days:Number(input.value),category_crosscheck_usd:r.category_crosscheck_usd*mult};
      const result=recompute(p),delta=result.value-r.implied_value_usd;
      $('wi-tvl-label').textContent=mult.toFixed(2)+'×';$('wi-growth-label').textContent=(growth>=0?'+':'')+growth+' pp';
      $('wi-result').textContent=`Board ${money(r.implied_value_usd)} → What-if ${money(result.value)} · Δ ${delta>=0?'+':''}${money(delta)} · odds ${(result.probability*100).toFixed(2)}%`;
      box.dataset.value=result.value;
    }
    ['wi-tvl','wi-growth','wi-age'].forEach(id=>$(id).oninput=update);
    $('wi-reset').onclick=()=>{$('wi-tvl').value=1;$('wi-growth').value=0;$('wi-age').value=age;update();};update();
  }
  new MutationObserver(whatIf).observe($('detail-body'),{childList:true});
  const canvas=$('scatter'),ctx=canvas.getContext('2d');
  const xs=DATA.rows.map(r=>Math.log10(r.tvl_usd)),ys=DATA.rows.map(r=>Math.log10(r.implied_value_usd));
  const xmin=Math.floor(Math.min(...xs)),xmax=Math.ceil(Math.max(...xs)),ymin=Math.floor(Math.min(...ys)),ymax=Math.ceil(Math.max(...ys));
  const px=x=>64+(x-xmin)/(xmax-xmin)*1200,py=y=>145-(y-ymin)/(ymax-ymin)*125;
  ctx.font='11px monospace';ctx.fillStyle='#9aa9a2';ctx.strokeStyle='#33413c';
  for(let x=xmin;x<=xmax;x++){ctx.beginPath();ctx.moveTo(px(x),15);ctx.lineTo(px(x),145);ctx.stroke();ctx.fillText('10^'+x,px(x)-12,162);}
  for(let y=ymin;y<=ymax;y++){ctx.fillText('10^'+y,8,py(y)+4);ctx.beginPath();ctx.moveTo(64,py(y));ctx.lineTo(1264,py(y));ctx.stroke();}
  const points=DATA.rows.map((r,i)=>({r,x:px(xs[i]),y:py(ys[i])}));
  for(const p of points){ctx.beginPath();ctx.arc(p.x,p.y,3.6,0,Math.PI*2);ctx.fillStyle=p.r.p_launch<.25?'#9aa9a2':p.r.p_launch<.5?'#82c9ae':'#d0ed9a';ctx.fill();if(p.r.watchlist){ctx.strokeStyle='#ffffff';ctx.stroke();}}
  ctx.fillStyle='#9aa9a2';ctx.fillText('TVL USD (log10) →',1080,178);ctx.fillText('Implied USD (log10)',8,11);
  function nearest(e){const b=canvas.getBoundingClientRect(),x=(e.clientX-b.left)*1300/b.width,y=(e.clientY-b.top)*180/b.height;return points.map(p=>({...p,d:Math.hypot(p.x-x,p.y-y)})).sort((a,b)=>a.d-b.d)[0];}
  canvas.onmousemove=e=>{const p=nearest(e);canvas.style.cursor=p.d<12?'pointer':'default';$('scatter-tip').textContent=p.d<12?`${p.r.name} · ${money(p.r.implied_value_usd)} · odds ${(100*p.r.p_launch).toFixed(1)}%`:'Hover a point to inspect.';};
  canvas.onmouseleave=()=>{$('scatter-tip').textContent='All points use the frozen board values.';};
  canvas.onclick=e=>{const p=nearest(e);if(p.d<12){state.detail=p.r.slug;save();showDetail();}};
  window.radarFeatures={sync};sync();whatIf();
})();
