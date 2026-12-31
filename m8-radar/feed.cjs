'use strict'
// 只讀公開日報。沿用舊版解析器，讓它的單次擷取與上櫃除息標記在獨立執行緒內配對。
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads')
const reports=require('../m8-daily/quotes.cjs')
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const time=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hourCycle:'h23',hour:'2-digit',minute:'2-digit'})
const stamp=now=>time.format(now).replace(/\D/g,'')
// 舊日報的 2027 年行事曆已排除純結算交割日。補列 2026 年已確認的平日休市。
const holidays26=new Set([101,212,213,216,217,218,219,220,227,403,406,501,619,710,925,928,1009,1023,1026,1225])
function shift(d,step){
  check(reports.validDate(d),'日期格式錯誤')
  do {d=step(d)} while(Math.trunc(d/10000)===2026&&holidays26.has(d%10000))
  return d
}
const prior=d=>shift(d,reports.prior),next=d=>shift(d,reports.next)
function target(now=Date.now()){
  check(Number.isFinite(now instanceof Date?now.getTime():now),'時鐘格式錯誤')
  const t=stamp(now),d=Number(t.slice(0,8))
  check(d>=20260101&&d<=20271231,'須先更新股票交易日曆')
  const p=prior(d)
  return +t.slice(8)>=1430&&next(p)===d?d:p
}

const official=new Set([
  'www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX',
  'www.twse.com.tw/rwd/zh/afterTrading/FMTQIK',
  'www.twse.com.tw/rwd/zh/exRight/TWT49U',
  'www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes'
])
const dateOf=v=>{
  const s=String(v).replace(/\D/g,'')
  return s.length===7?Number(s)+19110000:s.length===8?Number(s):0
}
const empty=s=>/沒有符合條件|查無資料|無符合條件|尚無資料/.test(s||'')
const positive=x=>Number.isFinite(x)&&x>0
function price(x){
  const a=String(x).trim()
  check(/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(a),'除權息參考價格式錯誤')
  const v=Number(a.replaceAll(',',''))
  check(positive(v),'除權息參考價錯誤')
  return v
}
function markedSymbols(otc){
  const rows=otc.tables.find(t=>t.title?.includes('上櫃股票行情')).data
  return rows.filter(r=>/^[1-9]\d{3}$/.test(String(r[0]).trim())&&/^除(?:息|權|權息)$/.test(String(r[3]).trim())).map(r=>String(r[0]).trim())
}
async function request(get,url){
  for(let n=0;n<3;n++){
    try{
      const res=await get(url,{signal:AbortSignal.timeout(19000),credentials:'omit',redirect:'error',headers:{Accept:'application/json'}})
      if(res.ok)return await res.json()
    }catch{}
    if(n<2)await new Promise(r=>setTimeout(r,n===0?2600:6100))
  }
  throw Error('上櫃除權息官方資料無法取得')
}
// 指定日表支援事後補日。若只有即期 OpenAPI 可用，仍要逐一核對相同日期與代碼。
async function otcFactors(get,q,marked){
  if(!marked.length)return true
  const d=q.date,ymd=encodeURIComponent(String(d).replace(/(....)(..)(..)/,'$1/$2/$3'))
  let x,rows
  try{
    x=await request(get,'https://www.tpex.org.tw/www/zh-tw/bulletin/exDailyQ?startDate='+ymd+'&endDate='+ymd+'&response=json')
  }catch{}
  if(x&&!empty(x.stat)){
    const t=x.tables?.[0],fields=t?.fields
    check(x.date===d+'~'+d&&/^ok$/i.test(x.stat)&&x.tables.length===1&&fields?.[0]==='除權息日期'&&fields[1]==='代號'&&fields[3]==='除權息前收盤價'&&fields[4]==='除權息參考價'&&Array.isArray(t.data)&&Number(t.totalCount)===t.data.length,'上櫃除權息日表日期或格式不符')
    rows=t.data.map(r=>[dateOf(r[0]),String(r[1]).trim(),r[3],r[4]])
    check(rows.every(r=>r[0]===d),'上櫃除權息日表混入其他日期')
  }else{
    const a=await request(get,'https://www.tpex.org.tw/openapi/v1/tpex_exright_daily')
    check(Array.isArray(a),'上櫃除權息開放資料格式錯誤')
    rows=a.map(r=>[dateOf(r.Date),String(r.SecuritiesCompanyCode).trim(),r.ClosePriceBeforeExRightsDiviend,r.ExRightsDiviendQuote])
  }
  const seen=new Set()
  for(const s of marked){
    const found=rows.filter(r=>r[0]===d&&r[1]===s)
    if(!found.length)return false
    const item=q.list.find(r=>r.s===s&&r.market==='OTC')
    check(found.length===1&&!seen.has(s)&&item?.change===null,'上櫃除權息對照重複或不符')
    seen.add(s)
    item.factorBase=price(found[0][2])
    item.factor=price(found[0][3])/item.factorBase
  }
  return true
}

