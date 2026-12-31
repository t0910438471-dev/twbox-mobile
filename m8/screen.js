// M8.29.5 自訂條件只在本裝置使用。公開彙總不含個人或推薦資料。
;(()=>{
'use strict'
const titles=['現實面','技術面','指標面','綜合']
const catalog=[
 ['market','上市櫃',0],['rev','月營收',0,1,'億'],['yoy','營收年增',0,10,'%'],['mom','營收月增',0,0,'%'],['eps','累計 EPS',0,1,'元'],
 ['corp','三大法人買賣超',0,100,'張'],['foreign','外資買賣超',0,100,'張'],['trust','投信買賣超',0,100,'張'],['dealer','自營商買賣超',0,100,'張'],
 ['news','有重大訊息',0],['noNews','無重大訊息',0],
 ['price','收盤價',1,10,'元'],['volume','成交量',1,1000,'張'],['change','漲跌幅',1,0,'%'],
 ['br','收盤突破前高',1],['vol','20 日量比',1,1.5,'倍'],['hold','回測守住支撐',1],['box','箱型整理',1],['fake','假突破',1],['newhi','創 20 日新高',1],
 ['macd','MACD 金叉',2],['rsi','RSI 區間',2,40,''],['bull','均線多頭排列',2],['kd','KD 黃金交叉',2],['rs','相對大盤強度',2,0,'百分點'],['atr','ATR 波動率',2,3,'%']]
const rules=new Map(catalog.map(x=>[x[0],x]))
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const n=(a,k=2)=>Number.isFinite(a)?a.toLocaleString('zh-TW',{minimumFractionDigits:k,maximumFractionDigits:k}):'—'
const amount=v=>v!==''&&Number.isFinite(+v)
const tick=id=>({id,v:id==='market'?'TW':rules.get(id)[3]??1,op:'ge',max:70})
const preset=i=>({all:true,groups:[{all:true,items:['br','vol','rs','bull'].slice(0,i+2).map(tick)}]})
function label(t){
 const [id,name,,v,unit]=rules.get(t.id)
 return id==='market'?(t.v==='TW'?'上市':'上櫃'):name+(v===undefined?'':id==='rsi'?' '+t.v+'–'+t.max:' '+(t.op==='le'?'≤':'≥')+' '+t.v+' '+unit)
}
function test(q,t){
 const x=q[t.id]
 if(t.id==='market')return q.market===t.v
 if(!Number.isFinite(x))return null
 return rules.get(t.id)[3]===undefined?!!x:t.id==='rsi'?x>=+t.v&&x<=+t.max:t.op==='le'?x<=+t.v:x>=+t.v
}
function join(arr,all){return arr.includes(!all)?!all:arr.includes(null)?null:all}
function match(q,c){return join(c.groups.filter(g=>g.items.length).map(g=>join(g.items.map(t=>test(q,t)),g.all)),c.all)}
let last
const key='M8_自訂條件_8294'
function dataRows(data){
 if(!data||!window.m8HomeComplete?.(data))return []
 const record=new Map((data.filterRows||[]).map(q=>[q.s,q]))
 return data.list.map(q=>({...record.get(q.s),s:q.s,name:q.name,market:q.market,price:q.c,change:record.get(q.s)?.change??q.change}))
}
function load(){
 try{const c=JSON.parse(localStorage.getItem(key))
  if(typeof c?.all==='boolean'&&Array.isArray(c.groups)&&c.groups.length&&c.groups.length<=8&&c.groups.every(g=>typeof g.all==='boolean'&&Array.isArray(g.items)&&g.items.length<=catalog.length&&g.items.every(t=>rules.has(t.id)&&['le','ge'].includes(t.op)&&(t.id==='market'?['TW','OTC'].includes(t.v):amount(t.v)&&amount(t.max)))))return c
 }catch{}
}
function open(data,onStock,onClose,link){
 if(document.getElementById('m8Screen'))return document.getElementById('m8Screen')
 let cfg=last||load()||preset(0),cat=3,at=0,sort='vol',limit=24,active=null
 const dlg=document.createElement('dialog')
 const rows=dataRows(data),date=window.M8Tech.picksDay()
 if(!data&&!last&&!load())cfg={all:true,groups:[{all:true,items:[tick('market')]}]}
 const day=String(date).replace(/(....)(..)(..)/,'$1/$2/$3')
 dlg.id='m8Screen';dlg.setAttribute('aria-label','條件選股')
 dlg.innerHTML='<header><div><small>M8　/　'+day+' 基準</small><h2>條件選股</h2></div><button data-act="close" aria-label="關閉選股">×</button></header>'+
 '<div class="sfModes"><button data-mode="daily">盤後選股</button><button data-mode="live">盤中試篩</button></div><div id="sfPair" hidden>公開資料可直接篩選。配對後可用完整日線指標。<button data-act="link">連結本機分析</button></div>'+
 '<div class="sfBody"><section class="sfEdit"><div class="sfBar">'+['放量突破','加相對強度','再加多頭排列'].map((x,i)=>'<button data-preset="'+i+'">'+x+'</button>').join('')+'</div>'+
 '<label id="sfManual" hidden>指定代碼<input id="sfCodes" placeholder="例如 2317、6488" maxlength="150" type="text" autocomplete="off"></label><div id="sfPool" hidden></div><small id="sfHint"></small><nav>'+titles.map((x,i)=>'<button data-cat="'+i+'">'+x+'</button>').join('')+'</nav><details class="sfSource"><summary>報表與資料日期</summary><span id="sfSource"></span><p>營收、財報以最新出表為準。法人與重大訊息對應標題交易日，非即時公告。買超為正、賣超為負。缺資料不判定。</p><a href="https://mops.twse.com.tw/" target="_blank" rel="noopener noreferrer">公開資訊觀測站 ↗</a> · 證交所及櫃買中心</details><div id="sfLogic"></div><div id="sfRules"></div>'+
 '<div class="sfBottom"><button data-act="clear">清空條件</button><button data-act="save">儲存在本機</button><small id="sfMsg" role="status"></small></div></section>'+
 '<section id="sfPane"><div class="sfBottom"><strong id="sfCount" aria-live="polite"></strong><select aria-label="結果排序" id="sfSort"><option value="vol">量比高至低</option><option value="change">漲幅高至低</option><option value="volume">成交量高至低</option><option value="s">股票代號</option></select></div><div id="sfSummary"></div><div id="sfResults"></div></section></div>'+
 '<footer><button data-act="view"></button><button data-act="edit">調整條件 ↑</button></footer>'
 document.body.append(dlg)
 const $=s=>dlg.querySelector(s),each=(s,f)=>dlg.querySelectorAll(s).forEach(f)
 const one=()=>cfg.groups[at]
 const groupLabel=i=>String.fromCharCode(65+i)
 const logic=(id,v,a,b)=>'<select data-logic="'+id+'" aria-label="'+(id==='cfg'?'組間關係':'組內條件')+'"><option value="y" '+(v?'selected':'')+'>'+a+'</option><option value="n" '+(!v?'selected':'')+'>'+b+'</option></select>'
 const numBox=(t,field,title)=>'<input type="number" step="any" inputmode="decimal" aria-label="'+title+'" data-key="'+field+'" value="'+esc(t[field])+'">'
 const F=window.M8Factors
 const intraday=()=>F.inSession()
 let clockDay=F.day(Date.now()),report=null,status='正在讀取兩市公告…',pending=true
 let manual='',live=false,scope='pool',offset=0,lastBatch='',running=false,generation=0,feedMsg='',asked=0,nextTry=0
 let received=new Map(),currentCodes=[],applied=null
 const short=F.mmdd(date),names={price:'現價',volume:'累計量',br:'盤中突破前高',vol:'累計量比',newhi:'盤中高於前 20 日高',hold:'盤中回測守支撐',bull:'均線多頭暫估',rsi:'RSI 暫估'}
 const watch=()=>{try{const a=JSON.parse(localStorage.getItem('m8-quote-pins-1'));if(Array.isArray(a))return a.filter(s=>/^\d{4}$/.test(s))}catch{}return []}
 function cancel(msg=''){
   if(running)window.M8Live?.cancelSnapshot?.()
   generation++;running=false;asked=0;received.clear();lastBatch='';feedMsg=msg
 }
 const labelFor=t=>live&&names[t.id]?label(t).replace(rules.get(t.id)[1],names[t.id]):label(t)
 function choosePool(items){
   const pins=watch(),picks=data?.picks||[],priority=new Map([...new Set([...pins,...picks])].map((s,i)=>[s,i]))
   const selected=manual.normalize('NFKC').toUpperCase().split(/[、,，\s]+/).filter(Boolean)
   const list=rows.filter(q=>{
     if(scope==='codes'&&!selected.includes(q.s))return false
     if(scope==='mine'&&!pins.includes(q.s)||scope==='picks'&&!picks.includes(q.s))return false
     const empty={...q}
     for(const id of F.liveKeys)empty[id]=null
     return match(empty,cfg)!==false
   })
   if(scope==='codes')return list.sort((a,b)=>selected.indexOf(a.s)-selected.indexOf(b.s))
   return list.sort((a,b)=>(priority.get(a.s)??999)-(priority.get(b.s)??999)||(b.volume||0)-(a.volume||0)||a.s.localeCompare(b.s))
 }
 function poolUI(pool){
  const count=Math.min(20,Math.max(pool.length-offset,0))
  currentCodes=pool.slice(offset,offset+20)
  const code=currentCodes.map(q=>q.s).join()
  if(lastBatch&&lastBatch!==code)cancel()
  const visible=currentCodes.map(q=>esc(q.name)+' '+esc(q.s)).join('、')
  const stale=date!==window.M8Tech.picksDay()
  const note=stale?'已換交易日，請關閉後重新同步':!intraday()?'盤中試篩於交易日 09:00 至 13:25 開放':
    !count?scope==='codes'?'請輸入符合條件的股票代碼':'本組沒有可查候選':running?'查價中 · 已收到 '+received.size+' 檔':feedMsg
  const seconds=Math.max(0,Math.ceil((nextTry-Date.now())/1000))
  const el=$('#sfPool')
  el.hidden=!live
  const prev=offset>0,next=offset+20<pool.length
  const html='<div class="sfBottom"><select id="sfScope" aria-label="盤中候選範圍">'+[['pool','條件候選'],['mine','我的自選'],['picks','正式推薦'],['codes','指定代碼']].map(([s,name])=>'<option value="'+s+'" '+(s===scope?'selected':'')+'>'+name+'</option>').join('')+'</select>'+
   '<button data-act="prev" aria-label="上一批" '+(!prev||running?'disabled':'')+'>‹</button><span>'+(count?(offset+1)+'–'+(offset+count):'0')+' / '+n(pool.length,0)+'</span><button data-act="next" aria-label="下一批" '+(!next||running?'disabled':'')+'>›</button></div>'+
   (count?'<details '+(el.querySelector('details')?.open?'open':'')+'><summary>本批 '+count+' 檔'+(scope==='pool'?' · 自選及推薦優先':'')+'</summary><p>'+visible+'</p></details>':'')+
   '<button class="sfQuery" data-act="scan" '+(!count||running||stale||!intraday()||seconds||!valid()?'disabled':'')+'>'+(running?'查價中…':seconds?'再等 '+seconds+' 秒':lastBatch?'重新查價':'開始盤中試篩')+'</button>'+
   '<div role="status">'+esc(note)+'</div>'
  if(el._html!==html){el.innerHTML=html;el._html=html}
 }
 async function query(){
  if(!live||running||!intraday()||!currentCodes.length||Date.now()<nextTry||date!==window.M8Tech.picksDay()||!valid())return
  cancel();running=true;const seq=generation
  const codes=currentCodes.map(({s,market})=>({s,market}))
  lastBatch=codes.map(q=>q.s).join();asked=codes.length
  const receive=row=>{
   if(generation!==seq||!row||!codes.some(q=>q.s===row.s&&q.market===row.market))return
   if((received.get(row.s)?.ms??0)<row.ms)received.set(row.s,row)
  }
  results()
  try{
    const result=await window.M8Live.snapshot(codes,row=>{receive(row);if(seq===generation)results()})
    if(generation!==seq)return
    for(const row of result?.rows||[])receive(row)
    feedMsg=result?.fail||''
    if(result?.retryAfter>0)nextTry=Date.now()+Math.ceil(result.retryAfter*1000)
  }catch{if(generation===seq)feedMsg='查詢未完成，請確認富果連線'}
  finally{if(generation===seq){running=false;results()}}
 }
 async function retrieve(){
   pending=true;status='正在讀取兩市公告…';results()
   const [res,codes]=await Promise.all([F.read().catch(()=>null),!data&&!rows.length?F.symbols().catch(()=>[]):[]])
   if(!dlg.open||date!==window.M8Tech.picksDay()||clockDay!==F.day(Date.now()))return
   if(!data&&!rows.length&&codes.length)rows.push(...codes)
   pending=false
   try{
     if(!res)throw Error()
     report=res
     status=F.enrich(rows,res,date)
     if(!status)throw Error()
   }catch{status='兩市公告尚未取得，缺資料的條件暫停判定'}
   results()
 }
 const period=(q,id)=>id==='eps'?q.quarter:['rev','mom','yoy'].includes(id)?q.month:['news','noNews'].includes(id)?(q.newsDay?F.mmdd(q.newsDay)+' '+(q.newsTime||''):''):q.corpDay?F.mmdd(q.corpDay):''
 function actual(q,t){
   const [id,name,,v,unit]=rules.get(t.id),real=F.realKeys.has(id),val=q[id]
   const key=live&&names[id]||name
   if(id==='market')return label(t)
   const detail=v===undefined?'':' '+n(val,id==='volume'?0:2)+(unit||'')
   return key+detail+(real&&period(q,id)?'（'+period(q,id)+'）':'')
 }
 function resultRow(q,items){
  const entries=[...new Set(items.filter(t=>test(q,t)===true).map(t=>actual(q,t)))]
  const body=entries.slice(0,3).join(' · ')+(entries.length>3?' 等 '+entries.length+' 項':'')
  const price=Number.isFinite(q.price)?n(q.price):q.market==='TW'?'上市':'上櫃'
  return '<button class="sfHit" data-stock="'+esc(q.s)+'"><span><b>'+esc(q.name)+'</b> '+esc(q.s)+'<small>'+esc(body)+'</small></span><span class="'+(q.change>0?'techRise':q.change<0?'techFall':'')+'"><b>'+price+'</b><small>'+(Number.isFinite(q.change)?(q.change>0?'+':'')+n(q.change)+'%':'')+'</small>'+(live?'<small>'+F.clock(q.ms)+'</small>':'')+'</span><span>›</span></button>'
 }
 function rule([id,name,,v,unit]){
  if(live&&names[id])name=names[id]
  const t=one().items.find(t=>t.id===id)
  let edit=''
  if(t)edit=id==='market'?'<select data-key="v" aria-label="市場"><option value="TW" '+(t.v==='TW'?'selected':'')+'>上市</option><option value="OTC" '+(t.v==='OTC'?'selected':'')+'>上櫃</option></select>':
  v===undefined?'':id==='rsi'?numBox(t,'v','RSI 下限')+' 至 '+numBox(t,'max','RSI 上限'):
  '<select data-key="op" aria-label="'+name+'比較方式"><option value="ge" '+(t.op==='ge'?'selected':'')+'>≥</option><option value="le" '+(t.op==='le'?'selected':'')+'>≤</option></select>'+numBox(t,'v',name+'門檻')+unit
  return '<div class="sfRule'+(live&&F.liveKeys.has(id)?' sfTick':'')+'" data-id="'+id+'"><label><input type="checkbox" '+(t?'checked':'')+'>'+name+'</label>'+(edit?'<div>'+edit+'</div>':'')+'</div>'
 }
 function draw(){
  each('[data-mode]',b=>b.setAttribute('aria-pressed',String((b.dataset.mode==='live')===live)))
  each('[data-cat]',b=>b.setAttribute('aria-pressed',String(+b.dataset.cat===cat)))
  $('#sfLogic').innerHTML='<div class="sfBottom">'+cfg.groups.map((g,i)=>'<button data-group="'+i+'" aria-pressed="'+(i===at)+'">'+groupLabel(i)+' · '+g.items.length+'</button>').join('')+
  (cfg.groups.length<8?'<button data-act="add">＋ 群組</button>':'')+(cfg.groups.length>1?'<button data-act="del">移除 '+groupLabel(at)+'</button>':'')+'</div><div class="sfBottom">'+logic('group',one().all,'組內全部符合','組內任一符合')+(cfg.groups.length>1?logic('cfg',cfg.all,'每組都符合','任一組符合'):'')+'</div>'
  $('#sfRules').innerHTML=catalog.filter(r=>cat===3||r[2]===cat).map(rule).join('')
  results()
 }
 function valid(){return cfg.groups.every(g=>g.items.every(t=>t.id==='market'||amount(t.v)&&(t.id!=='rsi'||amount(t.max)&&+t.v>=0&&+t.max<=100&&+t.v<=+t.max)))}
 function results(){
  const items=cfg.groups.flatMap(g=>g.items)
  const stale=window.M8Tech.picksDay()!==date||clockDay!==F.day(Date.now())
  const relevant=items.some(t=>F.realKeys.has(t.id))
  const available=intraday()
  if((stale||live&&!available)&&lastBatch)cancel()
  const pool=live&&valid()&&items.length&&!stale?choosePool(items):[]
  if(offset>=pool.length)offset=0
  $('#sfManual').hidden=!live||scope!=='codes'
  if(live)poolUI(pool);else $('#sfPool').hidden=true
  const sample=live?currentCodes.map(q=>F.toLive(q,received.get(q.s))).filter(Boolean):rows
  const notice=stale?'已換交易日，請關閉後重新同步':!items.length?'請勾選條件':!valid()?'請補齊數值並檢查上下限':
   !rows.length?pending?'正在讀取資料':data?'等待兩市盤後資料與掃描完成':'等候股票清單':
   pending&&relevant?'正在讀取兩市公告…':live&&!available?'盤中試篩未開放':
   live&&!lastBatch?'請先查看候選，再開始盤中試篩':live&&!sample.length?running?'等待有效成交':feedMsg||'目前沒有 90 秒內的有效成交':''
  const source=$('#sfSource')
  const stamp=report?' · '+F.mmdd(report.asof)+' '+F.clock(report.at).slice(0,5)+' 彙整':''
  source.textContent=stale?'已換交易日':status+stamp
  source.parentElement.hidden=cat!==0&&cat!==3&&!relevant
  const paired=$('#sfPair')
  paired.hidden=!!data
  const instructions=live?'每批最多 20 檔，採最近 90 秒成交。「盤中」為暫估，其他技術指標沿用 '+short+' 收盤。':''
  $('#sfHint').textContent=instructions
  let missing=0
  const yes=notice?[]:sample.filter(q=>{const ok=match(q,cfg);if(ok===null)missing++;return ok===true})
  yes.sort((a,b)=>sort==='s'?a.s.localeCompare(b.s):(b[sort]??-Infinity)-(a[sort]??-Infinity)||a.s.localeCompare(b.s))
  const unknown=!!sample.length&&missing===sample.length
  const count=notice?(live?'盤中試篩':'條件預覽'):unknown?'資料不足':(live?'本批符合 ':'符合 ')+n(yes.length,0)+' 檔'
  $('#sfCount').textContent=count
  $('[data-act="view"]').textContent=notice||unknown?'查看狀態 ↓':'查看 '+n(yes.length,0)+' 檔 ↓'
  const text=cfg.groups.map((g,i)=>g.items.length?groupLabel(i)+'（'+g.items.map(labelFor).join(g.all?' 且 ':' 或 ')+'）':'').filter(Boolean).join(cfg.all?' 且 ':' 或 ')
  $('#sfSummary').textContent=(text||'尚未設定條件')+(live&&asked?' · 有效 '+sample.length+' / '+asked+' 檔，未取得或過期 '+(asked-sample.length)+' 檔':notice?'':' · 共 '+n(rows.length,0)+' 檔')+(missing?'，缺資料 '+n(missing,0)+' 檔':'')
  const html=notice?'<p>'+esc(notice)+'</p>':!yes.length?'<p>'+(unknown?'此條件資料不足':missing?'已查資料無符合，另有 '+n(missing,0)+' 檔資料不足':live?'本批有效成交中暫無符合':'沒有符合全部設定的個股')+'</p>':
    yes.slice(0,limit).map(q=>resultRow(q,items)).join('')+(yes.length>limit?'<button data-act="more">更多結果</button>':'')
  const list=$('#sfResults')
  if(list._html!==html){list.innerHTML=html;list._html=html}
 }
 let prevSession=intraday(),cool=false
 const timer=setInterval(()=>{
  if(window.M8Tech.picksDay()!==date||clockDay!==F.day(Date.now())){clearInterval(timer);results();return}
  const session=intraday()
  if(live&&(running||received.size||nextTry>Date.now()||cool||prevSession!==session))results()
  prevSession=session;cool=nextTry>Date.now()
 },1000)
 const hide=()=>{if(document.hidden&&live){cancel();results()}}
 document.addEventListener('visibilitychange',hide)
 dlg.oninput=e=>{
  const b=e.target,row=b.closest('[data-id]'),id=row?.dataset.id
  $('#sfMsg').textContent='';limit=24
  if(b.id==='sfSort')sort=b.value
  if(b.id==='sfCodes'){manual=b.value;offset=0;cancel()}
  if(b.id==='sfScope'){scope=b.value;offset=0;cancel()}
  if(id||b.dataset.logic)offset=0
  if(b.dataset.logic)(b.dataset.logic==='cfg'?cfg:one()).all=b.value==='y'
  if(id&&b.type==='checkbox'){
   one().items=one().items.filter(t=>t.id!==id)
   if(b.checked)one().items.push(tick(id))
   row.outerHTML=rule(rules.get(id))
   $('#sfLogic [data-group][aria-pressed=true]').textContent=groupLabel(at)+' · '+one().items.length
  }else if(id&&b.dataset.key)one().items.find(t=>t.id===id)[b.dataset.key]=b.value
  results()
 }
 dlg.onclick=e=>{
  const b=e.target.closest('button');if(!b)return
  const {act,cat:c,group,preset:p,stock}=b.dataset
  if(b.dataset.mode){live=b.dataset.mode==='live';cancel();offset=0;draw();return}
  if(act==='scan')return query()
  if(act==='prev'||act==='next'){cancel();offset=Math.max(0,offset+(act==='next'?20:-20));results();return}
  if(stock){if(date!==window.M8Tech.picksDay()||clockDay!==F.day(Date.now())||live&&!F.toLive(rows.find(q=>q.s===stock),received.get(stock)))return results();active=stock;dlg.close();return}
  if(act==='close'||act==='link'){active=act==='link'?'link':null;return dlg.close()}
  if(act==='edit'||act==='view'){(act==='edit'?$('.sfEdit'):$('#sfPane')).scrollIntoView({block:'start'});return}
  if(act==='more'){limit+=24;return results()}
  const msg=$('#sfMsg');msg.textContent=''
  if(act==='save'){
   if(!valid())return msg.textContent='請檢查數值'
   try{localStorage.setItem(key,JSON.stringify(cfg));msg.textContent='已儲存'}catch{msg.textContent='此裝置無法儲存'}
   return
  }
  if(c!=null)cat=+c
  if(group!=null)at=+group
  if(p!=null){cfg=preset(+p);cat=3;at=0}
  if(act==='add'&&cfg.groups.length<8){cfg.groups.push({all:true,items:[]});at=cfg.groups.length-1}
  if(act==='del'&&cfg.groups.length>1){cfg.groups.splice(at,1);at=Math.max(at-1,0)}
  if(act==='clear'){cfg={all:true,groups:[{all:true,items:[]}]};at=0}
  limit=24;draw()
 }
 dlg.onclose=()=>{
  clearInterval(timer);cancel();document.removeEventListener('visibilitychange',hide)
  last=cfg;dlg.remove();onClose?.()
  if(active==='link')link?.()
  else if(active)onStock(active)
 }
 draw();dlg.showModal();retrieve()
 return dlg
}
window.M8Screen=Object.freeze({open})
})()
