'use strict'
// Public end-of-day quotes only. No broker endpoints, credentials or uploads.
const fs=require('fs'),z=require('zlib'),assert=require('node:assert/strict'),{setTimeout:sleep}=require('node:timers/promises')
process.chdir(__dirname)
const tw='https://www.twse.com.tw/rwd/zh/',otc='https://www.tpex.org.tw/www/zh-tw/'
const iso=d=>d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6),sl=d=>iso(d).replaceAll('-','%2F')
function roc(str){const a=str.match(/\d+/g).map(Number);return String((a[0]+1911)*10000+a[1]*100+a[2])}
const num=x=>Number(String(x).replaceAll(',','').trim())
const now=()=>new Date(Date.now()+8*3600000).toISOString()
const day=()=>now().slice(0,10).replaceAll('-','')
const cutoff=()=>new Date(Date.now()+(8-16.5)*3600000).toISOString().slice(0,10).replaceAll('-','')
async function readUrl(url){
 let err
 for(let i=0;i<2;i++)try{
 const res=await fetch(url,{signal:AbortSignal.timeout(18000),redirect:'error'})
 if(!res.ok)throw Error('HTTP '+res.status)
 return await res.json()
 }catch(e){err=e;if(!i)await sleep(1800)}
 throw Error('官方資料讀取失敗 '+err.message+' '+(err.cause?.code||''))
}
function validate(d,bar,twData,otcData,act1,act2){
 const list={},flags=[],actions=[],counts=[]
 const indexValue=twData.tables?.flatMap(t=>t.data||[]).find(a=>a[0]==='發行量加權股價指數')
 assert(indexValue&&num(indexValue[1])===bar.close,'加權指數收盤不符')
 for(const [i,source] of [twData,otcData].entries()){
 const t=source.tables?.find(x=>x.fields?.[0]===(i?'代號':'證券代號')&&x.data.length>700)
 assert(source.date===d&&t&&t.fields[i?2:8].startsWith('收盤')&&t.fields[i?8:2]==='成交股數','交易所日期或格式不符')
 let n=0
 for(const a of t.data){
 const id=a[0]
 if(!/^[1-9]\d{3}$/.test(id)||id.startsWith('91'))continue
 const q=(i?[4,5,6,2]:[5,6,7,8]).map(k=>Math.round(num(a[k])*100)),vol=num(a[i?8:2])
 if(!q.every(y=>y>0)||!(vol>0))continue
 assert(!list[id]&&Number.isSafeInteger(vol)&&q[1]>=Math.max(q[0],q[3])&&q[2]<=Math.min(q[0],q[3]),'價量欄位異常 '+id)
 list[id]={q,vol,name:String(a[1]).trim(),market:i?'OTC':'TW'}
 if(!i&&a[9].includes('X'))flags.push(id)
 n++
 }
 assert(n>700,'有效股票數不足');counts.push(n)
 }
 for(let t of [act1,act2.tables?.[0]||act2]){
 if(!t.data?.length){assert(/查無|沒有符合|無符合|很抱歉|no data|^ok$/i.test(t.stat||act2.stat||''),'除權息查詢回應異常');continue}
 assert(t.fields[4].includes('參考價'),'調整欄位不符')
 for(const row of t.data){
 const id=String(row[1]).trim()
 if(!list[id]||roc(row[0])!==d)continue
 const ratio=num(row[4])/num(row[3])
 assert(Number.isFinite(ratio)&&ratio>0&&!list[id].ratio)
 list[id].ratio=ratio;actions.push(id)
 }
 }
 return {d:iso(d),index:[bar],list,source:'TWSE+TPEx',stats:{matched:counts[0]+counts[1],tw:counts[0],otc:counts[1],actions,otherFlags:flags.filter(x=>!actions.includes(x))}}
}
function calendar(data){
 assert(data.fields?.[4]==='收盤指數'&&data.data?.length,'無完整指數交易日曆')
 return data.data.map(row=>{
 const d=roc(row[0]),[open,high,low,close]=row.slice(1,5).map(num)
 assert(low>0&&low<=Math.min(open,close)&&high>=Math.max(open,close))
 return {date:iso(d),open,high,low,close}
 })
}
const pretty=d=>iso(String(d)),keyDate=d=>String(+d-19110000),ok=assert,cache=async()=>null
async function get(url,_,optional){const r=await fetch(url,{signal:AbortSignal.timeout(20000)});if(optional&&r.status===404)return null;assert(r.ok);return r.text()}
const valid=(o,h,l,c,v)=>l>0&&l<=Math.min(o,c)&&h>=Math.max(o,c)&&v>0&&[o,h,l,c,v].every(Number.isFinite)
const archive='https://raw.githubusercontent.com/joy40217/TWSE-daily/main/data/'
async function oneDay(d){
 const key='all:'+d,prev=await cache(key)
 if(prev)return prev
 const date=pretty(d),path=folder=>archive+folder+'/'+date.slice(0,4)+'/'+date+'.csv'
 const [a,b]=await Promise.all(['stock_day_all','tpex_stock_day_all'].map(k=>get(path(k),false,true)))
 if(!a||!b)return null
 const rows=[],seen=new Set()
 for(const csv of [a,b]){
 ok(csv.trim().startsWith('Date,Code,Name,TradeVolume,TradeValue,OpeningPrice,HighestPrice,LowestPrice,ClosingPrice'),'公開日檔欄位異動')
 let count=0
 for(const line of csv.split('\n').slice(1)){
 if(!line.trim())continue
 const x=line.split(',');ok(x[0]===keyDate(d),'日期不一致')
 const code=x[1]
 if(!/^[1-9]\d{3}$/.test(code)||code.startsWith('91'))continue
 const vals=x.slice(5,9).map(y=>Math.round(Number(y)*100)),vol=+x[3]
 if(!valid(...vals,vol))continue
 ok(!seen.has(code),'市場代號重複');seen.add(code);rows.push([code,x[2].slice(0,28),...vals,vol]);count++
 }
 ok(count>450,'市場資料不完整')
 }
 const act={}
 for(const csv of await Promise.all(['ex_rights','tpex_ex_rights'].map(k=>get(path(k),false,true)))){
 if(!csv)continue
 ok(csv.includes('除權息參考價'),'除權息欄位異動')
 for(const line of csv.split('\n').slice(1)){
 const x=line.replace(/"([0-9.,]+)"/g,(_,s)=>s.replaceAll(',','')).split(',')
 if(!seen.has(x[1])||!x[0].startsWith(keyDate(d).slice(0,3)))continue
 const ratio=Number(x[4])/Number(x[3]);if(ratio>0&&Number.isFinite(ratio))act[x[1]]=ratio
 }
 }
 const result={rows,act}
 await cache(key,result)
 return result
}
const crypto=require('node:crypto')
const cacheDir='sealed-days',catalog=cacheDir+'/index.json'
fs.mkdirSync(cacheDir,{recursive:true})
const pub="-----BEGIN PUBLIC KEY-----\nMIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAsPkvFzuDNJOFm312ghuv\n+DV0pPUrYRTm5Xi9QRgsDFXfdbHmQ+unEZ2UfUhR/ea79FFeLGJQEQVnuRRQNBkb\nYuFx97hlhyY8avM8WWEeV4MIUui7vp+IjvczlgEpA5SYXUvka+xW7Yip5/DWUwwh\nZK+6cC+Mv5tv2UCva3amDJgeAyQ/tUHqOIWnYfULylyYbXPxNqIwsi1EllE7SUO4\n9NhvDUlNDiFgdvXl6YUnajLUTcBuSjm0CT6U26mDf/xbhf9aWv8F5hkcvKtx3ILx\nN+uVeMUFWTjdqRX/hJHqrtPxcMoxlwU155ZLEizRPubmitFnbip70y1p44C/720s\nIuhWA5hjpom/qeylJnfmOSLAGkBxCDMHxThFW7HJq3BMnzQCxQfxAOSyon7A8g1C\nIsizOijGzsQ0g8/aFW6cWRx3tUXk/3ouG0Zgz790DOHfhxkF8Bh7nKesHRCBg8V6\n3tguwbBVzt7Jp9E42SodKW/CSmG9+ZhNRIQAN5WOV3eJAgMBAAE=\n-----END PUBLIC KEY-----\n"
const hash=b=>crypto.createHash('sha256').update(b).digest('hex')

