'use strict'
// 僅彙整兩市官方公開彙總表。不含股價、策略、推薦、憑證、公告內文、公司或個人名稱。
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict')
require('./financial.js')
require('./events.js')
const file=path.join(__dirname,'factors.json')
const urls=['openapi.twse.com.tw','www.twse.com.tw','www.tpex.org.tw','mopsfin.twse.com.tw']
const scheduledClosed=new Set([101,202,203,204,205,206,207,208,209,210,228,301,404,405,406,430,501,609,915,928,1010,1011,1025,1224,1225,1231])
const day=t=>+new Date(t).toISOString().slice(0,10).replaceAll('-','')
function context(now=Date.now()){
 const t=now+28800000,asof=day(t),clock=+new Date(t).toISOString().slice(11,19).replaceAll(':','')
 const list=[]
 for(let i=clock>=133000?0:1;i<26&&list.length<2;i++){
  const at=t-i*864e5,d=day(at)
  if([0,6].includes(new Date(at).getUTCDay())||d>=20270101&&d<20280101&&scheduledClosed.has(d%10000)||d===20261225)continue
  list.push(d)
 }
 return {asof,clock,tradeDay:list[0],previousTradeDay:list[1]}
}
async function get(url,format){
 const u=new URL(url)
 assert(u.protocol==='https:'&&urls.includes(u.hostname)&&!u.username&&!u.password&&!u.port)
 const r=await fetch(u,{redirect:'error',credentials:'omit',signal:AbortSignal.timeout(18000)})
 if(!r.ok)throw Error('官方報表下載失敗')
 const raw=await r.text()
 if(raw.length>18000000)throw Error('官方報表超過預期大小')
 return format==='text'?raw:JSON.parse(raw)
}
const fields={revenue:['rev','yoy','mom'],eps:['eps'],corp:['corp','foreign','trust','dealer'],news:['time']}
const valid=d=>Number.isInteger(d)&&d>=20200101&&d<=20991231&&new Date(Date.UTC(Math.floor(d/10000),Math.floor(d/100)%100-1,d%100)).toISOString().slice(0,10).replaceAll('-','')===String(d)
function merge(groups,prev,ctx){
 const next=[]
 for(const market of ['TW','OTC'])for(const [kind,keys] of Object.entries(fields)){
  const index=new Map(),match=g=>g.market===market&&g.kind===kind
  function add(g,prior){
   if(!Array.isArray(g.rows))return
   const group=new Map()
   for(const row of g.rows){
    const {s,day:d,period}=row
    if(typeof s!=='string'||!/^\d{4}$/.test(s)||!valid(d)||d>ctx.asof)continue
    if((kind==='corp'||kind==='news')&&![ctx.tradeDay,ctx.previousTradeDay,ctx.asof].includes(d))continue
    if(kind==='corp'&&d>ctx.tradeDay)continue
    if(kind==='news'&&(!Number.isInteger(row.time)||row.time<0||row.time>235959||d===ctx.asof&&row.time>ctx.clock))continue
    if(kind==='revenue'&&!/^20\d\d\/(?:0[1-9]|1[0-2])$/.test(period)||kind==='eps'&&!/^20\d\d Q[1-4]$/.test(period))continue
    const clean={s,day:d}
    if(kind==='revenue'||kind==='eps')clean.period=period
    for(const k of keys)clean[k]=Number.isFinite(row[k])?row[k]:null
    if(!keys.some(k=>clean[k]!=null))continue
    const id=kind==='corp'||kind==='news'?s+'-'+d:s
    if(!group.has(id)||kind==='news'&&clean.time>group.get(id).time)group.set(id,clean)
   }
   if(!prior&&kind!=='news'&&group.size<(market==='TW'?600:450))return
   for(const [key,r] of group){
    const old=index.get(key)
    if(!old||r.day>=old.day&&(!r.period||r.period>=old.period)&&(!r.time||r.time>=old.time))index.set(key,r)
   }
  }
  for(const g of (prev?.groups||[]).filter(match))add(g,true)
  for(const g of groups.filter(match))add(g,false)
  const rows=[...index.values()].sort((a,b)=>b.day-a.day||Number(a.s)-Number(b.s))
  if(!rows.length)continue
  const days=[...new Set(rows.map(r=>r.day))]
  const published=Math.max(0,...groups.concat(prev?.groups||[]).filter(match).map(g=>valid(g.published)&&g.published<=ctx.asof?g.published:0))||null
  next.push({market,kind,days,published,rows})
 }
 return next
}
function verify(x){
 assert(x?.version===1&&Number.isInteger(x.at)&&valid(x.asof)&&Array.isArray(x.groups))
 assert(x.groups.length>=6&&x.groups.length<=8)
 const normal=merge([],x,context(x.at))
 assert.deepEqual(normal,x.groups)
 assert.deepEqual(Object.keys(x),['version','at','asof','groups'])
 for(const m of ['TW','OTC'])for(const k of ['revenue','eps'])assert(x.groups.find(g=>g.kind===k&&g.market===m)?.rows.length>=450)
 assert(JSON.stringify(x).length<1800000)
}
async function run(){
 if(process.argv.includes('--verify'))return verify(JSON.parse(fs.readFileSync(file)))
 const ctx=context(),options={...ctx,get}
 const groups=(await Promise.all([M8Financial.load(options),M8Events.load(options)])).flat()
 console.log('官方來源',groups.map(g=>[g.market,g.kind,g.rows.length]))
 const prior=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):null
 if(prior)verify(prior)
 if(!groups.length)throw Error('來源未更新，保留原檔')
 const packet={version:1,at:Date.now(),asof:ctx.asof,groups:merge(groups,prior,ctx)}
 verify(packet)
 console.log('彙總',packet.groups.map(g=>[g.market,g.kind,g.rows.length,g.days.slice(0,2)]))
 if(JSON.stringify(packet.groups)===JSON.stringify(prior?.groups))return
 fs.writeFileSync(file,JSON.stringify(packet)+'\n')
}
module.exports={context,merge,verify}
if(require.main===module)run().catch(e=>{console.error('彙總未完成，未發布。',e.name,e.stack?.match(/collect\.cjs:\d+/)?.[0]);process.exitCode=1})
