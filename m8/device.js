'use strict';
(()=>{
const E=window.M8Edition, cacheName='M8-local-825', code='app:'+E.digest,app=document.getElementById('scanProgress')
const msg=app.querySelector('strong'),meter=app.querySelector('progress')
let workerURL=null,busy=false,job=0,worker,finish,db,installSaved=false
function progress(label,ratio){app.hidden=false;msg.textContent=label;meter.value=Math.max(0,Math.min(1,ratio))}
const day=d=>String(d).slice(4,6)+'/'+String(d).slice(6)
const today=()=>+new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}).replaceAll('-','')
const bad=t=>{throw Error(t)}
function openDB(){
 if(db)return Promise.resolve(db)
 return new Promise((yes,no)=>{
  try{const r=indexedDB.open(cacheName,1)
  r.onupgradeneeded=()=>r.result.createObjectStore('safe')
  r.onerror=r.onblocked=()=>no(Error())
  r.onsuccess=()=>{db=r.result;db.onversionchange=()=>{db?.close();db=null};yes(db)}
  }catch{no(Error())}
 })
}
async function save(name,value){
 try{const conn=await openDB();return await new Promise((yes,no)=>{
  const tx=conn.transaction('safe',value===undefined?'readonly':'readwrite'),store=tx.objectStore('safe')
  const r=value===undefined?store.get(name):value===null?store.clear():store.put(value,name)
  tx.oncomplete=()=>yes(value===undefined?r.result:true);tx.onerror=tx.onabort=()=>no(Error())
 })}catch{return undefined}
}
const close=()=>{worker?.terminate();if(workerURL)URL.revokeObjectURL(workerURL);workerURL=null;worker=null;finish?.();finish=null}
window.M8Forget=async()=>{job++;close();app.hidden=true;await save('',null)}
async function checked(buf){
 if(!(buf instanceof ArrayBuffer)||buf.byteLength!==E.bytes)return false
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf))).map(x=>x.toString(16).padStart(2,'0')).join('')
 return hash===E.digest
}
async function install(key){
 progress('檢查裝置上的選股模型',.08)
 let buf=await save(code)
 installSaved=await checked(buf)
 if(!installSaved){
  const mb=(E.bytes/1048576).toFixed(1)
  progress('首次下載加密安裝包 · '+mb+' MB',.09)
  const r=await fetch('./install.bin?v='+E.digest.slice(0,12),{credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'})
  if(!r.ok)bad('安裝包尚未下載完成，請重試')
  if(r.body?.getReader){
   const all=new Uint8Array(E.bytes),reader=r.body.getReader()
   let n=0
   for(;;){let {done,value}=await reader.read();if(done)break
    if(n+value.length>all.length){reader.cancel();bad('安裝包版本變動，請重新整理')}
    all.set(value,n);n+=value.length
    progress('下載選股模型 · '+Math.floor(n*100/E.bytes)+'%',.09+.32*n/E.bytes)
   }
   buf=all.buffer
  }else buf=await r.arrayBuffer()
  if(!await checked(buf))bad('安裝包驗證未通過，請重新整理')
 }
 const h=new Uint8Array(buf,0,28)
 if(new TextDecoder().decode(h.slice(0,16))!=='M8PHN025'+E.date)bad('安裝包版本不符')
 const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:h.slice(16),additionalData:h},key,new Uint8Array(buf,28))
 if(!installSaved)installSaved=!!await save(code,buf)
 const n=new DataView(bytes).getUint32(0,true)
 if(n<=0||n>512000||bytes.byteLength<=n+4)bad('安裝包格式不符')
 const src=new Blob([new Uint8Array(bytes,4,n)],{type:'text/javascript'})
 return {src,seed:new Uint8Array(bytes,4+n)}
}
async function getDays(device,data,prior){
 const record=await window.M8DayReader(device)
 let dates=[],newest
 const stored=await save('last')
 try{
  newest=await record.openLatest()
  if(newest.date>today()||newest.date<E.date)bad('行情日期異常')
  if(stored>newest.date)throw Error()
  if(newest.date>E.date)await save('d:'+newest.date,newest.sealed)
 }catch{
  data.quoteWarning='雲端行情暫未核對，請依掃描日期查看。'
  newest=null
  if(stored>E.date){const old=await save('d:'+stored);if(old)newest=await record.decrypt(old)}
 }
 if(newest?.date>=data.date)data.quotes=newest.q
 if(!newest||newest.date===E.date){
  if(data.date>E.date||(prior?.date||0)>E.date)bad('行情未補齊，保留上次分析')
  return []
 }
 if(newest.date<Math.max(prior?.date||0,data.date))bad('行情尚未同步，保留上次分析')
 let x=newest
 while(x.date>E.date){
  const d=x.q.previousDate
  if(!Number.isInteger(d)||d<E.date||d>=x.date||dates.length>=5000)bad('交易日不連續，無法完成掃描')
  dates.push(x.q)
  if(d===E.date)break
  progress('補齊 '+day(d)+' 行情',.07)
  const bin=await save('d:'+d)
  try{
   x=bin?await record.decrypt(bin):null
   if(x?.date!==d){x=await record.openDay(d);if(x.date!==d)throw Error();await save('d:'+d,x.sealed)}
  }catch{bad('缺 '+day(d)+' 行情，保留上次分析')}
 }
 return dates.reverse()
}
function scan(spec,days,id){
 return new Promise((yes,no)=>{
  // 裝置端讀取完整掃描衍生欄位。附加資料不參與排名，不寫入歷史快照。
  const enrich=window.M8Filters?.attachFilterData
  const src=typeof enrich==='function'?new Blob([spec.src,'\n;(',enrich.toString(),')();\n'],{type:'text/javascript'}):spec.src
  workerURL=URL.createObjectURL(src)
  worker=new Worker(workerURL,{name:'M8 裝置端全市場掃描'})
  const tm=setTimeout(()=>no(Error('本機運算逾時，請重試')),120000)
  finish=()=>{clearTimeout(tm);no(Error('掃描已取消'))}
  worker.onerror=e=>{e.preventDefault();no(Error('本機運算中斷，請重試'))}
  worker.onmessage=({data:r})=>{
   if(id!==job)return
   if(r.stage==='scan'){progress('全市場掃描 · '+r.i.toLocaleString()+' / '+r.n.toLocaleString(),.5+.48*r.i/r.n);return}
   if(r.stage==='done')yes(r.result);else no(Error(r.reason||'本機運算中斷，請重試'))
  }
  worker.postMessage({seed:spec.seed,days,now:today(),base:E.date,expected:days.at(-1)?.date||E.date},[spec.seed.buffer])
 })
}
window.M8Latest=async(data,device,prior)=>{
 if(busy)return
 busy=true
 const id=++job
 try{
  progress('核對上市、上櫃行情',.04)
  const days=await getDays(device,data,prior)
  if(job!==id)return
  const spec=await install(device)
  if(job!==id)return
  progress('在裝置上準備日線',.48)
  const result=await scan(spec,days,id)
  if(job!==id)return
  if(result.date===data.date){
   if(JSON.stringify(result.picks)!==JSON.stringify(data.picks))bad('與電腦同日結果不同，保留原名單')
   for(const s of result.picks){
    const src=data.stocks[s],dst=result.stocks[s]
    if(src?.rows?.at(-1)?.[4]!==dst.rows.at(-1)[4])bad('收盤價核對失敗')
    if(src.intra&&Object.keys(src.intra).length)result.stocks[s]={...src,reason:dst.reason}
   }
  }
  if(result.date>E.date)await save('last',result.date)
  Object.assign(data,result)
  if(!installSaved)data.quoteWarning='裝置未保留安裝包，下次開啟將重新下載。'
 }catch(e){
  if(id!==job)return
  const report=/^[\u4e00-\u9fff，、。 \d/]{2,50}$/.test(e.message)?e.message:'掃描未完成，請重新掃描'
  if(prior?.localScan&&prior.date>=data.date)Object.assign(data,{...prior,quotes:data.quotes||prior.quotes})
  data.scanIssue=report
  if(!data.localScan)data.session={...data.session,ready:false}
 }finally{busy=false;close();app.hidden=true}
}
})();