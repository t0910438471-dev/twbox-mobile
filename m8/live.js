// M8.30 一個頁面只使用一條連線。僅在富果驗證成功後儲存於目前的網頁環境。
;(()=>{
'use strict'
const $=id=>document.getElementById(id),I=window.M8Insight,V=window.M8Vault
const good=x=>Number.isFinite(x)&&x>0
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const num=(n,d=2)=>Number.isFinite(n)?n.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}):'—'
const sign=n=>Number.isFinite(n)?(n>0?'+':'')+num(n):'—'
const tone=n=>n>0?'lRed':n<0?'lGreen':''
const dayAt=t=>new Date(t+28800000).toISOString().slice(0,10)
const stamp=d=>d?String(d).slice(4,6)+'/'+String(d).slice(-2):''
const messages={stale:'行情暫停更新，正在重新連線。',auth:'行情驗證未通過，請檢查原金鑰是否有效。',limit:'連線或訂閱已滿，請關閉其他行情分頁或裝置，再試一次。',offline:'行情連線中斷，等待重新連線。',timeout:'富果回應逾時，等待重新連線。',format:'行情資料未通過檢查，已停止判讀。',storage:'此環境無法儲存授權，請使用一般瀏覽模式並允許網站資料。',busy:'另一個 M8 分頁正在看盤。請回到該分頁，或先關閉後重連。'}
let host,spec={},feed,revision=0,registered=false,state='checking',error='',pack=null,delay,release,edit=false,writes=Promise.resolve(),working=false
let retries=0,activeSymbol='',tab='live',chartTag='',closed=false,comm,above=false
const popup=document.createElement('dialog')
popup.id='liveSettings'
popup.setAttribute('aria-labelledby','liveTitle')
document.body.append(popup)
const sanitize=()=>{const input=$('liveKey');if(input)input.value=''}
function leave(){
 sanitize()
 if(edit&&state==='connecting'&&!working){stop();state=registered?'paused':'blank';edit=false;paint()}
 popup.close();popup.replaceChildren()
}
popup.oncancel=e=>{e.preventDefault();if(!working)leave()}
function showSettings(){
 if(working||registered&&error!=='auth'&&error!=='storage')return
 sanitize()

 popup.innerHTML='<header><strong id="liveTitle">啟用即時行情</strong><button type="button" id="liveDone" aria-label="關閉">×</button></header>'+
  '<p class="lLabel">富果行情　·　基本方案</p><p id="liveMessage" role="status"></p>'+
  '<section><p>已有行情金鑰可直接沿用。<a target="_blank" rel="noopener noreferrer" href="https://developer.fugle.tw/account/keys">查看我的金鑰 ↗</a></p>'+
   '<label for="liveKey">富果行情 API 金鑰</label><input type="password" id="liveKey" maxlength="2048" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" placeholder="在這裡貼上一次">'+
   '<button type="button" id="liveSave" class="lPrimary" disabled>驗證並儲存在此裝置</button></section>'+
  '<small>金鑰在此瀏覽器或主畫面 App 加密保存，僅送富果驗證。訂閱時會傳送標的代號。僅限本人在可信裝置使用。</small>'+
  '<details><summary>曾經授權過？</summary><small>M8 裝置配對和行情授權分開。舊版行情只在當次連線有效。若用 iPhone 主畫面圖示，請從該圖示完成設定。不同瀏覽器、清除網站資料或撤銷金鑰後可能需重新設定。</small></details>'
 if(!popup.open)popup.showModal()
 $('liveDone').onclick=leave
 {
  const key=$('liveKey'),save=$('liveSave')
  key.oninput=()=>{save.disabled=!key.value.trim()||working||state==='connecting'}
  key.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();save.click()}}
  save.onclick=()=>{
   let raw=key.value.trim()
   sanitize();save.disabled=true
   if(!/^[\x21-\x7e]{8,2048}$/.test(raw)||/^(?:https?:|#pair=)/i.test(raw)){
    $('liveMessage').textContent='請只貼上完整的富果行情金鑰。';return
   }
   start(raw);raw=''
  }
 }

 message()
}
function busy(flag){
 working=flag
 if(popup.open)for(const n of popup.querySelectorAll('button,input'))n.disabled=flag||n.id==='liveSave'&&!$('liveKey')?.value.trim()
}
function message(){
 const msg=$('liveMessage')
 if(!msg)return
 msg.textContent=working?'處理中…':error?messages[error]:state==='connecting'?'正在驗證…':state==='ready'&&registered?'此裝置已授權，下次開啟會自動連線。':registered?'已儲存行情授權。':'此環境尚未保存行情授權。'
 if($('liveKey'))$('liveKey').disabled=state==='connecting'||working
}
function stop(){
 ++revision;clearTimeout(delay);delay=null
 const f=feed;feed=null
 if(f)try{f.close()}catch{}
 if(release){release();release=null}
 pack=null;above=false;chartTag=''
}
function enqueue(t){
 clearTimeout(delay)
 delay=setTimeout(()=>{
  delay=null
  if(document.hidden||closed||feed||edit)return
  if(working){enqueue(1200);return}
  start()
 },t)
}
function failure(code){
 const user=edit
 stop();edit=false;state='blocked';error=messages[code]?code:'offline'
 if(!user&&registered&&['offline','timeout','stale'].includes(error)&&!document.hidden&&!closed){
   const times=error==='stale'?[5000,30000,60000,180000,300000]:[5000,12000,30000,60000,120000]
   enqueue(times[Math.min(retries++,times.length-1)])
 }
 paint()
}
function select(){
 const target=spec.group?.length?null:spec.s
 if(feed)feed.select(target,spec.group?.map(x=>x.s)||[])
}
function start(raw=''){
 if(working||document.hidden||closed||self!==top||!spec.s)return
 stop()
 const id=revision
 edit=!!raw;error='';state=edit?'connecting':'checking';paint()
 const run=async()=>{
  if(id!==revision)return
  let secret=raw
  raw=''
  try{
   if(!secret){
    secret=await V.read()
    if(id!==revision)return
    registered=!!secret
    if(!registered){state='blank';paint();return}
   }
   if(!window.M8Feed||!I||!V){failure('format');return}
   state='connecting';paint()
   const open=()=>{
    if(id!==revision||document.hidden||closed)return
    feed=window.M8Feed.make({
     onAuth:async()=>{
      if(id!==revision||state!=='connecting')return
      state='ready';if(edit)retries=0;error=''
      if(edit){
       busy(true);message()
       try{
        const pending=secret;secret=''
        await (writes=writes.catch(()=>{}).then(()=>V.save(pending)))
        registered=true;comm?.postMessage('save')
        if(id===revision){edit=false;leave()}
       }catch{
        if(id===revision){error='storage';edit=false}
       }finally{busy(false)}
      }
      secret='';paint()
      if(id===revision&&state==='ready')window.dispatchEvent(new Event('m8-day-ready'))
     },
     onFail:code=>{secret='';if(id===revision)failure(code)},
     onUpdate:data=>{
      if(id!==revision||state!=='ready')return
      if(spec.group?.length?data.symbol!=null:data.symbol!==spec.s)return
      // 收到當日有效行情才重置退避。驗證成功與心跳都不能證明個股有新資料。
      const now=Date.now(),q=I.status(data.a,now)
      if(spec.group?.length?[...data.quotes.values()].some(v=>I.status(v,now).ok):
         q.ok&&(data.rows.at(-1)?.minute>=Math.floor((now+28800000)/60000)%1440-1))retries=0
      pack=data;paint()
     }
    })
    select()
    feed.connect(secret)
    if(!edit)secret=''
   }
   if(navigator.locks?.request){
    await navigator.locks.request('m8-personal-quotes-1',{ifAvailable:true},async lock=>{
     if(id!==revision)return
     if(!lock){failure('busy');return}
     const held=new Promise(r=>{release=r})
     open()
     await held
    })
   }else open()
  }catch{if(id===revision)failure(state==='checking'?'storage':'offline')}
 }
 run()
}
function sleep(){
 closed=true
 sanitize();stop();edit=false;state='paused';paint()
}
function wake(){
 if(document.hidden)return
 closed=false
 if(feed||working||state==='connecting'||state==='checking')return
 if(!['auth','storage','format'].includes(error))enqueue(1300);else{state='blocked';paint()}
}
addEventListener('pagehide',sleep)
addEventListener('pageshow',e=>{if(e.persisted)wake()})
document.addEventListener('visibilitychange',()=>document.hidden?sleep():wake())
addEventListener('offline',()=>{if(feed)failure('offline')})
addEventListener('online',wake)
try{
 comm=new BroadcastChannel('m8-personal-quote-events')
 comm.onmessage=({data})=>{
  if(data!=='clear'&&data!=='save')return
  stop();edit=false;registered=data==='save';error='';state=registered?'paused':'blank'
  if(popup.open)leave()
  paint();if(registered&&!document.hidden)enqueue(1500)
 }
}catch{}
const pill=(k,n,t='')=>'<span><small>'+k+'</small><b class="'+t+'">'+n+'</b></span>'

