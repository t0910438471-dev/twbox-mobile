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
const example='1101,1216,1301,2002,2303,2308,2317,2330,2412,2603,2881,2882,2891,2912,3711,6488,8299'
const home={mode:'all',span:60,codes:example.split(',')}
const daySlot=()=>{
 const a=new Date(Date.now()+8*3600000).toISOString(),t=a.slice(11,16)
 return a.slice(0,10)+'/'+['16:30','18:30','20:30'].filter(x=>x<=t).length
}
let worker,seq=0,pending=new Map(),loading=false,chosen,slot='',hasChanges=false
function startWorker(){
 worker=new Worker('./worker.js')
 worker.onmessage=e=>{
 const {status,id,error,value}=e.data
 if(status){$('progress').textContent=status;return}
 const item=pending.get(id);if(!item)return
 pending.delete(id)
 if(error)item.fail(Error(error));else item.done(value)
 }
 worker.onerror=e=>{for(const x of pending.values())x.fail(Error('引擎未載入，請重新整理或縮短資料範圍'));pending.clear()}
}
function api(route,p){
 return new Promise((done,fail)=>{
 const id=++seq
 pending.set(id,{done,fail})
 worker.postMessage({id,route,p})
 })
}
function download(value,name,type='application/json'){
 const url=URL.createObjectURL(new Blob([value],{type})),a=document.createElement('a')
 a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)
}
function openOptions(open){
 $('setupData').hidden=!open
 $('options').setAttribute('aria-expanded',String(open))
 $('options').textContent=open?'收起設定':'切換資料'
}
function selectMode(){
 for(const k of ['custom','all','pack'])$(k).hidden=k!==$('dataMode').value
}
function choose(opts){
 $('dataMode').value=opts.mode;$('span').value=String(opts.span||60)
 $('codesInput').value=opts.codes?.join(',')||example
 selectMode()
}
function fromForm(){
 const mode=$('dataMode').value
 return {mode,span:+$('span').value,codes:$('codesInput').value.trim().split(/[，,\s]+/).filter(Boolean),file:mode==='pack'?$('packFile').files[0]:undefined}
}
function warning(v){
 $('feed').textContent=({all:'上市櫃日線',custom:'自選股日線',pack:'私人研究包'})[v.mode]+'　'+v.count.toLocaleString()+' 檔'
 $('progress').textContent=iso(v.first)+' 至 '+iso(v.latest)+(v.mode==='pack'?'　·　含分 K':'　·　日線')
 $('warn').textContent=v.delay||(v.lag?'最新指數已發布，上市櫃日檔尚未齊備。採最近完整交易日。':v.mode==='custom'?'僅計入自選清單，請留意樣本偏差。':'')
}
async function load(opts,refresh=false,live=false,automatic=false){
 if(loading||pending.size)return
 loading=true
 const last=config
 $('progress').textContent='正在讀取本機快取…';$('warn').textContent=''
 $('stopLoad').hidden=false;$('loadData').disabled=true;$('live').disabled=true
 document.querySelector('main').inert=true
 try{
 const v=await api('init',{...opts,refresh})
 config=v;chosen={mode:opts.mode,span:opts.span,codes:opts.codes}
 try{localStorage.setItem('twbox-selection',JSON.stringify(chosen))}catch{}
 $('packFile').value='';warning(v);openOptions(false)
 if(!live&&!automatic||!last){
 tab='annual';onlyReady=false;$('search').value='';build();hasChanges=false
 }else{
 const f=$('form').elements
 f.to.max=iso(v.latest);f.from.max=iso(v.latest)
 if(live||+asNum(f.to.value)===last.latest)f.to.value=iso(v.latest)
 if(live){f.timing.value='0';f.old.value='false';tab='watch';onlyReady=false;$('search').value=''}
 }
 $('app').hidden=false
 if(!automatic||!last||v.latest!==last.latest){
 if(!live&&!automatic){r=settings=undefined;$('metrics').replaceChildren();$('table').replaceChildren();$('ledger').replaceChildren();$('balance').replaceChildren();$('paperView').hidden=true}
 await run()
 if(live&&r?.date===v.latest)$('tabTitle').scrollIntoView({block:'center'})
 }
 }catch(e){
 if(last)warning(last);else{$('feed').textContent='尚未載入行情';$('progress').textContent='可重試或改用自選股。已下載的完整日檔會保留。'}
 $('warn').textContent=e.message+(opts.mode==='pack'?'。請確認研究包及手機容量。':'。請檢查網路或稍後重試。')
 if(!automatic)openOptions(true)
 }finally{
 loading=false;slot=daySlot()
 $('stopLoad').hidden=true;$('loadData').disabled=false;$('live').disabled=!config
 document.querySelector('main').inert=false
 }
}
$('options').onclick=()=>openOptions($('setupData').hidden)
$('dataMode').onchange=selectMode
$('example').onclick=()=>$('codesInput').value=example
$('loadData').onclick=()=>load(fromForm(),true)
$('stopLoad').onclick=()=>{
 worker.terminate();pending.clear();loading=false;config=r=settings=undefined
 $('app').hidden=true;$('loadData').disabled=false;$('live').disabled=true;$('stopLoad').hidden=true
 $('feed').textContent='下載已中止';$('progress').textContent='重新載入會接續已儲存的完整日檔。'
 startWorker()
}
$('live').onclick=()=>load(chosen,true,true)
$('backup').onclick=async()=>{
 try{if(!config)throw Error('請先載入資料');download(JSON.stringify(await api('backup')),'TWBox-account-'+config.latest+'.json')}catch(e){$('saved').textContent=e.message}
}
$('restore').onchange=async e=>{
 try{
 const f=e.target.files[0];if(!f)return
 if(!config||f.size>4000000)throw Error('請先載入對應的資料範圍，並確認檔案大小')
 await api('restore',JSON.parse(await f.text()));tab='paper';await run();$('saved').textContent='已還原模擬帳戶'
 }catch(e){$('saved').textContent=e.message}finally{e.target.value=''}
}
$('export').onclick=()=>{
 if(!r)return
 download(JSON.stringify({format:'twbox-1',universe:chosen,...r}),'TWBox-'+r.date+'.json')
 $('msg').textContent='下載含模擬帳戶的 JSON，可在「檢視舊檔」開啟。'
}
$('csv').onclick=()=>{
 if(!r)return
 const k=tab==='paper'?'history':tab,rows=k==='history'?r.paper.history:r[k],cols=keys[k].split(' ')
 const quote=v=>'"'+(typeof v==='string'&&/^[=+\-@\t\r]/.test(v)?"'":'')+String(v??'').replaceAll('"','""')+'"'
 download('\ufeff'+[cols.map(j=>label[j]),...rows.map(x=>cols.map(j=>j==='side'?x[j]>0?'買':'賣':x[j]))].map(a=>a.map(quote).join(',')).join('\r\n'),'TWBox-'+k+'-'+r.date+'.csv','text/csv')
}
function checkTime(){
 if(!document.hidden&&!pending.size&&!loading&&config&&chosen.mode!=='pack'&&slot!==daySlot()&&!hasChanges)load(chosen,true,false,true)
}
function boot(){
 if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{})
 startWorker()
 let o=home
 try{o=JSON.parse(localStorage.getItem('twbox-selection'))||home}catch{}
 choose(o);load(o)
 $('form').addEventListener('input',()=>{hasChanges=true})
 document.addEventListener('visibilitychange',checkTime);setInterval(checkTime,60000)
}


