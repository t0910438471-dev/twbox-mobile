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

let invite=location.hash.startsWith('#open=')?location.hash.slice(6):''
if(location.hash)history.replaceState(null,'',location.pathname)
let current='home',worker,seq=0,ready=false,busy=false,plan,chosen,unlocked=false,refreshAt=Date.now(),draft={},dirty=false
const now=()=>new Date(Date.now()+8*3600000).toISOString()
const icons={scan:'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M16 16l7 7',deal:'M3 7h18l-5-5M21 17H3l5 5',stock:'M4 21V12h2v9zM11 21V6h2v15zM18 21V2h2v19z',home:'M3 10 12 2l9 8v10h-6v-7H9v7H3Z',watch:'M2 14l4-9h3l2 10m11-1-4-9h-3l-2 10m-3-3h4M6 20a4.5 4.5 0 1 1 .1 0m12 0a4.5 4.5 0 1 1 .1 0',trial:'M3 21v-8h3v8zM11 21V8h3v13zM19 21V3h3v18z',account:'M12 12a4.6 4.6 0 1 1 .01 0M3 21v-2c0-6 18-6 18 0v2Z'}
for(const e of document.querySelectorAll('nav button,.symbol'))e.insertAdjacentHTML('afterbegin','<svg aria-hidden="true" viewBox="0 0 25 25"><path d="'+icons[e.dataset.page||e.dataset.icon]+'"/></svg>')
const message=(k,v)=>$(k).textContent=v
const form=$('calc'),el=k=>form.elements.namedItem(k),list=['home','scan','stock','deal','trial','watch','account','help']
const fmt=(x)=>money(Math.abs(x))+' 元',metric=(label,v)=>'<div class="metric"><small>'+label+'</small><b>'+v+'</b></div>'
const helpText={all:'公開上市櫃日線',custom:'自選清單',pack:'完整研究資料'}
const home={mode:'all',span:60,codes:['1101','2330','6488']}
let pending=new Map()
function create(){
 worker?.terminate()
 worker=new Worker('./worker.js?v=776')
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
 busy=v;for(const id of ['scan','stock','deal'])$(id).inert=busy||!ready;form.inert=v||!ready;$('ticket').inert=v||!ready;$('initial').inert=v||!ready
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
 disable(true);message('status','正在核對最近的交易日…')
 try{
 const access=await api('unlock',{code:invite||undefined})
 if(invite){o={...home,mode:'pack'};invite=''}
 unlocked=access.ready
 if(!o)o=unlocked?{...home,mode:'pack'}:home
 if(unlocked&&o.mode==='pack')try{localStorage.setItem('twbox-selection',JSON.stringify(o))}catch{}
 if(!unlocked&&o.mode==='pack'&&!localStorage.getItem('twbox-selection'))throw Error('請先用你的專屬連結開通完整歷史。')
 const old=chosen&&JSON.stringify(o)===JSON.stringify(chosen)
 const v=await api('init',{...o,refresh})
 config=v;chosen=o;ready=true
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
 message('source',helpText[v.mode]+'，共 '+money(v.count)+' 檔。日線從 '+iso(v.first)+' 到 '+iso(v.latest)+'。'+(v.mode==='pack'?'分 K 可試算 2023-05-22 至 '+iso(v.minuteLast)+'。只保留試算時點，沒有完整的每分鐘走勢。':'用你的專屬連結開通後，就可以用分 K 試算。'))
 message('syncState',v.cloud?'雲端已檢查到 '+iso(v.cloud)+'。'+(v.delay||''):(v.delay||'以頁面顯示的日期為準。'))
 $('orderDate').max=$('orderDate').value=iso(v.latest);$('orderDate').min=iso(v.first)
 await observe();await refreshTools(!old)
 message('status',v.delay||(v.lag?'最新交易日還沒收齊，先看 '+iso(v.latest)+' 的資料。':''))
 refreshAt=Date.now()
 }catch(e){
 message('status',e.message.includes('研究檔')?'請先用專屬連結開通完整歷史。':e.message.includes('fetch')||e.message.includes('Load failed')?'連線中斷，可按重試接續下載。':e.message)
 const retry=document.createElement('button');retry.textContent='重試';retry.onclick=()=>load(o,true);$('status').append(retry)
 const lite=document.createElement('button');lite.textContent='用公開日線';lite.onclick=()=>{invite='';load(home)};$('status').append(lite)
 }finally{disable(false)}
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
 $('holdings').innerHTML=a.positions.map(x=>'<div><b>'+esc(x.id)+' '+esc(x.name)+'　'+x.lots+' 張</b><p>'+iso(x.mark)+' 最近價格 '+num(x.price)+' 元，估計'+(x.pnl>=0?'賺 ':'賠 ')+fmt(x.pnl)+'（'+signed(100*x.pnl/x.cost,'%')+'）。'+(x.line?'可留意最近的低點 '+num(x.line)+' 元。':'')+esc(x.signal)+'</p><button data-stock="'+x.id+'">看圖</button> '+(!['待賣出','報價中斷'].includes(x.signal)?'<button data-sell="'+x.id+'">練習賣出</button>':'')+'</div>').join('')||'<p>目前沒有股票。先去看看哪些股票符合條件。</p><button data-page="watch">去看名單</button>'
 $('history').innerHTML=a.history.slice().reverse().map(x=>'<div><b>'+x.id+(x.atClose?' 收盤練習':'')+'　'+(x.side===1?'買進':'賣出')+' '+x.lots+' 張</b>　'+esc(x.status)+'<small>'+iso(x.date)+' 決定'+(x.fill?'，'+iso(x.fill)+' 每股 '+num(x.price)+' 元成交':x.reserve?'，預留 '+fmt(x.reserve):'')+'</small></div>').join('')||'<p>送出練習單後，會在這裡看到結果。</p>'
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
 create();page('home');let prev=null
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
 await notifications(false)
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
 $('matches').innerHTML=x.rows.map(z=>'<article class="card pick"><div class="row"><h2>'+esc(z.name)+' '+z.id+'</h2><b>'+price(z.price)+' 元</b></div><small>'+iso(z.date)+' 收盤</small><p>突破前高 '+price(z.upper)+' 元，成交量是平常的 '+num(z.vr,1)+' 倍。近 20 天比大盤'+(z.rs>=0?'多漲':'少漲')+num(Math.abs(z.rs),1)+' 個百分點。</p><div class="pair"><button data-graph="'+z.id+'" data-on="'+z.date+'">看當時走勢</button><button data-trade="'+z.id+'" data-on="'+z.date+'" class="primary">模擬買入</button></div></article>').join('')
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


boot()
