'use strict'
const $=s=>document.getElementById(s),num=(v,n=2)=>v==null?'—':v.toLocaleString('zh-TW',{maximumFractionDigits:n,minimumFractionDigits:n}),money=v=>num(v,0),pc=v=>v==null?'—':num(v)+'%',iso=d=>String(d).replace(/(....)(..)(..)/,'$1-$2-$3'),asNum=s=>Number(s.replaceAll('-','')),esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
let config,r,settings,tab='annual',fields=[],cursor=-1
const names={1:'多頭','-1':'空頭',0:'一般',2:'盤整',9:'全部'}
const titles={annual:'年度績效',monthly:'月度績效',trades:'交易明細',open:'期末持股',watch:'隔日觀察',paper:'模擬下單',legs:'出場分筆'}
const label={code:'代號',name:'名稱',entry:'進場日',exit:'出場日',lots:'張數',entryPrice:'進價',exitPrice:'出價',net:'淨利',ret:'報酬 %',hold:'天數',end:'期末日',equity:'資產淨值',index:'大盤 %',vr:'量比',rs:'相對強度',profit:'潛力',risk:'風險',score:'綜合',price:'價格',close:'收盤',upper:'箱頂',lower:'箱底',rank:'排名',side:'方向',reason:'出場',fees:'總成本',pnl:'損益',line:'防守價',pending:'待執行',date:'日期',fill:'成交日',status:'狀態',amount:'現金流',value:'淨市值',mark:'估值日',cost:'投入金額',seen:'末報價',fee:'交易成本',borrow:'借券費',id:'代號'}
const keys={annual:'end ret index equity',monthly:'end ret index equity',trades:'code side entry exit net ret lots hold entryPrice exitPrice fees reason',watch:'rank code name side close score profit risk vr rs upper lower',open:'code side entry lots price pnl line seen pending',positions:'id entry lots cost price value pnl mark',history:'id date side lots fill price amount status',legs:'id date lots reason amount fee borrow'}
Object.assign(label,{qty:'試算張數',planStatus:'模擬委託',reserve:'預留款',riskEstimate:'試算風險',realized:'已實現',confirmed:'確認日',signal:'防守狀態',sell:'操作'})
keys.plan='rank code name planStatus qty reserve close lower riskEstimate score profit risk vr rs upper'
keys.positions='id name lots signal line price pnl sell confirmed entry mark cost value'
keys.history='id date side lots status reserve fill price amount realized'
const exitLabel=x=>({WEEK:'週線轉折',SWING:'原始波段',TRAIL:'移動停利',DYNAMIC:'動態防守',HALF:'部分獲利',STOP:'停損',TAKE:'停利',REGIME:'環境切換',WRITE:'沖銷',CONVERT:'換股',HALF15:'分批賣出'})[x]||(/^P/.test(x)?'左右各 '+x.slice(1)+' 根':/^B/.test(x)?'回檔 '+x.slice(1)+'%':/^D/.test(x)?'持有 '+x.slice(1)+' 日':x)
function download(value,name,type='application/json'){
 const url=URL.createObjectURL(new Blob([value],{type})),a=document.createElement('a')
 a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)
}

function table(k,rows){
 if(!rows.length)return '<p class="note">目前沒有符合條件的紀錄。</p>'
 const cols=keys[k].split(' ')
 function cell(x,j){
 if(j==='planStatus'&&x.qty>0)return '<button class="ticketBtn" data-buy="'+esc(x.code)+'">帶入 '+x.qty+' 張</button>'
 if(j==='sell'&&!['待賣出','報價中斷'].includes(x.signal))return '<button class="ticketBtn" data-sell="'+esc(x.id)+'">帶入賣單</button>'
 if(j==='signal'&&x.signal==='收盤跌破')return '<b class="down">收盤跌破</b>'
 if(k==='plan'&&!x.qty&&['qty','reserve','riskEstimate'].includes(j))return '—'
 const y=x[j]
 if(y==null||y==='')return '—'
 if(j==='side')return y>0?(k==='history'?'買進':'多'):(k==='history'?'賣出':'空')
 if(['reason','pending'].includes(j))return esc(exitLabel(y))
 if(['entry','end','exit','date','mark','fill','seen','confirmed'].includes(j))return iso(y)
 if(typeof y!=='number'||['lots','hold','rank','qty'].includes(j))return esc(y)
 return num(y,['equity','net','pnl','fees','amount','value','cost','reserve','riskEstimate','realized'].includes(j)?0:2)
 }
 return '<div class="sheet'+(k==='plan'?' planList':'')+'"><table><thead><tr>'+cols.map(j=>'<th>'+label[j]+'</th>').join('')+'</tr></thead><tbody>'+rows.map(x=>'<tr>'+cols.map(j=>'<td data-label="'+label[j]+'" class="'+(['ret','net','pnl','realized'].includes(j)?x[j]>=0?'up':'down':'')+'">'+cell(x,j)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
}

function plot(){
 if(!r||!$('plot').clientWidth)return
 const canvas=$('plot'),ctx=canvas.getContext('2d'),w=canvas.clientWidth,h=canvas.clientHeight,dpr=devicePixelRatio||1
 canvas.width=w*dpr;canvas.height=h*dpr;ctx.scale(dpr,dpr)
 const rows=r.curve,all=rows.flatMap(x=>[x.nav,x.mix,x.index]),max=Math.max(...all),min=Math.min(...all),dy=(max-min)||1,left=50,right=w-12,bottom=h-28
 const X=i=>left+(right-left)*i/Math.max(1,rows.length-1),Y=v=>bottom-(bottom-14)*(v-min)/dy
 ctx.font='12px Segoe UI, Microsoft JhengHei';ctx.fillStyle='#5d7282';ctx.textAlign='right'
 for(let j=0;j<=4;j++){
 let a=min+dy*j/4,b=Y(a)
 ctx.fillText(num(a/1e4,max<200000?1:0)+'萬',left-6,b+4)
 ctx.beginPath();ctx.moveTo(left,b);ctx.lineTo(right,b);ctx.strokeStyle='#e3eaee';ctx.stroke()
 }
 let labels=w>500?6:3
 for(let i=0;i<labels;i++){
 const k=Math.round((rows.length-1)*i/(labels-1))
 ctx.textAlign=i===labels-1?'right':i?'center':'left';ctx.fillText(iso(rows[k].date).slice(0,7),X(k),h-6)
 }
 for(let [key,col] of [['index','#466cae'],['mix','#d28a2f'],['nav','#078064']]){
 ctx.strokeStyle=col;ctx.lineWidth=key==='nav'?2:1.4;ctx.beginPath()
 rows.forEach((x,i)=>ctx.lineTo(X(i),Y(x[key])));ctx.stroke()
 }
 const v=rows[cursor]||rows.at(-1)
 if(cursor>=0){ctx.beginPath();ctx.moveTo(X(cursor),12);ctx.lineTo(X(cursor),bottom);ctx.strokeStyle='#987';ctx.lineWidth=1;ctx.stroke()}
 $('cursor').textContent=iso(v.date)+'　策略 '+money(v.nav)+'　大盤 '+money(v.index)+'　相近投入 '+money(v.mix)+'　從高點下跌 '+pc(v.drawdown)
 canvas.onpointermove=e=>{cursor=Math.max(0,Math.min(rows.length-1,Math.round((e.offsetX-left)/(right-left)*(rows.length-1))));plot()}
 canvas.onpointerleave=()=>{cursor=-1;plot()}
}

let recipe783=/^#trail=(10|[0-9])-(3|5|8)-(5|10|15)-(0|3|5|8)(?:-([0-2]))?$/.exec(location.hash)?.slice(1).map(Number)
let show46=new URLSearchParams(location.search).get('months')==='1';const want45=new URLSearchParams(location.search).get('strategies')==='1';const want44=new URLSearchParams(location.search).get('points')==='1';const want43=new URLSearchParams(location.search).get('compare')==='1';let invite=location.hash.startsWith('#open=')?location.hash.slice(6):''
if(location.hash)history.replaceState(null,'',location.pathname)
let current='home',worker,seq=0,ready=false,busy=false,plan,chosen,unlocked=false,refreshAt=Date.now(),draft={},dirty=false
const now=()=>new Date(Date.now()+8*3600000).toISOString()
const icons={scan:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M16 16l7 7',deal:'M3 7h18l-5-5M21 17H3l5 5',stock:'M4 21V12h2v9zM11 21V6h2v15zM18 21V2h2v19z',home:'M3 10 12 2l9 8v10h-6v-7H9v7H3Z',watch:'M2 14l4-9h3l2 10m11-1-4-9h-3l-2 10m-3-3h4M6 20a4.5 4.5 0 1 1 .1 0m12 0a4.5 4.5 0 1 1 .1 0',trial:'M3 21v-8h3v8zM11 21V8h3v13zM19 21V3h3v18z',account:'M12 12a4.6 4.6 0 1 1 .01 0M3 21v-2c0-6 18-6 18 0v2Z'}
for(const e of document.querySelectorAll('nav button,.symbol'))e.insertAdjacentHTML('afterbegin','<svg aria-hidden="true" viewBox="0 0 25 25"><path d="'+icons[e.dataset.page||e.dataset.icon]+'"/></svg>')
const message=(k,v)=>$(k).textContent=v
const form=$('calc'),el=k=>form.elements.namedItem(k),list=['home','compare43','shapes42','market40','cloud781','bxPortfolio','boxRoom','live','lab','scan','stock','deal','trial','watch','account','help']
const fmt=(x)=>money(Math.abs(x))+' 元',metric=(label,v)=>'<div class="metric"><small>'+label+'</small><b>'+v+'</b></div>'
const helpText={all:'公開上市櫃日線',custom:'自選清單',pack:'完整研究資料'}
const home={mode:'all',span:60,codes:['1101','2330','6488']}
let pending=new Map()
function create(){
 worker?.terminate()
 worker=new Worker('./worker.js?v=7178')
 worker.onmessage=e=>{
 const {id,value,status,error}=e.data
 if(status){message('status',status);return}
 const item=pending.get(id)
 if(!item)return
 pending.delete(id)
 if(error)item.fail(Error(error));else item.done(value)
 }
 worker.onerror=()=>{for(const v of pending.values())v.fail(Error('載入沒有完成。請檢查網路，或重新整理頁面。'));pending.clear()}
}
function api(route,p){
 return new Promise((done,fail)=>{
 const id=++seq;pending.set(id,{done,fail});worker.postMessage({id,route,p})
 })
}
function page(k){
 current=k
 if(k==='home'&&ready)homeReady72()
 onPage(k)
 for(const id of list)$(id).hidden=id!==k
 for(const b of document.querySelectorAll('nav button'))b.setAttribute('aria-current',b.dataset.page===k?'page':'false')
 if(k==='trial'&&r)requestAnimationFrame(plot)
 if(k==='watch'&&ready)showWatch()
 window.scrollTo(0,0)
}
document.addEventListener('click',e=>{
 const dest=e.target.closest('[data-page]')?.dataset.page
 if(dest)page(dest)
})
document.querySelector('.splash').onkeydown=e=>{if(['Enter',' '].includes(e.key))page('account')}
function disable(v){
 busy=v;for(const id of ['scan','stock','deal','lab'])$(id).inert=busy||!ready;form.inert=v||!ready;$('ticket').inert=v||!ready;$('initial').inert=v||!ready
 for(const k of ['apply','refresh','backup','restore','cancel','send','setCash','go','sort'])$(k).disabled=v||!ready&&k!=='apply'&&k!=='refresh'
}
function mode(){
 $('spans').hidden=$('mode').value!=='all';$('symbols').hidden=$('mode').value!=='custom'
}
$('mode').onchange=mode
function options(){
 return {mode:$('mode').value,codes:$('custom').value.split(/[,\s，]+/).filter(Boolean),span:+$('span').value}
}
$('apply').onclick=()=>load(options(),true)
$('refresh').onclick=()=>load(chosen||home,true)
async function load(o,refresh=false){
 if(busy)return
 disable(true);message('status','正在核對最近的交易日…');if(!ready)homeReady72.demo()
 try{
 const access=await api('unlock',{code:invite||undefined})
 if(invite){o={...home,mode:'pack'};invite=''}
 unlocked=access.ready
 if(!o)o=unlocked?{...home,mode:'pack'}:home
 if(unlocked&&o.mode==='pack')try{localStorage.setItem('twbox-selection',JSON.stringify(o))}catch{}
 if(!unlocked&&o.mode==='pack'&&!localStorage.getItem('twbox-selection'))throw Error('請先用你的專屬連結開通完整歷史。')
 const old=chosen&&JSON.stringify(o)===JSON.stringify(chosen)
 const v=await api('init',{...o,refresh})
 config=v;chosen=o;ready=true;if(current==='compare43')setTimeout(visit43,100);if(current==='shapes42')setTimeout(visit42,150);if(current==='market40')setTimeout(visit40,100);$('research779').hidden=!v.unlocked
 try{localStorage.setItem('twbox-selection',JSON.stringify(o))}catch{}
 $('mode').value=o.mode;$('span').value=String(o.span||60);$('custom').value=o.codes?.join(',')||home.codes.join(',');mode()
 if(!old||!fields.length){build();$('err').textContent='';r=settings=null;$('result').hidden=true;draft={};$('sort').value='score';$('paperMsg').textContent='';$('ticket').open=false}
 else{dates();if(r&&r.latest!==config.latest){r=null;$('result').hidden=true}}
 message('stamp',iso(v.latest)+' 收盤 · '+(v.mode==='pack'?'已開通':'日線'))
 $('minuteUpdate').hidden=v.mode!=='pack'
 if(v.mode==='pack'){
  const same=v.minuteLast===v.latest
  message('minuteUpdate','分 K 已更新至 '+iso(v.minuteLast)+(same?'，和日線同一天。':'，尚未追上日線。')+(v.minuteState?' '+v.minuteState:''))
  $('minuteUpdate').className=same?'':'notice'
  message('minuteInfo',(v.minuteCount?'最近一天有 '+money(v.minuteCount)+' 檔股票在指定時段有價格。':'')+(v.minuteOmitted?'另有 '+v.minuteOmitted+' 檔未通過核對，已排除。':'')+(v.minuteState||'')+' 選「試算」再選早上 9 點 05 分或 9 點 15 分，就可以用這些價格。')
 }else message('minuteInfo','完整歷史需要先開通。請在原本電腦打開「M774_開通完整版」，再用 iPhone 相機掃一次，在 Safari 一般分頁開啟。手機不用下載或匯入檔案。')



 message('asof','▣  '+iso(v.latest)+'　·　'+helpText[v.mode]+'　›')
 message('source',helpText[v.mode]+'，共 '+money(v.count)+' 檔。日線從 '+iso(v.first)+' 到 '+iso(v.latest)+'。'+(v.mode==='pack'?'分 K 可試算 2023-05-22 至 '+iso(v.minuteLast)+'。盤中停損從 2023-05-23 起，按分鐘摘要判斷，不提供完整逐分鐘圖。':'用你的專屬連結開通後，就可以用分 K 試算。'))
 message('syncState',v.cloud?'雲端已檢查到 '+iso(v.cloud)+'。'+(v.delay||''):(v.delay||'以頁面顯示的日期為準。'))
 $('orderDate').max=$('orderDate').value=iso(v.latest);$('orderDate').min=iso(v.first)
 watchData=null;liveErr='';if(v.unlocked)try{watchData=await api('live',{action:current==='live'?'state':'rejoin'})}catch(e){liveErr=e.message}
 await observe();await refreshTools(!old)
 message('status',v.delay||(v.lag?'最新交易日還沒收齊，先看 '+iso(v.latest)+' 的資料。':''))
 refreshAt=Date.now();homeReady72()
 }catch(e){
 message('status',e.message.includes('近六日')?'最近的全市場行情不齊。可改看 3 檔範例股，或往下用假設價格試算。':e.message.includes('研究檔')?'請先用專屬連結開通完整歷史。':e.message.includes('fetch')||e.message.includes('Load failed')?'連線中斷，可按重試接續下載。':e.message)
 const retry=document.createElement('button');retry.textContent='重試';retry.onclick=()=>load(o,true);$('status').append(retry)
 const lite=document.createElement('button'),small=o?.mode==='all';lite.textContent=small?'改看 3 檔範例股':'用公開日線';lite.onclick=()=>{invite='';load(small?{...home,mode:'custom'}:home)};$('status').append(lite);if(!ready)homeReady72.demo()
 }finally{disable(false);if(current==='live'){renderLive();if(ready&&config.unlocked&&!watchData&&!liveErr)visitLive()}}
}
async function observe(){
 plan=await api('observe',{...draft,rank:$('sort').value})
 renderAccount();showWatch()
}
$('sort').onchange=async()=>{if(!ready||busy)return;disable(true);try{await observe()}catch(e){message('status',e.message)}finally{disable(false)}}
$('onlyReady').onchange=showWatch;$('lookup').oninput=showWatch
function showWatch(){
 if(!plan)return
 const needle=$('lookup').value.trim()
 const rows=plan.watch.filter(x=>(!$('onlyReady').checked||x.qty>0)&&(x.code+(x.name||'')).includes(needle))
 message('watchDate',iso(plan.date)+' 收盤　·　'+plan.watch.length+' 檔入選，'+plan.eligible+' 檔可練習')
 const more='<button id="morePicks">看全部入選股票</button>'
 $('picks').innerHTML=rows.map(x=>{
 const positive=x.side>0,vol=x.vr>=1?'成交量是平常的 '+num(x.vr,1)+' 倍':'成交量比平常少'
 const why=(positive?'收盤超過前高 '+num(x.upper):'收盤低於前低 '+num(x.lower))+' 元，'+vol+'。'
 return '<article class="stock"><div class="row"><h2>'+esc(x.code)+' '+esc(x.name)+'</h2><span>收盤價 '+num(x.close)+' 元</span></div><div class="explain"><p><strong>入選原因</strong>　'+why+'</p>'+(x.qty?'<button class="primary" data-buy="'+x.code+'">練習買進</button>':'')+'</div><small>'+(x.qty?'可以練習 '+x.qty+' 張，先留 '+fmt(x.reserve)+'。':esc(x.planStatus)+'。')+'</small><details><summary>看看數字怎麼算</summary><p>平常的成交量指前 20 個交易日的平均。最近 20 個交易日，這檔比大盤'+(x.rs>=0?'多漲':'少漲')+' '+num(Math.abs(x.rs))+' 個百分點。整體分數 '+num(x.score,1)+'，用來排先後順序，並不代表賺錢機率。</p></details></article>'
 }).join('')||'<article><p>'+(needle?'沒有符合搜尋的股票。':plan.watch.length?'目前的練習金或買進上限無法再買。先看看其他入選股票的原因。':'這一天沒有符合條件的股票，先保留現金就好。')+'</p>'+($('onlyReady').checked&&plan.watch.length?more:'')+'</article>'
 if($('morePicks'))$('morePicks').onclick=()=>{$('onlyReady').checked=false;$('lookup').value='';showWatch()}
}
function ticket(code,lots,side){
 page('account');$('ticket').open=true
 $('code').value=code;$('lots').value=lots;$('side').value=String(side);$('orderDate').value=iso(config.latest)
 message('paperMsg','');preview();$('ticket').scrollIntoView({block:'center'})
}
$('picks').onclick=e=>{const x=plan?.watch.find(x=>x.code===e.target.dataset.buy);if(x?.qty)ticket(x.code,x.qty,1)}
$('holdings').onclick=e=>{if(e.target.dataset.stock&&!busy)return jumpChart(e.target.dataset.stock,config.latest);const x=plan?.paper.positions.find(x=>x.id===e.target.dataset.sell);if(x)ticket(x.id,x.lots,-1)}
function preview(){
 const id=$('code').value,n=+$('lots').value,side=+$('side').value
 const z=plan?.watch.find(x=>x.code===id)||plan?.paper.positions.find(x=>x.id===id)
 message('preview',(z?.name||id||'請先輸入股票代號')+'　'+(side>0?'買進':'賣出')+' '+money(n*1000)+' 股'+(z&&asNum($('orderDate').value)===config.latest?'，按最近收盤價約 '+fmt(n*1000*(z.close||z.price))+'，未含費用。':'。'))
}
$('ticket').oninput=preview
function renderAccount(){
 const a=plan.paper
 message('myValue','NT$ '+money(a.nav));$('myValue').classList.toggle('long',a.nav>=1e7)
 $('balance').innerHTML=metric('總共還有',money(a.nav)+' 元')+metric('還能花',money(a.available)+' 元')+metric('已賣出的賺賠',money(a.realized)+' 元')+metric('還沒賣的賺賠',money(a.floating)+' 元')
 $('paperCash').value=a.capital;$('initial').hidden=!!a.history.length
 $('holdings').innerHTML=a.positions.map(x=>'<div><b>'+esc(x.id)+' '+esc(x.name)+'　'+x.lots+' 張</b><p>'+iso(x.mark)+' 最近價格 '+num(x.price)+' 元，估計'+(x.pnl>=0?'賺 ':'賠 ')+fmt(x.pnl)+'（'+signed(100*x.pnl/x.cost,'%')+'）。'+(x.line?'可留意最近的低點 '+num(x.line)+' 元。':'')+esc(x.signal)+'</p><button data-stock="'+x.id+'">看圖</button> '+(config.unlocked&&(watchData?.items.some(z=>z.id===x.id)||watchData?.sales.some(z=>z.id===x.id&&z.wait))?'<button data-page="live">盯盤／待入帳</button>':!['待賣出','報價中斷'].includes(x.signal)?'<button data-sell="'+x.id+'">練習賣出</button>':'')+'</div>').join('')||'<p>目前沒有股票。先去看看哪些股票符合條件。</p><button data-page="watch">去看名單</button>'
 $('history').innerHTML=a.history.slice().reverse().map(x=>'<div><b>'+x.id+(x.live?' 盤中自動模擬':x.atClose?' 收盤練習':'')+'　'+(x.side===1?'買進':'賣出')+' '+x.lots+' 張</b>　'+esc(x.status)+'<small>'+iso(x.date)+' 決定'+(x.fill?'，'+iso(x.fill)+' 每股 '+num(x.price)+' 元成交':x.reserve?'，預留 '+fmt(x.reserve):'')+'</small></div>').join('')||'<p>送出練習單後，會在這裡看到結果。</p>'
 $('cancel').hidden=a.history.at(-1)?.status!=='待次日開盤'
}
async function submitPaper(action){
 if(!ready||busy)return
 disable(true)
 try{
 const a=await api('paper',{action,id:$('code').value.trim(),date:asNum($('orderDate').value),side:+$('side').value,lots:+$('lots').value,latest:config.latest,capital:+$('paperCash').value})
 await observe();$('ticket').open=false;$('initial').open=false
 message('paperMsg',action==='cancel'?'已撤回，預留的現金已放回。':action==='start'?'練習金已改成 '+fmt(a.capital)+'。':a.history.at(-1)?.fill?'模擬成交，請看下方的買賣紀錄。':'已記下，等下一個交易日資料到齊才會知道是否成交。')
 $('paperMsg').scrollIntoView({block:'center'})
 }catch(e){message('paperMsg',e.message);$('paperMsg').scrollIntoView({block:'center'})}finally{disable(false)}
}
$('send').onclick=()=>submitPaper('order');$('cancel').onclick=()=>submitPaper('cancel');$('setCash').onclick=()=>submitPaper('start')


$('csv').onclick=()=>{
 if(!r)return
 const k=tab==='paper'?'history':tab,rows=k==='history'?r.paper.history:r[k],cols=keys[k].split(' ')
 const quote=v=>'"'+(typeof v==='string'&&/^[=+\-@\t\r]/.test(v)?"'":'')+String(v??'').replaceAll('"','""')+'"'
 download('\ufeff'+[cols.map(j=>label[j]),...rows.map(x=>cols.map(j=>j==='side'?x[j]>0?'買':'賣':x[j]))].map(a=>a.map(quote).join(',')).join('\r\n'),'TWBox-'+k+'-'+r.date+'.csv','text/csv')
}

function chips(id,items,fn){
 $(id).replaceChildren()
 for(const [v,name] of items){
 const b=document.createElement('button');b.type='button';b.textContent=name;b.dataset.v=v
 b.onclick=()=>{fn(v);describe();changed()};$(id).append(b)
 }
}
function bounds(){
 return [Math.max(config.first,+el('timing').value?20230522:0),Math.min(config.latest,el('old').value==='true'?20261218:+el('timing').value?config.minuteLast:99999999)]
}
function start(n,end){
 const d=new Date(end+'T00:00:00Z')
 if(!n||!Number.isFinite(+d))return iso(bounds()[0])
 const day=d.getUTCDate()
 d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()-n+1);d.setUTCDate(0);d.setUTCDate(Math.min(day,d.getUTCDate()))
 return d.toISOString().slice(0,10)
}
$('latestDay').onclick=()=>{if(!ready||busy)return;el('to').value=iso(bounds()[1]);dates();changed()}
function dates(){
 const [a,b]=bounds().map(iso)
 for(let k of ['from','to']){
 const e=el(k);e.min=a;e.max=b
 if(e.value<a||e.value>b)e.value=k==='from'?a:b
 }
 if(el('from').value>=el('to').value){el('from').value=a;el('to').value=b}
 message('latestDay','算到最新可用日 '+b);message('minuteNote',config.mode!=='pack'?'目前只用每天的價格。用專屬連結開通後，就能選開盤後的分鐘。':+el('timing').value?'已將可選日期限制在 '+a+' 到 '+b+'。有日期缺少分鐘價格時會略過買進，賣出則等待有資料的交易日。':'選「分 K」可試試晚幾分鐘買賣，日期會依資料範圍調整。')
 describe()
}
function describe(){
 if(!fields.length)return
 const f=el('from').value,t=el('to').value
 message('range',(f&&t?f+' 至 '+t+'　':'')+'改日期')
 for(const b of $('timeQuick').children){
 const n=+b.dataset.v,begin=start(n,t)
 b.disabled=begin<iso(bounds()[0]);b.setAttribute('aria-pressed',begin===f)
 }
 for(const [id,k] of [['cashQuick','capital'],['slotQuick','slots']])for(const b of $(id).children)b.setAttribute('aria-pressed',+b.dataset.v===+el(k).value)
 const val=k=>el(k).selectedOptions[0]?.textContent
 message('strategy','你選了「'+val('mode')+'」，每個交易日最多選 '+el('top').value+' 檔。賣出規則是「'+val('exit')+'」。試算會扣除手續費、交易稅和預估的成交價差。')
}
function build(){
 fields=[];$('advancedFields').replaceChildren()
 for(let k of ['from','to','capital','slots','timing'])el(k).value=['from','to'].includes(k)?iso(config.init[k]):config.init[k]
 for(const option of el('timing').options)option.disabled=+option.value!==0&&config.mode!=='pack'
 const heading=s=>{let a=document.createElement('h3');a.textContent=s;$('advancedFields').append(a)}
 const add=(k,n,opts,hint,min=0)=>{
 let v=config.init[k],a=document.createElement('label'),b=document.createElement(opts?'select':'input')
 a.textContent=n;b.name=k
 if(opts)for(const [v,t] of Object.entries(opts))b.add(new Option(t,v))
 else if(typeof v==='number'){b.type='number';b.step='any';b.required=true;b.min=min}
 else b.placeholder='留空就看全部股票'
 const rate=['fee','slip'].includes(k)
 b.value=rate?+(v*100).toFixed(8):v;a.append(b);$('advancedFields').append(a)
 if(hint){let p=document.createElement('p');p.textContent=hint;$('advancedFields').append(p)}
 fields.push(()=>[k,typeof v==='boolean'?b.value==='true':typeof v==='number'?+b.value/(rate?100:1):b.value])
 }
 heading('怎麼分配本金？')
 add('size','每次買多少',{fixed:'固定買幾張',equal:'把原來的本金平均分',auto:'按現在還有多少錢平均分','risk0.5':'每筆預計最多損失本金的 0.5%','risk1':'每筆預計最多損失本金的 1%','risk2':'每筆預計最多損失本金的 2%'},'依最近高低點估算張數，實際虧損有可能超過預估。')
 add('lots','固定買幾張',null,'只有選「固定買幾張」才會用到。',1)
 heading('什麼時候買？')
 add('mode','買賣方向',{long:'只做買進再賣出',bull:'大盤上漲時才買',avoid:'大盤橫向整理時先不買',short:'只做空（預期會跌）',bear:'大盤下跌時才做空',both:'上漲和下跌都嘗試',flat:'大盤橫向整理時不開新單',switch:'跟著大盤方向切換'})
 add('short','做空要先借到股票',{false:'沒有借券資料就不做空',true:'假設都借得到（僅供比較）'},'做空是先借股票賣掉，再買回去還。若上漲就會賠錢。')
 add('old','怎麼判斷大盤',config.mode==='pack'?{false:'看最近三個已結束的月份',true:'舊版月線高低點（到 2026-12-18）'}:{false:'看最近三個已結束的月份'})
 add('state','在哪種行情才進場',{9:'全部',1:'上漲',0:'一般','-1':'下跌',2:'在區間來回'})
 add('rank','優先挑誰',{score:'整體分數高的',risk:'下跌風險分數低的',profit:'上漲潛力分數高的',amt:'成交金額大的'})
 add('top','每天最多挑幾檔',{1:'1 檔',3:'3 檔',5:'5 檔',10:'10 檔'})
 add('codes','只挑這些股票',null,'輸入股票代號，例如 2330,1101。')
 add('minVR','成交量至少是平常的幾倍',null,'平常指過去 20 個交易日的平均。1.5 倍表示多了一半。')
 add('minRS','近 20 天至少贏大盤幾個百分點',null,'填 0 表示漲幅不能輸給大盤。做空時方向相反。',-999)
 add('maxWidth','前高和前低最多相差幾 %')
 add('minBreak','至少突破前高或前低幾 %')
 add('minScore','整體分數至少幾分')
 add('maxRisk','下跌風險分數最多幾分')
 heading('何時結束一筆交易？')
 add('exit','賣出或買回的規則',Object.fromEntries(config.exits.map(x=>[x,/^P/.test(x)?'跌破低點就賣（前後各看 '+x.slice(1)+' 天）':/^ATR/.test(x)?'回跌達平常波動的 '+x.slice(3)+' 倍':exitLabel(x)])),'這裡用買進後賣出來說明。做空時則看反方向。')
 add('stop','虧幾 % 就退出（0 代表不用）')
 add('take','賺幾 % 就退出（0 代表不用）')
 heading('買賣要花多少錢？')
 add('fee','每次買或賣的手續費率 %',null,'手續費打完折，每筆最少 20 元。')
 add('slip','每次成交多算的價差 %',null,'模擬買貴一點、賣便宜一點。')
 chips('cashQuick',[10,50,100,300].map(n=>[n*1e4,n+' 萬']),v=>el('capital').value=v)
 chips('slotQuick',[1,3,5,10,15,20].map(n=>[n,n+' 檔']),v=>el('slots').value=v)
 chips('timeQuick',[[3,'3 個月'],[6,'半年'],[12,'1 年'],[36,'3 年'],[60,'5 年'],[0,'全部']],n=>{el('to').value=iso(bounds()[1]);el('from').value=start(n,el('to').value)})
 dates()
}
function changed(){dirty=true;if(r){$('result').hidden=true;message('err','你已修改條件，請再按一次「開始試算」。')}}
form.oninput=()=>{changed();describe()}
form.onchange=e=>{if(['old','timing'].includes(e.target.name))dates()}
$('reset').onclick=()=>{if(ready&&!busy){build();changed();$('advanced').open=false;form.scrollIntoView()}}
const choices={annual:'每年賺賠',monthly:'每月賺賠',trades:'每一筆買賣',open:'最後還沒賣的股票',watch:'當天符合條件的股票',legs:'每次賣出的紀錄'}
for(const [k,v] of Object.entries(choices))$('tableMode').add(new Option(v,k))
function show(){tab=$('tableMode').value;let rows=[...r[tab]];if(!['watch','open'].includes(tab))rows.reverse();$('table').innerHTML=table(tab,rows)}
$('tableMode').onchange=show
function result(){
 const s=r.summary,d=s.nav-settings.capital
 $('result').hidden=false
 message('period',iso(s.start)+' 至 '+iso(r.date)+'　·　本金 '+fmt(settings.capital))
 $('outcome').innerHTML='<b class="big '+(d>0?'earn':d<0?'loss':'')+'">'+(d>0?'賺了 ':d<0?'賠了 ':'賺賠 ')+fmt(d)+'</b><p>最後剩下 '+fmt(s.nav)+'，包含還沒賣掉的股票。</p>'
 $('metrics').innerHTML=[['總共漲跌',pc(s.ret)],['大盤漲跌',pc(s.index)],['平均每年複利',pc(s.cagr)],['從高點最多跌',pc(s.dd)],['賺錢的比例',pc(s.win)],['完成買賣',money(s.n)+' 筆'],['平均投入本金',pc(s.used)],['最長連續虧損',s.maxStreak+' 筆']].map(x=>metric(...x)).join('')
 const notes=[]
 if(s.pf!=null)notes.push('把已結束的買賣加起來，每虧 1 元，就有 '+num(s.pf)+' 元的獲利。')
 if(!s.turn)notes.push('這段時間沒有成交。可以拉長日期，或放寬選股條件試試看。')
 if(r.config.short)notes.push('這次假設每次都能借到股票，實際上可能借不到。')
 else if(['short','bear','both','switch','flat'].includes(settings.mode))notes.push('缺少借券資料，這次略過了所有做空機會。')
 if(s.write)notes.push(s.write+' 筆因長期沒有價格或下市，按全額虧損計。')
 if(s.skip||s.delayed)notes.push('略過 '+(s.skip||0)+' 筆，延後退出 '+(s.delayed||0)+' 次。')
 $('notes').innerHTML=notes.map(s=>'<p class="notice">'+s+'</p>').join('')+'<p>過去的結果不代表以後也會一樣。橫向滑動表格可以看更多欄位。</p>'
 cursor=-1;$('tableMode').value='annual';show();plot()
 if(current==='trial')$('result').scrollIntoView({block:'start'})
}
form.onsubmit=async e=>{
 e.preventDefault();if(!ready||busy)return
 const opt=Object.fromEntries(fields.map(f=>f()))
 for(const k of ['timing','slots','capital'])opt[k]=+el(k).value
 for(const k of ['from','to'])opt[k]=asNum(el(k).value)
 disable(true);message('err','正在逐日計算買賣和費用…')
 try{
 r=await api('simulate',opt);settings=draft=opt;dirty=false;$('sort').value=opt.rank
 message('err','');result();await observe()
 }catch(e){message('err',e.message)}finally{disable(false)}
}
$('backup').onclick=async()=>{try{download(JSON.stringify(await api('backup')),'TWBox-account-'+config.latest+'.json')}catch(e){message('restoreMsg',e.message)}}
$('restore').onchange=async e=>{
 const f=e.target.files[0];if(!f||busy)return
 disable(true)
 try{
 if(f.size>4000000)throw Error('請選擇先前下載的帳本備份。')
 await api('restore',JSON.parse(await f.text()));await observe();message('restoreMsg','已還原練習帳戶。')
 }catch(e){message('restoreMsg',e.message)}finally{e.target.value='';disable(false)}
}
$('export').onclick=()=>{if(r)download(JSON.stringify({format:'twbox-1',universe:chosen,...r}),'TWBox-'+r.date+'.json')}
function boot(){
 if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>{})
 create();navigator.serviceWorker?.addEventListener('message',e=>{if(e.data==='daily')page('cloud781');if(e.data==='monitor')page('live')});page(recipe783||location.search.includes('cloud=1')?'cloud781':location.search.includes('push=1')?'live':want43?'compare43':'home');let prev=null
 try{prev=JSON.parse(localStorage.getItem('twbox-selection'))}catch{}
 load(prev)
 const check=()=>{if(ready&&!busy&&!document.hidden&&['home','scan','account'].includes(current)&&Date.now()-refreshAt>900000)load(chosen,true)}
 document.addEventListener('visibilitychange',check);setInterval(check,120000)
 window.onresize=plot;$('plot').parentElement.ontoggle=plot
}
const presets=[
 ['量變大','今天成交量至少是前 20 天平均的 1.5 倍，最近 20 天表現不輸大盤。例如平常成交 100 張，今天要有至少 150 張。',{minVR:1.5,minRS:0}],
 ['量增且領先','成交量至少變成兩倍，而且近 20 天贏大盤至少 5 個百分點。例如大盤漲 3%，股票至少漲 8%。',{minVR:2,minRS:5}],
 ['整理後漲','前高比前低高出不超過 12%，成交量至少多一半，近 20 天不輸大盤。例如在 100 至 112 元間整理後，收盤漲過 112 元。',{minVR:1.5,minRS:0,maxWidth:12}],
 ['波動分數較低','量變大、近 20 天不輸大盤，再排除波動分數超過 45 的股票。例如 40 分會留下，50 分會略過。',{minVR:1.5,minRS:0,maxRisk:45}],
 ['大盤也漲','股票突破前高，成交量至少多一半，近 20 天不輸大盤，且加權指數也超過前三個完整月份的最高點。例如前高 2 萬點，今天收在 20,100 點。',{minVR:1.5,minRS:0,mode:'bull'}],
 ['近期強勢','量多一半，近 20 天領先大盤至少 10 個百分點，且突破至少 2%。例如前高 100 元，收盤至少 102 元。',{minVR:1.5,minRS:10,minBreak:2}],
 ['所有向上突破','前一天還在區間內，今天收盤高過已確認的前高。例如前高 100 元，今天收在 101 元。仍須有至少 21 天資料且前 20 天合計成交至少一千萬股。',{}]
]
const filter=$('filter'),field=k=>filter.elements.namedItem(k),inputs=['minVR','minRS','maxWidth','minBreak','maxRisk','priceMin','priceMax']
const emptyRules={minVR:0,minRS:-999,maxWidth:10000,minBreak:0,maxRisk:100,mode:'long',rank:'score',priceMin:0,priceMax:1e9}
let pickIndex=0,historyMode=false,tracking=false,queryNow,atPage=0,saved=null,noticeRows=[],newsKey='',recentExperiment=null
const price=v=>num(v,2),signed=(n,u='')=>n==null?'—':(n>0?'+':'')+num(n)+u
const spanText=()=>message('spanLabel',$('since').value+' 至 '+$('until').value)
function storage(k,v){try{if(v===undefined)return JSON.parse(localStorage.getItem(k));if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,JSON.stringify(v));return true}catch{return false}}
function panel(id,i){[...$(id).children].forEach((b,n)=>b.setAttribute('aria-pressed',String(i===n)))}
function setMode(h){
 historyMode=h;panel('periodTabs',+h);$('past').hidden=!h
 $('since').disabled=$('until').disabled=!h
}
function chooseSet(i,custom){
 pickIndex=i;const [label,desc,rules]=presets[i],r=custom||rules
 $('otherSet').value=i
 panel('presetList',[0,2,4].indexOf(i))
 for(const k of inputs)field(k).value=r[k]===emptyRules[k]&&k!=='minRS'?'':r[k]===-999?'':r[k]??''
 field('mode').value=r.mode||'long';field('rank').value=r.rank||'score'
 message('presetTitle',label+'是什麼？');message('presetWhy',desc+' 所有組合都要求向上突破。')
}
function rules(){
 const v={...emptyRules}
 for(const k of inputs)if(field(k).value!=='')v[k]=Number(field(k).value)
 v.rank=field('rank').value;v.mode=field('mode').value
 if(v.priceMin>v.priceMax)throw Error('最低股價不能超過最高股價。')
 return {rules:v,word:$('filterWord').value.trim(),preset:pickIndex}
}
function setYears(){
 const from=+$('yearA').value,to=+$('yearB').value
 $('since').value=iso(Math.max(config.first,from*10000+101));$('until').value=iso(Math.min(config.latest,to*10000+1231));spanText()
}
$('yearA').onchange=()=>{if($('yearA').value>$('yearB').value)$('yearB').value=$('yearA').value;setYears()}
$('yearB').onchange=()=>{if($('yearB').value<$('yearA').value)$('yearA').value=$('yearB').value;setYears()}
for(const k of ['since','until'])$(k).onchange=()=>{if($(k).value)$(k==='since'?'yearA':'yearB').value=$(k).value.slice(0,4);spanText()}
for(const [i,b] of [...$('periodTabs').children].entries())b.onclick=()=>setMode(!!i)
for(const [i,b] of [...$('presetList').children].entries())b.onclick=()=>chooseSet([0,2,4][i])
$('otherSet').onchange=()=>chooseSet(+$('otherSet').value)
$('tune').oninput=e=>{if(e.target.id!=='otherSet'){panel('presetList',-1);message('presetTitle','我的條件');message('presetWhy','依照下面的數字找股票。沒有填的欄位不另外限制。')}}
function onPage(k){
 if(k!=='stock')$('back43').hidden=true
 if(k==='compare43')setTimeout(visit43,0)

 if(k!=='stock')$('back42').hidden=true
 if(k==='shapes42')visit42()

 if(k!=='stock')$('back40').hidden=true
 if(k==='market40')visit40()

 if(k==='cloud781'&&ready)sync781()
 if(k==='live')visitLive()
 if(k!=='stock')$('dailyReturn').hidden=$('labReturn').hidden=$('bxReturn').hidden=true
 if(k==='stock')requestAnimationFrame(()=>{if(!ready||busy)return;if(!graph)openChart();else drawChart()})
 if(k==='home'&&ready&&!busy&&Date.now()-refreshAt>900000)load(chosen,true)
}
const dbKey=()=> 'studioRules:'+config.mode+':'+(config.mode==='custom'?chosen.codes.join(','):config.mode==='all'?chosen.span:'pack')
function activeStock(s){
 const key=s.trim().replaceAll('臺','台'),match=config.universe.find(x=>x.id===key.split(' ')[0]||x.name&&x.name.replaceAll('臺','台')===key)
 if(match)return match.id
 const a=config.universe.filter(x=>key&&x.name.replaceAll('臺','台').includes(key))
 if(a.length===1)return a[0].id
 throw Error(a.length?'找到多檔符合的股票，請輸入完整代號。':'找不到這檔股票，請輸入 4 位數代號或完整名稱。')
}
const dateBefore=n=>config.dates[Math.max(0,config.dates.length-1-n)]
async function refreshTools(reset){
 initLab(reset);bxInit(reset)
 const end=iso(config.latest),key=dbKey()
 for(const id of ['since','until','inDate','outDate','graphEnd']){
  const b=$(id),atEnd=b.max===b.value
  b.min=iso(config.first);b.max=end
  if(reset||!b.value||atEnd)b.value=end
 }
 if(reset){
  summaries=[];$('studyResults').replaceChildren();$('sortStudy').parentElement.hidden=true;message('compareState','');graph=null;$('graphArea').hidden=true;$('tradeReport').hidden=true;queryNow=null
  $('matches').replaceChildren();$('moreHits').hidden=true
  message('hits','');message('chartError','');message('tradeError','')
  $('stockNames').replaceChildren(...config.universe.map(x=>new Option(x.name,x.id)))
  const startID=config.universe.find(x=>x.id==='2330')?.id||config.universe[0].id
  $('ticker').value=$('tradeID').value=startID
  for(const id of ['inTime','outTime']){
   const opts=[['open','開盤'],['close','收盤']]
   if(config.mode==='pack')opts.push(['5','09:05 起'],['15','09:15 起'])
   $(id).replaceChildren(...opts.map(([k,v])=>new Option(v,k)))
  }
  setTrade(false)
  for(const id of ['yearA','yearB']){
   $(id).replaceChildren()
   for(let y=Math.floor(config.latest/10000);y>=Math.floor(config.first/10000);y--)$(id).add(new Option(y+' 年',y))
  }
  setYears();setMode(false)
 }
 if(tracking)$('inDate').value=end
 saved=storage(key)
 if(!saved||!presets[saved.preset]||!saved.rules)saved=null
 if(reset){chooseSet(saved?.preset||0,saved?.rules);$('filterWord').value=saved?.word||'';$('saveFilter').checked=!!saved}
 await notifications(false);await refreshDaily();await refreshReplay();await checkDaily780();sync781()
 if(current==='bxPortfolio'&&isDaily780&&alerts780){setBook780(follow780.p,true);showBook780(alerts780)}
 if(!reset&&queryNow&&!queryNow.history){queryNow.from=queryNow.to=config.latest;await searchNow(0,false,true)}
 if(current==='stock'&&!graph)setTimeout(()=>openChart(),0)
}
async function notifications(justSet){
 if(!saved){
  message('brief','到「找股票」儲存條件，每次更新後就能看到符合的股票。')
  message('savedText','目前沒有設定盤後提醒。');return
 }
 const result=await api('findStocks',{...saved,from:config.latest,to:config.latest,limit:5})
 noticeRows=result.rows;newsKey=dbKey()+':last'
 const msg=iso(config.latest)+' 有 '+result.unique+' 檔符合你儲存的條件。'+result.rows.map(x=>x.id+' '+x.name).join('、')+(result.unique>5?' 等。':'')
 message('brief',msg);message('savedText','已儲存。取消勾選再搜尋就會停止提醒。')
 const prior=storage(newsKey)
 if(!justSet&&prior!==config.latest&&result.count&&$('news').showModal&&!$('news').open){
  message('noticeText',msg);$('news').showModal()
 }
 storage(newsKey,config.latest)
}
function goSaved(){
 if($('news').open)$('news').close()
 page('scan');setMode(false)
 if(saved&&!busy){chooseSet(saved.preset,saved.rules);$('filterWord').value=saved.word;$('saveFilter').checked=true;runSearch(false)}
}
$('readNotice').onclick=$('seeNew').onclick=goSaved;$('later').onclick=()=>$('news').close()
async function searchNow(n,scroll=true,keep=true){
 if(!keep||!queryNow){
  queryNow={...rules(),history:historyMode,from:historyMode?asNum($('since').value):config.latest,to:historyMode?asNum($('until').value):config.latest}
 }
 const x=await api('findStocks',{...queryNow,page:n});atPage=n
 message('hits',x.dates===0?'這段期間沒有交易日。':x.count?iso(queryNow.from)+(queryNow.to!==queryNow.from?' 至 '+iso(queryNow.to):'')+' · '+x.unique+' 檔，'+money(x.count)+' 次突破 · 第 '+(n+1)+' 頁':'沒有符合的突破。可試試放寬條件，或到「看圖」查單一股票。')
 $('matches').innerHTML=x.rows.map(z=>'<article class="card pick"><div class="row"><h2>'+esc(z.name)+' '+z.id+'</h2><b>'+price(z.price)+' 元</b></div><small>'+iso(z.date)+' 收盤</small><p>突破前高 '+price(z.upper)+' 元，成交量是平常的 '+num(z.vr,1)+' 倍。近 20 天比大盤'+(z.rs>=0?'多漲':'少漲')+num(Math.abs(z.rs),1)+' 個百分點。</p><div class="pair"><button data-graph="'+z.id+'" data-on="'+z.date+'">看當時走勢</button><button data-trade="'+z.id+'" data-on="'+z.date+'" class="primary">模擬買入</button></div><button data-labday="'+z.date+'" data-code="'+z.id+'" class="wide labLink">用這天的名單驗證賣法 ›</button></article>').join('')
 $('moreHits').hidden=x.count<=25;$('backHits').disabled=!n;$('nextHits').disabled=(n+1)*25>=x.count
 if(scroll)$('hits').scrollIntoView({block:'start'})
}
async function runSearch(save,n=0,keep=false){
 if(!ready||busy)return
 disable(true)
 try{
  await searchNow(n,true,keep)
  if(save){
   saved=$('saveFilter').checked?rules():null
   if(!storage(dbKey(),saved))throw Error('這個瀏覽器無法儲存條件，請檢查網站儲存空間。')
   await notifications(true)
  }
 }catch(e){message('hits',e.message);$('matches').replaceChildren();$('moreHits').hidden=true;$('hits').scrollIntoView()}finally{disable(false)}
}
filter.onsubmit=e=>{e.preventDefault();runSearch(true)}
$('nextHits').onclick=()=>runSearch(false,atPage+1,true);$('backHits').onclick=()=>runSearch(false,atPage-1,true)
$('tryRule').onclick=()=>{
 if(!ready||busy)return
 try{
 const f=rules()
 build()
 for(const k of ['mode','rank','minVR','minRS','maxWidth','minBreak','maxRisk'])el(k).value=f.rules[k]
 el('exit').value=[2,4].includes(f.preset)?'D60':'P2'
 if(historyMode){el('from').value=$('since').value;el('to').value=$('until').value}
 else el('to').value=iso(config.latest)
 dates();changed();page('trial')
 }catch(e){message('hits',e.message)}
}
$('matches').onclick=e=>{
 const b=e.target.closest('button');if(!b||busy)return
 if(b.dataset.labday)fromScan(+b.dataset.labday,b.dataset.code)
 if(b.dataset.graph)jumpChart(b.dataset.graph,+b.dataset.on)
 if(b.dataset.trade)prepareDeal(b.dataset.trade,+b.dataset.on)
}
function setTrade(live){
 tracking=live;panel('dealTabs',+live);$('sale').hidden=live
 $('inDate').disabled=$('inTime').disabled=live;$('outDate').disabled=live
 $('inDate').value=iso(live?config.latest:dateBefore(20));$('outDate').value=iso(config.latest)
 $('inTime').value=live?'close':'open';$('outTime').value='close'
 message('stepNo',live?'2':'3');message('estimate',live?'先看要花多少錢':'算算賺或賠')
 message('buyNote',live?'用最近一次收盤價，當作當時買進。確認後才扣練習金，下次更新就能在帳戶看損益。':'指定日期與價格來回看一筆假設交易。這不會動用帳戶的練習金。')
 clearDeal()
}
function clearDeal(){recentExperiment=null;$('tradeReport').hidden=true;message('tradeError','');message('recordResult','')}
for(const [i,b] of [...$('dealTabs').children].entries())b.onclick=()=>setTrade(!!i)
$('tradeForm').oninput=clearDeal
$('less').onclick=()=>{$('amountLots').stepDown();clearDeal()};$('more').onclick=()=>{$('amountLots').stepUp();clearDeal()}
function prepareDeal(id,on){
 const j=config.dates.findIndex(d=>d>on)
 setTrade(j<0);$('tradeID').value=id;page('deal')
 if(j>=0){
 $('inDate').value=iso(config.dates[j]);$('outDate').value=iso(config.dates[Math.min(j+20,config.dates.length-1)])
 message('buyNote',j===config.dates.length-1?'訊號後只有一天資料，還沒有隔日賣價。請等更新或改選更早的買入日。':'收盤後才知道突破，所以先用下一個交易日的開盤價。你可以自行改日期。')
 }
}
$('tradeForm').onsubmit=async e=>{
 e.preventDefault();if(!ready||busy)return
 disable(true);clearDeal()
 try{
 const o={id:activeStock($('tradeID').value),buy:asNum($('inDate').value),sell:asNum($('outDate').value),bt:$('inTime').value,st:$('outTime').value,lots:+$('amountLots').value,track:tracking}
 const x=await api('experiment',o);recentExperiment={o,x}
 $('tradeReport').hidden=false;$('record').hidden=!tracking
 $('tradeTotal').innerHTML='<b>'+esc(x.name)+' '+x.id+' · '+x.lots+' 張</b><div class="big '+(tracking?'':x.net>0?'earn':'loss')+'">'+(tracking?'需要 '+fmt(x.cost):(x.net>=0?'賺了 ':'賠了 ')+fmt(x.net)+'　'+signed(x.ret,'%'))+'</div>'
 $('tradeDetails').innerHTML=metric('買進價',price(x.entry)+' 元')+metric('買進共付',fmt(x.cost))+(tracking?metric('可用練習金',fmt(plan.paper.available))+metric('買進費用',fmt(x.cost-x.value)):metric('賣出價',price(x.exit)+' 元')+metric('賣出實收',fmt(x.amount))+metric('費用、稅與價差',fmt(x.fees))+metric('從高點最多跌',pc(x.dd)))
 message('tradeStory',tracking?'練習帳戶會先估算未來賣出的費用，因此剛買入也可能顯示小幅虧損。這不是實際下單。':iso(x.buy)+' 至 '+iso(x.sell)+'，相隔 '+x.days+' 個交易日。'+(x.gaps?'期間有 '+x.gaps+' 天缺價。':'')+(x.adj?'已用還原因子估計除權息後的變化，不能只用兩個股價相減。':x.exit>x.entry&&x.net<0?'雖然股價上漲，漲幅還不夠支付交易成本。':x.exit>x.entry?'賣出時股價高於買進時，交易成本會減少最後的獲利。':'賣出時價格沒有比買進高，還要支付買賣成本。')+'跌幅看買入價、期間收盤價與賣出價，未含費用。'+(x.market==null?'':'同一期間大盤漲跌 '+signed(x.market,'%')+'。'))
 $('tradeReport').scrollIntoView({block:'start'})
 }catch(e){message('tradeError',e.message)}finally{disable(false)}
}
$('record').onclick=async()=>{
 if(!ready||busy||!recentExperiment?.o.track)return
 const {o}=recentExperiment;disable(true)
 try{
 await api('paper',{action:'order',atClose:true,id:o.id,date:o.buy,lots:o.lots,latest:config.latest,side:1})
 $('record').hidden=true;await observe();message('recordResult','已記入練習帳戶。下一個交易日更新後，到「帳戶」看賺賠。')
 }catch(e){message('recordResult',e.message)}finally{disable(false)}
}
$('drawTrade').onclick=()=>{if(recentExperiment){const {o,x}=recentExperiment;jumpChart(o.id,x.sell,{buy:o.buy,sell:o.track?0:x.sell})}}


let graph=null,period=60,pointer=-1,tradeMarks=null
const canvas=$('candles')
const tickColor=x=>x>0?'#db364a':x<0?'#05816a':'#62718d'
function jumpChart(id,d,marks=null){
 $('ticker').value=id;$('graphEnd').value=iso(d);tradeMarks=marks
 if(marks)period=[20,60,120,240].find(n=>n>config.dates.indexOf(d)-config.dates.indexOf(marks.buy))||240
 page('stock');openChart()
}
$('tickerForm').onsubmit=e=>{e.preventDefault();tradeMarks=null;openChart()}
$('graphEnd').onchange=()=>{tradeMarks=null;openChart()}
$('currentDay').onclick=()=>{$('graphEnd').value=iso(config.latest);tradeMarks=null;openChart()}
$('ticker').oninput=()=>{graph=null;$('graphArea').hidden=true;tradeMarks=null}
$('useTicker').onclick=()=>{if(graph)prepareDeal(graph.id,graph.date)}
for(const [v,label] of [[20,'1 個月'],[60,'3 個月'],[120,'半年'],[240,'1 年']]){
 const b=document.createElement('button');b.textContent=label;b.dataset.span=v
 b.onclick=()=>{if(!busy){period=v;openChart()}};$('lens').append(b)
}
async function openChart(){
 if(!ready||busy)return
 disable(true);message('chartError','')
 try{
 const id=activeStock($('ticker').value),to=asNum($('graphEnd').value)
 graph=await api('profile',{id,to,span:period});pointer=-1
 const x=graph,bar=x.rows.at(-1)
 labFacts(await api('labQuote',{id,to:x.date}))
 $('graphArea').hidden=false
 message('asAt','資料看到 '+iso(to)+'　·　換日期')
 message('company',(x.name||'')+' '+x.id)
 message('lastClose',price(bar.c)+' 元');message('delta',x.change==null?'無前日價格':signed(x.change,'%'))
 $('delta').style.color=tickColor(x.change);$('delta').style.background=x.change>0?'#ffe5e9':'#ddf8ee'
 message('quoteDate',iso(x.date)+' 收盤'+(x.missing?' · 當天缺價，顯示最近可用日':'')+(x.retired?' · 下市紀錄':''))
 for(const b of $('lens').children)b.setAttribute('aria-pressed',+b.dataset.span===period)
 const lines=[]
 if(x.signal===1)lines.push('收盤剛突破前高。這代表今天比之前的高點更高，仍有可能再跌回去。')
 if(x.signal===-1)lines.push('收盤已跌破前低，近期走勢轉弱。')
 if(bar.m20)lines.push('收盤'+(bar.c>=bar.m20?'站在':'低於')+'近 20 天平均價 '+price(bar.m20)+' 元'+(bar.m60?'，'+(bar.c>=bar.m60?'高於或等於':'低於')+'近 60 天平均價 '+price(bar.m60)+' 元':'')+'。')
 if(x.volRatio!=null)lines.push('當天成交量是前 20 天平均的 '+num(x.volRatio,1)+' 倍。量大只代表買賣活躍，不保證會漲。')
 if(x.ret!=null)lines.push('這 20 天股價變動 '+signed(x.ret,'%')+'，同期大盤 '+signed(x.benchmark,'%')+'，相差 '+signed(x.ret-x.benchmark)+' 個百分點。')
 if(x.upper&&x.lower)lines.push('最近確認的高點是 '+price(x.upper.px)+' 元，低點是 '+price(x.lower.px)+' 元。要等前後各兩天才確認，之後才用來判斷突破。')
 if(x.adjusted)lines.push('這段期間有除權息等調整，圖上的舊價格已換算到所選日期。')
 if(!bar.m20)lines.push('連續資料不足 20 天，部分比較暫時無法計算。')
 $('insights').innerHTML=lines.map(s=>'<p>'+s+'</p>').join('')
 const dates=new Set(x.rows.map(a=>a.d))
 message('marks',tradeMarks?(!dates.has(tradeMarks.buy)?'買進日超出目前顯示的時間範圍。':'買、賣標記代表所選日期，實際試算價格請看交易結果。'):'在圖上滑動，查看每天的價格。')
 drawChart()
 }catch(e){graph=null;$('graphArea').hidden=true;message('chartError',e.message)}finally{disable(false)}
}
function drawChart(){
 if(!graph||!canvas.clientWidth||current!=='stock')return
 const rows=graph.rows,N=rows.length,w=canvas.clientWidth,h=canvas.clientHeight,dpr=window.devicePixelRatio||1,c=canvas.getContext('2d')
 canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);c.scale(dpr,dpr)
 const high=Math.max(...rows.map(x=>Math.max(x.h,x.m5||0,x.m20||0,x.m60||0))),low=Math.min(...rows.map(x=>Math.min(x.l,x.m5||Infinity,x.m20||Infinity,x.m60||Infinity)))
 const range=high-low||1,left=2,right=w-54,top=21,bottom=h-94,step=(right-left)/N,volBottom=h-22
 const X=i=>left+(i+.5)*step,Y=p=>top+(high-p)/range*(bottom-top)
 c.font='11px system-ui';c.textAlign='left'
 const line=(x1,y1,x2,y2,col,size=1)=>{c.strokeStyle=col;c.lineWidth=size;c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.stroke()}
 for(let i=0;i<=4;i++){
  const value=high-i*range/4,y=Y(value);line(left,y,right,y,'#dae6f3')
  c.fillStyle='#425471';c.fillText(num(value,high>999?1:2),right+4,y+4,50)
 }
 const vol=Math.max(1,...rows.map(x=>x.v)),bw=Math.max(.8,step*.68)
 c.fillStyle='#486187';c.fillText('成交量',left,bottom+22)
 line(left,volBottom,right,volBottom,'#cbdaed')
 rows.forEach((b,i)=>{
  const col=tickColor(b.c-b.o),x=X(i);line(x,Y(b.h),x,Y(b.l),col)
  c.fillStyle=col;c.fillRect(x-bw/2,Y(Math.max(b.o,b.c)),bw,Math.max(1,Math.abs(Y(b.o)-Y(b.c))))
  c.globalAlpha=.79;const v=Math.max(.6,42*b.v/vol)
  c.fillRect(x-bw/2,volBottom-v,bw,v);c.globalAlpha=1
 })
 const cursorRow=rows[pointer]||rows.at(-1),leg=[]
 for(const [key,col] of [['m5','#de8200'],['m20','#0663ef'],['m60','#8249d9']]){
  c.beginPath();c.strokeStyle=col;c.lineWidth=1.5;let active=false
  rows.forEach((b,i)=>{if(b[key]){if(active)c.lineTo(X(i),Y(b[key]));else c.moveTo(X(i),Y(b[key]));active=true}else active=false})
  c.stroke()
  leg.push('<span style="color:'+col+'">'+key.slice(1)+'日 '+(cursorRow[key]?price(cursorRow[key]):'—')+'</span>')
 }
 $('maValues').innerHTML=leg.join(' ')
 for(const [i,b] of rows.entries())if(tradeMarks&&(b.d===tradeMarks.buy||b.d===tradeMarks.sell)){
  const x=Math.max(10,Math.min(X(i),right-8)),buy=tradeMarks.buy===b.d
  c.fillStyle=buy?'#1259db':'#6843af';c.fillRect(x-9,0,18,17);c.fillStyle='white';c.textAlign='center';c.fillText(buy?'買':'賣',x,12)
  c.setLineDash([2,3]);line(x,18,x,bottom,'#5175bc');c.setLineDash([])
 }
 if(pointer>=0){c.setLineDash([3,3]);line(X(pointer),top,X(pointer),volBottom,'#233351');line(left,Y(cursorRow.c),right,Y(cursorRow.c),'#233351');c.setLineDash([])}
 c.fillStyle='#425471'
 const ids=[...new Set([0,Math.floor(N/2),N-1])]
 for(const [i,k] of ids.entries()){
  c.textAlign=i===0?'left':i===ids.length-1?'right':'center'
  c.fillText(iso(rows[k].d).slice(5),i===0?left:i===ids.length-1?right:X(k),h-4)
 }
 const b=cursorRow
 message('crossInfo',iso(b.d)+'　開 '+price(b.o)+'　高 '+price(b.h)+'　低 '+price(b.l)+'　收 '+price(b.c)+'　成交 '+money(b.v)+' 股')
}
function touchChart(e){
 if(!graph)return
 const x=e.clientX-canvas.getBoundingClientRect().left-2
 pointer=Math.max(0,Math.min(graph.rows.length-1,Math.floor(x/(canvas.clientWidth-56)*graph.rows.length)))
 drawChart()
}
canvas.onpointerdown=touchChart
canvas.onpointermove=touchChart
canvas.onkeydown=e=>{if(!graph||!['ArrowRight','ArrowLeft'].includes(e.key))return;e.preventDefault();pointer=Math.min(graph.rows.length-1,Math.max(0,(pointer<0?graph.rows.length-1:pointer)+(e.key==='ArrowRight'?1:-1)));drawChart()}
window.addEventListener('resize',drawChart)


const combinations=presets.slice(0,6).flatMap((a,i)=>['P2','D20','D60'].map(exit=>({i,exit,label:a[0]+' · '+(exit==='P2'?'跌破低點賣':exit.slice(1)+' 天賣')})))
let summaries=[]
const comparisonOptions=x=>({...config.init,...presets[x.i][2],exit:x.exit,from:20190101,to:20251231})
$('compareNow').onclick=async()=>{
 if(busy||!ready)return
 if(config.mode!=='pack'){message('compareState','完整歷史資料開通後，才能比較 2019 至 2025 年的表現。');return}
 disable(true)
 try{
  const batch=[]
  for(const [k,x] of combinations.entries()){
   message('compareState','正在核對 '+(k+1)+' / 18 組…')
   const s=await api('measure',comparisonOptions(x))
   batch.push({...x,k,...s})
  }
  summaries=batch
  $('sortStudy').parentElement.hidden=false;showComparison()
  message('compareState','18 組已算完。點一組可以把條件帶回找股票，或看逐筆交易。')
 }catch(e){message('compareState',e.message)}finally{disable(false)}
}
function showComparison(){
 const key=$('sortStudy').value
 $('studyResults').innerHTML=[...summaries].sort((a,b)=>key==='dd'?a.dd-b.dd:b[key]-a[key]).map(s=>'<div><b>'+s.label+'</b><small>完成 '+s.n+' 筆 · 賺錢比例 '+pc(s.win)+'</small><p>每年複利 '+pc(s.cagr)+'　最多跌 '+pc(s.dd)+'<br>同投入比例的大盤每年 '+pc(s.mixCagr)+'</p><div class="pair"><button data-choose="'+s.k+'">用來找股票</button><button data-audit="'+s.k+'">看試算明細</button></div></div>').join('')
}
$('sortStudy').onchange=showComparison
$('studyResults').onclick=e=>{
 if(busy||!ready)return
 const b=e.target.closest('button');if(!b)return
 const item=combinations[Number(b.dataset.choose??b.dataset.audit)]
 if(!item)return
 if(b.hasAttribute('data-choose')){
  chooseSet(item.i);setMode(false);$('filterWord').value='';$('study').open=false;filter.scrollIntoView()
  message('savedText','已套用買進條件。按「找出股票」查看，不會自動買進。')
 }else{
  build();const opt=comparisonOptions(item)
  for(const k of ['from','to'])el(k).value=iso(opt[k])
  for(const k of ['mode','minVR','minRS','minBreak','maxWidth','maxRisk','exit'])el(k).value=opt[k]
  dates();changed();page('trial');form.requestSubmit()
 }
}


const labSpec={
 box:['b'],hi:['b',20,2,100,1,'天'],vol:['b',1.5,.1,100,.1,'倍'],liquid:['b',500,1,1e7,1,'張'],min:['b',10,.01,1e6,.01,'元'],max:['b',120,.01,1e6,.01,'元'],rise:['b',2,0,100,.1,'%'],rs:['b',5,-100,1000,.1,'點'],above:['b',20,2,100,1,'天'],stack:['b'],up:['b'],small:['b',3,.1,100,.1,'%'],market:['b'],positive:['b'],strong:['b',55,1,100,1,'分'],weak:['bs',35,1,100,1,'分'],fast:['b'],boll:['b'],inflow:['b'],gap:['b',3,0,100,.1,'%'],
 stop:['s',7,.1,99,.1,'%'],take:['s',15,.1,5000,.1,'%'],trail:['s',8,.1,99,.1,'%'],days:['s',20,1,5000,1,'天'],below:['s',20,2,100,1,'天'],down:['s'],low:['s',10,2,100,1,'天'],swing:['s'],atr:['s',3,.1,100,.1,'倍'],slow:['s'],drop:['s'],hot:['s',75,1,100,1,'分'],outflow:['s'],burst:['s',2,.1,100,.1,'倍'],slump:['s',4,.1,99,.1,'%'],bear:['s'],target:['s',100,.01,1e6,.01,'元'],floor:['s',50,.01,1e6,.01,'元'],lost:['s']
}

const lessons={
 box:['突破前一個山頭','box','股價原本在兩個價位間來回，今天收盤站上最近的山頭。','前後各兩天都比中間低，才認定是山頭。谷底相反。昨天在兩者之間，今天收得比山頭高。沿用研究條件，前 20 天平均每天至少 500 張。例：在 90 到 100 元間整理，今天收 101 元。'],
 hi:['收盤創新高','box','今天收盤，比前面這段日子裡最高的價格還高。','不把今天算進舊紀錄。例如前 20 天最高到 100 元，今天盤中到 102 元，收在 99 元就不算。收 101 元才算。','channel'],
 vol:['今天買賣更熱絡','vol','今天成交的張數，是前 20 天平均的幾倍？','今天的量除以前 20 天平均量。平常 1,000 張，今天 1,500 張就是 1.5 倍。量大也可能是很多人急著賣。'],
 liquid:['平常就有人買賣','vol','前 20 天平均每天至少成交幾張？','合計前 20 天成交股數，除以 20 再除以 1,000。平均 500 張，仍不代表任何價格都賣得掉。'],
 min:['股價至少多少','up','排除收盤價太低的股票。','用當天實際收盤價。設 10 元，收在 9.9 元就不選。價格低不代表便宜。'],
 max:['股價不超過多少','down','想控制買一張需要的錢，從這裡設定。','一張通常是 1,000 股。若上限 100 元，一張約 10 萬元，還要留手續費和隔天漲價的空間。'],
 rise:['今天漲了多少','up','今天收盤比昨天收盤至少漲幾％？','今天收 102 元，昨天收 100 元，漲幅就是 2%。有配息或分割時會依已知資料換算。'],
 rs:['跑贏大盤','cross','過去 20 天，這檔股票比大盤多漲幾個百分點？','股票漲 8%，大盤漲 3%，相差 5 個百分點。股票跌 2%、大盤跌 7% 也會符合。'],
 above:['站上平均價','cross','收盤高於最近幾天的平均收盤價。','把每天收盤價加起來除以天數，含今天。這條線叫均線（MA）。例如 9、10、11 元平均 10 元，今天 11 元在它上方。','sma'],
 stack:['短、中、長線都排好','stack','5 天平均價高於 20 天，20 天又高於 60 天。','例如三條線是 110、105、100 元。最近價格比更早的高，但三條線不一定都在上升。','sma'],
 up:['短線剛追過長線','cross','5 天平均價今天剛從下方超過 20 天平均價。','昨天短線低於或等於長線，今天高於長線，俗稱黃金交叉。早就超過的不算，盤整時可能反覆交叉。','sma'],
 small:['最近起伏比較小','range','每天常見的波動，相對於股價不能太大。','ATR 把當天高低價、昨天收盤放一起，取最高減最低。先平均 14 天，以後昨天占 13 份、新一天占 1 份。ATR 2 元、收盤 100 元就是 2%。','atr'],
 market:['大盤越過前三個月高點','box','今天大盤收盤超過前 3 個完整月份的最高點。','大盤是台灣加權指數。例：前三個月最高 20,000 點，今天收 20,100 點就符合。不等本月結束。'],
 positive:['今天收得比開盤高','up','收盤價比當天一開始的價格高。','開 50 元、收 51 元就符合。昨天若收 52 元，今天仍然比昨天跌。'],
 strong:['最近上漲力道強','up','RSI 分數至少達到設定值。分數愈高，上漲力量占比愈高。','把每天的漲、跌幅度分開，分別從 14 天平均開始，之後舊值占 13 份、新增占 1 份。平均漲 3 元、跌 1 元，3 除以 4 得 75 分。不是 75% 勝率。','RSI'],
 weak:['最近跌得比較多','down','RSI 分數降到指定值或更低。','同樣用 14 天起算，平均漲 1 元、跌 3 元，漲的部分占四分之一，得 25 分。沒漲也沒跌視為 50 分。低分不代表馬上反彈。','RSI'],
 fast:['上漲動力剛轉強','cross','MACD 快線今天剛超過自己的平均線。','近期價格給較多重量。12 天和 26 天的加權平均價相減得到快線，再算它的 9 天加權平均。昨天快線沒超過，今天超過才算。例：差距從 −0.2 變 +0.1。','macd'],
 boll:['衝出平常的價格範圍','band','收盤比布林通道的上緣還高。','以 20 天平均價為中線，算出收盤價有多分散（標準差），上、下各取兩倍。平均 100、標準差 3，上緣就是 106，收 107 才超過。','bollinger-bands'],
 inflow:['上漲日成交量較多','vol','近 5 天，漲的日子合計成交量比跌的多。','OBV 的做法是漲日加成交量、跌日減、平盤不動。看最近 5 天增減。漲日合計 800 張，跌日合計 500 張，差 +300 張。這不等於資金流入。','obv'],
 gap:['開盤沒有跳太遠','range','開盤和昨天收盤的差距不超過設定比例。','昨天收 100 元，限制 3%，今天開 97 到 103 元都可以。'],
 stop:['跌到這裡就停損','down','收盤比買進價低到設定比例，準備賣出。','買在 100 元，設 7%，收 93 元就觸發。隔天若開 90 元才賣到，會虧超過 7%，另有費用。'],
 take:['賺到目標就賣','up','收盤比買進價高到設定比例，準備賣出。','買在 100 元，設 15%，收 115 元就觸發。這是價格漲幅，最後賺多少要看成交價與費用。'],
 trail:['從最高點回落就賣','trail','從買價或買進後最高收盤價往下算，跌了多少？','買在 100 元，最高收 120 元，回落 5% 就是 114 元。沒有漲過也會從 100 元開始算。'],
 days:['最多想放幾天','time','從買進日算第 1 天，數到指定交易日就準備賣。','設 3 天，週一買進、週三收盤觸發，最早週四賣。假日不算，市場有開但個股暫停交易時會等恢復報價。'],
 below:['跌到平均價下方','fall','收盤低於這幾天的平均收盤價。','把含今天的收盤價相加除以天數。20 天平均 100 元，今天收 99 元就符合，不用等剛好穿過去。','sma'],
 down:['短線剛跌到長線下方','fall','5 天平均價剛從上方跌破 20 天平均價。','昨天短線高於或等於長線，今天變得比它低。俗稱死亡交叉，反應比較慢，可能已經跌了一段。','sma'],
 low:['跌破最近低點','down','收盤比之前這幾天出現過的最低價還低。','前 10 天最低到 90 元，今天收 89 元才符合。比較範圍不含今天。','channel'],
 swing:['跌破最近一個谷底','trough','收盤低於最近已經確認的轉折低點。','例如低價依序 95、93、90、91、92 元，兩邊各兩天都較高，第五天才確認 90 元。之後收低於 90 就觸發。'],
 atr:['按每天的起伏留空間','trail','從買價或買後最高收盤往下，留幾倍平常波動。','ATR 把昨天收盤和今天高低價一起算最大距離，先平均 14 天，再用舊值 13 份、新值 1 份更新。最高收 100 元，今天 ATR 2 元，3 倍就是跌到 94 元。距離會隨波動改變。','atr'],
 slow:['上漲動力剛轉弱','fall','MACD 快線今天剛低於自己的平均線。','近期價格占比較重。12 天與 26 天的加權平均價差叫快線，再算它 9 天加權平均。快線減平均從 +0.2 變 −0.1 就符合。','macd'],
 drop:['跌出平常的價格範圍','lower','收盤低於布林通道下緣。','最近 20 天平均減兩倍標準差（價格分散程度）。平均 100 元、標準差 3 元，下緣就是 94 元，收 93 元就符合。','bollinger-bands'],
 hot:['最近漲得很快','up','RSI 分數達到設定值，先把股票賣掉。','用 14 天平均漲跌起算，之後每天用 1/14 新變化更新。平均漲 4 元、跌 1 元，上漲占 80 分。趨勢強時可能很早賣掉。','RSI'],
 outflow:['下跌日成交量較多','vol','近 5 天跌的日子合計成交量比漲的多。','OBV 漲日加量、跌日減量、平盤不計。例如漲日 300 張、跌日 800 張，五天累計少 500 張。','obv'],
 burst:['放量下跌','burst','今天收得比昨天低，成交量又特別大。','平常前 20 天平均 500 張，今天 1,000 張又收低，就是 2 倍量下跌。'],
 slump:['一天跌太多','down','今天收盤比昨天收盤下跌至少幾％？','昨天收 100 元，設 4%，今天收在 96 元或更低就符合。這裡和昨天比，不跟買價比。'],
 bear:['大盤跌破前三個月低點','down','加權指數低於前 3 個完整月份的最低點。','例如前三個月最低 18,000 點，今天收在 17,900 點就符合。個股即使沒跌也會觸發。'],
 target:['股價到指定高價','up','實際收盤達到這個價錢或更高。','設 100 元，收 100 就賣。這個價錢套用到每一檔，多檔不同價格時可改用漲幅。'],
 floor:['股價到指定低價','down','實際收盤到這個價錢或更低。','設 50 元，收 49 元就符合。股票分割後也照當天牌價比，請留意。'],
 lost:['跌回選股日價格下方','fall','買進後，收盤比當初選它的那天還低。','選股當天收 100 元，隔天買在 105 元。之後收在 99 元就觸發。']
}
const labCopy={
 hi:'收盤超過前 # 最高價',vol:'成交量至少是平常的 #',liquid:'前 20 天平均至少 #',min:'收盤至少 #',max:'收盤最多 #',rise:'今天至少漲 #',rs:'比大盤多漲至少 #',above:'站上 # 平均價',small:'平常起伏不超過 #',strong:'上漲力道至少 #',weak:'上漲力道不超過 #',gap:'開盤跳動不超過 #',stop:'比買進價跌 #',take:'比買進價漲 #',trail:'從高點回落 #',days:'已持有 #',below:'低於 # 平均價',low:'跌破前 # 最低價',atr:'從高點跌了平常波動的 #',hot:'上漲力道至少 #',burst:'收低且成交量放大到 #',slump:'一天跌了 #',target:'收盤至少 #',floor:'收盤不超過 #'
}
function labLabel(k,v){return labCopy[k]?labCopy[k].replace('#',v+' '+labSpec[k][5]):lessons[k][0]}
function labPic(k){
 const type=lessons[k][1],neg=['fall','down','lower','burst','trough'].includes(type)
 const line=({trail:'4,49 18,34 26,39 48,12 56,19 65,8 88,34',stack:'4,32 25,18 37,20 60,10 87,6',range:'4,32 18,23 28,34 45,21 59,27 68,20 88,31',box:'4,48 17,29 29,40 42,25 54,36 65,22 73,32 88,7',trough:'4,9 23,20 32,34 47,18 57,29 68,12 88,47',time:'5,45 25,45 25,33 46,33 46,20 67,20 67,9 88,9'})[type]||(neg?'5,9 17,20 26,13 42,29 54,23 68,40 75,34 88,49':'4,49 18,34 29,41 46,22 55,29 70,14 79,20 88,6')
 const color=neg?'#078360':type==='trail'?'#e44d37':'#0069fa'
 const guide=({cross:'M3 31L89 23',fall:'M3 23L89 31',trail:'M42 9H91',box:'M3 21H91',trough:'M3 34H91',stack:'M4 41L88 21M4 50L88 38',range:'M3 16H91M3 39H91',band:'M3 30Q42 7 91 15M3 54Q45 40 91 46',lower:'M3 13Q42 8 91 17M3 39Q44 27 91 41',time:''})[type]??'M3 32H91'
 const end=line.split(' ').pop().split(',')
 return '<svg class="labPic" aria-hidden="true" viewBox="0 0 94 58">'+(type==='vol'||type==='burst'?[10,17,13,18,22,13,19,33,47].map((h,i)=>'<rect x="'+(i*10+3)+'" y="'+(54-h)+'" width="7" height="'+h+'" rx="1.5" fill="'+(i===8?color:'#7bc7ff')+'"/>').join(''):'<polygon fill="'+color+'" opacity=".09" points="'+line+' 88,55 4,55"/><polyline stroke="'+color+'" stroke-width="3.5" fill="none" stroke-linejoin="round" points="'+line+'"/><circle cx="'+end[0]+'" cy="'+end[1]+'" r="4.6" fill="'+color+'"/>')+'<path d="'+guide+'" fill="none" stroke="#6178a3" stroke-width="2.2" stroke-dasharray="4 3"/></svg>'
}
function labExplain(k){
 const [title,,brief,how,ref]=lessons[k],url=ref==='channel'?'https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-overlays/price-channels':'https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide/'+ref
 $('labInfo').innerHTML='<h2>'+title+'</h2>'+labPic(k)+'<small>走勢示意，與實際股價無關</small><p>'+brief+'</p><div class="tip"><b>怎麼判斷？</b><p>'+how+'</p></div>'+(ref?'<p><a href="'+url+'" target="_blank" rel="noreferrer">閱讀原理（英文）↗</a></p>':'')
 if(watchMin&&labStep===3&&touchKinds.includes(k)&&($('watchScope').value==='all'||!['target','take'].includes(k)))$('labInfo').insertAdjacentHTML('afterbegin','<p class="tip">你已啟用盤中回放。下方用收盤舉例，這次改用每分鐘的高低價，觸發後等下一根有成交的分 K 試賣。</p>');$('labLesson').showModal()
}

let labStep=1,labSide='b',labScroll=0,labLimit=12,labResult=null,labPending=null
const lab={buy:{hi:20,vol:1.5},sell:{stop:7,take:15,days:20},any:false,all:false,equal:true,orders:{},rows:[],oldScan:null}
const ruleKey=s=>s==='b'?'buy':'sell',logicKey=s=>s==='b'?'any':'all'
const ruleText=r=>Object.entries(r).map(([k,v])=>labLabel(k,v)).join('、')||'不另加條件'
const labN=n=>Number.isFinite(n)?num(n):'—',labMoney=n=>(Math.round(n)>0?'+':'')+money(n)+' 元'
const labErr=s=>{message('labError',s);if(s)$('labError').scrollIntoView({block:'center'})}
function labStage(n,top=true){
 labStep=n;labErr('');message('labSaved','')
 ;['One','Two','Three','Four'].forEach((s,i)=>$('lab'+s).hidden=i!==n-1)
 $('labPath').innerHTML=['選條件','挑股票','設賣法','看結果'].map((s,i)=>'<button data-step="'+(i+1)+'" '+(i+1>n?'disabled':i+1===n?'aria-current="step"':'')+'><i>'+(i+1<n?'✓':i+1)+'</i>'+s+'</button>').join('')
 message('labBack',n===1?'‹ 回首頁':'‹ 上一步')
 if(n===1){message('labGuide','');renderRules('b');$('labFloat').hidden=true}
 if(n===2)drawPicks()
 if(n===3){
  const next=config.dates[config.dates.indexOf(lab.date)+1]
  message('labPlan',iso(lab.date)+' 選出 '+Object.keys(lab.orders).length+' 檔，'+iso(next)+' 試買。每天收盤檢查一次，符合時最快下一個交易日賣。')
  $('labEnd').min=iso(next)
  if(asNum($('labEnd').value)<next)$('labEnd').value=iso(config.latest)
  watchMode(watchMin&&config.unlocked&&lab.next>=20230523&&lab.next<=config.minuteLast)
 }
 if(top&&current==='lab')window.scrollTo(0,0)
}
function initLab(reset){
 if(!config?.dates)return
 const ds=config.dates
 $('labDate').min=iso(config.first);$('labDate').max=iso(ds.at(-2));$('labEnd').max=iso(config.latest)
 if(reset||!$('labDate').value){watchMode(false);
  lab.oldScan=null;lab.rows=[];lab.orders={};labResult=null
  $('labDate').value=iso(dateBefore(Math.min(60,Math.max(2,Math.floor(ds.length/2)))))
  $('labEnd').value=iso(config.latest);$('labAt').value='open'
  panel('labSize',0);lab.equal=true;labStage(1,false)
 }
 $('labDates').innerHTML=[10,20,60,120,240].filter(x=>x<ds.length).slice(-3).map(x=>'<button data-ago="'+x+'">'+x+' 天前</button>').join('')
 message('labSpan','可選 '+iso(config.first)+' 到 '+iso(ds.at(-2))+'。快捷鍵按交易日倒數。')
 for(const op of $('labAt').options)if(op.value!=='open')op.disabled=config.mode!=='pack'
 message('labMinute',config.mode==='pack'?'分鐘價從 2023-05-22 到 '+iso(config.minuteLast)+'。選指定時間後 10 分鐘內第一筆可用價格，沒資料就不假設成交。':'目前使用公開日線，只有開盤價可選。')
}
function oldSummary(x){
 const r=x.rules
 return '沿用「找股票」的突破名單'+[x.word,r.mode==='bull'?'大盤向上':'',r.minVR?'量至少 '+r.minVR+' 倍':'',r.minRS>-999?'比大盤多漲至少 '+r.minRS+' 點':'',r.maxWidth<1e4?'高低差最多 '+r.maxWidth+'%':'',r.minBreak?'突破至少 '+r.minBreak+'%':'',r.maxRisk<100?'風險最多 '+r.maxRisk+' 分':'',r.priceMin?'至少 '+r.priceMin+' 元':'',r.priceMax<1e9?'最多 '+r.priceMax+' 元':''].filter(Boolean).map(x=>' · '+esc(x)).join('')
}
function renderRules(side){
 const isBuy=side==='b',node=$(isBuy?'labBuy':'labSell'),r=lab[ruleKey(side)],ks=Object.keys(r),flag=lab[logicKey(side)]
 const intra=!isBuy&&watchMin
 const logic=flag===isBuy?'任一':'全部'
 if(isBuy){
  $('labImported').hidden=!lab.oldScan
  if(lab.oldScan)$('labImported').innerHTML=oldSummary(lab.oldScan)+'<button class="wide" id="labDetach">改從所有股票挑</button>'
 }
 node.innerHTML='<div class="labLogic"><strong>'+ks.length+' 個條件</strong><button data-logic="'+side+'" '+(intra?'disabled':'')+'>'+logic+'符合 '+(intra?'':'⇄')+'</button></div><small>'+(isBuy?(flag?'至少中一項就列出。':'每一項都要符合才列出。'):(flag?'同一天必須全部符合才準備賣，連停損也會等。':'只要有一項符合就準備賣，不用等其他條件。'))+'</small>'+
 ks.map(k=>{const s=labSpec[k],live=intra&&touchKinds.includes(k)&&($('watchScope').value==='all'||!['target','take'].includes(k))
 return '<article class="card labRule">'+labPic(k)+'<div><strong>'+lessons[k][0]+'</strong>'+(intra?'<span class="inBadge">'+(live?'盤中':'收盤')+'</span>':'')+'<p>'+(live?lessons[k][2].replace('收盤','盤中價格').replace('實際盤中價格','盤中價格'):lessons[k][2])+'</p>'+(s.length>1?'<div class="labInput"><input type="number" inputmode="'+(s[4]===1?'numeric':'decimal')+'" step="any" aria-label="'+lessons[k][0]+'" min="'+s[2]+'" max="'+s[3]+'" value="'+Number(r[k])+'" data-val="'+k+'" data-side="'+side+'"><b>'+s[5]+'</b></div>':'')+'</div><div><button class="labQ" data-lesson="'+k+'" aria-label="了解'+lessons[k][0]+'">?</button><button class="labQ" data-remove="'+k+'" data-side="'+side+'" aria-label="移除'+lessons[k][0]+'">×</button></div></article>'}).join('')+
 (!ks.length?'<p class="tip">'+(isBuy?'目前不加限制，列出當天有交易的股票。':'請選至少一種賣法。')+'</p>':'')+
 '<button class="wide labAdd" data-add="'+side+'">＋ 選擇更多'+(isBuy?'選股':'賣出')+'條件</button>'
 const arr=isBuy?[{hi:20,vol:1.5},{stack:true,small:3},{}]:[{stop:7,take:15,days:20},{trail:8,swing:true},{}]
 panel(isBuy?'labPresets':'labExitPresets',arr.findIndex(x=>JSON.stringify(x)===JSON.stringify(r)&&!flag))
}
function checkRules(side){
 for(const [k,v] of Object.entries(lab[ruleKey(side)])){
  const s=labSpec[k]
  if(s.length>1&&(!Number.isFinite(v)||v<s[2]||v>s[3]||s[4]===1&&!Number.isInteger(v)))throw Error(lessons[k][0]+'請填 '+s[2]+' 到 '+s[3]+s[5]+(s[4]===1?'，限整數。':'。'))
 }
}
for(const side of ['b','s']){
 const b=side==='b'
 ;[...$(b?'labPresets':'labExitPresets').children].forEach((btn,i)=>btn.onclick=()=>{
  lab[ruleKey(side)]=(b?[{hi:20,vol:1.5},{stack:true,small:3},{}]:[{stop:7,take:15,days:20},{trail:8,swing:true},{}])[i]
  lab[logicKey(side)]=false;if(b)lab.oldScan=null;labErr('');renderRules(side)
 })
}
function labOptions(){
 const word=$('labFind').value.trim().toLowerCase()
 $('labOptions').innerHTML=Object.keys(lessons).filter(k=>labSpec[k][0].includes(labSide)&&lessons[k].join(' ').toLowerCase().includes(word)).map(k=>'<div class="labOpt"><label><input type="checkbox" value="'+k+'" '+(k in labPending?'checked':'')+'>'+labPic(k)+'<span><b>'+lessons[k][0]+'</b><small>'+lessons[k][2]+'</small></span></label><button class="labQ" data-lesson="'+k+'">?</button></div>').join('')||'<p>沒有找到，試試其他字。</p>'
 message('labDone','完成選擇（'+Object.keys(labPending).length+' 項）')
}
$('labFind').oninput=labOptions
$('labOptions').onchange=e=>{
 const x=e.target,k=x.value
 if(x.checked)labPending[k]=lab[ruleKey(labSide)][k]??labSpec[k][1]??true
 else delete labPending[k]
 message('labDone','完成選擇（'+Object.keys(labPending).length+' 項）')
}
$('labClose').onclick=$('labDone').onclick=()=>{lab[ruleKey(labSide)]=labPending;$('labLibrary').close();renderRules(labSide)}
$('labUnderstood').onclick=()=>$('labLesson').close()
document.addEventListener('click',e=>{
 const btn=e.target.closest('button');if(!btn)return
 const d=btn.dataset
 if(d.lesson)labExplain(d.lesson)
 if(d.ago)$('labDate').value=iso(dateBefore(+d.ago))
 if(d.step&&+d.step<labStep)labStage(+d.step)
 if(btn.id==='labDetach'){lab.oldScan=null;renderRules('b')}
 if(d.remove){delete lab[ruleKey(d.side)][d.remove];renderRules(d.side)}
 if(d.logic&&!(watchMin&&d.logic==='s')){const k=logicKey(d.logic);lab[k]=!lab[k];renderRules(d.logic)}
 if(d.add){
  labSide=d.add;labPending={...lab[ruleKey(labSide)]};$('labFind').value=''
  message('labTitle',labSide==='b'?'想挑哪種股票？':'想在何時賣？')
  labOptions();$('labLibrary').showModal();$('labLibrary').scrollTop=0
 }
})
$('lab').oninput=e=>{
 const x=e.target,d=x.dataset
 if(d.val){lab[ruleKey(d.side)][d.val]=x.valueAsNumber;panel(d.side==='b'?'labPresets':'labExitPresets',-1)}
 if(d.lots){lab.orders[d.lots]=x.valueAsNumber;costPreview()}
 labErr('');message('labSaved','')
}
$('labBack').onclick=()=>labStep===1?page('home'):labStage(labStep-1)
function fromScan(date,id){
 lab.oldScan={rules:{...queryNow.rules},word:queryNow.word};lab.buy={};lab.any=false;lab.orders={}
 page('lab');labStage(1)
 $('labDate').value=iso(date)
 if(date===config.latest){$('labDate').value=iso(dateBefore(1));labErr('這是最新一天，還沒有隔天價格。已帶入條件，請先改選較早的一天。');return}
 labSearchNow(id)
}
const labQuery=()=>({date:lab.date,buy:lab.buy,any:lab.any,oldScan:lab.oldScan})
async function labSearchNow(pre){
 if(!ready||busy)return
 try{
  checkRules('b');labErr('')
  const date=asNum($('labDate').value),t=config.dates.indexOf(date)
  if(t<0||date>=config.latest){
   const d=config.dates.findLast(x=>x<date&&x<config.latest)
   throw Error('請選一個有隔天資料的交易日。'+(d?'可以試試 '+iso(d)+'。':''))
  }
  const query={...labQuery(),date},key=JSON.stringify(query)
  disable(true);message('labSearch','正在查看當時的價格…')
  const x=await api('labSearch',query)
  if(!x.rows.length)throw Error('這天沒有符合的股票。可以拿掉一個條件，或把「全部符合」切成「任一符合」。')
  if(key!==lab.key)lab.orders={}
  $('kitPicked').hidden=true;lab.key=key;lab.date=date;lab.rows=x.rows;lab.next=x.next
  if(pre&&x.rows.some(z=>z.id===pre))lab.orders={[pre]:1}
  $('labWord').value='';$('labSort').value='original';labLimit=12;labStage(2)
 }catch(e){labErr(e.message)}finally{message('labSearch','下一步　挑股票 →');disable(false)}
}
$('labSearch').onclick=()=>labSearchNow()
function matching(){
 const q=$('labWord').value.trim().replaceAll('臺','台'),key=$('labSort').value
 const r=lab.rows.filter(z=>(z.id+z.name).replaceAll('臺','台').includes(q))
 if(key!=='original')r.sort((a,b)=>key==='price'?a.price-b.price:(Number.isFinite(b[key])?b[key]:-Infinity)-(Number.isFinite(a[key])?a[key]:-Infinity))
 return r
}
function drawPicks(){
 const rows=matching()
 message('labCount',iso(lab.date)+' 有 '+lab.rows.length+' 檔符合')
 message('labWhen','預計 '+iso(lab.next)+' 買。'+(lab.oldScan?'依原本名單排列。':'預設按當天成交股數乘收盤價，由大到小排。')+'排在前面不代表比較會漲。')
 const ids=Object.keys(lab.orders)
 $('labRows').innerHTML=rows.slice(0,labLimit).map(z=>{
  const picked=ids.includes(z.id)
  return '<article class="card labStock '+(picked?'chosen':'')+'"><button data-chartlab="'+z.id+'"><span><strong>'+esc(z.name)+' '+z.id+' ›</strong><small>看當時線圖與分析</small></span><b>'+price(z.price)+' 元</b></button><p>成交量是平常的 '+labN(z.vr)+' 倍　·　當天 '+signed(Number.isFinite(z.change)?z.change:null,'%')+'</p><small>符合：'+(esc(z.pass.map(k=>labLabel(k,lab.buy[k])).join('、'))||'名單條件')+'</small><div class="pair"><button data-picklab="'+z.id+'" class="'+(picked?'primary':'')+'">'+(picked?'✓ 已選，取消':'＋ 選這檔')+'</button>'+(picked&&!lab.equal?'<label class="labQty"><input type="number" aria-label="張數" inputmode="numeric" min="1" value="'+Number(lab.orders[z.id])+'" data-lots="'+z.id+'"> 張</label>':'<button data-chartlab="'+z.id+'">看技術圖</button>')+'</div></article>'
 }).join('')||'<p>目前名單沒有這檔，請清空搜尋或回去修改條件。</p>'
 $('labMore').hidden=rows.length<=labLimit
 $('labHolding').innerHTML=ids.map(id=>'<button data-picklab="'+id+'">'+id+' ×</button>').join('')
 panel('labSize',lab.equal?0:1);costPreview()
}
function costPreview(){
 const ids=Object.keys(lab.orders),cap=+$('labCapital').value
 const sum=lab.rows.reduce((v,z)=>{if(!(z.id in lab.orders))return v;const n=z.price*1000*lab.orders[z.id];return v+n*.0005+n+Math.max(20,n*.001425*.6125)},0)
 message('labCost',ids.length?'已選 '+ids.length+' 檔。'+(lab.equal?'每檔最多用 '+money(cap/ids.length)+' 元。用當天收盤估整張數，買不起一張或隔天超過預算就略過。':'一張 1,000 股。按收盤價和費用估計要 '+money(sum)+' 元。'):'先勾選下方股票，或點「挑前 3 檔」試一次。')
 $('labFloat').hidden=!ids.length
 message('labFloat','已選 '+ids.length+' 檔　設定賣法 →')
 return sum
}
$('labCapital').oninput=costPreview
$('labWord').oninput=$('labSort').onchange=()=>{labLimit=12;drawPicks()}
$('labMore').onclick=()=>{labLimit+=12;drawPicks()}
;[...$('labSize').children].forEach((b,i)=>b.onclick=()=>{lab.equal=!i;drawPicks()})
$('labFirst').onclick=()=>{lab.orders=Object.fromEntries(matching().slice(0,3).map(x=>[x.id,1]));drawPicks()}
$('labClear').onclick=()=>{lab.orders={};drawPicks()}
$('labNext').onclick=$('labFloat').onclick=()=>{
 const cap=+$('labCapital').value,ids=Object.keys(lab.orders)
 if(!ids.length)return labErr('請先選至少一檔股票。')
 if(!(Number.isSafeInteger(cap)&&cap>0&&cap<=1e10))return labErr('本金請填 1 到 100 億元的整數。')
 if(!lab.equal&&ids.some(k=>!Number.isSafeInteger(lab.orders[k])||lab.orders[k]<1))return labErr('每檔請填至少一張，限整數。')
 if(!lab.equal&&costPreview()>cap)return labErr('本金不足，請減少張數或選「每檔平均分錢」。')
 labStage(3)
}
$('lab').onclick=e=>{
 const b=e.target.closest('button');if(!b)return
 const {picklab:id,chartlab:code,asof,buyday,sellday}=b.dataset
 if(id){
  if(id in lab.orders)delete lab.orders[id]
  else if(Object.keys(lab.orders).length>=20)return labErr('一次最多選 20 檔。')
  else lab.orders[id]=1
  labErr('');drawPicks()
 }
 if(code){
  labScroll=window.scrollY;$('labReturn').hidden=false;message('labReturn',labStep===2?'‹ 回到挑股票':'‹ 回到驗證結果')
  jumpChart(code,+asof||lab.date,buyday?{buy:+buyday,sell:+sellday}:null)
 }
}
$('labReturn').onclick=()=>{page('lab');window.scrollTo(0,labScroll)}
function labFacts(v){
 const facts=[['strong','上漲力道 RSI',v.rsi,' 分'],['fast','動力差 MACD',v.mac,' 元'],['small','平常波動 ATR',v.atr,' 元'],['inflow','5 天漲跌日量差',v.flow,' 張'],['boll','布林上緣',v.upper,' 元'],['drop','布林下緣',v.lower,' 元']]
 $('labFacts').innerHTML='<h2>這一天的指標</h2><small>點數字看原理。資料不足的項目顯示「—」。</small><div class="pair">'+facts.map(([k,l,n,u])=>'<button data-lesson="'+k+'"><small>'+l+' ⓘ</small>'+labN(n)+(Number.isFinite(n)?u:'')+'</button>').join('')+'</div>'
}


function labGraph(x){
 const points=x.curve,vals=points.flatMap(z=>[z.index,z.value]),hi=Math.max(...vals),lo=Math.min(...vals)
 const make=k=>points.map((z,i)=>(4+312*i/(points.length-1)).toFixed(2)+','+(5+85*(hi-z[k])/(hi-lo||1)).toFixed(2)).join(' ')
 return '<svg role="img" aria-label="期間資產變化，實線是模擬本金加賺賠，虛線是大盤" viewBox="0 0 320 100"><defs><linearGradient id="labLight" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#42e6ff" stop-opacity=".46"/><stop offset="1" stop-color="#42e6ff" stop-opacity=".02"/></linearGradient></defs><polygon points="4,97 '+make('value')+' 316,97" fill="url(#labLight)"/><polyline points="'+make('index')+'" fill="none" stroke="#c2d2fe" stroke-width="2" stroke-dasharray="4 4"/><polyline points="'+make('value')+'" stroke="#55f6ef" stroke-width="2.8" fill="none" stroke-linejoin="round"/></svg>'
}
function labReasons(z,p){
 if(z.skip)return '沒買到：'+z.skip
 if(z.write)return iso(z.write)+' 下市或換股資料不足，保守按全損列入，沒有假設賣出。'
 if(!z.signal)return '算到最後一天，仍沒等到符合的賣出條件。'
 const actual={take:signed(z.gain,'%'),stop:signed(z.gain,'%'),trail:labN(z.fall)+'%',days:z.elapsed+' 天',weak:labN(z.stats.rsi)+' 分',hot:labN(z.stats.rsi)+' 分',slump:signed(z.stats.change,'%'),burst:labN(z.stats.vr)+' 倍'}
 return z.reasons.map(k=>labLabel(k,p.sell[k])+(actual[k]?'（當天 '+actual[k]+'）':'')).join('、')+(!z.sale?'。已達條件，仍在等成交。':'')+(z.delay?' 因'+z.block+'，等了 '+z.delay+' 個交易日。':'')
}
function labDeal(z,p){
 const point=(label,date,px,at)=>'<div><small>'+(date?iso(date):'—')+'</small>'+(at?'<em>'+at+'</em>':'')+'<i></i>'+label+'<b>'+(px?price(px)+' 元':'—')+'</b></div>'
 return '<article class="card labDeal"><div class="row"><h2>'+esc(z.name)+' '+z.id+'</h2><strong class="'+(z.pnl>0?'earned':'spent')+'">'+(z.skip?'未買入':z.sale?'已賣出':z.write?'列為全損':'持有中')+'</strong></div>'+
 (z.skip?'':'<div class="row"><b>'+z.lots+' 張 · '+(z.write?'停止估值':z.hold+' 個交易日')+'</b><b>'+labMoney(z.pnl)+'（'+signed(z.ret,'%')+'）</b></div><div class="labTimeline">'+point('買進',z.buy,z.buyPrice,p.touch?'開盤':'')+point(z.touch?'盤中觸價':'達到條件',z.signal,z.trigger,p.touch?(z.touch?minuteClock(z.touch.minute):z.signal?'收盤':'—'):'')+point(z.sale?'賣出':z.write?'下市紀錄':'最後報價',z.sale||z.write||z.seen,z.write?null:z.price,p.touch?(z.sale?(minuteClock(z.soldAt)||'開盤'):'—'):'')+'</div>')+
 touchNote(z)+'<p class="tip">'+esc(labReasons(z,p))+'</p>'+
 (z.skip?'':'<small>含買進費用投入 '+money(z.cost)+' 元。買賣費用共 '+money(z.fees)+' 元'+(!z.sale&&!z.write?'（含預估賣出費用）':'')+'。'+(z.missing?'期間缺 '+z.missing+' 天報價，部分日期只能沿用舊價。':'')+'</small>')+
 '<button data-chartlab="'+z.id+'" data-asof="'+(z.sale||z.seen||p.date)+'" data-buyday="'+(z.buy||'')+'" data-sellday="'+(z.sale||0)+'" class="wide labLink">'+(z.skip?'看選股時走勢':'在走勢圖上看這筆交易')+' ›</button></article>'
}
function labFinish(p,x){
 const closed=x.list.filter(z=>z.sale),n=x.list.filter(z=>z.buy).length,best=closed.slice().sort((a,b)=>b.pnl-a.pnl)[0]
 const metric=(a,b)=>'<div>'+a+'<b>'+b+'</b></div>'
 const history=storage('labRecent777')||[],brief={date:p.date,to:p.to,cap:p.capital,ret:x.ret,dd:x.dd,pnl:x.pnl,sell:(p.all?'全部':'任一')+' · '+ruleText(p.sell),ids:Object.keys(p.orders).map(k=>k+(p.equal?'':'×'+p.orders[k])).join('、'),timing:p.touch?'開盤買 · '+(p.protect?'盤中只防跌':'盤中判斷')+(p.same?'（含買進當天）':'（從隔天起）'):$('labAt').selectedOptions[0].textContent}
 const prior=history.find(h=>h.date===p.date&&h.to===p.to&&h.cap===p.capital&&h.ids===brief.ids&&h.timing===brief.timing)
 storage('labRecent777',[brief,...history.slice(0,9)])
 $('labFour').innerHTML=(x.gaps?'<p class="gapWarn">有 '+x.gaps+' 個持股交易日缺少完整分 K，可能漏賣。以下僅供檢查，請勿用來判定哪種賣法較好。</p>':'')+'<h2>這次賺了多少？</h2><p>'+iso(p.date)+' 到 '+iso(p.to)+' · 本金 '+money(p.capital)+' 元</p><div class="labHero"><div>'+(x.open?'已賣出加上持有中估計':'已扣除交易費用')+'</div><strong>'+labMoney(x.pnl)+'</strong><div>整筆本金 '+signed(x.ret,'%')+'　·　大盤 '+signed(x.benchmark,'%')+'</div>'+labGraph(x)+'<div class="labLegend">━ 我的總資產　　 ┄ 同本金跟著大盤</div><div class="labMetrics">'+metric('買到',n+' 檔')+metric('賣出',x.sold+' 檔')+metric('賣出有賺',x.sold?x.win+' / '+x.sold:'—')+'</div></div>'+
 minSummary(p,x)+'<article class="card"><h2>錢去哪了？</h2>'+[['已賣出賺賠',labMoney(x.book)],['還有 '+x.open+' 檔，估計賺賠',labMoney(x.pending)],...(x.loss?[['列為全損',labMoney(x.loss)]]:[]),['結束時總資產',money(x.value)+' 元'],['已扣的費用與預估費用',money(x.fees)+' 元'],['從高點最多跌過',pc(x.dd)],['平均有多少錢在股票裡',pc(x.exposure)]].map(([a,b])=>'<div class="row"><span>'+a+'</span><b>'+b+'</b></div>').join('')+
 '<p class="tip">'+(!n?'沒有買到任何股票，請看下面的原因。':x.sold?'已賣 '+x.sold+' 筆，其中 '+x.win+' 筆賺錢（'+pc(x.win/x.sold*100)+'）。'+(best?.pnl>0?'若拿掉最賺的 '+best.id+'，其餘已賣合計 '+labMoney(x.book-best.pnl)+'。':''):'還沒有賣出，不能算賺錢比例。')+'</p><small>大盤用同期間加權指數漲跌，不扣費且全程投入。你的資金可能有部分沒用到。單次結果不能預測未來。</small></article>'+
 (prior?'<article class="card"><h2>跟上次比一比</h2><p>上次同一批股票和期間：'+esc(prior.sell)+'。上次 '+labMoney(prior.pnl)+'，從高點最多跌 '+pc(prior.dd)+'。</p>這次差額 '+labMoney(x.pnl-prior.pnl)+'。</article>':'')+
 '<details class="card"><summary>核對這次的買賣規則</summary><p>'+(p.oldScan?oldSummary(p.oldScan)+'。':'')+'選股（'+(p.any?'任一':'全部')+'）：'+esc(ruleText(p.buy))+'</p><p>賣出（'+(p.all?'全部':'任一')+'）：'+esc(ruleText(p.sell))+'</p><p>'+brief.timing+'，'+(p.equal?'平均分錢':'自己填張數')+'。實際成交價可能與觸發日不同。</p></details><div class="pair"><button id="labChange">換賣法再試</button><button id="labRestart">換選股日</button></div><h2 class="labHeading">逐筆看原因</h2>'+
 x.list.map(z=>labDeal(z,p)).join('')+'<div class="pair"><button id="labCSV">下載交易明細</button><button id="labJSON">匯出完整結果</button></div>'
 $('labChange').onclick=()=>labStage(3);$('labRestart').onclick=()=>labStage(1)
 $('labJSON').onclick=()=>download(JSON.stringify({params:p,result:x}),'選股驗證-'+p.date+'.json')
 $('labCSV').onclick=()=>{
  const csv=[['代號','名稱','選股日','張數','買進日','買價','達到條件','觸發參考價','觸發方式或時間','設定門檻','同分鐘雙觸','缺分K天數','賣出時間','成交日','賣價或估價','最後報價日','狀態','原因','費用','淨損益含估計','報酬率%'],...x.list.map(z=>[z.id,z.name,p.date,z.lots,z.buy,z.buyPrice,z.signal||'',z.trigger,z.touch?minuteClock(z.touch.minute):z.signal?'收盤':'',z.touch?.line,z.touch?.tie?'是':'',z.gaps||0,z.sale?(minuteClock(z.soldAt)||$('labAt').selectedOptions[0].textContent):'',z.sale||'',z.write?'':z.price,z.sale||z.seen,z.skip?'未買入':z.sale?'已賣出':z.write?'全損':'持有估計',labReasons(z,p),z.fees,z.pnl,z.ret])]
  download('\ufeff'+csv.map(a=>a.map(v=>'"'+(typeof v==='string'&&/^[=+@-]/.test(v)?"'":'')+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n'),'選股驗證-'+p.date+'.csv','text/csv')
 }
 labStage(4);attachReplay(p,x)
}
$('labGo').onclick=async()=>{
 if(busy)return
 try{
  checkRules('s')
  const to=asNum($('labEnd').value)
  if(!config.dates.includes(to)||to<=lab.date)throw Error('結束日要選比選股日晚的交易日。可用 '+iso(config.dates.findLast(d=>d<=to&&d>lab.date)||config.latest)+'。')
  const p=JSON.parse(JSON.stringify({...labQuery(),capital:+$('labCapital').value,orders:lab.orders,equal:lab.equal,sell:lab.sell,all:lab.all,to,protect:watchMin&&$('watchScope').value==='protect',at:$('labAt').value,touch:watchMin,same:watchMin&&$('sameWatch').checked}))
  disable(true);message('labGo','逐日檢查賣出條件…')
  labResult=await runWatch(p);labFinish(p,labResult)
 }catch(e){labErr(e.message)}finally{disable(false);message('labGo','開始驗證 →')}
}
const shelfKey='labMethods777'
$('labSave').onclick=()=>{
 try{
  checkRules('b');checkRules('s');if(!Object.keys(lab.sell).length)throw Error('請先設定賣出條件。')
  const all=storage(shelfKey)||[]
  if(all.length>=30)throw Error('已保存 30 種方法，請先移除一種。')
  const item={...labQuery(),protect:$('watchScope').value==='protect',touch:watchMin,same:$('sameWatch').checked,all:lab.all,sell:lab.sell,date:asNum($('labDate').value)}
  if(!storage(shelfKey,[item,...all]))throw Error('裝置沒有可用的儲存空間。')
  message('labSaved','已存到「選條件 → 我的方法」。可換日期再試。')
 }catch(e){labErr(e.message)}
}
$('labLoad').onclick=()=>{
 const arr=storage(shelfKey)||[]
 function paint(){
  $('labMethods').innerHTML=arr.map((z,i)=>'<article><b>'+iso(z.date)+' 的方法'+(z.touch?' · 盤中':' · 收盤')+'</b><p>'+(z.oldScan?oldSummary(z.oldScan)+'。':'')+'挑股票（'+(z.any?'任一':'全部')+'）：'+esc(ruleText(z.buy))+'</p><p>賣出（'+(z.all?'全部':'任一')+'）：'+esc(ruleText(z.sell))+'</p><div class="pair"><button data-use="'+i+'">套用條件</button><button data-del="'+i+'">移除</button></div></article>').join('')||'<p>還沒儲存方法，請按頁面下方的「儲存我的選法和賣法」。</p>'
 }
 paint();$('labShelf').showModal()
 $('labMethods').onclick=e=>{
  const d=e.target.dataset
  if(d.use!=null){const z=arr[+d.use];$('watchScope').value=z.protect?'protect':'all';watchMode(z.touch&&config.unlocked);$('sameWatch').checked=z.same!==false;Object.assign(lab,{buy:z.buy,sell:z.sell,oldScan:z.oldScan,any:z.any,all:z.all,orders:{}});labStage(1);$('labShelf').close()}
  if(d.del!=null){arr.splice(+d.del,1);storage(shelfKey,arr);paint()}
 }
}
$('labHide').onclick=()=>$('labShelf').close()


const labDailyKey=()=>dbKey()+':customDaily'
let latestLab=[],dailyLimit=10
function dailyList(){
 $('labNewsBody').innerHTML=latestLab.slice(0,dailyLimit).map(z=>'<button class="wide labQuote" data-readstock="'+z.id+'"><b>'+esc(z.name)+' '+z.id+' ›</b><small>'+price(z.price)+' 元　·　'+esc(z.pass.map(k=>labLabel(k,storage(labDailyKey())?.buy[k])).join('、')||'符合名單')+'</small></button>').join('')
 $('labNewsMore').hidden=dailyLimit>=latestLab.length
}
async function refreshDaily(manual=false){
 const key=labDailyKey(),q=storage(key)
 $('labDailyCard').hidden=!q
 if(!q){latestLab=[];return}
 try{
  latestLab=(await api('labSearch',{...q,date:config.latest})).rows
  const note=iso(config.latest)+' 有 '+latestLab.length+' 檔符合。'
  message('labDailyText',note+latestLab.slice(0,3).map(x=>x.id+' '+x.name).join('、'))
  message('labNewsWhen',note+'點股票看圖。')
  $('labDailyRules').innerHTML=(q.oldScan?oldSummary(q.oldScan)+'。':'')+(q.any?'任一':'全部')+'符合：'+esc(ruleText(q.buy))
  dailyLimit=10
  if(manual)message('labSaved','已啟用。'+note+'回首頁就能看，下次更換此提醒會套用新條件。')
  const fresh=storage(key+':seen')!==config.latest
  if(!manual&&fresh&&latestLab.length&&current==='home'&&!document.querySelector('dialog[open]')){
   dailyList();$('labNews').showModal()
  }
  storage(key+':seen',config.latest)
 }catch{latestLab=[];message('labDailyText','這次名單沒更新成功。請重新整理。');if(manual)message('labSaved','已儲存，請重新整理再看。')}
}
$('labFollow').onclick=async()=>{
 if(busy)return
 try{
  checkRules('b')
  if(!Object.keys(lab.buy).length&&!lab.oldScan)throw Error('請先選一個條件再開提醒。')
  if(!storage(labDailyKey(),labQuery()))throw Error('無法儲存提醒，請檢查裝置空間。')
  disable(true);await refreshDaily(true)
 }catch(e){labErr(e.message)}finally{disable(false)}
}
$('labDailyView').onclick=()=>{dailyLimit=10;dailyList();$('labNews').showModal();$('labNews').scrollTop=0}
$('labNewsClose').onclick=()=>$('labNews').close()
$('labDailyStop').onclick=()=>{storage(labDailyKey(),null);$('labDailyCard').hidden=true}
$('labNewsMore').onclick=()=>{dailyLimit+=10;dailyList()}
$('labNewsBody').onclick=e=>{const id=e.target.closest('button')?.dataset.readstock;if(!id||busy)return;$('labNews').close();jumpChart(id,config.latest)}
$('labExample').onclick=()=>{watchMode(false);
 const date=config.dates.find(d=>d>=20240601&&d<=20240607)
 $('labDate').value=iso(date||dateBefore(Math.min(60,Math.floor(config.dates.length/2))))
 $('labEnd').value=iso(date?config.dates.find(d=>d>=20240901)||config.latest:config.latest);$('labAt').value='open'
 $('labCapital').value='1000000';lab.equal=true;lab.orders={};lab.oldScan=null
 lab.buy={hi:20,vol:1.5};lab.sell={stop:7,take:15,days:20};lab.any=lab.all=false;renderRules('b')
 message('labGuide','已填入範例。往下看兩個條件，再按「下一步」和「挑前 3 檔」。')
}


let watchMin=false
const touchKinds=['stop','take','target','floor','trail']
const minuteClock=n=>n==null?'':String(9+Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')
const Kits=[
 ['小波動練習','挑最近波動小的股票。漲 8%、跌 5% 或放滿 15 天就準備賣。',{above:60,small:2.5,liquid:500},{stop:5,take:8,days:15}],
 ['突破後守平均價','挑突破前高、量增兩成的股票。跌 7%、收盤低於 20 天平均價或放滿 40 天就準備賣。',{box:true,vol:1.2},{stop:7,below:20,days:40}],
 ['創新高練停損','成交量放大到 1.5 倍、收盤超過前 20 天高點。漲 15%、跌 7% 或放滿 20 天就準備賣。',{hi:20,vol:1.5},{stop:7,take:15,days:20}]
]
function watchMode(on){
 watchMin=!!on
 panel('watchTabs',+watchMin)
 $('endNote').hidden=watchMin;$('minNote').hidden=!watchMin
 $('labAt').disabled=watchMin
 if(watchMin){$('labAt').value='open';lab.all=false}
 $('labMinute').hidden=watchMin
 message('watchDates',watchMin?'用開盤價買，逐分鐘檢查。可用期間從 2023-05-23 到 '+iso(config.minuteLast)+'，各檔資料可能不齊。':'')
 if(labStep===3){
  message('labPlan',iso(lab.date)+' 挑出 '+Object.keys(lab.orders).length+' 檔，預計 '+iso(lab.next)+' 買進。')
  renderRules('s')
 }
}
$('endOnly').onclick=()=>{labErr('');watchMode(false)}
$('eachMin').onclick=()=>{
 labErr('')
 if(!config.unlocked)return labErr('盤中回放需要完整版。請先在這個瀏覽器用原本的專屬連結開通，選完整歷史再試。')
 if(lab.next<20230523||lab.next>config.minuteLast)return labErr('這天沒有可核對的分 K。請回第一步改選 2023-05-23 之後、有分鐘資料的選股日。')
 watchMode(true)
 if(!touchKinds.some(k=>k in lab.sell))message('watchDates','請在下方加一個盤中條件，例如跌到這裡就停損。')
}
function kitExplain(){
 message('kitWhy',Kits[+$('kitMenu').value][1])
}
$('kitMenu').onchange=kitExplain
kitExplain()
$('tryKit').onclick=async()=>{
 if(!ready||busy)return
 $('watchScope').value='all';const [name,,buy,sell]=Kits[+$('kitMenu').value]
 lab.buy={...buy};lab.sell={...sell};lab.any=false;lab.all=false;lab.oldScan=null;lab.orders={};lab.equal=true
 $('labAt').value='open';$('sameWatch').checked=true
 const t=config.dates.indexOf(asNum($('labDate').value))
 const okM=config.unlocked&&t>=0&&config.dates[t+1]>=20230523&&config.dates[t+1]<=config.minuteLast
 watchMode(okM)
 if(t>=0)$('labEnd').value=iso(Math.min(config.dates[t+60]||config.latest,okM?config.minuteLast:config.latest))
 renderRules('b')
 await labSearchNow()
 if(labStep===2){
  $('labFirst').click()
  message('kitPicked',name+' · 已按成交金額估計值選前 3 檔，不足就全選。可換股票或改本金。'+(okM?'已開啟盤中判斷。':'本次用收盤判斷。'))
  $('kitPicked').hidden=false
 }
}
function minSummary(p,x){
 if(!p.touch)return ''
 const sold=x.list.filter(z=>z.soldAt!=null).length
 const other=x.compare
 return '<section class="card watchSummary"><h2>盤中賣，結果有差嗎？</h2><div class="pair"><div>盤中'+(p.protect?'只防跌':'碰價')+'<b>'+labMoney(x.pnl)+'</b><small>最多跌 '+pc(x.dd)+'</small></div><div>等到收盤<b>'+labMoney(other.pnl)+'</b><small>最多跌 '+pc(other.dd)+'</small></div></div><p>同一批股票和本金，盤中判斷'+(Math.abs(x.pnl-other.pnl)<.5?'結果相同。':(x.pnl>other.pnl?'多了 ':'少了 ')+money(Math.abs(x.pnl-other.pnl))+' 元。')+'共核對 '+x.checked+' 個持股交易日，'+sold+' 檔在觸價當天賣出。</p><small>跌幅用每天結束時的資產計算。'+(p.same?'買入日也可賣，未套用當沖稅率優惠。':'買入日不檢查盤中價。')+'</small></section>'
}
function touchNote(z){
 const a=z.touch
 const missing=z.gaps?'<p class="gapWarn">缺 '+z.gaps+' 天可核對的分 K，第一次在 '+iso(z.gapDay)+'，可能漏掉交易。</p>':''
 if(!a)return missing
 return missing+'<div class="touchNote"><b>'+minuteClock(a.minute)+' '+(a.side<0?'跌到':'漲到')+'門檻</b><p>設定的價位是 '+Number(a.line.toFixed(5)).toLocaleString('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:5})+' 元。這分鐘'+(a.side<0?'最低':'最高')+'到 '+price(a.extreme)+' 元。'+(z.soldAt!=null?'下一根有成交的分 K 在 '+minuteClock(z.soldAt)+' 開出 '+price(z.price)+' 元，按此價試賣。':z.deferred?'當天無法成交，改等後續開盤。':'')+'</p>'+(a.tie?'<small>同一分鐘上下都碰到，先後無法確認，先算下跌的條件。</small>':'')+(z.sale===z.buy?'<small>假設當天能買賣，按一般賣出稅計費。</small>':'')+'</div>'
}
async function runWatch(p){
 if(p.touch){
  if(!touchKinds.some(k=>k in p.sell&&(!p.protect||!['target','take'].includes(k))))throw Error('請加一個盤中條件，例如跌到這裡就停損。')
  if(p.to>config.minuteLast)throw Error('分 K 只到 '+iso(config.minuteLast)+'，請縮短日期或改用收盤。')
  message('labGo','正在核對分 K 和賣出時間…')
 }
 const x=await api('labRun',p)
 if(p.touch){
  const y=await api('labRun',{...p,touch:false})
  x.compare={pnl:y.pnl,dd:y.dd,sold:y.sold,ret:y.ret,list:y.list}
 }
 return x
}
$('watchScope').onchange=()=>renderRules('s')
function watchTerms(){
 return watchMin?'盤中價格只要碰到門檻就會觸發。停損和停利按買入價算，回落按買價和先前最高收盤價中較高的那個算。':''
}


const replayKey='M778:ongoing'
let watchReplay=null
async function refreshReplay(){
 const source=storage(replayKey)
 watchReplay=null
 $('replayBox').hidden=!source||!config.unlocked
 if($('replayBox').hidden)return
 $('seeReplay').disabled=true
 try{
  const p={...source,to:Math.min(config.latest,config.minuteLast)}
  if(p.to<=p.date||p.to<source.to)throw Error('這次的資料不足，暫時保留原設定。')
  const x=await api('labRun',p)
  watchReplay={x,p}
  message('replaySummary',iso(p.date)+' 選股，已重算到 '+iso(p.to)+'。已賣 '+x.sold+' 檔，還有 '+x.open+' 檔。含持有中估算 '+labMoney(x.pnl)+'。'+(x.gaps?'缺 '+x.gaps+' 個持股日分 K，結果可能不完整。':'')+(p.to<config.latest?'分 K 尚未追上日線。':''))
  $('seeReplay').disabled=false
 }catch(e){message('replaySummary',e.message||'請重新整理再試。')}
}
function attachReplay(p,x){
 if(!p.touch||!x.open)return
 const node=document.createElement('article');node.className='card'
 node.innerHTML='<h2>還沒賣完，想繼續看嗎？</h2><p>每次開啟或更新首頁，用這批股票重算到最新分 K，符合條件就記下模擬賣出。只在這個瀏覽器追蹤一組，不改練習帳戶。</p><button class="wide" id="saveReplay">'+(storage(replayKey)?'改為追蹤這一組':'接著追蹤這一組')+'</button><p id="trackingMsg" role="status"></p>'
 $('labFour').querySelector('.watchSummary').after(node)
 $('saveReplay').onclick=async()=>{
  if(busy)return
  if(!storage(replayKey,p))return message('trackingMsg','裝置空間不足，無法儲存。')
  disable(true)
  try{await refreshReplay();message('trackingMsg','已儲存。回首頁看「盤中規則追蹤」。')}finally{disable(false)}
 }
}
$('endReplay').onclick=()=>{storage(replayKey,null);watchReplay=null;$('replayBox').hidden=true}
$('seeReplay').onclick=async()=>{
 if(!watchReplay||busy)return
 const {x,p}=watchReplay
 disable(true)
 try{
  const y=await api('labRun',{...p,touch:false})
  x.compare={pnl:y.pnl,dd:y.dd,sold:y.sold,ret:y.ret,list:y.list}
  const {rows,next}=await api('labSearch',p)
  Object.assign(lab,JSON.parse(JSON.stringify(p)),{rows,next,key:null})
  $('labCapital').value=p.capital;$('labDate').value=iso(p.date);$('labEnd').value=iso(p.to)
  $('labWord').value='';$('labSort').value='original';$('sameWatch').checked=p.same;$('watchScope').value=p.protect?'protect':'all'
  watchMode(true);labResult=x;page('lab');labFinish(p,x)
 }catch(e){message('replaySummary','這次無法重算。'+e.message)}finally{disable(false)}
}


let watchData=null,focusPos='',pulling=false,liveErr=''
const onHome=()=>navigator.standalone||matchMedia('(display-mode: standalone)').matches
const ios=()=>/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1
function liveStamp(t){return t?new Date(t+28800000).toISOString().slice(5,19).replace('T',' '):'等待成交'}
function livePos(id){return plan?.paper.positions.find(x=>x.id===id)}
function liveLine(x){return x.hit?.why==='stop'?'停損':'停利'}
function renderLive(){
 const full=ready&&config.unlocked,s=full?watchData:null,paired=s?.paired,need=ios()&&!onHome()
 message('pushHelp',need?'先用 Safari 分享選單加入主畫面，再從主畫面圖示開啟。若兩邊資料不同，可先在這裡取得通知配對碼。':full?'允許後會試送一則通知。鎖定畫面可能顯示股票代號與模擬損益。':'只收通知也可以。在已開通的 Safari 點「取得通知配對碼」，再到這裡輸入。')
 $('codeWrap').hidden=full||need
 $('getPin').hidden=!full
 $('enablePush').hidden=need
 $('tryPush').hidden=$('removePush').hidden=!paired
 message('pushState',paired?'已綁定 1 台裝置。'+(s.lastPush?'上次推播'+(s.lastPush.code>=200&&s.lastPush.code<300?'服務已接受。':'未獲確認，請試送。'):''):s?'還沒綁定。盤後選股和盤中賣出都只會留紀錄。':'')
 message('wireNow',!full?'需要已開通的完整歷史':liveErr?'狀態待確認':!s?'正在查詢':!s.items.length?'尚未啟用':!s.active?'等待交易時段':!s.lastCheck||s.at-s.lastCheck>90000?'等待雲端確認':s.failures?'部分資料待確認':s.wire?'即時串流已連線':'正在重連，改查報價')
 $('wireNow').parentElement.classList.toggle('online',!!(s?.active&&s.wire&&!liveErr&&s.at-s.lastCheck<90000))
 message('liveCount',s?s.items.length+' / 5 檔已設定':'只盯你選的股票')
 message('liveTime',s?.items.length?'雲端最近檢查　'+(s.lastCheck?liveStamp(s.lastCheck):'尚待開盤')+'（台灣時間）':'電腦關機、網頁關閉，雲端仍會按設定模擬賣出。')
 message('liveAlert',liveErr)
 $('activeList').innerHTML=(s?.items||[]).map(x=>'<article class="card watchCard"><div class="liveTitle"><h2>'+esc(x.id)+'　'+x.lots+' 張</h2><button data-off="'+x.ref+'">停止盯盤</button></div><p>'+(x.paused?esc(x.paused):x.hit?'已碰到'+liveLine(x)+'，'+(x.blocked?'接近跌停，':'')+'等下一筆有效成交':x.price?'最近 '+num(x.price)+' 元 · '+liveStamp(x.last):'等待啟用後的第一筆成交')+'</p><div class="liveRange"><span>跌到 '+num(x.stop)+'</span><b>整筆賣出</b><span>漲到 '+num(x.take)+'</span></div>'+(x.local?'':'<small>在其他帳戶啟用。請回原瀏覽器核對。</small>')+'</article>').join('')
 const list=(s?plan.paper.positions:[]).filter(p=>p.mark===config.latest&&!s.items.some(r=>r.id===p.id)&&!s.sales.some(r=>r.wait&&r.id===p.id)&&!plan.paper.history.some(r=>r.id===p.id&&r.status==='待次日開盤'))
 $('liveEdit').hidden=!list.length||s.items.length>=5
 $('liveIntro').innerHTML=!full?'<p>請回原本開通的瀏覽器，使用完整歷史和自己的練習帳戶。</p><button data-page="help">查看資料設定</button>':!s?'<p>連線成功後可選持股。</p>':s.items.length>=5?'<p>已達免費方案上限。</p>':!plan.paper.positions.length?'<p>先到「買賣」用練習金買一檔。模擬成交後，回這裡設定價格。</p><button data-page="deal" class="primary">模擬買股票</button>':!list.length?'<p>沒有其他可設定的持股。等待成交、缺價或待入帳時無法新增。</p>':''
 if(list.length){
  const box=$('watchWhich'),prev=box.value,sel=focusPos||prev;focusPos=''
  box.innerHTML=list.map(x=>'<option value="'+x.id+'">'+x.id+' '+esc(x.name||'')+' · '+x.lots+' 張</option>').join('')
  if(list.some(x=>x.id===sel))box.value=sel
  if(prev!==box.value||!$('stopAt').value)prepareLive()
 }
 $('liveHistory').innerHTML=(s?.sales||[]).slice().reverse().map(x=>'<div class="saleRow"><strong>'+x.id+' · '+liveLine(x)+'　'+signed(Math.round(x.net),' 元')+'</strong><p>'+liveStamp(x.hit.at)+' 碰到 '+num(x.hit.line)+' 元'+(x.hit.source==='minute'?'（分 K 補查）':'')+'<br>'+liveStamp(x.sold)+' 賣 '+x.lots+' 張，每股 '+num(x.fill)+' 元</p><small>'+esc(x.wait||(x.booked?'已記入練習帳戶':'回原帳戶核對'))+'</small></div>').join('')||'<p>賣出後，這裡會列出原因、時間和實際模擬賣價。</p>'
}
function prepareLive(){
 const x=livePos($('watchWhich').value)
 if(!x)return
 const avg=x.cost/x.shares
 message('watchCost','每股成本約 '+num(avg)+' 元（含買進費用）。最近收盤 '+num(x.price)+' 元。以下先填跌 5%、漲 10% 的例子，你可以改價。')
 $('stopAt').value=(avg*.95).toFixed(2);$('takeAt').value=(avg*1.1).toFixed(2);showLines()
}
function showLines(){
 const x=livePos($('watchWhich').value),a=+$('stopAt').value,b=+$('takeAt').value
 if(!x)return
 const avg=x.cost/x.shares
 document.querySelector('#liveEdit .liveRange b').textContent=num(avg)
 message('liveRule',a>0&&b>a?'從啟用後開始，跌到 '+num(a)+' 元或漲到 '+num(b)+' 元，等下一筆有效成交就賣出全部 '+x.lots+' 張。'+(a>=x.price||b<=x.price?'注意，最近收盤已在範圍外，可能很快觸發。':''):'請讓停損價大於 0，且比停利價低。')
}
$('watchWhich').onchange=prepareLive
$('stopAt').oninput=$('takeAt').oninput=showLines
async function liveUpdate(action='state',body={},quiet=false){
 if(busy||pulling||!ready||!config.unlocked){if(!quiet)renderLive();return}
 pulling=true
 if(!quiet)disable(true)
 try{
  const result=await api('live',{action,...body})
  liveErr=''
  if(result?.items){
   watchData=result
   if(result.applied.length)await observe()
   else renderAccount()
  }
  return result
 }catch(e){liveErr=e.message}
 finally{pulling=false;if(!quiet)disable(false);if(current==='live')renderLive()}
}
function visitLive(){
 renderLive()
 if(!busy&&ready&&config.unlocked)liveUpdate()
}
$('syncLive').onclick=visitLive
$('armLive').onclick=async()=>{
 const id=$('watchWhich').value
 if(!id||busy||pulling)return
 message('armNote','正在向雲端確認…')
 const r=await liveUpdate('arm',{id,stop:+$('stopAt').value,take:+$('takeAt').value})
 message('armNote',liveErr)
 if(r){$('activeList').scrollIntoView({block:'center'});message('liveAlert',id+' 已啟用。'+(!r.paired?'若要收到訊息，請開啟手機通知。':''))}
}
$('activeList').onclick=async e=>{const ref=e.target.dataset.off;if(ref&&confirm('停止這檔的自動模擬賣出？原持股會保留。'))await liveUpdate('off',{ref})}
$('getPin').onclick=async()=>{
 const r=await liveUpdate('invite')
 if(r){message('pinResult',r.code+'　10 分鐘內有效，請勿分享。');setTimeout(()=>message('pinResult',''),600000)}
}
function pushResult(r){
 message('pushFeedback',r?.accepted?'已交給推播服務。請確認這台手機有收到測試。':liveErr||'推播還沒成功，請檢查通知權限後重試。')
}
$('tryPush').onclick=async()=>pushResult(await liveUpdate('test'))
$('removePush').onclick=async()=>{if(confirm('要停止手機通知嗎？已設定的盯盤會繼續。')){await liveUpdate('unsubscribe');message('pushFeedback',liveErr||'已停止傳送通知。')}}
$('enablePush').onclick=async()=>{
 const full=ready&&config.unlocked,code=$('pairPin').value.trim()
 if(!full&&!/^\d{12}$/.test(code))return message('pushFeedback','請輸入 Safari 上取得的 12 位數字。')
 if(!('Notification' in window&&'serviceWorker' in navigator&&'PushManager' in window))return message('pushFeedback','請從 iPhone 主畫面圖示開啟，並確認 iOS 至少是 16.4。')
 $('enablePush').disabled=true
 try{
  const permission=await Notification.requestPermission()
  if(permission!=='granted')throw Error('尚未允許通知，請到裝置設定開啟。')
  message('pushFeedback','正在登記這支手機…')
  const reg=await Promise.race([navigator.serviceWorker.ready,new Promise((_,r)=>setTimeout(()=>r(Error('請重新開啟主畫面圖示。')),12000))])
  const key=Uint8Array.from(atob('BPioq-bjxVjSkC4Pw1CIjvrMhNGuZUK1s_SUtt0cN1z_0kJPl9JYa6a-0mHPD44WWUToUEAZRIKzFVgrOodNpEU'.replaceAll('-','+').replaceAll('_','/')+'='),x=>x.charCodeAt(0))
  const sub=(await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({applicationServerKey:key,userVisibleOnly:true})).toJSON()
  if(full){
   const result=await liveUpdate('subscribe',{sub});pushResult(result)
   if(result)await liveUpdate()
  }else{
   const res=await fetch('https://twbox-monitor.twlab-5d564d661ba2.workers.dev/pair',{method:'POST',credentials:'omit',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,sub}),signal:AbortSignal.timeout(18000)})
   const data=await res.json();if(!res.ok)throw Error(data.error||'配對失敗')
   $('pairPin').value='';pushResult(data)
  }
 }catch(e){message('pushFeedback',e.message.match(/[\u4e00-\u9fa5]/)?e.message:'通知登記失敗。請檢查網路與通知權限，從主畫面重試。')}
 finally{$('enablePush').disabled=false}
}
setInterval(()=>{if(!document.hidden&&current==='live'&&!pending.size&&watchData?.items.length&&!document.querySelector('#liveEdit :focus'))liveUpdate('state',{},true)},20000)

$('research779').onclick=e=>{
 const which=e.target.dataset.study779
 if(!which||!ready||busy||!config.unlocked)return
 build()
 for(const [k,v] of Object.entries({from:'2018-12-28',to:'2025-12-31',size:'auto',minVR:1,minRS:0,rank:'amt',top:3,slots:5,exit:which==='120'?'D120':'D60'}))el(k).value=v
 if(which==='cost')for(const k of ['fee','slip'])el(k).value=+el(k).value*2
 dates();changed();page('trial');form.requestSubmit()
}


const bx=k=>$('bxForm').elements.namedItem(k),bxFields=['from','to','up','down','code','lots','k','vr','amount','min']
let studyBox=null,bxOpt=null,bxMask=0,bxPage=0,bxSort='balance',bxScroll=0,bxSub=null
const bxFmt=v=>v==null?'—':signed(v,'%')
const bxTags=m=>studyBox.features.filter((_,i)=>m&1<<i).join('、')||'不加其他條件'
const bxWhen=q=>'突破 '+q.up+'% 買 · 跌破 '+q.down+'% 賣'
function bxExample(){
 if(!ready)return
 set780();bxSort="balance"
 const d=config.dates
 const old=config.first<=20190101&&config.latest>=20251231
 const o={from:old?20190101:d[Math.max(0,d.length-240)],to:old?20251231:config.latest,lots:1000,k:2,vr:1,amount:0,up:1,down:1,code:'',min:old?100:30}
 for(const k of bxFields)bx(k).value=['from','to'].includes(k)?iso(o[k]):o[k]
 bxExplain()
}
function bxExplain(){
 counts780()
 const u=+bx('up').value,d=+bx('down').value
 message('bxHint','例如前高 100 元，收盤'+(u?'到 '+num(100+u)+' 元以上':'高於 100 元')+'才買。最近低點 90 元，收盤'+(d?'到 '+num(90*(1-d/100))+' 元以下':'低於 90 元')+'才賣。都等下一個開盤成交。')
 $('bxResult').hidden=true;message('bxMsg','')
}
function bxInit(reset){
 for(const k of ['from','to']){bx(k).min=iso(config.first);bx(k).max=iso(config.latest)}
 if(reset||!bx('from').value)bxExample()
 $('bxResult').hidden=true;studyBox=null
 message('bxScope',money(config.count)+' 檔可查 · '+iso(config.first)+' 至 '+iso(config.latest)+(config.unlocked?'':'。開通完整歷史可拉長年份。'))
}
$('bxExample').onclick=bxExample
$('bxForm').oninput=bxExplain
$('bxForm').onsubmit=e=>{e.preventDefault();bxRun()}
async function bxRun(){
 if(busy||!ready)return
 const p=Object.fromEntries(bxFields.map(k=>[k,['from','to'].includes(k)?asNum(bx(k).value):k==='code'?bx(k).value.trim():+bx(k).value]))
 counts780();Object.assign(p,structuredClone(rules780));
 disable(true);$('bxForm').inert=true;$('bxResult').hidden=true
 message('bxMsg','正在逐檔檢查買賣，長區間可能需要一分鐘。')
 const prior=$('status').textContent
 try{
  const result=await api('boxStudy',p)
  studyBox=result;bxOpt=p;bxMask=p.req;bxSub=result
  for(const k of ['bxStatus','bxWord','bxPhase'])$(k).value=''
  $('bxSort').value='date';bxPage=0
  message('bxMsg','');$('bxResult').hidden=false;bxSummary();bxWhy();bxBest();bxFill(bxSub);bxTab('Why')
  $('bxResult').scrollIntoView({block:'start'})
 }catch(e){message('bxMsg',e.message)}
 finally{disable(false);$('bxForm').inert=false;message('status',prior)}
}
function bxSummary(){
 const {stats:s,signals}=bxSub
 $('bxSummary').innerHTML='<small>'+iso(studyBox.first)+' 至 '+iso(studyBox.end)+' · '+bxWhen(bxOpt)+'</small>'+(bxMask?'<p>已加選 '+bxTags(bxMask)+' <button id="bxClear">取消加選</button></p>':'')+'<h2>'+money(signals)+' 次突破，結算 '+money(s.n)+' 筆</h2><div class="bxMetrics"><div><small>賺錢比例</small><b>'+pc(s.win)+'</b></div><div><small>平均每筆</small><b>'+bxFmt(s.avg)+'</b></div></div><div class="bxBar"><i style="width:'+(s.win||0)+'%"></i></div><div class="liveTitle"><strong class="bxRed">賺 '+money(s.w)+' 筆</strong><strong class="bxGreen">賠 '+money(s.loss)+' 筆</strong></div><p>打平 '+s.flat+' · 未結算 '+s.open+' · 沒買到 '+s.skip+'</p><small>每筆獨立算一張。同期大盤平均 '+bxFmt(s.index)+'，去掉最賺的一筆後，平均每筆 '+bxFmt(s.without)+'。'+(s.n<30?'結算太少，先拉長時間再判斷。':'')+'</small>'
 add780();if($('bxClear'))$('bxClear').onclick=()=>{rules780.req=0;paint780();bxRun()}
}
function bxTab(id){
 for(const b of $('bxTabs').children){const yes=b.dataset.btab===id;b.setAttribute('aria-pressed',yes);$('bx'+b.dataset.btab).hidden=!yes}
}
$('bxTabs').onclick=e=>{if(e.target.dataset.btab)bxTab(e.target.dataset.btab)}
let phase780=''
function share780(){
 const selected={train:'前段',test:'後段','':'整段'}
 const txt=phase780==='train'?'截至 '+iso(studyBox.cut||studyBox.first)+' 結算':phase780==='test'?iso(studyBox.after)+' 起出現的訊號':'包括跨段結算的案例'
 $('bxWhy').insertAdjacentHTML('afterbegin','<div id="share780" class="boxTabs">'+['','train','test'].map(x=>'<button data-share="'+x+'" aria-pressed="'+(x===phase780)+'">'+selected[x]+'</button>').join('')+'</div><small class="phase780">'+txt+'</small>')
}
async function phaseChange780(phase){
 if(busy)return
 disable(true)
 try{
  const data=phase?await api('boxCases',{phase}):bxSub
  phase780=phase
  bxWhy(data)
 }catch(e){message('bxMsg',e.message)}
 finally{disable(false)}
}

function bxWhy(data=bxSub){
 if(data===bxSub)phase780=''
 const {stats:s,factors}=data
 if(!s.w||!s.loss){$('bxWhy').innerHTML='<p>需要同時有賺錢和虧錢案例才能比較。試著拉長時間或降低熱度。</p>';return}
 const ranked=factors.map((g,i)=>({i,g,a:100*g.w/(s.w-data.absent[i].win),b:100*g.loss/(s.loss-data.absent[i].loss)})).filter(x=>Number.isFinite(x.a)&&Number.isFinite(x.b)&&!(bxMask&1<<x.i)).sort((a,b)=>Math.abs(b.a-b.b)-Math.abs(a.a-a.b))
 function line({i,g,a,b}){
  const diff=a-b
  return '<details class="bxFactor"><summary><b>'+studyBox.features[i]+'</b><small>'+(Math.abs(diff)<.01?'兩邊差不多':(diff>0?'賺錢時':'虧錢時')+'多見 '+num(Math.abs(diff),1)+' 個百分點')+'</small><span class="bxRatio">賺 <i><u style="width:'+a+'%"></u></i>'+num(a,1)+'%</span><span class="bxRatio green">賠 <i><u style="width:'+b+'%"></u></i>'+num(b,1)+'%</span></summary><p>排除 '+data.absent[i].total+' 筆缺少此指標的訊號。賺錢的 '+(s.w-data.absent[i].win)+' 筆中有 '+g.w+' 筆符合。虧錢的 '+(s.loss-data.absent[i].loss)+' 筆中有 '+g.loss+' 筆符合。只看有這點的案例，勝率 '+pc(g.win)+'，平均 '+bxFmt(g.avg)+'。</p><button data-factor="'+i+'">看符合的案例</button></details>'
 }
 const tip=sign=>{const x=ranked.find(f=>(f.a-f.b)*sign>.01);return x?esc(studyBox.features[x.i])+'（多 '+num(Math.abs(x.a-x.b),1)+' 個百分點）':'沒有明顯差異'}
 $('bxWhy').innerHTML='<h2>賺和賠，哪裡不一樣？</h2><p><b class="bxRed">賺錢時較常見</b><br>'+tip(1)+'</p><p><b class="bxGreen">虧錢時較常見</b><br>'+tip(-1)+'</p><p>以下比較有資料的案例，依出現率差距排序。已必選的條件不重複比較。點開看筆數。</p>'+ranked.map(line).join('')+'<small>以上是所選期間的描述，差距不代表原因。到「找組合」看後段驗證。</small>'
 share780()
}
$('bxWhy').onclick=e=>{if(e.target.dataset.share!=null)return phaseChange780(e.target.dataset.share);if(e.target.dataset.factor!=null){$('bxFactor').value=String(1<<+e.target.dataset.factor);$('bxStatus').value=$('bxWord').value='';$('bxPhase').value=phase780;bxTab('Rows');bxList(0)}}
let rules780,group780='量價',book780,record780,follow780,alerts780,show780=15,isDaily780=false,back780='boxRoom',backScroll=0
const groups780=['量價','趨勢','強弱','風險']
const ruleName780=(q,i)=>config.factorDefs[i][1].replace('#',String(q.values[i]))
const labels780=q=>config.factorDefs.map((d,i)=>q.req&1<<i?ruleName780(q,i):'').filter(Boolean)
const examples780=()=>({req:0,pool:1873919,values:config.factorDefs.map(d=>d[3]??null),depth:3,goal:[60,1,5],fixed:false})
function set780(q=examples780()){
 rules780=structuredClone(q)
 $('bxDepth').value=q.depth;$('bxFixed').value=+q.fixed
 ;['targetWin','targetAvg','targetRisk'].forEach((id,i)=>$(id).value=q.goal[i])
 paint780()
}
function counts780(){
 if(!rules780)return
 const q=rules780
 q.depth=+$('bxDepth').value;q.fixed=$('bxFixed').value==='1';q.goal=['targetWin','targetAvg','targetRisk'].map(id=>+$(id).value)
 const len=x=>x.toString(2).split('1').length-1,n=len(q.pool)
 const total=(1+n+(q.depth>1?n*(n-1)/2:0)+(q.depth>2?n*(n-1)*(n-2)/6:0))*(q.fixed?1:new Set([0,1,2,+bx('up').value]).size*new Set([0,1,2,+bx('down').value]).size)
 message('bxPicked',len(q.req)+' 項必選 · '+n+' 項交給系統比較')
 message('bxCount','最多加 '+q.depth+' 項 · 共 '+money(total)+' 組')
}
function paint780(){
 const q=rules780
 $('factorNav').innerHTML=groups780.map(k=>'<button type="button" data-fgroup="'+k+'" aria-pressed="'+(group780===k)+'">'+k+'</button>').join('')
 $('factorRows').innerHTML=config.factorDefs.map((d,i)=>{
  if(d[0]!==group780)return ''
  const bit=1<<i,role=q.req&bit?'must':q.pool&bit?'pool':'none'
  return '<div class="choice780"><div class="liveTitle"><b id="ft'+i+'">'+esc(ruleName780(q,i))+'</b><select data-frole="'+i+'" aria-label="'+esc(d[1])+' 用法">'+[['none','略過'],['pool','比較'],['must','必選']].map(([k,t])=>'<option value="'+k+'" '+(role===k?'selected':'')+'>'+t+'</option>').join('')+'</select></div><details><summary>'+(d.length>3?'調整數字與說明':'這是什麼？')+'</summary><p>'+esc(d[2])+'</p>'+(d.length>3?'<label>'+esc(d[1].replace('#','多少'))+'<input data-fvalue="'+i+'" type="number" inputmode="decimal" min="'+d[4]+'" max="'+d[5]+'" step="'+d[6]+'" required value="'+q.values[i]+'"></label>':'')+'</details></div>'
 }).join('')
 counts780()
}
$('factorNav').onclick=e=>{const g=e.target.dataset.fgroup;if(g&&$('bxForm').reportValidity()){group780=g;paint780()}}
$('factorRows').onchange=e=>{
 const i=e.target.dataset.frole
 if(i==null)return
 const bit=1<<i,v=e.target.value
 rules780.req=(rules780.req&~bit)|(v==='must'?bit:0)
 rules780.pool=(rules780.pool&~bit)|(v==='pool'?bit:0)
 counts780();bxExplain()
}
$('factorRows').oninput=e=>{
 const i=e.target.dataset.fvalue
 if(i!=null){rules780.values[i]=+e.target.value;message('ft'+i,ruleName780(rules780,i))}
}
$('factorDone').onclick=()=>{if($('bxForm').reportValidity())$('bxChoose').open=false}
for(const id of ['factorAll','factorClear'])$(id).onclick=()=>{
 rules780.req=0;rules780.pool=id==='factorAll'?(1<<config.factorDefs.length)-1:0;paint780();bxExplain()
}
function fill780(q){
 for(const k of bxFields)bx(k).value=['from','to'].includes(k)?iso(q[k]):q[k]
 const {req,pool,depth,goal,values,fixed}=q
 set780({req,pool,depth,goal,values,fixed});bxExplain()
}
function rule780(x){
 return {...structuredClone(bxOpt),up:x.up,down:x.down,req:x.mask,pool:bxOpt.pool&~x.mask}
}
function bxBest(){
 const s=studyBox,arr=s[bxSort],ref=s.baseline.test
 const choices={balance:'綜合表現',win:'勝率最高',avg:'每筆賺最多',risk:'平均曾跌最少',goal:'達到三個目標'}
 const [win,avg,risk]=bxOpt.goal
 function rankRow(x,i){
  const a=x.train,b=x.test,small=b.n<30||(!bxOpt.code&&b.stocks<10)
  const pass=b.win>=win&&b.avg>=avg&&b.risk<=risk
  const text=small?'後段結算太少，先保留判斷。':b.avg<=0?'換到後段，平均每筆仍然虧損。':!pass?'後段未同時達到三個目標。':'後段達到三個目標，仍需用本金驗算。'
  return '<div class="bxRank"><b>第 '+(i+1)+' 名　'+bxWhen(x)+'</b><p>'+esc(bxTags(x.mask))+'</p><div class="bxTable"><b></b><span>勝率</span><span>平均賺賠</span><span>平均曾跌</span>'+[['前段',a],['後段',b]].map(([name,t])=>'<b>'+name+'</b><span>'+pc(t.win)+'</span><span>'+bxFmt(t.avg)+'</span><span>'+pc(t.risk)+'</span>').join('')+'</div><p>'+text+'</p><small>前段 '+money(a.n)+' 筆，後段 '+money(b.n)+' 筆，另有 '+b.open+' 筆未結算。後段同期大盤 '+bxFmt(b.index)+'，扣掉最賺一筆後策略平均 '+bxFmt(b.without)+'。</small><div class="nextBtns"><button class="primary" data-portfolio="'+i+'">用本金試算</button><button data-daily="'+i+'">每日選股</button><button data-rerun="'+i+'">看案例</button></div></div>'
 }
 $('bxBest').innerHTML='<h2>換一段時間，還賺錢嗎？</h2><p>先用前 70% 的交易日選前五名，從 '+iso(s.after)+' 起只驗證。原設定後段勝率 '+pc(ref.win)+'，平均報酬 '+bxFmt(ref.avg)+'，平均曾跌 '+pc(ref.risk)+'。</p><label>你最在意什麼？<select id="bxObjective">'+Object.entries(choices).map(([k,v])=>'<option value="'+k+'" '+(bxSort===k?'selected':'')+'>'+v+'</option>').join('')+'</select></label><p class="goal780">'+money(s.total)+' 組中有 '+money(s.eligible)+' 組可排名，前段有 '+money(s.achieved)+' 組同時達標。</p><details><summary>怎麼排名？</summary><p>你的目標是勝率至少 '+win+'%、每筆平均至少 '+avg+'%、持有時平均曾跌不超過 '+risk+'%。「達到三個目標」同時檢查這三項。「平均曾跌最少」只排前段平均賺錢的組合。</p><p>先保留必選條件，另加零到 '+bxOpt.depth+' 個比較條件。'+(bxOpt.fixed?'買賣幅度固定。':'買賣幅度各測 0%、1%、2% 和你填的值，重複只算一次。')+'前段至少 '+bxOpt.min+' 筆，'+(bxOpt.code?'只看指定股票':'分散至少 10 檔')+'。跨段及未結算交易不參與排名。</p><p>綜合表現以扣除最大贏家後的平均報酬為起點，勝率每高於 50% 十個百分點加 1 分，低於則扣分，再扣平均曾跌幅度的一半。這是比較用的權重。反覆修改規則仍可能選到碰巧表現好的組合。</p></details><button id="bxGridFile">下載所有組合 CSV</button>'+(arr.length?arr.map(rankRow).join(''):'<p>沒有符合這個排名條件的組合。可以切回綜合表現查看原始數字。</p>')
 $('bxObjective').onchange=e=>{bxSort=e.target.value;bxBest()}
}
$('bxBest').onclick=async e=>{
 if(busy)return
 const {rerun,portfolio,daily}=e.target.dataset
 const i=rerun??portfolio??daily
 if(i!=null){
  const q=rule780(studyBox[bxSort][+i])
  if(rerun!=null){fill780(q);await bxRun();return}
  if(daily!=null)return followRule780(q)
  return open780({...q,from:studyBox.after,to:studyBox.end})
 }
 if(e.target.id==='bxGridFile'){
  disable(true)
  try{download(await api('bxExport',{}),'箱型條件比較.csv','text/csv;charset=utf-8')}
  catch(err){message('bxMsg',err.message)}finally{disable(false)}
 }
}
function add780(){
 const s=bxSub.stats
 $('bxSummary').insertAdjacentHTML('beforeend','<p class="goal780">持有時平均曾跌 '+pc(s.risk)+'。最後賠掉一成以上的占 '+pc(s.big)+'。</p><div class="nextBtns"><button class="primary" id="bxSim">用本金試算</button><button id="bxDaily">本機每日選股</button></div><button id="apply781" class="wide">套用到雲端</button><div></div><small>套用上面這組設定。若想選其他組合，請看下方「找組合」。</small>')
 $('bxSim').onclick=()=>open780(bxOpt)
 $('apply781').onclick=()=>apply781(bxOpt)
 $('bxDaily').onclick=()=>followRule780(bxOpt)
}


const followKey780=()=>dbKey()+':box780'
function signature780(q){
 return (q.code?q.code+' · ':'')+'日均 '+q.lots+' 張以上、當天量至少 '+q.vr+' 倍、日均成交至少 '+q.amount+' 萬元。高低點左右各看 '+q.k+' 天。'
}
function setBook780(q,own=false){
 message('bookBack',back780==='home'?'回首頁':back780==='account'?'回帳戶':'回箱型研究')
 record780=structuredClone(q);isDaily780=own
 message('bookHeading',own?'本機每日選股與模擬':'用本金試算')
 message('bookRule',bxWhen(q))
 message('bookTerms',labels780(q).join('、')||'只使用原始的熱度與箱型條件')
 message('bookMore',signature780(q))
 $('bookSettings').hidden=$('bookOptions').hidden=own
 $('bookManagement').hidden=!own
 $('bookToday').hidden=!own;$('bookResult').hidden=true;message('bookAlert','')
 message('bookInfo',own?'本機追蹤從 '+iso(q.from)+' 收盤開始。每次讀入新日線就重算，不改手動帳戶。':'期間 '+iso(q.from)+' 至 '+iso(q.to)+'。一檔買一張，照前 20 天平均成交金額由大到小排。每檔預算是當時總資產除以持股上限。')
}
function open780(q){
 if(busy)return
 back780='boxRoom';backScroll=scrollY
 setBook780(q);page('bxPortfolio');return run780()
}
function bookOptions780(){
 const capital=+$('bookCapital').value,slots=+$('bookSlots').value
 if(!Number.isSafeInteger(capital)||capital<1000||capital>1e10)throw Error('本金請填 1,000 到 100 億之間的整數。')
 return {capital,slots}
}
async function run780(){
 if(busy||isDaily780)return
 disable(true);message('bookAlert','依當時可用的練習金，逐日計算。');$('bookResult').hidden=true
 try{
  const result=await api('boxPortfolio',{p:record780,...bookOptions780()})
  message('bookAlert','');showBook780(result)
 }catch(e){message('bookAlert',e.message)}finally{disable(false)}
}
function mini780(curve){
 if(curve.length<2)return '<p>等下一個交易日更新後，就能開始比較。</p>'
 const all=curve.flatMap(r=>[r.nav,r.index]),min=Math.min(...all),max=Math.max(...all)
 const points=k=>curve.map((r,i)=>(i/(curve.length-1)*304+4).toFixed(1)+','+(112-(r[k]-min)/Math.max(1,max-min)*100).toFixed(1)).join(' ')
 return '<svg viewBox="0 0 312 124" role="img" aria-label="藍色是模擬資產，灰色是大盤" width="100%"><path d="M4 12H308M4 62H308M4 112H308" stroke="#dbe7fa" stroke-dasharray="4 3"/><polyline fill="none" stroke="#8194b1" stroke-width="1.6" points="'+points('index')+'"/><polyline fill="none" stroke="#065cea" stroke-width="2" points="'+points('nav')+'"/></svg><small>藍線為模擬資產，灰線為大盤。圖中範圍 '+money(min)+' 至 '+money(max)+' 元。</small>'
}
function showBook780(r){
 book780=r;show780=15;$('bookResult').hidden=false
 message('bookRange',iso(r.from)+' 至 '+iso(r.to))
 $('bookNumbers').innerHTML='<p>本金 '+money(r.capital)+' 元 · 最多 '+r.slots+' 檔 · 已賣出 '+r.trades.length+' 筆</p><div class="bxMetrics">'+[['期末資產',money(r.nav)+' 元'],['還有現金',money(r.cash)+' 元'],['策略總報酬',bxFmt(r.ret)],['大盤總報酬',bxFmt(r.index)],['從高點最多跌',pc(r.dd)],['交易勝率',pc(r.win)]].map(([s,v])=>'<div><small>'+s+'</small><b>'+v+'</b></div>').join('')+'</div>'
 $('bookCurve').innerHTML=mini780(r.curve)
 message('bookRisk','平均用了 '+pc(r.used)+' 的資金。同樣比例買大盤約 '+bxFmt(r.mix)+'。期末持股按最新有效收盤價估算，已扣預估賣出費用。')
 message('bookSkipped','每天依前 20 天平均成交金額優先，買一張。已有持股、持股滿額或預算不足，略過 '+r.denied+' 次。開盤無法成交或超過額度另有 '+r.skip+' 次。賣出資金隔天才可再用。最後一天的訊號等下一次開盤。')
 $('bookOpen').innerHTML=r.open.map(x=>'<div class="bxLine"><b>'+x.id+'　'+signed(Math.round(x.net),' 元')+'</b><small>'+iso(x.buy)+' 買入 · '+(x.trigger?iso(x.trigger)+' 跌破，等待可成交開盤':'收盤防守價 '+num(x.line)+' 元')+'</small></div>').join('')||'<p>目前沒有持股。</p>'
 $('bookYears').innerHTML=r.annual.map(x=>'<div class="liveTitle bxLine"><b>'+String(x.date).slice(0,4)+'</b><span>'+bxFmt(x.ret)+'</span><small>大盤 '+bxFmt(x.index)+'</small></div>').join('')||'<p>等待下一個交易日。</p>'
 paintTrades780()
 if(isDaily780){
  limit780=10;within780=false;list780()

 }
}
function paintTrades780(){
 const rows=book780.trades.slice().reverse()
 $('bookTrades').innerHTML=rows.slice(0,show780).map(x=>'<details class="bxLine"><summary>'+x.id+' · '+iso(x.end)+'　'+bxFmt(x.ret)+'</summary><p>'+iso(x.signal)+' 突破，'+iso(x.buy)+' 開盤 '+num(x.entry)+' 元買。'+(x.trigger?iso(x.trigger)+' 跌破。':'')+(x.exit?'開盤 '+num(x.exit)+' 元賣。':esc(x.why))+' 扣費後 '+signed(Math.round(x.net),' 元')+'。</p></details>').join('')||'<p>還沒有已結算的交易。</p>'
 $('bookNext').hidden=rows.length<=show780;$('bookCSV').disabled=!rows.length&&!book780.open.length
}
$('bookNext').onclick=()=>{show780+=15;paintTrades780()}
$('bookCSV').onclick=()=>{
 const rows=[['代號','訊號日','買進日','買價','跌破日','賣出日','賣價','損益元','報酬%','狀態'],...[...book780.trades,...book780.open].map(x=>[x.id,x.signal,x.buy,x.entry,x.trigger,x.end,x.exit,x.net,x.ret,x.why||'持有中，損益為估計'])]
 download('\ufeff'+rows.map(r=>r.join(',')).join('\r\n'),'箱型策略模擬-'+book780.to+'.csv','text/csv;charset=utf-8')
}
$('bookRun').onclick=run780
for(const k of ['bookCapital','bookSlots'])$(k).oninput=()=>{$('bookResult').hidden=true;message('bookAlert','已修改本金或檔數，請重新試算。')}
$('bookFollow').onclick=()=>followRule780(record780)
$('bookBack').onclick=()=>{page(back780);window.scrollTo(0,backScroll)}
$('bookList').onclick=e=>{
 const {chart780,buy780}=e.target.dataset,x=book780.list[+(chart780??buy780)]
 if(!x||busy)return
 if(chart780!=null){jumpChart(x.id,book780.to);$('dailyReturn').hidden=false}
 else ticket(x.id,1,1)
}
$('dailyReturn').onclick=()=>page('bxPortfolio')
function dailyView780(){
 if(busy||!follow780||!alerts780)return
 if(current!=='bxPortfolio'){back780=current;backScroll=scrollY}
 setBook780({...follow780.p,to:config.latest},true);showBook780(alerts780);page('bxPortfolio')
}
async function checkDaily780(){
 follow780=storage(followKey780());alerts780=null
 $('boxDailyCard').hidden=$('accountDaily').hidden=!follow780
 if(!follow780)return
 $('dailyOpen').disabled=$('accountDaily').disabled=true
 try{
  const p={...follow780.p,to:config.latest}
  if(p.from<config.first||p.from>config.latest)throw Error('追蹤起日不在資料內，請切回原本資料範圍。')
  alerts780=await api('boxPortfolio',{...follow780,p})
  setDaily780()
 }catch(e){message('dailyTip',e.message+' 請重新載入或取消舊設定。')}
}
function setDaily780(){
 const r=alerts780
 $('boxDailyCard').hidden=$('accountDaily').hidden=false;$('dailyOpen').disabled=$('accountDaily').disabled=false
 message('dailyTip',iso(r.to)+' · '+(r.list.length?r.list.length+' 檔符合 · '+r.list.slice(0,3).map(x=>x.id).join('、'):'今天沒有股票入選')+'。追蹤損益 '+signed(Math.round(r.nav-r.capital),' 元。'))
 message('dailyDesc',bxWhen(follow780.p)+' · '+(r.labels.join('、')||'只看箱型與熱度'))
}
async function followRule780(q){
 if(busy||!ready)return
 const label=labels780(q).join('、')||'只用箱型和熱度'
 let opts
 try{opts=bookOptions780()}catch(e){alert(e.message);return}
 if(!confirm(bxWhen(q)+'\n'+label+'\n從 '+iso(config.latest)+' 收盤起，每天用 '+money(opts.capital)+' 元練習金、最多 '+opts.slots+' 檔，獨立模擬買賣。開啟或更新此瀏覽器時重算。'+(follow780?'\n會替換原本的箱型追蹤，舊追蹤結果請先匯出。':'')+'\n要啟用嗎？'))return
 const next={p:{...structuredClone(q),from:config.latest,to:config.latest},...opts}
 disable(true)
 try{
  const result=await api('boxPortfolio',next)
  if(!storage(followKey780(),next))throw Error('儲存空間不足，沒有更改追蹤。')
  follow780=next;alerts780=result;setDaily780()
 }catch(e){alert(e.message);return}finally{disable(false)}
 dailyView780()
}
$('bookRestore').onclick=()=>{
 const q=follow780.p;fill780({...q,from:asNum(bx('from').value),to:config.latest});page('boxRoom')
 message('bxMsg','已載入每日選股的條件。調整研究日期後再按分析。')
}
function stop780(){
 if(!busy&&confirm('停止這一組每日選股和獨立模擬？需要留存的明細請先匯出。手動帳戶不會改動。')){
  if(!storage(followKey780(),null))return alert('無法更新本機設定。')
  $('accountDaily').hidden=$('boxDailyCard').hidden=true
  follow780=alerts780=null;page('home')
 }
}
$('bookStop').onclick=$('dailyStop').onclick=stop780
$('dailyOpen').onclick=$('accountDaily').onclick=dailyView780


let limit780=10,within780=false
function list780(){
 const r=book780,budget=Math.min(r.riskLimit,r.cash),items=r.list.map((x,i)=>({x,i})).filter(({x})=>!within780||(!x.held&&x.cost<=budget))
 message('bookCount',iso(r.to)+' 收盤 · '+r.list.length+' 檔符合。估計單檔可用 '+money(budget)+' 元。策略等下次開盤，仍受空位和買價限制。填練習單會另開手動帳戶，送出前不記帳。')
 message('bookAffordable',within780?'所有入選':'只看預算內');$('bookAffordable').hidden=!r.list.length
 $('bookExpand').hidden=items.length<=limit780
  $('bookList').innerHTML=items.slice(0,limit780).map(({x,i})=>'<div class="bxLine"><b>'+x.id+' '+esc(x.name)+'　'+num(x.close)+' 元</b><small>突破前高 '+num(x.top)+' 元 · 量為平常 '+num(x.ratio)+' 倍。'+(x.held?'策略已持有。':x.cost>budget?'一張超過策略預算。':'')+'</small><div class="nextBtns"><button data-chart780="'+i+'">看圖</button><button data-buy780="'+i+'">填練習單</button></div></div>').join('')||'<p>'+(r.list.length?'沒有符合預算的股票。':'今天沒有符合的股票，先保留現金。')+'</p>'
}
$('bookAffordable').onclick=()=>{within780=!within780;limit780=10;list780()}
$('bookExpand').onclick=()=>{limit780+=10;list780()}
$('bookJump').onclick=()=>$('bookResult').scrollIntoView()

const bxKinds={win:'賺錢',loss:'虧錢',flat:'打平',open:'未結算',skip:'沒買到'}
function bxFill(result){
 const {rows,n}=result
 if(!$('bxFactor')){
  $('bxStatus').parentElement.insertAdjacentHTML('afterend','<select id="bxFactor" aria-label="加看特徵"></select>')
  $('bxFactor').onchange=()=>bxList(0)
 }
 if(result===bxSub)$('bxFactor').innerHTML='<option value="0">不另限特徵</option>'+studyBox.features.map((s,i)=>'<option value="'+(1<<i)+'">'+s+'</option>').join('')
 message('bxN','共 '+money(n)+' 筆，點開看買賣過程與條件。')
 message('bxPage',n?(bxPage+1)+' / '+Math.ceil(n/15):'沒有符合的案例')
 $('bxNext').disabled=(bxPage+1)*15>=n;$('bxPrev').disabled=!bxPage;$('bxCSV').disabled=!n
 $('bxCases').innerHTML=rows.map((x,i)=>{
  const pair=(a,b)=>'<div class="liveTitle"><span>'+a+'</span><b>'+b+'</b></div>'
  return '<details class="bxFactor"><summary><b>'+x.id+' '+esc(x.name)+'　'+bxKinds[x.status]+' '+(x.ret!=null?bxFmt(x.ret):'')+'</b><small>'+iso(x.date)+' 突破 · '+(x.net!=null?signed(Math.round(x.net),' 元'):x.why)+'</small></summary><p>'+iso(x.highDay)+' 前高 '+num(x.top)+'，'+iso(x.lowDay)+' 前低 '+num(x.low)+'。突破日收 '+num(x.close)+' 元，超過前高 '+pc(x.breakout)+'。</p>'+(x.buy?'<p>'+iso(x.buy)+' 開盤買 '+num(x.entry)+' 元。最新防守依 '+iso(x.defend)+' 低點，門檻 '+num(x.line)+' 元。'+(x.trigger?iso(x.trigger)+' 收盤跌破。':'')+(x.end?iso(x.end)+(x.exit?' 開盤賣 '+num(x.exit)+' 元。':x.why):x.why+'，估計 '+bxFmt(x.floating))+'</p>':'')+
  pair('平常成交',money(x.avg)+' 張')+pair('每天約',money(x.turn)+' 萬元')+pair('當天成交量',num(x.ratio)+' 倍')+pair('近 20 天領先大盤',signed(x.rs,' 點'))+pair('前高比前低高',pc(x.width))+pair('日均波動占股價',pc(x.av))+pair('離前高',x.age+' 天')+pair('離 20 天均價',bxFmt(x.dist))+pair('當日收盤位置',pc(x.location))+pair('RSI 分數',num(x.rsi))+pair('MACD 動能',num(x.mac,3))+pair('KD 快線／慢線',num(x.K)+' / '+num(x.L))+pair('布林上緣',num(x.upper))+pair('當天漲跌',bxFmt(x.change))+pair('開盤跳空',bxFmt(x.gap))+(x.missing?'<small>資料不足　'+esc(bxTags(x.missing))+'</small>':'')+(x.buy?pair('持有時最高／最低漲跌',bxFmt(x.best)+' / '+bxFmt(x.adverse)):'')+'<small>符合的特徵　'+bxTags(x.bits)+'</small><button data-bchart="'+i+'">看突破日線圖</button>'+(x.buy&&x.exit?'<button data-bsale="'+i+'">看買賣位置</button>':'')+'</details>'
 }).join('')
 $('bxCases').onclick=e=>{
  const {bchart,bsale}=e.target.dataset,x=rows[+(bchart??bsale)]
  if(!x||busy)return
  bxScroll=scrollY;jumpChart(x.id,bchart!=null?x.date:x.end,bchart!=null?null:{buy:x.buy,sell:x.end});$('bxReturn').hidden=false
 }
}
async function bxList(page,csv=false){
 if(busy)return
 const p={mask:bxMask|+$('bxFactor').value,status:$('bxStatus').value,phase:$('bxPhase').value,word:$('bxWord').value.trim(),order:$('bxSort').value,page,csv}
 disable(true)
 try{
  const result=await api('boxCases',p)
  if(csv){download(result,'箱型案例-'+bxOpt.from+'-'+bxOpt.to+'.csv','text/csv;charset=utf-8');return}
  bxPage=page;bxFill(result);$('bxTabs').scrollIntoView()
 }catch(e){message('bxN',e.message)}finally{disable(false)}
}
$('bxPrev').onclick=()=>bxList(bxPage-1);$('bxNext').onclick=()=>bxList(bxPage+1)
$('bxFind').onclick=()=>bxList(0);$('bxCSV').onclick=()=>bxList(0,true)
for(const id of ['bxSort','bxStatus','bxPhase'])$(id).onchange=()=>bxList(0)
$('bxReturn').onclick=()=>{page('boxRoom');window.scrollTo(0,bxScroll)}



let root784=null,active784='A'
const palette784={EI:'#126b7f',EJ:'#8750a2',EK:'#b05a21',EL:'#047d6a',EF:'#0f8176',EG:'#476599',EH:'#ad641f',ED:'#047a72',EE:'#3b62a0',DZ:'#087861',EA:'#3662ad',EB:'#9d4818',EC:'#8062a9',DV:'#087861',DW:'#3662ad',DX:'#9d4818',DY:'#8062a9',DS:'#1d679d',DT:'#aa4b15',DU:'#087359',DP:'#2664a7',DQ:'#b34a17',DR:'#167259',DL:'#14557c',DM:'#ab5c27',DN:'#167259',DO:'#7356aa',DH:'#14557c',DI:'#ab5c27',DJ:'#167259',DK:'#7356aa',DE:'#087158',DF:'#2852ae',DG:'#af5332',DB:'#056254',DC:'#4e55ac',DD:'#ac552a',CY:'#10706f',CZ:'#345fab',DA:'#a34b2f',CV:'#026861',CW:'#3765a0',CX:'#99553a',CS:'#86543b',CT:'#147668',CU:'#325a99',CO:'#7951a5',CP:'#17696a',CQ:'#36579e',CR:'#ad6124',CM:'#147967',CN:'#b35d1c',CJ:'#08786c',CK:'#b35d1c',CL:'#385abe',CG:'#08786c',CH:'#b35d1c',CI:'#385abe',CE:'#1f7586',CF:'#b0622d',CC:'#187655',CD:'#925517',CB:'#08695b',A:'#1262c5',B:'#087e78',C:'#7550bc',D:'#ab530e',E:'#a22c68',F:'#155886',G:'#707517',H:'#6134a8',I:'#006459',J:'#914321',K:'#3543aa',L:'#097056',M:'#693a98',N:'#b0384b',O:'#085d95',P:'#006a5a',Q:'#5d39a2',R:'#b44919',S:'#0b655b',T:'#7141ad',U:'#9b4b13',V:'#115b9a',W:'#8c416a',X:'#046557',Y:'#1559ab',Z:'#945016',AA:'#077168',AB:'#734290',AC:'#075f97',AD:'#8e4627',AE:'#046552',AF:'#604095',AG:'#096762',AH:'#984616',AI:'#44348e',AJ:'#04716a',AK:'#8a4212',AL:'#334da3',AM:'#006954',AN:'#8e3b24',AO:'#2164a1',AP:'#8b3873',AQ:'#00756c',AR:'#8a4d08',AS:'#5741ad',AT:'#b02a59',AU:'#00614f',AV:'#5948b2',AW:'#006673',AX:'#a14a07',AY:'#8a3c72',AZ:'#155186',BA:'#9a3b68',BB:'#127347',BC:'#994807',BD:'#79398f',BE:'#116951',BF:'#9c460f',BG:'#86306c',BH:'#087260',BI:'#934715',BJ:'#2264a0',BK:'#007766',BL:'#ac4c15',BM:'#22459a',BN:'#006e60',BO:'#804080',BP:'#9a4e06',BQ:'#026d77',BR:'#9a3d75',BS:'#4a59a5',BT:'#087265',BU:'#9c4915',BV:'#286b9e',BW:'#8a447c',BX:'#08725d',BY:'#1d5da6',BZ:'#995210',CA:'#00725e',benchmark:'#56677b'}
let graphSet787='all'
const short784=x=>{if(x.slot==='EI')return '分研02 · 小單不補';if(x.slot==='EJ')return '分研07 · 小單合批';if(x.slot==='EK')return '分研10 · 防同跌';if(x.slot==='EL')return '分研14 · 錯開選股';if(x.slot==='EF')return '股研20 · 小單不補';if(x.slot==='EG')return '股研43 · 跌深少買';if(x.slot==='EH')return '股研46 · 冷時挑股';if(x.slot==='ED')return '零研083 · 百股三批';if(x.slot==='EE')return '零研086 · 偏冷少買';if(x.slot==='DZ')return '配研176 · 三路各放寬';if(x.slot==='EA')return '配研112 · 偏冷少買';if(x.slot==='EB')return '配研039 · 第二路一半';if(x.slot==='EC')return '配研096 · 三四三配置';if(x.slot==='DV')return '研118 · 第一路多買';if(x.slot==='DW')return '研123 · 第二路多買';if(x.slot==='DX')return '研025 · 放寬上限';if(x.slot==='DY')return '研112 · 中間放一半';if(x.slot==='DS')return '154 · 兩路看市場';if(x.slot==='DT')return '2458 · 三路看市場';if(x.slot==='DU')return '2350 · 加強共識';if(x.slot==='DP')return '調研07 · 輪流挑';if(x.slot==='DQ')return '調研29 · 看週月';if(x.slot==='DR')return '調研42 · 找共識';if(x.slot==='DL')return '合流02 · 輪流挑';if(x.slot==='DM')return '合流13 · 看近週';if(x.slot==='DN')return '合流24 · 看週月';if(x.slot==='DO')return '合流35 · 看半年線';if(x.slot==='DH')return '協研34 · 輪流挑';if(x.slot==='DI')return '協研31 · 看近週';if(x.slot==='DJ')return '協研38 · 看週與月';if(x.slot==='DK')return '協研17 · 看半年線';if(x.slot==='DE')return '合選30 · 近月切換';if(x.slot==='DF')return '合選23 · 先熱再抗跌';if(x.slot==='DG')return '合選22 · 先熱再量增';if(x.slot==='DB')return '選研13 · 溫和量增';if(x.slot==='DC')return '選研42 · 下跌時撐住';if(x.slot==='DD')return '選研43 · 量增選強';if(x.slot==='CY')return '融配04 · 弱市少買';if(x.slot==='CZ')return '融配06 · 六檔選強';if(x.slot==='DA')return '融配13 · 七檔選強';if(x.slot==='CV')return '流16 · 弱時留四檔';if(x.slot==='CW')return '流23 · 末兩檔選強';if(x.slot==='CX')return '流35 · 弱股打七折';if(x.slot==='CS')return '座04 · 六檔延長';if(x.slot==='CT')return '座13 · 六檔分賣';if(x.slot==='CU')return '座18 · 七檔選強';if(x.slot==='CO')return '航08 · 強勢延長';if(x.slot==='CP')return '航09 · 分批賣';if(x.slot==='CQ')return '航25 · 弱時少買';if(x.slot==='CR')return '航30 · 弱時慢買';if(x.slot==='CM')return '續27 · 看波動賣';if(x.slot==='CN')return '續33 · 連兩天確認';if(x.slot==='CJ')return '衡研15 · 四檔停利';if(x.slot==='CK')return '衡研36 · 半年線走高';if(x.slot==='CL')return '衡研37 · 五檔停利';if(x.slot==='CG')return '雙02 · 最多四檔';if(x.slot==='CH')return '雙23 · 移動停利';if(x.slot==='CI')return '守06 · 加停損';if(x.slot==='CE')return '合06 · 最多四檔';if(x.slot==='CF')return '合24 · 每天一檔';if(x.slot==='CC')return '穩530 · 分三次買';if(x.slot==='CD')return '散5300 · 每天最多三檔';if(x.slot==='CB')return '分3010 · 三種走勢';
 if(x.slot==='AG')return '42 · 百股一次買';if(x.slot==='AH')return '17 · 整張分兩批';if(x.slot==='AO')return 'K03 · 漲 6% 先賣一半';if(x.slot==='BA')return 'U02 · 兩成大盤，早點賣';if(x.slot==='BB')return 'U25 · 四成大盤，等到 6%';if(x.slot==='BD')return 'V09 · 兩成大盤，回落少買';if(x.slot==='BE')return 'V33 · 四成大盤，回落少買';if(x.slot==='BG')return 'X01 · 重複少買，兩成大盤';if(x.slot==='BH')return 'X07 · 重複少買，四成大盤';if(x.slot==='BJ')return 'Y28 · 第四筆起才少買';if(x.slot==='BK')return 'Z07 · 重複就不加買';if(x.slot==='BM')return '敏02 · 排名加分，定時買';if(x.slot==='BO')return '辛19 · 重複少買，首批等量縮';if(x.slot==='BY')return '基01 · 一半跟大盤';if(x.slot==='BZ')return '基15 · 八成跟大盤';if(x.slot==='CA')return '岔20 · 避開過熱的重複股';if(x.slot==='BV')return '配03 · 20 萬看長期趨勢';if(x.slot==='BW')return '配40 · 固定持有大盤';if(x.slot==='BX')return '潮96 · 等兩天再退';if(x.slot==='BT')return '衡02 · 20 萬看大盤趨勢';if(x.slot==='BU')return '衡59 · 40 萬看大盤趨勢';if(x.slot==='BR')return '融02 · AV 配置，首批等量縮';if(x.slot==='BS')return '融07 · 固定時間，回落減額';if(x.slot==='BQ')return '辰06 · 回落 4% 普通股少買一半';if(x.slot==='BP')return '辛22 · 落後大盤再少買';if(x.slot==='BN')return '敏13 · 第一批等量縮';if(x.slot==='BL')return 'Z10 · 重複不加買，弱市早賣';if(x.slot==='BI')return 'X10 · 重複少買，弱市早賣';if(x.slot==='BF')return 'V35 · 弱市提早賣一半';if(x.slot==='BC')return 'U26 · 四成大盤，早點賣';if(x.slot==='AZ')return 'T13 · 四成跟大盤';if(x.slot==='AY')return 'T02 · 先賣三分之一';if(x.slot==='AX')return 'S24 · 量縮守穩才買';if(x.slot==='AW')return 'S25 · 等突破再買';if(x.slot==='AV')return 'R29 · 早盤分三次買';if(x.slot==='AU')return 'Q18 · 八成大盤，不加碼';if(x.slot==='AT')return 'P10 · 贏過大盤才加碼';if(x.slot==='AS')return 'O13 · 35 萬元跟著大盤';if(x.slot==='AR')return 'N09 · 買點密集時少買';if(x.slot==='AQ')return 'L32 · 強勢股多等一下';if(x.slot==='AP')return 'K16 · 每月 4 筆，賺錢加買';if(x.slot==='AN')return 'J14 · 兩成大盤，賺錢加碼';if(x.slot==='AM')return 'D03 · 漲 8% 先賣一半';if(x.slot==='AK')return 'C05 · 弱市少買';if(x.slot==='AL')return 'C11 · 漲 6% 分批';if(x.slot==='AJ')return 'B1-2 · 波動大就少買';if(x.slot==='AI')return '57 · 百股分三批';if(x.slot==='AF')return '65 · 成交金額大優先';if(x.slot==='AE')return '93 · 大盤轉弱少買';if(x.slot==='AC')return '10 · 避開同步漲跌';if(x.slot==='AD')return '39 · 分批後守買價';if(['Y','Z','AA','AB'].includes(x.slot))return ({Y:'47 · 漲 8% 先賣半數',Z:'73 · 一天最多買兩檔',AA:'83 · 同股等 60 天',AB:'86 · 少大跌優先'})[x.slot];if(x.slot==='V')return '49 · 回箱減碼';if(x.slot==='W')return '98 · 回箱看兩天';if(x.slot==='X')return '131 · 評分控預算';if(x.slot==='S')return '81 · 只減虧損股';if(x.slot==='T')return '108 · 只減弱勢股';if(x.slot==='U')return '111 · 看大盤回落';if(x.slot==='Q')return '切換 63 · 等大盤走強';if(x.slot==='R')return '切換 73 · 漲多轉保守';if(x.slot==='O')return '動態 73 · 預算隨波動';if(x.slot==='P')return '動態 140 · 低波動';if(x.slot==='N')return '方案 74 · 波動較小';if(x.slot==='M')return '方案 4 · 先賣三分之一';if(x.slot==='L')return '測試 7 · 分批賣出';if(x.slot==='J')return '改良 100 · 守買價';if(x.slot==='K')return '改良 114 · 每天兩檔';if(x.slot==='I')return '試驗 42 · 14%';if(x.slot==='H')return '混合 83 · 20%';if(x.slot==='F')return '改良 28 · 20%';if(x.slot==='G')return '改良 29 · 15%';if(x.slot==='E')return '808 · 日 K'
 const label=choices783.findIndex(([req,u,d])=>x.p.req===req&&x.p.up===u&&x.p.down===d)
 return (x.p.code?x.p.code:label>=0?['箱型','綜合','收益','低波動強勢','量價趨勢','月線轉強','均線多頭','量增收高','大盤與新高','量能溫和','強勢新高'][label]:'自選')+' · '+(x.risk.trail?'移動':'固定')
}
const get784=k=>k==='A'?root784:root784.others[k]
const rate784=x=>x==null?'—':num(x,2)+'%'
function graph784(rows){
 const all=rows.filter(x=>x.stats?.days>0),first=all[0]
 if(!first)return '累積第一個共同交易日後顯示。'
 const paths=all.map(x=>[x.slot,x.path.map(v=>v[1])])
 paths.push(['benchmark',first.path.map(v=>v[2])])
 const values=paths.flatMap(p=>p[1]),lo=Math.min(-1,...values),hi=Math.max(1,...values),y=v=>24+100*(hi-v)/(hi-lo)
 return '<svg viewBox="0 0 310 162" role="img" aria-label="各組和大盤累積報酬"><g font-size="10" fill="#47617b"><text x="3" y="14">'+rate784(hi)+'</text><text x="3" y="138">'+rate784(lo)+'</text><text x="4" y="157">'+iso(first.path[0][0])+'</text><text x="305" y="157" text-anchor="end">'+iso(first.path.at(-1)[0])+'</text></g><path stroke="#cad8ed" d="M4 '+y(0)+'H306"/>'+paths.map(([k,v])=>'<polyline fill="none" stroke="'+palette784[k]+'" stroke-width="2" '+(k==='benchmark'?'stroke-dasharray="5 4"':'')+' points="'+v.map((n,i)=>(4+302*i/(v.length-1))+','+y(n)).join(' ')+'"/>').join('')+'</svg><small>虛線是大盤。最多顯示最近 240 個交易日，報酬從共同起點累計。</small>'
}
function measure7113(a,b){
 const pack=q=>new Map(q.held.map(t=>[String(t.id),t.value]))
 const x=pack(a),y=pack(b),both=[...x.keys()].filter(id=>y.has(id)),u=new Set([...x.keys(),...y.keys()]).size
 const v=[...x.values(),...y.values()],total=v.reduce((s,t)=>s+t,0),valid=x.size&&y.size
 const pending=new Set(a.orders.map(t=>String(t.id)))
 return {count:valid?100*both.length/u:null,ratio:valid&&v.every(t=>Number.isFinite(t)&&t>=0)&&total>0?200*both.reduce((s,id)=>s+Math.min(x.get(id),y.get(id)),0)/total:null,both,u,queue:b.orders.map(t=>String(t.id)).filter(id=>pending.has(id))}
}
function update7113(rows){
 const a=$('oa7113'),b=$('ob7113'),keys=rows.map(t=>t.slot)
 $('overlap7113').hidden=keys.length<2
 if(keys.length<2)return
 const show=()=>{
 const x=get784(a.value)?.book,y=get784(b.value)?.book
 if(!x||!y)return
 const t=measure7113(x,y)
 message('stock7113',rate784(t.count));message('value7113',rate784(t.ratio))
 message('same7113',t.count==null?'至少一組還沒持股，暫時無法比較。':'合計 '+t.u+' 種，共同持有 '+t.both.length+' 種'+(t.both.length?' · '+t.both.join('、'):''))
 message('note7113',t.queue.length?'都預約買進 '+t.queue.join('、')+'，尚未計入。':'沒有相同的預約買單。')
 }
 for(const el of [a,b]){
 const old=el.value
 el.replaceChildren(...keys.map(k=>new Option(k+' 組',k)))
 el.value=keys.includes(old)?old:el===a?(keys.includes('AV')?'AV':keys[0]):keys.at(-1)
 el.onchange=()=>{const other=el===a?b:a;if(other.value===el.value)other.value=keys.find(k=>k!==el.value);show()}
 }
 if(a.value===b.value)b.value=keys.find(k=>k!==a.value)
 show()
}
function league784(z){
 root784=z
 const v=z.comparison
 $('league784').hidden=$('chosen784').hidden=!v
 if(!v){active784='A';cloudState=z;draw781(z);return}
 if(!get784(active784))active784='A'
 const a=get784(active784),common=v.rows.find(x=>x.stats)?.stats
 cloudState={...z,...a}
 draw781(cloudState)
 update7113(v.rows);const n=v.rows.filter(x=>x.active).length
 message('preview781',n+' 組執行中 · '+(v.leader?v.leader+' 組暫時領先':'點此比較績效'))
 message('period784',v.pending?'等原持股結清後開始新比較':!common?.days?'等待首次共同收盤 · 點選組別看明細':iso(v.start)+' 至 '+iso(v.end)+' · '+common.days+' 個交易日')
 $('switch787').innerHTML=v.rows.map(x=>'<button data-jump787="'+x.slot+'" aria-label="看 '+x.slot+' 組" aria-pressed="'+(active784===x.slot)+'" style="--hue:'+palette784[x.slot]+'">'+x.slot+'</button>').join('')
 if(z.others?.J&&z.others?.K)$('switch787').insertAdjacentHTML('beforeend','<button data-pair790 aria-label="比較 J 和 K">J 對 K</button>')
 if(z.others?.L)$('switch787').insertAdjacentHTML('beforeend','<button data-three791>比較 J、K、L</button>')
 if(z.others?.M)$('switch787').querySelector(z.others.CA?'[data-jump787="CA"]':z.others.BX?'[data-jump787="BX"]':z.others.BU?'[data-jump787="BU"]':z.others.BS?'[data-jump787="BS"]':z.others.BQ?'[data-jump787="BQ"]':z.others.BP?'[data-jump787="BP"]':z.others.BN?'[data-jump787="BN"]':z.others.BL?'[data-jump787="BL"]':z.others.BI?'[data-jump787="BI"]':z.others.BF?'[data-jump787="BF"]':z.others.BC?'[data-jump787="BC"]':z.others.AZ?'[data-jump787="AZ"]':z.others.AX?'[data-jump787="AX"]':z.others.AV?'[data-jump787="AV"]':z.others.AU?'[data-jump787="AU"]':z.others.AT?'[data-jump787="AT"]':z.others.AS?'[data-jump787="AS"]':z.others.AR?'[data-jump787="AR"]':z.others.AQ?'[data-jump787="AQ"]':z.others.AP?'[data-jump787="AP"]':z.others.AN?'[data-jump787="AN"]':z.others.AM?'[data-jump787="AM"]':z.others.AL?'[data-jump787="AL"]':z.others.AJ?'[data-jump787="AJ"]':z.others.AI?'[data-jump787="AI"]':z.others.AF?'[data-jump787="AF"]':z.others.AE?'[data-jump787="AE"]':z.others.AD?'[data-jump787="AD"]':z.others.AB?'[data-jump787="AB"]':z.others.X?'[data-jump787="X"]':z.others.U?'[data-jump787="U"]':z.others.R?'[data-jump787="R"]':z.others.P?'[data-jump787="P"]':z.others.N?'[data-jump787="N"]':'[data-jump787="M"]').insertAdjacentHTML('afterend','<button data-lm792>L 對 M</button>')
 if(z.others?.N)$('switch787').insertAdjacentHTML('beforeend','<button data-mn793>M 對 N</button>')
 if(z.others?.P)$('switch787').insertAdjacentHTML('beforeend','<button data-op794>比較 O 和 P</button>')
 if(z.others?.R)$('switch787').insertAdjacentHTML('beforeend','<button data-qr795>比較 Q 和 R</button>')
 if(z.others?.U)$('switch787').insertAdjacentHTML('beforeend','<button data-stu796>比較 S、T、U</button>')
 if(z.others?.X)$('switch787').insertAdjacentHTML('beforeend','<button data-vwx797>比較 V、W、X</button>')
 if(z.others?.AB)$('switch787').insertAdjacentHTML('beforeend','<button data-four798>比較 Y、Z、AA、AB</button>')
 if(z.others?.AD)$('switch787').insertAdjacentHTML('beforeend','<button data-pair799>比較 AC 和 AD</button>')
 if(z.others?.AE)$('switch787').insertAdjacentHTML('beforeend','<button data-budget7100>比較 AD 和 AE</button>')
 if(z.others?.AF)$('switch787').insertAdjacentHTML('beforeend','<button data-turn7101>比較 AE 和 AF</button>')
 for(const g of ['CD','CC','CB','CF','CE','CI','CH','CG','CL','CK','CJ','CN','CM','CR','CQ','CP','CO','CS','CT','CU','CV','CW','CX','CY','CZ','DA','DB','DC','DD','DE','DF','DG','DH','DI','DJ','DK','DL','DM','DN','DO','DP','DQ','DR','DS','DT','DU','DV','DW','DX','DY','DZ','EA','EB','EC','ED','EE','EF','EG','EH','EI','EJ','EK','EL'])if(z.others?.[g])$('switch787').prepend($('switch787').querySelector('[data-jump787='+g+']'));if(z.others?.CA)$('switch787').insertAdjacentHTML('beforeend','<button data-go7139>比較 AV、BY、BZ、CA</button>')
 if(z.others?.BX)$('switch787').insertAdjacentHTML('beforeend','<button data-go7138>比較 AV、BV、BW、BX</button>')
 if(z.others?.BU)$('switch787').insertAdjacentHTML('beforeend','<button data-go7137>比較 AV、BS、BT、BU</button>')
 if(z.others?.BS)$('switch787').insertAdjacentHTML('beforeend','<button data-go7136>比較 AV、BQ、BR、BS</button>')
 if(z.others?.BQ)$('switch787').insertAdjacentHTML('beforeend','<button data-go7134>比較 AV、BO、BQ</button>')
 if(z.others?.BP)$('switch787').insertAdjacentHTML('beforeend','<button data-go7133>比較 AV、BO、BP</button>')
 if(z.others?.BN)$('switch787').insertAdjacentHTML('beforeend','<button data-go7132>比較 AV、BM、BN</button>')
 if(z.others?.BL)$('switch787').insertAdjacentHTML('beforeend','<button data-go7130>比較 AV、BJ、BK、BL</button>')
 if(z.others?.BI)$('switch787').insertAdjacentHTML('beforeend','<button data-go7129>比較 AV、BG、BH、BI</button>')
 if(z.others?.BF)$('switch787').insertAdjacentHTML('beforeend','<button data-go7128>比較 AV、BD、BE、BF</button>')
 if(z.others?.BC)$('switch787').insertAdjacentHTML('beforeend','<button data-go7127>比較 AV、BA、BB、BC</button>')
 if(z.others?.AZ)$('switch787').insertAdjacentHTML('beforeend','<button data-go7126>比較 AV、AY、AZ</button>')
 if(z.others?.AX)$('switch787').insertAdjacentHTML('beforeend','<button data-go7125>比較 AV、AW、AX</button>')
 if(z.others?.AV)$('switch787').insertAdjacentHTML('beforeend','<button data-go7124>比較 AT、AU、AV</button>')
 if(z.others?.AU)$('switch787').insertAdjacentHTML('beforeend','<button data-go7123>比較 AS、AT、AU</button>')
 if(z.others?.AT)$('switch787').insertAdjacentHTML('beforeend','<button data-go7122>比較 AQ、AS、AT</button>')
 if(z.others?.AS)$('switch787').insertAdjacentHTML('beforeend','<button data-go7121>比較 AQ、AR、AS</button>')
 if(z.others?.AR)$('switch787').insertAdjacentHTML('beforeend','<button data-go7120>比較 AQ、AR</button>')
 if(z.others?.AQ)$('switch787').insertAdjacentHTML('beforeend','<button data-go7119>比較 AN、AQ</button>')
 if(z.others?.AP)$('switch787').insertAdjacentHTML('beforeend','<button data-go7118>比較 AO、AP</button>')
 if(z.others?.AN)$('switch787').insertAdjacentHTML('beforeend','<button data-go7117>比較 AM、AN</button>')
 if(z.others?.AM)$('switch787').insertAdjacentHTML('beforeend','<button data-go7113>比較 AK、AL、AM</button>')
 if(z.others?.AL)$('switch787').insertAdjacentHTML('beforeend','<button data-go7112>比較 AJ、AK、AL</button>')
 if(z.others?.AJ)$('switch787').insertAdjacentHTML('beforeend','<button data-aj7111>比較 AI 和 AJ</button>')
 if(z.others?.AI)$('switch787').insertAdjacentHTML('beforeend','<button data-times7102>比較 AG、AH、AI</button>')
 $('rank784').innerHTML=v.rows.map(x=>{
 const a=get784(x.slot),s=x.stats,ok=s?.days>0
 const col=(label,v)=>'<span>'+label+'<b>'+v+'</b></span>'
 const tip=!x.active?'已暫停新買進':x.pending?'舊持股仍在追蹤':ok?'結算 '+s.n+' 筆 · '+(s.excess>=0?'領先':'落後')+'大盤 '+num(Math.abs(s.excess))+' 個百分點':'本金 '+money(x.capital)+' 元 · 尚未評比'
 return '<button data-group784="'+x.slot+'" aria-pressed="'+(active784===x.slot)+'"><span class="who784"><strong><i style="background:'+palette784[x.slot]+'">'+x.slot+'</i>'+esc(short784(a))+'</strong><small>'+(x.active?'持有 '+a.book.held.length+' 檔':'暫停')+'</small></span><span class="data784">'+col('勝率',ok?rate784(s.win):'—')+col('累積報酬',ok?rate784(s.ret):'—')+col('最大回落',ok?rate784(s.dd):'—')+'</span><span class="hint784">'+tip+'</span></button>'
 }).join('')
 message('bench784',common?.days?rate784(common.index):'—')
 message('indexDD784',common?.days?rate784(common.idxDD):'—')
 message('stable784',v.pending?'更換條件後，等舊持股結清再比。':n<2?'至少要有兩組執行中才能評比。':!v.enough?'樣本還少。共同累積 60 個交易日且每組結算 20 筆後，再判斷哪組較穩定。':v.leader?v.leader+' 組目前較穩定。請對照下方的領先次數。':v.tied?'達標組別表現相同，暫不分高下。':'目前沒有一組同時達到穩定、勝率與風險門檻。')
 paint787()
 message('blocks784',common?.blocks?'每 20 天贏過大盤的次數　'+v.rows.filter(x=>x.stats).map(x=>x.slot+' 組 '+x.stats.ahead+' / '+x.stats.blocks).join('、'):'尚未滿一個共同的 20 日區段。')
 $('add784').hidden=!!z.others.D
 message('name784',active784+' 組　'+short784(a))
 message('scope784','以下設定只套用到 '+active784+' 組。起始 '+money(a.capital)+' 元，'+['成交額較高','相對強度較高','波動較低'][a.p.rank||0]+'優先。')
 message('pnl781','累計 '+signed(Math.round(a.book.nav-a.capital),' 元')+' · 已結算 '+(a.book.closed??0)+' 筆')
 message('notice781',(z.problem?'雲端更新異常，顯示上次結果。':z.waiting?'等待補齊行情。':'')+'收盤比較至 '+iso(a.day)+(['E','CB','CC','CD','CE','CF','CG','CH','CI','CJ','CK','CL','CM','CN','CO','CP','CQ','CR','CS','CT','CU','CV','CW','CX','CY','CZ','DA','DB','DC','DD','DE','DF','DG','DH','DI','DJ','DK','DL','DM','DN','DO','DP','DQ','DR','DS','DT','DU','DV','DW','DX','DY','DZ','EA','EB','EC','ED','EE','EF','EG','EH','EI','EJ','EK','EL'].includes(active784)?' · 盤後入帳':' · 盤中資產見下方'))
 message('vaultLabel784',active784+' 組模擬資產 · 元')
 message('save782','套用到 '+active784+' 組')
 if(!$('edit782').open)$('order784').value=a.p.rank||0
}
function paint787(){
 if(!root784?.comparison)return
 const four=graphSet787==='four798'
 const trio69=graphSet787==='core7139',trio68=graphSet787==='core7138',trend67=graphSet787==='core7137',fuse66=graphSet787==='core7136',duo64=graphSet787==='core7134',duo63=graphSet787==='core7133',duo62=graphSet787==='core7132',trio60=graphSet787==='core7130',trio59=graphSet787==='core7129',trio58=graphSet787==='core7128',trio57=graphSet787==='core7127',pairSet56=graphSet787==='core7126',pairSet55=graphSet787==='core7125',avSet=graphSet787==='core7124',auSet=graphSet787==='core7123',atSet=graphSet787==='relative7122',asSet=graphSet787==='balance7121',arSet=graphSet787==='pace7120',aqSet=graphSet787==='smart7119',apSet=graphSet787==='pair7118',anSet=graphSet787==='core7117',amSet=graphSet787==='trio7113',trio=trio69||trio68||trend67||fuse66||duo64||duo63||duo62||trio60||trio59||trio58||trio57||pairSet56||pairSet55||avSet||auSet||atSet||asSet||arSet||aqSet||apSet||anSet||amSet||graphSet787==='trio7112',ajPair=graphSet787==='risk7111',timed=graphSet787==='timed7102',turns=graphSet787==='turn7101',budgets=graphSet787==='budget7100',twin=ajPair||turns||budgets||graphSet787==='pair799'
 $('pair790').classList.toggle('pair799',twin)
 const chosen=trio69?['AV','BY','BZ','CA']:trio68?['AV','BV','BW','BX']:trend67?['AV','BS','BT','BU']:fuse66?['AV','BQ','BR','BS']:duo64?['AV','BO','BQ']:duo63?['AV','BO','BP']:duo62?['AV','BM','BN']:trio60?['AV','BJ','BK','BL']:trio59?['AV','BG','BH','BI']:trio58?['AV','BD','BE','BF']:trio57?['AV','BA','BB','BC']:pairSet56?['AV','AY','AZ']:pairSet55?['AV','AW','AX']:avSet?['AT','AU','AV']:auSet?['AS','AT','AU']:atSet?['AQ','AS','AT']:asSet?['AQ','AR','AS']:arSet?['AQ','AR']:aqSet?['AN','AQ']:apSet?['AO','AP']:anSet?['AM','AN']:amSet?['AK','AL','AM']:trio?['AJ','AK','AL']:ajPair?['AI','AJ']:timed?['AG','AH','AI']:turns?['AE','AF']:budgets?['AD','AE']:twin?['AC','AD']:four?['Y','Z','AA','AB']:Array.from(graphSet787)
 const subset=root784.comparison.rows.filter(x=>graphSet787==='all'||chosen.includes(x.slot))
 $('pair790').classList.toggle('four798',trio69||trio68||trend67||fuse66||four||trio57||trio58||trio59||trio60)
 const lm=twin||['LM','MN','LN','OP','MO','NP'].includes(graphSet787),qr=graphSet787==='QR',stu=graphSet787==='STU',newSet=graphSet787==='VWX',three=trio||timed||four||newSet||stu||graphSet787==='JKL';$('pair790').classList.toggle('triple791',three);$('pair790').classList.toggle('trio7112',trio);$('pair790').hidden=!qr&&!lm&&!three&&graphSet787!=='JK'
 $('pair790').innerHTML=qr||lm||three||graphSet787==='JK'?subset.map(x=>{
 const m=x.stats,has=m?.days>0
 return '<section style="--tone:'+palette784[x.slot]+'"><strong>'+x.slot+' 組 · '+(trio?({AJ:'B1-2',AK:'C05',AL:'C11',AM:'D03',AN:'J14',AO:'K03',AP:'K16',AQ:'L32',AR:'N09',AS:'O13',AT:'P10',AU:'Q18',AV:'R29',AW:'S25',AX:'S24',AY:'T02',AZ:'T13',BA:'U02',BB:'U25',BC:'U26',BD:'V09',BE:'V33',BF:'V35',BG:'X01',BH:'X07',BI:'X10',BJ:'Y28',BK:'Z07',BL:'Z10',BM:'敏02',BN:'敏13',BO:'辛19',BP:'辛22',BQ:'辰06',BR:'融02',BS:'融07',BT:'衡02',BU:'衡59',BV:'配03',BW:'配40',BX:'潮96',BY:'基01',BZ:'基15',CA:'岔20'})[x.slot]:ajPair?(x.slot==='AJ'?'B1-2':'研究 57'):timed?'研究 '+({AG:42,AH:17,AI:57})[x.slot]:turns?'研究 '+(x.slot==='AF'?65:93):budgets?'研究 '+(x.slot==='AE'?93:39):twin?'研究 '+(x.slot==='AC'?10:39):four?'研究 '+({Y:47,Z:73,AA:83,AB:86})[x.slot]:newSet?'研究 '+({V:49,W:98,X:131})[x.slot]:stu?'研究 '+({S:81,T:108,U:111})[x.slot]:x.slot==='Q'?'切換 63':x.slot==='R'?'切換 73':x.slot==='O'?'基準 17%':x.slot==='P'?'基準 11%':x.slot==='N'?'波動 ≤ 3.5%':x.slot==='M'?'先賣 1/3':x.slot==='L'?'先賣半數':x.slot==='J'?'守買價':'每天兩檔')+'</strong><small>'+(trio?({AJ:'原版 · 漲 8% 分批',AK:'弱市新買減半',AL:'漲 6% 分批',AM:'漲 8% 先賣一半',AN:'兩成大盤，賺 3% 才加買',AO:'漲 6% 先賣一半',AP:'每月四筆，可加買',AQ:'強股漲 8% 再賣半',AR:'第 4 筆起用 75%',AS:'35 萬跟大盤',AT:'贏大盤才加買',AU:'80 萬跟大盤',AV:'早盤分三次買',AW:'等突破再買',AX:'量縮守穩才買',AY:'先賣三分之一',AZ:'四成跟大盤',BA:'兩成大盤，4% 先賣半',BB:'四成大盤，6% 先賣半',BC:'四成大盤，4% 先賣半',BD:'兩成大盤，回落少買',BE:'四成大盤，回落少買',BF:'弱市提早賣一半',BG:'重複少買，兩成大盤',BH:'重複少買，四成大盤',BI:'重複少買，弱市早賣',BJ:'第四筆起才少買',BK:'重複股不加買',BL:'重複不加買，弱市早賣',BM:'排名加分，定時買',BN:'第一批等量縮',BO:'重複少買，首批等量縮',BP:'落後大盤再少買',BQ:'回落 4% 普通股減半',BR:'兩成大盤，首批等量縮',BS:'四成大盤，回落減額',BT:'兩成大盤，跌破均線先退',BU:'四成大盤，跌破均線先退',BV:'兩成大盤，看 200 天',BW:'固定四成，重複時少買',BX:'連兩天走弱再退',BY:'一半大盤，個股照 AV',BZ:'八成大盤，個股少買',CA:'四成大盤，避開過熱'})[x.slot]:ajPair?(x.slot==='AJ'?'波動大就少買':'原預算分三批'):timed?({AG:'百股一次買',AH:'整張分兩批',AI:'百股分三批'})[x.slot]:turns?(x.slot==='AF'?'成交金額大優先':'波動較小優先'):budgets?(x.slot==='AE'?'大盤轉弱少買':'依原預算買進'):twin?(x.slot==='AC'?'避開同步漲跌':'分批後守買價'):four?({Y:'漲 8% 先賣半數',Z:'每天最多買兩檔',AA:'同股等 60 天',AB:'優先挑少大跌'})[x.slot]:newSet?({V:'回箱先減碼',W:'連兩天確認',X:'四項看預算'})[x.slot]:stu?({S:'只減虧損股',T:'只減弱勢股',U:'看大盤回落'})[x.slot]:qr?(x.slot==='Q'?'20 天漲 5% 才買':'漲多就挑低波動'):lm?'收盤漲 12% 後':x.slot==='L'?'漲 12% 後分批':x.slot==='J'?'收盤漲一成後提高停損':'每天最多新買兩檔')+'</small>'+(twin?'<span class="key792">'+(ajPair?(x.slot==='AJ'?'漲 8% 賣三分之一':'漲 12% 分批'):x.slot==='AC'?'漲 8% 賣半數':'漲 12% 依買法分批')+'</span>':lm?'<div class="lots792" aria-hidden="true">'+[1,2,3,4,5].map(n=>'<i class="'+(n<=(['M','O'].includes(x.slot)?4:3)?'keep':'')+'"></i>').join('')+'</div><span class="key792">'+(['M','O'].includes(x.slot)?'5 張賣 1 留 4':'5 張賣 2 留 3')+'</span>':'')+[['累積報酬',has?rate784(m.ret):'—'],['勝率',has?rate784(m.win):'—'],['最大回落',has?rate784(m.dd):'—'],['已結算',has?m.n+' 筆':'—']].map(([k,v])=>'<small>'+k+'<b>'+v+'</b></small>').join('')+'</section>'
 }).join(''):''
 $('line784').innerHTML=graph784(subset)+'<small>'+subset.filter(x=>x.active).map(x=>'<b style="color:'+palette784[x.slot]+'">● '+x.slot+' 組</b>').join('　')+'</small>'
}
document.querySelectorAll('[data-set787]').forEach(x=>x.onclick=()=>{
 graphSet787=x.dataset.set787
 document.querySelectorAll('[data-set787]').forEach(k=>k.setAttribute('aria-pressed',String(k===x)))
 paint787()
})
$('switch787').onclick=e=>{
 if(e.target.closest('[data-go7139]')){
 $('graph784').open=true
 document.querySelector('[data-set787="core7139"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7138]')){
 $('graph784').open=true
 document.querySelector('[data-set787="core7138"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7137]')){
 $('graph784').open=true
 document.querySelector('[data-set787="core7137"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7136]')){
 $('graph784').open=true
 document.querySelector('[data-set787="core7136"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7134]')){
 $('graph784').open=true
 document.querySelector('[data-set787="core7134"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7133]')){
 $('graph784').open=true
 document.querySelector('[data-set787="core7133"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7132]')){
 $('graph784').open=true
 document.querySelector('[data-set787="core7132"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7130]')){
 $('graph784').open=true
 document.querySelector('[data-set787="core7130"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7129]')){
 $('graph784').open=true
 document.querySelector('[data-set787="core7129"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7128]')){
 $('graph784').open=true
 document.querySelector('[data-set787="core7128"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7127]')){
 $('graph784').open=true
 document.querySelector('[data-set787="core7127"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7126]')){
 $('graph784').open=true
 document.querySelector('[data-set787="core7126"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7125]')){
 $('graph784').open=true
 document.querySelector('[data-set787="core7125"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7124]')){
 $('graph784').open=true
 document.querySelector('[data-set787="core7124"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7123]')){
 $('graph784').open=true
 document.querySelector('[data-set787="core7123"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7122]')){
 $('graph784').open=true
 document.querySelector('[data-set787="relative7122"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7121]')){
 $('graph784').open=true
 document.querySelector('[data-set787="balance7121"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7120]')){
 $('graph784').open=true
 document.querySelector('[data-set787="pace7120"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7119]')){
 $('graph784').open=true
 document.querySelector('[data-set787="smart7119"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7118]')){
 $('graph784').open=true
 document.querySelector('[data-set787="pair7118"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7117]')){
 $('graph784').open=true
 document.querySelector('[data-set787="core7117"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7113]')){
 $('graph784').open=true
 document.querySelector('[data-set787="trio7113"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-go7112]')){
 $('graph784').open=true
 document.querySelector('[data-set787="trio7112"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-aj7111]')){
 $('graph784').open=true
 document.querySelector('[data-set787="risk7111"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-times7102]')){
 $('graph784').open=true
 document.querySelector('[data-set787="timed7102"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-turn7101]')){
 $('graph784').open=true
 document.querySelector('[data-set787="turn7101"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-budget7100]')){
 $('graph784').open=true
 document.querySelector('[data-set787="budget7100"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-pair799]')){
 $('graph784').open=true
 document.querySelector('[data-set787="pair799"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-four798]')){
 $('graph784').open=true
 document.querySelector('[data-set787="four798"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-vwx797]')){
 $('graph784').open=true
 document.querySelector('[data-set787="VWX"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-stu796]')){
 $('graph784').open=true
 document.querySelector('[data-set787="STU"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-qr795]')){
 $('graph784').open=true
 document.querySelector('[data-set787="QR"]').click()
 $('pair790').scrollIntoView({block:'center'})
 return
 }
 if(e.target.closest('[data-op794]')){
 $('graph784').open=true
 document.querySelector('[data-set787="OP"]').click()
 $('graph784').scrollIntoView({block:'start'})
 return
 }
 if(e.target.closest('[data-mn793]')){
 $('graph784').open=true
 document.querySelector('[data-set787="MN"]').click()
 $('graph784').scrollIntoView({block:'start'})
 return
 }
 if(e.target.closest('[data-lm792]')){
 $('graph784').open=true
 document.querySelector('[data-set787="LM"]').click()
 $('graph784').scrollIntoView({block:'start'})
 return
 }
 if(e.target.closest('[data-pair790],[data-three791]')){
 $('graph784').open=true
 document.querySelector(e.target.closest('[data-three791]')?'[data-set787="JKL"]':'[data-set787="JK"]').click()
 $('graph784').scrollIntoView({block:'start'})
 return
 }
 const id=e.target.closest('[data-jump787]')?.dataset.jump787
 if(id)$('rank784').querySelector('[data-group784="'+id+'"]')?.click()
}
$('rank784').onclick=e=>{
 const slot=e.target.closest('[data-group784]')?.dataset.group784
 if(!slot||cloudBusy||busy)return
 if($('edit782').open&&slot!==active784&&!confirm('切換組別會放棄尚未儲存的修改，確定切換？'))return
 active784=slot;$('new784').hidden=true;$('edit782').open=false;league784(root784)
 $('chosen784').scrollIntoView({block:'start'})
}
$('up784').onclick=()=>$('league784').scrollIntoView({block:'start'})
$('add784').onclick=()=>{$('new784').hidden=false;message('copy784','複製 '+active784+' 組的選股與賣出條件。新帳戶沒有持股，建立後可單獨調整。');$('new784').scrollIntoView({block:'center'})}
$('cancel784').onclick=()=>$('new784').hidden=true
$('create784').onclick=async()=>{
 if(cloudBusy||!root784||root784.others.D||!$('capital784').reportValidity())return
 const capital=+$('capital784').value
 if(!confirm('建立 D 組，獨立練習金 '+money(capital)+' 元。沿用 '+active784+' 組目前儲存的策略，從下次收盤開始。其他組的交易紀錄都會保留，共同比較起點會更新。'))return
 $('edit782').open=false
 await sync781('create',cloudState.p,cloudState.risk,capital)
}
$('export784').onclick=()=>{
 if(!root784?.comparison)return
 const rows=[['組別','判斷時機','配置單位','本金','執行中','停損%','固定或啟動%','移動回跌%','起始日','截至','結算數','勝率%','損益元','報酬%','最大回落%','大盤%','大盤回落%','超額百分點','相近投入大盤%','贏大盤區段','完整區段','帳戶累積損益元','帳戶累積報酬%']]
 for(const x of root784.comparison.rows){
 const s=x.stats||{},a=get784(x.slot),q=a.risk
 rows.push([x.slot,x.slot==='E'?'收盤':a.unit?'研究'+a.defense+' '+a.minutes.map(hh7102).join('／'):a.slot==='AF'?'65前20天成交金額大優先':a.slot==='AE'?'93大盤低於20天均價新買減半':a.slot==='AC'?'10避開同步漲跌':a.slot==='AD'?'39分批後守買價':['Y','Z','AA','AB'].includes(a.slot)?({Y:'47漲8%先賣一半',Z:'73每天最多新買兩檔',AA:'83同股等60天',AB:'86同股等60天少大跌優先'})[a.slot]:a.slot==='V'?'49回箱減碼':a.slot==='W'?'98兩天確認':a.slot==='X'?'131評分控預算':a.defense?'研究'+a.defense+'分段減碼':a.slot==='Q'?'切換63':a.slot==='R'?'切換73':a.slot==='O'?'動態73漲12%先賣三分之一':a.slot==='P'?'動態140漲12%先賣一半':a.slot==='N'?'波動至多3.5%漲12%次開盤先賣半數整張':a.slot==='M'?'漲12%次開盤先賣三分之一整張':a.slot==='L'?'收盤漲12%後下次開盤先賣半數整張':a.protect?'盤中停損和買價防守':a.slot==='K'?'每日新買至多兩檔':a.hybrid?'分K停損收盤停利':a.minute?'分K':'盤中',a.unit?a.unit+' 股':a.method===''?'等大盤':a.sizing?'動態'+Math.round(a.sizing.base*100)+'%上限'+Math.round(a.sizing.ceiling*100)+'%':x.slot==='E'||a.minute?'上限'+Math.round(a.allocation*100)+'%':'一張',x.capital,+x.active,q.stop,q.take,q.trail||0,s.from,s.to,s.n,s.win,s.profit,s.ret,s.dd,s.index,s.idxDD,s.excess,s.mix,s.ahead,s.blocks,x.life.profit,x.life.ret])
 }
 download('\ufeff'+rows.map(row=>row.map(v=>typeof v==='number'?+v.toFixed(4):v).join(',')).join('\r\n'),'雲端策略比較-'+root784.day+'.csv','text/csv;charset=utf-8')
}

const choices783=[
 [0,1,1,'以成交量和前高篩選。'],
 [104,1,2,'近 14 天波動不超過股價 3%，大盤高過前三個月最高點。'],
 [104,2,2,'近 14 天波動不超過股價 3%，大盤高過前三個月最高點。'],
 [10,1,2,'近 20 天至少贏大盤 5 個百分點，近 14 天波動不超過股價 3%。'],
 [81,1,2,'5 天均價高於 20 天均價。'],
 [65538,1,2,'20 天平均價比五天前高，近 20 天領先大盤至少 5 個百分點。'],
 [32776,1,2,'波動不超過 3%，5 天均價高於 20 天，20 天又高於 60 天。'],
 [129,1,2,'收在當天高低區間的上方四分之一。'],
 [33554464,1,2,'大盤高過前三個月高點，個股收盤高於前 60 天最高價。'],
 [2097160,1,2,'波動不超過 3%，當天成交量不超過平均 3 倍。'],
 [16386,1,2,'領先大盤至少 5 個百分點，收盤高於前 20 天最高價。']
]
function describe782(stop,take,trail){
 if(!trail)return '買在 100 元，跌到 '+num(100-stop)+' 元或漲到 '+num(100+take)+' 元就觸發。'
 const high=110+take
 return '買在 100 元，漲到 '+num(100+take)+' 元才啟動。若最高到 '+num(high)+' 元，再跌到 '+num(high*(1-trail/100))+' 元就觸發。防守價只會跟著新高往上調。'
}
function art783(r){
 const high=110+r.take,line=high*(1-r.trail/100),max=Math.max(high-100,high-line)
 const base=32+(high-100)/max*63,arm=32+10/max*63,y=32+(high-line)/max*63
 return '<svg viewBox="0 0 324 132" role="img" aria-label="買進、啟動、創高與回落賣出的示例"><g stroke="#dae6f5"><path d="M14 34H310M14 66H310M14 98H310"/></g><path d="M22 '+base+' L96 '+arm+' L200 32 L283 '+y+'" fill="none" stroke="#176de0" stroke-width="3.3" stroke-linejoin="round"/><path d="M200 32V'+y+'H307" stroke="#177967" stroke-dasharray="4 3" fill="none"/><g fill="#176de0"><circle cx="22" cy="'+base+'" r="4"/><circle cx="96" cy="'+arm+'" r="4"/><circle cx="200" cy="32" r="4"/></g><circle cx="283" cy="'+y+'" r="5" fill="#00886a"/><g font-size="12" font-weight="600" fill="#264976" text-anchor="middle"><text x="36" y="'+(base+20)+'">買 100</text><text x="99" y="'+(arm-12)+'">啟動 '+num(100+r.take,1)+'</text><text x="200" y="20">最高 '+num(high,1)+'</text><text x="270" y="'+(y+21)+'" fill="#006951">觸發 '+num(line)+'</text></g></svg>'
}
function draw782(z){
 const v=z.live,r=z.risk
 if(!v||!r)throw Error('請先重新整理，確認新版雲端設定。')
 const stale=v.active&&(!v.check||Date.now()-v.check>90000)
 const label=!v.ids.length?'等待入選':!v.active?'等交易時段':stale?'待確認':v.bad?'部分報價延遲':v.wire?'即時連線':v.covered?'串流與查價':'定期查價'
 message('wire782',label)
 $('wire782').classList.toggle('active',label==='即時連線')
 message('feed782',(!v.ids.length?'沒有待買或持股，先保留現金。':v.active?'追蹤 '+v.ids.length+' 檔。'+(v.check?'最近核對 '+liveStamp(v.check)+'。':'等待有效成交。'):'下次開盤自動檢查 '+v.ids.length+' 檔。')+'關閉網頁也會執行。')
 message('sl782','−'+r.stop+'%');message('tp782','+'+r.take+'%')
 message('mode783',r.trail?'啟動移動停利':'固定停利')
 $('trailBox783').hidden=$('demo783').hidden=!r.trail
 $('targets782').classList.toggle('moving',!!r.trail)
 if(r.trail){message('drop783','−'+r.trail+'%');$('demo783').innerHTML=art783(r)}
 message('example782',describe782(r.stop,r.take,r.trail)+' 等下一筆可成交報價賣出。')
 if(!$('edit782').open){
 const preset=recipe783
 recipe783=null
 $('order784').value=preset?(preset[4]||0):(z.p.rank||0)
 $('pick783').value=preset?preset[0]:'-1'
 $('stop782').value=preset?preset[1]:r.stop;$('take782').value=preset?preset[2]:r.take
 $('modeSelect783').value=(preset?preset[3]:r.trail)?'trail':'fixed'
 $('trail783').value=(preset?preset[3]:r.trail)||5
 preview782()
 if(preset){$('edit782').open=true;requestAnimationFrame(()=>$('edit782').scrollIntoView({block:'start'}))}
 }
}
function preview782(){
 const a=$('stop782'),b=$('take782'),drop=$('trail783'),pick=+$('pick783').value,r=choices783[pick],moving=$('modeSelect783').value==='trail'
 $('dropWrap783').hidden=drop.disabled=!moving
 message('when783',moving?'漲幾 % 啟動':'漲幾 % 停利')
 message('terms783',r?'前 20 天日均至少 '+(r[0]&64?'2,000':'1,000')+' 張，當天不低於均量的 '+(r[0]&1?1.5:1)+' 倍。'+r[3]+'突破 '+r[1]+'% 買、跌破 '+r[2]+'% 賣。':'沿用目前的選股和箱底規則。')
 const valid=a.checkValidity()&&b.checkValidity()&&(!moving||drop.checkValidity())
 const warning=moving&&(100+Number(b.value))*(1-drop.value/100)<=100?' 啟動時的防守價可能低於成本。':''
 message('calc782',valid?describe782(+a.value,+b.value,moving?+drop.value:0)+warning:'請填 0.5 至 50，最多一位小數。')
 $('save782').disabled=!valid
 return valid
}
for(const k of ['stop782','take782','trail783','modeSelect783','pick783'])$(k).oninput=$(k).onchange=preview782
$('save782').onclick=async()=>{
 if(!preview782()||cloudBusy||!cloudState)return
 const stop=+$('stop782').value,take=+$('take782').value,trail=$('modeSelect783').value==='trail'?+$('trail783').value:0
 const pick=+$('pick783').value,c=choices783[pick],next={stop,take,trail},rev=cloudState.revision
 const rank=+$('order784').value,orderChanged=rank!==(cloudState.p.rank||0)
 const info=c?'套用「'+$('pick783').selectedOptions[0].textContent+'」，啟用下一次盤後選股，撤銷未買進的預約。\n':'保留目前選股，下一筆模擬買進開始套用。\n'
 if(!confirm(active784+' 組 · '+$('order784').selectedOptions[0].textContent+'優先。'+(orderChanged?'變更排序會取消未成交買單，從下次盤後重新選股。':'')+'\n'+info+'停損 '+stop+'%，'+(trail?'漲 '+take+'% 啟動，從最高回跌 '+trail+'% 賣出。':'固定漲 '+take+'% 賣出。')+'\n已持有股票保留原規則。確定儲存？'))return
 if(c)await sync781('enable',{rank,k:2,lots:1000,amount:0,vr:1,code:'',req:c[0],up:c[1],down:c[2]},next)
 else if(orderChanged)await sync781('enable',{...cloudState.p,rank},next)
 else await sync781('risk',next)
 if(cloudState.revision>rev){
 $('edit782').open=false;draw782(cloudState)
 message('notice781',c||orderChanged?'雲端已套用新選股與賣出條件。':'新賣法已儲存，下次買進開始套用。')
 }
}


function calc794(){
 const price=+$('price794').value,av=+$('av794').value
 message('pct794',av.toFixed(1)+'%')
 const valid=price>=1&&price<=100000
 for(const id of ['O','P']){
 const o=id==='O',ok=o||av<=3.5
 const limit=1e6*Math.max(.05,Math.min(o?.20:.18,(o?.17:.11)*(3.5/av)**.25))
 let qty=valid?Math.floor(limit/(price*1000)):0
 while(qty>0){const gross=qty*price*1000;if(gross+Math.max(20,gross*.001425*.6125)+gross*.0005<=limit)break;qty--}
 message('lot'+id,!valid?'—':ok?qty+' 張':'不入選')
 message('amt'+id,!valid?'':ok?money(Math.round(limit))+' 元':'超過 3.5%')
 }
 message('msg794',!valid?'請輸入 1 到 100,000 元的股價。':av>3.5?'如果其他條件符合，O 仍能買，P 先留現金。':'兩組都通過波動門檻。還要符合大盤及個股的其他條件。')
}
$('price794').oninput=$('av794').oninput=calc794
calc794()

function size793(){
 const v=Number($('price793').value),av=+$('av793').value,w=Math.max(.05,Math.min(.2,.14*3.5/av))
 message('pct793',av.toFixed(1)+'%')
 if(!(v>=1&&v<=100000)){message('fixed793','—');message('flex793','—');message('ex793','請填入 1 到 100,000 元的股價。');return}
 const lots=limit=>{
 let q=Math.floor(1e6*limit/(v*1000))
 while(q>0){const cost=v*1000*q;if(cost+Math.max(20,cost*.001425*.6125)+cost*.0005<=limit*1e6)break;q--}
 return q+' 張'
 }
 message('fixed793',av>3.5?'不入選':lots(.14))
 message('flex793',lots(w))
 message('ex793',(av>3.5?'已超過 N 組門檻。':'通過 N 組波動門檻。')+'示例預算約 '+money(Math.round(1e6*w))+' 元。若買不起一張，就保留現金。')
}
$('price793').oninput=$('av793').oninput=size793
size793()

function hh7102(m){return String(9+Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')}
let hot69=0
for(const b of document.querySelectorAll('[data-hot69]'))b.onclick=()=>{hot69=+b.dataset.hot69;demo7102(cloudState,demoPrice)}
let count68=0
for(const b of document.querySelectorAll('[data-count68]'))b.onclick=()=>{count68=+b.dataset.count68;demo7102(cloudState,demoPrice)}
let peak64=0
for(const b of document.querySelectorAll('[data-peak64]'))b.onclick=()=>{peak64=+b.dataset.peak64;demo7102(cloudState,demoPrice)}
let both63=0,lag63=0
for(const b of document.querySelectorAll('[data-dual63]'))b.onclick=()=>{both63=+b.dataset.dual63;demo7102(cloudState,demoPrice)}
for(const b of document.querySelectorAll('[data-lag63]'))b.onclick=()=>{lag63=+b.dataset.lag63;demo7102(cloudState,demoPrice)}
let repeated62=104
for(const b of document.querySelectorAll('[data-rank62]'))b.onclick=()=>{repeated62=+b.dataset.rank62;demo7102(cloudState,demoPrice)}
let dense60=0
for(const b of document.querySelectorAll('[data-cluster60]'))b.onclick=()=>{dense60=+b.dataset.cluster60;demo7102(cloudState,demoPrice)}
let duplicate59=1
for(const b of document.querySelectorAll('[data-link59]'))b.onclick=()=>{duplicate59=+b.dataset.link59;demo7102(cloudState,demoPrice)}
let factor58=1
for(const b of document.querySelectorAll('[data-brake]'))b.onclick=()=>{factor58=+b.dataset.brake;demo7102(cloudState,demoPrice)}
let demoBreadth=50,demoPrice=25,demoPace=.75
for(const b of document.querySelectorAll('[data-pace]'))b.onclick=()=>{demoPace=+b.dataset.pace;demo7102(cloudState,demoPrice)}
for(const b of document.querySelectorAll('[data-breadth]'))b.onclick=()=>{demoBreadth=+b.dataset.breadth;demo7102(cloudState,demoPrice)}
function demo7102(z,px){
 demoPrice=px
 $('pace7120').hidden=z.slot!=='AR'
 for(const b of document.querySelectorAll('[data-pace]'))b.setAttribute('aria-pressed',String(+b.dataset.pace===demoPace))
 const weak=['AK','AM','AN','AO','AP','AQ','AR','AS','AT','AU','AV','AW','AX','AY','AZ','BA','BB','BC','BD','BE','BF','BG','BH','BI','BJ','BK','BL','BM','BN','BO','BP','BQ','BR','BS','BT','BU','BV','BW','BX','BY','BZ','CA'].includes(z.slot)&&demoBreadth<45
 $('weak7112').hidden=!['AK','AM','AN','AO','AP','AQ','AR','AS','AT','AU','AV','AW','AX','AY','AZ','BA','BB','BC','BD','BE','BF','BG','BH','BI','BJ','BK','BL','BM','BN','BO','BP','BQ','BR','BS','BT','BU','BV','BW','BX','BY','BZ','CA'].includes(z.slot)
 if(['AK','AM','AN','AO','AP','AQ','AR','AS','AT','AU','AV','AW','AX','AY','AZ','BA','BB','BC','BD','BE','BF','BG','BH','BI','BJ','BK','BL','BM','BN','BO','BP','BQ','BR','BS','BT','BU','BV','BW','BX','BY','BZ','CA'].includes(z.slot)){
 for(const b of document.querySelectorAll('[data-breadth]'))b.setAttribute('aria-pressed',String(+b.dataset.breadth===demoBreadth))
 message('demo7112',weak?'低於 45%，17 萬元縮到 8.5 萬元。':'達到 45%，維持 17 萬元預算。')
 }
 for(const b of document.querySelectorAll('[data-try7102]'))b.setAttribute('aria-pressed',String(+b.dataset.try7102===px))
 let left=weak?85000:z.slot==="AL"?150000:170000,n=0
 if(z.slot==='AR'){
 left*=demoPace
 message('demo7112','示例預算 17 萬元'+(weak?'，大盤偏弱先減半':'')+(demoPace===1?'，前 3 筆照原額':'，第 4 筆起再乘 75%')+'，可用 '+money(left)+' 元。')
 }
 $('brake58').hidden=!['BD','BE','BF','BH','BI','BJ','BK','BL'].includes(z.slot)
 if(!$('brake58').hidden){
 for(const b of document.querySelectorAll('[data-brake]'))b.setAttribute('aria-pressed',String(+b.dataset.brake===factor58))
 left*=factor58
 message('demo7112','原本 17 萬元'+(weak?'，市場偏弱先減半':'')+(factor58<1?'，帳戶回落再減三成':'')+'，可用 '+money(left)+' 元。')
 }
 if(['BR','BT','BV','BY'].includes(z.slot))message('demo7112','原本 17 萬元'+(weak?'，市場偏弱先減半':'')+'，可用 '+money(left)+' 元。')
 $('risk63').hidden=!['BO','BP','BQ','BS','BU','BW','BX','BZ','CA'].includes(z.slot)
 if(!$('risk63').hidden){
 $('pace63').hidden=z.slot!=='BP'
 $('peak64').hidden=!['BQ','BS','BU','BW','BX','BZ','CA'].includes(z.slot)
 const half=['BQ','BS','BU','BW','BX','BZ','CA'].includes(z.slot)&&peak64
 for(const b of document.querySelectorAll('[data-peak64]'))b.setAttribute('aria-pressed',String(+b.dataset.peak64===peak64))
 const behind=z.slot==='BP'&&lag63
 $('guard69').hidden=z.slot!=='CA'
 for(const b of document.querySelectorAll('[data-hot69]'))b.setAttribute('aria-pressed',String(+b.dataset.hot69===hot69))
 message('why69',hot69?'這個例子跳過。成交量超過三倍，收盤卻沒有守住高位。':'這個例子通過。成交量至少兩倍又收在最高一成，免除重複與回落扣額。下方金額另以通過篩選的普通股試算。')
 const dense68=['BW','BX','BZ','CA'].includes(z.slot)
 $('rush68').hidden=!dense68
 for(const b of document.querySelectorAll('[data-count68]'))b.setAttribute('aria-pressed',String(+b.dataset.count68===count68))
 if(dense68&&count68)left*=.5
 left*=(both63?.75:1)*(behind?.75:1)*(half?.5:1)
 for(const b of document.querySelectorAll('[data-dual63]'))b.setAttribute('aria-pressed',String(+b.dataset.dual63===both63))
 for(const b of document.querySelectorAll('[data-lag63]'))b.setAttribute('aria-pressed',String(+b.dataset.lag63===lag63))
 message('demo7112','原本 17 萬元'+(weak?'，市場偏弱先減半':'')+(dense68&&count68?'，重複且預約密集 × 50%':'')+(both63?' × 75%':'')+(behind?' × 75%':'')+(half?' × 50%':'')+'，可用 '+money(Math.round(left))+' 元。')
 message('example63',(both63?'兩組都選，普通股只用原預算的 75%。':dense68?'這裡假設只有 AV 選到，不打七五折。':'兩組沒有同時選到，照原額。')+(behind?'落後大盤，再乘 75%。':'')+(['BQ','BS','BU','BW','BX','BZ','CA'].includes(z.slot)?(half?'例如從 100 萬回到 96 萬，普通股再減半。':'例如從 100 萬回到 97 萬，還不用減半。'):'')+'按鈕只供試算。')
 }
 $('rank62').hidden=!['BM','BN'].includes(z.slot)
 if(!$('rank62').hidden){
 message('demo7112','原本 17 萬元'+(weak?'，市場偏弱先減半':'')+'，可用 '+money(left)+' 元。')
 for(const b of document.querySelectorAll('[data-rank62]'))b.setAttribute('aria-pressed',String(+b.dataset.rank62===repeated62))
 message('example62','AV 已選的甲股 '+repeated62+' 分，未重複的乙股 100 分，加 5% 後為 105 分。'+(repeated62>105?'甲股優先。':'乙股優先。')+'買進金額不變。')
 }
 $('cluster60').hidden=z.slot!=='BJ'
 for(const b of document.querySelectorAll('[data-cluster60]'))b.setAttribute('aria-pressed',String(+b.dataset.cluster60===dense60))
 $('link59').hidden=!['BG','BH','BI','BJ'].includes(z.slot)
 if(!$('link59').hidden){
 for(const b of document.querySelectorAll('[data-link59]'))b.setAttribute('aria-pressed',String(+b.dataset.link59===duplicate59))
 const factor60=z.slot==="BJ"&&!dense60?1:duplicate59;left*=factor60
 message('demo7112','17 萬元'+(weak?' × 50%':'')+(!$('brake58').hidden&&factor58<1?' × 70%':'')+(factor60<1?' × 75%':'')+'，可用 '+money(left)+' 元。')
 }
 if(z.slot==='AZ'){
 left*=.75
 message('demo7112','示例預算 17 萬元乘以 75%'+(weak?'，大盤偏弱再減半':'')+'，可用 '+money(left)+' 元。')
 }
 if(z.slot==='AU'){
 left/=4
 message('demo7112','示例預算 17 萬元按四分之一計算'+(weak?'，大盤偏弱再減半':'')+'，可用 '+money(left)+' 元。')
 }
 if(z.slot==='AS'){
 left*=65/80
 message('demo7112','以 17 萬元為例，改撥 35 萬元跟著大盤後'+(weak?'，市場偏弱再減半':'')+'，這筆預算約 '+money(Math.round(left))+' 元。')
 }
 const rows=z.minutes.map((m,i)=>{
 const room=z.slot==='AX'?left*[.5,.7,1][i]:left/(z.minutes.length-i),fee=(q,price=px)=>{const v=q*price,o=(q%1000)*price,k=x=>x?Math.max(20,x*.001425*.6125):0;return v*1.0005+o*.001+k(o)+k(v-o)}
 const sizingPx=['AJ','AK','AL','AM','AN','AO','AP','AQ','AR','AS','AT','AU','AV','AW','AX','AY','AZ','BA','BB','BC','BD','BE','BF','BG','BH','BI','BJ','BK','BL','BM','BN','BO','BP','BQ','BR','BS','BT','BU','BV','BW','BX','BY','BZ','CA'].includes(z.slot)?px*1.005:px;let shares=Math.floor(room/sizingPx/z.unit)*z.unit
 while(shares&&fee(shares,sizingPx)>room)shares-=z.unit
 n+=shares;left-=fee(shares)
 return '<span>'+(['BN','BO','BQ','BR','BW','BX','BZ','CA'].includes(z.slot)&&i===0?'09:11 起':hh7102(m))+(['AW','AX'].includes(z.slot)?' 起':'')+'<b>'+(shares?money(shares)+' 股':'預算不足')+'</b></span>'
 })
 $('simulate7102').innerHTML=rows.join('')+'<p>示例共買 '+money(n)+' 股，剩約 '+money(Math.round(left))+' 元。'+(['AW','AX'].includes(z.slot)?'假設三批都符合，按示例單價估算。每批只試買 5 分鐘。':'假設各批同價，沒有觸發停損。')+'實際股數依各批價格調整。'+(['AM','AN','AO','AP','AQ','AR','AS','AT','AU','AV','AW','AX','AY','AZ','BA','BB','BC','BD','BE','BF','BG','BH','BI','BJ','BK','BL','BM','BN','BO','BP','BQ','BR','BS','BT','BU','BV','BW','BX','BY','BZ','CA'].includes(z.slot)&&n?'達標時先試賣 '+money(Math.floor(n/(z.slot==='AY'?3:2)))+' 股。':'')+'</p>'
}
for(const b of document.querySelectorAll('[data-try7102]'))b.onclick=()=>demo7102(cloudState,+b.dataset.try7102)
function held783(x){
 if(x.unit)return x.method+' 型 · 剩 '+money(x.qty*x.unit)+' 股'+(x.batch&&!x.hit&&!x.fire?' · 下批 '+hh7102(cloudState.minutes[x.batch.next]):'')+'<br>停損 '+num(x.stop)+' 元 · 箱底 '+num(x.limit)+' 元<br>'+(x.hit||x.fire?'等待全部賣出':x.nextLots?'預定先賣 '+money(x.nextLots*x.unit)+' 股':x.protected?(['AJ','AK','AL','AM','AN','AO','AP','AQ','AR','AS','AT','AU','AV','AW','AX','AY','AZ','BA','BB','BC','BD','BE','BF','BG','BH','BI','BJ','BK','BL','BM','BN','BO','BP','BQ','BR','BS','BT','BU','BV','BW','BX','BY','BZ','CA'].includes(cloudState.slot)?'已分批賣出，防守價隨最高收盤上調。':'已獲利分批，剩下改守買價。'):'最高收盤基準 '+num(x.peak)+' 元')

 if(cloudState?.defense){
 const cuts=[...(x.reductions||[]),...(x.part?[x.part]:[])]
 const progress=cuts.length?'已賣 '+cuts.reduce((s,r)=>s+r.lots,0)+' 張，扣費收回 '+money(cuts.reduce((s,r)=>s+r.paid,0))+' 元。<br>':''
 const next=x.hit||x.fire?(x.failedBreak?'假突破，':'')+'等全部賣出':x.nextLots?(x.cut?.source?'回箱，':'')+'下個可成交開盤先賣 '+x.nextLots+' 張':'目前沒有待賣張數'
 const detail=x.score!=null?'買進評分 '+x.score+'/4 · '+(x.score<3?'半額':'原預算')+'<br>':x.boxTop?'原箱頂 '+num(x.boxTop*x.factor)+' 元 · '+(x.age<5?'已過 '+x.age+' / 5 天':'已過觀察期')+'<br>':''
 return (['AD','AE','AF','AG','AH','AI','AJ','AK','AL','AM','AN','AO','AP','AQ','AR','AS','AT','AU','AV','AW','AX','AY','AZ','BA','BB','BC','BD','BE','BF','BG','BH','BI','BJ','BK','BL','BM','BN','BO','BP','BQ','BR','BS','BT','BU','BV','BW','BX','BY','BZ','CA'].includes(cloudState.slot)?(x.protected?'已分批賣出，剩下改守買價。':'獲利分批成交後，才改守買價。')+'<br>':'')+detail+progress+x.method+' 型 · 剩 '+x.qty+' 張 · '+next+'<br>盤中停損 '+num(x.stop)+' 元 · 箱底防線 '+num(x.limit)+' 元<br>最高收盤基準 '+num(x.peak)+' 元<br>'+(x.moving?'收盤停利線 '+num(x.moving)+' 元':'收盤漲到 '+num(x.take)+' 元才啟動')
 }
 if(cloudState?.hybrid)return (x.method?x.method+' 型買進 · ':'')+(!['L','M','N','O','P','Q','R','S','T','U','V','W','X','Y','Z','AA','AB','AC','AD','AE','AF','AG','AH','AI','AJ','AK','AL','AM','AN','AO','AP','AQ','AR','AS','AT','AU','AV','AW','AX','AY','AZ','BA','BB','BC','BD','BE','BF','BG','BH','BI','BJ','BK','BL','BM','BN','BO','BP','BQ','BR','BS','BT','BU','BV','BW','BX','BY','BZ','CA'].includes(cloudState.slot)?'':x.part?'已賣 '+x.part.lots+' 張，扣費後收回 '+money(x.part.paid)+' 元。損益已合併計算。<br>剩下 ':x.qty<(x.method==='O'?3:x.method==='P'?2:cloudState.splitDen||2)?'張數不足，等全部賣出。<br>':x.hit||x.fire?'等待全部賣出。<br>':x.trim?'等下次可成交開盤先賣 '+Math.floor(x.qty/(x.method==='O'?3:x.method==='P'?2:cloudState.splitDen||2))+' 張。<br>':'收盤到 '+num(x.entry*x.factor*1.12)+' 元，準備分批賣。<br>')+(x.protected?'已啟動買價防守<br>':'')+x.qty+' 張 · 最高收盤基準 '+num(x.peak)+' 元<br>盤中停損 '+num(x.stop)+' 元 · 箱底防線 '+num(x.limit)+' 元<br>'+(x.moving?'收盤停利線 '+num(x.moving)+' 元':'收盤漲到 '+num(x.take)+' 元才啟動')
 if(cloudState?.minute)return x.qty+' 張 · 最高 '+num(x.peak)+' 元<br>停損 '+num(x.stop)+' 元 · 箱底防線 '+num(x.limit)+' 元<br>'+(x.moving?'移動防線 '+num(x.moving)+' 元':'漲到 '+num(x.take)+' 元啟動')
 if(x.daily)return x.qty+' 張 · 最高收盤基準 '+num(x.peak)+' 元<br>收盤停損 '+num(x.stop)+' 元 · 箱底防線 '+num(x.limit)+' 元<br>'+(x.moving?'移動防線 '+num(x.moving)+' 元':'收盤到 '+num(x.take)+' 元啟動')
 const tier=x.rules?.trail?(x.moving?'最高 '+num(x.peak)+' 元 · <strong>回跌到 '+num(x.moving)+' 元觸發</strong>':'最高 '+num(x.peak)+' 元 · 漲到 '+num(x.take)+' 元啟動'):'固定停利 '+num(x.take)+' 元'
 return tier+'<br>停損 '+num(x.stop)+' 元 · 收盤防線 '+num(x.limit)+' 元。'
}


function refresh782(){
 if(current==='cloud781'&&ready&&!busy&&!cloudBusy&&!document.hidden&&config?.unlocked&&!$('edit782').open)sync781()
}
setInterval(()=>{if(active784!=='E'&&cloudState?.live?.active&&root784&&[root784,...Object.values(root784.others||{})].some(x=>x.live.ids.length))refresh782()},20000)
document.addEventListener('visibilitychange',refresh782)


let cloudState=null,cloudBusy=false
function impact788(z){
 const trades=(z.book.journal||[]).slice(-90).flatMap(x=>x.log||[]).filter(x=>Number.isFinite(x.net)&&(x.type==='賣出'||x.type.includes('全損')))
 $('impact788').hidden=!trades.length
 if(!trades.length)return
 let streak=0,longest=0
 for(const x of trades){streak=x.net<0?streak+1:0;longest=Math.max(streak,longest)}
 message('loss789','最長連虧 '+longest+' 筆 · 最近連虧 '+streak+' 筆')
 const total=trades.reduce((t,x)=>t+x.net,0),wins=trades.map(x=>x.net).filter(x=>x>0).sort((a,b)=>b-a)
 const drop=n=>total-wins.slice(0,n).reduce((a,b)=>a+b,0)
 message('profit788',z.slot+' 組已結算 '+trades.length+' 筆，其中 '+wins.length+' 筆賺錢。'+(wins.length<3?'獲利筆數還少，先觀察。':total>0&&drop(3)<=0?'扣掉最賺的三筆，就沒有獲利了。':drop(3)>0?'扣掉最賺的三筆，仍有獲利。':'目前還沒獲利。'))
 $('minus788').innerHTML=[0,1,3].map(n=>'<div>'+(n?'扣掉前 '+n+' 筆':'結算損益')+'<b>'+(wins.length<n?'—':signed(Math.round(drop(n)),' 元'))+'</b></div>').join('')
}
function demo7101(slot){
 for(const el of document.querySelectorAll('[data-example7101]'))el.setAttribute('aria-pressed',String(el.dataset.example7101===slot))
 const a=['甲股','6 億元','波動 2%'],b=['乙股','9 億元','波動 3%'],af=slot==='AF'
 $('rank7101').innerHTML=(af?[b,a]:[a,b]).map((row,i)=>'<span><b>'+(i?'候補':'先選')+' '+row[0]+'</b>'+row[1]+'　'+row[2]+'</span>').join('')+'<p>'+(af?'AF 先選乙股，因為過去 20 天估計有 9 億元成交，比甲股熱絡。':'AE 先選甲股，它平均一天的價格波動比較小。')+'這是假設例子。</p>'
}
for(const el of document.querySelectorAll('[data-example7101]'))el.onclick=()=>demo7101(el.dataset.example7101)
function demo7100(price){
 for(const el of document.querySelectorAll('[data-price7100]'))el.setAttribute('aria-pressed',String(+el.dataset.price7100===price))
 const lots=budget=>{let qty=Math.floor(budget/(price*1000));while(qty>0){const value=qty*price*1000;if(value+Math.max(20,value*.001425*.6125)+value*.0005<=budget)break;qty--}return qty}
 message('full7100',lots(170000)+' 張')
 message('small7100',lots(85000)+' 張')
 message('why7100',price===85?'一張正好 85,000 元，加上費用就超過減半後的預算，這次跳過。':'一張約 25,000 元，預算減半後可買 3 張。只買整張，不借錢。')
}
for(const el of document.querySelectorAll('[data-price7100]'))el.onclick=()=>demo7100(+el.dataset.price7100)
function draw781(z){
 const daily=z.slot==='E'||['CB','CC','CD','CE','CF','CG','CH','CI','CJ','CK','CL','CM','CN','CO','CP','CQ','CR','CS','CT','CU','CV','CW','CX','CY','CZ','DA','DB','DC','DD','DE','DF','DG','DH','DI','DJ','DK','DL','DM','DN','DO','DP','DQ','DR','DS','DT','DU','DV','DW','DX','DY','DZ','EA','EB','EC','ED','EE','EF','EG','EH','EI','EJ','EK','EL'].includes(z.slot),minute=!!z.minute
 for(const k of ['day782','intraday786','editing786','edit781'])$(k).hidden=daily||minute
 for(const k of ['daily786','sizing786'])$(k).hidden=!daily||['CB','CC','CD','CE','CF','CG','CH','CI','CJ','CK','CL','CM','CN','CO','CP','CQ','CR','CS','CT','CU','CV','CW','CX','CY','CZ','DA','DB','DC','DD','DE','DF','DG','DH','DI','DJ','DK','DL','DM','DN','DO','DP','DQ','DR','DS','DT','DU','DV','DW','DX','DY','DZ','EA','EB','EC','ED','EE','EF','EG','EH','EI','EJ','EK','EL'].includes(z.slot)
 $('bars787').hidden=!minute||!!z.hybrid
 $('hybrid788').hidden=!z.hybrid
 const guard=!!z.defense,qr=guard||z.slot==='Q'||z.slot==='R',wait795=qr&&!z.method
 const am=['AM','AN','AO','AP','AQ','AR','AS','AT','AU','AV','AW','AX','AY','AZ','BA','BB','BC','BD','BE','BF','BG','BH','BI','BJ','BK','BL','BM','BN','BO','BP','BQ','BR','BS','BT','BU','BV','BW','BX','BY','BZ','CA'].includes(z.slot),ak=am||['AK','AM','AN','AO','AP','AQ','AR','AS','AT','AU','AV','AW','AX','AY','AZ','BA','BB','BC','BD','BE','BF','BG','BH','BI','BJ','BK','BL','BM','BN','BO','BP','BQ','BR','BS','BT','BU','BV','BW','BX','BY','BZ','CA'].includes(z.slot),al=z.slot==='AL',aj=ak||al||z.slot==='AJ',timed=!!z.unit,af=z.slot==='AF',ae=timed||af||z.slot==='AE'
 $('demo7100').hidden=!ae||af||timed
 $('preview7102').hidden=!timed
 if(timed){demoBreadth=50;demo7102(z,25)}
 $('demo7101').hidden=!af
 if(af)demo7101('AF')
 if(ae)demo7100(25)
 const timedLesson=timed?[z.slot==='AG'?'10 點買一次':z.slot==='AH'?'早上分兩次買':'分三次買到午盤','用 17 萬元示範，按 '+z.unit+' 股一單位，扣除費用能買多少？','優先|成交金額大,每天最多|新買 2 檔,每批|看剩餘預算','預算除以剩下的批數。各時段取 5 分鐘內第一根有成交的分線開價，等該分鐘結束才記帳。停損後取消後面各批。帳戶留 1,680 元支付費用。零股以一般分線估算，每邊另加 0.1% 滑價，實際可能買不到。']:null
 const j14=z.book.core,more14=z.book.held.filter(x=>x.extra||x.added).map(x=>x.id+(x.added?' 已加 '+money(x.added.shares)+' 股':' 預約加買，上限 '+money(x.extra.budget)+' 元')).join('、')
 const used18=z.book.quota?.used||0
 const trail19=z.book.held.filter(h=>h.sellAt&&!h.part&&!h.profitDone&&!h.fire&&!h.hit).map(h=>h.id+' '+(h.trim?'已預約賣半':'門檻 '+h.sellAt+'%')).join('、')
 const count20=(z.book.recentAR||[]).reduce((n,t)=>n+t.n,0)
 const cycle67=!j14?'等待第一個有效收盤':j14.parked?'已退回保留金':j14.days<60?'先持有・第 '+j14.days+' 天':'跟著大盤'
 const guide67='大盤部位獨立記帳。第 60 個交易日起，看前一天的收盤和最近 60 天平均。低於平均，就在今天收盤換成現金，回到平均以上再跟著大盤。例如昨天收在 99、平均 100，今天收盤先退，這筆錢仍保留給大盤，不買個股。'+(j14?.decision?'本次依據 '+j14.decision+' 的資料。':'')
 const panel67='狀態|'+cycle67+',大盤專用|'+(j14?money(j14.value).replaceAll(',','')+' 元':'未扣款')+',分批時間|09:11 起'
 const panel68=panel67.replace(cycle67,!j14?'等待首次收盤':j14.parked?'退回保留金':j14.days<200?'先持有・第 '+j14.days+' 天':'跟著大盤')
 const guide68='第 200 個交易日起，昨天收盤低於 200 天平均，今天收盤才把大盤部位換成現金。回到平均或更高，隔天收盤買回。現金仍留給大盤。'
 const less68='近十個交易日含今天較早排入的單子，已有三筆預約，而且 AV 也持有或預約這檔普通股，就再少買一半。例如 17 萬元先打七五折，再減半，剩 63,750 元。強勢股免扣。'
 const lesson={BY:["固定五成大盤，個股照 AV",'50 萬元給大盤，50 萬元給個股。個股跟 AV 一樣挑選，資金不足時就少買幾檔。','大盤本金|50 萬元,個股起始金額|50 萬元,首批時間|09:11','現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。分三批在 09:11、09:30、10:00 嘗試買進。每批最多等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BZ:["固定八成大盤，重複時少買",'比較前 20 個交易日的成交金額，AV 沒有持有或預約的股票，排序加分 5%。100 萬元中，80 萬元跟著大盤，20 萬元留給個股。剩餘現金不足整筆預算時，會跳過這檔。若 AV、AX 收盤都持有或預約，這筆少買四分之一。除非成交量達前 20 日平均兩倍，收盤又落在當日最高的一成。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', less68+'以整個帳戶的收盤淨值計算，比歷來最高點少至少 4% 時，普通股新買預算再減半。符合上述放量又強勢收盤的股票，兩項都不扣。原有持股不會因此賣掉。現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。第一批在 09:11、09:16 看前 10 分鐘，後 5 分鐘成交量比前 5 分鐘少至少兩成、價格不低於上一分鐘且接近這 10 分鐘的量加權均價（上下 0.5%），就嘗試買。否則 09:21 再試。其餘兩批為 09:30 和 10:00。每批最多等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],CA:["避開過熱，四成大盤，重複時少買",'若 AV 也選到，成交量超過平常三倍，或收盤落在當天價格區間下方七成，就跳過這檔普通股。例如最低 90、最高 100，收盤不到 97 就先不買。若量達兩倍且收在最高一成則例外。比較前 20 個交易日的成交金額，AV 沒有持有或預約的股票，排序加分 5%。100 萬元中，40 萬元跟著大盤，60 萬元留給個股。若 AV、AX 收盤都持有或預約，這筆少買四分之一。除非成交量達前 20 日平均兩倍，收盤又落在當日最高的一成。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', less68+'以整個帳戶的收盤淨值計算，比歷來最高點少至少 4% 時，普通股新買預算再減半。符合上述放量又強勢收盤的股票，兩項都不扣。原有持股不會因此賣掉。現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。第一批在 09:11、09:16 看前 10 分鐘，後 5 分鐘成交量比前 5 分鐘少至少兩成、價格不低於上一分鐘且接近這 10 分鐘的量加權均價（上下 0.5%），就嘗試買。否則 09:21 再試。其餘兩批為 09:30 和 10:00。每批最多等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BV:["兩成看 200 天，個股照 AV",'20 萬元給大盤，80 萬元給個股。跟 AV 一樣挑股票，差別在大盤轉弱時能暫時退場。',panel68,guide68+'現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。分三批在 09:11、09:30、10:00 嘗試買進。每批最多等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BW:["固定四成大盤，重複時少買",'比較前 20 個交易日的成交金額，AV 沒有持有或預約的股票，排序加分 5%。100 萬元中，40 萬元跟著大盤，60 萬元留給個股。若 AV、AX 收盤都持有或預約，這筆少買四分之一。除非成交量達前 20 日平均兩倍，收盤又落在當日最高的一成。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', less68+'以整個帳戶的收盤淨值計算，比歷來最高點少至少 4% 時，普通股新買預算再減半。符合上述放量又強勢收盤的股票，兩項都不扣。原有持股不會因此賣掉。現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。第一批在 09:11、09:16 看前 10 分鐘，後 5 分鐘成交量比前 5 分鐘少至少兩成、價格不低於上一分鐘且接近這 10 分鐘的量加權均價（上下 0.5%），就嘗試買。否則 09:21 再試。其餘兩批為 09:30 和 10:00。每批最多等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BX:["等兩天確認，重複時少買",'比較前 20 個交易日的成交金額，AV 沒有持有或預約的股票，排序加分 5%。100 萬元中，40 萬元看大盤趨勢，60 萬元留給個股。若 AV、AX 收盤都持有或預約，這筆少買四分之一。除非成交量達前 20 日平均兩倍，收盤又落在當日最高的一成。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', '第 60 個交易日起看前一天與 60 天均價。第一次只看一天，以後連兩天收在均價下才在次日收盤退出大盤，回到均價就於次日收盤買回。'+less68+'以整個帳戶的收盤淨值計算，比歷來最高點少至少 4% 時，普通股新買預算再減半。符合上述放量又強勢收盤的股票，兩項都不扣。原有持股不會因此賣掉。現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。第一批在 09:11、09:16 看前 10 分鐘，後 5 分鐘成交量比前 5 分鐘少至少兩成、價格不低於上一分鐘且接近這 10 分鐘的量加權均價（上下 0.5%），就嘗試買。否則 09:21 再試。其餘兩批為 09:30 和 10:00。每批最多等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BT:["兩成看大盤，個股照 AV",'20 萬元給大盤，80 萬元給個股。跟 AV 一樣挑股票，差別在大盤轉弱時能暫時退場。',panel67,guide67+'現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。分三批在 09:11、09:30、10:00 嘗試買進。每批最多等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BU:["四成看大盤，回落時少買", '40 萬元給大盤，60 萬元給個股。沿用 BS 的選法，AV 有名單時，未重複的股票排名加分 5%。若 AV、AX 都選同一檔，普通股預算打七五折。',panel67,guide67+'帳戶從收盤最高點回落至少 4% 時，普通股新買再減半。若成交量達過去 20 日均量兩倍且收在當日最高一成，兩項都不扣。首五天收盤漲滿 3%、還沒分賣才考慮加買。分三批在 09:11、09:30、10:00 嘗試買進。每批最多等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BR:["照 AV 分錢，第一筆多等一下",'100 萬元中，20 萬元跟著大盤，80 萬元用於個股。選股和買進金額跟 AV 一樣。開盤後如果股價還不穩，第一筆最多多等 10 分鐘。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', '現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。第一批在 09:11、09:16 看前 10 分鐘，後 5 分鐘成交量比前 5 分鐘少至少兩成、價格不低於上一分鐘且接近這 10 分鐘的量加權均價（上下 0.5%），就嘗試買。否則 09:21 再試。其餘兩批為 09:30 和 10:00。每批最多等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BS:["定時買，回落 4% 少買一半",'比較前 20 個交易日的成交金額，AV 沒有持有或預約的股票，排序加分 5%。100 萬元中，40 萬元跟著大盤，60 萬元留給個股。若 AV、AX 收盤都持有或預約，這筆少買四分之一。除非成交量達前 20 日平均兩倍，收盤又落在當日最高的一成。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', '以整個帳戶的收盤淨值計算，比歷來最高點少至少 4% 時，普通股新買預算再減半。符合上述放量又強勢收盤的股票，兩項都不扣。原有持股不會因此賣掉。現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。分三批在 09:11、09:30、10:00 嘗試買進。每批最多等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BQ:["回落 4% 普通股減半",'比較前 20 個交易日的成交金額，AV 沒有持有或預約的股票，排序加分 5%。100 萬元中，40 萬元跟著大盤，60 萬元留給個股。若 AV、AX 收盤都持有或預約，這筆少買四分之一。除非成交量達前 20 日平均兩倍，收盤又落在當日最高的一成。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', '以整個帳戶的收盤淨值計算，比歷來最高點少至少 4% 時，普通股新買預算再減半。符合上述放量又強勢收盤的股票，兩項都不扣。原有持股不會因此賣掉。現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。第一批在 09:11、09:16 看前 10 分鐘，後 5 分鐘成交量比前 5 分鐘少至少兩成、價格不低於上一分鐘且接近這 10 分鐘的量加權均價（上下 0.5%），就嘗試買。否則 09:21 再試。其餘兩批為 09:30 和 10:00。每批最多等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BO:["重複少買，首批等量縮",'比較前 20 個交易日的成交金額，AV 沒有持有或預約的股票，排序加分 5%。100 萬元中，40 萬元跟著大盤，60 萬元留給個股。若 AV、AX 收盤都持有或預約，這筆少買四分之一。除非成交量達前 20 日平均兩倍，收盤又落在當日最高的一成。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', '加分不會增加每筆預算。現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。第一批在 09:11、09:16 看前 10 分鐘，後 5 分鐘成交量比前 5 分鐘少至少兩成、價格不低於上一分鐘且接近這 10 分鐘的量加權均價（上下 0.5%），就嘗試買。否則 09:21 再試。其餘兩批為 09:30 和 10:00。每批最多等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BP:["落後大盤再少買",'比較前 20 個交易日的成交金額，AV 沒有持有或預約的股票，排序加分 5%。100 萬元中，40 萬元跟著大盤，60 萬元留給個股。若 AV、AX 收盤都持有或預約，這筆少買四分之一。除非成交量達前 20 日平均兩倍，收盤又落在當日最高的一成。帳戶近 120 個交易日漲幅輸給大盤，所有新買再少四分之一。未滿 120 日不啟用這項減額。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', '加分不會增加每筆預算。現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。09:11、09:30、10:00 各等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BM:["不重複加分，定時買",'比較前 20 個交易日的成交金額，AV 沒有持有或預約的股票，排序加分 5%。100 萬元中，20 萬元跟著大盤，80 萬元留給個股。未使用帳戶跌幅減碼。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', '加分不會增加每筆預算。現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。09:11、09:30、10:00 各等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BN:["第一批等量縮，最晚 09:21",'比較前 20 個交易日的成交金額，AV 沒有持有或預約的股票，排序加分 5%。100 萬元中，20 萬元跟著大盤，80 萬元留給個股。未使用帳戶跌幅減碼。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', '加分不會增加每筆預算。現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。第一批在 09:11、09:16 看前 10 分鐘，後 5 分鐘成交量比前 5 分鐘少至少兩成、價格不低於上一分鐘且接近這 10 分鐘的量加權均價（上下 0.5%），就嘗試買。否則 09:21 再試。其餘兩批為 09:30 和 10:00。每批最多等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BJ:["第四筆起，重複才少買",'最近 10 個交易日內，前三筆預約用原額。從第 4 筆起，若 AV 已有或預約同一檔，通常少買四分之一。成交量達前 20 天平均兩倍，且收盤落在當天最高的一成區間，仍照原額。100 萬元中，40 萬元跟著大盤，60 萬元留給個股。帳戶收盤曾到 100 萬，跌至 95 萬或以下，新買預算就減三成。回到 95 萬以上再恢復。'+(z.brake58===.7?'目前減三成。':'目前未觸發。')+'','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|4%、6% 或 8%', '例如預算 17 萬元，第 4 筆一般重複股只用 127,500 元。當天最低 90、最高 100，收在 99 以上且量夠就不因重複而縮額。現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。09:11、09:30、10:00 各等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，大盤比 20 個交易日前低時改成 4%，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BK:["重複股只買一次",'第一次照原額。盤後若 AV 已持有或預約同一檔，隔天就不再加買。100 萬元中，40 萬元跟著大盤，60 萬元留給個股。帳戶收盤曾到 100 萬，跌至 95 萬或以下，新買預算就減三成。回到 95 萬以上再恢復。'+(z.brake58===.7?'目前減三成。':'目前未觸發。')+'','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', '例如已買 10 萬元，原本可以多買 2.5 萬元，重複時這筆就留作現金。現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。09:11、09:30、10:00 各等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若沒有重複且大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BL:["重複不加買，弱市早賣",'第一次照原額。盤後若 AV 已持有或預約同一檔，隔天就不再加買。100 萬元中，40 萬元跟著大盤，60 萬元留給個股。帳戶收盤曾到 100 萬，跌至 95 萬或以下，新買預算就減三成。回到 95 萬以上再恢復。'+(z.brake58===.7?'目前減三成。':'目前未觸發。')+'','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|4%、6% 或 8%', '例如已買 10 萬元，原本可以多買 2.5 萬元，重複時這筆就留作現金。現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。09:11、09:30、10:00 各等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若沒有重複且大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，大盤比 20 個交易日前低時改成 4%，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BG:["兩成跟大盤，重複少買",'AV 已有或預約同一檔，通常少買四分之一。成交量達前 20 天平均兩倍，且收盤落在當天最高的一成區間，仍照原額。100 萬元中，20 萬元跟著大盤，80 萬元留給個股。未使用帳戶跌幅減碼。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', '例如當天最低 90、最高 100，收在 99 以上且量夠就不因重複而縮額。現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。09:11、09:30、10:00 各等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BH:["四成跟大盤，重複少買",'AV 已有或預約同一檔，通常少買四分之一。成交量達前 20 天平均兩倍，且收盤落在當天最高的一成區間，仍照原額。100 萬元中，40 萬元跟著大盤，60 萬元留給個股。帳戶收盤曾到 100 萬，跌至 95 萬或以下，新買預算就減三成。回到 95 萬以上再恢復。'+(z.brake58===.7?'目前減三成。':'目前未觸發。')+'','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', '例如當天最低 90、最高 100，收在 99 以上且量夠就不因重複而縮額。現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。09:11、09:30、10:00 各等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BI:["重複少買，大盤弱時早賣",'AV 已有或預約同一檔，通常少買四分之一。成交量達前 20 天平均兩倍，且收盤落在當天最高的一成區間，仍照原額。100 萬元中，40 萬元跟著大盤，60 萬元留給個股。帳戶收盤曾到 100 萬，跌至 95 萬或以下，新買預算就減三成。回到 95 萬以上再恢復。'+(z.brake58===.7?'目前減三成。':'目前未觸發。')+'','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|4%、6% 或 8%', '例如當天最低 90、最高 100，收在 99 以上且量夠就不因重複而縮額。現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。09:11、09:30、10:00 各等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，大盤比 20 個交易日前低時改成 4%，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BD:["兩成跟大盤，回落時少買",'100 萬元中，20 萬元跟著大盤，80 萬元留給個股。帳戶收盤曾到 100 萬，跌至 95 萬或以下，新買預算就減三成。回到 95 萬以上再恢復。'+(z.brake58===.7?'目前減三成。':'目前未觸發。')+'','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', '現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。09:11、09:30、10:00 各等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BE:["四成跟大盤，回落時少買",'100 萬元中，40 萬元跟著大盤，60 萬元留給個股。帳戶收盤曾到 100 萬，跌至 95 萬或以下，新買預算就減三成。回到 95 萬以上再恢復。'+(z.brake58===.7?'目前減三成。':'目前未觸發。')+'','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', '現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。09:11、09:30、10:00 各等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BF:["四成跟大盤，弱市提早賣",'100 萬元中，40 萬元跟著大盤，60 萬元留給個股。帳戶收盤曾到 100 萬，跌至 95 萬或以下，新買預算就減三成。回到 95 萬以上再恢復。'+(z.brake58===.7?'目前減三成。':'目前未觸發。')+'','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|4%、6% 或 8%', '現金不足就跳過。首五天收盤漲滿 3%、還沒觸發分賣，才考慮加買。09:11、09:30、10:00 各等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，大盤比 20 個交易日前低時改成 4%，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BA:["兩成跟大盤，漲 4% 先賣一半",'100 萬元中，20 萬元跟著大盤，80 萬元留給個股。買進後前五個交易日內，已漲 3% 且還沒達到先賣一半的條件，才考慮加買。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 4% 或 8%', '例如買在 100 元，一般收盤到 104 元，強勢到 108 元，隔天 09:11 起才試賣一半，實際價格可能不同。09:11、09:30、10:00 各等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 4% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BB:["四成跟大盤，漲 6% 先賣一半",'100 萬元中，40 萬元跟著大盤，60 萬元留給個股。每檔仍照 AV 算預算，現金不足就跳過。買進後前五個交易日內，已漲 3% 且還沒達到先賣一半的條件，才考慮加買。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', '例如買在 100 元，一般收盤到 106 元，強勢到 108 元，隔天 09:11 起才試賣一半，實際價格可能不同。09:11、09:30、10:00 各等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],BC:["四成跟大盤，漲 4% 先賣一半",'100 萬元中，40 萬元跟著大盤，60 萬元留給個股。每檔仍照 AV 算預算，現金不足就跳過。買進後前五個交易日內，已漲 3% 且還沒達到先賣一半的條件，才考慮加買。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 4% 或 8%', '例如買在 100 元，一般收盤到 104 元，強勢到 108 元，隔天 09:11 起才試賣一半，實際價格可能不同。09:11、09:30、10:00 各等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 3.5%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 4% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],AY:['先賣三分之一，讓剩下的繼續跑','100 萬元中，20 萬元跟著大盤，80 萬元留給個股。買進後前五個交易日內，已漲 3% 且還沒達到先賣三分之一的條件，才考慮加買。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣三分之一|漲 6% 或 8%', '例如有 900 股，第一次達標試賣 300 股，留下 600 股。09:11、09:30、10:00 各等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 4%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣三分之一，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣三分之一。'+(more14?more14+'。':'')+(trail19||'')],AZ:['四成跟大盤，六成選個股','100 萬元中，40 萬元跟著大盤，60 萬元留給個股。買進後前五個交易日內，已漲 3% 且還沒達到先賣一半的條件，才考慮加買。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', '例如 AV 可投入 17 萬元，這組就用 12 萬 7,500 元，單檔首日最多為計算本金的 15%。09:11、09:30、10:00 各等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 4%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],AW:['等突破，到時間仍買','20 萬元跟著大盤，80 萬元留給個股。09:11、09:30、10:00 開始看，每 5 分鐘看一次，最晚分別等到 09:21、09:50、10:30。把剛過去的十分鐘切成兩半。如果最新收盤價高過前半段的最高價，就開始試買。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', '例如前五分鐘最高 50 元，後五分鐘最後收 50.1 元，就算突破。到期沒有突破也試買。每批用剩餘的錢除以剩餘次數。看最近五個交易日。股票漲 4%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],AX:['量縮守穩才買','20 萬元跟著大盤，80 萬元留給個股。09:11、09:30、10:00 開始看，每 5 分鐘看一次，最晚分別等到 09:21、09:50、10:30。最近五分鐘成交量不超過之前五分鐘的八成，股價在十分鐘成交量加權均價上下 0.5% 內，最後一分鐘沒有再跌，才試買。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', '例如前五分鐘成交 100 張，後五分鐘最多 80 張，還要符合價格條件。三批分別用剩餘預算的 50%、70%、100%。沒等到就跳過該批。看最近五個交易日。股票漲 4%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],AV:['早盤分三次買，贏過大盤才加碼','100 萬元中，20 萬元跟著大盤，80 萬元留給個股。買進後前五個交易日內，已漲 3% 且還沒達到先賣一半的條件，才考慮加買。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', '09:11、09:30、10:00 各等 5 分鐘。例如預算 15 萬元，先用 5 萬元，第二批用餘額的一半，第三批用餘額。買不到就保留現金。看最近五個交易日。股票漲 4%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],AU:['八成跟大盤，個股不加碼','100 萬元中，第一次有效收盤用 80 萬元模擬持有加權指數，留 20 萬元買個股。大盤下跌時，這一組也容易跟著跌。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',個股起始|20 萬元,首日上限|基準的 5%', '例如同一檔股票在 AT 的首日預算為 17 萬元，AU 就只用 4 萬 2,500 元，在 09:11、10:00、12:30 分批嘗試買進。每批用剩下的錢除以剩餘次數，買完當天以後不再加碼。勝率只算個股，總報酬和回撤包含指數。'+(trail19||'')],AT:['贏過大盤才加碼','100 萬元中，20 萬元跟著大盤，80 萬元留給個股。買進後前五個交易日內，已漲 3% 且還沒達到先賣一半的條件，才考慮加買。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',加買次數|最多一次,先賣一半|漲 6% 或 8%', '看最近五個交易日。股票漲 4%、大盤漲 5%，就不加買。若大盤只漲 2%，隔天 09:11 至 09:15 還守住買價，才有機會加買，最多用首日投入的四分之一。一般收盤漲 6% 先賣一半，收盤高過前五天且五天表現贏大盤時，等漲 8% 才先賣一半。'+(more14?more14+'。':'')+(trail19||'')],AS:['35 萬元跟著大盤','模擬本金 100 萬元。第一次有效收盤撥出 35 萬元跟著加權指數，剩下 65 萬元用來買股票。如果原本可買 16 萬元，現在用 13 萬元。買點集中時，也維持這個比例。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',起始個股資金|65 萬,分批賣出|6% 或 8%',(j14?'大盤部位估計損益 '+money(j14.net)+' 元。':'指數部位只計入資產，個股勝率另算。')+'前五天內漲滿 3% 且還沒達賣半門檻，次日符合條件才能加買一次，上限為首日投入的四分之一。收盤比前五天每一天都高、五天表現又贏過大盤，就算強勢。'+(more14?more14+'。':'')+(trail19||'')],AR:['第 4 筆起，買少一點','看最近 10 個交易日，前 3 筆照原本預算買。從第 4 筆起只用 75%，例如 16 萬元改成 12 萬元。每天移除過期的紀錄，跨月照算。','近十日預約|'+count20+' 筆,第 4 筆起|用 75%,跟大盤|'+(j14?money(j14.value).replaceAll(',','')+' 元':'首收撥 20 萬'),'新預約沒成交也算一筆，加碼不算。首五日內漲滿 3% 且還沒到賣半門檻，次日守住買價可加買一次，最多首日實付的四分之一。強勢股須收盤高過前五天每一天，且五天表現贏過大盤。'+(j14?'大盤估計損益 '+money(j14.net)+' 元。':'首次有效收盤撥 20 萬元模擬跟著大盤。')+(more14?more14+'。':'')+(trail19||'')],AQ:['強勢股多等一下','假設買在 100 元，今天收在 107 元。若收盤高過前五天每一天，且五天漲幅贏大盤，就等到 108 元。否則已達 106 元門檻，隔天試賣一半。每天收盤重看，已預約的維持原計畫。','跟大盤|'+(j14?money(j14.value).replaceAll(',','')+' 元':'首個收盤撥 20 萬')+',普通股況|漲 6% 賣半,強勢股況|漲 8% 賣半',(j14?'大盤部位估計損益 '+money(j14.net)+' 元。':'大盤用指數估算，計入總資產，個股勝率另算。')+'前五天內漲滿 3% 且還沒到賣半門檻，隔天 09:11 至 09:15 仍守住原買價才考慮加買。最多一次，限首日實付四分之一，總成本不超過帳戶的 25%。'+(more14?more14+'。':'')+(trail19||'')],AO:['漲 6% 先賣一半','和 AM 一樣找股票。買在 100 元，收盤到 106 元，隔天先試賣一半。留一半跟著漲，不另外加買。','先賣門檻|漲 6%,每天新買|最多 2 檔,持有上限|7 檔','提早賣出讓部分獲利先入袋，遇到持續大漲的股票也會少賺。剩下的股票照 AM 原有防守線處理。'],
 AP:['每月四筆，漲了再加買','當月新預約已用 '+used18+' 筆。沒成交也占名額，加碼不占。新買 16 萬元，首五天收盤漲滿 3% 且未滿 6%，次日看餘款最多再買 4 萬元。','新預約|每月 4 筆,加碼|限 1 次,漲 6%|先賣一半','按進場交易日計算月份。標示僅跨月的預約只在下一交易日已換月時有效。先排新單，再用餘款。加碼須在 09:11 至 09:15 仍未跌破原均價，合計成本最多為帳戶的 25%。加買後用新均價判斷。'+(more14||'目前沒有待加碼或已加碼的持股。')],AN:['保留兩成跟大盤，賺錢再加買','100 萬元中，20 萬元模擬跟著加權指數走。個股沿用 AM 選法，原本買 16 萬元，首五天收盤漲滿 3% 且未滿 8%，隔天 09:11 至 09:15 仍未跌破買價，最多再買 4 萬元。每檔只加一次。','大盤部位|'+(j14?money(j14.value).replaceAll(',','')+' 元':'待首次收盤')+',個股加碼|最多 25%,漲 8%|先賣一半',(j14?'大盤部位已計入總資產，估計損益 '+money(j14.net)+' 元。':'首次有效收盤才扣 20 萬元。')+'大盤用指數估算，不列入個股勝率。先排新單，再用餘款加碼。每檔合計成本限淨值 25%。暫停會取消新買與加碼，已持有的大盤仍跟著變動。'+(more14||'目前沒有加碼紀錄中的持股。')],AM:['漲到目標，先賣一半','和 AK 一樣挑股票。買在 100 元，收盤到 108 元，隔天試賣一半。剩下的繼續跟著股價走。','每批|100 股起,每天最多|新買 2 檔,收盤漲 8%|先賣一半','連續 20 天有成交的股票中，站上 20 天均價的不到 45%，就把新買預算減半。缺統計時先不買。'],AK:['少數股票撐盤，就少買一點','收盤高於 20 天平均價的股票不到 45%，新買的預算再減半。試著切換下面兩個比例，看看股數怎麼變。','每批|100 股起,每天最多|新買 2 檔,收盤漲 8%|先賣 1/3','只算連續 20 天有成交的股票。分母為零或缺當日統計時暫停新買。示例原預算 17 萬元，實際依大盤和個股波動調整。'],
 AL:['一檔最多用 15%，漲 6% 先賣一部分','假設帳戶有 100 萬元，每檔最多分到 15 萬元。試選股價，看三次能買幾股。','每批|100 股起,每天最多|新買 2 檔,收盤漲 6%|先賣 1/3','先限制單檔上限，再依大盤和個股波動縮小預算。例如買價 100 元，收盤達 106 元後，下一個交易日才安排分批。'],
 AJ:['波動大就少買','假設已分到 17 萬元，分三次買。點選股價，看每次能買幾股。','每批|100 股起,每天最多|新買 2 檔,收盤漲 8%|先賣 1/3','依前 20 天的成交金額排序，跳過和持股或預約走勢太像的股票。最近 14 天平均波幅超過 3.5% 時再縮小預算，例如 7% 就減半。09:11、10:00、12:30 起各等 5 分鐘，先按前一根開價多留 0.5% 估股數，超出預算就跳過。零股用一般分線估價，另計滑價。'],AG:timedLesson,AH:timedLesson,AI:timedLesson,
 AF:['只剩一個位置，先買誰？','兩檔股票都符合條件且買得起。切換下方按鈕，看看同樣的股票為何會選出不同結果。','先篩選|符合條件,再排序|看成交額,每天最多|買 2 檔','用突破前 20 個交易日的收盤價乘當天成交股數，再把每天的金額相加。金額相同先選波動小的，再按代號排。大盤低於 20 天均價，新買預算減半。AF 沿用整張交易，只有分批獲利賣出成交後，剩下的才改守買價。'],

 AE:['大盤走弱，新買預算減半',(!z.active?'已暫停新買。':!z.method?'大盤尚未符合進場條件。':z.below20?'低於 20 天均價，本次只用一半預算。':'目前按原預算挑選。')+'以原預算 17 萬元為例，試算含費用能買幾張。','假設大盤|低於均價,新買|預算減半,原持股|照原規則','先用最近 20 天大盤收盤價算平均，今天低於平均才減半，剛好相等不減。每天最多新買 2 檔。試算用原預算 17 萬，實際金額會依資產、股價波動與現金改變。只有獲利分批成交後才把剩下的停損線提到買進價。'],

 AC:['少買一起漲、一起跌的股票','跟手上和今天已預約的股票比較。最近 60 天走勢太像，就先跳過這一檔。今天因此略過 '+(z.blocked||0)+' 檔。','相似程度|0.60,上限|0.70,結果|可續選','用每日漲跌算相關係數，越接近 1，漲跌越同步。只要跟其中一檔超過 0.70 就跳過，剛好 0.70 可繼續。共同有效天數不足 40 天或無法計算也跳過。通過仍要看預算。'],
 AD:['獲利先賣一部分，再守住買價','每天最多新買 2 檔。先賣一部分獲利後，剩下的停損線才調回買進價。','買進|100 元,原停損|92 元,分批後|100 元','假設收盤漲到 112 元，預約隔天開盤分批賣。實際成交後才改守 100 元。若只是大盤轉弱減碼或尚未成交，仍守原停損。跳空、滑價和費用都可能造成虧損。'],

 Y:['先收回一部分，其他繼續持有','收盤比買價漲 8% 後，下次能成交的開盤先賣一半。','買 6 張|100 元,收盤到|108 元,先賣出|3 張','若只買 1 張就不拆。買 5 張先賣 2 張，留下 3 張。會按下次開盤價模擬成交，可能低於 108 元。'],
 Z:['每天最多新買兩檔','一天有很多股票達標時，先選波動較小的兩檔，帳戶最多持有 7 檔。','已有|4 檔,達標|5 檔,最多新買|2 檔','已有 6 檔時，就算 5 檔達標，也只剩 1 個空位。收盤漲 12% 後，依買進時的方式分批賣出。'],
 AA:['同一檔賣完後等 60 個交易日','優先買近期波動小的股票。先賣一半時不開始倒數，等全數賣完才開始。','全數賣完|開始等,第 60 天|仍不買,第 61 天|可再買','不含休市日。第 60 天收盤後若有新突破，最快隔天開盤再買。其他股票仍可買進。'],
 AB:['先挑最近比較少大跌的股票','同樣等 60 個交易日才重買。依近 20 天的跌幅排序，大跌一次比小跌幾次更扣分。','跌 4%|扣 16 分,跌 2% 兩次|扣 8 分,優先選|扣分少','把每天的跌幅乘以自己後加總，上漲日不扣分。若其餘天都沒跌，4 × 4 大於 2 × 2 加 2 × 2，後者排前面。同分先看波動，再看代號。'],

 V:['買後 5 天 · 跌回箱內先賣一部分','如果收盤跌回原箱頂下方，下個能成交的開盤先賣原張數的三分之一。','原本|6 張,回箱|賣 2 張,繼續看|留 4 張','例如原箱頂 100 元，買進後收在 99 元，就準備減碼。只賣整張，不足 3 張不拆。已賣的張數會扣掉，若同時要全部退出，先照全賣規則。'],
 W:['突破要夠高，跌回看兩天','首次跨過箱頂 1% 的當天還要漲到至少 2%。買進後 5 天內，若連兩天收在原箱頂下方，第二天量更大，就等下個可成交開盤全賣。','原箱頂|100 元,需收在|≥ 102 元,觀察期|5 天','假設買進後第一天收 99 元，成交 2 千張。隔天收 99.5 元，成交 3 千張。兩天都低於 100 元且量增加，即使第二天小漲也會觸發。'],
 X:['四項打分，先決定買多少','達到 3 項或 4 項就用原預算，少於 3 項先減半。下方用原預算 16 萬元示範。','原預算|16 萬,0 至 2 項|8 萬,3 至 4 項|16 萬','每項算 1 分。突破至少 2%、突破幅度至少達近 14 天平均波動的六成、開盤比昨天收盤高不超過 2%、收盤高於前 20 天最高價。實際預算還要看波動和可用現金，扣費後不足一張就不買。']
 }[z.slot]
 $('detail797').hidden=!lesson
 if(lesson){
 message('idea797',lesson[0]);message('rule797',lesson[1]);message('more797',lesson[3])
 $('example797').innerHTML=lesson[2].split(',').map(item=>{const [x,y]=item.split('|');return '<span>'+x+'<b>'+y+'</b></span>'}).join('')
 }
 $('guard796').hidden=!guard
 if(guard){
 message('held7112',timed?money(6*z.unit)+' 股':'6 張');message('phase796',iso(z.day).slice(5)+' 大盤 · '+['未觸發','第 1 級','第 2 級','第 3 級'][z.level])
 message('who796',(z.slot==='S'?'只減收盤低於買價的股票。':'只減收盤低於自己 20 天均價的股票。')+(z.level?'符合條件的持股'+['','共賣三分之一。','共賣三分之二。','全部賣出。'][z.level]:'目前不因大盤減碼。')+(z.book.held.length?'':'目前沒有持股。'))
 $('steps796').innerHTML=[6,4,2,0].map((n,i)=>'<span aria-current="'+(z.level===i)+'">'+(i?'第 '+i+' 級':'原本')+'<b>'+(n?'留 '+(timed?n*z.unit+' 股':n+' 張'):'全賣')+'</b></span>').join('')
 message('guide796',['U','W','X','Y','Z','AA','AB','AC','AD','AE','AF','AG','AH','AI','AJ','AK','AL','AM','AN','AO','AP','AQ','AR','AS','AT','AU','AV','AW','AX','AY','AZ','BA','BB','BC','BD','BE','BF','BG','BH','BI','BJ','BK','BL','BM','BN','BO','BP','BQ','BR','BS','BT','BU','BV','BW','BX','BY','BZ','CA'].includes(z.slot)?'和最近 60 天最高收盤相比，大盤下跌 4%、8%、12% 時，依序進入第 1、2、3 級。':'大盤低於 20 天均價是第 1 級，低於 60 天均價是第 2 級。如果已在第 2 級，且 20 天均價也低於 60 天均價，就是第 3 級。')
 }
 $('flow795').hidden=!qr
 if(qr){
 message('now795',ak||al?(!z.active?'已暫停買進':wait795?'等大盤符合條件，先不買':ak&&z.marketScale==null?'等待市場統計':'單檔最多 '+num(100*z.allocation)+'%'):!z.active?'已暫停買進':wait795?'等大盤符合條件，先不買':ae&&z.below20?'O 型選股 · 減半後基準 8.5%':z.method==='O'?'用 O 型選股 · 基準預算 17%':'用 P 型選股 · 基準預算 11%')
 message('rule795',ak?(z.breadth?.count?'收盤站上 20 天均價的有 '+z.breadth.above+'／'+z.breadth.count+' 檔（'+num(z.breadth.above/z.breadth.count*100)+'%）。'+(z.marketScale===.5?'新買再減半。':'不額外減半。'):'等待下一筆盤後資料，才會計算有幾成股票站上平均價。'):aj?'大盤高過 20 天均價超過 5% 就降低預算，個股波動大也能入選。大盤低於均價時，新買預算減半。':['Q','S'].includes(z.slot)?'大盤近 20 天漲至少 5%，才用 O 型挑股票。':'大盤比 20 天均價高出超過 5%，就改用 P 型，只挑波動不超過 3.5% 的股票。其餘用 O 型。')
 }
 const calm=z.slot==='N',third=z.slot==='M'||z.slot==='O'||z.method==='O',dynamic=!!z.sizing,split=qr||third||calm||dynamic||z.slot==='L'
 $('dyn794').hidden=!dynamic||timed
 if(dynamic)message('rule794',ae&&z.below20?'原本 17% 的預算減為 8.5%。依個股波動調整後，單檔為資產的 2.5% 到 10%。':third?'波動 3.5% 時，每檔預算是總資產的 17%。波動越小，最多用到 20%。波動越大，最低用 5%。':'只挑波動不超過 3.5% 的股票。剛好 3.5% 時預算是 11%，越平穩就能多買，最多用 18%。')
 $('calm793').hidden=!calm
 const early798=['Y','AA','AB','AC'].includes(z.slot)
 if(split)$('split791').innerHTML='<div class="lots791"><b>買 5 張</b> → <b>先賣 '+(third&&!early798?1:2)+' 張</b> → <b>留 '+(third&&!early798?4:3)+' 張</b></div>'+(third&&!early798?'不到 3 張就不拆。':'只買 1 張就不拆。')+'分批賣出的錢先回到現金，賣完才算一次勝負。'
 $('split791').hidden=!split||wait795||timed;const jk=split||z.slot==='J'||z.slot==='K'
 $('guide790').hidden=!jk
 if(jk){
 message('focus790',lesson?z.slot+' 組　研究 '+z.defense:guard?z.slot+' 組　研究 '+z.defense+' · 分段減碼':qr?z.slot+' 組　'+(z.slot==='Q'?'切換 63 · 等大盤走強':'切換 73 · 漲多轉保守'):dynamic?(third?'O 組　漲 12% 後先賣三分之一':'P 組　漲 12% 後先賣一半'):calm?'N 組　先挑波動小的，漲 12% 後先賣一半':third?'M 組　漲 12% 後先賣三分之一':split?'L 組　漲 12% 後先賣一半':z.protect?'J 組　漲一成後守住買價':'K 組　每天最多新買 2 檔')
 message('how790',['AQ','AR','AS','AT','AU','AV','AW','AX','AY','AZ','BA','BB','BC','BD','BE','BF','BG','BH','BI','BJ','BK','BL','BM','BN','BO','BP','BQ','BR','BS','BT','BU','BV','BW','BX','BY','BZ','CA'].includes(z.slot)?((z.slot==='BF'||z.slot==='BI'||z.slot==='BJ'||z.slot==='BL')?'大盤比 20 個交易日前低時漲 4%，平常漲 6':'一般漲 '+(z.slot==='BA'||z.slot==='BC'?4:6))+'%、強勢漲 8%，達標後隔天 09:11 起試賣'+(z.slot==='AY'?'三分之一':'一半')+'。分批賣出後，保留最高收盤漲幅的三分之一當作防守線。例如買在 100 元，最高收 115 元，防守線就是 105 元。跳空時可能賣得更低。':aj?'收盤漲 '+(z.split||8)+'%，隔天 09:11 起先賣'+(am?'一半':'三分之一')+'，算到 1 股。成交後，把最高收盤漲幅的三分之一設為防守線。買在 100 元、最高收 115 元，防守線就是 105 元。跳空時可能賣得更低。':timed?(z.slot==='AG'?'收盤漲 8% 先賣一半。':'收盤漲 12%，O 型先賣三分之一，P 型先賣一半。')+'隔天 09:11 起試賣，獲利分批成交才改守買價。大盤低於 20 天均價，新買預算減半。':ae?'收盤漲到 12%，下一次能成交的開盤先賣一部分。O 型賣三分之一，P 型賣一半。成交後剩下的改守買價。':early798?'收盤漲到 8% 後，下次可成交開盤先賣一半。只賣整張。':qr?'買進時就決定賣法，以後大盤改變也不變。收盤漲到 12% 後，下次能成交的開盤，O 型先賣三分之一，P 型先賣一半。只賣整張。':third?'25 元買進，收盤到 28 元以上，下次能成交的開盤先賣三分之一。只賣整張，零頭留下。當天可能低於 28 元。':split?'例如 25 元買進，收盤到 28 元以上，下次能成交的開盤先賣一半，零頭留下。賣價看當時開盤，剩下的照原規則追蹤。':z.protect?'100 元買進，收盤漲到 110 元，下一個交易日起停損就從 92 元調高到 100 元。跳空和費用仍可能造成虧損。':'就算一天選到 7 檔，也只預約最多 2 檔。優先買波動小的，持有總數最多 7 檔。停損固定在買價下方 8%。')
 }
 if(z.hybrid){
 message('check788',!z.live.ids.length?'等待入選':!z.live.active?'等交易時段':z.live.bad?'行情待核對':'盤中守停損')
 const trial=z.slot==='I'
 $('edge789').hidden=!trial
 message('allocation788',['DV','DW','DX','DY','DZ','EA','EB','EC','ED','EE','EF','EG','EH','EI','EJ','EK','EL'].includes(z.slot)?'各路依本金設定上限，現金不互借。':['DS','DT','DU','DV','DW','DX','DY','DZ','EA','EB','EC','ED','EE','EF','EG','EH','EI','EJ','EK','EL'].includes(z.slot)?'每路獨立計算，每檔最多 6.67 萬，半年線沒升時減半。':wait795?'目前只追蹤已有的持股。最多同時持有 7 檔。':'每檔最多投入 '+Math.round(z.allocation*100)+'%，目前約 '+money(Math.floor(z.book.nav*z.allocation))+' 元。最多 '+(z.slots||5)+' 檔。')
 message('take7111','+'+z.risk.take+'% 啟動')
 message('trail7111',z.risk.trail+'% 賣出')
 message('intraday7111','移動停利用收盤價判斷，盤中碰到啟動價還不算。')
 message('sell7111','以買價 100 元為例，收盤達 '+(100+z.risk.take)+' 元才啟動移動停利。最高收盤 130 元，之後收盤跌到 '+num(130*(1-z.risk.trail/100))+' 元或更低，'+(timed?'次日 09:11 起試賣。':'等下一個能成交的開盤賣出。')+'收盤跌破箱底 2% 也會安排賣出。')
 message('stop789','−'+z.risk.stop+'% 停損')
 message('example789',String(100-z.risk.stop))
 message('screen789',ak||al?'優先看成交金額大的股票，跳過和已選股票走勢太接近的標的。分批按前一根開價多留 0.5% 估算，超出預算就跳過。零股用普通分線估價，可能和實際成交有差距。':timed?'突破時須同時高於箱頂至少 2%。買進起 5 天內若連兩天跌回箱內且量增，次日 09:11 起試賣。':['Y','Z','AA','AB','AC','AD','AE','AF','AG','AH','AI','AJ','AK','AL','AM','AN','AO','AP','AQ','AR','AS','AT','AU','AV','AW','AX','AY','AZ','BA','BB','BC','BD','BE','BF','BG','BH','BI','BJ','BK','BL','BM','BN','BO','BP','BQ','BR','BS','BT','BU','BV','BW','BX','BY','BZ','CA'].includes(z.slot)?'首次跨過原箱頂 1% 時須同時達到 2%。買進起 5 天內若連兩天收回箱內，第二天量更大，等下次能成交的開盤全賣。':z.slot==='W'?'個股近 20 天領先大盤至少 5 個百分點，首次突破時收盤高過前高至少 2% 且量增。':qr?'個股要比大盤多漲至少 5 個百分點，股價突破箱頂 1% 且成交量放大。':dynamic?(third?'沿用 M 組選股，按波動調整每檔預算。':'沿用 N 組選股，按波動調整每檔預算。'):calm?'先看 L 組條件，再排除平均波動超過 3.5% 的股票。':jk?'與 I 組同樣要求近 20 日領先大盤至少 5 個百分點，另檢查股價和均價的距離。':trial?'先依 H 組條件選股，再檢查近 20 天有沒有領先大盤至少 5 個百分點。':'與 F、G 採用相同選股條件。')
 }
 impact788(z)
 if(minute){
 const pct=Math.round(z.allocation*100)
 message('allocation787','每檔最多投入資產的 '+pct+'%，目前約 '+money(Math.floor(z.allocation*z.book.nav))+' 元。扣除費用後買整張，最多持有 5 檔。')
 message('check787',!z.live.ids.length?'等待入選':!z.live.active?'等交易時段':z.live.bad?'行情待核對':'每分鐘檢查')
 }
 const b=z.book,p=z.p,universe=new Map(config.universe.map(x=>[x.id,x.name])),name=id=>esc(id+' '+(universe.get(id)||''))
 const ids=rows=>rows.map(x=>x.id+(x.rollOnly?'（僅跨月）':'')+(x.score!=null?' '+x.score+'/4':'')+(x.qty?x.unit?(x.budget?' 預算 '+money(Math.round(x.budget))+' 元':' × '+money(x.qty*x.unit)+' 股'):' × '+x.qty+' 張'+(x.weight?'（預算 '+num(100*x.weight)+'%）':''):'')).join('、')||'無'
 const moneyChange=x=>signed(Math.round(x),' 元')
 const row=x=>'<p>'+(x.time?liveStamp(x.time).slice(6)+'　':'')+name(x.id)+(x.qty?x.unit?(x.budget?' 預算 '+money(Math.round(x.budget))+' 元':' × '+money(x.qty*x.unit)+' 股'):' × '+x.qty+' 張':'')+' · '+esc(x.type)+(x.why?'（'+esc(x.why)+'）':'')+(x.price?' '+num(x.price)+' 元':'')+(x.net==null?'':'　'+moneyChange(x.net))+(x.trailLine?(z.hybrid?'<br>最高收盤 ':'<br>最高 ')+num(x.highest)+' 元，移動防線 '+num(x.trailLine)+' 元':'')+'</p>'
 const held=b.held.filter(x=>x.fire||x.hit)
 const status=z.active?'自動執行中':'已暫停新買進'
 const warning=z.problem?'讀取失敗，已保留上次結果，雲端會再試。':z.waiting?'等候資料補齊，未補齊的日期不交易。':''
 message('preview781',warning||iso(z.day).slice(5)+' · '+(z.active?b.held.length+' 檔持有':'暫停買入')+' · '+(z.paired?'已綁定通知':'尚未綁定通知'))
 if(!daily&&!minute)draw782(z);message('notice781',warning+'選股資料至 '+iso(z.day)+' · 台灣時間')
 message('state781',status);message('date781',z.live.date?iso(z.live.date).slice(5)+' 盤中紀錄':'選股與交易')
 message('pair781',z.paired?'已綁定一台裝置。新結果會發送到該裝置。':'尚未綁定。點「手機通知」允許並試送。')
 message('value781',money(b.nav));message('pnl781','累計 '+moneyChange(b.nav-1e6))
 $('totals781').innerHTML=['可用現金|'+money(b.cash),'持股|'+b.held.length+' / '+(z.slots||5),'收盤回落最大|'+pc(b.dd)].map(t=>'<div>'+t.split('|')[0]+'<b>'+t.split('|')[1]+'</b></div>').join('')
 $('news781').innerHTML='<div class="queue781">已預約買進　<b>'+ids(b.orders)+'</b><br>等待賣出　<b>'+ids(held)+'</b>'+(split?'<br>等分批賣出　<b>'+ids(b.held.filter(x=>(x.trim||x.cut)&&!x.hit&&!x.fire).map(x=>({...x,qty:x.nextLots||Math.floor(x.qty/(early798?2:x.method==='O'?3:x.method==='P'?2:z.splitDen))})))+'</b>':'')+'</div>'+(z.log.map(row).join('')||'<p>當日沒有模擬成交。</p>')+(z.active&&!b.orders.length&&!z.live.date?'<small>'+(z.list.length?'未預約買進。可能剛啟用、已持有、預算不足或沒有空位。':'沒有符合的股票，先留現金。')+'</small>':'')
 message('count781','查看入選名單（'+z.list.length+' 檔）')
 $('hits781').innerHTML=z.list.map(x=>'<div class="bxLine"><b>'+name(x.id)+'</b><p>'+(x.score!=null?x.score+'/4 分 · '+(x.score<3?'半額':'原預算')+'。':'')+'收盤 '+num(x.close)+' 元，前高 '+num(x.top)+' 元。成交量是平常 '+num(x.ratio)+' 倍。</p>'+(config.dates.includes(z.day)?'<button data-eod="'+x.id+'">看走勢</button>':'請先更新本機行情再看圖。')+'</div>').join('')||'今天沒有股票過關。'
 message('held781','持股與損益（'+b.held.length+' 檔）')
 $('hold781').innerHTML=b.held.map(x=>'<div class="bxLine"><b>'+name(x.id)+'　'+moneyChange(x.net)+'</b><p>'+iso(x.buy)+' 買進 · 最近 '+num(x.price)+' 元<br>'+held783(x)+(x.paused?'暫停，等盤後核對。':x.hit||x.fire?'待賣出。':'')+(x.missing?'缺價 '+x.missing+' 天。':'')+'</p></div>').join('')||'目前沒有持股。'
 $('journal781').innerHTML=b.journal.slice().reverse().map(j=>'<div class="bxLine"><b>'+iso(j.day)+' · '+j.count+' 檔入選</b><p>資產 '+money(j.nav)+' 元</p>'+j.log.map(row).join('')+'</div>').join('')||'從啟用後的第一個新交易日開始記錄。'
 message('rule781',aj?'第一次跨過箱頂 1% 的那天，收盤要高出箱頂至少 2%。收盤跌破箱底 2% 就安排次日 09:11 起賣出。高低點左右各確認兩天。':(p.code?'只看 '+p.code+'。':'')+'收盤突破最近高點 '+p.up+'% 才買，收盤跌破最近低點 '+p.down+'% 就等下次開盤賣。高低點左右各看 '+p.k+' 天。')
 $('terms781').innerHTML=['過去 20 天平均每天至少 '+p.lots+' 張，當天成交量至少是平常 '+p.vr+' 倍。',...(p.amount?['平常至少成交 '+p.amount+' 萬元。']:[]),...labels780(p)].map(x=>'<li>'+esc(x)+'</li>').join('')
 $('cb45').hidden=!['CB','CC','CD','CE','CF','CG','CH','CI','CJ','CK','CL','CM','CN','CO','CP','CQ','CR','CS','CT','CU','CV','CW','CX','CY','CZ','DA','DB','DC','DD','DE','DF','DG','DH','DI','DJ','DK','DL','DM','DN','DO','DP','DQ','DR','DS','DT','DU','DV','DW','DX','DY','DZ','EA','EB','EC','ED','EE','EF','EG','EH','EI','EJ','EK','EL'].includes(z.slot)
 if(['CB','CC','CD','CE','CF','CG','CH','CI','CJ','CK','CL','CM','CN','CO','CP','CQ','CR','CS','CT','CU','CV','CW','CX','CY','CZ','DA','DB','DC','DD','DE','DF','DG','DH','DI','DJ','DK','DL','DM','DN','DO','DP','DQ','DR','DS','DT','DU','DV','DW','DX','DY','DZ','EA','EB','EC','ED','EE','EF','EG','EH','EI','EJ','EK','EL'].includes(z.slot)){
 $('cb45').innerHTML='<strong>'+({CB:'分3010 · 等大盤站穩再買',CC:'穩530 · 同一天分三次買',CD:'散5300 · 一天最多新買三檔',CE:'合06 · 最多四檔，保留現金',CF:'合24 · 一天新買一檔',CG:'雙02 · 最多四檔',CH:'雙23 · 上漲後回落才賣',CI:'守06 · 移動停利加停損',CJ:'衡研15 · 四檔停利',CK:'衡研36 · 半年線走高',CL:'衡研37 · 五檔停利',CM:'續27 · 看波動賣',CN:'續33 · 連兩天確認',CO:'航08 · 強勢延長',CP:'航09 · 分批賣',CQ:'航25 · 弱時少買',CR:'航30 · 弱時慢買',CS:'座04 · 六檔延長',CT:'座13 · 六檔分賣',CU:'座18 · 七檔選強',CV:'流16 · 弱時留四檔',CW:'流23 · 末兩檔選強',CX:'流35 · 弱股打七折',CY:'融配04 · 弱市少買',CZ:'融配06 · 六檔選強',DA:'融配13 · 七檔選強',DB:'選研13 · 溫和量增',DC:'選研42 · 下跌時撐住',DD:'選研43 · 量增選強',DE:'合選30 · 近月切換',DF:'合選23 · 先熱再抗跌',DG:'合選22 · 先熱再量增',DH:'協研34 · 輪流挑',DI:'協研31 · 看近週',DJ:'協研38 · 看週與月',DK:'協研17 · 看半年線',DL:'合流02 · 輪流挑',DM:'合流13 · 看近週',DN:'合流24 · 看週月',DO:'合流35 · 看半年線',DP:'調研07 · 輪流挑',DQ:'調研29 · 看週月',DR:'調研42 · 找共識',DS:'154 · 兩路看市場',DT:'2458 · 三路看市場',DU:'2350 · 加強共識',DV:'研118 · 第一路多買',DW:'研123 · 第二路多買',DX:'研025 · 放寬上限',DY:'研112 · 中間放一半',DZ:'配研176 · 三路各放寬',EA:'配研112 · 偏冷少買',EB:'配研039 · 第二路一半',EC:'配研096 · 三四三配置',ED:'零研083 · 百股三批',EE:'零研086 · 偏冷少買',EF:'股研20 · 小單不補',EG:'股研43 · 跌深少買',EH:'股研46 · 冷時挑股',EI:'分研02 · 小單不補',EJ:'分研07 · 小單合批',EK:'分研10 · 防同跌',EL:'分研14 · 錯開選股'})[z.slot]+'</strong><p>' + (z.slot==='EI'?'偏冷且近 20 日落後或持平時少買四分之一。該路資產從高點跌超過 8% 再少兩成，剩不到一萬元不補零股。零股每批最低手續費 20 元。不到 45% 股票站上 20 日平均價算市場弱。':z.slot==='EJ'?'第一路偏冷減碼且不補小單。第二路跌深減碼，第三路跌深或偏冷落後減碼。零股每滿 1.5 萬拆一批，最少一批、最多三批。零股每批最低手續費 20 元。不到 45% 股票站上 20 日平均價算市場弱。':z.slot==='EK'?'沿用 EI，近 40 天至少有 3 天和持股各跌 2% 以上的新股，預算再少八分之一。零股每批最低手續費 20 元。不到 45% 股票站上 20 日平均價算市場弱。':z.slot==='EL'?'沿用 EI，第一路避開波動大的強股，第二路避開波動大的弱股，第三路避開低波動股。零股每批最低手續費 20 元。不到 45% 股票站上 20 日平均價算市場弱。':z.slot==='EF'?'偏冷時少買四分之一，剩不到一萬不補零股。零股每批最低手續費 20 元。不到 45% 股票站上 20 日平均價算市場弱。':z.slot==='EG'?'該路資產比高點少超過 8%，新買預算少兩成。零股每批最低手續費 20 元。不到 45% 股票站上 20 日平均價算市場弱。':z.slot==='EH'?'沿用 EG。偏冷時，近 20 天沒贏過大盤的股票再少買四分之一。零股每批最低手續費 20 元。不到 45% 股票站上 20 日平均價算市場弱。':z.slot==='ED'?'三路分 25、50、25 萬，每檔上限為各路的三成。零股每批最低手續費 20 元。不到 45% 股票站上 20 日平均價算市場弱。':z.slot==='EE'?'採 ED 的三路配額，市場弱時每檔再少四分之一。零股每批最低手續費 20 元。不到 45% 股票站上 20 日平均價算市場弱。':z.slot==='DZ'?'三路平分，每檔最多 14 萬。市場弱是指不到 45% 的股票站上近 20 天均價。領先股是近 20 天贏過大盤的股票。':z.slot==='EA'?'三路平分，每檔最多約 13.33 萬，市場弱時再減四分之一。市場弱是指不到 45% 的股票站上近 20 天均價。領先股是近 20 天贏過大盤的股票。':z.slot==='EB'?'三路各有 25、50、25 萬，每檔上限為各路的三成。市場弱是指不到 45% 的股票站上近 20 天均價。領先股是近 20 天贏過大盤的股票。':z.slot==='EC'?'三路各有 30、40、30 萬，每檔上限為各路的四成。市場弱是指不到 45% 的股票站上近 20 天均價。領先股是近 20 天贏過大盤的股票。':z.slot==='DV'?'平均分三路，單檔最多依序約 13.33、8.33、8.33 萬。市場弱是指不到 45% 的股票站上近 20 天均價。領先股是近 20 天贏過大盤的股票。':z.slot==='DW'?'平均分三路，單檔最多依序約 8.33、13.33、8.33 萬。市場弱是指不到 45% 的股票站上近 20 天均價。領先股是近 20 天贏過大盤的股票。':z.slot==='DX'?'與 DW 同樣選股，每一路單檔最多約 13.33 萬。市場弱是指不到 45% 的股票站上近 20 天均價。領先股是近 20 天贏過大盤的股票。':z.slot==='DY'?'第二路有 50 萬，其他各 25 萬，每檔最多分別是該路本金三成。市場弱是指不到 45% 的股票站上近 20 天均價。領先股是近 20 天贏過大盤的股票。':z.slot==='DS'?'第一路照原名單挑，第二、三路在市場弱時只新買領先股。市場弱是指不到 45% 的股票站上近 20 天均價。領先股是近 20 天贏過大盤的股票。':z.slot==='DT'?'市場弱時三路都只買近 20 天贏過大盤的股票。市場弱是指不到 45% 的股票站上近 20 天均價。領先股是近 20 天贏過大盤的股票。':z.slot==='DU'?'第一路看市場，第二路曾漲 15% 後退至 3% 安排全賣，第三路優先找其他兩路也看好的股票。市場弱是指不到 45% 的股票站上近 20 天均價。領先股是近 20 天贏過大盤的股票。':z.slot==='DP'?'同一分鐘從 DG、DE、DF 輪流挑，重複就跳過。DE 看近月漲跌挑熱門或量增，DF 先挑熱門再找抗跌，DG 先挑熱門再找量增。':z.slot==='DQ'?'大盤近月沒有漲看 DE，否則近週有漲看 DG、沒漲看 DF。DE 看近月漲跌挑熱門或量增，DF 先挑熱門再找抗跌，DG 先挑熱門再找量增。':z.slot==='DR'?'先依半年線選 DF 或 DE，優先選同一分鐘排進 DL 至 DO 中至少三組前三名的股票。DE 看近月漲跌挑熱門或量增，DF 先挑熱門再找抗跌，DG 先挑熱門再找量增。':z.slot==='DL'?'同一分鐘從 DG、DE、DF 輪流各挑一檔，重複就跳過。DE 看近月漲跌挑熱門或量增，DF 先挑熱門再找抗跌，DG 先挑熱門再找量增。':z.slot==='DM'?'大盤近 5 天有漲看 DG，否則用 DE。DE 看近月漲跌挑熱門或量增，DF 先挑熱門再找抗跌，DG 先挑熱門再找量增。':z.slot==='DN'?'大盤近 20 天沒漲就用 DE。有漲再看近 5 天，有漲用 DG，沒漲用 DF。DE 看近月漲跌挑熱門或量增，DF 先挑熱門再找抗跌，DG 先挑熱門再找量增。':z.slot==='DO'?'大盤半年均線比 20 天前高用 DF，否則用 DE。DE 看近月漲跌挑熱門或量增，DF 先挑熱門再找抗跌，DG 先挑熱門再找量增。':z.slot==='DH'?'同一分鐘，把量增、看近月和抗跌三份名單輪流各挑一檔，重複就略過。DE 看近月漲跌挑熱門或量增，DF 先挑熱門再找抗跌，DG 先挑熱門再找量增。':z.slot==='DI'?'大盤近 5 天有漲看 DG，否則看 DE。DE 看近月漲跌挑熱門或量增，DF 先挑熱門再找抗跌，DG 先挑熱門再找量增。':z.slot==='DJ'?'大盤近 20 天沒漲看 DE。有漲再看近 5 天，近 5 天漲就用 DG，否則用 DF。DE 看近月漲跌挑熱門或量增，DF 先挑熱門再找抗跌，DG 先挑熱門再找量增。':z.slot==='DK'?'大盤半年均線比 20 天前高就用 DF，否則看 DE。DE 看近月漲跌挑熱門或量增，DF 先挑熱門再找抗跌，DG 先挑熱門再找量增。':z.slot==='DE'?'大盤近 20 天有漲就選三種突破走勢，成交金額大的優先。沒漲時改看七種走勢，挑量接近平常 1.5 倍的股票。':z.slot==='DF'?'同一分鐘先看三種突破走勢中成交最熱的一檔，再看大盤下跌時相對抗跌的股票。':z.slot==='DG'?'同一分鐘先看三種突破走勢中成交最熱的一檔，再看成交量接近平常 1.5 倍的股票。':z.slot==='DC'?'七種走勢中，優先挑近 40 天大盤下跌時平均表現好的股票。':['DB','DD'].includes(z.slot)?'七種走勢中，優先挑成交量最接近平常 1.5 倍的股票。例如平常 500 張，今天 750 張。':'突破回踩、放量起漲、跌回再上，三種走勢都看。最近 20 日平均成交金額高的優先。')+'</p><p>'+(z.notice?esc(z.notice):z.slot==='CK'&&z.slope49===false?'半年線沒有走高，先不買。':z.strong?'大盤高於 60 日均價，可等待新買點。':'大盤未高於 60 日均價，先不買。')+'</p>'
 if(z.parts60?.length)$('cb45').innerHTML+='<div id="lab60parts">'+z.parts60.map((t,i)=>'<p><b>第 '+(i+1)+' 路 · '+esc(t.name)+'</b><br>'+(t.cap?'本金 '+money(t.seed)+' 元 · 每檔上限 '+money(t.cap)+' 元<br>':'')+'資產 '+money(t.nav)+' 元 · 持有 '+t.held+' 檔</p>').join('')+'</div>'
 message('rule781',({CB:'隔天約 09:15 一次買。',CC:'隔天約 09:15、10:00、12:00 分批買。例如 5 張拆成 2、2、1 張，只有一張就只買第一批。第一批無法成交就略過整筆。',CE:'每天最多新買 3 檔，同時最多持有 4 檔。09:15、10:00、12:00 分批買，能買一張就只買第一批。',CF:'每天只新買 1 檔，最多持有 5 檔。同股兩次買進至少隔 60 個交易日。09:15、10:00、12:00 分批買，能買一張就只買第一批。',CG:'每天最多新買 3 檔，同時最多 4 檔。',CH:'每天最多新買 1 檔，最多持有 4 檔。第 5 天起，若曾收盤漲 12% 又從最高收盤回落 7%，提前安排賣出。',CI:'每天最多新買 1 檔，最多持有 5 檔。第 5 天起，若收盤虧 7%，或曾收盤漲 12% 又從最高收盤回落 7%，提前安排賣出。',CJ:'每天最多新買 3 檔，最多持有 4 檔。第 5 天起，若曾收盤漲 12% 又從最高收盤回落 7%，提前安排賣出。',CK:'每天最多新買 3 檔，最多持有 5 檔。大盤半年線比 20 天前高才買，每檔最多兩成資產且不超過 20 萬元。',CL:'每天最多新買 3 檔，最多持有 5 檔。第 5 天起，若曾收盤漲 12% 又從最高收盤回落 7%，提前安排賣出。',CM:'每天最多新買 3 檔，最多持有 5 檔。第 5 天起，曾收盤漲 12%，再從最高收盤回跌 7% 至 14% 就安排賣出。平常波動越大，容許回跌越多。',CN:'每天最多新買 3 檔，最多持有 5 檔。第 5 天起，曾收盤漲 12% 後，連兩天都比最高收盤低至少 7% 才安排早賣。',CO:'最多 4 檔，每天最多新買 3 檔。第 5 天起，曾漲 12% 後連兩天收盤都比最高收盤低至少 7% 才安排早賣。',CP:'最多 4 檔，每天最多新買 3 檔。第 5 天起，曾漲 12% 後依波動從最高收盤回跌 7% 至 14% 先賣半數整張。剩下到期賣，只有一張就等到期。',CQ:'最多 5 檔，每天最多新買 3 檔。大盤半年均線沒比 20 天前高時，每檔降到 10 萬。第 5 天起，曾漲 12% 後從最高收盤回跌 7% 至 14% 先賣半數整張，其餘到期賣。',CR:'最多 5 檔，每天最多新買 3 檔，半年均線沒比 20 天前高時每天只買一檔。第 5 天起，曾漲 12% 後從最高收盤回跌 7% 至 14% 全賣。',CS:'最多 6 檔，每天最多新買 3 檔。第 5 天起，曾漲 12% 後連兩天收盤都比最高收盤低至少 7% 才安排早賣。',CT:'最多 6 檔，每天最多新買 3 檔。半年均線沒比 20 天前高時每檔降到 10 萬。第 5 天起，曾漲 12% 後從最高收盤回跌 7% 至 14% 先賣半數整張，剩下等到期。',CU:'最多 7 檔，第六、七檔近 20 天須贏大盤。每天最多新買 3 檔。半年均線沒比 20 天前高時每檔降到 10 萬。第 5 天起，曾漲 12% 後從最高收盤回跌 7% 至 14% 先賣半數整張，剩下等到期。',CV:'最多 6 檔，半年均線沒升時只開 4 個位置，舊持股等原賣點。每天最多新買 3 檔。半年均線沒比 20 天前高時每檔上限從 20 萬降到 10 萬。第 5 天起，曾漲 12% 後從最高收盤回跌 7% 至 14% 先賣半數整張，剩下等到期。',CW:'最多 6 檔，第五、六檔須在近 20 天贏大盤。每天最多新買 3 檔。半年均線沒比 20 天前高時每檔上限從 20 萬降到 10 萬。第 5 天起，曾漲 12% 後從最高收盤回跌 7% 至 14% 先賣半數整張，剩下等到期。',CX:'最多 7 檔，第六、七檔須在近 20 天贏大盤。沒贏大盤的股票預算打七折，20 萬變 14 萬，10 萬變 7 萬。每天最多新買 3 檔。半年均線沒比 20 天前高時每檔上限從 20 萬降到 10 萬。第 5 天起，曾漲 12% 後從最高收盤回跌 7% 至 14% 先賣半數整張，剩下等到期。',CY:'最多 6 檔。半年均線沒升時少開兩格，每檔最多 10 萬，其他時候上限 20 萬。近 20 天沒贏大盤的股票打七折。每天最多新買 3 檔。第 5 天起，曾漲 12% 後回落 7% 至 14% 先賣半數整張，其餘到期賣。',CZ:'最多 6 檔，第五、六檔近 20 天須贏大盤。半年均線沒升時少開兩格，每檔最多 10 萬，其他時候上限 20 萬。近 20 天沒贏大盤的股票打七折。每天最多新買 3 檔。第 5 天起，曾漲 12% 後回落 7% 至 14% 先賣半數整張，其餘到期賣。',DA:'最多 7 檔，第六、七檔近 20 天須贏大盤。半年均線沒升時少開兩格，每檔最多 10 萬，其他時候上限 20 萬。近 20 天沒贏大盤的股票打七折。每天最多新買 3 檔。第 5 天起，曾漲 12% 後回落 7% 至 14% 先賣半數整張，其餘到期賣。',DB:'最多 6 檔。半年均線沒升時少開兩格，每檔最多 10 萬，其他時候上限 20 萬。近 20 天沒贏大盤的股票打七折。每天最多新買 3 檔。第 5 天起，曾漲 12% 後回落 7% 至 14% 先賣半數整張，其餘到期賣。',DC:'最多 7 檔，第六、七檔近 20 天須贏大盤。半年均線沒升時少開兩格，每檔最多 10 萬，其他時候上限 20 萬。近 20 天沒贏大盤的股票打七折。每天最多新買 3 檔。第 5 天起，曾漲 12% 後回落 7% 至 14% 先賣半數整張，其餘到期賣。',DD:'最多 7 檔，第六、七檔近 20 天須贏大盤。半年均線沒升時少開兩格，每檔最多 10 萬，其他時候上限 20 萬。近 20 天沒贏大盤的股票打七折。每天最多新買 3 檔。第 5 天起，曾漲 12% 後回落 7% 至 14% 先賣半數整張，其餘到期賣。',DE:'最多 7 檔，第六、七檔近 20 天須贏大盤。半年均線沒升時少開兩格，每檔最多 10 萬，其他時候上限 20 萬。近 20 天沒贏大盤的股票打七折。每天最多新買 3 檔。第 5 天起，曾漲 12% 後回落 7% 至 14% 先賣半數整張，其餘到期賣。',DF:'最多 6 檔，第五、六檔近 20 天須贏大盤。半年均線沒升時少開兩格，每檔最多 10 萬，其他時候上限 20 萬。近 20 天沒贏大盤的股票打七折。每天最多新買 3 檔。第 5 天起，曾漲 12% 後回落 7% 至 14% 先賣半數整張，其餘到期賣。',DG:'最多 6 檔，第五、六檔近 20 天須贏大盤。半年均線沒升時少開兩格，每檔最多 10 萬，其他時候上限 20 萬。近 20 天沒贏大盤的股票打七折。每天最多新買 3 檔。第 5 天起，曾漲 12% 後回落 7% 至 14% 先賣半數整張，其餘到期賣。',DH:'最多 6 檔，第五、六檔近 20 天須贏大盤。半年均線沒升時少開兩格，每檔最多 10 萬，其他時候上限 20 萬。近 20 天沒贏大盤的股票打七折。第 5 天起，曾漲 12% 後回落 7% 至 14% 先賣半數整張，其餘到期賣。每天最多新買 3 檔。',DI:'最多 6 檔，第五、六檔近 20 天須贏大盤。半年均線沒升時少開兩格，每檔最多 10 萬，其他時候上限 20 萬。近 20 天沒贏大盤的股票打七折。第 5 天起，曾漲 12% 後回落 7% 至 14% 先賣半數整張，其餘到期賣。每天最多新買 3 檔。',DJ:'最多 6 檔，第五、六檔近 20 天須贏大盤。半年均線沒升時少開兩格，每檔最多 10 萬，其他時候上限 20 萬。近 20 天沒贏大盤的股票打七折。第 5 天起，曾漲 12% 後回落 7% 至 14% 先賣半數整張，其餘到期賣。大盤近 5 天沒漲時每天只新買 1 檔，否則最多 3 檔。',DK:'最多 6 檔，第五、六檔近 20 天須贏大盤。半年均線沒升時少開兩格，每檔最多 10 萬，其他時候上限 20 萬。近 20 天沒贏大盤的股票打七折。第 5 天起，曾漲 12% 後回落 7% 至 14% 先賣半數整張，其餘到期賣。每天最多新買 3 檔。',DL:'大盤收盤跌至少 2%，隔天不新買。最多 6 檔，第五、六檔近 20 天須贏大盤。半年均線沒升時少開兩格，每檔最多 10 萬，其他時候上限 20 萬。近 20 天沒贏大盤的股票打七折。第 5 天起，曾漲 12% 後回落 7% 至 14% 先賣半數整張，其餘到期賣。每天最多新買 3 檔。',DM:'大盤收盤跌至少 2%，隔天不新買。最多 6 檔，第五、六檔近 20 天須贏大盤。半年均線沒升時少開兩格，每檔最多 10 萬，其他時候上限 20 萬。近 20 天沒贏大盤的股票打七折。第 5 天起，曾漲 12% 後回落 7% 至 14% 先賣半數整張，其餘到期賣。每天最多新買 3 檔。',DN:'大盤收盤跌至少 2%，隔天不新買。最多 6 檔，第五、六檔近 20 天須贏大盤。半年均線沒升時少開兩格，每檔最多 10 萬，其他時候上限 20 萬。近 20 天沒贏大盤的股票打七折。第 5 天起，曾漲 12% 後回落 7% 至 14% 先賣半數整張，其餘到期賣。大盤近 5 天沒漲時每天只新買 1 檔，否則最多 3 檔。',DO:'大盤收盤跌至少 2%，隔天不新買。最多 6 檔，第五、六檔近 20 天須贏大盤。半年均線沒升時少開兩格，每檔最多 10 萬，其他時候上限 20 萬。近 20 天沒贏大盤的股票打七折。第 5 天起，曾漲 12% 後回落 7% 至 14% 先賣半數整張，其餘到期賣。每天最多新買 3 檔。',DP:'大盤收盤跌至少 2%，隔天不新買。最多 6 檔，第五、六檔近 20 天須贏大盤。半年均線沒升時少開兩格，每檔最多 10 萬，其他時候上限 20 萬。近 20 天沒贏大盤的股票打七折。第 5 天起，曾漲 12% 後回落 7% 至 14% 先賣半數整張，其餘最長持有 20 個交易日，遇無法成交順延。若含費買入 100 元，收盤曾達 112 元後退到 103 元或以下，下次開盤全賣。每天最多新買 3 檔。',DQ:'大盤收盤跌至少 2%，隔天不新買。最多 6 檔，第五、六檔近 20 天須贏大盤。半年均線沒升時少開兩格，每檔最多 10 萬，其他時候上限 20 萬。近 20 天沒贏大盤的股票打七折。第 5 天起，曾漲 12% 後回落 7% 至 14% 先賣半數整張，其餘最長持有 20 個交易日，遇無法成交順延。若含費買入 100 元，收盤曾達 112 元後退到 103 元或以下，下次開盤全賣。大盤近 5 天沒漲時每天只新買 1 檔，否則最多 3 檔。',DR:'大盤收盤跌至少 2%，隔天不新買。最多 6 檔，第五、六檔近 20 天須贏大盤。半年均線沒升時少開兩格，每檔最多 10 萬，其他時候上限 20 萬。近 20 天沒贏大盤的股票打七折。第 5 天起，曾漲 12% 後回落 7% 至 14% 先賣半數整張，其餘最長持有 20 個交易日，遇無法成交順延。每天最多新買 3 檔。',DS:'100 萬分成三份，每路約 33.33 萬，最多六個持股位置，每檔上限約 6.67 萬。三路可買同一檔，現金不互借。大盤跌至少 2%，隔天不新買。',DT:'100 萬分成三份，每路約 33.33 萬，最多六個持股位置，每檔上限約 6.67 萬。三路可買同一檔，現金不互借。大盤跌至少 2%，隔天不新買。',DU:'100 萬分成三份，每路約 33.33 萬，最多六個持股位置，每檔上限約 6.67 萬。三路可買同一檔，現金不互借。大盤跌至少 2%，隔天不新買。',DV:'每組共 100 萬，三路獨立。半年線沒升時每檔預算減半。大盤跌至少 2%，隔天不新買。',DW:'每組共 100 萬，三路獨立。半年線沒升時每檔預算減半。大盤跌至少 2%，隔天不新買。',DX:'每組共 100 萬，三路獨立。半年線沒升時每檔預算減半。大盤跌至少 2%，隔天不新買。',DY:'每組共 100 萬，三路獨立。半年線沒升時每檔預算減半。大盤跌至少 2%，隔天不新買。',DZ:'每組共 100 萬，三路獨立。只買整張。半年線沒升時每檔預算減半。大盤跌至少 2%，隔天不新買。',EA:'每組共 100 萬，三路獨立。只買整張。半年線沒升時每檔預算減半。大盤跌至少 2%，隔天不新買。',EB:'每組共 100 萬，三路獨立。只買整張。半年線沒升時每檔預算減半。大盤跌至少 2%，隔天不新買。',EC:'每組共 100 萬，三路獨立。只買整張。半年線沒升時每檔預算減半。大盤跌至少 2%，隔天不新買。',ED:'每組共 100 萬，整張和零股分別計費。零股按百股分三批，以一般行情估算，每次多計 0.1% 價差。含零股的賣單從 09:15 起估算。',EE:'每組共 100 萬，整張和零股分別計費。零股按百股分三批，以一般行情估算，每次多計 0.1% 價差。含零股的賣單從 09:15 起估算。',EF:'每組共 100 萬，整張和零股分別計費。零股按百股分三批，以一般行情估算，每次多計 0.1% 價差。含零股的賣單從 09:15 起估算。',EG:'每組共 100 萬，整張和零股分別計費。零股按百股分三批，以一般行情估算，每次多計 0.1% 價差。含零股的賣單從 09:15 起估算。',EH:'每組共 100 萬，整張和零股分別計費。零股按百股分三批，以一般行情估算，每次多計 0.1% 價差。含零股的賣單從 09:15 起估算。',EI:'每組共 100 萬，整張和零股分別計費。零股以百股為單位，最多三批，以一般行情估算，每次多計 0.1% 價差。含零股的賣單從 09:15 起估算。',EJ:'每組共 100 萬，整張和零股分別計費。零股以百股為單位，最多三批，以一般行情估算，每次多計 0.1% 價差。含零股的賣單從 09:15 起估算。',EK:'每組共 100 萬，整張和零股分別計費。零股以百股為單位，最多三批，以一般行情估算，每次多計 0.1% 價差。含零股的賣單從 09:15 起估算。',EL:'每組共 100 萬，整張和零股分別計費。零股以百股為單位，最多三批，以一般行情估算，每次多計 0.1% 價差。含零股的賣單從 09:15 起估算。',CD:'隔天約 09:15 一次買。每天最多新增 3 檔，其餘名額留給以後的新訊號。'})[z.slot]+(['CG','CH','CI','CJ','CK','CL','CM','CN','CO','CP','CQ','CR','CS','CT','CU','CV','CW','CX','CY','CZ','DA','DB','DC','DD','DE','DF','DG','DH','DI','DJ','DK','DL','DM','DN','DO','DP','DQ','DR','DS','DT','DU','DV','DW','DX','DY','DZ','EA','EB','EC','ED','EE','EF','EG','EH','EI','EJ','EK','EL'].includes(z.slot)?'同股兩次買進至少隔 60 個交易日。09:15、10:00、12:00 分批買。'+(['CN','CO','CS'].includes(z.slot)?'第 20 天仍賺至少 12% 且收盤不低於十日均價，可延到 30 天，否則滿 20 天賣。':'最晚滿 20 天安排賣出。')+'所有賣出都等下一個能成交的開盤。':'持有滿 20 個交易日，下個能成交的開盤賣。'))
 $('terms781').innerHTML='<li>100 萬元獨立本金，每檔含費最多 20 萬元，買整張，最多 '+(z.slots||5)+' 檔。</li><li>盤後核對每個時段起 10 分鐘內的第一筆分鐘開價。沒有核對到就略過，當天賣出的錢隔天才能再用。</li><li>這組不設盤中停損。接近漲跌停不假設成交，缺價滿 20 天暫按零估值。</li>'
 $('news781').innerHTML='<div class="queue781">依序核價 · 候選不是成交<br>'+b.orders.slice(0,8).map(x=>esc(x.id)).join('、')+(b.orders.length>8?' 等 '+b.orders.length+' 檔':b.orders.length?'':'暫無')+'</div>'
 $('hits781').innerHTML=z.list.map(x=>'<div class="bxLine"><b>'+name(x.id)+'</b><p>'+['突破回踩','放量起漲','跌回再上','窄箱突破','沿線慢漲','深跌翻揚','第二波創高'].filter((s,i)=>x.mask&(1<<i)).join('、')+' · 日均成交 '+money(Math.round(x.turn))+' 萬元</p></div>').join('')
 $('hold781').innerHTML=b.held.map(x=>'<div class="bxLine"><b>'+name(x.id)+'　'+moneyChange(x.net)+'</b><p>'+iso(x.buy)+' · '+(x.qty%1?money(Math.round(x.qty*1000))+' 股':x.qty+' 張')+' · '+(x.fire?(esc(x.reason48||'已到期')+(x.part51?' · 先賣 '+(x.part51%1?money(Math.round(x.part51*1000))+' 股':x.part51+' 張'):'')+((x.part51||x.qty)%1?' · 等待 09:15 後有效價格':' · 等待可成交開盤')):'持有 '+x.age+' / '+(x.extend50?'30 天 · 已延長':'20 天')+(x.real51?' · 已分批賣過':x.cut51?' · 餘股等到期':x.width50?' · 回跌 '+(x.width50*100).toFixed(2)+'% 賣':['CN','CO','CS'].includes(z.slot)&&x.confirm50===1?' · 第一天達到回跌門檻':''))+'</p></div>').join('')
 }
 message('toggle781',z.active?'暫停新買進':'恢復選股買進')
 $('cloudBody').hidden=false
}
async function sync781(action='state',p,risk,capital){
 if(cloudBusy)return
 const unlocked=ready&&config?.unlocked
 if(!unlocked){
 root784=cloudState=null;active784='A';$('cloudBody').hidden=true
 message('preview781','用原本的專屬連結開通完整歷史')
 message('notice781','請先在此瀏覽器開通完整歷史。已啟用的雲端策略仍會執行。');return
 }
 cloudBusy=true
 for(const k of ['sync781','toggle781','enable781','apply781'])if($(k))$(k).disabled=true
 if(!cloudState||action!=='state')message('notice781','正在核對雲端帳戶…')
 try{
 const body={p,risk,slot:active784,capital,revision:action==='create'?root784.revision:cloudState?.revision,day:cloudState?.day}
 const z=await api('eod',{action,body})
 if(!z.ready||!config.unlocked)throw Error('雲端帳戶尚未就緒。')
 if(action==='create'){active784='D';$('new784').hidden=true}
 league784(z)
 if(action==='risk')message('notice781','已儲存。將從下一筆模擬買進開始套用。');else if(action!=='state'){page('cloud781');message('notice781',cloudState.active?'已套用。從下一次更新的收盤開始，舊訊號不補買。':'已停止新增買進。原有持股會繼續檢查賣出。')}
 }catch(e){
 message('notice781',e.message+' 請重新整理確認狀態。');message('preview781','連線待確認 · 點此重試')
 if(action!=='state')alert(e.message)
 }finally{
 cloudBusy=false
 for(const k of ['sync781','toggle781','enable781','apply781'])if($(k))$(k).disabled=false
 }
}
async function apply781(q){
 if(['E','F','G','H','I','J','K','L','M','N','O','P','Q','R','S','T','U','V','W','X','Y','Z','AA','AB','AC','AD','AE','AF','AG','AH','AI','AJ','AK','AL','AM','AN','AO','AP','AQ','AR','AS','AT','AU','AV','AW','AX','AY','AZ','BA','BB','BC','BD','BE','BF','BG','BH','BI','BJ','BK','BL','BM','BN','BO','BP','BQ','BR','BS','BT','BU','BV','BW','BX','BY','BZ','CA','CB','CC','CD','CE','CF','CG','CH','CI','CJ','CK','CL','CM','CN','CO','CP','CQ','CR','CS','CT','CU','CV','CW','CX','CY','CZ','DA','DB','DC','DD','DE','DF','DG','DH','DI','DJ','DK','DL','DM','DN','DO','DP','DQ','DR','DS','DT','DU','DV','DW','DX','DY','DZ','EA','EB','EC','ED','EE','EF','EG','EH','EI','EJ','EK','EL'].includes(active784))return alert('這一組保留原研究規則。請先到策略比較選 A 至 D 組，再套用設定。')
 if(!config?.unlocked)return alert('請先開通完整歷史。')
 if(!cloudState)await sync781()
 if(!cloudState||cloudBusy)return alert('請先重新整理雲端帳戶。')
 const {k,up,down,lots,vr,amount,code,req,values}=q,p={k,up,down,lots,vr,amount,code,req,values}
 p.rank=cloudState.p.rank||0
 if(confirm('更換雲端 '+active784+' 組策略？\n'+bxWhen(q)+'\n'+signature780(q)+'\n'+(labels780(q).join('、')||'只看箱型和熱度')+'\n只套用必選條件。從下次收盤更新起執行，取消未成交買進，保留原持股及其賣出規則。獨立本金 '+money(cloudState.capital||1e6)+' 元，最多 5 檔，一檔一張。'))await sync781('enable',p)
}
$('sync781').onclick=()=>sync781()
$('toggle781').onclick=()=>{
 if(!cloudState?.active&&['E','F','G','H','I','J','K','L','M','N','O','P','Q','R','S','T','U','V','W','X','Y','Z','AA','AB','AC','AD','AE','AF','AG','AH','AI','AJ','AK','AL','AM','AN','AO','AP','AQ','AR','AS','AT','AU','AV','AW','AX','AY','AZ','BA','BB','BC','BD','BE','BF','BG','BH','BI','BJ','BK','BL','BM','BN','BO','BP','BQ','BR','BS','BT','BU','BV','BW','BX','BY','BZ','CA','CB','CC','CD','CE','CF','CG','CH','CI','CJ','CK','CL','CM','CN','CO','CP','CQ','CR','CS','CT','CU','CV','CW','CX','CY','CZ','DA','DB','DC','DD','DE','DF','DG','DH','DI','DJ','DK','DL','DM','DN','DO','DP','DQ','DR','DS','DT','DU','DV','DW','DX','DY','DZ','EA','EB','EC','ED','EE','EF','EG','EH','EI','EJ','EK','EL'].includes(active784)){if(confirm('恢復 '+active784+' 組原研究規則？從下一個收盤重新選股。'))sync781('enable');return}
 if(!cloudState?.active)return apply781(cloudState.p)
 if(confirm('只暫停 '+active784+' 組新買進並取消未成交買進？已持有的股票仍照原條件模擬賣出並通知。'))sync781('stop')
}
$('enable781').onclick=()=>apply781(record780)
$('edit781').onclick=()=>{
 if(!cloudState||busy)return
 fill780({...examples780(),...cloudState.p,min:100,fixed:true,from:dateBefore(730),to:config.latest})
 page('boxRoom');message('bxMsg','已帶入雲端條件。調整「必選」並分析後，按「套用到雲端」。')
}
$('push781').onclick=()=>{page('live');$('pushHelp').parentElement.scrollIntoView({block:'center'})}
$('hits781').onclick=e=>{if(e.target.dataset.eod&&!busy)jumpChart(e.target.dataset.eod,cloudState.day)}


const homeReady72=(()=>{
 const host=$('start72'),key='twbox-practice72-v1',names=['放量突破','回檔轉強','跑贏大盤','穩步上漲',"縮量再攻","窄幅起漲","逆勢走強","跌深回升","高點回踩","量能接棒"]
 const intro=['突破前 20 天最高價，成交量也比平常多至少兩成。','昨天還在 5 天平均價附近或下方，今天收復短期均價，20 天均價也向上。','近 20 天漲幅贏大盤至少 5 個百分點，成交量不低於平常。','近 20 天平均每天漲跌幅度不超過 1.5%，股價站上走高的 20 天均價，且離它不超過 5%。',"前五天量比平常少兩成以上，今天量回到平均以上，收盤高過前五天收盤及 20 日均價。","前 20 天最高價離最低收盤不超過一成。今天突破前高，成交量至少平常的 1.5 倍。","大盤近 20 天下跌，股票反而上漲，站上 5 天和 20 天均價，量不低於平常。","昨天已從前 20 天最高價回落至少一成，今天收復 5 日均價，量比平常多兩成以上。","最近 5 天曾收在更早 15 天的高點之上。昨天量較小且收在舊高附近 2% 內，今天收回舊高上方並高於 20 日均價。","連兩天收漲、量連兩天增加，今天量至少多 25%。股價高於 5 日均價，5 日均價高於 20 日均價，股價離 20 日均價不超過一成。"]
 const why=['願意出更高價的人變多，可能讓原本賣壓集中的位置變成支撐。','長一點的趨勢仍向上，短暫回落後又有人接手。','同樣的市場裡，它比大盤更有力，可能有資金持續關注。','價格小步往上，減少買在短期急漲後的機會。',"交易變少之後又熱起來，可能是買方回來了。","一段時間價格變化不大，突然有人願意出更高價。","大盤在跌，這檔卻撐得住，可能有自己的上漲原因。","跌了一段後開始有人買回，試著找反彈。","買方在先前高點附近接手，可能有第二波。","連續幾天價量一起往上，表示追價意願延續。"]
 const example=['例如前高 100 元、平常成交 1,000 張，今天收 101 元、成交 1,300 張，就過這兩關。','例如昨天收 49 元，低於 5 天均價 50 元，今天回到 51 元，重新站上均價。','例如大盤漲 3%，股票漲 9%，就多了 6 個百分點。','例如 20 天均價 50 元，股價慢慢走到 51 元，離均價只有 2%。',"例如平常一天 1,000 張，前五天平均 700 張，今天 1,100 張且收過近五日高點。","例如近月在 50 到 54 元，今天成交量翻倍並收在 55 元。","例如同期大盤跌 4%，個股漲 3%。","例如從 100 元跌到 88 元，今天放量回到 92 元，站回 90 元均價。","例如原本最高 50 元，先站上 52、回到 49.5，再收上 51 元。","例如三天收盤 30、31、32 元，成交量 800、1,100、1,500 張。"]
 const caution=['爆量也可能是持有人趁高賣出。如果很快跌回原本高點下方，要小心假突破。','反彈可能只維持一天。如果又跌回均價下方，先別把反彈當成趨勢。','大盤跌 10%、股票跌 3% 也算領先。比大盤強仍可能虧錢。','過去波動小不代表接下來安全，突發消息仍可能讓股價跳空。',"成交量恢復也可能是短線換手。","突破後跌回原本區間，可能是假突破。","大盤繼續跌，個股也可能補跌。","反彈一天不代表下跌結束。","跌破舊高又站不回去時要留意。","連續追價後容易突然回落。"]
 let data=null,cfg=null,filter=-1,limit=5,screen='list',detail=null,tab=0,pos=0,working=false,msg='',saved=[],book=[],seq72=0,confirm=-1,query='',recovery=false
 const f=v=>v==null?'—':num(v),p=v=>v==null?'—':num(v,1)+'%',gain=v=>v==null?'—':(v>0?'+':'')+p(v),cash=v=>(v>0?'+':'')+money(v)+' 元',when=v=>iso(v).replaceAll('-','/'),up=v=>v>0?'red72':v<0?'green72':''
 const button=(k,label,v='',cl='')=>'<button type="button" data-b72="'+k+'" data-i72="'+v+'" class="'+cl+'">'+label+'</button>'
 const note=s=>'<div class="note72">'+s+'</div>',tag=(t,b)=>'<span>'+t+'<strong>'+b+'</strong></span>',line=(l,r)=>'<div class="line72"><span>'+l+'</span><b>'+r+'</b></div>'
 const group=(k,labels,v)=>'<div class="seg72">'+labels.map((s,i)=>button(k,s,i,v===i?'on72':'')).join('')+'</div>'
 const select=(k,label,a,v)=>'<label>'+label+'<select data-s72="'+k+'">'+a.map(([z,s])=>'<option value="'+z+'" '+(z===v?'selected':'')+'>'+s+'</option>').join('')+'</select></label>'
 const nice=(k,t,v)=>select(k,t,v.map(i=>[i,i+(k==='lots'?' 張':k==='days'?' 天':'%')]),k==='lots'?detail.lots:detail.r[{sl:0,tp:1,days:2}[k]])
 let remote73=null,banner73='',via73=location.search.includes('guide=1'),back73=false,open73=''
 const send73=async(action='state',body={})=>{
  if(!cfg?.unlocked)throw Error('雲端功能要先用原本的專屬連結開通完整歷史。')
  const x=await call({action,body},'guide73')
  if(!Array.isArray(x?.picks)||!x.items||!x.pending||!x.sales)throw Error('雲端尚未連上，請重試。')
  remote73=x;banner73=''
 }
 const bell73='<svg width="24" height="24" aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.8" fill="none"><path d="M5 11c0-10 14-10 14 0 0 3 2 5 2 6H3c0-1 2-3 2-6ZM10 20q2 3 4 0M12 2v1"/></svg>'
 function strip73(){
 const z=remote73
 return button('cloud73',bell73+'<span><b>雲端練習</b><small>'+(z?('待買 '+z.pending.length+'　持有 '+z.items.length+'　已賣 '+z.sales.length):'設定手機通知與自動賣出')+'</small></span><strong>'+(z?(z.paired?(z.enabled?'通知已登記':'盤後已關閉'):'設定通知'):'開啟')+' ›</strong>','','strip73')
 }
 const at73=v=>new Date(v+28800000).toISOString().slice(5,16).replace('T',' ').replace('-','/')
 const name73=r=>esc(data.lists.flat().find(x=>x.id===r.id)?.name||'')+' '+r.id
 const limits73=r=>'<div class="levels72"><div>停損線<b>'+f(r.stop)+' 元</b></div><div>停利線<b>'+f(r.take)+' 元</b></div></div>'
 function cloudView73(){
 let z=remote73,h=button('back','‹ 回新手選股','','back72')+'<div class="heading72"><h2>雲端練習</h2>'+button('cloud73','重新整理','','ghost72')+'</div>'
 if(!cfg.unlocked)return h+note('請用原本的專屬連結開通完整歷史。若只想收通知，可以用已開通的 Safari 取得配對碼。')+button('settings73','前往通知設定','','primary72')
 if(!z)return h+note('目前無法讀取雲端狀態，請確認連線，再按重新整理。')
 const valid=z.picks.filter(r=>r.valid),currentDay=z.day===data.date
 h+='<div class="road73"><b>盤後選股</b><i>›</i><b>早盤試買</b><i>›</i><b>依設定試賣</b></div>'
 h+=note('每天盤後自動篩選。只有確認預約的股票才會試買，關機後雲端仍會盯盤。')
 h+='<h3>我的模擬單</h3>'
 if(!z.pending.length&&!z.items.length)h+=note('還沒有等待買進或監控中的股票。從下方名單點一檔，就能設定買賣條件。')
 for(let r of z.pending)h+='<article class="rec72"><b>'+name73(r)+'</b>'+line(r.style76?'零股 · 等 09:'+(r.options76?.cut||(r.style76==='6111'?30:15))+' 確認':r.style75?'不當沖 · '+(r.wait75?'等 09:15 確認':'等開盤'):'等下次開盤',r.style76?'依預算算股數':r.lots+' 張')+note('買價跌 '+r.r[0]+'% 停損、漲 '+r.r[1]+'% 停利。最多 '+r.r[2]+' 個交易日。')+button('cancel73','取消預約',r.ref,'ghost72')+'</article>'
 for(let r of z.items){
 const v=(r.price||r.basis)*r.shares,net=r.style76?v-H76.fees(r.shares,r.price||r.basis,true)-r.cost:v*.9965-Math.max(20,v*.001425*.6125)-r.cost
 h+='<article class="rec72"><b>'+name73(r)+'</b>'+line((r.style76?r.shares+' 股':r.lots+' 張')+' · 買進 '+f(r.basis)+' 元',r.paused?'已暫停':r.style75&&r.mark===+new Date(z.now+28800000).toISOString().slice(0,10).replaceAll('-','')?(r.hit?'已碰線 · 隔日待賣':'首日只監控'):r.hit?'等可成交價':z.active?(r.lastQuote&&z.now-r.lastQuote<120000?'雲端監控中':'等待新行情'):'等下次開盤')+limits73(r)+line('最近 '+f(r.price)+' 元 · 試算',cash(net))+note('成交資料 '+at73(r.last)+'，已過 '+(r.held||0)+' / '+r.r[2]+' 個交易日。'+(r.paused?esc(r.paused):r.blocked?'接近跌停，還未模擬成交。':r.hit?(r.style75?'已記下出場條件，最快買進隔天才能試賣。':'碰線後等下一筆可成交價。'):r.style75?'隔日方案，買進當天不賣。':''))
 if(r.paused)h+=button('archive73','結束這筆追蹤，不算損益',r.ref,'ghost72')
 h+='</article>'
 }
 if(z.sales.length){
 h+='<h3>已模擬賣出</h3>'
 for(let a of z.sales.slice().reverse().slice(0,80))h+='<details><summary>'+name73(a)+' · '+({stop:'停損',take:'停利',expire:'到期'}[a.hit.why]||'出場')+'　'+cash(a.net)+'</summary>'+line(at73(a.since)+' 買 '+a.lots+' 張',f(a.basis)+' 元')+line(at73(a.hit.at)+' 觸發',a.hit.both?'同分鐘碰兩線，停損優先':a.hit.source==='minute'?'分 K 補查':'依出場條件')+line(at73(a.sold)+' 賣',f(a.fill)+' 元')+line('含費用估計損益',cash(a.net))+'</details>'
 }
 if(z.closed.length)h+='<details><summary>取消或未成交 · '+z.closed.length+'</summary>'+z.closed.map(x=>line(x.id+' · '+at73(x.at),esc(x.reason))).join('')+'</details>'
 h+='<h3>手機通知</h3>'
 if(!z.paired){
 h+='<section class="bell73"><b>還沒開啟手機通知</b>'+note('iPhone 用 Safari 點「分享」→「加入主畫面」，從主畫面圖示開啟，再按下面的按鈕。只需設定一次。')+button('allow73','允許通知並試送','','primary72')+button('settings73','配對碼與其他設定 ›','','quiet72')+'</section>'
 }else h+=line('手機通知','已登記一台裝置')+'<div class="choices72">'+button('test73','試送一次')+button('settings73','管理通知 ›')+'</div>'
 if(banner73)h+='<div class="warn72" role="status">'+esc(banner73)+'</div>'
 h+=line('盤後選股通知',z.enabled?'已開啟':'已關閉')+button('switch73',z.enabled?'關閉盤後提醒，保留買賣通知':'開啟盤後提醒','','quiet72')
 h+='<h3>盤後名單 · '+when(z.day)+'</h3>'+note(z.picks.length+' 檔符合走勢，'+valid.length+' 檔綜合過關。'+(valid.length?'點股票看原因及模擬買進。':'今天可以先觀察，無須勉強選股。'))
 if(!currentDay)h+=note('手機與雲端的行情日期不同，請先更新。')+button('refresh','更新行情','','primary72')
 else{
 for(let r of valid){let k=data.lists.findIndex((a,i)=>(r.valid&(1<<i))&&a.some(x=>x.id===r.id));if(k>=0)h+=button('pick',name73(r)+' · '+names[k]+' ›',k+'-'+r.id,'ghost72')}
 h+=launch77()+launch76()+launch75()+button('back','看全部走勢與觀察股 ›','','primary72')
 }
 return h+note('分 K 統計到 2026/12/18。一般練習獨立試算，隔日方案共用 100 萬元。合計最多 3 檔，保留 80 筆賣出。')+help74()
 }
 function entry73(x){
 if(!cfg.unlocked)return button('cloud73','如何開啟盤中自動賣出？','','ghost72')
 if(remote73&&[...remote73.pending,...remote73.items].some(r=>r.id===x.id))return button('cloud73','這檔已在雲端，查看進度 ›','','primary72')
 return (open73===x.id?'<div class="bell73"><b>確認預約 '+esc(x.name)+' '+x.lots+' 張？</b>'+note('此為一般練習，允許當天賣出。下次開盤模擬買進。以買價跌 '+x.r[0]+'% 停損、漲 '+x.r[1]+'% 停利。持滿 '+x.r[2]+' 個交易日後等下一筆可成交價。只將這筆練習交給雲端，不會真實下單。'+(remote73?.paired?'':'目前未確認手機通知，買進後請設定。'))+'<div class="choices72">'+button('dismiss73','再看看')+button('buy73','確認模擬買進','','primary72')+'</div></div>':button('order73','預約模擬買進 '+x.lots+' 張 · 雲端盯盤','','primary72'))+note('盤中碰線後等下一筆可成交價，跳空可能多賠。歷史案例用收盤判斷，勝率無法直接套用。')
 }
 async function guideAction73(k,v){
 if(k==='settings73'){page('live');$('enablePush').scrollIntoView({block:'center'});return}
 if(k==='order73'){open73=detail.id;return}
 if(k==='dismiss73'){open73='';return}
 if(k==='allow73'||k==='test73'){
 const b=$(k==='allow73'?'enablePush':'tryPush')
 if(busy||pulling)throw Error('請等更新完成再試。')
 await b.onclick()
 const a=$('pushFeedback').textContent
 await send73();banner73=a
 return
 }
 if(k==='cloud73'){screen='cloud73';remote73=null;open73='';if(cfg.unlocked)await send73();return}
 if(k==='sync73')return send73();if(k==='switch73')return send73('switch',{enabled:!remote73.enabled})
 if(k==='archive73'||k==='cancel73')return send73(k==='archive73'?'archive':'cancel',{ref:v})
 if(k==='buy73'&&open73===detail.id){
 const {id,k:method,lots,r}=detail;open73=''
 await send73('buy',{id,k:method,day:data.date,lots,r})
 msg='已預約 '+id+'，下個交易日開盤再確認是否成交。'
 screen='cloud73'
 }
 }
 navigator.serviceWorker?.addEventListener('message',e=>{if(e.data==='guide73'){
 via73=true;page('home')
 if(!working&&data){via73=false;action('cloud73')}
 }})
 setInterval(()=>{if(current==='home'&&screen==='cloud73'&&remote73?.active&&remote73.items.length+remote73.pending.length&&!working&&!busy&&!document.hidden&&!pending.size){
 action('sync73')
 }},45000)


 function chart(prices,w=300,h=75,color='#007c79',rules=null){
 if(prices.length<2)return ''
 const values=prices.concat(rules||[]),lo=Math.min(...values),hi=Math.max(...values),Y=v=>h-7-(h-14)*(v-lo)/(hi-lo||1),X=i=>4+(w-8)*i/(prices.length-1),points=prices.map((v,i)=>X(i).toFixed(1)+','+Y(v).toFixed(1)).join(' ')
 return '<svg class="lineplot72" viewBox="0 0 '+w+' '+h+'" aria-label="依交易時間排列的走勢" role="img">'+(rules?rules.map((s,i)=>'<path d="M4 '+Y(s)+'H'+(w-4)+'" stroke="'+['#048473','#8096ac','#bc4e49'][i]+'" stroke-dasharray="4 4"/>').join(''):'<polygon points="4,'+h+' '+points+' '+(w-4)+','+h+'" fill="'+color+'" opacity=".07"/>')+'<polyline points="'+points+'" fill="none" stroke="'+color+'" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="'+(w-4)+'" cy="'+Y(prices.at(-1))+'" r="3" fill="'+color+'"/></svg>'
 }
 const compare=(a,b)=>ranking74(b)-ranking74(a)||b.amount-a.amount
 const rows=()=>{const list=filter<0?data.lists.flat().sort(compare):data.lists[filter].slice().sort(compare),seen=new Set();return list.filter(y=>{if(seen.has(y.id)||query&&!(y.id+y.name).toLowerCase().includes(query.trim().toLowerCase()))return false;seen.add(y.id);return true})}
 const reason=x=>x.unknown?'有未能結算的案例':x.n<15?'案例還少':x.win<60?'未達六成':x.mean<=0?'平均虧損':'最近五筆偏弱'
function logic74(){
 const rules=[[5,10,15],[4,8,10],[6,12,20],[4,8,15],[3,6,10],[5,5,10],[6,4,10]]
 const names=['放量突破','回檔轉強','跑贏大盤','穩步上漲','縮量再攻','窄幅起漲','逆勢走強','跌深回升','高點回踩','量能接棒']
 const preset=[0,1,2,3,1,0,3,4,1,0]
 function mask(c,h,v,t,f,idx,prevIdx){
  const p=c[t]
  if(t<20||!v[t]||!(p*f>=10&&p>c[t-1]+1e-7))return 0
  let high=0,sum=0,small=0,volume=0,vol=0,mask=0,low=1e12,near=0,older=0,lo5=1e12,top5=0
  for(let i=t-20;i<t;i++){
   if(!c[i]||!v[i])return 0
   sum+=c[i];high=Math.max(high,h[i]);volume+=v[i];vol+=Math.abs(100*(c[i+1]/c[i]-1))
   low=Math.min(low,c[i])
   if(i>=t-5){small+=c[i];near+=v[i];lo5=Math.min(lo5,c[i]);top5=Math.max(top5,c[i])}
   else older=Math.max(older,h[i])
  }
  if(volume<1e7)return 0
  const avg=volume/20,ratio=v[t]/avg,m=(sum+p-c[t-20])/20,ma5=(small+p-c[t-5])/5
  if(p>high+1e-7&&ratio>=1.2)mask|=1
  if(c[t-1]<=small/5+1e-7&&p>ma5+1e-7&&p>m&&m>sum/20)mask|=2
  if(100*(p/c[t-20]-idx/prevIdx)>=5-1e-9&&p>m&&ratio>=1)mask|=4
  if(p>m&&vol/20<=1.5&&m>sum/20&&p/m<=1.05)mask|=8
  if(near/5<=.8*avg&&p>top5+1e-7&&p>m&&ratio>=1)mask|=16
  if(high/low<=1.10+1e-9&&p>high+1e-7&&ratio>=1.5)mask|=32
  if(idx<prevIdx&&p>c[t-20]+1e-7&&p>m&&p>ma5&&ratio>=1)mask|=64
  if(c[t-1]<=.90*high&&c[t-1]<=small/5+1e-7&&p>ma5+1e-7&&ratio>=1.2)mask|=128
  if(top5>older+1e-7&&Math.abs(c[t-1]/older-1)<=.02+1e-9&&p>older+1e-7&&v[t-1]<avg&&p>m)mask|=256
  if(p>m&&p>ma5&&ma5>m&&c[t-1]>c[t-2]+1e-7&&v[t-2]<v[t-1]&&v[t-1]<v[t]&&ratio>=1.25&&p/m<=1.10)mask|=512
  return mask
 }
 return {rules,names,preset,mask}
}
 const {rules:rules74}=logic74()
 const report74=()=>remote73?.research74?.day===data.date?remote73.research74:null
 const meta74=k=>report74()?.methods?.[k]
 const setup74=k=>rules74[meta74(k)?.r]||data.lists[k]?.[0]?.r
 const sample74=x=>report74()?.values?.[x.id]?.[x.k]
 const ratio74=a=>a?.[0]?100*a[1]/a[0]:null
 const badge74=x=>{const a=sample74(x);return !a?'暫無樣本':a[5]?'資料有缺口':a[0]<15?'樣本少':a[1]*5<3*a[0]?'勝率未滿六成':a[2]<=0?'平均虧損':a[4]<=0?'最近偏弱':'個股過關'}
 let sort74='dd',learn74=0,chosen74=-1
 function ranking74(x){const a=sample74(x)
 return !a?-10:(badge74(x)==='個股過關'?3:0)+(a[0]>=15&&!a[5]?1:0)+(a[1]+5)/(a[0]+10)}
 const points74=(a,b,c)=>'<div class="stats72">'+tag('賺錢比例',p(a))+tag('累積賺賠',gain(b))+tag('最大跌幅',p(c))+'</div>'
 const desc74=r=>'跌 '+r[0]+'% 賣、漲 '+r[1]+'% 賣，最多 '+r[2]+' 天'
 const help74=()=>'<details><summary>分 K 怎麼模擬買賣？</summary>'+note('分 K 是每一分鐘的成交紀錄。收盤選股，隔天開盤試買。例如買價 100 元、停損 5%，10:20 跌到 95 元，等下一根有成交的分 K 才用開盤價試賣，可能只賣到 94 元。')+note('同分鐘兩線都碰到，先算停損。接近跌停時繼續等。到期後等下一個交易日。已計入手續費、一般賣出稅和滑價。雲端盯盤則依下一筆可成交行情，結果可能不同。')+note('每檔同方法不重複持有。歷史缺少當沖資格，假設可當日試賣，賣出稅以一般稅率計。只用可核對的 2023/05/23 至 2026/12/18 分 K。盤後名單每日更新，回測統計截至上述日期。已看過的歷史無法保證未來。')+'</details>'

function rules75(){
 const labels=['回檔轉強原條件','大盤站穩','低波動回升','強股不追高','縮量後回升','多頭緩漲','抗跌回穩','溫和放量']
 const desc=['昨天在五天均價下方或附近，今天站回均價，二十天均價也往上。','大盤高過二十天均價，而且最近二十天上漲。','近二十天平均每日漲跌不超過 2%，今天漲幅不超過 3%。','近二十天比大盤多漲至少 3 個百分點，股價不高於二十天均價 10% 以上。','昨天量低於前二十天平均，今天回溫，量不超過平均兩倍。','大盤高過二十天均價，個股日均漲跌不超過 2%，離均價不超過 6%。','近二十天個股勝大盤，今天漲幅不超過 3%，成交量低於平均兩倍。','大盤高過二十天均價，量是平常的 1 至 1.8 倍，收盤在今天高點下方 2% 以內。']
 const exit=[[4,8,15],[5,10,15],[6,12,20],[5,5,10],[4,8,15,1],[6,12,20,1]]
 function classify(c,h,v,t,idx,f){
 let vol=0,sum=0,mean=0,m=0
 for(let j=0;j<20;j++){
 const i=t-j
 if(!c[i]||!c[i-1]||!v[i-1])return 0
 vol+=Math.abs(c[i]/c[i-1]-1);sum+=v[i-1];mean+=c[i];m+=idx[idx.length-1-j].c
 }
 const px=c[t],change=px/c[t-1]-1,ma=mean/20,av=sum/20,ratio=v[t]/av
 const now=idx.at(-1).c,past=idx.at(-21).c,r=px/c[t-20]-now/past,up=now>m/20,quiet=vol/20<=.02+1e-10
 const bits=[true,up&&now>past,quiet&&change<=.03+1e-10,r>=.03-1e-10&&px<=1.1*ma+1e-7,v[t-1]<av&&v[t]>v[t-1]&&ratio<=2,up&&quiet&&px<=ma*1.06+1e-7,r>1e-9&&change<=.03+1e-10&&ratio<2,up&&ratio>=1&&ratio<=1.8&&px>=.98*h[t]-1e-7]
 return {mask:bits.reduce((z,b,i)=>z+(b?1<<i:0),0),index:up?(now>past?'上升':'回穩'):'偏弱',quiet,rs:r*100,volume:ratio,day:change*100,liquidity:Math.round(av*px*f)}
 }
 function confirm(open,close,avg,n,prior){
 return n>=10&&open>0&&close>open&&close>=avg&&close<=prior*1.04+1e-8
 }
 return {labels,desc,exit,classify,confirm}
}
 const policy75=rules75()
 let chosen75='5121',focus75='',confirm75=false,more75=6,direct75=location.search.includes('hold=1')
 function ranked75(strategy){
 const byId=new Map(data.lists[1].map(a=>[a.id,a]))
 return (remote73?.picks||[]).filter(x=>x.filter75&(1<<strategy.m)&&byId.has(x.id)).sort((a,b)=>b.amount75-a.amount75||a.id.localeCompare(b.id)).map(x=>byId.get(x.id))
 }
 function launch75(){
 const z=report74()?.ext75,n=z?ranked75(z.items.at(-1)).length:null
 return button('hold75','<span class="moon75" aria-hidden="true"><svg viewBox="0 0 32 32" width="29" height="29" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4A12 12 0 1 0 28 19 12 12 0 0 1 14 4Z"/><path d="M22 4v8M18 8h8"/></svg></span><span><b>不當沖，隔天再賣</b><small>回檔轉強 · '+(n==null?'比較 5 種方案':n+' 檔觀察 · 5 種方案')+'</small></span><em>›</em>','','launch75')
 }
 const exp75=x=>x.j?'09:15 確認後試買':'開盤試買'
 const money75=v=>money(Math.round(v))+' 元'
 function view75(){
 const z=report74()?.ext75
 let h=button(focus75?'return75':'back',focus75?'‹ 回隔日觀察名單':'‹ 回新手選股','','back72')
 if(!z)return h+'<h2>隔日練習</h2>'+note(cfg.unlocked?'手機和雲端的行情日期必須相同。請先更新，再回來看名單。':'請先用原本的專屬連結開通完整歷史。')+button('refresh','更新行情','','primary72')
 const m=z.items.find(a=>a.id===chosen75)||z.items[0],t=m.test,list=ranked75(m),r=m.rule,[sl,tp,days]=r
 const y=list.find(a=>a.id===focus75),criteria=policy75.desc[m.m]
 const morning='09:00 到 09:14 至少 10 根有成交的分 K，最後價格高於開盤、不低於按量計算的平均收盤價，漲幅不超過昨收 4%。通過才用 09:15 到 09:20 第一根有量分 K 的開盤價試買。資料不夠就跳過。'
 if(y){
  const a=z.detail?.[y.id]?.[m.id],v=y.price*1000,cost=v+Math.max(20,v*.001425*.6125)+v*.0005
  const active=[...remote73.items,...remote73.pending].some(p=>p.id===y.id)
  h+='<div class="heading72"><h2>'+esc(y.name)+' <small>'+y.id+'</small></h2>'+button('graph75','技術線圖 ›',y.id,'ghost72')+'</div>'+line(m.name+' · 收盤',f(y.price)+' 元')+chart(y.close,300,82,'#047267')+note('近 20 天走勢。'+policy75.desc[0]+(m.m?' '+criteria:''))
  h+='<div class="time75"><b>1　'+exp75(m)+'</b><span>2　買進當天碰線先記下</span><span>3　下個交易日起才可試賣</span></div>'
  h+=line('試買 1 張，含費用約',money75(cost))+'<div class="levels72"><div>跌 '+sl+'% 停損<b>'+f(y.price*(1-sl/100))+' 元</b></div><div>漲 '+tp+'% 停利<b>'+f(y.price*(1+tp/100))+' 元</b></div></div>'
  h+=note('按試買價重算兩條線。首日碰線，就算反彈也等下一交易日可成交時試賣，可能多賠。持滿 '+days+' 天後出場。'+(m.l?'每筆含費用最多約 33.33 萬元。':'')+'接近漲跌停或缺價可能跳過。')
  if(m.j)h+='<details><summary>早盤怎麼確認？</summary>'+note(morning)+'</details>'
  if(active)h+=button('cloud73','查看這筆雲端練習 ›','','primary72')
  else h+=confirm75?'<section class="bell73"><b>確認預約 '+esc(y.name)+' 1 張？</b>'+note('只模擬，不連券商。'+exp75(m)+'。只有這筆設定會交給雲端。'+(remote73.paired?'':'手機通知還未登記。'))+'<div class="choices72">'+button('dismiss75','再想一下')+button('send75','確認隔日練習',y.id,'primary72')+'</div></section>':button('reserve75','預約雲端模擬 · 不當沖',y.id,'primary72')
  h+='<h3>這檔以前用同樣條件</h3>'+(!a?note('沒有可核對的完整案例。'):note('不重複持有，共 '+a[0]+' 筆，賺 '+a[1]+' 筆。'+(a[0]<15||a[4]?'樣本少或有缺價，先觀察。':'歷史勝率 '+p(100*a[1]/a[0])+'。'))+line('平均每筆 / 最差一筆',gain(a[2])+' / '+gain(a[3])))
  return h+note('2023/05 至 2026/12 的歷史分 K 樣本，無法預測下一筆。')
 }
 h+=button('mix76','試試零股搭配練習 ›','','ghost72')+'<h2>回檔轉強 · 不當沖</h2>'+note('先看收盤有沒有轉強，再決定隔天要不要試買。全部方案都禁止買進當天賣出。')
 h+=select('change75','選一個方案看名單',z.items.map(u=>[u.id,u.name+'　'+ranked75(u).length+' 檔']),m.id)
 if(!list.length){
   let options=z.items.filter(q=>q.id!==m.id&&ranked75(q).length).slice(0,2)
   h+=note('這個方案今天沒有符合的股票。可等下次更新'+(options.length?'，或切換到其他名單。':'。'))
   if(options.length)h+='<div class="choices72">'+options.map(q=>button('change75',q.name+' '+ranked75(q).length+' 檔',q.id,'ghost72')).join('')+'</div>'
 }
 h+='<div class="plan75"><b>'+exp75(m)+'</b><small>停損 '+sl+'%　停利 '+tp+'%　最多 '+days+' 天</small></div>'+note(criteria)
 h+='<details><summary>怎麼挑？需要多少錢？</summary>'+note(policy75.desc[0]+(m.j?' '+morning:''))+note('每筆一張，初始模擬本金 100 萬，與新手練習共用 3 個名額。'+(m.l?'每筆不超過本金三分之一。':'依可用現金決定能否買進。')+'盤後依前 20 天日均成交股數乘最新收盤價排序，歷史測試依空位取前幾檔，手動挑選的結果會不同。')+'</details>'
 h+='<div class="heading72"><b>歷史帳戶結果</b><small>2025–26 · '+t.n+' 筆</small></div>'+points74(t.win,t.ret,t.dd)+line('同期大盤',gain(t.bench))+note('平均有 '+p(t.exp)+' 的錢買股票。32 種起始月份只贏大盤 '+m.windows.win+' 次，尚未證明能穩定勝出。')
 h+='<details><summary>換時間、少幾筆大賺會怎樣？</summary>'+line('扣去最大三筆獲利後',gain(t.without3))+line('去掉最賺的股票',gain(m.minusStock))+line('剔除最好賣出月份',gain(m.minusMonth))+line('大盤只投同樣比例',gain(t.match))+line('滑價變三倍',gain(m.stress))+line('不同月份起跑有賺',m.windows.pos+' / '+m.windows.n)+note('起始月各跑 242 個交易日，期間有重疊。剔除損益不重排交易。最大跌幅依日終帳戶計算。')+line('長期日線對照',gain(m.long.ret))+line('長期同期大盤',gain(m.long.bench))+note('2012–2026 改為開盤買、收盤判斷、下次開盤賣，僅供對照。分 K 只涵蓋 2023/05/23 至 2026/12/18，前段挑設定，後段資料以前看過。')+'</details>'
 const s=z.story
 h+='<details><summary>為何 79.33% 會變成約 0.01%？</summary>'+note('拿 100 萬試算。原本有 '+s.trapped+' 筆在買進當天賣出。如果延後，收盤前的變化讓帳戶少賺 '+money75(-s.byClose)+'，隔夜又補回 '+money75(s.afterClose)+'。')+line('原本獲利',money75(s.initial))+line('固定原清單，延後賣',money75(s.fixed))+line('名額與現金重排後',money75(s.final))+note('有 '+s.drop+' 筆舊交易沒買到，多買了 '+s.add+' 筆不同交易。這是上次用日線開盤補算的結果。這次逐根核對分 K，原條件改為虧 '+money75(-s.minute)+'。')+'</details>'
 h+='<div class="heading72"><b>隔日觀察 · '+list.length+' 檔</b><small>'+when(data.date)+'</small></div>'+note('盤後先列入觀察。'+(m.j?'明早仍要過早盤檢查。':'')+'點股票可查看風險及預約試買。')
 for(let x of list.slice(0,more75))h+=button('stock75','<span><b>'+esc(x.name)+' '+x.id+'</b><small>收盤 '+f(x.price)+' 元</small></span>'+chart(x.close,82,34,'#10776e')+'<b>›</b>',x.id,'stock75')
 return h+(list.length>more75?button('more75','再看 6 檔','','ghost72'):list.length?'':note('本次沒有符合的股票，可以等下次更新。'))
 }
 async function act75(k,v){
 if(k==='hold75'){
  screen='hold75';focus75='';chosen75='5121';more75=6
  if(!report74()?.ext75&&cfg.unlocked)await send73()
 }else if(k==='change75'){chosen75=v;more75=6;focus75=''}
 else if(k==='stock75'){focus75=v;confirm75=false}
 else if(k==='return75'){focus75='';confirm75=false}
 else if(k==='more75'){more75+=6}
 else if(k==='reserve75')confirm75=true
 else if(k==='dismiss75')confirm75=false
 else if(k==='graph75')jumpChart(v,data.date)
 else if(k==='send75'&&confirm75&&focus75===v){
  confirm75=false;const m=report74().ext75.items.find(x=>x.id===chosen75)
  await send73('buy',{id:v,k:1,lots:1,r:m.rule,style75:m.id,day:data.date})
  screen='cloud73';focus75='';msg='已預約 '+v+'，下個交易日'+exp75(m)+'，不會當天賣出。'
 }
 }


function hybrid76(){
 const mix=['只選緩漲','只選強股','兩種都收','雙重符合優先','看大盤輪替','只選雙重符合','緩漲優先']
 const size=['一張','最多一張可縮小','三等分','隨行情調整']
 function select(a,m){
 const s=!!(a.filter75&32),r=!!(a.filter75&8)
 return [s,r,s||r,s||r,a.index75==='上升'?s||r:s,s&&r,s||r][m]
 }
 function priority(a,m){
 const s=!!(a.filter75&32),r=!!(a.filter75&8)
 return +(m===3?s&&r:m===4?r:m===6?s:false)
 }
 const sort=(a,b,m)=>priority(b,m)-priority(a,m)||b.amount75-a.amount75||a.id.localeCompare(b.id)
 function policy(a,id){
 const [m,j,e,l]=Array.from(id,Number)
 const s=m!==1&&!!(a.filter75&32),both=(a.filter75&40)===40
 const ratio=l===3?(a.index75==='上升'?(both?.32:s?.28:.22):a.index75==='回穩'?(s?.22:.14):.10):l===0?1:1/3
 const k=e?2:s?1:0
 return {ratio,k,cut:j?30:15,l,r:[[4,8,15],[6,12,20],[5,8,8]][k]}
 }
 function fees(n,p,sell,stress=1){
 const odd=n%1000,board=n-odd,tax=sell?.003:0
 const leg=(n,slip)=>n?Math.max(20,n*p*.001425*.6125)+n*p*(tax+slip*stress):0
 return leg(board,.0005)+leg(odd,.002)
 }
 function sizeFor(o,cash,capital,p,stress=1){
 const budget=Math.max(0,Math.min(cash,capital*o.ratio))
 let n=Math.min(o.l<2?1000:1e6,Math.floor(budget/p))
 while(n>0&&n*p+fees(n,p,false,stress)>budget)n--
 if(!o.l&&n<1000||n*p<10000&&o.l)n=0
 return {n,cost:n*p+fees(n,p,false,stress),budget}
 }
 return {mix,size,select,sort,policy,fees,sizeFor}
}
const H76=hybrid76(),titles76={'6003':'看行情分配','6002':'平均分三份','6111':'小額短持','0002':'只選緩漲 · 事後對照'}
let mixID='6003',focus76='',more76=5,check76=false,via76=location.search.includes('mix=1')
function steady77(){
 const enters=['09:15','09:17','09:30','09:15 限漲 2%'],sizes=['三等分','大盤回穩少買','相對強度調整','保留四分之一']
 const exits=[[6,12,20],[5,8,8],[4,8,15],[5,10,12]]
 function policy(a,code){
 const [j,k,l,pace]=Array.from(code,Number)
 const up=a.index75==='上升',strong=!!(a.filter75&8)
 const ratio=[1/3,up?1/3:.20,up?(strong?1/3:.25):(strong?.22:.16),.25][l]
 return {ratio,cut:[15,17,30,15][j],ceiling:j===3?2:4,k,l:2,r:exits[k],pace}
 }
 return {policy,enters,sizes,exits}
}
const T77=steady77()
let via77=location.search.includes('steady=1'),start77=20240401
Object.assign(titles76,{S1010:'看大盤調整',S1000:'平均三份',S1030:'留一份現金',S1011:'一天只挑一檔',S0000:'原版緩漲'})
const study77=()=>report74()?.ext75?.study77
const planOf=(a,id)=>id.startsWith('S')?T77.policy(a,id.slice(1)):H76.policy(a,id)
function launch77(){
 return button('steady76','<span class="glyph76" aria-hidden="true"><svg width="35" height="35" viewBox="0 0 36 36" fill="none" stroke="#a0e7da" stroke-width="2.4" stroke-linecap="round"><path d="M6 27V17M14 27V9M22 27V15M30 27V5"/><path stroke="#ffd7a3" d="M4 13L14 5L22 10L31 2"/></svg></span><span><b>緩漲股 · 換個月份試試</b><small>看今天有幾檔，換起點比賺賠</small></span><em>›</em>','','launch75 calm77')
}
function guide77(m){
 const t=m.t,a=m.id,cap={S1010:'大盤近 20 天上漲，每檔上限三分之一。沒漲就降到五分之一。',S1011:'每天最多挑一檔。大盤近 20 天有漲用三分之一，否則五分之一。',S1030:'每檔最多用四分之一。三檔都買，仍有約四分之一可用。',S1000:'每檔最多用三分之一。與原版只差兩分鐘。',S0000:'每檔最多用三分之一，沿用上次緩漲規則。'}[a]
 return '<div class="box77"><b>09:'+(a==='S0000'?15:17)+' 看早盤　·　不當沖</b><small>'+cap+'</small><small>跌 6% 停損，漲 12% 停利，持滿 20 天安排出場。買進當天碰線，最快下個交易日 09:10 起試賣。</small></div>'
}
function detail77(m){
 const t=m.t,v=m.roll
 const table=study77().sensitivity
 return '<details><summary>看完整績效與風險</summary>'+note('2025/01/02 至 2026/12/18，本金 100 萬，各方案獨立起算，扣除費用後共 '+t.n+' 筆。'+(['S1000','S1030'].includes(m.id)?'這是看過結果才選的對照。':'這些年份先前已經看過。'))+points74(t.win,t.ret,t.dd)+line('同期大盤',gain(t.bench))+line('相近投入的大盤',gain(t.match))+line('滑價費用加倍',gain(m.stress))+line('扣除最賺三筆',gain(t.no3))+line('排除最賺三檔再重跑',gain(m.remove))+line('去掉最佳出場月',gain(t.noMonth))+line('2023/05 起分 K 全段',gain(m.full))+line('同段大盤',gain(m.bench))+line('2020/10 起日線對照',gain(m.long.ret))+line('日線同期大盤',gain(m.long.bench))+note('日線用隔日開盤價試算，無法確認盤中成交。零股用一般分 K 估價，實際可能買不到，跳空也可能多虧。')+'</details>'
}
function season77(m){
 const z=m.calendar,x=z.find(a=>a[0]===start77)||z[0],y=Math.floor(x[0]/10000),v=m.roll
 const years=[2023,2024,2025].map(a=>button('year76',String(a),String(a),a===y?'on77':'off77')).join('')
 const months=z.filter(a=>Math.floor(a[0]/10000)===y).map(a=>button('month76',(Math.floor(a[0]/100)%100)+'月',String(a[0]),(a[0]===x[0]?'on77':a[1]>a[2]?'win77':a[1]>0?'pos77':'lose77'))).join('')
 const bar=(label,val,color)=>'<div class="bar77"><small>'+label+'</small><span><i style="left:'+((Math.min(0,val)+22)/1.32)+'%;width:'+Math.abs(val)/1.32+'%;background:'+color+'"></i></span><b>'+gain(val)+'</b></div>'
 const base=study77().items.find(a=>a.id==='S0000').calendar.find(a=>a[0]===x[0])
 return '<section class="season77"><div class="heading72"><b>哪個月開始？</b><small>每次各跑 242 天</small></div><div class="year77">'+years+'</div><div class="month77">'+months+'</div><small>深綠贏大盤 · 淺綠有賺 · 橘色虧錢</small><div class="info77">'+when(x[0])+' 起 · '+x[4]+' 筆 · 勝率 '+p(x[5])+'</div>'+bar('所選',x[1],'#00796f')+(m.id==='S0000'?'':bar('原版',base[1],'#6885b8'))+bar('大盤',x[2],'#bd7a30')+line('100 萬最後約剩',money75(1e6+x[1]*1e4))+line('中途最多跌',p(x[3]))+'</section>'+note('32 個起點有 '+v.positive+' 個賺錢，'+v.beat+' 個贏過大盤。各段互相重疊，不能當成 32 次獨立驗證。')+(m.jitter?note('每天改在 09:16 至 09:18 其中一分鐘確認。200 次試算有 '+m.jitter[3]+' 次贏過大盤，報酬中位數 '+gain(m.jitter[1])+'。'):'')+detail77(m)
}
function view77(h,m,list,cash,slots){
 h+='<h2>緩漲股練習</h2>'+select('change76','選擇買法',study77().items.map(a=>[a.id,titles76[a.id]+' · 09:'+(a.id==='S0000'?'15':'17')]),m.id)
 h+='<div class="heading72"><b>盤後符合 '+list.length+' 檔</b><small>'+when(data.date)+'</small></div>'
 if(list.length){
 h+=line('可用約 '+money75(cash),'剩 '+slots+' 個位置')
 for(const {a,x} of list.slice(0,more76)){
 const b=H76.sizeFor(planOf(a,m.id),cash,remote73.capital76??1e6,x.price)
 h+=button('stock76','<span><b>'+esc(x.name)+' '+x.id+'</b><small>'+f(x.price)+' 元 · '+(b.n?'約 '+money(b.n)+' 股':'預算不足')+'</small></span>'+chart(x.close,78,34,'#08736c')+'<b>›</b>',x.id,'stock75')
 }
 if(list.length>more76)h+=button('more76','再看 5 檔','','ghost72')
 h+=note('點股票看預估金額，確認後才會預約。每檔分開估算，零股成交以一般分 K 模擬。')
 }else h+=note('沒有符合的股票，先留現金。可以點月份看以前的結果。')
 h+=guide77(m)+season77(m)+explain77(m)
 return h+button('mix76','回零股混合名單','','ghost72')
}
function explain77(m){
 const t=m.id==='S0000'?15:17
 return '<details><summary>怎麼挑？為什麼不同月份差很大？</summary>'+note('大盤高過 20 天均價，股票剛站回 5 天均價。近 20 天每天漲跌幅度平均不超過 2%，股價高過 20 天均價不超過 6%。成交活躍的排前面。')+note('開盤後 '+t+' 分鐘要有至少 '+Math.ceil(t*2/3)+' 根有成交的分 K，最後價格高於開盤、不低於按量加權的分鐘收盤均價，較昨收最多漲 4%。接著五分鐘找可用的價格。')+note('剛開始手上沒有股票，別人可能已有兩檔占著位置。即使同一天操作，後來買到的股票也會不同。大盤快漲時，留現金更容易落後。')+note('與其他隔日方案共用三個位置及起始 100 萬。帳戶按已實現損益調整，賣出款隔日才能再用。依排名回測和自己點選的結果會不同。')+'</details>'
}

const research76=()=>report74()?.ext75?.study76
function launch76(){
 return button('mix76','<span class="glyph76" aria-hidden="true"><svg viewBox="0 0 40 40" width="36" height="36"><circle cx="20" cy="20" r="13" fill="none" stroke="#7ed8c9" stroke-width="7"/><path d="M20 7A13 13 0 0 1 33 20" stroke="#ffcf88" stroke-width="7" fill="none"/></svg></span><span><b>零股搭配練習</b><small>兩種挑法一起看，算出能買幾股</small></span><em>›</em>','','launch75 mix76')
}
function rows76(id){
 const map=new Map(data.lists[1].map(x=>[x.id,x])),m=id.startsWith('S')?0:+id[0]
 return remote73.picks.filter(a=>map.has(a.id)&&H76.select(a,m)).sort((a,b)=>H76.sort(a,b,m)).map(a=>({a,x:map.get(a.id)}))
}
function view76(){
 const z=research76(),g=remote73
 let h=button(focus76?'list76':'back',focus76?'‹ 回零股名單':'‹ 回新手選股','','back72')
 if(!z)return h+'<h2>零股搭配練習</h2>'+note(cfg.unlocked?'正在等手機與雲端行情同步，請更新後再試。':'先用原本的專屬連結開通，再看盤後名單。')+button('refresh','更新行情','','primary72')
 const is77=mixID.startsWith('S');if(is77&&!study77())return h+note('請更新行情，等待緩漲研究同步。')+button('refresh','更新行情','','primary72');const m=(is77?study77().items:z).find(a=>a.id===mixID),t=m.t,list=rows76(m.id),focus=list.find(y=>y.x.id===focus76)
 const cash76=Math.max(0,g.free76??1e6),capital=Math.max(0,g.capital76??1e6),slots=Math.max(0,3-g.items.length-g.pending.length)
 const badge=a=>(a.filter75&40)===40?'兩種都符合':a.filter75&32?'多頭緩漲':'強股不追高'
 const tag=txt=>'<span class="tag76">'+txt+'</span>'
 if(is77&&!focus)return view77(h,m,list,cash76,slots)
 const evidence=is77?detail77(m):'<details><summary>這個方法過去表現如何？</summary>'+note('2025/01/02 至 2026/12/18，100 萬元按排名試算，共 '+t.n+' 筆。'+(m.id==='0002'?'看過成績後才挑出的方案，容易高估。':'用 2023–24 年挑出，後段也已研究過。'))+points74(t.win,t.ret,t.dd)+line('同期間的大盤',gain(t.bench))+line('大盤只投相同比例',gain(t.match))+line('扣掉最賺的三筆',gain(t.no3))+line('滑價變兩倍',gain(m.stress))+line('換起跑月贏大盤',m.roll[2]+' / '+m.roll[0])+note('每月起跑各看 242 個交易日，有重疊。還沒證明能長期贏大盤。')+line('較長日線試算',gain(m.daily.ret))+line('同期大盤',gain(m.daily.bench))+note('2020/10 至 2026/12 改用收盤判斷，隔天開盤估價，無早盤確認。')+line('排到卻買不起 · 原本一張',m.board.block+' 次')+line('改用股數調整',t.block+' 次')+note('這裡有 '+t.extra+' 次當下付不起整張，仍買了部分股數。名額已滿或未過早盤檢查，還是會錯過。')+'</details>'
 const timing=is77?planOf({},m.id).cut:m.id==='6111'?30:15
 const explain=is77?explain77(m):'<details><summary>怎麼選？明早怎麼決定？</summary>'+note('先找昨天還在五天均價下、今天收漲站回均價，二十天均價也往上的股票。')+note('緩漲股要大盤站上二十天均價，個股近二十天每天平均漲跌幅度不超過 2%，離均價最多 6%。強股要近二十天贏大盤至少 3 個百分點，離均價最多 10%。')+note('例如大盤漲 2%，個股至少要漲 5% 才通過強度檢查。'+(m.id==='0002'?'此方案只取緩漲股。':'兩種都收，緩漲股排前面。')+'同類先看成交活躍的。')+note('看開盤後的前 '+timing+' 分鐘的交易，至少 '+timing*2/3+' 根有量分 K。最後一價高過開盤、不低於按成交量加權的分鐘收盤均價，且較昨收漲幅不超過 4%。再等 09:'+timing+' 到 09:'+(timing+5)+' 的首根成交分 K 開盤價。未通過就跳過。')+note('原本 100 萬元，加已賣出的淨損益，再扣持股成本就是可用錢。與隔日練習共用三個位置，不借錢，同一天賣出的錢不再買。未成交預約也占位置，金額到試買才扣。')+'</details>'
 if(focus){
  const {a,x}=focus,o=planOf(a,m.id),[sl,tp,days]=o.r,b=H76.sizeFor(o,cash76,capital,x.price)
  const active=[...g.items,...g.pending].some(y=>y.id===a.id)
  const lo=x.price*(1-sl/100),hi=x.price*(1+tp/100)
  const net=p=>p*b.n-H76.fees(b.n,p,true)-b.cost
  h+='<div class="heading72"><h2>'+esc(x.name)+' '+x.id+'</h2>'+button('chart76','技術線圖 ›',x.id,'ghost72')+'</div>'+tag(is77?'多頭緩漲':badge(a))+' '+tag(titles76[m.id])+chart(x.close,300,78,'#067665')+note('近 20 天走勢 · 收盤 '+f(x.price)+' 元。'+(a.filter75&32?policy75.desc[5]:'')+(!is77&&a.filter75&8?policy75.desc[3]:''))
  h+='<section class="budget76"><small>以收盤價試算 · 含費用</small><strong>'+money(b.n)+' 股</strong>'+(b.n>=1000?'<small>'+Math.floor(b.n/1000)+' 張 ＋ '+(b.n%1000)+' 股</small>':'')+line('預估花費',money75(b.cost))+'<div class="track76"><i style="width:'+Math.min(100,100*b.cost/(cash76||1))+'%"></i></div>'+line('買完約剩',money75(cash76-b.cost))+'</section>'
  h+=note('大盤'+a.index75+'，這筆上限約 '+p(100*o.ratio)+(o.l===1?'，最多一張':'')+'。以明早實際模擬買價、剩餘資金重算股數及出場價，低於一萬元跳過。')
  if(b.n)h+='<div class="levels72"><div>跌 '+sl+'% 停損<b>'+f(lo)+' 元</b>約虧 '+money(-net(lo))+' 元</div><div>漲 '+tp+'% 停利<b>'+f(hi)+' 元</b>約賺 '+money(net(hi))+' 元</div></div>'
  h+=note('09:'+timing+' 確認後試買。當天碰線先記下，最快下個交易日 09:10 起試賣，持滿 '+days+' 天安排出場。跳空可能多虧。零股以一般分 K 估價，實際未必能成交。')
  if(m.id==='S1011'&&!active&&g.pending.some(r=>r.style76==='S1011'))h+=note('這個方案一天只預約一檔，已經選好了。')
  else if(active||!slots)h+=button('cloud73',active?'已在練習，查看狀態':'三個位置已滿，查看預約','','primary72')
  else if(!b.n)h+=note('目前預算不足，先保留現金。')
  else h+=check76?'<section class="bell73"><b>確認預約零股練習？</b>'+note(esc(x.name)+' · '+titles76[m.id]+'，股數按明早價格重算。只模擬，不連券商。'+(g.paired?'':'手機尚未登記通知。'))+'<div class="choices72">'+button('no76','再想一下')+button('yes76','確認模擬',x.id,'primary72')+'</div></section>':button('ask76','預約明早模擬買進',x.id,'primary72')
  return h+explain+evidence
 }
 h+='<h2>零股搭配練習</h2>'+button('steady76','只看緩漲股 · 比較起跑月份 ›','','ghost72')+select('change76','選擇買法',z.map(v=>[v.id,titles76[v.id]+'　'+rows76(v.id).length+' 檔']),m.id)
 h+='<section class="budget76">'+line('下次可用約 '+money75(cash76),'還能買 '+slots+' 檔')+'<small>'+({'6003':'大盤上升投 22% 至 32%，回穩投 14% 至 22%，偏弱只投 10%。','6002':'每檔最多用三分之一，價格太高就改買零股。','6111':'每檔最多一張或本金三分之一，持滿 8 天安排出場。','0002':'只選緩漲股，最多用三分之一。看過結果才挑出，請留意高估風險。'}[m.id])+'</small></section>'
 h+=note('明早 09:'+timing+' 先確認走勢。買進當天不賣。零股以一般分 K 估算，另加交易成本。')+evidence+explain
 h+='<div class="heading72"><b>盤後觀察 · '+list.length+' 檔</b><small>'+when(data.date)+'</small></div>'
 if(!list.length)h+=note('今天沒有符合的股票，可先留現金。')+(mixID!=='6003'?button('change76','看混合名單','6003','ghost72'):'')
 for(const {a,x} of list.slice(0,more76)){
 const b=H76.sizeFor(planOf(a,m.id),cash76,capital,x.price)
 h+=button('stock76','<span><b>'+esc(x.name)+' '+x.id+'</b><small>'+badge(a)+' · '+f(x.price)+' 元</small><small>'+(b.n?'約可買 '+money(b.n)+' 股':'預算不足')+'</small></span>'+chart(x.close,80,34,'#08736c')+'<b>›</b>',x.id,'stock75')
 }
 return h+(list.length>more76?button('more76','再看 5 檔','','ghost72'):'')+note('整張與零股分開計費。每檔各自估算。點選股票再確認才會預約。手動挑選與按排名回測會有差異。')
}
async function mixAction76(k,v){
 if(k==='steady76'){screen='mix76';mixID='S1010';focus76='';check76=false;more76=5;start77=20240401;if(cfg.unlocked)await send73()}
 if(k==='month76')start77=+v
 if(k==='year76')start77=study77().items[0].calendar.find(a=>Math.floor(a[0]/10000)===+v)[0]
 if(k==='mix76'){screen='mix76';mixID='6003';focus76='';more76=5;if(cfg.unlocked)await send73()}
 if(k==='change76'){mixID=v;more76=5;focus76=''}
 if(k==='stock76'){focus76=v;check76=false}
 if(k==='list76'){focus76='';check76=false}
 if(k==='chart76')jumpChart(v,data.date)
 if(k==='more76')more76+=5
 if(k==='ask76'||k==='no76')check76=k==='ask76'
 if(k==='yes76'&&check76&&focus76===v){
 check76=false
 const {a}=rows76(mixID).find(x=>x.x.id===v)
 await send73('buy',{id:v,k:1,lots:1,style76:mixID,r:planOf(a,mixID).r,day:data.date})
 screen='cloud73';focus76='';msg='已預約 '+v+'，等明早確認後再算股數。'
 }
}


let panel78='today',stars78=[],step78=0,scene78=0
const key78='twbox-star78'
const icons78={
 star:'<path d="m12 3 2.9 5.9 6.6.9-4.8 4.7 1.2 6.5-5.9-3.1L6.1 21l1.2-6.5-4.8-4.7 6.6-.9Z"/>',
 book:'<path d="M5 4h13v16H5a2 2 0 0 1 0-4h13M3 18V6q0-2 2-2M8 8h6M8 11h4"/>',
 search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
 compass:'<circle cx="12" cy="12" r="9"/><path d="m16 8-2.5 5.5L8 16l2.5-5.5Z"/>',
 play:'<path d="M8 5v14l11-7Z" fill="currentColor"/>',
 filter:'<path d="M3 6h12m4 0h2M3 12h3m4 0h11M3 18h9m4 0h5"/><circle cx="17" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="14" cy="18" r="2"/>'
}
const ic78=(k,fill=false)=>'<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="'+(fill?'currentColor':'none')+'" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+icons78[k]+'</svg>'
function getStars78(){
 try{
 const a=JSON.parse(localStorage.getItem(key78)||'[]')
 return Array.isArray(a)?a.filter(x=>typeof x?.name==='string'&&typeof x.id==='string'&&/^\d{4}$/.test(x.id)).slice(0,80):[]
 }catch{return []}
}
const has78=id=>stars78.some(a=>a.id===id)
function star78(x,wide=false){
 const on=has78(x.id),s=on?'移出自選':'加入自選'
 return '<button type="button" data-b72="pin78" data-i72="'+x.id+'" aria-label="'+s+' '+esc(x.name).replaceAll('"','&quot;')+'" aria-pressed="'+on+'" class="star78 '+(wide?'wide78':'')+'">'+ic78('star',on)+(wide?(on?'已加入自選':'加入自選'):'')+'</button>'
}
function toggle78(id){
 const a=getStars78(),x=data.lists.flat().find(z=>z.id===id)
 if(a.some(y=>y.id===id))stars78=a.filter(y=>y.id!==id)
 else{
 if(!x)return
 if(a.length>=80)throw Error('自選最多 80 檔，請先移除不再追蹤的股票。')
 stars78=[{id,name:x.name},...a]
 }
 try{localStorage.setItem(key78,JSON.stringify(stars78))}
 catch{stars78=a;throw Error('這台裝置無法儲存自選，請檢查瀏覽器的儲存設定。')}
}
const aliases78=['放量創新高','回檔後回升','漲贏大盤','小步上漲','量縮後回升','整理後起漲','大盤跌、它漲','跌深反彈','回到前高再漲','連續放量上漲']
function tile78(y){
 const a=sample74(y),ok=a&&a[0]>=15&&!a[5],good=remote73?.day===data.date&&remote73.picks.some(z=>z.id===y.id&&(z.valid&1<<y.k))
 const hint=ok?'過去 '+a[0]+' 筆，'+a[1]+' 筆賺錢':a?.[5]?'歷史資料有缺口':a?'案例少，先看看':'暫無盤中紀錄'
 return '<div class="watch78">'+button('pick','<span class="title78"><strong>'+esc(y.name)+'</strong><small>'+y.id+'　'+f(y.price)+' 元</small></span><span class="mini78">'+chart(y.close,88,38,y.close.at(-1)>=y.close[0]?'#bd4a42':'#0c786c')+'</span><span class="why78"><em>'+aliases78[y.k]+'</em><small>'+hint+'</small></span><span class="foot78">'+(good?'通過兩項檢查':'只供觀察')+'<b>看原因和賺賠 ›</b></span>',y.k+'-'+y.id,'item78')+star78(y)+'</div>'
}
function list78(){
 const fav=panel78==='star',a=rows().filter(x=>!fav||has78(x.id)),ids=new Set(data.lists.flat().map(x=>x.id))
 const out=fav?stars78.filter(x=>!ids.has(x.id)&&(!query||(x.name+x.id).toLowerCase().includes(query.toLowerCase()))):[]
 let h='<div class="caption78"><b>'+(fav?'本期也入選':'盤後觀察')+' '+a.length+' 檔</b><small>近 20 天走勢</small></div>'
 if(!a.length&&!out.length){
 if(fav&&!stars78.length)return '<div class="blank78">'+ic78('star')+'<b>還沒收藏股票</b>'+note('點股票旁的星號，下次就能從這裡找到。自選只保存在這台裝置。')+button('panel78','去看觀察名單','today','primary72')+'</div>'
 if(!query&&filter<0&&!fav)return h+note('這個範圍沒有符合的股票，可以先用假設價格試算。')+button('teach78','試算買一張的賺賠','','ghost72')
 return h+note(query?'在這份名單找不到。請換個名稱或代號，或清除篩選。':'今天沒有符合的股票，保留現金也可以。')+button('reset78','回到全部觀察股','','ghost72')
 }
 h+=a.slice(0,limit).map(tile78).join('')
 if(a.length>limit)h+=button('more','再看 5 檔','','more72')
 if(out.length)h+='<h3>這次沒入選</h3>'+note('仍保留在自選，不代表今天符合條件。')+out.map(y=>'<div class="inactive78"><b>'+esc(y.name)+' '+y.id+'</b>'+star78(y)+'</div>').join('')
 return h
}
function desk78(){
 const z=remote73
 return button('back','‹ 回首頁','','back72')+'<h2>我的練習</h2>'+note('兩種練習分開記錄，不會真的買賣股票。')+
 '<section class="mode78"><b>手機裡的練習</b>'+note('看收盤有沒有達到條件，更新行情後回來看結果。不會發通知。')+button('book','查看本機練習（'+saved.length+'）','','primary72')+'</section>'+
 '<section class="mode78"><b>雲端幫我看盤</b>'+note(z?'已預約 '+z.pending.length+' 檔　持有 '+z.items.length+' 檔　已賣 '+z.sales.length+' 筆。'+(z.paired?'手機通知已登記。':'手機通知尚未登記。'):'預約後由雲端看盤。查看持股、取消預約或設定手機通知。')+button('cloud73','查看雲端練習與通知','','ghost72')+'</section>'+button('teach78','第一次使用？帶我練一次','','quiet72')
}
function homeView(){
 const r=report74(),z=remote73,g=r&&z.picks.filter(x=>x.valid).length,fav=panel78==='star',tools=panel78==='tools',live=z&&z.items.length+z.pending.length
 const title=r?(g?'有 '+g+' 檔通過檢查':'先觀察，不急著買'):cfg.unlocked?'先看看今天的走勢':'先用模擬金練習'
 let h='<div class="top78"><small>盤後選股　'+when(data.date)+'</small>'+button('desk78',ic78('book')+'我的練習'+(live?' · '+live:''),'','desk78')+'</div>'
 if(!tools&&!fav)h+='<div class="hero78"><div class="art78" aria-hidden="true"><svg viewBox="0 0 100 90" fill="none"><path d="M1 74L22 58 39 66 58 38 72 47 93 15" stroke="#8ce2d8" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round"/><path d="M81 15H93V27" stroke="#ffdc95" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><path d="M23 75V70M40 80V76M58 76V52M74 74V58M91 71V40" stroke="#b6efe3" opacity=".38" stroke-width="7" stroke-linecap="round"/></svg></div><h2>'+title+'</h2><p>'+(r?(g?'先了解風險，再決定要不要練習。':'這次沒有股票通過全部檢查。'):cfg.unlocked?'完整檢查須等雲端資料同步。':'開通前也能試算，不會真的下單。')+'</p>'+button('teach78',ic78('play')+'帶我練一次','','teach78')+'</div>'
 h+='<div class="tabs78">'+[['today','觀察名單'],['star','我的自選'+(stars78.length?' '+stars78.length:'')],['tools','選股方法']].map(([v,l])=>button('panel78',l,v,panel78===v?'here78':'')).join('')+'</div>'
 if(cfg.mode==='custom')h+=note('目前只從指定的 '+cfg.count+' 檔股票挑選。')
 if(config.lag||config.delay)h+=note('行情可能延遲，請核對上方日期。')
 if(tools)return h+'<h3>想怎麼練習？</h3>'+note('想少買一點，選零股。想看不同月份開始的賺賠，選緩漲股。')+launch77()+launch76()+launch75()+button('methods74','<span><strong>比較 10 種選股法</strong><small>看看之前有幾次賺錢、最多跌多少</small></span><b>›</b>','','study74')+help74()
 if(fav)h+=note('星號只存在這台裝置。取消星號不會取消任何模擬預約。')
 h+='<div class="find78">'+ic78('search')+'<input data-q72 aria-label="搜尋候選股" placeholder="搜尋這份名單的名稱或代號" value="'+esc(query).replaceAll('"','&quot;')+'" type="search">'+(fav?'':button('filters78',ic78('filter')+'篩選','','filter78'))+'</div>'
 if(!fav&&(showFilter78||filter>=0))h+=select('filter','選一種走勢',[[-1,'全部走勢'],...names.map((s,i)=>[i,aliases78[i]+'　'+data.counts[i]+' 檔'])],filter)+(filter>=0?note(intro[filter])+button('learn74','比較 '+names[filter]+' 的賣法 ›',filter,'ghost72')+button('reset78','清除篩選','','quiet72'):'')
 if(chosen74>=0&&filter===learn74)h+=note('試算已帶入 '+desc74(rules74[chosen74])+'。')
 return h+'<div id="rows72">'+list78()+'</div>'+button('refresh','更新行情','','ghost72')+'<details><summary>股票怎麼排？數字怎麼看？</summary>'+note('先看個股過去的練習是否達標，再看樣本和賺錢比例。每檔只列一次。個股過關需至少 15 筆、六成賺錢、平均與最近 5 筆平均都為正且沒有標記資料缺口。')+note('全部檢查還要通過整個選股方法的績效和風險門檻。以前賺錢的次數，不代表下次會賺。')+'</details>'+help74()
}
let showFilter78=false
function scenario78(x,s){
 const [sl,tp]=x.r,changes=[-sl,0,tp,-Math.max(10,sl+3)],c=changes[s],sell=x.price*(1+c/100),q=x.lots*1000
 const fee=v=>Math.max(20,v*.001425*.6125)+v*.0005,buy=x.price*q,bill=buy+fee(buy),net=sell*q*.997-fee(sell*q)-bill
 return '<div class="amount78"><small>預計花費 · 含買入費用</small><b>'+money(bill)+' 元</b><span>'+f(x.price)+' 元 × '+money(q)+' 股</span></div>'+
 '<h3>如果賣出時股價…</h3><div class="situations78">'+['跌 '+sl+'%','沒漲跌','漲 '+tp+'%','急跌 '+Math.abs(changes[3])+'%'].map((a,i)=>button('scene78',a,i,i===s?'here78':'')).join('')+'</div>'+
 '<div class="math78" aria-live="polite">'+'<div class="pnl78 '+up(net)+'">'+(net<0?'約賠 ':'約賺 ')+money(Math.abs(net))+' 元</div>'+line('假設賣價',f(sell)+' 元')+line('買賣成本與稅約',money(bill-buy+fee(sell*q)+sell*q*.003)+' 元')+'</div>'+
 note(['這是設定的停損價。跌到這裡會準備賣，實際可能賣得更低。','價格沒變，仍要付買賣費用和稅。','這是設定的停利價。漲到這裡會準備賣，實際價格可能不同。','如果隔天一開盤就跌過停損價，可能比原先想的賠得更多。'][s])
}
function lesson78(){
 const x=detail,k=x.k,a=sample74(x),[sl,tp,d]=x.r
 let h=button('prev78',step78?'‹ 上一步':'‹ 回觀察名單','','back72')+'<div class="prog78">'+['看原因','算賺賠','選練習'].map((s,i)=>'<span class="'+(i<=step78?'done78':'')+'">'+(i+1)+'　'+s+'</span>').join('')+'</div>'
 h+='<div class="heading72"><h2>'+esc(x.name)+' <small>'+x.id+'</small></h2>'+star78(x,true)+'</div>'
 if(!step78){
 h+=note('用名單中的一檔當例子。這只是練習，不代表適合買進。')+chart(x.close,300,80,'#08796d')+line('近 20 天走勢 · 收盤',f(x.price)+' 元')+'<h3>為什麼會看到這檔？</h3>'+note(names[k]+'。'+why[k])+note(example[k])+'<div class="warn72">'+caution[k]+'</div>'
 if(a&&a[0]&&!a[5])h+=note('這種選股法過去按原設定模擬 '+a[0]+' 筆，有 '+a[1]+' 筆賺錢。'+(a[0]<15?'案例還少。':'')+'未來不一定相同。')
 return h+button('next78','下一步，算 '+x.lots+' 張會賺賠多少','','primary72')+button('other78','換一檔當例子','','quiet72')
 }
 if(step78===1)return h+scenario78(x,scene78)+note('一張是 1,000 股。用收盤價當買價，已算入手續費、交易稅和買賣價差。這裡只做試算，沒有預約。')+button('next78','下一步，選擇怎麼練','','primary72')
 return h+note('下個交易日開盤試買 '+x.lots+' 張。下方用收盤價估算，買進後依模擬買價重算。')+line('跌 '+sl+'% 準備賣出',f(x.price*(1-sl/100))+' 元')+line('漲 '+tp+'% 準備賣出',f(x.price*(1+tp/100))+' 元')+line('最多持有',d+' 個交易日')+
 '<section class="mode78"><b>先用手機記一筆</b>'+note('只在收盤時檢查，隔天才試賣。儲存在這台裝置，從「我的練習」回來看。')+button('save','儲存這筆本機練習','','primary72')+'</section>'+
 '<section class="mode78"><b>想讓雲端幫忙盯盤？</b>'+(cfg.unlocked?note('盤中就能試賣，可能當天買賣。下一頁確認後才會預約。')+button('review78','查看雲端預約內容','','ghost72'):note('需先用原本的專屬連結開通。手機練習可以直接使用。'))+'</section>'+button('back','先不買，回觀察名單','','quiet72')
}
async function act78(k,v){
 if(k==='panel78'||k==='reset78'){panel78=k==='panel78'?v:'today';filter=-1;limit=5;query='';chosen74=-1;showFilter78=false;screen='list';return}
 if(k==='filters78'){if(filter>=0){showFilter78=false;filter=-1;chosen74=-1;limit=5}else showFilter78=!showFilter78;return}
 if(k==='desk78'){screen='desk78';return}
 if(k==='pin78'){toggle78(v);return}
 if(k==='teach78'||k==='guide78'||k==='other78'){
 const pool=rows().filter(a=>panel78!=='star'||has78(a.id))
 const a=k==='guide78'?detail:k==='other78'?pool[(pool.findIndex(y=>y.id===detail.id)+1)%pool.length]:pool[0]
 if(!a){scene78=1;screen='example78';return}
 await pick(a.k,a.id,k==='guide78'?a.r:chosen74>=0&&a.k===learn74?rules74[chosen74]:setup74(a.k)||a.r,k==='guide78'?a.lots:1)
 step78=0;scene78=0;screen='lesson78';tab=0;open73='';back73=false;return
 }
 if(k==='next78')step78=Math.min(2,step78+1)
 if(k==='prev78'){if(step78)step78--;else screen='list'}
 if(k==='scene78')scene78=+v
 if(k==='review78'){screen='detail';tab=0;open73=cfg.unlocked?detail.id:'';if(!cfg.unlocked)msg='先用原本的專屬連結開通雲端功能。'}
}


function sampleLesson78(s){
 return '<div class="hero78"><h2>先試算一筆</h2><p>假設每股 50 元。點選漲跌幅度，看看會賺或賠多少。</p></div><h3>教學範例 · 非實際行情</h3>'+scenario78({r:[5,10],price:50,lots:1},s)+note('假設跌 5% 就想賣，漲 10% 就想收下獲利。試算包含手續費、稅和預估成交價差。不會存入帳本或預約買進。')
}
function demo78(s=1,focus=false){
 if(ready)return
 host.innerHTML=sampleLesson78(s)
 if(focus)host.querySelector('.amount78')?.scrollIntoView({block:'start'})
}

 function compareView74(){
 const z=report74()
 let h=button('back','‹ 回新手選股','','back72')+'<h2>哪種方法比較適合我？</h2>'
 if(!z)return h+note('需要已開通的完整歷史，並且手機和雲端的日期要相同。')+button('cloud73','查看雲端狀態','','primary72')
 h+=note('先用 2023–24 年挑賣法，再看 2025–26 年的表現。每組從 100 萬元開始，最多 3 檔，每檔 1 張。')+
 group('rank74',['少跌一點','多賺一點','常常賺'],['dd','ret','win'].indexOf(sort74))
 const list=z.methods.slice().sort((a,b)=>(a.test[sort74]-b.test[sort74])*(sort74==='dd'?1:-1))
 h+=line('同期大盤漲跌',gain(list[0].test.bench))+note('最大跌幅是帳戶從高點跌到低點的比例，越小越好。以每天收盤的帳戶價值計算。點方法可比較 7 種賣法。')
 for(const x of list){
 const t=x.test
 h+=button('learn74','<span class="name74"><b>'+names[x.k]+'</b><small>'+t.n+' 筆　›</small></span>'+points74(t.win,t.ret,t.dd)+'<span class="scale74"><i style="width:'+Math.min(100,t.dd)+'%"></i></span>',x.k,'method74')
 }
 return h+help74()
 }
 function methodView74(){
 const k=learn74,m=meta74(k)
 if(!m)return compareView74()
 const i=chosen74<0?m.r:chosen74,v=m.grid[i],r=rules74[i],t=m.test
 let h=button('methods74','‹ 比較其他方法','','back72')+'<h2>'+names[k]+'</h2>'+note(intro[k])+'<div class="example74">'+example[k]+'</div>'+note(why[k]+' '+caution[k])
 h+=select('exit74','換個賣法看差別',rules74.map((r,j)=>[j,(j===m.r?'研究組 · ':'')+r[0]+'% 停損 / '+r[1]+'% 停利 / '+r[2]+' 天']),i)
 h+='<h3>2025–26 年 · '+v[1]+' 筆</h3>'+points74(v[2],v[3],v[4])+line('同期間大盤',gain(t.bench))
 const scale=Math.max(1,...m.grid.map(x=>Math.abs(x[3])))
 h+='<div class="bars74">'+m.grid.map(([j,n,w,ret,dd])=>button('exit74','<span>'+rules74[j].join(' / ')+'</span><span class="track74"><i style="width:'+Math.abs(ret)*49/scale+'%;'+(ret<0?'right:50%;background:#08786e':'left:50%;background:#bf493c')+'"></i></span><b>'+gain(ret)+'</b>',j,j===i?'active74':'')).join('')+'</div>'+note('左邊依序是停損 %、停利 %、天數。中線為零，往左是賠、往右是賺。點橫條可切換。')
 h+=data.counts[k]?button('use74','用這個賣法試算 '+data.counts[k]+' 檔 ›',k,'primary72')+note('只帶入買賣試算，不會自動買進。個股分 K 統計固定使用研究組。'):button('methods74','這次沒有符合的股票，換個方法 ›','','primary72')
 h+='<h3>研究組的額外檢查</h3>'+note(desc74(rules74[m.r])+'。下列數字只代表這組設定。')+line('後段只挑歷史過關股',m.filtered.n?gain(m.filtered.ret)+' / '+m.filtered.n+' 筆':'沒有成交')+line('後段拿掉三筆最大獲利',gain(t.without3))+line('後段相近持股比例的大盤',gain(t.match))+line('全期用分 K 出場',gain(m.all.ret))+line('全期改用收盤判斷',gain(m.close))+line('全期多等一根分 K',gain(m.delay))+line('全期滑價增為三倍',gain(m.stress))+line('不同月份開始，贏大盤',m.starts.win+' / '+m.starts.n+' 次')
 return h+note('每次從不同月份開始，跑 242 個交易日。時間有重疊。先按成交金額排隊，沒買到不補位。這是歷史比較，未來不一定一樣。')+help74()
 }
 function stock74(x){
 const a=sample74(x),r=setup74(x.k),same=String(r)===String(x.r)&&x.lots===1
 if(!a)return note('目前沒有可用的個股分 K 統計，請先觀察。')
 return '<div class="heading72"><b>個股分 K · '+a[0]+' 筆</b><small>'+badge74(x)+'</small></div><div class="stats72">'+tag('賺錢比例',a[0]<15?'樣本少':p(ratio74(a)))+tag('平均每筆',gain(a[2]))+tag('最差一筆',gain(a[3]))+'</div>'+note(a[0]+' 筆中賺 '+a[1]+' 筆。研究組每次 1 張，'+desc74(r)+'。'+(same?'':'目前設定已改，以上分 K 統計不跟著變。'))+button('learn74','看 7 種賣法的比較 ›',x.k,'quiet72')
 }


 function detailsView(){
 const x=detail,k=x.k,r=x.r,l=x.lots,entry=x.price,[sl,tp,days]=r,stop=entry*(1-sl/100),take=entry*(1+tp/100)
 const fee=v=>Math.max(20,v*.001425*.6125)+v*.0005,qty=l*1000,bill=entry*qty+fee(entry*qty),net=px=>px*qty*.997-fee(px*qty)-bill
 const changed=x.lots!==1||x.r.some((v,i)=>v!==setup74(k)[i])
 let h=button(back73?'cloud73':'back',back73?'‹ 回雲端練習':'‹ 回候選清單','','back72')+'<div class="heading72"><h2>'+esc(x.name)+' <small>'+x.id+'</small></h2>'+button('chart','技術線圖 ›','','ghost72')+'</div><div class="name72">'+names[k]+' · '+when(data.date)+' 收盤 '+f(x.price)+' 元 <span class="'+up(x.change)+'">'+gain(x.change)+'</span></div>'+
 '<div class="choices72">'+star78(x,true)+button('guide78','用這檔練一次','','ghost72')+'</div>'+note(why[k])+'<details><summary>之前有幾次賺錢？</summary>'+stock74(x)+'</details>'+ 
 group('tab',['買賣試算','入選原因','收盤案例'],tab)
 if(!tab){
 h+='<h3>如果買了，何時出場？</h3>'+
 '<div class="levels72"><div>跌 '+sl+'% 停損<b>'+f(stop)+' 元</b><span>估計 '+cash(net(stop))+'</span></div><div>漲 '+tp+'% 停利<b>'+f(take)+' 元</b><span>估計 '+cash(net(take))+'</span></div></div>'+
 note('一張是 1,000 股。先用收盤價估算，模擬買進後按買價重新計算。')+
 '<div class="choices72">'+nice('lots','試買',[1,2,3,5,10])+nice('days','最多持有',[5,10,15,20,30])+'</div>'+
 '<div class="choices72">'+nice('sl','跌多少停損',[2,3,4,5,6,8,10])+nice('tp','漲多少停利',[4,5,6,8,10,12,15,20])+'</div>'+
 line('買進 '+money(qty)+' 股，含費用約',money(bill)+' 元')+
 line('如果開低 8% 就賣出',cash(net(entry*.92)))+
 (k===1?button('hold75','不想當天賣？看隔日練習 ›','','ghost72'):'')+note('一般雲端練習可能當天買賣。預約前還會請你確認。')+entry73(x)+'<details><summary>只在手機練習，收盤再看</summary>'+note('收盤跌到停損線、漲到停利線，或持滿 '+days+' 個交易日，下一個可成交開盤才試賣。如果跳空下跌，可能賠得更多。')+
 (changed?button('default','還原這個方法的預設值','','ghost72'):'')+button('save',saved.some(y=>y.id===x.id&&y.day===data.date&&y.k===k&&y.lots===l&&String(y.r)===String(r))?'查看這筆練習 ›':'開始模擬買進 '+l+' 張','','primary72')+
 note('本次入選 · '+intro[k]+' 每筆都是獨立試算，存在這個瀏覽器。行情更新後回「我的練習」看結果，不會動用帳戶資金或真實下單。')+'</details>'+
 '<details><summary>想用原本的練習帳戶？</summary>'+note('可用現金約 '+money(plan?.paper?.available||0)+' 元。這裡只會帶入買單，還要自己確認。原帳戶不會自動套用這兩條出場線。')+button('ticket','帶到練習帳戶確認','','ghost72')+'</details>'
 }else if(tab===1){
 h+='<h3>'+names[k]+'怎麼判斷？</h3>'+chart(x.close)+note('近 20 天股價，由左到右。'+intro[k])+
 line('今天收盤',f(x.price)+' 元')+line('前 20 天日均成交',money(x.avr)+' 張')+
 [line('過去 20 天最高價',f(x.high)+' 元')+line('今天的量是平常的',f(x.ratio)+' 倍'),line('近 5 天平均價',f(x.ma5)+' 元')+line('近 20 天平均價',f(x.ma)+' 元'),line('比大盤多漲',num(x.rs,1)+' 個百分點')+line('今天的量是平常的',f(x.ratio)+' 倍'),line('日均漲跌幅度',f(x.vol)+'%')+line('近 20 天平均價',f(x.ma)+' 元')].concat(Array(6).fill(line('今日量是平常的',f(x.ratio)+' 倍')+line('近 20 天均價',f(x.ma)+' 元')))[k]+
 '<h3>原理</h3>'+note(why[k]+' '+example[k])+'<div class="warn72"><b>要小心</b>　'+caution[k]+'</div>'+button('tab','看看賺錢和賠錢的案例 ›',2,'primary72')
 }else{
 let t=x.trades[pos];h+='<h3>收盤判斷 · 獨立對照</h3>'+note('這裡改用收盤判斷，隔天開盤試賣。按目前設定重算，共 '+x.n+' 筆，勝率 '+p(x.win)+'。與分 K 結果分開看。')
 h+=line('碰停利線 / 碰停損線',x.good+' / '+x.bad+' 次')+line('到期才賣',x.expired+' 次')+line('最近 5 筆內平均',gain(x.last))+
 line('較早交易勝率',p(x.early[1])+'（'+x.early[0]+' 筆）')+line('近約兩年勝率',p(x.late[1])+'（'+x.late[0]+' 筆）')+
 note('分期比較略過跨界的交易。'+x.skip+' 次未買到，'+x.unknown+' 次未結算。停利線觸發後仍可能低價賣出。')
 if(t){
 h+='<div class="choices72">'+[true,false].map((yes,i)=>{let j=x.trades.findIndex(r=>(r.net>0)===yes);return j<0?note('沒有這類案例'):button('case',i?'最近沒賺的':'最近賺錢的',j,'ghost72')}).join('')+'</div>'+
 select('case','挑一筆看經過',x.trades.map((v,i)=>[i,when(v.entry)+'　'+gain(v.ret)+' · '+v.why]),pos)+
 '<div class="plot72">'+chart([0,...t.line.map(z=>z[1])],310,132,'#006c72',[-sl,0,tp])+note('從買進到賣出，虛線由上到下是停利、買價、停損。')+'</div>'+
 line(when(t.entry)+' 開盤買',f(t.open)+' 元')+line(when(t.trigger)+' 收盤',t.why)+line(when(t.exit)+' 開盤賣',f(t.last)+' 元')+line('扣費後損益',cash(t.net)+' · '+gain(t.ret))
 }else h+=note('沒有完整的歷史案例。')
 h+=button('tab','回到買賣試算',0,'primary72')
 }
 return h+'<details><summary>收盤案例的規則和費用</summary>'+note('用收盤訊號、次日開盤買進。進場當天算第 1 天。還原價格計算，整張買賣，盤中碰線不算。接近漲停不追，接近跌停可能延後賣。每次只算一筆，上一筆賣出前不重複買。資料不足完整持有期的近期訊號不計入統計。')+note('買賣滑價各 0.05%，手續費 0.1425% 打 6.125 折，每次最低 20 元，賣出稅 0.3%。沒有完整委託簿，無法保證成交。勝率和平均報酬均扣費。')+'</details>'
 }
 function bookView(){
 let h=button('back','‹ 回候選清單','','back72')+'<h2>我的模擬練習</h2>'+note('每筆獨立試算，行情到 '+when(data.date)+'。每天更新後，重新開啟這裡就能看到進度。只存這台裝置，不會通知或真的下單。')
 if(!saved.length)return h+note('還沒有練習。回首頁按「帶我練一次」，最後選擇儲存到手機。')+button('back','去看候選股','','primary72')
 return h+book.map((x,i)=>{
 const y=saved[i],[sl,tp,days]=y.r
 let est=data.lists[y.k].find(item=>item.id===y.id)?.price
 return '<article class="rec72"><div class="heading72"><b>'+esc(y.name)+' '+y.id+'</b><small>'+esc(x.state)+'</small></div>'+note(when(y.day)+' 訊號 · '+names[y.k]+' · '+y.lots+' 張')+
 (x.pending&&est?line('估計停損 / 停利',f(est*(1-sl/100))+' / '+f(est*(1+tp/100))+' 元'):'')+(x.entry?line(when(x.entry)+' 模擬買進',f(x.open)+' 元')+line(when(x.mark)+(x.done?' 模擬賣出':' 收盤'),f(x.last)+' 元')+(x.trigger?line(when(x.trigger)+' 符合條件',x.why):'')+
 '<div class="levels72"><div>停損線<b>'+f(x.basis*(1-sl/100))+' 元</b></div><div>停利線<b>'+f(x.basis*(1+tp/100))+' 元</b></div></div>'+line(x.done?'已結算':'現在賣出估計',cash(x.net)+' · '+gain(x.ret))+
 (x.line.length?chart([0,...x.line.map(v=>v[1])],310,105,'#067a71',[-sl,0,tp]):''):'')+
 note('收盤跌 '+sl+'% 停損，漲 '+tp+'% 停利，最多 '+days+' 天。'+(x.pending?'買進開盤價還沒出來，先用最近收盤估算，成交後才確定出場線。':x.entry?'出場線按還原價格調整，觸發後等下一個可成交開盤。':''))+
 (confirm===i?'<div class="choices72">'+button('remove','確認移除',i,'ghost72')+button('cancel','保留練習',i,'ghost72')+'</div>':button('confirm','移除這筆練習',i,'quiet72'))+'</article>'
 }).join('')
 }
 function render(top=false){
 host.classList.toggle('opened72',screen!=='list')
 host.innerHTML=(msg?'<div class="warn72">'+esc(msg)+'</div>':'')+(data?(screen==='example78'?button('back','‹ 回首頁','','back72')+sampleLesson78(scene78):screen==='desk78'?desk78():screen==='lesson78'?lesson78():screen==='mix76'?view76():screen==='hold75'?view75():screen==='compare74'?compareView74():screen==='method74'?methodView74():screen==='cloud73'?cloudView73():screen==='list'?homeView():screen==='book'?bookView():detailsView()):'<div class="wait72">正在整理最新收盤和歷史案例…</div>')+(recovery?button('retry','重試','','ghost72'):'')
 if(top&&current==='home')host.scrollIntoView({block:'start'})
 if(current==='home'&&screen==='lesson78'&&step78===1)host.querySelector('.pnl78')?.scrollIntoView({block:'nearest'})
 if(current==='home'&&screen==='example78'&&!top)host.querySelector('.amount78')?.scrollIntoView({block:'start'})
 if(current==='home'&&((screen==='detail'&&open73)||(screen==='mix76'&&check76)||(screen==='hold75'&&confirm75)))host.querySelector('.bell73')?.scrollIntoView({block:'center'})
 }
 async function call(args,route='begin72'){
 for(let i=0;i<80;i++){
 if(!busy&&!pending.size)try{return await api(route,args)}catch(e){if(!e.message.includes('處理中'))throw e}
 await new Promise(done=>setTimeout(done,180))
 }
 throw Error('行情仍在載入，稍後請再試。')
 }
 function storageKey(){return key+'-'+cfg.mode}
 function read(){
 try{let a=JSON.parse(localStorage.getItem(storageKey())||'[]')
 return Array.isArray(a)?a.filter(y=>/^\d{4}$/.test(y?.id)&&Number.isInteger(y.day)&&Number.isInteger(y.k)&&names[y.k]&&Number.isInteger(y.lots)&&y.lots>=1&&y.lots<=99&&Array.isArray(y.r)&&y.r.length===3&&y.r.every(n=>Number.isInteger(n)&&n>0&&n<=60)).slice(0,50):[]}catch{return []}
 }
 function store(a){
 try{localStorage.setItem(storageKey(),JSON.stringify(a));saved=a}catch{throw Error('瀏覽器無法保留練習，請確認儲存空間與隱私設定。')}
 }
 async function openBook(){
 const local=read(),states=[]
 for(let x of local)states.push(await call({track:x}))
 saved=local;book=states;screen='book';confirm=-1
 }
 async function pick(k,id,r,lots){
 let x=await call({id,k,r,lots})
 detail=x;pos=0;screen='detail'
 }
 async function action(k,v){
 if(working)return
 if(k==='refresh'){load(chosen||home,true);return}
 if(k==='retry'){cfg=null;init();return}
 if(!data)return
 if(k==='chart'){if(!busy)jumpChart(detail.id,data.date);return}
 if(k==='ticket'){if(!busy)ticket(detail.id,detail.lots,1);return}
 working=true;msg='';let top=false
 try{
 if(k.endsWith('78')){
 top=['desk78','teach78','guide78','next78','prev78','panel78','other78','reset78','review78'].includes(k)
 await act78(k,v)
 return
 }
 if(k.endsWith('76')){
 top=['steady76','mix76','stock76','list76','yes76'].includes(k)
 if(k==='yes76')host.setAttribute('aria-busy','true')
 await mixAction76(k,v);return
 }
 if(k.endsWith('75')){
  top=['hold75','return75','stock75','send75'].includes(k)
  if(k==='send75')host.setAttribute('aria-busy','true')
  await act75(k,v);return
 }
 if(k.endsWith('73')){
 top=['buy73','cloud73'].includes(k)
 if(!['order73','dismiss73','sync73','settings73'].includes(k))host.setAttribute('aria-busy','true')
 await guideAction73(k,v)
 return
 }
 open73=''
 if(k==='filter'){filter=+v;limit=5;query='';chosen74=-1}
 if(k==='methods74'){screen='compare74';if(!report74()&&cfg.unlocked)await send73();top=true}
 if(k==='rank74')sort74=['dd','ret','win'][+v]
 if(k==='learn74'){learn74=+v;chosen74=-1;screen='method74';top=true}
 if(k==='exit74')chosen74=+v
 if(k==='use74'){panel78='today';showFilter78=true;filter=+v;query='';limit=5;screen='list';top=true}
 if(k==='more'){limit+=5}
 if(k==='back'){if(screen==='cloud73'||screen==='book'){panel78='today';filter=-1;query='';showFilter78=false}screen='list';saved=read();top=true}
 if(k==='tab'){tab=+v}
 if(k==='case'){pos=+v}
 if(k==='inbox'||k==='book'){await openBook();top=true}
 if(k==='confirm')confirm=+v
 if(k==='cancel')confirm=-1
 if(k==='remove'&&confirm===+v){
 const current=read()
 if(JSON.stringify(current)!==JSON.stringify(saved))throw Error('另一個分頁已更新，請回清單後重開練習。')
 store(saved.filter((_,i)=>i!==confirm));await openBook()
 }
 if(k==='pick'){open73='';back73=screen==='cloud73';
 const [m,id]=v.split('-'),row=data.lists[+m].find(x=>x.id===id)
 await pick(+m,id,chosen74>=0&&+m===learn74?rules74[chosen74]:setup74(+m),1);tab=0;top=true
 }
 if(['sl','tp','days','lots','default'].includes(k)){
 let {id,k:m,r,lots}=detail,arr=r.slice()
 if(k==='default'){arr=setup74(m);lots=1}
 else if(k==='lots')lots=+v
 else arr[{sl:0,tp:1,days:2}[k]]=+v
 await pick(m,id,arr,lots)
 }
 if(k==='save'){if(screen==='lesson78')msg='已儲存本機練習，等下個交易日更新後回來看。'
 const {id,name,k,r,lots}=detail,a=read()
 if(!a.some(x=>x.id===id&&x.k===k&&x.lots===lots&&x.day===data.date&&String(x.r)===String(r))){
 if(a.length>=50)throw Error('已有 50 筆練習，請先移除不需要的紀錄。')
 store([{id,name,k,r,lots,day:data.date},...a])
 }
 await openBook();top=true
 }
 }catch(e){msg=e.message;top=true}
 finally{host.removeAttribute('aria-busy');working=false;render(top)}
 }
 host.onclick=e=>{let b=e.target.closest('[data-b72]');if(!ready&&b?.dataset.b72==='scene78'){demo78(+b.dataset.i72,true);return}if(b)action(b.dataset.b72,b.dataset.i72)}
 host.onchange=e=>{if(e.target.dataset.s72)action(e.target.dataset.s72,e.target.value)}
 host.oninput=e=>{if(e.target.hasAttribute('data-q72')){query=e.target.value.trim();limit=5;host.querySelector('#rows72').innerHTML=list78()}}
 async function init(){
 if(!ready||!config||current!=='home'||cfg===config)return
 const which=++seq72,was=screen==='book',cloudWas=screen==='cloud73'
 cfg=config;remote73=null;chosen74=-1;working=true;data=null;msg='';recovery=false;render()
 try{
 let x=await call({})
 if(which!==seq72||cfg!==config)return
 data=x;saved=read();stars78=getStars78();panel78='today';showFilter78=false;screen='list';filter=-1;limit=5;query=''
 open73=''
 if(via77){via77=false;await mixAction76('steady76')}else if(via76){via76=false;await mixAction76('mix76')}else if(direct75){direct75=false;await act75('hold75')}else if(via73||cloudWas){via73=false;screen='cloud73';if(cfg.unlocked)await send73()}
 else if(was)await openBook()
 else if(cfg.unlocked){call({action:'state'},'guide73').then(z=>{
  if(which===seq72&&z.picks&&z.items&&!remote73){
   remote73=z;if(working||screen!=='list')return;if(!host.querySelector('input:focus,select:focus'))render();else{const n=host.querySelector('#rows72');if(n)n.innerHTML=list78()}
  }
 }).catch(()=>{})}
 }catch(e){if(which===seq72){msg=e.message;recovery=!data}}
 finally{if(which===seq72){working=false;render()}}
 }
 init.demo=demo78
 return init
})()


boot()

function similar41(){
 const extra=['均線轉強','靠近前高','跌時抗跌','穩步上行']
 const goals=['最常賺','跌得最少','累積賺最多']
 function features(I,t,m){
 const curve=Array.from({length:61},(_,i)=>100*(I[t-60+i]/I[t-60]-1))
 let variance=0,peak=0,dd=0
 for(let j=t-19;j<=t;j++)variance+=(100*(I[j]/I[j-1]-1))**2
 for(let j=t-59;j<=t;j++){peak=Math.max(peak,I[j]);dd=Math.max(dd,100*(1-I[j]/peak))}
 const gap=100*(I[t]/m.ma60-1),vol=Math.sqrt(variance/20),rise=curve[60]
 const phase=m.change<=0?(gap>0?'高位整理':'走勢偏弱'):gap<=0?'低位反彈':m.prev<=m.old?'重新站穩':m.change>=8?'短線急漲':m.wide<50?'少數撐盤':dd>=6?'震盪走高':'平穩走高'
 return {date:m.date,kind:m.kind,wide:m.wide,change:m.change,curve,gap,vol,rise,dd,phase}
 }
 function dist(a,b){
 let shape=0
 for(let j=5;j<=60;j+=5)shape+=((a.curve[j]-b.curve[j])/6)**2/12
 return Math.sqrt(.4*shape+.2*((a.wide-b.wide)/20)**2+.2*((a.gap-b.gap)/5)**2+.2*((a.vol-b.vol)/.7)**2)
 }
 function nearest(data,at,n){
 const ref=data[at]
 return data.slice(0,at).filter(b=>b.end&&b.end<=ref.date).map(b=>({b,d:dist(ref,b)})).sort((x,y)=>x.d-y.d||y.b.date-x.b.date).slice(0,n)
 }
 const compound=rs=>100*(rs.reduce((a,r)=>a*(1+r/100),1)-1)
 function summary(paths){
 let high=1,nav=1,dd=0,n=0,w=0,paid=0,hit=0,good=0,ex=1
 const byId=new Map(),runs=[],idx=[],stress=[]
 for(const [p,b] of paths){
 for(const v of p.values){high=Math.max(high,nav*v);dd=Math.max(dd,100*(1-nav*v/high))}
 nav*=1+p.ret/100;hit+=+(p.ret>b.idx);good+=+(p.ret>0);runs.push(p.ret);idx.push(b.idx);stress.push(p.stress)
 let invested=0
 for(const r of p.rows){n++;w+=+(r.net>0);invested+=r.paid;byId.set(r.id,(byId.get(r.id)||0)+r.net)}
 paid+=invested;ex*=1+b.idx/100*invested/1e6
 }
 const top=[...byId].filter(t=>t[1]>0).sort((a,b)=>b[1]-a[1]).slice(0,3).map(t=>t[0])
 const noTop=compound(paths.map(([p])=>p.rows.filter(r=>!top.includes(r.id)).reduce((a,r)=>a+r.net,0)/1e4))
 const rest=runs.map((r,i)=>[r,idx[i]]).sort((a,b)=>b[0]-a[0]).slice(3)
 return {months:runs.length,n,w,win:n?100*w/n:null,used:runs.length?paid/1e4/runs.length:0,dd,ret:100*(nav-1),idx:compound(idx),stress:compound(stress),hit,good,ex:100*(ex-1),top,noTop,less:rest.length?compound(rest.map(t=>t[0])):null,lessIdx:rest.length?compound(rest.map(t=>t[1])):null}
 }
 function rank(hits,rules,goal){
 const ordered=hits.map(x=>x.b).sort((a,b)=>a.date-b.date)
 const key=['win','dd','ret'][goal]
 return rules.map((name,k)=>{
 const s=summary(ordered.map(b=>[b.paths[k],b]))
 return {...s,k,name,ok:s.months>=6&&s.n>=30&&s.used>=25}
 }).sort((a,b)=>+b.ok-+a.ok||(goal===1?a.dd-b.dd:b[key]-a[key])||a.k-b.k)
 }
 return {extra,goals,features,dist,nearest,summary,rank,compound}
}

function setupMarket40(root,jump,offline=false){
 const money=x=>Math.round(x).toLocaleString('zh-TW'),pc=x=>x==null?'—':x.toFixed(2)+'%',date=x=>String(x).replace(/^(....)(..)(..)$/,'$1/$2/$3')
 const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
 const examples=[
 ['先挑最近 20 天成交金額最大的十檔。','股價 50 元、成交兩萬股，成交金額就是 100 萬元。'],
 ['近 20 天有漲，再挑近 60 天每天起伏小的。','甲每天約漲跌 1%，乙常漲跌 4%，這次先看甲。'],
 ['先前上漲，最近五天回落，仍在 20 天平均價上方。先挑先前漲幅大的。','從 80 元漲到 100 元，再回到 96 元。只要還高過 20 天均價 93 元就入選比較。'],
 ['今天收盤高過先前 60 天最高價，成交金額大的優先。','過去最高 100 元，今天收在 101 元，就算突破。'],
 ['近 20 天上漲且站上平均價，最近五天成交量變小，縮得最多的優先。','平常一天交易 1 萬股，最近五天平均只剩 6 千股，股價還站在均價上方。'],
 ['選最近五天跌幅最大的股票，觀察之後會不會反彈。','從 100 元跌到 90 元，跌幅 10%。跌深仍可能繼續跌。'],
 ['從 60 天前算到五天前，挑漲幅最大的股票，略過最近五天。','甲從 50 元漲到 60 元，乙從 100 元漲到 110 元。甲漲 20%，排在漲 10% 的乙前面。'],
 ['最近五天有漲，今天成交量至少是前 19 天平均的 1.5 倍，成交金額大的優先。','平常成交 1 萬股，今天至少成交 1.5 萬股。']]
 const why=['大盤近 20 天上漲。20 天前還沒站上當時的 60 天平均，現在站上了。','大盤持續站上 60 天平均，近 20 天上漲。至少一半股票也在各自的 20 天平均以上。','大盤延續漲勢，但不到一半股票高過自己的 20 天平均。','大盤還在 60 天平均以上，最近 20 天沒有續漲。','大盤近 20 天反彈，但還沒站上 60 天平均。','大盤沒有站上 60 天平均，最近 20 天也沒有漲。']
 const numeric=['20 天前指數 98，當時均價 100。現在指數 105，均價 101。','大盤上漲，100 檔有 65 檔高過自己的平均價。','大盤上漲，100 檔只有 35 檔高過自己的平均價。','指數從 110 退到 105，仍高過 100 的均價。','指數從 90 回到 96，仍低於 100 的均價。','指數從 98 跌到 94，均價在 100。']
 const spark=(v,tone='#137c79',height=42)=>{
 if(!v.length)return ''
 const lo=Math.min(...v),hi=Math.max(...v),path=v.map((n,i)=>(i?'L':'M')+(2+116*i/(v.length-1||1)).toFixed(1)+' '+(height-3-(height-7)*(n-lo)/(hi-lo||1)).toFixed(2)).join('')
 return '<svg viewBox="0 0 120 '+height+'" aria-hidden="true" preserveAspectRatio="none"><path d="'+path+' L118 '+height+' H2 Z" fill="'+tone+'" opacity=".1"/><path d="'+path+'" stroke="'+tone+'" fill="none" stroke-width="2.4" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>'
 }
 let s,kind,goal=0,period=0,pick=-1,show=false
 const opt=(labels,attr,i)=>'<div class="mtabs">'+labels.map((v,j)=>'<button data-'+attr+'="'+j+'" aria-pressed="'+(i===j)+'">'+v+'</button>').join('')+'</div>'
 const facts=items=>'<div class="mfacts">'+items.map(([k,v])=>'<span><small>'+k+'</small><b>'+v+'</b></span>').join('')+'</div>'
 const history40=()=>{
 const years=new Map()
 for(const [d,i] of s.timeline){
 const year=String(d).slice(0,4)
 if(!years.has(year))years.set(year,Array(12).fill(null))
 years.get(year)[Math.floor(d/100)%100-1]=i
 }
 const dots=a=>a.map((k,j)=>'<i title="'+(j+1)+' 月 '+(s.types[k]||'未列入')+'" style="background:'+(k===kind?'#128575':k===null?'transparent':'#e2eaf0')+'"></i>').join('')
 return '<details id="history40"><summary>哪些月份像這樣？</summary><p>綠色是「'+s.types[kind]+'」的判斷月，從左到右為 1 到 12 月。下個月才計算表現。</p><div class="mcal"><b>年份</b>'+Array.from({length:12},(_,i)=>'<b>'+(i+1)+'</b>').join('')+[...years].map(([yr,a])=>'<b>'+yr+'</b>'+dots(a)).join('')+'</div></details>'
 }
 const metric=['win','dd','ret']
 const sim=similar41()
 let mode=0,at=0,near=0,limit=1,which=0,chosen=-1,reveal=false
 const tab41=()=>opt(['找相似走勢','基本六類','細看漲勢'],'mode41',mode)
 const mm=x=>date(x).slice(0,7)
 const explain=[
 '先看近 5 天和近 20 天的平均價。5 天前短線還在下方，現在超過長線，而且股價站上 20 天平均，成交額大的優先。例如果去 5 天平均從 98 元升到 102 元，跨過 100 元的長線。',
 '股價還沒超越前 60 天最高價，距離高點在 5% 內，近 5 天平均成交量小於 20 天平均。離高點最近的優先。例如前高 100 元、現在 98 元。',
 '近 20 天股價有漲。只看其中大盤下跌的日子，逐日加總個股比大盤多漲或少跌多少，挑總和為正且最大的。例子是大盤跌 3%，它只跌 1%，這天就多了 2 個百分點。',
 '近 20 天有漲，至少 12 天收盤高過前一天，上漲天數多的優先。例如甲有 15 天漲，乙只有 12 天，甲排前面。']
 function plot41(x,y){
 const a=x.curve,b=y?.curve||[],lo=Math.min(...a,...b,0),hi=Math.max(...a,...b,0),Y=v=>111-(v-lo)*96/(hi-lo||1)
 const line=(vals,c,dash)=>'<polyline points="'+vals.map((v,i)=>(37+i*4.2)+','+Y(v).toFixed(2)).join(' ')+'" stroke="'+c+'" fill="none" stroke-width="2.4" stroke-linejoin="round" '+dash+'/>'
 const levels=[lo,hi,...(Y(0)-Y(hi)>15&&Y(lo)-Y(0)>15?[0]:[])]
 return '<svg class="s41graph" viewBox="0 0 296 138" role="img" aria-label="兩段走勢從同一起點比較漲跌幅">'+levels.map(v=>'<path d="M36 '+Y(v)+'h254" stroke="'+(v?'#dee9ed':'#91b2bc')+'"/><text x="32" y="'+(Y(v)+4)+'" text-anchor="end">'+v.toFixed(1)+'%</text>').join('')+line(b,'#c16a22','stroke-dasharray="5 3"')+line(a,'#007568','')+'<text x="37" y="132">60 天前</text><text x="161" y="132" text-anchor="middle">30 天前</text><text x="289" y="132" text-anchor="end">判斷日</text></svg>'
 }
 let phase41='',era41=0
 const descriptions41={
 '重新站穩':'大盤近 20 天有漲，從 60 天平均線下方或線上，重新站到線上方。',
 '平穩走高':'持續在 60 天均線上方，近 20 天漲不到 8%，至少一半股票站上 20 天均線。近 60 天從高點最多跌不到 6%。',
 '震盪走高':'大盤近 20 天漲幅介於 0% 與 8% 之間，現在與 20 天前都站在 60 天均線上。至少一半股票高於 20 天均線，近 60 天曾從高點回落至少 6%。例如從 100 跌到 93，之後又漲回來。',
 '短線急漲':'現在和 20 天前都在 60 天均線上方，近 20 天至少漲了 8%。',
 '少數撐盤':'現在和 20 天前都在 60 天均線上方，近 20 天漲不到 8%，不到一半股票高於自己的 20 天平均。',
 '高位整理':'指數仍在 60 天平均上方，但近 20 天沒漲。',
 '低位反彈':'指數還沒站上 60 天平均，近 20 天已經上漲。',
 '走勢偏弱':'指數還沒站上 60 天平均，近 20 天也沒漲。'}
 const byPhase41=(seq,ph)=>seq.filter(b=>b.end&&b.phase===ph&&(!era41||(era41===1?b.end<20230101:b.end>=20230101)))
 function atlas41(seq){
 const names=Object.keys(descriptions41)
 return '<article class="mp" id="s41date"><h2>上漲的路徑一樣嗎？</h2><p>最新是「'+seq.at(-1).phase+'」。點小圖看歷史上這類行情的下一個月。這裡會用到所選期間的全部結果。</p>'+opt(['全部年份','至 2022','2023 起'],'era41',era41)+'<div class="s41grid">'+names.map((ph,j)=>{
 const samples=byPhase41(seq,ph)
 return '<button data-ph41="'+j+'" aria-pressed="'+(ph===phase41)+'"><span>'+ph+'<small>'+samples.length+' 個月</small></span>'+spark(samples.at(-1)?.curve||[],'#138376',30)+'</button>'
 }).join('')+'</div><p class="mexample"><b>'+phase41+'</b><br>'+descriptions41[phase41]+'</p><small>小圖取自各類最近一次判斷日的前 60 天。這裡的高低點按大盤收盤計算。</small></article>'
 }
 function show41(anchor){
 const seq=s.seq,rules=s.rules.concat(sim.extra),x=seq[at],last=at===seq.length-1,fine=mode===2,hits=fine?byPhase41(seq,phase41).reverse().map(b=>({b})):sim.nearest(seq,at,[6,12,24][limit]),y=hits[near]?.b
 const rows=sim.rank(hits,rules,which),winner=rows.find(t=>t.ok),z=chosen<0?rows[0]:rows.find(t=>t.k===chosen)
 const key=['win','dd','ret'][which],max=Math.max(.01,...rows.map(t=>Math.abs(t[key]||0)))
 const selector=seq.map((m,i)=>'<option value="'+i+'" '+(at===i?'selected':'')+'>'+(i===seq.length-1?'最新 · ':'')+date(m.date)+'　'+m.phase+'</option>').reverse().join('')
 let h=tab41()+'<article class="mp" id="s41date"><div class="mrow"><label for="asof41"><b>想回到哪一天？</b></label><button class="s41today" data-now41>回到最新</button></div><select id="asof41">'+selector+'</select><div class="s41legend"><b>━ '+mm(x.date)+'</b>'+(y?'<span>┅ '+mm(y.date)+'</span>':'')+'</div>'+plot41(x,y)
 if(y){
 h+='<div class="s41matches">'+hits.slice(0,3).map(({b},j)=>'<button data-near41="'+j+'" aria-pressed="'+(near===j)+'">'+['最像','第 2 像','第 3 像'][j]+'<b>'+mm(b.date)+'</b></button>').join('')+'</div>'
 h+='<p class="s41ex">兩條線都從 0% 起跑。實線這段漲跌 '+pc(x.rise)+'，虛線這段 '+pc(y.rise)+'。點月份就能換圖。</p>'
 h+='<details><summary>哪裡相像？怎麼找出來的？</summary><div class="s41table">'+[['比較項目',mm(x.date),mm(y.date)],['走勢',x.phase,y.phase],['高於均價的股票',pc(x.wide),pc(y.wide)],['離 60 天均線',pc(x.gap),pc(y.gap)],['每天起伏',pc(x.vol),pc(y.vol)]].map(r=>'<div>'+r.map(t=>'<span>'+t+'</span>').join('')+'</div>').join('')+'</div><p>每 5 天比一次大盤離起點多遠，走勢占 40%。高過自己 20 天平均價的股票比例、指數離 60 天平均價多遠、近 20 天每天起伏大小，各占 20%。只找當時已經看得到下個月底結果的月份。排第一只是相對最像，後來未必相同。</p></details>'
 }else h+='<p>這是資料裡第一個可以判斷的月末。請選晚一點的日期，才有更早的月份可比較。</p>'
 h+='</article>'
 if(fine)h=tab41()+atlas41(seq)+(y?'':'<p class="mstatus">這段時間沒有這類月份，可以換個期間看看。</p>')
 if(y){
 h+='<article class="mp" id="s41rank"><h2>以前遇到類似走勢，怎麼選？</h2>'+(fine?'':opt(['找 6 次','找 12 次','找 24 次'],'limit41',limit))+opt(sim.goals,'goal41',which)
 h+='<p>找到 '+hits.length+' 次。'+['每買 100 筆，有幾筆扣掉費用後賺錢？','從高點到低點跌多少？條越短，跌得越少。','只在這些月份的下個月持有，其他時間留現金。'][which]+'</p>'
 if(winner)h+='<p class="mexample"><b>'+winner.name+'　'+pc(winner[key])+'</b><br>'+['買了 '+winner.n+' 筆，賺了 '+winner.w+' 筆。','高點有 100 萬，最多會少約 '+money(1e4*winner.dd)+' 元。','100 萬元累積約變成 '+money((1+winner.ret/100)*100)+' 萬元。'][which]+'<br>這套累積 '+pc(winner.ret)+'，大盤 '+pc(winner.idx)+'。<br>'+winner.months+' 個月裡，有 '+winner.hit+' 個月贏過大盤。</p>'
 else h+='<p class="mtip">資料太少，先不選第一名。至少要有 6 個月、30 筆，平均投入達 25%。</p>'
 const row=t=>'<button data-pick41="'+t.k+'" aria-pressed="'+(z.k===t.k)+'"><span>'+t.name+'</span><i><em style="width:'+Math.abs(t[key]||0)*100/max+'%;background:'+(which===1?'#bf7821':t[key]<0?'#b54f49':'#188980')+'"></em></i><b>'+pc(t[key])+'</b></button>'
 h+='<div class="mranks">'+rows.slice(0,4).map(row).join('')+'<details '+(chosen>=0&&rows.indexOf(z)>3?'open':'')+'><summary>看其他 8 種選法</summary>'+rows.slice(4).map(row).join('')+'</details></div><p>點一列看例子和股票。未達門檻的排在後面。</p></article>'
 }
 if(y){
 h+='<article class="mp" id="s41detail"><div class="mrow"><h2>'+z.name+'</h2><small>'+(z.ok?'過去 '+z.months+' 個月':'樣本不足')+'</small></div><p class="s41ex">'+(z.k<8?examples[z.k].join(' 例子　'):explain[z.k-8])+'</p>'+facts([['賺錢比例',pc(z.win)],['最大跌幅',pc(z.dd)],['累積報酬',pc(z.ret)]])
 h+='<p>'+z.n+' 筆中有 '+z.w+' 筆賺錢，'+z.hit+' 個月贏大盤。'+(z.less!=null?'扣掉最賺的 3 個月後，累積 '+pc(z.less)+'，大盤同段 '+pc(z.lessIdx)+'。':'')+'</p>'
 h+='<details><summary>看每一次結果與風險</summary><p>平均投入 '+pc(z.used)+'，大盤投入相近金額時累積 '+pc(z.ex)+'。手續費和滑價加倍後剩 '+pc(z.stress)+'。抽掉總共賺最多的三檔，改留現金，累積 '+pc(z.noTop)+'。</p><div class="s41table"><div><span>判斷月 → 次月</span><span>選股</span><span>大盤</span></div>'+hits.map(({b})=>'<div><span>'+mm(b.date)+' → '+String(b.end).slice(4,6)+'</span><span>'+pc(b.paths[z.k].ret)+'</span><span>'+pc(b.idx)+'</span></div>').join('')+'</div></details></article>'
 if(fine)h+='<p class="mexample">'+(phase41!==x.phase?'最新行情是「'+x.phase+'」，與選的類別不同。':'目前符合這個類別。')+'下方只示範套用到最新一天。</p>'
 h+='<article class="mp" id="s41list"><h2>'+date(x.date)+' 會選到誰？</h2><p>用「'+z.name+'」選了 '+x.lists[z.k].length+' 檔。'+(last?'最新一日是預覽，月底才正式比較。':'這是當時的候選名單，開盤可能買不到。')+(offline?'':'點股票代號看圖。')+'</p>'
 if(x.end)h+='<button class="mwide" data-reveal41>'+(reveal?'收起下個月結果':'揭曉下個月的結果')+'</button>'
 if(x.end&&reveal){
 const p=x.paths[z.k]
 h+='<p class="mexample">到 '+date(x.end)+'，實際納入 '+p.rows.length+' 檔。<br><b>選股 '+pc(p.ret)+'　大盤 '+pc(x.idx)+'</b><br>100 萬估計變成 '+money(1e6+1e4*p.ret)+' 元。'+(p.uncertain?'有 '+p.uncertain+' 筆月底可能賣不掉。':'')+'</p>'
 }
 h+='<div class="s41stocks">'+x.lists[z.k].map(id=>{
 const r=x.paths?.[z.k].rows.find(q=>q.id===id)
 const result=reveal?(r?(r.net>0?'+':'')+money(r.net)+' 元':'未買到'):(last?esc(s.watch.flat().find(t=>t.id===id)?.name||''):'')
 const tag=offline?'div':'button'
 return '<'+tag+' data-stock41="'+esc(id)+'"><b>'+esc(id)+'</b><small>'+result+(offline?'':'  ›')+'</small></'+tag+'>'
 }).join('')+'</div></article>'
 }
 h+='<article class="mp"><details><summary>怎麼計算？有哪些限制？</summary><p>從近 20 天成交金額前 400 名挑最多十檔，限股價至少 10 元且有 61 天交易的四位數非零開頭股票。每月以 100 萬計，每檔最多 10 萬，預留 3% 再以 100 股為單位算股數。下個交易日開盤試買，接近漲跌停、無開盤價或超過預算就跳過。月底用收盤估值，扣掉預估賣出成本，再把月報酬連乘。</p><p>每邊手續費 0.1425% 打 6.125 折，整張及零股各最低 20 元，賣出稅 0.3%，兩邊各估 0.05% 滑價，零股再加 0.1%。大盤用月底至下月底的指數，不扣費用。月底可能賣不掉，停牌、下市、還原價或零股成交可能有誤差。歷史排名不保證下個月表現。</p></details></article>'
 root.querySelector('#m40result').innerHTML=h
 if(anchor)root.querySelector('#'+anchor)?.scrollIntoView({block:'start'})
 }
 function date41(i){at=i;near=0;chosen=-1;reveal=false;show41('s41date')}
 root.addEventListener('change',e=>{if(e.target.id==='asof41')date41(+e.target.value)})

 function render(anchor){
 if(mode!==1)return show41(anchor)
 const y=root.querySelector('#m40result'),p=s.meta,g=s.groups[kind],pool=g.stats[period]
 const key=metric[goal],rows=pool.slice().sort((a,b)=>Number(b.n>=30&&b.used>=25)-Number(a.n>=30&&a.used>=25)||(goal===1?a.dd-b.dd:b[key]-a[key])||a.k-b.k)
 const months=rows[0].months,ok=months>=6&&rows.some(x=>x.n>=30&&x.used>=25)
 const x=pick<0?rows[0]:pool[pick],max=Math.max(.1,...rows.map(t=>Math.abs(t[key])))
 const list=s.watch[x.k],same=kind===p.kind
 let html='<article class="mp mhero"><div class="mrow"><div><small>'+date(s.last)+' 盤後</small><b class="mtitle">'+s.types[p.kind]+'</b><p>近 20 天 '+(p.change>=0?'+':'')+pc(p.change)+'</p></div>'+spark(s.spark,'#89ebce',60)+'</div><div class="mwhy"><p>'+why[p.kind]+'</p><span class="meter"><em style="width:'+p.wide+'%"></em></span><small>'+money(p.count)+' 檔中有 '+money(p.above)+' 檔高於 20 天平均（'+Math.round(p.wide)+'%）</small></div><details><summary>這張圖怎麼看？</summary><p>線條是大盤最近 60 天的收盤。最後一天 '+money(p.price)+' 點，60 天平均 '+money(p.ma60)+' 點。20 天前是 '+money(p.prev)+' 點，當天的 60 天平均是 '+money(p.old)+' 點。今天的判斷是預覽，研究只在月底分類。</p></details></article>'
 html+='<article class="mp"><div class="mrow"><h2>看哪種行情？</h2><button data-kind="'+p.kind+'">回到最新</button></div><div class="mtiles">'+s.groups.map(t=>'<button aria-pressed="'+(t.kind===kind)+'" data-kind="'+t.kind+'">'+spark(t.spark)+'<span>'+t.title+'</span><small>'+t.days.length+' 個月</small></button>').join('')+'</div><p class="mexample">'+why[kind]+'<br>例子　'+numeric[kind]+'</p><small>每張小圖是同類行情最近一次月底前的 60 天，不含後來的走勢。</small>'+history40()+'</article>'
 html+='<article class="mp" id="m40compare"><h2>'+g.title+'時，哪種選法更合適？</h2>'+opt(['全部年份','至 2022','2023 起'],'period',period)+opt(['最常賺','跌得最少','累積賺最多'],'goal',goal)
 html+='<p>'+months+' 個月可比。'+['看扣掉費用後賺錢的股票筆數比例。','看資產從最高點到後面低點跌多少，短條較好。','只計下個月的報酬，其他月份留現金。'][goal]+'</p>'
 if(!ok)html+='<p class="mtip">樣本太少，先看數字，不選冠軍。至少需要 6 個月、30 筆和平均投入四分之一。</p>'
 if(months){
 if(ok){
 const w=rows[0],lead=goal===0?'每 100 筆約有 '+Math.round(w.win)+' 筆賺錢。':goal===1?'高點若有 100 萬，最多跌掉約 '+money(w.dd*10000)+' 元。':'100 萬元累計變成約 '+money(100+w.ret)+' 萬元。'
 html+='<p class="mexample"><b>'+w.name+'　'+pc(w[key])+'</b><br>'+lead+'<br>這組累積 '+pc(w.ret)+'，大盤 '+pc(w.idx)+'。</p>'
 }
 html+='<div class="mranks">'+rows.map(t=>'<button data-pick="'+t.k+'" aria-pressed="'+(x.k===t.k)+'"><span>'+t.name+'</span><i><em style="width:'+Math.abs(t[key]||0)*100/max+'%;background:'+(goal===1?'#bf7821':t[key]<0?'#b54f49':'#188980')+'"></em></i><b>'+pc(t[key])+'</b></button>').join('')+'</div><p>點一列看做法。少於 30 筆或投入不滿四分之一的排在最後。</p>'
 }
 html+='</article><article class="mp" id="m40detail"><div class="mrow"><h2>'+x.name+'</h2><small>'+(ok&&x===rows[0]?['勝率最高','回撤最小','累積報酬最高'][goal]:'選法示例')+'</small></div><p>'+examples[x.k][0]+'</p><p class="mexample">'+examples[x.k][1]+'</p>'
 if(months){
 html+=facts([['賺錢比例',pc(x.win)],['最大跌幅',pc(x.dd)],['累積報酬',pc(x.ret)]])+'<p>'+x.n+' 筆中賺錢 '+x.w+' 筆。'+months+' 個月有 '+x.hit+' 個月贏過大盤。大盤同期累積 '+pc(x.idx)+'。</p>'
 html+='<p class="mtip">'+(x.ret>x.idx?'這段期間贏過大盤。':'這段期間沒贏過大盤。')+(months<12?'案例不到一年，個別月份影響很大。':'過去的結果無法保證下次表現。')+'</p>'
 html+='<details><summary>看每月輸贏與風險</summary><p>平均投入 '+pc(x.used)+'。大盤投入相近金額時累積 '+pc(x.exposed)+'。手續費和滑價加倍後策略剩 '+pc(x.stress)+'。'+(months>3?'抽掉最賺三個月剩 '+pc(x.without)+'。':'')+'有 '+x.uncertain+' 筆月底價格可能無法成交。</p><div class="mrow"><small>持有月份</small><small>選股法　／　大盤</small></div>'+x.line.slice().reverse().map(t=>'<div class="mrow"><small>'+date(t.end).slice(0,7)+'</small><span>'+pc(t.ret)+'　'+pc(t.idx)+'</span></div>').join('')+'</details>'
 }
 html+='</article><article class="mp"><h2>用「'+x.name+'」看最新股票</h2><p>'+date(s.last)+' 的'+(same?'行情符合所選類型。':'行情是「'+s.types[p.kind]+'」，與你選的不同。')+'這是觀察名單，沒有下單。</p>'
 html+=list.map(t=>'<'+(offline?'div':'button')+' class="mstock" data-ticker="'+esc(t.id)+'"><b>'+esc(t.id)+' '+esc(t.name)+'</b><small>'+['成交額優先','日波動 '+pc(t.risk),'五天 '+pc(t.r5),'超過前高 '+pc(t.newHi),'成交量剩 '+pc(t.vol*100),'五天 '+pc(t.r5),'前段 '+pc(t.r55),'量為 '+t.v1.toFixed(1)+' 倍'][x.k]+(offline?'':'　›')+'</small></'+(offline?'div':'button')+'>').join('')||'<p>目前沒有符合條件的股票。</p>'
 html+='</article><article class="mp"><h2>這次怎麼比較？</h2><p>資料從 '+date(s.first)+' 開始，完整月從 '+date(s.begin)+' 訊號到 '+date(s.through)+'，合計 '+s.total+' 個月。先看月底的行情，再看下個月表現。最新未完整的月份不計入。</p><details><summary>看條件、成本與限制</summary><p>先取收盤價至少 10 元、近 61 天有交易、四位數且非 0 開頭的股票，再取 20 天成交金額前 400 名。每種方法最多十檔。大盤漲跌先看最近 20 天和 60 天平均，再看多少股票站上 20 天平均。剛轉強優先判斷。</p><p>每月用 100 萬元試算，每檔最多 10 萬元。以前收加 3% 預留，按 100 股向下取整。次日開盤接近漲跌停或超過預算就跳過。月末按收盤扣預估賣出成本估值。按月報酬連乘，不是實際逐筆複利成交。手續費 0.1425% 打 6.125 折，每筆最低 20 元。整張與零股分計。賣出稅 0.3%，每邊滑價 0.05%，零股再加 0.1%。</p><p>最大跌幅按每日收盤淨值計算。月底估值不代表一定能賣出。停牌、下市、零股價格與還原價可能有誤差。歷史已重複使用，樣本少時排名容易變動。</p></details></article>'
 y.innerHTML=tab41()+html
 if(anchor)root.querySelector('#'+anchor).scrollIntoView({block:'start'})
 }
 function receive(data){s=data;at=s.seq.length-1;chosen=-1;near=0;reveal=false;kind=s.meta.kind;goal=0;pick=-1;period=0;render()}
 root.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!s||!b)return
 const d=b.dataset
 if('mode41'in d){mode=+d.mode41;chosen=-1;reveal=false;if(mode===2){at=s.seq.length-1;phase41=s.seq[at].phase;near=0;era41=0}render();root.scrollIntoView({block:'start'});return}
 if(mode!==1){
 if('ph41'in d||'era41'in d){if('ph41'in d)phase41=Object.keys(descriptions41)[+d.ph41];else era41=+d.era41;chosen=-1;show41('s41date')}
 if('now41'in d)date41(s.seq.length-1)
 if('near41'in d){near=+d.near41;show41('s41date')}
 if('goal41'in d||'limit41'in d){
 if('goal41'in d)which=+d.goal41
 if('limit41'in d)limit=+d.limit41
 chosen=-1;reveal=false;show41('s41rank')
 }
 if('pick41'in d){chosen=+d.pick41;reveal=false;show41('s41detail')}
 if('reveal41'in d){reveal=!reveal;show41('s41list')}
 if('stock41'in d&&!offline)jump(d.stock41,s.seq[at].date)
 return
 }

 if('ticker' in d){jump(d.ticker,s.last);return}
 if('kind'in d){kind=+d.kind;pick=-1;render('m40compare')}
 else if('goal'in d||'period'in d){if('goal'in d)goal=+d.goal;else period=+d.period;pick=-1;render('m40compare')}
 else if('pick'in d){pick=+d.pick;render('m40detail')}
 })
 return receive
}

let pending40=false,last40=null,scroll40=0
const show40=setupMarket40($('market40'),(id,d)=>{scroll40=window.scrollY;jumpChart(id,d);$('back40').hidden=false})
async function visit40(){
 const dest=$('m40result')
 if(!ready||!config){dest.innerHTML='<p class="mstatus">正在讀取資料，完成後會自動整理行情。</p>';return}
 if(last40===config){if(scroll40){let y=scroll40;scroll40=0;setTimeout(()=>scrollTo(0,y),1)}return}
 if(pending40)return
 if(busy){dest.innerHTML='<p class="mstatus">正在核對行情，請稍候…</p>';setTimeout(()=>{if(current==='market40')visit40()},500);return}
 if(config.mode!=='pack'){dest.innerHTML='<p class="mstatus">長期比較需要完整歷史。請在原本已解鎖的瀏覽器選擇完整歷史資料。</p><button class="mwide" data-page="help">查看資料設定</button>';return}
 pending40=true
 const start=config
 dest.innerHTML='<p class="mstatus" role="status">正在這台裝置上整理歷史行情。第一次需要一些時間，完成後就能比對走勢。</p>'
 try{
 const data=await api('market40',{})
 if(start!==config){setTimeout(visit40,200);return}
 show40(data);last40=start
 }catch(e){dest.innerHTML='<p class="mstatus">這次未能整理行情。請先等資料載入完成，再試一次。</p><button class="mwide" data-page="market40">再試一次</button>'}
 finally{pending40=false}
}

function school42(root,fetchCell,jump){
 const patterns=[
 ['箱頂突破','橫著走，今天衝出去','前 20 天最高價不超過最低價的 1.18 倍，今天收盤超過前高。','在 90 到 100 元之間來回，今天收在 102 元。',[34,23,30,18,28,24,32,19,22,29,19,21,8]],
 ['突破回踩','漲過前高，回來守住','突破前 20 天高點後第 2 至 10 天，收盤一直守住原高點。今天低點回到高點上方 2% 內或更低，收盤仍守住。','100 元突破後漲到 108 元，今天碰到 101 元，收回 104 元。',[34,25,29,23,28,24,15,7,10,16,21,15]],
 ['沿線慢漲','小步往上，很少大跌','近 20 天漲至少 5%，至少 12 天上漲，每天起伏不超過 2.5%。近 10 天至少 9 天收在 20 天均價以上，均價也比 10 天前高。','100 元慢慢漲到 106 元，中間只偶爾小跌。',[38,33,34,29,26,28,22,18,20,14,15,7]],
 ['放量起漲','買賣突然變熱，價格跳高','今天成交量至少是前 19 天平均的兩倍，收盤漲至少 3%。從 20 天前到昨天，漲幅不超過 8%。','平常一天 500 張，今天 1,200 張，股價由 50 漲到 52 元。',[32,29,33,31,26,30,26,30,32,28,29,6]],
 ['底部翻揚','跌深後，站回平均價','從 60 天前到 10 天前跌至少 15%。昨天還沒站上 20 天均價，今天站回去了。','從 100 跌到 82 元，整理後從均價下方漲回 86 元。',[6,13,11,20,24,32,29,36,34,35,27,20]],
 ['第二波漲','漲一段，休息後又衝','從 40 天前到 10 天前漲至少 15%，到昨天又回落至少 3%。今天收盤超過前 5 天最高價。','從 100 漲到 120，回到 114，再突破最近五天的高點。',[39,34,30,20,14,10,17,21,26,24,19,7]],
 ['跌回再上','先跌回去，今天又站上','突破前 20 天高點後第 2 至 10 天，昨天收盤跌回原高點下方，今天又收上去。','突破 100 元後回落，昨天收 98 元，今天重新站上 102 元。',[34,24,29,21,30,22,10,7,17,29,28,13]]]
 const pc=n=>n==null?'—':n.toFixed(2)+'%',fmt=n=>Math.round(n).toLocaleString('zh-TW'),dt=n=>String(n).replace(/^(....)(..)(..)$/,'$1/$2/$3')
 const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
 const goals=['最常賺','跌得少','累積多'],eras=['全部年份','到 2022','2023 起']
 const environments=['八類都看，不限制當時的大盤。','近 20 天上漲，從 60 日均線下方或線上回到上方。','現在與 20 天前都在 60 日均線上，近 20 天漲不到 8%，至少一半股票站上各自 20 日均線，近 60 天最大跌幅不到 6%。','和「平穩走高」一樣往上走，但近 60 天曾從高點跌至少 6%。','現在和 20 天前都在 60 日均線上方，近 20 天漲至少 8%。','現在和 20 天前都在 60 日均線上，近 20 天漲不到 8%，不到一半股票站上 20 日均線。','仍在 60 日均線上方，但近 20 天沒有上漲。','還沒站上 60 日均線，但近 20 天有漲。','沒有站上 60 日均線，近 20 天也沒漲。']
 const glyph=(p,j)=>{
 const dots=p.map((v,i)=>[6+114*i/(p.length-1),v]),points=dots.map(t=>t.join(',')).join(' ')
 const aux=j===3?dots.map(([x,y],i)=>'<rect x="'+(x-3)+'" y="'+(i===11?24:42-i%3*2)+'" width="6" height="'+(i===11?23:5+i%3*2)+'" fill="#f6c482"/>').join(''):'<path d="M5 '+[18,23,38,30,28,17,21][j]+'H120" stroke="#8faeb4" stroke-dasharray="3 3"/>'
 return '<svg viewBox="0 0 126 48" aria-hidden="true">'+aux+'<polygon fill="#0b92751c" points="6,46 '+points+' 120,46"/><polyline fill="none" points="'+points+'" stroke="#067d71" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><circle fill="#e97d27" cx="120" cy="'+p.at(-1)+'" r="3.6"/></svg>'
 }
 let k=0,m=0,era=0,goal=0,r=-1,lock=false,prior=null,head,cell,details,choice=[0,0],seq=0
 const tab=(a,index,attr)=>'<div class="sTabs">'+a.map((t,i)=>'<button aria-pressed="'+(i===index)+'" data-'+attr+'="'+i+'">'+t+'</button>').join('')+'</div>'
 const box=(id,content)=>'<article class="sCard" id="'+id+'">'+content+'</article>'
 const pick=(v,labels,id)=>'<select id="'+id+'">'+labels.map((l,i)=>'<option value="'+i+'" '+(v===i?'selected':'')+'>'+l+'</option>').join('')+'</select>'
 const action=j=>'<div class="sSteps">'+head.options[j].map((t,i)=>'<div><b>'+['挑','買','賣'][i]+'</b><strong>'+t+'</strong><span>'+[j<12?'先挑近 20 天平均成交金額大的。':'先挑近 20 天價格起伏小的。',['發現後，下一個交易日開盤買。','隔天收盤高過發現當天的最高價，再下一個交易日開盤買。','等最多 3 天，碰到發現日收盤價或更低，收盤又守住，隔天開盤買。'][Math.floor(j/4)%3],['買進日算第 1 天，第 6 天開盤賣。','買進日算第 1 天，第 21 天開盤賣。','收盤跌破 10 天平均價，隔天開盤賣，最晚第 21 天開盤賣。','收盤跌 5% 停損。收盤先漲 10%，之後從最高收盤回落 5% 就賣。都在隔天開盤執行，最晚第 21 天開盤賣。'][j%4]][i]+'</span></div>').join('')+'</div>'
 const casePlot=p=>{
 const v=p.series.slice(0,-1).concat(p.so),lo=Math.min(...v.filter(x=>x!=null),p.bo,0),hi=Math.max(...v,p.bo,0)
 const X=i=>8+280*i/(v.length-1),Y=n=>106-76*(n-lo)/(hi-lo||1)
 let line=''
 v.forEach((n,i)=>{if(n!=null)line+=(i&&v[i-1]!=null?'L':'M')+X(i).toFixed(1)+' '+Y(n).toFixed(1)})
 const dot=(i,y,c)=>'<circle cx="'+X(i)+'" cy="'+Y(y)+'" fill="'+c+'" stroke="white" stroke-width="1.5" r="4.3"/>'
 return '<svg class="sChart" viewBox="0 0 296 128" role="img" aria-label="發現前四十天至賣出日的走勢"><rect x="'+X(p.b)+'" width="'+(X(p.s)-X(p.b))+'" y="20" height="92" fill="#e4f4ee"/><path d="M8 '+Y(0)+'H288 M'+X(40)+' 19V111" stroke="#90a5b1" stroke-dasharray="3 3"/><path d="'+line+'" stroke="#294967" stroke-width="2" fill="none"/>'+dot(40,0,'#667b91')+dot(p.b,p.bo,'#037a68')+dot(p.s,p.so,'#d96c12')+'<text x="8" y="13">發現前 40 天</text><text x="288" y="13" text-anchor="end">持有 '+(p.s-p.b)+' 個交易日</text><text x="8" y="124">● 發現</text><text x="99" y="124" fill="#036c5b">● 開盤買</text><text x="288" y="124" text-anchor="end" fill="#a84a05">● 開盤賣</text></svg>'
 }
 function cases(d){
 return d.samples.map((a,i)=>{
 if(!a.length)return '<p>這組沒有'+(i?'虧損':'獲利')+'案例。</p>'
 const p=a[choice[i]]||a[0]
 return '<div class="sStory" id="story42'+i+'"><div class="sRow"><h3>'+(i?'虧錢':'賺錢')+'案例</h3>'+(a.length>1?'<button data-next42="'+i+'">換一檔 ↻</button>':'')+'</div><div class="sRow"><b>'+esc(p.id)+' '+esc(p.name)+'</b><strong class="'+(i?'sLoss':'sGain')+'">'+(i?'':'+')+pc(p.ret)+'</strong></div>'+casePlot(p)+'<p>'+dt(p.signal)+' 發現，當時大盤「'+head.markets[p.market]+'」。當天成交量是先前平均的 '+p.vr.toFixed(2)+' 倍，近 20 天漲跌 '+pc(p.r20)+'。</p><p>'+dt(p.buy)+' 買 '+fmt(p.qty)+' 股，買價 '+p.price.toFixed(2)+' 元。'+dt(p.sell)+' 以 '+p.endPrice.toFixed(2)+' 元折算賣出，扣費後'+(i?'虧':'賺')+' '+fmt(Math.abs(p.net))+' 元。</p><p>賣出原因　'+p.reason+'，'+dt(p.trigger)+' 收盤決定。</p>'+(jump?'<button class="sWide" data-chart42="'+i+'">打開這檔的日線圖 ›</button>':'')+'</div>'
 }).join('')
 }
 function inspect(d,t){
 const short=tab(goals,goal,'goal42')
 const pct=[' 倍','%','%','%','%','%'],keys=['量是平常幾倍','20 天漲幅','每天起伏','離均價多遠','收在當天哪裡','前 20 天高低差']
 let st='<div class="sTable"><div><b>發現當天</b><b>賺錢的</b><b>虧錢的</b></div>'+d.stats.map((q,i)=>'<div><span>'+keys[i]+'</span>'+q.map(v=>'<b>'+(v==null?'—':v.toFixed(2)+pct[i])+'</b>').join('')+'</div>').join('')+'</div>'
 const detail=box('s42factors','<h2>賺錢和虧錢，差在哪裡？</h2><p>把數字從小排到大，取中間那筆。賺錢 '+t.w+' 筆，虧錢 '+d.losses+' 筆。打平不列入這張表。</p>'+st+'<p>例如收在當天最高價是 100%，最低是 0%。平常成交量取前 19 天平均。差異只提供線索，還不能判定原因。</p>')
 return box('s42cases','<h2>看看真正發生過的例子</h2><p>先看每邊報酬率排在中間的例子。換例子可看近期交易。綠底是持有期間，買賣價已換成買進時的股數基準。</p><div class="sPair">'+cases(d)+'</div>')+detail
 }
 function render(anchor){
 const t=cell.rows[r],d=details[r],p=patterns[k],qual=(lock?prior:cell.leaders)[goal]>=0
 let h=box('s42start','<div class="sRow"><h2>哪種走勢像你想找的？</h2><button class="sQuick" data-example42>跟著做 ↗</button></div><p>點一張小圖。橘點是發現機會的那天，線條是示意。</p><div class="sTiles">'+patterns.map(([name,desc,,,v],j)=>'<button data-shape42="'+j+'" aria-pressed="'+(k===j)+'">'+glyph(v,j)+'<b>'+name+'</b><small>'+desc+'</small></button>').join('')+'<button data-sample42 class="sTry"><b>跟著做一次 ↗</b><small>看突破後回來守住</small></button></div>')
 h+=box('s42market','<div class="sRow"><h2>'+p[0]+'</h2><span>2 / 3</span></div><div class="sExample">'+glyph(p[4],k)+'<b>'+p[1]+'</b><p>'+p[3]+'</p></div><details><summary>電腦怎麼認這張圖？</summary><p>'+p[2]+(k===1?'今天收盤也須低於先前突破以來最高收盤的 102%。':'')+'所有類型都要求今天收高，至少站上 20 天均價。近 20 天平均每天成交金額至少 2,000 萬，股價至少 10 元，近 61 天有交易。同一檔同一類至少隔 10 個交易日再算。</p></details><label for="market42">當時大盤怎麼走？</label>'+pick(m,head.markets,'market42')+'<p>'+environments[m]+'</p>'+tab(eras,era,'era42')+'<small>'+dt(cell.from)+' 至 '+dt(cell.to)+'　共 '+fmt(cell.signals)+' 次訊號</small>')
 let body='<div class="sRow"><h2>你想先比什麼？</h2><span>3 / 3</span></div>'+tab(goals,goal,'goal42')+'<p>'+['每買 100 筆，有幾筆賣掉後賺錢？','從帳戶最高點到後來低點，最多少了多少？','100 萬元到最後變成多少？包含還沒賣出的估值。'][goal]+'</p>'
 if(era===2)body+='<button class="sLock" data-lock42 aria-pressed="'+lock+'">'+(lock?'✓ 已固定 2022 年底選法':'只用 2022 年底選出的條件')+'</button><p>'+(lock?'買賣條件只用 2022 年底以前的資料選出。下面顯示 2023 年起的結果。點一下可回到事後排名。':'現在是看完 2023 年以後的結果才排名，可能高估表現。')+'</p>'
 if(!qual)body+='<p class="sCaution">樣本或投入資金不足，不排名。請換個大盤條件或選全部年份。下方只列試算數字。</p>'
 if(t){
 body+='<div class="sSpot"><small>'+esc(head.names[k])+' × '+esc(head.markets[m])+'　'+(lock?'前期選法':r===cell.leaders[goal]?'合格組中'+goals[goal]:'自選條件')+'</small><h3>'+head.options[r].join(' → ')+'</h3><div class="sFigures">'+[t.win,t.dd,t.ret].map((n,i)=>'<div class="'+(goal===i?'focus':'')+'"><small>'+['勝率','最大跌幅','累積報酬'][i]+'</small><b>'+pc(n)+'</b></div>').join('')+'</div><p>'+t.n+' 筆賺了 '+t.w+' 筆，期末約 '+fmt(100+t.ret)+' 萬元。'+(t.open?'仍持有 '+t.open+' 檔。':'')+'</p></div>'
 body+='<p class="sNote">平均投入 '+pc(t.used)+'。大盤用相近比例累積 '+pc(t.ex)+'，全額持有 '+pc(t.idx)+'。</p>'+action(r)
 if(d)body+='<div class="sCompare">'+d.samples.map((group,i)=>group.length?'<button data-case42="'+i+'">'+(i?'看虧錢的例子':'看賺錢的例子')+' ↓</button>':'').join('')+'</div>'
 if(d)body+='<details><summary>少了大贏家，還賺錢嗎？</summary><p>拿掉最賺的三個月，累積剩 '+pc(t.less)+'。排除獲利貢獻最高的股票（'+(t.top.join('、')||'無')+'）重跑，累積 '+pc(d.remove)+'。手續費與滑價加倍時，累積 '+pc(d.stress)+'。</p></details>'
 }
 const keys=['win','dd','ret'],rows=cell.rows.slice().sort((a,b)=>+b.ok-+a.ok||(goal===1?a.dd-b.dd:b[keys[goal]]-a[keys[goal]])||b.ret-a.ret)
 body+='<details id="s42all"><summary>比較全部 24 種買賣方式</summary><p>至少賣出 40 筆，買進分布在 12 個月以上，平均投入至少 '+pc(cell.gate)+'。未達門檻排在後面。'+(jump?'點一列可重看案例。':'本機報告優先提供入選組案例。')+'</p>'+rows.map(v=>'<button class="sRule" data-rule42="'+v.rule+'" aria-pressed="'+(r===v.rule)+'" '+(!jump&&!details[v.rule]?'disabled':'')+'><b>'+head.options[v.rule].join(' · ')+'</b><small>'+(!v.ok?'未達門檻　':'')+v.n+' 筆　勝率 '+pc(v.win)+'　跌幅 '+pc(v.dd)+'　累積 '+pc(v.ret)+'</small></button>').join('')+'</details>'
 h+=box('s42rank',body)
 if(d&&t)h+=inspect(d,t)
 h+=box('s42method','<h2>看懂結果</h2><p>這些都是歷史模擬。每次改條件會從 100 萬元重新開始。過去排名第一，不保證下次也會贏。</p><details><summary>費用、成交與比較限制</summary><p>每次最多 20 萬、買整張、最多五檔。用前收加 3% 估股數，太貴買不到一張就跳過。賣出款到下個交易日才可用。開盤沒價格或接近漲跌停，買進跳過、賣出延後。每日收盤計算跌幅，盤中可能跌更多。停損也可能隔天才賣在更低價。</p><p>手續費 0.1425% 打 6.125 折，最低 20 元，兩邊各估 0.05% 滑價，賣出稅 0.3%。大盤用收盤指數，不扣費用。相近比例用前一天收盤持股比率估算。每組獨立計算，不能把不同型態的報酬相加。</p><p>合格投入門檻是同一頁 24 組中最高平均投入的一半，至少 2%。勝率只算完成交易。暫停交易先沿用前價，連缺 20 天暫估零。下市、調整股價與實際成交仍可能有誤差。2026 年等後段資料已看過，沒有完全獨立的驗證。不同型態可能選到同一檔。</p></details><button class="sWide" data-top42>回到走勢圖 ↑</button>')
 root.innerHTML=h
 if(anchor)root.querySelector('#'+anchor)?.scrollIntoView({block:'start'})
 }
 function showBusy(x){
 root.setAttribute('aria-busy',String(x))
 root.querySelectorAll('button:not([disabled]),select').forEach(b=>{if(x)b.disabled=true})
 }
 async function load(anchor='',force=-1){
 const id=++seq
 choice=[0,0]
 if(!root.innerHTML)root.innerHTML='<div class="sCard">正在這台裝置上尋找相似走勢，第一次需要一些時間。</div>'
 showBusy(true)
 try{
 if(force<0){
 const u=await fetchCell({k,m,era})
 if(id!==seq)return
 head=u.head;cell=u.cell;details=u.details;prior=u.prior;lock=lock&&era===2;r=(lock?prior:cell.leaders)[goal]
 }else{
 if(!details[force])details[force]=await fetchCell({k,m,era,rule:force})
 if(id!==seq)return
 r=force
 }
 render(anchor)
 }catch(e){if(id===seq){root.innerHTML='<div class="sCard">資料還沒備妥。請使用已解鎖完整歷史的瀏覽器，等資料讀好再試。<button class="sWide" data-retry42>再試一次</button></div>'}}
 finally{if(id===seq)showBusy(false)}
 }
 root.addEventListener('change',e=>{if(e.target.id==='market42'){m=+e.target.value;load('s42market')}})
 root.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b||b.disabled)return
 const a=b.dataset
 if('retry42'in a)return load()
 if('top42'in a)return root.scrollIntoView({block:'start'})
 if('shape42'in a){k=+a.shape42;return load('s42market')}
 if('example42'in a||'sample42'in a){k=1;m=6;era=2;goal=0;lock=true;return load('s42market')}
 if('era42'in a){era=+a.era42;return load('s42market')}
 if('case42'in a)return root.querySelector('#story42'+a.case42).scrollIntoView({block:'start'})
 if('lock42'in a){lock=!lock;r=(lock?prior:cell.leaders)[goal];choice=[0,0];return render('s42rank')}
 if('goal42'in a){goal=+a.goal42;r=(lock?prior:cell.leaders)[goal];choice=[0,0];return render('s42rank')}
 if('rule42'in a){lock=false;return load('s42rank',+a.rule42)}
 if('next42'in a){const i=+a.next42;choice[i]=(choice[i]+1)%details[r].samples[i].length;const y=b.getBoundingClientRect().top;render();window.scrollBy(0,root.querySelector('[data-next42="'+i+'"]').getBoundingClientRect().top-y)}
 if('chart42'in a){const i=+a.chart42;jump(details[r].samples[i][choice[i]])}
 })
 return load
}

let source42=null,backPos42=null
const panel42=school42($('s42result'),p=>api('shape42',p),q=>{
 backPos42=window.scrollY
 jumpChart(q.id,q.sell,{buy:q.buy,sell:q.sell})
 $('back42').hidden=false
})
function visit42(){
 const y=$('s42result')
 if(!ready||busy||!config){if(current==='compare43'&&show46&&!loaded46&&!opening46)$('months46').textContent='讀取歷史資料中…';y.innerHTML='<div class="sCard">正在讀取股票資料，完成後自動整理。</div>';source42=null;setTimeout(()=>{if(current==='shapes42')visit42()},700);return}
 if(config.mode!=='pack'){source42=null;y.innerHTML='<div class="sCard">看歷史案例需要完整資料。請回到原本已解鎖的瀏覽器，選擇完整歷史。<button class="sWide" data-page="help">查看資料設定</button></div>';return}
 if(source42!==config){source42=config;y.innerHTML='';backPos42=null;panel42()}
 else if(backPos42!=null){const top=backPos42;backPos42=null;setTimeout(()=>scrollTo(0,top),1)}
}

function twin43(root,request,jump){
 const starting=want44
 let state45={a:0,b:2,stock:0,d:21}
 const start45=typeof want45==='boolean'?want45:new URLSearchParams(location.search).get('strategies')==='1'
 function paint45(keep=false){
 const card=root.querySelector('#lab45')
 if(!card||!current44)return
 const temp=document.createElement('div');temp.innerHTML=flips45(current44,state45)
 if(keep){card.querySelector('.ink45').replaceWith(temp.querySelector('.ink45'));card.querySelector('.slide45').value=state45.d}
 else card.innerHTML=temp.innerHTML
 }
 root.addEventListener('change',e=>{
 if(e.target.matches('[data-choice45]')){
 const k=+e.target.dataset.choice45?'b':'a',other=k==='a'?'b':'a'
 if(state45[other]===+e.target.value)state45[other]=state45[k]
 state45[k]=+e.target.value;paint45()
 }
 })
 root.addEventListener('input',e=>{if(e.target.matches('.slide45')){state45.d=+e.target.value;paint45(true)}})
 root.addEventListener('click',e=>{
 const n=e.target.closest('[data-day45],[data-stock45],[data-next45],[data-show45]')
 if(!n||!s||root.getAttribute('aria-busy')==='true')return
 const d=n.dataset
 if('day45'in d){state45.d=+d.day45;return paint45(true)}
 if('stock45'in d){state45.stock=+d.stock45;return paint45()}
 if('next45'in d){at=(at+1)%s.pairs.length;focus=-1;state45.d=21}
 shown=3;mode=0;state45.stock=Math.max(0,focus);render('lab45')
 })
let want=starting||start45,state44={stock:0,buy:0,sell:20},current44
 function update44(keep=false){
 const card=root.querySelector('#lab44')
 if(!card||!current44)return
 const range=card.querySelector('input')
  if(keep){
 const temp=document.createElement('div');temp.innerHTML=timing44(current44,state44)
 for(const sel of ['.pay44','.dTabs'])card.querySelectorAll(sel).forEach((el,i)=>{el.innerHTML=temp.querySelectorAll(sel)[i].innerHTML})
 return
 }
 const open=card.querySelector('details')?.open
 card.innerHTML=timing44(current44,state44)

 if(open)card.querySelector('details').open=true
 }
 root.addEventListener('input',e=>{if(e.target.matches('.sell44')){state44.sell=+e.target.value;update44(true)}})
 function reset44(){state44={stock:0,buy:0,sell:20}}
 let k=0,m=0,era=1,at=0,shown=0,focus=-1,entry=0,mode=0,s=null,nonce=0
 const pc=v=>v==null?'—':(v>0?'+':'')+v.toFixed(2)+'%',dt=d=>String(d).replace(/^(....)(..)(..)$/,'$1/$2/$3'),fmt=x=>x.toLocaleString('zh-TW')
 const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
 const names=['突破回踩','放量起漲','跌回再上'],labels=['突破後守住','量增價也漲','跌回後再突破'],tone=['#007469','#b8541d']
 const shapes=[[28,15,25,16,22,9,4,9,15,11],[27,24,28,23,25,21,24,22,20,4],[29,16,22,17,24,8,13,25,23,9]]
 const help=['原本漲過 100 元，回到 101 元附近，收盤仍守在 100 元上方。','平常 500 張，今天至少 1,000 張，股價一天漲了 3% 以上。','原本漲過 100 元，昨天掉到 98 元，今天收在 102 元。']
 const markets=['不限環境，配對的兩檔仍須屬於相同的大盤走勢。','剛從 60 天均價附近回到上方。','漲勢平穩，超過或剛好一半股票高過均價。','大盤往上，但近 60 天曾從高點跌至少 6%。','這 20 天大盤已經漲了至少 8%。','大盤上漲，站上均價的股票卻不到一半。','大盤還在 60 天均價上方，近 20 天沒漲。','近 20 天有漲，卻還沒站上 60 天均價。','大盤在 60 天均價或以下，近 20 天也沒漲。']
 const bar=(attr,a,i)=>'<div class="dTabs">'+a.map((v,j)=>'<button data-'+attr+'="'+j+'" aria-pressed="'+(i===j)+'">'+v+'</button>').join('')+'</div>'
 const rule=(q,v)=>v==null?'—':v.toFixed(2)+([0,12].includes(q)?' 倍':'%')
 const card=(id,html)=>'<article class="dCard" id="'+id+'">'+html+'</article>'
 const svg=j=>'<svg viewBox="0 0 94 37" aria-hidden="true"><path d="M3 16H91" stroke="#89b0b0" stroke-dasharray="3 3"/>'+(j===1?shapes[j].map((v,i)=>'<rect x="'+(i*9.4+3)+'" y="'+(i===9?15:29+i%2*2)+'" width="5" height="'+(i===9?20:6-i%2*2)+'" fill="#f1b669"/>').join(''):'')+'<polyline fill="none" stroke="#077769" stroke-width="2.6" stroke-linejoin="round" points="'+shapes[j].map((v,i)=>(4+i*9.4)+','+v).join(' ')+'"/><circle cx="88.6" cy="'+shapes[j].at(-1)+'" r="3.5" fill="#ed8e32"/></svg>'
 function graph(pair){
 const day=[0,1,5,20][shown],intraday=mode>1,minute=!!pair[0].tapes&&!!pair[1].tapes
 const title=mode===0?'兩檔都從發現日收盤 0% 開始比。':mode===1?'1 倍是發現日前 19 天的平均量。':minute?'線是每分鐘收盤相對發現日收盤的漲跌，底下是每 15 分鐘的成交量。':'三點依序為隔日開盤、約 09:05 和約 09:15，虛線只連接取樣價。'
 const until=intraday?270:20+day
 const seq=pair.map(p=>mode===0?p.curve.slice(0,until+1).map((y,i)=>[i,y]):mode===1?p.vol.slice(0,until+1).map((y,i)=>[i,y]):minute?p.tapes[mode-2].line:[[0,p.open],[90,p.factors[6]],[270,p.factors[7]]])
 const values=seq.flat().map(z=>z[1]).filter(Number.isFinite),lo=Math.min(0,...values),hi=Math.max(mode===1?1:.1,...values),X=i=>39+265*i/until,Y=v=>121-100*(v-lo)/(hi-lo||1)
 const axis=intraday?(minute?['09:00','11:15','13:30']:['開盤','約 09:05','約 09:15']):['前 20 天',day?'發現':'前 10 天',day?'第 '+day+' 天':'發現日']
 const last=intraday&&minute?180:121
 let path='<svg viewBox="0 0 312 '+(last+25)+'" class="dGraph" role="img" aria-label="'+title+'">'
 for(const a of [hi,(hi+lo)/2,lo])path+='<text x="35" y="'+(Y(a)+3)+'" text-anchor="end">'+a.toFixed(1)+(mode===1?'倍':'%')+'</text><path d="M39 '+Y(a)+'H304" stroke="#dbe8ed"/>'
 path+='<path d="M39 '+Y(mode===1?1:0)+'H304" stroke="#6e93a1" stroke-dasharray="3 3"/>'
 if(day&&!intraday)path+='<path d="M'+X(20)+' 16V126" stroke="#87a0ab" stroke-dasharray="3 3"/>'
 for(const [i,xy] of seq.entries()){
 let dots='',line=''
 const alpha=focus<0||focus===i?1:.13
 for(const [u,v] of xy){
 if(!Number.isFinite(v))continue
 line+=(line?'L':'M')+X(u).toFixed(1)+' '+Y(v).toFixed(1)
 if(!minute&&intraday||u===until)dots+='<circle cx="'+X(u)+'" cy="'+Y(v)+'" r="3" fill="'+tone[i]+'"/>'
 }
 path+='<g opacity="'+alpha+'"><path data-line43="'+i+'" d="'+line+'" stroke="transparent" stroke-width="12" fill="none"/><path data-line43="'+i+'" d="'+line+'" stroke="'+tone[i]+'" fill="none" stroke-width="'+(intraday&&minute?1.6:2.4)+'" stroke-linejoin="round" '+(i||intraday&&!minute?'stroke-dasharray="5 3"':'')+'/>'+dots
 if(intraday&&minute){
 const v=pair[i].tapes[mode-2].bars,max=Math.max(1,...pair.flatMap(p=>p.tapes[mode-2].bars))
 path+=v.map((n,j)=>'<rect x="'+(40+j*14.6+i*6)+'" y="'+(177-n/max*43)+'" height="'+(n/max*43)+'" width="5.5" fill="'+tone[i]+'"/>').join('')
 }
 path+='</g>'
 }
 return path+axis.map((v,i)=>'<text x="'+[39,(!intraday&&day?Math.min(220,X(20)):intraday&&!minute?X(90):171),304][i]+'" y="'+(last+18)+'" text-anchor="'+['start','middle','end'][i]+'">'+v+'</text>').join('')+'</svg><p>'+title+'</p>'
 }
 function render(anchor){
 const pairs=s.pairs,sample=pairs[at],valid=sample?.every(q=>q.tapes),pair=at%2?[sample?.[1],sample?.[0]]:sample
 const c=s.counts,n=s.complete
 let html=card('d43start','<h2>先挑一種走勢</h2><div class="dTypes">'+names.map((name,j)=>'<button data-k43="'+j+'" aria-pressed="'+(j===k)+'">'+svg(j)+'<b>'+name+'</b><small>'+labels[j]+'</small></button>').join('')+'</div><p class="dEx">'+help[k]+'</p><div class="dLine"><label for="dEnv">當時大盤</label><select id="dEnv">'+s.markets.map((v,i)=>'<option value="'+i+'" '+(m===i?'selected':'')+'>'+v+'</option>').join('')+'</select></div><p>'+markets[m]+'</p>'+bar('era43',['長期日線','分 K 期間','2025 起'],era)+'<small>'+dt(s.from)+' 至 '+dt(s.last)+' · '+fmt(n)+' 次完整觀察</small>')
 if(pair){
 html+=card('d43pair','<div class="dLine"><h2>兩檔後來怎麼走？</h2>'+(pairs.length>1?'<button data-more43>換一對 ↻</button>':'')+'</div><p>同樣是「'+s.markets[pair[0].g]+'」。先看發現前的線，再揭曉後來的變化。</p><div class="dLegend">'+pair.map((p,i)=>'<button data-focus43="'+i+'" aria-pressed="'+(focus===i)+'" style="--hue:'+tone[i]+'"><b>'+(i?'┅':'━')+' '+p.id+' '+esc(p.name)+'</b><small>'+dt(p.day)+'</small></button>').join('')+'</div>'+bar('mode43',valid?['日線','成交量','當天分 K','隔天分 K']:era?['日線','成交量','隔天早盤']:['日線','成交量'],mode)+graph(pair)+(mode<2?bar('show43',['發現日','隔天','5 天後','20 天後'],shown):'')+(shown===0?'<button class="dAction" data-show43="3">揭曉 20 天結果　→</button><button class="dAction" data-go44>在圖上試買賣　↗</button>':'')+
 '<button data-go44 '+(shown!==3?'hidden':'')+'>在圖上試買賣 ↓</button><div class="dPair">'+pair.map((p,i)=>'<div><b>'+p.id+' '+(shown===3?(p.type?'先失守':'先大漲'):mode<2?pc(p.curve[20+[0,1,5,20][shown]]):'')+'</b><p>關鍵價 '+p.support.toFixed(2)+' 元<br>收盤 '+p.price.toFixed(2)+' 元</p>'+(shown===3?'<p>第 '+p.when+' 天'+(p.type?'跌破關鍵價':'漲到 20%')+'<br>第 20 天 '+pc(p.ret)+'</p>':'')+(jump?'<button data-open43="'+i+'">看個股圖 ›</button>':'')+'</div>').join('')+'</div><p>點走勢線或股票名稱能單獨看一條線，再點恢復。配對刻意各挑一個大漲和失守例子，不能用這兩檔推算勝率。</p>')
 current44=pair;html+="<button data-show45>比較兩種買賣策略　↗</button>";if(shown===3)html+=card('lab45',flips45(pair,state45))
 if(shown===3)html+=card('lab44',timing44(pair,state44))
 if(shown===3)html+=card('d43buy','<h2>如果換個時間買呢？</h2>'+bar('entry43',['次日開盤','約 09:15','等回踩'],entry)+'<p>'+['發現後下一個交易日開盤試買。','取隔天 09:15 至 09:25 第一筆可用開盤價。','等最多 3 天，股價回到發現日收盤價或以下，收盤守住才在下一個開盤買。'][entry]+'</p><div class="dPair">'+pair.map(p=>{const z=p.practice[entry];return '<div><b>'+p.id+'</b>'+(z?'<small>'+dt(z.date)+'<br>'+z.price.toFixed(2)+' 元 × '+fmt(z.qty)+' 股</small><b>'+(z.net>=0?'+':'')+fmt(Math.round(z.net))+' 元</b>':'<p>無法試買</p>')+'</div>'}).join('')+'</div><p>每檔最多 20 萬，買整張。一起用發現後第 20 天收盤估算損益，含手續費、稅及滑價。太貴、缺資料、接近漲跌停或沒有回踩就不買。這是單筆試算，不是帳戶績效。</p>')
 }else html+=card('d43pair','<h2>這組找不到完整配對</h2><p>試試全部行情或較長期間。統計仍包含符合條件的事件。</p>')
 const q=100/(n||1)
 html+=card('d43odds','<h2>同樣走勢，後來有幾次大漲？</h2><p>只計有完整 20 天日線的 '+fmt(n)+' 次訊號。每次都從發現那天的收盤價開始算。</p><div class="dStrip">'+c.slice(0,3).map((v,i)=>'<i style="width:'+v*q+'%"></i>').join('')+'</div>'+['先漲到 20%','先跌破關鍵價','其他走法'].map((lbl,i)=>'<div class="dLine dCount"><span>'+lbl+'</span><span>'+fmt(c[i])+' 次</span><b>'+(n?(c[i]*q).toFixed(1)+'%':'—')+'</b></div>').join('')+'<details><summary>怎麼分？哪些沒算？</summary><p>先看發現後 5 天，有沒有收盤跌破關鍵價。如果比漲到 20% 更早發生，就算失守。否則只要 20 天內有一天收盤漲到 20%，就算大漲。兩邊都沒碰到的歸其他。這是走勢發生比例，沒有扣交易費用，也不是買進勝率。</p><p>關鍵價是突破前 20 天的最高價。放量起漲若當天沒創新高，改用當天低點，失守代表起漲失敗。還不滿 20 天有 '+c[3]+' 次，日線不完整有 '+c[4]+' 次，未放入分母。</p></details>')
 const stat=(i)=>{const v=s.stats[i];return '<div><span>'+s.fields[i]+'</span>'+v.map(([n,count])=>'<b>'+rule(i,n)+'<small>'+fmt(count)+' 筆</small></b>').join('')+'</div>'}
 const timed=!!s.stats[8][0][1]||!!s.stats[8][1][1]
 html+=card('d43common','<h2>大漲和失守，差在哪裡？</h2><p>把兩邊的數字從小排到大，看最中間的位置。例子裡的 2 倍，表示成交量是平常的兩倍。</p><div class="dFacts"><div><span>發現當天</span><b>先大漲</b><b>先失守</b></div>'+[0,1,2,3,4,5].map(stat).join('')+'<div><span>隔天才知道</span><b>先大漲</b><b>先失守</b></div>'+[6,7].map(stat).join('')+(timed?'<div><span>分 K 拆解</span><b>先大漲</b><b>先失守</b></div>'+[8,9,10,11,12].map(stat).join(''):'')+'</div><p>收在當天最高點是 100%，最低是 0%。成交量和前 19 天平均比。隔天價格以發現日收盤為基準，分 K 從 2023/05/23 才有，只有能核對的資料才列入。</p>'+(timed?'<p>早盤量與前十個交易日同時段平均相比，至少七天可用。均價以每分鐘收盤按成交量加權估計。</p>':'<p>手機使用已解鎖的開盤後兩段價格摘要，各取該時間起 10 分鐘內第一筆可用開盤價。逐分鐘走勢和盤中成交量只在電腦研究報告顯示。</p>')+'<button class="dAction" data-top43>回去換一種走勢 ↑</button>')
 root.innerHTML=html
 if(anchor)root.querySelector('#'+anchor)?.scrollIntoView({block:'start'})
 }
 async function load(anchor){
 const id=++nonce;at=shown=mode=0;focus=-1
 if(!s)root.innerHTML='<article class="dCard">正在比對歷史走勢，第一次需要一些時間。</article>'
 root.setAttribute('aria-busy','true')
 try{let result
 for(let a=0;a<4;a++)try{result=await request({k,m,era});break}catch(e){if(a===3||!String(e.message).includes('處理中'))throw e;await new Promise(r=>setTimeout(r,700))}
 if(id!==nonce)return
 s=result;reset44();const rank44=pair=>pair.reduce((a,z)=>a+Number(z.plot.three.every(t=>t?.valid)&&z.plot.sales[18]?.valid&&z.plot.sales[19]?.valid&&z.plot.sales[9]?.valid),0);s.pairs.sort((a,b)=>rank44(b)-rank44(a));if(want){want=false;shown=3;render(start45?'lab45':'lab44')}else render(anchor)
 }catch(e){if(id===nonce)root.innerHTML='<article class="dCard">這次未能整理行情，請等資料讀完再試。<button class="dAction" data-retry43>再試一次</button></article>'}
 finally{if(id===nonce)root.setAttribute('aria-busy','false')}
 }
 root.addEventListener('change',e=>{if(e.target.id==='dEnv'){m=+e.target.value;load('d43start')}})
 root.addEventListener('click',e=>{
 const pt=e.target.closest('[data-point44]')
 if(pt){const i=+pt.dataset.point44;if(i<3)state44.buy=i;else state44.sell=i-1;return update44()}
 const line=e.target.closest('[data-line43]');if(line){focus=focus===+line.dataset.line43?-1:+line.dataset.line43;return render('d43pair')}
 const button=e.target.closest('button');if(!button||root.getAttribute('aria-busy')==='true')return
 const d=button.dataset
 if('next44'in d){reset44();at=(at+1)%s.pairs.length;mode=0;focus=-1;return render('lab44')}
 if('top43'in d)return root.scrollIntoView({block:'start'})
 if(button.closest('#lab44')){
 if('stock44'in d)state44.stock=+d.stock44
 if('buy44'in d)state44.buy=+d.buy44
 if('sell44'in d)state44.sell=+d.sell44
 if('reset44'in d)reset44()
 return update44()
 }
 if('go44'in d){shown=3;mode=0;state44.stock=Math.max(0,focus);return render('lab44')}
 if('retry43'in d)return load()
 if('top43'in d)return root.scrollIntoView({block:'start'})
 if('k43'in d){k=+d.k43;return load('d43pair')}
 if('era43'in d){era=+d.era43;return load('d43start')}
 if('entry43'in d){entry=+d.entry43;return render('d43buy')}
 if('show43'in d){shown=+d.show43;mode=0}
 else if('more43'in d){at=(at+1)%s.pairs.length;shown=mode=0;focus=-1}
 else if('focus43'in d){focus=focus===+d.focus43?-1:+d.focus43}
 else if('mode43'in d)mode=+d.mode43
 else if('open43'in d){const p=s.pairs[at][at%2?1-(+d.open43):+d.open43];return jump(p.id,shown===3?p.to:p.day)}
 else return
 render('d43pair')
 })
 return load
}

function timing44(pair,state){
 const {stock,buy,sell}=state,q=pair[stock],{three,sales,base}=q.plot,points=[...three,...sales],x=three[buy],y=sales[sell-2]
 const labels=['開盤','約 09:05','約 09:15']
 const cash=n=>n==null?'—':(Math.round(n)>0?'+':'')+Math.round(n).toLocaleString('zh-TW')
 const day=d=>String(d).slice(4,6)+'/'+String(d).slice(6,8)
 const fee=n=>Math.max(20,n*.001425*.6125)+n*.0005
 const gain=(a,b)=>a?.valid&&b?.valid?b.v*997-fee(b.v*1000)-a.v*1000-fee(a.v*1000):null
 const net=gain(x,y),orig=gain(three[0],sales[18])
 const X=i=>i<3?17+34*i:116+(i-3)*179/19
 const nums=[base,...points.filter(Boolean).map(z=>z.v)],lo=Math.min(...nums),hi=Math.max(...nums)
 const Y=z=>124-90*(z-lo)/(hi-lo||1)
 const line=points.map((z,i)=>!z?'':(points[i-1]?'L':'M')+X(i)+' '+Y(z.v)).join('')
 let graph='<svg viewBox="0 0 312 166" role="group" aria-label="點左邊換買點，點右邊換賣點"><rect x="1" y="19" width="99" height="119" fill="#5defc6" opacity=".07" rx="8"/><path d="M2 '+Y(base)+'H309" stroke="#93aebd" stroke-dasharray="3 5"/><path d="M106 17V138" stroke="#547182"/><path d="'+line+'" fill="none" stroke="#bcd6e0" stroke-width="1.7" stroke-linejoin="round"/>'
 const label=(xx,yy,v,col,align='middle')=>'<text text-anchor="'+align+'" x="'+xx+'" y="'+yy+'" fill="'+col+'" style="font:600 11px sans-serif;fill:'+col+'">'+v+'</text>'
 for(const [i,s,col] of [[buy,'買','#88f2d2'],[sell+1,'賣','#ffc783']]){
 const z=points[i];if(!z)continue
 graph+='<path d="M'+X(i)+' 17V'+Y(z.v)+'" stroke="'+col+'" stroke-width="1.2"/>'+label(Math.min(281,Math.max(i<3?31:151,X(i))),12,s+' '+z.px.toFixed(2),col)
 }
 for(const [i,z] of points.entries()){
 const color=i<3?'#88f2d2':'#ffc783',active=i===buy||i===sell+1
 if(z)graph+='<circle cx="'+X(i)+'" cy="'+Y(z.v)+'" r="'+(active?5:i<3?3.5:2.2)+'" fill="'+(z.valid?color:'#79909e')+'" stroke="'+(active?'white':'none')+'" stroke-width="1.6"/>'
 }
 for(const [i,a] of [[0,'開'],[1,':05'],[2,':15'],[6,'5 天'],[11,'10 天'],[21,'20 天']])graph+=label(X(i),154,a,'#cfe3ee')
 for(let i=0;i<points.length;i++){
 const l=i?(X(i-1)+X(i))/2:0,r=i===points.length-1?312:(X(i)+X(i+1))/2
 graph+='<rect data-point44="'+i+'" x="'+l+'" width="'+(r-l)+'" y="0" height="162" fill="transparent"/>'
 }
 graph+='</svg>'
 const tab=(name,i,b,selected,amount)=>'<button data-'+name+'="'+i+'" aria-pressed="'+selected+'">'+b+(amount===undefined?'':'<small>'+cash(amount)+'</small>')+'</button>'
 const info=(z,s)=>'<span>'+s+'<strong>'+(z?day(z.date)+' · '+z.px.toFixed(2):'缺資料')+'</strong></span>'
 return '<div class="dLine"><h2>換個買賣點，差多少？</h2><button data-reset44>重設</button></div><div class="dTabs">'+pair.map((z,i)=>tab('stock44',i,z.id+' · '+(z.type?'先失守':'先大漲'),i===stock)).join('')+'</div>'+
 '<div class="pay44"><small>'+q.id+'　'+String(q.next).slice(0,4)+' 年 · 1 張扣費後</small><b aria-live="polite">'+(net==null?'這一筆無法估算':cash(net)+' 元')+'</b><span class="vs44">'+(net!=null&&orig!=null?'相較開盤買、第 20 天賣　'+cash(net-orig)+' 元':'缺價或接近漲跌停，無法比較')+'</span>'+graph+
 '<div class="legend44">'+info(x,'買 · '+labels[buy])+info(y,'賣 · 第 '+sell+' 天開盤')+'</div></div>'+
 '<p class="hint44">點左邊三個點換買價，點右邊換賣日。下方是各選法扣費後的損益。</p>'+
 '<b>哪時候買？</b><div class="dTabs">'+three.map((z,i)=>tab('buy44',i,labels[i],i===buy,gain(z,y))).join('')+'</div><b>哪一天賣？</b><div class="dTabs">'+[5,10,20,21].map(i=>tab('sell44',i,i+' 天',i===sell,gain(x,sales[i-2]))).join('')+'</div>'+
 '<input class="sell44" aria-label="賣出日" type="range" min="2" max="21" value="'+sell+'">'+
 '<div class="dLine"><button data-next44>換一對案例 ↻</button><button data-top43>換走勢 ↑</button></div><details><summary>為什麼股票漲了，還是會賠？</summary><p>例如昨天收 100 元，早盤追到 106 元，後來賣 105 元。比昨天漲 5%，但你每股少拿 1 元，買一張先虧 1,000 元，還要扣交易費用。</p><p>左側放大隔天早盤，取開盤及 09:05、09:15 起各 10 分鐘內第一筆可用開盤價。右側取第 2 至 21 個交易日開盤。第 1 天買、滿 20 天後賣，對應第 21 天開盤。虛線是發現日收盤，連線只表示取樣點。圖和損益按買進日換算除權息，標價為當天價格。</p><p>單獨比較 1,000 股，不受帳戶 20 萬限制。已扣雙邊手續費、滑價及賣出稅。灰點或缺價不能估算。這是事後練習，不能回頭挑最好的價當回測。</p></details>'
}


function gain45(q,j){
 const {three,sales,base}=q.plot,open=three[0],am=three[2]
 const costs=v=>v>0?Math.max(20,v*.001425*.6125)+v*.0005:0,net=v=>v*.997-costs(v)
 const lots=6
 const orders=j===1?[[open,3],[am,3]]:j===5?[[am,2],[q.late45?.[0],2],[q.late45?.[1],2]]:[[am,lots]]
 if(!orders.every(([p])=>p?.valid))return null
 const paid=orders.reduce((v,[p,n])=>{const x=p.v*n*1000;return v+x+costs(x)},0)
 let exits=j===2?[[11,3],[21,3]]:j===3?[[16,3],[21,3]]:[[21,lots]]
 if(j===4){
 let peak=paid
 for(let i=1;i<20;i++){
 const close=(1+q.curve[20+i]/100)*base*lots*1000
 peak=Math.max(peak,close)
 if(close<=paid*.95||peak>=paid*1.10&&close<=peak*.95){exits=[[i+1,lots]];break}
 }
 }
 let proceeds=0,left=lots,series=[]
 const sold=[]
 for(let day=1;day<=21;day++){
 const t=sales[day-2]
 for(const [at,n] of exits)if(at===day){
 if(!t?.valid)return null
 proceeds+=net(t.v*n*1000);left-=n;sold.push(day)
 }
 if(left&&day>20)return null
 const value=left?net(left*1000*base*(1+q.curve[20+day]/100)):0
 series.push(proceeds+value-paid)
 }
 return {series,sold,paid,profit:proceeds-paid,ret:(proceeds/paid-1)*100}
}
function flips45(pair,st){
 const q=pair[st.stock],names=['CB 一次買','開盤分買','10 天先賣半','15 天先賣半','漲多後回落','穩530 分買']
 const desc=['隔天約 09:15 買，滿 20 天後賣。','開盤和約 09:15 各買一半，滿 20 天後賣。','約 09:15 買，滿 10 天、20 天各賣一半。','約 09:15 買，滿 15 天、20 天各賣一半。','約 09:15 買，收盤跌 5% 或先漲 10% 後從高點回落 5% 就準備賣，最晚滿 20 天賣。','約 09:15、10:00、12:00 各買兩張，滿 20 天後賣。']
 if(!q.late45){names.pop();if(st.a===5)st.a=st.b===0?2:0;if(st.b===5)st.b=st.a===2?0:2}
 const sels=[st.a,st.b],color=['#79eed0','#ffc179'],sets=names.map((x,i)=>gain45(q,i)),plots=sels.map(i=>sets[i])
 const fmt=n=>n==null?'無法試算':(Math.round(n)>0?'+':'')+Math.round(n).toLocaleString('zh-TW')
 const button=(i,selected)=>'<button data-stock45="'+i+'" aria-pressed="'+selected+'">'+pair[i].id+' · '+(pair[i].type?'先失守':'先大漲')+'</button>'
 const day=st.d,nums=plots.flatMap(t=>t?.series||[]),lo=Math.min(...nums,0),hi=Math.max(...nums,1),x=i=>18+i*13.95,y=n=>133-106*(n-lo)/(hi-lo)
 const diff=plots.every(Boolean)?plots[1].series[day-1]-plots[0].series[day-1]:null
 let g='<svg class="canvas45" viewBox="0 0 316 166" role="group" aria-label="點任一天查看兩種損益">'
 for(const v of [hi,(hi+lo)/2,lo,0])g+='<path d="M12 '+y(v)+'H306" stroke="#f0ffff" opacity="'+(v===0?.67:.12)+'" stroke-dasharray="'+(v===0?'4 3':'none')+'"/>'
 g+='<path d="M'+x(day-1)+' 20V138" stroke="#e4fffe" opacity=".55"/>'
 for(const [k,p] of plots.entries())if(p){
 g+='<path d="'+p.series.map((v,i)=>(i?'L':'M')+x(i)+' '+y(v)).join('')+'" fill="none" stroke="'+color[k]+'" stroke-width="2.4" stroke-linejoin="round" '+(k?'stroke-dasharray="5 3"':'')+'/>'
 for(const s of p.sold)g+='<rect x="'+(x(s-1)-3.5)+'" y="'+(y(p.series[s-1])-3.5)+'" width="7" height="7" fill="'+color[k]+'"/>'
 g+='<circle cx="'+x(day-1)+'" cy="'+y(p.series[day-1])+'" r="'+(k?3.5:6)+'" fill="'+color[k]+'" stroke="#fff"/>'
 }
 for(const i of [1,5,10,15,21])g+='<text x="'+x(i-1)+'" y="154" text-anchor="middle" style="fill:#ceebf1;font-size:11px">'+i+'日</text>'
 g+='<text x="12" y="12" style="fill:#ceebf1;font-size:10px">最高 '+fmt(hi)+'　最低 '+fmt(lo)+' 元</text>'
 for(let i=0;i<21;i++)g+='<rect data-day45="'+(i+1)+'" x="'+(x(i)-7)+'" width="14" height="164" fill="transparent"/>'
 g+='</svg>'
 const choice=(j,k)=>'<label>'+['A','B'][k]+'<select data-choice45="'+k+'" aria-label="策略 '+['A','B'][k]+'">'+names.map((s,i)=>'<option value="'+i+'" '+(j===i?'selected':'')+'>'+s+'</option>').join('')+'</select></label>'
 return '<div class="dLine"><h2>同一檔，哪種買賣法賺得多？</h2><button data-next45>換一對</button></div><div class="dTabs">'+pair.map((p,i)=>button(i,i===st.stock)).join('')+'</div><div class="choose45">'+sels.map(choice).join('')+'</div><div class="ink45"><small>'+q.id+'　'+String(q.next).replace(/(....)(..)(..)/,'$1/$2/$3')+' · 6 張 · 第 '+day+' 天</small><strong>'+(diff==null?'資料不足，請換選法':Math.round(diff)===0?'兩種損益相同':(diff>0?'B':'A')+' 多 '+Math.abs(Math.round(diff)).toLocaleString('zh-TW')+' 元')+'</strong>'+g+'<div class="duo45">'+plots.map((p,i)=>'<div style="color:'+color[i]+'">'+(i?'┄ B':'━ A')+' '+names[sels[i]]+'<b>'+fmt(p?.series[day-1])+(p?' 元':'')+'</b><small>'+(p?'第 '+p.sold.join('、')+' 天賣':'缺價或接近漲跌停')+'</small></div>').join('')+'</div></div><input type="range" class="slide45" aria-label="觀察第幾天" min="1" max="21" value="'+day+'"><p>點線或滑動看每天的損益。方塊是賣點，賣完後金額就不再變動。</p>'+
 sels.map((i,j)=>'<p><b>'+['A','B'][j]+'　</b>'+desc[i]+'</p>').join('')+
 '<details><summary>怎麼算？為什麼只看這一檔？</summary><p>每種都用 6 張，方便分成兩份或三份。這是選定案例的買賣練習，不套用資金上限或大盤篩選。例子是刻意選的一漲一跌，無法代表帳戶績效。</p><p>每天按收盤估算扣費後賺賠，滿期或觸發後用隔日開盤價，缺價或接近漲跌停不推算。售出當天用實際模擬售價，已扣手續費、稅與滑價。第 1 天買入，滿 20 天等於第 21 天開盤賣。'+(q.late45?'三批買取各時點後 10 分鐘內第一筆分鐘開盤價。':'手機摘要只含開盤及約 09:05、09:15。10 點和中午的分買實例可在電腦報告看。')+'</p></details><button data-top43>回去換走勢 ↑</button>'
}


let source43=null,backPos43=null,wait43
const duo43=twin43($('duel43'),p=>api('duel43',p),(id,d)=>{
 backPos43=window.scrollY
 jumpChart(id,d)
 $('back43').hidden=false
})
function visit43(){
 clearTimeout(wait43)
 if(current!=='compare43')return
 toggle46(show46)
 const y=$('duel43')
 if(!ready||busy||!config){if(current==='compare43'&&show46&&!loaded46&&!opening46)$('months46').textContent='讀取歷史資料中…';y.innerHTML='<div class="dCard">正在讀取歷史資料，完成後自動比對。</div>';source43=null;wait43=setTimeout(visit43,600);return}
 if(config.mode!=='pack'){toggle46(false);source43=null;y.innerHTML='<div class="dCard">請用原本已解鎖的瀏覽器，選擇完整歷史資料。<button class="dAction" data-page="help">查看資料設定</button></div>';return}
 if(show46){open46();return}
 if(source43!==config){source43=config;y.innerHTML='';backPos43=null;duo43()}
 else if(backPos43!=null){const y=backPos43;backPos43=null;setTimeout(()=>scrollTo(0,y),5)}
}

function compare65(data,s){
 const {groups,dates,shared,best}=data.lab65
 const r=groups[s.pick],base=groups[s.peer],pc=v=>(v>0?'+':'')+v.toFixed(2)+'%',pct=v=>v.toFixed(2)+'%',date=v=>String(v).replace(/(....)(..)(..)/,'$1/$2/$3')
 const btn=(k,j,name,on=s[k]===j)=>'<button type="button" data-opt65="'+k+'" data-v65="'+j+'" aria-pressed="'+on+'">'+name+'</button>'
 const series=r.months,at=s.at<0?series.length-1:s.at
 const path=[[0,100,100,100],...series.map(([d,v,b],i)=>[d,v,b,base.months[i][1]])]
 const lo=Math.min(...path.flatMap(x=>x.slice(1))),hi=Math.max(...path.flatMap(x=>x.slice(1)))
 const xx=i=>8+i*288/(path.length-1),yy=v=>120-(v-lo)*108/(hi-lo)
 const line=(k,col,dash='')=>'<polyline fill="none" stroke="'+col+'" stroke-width="2.5" stroke-dasharray="'+dash+'" points="'+path.map((v,i)=>xx(i)+','+yy(v[k])).join(' ')+'"/>'
 const row=(k,a,b)=>'<div class="row65"><span>'+k+'</span><b>'+a+'</b><b>'+b+'</b></div>'
 const id=x=>x.id
 const methods=['維持原本的買進名單。','只讓第一、三路錯開，第二路照常買。','站上 20 日平均價的股票不到一半時，三路才錯開。','只跳過分到別路又常跟持股一起跌的股票。','該路從高點跌超過 5% 時才錯開。','本來要跳過的股票改成少買四分之一。','本來要跳過的股票改成買一半。','零股預算每滿一萬元可拆一批，最多三批。']
 const brief=['行情偏冷又落後大盤的新股少買四分之一。該路資產跌離高點超過 8% 時再少買兩成。剩不到一萬元就不補零股。','第一路偏冷就少買四分之一，不補小單。第二路跌深少買，第三路跌深或冷時落後都少買。後兩路零股門檻為三千元。零股合批。','沿用 EI，常跟持股同跌的股票再少買八分之一。','沿用 EI，並讓三路避開不同類型的股票。']
 const fam=['用 EI 的預算，零股合批。','用 EK 的預算，零股合批。','用 EJ 的分路預算，常同跌時再少買八分之一。','用 EK 的預算，改成 20、60、20 萬，零股合批。']
 const co=r.compare[s.peer],picks=data.lab65.choices
 const month=m=>String(m).replace(/(....)(..)/,'$1/$2')
 const case65=s.scene||0,sp=[r.ret,r.block[2],r.rm5,r.joint][case65],bm=[137.44,r.block[3],137.44,88.84][case65]
 const scale=Math.max(100+sp,100+bm,100)
 const line65=(title,n,color)=>'<div><b>'+title+'</b><span><i style="width:'+Math.max(0,(100+n)*100/scale)+'%;background:'+color+'"></i></span><strong>'+(100+n).toFixed(1)+' 萬</strong></div>'
 let out='<div id="lab65"><h3>少了大漲行情，還能贏嗎？</h3><small>選一組，用 100 萬元試試不同情況。</small><div class="chips65 four65">'+['EI 控預算','EJ 合小單','EK 防同跌','EL 分開選'].map((n,i)=>btn('pick',i,n)).join('')+'</div>'
 out+='<label><small>4 組原方案與 32 種新組合 ▾</small><select data-select65="pick" aria-label="選擇研究配置">'+groups.map((x,i)=>'<option value="'+i+'" '+(s.pick===i?'selected':'')+'>'+x.id+'　'+x.title+'</option>').join('')+'</select></label>'
 out+='<div class="chips65 two65">'+['全段歷史','扣最強半年','去最賺五檔','跳過 2025 再去三檔'].map((n,i)=>btn('scene',i,n,case65===i)).join('')+'</div>'
 out+='<section class="hero65"><small>'+r.id+'　分 K 累積報酬</small><div><b>'+pc(sp)+'</b><span>'+(sp>bm?'領先':'落後')+'大盤 '+Math.abs(sp-bm).toFixed(2)+' 個百分點</span></div><small>'+['2023/05/23 至 2026/12/18','雙方扣掉 '+month(r.block[0])+' 至 '+month(r.block[1]),'排除 '+r.top.join('、'),'排除 2025 年及 '+r.top.slice(0,3).join('、')][case65]+'</small></section>'
 out+='<section class="budget65">'+line65(r.id,sp,'#087863')+line65('大盤',bm,'#bf6b23')+'</section><small>'+['這是已看過的歷史，沒有把這些獲利存進帳戶。','找出相對大盤最強的連續六個完整月份，雙方都扣掉該段後重算。只拆解報酬，不重排交易。','拿掉事後最賺的五支股票，釋出的錢可買其他股票。','2025 年前後分開重跑再合計，兩段都避開原本最賺的三支股票。'][case65]+'</small>'
 out+='<h3>新組合，各有什麼強項？</h3><div class="chips65 two65">'+['近期報酬高','交易勝率高','回撤小','持股重疊低'].map((n,j)=>btn('pick',picks[j],groups[picks[j]].id+' · '+n)).join('')+'</div><small>快捷鍵依分 K 全段結果挑選。以下比較都使用全段歷史。</small>'
 out+='<details><summary>'+r.id+' 如何分配預算？</summary><div class="split65">'+r.parts.map(([v,c],j)=>'<div style="flex:'+v+'">第 '+(j+1)+' 路<br><b>'+v+' 萬</b><br>單檔 '+c+' 萬</div>').join('')+'</div><p>'+(s.pick<4?brief[s.pick]:fam[r.family]+methods[Math.floor((s.pick-4)/4)])+'</p><p>市場偏冷指站在各自 20 日均價以上的股票不到 45%。常同跌指近 40 天至少有 3 天和持股各跌至少 2%。</p><p>錯開時，第一路跳過波動較大又領先的股票，第二路跳過波動較大又落後的股票，第三路跳過波動小的股票。合批通常按每 1.5 萬元拆一批，最少一批，最多三批。切換研究不會更改帳戶。</p></details>'
 out+='<h3>贏大盤，有賺到錢嗎？</h3><small>'+r.id+' 近 42 個完整月份。大盤跌 5%，策略跌 2%，這個月贏了大盤，帳戶還是虧錢。</small>'+row('大盤行情','贏大盤','實際賺錢')+r.tape.map(([m,b,g],i)=>row((i?'跌':'漲或平')+' '+m+' 月',b+' 月',g+' 月')).join('')
 out+='<h3>兩組買得多像？</h3><div class="chips65 four65">'+['EI','EJ','EK','EL'].map((n,i)=>btn('peer',i,'對照 '+n)).join('')+'</div>'
 out+=co?'<section class="peer65"><b>'+base.id+' 和 '+r.id+'</b><div class="meter65"><i style="width:'+co[2]+'%"></i></div><div class="pair65"><span>重疊 <b>'+pct(co[2])+'</b></span><span>同跌 <b>'+co[0]+' 天</b></span></div><small>都有持股時，每 100 元約 '+Math.round(co[2])+' 元買到相同股票。'+base.id+' 跌至少 1% 的 '+base.allDown+' 天中，'+r.id+' 有 '+co[0]+' 天也跌至少 1%。</small></section>':'<p class="peer65">選另一組就能看持股重疊與同跌天數。</p>'
 out+='<h3>零股買不到怎麼辦？</h3><div class="chips65">'+['一成未成','四分之一未成','漏單再試'].map((k,i)=>btn('fail',i,k)).join('')+'</div>'
 const start=[3,8,16][s.fail],risk=r.risk,lo65=risk[start],mid65=risk[start+1],hi65=risk[start+2]
 const bar=(name,n,col)=>'<div><b>'+name+'</b><span><i style="width:'+Math.abs(n)*100/Math.max(hi65,r.ret,137.44)+'%;background:'+col+'"></i></span><strong>'+pc(n)+'</strong></div>'
 out+='<section class="budget65">'+bar('原試算',r.ret,'#316985')+bar('同期大盤',137.44,'#c57625')+bar('八次平均',mid65,'#087863')+bar('最差一次',lo65,'#905983')+'</section><p>八次有 '+risk[start+4]+' 次贏大盤，最深回撤 '+pct(risk[start+3])+'。'+(s.fail===2?'同樣假設四分之一未成。首批有買到才保留訂單，漏掉的零股併到下一批試買。':'假設零股買不到就跳過，含零股的賣單沒成交就順延。')+'這是壓力測試，實際成交率未知。</p>'
 out+='<h3>原試算，拿掉好行情再看</h3><p>把表現最好的三個月份從兩邊一起扣掉，'+r.id+' 剩 '+pc(r.strip[3])+'，大盤剩 '+pc(r.strip[4])+'。這只用來檢查獲利集中度。</p>'
 out+=row('分 K 歷史',base.id,r.id)
 for(const [k,t] of [['ret','累積報酬'],['win','交易勝率'],['dd','最大回撤'],['inv','平均投入'],['over','三路重疊'],['rm5','去最賺五檔'],['skip','跳過 2025'],['joint','再去前三檔'],['long','長期報酬'],['longDD','長期回撤'],['rmL','長期去五檔']]){
 const f=['dd','win','inv','longDD'].includes(k)?pct:pc;out+=row(t,f(base[k]),f(r[k]))}
 out+=row('三路都跌1%',base.down+' 天',r.down+' 天')+row('大盤跌1%也跌1%',base.shift[6]+' 天',r.shift[6]+' 天')
 out+='<details><summary>手續費與價差</summary><p>'+r.odd+' 筆零股買賣中有 '+r.minimum+' 筆付最低手續費，合計手續費約 '+Math.round(r.oddFee).toLocaleString('zh-TW')+' 元。零股每次多付 0.3% 時累積報酬 '+pc(r.extra[1])+'，多付 0.6% 時 '+pc(r.extra[2])+'。</p></details>'
 out+='<section class="graph65"><b>把起點都設為 100 元</b><small>點曲線看 '+date(series[at][0])+' 的價值</small><svg role="img" aria-label="每月底資產與大盤" data-chart65="1" viewBox="0 0 304 132"><path d="M8 12H296 M8 66H296 M8 120H296" stroke="#dce7ec" fill="none"/>'+line(2,'#bd631d','5 4')+(r===base?'':line(3,'#637cac','2 3'))+line(1,'#087865')+'<path d="M'+xx(at+1)+' 6V122" stroke="#385669"/><circle cx="'+xx(at+1)+'" cy="'+yy(series[at][1])+'" r="4" fill="#087865"/></svg><div class="legend65"><b>'+id(r)+' '+series[at][1].toFixed(1)+'</b><b>大盤 '+series[at][2].toFixed(1)+'</b>'+(r===base?'':'<b>'+base.id+' '+base.months[at][1].toFixed(1)+'</b>')+'</div></section>'
 out+='<div class="chips65">'+btn('at',Math.max(0,at-1),'上個月')+btn('at',Math.min(series.length-1,at+1),'下個月')+btn('at',-1,'回期末')+'</div>'
 out+='<h3>換個起點，還贏得過大盤嗎？</h3><div class="chips65">'+['一年','三年','五年'].map((v,i)=>btn('term',i,v)).join('')+'</div>'
 const series2=r.terms[s.term],dates2=dates[s.term],n=series2.filter(t=>t[1]).length,f=dates2[s.start],m=series2[s.start]
 const band=r.bands[s.term]
 out+='<div class="split65">'+['最差','中間值','最好'].map((t,i)=>'<div style="flex:1">'+t+'<br><strong>'+pc(band[i])+'</strong></div>').join('')+'</div>'
 out+='<p>'+id(r)+' 贏過大盤 '+n+' ／ '+series2.length+' 段。點 ✓ 看贏，點 – 看落後或打平。區間有重疊。</p><div class="grid65">'+series2.map(([v,w],i)=>btn('start',i,w?'✓':'–').replace('<button','<button aria-label="'+date(dates2[i][0])+(w?' 勝出':' 落後或打平')+'" class="'+(w?'win65':'')+'"')).join('')+'</div>'
 out+='<small>'+date(f[0])+' 至 '+date(f[1])+'</small>'+row('這段報酬',r.id,'大盤')+row(s.term?'日線近似':'分 K',pc(m[0]),pc(f[2]))
 return out+'<p>分 K 自 2023/05/23 起，大盤 +137.44%。長期自 2012/04/18 起用日線近似，大盤 +405.42%。統計至 2026/12/18。2020/10/26 前只買整張，之後用一般行情估算零股，另加單邊 0.1% 價差。實際可能買不到。</p></div>'
}

function compare64(data,s){
 const {groups,dates,shared,best}=data.lab64
 const r=groups[s.pick],base=groups[s.peer],pc=v=>(v>0?'+':'')+v.toFixed(2)+'%',pct=v=>v.toFixed(2)+'%',date=v=>String(v).replace(/(....)(..)(..)/,'$1/$2/$3')
 const btn=(k,j,name,on=s[k]===j)=>'<button type="button" data-opt64="'+k+'" data-v64="'+j+'" aria-pressed="'+on+'">'+name+'</button>'
 const series=r.months,at=s.at<0?series.length-1:s.at
 const path=[[0,100,100,100],...series.map(([d,v,b],i)=>[d,v,b,base.months[i][1]])]
 const lo=Math.min(...path.flatMap(x=>x.slice(1))),hi=Math.max(...path.flatMap(x=>x.slice(1)))
 const xx=i=>8+i*288/(path.length-1),yy=v=>120-(v-lo)*108/(hi-lo)
 const line=(k,col,dash='')=>'<polyline fill="none" stroke="'+col+'" stroke-width="2.5" stroke-dasharray="'+dash+'" points="'+path.map((v,i)=>xx(i)+','+yy(v[k])).join(' ')+'"/>'
 const row=(k,a,b)=>'<div class="row64"><span>'+k+'</span><b>'+a+'</b><b>'+b+'</b></div>'
 const id=x=>x.id
 const methods=['三路照選股名單買進。','整張照舊。零股每滿 1.5 萬可多拆一批，最少一批，最多三批。','過去 40 天有 3 天以上和手上的股票一起跌至少 2%，少買八分之一。','先把股票分成波動小、波動較大且領先大盤、波動較大且落後三類。第一路跳過第二類，第二路跳過第三類，第三路跳過第一類。','三類分開選，第一路選波動小，第二路選波動較大且領先，第三路選波動較大且落後。不同天類別可能會變。','依股票代號除以三的餘數固定分組，用來看完全不重疊的代價。']
 const mode=Math.floor((s.pick-3)/4),rule=mode<0?'':mode>=6?methods[3]+methods[mode-5]:methods[mode]
 const brief=['市場偏冷時預算少四分之一，剩下不到一萬元不補零股。','該路資產從高點跌超過 8% 時，新買預算減少兩成。','沿用 EG，偏冷時只對近 20 天沒贏過大盤的股票再少買四分之一。']
 const fam=['三路都用 EG 的跌深少買，加上 EF 的偏冷減碼和小單不補。','三路都用 EH，再加上 EF 的小單不補。','三路依序使用 EF、EG、EH 的預算規則。','三路依序使用 EF、EG、EH，資金改分 30、40、30 萬。']
 const co=r.compare[s.peer],picks=data.lab64.choices
 const pair=co?'<section class="peer64"><b>'+base.id+' 和 '+r.id+' 買得多像？</b><div class="meter64"><i style="width:'+co[2]+'%"></i></div><div class="pair64"><span>持股重疊 <b>'+pct(co[2])+'</b></span><span>一起跌 <b>'+co[0]+' 天</b></span></div><small>都有持股時，每 100 元約有 '+Math.round(co[2])+' 元買到相同股票。兩組同日各跌至少 1% 就算一起跌。</small></section>':'<p class="peer64">選到同一組了。換個對照組就能看重疊程度。</p>'
 let out='<div id="lab64"><h3>多買一組，能分散風險嗎？</h3><small>每組用 100 萬元重跑同一段歷史。下方四個選項從 32 種新方案中挑選。</small><div class="chips64">'+['EF 小單不補','EG 跌深少買','EH 冷時挑股'].map((n,i)=>btn('pick',i,n)).join('')+'</div><div class="chips64 two64">'+['近期最高','長期最高','少同跌候選','重疊最低'].map((n,j)=>btn('pick',picks[j],groups[picks[j]].id+' · '+n)).join('')+'</div>'
 out+='<label><small>全部 35 組試算 ▾</small><select data-select64="pick" aria-label="選擇研究配置">'+groups.map((x,i)=>'<option value="'+i+'" '+(s.pick===i?'selected':'')+'>'+x.id+'　'+x.title+'</option>').join('')+'</select></label>'
 out+='<section class="hero64"><small>'+r.id+'　分 K 累積報酬　·　大盤 +137.44%</small><div><b>'+pc(r.ret)+'</b><span>期末約 '+(100+r.ret).toFixed(1)+' 萬</span></div><small>勝率 '+pct(r.win)+'　｜　從高點最多跌 '+pct(r.dd)+'</small></section>'
 out+='<div class="chips64">'+['對照 EF','對照 EG','對照 EH'].map((n,i)=>btn('peer',i,n)).join('')+'</div>'+pair
 out+='<details><summary>'+r.id+' 怎麼分配 100 萬？</summary><div class="split64">'+r.parts.map(([v,c],j)=>'<div style="flex:'+v+'">第 '+(j+1)+' 路<br><b>'+v+' 萬</b><br>單檔 '+c+' 萬</div>').join('')+'</div><p>'+(s.pick<3?brief[s.pick]:fam[r.family]+rule)+'</p><p>不到 45% 的活躍股票站在自己的 20 日均價之上就算偏冷。舉例來說，一路原本能買 15 萬，少買兩成後可買 12 萬，再減四分之一剩 9 萬。</p><p>少同跌候選會先找回撤低於 15%、近期及去掉五檔贏家仍領先大盤、跳過 2025 再去三檔也領先的配置，再看三路一起跌的天數。重疊最低比的是組內三路。此頁不更改雲端帳戶。</p></details>'
 out+='<h3>零股買不到怎麼辦？</h3><div class="chips64">'+['一成未成','四分之一未成','漏單再試'].map((k,i)=>btn('fail',i,k)).join('')+'</div>'
 const start=[3,8,16][s.fail],risk=r.risk,lo64=risk[start],mid64=risk[start+1],hi64=risk[start+2]
 const bar=(name,n,col)=>'<div><b>'+name+'</b><span><i style="width:'+Math.abs(n)*100/Math.max(hi64,r.ret,137.44)+'%;background:'+col+'"></i></span><strong>'+pc(n)+'</strong></div>'
 out+='<section class="budget64">'+bar('原試算',r.ret,'#316985')+bar('同期大盤',137.44,'#c57625')+bar('八次平均',mid64,'#087863')+bar('最差一次',lo64,'#905983')+'</section><p>八次有 '+risk[start+4]+' 次贏大盤，最深回撤 '+pct(risk[start+3])+'。'+(s.fail===2?'同樣假設四分之一未成。首批有買到才保留訂單，漏掉的零股併到下一批試買。':'假設零股買不到就跳過，含零股的賣單沒成交就順延。')+'這是壓力測試，實際成交率未知。</p>'
 out+='<h3>原試算，拿掉好行情再看</h3><p>把表現最好的三個月份從兩邊一起扣掉，'+r.id+' 剩 '+pc(r.strip[3])+'，大盤剩 '+pc(r.strip[4])+'。這只用來檢查獲利集中度。</p>'
 out+=row('分 K 歷史',base.id,r.id)
 for(const [k,t] of [['ret','累積報酬'],['win','交易勝率'],['dd','最大回撤'],['inv','平均投入'],['over','三路重疊'],['rm5','去最賺五檔'],['skip','跳過 2025'],['joint','再去前三檔'],['long','長期報酬'],['longDD','長期回撤'],['rmL','長期去五檔']]){
 const f=['dd','win','inv','longDD'].includes(k)?pct:pc;out+=row(t,f(base[k]),f(r[k]))}
 out+=row('三路都跌1%',base.down+' 天',r.down+' 天')+row('大盤跌1%也跌1%',base.shift[6]+' 天',r.shift[6]+' 天')
 out+='<details><summary>手續費與價差</summary><p>'+r.odd+' 筆零股買賣中有 '+r.minimum+' 筆付最低手續費，合計手續費約 '+Math.round(r.oddFee).toLocaleString('zh-TW')+' 元。零股每次多付 0.3% 時累積報酬 '+pc(r.extra[1])+'，多付 0.6% 時 '+pc(r.extra[2])+'。</p></details>'
 out+='<section class="graph64"><b>把起點都設為 100 元</b><small>點曲線看 '+date(series[at][0])+' 的價值</small><svg role="img" aria-label="每月底資產與大盤" data-chart64="1" viewBox="0 0 304 132"><path d="M8 12H296 M8 66H296 M8 120H296" stroke="#dce7ec" fill="none"/>'+line(2,'#bd631d','5 4')+(r===base?'':line(3,'#637cac','2 3'))+line(1,'#087864')+'<path d="M'+xx(at+1)+' 6V122" stroke="#385669"/><circle cx="'+xx(at+1)+'" cy="'+yy(series[at][1])+'" r="4" fill="#087864"/></svg><div class="legend64"><b>'+id(r)+' '+series[at][1].toFixed(1)+'</b><b>大盤 '+series[at][2].toFixed(1)+'</b>'+(r===base?'':'<b>'+base.id+' '+base.months[at][1].toFixed(1)+'</b>')+'</div></section>'
 out+='<div class="chips64">'+btn('at',Math.max(0,at-1),'上個月')+btn('at',Math.min(series.length-1,at+1),'下個月')+btn('at',-1,'回期末')+'</div>'
 out+='<h3>換個起點，還贏得過大盤嗎？</h3><div class="chips64">'+['一年','三年','五年'].map((v,i)=>btn('term',i,v)).join('')+'</div>'
 const series2=r.terms[s.term],dates2=dates[s.term],n=series2.filter(t=>t[1]).length,f=dates2[s.start],m=series2[s.start]
 out+='<p>'+id(r)+' 贏過大盤 '+n+' ／ '+series2.length+' 段。點 ✓ 看贏，點 – 看落後或打平。區間有重疊。</p><div class="grid64">'+series2.map(([v,w],i)=>btn('start',i,w?'✓':'–').replace('<button','<button aria-label="'+date(dates2[i][0])+(w?' 勝出':' 落後或打平')+'" class="'+(w?'win64':'')+'"')).join('')+'</div>'
 out+='<small>'+date(f[0])+' 至 '+date(f[1])+'</small>'+row('這段報酬',r.id,'大盤')+row(s.term?'日線近似':'分 K',pc(m[0]),pc(f[2]))
 return out+'<p>分 K 自 2023/05/23 起，大盤 +137.44%。長期自 2012/04/18 起用日線近似，大盤 +405.42%。統計至 2026/12/18。2020/10/26 前只買整張，之後用一般行情估算零股，另加單邊 0.1% 價差。實際可能買不到。</p></div>'
}

function compare63(data,s){
 const {groups,dates,shared,best}=data.lab63
 const r=groups[s.pick],base=groups[s.peer],pc=v=>(v>0?'+':'')+v.toFixed(2)+'%',pct=v=>v.toFixed(2)+'%',date=v=>String(v).replace(/(....)(..)(..)/,'$1/$2/$3')
 const btn=(k,j,name,on=s[k]===j)=>'<button type="button" data-opt63="'+k+'" data-v63="'+j+'" aria-pressed="'+on+'">'+name+'</button>'
 const series=r.months,at=s.at<0?series.length-1:s.at
 const path=[[0,100,100,100],...series.map(([d,v,b],i)=>[d,v,b,base.months[i][1]])]
 const lo=Math.min(...path.flatMap(x=>x.slice(1))),hi=Math.max(...path.flatMap(x=>x.slice(1)))
 const xx=i=>8+i*288/(path.length-1),yy=v=>120-(v-lo)*108/(hi-lo)
 const line=(k,col,dash='')=>'<polyline fill="none" stroke="'+col+'" stroke-width="2.5" stroke-dasharray="'+dash+'" points="'+path.map((v,i)=>xx(i)+','+yy(v[k])).join(' ')+'"/>'
 const row=(k,a,b)=>'<div class="row63"><span>'+k+'</span><b>'+a+'</b><b>'+b+'</b></div>'
 const id=x=>x.id
 const families=['ED 原額','EE 偏冷減碼','偏冷少一成多','偏冷只減弱股','30・40・30 萬','偏冷只減首尾']
 const rules=['每路本金的 30% 是單檔基本上限。','市場偏冷時，三路每檔都少買四分之一。','偏冷時，三路每檔都少買八分之一。','偏冷時，只減少近 20 天沒贏過大盤的股票預算，少買四分之一。','中間少放 10 萬，左右各加 5 萬。偏冷時三路都少買四分之一。','偏冷時，第一路和第三路各少買四分之一，第二路維持原額。']
 const ways=['零股以百股為單位分三批，前面的批次優先。','整張照原時段買，零股只分前兩批。','零股一次在首批買，整張仍可分三批。','剩餘預算未滿一萬元就略過零股。','第二、三批比首批貴超過 1% 時，略過該批。','先看該路還有多少錢，再算下單股數。','新股票經常與已有股票同跌時，單檔少買四分之一。','該路資產從最高點跌超過 8% 時，新買的每檔預算少兩成。']
 let out='<div id="lab63"><h3>零股沒買到，差多少？</h3><p>試算 100 萬元。先選策略，再試試少成交幾筆。這裡只看歷史，雲端設定不會改變。</p><div class="chips63 two63">'+btn('pick',0,'ED · 零研083')+btn('pick',1,'EE · 零研086')+btn('pick',44,'股研43 · 跌深少買')+btn('pick',21,'股研20 · 小單不補')+'</div>'
 out+='<select data-select63="pick" aria-label="比較其他配置">'+groups.map((x,i)=>'<option value="'+i+'" '+(s.pick===i?'selected':'')+'>'+x.id+'　'+x.title+'</option>').join('')+'</select>'
 const risk=r.risk,sel=s.fail,avg=[r.ret,risk[4],risk[9]][sel],worst=[r.ret,risk[3],risk[8]][sel],high=[r.ret,risk[5],risk[10]][sel],dd=[r.dd,risk[6],risk[11]][sel],wins=[0,risk[7],risk[12]][sel]
 out+='<div class="chips63">'+['原試算','一成未成','四分之一未成'].map((k,i)=>btn('fail',i,k)).join('')+'</div>'
 out+='<section class="hero63"><small>'+r.id+'　'+(sel?'八次平均報酬':'累積報酬')+'</small><div><b>'+pc(avg)+'</b><span>期末約 '+(100+avg).toFixed(1)+' 萬</span></div><small>'+(sel?'八次中有 '+wins+' 次贏大盤　｜　最深回撤 '+pct(dd):'交易勝率 '+pct(r.win)+'　｜　從高點最多跌 '+pct(dd))+'</small></section>'
 const bar=(label,n,cl)=>'<div><b>'+label+'</b><span><i style="width:'+Math.min(100,Math.abs(n)/4)+'%;background:'+cl+'"></i></span><strong>'+pc(n)+'</strong></div>'
 out+='<section class="budget63">'+bar('原試算',r.ret,'#246b83')+bar('大盤',137.44,'#c57625')+(sel?bar('最差',worst,'#87567d')+bar('平均',avg,'#078170')+bar('最好',high,'#629dba'):bar('賣出晚15分',risk[1],'#078170'))+'</section>'
 out+='<p>'+(sel?'假設每筆零股交易都有機會沒成交，重跑八次。圖中最差、最好是八次結果的範圍。':'一般行情估算零股，每次另計 0.1% 價差。賣出晚 15 分是把含零股的賣單改到 09:30。')+'</p>'
 out+='<details><summary>如果同一天很多股票都無法成交？</summary><p>假設每十個交易日有一天所有零股都沒成交，改變從哪一天開始失效，共試十次。最差報酬 '+pc(risk[13])+'，最深回撤 '+pct(risk[14])+'，贏過大盤 '+risk[15]+' 次。這是壓力測試，未成交的比例是假設值。</p></details>'
 out+='<h3>這組怎麼買？</h3><div class="split63">'+r.parts.map(([v,c],j)=>'<div style="flex:'+v+'">第 '+(j+1)+' 路<br><b>'+v+' 萬</b><br>單檔 '+c+' 萬</div>').join('')+'</div><p>'+rules[r.family]+ways[s.pick<2?0:Math.floor((s.pick-2)/6)]+'</p>'
 out+='<details><summary>用 180 元的股票試算</summary><p>第一路放 25 萬元時，每檔上限 7.5 萬。每股 180 元，預留 3% 後可買 404 股。原規則取 400 股，分成 200、100、100 股。若偏冷時少買四分之一，上限變 56,250 元，能分三批各買 100 股。</p><p>不到 45% 的股票站上各自 20 日平均價就算市場偏冷。半年線沒有往上、個股落後大盤時還會再縮小預算。</p></details>'
 out+='<h3>回到原試算，比較兩組</h3><p>以下不加未成交假設。選一個比較對象，圖表會一起切換。</p><div class="chips63 two63">'+btn('peer',0,'對照 ED')+btn('peer',1,'對照 EE')+'</div>'
 const co=s.pick===s.peer?null:s.pick===0?groups[1].compare[0]:r.compare[s.peer]
 out+='<p class="peer63">'+(co?r.id+' 與 '+base.id+' 同一天各跌至少 1% 共 '+co[0]+' 天。都有持股時，平均有 '+pct(co[2])+' 的股票部位相同。':'目前選到同一組，點另一組就能比對同跌天數。')+'</p>'
 out+=row('分 K 歷史',base.id,r.id)
 for(const [k,t] of [['ret','累積報酬'],['win','交易勝率'],['dd','最大回撤'],['inv','平均投入'],['rm5','去最賺五檔'],['skip','跳過 2025'],['joint','再去前三檔'],['long','長期報酬'],['longDD','長期回撤'],['rmL','長期去五檔']]){
 const f=['dd','win','inv','longDD'].includes(k)?pct:pc;out+=row(t,f(base[k]),f(r[k]))}
 out+=row('三路都跌1%',base.down+' 天',r.down+' 天')+row('大盤跌1%也跌1%',base.shift[6]+' 天',r.shift[6]+' 天')
 out+='<details><summary>手續費與價差</summary><p>'+r.odd+' 筆零股買賣中有 '+r.minimum+' 筆付最低手續費，合計手續費約 '+Math.round(r.oddFee).toLocaleString('zh-TW')+' 元。零股每次多付 0.3% 時累積報酬 '+pc(r.extra[1])+'，多付 0.6% 時 '+pc(r.extra[2])+'。</p></details>'
 out+='<section class="graph63"><b>把起點都設為 100 元</b><small>點曲線看 '+date(series[at][0])+' 的價值</small><svg role="img" aria-label="每月底資產與大盤" data-chart63="1" viewBox="0 0 304 132"><path d="M8 12H296 M8 66H296 M8 120H296" stroke="#dce7ec" fill="none"/>'+line(2,'#bd631d','5 4')+(r===base?'':line(3,'#637cac','2 3'))+line(1,'#087863')+'<path d="M'+xx(at+1)+' 6V122" stroke="#385669"/><circle cx="'+xx(at+1)+'" cy="'+yy(series[at][1])+'" r="4" fill="#087863"/></svg><div class="legend63"><b>'+id(r)+' '+series[at][1].toFixed(1)+'</b><b>大盤 '+series[at][2].toFixed(1)+'</b>'+(r===base?'':'<b>'+base.id+' '+base.months[at][1].toFixed(1)+'</b>')+'</div></section>'
 out+='<div class="chips63">'+btn('at',Math.max(0,at-1),'上個月')+btn('at',Math.min(series.length-1,at+1),'下個月')+btn('at',-1,'回期末')+'</div>'
 out+='<h3>換個起點，還贏得過大盤嗎？</h3><div class="chips63">'+['一年','三年','五年'].map((v,i)=>btn('term',i,v)).join('')+'</div>'
 const series2=r.terms[s.term],dates2=dates[s.term],n=series2.filter(t=>t[1]).length,f=dates2[s.start],m=series2[s.start]
 out+='<p>'+id(r)+' 贏過大盤 '+n+' ／ '+series2.length+' 段。點 ✓ 看贏，點 – 看落後或打平。區間有重疊。</p><div class="grid63">'+series2.map(([v,w],i)=>btn('start',i,w?'✓':'–').replace('<button','<button aria-label="'+date(dates2[i][0])+(w?' 勝出':' 落後或打平')+'" class="'+(w?'win63':'')+'"')).join('')+'</div>'
 out+='<small>'+date(f[0])+' 至 '+date(f[1])+'</small>'+row('這段報酬',r.id,'大盤')+row(s.term?'日線近似':'分 K',pc(m[0]),pc(f[2]))
 return out+'<p>分 K 自 2023/05/23 起，大盤 +137.44%。長期自 2012/04/18 起用日線近似，大盤 +405.42%。統計至 2026/12/18。2020/10/26 前只買整張，之後用一般行情估算零股，另加單邊 0.1% 價差。實際可能買不到。</p></div>'
}

function compare62(data,s){
 const {groups,dates,shared,best}=data.lab62
 const r=groups[s.pick],base=groups[s.base<4?s.base:4+s.base],pc=v=>(v>0?'+':'')+v.toFixed(2)+'%',pct=v=>v.toFixed(2)+'%',date=v=>String(v).replace(/(....)(..)(..)/,'$1/$2/$3')
 const btn=(k,j,name,on=s[k]===j)=>'<button type="button" data-opt62="'+k+'" data-v62="'+j+'" aria-pressed="'+on+'">'+name+'</button>'
 const series=r.months,at=s.at<0?series.length-1:s.at
 const path=[[0,100,100,100],...series.map(([d,v,b],i)=>[d,v,b,base.months[i][1]])]
 const lo=Math.min(...path.flatMap(x=>x.slice(1))),hi=Math.max(...path.flatMap(x=>x.slice(1)))
 const xx=i=>8+i*288/(path.length-1),yy=v=>120-(v-lo)*108/(hi-lo)
 const line=(k,col,dash='')=>'<polyline fill="none" stroke="'+col+'" stroke-width="2.5" stroke-dasharray="'+dash+'" points="'+path.map((v,i)=>xx(i)+','+yy(v[k])).join(' ')+'"/>'
 const row=(k,a,b)=>'<div class="row62"><span>'+k+'</span><b>'+a+'</b><b>'+b+'</b></div>'
 const id=x=>x.id,slots=['DZ','EA','EB','EC'],controls=['整張','不足才補','不足補一半','上限三萬','上限五萬','補百股','加買餘額','餘額一半','滿三萬加買','分批零股','分批百股','偏冷不補']
 let out='<div id="lab62"><h3>買不起一張，改買零股呢？</h3><p>選一組換買法，或試下方兩個例子。雲端維持原來的整張交易。零股用一般行情估算。</p><div class="chips62 four62">'+slots.map((k,i)=>btn('base',i,k+'<br>'+groups[i].title)).join('')+'</div>'
 out+='<div class="chips62">'+[0,1,6].map(i=>btn('method',i,controls[i])).join('')+'</div>'
 out+='<div class="chips62 two62">'+btn('case',86,'零研083 · 分批買',s.pick===86)+btn('case',89,'零研086 · 偏冷少買',s.pick===89)+'</div>'
 out+='<select aria-label="選擇配置和買法" data-select62="pick">'+groups.slice(4).map((x,i)=>'<option value="'+(i+4)+'" '+(s.pick===i+4||s.pick<4&&s.pick===i?'selected':'')+'>'+x.id+'　'+x.title+'</option>').join('')+'</select>'
 out+='<section class="hero62"><small>'+r.id+'　'+(s.pick<4?r.title+'・只買整張':r.title)+'</small><div><b>'+pc(r.ret)+'</b><span>期末約 '+(100+r.ret).toFixed(1)+' 萬</span></div><small>交易勝率 '+pct(r.win)+'　｜　最多跌 '+pct(r.dd)+'</small></section>'
 const diff=r.shift[9]
 out+='<p class="peer62">'+(s.method?'與同樣選股的整張版 '+base.id+' 相比，100 萬元最後'+(diff===0?'一樣多。':(diff>0?'多':'少')+'了 '+Math.abs(diff).toFixed(2)+' 萬元。'):'現在看的是整張版。點「不足才補」試試預算不夠一張時改買零股。')+'</p>'
 const notes=['只買一千股的整數倍。','只有預算不夠一張時，才改用零股。','買不起一張時，拿一半預算買零股。','買不起一張，最多拿三萬元買零股。','買不起一張，最多拿五萬元買零股。','不足一張時，按一百股往下取整。','先算可買幾張，餘額買零股。','先算可買幾張，剩下一半買零股。','餘額至少三萬元才加買零股。','將餘額可買的股數拆成三批，依序買進。','將餘額按百股取整，再分三批買。','只有市場不冷且買不起一張才補零股。']
 out+='<details><summary>查看選股與分配方式</summary><p>'+notes[s.method]+' 三路資金分開，不能互借。</p>'+r.ids.map((v,i)=>'<p>第 '+(i+1)+' 路　'+v+'　本金 '+r.parts[i][0]+' 萬<br>'+({共研09:'從熱門、放量、抗跌股輪流挑，市場偏冷只買領先股。',DP:'從熱門、放量、抗跌股輪流挑。',共研17:'看大盤近週、近月表現選名單。曾漲 15% 又剩 3% 時安排賣出。',共研43:'多份名單都看好的股票排前面。'})[v]+'</p>').join('')+'<p>不到 45% 股票站上近 20 日均價算偏冷。領先股近 20 天漲幅贏過大盤。'+([1,4,5].includes(s.base)?'這組偏冷時每檔預算再少四分之一。':'')+'</p></details>'
 out+='<h3>一張要多少錢？</h3><div class="chips62">'+[80,180,350].map(v=>btn('price',v,v+' 元')).join('')+'</div>'
 const price=s.price*1.03
 out+='<div class="budget62">'+r.parts.map(([a,cap],j)=>{
 const lim=r.caps[j]
 const whole=Math.floor(lim/(price*1000))*1000
 let cash=lim-whole*price
 if(!s.method||whole&&[1,2,3,4,5,11].includes(s.method))cash=0
 if([2,7].includes(s.method))cash/=2
 if([3,4].includes(s.method))cash=Math.min(cash,s.method===3?30000:50000)
 const step=[5,10].includes(s.method)?100:1
 const rem=cash<(s.method===8?30000:3000)?0:Math.min(999,Math.floor(cash/price/step)*step)
 return '<div><b>第 '+(j+1)+' 路</b><span><i style="width:'+whole*price/lim*100+'%"></i><u style="width:'+rem*price/lim*100+'%"></u></span><strong>'+(whole+rem)+' 股</strong></div>'
 }).join('')+'</div><small>深綠為整張，橘色為零股。假設市場正常，股價 '+s.price+' 元、一張 '+s.price/10+' 萬。先留 3% 空間，低於 3,000 元不補。這張圖只示範每路可買股數，不改上方回測。</small>'
 out+='<h3>多買的股票有幫助嗎？</h3>'+row('分 K 模擬',base.id,r.id)
 for(const [k,n] of [['ret','累積報酬'],['win','交易勝率'],['dd','最大回撤'],['inv','投入比重'],['down','三路同跌'],['over','持股重疊'],['rm5','去最賺五檔'],['skip','跳過 2025'],['joint','再去前三檔'],['long','長期報酬'],['longDD','長期回撤'],['rmL','長期去五檔']]){
 const f=k==='down'?v=>v+' 天':['dd','win','longDD','inv','over'].includes(k)?pct:pc
 out+=row(n,f(base[k]),f(r[k]))
 }
 out+='<p>三路同跌指同一天三路各跌至少 1%。四個原帳戶同跌共 '+shared[0]+' 天。持股重疊看各路兩兩共有的股票比重。</p>'
 if(r.odd)out+='<details open><summary>零股的額外成本</summary><p>零股買賣共 '+r.odd+' 筆，有 '+r.minimum+' 筆付最低 20 元。零股手續費合計約 '+Math.round(r.oddFee).toLocaleString('zh-TW')+' 元。下方試算每次買、賣零股的額外價差。</p><div class="dist62">'+[0,.1,.3,.6].map((v,i)=>'<div><small>多付 '+v+'%</small><b>'+pc([r.extra[0],r.ret,r.extra[1],r.extra[2]][i])+'</b></div>').join('')+'</div></details>'
 if(s.method){
 const [same,change,add,added,lost,missing,open,bad,streak]=r.shift
 out+='<details><summary>為什麼最後會差這麼多？</summary><p>以同一路、同一天訊號、同一檔股票來比。每一筆都已扣交易成本。</p>'+row('結清交易','筆數','賺賠差額')+row('雙方都買',same,change.toFixed(2)+' 萬')+row('新增',add,added.toFixed(2)+' 萬')+row('原有未買',lost,(-missing).toFixed(2)+' 萬')+'<p>多買一檔會占用現金和持股名額，後面的選股也會變。這裡比較所有結清交易的變化。大盤至少跌 1% 的 '+bad+' 天中，這組也跌至少 1% 的有 '+open+' 天。最長連虧 '+streak+' 筆。</p></details>'
 }
 out+='<section class="graph62"><b>把起點都設為 100 元</b><small>點曲線看 '+date(series[at][0])+' 的價值</small><svg role="img" aria-label="每月底資產與大盤" data-chart62="1" viewBox="0 0 304 132"><path d="M8 12H296 M8 66H296 M8 120H296" stroke="#dce7ec" fill="none"/>'+line(2,'#bd621d','5 4')+(r===base?'':line(3,'#627cac','2 3'))+line(1,'#087862')+'<path d="M'+xx(at+1)+' 6V122" stroke="#385669"/><circle cx="'+xx(at+1)+'" cy="'+yy(series[at][1])+'" r="4" fill="#087862"/></svg><div class="legend62"><b>'+id(r)+' '+series[at][1].toFixed(1)+'</b><b>大盤 '+series[at][2].toFixed(1)+'</b>'+(r===base?'':'<b>'+base.id+' '+base.months[at][1].toFixed(1)+'</b>')+'</div></section>'
 out+='<div class="chips62">'+btn('at',Math.max(0,at-1),'上個月')+btn('at',Math.min(series.length-1,at+1),'下個月')+btn('at',-1,'回期末')+'</div>'
 out+='<h3>換個起點，還贏得過大盤嗎？</h3><div class="chips62">'+['一年','三年','五年'].map((v,i)=>btn('term',i,v)).join('')+'</div>'
 const series2=r.terms[s.term],dates2=dates[s.term],n=series2.filter(t=>t[1]).length,f=dates2[s.start],m=series2[s.start]
 out+='<p>'+id(r)+' 贏過大盤 '+n+' ／ '+series2.length+' 段。點 ✓ 看贏，點 – 看落後或打平。區間有重疊。</p><div class="grid62">'+series2.map(([v,w],i)=>btn('start',i,w?'✓':'–').replace('<button','<button aria-label="'+date(dates2[i][0])+(w?' 勝出':' 落後或打平')+'" class="'+(w?'win62':'')+'"')).join('')+'</div>'
 out+='<small>'+date(f[0])+' 至 '+date(f[1])+'</small>'+row('這段報酬',r.id,'大盤')+row(s.term?'日線近似':'分 K',pc(m[0]),pc(f[2]))
 return out+'<p>分 K 自 2023/05/23 起，大盤 +137.44%。長期自 2012/04/18 起用日線近似，大盤 +405.42%。統計至 2026/12/18。2020/10/26 前只買整張，之後用一般行情估算零股，另加單邊 0.1% 價差。實際可能買不到。</p></div>'
}

function compare61(data,s){
 const {groups,dates,shared,best}=data.lab61
 const r=groups[s.pick],base=groups[s.base],pc=v=>(v>0?'+':'')+v.toFixed(2)+'%',pct=v=>v.toFixed(2)+'%',date=v=>String(v).replace(/(....)(..)(..)/,'$1/$2/$3')
 const btn=(k,j,name,on=s[k]===j)=>'<button type="button" data-opt61="'+k+'" data-v61="'+j+'" aria-pressed="'+on+'">'+name+'</button>'
 const series=r.months,at=s.at<0?series.length-1:s.at
 const path=[[0,100,100,100],...series.map(([d,v,b],i)=>[d,v,b,base.months[i][1]])]
 const lo=Math.min(...path.flatMap(x=>x.slice(1))),hi=Math.max(...path.flatMap(x=>x.slice(1)))
 const xx=i=>8+i*288/(path.length-1),yy=v=>120-(v-lo)*108/(hi-lo)
 const line=(k,col,dash='')=>'<polyline fill="none" stroke="'+col+'" stroke-width="2.5" stroke-dasharray="'+dash+'" points="'+path.map((v,i)=>xx(i)+','+yy(v[k])).join(' ')+'"/>'
 const row=(k,a,b)=>'<div class="row61"><span>'+k+'</span><b>'+a+'</b><b>'+b+'</b></div>'
 const label=x=>x.title
 const multi=s.pick>=180,slots=['DV','DW','DX','DY']
 const id=x=>x.id==='四組分百萬'?'合計100萬':x.id==='四組各百萬'?'合計400萬':x.id
  const recipes={DP:'熱門、量增、抗跌輪流挑',共研09:'輪流挑，市場弱只買領先股',共研24:'依大盤近週與近月選股，市場弱只買領先股',共研17:'依大盤近週與近月選股，曾漲 15% 後退至 3% 安排全賣',共研39:'優先看多份名單都有的股票，市場弱只買領先股',共研43:'先找多份名單都有的股票，再把其他兩路也看好的往前排'}
 let out='<div id="lab61"><h3>100 萬元，怎麼分配？</h3><p>點一組看歷史試算。每組有自己的本金，這裡不會改動雲端帳戶。</p><div class="chips61 four61">'+slots.map((k,i)=>btn('base',i,k+'<br>'+groups[i].title)).join('')+'</div>'
 out+='<div class="chips61 two61">'+btn('pick',181,'合計 100 萬<br>四組平分')+btn('pick',180,'合計 400 萬<br>每組 100 萬')+'</div>'
 out+='<details '+(s.pick>=4&&!multi?'open':'')+'><summary>比較 176 種新做法</summary><div class="chips61 two61">'+['短期收益','較小回撤','長期收益','去掉贏家','一年勝出','三路同跌少'].map((v,j)=>btn('pick',best[j],v+'<br>'+groups[best[j]].id)).join('')+'</div><select aria-label="研究方法" data-select61="pick"><option disabled '+(s.pick<4||multi?'selected':'')+'>選擇研究方法</option>'+groups.slice(4,180).map((x,i)=>'<option value="'+(i+4)+'" '+(s.pick===i+4?'selected':'')+'>'+x.id+' · '+x.title+'</option>').join('')+'</select><p>前兩項先篩出累積報酬超過大盤、勝率至少五成、最大回撤不到 15% 的做法。其他項目比較所有新做法，都是看完歷史才挑的。</p></details>'
 out+='<section class="hero61"><small>'+r.id+'　'+label(r)+'</small><div><b>'+pc(r.ret)+'</b><span>期末約 '+(r.total*(1+r.ret/100)).toFixed(1)+' 萬</span></div><small>從高點最多跌 '+pct(r.dd)+'　｜　交易勝率 '+pct(r.win)+'</small></section>'
 const parts=multi?r.parts.filter((x,i)=>i%3===0).map((x,i)=>[r.total/4,Math.max(...r.parts.slice(i*3,i*3+3).map(y=>y[1]))]):r.parts
 out+='<div class="split61">'+parts.map(([amount,cap],i)=>'<div style="flex:'+amount+'"><b>'+(multi?slots[i]:'第 '+(i+1)+' 路')+'</b><br>'+amount+' 萬</div>').join('')+'</div>'
 if(multi)out+='<p>每組再分三路，共有 12 份資金。每一路都要能買得起整張。點上方兩種本金看差別。</p>'
 else out+='<p>下方色條表示一檔股票最多能花多少。點股價看看哪些路買得起一張。</p>'
 out+='<div class="chips61">'+[60,100,130].map(v=>btn('price',v,v+' 元')).join('')+'</div>'
 const need=s.price*1.03/10
 out+='<section class="budget61">'+parts.map(([amt,cap],j)=>'<div><b>'+(multi?slots[j]:'第 '+(j+1)+' 路')+'</b><span><i style="width:'+cap/16*100+'%"></i><em style="left:'+need/16*100+'%"></em></span><strong>'+cap+' 萬</strong><small>'+(cap>=need?'可買':'不足')+'</small></div>').join('')+'</section>'
 out+='<p>股價 '+s.price+' 元，一張 '+s.price/10+' 萬。橘線包含 3% 預留空間，需 '+need.toFixed(2)+' 萬元。'+(multi?'每組顯示三路中最高上限。':'')+'只看預算上限，遇到弱市或現金不足，實際可能買不到。</p>'
 out+='<details><summary>看選股方式與金額</summary>'+r.ids.map((v,i)=>'<p>'+(multi?slots[Math.floor(i/3)]+' ':'')+'第 '+(i%3+1)+' 路　'+v+'<br>'+recipes[v]+'。本金 '+r.parts[i][0]+' 萬，每檔上限 '+r.parts[i][1]+' 萬。</p>').join('')+'<p>最近 20 天都有成交的股票中，不到 45% 站在自身 20 天均價以上算市場弱。領先股指近 20 天贏過大盤。三路分開操作，現金不能互借。</p></details>'
 out+='<section class="graph61"><b>把起點都設為 100 元</b><small>點曲線看 '+date(series[at][0])+' 的價值</small><svg role="img" aria-label="每月底資產與大盤" data-chart61="1" viewBox="0 0 304 132"><path d="M8 12H296 M8 66H296 M8 120H296" stroke="#dce7ec" fill="none"/>'+line(2,'#bd621d','5 4')+(r===base?'':line(3,'#627cac','2 3'))+line(1,'#087861')+'<path d="M'+xx(at+1)+' 6V122" stroke="#385669"/><circle cx="'+xx(at+1)+'" cy="'+yy(series[at][1])+'" r="4" fill="#087861"/></svg><div class="legend61"><b>'+id(r)+' '+series[at][1].toFixed(1)+'</b><b>大盤 '+series[at][2].toFixed(1)+'</b>'+(r===base?'':'<b>'+base.id+' '+base.months[at][1].toFixed(1)+'</b>')+'</div></section>'
 out+='<div class="chips61">'+btn('at',Math.max(0,at-1),'上個月')+btn('at',Math.min(series.length-1,at+1),'下個月')+btn('at',-1,'回期末')+'</div>'
 out+='<h3>換個起點，還贏得過大盤嗎？</h3><div class="chips61">'+['一年','三年','五年'].map((v,i)=>btn('term',i,v)).join('')+'</div>'
 const series2=r.terms[s.term],dates2=dates[s.term],n=series2.filter(t=>t[1]).length,f=dates2[s.start],m=series2[s.start]
 out+='<p>'+id(r)+' 贏過大盤 '+n+' ／ '+series2.length+' 段。點 ✓ 看贏，點 – 看落後或打平。區間有重疊。</p><div class="grid61">'+series2.map(([v,w],i)=>btn('start',i,w?'✓':'–').replace('<button','<button aria-label="'+date(dates2[i][0])+(w?' 勝出':' 落後或打平')+'" class="'+(w?'win61':'')+'"')).join('')+'</div>'
 out+='<small>'+date(f[0])+' 至 '+date(f[1])+'</small>'+row('這段報酬',r.id,'大盤')+row(s.term?'日線近似':'分 K',pc(m[0]),pc(f[2]))
 out+='<h3>會不會同一天跌？</h3><p>DV、DW、DX、DY 同一天各跌至少 1% 有 '+shared[0]+' 天。四組都有股票時，共同持有比重平均 '+pct(shared[2])+'。</p>'
 out+='<div class="chips61 four61">'+slots.map((n,j)=>btn('peer',j,n)).join('')+'</div>'
 const j=s.peer,c=s.base,other=groups[j],co=j===c?null:(c>j?base.compare[j]:other.compare[c])
 out+='<div class="peer61">'+(co?base.id+' 與 '+other.id+' 同跌 '+co[0]+' 天，持股重疊 '+pct(co[2])+'。同跌日兩組平均 '+pc(co[3])+'。':'請點另一組與 '+base.id+' 比較。')+'</div>'
 out+='<h3>拿掉贏家，還剩多少？</h3>'+row('歷史試算',base.id,id(r))
 for(const [k,t] of [['ret','累積報酬'],['rm5','去最賺五檔'],['skip','跳過 2025'],['joint','再去前三檔'],['cost','費用滑價加倍'],['dd','最大回撤'],['win','交易勝率'],['long','長期報酬'],['rmL','長期去五檔'],['longDD','長期回撤']]){
 const f=['dd','win','longDD'].includes(k)?pct:pc
 out+=row(t,f(base[k]),f(r[k]))
 }
 out+=row('整組跌 ≥1%',base.allDown+' 天',r.allDown+' 天')+row('最差一天',pc(base.low),pc(r.low))
 return out+'<p>分 K 從 2023/05/23 起，大盤 +137.44%。跳過 2025 年大盤 +88.84%。長期用 2012/04 起的日線近似，大盤 +405.42%。都算到 2026/12/18。排除贏家後會重跑交易。所有結果僅供歷史研究。</p></div>'
}

function compare60(data,s){
 const {groups,dates,shared}=data.lab60
 const r=groups[s.pick],base=groups[s.base],pc=v=>(v>0?'+':'')+v.toFixed(2)+'%',pct=v=>v.toFixed(2)+'%',date=v=>String(v).replace(/(....)(..)(..)/,'$1/$2/$3')
 const btn=(k,j,name,on=s[k]===j)=>'<button type="button" data-opt60="'+k+'" data-v60="'+j+'" aria-pressed="'+on+'">'+name+'</button>'
 const series=r.months,at=s.at<0?series.length-1:s.at
 const path=[[0,100,100,100],...series.map(([d,v,b],i)=>[d,v,b,base.months[i][1]])]
 const lo=Math.min(...path.flatMap(x=>x.slice(1))),hi=Math.max(...path.flatMap(x=>x.slice(1)))
 const xx=i=>8+i*288/(path.length-1),yy=v=>120-(v-lo)*108/(hi-lo)
 const line=(k,col,dash='')=>'<polyline fill="none" stroke="'+col+'" stroke-width="2.5" stroke-dasharray="'+dash+'" points="'+path.map((v,i)=>xx(i)+','+yy(v[k])).join(' ')+'"/>'
 const row=(k,a,b)=>'<div class="row60"><span>'+k+'</span><b>'+a+'</b><b>'+b+'</b></div>'
 const label=x=>({DS:'154',DT:'2458',DU:'2350'})[x.id]||x.title
 const name=x=>x.id+' · '+label(x)
 const names=['DS','DT','DU']
 const recipes={DP:'熱門、量增、抗跌輪流挑',共研09:'輪流挑，市場弱只買領先股',共研24:'依大盤近週與近月選股，市場弱只買領先股',共研17:'依大盤近週與近月選股，曾漲 15% 後退至 3% 安排全賣',共研39:'優先看多份名單都有的股票，市場弱只買領先股',共研43:'先找多份名單都有的股票，再把其他兩路也看好的往前排'}
 let out='<div id="lab60"><h3>同樣的策略，本金有差嗎？</h3><p>先選一組，再點下方做法。這裡只試算，不會更動雲端。</p><div class="chips60">'+names.map((t,i)=>btn('base',i,t+'<br>'+label(groups[i]))).join('')+'</div>'
 out+='<div class="chips60 two60">'+btn('pick',s.base,'雲端規則 · 100 萬')+btn('pick',s.base+3,'上輪試算 · 300 萬')+'</div>'
 out+='<details '+(s.pick>5?'open':'')+'><summary>試其他做法 · 150 種</summary><div class="chips60 two60">'+[[118,'兼顧報酬'],[123,'減少回跌'],[25,'長期較高'],[112,'少靠贏家']].map(([j,t])=>btn('pick',j+5,t+' · '+j)).join('')+'</div><select aria-label="選擇研究做法" data-select60="pick">'+groups.map((x,i)=>'<option value="'+i+'" '+(s.pick===i?'selected':'')+'>'+name(x)+'</option>').join('')+'</select></details>'
 
 out+='<section class="hero60"><small>'+r.id+'　總本金 '+r.total+' 萬元</small><div><b>'+pc(r.ret)+'</b><span>期末約 '+(r.total*(1+r.ret/100)).toFixed(1)+' 萬</span></div><small>從高點最多跌 '+pct(r.dd)+'　｜　交易勝率 '+pct(r.win)+'</small></section>'
 out+='<div class="dist60">'+r.parts.map(([v,b],j)=>'<div><b>第 '+(j+1)+' 路</b><br>'+v+' 萬<br><small>單檔 '+b+' 萬</small></div>').join('')+'</div>'
 out+='<p>假設股價 80 元，買一張就要 8 萬元。這組有 '+r.parts.filter(z=>z[1]>=8.24).length+' 路的單檔上限夠買。大盤弱時預算還會減少。</p>'
 out+='<details><summary>三路各自怎麼選？</summary>'+r.ids.map((v,i)=>'<p>第 '+(i+1)+' 路　'+v+'<br>'+recipes[v]+'</p>').join('')+'<p>一般把站上近 20 天均價的股票不到 45% 視為市場弱。領先股是近 20 天漲幅比大盤高的股票。每路獨立買整張，不能互借現金。</p><p>'+label(r)+'</p></details>'
 out+='<section class="graph60"><b>把起點都設為 100 元</b><small>點曲線看 '+date(series[at][0])+' 的價值</small><svg role="img" aria-label="每月底資產與大盤" data-chart60="1" viewBox="0 0 304 132"><path d="M8 12H296 M8 66H296 M8 120H296" stroke="#dce7ec" fill="none"/>'+line(2,'#bd621d','5 4')+(r===base?'':line(3,'#627cac','2 3'))+line(1,'#087860')+'<path d="M'+xx(at+1)+' 6V122" stroke="#385669"/><circle cx="'+xx(at+1)+'" cy="'+yy(series[at][1])+'" r="4" fill="#087860"/></svg><div class="legend60"><b>'+r.id+' '+series[at][1].toFixed(1)+'</b><b>大盤 '+series[at][2].toFixed(1)+'</b>'+(r===base?'':'<b>'+base.id+' '+base.months[at][1].toFixed(1)+'</b>')+'</div></section>'
 out+='<div class="chips60">'+btn('at',Math.max(0,at-1),'上個月')+btn('at',Math.min(series.length-1,at+1),'下個月')+btn('at',-1,'回期末')+'</div>'
 out+='<h3>換個起點，還贏得過大盤嗎？</h3><div class="chips60">'+['一年','三年','五年'].map((v,i)=>btn('term',i,v)).join('')+'</div>'
 const series2=r.period[s.term],dates2=dates[s.term],n=series2.filter(t=>t[1]).length,f=dates2[s.start],m=series2[s.start]
 out+='<p>'+r.id+' 贏過大盤 '+n+' ／ '+series2.length+' 段。點 ✓ 看贏，點 – 看落後或打平。區間有重疊。</p><div class="grid60">'+series2.map(([v,w],i)=>btn('start',i,w?'✓':'–').replace('<button','<button aria-label="'+date(dates2[i][0])+(w?' 勝出':' 落後或打平')+'" class="'+(w?'win60':'')+'"')).join('')+'</div>'
 out+='<small>'+date(f[0])+' 至 '+date(f[1])+'</small>'+row('這段報酬',r.id,'大盤')+row(s.term?'日線近似':'分 K',pc(m[0]),pc(f[2]))
 out+='<h3>拿掉大賺股後，還剩多少？</h3>'+row('全期比較',base.id,r.id)
 for(const [k,t] of [['ret','累積報酬'],['rm5','去前五檔'],['skip','跳過 2025'],['joint','再去前三檔'],['cost','費用滑價加倍'],['dd','最大回撤'],['win','交易勝率'],['long','長期報酬'],['longDD','長期回撤']])out+=row(t,['dd','win','longDD'].includes(k)?pct(base[k]):pc(base[k]),['dd','win','longDD'].includes(k)?pct(r[k]):pc(r[k]))
 out+=row('三路同跌',base.down+' 天',r.down+' 天')+row('結清筆數',base.n+' 筆',r.n+' 筆')
 out+='<details><summary>哪些組合容易一起跌？</summary><p>DS、DT、DU 同一天各跌至少 1% 共 '+shared[0]+' 天。三組同時有股票時，持股比重平均有 '+pct(shared[2])+' 重疊。</p>'
 const co=r===base?null:(s.pick>s.base?r.comp[s.base]:base.comp[s.pick])
 if(co)out+='<p>'+r.id+' 和 '+base.id+' 同跌 '+co[0]+' 天，平均重疊 '+pct(co[2])+'。</p>'
 return out+'<p>表中的「三路同跌」只看同一組裡的三份資金，三份都跌至少 1% 才算一天。</p></details><p>分 K 從 2023/05/23 起，大盤 +137.44%。跳過 2025 年大盤 +88.84%。長期用 2012/04 起的日線近似，大盤 +405.42%。都算到 2026/12/18。候選是看過歷史後挑的。</p></div>'
}

function compare59(data,s){
 const names=["原版","漲 10% 後退到 3% 賣","漲 15% 後退到 3% 賣","漲 12% 後退到 1% 賣","漲 12% 後退到 5% 賣","持有 15 天","持有 25 天","每天最多買兩檔","上月線少於三成五先等","市場弱只留領先股","市場弱減少新投入","常同跌就少買三成","先挑別組沒搶的股票","兩組看好就優先","市場熱挑強，冷挑穩定","依市場熱度換名單"]
 const rule=i=>names[i]
 const explain=['大盤跌至少 2%，三組隔天都不買。DP 輪流挑，DQ 看近週和近月，DR 優先找多份名單都看好的股票。','含費買 100 元，曾收在 110 元以上，回到 103 元或以下就安排全賣。','曾收在 115 元以上才啟動，回到 103 元或以下就賣。','曾收在 112 元以上，退到 101 元或以下就賣。','曾收在 112 元以上，退到 105 元或以下就賣。','滿 15 個交易日，下一個可成交的開盤賣掉剩餘持股。','讓股票多走 5 天，滿 25 天才安排到期賣出。','每天最多買進兩檔，DQ 近週弱時仍只買一檔。','近 20 天都有成交的股票中，不到 35% 站上自己的 20 天平均價，就暫停新買。','不到 45% 的股票站上 20 天平均價，僅新買過去 20 天贏過大盤的股票。','不到 45% 站上 20 天平均價時，每檔預算打七折。','過去 40 天有至少 3 天和其中一檔持股都跌 2% 以上，預算打七折。','同分鐘若其他兩組都沒把它排進前三名，先挑它。','自己名單中也在另一組同分鐘前三名的股票，排到前面。','至少一半股票站上 20 天平均價時，先買近 20 天漲得多的，否則優先買波動小的。','站上 20 天平均價的比例低於 40% 用 DR 排序，高於 60% 用 DP，其餘保留原名單。']
 const sample=data.modes59,pct=x=>x.toFixed(2)+'%',ret=x=>(x>0?'+':'')+pct(x),date=d=>String(d).slice(0,4)+'/'+String(d).slice(4,6)
 const btn=(k,x,t)=>'<button type="button" data-opt59="'+k+'" data-v59="'+x+'" aria-pressed="'+(s[k]===x)+'">'+t+'</button>'
 const select=(k,arr,caption)=>'<label>'+caption+'<select data-select59="'+k+'">'+arr.map(([v,label])=>'<option value="'+v+'" '+(s[k]===v?'selected':'')+'>'+label+'</option>').join('')+'</select></label>'
 const duo=(a,b)=>'<div class="twin59">'+a+b+'</div>',metric=(a,b)=>'<div><span>'+a+'</span><strong>'+b+'</strong></div>'
 const row=(a,b,c)=>'<div class="line59"><span>'+a+'</span><b>'+b+'</b><b>'+c+'</b></div>'
 const trio=data.tri59
 function pressure(all,three,five,skip,joint){
 const vals=[all,three,five,skip,joint],low=Math.min(0,...vals),hi=Math.max(137.44,...vals),pos=x=>100*(x-low)/(hi-low)
 return '<section class="stress59"><b>少了贏家還剩多少？</b><small>點一列看差距。橘色短線代表同期大盤。</small>'+vals.map((v,j)=>{
 const m=j<3?137.44:88.84,on=j===s.risk,name=['全部','去前三檔','去前五檔','去 2025','去 2025＋前三'][j]
 return '<button data-opt59="risk" data-v59="'+j+'" aria-pressed="'+on+'"><span>'+name+'</span><i><em style="left:'+Math.min(pos(v),pos(0))+'%;width:'+Math.abs(pos(v)-pos(0))+'%;background:'+(v>m?'#168370':'#8c9eb5')+'"></em><u style="left:'+pos(m)+'%"></u></i><strong>'+ret(v)+'</strong></button>'
 }).join('')+'<p>'+['保留所有股票','排除最賺的三檔重跑','排除最賺的五檔重跑','跳過 2025 年重跑','同時去掉 2025 年與前三檔'][s.risk]+'，比大盤 '+ret(s.risk<3?137.44:88.84)+(vals[s.risk]>=(s.risk<3?137.44:88.84)?' 多 ':' 少 ')+Math.abs(vals[s.risk]-(s.risk<3?137.44:88.84)).toFixed(2)+' 個百分點。</p></section>'
 }
 let out='<div id="lab59"><h3>少了大賺股，還能贏嗎？</h3><div class="choice59 two59">'+['各組分工','一起調整','少買重複','防回吐','兩組比較','自由搭配'].map((v,i)=>btn('mode',[4,0,1,2,3,5][i],v)).join('')+'</div>'
 if(s.mode===5){
 const pos=[s.g0,s.g1,s.g2],i=pos.reduce((n,x)=>n*16+x,0)
 out+='<p>三組各有 100 萬元。每組可選 16 種做法，共 4,096 種搭配。先點範例，或自己換一組。</p><div class="choice59 two59">'
 out+=['原版','分 K 報酬最高','分 K 跌幅最小','日線報酬最高','一年贏最多','同跌最少','154 · 兼顧長期','2458 · 起點改善','2350 · 去贏家','145 · 小改版'].map((v,j)=>'<button data-opt59="preset" data-v59="'+[...data.preset59,2349,144][j]+'" aria-pressed="'+(i===[...data.preset59,2349,144][j])+'">'+v+'</button>').join('')+'</div>'
 for(const [j,k] of pos.entries()){
 const v=sample[j*16+k]
 out+=select('g'+j,sample.slice(j*16,j*16+16).map((x,t)=>[t,x.id+' · '+rule(t)]),['DP 輪流挑','DQ 看週月','DR 找共識'][j])
 if(k)out+='<small>'+explain[k]+'</small>'
 }
 const x=data.board59[i],b=data.board59[0]
 out+='<p>搭配 '+(i+1)+'　'+pos.map((k,j)=>sample[j*16+k].id).join(' ＋ ')+'</p>'
 out+=duo(metric('分 K 合計',ret(x[0])),metric('最多跌幅',pct(x[1])))
 out+=pressure(x[0],x[8],x[9],x[10],x[11])
 out+=row('各 100 萬','原版','你的搭配')
 ;['累積報酬','最多跌幅','交易勝率','三組同跌','最差一天','一年贏大盤','長期收益','五年贏大盤','拿掉前三股','拿掉前五股','去 2025','再去前三股','長期最多跌','長期同跌'].forEach((title,j)=>{
 const f=v=>j===3||j===13?v+' 天':j===5?v+'/154':j===7?v+'/39':pct(v)
 out+=row(title,f(b[j]),f(x[j]))
 })
 return out+'<p>三組同跌是同一天各跌至少 1%。短期比較累積報酬、勝率、最多跌幅和同跌天數。範例是看完結果挑出的，換時間未必有效。</p><p>分 K 從 2023/05 開始，大盤 +137.44%。長期用 2012/04 起的日線近似，大盤 +405.42%。都算到 2026/12/18。這裡只做試算。</p></div>'
 }
 if(s.mode===3){
 const opts=id=>sample.filter(x=>x.id!==id).map(x=>[x.id,x.id+' · '+x.label])
 const a=sample.find(x=>x.id===s.a),b=sample.find(x=>x.id===s.b),q=data.pair59.find(x=>x.slice(0,2).includes(s.a)&&x.slice(0,2).includes(s.b))
 out+=select('a',opts(s.b),'第一組')+select('b',opts(s.a),'第二組')
 out+=duo(metric('持股重疊',pct(q[2])),metric('一起跌至少 1%',q[3]+' 天'))
 out+='<p>同跌的 '+q[3]+' 天中，有 '+q[9]+' 天收盤沒持有同一檔。兩組各 100 萬，合計 '+ret(q[4])+'，最多跌 '+pct(q[5])+'。</p>'
 out+=row('分 K 全期',s.a,s.b)+row('累積收益',ret(a.periods[0]),ret(b.periods[0]))+row('交易勝率',pct(a.win),pct(b.win))+row('最大跌幅',pct(a.dd),pct(b.dd))+row('去前三股',ret(a.periods[1]),ret(b.periods[1]))+row('去 2025',ret(a.periods[3]),ret(b.periods[3]))+row('一年勝出',a.beat+'/154',b.beat+'/154')+row('長期收益',ret(a.periods[5]),ret(b.periods[5]))+row('長期最多跌',pct(a.worst),pct(b.worst))+row('五年勝出',a.five+'/39',b.five+'/39')
 return out+'<p>持股重疊只看雙方都有股票的日子，同一檔取兩邊較小的持股比重再加總。長期用日線近似。勝出代表贏過同期大盤。</p></div>'
 }
 const cap=s.mode?0:s.cap,index=s.mode===4?46+s.mask:s.mode===1?s.order:s.mode===2?s.limit:s.plan+cap*16,t=trio[index],base=trio[cap*16],plan=t.plan,block=t.block
 if(s.mode===4){
 out+='<p>每組 100 萬。點一下換買賣規則，再點一下恢復原版。只影響試算。</p><div class="choice59 two59">'
 ;['每天最多兩檔','偏弱時少買三成','別組也看好優先'].forEach((label,i)=>{
 const on=!!(s.mask&(1<<i)),slot=['DP','DQ','DR'][i]
 out+='<button type="button" data-opt59="mask" data-v59="'+(s.mask^(1<<i))+'" aria-pressed="'+on+'"><b>'+slot+'　'+(on?'✓ 已換':'原版')+'</b><br>'+label+'</button>'
 })
 out+='</div><details><summary>分工'+String(s.mask).padStart(2,'0')+' · 看規則和例子</summary><p>'+explain[0]+'</p>'+[7,10,13].map((n,i)=>'<p>'+['DP','DQ','DR'][i]+'　'+explain[n]+'</p>').join('')+'</details>'
 }else if(s.mode===1){
 const text=['','前兩組都持有就跳過','有一組買就減半','有一組買就打七折']
 out+=select('order',trio.slice(32,41).map((x,i)=>[i+32,x.ids[0]+' 先挑 · '+text[x.block]]),'每組 100 萬，誰先挑？')
 out+='<p>'+t.ids.join(' → ')+'。'+['','前兩組都持有，最後一組才跳過。','前面至少一組有買，這檔預算減半。','前面只要有一組買過，這檔預算打七折。'][block]+'只看昨天持股和今天這分鐘以前（含當下）已買的股票。</p>'
 }else if(s.mode===2){
 out+=select('limit',[1,2,3,4,5].map((x,i)=>[i+41,'剩 '+x+'% 或更低就安排賣出']),'各檔曾漲到 12% 才啟動，剩多少就賣？')
 out+='<p>例如含費買入 100 元，曾收在 112 元以上，後來收在 '+(101+s.limit-41)+' 元或更低，下一個可成交開盤賣剩餘股票。成交價可能更低。原版只有 DP、DQ 用這條規則。</p>'
 }else{
 out+='<div class="choice59 two59">'+btn('cap',0,'每組 100 萬')+btn('cap',1,'100 萬分三份')+'</div>'
 out+=select('plan',trio.slice(0,16).map(x=>[x.plan,String(x.plan).padStart(2,'0')+' · '+rule(x.plan)]),'選擇試算方法')
 out+='<p>'+explain[plan]+'</p>'
 }
 const diff=(x,u)=>Math.abs(x)<.005?'持平':(x>0?'多 ':'少 ')+(u===' 天'?Math.abs(x):Math.abs(x).toFixed(2))+u
 out+=duo(metric('三組一起跌 ≥ 1%',t.down+' 天'),metric('從高點最多跌',pct(t.dd)))
 out+='<div class="hint59">'+(t===base||index===46?'原版比較基準 · '+t.beat+' / 154 段一年試算贏大盤':'和原版比，同跌'+diff(t.down-base.down,' 天')+'，最多跌幅'+diff(t.dd-base.dd,' 個百分點')+'，獲利'+diff((t.ret-base.ret)*t.total/1e6,' 萬元'))+'。</div>'
 out+=pressure(t.ret,t.rm,t.rm5,t.skip,t.joint)
 const path=t.months,p=s.point<0?path.length-1:s.point,now=path[p],top=Math.max(...path.flatMap(x=>x.slice(1,3))),bottom=Math.min(...path.flatMap(x=>x.slice(1,3))),X=i=>9+i*286/(path.length-1),Y=x=>106-(x-bottom)*95/(top-bottom)
 const line=(col,color)=>'<polyline fill="none" stroke="'+color+'" stroke-width="2.7" stroke-linejoin="round" points="'+path.map((r,i)=>X(i)+','+Y(r[col])).join(' ')+'"/><circle r="4" fill="'+color+'" cx="'+X(p)+'" cy="'+Y(now[col])+'"/>'
 const money=x=>(x*t.total/1e6).toFixed(1)+' 萬'
 out+='<section class="plot59"><small>'+date(now[0])+' 月底或期末 · 點線圖可換月份</small><div><b>合計 '+money(now[1])+'</b><b>大盤 '+money(now[2])+'</b></div><svg data-chart59="1" role="img" aria-label="三組合計和大盤的資產曲線" viewBox="0 0 304 120"><path stroke="#ffffff55" d="M9 59H295 M'+X(p)+' 5V114"/>'+line(2,'#ffd187')+line(1,'#78f4db')+'</svg><div><small>2023/05</small><small>距高點跌 '+pct(now[3])+'</small><small>2026/12</small></div></section>'
 out+='<div class="choice59">'+btn('point',Math.max(0,p-1),'上個月')+btn('point',Math.min(path.length-1,p+1),'下個月')+btn('point',-1,'回期末')+'</div>'
 out+=duo(metric('全期累積報酬',ret(t.ret)),metric('最多跌幅',pct(t.dd)))
 out+='<p>大盤同期 '+ret(137.44)+'。下表固定看整段期間，換月份只影響曲線。'+(cap?'100 萬平均拆成三份，各自買整張，能買到的股票也會改變。':'本金共 300 萬，各自操作，不互借資金。')+'</p>'
 out+=row('同額本金','原本三組','這次選擇')
 for(const [key,name,unit] of [['ret','累積報酬'],['win','交易勝率'],['dd','最多跌幅'],['over','兩兩重疊'],['all','三組都持有'],['down','三組同跌',' 天'],['loss2','兩組以上跌1%',' 天'],['worst','最差一天'],['expo','平均投入'],['rm','拿掉前三股'],['rm5','拿掉前五股'],['skip','去 2025'],['joint','再去前三股'],['beat','一年贏大盤','/154'],['long','長期報酬'],['longDD','長期最多跌'],['five','五年贏大盤','/39']]){
 const f=x=>unit?x+unit:pct(x)
 out+=row(name,f(base[key]),f(t[key]))
 }
 const m=t.periods[s.start],day=d=>date(d)+'/'+String(d).slice(6)
 out+='<h3>換一天開始，能贏大盤嗎？</h3><p>每格是一段約一年的試算。點一下看結果。綠色 ✓ 贏過大盤，灰色 – 落後或打平。</p>'
 for(const y of [2023,2024,2025]){
 const cells=t.periods.map((v,i)=>[v,i]).filter(([v])=>Math.floor(v[0]/10000)===y)
 out+='<b>'+y+' 起跑　'+cells.filter(([v])=>v[4]).length+' / '+cells.length+' 段勝出</b><div class="grid59">'+cells.map(([v,i])=>'<button aria-label="'+day(v[0])+(v[4]?' 勝出':' 未贏')+'" class="'+(v[4]?'won':'')+'" data-opt59="start" data-v59="'+i+'" aria-pressed="'+(i===s.start)+'">'+(v[4]?'✓':'–')+'</button>').join('')+'</div>'
 }
 out+=select('start',t.periods.map((u,i)=>[i,day(u[0])+' 至 '+day(u[1])]),'試算期間')
 out+=duo(metric('三組合計',ret(m[2])),metric('同期大盤',ret(m[3])))
 out+='<p>相差 '+(m[2]-m[3]).toFixed(2)+' 個百分點。區間有重疊，這些結果並非 154 次獨立測試。</p>'
 out+='<details><summary>怎麼解讀重疊、同跌和去前三股？</summary><p>三組都有持股時，兩兩重疊取三對的平均。若同一檔在三組各占 20%、15%、5%，三組都持有的部分算 5%。同跌指三組在同一天各跌至少 1%。</p><p>拿掉前三股會先算三組合計最賺的三檔，再全部排除重跑。去 2025 分兩段從現金起跑，大盤同期 +88.84%。「再去前三股」同時排除兩者。</p><p>長期採 2012/04 至 2026/12 日線隔日開盤近似，大盤 +405.42%。短期採 2023/05 至 2026/12 分 K。交易勝率只計已結清的持倉。</p></details><p>歷史試算不會改動雲端帳戶，也不保證未來獲利。</p></div>'
 return out
}

function compare58(data,s){
 const names=['原版','月線下先不買','週月都弱只買一檔','震盪時少買三成','避開常一起跌的股票','跳高超過 3% 就不追','大盤走弱賣掉落後股','賺 12% 後防回吐','弱市先賣一半弱股','至少三組認同才優先','弱市換名單','保留首選再分散']
 const rule=i=>names[i]
 const explain=['DL 輪流挑，DM 看近週，DN 看近月與近週，DO 看半年均線。四組遇到大盤收盤跌至少 2%，隔天都不新買。','大盤跌到近 20 天平均價以下，隔天先不買。','大盤近 5 天和 20 天都沒漲，隔天只新買一檔。','近 20 天大盤每日漲跌的平方平均再開根號達 1.5%，20 萬預算降到 14 萬。','過去 40 天裡，和其中一檔持股有至少 3 天都跌 2% 以上，就跳過。','第一批價格比前一天高超過 3% 就不買。','持有滿 5 天，大盤在近 20 天平均價下，股票又輸給大盤，下一個開盤賣。','收盤曾賺至少 12%，之後回到只賺 3% 或更低就安排賣出。隔天可能賣得更低。','持有滿 5 天，大盤低於月線，股票既虧錢又輸大盤，先賣半數整張。','同一分鐘至少三組都排進前三名，優先買進。','大盤低於月線時用 DO 名單，否則近週沒漲就看 DN。','保留第一名，接著看下一組。避開常同跌股票，弱市先賣一半弱股。']
 const sample=data.modes58,pct=x=>x.toFixed(2)+'%',ret=x=>(x>0?'+':'')+pct(x),date=d=>String(d).slice(0,4)+'/'+String(d).slice(4,6)
 const btn=(k,x,t)=>'<button type="button" data-opt58="'+k+'" data-v58="'+x+'" aria-pressed="'+(s[k]===x)+'">'+t+'</button>'
 const select=(k,arr,caption)=>'<label>'+caption+'<select data-select58="'+k+'">'+arr.map(([v,label])=>'<option value="'+v+'" '+(s[k]===v?'selected':'')+'>'+label+'</option>').join('')+'</select></label>'
 const duo=(a,b)=>'<div class="twin58">'+a+b+'</div>',metric=(a,b)=>'<div><span>'+a+'</span><strong>'+b+'</strong></div>'
 const row=(a,b,c)=>'<div class="line58"><span>'+a+'</span><b>'+b+'</b><b>'+c+'</b></div>'
 const trio=data.tri58
 let out='<div id="lab58"><h3>DL 到 DO，分開做會更穩嗎？</h3><div class="choice58 two58">'+['各組分工','一起調整','少買重複','不追高','兩組比較','自由搭配'].map((v,i)=>btn('mode',[4,0,1,2,3,5][i],v)).join('')+'</div>'
 if(s.mode===5){
 const pos=[s.g0,s.g1,s.g2,s.g3],i=pos.reduce((n,x)=>n*12+x,0)
 out+='<p>四組各有 100 萬元。每組可選 12 種做法，共 20,736 種搭配。先點範例，或自己換一組。</p><div class="choice58 two58">'
 out+=['原版','分 K 報酬最高','分 K 跌幅最小','日線報酬最高','短期四項改善例'].map((v,j)=>'<button data-opt58="preset" data-v58="'+data.preset58[j]+'" aria-pressed="'+(i===data.preset58[j])+'">'+v+'</button>').join('')+'</div>'
 for(const [j,k] of pos.entries()){
 const v=sample[j*12+k]
 out+=select('g'+j,sample.slice(j*12,j*12+12).map((x,t)=>[t,x.id+' · '+rule(t)]),['DL 輪流挑','DM 看近週','DN 分週月','DO 看半年線'][j])
 if(k)out+='<small>'+explain[k]+'</small>'
 }
 const x=data.board58[i],b=data.board58[0]
 out+=duo(metric('分 K 合計',ret(x[0])),metric('最多跌幅',pct(x[1])))
 out+=row('各 100 萬','原版','你的搭配')
 ;['累積報酬','最多跌幅','交易勝率','四組同跌','最差一天','一年贏大盤','長期收益','五年贏大盤'].forEach((title,j)=>{
 const f=v=>j===3?v+' 天':j===5?v+'/154':j===7?v+'/39':pct(v)
 out+=row(title,f(b[j]),f(x[j]))
 })
 return out+'<p>四組同跌是同一天各跌至少 1%。短期比較累積報酬、勝率、最多跌幅和同跌天數。範例是看完結果挑出的，換時間未必有效。</p><p>分 K 從 2023/05 開始，大盤 +137.44%。長期用 2012/04 起的日線近似，大盤 +405.42%。都算到 2026/12/18。這裡只做試算。</p></div>'
 }
 if(s.mode===3){
 const opts=id=>sample.filter(x=>x.id!==id).map(x=>[x.id,x.id+' · '+x.label])
 const a=sample.find(x=>x.id===s.a),b=sample.find(x=>x.id===s.b),q=data.pair58.find(x=>x.slice(0,2).includes(s.a)&&x.slice(0,2).includes(s.b))
 out+=select('a',opts(s.b),'第一組')+select('b',opts(s.a),'第二組')
 out+=duo(metric('持股重疊',pct(q[2])),metric('一起跌至少 1%',q[3]+' 天'))
 out+='<p>同跌的 '+q[3]+' 天中，有 '+q[9]+' 天收盤沒持有同一檔。兩組各 100 萬，合計 '+ret(q[4])+'，最多跌 '+pct(q[5])+'。</p>'
 out+=row('分 K 全期',s.a,s.b)+row('累積收益',ret(a.periods[0]),ret(b.periods[0]))+row('交易勝率',pct(a.win),pct(b.win))+row('最大跌幅',pct(a.dd),pct(b.dd))+row('去前三股',ret(a.periods[1]),ret(b.periods[1]))+row('去 2025',ret(a.periods[3]),ret(b.periods[3]))+row('一年勝出',a.beat+'/154',b.beat+'/154')+row('長期收益',ret(a.periods[5]),ret(b.periods[5]))+row('長期最多跌',pct(a.worst),pct(b.worst))+row('五年勝出',a.five+'/39',b.five+'/39')
 return out+'<p>持股重疊只看雙方都有股票的日子，同一檔取兩邊較小的持股比重再加總。長期用日線近似。勝出代表贏過同期大盤。</p></div>'
 }
 const cap=s.mode?0:s.cap,index=s.mode===4?41+s.mask:s.mode===1?s.order:s.mode===2?s.limit:s.plan+cap*12,t=trio[index],base=trio[cap*12],plan=t.plan,block=t.block
 if(s.mode===4){
 out+='<p>每組 100 萬。點一下換買賣規則，再點一下恢復原版。只影響試算。</p><div class="choice58 two58">'
 ;['避開常同跌的股票','跳高逾 3% 不追','賺 12% 後防回吐','弱市先減半弱股'].forEach((label,i)=>{
 const on=!!(s.mask&(1<<i)),slot=['DL','DM','DN','DO'][i]
 out+='<button type="button" data-opt58="mask" data-v58="'+(s.mask^(1<<i))+'" aria-pressed="'+on+'"><b>'+slot+'　'+(on?'✓ 已換':'原版')+'</b><br>'+label+'</button>'
 })
 out+='</div><details><summary>分工'+String(s.mask).padStart(2,'0')+' · 看規則和例子</summary><p>'+explain[0]+'</p><p>例如昨天 100 元，DM 換規則後，今天第一批 104 元就跳過，103 元仍可買。</p>'+[4,5,7,8].map((n,i)=>'<p>'+['DL','DM','DN','DO'][i]+'　'+explain[n]+'</p>').join('')+'</details>'
 }else if(s.mode===1){
 const text=['','前三組都買才跳過','兩組已買就減半','有一組買就打七折']
 out+=select('order',trio.slice(24,36).map((x,i)=>[i+24,x.ids[0]+' 先挑 · '+text[x.block]]),'每組 100 萬，誰先挑？')
 out+='<p>'+t.ids.join(' → ')+'。'+['','前三組都持有，最後一組才跳過。','前面至少兩組有買，這檔預算減半。','前面只要有一組買過，這檔預算打七折。'][block]+'只看昨天持股和今天這分鐘以前（含當下）已買的股票。</p>'
 }else if(s.mode===2){
 out+=select('limit',[1,2,3,4,5].map((x,i)=>[i+36,'比前收高超過 '+x+'% 就不買']),'第一批漲多少就跳過？')
 out+='<p>例如前一天收 100 元，今天第一批高於 '+(101+s.limit-36)+' 元就不買。原有持股照常管理。</p>'
 }else{
 out+='<div class="choice58 two58">'+btn('cap',0,'每組 100 萬')+btn('cap',1,'100 萬分四份')+'</div>'
 out+=select('plan',trio.slice(0,12).map(x=>[x.plan,String(x.plan).padStart(2,'0')+' · '+rule(x.plan)]),'選擇試算方法')
 out+='<p>'+explain[plan]+'</p>'
 }
 const diff=(x,u)=>Math.abs(x)<.005?'持平':(x>0?'多 ':'少 ')+(u===' 天'?Math.abs(x):Math.abs(x).toFixed(2))+u
 out+=duo(metric('四組一起跌 ≥ 1%',t.down+' 天'),metric('從高點最多跌',pct(t.dd)))
 out+='<div class="hint58">'+(t===base||index===41?'原版比較基準 · '+t.beat+' / 154 段一年試算贏大盤':'和原版比，同跌'+diff(t.down-base.down,' 天')+'，最多跌幅'+diff(t.dd-base.dd,' 個百分點')+'，獲利'+diff((t.ret-base.ret)*t.total/1e6,' 萬元'))+'。</div>'
 const path=t.months,p=s.point<0?path.length-1:s.point,now=path[p],top=Math.max(...path.flatMap(x=>x.slice(1,3))),bottom=Math.min(...path.flatMap(x=>x.slice(1,3))),X=i=>9+i*286/(path.length-1),Y=x=>106-(x-bottom)*95/(top-bottom)
 const line=(col,color)=>'<polyline fill="none" stroke="'+color+'" stroke-width="2.7" stroke-linejoin="round" points="'+path.map((r,i)=>X(i)+','+Y(r[col])).join(' ')+'"/><circle r="4" fill="'+color+'" cx="'+X(p)+'" cy="'+Y(now[col])+'"/>'
 const money=x=>(x*t.total/1e6).toFixed(1)+' 萬'
 out+='<section class="plot58"><small>'+date(now[0])+' 月底或期末 · 點線圖可換月份</small><div><b>合計 '+money(now[1])+'</b><b>大盤 '+money(now[2])+'</b></div><svg data-chart58="1" role="img" aria-label="四組合計和大盤的資產曲線" viewBox="0 0 304 120"><path stroke="#ffffff55" d="M9 58H295 M'+X(p)+' 5V114"/>'+line(2,'#ffd187')+line(1,'#78f4db')+'</svg><div><small>2023/05</small><small>距高點跌 '+pct(now[3])+'</small><small>2026/12</small></div></section>'
 out+='<div class="choice58">'+btn('point',Math.max(0,p-1),'上個月')+btn('point',Math.min(path.length-1,p+1),'下個月')+btn('point',-1,'回期末')+'</div>'
 out+=duo(metric('全期累積報酬',ret(t.ret)),metric('最多跌幅',pct(t.dd)))
 out+='<p>大盤同期 '+ret(137.44)+'。下表固定看整段期間，換月份只影響曲線。'+(cap?'100 萬平均拆成四份，各自買整張，能買到的股票也會改變。':'本金共 400 萬，各自操作，不互借資金。')+'</p>'
 out+=row('同額本金','原本四組','這次選擇')
 for(const [key,name,unit] of [['ret','累積報酬'],['win','交易勝率'],['dd','最多跌幅'],['over','兩兩重疊'],['all','四組都持有'],['down','四組同跌',' 天'],['loss3','三組以上跌1%',' 天'],['worst','最差一天'],['expo','平均投入'],['rm','拿掉前三股'],['rm5','拿掉前五股'],['skip','去 2025'],['joint','再去前三股'],['beat','一年贏大盤','/154'],['long','長期報酬'],['longDD','長期最多跌'],['five','五年贏大盤','/39']]){
 const f=x=>unit?x+unit:pct(x)
 out+=row(name,f(base[key]),f(t[key]))
 }
 const m=t.periods[s.start],day=d=>date(d)+'/'+String(d).slice(6)
 out+='<h3>換一天開始，能贏大盤嗎？</h3><p>每格是不同日子開始的一年。點一下看結果。綠色 ✓ 贏過大盤，灰色 – 落後或打平。</p>'
 for(const y of [2023,2024,2025]){
 const cells=t.periods.map((v,i)=>[v,i]).filter(([v])=>Math.floor(v[0]/10000)===y)
 out+='<b>'+y+' 起跑　'+cells.filter(([v])=>v[4]).length+' / '+cells.length+' 段勝出</b><div class="grid58">'+cells.map(([v,i])=>'<button aria-label="'+day(v[0])+(v[4]?' 勝出':' 未贏')+'" class="'+(v[4]?'won':'')+'" data-opt58="start" data-v58="'+i+'" aria-pressed="'+(i===s.start)+'">'+(v[4]?'✓':'–')+'</button>').join('')+'</div>'
 }
 out+=select('start',t.periods.map((u,i)=>[i,day(u[0])+' 至 '+day(u[1])]),'試算期間')
 out+=duo(metric('四組合計',ret(m[2])),metric('同期大盤',ret(m[3])))
 out+='<p>相差 '+(m[2]-m[3]).toFixed(2)+' 個百分點。區間有重疊，這些結果並非 154 次獨立測試。</p>'
 out+='<details><summary>怎麼解讀重疊、同跌和去前三股？</summary><p>四組都有持股時，兩兩重疊取六對的平均。若同一檔在四組各占 20%、15%、8%、5%，四組都持有的部分算 5%。同跌指四組在同一天各跌至少 1%。</p><p>拿掉前三股會先算四組合計最賺的三檔，再全部排除重跑。去 2025 分兩段從現金起跑，大盤同期 +88.84%。「再去前三股」同時排除兩者。</p><p>長期採 2012/04 至 2026/12 日線隔日開盤近似，大盤 +405.42%。短期採 2023/05 至 2026/12 分 K。交易勝率只計已結清的持倉。</p></details><p>歷史試算不會改動雲端帳戶，也不保證未來獲利。</p></div>'
 return out
}

function compare57(data,s){
 const names=['各自挑股票','近週沒漲就少買','大跌隔天不買','落後大盤提早賣','強勢股多留十天','弱的早賣，強的多留','近週沒漲換組','看三段行情換組','四組都看好才優先','第一名保留，後面換組','看行情換組和賣出','先看共識再調整賣出']
 const rule=i=>names[i]
 const explain=['DH 輪流挑三份名單，DI 看近週，DJ 看近月和近週，DK 看半年均線。四組各自買賣。','大盤近 5 天沒漲，原本能用 20 萬的股票只用 14 萬。','大盤收盤跌至少 2%，下一個交易日暫停新買，原有持股照常管理。','持有滿 10 天還在賠，也輸給大盤，隔天開盤賣。','第 20 天賺至少 12%，也站上 10 日平均價，最多留到第 30 天。','滿 10 天還賠且落後大盤就提早賣，第 20 天仍強勢就多留。','近 5 天沒漲，依 DH → DI → DJ → DK → DH 改用下一組名單。','先看半年線，再看近月和近週。走弱時依序換前一組、後兩組或下一組。','同一分鐘至少三組都排在前三名，就排到自己名單前面。','自己先挑一檔，再看下一組的名單，最後才挑自己的其他股票。','照三段行情換組，搭配弱的早賣、強的多留。','先買至少四組都看好的股票，再讓弱的早賣、強的多留。']
 const sample=data.modes57,pct=x=>x.toFixed(2)+'%',ret=x=>(x>0?'+':'')+pct(x),date=d=>String(d).slice(0,4)+'/'+String(d).slice(4,6)
 const btn=(k,x,t)=>'<button type="button" data-opt57="'+k+'" data-v57="'+x+'" aria-pressed="'+(s[k]===x)+'">'+t+'</button>'
 const select=(k,arr,caption)=>'<label>'+caption+'<select data-select57="'+k+'">'+arr.map(([v,label])=>'<option value="'+v+'" '+(s[k]===v?'selected':'')+'>'+label+'</option>').join('')+'</select></label>'
 const duo=(a,b)=>'<div class="twin57">'+a+b+'</div>',metric=(a,b)=>'<div><span>'+a+'</span><strong>'+b+'</strong></div>'
 const row=(a,b,c)=>'<div class="line57"><span>'+a+'</span><b>'+b+'</b><b>'+c+'</b></div>'
 const trio=data.tri57
 let out='<div id="lab57"><h3>四組一起跌，怎麼減少損失？</h3><div class="choice57 two57">'+['四組合計','減少重複','大跌後停買','兩組比較'].map((v,i)=>btn('mode',i,v)).join('')+'</div>'
 if(s.mode===3){
 const opts=id=>sample.filter(x=>x.id!==id).map(x=>[x.id,x.id+' · '+x.label])
 const a=sample.find(x=>x.id===s.a),b=sample.find(x=>x.id===s.b),q=data.pair57.find(x=>x.slice(0,2).includes(s.a)&&x.slice(0,2).includes(s.b))
 out+=select('a',opts(s.b),'第一組')+select('b',opts(s.a),'第二組')
 out+=duo(metric('持股重疊',pct(q[2])),metric('一起跌至少 1%',q[3]+' 天'))
 out+='<p>同跌的 '+q[3]+' 天中，有 '+q[9]+' 天收盤沒持有同一檔。兩組各 100 萬，合計 '+ret(q[4])+'，最多跌 '+pct(q[5])+'。</p>'
 out+=row('分 K 全期',s.a,s.b)+row('累積收益',ret(a.periods[0]),ret(b.periods[0]))+row('交易勝率',pct(a.win),pct(b.win))+row('最大跌幅',pct(a.dd),pct(b.dd))+row('去前三股',ret(a.periods[1]),ret(b.periods[1]))+row('去 2025',ret(a.periods[3]),ret(b.periods[3]))+row('一年勝出',a.beat+'/154',b.beat+'/154')+row('長期收益',ret(a.periods[5]),ret(b.periods[5]))+row('長期最多跌',pct(a.worst),pct(b.worst))+row('五年勝出',a.five+'/39',b.five+'/39')
 return out+'<p>持股重疊只看雙方都有股票的日子，同一檔取兩邊較小的持股比重再加總。長期用日線近似。勝出代表贏過同期大盤。</p></div>'
 }
 const cap=s.mode?0:s.cap,index=s.mode===1?s.order:s.mode===2?s.limit:s.plan+cap*12,t=trio[index],base=trio[cap*12],plan=t.plan,block=t.block
 if(s.mode===1){
 const text=['','前三組都買才跳過','兩組已買就減半','有一組買就打七折']
 out+=select('order',trio.slice(24,36).map((x,i)=>[i+24,x.ids[0]+' 先挑 · '+text[x.block]]),'每組 100 萬，誰先挑？')
 out+='<p>'+t.ids.join(' → ')+'。'+['','前三組都持有，最後一組才跳過。','前面至少兩組有買，這檔預算減半。','前面只要有一組買過，這檔預算打七折。'][block]+'只看昨天持股和今天這分鐘以前（含當下）已買的股票。</p>'
 }else if(s.mode===2){
 out+=select('limit',[1,1.5,2,2.5,3].map((x,i)=>[i+36,'大盤跌至少 '+x+'%']),'收盤跌多少，隔天先不買？')
 out+='<p>例如門檻設 2%，大盤從 20,000 點跌到 19,600 點，隔天就不開新部位。已買的照舊管理。</p>'
 }else{
 out+='<div class="choice57 two57">'+btn('cap',0,'每組 100 萬')+btn('cap',1,'100 萬分四份')+'</div>'
 out+=select('plan',trio.slice(0,12).map(x=>[x.plan,String(x.plan).padStart(2,'0')+' · '+rule(x.plan)]),'選擇試算方法')
 out+='<p>'+explain[plan]+'</p>'
 }
 out+=duo(metric('四組都跌至少 1%',t.down+' 天'),metric('最差一天',pct(t.worst)))
 const path=t.months,p=s.point<0?path.length-1:s.point,now=path[p],top=Math.max(...path.flatMap(x=>x.slice(1,3))),bottom=Math.min(...path.flatMap(x=>x.slice(1,3))),X=i=>9+i*286/(path.length-1),Y=x=>106-(x-bottom)*95/(top-bottom)
 const line=(col,color)=>'<polyline fill="none" stroke="'+color+'" stroke-width="2.7" stroke-linejoin="round" points="'+path.map((r,i)=>X(i)+','+Y(r[col])).join(' ')+'"/><circle r="4" fill="'+color+'" cx="'+X(p)+'" cy="'+Y(now[col])+'"/>'
 const money=x=>(x*t.total/1e6).toFixed(1)+' 萬'
 out+='<section class="plot57"><small>'+date(now[0])+' 月底或期末 · 點線圖可換月份</small><div><b>合計 '+money(now[1])+'</b><b>大盤 '+money(now[2])+'</b></div><svg data-chart57="1" role="img" aria-label="四組合計和大盤的資產曲線" viewBox="0 0 304 120"><path stroke="#ffffff55" d="M9 57H295 M'+X(p)+' 5V114"/>'+line(2,'#ffd187')+line(1,'#78f4db')+'</svg><div><small>2023/05</small><small>距高點跌 '+pct(now[3])+'</small><small>2026/12</small></div></section>'
 out+='<div class="choice57">'+btn('point',Math.max(0,p-1),'上個月')+btn('point',Math.min(path.length-1,p+1),'下個月')+btn('point',-1,'回期末')+'</div>'
 out+=duo(metric('全期累積報酬',ret(t.ret)),metric('最多跌幅',pct(t.dd)))
 out+='<p>大盤同期 '+ret(137.44)+'。下表固定看整段期間，換月份只影響曲線。'+(cap?'100 萬平均拆成四份，各自買整張，能買到的股票也會改變。':'本金共 400 萬，各自操作，不互借資金。')+'</p>'
 out+=row('同額本金','原本四組','這次選擇')
 for(const [key,name,unit] of [['ret','累積報酬'],['win','交易勝率'],['dd','最多跌幅'],['over','兩兩重疊'],['all','四組都持有'],['down','四組同跌',' 天'],['loss3','至少三組跌',' 天'],['worst','最差一天'],['expo','平均投入'],['rm','拿掉前三股'],['rm5','拿掉前五股'],['skip','去 2025'],['joint','再去前三股'],['beat','一年贏大盤','/154'],['long','長期報酬'],['longDD','長期最多跌'],['five','五年贏大盤','/39']]){
 const f=x=>unit?x+unit:pct(x)
 out+=row(name,f(base[key]),f(t[key]))
 }
 const m=t.start[s.start]
 out+='<h3>換個月開始，持有一年</h3>'+select('start',t.start.map((u,i)=>[i,date(u[0])+' 開始 · '+(u[2]>u[3]?'贏過大盤':'落後或打平')]),'選擇起點')
 out+=duo(metric('四組合計',ret(m[2])),metric('同期大盤',ret(m[3])))
 out+='<p>相差 '+(m[2]-m[3]).toFixed(2)+' 個百分點。31 個月初再平移日期，合計 154 段，有些日子重複計入。</p>'
 out+='<details><summary>怎麼解讀重疊、同跌和去前三股？</summary><p>四組都有持股時，兩兩重疊取六對的平均。若同一檔在四組各占 20%、15%、8%、5%，四組都持有的部分算 5%。同跌指四組在同一天各跌至少 1%。</p><p>拿掉前三股會先算四組合計最賺的三檔，再全部排除重跑。去 2025 分兩段從現金起跑，大盤同期 +88.84%。「再去前三股」同時排除兩者。</p><p>長期採 2012/04 至 2026/12 日線隔日開盤近似，大盤 +405.42%。短期採 2023/05 至 2026/12 分 K。交易勝率只計已結清的持倉。</p></details><p>歷史試算不會改動雲端帳戶，也不保證未來獲利。</p></div>'
 return out
}

function compare56(data,s){
 const names=['原本三組','近週沒漲就換下一組','半年線沒升就換前一組','看近月與近週切換','三組輪流挑一檔','輪流挑，避開共同前兩名']
 const rule=i=>names[i?(i-1)%5+1:0]+(i>10?'，排除常同跌股':i>5?'，週弱每天只新買一檔':'')
 const explain=['DE 近月沒漲就改看溫和量增。DF 和 DG 都先留成交活絡的第一名，接著分別看抗跌和溫和量增。','例如大盤近 5 天沒漲，DE 就改用 DF 的排序。順序為 DE → DF → DG → DE。','若半年均線沒比 20 天前高，DE 改用 DG 排序，DF 改用 DE，DG 改用 DF。','近 20 天沒漲換下一組，近月有漲但最近 5 天沒漲換前一組，兩段都漲才維持原排序。','從自己開始，再換下一組，各取一檔，重複就略過。三組可能因為輪流挑而買得更像。','先拿掉自己前兩名裡也出現在其他組前兩名的股票，再依序輪流挑。']
 
 const sample=data.modes56,pct=x=>x.toFixed(2)+'%',ret=x=>(x>0?'+':'')+pct(x),date=d=>String(d).slice(0,4)+'/'+String(d).slice(4,6)
 const btn=(k,x,t)=>'<button type="button" data-opt56="'+k+'" data-v56="'+x+'" aria-pressed="'+(s[k]===x)+'">'+t+'</button>'
 const select=(k,arr,caption)=>'<label>'+caption+'<select data-select56="'+k+'">'+arr.map(([v,label])=>'<option value="'+v+'" '+(s[k]===v?'selected':'')+'>'+label+'</option>').join('')+'</select></label>'
 const duo=(a,b)=>'<div class="twin56">'+a+b+'</div>',metric=(a,b)=>'<div><span>'+a+'</span><strong>'+b+'</strong></div>'
 const row=(a,b,c)=>'<div class="line56"><span>'+a+'</span><b>'+b+'</b><b>'+c+'</b></div>'
 const trio=data.tri56
 let out='<div id="lab56"><h3>一起買，風險會變小嗎？</h3><div class="choice56">'+['三組合計','避開重複','兩組比較'].map((v,i)=>btn('mode',i,v)).join('')+'</div>'
 if(s.mode===2){
 const opts=id=>sample.filter(x=>x.id!==id).map(x=>[x.id,x.id+' · '+x.label])
 const a=sample.find(x=>x.id===s.a),b=sample.find(x=>x.id===s.b),q=data.pair56.find(x=>x.slice(0,2).includes(s.a)&&x.slice(0,2).includes(s.b))
 out+=select('a',opts(s.b),'第一組')+select('b',opts(s.a),'第二組')
 out+=duo(metric('持股重疊',pct(q[2])),metric('一起跌至少 1%',q[3]+' 天'))
 out+='<p>同跌的 '+q[3]+' 天中，有 '+q[9]+' 天收盤沒持有同一檔。兩組各 100 萬，合計 '+ret(q[4])+'，最多跌 '+pct(q[5])+'。</p>'
 out+=row('分 K 全期',s.a,s.b)+row('累積收益',ret(a.periods[0]),ret(b.periods[0]))+row('交易勝率',pct(a.win),pct(b.win))+row('最大跌幅',pct(a.dd),pct(b.dd))+row('去前三股',ret(a.periods[1]),ret(b.periods[1]))+row('去 2025',ret(a.periods[3]),ret(b.periods[3]))+row('一年勝出',a.beat+'/154',b.beat+'/154')+row('長期收益',ret(a.periods[5]),ret(b.periods[5]))+row('長期最多跌',pct(a.worst),pct(b.worst))+row('五年勝出',a.five+'/39',b.five+'/39')
 return out+'<p>持股重疊只看雙方都有股票的日子，同一檔取兩邊較小的持股比重再加總。長期用日線近似。勝出代表贏過同期大盤。</p></div>'
 }
 const alt=s.mode===1,cap=alt?0:s.cap,index=alt?s.order:s.plan+cap*16,t=trio[index],base=trio[cap*16],plan=t.plan,block=t.block
 const text=['各自操作','避開前組昨晚持股','連前組當時已買的也避開','只避開前兩組都買的']
 if(alt){
 out+=select('order',trio.slice(32).map((x,i)=>[i+32,x.ids.join(' → ')+' · '+text[x.block]]),'誰先挑？每組各有 100 萬')
 out+='<p>'+t.ids.join(' → ')+'。'+['','後面兩組略過前面任一組昨晚持有的股票。','除了昨晚的持股，也略過前面任一組在同一分鐘或更早已買的股票。','最後一組只在前兩組都有這檔時才略過，含昨晚持股與當天已買。'][block]+'第一組不受限制。</p>'
 }else{
 out+='<div class="choice56 two56">'+btn('cap',0,'每組 100 萬')+btn('cap',1,'100 萬分三份')+'</div>'
 out+=select('plan',trio.slice(0,16).map(x=>[x.plan,String(x.plan).padStart(2,'0')+' · '+rule(x.plan)]),'換一種挑法')
 out+='<p>'+explain[plan?(plan-1)%5+1:0]+(plan>10?'過去 40 天和持股至少 3 天各跌 2% 以上就跳過。':plan>5?'近 5 天沒漲，每天只新買一檔。':'')+'</p>'
 }
 const path=t.months,p=s.point<0?path.length-1:s.point,now=path[p],top=Math.max(...path.flatMap(x=>x.slice(1,3))),bottom=Math.min(...path.flatMap(x=>x.slice(1,3))),X=i=>9+i*286/(path.length-1),Y=x=>106-(x-bottom)*95/(top-bottom)
 const line=(col,color)=>'<polyline fill="none" stroke="'+color+'" stroke-width="2.7" stroke-linejoin="round" points="'+path.map((r,i)=>X(i)+','+Y(r[col])).join(' ')+'"/><circle r="4" fill="'+color+'" cx="'+X(p)+'" cy="'+Y(now[col])+'"/>'
 const money=x=>(x*t.total/1e6).toFixed(1)+' 萬'
 out+='<section class="plot56"><small>'+date(now[0])+' 月底或期末 · 點線圖可換月份</small><div><b>合計 '+money(now[1])+'</b><b>大盤 '+money(now[2])+'</b></div><svg data-chart56="1" role="img" aria-label="三組合計和大盤的資產曲線" viewBox="0 0 304 120"><path stroke="#ffffff55" d="M9 57H295 M'+X(p)+' 5V114"/>'+line(2,'#ffd187')+line(1,'#78f4db')+'</svg><div><small>2023/05</small><small>距高點跌 '+pct(now[3])+'</small><small>2026/12</small></div></section>'
 out+='<div class="choice56">'+btn('point',Math.max(0,p-1),'上個月')+btn('point',Math.min(path.length-1,p+1),'下個月')+btn('point',-1,'回期末')+'</div>'
 out+=duo(metric('全期累積報酬',ret(t.ret)),metric('最多跌幅',pct(t.dd)))
 out+='<p>大盤同期 '+ret(137.44)+'。下表固定看整段期間，換月份只影響曲線。'+(cap?'100 萬平均拆成三份，各自買整張，能買到的股票也會改變。':'本金共 300 萬，各自操作，不互借資金。')+'</p>'
 out+=row('同額本金','原本三組','這次選擇')
 for(const [key,name,unit] of [['ret','累積報酬'],['win','交易勝率'],['dd','最多跌幅'],['over','兩兩重疊'],['all','三組都持有'],['down','三組同跌',' 天'],['worst','最差一天'],['expo','平均投入'],['rm','拿掉前三股'],['rm5','拿掉前五股'],['skip','去 2025'],['joint','再去前三股'],['beat','一年贏大盤','/154'],['long','長期報酬'],['longDD','長期最多跌'],['five','五年贏大盤','/39']]){
 const f=x=>unit?x+unit:pct(x)
 out+=row(name,f(base[key]),f(t[key]))
 }
 const m=t.start[s.start]
 out+='<h3>換個月開始，持有一年</h3>'+select('start',t.start.map((u,i)=>[i,date(u[0])+' 開始 · '+(u[2]>u[3]?'贏過大盤':'落後或打平')]),'選擇起點')
 out+=duo(metric('三組合計',ret(m[2])),metric('同期大盤',ret(m[3])))
 out+='<p>相差 '+(m[2]-m[3]).toFixed(2)+' 個百分點。31 個月初再平移日期，合計 154 段，有些日子重複計入。</p>'
 out+='<details><summary>怎麼解讀重疊、同跌和去前三股？</summary><p>三組都有持股時，兩兩重疊取三對的平均。若同一檔在三組各占 20%、15%、5%，三組都持有的部分算 5%。同跌指三組在同一天各跌至少 1%。</p><p>拿掉前三股會先算三組合計最賺的三檔，再全部排除重跑。去 2025 分兩段從現金起跑，大盤同期 +88.84%。「再去前三股」同時排除兩者。</p><p>長期採 2012/04 至 2026/12 日線隔日開盤近似，大盤 +405.42%。短期採 2023/05 至 2026/12 分 K。交易勝率只計已結清的持倉。</p></details><p>歷史試算不會改動雲端帳戶，也不保證未來獲利。</p></div>'
 return out
}

function route55(data,s){
 const all=data.modes55,refs=['CY','CZ','DA','DB','DC','DD'],get=k=>all.find(x=>x.id===k)
 const A=get(s.a),B=get(s.b),v=B.b[refs.indexOf(A.id)],pct=x=>x.toFixed(2)+'%',cash=x=>(x+100).toFixed(1)+' 萬'
 const desc=['突破後回踩、放量起漲、跌回再上，優先看成交金額大的。','七種走勢一起選，先挑成交量最接近平常 1.5 倍的股票。','七種走勢一起選，大盤下跌時跌得少或還在漲的先買。','大盤近 20 天沒漲，換成溫和量增。','大盤近 20 天沒漲，換成抗跌股。','半年均線沒比 20 天前高，換成溫和量增。','半年均線沒比 20 天前高，換成抗跌股。','大盤近 5 天沒漲，換成溫和量增。','大盤近 5 天沒漲，換成抗跌股。','近 20 天沒漲先看抗跌股，近月漲但近 5 天沒漲看溫和量增。','保留原排序第一名，後面先看溫和量增。','保留原排序第一名，後面先看抗跌股。','保留原排序前兩名，後面先看溫和量增。','保留原排序前兩名，後面先看抗跌股。','溫和量增第一名排最前，後面沿用原排序。','抗跌股第一名排最前，後面沿用原排序。','沿用原排序，避開和持股經常同漲同跌的股票。','先看溫和量增，避開和持股經常同漲同跌的股票。','先看抗跌股，避開和持股經常同漲同跌的股票。']
 const opt=z=>'<option value="'+z.id+'" '+(s.b===z.id?'selected':'')+'>'+z.id+' · '+z.label+'</option>'
 const btn=(k,x,t)=>'<button data-act55="'+k+'" data-val55="'+x+'" aria-pressed="'+(s[k]===x)+'">'+t+'</button>'
 const row=(name,l,r,f=pct)=>'<div class="num52"><span>'+name+'</span><b>'+f(l)+'</b><b>'+f(r)+'</b></div>'
 const names=['分 K 全期','去前三股','去前五股','去 2025','去 2025 和前三股','近 15 年']
 const t=s.test,market=[137.44,137.44,137.44,88.84,88.84,405.42][t],bars=[[s.a,A.periods[t]],[s.b,B.periods[t]],['大盤',market]],cap=Math.max(...bars.map(x=>100+x[1]))
 const graph=bars.map(([k,x])=>'<div class="track53"><span>'+k+'</span><div><i style="width:'+100*(100+x)/cap+'%"></i></div><strong>'+cash(x)+'</strong></div>').join('')
 const d=B.months[s.at],e=A.months[s.at],date=x=>String(x).slice(0,4)+'/'+String(x).slice(4,6)+'/'+String(x).slice(-2)
 return '<section id="route55"><h3>換個選股方法，能多賺嗎？</h3><div class="row54">'+refs.map(x=>btn('a',x,x)).join('')+'</div><p>'+A.id+'　'+desc[A.plan]+'</p>'+
 '<label>和哪個方法比？<select id="which55">'+all.filter(x=>x.id!==A.id).map(opt).join('')+'</select></label><div class="row54">'+['合選23','合選30','合選32','合選38'].map(x=>btn('b',x,x)).join('')+'</div><p>'+B.id+'　'+desc[B.plan]+'</p>'+
 '<div class="hero53"><b>各從 100 萬開始 · '+names[t]+'</b>'+graph+'<small>'+(t===5?'2012 至 2026，隔日開盤近似':'2023/05 至 2026/12，分批買進')+'</small></div><div class="modes55">'+names.map((x,i)=>btn('test',i,x)).join('')+'</div>'+
 '<p>去前三股會拿掉各自最賺的三檔再跑。上方只改金額圖，下面保留全期比較。</p>'+
 '<div class="risk55"><div>持股重疊<b>'+pct(v[0])+'</b></div><div>同跌至少 1%<b>'+v[1]+' 天</b></div></div>'+
 '<p>這 '+v[1]+' 天裡，'+v[2]+' 天收盤沒有同一檔。兩組各投 100 萬，合計報酬 '+pct(v[3])+'，最多跌 '+pct(v[4])+'。</p>'+
 row('各自操作',A.id,B.id,x=>x)+row('累積報酬',A.periods[0],B.periods[0])+row('交易勝率',A.win,B.win)+row('最多跌幅',A.dd,B.dd)+row('一年贏大盤',A.beat,B.beat,x=>x+'/154')+row('長期報酬',A.periods[5],B.periods[5])+row('長期最多跌',A.worst,B.worst)+row('五年贏大盤',A.five,B.five,x=>x+'/39')+
 '<h3>點一個月份，從那時開始</h3><p>每格看 '+B.id+' 投入一年。綠色贏大盤，灰色落後或打平。</p>'+
 [2023,2024,2025].map(y=>'<div class="yr55"><strong>'+y+'</strong><div>'+B.months.map((x,i)=>Math.floor(x[0]/10000)===y?'<button data-hit="'+x[5]+'" data-act55="at" data-val55="'+i+'" aria-pressed="'+(i===s.at)+'">'+Math.floor(x[0]/100)%100+'月</button>':'').join('')+'</div></div>').join('')+
 '<p>'+date(d[0])+' 至 '+date(d[1])+'<br>這一年大盤 '+pct(d[3])+'</p>'+row('這一年',A.id,B.id,x=>x)+row('報酬',e[2],d[2])+row('最多跌幅',e[4],d[4])+
 '<details><summary>數字怎麼看？</summary><p>31 個月初加上平移日期共 154 個重疊期間。持股重疊看兩邊都有股票的日子，同一檔取較小的比重再相加。兩組都可能受大盤影響。抗跌看近 40 天大盤下跌日的平均表現。排序只決定先看哪檔，能否買進還要看預算和剩餘名額。</p></details><p>歷史研究不會改動雲端模擬帳戶，不保證未來表現。</p></section>'
}

function duo54(data,s){
 const get=id=>data.logic.find(t=>t.id===id),A=get(s.a),B=get(s.b)
 const q=data.duos.find(z=>[z.a,z.b].includes(s.a)&&[z.a,z.b].includes(s.b))
 const pct=x=>x.toFixed(2)+'%',plain=x=>x,fmt=(t,a,b,f=pct)=>'<div class="num52"><span>'+t+'</span><b>'+f(a)+'</b><b>'+f(b)+'</b></div>'
 const button=(k,v,label)=>'<button data-pick54="'+k+'" data-v54="'+v+'" aria-pressed="'+(s[k]===v)+'">'+label+'</button>'
 const base=['CY','CZ','DA'],quick=base.filter(z=>z!==s.a).concat(['選研13','選研43','選研42'])
 const selected=[...data.logic].filter(x=>x.id!==A.id).sort((a,b)=>Number(!base.includes(a.id))-Number(!base.includes(b.id)))
 const select='<select id="right54" aria-label="選擇另一組">'+selected.map(z=>'<option value="'+z.id+'" '+(s.b===z.id?'selected':'')+'>'+z.id+' · '+(base.includes(z.id)?z.rule+' '+({CY:'六檔',CZ:'六檔選強',DA:'七檔選強'}[z.id]):z.rule+' / '+z.base)+'</option>').join('')+'</select>'
 const chart=x=>{let high=100;return x.months.map(([m,y])=>{high=Math.max(high,y);return s.mode==='跌幅'?100*(y/high-1):y})}
 const L=chart(A),R=chart(B),min=Math.min(...L,...R),max=Math.max(...L,...R)
 const path=l=>l.map((v,i)=>(i?'L':'M')+(6+288*i/(l.length-1)).toFixed(1)+','+(95-86*(v-min)/(max-min||1)).toFixed(1)).join(' ')
 const svg='<svg viewBox="0 0 300 105" role="img" aria-label="兩組月末走勢"><path stroke="#ffffff31" d="M5 10H295M5 52H295M5 95H295"/>'+[L,R].map((l,i)=>'<path d="'+path(l)+'" stroke="'+(i?'#ffd288':'#66ebc7')+'" fill="none" stroke-width="2.5" stroke-linejoin="round"/>').join('')+'</svg>'
 const label=x=>x.id+'　'+(s.mode==='跌幅'?pct(Math.min(...chart(x))):(100+x.ret).toFixed(1)+' 萬')
 const detail=x=>base.includes(x.id)?({CY:'大盤弱時少買兩檔，弱股預算打七折。',CZ:'沿用 CY，最後兩檔只買強股。',DA:'沿用 CZ，最多七檔。'})[x.id]:x.base+' 的資金規則，改成「'+x.rule+'」。'+(x.rule.includes('溫和')?'優先挑成交量接近前 19 天平均 1.5 倍的股票。':x.rule.includes('抗跌')?'找近 40 天大盤下跌時，平均表現較好的股票。':'')
 const t=q.tests
 return '<section id="duo54"><h3>兩組會一起跌嗎？</h3><div class="row54">'+base.map(z=>button('a',z,z)).join('')+'</div><label>另一組'+select+'</label><div class="row54 sm54">'+quick.map(z=>button('b',z,z.replace('選研','選'))).join('')+'</div><p>'+detail(B)+'</p>'+
 '<div class="pair54"><div class="metrics54"><div>持股重疊<b>'+pct(q.over)+'</b></div><div>同跌至少 1%<b>'+q.down+' 天</b></div></div><div class="strip54"><i style="width:'+q.over+'%"></i></div><small>兩組都有股票的 '+q.active+' 天，平均每 100 元股票部位約 '+q.over.toFixed(1)+' 元相同。'+q.down+' 天同跌中，有 '+q.hard+' 天收盤時沒持有同一檔。</small></div>'+
 '<div class="row54">'+['資產','跌幅'].map(z=>button('mode',z,z)).join('')+'</div><div class="line54"><div><span>'+label(A)+'</span><span>'+label(B)+'</span></div>'+svg+'<div><small>2023/05</small><small>2026/12</small></div></div><p>'+(s.mode==='跌幅'?'圖上數字為月末最深跌幅。下表按日計算，可能跌得更多。':'各從 100 萬開始，線條連接每月底和最後一天的資產。')+'</p>'+
 fmt('各自操作',A.id,B.id,plain)+fmt('累積報酬',A.ret,B.ret)+fmt('交易勝率',A.win,B.win)+fmt('最多跌幅',A.dd,B.dd)+fmt('拿掉前三股',A.rm,B.rm)+fmt('跳過 2025',A.no25,B.no25)+fmt('長期報酬',A.long,B.long)+fmt('長期最多跌',A.longDD,B.longDD)+
 '<h3>兩組各放 100 萬</h3><p>合計 200 萬變成 <b>'+((1+q.ret/100)*200).toFixed(1)+' 萬</b>，累積 '+pct(q.ret)+'，最多跌 '+pct(q.dd)+'。同期間大盤 +137.44%。換一年期贏 '+q.beat+'／154 次，五年期贏 '+q.five+'／39 次。</p>'+
 (t.length?'<h3>本金減半，還有用嗎？</h3>'+fmt('每組本金','100 萬','50 萬',plain)+['報酬','最多跌幅','去 2025','再去前三股','一年贏大盤','五年贏大盤'].map((n,i)=>fmt(n,t[0][i],t[1][i],i<4?pct:x=>x+'/'+(i===4?154:39))).join('')+'<p>每組預算和能買的整張數都重算。去掉 2025 年後大盤 +88.84%。</p>':'')+
 '<details><summary>怎麼算？</summary><p>每檔用占各自股票市值的比例，取兩組較小值再加總。例如同一檔占甲 20%、乙 10%，重疊算 10%。現金不算。一起跌用兩個帳戶當天相對前一天的跌幅。共 '+q.n+' 天，空手日也保留。當日賣掉的股票仍可能影響當天損益。</p></details><p>長期用 2012 至 2026 年日線近似，大盤 +405.42%。歷史區間重疊，試算不變更雲端帳戶。</p></section>'
}

function mix53(data,s){
 const all=data.mix.concat(data.parts),pick=all.find(z=>z.key===s.key),ref=all.find(z=>z.id===s.base),split=!!pick.weights
 const pct=n=>n.toFixed(2)+'%',money=n=>(100+n).toFixed(1)+' 萬'
 const btn=(kind,val,t,on)=>'<button type="button" data-mix53="'+kind+'" data-v53="'+val+'" aria-pressed="'+on+'">'+t+'</button>'
 const vals=s.key.split('').map(Number)
 const alt=(k,v)=>vals.map((x,i)=>i===k?v:x).join('')
 const line=(k,t,names,values=[0,1])=>'<div class="tog52"><span>'+t+'</span><div>'+names.map((n,i)=>btn('key',alt(k,values[i]),n,vals[k]===values[i])).join('')+'</div></div>'
 const tab=['CV','CW','CX','融配06','分帳01'].map((id,i)=>{const z=all.find(x=>x.id===id);return btn('key',z.key,['CV','CW','CX','合起來','分帳'][i],i===4?split:pick.id===id)}).join('')
 const row=(t,v,w,sm=false,f=pct)=>'<div class="num52"><span>'+t+'</span><b>'+f(v)+'</b><b class="'+(v===w?'':(sm?w<v:w>v)?'good53':'bad53')+'">'+f(w)+'</b></div>'
 const R=(title,k,lower=false,suffix='')=>row(title,ref[k],pick[k],lower,suffix?x=>x+suffix:pct)
 const date=x=>String(x).slice(0,4)+'/'+String(x).slice(4,6)+'/'+String(x).slice(6)
 const opt=(z,j)=>'<option value="'+z.key+'" '+(z.key===s.key?'selected':'')+'>'+z.id+'　'+z.weights.map(x=>x+' 萬').join(' / ')+'</option>'
 const draw=[pick.ret,pick.rm,pick.rm5,pick.cut[2][0],pick.long],index=[137.44,137.44,137.44,88.84,405.42]
 const t=s.test,scale=Math.max(draw[t]+100,index[t]+100)
 const graph=[['大盤',index[t]], [pick.id,draw[t]]].map(([key,y])=>'<div class="track53"><span>'+key+'</span><div><i style="width:'+100*(100+y)/scale+'%"></i></div><strong>'+money(y)+'</strong></div>').join('')
 const sample=pick.year[s.when],base=ref.year[s.when]
 const no=vals[2]?vals[1]-2:vals[1],rough=vals[4]?7:10
 const demo=split?'<label>分給 CV、CW、CX 的本金<select id="cash53">'+data.parts.map(opt).join('')+'</select></label><p>三份本金總共 100 萬，現金分開用。每檔上限按分到的比例縮小，買不起一張就跳過。不同組可能買到同一檔。</p>':
 line(1,'最多持有',['6 檔','7 檔'],[6,7])+line(2,'半年均線沒升',['照原上限','少兩檔'])+line(3,'最後兩個位置',['照原排序','只買強股'])+line(4,'個股沒贏大盤',['照原預算','打七折'])+
 '<label>再加一條限制<select id="limit53">'+['不加限制','大盤近月沒漲，每天只買一檔','個股波動超過 3%，預算減半'].map((x,i)=>'<option value="'+alt(0,i)+'" '+(vals[0]===i?'selected':'')+'>'+x+'</option>').join('')+'</select></label>'+
 '<div class="demo53">例子　半年均線沒升，最多 <b>'+no+' 檔</b>。跑輸大盤的股票最多配 <b>'+rough+' 萬</b>。'+(vals[3]?'第 '+(vals[1]-1)+'、'+vals[1]+' 檔只買近 20 天贏大盤的股票。':'')+(vals[0]===2?'若波動超過 3%，再減半。':'')+'</div>'
 return '<section id="mix53"><h3>把三組做法合起來</h3><div class="quick53">'+tab+'</div><div class="hero53"><div><strong>'+pick.id+'</strong>　100 萬最後剩多少？</div>'+graph+'<small>'+['2023/05 至 2026/12','不買最賺的三檔，重新選股','不買最賺的五檔，重新選股','去前三檔，再略過 2025 年','2012 至 2026，改用隔日開盤'][t]+'　'+(draw[t]>=index[t]?'多':'少')+Math.abs(draw[t]-index[t]).toFixed(1)+' 萬</small></div>'+
 '<div class="quick53 tests53">'+['全期','去三檔','去五檔','再去一年','長期'].map((n,i)=>btn('test',i,n,t===i)).join('')+'</div>'+
 demo+'<h3>和哪一組比？</h3><div class="quick53">'+['CV','CW','CX'].map(k=>btn('base',k,k,s.base===k)).join('')+'</div>'+
 '<p>下表用完整期間。上方壓力測試只切換金額圖。</p>'+row('分 K 全期',ref.id,pick.id,false,x=>x)+R('累積報酬','ret')+R('交易勝率','win')+R('最多跌幅','dd',true)+R('一年贏大盤','shift',false,'/154')+R('長期報酬','long')+R('長期最多跌','longDD',true)+R('五年贏大盤','five',false,'/39')+
 '<h3>換個月開始，做一年</h3><select id="month53" aria-label="換起點">'+pick.year.map((r,i)=>'<option value="'+i+'" '+(i===s.when?'selected':'')+'>'+date(r[0])+' 到 '+date(r[1])+'</option>').join('')+'</select><p>這一年大盤 '+pct(sample[2])+'</p>'+row('一年試算',ref.id,pick.id,false,x=>x)+['報酬','勝率','最多跌幅'].map((n,j)=>row(n,base[j+3],sample[j+3],j===2)).join('')+
 '<p>切換按鈕只改歷史試算，雲端帳戶照原規則運作。154 次起點有重疊。分帳依各組分別計算交易勝率。過去結果不保證未來。</p></section>'
}

function dynamic52(data,s){
 const [g,p,m,h,l,v,r,j]=s,z=data.dynamic.filter(x=>x.base===g),a=z[0],b=z[p],cap=g==='CU'?7:6,score=m+h
 let n=cap,u=g!=='CS'&&!h?10:20,t=u
 if(p===1&&!h||p===2&&!m||p===12&&r||p===14&&!h||p===15&&score<2)n-=2
 if([3,9,10,11].includes(p))n-=2-score
 if(p===4&&!m||p===12&&r)t*=.7
 if((p===5||p===9)&&!l)t*=.7
 if(p===6&&!l)t*=.5
 if(p===7||p===10)t*=Math.min(1,2.5/v)
 if(p===13)t=Math.min(t,100/cap)
 if(p===14)t*=l&&h?1.1:l?1:.7
 const toggle=(k,title,opts)=>'<div class="tog52"><span>'+title+'</span><div>'+opts.map(([id,name])=>'<button data-set52="'+k+'" data-val52="'+id+'" aria-pressed="'+(s[k]===id)+'">'+name+'</button>').join('')+'</div></div>'
 const fmt=x=>Number(x.toFixed(2)),pct=x=>x.toFixed(2)+'%',row=(title,x,y,small=false,f=pct)=>'<div class="num52"><span>'+title+'</span><b>'+f(x)+'</b><b class="'+(x===y?'':(small?y<x:y>x)?'good52':'bad52')+'">'+f(y)+'</b></div>'
 const opt=(x,i)=>'<option value="'+i+'" '+(i===p?'selected':'')+'>'+x.id+' · '+x.rule+'</option>'
 const d=a.year[j],e=b.year[j],day=x=>String(x).replace(/(....)(..)(..)/,'$1/$2/$3')
 const titles=['原規則','半年均線沒上升，少買兩檔','近月沒漲，少買兩檔','兩個大盤信號各加一檔','近月沒漲，每檔少三成','跑輸大盤少買三成','跑輸大盤只買一半','波動大就少買','最後兩檔只買強股','看大盤加檔，弱股少三成','看大盤加檔，波動大少買','看大盤加減，超額就賣弱股','資產跌八趴就縮手','總資產按檔數平分','弱市少兩檔，強市強股加額','兩個信號都好才加兩檔']
 const intro=['','半年均線沒升，先空兩個位置。','大盤近 20 天沒漲，先空兩個位置。','從少兩檔開始，每出現一個好信號就多開一格。','大盤近 20 天沒漲，單檔預算打七折。','個股近 20 天沒贏大盤，預算打七折。','個股近 20 天沒贏大盤，預算減半。','波動超過 2.5% 才縮小預算。例如 5% 就只買一半。','最後兩格只給近 20 天贏大盤的股票。','每個好信號加一格，個股沒贏大盤再打七折。','每個好信號加一格，波動超過 2.5% 再按比例縮小。','每個好信號加一格。超額就從帳面表現最差的開始，隔天嘗試賣出。','從資產高點跌至少 8%，少開兩格，每檔打七折。','資產除以原本檔數，與原預算取小。','半年線沒升就少兩格。個股沒贏大盤打七折，兩者都強時多一成。','兩個信號都好才用滿，否則保留兩格。']
 return '<section id="dyn52"><h3>行情變了，買多少？</h3>'+toggle(0,'模擬組別',[['CS','CS'],['CT','CT'],['CU','CU']])+
 '<label class="pick50">試算方式<select id="rule52">'+z.map((x,i)=>opt({...x,rule:titles[i]},i)).join('')+'</select></label>'+
 '<div class="box52"><small>假設資產 100 萬 · '+g+' '+a.code+' → '+b.id+'</small><div class="cells52">'+Array.from({length:cap},(_,i)=>'<i class="'+(i>=n?'off52':!l&&(g==='CU'&&i>=5||p===8&&i>=cap-2)?'only52':'')+'"></i>').join('')+'</div><div class="big52"><span>最多 <b>'+n+'</b> 檔</span><span>每檔上限 <b>'+fmt(t)+'</b> 萬</span></div><small>原本 '+cap+' 檔，每檔最多 '+u+' 萬。'+(!l&&(g==='CU'&&n>5||p===8&&n>cap-2)?'斜線格只收強股。':'')+'</small></div>'+
 toggle(2,'大盤近 20 天',[[1,'上漲'],[0,'沒漲']])+toggle(3,'半年均線',[[1,'上升'],[0,'沒升']])+
 ([5,6,8,9,14].includes(p)||g==='CU'?toggle(4,'個股近 20 天',[[1,'贏大盤'],[0,'沒贏']]):'')+
 ([7,10].includes(p)?toggle(5,'個股波動',[[2,'2%'],[5,'5%']]):'')+(p===12?toggle(6,'資產從高點跌',[[0,'3%'],[1,'9%']]):'')+
 '<p>'+(g==='CS'?'CS 每檔最多 20 萬。':g+' 的半年均線沒比 20 天前高時，每檔先降至 10 萬。')+intro[p]+' 仍受現金、整張及每天最多新買 3 檔限制。</p>'+
 '<h3>如果當時開始，做一年</h3><select aria-label="開始日期" id="when52">'+a.year.map((y,i)=>'<option value="'+i+'" '+(j===i?'selected':'')+'>'+day(y[0])+' 到 '+day(y[1])+'</option>').join('')+'</select><p>這一年大盤 '+pct(d[2])+'。上方行情是例子，下方用當時每天的真實信號回測。</p>'+
 row('歷史試算',g,b.id,false,x=>x)+row('一年報酬',d[3],e[3])+row('交易勝率',d[4],e[4])+row('最多跌幅',d[5],e[5],true)+
 '<h3>換日子還贏嗎？</h3><p>2023/05 到 2026/12，大盤漲 137.44%。綠色代表比原組好，棕色代表較差。</p>'+row('整段報酬',a.ret,b.ret)+row('交易勝率',a.win,b.win)+row('最多跌幅',a.dd,b.dd,true)+row('一年贏大盤',a.shift,b.shift,false,x=>x+'/154')+row('拿掉前三股',a.rm,b.rm)+row('再跳過 2025',a.dual,b.dual)+
 '<p>拿掉最賺的三檔重跑，再跳過 2025 年時，大盤漲 88.84%。一年試算的日期有重疊。</p>'+row('長期報酬',a.long,b.long)+row('長期最多跌',a.longDD,b.longDD,true)+row('五年贏大盤',a.five,b.five,false,x=>x+'/39')+'<p>2012 到 2026 用隔日開盤近似，大盤漲 405.42%。流字方案只做研究，點選不會修改雲端。</p></section>'
}

function room51(data,group,mode,extra){
 const seats=data.extra51.filter(r=>r.id===group),options=data.room[group],base=options[0],alt=options[mode]
 const b=seats[extra||1]
 const add=(label,fn)=>'<div class="row46"><span>'+label+'</span><b>'+fn(seats[0])+'</b><b>'+fn(b)+'</b></div>'
 const pct=v=>(v>0?'+':'')+v.toFixed(2)+'%',money=v=>(v>0?'+':'')+Math.round(v).toLocaleString('zh-TW')+' 元'
 const row=(title,fn)=>'<div class="row46"><span>'+title+'</span><b>'+fn(base)+'</b><b>'+fn(alt)+'</b></div>'
 const table=(k,label)=>row(label,z=>z[k].toFixed(2)+'%')
 const bar=(name,count,total,color)=>'<div class="score50"><b>'+name+'</b><div><i style="background:'+color+';width:'+100*count/total+'%"></i></div><b>'+count.toLocaleString('zh-TW')+' 次</b></div>'
 const total=base.seat+base.cash+base.cap
 const note=['','第 10 天收盤後安排賣出，原本的提早賣規則保留。','第 15 天收盤後安排賣出，原本的提早賣規則保留。','第 7 天收盤仍低於含費買價才提前賣。','第 10 天漲幅輸給同期大盤就提前賣。','第 10 天同時虧損又輸給大盤才提前賣。','已滿倉、沒有整筆待賣單時，挑持有至少 7 天、虧損又輸給大盤的最弱一檔安排賣出。','如同換弱股，但只先賣半數整張，只有一張不拆賣。','開盤確實全賣掉後，空出的位置可以當天用。賣出的錢仍要等隔天。','最後一個位置，只買近 20 天漲幅超過大盤的股票。','不論大盤強弱，每天最多新增一檔。','滿倉時換掉弱股，隔天一開盤賣完就能用空位。賣出的錢仍等隔天。']
 return '<article class="m46card" id="room51"><h2>想買，為什麼買不到？</h2><div class="bar46">'+Object.keys(data.room).map(id=>'<button data-book51="'+id+'" aria-pressed="'+(id===group)+'">'+id+'</button>').join('')+'</div><p>'+data.rows[group].note+'</p>'+
 '<div class="ink46"><strong>'+group+' · 沒買到的原因</strong>'+bar('沒空位',base.seat,total,'#65e2c8')+bar('錢不夠',base.cash,total,'#ffcc8d')+bar('當天買滿',base.cap,total,'#abbfff')+'<small>同一天可能有多檔。先檢查每日上限，再看名額，最後看可用現金。</small></div>'+
 '<p>因空位或現金不足而錯過買點的日子有 <b>'+base.lost+' 天</b>。每天只看第一檔，假設等滿 20 天再賣，能結算的 '+base.closed+' 筆中有 '+base.positive+' 筆賺錢。</p>'+
 '<details id="seat51" '+(extra?'open':'')+'><summary>多開一、兩個位置，會更好嗎？</summary><label class="pick50">試算<select id="slots51">'+seats.slice(1).map((r,i)=>'<option value="'+(i+1)+'" '+(i+1===extra?'selected':'')+'>'+r.code+' · '+r.open+' 檔／'+r.kind+'</option>').join('')+'</select></label>'+
 '<p>本金仍是 100 萬。每檔最多 '+b.budget.toLocaleString('zh-TW')+' 元，錢不夠就不買。'+(group==='CQ'?'半年均線沒升時每檔再減半。':'')+(b.kind==='只留強股'?'多開的位置只買近 20 天漲幅贏大盤的股票。':b.kind==='均分'?'把原本的總額度分給更多檔。':'每檔金額上限不變。')+'</p>'+
 '<div id="cap51" class="info46">'+add('組別',v=>v.code)+add('報酬',v=>pct(v.ret))+add('交易勝率',v=>v.win.toFixed(2)+'%')+add('最大跌幅',v=>v.dd.toFixed(2)+'%')+add('去三股',v=>pct(v.rm))+add('贏大盤',v=>v.beat+' / 154')+add('長期日線',v=>pct(v.long))+'</div><p>去三股會拿掉全期最賺的三檔重跑。長期日線從 2012 年 4 月到 2026 年 12 月，改用次日開盤一次買，期間大盤 +405.42%。其他列用分K。</p></details>'+
 '<h3>試試換個做法</h3><label class="pick50">做法<select id="policy51">'+options.slice(1).map((r,i)=>'<option value="'+(i+1)+'" '+(i+1===mode?'selected':'')+'>'+r.id+' · '+r.exit+'</option>').join('')+'</select></label><p>'+note[mode]+'</p>'+
 '<div class="info46" id="impact51"><b>同樣 100 萬，最後相差</b><strong>'+money((alt.ret-base.ret)*10000)+'</strong>'+row('比較',r=>r.id)+row('平均持有',r=>r.age.toFixed(1)+' 天')+row('滿倉日',r=>r.full+' 天')+row('錯過日',r=>r.lost+' 天')+row('累積報酬',r=>pct(r.ret))+table('win','交易勝率')+table('dd','最大跌幅')+row('贏大盤',r=>r.shift+' / 154')+'</div>'+
 '<p>分K從 2023/05/23 到 2026/12/18。大盤 +137.44%。贏大盤次數來自 154 個不同日期開始的一年期測試，期間有重疊。</p><button class="deep51" data-deep51="'+alt.id+'">逐月比較 '+group+' 和 '+alt.id+' →</button>'+
 '<details><summary>錯過就代表少賺嗎？</summary><p>例如已持有四檔，第五檔可能上漲，也可能虧損。先看同一天有幾個買點卡住，再從頭重跑不同規則，才能知道整個帳戶差多少。</p><p>已持有、太快重買、每檔預算買不起或沒有有效第一批成交價的股票已排除。滿倉以收盤為準。假設交易各自獨立、含成本，不計入帳戶。這裡只比較歷史，不會變更雲端規則。</p></details></article>'
}

function start50(data,k,third,j,omit,pair51){
 const {dates,by}=data.periods[k],ids=[...([['CM','CN'],['CO','CP'],['CQ','CR']][pair51]),third],len=dates.length,pos=j==null?len-1:j
 const n=+omit,date=d=>String(d).replace(/(....)(..)(..)/,'$1/$2/$3'),pct=x=>(x>0?'+':'')+x.toFixed(2)+'%',money=x=>((100+x)).toFixed(2)+' 萬'
 const bar=(key,buttons,active)=>'<div class="bar46">'+buttons.map((v,h)=>'<button data-'+key+'50="'+h+'" aria-pressed="'+(active===h)+'">'+v+'</button>').join('')+'</div>'
 const [from,to,idx]=dates[pos],colors=['#56dfc5','#ffc17d','#a6bcff']
 const options=(x,v,label)=>'<option value="'+x+'" '+(v?'selected':'')+'>'+label+'</option>'
 const rank=ids.map((id,h)=>{
 const wins=by[id].reduce((s,r,i)=>s+Number(r[n]>dates[i][2]),0)
 return '<div class="score50"><b>'+id+'</b><div><i style="background:'+colors[h]+';width:'+wins*100/len+'%"></i></div><b>'+wins+' / '+len+'</b></div>'
 }).join('')
 const row=(title,get)=>'<div class="row50"><span>'+title+'</span>'+ids.map(id=>'<b>'+get(id,by[id][pos])+'</b>').join('')+'</div>'
 return '<article id="start50" class="m46card"><h2>換個日子，還能贏嗎？</h2><p>每次空手拿 100 萬元，和同期大盤比。先選持續操作多久，再挑第三組。</p>'+
 bar('term',['1 年','3 年','5 年'],k)+bar('pair',['CM／CN','CO／CP','CQ／CR'],pair51)+'<label class="pick50">對照組<select id="third50">'+Object.keys(by).filter(t=>!ids.slice(0,2).includes(t)).map(x=>options(x,x===third,x+' · '+(x==='續06'?'先賣一半':data.rows[x].name.split(' ').join('／')))).join('')+'</select></label>'+
 bar('omit',['原本買法','拿掉最賺三檔'],n)+
 '<div class="ink46"><strong>贏過大盤的起點數</strong>'+rank+'<small>'+(k===0?'分K分批買，每月換日子試。':'日線估算，隔天開盤一次買。')+'各段時間有重疊。</small></div>'+
 (omit?'<p>每段各自找出最賺的三檔，拿掉後重跑，其他股票可以補位。這是事後檢查。</p>':'')+
 '<h3>挑一段看結算</h3><div class="nav46"><button aria-label="上一段" data-step50="-1" '+(pos?'':'disabled')+'>‹</button><select aria-label="模擬基準日" id="date50">'+dates.map(([d],i)=>options(i,i===pos,date(d))).join('')+'</select><button aria-label="下一段" data-step50="1" '+(pos<len-1?'':'disabled')+'>›</button></div>'+
 '<div class="info46" id="out50"><div>至 '+date(to)+'　大盤 '+pct(idx)+'</div>'+row('組別',id=>id)+row('報酬',(_,r)=>pct(r[n]))+row('萬元',(_,r)=>(100+r[n]).toFixed(2))+(omit?'':row('跌幅',(_,r)=>r[2].toFixed(1)+'%')+row('勝率',(_,r)=>r[3].toFixed(1)+'%'))+'</div>'+
 '<p>大盤從 100 萬變 '+money(idx)+' 元。'+(omit?'拿掉三檔後只比較報酬。':'跌幅指這一段從帳戶高點跌下來最多的幅度。勝率只算已賣完的交易。')+'</p>'+
 '<details><summary>三組怎麼買賣？</summary>'+ids.map(id=>'<p><b>'+id+'</b>　'+data.rows[id].note+'</p>').join('')+'<p>CM 到 CR 有雲端帳戶，其他選項僅供研究。選定日期以當日收盤為起點，後續才會有交易。這裡預設滿 20 天安排賣出，提早賣及延長條件以各組規則為準。所有賣出都等下次可成交開盤。</p></details></article>'
}

function exit49(data,group,choice,at){
 const sample=data.cases[group][choice],book=data.books[group],{code,days,day,net,wait,half,line,lots}=sample
 const n=line.length-1,j=at==null?n:Math.min(n,at),fmt=x=>(x>0?'+':'')+Math.round(x).toLocaleString('zh-TW'),date=t=>String(t).replace(/(....)(..)(..)/,'$1/$2/$3')
 const max=Math.max(100,...line,net),min=Math.min(0,...line,net),X=i=>9+284*i/n,Y=v=>128-110*(v-min)/(max-min)
 const point=(x,y,c)=>'<circle cx="'+x+'" cy="'+y+'" r="4" stroke="white" fill="'+c+'"/>'
 const paths='<path d="M9 '+Y(0)+'H294" stroke="#bfcfd9" opacity=".5"/><path d="M'+X(day-1)+' 5V135 M'+X(j)+' 5V135" stroke="#bdcfda" opacity=".6" stroke-dasharray="3 3"/><path fill="none" d="'+line.map((v,i)=>(i?'L':'M')+X(i)+' '+Y(v)).join('')+'" stroke="#72e9d1" stroke-width="2.6"/><path d="M'+X(day-1)+' '+Y(net)+'H293" stroke="#ffbf78" stroke-width="2" stroke-dasharray="6 3"/>'+point(X(j),Y(line[j]),'#087768')+point(X(day-1),Y(net),'#c06520')
 const targets=line.map((v,i)=>'<rect data-point49="'+i+'" x="'+(X(i)-142/n)+'" y="1" width="'+284/n+'" height="151" fill="transparent"/>').join('')
 const btn=(v,k,t,on)=>'<button data-'+v+'49="'+k+'" aria-pressed="'+on+'">'+t+'</button>'
 return '<article id="exit49" class="m46card"><h2>這筆賣早了嗎？</h2><p>同樣的買進，比一比遇到回跌就賣，或等滿 20 天再賣。金額已扣掉費用。</p><div class="bar46">'+['CJ','CL'].map(k=>btn('group',k,k+' 組',group===k)).join('')+'</div><div class="bar46">'+['少賺最多','避跌最多','中間案例'].map((k,i)=>btn('example',i,k,choice===i)).join('')+'</div>'+
 '<div class="ink46"><small>'+code+'　'+date(days[0])+' 買進 '+lots+' 張</small><strong>'+date(days[j])+' · '+(j===n?'到期開盤':'第 '+(j+1)+' 天收盤')+'</strong>'+
 '<svg viewBox="0 0 302 156" class="line46" aria-label="這筆持股的損益變化，點線查看金額">'+paths+'<g fill="#cfecf5"><text x="8" y="150">買進</text><text x="'+X(day-1)+'" text-anchor="middle" y="150">早賣</text><text x="295" y="150" text-anchor="end">到期</text></g>'+targets+'</svg>'+
 '<div class="key46"><div style="color:#72e9d1">實線 · 若持有<b>'+fmt(line[j])+' 元</b></div><div style="color:#ffbf78">虛線 · 早賣後<b>'+(j<day-1?'還沒賣':fmt(net)+' 元')+'</b></div></div></div>'+
 '<p>點線看當天損益。實線按收盤估算，最後一點用到期開盤。虛線從提早賣出的開盤開始，不算再投資。</p><div class="info46"><b>'+date(days[day-1])+' 早賣，'+(wait>net?'少賺 ':wait<net?'多保住 ':'相差 ')+Math.abs(wait-net).toLocaleString('zh-TW')+' 元</b><div>如果到期賣，損益為 '+fmt(wait)+' 元。</div><div>'+(lots===1?'只有一張，不能拆成半張。':'若先賣 '+Math.floor(lots/2)+' 張，其餘到期賣，合計 '+fmt(half)+' 元。')+'</div></div>'+
 '<h3>看完 '+group+' 全部 '+book.n+' 筆提前賣出</h3><p>若等到期，'+book.more+' 筆多賺、'+book.less+' 筆少賺、'+(book.n-book.less-book.more)+' 筆持平。這些是事後挑出的例子。CK 原本就等到期才賣。</p></article>'
}

function year48(a,b,rows,dates,y,rm,col,pct){
 const years=[2023,2024,2025],ids=[a,b]
 const counts=(k,yr,cut)=>{
 const arr=[]
 dates.forEach((z,m)=>{if(Math.floor(z.from/10000)===yr)z.days.forEach((d,l)=>{
 const n=rows[k].list[m].shifts[l][+cut]
 arr.push({idx:d[3],net:n,month:m,lag:l})
 })})
 return {total:arr.length,wins:arr.filter(x=>x.net>x.idx).length,positive:arr.filter(x=>x.net>0).length,low:Math.min(...arr.map(x=>x.net)),high:Math.max(...arr.map(x=>x.net))}
 }
 const pair=ids.map((id,k)=>counts(k,y,rm))
 const bars=years.map(yr=>'<button class="band48" data-year48="'+yr+'" aria-pressed="'+(yr===y)+'"><strong>'+yr+'</strong><span>'+ids.map((id,k)=>{
 const {wins,total}=counts(k,yr,rm)
 return '<span class="strip48"><b>'+id+'</b><i><em style="width:'+(100*wins/total).toFixed(2)+'%"></em></i><span>'+wins+' / '+total+'</span></span>'
 }).join('')+'</span></button>').join('')
 return '<div id="annual48"><h3>哪一年開始比較順？</h3><p>長條越長，從那一年開始、做滿一年後贏大盤的次數占比越高。點年份看細節。</p><div class="bar46">'+['全部股票','拿掉前三檔'].map((v,k)=>'<button data-omit48="'+k+'" aria-pressed="'+(k===+rm)+'">'+v+'</button>').join('')+'</div>'+
 (rm?'<p>每個起點都重跑一次，排除該次最賺的三檔。這只是事後檢查。</p>':'')+bars+
 '<div class="out48" aria-live="polite">'+col(y+' 起跑',ids)+col('有賺錢',pair.map(z=>z.positive+' 次'))+col('贏大盤',pair.map(z=>z.wins+' 次'))+col('最差報酬',pair.map(z=>pct(z.low)))+col('最好報酬',pair.map(z=>pct(z.high)))+
 '<p>例子　'+a+' 有 '+pair[0].positive+' 次賺錢，贏大盤 '+pair[0].wins+' 次。大盤跌更多時，賠錢也可能贏大盤。</p></div>'+
 '<p>每月測月初和晚 3、7、10、15 個交易日，合計 154 段。2023 年從 6 月開始，最後一個月只有 4 段。期間有重疊，比例不能當未來勝率。</p><button class="see48" data-jump48="'+y+'">看 '+y+' 年第一個月的原始走勢 ↓</button></div>'
}

function shift47(pair,rows,dates,a,b,i,j,dt,pct,col,stress){
 const moves=dates[i].days
 j=Math.min(j,moves.length-1)
 const [lag,start,end,idx]=moves[j],labels=[a,b],values=pair.map(p=>p.shifts[j])
 const button=(k,n)=>'<button data-lag47="'+k+'" aria-pressed="'+(j===k)+'">'+(n?'晚 '+n+' 天':'月初')+'</button>'
 const bars=values.map(v=>(stress?v[1]:v[0])-idx),max=Math.max(1,...bars.map(Math.abs))
 const won=(k,omit)=>rows[k].list.reduce((s,v,m)=>s+v.shifts.filter((r,t)=>r[omit?1:0]>dates[m].days[t][3]).length,0)
 const txt=bars.map((x,k)=>{
 const len=Math.abs(x)/max*49,v=values[k][stress?1:0]
 return '<div class="s47line"><b>'+labels[k]+'</b><div class="s47track"><i style="left:'+(x<0?50-len:50)+'%;width:'+len+'%;background:'+(x<0?'#bb6822':'#007c75')+'"></i></div><strong>'+pct(v)+'</strong></div><p class="s47hint">'+(x<0?'落後':'領先')+'大盤 '+Math.abs(x).toFixed(2)+' 個百分點，100 萬變成約 '+(100+v).toFixed(1)+' 萬</p>'
 }).join('')
 const total=dates.reduce((s,x)=>s+x.days.length,0)
 return '<article class="m46card" id="shift47"><h2>晚幾天開始，差多少？</h2><p>點選晚幾個交易日開始。起日和結束日一起往後移，持續天數相同。</p><div class="lag47">'+moves.map((d,k)=>button(k,d[0])).join('')+'</div><div class="shiftbox47"><div class="shiftdate47">'+dt(start)+' – '+dt(end)+'</div><div class="bar46"><button data-cut47="0" aria-pressed="'+(!stress)+'">原始買賣</button><button data-cut47="1" aria-pressed="'+stress+'">拿掉前三檔</button></div><div class="s47index">同期大盤 <b>'+pct(idx)+'</b></div>'+txt+'<p>中線是大盤。往右代表贏，往左代表輸。右側數字是策略總報酬。</p></div>'+
 (stress?'<p>每段都重新排除最賺的三檔，其他股票可遞補。這是事後檢查。</p>':'')+
 (moves.length<5?'<p>最後一段資料不足，無法再晚 15 天。</p>':'')+
 '<h3>合計 '+total+' 個起點</h3>'+col('贏大盤次數',labels)+col('原始買賣',[0,1].map(k=>won(k,false)+' 次'))+col('去前三檔',[0,1].map(k=>won(k,true)+' 次'))+
 '<details><summary>拉長到五年還能贏嗎？</summary><p>用較早的日線，以次日開盤買入估算。每三個月換一次起點，每次五年。只把開始時間錯開，這些期間有重疊。</p>'+col('策略',labels)+col('39 段中贏',rows.map(x=>x.y5+' 次'))+col('最深跌幅',rows.map(x=>x.dd5.toFixed(1)+'%'))+'<p>跌幅按五年內每日資產從高點往下算，列出 39 段中最深的一次。</p></details></article>'
}

function months46(root,data){
 let s65={base:0,pick:0,term:0,start:0,at:-1,peer:1,fail:0},s64={base:0,pick:0,term:0,start:0,at:-1,peer:1,fail:0},s63={base:0,pick:0,term:0,start:0,at:-1,peer:1,fail:0},s62={base:0,pick:12,term:0,start:0,at:-1,price:180,peer:3,method:1},s61={base:0,pick:0,term:0,start:0,at:-1,price:100,peer:3},s60={base:0,pick:0,term:0,start:0,at:-1},s59={mode:4,mask:0,g0:0,g1:0,g2:0,risk:2,cap:0,order:32,limit:43,plan:0,point:-1,start:0,a:'DP',b:'DQ'},s58={mode:4,mask:0,g0:0,g1:0,g2:0,g3:0,cap:0,order:24,limit:38,plan:0,point:-1,start:0,a:'DL',b:'DM'},s57={mode:0,cap:0,order:24,limit:38,plan:0,point:-1,start:0,a:'DH',b:'DI'},s56={mode:0,cap:0,order:38,plan:0,point:-1,start:0,a:'DE',b:'DF'},s55={a:'CZ',b:'合選23',test:0,at:0},s54={a:'CY',b:'選研13',mode:'資產'},s53={key:'06111',base:'CV',test:0,when:0},sim52=['CT',1,1,0,0,5,1,0],a='CO',b='CP',book51='CO',extra51=0,mode51=8,pair51=0,view=18,term=0,third='續06',at50=null,omit50=false,group49='CJ',choice49=0,at49=null,show49=true,year=2025,omit=false,j47=0,stress47=false,i=data.dates.length-1,t=12,mode='all'
 const names=Object.keys(data.rows)
 const pct=x=>(x>0?'+':'')+x.toFixed(2)+'%',dt=d=>String(d).replace(/(....)(..)(..)/,'$1/$2/$3'),ym=d=>dt(d).slice(0,7)
 const tab=(k,v,sel)=>'<button data-mode46="'+k+'" aria-pressed="'+sel+'">'+v+'</button>'
 const choices=(k,id)=>'<label>'+k+'<select aria-label="策略 '+k+'" data-pick46="'+k+'">'+names.map(z=>'<option value="'+z+'" '+(z===id?'selected':'')+'>'+z+' · '+data.rows[z].name+'</option>').join('')+'</select></label>'
 const line=x=>[0,...x.line],tone=['#72e9d1','#ffbf78','#c1d4e5']
 function draw(){
 const top='<div class="bar46 tabs49">'+['個股','逆風','分散','成交','零股','分錢','本金','抗跌','分工','四組','三組','混搭','同跌','搭配','配置','滿倉','起點','賣點','比較'].map((v,i)=>'<button data-tab49="'+[18,17,16,15,14,13,12,11,10,9,8,7,6,5,4,3,2,1,0][i]+'" aria-pressed="'+(view===[18,17,16,15,14,13,12,11,10,9,8,7,6,5,4,3,2,1,0][i])+'">'+v+'</button>').join('')+'</div>'
 if(view===18){root.innerHTML='<div id="air68"></div><details style="margin-top:14px"><summary style="padding:12px;font-weight:bold">比較其他策略與逆風表現</summary>'+top+'</details>';mount71(root.querySelector('#air68'),data.batch71,oldPane=>mount70(oldPane,data.season70,oldPane=>mount69(oldPane,data.exit69,el=>mount68(el,{...data.layer68,name:data.air67.name},node=>mount67(node,data.air67)))));return}
 if(view===17){root.innerHTML=top+compare65(data,s65);return}
 if(view===16){root.innerHTML=top+compare64(data,s64);return}
 if(view===15){root.innerHTML=top+compare63(data,s63);return}
 if(view===14){root.innerHTML=top+compare62(data,s62);return}
 if(view===13){root.innerHTML=top+compare61(data,s61);return}
 if(view===12){root.innerHTML=top+compare60(data,s60);return}
 if(view===11){root.innerHTML=top+compare59(data,s59);return}
 if(view===10){root.innerHTML=top+compare58(data,s58);return}
 if(view===9){root.innerHTML=top+compare57(data,s57);return}
 if(view===8){root.innerHTML=top+compare56(data,s56);return}
 if(view===7){root.innerHTML=top+route55(data,s55);return}
 if(view===6){root.innerHTML=top+duo54(data,s54);return}
 if(view===5){root.innerHTML=top+mix53(data,s53);return}
 if(view===4){root.innerHTML=top+dynamic52(data,sim52);return}
 if(view===3){root.innerHTML=top+room51(data,book51,mode51,extra51);return}
 if(view===2){root.innerHTML=top+start50(data,term,third,at50,omit50,pair51);return}
 if(view===1){root.innerHTML=top+exit49(data,group49,choice49,at49);return}
 const dates=data.dates,n=dates.length,rows=[data.rows[a],data.rows[b]],pair=rows.map(x=>x.list[i])
 const c=[line(pair[0]),line(pair[1]),[0,...dates[i].base]],mx=Math.max(1,...c.flat()),mn=Math.min(0,...c.flat())
 const X=j=>32+261*j/12,Y=v=>124-(v-mn)/(mx-mn)*106
 let svg='<svg viewBox="0 0 308 153" aria-label="第 0 到 12 個月累積報酬，點線看當月" class="line46">'
 for(const v of [mx,mn,0].filter((x,j,r)=>r.indexOf(x)===j)){
 svg+='<path d="M32 '+Y(v)+'H299" stroke="#b7ccde" opacity="'+(v===0?.6:.2)+'"/>'
 if(!v&&(Math.abs(Y(0)-Y(mx))<13&&mx||Math.abs(Y(0)-Y(mn))<13&&mn))continue
 svg+='<text text-anchor="end" x="29" y="'+(Y(v)+3)+'">'+Math.round(v)+'%</text>'
 }
 svg+='<path d="M'+X(t)+' 9V129" stroke="#afd2df" opacity=".6"/>'
 for(const k of [2,1,0]){
 const seq=c[k]
 svg+='<path d="'+seq.map((v,j)=>(j?'L':'M')+X(j)+' '+Y(v)).join('')+'" fill="none" stroke="'+tone[k]+'" stroke-width="'+(k===2?1.7:2.5)+'" stroke-linejoin="round" '+(k===2?'stroke-dasharray="3 4"':k===1?'stroke-dasharray="8 3"':'')+'/>'+'<circle cx="'+X(t)+'" cy="'+Y(seq[t])+'" fill="'+tone[k]+'" stroke="white" r="'+(k===0?3:4.4)+'"/>'
 }
 for(let j=0;j<=12;j++){
 if(j%3===0)svg+='<text text-anchor="middle" x="'+X(j)+'" y="145">'+(j?j+'月':'起點')+'</text>'
 svg+='<rect x="'+(X(j)-10.8)+'" y="0" width="21.7" height="145" fill="transparent" data-at46="'+j+'"/>'
 }
 svg+='</svg>'
 const explain=rows.map((z,k)=>'<div><b>'+[a,b][k]+'</b> '+z.note+'</div>').join('')
 const display=(k)=>mode==='all'?pair[k].ret:mode==='rm'?pair[k].rm:pair[k].worst
 const col=(title,values)=>'<div class="row46"><span>'+title+'</span>'+values.map(v=>'<b>'+v+'</b>').join('')+'</div>'
 const score=z=>z.list.reduce((s,q,j)=>s+Number((mode==='all'?q.ret:mode==='rm'?q.rm:q.worst)>dates[j].idx),0)
 const best=Math.max(...pair.map((x,k)=>display(k))),ahead=best-dates[i].idx
 let grid=''
 for(const y of [2023,2024,2025]){
 grid+='<div class="year46">'+y+'</div><div class="cells46">'
 for(let m=1;m<=12;m++){
 const j=dates.findIndex(x=>Math.floor(x.from/100)===y*100+m)
 if(j<0){grid+='<span></span>';continue}
 const earned=rows.map(x=>{const u=x.list[j];return mode==='all'?u.ret:mode==='rm'?u.rm:u.worst})
 const f=earned.map(v=>v>dates[j].idx)
 grid+='<button data-m46="'+j+'" aria-label="'+y+' 年 '+m+' 月 '+(f[0]&&f[1]?'兩組都贏':f[0]?'A 贏':f[1]?'B 贏':'兩組都未贏')+'" aria-pressed="'+(i===j)+'" class="tag'+(+f[0]+2*f[1])+'">'+m+'月<small>'+(['—','A','B','都贏'][+f[0]+2*f[1]])+'</small></button>'
 }
 grid+='</div>'
 }
 root.innerHTML=top+'<article class="m46card"><h2>換一年開始，還能贏嗎？</h2><p>每次帶 100 萬元，從空手開始，連續模擬 12 個月。點下方快速配對，或自己選 A 和 B。</p><div class="quick47"><button data-pair47="CO,CP">CO 和 CP</button><button data-pair47="CQ,CR">CQ 和 CR</button><button data-pair47="CO,轉08">CO 和當天補位</button><button data-pair47="CM,CN">CM 和 CN</button></div><div class="sel46">'+choices('A',a)+choices('B',b)+'</div>'+year48(a,b,rows,dates,year,omit,col,pct)+'<details><summary>移動停利怎麼算？</summary><p>例如含費平均成本 100 元，最高收盤來到 120 元，從高點跌 7% 就是 111.6 元。CJ、CL、CH 和 CI 從第 5 天起，若曾收高到獲利 12% 且收盤回落到這條線，下一個可成交的開盤才賣。CI 多了虧 7% 的收盤停損。實際模擬賣價可能更低。</p></details><h3>點圖看每月進度</h3><div class="nav46"><button aria-label="前一個月" data-m46="'+(i-1)+'" '+(!i?'disabled':'')+'>‹</button><select aria-label="起始月份" id="start46">'+dates.map((v,j)=>'<option value="'+j+'" '+(i===j?'selected':'')+'>'+ym(v.from)+' 起跑</option>').join('')+'</select><button aria-label="下一個月" data-m46="'+(i+1)+'" '+(i===n-1?'disabled':'')+'>›</button></div>'+
 '<div class="ink46"><small>'+dt(dates[i].from)+' 至 '+dt(dates[i].to)+'</small><strong>'+(t?'第 '+t+' 個月':'起始資金')+' · 累積報酬</strong>'+svg+'<div class="key46">'+[a,b,'大盤'].map((v,k)=>'<div style="color:'+tone[k]+'">'+['━ A ','┄ B ','··· '][k]+v+'<b>'+pct(c[k][t])+'</b></div>').join('')+'</div></div>'+
 '<p>點曲線看各月月底。這張圖固定顯示原始交易。</p><div class="info46">'+explain+'</div>'+
 '<h3>這一年發生了什麼？</h3>'+col('原始交易',[a,b])+col('全年報酬',pair.map(v=>pct(v.ret)))+col('交易勝率',pair.map(v=>v.win.toFixed(2)+'%'))+col('最大跌幅',pair.map(v=>v.dd.toFixed(2)+'%'))+col('賣完幾筆',pair.map(v=>v.n))+
 '</article>'+shift47(pair,rows,dates,a,b,i,j47,dt,pct,col,stress47)+'<article class="m46card" id="calendar46"><h2>31 個起點，誰較常贏大盤？</h2><div class="bar46">'+tab('all','原始交易',mode==='all')+tab('rm','拿掉前三檔',mode==='rm')+tab('late','晚一點買',mode==='late')+'</div>'+
 '<p>'+({all:'和上圖相同的買賣方式。',rm:'每段期間各自找出最賺錢的三檔，重跑時不買這三檔，其他股票可以遞補。',late:'原時間及晚 1、5、15 分鐘各重跑一次，取最差報酬。'})[mode]+' 每格是開始月份，點選可回到上圖看原始交易。</p>'+
 col('勝過大盤',[a,b])+col('31 次裡',rows.map(z=>score(z)+' 次'))+col(ym(dates[i].from)+' 起',pair.map((x,k)=>pct(display(k))))+
 '<p>這一年的大盤 '+pct(dates[i].idx)+'。'+(ahead>0?'較好的一組領先':'較好的一組也沒超過大盤，相差')+Math.abs(ahead).toFixed(2)+' 個百分點。</p>'+grid+
 '<p>格子中的 A、B 表示哪組贏大盤，橫線表示兩組都沒贏。相鄰兩次有 11 個月重疊，不是 31 次獨立測試。</p><details><summary>哪些是研究候選？</summary><p>CB 至 CR 已有雲端帳戶。CO、CP、CQ、CR 依序為航08、09、25、30。「轉」只做歷史研究。CM、CN 分別是續27、續33，航07 就是續05。CJ、CK、CL 分別是衡研15、36、37。「航」系列只做歷史研究。CG 是雙02，CH 是雙23，CI 是守06，CE 就是合06，CF 就是合24。「衡研」及未編入雲端的選項僅供歷史研究，名單只列部分候選，選項不會改動雲端。金額已計手續費、稅和滑價。勝率只看已賣完的交易，最大跌幅從每日收盤資產高點計算，圖上只畫月底。</p></details></article>'
 for(const btn of root.querySelectorAll('[data-pair47]'))btn.setAttribute('aria-pressed',String(btn.dataset.pair47===a+','+b))
 }
 root.addEventListener('click',e=>{
 const btn=e.target.closest('[data-group49],[data-example49],[data-point49],[data-tab49],[data-step50],[data-term50],[data-omit50],[data-book51],[data-deep51],[data-pair50],[data-set52],[data-mix53],[data-pick54],[data-act55],[data-opt56],[data-chart56],[data-opt57],[data-chart57],[data-opt58],[data-chart58],[data-opt59],[data-chart59],[data-opt60],[data-chart60],[data-opt61],[data-chart61],[data-opt62],[data-chart62],[data-opt63],[data-chart63],[data-opt64],[data-chart64],[data-opt65],[data-chart65]');if(!btn)return
 const d=btn.dataset
 if('opt65'in d){s65[d.opt65]=+d.v65;if(d.opt65==='pick'&&s65.pick===s65.peer)s65.peer=(s65.pick+1)%4;if(d.opt65==='term')s65.start=0;draw();return}
 if('chart65'in d){const r=btn.getBoundingClientRect(),n=data.lab65.groups[0].months.length;s65.at=Math.min(n-1,Math.max(0,Math.round(((e.clientX-r.left)/r.width*304-8)*n/288)-1));draw();return}
 if('opt64'in d){s64[d.opt64]=+d.v64;if(d.opt64==='pick'&&s64.pick===s64.peer)s64.peer=(s64.pick+1)%3;if(d.opt64==='term')s64.start=0;draw();return}
 if('chart64'in d){const r=btn.getBoundingClientRect(),n=data.lab64.groups[0].months.length;s64.at=Math.min(n-1,Math.max(0,Math.round(((e.clientX-r.left)/r.width*304-8)*n/288)-1));draw();return}
 if('opt63'in d){s63[d.opt63]=+d.v63;if(d.opt63==='pick'&&s63.pick<2)s63.peer=1-s63.pick;if(d.opt63==='term')s63.start=0;draw();return}
 if('chart63'in d){const r=btn.getBoundingClientRect(),n=data.lab63.groups[0].months.length;s63.at=Math.min(n-1,Math.max(0,Math.round(((e.clientX-r.left)/r.width*304-8)*n/288)-1));draw();return}
 if('opt62'in d){s62[d.opt62]=+d.v62;if(d.opt62==='case'){s62.pick=+d.v62;s62.method=10;s62.base=(s62.pick-4)%8}if(d.opt62==='base')s62.pick=s62.method===0&&s62.base<4?s62.base:4+s62.method*8+s62.base;if(d.opt62==='method')s62.pick=s62.method===0&&s62.base<4?s62.base:4+s62.method*8+s62.base;if(d.opt62==='term')s62.start=0;draw();return}
 if('chart62'in d){const r=btn.getBoundingClientRect(),n=data.lab62.groups[0].months.length;s62.at=Math.min(n-1,Math.max(0,Math.round(((e.clientX-r.left)/r.width*304-8)*n/288)-1));draw();return}
 if('opt61'in d){s61[d.opt61]=+d.v61;if(d.opt61==='base')s61.pick=s61.base;if(d.opt61==='term')s61.start=0;draw();return}
 if('chart61'in d){const r=btn.getBoundingClientRect(),n=data.lab61.groups[0].months.length;s61.at=Math.min(n-1,Math.max(0,Math.round(((e.clientX-r.left)/r.width*304-8)*n/288)-1));draw();return}
 if('opt60'in d){s60[d.opt60]=+d.v60;if(d.opt60==='base')s60.pick=s60.base;if(d.opt60==='term')s60.start=0;draw();return}
 if('chart60'in d){const r=btn.getBoundingClientRect(),n=data.lab60.groups[0].months.length;s60.at=Math.min(n-1,Math.max(0,Math.round(((e.clientX-r.left)/r.width*304-8)*n/288)-1));draw();return}
 if('opt59'in d){if(d.opt59==='preset'){let n=+d.v59;for(let i=2;i>=0;i--){s59['g'+i]=n%16;n=Math.floor(n/16)}}else s59[d.opt59]=+d.v59;draw();return}
 if('chart59'in d){const r=btn.getBoundingClientRect(),n=data.tri59[0].months.length-1;s59.point=Math.min(n,Math.max(0,Math.round(((e.clientX-r.left)/r.width*304-9)*n/286)));draw();return}
 if('opt58'in d){if(d.opt58==='preset'){let n=+d.v58;for(let i=3;i>=0;i--){s58['g'+i]=n%12;n=Math.floor(n/12)}}else s58[d.opt58]=+d.v58;draw();return}
 if('chart58'in d){const r=btn.getBoundingClientRect(),n=data.tri58[0].months.length-1;s58.point=Math.min(n,Math.max(0,Math.round(((e.clientX-r.left)/r.width*304-9)*n/286)));draw();return}
 if('opt57'in d){s57[d.opt57]=+d.v57;draw();return}
 if('chart57'in d){const r=btn.getBoundingClientRect(),n=data.tri57[0].months.length-1;s57.point=Math.min(n,Math.max(0,Math.round(((e.clientX-r.left)/r.width*304-9)*n/286)));draw();return}
 if('opt56'in d){s56[d.opt56]=+d.v56;draw();return}
 if('chart56'in d){const r=btn.getBoundingClientRect(),n=data.tri56[0].months.length-1;s56.point=Math.min(n,Math.max(0,Math.round(((e.clientX-r.left)/r.width*304-9)*n/286)));draw();return}
 if('act55'in d){const k=d.act55,prev=s55.a;s55[k]=['at','test'].includes(k)?+d.val55:d.val55;if(s55.a===s55.b)s55.b=prev;draw();return}
 if('pick54'in d){let old=s54.a;s54[d.pick54]=d.v54;if(s54.a===s54.b)s54.b=old;draw();return}
 if('mix53'in d){s53[d.mix53]=d.mix53==='test'?+d.v53:d.v53;draw();return}
 if('set52'in d)sim52[+d.set52]=+d.set52===0?d.val52:+d.val52
 if('tab49'in d)view=+d.tab49
 if('book51'in d)book51=d.book51
 if('deep51'in d){a=book51;b=d.deep51;view=0;mode='all';omit=false;j47=0;stress47=false;t=12;draw();root.scrollIntoView({block:'start'});return}
 if('pair50'in d){pair51=+d.pair50;if([['CM','CN'],['CO','CP'],['CQ','CR']][pair51].includes(third))third='續06'}
 if('step50'in d)at50=(at50??(data.periods[term].dates.length-1))+(+d.step50)
 if('term50'in d){term=+d.term50;at50=null}
 if('omit50'in d)omit50=!!+d.omit50
 if('group49'in d)group49=d.group49
 if('example49'in d)choice49=+d.example49
 at49='point49'in d?+d.point49:null
 draw()
 })
 root.addEventListener('change',e=>{
 const k=e.target.dataset.pick46,v=e.target.value
 if(e.target.id==='slots51'){extra51=+v;draw();return}
 if(e.target.dataset.select65){s65.pick=+v;if(s65.pick===s65.peer)s65.peer=(s65.pick+1)%4;draw();return}
 if(e.target.dataset.select64){s64.pick=+v;if(s64.pick===s64.peer)s64.peer=(s64.pick+1)%3;draw();return}
 if(e.target.dataset.select63){s63.pick=+v;if(s63.pick<2)s63.peer=1-s63.pick;draw();return}
 if(e.target.dataset.select62){s62.pick=+v;s62.base=(s62.pick-4)%8;s62.method=Math.floor((s62.pick-4)/8);draw();return}
 if(e.target.dataset.select61){s61.pick=+v;draw();return}
 if(e.target.dataset.select60){s60.pick=+v;draw();return}
 if(e.target.dataset.select59){const f=e.target.dataset.select59;s59[f]=['a','b'].includes(f)?v:+v;draw();return}
 if(e.target.dataset.select58){const f=e.target.dataset.select58;s58[f]=['a','b'].includes(f)?v:+v;draw();return}
 if(e.target.dataset.select57){const f=e.target.dataset.select57;s57[f]=['a','b'].includes(f)?v:+v;draw();return}
 if(e.target.dataset.select56){const f=e.target.dataset.select56;s56[f]=['a','b'].includes(f)?v:+v;draw();return}
 if(e.target.id==='which55'){s55.b=v;draw();return}
 if(e.target.id==='right54'){s54.b=v;draw();return}
 if(['cash53','limit53','month53'].includes(e.target.id)){if(e.target.id==='month53')s53.when=+v;else s53.key=v;draw();return}
 if(['rule52','when52'].includes(e.target.id)){sim52[e.target.id==='rule52'?1:7]=+v;draw();return}
 if(e.target.id==='policy51'){mode51=+v;draw();return}
 if(e.target.id==='third50'){third=v;draw();return}
 if(e.target.id==='date50'){at50=+v;draw();return}
 if(k==='A'){if(v===b)b=a;a=v}
 else if(k==='B'){if(v===a)a=b;b=v}
 else if(e.target.id==='start46')i=+v
 else return
 j47=0;t=12;draw()
 })
 root.addEventListener('click',e=>{
 const el=e.target.closest('[data-m46],[data-mode46],[data-at46],[data-lag47],[data-cut47],[data-pair47],[data-year48],[data-omit48],[data-jump48]');if(!el||el.disabled)return
 const d=el.dataset,up=!!el.closest('.cells46')
 if('year48'in d)year=+d.year48
 else if('omit48'in d)omit=!!+d.omit48
 else if('jump48'in d){i=data.dates.findIndex(x=>Math.floor(x.from/10000)===year);j47=0;t=12;mode='all';stress47=false}
 else if('pair47'in d){[a,b]=d.pair47.split(',');t=12;j47=0;stress47=false;mode='all';omit=false}
 else if('lag47'in d)j47=+d.lag47
 else if('cut47'in d)stress47=!!+d.cut47
 else if('m46'in d){i=+d.m46;t=12;j47=0}
 else if('at46'in d)t=+d.at46
 else mode=d.mode46
 draw();if('jump48'in d)root.querySelector('.nav46').scrollIntoView({block:'start'});if(up)root.scrollIntoView({block:'start'})
 })
 draw()
}


function mount71(host,g,legacy){
 const {out,plans,samples,daily,liquidity,diag}=g
 let mode=3,season=1,share=0,idx=diag.high,tab=0,focus=0,intra=1,cap=1,wait=1,loaded=false
 const date=d=>String(d).replace(/^(....)(..)(..)$/,'$1/$2/$3'),time=u=>[9+Math.floor(u/60),u%60].map(x=>String(x).padStart(2,'0')).join(':'),p=x=>x==null?'—':(x>0?'+':'')+x.toFixed(2)+'%',pct=x=>x==null?'—':x.toFixed(2)+'%',money=x=>(x>.499?'+':'')+Math.round(x).toLocaleString('zh-TW')
 const note=s=>'<div class="note68">'+s+'</div>',btn=(k,a,v)=>'<div class="line68">'+a.map((t,i)=>'<button type="button" data-f68="go71" data-k71="'+k+'" value="'+i+'" aria-pressed="'+(i===v)+'">'+t+'</button>').join('')+'</div>',sel=(k,l,a,v)=>'<label>'+l+'<select data-s68="new71" data-k71="'+k+'">'+a.map((t,i)=>'<option value="'+i+'" '+(v===i?'selected':'')+'>'+t+'</option>').join('')+'</select></label>'
 const grid=rows=>'<div class="table68">'+rows.map(([t,a,b])=>'<div><span>'+t+'</span><b>'+a+'</b><b>'+b+'</b></div>').join('')+'</div>'
 host.innerHTML=(legacy?btn('main',['分批買進','歷次研究'],0):'')+'<div id="lab71"></div><div id="prev71" hidden></div>'
 const el=host.querySelector('#lab71'),prev=host.querySelector('#prev71'),get=()=>out[(1-season)*27+(mode?mode+13*share:0)]
 const graph=()=>{const s=samples[idx],x=get().fixed[idx],q=intra&&x.when===s.days[0],a=q?s.intraday:s.days.map((d,i)=>[d,s.line[i]]),b=a.findIndex(v=>v[0]===(q?x.time:x.when));return {s,x,q,a,b}}
 function reset(){let {a,b}=graph();focus=b>=0?b:a.length-1}
 function paint(){
 let {s,x,q,a,b}=graph(),val=[0,...a.map(x=>x[1]),x.at||0,...(q?[]:[s.exit])],lo=Math.min(...val)-1,hi=Math.max(...val)+1,tag=q?time:date,X=i=>37+i*273/(a.length-1),Y=v=>10+(hi-v)*135/(hi-lo)
 const dot=(i,v,c)=>'<circle cx="'+X(i)+'" cy="'+Y(v)+'" r="5.5" fill="'+c+'" stroke="white" stroke-width="1.4"/>'
 el.querySelector('svg').innerHTML=[Math.floor(hi),0,Math.ceil(lo)].map(v=>'<path stroke="#d1dfe8" d="M37 '+Y(v)+'H318"/><text x="33" y="'+(Y(v)+4)+'" text-anchor="end">'+v+'%</text>').join('')+
 '<path fill="none" stroke="#08786f" stroke-width="2.4" d="M'+a.map((r,i)=>X(i)+' '+Y(r[1])).join('L')+'"/><path stroke="#607787" stroke-dasharray="4 3" d="M'+X(focus)+' 8V149"/>'+dot(focus,a[focus][1],'#08786f')+dot(0,0,'#4656b4')+(b>=0?dot(b,x.at,'#cd5511'):'')+(q?'':dot(a.length-1,s.exit,'#802890'))+'<text x="37" y="169">'+tag(a[0][0])+'</text><text x="310" text-anchor="end" y="169">'+tag(a.at(-1)[0])+'</text>'
 el.querySelector('[data-at71]').textContent=tag(a[focus][0])+'　比第一筆 '+p(a[focus][1]);el.querySelector('input').value=focus
 }
 function render(){
 const y=get(),x=y.fixed[idx],s=samples[idx]
 let h='<div class="banner68"><small>長榮航　2618　／　分批買進</small><strong>'+['第二筆買得划算嗎？','分兩次，整段賺多少？','如果買不滿呢？'][tab]+'</strong></div>'+btn('tab',['看單筆','算全期','試成交量'],tab)
 if(tab!==2){
 h+=sel('mode','第二筆何時買？',plans.map(x=>x[0]),mode)
 if(mode)h+=btn('share',['先買一半','先買四分之三'],share)
 h+=note(plans[mode][1]+(mode>=6&&mode<12?' 沒等到就保留現金。':''))
 }
 if(tab===0){
 h+=sel('idx','選擇第一次買進的日期',samples.map((r,j)=>date(r.days[0])+'　'+(y.fixed[j].diff>.5?'分批較好':y.fixed[j].diff<-.5?'一次較好':'結果相同')),idx)
 h+='<div class="pair71"><span>一次買足<b>'+money(x.base)+' 元</b></span><span>所選買法<b>'+money(x.pnl)+' 元</b></span></div>'+note('同樣在 '+date(s.days.at(-1))+' 賣出，扣費後'+(Math.abs(x.diff)<.5?'結果相同。':(x.diff>0?'多拿 ':'少拿 ')+Math.round(Math.abs(x.diff)).toLocaleString('zh-TW')+' 元。'))
 if(x.when===s.days[0])h+=btn('intra',['整段 40 天','買進當天'],intra)
 const {a,q}=graph()
 h+='<div class="fig68"><div data-at71></div><svg data-plot71 viewBox="0 0 334 178" role="img" aria-label="相對首次買進的股價變化與交易位置"></svg><input type="range" aria-label="查看時間" min="0" max="'+(a.length-1)+'"><div class="legend71"><span>● 第一筆</span><span>● 第二筆</span><span>'+(q?'':'● 賣出')+'</span></div></div>'
 h+=note(q?'點圖看每隔 5 分鐘的價格。切到「整段 40 天」可看後來怎麼走。':'點圖看每日收盤比第一筆買價高低多少。圓點是盤中買賣位置，同一天的兩筆會上下排列。')
 h+=grid([['買進','張數','時間'],['第一筆',x.first/1000,'09:15'],['第二筆',x.add/1000,x.add?time(x.time):'—']])
 h+=note(x.add?'第二筆在 '+date(x.when)+' 買，價格比第一筆 '+p(x.at)+'。如果只買第一筆，損益是 '+money(x.one)+' 元，第二筆另外帶來 '+money(x.delta)+' 元。':mode?'這筆沒再買，原因是「'+x.reason+'」。':'第一筆已買完全部張數。')
 h+=note('這一頁固定原本每次的資金和賣出日。看全期會把前次賺賠算進下次可用的資金。')
 }else if(tab===1){
 const pair=[out[0],y],row=(l,f)=>[l,...pair.map(f)]
 h+='<div class="hero68"><span>'+y.key+'　100 萬元起步</span><strong>'+p(y.a.ret)+'</strong>同期大盤 '+p(y.a.bench)+'</div>'
 h+=grid([['全期','航季07','所選買法'],row('賺錢筆數',r=>r.a.w+'/'+r.a.n),row('勝率',r=>pct(r.a.win)),row('報酬',r=>p(r.a.ret)),row('最大回撤',r=>pct(r.a.dd)),row('平均投入',r=>pct(r.a.ex)),row('贏大盤',r=>r.beat+'/31'),row('錯過最大段',r=>p(r.stress.one)),row('錯過前三段',r=>p(r.stress.three)),row('成本加重',r=>p(r.stress.cost)),row('營收再延後',r=>p(r.stress.lag))])
 h+=note('共 '+y.a.adds+' 次買到第二筆，其中 '+y.a.help+' 次加碼本身賺錢。最大回撤是資產從高點跌下來最多的幅度。贏大盤按 31 個月初各自起跑一年計算，期間重疊。')
 h+=note('錯過指該段從訊號日到賣出前一天不收新訊號。成本加重把滑價和手續費率加倍，營收再延後一個月才使用。')
 const d=daily.find(v=>v.key===y.key)
 if(d)h+='<h3>日線長期對照</h3>'+grid([['時段','所選買法','大盤'],...['early','recent','full'].map((j,i)=>[['2014–22','2023–26','全部'][i],p(d[j].ret),p(d[j].bench)])])+note('早期用全天放量收漲，隔天開盤買，不看跳空。這是類似條件的測試。')
 else h+=note('早年沒有完整的分 K，無法驗證這種盤中買法。')
 }else{
 h+=note('這裡固定比較航季07 一次買足，和航批04 在 09:15、13:20 各買約一半。')+'每分鐘最多占市場成交量多少？'+btn('cap',['5%','10%','20%'],cap)+'每筆買單可分幾分鐘買完？'+btn('wait',['只買 1 分鐘','最多 5 分鐘'],wait)
 let a=liquidity.slice(cap*4+wait*2,cap*4+wait*2+2)
 h+=note('例如一分鐘成交 100 張，你最多買到 '+[5,10,20][cap]+' 張。期限內買不到的部分留現金，賣不完則繼續等。')
 h+=grid([['兩邊同限制','一次買足','分兩次'],...['買到／預計','報酬','最大回撤','勝率','延後賣完'].map((t,i)=>[t,...a.map(r=>[r.filled+'/'+r.desired,p(r.ret),pct(r.dd),pct(r.win),r.delayed+' 筆'][i])])])
 h+=note('張數是 13 筆累計。這是成交量假設，沒有委託簿，不能保證成交。大盤同期 '+p(y.a.bench)+'。')
 h+='<h3>少掉最有利的一段呢？</h3>'+note('2025/04/09 下午比早上便宜 8.30%。略過整段買進機會後，一次買足 '+p(diag.influence[diag.high].window[0])+'，分兩次 '+p(diag.influence[diag.high].window[1])+'。這項測試沿用原本的足量成交假設。')
 }
 if(tab!==2)h+=sel('season','1、2、7、8 月的預算',['和平常相同','減半，沿用航季07'],season)
 h+='<details><summary>買進條件與計算方式</summary>'+note('2023/06/20 至 2026/12/18。前 15 分鐘上漲、成交量達前 20 天同期 1.5 倍，已可用月營收年增。隔天開盤漲不到 1%，09:15 試買。按訊號月份用 90% 或 45% 現金估算整張，第一筆向下取整。收盤條件達標後次日 09:15 買，計時從首筆開始。只持有一筆部位，第 40 天 13:20 賣。最後 40 天不收新訊號。除試成交量外，假定足量。滑價各 0.05%，手續費 0.1425% 打 6.125 折最低 20 元，賣出稅 0.3%。已看過的歷史結果不能保證未來。')+'</details>'
 el.innerHTML=h;if(!tab)paint()
 }
 function act(t){
 const k=t.dataset.k71,v=+t.value
 if(k==='main'){el.hidden=!!v;prev.hidden=!v;host.querySelectorAll('[data-k71=main]').forEach((x,i)=>x.setAttribute('aria-pressed',String(i===v)));if(v&&!loaded){legacy(prev);loaded=true}return}
 if(k==='tab')tab=v;else if(k==='mode')mode=v;else if(k==='season')season=v;else if(k==='idx')idx=v;else if(k==='share')share=v;else if(k==='intra')intra=v;else if(k==='wait')wait=v;else if(k==='cap')cap=v;else return
 reset();render()
 }
 host.addEventListener('click',ev=>{let b=ev.target.closest('button[data-k71]');if(b)return act(b);let plot=ev.target.closest('[data-plot71]');if(plot){let r=plot.getBoundingClientRect(),v=graph().a.length-1;focus=Math.max(0,Math.min(v,Math.round(((ev.clientX-r.left)*334/r.width-37)*v/273)));paint()}})
 el.oninput=e=>{if(e.target.type==='range'){focus=+e.target.value;paint()}}
 el.onchange=e=>{if(e.target.tagName==='SELECT')act(e.target)}
 reset();render()
}

function mount70(host,g,legacy){
 const {rules,seasons,modes,out,cases,cut,long,sensitivity}=g
 let tab=0,rule=1,season=1,mode=2,idx=12,zoom=1,focus=0,span=0,filt=0,sep=0,loaded=false
 const date=d=>String(d).replace(/^(....)(..)(..)$/,'$1/$2/$3'),time=t=>[9+Math.floor(t/60),t%60].map(n=>String(n).padStart(2,'0')).join(':'),p=v=>v==null?'—':(v>0?'+':'')+v.toFixed(2)+'%',n=v=>v==null?'—':v.toFixed(2)+'%',money=x=>(x>0?'+':'')+Math.round(x).toLocaleString('zh-TW')
 const note=t=>'<div class="note68">'+t+'</div>',btn=(k,a,v)=>'<div class="line68">'+a.map((t,i)=>'<button type="button" data-f68="go70" data-k70="'+k+'" value="'+i+'" aria-pressed="'+(v===i)+'">'+t+'</button>').join('')+'</div>',sel=(k,l,a,v)=>'<label>'+l+'<select data-s68="new70" data-k70="'+k+'">'+a.map((t,i)=>'<option value="'+i+'" '+(v===i?'selected':'')+'>'+t+'</option>').join('')+'</select></label>'
 const grid=rows=>'<div class="table68">'+rows.map(([t,a,b])=>'<div><span>'+t+'</span><b>'+a+'</b><b>'+b+'</b></div>').join('')+'</div>'
 host.innerHTML=(legacy?btn('main',['旺季與停利','歷次研究'],0):'')+'<div id="lab70"></div><div id="past70" hidden></div>'
 const el=host.querySelector('#lab70'),past=host.querySelector('#past70'),sample=()=>cases[rule][idx],title=(k,v)=>'<div class="hero68"><span>'+k+'</span><strong>'+v+'</strong></div>'
 const arr=()=>{let x=sample();return zoom&&x.zoom?x.zoom:x.days.map((d,i)=>[d,x.line[i],x.band[i]])}
 const reset=()=>{let x=sample(),a=arr(),t=x.trades[mode],i=a.findIndex(r=>r[0]===(zoom&&x.zoom&&t.day===x.trades[1].trigger?t.time:t.day));focus=i<0?Math.max(0,a.findIndex(r=>r[0]===x.trades[1].tr)):i}
 function paint(){
 const x=sample(),a=arr(),z=zoom&&x.zoom,tag=z?time:date,mark=i=>{const r=x.trades[i];return z&&r.day!==x.trades[1].trigger?-1:a.findIndex(b=>b[0]===(z?r.time:r.day))}
 const v=a.flatMap(r=>r.slice(1)).filter(Number.isFinite).concat([0,...[1,mode].filter(i=>mark(i)>=0).map(i=>x.trades[i].at)]),lo=Math.min(...v)-.7,hi=Math.max(...v)+.7,X=i=>38+i*272/(a.length-1),Y=v=>12+136*(hi-v)/(hi-lo)
 const paths=(k,color)=>'<path fill="none" stroke-width="2.3" stroke="'+color+'" '+(k===2?'stroke-dasharray="5 3"':'')+' d="'+a.map((r,i)=>r[k]==null?'':((!i||a[i-1][k]==null?'M':'L')+X(i)+' '+Y(r[k]))).join(' ')+'"/>'
 const dot=(i,c,r)=>mark(i)<0?'':'<circle cx="'+X(mark(i))+'" cy="'+Y(x.trades[i].at)+'" r="'+r+'" fill="'+c+'" stroke="white" stroke-width="1.5"/>'
 el.querySelector('svg').innerHTML=[Math.floor(hi),0,Math.ceil(lo)].filter((b,i,q)=>q.indexOf(b)===i).map(h=>'<path stroke="#c7d9e1" d="M38 '+Y(h)+'H317"/><text x="34" y="'+(Y(h)+4)+'" text-anchor="end">'+h+'%</text>').join('')+paths(1,'#007872')+paths(2,'#b05a13')+'<path d="M'+X(focus)+' 7V151" stroke="#516a80" stroke-dasharray="3 3"/><circle cx="'+X(focus)+'" cy="'+Y(a[focus][1])+'" r="3.5" fill="#007872"/>'+dot(1,'#4656b4',7)+dot(mode,'#be4820',5)+'<text x="38" y="170">'+tag(a[0][0])+'</text><text x="310" y="170" text-anchor="end">'+tag(a.at(-1)[0])+'</text>'
 let b=a[focus];el.querySelector('[data-at70]').textContent=tag(b[0])+'　'+p(b[1])+'　停利線 '+(b[2]==null?'未啟動':p(b[2]));el.querySelector('input').value=focus
 }
 function render(){
 let s='<div class="banner68"><small>長榮航　2618　／　歷史模擬</small><strong>'+['跌破後，等一下再賣？','旺季真的比較難賺？','換個買法，結果如何？'][tab]+'</strong></div>'+btn('tab',['看賣點','比旺季','算績效'],tab)
 if(tab===0){
 const x=sample(),y=x.trades[mode],u=x.trades[1],delta=y.pnl-u.pnl,z=zoom&&x.zoom
 s+=sel('mode','碰到停利線後',modes,mode)+sel('idx','選一筆原策略的買進',cases[rule].map(c=>date(c.days[0])+'　'+(c.hot?'旺季':'其他月')+' · '+(c.zoom?'有碰線':'持有到期')),idx)
 s+='<div class="sum70"><span>碰線就賣<b>'+money(u.pnl)+' 元</b></span><span>'+modes[mode]+'<b>'+money(y.pnl)+' 元</b></span></div>'+note('同樣 '+x.qty/1000+' 張，扣費後'+(Math.abs(delta)<.01?'結果一樣。':(delta>0?'多拿 ':'少拿 ')+Math.round(Math.abs(delta)).toLocaleString('zh-TW')+' 元。'))
 if(x.zoom)s+=btn('zoom',['整段 40 天',date(u.trigger).slice(5)+' 盤中'],zoom)
 s+='<div class="fig68"><div data-at70></div><svg data-plot70 viewBox="0 0 334 180" role="img" aria-label="股價相對買價漲跌、停利線、賣點"></svg><input type="range" aria-label="選擇時間" min="0" max="'+(arr().length-1)+'"><div class="key70"><span>━ 股價</span><span>┄ 停利線</span><span>● 碰線賣</span><span>● 所選賣法</span></div></div>'
 s+=note((z?'點圖看每分鐘收盤比買價高低多少。只顯示碰線附近時段，其他日期的賣點請切換整段。':'點圖看每日收盤和當日停利線。')+'圓點表示模擬成交，不一定在收盤線上。')
 s+=grid([['實際模擬','碰線就賣','所選賣法'],['賣出日',date(u.day).slice(5),date(y.day).slice(5)],['時間',time(u.time),time(y.time)],['比買價',p(u.at),p(y.at)]])
 s+=note('例如買價 100 元，最高漲到 110 元就啟動，回落 5% 的線是 104.5 元。'+['此選項不看停利線，持有到第 40 天。','跌到線後，下一分鐘試賣。','碰線 5 分鐘後若仍低於或等於線才賣。','碰線 15 分鐘後仍低於或等於線才賣。','收盤低於或等於線，隔天開盤試賣。','連續兩天收盤低於或等於線，隔天開盤試賣。'][mode])
 }else if(tab===1){
 const s0=cut.find(x=>x.span===span&&x.filt===filt&&+x.separate===sep),a=s0.pair
 s+=sel('span','訊號年份',['全部年份','2023','2024','2025','2026'],span?span-2022:0)+sel('filt','早盤強，再加上',['不加條件','營收成長','大盤近 20 天漲','大盤近 20 天沒漲'],filt)+btn('sep',['每個訊號','全體隔 40 天'],sep)
 s+=note('旺季用 1、2、7、8 月近似。每次試買一張，算 40 天後扣費有沒有賺。')
 s+=a.map((r,i)=>'<div class="bar70"><div><b>'+(i?'其他月':'旺季')+'</b>　'+(r.n?r.w+' / '+r.n+' 次賺錢':'沒有訊號')+'<b style="float:right">'+n(r.win)+'</b></div><div><i style="width:'+(r.win||0)+'%"></i></div></div>').join('')
 s+=grid([['40 天內','旺季','其他月'],['先漲 15%',...a.map(y=>y.up+' 次')],['先跌 10%',...a.map(y=>y.dn+' 次')],['平均報酬',...a.map(y=>p(y.ret))]])
 s+=note('同一段行情可能連續出現訊號。選「全體隔 40 天」會先把所有符合條件的訊號按時間排好，選一次後隔 40 個交易日才再選，再分月份比較。破折號表示沒有資料。')
 s+='<h3>原策略真正買了幾次？</h3>'+note('536 看營收，每次只持一筆。13 筆中只有兩筆是旺季，一賺一賠。只把其中一筆的買進預算減半，整段結果就不同。')+grid([['減半的訊號','累積報酬','最大回撤'],...[[0,out[0].a.ret,out[0].a.dd],...sensitivity.single,[1,out[6].a.ret,out[6].a.dd]].map(([d,r,b])=>[d>1?date(d):d?'兩筆都減':'都不減',p(r),n(b)])])
 }else{
 s+=sel('season','遇到旺季怎麼買？',seasons,season)+sel('mode','什麼時候賣？',modes,mode)
 const t=out[(1-rule)*24+season*6+mode],b=out[0],pair=[b,t],row=(l,f)=>[l,...pair.map(f)]
 s+=title(t.key+'　從 100 萬元開始',p(t.a.ret)) +grid([['全期','原 536','你的選擇'],row('賺錢筆數',r=>r.a.w+'/'+r.a.n),row('勝率',r=>n(r.a.win)),row('累積報酬',r=>p(r.a.ret)),row('最大回撤',r=>n(r.a.dd)),row('平均投入',r=>n(r.a.ex)),row('贏大盤',r=>r.beat+'/31'),row('錯過最大段',r=>p(r.risk.single)),row('錯過前三段',r=>p(r.risk.three)),row('資料更慢',r=>p(r.risk.lag)),row('成本加重',r=>p(r.risk.fee))])
 s+=note('全期大盤 '+p(t.a.bench)+'。最大回撤是從高點往下跌最多的幅度。贏大盤按 31 個月初各自起跑一年計算，期間重疊。錯過指暫停該筆訊號日至賣出前一天的新訊號。資料更慢把營收再晚一個月，成本加重把滑價和手續費率加倍。')
 const y=long.find(x=>x.key===t.key)
 if(y)s+='<h3>更早的日線對照</h3>'+grid([['期間','模擬','大盤'],...['early','recent','full'].map((k,i)=>[['2014–22','2023–26','全部'][i],p(y[k].ret),p(y[k].bench)])])+note('早年缺分 K，改看全日放量收漲，隔天開盤買，不判斷跳空。這是相似條件的測試。')
 else s+=note('這個賣法需要分 K，早期資料不足。')
 }
 if(tab!==1)s+=sel('rule','買進條件',rules,rule)
 s+='<details><summary>這次怎麼算？</summary>'+note('2023/06/20 至 2026/12/18。早盤前 15 分鐘上漲且量達前 20 天同期 1.5 倍。營收成長看已可用月營收年增。隔天開盤漲不到 1% 才在 09:15 試買。按訊號月份分類，預算是現金的 90%，減半是 45%，按前收加一成估整張。買進當天不賣。等 5 或 15 分鐘以當天收盤為限，確認後下一可用分鐘賣，未確認則重新等碰線。最晚第 40 天 13:20 試賣。各段最後 40 天不再收訊號。含滑價各 0.05%、手續費 0.1425% 打 6.125 折最低 20 元及賣出稅 0.3%。結果已看過，無法保證日後重現。')+'</details>'
 el.innerHTML=s;if(!tab)paint()
 }
 function act(t){
 const k=t.dataset.k70,v=+t.value
 if(k==='main'){past.hidden=!v;el.hidden=!!v;host.querySelectorAll('[data-k70=main]').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===v)));if(v&&!loaded){legacy(past);loaded=true}return}
 if(k==='rule'){rule=v;idx=cases[v].length-1}else if(k==='tab'){tab=v;}else if(k==='span')span=v?v+2022:0;else if(k==='sep')sep=v;else if(k==='mode')mode=v;else if(k==='filt')filt=v;else if(k==='season')season=v;else if(k==='zoom')zoom=v;else if(k==='idx')idx=v;else return
 reset();render()
 }
 host.addEventListener('click',ev=>{let b=ev.target.closest('button[data-k70]');if(b)return act(b);let svg=ev.target.closest('[data-plot70]');if(svg){let r=svg.getBoundingClientRect(),end=arr().length-1;focus=Math.min(end,Math.max(0,Math.round(((ev.clientX-r.left)*334/r.width-38)/272*end)));paint()}})
 el.oninput=ev=>{if(ev.target.type==='range'){focus=+ev.target.value;paint()}}
 el.onchange=ev=>{if(ev.target.tagName==='SELECT')act(ev.target)}
 reset();render()
}

function mount69(host,g,legacy){
 const {out,exits,cases,start,sizes}=g
 let rule=1,e=5,size=0,tab=0,idx=12,day=0,month=0,opened=false
 const dt=d=>(''+d).replace(/^(....)(..)(..)$/,'$1/$2/$3'),p=n=>n==null?'—':(n>0?'+':'')+n.toFixed(2)+'%',num=n=>n==null?'—':n.toFixed(2)+'%',money=n=>(n>0?'+':'')+Math.round(n).toLocaleString('zh-TW'),tm=u=>[9+Math.floor(u/60),u%60].map(a=>String(a).padStart(2,'0')).join(':')
 const buttons=(key,labels,sel)=>'<div class="line68">'+labels.map((txt,i)=>'<button type="button" data-f68="nav69" data-e69="'+key+'" value="'+i+'" aria-pressed="'+(sel===i)+'">'+txt+'</button>').join('')+'</div>'
 const select=(key,name,list,v)=>'<label>'+name+'<select data-s68="new69" data-e69="'+key+'">'+list.map((t,i)=>'<option value="'+i+'" '+(v===i?'selected':'')+'>'+t+'</option>').join('')+'</select></label>'
 const table=a=>'<div class="table68">'+a.map(([s,a,b])=>'<div><span>'+s+'</span><b>'+a+'</b><b>'+b+'</b></div>').join('')+'</div>',note=s=>'<div class="note68">'+s+'</div>',row=(lab,z,f=num)=>[lab,...z.map(f)]
 host.innerHTML=(legacy?buttons('root',['賣點實驗','油價與其他因素'],0):'')+'<div id="exit69"></div><div id="past69" hidden></div>'
 const el=host.querySelector('#exit69'),past=host.querySelector('#past69')
 const state=()=>out[(1-rule)*48+size*16+e],sample=()=>cases[rule][idx]
 function reset(){const c=sample();day=c.days.indexOf(c.sale[e].parts[0][0]);if(day<0)day=39}
 function draw(){
 const c=sample(),a=c.line,pts=c.sale[e].parts,b=c.sale[0].parts[0],lo=Math.min(0,...a,b[4],...pts.map(q=>q[4]))-1,hi=Math.max(0,...a,b[4],...pts.map(q=>q[4]))+1
 const X=i=>36+i*282/(a.length-1),Y=v=>12+143*(hi-v)/(hi-lo),mk=(q,col,r)=>'<circle cx="'+X(c.days.indexOf(q[0]))+'" cy="'+Y(q[4])+'" r="'+r+'" fill="'+col+'" stroke="white" stroke-width="1.5"/>'
 const k=el.querySelector('[data-chart69]')
 k.innerHTML=[Math.floor(hi),0,Math.ceil(lo)].filter((v,i,t)=>t.indexOf(v)===i).map(v=>'<path d="M36 '+Y(v)+'H319" stroke="'+(v?'#dee9ed':'#8aabbc')+'"/><text x="32" y="'+(Y(v)+4)+'" text-anchor="end">'+v+'%</text>').join('')+
 '<path fill="none" stroke="#007c78" stroke-width="2.5" stroke-linejoin="round" d="M'+a.map((v,i)=>X(i)+','+Y(v)).join(' L')+'"/><path stroke="#415a70" stroke-dasharray="4 3" d="M'+X(day)+' 10V157"/><circle cx="'+X(day)+'" cy="'+Y(a[day])+'" r="4.5" fill="#007c78" stroke="white"/>'+mk(b,'#384cb2',8)+pts.map(q=>mk(q,'#de6617',5.5)).join('')+'<text x="36" y="174">買進日</text><text x="319" text-anchor="end" y="174">第 40 天</text>'
 el.querySelector('[data-day69]').textContent=dt(c.days[day])+'　收盤 '+p(a[day])
 el.querySelector('input').value=day
 }
 function render(){
 const c=sample(),a=state(),base=out[(1-rule)*48+size*16],pair=[base,a],w=c.sale[e],b=c.sale[0],d=w.pnl-b.pnl
 let s='<div class="banner68"><small>長榮航　2618　／　賣點實驗</small><strong>早一點賣，會更好嗎？</strong>同一筆買進，試著換個賣法。</div>'+buttons('tab',['逐筆看圖','整段績效','換月份開始'],tab)+select('e','想怎麼賣？',exits.map(x=>x[0]),e)+note(exits[e][1]+(e>2?' 最晚第 40 天賣，買進當天不賣。':''))
 s+=buttons('rule',['只看早盤','再看營收成長'],rule)
 if(!tab){
 s+=select('idx','選一筆原策略的買進紀錄',cases[rule].map(x=>dt(x.from)+'　原本'+(x.sale[0].pnl>0?'賺':'賠')+money(Math.abs(x.sale[0].pnl)).slice(1)+' 元'),idx)
 s+='<div class="fig68"><strong data-day69></strong><svg viewBox="0 0 336 182" data-chart69 role="img" aria-label="每日收盤與買價的差距及兩種賣點"></svg><input aria-label="選交易日" type="range" min="0" max="'+(c.days.length-1)+'" value="'+day+'"><div class="key69"><span>━ 每日收盤</span><span>● 原賣點</span><span>● 新賣點</span></div></div>'
 s+=note('點圖或拖拉看每天收盤比買價高低多少。圓點是盤中賣價，可能離收盤線很遠。')
 s+='<div class="hero68"><span>同樣買 '+c.qty/1000+' 張，扣掉成本後</span><strong>'+(Math.abs(d)<.01?'結果一樣':(d>0?'多拿 ':'少拿 ')+money(Math.abs(d)).slice(1)+' 元')+'</strong>原本 '+money(b.pnl)+' 元　改後 '+money(w.pnl)+' 元</div>'
 s+=note('原本在 '+dt(b.parts[0][0])+' '+tm(b.parts[0][1])+' 賣出。<br>'+w.parts.map(q=>'改後在 '+dt(q[0])+' '+tm(q[1])+' 賣 '+q[2]/1000+' 張（'+q[3]+'，比買價 '+p(q[4])+'）。').join('<br>'))
 s+=note('原策略共 '+cases[rule].length+' 筆。改用這種賣法，'+a.pair.better+' 筆比較好、'+a.pair.worse+' 筆比較差，其餘相同。此頁固定原始張數。')
 }else{
 s+='<div class="note68">每次用多少現金算張數？</div>'+buttons('size',['90%','70%','50%'],size)
 if(tab===1){
 const F=pair.map(x=>x.full),r=pair.map(x=>x.risk),stat=(l,k,f)=>row(l,F.map(v=>v[k]),f)
 s+='<div class="hero68"><span>'+a.code+'　100 萬元起步</span><strong>'+p(a.full.ret)+'</strong>同期大盤 '+p(a.full.bench)+'　｜　共 '+a.full.n+' 筆</div>'
 s+=table([['全期','原 40 天','選定賣法'],stat('累積報酬','ret',p),stat('最大回撤','dd'),stat('勝率','win'),row('賺錢筆數',F,x=>x.w+'/'+x.n),row('只買原訊號',pair,x=>p(x.locked)),stat('平均投入','ex'),stat('近似曝險大盤','match',p)])
 s+=note('最大回撤是帳戶從高點往下掉最多的幅度。「只買原訊號」讓提早賣出的錢先休息，其他列可以接著買。近似曝險大盤按每天收盤的持股比例跟著指數漲跌。')
 s+='<h3>換個情況，還能賺多少？</h3>'+table([['重新計算','原 40 天','選定賣法'],...[['錯過最大段','one'],['錯過前三段','three'],['09:30 買','late'],['晚一分鐘賣','delay'],['成本加重','fee'],['資料更慢','lag'],['跳過 2025','y25'],['跳過 2026','y26']].map(([l,k])=>row(l,r,x=>p(x[k])))])
 s+=note('錯過指從該筆訊號日起至賣出前一天不接新訊號，再用剩餘資金重算。跳過年份只暫停新訊號。成本加重把手續費率、滑價加倍。資料更慢讓營收晚一個月、外資晚一天。')
 }else{
 const m=a.rr[month]
 s+='<div class="hero68"><span>每個月重新拿 100 萬試一年</span><strong>'+a.beat+' / '+start.length+' 次勝過大盤</strong>'+a.profit+' 次賺錢，最差 '+p(a.worst)+'</div>'
 s+=note('每條代表一次起跑。青色贏大盤，灰色落後。點選可看差多少。')+'<div class="bars69">'+a.rr.map((q,i)=>'<button type="button" data-e69="month" value="'+i+'" aria-label="'+dt(start[i][0])+'" aria-pressed="'+(i===month)+'"><i style="height:'+Math.max(2,Math.abs(q[1]-q[3])*.43)+'%;background:'+(q[1]>q[3]?'#007d71;bottom:50%':'#92a7ba;top:50%')+'"></i></button>').join('')+'</div>'
 s+=select('month','選起跑日',start.map(([l,u])=>dt(l)+' 至 '+dt(u)),month)
 s+=table([['這一年','原 40 天','選定賣法'],...['成交筆數','累積報酬','最大回撤','同期大盤','勝率'].map((l,k)=>row(l,pair.map(x=>x.rr[month][k]),[String,p,num,p,num][k]))])
 s+=note('選定賣法比大盤'+(m[1]>m[3]?'多':'少')+' '+Math.abs(m[1]-m[3]).toFixed(2)+' 個百分點。相鄰月份共用大部分日期，不能當成獨立的 31 年。')
 }}
 s+='<details><summary>買進條件和限制</summary>'+note('前 15 分鐘漲，成交量至少是前 20 天同時段平均的 1.5 倍。加看營收時，已可用的月營收還要比去年同期高。隔天開盤漲幅不到 1% 才在 09:15 試買。照前收加一成估算整張，留現金付費。')+note('2023/06/20 至 2026/12/18。各段最後 40 天不收新訊號。含雙邊滑價各 0.05%、手續費 0.1425% 打 6.125 折最低 20 元、賣出稅 0.3%。還原價估算，分 K 無法保證成交。2026 曾參與挑選，歷史成績不能保證未來。')+'</details>'
 el.innerHTML=s;if(!tab)draw()
 }
 function act(t){
 const v=+t.value,k=t.dataset.e69
 if(k==='root'){el.hidden=!!v;past.hidden=!v;host.querySelectorAll('[data-e69=root]').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===v)));if(v&&!opened){legacy(past);opened=true}return}
 if(k==='rule'){rule=v;idx=cases[rule].length-1}else if(k==='idx')idx=v;else if(k==='e')e=v;else if(k==='size')size=v;else if(k==='month')month=v;else if(k==='tab')tab=v;else return
 reset();render()
 }
 host.addEventListener('click',ev=>{let t=ev.target.closest('button[data-e69]');if(t)return act(t);let v=ev.target.closest('[data-chart69]');if(v){let q=v.getBoundingClientRect();day=Math.min(39,Math.max(0,Math.round(((ev.clientX-q.left)*336/q.width-36)*39/282)));draw()}})
 el.onchange=ev=>{if(ev.target.tagName==='SELECT')act(ev.target)}
 el.oninput=ev=>{if(ev.target.type==='range'){day=+ev.target.value;draw()}}
 reset();render()
}

function mount68(host,g,legacy){
 const {dates:D,r:R,labels:L,move:M,perf:F}=g
 const names=['航油近 20 天','布蘭特近 20 天','美元近 20 天','旅遊月份','最新可用營收年增','外資淨買占比','大盤近 20 天','同業近 20 天','成交量倍數','前 15 分鐘漲跌','偏離 20 天均價','收盤超過箱頂']
 const hel=['美國墨西哥灣航油現貨，資料至少延後 14 天。航空公司採購地、合約與避險價格可能不同。','歐洲布蘭特原油現貨，資料至少延後 14 天。它是原油，和航空燃油的價格不會完全同步。','每美元能換多少台幣。大於零表示美元變貴，採前一交易日或更早的即期買賣中間價。','1、2 月和 7、8 月當作旅遊旺季。這是月份分類，沒有使用未來客流或實際載客率。','例如一月營收與去年一月比較，最快三月才使用。若資料建檔更晚，等建檔後才採用。','截至前一個交易日，近 5 天外資買進減賣出，再除以這檔股票同期成交量。負數代表賣得多。','加權指數近 20 個交易日漲跌。','華航近 20 天的還原價格漲跌，作為另一家航空公司的對照。','今日成交股數除以前 20 天平均。1.5 倍表示比平常多一半，下面分兩組時以 1 倍為界。','圖上是開盤到 09:14 的漲跌。下面判斷早盤強，還要成交量達前 20 天同時段平均 1.5 倍。','股價比 20 天平均收盤價高出或低多少。','收盤站上前 20 個交易日最高價，當天才算突破。']
 const sides=[['漲','沒漲'],['漲','沒漲'],['變貴','沒變貴'],['旺季','其他月'],['成長','沒成長'],['買超','未買超'],['漲','沒漲'],['漲','沒漲'],['增量','沒增量'],['早盤強','其餘'],['站上','未站上'],['突破','沒突破']]
 const periods=['五年','前段','後段','分 K 期','長期','更早'],ranges=['2021/12/20 – 2026/12/18','2021/12/20 – 2024 年底','2025 年初 – 2026/12/18','2023/06/20 – 2026/12/18','2014/03/03 – 2026/12/18','2014/03/03 – 2021/12/18']
 const s={tab:0,z:5,mode:0,which:0,p:0,days:60,at:0,point:0,test:535,period:0,h:0,v:0}
 const num=(v,n=1)=>v==null?'—':v.toFixed(n)+'%',pm=v=>v==null?'—':(v>0?'+':'')+num(v,2),dt=x=>String(x).replace(/(....)(..)(..)/,'$1/$2/$3'),val=(v,i=s.z)=>v==null?'無資料':i===3||i===11?sides[i][+!v]:i===8?v.toFixed(2)+' 倍':pm(v)
 const r=(w,n)=>n?num(100*w/n)+' ('+w+'/'+n+')':'樣本不足'
 const act=(k,n,t,sel=s[k]===n)=>'<button type="button" data-f68="'+k+'" data-i68="'+n+'" aria-pressed="'+sel+'">'+t+'</button>',bar=(k,x)=>'<div class="line68">'+x.map((v,i)=>act(k,i,v)).join('')+'</div>',note=x=>'<p class="note68">'+x+'</p>'
 const sel=(k,title,rows,active=s[k])=>'<label>'+title+'<select data-s68="'+k+'">'+rows.map(([i,v])=>'<option value="'+i+'" '+(i===active?'selected':'')+'>'+v+'</option>').join('')+'</select></label>'
 const table=rows=>'<div class="table68">'+rows.map(([a,b,c])=>'<div><span>'+a+'</span><b>'+b+'</b><b>'+c+'</b></div>').join('')+'</div>'
 const labs=['大漲前','大跌前','守住','假突破'],dates=()=>M.filter(v=>v[1]===s.mode)
 function change(){const a=dates();s.which=Math.min(s.which,a.length-1);s.point=a[s.which][0];s.at=s.point}
 s.which=dates().length-1;change()
 function slice(){let end=Math.min(D.length-1,s.point+Math.round(s.days*.5)),first=Math.max(0,end-s.days);end=Math.min(D.length-1,first+s.days);return [first,end]}
 function chart(){
 const [first,end]=slice(),j=s.z,base=R[s.point][12],px=t=>100*((100+R[t][12])/(100+base)-1),x=i=>42+268*(i-first)/(end-first),t=s.at,ar=R[t],series=R.slice(first,end+1),color='#086864',accent='#a34b0d'
 const line=(v,y0,tone,binary=false)=>{
 let values=v.filter(Number.isFinite),max=Math.max(.01,0,...values),min=Math.min(0,...values)
 const Y=n=>y0+69-66*(n-min)/(max-min),fmt=n=>binary?(n>0?'是':'否'):Math.abs(n)>=1000?Math.round(n/100)/10+'k':n.toFixed(1)
 let out='',on=false,last
 for(let [i,n] of v.entries()){
 if(n==null){on=false;continue}
 const xx=x(i+first),yy=Y(n)
 if(on&&binary)out+=' L'+xx+','+last
 out+=(on?' L':' M')+xx+','+yy;on=true;last=yy
 }
 return '<text x="0" y="'+(y0+7)+'">'+(values.length?fmt(max):'—')+'</text><text x="0" y="'+(y0+70)+'">'+(values.length?fmt(min):'—')+'</text><path d="M42 '+Y(0)+'H310" stroke="#d0dde6"/><path d="'+out+'" fill="none" stroke="'+tone+'" stroke-width="1.9" stroke-linejoin="round"/>'+(v[t-first]!=null?'<circle cx="'+x(t)+'" cy="'+Y(v[t-first])+'" r="3.7" fill="'+tone+'" stroke="white"/>':'')
 }
 const dateTag=i=>'<text x="'+x(i)+'" y="224" text-anchor="middle">'+dt(D[i]).slice(2)+'</text>'
 let svg='<svg data-chart68="1" viewBox="0 0 336 231" preserveAspectRatio="none" role="img" aria-label="股價與所選因素，同一天上下對照"><g fill="#586d82" font-size="10"><path d="M'+x(s.point)+' 15V205" stroke="#9aabc0" stroke-dasharray="3 4"/><path d="M'+x(t)+' 15V205" stroke="#375376" stroke-width="1.1"/>'+dateTag(first)+dateTag(end)+'<text fill="'+color+'" font-size="12" x="0" y="12">股價相對觀察日</text><text fill="'+color+'" font-size="13" x="310" y="12" text-anchor="end">'+pm(px(t))+'</text>'+line(series.map((_,i)=>px(first+i)),22,color)+'<text fill="'+accent+'" font-size="12" x="0" y="119">'+names[j]+'</text><text x="310" y="119" font-size="13" fill="'+accent+'" text-anchor="end">'+val(ar[j])+'</text>'+line(series.map(a=>a[j]),128,accent,j===3||j===11)+'</g></svg>'
 const stamp=j<2?'油價資料日 '+dt(ar[14]):j===4?'營收月份 '+dt(ar[13]*100+1).slice(0,7):j===2?'匯率資料日 '+dt(ar[16]):j===5?'統計至 '+dt(ar[15]):'當日條件'
 return '<div class="cursor68">'+act('prev',0,'‹',false)+'<div><b>'+dt(D[t])+'</b><small>'+(t===s.point?'觀察日':(t>s.point?'往後 ':'往前 ')+Math.abs(t-s.point)+' 天')+'</small></div>'+act('next',0,'›',false)+'</div>'+svg+'<input type="range" aria-label="查看同一天的股價和因素" min="'+first+'" max="'+end+'" value="'+t+'" data-range68="1"><small>'+stamp+'　·　虛線是觀察日</small>'
 }
 function compare(){
 const z=s.z,p=s.p,a=g.matrix[p][z],b=sides[z],u=g.adjust.find(v=>v[0]===p&&v[1]===z)
 return '<h3>這個條件出現後呢？</h3>'+sel('p','看哪段歷史',periods.map((v,i)=>[i,v+'　'+ranges[i]]))+table([['往後 40 天',...b],['訊號天數',...a.map(x=>x[0])],['曾漲 15%',...a.map(x=>num(x[7]))],['曾跌 15%',...a.map(x=>num(x[8]))],['期末平均',...a.map(x=>pm(x[3]))],['隔 40 天再看',...a.map(x=>x[4]+' 次')],['其中大漲',...a.map(x=>x[5]+' 次')],['其中大跌',...a.map(x=>x[6]+' 次')]])+note('用當天收盤當起點，比較未來 40 個交易日盤中有沒有碰到門檻。訊號可能重疊，最後三列等 40 天後再取下一次。'+(z===9?'分 K 條件只從 2023/06/20 算起。':''))+(u&&u[3]?note('在同年、相似股價與大盤走勢下，'+b[0]+'比'+b[1]+'的大漲比例差 '+(u[4]>0?'+':'')+u[4].toFixed(1)+' 個百分點，大跌比例差 '+(u[5]>0?'+':'')+u[5].toFixed(1)+' 個百分點。只代表一起出現的情形，不能證明因果。'):'')
 }
 function plot(){
 let options=dates().map(([d,k],i)=>[i,dt(D[d])+'　'+labs[k]]),x=R[s.point]
 return bar('mode',labs)+sel('which','選一個觀察日',options)+'<div class="tiles68">'+L.slice(0,6).map((l,i)=>act('z',i,l)).join('')+'</div>'+sel('z','換指標或對照技術面',L.map((l,i)=>[i,l+'　·　'+names[i]]))+'<div class="fig68"><div id="focus68">'+chart()+'</div></div><div class="line68">'+[60,120,240].map(v=>act('days',v,v+' 天')).join('')+act('reset',0,'回原點',false)+'</div>'+note(hel[s.z])+
 '<details><summary>怎麼讀這兩條線？</summary>'+note('點線或拖動滑桿，兩圖會一起移動。上圖以觀察日收盤為零，下圖顯示當時可用的指標，兩圖刻度不同。大漲和大跌選首次達標的前一個交易日，突破案例選收盤突破當日。觀察日是事後挑出的例子，圖右邊是後來才發生的事。早盤指標缺資料就留空。')+'</details>'+compare()
 }
 function habits(){
 let [a,b]=[g.profiles[s.h],g.profiles[s.h+3]]
 return '<h3>達標前，哪些線索不同？</h3>'+bar('h',['前 5 天','前 10 天','前 20 天'])+table([['平均','大漲前 '+a[2]+' 次','大跌前 '+b[2]+' 次'],...['航油','布蘭特','美元','旺季占比','營收年增','外資占比','股價','大盤','華航','量倍數'].map((v,i)=>[v,...[a,b].map(x=>i===3?num(100*x[6]):i===9?x[12].toFixed(2)+' 倍':pm(x[i+3]))])])+note('收盤從近 40 天最低收盤上漲 15%，或從最高收盤跌 15%，前一天還沒達標才記。相同方向間隔至少 40 天。這是回頭找線索，當時股價可能已經走了一段。')+note('旺季看觀察日月份，營收用當時可用的最新年增率。外資看這段的淨買股數除以總成交股數，截至前一交易日。')+'<h3>旅遊旺季和股價同步嗎？</h3>'+table([['近五年','曾漲 15%','曾跌 15%'],...g.months.slice(0,4).map((x,j)=>[['1、2 月','7、8 月','旺季前','其他月'][j],num(x[9]),num(x[10])])])+note('旺季前指 5、6、11、12 月，結果看往後 40 個交易日。看的是月份，不等同實際訂單。')+'<h3>資料怎麼避開偷看未來？</h3>'+note('航油和原油至少延後 14 個日曆日，匯率與外資延後一個交易日。月營收多等一個月，再取不早於資料建檔隔天的數字。未取得完整的歷史初版公告，可能有修訂差異。')
 }
 function test(){
 let q=F[s.test],id=q[0],base=F[s.test-q[2]*10],a=q[s.period+4],b=base[s.period+4],chosen=g.focus.indexOf(id)
 return '<h3>加一個條件，有變好嗎？</h3><div class="tiles68">'+['報酬最高','勝率最高','前段挑選','原買法'].map((l,i)=>act('preset',i,l,chosen===i)).join('')+'</div>'+
 sel('signal','今天看什麼',g.tech.map((v,i)=>[i,v]).filter(([i])=>i!==2),q[1])+sel('filter','加上什麼條件',g.filters.map((v,i)=>[i,v]),q[2])+sel('buy','隔天買點和賣法',g.pairs.map((v,i)=>[i,v.join(' ／ ')]),q[3])+note('隔天 '+g.pairs[q[3]][0]+'，'+g.pairs[q[3]][1]+'。')+
 bar('period',['全段','前段','後段','成本加倍','資料更晚'])+
 '<div class="hero68">試驗 '+id+'　·　'+g.filters[q[2]]+'<strong>'+pm(a[3])+'</strong><span>大盤 '+pm(a[6])+'　·　差 '+(a[3]-a[6]).toFixed(2)+' 個百分點</span></div>'+
 table([['同一買賣法','純技術','目前設定'],['賺錢／交易',b[1]+'／'+b[0],a[1]+'／'+a[0]],['勝率',num(b[2],2),num(a[2],2)],['累積報酬',pm(b[3]),pm(a[3])],['最大回撤',num(b[4],2),num(a[4],2)],['扣最大獲利',pm(b[5]),pm(a[5])]])+
 note((s.period===1?'2023/06/20 至 2024 年底':s.period===2?'2025 年初至 2026/12/18':'2023/06/20 至 2026/12/18')+'。'+(s.period===3?'手續費與滑價加倍，稅率不變。':s.period===4?'油價延後 21 天，外資和匯率延後兩個交易日，營收再等一個月。':'')+'全段換 31 個起點各試一年，這組有 '+q[9]+' 段勝過大盤。扣最大獲利只減去該筆金額。')+
 '<details open><summary>白話看規則</summary>'+note(['放量是成交量達前 20 天平均 1.5 倍，且今天收漲。','收盤超過前 20 天最高價。','','前 15 分鐘收高於開盤，且成交量達前 20 天同時段平均 1.5 倍。','早盤價量強，收在當日高低價範圍最上面四分之一。','放量收漲，而且從 13:00 到收盤續漲。'][q[1]]+'收盤後確認，最快隔天買。')+note('油價與美元看近 20 天，外資看近 5 天，營收比去年同月。六項計分各一分，分別是航油下跌、布蘭特下跌、美元下跌、處在旺季、營收成長、外資買超。旺季前為 5、6、11、12 月。')+note('用 100 萬元，依前收加一成，九成現金以內買整張。開高未滿 1% 包含平開或開低。固定天數從買進日算起，13:20 賣出。防線用原箱頂，沒突破則用訊號日低點。跌 5% 最早買進隔天開始檢查。')+'</details>'+
 note('共 1,200 組。最高報酬和勝率從全段至少 12 筆者挑選，前段用至少 10 筆、報酬減回撤最高者。試算不會改動持股。')
 }
 function draw(){
 host.innerHTML='<div class="banner68"><div>個股研究　／　'+gName()+'</div><strong>股價和什麼一起變？</strong><small>五年觀察　·　截至 2026/12/18</small></div>'+bar('tab',['看因素','漲跌前','比買法','原研究'])+'<div id="main68"></div>'
 let body=host.querySelector('#main68')
 if(s.tab===3){let div=document.createElement('div');div.id='air67';body.appendChild(div);legacy(div);return}
 body.innerHTML=[plot,habits,test][s.tab]() +note('這是固定歷史研究。2026 年已經看過，尚無獨立的未來驗證。')
 }
 function gName(){return g.name}
 function update(){
 let a=host.querySelector('#focus68'),div=document.createElement('div');div.innerHTML=chart()
 for(let k of ['svg','.cursor68 div',':scope > small'])a.querySelector(k).replaceWith(div.querySelector(k))
 a.querySelector('input').value=s.at
 }
 function move(n){const [first,end]=slice();s.at=Math.max(first,Math.min(end,n));update()}
 host.onclick=e=>{
 const b=e.target.closest('[data-f68]'),v=e.target.closest('[data-chart68]')
 if(v){const rect=v.getBoundingClientRect(),[l,u]=slice();move(l+Math.round(((e.clientX-rect.left)/rect.width*336-42)*(u-l)/268));return}
 if(!b)return
 const k=b.dataset.f68,n=+b.dataset.i68
 if(k==='prev'||k==='next'||k==='reset'){move(k==='reset'?s.point:s.at+(k==='prev'?-1:1));return}
 if(k==='preset'){s.test=g.focus[n]-1;s.period=n===2?2:0}
 else{s[k]=n;if(k==='mode'){s.which=0;change()}if(k==='days')s.at=s.point}
 draw()
 }
 host.oninput=e=>{if(e.target.hasAttribute('data-range68'))move(+e.target.value)}
 host.onchange=e=>{
 const k=e.target.dataset.s68;if(!k)return
 const n=+e.target.value
 if(['signal','filter','buy'].includes(k)){
 let [id,i,z,j]=F[s.test];s.test=F.findIndex(x=>x[1]===(k==='signal'?n:i)&&x[2]===(k==='filter'?n:z)&&x[3]===(k==='buy'?n:j))
 }else{s[k]=n;if(k==='which')change()}
 draw()
 }
 draw()
}

function mount67(root,g){
 const f=(x,n=1)=>x==null?'—':x.toFixed(n)+'%',sg=x=>x==null?'—':(x>0?'+':'')+f(x,2),day=d=>(''+d).replace(/(....)(..)(..)/,'$1/$2/$3'),ratio=(w,n)=>n?f(w/n*100)+' · '+w+'/'+n:'樣本不足',tm=m=>String(9+Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')
 const T=g.timing,s={tab:0,left:0,right:g.cases.findIndex(c=>c.fail&&!c.hit&&c.drop),scale:0,at:20,w:0,p:0,i:1,j:16,h:2,id:13,b:5,e:3,k:1}
 const button=(key,n,title)=>'<button type="button" data-a67="'+key+'" data-n67="'+n+'" aria-pressed="'+(s[key]===n)+'">'+title+'</button>'
 const row=(k,a)=>'<div class="seg67">'+a.map((x,i)=>button(k,i,x)).join('')+'</div>'
 const pick=(key,title,items)=>'<label>'+title+'<select data-s67="'+key+'">'+items.map(([id,n])=>'<option value="'+id+'" '+(s[key]===id?'selected':'')+'>'+n+'</option>').join('')+'</select></label>'
 const card=(title,x,desc='')=>'<div class="stat67"><small>'+title+'</small><b>'+x+'</b><small>'+desc+'</small></div>'
 const grid=(a)=>'<div class="grid67">'+a.map(([x,y,z])=>'<div><span>'+x+'</span><b>'+y+'</b><b>'+z+'</b></div>').join('')+'</div>'
 const note=t=>'<p class="note67">'+t+'</p>',two=(x,y)=>'<div class="pair67">'+x+y+'</div>'
 const period=()=>row('p',['全段','前段','後段'])+note('前段截至 2024 年，後段從 2025 年起。訊號與結果都要在所選期間內。')
 function chart(){
 const a=g.cases[s.left],b=g.cases[s.right],intr=s.scale===1,series=intr?'intra':'path',A=a[series],B=b[series],n=A.length-1,at=Math.min(n,s.at)
 const X=i=>34+282*i/n,top=Math.max(1,...A,...B),low=Math.min(-1,...A,...B),Y=v=>14+139*(top-v)/(top-low)
 const path=(ar,c)=>'<polyline fill="none" stroke="'+c+'" stroke-width="2.1" stroke-linejoin="round" points="'+ar.map((v,i)=>X(i)+','+Y(v)).join(' ')+'"/><circle cx="'+X(at)+'" cy="'+Y(ar[at])+'" r="4" fill="'+c+'" stroke="#fff"/>'
 let svg='<svg viewBox="0 0 328 182" data-plot67="1" preserveAspectRatio="none" aria-label="兩段走勢，點選日期查看漲跌">'+[top,0,low].map(v=>'<text x="0" y="'+(Y(v)+3)+'" font-size="10" fill="#425a72">'+f(v,0)+'</text><path d="M34 '+Y(v)+'h282" stroke="#d6e1ea"/>').join('')+
 (intr?'':'<path d="M128 10v150" stroke="#52607a" stroke-dasharray="3 4"/>')+'<path d="M'+X(at)+' 8v151" stroke="#537693"/>'+path(A,'#087568')+path(B,'#c46120')+'<g font-size="10" fill="#47627e"><text x="26" y="176">'+(intr?'09:00':'前20天')+'</text><text x="112" y="176">'+(intr?'10:30':'突破日')+'</text><text x="284" y="176">'+(intr?'13:30':'後40天')+'</text></g></svg>'
 const title=intr?tm(at*5):at===20?'突破日':(at<20?'前':'後')+Math.abs(at-20)+' 天'
 const options=fail=>g.cases.map((c,i)=>[i,day(c.d)]).filter(([j])=>g.cases[j].fail===fail)
 const desc=c=>(c.fail?'第 '+c.day+' 天失守':'五天守住')+'，40 天後 '+sg(c.path.at(-1))
 return '<h3>同樣突破，後來怎麼走？</h3>'+note('收盤高過前 20 天最高價就算突破。接下來五天，任何一天收回原高點下方就算失守。')+
 two(pick('left','藍綠 · 守住',options(0)),pick('right','橘色 · 失守',options(1)))+row('scale',['前後走勢','突破當天分 K'])+
 '<div class="fig67">'+svg+'<input aria-label="逐點查看走勢" type="range" data-at67 min="0" max="'+n+'" value="'+at+'"><div class="cap67"><b>'+sg(A[at])+'</b><span>'+title+'</span><b>'+sg(B[at])+'</b></div></div>'+
 note('點線圖或拖動滑桿比較。'+(intr?'以昨天收盤為 0%，首點為開盤，其後每 5 分鐘取最後成交價。':'以突破日收盤為 0%，虛線標出突破日。'))+
 two(card(day(a.d),'守住',desc(a)),card(day(b.d),'失守',desc(b)))+
 grid([['當日與後續','守住','失守'],['開盤跳空',sg(a.jump),sg(b.jump)],['早盤 15 分',sg(a.early),sg(b.early)],['成交量倍數',a.vol.toFixed(2),b.vol.toFixed(2)],['40 天最高',sg(a.top),sg(b.top)],['40 天最低',sg(a.low),sg(b.low)]])+
 note('共有 '+g.cases.length+' 次同時有分 K 和後續 40 天資料的突破。守住不保證大漲，失守後也可能再創新高。最高與最低是相對突破日收盤。')
 }
 function habits(){
 let a=g.profile.filter(x=>x.h===[5,10,20][s.w]),get=k=>a.find(x=>x.k===k)
 const compare=(k,l,x,y)=>{
 let u=get(k),v=get(l)
 return grid([['期間平均',x+' '+u.count+'次',y+' '+v.count+'次'],...['股價','大盤','華航','領先大盤','成交量倍數','跳空高開占比','突破天數占比','收漲日占比','早盤15分','尾盤30分'].map((t,i)=>[t,...[u,v].map(r=>i===4?r.values[i].toFixed(2):i===3?r.values[i].toFixed(2)+' 點':f(r.values[i],2))])])+note('分 K 資料完整的分別有 '+u.mc+' 和 '+v.mc+' 次。領先大盤單位為百分點。')
 }
 let [v,z]=g.volume[s.p]
 return '<h3>大漲和大跌前的線索</h3>'+row('w',['前 5 天','前 10 天','前 20 天'])+note('以收盤從過去 40 天最低收盤漲到 15%，或從最高收盤跌到 15% 為事件，前一天須未達標。往前看，不含達標當天，同方向相隔至少 40 天。')+compare('firstUp','firstDown','大漲','大跌')+
 '<h3>突破當天，哪裡不一樣？</h3>'+note('這張表看到突破收盤為止，含當天。量是這段期間和前一段等長期間相比。跳空高開指開高至少 1%。')+compare('pass','fail','守住','失守')+
 '<h3>過去 20 天成交量有增加嗎？</h3>'+period()+grid([['五天失守率','量增','量未增'],['按訊號日',ratio(v[1],v[0]),ratio(z[1],z[0])],['不重疊',ratio(v[3],v[2]),ratio(z[3],z[2])]])+note('例如前 20 天平均每天 3 萬張，最近 20 天超過 3 萬張就算量增。不重疊指等五天觀察完才記下一個訊號。')
 }
 function odds(){
 const a=g.grid[s.p][s.i],d=g.legacy.defs[s.j],b=g.legacy.stats[s.h][[2,0,1][s.p]][s.j]
 return '<h3>看到條件後，哪邊機率高？</h3>'+period()+pick('i','收盤後的觀察條件',g.grid[0].map((v,i)=>[i,v[0]]))+
 two(card('40 天內曾漲 15%',ratio(a[2],a[1])),card('40 天內曾跌 15%',ratio(a[3],a[1])))+
 grid([['不重複算同一波','曾大漲','曾大跌'],['間隔 40 天',ratio(a[6],a[5]),ratio(a[7],a[5])]])+
 note('符合且收盤突破時，五天內失守 '+ratio(a[9],a[8])+'。40 天和 5 天的可觀察筆數不同。')+
 '<details><summary>條件怎麼看？</summary>'+note('放量指今天至少是前 20 天平均的 1.5 倍。高處是當天最高四分之一。早盤指 09:00 到 09:14，價量強指這段上漲，且量達前 20 天同時段平均的 1.5 倍。尾盤從 13:00 算到收盤。跳空用開盤跟前一天收盤比。大盤強指高於 60 天均價，同業強指華航近五天收漲。量縮後放量指昨天為止 20 天均量低於再前 20 天，今天放量收漲。近 10 天落後指漲幅小於大盤。分 K 條件從 2023/06/20 算起。')+'</details>'+
 '<h3>五年研究 · 再比 37 種條件</h3>'+row('h',['隔天','10 天','40 天'])+pick('j','日線條件',g.legacy.defs.map(x=>[x.i,x.name]))+note(d.detail)+two(card('上漲達標',ratio(b[1],b[0])),card('下跌達標',ratio(b[2],b[0])))+note(['隔天收高或收低。','第 10 天收盤漲跌至少 5%。','40 天內盤中曾漲跌至少 15%。'][s.h]+'改從隔天開盤到期末收盤平均 '+sg(b[3])+'，未扣成本。')
 }
 function trade(){
 const x=T.runs.find(z=>z[0]===[s.id,s.b,s.e,s.p,s.k].join('-')),preset=['全期報酬','全期勝率','前段挑選','控制回撤']
 return '<h3>如果隔天才買，能賺多少？</h3>'+note('每次從 100 萬元開始，只持有這檔。各按鈕套用研究條件，不會送出訂單。')+'<div class="seg67">'+preset.map((v,i)=>button('preset',i,v)).join('')+'</div>'+period()+
 pick('id','今天符合',T.mode.map(i=>[i,T.names[i]]))+(s.id===13?note('早盤價量都強指前 15 分鐘收高於開盤，量達前 20 天同時段平均的 1.5 倍。等今天收盤確認，明天才模擬進場。'):s.id===33||s.id===34?note('最近 20 天的成交量和之前 20 天相比，收盤須高過前 20 天最高價。'):'')+pick('b','隔天買點',T.ent.map((n,i)=>[i,n]))+pick('e','賣出方式',T.ex.map((n,i)=>[i,n]))+
 '<div class="seg67">'+button('k',1,'一般成本')+button('k',2,'手續費和滑價加倍')+'</div>'+two(card('累積報酬',sg(x[4]),'大盤 '+sg(x[7])),card('最大回撤',f(x[5],2),'從最高資產往下跌'))+
 grid([['結清筆數','勝率','扣最大獲利'],[x[1]+' 筆',f(x[3]),sg(x[6])]])+note(day(T.range[s.p][0])+' 至 '+day(T.range[s.p][1])+'。同期間個股還原漲跌 '+sg(x[8])+'。扣最大獲利只扣除金額，不重跑。')+
 '<details><summary>怎麼模擬？</summary>'+note('全期報酬和勝率從至少 12 筆的組合事後選出。控制回撤再限回撤低於 15%。前段挑選只用 2024 年底前至少 10 筆，依報酬減回撤排序。所有組合最後 40 天停止發訊號。當天早盤上漲指 09:15 前收高於開盤，開高未滿 1% 包含平開與低開。成本含手續費、交易稅和雙邊滑價。跌 5% 看分 K，最快買進隔天才賣。防線是原箱頂，沒突破用訊號日最低價。固定日數從買日算，到期 13:20 賣。')+'</details>'
 }
 function draw(){
 root.innerHTML='<div class="brand67"><small>個股研究　／　五年日 K</small><h2>'+g.name+'</h2><small>2021/12/20 – 2026/12/18　·　歷史研究</small></div>'+row('tab',['看走勢','找特徵','查機率','試買賣'])+[chart,habits,odds,trade][s.tab]()+note('歷史樣本可能重疊，分 K 從 2023/05/23 開始。2026 年已看過，未經全新資料驗證。')
 }
 root.onclick=e=>{
 const b=e.target.closest('[data-a67]'),v=e.target.closest('[data-plot67]')
 if(b){let k=b.dataset.a67,n=+b.dataset.n67
 if(k==='preset'){[s.id,s.b,s.e]=n===3?[13,3,4]:T.focus[n];s.p=n===2?2:0;s.k=1}
 else{s[k]=n;if(k==='scale')s.at=n?3:20}
 draw()
 }else if(v){let rect=v.getBoundingClientRect(),m=s.scale?54:60;s.at=Math.max(0,Math.min(m,Math.round(((e.clientX-rect.left)/rect.width*328-34)*m/282)));update()}
 }
 function update(){const v=root.querySelector('.fig67'),u=document.createElement('div');u.innerHTML=chart();for(let k of ['svg','.cap67'])v.querySelector(k).replaceWith(u.querySelector(k));v.querySelector('input').value=s.at}
 root.oninput=e=>{if(e.target.hasAttribute('data-at67')){s.at=+e.target.value;update()}}
 root.onchange=e=>{if(e.target.dataset.s67){s[e.target.dataset.s67]=+e.target.value;draw()}}
 draw()
}

$('airLink67').onclick=()=>{show46=true;page('compare43');const btn=$('months46').querySelector('[data-tab49="18"]');if(btn&&!$('air68'))btn.click()}
let loaded46=null,opening46=false
function toggle46(val){
 show46=!!val
 $('months46').hidden=!show46
 $('duel43').hidden=show46
 for(const b of $('toggle46').children)b.setAttribute('aria-pressed',String(+b.dataset.view46===+show46))
 document.querySelector('#compare43 h1').textContent=show46?'個股與策略研究':'大漲還是假突破？'
}
$('toggle46').onclick=e=>{
 const b=e.target.closest('[data-view46]');if(!b)return
 toggle46(+b.dataset.view46);visit43()
}
async function open46(){
 const el=$('months46')
 if(!config.unlocked){el.innerHTML='<article class="m46card">請用原先開通的瀏覽器載入完整歷史資料，再看個股與策略研究。</article>';return}
 if(loaded46===config||opening46)return
 opening46=true
 el.innerHTML='<article class="m46card">正在讀取個股案例和策略結果…</article>'
 try{
 let data
 const cfg=config,expires=Date.now()+45000
 while(!data){
 if(config!==cfg)return
 if(Date.now()>expires)throw Error('timeout')
 if(!busy&&!pending.size){
 try{data=await api('monthly71',{});break}
 catch(e){if(!e.message.includes('處理中'))throw e}
 }
 await new Promise(resolve=>setTimeout(resolve,160))
 }
 if(config!==cfg)return
 if(!data?.rows?.CC||data.dates.length!==31)throw Error()
 const target=document.createElement('div');el.replaceChildren(target)
 months46(target,data);loaded46=config
 }catch{el.innerHTML='<article class="m46card">暫時無法載入，請用已開通的瀏覽器重試。<button id="again46">重試</button></article>';$('again46').onclick=open46}
 finally{opening46=false}
}
