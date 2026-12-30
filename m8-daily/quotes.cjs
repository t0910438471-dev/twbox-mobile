'use strict'
// 僅取公開指定日報。無帳戶、無持久化、無環境變數或外部套件。Node.js 20+。
const clock=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date()).replace(/\D/g,'')
const today=()=>Number(clock().slice(0,8))
const closed2027=new Set([101,202,203,204,205,206,207,208,209,210,228,301,404,405,406,430,501,609,915,928,1010,1011,1025,1224,1225,1231])
const check=x=>{if(!x)throw new Error('官方報表未齊備')}
const day=x=>{
 const v=String(x).replace(/\D/g,'')
 return v.length===7?Number(v)+19110000:v.length===8?Number(v):0
}
function validDate(d){
 if(!Number.isInteger(d)||!/^20\d{6}$/.test(String(d)))return false
 const t=new Date(Date.UTC(Math.trunc(d/10000),Math.trunc(d/100)%100-1,d%100))
 return day(t.toISOString().slice(0,10))===d
}
function move(d,n){
 check(validDate(d)&&(n===1||n===-1))
 const t=new Date(Date.UTC(Math.trunc(d/10000),Math.trunc(d/100)%100-1,d%100))
 do{t.setUTCDate(t.getUTCDate()+n)}
 while([0,6].includes(t.getUTCDay())||(t.getUTCFullYear()===2027&&closed2027.has((t.getUTCMonth()+1)*100+t.getUTCDate())))
 return day(t.toISOString().slice(0,10))
}
const next=d=>move(d,1),prior=d=>move(d,-1)
function number(x){
 const s=String(x).trim()
 check(/^[+\-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(s))
 const value=Number(s.replaceAll(',',''))
 check(Number.isFinite(value));return value
}
function cents(x){
 const v=number(x)*100,n=Math.round(v)
 check(Number.isSafeInteger(n)&&Math.abs(v-n)<1e-5)
 return n
}
function distance(a,b){
 const sign=String(a).replace(/<[^>]*>/g,'').trim()
 if(sign==='X'||sign==='除權'||sign==='除息'||sign==='除權息')return null
 const v=cents(b)
 check(v>=0&&(['+','-'].includes(sign)||(!sign&&v===0)))
 return sign==='-'?-v:v
}
const pct=(close,delta)=>{
 if(delta===null)return null
 check(close-delta>0)
 return +((100*delta)/(close-delta)).toFixed(6)
}
async function source(url){
 const id=new URL(url).pathname.split('/').at(-1)
 const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
 for(let i=0;i<3;i++){
  let reason='連線失敗'
  try{
   const r=await fetch(url,{signal:AbortSignal.timeout(19000),redirect:'error',headers:{Accept:'application/json'}})
   reason=r.ok?'非預期格式':'HTTP '+r.status;check(r.ok)
   const j=await r.json()
   if(j&&typeof j.stat==='string')return j
  }catch{}
  if(process.env.GITHUB_ACTIONS==='true'){console.error(id+' 第 '+(i+1)+' 次 '+reason);if(i<2)await delay(i===0?2600:6100)}
 }
 throw Error('來源未完成')
}
function parse(d,tw,ot,summary){
 for(const j of [tw,ot,summary])check(String(j.stat).toLowerCase()==='ok'&&day(j.date)===d)
 const table=tw.tables.find(t=>t.title?.includes('每日收盤行情'))
 const totals=tw.tables.find(t=>t.title?.includes('漲跌證券數合計'))
 const other=ot.tables.find(t=>t.title?.includes('上櫃股票行情'))
 check(table.notes.some(t=>t.includes('含一般、零股、盤後定價')))
 check(table.fields[0]==='證券代號'&&table.fields[2]==='成交股數'&&table.fields[5]==='開盤價'&&table.fields[8]==='收盤價')
 check(other.fields[2]==='收盤'&&other.fields[4]==='開盤'&&other.fields[8]==='成交股數')
 check(day(other.date)===d&&number(other.totalCount)===other.data.length)
 const indexRow=tw.tables[0].data.find(r=>r[0]==='發行量加權股價指數')
 const idx=cents(indexRow[1]),move=distance(indexRow[2],indexRow[3])
 check(idx>0&&move!==null&&idx-move>0)
 const benchmark=summary.data.filter(r=>day(r[0])===d)
 check(benchmark.length===1&&cents(benchmark[0][4])===idx&&cents(benchmark[0][5])===move)
 const list=[],seen=new Set(),n={TW:0,OTC:0},valid={TW:0,OTC:0}
 for(const market of ['TW','OTC']){
  const a=market==='TW'
  for(const r of (a?table:other).data){
   const s=String(r[0]).trim(),name=String(r[1]??'').trim()
   if(!/^[1-9]\d{3}$/.test(s)||(a&&name.endsWith('-DR')))continue
   check(!seen.has(s)&&name&&!/[<>\x00-\x1f]/.test(name))
   seen.add(s);n[market]++
   const prices=a?r.slice(5,9):[r[4],r[5],r[6],r[2]]
   const v=number(a?r[2]:r[8])
   check(prices.length===4&&Number.isSafeInteger(v)&&v>=0)
   if(prices.every(p=>String(p).trim()===(a?'--':'---')))continue
   const [O,H,L,C]=prices.map(cents)
   check(v>0&&L>0&&L<=Math.min(O,C)&&H>=Math.max(O,C))
   const delta=a?distance(r[9],r[10]):/^(除權息|除權|除息|---|X)$/.test(String(r[3]).trim())?null:cents(r[3])
   list.push({s,name,c:C/100,o:O/100,h:H/100,l:L/100,v,market,change:pct(C,delta)})
   valid[market]++
  }
 }
 // 加總上漲、下跌、平盤、無成交、無比價五類。上櫃依整張官方表筆數核對。
 const col=totals.fields.indexOf('股票')
 check(col>=0&&totals.data.length===5)
 const expected=totals.data.reduce((acc,row)=>acc+number(String(row[col]).split('(')[0]),0)
 check(expected===n.TW&&n.TW>=900&&n.OTC>=750&&seen.size>=1700)
 check(valid.TW>=800&&valid.OTC>=650&&list.length>1500)
 return {date:d,index:idx/100,previousIndex:(idx-move)/100,list}
}
// 以交易日報確認連續性。月初另讀前一交易日的月報，禁止將缺報當成休市。
async function finish(q,summary,ex,base){
 const d=q.date,prev=prior(d),rows=summary.data
 const at=rows.findIndex(r=>day(r[0])===d)
 check(at>=0&&rows.every((r,i)=>!i||day(r[0])>day(rows[i-1][0])))
 let previous=rows[at-1]
 if(!previous){
  check(Math.trunc(prev/100)!==Math.trunc(d/100))
  const s=await source(base+'FMTQIK?date='+prev+'&response=json')
  check(String(s.stat).toLowerCase()==='ok'&&day(s.date)===prev)
  previous=s.data.at(-1)
 }
 check(day(previous[0])===prev&&cents(previous[4])===cents(q.previousIndex))
 q.previousDate=prev
 // 上市除權息參考價除以前收。無法取得或核對原始表格時不發布。
 const none=/沒有符合條件|查無資料/.test(ex.stat||'')
 check(none&&!ex.data?.length||String(ex.stat).toLowerCase()==='ok'&&Array.isArray(ex.data))
 const adjustments=new Map()
 for(const r of ex.data||[]){
  check(day(r[0])===d)
  const s=String(r[1]).trim()
  if(!/^[1-9]\d{3}$/.test(s))continue
  const before=number(r[3]),reference=number(r[4])
  check(before>0&&reference>0&&!adjustments.has(s))
  adjustments.set(s,{factor:reference/before,factorBase:before})
 }
 for(const item of q.list){
  item.factor=1
  if(item.market==='TW'&&adjustments.has(item.s))Object.assign(item,adjustments.get(item.s))
 }
 return q
}
async function quotes(target=today()){
 try{
  check(Number.isInteger(target)&&/^20\d{6}$/.test(String(target)))
  const date=String(target).replace(/(....)(..)(..)/,'$1-$2-$3'),t=new Date(date+'T00:00:00Z')
  if(t.toISOString().slice(0,10)!==date||[0,6].includes(t.getUTCDay()))return null
  if(date.startsWith('2027-')&&closed2027.has(target%10000))return null
  const now=clock()
  if(target>+now.slice(0,8)||target===+now.slice(0,8)&&+now.slice(8)<1330)return null
  const base='https://www.twse.com.tw/rwd/zh/afterTrading/'
  const urls=[base+'MI_INDEX?date='+target+'&type=ALLBUT0999&response=json',
   'https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date='+encodeURIComponent(date.replaceAll('-','/'))+'&id=&response=json',
   base+'FMTQIK?date='+target+'&response=json']
  urls.push('https://www.twse.com.tw/rwd/zh/exRight/TWT49U?startDate='+target+'&endDate='+target+'&response=json')
  const [tw,ot]=await Promise.all(urls.slice(0,2).map(source))
  const summary=await source(urls[2]),ex=await source(urls[3])
  if(process.env.GITHUB_ACTIONS==='true')console.error('日報日期 '+[tw,ot,summary].map(x=>day(x.date)).join('/')+'，除權息表 '+(ex.data?.length??0)+' 筆')
  const result=await finish(parse(target,tw,ot,summary),summary,ex,base)
  if(process.env.GITHUB_ACTIONS==='true')console.error('校對通過 '+target+'，共 '+result.list.length+' 檔')
  return result
 }catch(e){if(process.env.GITHUB_ACTIONS==='true')console.error('行情檢查未通過 '+target+'（步驟 '+(e.stack?.match(/at (?:parse|finish|source|quotes) .*quotes.cjs:(\d+)/)?.[1]||'待核對')+'）');return null}
}
module.exports=Object.assign(quotes,{quotes,next,prior,validDate})

