'use strict'
;(()=>{
 const $=id=>document.getElementById(id)
 const money=(x,n=2)=>Number.isFinite(x)?x.toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n}):'—'
 const sign=(x,n=2)=>Number.isFinite(x)?(x>0?'+':'')+money(x,n):'—'
 const pct=x=>Number.isFinite(x)?sign(x)+'%':'—'
 const tone=x=>x>0?'pUp':x<0?'pDown':''
 const day=d=>d?String(d).slice(0,4)+'/'+String(d).slice(4,6)+'/'+String(d).slice(6,8):'—'
 const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
 const today=()=>Number(new Date(Date.now()+28800000).toISOString().slice(0,10).replaceAll('-',''))
 const level=(rows,prop,sgn)=>{
  for(let end=rows.length-3;end>=2;end--){
   const x=rows[end][prop],cmp=i=>sgn*(x-rows[i][prop])
   if(!(x>0&&cmp(end+1)>0&&cmp(end+2)>0))continue
   let j=end
   while(j>0&&rows[j-1][prop]===x)j--
   if(j>=2&&cmp(j-1)>0&&(j===end?cmp(j-2)>0:cmp(j-2)>=0))return {x,at:rows[end].d,confirm:rows[end+2].d}
  }
 }
 function examine(rows){
  const n=rows.length,q=rows[n-1]
  if(!q)return {}
  const avg=k=>n<k?null:rows.slice(-k).reduce((sum,r)=>sum+r.c,0)/k
  let high=level(rows,'h',1),low=level(rows,'l',-1);const ma=avg(20),m5=avg(5)
  if(high&&low&&high.x<=low.x){if(high.at>low.at)low=null;else high=null}
  const move=n>60?(q.c/rows[n-61].c-1)*100:null
  const bias=move!==null?(move>8?'多頭':move< -8?'空頭':'盤整'):(ma==null?'樣本不足':q.c>ma&&m5>ma?'短線偏強':q.c<ma&&m5<ma?'短線偏弱':'短線整理')
  return {q,ma,m5,move,high,low,bias}
 }
 function recent(d){
  if(!d||d>today())return false
  let m=new Date(Date.UTC(Math.floor(d/10000),Math.floor(d/100)%100-1,d%100))
  for(let j=0;j<18;j++){
   m=new Date(+m+86400000)
   const num=+m.toISOString().slice(0,10).replaceAll('-','')
   if(num>=today())return true
   if(window.M8Track?.isSession?.(num))return false
  }
  return false
 }
 const icons={search:'M16 10a6 6 0 1 0-12 0 6 6 0 0 0 12 0M15 15l6 6',refresh:'M20 10a8 8 0 0 0-14-4L3 9m0-6v6h6M4 14a8 8 0 0 0 14 4l3-3m0 6v-6h-6',pulse:'M2 12h5l3-8 4 16 3-8h5',arrow:'M9 5l7 7-7 7'}
 const ico=id=>'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[id]+'"/></svg>'
 const button=(a,s,c='')=>'<button type="button" data-go="'+a+'" class="'+c+'">'+s+'</button>'
 const idx='IX0001',pins='m8-quote-pins-1',valid=s=>/^(?:\d{4,6}[A-Z]?|IX0001|IX0043)$/.test(s)
 const top=[['2330','台積電','tse'],['2317','鴻海','tse'],['2454','聯發科','tse'],['2303','聯電','tse'],['0050','元大台灣50','tse'],['6488','環球晶','otc']]
 const book=new Map([[idx,['加權指數','tse']],['IX0043',['櫃買指數','otc']],...top.map(([s,n,m])=>[s,[n,m]])])
 const prefix=location.pathname.endsWith('/quotes/')||location.pathname.endsWith('/quotes/index.html')?'':'./quotes/'
 const iconLink=(s,m)=>s.startsWith('IX')?'https://mis.twse.com.tw/stock/index?lang=zhHant':'https://mis.twse.com.tw/stock/detail-item?id='+m+'_'+s+'.tw&ex='+m+'&lang=zhHant'
 let dispose=()=>{}
 window.unmountBoard=()=>{dispose();dispose=()=>{}}
 window.mountBoard=function(el,device,local){
  dispose()
  let selected=idx,group='hot',view='line',range=30,summary,stocks=[],daily={},analysis={},mode='',destroyed=false,nonce=0,alarm=0,captureId=0,roaming=false
  let saved=[]
  try{saved=JSON.parse(localStorage.getItem(pins)||'[]').filter(valid)}catch{}
  let following=location.hash.toUpperCase()==='#TRACK'
  const root=typeof device==='function'||!!local
  const more=local?'<a href="./">返回首頁</a>':root?button('device','連結裝置'):'<a href="../#device">連結裝置</a>'
  const hint=local?'<a class="pGold" href="./">返回大盤掃描</a>':root?button('device','連結本機分析','pGold'):'<a class="pGold" href="../#device">連結本機分析</a>'
  el.className='pBoard';el.removeAttribute('aria-busy')
  el.innerHTML=`<header class="pBar"><div class="pWrap"><a href="${root?'./':'../'}" class="pBrand" aria-label="M8 首頁">M8</a>
    <nav>${button('market','大盤')}${button('stock','個股')}${button('track','推薦')}${button('mine','自選')}</nav>
    <div class="pActions"><button data-go="find" aria-label="搜尋股票">${ico('search')}<span>搜尋股票</span></button><button data-go="refresh" aria-label="更新報價">${ico('refresh')}</button></div></div></header>
    <main class="pWrap"><section class="pGrid"><article id="bHero"></article>
    <aside><section id="bRead"></section><section class="pList"><div class="pTab">${button('track','推薦')}${button('hot','熱門')}${button('mine','自選')}</div><div id="bStocks"></div></section></aside></section>
    <footer class="pFoot"><span>M8.29.3</span><details><summary>資料與判讀</summary>
    <p>資料取自證交所公開日報或本機盤後掃描。推薦個股可沿用裝置內原箱型。其餘公開走勢以最近 60 個交易日漲跌超過 ±8% 區分多空，其餘為盤整。日 K 高低點須右側兩根收完整才確認。樣本較短時僅描述均線。富果連線與成交分開顯示。盤中成交超過 90 秒未更新即暫停判讀。收棒時間採台北時間，只計完整的五分 K。試撮與暫停交易不發訊號。</p>
    <p>金融監督管理委員會證券期貨局、臺灣證券交易所 <a href="https://data.gov.tw/dataset/11755" target="_blank" rel="noreferrer">加權指數</a>、<a href="https://data.gov.tw/dataset/11549" target="_blank" rel="noreferrer">上市日成交資訊</a>及市場成交資訊。資料版本依上方收盤日。<a href="https://data.gov.tw/license" target="_blank" rel="noreferrer">政府資料開放授權條款第 1 版</a>。研究用途。</p></details>${more}</footer></main>
    <dialog id="bFinder"><div class="pHead"><b>選擇個股</b>${button('close','×')}</div><input id="bQuery" type="search" enterkeyhint="search" placeholder="代號或名稱" aria-label="搜尋股票" maxlength="25" autocomplete="off"><div id="bMatches"></div></dialog>`
  function bindQuote(){
   const hero=$('bHero')
   if(!hero||destroyed)return
   let slot=hero.querySelector('#liveBoard')
   if(!slot){
    slot=document.createElement('div');slot.id='liveBoard'
    if(hero.querySelector('.pHead'))hero.querySelector('.pHead').after(slot)
    else hero.prepend(slot)
   }
   const q=analysis.q
   const mark=summary?.items?.find(x=>x.s===selected)
   const basis=mark&&(!q||q.d===summary.date)?{...mark,next:summary.next}:q&&q.d<today()&&recent(q.d)&&window.M8Track?.isSession(q.d)?{c:q.c,high:analysis.high?.x,low:analysis.low?.x,next:today()}:null
   const front=selected===idx&&!following
   el.classList.toggle('indexStack',front)
   const prior=q&&recent(q.d)?q.d===today()?q.prev:q.c:null
   window.M8Live?.mount(slot,{s:selected,kind:'board',prior,priorDay:today(),name:book.get(selected)?.[0],basis,group:following&&group==='track'?summary?.items:null,summary})
  }
  function paintList(){
   if(destroyed)return
   bindQuote()

   const index=selected.startsWith('IX')
   el.querySelectorAll('nav button[data-go],.pTab button[data-go]').forEach(n=>{
    const k=n.dataset.go
    n.setAttribute('aria-pressed',String(n.closest('nav')?(group==='mine'||following?k===group:k===(index?'market':'stock')):k===group))
   })
   const body=$('bStocks')
   let list=group==='mine'?saved:group==='track'?(summary?.items||[]).map(x=>x.s):stocks.length?[...stocks].filter(x=>valid(x.s)&&x.v>0&&x.c>0).sort((a,b)=>b.v*b.c-a.v*a.c).slice(0,6).map(x=>x.s):top.map(x=>x[0])
   if(group==='track'&&!summary){
    body.innerHTML='<div class="pEmpty"><b>推薦個股</b><p>這個裝置尚無完整掃描紀錄。</p>'+hint+'</div>';return
   }
   if(!list.length){body.innerHTML='<div class="pEmpty">'+(group==='mine'?'點個股旁的星號加入自選。':day(summary?.date)+' 已完成掃描，無入選。')+'</div>';return}
   const label=group==='track'?day(summary.date).slice(5)+' 入選 · 當日收盤':group==='hot'?(stocks.length?'上市成交量 × 收盤價':'常用個股'):'我的自選'
   body.innerHTML='<div class="pMeta"><span>'+label+'</span><span>'+(group==='track'?'防守':stocks.length?day(daily.breadth?.date||daily.rows?.at(-1)?.d).slice(5)+' 收盤':'收盤價 · 漲跌幅')+'</span></div>'+list.map(s=>{
    const item=group==='track'?summary.items.find(x=>x.s===s):stocks.find(x=>x.s===s)||local?.quote(s)||(s===selected?analysis.q:null)
    const name=item?.name||book.get(s)?.[0]||s
    if(!item)return button(s,'<span><b>'+escape(name)+'</b><small>'+s+'</small></span><small>個股分析</small><em>›</em>','pRow')
    return button(s,'<span><b>'+escape(name)+'</b><small>'+s+'</small></span><strong class="'+tone(item?.change)+'">'+money(item?.c)+'</strong><em class="'+tone(item?.change)+'">'+(group==='track'?money(item?.low):pct(item?.change))+'</em>', 'pRow'+(s===selected?' chosen':''))
   }).join('')+(group==='track'?'<a class="pMore" href="'+(root?'./':'../')+'">查看完整推薦與回測 ›</a>':'')
  }
  function find(){
   const query=$('bQuery').value.normalize('NFKC').toUpperCase().trim().replaceAll('臺','台')
   const results=[...book].filter(([s,[name]])=>!s.startsWith('IX')&&(s.startsWith(query)||name.toUpperCase().replaceAll('臺','台').includes(query)))
   $('bMatches').innerHTML=results.slice(0,55).map(([s,[name,venue]])=>button(s,'<span><b>'+escape(name)+'</b><small>'+s+'</small></span><span>'+(venue==='otc'?'上櫃':'上市')+'</span>'+ico('arrow'),'pRow')).join('')||'<p>查無符合項目</p>'
  }
  $('bQuery').oninput=find
  $('bQuery').onkeydown=e=>{
   if(e.key!=='Enter'||e.isComposing||e.keyCode===229)return
   // 對話框關閉後焦點回到搜尋鈕，避免同一個 Enter 再次開啟搜尋。
   e.preventDefault()
   if(!e.repeat)$('bMatches').querySelector('button')?.click()
  }
  function draw(){
   if(!$('bPlot')||!analysis.q)return
   const rows=analysis.rows.slice(-range)
   window.drawMarket($('bPlot'),rows,{type:view,high:analysis.high?.x,low:analysis.low?.x,unit:selected.startsWith('IX')?'億':'張'})
   for(const n of $('bHero').querySelectorAll('[data-go]'))if(['line','candle','20','60'].includes(n.dataset.go))n.setAttribute('aria-pressed',String([view,String(range)].includes(n.dataset.go)))
  }
  function action(name,s,venue){
   return '<div class="pLinks"><button data-go="capture" class="pSecondary" id="bCapture"'+(mode==='busy'?' disabled':'')+'>'+ico('pulse')+'影像工具</button><a target="_blank" rel="noopener noreferrer" href="'+iconLink(s,venue)+'">證交所看盤 ↗</a></div>'
  }
  const metric=(a,b,c='')=>'<span>'+a+'<b class="'+c+'">'+b+'</b></span>'
  function render(){
   const s=selected,[name,venue]=book.get(s)||[s,'tse'],index=s.startsWith('IX')
   const {q,rows,high,low,ma,m5,move,bias}=analysis
   const title='<div class="pHead"><div><h1>'+escape(name)+'</h1>'+(index?'':'<small>'+s+' · '+(venue==='otc'?'上櫃':'上市')+'</small><button class="pStar" data-go="star" aria-label="切換自選">'+(saved.includes(s)?'★':'☆')+'</button>')+'</div><div class="pDate">'+(q?day(q.d)+(analysis.original?' 本機收盤':' 收盤'):'')+'</div></div>'
   if(!q&&analysis.savedPick){
    const x=analysis.savedPick
    $('bHero').innerHTML=title+'<div class="pQuote"><strong>'+money(x.c)+'</strong><span>'+day(analysis.day)+' 本機收盤</span></div><div id="bLive" hidden></div>'+action(name,s,venue)
    $('bRead').innerHTML='<div class="pLabel">本機推薦 · 日線</div><div class="pLevels">'+metric('箱頂',money(x.high),'pGoldText')+metric('防守',money(x.low),'pSky')+'</div><p>返回首頁查看完整日 K。</p>'
    return
   }
   if(!q){
    $('bHero').innerHTML=title+'<div class="pNoData"><b>'+(mode==='busy'?'讀取行情中…':'目前無可核對的日線')+'</b><p>'+(mode==='busy'?'':venue==='otc'?'上櫃資料未連線。':'資料尚未取得，請稍後重試。')+'</p></div>'+action(name,s,venue)+'<div id="bLive" hidden></div>'
    $('bRead').innerHTML='<div class="pLabel">日線判讀</div><h2>'+(mode==='busy'?'整理資料中':'等待日線資料')+'</h2>'
    return
   }
   const diff=q.prev>0?q.c-q.prev:null
   const hi=high?.x,lo=low?.x
   const z=recent(q.d),session=window.M8Track.isSession(today())
   const state=!z?'資料過期':!session?'休市':q.d===today()?'已收盤':new Date(Date.now()+28800000).toISOString().slice(11,16)>='13:30'?'待更新':'前次收盤'
   const prior=rows.at(-2)
   const reason=analysis.single?'只有最近一日開高低收，無法確認箱型':m5&&ma?(q.c>ma&&q.c>m5?'收盤站上 5 日、20 日均線':q.c<ma&&q.c<m5?'收盤低於 5 日、20 日均線':q.c>ma?'守在 20 日線上，尚未站回 5 日線':'回到 5 日線上，仍低於 20 日線'):'均線資料不足'
   const headline=analysis.single?'單日行情':index?bias:lo&&q.c<lo?'收破防守':hi&&q.c>hi?'站上箱頂':bias
   const upper=hi&&q.c<hi?hi:Math.max(q.h,hi||0)
   const lower=lo&&lo<q.c?lo:Math.min(q.l,lo||Infinity)
   const vTitle=index?'成交額':'成交量'
   $('bHero').innerHTML=title+`<div class="pQuote ${tone(diff)}"><strong>${money(q.c)}</strong><div>${sign(diff)}<b>${pct(diff==null?null:diff/q.prev*100)}</b></div><span>${state}</span></div>
   <div class="pStats">${metric('開盤',money(q.o))}${metric('最高',money(q.h),'pUp')}${metric('最低',money(q.l),'pDown')}${metric(vTitle,money(q.v,0)+(index?' 億':' 張'))}</div>
   <div class="pTools"><div>${button('line','日走勢')}${button('candle','日 K')}</div><div>${button('20','近 '+Math.min(20,rows.length)+' 日')}${rows.length>20?button('60','近 '+Math.min(60,rows.length)+' 日'):''}</div></div>
   <div id="bPlot"></div><div id="bLive" hidden></div>${action(name,s,venue)}`
   const counts=index&&daily.breadth?.date===q.d?daily.breadth:null
   const total=counts?counts.up+counts.down+counts.flat:0
   $('bRead').innerHTML=`<div class="pLabel">${index?'大盤日線':'個股'}判讀　·　${day(q.d).slice(5)}</div><h2>${headline}${!analysis.single&&bias!==headline?' <small>'+bias+'</small>':''}</h2>
    <p>${reason}${Number.isFinite(move)?'，60 日 '+pct(move):''}。</p>
    ${total?'<div class="pBreadth"><div><b class="pUp">漲 '+counts.up+'</b><span>上市平盤 '+counts.flat+'</span><b class="pDown">跌 '+counts.down+'</b></div><div class="pTrack"><i style="width:'+100*counts.up/total+'%"></i><i style="width:'+100*counts.down/total+'%"></i></div></div>':''}
    <div class="pLevels">${metric('箱頂',money(hi),'pGoldText')}${metric('防守',money(lo),'pSky')}${metric('20 日線',money(ma))}</div>
    <div class="pNext"><b>${z?'下一交易日':'當時觀察'}</b>　站上 ${money(upper)} 轉強，跌破 ${money(lower)} 留意轉弱。</div>
    ${high||low?'<details><summary>高低點確認時間</summary>'+[high,low].map((x,i)=>x?'<p>'+(i?'低':'高')+' '+money(x.x)+'　'+day(x.at).slice(5)+' → '+day(x.confirm).slice(5)+' 確認</p>':'').join('')+'</details>':''}`
   if(analysis.single){
    $('bRead').querySelector('.pLevels')?.remove()
    $('bRead').querySelector('.pNext').textContent='前一日高 '+money(q.h)+'、低 '+money(q.l)+'，僅供比價。'
    $('bHero').querySelector('.pTools').innerHTML='<span>日 K · 1 日</span>'
   }
   draw()
  }
  const stop=()=>{window.stopQuoteCapture?.();captureId++;clearTimeout(alarm);if($('bLive')){$('bLive').replaceChildren();$('bLive').hidden=true}}
  function capture(){
   stop()
   const card=$('bLive'),s=selected,token=++captureId
   const [name]=book.get(s)||[s]
   const model=summary?.items?.find(x=>x.s===s)
   const priceDay=analysis.q?.d||model&&summary.date
   const intraday=()=>{const now=new Date(Date.now()+28800000),m=now.getUTCHours()*60+now.getUTCMinutes()
    return window.M8Track.isSession(today())&&m>=540&&m<810&&priceDay<today()&&recent(priceDay)}
   const ref=analysis.q?.c||model?.c
   const synced=model&&summary.date===priceDay&&Math.abs(ref-model.c)<.001
   const hi=synced?model.high:analysis.high?.x,lo=synced?model.low:analysis.low?.x
   let start,last,above=false,below=false,spot=[],lastChange=0,shown=false
   function reset(){
    if(token!==captureId)return
    clearTimeout(alarm)
    card.replaceChildren();card.hidden=true;captureId++
   }
   function stale(){
    if(token!==captureId)return
    card.hidden=false;card.innerHTML='<b>等待穩定讀值</b>　已暫停判讀'
    last=null;above=below=false;spot=[];start=null
   }
   const read=v=>{
    if(token!==captureId||!Number.isFinite(v)||v<=0)return
    clearTimeout(alarm);alarm=setTimeout(stale,2600)
    if(!start)start=v
    const time=Date.now(),at=new Date(time+28800000).toISOString().slice(11,19)
    if(v!==last){lastChange=time;spot.push({time,v});if(spot.length>80)spot.shift()}
    const active=intraday(),u=active&&hi>0,d=active&&lo>0
    if(u&&v>hi)above=true
    if(d&&v<lo)below=true
    let call=!active?'畫面觀察':d&&v<lo?'低於日線防守':u&&v>hi?'越過日箱頂':u&&above&&v<hi?'跌回箱內 · 留意假突破':d&&below&&v>lo?'重回防守線上':d&&v===lo?'測試防守':u&&v===hi?'測試箱頂':u&&d?'箱內整理':'追蹤中'
    if(active&&!u&&!d&&analysis.single)call=v>analysis.q.h?'高於前日高點':v<analysis.q.l?'低於前日低點':'前日區間內'
    const offset=100*(v/start-1)
    const gap=d&&lo?100*(v/lo-1):null
    const comp=u&&hi?100*(v/hi-1):null
    if(time-lastChange>90000)call='畫面未變 · 暫停判讀'
    const extra=time-lastChange>90000?'請確認報價來源仍在更新。':!active?'不在交易時段或日線資料不足，不發出箱型警示。':d&&v<lo?'日線需等收盤確認，勿把瞬間跌破當作出場訊號。':u&&above&&v<hi?'觀察能否站回 '+money(hi)+'，防守以最新確認低點為準。':u&&v>hi?'留意是否跌回 '+money(hi)+' 下方。日線突破仍須收盤確認。':'只反映畫面取樣，無法確認成交時間。'
    const min=Math.min(...spot.map(x=>x.v)),max=Math.max(...spot.map(x=>x.v))
    const points=spot.map((x,i)=>(5+390*i/Math.max(1,spot.length-1)).toFixed(2)+','+(max>min?55-49*(x.v-min)/(max-min):28)).join(' ')
    card.hidden=false
    card.innerHTML=`<div class="pHead"><b>${call}</b><small>讀價 ${at}</small></div>
      <div class="pNow"><strong class="${tone(v-ref)}">${money(v)}</strong>對收盤 <b class="${tone(v-ref)}">${pct(100*(v/ref-1))}</b></div>
      ${spot.length>1?'<svg viewBox="0 0 400 60" width="100%" height="55" preserveAspectRatio="none" aria-label="依讀價順序"><polyline points="'+points+'" fill="none" stroke="'+(offset>0?'#ff626c':offset<0?'#32daa3':'#ffcf72')+'" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>':''}
      ${active&&(u||d)?'<div class="pLiveGaps">相對箱頂 '+pct(comp)+'　相對防守 '+pct(gap)+'</div>':''}
      <small>${extra}</small>`
    last=v
    if(!shown){shown=true;card.scrollIntoView({block:'center'})}
   }
   const snapshot=v=>{
    if(token!==captureId||!Number.isFinite(v)||v<=0)return
    const message=lo&&v<lo?'低於防守，留意收盤能否收復。':hi&&v>hi?'高於箱頂，留意收盤能否站穩。':hi&&lo?(v===hi?'測試箱頂。':v===lo?'測試防守。':'落在區間內，單張圖無法判斷先後。'):'缺少完整箱型，僅比較收盤。'
    card.hidden=false
    card.innerHTML='<div class="pHead"><b>截圖分析</b><small>單次讀值 · 時間未核對</small></div><div class="pNow"><strong class="'+tone(v-ref)+'">'+money(v)+'</strong>對 '+day(priceDay).slice(5)+' 收盤 '+pct(100*(v/ref-1))+'</div><div class="pLiveGaps">'+(analysis.single?'當日高 '+money(analysis.q.h)+'　低 '+money(analysis.q.l):'箱頂 '+money(hi)+'　防守 '+money(lo))+'</div><small>'+message+'</small>'
    card.scrollIntoView({block:'center'})
   }
   window.startQuoteCapture({symbol:s,name,ref,onValue:read,onSnapshot:snapshot,onStop:reset})
  }
  async function choose(s){
   stop()
   const call=++nonce
   selected=s;mode='busy';analysis={};view=s.startsWith('IX')?'line':'candle';range=20
   render();paintList()
   try{
    const own=local?.stock(s)
    const data=own||await window.MarketFeed.load(s,book.get(s)?.[1])
    if(call!==nonce||destroyed)return
    if(s===idx){daily=data;stocks=data.universe||[];for(const x of stocks)if(valid(x.s))book.set(x.s,[x.name,'tse'])}
    const rows=data.rows||[]
    if(!rows.length&&!own){
     const savedPick=summary?.items?.find(x=>x.s===s)
     if(savedPick){
      analysis={savedPick,day:summary.date}
      mode='';render();paintList();return
     }
    }
    analysis={rows,...examine(rows)}
    const mark=own||summary?.items?.find(x=>x.s===s&&summary.date===analysis.q?.d&&Math.abs(x.c-analysis.q.c)<.001)
    if(mark){
     analysis.high=mark.high?{x:mark.high,at:mark.highOn,confirm:mark.highConfirm}:null
     analysis.low=mark.low?{x:mark.low,at:mark.lowOn,confirm:mark.lowConfirm}:null
     analysis.original=true;analysis.single=!!own?.single
    }
   }catch{if(call!==nonce||destroyed)return;analysis={}}
   mode='';render();paintList()
  }
  const focusTab=key=>{
   following=key==='track';group=key;paintList()
   if(innerWidth<940)$('bStocks').parentElement.scrollIntoView({block:'start'})
  }
  const select=(s,change=true)=>{
   if(!valid(s))return
   if(change){if(local)history.replaceState({desk:true},'',location.pathname+'#'+s);else history.pushState(null,'',location.pathname+(s===idx?'':'#'+s))}
   if(change||location.hash.toUpperCase()!=='#TRACK')following=false
   if(s===idx)group='track'
   else if(!following&&group==='track'&&!summary?.items?.some(q=>q.s===s))group='hot'
   choose(s);scrollTo(0,0)
  }
  function navigate(){
   if(destroyed)return
   const key=location.hash.slice(1).toUpperCase()
   if(key==='TRACK'){group='track';if(!analysis.q)select(idx,false);focusTab('track')}
   else if(key==='DEVICE'&&device)device()
   else if(valid(key)&&book.has(key))select(key,false)
   else select(idx,false)
  }
  async function track(){
   try{
    const next=await window.M8Track.load()
    if(destroyed)return
    const previous=summary?.date
    summary=next
    if(!local&&next&&previous!==next.date&&selected!==idx&&mode!=='busy'&&next.items.some(x=>x.s===selected))choose(selected)
    for(const item of next?.items||[])if(!book.has(item.s))book.set(item.s,[item.name,'unknown'])
    paintList()
   }catch{}
  }
  const fresh=()=>{if(!document.hidden){track();if(mode!=='busy'&&!analysis.q&&!analysis.savedPick)choose(selected)}}
  const wipe=()=>{if(destroyed)return;stop();summary=null;if(analysis.savedPick||analysis.original&&!local){analysis={};render()}paintList()}
  el.onclick=e=>{
   const n=e.target.closest('[data-go]')
   if(!n)return
   const k=n.dataset.go
   if(valid(k)){if($('bFinder').open)$('bFinder').close();select(k);return}
   if(k==='market'){following=false;return select(idx)}
   if(k==='stock'||k==='find'){
    stop();$('bQuery').value='';find();$('bFinder').showModal();$('bQuery').focus();return
   }
   if(k==='close')return $('bFinder').close()
   if(k==='device')return device?.()
   if(k==='star'){
    saved=saved.includes(selected)?saved.filter(x=>x!==selected):[selected,...saved]
    try{localStorage.setItem(pins,JSON.stringify(saved))}catch{}
    n.textContent=saved.includes(selected)?'★':'☆';paintList();return
   }
   if(k==='capture'&&mode!=='busy')return capture()
   if(k==='refresh')return choose(selected)
   if(['mine','track','hot'].includes(k))return focusTab(k)
   if(k==='line'||k==='candle'){view=k;draw()}
   if(k==='20'||k==='60'){range=Number(k);draw()}
  }
  const changed=e=>e.detail==='clear'?wipe():track()
  addEventListener('hashchange',navigate)
  addEventListener('m8trackchange',changed)
  addEventListener('pagehide',wipe)
  addEventListener('pageshow',fresh)
  document.addEventListener('visibilitychange',fresh)
  dispose=()=>{
   destroyed=true;stop();nonce++;el.onclick=null
   removeEventListener('hashchange',navigate);removeEventListener('m8trackchange',changed)
   removeEventListener('pagehide',wipe);removeEventListener('pageshow',fresh);document.removeEventListener('visibilitychange',fresh)
  }
  const h=location.hash.slice(1).toUpperCase()
  if(local){for(const x of local.list)if(valid(x.s))book.set(x.s,[x.name,x.market==='OTC'?'otc':'tse'])}
  if(valid(h)&&h!==idx)window.MarketFeed.load(idx).then(a=>{
   if(destroyed||stocks.length||selected===idx)return
   daily=a;stocks=a.universe||[]
   for(const x of stocks)if(valid(x.s))book.set(x.s,[x.name,'tse'])
   paintList()
  }).catch(()=>{})
  if(h==='TRACK')group='track'
  if(!valid(h)||book.has(h))select(valid(h)?h:idx,false)
  else {mode='busy';render();paintList()}
  if(h==='TRACK')focusTab('track')
  track()
  fetch(prefix+'symbols.json?v=826',{credentials:'omit',redirect:'error'}).then(r=>r.json()).then(data=>{
   if(destroyed)return
   for(const [s,name,venue] of data.symbols)if(valid(s)&&typeof name==='string'&&['tse','otc'].includes(venue))book.set(s,[name,venue])
   if(nonce===0)select(book.has(h)?h:idx,false)
   if($('bFinder').open)find()
   paintList()
  }).catch(()=>{if(!destroyed&&!nonce)select(idx,false)})
 }
 if($('boardRoot'))window.mountBoard($('boardRoot'))
})()