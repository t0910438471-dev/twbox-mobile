// M8.29.4 自訂條件選股。資料和自訂條件都留在此裝置。
;(()=>{
'use strict'
const titles=['現實面','技術面','指標面','綜合']
const catalog=[
 ['market','上市櫃',0],['price','收盤價',1,10,'元'],['volume','成交量',1,1000,'張'],['change','漲跌幅',1,0,'%'],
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
 const day=String(date).replace(/(....)(..)(..)/,'$1/$2/$3')
 dlg.id='m8Screen';dlg.setAttribute('aria-label','條件選股')
 dlg.innerHTML='<header><div><small>M8　/　'+day+'</small><h2>條件選股</h2></div><button data-act="close" aria-label="關閉選股">×</button></header>'+
 '<div class="sfBody"><section class="sfEdit"><div class="sfBar">'+['放量突破','加相對強度','再加多頭排列'].map((x,i)=>'<button data-preset="'+i+'">'+x+'</button>').join('')+'</div>'+
 '<nav>'+titles.map((x,i)=>'<button data-cat="'+i+'">'+x+'</button>').join('')+'</nav><div id="sfLogic"></div><div id="sfRules"></div>'+
 '<div class="sfBottom"><button data-act="clear">清空條件</button><button data-act="save">儲存在本機</button><small id="sfMsg" role="status"></small></div></section>'+
 '<section id="sfPane"><div class="sfBottom"><strong id="sfCount" aria-live="polite"></strong><select aria-label="結果排序" id="sfSort"><option value="vol">量比高至低</option><option value="change">漲幅高至低</option><option value="volume">成交量高至低</option><option value="s">股票代號</option></select></div><div id="sfSummary"></div><div id="sfResults"></div></section></div>'+
 '<footer><button data-act="view"></button><button data-act="edit">調整條件 ↑</button></footer>'
 document.body.append(dlg)
 const $=s=>dlg.querySelector(s),each=(s,f)=>dlg.querySelectorAll(s).forEach(f)
 const one=()=>cfg.groups[at]
 const groupLabel=i=>String.fromCharCode(65+i)
 const logic=(id,v,a,b)=>'<select data-logic="'+id+'" aria-label="'+(id==='cfg'?'組間關係':'組內條件')+'"><option value="y" '+(v?'selected':'')+'>'+a+'</option><option value="n" '+(!v?'selected':'')+'>'+b+'</option></select>'
 const numBox=(t,field,title)=>'<input type="number" step="any" inputmode="decimal" aria-label="'+title+'" data-key="'+field+'" value="'+esc(t[field])+'">'
 function rule([id,name,,v,unit]){
  const t=one().items.find(t=>t.id===id)
  let edit=''
  if(t)edit=id==='market'?'<select data-key="v" aria-label="市場"><option value="TW" '+(t.v==='TW'?'selected':'')+'>上市</option><option value="OTC" '+(t.v==='OTC'?'selected':'')+'>上櫃</option></select>':
  v===undefined?'':id==='rsi'?numBox(t,'v','RSI 下限')+' 至 '+numBox(t,'max','RSI 上限'):
  '<select data-key="op" aria-label="'+name+'比較方式"><option value="ge" '+(t.op==='ge'?'selected':'')+'>≥</option><option value="le" '+(t.op==='le'?'selected':'')+'>≤</option></select>'+numBox(t,'v',name+'門檻')+unit
  return '<div class="sfRule" data-id="'+id+'"><label><input type="checkbox" '+(t?'checked':'')+'>'+name+'</label>'+(edit?'<div>'+edit+'</div>':'')+'</div>'
 }
 function draw(){
  each('[data-cat]',b=>b.setAttribute('aria-pressed',String(+b.dataset.cat===cat)))
  $('#sfLogic').innerHTML='<div class="sfBottom">'+cfg.groups.map((g,i)=>'<button data-group="'+i+'" aria-pressed="'+(i===at)+'">'+groupLabel(i)+' · '+g.items.length+'</button>').join('')+
  (cfg.groups.length<8?'<button data-act="add">＋ 群組</button>':'')+(cfg.groups.length>1?'<button data-act="del">移除 '+groupLabel(at)+'</button>':'')+'</div><div class="sfBottom">'+logic('group',one().all,'組內全部符合','組內任一符合')+(cfg.groups.length>1?logic('cfg',cfg.all,'每組都符合','任一組符合'):'')+'</div>'
  $('#sfRules').innerHTML=catalog.filter(r=>cat===3||r[2]===cat).map(rule).join('')+
   (cat===0?'<p>營收、財報、法人與重大訊息尚無同日可用資料。</p>':'')
  results()
 }
 function valid(){return cfg.groups.every(g=>g.items.every(t=>t.id==='market'||amount(t.v)&&(t.id!=='rsi'||amount(t.max)&&+t.v>=0&&+t.max<=100&&+t.v<=+t.max)))}
 function results(){
  const items=cfg.groups.flatMap(g=>g.items)
  const stale=window.M8Tech.picksDay()!==date
  const notice=!data?'需在已配對的 M8 裝置使用兩市資料':stale?'已換交易日，請關閉後重新同步':!rows.length?'等待兩市盤後資料與掃描完成':!items.length?'請勾選條件':!valid()?'請補齊數值並檢查上下限':''
  let missing=0
  const yes=notice?[]:rows.filter(q=>{const ok=match(q,cfg);if(ok===null)missing++;return ok===true})
  yes.sort((a,b)=>sort==='s'?a.s.localeCompare(b.s):(b[sort]??-Infinity)-(a[sort]??-Infinity)||a.s.localeCompare(b.s))
  const unknown=!!rows.length&&missing===rows.length
  const count=notice?'條件預覽':unknown?'資料不足':'符合 '+n(yes.length,0)+' 檔'
  $('#sfCount').textContent=count
  $('[data-act="view"]').textContent=notice||unknown?'查看狀態 ↓':'查看 '+n(yes.length,0)+' 檔 ↓'
  const text=cfg.groups.map((g,i)=>g.items.length?groupLabel(i)+'（'+g.items.map(label).join(g.all?' 且 ':' 或 ')+'）':'').filter(Boolean).join(cfg.all?' 且 ':' 或 ')
  $('#sfSummary').textContent=(text||'尚未設定條件')+(notice?'':' · 共 '+n(rows.length,0)+' 檔'+(missing?'，缺資料 '+n(missing,0)+' 檔':''))
  $('#sfResults').innerHTML=notice?'<p>'+notice+'</p>'+(!data&&link?'<button data-act="link">連結本機分析</button>':''):
    !yes.length?'<p>'+(missing===rows.length?'此條件資料不足':'沒有符合全部設定的個股')+'</p>':
    yes.slice(0,limit).map(q=>'<button class="sfHit" data-stock="'+esc(q.s)+'"><span><b>'+esc(q.name)+'</b> '+esc(q.s)+'<small>'+esc([...new Set(items.filter(t=>test(q,t)).map(t=>rules.get(t.id)[1]))].slice(0,3).join(' · '))+'</small></span><span class="'+(q.change>0?'techRise':q.change<0?'techFall':'')+'"><b>'+n(q.price)+'</b><small>'+(q.change>0?'+':'')+n(q.change)+'%</small></span><span>›</span></button>').join('')+
    (yes.length>limit?'<button data-act="more">更多結果</button>':'')
 }
 const timer=setInterval(()=>{if(window.M8Tech.picksDay()!==date){clearInterval(timer);results()}},3000)
 dlg.oninput=e=>{
  const b=e.target,row=b.closest('[data-id]'),id=row?.dataset.id
  $('#sfMsg').textContent='';limit=24
  if(b.id==='sfSort')sort=b.value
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
  if(stock){if(date!==window.M8Tech.picksDay())return results();active=stock;dlg.close();return}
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
  clearInterval(timer)
  last=cfg;dlg.remove();onClose?.()
  if(active==='link')link?.()
  else if(active)onStock(active)
 }
 draw();dlg.showModal()
 return dlg
}
window.M8Screen=Object.freeze({open})
})()