async function official(d,bar){
 const a=await readUrl(tw+'exRight/TWT49U?startDate='+d+'&endDate='+d+'&response=json')
 const b=await readUrl(otc+'bulletin/exDailyQ?startDate='+sl(d)+'&endDate='+sl(d)+'&response=json')
 const t=await readUrl(tw+'afterTrading/MI_INDEX?date='+d+'&type=ALLBUT0999&response=json')
 const o=await readUrl(otc+'afterTrading/dailyQuotes?date='+sl(d)+'&type=EW&response=json')
 return validate(d,bar,t,o,a,b)
}
async function fallback(d,bar){
 const prev=await oneDay(+d);assert(prev&&prev.rows.length>=1400,'Both markets not ready')
 const list={}
 for(const [id,name,...row] of prev.rows)list[id]={name,q:row.slice(0,4),vol:row[4],ratio:prev.act[id]}
 return {d:iso(d),index:[bar],list,source:'TWSE-daily'}
}

// Retain only new session extremes for first-touch orders and next traded minute.
function touchEvents(bars){
 let high=0,low=Infinity,prior=-1
 const out=[]
 for(let i=0;i<bars.length;i++){
  const [m,o,h,l]=bars[i],n=bars[i+1]
  if(m<0||m>273||m<=prior||!(l>0&&l<=o&&h>=o))throw Error('Invalid bar sequence')
  prior=m
  if(h>high||l<low){
   high=Math.max(high,h);low=Math.min(low,l)
   out.push(m,low,high,n?n[0]:-1,n?n[1]:0)
  }
 }
 return out
}

