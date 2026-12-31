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
  for(const [k,name] of index){const b=add($('tabs'),'button',name);b.onclick=()=>select(k);b.setAttribute('aria-pressed',String(!follow&&k===s))}
  syncTabs()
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
  initial=k
  $('connect').disabled=false
  if($('warn').textContent==='讀取股票代號中…')warn('')
  if(loadDone&&$('warn').textContent.startsWith('清單內'))warn('')
  const changed=s!==k||follow;follow=false
  s=k;const [,name,venue]=book.get(s)
  $('search').value='';$('results').hidden=true;$('search').blur()
  put('name',name);put('code',s.startsWith('IX')?'':s)
  put('exchange',s.startsWith('IX')?'台股 · 指數':venue==='tse'?'上市 · 整股':'上櫃 · 整股')
  history.replaceState(null,'',location.pathname+'#'+s)
  refLink();pins()
  if(changed){clearData();if(authorized)sync()}else paint()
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
 const trackKey='TRACK'
 let follow=false,snapshot=null,lastList='',generation=0,activeMark='',loaded=false
 const trades=new Map(),I=window.M8Insight
 const have=()=>snapshot?.items?.length>0
 function selectGroup(){
  follow=true;initial=trackKey
  $('connect').disabled=false
  if($('warn').textContent==='讀取股票代號中…')warn('')
  history.replaceState(null,'',location.pathname+'#track')
  $('search').value='';$('results').hidden=true;$('search').blur()
  pins();clearData();if(authorized)sync();window.scrollTo(0,0)
 }
 function saveChanged(next){
  const was=JSON.stringify(snapshot)
  snapshot=next
  if(was!==JSON.stringify(next)){
   trades.clear()
   if(authorized&&ag)trades.set(s,ag)
   lastList=''
  }
  loaded=true; pins();paint()
  if(authorized)sync()
 }
 async function updateList(){
  const i=++generation
  const v=await window.M8Track?.load().catch(()=>null)
  if(i===generation)saveChanged(v||null)
 }
 function forgetList(){
  generation++;saveChanged(null);put('dayBox','')
 }
 addEventListener('m8trackchange',e=>e.detail==='clear'?forgetList():updateList())
 addEventListener('pageshow',e=>{if(e.persisted)updateList()})
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)updateList()})
 function block(parent,label,val,style=''){
  const n=add(parent,'div','')
  add(n,'small',label);add(n,'b',val,style)
 }
 function syncTabs(){
  const n=add($('tabs'),'button','推薦追蹤')
  n.setAttribute('aria-pressed',String(follow));n.id='track';n.onclick=selectGroup
 }
 function showGroup(){
  const el=$('followList')
  const time=Date.now()
  const dateText=I.ds(snapshot?.date)
  const count=snapshot?.items.length||0
  const before=dayDiff(time)<0, stale=dayDiff(time)>0
  put('followTitle',snapshot?dateText+' 推薦 · '+count+' 檔':'推薦追蹤')
  put('followState',have()?(authorized?'富果 · 整股':'盤後名單'):'')
  const end=$('followFoot')
  const key=JSON.stringify(snapshot)
  if(key!==lastList||!el.children.length&&count){
   lastList=key;el.replaceChildren()
   for(const p of snapshot?.items||[]){
    const n=add(el,'button','','pick')
    n.dataset.ticker=p.s
    const a=add(n,'div','','stock-name')
    add(a,'b',p.name);add(a,'small',p.s)
    const z=add(n,'div','','stock-price');add(z,'b','');add(z,'span','')
    const y=add(n,'div','','levels')
    add(y,'small','收 '+fmt(p.c)+'　箱頂 '+fmt(p.high)+'　防守 '+fmt(p.low))
    add(y,'em','')
    add(n,'small','','pickStamp')
    n.onclick=()=>select(p.s)
    if(loadDone&&!book.has(p.s))n.disabled=true
   }
  }
  end.replaceChildren()
  if(!snapshot||!count){
   add(end,'p',snapshot?'當天已完整掃描，沒有入選股票。':loaded?'到盤後分析完成一次配對掃描，即可在此追蹤。':'讀取裝置名單中…')
   const link=add(end,'a',snapshot?'查看盤後分析 ›':'前往盤後分析 ›');link.href='../'
   return
  }
  const seen=[]
  snapshot.items.forEach((p,i)=>{
   const n=el.children[i],a=trades.get(p.s)
   const z=n.querySelector('.stock-price'),msg=n.querySelector('em')
   const q=I.daily(snapshot,p,a,time)
   const visible=authorized&&q.ready
   z.hidden=!visible
   z.firstChild.textContent=visible?fmt(q.price):''
   z.lastChild.textContent=visible&&q.basis?I.signed(q.ret):''
   z.className='stock-price '+I.cls(q.ret)
   msg.textContent=authorized?q.label:(before?'待開盤':stale?'歷史名單':'看走勢 ›')
   msg.className=q.basis?(q.price>p.high?'up':q.price<p.high?'down':''):''
   n.lastChild.textContent=visible?q.stamp+(q.basis?(q.final?' 收盤':' 最近成交'):' · 僅供對照'):''
   if(q.basis)seen.push(q)
  })
  if(stale){
   add(end,'p','此名單的下一交易日為 '+I.ds(snapshot.next)+'，請更新盤後掃描。')
   const link=add(end,'a','回首頁更新 ›');link.href='../'
  }else if(before)add(end,'p','下一交易日 '+I.ds(snapshot.next)+' 開始比較。')
  else if(authorized){
   const n=add(end,'div','','trackResult')
   block(n,'有效報價',seen.length+' / '+count)
   block(n,'守在箱頂上',seen.length?seen.filter(q=>q.label==='站上日箱頂').length+' 檔':'—')
   const avg=seen.length?seen.reduce((a,x)=>a+x.ret,0)/seen.length:null
   block(n,'平均漲跌',I.signed(avg),I.cls(avg))
   add(end,'small','與推薦日收盤比較，未扣費。試撮、停牌、過期或參考價不符不列入。')
  }else add(end,'p','連接富果可同時看 '+count+' 檔報價。點選個股查看分時與五檔。')
 }
 function dayDiff(t){return snapshot?I.day(t)-snapshot.next:0}
 function showDaily(){
  const p=snapshot?.items?.find(x=>x.s===s),el=$('dayBox')
  el.hidden=!p
  if(!p){el.replaceChildren();return}
  const d=I.daily(snapshot,p,ag,Date.now())
  const title=I.ds(snapshot.date)+' 日 K · '+(authorized?d.label:'推薦收盤 '+fmt(p.c))
  if(el.dataset.last===title+p.s+JSON.stringify(p)&&el.children.length)return
  el.dataset.last=title+p.s+JSON.stringify(p);el.replaceChildren()
  const head=add(el,'div','','head')
  add(head,'b',title)
  const n=add(head,'button','全部追蹤 ›');n.onclick=selectGroup
  const line=add(el,'div','','dayLine')
  add(line,'span','箱頂 '+fmt(p.high));add(line,'span','日線防守 '+fmt(p.low))
  const time=add(el,'small','低點 '+I.ds(p.lowOn)+' · '+I.ds(p.lowConfirm)+' 確認')
  if(d.basis&&d.price<p.low&&!d.final)time.textContent='盤中警示，日線須等收盤確認。'
 }
 function showAnalysis({a,idx,now}){
  const out=$('readout'),m=$('marks')
  const rows=[...bars.values()].sort((a,b)=>a.minute-b.minute)
  const r=I.read({a,idx,rows,now,session:day})
  out.hidden=false
  const overlay=r.overlay
  const stamp=JSON.stringify([r.headline,r.desc,r.short,overlay,r.r.highConfirm,r.r.lowConfirm,idx])
  if(stamp!==out.dataset.stamp){
   out.dataset.stamp=stamp;out.replaceChildren();m.replaceChildren()
   const u=add(out,'div','','call')
   const tag=add(u,'b',r.headline,r.level||'goldText');tag.setAttribute('role','status')
   if(r.desc)add(u,'small',r.desc)
   const stats=add(out,'div','','mini')
   if(!idx&&(overlay.high||overlay.low)){
    block(stats,'5 分箱頂',fmt(overlay.high),'goldText')
    block(stats,'5 分防守',fmt(overlay.low),'sky')
   }
   for(const t of r.short)block(stats,...t)
   if(!idx&&(overlay.high||overlay.low)){
    const labels=[]
    if(overlay.high)labels.push('高 '+I.clock(r.r.highOn)+' → '+I.clock(r.r.highConfirm)+' 確認')
    if(overlay.low)labels.push('低 '+I.clock(r.r.lowOn)+' → '+I.clock(r.r.lowConfirm)+' 確認')
    add(out,'small',labels.join('　'),'moment')
   }
   for(const mark of r.marks.slice(-3).reverse()){
    const n=add(m,'span','')
    add(n,'small',I.clock(mark.minute)+' ')
    add(n,'b',({up:'突破',back:'回箱',down:'破前低'})[mark.kind]+' '+fmt(mark.price),mark.kind==='up'?'up':'down')
    add(n,'small',' ／ '+(mark.kind==='down'?'前低 ':'箱頂 ')+fmt(mark.line))
   }
   m.hidden=!m.childElementCount
   put('guide',(idx?'高於參考價且位於日內區間上方 35% 為偏強，低於參考價且位於下方 35% 為偏弱。只反映此指數。':'5 分 K 以完整收棒判斷。高低平台取最後一根，右側再等兩根確認。跌回箱內先觀察，收破最新確認低點才是防守警示。日線價位另列。')+' 最近完整 5 分鐘相對前一根漲跌達 1% 提示急漲跌。成交量或金額與前五根平均比較，至少兩倍標示放大。缺資料就不判讀。')
  }
  const view={...overlay,highConfirm:r.r.highConfirm,lowConfirm:r.r.lowConfirm,marks:r.marks.map(q=>({...q,plotMinute:q.minute===810?810:q.minute-1}))}
  const hash=JSON.stringify(view)
  if(chartDirty||hash!==activeMark){
   window.renderTape($('tape'),rows,a.referencePrice||a.previousClose,idx,view);activeMark=hash;chartDirty=false
  }
 }
 const channels=new Map(),ids=['aggregates','candles']
 function clearData(){
  activeMark='';$('readout').dataset.stamp='';$('readout').replaceChildren();$('marks').replaceChildren();$('book').replaceChildren();$('dayBox').replaceChildren();$('tape').replaceChildren()
  ag=null;bars.clear();day='';lastTick=0;chartDirty=true;selectedAt=Date.now();paint()
 }
 function stop(error=''){
  const x=socket;socket=null;authorized=false;channels.clear();trades.clear()
  if(x){x.onmessage=x.onerror=x.onopen=x.onclose=null;x.close()}
  $('key').value='';$('submit').disabled=true
  put('connect','連接行情');clearData();warn(error)
 }
 function sync(){
  if(!authorized)return
  const now=Date.now(),wanted=new Map()
  if(follow){
   for(const p of snapshot?.items||[])wanted.set('aggregates/'+p.s,{symbol:p.s,channel:'aggregates'})
  }else{
   for(const channel of ids)wanted.set(channel+'/'+s,{channel,symbol:s})
  }
  if(wanted.size>5){stop('訂閱超過五檔，請重做盤後掃描。');return}
  for(const [c,v] of channels){
   if(!wanted.has(c)&&v.id&&!v.leaving){
    v.leaving=true;v.begin=now
    socket.send(JSON.stringify({event:'unsubscribe',data:{id:v.id}}))
   }
  }
  if([...channels].some(([k,v])=>!wanted.has(k)||v.leaving))return
  for(const [k,z] of wanted)if(!channels.has(k)){
   const {symbol,channel}=z
   if(channel==='aggregates')trades.delete(symbol)
   channels.set(k,{symbol,id:null,begin:now,leaving:false})
   socket.send(JSON.stringify({event:'subscribe',data:{channel,symbol}}))
  }
  for(const k of trades.keys())if(!wanted.has('aggregates/'+k))trades.delete(k)
  if(!follow&&!ag&&trades.has(s)){
   ag=trades.get(s);lastTick=micros(ag.lastUpdated)||micros(ag.closeTime)||0
   if(lastTick)day=iso(lastTick).slice(0,10)
   queuePaint()
  }
 }
 const limitText='已達行情連線上限，請先中斷其他分頁或裝置的行情連線，再重新連接。'
 function attach(){
  if(!$('key').value.trim()||socket)return
  let secret=$('key').value.trim()
  $('key').value='';$('submit').disabled=true;$('dialog').close()
  warn('');lastMessage=subStart=Date.now();put('state','連線中…');put('connect','取消連線')
  try{
   const ws=socket=new WebSocket('wss://api.fugle.tw/marketdata/v1.0/stock/streaming')
   ws.onopen=()=>{if(ws!==socket)return;ws.send(JSON.stringify({event:'auth',data:{apikey:secret}}));secret=''}
   ws.onclose=e=>{if(ws===socket)stop(e.code===1013?limitText:'連線中斷，請檢查網路後再連接。')}
   ws.onerror=()=>{setTimeout(()=>{if(ws===socket)stop('連線中斷，請檢查網路後再連接。')},500)}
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
 window.addEventListener('pagehide',()=>{stop();forgetList()})
 window.addEventListener('offline',()=>{if(socket)stop('網路已中斷。')})
 function receive(m){
  if(m.event==='error'){
   if(m.code===1003&&m.data?.message==='Maximum number of connections reached'){stop(limitText);return}
   const messages={1000:'請確認使用的是有效的富果行情金鑰。',1001:'超過方案的訂閱上限，請檢查其他行情連線。'}
   stop(messages[m.code]||'富果暫時無法提供報價，請稍後再試。');return
  }
  if(m.event==='authenticated'&&!authorized){authorized=true;put('connect','中斷連線');clearData();sync();return}
  if(!authorized)return
  let d=m.data
  if(m.event==='subscribed'||m.event==='unsubscribed'){
   for(const a of Array.isArray(d)?d:[d]){
    const k=a.channel+'/'+a.symbol,v=channels.get(k);if(!v||a.symbol!==v.symbol)continue
    if(m.event==='subscribed'&&!v.leaving)v.id=a.id
    else if(v.leaving&&v.id===a.id)channels.delete(k)
   }
   sync();return
  }
  if(!['snapshot','data'].includes(m.event)||!d||!valid(d.symbol)||(!follow&&d.symbol!==s))return
  const v=channels.get(m.channel+'/'+d.symbol)
  if(!v||v.leaving||v.symbol!==d.symbol||(v.id&&m.id!==v.id))return
  if(m.channel==='aggregates'){
   const t=micros(d.lastUpdated)||micros(d.closeTime)||micros(d.lastTrade?.time)||micros(d.total?.time)
   const dt=t?iso(t).slice(0,10):d.date
   if(!t&&(pos(d.closePrice)||pos(d.lastTrade?.price)||pos(d.lastPrice)))return
   if(!/^\d{4}-\d\d-\d\d$/.test(dt)||(!follow&&dt<day)||dt>iso(Date.now()).slice(0,10))return
   if(!I.sessionOpen(Number(dt.replaceAll('-',''))))return
   const prev=trades.get(d.symbol),stamp=micros(prev?.lastUpdated)||micros(prev?.closeTime)||micros(prev?.lastTrade?.time)||micros(prev?.total?.time)||0
   if(prev&&(t<stamp||t===stamp&&(m.event==='snapshot'||d.serial<prev.serial)))return
   // 到達順序、總表更新時間與個股成交時間是三件不同的事。
   const now=Date.now(),old=I.status(prev,now),latest=I.status(d,now)
   if(old.ready&&old.timeDay===Number(dt.replaceAll('-',''))){
    const lost=!latest.ready||latest.tradeMicros<old.tradeMicros||latest.tradeMicros===old.tradeMicros&&(m.event==='snapshot'||d.serial<prev.serial)
    if(lost&&m.event==='snapshot')return
    if(lost){
     d={...d,closePrice:old.price,closeTime:old.tradeMicros,lastTrade:prev.lastTrade,total:prev.total,referencePrice:prev.referencePrice,previousClose:prev.previousClose}
    }
   }
   trades.set(d.symbol,d)
   if(follow){queuePaint();return}
   if(day&&day<dt)clearData()
   if(ag&&(t<lastTick||t===lastTick&&(m.event==='snapshot'||d.serial<ag.serial)))return
   day=dt;lastTick=t;if(!ag||ag.referencePrice!==d.referencePrice)chartDirty=true
   ag=d
  }else if(m.channel==='candles'){
   for(const a of Array.isArray(d.data)?d.data:[d]){
    if(!a||!pos(a.close)||typeof a.date!=='string'||!/(Z|[+-]\d\d:\d\d)$/.test(a.date))continue
    const t=Date.parse(a.date)
    if(!pos(t)||t>Date.now())continue
    const dt=iso(t).slice(0,10)
    if(dt<day||!I.sessionOpen(I.day(t)))continue
    if(day&&dt>day)clearData()
    day=dt
    const minute=Math.floor((t+28800000)/60000)%1440
    if(minute<540||minute>810)continue
    const old=bars.get(minute)
    if(old&&(m.event==='snapshot'||old.volume>a.volume))continue
    bars.set(minute,{minute,open:a.open,high:a.high,low:a.low,close:a.close,volume:a.volume,isIndex:s.startsWith('IX')});chartDirty=true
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
  if(!loadDone&&initial&&initial!==trackKey&&!book.has(initial))return
  $('follow').hidden=!follow;$('hero').hidden=follow
  $('depth').hidden=true
  if(!follow){$('followList').replaceChildren();$('followFoot').replaceChildren();lastList=''}
  if(follow){$('setup').hidden=!!socket||!have();showGroup();return}
  showDaily()
  $('live').hidden=!authorized;$('setup').hidden=!!socket;$('welcome').hidden=authorized
  $('depth').hidden=true
  if(!authorized){window.renderTape($('tape'),[],null,false);put('state',socket?'連線中…':'公開看盤');$('state').className='';return}
  const a=ag||{},now=Date.now(),idx=s.startsWith('IX'),outdated=day&&day<iso(now).slice(0,10)
  const state=I.status(a,now),close=state.price
  const ref=a.referencePrice||a.previousClose,move=delta(close,ref)
  const time=state.ready?state.time:0
  const quiet=time&&now-time>=90000
  const t=iso(now).slice(11,16)
  const st=!I.sessionOpen(I.day(now))?'休市':outdated?'前次行情':a.tradingHalt?.isHalted?'暫停交易':a.isDelayedOpen?'延後開盤':a.isDelayedClose?'延後收盤':a.isTrial?'試撮中':state.final?'已收盤':!ag?(now-selectedAt>13000?'暫無報價':'等待報價'):!pos(close)?'尚無成交':quiet||!time||t<'09:00'||t>='13:30'?'最近報價':'即時行情'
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
  showAnalysis({a,idx,now})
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
 let initial=''
 function navigate(){
  const key=location.hash.slice(1).toUpperCase()||'IX0001'
  if(key===trackKey){selectGroup();return}
  if(book.has(key)){select(key);return}
  if(loadDone){
   select('IX0001')
   warn('清單內沒有這個代號，目前顯示加權指數。')
   return
  }
  // 代號表尚未就緒時保留原網址，避免用預設指數取代深層連結。
  initial=key
  $('connect').disabled=true
  $('hero').hidden=true
  $('setup').hidden=true
  $('follow').hidden=true
  warn('讀取股票代號中…')
  pins()
 }
 window.addEventListener('hashchange',navigate)
 navigate()
 updateList()
 fetch('symbols.json?v=826',{credentials:'omit',redirect:'error'}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(({symbols,listed,otc})=>{
  for(const [k,name,market] of symbols)if(valid(k)&&typeof name==='string'&&['tse','otc'].includes(market))book.set(k,[k,name,market])
  loadDone=true
  const asDate=d=>String(+String(d).slice(0,3)+1911)+'/'+String(d).slice(-4,-2)+'/'+String(d).slice(-2)
  put('asof',listed===otc?asDate(listed):asDate(listed)+'、'+asDate(otc))
  if(initial!==trackKey&&s!==initial)navigate()
  else pins()
  if(follow){lastList='';paint()}
  if($('search').value)search()
 }).catch(()=>{loadDone=true;if(!follow&&!book.has(initial))select('IX0001');warn('股票清單載入失敗，請重新整理。')})
})()
