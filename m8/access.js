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
 if(!h)return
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
function manual(text='',focus=true) {
 stopCamera()
 el('pastePane').hidden=false
 el('pastePair').hidden=true
 const input=el('pairInput')
 input.value=''
 say(text||'請貼上完整配對連結，或 43 字元配對碼。',!!text)
 if(focus)input.focus({preventScroll:true})
}
function invalid() {
 say('連結格式不符。請用手機相機複製 QR 碼的完整連結，再貼一次。',true)
}
function submitPair() {
 if(loading)return
 const input=el('pairInput'), code=token(input.value)
 input.value=''
 if(!code){invalid();input.focus();return}
 input.blur()
 load(code)
}
async function scan() {
 if(loading)return
 stopCamera()
 const id=scanId
 const video=el('pairCamera')
 el('pairInput').value=''
 el('pastePane').hidden=true
 el('pastePair').hidden=false
 let detector
 try {if(window.BarcodeDetector)detector=new window.BarcodeDetector({formats:['qr_code']})}catch{}
 if(!navigator.mediaDevices?.getUserMedia||(!detector&&!window.jsQR))
  return manual('這個瀏覽器無法掃碼，請改貼配對連結。',false)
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
   if(id===scanId)manual('相機已中斷。請重新掃描或貼上配對連結。',false)
  }
  video.muted=true
  video.srcObject=source
  await video.play()
  if(id!==scanId)return
  say('請將電腦上的配對碼置於畫面中央。')
  const start=Date.now()
  async function read() {
   if(id!==scanId)return
   if(Date.now()-start>90000)return manual('掃描逾時。請重新掃描或貼上配對連結。',false)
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
   }catch{if(id===scanId)manual('掃描失敗。請重新掃描或貼上配對連結。',false)}
  }
  read()
 }catch(e){
  if(id!==scanId)return
  manual(e?.name==='NotAllowedError'?'未授權相機。你可以直接貼上連結，或在瀏覽器設定允許使用相機後再掃描。':'無法啟動相機。請關閉其他使用相機的應用程式，或改貼配對連結。',false)
 }
}
function clearSensitive() {
 stopCamera()
 if(el('pairInput'))el('pairInput').value=''
}
function welcome(message='',retry=false) {
 clearSensitive()
 current=null
 window.webTarget=window.webSnapshot=undefined
 home.hidden=page.hidden=el('noticeM8').hidden=true
 page.replaceChildren()
 home.replaceChildren()
 out.hidden=false
 out.innerHTML=`<main class="unlock">
  <div class="m8brand"><b>M8</b> 台股智慧分析</div>
  <a class="tapeOpen" href="./quotes/">即時看盤<span>免配對進入　›</span></a>
  <section>
   <div class="shield"><svg width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 15v3"/></svg></div>
   <h1>${retry?'暫時無法讀取':'配對盤後分析'}</h1>
   <p id="pairMessage" role="status" aria-live="polite"></p>
   <div class="pairButtons">
    <button type="button" id="scanPair"><svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6M2 12h20"/></svg>掃描配對碼</button>
    <div id="cameraPane" hidden>
     <video id="pairCamera" muted playsinline webkit-playsinline disablepictureinpicture aria-label="配對碼掃描畫面"></video>
     <button type="button" id="cancelScan" class="mutedPair">停止掃描</button>
    </div>
    <button type="button" id="pastePair" class="mutedPair">貼上配對連結</button>
    <div id="pastePane" hidden>
     <label for="pairInput">貼上配對連結</label>
     <input id="pairInput" type="password" placeholder="完整連結或配對碼" aria-describedby="pasteHint" autocomplete="off" spellcheck="false" autocapitalize="none" autocorrect="off" enterkeyhint="done">
     <p id="pasteHint">用手機內建相機對準電腦上的 QR 碼，長按連結選「複製」，再回來貼上。</p>
     <button type="button" id="submitPair">配對並開啟</button>
    </div>
    <button type="button" id="retry" class="retryPair">重新讀取</button>
   </div>
   <details><summary>為什麼主畫面還要配對？</summary>
    <p>手機主畫面與瀏覽器可能各自儲存配對。請從主畫面圖示開啟 M8，再在這裡配對一次。請勿轉傳配對碼。</p>
   </details>
  </section>
  <footer>M8.27　·　請勿分享配對碼</footer>
 </main>`
 say(message||'在電腦開啟 M8，點「手機配對」，再從這裡掃描 QR 碼。',!!message)
 el('retry').onclick=()=>load()
 el('scanPair').onclick=scan
 el('cancelScan').onclick=()=>{stopCamera();say('已停止掃描。可重新掃描或貼上配對連結。')}
 el('pastePair').onclick=()=>manual()
 el('submitPair').onclick=submitPair
 el('pairInput').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();submitPair()}}
 el('pairInput').onpaste=e=>{
  if(!e.clipboardData)return
  const value=e.clipboardData.getData('text/plain')
  if(!value)return
  e.preventDefault()
  const input=el('pairInput')
  input.value=token(value)?value:''
  if(!input.value)invalid()
  else say('已貼上，請按「配對並開啟」。')
 }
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
 const controls=[...out.querySelectorAll('button,input')]
 controls.forEach(b=>b.disabled=true)
 say('正在解鎖行情…')
 try{
  if(self!==top||!window.isSecureContext||!window.crypto?.subtle||!window.DecompressionStream)return welcome('請用新版 Safari 或 Chrome 直接開啟此網址。')
  if(imported!==undefined){
   if(!token(imported))return welcome('配對連結格式不符，請重新掃描或貼上完整連結。')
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
  if(!page.hidden&&current){if(data.date>current.date||data.quotes?.date>(current.quotes?.date||current.date))note('已更新，返回大盤查看最新行情。');current=data;return}
  current=data
  showMarket()
 }catch{
  if(seq!==generation)return
  if(current)note('更新失敗，保留原畫面')
  else{key=null;stored=false;welcome('無法解鎖，請重新掃描電腦上的配對碼，或貼上完整連結。')}
 }finally{
  loading=false
  controls.forEach(b=>b.disabled=false)
 }
}
function showMarket(){
 clearSensitive()
 out.replaceChildren()
 out.hidden=true
 page.replaceChildren();page.hidden=true;el('noticeM8').hidden=true
 window.showM8(current);scrollTo(0,0)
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
 page.innerHTML='<nav class="backBar"><button id="toHome">‹　大盤首頁</button><b>個股智慧分析</b><a id="tapeStock" class="tapeNav" href="./quotes/">即時看盤</a></nav><iframe title="個股智慧分析" id="analysis" src="./smart/index.html"></iframe>'
 el('tapeStock').href='./quotes/#'+encodeURIComponent(s)
 el('toHome').onclick=()=>history.back()
 history.pushState({stock:s},'',location.pathname);scrollTo(0,0)
}
window.stockChanged=(s,d)=>{if(el('tapeStock')&&/^\d{4}$/.test(s))el('tapeStock').href='./quotes/#'+s;if(history.state?.stock&&s!==history.state.stock)history.replaceState({stock:s},'',location.pathname)}
addEventListener('popstate',()=>{if(current)showMarket()})
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){if(el('cameraPane')&&!el('cameraPane').hidden)say('已停止掃描，請按「掃描配對碼」重試。');clearSensitive()}
 else if(current&&key&&page.hidden&&Date.now()-lastCheck>60000)load()
})
addEventListener('pagehide',clearSensitive)
addEventListener('hashchange',()=>{
 const code=fragmentCode()
 if(!current&&code!==undefined)load(code)
})
load(fragmentCode())
})();