function extract(day,id,x,j,touches={}) {
 const bars=[]
 assert(/^[1-9]\d{3}$/.test(id)&&j.symbol===id&&String(j.timeframe)==='1')
 assert(Array.isArray(j.data)&&j.data.length>0&&j.data.length<=272)
 let p5=0,p15=0,last=0,prev=-1,first,high=-Infinity,low=Infinity,close
 for(const r of j.data){
  const t=r.date
  assert(t.startsWith(iso(day)+'T')&&/^\d{4}-\d\d-\d\dT(?:09|1[0-3]):[0-5]\d:00(?:\.000)?\+08:00$/.test(t))
  const m=(+t.slice(11,13)-9)*60+Number(t.slice(14,16))
  assert(m>prev&&(m<=270||m===273&&prev!==270))
  const a=[r.open,r.high,r.low,r.close]
  assert(valid(...a,r.volume))
  const [o,h,l,c]=a.map(p=>Math.round(p*100))
  assert(l>0&&[o,h,l,c].every(Number.isSafeInteger))
  bars.push([m,o,h,l]);first??=o;high=Math.max(high,h);low=Math.min(low,l);close=c
  if(m<5)last=c
  if(!p5&&m>=5&&m<=15)p5=o
  if(!p15&&m>=15&&m<=25)p15=o
  prev=m
 }
 assert.deepEqual([first,high,low,close],x.q)
 touches[id]=touchEvents(bars)
 return p5||p15?[p5,p15,last]:null
}
async function collect(day,book,load,progress=()=>{}){
 const all=Object.keys(book).sort(),list={},touches={},fail=[]
 let matched=0,n5=0,n15=0,i=0
 for(const id of all){
  const j=await load(day,id)
  try{
   const v=extract(day,id,book[id],j,touches)
   matched++
   if(v){list[id]=v;if(v[0])n5++;if(v[1])n15++}
  }catch{fail.push(id)}
  if(++i%250===0)progress(i,all.length,matched)
  if(i===20&&matched===0)throw Error('provider did not return usable prices')
 }
 const total=all.length,count=Object.keys(list).length
 assert(total>1400&&matched>=Math.ceil(.99*total)&&count>=Math.ceil(.50*total)&&n5>=.25*total&&n15>=.25*total,'insufficient coverage')
 assert(Object.keys(touches).length===matched)
 return {day,list,touches,fail,stats:{total,matched,count,n5,n15}}
}
function encryptTimes(payload){
 const {day,stats}=payload
 const k=crypto.randomBytes(32),iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',k,iv)
 cipher.setAAD(Buffer.from('TW774/minute'+day))
 const raw=z.gzipSync(Buffer.from(JSON.stringify(payload)))
 const bin=Buffer.concat([crypto.publicEncrypt({key:pub,oaepHash:'sha256',padding:crypto.constants.RSA_PKCS1_OAEP_PADDING},k),iv,cipher.update(raw),cipher.final(),cipher.getAuthTag()])
 return {bin,item:{day,...stats,sha:hash(bin)}}
}
function dailyPending(daily,index){
 assert(daily.length&&daily[0].day==='20261221')
 for(const [i,x] of daily.entries())assert(/^\d{8}$/.test(x.day)&&x.count>1400&&(!i||x.day>daily[i-1].day))
 assert(index.days.length<daily.length)
 for(const [i,x] of index.days.entries())assert(x.day===daily[i+1].day&&/^[a-f0-9]{64}$/.test(x.sha))
 return daily[index.days.length+1]
}
function publish(dir,index,payload){
 const {bin,item}=encryptTimes(payload)
 assert(item.day>'20261221'&&/^\d{8}$/.test(item.day)&&item.day>(index.days.at(-1)?.day||'20261221'))
 fs.writeFileSync(dir+'/'+item.day+'.bin',bin,{flag:'wx'})
 index.days.push(item);index.asOf=item.day
 fs.writeFileSync(dir+'/index.json',JSON.stringify(index,null,2)+'\n')
 return item
}


