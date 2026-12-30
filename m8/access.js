'use strict';
(()=>{
const root='https://t0910438471-dev.github.io/twbox-mobile/m8/',el=id=>document.getElementById(id),out=el('access'),home=el('home'),page=el('stockPage')
const fragment=location.hash.slice(1)
if(fragment)history.replaceState(null,'',location.pathname)
let current,key,loading=false,stored=false,lastCheck=0
function db(method,k){
 return new Promise((resolve,reject)=>{
  const r=indexedDB.open('M8-browser-pair-v1',1)
  r.onupgradeneeded=()=>r.result.createObjectStore('devices')
  r.onerror=r.onblocked=()=>reject(Error('無法存取此瀏覽器的配對'))
  r.onsuccess=()=>{const d=r.result;try{
   const tx=d.transaction('devices',method==='get'?'readonly':'readwrite'),s=tx.objectStore('devices')
   const q=method==='put'?s.put(k,'main'):method==='get'?s.get('main'):s.delete('main')
   tx.oncomplete=()=>{d.close();resolve(q.result)};tx.onabort=()=>{d.close();reject(Error('配對儲存失敗'))}
  }catch(e){d.close();reject(e)}}
 })
}
function welcome(note='',retry=false){
 home.hidden=page.hidden=true;out.hidden=false
 out.innerHTML='<main class="unlock"><div class="m8brand"><b>M8</b> 台股智慧分析</div><section><span class="shield"><svg width="29" height="29" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 15v3"/></svg></span><h1>'+(retry?'暫時無法讀取':'配對這台裝置')+'</h1><p id="pairMessage"></p><ol><li>電腦開啟 M8，按「手機配對」</li><li>用手機相機掃描電腦上的 QR 碼</li><li>在同一個瀏覽器加入書籤</li></ol><button id="retry">重新讀取</button></section><footer>加密行情　·　僅供模擬研究</footer></main>'
 el('pairMessage').textContent=note||'首次掃碼，往後可直接開啟。'
 el('retry').onclick=()=>load()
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
async function load(imported){
 if(loading)return
 loading=true
 try{
  if(self!==top||!window.isSecureContext||!crypto.subtle||!window.DecompressionStream)return welcome('請用新版 Safari 或 Chrome 直接開啟此網址。')
  if(imported&&/^pair=[\w-]{43}$/.test(imported)){
   const raw=Uint8Array.from(atob(imported.slice(5).replaceAll('-','+').replaceAll('_','/')+'='),x=>x.charCodeAt(0))
   key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);raw.fill(0)
  }else if(!key){key=await db('get').catch(()=>null);stored=!!key}
  if(!key)return welcome()
  let response
  try{response=await fetch('./market.bin?t='+Date.now(),{credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error'});if(!response.ok)throw Error()}
  catch{if(current)return note('更新未完成，仍顯示上次資料');return welcome('請檢查網路連線，稍後再試。',true)}
  const data=await decode(await response.arrayBuffer(),key)
  if(current&&data.date<current.date)return note('網頁同步中，保留較新的行情')
  if(!stored)stored=await db('put',key).then(()=>true,()=>false)
  lastCheck=Date.now()
  if(!page.hidden&&current){if(data.date>current.date)note('已更新，返回大盤查看最新行情。');current=data;return}
  current=data;showMarket()
  if(!stored)note('此瀏覽器未保留配對，下次請重新掃碼。')
 }catch{if(current)note('更新失敗，保留原畫面');else{key=null;welcome('無法解鎖，請重新掃描電腦上的配對碼。',true)}}
 finally{loading=false}
}
function showMarket(){
 page.replaceChildren();page.hidden=true;el('noticeM8').hidden=true
 window.showM8(current);scrollTo(0,0)
}
window.refreshM8=()=>load()
window.forgetM8=async()=>{
 if(!confirm('解除這個瀏覽器的配對？下次需重新掃碼。'))return
 try{await db('delete');location.replace(location.pathname+'?locked=1')}catch{note('未能解除，請清除此網站資料。')}
}
window.openStock=(s,date)=>{
 const snapshot=current
 if(!snapshot?.stocks[s])return
 window.webTarget={s,date}
 window.webSnapshot=f=>f==='catalog.json'?snapshot.catalog:snapshot.stocks[/^data\/(\d{4})\.json$/.exec(f)?.[1]]
 home.hidden=true;page.hidden=false
 page.innerHTML='<nav class="backBar"><button id="toHome">‹　大盤首頁</button><b>個股智慧分析</b><i>M8</i></nav><iframe title="個股智慧分析" id="analysis" src="./smart/index.html"></iframe>'
 el('toHome').onclick=()=>history.back()
 history.pushState({stock:s},'',location.pathname);scrollTo(0,0)
}
window.stockChanged=(s,d)=>{if(history.state?.stock&&s!==history.state.stock)history.replaceState({stock:s},'',location.pathname)}
addEventListener('popstate',()=>{if(current)showMarket()})
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&key&&page.hidden&&Date.now()-lastCheck>60000)load()})
load(fragment)
})();