function build(){
 fields=[]
 for(let id of ['account','filters','more','exit','costs'])$(id).innerHTML=''
 const add=(id,k,n,opts,min=0,step='any')=>{
 let value=config.init[k];const type=typeof value
 if(['fee','slip'].includes(k))value=+(100*value).toFixed(9)
 let a=document.createElement('label');a.textContent=n
 let el=document.createElement(opts?'select':'input');el.name=k
 if(opts){for(let [v,title] of Object.entries(opts))el.add(new Option(title,v))}
 else if(k==='from'||k==='to'){el.type='date';value=iso(value);el.min=iso(config.first);el.max=iso(config.latest)}
 else if(type==='number'){el.type='number';el.min=min;el.step=step;el.required=true}
 else{el.placeholder='留空為全部';a.className='full'}
 el.value=value;a.append(el);$(id).append(a)
 fields.push(()=>[k,type==='boolean'?el.value==='true':type==='number'?asNumber(k,el.value):el.value])
 }
 const asNumber=(k,v)=>['from','to'].includes(k)?asNum(v):['fee','slip'].includes(k)?Number(v)/100:Number(v)
 const nums=a=>Object.fromEntries(a.map(x=>[x,x]))
 add('account','from','起始日');add('account','to','結束日')
 add('account','capital','初始資金（元）',null,1,1);add('account','slots','持股上限',nums([1,3,5,10,15,20]))
 add('account','size','配置方式',{fixed:'固定張數',equal:'初始等額上限',auto:'淨值自動配張','risk0.5':'風險 0.5%','risk1':'風險 1%','risk2':'風險 2%'})
 add('account','lots','固定張數',null,1,1)
 add('filters','mode','交易方向',{long:'只做多',bull:'多頭做多',avoid:'多方避盤整',short:'只做空',bear:'空頭做空',both:'多空雙向',flat:'盤整空手',switch:'環境切換'})
 add('filters','short','空單處理',{false:'無券源不放空',true:'假設可借券'})
 add('filters','old','月箱定義',config.mode!=='pack'?{false:'三月箱型'}:{false:'三月箱型',true:'原始月箱'});add('filters','state','進場環境',names)
 add('filters','rank','優先排名',{score:'綜合評分',risk:'低風險優先',profit:'獲利潛力',amt:'成交金額'});add('filters','top','每日委託上限',nums([1,3,5,10,15,20]))
 add('filters','minVR','最低量比');add('filters','minRS','方向強度下限（%）',null,-999)
 add('more','maxWidth','箱寬上限（%）');add('more','minBreak','突破下限（%）')
 add('more','minScore','綜合分下限');add('more','maxRisk','風險分上限');add('more','codes','股票代號（逗號分隔）')
 add('exit','exit','出場方式',Object.fromEntries(config.exits.map(x=>[x,exitLabel(x)])))
 add('exit','timing','進出場時點',config.mode!=='pack'?{0:'次日開盤'}:{0:'次日開盤',5:'09:05 起',15:'09:15 起',1:'前 5 分確認'})
 add('exit','stop','停損 %（0 關閉）');add('exit','take','停利 %（0 關閉）')
 add('costs','fee','折後費率（%）');add('costs','slip','單邊滑價（%）')
 $('form').elements.namedItem('timing').onchange=e=>{if(+e.target.value){let a=$('form').elements;a.from.value=a.from.value<'2023-05-22'?'2023-05-22':a.from.value;a.to.value=a.to.value>'2026-12-18'?'2026-12-18':a.to.value}}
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
 return '<div class="scroll'+(k==='plan'?' planList':'')+'"><table><thead><tr>'+cols.map(j=>'<th>'+label[j]+'</th>').join('')+'</tr></thead><tbody>'+rows.map(x=>'<tr>'+cols.map(j=>'<td data-label="'+label[j]+'" class="'+(['ret','net','pnl','realized'].includes(j)?x[j]>=0?'up':'down':'')+'">'+cell(x,j)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
}
function show(){
 if(!r)return
 $('paperView').hidden=tab!=='paper';$('search').hidden=!['trades','open','watch','legs'].includes(tab)
 $('tabs').innerHTML=Object.keys(titles).map(k=>'<button data-tab="'+k+'" class="'+(k===tab?'on':'')+'">'+titles[k]+'</button>').join('')
 const nav=$('tabs'),active=nav.querySelector('.on');if(active&&nav.scrollWidth>nav.clientWidth)nav.scrollLeft=active.offsetLeft-nav.offsetLeft-(nav.clientWidth-active.offsetWidth)/2
 $('tabTitle').textContent=tab==='watch'?iso(r.date)+' 盤後 · 隔日觀察':tab==='paper'?'現股模擬帳戶':titles[tab]
 $('table').innerHTML=''
 if(tab==='paper'){
 const a=r.paper
 $('balance').innerHTML='<div class="planStats">'+[['模擬淨值',a.nav],['可用現金',a.available??a.cash-a.reserve],['已預留',a.reserve],['已實現損益',a.realized],['未實現損益',a.floating]].map(([k,v])=>'<div><small>'+k+'</small><strong>'+money(v)+'</strong></div>').join('')+'</div>'
 $('setup').hidden=a.history.length>0;$('paperCash').value=a.capital;$('cancel').hidden=a.history[a.history.length-1]?.status!=='待次日開盤'
 $('ledger').innerHTML='<h3>模擬持股</h3><p class="note">防守價採最近一次左右各兩根日 K 確認的低點。收盤跌破只提醒，不會自動賣出。</p>'+table('positions',a.positions)+'<h3>委託紀錄</h3>'+table('history',a.history.slice().reverse());return
 }
 let rows=r[tab].slice()
 if(!['watch','open'].includes(tab))rows.reverse()
 if(!$('search').hidden)rows=rows.filter(x=>String(x.code||x.id).includes($('search').value))
 if(tab==='watch'&&r.sizing&&onlyReady)rows=rows.filter(x=>x.qty>0)
 $('table').innerHTML=(tab==='watch'?watchPanel():'')+table(tab==='watch'&&r.sizing?'plan':tab,rows)
}
function plot(){
 if(!r)return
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
 $('cursor').textContent=iso(v.date)+'　策略 '+money(v.nav)+'　大盤 '+money(v.index)+'　相近曝險 '+money(v.mix)+'　回撤 '+pc(v.drawdown)
 canvas.onpointermove=e=>{cursor=Math.max(0,Math.min(rows.length-1,Math.round((e.offsetX-left)/(right-left)*(rows.length-1))));plot()}
 canvas.onpointerleave=()=>{cursor=-1;plot()}
}
async function run(e){
 e?.preventDefault();if(loading&&e)return;$('err').textContent='';$('go').disabled=true;$('msg').textContent='正在核算交易與淨值…'
 try{
 const opt=Object.fromEntries(fields.map(f=>f()))
 r=await api('simulate',opt);settings=opt;cursor=-1;hasChanges=false
 $('tag').textContent='資料截至 '+iso(r.latest);$('period').textContent=iso(r.summary.start)+' 至 '+iso(r.date)+'　·　'+names[r.state]+'收盤'
 const s=r.summary
 const cards=[['期末淨值（元）',money(s.nav)],['年化報酬',pc(s.cagr)],['最大回撤',pc(s.dd)],['獲利因子',num(s.pf)],['累計報酬',pc(s.ret)],['交易勝率',pc(s.win)],['平均資金曝險',pc(s.used)],['已平倉交易',money(s.n)+' 筆']]
 $('metrics').innerHTML=cards.map(([k,v])=>'<div><small>'+k+'</small><b>'+v+'</b></div>').join('')
 const notices=[]
 if(r.config.short)notices.push('假設可借券，未核實逐日券源。')
 else if(['short','bear','both','switch','flat'].includes(opt.mode))notices.push('缺少券源，已禁止所有空單。')
 if(!s.turn)notices.push('沒有成交，資金保留現金。')
 if(s.write)notices.push('含 '+s.write+' 筆長期缺價或下市全額沖銷。')
 if(config.mode==='pack'&&r.date>20261218)notices.push('已納入研究期後日線。僅涵蓋歷史股號，部分公司行動仍可能缺漏。')
 $('alert').innerHTML=notices.length?'<div class="banner">'+notices.join(' ')+'</div>':''
 $('info').textContent='大盤年化 '+pc(s.indexCagr)+'　相近曝險年化 '+pc(s.mixCagr)+'　最長連虧 '+s.maxStreak+' 筆　取消 '+s.skip+' 筆　延遲退出 '+s.delayed+' 次'
 $('paperMsg').textContent='';$('orderDate').value=iso(r.latest);$('orderDate').max=iso(r.latest)
 plot();show();$('msg').textContent=''
 }catch(err){$('err').textContent=err.message;$('msg').textContent='條件錯誤，保留上次結果。'}finally{$('go').disabled=false}
}
function watchPanel(){
 const p=r.sizing
 if(!p)return '<p class="note">歷史觀察名單只顯示當日訊號。按「最新盤後」可用現股模擬帳戶試算張數。</p>'
 const desc=[['模擬可用現金',money(p.available)],['可填單',p.count+' / '+r.watch.length+' 檔'],['試算預留',money(p.total)],['試算後可用',money(p.rest)]]
 return '<div class="planStats">'+desc.map(([k,v])=>'<div><small>'+k+'</small><strong>'+v+'</strong></div>').join('')+'</div>'+
 '<div class="row"><label><input type="checkbox" id="onlyReady" '+(onlyReady?'checked':'')+'>只看可填單</label><small>單檔上限 '+money(p.cap)+' 元　·　每日最多 '+r.config.top+' 筆</small></div>'+
 '<p class="note">依獨立模擬帳戶的淨值、持股與待成交單試算，按收盤價上浮 10% 加費用預留。點「帶入」只填寫模擬單，送出前不會鎖定現金。</p>'
}
let onlyReady=false
function fillTicket(code,lots,side){
 if(!r||!code||!(lots>0))return
 tab='paper';show()
 $('orderDate').value=iso(r.latest);$('code').value=code;$('lots').value=lots;$('side').value=String(side)
 $('paperMsg').textContent='已帶入 '+code+' '+(side>0?'買進':'賣出')+' '+lots+' 張，尚未送出。'
 $('ticket').scrollIntoView({block:'center'})
}
$('table').addEventListener('change',e=>{
 if(e.target.id==='onlyReady'){onlyReady=e.target.checked;show()}
})
$('table').addEventListener('click',e=>{
 const x=r?.watch.find(q=>q.code===e.target.dataset.buy)
 if(x?.qty>0)fillTicket(x.code,x.qty,1)
})
$('ledger').addEventListener('click',e=>{
 const p=r?.paper.positions.find(q=>q.id===e.target.dataset.sell)
 if(p)fillTicket(p.id,p.lots,-1)
})
async function submitPaper(action){
 const controls=['send','cancel','setCash']
 if(controls.some(id=>$(id).disabled))return
 controls.forEach(id=>$(id).disabled=true)
 $('paperMsg').textContent='正在核對現金與持股…'
 try{
 const updated=await api('paper',{action,id:$('code').value.trim(),lots:+$('lots').value,date:asNum($('orderDate').value),side:+$('side').value,capital:+$('paperCash').value,latest:r.latest})
 r.paper=updated
 if(r.sizing){
 try{
 const refresh=await api('simulate',settings)
 r.watch=refresh.watch;r.sizing=refresh.sizing;r.paper=refresh.paper
 }catch{
 r.sizing=null;r.watch=[];show();$('paperMsg').textContent='帳本已更新，請按「最新盤後」重新試算。';return
 }
 }
 show()
 $('paperMsg').textContent=action==='cancel'?'已撤回末筆模擬委託。':action==='start'?'已設定模擬本金。':'已記帳 · '+updated.history[updated.history.length-1].status
 }catch(e){$('paperMsg').textContent=e.message}
 finally{controls.forEach(id=>$(id).disabled=false)}
}

$('send').onclick=()=>submitPaper('order');$('cancel').onclick=()=>submitPaper('cancel');$('setCash').onclick=()=>submitPaper('start')
$('tabs').onclick=e=>{if(e.target.dataset.tab){tab=e.target.dataset.tab;$('search').value='';show()}}
$('search').oninput=show;$('show').onclick=()=>$('form').classList.toggle('expanded')
$('reset').onclick=()=>{tab='annual';build();run()};$('form').onsubmit=run;window.onresize=plot
boot()
