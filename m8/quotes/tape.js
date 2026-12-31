'use strict'
;(()=>{
 const $=id=>document.getElementById(id), put=(id,v)=>{$(id).textContent=v}
 const add=(parent,tag,str,cls)=>{const n=document.createElement(tag);n.textContent=str;if(cls)n.className=cls;parent.append(n);return n}
 const index=[['IX0001','加權指數','tse'],['IX0043','櫃買指數','otc']]
 const quick=[['2330','台積電','tse'],['2317','鴻海','tse'],['6488','環球晶','otc'],['0050','元大台灣50','tse'],['0056','元大高股息','tse'],['00878','國泰永續高股息','tse']]
 const book=new Map([...index,...quick].map(a=>[a[0],a]))
 let s='IX0001',saved=[],loadDone=false
 const valid=k=>/^(?:\d{4,6}[A-Z]?|IX0001|IX0043)$/.test(k)
 const pref='m8-quote-pins-1'
 try{const arr=JSON.parse(localStorage.getItem(pref));if(Array.isArray(arr))saved=[...new Set(arr.filter(x=>typeof x==='string'&&valid(x)))]}catch{}
 function warn(msg){put('warn',msg);$('warn').hidden=!msg}
 function refLink(){
  const [sym,,venue]=book.get(s),idx=sym.startsWith('IX')
  const uri=idx?'https://mis.twse.com.tw/stock/index?lang=zhHant':
   'https://mis.twse.com.tw/stock/detail-item?id='+venue+'_'+sym+'.tw&ex='+venue+'&lang=zhHant'
  $('official').href=$('alt').href=uri
  put('official',idx?'證交所大盤 ↗':'證交所五檔 ↗')
  $('other').href=idx?'https://www.fugle.tw/ai/'+s:'https://tw.stock.yahoo.com/quote/'+s+(venue==='tse'?'.TW':'.TWO')
  put('other',idx?'富果走勢 ↗':'Yahoo 走勢 ↗')
 }
 function row(id,k){
  const a=book.get(k)
  if(!a)return
  const el=add($(id),'button','','row')
  el.dataset.s=k
  el.setAttribute('aria-pressed',String(k===s))
  add(el,'b',a[1]);if(!k.startsWith('IX'))add(el,'span',k)
  add(el,'small',k.startsWith('IX')?'指數':a[2]==='tse'?'上市':'上櫃')
  el.onclick=()=>select(k)
 }
 function pins(){
  const selected=saved.includes(s)
  put('fav',selected?'★':'☆')
  $('fav').setAttribute('aria-pressed',String(selected))
  $('fav').title=selected?'移除常用':'加入常用'
  $('fav').setAttribute('aria-label',$('fav').title)
  put('watch','');put('quick','');put('tabs','')
  for(const [k,name] of index){const b=add($('tabs'),'button',name);b.onclick=()=>select(k);b.setAttribute('aria-pressed',String(k===s))}
  for(const k of saved)row('watch',k)
  $('empty').hidden=!!$('watch').childElementCount
  for(const [k] of quick)if(!saved.includes(k))row('quick',k)
  if(!$('quick').childElementCount)for(const [k] of index)row('quick',k)
 }
 $('fav').onclick=()=>{
  saved=saved.includes(s)?saved.filter(k=>k!==s):[s,...saved]
  try{localStorage.setItem(pref,JSON.stringify(saved))}catch{warn('此瀏覽器無法永久儲存常用標的。')}
  pins()
 }
 function select(k){
  if(!book.has(k))return
  if(loadDone&&$('warn').textContent.startsWith('清單內'))warn('')
  const changed=s!==k
  s=k;const [,name,venue]=book.get(s)
  $('search').value='';$('results').hidden=true;$('search').blur()
  put('name',name);put('code',s.startsWith('IX')?'':s)
  put('exchange',s.startsWith('IX')?'台股 · 指數':venue==='tse'?'上市 · 整股':'上櫃 · 整股')
  history.replaceState(null,'',location.pathname+'#'+s)
  refLink();pins()
  if(changed){clearData();if(authorized)sync()}
  if(!socket)put('state','公開看盤')
  window.scrollTo(0,0)
 }
 function search(){
  const clean=x=>x.normalize('NFKC').toUpperCase().replace(/\s/g,'').replaceAll('臺','台')
  const q=clean($('search').value)
  const m=$('results')
  m.replaceChildren();m.hidden=!q;if(!q)return
  const a=[...book.values()].filter(([k,n])=>k.startsWith(q)||clean(n).includes(q))
  a.sort((a,b)=>Number(b[0]===q||clean(b[1])===q)-Number(a[0]===q||clean(a[1])===q))
  for(const [k] of a.slice(0,50))row('results',k)
  if(!a.length)add(m,'p',loadDone?'查無代號或名稱':'讀取股票清單中…')
 }
 $('search').oninput=search;$('search').onfocus=search
 $('search').onkeydown=e=>{if(e.isComposing)return;if(e.key==='Enter'&&!$('results').hidden)$('results').querySelector('button')?.click();if(e.key==='Escape')$('results').hidden=true}
 document.addEventListener('click',e=>{if(!$('box').contains(e.target))$('results').hidden=true})
 const pos=n=>Number.isFinite(n)&&n>0,fmt=(x,n=2)=>Number.isFinite(x)?x.toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n}):'—'
 const delta=(x,y)=>pos(x)&&pos(y)?x-y:null,dir=n=>n>0?'up':n<0?'down':''
 const iso=t=>new Date(t+28800000).toISOString()
 const micros=t=>pos(t)&&t>=1000000000000000&&t<=Date.now()*1000+90000000?Math.floor(t/1000):0
 let socket=null,authorized=false,lastMessage=0,subStart=0,selectedAt=0,ag=null,bars=new Map(),day='',chartDirty=true,lastTick=0
 const channels=new Map(),ids=['aggregates','candles']
 function clearData(){
  ag=null;bars.clear();day='';lastTick=0;chartDirty=true;selectedAt=Date.now();paint()
 }
 function stop(error=''){
  const x=socket;socket=null;authorized=false;channels.clear()
  if(x){x.onmessage=x.onerror=x.onopen=x.onclose=null;x.close()}
  $('key').value='';$('submit').disabled=true
  put('connect','連接行情');clearData();warn(error)
 }
 function sync(){
  if(!authorized)return
  const now=Date.now()
  for(const [c,v] of channels){
   if(v.symbol!==s&&v.id&&!v.leaving){
    v.leaving=true;v.begin=now
    socket.send(JSON.stringify({event:'unsubscribe',data:{id:v.id}}))
   }
  }
  if([...channels.values()].some(v=>v.symbol!==s||v.leaving))return
  for(const channel of ids)if(!channels.has(channel)){
   channels.set(channel,{symbol:s,id:null,begin:now,leaving:false})
   socket.send(JSON.stringify({event:'subscribe',data:{channel,symbol:s}}))
  }
 }
 function attach(){
  if(!$('key').value.trim()||socket)return
  let secret=$('key').value.trim()
  $('key').value='';$('submit').disabled=true;$('dialog').close()
  warn('');lastMessage=subStart=Date.now();put('state','連線中…');put('connect','取消連線')
  try{
   const ws=socket=new WebSocket('wss://api.fugle.tw/marketdata/v1.0/stock/streaming')
   ws.onopen=()=>{if(ws!==socket)return;ws.send(JSON.stringify({event:'auth',data:{apikey:secret}}));secret=''}
   ws.onclose=ws.onerror=()=>{if(ws===socket)stop('連線中斷，請檢查網路後再連接。')}
   ws.onmessage=e=>{
    if(ws!==socket)return
    lastMessage=Date.now()
    try{receive(JSON.parse(e.data))}catch{stop('未能確認行情格式，已停止顯示。')}
   }
  }catch{stop('瀏覽器無法連接富果。')}
 }
 $('connect').onclick=()=>{if(socket){stop();return} $('dialog').showModal();$('key').focus()}
 $('start').onclick=()=>$('connect').click()
 $('cancel').onclick=()=>$('dialog').close()
 $('dialog').onclose=()=>{$('key').value='';$('submit').disabled=true}
 $('key').oninput=()=>$('submit').disabled=!$('key').value.trim()
 $('key').onkeydown=e=>{if(e.key==='Enter')attach()}
 $('submit').onclick=attach
 window.addEventListener('pagehide',()=>stop())
 window.addEventListener('offline',()=>{if(socket)stop('網路已中斷。')})
 function receive(m){
  if(m.event==='error'){
   const messages={1000:'請確認使用的是有效的富果行情金鑰。',1001:'超過方案的訂閱上限，請檢查其他行情連線。'}
   stop(messages[m.code]||'富果暫時無法提供報價，請稍後再試。');return
  }
  if(m.event==='authenticated'&&!authorized){authorized=true;put('connect','中斷連線');clearData();sync();return}
  if(!authorized)return
  const d=m.data
  if(m.event==='subscribed'||m.event==='unsubscribed'){
   for(const a of Array.isArray(d)?d:[d]){
    const v=channels.get(a.channel);if(!v||a.symbol!==v.symbol)continue
    if(m.event==='subscribed')v.id=a.id
    else if(v.leaving&&v.id===a.id)channels.delete(a.channel)
   }
   sync();return
  }
  if(!['snapshot','data'].includes(m.event)||!d||d.symbol!==s)return
  const v=channels.get(m.channel)
  if(!v||v.leaving||v.symbol!==s||(v.id&&m.id!==v.id))return
  if(m.channel==='aggregates'){
   const t=micros(d.lastUpdated)||micros(d.closeTime)||micros(d.lastTrade?.time)||micros(d.total?.time)
   const dt=t?iso(t).slice(0,10):d.date
   if(!t&&(pos(d.closePrice)||pos(d.lastTrade?.price)||pos(d.lastPrice)))return
   if(!/^\d{4}-\d\d-\d\d$/.test(dt)||dt<day||dt>iso(Date.now()).slice(0,10))return
   if(day&&day<dt)clearData()
   if(ag&&(t<lastTick||t===lastTick&&(m.event==='snapshot'||d.serial<ag.serial)))return
   day=dt;lastTick=t;if(!ag||ag.referencePrice!==d.referencePrice)chartDirty=true
   ag=d
  }else if(m.channel==='candles'){
   for(const a of Array.isArray(d.data)?d.data:[d]){
    if(!a||!pos(a.close)||typeof a.date!=='string'||!/(Z|[+-]\d\d:\d\d)$/.test(a.date))continue
    const t=Date.parse(a.date)
    if(!pos(t)||t>Date.now()+60000)continue
    const dt=iso(t).slice(0,10)
    if(dt<day)continue
    if(day&&dt>day)clearData()
    day=dt
    const minute=Math.floor((t+28800000)/60000)%1440
    if(minute<540||minute>810)continue
    const old=bars.get(minute)
    if(old&&(m.event==='snapshot'||old.volume>a.volume))continue
    bars.set(minute,{minute,close:a.close,volume:a.volume});chartDirty=true
   }
  }
  queuePaint()
 }
 let nextPaint
 function queuePaint(){
  if(nextPaint)return
  nextPaint=setTimeout(()=>{nextPaint=null;paint()},160)
 }
 function paint(){
  $('live').hidden=!authorized;$('setup').hidden=!!socket;$('welcome').hidden=authorized
  $('depth').hidden=true
  if(!authorized){window.renderTape($('tape'),[],null,false);put('state',socket?'連線中…':'公開看盤');$('state').className='';return}
  const a=ag||{},now=Date.now(),idx=s.startsWith('IX'),outdated=day&&day<iso(now).slice(0,10)
  const close=pos(a.closePrice)?a.closePrice:(pos(a.lastTrade?.price)?a.lastTrade.price:(!a.isTrial&&pos(a.lastPrice)?a.lastPrice:undefined))
  const ref=a.referencePrice||a.previousClose,move=delta(close,ref)
  const time=micros(a.closeTime)||micros(a.lastTrade?.time)||lastTick
  const quiet=time&&now-time>90000
  const t=iso(now).slice(11,16)
  const st=outdated?'前次行情':a.tradingHalt?.isHalted?'暫停交易':a.isDelayedOpen?'延後開盤':a.isDelayedClose?'延後收盤':a.isTrial?'試撮中':a.isClose?'已收盤':!ag?(now-selectedAt>13000?'暫無報價':'等待報價'):!pos(close)?'尚無成交':quiet||!time||t<'09:00'||t>='13:30'?'最近報價':'即時行情'
  put('state',st);$('state').className=st==='即時行情'?'active':''
  put('price',fmt(close));$('numbers').className='numbers '+dir(move)
  const sign=move>0?'+':''
  put('diff',move==null?'':sign+fmt(move)+'  ('+sign+fmt(100*move/ref)+'%)')
  put('stamp',(pos(close)?(idx?'指數 ':'成交 '):'')+(time?iso(time).slice(0,19).replace('T',' '):day)+(a.isTrial&&pos(a.lastTrial?.price)?'　試撮 '+fmt(a.lastTrial.price):'')+' · 富果')
  const metrics=$('metrics');metrics.replaceChildren()
  for(const [k,v] of [['開盤',a.openPrice],['最高',a.highPrice],['最低',a.lowPrice],['參考',ref],[idx?'金額（億）':'總量（張）',idx?a.total?.tradeValue/1e8:a.total?.tradeVolume]]){
   const n=add(metrics,'div','');add(n,'small',k)
   const vol=k.includes('（');add(n,'b',!vol&&!pos(v)?'—':fmt(v,vol&&!idx?0:2),vol?'':dir(delta(v,ref)))
  }
  if(chartDirty){window.renderTape($('tape'),[...bars.values()].sort((a,b)=>a.minute-b.minute),ref,idx);chartDirty=false}
  if(!idx&&!outdated&&ag){
   $('depth').hidden=false
   const x=$('book');x.replaceChildren()
   for(const k of ['買量','買價','賣價','賣量'])add(x,'small',k)
   for(let i=0;i<5;i++){
    const b=a.bids?.[i],c=a.asks?.[i]
    add(x,'span',fmt(b?.size,0));for(const y of [b,c])add(x,'b',y?.price===0?'市價':fmt(y?.price),dir(delta(y?.price,ref)));add(x,'span',fmt(c?.size,0))
   }
  }
 }
 function check(){
  if(!socket)return
  const now=Date.now()
  if(!authorized&&now-subStart>15000||now-lastMessage>68000||[...channels.values()].some(v=>(!v.id||v.leaving)&&now-v.begin>18000)){
   stop('行情連線逾時，請重新連接。');return
  }
  if(authorized&&!document.hidden)paint()
 }
 setInterval(check,5000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)check()})
 let initial=location.hash.slice(1).toUpperCase()
 window.addEventListener('hashchange',()=>{
  initial=location.hash.slice(1).toUpperCase()||'IX0001'
  if(book.has(initial))select(initial)
  else if(loadDone)warn('清單內沒有這個代號，請用名稱或代號搜尋。')
 })
 select(book.has(initial)?initial:'IX0001')
 fetch('symbols.json?v=826',{credentials:'omit',redirect:'error'}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(({symbols,listed,otc})=>{
  for(const [k,name,market] of symbols)if(valid(k)&&typeof name==='string'&&['tse','otc'].includes(market))book.set(k,[k,name,market])
  loadDone=true
  const asDate=d=>String(+String(d).slice(0,3)+1911)+'/'+String(d).slice(-4,-2)+'/'+String(d).slice(-2)
  put('asof',listed===otc?asDate(listed):asDate(listed)+'、'+asDate(otc))
  if(initial&&!book.has(initial))warn('清單內沒有這個代號，目前顯示加權指數。')
  if(!socket&&s==='IX0001'&&book.has(initial)&&!$('search').value)select(initial)
  else pins()
  if($('search').value)search()
 }).catch(()=>{loadDone=true;warn('股票清單載入失敗，請重新整理。')})
})()
