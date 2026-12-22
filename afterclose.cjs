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
function seal(day,value){
 const k=crypto.randomBytes(32),iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',k,iv)
 cipher.setAAD(Buffer.from('TW774/'+day))
 const raw=z.gzipSync(Buffer.from(JSON.stringify(value)))
 const bin=Buffer.concat([crypto.publicEncrypt({key:pub,oaepHash:'sha256',padding:crypto.constants.RSA_PKCS1_OAEP_PADDING},k),iv,cipher.update(raw),cipher.final(),cipher.getAuthTag()])
 const name=cacheDir+'/'+day+'.bin'
 fs.writeFileSync(name,bin)
 // Only the independent daily simulator can open this additional envelope.
 const dailyKey=crypto.createPublicKey({key:Buffer.from('MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEAu30GSXgq3PqQMcNJ1Yq8f_AsF-bqeHVoQoFK6A_1VOZ0TKIOPrqEpEBiN5CXrJdcTi_W_OrTvbere_7ystBKx3TOyFJXJMeW3YWzXHrMTEn9kqCs4jNE74xvgmlh9Fp8i_qzpX-PoHmBKGEUaxpEKaWOm9LIRaqKe393ytHk6JvJrEqEuTdQ1hAGLwpVvhLPhegVyfl9LJt8sw40Cq53IRTD5qXYB20KhsMfxuw8hEQJG0mX_XftSVjKuvVrrCy7Lcyc_SsDhZw4z4aJZCr15t19IyKxaLmDYJTVcE1eYE4ZOkoai9-atfcMH48eh1bflNgP6yaNdbthvtb7NjXvK6yY0SP69AmoEoYRLd4oFpOq6M5ijEt1zMYj0evnxXD2cOy6bGGDTBJwH82gznlW5IChQiFiho70BhxHPFxaqleLowIwygzluodIPwDoc9slRWnM7QuddZ90Rbpbd5yzreQ2ttKjseki2pe46xbuErd7xisYPeyvK7XpgPIW6f3tAgMBAAE','base64url'),format:'der',type:'spki'})
 const eod=crypto.publicEncrypt({key:dailyKey,oaepHash:'sha256',padding:crypto.constants.RSA_PKCS1_OAEP_PADDING},k).toString('base64url')
 return {day,eod,sha:hash(bin),count:Object.keys(value.list).length,source:value.source}
}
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
async function runner(){
 const records=fs.existsSync(catalog)?JSON.parse(fs.readFileSync(catalog)).days:[]
 const last=records.at(-1)?.day||'20261218',until=cutoff()
 assert(until>=last,'Clock or calendar error')
 let days
 try{
 const index=await readUrl('https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockPrice&data_id=TAIEX&start_date='+iso(last))
 assert(index.data[0].date===iso(last))
 days=index.data.map(x=>({date:x.date,high:x.max,low:x.min,open:x.open,close:x.close}))
 }catch{
 days=[]
 for(let m=last.slice(0,6);m<=until.slice(0,6);m=String(+m+(m.endsWith('12')?89:1))){
 const data=await readUrl(tw+'TAIEX/MI_5MINS_HIST?date='+m+'01&response=json')
 if(!data.data?.length&&m===until.slice(0,6)&&+until.slice(-2)<10)continue
 days.push(...calendar(data))
 }
 }
 assert(days.some(x=>x.date===iso(last))&&days.every((x,i)=>/^\d{4}-\d\d-\d\d$/.test(x.date)&&x.low>0&&x.low<=x.close&&x.close<=x.high&&(!i||days[i-1].date<x.date)))
 const required=days.filter(x=>x.date>iso(last)&&x.date<=iso(until)).slice(0,10)
 let blocked=false
 for(const bar of required){
 const d=bar.date.replaceAll('-','')
 let value
 try{value=await official(d,bar)}catch{try{value=await fallback(d,bar)}catch{blocked=true;break}}
 assert(Object.keys(value.list).length>1400&&value.d===bar.date)
 records.push(seal(d,value))
 console.log('Validated both markets and encrypted',d,Object.keys(value.list).length)
 await sleep(1000)
 }
 if(!records.length)throw Error('No validated trading date available')
 const report={asOf:records.at(-1).day,days:records,checked:until,waiting:blocked}
 fs.writeFileSync(catalog,JSON.stringify(report,null,2)+'\n')
 console.log('Through',report.asOf,'checked',until,'pending',blocked)
 if(blocked)process.exitCode=2
}
runner().catch(()=>{console.error('Incomplete data or unavailable calendar. No unverified dates published.');process.exitCode=1})