// Runtime-only read access. Never accept redirects or use the key outside this host.
let next=0
async function feed(day,id){
 const date=iso(day)
 assert(/^[1-9]\d{3}$/.test(id)&&/^\d{8}$/.test(day))
 const u='https://api.fugle.tw/marketdata/v1.0/stock/historical/candles/'+id+'?from='+date+'&to='+date+'&timeframe=1&sort=asc'
 for(let attempt=0;attempt<3;attempt++){
  if(next>Date.now())await sleep(next-Date.now())
  next=Date.now()+1160
  let r
  try{
   r=await fetch(u,{signal:AbortSignal.timeout(20000),redirect:'error',headers:{'X-API-KEY':process.env.FUGLE_MARKET_READ}})
   if(r.ok)return await r.json()
   if(r.status===404)return null
  }catch{}
  if(r?.status===429)await sleep(65000)
  else if(r?.status>=400&&r.status<500)throw Error('provider rejected query')
  else await sleep(3000*(attempt+1))
 }
 throw Error('temporary provider failure')
}
async function prices(record){
 const d=record.day
 let a
 try{
  let bar
  try{
   const m=await readUrl(tw+'TAIEX/MI_5MINS_HIST?date='+d+'&response=json')
   bar=calendar(m).find(x=>x.date===iso(d))
  }catch{}
  if(!bar){
   const r=await readUrl('https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockPrice&data_id=TAIEX&start_date='+iso(d))
   bar=r.data.find(x=>x.date===iso(d))
  }
  assert(bar?.close>0)
  a=await official(d,bar)
 }catch{a=await fallback(d,{date:iso(d)})}
 assert(Object.keys(a.list).length===record.count,'daily total changed')
 return a.list
}
async function runMinutes(){
 const dir='sealed-minutes',file=dir+'/index.json'
 const daily=JSON.parse(fs.readFileSync('sealed-days/index.json','utf8')).days
 const index=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{asOf:'20261221',days:[]}
 const record=dailyPending(daily,index)
 const test=process.argv.includes('--check')
 if(!record&&!test){console.log('Minute records up to date through',index.asOf);return}
 if(!process.env.FUGLE_MARKET_READ)throw Error('no read credential')
 const current=test?daily.at(-1):record
 const book=await prices(current)
 if(test){
  let checks=0
  for(const id of ['1101','2330','2303','2317','6488','8299']){
   if(!book[id])continue
   const j=await feed(current.day,id)
   if(extract(current.day,id,book[id],j))checks++
  }
  assert(checks>=3)
  console.log('Validated daily and one-minute data',current.day,'sample with opening window',checks)
  return
 }
 const payload=await collect(current.day,book,feed,(n,total,passed)=>console.log('Checked',n,'of',total,'matched',passed))
 fs.mkdirSync(dir,{recursive:true})
 const item=publish(dir,index,payload)
 console.log('Validated and sealed',item.day,item.matched,'of',item.total,'in windows',item.count)
}
if(require.main===module)runMinutes().catch(e=>{console.error('Minute check incomplete. Retaining the previous trading date.',e.name);process.exitCode=1})
module.exports={extract,collect,encryptTimes,dailyPending,publish,prices}

