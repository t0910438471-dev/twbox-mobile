;(function(){
'use strict'
let current=null
const $=id=>document.getElementById('cap'+id)
const good=n=>Number.isFinite(n)&&n>0
const money=v=>v.toLocaleString('zh-TW',{minimumFractionDigits:2,maximumFractionDigits:2})
const endMedia=s=>s?.getTracks().forEach(t=>{try{t.stop()}catch{}})
function stop(){
 const c=current
 if(!c)return
 current=null
 clearTimeout(c.timer)
 endMedia(c.stream)
 c.stream=null
 c.video.pause()
 c.video.srcObject=null
 c.canvas.width=c.canvas.height=0
 if(c.photo)c.photo.width=c.photo.height=0
 $('File').value=''
 c.rect=c.drag=null
 c.dialog.close()
 c.dialog.remove()
 c.live.remove()
 c.onStop?.()
}
function start(opts={}){
 stop()
 const dialog=document.createElement('dialog'),live=document.createElement('aside')
 dialog.id='capDialog'
 dialog.setAttribute('aria-labelledby','capTitle')
 dialog.innerHTML=`<div class="capTop"><h2 id="capTitle">讀取報價</h2><button id="capCancel" type="button">停止</button></div>
 <div class="capLine"><strong id="capName"></strong><span id="capRef"></span></div>
 <div id="capMenu">
  <p>只選你獲准分析的看盤畫面或截圖。請先隱藏帳戶、交易和個人資料。</p>
  <button id="capDisplay" class="capPrimary" type="button">選擇看盤視窗／分頁</button>
  <button id="capCamera" type="button">用相機對準另一個螢幕</button>
  <button id="capSnapshot" type="button">分析看盤截圖</button>
  <input type="file" id="capFile" hidden accept="image/png,image/jpeg,image/webp" aria-label="選擇一張看盤截圖">
 </div>
 <div id="capPreview" hidden>
  <p id="capGuide">拖曳框選這檔股票的<b>目前成交價</b>，含小數點，避開漲跌與其他數字。可重新框選。</p>
  <div id="capStage"><video id="capVideo" playsinline webkit-playsinline disablepictureinpicture disableremoteplayback muted></video><canvas id="capPhoto" hidden width="0" height="0" aria-label="所選截圖"></canvas><div id="capArea" aria-label="拖曳框選成交價"><div id="capBox" hidden></div></div></div>
  <div class="capRead"><canvas id="capCrop" width="0" height="0" aria-label="成交價局部預覽"></canvas><strong id="capPrice">—</strong></div>
  <button type="button" class="capPrimary" id="capConfirm" disabled>確認價格，開始讀取</button>
 </div>
 <p id="capStatus" role="status"></p>
 <small id="capPrivacy">影像僅在本機辨識，不儲存、不上傳。請保持畫面固定，切到背景即停止。</small>`
 live.id='capLive'
 live.hidden=true
 live.innerHTML=`<div><strong id="capLabel"></strong><span id="capValue"></span></div><button id="capStop" type="button">停止</button>`
 document.body.append(dialog,live)
 const ref=opts.ref,lo=good(opts.low)?opts.low:ref*.9,hi=good(opts.high)?opts.high:ref*1.1
 const name=[opts.name,opts.symbol].filter(Boolean).join(' ')
 const video=$('Video'),canvas=$('Crop'),area=$('Area'),box=$('Box'),accept=$('Confirm')
 const ctx=canvas.getContext('2d',{willReadFrequently:true})
 const c=current={dialog,live,video,canvas,onStop:opts.onStop,run:false}
 const status=t=>{$('Status').textContent=t}
 $('Name').textContent=name
 $('Label').textContent='辨識中 · '+name
 $('Ref').textContent=good(ref)?'參考價 '+money(ref):'缺少參考價'
 $('Cancel').onclick=$('Stop').onclick=stop
 dialog.oncancel=e=>{e.preventDefault();stop()}
 dialog.onclose=()=>{if(current===c&&!c.run)stop()}
 dialog.showModal()
 const media=navigator.mediaDevices
 const available=good(ref)&&good(lo)&&good(hi)&&lo<=ref&&hi>=ref&&typeof window.readM8Number==='function'
 $('Display').hidden=!media?.getDisplayMedia
 $('Camera').hidden=!media?.getUserMedia
 $('Snapshot').hidden=typeof opts.onSnapshot!=='function'||typeof window.createImageBitmap!=='function'
 if($('Display').hidden)$('Snapshot').className='capPrimary'
 if(!available||!media?.getDisplayMedia&&!media?.getUserMedia&&$('Snapshot').hidden){
  $('Menu').hidden=true
  status(!good(ref)?'缺少當日參考價，無法檢查價格範圍。':!available?'讀價功能尚未就緒，請重新載入。':'請用支援畫面分享或相機的瀏覽器，以安全連線開啟。')
  return
 }
 const input=$('File'),photo=$('Photo')
 c.photo=photo
 $('Snapshot').onclick=()=>{
  if(current!==c||c.pending||c.stream||c.still)return
  input.value=''
  c.choosing=true
  input.click()
 }
 input.oncancel=()=>{c.choosing=false}
 input.onchange=async()=>{
  c.choosing=false
  if(current!==c||c.pending||c.stream||c.still||input.files?.length!==1){input.value='';return}
  const file=input.files[0]
  input.value=''
  c.pending=true
  $('Menu').hidden=true
  let bitmap
  try{
   const head=new Uint8Array(await file.slice(0,12).arrayBuffer())
   const eq=(i,...sig)=>sig.every((b,j)=>head[i+j]===b)
   const safe=file.type==='image/png'&&eq(0,137,80,78,71,13,10,26,10)||
    file.type==='image/jpeg'&&eq(0,255,216,255)||
    file.type==='image/webp'&&eq(0,82,73,70,70)&&eq(8,87,69,66,80)
   if(current!==c)return
   if(!safe||file.size>20*1024*1024)throw Error()
   bitmap=await createImageBitmap(file)
   if(current!==c)return
   if(document.hidden)return stop()
   const w=bitmap.width,h=bitmap.height
   if(!w||!h||w*h>16777216||Math.max(w,h)>8192)throw Error()
   photo.width=w
   photo.height=h
   photo.getContext('2d').drawImage(bitmap,0,0)
   c.still=true
   photo.hidden=false
   video.hidden=true
   $('Preview').hidden=false
   $('Title').textContent='分析看盤截圖'
   $('Cancel').textContent='取消'
   $('Guide').textContent='框選截圖上的成交價，含小數點，避開漲跌與其他數字。可重新框選。'
   $('Privacy').textContent='僅分析這張截圖，價格不會自動更新。影像只在本機處理，關閉後清除。'
   accept.textContent='確認截圖價格，分析一次'
   status('請核對截圖中的股票與時間。')
  }catch{
   if(current!==c)return
   photo.width=photo.height=0
   $('Menu').hidden=false
   status('無法讀取。請選一張 PNG、JPEG 或 WebP 截圖，過大時請先裁切。')
  }finally{bitmap?.close();c.pending=false}
 }
 const width=()=>c.still?photo.width:video.videoWidth
 const height=()=>c.still?photo.height:video.videoHeight
 function allowed(track){
  return c.camera||['window','browser'].includes(track.getSettings?.().displaySurface)
 }
 async function request(camera){
  if(c.pending||current!==c||c.stream||c.still)return
  c.choosing=false
  c.pending=true
  c.camera=camera
  status(camera?'請允許相機權限。':'請選擇單一視窗或分頁，不能分享整個螢幕。')
  $('Menu').hidden=true
  let src
  try{
   src=await (camera?media.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1920}},audio:false}):
    media.getDisplayMedia({video:true,audio:false,monitorTypeSurfaces:'exclude',selfBrowserSurface:'exclude',surfaceSwitching:'exclude',systemAudio:'exclude'}))
   if(current!==c||document.hidden){endMedia(src);if(current===c)stop();return}
   const track=src.getVideoTracks()[0]
   if(!track||src.getTracks().length!==1||!allowed(track)){
    endMedia(src)
    $('Menu').hidden=false
    status('已停止分享。請只選單一視窗或分頁，不支援整個螢幕或不明來源。')
    return
   }
   c.stream=src
   c.track=track
   track.onended=track.onmute=()=>{if(current===c&&c.stream===src)stop()}
   video.muted=true
   video.srcObject=src
   $('Preview').hidden=false
   status('請核對股票代號後框選價格。')
   await video.play()
   if(current!==c)return
   video.onresize=()=>{if(current===c&&c.rect&&(video.videoWidth!==c.rect.w||video.videoHeight!==c.rect.h))stop()}
  }catch{
   endMedia(src)
   if(current!==c)return
   c.stream=null
   video.srcObject=null
   $('Preview').hidden=true
   $('Menu').hidden=false
   status(camera?'無法開啟相機，請檢查權限後再試。':'未分享畫面。請重新選擇視窗或分頁。')
  }finally{c.pending=false}
 }
 $('Camera').onclick=()=>request(true)
 $('Display').onclick=()=>request(false)
 const xy=e=>{
  const b=area.getBoundingClientRect(),limit=x=>Math.max(0,Math.min(1,x))
  return [limit((e.clientX-b.left)/b.width),limit((e.clientY-b.top)/b.height)]
 }
 function reset(msg){
  c.candidate=c.ready=null
  c.hits=0
  accept.disabled=true
  $('Price').textContent='—'
  if(c.run)$('Value').textContent='— · '+msg
  else status(msg)
 }
 area.onpointerdown=e=>{
  if(!e.isPrimary||e.button!==0||c.run||!width()||!height())return
  clearTimeout(c.timer)
  c.rect=null
  canvas.width=canvas.height=0
  box.hidden=true
  c.drag={start:xy(e),id:e.pointerId}
  area.setPointerCapture(e.pointerId)
  reset('框住完整價格後放開。')
 }
 function draw(e){
  if(c.drag?.id!==e.pointerId)return
  const [u,v]=c.drag.start,[p,q]=xy(e),x=Math.min(u,p),y=Math.min(v,q),a=Math.abs(u-p),b=Math.abs(v-q)
  Object.assign(box.style,{left:x*100+'%',top:y*100+'%',width:a*100+'%',height:b*100+'%'})
  box.hidden=false
  return {x,y,a,b}
 }
 area.onpointermove=draw
 area.onpointercancel=()=>{c.drag=null;box.hidden=true;reset('請重新框選。')}
 area.onpointerup=e=>{
  const r=draw(e)
  if(!r)return
  c.drag=null
  const w=width(),h=height()
  if(r.a*w<12||r.b*h<8||r.a*r.b>.35||r.a*w<r.b*h*.75){
   box.hidden=true
   return reset('請縮放畫面後，只框選一個完整價格。')
  }
  const f=Math.min(1,900/(r.a*w),320/(r.b*h))
  canvas.width=Math.round(r.a*w*f)
  canvas.height=Math.round(r.b*h*f)
  c.rect={w,h,x:r.x*w,y:r.y*h,a:r.a*w,b:r.b*h}
  c.frame=null
  c.last=performance.now()
  if(c.still){reset('正在辨識截圖…');return readStill()}
  reset('正在核對連續讀值…')
  sample()
 }
 function verify(result){
  if(!result||!good(result.value)||!Number.isFinite(result.confidence)||result.confidence<.85||result.confidence>1)return null
  const s=String(result.text??'').trim()
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(s)||Number(s.replaceAll(',',''))!==result.value)return null
  const v=result.value
  if(v<lo-1e-7||v>hi+1e-7)return null
  return v
 }
 async function readStill(){
  const r=c.rect
  try{
   ctx.drawImage(photo,r.x,r.y,r.a,r.b,0,0,canvas.width,canvas.height)
   const value=verify(await window.readM8Number(canvas))
   if(current!==c||r!==c.rect)return
   if(value===null)return reset('讀值不明或超出範圍，請重新框選截圖價格。')
   c.ready=value
   $('Price').textContent=money(value)
   accept.disabled=false
   status('核對成交價後分析一次。這是截圖價格，不會自動更新。')
  }catch{if(current===c&&r===c.rect)reset('無法辨識，請重新框選。')}
 }
 async function sample(){
  const r=c.rect
  if(current!==c||!r)return
  if(document.hidden||!allowed(c.track)||c.track.readyState==='ended'||r.w!==video.videoWidth||r.h!==video.videoHeight)return stop()
  try{
   if(video.readyState<2||video.currentTime===c.frame){
    if(performance.now()-c.last>1650)reset('等待新畫面')
   }else{
    c.frame=video.currentTime
    c.last=performance.now()
    ctx.drawImage(video,r.x,r.y,r.a,r.b,0,0,canvas.width,canvas.height)
    const result=await window.readM8Number(canvas)
    if(current!==c||c.rect!==r)return
    if(document.hidden)return stop()
    const v=verify(result)
    if(v===null||performance.now()-c.last>1650)reset('讀值不明或超出範圍')
    else{
     if(v!==c.candidate)reset('核對中')
     c.candidate=v
     if(++c.hits>=2){
      c.ready=v
      if(c.run){
       $('Value').textContent=money(v)+' · 影像讀值'
       $('Value').className=v>ref?'capUp':v<ref?'capDown':''
       opts.onValue?.(v)
      }else{
       $('Price').textContent=money(v)
       status('請確認股票與成交價都正確，再開始讀取。')
       accept.disabled=false
      }
     }
    }
   }
  }catch{if(current===c&&r===c.rect)reset('無法辨識')}
  if(current===c&&r===c.rect)c.timer=setTimeout(sample,c.run?500:300)
 }
 accept.onclick=()=>{
  if(current!==c||!good(c.ready)||document.hidden)return
  if(c.still){
   const value=c.ready
   c.onStop=null
   stop()
   opts.onSnapshot?.(value)
   return
  }
  if(performance.now()-c.last>1650)return
  c.run=true
  dialog.close()
  live.hidden=false
  reset('核對中')
 }
}
window.startQuoteCapture=start
window.stopQuoteCapture=stop
document.addEventListener('visibilitychange',()=>{if(document.hidden&&!current?.choosing)stop()})
document.addEventListener('freeze',stop)
for(const event of ['pagehide','popstate','hashchange'])window.addEventListener(event,stop)
})();
