'use strict'
const ok=(v,s)=>{if(!v)throw Error(s||'資料未通過驗證')},numDate=s=>+s.replaceAll('-','')
const pretty=d=>String(d).replace(/^(....)(..)(..)$/,'$1-$2-$3')
const notify=text=>postMessage({status:text})
let store,ledgerKey,ledger,model,busy=false
function openDB(){
 return new Promise((resolve,reject)=>{
 const r=indexedDB.open('twbox-independent-773',1)
 r.onupgradeneeded=()=>r.result.createObjectStore('cache')
 r.onerror=()=>reject(Error('無法開啟手機儲存空間，請使用一般瀏覽模式'))
 r.onsuccess=()=>{store=r.result;resolve()}
 })
}
function cache(k,v,expected){
 return new Promise((resolve,reject)=>{
 const write=v!==undefined,tx=store.transaction('cache',write?'readwrite':'readonly'),s=tx.objectStore('cache')
 const r=s.get(k)
 r.onsuccess=()=>{
 if(!write)return
 if(expected!==undefined&&JSON.stringify(r.result??{capital:1000000,orders:[]})!==expected)return tx.abort()
 s.put(v,k)
 }
 tx.oncomplete=()=>resolve(r.result)
 tx.onabort=()=>reject(Error('資料未儲存。請確認容量、關閉重複分頁後再重開。'))
 })
}
async function get(url,asJSON=true,optional=false){
 for(let attempt=0;attempt<2;attempt++){
 const timer=new AbortController(),id=setTimeout(()=>timer.abort(),20000)
 try{
 const res=await fetch(url,{signal:timer.signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-cache'})
 if(optional&&res.status===404)return null
 if(res.status===429||res.status===402)throw Error('免費來源已限流，請稍後再試')
 ok(res.ok,'行情服務暫時無法使用 '+res.status)
 if(!asJSON)return await res.text()
 const v=await res.json()
 ok(v.status===200&&Array.isArray(v.data),'行情格式或免費額度異常')
 return v.data
 }catch(e){if(attempt||e.message.includes('限流'))throw e;await new Promise(r=>setTimeout(r,800))}
 finally{clearTimeout(id)}
 }
}
const fin=(ds,id,start)=>get('https://api.finmindtrade.com/api/v4/data?dataset='+ds+(id?'&data_id='+id:'')+(start?'&start_date='+start:''))
const today=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10)
const toBar=r=>({d:numDate(r.date),h:Math.round(r.max*100),l:Math.round(r.min*100),c:Math.round(r.close*100)})
const keyDate=d=>String(+d-19110000)
const valid=(o,h,l,c,v)=>l>0&&l<=Math.min(o,c)&&h>=Math.max(o,c)&&v>0&&[o,h,l,c,v].every(Number.isFinite)
async function pool(items,n,fn){
 let i=0,err
 await Promise.all(Array.from({length:n},async()=>{while(i<items.length&&!err){const j=i++;try{await fn(items[j],j)}catch(e){err=e}}}))
 if(err)throw err
}
async function series(opts,refresh){
 const tm=new Date(Date.now()+28800000).toISOString().slice(11,16),keyTime=today()+'-'+['16:30','18:30','20:30'].filter(t=>tm>=t).length
 const stamp=await cache('stamp:'+opts.id),last=await cache('ready:'+opts.id)
 const online=refresh||(!last||stamp!==keyTime)
 let market,delay=''
 if(online)try{
 notify('正在核對加權指數交易日…')
 const data=await fin('TaiwanStockPrice','TAIEX','2011-12-19')
 market=data.filter(r=>r.stock_id==='TAIEX'&&r.date<=today()).map(toBar)
 ok(market.length>2000&&market.every((x,i)=>x.l>0&&x.l<=x.c&&x.c<=x.h&&(!i||x.d>market[i-1].d)),'指數日期異常')
 if(last)ok(market.at(-1).d>=last.end,'來源日期落後，保留手機資料')
 }catch(e){if(!last)throw e;delay='行情暫時無法連線，沿用上次完整資料。'}
 if(!market||last&&market.at(-1).d===last.end){
 ok(last,'暫無本機快取')
 if(market)await cache('stamp:'+opts.id,keyTime)
 return {...last,delay}
 }
 try{
 let result
 if(opts.mode==='all')result=await broad(opts,market,last)
 else result=await chosen(opts,market,last)
 ok(!last||result.end>=last.end,'資料日期倒退')
 await cache('ready:'+opts.id,result);await cache('stamp:'+opts.id,keyTime)
 return result
 }catch(e){
 if(!last)throw e
 return {...last,delay:'更新未完成，沿用先前完整資料。'+e.message}
 }
}
async function chosen(opts,market,last){
 const codes=opts.codes
 const end=market.at(-1).d
 const names=last?.names||{}
 if(!last)try{
 for(const r of await fin('TaiwanStockInfo'))if(codes.includes(r.stock_id))names[r.stock_id]=String(r.stock_name).slice(0,25)
 }catch{}
 let done=0
 await pool(codes,3,async code=>{
 const key='stock:'+code
 let pack=await cache(key)
 if(!pack||pack.end<end){
 const since=pack?pretty(pack.end):'2011-12-19'
 const bars=await fin('TaiwanStockPrice',code,since),events=await fin('TaiwanStockDividendResult',code,since)
 const days=pack?.days||{},actions=pack?.actions||{}
 for(const r of bars){
 ok(r.stock_id===code,'股號資料不符')
 const d=numDate(r.date)
 if(d>end||!valid(r.open,r.max,r.min,r.close,r.Trading_Volume))continue
 days[d]=[...([r.open,r.max,r.min,r.close].map(x=>Math.round(x*100))),r.Trading_Volume]
 }
 for(const r of events)if(r.stock_id===code&&r.before_price>0&&r.after_price>0)actions[numDate(r.date)]=r.after_price/r.before_price
 ok(Object.keys(days).length>0,'查無股號 '+code+' 的有效日線')
 pack={days,actions,end}
 await cache(key,pack)
 }
 notify('下載個股日線與除權息　'+(++done)+' / '+codes.length)
 })
 return {idx:market,end,names,first:market[0].d}
}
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
async function broad(opts,market,last){
 let i=market.length-1
 while(i>=market.length-6&&!await oneDay(market[i].d))i--
 ok(i>=market.length-6,'近六日沒有完整上市上櫃日檔，請切換自選股')
 const end=market[i].d,base=last?market.findIndex(x=>x.d===last.first):Math.max(0,i-opts.span-39)
 ok(base>=0)
 const window=market.slice(base,i+1)
 let n=0
 await pool(window,3,async x=>{
 ok(await oneDay(x.d),'兩個市場未齊 '+pretty(x.d)+'，未跨日補價')
 notify('正在整理盤後資料　'+(++n)+' / '+window.length+' 日')
 })
 return {idx:market.slice(0,i+1),first:window[0].d,end,lag:end!==market.at(-1).d}
}
function reader(file){
 let pos=8
 return async function block(){
 const size=new DataView(await file.slice(pos,pos+4).arrayBuffer()).getUint32(0,true)
 pos+=4;ok(size&&pos+size<=file.size,'研究檔損壞')
 const b=file.slice(pos,pos+size);pos+=size
 return new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
 }
}
async function localPack(file){
 ok(file&&file.size<130000000&&(await file.slice(0,8).text())==='TWBOX773','請選用完整的 .twbox 研究檔')
 const block=reader(file),meta=JSON.parse(new TextDecoder().decode(await block()))
 ok(meta.version===1&&meta.B===3669&&meta.idx.length<=6000,'資料版本不符')
 return {...meta,block,first:meta.idx[0].d,end:meta.idx.at(-1).d}
}


const manifest={"version":1,"base":20261221,"parts":[{"name":"history-00.bin","size":6000028,"sha":"fb4f9fe159d551622b8fbc703dd2c187a4cef486d155924a39c2e0083e4bdbda"},{"name":"history-01.bin","size":6000028,"sha":"c4a467848aee72d56dfde051dc4a9ec02d96263de5c8f3ba39fbaa499abd0fd0"},{"name":"history-02.bin","size":6000028,"sha":"0b0c1443ea10c463b0d01297909484005e7bc3e6a44b277357555e428c8ebc9a"},{"name":"history-03.bin","size":6000028,"sha":"0e56dde2848d89d65e98d38992516ca049f7c0842a79f5f25240274555581cb9"},{"name":"history-04.bin","size":6000028,"sha":"160f715b1d5a16de9df71aceb8131c6f5a4531a01224dc15a9e89481b57374d7"},{"name":"history-05.bin","size":6000028,"sha":"e33c4f374bca97587e0835ec7b6e62b7f12f3b606cebcb954a727c1af7e2a57a"},{"name":"history-06.bin","size":6000028,"sha":"358b422bdd750ff9c3827f2867705c32da37f3df41d9134ba37e953365d5143d"},{"name":"history-07.bin","size":6000028,"sha":"ac448da29727f65b961b571ac45b01440839290889c565452ab17ef175d20fa4"},{"name":"history-08.bin","size":6000028,"sha":"4b06faace8a48bc59f34056026c6d1cf7789d74905c9eba4939838204e7d8695"},{"name":"history-09.bin","size":6000028,"sha":"ac2feaefb595079bdbb4c101baf26e1615649e0449f48c2544f45992fb1f85a7"},{"name":"history-10.bin","size":101272,"sha":"7de5e70fb58c50edc35e12b3f3c7c056085d880440af6bfc164b0b8b8500f492"}],"vault":{"name":"lock.bin","size":1822,"sha":"8124a748cc76ed0b8a02961d1ca669edc805ba073e2bcb017a45b810fe2103d4"}}
const te=new TextEncoder(),td=new TextDecoder(),sub=crypto.subtle
const hex=ab=>Array.from(new Uint8Array(ab),b=>b.toString(16).padStart(2,'0')).join('')
const un64=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/').padEnd(Math.ceil(s.length/4)*4,'=')),x=>x.charCodeAt(0))
async function historyPart(url,attempt){
 const controller=new AbortController()
 let timer
 function reset(){clearTimeout(timer);timer=setTimeout(()=>controller.abort(),120000)}
 reset()
 try{
 const r=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal,cache:attempt?'reload':'default'})
 ok(r.ok,'下載中斷')
 if(!r.body?.getReader)return await r.arrayBuffer()
 const reader=r.body.getReader(),chunks=[]
 for(;;){const {value,done}=await reader.read();if(done)break;reset();chunks.push(value)}
 return await new Blob(chunks).arrayBuffer()
 }finally{clearTimeout(timer)}
}
async function bin(url,local,sha){
 const key='774:file:'+local
 let a=await cache(key)
 for(let i=0;i<2;i++){
 if(!a&&url.startsWith('./history-')){
 try{a=await historyPart(url,i)}
 catch{
 if(i)throw Error('完整歷史暫時下載不完。已保留核對過的部分，按重試即可繼續。')
 notify('下載較慢，正在重試這一部分，已完成的資料會保留。')
 await new Promise(resolve=>setTimeout(resolve,1500));continue
 }
 }
 if(!a){
 const r=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(60000)})
 ok(r.ok,'下載中斷，請再按一次更新')
 a=await r.arrayBuffer()
 }
 if(hex(await sub.digest('SHA-256',a))===sha){
 if(i===1||!await cache('774:ok:'+local)){await cache(key,a);await cache('774:ok:'+local,true)}
 return new Uint8Array(a)
 }
 a=null
 }
 throw Error('資料核對不符，請稍後再試')
}
async function decrypt(key,b,name){
 return sub.decrypt({name:'AES-GCM',iv:b.subarray(0,12),additionalData:te.encode('TW774/'+name)},key,b.subarray(12))
}
async function unlock(code){
 if(!code)return await cache('774:key')
 ok(/^[a-zA-Z0-9_-]{43}$/.test(code),'請使用專屬連結，勿輸入 API 金鑰')
 const key=await sub.importKey('raw',un64(code),'AES-GCM',false,['decrypt'])
 const v=manifest.vault
 let secret
 try{secret=await decrypt(key,await bin('./'+v.name,v.sha,v.sha),v.name)}catch{throw Error('無法開通，請重新用自己的專屬連結開啟')}
 const rsa=await sub.importKey('pkcs8',secret,{name:'RSA-OAEP',hash:'SHA-256'},false,['unwrapKey'])
 const pair={aes:key,rsa}
 await cache('774:key',pair)
 return pair
}
const dailyBase='https://raw.githubusercontent.com/t0910438471-dev/twbox-mobile/main/sealed-days/'
async function extendPrivate(src,keys){
 let index=await cache('774:daily:index')
 let stale=false
 try{
 const res=await fetch(dailyBase+'index.json?day='+Math.floor(Date.now()/600000),{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(12000)})
 const candidate=await res.json()
 ok(candidate.days?.length&&candidate.days.length<=7000&&candidate.days.every((a,i)=>/^\d{8}$/.test(a.day)&&/^[a-f0-9]{64}$/.test(a.sha)&&(!i||a.day>candidate.days[i-1].day))&&(!index||candidate.asOf>=index.asOf))
 await cache('774:daily:index',candidate);index=candidate
 }catch{stale=true}
 for(const item of index?.days||[]){
 if(+item.day<=src.end)continue
 try{
 const b=await bin(dailyBase+item.day+'.bin',item.sha,item.sha)
 const dk=await sub.unwrapKey('raw',b.subarray(0,384),keys.rsa,'RSA-OAEP','AES-GCM',false,['decrypt'])
 const data=await decrypt(dk,b.subarray(384),item.day)
 const raw=JSON.parse(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).text())
 const bar=raw.index[0],list=raw.list,t=src.idx.length
 ok(numDate(raw.d)===+item.day&&bar.date===raw.d&&bar.low>0&&bar.high>=bar.close&&bar.low<=bar.close&&Object.keys(list).length>=1400)
 for(const [id,x] of Object.entries(list))ok(/^\d{4}$/.test(id)&&valid(...x.q,x.vol)&&(!x.ratio||Number.isFinite(x.ratio)&&x.ratio>0))
 for(const [id,x] of Object.entries(list)){
 if(x.ratio)(src.actions[id]??=[]).push([t,x.ratio])
 if(x.name&&src.labels[id]?.at(-1)?.[1]!==x.name)(src.labels[id]??=[]).push([t,x.name])
 }
 src.idx.push({d:+item.day,h:Math.round(bar.high*100),l:Math.round(bar.low*100),c:Math.round(bar.close*100)})
 src.extra.push(list);src.end=+item.day
 }catch{stale=true;break}
 }
 if(stale||index?.waiting)src.delay='新資料還沒齊，先用最近一次核對完成的資料。'
 src.cloud=index?.checked
 await addTimes(src,keys)
 return src
}
async function fullSource(keys){
 const pieces=[]
 let n=0
 await pool(manifest.parts,2,async(part,i)=>{
 const b=await bin('./'+part.name,part.sha,part.sha)
 pieces[i]=new Blob([await decrypt(keys.aes,b,part.name)])
 notify('正在讀取完整歷史　'+Math.round(++n/manifest.parts.length*100)+'%')
 })
 const file=new Blob(pieces);pieces.length=0
 return extendPrivate(await localPack(file),keys)
}
function compact(a,f){
 const cents=Int32Array.from(a,(x,t)=>Math.round(x*100*f[t]))
 return new Proxy(cents,{get:(v,k)=>{
 if(k==='rawCents')return v
 if(k==='findLastIndex')return fn=>{for(let i=v.length-1;i>=0;i--)if(fn(v[i]/(100*f[i])))return i;return -1}
 if(k==='length')return v.length
 if(typeof k==='string'&&v[k]!==undefined)return v[k]/(100*f[k])
 }})
}


const touchParts=[{"name":"touch-00.bin","sha":"254f0b3b315ae966b09d72907991c9cd48fe1fa983a0e0a03c90cee8ed18c1c5"},{"name":"touch-01.bin","sha":"8231c364f2224f8ec49280491b872e230f9f386519178f8e102e8132dcbc53eb"},{"name":"touch-02.bin","sha":"d51a47234aa2f310abaa75bd9e91680a3526337c7c02a68bb026409a9f657e88"},{"name":"touch-03.bin","sha":"2f14cfecfbbd1e294631bb2f0ab583cc5029776da78321cb5a08acb2bb2df15e"},{"name":"touch-04.bin","sha":"d65c1e6da4ab6ea67b202944b7d5402e4b68ff5760b593d475c91d4de3c8834c"},{"name":"touch-05.bin","sha":"ccb96c8f984d54116a9baecd299eae75acc02fd78eba39d5810f83165ef9c274"},{"name":"touch-06.bin","sha":"cf6e997c4d6e0007ac642fde16e65f33a55a371b2a587043c4c64d9e0e83906e"},{"name":"touch-07.bin","sha":"3b88f1d254f5bbfbf8220a71143bce4e47eb543e09d273da63047c7e2b07907a"},{"name":"touch-08.bin","sha":"3b5c60dec572d47bbb2745a9f005a5f3edfe26f135c37675888de792c4c1720e"},{"name":"touch-09.bin","sha":"5dd04795a682a335ddab180bf7aa9d493ad5ed99f3cae7d859853da44180f4a6"},{"name":"touch-10.bin","sha":"ac07b07c038b51ed33f56f5b205a797e1820ae2a7101b8042776c8001e67e2d1"},{"name":"touch-11.bin","sha":"1b40d8c0e95b4f062fa92fc36a7ac9bc673546289f53917fa0d1c10fdf2ecdd9"},{"name":"touch-12.bin","sha":"7fa4eb696f9604db0b700c65858c2f7c667f14d374d95d90ef09f008d4026517"},{"name":"touch-13.bin","sha":"e1d19167f74b0b73072f2ec8b17cc17a118b070f4b461128d6f5450467d0ebaf"},{"name":"touch-14.bin","sha":"ce33f8086a9da9f9e81faf68886e03112af26cf1c779739273c5e2e1ca1225ba"},{"name":"touch-15.bin","sha":"288acb2fd6dd23075042a70e856b565a21d182ce5304fa0a65bc29a6963c1623"},{"name":"touch-16.bin","sha":"dd26c87390b0bb28b47635ee2a09d23d0d8ce905ca4a2837f17d7e005b08b80e"},{"name":"touch-17.bin","sha":"089084f63e20fe3a413c6b05b8d18d2f2ab8565ab0744a221da73581d7e065a6"},{"name":"touch-18.bin","sha":"01d483d1e2a493490e61a785f88f5740aa80de237eb0e8017f5493c2a7f5d66f"},{"name":"touch-19.bin","sha":"9dc877e4bf1f7e3de639b57330bf91c2eb32869f0d62f14e9693ef085065b443"},{"name":"touch-20.bin","sha":"35f42ed2ab747496e27f91e527b5607c6ace53e016c77b4f9a3d0ad00ede23da"},{"name":"touch-21.bin","sha":"494c3981cf8cc61f17cb01f1c0dfe6aca7357cba48d6f6140f749f3feaf144c3"},{"name":"touch-22.bin","sha":"180f3821096a0e8021975983bdeb4b72497ccca9544aacab8c0f49be50365cbe"},{"name":"touch-23.bin","sha":"956ca8846c701f1e84a6b1e524f624fd7d2a0a905e12c8aeb0a9945993c094a2"},{"name":"touch-24.bin","sha":"3cbc8d9d7cdffffad0fd4cc17231d0d2661c770e77fa890e923cf1c429a854b7"},{"name":"touch-25.bin","sha":"ec790c834832546541a91672b964df55c01db718fc7155cac38dfd56ef0e02af"},{"name":"touch-26.bin","sha":"b74722135110d0cedf35741ade01b2dd28829eba098b362c39c8a765d9d05692"},{"name":"touch-27.bin","sha":"e885d5c650212eb485298162a67aac3251dff3e6de549ba053ba723d3d23db8a"},{"name":"touch-28.bin","sha":"3b3029244892047ffd64cbb401a34a60711b006f86d06de956d2eb0ca3edc5e5"},{"name":"touch-29.bin","sha":"5976722f7889576e4c734ea85d0571178baff4eac0ebf2a758267143fe99f45c"},{"name":"touch-30.bin","sha":"d6ff4b2e28462d55f7475ba0ddf7917ed0fee499505fea1d37ba690ebaf148de"},{"name":"touch-31.bin","sha":"11e1840bef4e1e935ffa1fe9aad673d7413923a5b66302f0bcacacce3080d321"}]
function decodeTouch(bytes,accept){
 let pos=0
 function take(){
  let v=0,p=1,b
  do{
   if(pos>=bytes.length||p>2**28)throw Error('摘要格式錯誤')
   b=bytes[pos++];v+=(b&127)*p;p*=128
  }while(b&128)
  return v
 }
 const unzig=n=>n%2?-(n+1)/2:n/2
 let lastID=0,day=0
 while(pos<bytes.length){
  const id=take();if(id!==lastID)day=0
  lastID=id;day+=take()
  let m=-1,l=0,h=0
  const size=take(),v=[]
  if(!size||size>274)throw Error('摘要筆數錯誤')
  for(let i=0;i<size;i++){
   m+=take()
   const dl=take(),dh=take()
   if(!i)l=dl,h=l+dh
   else l-=dl,h+=dh
   const gap=take(),n=gap?m+gap:-1,fill=gap?(dh?h:l)+unzig(take()):0
   if(m<0||m>273||l<=0||h<l||gap&&(!(fill>0)||n>273))throw Error('摘要數值錯誤')
   v.push(m,l,h,n,fill)
  }
  accept(String(id),day,v)
 }
}

const touchKeys=['stop','floor','trail','take','target']
function touchOK(a){
 if(!Array.isArray(a)||!a.length||a.length%5||a.length>1370||!a.every(Number.isSafeInteger))return false
 for(let j=0;j<a.length;j+=5){
  const m=a[j],l=a[j+1],h=a[j+2],n=a[j+3],o=a[j+4]
  if(m<0||m>273||l<=0||h<l||h>21474836||j&&(m<=a[j-5]||l>a[j-4]||h<a[j-3]||a[j-2]<0||a[j-2]>m))return false
  if(n===-1?o!==0||j+5<a.length:n<=m||n>273||o<=0||o>21474836)return false
 }
 return true
}
function firstTouch(v,z,r,f){
 const guards=[
  ['stop',z.entry*(1-r.stop/100)*f,-1],
  ['floor',r.floor,-1],
  ['trail',z.peak*(1-r.trail/100)*f,-1],
  ['take',z.entry*(1+r.take/100)*f,1],
  ['target',r.target,1]
 ].filter(([k])=>Object.hasOwn(r,k))
 for(let j=0;j<v.length;j+=5){
  const hit=guards.filter(([,price,sg])=>sg===1?v[j+2]>=price*100-1e-6:v[j+1]<=price*100+1e-6)
  if(!hit.length)continue
  const [reason,line,side]=hit[0]
  return {minute:v[j],line,side,reason,hit:hit.filter(x=>x[2]===side).map(x=>x[0]),tie:hit.some(x=>x[2]!==side),extreme:v[j+(side<0?1:2)]/100,next:v[j+3],open:v[j+4]/100}
 }
 return null
}
async function loadTouch(ids,lo,hi,keys){
 const rows=new Map()
 if(lo>20261221)return rows
 const wanted=new Set(ids),parts=[...new Set(ids.map(id=>+id%touchParts.length))]
 ok(keys?.rsa,'請用原本的專屬連結開通，才能讀取盤中摘要。')
 await pool(parts,2,async i=>{
  const {name,sha}=touchParts[i],b=await bin('./touch/'+name,sha,sha)
  const dk=await sub.unwrapKey('raw',b.subarray(0,384),keys.rsa,'RSA-OAEP','AES-GCM',false,['decrypt'])
  const data=await decrypt(dk,b.subarray(384),name)
  const raw=await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  decodeTouch(new Uint8Array(raw),(id,d,v)=>{
   if(wanted.has(id)&&d>=lo&&d<=hi){
    const key=id+'_'+d
    ok(!rows.has(key)&&touchOK(v),'分鐘摘要核對失敗，請重新整理。')
    rows.set(key,v)
   }
  })
 })
 return rows
}

const minuteRoot='https://raw.githubusercontent.com/t0910438471-dev/twbox-mobile/main/sealed-minutes/'
async function addTimes(src,keys){
 if(src.end<20261221)return
 const dates=src.idx.filter(x=>x.d>=20261221).map(x=>String(x.d))
 const prefix='775:minute:index'
 let catalog=await cache(prefix),state=''
 if(dates.length>1){
  try{
   const resp=await fetch(minuteRoot+'index.json?v='+Math.floor(Date.now()/600000),{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(12000)})
   ok(resp.ok)
   const data=await resp.json()
   ok(data.days.length<=7000&&data.days.length>=(catalog?.days.length||0)&&data.days.every((x,i)=>/^\d{8}$/.test(x.day)&&/^[a-f0-9]{64}$/.test(x.sha)&&x.day>(data.days[i-1]?.day||'20261221')&&x.matched>=Math.ceil(.99*x.total)&&x.total>1400&&x.count<=x.matched&&x.count>=x.total*.5))
   ok(data.asOf===(data.days.at(-1)?.day||'20261221'))
   await cache(prefix,data);catalog=data
  }catch{state='連不上最新的分 K 目錄，先用已驗證的資料。'}
 }
 const items=[{day:'20261221',sha:'d29d7b0fcb14d88fa8cdf042c4036bb77327b57a3934c007882167f7fa834ded',count:1544},...(catalog?.days||[])]
 src.times=[];src.touchDays=new Map()
 for(const [i,day] of dates.entries()){
  const item=items[i]
  if(!item||item.day!==day){state||='分 K 還沒更新到最近的收盤日，請稍後再看。';break}
  try{
   const url=i===0?'./minute-20261221.bin':minuteRoot+day+'.bin'
   const b=await bin(url,item.sha,item.sha)
   const dk=await sub.unwrapKey('raw',b.subarray(0,384),keys.rsa,'RSA-OAEP','AES-GCM',false,['decrypt'])
   const data=await decrypt(dk,b.subarray(384),'minute'+day)
   const raw=JSON.parse(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).text())
   ok(raw.day===day&&Object.keys(raw.list).length===item.count&&Object.entries(raw.list).every(([k,a])=>/^\d{4}$/.test(k)&&a.length===3&&a.every(x=>Number.isSafeInteger(x)&&x>=0&&x<21474836)&&(a[0]||a[1])))
   if(i)ok(raw.stats.matched===item.matched&&raw.stats.total===item.total&&raw.stats.count===item.count&&raw.fail.length===item.total-item.matched)
   if(raw.touches){
    ok(i>0&&Object.keys(raw.touches).length===raw.stats.matched&&Object.entries(raw.touches).every(([id,v])=>/^[0-9]{4}$/.test(id)&&touchOK(v)))
    src.touchDays.set(+day,raw.touches)
   }
   src.times.push({day:+day,list:raw.list,missing:i?item.total-item.matched:0})
  }catch{state='部分分 K 未通過檢查，先用最近一份完整資料。';break}
 }
 src.minuteState=state
}


async function build(opts,source){
 const frozen=opts.mode==='pack',broadMode=opts.mode==='all'
 const {idx,first,end}=source,start=idx.findIndex(x=>x.d===first),N=idx.length-start
 ok(start>=0&&N>=22,'交易日不足')
 const D=idx.slice(start).map(b=>b.d),I=idx.slice(start).map(b=>b.c/100),R=source.R||[],ix=new Map(D.map((d,i)=>[d,i]))
 const M={actions:source.actions||{},labels:source.labels||{}},db=new Map(),day=D.map(()=>[]),retire=new Set(source.retire||[])
 const ord=D.map(d=>Date.UTC(Math.trunc(d/10000),Math.trunc(d/100)%100-1,d%100)/86400000)
 const regime=[],months=[]
 let month
 for(let i=0;i<idx.length;i++){
 const {d,h,l,c}=idx[i],ym=Math.floor(d/100)
 if(month?.ym!==ym){if(month)months.push(month);month={ym,h,l}}
 month.h=Math.max(month.h,h);month.l=Math.min(month.l,l)
 if(i<start)continue
 const recent=months.slice(-3),hi=Math.max(...recent.map(r=>r.h)),lo=Math.min(...recent.map(r=>r.l))
 regime.push(months.length<4?0:c>hi?1:c<lo?-1:hi/lo<=1.10?2:0)
 }
 const pct=(x,y)=>100*(x/y-1),clamp=x=>Math.min(100,Math.max(0,x))
 function pivot(a,t,k,sg){
 if(!(a[t-k*2]>0))return false
 for(let j=1;j<=k;j++)for(const i of [t-k-j,t-k+j])if(!(a[i]>0&&sg*(a[t-k]-a[i])>1e-7))return false
 return true
}

 function blank(){return Array.from({length:5},()=>new Float64Array(N))}
 function add(id,[o,h,l,c,v]){
 const f=new Float64Array(N).fill(1),atr=new Float64Array(N)
 for(const [t,r] of M.actions[id]||[]){ok(r>0);if(t<N)f[t]*=r}
 const volume=v.some(x=>x>4294967295)?v:Uint32Array.from(v);db.set(id,{o,h,l,c,f,atr,volume})
 let top=0,low=0,ti,li,vol=0,run=0,last=-1,sum=0,tr=0
 for(let t=0;t<N;t++){
 if(t)f[t]*=f[t-1]
 for(let a of [o,h,l,c])a[t]/=100*f[t]
 if(!(c[t]>0&&v[t]>0)){top=low=vol=run=sum=tr=0;continue}
 ok(l[t]>0&&l[t]<=Math.min(c[t],o[t])&&h[t]>=Math.max(c[t],o[t]))
 run++
 const range=i=>Math.max(h[i],c[i-1]||h[i])-Math.min(l[i],c[i-1]||l[i])
 tr+=range(t)-(run>14?range(t-14):0);atr[t]=tr/Math.min(run,14)
 sum+=c[t]-(run>20?c[t-20]:0)
 if(run>=5){
 if(pivot(h,t,2,1)){top=h[t-2];ti=t-2}
 if(pivot(l,t,2,-1)){low=l[t-2];li=t-2}
 }
 if(run>=21&&vol>=1e7&&top>low&&low>0&&c[t-1]>=low&&c[t-1]<=top){
 const s=c[t]>top+1e-7?1:c[t]<low-1e-7?-1:0
 if(s){
 const rs=pct(c[t],c[t-20])-pct(I[t],I[t-20]),vr=20*v[t]/vol,width=pct(top,low),distance=s*pct(c[t],s>0?top:low)
 const av=100*atr[t]/c[t],profit=clamp(40+1.5*s*rs+10*Math.min(vr,3)+10*(s*(c[t]-sum/20)>0)),risk=clamp(6*av+width+2*distance+4*Math.max(0,vr-2))
 day[t].push({id,t,s,top,low,age:t-(s>0?ti:li),run,amt:c[t]*f[t]*v[t],rs,vr,width,distance,av,profit,risk,score:.6*profit+.4*(100-risk)})
 }
 }
 vol+=v[t]-(run>20?v[t-20]:0)
 }
 
 }
 const intraday=new Map()
 if(frozen){
 const {B,extra,block}=source
 for(const ids of source.blocks){
 const raw=new Int32Array(await block())
 ok(raw.length===B*ids.length*5)
 for(const [j,code] of ids.entries()){
 const id=String(code);ok(/^\d{4}$/.test(id)&&!db.has(id))
 const arrays=blank()
 for(let k=0;k<5;k++){
 let value=0
 for(let t=0;t<B;t++)arrays[k][t]=(value+=raw[(j*5+k)*B+t])
 for(let t=B;t<N;t++)arrays[k][t]=(k===4?extra[t-B][id]?.vol:extra[t-B][id]?.q[k])||0
 }
 add(id,arrays);const stock=db.get(id);for(const field of ['o','h','l','c'])stock[field]=compact(stock[field],stock.f)
 }
 notify('正在準備 '+db.size+' 檔股票的歷史紀錄')
 }
 ok(db.size===2175&&day.slice(0,B-1).reduce((n,x)=>n+x.filter(y=>y.s>0).length,0)===110371,'歷史訊號校驗不符')
 let total=0
 for(const id of source.minutes){
 const raw=new Int32Array(await block()),v=new Int32Array(3*(N-ix.get(20230522)))
 for(let j=0;j<raw.length;j+=4){
 const loc=(raw[j]-ix.get(20230522))*3
 ok(loc>=0&&loc<v.length,'分 K 日期有誤')
 v[loc]=raw[j+1];v[loc+1]=raw[j+2];v[loc+2]=raw[j+3];total++
 }
 intraday.set(+id,v)
 }
 ok(total===1622095,'分 K 筆數有誤')
 for(const row of source.times||[]){
 const t=ix.get(row.day),offset=(t-ix.get(20230522))*3
 let eligible=0,matched=0
 for(const [id,values] of Object.entries(row.list)){
  const a=db.get(id)
  if(!a?.c[t])continue
  eligible++
  if(!values.every(x=>!x||x>=Math.round(100*a.l[t]*a.f[t])&&x<=Math.round(100*a.h[t]*a.f[t])))continue
  const v=intraday.get(+id)||new Int32Array(3*(N-ix.get(20230522)))
  v.set(values.map(x=>x*100),offset);intraday.set(+id,v);matched++
 }
 if(!matched||matched<eligible*.99){
  source.minuteState='分 K 與日線的價格不一致，保留上一個交易日。'
  break
 }
 source.minuteLast=row.day
 source.minuteCount=matched
 source.minuteOmitted=row.missing+eligible-matched
 row.list=null
}


}else if(broadMode){
 const entries=new Map()
 for(let t=0;t<N;t++){
 const {rows,act}=await cache('all:'+D[t])
 for(const row of rows){
 const [id,name]=row
 if(!entries.has(id)){entries.set(id,blank());M.labels[id]=[]}
 const arrays=entries.get(id)
 for(let k=0;k<5;k++)arrays[k][t]=row[2+k]
 if(M.labels[id].at(-1)?.[1]!==name)M.labels[id].push([t,name])
 if(act[id])(M.actions[id]??=[]).push([t,act[id]])
 }
 }
 for(const [id,a] of entries){add(id,a);entries.delete(id)}
 }else{
 for(const id of opts.codes){
 const {days,actions}=await cache('stock:'+id),a=blank()
 M.labels[id]=[[0,source.names[id]||id]]
 for(let t=0;t<N;t++){
 const row=days[D[t]]
 if(row)for(let k=0;k<5;k++)a[k][t]=row[k]
 if(actions[D[t]])(M.actions[id]??=[]).push([t,actions[D[t]]])
 }
 add(id,a)
 }
 }
 const minute=()=>({get(key){
 const v=intraday.get(Math.floor(key/10000)),k=(key%10000-ix.get(20230522))*3
 return v?[v[k]/1e4,v[k+1]/1e4,v[k+2]/1e4]:undefined
 }})
 const defaults={capital:1000000,slots:5,lots:1,size:'auto',exit:'P2',mode:'long',state:9,old:false,rank:'amt',top:5,fee:.001425*.6125,slip:.0005,borrow:.03,short:false,minVR:0,minRS:-999,maxWidth:10000,minScore:0,maxRisk:100,minBreak:0,stop:0,take:0,from:20111219,to:20261218,timing:0,stale:60,conversion:true,codes:''}
const exits=['SWING',...[1,2,3,4,5].map(x=>'P'+x),...[2,3,5,8,10].map(x=>'B'+x),'ATR2','ATR3','ATR4','WEEK',...[3,5,10,20,30,60,120,240].map(x=>'D'+x),'TRAIL','DYNAMIC','HALF']
const state=(t,c)=>c.old?+R[t]:regime[t]
function picks(t,c){
 const r=state(t,c),codes=c.codes?String(c.codes).split(/[ ,，]+/):null
 if(c.state!=9&&r!=c.state)return []
 return day[t].filter(x=>{
 const s=x.s
 if(codes&&!codes.includes(x.id))return false
 if(s<0&&!c.short)return false
 if(!({long:s>0,short:s<0,both:true,bull:r===1&&s>0,bear:r===-1&&s<0,flat:r!==2,switch:r===s||(r===0&&s>0),avoid:r!==2&&s>0})[c.mode])return false
 return x.vr>=c.minVR&&s*x.rs>=c.minRS&&x.width<=c.maxWidth&&x.score>=c.minScore&&x.risk<=c.maxRisk&&x.distance>=c.minBreak
 }).sort((x,y)=>(c.rank==='risk'?x.risk-y.risk:y[c.rank]-x[c.rank])||y.amt-x.amt||+x.id-+y.id)
}
function charge(v,s,c,eligible=false){
 return Math.max(20,v*c.fee)+v*(c.slip+(s<0?(eligible?.0015:.003):0))
}
// The backtest and the paper ticket share the same close-only sizing rule.
function sizeOrder(r,c,nav,cap,cash){
 const a=db.get(r.id),t=r.t,u=a.c[t]*a.f[t]*1000
 const ceiling=Math.min(cash,cap)
 const reserve=n=>n*u+charge(n*u,r.s,c)+(r.s<0?n*u*.0008:0)
 const perLot=u*(Math.abs(1-(r.s>0?r.low:r.top)/a.c[t])+.01+2*(c.fee+c.slip)+.003)+40
 const riskLimit=c.size.startsWith('risk')?nav*(+c.size.slice(4))/100:null
 let qty=c.size==='fixed'?c.lots:Math.floor(ceiling/u)
 if(riskLimit!==null)qty=Math.min(qty,Math.floor(riskLimit/perLot))
 if(c.size!=='fixed'&&reserve(qty)>ceiling)qty--
 const need=reserve(c.size==='fixed'?c.lots:1)
 const reason=need>cap?'單檔額度不足':need>cash?'可用現金不足':riskLimit!==null&&perLot>riskLimit?'超過風險預算':'無足額張數'
 if(qty<1||reserve(qty)>ceiling)return {qty:0,amount:0,perLot,riskLimit,reason}
 return {qty,amount:reserve(qty),perLot,riskLimit,reason:''}
}

function weekly(a,t,s){
 const wk=i=>Math.floor((ord[i]+3)/7)
 if(!t||wk(t-1)===wk(t))return
 let w=[],k
 for(let i=t-1;i>=0&&w.length<=5;i--){
 if(k!==wk(i)){k=wk(i);w.push(s>0?Infinity:0)}
 if(!a.c[i])return
 w[w.length-1]=s>0?Math.min(w.at(-1),a.l[i]):Math.max(w.at(-1),a.h[i])
 }
 if(w.length>=5&&pivot(w,4,2,-s))return w[2]
}
function defend(p,t,c){
 const {a,s}=p,y=a.c[t],z=c.exit,k=+z.slice(1),gain=s*pct(y,p.entry)
 const better=(u,v)=>s>0?Math.max(u,v):Math.min(u,v)
 const prev=p.last
 p.peak=better(p.peak,y)
 if(z==='SWING'||z==='HALF'){
 if(s*(y-p.line)<-1e-7)p.reason=z
 // Accumulate lowest retracement low (or highest rebound high).
 if(s*(y-prev)<0)p.pull=s>0?Math.min(p.pull??Infinity,a.l[t]):Math.max(p.pull??0,a.h[t])
 if(s*(y-prev)>0){if(p.pull!=null)p.line=better(p.line,p.pull);p.pull=null}
 if(z==='HALF'&&!p.done&&gain>=15&&p.qty>=2)p.partial=true
 }else if(z.startsWith('D')&&z!=='DYNAMIC'){if(t-p.e+1>=k)p.reason=z}
 else{
 const arr=s>0?a.l:a.h
 if(z[0]==='P'&&pivot(arr,t,k,-s))p.line=arr[t-k]
 if(z==='WEEK')p.line=weekly(a,t,s)??p.line
 if(z[0]==='B')p.line=p.peak*(1-s*k/100)
 if(z.startsWith('ATR'))p.line=better(p.line,p.peak-s*(+z.slice(3))*a.atr[t])
 if(z==='TRAIL'&&s*pct(p.peak,p.entry)>=10)p.line=better(p.line,p.peak*(1-s*.05))
 if(z==='DYNAMIC'){
 if(pivot(arr,t,2,-s))p.line=better(p.line,arr[t-2])
 p.line=better(p.line,p.peak-s*(s*pct(p.peak,p.entry)>=15?2:4)*a.atr[t])
 }
 if(s*(y-p.line)<-1e-7)p.reason=z
 }
 if(c.stop&&gain<=-c.stop)p.reason='STOP'
 if(c.take&&gain>=c.take)p.reason='TAKE'
 p.last=y;p.seen=t
}
function simulate(options={},detail=false){
 const c={...defaults,...options},C=c.capital,A=D.findIndex(d=>d>=c.from),Z=D.findLastIndex(d=>d<=c.to)
 ok(A>=0&&Z>A&&C>0&&c.slots>0&&exits.includes(c.exit),'日期或參數無效')
 const minutes=c.timing?minute():null,annual=[],monthly=[],curve=[],trades=[],live=[],closed=[],legs=[]
 let cash=C,peak=C,nav=C,dd=0,highAt=D[A],trough=0,ddFrom=0,mix=C,mh=C,md=0,ih=I[A],idd=0,used=0,exposure=0,skip=0,delayed=0,write=0,turn=0,fees=0,borrow=0,streak=0,maxStreak=0,partial=0,weeklyChanges=0,minCash=C,maxLive=0
 let year=C,month=C,ys=A,ms=A
 const block=(px,ref,s,t)=>!(px>0)||s*(px/ref-1)>=(D[t]<20150601?.065:.095)-1e-8
 function value(p,px,t,n){
 let v=px*p.unit*n,original=p.entry*p.unit*n
 const interest=p.s<0?original*(ord[t]-ord[p.e])/365*c.borrow:0
 const fee=charge(v,-p.s,c)
 return {net:p.s>0?v-fee:2*original-v-fee-interest,fee,interest,v}
 }
 function close(p,t,px,n,reason){
 const v=value(p,px,t,n),lost=reason==='WRITE'
 if(reason==='CONVERT'){
 const shares=p.unit*n/p.a.f[t],a=db.get('2883')
 const common=shares*.8*a.o[t]*a.f[t],pref=shares*.73*9.39
 v.fee=charge(common,-1,c)+charge(pref,-1,c)
 v.net=shares*11.5+common+pref-v.fee
 px=(11.5+.80*a.o[t]*a.f[t]+.73*9.39)/p.a.f[t]
 }
 const net=lost?0:v.net
 cash+=net;p.paid+=net;p.qty-=n;fees+=lost?0:v.fee;borrow+=lost?0:v.interest
 p.fees+=lost?0:v.fee+v.interest
 if(detail)legs.push({id:p.id,date:D[t],reason,lots:n,amount:net,fee:lost?0:v.fee,borrow:lost?0:v.interest})
 if(p.qty===0){
 const profit=p.paid-p.cost
 closed.push(profit);streak=profit<0?streak+1:0;maxStreak=Math.max(maxStreak,streak)
 if(detail)trades.push({code:p.id,side:p.s,signal:D[p.e-1],entry:D[p.e],exit:D[t],lots:p.initial,entryPrice:p.entry*p.a.f[p.e],exitPrice:lost?null:px*p.a.f[t],cost:p.cost,returned:p.paid,fees:p.fees,net:profit,ret:100*profit/p.cost,hold:t-p.e,reason,partial:+p.done})
 }
 }
 for(let t=A+1;t<=Z;t++){
 mix*=1+exposure*(I[t]/I[t-1]-1)
 mh=Math.max(mh,mix);md=Math.max(md,1-mix/mh);ih=Math.max(ih,I[t]);idd=Math.max(idd,1-I[t]/ih)
 let cap=(c.size==='equal'?Math.min(nav,C):nav)/c.slots
 // Signals and share requests are frozen at yesterday's close. Sale proceeds stay locked until tomorrow.
 const orders=[]
 let reserved=0
 if(live.length<c.slots&&cash>0&&cap>0){
 for(const r of picks(t-1,c)){
 if(live.length+orders.length>=c.slots||orders.length>=c.top)break
 if(live.some(p=>p.id===r.id))continue
 const a=db.get(r.id),{qty,amount}=sizeOrder(r,c,nav,cap,cash-reserved)
 if(!qty)continue
 reserved+=amount;orders.push({r,a,qty})
 }
 }
 for(const {r,a,qty} of orders){
 const {id,s}=r,minuteRow=minutes?.get(+id*10000+t)
 const px=c.timing?(minuteRow?.[c.timing===15?1:0]||0)/a.f[t]:a.o[t]
 if(c.timing===1&&(!minuteRow?.[2]||s*(minuteRow[2]/a.f[t]-a.c[t-1])<=0)){skip++;continue}
 const unit=a.f[t]*1000,v=px*unit*qty,fee=charge(v,s,c)+(s<0?v*.0008:0),cost=v+fee
 if((c.size.startsWith('risk')&&s*(px/a.c[t-1]-1)>.01)||block(px,a.c[t-1],s,t)||cost>Math.min(cap,cash)||retire.has(id+'_'+D[t])){skip++;continue}
 cash-=cost;turn++;fees+=fee
 live.push({a,id,s,qty,initial:qty,entry:px,unit,e:t,last:px,seen:t,peak:px,line:s>0?r.low:r.top,cost,fees:fee,paid:0,done:false})
 }
 maxLive=Math.max(maxLive,live.length);ok(live.length<=c.slots)
 let invested=0,gross=0
 for(let i=live.length-1;i>=0;i--){
 const p=live[i],{a,s}=p
 if(t>p.e&&(retire.has(p.id+'_'+D[t])||(!a.c[t]&&t-p.seen>=c.stale))){
 if(c.conversion&&p.id==='2823'&&D[t]===20211230&&p.s>0)close(p,t,0,p.qty,'CONVERT');else{close(p,t,0,p.qty,'WRITE');write++}
 }else if(t>p.e&&(p.reason||p.partial)){
 let px=minutes?(minutes.get(+p.id*10000+t)?.[c.timing===15?1:0]||0)/a.f[t]:a.o[t]
 if(block(px,p.last,-s,t))delayed++
 else if(p.reason)close(p,t,px,p.qty,p.reason)
 else{close(p,t,px,Math.floor(p.qty/2),'HALF15');partial++;p.done=true;p.partial=false}
 }
 if(!p.qty){live.splice(i,1);continue}
 if(a.c[t]>0){
 let line=p.line;defend(p,t,c);if((['flat','avoid','switch'].includes(c.mode)&&state(t,c)===2)||(c.mode==='switch'&&p.s!==(state(t,c)===-1?-1:1)))p.reason='REGIME';if(c.exit==='WEEK'&&line!==p.line)weeklyChanges++
 }
 invested+=value(p,p.last,t,p.qty).net
 gross+=p.last*p.unit*p.qty
 }
 nav=cash+invested;minCash=Math.min(minCash,cash)
 if(!c.short)ok(cash>=-1e-6)
 if(nav>peak){peak=nav;highAt=D[t]}
 if(1-nav/peak>dd){dd=1-nav/peak;trough=D[t];ddFrom=highAt}
 exposure=nav>0?Math.min(1,gross/nav):0;used+=exposure
 if(detail)curve.push({date:D[t],nav,cash,drawdown:100*(1-nav/peak),index:C*I[t]/I[A],mix,exposure:exposure*100,count:live.length})
 for(const [k,rows] of [[100,monthly],[10000,annual]])if(t===Z||Math.floor(D[t]/k)!==Math.floor(D[t+1]/k)){
 const y=k===10000
 rows.push({end:D[t],ret:pct(nav,y?year:month),equity:nav,index:pct(I[t],I[y?ys:ms])})
 if(y){year=nav;ys=t}else{month=nav;ms=t}
 }
 }
 const n=closed.length,wins=closed.filter(x=>x>0).sort((a,b)=>b-a),sum=a=>a.reduce((s,x)=>s+x,0),profit=sum(wins),loss=profit-sum(closed)
 const yrs=annual.filter(x=>Math.floor(x.end/10000)>Math.floor(D[A]/10000)||D[A]%10000<=110)
 const cy=(ord[Z]-ord[A])/365.2425,ann=x=>x>0?100*((x/C)**(1/cy)-1):-100
 const summary={start:D[A],end:D[Z],nav,ret:pct(nav,C),cagr:ann(nav),dd:100*dd,ddFrom,trough,n,win:n?100*wins.length/n:null,pf:loss>0?profit/loss:null,pos:yrs.length?100*yrs.filter(x=>x.ret>0).length/yrs.length:null,maxStreak,used:100*used/(Z-A),index:pct(I[Z],I[A]),indexCagr:ann(C*I[Z]/I[A]),indexDD:100*idd,mix:pct(mix,C),mixCagr:ann(mix),mixDD:100*md,top1:profit?100*wins[0]/profit:null,top5:profit?100*sum(wins.slice(0,5))/profit:null,without1:ann(nav-(wins[0]||0)),without5:ann(nav-sum(wins.slice(0,5))),fees,borrow,turn,open:live.length,stale:live.filter(p=>p.seen<Z).length,skip,delayed,write,partial,weeklyChanges,minCash,maxLive}
 summary.pass=+(summary.cagr>=15&&summary.dd<=15&&summary.pf>=1.5&&summary.pos>=80&&summary.win>=60)
 ok(turn===n+live.length&&Number.isFinite(nav))
 const open=live.map(p=>({code:p.id,side:p.s,entry:D[p.e],lots:p.qty,price:p.last*p.a.f[p.seen],seen:D[p.seen],line:p.line*p.a.f[Z],pnl:value(p,p.last,Z,p.qty).net+p.paid-p.cost,pending:p.reason||''}))
 if(detail)ok(Math.abs(sum(open.map(x=>x.pnl))+sum(closed)+C-nav)<.01)
 return {summary,annual,monthly,curve,trades,legs,open}
}

 function pendingCost(id,lots,t=D.length-1){
 const a=db.get(id)
 const gross=a.c[t]*a.f[t]*1000*lots*1.10
 return gross+charge(gross,1,defaults)
}
// A manual holding has no automatic exits. Show the most recent confirmed low
// inside the uninterrupted price history and never fill a trade from this signal.
function positionInfo(p,sellPending){
 const a=db.get(p.id),t=ix.get(p.mark)
 const name=M.labels[p.id]?.findLast(z=>z[0]<=t)?.[1]
 let line=null,confirmed=null,lowDate=null
 for(let k=t;k>=4&&a.c[k];k--){
 if(pivot(a.l,k,2,-1)){
 line=a.l[k-2]*a.f[t];confirmed=D[k];lowDate=D[k-2];break
 }
 }
 const stale=t<D.length-1
 const signal=sellPending?'待賣出':stale?'報價中斷':!line?'等待轉折':p.price<line-1e-7?'收盤跌破':'尚未跌破'
 return {name,line,lowDate,confirmed,signal}
}
function plan(t,c,ledger){
 ok(t===D.length-1,'請使用最近一個有資料的交易日')
 const account={...c,fee:defaults.fee,slip:defaults.slip,short:false}
 const holdings=new Set(ledger.positions.map(p=>p.id))
 const pending=ledger.history.filter(h=>h.status==='待次日開盤')
 const waiting=new Set(pending.map(h=>h.id))
 const queued=pending.filter(h=>h.side>0)
 const cap=(c.size==='equal'?Math.min(ledger.capital,ledger.nav):ledger.nav)/c.slots
 const available=ledger.cash-ledger.reserve
 let rest=available,slots=Math.max(0,c.slots-holdings.size-queued.filter(x=>!holdings.has(x.id)).length)
 let remaining=Math.max(0,c.top-queued.length),n=0
 const rows=[]
 for(const r of picks(t,c)){
 const a=db.get(r.id),u=a.c[t]*a.f[t]*1000
 const calc=sizeOrder(r,account,ledger.nav,cap,rest)
 const {riskLimit,perLot}=calc
 const reason=r.s<0?'現股帳戶不放空':waiting.has(r.id)?'已有待成交單':holdings.has(r.id)?'已持有':!slots?'已達持股上限':!remaining?'已達每日上限':calc.reason
 let qty=reason?0:calc.qty
 if(qty&&pendingCost(r.id,qty,t)>rest){
 if(c.size==='fixed')qty=0
 else{
 let lo=0,hi=qty
 while(lo<hi){
 const mid=lo+Math.ceil((hi-lo)/2)
 if(pendingCost(r.id,mid,t)<=rest)lo=mid
 else hi=mid-1
 }
 qty=lo
 }
 }
 let reserve=0,amount=0
 if(qty){
 reserve=pendingCost(r.id,qty,t);amount=qty*u+charge(qty*u,1,account)
 rest-=reserve;remaining--;slots--;n++
 }
 const status=reason||(qty?'可填單':'預留款不足')
 rows.push({code:r.id,qty,amount,reserve,riskEstimate:r.s===1?perLot*qty:null,riskLimit,planStatus:status})
 }
 ok(rest>=-1e-6&&n<=c.slots&&n<=c.top)
 return {date:D[t],available,cap,count:n,total:available-rest,rest,rows}
}

 const valid=n=>Number.isSafeInteger(n)&&n>0
function paper(request={},persist=true){
 const a=JSON.parse(JSON.stringify(ledger))
 if(request.action==='start'){ok(!a.orders.length&&valid(request.capital),'已有委託或本金無效');a.capital=request.capital}
 if(request.action==='order'){
 const {id,lots,side,date}=request
 ok(db.has(id)&&valid(lots)&&[1,-1].includes(side)&&ix.has(date),'代號、日期或張數錯誤')
 ok(date>=(a.orders.at(-1)?.date||0),'不能插入早於前筆的委託')
 ok(!a.orders.some(x=>x.id===id&&x.date===date),'這檔股票當天已經練習過，請改選另一天')
 if(request.atClose){ok(date===D.at(-1)||!persist||request.restoring,'請使用最近收盤日');ok(!a.orders.some(x=>x.date===date&&!x.atClose),'已有等待開盤的委託，請先撤回當天等待中的單。')}
 a.orders.push({id,lots,side,date,...(request.atClose?{atClose:true}:{}),...(request.restoring&&request.live?{live:request.live}:{})})
 }
 if(request.action==='cancel'){ok(!a.orders.at(-1)?.atClose&&a.orders.at(-1)?.date===D.at(-1),'僅能撤回最後一筆待成交單');a.orders.pop()}
 let realized=0,cash=a.capital,positions=[],history=[],last=-1,available=0,reserve=0
 for(const x of a.orders){
 const {date,id,lots,side}=x,t=ix.get(date),e=x.atClose?t:t+1,b=db.get(id)
 if(last!==t){last=t;available=cash}
 const pos=positions.find(p=>p.id===id)
 const row={...x,fill:'',price:null,amount:null,realized:null,reserve:0,status:'待次日開盤'}
 history.push(row)
 if(side<0&&(!pos||pos.lots<lots)){row.status='持股不足';continue}
 if(!b.c[t]){row.status='委託日缺價';continue}
 if(e===D.length){
 if(side>0){const v=pendingCost(id,lots,t);if(v>available){row.status='預留款不足';continue}available-=v;reserve+=v;row.reserve=v}
 continue
 }
 const px=x.live?x.live.fill/b.f[e]:x.atClose?b.c[e]:b.o[e],v=px*b.f[e]*lots*1000
 const ref=x.atClose?b.c[t-1]:b.c[t]
 if(x.live)ok(side===-1&&x.atClose&&pos.lots===lots&&Number.isFinite(x.live.fill)&&x.live.fill>0&&saleDate(x.live.sold)===date&&/^[a-f0-9]{32}$/.test(x.live.ref)&&px>=b.l[e]-.00001&&px<=b.h[e]+.00001,'盤中成交與當天價格不符')
 if(!px||!ref||!x.live&&side*(px/ref-1)>=(D[e]<20150601?.065:.095)-1e-8||retire.has(id+'_'+D[e])){row.status='無法成交';continue}
 if(side===1){
 const cost=v+charge(v,1,defaults)
 if(cost>available){row.status='現金不足';continue}
 cash-=cost;available-=cost;row.amount=-cost
 if(pos){pos.cost+=cost;pos.units+=1000*lots*b.f[e];pos.lots+=lots}
 else positions.push({id,lots,cost,units:1000*lots*b.f[e],entry:D[e]})
 }else{
 const value=px*pos.units*lots/pos.lots
 row.amount=value-charge(value,-1,defaults);cash+=row.amount
 row.realized=row.amount-pos.cost*lots/pos.lots;realized+=row.realized
 pos.units*=1-lots/pos.lots;pos.cost*=1-lots/pos.lots;pos.lots-=lots
 positions=positions.filter(p=>p.lots)
 }
 row.fill=D[e];row.status='模擬成交';row.price=px*b.f[e]
 }
 if(request.action==='order')ok(['待次日開盤','模擬成交'].includes(history.at(-1).status),history.at(-1).status)
 let nav=cash
 for(let p of positions){
 const b=db.get(p.id),t=b.c.findLastIndex(y=>y>0),v=b.c[t]*p.units
 p.shares=p.units/b.f[t];p.mark=D[t];p.price=b.c[t]*b.f[t];p.value=v-charge(v,-1,defaults);nav+=p.value;p.pnl=p.value-p.cost
 Object.assign(p,positionInfo(p,history.some(x=>x.id===p.id&&x.side<0&&x.status==='待次日開盤')))
 }
 const floating=positions.reduce((u,p)=>u+p.pnl,0)
 ok(cash>=reserve-1e-6&&Math.abs(nav-a.capital-realized-floating)<.01,'帳戶損益未對平')
 if(persist&&request.action)ledger=a
 return {capital:a.capital,nav,cash,reserve,available:cash-reserve,realized,floating,positions,history}
}

 const c0={...defaults,exit:'P2',size:'risk0.5',mode:'long',rank:'score',slots:5,top:3,minVR:1.5,minRS:0,from:frozen?20181228:broadMode?D[39]:20181228,to:end,conversion:frozen}
 const info={minuteCount:source.minuteCount||0,minuteOmitted:source.minuteOmitted||0,minuteState:source.minuteState||'',minuteLast:source.minuteLast||20261218,mobile:true,exits,init:{...c0,to:frozen?20261218:end},latest:end,first:D[0],count:db.size,mode:opts.mode,delay:source.delay||'',lag:source.lag}
 const watch=(t,c)=>picks(t,c).map((x,i)=>{
 const b=db.get(x.id),f=b.f[t]
 return {rank:i+1,code:x.id,name:M.labels[x.id]?.findLast(z=>z[0]<=t)?.[1],side:x.s,close:b.c[t]*f,upper:x.top*f,lower:x.low*f,vr:x.vr,rs:x.rs,profit:x.profit,risk:x.risk,score:x.score}
})

 function run(opts){
 let c={...c0};ok(frozen||!opts.old&&!opts.timing,'此模式僅提供三月箱及日線')
 for(const [k,v] of Object.entries(opts)){
 if(!Object.hasOwn(defaults,k))continue
 ok(typeof v===typeof defaults[k]&&(typeof v!=='number'||Number.isFinite(v)),'參數格式錯誤')
 c[k]=v
 }
 ok(['profit','risk','score','amt'].includes(c.rank)&&c.capital>0&&c.slots>0&&c.slots<=100&&c.top>0&&c.lots>0&&[c.slots,c.top,c.lots].every(Number.isInteger)&&c.slip>=0&&c.fee>=0,'資金或排序參數錯誤')
 ok(!c.timing||(c.from>=20230522&&c.to<=info.minuteLast),'請在有分 K 資料的日期內試算')
 ok(!c.old||c.to<=20261218,'原月箱只到 2026-12-18')
 ok(c.to<=D.at(-1)&&c.from>=D[0],'超出資料期間')
 const r=simulate(c,true),t=ix.get(r.summary.end),ledger=paper()
 const sizing=t===D.length-1?plan(t,c,ledger):null
 const rows=watch(t,c).map((row,i)=>({...row,...sizing?.rows[i]}))
 if(sizing)delete sizing.rows
 return {...r,watch:rows,sizing,state:state(t,c),date:D[t],latest:D.at(-1),paper:ledger,config:c}
}

 function observe(opts){const t=D.length-1,c={...c0,...opts,old:false,timing:0,to:D[t]},a=paper(),s=plan(t,c,a);return {paper:a,watch:watch(t,c).map((row,i)=>({...row,...s.rows[i]})),date:D[t],eligible:s.count}}
 
// Per-stock tools run inside the private data worker. Price levels are on the selected date's share basis.
const labelAt=(id,t)=>M.labels[id]?.findLast(z=>z[0]<=t)?.[1]||''
const universe=[...db.keys()].sort().map(id=>({id,name:labelAt(id,N-1)}))
info.universe=universe
info.dates=D
function findStocks(p){
 const {from,to,limit=25,page=0}=p
 ok(Number.isInteger(from)&&Number.isInteger(to)&&from>=D[0]&&to<=end&&from<=to,'請選擇資料範圍內的起訖日期。')
 const filters={...c0,...p.rules,short:false,old:false,mode:p.rules?.mode==='bull'?'bull':'long',state:9,codes:''}
 const word=String(p.word||'').trim()
 const result=[],skip=page*limit
 let count=0,dates=0,unique=new Set()
 for(let t=N-1;t>=0&&D[t]>=from;t--){
  if(D[t]>to)continue
  dates++
  for(const x of picks(t,filters)){
   const name=labelAt(x.id,t)
   if(word&&!(x.id+name).replaceAll('臺','台').includes(word.replaceAll('臺','台')))continue
   const a=db.get(x.id),price=a.c[t]*a.f[t]
   if(price>filters.priceMax||price<filters.priceMin)continue
   unique.add(x.id)
   if(count++<skip||result.length>=limit)continue
   result.push({id:x.id,name,date:D[t],price,upper:x.top*a.f[t],lower:x.low*a.f[t],width:x.width,vr:x.vr,rs:x.rs,breakout:x.distance,risk:x.risk,score:x.score})
  }
 }
 return {rows:result,count,unique:unique.size,dates,page}
}
function profile({id,to,span=60}){
 const a=db.get(id)
 ok(a,'找不到這檔股票，請檢查代號或改用完整歷史資料。')
 ok([20,60,120,240].includes(span)&&to<=end&&to>=D[0],'請檢查圖表日期。')
 let t=D.findLastIndex(d=>d<=to)
 const requested=D[t]
 while(t>=0&&!a.c[t])t--
 ok(t>=0,'在這個日期以前沒有這檔股票的價格。')
 const f=a.f[t],rows=[]
 const mean=(v,j,n)=>{if(j<n-1)return null;let s=0;for(let k=j-n+1;k<=j;k++){if(!v[k])return null;s+=v[k]}return s/n}
 let upper=null,lower=null
 for(let j=t;j>=4&&a.c[j]&&(!upper||!lower);j--){
  if(!upper&&pivot(a.h,j,2,1))upper={d:D[j-2],px:a.h[j-2]*f,known:D[j]}
  if(!lower&&pivot(a.l,j,2,-1))lower={d:D[j-2],px:a.l[j-2]*f,known:D[j]}
 }
 for(let j=Math.max(0,t-span+1);j<=t;j++)if(a.c[j]){
  const avg=n=>{const value=mean(a.c,j,n);return value?value*f:null}
  rows.push({d:D[j],o:a.o[j]*f,c:a.c[j]*f,h:a.h[j]*f,l:a.l[j]*f,v:a.volume[j],m5:avg(5),m20:avg(20),m60:avg(60)})
 }
 const change=(n)=>t>=n&&a.c[t-n]?pct(a.c[t],a.c[t-n]):null
 const ret=change(20),benchmark=t>=20?pct(I[t],I[t-20]):null,v=mean(a.volume,t-1,20)
 return {id,name:labelAt(id,t),date:D[t],requested,rows,upper,lower,change:change(1),ret,benchmark,volRatio:v?a.volume[t]/v:null,
 signal:day[t].find(x=>x.id===id)?.s||0,adjusted:rows.some(x=>a.f[ix.get(x.d)]!==f),retired:retire.has(id+'_'+D[t]),missing:requested!==D[t],regime:regime[t]}
}
function experiment({id,buy,sell,bt,st,lots,track=false}){
 const a=db.get(id)
 ok(a,'請選有效的股票代號。')
 ok(Number.isInteger(lots)&&lots>0&&lots<=10000,'請填 1 到 10,000 張之間的整數。')
 const i=ix.get(buy),j=track?N-1:ix.get(sell)
 ok(i!==undefined,'買入日沒有開市或不在資料範圍，請換一天。')
 ok(j!==undefined,'賣出日沒有開市或不在資料範圍，請換一天。')
 ok(track?j>=i:j>i,'賣出日請選買進後的交易日。這裡不試算當日買賣。')
 function price(t,at,side){
  ok(a.c[t]&&!retire.has(id+'_'+D[t]),pretty(D[t])+' 沒有可用的成交資料或已下市。')
  ok(['open','close','5','15'].includes(at),'請選擇交易時間。')
  let px=at==='open'?a.o[t]:a.c[t]
  if(at==='5'||at==='15'){
   ok(frozen&&D[t]>=20230522&&D[t]<=info.minuteLast,'當天沒有可用分 K，請改選開盤或收盤。')
   px=(minute().get(+id*10000+t)?.[at==='5'?0:1]||0)/a.f[t]
   ok(px>0,pretty(D[t])+' 在指定分鐘範圍沒有核對過的成交價。')
  }
  if(t&&a.c[t-1])ok(side*(px/a.c[t-1]-1)<(D[t]<20150601?.065:.095)-1e-8,'當時接近漲跌停，可能無法成交，請換個時點。')
  return px
 }
 const p=price(i,bt,1)
 let mark=j
 if(track)while(mark>i&&!a.c[mark])mark--
 let peak=p,dd=0,gaps=0,adj=false
 for(let t=i;t<=mark;t++){
  ok(!retire.has(id+'_'+D[t]),'持有期間遇到下市或換股，無法可靠結算。')
  if(a.f[t]!==a.f[i])adj=true
  if(!a.c[t]){gaps++;continue}
  if(t===j&&!track&&st!=='close')break
  peak=Math.max(peak,a.c[t]);dd=Math.max(dd,1-a.c[t]/peak)
 }
 const q=track?a.c[mark]:price(j,st,-1)
 const units=lots*1000*a.f[i],value=p*units,gross=q*units,entryCost=charge(value,1,defaults),exitCost=charge(gross,-1,defaults)
 const cost=value+entryCost,amount=gross-exitCost,net=amount-cost
 dd=Math.max(dd,1-q/peak)
 const same=bt===st||track&&bt==='close'
 return {id,name:labelAt(id,mark),buy,sell:D[mark],track,entry:p*a.f[i],exit:q*a.f[mark],lots,value,cost,amount,net,
  fees:entryCost+exitCost,tax:gross*.003,slippage:(value+gross)*defaults.slip,ret:100*net/cost,days:mark-i,dd:100*dd,
  market:same&&bt==='close'?pct(I[mark],I[i]):null,adj,gaps,stale:mark!==j}
}


const labSpec={
 box:['b'],hi:['b',20,2,100,1,'天'],vol:['b',1.5,.1,100,.1,'倍'],liquid:['b',500,1,1e7,1,'張'],min:['b',10,.01,1e6,.01,'元'],max:['b',120,.01,1e6,.01,'元'],rise:['b',2,0,100,.1,'%'],rs:['b',5,-100,1000,.1,'點'],above:['b',20,2,100,1,'天'],stack:['b'],up:['b'],small:['b',3,.1,100,.1,'%'],market:['b'],positive:['b'],strong:['b',55,1,100,1,'分'],weak:['bs',35,1,100,1,'分'],fast:['b'],boll:['b'],inflow:['b'],gap:['b',3,0,100,.1,'%'],
 stop:['s',7,.1,99,.1,'%'],take:['s',15,.1,5000,.1,'%'],trail:['s',8,.1,99,.1,'%'],days:['s',20,1,5000,1,'天'],below:['s',20,2,100,1,'天'],down:['s'],low:['s',10,2,100,1,'天'],swing:['s'],atr:['s',3,.1,100,.1,'倍'],slow:['s'],drop:['s'],hot:['s',75,1,100,1,'分'],outflow:['s'],burst:['s',2,.1,100,.1,'倍'],slump:['s',4,.1,99,.1,'%'],bear:['s'],target:['s',100,.01,1e6,.01,'元'],floor:['s',50,.01,1e6,.01,'元'],lost:['s']
}


function labCheck(r,side){
 ok(r&&Object.keys(r).length<50&&(side==='b'||Object.keys(r).length),'請至少選一個賣出條件。')
 for(const [k,v] of Object.entries(r)){
  const s=labSpec[k]
  ok(Array.isArray(s)&&s[0].includes(side)&&(s.length===1?v===true:Number.isFinite(v)&&v>=s[2]&&v<=s[3]&&(s[4]!==1||Number.isInteger(v))),'有條件超出範圍，請重新設定。')
 }
}
function labStats(a,t){
 const c=[],f=a.f[t]
 for(let i=t;i>=0&&i>t-120&&a.c[i]>0&&a.volume[i]>0;i--)c.unshift(a.c[i])
 const n=c.length,last=c[n-1],mean=(m,d=0)=>n>=m+d?c.slice(n-d-m,n-d).reduce((x,y)=>x+y,0)/m:NaN
 const ma=mean(20),dev=Math.sqrt(c.slice(-20).reduce((x,y)=>x+(y-ma)**2,0)/20)
 let gain=0,loss=0,em12=0,em26=0,sig=0,mac=NaN,prior=NaN,signedVol=0,tr=0
 for(let j=0;j<n;j++){
  let v=c[j],i=t+j+1-n,d=v-c[j-1]
  if(j){
   if(j>=n-5)signedVol+=Math.sign(d)*a.volume[i]
   const u=Math.max(0,d),l=Math.max(0,-d)
   gain=j<=14?gain+u/14:(13*gain+u)/14
   loss=j<=14?loss+l/14:(13*loss+l)/14
   const range=Math.max(a.h[i],c[j-1])-Math.min(a.l[i],c[j-1])
   tr=j<=14?tr+range/14:(13*tr+range)/14
  }
  em12=j<12?em12+v/12:em12+(v-em12)*2/13
  em26=j<26?em26+v/26:em26+(v-em26)*2/27
  if(j>=25){
   const dif=em12-em26
   sig=j<34?sig+dif/9:sig+(dif-sig)*.2
   if(j>=33){prior=mac;mac=dif-sig}
  }
 }
 const av=n>=21?a.volume.subarray(t-20,t).reduce((x,y)=>x+y,0)/20:NaN
 const vr=a.volume[t]/av,rs=n>=21?pct(last,c[n-21])-pct(I[t],I[t-20]):NaN
 const atr=n>=15?tr:NaN,rsi=n>=15?gain+loss?100*gain/(gain+loss):50:NaN
 const edge=(m,h)=>{if(n<=m)return NaN;let z=h?0:Infinity;for(let i=t-m;i<t;i++)z=h?Math.max(z,a.h[i]):Math.min(z,a.l[i]);return z}
 const m5=mean(5),x=mean(5,1)-mean(20,1),mid=mean(60),upper=ma+2*dev,lower=ma-2*dev
 const v={price:last*f,vr,rs,rsi,mac:mac*f,upper:upper*f,lower:lower*f,atr:atr*f,flow:n>=6?signedVol/1000:NaN,change:pct(last,c[n-2]),vol:a.volume[t]/1000,ma:ma*f}
 return {n,v,test(k,b,pos={}){
  const r=pct(last,pos.entry),fall=-pct(last,pos.peak)
  switch(k){
   case 'box':return pos.box
   case 'hi':return last>edge(b,true)+1e-7
   case 'vol':return vr>=b
   case 'liquid':return av>=b*1000
   case 'min':return v.price>=b-1e-7
   case 'max':return v.price<=b+1e-7
   case 'rise':return v.change>=b-1e-7
   case 'rs':return rs>=b-1e-7
   case 'above':return last>mean(b)+1e-7
   case 'stack':return m5>ma+1e-7&&ma>mid+1e-7
   case 'up':return x<=1e-7&&m5>ma+1e-7
   case 'small':return atr/last*100<=b
   case 'market':return regime[t]===1
   case 'positive':return last>a.o[t]+1e-7
   case 'strong':return rsi>=b
   case 'weak':return rsi<=b
   case 'fast':return prior<=0&&mac>0
   case 'boll':return last>upper+1e-7
   case 'inflow':return v.flow>0
   case 'gap':return Math.abs(pct(a.o[t],c[n-2]))<=b+1e-7
   case 'stop':return r<=-b+1e-7
   case 'take':return r>=b-1e-7
   case 'trail':return fall>=b-1e-7
   case 'days':return t-pos.e+1>=b
   case 'below':return last<mean(b)-1e-7
   case 'down':return x>=-1e-7&&m5<ma-1e-7
   case 'low':return last<edge(b,false)-1e-7
   case 'swing':return last<pos.swing-1e-7
   case 'atr':return pos.peak-last>=atr*b&&atr>0
   case 'slow':return prior>=0&&mac<0
   case 'drop':return last<lower-1e-7
   case 'hot':return rsi>=b
   case 'outflow':return v.flow<0
   case 'burst':return vr>=b&&v.change<0
   case 'slump':return v.change<=-b+1e-7
   case 'bear':return regime[t]===-1
   case 'target':return v.price>=b-1e-7
   case 'floor':return v.price<=b+1e-7
   case 'lost':return last<pos.base-1e-7
  }
 }}
}
function labQuote({id,to}){const a=db.get(id),t=ix.get(to);ok(a&&a.c[t]);return labStats(a,t).v}
function labSearch(p){
 const t=ix.get(p.date),r=p.buy
 labCheck(r,'b');ok(t!=null,'這天沒有交易，請換一天。')
 const filters=p.oldScan,arr=filters?findStocks({...filters,from:p.date,to:p.date,limit:db.size,page:0}).rows:null
 const box=new Map(day[t].filter(x=>x.s>0).map(x=>[x.id,x])),rows=[]
 const ks=Object.keys(r),onlyBox=r.box&&(!p.any||ks.length===1)
 for(const id of arr?arr.map(x=>x.id):onlyBox?box.keys():db.keys()){
  const a=db.get(id)
  if(!(a.c[t]>0&&a.volume[t]>0)||retire.has(id+'_'+D[t]))continue
  const s=labStats(a,t),pass=ks.filter(k=>s.test(k,r[k],{box:box.has(id)}))
  if(ks.length&&(p.any?!pass.length:pass.length<ks.length))continue
  rows.push({id,name:labelAt(id,t),...s.v,pass})
 }
 return {rows:arr?rows:rows.sort((a,b)=>b.vol*b.price-a.vol*a.price||+a.id-+b.id),next:D[t+1]}
}
function labRun(p,events=new Map()){
 const {orders,sell,capital,at='open'}=p,s=ix.get(p.date),endAt=ix.get(p.to)
 ok(Number.isSafeInteger(capital)&&capital>0&&capital<=1e10&&endAt>s,'請檢查本金或結束日期，至少保留下一個交易日。')
 ok(['open','5','15'].includes(at)&&(at==='open'||frozen&&D[s+1]>=20230522&&p.to<=info.minuteLast),'這段時間缺分 K，請改用開盤，或縮短期間。')
 labCheck(sell,'s')
 const monitored=p.protect?touchKeys.slice(0,3):touchKeys
 if(p.touch){
  ok(frozen&&D[s+1]>=20230523&&p.to<=info.minuteLast,'可用分 K 從 2023-05-23 到 '+pretty(info.minuteLast)+'，請調整日期。')
  ok(at==='open'&&!p.all,'盤中判斷請選隔天開盤買入，並用「任一符合」。')
  ok(monitored.some(k=>k in sell),'請加入停損、停利、指定價或從高點回落。')
 }
 const matches=new Map(labSearch(p).rows.map(x=>[x.id,x]))
 const ids=Object.keys(orders)
 ok(ids.length&&ids.length<=20&&ids.every(id=>matches.has(id)),'請從符合條件的股票挑選 1 至 20 檔。')
 const list=[],curve=[],keys=Object.keys(sell)
 let cash=capital,peak=capital,dd=0,exposure=0
 function fill(a,t,id,side){
  const px=at==='open'?a.o[t]:(minute().get(+id*10000+t)?.[at==='5'?0:1]||0)/a.f[t]
  let ref=a.c[t-1]
  if(!px||!ref)return '缺少成交或前一天價格'
  if(side*(px/ref-1)>=(D[t]<20150601?.065:.095)-1e-8)return '接近漲跌停'
  return px
 }
 let planned=0
 for(const id of ids){
  const m=matches.get(id),a=db.get(id),single=m.price*1000,budget=capital/ids.length
  let lots=orders[id]
  if(p.equal){
   lots=Math.floor(budget/single)
   while(lots&&lots*single+charge(lots*single,1,defaults)>budget)lots--
  }
  ok(Number.isSafeInteger(lots)&&lots>=(p.equal?0:1)&&lots<=1e7,'張數請填正整數。')
  planned+=lots?single*lots+charge(single*lots,1,defaults):0
  const z={id,name:m.name,lots,base:a.c[s],ref:m.price,e:s+1,delay:0,fees:0,pnl:0,signal:0,sale:0}
  list.push(z)
  if(!lots){z.skip='分到的錢不足一張';continue}
  if(retire.has(id+'_'+D[s+1])){z.skip='遇到下市或換股';continue}
  const px=fill(a,s+1,id,1)
  if(typeof px==='string'){z.skip=px;continue}
  const units=lots*1000*a.f[s+1],val=units*px,buyFee=charge(val,1,defaults),cost=val+buyFee
  if(cost>cash||p.equal&&cost>budget){z.skip='成交時超過預算';continue}
  let swing=NaN
  if(sell.swing)for(let j=s;j>=4&&a.c[j];j--)if(pivot(a.l,j,2,-1)){swing=a.l[j-2];break}
  Object.assign(z,{entry:px,buy:D[s+1],buyPrice:px*a.f[s+1],cost,buyFee,units,peak:px,swing,last:px,seen:D[s+1],missing:0})
  cash-=cost
 }
 ok(planned<=capital+.00001,'依選股日收盤估算已超過本金，請減少張數或改成平均分配。')
 curve.push({d:D[s],value:capital,index:capital})
 for(let t=s+1;t<=endAt;t++){
  let held=0
  for(const z of list){
   if(z.skip||z.sale||z.write)continue
   const a=db.get(z.id)
   if(retire.has(z.id+'_'+D[t])){
    z.write=D[t];z.fees=z.buyFee;z.pnl=-z.cost;z.ret=-100;continue
   }
   if(z.signal){
    const px=fill(a,t,z.id,-1)
    if(typeof px==='number'){
     const gross=px*z.units,fee=charge(gross,-1,defaults)
     cash+=gross-fee;z.fees=z.buyFee+fee;z.pnl=gross-fee-z.cost;z.ret=100*z.pnl/z.cost
     z.sale=D[t];z.price=px*a.f[t];z.hold=t-z.e+1;continue
    }
    z.delay++;z.block=px
   }
   if(p.touch&&!z.signal&&a.c[t]>0&&(t>z.e||p.same)){
    const v=events.get(z.id+'_'+D[t])||source.touchDays?.get(D[t])?.[z.id]
    if(!v||v.at(-4)!==Math.round(a.l[t]*a.f[t]*100)||v.at(-3)!==Math.round(a.h[t]*a.f[t]*100)){
     z.gaps=(z.gaps||0)+1;z.gapDay??=D[t]
    }else{
     z.checked=(z.checked||0)+1
     const hit=firstTouch(v,z,p.protect?Object.fromEntries(Object.entries(sell).filter(([k])=>monitored.includes(k))):sell,a.f[t])
     if(hit){
      const px=hit.open/a.f[t],prev=a.c[t-1]
      z.reasons=hit.hit;z.signal=D[t];z.touch=hit;z.trigger=hit.extreme
      z.gain=pct(hit.extreme/a.f[t],z.entry);z.fall=-pct(hit.extreme/a.f[t],z.peak);z.elapsed=t-z.e+1;z.stats={}
      if(hit.next>=0&&px>0&&prev>0&&px/prev>0.90500001){
       const gross=px*z.units,fee=charge(gross,-1,defaults)
       cash+=gross-fee;z.fees=z.buyFee+fee;z.pnl=gross-fee-z.cost;z.ret=100*z.pnl/z.cost
       z.sale=D[t];z.price=hit.open;z.soldAt=hit.next;z.hold=z.elapsed
       continue
      }
      z.block=hit.next<0?'當天沒有下一根有成交的分 K':'接近跌停或缺少參考價'
      z.deferred=true
     }
    }
   }

   if(a.c[t]>0){
    z.last=a.c[t];z.seen=D[t];z.peak=Math.max(z.peak,z.last)
    if(!z.signal){
     if(sell.swing&&pivot(a.l,t,2,-1))z.swing=a.l[t-2]
     const st=labStats(a,t),hit=keys.filter(k=>(!p.touch||!monitored.includes(k))&&st.test(k,sell[k],z))
     if(p.all?hit.length===keys.length:hit.length){
      z.signal=D[t];z.reasons=hit;z.trigger=z.last*a.f[t];z.gain=pct(z.last,z.entry);z.fall=-pct(z.last,z.peak);z.elapsed=t-z.e+1;z.stats=st.v
     }
    }
   }else z.missing++
   const gross=z.last*z.units,fee=charge(gross,-1,defaults)
   z.price=z.last*a.f[ix.get(z.seen)];z.fees=z.buyFee+fee;z.pnl=gross-fee-z.cost;z.ret=100*z.pnl/z.cost;z.hold=t-z.e+1
   held+=gross-fee
  }
  const value=cash+held;peak=Math.max(peak,value);dd=Math.max(dd,-pct(value,peak));exposure+=held/Math.max(value,1)
  curve.push({d:D[t],value,index:capital*I[t]/I[s]})
 }
 const closed=list.filter(z=>z.sale),open=list.filter(z=>z.buy&&!z.sale&&!z.write),win=closed.filter(z=>z.pnl>0).length
 const sum=(l,k)=>l.reduce((v,z)=>v+z[k],0),value=curve.at(-1).value
 ok(Math.abs(sum(list,'pnl')+capital-value)<.05,'金額核對失敗。')
 return {gaps:list.reduce((s,z)=>s+(z.gaps||0),0),checked:list.reduce((s,z)=>s+(z.checked||0),0),list,curve,dd,cash,value,win,sold:closed.length,open:open.length,book:sum(closed,'pnl'),pending:sum(open,'pnl'),loss:sum(list.filter(z=>z.write),'pnl'),fees:sum(list,'fees'),pnl:value-capital,ret:pct(value,capital),benchmark:pct(I[endAt],I[s]),exposure:exposure*100/(endAt-s),capital}
}


// One trial per threshold crossing. No capital is pooled across trials.
// Stable indices map the same rule to research, the daily list and portfolio simulation.
const factorDefs=[
 ['量價','成交量至少是平常 # 倍','用今天的成交量除以前 20 天平均量。平常 1,000 張，1.5 倍就是 1,500 張。',1.5,0,30,.1],
 ['強弱','近 20 天領先大盤至少 # 個百分點','股票漲 8%，指數漲 3%，就是領先 5 個百分點。',5,-50,100,1],
 ['風險','前高比前低高不超過 #%','衡量箱子有多寬。低點 100、高點 112，寬度就是 12%。',12,0,150,1],
 ['風險','近 14 天平均波動不超過股價 #%','每天用高低差和相對昨收的價差取最大值，算 14 天平均，再除以股價。也考慮跳空。',3,.1,30,.1],
 ['趨勢','5 天均價高於 20 天均價','這一週的平均價格高過近一個月，短期走勢比較強。'],
 ['強弱','大盤站上前三個完整月份高點','今天的加權指數收盤超過前三個月的最高點，不使用本月尚未發生的價格。'],
 ['量價','平常每天至少成交 # 張','取今天之前 20 個交易日的平均量，排除平常成交太少的股票。',2000,0,1000000,100],
 ['量價','收盤位於當天區間上方 #% 內','例如當天 90 到 100 元，上方 25% 表示收在 97.5 元以上。整天同價時略過。',25,1,100,1],
 ['趨勢','距離前高至少 # 天','用突破日減前高出現日，只算交易日。數字大代表隔了比較久才突破。',10,1,500,1],
 ['風險','收在 20 天均價以上，且高不到 #%','若 20 天均價是 100 元、上限 10%，收盤須在 100 元至未滿 110 元之間。',10,.1,100,.5],
 ['強弱','RSI 至少 #','看近 14 天漲跌力量。上漲力道較大，分數就較高。50 大致平衡，分數不等於勝率。',55,0,100,1],
 ['風險','RSI 不超過 #','限制漲勢過熱。例如 70 代表超過 70 分先跳過。和下限一起用可選一段範圍。',70,0,100,1],
 ['強弱','MACD 動能在零線上','12 天與 26 天加權均價的差，減去這個差的 9 天加權均值。結果大於零，代表短期動能較強。'],
 ['強弱','MACD 動能今天轉正','昨天動能小於或等於零，今天變成正數，只挑剛轉強的第一天。'],
 ['趨勢','收盤突破前 20 天最高價','收盤高於前 20 天內最高的成交價，計算前高時排除今天。'],
 ['趨勢','5、20、60 天均價依序由高到低','短期均價大於中期，中期又大於長期。至少需要 60 天。'],
 ['趨勢','20 天均價往上走','今天的 20 天平均價高於 5 個交易日前的 20 天平均價。'],
 ['強弱','收盤高過布林上緣','20 天均價再加兩倍標準差。價格走出近期常見範圍時會符合，也可能已經漲太急。'],
 ['強弱','KD 快線高於慢線','先看收盤在最近 9 天高低區間的位置，再平滑兩次，反應較快的 K 在 D 之上表示近期偏強。'],
 ['量價','近 5 天上漲日成交量較多','上漲日累加量、下跌日扣掉量，近 5 天合計要大於零。這是量價推估，並非實際資金流向。'],
 ['量價','前 5 天平均量大於前 20 天','都不看今天，判斷突破前是否已開始熱絡。'],
 ['風險','當天成交量不超過平常 # 倍','平常 1,000 張，設定 3 倍就會排除超過 3,000 張的爆量日。',3,.1,100,.1],
 ['量價','收盤價不超過 # 元','例如 100 元買一張約需 10 萬元，還要另算買進費用。',200,1,100000,1],
 ['強弱','當天漲幅至少 #%','以當天收盤和前一個收盤相比，使用已知價格調整。',2,-10,50,.5],
 ['量價','收盤高於開盤','當天買盤把價格推到開盤價以上，仍有可能低於昨天收盤。'],
 ['趨勢','收盤突破前 60 天最高價','只與不含今天的前 60 個交易日比較，比一個月的新高更嚴格。'],
 ['風險','向上跳空不超過 #%','檢查突破當天開盤相對昨天收盤的漲幅。這個條件不會偷看隔天進場價。',3,0,30,.5],
 ['強弱','KD 今天黃金交叉','昨天 K 不高於 D，今天 K 高於 D，只選快線剛超過慢線的第一天。']
]
const fm=factorDefs.map((_,i)=>1<<i),allBits=(1<<fm.length)-1
const ruleOptions=p=>{
 const req=p.req??0,pool=p.pool??1023,depth=p.depth??2
 ok([req,pool].every(x=>Number.isInteger(x)&&x>=0&&x<=allBits)&&!(req&pool)&&[1,2,3].includes(depth),'請檢查必選及參與比較的條件。')
 const v=factorDefs.map((d,i)=>{if(d.length<4)return null
  const x=p.values?.[i]??d[3];ok(Number.isFinite(x)&&x>=d[4]&&x<=d[5],'請檢查「'+d[1].replace('#','設定值')+'」的範圍。');return x})
 const labels=factorDefs.map((d,i)=>d[1].replace('#',String(v[i])))
 const goal=p.goal||[60,1,5]
 ok(Array.isArray(goal)&&goal.length===3&&goal.every((x,i)=>Number.isFinite(x)&&x>=[0,-100,0][i]&&x<=100),'目標數字不在允許範圍。')
 return {req,pool,depth,v,labels,goal}
}
function snapshot(t,a,o,h,l,c,vol,run,ratio,rs,width,av,trend,age,dist,avg,location,ma,cfg){
 const start=t-Math.min(run,120)+1
 let gain=0,loss=0,m12=0,m26=0,signal=0,hist=NaN,prevHist=NaN,K=50,L=50,priorK,priorD,flow=0,high20=0,high60=0,vol5=0,sq=0,sum60=0,sumOld=0
 for(let i=start;i<=t;i++){
  const j=i-start,px=c[i],diff=px-c[i-1]
  if(j){gain=j<=14?gain+Math.max(diff,0)/14:(13*gain+Math.max(diff,0))/14;loss=j<=14?loss+Math.max(-diff,0)/14:(13*loss+Math.max(-diff,0))/14}
  m12=j<12?m12+px/12:m12+(px-m12)*2/13
  m26=j<26?m26+px/26:m26+(px-m26)*2/27
  if(j>=25){const gap=m12-m26;signal=j<34?signal+gap/9:signal+(gap-signal)*.2
   if(j>=33){prevHist=hist;hist=gap-signal}}
  if(j>=8){
   let hi=0,lo=Infinity
   for(let u=i-8;u<=i;u++){if(h[u]>hi)hi=h[u];if(l[u]<lo)lo=l[u]}
   priorK=K;priorD=L;K=(2*K+(hi>lo?100*(px-lo)/(hi-lo):50))/3;L=(2*L+K)/3
  }
  if(i>t-5&&Math.abs(diff)>1e-7)flow+=Math.sign(diff)*vol[i]
  if(i>=t-5&&i<t)vol5+=vol[i]
  if(i>t-20)sq+=(px-ma)**2
  if(i>=t-20&&i<t)high20=Math.max(high20,h[i])
  if(i>=t-60&&i<t)high60=Math.max(high60,h[i])
  if(i>t-60)sum60+=px
  if(i>t-25&&i<=t-5)sumOld+=px
 }
 const rsi=gain+loss?100*gain/(gain+loss):50,upper=ma+2*Math.sqrt(sq/20),px=c[t]*a.f[t],change=pct(c[t],c[t-1]),gap=pct(o[t],c[t-1]),v=cfg.v
 const eps=1e-7
 const raw=[ratio>=v[0]-eps,rs>=v[1]-eps,width<=v[2]+eps,av<=v[3]+eps,trend,regime[t]===1,avg>=v[6],location==null?null:location>=100-v[7]-eps,age>=v[8],dist>=-eps&&dist<v[9]-eps,rsi>=v[10]-eps,rsi<=v[11]+eps,run>=34?hist>0:null,run>=35?hist>0&&prevHist<=0:null,c[t]>high20+1e-7,run>=60?trend&&ma>sum60/60+eps:null,run>=25?ma>sumOld/20+eps:null,c[t]>upper+1e-7,K>L,flow>0,vol5/5000>avg,ratio<=v[21]+eps,px<=v[22]+1e-7,change>=v[23]-1e-7,c[t]>o[t]+1e-7,run>=61?c[t]>high60+1e-7:null,gap<=v[26]+1e-7,K>L&&priorK<=priorD]
 let bits=0,missing=0
 for(let i=0;i<raw.length;i++){if(raw[i]===null)missing|=fm[i];else if(raw[i])bits|=fm[i]}
 return {bits,missing,rsi,mac:run>=34?hist*a.f[t]:null,K,L,change,gap,upper:upper*a.f[t],flow:flow/1000}
}
function subsets(pool,depth){
 const v=[0],b=fm.filter(i=>pool&i)
 for(let i=0;i<b.length;i++){
  v.push(b[i])
  if(depth>1)for(let j=0;j<i;j++){v.push(b[i]|b[j]);if(depth>2)for(let k=0;k<j;k++)v.push(b[i]|b[j]|b[k])}
 }
 return v
}

let previousBox=null
function group(){return {n:0,w:0,fall:0,worst:0,big:0,sum:0,market:0,loss:0,gain:0,top:-Infinity,open:0,skip:0,flat:0,distinct:0,last:''}}
function count(g,x){
 if(x.status==='open')return g.open++
 if(x.status==='skip')return g.skip++
 const heat=x.exit==null?100:-x.adverse;g.fall+=heat;g.worst=Math.max(g.worst,heat);if(x.ret<=-10)g.big++
 g.n++;g.sum+=x.ret;g.market+=x.index
 if(x.id!==g.last){g.distinct++;g.last=x.id}
 if(x.status==='win'){g.w++;g.gain+=x.ret}else if(x.status==='flat')g.flat++;else g.loss-=x.ret
 g.top=Math.max(g.top,x.ret)
}
function stat(g){const n=g.n;return {n,risk:n?g.fall/n:null,worst:n?g.worst:null,big:n?g.big*100/n:null,balance:n>1?(g.sum-g.top)/(n-1)+(g.w/n*100-50)/10-g.fall/n*.5:null,w:g.w,flat:g.flat,loss:n-g.w-g.flat,win:n?100*g.w/n:null,avg:n?g.sum/n:null,index:n?g.market/n:null,without:n>1?(g.sum-g.top)/(n-1):null,pf:g.loss?g.gain/g.loss:null,stocks:g.distinct,open:g.open,skip:g.skip}}
function above(x,hi,v){return v===0?x>hi+1e-7:x>=hi*(1+v/100)-1e-7}
function below(x,lo,v){return v===0?x<lo-1e-7:x<=lo*(1-v/100)+1e-7}
function boxStudy(p,only=false){
 const cfg=ruleOptions(p),{req,pool,depth,labels:features,goal}=cfg,masks=only?[0]:subsets(pool,depth)
 const {from,to,up,down,k,lots,vr,amount,min,code=''}=p
 const A=D.findIndex(d=>d>=from),Z=D.findLastIndex(d=>d<=to)
 ok(A>=0&&Z>=A&&from>=D[0]&&to<=D.at(-1),'日期超出資料範圍，請重新選擇。')
 ok(Number.isInteger(k)&&k>=1&&k<=5&&[up,down,lots,vr,amount].every(v=>Number.isFinite(v)&&v>=0)&&up<=30&&down<=30&&[30,60,100,200].includes(min),'請檢查百分比、熱度與樣本門檻。')
 ok(!code||db.has(code),'查無該股票。可留空研究全部股票。')
 const cut=A+Math.floor((Z-A+1)*.7)-1
 const ups=only||p.fixed?[up]:[...new Set([up,0,1,2])],downs=only||p.fixed?[down]:[...new Set([down,0,1,2])]
 const sets=ups.map(u=>downs.map(d=>masks.map(mask=>({up:u,down:d,mask:mask|req,train:group(),test:group()}))))
 const cases=[],map=new Map(masks.map((m,i)=>[m,i])),mCache=new Map()
 function match(bits){
  const key=bits&pool
  if(!mCache.has(key)){
   if(mCache.size>=512)mCache.clear()
   mCache.set(key,subsets(key,depth).map(m=>map.get(m)))
  }
  return mCache.get(key)
 }
 const bound=t=>D[t]<20150601?.065:.095
 let iter=0
 if(!only)previousBox=null
 for(const [id,a] of db){
  if(code&&id!==code)continue
  if(++iter%250===0&&!only)notify('正在逐檔核對箱型　'+iter+' / '+db.size)
  const {f,volume:v,atr}=a
  const [o,h,l,c]=['o','h','l','c'].map(key=>{
   const raw=a[key].rawCents
   if(!raw)return a[key]
   const z=new Float64Array(Z+1)
   for(let t=0;t<=Z;t++)z[t]=raw[t]/(100*f[t])
   return z
  })
  const floor=new Float64Array(Z+1),origin=new Int32Array(Z+1)
  let last=-1,run=0,hi=-1,vol=0,amt=0,ma5=0,ma20=0
  for(let t=0;t<=Z;t++){
   if(!c[t]||!v[t]){last=-1;run=0;continue}
   if(++run>=2*k+1&&pivot(l,t,k,-1))last=t-k
   if(last>=0){floor[t]=l[last];origin[t]=last}
  }
  run=0
  function resolve(t,d){
   const e=t+1,z={id,status:'skip',why:'區間結束，還沒有下一個開盤'}
   if(e>Z)return z
   if(!o[e]||!v[e]||retire.has(id+'_'+D[e])||o[e]/c[t]-1>=bound(e)-1e-8){z.why='缺價、下市或開盤接近漲停';return z}
   const units=1000*f[e],basis=units*o[e],cost=basis+charge(basis,1,defaults)
   let line=floor[t],at=origin[t],fire=0,prev=o[e],seen=e,adverse=0,best=0,gaps=0,delay=0
   Object.assign(z,{status:'open',buy:D[e],entry:basis/1000,cost})
   for(let j=e;j<=Z;j++){
    if(retire.has(id+'_'+D[j])||j-seen>=60&&!(c[j]&&v[j])){
     z.status='loss';z.why='下市或連續 60 天缺價，保守按全損';z.end=D[j];z.exit=null;z.net=-cost;z.ret=-100;z.index=pct(I[j],I[e]);break
    }
    if(!c[j]||!v[j]){gaps++;continue}
    if(fire){
     if(o[j]>0&&o[j]/prev-1>-bound(j)+1e-8){
      const gross=o[j]*units
      z.net=gross-charge(gross,-1,defaults)-cost;z.ret=100*z.net/cost
      z.status=z.net>1e-7?'win':z.net< -1e-7?'loss':'flat';z.end=D[j];z.exit=o[j]*f[j];z.why='收盤跌破後，在可成交的開盤賣出';z.index=pct(I[j],I[e])
      adverse=Math.min(adverse,pct(o[j],o[e]));best=Math.max(best,pct(o[j],o[e]));break
     }
     delay++
    }
    seen=j;prev=c[j];adverse=Math.min(adverse,pct(l[j],o[e]));best=Math.max(best,pct(h[j],o[e]))
    if(!fire){
     if(floor[j]){line=floor[j];at=origin[j]}
     if(below(c[j],line,d))fire=j
    }
   }
   if(!z.end){z.why=fire?'已觸發，等待可成交開盤':'還沒跌破';z.mark=D[seen];const gross=prev*units;z.floating=100*(gross-charge(gross,-1,defaults)-cost)/cost}
   return Object.assign(z,{gaps,delay,adverse,best,defend:D[at],line:line*f[fire||seen]*(1-d/100),trigger:fire?D[fire]:null})
  }
  for(let t=0;t<=Z;t++){
   if(!c[t]||!v[t]){run=vol=amt=ma5=ma20=0;hi=-1;continue}
   run++
   if(run>=2*k+1&&pivot(h,t,k,1))hi=t-k
   ma5+=c[t]-(run>5?c[t-5]:0);ma20+=c[t]-(run>20?c[t-20]:0)
   const avg=vol/20000,turn=amt/200000,ratio=20*v[t]/vol,low=floor[t],top=h[hi]
   if(t>=A&&run>=21&&hi>=0&&low>0&&top>low&&c[t-1]>=low&&avg>=lots&&ratio>=vr&&turn+1e-7>=amount&&c[t]>top+1e-7){
    const indexes=ups.map((u,i)=>above(c[t],top,u)&&!above(c[t-1],top,u)?i:-1).filter(i=>i>=0)
    if(indexes.length){
     const rs=pct(c[t],c[t-20])-pct(I[t],I[t-20]),width=pct(top,low),av=atr[t]*100/c[t],age=t-hi,location=h[t]>l[t]?pct(c[t]-l[t],h[t]-l[t])+100:null,trend=ma5/5>ma20/20+1e-7,dist=pct(c[t],ma20/20)
     const extra=snapshot(t,a,o,h,l,c,v,run,ratio,rs,width,av,trend,age,dist,avg,location,ma20/20,cfg),bits=extra.bits
     if((bits&req)!==req){
      vol+=v[t]-(run>20?v[t-20]:0)
      amt+=v[t]*c[t]*f[t]-(run>20?v[t-20]*c[t-20]*f[t-20]:0)
      continue
     }
     const matchIds=only?[]:match(bits)
     const rows=downs.map(d=>resolve(t,d))
     for(const i of indexes)for(const [j,z] of rows.entries()){
      const phase=t>cut?'test':z.end&&z.end<=D[cut]?'train':z.status==='skip'&&t<cut?'train':'cross'
      if(!only&&phase!=='cross')for(const m of matchIds)count(sets[i][j][m][phase],z)
      if(i===0&&j===0)cases.push({...z,...extra,phase,date:D[t],avg,turn,ratio,rs,width,av,age,location,trend,dist,env:regime[t],breakout:pct(c[t],top),highDay:D[hi],lowDay:D[origin[t]],top:top*f[t],low:low*f[t],close:c[t]*f[t]})
     }
    }
   }
   vol+=v[t]-(run>20?v[t-20]:0)
   amt+=v[t]*c[t]*f[t]-(run>20?v[t-20]*c[t-20]*f[t-20]:0)
  }
 }
 if(only)return cases
 const grid=sets.flat(2).map(g=>({...g,train:stat(g.train),test:stat(g.test)}))
 const qualified=grid.filter(x=>x.train.n>=min&&x.train.stocks>=(code?1:10))
 const passes=v=>v.win>=goal[0]&&v.avg>=goal[1]&&v.risk<=goal[2]
 const good=qualified.filter(x=>passes(x.train))
 function rank(key){
  const source=key==='goal'?good:key==='risk'?qualified.filter(x=>x.train.avg>0):qualified
  const score=g=>key==='goal'?g.balance:key==='risk'?-g.risk:g[key]
  return source.slice().sort((x,y)=>score(y.train)-score(x.train)||y.train.n-x.train.n||x.mask-y.mask).slice(0,5)
 }
 previousBox={cases,p,grid,features}
 return {first:D[A],end:D[Z],cut:cut>=A?D[cut]:null,after:D[cut+1],features,total:grid.length,eligible:qualified.length,achieved:good.length,goal:rank('goal'),risk:rank('risk'),balance:rank('balance'),win:rank('win'),avg:rank('avg'),baseline:grid[0],...boxCases({})}

}
const boxNames={win:'賺錢',loss:'虧錢',flat:'打平',open:'未結算',skip:'沒買到',train:'前段',test:'後段',cross:'跨期或未完'}
function boxCases({phase='',status='',mask=0,page=0,word='',order='date',csv=false}){
 ok(previousBox,'請重新開始分析。')
 const {cases,grid,p,features}=previousBox
 const selected=cases.filter(x=>(x.bits&mask)===mask&&(!phase||x.phase===phase)&&(!word||(x.id+labelAt(x.id,ix.get(x.date))).includes(word)))
 const g=group(),fg=features.map(group),absent=features.map(()=>({win:0,loss:0,total:0}))
 let cross=0
 for(const x of selected){
  count(g,x);if(x.phase==='cross')cross++
  for(const [i,v] of fg.entries())if(x.bits&fm[i])count(v,x);else if(x.missing&fm[i]){absent[i].total++;if(['win','loss'].includes(x.status))absent[i][x.status]++}
 }
 const rows=selected.filter(x=>!status||x.status===status)
 rows.sort((a,b)=>(order==='max'?(b.ret??-Infinity)-(a.ret??-Infinity):order==='min'?(a.ret??Infinity)-(b.ret??Infinity):0)||b.date-a.date||a.id.localeCompare(b.id))
 const out=stat(g),n=rows.length,append=x=>({...x,name:labelAt(x.id,ix.get(x.date))})
 if(csv){
  const title=['代號','名稱','狀態','期間','突破日','收盤','前高日','前高','前低日','前低','突破%','平常張數','平常成交萬元','量倍數','領先大盤百分點','箱寬%','波動%','前高天數','收盤位置%','近5天均價高於20天','離20天均價%','大盤狀態','買進日','買價','含費成本','防守低點日','防守價','跌破日','結算日','賣價','淨損益','淨報酬%','同期指數%','持有最大漲幅%','持有最大跌幅%','缺價天數','賣出延遲天數','最後估值日','未實現%','說明','設定突破%','設定跌破%','左右天數','最低日均張','最低量倍數','最低成交萬元','RSI14','MACD柱','K9','D9','日漲跌%','跳空%','布林上緣','五日漲跌量差張','必須符合',...features]
  const fmt=v=>typeof v==='number'?String(+v.toFixed(6)):v==null?'':'"'+String(v).replace(/^[=+\-@\t\r]/,"'$&").replaceAll('"','""')+'"'
  const parts=['\ufeff'+title.map(fmt).join(',')+'\r\n']
  let buf=''
  for(const x of rows){
   buf+=[x.id,append(x).name,boxNames[x.status],boxNames[x.phase],x.date,x.close,x.highDay,x.top,x.lowDay,x.low,x.breakout,x.avg,x.turn,x.ratio,x.rs,x.width,x.av,x.age,x.location,+x.trend,x.dist,({1:'多頭',0:'一般',2:'盤整','-1':'空頭'})[x.env],x.buy,x.entry,x.cost,x.defend,x.line,x.trigger,x.end,x.exit,x.net,x.ret,x.index,x.best,x.adverse,x.gaps,x.delay,x.mark,x.floating,x.why,p.up,p.down,p.k,p.lots,p.vr,p.amount,x.rsi,x.mac,x.K,x.L,x.change,x.gap,x.upper,x.flow,features.filter((_,i)=>p.req&fm[i]).join('、'),...fm.map(m=>x.missing&m?'資料不足':+(!!(x.bits&m)))].map(fmt).join(',')+'\r\n'
   if(buf.length>250000){parts.push(new TextEncoder().encode(buf));buf=''}
  }
  parts.push(buf);return new Blob(parts,{type:'text/csv;charset=utf-8'})
 }
 return {stats:out,cross,signals:selected.length,factors:fg.map(stat),absent,n,rows:rows.slice(page*15,page*15+15).map(append)}
}

function bxExport(){
 ok(previousBox,'請先研究。')
 const {grid,features,p}=previousBox
 const csv=r=>r.map(x=>x==null?'':typeof x==='number'?+x.toFixed(6):'"'+String(x).replaceAll('"','""')+'"').join(',')
 const fields=['n','stocks','win','avg','index','without','risk','worst','big','balance','open','skip']
 const cols=['結算數','股票數','勝率%','平均報酬%','同期指數%','扣掉最佳後%','平均曾跌%','最深曾跌%','虧一成比例%','平衡分數','未結算','未買到']
 const lines=[csv(['突破%','跌破%','條件','代碼','可排名','前段達標',...['前','後'].flatMap(k=>cols.map(c=>k+c))])]
 const goal=ruleOptions(p).goal
 for(const x of grid){
  const g=x.train,can=g.n>=p.min&&g.stocks>=(p.code?1:10)
  lines.push(csv([x.up,x.down,features.filter((_,i)=>x.mask&fm[i]).join('、'),x.mask,+can,+(can&&g.win>=goal[0]&&g.avg>=goal[1]&&g.risk<=goal[2]),...['train','test'].flatMap(k=>fields.map(f=>x[k][f]))]))
 }
 return new Blob(['\ufeff',lines.join('\r\n')],{type:'text/csv;charset=utf-8'})
}
function boxPortfolio(request){
 const {p,capital,slots}=request
 ok(Number.isSafeInteger(capital)&&capital>=1000&&capital<=1e10&&[1,3,5,10,15,20].includes(slots),'練習金或持股上限不正確。')
 const cfg=ruleOptions(p),A=D.findIndex(d=>d>=p.from),Z=D.findLastIndex(d=>d<=p.to),byDate=new Map()
 const reuse=previousBox&&JSON.stringify(previousBox.p)===JSON.stringify(p)
 const events=reuse?previousBox.cases:boxStudy(p,true)
 for(const x of events){
  if(!byDate.has(x.date))byDate.set(x.date,[])
  byDate.get(x.date).push(x)
 }
 // Make selections using only information available at the close of the signal day.
 const order=(a,b)=>b.turn-a.turn||a.id.localeCompare(b.id)
 for(const a of byDate.values())a.sort(order)
 let cash=capital,nav=capital,peak=capital,dd=0,minCash=cash,exposure=0,denied=0,skip=0,trades=[],positions=[],curve=[],used=0,matched=capital
 const mark=(pos,t)=>{
  const a=db.get(pos.x.id)
  if(a.c[t]&&a.volume[t])pos.last=a.c[t]*pos.units
  return pos.last-charge(pos.last,-1,defaults)
 }
 for(let t=A;t<=Z;t++){
  if(t>A){
   const held=new Set(positions.map(z=>z.x.id)),orders=[]
   let left=cash
   for(const x of byDate.get(D[t-1])||[]){
    if(held.has(x.id)||positions.length+orders.length>=slots){denied++;continue}
    const value=x.close*1000,need=value+charge(value,1,defaults)
    if(need>Math.min(left,nav/slots)){denied++;continue}
    orders.push(x);left-=need
   }
   matched*=1+exposure*(I[t]/I[t-1]-1)
   for(const x of orders){
    if(!x.buy||x.buy!==D[t]||x.cost>Math.min(cash,nav/slots)){skip++;continue}
    cash-=x.cost;positions.push({x,last:x.entry*1000,units:1000*db.get(x.id).f[t]})
   }
   minCash=Math.min(minCash,cash)
   ok(cash>=-1e-6&&positions.length<=slots,'資金或持股數異常')
   positions=positions.filter(({x})=>{
    if(x.end!==D[t])return true
    cash+=x.cost+x.net
    trades.push({id:x.id,signal:x.date,buy:x.buy,end:x.end,entry:x.entry,exit:x.exit,ret:x.ret,net:x.net,why:x.why,trigger:x.trigger})
    return false
   })
  }
  let invested=0
  for(const z of positions)invested+=mark(z,t)
  nav=cash+invested;peak=Math.max(peak,nav);dd=Math.max(dd,(1-nav/peak)*100)
  exposure=nav?invested/nav:0;used+=exposure
  curve.push({date:D[t],nav,index:capital*I[t]/I[A],cash,held:positions.length,matched})
 }
 const open=positions.map(z=>({id:z.x.id,buy:z.x.buy,trigger:z.x.trigger,entry:z.x.entry,net:mark(z,Z)-z.x.cost,line:z.x.line}))
 ok(Math.abs(nav-capital-[...open,...trades].reduce((s,z)=>s+z.net,0))<.01,'損益未對平')
 const list=(byDate.get(D[Z])||[]).map(x=>({id:x.id,name:labelAt(x.id,Z),close:x.close,ratio:x.ratio,turn:x.turn,rs:x.rs,top:x.top,low:x.low,held:open.some(y=>y.id===x.id),cost:x.close*1000+charge(x.close*1000,1,defaults)}))
 const win=trades.filter(x=>x.net>0),lost=trades.filter(x=>x.net<0),n=trades.length
 const sum=l=>l.reduce((v,x)=>v+x.net,0)
 const annual=[]
 let prev=curve[0]
 curve.forEach((r,i)=>{if(i===curve.length-1||Math.floor(r.date/10000)!==Math.floor(curve[i+1].date/10000)){
  if(r.date!==prev.date)annual.push({date:r.date,ret:pct(r.nav,prev.nav),index:pct(r.index,prev.index)})
  prev=r
 }})
 return {signals:events.length,from:D[A],to:D[Z],capital,slots,nav,cash,minCash,open,trades,curve,annual,denied,skip,ret:pct(nav,capital),index:pct(I[Z],I[A]),mix:pct(matched,capital),used:used/Math.max(Z-A,1)*100,dd,win:n?100*win.length/n:null,pf:lost.length?sum(win)/-sum(lost):null,list,labels:cfg.labels.filter((_,i)=>p.req&fm[i]),riskLimit:nav/slots}
}

info.factorDefs=factorDefs
let lab40,lab42,lab43;return {market40:p=>(lab40??=regimeLab40(D,I,db,labelAt)).evaluate(),duel43:p=>decorate43((lab43??=cases43(D,db,lab42??=shapeLab42(D,I,db,labelAt),minute(),labelAt)).get(p),D,db),shape42:p=>(lab42??=shapeLab42(D,I,db,labelAt)).query(p),boxPortfolio,bxExport,boxStudy,boxCases,info,run,paper,observe,findStocks,profile,experiment,labSearch,labRun,labQuote}
}
const liveHost='https://twbox-monitor.twlab-5d564d661ba2.workers.dev',ownerBox='n6a0Ysr5fO7qSBoLoOJJbWnn0i1IKHyHJEbRfqoGF-0Cc8uo0xepwYJcMngl4AVpSu8w93rTONXiYmTE99NwdfbITWy5dCU'
const lockKey='watch779:pack'
const saleDate=ms=>+new Date(ms+28800000).toISOString().slice(0,10).replaceAll('-','')
async function remote(action,body={}){
 const pair=await unlock()
 ok(pair,'請先用原本的專屬連結開通。')
 const cap=td.decode(await decrypt(pair.aes,un64(ownerBox),'owner779'))
 let res,data
 try{
  res=await fetch(liveHost+'/'+action,{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(18000),headers:{'Content-Type':'application/json',Authorization:'Bearer '+cap},body:JSON.stringify(body)})
  data=await res.json()
 }catch{throw Error('還沒收到盯盤服務的回覆。請重新整理，確認結果後再操作。')}
 ok(res.ok,data.error||'請稍後再試。')
 return data
}
async function liveBridge(p){
 const {action}=p
 ok(['state','arm','off','invite','subscribe','unsubscribe','test','rejoin'].includes(action)&&model.info.unlocked,'請先切換到已開通的完整歷史。')
 const locks=await cache(lockKey)||[]
 if(action==='rejoin'&&!locks.length)return null
 if(['invite','subscribe','unsubscribe','test'].includes(action))return remote(action,action==='subscribe'?{sub:p.sub}:{})
 let data
 if(action==='arm'){
  const a=model.paper(),pos=a.positions.find(x=>x.id===p.id)
  ok(pos&&pos.mark===model.info.latest&&!a.history.some(x=>x.id===p.id&&x.status==='待次日開盤'),'請先確認最近收盤價及未成交委託。')
  ok(!locks.some(x=>x.id===p.id),'這檔已有設定，請先重新整理或停止盯盤。')
  ok(p.stop>0&&p.stop<p.take&&Number.isFinite(p.take),'停損價要大於零，且低於停利價。')
  const {id,lots,cost,shares,mark,entry}=pos,ref=hex(crypto.getRandomValues(new Uint8Array(16)))
  ok(JSON.stringify(ledger)===JSON.stringify(await cache(ledgerKey)),'其他分頁已更新，請重新載入。')
  locks.push({id,ref,entry,lots,cost})
  await cache(lockKey,locks)
  data=await remote('arm',{id,lots,cost,shares,mark,ref,basis:pos.price,stop:p.stop,take:p.take})
 }else data=action==='off'?await remote('off',{ref:p.ref}):await remote('state')
 const keep=[],applied=[]
 for(const lock of locks){
  const r=data.sales.find(x=>x.ref===lock.ref)
  if(!r){if(data.items.some(x=>x.ref===lock.ref))keep.push(lock);continue}
  if(ledger.orders.some(x=>x.live?.ref===r.ref))continue
  const date=saleDate(r.sold)
  if(date>model.info.latest){r.wait='等盤後行情更新，再記入原帳戶';keep.push(lock);continue}
  const old=JSON.stringify(ledger)
  try{
   const pos=model.paper().positions.find(x=>x.id===r.id)
   ok(pos&&pos.entry===lock.entry&&pos.lots===r.lots&&Math.abs(pos.cost-r.cost)<.5)
   const live={ref:r.ref,fill:r.fill,sold:r.sold,why:r.hit.why,net:r.net}
   const at=ledger.orders.findIndex(o=>o.date>date||o.date===date&&!o.atClose)
   ledger.orders.splice(at<0?ledger.orders.length:at,0,{date,id:r.id,lots:r.lots,side:-1,atClose:true,live})
   const actual=model.paper().history.find(o=>o.live?.ref===r.ref)
   ok(actual?.fill===date&&Math.abs(actual.realized-r.net)<.5)
   await cache(ledgerKey,ledger,old);applied.push(r.id)
  }catch{ledger=JSON.parse(old);r.wait='持股、價位或金額未對平，已暫停入帳。請核對原帳戶。';keep.push(lock)}
 }
 await cache(lockKey,keep)
 for(const r of data.sales)r.booked=ledger.orders.some(o=>o.live?.ref===r.ref)
 for(const r of data.items)r.local=keep.some(x=>x.ref===r.ref)
 return {...data,applied}
}

async function api(route,p){
 if(!store)await openDB()
 if(route==='monthly47'){
 const pair=await unlock();ok(pair,'請先開通')
 const b=await decrypt(pair.aes,un64('dNfI_6QI-c_PS9uYDqlLBJwSDljn5T8578JGMn5-U88tSZXVBG_rdZn2pPBio67OlZQg-yBl33pEQbd9_DZ0lOkx4yMJ9GvYIZDDjt3yhEbNyMV39Cb8BlNc2fIVTrt3AVHCIKvVOPcP75PdhEa_WJmCOZbJvmLUfpngkbPlfp0Qhf-6nlzwoduuzmp5VrkybEt4dRRJ5bP5JDbpR7jxjeu4tPRnNTCKpeSplu_agXFpxcCPeqc0vs_6I00fgXkmb3YCMkL2t8RNKzG4TXjrqNYKvcvTSGpWKl6U626Opmy8l7YClWTOQiL5pzUB4rch1cO_4fV4iVJNcuO2rYAm8UjyVwakPYLY_z5jWPzfWZoZZJJhWPF2gNN3dsUVtAP1u5KtZBto9jRsshMRksAkqKDAPE7-fPgs0YksuDACO1mJ9wD-rMT2c7nBjw4SsYYdm7IB91KdfWHGXqJNR6AlBu3Ec15FFSQyLzYbGafqnhDjxsjMVc4bc1yLNn1tbpPfd9ck9d5yqSs5ecnjgpbwlsIcvYi6AGt4CkxOFjhsPocMuFJgvjpD4YOFNDWARFgJeY_Z6AYwwGBg18AOzkbQq-nvVisw99CLbMgcIiUXO2QeqGALKOwGHryVIqes2Sy_ac7-bH6rfp9urJyTpiJsHWkbfrx87lATLOtWVie-RSobs7pvAHcriQjiICGN8Qmn69NqXE2Rfr9oTAoggW5DlHbokMIdT1aZVy2GBhn8ShgAIwkl1O5jYe5c0Ppvq8j2OpnelEgRnoWo9EF4effX1LmgCkGZ24vHMqsDJIGUq5ipCkh4EhFZKDAz8gskiIDmhX2chR26x1h3b8dLthKGgykNJoTcb48wZCos3ScGPaJuT3ji1oY9YNDnaDRzh0Ik7JcL4fckmp3keIZ0yXFd-za_ZwdQ1sPvfald72gpX8HcLG4rXzEnOtOvLn3JhppbmEaQxCB0wBBL19r62iwhRkg6CUtMpALB9FGcUF3Ynms6BHVTALDlWN9Fyw8MgbCchDY7kuEnkWgxGUwOoJLLry-Eo1o-VR4xrCgwMDmpOO8EntwKO72ClBa77D7ercoHjcacC4xTQpmYFoS3xeCtOk3FyDBaeSZYOu9-urlupfaKE0V4ERlD782cTqZy7dsP2aAM4qrKc3bN4iYNKFhDv_o4Pa6v5BOEpZ6SYdAjXU7klcWQrdS6XZANZ3ZcEqetR5M3ZaENbrU2zxAwySVNWPwAxM-GOQVrJ0y4Cw5_Lomx2emFPHskWWFZSzlddDa-UbKwXtxeqOzrotGWdK258tEl8cP1gYMD4HDDqJ54Dw5ujErpV6bbxSHyu1vZrjowtbb9BiGMp10YDutlewvvetnmkVS3BUYBHgZc7lpS5B1_VKiWK6bs3CHxjzKvQITBhc8bBYVC9g9mJOkeHxAlQK7X28A794Pldnl4neBSj5Ylk9Tva5nXxWcTJpsS1F8vclwECt0JHiaoV1F24mUdp1dtWFGG10xQZFQDovEC3igOsgZfBnzbhFsdybTvXxbtlFaufEL-rxPW_QZOUlogAUEj6jrug6RCoqrPhd3Ta950pqHzqWI5mzFPDy_i-egXbj8G0OPjqoihI86Q1BQtFK49MawzK9o7EUxhp_gxBSX0UC_BLr5Xc85VyaI3yLE8YIqlzAvQfeOusISMHoLZdF1I1yyt1ezAN-Bz30q20ZK2Ced3XoupX9xrX9lHqKHuacDagXiPJy3ij4Eg9YgBAsEGdQzdqAkfL326t_2yCmSow-hNgfPH6hZW6e7yGmRuYFrUB7GzdkjVjvEyULzNVOL1_D8HjWqfMUj7Dgo4-zj7e0Ff01LWrNr1Y9UtjQE4lW53jW2TRm7-myTKO3esJENX348tfp9NTpha-PbvdYJcuLUGitHh9RQkETWg6tR9qZWtJ0czRKAcJgwRUeAhvyXszasTKrV3aHnxzmaUgERJInP__KeQQS2cbkhVIPqr6S8VGwA7otAaS52yzQUPBWMGVh2IQ6rjK6xcm-q2s7ZUnc4doBg3oWaX7-wlGZj1QcEyBK7Ql2hGYeeBj_D1kGUz4Imj6XgU9WsptDLLW3dvLNK4Y_ZgQy6nzbBOYWn6TTnc6MRkoN6-fHLA9UNniOryuDC5FCvq266Hc0yBYsaEImKKbb04ZG2xLpGqpQDYB70X62TdB-ca20B-C3QZVoteJvFIU8mYzZSaf6cQfhPcHHArgjc3InpqUh2Q1Gu0R0dtJgnkqHULLR2arKvDpyO5S5EKvBwz0JUksI7qn1gnypSab5kEuDBB_jIeW3etzT68tEFn00sW607lhqmnPtWCMkacEFukOArfTPMSNS0IBuNtUCzhOFm2BNooLaHxIdBn1StyPTFU_UYqAFfW5UaGYoMVhMvd7U4tbLFdCKPOJaEAfRal57J9R9d9yXjzPta01vR2ycg31poLX2dzLW0XNcP-0xhX9j6HlaTPblgdJ7z-SzlR4KaPEQHsxoMBcj0H1ydn2ljEr2Um52olldvCrdkhsWw87w1fiBbi1bm2I3alLp49B34G7uK67PNwcouia4kRmavP3v_73OHu49ujCOtRskZTjHTP9YAiPgpzA3r2N79eWLkVN1hAASYD1525TrGqPUb24jA9XyA7JmchXu9K6KqJ5C_gHc0ionVffcIPv3gToBd8g5nnQNA2oxsUg-YF1_lvaMj4OyJfQXs40oNeo3gzvOomcQmcVDdrYgevTOgt2FKPM0uO7RS8m4Wd1kIVR4wlYRLsv8MSQTHCEqzva-WgqsNvs2uM4maCuWHzzCrIG4ULh-SBcbqJuyj8ft-w0-e9KHe8eMHEI8VL3D4bj091dTP1v7ftTp-fY5Ojir33JDBfePVYzHxFkGXk7btBWa4r1Jx7hamOMB83t1jNLks6SH9ADWqHtzKJ0zOnR2wLrKaKZWD9x6WpT1l5IKj_uNWYap3b1PYggPf8nBcb0s2sPrsgnATccKO6CaZ24nMRo5CmHQb1Tc2_aXI8Ll5U8Lhz6AFxjmbPvM_61JGN5opYgXm-YvjKaVyaTrVPGJ3S4olgHp6xWSx6AtVOFhDOGlzEj0UihiAEvdgkoQ3Hp0wO5jYalg9y5FiS8HFsZVgXP7OsUpJ7o2MmYyHZUHwBl1pbSUTUdhmyrq2PvttWFHXIKAE5SSf8C9a5p2lrTiRRJSCsz5KBAAhsnf1KeUXl0SVIZq_0KTW1Ni9uY4351r5fIPPOOvYtFTdrifBLK2hyxH1zCXqB99ziuRWNDXgh1Ypwmd-WqQs5TkPr5GkOL9rXqBn0UMN9n2Mnn1J4i95KMLxKrDSQA3X2cZnYyJ_eKibuEXvek0BVsi4peZSdw-KZOvHPEyDWhlAFqwOWe6kEIgUI7fcy4vx0VRAy8C-Uzd_EUfwo4Ige9nioSYxKMNQV53oenvGfWWq7qCrodTGQy_1eowzzbaFK3gy6pns0OyoQbD3HGuhtnnYD9VvBgS-MR4xT1HmA-HsDPjN1CzJz9oammAZnhKInNCy-8w_V4Na35wEryftxQpm1pmTxoj4dmjKbDqXJWWdrwPsfOhvLSCY_sOzPmWf3BPGT3Q_jvnnt04vEHG5mWk5uLZgb3GOApGKblB__bwq2p_6g7EdfZDb6NCOYpS3duKKQF2xF3sg2uG6LtAdQ-D-xcSO3aZTXOiVIkL3W86nh_5XhZoDMZY9olYtcxgDTI8SMGQoq-ZPFJt9Z20Xh7mi6C0nd2GSL66QXucVOheGlPUmgNOCvAVtw-mGTNl5bpmRY-ybePhA1yHn-VkGZR_JJ8fXEKMc074wg8p34MytavECVkQJ---LCD6d6sYfKdHaIoOjqtmatf-734w5MS5kusLvc3hbqyvJYZAecYd5QPhVNyE4Ynnx9OmudwmHcvlniCwD0uq5demrZQHTX66XimvAW8uFS-bcCJ_4lfRPjB0agU4PDbvFx9Skd70uv_le0E6B8rdRi1yloPJdkJ7_DOxsCYgc_PXTg0DQeahEj631OzakdasQmIDl36LANOeV8HCLW5mvhRieDa6rVcz32wF3L_HIX3vtyiu9FGiQhrCN5p5suCDvy5CRHxcOZpbwnFV4wrdUyA-rUmHJuEn5t667fhKvxkbaSe-L5g_qyYmeUWKCMpObpvjWs9GsiUbB9R0vxpUOtEUth3bYTHq_RfYSRz8uEhtZ18R5EabIbZDC-TW6K1KwSNL0jNvZfJ_Iurj2hCqWpuXHcLhn4Bt1AOYstXCuDPQalMMiaC-SVikRCTmBCY9l0kU-vc0axOUn1NTHIRG2-F4Ov3_fqIDPpUd_vwq2fmz-ZKyJEkE_6b-6FiquQPSLt4Hd5hArO-cSnvSCKcIIjabG5z6kok8cv89PJephrrWmoVvcbRpwpWROPEBDvEBGO_aylljwUoQpS8WYiivtbXGSR02h0VhaXbx8kYkypmk-9mpAGqiMaWDpwVaqjXot5HmJ55j0ONWb95Qglv65OqbPyzpvuR1j3j4Tu2zIluU95UH_XNsomajOJ7H7u0LnkSMGKxsSS8XMNwySYq7gf89q0l1WwBQ6P88E-n2PTUgn4MCIsouMsvCVX0EKNogrIP1s2UDNRZV2R2fcOJGhwZna3acK-MlnATNRjLjYfySSQ8jqYTZyhhIy4xXpiRiO-RW2f172sGQX--WPzaH3G7SUpN3d-3VdkaTgl8p3dX8fOTuGzWwxMwieayTtz9KcuU_vyObdYxeEZ1eHzkDIcnDA1NJoB2n45ovxUaK4XmrHY69JEmctioB6OATwjqDYrBOqPsLVuskuURnzV-odMHcMvck6CXOvTWJGmBqMRay8CDKRMM-vbP67mgFH1_7GKm0oFOnkIde3MLWkApyT5jfzitie9QcXWMjjOUFb5pWR97AL0C8CFXsTVPHe0o5NbAa2LqjLgErDutoSNcZ_jDYqEraPnvcYMJDUwC9L3ua0wjKgt75yiXunQLgs-ls3bWLBV4v0Dbq7kEejWB6fz2GZPKU1B44EqfKqCmYGY6M-gbqJQ6siS6DuYr8bTCXPwvUpU7H1wU2MojBo9WMWOp-5pcC6Rgp_bZE6do2sKF9DXP5Q_whC6JQ5QWQoPE7IkJIEaI3u5tP-OsGuFAnJcUmX-CfcWWdkAujurc6Wp7H7bmBJ2zxABWCbVKMOYoGK30dRyBNVr2w0Dy0qYMSSB2bWwEWwNHUAreR5dcWy2cClXPMysnP4pRKzM4FxOPPDQPuCgnWRP-ODj7VLhJWv2vSOWlDuHZGQOjK5nSzOWUniNiYU8XT1TtZO0uybqKoGevZ8mlc2MIAaoujsd9s9FcJUmOnNXd2d5YzFLyqCZmx6UEkSf0SF06Smmvd4dAxUwV-OMMmS7C_l_qC0Guyc5KMlctCAjuy13RFbdhPMxnE99UDc-YdndHjSgJcV-oGr_v3Zjiovf_7bZD6y72Pv30cEXZl8rBtuSYRsBhA1FaP2FJ953mhs2kM4mhcCzrPSADMS8yNUrTxgT7uPER_L3mrUJeoMrZrFTIB9r8EyoUuvSf23tO1ZiwbOlCAnMT37zlviqGUHWJ-FIHMUVn8RylYjFF05GmksvKI6vVO8XioyKRt32Ss29yYp-9eVtvNh6ulyBEWRpKaZPEY3awQNQ3KUArooWOCOaTDgb4sLG0dtOvRoAxkh0BbsPnrP4fmjXM-segh8hhd7lKp7mYElFKqT-MFHo0Q1nDH0FbkYrAneRV_9kZB1288gn_xo5DiMMA4BX7NphwetFU6cAUtqAFGLI348a9oQoHDrd7xKwYze-NY0862KLSCLq2Yuy1zOD56GN53KIsiMRrLo5dPhfYs1zc9_L_XpiZcmLEBNLxrHtPqUmLTr1Gx0wROGtUC362ReDTcQ8vUwE3J6S7t7m1dhCW3o03EAun1GkyV0fTJFqQsl1TeJ14e5-j9Rasm8Dv7OmPMPdy7N_6xUi1xJ8MGuVoHjmx1qLNxcuX7hIOeaHV2lkoMpwnYuEMVqsuTsFjnWyLpPdkdw6hiI5r0pc_vxXmX3A4a_d8EGq-R5W1i-B3mqw48bSgh5BWQ7GF2X5HqA2OsEej3cIyxVJp8gJ-Oa6bD7m6--LBaKP_mMBiLgO18Of5U0APu7gNzwCj_PoOAnRw-EDAc0hrrBBZNjMkp80nFllUkfeTWjZG1AjODEFJEMYo086MzqoJMfWoEqp2yCC_a2t0CfXNOaRDp3ct4Uw6ZCS_DXJGQyXp9MPYKmxCvRVRc9t26XQ4rxTGe8FJRrIH_65B6m5besquoT_054Ug60Qbg7MRE3DuPJl8pe5cbQmMMSiI_zmsxlycoXzQBc1BkeUZt669NtWvomRJmXrpzrssAKGBm3JgtDTN5jvre9b4vL9dFbxNQmpk_ewxjcgER9L6Zb-cUjH0KxgtUGaRAvQpZX8kKYRWjxglESkO6Y3Tvuh17yroHrI-QMUIgJRDOW472C6r1NIKm5xAnOKlZ-5bvxDyH6wlh7bcTd7vpq5F6aiOBsyLuNe1I-4FOKDtX0s8kn1CCYE5HCQcx48lBHvD8VMHf_3Zwh6kIqxOW3Rp_NrdiqrGXrdATxRZvci7s1aVjdbSEb2QebkmYD6Dicc0HuJsh2ZB1oftje_JO1zMT7QbVUJTjeLEfg5YdWR6kIihjZ1MQHr9xbTA6-XVb3cba3nBRn35m3dmRB4Li-agxwDWTVn8sLWQlPHDgPKAGEM8KW3Vp8Fe4399XKldQ4QMrgKNyGSBA2ppsSQP6dYFIjbl-pLvqipY_r6qY9QtOvTjoHMLLt5ZCfEnRAd-dErQ2jDzP8NzXwYew5FR2yhU7ggV9CbIpL3ALVysX9J0ryxxWQh1O_u0jM-15V6HR6lyv_hIEAWZXyrAfB3cidEY-S5XQDBvLQEkVrk6oW5eAhLZsKZOHI3uz1wxBaR1eZkw5cEf62lUCUpNe_9ELm7LzH7JHZdpFeYvshGqgbv1iGy1s6Q_aFnlSbpyb6ijqWUVPsSS68IS-rC-t0OBd0XToDMOpSw1ruNLi3h2m0bF2jsMeXk6NTIwSfQlg3bitvN6K88Lz7xUdbNXGYf2VZgCDaPziPq3xNC0Qxf6QJjDpxcSjHcqcEXclDuhokFioXzxFwGeuAR1yYLroR4_3g04vXTD5yGYNwq2EI74iwcCOL1zpRMi3gLH_oNpigie06cfwfmRozp9_1G4T0ng7NVg9c_x_QyP_5OEnPxsUGmhDG89JEa3W5xwtRIhmUlu76yEIb-AcEA-l6dATgXFiL47fIRxrbL7zKl7b6z65-b5m9GQgbD0jmrwacjKXac-Q4CcFHbq1iUeihXeEX6PvnpCfaEb1PdVUhFjXK5Orze86QZgUd9SeUiQYYG2HwzWF3sJpuPuAqed_tZoy0qAX0S2RjGllY-rS0MDh9qkQQJejfga5eULYVh5nVmibTF7iep2rVRWZgRwl6xCJe3giEWlUuRHEAAnMaE-1KHW4IIAbr8HLLMzLzU68INZ-XnPLaxdENWEc1lb68Ki2hxgHVT3KfWWcUkJpzYdFneluuCjj7p62buN4CIoQmayeb3PHAosszCsiizMcakRan5KH5rHDScrPzCCBfa9ucUkxM69uHmTDdjwvb1sNlcbj0yDjtpUrLGYFwQPhYZUs5nC_CW-yLxgJxkuwzwAsarcVX_OBM7ytcb2Z5nODwbTPeEhbyhOte6wtvIhNVXQb9xdxVqPYHMAZ8bmIPYevt0B0mz75uULKT8HaUUWJiIiUoK2-wbSn7FMV4b94y8IT5LuBZA87b9GbswF92ixC0jkpZ8VWHPtqwYgG990PBx_KNTF39uKP-RVPyS1_mywZXR4JKMaoe_Mp-jRGCr3xcUfdIQuVO75XBChUTKlrMbrK4P-HhDgA6x2RQy500vUmOqsW8vW5u_xgwK3mvZg0dZ011EcDOtOWnTDKVzl8a3jZg3VQAMGYtmcLy3SuJU9uUBZn0kWxD1FFez1MwWf3TxemnzuICRmzNz7zqfHEy_veWDoJJmGO2ddrvTObFDvFsDQWqwEcTEH5Ks_UPDYoGwLezwWBrJhCdopDEA1Qi6Ps5NZC_AmOqECtgxkM-hhIEAB04yKax03qDfbbOna9VThmi-WldjGP-D3Ufk0YLrjuLB2Z4anrjqGY-fejn4_nFpWFllOP18zH1lvGjXK1o0j0C3iyC4kS4XAqHrbwZtVO9YJionvQhGZaQQyUw0g9l6vpUH0zpjqcvrrfM47LP5JsbGNKwtEjzd-KEXmDPq8VRdd9chL4yX7hXXwcuaFXu0OeH_QP8Yrin0WnIomiUo676LPYoIWbj8mCB5C5gZB5wh6S_opzbnL7MnGnnt8XZlyVkGOo9QG3-6-Y4AMqBR6r-0_MowqXhFxPv6IKwaPpxgPUlNpdrdcqSM671cDOqYDwjyHDp69fBIstE04I4PNV6JKCMyaiU8XMKAKwByW8zVqg7eig-ImvzcH28Lxpg383z6LvC8qK_agy_8svoobPjJPjEcdVoWrJ-BPYRE4SaTac9LCuu7QgBl3TCbQOPcIQxqnGk3Q-NU--DI_MDtgxDwTzfA46_I6Nk3yO8Nccvf-n7KMVpGforTuZRM5syvwRlEQ0YFhGxXng-SINptNExXKHN1UmUySbYnOrq8xIQ7eMZ41Ykf0KHNQXpVQyBhwBElPjJCKPazs3-VDCDgAAdsA6tDiJY1nfkcVc1g3Ci62FdHbnc4KCvOToYFyYHKfmZIKD_z2-liRXGC1cDeF2zJlYjk57uqnUKGZY3YW0oFLNcp5RaUELRLDJmQo8iAOUrKFW4Mciuuw-zrNEcF_StwTX28KjKD1556k33sfNAkzT8S6E0PsQS0SbbERrAxyRM0-EhZEZWzyB199y2-9THHVG1Kp_dCtgy31pGV3FBozvGuTQrWGytBScGi5e2EheLTE5poHB8UdmkLCjNp86Gt0kQdv4TdAuMI1_Xefnntz-9_dkiDah-zGajNJCi42CbJkc0aP5HmAgYIt-ENlYuDUiKYaYicZ9sOrJtxufEPCB0ViCLN6S-DIYN2-6b7p7ubWiJS750KXbMFBufDbXj_qUbkCcA7Ad8MLz35Q8AnlrYWl1Bn72EKjuw38iuhv4VOXB0VYJlPEYIJqbEPxYBZSF-oceAqPLhpKtt5yaliyGBk5nU-nIC-u-4XZbxb66XjX7ddfkPlz7I09ISiLC7u2A_u7uoTjGzL87jLbUHvmIN6qhzQ4bx4oHY_HcgmJL78CTM_Goi3TEOwZLz5Npf6AZzJBYtDNzgkuAVa9O00tqobjlf-POC7qBsIgOd8YKvDbhjP1ukHj1H35pSqUQLS4Akpl6JM95-Xi076JO7FHrSx8sG5kM7myJ0HNRUEz_I2pr17HvehbObjH3hKTOcQiU8wHbBk9SG1kOkeZRsOJnVp-_Uxa2weSjwzFVJ4oqWwD3LJdse6am_fuPRYhPlR3NfZowMWUbFUpixXSeG5iVwbdLtkcSggRJDRSEUv70ipDm_rig73-hi5X5u74Y5f4ovq5aR70J61nUnVGljPGqs-t3iAMuhiuy9QBJXXWjTQpfAg08j1KvbADWowr7eCjgDkFwMTHJKTS2a1gWLwEryijB_-EAKCIuiw3UbNeBLCxah8nArOzwmjTvdjAhdqcW-Kqyi4E01aaFhFpoYYgQNpCMBl0YHukdkwQIKgpDvClV4-Loy2gC7HibOHXsBkDb94lMsuHS91i8edK2HVN8b_mW9IqJFheJSNZO0cJETlw4QsyVhZwd9gP2ifFcN-5XKexb45mXeqpFsLggfOBctDAW76dkp7uCPOcK6wQKsGRe3C1gpinzopyqmwmZ0VbOQrbzChkVHaFE9R2dU9sJbJBcFfYWoi_dMTWU6t6p2EjYGuFozbxuHo4oneV4a4qmKCHkA5ZGChzkfO1p2qHzlxsrb3d4Vt6O12ivd2Nya6IYRd0SWo-Hy_miA4Gkzgwv6pHQI6gTZpntAkaA51jBM4LrZnelmSOxqTJ97LXw_-Ni2bvQ0MJJ1OhlI1a51FPdMDtRHZ9a7EFwFzY4fhT3X-zBcyCHR2PendNClT4NbsLcX9YoOd9ICYKpkNy4-kr_MFzGKQ9pkIqmq_XWsQzQyBSsF132hIT-TVZaZYY_r512rWKODlHCDD8dPKC9ai_MTWySN-vvw3aMTfr14w6aLYJfGQ1oQSDjDlmQMcJlGIJ9F4paF0DSe3DIctwWHFVYiE-gEG-uOZESE5OEcLzFVNGxB6Bo-Ju53hpF1DE4Jg_idu87t69OZgmzw5nOw97yj22FO1dIIRfkl-n3SMghO5OqKa69i22hG3pGjd7lhzPB6t9xshaBXOC8Vn8tL7iWnpN23AcZa9WXtBbAPTGWQ1dGGORIlnHsGElUyulqzTIWk98qcHFHpO8NjYaVc4FIG5DuEs9KVNYQ8zmO7o9b5TM9Odhh_TMpSmiihjID_KQ4l6miD_U42Lb-MVFuA9IsGv1c0BJ66C3s2umBfhNxHXGr6qsi31YB0l1LoB3cYBn_gISfx_64EXI0mxAA27-kFkkvjknhofn6dEHjeGR6snDnNJ3Kxq56G81mwoUuy_fWark8c2K-MiAiRUfjSuRzMgpHQ22kYyVO5HzOrptPm5kSvdmJAEPT6_kbZFicvPRmjtx8GeJe1rQFomjbqt31K6gog6Rjd071pmk-a14xHSI2YbL665ofSP-bwNNDbOl4CcYCfXCyAoCT6WylqyaWkSLRUHCRYoSX23HRxl1PG_70WWQWUjuF0kMZgV7ONmz6u4xLD3fTjnv0o2BWRB40GUjKRNoSjLb1w8hwRFCsThwVP0BzuK3eHE-o5J9ktsPwSQlgDn-dTm2X48VdnpAHtZqFG9rX3Hry9PcKhuCr8Ke3b62AqsHPD74Los6_P31gJkZTgTWE7MPWDq4t7Uj9rwfLnw_gpy9jqH-2XF6HeqMJIIREtF8lvF7sTdC_MAMOOyu7pquqtWbcjB0DF_3y6HGUQtOEmZmftSxAifZWieIV0W-aEqW_63SBOCxy0zoPisAPdpHQsKkn6s2ZciBqvthLYJZvkTTJxBdc6Gc8gFfZ_4ET7gZnR3X8VVMnb9N2-3ioQJMyb7NsH8Iou_58LNDiVMNoG-3d6_Elhg5uflkUyTa49en8cUTOAXGJWF9DyMdYRuauLni78koCKZT1nSjD8k3IXCaE8nYiYdgJ0R6kJoexIi2J25G6Iaf6qMNdG5mmicHU_ptU3oKESiIBxNCTmkWXr6Cyz0i-zgEeQo15sZDSALYT9Z2rYodbKPwiJO-RvYq3Z5M3b84gB8S1ogMK_Zx_0LrX6rajeM8qk5SJ77bfCFndzsFbOBIgaygFTaLm4v3kP0RlTr6Dvahlm6F0wxMrl_NCB6yrVOW7Ntu3X7TAqjfWq3kNH-k6GLld4Q4EyEyNesdqYFi54xOVtTl2jwRViiaet3W_vgkZr1W6xN4CsF9SYT0QJp25OIdq5a75mB91ctOV6Pw37A6SepxZ-Ja5WbjbB35xU9tXBf6hx52sn1LhLOkeER1kYjNTxCPYKCMvVqdFz8dRzwftPzvIWHL0H-kzegMXJF4K7ooAHxQ7duOBC4fLBf4clqYJ5HAtn6-H2UwCuNK1OFYio_znkONbxb9vQcWrhdDUBgjUHdric0L4fa52r1igh2A3OvpUOKaRux9FDhwcmLkcCrgmBiGw_zYo6Xe3qTsbuEvORUoV9HorD5iRBoZwEOsEj_j8nqKx9Rdr5jM8VXEeoXSfNMWxiVBffL9pyQzeHDSNTbvUzUwmMDnnnlOT4WbgFGkwWbhhWa4LsQmAxMt9tmZcfl9DPiNvjaEP9th_pIUuMJ8JswGZ0AKRVn7TRZs4hjObdJInva_J4yGxLubMjZmCIbEykoHKnDAGcE4ojYrr7vnIfHCxHyTKgGmzR2Xb7l7DGq9g3lbU-kX4Zc3jtVtIZNp6DWiqQ1gNvrr_c9L8tjbaM0VhC7uLCmZ48MHLGUq_w-rXW9gSwNpkFdyGiTDfIz33cg3OyXW3zP23DvSbzOYh1X6MM9K6QjemBMqvvz4VeNK9rR5KydPsZiT3jHUre71rl85xmFDXXcaTcjTrHnShlaFOqDiJMSBMuOud9k9qmZR2NaTIMmArknvpP1fR4QiYk60SSTfUy3CYb1madMgiIQBdFnNPSHnooahmvrgLSR6is8mEBSyZ3OnVNeLHWCWscnYP-ydSJ3yKjvf0EzC1MFlnu52H-A6FL6kclTx-QJ9QYOUa2ze4qHxN-USdXnDsmuROotusMObzMZAbNKPi_H8M40YSiJQSPb66wYlQ1Emphboj0GuBWwzACfeIsDL2tjE6DK5qoVCzch7tqvpJR4-TrFpaAjzm2ip0qZ-fouRuaMvSqHPXKrKkCoZQXBP5_3En60TAWgMndWOda5_2vs7X_PbzSrcpLS5y7KHcGGsBQVrQCpgO6sbQRgzlvBuNi753yAKHNF2QF8Ed_jQQzxAIApn3AmONTyyI6NFSmIo-coDZh10DlXdxIwuE-yqGFz3xg8qFcSfdSV6Lw-yXQzQlquvVF-irI-7Ro7YQpfrvDOezoXp8_iqtBBXA_sjcQlKRqqTzkcQGQ0JQIAP4qk5xUkYsorLKHbClL5lpMlQJI8Fseb9BpDjvIyPmKXbmRQqyQOsdTrTPeDbUeCMHosKDR_sfu-6oavQeUmlsiunOjJ1v9BwpD26gDJnCIiofuuacNaPgczzSMFTdE64OMAE9ZfZjPjlGk9Dm76noSli5uopZkCAYE56LlT3YyaEJ7Z-sgafmLPFgxoR7lpv4UuhfjMnz7vaSwrr6EWAjPiG-upCIj2dXx0O9IgI99H_6ccwUcHVkAqWW8LFy9QCby3aML7Akzq44rniO6u7T7MjboMHdZDRjsQotKNY61DO8jUey4341f5P9CKcOh6xk4BbvBpeAmcJTcetQYt_6oLLsySG7YB5V9Jj6HMX7cxa6lWqFD8g4iU4kHK1h6OmnWVhEXyKOaJqbTLLHq0e69gicR9Ll1qOrajFoY4pT02HDQqI5giKcyuZ2-iI-WiU7HktVB6M3fASNu1mTR6eZD1zsnDHK8QvcTLLSEE9h7weRal5cVGXeMLrT8Sr1_vqAcI1GhB5HRLH3FAAdZxPwdCp8oLrQDjttihAMmwGyybp5EFpQQoCH_XZci0QSRlnoGezcqClKJs2GSZudWbcW2D1ICMtLw-hCzmZshC72swcRJ6_rL6lJU5qfqQCYghoNL2AMLXMiErS8wB_YiB7Z0MufdqDc50mtESn-sEHAkEpTM6mA-4RR4OFvf9I398cMIRyvh7ZuAMDbicjXDELfgFSlSXLVZoyUh9A_4QbfShVIlAXBXf_peGkoFauKv2MRx8dNTmkGpjw5XRu-_Rn2Hw4ftCpc8m096-bJ9WwFPz-fHYcAhoXtclR6OQ3iBgWxcDcX1mWUxeG3anB8ltMgWFcvzpoywRmu_ze5fyWzR8Z3fiiUnK6vp9FjikmIdbvOJBhcILlF2xDInfE3o3E8Vmn8ms-CjnpD-3GBjbhotDuoco1UsmNB3hrtX-Ar8m3Y2Xc8dfVvhWqHgvP1Bz_0b-RY_P26fdvzTl_F7wSPAA-Cx1CXIorhWLdh8EnE29oozT-fnFaXwPaKj3xdfIyiSIuvn4mQmXHtrWNc9pub86ic1llE5XIYisSbcqFYkcEBkDW25WQ1vE6FTArSsQa8vTapnwuJ6STNxGvAUcpMEqKfoZTG-p4TAceJEz0MiGCev9SlGoumZHOWRzLpNZwMkynSlrDj6W0_6QLfAjdYYCMeZs0k2JZ2hN4IygFpzjqRT8AWXZ0CflWLyn_t8E7y4-5coFzybEuyM4zhVONroRJxEbEf-UOc7c76Kz8W7q0gbIPsSEUy3u91uT0fJOaco9Nb-LeFVER791ZyR4Iz5fgmtmGCUzvDuXTnrhDBeYK7jAyMTF80Yxr19BhBxOwz5jRTmWTb-QA2LVate7UKf8FeSJip2liHSIhxi2p9YIfJeN78UpFg85J1s8zDlp_QW1lRbImlrD6eE78VzglIKFQ1sGhLdMsJ84bQGqeDNRTITz4450cvI1IWnh-J8TLnI4d82tVgjmAPaw5Ob97fREgPNiwdZyjpV-t4Spd-ROAJDKsAPtepKtD3RbhdB_JxZgRbp0r9wsPSeJquKk5i0Y_MDKMzrZ2uuMbZ_4-keh-ebz8jx-q-3cFVp08BqVUieq_YSkMrv04EopFGxJndC4-uqZg44BHfikc_BTBmNWIN2JESaUAqg9WUPblzr_-squom5An7R5IPFsW7ODQrL1u3ivZt2WtS6pAeLZUR5pCxh6--p4tz1MdZVVN7v6xywUlXfOJAyEwdCXe-33pfx6BggOPgn7vY8-IAkewYOf1n1o5XAZ4zjuurmcBSDzOEUOgT9X0wT3UDdj4wUgLP_QrjE5z69AX_ae55rc7icAIuBGeBGRAsgf-NCPAQ2D0mDaW6a8l6gMb2SBUUVHNymU2GPlK277ekxZjPxxSg4BAZvTmDzgYhyKKBCGLl6TiSGViayxEM2mKwJJnbyjhHjEST7wKq_V9sUFJ7de4TpukAuopAmDVY53141rQ_dSliz_t7yXF1rv2E1rntXtwx7Oir-zIa9m15IMXEwCxPSfb0M89ljHmYFVaijaFIDmzBf6dnLnTJ1jktJ1FaV-SwmVQRS_wSacVH_zgdwMtKPQy3bbC12GHQ5DKzDfTnO25-xeFRijb6jRoOdGnTVp421E9fi9jLDO3jBovNbqS9TORKJTKHtlSstesz9gg4tHv2XOkXfUiwbjGcODAJ4LOwX-NZi2B-zn98pRf0sQVNSL5Lmkp0fJe_iJIqJJERsSMeHatRrzzzZitNWRf-Q4U9VHsQ9IOK-8vqoSWjzVPAzs50qAaa9Lo_WstVdrsQkP1BFUFvyMODhSzVe4neYxDad1XKTe0jXM_rrEvQ1-ayrg4OSYzx8a9F8XQEnMJvsQP7eYy7x2r9toizd55RW-Xg8INNooGQ3RXHqoTrE9YQtO9KLkIX30gftVbDEywm3dYrIdju8GOXJmTK-yH4_yyHmygi9q7wJp8-tffRlae1zR0h3HNdH5ocRNlbVvYolUOgO_uJef73AF7p9Xg7SXnTV2DJmOiFjBhGiamI44aJKwtpM4YXm9Pbe1xvIsLjqn7D0rKMUziFFpouImn6urr5JClExqrIzNnEhM1KSD-9uSASHQ9KPMow3lj81sSWRdLb7DE-mixsBWnBaSIW_gaEsZOshqWXxL-azk-9SS-NJUKltioDiERiODgLVM-LCgBgO2My83fwpswMbXn15Qe0RtLxiYdnYPoM3KmBfZzEsvWt3e6Kn86bWu6sKiEuHr7Gd2vBohSZgYucuAR1FRJhp4KkuypS6zaeXXMbxodatgnqTA8wto7cwwUGU-ifo8eMVEq50f0PklFxyWn_X1kXdCTVFBpHgZkoduPWSAtdp_D1yKEkbdKcLBZ7VkrEAxGjhm0RJWN3wstshnTJsNQ1N_SNvjX4TrkgiiroFbNTOp0PT1_1USKqd8ECC6r--G2cst7eEmREYGAK4GP7ttMDxHPLR3MPZM1c4b3Rq0l9NdDpfSyXdj-mTesZ-3wHSfayB2hbjD7u1ATlSmEEjz-pxdyHhdwPkzpgMBK1p5ORqfVdD01igJVMnKuZEELCPdZIAreCMF0IIz3JJMzS_BrZTR1h4lObq7OwBbfvOBTepjx6y5gWcUrdQ7y5Dy8Dcaz0fhGkRfSivyQvx6KYBFQ02xqCwxB_KQYWCvDNzhZ7UxCOIVVf1DNOKDPPq-cMsXMJsynmQwPXRI8Mp7isN40tNZDzPAhIJA5PpimVKDQHeDd_NMURPNeTbGoGZE5KjTM0Xp4KkelffcKS6OUN1q3E-8aLIkL-z_zBxBP1VxiH5YCv8NY7IofamkbsrX7tWv8odZgnn45oj4vQOCAwuZMbDd1XB6bE4Fd-VlKJ4GTyymhvnX56KJ9tsUUzPBcnLwEIOrqfy1zZhoFURKYr8vv6k0kgIlQCNILFHvV6rn_YIepCK-U-G5fc6b9V8Y7JKa8eEF8b9v6AxLijxit8sVGQS4xGm-A7GaoFg9Jndr0Gaj91MZdHgdjptUb87E1yMQs7I_TNIybOtvKRVXf2t43NKZRzDgcmHgVn2k7ccE52tDHJRPVYTB7-UXDp3CuUmltbtSf0Ysva-0i9efCBCYS8ZKF99XexQEC-_3VmOk6pe7IDuNpQQvnVSYUuPaRPI0pg5SgWlLC6kSpBNaUEv9s6oDVdhLz1L6rry-fKrG57nGr-1mbWbYo3bq_5gJjrNfrBzqPVNJvkQyju2Vx3JBKPDHSy2YU-xjA4xA366SKYGgeQkXOMWNvbpau3mRiRJJsI-kQq0T8c614yCVNdXZs36kG19tCNLqxcX7EcC9iulpGj4H_kE4XiVNWBjCZv701ML0JLRy0n8_AFhxFO71GL1OzD2xQBR-QD9rkTiDOgTDTsPxldmVP9EJk9BKbZmzvgwAsWKZ6YzbEDYjBGkWOfI5-olknmic3HPgMrJHchPZd1q0BxDB5ZRCHEnT7igsdaS9q9oY0ipHD5b2Cn7aZcinw_zXlTp28pVa_cI-O-22Xq-7-tyUyrKDjar6JGGLOUdsPR2JgDgXQdMYIdz7recr4m7JrUB9cno8K3ueOpU8EbsgtyGz06vjSKfDm4-WaNN8XtgDRVVYQXaestFXN__YERhq5xsSmk8NTYGO_JL1bY7kieZv9AHLkNgdeRkVSLIXeiT1wV-MOcTBW7TpKvXL64jnXV2VE01vRed9mVyYOMRU1xsatEcKeekmOpH2v_VKOznfo5Legdtd3bEUpAgzzvNWJYIstt6OrVwGHsZBwpAg-i5li1zlTHrtPbQVM518BDAFGWUKa4lgtUQ9B-9fvDgqRfOOcAIWjTt4yCIFxT4riHEJJXpVTKFMTX70_PaIS8rFWejBGdepnL-Fk8vAb-sORn_RjzvjqNcdkJ6MV5z4WK2szDaMOfP5qSd7oCgaRLucz-yxwwGidbEZhCSqfYmkiadmzCKulUfDT74PGmaFn14UxYTXCf2WqqIEdrRYzT1bZYZGLcLerXWtYGPYebHQxS9p2xrbO3bWmXHufHtO8v6mhiS9Axh0PLzWfxJa8So8wrvJPKniEjnnR5Tv31R8KQyAThTywCY4K9Im311X8nyYHQIPZA6uag6bt1uUhGzaEUnWxmWoyi8LAAJvxpcrQZVbwUgjFKiK2Ba9WZvbawGt5fDq8oqZIxVM8kmHvPsttdfQTjcTGKNtvrgxSNiug5Vdu6hUZ5fYKUi6he8d6_9niAPl2YkFWPGJb_8UWXOAlazaKcmJhUn-CigVpfczVtBw9GLYTT6qYErC0m_C6l1OkUZVUSOEoGMETgu2_9ivzLOEVJ-jrN6kDK7dxD1NYYArTPQncJk9K1NTuc7b077qmoxIwC_SDyA2E0zPSd8LU1pkce_vykbE31fQ_PSdp2tAei3sxnHeliI0c7uv31BXuwaw0qVxLVjxzC1LOIDGFl4DZmZIKmMei93fc8gFCVxzei5sMa5zgIO61wLZAwzzH2tb3pjGYatDaKMewk9vjo3-Hmc045GMVYkSsga32IfBeLSc9gnJ2CuGJ3GEmDSNWuF0F4MbPUHyFQWSBI94h0rT-mRMLx14x6wfg1vvKw0QQTn5_9WGvuAakbhQ-g0YgU1WtqU5eLqIKWQbnmHwElBeciCHw_ESgpXPZFTdbor0JBLYGHIB3gXSE-F9hFU2cocV5kxZZbIjyv0xAhGG0naYUBT1SpAcZcv0QOWkjj_6pi_RCQRVhw_IR-BTtNVHfgnJSe1AeVOu1q94hU9ievW6GhuwC41pypoh3QBafF1fOOX7wFUJo4ZXdOD9r78ADIuq190Dqp0Vqfboj6VgcMhySgd0ZHKxUt2pHQuwE1NIDjxNcZSumJiO6pdGvwGJeAswnkpwmgDy2InMsULdab94ZT9QjHBDwffPfCZ33Q6qXy9GOjm1-v5cKw-zvpRBOXNDxxExDhwuhuTB1WoPUvZ8g8Ln9DMynIDTv3_NVIrA4etPUKayXbMQA1NQ8gYqNiZFmRmZEcwZ9JT9KoGqGZlVZjyreKZT3VGK9U7j88e4RVuamgN6oSV4aeEV2-WR6Nv-zt-G1F9xsxi-5ttsW32SsyeeXoclqCYxPET_tuh0vJ8Efs8evQaYjHuCjG3Tw83BZaOCE-Y0iRX8RSTMQ7bP2P4mOZ0TprO9oYPd5Z77f3n_jM3A_9ygZUmBl-t6m8ST5yFM0d8Tq16YNJt7aKuAUENH3dxPqLMWPkbT38lLU6UXjlhrmCJjVpA8eQU50vhlB4C_rJEXewwGm8NyqQ4JE-hcPshXczUN8Xf-Bu46DupzGY9-S3k7r4VDTFNUmeEAkVummAE7XcTDe5VHZh4NFxpNyvYY_5UkDL_CaXB5M1kzqrzos6pW4d-nitmj6RN3H6Og590Pd6pY4Wn0j7vCmC2ZiN2vRNF4ZBmhAJ2wMWhc3HgG9fg-itxJSsEgBPSpDMhsw4W6IV-Ur19Xv6nwQSp1SpdTaGvixlDVfMLGFaJdWX0kogMVwCoKFiZthEoV3mvEJzOWpLKQuDdkkhwu04CE8PV7M88dIWdPhJ5Q2DldnlMygX7jPmqKhAFdAWxsgRsCW8Tuby6lzD7Tr-8wgQN4tGtXq-Dnw25JkNg-1FrYwyAq7wxXRffV5wmko4NkHH-ms0RevtdMXoLYH2Haw3Hqdv1aPDW5c3bGg4szVJ4xZ3Z3EztP8VozUn2-zpU03heumZNDIqB8rjNJ_WF50O557iqG1HfDz1XRiRVcQyoYChqzTYutspppC57jQheW_NPL9qjBdIvne4dMvYPePNMdrfRimwiQpgNxE2zPLbGxBhPaUOYah-tf_050Xl0doW7SNIQThBdBtOfzMFszcQvsN1BEu5VrlHsO7EwjG8qzBuGNRZZHmJ2zBoFuoMwMkhYUDiT8OMm81TXh3kuiwp5LWUoWnkAry29bUgKvjfmWYOl9h_8UOhoL_8xkCA6RyurWNoUA02-k2AwJPTC9dWm6dPEJa2eofSwBTkc13UyMQsdiwVMvgh2mQF3zy6MvfNNmYGzTfmLnb899pqO3_oRrKZ-YCtovDtA3E6UuR-wfpk1XTGA8egb5uKt6GNXfELSGgNIjngkmDcHEu0jzENnKQO4tdfmoCITGpThDZHRu1QpY2ygGEmcJvZhzlIgplYV_TschwYpyJ44I8xTkSL3nxNjEN4JZRFR_hF_1HOzkWvNQGWFy-gWNxItnO6YrSEqKXk8M3oTDJT3n1U0iyNZBgSBEI1Briwegqx49lhljBMk1hL2cLCWtVMlrYAyYQP-acSzbZvjHPWXbXesDXlS-xZCLpTpMwD0zP1n8Jx6ine6qV3ZPbiSrazBtSSFGdw88qr7BLlRAFhbXM3SKhqO-gotCVSecZ0mm2NqGAw21uh5Xcht-bJbuS3KJAgmX7M5A2qxsqEBFRpKLtwIi0ArFCWK1uTb-fuC5IjV_fhS9I2j3Qe-1c3w8hPSbxvbxK0Kqj82r0w5009H8ioGK-OwbInAV1DMu6CgGsmUOK8vRxm8w5jDRk7hoembz8F0MhCvu1FKXzn4hSDIzNW-GycenV5NwMFI3uCJ_7j_VDJEw0GtQS89IyAuKvGWEeGyiWiBlvN_MRiywy1jp3Q6IEDXtALt6dik-3RRopoP8Ca3iuYGSuT1wLEOXjqLNqJ-4VjTWgWuZXbsfxEgCH3s0vvghoYmDjUQVE9OHFBtm7rPWEF-AE-kB-lQFdx8MoMoSaRXbXvNfxlUz2pe0DhK6bMvylg197u9ZB7_AILl731pl9eZBUi6AkyWpB5xph-3TJPpGIV_LOtXZWlDawbb0WIOiiyt4bJI7kjX1YtRZ27zmdKzCoe2ldT0GWgQ0PEXedzCc2QZHyUse1Wn42QzAvlYMrCwly8grsCTolZLP3enqLuisfxiTQpwBcTcGqI8G-g1mRRlMGNVF7p5rlm-EaXyLRMywODEiV1U0PAVPRXQ7euPml1PRuN58Ti880Xm7sZz1pVCgT20pgssPLU-BhL4ppsJ45USkyFciPb8OFJhurTZKEDwuK86QdAn4mzfv5HU-Oe7S4bnK9eabd-OllQs6lJ0JvM-leYLVs_rRj-1Nh60HmixCBGli2kfH9KD13_qBHvX5XbCWQPZOgjCRgMmzwy-qiNOe6QqwP8mDVTUWitc7osaoTQNsrNRD_r9azCfMCxPCH79j1pFYpm4Oc4b-dD51SdRmFXII3D5-h1iuWVulN_aEdE7xFdaACKPA-P-w09ucANWQ4n3Ttje6PZnjx9EjC5PLcXDg67x7st9bJylTm32rtU_ExmVBZn2c4gaIDR0g7FjFn2fbazqxtGMkM4jfVIpZEzqO_8gU72xiaBVWIBGWlSEzCfIFeKA9srX8JnPvM1ahdknily_nzqOdaXzX5WHsKbf8arxIL0klVj9ZQ9XxoiRkTwAppTuyG1ni1PPJbX0P6K6gz7FTAZc7wT0nihhOg7sv8Rea5brd7_I5fKM-jl0eZ5MeD2gc6DN27txNl_P13C20o7HNrw4rEe-0lE1nYQE01C3ybWtustnP0xU6PkRccl6G7AI6LcX6Id7bNJF3jYL1h3qE3ScirlP23Lwv5NEVAdSeBBJV6GP-2gDQOmyrbjg2peovWvmb3QC5XBx3qmSRpzQcdfDi6Etr8kp8cW7Yzh2m_LsSQqabN96VYAbBfNNGbCENSSbl7FdhCZTCWMrWq90CHVaLvhoMZHMBC6cOW3Vt8ILPNd_EMR5u-uT3AxjAYj-wjiTWyRoBXk_-MeJk8dvwXOvDEJmj_K-LXXwgUzeLvOf974iYNUqOOWdOJidV0VlGruARu93FqWDt4iMroq3ZJdY0tSGy-U_EXX79pgac-huj2f1KTnsG7Li5jaS3Ge9ZHs70-VXRqe3xlsj3fguUxfE3Qyf9jGWWwvH_vXhyCXd2UInzKj1rfMs4WgqIVAxmIlqwquW9lJyRgYHgV3Fi_0_RYkOieYEME55X5gcv2SZTN4s5Vx5FTp5e0mH79nPXWhd38NCrmbRbVVXyfJQvGW2Nabvf6CeqPNmJy-x8hPwmNNDZopbu0W-eDEJo0K2sRQKdN8nrp1z30mfNtl_75sK1EdF3KOaCAfKK1YcodOO1Q4sgsjC0wFcokFqLs6WyCzGttRMqWhduOlJH1kr9gho_Y-bHrxoKqjcDMWs_IHXVq3__5x_noWdzhQINqeg1EjeJy5Y3pR_tB-gTrIzm2n1MfJUUg_WFT7rAWlqXHsJE8nkFya7ZFDB1dQfHYRTu4N4oYu6LV7-AGnDw_-dfpY7j94Okzx2-gNIp5myIndU3tNt5VW62B5KmkR3jW1tg55zCFDTupS80wlLQId2BwlPzfBUs6OxQHv0QpEG1p-1Ih3TQ5InPpny8wLuhSs9Wmx40zkFL5vKJyGneQ9PPoELZAVuDCXRk9IoUE9PgTen3JT3VyKSAIBjEkEQIKod2D2haUMncwo2ODiIsQkhqmMEOrWWqlZPZpuwacuk_oTIulhjEkIfbObxxiEXnh8VhjiVuW_A9ZdPNHVW2Dsv_UfyEURXPGSaaoKUvcgWFqgyJKVtC95T9k49z_PTnSHbCG3jpruJ5a5zkn_uDIRgZlQFELX-D8wAkj2GNavDxadxmSaFoLTzmvPJ-ghqPC9mWv161zq6YUf8QllUITFZdcYahptp4s6QF1xiKtb5ICox6f7PV7TK9LTm-pR8ElF3KVYrGJ51nmKpavrs7PubtxurT1Fb1CB_t7Ct3Y4VNvAr07Ow2T7XCkHu5nKRts4mdNXFiHUxIDjMSkel2xQl4a2EX__4IBuHlNhepCpTEx4GKHJdN5d9POKdkq8b8Ct1XlhG2WQjQOGpemRrB3hJpTwuhJz1PBs3uWFIaeUMfdV6ncgsRmgIFhwHCABFupf6MMXn5c3BQYpKUOimb9iC8Q7zUOz6snGkbSzuxmMgmIf1gnKzOFjcI768W74ksritPTRNyq7LCOklDTDfd_GfdO2qlIxyTvIduXaqyv1IL9smOCpmyF3CKxqeasq8YbEKDMEviOUhz_-VWyW29o2nQtmnrdNz1Sccs2ZrFX9aVuRcjhnWgw6kRvjVwNBglQ7gxrmj8OYsgrORSRS7LmcB2GGE2LDljTkh_273fz7Pf91VciGU0udl2lCw20FYNKX4Jq7f2Vg_-roaJSHi1FYJe5Ym9ZZq5d5JV9dFLlB_TksoWXY302FHXfZW5dGOXrcKbV4119Wz3dGibXSCz_wJ8_eCZZ41uoD-IRCHFSOSSJFIi2aYq8AsGUXDlzuc53uoUftQ895TjeO5yXK_uvFmKBqziPTPZ5_WCB8U7BrBQ23MJZ_ySTaVm9e0PQbgCW4AKJ8zH4h_enPN7s88aSi9LR7xmIgbi1hbj2AWogEIyKRm2v3iMyVUZrxRQs1_H_QVZsJUQVOcrfu76Yjiqk32V-nURNPqNuib4LJhdjxDF3-ZZlQZNvdHyzIOnMNzD7zwp608wivlOtKLaflWW4PUFbbtEWN4ONzH8KF68xQ492VDyiCyYfq76h3vZopJc1Fw056AQ-xMaMXc_6Pl4b-9QjsfIZJOyLYV-OReYURsbQF4dvoRM9MssAZgvaMNFPGfMhQincQNRcvpa2HisT2LWNfVx6N-w9y5lw77FBdg2kn28pg2SHBDWEGq3o66ldarsdxQgaiNxO6RXppWCxqi-_Pec2PBbvoWO1oFTzkWWBx3KFSpgxoD7yhneSSY6zVNOwhke79R7hqFAl79xO9prQ7hw7UALjNfgJ_a3Cbzx5T1l-hm9YuVAqM4AyBkcOpW_ZoGNSjZ4DJ6FqwDW1867ivt0k5QCGC8niT8AZFyZ1LXlQFMloKtVagWGBVI88S2QdfuiwGJBONYSH3I5q6Xw6hJmw7xpAoi0nmScK-SHSVyFFzeaB-LT65-X3VBc5xezao2kpGH95ReqgmybkoWWy1wByumtPz_dLFYH4Nbv1jG8sEqXCRAEvI-zh0TtEdi7qumhK3pKJbC2tayr4xZU3WHXpvDHQ2H6knpl9rIO5_D1yRoNFRPeoIQUP2FtlcKFmwK92jV43QNQm3L_6Qpwal5mJhVt-A-ntuOyKTccwd-beq9OsNGnVvgWwibOhYZUkQM_I3Ph3qQtTLmPRcHrQnw1jd3avsnCDb72t0Q7CHwPo2WnrG6T3u2CNDSxlhOYRKQjFOmA2e-a5-SSiMGwmwKbo7XKpwk8DDECGYkkAyTP6eHMoemMHXNT0yT9Pk9ucWMhqLwJajWQoMGGxMlV56-3EateKNjXa4pBLePt276hlXifeIiTnpp_7FLChRrm9RM6cd9-x01zopn165-4rC0kWKqjn495bF0JywTUj_w0sg933e2ngqrjEj2VTWmD4w9HmLlK-PlWGo7cdf8hSUQXRuyh7tVKdvNLvY07lo-UFo3knrVNX8j3nOUeZotziBf-WMtL-5xKuQTC4Mwt5y0n2d-Yk9uBjQvP6LoJE8DYBhsPHo5hxfSrpHUHvC0uVUyXrVDOKipJlRAHhtSWZHyT6COfDX2xbDJTiHWSYStXiH_3SzqqeMFyc6AJ2dGRqlk3DUiTh-bT-ZeISAkebKlswB_2clPGWXZC5ekafuNATrjXTtLHe5ubWEH56JY_vBynH3ydXgpRWQ-YFzHxV4_Od7To-ptRdR9I4d__4Bp8rPUwWZ_Z7d-6aZaz0CAtPXgbRMDoO3pnYJ0jHvIf-uLHM0EkbfItS_q8HFYeE9ii0MkFKbcFg3zKClNF3SzJX_B7Pg5v6KvJTGZLYkr5pnBYcLPC6RPtUjEK5jfBYJdJBGVaeAns2WCSOaTw6UMXHhaybfxZok451QIDrUY8K0RvRRUjO8CR1vHzZF8rqIIrKQhxRebABi1Agft9PqjdJjZlAYLpSI7na62O4-0vpfG0FaQ0P2yqkLOEQTN7TVgNYMUNwRJFLG0--HZB2R8LjsmBfGHQR0B1r32MK7l19jRUglBNTN8cUTM4Us7Cloq6yn-farI48SzdkVB51OMrXx-uuSwOooj6WLzpITcLWifqNdeYLPbtHdEfyNSHepoWsFBWu5z_AjZ4AC5jzlpXFYGaGYW7RzXgQruK7lQ2SyJ9kcAccm-7Iz6Qt1QHZmG9YjfAbfM-Qq-8nnfR2Rsd9oVryAaiCb8CzIwRj_d7Misxq8Ied9b6Dq6MasZvo34VRsDbdBPsYB8c69oANuEYRhC23LxASyiWbOlZfLrvpVzYY-K8CTkhSsGGeXp8klhp0bXVbAwqovmU9v0u8f1QJm8PbXU4qSs2S6I-NCLfZLMYO_j-Ty9UjPbc4aJ1fPsgq3FwAIHOrnwroulTfcxZ9JxBg8g5Iv3nIwhQMOQqar4fe_qcaMqQGR_lUpw8P1XRc5keeBjo_CgIEeJFDIoPAhIGqGl5zeXmxJRVIAI7T_JjCXXd1opk0hbOMuv4ns0qxmsIwt-BOci05PoPQD51dJ1IQP84YIBXQmvJA_7f_sV9pIeYx8y6ZCdB4wU3_mCS2TpDDpsAv2IOIoBWL_VgAi_-WS-BMNR0z0nagCjKi44Cf8TtBb7PI9GLGBBHiRi-QP-J25B_3l-98DWNTZ-QSQoN0GUURCoNpOOtefEJ0ntEHI6XUt26me9WLNbBmNbnxKtdoQOSKM6sFaE1-szcxVmpIX5rgjeuUD2wLCIX4WR6vJffiJFEkGXkvEtFzOUTRvFEv-H8v_Q3P4KZIsQPXHMfp57j59i4WxOFBXcq1zaVVkF8r2NB3d8trTjPonOtmCpNELGpOXSGrKRMkJaVswbRZkTD88V6zBRiNuVM4gxrnp119QKyOCWbhYUZjY4qBq6TnfIo1TvrFZJf7PJPuT4qNFZbBAfFd-3lmTTX3zIS1jGtaU7bIoq1X4UU86nVrwP3NqCOwmhnBhJjZN1sYics8JzUI_dFUZNKlRP78ngkPE_2ThCAws7HheiIbgyMvsxCGtykZAWh21iilWTxZUYTfXF6aGjIen15iSmENDOnl3osM41A2KEdC9xGle5B0Rd0JX7lfwXsl0zSwHIytJPOU7d8vBP-IWJM_bKYevtN2YCTJ1GfTcjtu6fy8jF1ZKQOtL4Nah-CU_a0fYOISDX6JyPdc3HVb76J8Kh7w45E4T90fwhtc6SB3VwEoXKckuSL-pBCn5Wd_aYMOHCYkMiM4rdh7vniTHa1HV7nH89widT9jyzGzSCa_kKYNqwd4WreAr7DPfBf6Td7Z7altR8rzbkmTrZM-wwcAeRhG6DZrXyymt_4VBP3i4q0Fwwp-F4Png8_GyW7NSxaafgGWI-_bVfE4W5ySFTaMtxIL1cxWy9Ats4ndQGu-pQg5ohM0EMI1u-_3eByiO5P49TG39sqAramEIrexQXA_w19qN2aw5gmb1f7s3lVtB7qjhFlp20vC2S4tMr8gS3DSvoaBmb4I5t7sslc4oMEbmZnYipu_uIY2Dpgih5iAizbBNCg5M_r4JfNFxYqCjm6119UWuecF08WtU4UKz-PaW30zM6JafYKfWn5MZVn-j1j-nWS4kwulXGDBqYvILQdaJmGzuIqF9TLTEj1fP2ym4FixbUjFVMN-eve7Nkvu2u_v3kYs-liIEMMvDEAND0U_kdZSgTkzXjvCCgGeGlxaa3lPYyMHCFJFIgq0Noy-xeziuj9-x5zEXPL04iLoo6MrU7JT0rdDhBLc1mCCOSEhJYbYRwOuTFUBmPziSxayam2gSV0VuQ_p_tUn-bywUNE1Y4x7plg8EZuSDIhkmANETDPWYVsdGpgDRHzfknE5Qj_ptDkKQGsw9dRl2akGdIkzm9xmHDjcIe90iICgCE_grzlBUslwawN2n46GH-VSd76Ne02lxF8-YP3QTLL635l4Dq6h0ochLw-aRAJRyAvY0F9hLGYLMRUc8FFjIPPhHXmT-qdFF_7kHVpzwMHnCrtVjO96B5-UvKXT0Awt-ckt5Wqysd3mO1-U5U7CaLpUd232SXdfVgTgzjxeKdRCdynHCyElLOQUJaQnbh9ZQI9-LodePwOZWB-Me9V8jZE4smpv3yl0tOHlcrYqV2n0mwnjXXtPiGaB4amRW1sjvH3YTsHCY9RZeagDWjSi1rKoKD38OOUCqWPLg2EhP4SdOsjNo7qJQgPm2oc2Xs7eTvQretSpCFLX-kquUhjHNFdTY4DrTPhyJjKzjzvAZKw8nthsi3ZHjBeWEGGTl8_34gKQs5ToElXcFANsAuufQEniOb595VcxrwW1g3xOPZrl7QascwqmBU9ICxMVDKd68heFHlsABx0f9dFq8r5OhHfZzEnoJYA0ExU757wHqmJnYclDMQETtStEN2HTL0kyh0fxWEQ9-j-mMyER952AtX-JltXS40vT-hBvwU5FTaZ8BadH-acWUtc4G55L3gnWuXIVfbTUcYwpuPxiuaRZzZs5Db64AGjyUSh1HN-5ni4nzQ6vzsHyeBs6R3Bm1vi1kE83MajNPhagA0TX2ae4Qtc6CbsJFH3jC3czo2PPUJEgbMj4ZCBNzjk-8-8UKNqKG9P33kyUgsQf4YzYj2d0kbz9kBqiCDCDdWnBsPWziK_CR3vhYmMKb0Az34V04eFbUKWnagQS9aoJ0DbYbMSlczOzNEMn29mFUGEs0evmvU1-w0R8k9rHsEctGD3V6HUHBS3rbQbcPgsF_DdI9ry68HCfoSh7vV88C-iMGfGbuUUeE-w17TZTpa5DNceCaNgQj-bHAW5OajydkrIrlB4Wuli7tc7CbB4HtOhJK-RymR8vtAtG1eNBwDIaCmMUmzqFj3QC0OLvFdI3ii0dVoFAPGuZl38F_Rtl5fMZ0V8zKOOVTomPPbKIrHNI9M0o58UpnuQH_quXnkeb8mCWXlbmU6jdFdnImf-R2OB_otXNY9mofRXFe3SfEYXsvE7Qv9hGmYj9aqJC5WqMyd1ejp995yvgNJcI0C_ZDTDo_Nw_mRyj7g8HMKtloxr_RMAKwO1R7aCSaBaXSX9NE7qGUAH5owgIrhOGOQ0qpbZzI7n5eL3R1m648e0IivdrV_J4tK4yJAg0zt6kkCUzRuSEqlcrsNHoXgtV9awzwoTt2r2I_xO94MMRDHy0Iq9UqLL_woKXYtOVOtpd4dUk05ev6D8GwPZYLBQvcLm3CTji73JytYD05XAr1rfXCFgxz9mQsknHQc4O8AxB_X59DYaxK6hrWmxZAAONR6A0u_vcBDMVnLo06_eNrgzilZstoD4ctjcfDi43-ySEzRCwG-_1qhRrYmE7H5xo5HnkT85oValvBTbAWz-Qd_kOpSt7DpRKtoKN1QCbmue2CETKgZdiFnrcvGfxcPkNHqo9nGbMWN8GlvEnChXvk_7Q3KN48DgwJG1Q0S8j-HYQkT7wgfi6fb0B0BWRu2pSg64pAdN1F_Ecb09qSmi1uzFwliz-h3U_q5shiF0iMy18GSulBM160BBFnG_Do1g7YwFA16a1mB42MicIXe8lAIt8qYEh-Ugg8Zv7osvjTwvRLYWnL4qtyal9g4SLRf4JUzW2cwWtvJZ-AI2ibXHMd4rQrCCw4qHGrWjvpOsJWQOYJTSnZjp4xOHgp9ODC0ZZ4nLMLK6d56slmi0CzPOKk9tCKysTFQosX4xzYUiYwQ0_3nW4pm3UapSMAgcsAJ2uI4xuG_ADfwdtoNG3w7KG_6W8sn_STS6tz1l7EsjPwuhqK6iqQmEy4s4Bsixoj3sY-SVyGXnH3ZY6A7bjXR13ZBVOWM_or9OqXmPu-Tql_uNFPILCtchyy9NPCqGCYqN7xbf7dMT1wTgftkFF0amjLIW59iGVhyrzSehH3-VY9W_KitrYAivbF6SNSBkAycvvqwv_vmED7NNdr0-886xudkXELpRQV3BBaZe9HlTVdILFZswg1SactFvCLk6Qa-TK3WQX8uTC6zsKteSnzsbB_ULz-b0xZzfi7n-3n4WP1Os8BreWmM_yWf5sRNzDcn6I87B0ZVdiH8QbPD0VexMDheTrKRKY-tcy6qIluYnHT1vTyh7S5mk4l4zH4QUX8fGza-iMmwootF62PKDJCOQ-xpngP95BDLlWhnsYzlTig7-uZckufUhfRR6gkrH5SPAyPcJ3O3to0M_tLzIdFNlHpXXSHq4Q5pm-XegfJUWX52975JQRdgrNwcHckRnXDKvMzTDwcAc-MjWMHbvgronCZ-hKpdDBqVYNYVVRFbeLkhtVFsIoK7ZshvLBmB8k6pxTAkiT8njWAcfZIs74o979M_5HYoTHNHQBCO2Y2P-oS0ifWsKNYauIT6A3Q8G93WNGtXjseL_IGTyIUub2poObpR8GtXe9k53qbKsZzlmtsSAbL8F-Zi6o5healEJdLfOWaSPwwIwlMyRicMczgLrGgl-N9x5nYdmhzxNCBYQkzVXB3zWKmN7p_3dMPpekySRD36QjxEEeC-oC3EC6_uBCXMqX-mpQlpj-UFK7GRV9Yi7oXuHIRWWwU18T27wbs1j78dgOScDPSeAPUV--1rmZI1tl5RC3cLmUxtktDlSla4NJHLTIEDIGW--qAYO-r0OfVsFG6XJgYLkYoHR0RvlKqdV11AUkFVg46XFi21w6OiT_UJ-DgFIt-CpWnZZtixDE8NBJ4LxKpKonWQboAGA1FFioEtTnePFE7RHnXwHf165DNkLEeRIZwubCps2KgbkJLSAA-BlAkLA77MnEGa0ydzzpt95AAHV7N9LV-7H9Zwf161rcKQ_PQBdVbsfcS_0SACqtcCm1PlWlm06EgVlQvSxMtQ2MwR__ij8Zovuk0CE8PgNoQ4pXdWPBRKIhEXbffYY97ytVNNybrIu39itDV1oTW1rQQ8peakQ20XGiN6zdyRSQFHk2yAgpHVSXbfGo7V3yP2ejyxItaEJ7d21GJhBFRYBZrkKz60Wk60ZRY-6j9sFxzNeLSD5FL7__hd7ADNC7D_jRsRY1vY3TEkoh4rishtO_rIUawIo0o87CEMrEN1269n3rVo3aVpwmoSbFhUxkGY6dQsvBaPUtf3KkrURdm2UzGkIsjKxQncqi7Gf9I685FIa0Sw1RlJo5FNuRjzL8c7_YL7comFPfaHBl6yEYI5c_M4xq9I9YgI-xmxb0oA5Al21tj30T2cGuAr30Xbz_4vwikMkOkGHSscqTFGY7kekh_bldTVyvwl_QA2bYK1S0bb0LrY4slv118l_FGNIJe4tKwI1jYRTjuRNxHE-8sVnPF8rJtDOQpfloggA6ZA1hPmfN4axqpQH6qWCwMKEYrqN8fw0d3S_wdAFO5zPk8j9Lznhh7sivjkcNkP4jM-a-JMGn8quBNiupCP26ruQG_s9BjcUpWPSRuq7AdeCAziyZnM82CZ5wyU6hAFuY1zdt9VYOtPsTANMf7BcMHNOq0GTlC0egM5Fz31ZUZ44S-Eq-N--28Na2gwfZhj3RoYBR3VStG84fEOWwsmWhZQSaVoJfWpWmFiE3fINJJQDzoi66-NE7QlxDQneIQk4OTAk7hIhEUc4ZuXEGoVFoNl1N5Zz_NEQJ1_lTIVjvB_BoTHtXpNCELNtdfwdUzYybgSdP5JmsCZ1QDisRFveORF_kWLKHXCs_hGlwnIUCRI9OOs34LAHLLjo5-zPdXShHQ-0c1aNYV916IE8bL-7CafgiWZH3U-6X-kU95oKGfvDJGDkcQWDEGyOQZFDbVwXMwipozejqfv5Zb4QUI-lBLh0zAqsMj3U-Ql_6HnujQMjzTG5y2Q-lnNZpd8lmK6Be6AB0OsVPkxeLkdTQDPZVuN_T_2xsJa6Ou4rm_BH-A5SHRySECmwuHWc402TQR4c_zQ0zsCtgRwxBQeuHYeEABGb7L4wAmkR0TEuRSNRm-j303PTSWS55YGvK8V-BRC_U6IyGpOT3eWN5mMm3mdzkKJ00xeKIxqi_DSfROYx9Cly_BqK8oEuuP4D0heqvb3HU1OAbDDbeK4nFsDxAr1GRFTp2pH9i3yF460nTe61nKIBjCUQDwvhg9V1y87nwGf4qb-MPRsCLSelP5ZXyFEcVZ5mVM1HH1TbJn7Ew0nDBQ31F5eS1D7sHQApIXVzvjteGAvChUpJLa4pRaBeJ9k3U8tDCsy0wrR7U_p8JeYp6AarMb2PJTM40N4btxCMN40NMoBDuT3s3JLtmrMq4ZX63R5kY1D0UhHh7ViXtONRvGCh6fl2AyjurnjTtx-spnGo30gxccUkE6VcPsaueuXnRYb4cOEIyBq7MEgmrnlbo39t4E26S9_tbplyPNYlKoUc15sZO3M49C5UVsJuEd2NRgXCQyw6aS6qu0_O3ARxh6B3pTC_Vr2xVEAFArLbMqP701VCiNf-kgR0bu6M7LdNsfwmuwvD9sYuBGVqzbxzFB6xzjM3wNlDnCpDXMSt_sxmNQHcSDoMJtHDWU3ky0YbzfABxZIHNIdDfsDyC-DnSeAESxFNC18RyVn2glWudTfonYObnZ2sdz51giNi11dXqmMWnZ53wF5Wb3c3OLw8OLKUQNQSO3BZ2W7Vh31J5boz1PjuO2ZTPBjaY1ZhVzB1wFr8ZGQq7gcc9t7eAUDzRjiq6IcBHngusyNMsttOA-KSGp655lDzeCllPIeEYcShPGr3zHmcQEhpApNT1Rr_ZxlDXS3R0YY6BIVxMPvS77FDlQn2OSjXYkQZf4Zpjjx3gQEUOG5o8YDYsiDSZa32qamfJTej1sib5cYzIkVnZ-8rQVf0filK3ScxbA73c6-oM_vrmsp8fRCJJsvxIcbHIkh69rxb7LUXfzYBAQU-vmtH2ajPLB1aJwUh0C81O3vyZq5TqYFvtDgKTXXu8qh1s54lwyspnap4oAXyPVTV7aIi3GSy2630PCDrj-tPTi8N5vMGhAZCaQujOATrVpJif1QWbjl8yZdz5RqWKP4lozDitlTSmR3NtdbERAOzx9EtOoo8lcKlMJZFv5u-OWo9V_G6dpJqh6omG4gvkDbwha5s8OPdl1zSghTbWtZ1beACC16H_EzSRLRBjifVplpminJ8Ngo7GsogW9xMqmWzGb93Kn74JQMbq4pHamGC8sZag_UJFLBLzrt1Oxx2LIh3MZZc1-k1uMtwR-oGZri2QHvnrLza8m4NI02R7zaRcYDlKhi1gMPWpjJifj9nFh4bapot4gvrBUXv-wdLQK4XU13vBvaQRjCOyK9uzyAo84POnW8rCmMcVYiXnohQ1nBYqIWTEPZJVmcZLNdqeASQ1lj4331zOm-Mz6Hy4iNMWlJCmoO3CfE-GCHBfd_WZcdItAcLGL8cyhKoIv_rzBVZSILLeijhBEZiyQ2UWuUieuNKoMFkNkL1_XhtVZrLDqqvWzhQtdGUZT-wSRaPNW8nCxWEiEPht5DqubpmDHIAdsnGWWX9eqbVTttOcRBKsvR9hZWOED82GWiWceHv5MAxqmJgmWch2TqeXzmAseP5cJlwf643UeQV4gD5TDjKly-4th6G3glCoTxaWpuC1IOiJn0UWeNzeLqAM579WwI1j1hDo8rdbOuScmGKTwAQIKuV_-UndwCvfb0yuCX9FDs0rKBqRCSKwAhzG__WIiyxqFX9qO7dBnhEFAoLn4NZsQUcsTfBJLD02FXmw7QBGJ5EVUUbsax0gjTdCSytDsJBGupAzVenB7jGWYWOYYspp5KdFIMToOZyCvdxEA0a1b6Mx-p2zijWz8G9E_KKMxmPa4KxrdYGfV5wP5lF5DilAYj5gtbzDHfhWPzebbjRwg_Mj02uFgiNG_ms9nFdzjFMao0GEEzon3nOoGqYg2sfGMRDgyO3AiWME5pPsWHh3jqYAIlmWVe7AkrF_nh0fqRtVe5_JN2-hsJWiaAT2i1maCidFPwiFMASUpxH5Sf-dxLddM6bhrs92zGTEZdXU0vDE8odUVROldXIWq2pUZL687oirfhe8XmpojjTQZVKLGKzqPLRHfeEDrefzqJVCOAxI7JXjqCAZmj_QrDWZasClMsy7JKCO9ettpSEe0gP1V4B3dp5LrjYXOLEKFaz1xNmJklYh6DKJhDyuo9mGDaqR808xa28WDWMIWMFgvahFGn4Wn010nz2rTkeZV93-oQo2nHOitxUNXcPUc7xPesw7M9WfXMARuwTy22hog6gOFCtRVIkWaRx-hwzkQgYjlhueKlGAdXVGTpApYYtm-DEc6eGCEPDBmdo26ZWyIh7TfYxbT2ry5btPjlmsB1eKDvQd0d9_FUypDp6IlBuqc8Z-vOwAz4KguPURX10F8R9F57cNkmjo7-gL4A2Ngv0OA0A81zyncAv1wCxGp9ZAq-078TEpznPPaAK1caLA13h4Pg7-YqWTo2uWVlXRUAU-Uanind8UezHlqUfEXGWk7-ebQMV-ODMgCtsS7dH3ustWeLoMgJmXqZ_SMXi9zb_y4q80MZ79nUXTWHqBLPBj7YLLu3l-cbAhM1zOec0AJeuB6QMfYjEzx8gisIFNxsn8jGJBRkwsNds2LgrJedEjzc21m0y6rVjuel1ygm-HQeUrX2MidtVBQ-Ad36D40Ht0r9RQEIoYeglootOWeyC4ZfRF7GWSsrzkiuMN99qH_QEFbOscvdHbZRpOTPYnPQ5gw86sm7OR809SbTzxiu8vrGXZJ36eN4sdFSsFa9EZxGw8IgUHf8tC4XeJhtDU-MoPS2mGgVWdXx3f6Lek87t44_LD82Dy_54LtDtc7OlIGppq9ZBE8wxC8UqzvsPk76XgjJiA846YdxqULdVNdPsz38gAOREb1YFgRnqqkIpircyNeR_DDn6cOAGgxw1Lm27JhQWPYnVGr-LWNpDkhYJI1-M05wRaeVLmCqrCjqL7ujXaJRvUWbZ00zQtTJpm3xB0sUHU7S66sl7x4yYKigVsovExOBOvNuGFuoTKus-M0MWpWOfO8eufeyBXJ3MYGgdYXspClIILNJD6SgyTZiLQ1tixfC_ywzR0FypJal_JwOfJ7LqjX4izlg0L6L5K-fpy3VQ0dOdyVW1a9BIlgH2Dzwz-1i8Et2COYdgxMOH-iPDRoTDfYqkWRVCXWSy2nVlfAnRVnSPQBfaUsTQul9LiQX58_RliBFxLG7u_f1aW9fTK-vNzIk3hVBZRnti_tPO92qcIKme7Kci6Wf1Vl5rV7N-Bi6NUY8YNzjVhPCNzUlxB9oQOC2xlD94WkYalFxrc-3B9xXhtNtAVS0JOuwbSOt6zeIXQBT2FocmNhQvwgyTrFkAQUL7dWo3etbCVN7f94AOcn785K0K1wgsmr6sJuD89qJfCtQjxE-901J0RKRTHvi-ka62tw5GUTQlCEnehBPuUndK8mMRg_PRDcuI7x1JTcFL0q0bXCqSpq0RI7kXC5p31dkftPFoA8qBrA_KH5oX94G_13rtUh3T5Bj6zZ3XbppqmOUCkLNliDFQpG9Hg9XksrtqupLwMAE1xLTqTcWLBXX04CTI6zzyzwD89BIa5wVs6W1NAsgo6Rc8fsmHf5ef88bx4bb-AG7cPc8XG3u9Tp8yp6Ect0hKYSIWpYWWLdsvTamq6OMdVKI3noZULkhdh4NFJ_Y75VDlXFzj_fJ-pipx2-CZwVcomLF84Xy8RHriBVEFa7J0ZSiVj4l2W3Kquu_1mWGnaX2wjjZhhSUeTsjWqxxMhXvDI35Grb7E6ceC3nwRVZnU5Iv6LUbgEaHc1d4a0200_pS4OQ3JxqNymJw_JHR3PJJ_FgNWnYeZ2UD33NQvstBK0G69krpddrYShdLyoT5befCzik4pnqFK8qfmmdnyqlX_BVQRzuhgGP-k3Wh2Ch5ugLcl6Vghem47QZje0iNiHzJ3BFS3lffLURfFHzvLQbXlHx0csq2OtSfHTdZ0pfVsEJ7hSQ2tDoJ2Qm8BMe2PgjiDNKeMo7mOF_rUe2hSomMuan-8KdoaK9ZJmW3YEa3UFwIv48Tpx_RzQwxfJLYj2Mdu8hkwwO07TzrN46yWdUCgg8btv7w4Vd4724M-qf1dft7JwpgBwxtTBDG1cC4L-ucd3jxAtftvNPq9CBd5vsJVkyzUjCCsNOfI_YHshoFzaJ3sCxIEsMh3kB88_L4fCszArJ1LWm0W2sGxwjz3MovAnowMcITB1DeAut1eCxVqt-BFBflQsgDksTtKKBeT9qsfvrpQw9DK-BKKnU0bpE-lDC13sBSQAjsx5nJAx4VH_zWYO9P6o1SP612SwL7vuYv4woSjWJ6b06A6ErQkZAdkOCBf6rlH0zQQN_59xwAz8RPANs7tp8Te2fLAb6hyl2hutXLPuXfinFO7n5E0Ncbjocp1x3rfP1OXJbL5hjxG9hPNtXihhkqsqxwqo86GZlVKkgS1x9ztVktV7FiELs3C5yernGmsmur38VnUtSA9vaPQNDGtaYRpEgQu3Cj9g3p_b49pwfBLU36t8ox0i4Pp8sPQHiD_9MHTA1Ya_FD5muXUcCMNfalVl_6Q3K8o0Lrh60u5DIwowta-AcGb2uGI0D9QWWFDIy-SoKyQVH-dg9iU_DYWHPn6AoRwzT-voscKe82uszppqWdxG5cs9ZFPkkmc6MllyeRHoeAaU2fH-fe77jK5fc_S62CUnfwz7MJGQFfrxTrzbLoqCJemuxo3Iygh-ovCcEhPSmaINvMr0_4l8qSUWMSu3spIiNmm-ghQDEPBiVK_cGdiMD8KakhVUZeKf6i65fkkNZ_ohVqgSLyO3QlvxV_8nyyCuCQT_7g5Zmq4EN1Fj-uiti_iF3kE-oWVdXjGebjYu44GY8S8GXQEtkl8lSaij4Um1SI8qAdrRQmtkHOoXFi_vN8WjXetv05XlHi4-wTLWPCu_aZvPrHncERSo6UkMatsuFS24TMcOXmqiqg1twoEWH9sBZbGv3moKB5QaE1ltP9NJWxucomLc2QRQpghH7JwR1sg-5_QZuLHKV3xfoIQoJult--qySjPvSyfeTMk9-PGivb7WzVI0BZZmJQqaX84x2VdmZaYS8w5xM3v0VJvsYcq9FwOoG11i7lQqmE9hvulXpBNUoOewyN5_l5NMM7wcPDDOU5lFrpYgMcZ6PqxRlxu5GnwCVSUBwNwNWcMtYY6-anFeWksj8HpC7bu7vdYEvSBMtKGOH7l5QH_BcuaHGgr3AsAge-d38-4mjedF9o248ecQxc59mKO7biwR2vy_CHPVT2DPQ0qReVRwFddbyzd1-TgoN8xnvMgNofMibDwjePNLS_3XXVhKrT6PcmButKIY4tUYkgzc_ck_TVjrHt6pF6u4G2aAn7pgNpD-il3W5OYfkmx7l8-tg-4bmQrc_eftWhRVPm8tkXKqfYnmQLj71dyD1VMLTWmthLw81enuCpR3AKTuzcb-BrW5mUTRf_iZnkFmthpRIcA5GnlWX124a5jkbJdF5ga9tJk4W-lgpUmyuKNh7AABYeB2Qb84VKxO-G8YMKq_RX6V1UA2dDyZXb4bC26Lmkf8iZfoBk-Yo1onfayb8920GoPTm-l0wUpYPrah8GVOsq9psVFRrrmYf6Opon75z7-jLB6ikwohxhnDfmTTKqECmGazt3WWy0X5sy7e2p9ODgN2QiUMXmYdtR-DcGCb12B52CHTHj4bWcKBsMFd93z3CogHZTeGvPIOcJ8zDP5VYNEUct9PvO_aZskOBWCgLtvwF72XGtyooChau83FfIJJNCG2YS8mr_2amtfEfAp7DdIllZgXJeNdKyX8ckXmMnAqzuJ8QKeliMug_Nj4UIktIbnOigkNLsl3q9piSJe8RY1hq7OB_zx37Erty8Zgy8IiT0f6U8klgG0qrlCRGULKMoXa-W1Bw4kuJH4lMUTZ1E_T-U-xvtebhXCY_SH1OfZJ6lH6b8vN9aKx8spARAz1PsArMpzT-_oqWaM2U5xPSqXh6pLwUdmORbgDx2gztrpLP5tc_FxkfoSRkc3XoTT5UI_guX-HD7NDb0Y-cGCIDqaFfhZyQ_RIzXbucOJ_YoSVBrQTOwaD4UUggI677-XpbFu8tqkkYGgRshNAauJ-OU23W42UrhlX3J6jp299QlL8E2g4glmRi5YdOx0OcFiXTVJj1zwUXWOTMjjQ-B4GuD35rrQ23Z2pKnziHOb_CaNx0WcfMYWmxDvyOWUT34YOAF8jnlYM4dVGzE9tvEwfq5zTAMiT2uOtLgJwrnEIotkuPluitpvam9dakTrS-17xuy1oG3aSwojUMWKX69okirrHHsTapvixLAwBybxqbqFAmq17s3hWfoyu1II7LDQtMfr8ReYldpO3QMHIm3shYmQgXePS5p6J5rer1HDQDKgkSDl-kq81LPtTNdWgOzj_QOeYCQbWTDA9TnmiPXEdi3GNee8fT98ln7x84XpF0PxYNqmp_RCldK9n9m1sMaSJ5CSoTVvUb3vd7MFj3u_J5i_KRDZ_2OMx0lI-_cT0-yMh5akJK7BU46rqTqEV3fYx3x-NzCo4z38InhXYqZngD8K5XRMmmXwDW_QTJ9cXRj1f87JipzLE7YTjJJy2k9r-GzTBjq1KkUVGb8UZEu_C8vFdM6SxMgclFfMzzdI08GVv69RdIS8Vn8FkUkbd_Gf7XcnWdRKe5V5QZUoyrWJbVSmBPIynu3bFnaaeMMBnSZG9nTd7XdJsgMsNH0ki62-bQlzMfxOZlNfhD9msTulPYRuORSS21BLQoyjtHFwgcCZBHQissnCTZtHxMf_cf_Ze47GjEpmJsbMl2AVBqY59Uf15DpdBBn8_p_7cQydCzpLIK9fWTOkoQdzoVNHroHn61h3G5V9cRrqB-QpO-fWplEhpkKhiZW_c3jlz_bUSA0SSwXjh6aWTHjJ38E3lYQyn3OkdbsAOWPZ-Onz2KFp2dYAbyJ5w6Ar-o4tFiY3s57WyKWgnLwC4ne6iR8hdQmIGY-Z1BA1uwflT2Tw-nm4GMbL4Jt7upZAU1QPzx5fe_nZPYdIaW_I-m_tgHX6eo-ZtACUefetd0rEjmaiCt7_4q22Gi8AdTovV0GNIpz-Rk58KiGr1Hzm8wVEpTehZHfbl5RyUwLm9QMIkHUYnAgG3KxaflGk-j3_fCXmbwYtK3DC3M5Skca7sgdPg8UrIed831mp8DG8rJGm7ru_KYYIG9Fk2IH5MTYTnu8Gr2qePKkhlFF7tBahGHA8DpweFjoUce4c4C48HyArRQK6-fLJl6RKvp-9QkOkPdG6fWZdkU3s6uRT8Us3ipXkOXM3hbjg4txJY1U4bcqFPWBey5nUD5O9riAqdwKko450xuyPa2emySPj4CDpz454vrSczOoMm6j_MMs7Yh6S443hP2A-zP4ypNk21pv0MHrF47uL62pU6HIGofX_OQKdCj0wYTwewxcPIZBYJH9kL3VBw8hOuulE5f76jZYFSFdEa0bsqd1zquqmvvmebkXEdKFziWUsTnU3Iy0PhIvM23pKUsVUY1EYgQSkYKUg3v3_50UD4L71d0zP0O-N8EXA93sW4mVmotDrjumlATTiN5W59-lC6eLRGvaPg54KDoUWmxv-v9f3L9sLqg_z_7DuwDKs_Io7rOJd4hxL62HMtyFrCYT_hugki2fHgNODHMJfJvsHTEJMmvdCOCDOFKUEu5ZYetVxnfP6ZCJr3Vl7puRf09J0I1utM1RPTH_2uQHM9AIA2kMD-7rXbjgM5iC-JPvsn6EMCx276m0mPPUq4nCu9beBZsSEX9XSlr-19DPpo6gP3syb5QVL706va_T8KmB4w59oy65lpaTymirlZ-8lnt6VJK33kiOJdKFsCgU-eIOJzEunzanCrngRA-15OS_9jZfQPpD6nvTE1o2JtniLMz_tTdF-ocG7_Ac96OFm6mRZGsFWzrQzb_tprp6JJPUIerR6NEfkxe-0Bj6dQyWk71szAHqeqH5j_4PBRRGYq9WRkUV_awNkyN7QjSV-4yCDmC00RiPow4Lb1Jp97ASW0WIzDuftk79QgU_D3f-M46EuEd-CaBA-mPh5yGMb-EFG0cHSvmc-WfeRq6YUs8MCxBAGGroKVCMk9BSOkDF7roIW6TXAHG2arCeDOiR0KF_mdpGBLHgAffDqqtDRoSTv4Ji63nTc4QiCJLNnUs3B20uX-b7hfawY6xewhX_v9d1_-1Z4g26EWrKSi4SDVGIUyuXleeu1VmmebO2LwqDubRYHlVLyFEqun1mLEdhIagxKAsNB5OeY1NdzP_HjKLns0mU5oOfK_K8-Y4WneVu-btDxGDaB5QTY_RdaO4iCE_wL2wTQ15Xs_FrNnQMJ6Uv-KfS0nyWUnyihXoUxFNtr_zhI2PAOuskO6H-yAyLXo-EKZGNMx86zZJIacmreQEwwlNo-Sf4n1Ar9lhRy5dXmW-s-oUeTCDLp975ylURgQbXTG8CDVh6S6rc450IWlq5vw3H0xjxGYTfHyBgAmLBz9jMYWSZn-4GU6Wpyf-4DX45QV-KJlukeKwW61rb73TG-Dmh5yrDR4WDiA25OV5nbfqZ79SaQLuGbFN4oFkm66HFhCQnC5kVqt9hdhID4yc74pm2OO2C4MR-ZpX1lNjoAqvRW9wdKdZRNxhmwPEaYkORBelyvRK650k_pkXwxOvPhscH9I34d_JylKqjO5YxxMbFOd49EF0VBWljRA6m_Jvtw0Z7UpYD_IwUkjqEq4-bbwmT1_3Gp4z0BsPNfDjxZ0xUgPnHeKyIhnWPgQhtuxvG2d3V0Ccp_6BLTRFADw9vMVzYSXRShv1e-PeaHYIq9eRK6ySfOJO1xc84UdrfDPxhV1qHSR-IfDaE0Z82Pc108CFDdPxYUigpZtZ5WiBCGTinA2NOLGYbACEy90tnn5rtMSaPCK2RFuP-iGvdNIqyFqAmcV7tNYcdFVZcyVDeALLp2rWTnTQ5jgXFdc3JcY9Gn6dN6gWh2TOCevgBcYQmcIfQ-jFnQY2FadH4tG5R41W6fawo31iecpHUT2igl9F4GMz_jpXDth2zz6rRbMJ0BpJGwDsu0b8tRdPKlQPYsIPrATw5VsncRAd8DfkDrHSVDl26I9L5rwVS4NLcj0yzNOsahXLM8uJIu5rht41DZRta491adNUZhNQ9DUJPc-jc688p0GeDoubUthyUq-mGhE4nUdNfCijD4ZCRZKRV9PFMoZ5InYvxWqSGUnZaSPIE2gxnkQIdQ_bb19eqrN25b2SeUWnCJOxkQekfodvlZzvkVbwiWycM6Fqxcy0Ad8GdeilFn5EOh-ZdVRLM_4C4b6YHmYplRKIiJk6oeWUO-DgcD_WuG9qVaaWqFUCnTWBabNxC57dsPPCCp8sYim6UeyxUfGvb5-AXD3azT9Iy064S1SRNqyL3MXQ3cnBSgkKr7tjNkWkFuXZnzaesu7baTPLOthhwiXHPYGm067NFSSEYIniqOGAwrWuCdG8D06REwDGymdvfEHzmHXiHTCyKHYtXY0rvHYTuTwblo_hCZatkvBG6WCS1ImXdAmVSaaqn2Kz71C2KajcgMv5uZxWGP-wXxRPVQZ09Ezy-NkmknTEvxgK5EL3SIQOyNZ3KcW0yGoT7_kNmh4PTqZE8L7Qt_7P6p6EWk7KzyOB8OToHwu02QPJ_nc0bfJpumPU6SVR7X5gN9Tx0f3loQvI2xXZI6gGHYEyOTb2BcmNqTAT-vaBusPyXG3EYdgboBi-fo8gBK-_5K_wAlgCTxEHMcnVKz_1dKkHS0N_ATyyYJ3DL-oMxLVaX6MtHJPmwCx1D6bC7d_oG0kT5KHwepVkgFlFBK2Qc82VwKHoOKL0FAKqMldUBDnMNm2Y2NZcocBPB7qTmnGQz3cdxq8ZQwa-f_khUBnjBH28UbnjFC-UM3nz0L8B49MeXHLguyD-bvsdAsn4SyqWRajbeKblX1g44g5IXfQKg8TQGURqC_VpcjLfYKJYsneFhA7dJCJFPsT-oYNQSj4yw6PhVb9nLq2N7UwqaNqniqOQgEwZLGQ4qcj13q9PcUveshgfET3prjH8GegOzgPX9oF1lUxNozhBbEoY9yKIMZJWhh078E7dqj0cNUVNbEYS3n_Rs4y9LhWtT0so0Y85jWjqAgwUiGpX9jVUldB-Bce_NL3Uag4ewUv5UN43Q5tQieCZfGqmkPdLaTojBJ81qn350Y9awARFmH5RNBtftWDjVUvpkmnvgvlA-Dzgxito_TEaH47ijJ4-0WXOnX4DZfmt4fK3Y_cEZjT-f2o9crqg0RMx2FXO8YTnxHics5wDs_CNS0WpVrHRBgj2ipWOX6Sm8F9jhsTCzn1tyTc4-hwotPAaxZ_yI99TuuZ62B2nAQA5PgnZyqSYfbW9si6KVOTwUaFxW2hsVePb-veVAt6xkDLXg7xq-NosIZoT_jcI8QXtM9EFrS0QEGmHHRx8JhVyce8WXnI1haX3GiOEamhj0J0aIOo90Ekp0OmQRe_efrf11oNxDwXmZ406BmH2vpjdyn1kK6MeXfDCYW4QQ-iIVc0OO7Ie_as_1YtkiXaCA1T5Bp3pCtn-i8zjBO9d5mPGcmEjrh3KBuYyY5SeRAHbr3C72vP38GbsRe-ysfubqKFktYgquk7UrGCfpmaijoNuRP8SEnQkqshDMYZBx7oxbdZj9dHZO4RHctrlEmIBzfOoW0keUVj9QeaQ1u2GzBGOmBtb-2RmKSXQ2tmfWohrw5obL7XKMLT4cumLvrTbd9hZhtynDSs-Ci0ZIwPOPIhyisAGSTPqpVhgFjLvVdXAdc01s_NwlalVsuOJswCk3nGbRK4CoGny5KWzxOBF97_rkhVB8c2Im122lm4UXSSw-GTnNus5z3F4pXVXSnKqamVYHM0MQTj6r4CNFGHjCZYtIQmuc55-SAKNuv45eJUIBjnmFvMssHyrNxk0pSdlHy30L8JBna-A5iLiY4Zi8FkcmJD56rX2xSLE-kMo0IyryTHBftldhVqWE_xTTVPU3YGc3gJSDS6rzCNXUouJoYy-J4qY8SCXENJh9JyfKFo3P83qmO2ExoeOuBqDsn98MAOrhpSAU6tLb1CU4RNFuOys3tEc0jDfCisrU_LQMftcLZZ_xuLmrCDKY0BDdc8IvWe2hKlQxYMqtQAuJc5odu4qjZsAEJDxI1pR8UEYQH6DPBNc2VKW_1yGiKBWKC9iAPrVoiaJpLUmQem2UV9Q3Edv-tyWGB16mMRPopk0FybIu7Gk3BY-ygrE0p2tFIguEq9dcsQaYnyG_YspImuHSVuWHP83sRYxY0-UK_dNw_O0UVc8GFvlzOwz_Pc2J7xFRlJ3uHCcpW06IJazSoQ8pfxlpd5WRoXzdF7P16AqKjhhny1ZO0HPokNz0oBYm3s2wCL8Z1AIT5nyj8PxQlVhjhqZ00Qq7AKxkOuZs4UQu0WSgahLXNf9cH0h2t6KAvfvLMoqjvhibcPZcBhHAT12C4ddf7u33O1xu_RaTTPnNd4q3R4XOq3MiqbE7q_uGSOao7V3n5cGwMjRLvR1jKpVnEzmvInAn_3NrcQvTN71rewp72r1UsJCltIYkm73LLoro6O04X8Zuh2rg4pQe1iNlPiFJn5vz_QxzT6gxuLBZdlUswuEdsoRzurvGiLKQ-qy0sKp9rdqlyWmhDdKxBrJSlnGKToSuAn6skxHZlkJZjNy-CyMtLTCrudZbjvKnfu0zCL_VE05bgjdqkpYbL2id-cr-0WpoPFtNZu-NK0Xfn4ee8tgLSZHYbzLn3j2gSMYQtsiKjJVFoZFjjgnqM2pWQo1_4v-8M9dwhTMFBgarLAuIoZxTn3pTyuuuLIvdc0L77XimNRKRtiCj8D82uwE9JKsFyYvBZTp7Bfx0FeIBZ0a7aGXSruILnyKgLzjm68LanXZU-7Ze8UOsF-FmlNjPowYTeFCM-h9HC0VF1eI6P4jdq_Z72olhrdQW3a54AjMNVtmeoJLKgmCTeUAGH97usqZAgKhgJ6ETsza9HLaX801hs25mZQ9-6-c7-ulgwNlHBcNePqPj7QeB_1iQ23rQvAS8of9qfG-YDTyuP1TMEthxVh9zECbQea70G3RVfP11tzj2LWFViRbftOXy-Hdw54YnyttTr6Yvcvobik18S_xY-eYfeHpGiK-HDGskiOnx2Y52Yxm1wMwhEqi23yWZL_RqhHAKzQ8eUeIWtS_-Vw_AEXFUf0p9V5Yx3ou44fwFHhXZjPR24bWlyFFA5xoAGTn0vBBF5KWbQj-KCOVsQo1Rnq1ZqpiqgpXwdVKpf08ciXhwaNKu3h1PmRaO4skWmsOHpkHLu2qU9xnQzKgwpjeRbeirp_2SDghIxXivqyL9u1x7DsMm9HRHKgdGLUazbuT2Zzmgecs8YoCN2WVmsMVrrRIf7pqD2a5hqSu00jtDNwKVIPMauIjFjeyXkC3L9Vg3w4oRFZ34atCImRARvmmm-WpKm-mYIzpoKqVJo831-jH-ZYSLQbeSfz_JgtMV6RMacgR4z0MpDt8Qdf5ij2Q89Lo3H0G5pJqHO255ARBJrchp55H-48IERIA4HOxbxsc7eIDsT6reYG4B8Gy46yYYLR2hRdvQublJSk30AEKiFLrcsHHJabR0ksa5JpEs5GuXb9m-jxnIS9702i6a-qjYU312tprMKVMtEIpfUGOos2eEPDQbNK92RUEgnny6uxRzbtvL_S4Gx_tREfkUcaLjrJoz8BLwNngfB1SUYZFEEzqpUb5SqUXgtceW6H5wZMp3oGA8et3gtj16WnB62euancMGs4S2IbZeHZNvc_4RAhxhGTVL9Tm5vzYdAxdloGx28DhBoVrfQFHLzg-y-H5b5WC2o9EydBsyoiCzVtm3D9geYx_AD10rP_MKrly2RxIwR8XluMmo-Vo0bIQ4IK5Z2mKy-UY4f7RqFbExhqIHVtW3gUFLbmFFc1a-lqrB0Py13HitSKB2QbznFpkqcJRz8p6v_HtHtctPqFmkJcUB18QU9FtaOkW53eU4aCBUX--hgY0E2zGDHDfcKarBqS1WqFksYATu25cL0Wxs4E9GT4EmjetEsa1Dn13wcL0jxqriSJdqw4s-mcU85rIFiC5FON5JSuZxj7AE5nkiSFJBRMocdUhPVwYSsax2WsrJfOVwdtfddwJRgUsdcvC3spqFZIzak-YRDk22A8MYPUfFCTESgGhNXgnSv1AEnOLkFm8xaYtUjwkDpQHrj5BiAAaZSLstWnApGXT6qRpBl3KHpj7do3HgNR9HmSkstokzi2va-8_KHBf7s5mgUut4fEyrfgMhpqe4lefqkWKEozWqoclQqNrFlkdd6UoX6DUWrQacX41G25AOmpUj6HQ93xM_DjoYDB7NdxVnV83oFuHIqDWGzlTlm0MSrQBXv4_G4AtsPC0z4lIkhiz_VNDF8pbnOJuRWLOl2Fctnp0YsS9TmReLsjuB9MttfiOHWM-6VPxzDYbop0Cds61buLea2J9pLs5iizUz9N9IO-nQfjX67QBfiy5RiR1yJwRqB5zN3NcbpHDsLs9MrMmUfzo0dBrtfH8X1PeSXtDaVfZnAf9aORH9xa6T3MzKw_IBcSONpBZvJdP9mg-oEuUGbomXQOLL4XhW5swaEhJ-50IuWZWsx9dClB8MXNxPPxaOIJZFpkW7-cV5_LMogODOuKkXf4jSCpTOiFojkRa8VzFrghKsmfpjFgXE_DONA0NT3w_s2mw98sXGF2Q6gSEKGeHCi5EcBFR6OauMEJBtyRWMkX2ufTqxmvBFnOQzGlWCtQ3P5z3IzEoWg_-4qJRNfxmWRTKH9hwbsGKCS41WiL7zUWJ5KisACTA0U9O1PAy2dm1ZZZ-uP9KSnU51DJP3wyUnupKnDpZd4N-4xp9QObYCyvf5O0BV0txrrxLp5w3zOz0bWJwxl9YtX7LgirabtjNtEsOs4uJVCSdAt_QQ77ZWXJFBFRu8gPXsNjQzaIwJrn9Et5kQx1gd99FOs99orkpLanW3TCQofEisZcaCru1AO7eNAAnwRv97zdL8JWRD9EbI2VnkUTB7HuLSb-X0TumjMXXnDOkKXD6gTkJLQmr9_9iBPYGV1hbAcV7ZXFGe63BAkKzlTWWWfzH34zFNufL--vZmnwg25seVVSb0yQfwgg8cLEqXAH620rSQmrklrZJyfdOnHSEXytQBc0_gpREgAJHQHTHCqyuJ1S-k8LtP76TH4_WC-o5B2oZqKKTrm_i9OgW9bcEarzpJGxo14MQzdjWz6UIlBjZ1DEGbJ6f8fcz4FYu53fDHf2-cEv8ApSWViN67DxfzW8w3xVMKhMazbEdnYXQAncWDveD0NEgVF7tMEjNJl8NAPVGKFfWOZ7ceFzz0VcM8-yRNNlgEJahSwPD6W3pdDurUtd-24sEVMGbXR0sTbR-2vRIuj7YhJUL6vyrGl5IFW8uSIuAOMPH8oM1t7gGaI3qaayILOEsSOR8-E5f98mJYz-u3qXKqw4jH9vjka1SCFv4cpcSs-41TqVC-1yGeFhq5LoQ1cz1eKc8EuKVzvEc1uHZDPuuFvzY3iMkBtJlkJoARnPPqFpq_AnPX84P5L_Pi8UpNC3ztWOKGKNCwWxn8LzDXoZE3QG0uSy2CKz5W7SL5jS8T7nl19W8ebqyoP6Bq5OGnloxCO4r30_IEnzMRl_l9wNonEsHeVRJh4DU70B26yHQck5c_ituY-B9KwZ-jCK1BOielmDMyqKN9DHGI5bbj7mcxfTfF3QdPga1MY6r-PtM_apUQEXcwwvuUrlDWSy1YpmbgGyEKE4aC77rQg_RQ784PTRvdxZ-ixlp2aRuRJYpXnTPG5A5Z9I-rg5MzzxRboay6QKfJqr4vXsyz28pm47y7GoEfLaF4VGmT_Ah6C_4SQaw9cV8ZCTqbtrX8gOagKczFH3Vxu7KOq1VhcJGmBIaaOoQ4cU8er5kUn5TBtvTFanHpypQmIIPuC1cIJhqdR-DqdmEHdCQuhzbJN0Eowwy_30_LcVrpkIuToX2M0LvJqXuf1jiUfM0E7NMPOehYzRY2Yzt9ySHhzBpcBNdwQM97ezvSTfGkOKdqzKw7qNUSZoqC9Ka5Y9QDzjAqM7Y8Renod_qhSypgtQMz3iFv_k0Su9jMpNO8dmDVSOytkkwGQbZqnv7oI2M3JaCgYjWIrO9ppQEih2YocDH2a8KMarnTjSDuGy_doDw56hWuFQn8dt-ZrVevosMxI2Yu4ScTyT4c67Tlun2acFOoPE87ysgHafqdgtdqsYtT5BV0suOgqOTtHjV3iGICn6qwqpPRvNvgA_ntzEPirczytaXlp1sQa0Wvib67uWAxhOK1VGL7RAGymaM6lukfCMdBsP_3Ha7uMN_fmK2ZQXyIzT2rpUeh0rsntVB-m3ovizhLZiLbKoUW6CdmIHXfET826mFQwrlIZVso3qubBq7G8ZDGmg34g4zwO8WGSd1BXMgBeIrYic-Dy_7IBLj6SSM7-d4g_0Pixk7BU3jSNFWYOtpfE-xVDIyrZom0WKLNvkRdazIxl1_ZfyZYryBGoTyDekq6Mu87ZyiEFsQU8LwayiNtBJcZdQTmy9yenEk2n2MOCucnWhx7rjalnwJIWH-xcOi4U8j2-0i3chfeDFgMoMbXgqqH2mEWKJIf_SMtmUPDJJubVzkSFYQpX9yRcB6FvrLdTB6BZ0ZAbUNraI2jRGUuiuVVLx66ndElOab3_n5_s7jG65AKQaVtmHpIOMfJeolIcu4E2P7h2xu2_ie1FzKugsF7O0Cve-f5sP9VwfEtrKwnImhG2Ug2HYkb9nPZdxgM4-yLD6Wgy1wvdnxu6W0vdJQJwFJ0W1Z8go3Neu7izUD64YrrcJjuTTc2FRdHfV8UDYMAb95Th5nbqubS3S8eCFKLdAttNfI2XjvJTL5D1gbNN_09IDycjs_ZKp5UeoLlrTmcCvWzGUny5e0tUdcQvc81EBIDTmn1KX9F_kiwIxaautuMpaTPrRu8MnQsp2HBPN8XNRvDGu6avirnmNK8ugHyIOW0W0rWmbh6uh8qxmgpy-yUcEKDAyitpQUlLyfwoWDQqn8kPCJHlWHzXI3zkyL3DbfxLBeD9tovttwCxra9n1bc6i4Ua2LgRgCwzcHzMPWdO617bXsOF6C-E9Lgq0WKbBwU8UKNRrzl6mS-ki-Nw6rNhEKjM4AFmuzfUFTH-TTY8PfhuMoPagNqhOPE2B5-byOP1wqKlaSGOrz1fBo_1Qfxgg1nPMrmPO6BvcD2xA_7nnANr-DpYlULfXcDRQ9I-__7YuqgO0rhi-bG0zelca-0CcntDC1Pqr9VSeQcOEpLKH_ptyPBMunN9Wf0qsosqjki9IXdBIKo7ORDh_1_i9HYVrI_iDfNKrz-08vxKkOOjKmpPxZzppBDrD10oTnhCdjtlxED8y304bzObBIsKROeLBm2HtCdFryCqhc_8rGS2ywS3JqXQB9cYWjK8xFEkGQG7DS6jIOQM4OO5B-qoh7KnJ1dGey0EToCPRjiNqcOwQMF6G0orK_lazUSDo94kUPpx28Jhd4UQTUi_Oj8Vp6cMA2rYNd_aQTKrZ7_-YPMcSl677UyVUbgR9rnGf_asE0yeJWkwNUGC0VHJBDheqASmSe9rjB-u-_CYXB9g9w_jfC0Mj_B4fs4r-JvwoyoKG9ubYW08AaA8walEW5kTV0LjzSrX8ijPrlIruk5IQmCY9VuCW5qpKsky171gN0Z5UB_7cR4i6PS-clZSf26lUiDJiM4mL8le8-xBGFL8Bt9bzuBvEeaKQTiXus2b1s8VCuutNwFdbi9roXzL8169CgIrpUd-IKxcIEwuuNLyKKL5JbSCQeiaZqD230TDSIrANexbWWaQeOgiT9XOnpgRE9jveSfQxMRz9C3_7sqH26zbLFwmq3raFP2ZurFU5LqJAJZkly2kc-qBs6jXVD3XL5C6rvYqAtJUT8T-PuTP4bjK0HUGUbrQQhxLDpo4WorpvJ2tsFfB3PsxmMbxfDRimQRB2wH4qNXWAlusQKTujU4DulWNWCEfdp4qtnYPck_rLCszYod1Ns12Yd0VpQpmcEFURS0f7n6wh0qni9TmHWykKjvO5SlqiGypnbZfa2uo61e3llb9XwmjJBhZyVaMVWk1_mJXpJ9bRU06rZJO9H7dn8SG6biKNzKEpBDTFhtbsmCA6Oul8SOiBteF470XQA9hn48auTNAyPTjOC46WvBm2kVH-r03oYDvRoi0jiAUiou6DqsxG1UoBtClNsUoYivQ2wDWv4eVtw0chSdN4_WFSK3cTCyjNgPVYcSVgmgVi4PvipSEMO2LDw89dBJHUPu7_HSVg7r_ljj9QgtjIk8U-qqvqjN4SHyazpy6sMleMMU9ty_g98WIxhI3jsHZMgC22_RWnwdL3cnLJkQJp68Mw207z1_0tJb1BReAcfaPo8jDvsA9hZ-fMddVXccsNq5YxC46MwuyQSBZlEOeFeJ8nqxZoBUJhmEJyksZpNrIpnVVpNoR_lYyzIuNJFfAGhDvtxz7MIEQVreHzfP_p4n42tU23o6Zz1QRpZyQo_kLtVDgTaq888nvlJ9MNbkJ-GuDJXFyqRVLBWlKoq7bW3Ou7Ue5McwxzgoCdLyIug03kBv99F44j92Ew4tSj1GB8BYY7jJOVYav1Yi0opeSoySJrT5wpXBoq1U1RD6-U1gNg3e9FDAf3XC9FgFnKrPq8WNPwYk3ZmxCLpoaoAEOkhag5JlyFm6KBeo-V0VrGwdyG_Yex_BUXVmh47xgdFLSJ4TCrEmlT44zKdKmnKeatDqpd1xofGtXZ05ZGeLS67MdtdXIMnhzPUlgWoShRwIzcR0Bm1oRFPy30-1zk-9RwZn9woPR_Z8aX_MZSeDlnqSukyDlXOr0B-IXhiKeC7qiAhiVUz4uFQahi9148OEojbgMWBoNTe3dYRZe8QvABTtI-DhDPuUojf566tjwybY-LE0vsG3HTe4gZdLo4M-M1cNY30ZOK5dcdic9uSV6EXNDBLJnmpVwmtzVEA8VC_GiE5K5n_VFsFeXWbPQkz8fPuedJvnFbbtMgmklZYYryX7jOC9fj_SLsggmeqFI9mCyS3ZPh8zjMIPYJQsUVJPkMBgV5CuGCFCMr1C7a-hBerQvFxsOX9KGINlMdyMHu23hgulme-aweUhJXZNb_ulezlpjBa2ZX_vD5iuegDzy5KFPCAS2AqXAkcX-MEghgcEjneUc2iDjoGfYme2DeJPQk75kkVelMmCE8Tf-yETvguV7No1yEyMOz1ES9I-sXEsYDPsI81jcmwXLPcwMuFZGAfnoLtnr5T8mz8Qt8u7im-bWer6RVK_k9MOakcq_Yah4MXGqHsKgEPqFO4K2N8X7t2FYWYHf8NdXxSLUxsgOQS4lVli2d6bToiCk-DyI8jThAFBZAyXshILmeS8_HfPPBe5nPz1hl5fZ--iz1ORP6hG25qy2G4cOYipSeIGcP_lhc7Kbm6vmnDhOGjdH-StdxbSS6qpVzoKk04hDTKjQ5faYgoiNNMpBWWnOuZCQMFUo2v01eOUUPG9mTcmn4zDmOAWOqGhilSbyH2kVRSYYmTnS3Ggrods4a5MwPNuoE9RyPTOZP0juMLM5ZgJp0kg3a-HFq624G9A6ZXOgcM_RFAs-jEvdjyq1mXjuygyfUm1TwUMuxYE3tN7mVZgIkKpKWBQQT-FoVWU24ryvHlALEqgOXQznwd1W8xf3HSdU5p5amEITUm5xM2UdtK0YH1QPw2kJkAIzoCxdF9Un2zWfiB3oaOtPi0LmmRMEM-kfBkeT9ChcV5Jwjs9iYIrlSrAcWiBZ1T4GUTZ6VdGneZitkSqVixccqwPAxdxHype2anGhwzxNE3JBpokaRA1ErNxkLaKiTOHrVWHWTZVzM0D24bkeGPzTE2kSZMLkrCWyyz8yAIjqeEr8Yv-hGcqc0bZ8H04J3iwCfeKuwlagra0OgCKbiU3unC_UdWjPm3CtWZJYn2QHz_pOPjU-AL10f6AGyJxxglgk7gclAUbgZbJsDIMN0eLpOdptw-p9Ld1Rw9KGvxl6p7pMQjhz3xzdcImqn1kR55c3Lll1j4l25fDAmvnZaUbKSwIsqv78NKZpwINpW2-6Csga4LsUQeHPb8N_DQxGYS_noo1bpiwBBbLcQ9vC1MY8eLhnoNO7nJL9cW1Mkg2rULrB72vLMB86sOBr6vpSlf9rgQSA2Uk8pv-1xqw0QHTFozL6TdPgYAnK4LjH8pKQ9_Y1EcCIr0CrU4akz3dxuaYWBOIz0f1SrjxCiSf5RHQPS6RwjFn4hLx90dC6TCRy36UQ_-bQA_UTTrmn7nnPDLaUr5pfEJBkF3OACmT4WI4EszV98hPMgmqLjNhpDjOnPZQmFt9AnTbiSu5dTHma_h0WRJtQ3-3wFL-ggKAJv-fp3PLgceH0GmrevYBIf-MmmebUK7hXV6GzQvgZoek0TyplSUcknY_mAWn0F17yMy8pAT8s40_nL6KjLCwqd4KaPvh6kWTp3sgQmk31MvtS09Y60I1YoVaDxUi9CTB9Sm24DuQnYQpt-2uyCV87Jyc8uvJ9aXK8_6pkF4U94zX-E11-EK0wCf2f8rZ4mWVjtLRQ3Cgph6oVfYzjLfdqUw0DOVhFd61wmVGo1PgzN_AtYo4GpYuap9tJe9PFYLY41Ob05wb13YJPJRCsC30iqZ1xa5KuBN6VEk0LAi0nolcBT0_24NF_3RPl7ac0z0kLO8qdxlCBntsRHO63Ny6RAVZL5HMdFAFPHE0FVNSdl8-nz6QoTK2jYhxPjlhDTPYUraDEDtx4B2e1QSUwwnNvia3uJHEvzfpNV8Yuj0Fs7T9KyGNqT48FN5mFHBr1_azvdkcXn5Qt0x09IHij9v5JVYebKBLkPa19rzw7Mk6PofsQ7Ohw-3xI6ERRappxmoxteFIwfODgdkakZzgkAfjwUwLE22mzadc9hxF4D0EPo_q_PUF-CTQw5zKKlxxNxLm1ZSlJeluFcW_Hv4beAw1e03xzDXtf1hcGOCbJSxGNmyBEHBnjgolmx2fWTabsIvFYixHnCIRZghelbmFOqbgcznnMZHY5TJTtnAeEbYqlGhIP7BJfzcM79LAXwKZTu87mIDty7rPTHJmEaI0rBsLm00ahvRAfC0H7CVTTdFZl_w1B5onpSxYIKTYhaOZM0QJdGxdfDH-Pg3LbMDKb29BkNzMO3Vz7Z67BrBndKRIAxi4TmNsO7SpeBCD1Io44a97EOvdBtdFge5nGW-FVaZtZkvLf60SvX3PPvFSQf7zshQzWKfGNDlGkkvozr_0xnf6saXzaIGJSLX3gxK0cWPGt8r-orTHR7DFx0_vA-GDK6gcHlIiDNCAJbkYMMulewGEsbmGoLkEpcE9_venlMfooJ87q8DU5LcqLYuHd_WxKfsV-ZUWBYTvI-T-YRL2Vy_PIbhYuQbKOl0BWN7Blhwqgw65wIoI0mj6ioR9WDA1qcIylr4S1Dqjbe_BHOFpq3TpwGCINdz4ODwDrcTRsrUWLix2JqnUk7IDx-MFrqKD9iHpweqNJWul4BFz_3Mo644w67EU1uNSYb_zvmvDuNLaiIplzvkWRfY4cRJf6EJxo8nB2PgUjkfllLPSmv7mBWj9UGa3OAi_rgyN_qutI7V-3sMAa6q-VxFxEGWXh0orOd-tXSjAOu5l3g08dL-Uv1D2EtUt0DXNn-zYbJlv4rAXUtQ7ojHrkq3ylhd7in6H3SPqxDFqTULD1cFdSLZKtc_w1lwE5-t0DNdvWkdHjNwx313m-LLfGBABVXP_6-90JrrQg_6na9qE_7-5Xk1rVKDNefnS-0pJik7kxF-PNNAhgqahMyM666s9ZyPKfl6MK10JmaJTxzDX2eZByhrPSOLgJkuO_C0YpKHCjDK3D-kbb44sEvhPCeEluyVUKMYzsVcmsoe-JHtYW4FLx1dsliFNFAuxr2bcqRmeXCJGxmmRpaqVV1YNPScKsV9ZLaPJemZUGIASs9WsRcQ3gf08Zpa4_IABvGDnwSKcyDtSgzInRl_coS_LsNem3i6N_I5uRwpNZ1cWGVZw1pUo_NgDvvSF_RnmMa_kC9-tnUd-Sk82Y9h7E_k1CEPLSQJ4YBJi6uluc02WK1Jitc-6H_iIEr5fKuKDKo8N62ch1dZJ8h5dp3Wmyzh0MdDGW7C5o5wErB420lDUCC9DVxt6FYBD-GQc_5-abpENWnYvSkVw2EJplnx-RCQpmJwXb9DiatbUENOM8aj60cjVoojjFfke1_GO0eJq7C90IJ8DJAVET8vG90idLSnp91o86-JFmVouhtm-Xy8X2dBrMOQvoEXgeoDEdya4JfOcU38Qkuu_2DE5TfsbvaKlexTwPR7hQwX8VDae8Oa3m1GgvkrYHJnbFvBaVnngMamENFHWBrHeLbtWM8H3ul1ziV65TzDOouIEymjLknnIM1mgqISaO_Q8dFYDladkTCxuSFieldWFBNHLeqwcRbIQShywlYtbMIxVCpNjdrNkS5dtONSpmcziszLMn2p4Al6hUNNr2LPlxv3ZK75BhKA7HMqAscJBZMVqyYSjpt9zJJQuNdrSQHDwqrgNxM-SoxRDLnApu4JYbFFtBmVksyniG9L5mDDthWkNtRzRZymna0FfkHarmdSOZJbsSfJAF8MGvfZe71KYLd1po59al3Zpqo-6n5W-nsFyZ_OfvBPXDY7DkJ6DPPLNnWnFkMjT6uKchyzFggDvz453cu5vaB-avzegcYWjDdg9WBzGkja-wKrziP9Cx59jOC5DKyHDIw6xb0M0nsHZN7k1p4uDBRCnJbYHL_RptPVyZLqTYAV7_Au2DYw1WH0Q4ntYWa90EA94zSqqBAClINdROPz4LsHL9mHGstr12A-jffaj8To4X_IX8GwgXAoixzTU4xY20cI44j3NRjEEWfqjZaqPTaGpDRmtkpSwehT1vLXT7ZaN6c4_zI7Hy5jdxv3LEOYvl8qt1IFyrjx5ofcc7bGbFNZ8xFU7s9nD5Sj50iA1Bs2qu7VfS5Gv0f40ZM7YMlOAtJWKIgSGaRH5_898Ztmwqu87qTZZbxpsdhasOQzVAfSP5Qq7fsUDuHqaYeEUoJ30y520QeV08CaLN-fmRidESdoGFp5Dpu2PQUdarJIXxnQAnNB3y3x9BVmbqt9Q0R5vfkjb7UJETIxm_aNAX8CUQO-lYv-g1uc3y1y9HqKjYxOGifXQD4rNjIm4EqTx4H9GTZn9zV8TUeIMpoXfZkAUg_HxaqB0VlBQNOmGZbAHu3MgcuCyRo3n-3_Uz7QYS2QZ58osZD2Dqv7ewHK3bfPzzehqFppGJvqIQ4EH0f4CZnojZedULr48AMnOEiOi4wjopojiS9chWE43EkZtn5m2YiRAuoYyaXNXO8fqbuxXiVUHDC1rmEojbAM7HPhwqAxg-HT3orypHdkP2VOP3pJ1GvCHMyK7J3ePr0f6LcoSctEJsBh1hYXvvSoJ9I4gCV7Ql6r5Jq4lqHZm7A-_k89JvNmcjlbgek_OZ1uhbAQrqH43lpBzPNwBJLFX0VN2cJFaRYUrXJJWS-kN3ZeF7XYuWn44sHxojgA983gcUUmj2VyI7ctAVokuavRGJ2xRhHehJ8CVYVaSbKyIsDJIwnzQg2ilVODKpY_-fH5PtvsdoHNZ-yD-tOUrGs5s9NJ7RKgEnQHpvU2WYepH9o5yfCHGE6D9bIsnc2_xte4XnvRCEOBvYP2B4XwXSR-DVSaLU-ofVatTG3xVhEBotLt0N5R2OruWlDTLiBElb69E0BqRcwcsCqx5Dnu8KO4D46ZHumskAcQ1MBoGGJJkIPYC4BHddVc2ZDM5qNtDk5MaoXbh8_8nxhNztRPMh3IgSUmWrwsBOVN3p0Il1ce4pln00pFpUaPjnwY9703fOGufP7xEfCFp3WrtGb1-flGl9VXncpgXMIE_GaqLJqCrwIVF853HKUt4_5mfjKWnzGyWeBFOpnShuRw1hq8hfqCMx7h-4g9EHLtFqGhn6z-g67OaguDu4hrJiqKEXexCBrn0ytFHO3k_X7CKHnyOzrd8AI7QKEiBJURvhRnDuJkOIZsxI96EPtSOGZ4_eMAjIYtg5-G3kyvksRYugqejBorW5tD-79EWofybDMugNtxCFWd122VGiqKVSPkg8RUC0yDRxYwIG00KHz3VHBCWgTBsmD0X_yZH-VboFB2Qquq2n064vE8ml_5jPXNX6AGuDbGrIPAJnSA5Ye-fzac2ejsy2XK0dzso9eQ9miTvcjweFqDrx_4RTfs8o-8r4cLJBvkJukKPYrq14cJcM9DJr9zGufi9nbsCTb-RLOZ2piMEqdcSd6MjceAFOmY2-UZTX5EWRLqCOSdJmAxYsj14bcFMLBqclNOXeO1vD03oM4QcBLsCvCrGYXmauDc1gc_IS0zXj2MwuP0jh2xmBawwxRhsJPxXMvbjMgZpKMFbxJZFIuA2DSJwQ2U5ZHf41CaNzVnvU8PNlOzzRkpauPz044ACKsRk0PcNfkan3WYjEs14mhB9LXV1sQDPPgNIb-GM8mR9P7GLA_7F9qsvfhKKmYNKNye-YKs5Z7kQqIAnBVzCC2paQnKFo39orAuPU9fEjXHSv8B2ttQlZDAPuycNNP1_oHoqxsvNXwJqJk7lxGu9b5KLYHVmnkSfEFacQ2r346HhH9pNb8ORtWuqoNGnthH2ptHJNkagJzeJq1W2XMBEAXENqQy7lz2k4EPagjqROuUXtyhJyrYxwuHAIgOYJUYKAPiq-nqXoJ1sdIxw4_Ju5KqjsUsbaif3fOPDkkHQ9-kCpRMw35LIw2Rj7Cum2eikc8bUertljNbOtxnj4Ro00BKrPYt4pO1ZyCK-EdDHy24fBjxdsmvveiVbC7jaQWEQMmIikiA6g0r2Y3nsbRvLDzgCJQE0y_p3HCPcCE6F9PALRkoeGCWId1XQmOqnl5Pvg8qpgVdjoiPV9wu7BYjo8uDgvbsXssLLabrM8DnkY8iywatEVZGeKfYhsf8GzIxpRJpp1huCM7RPdjB2AAU4g7bv2y852FqwxhpaEvde5H1ohwYkH_vK52JHbazhFfD_dN1BcqRt2Z6cdl7SF3M_zobKs3GLuRyn657PZZbdz3uG-uXW-CRKu7FEPz8dygY957iPdWHoCKLD3xqcJCAI7wjIhFMi1U4ylm06E4vD5zci1_mxrNY_ClpwLEOh_7pOvkpRx-nJESCHFlVlHSqWx_ERgcT-Nfxi93bIsapUJa4myBp7Jz6gQv6ynAc5nt_Q4QEsosU2RCf1qfHwR9GOK5ok6mVlYBURRZAvPVnaIQywXZ5fc6jwZHKmjr8ZNsEGUIpjcl5t72ERxmy_rJrYzuXogXPeQ2mZkj53Hlenhdm41koj-6D-UXijAG4hImK7Jb57LOM9TOE7Ve92MF_h6VrfqhEfdidazHPzJ-5Vxa8EWNZ9_AbFiVEorm8YryCpt6i4tfh9T2lT5eEOh-DMMSIyuMvmY_jxHFXWwzIaF1teT91Q7KkUsCy5YcAGnUquLe7DjmZJ0k2LsMn5RYrHaTmgLgJ2WhVc16t4oCryL94_Jh37YZlOtM6MQe6au237j1dJTm2OCrtDJjphHldtKaHprHcLs-J9qNbDE4sP5l1u8WfRNXAcEnRvKX1C5HzUSKxGaW_Dxwx_TW8udbiSqDcWDC9hbN35WQ3glvFT4I4I5-tFDCIQD3_Auwnob0R69__uCjDPdZYnNIxV4_78KGo8QUxnZzM3MY4Rlbyje-mtOe2tZ5kQeDoa_c2dSe90_ZmPVeElZHwbdgg1XOOh2jWncZVi72V0L3TO5G2RoK7wBI9quXUXZSrpx1QZdewtQBPq7ByQvqcUdnzEa_Cm7qxFct009TkKYI4I3X7R8C7DFwUMcGeqdH44CA2bYZ66gXjJl7R0IJeGrYm35t9R1szrDF2SnkmKBbifyv3_BWs03UeGl4Gd6s1Tv32N1KsXmNat-cmLwgoluv80V-Ai5FCuRYX8wAbcyTMB3K7WFVYwr3mSdfsRs_Q2VP5KgvqJRk34Scan7DZUq0lKEqKQTAAOi4rQ8U349olr3T8JXZ0nUUrdPicVQ-VUuhiiAe3bV6XoIM4ZV6CjJGKHtrqhpgDuNm-poO6N759dpFErrCtbpoq1_ACYTHKqYgnXWYTUA4zSwm0v5QnmGjXV5_dux48eYvWPfONzoRtoVAnoMgVmHrKJa50iJXHF7iZL6UMaW1xfkrdlXRpcoF5asKILQF4VQyV_uN6o-o9ribbnb8QPHuHPPCJjlZqsZusVA_N7joPavTFiAqVTW-LhtuQZjhLVdHhHRH5gWbl0fS7UM4eQHDROHAPdNeBDaOvnWKJE2wXBkLtfcZMys0J9_zKJUhheff5nSvkxzufwW--p9Y0k1HlrngrEV2S_PGp_d2WrhzjTu_BpmJEHnICZJPdlO59ZwkOB0jcyv6uaE5F00Da9tr9bUbofx6S0xtePShttFT7_Z4dL6-FTjYNrdbMPawScWSEgeTjQn5JKJq68kCA7WOYWmFhA_I5kdFYjX3d8OfhVDXkCv94Ov_EUvl5VmjHUmvu4KV6j4A8oSgLdzitudy2zFWZpCxanvUg1fyF1aXNdnj5KxJe_KRnja2nPSV2t8evkjTRx4zDUlT94uJrTXh-4EiLidb17MYuwVLvtC8ZBh3O2cQ42nTWq5fnEBNzMDy72hy4VU6cFRkKaGojZpiuilCoaUJ51RWzsG-PY-3v2pZVgB_8mpuvqxEmnpp_s8ORo38VunoZadg5XQe4opP8lzdr2Rov59F88KqOU9dOHrD8V3c0gwu_TIl8t7FByiIxqM9Q0SgDFoHBS8zZDcqCl4D3yIAV8j7AZpa5rgmVmHk6igJmeNF2eS4OwtQjbpYFVBIqJVyyiHtc49hYHIrZuEG609gT5jjqPjKHyK6uu4vnxslAy7BCv5YrycGxW3Kn7qyY7MvLdcenpezpxKQ1XzYVgG0-SQVL_fzOdIAfNpdMg2EEfF_d8ezKsRXPTzJcpLHm5vH0w5eqn3bYZfntHCNPRWpFXnGi0CnncwiRDo8dEZuUSzj_uHYbcR5FTHLQY8hd-A48elSEUURfhE44wr2wvulbNUbg5XZpn7CZtbEgWEE-ETvq_OzXZGNNiaGFE3isLQ8gq3X2H-dMDz9iaYCJegHUVEbeHndxNJ-Ta0kEiUvMFrM2Z6KjyrP1wSQr6S_EOoPblfBj9q1FRhb5FPtLy8TJEDPRUN3HKhnxXQmDoQgI8P0MInVSHY2oXKfAF3J4vWepww5hlNXGJmrl2iBbA_zQNHR0myQRf7AmtC-bWuQxj8ZC7KsLvSreGs3PdaEBIElWwCipIS3HPVLG_xmEPv_h2yNp2wFv5xC6ip72B3P77M4jVgIt5EeP1wxXcOLCMRiv8Fs6Oa-n32B0klUPw-40wbx1vyTdhWZAnCrLDLaNeHSPLNr6A_UfTe-Ev0L_sY-trPmmPhMExgX5-fpSKCZ6Wm6HGH0FS5Q_b7f0xCy9pYf8a4Bmp_y3NExM16ioQvwVYAcm9lXAMD_3SxrySACi9OreWkP5PkNRc0BqmDmZd0WuVPHgy3gU5y-xIS74sjAhUpjy0uExtYNmHwHSn763pSXIJrFHkhHq1ONXHPxZc_mw8-LG0ea4L_mzHt1yd9CwNBUXCDCuo8l-7TdyhwzPX8rtU62vGfXl-L25-KL93t234XyNAzr0g4MmJZpKBUyvx-AmAmoFyNwMnS-vMmLCAKg8Q1OreEshbi3T5HneGvAg3gmfRojTLgodLHoyb6Yj5H3idrmKlORYN1PMUVQ1YPNVnrjYCOTr6E3adBrez32peY_3O4NBtqkZ8QvY61nlR6REX655sMkfKKvJ-mVC_xB_RvQGfp1ZCpf4AJKCFpHKsO2yFtScSowEyL5hC17RyIV41AMWAruHVtN4hwFVtP1OzFVPNS07GuwxZ2QH5K9N_9_thS_ileZT1IAeawey7NfGgBT9n_xw6B_Haxrte-4ycoaZ453OYReAlM0nOz55DRbyE43VKOFwhqMfj5SqB96uwJZdiwF6Unhdy3RHAE-Gtmyr_HCXBdHyHB8gOjpEcRCtUuHhIoC0BbEHP3GHpKELEQlrLLCr8WJNSMQzMzWlAat2V9Q5znIj4Hh9_elCMfbsRwxSmZRuAYqJaRn3SluQNeMZ8GtZYo9EHaz_hMhMFZdQpp6U4_FH8MXnXkOYBVi2rCILOEwryzFok27swAHeHSrH3f99-NfcIdBMsn0IcGOk8UzEMnlSmLn0o9xCeL7GdmzroM8Zh0AD6rGBmwWnt1A8hP8eLcYw-dq7YEQhm9dnv2sE69NC3neqlJsoI1akq3mRo--i1scHcTXv0-NbL0yxJ4aKd4jr7qhqlNRlF51hoaeK_zKUcZoDm8TrNKC6Eu4-oCbajZRyZ68EquWof8IZhjs5V33pvrfe5k52QuU3-7CCnhQZZ8i6tfgu3Nab12HqGwKPNtgxRsKglCm23CyNT11nJqAKYBki_Kmfz_OEip6E1jHmwj44W4fGxquPbHnel8263GayhGyv1Lc3-r3kQSUqxbDr6uQohECTmyYxlpTkCKiGfGB7AJnAOmrqz2ps8fD35HSCEkN0mHiooanHgvKXyxP0LCA2af0jsykpFzggpoqDjlNLiRRv0GSD7KfkkZjLKUsLfB5xTanvwUcDrJLpEGVNiMyiyHTSQXB_lBptJurFAvIuM3JnZni_Ok6BlMKK9j3h4goUE4znFCdecF9gGNqSU7xskWLm14KhJ7z9LerTsNk__KQD9zfsmh0VDuF8eqy0I-prEii0CUkrFf8m7bNQ-54WSO70W1EdZjlSea2olmUURX_UWwOoUZrqJDcVmG6X3pP2WC0bqKUjervq8FqnWu7CNulThGhyd-3eagX5w5N9bJtWQaEcf9JpsPjC0YP_hqclvCZxHeAYRHepSLXDXgr07FSMKEHl_CBL70x1-bXuMzUb_OQtoToRom3yg7HFi4qaRrfcoSfaceZhDEs-YwhpU4FdplGMgQs3QRMoXWHMtB2IesuDtHCEu-0cFGZcYutqdFhUQeKWGvQiw2XLLfHWwm1xH-grixycSebYkK5hXUg4oJqBYrc2sNYSzmg-ni2gM-k-L1ubGKVG1ANsc_FgSJ4BrFIFpl0k4AWPU2yfTqgy3DRrFurm0UNyj7OQuxSrX3OvkweOZg4y7OvpnjSRuNdL7_IpV0M_aWksD3boemLHv2m8zWud8TVmRMKyeVtyVKqlrDwMg0aFaC9SGSF3cLBZcip4N3API5rT2_5CSxp4NBOEi8U-DUfL4-f9DnCr0DJC8w0MZHzJCfi9pFsJLJRvdRCvz_d8KhzhUVq_s4Rw9-e1wnB89fG9wplb5MXwHJcUBKEpYR3gGXNI1yo4w6yjgpjPW7DJXjuuYfVQDEOXjbuDcFmt0YhJ-YD_hcWElDgynWWn5uIPeey8aL1EqR8ax2BfPIqoaOGfhzCPUii7Qldu26ILi_KSlH23Uja72KUVOl-KpHCvI2T2FMovR3mAtrSn9mn6D1z7xdwi05nK6HluRY2BRcBRqU_MkXDbhOgVoIbfNL4V6DltP3eibAFmP5uTQvEbzio4NtjsiFRGz3Cm-jf1rslufiuX8sIACOKajb6xMmJXuqdDKY4dlJwP6iM8JZ4T2h7_tMYm9k87B5hEbEzf2Oa0q5rOyzSWXCTHEruWK1fayRGXlDSJofGCaoRa4FaqUOabprgeMJYcTJnZIc10yEHR5eUeztA9Gcls-C7qgzmbYdrygurJNmeHzdmqwll3-bzCFjm71y6Z_9_aHLCPJY9XVuzIcvjXLidioPkuDkoa_JchR01HisiwUgZK5UNu6_7OkM3Uza2RXd8riaTAxz4gwR4YBg88a0_1Va6QXamYr_DKJ9rFjiHtCGqXY90Z7HE3tmPArAcMszgJOBY1g6KGdT1kWED-AcwteddlmxMuZJKzIutcsR4wvGi0pBSq0sjXKJXMwavGWOFPbcFSup7IP46vAmSXVfx3ZWvQKSx_3Tvcy7tHlp0PAbbbjZVsC7dI01QiFJk_dHaghB9c-JIfvXlge_cFJsn15Wgwtc4Sw8txC8rV7TBqK-KdspFHPcHofM0FF4QVfCDw2bIdvmHrrNXk_L0quCdusaG7k5kma33gmbC5xcDxW4GH3yaGsSuN66SsgZNVfHSdkIY2Sho2Mzn8-OhhTcNMdCQYZv64V8GsnqEdUIIlLQiFG18hikCDxsH8nrar7-2Ro_t2UjIeat4ZdTLxMEjHfsHwxeuuQTqBTAq4RYp9IStzoF0o9vCjaBQisEuxdur85qhCxWwy_rp17IcdNyGX6btZPbuZjZH3_EBHKcPYQR764gWRH6PD_sLfSRZFgG6MV-GVmDeTCvzLt6pvGhnvObmacCZN1mWTJ5-pQeK9-66ruo2_s7dT1vVC5oxeXtyF2Bx3V3lGrLeWZiXlSiK_DUIkBFsUr9zYAErEiiomywN3FBAWEoVqxHVLxJWxDh6e59QUyv5Wh4qHY6AwSMvhux-w7GnI9FkxLBQORYDodTkxefCxZCTVNWZmMfP35EZoOmMBufypLuqTVnKPDNNpB9PZ9ugnbx9Nw-nXWTJPV-5yd0OIl96sS92rY_q5rv3xZ9DRep1VKpPNUCz96466wLw79pG7X2Mv9TFBbtVe2MzrlXuk1cYZTKbg2jMEd70-wMtL4rvet9jfgXLTnZdsmhoNnzj8yvOT-2TGJjPGKTqkSCTiBaKR7qBbzxtMOYrPYUAZ9jM_Trqt2rIk5CKoxY1a-4GjHxsjHrrUAAwWpm-eSN9Pdl0pOUfS-X_VZ7j-kwIRboH3yvraeVw8ZYvwg7wkLkkrJRsgM3LqH6GI-OKeRM3HG-TT4-t4cGAo7WNRk2Annjt82I8hqQY8oar9qZm55nusCUbZhJQ1hNDMeWQhkBlTId8jSprR4TjJfI88HsdXwZO5sgDd4di649BC1aeq55UHLRbpBN9WA_Dh6oKOS2isia9_Nmj3G2MD_CkRulms4LQhRObUwwPxaJlZM99HQClIg7zXHxPRqOXjrfdaOSAlmkD5bfEdsCShtbVPrvAB-sgp7eYjhrDkxM3M5U_cEYJC6dRwYzc2EMtiujnFjIkozM5djkDhvmUbVX00mwwwDJ6glfRI6Bsa-3_ioS7izgPSjepZrtD9K1Qa5YTKBHJpOBWjfg3bmORutcYHFG5jktBDwE5ACcX0KthWMFvUtWdoQCiihSQYZwludcjZqUFg-f1OsSWuLqTbDAZ0tYlkectlm_YZXrtcTwfolocmCpb8OyWyUFUMkSUimoWmptU9qrZE8nYI6485xpW8KaZlzzIlIzSUJwy9sjVBbCG3kavvlixYrm_U5xOsoH-eURqrXATC9ZI_hmg4jjRnunkVLTKfSnxBIVLPxSJNcXNpm1qH1eC5sUijLR10MQYCk_lxswaZfpIxziLzOLR7SwlP8hvkJNyjRWWv1Zd3oRPbfZBLJqFeIoE9iAry9Tetl6W9_r7Gal1YfNhhzSC58UqtQ_HHt1WTZUDaW-6jPpuF_naxU9e7yjX6ICxX6DzbR0EbnnIwaSTlYORXlBw-H5v-_B8TdzkyqA_-5_LqlYMdLSKgmb3vyeIBVqQiKXuVcmwTg0Y2WJnc5IKtKOlpWCAGgm2cbYA7jXZW0BITfXkBKPWJxnN-nXX6F-0BwLoHulnzDB7sel-D_jhpUaOafcEd-5DD9vbNia4M50A2vrXYdDoqdQphSotl-G6asQhWhPvciVhFfNnXNr13BDmug1iOXUE6CGxo3-ZOSYADLjlOwkwWHSFJMcxoZ96TFgZ4uR0uQJQommU11MPTprahfYkAadBpvnn0uMOYvkU16VESwLbJHm7PoWKPdK7b9xUmzSNNWlMTNDTuqQqw0Q9cwuDhunHYBsuOb0vv0uiTsrX5P8gS1MZK2yQSRrnxG12uKCtiRPItcJhbTsZU8fHERj2EwHb55YIMSQ_ifrfukqmMK0giv7KURmEqgKxLnozB_NSVBM-CfEOTEIbbJzUt1OBl3c2MP5gTLSnWOiK5W2G-RXqzdp2k32_nCXaiTA_-0ZAcI12oeya885jOzEK1QTqwWI2k6U7hw0WpRw5g-3EZkfgAjkg8DT_TsY1ERxrSotBSGn7FR4047Cl2MvIyrZCCpqyTpLHKvvsH6rZ8zthf78OmOte3xCnFBB_9W9Sub3fA2EPMBsG_-mSEPkIafcIUoeBuZHQr5_uTrLQ8VoDIIsxFk1BwTPdT7cy7jCuUsNSvEaUkaO5Ocbj4ix5U4YVk2eiviFN89G-KJh26y7D2pK5lm-_AlyN2aONXjfUnaxhBmtvsXIVxcPXyNHW1mZYJmP0CnetTwPgm5_hUToauydjrM1KzNdXNRi2lsI_7214tDczwtrv7APb-2Gc_hHX8oBACsAo4Mv3n1Knwmn3TXKKGKOw4j29w-PhaqVT4m_5T1ziNuNNMwG_01NVRWu-5XVzmpl5yWUn1qJAHqqD6I5WeyGK27lbqhl9UiNoZR7aO54TIVZtq1jfCfWu9oAEsZJAseHF89p0klkMa97_gS1i131kedmvgRB7FHBQZ_wJafLknYMOQIgg5_GG5gOds0vaU9CRwNlqHXcO1P_tx3vzrTrtidXE95moQ6COp06pYjN-GnFKsQurUnliu8OCqUKBlP4cLEVQkHfbXXE7K94Ch1kky2_PQaUEQgkn9n6VaMXxdVMuasGJyP7ngVhoItH2Aq_W8JTRrbnO2yMmaDHDKRzkRhKr4lZKh4u9ZrSayApPVx8lwEVFLEYJluUR9b3nBPIhSs9dZhL41v9ygMVOWq9NL3Ult4SvlNcWJgONRrsbG_RWSYfwWugcaGtCK-oRZ4Nx48k9knCQDPzFUMHUxC3TgGCL6zh7gn3Rv3A8h3uqRRNw8MjitZY5Fm5n9aRnDo9GNsGOe-3eJy6Y8XnfwuO9qB9WvOziV5OaDowVfF7o9DqWfYAP9p5yZBcgSwXYKs35I5f35HvYpZlDYHnEwVNsjGT-JJX4qWum2UkxiFvYnehNvfxc3BjcN4UkDorJnHwfnQ6zwM7iC6OsKp3-21XEi0m7Fhvkhngi7vQ5p68ans_zyXG5WUtWDfBnIo12hGEK1ir2al7HXsA11cPONQ49e_44yNomRcAtcGyO6YMamZJ0lIt_o1RwHW83S0QBu6jUuNZ9uJRdY80FfAdUiVpP_TlYXcSV81RQ8Yp0EZHqPO7F9SLhuoPJMgl1L1EJG-OfD2gW0LBnF-HG9EbKkMtiQwCg29719LCMMNAi-7Sz0P30xLFSy99yDR80GcH0tYoyIwXYAV72HhPlifvUAIeoK9GiDqG0r_7YOY8TKY0iUEMWZO0Lp0YNeyzBUx3oU3_LcSt8wpBZaJfvDXWqZ4FGN8IurKy-5VLfbIvO0pAUJZZwRnwjpWtQSLGFuGgXbUcx-kqV2pRKOk1P2xVBbQVBOlKuLK0LjHxcombI_mTGhPhqHfz77ETalZoKYWktFYzlBN1_U5ohHCH3CiMPgQQXPIjlVK9_xWbM3fJvSlosAO-yvg-9aQyDqsCPuaQPZV5x_TnMeFDVnfFhsbCgJ8ThDCEM2AnBfoCAU-6kjtsc7VqevHNPVYrXzVRdjDlcxM9ri_0PXgtmAr8junCRohUix_wbadBQHBWbZfrGJXA18XtBJZzPPOlY8Wv-KGd36aKUVvJsQtJwkl_feq_9vfSwI5TJu1YTJx1q-B7K27jRpP4_QGL1o-j_ltjdcE-4dC5eRo0SDmQgLnrBHOKWFvMjITlhhesi7KmNIRtKVeFqtQ07VNux-VJkyPnDXsZ6B1rB8aSe8Ik6ll6gKlHBF8MoiizOGdiPaUbFlL8OtryY_jS0cwPC7pwAyccQnWgfVEM-ZKGudDiWMToITe-lZ6ezPBh-qj79_T8Sg5l9uhl5OgrcsWbBA5Fjf5fMqf5C91R17T5PRPn_aKkuK87Z-VsoiEq7_JUDrI7sOUXPceSpYXEg6jhWixKJuVQYu82KvGRuRUXbi6y21LFuPLCjcb-RG3JJjQICoQBk8me3H-3mrMkeEkQwUtr8t2DIkCCDaT5yqXvON088ZcOqM8Ma2SihoFkdeVm8Gucl1uwUL7qXYcETgQUzkwjv5AWnBlhV0Y0vijLFHYWgnShOvdCpryrkcXdIqrvjMOBWUtkF9NNMtMJmdAa5NbwS6blYW-g9DPfd1Jxm-io4e5E4nIRE7OnYywkyxFppcNyEXgIAmI-NfuzMNWNUaTDMkGfs7b02-V8i2CKZE6dQCI7J8Ce_3ZUvmALAHvQIpDJ3ggV8Onh6pcYmYa_GCpcL6iumcz-lOBAnaHgEelQOq7U5ov0soPeVghGP-tho9uxrQt4abvabMzyq7v7N7GTdK_kqZVLetg1XWR8UdJnI18QRw_hnKCTrUrvdRDbIpm_shYC4G5Ae4vk4jEM129sy8Pla_IWNDQoxVwUHXnM2X6Hb13AxVuRg221FsMvSha5Zpg9h_wK-mNolB8EL5rL6pcBYsu7-6ALrLVq2BxJX4HcAUCXQPG0bd9le0T3_rJ28SyWmg3J8PIOq-B_USCelDIcDzRftx0vHY78nD-qFAqQOSjAHViLDuNMf1zN5eIQNw5WLtfOzVt0CetMSpYUX6YtIYGlRF2FIIlLeoXh3y6ISQB-RJbnIXzgvUT2kb8A7vNLoTtOvGbNX318rwhiXoXHbonIQVff4hn967xHTf1RsFfxQTBkVuv0QpeaPcxLRzMqrkjrQHG4x2UcUIyGF5ZTNWe-_y505U4p1PS08deVyspIlPU5XwN1T22HlDLNnvdiItLA-MLt4DRJTjZnCZSVUoPTVRHU85O3OITmuFHgs0C-JsFnqA_pK6AG2_TcKW2zTRiWBvhVWaaIGw1PzQ3iMrJRZZjdtpfZYH3sflTJkr5Ws_mEBmgKLJlvvxg_V7R6ums-xbUHDlVhona-mFJEIa-oFmeDhZprPuGbAC6zqFV7-6N7_guVmcm3CwnSmJmXaPeRYJ0Bh-2VRZfKdl9vJJfKA67_HIq6WpeXxxEe_ITwHpX83-tU7qsF5B8F1F6rfaZToSmRaWPVGmukkHWES6I2xYbFiSHUJsQCMIjAojUFnzLB-G679SzF6nF1-lzM6FrbOPbYNeRW38zJ8EGf6ePTaGUUbt81OG8W20QIZVx0yt8Sh1l35H2W8Pcsx-tIVUSkEACWy6ETBQll_vfDWAgBU923kBfyH_FszORPqQJLPqI5deLYHYbhGAcdjSVhl6ko1vc6SMEMwuTT8HhK7UnEgNBZt2PyMRrK-OU73khdaheutBtDnS2Jpyao25CvdBUpOywhgTb1kvlvIeQ6JwNufoAU5ALJjqZAHf6bKRZifQw-zQMMJsXo15BoPOgECugACY4v4sNw1oeSphDqUKhC29gx3DGKGgyvze6xkaJRONGW52eOSaBdbW2lUqUMHRkhASrGtkA6eSHjz2VvmMTylt2gRRE21TKDaoeYjP2HvqWpniSD7GGQ_O0FYSpaMFqdt1AP7Qj9pKVY57slcUK5QF7MGwJRHB1pneexW9qh0v5_IGp5CZgNvMuAwCSmHzBvNs1XeK41B22GrM46qLbD4MkTz-LB1YOA6iRcuA4PoASqZR4K9tcnHaE6eTFipwpk2_95myMKnDL8eT8u_HD5xqsN6T41Pl8A7UAR5zJ6k6Nlp6rBbv4-Abg_p8OSY5ia7sMHKxjOnv4onnDljA_4Hc8oBdbObzPeoTLuTDRxbGL7BmGjDcOySIoTmXhdY6AdjLemay1DOuIIxqzBdrtFECj-FpvL17C93YbYzV0sXQTbAV9K0azt_eLTSM87wcQXbjiOJiWKV88hJYhbzfH1OSO-Oasy-J-nzJN1ajJ0r0jbZqa_7AV54nDI-MbG3yFhvPRllY7C98wqwfQ8Jn2elHlsiiHjuznmyVIkLZGl-BjzJpFHBfrQweNn-cvyVVa_eayP1XpClLDSJ_wKMURgv9qRYK9k0dCXZKUutTVdltmbZ5GJZEwsDmLUjLCiMJVDz65NjL5N67dCDrZSUr5dyHH_xxKDCxSks0ICGo1rxXAbV61WmycYq7id4ijKIdmnTswsviCWf5z_Kw673dHJ9qH0ZhfMu2cRDx32OHa_ZaGu8mvqf8aHo4lXa3AOl-ASRkHHrgcFCODoZBcU96VTIYWsgeRLNgFy-cwG7ScsWKecTEAlUOgix3wWl6jR0QlDs1jDCKOkEC3JOU1Vj02T8wNdzUFHYW2mxkPXGS0lfV7Jla1z_diX7ijSDG_8gXlkih7fKYFbCTfiLZu_Vzhync8GFjEnF-YazkrJ_3BoSg4ywnEWMxhjPbDyrirV-sD07ooFky9kYFv8YHCZJUTV9hLSokcBKY6vb0NnWQSEFSmgR5vam9MHnLfl-HgcVRp78jQmf7TxoA8YrVotYyEg4xjr6QSf6J-ANmiK5O4TJRF3LpfBR09D_NJykYIQMlXmUW7Pw7vcl2dhE-JHrykwTKuzAiB-UqsTAVToGDUULVdZo-bFET8wQFbT9iS1pgb_5S4FBuGSfR2yIyzz0pqXvhhjmYpQPr4_B8SYBkDpPuk7qMW4oWvn_zq-yWZqeQGMeV9S4t6BkfIImHhNAxmbgZdfsTsMcTiBFYC0JCndGD7U0lFGgXOiXlZZe_6Lo92MY0D_rg2imKQzI6TbW6-GyP7e7Z_jL9jm4O_qZ-L2RFetwxAm4a5ZhMSgkhPBsCcj2XRehxyeagkLVib_faFfi70bWlDywVOBxPylD3DnJcnA3u1BThZ28EZ3y0J5vkOp_yIbqBsGFksuMpV-NUa6EC2eGEOoJt7rducNcQA8LVcsg-AiXzVKyzusR-LjC5ejk1mJLCDa3eQzhUkp2gI5oqATsxBM77ZJN3JZS_320FMTfIguqAD4HBn7lgYis4ViTk30hQDG87MdncEeE05EDcaVnYW6Hf5Seax3WFlKw7broGsLSeUzDrfFSQK8G_pfcE2QQ2EmDECU2foiUxIF-BhNn4gQ7WhvO27q-CXN75g3kJE6GK30z79d6gKQsipedqM9hzxNsykC2WkQbYSBUpkRqhD3iH4XfT1ejzqKJ5gNpZxw4ADyYrek_363GIParS7Jt76q0C6ZEGssYhWD0FteY6lITMFcMAcmJI4VwdREk0L-p-qhne78hCIxJlNp4-7_3fIZLk2jal93euqB_hsS8IIaIZtaZ8u74TeuFPVff10Dpg8xzHbZLbzfA1vg0lRExG02KVVQZondswwY3IX1YUt-qV1YYYNA75aIzZDshid_CHO1xUOnjX63TmgS-oGvuZfZBWBIK55c2zLi7O-wcuUZwceJFCTrAlYfacKGT4SNjfBHKqusuXecg9-k-0tYMrbCV9Tg4nQm28bfpVoU1_l8K4QmdkzX_IaGEx8XNQh4M-SdBrRLxuYW4CESKudBzPOb5c2oO8tkjFEI6sH730K1KhXKZBdqDlUH71nC3LbqJjyincV4ZnZIwRKQdH02Gw_oRvzDwl6EDMa4RZ2iKhJWc3DdC0AM9q1vn1Yw-wWJB56oQqZyLPWbgPf9m392N1kTpIjWfNfk1rreZDTGcKX7Z5kqZZi2UpWzi21B3x2xCs8NzrOr3JGAhyb3H6VlsvQ6YfGHs1I-1Sm4AFIBJAC8gPtdF0-MtgFp4XKxhWNdCzo9pOLc08e4JTi8NDkuS3v0noV7vdXWqlUTeguqA-3IsALK9EPpTcv-1NAZ2aDA6gE5wRCCoInxxJDDO7ZvrSoBobFP1iV_A2jzc8EsQ6ejqH0SswpEIHOImeAVW249B-p4Ez6b9ZBztaNboWOc9gJuDcODMxZJZxooUrM0cjZYiT4WBxSu_n0YxjzGlScek-vMNonwes-zbW5KfBiNptATcWsJNae01jFhHH1bKJ4smulVMWdKcCtxFRLziHZHTVu11UQQOrbvGLpvHm5ZjpAmc93fs_I8X6voP5DIcrMjEikmqnLRyU5TwG5W5iwcNp60XjX3qMEqvrpptnVI5gMZNmOXCqKtjcsVM12uTlP-AABZCgrD0JGKvvJmcKf8Q0U0Yk1WmDOOHBjyBn5ApV3okWzRcCDo7ijSxcSbL00NITx3HzrB9iLV2yoz4zosccHBbljEpgLOMtoY4fAOo8LllLpDBK7LAjrTzmOcFpAMkLCDeRT4OS_C-dmvXNlde-XRm2MSfe0c8uSFFV89_cZvTXSwRV6rtRSnLK2ICukUBYvhFUoqijAJETfBAsrTWKelwb7qeoRvea5NTsEQdNBcfI4yN9NyJJlPKaeyj6alzqBTqxhz23OHZYBygakAo_W-KpzMCEYGM7gp8wRb74GWJKJaAgxU_6OW_WiXWQE4CzKBjynJbmIAvZYzYNMBwEoZOPQU1WMYGEdcz5wFhAzO5YgvR4UJunjP8jaXEywID_QrgFCRDH1xeINKaSX71yFlNQtNedcySMDBHZOvHHipwrFD0CxXqouFPdVkI5mZBI4YL5nLHmlvBpQ8hfNMxGDrv0gFt1cwKtxyqEKP2B_zNoP9Y1lxKpDkK0Rzrw3IHT52dEo18NqIlnTnqOYxAP76eVRubWXb9s-hwPVr5GJXmvD9u9cJdPZlsIfyzEe9YLzCi1Xu2iTJaqTy2oWE8g2WpU-LFoPG8IRol3-U7RfIZ0qELWpwtNBfTYRdJWLXQv6t3KkT54kPa1KcQaOJ5ggOYhv3BbKd8ZyCM3sA-GvMvIn9MqeAwU8dD3bfGQUH3Delq_UQK5Eillt5QA3URZJsW3pwRIMXlzBHNS44356ycrcy0V_ayA9FJbAicAyszyv54OJZIL4yeSqMVvHio6S9bq4yJ_545XmuapJCRDyG7KuWNOVWuJQaA2vjaFFZWW6OrcbttgHsGnyFLoIpR_GjbIatNm9qR36IWPwT4eoIRQmRvOnwI6QTilJNDzzKN_BZPY5rBHuEZDB8a-Xu7NqSJZZXuts8hZS5wL40b7Us7x7dlEul34pvO2KMaG5-pfmseV-YCQ8kHcRyMmxdK80CORyRywudZaGYUZa-6HF_nQeyrvP5_PZEJn9HGTPJgWCmgFj-nSJvK-hCF-9AiPts4TjZMgBQwZtv0cWRfcetA8z2BKlCJNi7exb-ExbmhShAmU1w_f9FXrwW_CnPoAUjLOIUxcbuBjCJ9zKnst3F2AHWxfQCOWw8ikgYj2BKD_aeyzRdg8UsUeFxaUMxRBULB9qOp5pvcjWWM4QJ8bCUaO4KVOqdYvxudr7xLkrhewByCak1g0oWBSOzdaQyw9G3l7Wwa7m2Fg7V6GSiFe9FS05TX25V44048rFtHP5wAvanwI8WMGXEZ-z7ZhHQ-BcMSiMQ1RZ9Ne5Pr5Vh8Lha1NwhiDGoeO79TU436oQFDoZh0wNZZSyE-G6fh52mJ7V_vfTkVXz3dDIf3oTgb_aluZvUtuSwlIo-GYnCYQL_MCO3nib9dY-L60oKSwXE5neUU7t_ymkgKof0VjiHhV5qFt37jTwFDhRMHjK83trSSvSu1hNHmNpZ43XqIdb70fhdEEcvlNQgws5lN2RBzZlRwlHmAfTyk6PgqlyYf7osX676v0ghDJjTbIGF80gz3AN8ZaWoK29Lr5NpgtpWG4TvHcg8GLbzt0X44SzC13D57laGR37KZhGS9WA82HfZqGIL3o_VfwEFGirwgqiu6bmPu6NwMG7tISCPq2wNy_a5jlh6uoQ1t4-2ylNFWVKis1VXOHS6QB3NFnXGQZdUVDKNoOXWIDpoDFJf4TQrSs0ct4a-Gx22T2_5dCbgeayL2NqJ7PDUqzhzDXcntrYHZIMYs_8_xP-qlZuZW2hHsaXVA6HrzYIJeR_R2DgLr3Y_DI6lzSUdl6JTWI7Cm4PBtAFn2OWSPr87lgl5Iqv7T6pyOM3Lf3p6wlUGnxoM_UPUrtctBma-g2REltHdTBET6k82ayuz5zOdpKdmJ3MTMmTSeJ7zrESetyh1QoUkiZl08mgd9rCUIGuzCssRwHrfH3Zrtjuw2j-oI8i6YUmwWdKmyutsFO-eI_7htNrKUSHBVLKtz6jSLQ2iZriI0klfTc142pA3ivXNQSAqVXei_3_KhR-kRVU1bJR9hLZ2G1pn27fN0BgNGWZvoD8lb1YKD_Yg4srjqUsa9IR8q0QKzY0R2kK6fO2bo72e8fBSBo6SeYtxfwvb3rIzVwIzmI72Nj7G6mnTclvfVys7sMLPBF874hKN2yanpZnbFM1qiy-jYH5sCFaEorSan6GDTKpfX09AKD3GidX6ui7SAY_zoxBGZ1gsNnWJd4Uv8Yn20DSlz1NbJhwmfofH_qQMeo0ii8L_e6klRq8tQXh3fuaZaaUjfVBmnfjIcOrwHUXm3OzQU2K_U0RzCQp9TOQD7x1f0vcPoq-7UIAU9eJ7XDEfXiA_jOqiXCkwp9NaZ1UFFYNKWUY5bObKM-S0gMOnHaJYhUKJUIFEAPdBgiw-zmwLanELl2xfxlqEXLEsK0cZfKbK4VO6aV_sH_qUa2Gt1SFRlcQMJ3p1Rh6WvApLcYT4t_I5S7vrd8i9cU4e8lwSxs7Jg6bRv6L2WfAXFSSRJUhr8ReE8TtAmmMYCuiTlOx7WYH1zcJ6mSqrxt7kRYz78PqW5cd8gMmuDGIrWBqbIdFQyN2HUN-PoofyW3g8C-4ydKQowMglWu_3xdrW5Jn8G01fltKBl1qESP27Vl-oLVS0uWtNaQN0EJ8rQD18bWXzkPSJU992mnIwEpyQLW1YHFrlKBoqnZjwsEidTIngslA6gbheGWpupvqXqgxYDYf3K8PUa_QD0zZeyDYAX4LyNzkQ9Ta-Sw1gLo4RNqVgBbE-awQMa3LlMoJEed0wjUDJrwbqRGNuFoxN2F64nN-z-SvCijc-PEvqmDVE2q6FnZxKTPXQQrqGlvUy4gy1SUOqLPXMoZP4hqdX6YVXRT0xGFQGF9VLJGYT3m8icA0r4T81wnJmPhef3PMr3hofNbIpOo8rANPyjDkK-xrcZciuhxa_Im2_idD0Zwh5fcfVUlzkvLzq5x7uXumxUOJXt5tAMW2kGLGAoPLXu-9XlNQxr_CFyo7GBOYBcYlzYK2J7Ik5Ccg-0ODFWGrwUhivkMNeNKxGgPH2vS3KMEI3Bvk-P06EWLqZTUTKRil0XdWLeJ312tD79YKdd04vdALTqANNKNvJUA9siRv21hmEgcXlVuuKMndxR3-PyBA2FymsqI5SN8dcoF78KPHs-c2OcCk0TKOECn0v29QOrvKgSYBa7NCd5isMVoUMYOUAx8Ef_0U5aCcZiXEtGcPdpGGXSfn9obfy7jnpPpWHxqdhx70yVBozGn5ejieD_QBCRtMomM5wIvEuSPjBNzvmmCWVs4mYsYHwpmv5336MCPR7MYP7ESYmrB6aO7uvLFS_JLX9qJzUn9CflBPoZF7dWQyWdc26HiAOGwd4qFKOscfq38eyMHaSjX4yS7I_os6qXKKvnQfea1BzZBQKDyA-yIZd-mHCjOupjRKBW745OBU4KXgQcO0ihOhGi9PtAVd8AX43s5YcCcdZzBhVbWj-iy0s3VQ0rmmWHVaxqqGZSw-pbxySoRcwCWCDEd4dBmFl3IMVaK6-rKhA6oQFmN_85G_bi-hDAjCx7YlZBjWxr2LkeNLVnoOf044EwcCIHw68Om8X8jMT14qG5dOGEUv18UJxobrF5kjAAmx2dTX3qyjWhhxKplvQuLa45QW4sn1fcrkBtX0DbBDXwJXaAwM_t8s4jzHfkObWoQenqQLx6vPiZqawmLnBRGEB38aMdgKrCkGfnNTXidmLcpuQ4U0pqz7AYvdFLBoNRb8jWA6Pj6eVtKkOdJU03MrPNUeHnVBWxkWNmAkIOljBaEqmbuPBhtg9_VZqe6Q9fTQElq4foOiZnzVu04CaN7KoxfRD52zcq3rvHCBIMZ6oJJh8f56QzwPxjtAZS5lHZ0VGT2zeeIiTtKt5Eh4FsmYnXlBc6qHYOLD8wBtvizC4DIuMTwiBTHvAS92bfjoiG6pV6fs94hyehJbRd49_bOV4-UN3ks5S1Lk-ZOI5VZARG4lG7SXjozJ80uY-v86dBmXFX6N7i7q_B1nBtaMuam-0fuVsPvO_fTrKmR5sl_PGkuOC6EH_CH0GEMUFOL4Sxsklh9XynR1yte2OsSTl0jo0LP7smaYgzJhXVNWdRBNC2rwZsVG_R4sl55pX6-zb6goh_05m6rn9T0EUTpxL8VmP-UhLTp3Hp9OW438QbiZZjpdJv_o8efMwqaosZMJHC2mC-dJY3t0bLthWgKXZ7SUnlAfg3xaDDvz-eW6v2rFKPxs5tWkEc0tfd1PXa8iew3EThQOEC6CyViql9b-IxXll0bKarYiQGan2QaBonML0jy4kJJBB-Y3EJprDDpyvkZ0VVFXnAum1mQ0wyLxt7HAeolcyc4vRtITkAvzdg_Kowmu-_ckG0JhAz5kap9TQsCU0EOsBpxs9EMy8ts-MIhTSMyUGcSR9xJ5t5-RA5l2fMhVpSpHPrdrICj6Iry1_cC1acyPSLLAwYHEX3KgoA8dxZeNClVhR47Xoa9EwZNV96_pEWoeSTAzNWBo2XTCNloYwblLbTSFh4HDzTeCsfISYKa9Xg9FQjb0MdbeZNUj7WwaSJFoeVUsB_kqt-JLhRJK7YgFzIcl4SL2lYXQcZRHg4v9G4R2cjweb1sCyl3LCF76dkYrzk2_ZeiPZvfShZrSuEQeN27xNHxMRGpWxgyIdNbo0QRujjYi6UZNdsp42YdIfeUcAjnryaAQWDZMDGM0X83kL-XhXx0HFDLCNhvzTir64gIIlGNlRBh12c95JoPA0pnc6cK15c4PgoIv8Hzi9TTeLHnh39ww15-AvqABI7b55Xrp9ovd2rpgvH-C1g6hLSOMWXX2z8BFr0nY37P0uzqIx4qo_7fcami6WXGgFrCRs1Czsk0j6mRcwG__CihGzV04V9-tkzgosCZfZuoDaY_boQqwB8WQbDJ-_0x0ToM0URJLFUx29wFt92zwfV2_i_4wFMtnu9IGg3poJmEeXaMcEfKDraNvGCLAKiWCE1JCWkbfrqx1zU7mXuLs9c9mEQiXoWeXbgjnl2J5T4zmJngZUqZ55S6TaSk7f1_XkWxpAfy8X-4XQmHTmFgEnpMfB13R3FLtS66tmVcOXjb1ax61qarMzaBvLm-M10ry0AYhPrrnexLLLR2Ls2ucL844ulvEjdr9HuHr9BprbLT1NIFo18CQGASTyMhp10AWdaiTK_8Ce76a6Ud7fcA8uUCBn3ocVf-OCTHq38Z_OEWTeXmamfJBmatd-c2f8Y-8soi9sbfV0QVUpUJ5C5ZEuYiqy3ztQi0U5atK60xuB-wK96C4Nuvk0UHY2HWMh4SF1HCll_m6SCS1vH5eYbeCp_OvYyDbVH6zKhJaCY_eOfmlwtFB5WipcopXY4FXy8aVtsRucK05WTrW0bnOjKGqqRfJzrFeYxfLH7b3N29NlplKVHVz9K_ngPKK5GgoBL7jl5LAJ9rtIB6VKOgf9HkhZB43V0junc0YoRRwYAcQe3bBBBNP8J06nLtyANjLmpVvZa4JJW_JlGSwKlHyXGhojVnLv-9opr81yeTie1cRP1IsDW8wrscVXrUG-aGkQv9PZZB59ZhdXA3_JpL9hKmwRRui6NY5-0MWtD908K9TzECNw-plycVChX9llV_yBLiOzIKtOj23nYx80otzja-6ceN_at3kttXEtqXJB01Xw0qByOaLj00acP5-kaecN-l5LFL-Cv0uBT3cimOvENBnmoaLZM3-2gToCO5FrWrPzkC8cZpG8NC0-B07Uhk9GFxyBl1G2KpjnKDAmrLLYYsl9OwDcINLkjC1spSplwOHWZergW5bRawvG9Y5DxB02RidMHonNi2a06-lOT3rZvQH_sAwo_Hf80mXWbGaAY7t8Rq9pP8Sdz_krlHJk5pR-aQtbOLlxx7Sbio9WMuWtcPNF3GqDdmnjqWbtOMi_BI1YR4zeYzzcO63YXusm83Z7oP9CrAIj0OxGaFDOs1zaGmKRoepkxOG0mm4htgA6wf1mayXZMH84aMbmTVySHpwJ0A4s5_a1tryFnu9gaOtbg8Ib-AnQXl53oQ-qg_hFHP1Cj1f6oK6haY00wvW73lWodjBsiCtRb4SAMhWsEfIKibqc5SdAVO1l4NLEeN1aJ7oAe0upq63Y-bhB9kPkDWsC49W5lXcZn6bMqqTQyyaxMp3ohhhLmBavBINaAUw3a21pLlvbBFoJoMalDZzuVeFWFtmKvS-5nYZsMPgyLLcMvlMUuPho2tAW3VbdE3qQwy-Gvw9va3SFTzgEcDfLl4C-j6pesQIe9flED6vDwELalNsCnDd33BoYP1AZKMlxgbwm_6HHffl2H5Iy3YsRbz5DvP_SmweboMBxXkxQ9KSyxfUHbDPvhlrw7AAR-nWJXxyPFHoxkAf2Cd1wUT_X5KNTH7cTW_93-wx6JiiD6kCVy1dgpqe0u627V3qiZORcNYN2FhObjZ1c4c6aVEW5s_KMtQQMBogDUL8t4QQt8IaKVFTB6x-f36c1PAFOr8bZvjpWstpuFysr-pH7w9pDG00Desi0nEnPEeQ1dIDr23kEkUpLS9I8qph-NGWm4fehMjt3_mkjCMwW9iBiX4A7TA2LR4z7eOZ2PWxbbA4wy9-pekynFcgKTjwsVjVsO11veObAvFZH-3ncz32QQkcRDGAAedIDM8wOvPyqB6VMW12eRX00l8wv3UG1pJGa5e0tC5IiZvM05J9q3tOrSqIlk3Xaj_UdOudNFLaP-HQvzXpWmHGgVVFjZX7n6QADBX-uBhU1OIe9pWsR3FEpkyfSIsnNe7UAknNhryBIl4LZblHi20PNeLGlvO6nzWE0jNKwHA7zL0A4k_y-jI8dmi36z4Q7pigp2m1pHDU9c1XBvs-R9MPAzcJ3X3RkczvcZSYNOj6d488XhIejGfVJ3RbjN6DAyFmN0TUdleY0d6V0O7IyaZ0qcVnOf4K8W0m9D1jMPGnrjqjkpHhVke4cZFWT9L7kcZwF9s1e6j5qa9-B8kRLLqYm-CS14gC87exs_trzXFcpnXYbZteh_MimjcDHNMzXUoYWQ3wkIRaFH4x43qzxTLgbR1k1DZmAwIel4Iwxs5KFRbdWqTF2lM9QTZf_-atqwC7bBMKL13hYqSUG4uYEffuukWcWUymTfwlpj_wklJVisrxKpJyJMsI_l5zeWSwzKcwCukb1jQkqzRgDce-jz4IP6WpCgCMxfSpNUfDgg5Mp_DIDfJBsvZ1dQE623viSMPlIVOkoZe7GsXqyYKSCrgyJV4EAbeEmttaRhW6p6YMy1zhbA9ABy2Ao5lkRy_c95cRxgbj48jxTzqCc-ak9kGjsRqvY176o6lt13GJF0zurId0cTXU0OskE0FnXi1XfLq6Vvom_k8XBMcnIcrqFM3x0Hs1_xDFZpa6OADDc8m2OXZnJ7thu3ydWpWXavq7snckv-coHd3iuA2IMPYc9ogb5ywOClOY0kQHmJ5YQTAP3ewdU-lpcG1kFR_v6wIhNCtUbxsytrP7pJKdvDyPalpIcDF9Iwlw29cp5JEqG6_S3hCX45pIxudE1UD6OoIjB6GlRLWA9T09BHjZGbxeV73m8YtZ9-bK1KWpl6gDxFHAy9b-g36hG33ZjW7PnQ-o4h9P8RjL80VFB7FeUSbf_6w1F7z-RVrrOwCAQaKJ5X54PkHnYDRz4nrw5HKegQsOTmQzCwtMpvIMIM7IJl6BX9WyTGs4RYAWaqV52Op2jsqyRSMuNaKQ6tQkuO_78dq258zpQ7mwSrFWgZmO-IxTGSs-vSkrXcF1QK4_GKr569LAJXgIlf48VUQJQ'),'monthly47')
 return JSON.parse(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text())
 }
 if(route==='unlock')return {ready:!!await unlock(p?.code)}
 if(route==='init'){
 const {mode,span,file}=p
 ok(['custom','all','pack'].includes(mode))
 const codes=[...new Set(p.codes||[])].sort()
 if(mode==='custom')ok(codes.length>0&&codes.length<=40&&codes.every(x=>/^\d{4}$/.test(x)),'請填 1 至 40 個四位數股號')
 if(mode==='all')ok([60,120,240,480,960].includes(span))
 const id=mode+'-'+(mode==='custom'?codes.join(','):mode==='all'?span:'773')
 const opts={mode,span,codes,id}
 const pair=mode==='pack'?await unlock():null;const pack=mode==='pack'&&!pair?(file||new Blob([(await cache('pack'))||''])):null
 const source=pair?await fullSource(pair):pack?await localPack(pack):mode==='pack'?null:await series(opts,p.refresh)
 ok(source,'請先從檔案選取私人研究包')
 const updated=await build(opts,source);updated.info.unlocked=!!pair;updated.info.cloud=source.cloud||null
 const next=await cache('ledger:'+id)||{capital:1000000,orders:[]}
 const old=ledger;ledger=next
 try{updated.paper();if(file&&mode==='pack')await cache('pack',await file.arrayBuffer())}
 catch(e){ledger=old;throw e}
 model=updated;ledgerKey='ledger:'+id
 return model.info
 }
 ok(model,'請先載入行情')
 if(route==='eod'){
  ok(model.info.unlocked&&['state','enable','stop','risk','create'].includes(p.action),'請先開通完整歷史。')
  return remote('daily-'+p.action,p.body||{})
 }
 if(route==='live')return liveBridge(p)
 if(route==='backup')return {format:'twbox-ledger-1',key:ledgerKey,account:ledger}
 if(route==='restore'){
 if(ledgerKey==='ledger:pack-773')ok(!(await cache(lockKey))?.length,'請先核對盯盤帳戶。')
 ok(!ledger.orders.length&&ledger.capital===1000000,'只可還原到未修改的空白帳戶')
 ok(p?.format==='twbox-ledger-1'&&p.key===ledgerKey&&Array.isArray(p.account?.orders)&&p.account.orders.length<=2000,'帳本格式或股票範圍不符')
 const prev=JSON.stringify(ledger)
 try{
 model.paper({action:'start',capital:p.account.capital})
 for(const x of p.account.orders){
 ok(typeof x.id==='string'&&/^\d{4}$/.test(x.id),'代號錯誤')
 model.paper({action:'order',id:x.id,lots:x.lots,side:x.side,date:x.date,atClose:x.atClose===true,restoring:true,live:x.live})
 }
 await cache(ledgerKey,ledger,prev)
 return true
 }catch(e){ledger=JSON.parse(prev);throw e}
 }

 if(route==='labRun'&&p.touch){
  const ids=Object.keys(p.orders)
  ok(ids.length>0&&ids.length<=20&&ids.every(id=>/^[0-9]{4}$/.test(id))&&model.info.mode==='pack','請在完整版選擇 1 至 20 檔股票。')
  const v=await loadTouch(ids,p.date,p.to,await unlock())
  return model.labRun(p,v)
 }
 if(route==='measure')return model.run(p).summary
 if(['duel43','shape42','market40','boxPortfolio','bxExport','boxStudy','boxCases','findStocks','profile','experiment','labSearch','labRun','labQuote'].includes(route))return model[route](p)
 if(route==='config')return model.info
 if(route==='observe')return model.observe(p)
 if(route==='simulate')return model.run(p)
 if(route==='paper'){
 if(ledgerKey==='ledger:pack-773'&&p.action==='order')ok(!(await cache(lockKey))?.some(x=>x.id===p.id),'請先到盤中盯盤，停止這檔或等賣出入帳。')
 ok(p.latest===model.info.latest&&['start','cancel','order'].includes(p.action),'行情已更新，請先重新試算')
 const prior=JSON.stringify(ledger)
 try{
 const result=model.paper({...p,restoring:false})
 await cache(ledgerKey,ledger,prior)
 return result
 }catch(e){ledger=JSON.parse(prior);throw e}
 }
 throw Error('操作不支援')
}
function similar41(){
 const extra=['均線轉強','靠近前高','跌時抗跌','穩步上行']
 const goals=['最常賺','跌得最少','累積賺最多']
 function features(I,t,m){
 const curve=Array.from({length:61},(_,i)=>100*(I[t-60+i]/I[t-60]-1))
 let variance=0,peak=0,dd=0
 for(let j=t-19;j<=t;j++)variance+=(100*(I[j]/I[j-1]-1))**2
 for(let j=t-59;j<=t;j++){peak=Math.max(peak,I[j]);dd=Math.max(dd,100*(1-I[j]/peak))}
 const gap=100*(I[t]/m.ma60-1),vol=Math.sqrt(variance/20),rise=curve[60]
 const phase=m.change<=0?(gap>0?'高位整理':'走勢偏弱'):gap<=0?'低位反彈':m.prev<=m.old?'重新站穩':m.change>=8?'短線急漲':m.wide<50?'少數撐盤':dd>=6?'震盪走高':'平穩走高'
 return {date:m.date,kind:m.kind,wide:m.wide,change:m.change,curve,gap,vol,rise,dd,phase}
 }
 function dist(a,b){
 let shape=0
 for(let j=5;j<=60;j+=5)shape+=((a.curve[j]-b.curve[j])/6)**2/12
 return Math.sqrt(.4*shape+.2*((a.wide-b.wide)/20)**2+.2*((a.gap-b.gap)/5)**2+.2*((a.vol-b.vol)/.7)**2)
 }
 function nearest(data,at,n){
 const ref=data[at]
 return data.slice(0,at).filter(b=>b.end&&b.end<=ref.date).map(b=>({b,d:dist(ref,b)})).sort((x,y)=>x.d-y.d||y.b.date-x.b.date).slice(0,n)
 }
 const compound=rs=>100*(rs.reduce((a,r)=>a*(1+r/100),1)-1)
 function summary(paths){
 let high=1,nav=1,dd=0,n=0,w=0,paid=0,hit=0,good=0,ex=1
 const byId=new Map(),runs=[],idx=[],stress=[]
 for(const [p,b] of paths){
 for(const v of p.values){high=Math.max(high,nav*v);dd=Math.max(dd,100*(1-nav*v/high))}
 nav*=1+p.ret/100;hit+=+(p.ret>b.idx);good+=+(p.ret>0);runs.push(p.ret);idx.push(b.idx);stress.push(p.stress)
 let invested=0
 for(const r of p.rows){n++;w+=+(r.net>0);invested+=r.paid;byId.set(r.id,(byId.get(r.id)||0)+r.net)}
 paid+=invested;ex*=1+b.idx/100*invested/1e6
 }
 const top=[...byId].filter(t=>t[1]>0).sort((a,b)=>b[1]-a[1]).slice(0,3).map(t=>t[0])
 const noTop=compound(paths.map(([p])=>p.rows.filter(r=>!top.includes(r.id)).reduce((a,r)=>a+r.net,0)/1e4))
 const rest=runs.map((r,i)=>[r,idx[i]]).sort((a,b)=>b[0]-a[0]).slice(3)
 return {months:runs.length,n,w,win:n?100*w/n:null,used:runs.length?paid/1e4/runs.length:0,dd,ret:100*(nav-1),idx:compound(idx),stress:compound(stress),hit,good,ex:100*(ex-1),top,noTop,less:rest.length?compound(rest.map(t=>t[0])):null,lessIdx:rest.length?compound(rest.map(t=>t[1])):null}
 }
 function rank(hits,rules,goal){
 const ordered=hits.map(x=>x.b).sort((a,b)=>a.date-b.date)
 const key=['win','dd','ret'][goal]
 return rules.map((name,k)=>{
 const s=summary(ordered.map(b=>[b.paths[k],b]))
 return {...s,k,name,ok:s.months>=6&&s.n>=30&&s.used>=25}
 }).sort((a,b)=>+b.ok-+a.ok||(goal===1?a.dd-b.dd:b[key]-a[key])||a.k-b.k)
 }
 return {extra,goals,features,dist,nearest,summary,rank,compound}
}

function regimeLab40(D,I,db,labelAt){
 const types=['剛轉強','一起漲','少數領漲','漲後休息','跌後反彈','偏弱'],rules=['成交最熱','漲得穩','強股回檔','突破新高','量縮守穩','跌深反彈','中期強勢','量增價漲']
 const sum=a=>a.reduce((v,w)=>v+w,0),pct=(a,b)=>100*(a/b-1),month=d=>Math.floor(d/100)
 const mean=(a,t,n)=>{let v=0;for(let i=t-n+1;i<=t;i++)v+=a[i];return v/n}
 const memo=new Map(),blocks=new Map()
 function state(t,full=false){
 if(memo.has(t)&&!full)return memo.get(t)
 const amount=[],ma20=mean(I,t,20),ma60=mean(I,t,60),old=mean(I,t-20,60)
 let above=0,count=0
 for(const [id,a] of db){
 if(!/^[1-9]\d{3}$/.test(id))continue
 const c=a.c,v=a.volume
 if(!(c[t]>0&&v[t]>0&&a.f[t]>0))continue
 let avg=0,turn=0,sq=0,vol=0,last=0,high=0,valid=true
 for(let j=t;j>t-20;j--){
 if(!(c[j]>0&&v[j]>0&&a.f[j]>0)){valid=false;break}
 avg+=c[j]/20;turn+=v[j]*c[j]*a.f[j];vol+=v[j]
 if(j>t-5)last+=v[j]
 }
 if(!valid)continue
 count++;if(c[t]>avg)above++
 if(!full||c[t]*a.f[t]<10)continue
 for(let j=t;j>t-60;j--){
 if(!(v[j]>0&&v[j-1]>0&&c[j-1]>0)){valid=false;break}
 sq+=(c[j]/c[j-1]-1)**2
 high=Math.max(high,a.h[j-1])
 }
 if(!valid)continue
 let down=0,upDays=0
 for(let j=t-19;j<=t;j++){if(I[j]<I[j-1])down+=pct(c[j],c[j-1])-pct(I[j],I[j-1]);if(c[j]>c[j-1])upDays++}
 const short=mean(c,t,5),cross=short>avg&&mean(c,t-5,5)<=mean(c,t-5,20)
 amount.push({down,upDays,cross,id,turn,vol:4*last/vol,v1:v[t]*19/(vol-v[t]),risk:100*Math.sqrt(sq/60),r5:pct(c[t],c[t-5]),r20:pct(c[t],c[t-20]),r55:pct(c[t-5],c[t-60]),newHi:pct(c[t],high),trend:c[t]>=avg,px:c[t]*a.f[t]})
 }
 if(!count)throw Error('這段資料缺少可用的股票。')
 const wide=100*above/count,change=pct(I[t],I[t-20]),up=I[t]>ma60
 const kind=up?(change<=0?3:I[t-20]<=old?0:wide>=50?1:2):change>0?4:5
 const meta={date:D[t],kind,wide,count,above,change,price:I[t],ma20,ma60,old,prev:I[t-20]}
 memo.set(t,meta)
 if(!full)return meta
 const pool=amount.sort((x,y)=>y.turn-x.turn||x.id.localeCompare(y.id)).slice(0,400)
 const top=(f,g)=>pool.filter(f).sort((x,y)=>g(y)-g(x)||y.turn-x.turn||x.id.localeCompare(y.id)).slice(0,10)
 const sets=[pool.slice(0,10),top(x=>x.r20>0,x=>-x.risk),top(x=>x.r55>0&&x.r5<0&&x.trend,x=>x.r55),top(x=>x.newHi>0,x=>x.turn),top(x=>x.r20>0&&x.trend&&x.vol<1,x=>-x.vol),top(x=>x.r5<0,x=>-x.r5),top(x=>x.r55>0,x=>x.r55),top(x=>x.r5>0&&x.v1>=1.5,x=>x.turn),top(x=>x.cross&&x.trend,x=>x.turn),top(x=>x.newHi<=0&&x.newHi>=-5&&x.vol<1,x=>x.newHi),top(x=>x.r20>0&&x.down>0,x=>x.down),top(x=>x.r20>0&&x.upDays>=12,x=>x.upDays)]
 return {meta,sets}
 }
 const fees=(v,n,sell=false,k=1)=>{
 const odd=v*(n%1000)/n,part=x=>x>0?Math.max(20,x*.001425*.6125):0
 return k*(part(odd)+part(v-odd)+.0005*v+.001*odd)+(sell?.003*v:0)
 }
 function trial(t,e,list,k){
 const rows=[],values=Array(e-t).fill(1e6),start=D[t+1]
 let skipped=0,uncertain=0
 for(const x of list){
 const a=db.get(x.id),j=t+1
 const qty=100*Math.floor(1e5/(x.px*1.03)/100)
 const f=a.f[j],p=a.o[j]*f,gross=p*qty,paid=gross+fees(gross,qty,false,k)
 if(!qty||!(p>0&&paid<=1e5&&Math.abs(a.o[j]/a.c[t]-1)<(start<20150601?.065:.095))){skipped++;continue}
 let v=gross,miss=0,mark=0
 for(let i=j;i<=e;i++){
 if(a.c[i]>0&&a.volume[i]>0){v=qty*f*a.c[i];miss=0}else if(++miss>=20)v=0
 mark=v-fees(v,qty,true,k)-paid;values[i-j]+=mark
 }
 const flag=miss>0||!(a.c[e-1]>0)||Math.abs(a.c[e]/a.c[e-1]-1)>=(D[e]<20150601?.065:.095)
 if(flag)uncertain++
 rows.push({id:x.id,qty,paid,net:mark,flag,signal:D[t],buy:start,date:D[e]})
 }
 return {rows,values:values.map(v=>v/1e6),ret:pct(values.at(-1),1e6),skipped,uncertain}
 }
 function block(t,e){
 if(blocks.has(t))return blocks.get(t)
 const {meta,sets}=state(t,true)
 const b={...meta,lists:sets.map(a=>a.map(t=>t.id)),end:D[e],start:D[t+1],idx:pct(I[e],I[t]),paths:sets.map(s=>({...trial(t,e,s,1),stress:trial(t,e,s,2).ret}))}
 blocks.set(t,b);return b
 }
 function stats(arr,k){
 let nav=1,peak=1,dd=0,stress=1,idx=1,n=0,w=0,hit=0,miss=0,uncertain=0,paid=0,exposed=1
 const net=new Map(),returns=[],line=[]
 for(const b of arr){
 const z=b.paths[k],cash=nav
 for(const r of z.values){const v=cash*r;peak=Math.max(peak,v);dd=Math.max(dd,100*(1-v/peak))}
 nav*=1+z.ret/100;stress*=1+z.stress/100;idx*=1+b.idx/100
 if(z.ret>b.idx)hit++;miss+=z.skipped;uncertain+=z.uncertain
 let cost=0
 for(const x of z.rows){n++;w+=+(x.net>0);cost+=x.paid;net.set(x.id,(net.get(x.id)||0)+x.net)}
 paid+=cost;exposed*=1+cost/1e6*b.idx/100
 returns.push(z.ret);line.push({date:b.date,end:b.end,ret:z.ret,idx:b.idx,n:z.rows.length,nav:pct(nav,1)})
 }
 const ranked=[...net].filter(t=>t[1]>0).sort((a,b)=>b[1]-a[1]),top=ranked.slice(0,3),g=sum(ranked.map(x=>x[1]))
 const less=returns.slice().sort((a,b)=>b-a).slice(3).reduce((v,r)=>v*(1+r/100),1)
 return {k,name:rules[k],months:arr.length,n,w,win:n?100*w/n:null,hit,good:returns.filter(x=>x>0).length,dd,ret:pct(nav,1),stress:pct(stress,1),idx:pct(idx,1),exposed:pct(exposed,1),used:arr.length?paid/1e4/arr.length:0,miss,uncertain,top:top.map(x=>x[0]),share:g?100*sum(top.map(x=>x[1]))/g:0,without:returns.length>3?pct(less,1):null,line}
 }
 const all=a=>rules.map((_,k)=>stats(a,k))
 function evaluate({asof,full=false,closed=false}={}){
 const T=asof?D.findLastIndex(d=>d<=asof):D.length-1
 if(T<79)throw Error('至少需要 80 天的日線。請在「資料設定」選完整歷史。')
 const ends=[]
 for(let i=79;i<T;i++)if(month(D[i])!==month(D[i+1]))ends.push(i)
 if(closed)ends.push(T)
 const list=ends.slice(1).map((e,i)=>block(ends[i],e)),{meta,sets}=state(T,true)
 const split=(arr)=>[arr,arr.filter(z=>z.end<20230101),arr.filter(z=>z.start>=20230101)].map(all)
 const groups=types.map((title,kind)=>{
 const a=list.filter(t=>t.kind===kind)
 return {title,kind,stats:split(a),days:a.map(z=>z.date),example:a.at(-1)?.date}
 })
 const watch=sets.slice(0,8).map(set=>set.map(x=>({...x,name:labelAt(x.id,T)})))
 const spark=t=>I.slice(Math.max(0,t-59),t+1)
 for(const g of groups){const j=g.example?D.indexOf(g.example):-1;g.spark=j<0?[]:spark(j)}
 const sim=similar41(),snap=(m,lists)=>({...sim.features(I,D.indexOf(m.date),m),lists})
 const seq=list.map(b=>({...snap(b,b.lists),end:b.end,idx:b.idx,paths:b.paths.map(p=>({...p,rows:p.rows.map(({id,paid,net,flag})=>({id,paid,net,flag}))}))}))
 if(ends.length&&!closed){const x=state(ends.at(-1),true);seq.push(snap(x.meta,x.sets.map(a=>a.map(t=>t.id))))}
 seq.push(snap(meta,sets.map(a=>a.map(t=>t.id))))
 return {seq,types,rules,first:D[0],last:D[T],begin:list[0]?.date,through:list.at(-1)?.end,total:list.length,meta,watch,groups,spark:spark(T),timeline:list.map(t=>[t.date,t.kind,t.idx]),...(full?{blocks:list}:{})}
 }
 return {evaluate,stats}
}

function shapeLab42(D,I,db,labelAt){
 const names=['箱頂突破','突破回踩','沿線慢漲','放量起漲','底部翻揚','第二波漲','跌回再上']
 const markets=['全部行情','重新站穩','平穩走高','震盪走高','短線急漲','少數撐盤','高位整理','低位反彈','走勢偏弱']
 const options=[]
 for(const r of ['成交大','起伏小'])for(const e of ['隔天買','再漲才買','回踩才買'])for(const z of ['持有 5 天','持有 20 天','跌破均線','移動停利'])options.push([r,e,z])
 const N=D.length,split=D.findIndex(x=>x>=20230101)
 const MA=(a,t,n)=>{let s=0;for(let i=t-n+1;i<=t;i++)s+=a[i];return s/n}
 const phase=new Uint8Array(N),above=new Uint16Array(N),total=new Uint16Array(N),groups=names.map(()=>[]),count=names.map(()=>0)
 const ratio=(x,y)=>(x/y-1)*100
 let scanned=false
 function scan(){
 if(scanned)return
 for(const [id,a] of db){
 if(!/^[1-9]\d{3}$/.test(id))continue
 const unpack=z=>{const raw=z.rawCents;if(!raw)return z;const r=new Float64Array(N);for(let i=0;i<N;i++)r[i]=raw[i]/(100*a.f[i]);return r}
 const c=unpack(a.c),h=unpack(a.h),l=unpack(a.l)
 const means=new Float64Array(N),{volume:v,f}=a,last=names.map(()=>-99)
 let run=0,avg=0,amount=0,vol=0,level=0,br=-100,breakTop=0,lost=false
 for(let t=0;t<N;t++){
 if(!(c[t]>0&&v[t]>0&&f[t]>0&&h[t]>0&&l[t]>0)){run=0;avg=amount=vol=0;br=-100;continue}
 run++;avg+=c[t];amount+=c[t]*v[t]*f[t];vol+=v[t]
 if(run>20){avg-=c[t-20];amount-=c[t-20]*v[t-20]*f[t-20];vol-=v[t-20]}
 if(run<20)continue
 means[t]=avg/20
 if(t>=79){total[t]++;if(c[t]>avg/20+1e-9)above[t]++}
 if(run<61)continue
 const x=c[t],pr=c[t-1],ma=avg/20
 let high=0,low=Infinity
 for(let j=t-20;j<t;j++){high=Math.max(high,h[j]);low=Math.min(low,l[j])}
 const oldWall=level,breach=x>high
 const age=t-br,back=age>=2&&age<=10&&!lost&&l[t]<=level*1.02&&x>=level&&x>pr&&x<breakTop*1.02
 const again=age>=2&&age<=10&&lost&&pr<level&&x>level&&x>pr
 if(age<=10){if(x<level)lost=true;breakTop=Math.max(breakTop,x)}
 if(breach){br=t;level=high;lost=false;breakTop=x}
 if(t<79||x*f[t]<10||amount<4e8||x<ma||x<=pr)continue
 const vr=19*v[t]/(vol-v[t]),r20=ratio(x,c[t-20]),r5=ratio(x,c[t-5])
 const box=breach&&high/low<=1.18
 const pop=vr>=2&&x/pr>=1.03&&pr/c[t-20]<=1.08
 const base=c[t-10]/c[t-60]<=.85&&pr<=means[t-1]&&x>ma
 const maybeWave=c[t-10]/c[t-40]>=1.15&&pr/c[t-10]<=.97
 if(!box&&!pop&&!base&&!back&&!again&&!maybeWave&&r20<5)continue
 let rises=0,on=0,sq=0,top5=0
 for(let j=t-19;j<=t;j++){
 sq+=(100*(c[j]/c[j-1]-1))**2;rises+=+(c[j]>c[j-1])
 if(j>=t-9)on+=+(c[j]>=means[j])
 if(j>=t-5)top5=Math.max(top5,h[j-1])
 }
 const risk=Math.sqrt(sq/20)
 const drift=r20>=5&&rises>=12&&on>=9&&risk<=2.5&&ma>means[t-10]
 const wave=c[t-10]/c[t-40]>=1.15&&pr/c[t-10]<=.97&&x>top5
 const flags=[box,back,drift,pop,base,wave,again]
 for(let k=0;k<7;k++)if(flags[k]){
 count[k]++
 if(t-last[k]<10)continue
 last[k]=t
 groups[k].push({id,t,wall:k===3?(breach?high:l[t]):oldWall,breakout:k!==3||breach,amt:amount/20,risk,vr,r20,r5,gap:ratio(x,ma),width:ratio(high,low),pos:h[t]>l[t]?100*(x-l[t])/(h[t]-l[t]):50})
 }
 }
 }
 for(let t=79;t<N;t++){
 const strong=I[t]>MA(I,t,60),chg=ratio(I[t],I[t-20])
 let peak=0,dd=0
 for(let i=t-59;i<=t;i++){peak=Math.max(peak,I[i]);dd=Math.max(dd,100*(1-I[i]/peak))}
 phase[t]=!strong?(chg>0?7:8):chg<=0?6:I[t-20]<=MA(I,t-20,60)?1:chg>=8?4:2*above[t]<total[t]?5:dd>=6?3:2
 }
 for(const a of groups)a.sort((u,v)=>u.t-v.t||u.id.localeCompare(v.id))
 scanned=true
 }
 function intro(){
 scan()
 return {names,markets,options,first:D[79],last:D[N-1],phase:phase[N-1],count,unique:groups.map(g=>g.length)}
 }
 const fee=(v,k)=>v>0?k*(Math.max(20,v*.001425*.6125)+v*.0005):0
 const net=(v,k)=>v*.997-fee(v,k)
 const openOK=(a,t)=>a.o[t]>0&&a.c[t-1]>0&&a.f[t]>0&&Math.abs(a.o[t]/a.c[t-1]-1)<(D[t]<20150601?.065:.095)
 let cache=null
 function context(k,m,era){
 scan()
 if(cache&&cache.key===[k,m,era].join())return cache
 const start=era===2?split:79,end=era===1?split-1:N-1
 const events=groups[k].filter(q=>q.t>=start&&q.t<=end&&(!m||phase[q.t]===m))
 const orders=[[],[],[]],pending=[0,0,0]
 for(const q of events){
 const a=db.get(q.id),t=q.t
 for(let e=0;e<3;e++){
 let j=t
 if(e===1){
 if(j+1>end||!(a.c[j+1]>a.h[t]&&a.volume[j+1]>0))continue
 j++
 }
 if(e===2){
 j++
 while(j<=Math.min(t+3,end)&&!(a.l[j]>0&&a.l[j]<=a.c[t]&&a.c[j]>=a.c[t]&&a.volume[j]>0))j++
 if(j>Math.min(t+3,end))continue
 }
 if(j>=end){pending[e]++;continue}
 orders[e].push({q,j})
 }
 }
 const sorted=Array.from({length:6},(_,u)=>orders[u%3].slice().sort((x,y)=>x.j-y.j||(u>=3?x.q.risk-y.q.risk:0)||y.q.amt-x.q.amt||x.q.id.localeCompare(y.q.id)))
 return cache={key:[k,m,era].join(),start,end,events,sorted,pending}
 }
 function simulate(ctx,rule,cost=1,omit=new Set(),detail=false){
 const {start,end,sorted}=ctx,orders=sorted[Math.floor(rule/4)],z=rule%4
 let cash=1e6,peak=cash,dd=0,used=0,skip=0,blocked=0,delay=0,ix=0,active=[],ex=1,prevUse=0,peakIdx=I[start],idxDD=0,minCash=cash,trace=[],maxHeld=0
 const trades=[],months=new Set(),profit=new Map(),returns=new Map()
 let year=0,month=0,prior=1e6,annual=[],yrStart=1e6,yrIdx=I[start],nav=1e6
 for(let t=start+1;t<=end;t++){
 const y=Math.floor(D[t]/10000),mo=Math.floor(D[t]/100)
 if(year&&year!==y){annual.push([year,ratio(nav,yrStart),ratio(I[t-1],yrIdx)]);yrStart=nav;yrIdx=I[t-1]}
 year=y
 if(month&&month!==mo){returns.set(month,ratio(nav,prior));prior=nav}
 month=mo
 peakIdx=Math.max(peakIdx,I[t]);idxDD=Math.max(idxDD,100*(1-I[t]/peakIdx))
 ex*=1+prevUse*(I[t]/I[t-1]-1)
 let proceeds=0
 const held=new Set(active.map(p=>p.id))
 for(const p of active){
 const a=db.get(p.id)
 if(!p.reason)continue
 if(!openOK(a,t)){delay++;continue}
 p.exit=t;p.exitValue=a.o[t]*p.mult;p.net=net(p.exitValue,cost)-p.paid;p.ret=100*p.net/p.paid
 proceeds+=p.net+p.paid;trades.push(p);months.add(Math.floor(D[p.buy]/100));profit.set(p.id,(profit.get(p.id)||0)+p.net)
 }
 active=active.filter(p=>!p.exit)
 while(ix<orders.length&&orders[ix].j===t-1){
 const {q,j}=orders[ix++],id=q.id,a=db.get(id)
 if(omit.has(id))continue
 if(held.has(id)||held.size>=5){blocked++;continue}
 const qty=1000*Math.floor(2e5/(a.c[j]*a.f[j]*1.03)/1000),mult=a.f[t]*qty
 const gross=mult*a.o[t],paid=gross+fee(gross,cost)
 if(!qty||!openOK(a,t)||paid>2e5||paid>cash){skip++;continue}
 cash-=paid;held.add(id)
 active.push({id,q,j,buy:t,qty,mult,paid,gross,high:gross,mark:gross,missing:0,reason:'',exit:0})
 }
 cash+=proceeds
 minCash=Math.min(minCash,cash);maxHeld=Math.max(maxHeld,active.length)
 let value=0
 for(const p of active){
 const a=db.get(p.id)
 if(a.c[t]>0&&a.volume[t]>0){p.mark=a.c[t]*p.mult;p.missing=0}else if(++p.missing>=20)p.mark=0
 p.high=Math.max(p.high,p.mark);value+=net(p.mark,cost)
 if(p.reason)continue
 const heldDays=t-p.buy+1
 if(heldDays>=(z===0?5:20))p.reason='到期'
 else if(!p.missing&&z===2&&a.c[t]<MA(a.c,t,10))p.reason='跌破 10 日平均'
 else if(!p.missing&&z===3){
 if(p.mark<=p.gross*.95)p.reason='停損'
 else if(p.high>=p.gross*1.10&&p.mark<=p.high*.95)p.reason='高點回落'
 }
 if(p.reason)p.trigger=t
 }
 nav=cash+value;peak=Math.max(peak,nav);dd=Math.max(dd,100*(1-nav/peak));prevUse=nav?value/nav:0;used+=prevUse
 if(detail)trace.push([D[t],cash,nav,active.length,I[t]/I[start]*1e6])
 }
 if(year){annual.push([year,ratio(nav,yrStart),ratio(I[end],yrIdx)]);returns.set(month,ratio(nav,prior))}
 const n=trades.length,w=trades.filter(x=>x.net>0).length
 const plus=trades.reduce((s,p)=>s+Math.max(0,p.net),0),loss=trades.reduce((s,p)=>s+Math.max(0,-p.net),0)
 const top=[...profit].filter(x=>x[1]>0).sort((a,b)=>b[1]-a[1]).slice(0,3).map(a=>a[0])
 const left=[...returns].sort((a,b)=>b[1]-a[1]).slice(3)
 const result={rule,n,w,win:n?100*w/n:null,dd,ret:ratio(nav,1e6),pf:loss?plus/loss:null,open:active.length,used:100*used/(end-start||1),idx:ratio(I[end],I[start]),idxDD,ex:100*(ex-1),months:months.size,skip,blocked,delay,top,less:100*(left.reduce((v,r)=>v*(1+r[1]/100),1)-1),minCash,maxHeld}
 return {result,trades,active,trace,annual}
 }
 function assess(k,m,era){
 const ctx=context(k,m,era),rows=options.map((_,i)=>simulate(ctx,i).result)
 const gate=Math.max(2,...rows.map(x=>x.used*.5))
 for(const t of rows)t.ok=t.n>=40&&t.months>=12&&t.used>=gate
 const leaders=['win','dd','ret'].map(f=>rows.filter(x=>x.ok).sort((a,b)=>(f==='dd'?a.dd-b.dd:b[f]-a[f])||b.ret-a.ret||a.rule-b.rule)[0]?.rule??-1)
 return {k,m,era,gate,leaders,rows,signals:ctx.events.length,from:D[ctx.start],to:D[ctx.end]}
 }
 function card(p){
 const a=db.get(p.id),b=p.q.t,i=b-40
 const series=Array.from({length:p.exit-i+1},(_,j)=>a.c[i+j]>0?ratio(a.c[i+j],a.c[b]):null)
 return {id:p.id,name:labelAt(p.id,b),signal:D[b],buy:D[p.buy],sell:D[p.exit],confirm:D[p.j],trigger:D[p.trigger],reason:p.reason,price:p.gross/p.qty,endPrice:p.exitValue/p.qty,qty:p.qty,net:p.net,ret:p.ret,market:phase[b],vr:p.q.vr,r20:p.q.r20,series,b:p.buy-i,s:p.exit-i,bo:ratio(a.o[p.buy],a.c[b]),so:ratio(a.o[p.exit],a.c[b])}
 }
 function explain(k,m,era,rule,raw=false){
 const ctx=context(k,m,era),all=simulate(ctx,rule,1,new Set(),raw),t=all.result
 const wins=all.trades.filter(p=>p.net>0),losses=all.trades.filter(p=>p.net<0)
 const med=a=>a.length?a.slice().sort((a,b)=>a-b)[Math.floor(a.length/2)]:null
 const stats=['vr','r20','risk','gap','pos','width'].map(f=>[wins,losses].map(g=>med(g.map(x=>x.q[f]))))
 const samples=[wins,losses].map(a=>{
 if(!a.length)return []
 const mid=a.slice().sort((p,q)=>p.ret-q.ret)[Math.floor(a.length/2)]
 return [mid,...a.filter(p=>p!==mid).slice(-3).reverse()].map(card)
 })
 const result={rule,stats,samples,losses:losses.length,stress:simulate(ctx,rule,2).result.ret,remove:simulate(ctx,rule,1,new Set(t.top)).result.ret}
 return raw?{...result,...all}:result
 }
 function query({k=0,m=0,era=0,rule=-1}={}){
 const head=intro()
 if(rule>=0)return explain(k,m,era,rule)
 const cell=assess(k,m,era),details={}
 for(const r of new Set(cell.leaders))if(r>=0)details[r]=explain(k,m,era,r)
 let prior=null
 if(era===2){
 prior=assess(k,m,1).leaders
 for(const r of prior)if(r>=0&&!details[r])details[r]=explain(k,m,era,r)
 }
 return {head,cell,details,prior}
 }
 return {scan,phase,groups,options,intro,context,simulate,assess,explain,query}
}

function cases43(D,db,lab,mini,labelAt,raw=null){
 const head=lab.intro(),shapeKeys=[1,3,6],fields=['成交量是平常幾倍','前 20 天漲跌','每天起伏','收在當天哪裡','離 20 天均價','前 5 天漲跌','隔天約 9:05','隔天約 9:15','尾盤 30 分鐘漲跌','尾盤占全天成交量','收盤比量加權均價高','隔天前 15 分鐘漲跌','早盤量是平常幾倍']
 const keys=['vr','r20','risk','pos','gap','r5','p5','p15','late','lateVol','closeAvg','am','early']
 const pct=(x,y)=>100*(x/y-1)
 const median=a=>{const b=a.filter(Number.isFinite).sort((x,y)=>x-y);return b.length?(b[(b.length-1)>>1]+b[b.length>>1])/2:null}
 const all=[]
 function rows(k){
 if(all[k])return all[k]
 return all[k]=lab.groups[shapeKeys[k]].map(q=>{
 const {id,t}=q,a=db.get(id),c=a.c,at=c[t],g=lab.phase[t]
 const x={...q,g,day:D[t],type:3,when:null,max:null,ret:null,wallPct:pct(q.wall,at)}
 if(t+20>=D.length)return x
 let max=-Infinity,when=0,hit=0,fail=0
 for(let i=1;i<=20;i++){
 if(!(c[t+i]>0&&a.volume[t+i]>0)){x.type=4;return x}
 const r=pct(c[t+i],at)
 if(r>=20-1e-8&&!hit)hit=i
 if(i<=5&&c[t+i]<q.wall&&!fail)fail=i
 if(r>max){max=r;when=i}
 }
 x.type=fail&&(!hit||fail<hit)?1:hit?0:2
 x.when=x.type===0?hit:x.type===1?fail:when;x.ret=pct(c[t+20],at);x.max=max
 const v=D[t]>=20230523?mini.get(+id*10000+t+1):null
 x.p5=v?.[0]>0?pct(v[0]/a.f[t+1],at):null
 x.p15=v?.[1]>0?pct(v[1]/a.f[t+1],at):null
 for(const key of keys.slice(8))x[key]=q.micro?.[key]??null
 return x
 })
 }
 function curve(q){const v=db.get(q.id).c;return Array.from({length:41},(_,i)=>pct(v[q.t-20+i],v[q.t]))}
 function card(q){
 const a=db.get(q.id),f=a.f[q.t],t=q.t
 const s={id:q.id,name:labelAt(q.id,t),day:q.day,to:D[t+20],type:q.type,hit:D[t+q.when],when:q.when,price:f*a.c[t],support:q.wall*f,wallPct:q.wallPct,breakout:q.breakout,ret:q.ret,max:q.max,curve:curve(q),factors:keys.map(k=>q[k]??null),g:q.g}
 if(raw&&q.micro){
 s.tapes=[t,t+1].map(j=>{const x=raw.info(q.id,j,true);return {date:D[j],bars:x.bars,line:x.line.map(([m,p])=>[m,pct(p/a.f[j],a.c[t])])}})
 }
 return s
 }
 function get({k=0,m=0,era=1}={}){
 const from=[0,20230523,20250101][era],set=rows(k).filter(q=>(!m||m===q.g)&&q.day>=from)
 const counts=Array.from({length:5},(_,i)=>set.filter(q=>q.type===i).length),complete=counts[0]+counts[1]+counts[2]
 const side=[0,1].map(i=>set.filter(q=>q.type===i))
 const stats=keys.map(key=>side.map(b=>{const a=b.map(q=>q[key]).filter(Number.isFinite);return [median(a),a.length]}))
 const recent=side.map(a=>a.slice().reverse())
 const pairs=[],chosen=new Set()
 // Pick recent positive anchors, then nearest failed pre-signal path under the same market class.
 for(const q of recent[0]){
 if(chosen.has(q.id)||era&&(!Number.isFinite(q.p5)||!Number.isFinite(q.p15)))continue
 const v=curve(q)
 let other,minimum=Infinity
 for(const z of recent[1]){
 if(z.g!==q.g||q.id===z.id||chosen.has(z.id)||era&&(!Number.isFinite(z.p5)||!Number.isFinite(z.p15)))continue
 let dist=0,c=db.get(z.id).c
 for(let i=0;i<20;i++)dist+=(pct(c[z.t-20+i],c[z.t])-v[i])**2
 if(dist<minimum){minimum=dist;other=z}
 }
 if(!other)continue
 pairs.push([card(q),card(other)]);chosen.add(q.id);chosen.add(other.id)
 if(pairs.length>=4)break
 }
 return {k,m,era,from:Math.max(from,D[79]),last:D.at(-1),names:shapeKeys.map(i=>head.names[i]),markets:head.markets,fields,counts,complete,stats,pairs}
 }
 return {get,rows,fields,keys,median}
}

function decorate43(data,D,db){
 for(const pair of data.pairs)for(const p of pair){
 const t=D.indexOf(p.day),a=db.get(p.id),v=a.volume
 let mean=0
 for(let j=t-19;j<t;j++)mean+=v[j]/19
 points44(p,D,a,t);p.vol=Array.from({length:41},(_,i)=>v[t-20+i]/mean)
 const fee=v=>Math.max(20,v*.001425*.6125)+v*.0005
 const buyEstimate=(j,px)=>{
 const prev=a.c[j-1]*a.f[j-1],qty=Math.floor(200/(prev*1.03))*1000
 if(!(px>0&&qty&&Math.abs(px/a.c[j-1]-1)<(D[j]<20150601?.065:.095)))return null
 const mult=qty*a.f[j],paid=px*mult+fee(px*mult),gross=a.c[t+20]*mult
 if(paid>2e5)return null
 return {net:gross*.997-fee(gross)-paid,qty,date:D[j],price:px*a.f[j]}
 }
 let j=t+1
 while(j<=t+3&&!(a.l[j]>0&&a.l[j]<=a.c[t]&&a.c[j]>=a.c[t]))j++
 p.practice=[buyEstimate(t+1,a.o[t+1]),p.factors[7]!=null?buyEstimate(t+1,a.c[t]*(1+p.factors[7]/100)):null,j<=t+3?buyEstimate(j+1,a.o[j+1]):null]
 p.next=D[t+1];p.open=(a.o[t+1]/a.c[t]-1)*100
 }
 return data
}

function points44(p,D,a,t){
 const base=a.c[t],u=t+1,f=a.f[u]
 function point(d,adj){
 const j=t+d
 if(!Number.isFinite(adj)||adj<=0||!a.volume[j]||!(a.f[j]>0&&a.c[j-1]>0))return null
 return {date:D[j],v:adj*f,px:adj*a.f[j],valid:Math.abs(adj/a.c[j-1]-1)<(D[j]<20150601?.065:.095)}
 }
 const three=[point(1,a.o[u]),...[6,7].map(k=>p.factors[k]==null?null:point(1,base*(1+p.factors[k]/100)))]
 const sales=Array.from({length:20},(_,i)=>point(i+2,a.o[t+2+i]))
 p.plot={three,sales,base:base*f}
}

onmessage=async e=>{
 const {id,route,p}=e.data
 if(busy)return postMessage({id,error:'處理中，請稍後再試'})
 busy=true
 try{const go=()=>api(route,p);const value=['live','paper','restore'].includes(route)&&navigator.locks?await navigator.locks.request('twbox-paper',go):await go();postMessage({id,value})}
 catch(e){postMessage({id,error:e.message||'載入未完成'})}
 finally{busy=false}
}
