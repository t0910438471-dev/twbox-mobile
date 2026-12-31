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
 window.webTarget=window.webSnapshot=undefined
 home.hidden=page.hidden=el('noticeM8').hidden=true
 page.replaceChildren();home.replaceChildren()
 out.hidden=false
 out.innerHTML='<div id="publicMarket"></div><dialog class="deviceGate" id="deviceGate"><button id="closeDevice" aria-label="關閉">×</button><h2>連結本機分析</h2><p id="pairMessage" role="status"></p><button id="scanPair">掃描電腦上的 QR 碼</button><div id="cameraPane" hidden><video id="pairCamera" muted playsinline webkit-playsinline disablepictureinpicture></video><button id="cancelScan">停止掃描</button></div><button id="retry" hidden>重新讀取</button></dialog>'
 const box=el('deviceGate')
 say(message||'連結你的 M8 裝置，即可使用原本的全市場選股與歷史分析。',!!message)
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
async function load(imported) {
 if(loading)return
 loading=true
 const seq=generation
 clearSensitive()
 const controls=[...out.querySelectorAll('button:not([data-live-settings]),input')]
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
   if(current)return note('更新未完成，仍顯示上次資料')
   return welcome('請檢查網路連線，再按「重新讀取」。',true)
  }
  if(seq!==generation)return
  const data=await decode(bytes,key)
  if(seq!==generation)return
  if(window.M8Latest)await window.M8Latest(data,key,current);else data.scanIssue='裝置功能載入失敗，請重新整理'
  if(seq!==generation)return
  if(current&&data.date<current.date)return note('網頁同步中，保留較新的行情')
  if(!stored)stored=await db('put',key).then(()=>db('get')).then(deviceKey,()=>false)
  if(seq!==generation)return
     data.tracked=false
   if(stored && data.localScan && !data.scanIssue && !data.quoteWarning && window.M8Track){
    try{ data.tracked=await window.M8Track.save(data) }catch{}
   }
   if(seq!==generation)return
   lastCheck=Date.now()
  if((!page.hidden||!out.hidden&&current)&&current){if(data.date>current.date||data.quotes?.date>(current.quotes?.date||current.date))note('已更新，返回大盤查看最新行情。');current=data;return}
  current=data
  showMarket()
 }catch{
  if(seq!==generation)return
  if(current)note('更新失敗，保留原畫面')
  else{key=null;stored=false;welcome('無法解鎖，請重新掃描電腦上的配對碼。')}
 }finally{
  loading=false
  controls.forEach(b=>b.disabled=false)
 }
}
function showMarket(){
 window.unmountBoard?.()
 clearSensitive()
 out.replaceChildren()
 out.hidden=true
 page.replaceChildren();page.hidden=true;el('noticeM8').hidden=true
 window.showM8(current);scrollTo(0,0);if(/^#(?:IX0001|track|\d{4})$/i.test(location.hash))intraday()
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
window.openStock=(s,date)=>{
 const snapshot=current
 if(!snapshot?.stocks[s])return
 window.webTarget={s,date}
 window.webSnapshot=f=>f==='catalog.json'?snapshot.catalog:snapshot.stocks[/^data\/(\d{4})\.json$/.exec(f)?.[1]]
 home.hidden=true;page.hidden=false
 page.innerHTML='<nav class="backBar"><button id="toHome">‹　大盤首頁</button><b>個股智慧分析</b><a id="tapeStock" class="tapeNav" href="./quotes/">盤中分析</a></nav><div id="liveDetail"></div><iframe title="個股智慧分析" id="analysis" src="./smart/index.html"></iframe>'
 el('tapeStock').href='./quotes/#'+encodeURIComponent(s)
 el('toHome').onclick=()=>history.back()
 history.pushState({stock:s},'',location.pathname);watchDetail(s,date);scrollTo(0,0)
}
let lastDetail=null
function watchDetail(s,d){
 lastDetail={s,d}
 if(!el('liveDetail')||page.hidden)return
 const source=current?.stocks?.[s]
 if(!source||Number(d)!==current.date){window.M8Live?.detach();return}
 const r=source.rows.at(-1)
 window.M8Live?.mount(el('liveDetail'),{s,kind:'detail',name:current.list.find(x=>x.s===s)?.name||s,basis:{c:r[4]/100,high:r[7]/100,low:r[8]/100,next:current.market.next}})
}
window.stockChanged=(s,d)=>{watchDetail(s,d);if(el('tapeStock')&&/^\d{4}$/.test(s))el('tapeStock').href='./quotes/#'+s;if(history.state?.stock&&s!==history.state.stock)history.replaceState({stock:s},'',location.pathname)}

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
  const rows=st.rows.slice(-62).map((r,i,a)=>({d:catalog.dates[r[0]],o:r[1]/100,h:r[2]/100,l:r[3]/100,c:r[4]/100,v:r[5],prev:i&&r[6]===a[i-1][6]?a[i-1][4]/100:null}))
  if(typeof it.change==='number'&&it.change> -100)rows.at(-1).prev=it.c/(1+it.change/100)
  return {rows,high:t[7]/100,low:t[8]/100,highOn:t[9],highConfirm:t[11],lowOn:t[10],lowConfirm:t[12]}
 }
 home.hidden=true;page.hidden=true;out.hidden=false
 out.innerHTML='<div id="marketDesk"></div>'
 window.mountBoard(el('marketDesk'),null,{quote,stock,list})
 window.scrollTo(0,0)
}
document.addEventListener('click',e=>{
 const a=e.target.closest('a[href^="./quotes/"]')
 if(!current||!a||e.defaultPrevented||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.button!==0)return
 e.preventDefault()
 const id=a.hash.slice(1)||'IX0001'
 history.pushState({desk:true},'',location.pathname+'#'+id)
 intraday(id)
})
addEventListener('popstate',e=>{
 if(!current)return
 if(e.state?.desk){intraday();return}
 if(e.state?.stock&&el('analysis')){
  window.unmountBoard?.();out.replaceChildren();out.hidden=true;home.hidden=true;page.hidden=false;if(lastDetail)watchDetail(lastDetail.s,lastDetail.d);return
 }
 showMarket()
})
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){if(el('cameraPane')&&!el('cameraPane').hidden)say('已停止掃描，請按「掃描配對碼」重試。');clearSensitive()}
 else if(current&&key&&page.hidden&&out.hidden&&Date.now()-lastCheck>60000)load()
})
addEventListener('pagehide',clearSensitive)
addEventListener('hashchange',()=>{
 const code=fragmentCode()
 if(!current&&code!==undefined)load(code)
})
load(fragmentCode())
})();