// 原解析器會將所有未完成及例外轉成 null。保留同次回應以區分尚無報價、月報尚未更新與格式／來源異常。
async function read(d){
  const get=globalThis.fetch,seen=new Map()
  globalThis.fetch=async(url,options)=>{
    const u=new URL(url)
    check(u.protocol==='https:'&&!u.username&&!u.password&&official.has(u.host+u.pathname),'官方日報網址不符')
    const res=await get(url,{signal:options.signal,credentials:'omit',redirect:'error',headers:{Accept:'application/json'}})
    if(!res.ok)return res
    const body=await res.json()
    if(typeof body?.stat==='string'){
      const id=u.pathname.split('/').pop()
      seen.set(id==='FMTQIK'&&u.searchParams.get('date')!==String(d)?'prior':id,body)
    }
    return {ok:true,status:res.status,json:async()=>body}
  }
  let q
  try{q=await reports(d)}finally{globalThis.fetch=get}
  if(!q){
    for(const id of ['MI_INDEX','dailyQuotes','FMTQIK','TWT49U'])check(seen.has(id),id+' 官方日報連線或格式異常')
    for(const id of ['MI_INDEX','dailyQuotes','FMTQIK']){
      const r=seen.get(id)
      if(empty(r.stat))return null
      check(/^ok$/i.test(r.stat)&&dateOf(r.date)===d,id+' 官方日報日期或狀態不符')
    }
    const a=seen.get('FMTQIK').data
    check(Array.isArray(a),'大盤月報格式錯誤')
    if(!a.some(r=>dateOf(r[0])===d)&&a.every(r=>dateOf(r[0])>0&&dateOf(r[0])<d))return null
    throw Error('官方日報、指數、前收或除權息交叉檢查未通過 '+d)
  }
  check(q.date===d&&q.previousDate===prior(d)&&positive(q.index)&&positive(q.previousIndex),'市場指數或前一交易日未接續')
  const n=q.list.filter(x=>x.market==='TW').length,m=q.list.filter(x=>x.market==='OTC').length
  check(n>=850&&m>=650&&n+m===q.list.length,'兩市有效家數不足')
  if(!await otcFactors(get,q,markedSymbols(seen.get('dailyQuotes'))))return null
  check(q.list.every(x=>positive(x.factor)&&(x.factor===1||positive(x.factorBase))),'除權息因子不完整')
  return q
}
async function load(d){
  check(reports.validDate(d)&&d>=20260101&&d<=20271231,'日報日期超出交易日曆')
  const now=stamp(Date.now())
  if(next(prior(d))!==d||d>+now.slice(0,8)||d===+now.slice(0,8)&&+now.slice(8)<1330)return null
  return new Promise((resolve,reject)=>{
    const worker=new Worker(__filename,{workerData:{m8PublicDay:d},env:{GITHUB_ACTIONS:process.env.GITHUB_ACTIONS==='true'?'true':'false'}})
    worker.once('message',msg=>msg.error?reject(Error(msg.error)):resolve(msg.q))
    worker.once('error',()=>reject(Error('官方日報處理失敗')))
    worker.once('exit',()=>reject(Error('官方日報未回應')))
  })
}
if(!isMainThread&&workerData?.m8PublicDay)read(workerData.m8PublicDay).then(q=>parentPort.postMessage({q}),e=>parentPort.postMessage({error:e.message}))
module.exports={load,next,prior,target}
