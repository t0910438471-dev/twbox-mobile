// M8.27 僅保留最近一次完整手機掃描的箱型摘要。兩頁在同一來源共用，不傳送網路請求。
;(function(){
'use strict'
const PAIR='M8-browser-pair-v1', CACHE='M8-local-track-v1', STORE='summaries'
const enc=new TextEncoder(),aad=enc.encode(CACHE+'|1')
let epoch=0,channel
try{
 channel=new BroadcastChannel(CACHE)
 channel.onmessage=({data})=>{
  if(data!=='save'&&data!=='clear')return
  if(data==='clear')epoch++
  window.dispatchEvent(new CustomEvent('m8trackchange',{detail:data}))
 }
}catch{}
function signal(action){try{channel?.postMessage(action)}catch{}}

// M825view/snapshot.js 的 2027 年交易日曆，分析日不受開啟頁面的當天影響。
const closed=new Set([101,202,203,204,205,206,207,208,209,210,228,301,404,405,406,430,501,609,915,928,1010,1011,1025,1224,1225,1231])
const day=v=>new Date(Date.UTC(Math.floor(v/10000),Math.floor(v/100)%100-1,v%100))
const stamp=x=>+x.toISOString().slice(0,10).replaceAll('-','')
const realDate=v=>Number.isInteger(v)&&v>=19000101&&v<=99991231&&stamp(day(v))===v
const open=v=>realDate(v)&&![0,6].includes(day(v).getUTCDay())&&!(Math.floor(v/10000)===2027&&closed.has(v%10000))
function next(d) {
 if(!open(d)||d<20261230||d>99991215)throw Error('分析日期不符')
 do{d=stamp(new Date(+day(d)+86400000))}while(!open(d))
 return d
}
const code=s=>typeof s==='string'&&/^\d{4}$/.test(s)
const positive=x=>Number.isFinite(x)&&x>0
const nameOK=s=>typeof s==='string'&&s.trim().length>0&&s.length<=120&&!/[<>\x00-\x1f]/.test(s)
function valid({date,next:n,items}) {
 if(n!==next(date)||!Array.isArray(items)||items.length>5||new Set(items.map(x=>x.s)).size!==items.length)return false
 return items.every(x=>code(x.s)&&nameOK(x.name)&&positive(x.c)&&positive(x.low)&&positive(x.high)&&x.high>x.low&&
  [x.highOn,x.highConfirm,x.lowOn,x.lowConfirm].every(open)&&
  x.highOn<x.highConfirm&&x.highConfirm<=date&&x.lowOn<x.lowConfirm&&x.lowConfirm<=date)
}
function extract(data) {
 const {date,session,localScan:m,catalog:c,list,picks,market,stocks}=data
 const n=next(date)
 // 待更新/休市可保留當時已完整掃描的前一日，不把缺報或單邊行情當成零檔。
 if(m?.date!==date||m.count<=1500||!Number.isInteger(m.universe)||m.universe<m.count||
    !Array.isArray(list)||list.length!==m.count||market?.d!==date||market.next!==n||
    session?.last!==date||!realDate(session.now)||session.now<date||
    c?.complete!==true||c.asof!==date||!Array.isArray(c.dates)||c.dates.at(-1)!==date||
    !Array.isArray(picks)||picks.length>5||!Array.isArray(c.picks?.[date])||picks.length!==c.picks[date].length||
    !picks.every((s,i)=>code(s)&&s===c.picks[date][i])||!stocks)return null
 const seen=new Set()
 let tw=0,otc=0
 for(const q of list){
  if(!code(q.s)||seen.has(q.s)||!positive(q.c)||!nameOK(q.name))return null
  seen.add(q.s)
  if(q.market==='TW')tw++
  else if(q.market==='OTC')otc++
  else return null
 }
 if(!tw||!otc)return null
 const items=[]
 for(const s of picks){
  const q=list.find(t=>t.s===s),stock=stocks[s],r=stock?.rows?.at(-1)
  if(!q||stock.s!==s||stock.asof!==date||!Array.isArray(r)||r[0]!==c.dates.length-1||
     r[4]!==Math.round(q.c*100)||r[13]!==1||!positive(r[7])||!positive(r[8]))return null
  // 原欄位 7、8 以分計，還原除權息後可帶小數；保留原精度。
  items.push({s,name:q.name,c:q.c,high:Math.round(r[7]*100)/10000,low:Math.round(r[8]*100)/10000,
   highOn:r[9],highConfirm:r[11],lowOn:r[10],lowConfirm:r[12]})
 }
 const v={date,next:n,items}
 return valid(v)?v:null
}

// 未配對時不建立配對資料庫。若列舉後剛好被刪除，取消建立交易。
async function openDB(name,create=false) {
 if(!create&&typeof indexedDB.databases==='function'&&!(await indexedDB.databases()).some(d=>d.name===name))return null
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open(name)
  let stopped=false
  req.onblocked=req.onerror=()=>{stopped=true;reject(Error('資料庫未就緒'))}
  req.onupgradeneeded=()=>{
   if(stopped||!create||name!==CACHE){req.transaction.abort();return}
   req.result.createObjectStore(STORE)
  }
  req.onsuccess=()=>{
   const db=req.result
   db.onversionchange=()=>db.close()
   if(stopped)db.close()
   else resolve(db)
  }
 })
}
function tx(db,store,mode,run) {
 return new Promise((resolve,reject)=>{
  const t=db.transaction(store,mode)
  let result
  t.oncomplete=()=>resolve(result)
  t.onabort=()=>reject(Error('裝置儲存失敗'))
  run(t.objectStore(store),value=>result=value)
 })
}
async function paired(){
 const db=await openDB(PAIR)
 if(!db)return false
 try{
  return await tx(db,'devices','readonly',(store,done)=>{
   const q=store.count('main')
   q.onsuccess=()=>done(q.result===1)
  })
 }finally{db.close()}
}
const read=db=>tx(db,STORE,'readonly',(store,done)=>{
 const q=store.get('latest')
 q.onsuccess=()=>done(q.result)
})
// 加解密不佔用 IDB 交易。寫入前在同一筆讀寫交易核對版本，避免兩頁交錯覆蓋。
const commit=(db,prior,record,at)=>tx(db,STORE,'readwrite',(store,done)=>{
 const q=store.get('latest')
 q.onsuccess=()=>{
  if(at!==epoch||q.result?.rev!==prior?.rev){done(false);return}
  store.put(record,'latest')
  done(true)
 }
})
async function seal(value,key){
 key??=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt'])
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,enc.encode(JSON.stringify(value)))
 return {key,iv,bytes,rev:iv.join('.')}
}
async function unseal(record) {
 if(!record?.rev||record.key?.extractable!==false||record.key.algorithm?.name!=='AES-GCM'||record.key.algorithm.length!==256)throw Error('快取格式不符')
 const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:record.iv,additionalData:aad},record.key,record.bytes)
 const value=JSON.parse(new TextDecoder().decode(plain))
 if(!valid(value))throw Error('快取摘要不完整')
 return value
}
async function save(data){
 const at=epoch
 let db
 try{
  const value=extract(data)
  if(!value||!await paired()||at!==epoch)return false
  db=await openDB(CACHE,true)
  for(let i=0;i<5&&at===epoch;i++){
   const old=await read(db),prior=old&&await unseal(old)
   if(prior&&prior.date>value.date)return false
   if(prior&&JSON.stringify(prior)===JSON.stringify(value))return await paired()&&at===epoch&&(await read(db))?.rev===old.rev
   const record=await seal(value,old?.key)
   if(at!==epoch||!await paired())return false
   if(await commit(db,old,record,at)){
    if(at!==epoch||!await paired())return false
    signal('save')
    return true
   }
  }
 }catch{}finally{db?.close()}
 return false
}
async function load(){
 const at=epoch
 let db
 try{
  if(!await paired())return null
  db=await openDB(CACHE)
  if(!db)return null
  for(let i=0;i<3&&at===epoch;i++){
   const r=await read(db)
   if(!r)return null
   const v=await unseal(r)
   if(!await paired())return null
   if((await read(db))?.rev===r.rev&&at===epoch)return v
  }
 }catch{}finally{db?.close()}
 return null
}
async function clear(){
 epoch++
 let db
 try{
  db=await openDB(CACHE)
  if(db)await tx(db,STORE,'readwrite',store=>store.clear())
  return true
 }catch{return false}
 finally{db?.close();signal('clear')}
}
window.M8Track=Object.freeze({save,load,clear,isSession:open})
})();