// 狀態列僅記住當頁、當天、同一檔的最後有效時標，重連期間不重播舊價格。
let lastSeen=null
function stockHealth(root,{now,day,inGroup,idx,q,a,insight,allowed}){
 const panel=root.querySelector('.liveHealth')
 panel.hidden=inGroup
 root.classList.toggle('lStock',!panel.hidden&&!idx)
 root.classList.toggle('lIndex',!panel.hidden&&idx)
 const type=idx?'大盤':'個股',label=idx?'最後更新':'最後成交'
 if(panel.getAttribute('aria-label')!==type+'行情狀態'||panel.querySelector('.lTradeAt').previousElementSibling.textContent!==label){
   panel.setAttribute('aria-label',type+'行情狀態')
   panel.querySelector('.lTradeAt').previousElementSibling.textContent=label
 }
 if(panel.hidden){lastSeen=null;return}
 if(!lastSeen||lastSeen.day!==day||lastSeen.s!==spec.s||state==='blank'){
  lastSeen={day,s:spec.s,trade:0,bar:0}
 }
 const seen=lastSeen
 const trial=a.isTrial||a.isDelayedOpen||a.isDelayedClose
 const halt=a.tradingHalt?.isHalted
 if(allowed&&!trial&&!halt)seen.trade=Math.max(seen.trade,q.time)
 const latest=insight?.r?.last?.minute||0
 if(!trial&&!halt&&latest)seen.bar=Math.max(seen.bar,latest)
 const open=I.sessionOpen(day),m=Math.floor((now+28800000)/60000)%1440
 const retry=state==='blocked'&&delay!=null
 const connected=state==='ready'
 const link=connected?'已連線':state==='blank'?'未啟用':retry?'重連中':
  state==='paused'?'已暫停':state==='connecting'||state==='checking'?(retries?'重連中':'連線中'):
  error==='auth'?'驗證失敗':error==='busy'?'分頁占用':error==='limit'?'連線已滿':'未連線'
 const text=(k,v)=>{const n=panel.querySelector(k);if(n.textContent!==v)n.textContent=v}
 text('.lLinkState',link)
 text('.lTradeAt',seen.trade?new Date(seen.trade+28800000).toISOString().slice(11,19):'—')
 text('.lBarAt',seen.bar?I.clock(seen.bar):'—')
 const validBar=!!(latest&&latest>=seen.bar&&insight?.fresh)
 const validTrade=allowed&&q.ok&&q.time>=seen.trade
 const tone=connected?'ok':state==='blank'||state==='paused'?'off':'wait'
 panel.dataset.link=tone
 panel.dataset.trade=validTrade?'ok':seen.trade?'wait':'off'
 panel.dataset.bar=validBar&&validTrade?'ok':seen.bar?'wait':'off'
 let info=''
 if(retry)info=error==='stale'?'行情停更 · 自動重連':error==='timeout'?'連線逾時 · 自動重連':'連線中斷 · 自動重連'
 if(connected){
  if(!open)info='休市'
  else if(halt)info='暫停交易'
  else if(trial)info='試撮中'
  else if(q.final)info=validBar?'已收盤':'已收盤 · K 線待補'
  else if(m<540)info='開盤前'
  else if(m>=810)info='收盤待確認'
  else if(m>=805)info='收盤集合競價'
  else if(!allowed)info='已連線 · 等待成交'
  else if(!validTrade)info='最近報價 · 暫停判讀'
  else if(!validBar)info=m<545?'股價即時 · 等待收棒':pack?.repairing?'股價即時 · 補線中':'股價即時 · K 線待補'
  else if(!insight.r.coverage)info='股價即時 · 箱型待確認'
  else if(!good(insight.r.high)||!good(insight.r.low)||insight.r.high<=insight.r.low)info='股價即時 · 等待高低點'
  else info='股價即時 · 箱型同步'
 }
 return {info,live:validTrade&&validBar&&m<805,older:!!(allowed&&(q.time<seen.trade||trial)),
  lag:!!(seen.bar>latest),connected}
}
const init='<div class="liveRail"><span class="liveStatus"></span><span class="liveBtns"><button type="button" data-live-settings hidden>啟用即時行情</button></span></div><div class="liveHealth" role="group" aria-label="個股行情狀態" hidden><div><small>富果連線</small><b class="lLinkState" role="status"></b></div><div><small>最後成交</small><b class="lTradeAt"></b></div><div><small>5 分 K 收棒</small><b class="lBarAt"></b></div></div><div class="livePanel" hidden><div class="liveNumbers"></div><div class="liveCells"></div><div class="stockBias" hidden></div><div class="liveTech techStrip" hidden></div><div class="liveGraph"></div><div class="liveNote"></div></div>'
let bandOn=true,bandStep=5,initialized=false,lastGroup='',previousDay=0
function mount(el,config){
 if(!el||!config?.s||!(/^(?:IX0001|IX0043|[0-9]{4,6}[A-Z]?)$/).test(config.s))return
 const group=config.group?.map(x=>x.s).join(',')||''
 const changed=activeSymbol!==config.s||lastGroup!==group
 if(host!==el){
  if(host){host.parentElement?.classList.remove('liveOn');host.replaceChildren();host.hidden=true}
  host=el;el.hidden=false;el.classList.add('liveRoot');el.innerHTML=init;chartTag=''
  el.querySelector('[data-live-settings]').onclick=()=>{if(registered&&state==='blocked'&&!['auth','storage'].includes(error))start();else showSettings()}
 }
 if(config.kind==='home'&&host.id==='liveHome'&&spec.kind!=='home')tab='live'
 if(changed){
  lastSeen=null;tab='live';pack=null;chartTag='';above=false;activeSymbol=config.s;lastGroup=group
 }
 spec=config
 if(changed){select();if(state==='blocked'&&registered&&error==='format')enqueue(500)}
 if(!initialized){initialized=true;if(document.hidden||closed)state='paused';else start()}else if(state==='paused'&&!closed&&!document.hidden&&!feed&&!delay)enqueue(1350)
 paint()
}
function detach(){
 if(host){host.parentElement?.classList.remove('liveOn');host.replaceChildren();host.hidden=true;host=null}
 if(feed)feed.select(null,[])
 lastSeen=null;pack=null;activeSymbol='';spec={};lastGroup=''
}
function renderGroup(){
 const now=Date.now()
 const items=spec.group
 const body=document.getElementById('bStocks')
 if(!items?.length||!body)return
 const title=body.querySelector('.pMeta span:last-child')
 if(title)title.textContent=state==='ready'?'現價 · 箱型':'防守'
 for(const p of items){
  const item=body.querySelector('[data-go="'+p.s+'"]')
  if(!item)continue
  const stat=I.daily(spec.summary,p,pack?.quotes?.get(p.s)||{},now)
  const price=item.querySelector('strong'),risk=item.querySelector('em')
  price.textContent=num(state==='ready'?stat.price:p.c)
  price.className=state==='ready'?tone(stat.ret):''
  risk.textContent=state==='ready'?stat.label:num(p.low)
  risk.className=state==='ready'?'lRisk':''
 }
}
// 即時指數與日線、選股訊號分離。只有當日新鮮的指數才能啟動盤中判讀。
function paintIndex({q,now,day,allowed,a,rows,health,insight,el}){
 const minute=Math.floor((now+28800000)/60000)%1440
 const active=allowed&&!health.older&&q.ok&&(q.final||minute<805)
 const panel=el('Panel'),on=tab==='live',rail=el('Status'),graph=el('Graph')
 const title=spec.s==='IX0043'?'櫃買指數':'加權指數'
 const status=tab==='day'?'日線':!I.sessionOpen(day)?'休市':minute<540?'開盤前':
   q.final?'已收盤':minute>=810?'收盤待確認':minute>=805?'集合競價':
   active?'盤中':state==='blank'?'未啟用':health.older?'等待更新':state==='blocked'?'暫停':state==='ready'?'待更新':'連線中'
 const headline=title+' · '+status
 if(rail.textContent!==headline)rail.textContent=headline
 rail.classList.toggle('lOn',!!(active&&on&&!q.final))
 rail.classList.toggle('lWait',!active&&on)

 panel.hidden=!on
 host.parentElement?.classList.toggle('liveOn',on)
 const set=(k,html)=>{const e=el(k);if(e._render!==html){e.innerHTML=html;e._render=html}}
 if(!on){graph.replaceChildren();chartTag='';return}
 const base=good(q.ref)?q.ref:spec.priorDay===day&&good(spec.prior)?spec.prior:null
 const price=q.price
 const px=active&&good(price)
 if(!px){
  const retry=state==='blocked'&&delay!=null
  const reason=!I.sessionOpen(day)?'休市':minute<540?'開盤前':minute>=810?'已結束交易':minute>=805?'收盤集合競價':
   state==='blank'?'即時分析未啟用':retry?'暫停判讀 · 自動重連':state==='blocked'?'暫停判讀':
   state==='paused'?'暫停判讀':a?.tradingHalt?.isHalted?'暫停交易':allowed?'行情停更 · 暫停判讀':'等待指數更新'
  const hint=!I.sessionOpen(day)||minute<540||minute>=805?'下一個交易時段自動更新':
   state==='blank'?'請從已授權的瀏覽器或桌面圖示開啟':error&&messages[error]?messages[error]:
   allowed?'等待新的富果報價':'取得即時報價後自動分析'
  panel.classList.add('indexPending')
  set('Numbers','');set('Cells','')
  graph.replaceChildren();chartTag=''
  set('Note','<div class="indexVerdict">'+reason+'</div><small>'+hint+'</small>')
  return
 }
 panel.classList.remove('indexPending')
 // 高低欄位未到時，僅允許開盤起連續而完整的分鐘資料還原日內區間。
 if(!good(a.highPrice)||!good(a.lowPrice)||!good(a.openPrice)){
   const end=q.final?810:minute
   if(rows.length===end-539&&rows.every((x,j)=>x.minute===540+j&&good(x.high)&&good(x.low))){
     a={...a,openPrice:good(a.openPrice)?a.openPrice:rows[0].open,
       highPrice:Math.max(a.highPrice||0,price,...rows.map(x=>x.high)),
       lowPrice:Math.min(a.lowPrice||Infinity,price,...rows.map(x=>x.low))}
   }
 }
 const r=insight.r,barOK=!!(insight.fresh&&!health.lag)
 const change=base?price-base:null
 const range=a.highPrice-a.lowPrice
 const position=good(range)&&good(a.lowPrice)&&price>=a.lowPrice&&price<=a.highPrice?(price-a.lowPrice)/range:null
 const bull=position!=null&&position>=.65&&change>0,bear=position!=null&&position<=.35&&change<0
 const ready=base&&position!=null
 const bias=ready?(bull?'偏多':bear?'偏空':'盤整'):!base?'等待參考價':'等待日內區間'
 const desc=ready?(change>0?'高於':change<0?'低於':'持平於')+'參考價 · 日內位置 '+Math.round(position*100)+'%':
   !base?'缺少同期參考價，暫不判斷多空':'高低點未齊，暫不判斷多空'
 let high=barOK&&r.coverage&&good(r.high)?r.high:null,low=barOK&&r.coverage&&good(r.low)?r.low:null
 if(high&&low&&high<=low){if(r.highConfirm>r.lowConfirm)low=null;else high=null}
 const last=r.last?.close
 const crossed=low&&price<low?last<low?'收破支撐':'低於支撐 · 待收棒':
   high&&price>high?last>high?'收盤突破壓力':'越過壓力 · 待收棒':
   high&&price===high?'測試壓力':low&&price===low?'測試支撐':
   high&&low?last>high?'突破後回箱':last<low?'跌破後回箱':'箱內整理':
   !barOK?minute<545?'等待首根收棒':pack.repairing?'補線中':'等候完整分 K':
   !r.coverage?'連續高低價不足':'等待波段確認'
 const explanation=[['支撐',low,r.lowOn,r.lowConfirm],['壓力',high,r.highOn,r.highConfirm]]
   .filter(x=>x[1]).map(([key,,at,confirm])=>key+' '+I.clock(at)+' → '+I.clock(confirm)+' 確認').join('　')
 const chip=(label,k,x,cls)=>'<div><small>'+label+'</small><b class="'+k+' '+cls+'">'+(x?num(x):'待確認')+'</b></div>'
 const meta=(q.final?'收盤':'即時')+'智慧分析'
 const details=el('Note').querySelector('details')?.open
 set('Numbers','<strong class="livePrice '+tone(change)+'">'+num(price)+'</strong><span class="'+tone(change)+'">'+sign(change)+'<b>'+(base?sign(100*change/base)+'%':'')+'</b></span><small>'+stamp(day)+' 富果</small>')
 set('Cells',pill('開盤',num(a.openPrice))+pill('最高',num(a.highPrice),'lRed')+pill('最低',num(a.lowPrice),'lGreen')+pill('成交額（億）',num(a.total?.tradeValue/1e8,0)))
 set('Note','<div class="indexLead"><span>'+meta+'</span><strong class="indexVerdict '+(bull?'lRed':bear?'lGreen':'lGold')+'">'+bias+'</strong></div>'+
  '<div class="indexWhy">'+desc+'</div><div class="indexBox"><b>5 分箱型</b><span>'+crossed+'</span></div>'+
  '<div class="indexLevels">'+chip('支撐','indexSupport',low,'lSky')+chip('壓力','indexResistance',high,'lGold')+'</div>'+
  (low&&high?'<div class="indexRisk">'+(price>high?'留意能否守住 '+num(high)+'，跌回箱內防假突破':price<low?'留意能否收復 '+num(low)+'，未站回前偏弱':'收上 '+num(high)+' 轉強，收破 '+num(low)+' 轉弱')+'</div>':'')+
  '<details><summary>判斷依據</summary><p>指數高於參考價且位於日內區間上方 35% 時偏多，低於參考價且位於下方 35% 時偏空，其餘盤整。日內位置由當日最低點至最高點計算。</p>'+
  '<p>5 分 K 波段兩側各需兩根完整收棒。缺少分 K 高低價時不推算箱線。</p>'+(explanation?'<p>'+explanation+'</p>':'')+'</details>')
 if(details)el('Note').querySelector('details').open=true
 // 線圖顯示已收到的每分鐘實際報價。即時點位不參加已收棒的計算。
 const line=new Map(rows.map(x=>[x.minute,x]))
 for(const pt of pack.points||[]){
   if(!line.has(pt.minute)||pt.minute===minute)line.set(pt.minute,{...pt,volume:line.get(pt.minute)?.volume})
 }
 const plot=[...line.values()].sort((a,b)=>a.minute-b.minute)
 const overlay={high,low,highConfirm:r.highConfirm,lowConfirm:r.lowConfirm,marks:[]}
 const tag=JSON.stringify([spec.s,base,plot,overlay])
 if(tag!==chartTag){
   graph.classList.toggle('noBars',!plot.length)
   window.renderTape(graph,plot,base,true,overlay);chartTag=tag
 }
}
function paint(){
 message()
 if(!host?.isConnected)return
 if(!popup.open&&!document.hidden&&location.hash==='#live'&&state!=='checking'&&state!=='connecting'){
  history.replaceState(history.state,'',location.pathname+location.search)
  if(!registered||state==='blocked')showSettings()
 }
 const now=Date.now(),day=I.day(now),idx=spec.s.startsWith('IX'),inGroup=!!spec.group?.length
 if(previousDay!==day){above=false;chartTag='';previousDay=day}
 const el=k=>host.querySelector('.live'+k)
 const cfg=host.querySelector('[data-live-settings]')
 const a=pack?.a||{},q=I.status(a,now)
 const allowed=state==='ready'&&!inGroup&&a.symbol===spec.s&&q.ready&&q.timeDay===day
 const rows=Array.isArray(pack?.rows)?pack.rows:[],session=pack?.session||dayAt(now)
 const insight=(!idx&&!inGroup||allowed)?I.read({a,idx,rows,now,session}):null
 const health=stockHealth(host,{now,day,inGroup,idx,q,a,insight,allowed})
 if(!idx&&host.id==='liveBoard')window.M8Tri?.pulse(host,{s:spec.s,day,ok:!!(allowed&&q.ok&&!health?.older&&!inGroup),price:q.price,ref:q.ref,stamp:q.stamp,final:q.final,paused:!!(state!=='blank'&&(q.ready||state==='blocked'||state==='paused')&&!q.final)})
 const active=allowed&&tab==='live'&&!health?.older
 const text=state==='ready'&&error==='storage'?'暫用 · 未儲存':state==='ready'?inGroup?'富果 · 推薦追蹤':!I.sessionOpen(day)?'休市':q.ready?q.label+' · '+q.stamp:q.label==='待成交'?'已連線 · 等待成交':q.label:
  state==='checking'?'檢查行情授權…':state==='connecting'?'正在連線…':state==='paused'?'行情已暫停':state==='blocked'?(error==='auth'?'驗證未通過':error==='busy'?'其他分頁使用中':error==='limit'?'已達連線上限':error==='storage'?'無法存取授權':'行情中斷'):''
 const led=el('Status')
 cfg.hidden=!(state==='blank'||state==='blocked'&&!delay||error==='storage')
 cfg.textContent=state==='blank'?'啟用即時行情':error==='storage'||error==='auth'?'重新授權':'重新連線'
 const biasBox=host.querySelector('.stockBias')
 biasBox.hidden=true
 el('Tech').hidden=idx||inGroup||!active
 cfg.disabled=state==='checking'||state==='connecting'
 host.classList.toggle('lIdle',state==='blank')
 if(idx&&!inGroup)return paintIndex({q,now,day,allowed,a,rows,health,insight,el})
 el('Panel').classList.remove('indexPending')
 const status=health?.info||text
 if(led.textContent!==status)led.textContent=status
 led.classList.toggle('lOn',health?health.live:state==='ready'&&!!(q.ok||inGroup))
 led.classList.toggle('lWait',!!health&&!health.live&&state!=='blank'&&state!=='paused')

 host.parentElement?.classList.toggle('liveOn',!!active)
 el('Panel').hidden=!active
 if(inGroup)renderGroup()
 if(!active){
  if(el('Graph').childElementCount){el('Graph').replaceChildren();chartTag=''}
  el('Numbers').replaceChildren();el('Cells').replaceChildren();el('Note').replaceChildren()
  return
 }
 if(health?.lag){
  insight.headline='等待最新 5 分 K'
  insight.desc='';insight.level='';insight.fresh=false;insight.marks=[];insight.short=[];insight.overlay={}
 }
 const ref=good(q.ref)?q.ref:null,change=ref?q.price-ref:null,delta=ref?change*100/ref:null
 const output=(k,html)=>{const dom=el(k);if(dom._render!==html||!dom.hasChildNodes()){dom.innerHTML=html;dom._render=html}}
 output('Numbers',(spec.kind==='detail'?'<b class="liveName">'+escape(spec.name)+' '+escape(spec.s)+'</b>':'')+'<strong class="livePrice '+tone(change)+'">'+num(q.price)+'</strong><span class="'+tone(change)+'">'+sign(change)+'<b>'+(ref?sign(delta)+'%':'')+'</b></span><small>'+escape(stamp(day))+' 富果</small>')
 const total=idx?a.total?.tradeValue/1e8:a.total?.tradeVolume
 output('Cells',pill('開盤',num(a.openPrice))+pill('最高',num(a.highPrice),'lRed')+pill('最低',num(a.lowPrice),'lGreen')+pill(idx?'成交額（億）':'總量（張）',num(total,0)))
 if(q.ok&&!a.isTrial&&!a.tradingHalt?.isHalted){
   const width=a.highPrice-a.lowPrice
   const pos=good(width)&&good(a.lowPrice)&&q.price>=a.lowPrice&&q.price<=a.highPrice?(q.price-a.lowPrice)/width:null
   const title=change==null?'等待參考價':pos==null?(change>0?'高於參考價':change<0?'低於參考價':'平盤'):pos>=.65&&change>0?'偏多':pos<=.35&&change<0?'偏空':'盤整'
   biasBox.hidden=false
   const content='<b class="'+(title==='偏多'?'lRed':title==='偏空'?'lGreen':'lGold')+'">'+(q.final?'收盤':'盤中')+' · '+title+'</b><small>'+(pos==null?'等待日內區間':'日內位置 '+Math.round(pos*100)+'%')+(ref?'　參考 '+num(ref):'')+'</small>'
   if(content!==biasBox._render){biasBox.innerHTML=content;biasBox._render=content}
 }
 const r=insight.r,show=insight.active&&insight.fresh&&!idx&&r.coverage
 const levels=show?[['箱頂',r.high,r.highOn,r.highConfirm,'lGold'],['防守',r.low,r.lowOn,r.lowConfirm,'lSky']].filter(x=>good(x[1])):[]
 const trail=insight.marks.slice(-3).reverse().map(x=>I.clock(x.minute)+' '+({up:'突破',back:'回箱',down:'收破防守'}[x.kind]||'')+' '+num(x.price)).join('　')
 const label=levels.map(([k,v,on,at,c])=>'<span class="'+c+'">5 分'+k+' <b>'+num(v)+'</b></span>').join('')
 const when=levels.map(([k,v,on,at])=>k+' '+I.clock(on)+' → '+I.clock(at)+' 確認').join('　')
 let note=''
 const basis=spec.basis
 if(basis&&q.ok&&basis.next===day&&good(ref)&&Math.round(basis.c*100)===Math.round(ref*100)&&good(basis.high)&&good(basis.low)&&basis.high>basis.low){
  if(q.price>basis.high)above=true
  const hint=q.price<basis.low?(q.final?'收破日線防守':'低於日線防守，待收盤確認'):q.price>basis.high?'高於日箱頂':q.price===basis.high?'測試日箱頂':q.price===basis.low?'測試日線防守':above?'跌回日箱內，留意假突破':'日箱內'
  note='<p class="lBasis">'+hint+'　箱頂 '+num(basis.high)+' · 防守 '+num(basis.low)+'</p>'
 }
 const brief=insight.short.map(x=>escape(x[0])+' '+escape(x[1])).join('　')
 output('Note','<div class="liveIdea"><b class="'+(insight.level==='up'?'lRed':insight.level==='down'?'lGreen':'lGold')+'">'+escape(insight.headline)+'</b>'+(insight.desc?'<small>'+escape(insight.desc)+'</small>':'')+'</div>'+ (label?'<div class="lLevels">'+label+'</div>':'')+note+(trail?'<p>'+trail+'</p>':'')+(when||brief?'<details><summary>'+(brief||'查看確認時間')+'</summary>'+(when?'<small>'+when+'</small>':'')+'<small>收棒確認。回箱先觀察，跌破最新確認低點才是防守警示。</small></details>':''))
 const tools=window.M8Tech,strip=el('Tech')
 const bb=tools.intraday(rows,Math.floor((now+28800000)/60000)%1440,!!q.final,bandStep)
 tools.controls(strip,{step:bandStep,enabled:bandOn,onToggle:v=>{bandOn=v;chartTag='';paint()},onStep:v=>{bandStep=v;chartTag='';paint()}})
 const inspect=m=>{
  let v=bb.at(-1)
  if(m!=null)for(let i=bb.length-1;i>=0;i--){v=bb[i].minute<=m?bb[i]:null;if(v)break}
  tools.readout(strip,v,v?tools.clock(v.minute):'',bandStep)
 }
 const tag=JSON.stringify([spec.s,ref,rows,insight.overlay,insight.active,bb.length,bandStep,bandOn])
 const graph=el('Graph')
 if(tag!==chartTag){
  inspect(null)
  const view={...insight.overlay,bands:bandOn?bb:[],onPoint:inspect,highConfirm:r.highConfirm,lowConfirm:r.lowConfirm,marks:insight.marks.map(x=>({...x,plotMinute:x.minute===810?810:x.minute-1}))}
  graph.classList.toggle('noBars',!rows.length)
  window.renderTape(graph,rows,ref,idx,view)
  chartTag=tag
 }
}
window.M8Live=Object.freeze({mount,detach,
 snapshot:(codes,each)=>state==='ready'&&feed?.snapshot?feed.snapshot(codes,each):Promise.resolve({rows:[],fail:registered?'富果尚未連線':'此裝置尚未授權富果',requested:0,retryAfter:0}),
 cancelSnapshot:()=>feed?.cancelSnapshot?.(),
 history:s=>state==='ready'&&s===spec.s&&!spec.group?.length?feed?.history?.(s):null})
setInterval(()=>{if(state==='ready'&&!document.hidden)paint()},3000)
})()
