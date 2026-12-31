'use strict';
(()=>{
const root='https://t0910438471-dev.github.io/twbox-mobile/m8/',el=id=>document.getElementById(id),out=el('access'),home=el('home'),page=el('stockPage')
let current, key, loading=false, stored=false, lastCheck=0
let scanId=0, timer, stream, canvas, generation=0
const pairRoot=root+'#pair='

// 只認同一固定入口及 32 位元組的 base64url 參數。不解析或開啟輸入網址。
function token(value) {
 if(typeof value!=='string')return ''
 const s=value.startsWith(pairRoot)?value.slice(pairRoot.length):value
 return s.length===43&&/^[a-zA-Z0-9_-]+$/.test(s)?s:''
}
function fragmentCode() {
 const h=location.hash
 if(!h||!h.startsWith('#pair='))return
 history.replaceState(null,'',location.pathname)
 if(h.startsWith('#pair='))return token(root+h)
 return ''
}
function db(method,k) {
 return new Promise((resolve,reject)=>{
  const r=indexedDB.open('M8-browser-pair-v1',1)
  let blocked=false
  r.onupgradeneeded=()=>{if(blocked)r.transaction.abort();else r.result.createObjectStore('devices')}
  r.onerror=r.onblocked=()=>{blocked=true;reject(Error('無法存取此瀏覽器的配對'))}
  r.onsuccess=()=>{
   const d=r.result
   if(blocked){d.close();return}
   try {
    const tx=d.transaction('devices',method==='get'?'readonly':'readwrite'),s=tx.objectStore('devices')
    const q=method==='put'?s.put(k,'main'):method==='get'?s.get('main'):s.delete('main')
    tx.oncomplete=()=>{d.close();resolve(q.result)}
    tx.onabort=()=>{d.close();reject(Error('配對儲存失敗'))}
   }catch(e){d.close();reject(e)}
  }
 })
}
function deviceKey(k) {
 return k?.extractable===false&&k.type==='secret'&&k.algorithm?.name==='AES-GCM'&&k.algorithm.length===256&&k.usages?.includes('decrypt')
}
const say=(text,error=false)=>{
 const msg=el('pairMessage')
 if(!msg)return
 msg.textContent=text
 msg.classList.toggle('warn',error)
}
function stopCamera() {
 scanId++
 clearTimeout(timer)
 if(stream)stream.getTracks().forEach(t=>t.stop())
 stream=null
 if(canvas){canvas.width=canvas.height=0;canvas=null}
 const video=el('pairCamera')
 if(video){
  video.pause()
  video.srcObject=null
  el('cameraPane').hidden=true
  el('scanPair').hidden=false
 }
}
function manual(){stopCamera();say('掃描未完成。可用手機內建相機掃描電腦上的 QR 碼。',true)}
async function scan() {
 if(loading)return
 stopCamera()
 const id=scanId
 const video=el('pairCamera')
 let detector
 try {if(window.BarcodeDetector)detector=new window.BarcodeDetector({formats:['qr_code']})}catch{}
 if(!navigator.mediaDevices?.getUserMedia||(!detector&&!window.jsQR))
  return manual()
 el('cameraPane').hidden=false
 el('scanPair').hidden=true
 say('請允許使用相機，對準電腦上的配對碼。')
 try{
  const source=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false})
  if(scanId!==id||document.hidden){
   source.getTracks().forEach(t=>t.stop())
   return
  }
  stream=source
  for(const track of source.getVideoTracks())track.onended=()=>{
   if(id===scanId)manual()
  }
  video.muted=true
  video.srcObject=source
  await video.play()
  if(id!==scanId)return
  say('請將電腦上的配對碼置於畫面中央。')
  const start=Date.now()
  async function read() {
   if(id!==scanId)return
   if(Date.now()-start>90000)return manual()
   try{
    if(video.readyState>=2&&video.videoWidth>0&&video.videoHeight>0){
     let found=''
     if(detector) {
      try {found=(await detector.detect(video))[0]?.rawValue||''}
      catch{detector=null}
      if(id!==scanId)return
     }
     if(!detector) {
      if(!window.jsQR)throw Error()
      if(!canvas)canvas=document.createElement('canvas')
      const scale=Math.min(1,960/Math.max(video.videoWidth,video.videoHeight))
      const w=canvas.width=Math.round(video.videoWidth*scale),h=canvas.height=Math.round(video.videoHeight*scale)
      const ctx=canvas.getContext('2d',{willReadFrequently:true})
      ctx.drawImage(video,0,0,w,h)
      const pixels=ctx.getImageData(0,0,w,h).data
      try{found=window.jsQR(pixels,w,h,{inversionAttempts:'attemptBoth'})?.data||''}
      finally{pixels.fill(0);ctx.clearRect(0,0,w,h)}
     }
     if(found) {
      const code=token(found)
      found=''
      if(!code){stopCamera();return say('這不是 M8 配對碼。請重新掃描電腦上「手機配對」的 QR 碼。',true)}
      stopCamera()
      return load(code)
     }
    }
    timer=setTimeout(read,160)
   }catch{if(id===scanId)manual()}
  }
  read()
 }catch(e){
  if(id!==scanId)return
  manual()
 }
}
function clearSensitive(){stopCamera();window.stopQuoteCapture?.()}
function welcome(message='',retry=false){
 clearSensitive()
 current=null
 window.clearM8Home?.()
 home.hidden=page.hidden=el('noticeM8').hidden=true
 page.replaceChildren();home.replaceChildren()
 out.hidden=false
 out.innerHTML='<div id="publicMarket"></div><dialog class="deviceGate" id="deviceGate"><button id="closeDevice" aria-label="關閉">×</button><h2>連結本機分析</h2><p id="pairMessage" role="status"></p><button id="scanPair">掃描電腦上的 QR 碼</button><div id="cameraPane" hidden><video id="pairCamera" muted playsinline webkit-playsinline disablepictureinpicture></video><button id="cancelScan">停止掃描</button></div><button id="retry" hidden>重新讀取</button></dialog>'
 const box=el('deviceGate')
 say(message||'連結你的 M8 裝置，即可使用全市場選股與盤後推薦。',!!message)
 el('retry').hidden=!retry
 el('retry').onclick=()=>load()
 el('scanPair').onclick=scan
 el('cancelScan').onclick=()=>{stopCamera();say('已停止掃描。')}
 el('closeDevice').onclick=()=>box.close()
 box.onclose=stopCamera
 const options=()=>{window.stopQuoteCapture?.();if(!box.open)box.showModal()}
 window.mountBoard(el('publicMarket'),options)
 if(message||location.hash==='#device')options()
}
async function decode(bytes,k){
 const b=new Uint8Array(bytes);if(b.length<37||new TextDecoder().decode(b.slice(0,8))!=='M8BOX023')throw Error('格式不符')
 const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:b.slice(8,20),additionalData:new TextEncoder().encode(root+'|M8BOX023')},k,b.slice(20))
 const stream=new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'))
 const data=await new Response(stream).json()
 if(!data.catalog?.complete||data.catalog.asof!==data.date||!Array.isArray(data.picks)||!data.picks.every(s=>data.stocks[s]))throw Error('資料未齊')
 return data
}
const note=t=>{const n=el('noticeM8');n.hidden=false;n.textContent=t}
async function load(imported,background=false) {
 if(loading)return
 loading=true
 lastCheck=Date.now()
 const seq=generation
 if(!background)clearSensitive()
 const controls=current?[]:[...out.querySelectorAll('button:not([data-live-settings]),input')]
 controls.forEach(b=>b.disabled=true)
 say('正在解鎖行情…')
 try{
  if(self!==top||!window.isSecureContext||!window.crypto?.subtle||!window.DecompressionStream)return welcome('請用新版 Safari 或 Chrome 直接開啟此網址。')
  if(imported!==undefined){
   if(!token(imported))return welcome('配對連結格式不符，請重新掃描。')
   const raw=Uint8Array.from(atob(imported.replaceAll('-','+').replaceAll('_','/')+'='),x=>x.charCodeAt(0))
   imported=''
   stored=false
   try{key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt'])}
   finally{raw.fill(0)}
  }else if(!key){
   const k=await db('get').catch(()=>undefined)
   stored=deviceKey(k)
   key=stored?k:null
  }
  if(!key)return welcome()
  // 先連大盤。取得加密日報和裝置掃描可在同一頁繼續，不開第二條行情連線。
  if(!current && !imported && !location.hash && out.querySelector('.mh-loading') && window.M8Live){
    out.innerHTML='<main class="indexStart"><div id="liveStart"></div><p role="status">正在讀取本機推薦…</p></main>'
    window.M8Live.mount(el('liveStart'),{s:'IX0001',kind:'start'})
  }
  let bytes
  try{
   const response=await fetch('./market.bin?t='+Date.now(),{credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error'})
   if(!response.ok)throw Error()
   bytes=await response.arrayBuffer()
  }catch{
   if(seq!==generation)return
   if(current)return background?undefined:note('同步未完成，請稍後再試')
   return welcome('請檢查網路連線，再按「重新讀取」。',true)
  }
  if(seq!==generation)return
  const data=await decode(bytes,key)
  if(seq!==generation)return
  if(window.M8Latest)await window.M8Latest(data,key,current);else data.scanIssue='裝置功能載入失敗，請重新整理'
  if(seq!==generation)return
  if(current&&data.date<current.date)return background?undefined:note('同步尚未完成')
  if(!stored)stored=await db('put',key).then(()=>db('get')).then(deviceKey,()=>false)
  if(seq!==generation)return
     data.tracked=false
   if(stored && data.localScan && !data.scanIssue && !data.quoteWarning && window.M8Track){
    try{ data.tracked=await window.M8Track.save(data) }catch{}
   }
   if(seq!==generation)return
  if(current&&window.m8HomeComplete(current)&&!window.m8HomeComplete(data)){
   if(!background)note('未取得新的完整掃描')
   return
  }
  const first=!current
  current=data
  if(!first){
   if(!home.hidden)window.syncM8Home?.(current)
   else if(data.tracked)dispatchEvent(new CustomEvent('m8trackchange',{detail:'save'}))
   if(!stored)note('無法儲存配對，請允許網站儲存資料後重新同步。')
   else el('noticeM8').hidden=true
   return
  }
  showMarket()
 }catch{
  if(seq!==generation)return
  if(current){if(!background)note('同步未完成，請稍後再試')}
  else{key=null;stored=false;welcome('無法解鎖，請重新掃描電腦上的配對碼。')}
 }finally{
  loading=false
  controls.forEach(b=>b.disabled=false)
 }
}
const deskRoute=()=>/^#(?:IX0001|IX0043|track|\d{4,6}[A-Z]?)$/i.test(location.hash)
function showMarket(){
 window.unmountBoard?.()
 clearSensitive()
 out.replaceChildren()
 out.hidden=true
 page.replaceChildren();page.hidden=true;el('noticeM8').hidden=true
 if(deskRoute())intraday()
 else{
  window.showM8(current)
  scrollTo(0,0)
  if(location.hash==='#filter')window.openM8Screen?.()
 }
 if(!stored)note('已解鎖，但無法儲存配對。請允許網站儲存資料後按「重新同步」，否則下次需再配對。')
}
window.refreshM8=()=>load()
window.forgetM8=async()=>{
 if(!confirm('解除這個瀏覽器的配對？下次需重新掃碼。'))return
 generation++
 clearSensitive()
 key=current=null
 stored=false
 welcome('正在解除配對…')
 try{await window.M8Forget?.();await db('delete');try{await window.M8Track?.clear()}catch{};location.replace(location.pathname+'?locked=1')}
 catch{welcome('已關閉行情，但未能清除配對，請清除此網站資料。')}
}
window.openStock=s=>{
 if(!current||!/^\d{4,6}[A-Z]?$/.test(s)||!current.list?.some(x=>x.s===s))return false
 history.pushState({desk:true},'',location.pathname+'#'+s)
 intraday(s)
 return true
}
function intraday(id){
 if(!current)return
 const {stocks,catalog,list,date}=current
 const official=current.quotes?.date===date?current.quotes.list:[]
 const quote=s=>list.find(x=>x.s===s)
 const stock=s=>{
  if(!/^\d{4}$/.test(s))return
  const st=stocks[s],it=quote(s)
  if(!it)return
  if(st?.asof!==date||!st.rows?.length){
   const r=official?.find(x=>x.s===s)
   if(it.market!=='OTC'||!r||r.c!==it.c||![r.o,r.h,r.l,r.c].every(x=>x>0))return
   return {single:true,rows:[{d:date,o:r.o,h:r.h,l:r.l,c:r.c,v:r.v/1000,prev:typeof r.change==='number'?r.c/(1+r.change/100):null}]}
  }
  const t=st.rows.at(-1)
  if(catalog.dates[t[0]]!==date||t[4]!==Math.round(it.c*100))return
  const rows=st.rows.slice(-62).map((r,i,a)=>({d:catalog.dates[r[0]],o:r[1]/100,h:r[2]/100,l:r[3]/100,c:r[4]/100,v:r[5],breakBefore:!!i&&(r[6]!==a[i-1][6]||r[0]!==a[i-1][0]+1),prev:i&&r[6]===a[i-1][6]?a[i-1][4]/100:null}))
  if(typeof it.change==='number'&&it.change> -100)rows.at(-1).prev=it.c/(1+it.change/100)
  return {rows,high:t[7]/100,low:t[8]/100,highOn:t[9],highConfirm:t[11],lowOn:t[10],lowConfirm:t[12]}
 }
 window.clearM8Home?.()
 home.hidden=true;page.hidden=true;out.hidden=false
 out.innerHTML='<div id="marketDesk"></div>'
 window.mountBoard(el('marketDesk'),null,{quote,stock,list,get tri(){return current?.tri},screen:()=>window.M8Screen.open(current,s=>window.openStock(s),()=>{})})
 window.scrollTo(0,0)
}
function route(){
 if(!current)return
 if(deskRoute()){
  if(!el('marketDesk'))intraday()
 }else if(home.hidden)showMarket()
 else if(location.hash==='#filter')window.openM8Screen?.()
}
addEventListener('popstate',route)

// 日曆交由技術模組統一判定。13:30 先撤下前次榜單，再等兩市完整日報。
let watchedDay=0,watchTimer
function watch(){
 clearTimeout(watchTimer)
 if(document.hidden)return
 const now=Date.now(),target=window.M8Tech?.picksDay?.()||0
 const changed=!!watchedDay&&target!==watchedDay
 if(current&&!home.hidden)window.syncM8Home?.()
 if(!loading&&current&&key&&target){
  const stale=!window.m8HomeComplete(current,target)
  const elapsed=now-lastCheck
  if(stale&&(changed||elapsed>=300000||elapsed<0))load(undefined,true)
 }
 watchedDay=target
 const local=(now+28800000)%86400000
 const boundary=local<48600000?48600000:86400000
 watchTimer=setTimeout(watch,Math.max(30,Math.min(boundary-local,10000)))
}
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){
  if(el('cameraPane')&&!el('cameraPane').hidden)say('已停止掃描，請按「掃描配對碼」重試。')
  clearSensitive()
 }
 watch()
})
addEventListener('pagehide',()=>{clearTimeout(watchTimer);clearSensitive()})
addEventListener('pageshow',watch)
addEventListener('online',watch)
addEventListener('hashchange',()=>{
 const code=fragmentCode()
 if(!current&&code!==undefined)load(code)
 else if(current)route()
})
watch()
load(fragmentCode())
})();
