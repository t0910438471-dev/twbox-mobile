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
const icons={home:'M3 10 12 2l9 8v10h-6v-7H9v7H3Z',watch:'M2 14l4-9h3l2 10m11-1-4-9h-3l-2 10m-3-3h4M6 20a4.5 4.5 0 1 1 .1 0m12 0a4.5 4.5 0 1 1 .1 0',trial:'M3 21v-8h3v8zM11 21V8h3v13zM19 21V3h3v18z',account:'M12 12a4.6 4.6 0 1 1 .01 0M3 21v-2c0-6 18-6 18 0v2Z'}
for(const e of document.querySelectorAll('nav button,.symbol'))e.insertAdjacentHTML('afterbegin','<svg aria-hidden="true" viewBox="0 0 25 25"><path d="'+icons[e.dataset.page||e.dataset.icon]+'"/></svg>')
const message=(k,v)=>$(k).textContent=v
const form=$('calc'),el=k=>form.elements.namedItem(k),list=['home','trial','watch','account','help']
const fmt=(x)=>money(Math.abs(x))+' 元',metric=(label,v)=>'<div class="metric"><small>'+label+'</small><b>'+v+'</b></div>'
const helpText={all:'公開上市櫃日線',custom:'自選清單',pack:'完整研究資料'}
const home={mode:'all',span:60,codes:['1101','2330','6488']}
let pending=new Map()
function create(){
 worker?.terminate()
 worker=new Worker('./worker.js?v=775')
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
 busy=v;form.inert=v||!ready;$('ticket').inert=v||!ready;$('initial').inert=v||!ready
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
 await observe()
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
$('holdings').onclick=e=>{const x=plan?.paper.positions.find(x=>x.id===e.target.dataset.sell);if(x)ticket(x.id,x.lots,-1)}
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
 $('holdings').innerHTML=a.positions.map(x=>'<div><b>'+esc(x.id)+' '+esc(x.name)+'　'+x.lots+' 張</b><p>最近價格 '+num(x.price)+' 元，估計'+(x.pnl>=0?'賺 ':'賠 ')+fmt(x.pnl)+'。'+(x.line?'可留意最近的低點 '+num(x.line)+' 元。':'')+esc(x.signal)+'</p>'+(!['待賣出','報價中斷'].includes(x.signal)?'<button data-sell="'+x.id+'">練習賣出</button>':'')+'</div>').join('')||'<p>目前沒有股票。先去看看哪些股票符合條件。</p><button data-page="watch">去看名單</button>'
 $('history').innerHTML=a.history.slice().reverse().map(x=>'<div><b>'+x.id+'　'+(x.side===1?'買進':'賣出')+' '+x.lots+' 張</b>　'+esc(x.status)+'<small>'+iso(x.date)+' 決定'+(x.fill?'，'+iso(x.fill)+' 每股 '+num(x.price)+' 元成交':x.reserve?'，預留 '+fmt(x.reserve):'')+'</small></div>').join('')||'<p>送出練習單後，會在這裡看到結果。</p>'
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
 const check=()=>{if(ready&&!busy&&!document.hidden&&current==='home'&&Date.now()-refreshAt>1800000)load(chosen,true)}
 document.addEventListener('visibilitychange',check);setInterval(check,120000)
 window.onresize=plot;$('plot').parentElement.ontoggle=plot
}
boot()

