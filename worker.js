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
 if(route==='monthly50'){
 const pair=await unlock();ok(pair,'請先開通')
 const b=await decrypt(pair.aes,un64('UkHUjuHwmOxhNx_PdXn5XdBXQnVaPXlcQZTOZKfsLjYGrkQNP9tQRlk7zWW_AZRImUdT3bCrTh0aK1wCK0d17bjPtwlqKl963xYkO0liL8vLOQqG1otiKZLEowNOq4E_iNPZKwMZtcS5lx9RLoZHqMtejEgKJHk0yJiUF3oUY6pFfv1vRWG-RcGEHc_h0qNNNhvqtHNVtQSDgBGZQdax_5LBupgDNuHqHsSw0HgYcMUTnRhYrQzKOXVnXdjK6un3S6SBG_tJE6gzJGRNUcNuPKPZo9VEKsMPn-Z2QOnE3W79SzykO-QC5EMkzIjqITaKhruLwcnUloIgsYq5MdL-4wFIwvsd2TC0kM2YXCOXTzpjx9L-u_Wkw0gQtcYI75-pTK6AFzNnwyc8eyFRiG1DB3_kzT-ZHo6hdemzZQtQ_d2bV1HFZFdyLn3XomPuwMW4XQ2u7ydK7b_QtehL4YFM62pPF8oGD_x29A2itpfwa0KHPqTQ_Y0auwVULs_MakrS1zs9y-PUfvnbECI4Zfy3a8-gM8UYtdY2A4kli2GvxX03pTPhItNBjiCe_UUpdFonT6Dg0mg96OZZaf3pj6Jb2lTyRyeRfuLWFO-dhUO9RE3ij0C0GLAB4uZV2uCvDCaUcs5P0spOxwgHv3a8Vcj8B9lt-LhdiL_klE4KIxhwCixvfF7Qe97yT00OLhIRwOOdiQVnsUJ0qyf63qgYZPpD_WQ-8yR3GwgGYbFKuNKUpb-YLab2iyw7hW3OZAtFe3EAzgH31xE0CdwLA8jV2xBxBwwVQuZX8fwpgknwbj7BhUFySsWed8C43S_1Ly_QI-T5jiJTAIlUOhjgf6RfY5W-SQMnV2pwQmw_SOAaJP-qHetkoZhvWgBFHTzrt94QkV-6OsL0P46nmyBbKuRkadSpUw6jlY5uJVCS8oKrXL7GAwe2d-_RHJV2i8jEmxbFtQRTrrVvRkXcW0djooeRLnyelOWe9obuaoy3cnYCDWx_nsCxCHyrt4LS6tqbU4ODv8a0BQozWE054frOJ3-gHQFhx1CsVUUBdHBFmBbneGuaFSqELcbJq7mdHeN1gwQjKYWisdSOk-a0MrsQRe3Wi0VyGbaVivOtUX-r-Lfn3NmsF0y4ADabs46iTvbc_dGwZO4gVoReHFwRF9_68F4YlzczV5U3lI5jQabqKflLfQWvdTceKvqn2Z3XYtbc7WGwRBGuQcLD0O3gmOsfmreCtIYv1jjdizqtyaMr8m9V2bigZGqx9LMxLW2Uov1VDWielCR8CQYELntqMPEWnG2tzrr6tSsLK-strGinFzB_H52sz4i7rrp7XelEOv-q9kAhhDCLe2xn6PE4oyXGJudJkPvc-0F2_UOYKYacumveLhd5eCfKyNFNlJNXUlqeZLoGbKSHtJ6u8OORL4jDCHdmr9p529vLMBIWePH7_Y_A0KaCZ5Se-YrDeqCA8HIQ_EbuBR4g5vTkjJlRlqJ7Wt0VHw54WkpVrDmyn-sQF65dnwE4KNyQCC0TdU0uE2mDkh5BhWSluJa3AQpE1Tm-K6zQa-TEKV7PptpZgRaViL7bcnqZuYOUkwyZ9BHcfou_7gSgpuEjusjy2N3yM2vIucONPZuBJK2gApwq1L7UvEmBvqx1_uajgD7m0yH06nrg4e8SISpeMib7dGPLEPDnWqetJAu1y_4o_NG7rhrXxotO2OAHXxuktsrS1dOyk22LciFM9yUSLMn80tlcdffaOhT74EUfyVGdhR77NrAtr-xJLbgRspFRy8VRtBK65CGGe3okDxWUv57wYJGfw_FxAhcVd6WW17QFfS4E4M2ubxhQILU52vP0FuVrMQOVwNy47poMGEqSueN1dcKNUt3_E-0c__h9ZWfDj3DS8P-_hpHXY8mG8dHLLs3ISZN-rzYLIzt3jnWruPbr-DRfxlClfo8P9BsoUTjD3SeuoKKK0tLGxeFPWTvp4JtHkjQ1PQH2k8QsnNBmnF4wnpjDNZylG9AnNPS3Z9edr1ysQeXro4ElKqXU7e4FGghJq7pcyh62q6V8N6LrReyMiID2TXVsddU8ei52nE_mQYcIPQpJPY2Cgh8P4bf0_UPwi6I9_txEScIlbhnPY_HQikooQ-9VN7AY9BD3SqrzOkmRsTQJ1CgqBrtoeDaWpLqbFm_GE63KVTS-vwzaDT9XoiLTihunvfAflpL0H2Gv0uFphv5Hi0CaqundItV90hDVrYTIWY7_srEg1j7X10WC9A0qZdo-XzAfPV0m3pEg_uPTZaqlhrE0kN2fKLpzRiYqRmYar1svSiWRwzEGgSuHctHMrm3xyJigo1RM6Ocnr_yU8nMC29-lqoVo8p2TctxUUIMF_fK-LYhwNOadbG8BeG8qJLmd06RIUDDGHjuN-ukjAhpDy5UujAShYbXArlW-p5IOQ2nrQDG9iH3aeI-FtbGkKve87yWsWv7gj76K7MGnqTWjjKuj7FeHzKVPc9dkiaDSisuREVF-WEkABHQGfbbzpwfzwo07XPIJpXWMpvtm5NkPaFy2X1EERdog0uAte3EqXSR6QIbk9KYKQmoRgUI-V7iO9LwhBzn-v4wera2b2LbLmGghLnqOW_HreChg88nflUMlZuH86CH5F_njeP-4TN2cdizwejHQvLxjGnkMBd8bi-YMBChwf6yXVALZWXOckIasqgt_HkbyCp-UWz2E4jQ0hDa7sjKw2m7OfW08CeyVl5hW5NsvPq_jhOdZ2Rt4Hgf2c4ns6EScSnDI2s-CIuE1TzFOZ2vORIdfeopftMxVUFZJ1N2XEpKqzCJRGpVzI3UJ1NIl-hsmdm3ua1YV22n5ZCb3Kl1WuuFjas7LaP_7thhmL5yAJ9szMOvRVnWbz5ep7z2ZJHTCq6XimjZapQ05vcqZRP1J4YPia524EWOALYVhjvQF9y1jqW6L5mbqY6ynsG33So3J1oV_b1Bh2yLcQyT_I19b9eq6W9NeNbu3ixSE5QBmSlwCB_ZkI5SRy01cSbAGqdlscXvrBu73HMU6EkVFhHxhE-qPTZrY0VrcIlJQ0VaCvl3Vrt211zArZ6IZoZ_262-3NHtdCfDeQbk5bATfuFEu6GTMSTD2qCh2v8LkMXs5bygAKlOJMItpLjWrZSyVrKDHkFex8ujfWmwyrTawFNiC8TKqsWzgZ-7ZILhDGoQzMUqdPB1nOwDa54y97Ryz5RJpFx7QjWwXJOKJnX4cgdqYbT0bX94gOimqEC5XEvzAsOlIGjzqCpGir5YF4eBtDDAjq_cCexb6gS5k7-67x1JSyl9-3I1j47N9mOkX_mUyFFbxBNccwJX9P1rpdO-J7YviqQC-qlRhm2dV1-v-5KOJm6PQKOvkPMFqocoyBk54J4EtJzXkQIa9dtYe2FI2ay1BLRLPMCq1dX2NyNDQVO3YDAjO4rfuNaXgdfZH_eB6r5ZqnpIbSH4mu1f7SHzKWz6y1_8_TvwyZpjH5xjRaHPci2mfhGGwgkQSrIXE3u2zu8CuHLxRmB0INw9-4WOJQoHQCLvYTpBxaxLtdR44R_8IvlqazapslSuspLz4w5Duup8uyao9p9fgdggpSEdZXC5YqzN5-7TI6gc21_hkVIDlLrEufNMdcwbaFVBIL8zKIuJNmsYmuRv0JVK4ydONFdDK0nWyfYfvoR2498_P7WRe22YJO7d2OtFzusY6__ETaL08fTxntCPwVABr56PNRWcfK6fCU9vk6KOO6r41zXdDWEV64neiW6J0_jqkSAbsGdxnku0ulKZOrYIbUbSQ4h-_Hkt3MJVyRYSFCXyxTb0hOMoihRo61nw-RpwOU_RJF3PtMTALEdq1L1zEOZJQG5lwPdNKa8qU3ntABqRRv99ic-Z3Jjirvr8CB_agnd1YSxD42L2wcbKeyOkT0UAvR6jDC3wBMsX2AICmvaHSd3NCwmq53HpANVHGkccbbm1w1ZhNnwh6pXyKAbMJmy4DGKizOQF3tbVX_5cgecTEYH_Yel0WLs9GPXj9f8JYIPcaxH7Mnv_YCCgWcj7wghHblk09FmZ3KQsojjeQ44894kKwYPX_pxudE7YaUK6GBn_YvxuP79B1bDlFYI6_AQuRvQpVFb4sHhACDt19E5bMpF_Y17BRk7cKCiLsyYnD2Fce0ERPJrvxc5fYo2jqAuymKCLvylbV52vIR66Jg0xK7EZurAUkuNCQqufZ3jNVGq6vMuwdQF5WhnEq-2fkLz0xjH5KewWwaE5FtqyD9KJgwKkzQAjpF9MzRKe50Ut7M1i_FR_UAm0d459g6iNjQ4kG9SLkR4oWXepDazwtuc3sAzDgRD8Sijr2z_Yq53HedHCjk25V00UsvNis4fUN18YmkIjzgEG58tgnHhgAw_h55VHxF8TDma31SVpz0xgP9LfG4WCIMu0eZgBXF4_TCk25AN3jBLvpsMT25T0spp2Vdm3mcs5sSCpXrlByNS-LV0jZPEtLD8iGcblmXWtly9_05-WRFdKkEDVZqqj5an4DIwf7FlQkmdzYpGDZRhOkmrijSGFHBuIB_vX_nzx9clA2eHUfClGgLYwJnLIe-bSpfSXIyCCeyCXLRX7i_11wmchXD17gW9lXRnctluClIJwzcKQv3LWx6QBjTodlJxIti4LvGHuHKfM8HZL2rxYdkaJr0_NChiAQ66J_CbwKNGctlqwIz3vn7ZPSSpbdXZwOKoJH0JpFWPeIl22YTZmYaSN6eGE5IPQlayqhsEUjaQgSDAC-QbrVX_gRMdcgRAjDaPZw6E06hX5GEAe3fCkmJ0BSUsRWqJcSRh3BrqJy2kzlVBa2T-OTaV4hpyAUKfLC5iNfnwHJCZMB9idfDMO69ddQWWrC3yGbuR2QOQMJQBx_9PZGCLsbtfRt7Km0n61F7ayd4rkE00xSW6VljTbx_vVgO1f4CsPuFwjggoTrAbjeh7hfURCf2nuuEPldaDVoP8EVqS7wnQL7ip8YXjkY2z77kjfn25m9T-wRoZkAy5JzBL21XhdOTCEd3Z6ApTaO8chNloIMV3M5bFKWd4oT7okkrnHL6tw2lC6ovZFobxtqqTE87kSVKMI_oi81KgmWwlksyQh9UiBu526UNgv0A_RD5zG5DyXX2QS_3jTgM9i_WP1kz-NdZsDXd6JKJMmQ2tJouUJHWCOJ6Ht4JM_N3pSvlUUmCm555Nem7kR8VTObhRsme3f5VkGGrVXylEYTS5eOUHK-e4LZZc8zyDW8g1XL-qIDTQoJm8kRoUVQHWe39SLAdIfX0JnssWQxVOh7yOqBWrOZWr2Cf4lk06d7NiLJ7nwz25T-F312WAmNk44u0jc6raobQmHKerhCU_RfEOS1dEXvus7OtV2OOpcqBdG3IPvCgc7OUWGsKXDH_BxBXjyjD6ATnPSHBGOZjQPOV1eoClIhF0ew8dTDd-OJrRfOCyi3HY-Jn2U0Kt0Wiy-_-HiiEGqiX3FSY1A9voeWQqksMjTVbK9DI4naG1KhJk_jsjxSR8kjZHRjsWZ9Ica48tL2u3IodA_vp1hhRvZsv338JWtyvl3ateqbiyKOOzlk3R6YKBWjOGxSg2unQm-lv5hpVuePF4OlsTrmmaypZUg74k-sJGQFjMa6DA3VQ0pfo2eSF0fyJW6apWPJY5MmNQ0YkwQ6liCQlbab1hF6i_dUDO629hmWCd8O4xtKUG9QToLr50zT5Efy9ottVfzMRbflk32Vq9dFQwiQAuA9tsLx4IRl4jboT3gkIMvP77Wjke7IqGjPKjubQjuqJqrJZzbi7BIYiTjnT2WPbOrNUwGbC4u6KNWy_uRlzs9PIh6VXimsxwXyL2Lg0wKvKT_klAvbK-SzUVXd_AP62h4g4J9SO46YWVBNlbUaQeUdtwEhRO1BqSXG7Y8erCZmhCgyb3a7Ibs5S8TvhAYdMIn7QKDi5BRA_t8jlOLJ4i-lnTcqFjAMDoA8uNZx9n_n2i2pRYscMovxqJE7c1NO7VygTNO9V_eUIavRRzo4-PM0NRLGmi-zBqXonfEvU9VDwiRtSk-NEhnVRqVrlmbpcZqOiem44gHl_1kcURFN2xVAnWy-R_BbaHVIYNSxNZ3oQwCi9D98oS6-Jp_7mGzTy7dboBRfi6QUFjYXv4G7MMaPwu_4gsbC5GxTrYW9GPB2P-m4qbCGM18a8pRo5xK7wPpdB1iKF0lEJlQ__poHzPBYlXfXg87diYSWQJRdAnH3WzAgCniYktn1nV9AOLnk7YeX-_hAPO1kyZpWK90fo15D9zKgzX3e1XIxx3Z3mvXgy0pqu9Imaz5tJcTb0jsVZOIkmBHZ4qYJAb7N8ZBkvqvFRpgCUL37ugzYzdDkf04tV5L0rTgaG1Vkr7Wzxpzuqy2L9vDx7uGZPTP63qXd2-EafnN9fvnwBG8Oz0eUgOLMkyMLsEQid8yvThLBar-OYLQvoKmOjwEaBFN3C8zRTMeB5ZXl18qXFj8EVvMCIr2HFMYnk8a2Uehz36Dx1GjSd7ZTUMPSPSHWurb4E7f-hbRuG2ew-_7Bok4RqffVfhgjABnQq6ibMejvt6GLPxnuJrdKkUVfdLySt_rkhmmmBodcaB-yjT-QjFnrDgdHT425HMOLcEKIi8AEyVYsUaH4KZVELwf8YriHCVw49Wrgyy7D2a1gRCWROJDsR893NIBO2ewrs-tLMM0p8V9v_xnV20i0oUhIfTQNYzT4BqsKAU_W-ZGc75UwovIFqcERtxK4GkOK0Ys77MX7SefORo9PrD92w9-g3VzAWFkLYdV02tMmvFjj_7TGABSm_987xYoYJcdUtmUe5NVqE8kG5zDWIN9miYcCQYMBqKp2z2MBg121hdRR1SZg51xpxYssq5isbv_WRjvDhTuFltm59XEJAe7Cxxr45LVYWncVxj3EHucpcSOGd55MMDs5V4LpT0fSinRJyCe9Sa3VXiKVSe0dhl6vSBwbslOBHcWv3ggAkBdp_cJF6MMZiFhqbprCsF1o0arJRYf6STXwrBg6O3bSOOFyIcqd9Qrmw7qYCLO3xeuF8k2pZC4mHmIFS_m7fCitX6VqCiMySX3ABLrNUWmRIjeQvk8yLP8wQdpQ8eRd_GlUlww5vhZYAQLwwuDzNRux5thuJzmEl-u_9SY7BjztsOUIIj3IjKvgycGjaY_kcoqFN9J0p1hVdeplQ0Zi-DU37wosW2ZSgQNqnyazULxm-lQOBLvCPT_5MfkBXcAAhXljscOM1rF_3Mvb1I2_qdhUTxFjzSMAuYEd0jMu2mnjdE7ZjGvmBXSVqEC8NTOTkR1aFAVkFe3VRqY-JMLq7EHsiVlBhwN_0n15zu4etvOd_QVQkCQkaJDMBYFJ32uO8ufyLZBhh0x2IfluHZlns7cuvNPoEB2DA8qN4rCA5KeFMlqWM8ae_GDbY5wQ00q2Tk0ldsh5XpF8PhNhSSCb8JJnMQCGTHRlhb-zo_QQlE1YpC9mfUdmbzPcM-7JZwuiUhukb3OX9bXRux5eErT5RoB4bS7h3dpbXOZyE-druYn6yudKcrhlanK9mRhOXas7P624inj7bJWVjYGECn8zJTwjjLRx_m420b3_q1Ul5oTwDJsxnimuRbIWd7nHlPXu_Wd5BIrLh9-K0uSRjnc30mHcAd1x8hkwmpbwQo2chu7KeyfdJvjwoVRDbdlgkqKaRFW9k2tcQD4l4XtR9mlo70ZWV5Emntg4uT6ZKXIUXbRz_cIl9OkfP_G4lN7BSlWvBuU2Im98pFSRPBQoKeGAQu2sjs1lMdI-WMlfJDf3Ei6_AHvcnlHyM-oqhyhWJqekYuSUM2U-iMRPAyAKAyESNLvqPIM9WnoRFAx-oqOhBDasURe40PMCa9Sy_gpLlJiVUSrwKF_ZcJx6nwyCnSQxw_csQwOohz2Lrm0v_vLa8AUBNX8swnqJo3Jjjltqj3S6wd4ov9cC8hYvT8lthGrlJaBPdD8p3n93hBqmNTOE0_GYU6pRVqyGaCEpaT0ToPTQAG0_Cc-10Y77OCMfHF6QGdbGvyNZ_busKwuIv_NNIexJPiSnDUwVyLwxvnd1vfe4zW_VeMYX5hPGliygkpDrOBy5Q4lqFOxxzax7MIZdL7RlB6alH2NJ4bzv9eNsOvo8z3pGZ5gBdx1fLKMNVTM17ahhU78npnBQeHLLkLJJeYjvnmJz7nWW0q3_ekM__8dyhYhSj9a6fcU6EKSLS22wCT7ievveUS1VZkQh-TscYxY-JjukA-bZqprK_GHo2sj9gRDni6MGPyjXMNu4On3v8w5_dpX6ZDahiLQtrDecrp42ZdnslOKhcVP4bmJ-hOIDhNDskraUGTeqjnMbIWZuHl3zqyJz6dD8HNRwvqWDUMWc6tpcs-NY4cO-j2t3B4abFrVaJ0yX05HOrvLpQF39LeztLOUvah_T61KkIgXqId9BifRobcikAczM7bXB6kBsIsiTj7xKsQmYwFoMrjrWEBbEI3Sl1jOojwDvmY35R-Ll5XnciC6Wj6xIfeBcQC6fVwUGhUGebRJN991xGnV27VV2HBvhvNTZkJgcm64tllie6hnuRxqOj2F05lzetUDlOKTehCEYKYsE66Fdc8AMV0EvJMiUZNd8EZ1Bd6dcIgncuKsmyb4lm8yD8en0EFo-9CQ-ZGQerYRMj2XHbks4nFzSr5B8II3gn6PEJ2-QEHmDUxCSlAqfmmZvpE73HHgiaY-Up8sS_NnEC-AfJkbxhy9QUT_1gbcXpFE2_A7Y6vtuzQJe6AwDxVC-XMfYnjSEqsOjZTW0UVzWBEiRcMCQoANP2JPaCVXhfHLBeomdak4Cz-n_41OlXZJiX3pKcbWdjRKj3Q9vUn4qOFyLLaGLFNU-cu3L0oW6f0ezlKMzN0On7naGJ29wd7qNHY24_AAerluTxFzyEvXz7aY5cGn_3SKlqbtEGDcbLOKODe4VBDWTVXaJ3xHFX8GKcJU5b_l_NVv9Kvg8Er8bXwlztywLibSpapJsogaParU8_Vnf9qUzxHuPU-ASgwCh1mVanmvGP6pcvdV2MWFWAJ0ewxCePAdp2F_P5uR6Vu_Swd6bHHV9USruDhbTte4mH5Ml1V8MvT4hIBwdTdpznSBWDuvj69fqYvlFBA6hL4dknH6pO-oB76cPWdRtk0VWLiZ4WnWaia4WBQeRs20LGyY35dMWVzvsl5ru4IX6NHrX51D9C22bPz6DVwYzjEgJQwI4JsFeNCW5_RgRV8hf8XfWBk7CrUhz7bNPSGCPXEkzpgtgeW9VqCtln8-tqHMMyLalQcu8g1pNK8DRUhNj0BG7aOHC0I3IooE8YQUfvZ5WbZl2iTh-tDI4S_xdHvuy1xeHpEKea-3Zq3ZpDLc8NE1CTK1FNCiY47e00c5fBGmQ9hIeqhGqHQvlxxp2YbVC5Ve9IvV-KrjOgBtKUwy7vY0bJw_2_cqoP1SkvBYKhcYKEV3FlWvCKX0l-0g8hYLkcBortqOFZa-cGF7VVqHIHAoqbAHSglTL0_4fge6mt-ERm4WJFRbEA5U321LvtFdptlAmzfV_z9OPzAyZvF0rUhUotOCFX6iSeC4Dkf_S_xHbi58-VT6gV75wQRRGtp3Ur4B3ErdxZELzPtObcAF1gMkweuIgqHLHbi-7NgGSbUCAycidPPj0ff3cdlGNj-EJ4nwJv2JMKZbU_x0CTRp0hDkneTmwacviGzx_jwkZuw_VxO6dztQCaEfkKvrYKRzk4mq4Kg9v2xP9ylRZeZ9GZpELLdB6pElztVaY-XukGQ_h-wfuqbXX_Z1FLgPV6vPS89D9d-rJrjYQxu16ka91JR-1D5aw2xlDT4aLOd36j8xCkIqNyqkPy4pQXa1uLx9jxsJL3xz4_031sU45iaGJglYATOhJ_C5yqOkZMiOu1PS1H2W8Sl7TN18NlUrLJUQ0ortouOiFH1Z8UwGFITuBVmMDK_0wI0anY95yNFInSDXaBwbKYDYuHl97YjC8xKai0eLjdi_KlZd7OvrWs18RZy1eiO8DIwtq8kCNYkRGJXfBRL6CdKI4wrdx394XBoJot2W1MYv1I5NbrGlijL3-iUsw58310g0R1kucQlAjtw0rwfaIGW3tlbZqsxGEyDSo99xT8s3WZ7qjAFzWC9FXkvE8zPzemwkVvIWtvPVi8X2hRrhPNWIDJ2lscwYgtXe8BvuFcRs_VJ-YpgwlWk_iof5EFxw0-fU-yes8mdIr3RRmpcToR7Uc3a-KvgcJA3ACszt-S0M9IoQsQkYJXPU-xI8iojb8dNyx2WZqimOgFDkIVoxvS08CzpjqEj4dHEcfppM0Flq9j1CSQ7oZZeAJ4PXbzZOrZvEkJcHgGjzHghMx8-ZmTAu9VkftGJJdmo6sXPOXJC8mI3-AsdfKfVRzRI3_AFqMdAmpH74pfV6wiqsF26zGpY3Q4qJ3G7HOeXDOMBoxOlYWPHK6QwjUww0PdEcr_ivfwt8NzygMdBgzUT0NRm4mwGRc5tWHTptxKVuAOBHIK-OSzkwIhywCZrzmL30gv7aL2xEbMs_NT92LjUJUxVpCRJxlW5teFCs3VA-DZCyijCEneFE1efMwOW0UwyYUUxLyjWLmPbpCJrZXJy7IALLeN0vWLq-Fp66Uw-jXnR-9dN1JjGMWtXN08brf-DJ_-Uy3j826BzBrUXMlsIAXsdROfTIe_f6A71XBnaaJOR7ybg0BSsVDI0Sk6iAbgQmyFcJoWWEJP7DE1Aigi2OlVLXsUGMjr_MUzoD6rEgeqzp1nJw9L6LK0cH_DqqGKpyrfRavKYUpuT1D3FDj_4ktmS4vg7BlF0stEKL4bN3dF1bkDkXrTOxodEO8uy57KfiWtSznITC099K4-2BdaoaN68T-8ZjZnvJQwpN02DiKzLaeayhEqU3Djp6_fBQmd8tq9HfmTqR7TlnTBfy8m1oiOUlA_oItKPLYqdo5ZwMuxRD4ESV2gl8iPQkuZewPzFFSrYaa5ZENjh3116fqxNVTD1t43f2h3vKH0tXMujjHRsuMvyHOQ_Ls7OuZHmhAYX4pZEC28lmTYfd3PX0-11Eby6vw-R-SXR2mT3k0FLLi8GECy3e5DF0w3unXvzOsF_locxgezOOaq-32lR-ixL5VEXJeN-buoAfZSQ8WF9r7SgIvfEjLLQLLVVmt5MgoY2sk9MRihfEqtF4MLYJZTpfIZP4geRVicMnx9YRllVTvRNbHT0OEvxT15cYUjvxAVapft4RKgTdkdl0aCcYPu_L_yaBhi9-yJgduxfWpJFHom_LvNyMaYPVLT56xbAJ5Pjy1bkwFBIslU0kH8FXdt_8umv4mDqLlJrfsAJxwhQFwtIubCRPf5_HesRNfw2BCilEVWRqUGjZDDsTQNo6PxfOTQHWMALD_AGQP4yenNIatSsiA3_5hn19kifYN-mjVGEQsNOrxgVFRtZCh-VCp63jN-iCK2yVEnUIoGu7SCUBNCut4MsEyGtWOd1Nv7sGIBJdyUAaOBOriD0MAkaa6PFdwaYI8Bn2zz6hcsqi_9T7PAZK7quTvTRaONJQldaCoVvQBlTa0KQm_x86HZcB1q83oqu4eGBTDyARtPRWk2PahDbce2TRA43EWmwRQp4v5l8aktioXGWFg2_3h8gRbjxZYbC3ODzs_HnqomgeA98ukd6aKYrJC-mECWUdqwpfIrkW2QrHzc7OKOK_ckx61IcbaK3ifjQX_O5zrY25kBKYZZEdgOA8gVlK59XfqRfemJ0JxHT3j-jWOS2ZRtzJKULyG5OdDpeQSMBopxnrOofR1Q8OZl23sI-7xpoCL-6H6hw6MtYViAEU6HjrW-jdtyHUU9CZWKQ8Aw0ln6DdPmkp_sfgI2zq58dTd3ortpyR7IjZrrEHt-NExEnknCGiJQFmRrhu65xu5OvWi-U9Tg2ZHLhZ9FDuShlZMPHrBQTnV8P7eOTpBVliFecutUYflbhcUfDdmrAXF5vUhQOQQs4nCQ_a_jTwKAKz8QzrU4Do54LlamWzX0fpWQOmwkUSD-49njYz8pnKg0dM2Bb9ShX1_RxUFe1K8Wq9Jrf1v4CNbIIZtkhO6p9euhoAV7NwsTe8ZGftgf47Dud6YKaKCXHFkFN1H1doC0ASZ_69J95ml5ZB0fxdjdbVKntk01GM0iJhjyJXUL886CXpQszjJ44b6xlr--faZTGM_jzWFISGp-eZnooqFGMZr4qKcPIBIAx2LY1e1D6OYqm446op1UuSfoDab92pMnckC5krNKmgX4fGVXt4sJk7avoj_YlAsGhqvuHUQFDOw6c3Vodl3CR1CwXblhw4ADGfMuhHJdL8fLWohuSe4JfGmEsclXahjzZdgZb7iOj8h0QCNzD9stEO3IMlide1grswJB4qUUzg40EIUK-Q31Yukk15S7pB9OebYUrlvBsjGfLppowyXbE572Iw9f9C9-aaD-d-VcbnygW29mNDbDO5RYfa91VysPRrbFVIgqt8Z_T_XQYldhWzUv2yE25aEQd2C5TRsT4r2arPxIlphtjolwimo0EowRNW8A-4DR1nC59YAeYKt3tulgOtNL6gN8WOnD5aXAHgLFjvwYs_fJM-nj8fgi0t40nYk8KE53vHS5oJd92thJjTxgZd50va062hsCxFHAZh_5QeyPjifb0r2mXZOIGridn407VFrY0igilZuWKJtdz0l9G2_9obRRAsFB7UrPrcR7Eyo1Cb1Kjisvc3RrE9GGPTLZ7HljRk992QDbQZtsoYHa-d4OE3bafapWlNpoFVKCJPxPBKXLwfBqn7fbPMJCfV18btDQa9VPYTElAHrBY2zTZ8OYW1vLpAVHRiBjK2c-iL6vnBYMz12MdinQJJc2JCRL1JZ-jrt2RPs2O2b0CzvgFM_bS-ZM4pMhMgn8cdVQgVqP7IS1mEn5oO19HzCSSyY4mKHsGQ-I9NE04_u3iUc_4z9tsDtkdu5KOQZJnxAHpdWM6yeCszM6tVcmN4YTu4jXkHnE-1fKs4-IxaDtEWyEnJEzcuhVRVKRq8KJSlHnNT5nB-fqdbUkLtMFMXXCfIU7u2LJWlVgWyt-Dy4Kpc5vPt5362wSyPecZe1bX8NOXWOmfCj15l_y4zAdG6vdfOY4J-qjK7lir7zw-Mk3rlaOXCUV4YG9lujH7wQHl_Q8a9icaYnXu3-yDFghpmCIqDJH6MABxq-1EQKS4amvunwzIYCPuAlewJLTu6FW3wg9l8a2y886H2ePO9SRUewQB166sBrgdFOt8DoepBUIsDbYw4MmqLpbVphYMtpOrWDqjpw6vIewNj69aQtSn9QvxgoudeiSTiS3sMy8iyxBwqOQJxEC2yAoHxUQeYa3U4XYcqoK2vLwYW-oPdvlkyxwdfYl7OJp3-X9dG60uwa_twJPjPdeX753KcKqgIkQQYzLCBoiYmTNAzR34AI0BuDGljmLr7XDPCLqQqIqdnqvTfLEH6ND4du2bAQgGVWTHCD3-gaDIIGXzr-DT7OGWbX-L4dPD2FSU8jN5XhqYgT4IScpTCFU-_FemvitdSPctrL2zrmGiwZ9lSd3VlBrlnYs_aMyVcIVoM2_wtLaufgRjXc_KrBqqWFivvzUl8toPPvyWSajkYfOatVwqNaqNuhA2ErFkBfCJXRX9DyI4BYCbFlOfQH47-WCG_8f8xloWylVLqHf4k81h5olgT50_oCyAyTXvc0marl8lexrpGmNjDYwTNoett26uaHUaWG2R-cPCOvQd-FWycMRKnoJUa7slgXW9Jw8CF7iGmwni4ajvXrJlzz4FuLB8Yt4xfObgilye2EMi23TrhblITDvlebQQfRPi-CJcj0Npp5XA1KkjcxuidzRC5M1uNh2kdsFQ8X_oioqyWmcz8qw5Ga4YovdDBBfgkP0KYfSWneiy5k597fOE8Ek2Lhe35OlaVOBKsRTq6zaBIgFKIouls1OEjtjhjA0pJp7-kos10sjcT3tVVZl_A_XflnzHK9-ELTxZlLOx6nWDkmhpIbB3rQro07vWWt7YlAZI0Jac03GOpEgCnbK9cFOIj5nTOU3W-Pcl1aQFaLw3TMefCyb6BPWfFq0OBFuKTz7pW7Kz2c31uEBDCCLaKjfdEbRe6DdoXEgr3q6zSBcYno6oBxA5DpD9m5oMVE1pa2pcLGHqoPxF1wkzomOuWUZBSsBG9CHbMaaL40zJ_quzD34PQKDKhkwIMFr5xwLdZjM8trWgLbA9kmz03jm3OnvsVcoxujEACAxwBxFWd1CObSpbEhE0m9oSOPCrJ0ScDqcC6CtGYeVZuPgzN3Pfgu2S30ShPKOs5rj8lQ7-PxFg7QmEcH6gXUKbric9osNIvTWHC_tIT5KytyHEw3Sl5cWot1LyjGwtnCD_Zf3HUg1vBInmEq4EoXG2Jl5WcxqXJqZUursJjHciHMZxYJbRBOPyp1QxRvMTl-b598IKwtsGpqBJiZ7YiO2r6vAI3-GYrUQP0DndHi_hLzm7AGmoJzT7Spxd77RZ0UP6gkA1kX1gBRWI8pPa39KB730tIMgA_-MK-O17awyev9wBdzodJwMk0NrH6N9JAP2TctgmbThJms0fQejEWicDnkV9fcAIMK8aCoQcScez4_-iHX48IRvECqkHkPCkPpCDvT6dltDFkUJjVLSo5SWaw6yncOrGzFFLDbDASO__3Z1EfkAe2FLB2Yj1fdmBbd_iDrp6kuf-q1SeVRVKX8l_ENVI_4eedYfq1Q0MYUEmmejt5wZKuReGuX6gN0Cf5YfAcomY8mylpoLTJze7lt3REB_zIBfCsk4L34vV85-7S_xG2yq2iwYDXzM6XDktm1JAziNTRC1hA1tVh8D81SJF_Wf-hoHYha25ktm7HnAP00AUur1vV26Eb0rc9KcHJHynMICImxeiWlqWSclEKQKfB0V8u9FQ0XiAMoh53j0kAuZ_mF-58t1Ntl8P_33XOLsKlsyiU8yagx9WOr2TY_C0NsuPR6WWbhj0JuizuyUj7WP3NcVZHji30fF9UiYt48Ay_w2OphnQGhH22nv9r6Eus0cUZ2dZy4iqSFDbYiw5BfxKdf0rGheOIYAOV8YQyaqTewaaczHVFjnD7Q4WlXFvW7UcJnTgdTi0PQB3vOkjjuyqA7Ze-v3jzwkaxl3pa6i3zqatuYHjOqnOCfbWgsoe8gh89CjST0dj8TTqoJV250FZ_b367HurhLnj1xofv0xxpQD7YX1Ac56g4EhReB6UJxuUbypHQ38TvleZicZsluNJMf24OZdMON4V7OAhCmB5HCbt8QLnd0G4nkG5u502Qkh--0NIYLyiMXvN37UUoI16ZXChnFSPrfRIn5774nswdwV8LyKD4JkBxVgufV0I2hh9OqmItDWz1FpT-DwQmc72o3HOB8QwFpEy4BAazRQo3JTtgf94pr6CQX1oAIbb689kyI3kC5r576xI3p9MjHzWIgGPLM5UqE9yQjturdOo5GCijBIvnPttNUZDuUwsw8-0ukFnydrAo0VYsj8ylozv4PXbahdq38LRsYRTLrn-vgrYM-MjFfVSTEI7rzvn3SLIJZmHhR8mM93jGdYArvZDAio4szU_XjTAwMgafr1MFQhtZuzmUkkzlTpCvvqkQVA313a-IUJpto2AOal279r9_1BT23hGDxI4bCPXeUadhpEW19d8OojxwvP_r40sIefafLryuwMSKeNwQJuAnxALPYYZFgmpP_nA7XtUQuZP0lmR8nDW4F76qWE7K0d-DUpniwyixSzI1DWIHf8BgbSz_o5O8zBTfh4Urh1_IJdc2eSx593-sqpdki5MVGWLgWkOjkbL_8yIKUf6Engk_Zm_RaN1cIUewdHsvpSrPwKNe0pTMg9z1MCHbyL2jgCvR7ghhZg5WdDGqIfqPR3U0LkRowOkjp-gGiX2E8kVKPLIPMif-WUA_JdBilv0oZhFso0fnl_FHi51MqoSXT27UXQAPr01vvXyqBSXtlKuKNDWWGk8Q3R9dI1g_EiXCCAwBtHZZPI6sy5N6wL9LcYqfKH2Pr020m-ep6V3lzHiHUBcUGuoc0-SGiUMNGAS1c3O1eJUcll7of50QwrSRbFi6qmVdfX0RupX3LoNPZ-bYJKsEMsAqkdzDvcyfnHIkPHluefGWvI8UqjFkpRXyOHAN1mskCZGWogB4PDeAK5ZipJRNdJN0qB0loyzlPO0Es9n1bMoIqRpCE_OCMijeOJIe-x1LOli5Dy1WE9nBVOGtmsnOA1rHtji1Wd3j7QiFz5Xvi_8a5ou2uOQK4IBSP_cko0ilgICjTHzy54aPwU1JbU77Fi-rbxLlE9hFLnm-Vlub-aYgunbE0E9CA0mLWicKUesjVkQmLgk7pm47zep4O-j3yLqi_WPiI4J5wTsGzggW8mYPhEIxvA6ad5gxB3Mkb8pWekfJ5GxtdQAQKbe4fBRraPSbyD8F15St5325PMvQ36opvE_Ey8p5fvEyBqrvTZBLXUacA1KPl77Y7aUqGTsh4dsQSjPyX3ogZgyFL2upiwgrKRSzCavfI0hzPyqFUL0aRf66gQWV2eqo2zX-x-NkwVYx09nhCSiRcjmEbC1OFkmEbuKDTz_-CQUdINBG5mw2GHgB441vS9ulKel35vM1GRJb2xbvdIFXUrYvs1nLZeKUgMYwGR5ET04pt4slQFvO_107Au1E1B8sKYsOqg2oS60Yt5eN0dQByW5HgnEZsT2yKBCm5zS8ZzUxyzkXShlpmk-eQ2V_jcCXQcbWdFgCtosP3wBBvToBwc91HjyJXd0Pm85JdYTLTfFsJYNibrUx48gXw2qVIpgpkn1uM7Xa5jwJE708apImS8PbGUX8-yAGgAKjWXZNbStnCjsUiqARh0XRv-5mjPleqDMPQqMcBOcsINUFbKnzJt1k7KKJPEJ1KETlzaCGpdUrHl3oaKOAOCKOUIigx2bxTP6v8RRZREnHWBvMM-1uxALbjDpx05BHrYUDKQ_3pFwExhi_-oAJL_RtLeg5BF30YP1EU8ZPALrpVvWPGJJabZNFFGjW2xUCcYoUMbc0YFm4yN6tXZzBi6X0ZI7cafT5JomRx8_S34x5MHMWeMaX2Tu_5kO1dms-JsFuQlFjb4YvZg3pLm5x-dxUEWRm8jLRBDheqlbWSlFqU3SQi-KH2q3ljex7kCe_Nfl5YksI6_smKv_GYhtArmOkdTE92-QqQsqhjqcSI-hHbZtqYSKw03fZGiItscHuQ6jj4AqLlXsYXnOAXMLvOz_jNO-QucOvBIR5qD9pGiqxZneWusNJCZE9oU5y9mh30D8NbNCRCSUiGVSA6TXGRV0K_pDzeBs3P8D0oJH3l7MZFXhTs5qn1FY1B3V88OXSKKJAi0wXE2aZuXxmy7bQcQYfCaGzd1GwiPoGY5rlLqAaBOsLBvhlXXEoDyFuamCtkgsPGwqeaqal5gEFQbXsodAmG1LFERJ_M0xoMmFFVOLXb0GehMEn4dsVOVl1Ul7D3ucQmycM7rz6D0hczxyLB49kxZbVzA3TgF72Y9_-WBnqpjFr08lLiQO-MydL7lhjtqowWPBXsgTyycS5lJYvO_uW0odxgr3qRgdBM624gAJKgvgm93MRa-WVg7pKacSxwacWDTftJ_bUQ6MUtuKjoOn_KcIPHOXsLH6ZZuCWz8ctrtl5loulUf6_NHaDmdtBUl6NA9fwR9bLHLq381dB3mPCOa-LN6EQoNh2ka0vI28oOMQds2trRnudwCEPQr62Zzom9EassQk3HYOkrCEQLZlxjZCQFDx6ae2KmuXQFgr6WF62hSpK_7P-_2grb8EA8SWQabBqTvFye60RjM7X_9AfnqzMrxiHtgA13o7o4yeXz4kxn4sqQRz8YfakZCzbKJaPZKIh4kfxc112gAbw0NYFZDvHaIiVKlNgDbNTx3d8kPgm45G3-Q3K5_R-AZC_q07D8lgBGk9-WZ79K7qO-3jzsu-1qNpin7ayI_wpH3ov0DnMcHQUdTSlv-1Hdy0NyRlMKHNzXnC-Oka82TkdI42wsvURMUN-lAtU98ikCSWsS50irRbk5hDkmyduX0shMlFaqct46ICdXLE4SDiY7gBKuUuAF1I5G3UnRRMc-18PwUaw8V8iqjerj2E9zXb6t_YpDT5C3jOIMg5DHYUPJSB6i7-2UhvYOJkH9guLKqhVuN6sKQgGILOObA02sa6-4OLvnXk_BuI5ICBSx03CqbxwCwh7WveW9wQinYuQp_fwgIVno2fqQyYRmqwq01VKE1ZgkmFQCXMxxMYgp3eE1aDY6FK4AI95zQy88cNjRsZVOCHH8Y__NSs3rKNqmSbMHTI525_bFQI_Q8CJvBPJ9Owc_h6DMnMqkXPbJK9enSEMD-b2oe3DolthaarR6if2F2gjjwpTY4HVC9WUQTARo89CbR6qvWDfeLewVA-EKAKh2qbb32pc9tuP6TW3m2sl4dErx-Kibz5tpJ2UQ3jrOvPRo0to6jL9wrOizfBotAxhpjpMyJD19-7FYcudwSW8_2YBCX4r4ZNnYk8jhjBVAGnXhvItMFBGIuNlq9vHML02tR_J60egQhZ3_n7wmng8lz15Hrubyj0ZOY9AQZaDMc7D7a9nvDPSWR5EXEz6s0QW6oJpVgoLQrNQhCD_yZsDHKCUAahNnD45mlw1eh9_hxuiFhMa-YKBYphs7cU_yR3SX5HtQRe8eX7QJr6CxDbACtTScPhAdr7pLbvwhBEPYKhLZwkfHb3VBwl5IBDV4HEYiqeA25q_uJmaiahQnpaFx9zf2pcJmzBkTNUqWLCT3SQjciWkBqfQG3ssC3WKr0CEszsBi4T3T6OLAC8_q3qAyDuEUJPBYfzg-BPFrZPRd3wugSqnY1GPtFEoY3Rk6SR6zNLLqPvCKDf3rZeuYcvkRfAwJrypWbQNx3oA6Jl_Mida2WmTA814SX0fYPdBTiHU3bV7SqiGtth_j7di5G8azyMiyNvSZDi9uw6qQ-FqlyQxxfsjxOwGXwMhBmdPrmHm0Z451AbCiW0Ixy7mWQILDN3n4jjiZ9mWUNtc_Lci0rXP92GXxpuoL3HglODpjKSgZV_DSYy1gMn2YF6cFSc5IlhVMfSNDDnXT21BDgCIGTG-UKTeMlhFx4wksyh8USWiIx5QdEbUpVxwR5Q441RMmY-QZwjIr4xOPOD9OpqHr6Dcc-bpkKHHEQfHTX2HER8xgtA1GOFrbERDz1T7Xy-51HyqH6i_tLkQDEzvFHHBDFm2iUHkRHh_ZqB66uHnP5v_lHALatmHdC-Nd8nIbfDr47BVbyyzky3QIu6mGzkSXxSp72Zicckv9nOE3e2-7wUT_Wdg6maHIMsEExVNgRBGSIOISXXhl1Tjt0FCchlnY659MUfQ6yWlV3EvGLU_EeJGfmyGiSXgSsjdlJVEs7Rpd2AJXuHbg4cWAiAvU3V8IVOBEBnRSzQIuv8a93mgU87Yz2vRf1zTuSaIvaLNJUTHw2L92Gf9ht42mDTE-uX74a4PPUB5CIouZUTVXoukvJPwIFYLGLwBWFO2d_pJyJsVCHtt3UmZKlE-FZjeW-VcH4F2hCXmx5DUBfF_OYwrPiyqND3wzzvzo7znf8iS92x7evf6DOLnyJ9c0hIwuCMO8cU5IizEVV8NNa5buxsKdllLSFxOQh8wBDxAD78865ZGif4t2T3grP06no9w7UORaiLkOsfTRr82mwwPCJ2obBIfCUwN3mdLbCODL6KvQ-MIIuDQth5xfQ89RVeQyWfT_UhVq0LEB0GsXL0J1mXKaSdjbShkW_zmGeCjkBFqplCWd4PysNQfYa-YYoLyxkZS8WM0QysFtWumBs6hNJqcJ5XdVqdZES8iEyZ-gBHiggVU9WcwOtosPkkYTBlhehpnLhFJPvmg5RBy-7U_m62Jqtn2PfGmA6B2ri3GUqiWXos1DVnjK51861cO10WXs72UH9qHlEj1dXEkyIFpTczwNSNDVrgpBYnNwdBBQy6Wut5wQaQpR8kB52WPOLyetkGxGEZO59ukNZdw-qz-xFOYxp4rUjhriI59nJi0x3aUEHJoB1Mbgp7c8MbSSisdKFR6WnpG6ttNB-ojHcazy2-INePj_mj6WmUtLHzM9k028VTIuFQivZlymQd3D302Vx8U4Q3o2CCE0jcbL9pl8I-DXfg0cWkle71P1dpIJ8ba_f_TfQ9iB46KkRMF47q2hh3PM_9cjg9w4VTqBYLATZggV-p3jn-zoJmZssL7qf2zKLmBsg-XgT5AJXuaAhS3T294kxyBAI2nkYiX8qC6Vs-Wm_fuuqoM8PqPPan7XtMKbL70pQm8Mt1LRASjUqx28sb-INKJdgzWrMBLcOwzlq1kYp-yq8U_enZOcjqEN4ec2pkt7zS6Rll__27Zqcwt0ckUVGp6tHULZ6pxM26S637sxVuIq1_yCkriixGyn89NDkz6ICIGBz2mA9Y6W9T1SKkBktefqqC-fAyMr4bO8KPaF74qsEGYciM-H3iunUuNS-RRLFCEGN7f2DRMmxMBkaRxbY2azh4-VLwB9r5M11G81sgsbPY3OFkJHbswqnTKNUDS1oM0C6cIg5sSEOSy1ppKxOZnLOFtMW7GwmIr4EXZlvM2auf6FQDzzDzmoeO4_qAoo8jIiCc8MOraDeP9sjnub9gAxuEWYKrxjn6G321dtpzGCZDMvpeW2y5Fb3IhLyQMLxP6KGMeP7Pxx-q0_TAyvpM6atJ4k5hsVTr2d0O5Pqibgqb3U-5NWkuYllX3QkfsOarK4BxZ7r_2Gp2UaPFp3HxMgQtxhH4kRLKUnJiDOxnB9TE6JXDm90mZauBQSNKSDGm_bkWeaHfI-YOFvqPhpxHOd_x3mYIHqk445Rpi_UHywSsOeuQNB2W1WlFrRoB-BDpzSGROcb3rlf885L9SkSNOWnyTFmBAeCXG4hwJJz1Hd_J3C5LRYRVLn-dThBb6_iB441ieX-r0YK3st2MMA91lHPTzlR8U9YP77RXhMGf2U9RoaU1XQq_oOcvq3gpo6Boy2HLg3aUY3g0vYiyKlhwsFdmT-V0pIMg8diIGP6yg7ieVVb1jlFLijmbVSognZ2QtZ5-TZKQY3TYW4BjA4JMj2HI66P5UdLM7ruX52biHP3VdIX8-qMhRL7v5sC8g1gDuQ5vhRvboQd-v93tbYnTiVnvxaT5mrDgJaR7_TrrqRme9yUDWlgDa9dEx4--i5uchvY13s_oPwmeOXwPnGlClpevp0sTNfAGZVxRPek4CNZGTD-m4ChbSD9JDTGr0uoz5KEB-j7v8IfLXdCJWfEsF4_ApJcTabDBi7XTxuRww_ugn4EFdrTrpwzKCD8U7SWpGs-3sLR376o3zQAlxFbap9OspHgnRH8e0HjWGtYugk0Su8BN1f1_Q1wkdMDMf5cnHkeaOJHrdR1uYxeKce01IJdLGLegxSu2Ay-H62egK15o8BqW8_1NuAQUIb7vEABYPei0xNmSYmKkvU4dBVQGa9VmJ4Q7ExfMzyvhe4lft3MOz5H6KOuq3u04CkCi5-e6aAEXaDshytJNljYrElM4N_4atqz7AFXi5tpjISH1e5274A3mS0LmvDfPbfzCxk7s_s7rgSUdeKEBI2vpFMWd6mH7C0atQKTXpBTqu6VQM3x5GA4LiWKj6VHa3-5grvMCk2DtVY0T731PjY0DfXapBoIJYEnfoeudtJSHznaHC_Qe5L3O8o9kRtyOSukXPAWLqzNRP4jeGRVK3WmOJjzCe_XkhDgR1NsZkKT-BK8dElRx3PhbQJQlVDX1p9oZ14xJNqbcX6Etixj9JWyxjHHuKgY03vuo909pUx8sdpv3bFryRAU85nADegrU3XYi17V6R6vGClM8jABCPle4e2xbRzJ7RedgQp5O0qk3LZrmTFJ-Yao5haqdGB5zeAsl-9jnfx2ztUSJOkTuH3jXBtdtyMwc-k7ov6Ctr0l8DWMSgc1gB1lUrVE6xN5OJcNsypsHh4rQxH5DO3kbTjwzW2nI2yMhXzeZg4H3lP8zP-4_k43jbwfndpgSt5VhLdPAnaSbANpGg7MWffr6R_80fUrutX9lehuiGPQZR7rfCokf8NzhYsKpSkMu0_is2_WeTEpbX__0DWcicUkweqQNne6y6Z9hNY5TnUTnGfEOfRybdwwXnnB-vzli6z3MT8yN6B2MEuoK0qXnOvRQQrg3CgwO7zf2g1lSTS1-scGMLGLXuFFAWltSnORQgsPQsVf0DiNpbI-L6Mbh_smgKG-GqGiY2twS0FtRsN53KYnQEcTHt4hegrEj_rCPpPBAxTEh9h_gfNy_cihIc08MCZ9YJz2dLdM8XwQZHNX-Vxp-CLqDH8dOvjxxZHtIYVSrd2x0Aa7QqH6x2aUyWAOBj8jb6A56CoX6MAhFJJcTZDV5Zrc0hEXVMDUodCmfTi6kw3Ona3X8OYCAbmP8jNRL0kdnXK1u97U6U98hNRO1kW0EgmxrL2_xWscWntH5JwSVOnrhtV9dVD1FjIGwrPXNI5rEAW0jyV3-xfqyUSkiyN2dQaOFdkQ8gBTzE8fXlPOzcbDsRYd0ZpnZUTf-K4JqD_zDhpb8QWWru00qqHQOycGmt0zjSNxonApxFx8YdCo4SGce0G2PVbbSJ1sucYLnyS0WXWT5McJsDvu1x56t6DFkqtKPwDSZIBuIVTvNDxSFsBtZfyLvfnjwUbA2E9e3cO6juZt2GpX4gIMrqQFGJIlV2AQnZ79YKiqMR0Yyv9B_xntlR5JU0nvXL_0v8-rrBA0sg5ol0Z7HimXW3IzreI-XsfXzYodfL9UM90FC9MlSJYQu-9zRmmHK3lwUBHUxowN3ZDrkVHKeCT34WlPCGgqzEbEH4iMdBrIDrMPJ-dBXXOaPfZbMkJWu_2yj89M2BqZr5FxbjWd30YBu_fCE0O6RPGk6a55zp1xpnc00usI6OBtsONVpt_6BP7gbZ5nDcQx4r5S0LmXugI5OBmvYoORuPm-i0N2--pf1_IokXsOrbNCtdK4g9sLnzih8EVtUokGHoIIJZf_DvXPETjq0KWTSW1D7caDCDcR1VOt1JO5CttfMIjUDTfqcwJ3l3jIxzOtxx1F5Bvz3RdlCSA-A-rx4UCWz_UI5LSp1wDCiYb_RoQUbJdFs2GPodDTLLpX2QFnrvgIJ_Rdp3JbcO_LVqClSWGLhufdKKg7ws8JdApCHJmzsg5y91poIBTz4IUgva9HwIvFdeBUCtIMoBm-MV0vEB-Pk_UgfWtmhKq1UyKl_tINvjSYkxg1jHhEc3LD2UQOTPfby7D7tyWgfULkcrfJ2ueQ9B7eMWI3Ii8LBHuj5C6DskdsdjgkqnrXSdfi8vmLke4-rozEIk2yJg0POQLFn07XrtJEzAMiGRyV7Net1zCOiXlAlPiokmzqrFFU0lrdQeAt6oizKpy_x89ChIJrBt0jfL5sCiKj9BQjHCTacyhNFFQ077mEZWA38dbY6z9JQtAbYXmIDPfYmQvqTvXVkKeFJ8KFMBIN_Q81TVv0CXVUXf33t3HMo76oGwqSKfV_eLVyX8yb58K6QemERaV01aL1ila2qXaEHyDqcCi0lF4fgfM4lMxexHnUlPtV5WQhAjUdcLQInZ4eSUEcVmcRkZy_wd67IZNXefDSC2RyDXz2HyEC5uU5Ns0F4SU6c6lHIdUUzC4FgIDP4KTRUE3M184l7uaLXx2Gw7iNpxFzTn96L5L3kT4CqC-biy4Sk7da2m1YBfNYgsO_cw2SK5y81sO0D8CRCFhnBvhMajfi6h48-WYEe1QHFg5nROupkOe4T58R3Oy8iCH80s-fJSHLPaoInedFbjZj00yujJCc6q6FrHaFjyTT8et_mMmQ8ZiJjFMZNLirPXlycMiO-8y33pZISvx3QmPc3dMsr64BM_MdNYErxwSSigWH5VsUWdJv8b9RU7J-edomnd3nhgZVDf41SoPsKeMKOUVlljls1KMFAPjzoS55r_caUHSSpV-3MZ_qC3r5kdTBHmbbTqRU0G0QmakD5MMP4EQswoAu_wRSb0uBYfvkzgNkfiEx8XQSbI3oRPIyGuvLHYZRaqijSybydA9IjEJSntaOzut6BcRjYClYvQdpXnTLOfIfZ_aoeEOTndwDWBEtCCj5GkQfre-nvFE3eEEfmvqSYpasaZLFfa075GfY9EF7p776spw7Mftx3c5N3IMDwdZbdLKndSVsEuwarAGUysYZOllr9i_6G_J2q3Cm9ZrVMfrLhQiJoEDiiz9Oj8PDEwb7LIjpxLGx6QXCxh-12a0mjSI-Oj1pkj4WHJqXPe48GcZnGl5Hwz2UWIJeSEIH93nA98KaLgBzZWnpM8Rjy99_79RjzvzHi7HbCzJQ9EsSoqvbnR3V2nfTX3cIEeTiJvFVzjmb94yi1vwd_wLiDulmu1kgaiBTXnE8L3FW6ZBSil2XrfglLuJZ5qnJPxcLV4C_ljbXXI8Ot5Z6oOMa63XmOX4lDGGQTVcuK8THRp46AETW3MS_2ONJ_210TcGYnomSWh_4jHvEfqVKZCEKoQ0seloXmZadiDZ5hbfkmjEHkuZVMgJrPue3TRaoaoTgnDLstajzXifzAU6pP6KEnyQ5UADUjmZbGbzx-Z5ocpBZGoMcw1shQf274qD1SYhk0VcmC8ujPziRvrT3jjx_ZmW1Cd_2rLx-O7n3TKMT648HYstT3SdRtGCxlZQjD6j1v9Td3N89e93fctaabMQHC5tVXAnY6czpCeAMiQP1EBqdNzYfA380udQcc5iUGY-T7fu7zIoSU60A2h9KtFBn68kbPmwZ2Sr5M_GSpKilgfRSI7oeHjFAMBEUN1Ab5aBXlPq0dHx5ft_bYaTPHXZCjwxzpkkkM_3-9gG3LJYqyxT8duYPbRixYFXCjDrndVfsoc66thHH3GUnx-niT-KTe1g-SK-yZP0QkjcX2idvkSyViqIg2kpzZj-P-zNTiJWOg4Tcwr06hBZETIRsEWVqXRiNGrwNxiSA1_ku3Ekz5TueKii_LeGKTh60UZfexNGu-4cpbvKPOYHqtUK7tyw-IwzCBLaqWiCZpOrxBPCK7Y40o_q56d9cRsw9a_VDc8vfBRs2M7Oc3MhBYkOL4anTI6lQesZ3ipgffKcuUtk1E1V-v9ST_tjEfXxMibG3FZtExpP45Ha6d98gK1lnu2h8zkfdAcmD9UNmLxSnECENfRWhL7eT5vbTX61h1OLdPEyyoMshxFxgLmdzXfeCDIPgYyYqDYQVtpk2a9xIijWiBpESnka0YDGyW_P-bW_rMgbh4ZS9ECte6C8XRZDXxt6zVSVyrLHAS4yVK75Y6fKkWIUTAB_ywLbcgrQgS5BTnTVgZ-Me9UfW-X8DUww1FwTMMJytnHVpjqm-Lu2Dg0uMZ6m8yl7FJYPDOcLvgTwLlirQEhr3VEun85w1N2V8dU7NlqrlFZ_dny15gMWbHGhDY42raKv00De2LGpgj_ao1YSmPayx_mQ7hGDGGUkkvRqRjkMTW_lqHWrbt1dTXOpiTvHZTC4zqH1S4a_ejY22fFZaPVn6pmCCdBhwCUAQJU2mnQbBiRNRR474Z4H-6Y43B5AoeRg4tmBHNdSPKpizV_SHXxBFCS4zfW3OYjKfcRVA9X1dNyZhFRny4x_bmv-u2QvFrYrFwoQN_V3qnotnyE0T023fg15W_JOPsQQeHIhL0SsbaH7A6_aJmQpY7R1bqspPRbX_vQK2GZaJk1Hpcx0uG1gm6MhT341K64TxjURBKRQieGk6tuPLCjfXDE0ww_DJFvOvyzJOPZLhkepsqxxoyMm0kU50wSLaw6wIk-li0INsTwpdxs9Jo8SWnSU6hU4EjfVu60M8Elip9f_sDCrd4omF2OpnmIG29QkQ9mhKneidJvh-ruUk1-5c2WAQE5K2QSBKRK7VEVJxVb6D9bs2Tyhj360rtocEs365pqU2EFJz5fzAlLVVX-yfU2gRndyl1_1LNYjQoKgoktvjJjVdfQUwmPONtiQXTp3XiJuUWJNvo2pmJ9dnTw6QFktZNpIuhUxJDcH_e2DMl5Jv0ArH-TmFrAshIDClVJP9p--QacLW6wiZhm2ZmPCGFniPYgEYWiBsjp6o3_V4G8A2MCDFrO57jjYfimUFeTl85o4d0mcX4UX0gcv5Qsd_pQGMx-VwDUZUvUqwGAOJMgRZMEeD_TBv7Z0dKGDSQfO6avoMkNZjJIxziJ3E8YWTX4G-Z6U-hHBPOSUXxv0E2Po0trtelU6aQD8zi6jEVAM7XVMEqqNf_o979ISlIK-LCNpbrZgRq5TupOb274aspNFbmJ4o_mNqBLSQDqqXhvPuBy0OO4G0SbaRiX8v25s3ZQg8xg992ns3zC3RNuS7e-B-npTjKNgSWFEfyQ3BjT5APgIXC-wCTntdf3wYzIBtZW88vSbojKtswgZJMMm1gyhb5D5Vjjho-W6uh8bTMgKpV70dwtXCRkGm9CrvDt9cK23N99zqGYacxX_Z6M3yPD0KJIBHqk_FoB5Ff0LWTcHIL4Xm5iZAs7tAcUzqIjTQbTPdlqKLHLludxFqj4LTXbCdSodF7Bei9Kck0yFO_Tca4viDu0btbWdASsha2bGZ2IgbF83TGwPAZWMdWxqOSGQKFImz8tAlm8X4TJv7G6bxTYJbNGTWOUFKeaFmIjFBKfwlcymlaByXL_qaNYRsa2pJgDGbz_xE-hrj7MlwAyXABB2dIyWORl6KbyYsD-L4oyBhC34TPWdFn5pmYQ7n5LbTFi-fu-OR19WmYxyiMic1CMUQCcBIokmMfl6YDbyQNetI7udEEwnzIuDIem5R1CTFCqKo1hw-l1tZSF-rIKpetOQtC7fC9CRqZnfRosxp5-PH0tQFG6cNx9Zo4Xy_zK3Ftsb2JCS18D_m8jqW0sSZB5URVEQI55oATwcIZVTib_j0DZmATgRKjOmTxz5utpK937AHCitfWR0pQ2eKJQ_D2nkklhzsGK8E4BhyI2lhPmETp2QASQXiwPmWtVzSOfAZXp1LvTRcW1hEpp3rRIRuAUjnKUIJIIUX-5XnQK3efzLU-FfXOuVEpABrW-CvUDj51EIo9wPhIkddhS5xny7PgDUfbwNx3JbxmGB059wG5jPqCmLjIDS5eMT-az7az5TVipJ-N2kEwzzsUiKOV-tzwztaFVbSSah2autjnD3OUG9blDTrZfNiuAZLfX7jXllC3dhtkmvSnYNfCgVXcK_laVJRPB12Q5zd8Z0a5pElFuzTyrbs5kPB8sF5cXYY9CR3P-YBHPuYNH-1dyG_2bVPzpc08KApDTN43ywGI883guznXW-AaIHQxBpYAME_NIzfQsCIW8ptBkrPjSW5IL9tb99RrM2iBAdoKyZzYS0_ZZ3F_UCXSdmgjft45cUdijyM595VK7aR1e6gqg-44DAe6hlJ0nXXGgIMFnWJxN0qbZNi5VLElujRjH6gWTXuKjP3LlurxCova-ZBGjT94ko3583qr-1JUu5P2cDV4yQ7eomNkucHSorufETJ18uvoiaDk9HoRfndiU3EPMjj70-WCmxYa3w0s-nZZAxAktD9eYuvfscX6zHTrDJTidSN3aApoaaUZMP0AGUI9oqJX5p6NmKRd83FOBLob62FTbKhSbnWeX6WomjXD4QTaw01O7lUZ0g2EsloWzO3j4ly4Zf4dOd7me3sFwulrm2kjYxnX6DqiGFyd2ChdSndW7oFs4bx1HiiGU1us6rfbrZs7zNW-jI9GJGjo4AKFmhTAD8O5YGDgzSQ5X743LqxymjmhPzIrWuV9p3rnhP1OthYE8hF83oOcFgQKY4C6vb9BfRp5nIKAchUf3PYHKEQitYpuZvq7mERpH6R59bAfTTHuOTviV_DgE-2BL1Eks6oglwbFn1BnbtAJFOaf_oTJ2R831E9PMy-RvHiQhjU6W0GrRqTtZFDn7vgqgu4ydoqSFxmiZ6g1222w3EC26JBx_5l4aJ4lZnIJnuGXzadGni1Nuu_rrYZLcYIUmzIRlVYPG07gPl9Npfe1ppAekTXmyn7WM3brzhINc3X_7nXgzRoQu5wKaWzpx7sdZZQbiOpfOYBSqDtmbmeeSQ_MSaZBMTw0y72S_qHvfHmM9Cn3DtJWnwYxjX5Y3C0yvz4U8P438_ry4oqw_MndSfaU4-jp-rp08GxnM8fFsOQnwmvJg8AP7irSKuK1E9JtQKBDPT9DL6b7g6HcjmNVqKF4wfeFzXxxSq9y9UOKZIjFOb1EsqtIT479RoLNjqzLHdjnUaSn6d6rZbMXHFrO1pu63B86Ppe2rvwNjfu3bJFIc8g7BSMmnndQHLc7e2OyW-liZYaP3tOqBryHOFHU3mO434AaGjq45YeRCQH0nSxf13F7FpkqU0VGUO0YMOkNLjf7BzYBA0gNQ6m8xd4zwD-3FZJY73bXramqTvrhBG14fOXJf8rM6n1KPViDUxcg0qtxEak1Nd8cvnpDh1tjbWNlhbhvmAlPxGogqgWTCL5U-vSF3w2xJoGVN7o2uz6oRp4ObdXORAfkuyziD3W8SktJ035ts69an0CBj4I51DCD1Tgk6lGx9rpMtXw_ox1ew8hHQzzKzpASZTPgSgoE9QW7J9DLxPfxKkd1Jj_j5C-vK0fPjn6TuUXDQQGyL2DasyxStSzgolgJWLDF8b_qZXkKUZT6LzkZ7XO3bH918pg-iUAv-m3WFcThrntP11XymOWeq3H_3z4xsJ8HdMolsDNQsEy_rQ2zZRrdHwUgE-tRpwc6aArEhajqwlYOSfu_1QUv-BG4KPalgGGzMUo47v1x0cAf8jdiq7x1JwmF1qx7W1D-Jc6T83RU2GpOxYnYN64hDgvgPqhgowmggssGgvdXFxzN6H5luzCz5h7RznvR9FWU-64JaiEKyOZD5P8oKznyKBhEnV-RGs0LZCIlJ6I2Pj7Xl_KXS65Z3FlVrPtDfS-qb6ynbBHwKAVbCtjpbWwnlC0QP22yVA7MZFN9zfHRGyLJT0jh1JZKyQCQJl6VhYQZz_mClm7NMIuxgZykHaDLv1pXuly2R1TBlKtC377O6Qc8tY-FTS_fQK1RI63lLU58qseuCXe8YoUIIT_nttuRwaXGMaImL-raM4bobt56yPTmFZV8KMWs0qLhuvlDosKox4wnAkxR7kWdLX8K_uloAbjYnXP2YlLUDUz-ME7drUI_Bg7uqEGmH_42V9eNozHdaijgaz6NMikOI9R-gjTmGApEb0xTskiZT1qE52p-xigYWULOQ33C5I3zEgDBye3lpnrhMsX5YYDwILHER30jEEW4z28i1d9sQYjtogfjK22ztNBj8EzAH0bp3mkP1Sn-OaN7PsBWH6nulJzH4412wIjC70G34383tusBqhp_DqYOoyl_z6x-ynqmPPz_yukCTiITGYv-bPQKXyouempEPJYROeZIPKqTNFX-ApHDRNuP_PmCEqx8Crxkq8H-Pj_d9tot56WvwyjCKdoOavkgyslUy3nulxH48NfQLaSMloJ8HP3mRU772M6xGXM0loPODZ_hx5YpcWDQGGKWKyITEpepAKs8tmfvxCZYz1KLJNSo7a7f35AIaam8CKNA7v_CwlkjZ6HgRhZaFdVkGCM4dtWAuLi2O_Lt_VatYzpuYZa9jNnolppgUIKZj3vpKxYKFI9HcZJpkoSQwbRNMpZrzNqqqcH-R0IcvkvUVgVzixQrWpd1nRUjzWYF3oyTu_Cv2h9VR4Em0xqpgZMzDz8vy-dkXPPtKouQufCgrSRc6D5Cr_pN0pZpKkByv2GXF4y9BqTl6turNHWRRuzIKg2tLAwXQSCdGs3K06_LZP7CutbGeEC3XSAaUaGcq2Si2JwP-xG_NFtofjYBglUe7NkWcCq-0rfb7CFOfBIaMJfCIAl1rDyCOZz8ESOvz-zrBpR7THfA7Il6K2r9_SR6X3_fzPBuEeRNsOpTfejfQyG2sQtk9pFriXowKZ4RZCh2QONPEdnC59YarQ_pBiRh1QTewg_ZY3qtycK97_bK83-bX8Hal_ZsZ6SnZ_VPKo9Z2kF_f4HTs_Ov7lOC5ey1GEAFBcbHkF1R6wI0H-gFGmfgkEtNTl_5A-N4Fdrp64X8t7GPrn7SfTTu1ig7tJ7RnMfOg9XNSny8KGK1rPv3Nm3KqVPwU6BL8IKMVqZvNyEsvyOIw6CYyWZQ__x4SjPsLwt2c21O571MFO3LG4PAnYAFPjcaRf60CBu3u2FboXifneanbcGkmrFC7IdRRme6NX4DE_T3K5b5nrEFysc9iLMckxE4DcO3H3vhnV3c2ZpG56cJws9ekXfJvTFw3hi9zlHPcORiQKHj7rYEXSGBsb91lXHh1A6JBXAvuhSB3wqXpik_g17P2MTggcU6YkY6CVVOxwEj9jo-KJj9mrWpEMuGbHSIyyMQu14Q7C8ffIf6JLtF8556r8YE3GgxTSKLXV3m71BOWyPxFMBVqhL01VyiGX644hobPWU-as0lKLGAStbdYr5_ljG61rgPIOkEzvmuda6eOek1-EQJMQvDFDkfsRqa5KVjz6WSD9D2AZp3u2bg25g60QiWABgBCV0DKZiG0SnYSHsSRvgHNYvSiRyr1aNCXyEAwq99Jf4FJh3-WwJOPA22XckfsoxohybdD2y4_5TuDjeYup4fgEMjNmT4UljRRNvS3QSRUAEeJSGW66u-dnIcScv0vQjfh9Bhl5mfFlixMipDAjMgJ8iGFeepO5ir0_MJw0M7wIGFo3oTJmwJpO1yiGUfm1Pofsydb6RlOE-u-hz9F1zbjHleFlhM88VqKnRbrqZx2B6seSA6G7oniGV3XEHlnH_ztQXUEAu-n71A5qrUtXKQmXWEA6ndD9A7DD4u7nRpmFsLVk_zXpA2TZYIzB0Ob1X9iXjbZtZQWzgv3XQKLnwUG8JivTo4k6LybvVbMf-zr0Mq2mLwibpJjDBmimFtD7Dw_CCHI8fImPQeeRa2Xbb1FnwWx7g886dcYl_SiuG3VX5GCkY1ueu9act6gqWZVUYGr1MHTc_5yQxznkHd9nyEbWjIpRibs8FAPo-XUNlj9c-MRNFtqfY3sofOmE991a44czqUxf95X4iU9LPm_ld8jT_5l_Ek36Rtj9qo_2-sXJvSHZuWCdeIgopOFfEExmnLUsZpvCA_wnsdU7y3S6CwIqlpUIDBnEZU-zYM7avPAzRZ2Vcyn9bn3x8wg9MZ7FmJWQV_qEtuW7noD2J8F-zS2bkbjIob_LzfdoZmOj_4O1s3EpxedornATF9rcL4kfEwr6FSKUFbVcI4TB7QjAFP_B7UE3QKyuVxON0T15Z1P16pRGiBs-F9K0HtPEHfzPvTppKe9Mu4SUaxYwuKhhueyp5UzLQnXl5USpLDgyICPnYyKVzjxV88_mKMaKI8FU5VyNOmLAbx6xaDAeQDjNrk27KiZPW3dwybm_SsChzazj9cWxTH7nyEN-sZWJY9gvZwbj6_Fae_XoA3OqWTafVin5m87xBF1NzEMBDGR1VGzZD8wvd70ybNxIeBfro7APbwDrEnDOWLL8DBTjpl5UbzF6Zyp4EiAv6axOKmfr6qf-6OB60x6hX2UQmdpav8qaZH3akz9Pz6rR7KDhgdFgBR9dxS55YKbzVMdzJPv-3On0pzUacHTNeoLA2Y6SEx7EnoXQAOg8VUWgYGtq_Ga88sqTiEeRlIWnUM1zuwjhV-JlzAbotK8sASdvo5h07Jh_EVc1EfVoPmFXHanv0uk29hJ1Lo1WlfByfNY6rLaN-emGLyNSl9WqeWURNBvEsmgX3V_To4QFgz1LantQI3tPqLOwb1Fcox_GGGqu6mV6MZvtTcKXKQ6s2Q75aCytBid33aBak-HiAE_Bc44VZMl0iaDb3dw_T4IGfpySlV-ehvMEidFCr7XBEfUdkMOJak-sFTUlksTHhtF8ABD8fKdeS3Oxvc5yFNiSLHsICE1jI9rpR2rIYAd5BNL4Z-bZOA6Nk1vlEsX2xSY00xuWSOSJSerxulf5P5o593u7OkIskPcZM875ODIKeaKMAx7M6OYoUeU2NihLhOdQzUvFegtEx35I4bO7xEG8llLa9up4v6KDpnG-hddGtKruQ8JFNQXUN3GDmgk-bun4pTG4QUwuI1iylkw33f-mJ-d7xPlHVfY2kvpY7TTDbi_Y3_BshUh7kElILkpbntFuJfLOKKad6C6drDwNxY_YWCaq8DC1nYp3hzuTA-TO1zunQZ2nGeh4fU2C2Qtar34wIyt2KILj16lLFO-BlLGIJVxWClo1VN-h4_kSbkiXFz34fF29HMf9-h9rzQLv8YUk_4U27nqF2rdpKkewxJPZP5_2OP__RN-O8VigEyw3h-AQfitPRoy7cQG3rGElcXFlAhNSTehNs1PFC70X6LSmtIsgSI12ytcCMw9hNQqnh8Bdf7icsxdM_uZmLdjYqlIg_Kdy46gacXO_3rZ1eeAQdmgC1J9jUOcYEcopCD2oUZFApEUyadMtmKB8UjMD7y8r9Rzaz4eFbthsqguE04MgNitwQukMf1REvpjpm8pd8spzkCHruUUhjW6n9QN_IQlLEqcxjlB5pu9RtzT2PcVJf3N-ZU1dwj46PduTNkPwkbOOcsFd8Hs94iHnXvX_Hbsz4CBGUXwkPIcHWequ0Kw-Ze7KSCAwHB5z6AxQPEH6YmcV9El3LNAeSoeHCG2rA8MmU420q0YLxE_1hdzCEXv2VSB1Q6qyVyH2XqT_RbPfZ6O6iLB4_VMtFBbUuY1LZe4uO4QzeSRt_tw7PJOmMhSxwMLztZPywolA1KIM4_H6pRgTMomwvsWhhgoaoczGNM0sK1BafxjJOavbI3kH13W-vQq-BTJo5EdE9pBKaotXSVXGa-BGyENSJcAT0mlP-Asg2tGHFFFYue4FyBKI22NPdN9D-vu_BhWE1GmaUE2grLeBYsa5DAOgDSWbbh7ruhApsMQN49ZJnc2oKN49xafqV4YuLpHqqxaKDng2uidRlPJgr-cJwyQ8LrWePZsQ6OQ5MHciA2YC6FLXGE8YbDJzWdLQLl2YRK9tk-VfJes_30HMtCzJ8KOIoII2prpJeL4ZQNhjfrds6_kyq2M4W8BzG3Cl-xASqj_dLa9gSS6Uv1AxmW8Vin3VrMnq3Ia3QVEkXnB6iYVtLiElqCGdTTO2Xuc-H8QbCQgzLLXnXNRUJNdGx4ApEpblL4gGJUX9JFyA3dohISJYpIHIsF5mAxuhq2rvk3xr56KydHo_QEJUyEcpKQPkzH9mFKPdnC30s-Fs18DtzzDVYIVIu935AYS0Yre_IzVo2goFRlb5wZEopBAEZE9SZMlO2oVuMLVvNrnw-L1AIa-ADtImz9V_IfYll5CBGCkN_nGrYdexRDsjl_ZCWZ87YEfTPiDUH2kNOClgDsHkCUMWYihPmDBCrFufE7DMUUtYmtPaB6RW5vNZI5A67f0Z7WUlkfn40E63QGFWGwSpQu4X-phNUd0CugyDMhf8QUKuvKva1S0nPWN5lblaoLjIuUIS5yfMCcyGoCrvKwtCdSxKXhvnSsAMmRlfG-5DF3t0QVi2uPy7PKMqdYwBB1NKMq4P7cfYeUaxApxudx8u36Lln1C6VLXASFKDyCxoNqteBSkYkzykJvr-ZdBOz-3crjTRJV3wRP3Js4ZeluFLfApGjPRoxNCg6IY6U87DPmNbIzrL9nZ07-CVXqrloJTt5lF1d01qCbTjmOX0BXYc_IlvfuND3-5fQwhyf390lb7S_Q9YV7dQtfmFq0LmsnefHGcf5-qr1dNc854z3N6fkMqGujmEz_yLzPLyysPSIsUuxoQ3jfk3TzaHz_kgyBpzn3uaRUwG-mhSxq5DcFp0HwePmhlfbIdert1I1YUqV1x1pzDYVMZJovHjR6aOTBoY3YFQ05aVzIWI83impMhtlSRhuHVNz7g33xq25j-GfndBuC76W5jhmDN63lF7pEctmnry7PSU_gB2N9kFUjlhGDi_LFpimOwfO31E_T4hTHo8POR7HCSe9p7teoSMsa7or9GDLOPh6hgPRIIpBQMQgAVZgPZ9f2gvhNRsIjFKrdZdldUswrcWlYGcGfuX9vpEHe4ZO-39t4czs3wEZhjg_3sVbxHD4xXRAfaNTDraz7Mir51v5z3-xgu-XQOmt6CS5L2zxhW_M8arJr5lqgLf4h2o851r_LDoX6Btzzd2b73CkdN-w3TARedctqfNaUs9dEr88pdZs4ysoaLMGQzWVwLbey5Q2G-ziwz5q9RofnxcvS7dCXDfXOtSf8MkZEkqZ5TCqDhtFD3z40XfIJinz8PKsV1T3ICzBCpgD-IYLbYpidRIQfpg4Mm6AaanwBHDKlXzB2G5iSbOzzlgqWdQY7VlutyVt5daNyXHDEso_IOJqZJjue0Pj5iIRyppWbcN5CdoGUYYv-Usru2F4OotJSthM42oQvWq9qQJEVH7CYCKBWqI9s63T82bymRhpSZrcSfTaAosshN9Wp4BFD-3ULE_F9YNMaxppxBNAWERDOAAsbLdb7bZ9kg1c7JXuAOoMwOtPTZVn_anLdamFIlt6ti9HgDtseQ1TFW4NW_WH4DcT5JC_qBn0EuGdGBgVyURLx5ZM7APtt3vYJ7PBTplYWe0CoIWP6sqtg7QgEOI1i4gCEjz54Gb_3Z7nCxzM1x0oSJzeT7xcHrmQgTslVLKtBnpTaOOr_Xvn9YGMHexe1iZODFLkIgSQzeKj5ErjQK_LJ-Wg8HLzYdnOgd_Hla246rd7VzI3iikx_xIzKjCqzz_kEOu19rIMrCbb8I8Xmzz2BZPEKAWgZ4ThmyTEkYYHUrw1ob6wfPDHA-c97ZH-qtD8XEYhDZkOcWkuS52ClfYRq0fL0r048c6tPEAJY_6efgvGqnHmEeTBiJEppe84Y58xuK8tvwDpme3hgyFWyrrgvM3DV_rLlzlGOPbMIza3HSrsmiRSxIw9rMDMcCWcBiuLnDw2xRd_20J3uk29K6mL3Hd9AreUsxD5wNjx5J0UwmTbvX1UWed88DmGebcGk1gn4bRUxPjXT-Ta8TgXbQ0hQ_2BJ2JPb3bcYDdW0z6KdZzpXomcVu7bNuQV-kBa2zv9o_QRA8kSIzL42KglD50ywZ4an2Muu1bn1MTZhymds1SmzPngFfZ2dc-1tybPoERZdbP773UTSWlZcgo2z9m43JIEVoLkS5IPke1RwhhC_NE4l7qP6NmfsJFz3-6kSOKfV5TFFRpZr1fenTJxOgVQDb_sLRV3YtXR72DQVLKhVdl_wS189LheMGlT4tVbesetDutNWa7RK-5o_t78whoxOxnBMnxpIIubgE4f88edZuW9YNW1f3NDxcmMQfbn2GZNFojGYEviY7FSJzc2AKftJImSZKBycm8yKQAf_S0V_0S99WfnrPGy4G64aiN3XsRRrnnZoGyCM12Zby9wxteoJLyJB-J2oazQhFZ-b9i3_PqWgkHGRtuSeL3b6aBZEcrVb1C08LL8idzocPpUKAkMsULqJMkqk1t2YnXy1wfsiGl3dyACcW9C_Lo6iTbc0Rp1lvFAH3w9txa9Ls0v2amnBbTPwTEjRGy6HfPPBrkItyS2mLs2Zg2EqBsU1ogDANeiBRjQx5aRNeroeIjmwSMf95uWmJ7ec0lywttXermjPrPpjQ3ysmdw_lxstYnlEz60jibyK6jUXaNTJym_Mpde2OHoFYPaOy0YDoxm4NgBshIb3_rsYZ2OBRLSNdshl1ByWnTQTZzm_6Gl4vGMGNRY0Mc1Zp6d0avAlj0LccWlsJdkZJeQtt6N10_4OqEhR20N9nWvdWGSkda884qDmvDntiX1eYcXcToaS9WDB34xAq28xan8Nm3ucExiLHp3e3VUl3g_DvHZR_WKCegDFdpgUpXUnzMImJ50vdQ5lIVB0A0Wci1oNd3946ew_4G4JqAY8CJhYPWStp99Pwy_s8XoqTbJx44-wz0B5odzbm-ku7uUqh4RQK2sjcFQUuyaC8x9W2QJuE0zDR8_ovqH3txgw005G2To5I_CANdwR13u9W5mfO8_Rb52fTpD95x5eDyiUILe67_X3rMIvWq8R8vfhtt5z1Ew7MCS2gWD3yNAHaGn1rZ3mRXpFWN0NOvncT2vE1jaCsHQjcroWIQ1YiRSzDqgCmsniq0dI4e2MGusIkmPax75loIk-lVtVthBrINWEyjdhh6Lj8ORNvd8KAPnfpariOTWT4zL0OAc32eFkprQtCNV-h0_NU0peuU97VgjymPh69hA0sUXLi-yYynKSxkrOf2g5nW37YDwOl0w7ACQQyL4MKt1anHDdY1OHL75DUllPERiz-6xIGLs29wJJxxe8RtGg7P4lx7zTYdx6Dqz6hlngANcdMlXmLQ7dsAWwzlfMESUFNON-jO11lsWrLe_mlOLtkwZvccJv2oKUCP-bEHPSr0V7g8PgopHDGfQ4EHb9_dzs4hZfBeDxPFBSDzlPyNJinT5lNvkVYIAAm8fTsfB0HNL1B3MK9AdZn1OVzFuqcplJ5T7Mq8lmcPmKwMtxd7CjxbXcnFPMCpiiaGikoPMgqtvgbxfKO44Ruk1SFkQF1dF8IGlQtz9d9mrlvAb6cDDLXJ1mhkU061M2Jgyfw7RaqthQO3UM_u00s0EOmPIu3rrJ5xxcvvPgeS4gqhYL5Tyteg8nW6v0CoA4VB_zhEYbrBnoNRKvkCItO9-BIR2IA94jlv_WDcKcuY1IBMHdzyqQle40vX44S4uG7eRzIvVbuE_Em4RWpxoGyip0Nb5hMrmQ2SGZWKYIXTdIQB-YewGmZb1ro-rlBKMEGCxfkNSRKrHBBl6DaxYTIh_K22CP2i02BrCpzQKfISez8S_6t7x2a4KU3rOihuUBd2M_NPu3tH3V_imEBQjqQgRm-WKnMM3nKS52uZQPoMiiNTAsTKEAYX4UPntaQrQbHFPfTZeazoAQ6xl_2Ru7_ve640VabY2--YcPSOEYx-8lKtAEUL1wLG79eWo5lMsA0WMe67MXH4x5cnWKIL3uJnP69FRri2MJ2J9OBIArB7m0lL3nVo6w1S8zQJsjcA_UgbsvLvLXuH_v9_3rkZq70zXB9RqhSwVC32LQEaSm3VyZ6uCed2369bPvVvmdBJpnkyUWKESiHvuFCEpjCIeQIIdXuw_LrwH1FVpyHkOh9NlkDLak1u5wlVr0VV6RqtwagAnCpY9_VzunXZXh5JViOl6CRKJhZxfv_qJ1e7-f7aL0TJzyh9EA2OCSyPv5jzjBOwQUdfEWOnPBNrqDDyA_Ej9U7Ynd_lvxSJkZIQFczD668f_o1otXvaJabBrta0OpqIytopxvMJ_CemEFi_o5GsezqiP9GJ2VxJNxbMUWmexH2EqNDAcNLIYDkzl-Yr7EmvC8Ff9vTwOi2pYj8DgtwdIyq8vDzY3TXdyXi54BLCD0zniideN3y2FAbpvbkuhbzJMfUZh9yGrW33fx5u39uZePKlnnxZ8KCBEge7sJnVXEoHHxuZQ0rgUaiISi3D8XSOdCmIZS5NPnuoaNlLvHcHjI9OGDh52ygKYFrtD-_29pFHBTZy5JOUcUz-6ZK7kkPBOBt9c8TU2_mvi3y45SD7HV1kGjUsQu5wW5x1f5zGQbNHXuHg_yYZ0egq38Sb8mexNFD4EFjFWSdH0-zgz-acBJWT9CQ346gU3dT2xk-8O99-JIGrlUPjq32wSFMGew8Z2LRGEZTzKjOijmymAlJ3VFsPESYq1pe-x_5pdyCIhfpFUAZ52upI02FoJWJXLKS0bWkdk5ROCG9vQdlT3ySjczuA2WvYEcasdFVje0W6FrqZZmbJ9PlsCt9xUJxGWu2_ffXpkSiip4zP2znQlg9qJUxgu3Qj3ypqcjqLJE5vncg8-sEjoU7mHTJEa7MvvSnuZYBYjErHfurqd9gQvwrUOlAZ0FOzNfm4s9o7Hcv7NwETQNWB_l2ZMIc23dhuQOQu2hCkOnOCA1S9_ciMMzrmJPMNi5P2MOebwGMZGnAsSgKx74AxGcsJkoVkMjfYEm29MOEdBVmbUOPjRTirhZ1KtNwDjk5_AN2t23FJBbrduGIF5FQ0fvaO7VOCYPFKx3oNH-vgflIZgZlP2o1Sv1NavcmQaNMIZ5dLXJf5RInsjH7ukOlDE7WHlyipEpS9B_U_Y2pTM5wGLVwj56IslebYnRVfUTZ5N_A33-_ZeAh2b9BRpw9yupGdlFCMSn-StD3ZYaLjWEdH7leF9BtA2rB8qNkPBOjJ9_YYgZ6VpS0jaLJg1vezNx6XirBBaeLAqEyqBFi8WTtWlVeLrZbD_7IIuC97hQ46Cl3qM13vmeL6ZW85RPnuaSkOWnnVqeVNtg0PKd_3NbqlnvEmaTjHScFqRZ7eEZeMbAiBBiednrwqKsOAdn-YDL5WPqutB6lxBSDXLL3jSMt1hCKqrbsQghKOVar25KTuFWurEeUqXQqci0ckSObwf3MEz3wBZ1--lvOnYwFQyCNG3A6rvw7ckY2MusCZhN4xetlL2E2rPqR-HvwI-LWBU0D1DnZNZoyoIdqhHd-5lmOEUuniUU_QATA_z5PP2DhklJrLDxozoyRTMgDHMMMJotnkTBtMBuQqZ6P8YN7PxEs0QmueWaAg52Dagb8DXBSknnDIlUEmStoXbALK8hSFS53bYezED3iE_qq2eGSqNlNuRXw5Z1U6XeoB4VjItsOuZCSvlTS3bD-cPWyAMKFowDc9_LYIu4aktN-1JyxTBR4u4UQ1eVlX6cEMELjhzlaaAoyKKjjE29Cyle8584fzC27zvqTACsHaZqfIAl_QSisKIL2OM5mQFKIEOVfp0prUhCjWWbqtStO-7RNZdRSp2_sMwvJ-Wa-QAl3Mo8_oosndam-_V2BTR6dQJ5qAYkUGa24-jAF_IEeNU7VUR9gOf1HJNwLANCNhFPK2m3J7bR7PAAo1r_TX-oapVdT55CUdp_PeTap-YeWgf-ilWt9Zl36qtgEhrGfHEME6QOb3wO0eMwR_0REm8o5WlZWEFnDVXSYx7t-CFmxGXWfJZcm8Keyqy36OerFgVsl84MV_LAdy3TJApJGtJN3CxjONAKXQsIZCfKTZlrgDKHtTBA80IMB-g7ZzzRPNklc9R8iG8vj587YO6zyex8QmV6sqdq0WDidaFOc0X0YgL7QeLJ4UYjOHic6k2LIEMiecZhWpTpCYPKXMQioR9bPL2vICSHDoFk45bdBAs63rf9d8CONW0LaCoWA79_AWoEWArchVdTaa2XVcZ8EKwWcZx1Tlu4gpXQREtxlvHrY-H_CtwHI2nquT0tHPCD5h8JHlmQNSHvEePXLMBK4x56YiWv1WVeb_YSP9Fo-LuV6sw7HwzhrdW8bzzsEr2ebfOqm8HgjPQQ9xUNnn69OnaTCykoi3JqX7UuDqVVtfmiI6GZtynbZO-kfqE2JrFA8FfwtsytVP-P93VdVpb2sGxwefWNxTs5KhGDLu22XdVaqMZCVmVkAMydaeEwPMz68kjYGZGiYZPx6INFWcO9cSurG6qBAZVAoU2xSwoYcTZKDYcSg1ND3OPqD1RTD8EKxIN5kYGRf4tn8I0vEerBtj3IJM1YjrncetTKo0gT4HOPMST6G31kJ4h3Vkw8haV-MfewoAN8fXL1G4wHfn86-jWVQATagwduVmuoyg3sI0uuB81M9YezzJ4LyoIzNW2540uhldkCisAI3efht-tAITP6fz2Tep84mtn52xqXEfZ2dSo7b3dldxLJ-XT38PNFzirddPCgmxzN9gyXSW8uLTPDdQkWlSZ95KkydiM2lkMqeUifWx4N8OIl2GzzZHdLJ1UB1VYKfIvBu3d3iPQoyo4YIwC9Zu9sFJpVpm1f7jbk1yxVnJlp0w_stYHz-Wv5cUn_uT73fXS8Yey2o4ZK2TZWsHGSYQdtNLcO-N5xKs3q-tGpGlOXkUW5l8nbmyw-hsLgNLZ7tU_pwWjhv-tUjfjIn5qDHojC8Bua3GXZsgpb1AA3EJLkzppv4bBVPEWgfOi04OylbTbYslTGEXE0oKaRl69KGgEqfSQ2c0VXdHh4SsnFYsyeECYvmfq8FWy9f21SWwyAe5xK2dKcXHpdQsnWRlBrs_-NpEHvDmST4U3rES2N6V4CngjURx0XO7fEap8zJ979L_Zl6oxn0xWxwwE79MBKYbm7rWfd253t4TjrrrPtJBkoC7gz70KHPVM2P0CndW8SOXHlGB3jgjEGuVDjotKr_zb23-Bm_37n2OzA9wFGDjEn1nYOGtqDqV2J0Y-A5i_XAEWMP1qdYjXGcirOI2exyPLGGcrAAFqkOV1Cge82pL23OIdxRRbYI08umdFxpuuBgF-0NKKMKN_Z_-ijJ1IoNEUz7gTBYUQAJt_oRZYQPccf7ENYQ6-AK2deXc2eenCmnLiS-qKnNl8FIQ-lnMWxuVyT65e-gLGw1Ge6DqyA9HKncwt8GdIEM3slzrh8aanpm2gtQscMUh4HeU9O1YjxqoU6MH3UK6jRqno6KXa-BkSbwpw1WzFb69qti0YU9iGTkWuAf--erZvmLpy87kq1RxsjyV2KJgZRBGMf3ODsphJls22UfT_6OmaPVDQWUz5YtRWavUBsYcSvFXRnA-1eQUNNdznMKxSY4TSik2JNqJD_G0BoNkLUoCx8qitrZy3Jz0bDB_mNkzvsfP5K_GnNr-h6PU2r6klgliIiLINh2uDnTxWcWHtMORizneB93Dka2zSy2vwSKaWdhmPF7mc1F-1ZOQUWpPTWsb9MejbFyoHlx6YfEiJmaZ9lKXy7aQXVrmc5IO2cdbsbVt_jgbY1YmU-w3fmitntiJceBwj6XE5O3MWyjhLvlSbS4cAL24PnPoUMGi5EoNfwKNRNwDmgnI8xGaVkTVoxmPizo3gn4TKIUHPT1m9YWdcgsMDv2_ycq3OlAJ8WSikzoUXQSvG_KHo5uCDrWvSeP2mYgZBMFHguFeEL9UV75rbrV22rk-CyD-G2McMwie64oSLRir8_qgClYjVCiUidU15PDbBq-tsafUn9g21YjRiG6gc_cvgZdd0CvXKUJELlcuL-d1LdCJRBdnKDYgYz_ggEtyq4Gey7B1_QFU_Q6soOZeCg9QUtC0lwTUA9vhwiMzT-S6mbPw4WGB04vtOHoV_jpElvEftuV9WhPGyiU3-G15mA2LcZbxxrh3Dxoo-9PuXgzKCzAfAxYit08_hsRs978cwB5ioyximVRB58wIkkW6ZpYWg51JMDULNtcmdmzTdcrkXLNyO86VjrHwIsogCY2SYiyU4jOhFAtAattpmZfZHeU9VK4bRyiHvdHEu0bBrFvkLSvMOdaTmyvrQZbvk5yvQ9nOzSdHJKAYtuM0PR-QBOAXl85zeE2iBx6-XUJMEgQ25jvsxrqm6fPQA_ozc6UQx0Mk8NXCOT7WyUQmST-l7KV_oOJR8IP4aBTNkDgq2vHkYJmw7WJ07SThWRI5K7PQNVWd90Ab_z96026riunJSTLi11Vd5lY-HH8TRguIEPtCz1h3K6an1Iouk5oTPSL3T2gL8F-5mPZ52XKDTixfFh3-zRF0C2DcrF_DAd55ECIe0BFiMwJuU4zQ8YseV2NIxERfrtC29dGvHabAp-VB-80ftavOpNWuCYKmUdSSOuYC9vVK2tLb5yGhamQTLNeJ0OmPnjZYziP-J1IynVd8QFTUcthCQ8O6gUEZfG3H4tnIpnt0ph5ZlhEovzD0O-mPqQRzFZpJg6OflsSBvt4txjmfB6kxXYDzLScveK6wVSDm71fxweCvnYcVvXsN-0RyN0EzKFbgfFmZUUQZwnoT7YaxA07xHs-laH7BFfMdG-3OOwwmvs4nXum1rKSzSYGJ1voBE2fVchtnIpTO1T_MRRH2Xqbt7QcK4L5O-422rPaUHonrOCr3wjXmcJOXwtQgykjKJyrPIz0sb3kYlq0_DgZbemxG9wY39tB1uzDbpK6M8Of6Pz-UqYVhCcbmsQ447RsHes5RChv18D5b88RSREqmZJ8q1c_bdvxN81auzsVLMg0rxht6V3niK6jbqI-4NK6OxXrCT_QsYf3kvwgqMLOasrK-p9y8zniaWWpoSNY8SV_xgQsDrWQrjoZ3RTkvVO4WWa50pgaLj51Va6cMswD64ac-qzBJWJ9ygHBxKa16DroN68bvASaDsWmktJ95-EnHBlsPOH82yYP-LdsDvXq1NPBbZwoomQ13xYroViDZFNMKsFRFIz41rlYV2lkykCIWARiESNOWkAcTKkFL0ylTenwAo7bDZdu_au2lUW6QsOqadDTzE1gWV9hQX58XbPi5GuD3ZFdRS_UaBjWj98wGc8JCreSyVdayywaY-CSF7Tk0LDClm9zD7Ix5FTONqj2ey7LVg1iN2fJsbfjfUU1lZC6sKNUNVHjqpXhORZ5dGFagKHQYY9plStWLKTL6o2T-whBD8AK1fWITLJG4ribgSHPC0mplJ664ckCp3rtpJuFM1uK3ODx2PX1iYviRGdCJxq8egCqIW7m6GQ2C2_U_PxMs4P64UuFUuF4jlMAjF8vHxv6mgNu0EYo4ZKVNl0xjwCOwiq4HOWIMCitmkpeR9r8rzNOHAAPb__aOMYhjbiYyl1g9_U3uTvbQQ_SbLOnskK2sQ-A83_UeKySORA_gS_pk3CggIzm1pxasEbhfBqitQDIMiOO_7_Lhv_0Do5c7j1xsJIRKq_JdEqb40-hPio3EhqjdRnkCjb3bagb5Qoh3i76EzA7iFTUGf9s6LQSihl4P5K09PN9n92cLYYZck-0UBuIt32IkIzCS2jNBhGekx4TWZfqlnUVRKJj-cid6moeZDcuz-cTJRmYqfUymRuD4dD7yHcQc-u2AiFiLG1r-aM9rm8L6fXOzJJptFnOdkLAZhNEXpPe6cg9gjfpIdr8bPFQO0SvSp1DmU2WYgJtgDdTCIvIIycZ6Rd02FVWIWYHrZvrV0MkLNL3nepfZqi9TpI1frwAdG1DGPcUFViIDC6FUh2Zcs9wMc7b1xiKWtlN5ZOmYVcwtJR9yK0BQGHSOArlZ4fcXiWhljsVAczbWrOmO4l_HiuShOGcPqUTwFnR4Iv1f9NtN06Ld7hT83ia3IR7n_cxCXb3afE0E2EeWs9fR1bMugYZFiM79md9Keax1ROGzAvMzagpKYp4yzBo0NXvwiMZfxP6K4xzj8JYk5aMaa6lMG6ewr2MrIZpr3kM5QsRIorK8IB3kFEVmbFyqlyWMLDdHVkfz8o_chEVaLQ7onOPaeq9rvXZFg-VG3gt79t3F1NT7UulAV9wTMmjt_3e3DdrvUTW67G_QmAwYmswmjjgBI43eiQZ9HJIUdJilhd0as3fK9R7zC73BcpWbDSFRVOQAEk1HXv-07qxYU724PGYMbPp6ov2MOWFLKMs3zDtuhe9GslRTVGTjMmLEcuONi6YOZg-GuNO4yEQbU89-mJlN6_anbmljyrRL8gnSA-mNSS-Mx13O4ko6VOal_bTh6rW_Vh92bWBCeM4eHe88CVR0THaBc3elvMSmQW1Ug0S66Hi-MxgU8wq3ur8DkXpaV_p170UIixWhDaQnHR-VLoBM6IriMGqWhGuRFVHkkWh45RPelI0ogMkBJavWk7ujA5OZ7_8mDpISDZk1LLcZNaIRrEQFY9ThibdaSja3W14tnoyZqM8229mm_q1eXCoI3_-_UJuTey-FU8GVyw7SbRoUaoLhuD0kCkqzKyG0EETDkeIK97LUkivpwyHIZTHFc5qVpaDFE82T9UmT2eySJ53hz_GY1VSX-MByQCHiCj5z82mf4aMkjXf4_xtOrtEfaijy9EBBoCiMKkrcT3rxgafPkuxgmokufO_EKAd89PsnO82LjPgxhPsDrXyqydNJno_BhRbgt8yqrXbz_SZ1NhafoL3--5AZiVLp2xPNfvg7549y5ZTJz-0_5mqTHKk7_ZNHqAXUbEoyC7_sqtOIzLW-qkiTobukRRMxWafFeuPs90wZTO9OQS9qh3edr8qYQKrEzqmm_fq44w58klTfnevy3PlOg8FXPr8uHcEe2K2mSBahnxYlWqT6Yw3ihKRFxpMYmXEbFCHwwgRC6oZmijbU7VCqpNmPPFCSdbN1RYUPyvWnwz061vcy6lkCVvDyrazYroj-EEiSKVbD-8ldyCaOcEpAGrKA04Z7YVjymVtJvc3d2c0eLa4VNG02HAwygT_PyxwTl8hzT_CcX6mWU-_rufjFcivpIGyfiugXXWuavSDi_sYupzb623a0ZPCOG9zZ0KmGCogNj4qTJpdklAkZ7Ylv485WeGQuuOQquil45cZWMomArQKfqQbRYSwITHxk81klvIfs2yFyISsfgoiDPuRPmwMDcNviZyWHiyfx5v15M8P0G1rrSw0q99U4fqKHiIDDCVWPPw0Zi6xGXke5MDebCNE2DGer3J9yPsZNliLussZg68Zf8ch0h3UXExc7BP-n3HMmTCjvsIWLV6veF6nMJR4JEupiVJrvJw0e0BRHEi43S7k1x8Z5Dos-kyVUjThOgY5CkJucrhNclmqWRmtNrIc9I4qfEM6fJX12zG1CJC5hfgdEGtCFdN_O9MJ2TDqN9TP8hQCwXj_Xh8a8t8HSSRDc6C3EG2Yub-p1d3DwMI49EiE3t5bdJZ1-RWebnb0OSlAVNQCsC3JNfmSKFzfFSYFxxyS7DjO21eVovs-jb9qyLFkQUmpEk3YLF9iKpTUgm5cHPUIMqLY_kq823Zs7OxRGHWWkLgiQ6Z_ULCZWtfEreslnoa8SohrcT2HnhseUqqJ2Un7kZkUEQ6esbhe5bA9d3U3UF-KSIRhEdKNCsXC8w5bCnRqmxW4FDsW7qWWVWOI4Z_kv5Bd2aYMgBnDzfmyPQqVpSki1h4NfEuvn8mkrXX8zP8kphZVx5QapSlaR2NKe2EP2xWn3EG9mmxoXPRMNqk57PLHmuAPUqASaGjA1a27hoJjNA64awRbCBHdBG_e6hvO_73slSjgphU_q0uy7_lx8zuTZOd-pM4-pFnkdg4Me7OAjr9yorIP8SOuuOc0RuXjbQxJoTS4zTEc_QC3-kmIuq3Vs5-MelvNg-FcNHCyPUqLTAGudayd1YE48j5E5dgVumsF0jwhi0TD-lbODPeQ731Uu9PHU5ZATPGgVUSzzw2wyCQjBSaTKp3usLTzjRh_9AT-RmEXko2QkNchGpDt5kYj2bIuKHZaGgI7LjEZjaUVY6K8XrS_ckpfoOlKTwZxmnZYLd4rkZAuM9cpPnk-vLqb9kE91Stx38lb8JUTqboNvKgSINxSyqmGKzdYdapPApFg2kyVBLNUFeTskWOBk3dxQ9RrD8ZxKeUTawu1AU0s3PEDJjWssolFBiR9oIAI9zWZ_e7A2QJjTDAgUv_Hr--kJYcaxq-KRBL_MYI272Y3rnP0MSZu_WfMsupBwHIZRen17nP--tWfGISt7FbX3QN8vHuSm_M-igAsTIUqvIgyGVt5zZ7EWKmWcs2nBjZQLaa0Ar4QgBXLQQPgMpgTjZMSII4boBfk9l-UTt3XLWNJOeDFz-kMDULCPlJVdkA923RzTiCDoSzgxvZh0EEmMva56cMX8IYzsGX1tku6YOalKTIeX8F_rTLvYiQyePPN1RcCD_pDBkZnbJVBh4511kpm4FVT0zwkzaif_poBXyJZ-YLkV4D01lzthmy0YALAJTM84IC5FglDdTVMMSvRFZM_hKI1JoaLz4iN8K7fBXHK07peEiYGxcJilbH_YbXR5yHUXJ5GXfDVeKeWLNFZzrGrmHYRf7KCxL4cU_gOu4dzOhWKteIEVe8noVx0W1Ke2huwK8W4-CEf_f69cbHhkybe-tND2UiZZKLUviAh3cxGl0ZwFxyMXzY1fF9CF8AE7e_G8cg-ZwM_Q8yclCKdJ6t1TRDad1iGLYbQj6sZIbbnz3ofc_QK_5uCf048DD6C2X4gSwzyNR3q9GtRliDcQ19wUTPsO63z-NU4zRK6hl_yHs1GleKlYjKW6YOsrhoQ-eb6kPC9o2l-jJJiHK-lC7gj97fx6EwTlqp6-VgklqF0iXgsA-mNS68ikwnd07WVWvYqRpX5BkVVgOhTBri4qPGh5f1viPLC5kCmPzcvvnDbnCGNS4SlOP_oN1E6OxeRRTe_yd1pAgDXzwXcoGuRZuw1Am0TTTXoN1Jr603PUkNn_1YLTbsDfMo4gDXZbwOOq0ezKbi7WpZ4Q-PFoIG3HVnM6eZnTGESI-DqkdFmDJIn1ha8jcUqGfFo9hGGl1SC133XShsL03TdCuWYejGU13-8cd2DCFPWp8I4bT1JsTkNn9sRx7lQ2kJdfs6zxoUwl0uUG9_kz61u6XB9uau6Q4dOoX0tH6356ORyL-ylOiqLhz1smMwBu9L9GBXUGIL-6707FF6mzm7nGtrKI-IlXk01GbU5ooOaldyYtw294rCoeSZV7FRUa0MfmkU83fun0uq6iMmHpA3slnqcbe5OdCloL0BtBm7PilkGWMjKl4LASw7vPtQjjIfDi6uBSUQsUQbt1oU2ebHFwew0QOgPgwdDmgw00hWcI_BehR4ah6NExt_VLGtxzGCAsWl7bZuysn2POMV2Ma2kNU131U4iizYFVTyeEhUD_cjuod2yG6zctwEoiwm8PYbNsq74O7vLPHLkh708Cd8GeTXNaBxB9ZUt-s4Y-wCkABp7Y6KZjdNCRADSbuTXR2OPc5q0qZHT2lOjP6IT9N2NfX1aWBSKUnI7kzRP1Na4OyaO-G3qynPjMgpL0Py5ZDdQ7NNuKuiFxK6bkQNS6DXSZZT48_yafdyMNzA6Js3blNJ-YdUT9VMEIy25QdWzgIRgXNjHD_lUqbFQwi5ui3bbP7I_PIxQrGrknR31J3EyzIgwPgJ7xYMNYMFaAJj0gaKb6JIZ0kAbjPs_b1kYR05DF3XU7G4oRyr1QYqZ5XvX0HiTqxGb6kGS5R4RHfokfAi496Hq94OTez4CgEs3viVCrfp-qjfvV72OoojiwM9W-6XOm9vS_rJNab9jQ0dSgbuPr4bWn8cU4YW_rn-hY8lvpTyXsWPoBquxU01Ddwd0hOcz4tMV4Ubd6xiGMJ1xj6YsVK83H5us0CvUbVR4O7vkouOL66zzr-7ZldqgWYbppPENOiihJMZ2XGYCogevscDVmmZaKrOA8KeLA7dJ8pSg9Wd0iQ01ycpcrI3QizqXq1cOnq_bwlY0j-5GmcKYq5pl1aqWe4WrZHaKQ7jsvKjfYPXocxXn5dZnzKnHw7lqr6LQeRMcm0kp1zG2AzuJ3KWKFaL8MyyIIi5lwMzyc0Dk3LU-yZp_1Fs6SZfyz5XX4Kievs0mVray0L4gOdRb4HYivNZsi1L3bp4cnEWCYtxNPTY8MIon84CIbvaJXTkEI5gkr_k3nlaBo-83z277e82rt-O9UxLOq6MZag6c1Sa4o22-WrATwIKgQTBnXqGu6-RQdW7NMLoZ68zZnHycTjsauHSxf-0VZREdPfE4_mGD24Ys9a3CBmgdeXntKh4kTTypUVqsoVQa5cv1szra3q1jxXp-quYPTn4fiTzh7SriusMrXsafHrihLzE0meikTTyUyB-DwhsfbCiTsTPwmR46K-3NnlC1sJ6orhSkR6oWw_ZysmCuR4nM9xZeGBHFPcU9XRYxhbCqRiUPqfjGbAd5fxa7Ex3N_m2apfuRS6xNQ2ZifBXMhHCrgJdm7EXEaa5-yfktJSAl8WxZVPEk3ylSqSzo4NR5utaYegZkhBZ8TVCD1HgdHxJAilN3qh-0iYGJwGDtBXYHpfkD0BJl7APNbbGn33oLOlvxc38dW7r4SlSxZm9IUo2u9aQfUz7hHkoQEeXKtgxd709F0ReXUwz8wEGiJ0hMG2GpvQw_-Eq6Vl98Nufq29VQA_WrQgyKWQiwdC1UCbgWP_zrvogsObywsTTPM0dI0aw0N91rK9KusMHzDxaHGjn-l87OdH6I9nTE5moB8hWg8kg1p2tmFEG1EQQ-edNfnFSgfnFedrfcnEXbUBJ6Y7YuHvAoWUccYIvwabPqn_TQzHVYYYRHHy4a8JbdNuiZf9ldsQy3oAkRRt9ZuQZgW5qp7Xh54MQmVImuNx9M-LrTbDYmKwYeccJTGq9JaGFnwkxcxIdyFz2oxhOfM6S4H4BFmdXNXwnoPNebZZJJrkyQ6sdosTq710qECfC-40KDmKMRQjQE5kpDc3fCswbS4GkyLzBzNMpB19JwhyN0Nt9_repBxNz52dv2OyNksOwzn6O6PUeQfBZdeccmp-FypXMNubgfzCLGIClM0oimT9mjHlgQoRl-DSgWWlNASy6Z6FKmdmXLIbEjRPO379F8t-GXZcyv9SSq9zX6IbeuLFwt28i5ElCPvbS-FsP8JpAArC3zAjBU_bXRTkfJjTAbp0h07nJFGMoXs_ug3KnyZattZ6M7FtAqh9gHxJflf-aJi48ad-Uad6vHDaIwn5uS_JsTpPlaojnOFRpOo72KDRvlgJD_bTx0NiaLwkaKZtdz80Ft1KGdTivx7fMbz5x7Wa4xkGSPzLPDG8kRQZ82A0xYV0FUPvC6XRNdZI05OMcHyZP9wvx1-jHAWW8t7r6tsGmBvDELy6oGiOTH7yDvN6nT36RjvxpHdvwRLZ53DBdjHrTIVo2kFLyyU6hnYvRXVxxOdeFfowVr-dwFGImW-sBtm0v8FLkOf2URuoyv1LkI_ryFT3y4R-7Np6UKDyixUY7Mqk4M7fvin07JU-X80Uy6vSNF0HRbX-LV1NYZBGguFewfZXS-2OY0QithkXVWb-32af_7QKA19vAw8pWv7F3cvhj6QDm_rGLRcpMZf-u8wB-oOMvtXUMUYkSvIO7P1INoWXLkztZVRNKMtFXodmM__8TCUlmOIx-1Sxkj0m8H7ZAybNfaeeiA3dZ6saNjZ-W6J6kxegsiaKZE9SsKhDNG6akQpYq1pk2In0ZJD92__n99wuaodL5ulHHR92LhqN6hY5facMHEkG-xMsX7Uj9NP5sJEIpnL7vUFXkgsxraSaUv4bYqs_imYZaLg3OdbDRDqqfoZPej8CHF7Xnhsjfs5iGUqr059g_pe_7gRHwxzH027Q9PH7WVN_Z04xnakt8eXL514poKKr6--cm5ZZuhF-dSmJ7bo4WV9LXToe8ap_cSj-2S8hgDQkOVmB3ls5Wso-1yaEMWvr4yqFwpZrhO_Tm6Ck9rTDl4dyv3P730GcfJH3-J2nk1SkQw03Q-At-hkq1AfuZSVilf56xpWxRvfU9j9SBvwpfZtI92JAG1oYDvTMTd-nSSDjcYFlw2yHqvMByMiz9oULtEEjs9K6OLw2-FcprROgZ0lME8oQdSuJHIATm-6xZHw8poFc0aTM9F5XKILjwc8WOzE0J5LSIpmqO4I-4JOlo823sHLbncLUrnfg4aHS8WtzP8sosylYxvUHXyJNvBGM8qU_U3ARQj9PoW7uV-eGxbn2oe7vnGJBQMO5gd0BI9WqfDbl6muIIotMXqfRJkZSKkYb3SUnBx2C35-um0Hv6gRJ973j_Zmab8YqmxPEvutG3lQdWUw_PWrJj7XSziz-OkSTz7NQ3p9zSGJhUiQXxzE8KkQL71tpg3nu3RwGtEVmb8CxnjawxB03yEbytxSxJH-Z4QpCm0zH4p4IywwSQPHyimfD18bHT9vMoB2vPjsE7S6570YMjX52bS9I-S7HhBffLF19pp3JLVTN0AejNBhxqZbeUnlhJ4aq2gSxCTvQsf3bqGue0xvIVrBvunXyd1RJ9pRNXxBzo2yoCNE4KxE80pZe2XSRYHWAoWAmYYibnvIxKmJFEQe3a8D9LTx6JjCxSLsF87l8_lbRlD1V2ZaJaRaIeMBkyrjzKDBesMjTRedf5b3Vwv5R_5tNRGEcV_dcVjeQzbW0DhjPkvg4H95sjMjwU6zzbZGGg1xrczyJDQ8IiLCo6NS9TNqgfkI6v9pdJB056zVkcJx8ubEuBkddc90vMBsASzOQZyIlM8wCjb6y6HSujfndKrOM-K0WnxbF8JaX3M5OTjMHiJCCSPn4uovuIaDLEQZUHdNU2htroqVV1QDV4utDr9qVOJaKK2ZVwpGiFcjgyD8dteN6sFx-8zdSAYvGHdS55IHzlOpcns6_STOT08rfbl1GQLyRaLqT8sVHczkxCdDVJy2G_QovRRqpyLVhSc62FJYmRwB4DFhtxR6U4GOjksvRlSZrBa_p1ud3-JlDPFuKU-THZM82R2hMV4lpPdjMOMK_BHhQ0t6Kj4vT5SH0vU9HSMoIfnKO3CzufNml3sG5AnGOdPgkcEO3NrVSjuQXO99xfHBg5PdoADYajmpLbqVZONoy7Oo8QGKK_4IaW92Nk8EOqpUJLkZSE5dX_T9eZig-kCjwz1XOtU9GGHMH3FkK-zU3hFB7RJYoQrVVqxjc7DXLiJs0Mhf-leE-qkmuoTRXvkkPKQRQeSzl11HZUTLeg2zvvgbaommwNSUs4-SpJUY1HKrfMHuMiok8hKnQde8JYxW-N1wpG6jFwP0O254l1lJIFJ2eVaharCaWmpQ-Tfi9iFkqymfcvKtomP9xEertZ89DgmYnUECVqyqbOH9ILFcvNt_w7DGi5z3lajvdQMzGleUC8jvIjXxVT4vOA2cTn7KvimjrLB66k0oYvK_BKbD1bnE5yrvb5TI5ZvnruXVIarY9cR47pe2-Hnq7fU84tCIM72XU9YbkaltsQpLqWDnssoPrV9LJEDH2E3ogdyM0o_WjgZ7Fi9-IlLCC83NoxiYEroWoj4Unsqe5koTuIvXr_uFltoKjaszRKipN2yEibvPN3VDvYVvNkZbVyIUUhMdxuqqlE2GtZkPbtBe9eTCLJriUh6QT3ycRrqi7slBKZfOzNSdgwJJbpo46uCx2BE_egaaSDvFF35Iam7jhwTa29Tj3GSdIz9uywzjSOrOPSf6cWG2rrHKVj3qNRIKUDT4o2zc-lx-QXWHpSD_VdDcVnRpbOPBuFce6LHd8KMyONLkC48_CIufTPXgsBJXZYDA0VZsD1e9UI7wXub1duDYzT-atpxjXXviafDaLbIWCsN0_iGTBT6xTvRjO239Gi2eIGOZ7FTGYnvMHhOWFX3Nu5mzTLXASe-FZ77cTdsZuaTZluHMpKi415BsmbvOva2D1LA5aFCPtufcwmBn6rbUccGdJkHfAK3ic-HsnSC4Rty7jqH9L7eLP7Vhl2BzswBuWuxtDZp4YXiLAvcDCTPcUdbMvndInb07s_bKumm74UxTtpo5-0A3hnaFRjKraXkvBnYJqybxjlvaiduDIjT7Hw24h_nz4XxVy0F5xt6F1DH7jNJqsQGeuwZTQ_b5NAU6DxAyLY_wBaMLx7IIWFA-KkXDpicMrSVPhoe6x5rwfV5OjIDI87nwFxj4KqmKXVio2WFunS-1gTdhpSiMQ5NlxzxAJ3ugw-Rn1M4ciOCM-tlWNMtcrY8CMOYV_BHEshs7zMS4NyxzS--UiM3Dg293pw6Z1-__NfCcbQs7ULFXj97sjIdZON_uu4pB6MMhsVcoHPMmaVBjKHnHIK3-_0kTQfDZkgKaC2cMd4lUFOW0NbyE4ElP58kzSBo73LUgfBeqeGTkuCdF4MI_ZV7DPcI_PE9MXGIOYCk4gkFOmUjjn6g0lgZ9VPVQKc9soYQVfUkittFpXdx-EFxvNwGTXC9A-ney7WTYpBHRiF0MOcd3vambmGqvEPl4OuZG9bfrYA2wWFftD_YoSxcu2amoQZCq8S8y98cZi5JtdWUGW9KuuLFDv22BEktraEVOQzLGyDBJQchh5Z-qEjyxZJRRZd0gym6fWAegKAwa_JY27JxljRNHYadN49nvFWevk2MV6Z0cc06fHeEzIHvVvlZbAGUsR9bic3p-OPNwySv2My47TIy-i_nP8F9kbbtxvXUjZcQKUTXMSDKfHzd2BJy4zFViJb0_BPMBqums1AEHx2idnqiIn6EgvmDSnSWSsrXLPyneMzd5TtwoVF92jqHe7l60CPolMBMkuGytBHw7QFS8dJKzsofwdasGHvE0Srn8c46P1HUP7WrCyE5TKw-Jn-gKtJxcg3sAGpu9oWu6sc0eGA_n-jToNtUqNzWP-Mnh4clqzW6lzDb9JxTLOWKAqQz4kVSQXOXLwnrBOzUL8sPt25RLXb8-TVv8tk97CiOv8D0d53_i7ckspAJvOlCZRW4Ur-pkqkH3C7YplObQTVYHpJxVPdXoDeAltlGxXie81FRve4-wZ5KsM4FC2SdDsIvrMqVieEX9tvJWzMWWNF0yj0ZWej-y_g71f3bQHQ3_Sqq1q6nBGT2AraZRVfywmXfK3xh6noZHHtou7cld99B6BOmj6YXHPRGyy3fLCTM_zrCCzGqTxX8IIwVVlvaAKj3Z2VI5XF_7myxqeh5zX0Fmv3UWFZGssyn0q10ntFvi7IkytABvMuMQyBBovjLVojXcWpXEZpeMGh165GOkidDAOFgVK-EGkRByOx3fc3FsteKVMNRayVph1cq5dhWJta2l8nO3TCghwX6dEb-Xftky4z3WxauoF4DMDAkgdEc7JUNwS5v81ItNuvN-hUmCvDX_l7tUCV2vpwYt04X5TdnFm454lm2zM_dz6U41u25XA7cwP-jkui-NIxBkCFsXW-37At_-yyUPTWNkU3dmdJROQUL5JbuP40BXYsPpdeuOwdveyI4HBoR7E84FYMJd8XjIqBC9Tc3OsXof0DefB70A0p3p1qzvZpwMhm8R6DvCHdR6vvaqywUsTeIzBUaGttBsG_J5_zPzxq31A7XuASROrJb4wCAbqPPSpk1KCqkIxiY19540whs5pEk2Php6bOYHB5Js68NnFs-Zd0dze5hzVpyHig2MC9zAG_3eUYSLiKcecmCp-dlkagqs2rB_9CKjdd9X_1uv7eIZ0LwBdT-58Q6VLODlMMGdiij9o3Ivb48i9vaqBMHy4E_CdRGSW0tztR7wIvXFpUVwUT31ZLxe1uw5nWUpL8HVJRb2QNPcQa_7HFnFt4VOEBBYGS69-2DD3CPQaueaeysgBYU9t7HXneQmr-Sx6hLphuNpe6C9cfskU0HxwE7Up0cnQJ-zQezf9AeXeu00wgFJUsEb8zip6o1mCXYY_zl6zHSK5-qYTNVVdsKiBDxPpgg5Y8a8juLB0hJF4i5MxCQeMFSc8ha58KsxHI0TxBQEGpC0uXU_18eY0-Zfpr0kgn-plOQhVp6DFM4DNY8p0LeIwvXJUfLFQgeePMjHJkWSBNdDBms7xcWCS6GxxJmsf0JZFEtXEPPWO2pLxD_pQQDfUgVW8qNP5-aasoVQsVH5_BHW8sgF-bryiaWgEIJRp_rZHImQAKpwVpMDXIiKf-cuKZZGUOvZf14eR1UfrXJR7a5GlIdPlazwJ2ll9IB4Xz5GiDVnKlMn7150pcjx4LcZannEveXbkZme2ombx5Q4o6Q7fXie2lusRA3EBQ8ivFyAzeZBW5sd6PZfKFKKjoiCLINt1Ut0kdBB8OE7PNRJmZBapw73LHPxs14qAdXdSYrx8BBGuC4Xk9cdQTxllIvydy0gMuV7KuaS5BzMfOTlqsPwQEjCH7ZyQwoKeZRVQGVgYCdws8GrCgRFjLnTkyjven5RGl_jqlSayfgqmkVfDkgnEJSgvPFfxtKCokyN0ZatvHgdhm5ITwJlnr0OY7wTVqOqViHh1XMLCixyRvB7I6P10AkqTUak-51rhaleSy3fWLjuH8Ekvds3Su90AV6MZbjfGHqtZHja8j-HGoSMGVktLlVQgBN9O8Qg9wMmIBJ2za4pQgopDgBASCN8wKJtDMXcHiF2aMOQzG5qH6xkGYut9RAwceUHkQuJra7c0QITN8DvOMzrbitPPAl3_5vUcw2vXYKzfsvb6LodFjvywKgPJCugn0A6QhSMb9xI9PIVdjKhEFEfwkcaPXOxWi3EuNXtMLHr7EaoQEcB97DJ_mCXTfv__hb93I0uRjMjrGcBCw2uHZVG6h_z6l-jTFwvhpV7oe6cD3uzgm5ss3p89Jm4n-OsBFGUSmw7PfIGF8j2XnRLNpnCwj-Re6RARn2Fi_5mZb5RFIst5EZ7Xshc3dWJwCoHBWb2vIU35RPUTV4oKmM7olaqXOWdDIIy3DoiKIXbWLNcOYqEUO23SFUTUhzjnXU0zMgQG_najdvczpOefkjlinMt1mukMQy8xKKBH0DDc_YRiHvvks7VGPharKumENFXqkpLmuCMyq7nS4EIMQT3UivTKHJ4ApbgfRuiTEFQfHgFYF4UYYDSGPSl3kfjIY8XW-WrvDmupbrMR50PtuFn-_YJ0qTjMxTsPnqGs1TeZx3UvG9EnR3TyTyu2tsKt8HaY59X_GWJ5lyuNCdN66aUw_EVd64u7BRxrrfoknIdIXsnnmuVBrSaFqHuU-6igp1ws6oBvDcZcevS56yixI6Ytfip2gykOXNtTdOwu-LAHzghQs7fvx-amNJmLFDSIA-AzygrtJKd5V51r0nKiFeBxbl37f8Q3ahtbZLWxD7luq6DVycNnCb5E3pk1_sY6duXGP1U8UeZs2fNS_o4VlfXEb7byO8AV3V1IRuHwB1x5fnkOAZNqOy_M8NP-45Nn5D49pOzUDmdmbybQzk0ii7O6-YvCLtAaig01iOwdD1FeY8WWz_VcXtwUx5XPNW9ZMkkNo5AQB-eh18IClDRoPUTs7h4LI7Y5Lakg3brL-xMxl0vPfXROKv4a_9HvapQ3euOdVn0guImjRAGX5YRsc5z7U3PotFk7XGwdCPKdWVkIzohSendTICiv5kpgRnUndOYVId6rG1Sw_MddKaapCA3pip01nnHLb2ArCmhJNnSeiQP3yW2BhfQvIBsPOkQWHR4nVqTc2PPtPOTcqVuzmkXvYpoQJh5lvdVyMS_-B7IkgXUzOSOPoUjLqBfZtyXaFLcK0_cBh7vN9As7wqiEI6U1si0FqxlY0eKcsvcZtNid54hAj5Yd13pVFaqI-LspznvTfTINr9Lo3JoKAkB8kAJAaNT6rZhHae39lEwlHn-XA3vy-Gz7acxBp6qFTcPrdWMA8-miqGY9COj2XQng2vbZoTdmbA8cTgLqwF3GeRBXFyXJSqRi5DZ3MHKOjrTCgxBdkPCrfen9D_MTO5AfH8z5oiRx1hxNo0vG_U3Nsx92xMc8hoZlWESwnJG-p4EZIFGIxR9MStzBsu88o16Ru4GT0QF7HCZuOBDuvpLnPEByCztkqSfutbI4L8wgUEVeoVm2f7HB329rG2ugJnr59KmfWqsDLO4rAC7FBQDqGYyHneaP1SxgqY8XEMnAZxLb07ikNoYTWzACPKEdnGUx1gJ3ekN-mJl8AJCHwvSkVjk9V2k9K03s802NKtSLOwwlDIVppBavOLo6mqO83cek8R0UiOFVoFHt3vrGnQ7YE1eYaZq4f3Hqn132cnZX9MhZaLOh79ekWTVmR3rrzOpjNe2USXsLWRyjMILHZRyYuzB-BZK8IrbABUPGQ5KspVc5_zd0kwkgX1FqLOx37Q1yTl3pS9LKa7B_xZhVhAZZ-s1DPBtQX_9Dl-pY4lbr9lXIzPnv66pUdiggT8ItYuhIPKm9a8SXcVF5B4PJMTZzQW1lAHzOI5Nfg7MucEVC_U34TUM4du0f6MKfRZPVStmi3gz1spDgeqJsa9F-oC4pPmnHFw5pFfqKpwsnaUg0yyHVo-4mL7mHsCrWYHVKt9R1xO4uEXI91mm4bt6E5S3ijiE3yElWDNGORG6kqpUhxn1D7jSloPH5ybZHroNvJ3x7Bsy5GrtS4O4_afdumT3X63x-sxJn4H8BWkC964lTw675QW7kl5ZbM9hiJzbOXjyvZGiZwmU9fX_Jj_gdkpWfJYisVocpIqnVcw-k6iLh0sNfmj3IZ-Q2V6dopSZvN4izPeD93Xi2aE7lPK2w-4-n9fzorLqDiH82J-hX5mfSrVm3U6gjs1Q5KwFDv4QzaFSjEm_I_ZFWG61m2_MWBudnHNyTI_9BjHgqvf_0licgcNzjCpMjzg7Ge0yeKqYBGgSLQM3ow5xiyYZz4NC20xZKjXh2AjWtrrnJ9hFSRRO8lqjERkOTmG_ANjzxeKlaLzz0V6KAxzBrf8f3yp7pI1u7_cnIbCnVBu85EjqVtpWJoUPRASosZtj8Y7aT8KsgGmtmeq7NHOUVEpZvLilf4QkQAVLsK9JIc6pqXuLDOcSFA1L9Nk_TDpIN5rSAGg5EDtWUW3LCTfoJD8_92q5pWPvBWfq-QSlLhUXyOUtXTqTV43pyOaxsHvIv18L8r10dbkvY7T_E9q2RARaFYyzFwjtSPisJI5liHH0Gl2GwlWdCZql-ZTKZdkb2fSGBhnGDuQqFPxMBEPghLi7OsaUopHdv7DQjmG10J8rpDNqxha2c7iYko6oQBMI1-x462xn_UYJI7Sh8HVSHU2JZRc0p7vmC1JeyT85ZwfEXTlUrhTTJn05GkpFSYXqTQJ37J4sooBwRUkUHw4JeuDd4wSpBrY9bx17Kv2xq32LPBmTrGLszsC6eXRJaT9pSzRSCOffiHH5WBg5l9oTix8zPZHSbxRFktU_UJDtCv6BLzoQzgGIJ-9Ovi-_Y8rVRxD4kLVe7HMBf15MN1dKEhQZa6qmKmdBssYxYyz3nMoq5EYOzp-XMo8IG2fat3aX5Y9SfQGwXLaoJjFzNebiwAnRZrNtymhwWQNNS1uW_Ub4Q-lr1ivxF-nTiba6SM5oy_MgzHlXWJGRAO6kGheXlFh8dRo5FXGH_RYNrMi8HMbhyt15LMnTwDvaR0Fcyw1LZTIen5-vch3Q517liOjkST-EBmPqISi3GEEA7mdkXQG3GLgYwS9YD7PBlCPLovDfDkGdKdL5duiubMm3e4gTLGntUsao_fBCgDqYGvIb075G7bc4rg2XHslep8FGK0SCpmvgSnuBahFgbAls63bkbxmHhkPesYfTJE9p5fjc5f1P6mJsWY6QzPsvODZ3OGi1qCvTKL2RMd-bEB3Ddt9DoLs4XIaLTgIZ6SIoqgNEFLuPDgt_J8OwpMsPRss0AanOMtMxMnscIDZdpevNW6Ib_I-_q5hMHJV1BYUbGkYnXWpgJFGAeA2BSSyY3SlYeJbWreaETzpZ9wAL1JnnfsPVoouXHYGw0jJQXlJtQVvH5nKuq2C0YHk98uFcwcv1hLL7mRTc43K3lV48tbwn3Udwe0143eoMFXgheG9W9rXz-FU4dc9EHKoVT_tNUJNty0K_v5wNem6Ff_72aTMeV0sxKWpsPuAbT6Ke68G-lUeamhwGVzQrXHsRKIsyLupJV_6rjKznpGr23X9g5K_1SIIw29sd03o0cfBB8VN8_0Vp8XbtdBx5GYhrfYkvUxKXQEec-c4NaLOMPNfeZqfQLpUb9JhfkSmXpIeXnvQeUV9wTGD3UMj1aoZrOVDYCrZvpcyJCO347Au8IwqxnAKYVIfVpMQGzy23Al3leD-pmm3GvdhflgJBnXRYtc5cFD61s1OXqBC0pDy3kxk_gXIwVbk0P87DJTb2CPZxeTDVHyvqFokSUjP9Af2AH74G77Rsv4CIB3ObHyW2I42un_UadssBhhfGtftegZMbIB7vApiluuXsK-fVF2ykL0i3t7Ob9uhC53aIBq9JzmxhEF90P6pQWdYnabLLiga8ei2tO7ikgmb9FDiIRgLmYinOij78BeFn7Uo_L-2cA1Y-qhDoy6HaZGxmR7Xp0E2LhmUqFowjgUzVi2lEd0SWtex0DCF-sJmyzZXAAIrY18W-uj9De2WDiuuYsphyqHl1gDDo6VA5zhBxl1wA4wSewr2BQjbg9rVmwFWOGMrU8KA83vMiOhnxxmHFrW5iIeAPsTylRELRvV0Ap0AoFqk3Em3nyJxU2bUqRx6Tvwa6nUkzVA4E9tq8JJzQoZcFP8z6j3yTU2yCHarEkHVVVFqLrSzv5OI9IDLP-kmNAdj7WPmpy0Ayrc0u3P-oJXXOgaSiN2fGXl8tILLyHqYbyRvO9bZvvnXtqkc6f1E5_TdX_y5qNGWimyLXqi5rN3Er27DLSMpWkY_-7uMopZZ6zw54rVfpezuDX5pciHEn4hi8m9AV8s-vgruh7AbqqHR_OLD881et13jZqEC_pjyEPyYxZgMtHb9Gm3WDJsPFdeF1t4Gmqgmj5sGZawGEc3QrwK4tIcp3SGXMoB-9oghFY5JU-k7jXGgWKPZANRJcRq1EsbiLIjrc48D8LeV9KzTWdaotbtHXd2H7MxFR0Eec2MtnXzRZdZyc6QM0OKD6cmrOeh5MrPfX1ZrvtffAViheUyY9-97FM86Wwq7sKdJ6x0jq3eeKRYQzymWutPFcioJA8H5td3PvzWkfaO6XUFuUAur12GcEHaYyQrdO5EDBukgKv3SAy9Wxp7K-tNGJ1nXoK-vOcB_75taqcSUaqCZNsr_kX4XmTeM7wAdWEJdXI_2xkpoB3mO9EZiDnIeNSNzFRELa0_zyveobjqMxopgg9-svfREUSqwz-LPlHhe300S3YdKUsB9BChtJVyo1kjUazpkmpqc_66B3Td8RoNZ36dJPqC_kYC9zciynJSrtbltabi1JevaLTphS3SFgXtfieFWQ5wHwHU47ec8l201G0N8RIxp_aDJs5DkUR-mEK35m-_Ae5Rv_9z5Y1MgsVqiQDPfL13hQ_GWthn_EESNpTJA__i-X3DZWLWcYOSxOD6HDVSeH9nC4NTIkQDPv6QAWOJuNVXcOu4KUoc72-y-C-JqBvo6LvPc--LKqSXk2CDSjZNYKjhhQwIDVhUj6s5Xc5juWa3HJ2X97l4XYInh1g0TecL9mqgFyDlP1lU9eCnOf90x2t3m8zNl5DpG5mAJ7I0VdINicLVOkE2ul0Bo79hBS2h1oXwEoFHSoahIi3fJmaifGDdyj7VkoZHsz2scpv2TCipsUdS07kTUMzp7tPn0yMJjLtJZJ0lM0HYinIGyfrSoKUjc28hi0FDGJ_cVxDBOKqkhfGWcku-E_p1azWauX4ZYKxU3UHDCr9MLZ_VA9KVX-Yr-jeCE87esxTNqHvRZunbGhq_cmg5Ifu13F-fBjryHYRJnf10X4KaWBZaVpBfytFZW4PQRLrBBC4C-U5U3rKBq_79Mb-mCd04NYxrEtXOrYDgbYcRrKM4LUyY1AQdLPa2s-LMjHhRVa-e-fcAO2z6XaVbYlPQvMpPGuQcuapiSQY4lYSp4ES35pqoXbFXuJ3-q4g4rrQgXBnNlASKeoc37ktYhvOXRVXY2I9OCjkQzmRtrNPX_ekd2ZY2Hj5Ro62N4ywILgHzbpFc6c4NmW1iqFmlLF6S_Al4aDaeBSk8wakM96Wi4QqT9JptzxkFAAy53L_iZSY9vtCWuESDc6fNKiichQ8iWY2QHs8cDjKA3H1JDxfZKRJAQSBlHUZa8g0Rjcx4aIKQg7sSgwAgXmMNyYfO-x-PhoUq6-wvXSCLUpXbrNoSP-CLkGEJK9EpE7pNgAEclNq3qeMODikaBOg8NBIOcWRn6ssLM6cTf8EHJ-xBd_5bDpN37O4mNydkE_o53p3wfqXLV8HJER_r69ETko_Cv5JkN91juRNcCFD2jO06V7Av24594_1bqyirEHHrfaX1oXZym0kohvA046cWoMWlpnYiuxKOqohMoDIUrLLp_IWXMXYNQRW3QczWJe6pAjC8vJPOUaYWP7MRh_rswSsTkMdl7th22xX6bSlJp4sGKAX6UHVRhNaGm8ygsugkvosB21VcyjVA8U4jUaz0UUf_LnmcwUgOHt5Daog8uGkm6VnIvNAR6-qCo6SIVatpI2Sa8L749tsKh--epf3wpjsabbjk-RyzRgEgDBwl92Pi29DbzFnMN4WN1-yGQQYrb89zB5CA4ZeP3uJZOeTO_XoL3a1dtFYrm6sJybP4jLhc1m5W66wwkB_JQ0DQ4-ga7l94y9lXQz_X8P3hGDakxEqGj-ib9_eeIgf6o46-qgGvBdL4lMi_WNZCdongXY9whNT1xjSBhzpVKQ0zD0lSr4ewCudBDp9tlAg96IMzR4RdEekJ5G9DuJfFhmqTQeyssNT0Jd-9Q-xjG_QiN9nLfiurMMwUSIjUbUSm8jcr0yPmCu6lQ95vEbJb_oVmYVMpulxvXiDYta0GvMxn6rCtO7zhVMJ66J0D8KFeWbqCvJgt-8WkOemrxK9AbPulFiu3Yj5mU9A26NKUmL0OEYNcdco7f-T0Jbbqr4SJnUBq154euTNDB47PKc2RIeE5LWFuzfRu7uzdK-De5-15BxmvgoqNGwHzrND9x4kCZ8NUiZCN9zhcoTMRiI15T4TOgvkmRaePPWUngHhdF9uyoa2DtIrfimSjwBF5UQeuPduHYD66tRZTZchg8Qwel5kTtKWLaXf0-NczWfX4_Q03Hi0QYMMzdCi5vlc75rDyOB0ScSHJUYmYGpaoScBAdcXGykf2GeruAncj8c-XohTE09NF4kNTqv31dmE0h9aJqejOB1KGfiUFDrPbejEMRrlAhsJRU05HiCl31NnwiKBIcgm87uleP8HW3PIXdHtaPaU22ntTyN4hLJp3kpuYUtjOo3ChGw8res8FCi-jmdna8Stlpehcc_u1QqfEmw5yXnZKnpYWNcM7DAt0Oy_0pN8j7NHJDegrK2KbLO7ZTqV68nz6FDWpWIsnQM-pIsHIoE4zVhQ6jgqonCJ493OsD-WU0pNobxT7DWr64qg6vwuFffV-pFhNsCuR1OeaVITnZY3fmVhsAJWnDulliaz21b3f168-EiYXJxA8YeUeUL8XGnSxdWBNhmzXoJxircANx4I_27Tas_OvnKnb01aGnw9z97rcbE323pbEETC7BRIt8PijVhFr9IDNVOya4NHLmeSr26s5zOpjonCg6ny56Zmt_OzkhBmqo5smTXNNS4khsExorwicRSprz7c6ONUMsu-BdUY9o1CMSUhObf7wiCqwEx-uoyrlCuWSwqx4bzb_kK9IsWM3XxO_nIOkCIJfm_e896VMyelm9a02rZpaE_B7djebRCcBYt7LsMXtXmnbR1csWRKN1oL1Cy2X1gRFkRchE299yUPHAR8sgUud2pk-5L-r9AnRFJdxcCa_VP_JzFg588hM0tfCuHXi2sITKZC48BDiJZ7hwudnd5UQ_MzSjloUR-2bwzu6FGaiCmyRyzFYV38m3BP_aiHH9lMP_cPNzoarKl1-ObfrEvH_m1CVxS6_3qkDmk-y52IBx05lyw18k08d-WeU0_Qzpz08B-WgRfwWe7wzVyZ1VIWkZXN9AxcQPMGZmSovwzFPUVXVBSeSPtCq0BStnuCwdwvwjIRXXMrtT34NZhny-6mUo0IHJi4nvhJrmXG4tRNz7ZTqihUEWxH9y_onI6Fsu7pKScYsvwF0TiGC92p-MI3DgxuMSeGn0dx4kZyzBOKjV0ap8rQfadGjQ2WxAVCvOudmyFczyp5BSpKhbd_lGlD4ZFEwxKylmoBvb2PUO2abUULn5oEPN3TEznH06-FirmYR47GWJY1-kNrYulV1UOTvePFYovR3gt4cknzsvOd9FCmYU_RNj0o2Ps-ySR6hY3OYrTuh9RkOOLJSIhgqUQlv2FXHFJHdI2yrWe1jS0Kq_tls2o3_PP2PcSkQ510AKV7ADJngKvfo88-QznYpTtEH36SyDhkzeXNlQOUKaRYEaaq2z48HhQjnIj0IDzsyPgqT1q70A1XHFGShUxmGOStfyJ6luRSAHT3jiZhMPA2nMpczLMvYkk0vRXzP7lXgusUFGhmaL8xIz6beOg0jVXtjIbBTgRM-FUEnoGFW9Gtwx23FNQEyv3JDK9HRB1cgO-HVnNIkwcR4kcGDGAh_dxP-DrHCeFzd1DqgpBzzeuVZZge49ENRfH7RZvxZVLAw9ZMTX67EsEOk8bSAXEmSY5oJerKoQJ92dCdjcOLIIEEo7QX9mYs7BmoQg99EyGV9DVDhfXsuAQdQqj0zsJCJmym4GYS_ySTZyOoM-Tr1-9XXG5tyhmH923eDxgwCskKYKrF2bk8JiJi7L8ogyy4rH4x_g7TLOCuLYFmZ_CDVwsxBlpOy6mFFLPpgHiOUf_nXSiFsANKsCALWH_iHs8Q5PYT1Y9tZfGRs10CNmmKGFRiMpm6spLIuzRPNH6CWD8csBEEJYbXzN6XWvmYdSv1Tjy-Pn0bjOZPdNTtggBTnjwacv70NuzKrk7ffR8G-QsY3n7EXqqQOlV0uOynfeC5tYVE1bMQl0DZFD3TBaXUCeRBJIxHhhNX09RW_ky8uXP92yUd60Jb0xvBf_wFvkBQrGmI_XXwGDAbiZa_xZzUreDgAQyF_jmgdNc0jj2_jb2aL1lbZPL3gZK6bqle_vJWT4CzzdxxDKFRE3W4QeIKfL4T8_74XNwX5KVVNOOYwpV7wUS7Smca7X7dCtUlArKBILQlmpJeir34B1BS2xH6pItY7VqIYlcCuBr7YJfG4pu_MwubgkBMGCGATpQ8v68iypIphyRagTWUShj-xCJWoaf6Tcn6wCfCcEfuNffX_KRHi0s7uyQzx0eD7i7lqIDGGyASBSUoKeqvZtiwfmO8zG7-WcVm79P1P0WLJGclvy8OpO1RRrG7sN3W2MEkUmxVpDN3V-Ssx0fJuE9RR9fgU5sV1e-AZA8RakORK5UHXj4OJw76Kgsplm85rvalikKUAIN2gv8RG6753IEf-NYaqgGdrmSl258cGm7jj7rjm7NJMFbicD3o3LADRWS-hyt3Eqba28Ex83IYxDnW4hF4XdOZZh76SHEr-bhixcVuRwrFFNYLupmG_tS8BOEjbYaf29GfRGXYV5NEaSQd05HLzVpTQpd128Yvm8MO7gwQJt7w_tsyjQFXPnv3iHERa8qOC0yZ9eSq_soMthvIAV6joYDmYsIAKivFlPheSIcpR6V8Fv_ccK5iaJ51KEzBXTNAl0Vq4m9WVKeAhn4coFrY1KKXspFDxxAB8--RbNh4xcV2oiCquuSL_py3yD-14o3-EGujjkKkU3D_ZAIg87th_mr2aBZUo2M1QZCZ3cceNfQEi_p-KX2epENXl6zJwSeKbAhdY-GckFrJkYYVzNNMXDsgKPYdKPHM3kedUfLag-mCIQefhv7aHXS19jWJwXEvexyV74jODjZJwK5XNhSmtXXGO44uiMPZZ0zOfq53l0Tr-a16ee8dFZta1PFZWvMtTXj7OnZDxyvDoHUFBXzh0Rw6gFnJEApqSyt69HWq9hkfcjkkYLkN7k6rVbD0hVlRHRAqgfBi0tHh3Z-RPF2R1AsSiG-uVJHoU4E1LuZ81eXvkuNXxpIY6HN39cH0TueN1CF1vG0V6IS02yiJawZWOcNIOYF1k037MSkl-pP7s6YzDNwjbm8q7mWM6Trzm5K0a1p1ufb684VfpCojX_7XaQQCiM9lrVA7GEXIEvdDYLw4vhsOjV-m_dhzs_CDS4xqAu2w2WyuMOnPHT1vSZCa2gaw-gRbecTq5Xy2Ei0WiWbGiWXYYi9B1OGYblnkbjYvGNYfWeIlvTKKjKqOLOWD4BuGm__4JvTw6OFiYeZnXOpdxTd26LD4ZTxNWcDGNWikCvknqszM2eTsik-sD9AXp_OrCpbeQwzmDrg7QSYSvXG-xfXSADKQcqueIuPQzrvQi52aRi4TAMxtJVHb4fvdQ4TrP1LgPQcYK80jax0VM4GP0a6dsbYwE1Mbb90hFPv9GQ_5Ce4ZklxJOrns-i-Xqd-74EEdqtwJmZu5t5-A9ACHwFBzpht5qh9BM0M52SHMjGp2XeTnWwh0TJiDpcHpk6W7Uuhs6rMGTEDMJH3FXW7nm1xtOccL0hNM9ufjoIFpVFpMA0qHHdGZrErYJYb2XIQjYtm40H-D1efw9FbNHiL2L2STHxfExEkcICNdbKQ9MHNXunc_b7Dd6DGtHfE8GRafRCt_ICs9GaeYr3nYclGaC02S4xngrdQW3EUJbK544RtOcQgpnBWfpIcc6p2YBBXdpYw0HB_1Ehk48L5DQ-vDkle9pbTvejsbsPFx7MdiDuw0X2oZgvEwD-dGII6GcafKcUbZv4-aUl43tK70vyooCxeYAiLjvhYe-Ye7m9rVaOkHD8O0znmvAyOr8Hfljv-ePiJn93RqrpyDBekLSHelCusTogjff0R2ztGkBYwgresgP2pB80SdeI28kptCftdRxCQJfjOcZvav8WW6tnUZ4Zx-Wz5jP_12zifJApZb7xDmVWLCBPlkjrtUx3grq_qXxb1yGZhYkzqc2COHZhp5ayqES307URc32rt47Xfz0TOXEtzi1zsju_KT6hAiFwWpny-5L1OQsJS0QbvuMMoO1iNgiaYKm41kL-nKP9eYJ9bH9enKXSFbak-_3HAEl99GYJhLcbM7BGFo2oioVd2NblRu4P-75_uxCvxNDq3DfzcP-4ocRzCwQEQiM69jv6o53_fZDJKRu1uHd0uGI7hhB9QKjGUEeP671iCbKTfH_5Si_qpN_JVmB6eYheDFVZ2sIP3-aLWZ_wg8reX78rDVuTrQhgWiW6M4ajPWGBOX4BLnApuoBF_Hwrlv7_cvnPiOSD-dN_bC75XGmbEy0Kb4EDjlXoHcV37mbR-Cwqnsm1YhXO0l1Ls2-RHFVP1xkAINZT5C7c2vNk0OBzEITlhrUIfkomjF6yzPF8aDwg0t9u_ACgL1Y_8oeYF5w380Gk9yvZB3an3QAKxOtrgj2tqTjEJKXAf_dOW1qNgdzX6TM4v_WZABspAl-a3a39ESto75lXfT04wfkWmf0xScgmb4FSYA_dnGxqlR3_XsEudqoBz4lrGdK9jST71ZmQx-DPpgk54leH2SH5-igIONyuMuApRRxE1SIA9wm16pdTzMsNXcC_RNuaIg1UdP5YvmuTo03QYmmMA7Q0VdcT2Bsx6A_w4IzaqfTCbpaT13SXwmgqUbmjYdbDtpJjffm7BVgifDBb3XHatnyd4oRL6nsem5MWfQfKxkm5QOxDD61ThJL05D8mmgldjTK4qZ-PPFK-T_3xlJpWEjdecr_6SHsz1Rj9drFeQz5MBNJtngEzVLABNSIRxPvLZIMI9AIRXe5p6DBHzQRNTJ8UM4j2_btZTNqZuluRWOPeUAyhXdX1zr7smIp2RfFS3Iw2r5UIqzL4WsAUomyGoToSco4yMPtT0jYbArh3jj5nsFY27lri9QpmGZ4sOC-KWX5dh9Gwk8dH6ZGl23zUtBHmNsWFKZcgvyadZowm4PQanBCM7EBYh0XLFEAg0mUoudh9fmz6_Ugo6O1_WEdmcKb7itLPo-b1X3SB9wmRkIB7e8xWjzbvJeilDi4qY22BJ4WjSz4duvVH88pQ54wz_lVnp5UjHuK6G_6BFHquNVCRbtEdzpY5aCC8EsJwItS273n5frrQ_nfWK18rikYUHKRNCDSfiRCXjnGYxk5jH4pDySlwq-SAFaLax4JhGxMgdwjeyqzqQi75P8aXTcbBidxZ2JJRBV6NGMrou4fkoHqk6g0IzDDATarlA7CCvnIoqQzxGlPbUefhkm2yvE6Bay7vG0wmfgSRRn5duApqPNfmbytx7jwSkFTm5KwSm-0ekSnPxNhSjWMIbs_NrBCiGeHoDfNzpX5c-n1y0veTdhQRfJIO7_zIT0zTFUgkgilcpZxGtiVLQhVivYeiU5nNUN7vgHdMoMYYxHY_V4gQZHTJoK17mY0a3Vd-vK2f1jV8w1u4puPaDxB-QeyGietlMSAvr1lBDC64bt_x5fmbQWIrC3y2AGf2GJYUX00XzmJY1mhrpk2YO8kCkmILgLG7RvUeLZAsx73ye1TAKFdHMTEe1CDY7thBvaS3f82YwspNaOR27Xuiz6T9Z50iGT_IzUJzuSlIoH-_3SHv_7Oa8FVojna_gK4pFQOyaTOJpaY_YZi_30kjOC1OcYfidKppM14anLOvh5HH8lnrHP5rqvmoP6uoOJFX7KqsBVk05h1hp31g7yQo3cE_uvRQb3Mv-WgRNqlqbUo9JJ08yx4tfOAHGpILuim7vzHv8KGb-cHqiT-hrrQ31jxwb90AyMgx7Za54XhFAbMhx0elE8v6U7Sb1eXc1eEcoNC4P-R2eRTUKeXRYjumaTapNzw3JrcQ5zTRLfUk64HicDTJc1we3bwlJgOXi4Z1XVmOVmC5OQkhRFp86thV6G3bTDXZW6maBojNuf8af-xakTChk15PDIvItmAIlk4NWkx6WZACQXuihpJp-E69tEoccl1WSt6MNYkAsggt-F7nbJOvtOCPZSpK9YijQOOyCIO-ICs7X-Hirw8YJU1wVT1qGrYfEj3Qw5LZty3smkyIXCTrNm08Kbb9fkbLkiQFVPjMoPT-TM-Bqeyl3QYh472mjGJ2RT4LoayUcsGce0RMk1Mj1NfjHQjb6v_XseSIfjJo97dXGggyNV7Tt4UcjlY7udW7YO56MIEICHb0-pFkIby4QVPZ6wxIhLsx0OHlkbIwcemPpNjNTRPHvMfSuTgyLIOPS_CeA2Z3HbLbc4MS2NfNGYV_mvO0gVQFK2Tu4su-rNOi0Sw49-CyK4BZ0haN6d3sikveoD4qqFRZ4BQ0tNrDHQsBR3yP8DCS4RZ73aq2espHndPpvTqGuYxphsCY3V1_NFyqYZTF4c5B6TdJKxeQfgFinS8bcoslcMBtn99xy_g3F5ax4jkv-E9C7mJzDtHZaFnlAkqNqQd1e9xR9Sl8nEFn9ls3TUEVKG2SYXOlrNHJgUCJWELN5_WIymC1Ir8QuKXHHulEqvUt3az764cSF3QMVVwGb8jYcysNikd25ijt8rbU24TfQAnzAYTNPMAQtz4J-O1eMJ_KnfIG45x1UHzFDSLwooyRMs3WAYQjUwc4Lap_9BuA7Nyqr-0mgBzGYCswqNBIbyOG3MYDHT6yJoKvaTYMMkT-IdQvV9Xa7PjyzMO1fZ6KB53Y-2RxZ7MC9vG3xh0OeW7zeg1aTj7nwAV58vo4S805iTVVrohT2M1gp-r0r6EkFkl0FAZ9YbFKqbuFO-T6EI0jjCsuZxvNb0fbNVzaUr6mPWY96PjblxcLj9ywRcmcFF48Hz6LziiSwA-IqbYR1_NCBCuMhXbeGul8TYuGSO-K3zhTdJtPHqx_bfV9aNXYiI6X7Y0GrmGTJ0Io7DKq5ATctrEOA7g_qQigs7jsfDhG-2rz4ZK0nPW1M-uFqkQzD-KfjGPobuiZbIVCFoWmEtnh4p1RDkRKPiQ7twyOu3krrDBmNsBfRs7hjZ9_Q_t6ZlkKlK3xqQbDuZwmHi0EY9SAPq7nez0zY6sctdDNNB24ndfUnU_cncZQ-a0UeBnssq4yunWKhp0-oZP_i7rSrfDMcyPhARbUOR-fAnJKF6AwCfrsaShz7Ec-jIH3LDd1chPhIMRo_YhUGwwtZVGlQ8vC6ZxNutEEEApXzOJrET_xYZhswHNsK0RRZo7dovKocqOO5VZlue9uUfU9ZaQtAk4oa8syWegRNONZ6P8WYE1bCMVT4GY_xLxUH5aIm65FS25W4g-fcO0AAii3JKNwkjjn-qltsAegRck_d6-Y5Wu2WoD1FR2Lw1EcvnXpyeeFN2DiSXOYX_oBm9g2FLiS2BtBjwoyi2_TgfELsqOKjAW4ItTPTf7WLaG2QHul-i0HrK61Vb75udulF0eDI7FHBe9k7f52Blqx9pf5Ljcn_CYlNCNVrUdnQXxDAcqG_4GBA4XMPOosvRNLSnkyvvxOlQAqvqSV1MdT9PFPxzQJI2137RgQIvP3INy0AcmOJPomoZGAPDdx7ZYneUeycOc3jpjeMpM8s-vFiwZOki3plXA1srj-hgiBs8oC6Q855-D9UNFHR7Iwsf3x5jhSemZFmqnJOU4kUmgSshCA91uZ5I_AVkQ34xvOEbMGAzX75ktw4Wq2E2miUZPkeS0bMC8MRBqX29Pt1lO6dRdCIQFJgOnFE8GLVdAgIG4Be32YgJL8xR-1dVkT1yQA-d4BG1f1Lrkb9syBWRBaqhdWRG7MRL2RGWPGnhyzvuE1OOu0hyZybEyci15tjasAs_Bi_-9rEJuQMdpq002-E7F2E4h9MT39j-vte4-CXUZHbD-om8D9E2Xt-l9PmZCCul0dtM7D_TqZcrCFUSJbkTZQO_4Jd5mMeCjVzSItPq4QwyG6hi4pB2lshjykqdYbQPENDi66oaDF9gx6EzOt4xUBamg6LMYy9-bFkO-B4ravQh4Neaftu9NQKnDv7guyxJIumhphZW1kCXYFhauAUHoR1XCP3ev5gQhsjPnhCovFQU7g6mmykcOieMmMgX_yZgwNHl_nTUgB1g-SjzMnybhIq4SQacENY_hFdPN8ezS7FbTHC45nPv3UlS1gVT1laG2vKLDPJhEtBUgSFuMCU9Bn2skwz3qECObjF4XsbVmOQMsNsA2mQ2qAerkVV13D458QXB-4KaLXDXnZy_AAJF8_dEZcy7wc1kNHZL7qo1_dOVqc-vGWQEv-sCfSBRXEuEby2mxPU7h57yJMT90KJL3Eexf4lCeTQUJU-XpIAJMhIJQ5vk5mohqRSJrViGXT7Ag6HBAXsbY2lc-yqx5AKwhTxYsLpasXRYbYIr0l0vDpiGrVs5_HMLMB0_wQN2VA1mhOcIBtRD2F6ijMeMfXtc7Phnkna8aIPH6YutH_RnTqEpYGoA7XvUoGsH1Wa2LcC_ec2AF9yttMJ0h-xWZktHjeQFx-esfFpAA_ZelBOOXy6eNPO3GiOF6iUdMmR2VBQU2OfGnSa-5Co4HwLw0BKl8iVTn0RujnwyvuUFva_wzPQ-UuFLlafCr2jdVuJITHU_QlOnarGIGljnMkqgQATWEoCYQXaxrIjgm-MI0FA5A5559EYvbqXDj8re1BzmJzuJlA06FLE84XeLV4uQHGVEiqfwiyjJhD7d9uAYWD7KC-4v8hmZYIxzOzzmVRFJBlJu1yJrqAN6s5mkYj66LQAT5E-cB_7wxrZcBt7RzUjNyn6n9Q7x3vUZMZpUgd81XdTHmg0jKJchOokoQEDcL05kN6VaNy7sXNG_R2MSqMqXyva9D8MBEsv1M3qehBP5BAQs6RM1NsoivVzGgtheABJ-0Yl-BKenmpyma4oE3MHswODWrKQzEdGm5punK7YvHIDKnEA6lekF63BnNjXpOyzON4BSQS1b0Kjvo61inVEJzhQjKe3EmpxxqZvC42dyZdf0rHA7ljKbnLa0AVCJzxO_t1wOOjKkyFdr2jcLwN3RiaDBPEDG2IwlvLe68Ft7kuZPoNqOVITX8HYlOXJv539dTCQcL-XvGsH0osS1tZhAYeAspu6rL7Oo-HjwYELj3FyLu0ywa1cWdDLImYcOn_wAvfiGSTnGsr8S0lt0HG4hUqNQf6pbolruFsXxLqy7m92HKoM8K5sEhpmh9je5Fnhj-tFE8-oSRVj8zSOCYENGusuCoPVCy1WOLJ4UEKJhnpWM7gqfZOitHkcCoY8KOTxpG96pBKcIra46EKNFHNYZ_Nf3sozWvFzPWm2kfQQWW6-etyQJ8YAXToaeYx3OhM8E3JKwmZR5YWMmE0wP23mfgKa7Cvqi28oPnJz4bMR5ZkVJchAo2FHu9N03owWUWg1yu1B1HxpJAZjUpqm9Nws9-1OszavvzwnINI492r5YriizbymzFW_rZYjnY5lZeaR6dqcfIbk9U0Kk0GcTxDTaeC3eVjHERe25v8U_2mDO7xVEJsZmNsqsHOp6nCn9WfpCeS4HQGrY5hHTN8spsNM9VbpqwE70J_iGRkOj1PNxNJlzjLx_-GuyxMSU2qffwwg9TXFzDYuwAP8ueo9LiGLg6aRTtuboqtQEeVRJMrJENsCP3gzSI95FppNdK1tJmSg0dgxR7CsEP_NqdPBjtanH_h2RDtP6orALFm44tw6a39hZsCHwS0EQirEt1DJfmbTq8wKHgi6DHCLk7ufFdVJM3Hyff6eoY-jyOgGSkounDezJycPDnMuR51o5mWHPZhLFizpwCN5rloOmudXUWR7WKlD2-Oq2J3IV5AtOdlXfckU71__phz9xakQ2f0SVVnT_Mq4Yz3gHc6xXdqzvgLdLce9CapH8RVxrerniFkOpdg2OS-J3RKtJLupEwENOr3oOMCBtTFIJmylLEnZw3puzjmqusnxLeVcVOONpaYveHwPXC5IlolXticdpE2gHKj-tjJqxD-lVaqTYKH2S49tbeUlA5XUBUCEqeR0VAZ_n2CI3j1Q7_tCLNanKvT9LoQY_2cSpNQGt-1iVChnBcquSRq8-hOhAzBhnpYvsyzx0n38NivBYl7chflUIkSNJSoMTyt2w6SCYtn37gCUGTbJK23NatLl1T6wpgbQJyD9uj_XLUal_IanmM3wlZQeVVyAHQ0hnhwcGMPsRJwyjiIAY_VSi-Mdt73gh6jNOuYPwZNZI0ATKw_UZtaQeiR_KCVss8P5sO6KUuKFu6hbioDJdC4vQu8eJVEoBT9EWeIyfeljWkBEC9CUqyqEn83sFpl3hb0HhJ7ufsS1HYFzxtmSDu9FK9MUvfSqSjHNPnGX12RyybfAEFxKUyGzmfPma4jcmuEzERlWwjKwyWqpGYqkgM3dAcoVRxLXNxnkT8DFYlcUnDISH0gOpPitYh4PwGpb-fjaNiREJVSJ3N7C8CzOF1q0GrZIJYUmDt4hEBrJdU9BQHChEmHn5uOtatuRR9AIKt7Owbb25NU5SszFAnd7zHTT4duyrtkfBDM2fuCK-s-Rwa9olCySOGc7pxhmVbJns8HLFREvUKMqgd1Mam2MaVrQp6cpJ8p4h8YVsgcuHLdwycGWDcOoqFiVpEYFktzzvvOBWj9U3ZhZMpSdPiDZx6B0TGul75wEtQvP2at_T6c0uQyFDmqnoMPNuXuxNfErFeLfQTCCGg-RVimyExcfFh49L0gh1_2Ce36lrrQdq4FEOUbU-6K-xrTIt2KqLmbCrRLXp-REqGt3uypYQcnsRz51Dj08X0GPTDyoRO-ipu0IDnqccqLeKF2RHNv9mewfNoWEQMLpN8RwC-mq0JNABtsUktAQnUK56bMP4ST55fXGg1Cx9mm-AucB-UYiYYHcIiA99Rce6eGr4E0WhdVBW0TGf0DbyPIBuTgJPoSFS3RauKLaxuii7xdlUy0NCAAnrIULSQgq3eFe1uFbSwzbuqcdNUjf3pewVebasahHZmnL2qVlElg6jk0CgzHCfo1lkVx_Wfn17egZz0FOeKo7gqVLlNLDOzndnZ2vfOewZGGyLtsmycFotlpJV70C-6BHXOlgkkf-D0lyzqWpytktRlmDkNeXKv-yMpOqTPVAiZg5Qwfho_up63UcHJzsGHlA0w7MOilMGUYzTQcPwipu3a7RNmecFvwmzQzCDJhihN5JG10I9wFt1h5GIK75NzjWYUkvYQhOI2mMIZ1H2EoIV52vlADERTPDI3T8Y6OkCbF2udSbT99Rxb0KA_NKWUPE12rrCv7G8qJPwstMNpVhi5GT_tFadQyh0MYyQHDdjkmBmQyjKLuwTWaOO6JlMu_30Sj4s4YmsFx3VrmiXYwOuRzx3byY9IDvlVP_6BO4NHAc3FUAnzhpdnGkzrcsdB0YgcbZOYzx5VAsuAC8PMiPalwxtPx26RdSWL1N8BCVo1yucgBazK849UULl-YSeZMD12Q3Wad0JWI1IwGesURDQG9Yx7N5QTKLW54iY5MuVJ02dfbujkYDYElayGqz-5rYbFI8uAAQzTefW1ITsaFJY2d9MkypFxixqD2ZEsDQjrU2dCSvqQOd9iot7KUBsMve-9evtGbh7ISH2sFX-LrsrYGJHcXjV79ZGXEV0GdswEW8gizuGaz8yLH9wZrjqcjCWkTn3tjWbUHtQMPpcd_dy70OwwDLS1qNm5PMJpuexxXlXdda33K-aS95iiJwULkN-edstQKk5_61bCHjubz1key-KV0-_jLwxFEjQDeQNq3vdJYIPTaGT8x20u6JdjbBmnNvq4xET9Pzm0ZT2e-FR6n9RIfegG5ztgjpzLp2ACSWtpq_5UeJ0vcGSp98O_iRnXNLHPwtIsyUIWnGVf9mDeQAHvj9FSBntl0pUYJkxEEw7sNeK-r1EC1b6iNs25yytUWALOYuObBMf8or2HONL9qmMyuFsw0VEKyysw1kwohP4iOsmY7uSnDa8GTmm1zL4eYg9QMAZ19_Q-jIFbWlWL47TpUwn1gUlb0Xqg7QX2Nvcc0qQbnFQQN2Oq4w9352mO8oPHTd6XUibPK3HkND5dQq9xcW0Jpu0yLhPi91s8gBFhdZSNnQK9istpCNSGBcs3aMuYwpQ6AyMgnT3VK1y5CzfbigrC5MivE69szUOkPr6I3vOB6pytv2to5c4mDGZZW-RA80V3nw6WAZxvhtWMwwiKAycKq3nNZGuP5q4EooE_Bit-GptEZhROgqgHxlVi87somRsjpizXdCFcIhA_ZqdnjKkPbM-X0X6H7oMw4m_xy9dUpu8CeucbwRG8zKEqB-x50OC6yw7jufbpI568fPSVEGTnS_KHXf-0xFGNRBDfi1AcgcKfQSt930BhnfnB7vTFSin-8V5EUgjm3Obfkg0UsuM-PCvzfh0PbBB-fDj23WSLCgPHI9E36Pht4FlIF-PuNnyhuKrZBbW_ivIM1lWkE9Nb-c833mULQO6zB5fySyDn26eWAIZ1xCN-6WP9bE7zRqm5TdjrQ139enjIRfdtlTQcaHDHYvCMHO0_oNJ8-cS3WgEMl1blLWFb4ykNqm2CWUnbC2tIs8aF0dywIH8hJ2xH2MLJvVLMxbh6hFDszsTLUK-hLQjHWaqaHUQDhcvzeUkruCz7wmCtH_VA7yfawrXmVLLkVgNeI-ngg-HZRBwXJqdftVTyZeRtuw94RPs9Z6UVGUSDXltLglepJfAtrj51PlmwJjgGZyben93-uQKkY9Q_1yao0Pw-4JqLeQotWXOAXGxVydVuPQVn0YHI98-PYLUVvK7BhkF6L47_GM9T1dVBhuhJwaGj7gp8byr1xnLBBWFw-TowRiFGYUbCPRWa925xtgHXzBiMtMBqKVE7VaNEDCNZ3FH2D_13qDrrSX2GclOKOyYLilrvtIREeCv0iXcTLKUdACP-BQMQAITHd3DI8j3N33Ntq-q2kCsqEZF072MXznI2zNgnCTZ2f0Li58Z3c9MV4L1TtTXwynJkPwlvnoniWRKiRQzwZgNQ4S_OcmsfmphKeLOzdtXorjEXn4krBK8939AU-uXX40SlfOnbNqxhX2Enog24uhiuF_cgMJUYDIs21Ko2ssKA4ijr5MP6QXWykKoMl7UYcZstz1616WiIbWMFPL-MvccJJbYviIaV4OBqXosMt8YsdS5MafdnkfNX_eufMieL7bz-5KwWbVZW7OFz2rLtCBrMf07Tw0_JgjsbinqEFwQ75CxiVW8avBkbPphhT4S3avyU9IaFH4YOpPTBR6EchMW7VKX37tLyyndanQ2yOYIqwXLmpBqZkZO_UiGgpTLYy_zPumI-jubXvjsgIsh13IZKzuF_7SeF7-7PWvjarOvqMu_RMky3fEN3IfJ8Agdt6GZq8NDo78ttkuLuIYCLAx857TzBtIiK8hbSMjKvDQ1OPX_bQTH0IM0I_Tv8Oj-X-f5LrITPqZbODtUS6xHn8KR1fC2PDezEjDP4-N8DYX541Ywz_fAft4mxbigpIJlhSC4sIlEdtEPd3mjcf70t6DDpB2SRTQW7CAoIRiU0MVswbCtoqrL1Jv55djKIJTzkgHuKC14e73C_rRPqc0yAgjAg5OwYMYwS5OTxIOCWNAA7mJAVEiEqrC43DpsTPIVp0s-Oa855_SL-Y2cb52LyKAJtht5Of3r8L0GfeNzawvrZmAAlQPvtiOvRNeTak-Olf-SILKcWxCLWJu7S_6qNrtRV_XWQf2S-fGBgguhA0b-zKKdye6Q9tlos8XmRTjf9oi0WaDicaTiTX7XPq3OoWrP8pbuyOjvDwyTIwiqDTysXyW9BRHjdrj6UKeKU2_LPSttUciC9OxZcoVHAWxWcSsFY_z0NZSK2OnN8Ptd0mZnxSKNdKeQOvaIOx_rN4DXmbHvYGRdMrw1uOgZDzckcUNp6jw8PBiCVK4Fdka7p1S7PsOLfjHLaCAF0fhb3t2I20k90jPx7jG5Ds_pXaHxe6FfJ5cuK7xXn5T7QDBai72VxMe_Y6ZbbRJN440tTLuEmQq_QMTCdYtvkJgUUCQ0Awfi4jhtU9dvTeHuXvMw1avKJhJQhnrxhY_iPXZxRqe_ENQ3cuzd59PcqlKS_Iebo9dxxxnxv9blEOj60irMMkpocKGEnubrDMm_dyI-scf6Ho5HALVWoRfDMgfqr7JhqnJc2G2Pg6WJcf3RpCrze2VyuLwLO46jAahu_o6QNepq2hFdBUpPc5MmtPSZ9v7KPch7LvtwaCszHZ0UjhW-mZADGRjD_B2xBNFEEY8niby2RDnWZWuI4LZ2dREgqHKHWZKcngNUNDJtaugbXIZ8gFxaHjb7OU9HKdLDaeyPCcMBrQqC2wJWNWOvka_GIxn2CgnD23Dh2Fyuoon53oFxluX92-_FOF3UyzDpBFKp_c2mo9Xl-s_jQ_eIlBcjr12GTF9zFTEw2hyZ5u-7nxM7LMr4q_jvSWgCc6J_gYgTsLrOvyMNp0Udhtoaat116JfJ8d-BYH-K-iz5EuhHXUm1CYJy67aBr7_RIEn0QhvqUT6_lk7zlLtRpO6jfv4UDJ3av5wJr-pwBbluXcPekKqNWlgOYsCZjuCeyUIBV5LkiRLtLlEDenjBlm-imHZCbismCZNmzqrUQ2fTrHczQrDTVkfe3ageBAWEgqT75RsfiVfPM6hNWgOStrJiBSB-cCogAaXB2dAtrjCFrQE5jtFp4fJ5hqHxky9Avm1XFPsUH_ZxdmIQUmgu7N3Xr1FjWcTUQ2xocE1aCVaXprRvI0CJH7MduOUAY2MTKex5JvygwKVqV2JIID_r2ckSVzwGKEWdht1E7KJ938SBU5j4hzqzXOgCaXAS-wLQU3rILmwiLkhYs5vmeUgrAVgfAaYF0Fz6KeCRrmj-67r2zULdF05cJPEI-wzmC6mnNozZuBSQA3G8OI9kCivN6kXmzXJ3JPvfMzUmmIj81yWkq6Dd7quxFKubcdKKHJNmbcU0_2gitNkYGBC_bZHfhoJooHHmLEFhswKSdkXMmteXi_b39xxne4B_32uRS9W02AFXfiFEbyNDJo7MsOkpVv_Q6T-bMGjcx1WP9LuDn9r3MLWS1O8dvz0eXZUGEy9-iYoCtJajP9UWYtdpNIfil0INTu_YdBrVHVnDB5AMRTAg1kLSvrGtXbrdxz2UpCrYuSZ8dPRLXqvAGHN9atdxZNqQ4pCniTdD3hV883QZP2TGy8tLhMc3zeMYsT6VmZsH87z66SKRE7wCkTVlivabL25NyZiOwK7kkEDCMDVLClEDFIE1YJNiGa4nYYeD1kDKVwtPtgD4vrNi3hspzwpewuI1Duxz32q_CQ7L-Oytfi1cGNJUKGDKZOhQkcWtdqjEcystv9AxAP096vxQUFDOf6W8wzBc_JOsP-7mfzYMKU9SBuf2Jc3O-JNz2QZAH8MvaxfUJno14aQOyegTQRlDJkIYBWbwGYGXEQajSyo25BOYWPXtoC6SqfkS5KcmzGN15C-ze6mX1rE9j27QfXjjscpyBxaFRQNM7mhlxsKa1Ept-rxkztnk0_C6cY-V9c_fnuAa7Jg-OpPOs7aT2W7YgbZrRehu9eLPzclHOMzeVToHAod5PaIResQEdoHDnUOOFVxtIEz1y_YYfkj-09ds6wuwlHYhtNdGnwvlfI0Itoll7PlJimwHr2hq-eVaUr03BETDlEZvtBHK6wt9u1H7N9MqH_mMb8xBqgiLOm5FsTyHOFfvvcEfSBqqORCNLAGx7CjsoC4K6EXzgCUJBjQ296JDW7uFChApGUJMRO2k-SJlCx0YsgTIhSzu0_hsYu1dksRN4Rqxwk_0ujb7ztiAdnmmFPV0OpjaiVarLIwO2yjkBz2AlOf4UDdIo9xmQmjvG-xVxcCPzzWKGsJpe81cVxajvif9niCLuDXDGwimqL8gYyMkTLDZzcO9ws7oJel7PpXRQeDkYsWliLdvxryIx3CNvgFA8MoMXI9ZzaONXO7d9r4qXaZGfpf34LA1FZRRFchGnKrZdr2c1L8nNLGSC8DboQyVSpxqgEwwPHz0BsIADDYiHpqNeCPAKJyqapURzlcou-3So7Jq1cBbyYHhXevt0JoxoKkwqn641609zJ8ODp2p0KFWYH4SsJX6DE3r3h7JE80ObikE78eqFAiah60yHpWueUJTkxnoafADhhGtrKiFsQ724DPBpIfOBE9exS1g8nvqACEGBQXzS6JIEDXJWBNku_UmciZabRpkZkITtduNXIjnurQojN1PleiPOihLLvaGWGYbFPeJgTEeuIrwfgInzlz-jK6XzW0uyzyb3Q6aV_rL9z5z2xnPaJqj_FEch-Jp19i-kLxa6Lsfy95V879q9tC3D3OKU6Bh4MnSPIfS4-xIfkugSbLmyO44fSLgPlp3ufnGIr8JHObWTk1_VyC5Uz8mP4vH-YY6Q8oaowW-wJhkDhmNs-2ed3u9QS_lIIAk6PLSknwIVhCEOxTRlZNbTTpuHU2z1yWARgi8wxuwm6zm1Y08Uy8kKiImA6lWDYT0pqkOXOj6gqKgYrAwwBnVOplqCquCLVNQPPwATenWaR_wnuZrL9-XA751fcYbarZxI_zE9thA41G0t-bP1Ojh_uEhqhR-R2hXuOOb_ren7RRJQd-6COKnm8nQ-_80lufE85fYTLducY3lHPkxPZmpNgRaw0mgUXDx2eWolJVojBYMJdZjh5IG9u_2wmXVVIZHCq4bvf2E4t8dIwdQoeVdE3kIXYPWpNEUoDQDqy7orBwdp_UE_hUQjCwxYzLWk3MzEHSx4nr7WOGnlSAc8_nzinlJPbn4waLrghemaGEsUxLoy91PS7vaWq99J0P1G8AUIzJj3C6Z0qJu_mmVl5AhCV6Slt3ta3LRofJmHQXj0QYmOdX0uHx0nJPGlo3dbarj_dQyqPcwvlCuOExTnuHthsD7-V-qmoV0UCed2XJF7xgG7n8Np201HsdVwHceZhj0WnkK9YsNHhfYc8VoEpwnDV1y1fy9m_n-TVnsZ8o5aNPe68qvNH9MuZh-ETqpZ8GMJ9Dqf6Ak3LYrT9XgKy4WCOG8CmeYzzJMLydB1ERKx0cs50-ePNKGcymdtVsKEfSY_yIx_MD9g57pG24EnWajZeWK1T1rBiQNRgPphs8zkc_CJoHWaxgUiZ19J6P7-WL61ubIqiolE5Zyi-BZ8I1Tyf7PyP9BUvLskpRvZQ4R7YQhMP4AHTj5Ae8A5ymCX-T6r06NQR9OV5bocGC4PVnwpvkgJU5mcjxuio5HGqhgJBUD0k9r9PoeFvVIoFQcPfRziiO5p-yCqjS8jEqs__6Wstj3QR0tmSOcbnWoy_QlO4tw8k8b3v6T6rMKK_AIzqY3Dqswo9tb0sMwe1z9Gu0vVXM1BK_xCMfqw7cTH-eZgESbrMYcJyCluNH74xnOoXzRFm71zFza592raCqIQSRJIE2i_2YSFMl7gpbGOADUNr0z80laDLd1KLdIvRcZHGmgspt3sZCvb3bT6M3Il_OK2lLB6yxLmnzq0OYb-eGAue3VHYMMSqpkPg72VU5XezOsOqgsbRKyitriRKiswxxrU73MGLexddQd1Jf1rq24epPRCNBeNWwD7GA222yMlyNX2Bf2CV2W9EYhyOJbQ_SS50i1FvyyHQWL6ANua8Ritmx_UvKwhF8O2K9K6XSxgFJWt_nfR5__j9sLXe2I-JKIo7UiCW9yBCFvC9A5YqnsOkeqO48cSq-Y310dqNcVdKTUbh8NpjKhGhycwNT32o50BQXuXYZL0ICf44pJvkHW98POGvLc0BHgEyOfAMkt9X6ThHHxLldE3j8huVfVjjuoQoo38bYiJjipBXCa8QAdkPHo2ZCNYUX2EParC3v9JS6G907u8zYrtAzYDmQU7Ft7WL3JluWHcrqjTvRJrkrhjd4Aly4ZNODSDn3LTlnDB9LIfp6l_zGeNYf_2JWBiTRmrVXuAwy9zYCJqx-Pj5XVnF2Tov1VPt45ViO4QyDuM2uv9vkW3JBfap9QvLobawQncVy4-wYDmsC8Bimq7W2K-jO0XJXrz2MP7qnhg9lTZi45lFNWVHRXAfsoFGtbcv_MTMN6w6UYYSPab-lo--BGkQe4a0BEglbTYnuOT9q3TjOxY1Ef0kRvr8ffjWMuretfztOUqzZ7nEpqfeYxI4tISe61xS1qLu3sqkoSwzKrSSAFZOW4Jmk7LteQ7olMdVcJu9ZNal57YJN-JeLyuyAiB6722zJ4k7dZwyZ1sZRbwBiPf6bxe0EsBFVtN-rFkd80JrZt4FgTjgpTl8UISrs29OXAzCYUNFgw6ZhceT-udC6hHSZw5h6pJL3kMkUKQNgRPOaluGGF_FYAVykKcdv91njC74YmdYxmIPvcZvrHHeq8V8b0-eLtQe_7ylh3sq2LUW6YKLuwXzqWjZm3y9--jKMdpmIHoMeLMRceBEppMckxD-zHmr5NYUS-9k4XOL0b4NLXDqzSavDxqlJxaNDVXq2EcjOg76B-_Rq8oQWrmck5dhoA1BfkGKDcMc9KeNRURPOIV8Tuj67sqYgZX6v5dToVpyF3-AEU4uBLC0ukomvqFkbvmSu0Jb4xcvHrUCh5t5wt6Zhu7iBzyb_ru5UU1vfu0HYIYF_IIQ7mIdY7Hi-izi1N7YXsPZKnbszZUxaNwrTA3U1OseEcU56XeIqzbSKxQt4JtJbTlAudtsfsRL94cMDdLcU8Sec-FUCIBUEMQekMWgWalwpoE3V4yQU4wlKXa5Cyfyain99hhOKprW1L9RreG684hfZwTlmrp80L4hFV-i2ER7thl5O0UGEQsM4pVp22BUSYhSqfdUFuKhs9ql5V-Ek8K9B-_7JiFPsgVJAwrx9fyeKrzEFttM3nNOkfdnS6JnQikZOzvNR8cGT3ZX-t6ZHbmSWjV6qDcNRY7T9ekiM_0e-GfxJe7T6MGwaNbseeZ8ZQYleaPLTCJmw0TCOV-eaflchx4F7xOiyF8GAZFmu-KF2R4jTEobRX2JwgzvvJZCvWztELuujXnSGH6y_ZTOwSaEajUcgc03M1E34SMKbZbub9caSaOset40gPmh_DgQ1cW0-ybNUvVW_XZQJyHnTmTy7DC39FE290-_HCdVFZYiMMHGCVF9IEZ_ye4dgnShkOD_fRRF7bFzL7ggrHX80DHctyg60TmB1EqNFrH8rmBCVBLujOK3sRmwtxXUuOkVPv9Rjz7TVuV19QYbxw94KCCfo5Bl-sLfu9phaY41HYDUGZxL-1wBEtLdl9g4NpAmw7U4AkaTpPVOT3bbTRCRJnXu7AtkNhHRY-QIeJlUCrAl4_UiNzG8qnEwV-bvLaGrKDCYmzkShPi0oz3DYmIqQrt29iqsO2ZVH-aFIgtikBlTo01uskTz8o-q0k4oT8e-Lm_xvjoAmVfBsYtHPzjOHZrxNKLThqrzjYYr9ssDjnUkam2Ale2lRpehOyxBSus_W-JJpxJUhvtU2ra76zPlWrBKE26hecEGO9nq2lG0z5XLcRzAReuMcxDwvZ-M2JiWAsbAhv2x8YnX3Au8fjRVDxx8F8ss8otiUQWJ_CBr1DFbxuRZ0tzxMpGexzlKrKdvbZiEkJ8Jj-H-SB709qOHT0t6-FrDZg-1tBgnWUoisYXkrgqpXbk2SUUQayM5-tQ7S6uN4IpbzbUNYW_Xo8sJt0ACF8JLu9_zBO6ZpZauV0DcAc9Blk4iaRSirJ_sIqFgE3sp_ZhGDBXdfb6TTKmi3GnulWzrM9CXu0H1Mgr6GlzzMHA-5J302_v5ZbnoCcRNI6OkAnTV4apDXy9AEc2rkPIO1CteZaL14SsUoobLS43D5RLoZVqw6LyJhPyA3KdxXQFndTCqeNtE9IXSdX6u2znYasED7A5UdGk5cvhBv8I5fXzfjux6YL02xGWZG_p6abf_PgDk8TLFjoHHwseR36vLQJDeeEqWteDVLKYWANPXQHkCgcQKGWGLygN7ivxoxjUmSX4GRY2U6Y5Rhs51oPudnEcM-IO0F3i7o3mkTpmbBztSZzKZ-7ReZZ6T0cPRtnR6Eefe5mYxHfQMjI2W1D4n5KjoMCSTeAgl0eXwm857KzeHEmLlmIMtUoaAFobr05GMo-c2oKiyJMm5JLQqKRg2QwzRXZmwLEgJJwik1Sghoo4NDGStWKhVQunSqNYzzQeB7k8zpEmUKtQhsJLl_oZEHLY8umy7vboqbgMmVOQiNbdgP5DeyLmLDpxtWyIng5TKOpISmRpgiXjZVQ2JQd_7dP-5XU4Aob2t7xCu8lpt4_ghGKxXjaJmBIddMd-1xGlUh3xfI-GJn6gmmSFc_p_2hKNV_TNKl7r0vw-6RlUm7Et4rQiecAZdwaGv7uKyJ4ONK3MdOjBMD0WBPsnE-0tQJLZ2tS_LWZyN6OfDfZ7V5pdcNIEtitQC0dfkeXcr61NBbO3v4pwqhJRKzj5iW9YFk0rxFFqkTQe6Et-aiu91zLvVxb9NqkKUEXdAnN6Qya9W70_EvkUycJ4MQ3prLpJDsEADmOa7STqrG4aTEke-lwp5GVsP_v9UBLme-7ab5IEif3GbXpN01fNKSzzfVbY4eylHc26AifkNYPgC8E4D3KTmrooeZ6k4RwpprcTLeWSGXHQEu0mF4J67gYrxggoXj6AOlTczfMepgLehB1sOb1-eW3P9jVtpI086s9TiEr8SZEU3tzeuHgBJZxhNCoxX5PkdHPUP5oQxbY7Ps8w7-VFRSAkcVkYg4n68Gcv-mx8DqJxooqEYHPqrJfMRyBLyV_tgvXYTK9ll_aKtQx5Zivr9Y3BugDBjqLqXPhmqXUbBNrMhKWUmSmtkYp6go2uwPrDiSyEpyiLKomMswOoO14cCoTO8Sjsc_f8J1m1V1fExYNrrbuyO9YFupA2AUlyE-l7ZUb82SdpVGZKdcMouNkcJBOCsMTMRPHQUpPzhgR3CnIcnIREmmOhFx97LXtt9hEP1AZDpfLbBx9rBGNEwyfIKZXy0UI7BqgBT5zGTXGlbUgPDLBxKiRgN_HF8H2J7OivgOYHpMeO7Y-XniGAbkgNFvfZQMP5Y0guHua187Cdg-9A5Ty2XIPQ1OP2Xn3yMpKU6bhQAkLhLjl8f-nw5r2HWS2TrHtBglkniGHMP84GLBcsTCHUfCbDePG6kGOKDWJo77BM52XSNd00FwJYZXHcu60g1xa_F5MOJbs_GDbjZm7IaJhWB6INQoOM_qOS5poRFOxbj3sElDbaHN5YtMxGhk0QNkrMjlUJjvoJkzvrryfP_mAZ2T3sC7_GyyWTAu7VsgLKZb6L6suKDLBjmQD3FdfFERh15rkWLLp175U66Y-UJgBWfcvmP9WLHtcnZ8SRNwuVJ1CUCdNdXKnkIfs6c1_ezdIgCJW-QfPNolnHRW3WtKqQ0eQ6g_YVORwgquKtX8IROfzua31-T1SF4taT0iEFbU2WHm99doKb0N2-s14aLyNPQqwGr2ff9feFn0bOxa4QbotFGIxw1-sLh-PoUSBGKW2xCBOCtcl5zMolMpAGX6SmZHTPn2EY6oslPIKKe5hhbXOLPIwMnGAXS6AFzbP3MWZeCjbt_zxmRhRK9PqIvVfXp9bPTqgpiIy9KokeJu7MFsq4S0NrRz57MrIU_pCwK9g4rXihxD-mtzQP9WaNIOtffHpEPI3fr-7ArkRKJr2JsBEv0zf24wcqWnyvABK8QKqBagkysyR8zSRSFEOVsE6_-B4O7v2Tdf1SofZ_s-4m9GPee6RUsiNhHmy9ooA-DldzQDuc-3ELBfm9k3YTd8YKIqw5Q7xCd17cEWGFonR-ksrPGiDogkq2RBzqr7NBSw03vH8jDzZiig48egj2DJG5oo4czjVTly3i4UxuUh7m5O9UMNx0CAs921_EuLQzEg1a81EmrbsJjeU2lw3Mx3zxcv2jCG0Ot7QRpOrjcGwv5Rjkpwn3__icrNdNoQubYh2c4eKx-V8HX4OovMCHuEao8BnKBa1geZ2CQQmYf79IfCvtj-tMA4Hkj9sYMMWgziKA96aj5CkPiCUFP3kF-tYyT27ADXHKFy12oNEFCOxVKKZOZ33zlKc8whdeDY19JfWkmh65Gn66Puzn4cj3KM_wnvpY7WjefACYJg7QpESJ_qOV1mgGT_7ibpZH3C5zlR0kj-rIntrSSCg9Ql3c8U9tACtGeFs0R4xHDrwrp_tuU53goOVIM9IlWp0aVmKghTh-GtIhJ0bY38nHpehqcpRUaNgUEONWocSwiWIHVwv7bzT6k6EqCYDfGIxigMki7G-B4QnLqhDTL1kPTuVgCqabkzYXGY2QE5Nv86yNKgKrl3u9KOatEYROvT8wi3KacYowr0z7LvjXN1IDdU_nglg9QGWJKlRywSLVVccPnWHyW1HxFW8jNauWws6zGNgsOdsF5VIzg6j_jkLGukifzUcxwYZsqOX-4udK5OXgmG3cN8AqIEFtDvrPOB7tOEyhSGzCM5QApSj7l68CVXuQehsWKZEvsusA5ZTEa89IMJBbrRO6M_ytGeKk3cFZsqShOsLXJL6jkP6NhaMiH40C_aRJ_0m4Z6T0hWfkYfyzTpKfMISgMyCrz0AL6nvez4Eg8Ye9zVeopf-O43e0F9yuEk1IzxxBUE-VgGnoOz8GGrOvgoURqQrYOP2uPsLc_jW9bH0MQBuI7cEnrDyCoP8V7bbFVcIRfGRv-ZnuISm5zXHcBEK_6yrSTfzFTywYx6fOPwkn5MlzX_5IMwPfIs4TMfzSKUlQdR4RayY2Or-KjcjRamU9nYGh5BqAoL2nqfGZi7_cj7XfVeDVxBfO1MYj_8hynWAktm4EC65SlfwOlb063n6-XVhgt3wI5-BQw65ry-1YJMJNv35xtI0u30kw_d_yWegY47ZUMb12vwM5YDhK1BTeW8q5Rq5YEhG8sSWbb5Ot1nlnxL724r4hkrYh3vonIIhWWzwBi8YtejOEojtY2BFT9G77BhFoI3gWLZRMLQenEaZizC1Uqz_B815A0db7B_eHhR2FWshnZkciZ22kTEhP_xHJjVznzJ2hj98vsOw0AetAOkekM-WOmqkQcQE5maq94u4nA17oy0tzp0NwBSRWNqwY8PLmXMmr-1iSQqN4zWyURmsK4Qrjr_0PKlVvHIAwceSxa5G_aH4EVqg-aGjKERA5i_r-3N2DdljiRruRkW4cSvuxJAcISM5kAKDP4Hg6m74k1HwPLiNFUtVsEYHHKtH-FXwiWO2TR63P5wDsOT04fg_9NyJAdAgNf1s6EBqWtwVJIGTUHIVNU0JHGz3m3QeDKEYFjZIjB6Qy9H2rKDakjB2KLh9SKUOKHPaXGdBGdIMyp3iUeVzWvBUAXTHpWra_kxqQmO5BQ-kk1SIQMrtT4S2JQHbgQM78aIwJ43EBhPMGMGDUh7Ca4o_hCZrd6cx-KT65JFBK3eQmF4-Y6VAmzprE4Rgteeq9lNQdIdACUgcoxCvTxSY7R5ApvRMCQPuP-u3xj9St5dpEUfh_mUAX65lhwohoSHtFrdVa0TVIujac-3RfpJtPPA3xozlHIrXv33aquFiYeaIv0yYoYQ-nbb3IN_3CvY-YDpybvIthl6LSlbj8y4YynqCxJgoZo63e7z5oVFUxTqBDk0TV4hiZcwgvpMGER2mgOvzlqSfVOrM_Nuqp-kIXzREMrnp6BHVG7JnFstiYVVmB7LLeJlcFcg_F07gc1U_octhLrZ0kBsAguWHnryTYOvRQ0YNSfb9MX8iyjgjBMPc7KaUb9Xn9kdv_I7ZttDAzlGtmAPO4iqrvJGNcq1AYSoYwfLCzETQ0yhoLIiYOw3Yqxrv_K08h8sPykfpYNKFWY3eKaA6n_GCJlv2uDI_0uXmu_M2YeqQbnDjX1YaLCiW5MYF_KWfobWw2wHS-Veq_EszhpfBTSW_xZIf3kNQUKhznhg_QWTiDEfFMrDRUdxaqgKTw9P52jESSP0OH_bJhNtYDiO4pqvHaGbGsjqMJBKSHQpNxHH1vxGrxo9lpjhYH3-8wm7XgEz9MJmlwbPcCfpj0kE2cGMSyxhQwU8XN-Vyz9yt6dwUmgvqPimy0-lzZeFZbig0SZ9miUzdcu03_Z7odlt-tMvgmuP6FhWOp4VOSfmbe0myNm7Q4bX2v-uqxu6mBtjr_ab0RwNb7tHrqs2wiBNETvF8bAdDy3Z4MxZ7deMWu3kvoAYlFGD2_d1xUkgbP_5Bfi9cB3LLd2bHtrTGF73yojpmYbDB1DuyFz7HVdZc1UOHFtPxx-qi1QN64LoZXeJ-n_xo-AtqwLGGG1j948MpgjzwbSwHDqyvuPVPe62WQ1l8o6mbHhetvfsZSt0kE1zxmDKqofaFH22Y_QU1fZaf3KyJGR0l3Ac1-Bfkvjq7WDygq_6PtHc58hhau_Boap3bOnnPd15VgP-7JvRZ6_o9Z39rkWL7K_m1f95AHHwS-pcXXjXfuhYTLGOYRauWNpmp4gixYnnngcRNzNz-7DYB1Q8WrJNXQwFl7eQGolBy2w4tgtAVMJVfyHHa_P7A_JCtKTrerZuBwEGiwdh5y-5_wZQKUab28725EM6voy3Kwo5yNUBEIR4hvMOR8UcrEJbbwD01fBma_cR78IkQ48COigdm9VriGKfFKACXYXfIDgOKsFIWdiA_hmqzQxkoKfcmsX4wiu6O9yse22h_btqPRlcMh3eHDcbzwFkI-8qTW_UdMJLJ4JgL4wTTFmk6v0eRXlkL_8ffiunJhRqYtB_wS-HXSlNRGasEPdpFnxlNm2E0lLWOTzkLruH2YSouKr-nxjY0PfxI1hwz7I1-zOEzvonI96VvwQr1b_ZLnrox4yDesFP4KOPnLPvBzuoVQCUcincIa_87AG7f-KyTdLgt4hsF3CHUWME_dh84zFEThqN6DkwKOsTb1YmOQne1Xu-pKYrrHdFTaIMlR3JEK3MxOZjXcK9TERJNWZDthBNIWrmom_gDeiZWoF0oxg1Z1qUnVHepE3Qew1-GQBHiWYrJP-sMinTsLWVcH6m97-1rdGKvmjqLpy__sdyIz3zU-T7F9y6a4Y_QJts_jc6WE_hXsIKw4VUjjNixjeLTDua3t-JD0KkzCqM0O_peeTxT0YW7yCuUgNyfHSyn7KmzGKI0d9FIB0IaCmY3EKb7azcV64RQvVxr1QgiVAZX9RX1BXUfQVP0dt1bojKyZoVfYQC6yp6I7Kv0LhMf2sIR37OXkQPWu5IAxeRksxEUCDrLNXAcT2qdWrlMTsI6Fdfk_n22MNMvKx7-hOzWfvRFmQD8YmaxPDQzIGusv_DMLmHSJeivVi01HeIHlA6ce-BIzzRlDn3FUtgF8-qbv4O4mQnSWjYh2ykGMniYB5BSG4A2YqBNEFzWx6YHcmaeNpTwpOKdmOASs0ufDbW5-hM6xQ6Ca3kc4pKfehDbn-E2iVXYw-hVQprIInZKkK80v8fkNY3NlAaUlG_X0G-NGhRHy0a6BZtbZnKdCVqr0sq6tfCd2y8cmMIoigKVIBLmAfSlqpxYFcb3GppmejQHC8YiSzCu2qwQSfGzE0ULyG5GmPkbwHqfeEu6V7e69JOpFc7BGqKnsGlqASCqORs4BUQlm99OVOCwocmTvEh44--D8AzJJeC3xAb4rkAHX23buTnHnIeScT36stVZXsSSHBYfInwdnqHdmf_pqfxSmnfGfwM_hGY0DM6ZXy30Kq6TqXh3nGbfD6taWSvsAHA__FOsIguQjxkERf9Yc9erSolQC_gbh6iF-rHHdkLvnSIvZC6PSb_UxwLXBuIikeAFQMdrJM7S9q1rBUbZ9lC9ebTGCeWxEsADJCUFryUUeFiq7bTLEcRiZwekxGnA0jZ827mg6QL7pJI_LfnDDF7P8l9EMX3NPvbRXNlXW5aTWT39e8d1nMRm8BR3YO4CqcL1PvJ-QfvYt6T01j4aPp5dyYiGZ4ixMJu563FFVTq5D35w9IAR0rMy7emb2EpGPvjtM7ooePKr83F6PTkLMeEP4meLOLzQm5bUDDuB8Zmc56R3dqEXbvRWoKSduQhhFVoc2W2w2iDk3k6QYZcRBtu8-d_E9Q2vfbvdWq9WZbYLYiQmOZGbfEd-Fc1oT6sd8v4Oa2y_y0akmPvW7sTlKAfSLmpLT4h0CkzXBwP48ha76qzG420HduDfa6gBmbf_D6pMTF549p8CnlUCbl9TL4HmXqaiETIP8no09yX2GDeP4rRRAnzJ0V1CE4XLZViZcpINhIZE71VC6MQxBRY5zuSOIkNfJJjF_N0J67l2iTT0rNETOetpFVARFW0N2XqJoL_FPY639zCtcrltGkTAtKVfBX_RhxtCTpTr0ah_XaJySWIhKuzpfahAJRTPbuyoFz61dXTJh_2qEpzal2sg6kIR1frP5MYXqIX55kBmLh5O0oaG1LbAide55IJDwpaeKTQLv2AZifJ8cOzmi_EpSNOFLWnH5joIU7l6CsCXK3-_CSKNeVzkcQVQL2697n-LDFP2olLcCt4eTgLuuKZ59TmLsxFhViEj2ZdEpRr0u6_O3yz1H3_9zX4bKq5mPq1gG6D3RW9v99tUVYgYmye23kyFDywrKbdqBlLXBAXQTxBM-820fZQfJ_3_KMIhn5uRx3xcF_KWB067rEbvyLTjjDR9BAnpljze0U0F8Kkb6z1vw3ayXmv3YcTScwAykQ6v-yNr3Vml6ilhVxDoi3KStkPbDYiATRTWPB6Ne8wQToVKsCng30ehOvNXhs8hG76oB7TaptVhHvVfWcQLGsWAd5i3CDwiygVHkVj5uXFL7oSiMdIDC9hiLAHz6llCzCClXDb8mYww5FpSgyhRCDAcLni2YRb8sQxPxI6WBtrHog1WQdrwbAJOOCHtOZc8M2ikRNxStAzOlMaaJjdWx1zJ9OMk_sIE6Tgk3pqsnQkp2dayD2xkwIv74uHOVp6yR3G9P_u-GR8zWiu3nZ9Vkkf6PNCUsjpMkv2Daj6WzEef5_EamMdcdvlGiuQLhwlnZ4w4aFccMYWfr5db2DPQeYlou--lKEM49Va-V_52tOLjgfOzvmRjWbx_9yUhdIsSoEkLxUnDD-LEy7FVHK59d77u_n0QiJsC7npz2y-I3XVsxjqwnzLJBjQ1uujS1Ll6cNvXK1nU-mfW9a0bF1Lx5kA3OX8SRk9-i23UtwBgH10k7obHpgrRR_ewwFEevKRMOJaf94aJ15adpfSiRmjhoZzRQZbtRD9VAOfKnC7XlpHeaXmh0uR1Dd78hpKIr_Y7SFR_YHh2OI7bUPtWYg4ZZSfxJLsHjx29h7evgOD7l-W6j9Wakz_Dv3QVsi75wW4YyOXGpsdW7vqSEb5IiASU6KG2bXkna7yhMRB1od6qJnNXrJjNslqiDX0PeocAA8CMWF72vf7RT0P7bMZT1UjRNPKpcDAPCQ-9foOhyhZYdHM4lYL77Sgo2EinpwUfDI0Xjx_DrpYt5cnOtu7Jb-TWuHl57Gn5RaGTI1bxP98wnvli8jCLlXOJGMHlKGXcNpCG8BQyMYLCO5-QGHXTU6XOjqo4Tu8kaDnNqtQGilGtEJg0Wo3oSCDZ5tCHSHOuvZ9jau9ufmPAndpSRq_xnuRRUdBQq1NWCtb4NLgXAnU8bCZIrn9jyBXUSyxBJ7vpfrix8JZPDpTmjkndC1N7COnl2kAm5judLFJYOdk_Vn-gw9Q3aaVf-LLXZKlYRaSK0RGHV3tsu3lMk31bq6pWWDSddgthsUatMXO2pMmdm2IdnuwOh9Cs2NKjPEr3LVY0gJLoTQ4s9w7spWa5-b2ILdqPNjto98Whq0IvFuWq2iK2jKWcPt8dSNarx2JuJmDcsECgeAxlO3MHLbA83eAL4w8bWB1gC8bSGoPw46xzq5XWAKym6GnS68KMatlxmjqqYLPfVF-CuihjzqDdLK6XjTOA1Kr1jt3hrag_Wi-02Rp7Cphj15doIDpzmVT3L64NqEV3OasU_CrYBuRqRRcqTfz1m8D8e8GNh9vqrc_9_TfvaifMXG5roGAEmWBwwzvJd4XgehoaxgFtPBk4vnq7w4juBfBYPYffDhMtuxEBySTqlOZahoBx6dmaLi1ALkXQP67BOr_xZhahlPRTohoVGnZxgyrmlT6WofNfbKJeAz5xGlFSmKbme2Dh3foZoEsWPAAxEwdbg43zYwePAJzBToqEcJVWFM_KD_Bzp-zFAoHxNkylIlwg51nE004q3iK6UEsJQcyFlf1I8lxr4eweawgeh8MPzMIu8M-T5rQTm1tdJjwZEL2WNeWnRspRvxgZrv8cn4yprGmSOtTv577latHftsB3hAqTsMKrIo5An6IkpnxghiBIL3VUjopwnWOgnPq0PY4msGn36t3LsCb0zEsY-Z1IIWkXf0QvOi9y1qZzCG3oMtDZIvjo_HqsyZpDikMOq78G62RgAHAHYfWZmWVNFk0PxMHEbB3SXHeUvC9b3IISA5xCFkqh7ys93c-aOGOEJVVVHBxFdS4L4ey1QfYwv_ShBLCqVliIPvQOujEa0_7HAFIIPq8tMs1bHnQYZl4ugMOA2BN3yFWPLXid5kMKdBkRmroV7DqyK7F3EQvYBMtrwtD-6rlOHhllrsMzWifnrJCWnuxJWO2xp4SUcUXrXUnzGln-N-UygJb0E1qu4gTegK4GlYtHbEgle-nVaLHpNvfWuI3tPwDuDvO1rUg1Q1LFJsaYRd9au1LbHp8zZgxujXaIOxLW-3rNKFbWZuHxulCtTlaEfApGyTcuMh62evrduyLtYSXYM9ah5n0opJm7gxMwhyvh142KKUzwaOLDcY2Pga6qOUp9MtAUxxFtFpMle-__RWzxuUZEwzKKlJsMDyv_95xBVAxmEjxualc-z7-aIwEDA2dDf-Dl8qDH6ss1J5CIHZgpsqmgxnaNXhIwkIgUF3c4VjBBMSEayxrNCnmtJ_pNJY0pUB8sq0aIgEuDfIShB2WmT0ixN-jXgCETVafyH_n2d2rO0gsFL_Kky7orBrx21nle3aAjjlHDzO-HMzY1e6AGVsKMXaJI4iwymT7Okj7HGe557ymAUo6zma1iYB_C3LtraTHTgeJtdI31qV5IpTkxaLHM7phPvfiW64XAlMrucqoicqz9U_vSFixpr3a5UNL01a9njJchOC-gXMvZXYyEPghEGUFHWBw_iIWOzHXlNskQBrd-a_67FdaA4ipUVwUR6icn86bmrBLXPxwYzSy7GESu_4potyWBqVmh7_26Q2YJwegn1oW6R461IIH4LXTM9MeL6o5KIn8bGErp28sYg83K8mgHm8qZUcW9FZJiNnorgquA5L_2-yAu8geZostUVJSM0d8XivyTIpLQvHfAljAiUrkov6dncilF63R7UYwP0gQ546dEYMHcs50SISWHGxH_Qlv6dNoqhpl7NRtM7mo4Vyt19dopznjFuBrxHnTc6eK27OFj2RG399-vWoP1xEi6DVJpwmeuRvhvoca81swlIwnD_KOC4sbBvZ30EbhYCB4f5W84Xzfv6yfcb7hHQ9zdBw0yUL-Jxys-MvXRjgsGhcdaK_FpDCTa7LEIpHng6JcQXkvOt4g0lkqHgd_LsMOXsmAHeSFUIcQ7GPDYiRYYN2CznBWoqlllE2ej4I9rxdSPwwqv_PXdMXpu2Zv6PkGlouGoqJSSexlXWfGWWwnyYV6FRjHRLw--NeCcECtiPPjYpT6DJhr-kkstmAYyW0M1Y4-6IFsblUHplp7-z0qeUSWh5StsLJE6wbkXVC3ix5qmxw_wqw0Tv3BaMRe9ab_uzELWxTl63Lpdp05TJ-g4nDuoEi6ov3l5S_bmCajUA2tdmC4eOLvq8s6PIThHs_XB3B_F7Im4b6bJN5yuXKRHObS8xw2aUEMEULVT9Tq-2AjPW9AtXNxb_LFe8iXECieLL9Q2HFe9CsnfRgdSLV9ofKkmWappuJp77X7ltlypK3N1w3117k2XNTwWmchM03IbbzgQ_dpfhDXh8F4F4DEeGoJkVAGOQQN-EMANw2_J0P7xE8tP_PHyDlZv7J5Eyqp1DojvYovxAW-vqBBXpmzZibjG2o-d0_NUo3J-XxoOIhA5QWb_-YyqQ_TOMqNtAo6qZGc92KlKkaXawkMP3wZERUkbG3XEtUsSokLfeRPAghYyZR1tkX8s3fZnZGRsdztJ96lsm-qqMMa9uaRAsI30naVSZUSyUzb9ViND1rG9Ju0sXgzIJN1hi6Nn4R_inzva2ZJjuqatklX91j-QzkVfbJAGqJ6QOKu_z5hAYpeqdJ19ebtg7csbS_8BxnJRefX3T0m8kfjvVVE8q3nYeCbBPow60gsAGa7mZLhR3-wcpeLppZDqifBoTucc3UZxLnxrlgllWKCCkJ1vZQSR-SyEOpcp5jgeiCuJesPcclLeqjNbnjCQjmJ-L9CMx2LDTHrWwDeunU0ny2vZfFTSmAXM-oCffUonTJwm9lLFUKxqqCixTH27SJ8fotCv7oHh6m5oImX2w2iY1ZI5aAe5BKn6ikwWesNRuOr_qsWSfZOosLsEY3T9XaIJTRngK32AvtcMcmNfuF_IgkJX2Ifzn4URGW6kfHbiJoU3wGYKjKM3LFZfRWAOH7Tl5IuXExHsrR6ZRIaJDUaKukfxNaZ24vaTNx2sjvW3j005m6GFMsNm1UCOlVRYxsbXARFZG3klziUHihqCyHY4vUKLHv9vWSm733EfcioKh1E7WvMvPxFZ7KKD1wCZr1AbwkUqA5GC65_NpYk0jcpE7MMnNa2DYtoFP_YFoJ2s3xv8gK-ARCbsOBw7470NxqDtEd5EeCvmFSKQnPmH3iEpCbhoU_YdagUf3I_nDXTAajBeUaa2TukGHq_7NgG1-GElhG-1s9UpzIK4UcraWJHANux_zCXAUXNivX95fTFdDJDRPQpdQWxGqWnf-QnvQbRuGJndh_fQh6kt5AkGyIxAPO1_exeI-k7IT2NQt7h11TdyBFsuzlo-dLxpo3atfhdvXSisWu9wRJM6O4PkX5mNQcdDFsBYdRaE61tzFIW4ITKKFk6Rc1cPmMxD16sagOBHm_-vPyM2HFcnDmreygS-_tAtqjRZcMg_FqzoFdZX6YpRKUKMCjY7TLMTgsh0v4LLWjZpqdYgFBii50HcQFqK_yLxPHUsPkMx_KstDdI7E7DQsX5SHoTFEOLfOwTmsOt98gg5qpHxS8UnHkEJKLI3HWAyLiqQCWmq5QZa6vyd6DFQVUAZ1iENzvr-2k06RwrZil4QhWn63ZtkxjWq9k05ZPEGqibZVJlcEG9FbJuLZ672abs9MVlyKe6-SQ6Pwz5OSwoxxJQykyT6zU22lpBBH-QZRZGLtV5nZ05iggA_nr0KEIIgicwV8qXbu1EITB2L-ULLwZUdfDiPUTjTBctsyuAZ5BLoILMMTpqd83b-rlc2dudZ2YSjEw9cg5PreU9K81QVBijaO0hfJdFu3bzJ9ukK3ByGu3Qr7QkLWujgwZixqX-HKuiHpigoYIscURRMKX9kOxB7pIBWK-1_DjZqBt5PzHTQUv5xp060m9SWplRSWbGbhkaPRz0_-6cgbHNdFjWym1f3WFGO8ks0Mbs_yIvduNjCP2ZtLAurchk3ei_8rYGPiYae4xEA1L1-y2b5ajNO6LhUuMmUMsev_SmwZ3sDRG_oC5qipOaWiEcjZczUpr2yIU7RZUzfFyEiuesoN24-GxncS_u488p5G18djMAopuLX1Ok3W4VtcvUPK0BYxtdiQp0D7_Onw-XvlAh-dUX93yCNQMhl1vA9prA1UrM4C4ESW8GJ8sx-Mcl5yqH8fPlYxfyjw2GmUxFwNRZET6Al1zvSu0KeAaZoW43ema2hMI-49CUyMqIw2YZjs3c-OZmUd8XmRGoax57YA6FaY7P7rm6BY_iDofjQGLoPIOAzJLuky7tk0XlZqNG97NLIEuQc-GEYt43eDJX1wkTMZkrNgGfUVtxHZ2jOcqwRtaO3BvfWTbojc4utSF2LOy1cojHPEIrbnk-cyUwdX4-zw8NYI0Aic-4dXEPqEElnfouOp2lGbmqjRNUC-sCncs1lX-EmVNACZLopqVWqMWIfjQ_4syWLFTIG9vYxHtRwYD-Et6gaYmWJA2sxNiGJQl1S8SQCRt8nHPjhFSlaS1keVMjTJSk8m_Z62IuzOm6UZwSFwbr8aD26lBM318j1QY_wviWNgLyIraAFQqUCcUGwyeeueWUevj9v6Lz_BMmJc7Z0IobJepBgXATjKPrLr-VBIdox6nPE5bmp4uSQ_3AGmbunB8qzEspd25JefDOS4SrOelXRzsF_jPxZzq3d0uR5IRG8bJn0wcx31yc5es8h9_KOvicpDlyIfuwc4AJLezbjBHy5F9_UbP2qCRmOOj50COnv0jsPdl5VtQX65_AjvrVHxlVz-TBs1V8pi3TRhA-FUSyLAFSXmgkZaYrJApnztwTuBvZHoNxDb0bfju3Rh-SD5cTX4zaegTzCbHPNttaLVSqeogo6f1MJLFU9C-rkJJW5Yu4bVKYCrFh9UbuSZPk64qZsWQD8U4okzes6ZUziSuvelZOP0EjF_15NboNjE9exfEJRg5BsXPG6ca_GiCAmkGXZmW8xjDGkG7mQVoQHUFktEBJ9DqTt9cF_ges8BOUFIN2e796sEkwMQlGS-g2qfS8G9oD6YsTLXRxPIk3molzOJ3j1CObxzLbBrt1F4hGFJ6rWgt09gU8_oBCgj9rdn1VP9rLMdlFJ_W2ulxgIFLkDekpmRGXW3_-DECpNLeXKkRwQkOcKy92iWDJjBcOz7BOmHLw9CtEytKlPdw7F2F7Q5MBn_lPuOjlWy-rvPf3NbVe0Vlzi0owbx4-Heh7YtmG6k-C39vfRe2QnBtES0jvbW5YHFV1hiaNru8cnEB7YVr-uO31Ba3U9UuTyusksG7Uxtm3YyXni7eH3T8s06vFPWkgZmjnX2On_klz68xKQNCSK3wRIRQmXMyGXJE_9Fg-TzkBzD23Jhl-bOp0wk18tTSMpcQyfWlINZmMzM5pNHtRbLm36pk-kSm0NmD4eCiEyg2uNeFKRLFT6g98-StC_2QOgpkoblrbs5ceLbc5aq_OCZrYXplaKpndS1-AqY0B5w099pGgRo3EcYp5btyqo67-pWil9kcymGh9dy9Nl8vduHkzZYpnIj98DZ0Wr2U_sbym0pVzFFhK5455WN21yZxf0_qVLUERXp3UDr9WAu8zGSNw_n_Fr_ypmJ8f13_ERCtiU9kLtK5pagOFiXExz0d8dkvlmxAax7x8zzptv1mlEtKzFv9WQDPHsdWwL_fydxpkDzA1BffoTUeNDBVanst_7Pybh7yEWbeyyzBee3Qp-_xqG7fTgcgKP1jaWBFSZ_KgRrh-1BrzlM2pJo0ddwuY60ralmMD1nTBRRdYnLBI0uWNIYs1sN7avSM_hvVH8IWlmjl5HURu1FemKKbftuD2mJvH2Qtq2YKGqSQ2Pz-5KjtLjg_oCbpc-A1Y8OoJ5QsG4dT8OescwEFAilXYHt1WFIVg-xAuapTB5yI7vPzWl-fWovmxqJr0hf2uDdRy8gh0glKC3ydXHr7FLcUZaVrbxbp3DEktiT_A9DoO4N58PoZ9mEajQgEwWghruXSiU2_y8aRkBifRlRXx3Kbr4_GLzV_AQjoCH1wGjAtflvR229kLCYXMPGbQZvdO_raZIpnN_wV3cHgdmFSu3mrbgMDl0xyvdt7UMAFR488HDysYTamJo3Jpgxmwx8tOk4EQ_yufuxQA9OrUuOeqsPj7Q59qmeTnP67CTmvJHM8-Wn2jnFupgi94VGoGIkmItsHqobv--w9_GUBta-OjWagLxHQ6eB2i5zOSuIJzWrXXyUPDnOYjY7iyHakv6d5ZnTCO8um8cEre0iKoVs8Ktu0oYPyBRg93Cr3MraUszdf85_O8Q5o8zIFftt21Gl-Nu8H3awyUpNlUb5TyVSrxDYtdZSg3rQaxDNL8SxCeD4cMo7vymYjdye6-0Bg2eggJ_fmR_280Ifh2gWXqjoZlqlDjrHBbsXYURZI1k0OJIv4xJ0rJin1RjOBbRBhjcrMz9cdfxuQ_lmUrNl5u8pssQztETGwSnqe_AFeAs2L6PO66N7nisVshMtZ3NXsQSBezM-D-JavwxITmTJmyrBqWPFu8J3tHb4uQA-_HVIce3Bq6bSBWJVPCjDPLISeSjA5BIoPkepmxxX0w9_8SgQKFlHK5QLxZa2Ehnq0vRmitwGP5up_SpFAO7VsUT2_QEyThjgQQ190xprzN1BixWFX_ZlnU4cq3CqXuSjTXMNbaMgQAUcR3QNhdbxfffEYtW7rWROWSrIjJ_trbT3oXSL2crIQN3Zs6xuJRwIUHclwCHdU7w0wzohJxx-EPOixBMD4XOyLm7WVltRqMVki7YLXEL1jOfFepY662ZEA3HTd2dt_hAs_toklFmg30dF0oNDQKlmqG57G2C_dKE7DMdNgV13UyZSGxrdZAKZsO91LLmMF2aS_kqoE0fjcFcrKEk2uVyCGSFArJ57oUdEHeWMP76hXEc8vkXgpTebL3ZEDSB8JxRTeU_2I4l_JWt8kobhqS-hFYiC49kIuRds5VKY3H0K1LoVblPsrMp-9b8dOja4KOefVfZY7PBUdIzblX_mbiTAPCiSka_ob6WUaPv_TTaqwoF6qXOfp3zcfzB79d9s6HWiD4HTaLeqyu1MXmzJeLAzIINk3Hg5tFFnoMRatxy00WY1QonwGZHuIqAWoKlH2eW4JMn_VHS3hYNiFVFgad8GZuqAcVYiig0PoW24pviEVhmRHgdFj7tFtOVVhXDFnTlxduzIJcG6HgLM5XbmPEXmbl4HqUFWlUYbFK0qGBFkPVoxnAK-MNcSsd1z_z2FwYyl6umcni25SSGldzKRur0NMscl8cr8ngoU3w7eYwiWcOKDAHGoNMuSZYCphhPH9_VWhAXaLHlvU4QxN49sfEJa9gjyTye3BbzUrPqIzNyhuRsY1ssOY-jzt9oAXZdJkjT4czk0MC_i8Yf7Sb9ulGnfxznRw4kChaAhOSggI1GK5VwhlbQVZ-Yf1mfpiy7K1doii1rTSC5tmzUZNkhuEzT0571FmQYk839pzpaSKEDme08P9hBm_rJJp7GZ6qV9F04GlcMJ5wPo2fuxZ7E3kXn3Q5wqkwWYmRcgp1sHHBoJzwqvU76-ezpBHhsju5zQTfdsDadMi6OLmC_awrWUftKEpn5oR3oSQR3ZnfdN1sQPTbfyfIaGJpqzzFeWbx0cF9J4gcBNx1-q9m3xnSTt1lGN5MhruHlGO577Sypifiw8rtf-GDJJ2NFm6uUk1d007fhrHTAbFkI25RtflFf-zVRFD2Wg2v_lCPzKuXfRCmBmkJIpb4JauiA-lGTpx2wai3gkp0NwHjwBz61gJiiUdQMvccTsUVmdOzJJA-MbzyDYwKXuTAmQdGB3FtmYrLcygbR111eDVUxpRjMy5JFguJuHySax03DD5PD_EPb9_l4orPzFpFHl2kTVzosyM-ow46hACKF3WawJ-BHsWMpMHNLCjzQ-RBbHsfHY2VI9xomILRu_8d_fS1BzsA256pz5rTZAMp9XUZVbc-RPC1t830sbfBNdGPs_QlaOrkEbssmK3hYC1x4nhb4Fpfp5UErV348cngwniEhXBNzrbt1uebA2fNslqWwSxTENanpd7Nhu2-zCGnZBG1OWcgO9865jdDZf5AZm_lQ64pF7lJftkfMNalYmg35URiD_Ykiqp0V7TIKzJYrb6DFqtwfMIqhHHSnv7MCQRO7JwNyrE588k7cgJEdGJYIX650il8LTk5zv7Dnn9MRo3niGWpp7wD0lUt71wYh8eB1mQxn6K_56U_spczYrcOujWLVr3GWP933z94s3QwQGCrDvz5S8_h4ESSnD0Qw58TXft9mLDe9cxrGwRxlRAjqfnt-afqR6cc-1zsQQHO2Kzlnu8Zx02nRPgWHhXpbw_Hj3LZuj9QFLxeD5yhQpT7AreyFuQ-NveThGZUi7Pk7c30rgOAL8ILR7JKqMNXVP-W9L4V3Zx_RVHAA1id0xBuaSF_gbSU6nqPjty_77TOfpoyq4wZQFAT4F_U5T1hBnnhUzDyXBhwtHZiA2Wt9MSawvHVrDhF-GCvJzZ5uSkuBFdU0kopOuEDKlmCHkeHjRytCqI-ynbChm2EtZoEcyPXwRI-L_Z2tw_w-OzkkPqRsFNlofds-0Q_yrlQk1L2DMQkeywehCyBNWVtK39SkGwv4Fa3kb5oRw-QAD6CAxrMvmEHCONUDAtyQRkpRQomsjnsEM2yCDlfaVC6Ak2mnchUwRSolwywzA8JjfRzbhCuL5abVIqcw4UUuDo51s_udZAX3kutlaYwfxUmtL8NlihqmbyUDTmZw-rpOhNuOEWC3UOFBfRDaZIc1tGWrwwWEd7ZaWuFNuB21WZ8DN81OmLDmd6d0nmMX-zvzFLil-xBtNLSMKsEm6PPtiax3hCgI7oJKVwlFsDkn85jxD6Ww7G52H9UDA4yE0SmiJjVGQZWdl3oE4uWoWnF3Bsa3Ucx1LCciCEjBxQtie6k_G1rQbLSOQ0f-9yGoMlSdUlylRtqR9qzpcxKT4FtL2NJR2gIb48Vqf5UkRfrmX5hEdQL92wsBiAGNAls2IrZAEJ284jA1xI0DrG0r4CjyD9DZZZDibQRynilvqesW2JsbiOJPZqB5TdO1gYNfdNYNkDHEm9fI76aelxb2EJOxWNtK6k9_ZkKcmth-XFxs_H860ZuqlTWLD26Z43YTTKWq_J2iJ20cYsX0NRlbs2sSrKB-OqR9ra91f4EBgblxvE_dSWhBbhdOG2N5bOX3fLF16S25FHbGxWgLrhj7Gj3p5_DiQ9oYQktOgSToAiOjj2RLF_x4JMhFQhLKQNeqwtaQB8fbELIVgfSnNhBs8IHWy5zCtAL96BQrgif0UlS6uMsyMDVZd9g-dkYRoNDZxMmOovxoUegfu58Zokd2-nme-k_-c-FfF8RHBt8oXUyswhtPSKa1kDFJ6pxFs-ZMDNboVTW7SBl-VrWCSfwXAXsCsNraehmNpa1AQpMa_NjarW0okGewMa2MQN6o5QmmfFESdxhOeQKzeJ-rqskhLMVt9Qj_c-iSbE3h7IeY7WY34zd0s5QjvodOG4LLzaqF9lSiuFAtHaDn1HptGBU197Wb3DdPLxiHlApAYyXlg1PY-QoM1LgmHKtKo-BcZtbtr8sla7wIhdJR3GlM-CiPTOzHOl8pqM-nfLq03Mn21_iGVZObj9pJu816WZBonE6HhLOMf9nULZdQsUM04F6iOxERwNI51S0I1RzGDdh_MGDL6BEjCvrRKDCZ4lts_PtcNlOwqLGPjoYb-lYvfgJKER8TIF2tTIzy-Fdav2KP2SfhhlaQFXr-XlqC-5vrZ-ff7-h5SVXr8nStivYmAJ8aW0WIry9h7G56U5NH0V_3a4J86vgW9-Pq4HQ-ylF2trq2B_Wt6KuERFkNU3fNyxWCrl7MO2I1_DuavzaxtAK2sZtS2X1wtkpBEVY1CQqhPs-dYJ3YchR6kC2vl0wwGx1PbrJKBLWfdS7JkXrhepsMvHcyjmxQwGRg-Ye5-nDtkSoe5feWuRhp2vYczR4TcjGhBl7ii0wnezYLsbwtBgbvxHGvIV6nLuwUerLM2MIWZUmt5wxhGkxP5_v-F1xvVE19qqxAwJAVA7RW-jbtsBcYTqEJERR4EtMu44c9ntdh8Y6xn39UX6NrrGUXLUzxqD9UDRsmY5esvywCEmaq8Ra3LIkh5GnB4u-ir-DltkD42cAvQunoVomZ0Vl0ShPvejj3tae2MvhodHUAlPvr7hSxD9V-Jl3P1tUfoi02tB6Dwig2iJqwf1-EdIusujx6RmaikDzuE5fr7ZfAbenzHS8mvxuVg6Uy4kxKHofB4AvsWhzXcj_05jZmdI2jS8KO4q0O-ldDODUmtzHDLlRD5SMDvnPBbxE2pU8GWooy15E_3gMOJRtsnoGsA3RS68c-d9Xm8EOaE-3unnxOQKroXekstekKJ4PQmEKt312GA1G7wiUJZiEdI6qTHExK9tKbS9V77SMPZu3gCDM042gvPe0V4mDYJIRxuNr-mDR9bUBZ8NLRq54iVViTxBddK4OtpO1snPkuHwVhr_yLwta8YbQvEtXhSUjfJg37PSvnfSRBEepxepEM9lblnNTGuYcahZeQaCulfXf5YJBcn2j4ptVVpWbBgQy_izBJo8z1IVXXCkSSJgSdrRkPvjhRUTC7wTO6OPoMVqDAEy3QgSfVl9BPL0nWf5483tBlnzC_kGWvfBsEkLl1xmrMrnAspIOgutRi7jk_gcrY-sbNzE1xeVNQATYof3NhU_-Ztx2WCjUl4BqBoV49GAymzR31DFi7r6S9W_qXo_REDMy51tQNlUKdH1EDJDdQAN8CfvLRqxPFcKBAy9zC95sAdEwqbw4NAAoFKUXLvyrSlDjgzt1dqd1ti1XIEN1kGENG5qSpEZhfSadYahbDz8DnzcClJUfIHZZQbWZwuftXkGYvzI_IixIG3Ofe-M_0EhAWM_Hwg7POxaI6iUAaooNdv0Sbdvgll2_3RZDCt4ejfaj5mX3VZuVR7FgDboRo2tIMx3btPSHQptVXPVCjqRqxkwze40LhV2XciTIg88LygF6XCpk-xcsaEPLERGLLP_hYROP-9GnDgW8MvzBGFoDLJb25-rQ6XSWfuNVpsYxOz5UbCoeEm4s_zbjEFWlQoRJ0n3vu-iVuBhka-nsZdTd2l_NqXWz5dU318TGKu6x8b6BE5ZZMvz3cwJLpp3pZpoDaEs1eCEDxC04NfGBikrSBC20-QP-aluNH5rgtnWzUFj7UmsveMsiwAlLRNOYu3fH5PCeXlxGeudzkEnAIiyHKXHL3mAIblX0jg3QnoCywOw6_XNeHx5V456dwI-iqPn46dGjpOO862RAR9-hOoQESZ4-uvLsVua6N7B7eyU2eECjqD-mydo1hRbBVMxRxgV1svAxiL70jzsi2PRPAtMEQCMOB_WcktlmeQiJg31xQi6ZX0axBtJnOvAABjnfQ8gohVxAMmp_bmbJrRpLXDHTWB43oRfJxwV87nTMw6u4Kvt3_FoZwvAR-S9hBUq5L64F6j8i1N9VMrELQhrE45lenCwpeAwCrntGaLlDaqsO3BuVlmNs84EUzC-A-piI3DQvEzo2QOkeVRCJoXyKl8QRSB9rrUtwEx46RXiJxO-R2NzGebqT9OX1aA-WU68mdyi_mmpuedNJeyOtoiY7khlEz0bHpbm1gd412sagQv1b_YyULsS1oTH43Wg9dvfQdc7vZzyTdhCG1FjHEC9R75K2hvqPIK4387_B5jeSc2YfkuIcbDK0pANEtz1opk-k4HZDqdxDI689Dd9tiqs-tSx39p43xSvWkr4xKFBA6UiC5CAaZ3JZEWeJh1_aHH3QVby7KpIz5shKVBQ3618YH_-VQaOEkRSPE5Psq_QuSI1GwgbH0nJVL9UhQDZXda_XGttpnhAJ4vi0X1iuSEpwR4nMRY8cqpUXhj9xMo0P7nti-XhFqbj2i_xRUG1Jetc8j6D-sGUwOK_kKEJUhIeimy-N7Mb2QKRSn8cH6xeG_2QTSEMRmP0Eic0wnl4qrTQi2V38KDF7GIKZta-g5uC4rUzXDJiJz4EPka8olj7RgcIKp1F6x6rwjdfi4y7RVH4GBEFJMhvu-C2otEL2M5BCa6CuU0VuKmGFCXch3J_XVI3l3lATW2Cv050St5jDhgRglOImOIvIoc3-gvHaur1GpSmvrue3m9pwvbc7I6RLQqtFB9Rq4eBXV7WENYcpXVrMNeA_tUCeJ1meBKYoT8RanwmnRIf4O_4KkrGVQ2oEKL805rjhUWQiiN4_AYv-ST-x_-fxK1X74ZgTbDRDEhvEnDE7D3Qk7uxnUmEnuXweB2wgoegBsaaFoHfPb4GzpCUNikqd8GOoTBjZeP3x4ijLL4FCuZMErHUTI0AIi_P6ia8qhoqtkwZOQGk8NkFX-aygph7LGNB5GY2puFqTGVy6OwH_DQcV1zUabpITK3B9d683FJordjNyCLP367LH9e6kw-zOnJgzanqm1qg7Ve_EG5Qw83Sm_aPw4mNfI2B2Ad3SJYpsiT53ijAXzLhTRsHMn61h400kCgdRTnttkafgnfBbNjkJjmgMdDMNqPHDjJvZORm7C6niGUw9MFkkic3bf0-v1fDuvK1d8Pa90FQ2ajI-MSgIXAqemOkYKy1cCGkbcwrPrXKsfotrH-FEHVQ-JtLDRJpxmR2eEaj-HqU7EsupaOqm7PjAeurTEKfcz3aM7mvtvGCZQNc6-satIOmmMOvN5yBTqgXJWWzzUFsWMLZ4HdUXwSHU6HQIdmRm_gO87P4VUmazdWP6ooIdovsJ5sPQwAZNc19w_OAHjJr_LvHwOS8rGM7gTCcXkaGuM6pjQffaOx6TgEcON6vKtGd3Xfi9nRN5VuGGJDnUcjIez-OPFqzOXNeT0Du8HnlRd0l89MWU-h6wSO0rWA_1BRK177k4sk5pE2SdjN-95zEWvIQg_mugOhosPyAjadi--XPAq5O9YUrj_V8375AEyEN5P4XweHeCjAcWcJps8IrBegKaDzXeYH4kYd_UAdFWvJ1qDi4PYcszqSX3TA87C9iTI8UmVkjnpxcpcci63siO_1O1WosbsIzbaI9aiSHr8tLBubWxKNVVBkGIHfbkA6eeWJFZoCdtB3oCvUrla7DDaU3wkHe-MwYzVB-ZW_HZWlXFfjpERpOoEC3I7Ik65e9jsdWMvF1WOKMP3Gnx9Sqo1152j2PQPZk7RFuG0qG2NUuwYyZNF1iD2AWYiZqIwTMNItRz6GSKmGdj6NJhXv9B5_b8LTbYqBIQ0MQKvoGstTb5_mBTLmO71HRXj61oV4arlCbxW5GOwtgcDtXKq3ZlfxAlwMhiNJpOHHFyM4cbX9pwUx3aakAfM8qn1eNVJcVEnFJjuHvLBlRz8-dy71svtWL_6sXFgB0ea-Ul4KEa018u2JpXBS9rlij7yzy5LV9F79n0AsGaoIYrur7DgMRuHExU8MXyZGzzdzorUjoQw2VHdBUuszoCzjGAWUFUoWggFKz8zIe23nhdlE9fX1WBUwpydjOsHOEeGzLZEL4ToXZXGXS9yay7PZb8ky_po_MQ8BCoaCfwqhCpXf5Pf1RbdsgnnkAkyXDS3iVPLqgwCskzKt4k-Ak90ucT_O9zFe7aewYHAUeVJj8KxtjPjZQ3pA7YYk2Y30TJiQeXfSsYM44OZUgNJEhzUf7_sDiaUECDg1PaPVuTzVuiCml5uSYOkNO2Cq3Hn2P9Yywp4RZG6jI0-6cyL4Tk-6wIZfDF1TNUk5I6tLORDUCIp4DaP8cdTnMENaYfjcNPD2MRIkegai-AwDdwxTJoQhMTLxJz-o5g2r0WMV2BmwAH0NYVjXc9OoOnrLP2AZGw1tbEDnxtJGFlKD10uLg3cqKBpeOEA-q8sgL3bCFDMsSmBQtwCSzGZPB5yIRLCuNnWvFBS3eBjDo6L8Hhq_bAGIsxRYY6IDnV3RIgsT6AUmFoQ9ubI1WfGi4L7V78NRuJaKLL_l8n3XVnI1qbJR0PI5DKEA2kpgZWDxHJDQesgslk5ouZoG5Yr3_qpPchqaEWdzgN7kSCiENvUSPYnXgNPQW31LSQAM8UO3XWm4LYNrc4TFCLd2WuOfwQCN-oiR_30ExG2KCG6_7FOtMZdqP1mcLeoqT32TTdJkVYoje7eLKFZCRGlK7m24I7sSGqd-ycWXQYRStV7Jc4i5QMuGziHw99xquXzc38xE6oCOU18EKuuq89KL2spfSEqi2THMgMdM4YEoe_k-sPbaVjydn-Nr-NnmmZCPcajFub-80E1Umq-SKWCCq6fznnCsGi4Gbv3qY1DnRymOz6XaDaXV_NWr6W7Gy20nWBKOYLDR5B_tZFrXKpoWrWjrRApXsMfHmPAzd8N1txer_9L-Gw9gYgldhR6Z6U_trVCL33jdL_YYvNdAtHu9APMaYxGcm7U7DTZjUtvtvtXArVGJ2DaXzMpInUQCqhLIa7thPxpyKrd2XEJJSQA9NsVS0-6MT0YOJDgNSUhIBd1fKFS-JnZJ2RdJgkwt0SjJJ2zEPJ9TNSs95gp7rgETZGABpxtfm2h_wP0Z44ClYRsXl8GL55qeGjcmkEO9BcRQP6nyrLHFti9RFdsDOuxe9H8kwvvowEGRyc-or-uzNxH0Q9BiuliVbmSP-IlbU7K0H4C19AJLD00bN2XvGbAAb7daqscSkUWBMb5rTYGBamo_jYdOq8sYcN32YudlKuzoqhMHdl_K9hvyy_0nhk-rinCyFpPKUjJ_XhGyqdzPjiHhsXxjQK1i5n_YLkrppwYGh1MF69awlRLVWwPQGfxvXEd-2h-7ns5K8C85Z3sdD1jsp0RaarDrC7qsyB83f1rwJ2ccyh71QonxJppAt-Y7SmPMj9XcwZOCbgaF4_x4H8nrs4s95BwvoWbdi1009LMuJRKOY04-lTogMC-HA51jTkJtm5xmHI2cfFqDesn-TjGBq156-k9Z8Bj1_NMQFTvokuJY3fhiob0m7NKSVrWLLpQR6H1cKgCGNso3jZs2VFDEnlWUTyp3T5r8CFsKFKoe_grMau2qjF-zoXgAH1VUV8_XnfWfHh_xDJeI1bEaQ6WwtE60nRmj1Xdiw_w0JnlSq9oM5v45uzC3SksfTjLBrHtK11S4V3kjrMHmUDScIdWL0H5lfZu84vF_IXthE1zr50baxqoJ2jEtCTG3JRUJOupGQz-SKhqzgtzNPLSaAsfr4d9npcf6qmbP9zT7rGZ4gj6JUboj-XEHPXhWTHnTRIsYNYh4444Ii3z8jWDaD4BPDVoPdG3lbTnoHNeI0b1dGqDz71la1iiLIXWGOiPHwbvM4JLycOI6HXO8AA146zQUEWGZygg-e7ZLoNkbkqQvy-I6v56vEq9busks6dlp1spGM7D-SKJnmFXgTzmsRpkUlKUgOFRuHKgIWXQKZ25s8giuDTx5OLcuKrjvw_YhoZMeceHCqiHV3wbjZq_TLNRhJxdvWYy7BSZMjtJgF-GiKE7k1WgabHKqY7J6nSeTtASB6LimEe8JxcYmLycUmxSzgP8WkB0IyklccRE_h7_wbXUm8AOYH2Uzst8wWfPk0BZclWhIMf-lHDu0w4j2UhpJYyZrRrc4oMmmr-QUPmNs7V-bGxqjTmyXhUO8s3I_ZyuFWhFuuTk1OqunN5fRoC5UD27wZSZAe3VLGlyKc3WcSW7mSRvDohLAGIc29SIGWFhcXm6qd938RLrzl0JzdwGJUEfPwjSp9bC1nlr9a0tAHksDaS62pm1PtHsk3XNLPH3hUOiFrveXIhTpgg_56aF1nPZaBgOv3BSrNBKXcCqN3Pk1rqzxQjlxXZQztYiYJPVi0o9qt60LUO3LFhjjY2yjRUU4iajvLna2nzg_d9JkuGUeDZMjeezgV3Za9QxJPEbdQAyvIhURLspA_KhBJ67Q5gX02IAyo7135j54Ke2Zteo3W130Awa-RHk28rpJM2GWaiCOS1_JIvyb0R7IamiOkhp4ThHy1HdiIU1DIFvNEMxZxzVlYVmHP4FF-KGWqM5kESLwA1QRmRwSIDBZdhVf0IqaEqh3fnA7FuKF2b8AiAQl6xLNidenHMbgGNXerOhVk0oBaY-61PcBHXMGHJXwrYOclSVNhIC5KCboio_D5zgr42F-PXbyqtgxBxpt7zfa2OFyCUqk_s3t0iH84vWuMzYjCd0fSMD5UWN7G0W4mFqrIlpg3qV2PQL-9Ym1XJ-qOlmdq8s2cNtp2kek8nGlqi9AP6PrmK56VMTm9LlFJtBo827mOIthcohaHB6222EIhHizyHkuYYWrJ4zT1eOsP2t69N6pgjviP9YLLmuTqKevq4zN9ZAUJeUITuzjGZ3cuIQxXSEguVTLbO8mg6nVHmNbdqrXsJoDTMsKxUs2PNueb49gCsKBUVrK6U_eDqLh-Y1llFXqb_Nw3bHSdNWC4wG1eBVpln1bFcyxYWdNVY8Yy6HrpWa_wtI1sLqdrme6ISsxp2sYk1hDvehh0YPQ1mjaeoc-YZFdDQe5LJRnJtlJUylTDbTtQCJv67ty9xFoZjkSha4trndFHsS-hmzZAFK5cyh2qgPK1B4DxdmWMSZ5WHr1Ad2OQwpU3I2t-J5tcoyU_OGEFI9T4qxapzHOPS0CdbbUuxQLEdynvOwX_9uN5jIiDayljtumpV5cCYBZG_FoloeALmqnj2YMAzD2xsi9izJleJ1PG3I2UeLuya5vxdUG4Pv_q6fyg3ds1HXAkEa77gsEgMfOstiGb6PoK_88dkDbZxcmt70V4LripAxRr9gIk6XVKZ1mr2kjPxZnYt_6zxjYt2tD6SA2BlUOSJuPYZOe9G-dmcDDTM-S7YS6c8b1h3YFUDt3YBJFVFintOK7RGWZPOxv7w3LIH6k6VBjI5z4kSYaXBweX0KiHGBqwAYepMqwa_k-v9nWRu7HwFfnu_6vgq9oaqOjFnue94Vb3l4BcjartewIus-oX9op8EpqW6SFv5KqX1F0Glufhhqb-VySLxu6bLx8EMENYkO-l_rqfY-SDcQvwOfgbaWYQo085bwfCn4u-JtoP9Cqt2MUABuE6nnDZSfWFxfvlocU4WDA33p8j4XM5bR-dTROeiixlXTvDLoWGiVAc1UBrAcXElddT1_wrFJ_r0u9i0oYgv5zOBIb37N3PZ016PePaZHXIac7-QnX1Ld8SnDTN1E9TW7QULEy0XhTcea4_MTIVD2vXL81fU8nhnBOK061TIEWym-FbdalzeYKXnhrfquJNN3EmEkXp1v9eMCbum0ctZ0NtXRvZYHMIVZ8pm7BDjcPhZszir4LZlxTMrjdC-Alsy6IIuNc1JBtLqWhFmfPmrAW7qIux6ftSL8J6ufyp0EYixij8SJ3LFAyKSPhCPRklKjp4zNGRe5uzm_-8QZtx1-t6UUtg3CZyimAHMAY7hFbxNRiHmiJvaIV8k5UuR-e6pFV07pi1fVvoVqdHzNfUvaQl5l7ah4Cq79ZctwZQKBch8MTBt9Xeo667WKib0soF0FupAr6Rdq5pcSHX-QEN2CxX55oPd8dZZxgWA72O3d6YMaXjUwgTuk-Mj5ipZkMa-90atcZwXcy0js787jgSqv6-KwQwolYLm3gUKcu529wXdtmqdFDPoWs3r6yvfVCxYiekwrwkgVanFpxesw_jaIWP7pR4kw9DXTpBWtevrpUjfYOoXNfVZpvhc9bTeByG5p-xq6myiC6emyJ68fOlIL5I2qDK0HCSDtOHtVf4n2wVLr7P37q4DlOMq2zta45Ug69wf27EGnT0w91S3g6W88nEgYCRWShrbLFgMEx1M0H6EEWdJSbbH7BRTCkPvwjE2btTBTDnqZBhYaIWeg95K0xfcLydfcPcX_c-yp9JUZtQNZU1Xxu32IT5ZOZrEsnupO4YcauEQsuj3Y8VZYJFkrlmKEJVM7fMYRw-CgTHiE4Cty1l3o0OsJFIz4OwNmKNukkTXK_Z_gBNTrlNP57YEK7Z8D8wQNIvb3NRtj0s9680SwbPT0GoidBT8hzFUIZhQc5MpbYXgk-dsLYlo-7qnivvaqGJvqlR_SSDuUGeWwRRKLyDHprWt4nEbBo4AWkIMDRLrTvXlD-C8f4RKcphn6CrX2JMppuxHCzJ94IiwFTG2PqMmEo5xayZj2EU56dl_8VLl7j7kpvMF04Iu4iCFO1sGrJIzxOPi5ACON7uIr0fXNAbx2uIdB1CEneZwmGuFs4vEOyiar_RO9W8MfjBedVjnvyJ3pRxw-rLygH24m5lsO0cLL9NjIxrVAWTtRjHYPc-hg_rJe_wRYPxxxFcewrM6yxDVXYgXAk7W6MdryFeCrvw1JtBwuqTx_kqNtmU1F4iqex5N6xSmrOdWSmrr8REEmaHBNl5oGlSmV7BXJOY_2NpjgLHIv-xXvc9lW6CUkzdZGx_EQJG8-P3pV1TmteBQpVD4oDpX_wrCyz1egwRG4koIjjwOCPk2UxGUpUVfpMvrVYlHejwVwDqcSN7Husr1_sFEp_M1Rc9WJm6ygR4CbV8IMlN5LkordhJEaGTN7G6Ke6Mq4Xbk2nyMygXVJiDFC1WS8Bq42drptoMM30ymOCMRueOlC4Pj32NIhlXvyj718Zsa8uI-gdZvt64C22_hj0ayTItn5L96A6YwKeHF4CSbhn0wdqW6Hw5ZU7jBYsihGA5kpcs4D_Yk7B4BlD4DThk8tsh-icl3rwAlZpSlA3Ne2w9r_L1NhIhjmSaJMCJj7EzbiADCm-HOcCkjPB7UCRuiisdoiReJfH56PA8HzhwDeMqMVuaWmqkTW-44aFb3osrQVGoXLR6Ee6j1nYIp_oSa7AUtz4Fs78yB4p0kzqKGyPyIZWuUJTGgyktWsRqldV1LaUK8u1rgGG5CrSJ6q5JKC-3QZRLBjbyh5YQJVbuatmJzUrVQadFCWQaHW8x0JQybINGqVR4cA3MDUFwhsz3vtShE82wzoB9JtBq0TDnXioE1s9BgBmc1QrQ7BusJQfDdCzOfaTwNupZ7NtJ1GWbK3uN6a4i9L6dAHXoHtho7Qxty1v6SmLswL9W2C6XrAobdc7lfpLpjJhBrcSgM95xOmnLu1EWMme9HlJuG3sMLflDU1iA3_z2oS4Jytor1XQ2L-Gs_yavKAMR0fY9_1_QhcGbD-FVPZSN2UKCw9NODu7SeguYoZ9StFN07_0XggpH91rLNITl1VFEuDKHJ-flHixDtoyUiKvGVz_hqnzuZjwbKHxJapJt9zMOj_yW6bJSfyA0_inKItpws5JekyPhxtf9lF5sreGlOiNjpVLMliJPGdnt6Zy-hCZgO3TmGNTQSBlZXWK9xZwgi_3YajEmOM_CK6ZZsZw8cARHIUejBfRv_CmsXTwgnm0GDb2dDYb44mlp2NE4r-WWhSpVNXQNiONQjhfz1Q2YHMbSFS4R1pSAPniRKCzGJpIyHbQs8xsqq4c0obbmwp6hxnbU0XWJ3CYU_wfVovGfkK5Ok6HVlMqk0NL9zGws9_ZMHerQ5gBvfKzeVJcYhMY8ssXGJa1tklobOX0aD-u8abjiPv2daJ-nYZhuU3L7A1E2QPVXuK5YVFVkbrITeuRm-VOy3gAXg8oOuKZfQdvYn_FU1lRTvDuIrFV0BV3PIAcgce_1vq_P-TsoYmrpFT759JvQ8VhVFge52NfQPMEqLynZeJ6dkzNNG9jR2QNLV2Po68jdxPP4ysQ0yxSxggmUPr8ZJDhr-Jbfp5bOMxPpluB9LCiD6QySCMp8-oYeLHPjFzjAaBqRf72WAgzcUfdVyUKnHM0py7pqNGbylNIphIv_Qe0ABygK0Y87nfhlTha96nywbgxqO--uO8eturEYockIMHvz5FBzpQ2L2BgxlRKGev1xQXGhugb2w-YFhTnbcG9uni8oAjVsbl-L0WNobELzRcrD3rV87UouzyP2lb6N6byOmoA7_8XGaOsgR8Bk_wf7U0bRxuqZMAUWOD9ir8eyRN3nGVKOij3EowgIICq8aMpjP3KiVV2AEZ3QveErTEhC9yh5TYaJNxC6eEmXOLgm5AWbmejUt320aheZl_W40UOgPFefALlRtMjj0loq6WjPuU1xNSjKoG8CB68s_kwMOL3bFNeuhbzy0udWDsgBI5spVhjKrYk7-CNouAtoxu30Y6IjgEvXi_jSrvUmHskfWnGE0r8zUSUQPLNEn83PLupCWQcsh0_HmN3T1cjxsGj9ljjfMkA-S7U_JghA1RipyFUrrFR6Jkg7dt-C6Df1tEfq19XxCsKgdvEhjOKrxKTrqBdjsnJeGI9Kjc7nlRs644XqjvUlxzDlxjJ2eQ0gSA09tQ2h-VaeH9Fiy57W7nLw8KhrjICjx48llKLrcBVBWXdWoFZHh4ZNayOSlB51YJZlBDttprUHrwAQKAI7YyuXr-0O7AFMPbTPKGOpfjdibT3WKUfvousqp7H_PBpZYfA8wr7XeVGSfstGankIhz8c0yBoFvoKq0F5FlWRUQV8QqS7cMCLVuTABI4jCQ26zOCO6P0VWYv6YygWk48sC43rpApPhVuDsuw_kuyI8MR6JrmAmsXf2fUAkACPnEM9V4rpQKcE2i_b96gCDGcF3kM2PJaiWEfFX2C2en5ZvXqrfagxQ4L3rbvpBZhT-T3g5rlSIYjGhcxx57ql8ZzZ7SSPei-NmkuRnP8_TsbCxhg1ZWdFEOqriefzH_r_GzneoBlbRbq3HBHakG43gxNSep7b2QPX5YR_HFLYUe0KtY_squSyb1APCFR_5moSN9SL0gmK2VRrOvR_g4mzxIgoYf0y9tB2VEyUL7Ep8fSIjhso5MiJHGhPXerxivrYRPwVW37nGNwIAa6apIP6IVpHXAH4eWyr7R3IHXnFetVkvmZzkuEUhz_7XhLq1D9mNUURfV8yDMfFR4mAS-un91t-sgHMA4qf_334zE0-YWlSCmVCpQYGyhSyKji8dYSmBLiOpqxBQO_9ocSigm3sE0Wq4k0dYtIz_-upKPEhlXzN3TFA5XJP6mUW-9z0dKJikvh3WpXp_byzQUnWJf7TKXovgVZsbiZn3KjDltffL9zPiVAu7F_PFPQV1jHH4H_r22cs9nVD8JNnSCthjzkxbZeAE-eXhiJtwf8GeGRVZmM3RPPDMu_DobyYuTMvqRTmkkLVOv1JgiYpxPFsGELAT22Qz5z8s1zMXRDO9NREXcaiGZJyecJsYpScnE_AQwg82PCpJhgz57GJfjooNkAmzJRPNmmm53gkfxygbcmQ8uYeQVdel7_gpYwu41TD8fZrZb6bFRb7ZmLnnMtJaJ67fOBTY7fh20tfHDCObK3cOF5enVtIxFl1jjKiDwp04twR9Sx0mKxbGEaG5PVan6IxIXmI8d6iG7tWINJgJBx2c0YRXN2MAiZ04G9YOefzc6KN3SECJ3XOju1BX_Nc5muyW8R6XbLBGhePT6_g5Wn_o5qKdEQUJrsLeJo7HBy7AkbnQVGmRlV0ooRGjQMEzD3u9evxO_7YCWgM0wvX7nr6OcjwMR50VZm0nqp6pNcobyuNKPPny11BlZ8MVCCd10kp6-tRkS_l-O6GD0svJvdQDrROzT86phoNjTPol7tA4MsZ22XNmwr8EFp3DbeESsRYPyHXJsHbtRj7vKPNEQ5xIDaqJ4EDrB2goq_NBgIeMfX-1la4436_UEtXR0XjcfKSRU52WkwqHca4EI8f0_-rHK1Scuh9zdEuS4tAftLPGuTWSaCH_3ZsI_gojw6KAd5CHNAEup3Jfp-8w_oXbQzgcDE039ZFR2T0xw9sCEiTUOa5v8se-wXiipA0vJ5JkuxwEhTpQgRifoRfajWHukfQCTpQV8jX2Rq0xUCdPjepxiwKIMbbjd4cBFL0vwa4kq9DauVRYtc5NAJsEtEHMKvyvepq-AGWQ3o53TttFkXfszYtW8uAEsjaGKKLWSYnyIhRpUI9WKgyEkHEf4jqzuOmXlguaQ-ILQZPxxv6fRDJrMUeBqcAI6XanGxuV-8VMZoxf4iIpL5YQ7On-krjwJ4eMzxNySg6uHY-LqRLqakeP8De_jYqjFFLeu56Hifp_Q8qBtje1Xofc6d2l8p3mRuu6Dqggoz39G9cMUx3X5vaI2SfVN4F1jo6PWS21Rq44pNJXWhD2NiJ3NmPE53cLemmSAnG1CpF2YIWmYwPF6Zg49pL139bcHzNOzoy0dcQT0Wt3EMqSAgPbqegZ1d_0btiaZ-76wrrdm7B5bXtIVwtI1mMTfiazd5MwJHhOkEtyOFgIGcBw95QqXQTw3TbDzrSrFedBoPoBHN3aeCIcG_lFL9EIbHdgNYzYxalPoWzvcwDtBeY8cHqWRJ5dPLYOzrG2xyqPsks2mNssmSOAK4Ry11w0q2hc2e2Awru_2rkEk_2yFBmxkXaSJg_ulPld-3jFAnZbKpNTUWjcdEC_ywFtybhNaiROfAChAz-lf95ca2m642Lu557c3YsIRtbzAofsAACkYD0eTuQL24fa4K4imhEUXLOMn_ddl_p9qkewUncJNZpFfCePEeiQ4yO39oEHlxi_UKIUogrU8wNKtAvV2AItWyAO_QgbEltrdAOBfLp5ZFdTr-dP9CFdEiRrsnJUuxucUr8l0XUZNF0zijF9neuSkINpwMQRBtqbadBaSWKSCrFC37G_njcRfBd-yvLToucQzXpgdiK7ec6k18nVvPg1ldqZjK9rdNuK7JwV5a2XsiEBMc6oEK4sFSoiwwIvT6BR4Ss-sVQovkZxA8Mpv-vQ6KVBiyHSpkt5Rff_2n1MDpJq62hmoWc1QmmZcPC_QdWs0A50mqfh4oZs57suGXr3p05L_QVH-oKrJgwo1tpDE89ytcKNnng5BmaJwaxDdTwuGh-QV57WxgXVUo7lyCuiLSfNjFPLYgNTIgTP_7-m68m2Yrj08wCpgxQsbC9CBD1Nj92FIiJkh0XfZ-wSLmBYuupPIJnyKbeoEoSfZCzn3hBbIVhS4fXX9qKqQyw3_DAqvK6c3H54sS3yd0pR8Z5NTd6r5LzwPHWqRYbV8FgPgneq4vgklF-uEjZlui3HpFmKmzdK70AxHbWx9aOjVrFBzQd1Ts6sbNbSAzVwKZ40JbYioF0Sc7ENTYiDO3IEusHZcOB4fXdAWbeP2In-AK7otGorSxOUjoMRaovqU-xSUHy8qu11egMtQwhagopLZAqMZpZWWzIL_0yamkdBH60Zw6e_HmWb-miX0NsxW1k3BiqXNqmROvBj196Z8tnbC96b46KlYsTToArB7KM1xGJiQl4ZwUV4prDHw4esidevE9nS89y4B3-2aN_jNE5ON9IlAg3P8QcRLL4kcobD6XjWSE44Va-XmemvaXssLkz7Q2t5F7CmZAJZDkp6ZDXp_ScBvw3Vqmxy37DrumTR3-h2HWz08PA8ODgUYwITXnbYR8E4fzmS6v9cn3kJlwVakUCpSgqwM2eRWgzkWMDPUW5tNM2knH-K2B7nzSDOdR3ey2ku9Sw8DbU-RW5C2CU1P_3EJtGQoI3aQpw4FV_Dacdoo3-7BtbUC66TDUT6fOU_LDnmA2VOh2iwGOv9DSYaDfObuKnkMcuqnjpFT80GeV2Y6x-uj15Fh2OzTy7sR9P0D3wNFJuig2H6GjmSVyJPCPI7Vj8ydomTzGMjlwKc1khAuqoZWM__-nx9qxYEci-euQ0aAJVXdMqdkDbzP8pmGN_9JrugJ9c0QFQffPpLJVpAPo3ijH6ODJOHHvr6Qtl3riUkBJC8aerNLAdp6UESvKpGgAZkQEOo8NdVkV7b4ztpoLE_O5Oeiu7ossIRF_190Me_uSyCIxGLMXsN_jP0EAHkqLxzWTYQYPkKA57n7Iq0nBEV47cGuXirKXihteOqZ7oQHL49LyF-tjIT460ffMh3_FBYN9_DCa7hmRn6BX-zvtjy7HkJEEwoFS9hL7kz3IB_YALV7SCD9NS40lY3imzC_2U6w9etJ1tjrNkMlv_v2Dc1TujnYabQHoH4nKcROJT0US6cLzFEsRLWq8W8h4P5OX4FmI6md9CxgLs_HsUVsGxrRbi2-oanXk_EkkudkB9l-Sxt6qp7bH-jXCIzGlOg-1vmnyxKRyHMSotyQevN3H1_WZ-d7NGJ6y6tDhJEd0IRaDeRgGJn6vg4rhM69g2xGKYPclVRpGv7g311fCB2OOjQBZKTuNlK6ppgaO_ryYaJzl9xctzbpmCuJsa4sGx3WtVpXLzVKt-d3wc01zxfshTSarqJ1-hqAvZM6tzX8y7OGAL8bhckcRDetWPgkS4YWSo01-xHN-lyCECXga3mkqoaOYg5b8Ocq-ALWsYBGL5RaIvKdHDWugy-2KT_WCanEkury2Z9AoYxvxn9x-4YmLSSqAEawwBiccQj7wsMzquLn2iV35nZioMtF8c47eV0MaDXzN2SSXkEyYhdsuMkZ-cnE_p8IYBmzwuYfKnHsn7lpCgNPaumwJUYKpol25LWVhaeJ8UBOpiCzkIgt5DII5xLDeXhtjvmnyEjQnH7zPzbdqxOU4eY_qF-HAzonjuTk9kLSFLNVTpASiNcclIhjktg9ZPAbON0Q9RxU9s6GmsDwaWmqzz69xK03hjWGNFVhd488ZqjOh-aU08Xj-A_YKlmor49EFL5RB1bHM9BSnqqyaIXCTZeJyWWtHhGwVcMn0M2u3OVnEzP0K3nas46o06yjQafLod8EdXJAx4bbXUikumgW8rrQhndA_UhYDb4sVHoSnx6I-fWDECd5PhfRyB4HE2MjQm6TRiFLKFgdHwjELaf2zYyndTBZs49R9YS5t8MiViPWCSDKZZSoH-sIHTEKBc6BInsVHcTy6uvTHxtgndhGwC2OnM1TK1x7n4oTWbgoQm7o2TdPW4q4foIyTmE_nAl_itjrZIO8XGQ4UQjG8PsyQDeLGkWF5QKHUtYLnoYvOmaeOU-Iwj0oiEljvGPDEmIXgK1ALBrZEsu50LfdRu1P-sI0EojK_VW-Y9aVqtjsSte6Q2bAOquassDSq7x731QntpQOz6Bqo_Lyznt__9HNyaj0STUG2OwCbBYm37xYNDVcvvx9QzK0A2PicqidQQb2L4Ly06TFkkUEgNbfX1ixl-HYOv-RGe-GP5PoFyPT0hYd0Mu-pU5qhiZSmpVWET4U3MIRXhW1m__T2e8v5v7kmKpfQowjjN5NmxvmLIo3kqb7GsoDjodBRTH82wuS3FSsjpJ0wpTVEUz1P2TUqnc6Mu5pkd_hkyOQ299A2bUCcOUPk4YcRUmSzhzBMGsX5GpgDzOzU3PA3kBNv1rM4okdzwnS3OncB2w-R4i0XkiMMb8OZLjMpDP88mjENtYjDqHfOrBJQRKzydGQgLA4K2AQOsE_ZidZ7QGvhPYoqikvqjDQ6cmkbp0MSJ9IzqxoZhZvcKwbYNKzN9n9nzQdadq-JGCFe7ddk9rII78j8x0Hbu5sH-XySl1n4U5HizSMJu3DWsu_H_hyFjBU7jSDpZWtg-FMQVl8QKXWR5N_j-mGHSJVtSotJMINzz9TurgBoa9evq3L1o5Anby1-qKvPG0HXCVno2On4UaA92-xqICdcp3HnFBXv2F8GtX6ZTo4bULy_FczDXFzOSKbYpde7SnH1IR_17EgluJnRPu9Qn_3rmnEihZqimnEPhjUA0cvYrlk4qGG4EiTTB2BFOuDW2AUcH3QkzTxCYkIUlBP8ktpp2zo0UIOVpX412Rs3OV0TkOS3lW67whFGx7bnbxFvBsxpeWCkNJLPwxZIIW7F3HFuhkTauJeTj7a_fV4GQvJYF4izNbFcHqiKj13bDDCOLOgn2aGT1veTXFpaiNaoSby6XbRJXmdznja4h11RnH5cWWF6Skrn2RMZWqCvgICeVePO_KVKOnTFLaUBoODtx_cT7ZVUeoZ7CgcOOjnNuIdzbs-IO__SX4DRd4HAMEA45ESxXfIbdMG74uroEQh34mcdy_Mq7EwsY0qGA6WE2HE8ahPABzOsaSFv61EF2Wv5CH8cHli7zeserTNqQsi0ulFBHvewFXRYioYQEXJRBwwvd0h1HFAtINNejpaCJCUImlbhkkGwcoF-IROVC8aKAZBJ7eGb3HTISP32ow5S4KBEcYqmVGeYPioSOgLnDxJDXAIgaewpp3C-EBI8rBfw-KkZIES-cAMjRE0wbs1Ib13DFS8HNT-dT9G9H5OF1aznLUXZXfWMkVt7axc2UDVrqaclRdMetlWy9aAlL9-POjZ2OYWO4EZH-xGAwQzFDWoOnhbkjLxA8bWyWgOQK503xDPWjf_R2MICt88RF2u2KR0g_aSsmxDsHPfTPsVOoMiKNDoiDcC3ztOVZYo5yjkM9GR7bcDkEa-xVi-hhJlTYpQYSUvr67zLydels-cuW3vpOwRJrcbt53gIpIg3_GomxyQtYUKamY9Pr8E25dqZbSryrSSx_HiDAtTBtDglkUKSy9q5KMcpqwyMkgU5Q7GxZNJFxoqwSubU0vlaIgpvA0sxC2HFJc9qwyCTmGPcplYK3WVO1NMiXGTM0lPXCtA_l9NvUO9v9R7oEcgFSrs_3z0ic6nm6QO0D9w7Gc2J3GgcNxDKcaLMDRh55ZcFwjyZK35G0_jLGzM5yBf-p6UuGMPaYByBfxdAE63HmY4kxW4tQuLuDfmzlINUolj6G6ObB-uzM7DHqHezaOM3LjIAlqm4hnDIwaJrrYkSd6OPR2mMxLokRtevEmdpQNGJVEtMBK8a34-n3FUB-_QOVRAuXxSEVakpmDXKdtcIpoDpeYQbQ2CQI6MzzUMq-DGaKNPy9OCAZINFinzNULN-oj9ufVyrWazb2GO47o7HsYPHEpPNArMQx9lXqARxPWcaYh4Kg_M4CZFm8eizLdMEqdhsVgTpI0AtA-DaFR3ZdKUWwxlr4uRUlSqj9yFfxzW_N_DzQTZfZ6__tAJ8liiOKKWPUaNZ9VNnuYw1eRgDlD-_LvRjFY5E03x1I9rMRPm_FJKMuaCTX03CcFnJJjXeQeVEORB0CVrxzXXxSY3H2jRdyOlJENY2bvhokazMUXmjHUWYbR2WBnn-5Fo9JTC0u5aN7kWMSKwVWbOWF07EtwTKsY1M4pf3z7bJLK3ZdxVX4lgZpgBbjC7NFVsWv31cqOY9KLSkq32PboEV_tHpNIiHKIYcWRu0DvAFJCYPKatATQtnpYV5A3EVx62QFyi16hqegmDubRuXRKOfmsAFlYlaFPctyG2yX-nY4Pgmp0_WEGYjP4i_u2LmYIzT8QeFIgkN2HZZVgt_5ZTh7ekKy3UOYmyhaN-EAUHVQJPm0IkS6lPREj5cxtHdwk-mvzu6H6y8AdsoroFGKaECtNngdk4NyXY03YeIDiCG8s6BZaS8-G0-S1TH_ZziXcW2HcO1JQmasylWtw2fkFcAv9MZsUrTSeg7PY5EDEvxP3Wmp-kKgR_Vo0KxeB0RlDeKXxSKjKdc4U3LhiU4xoQHij7zke4YCwtIb9iY2aRdB7JWEQ8R8HRTtfIvXgJE-uRLz95oCHQDjgvD6JcGiWO5URl-yxkvkCCywAFJBbAUQeJBpCMs--fgelyoammmTPhC0f1ZMfSIMeuTxN9oBuYyqKvIOMneb8jLWIQutKYsiIXcraBzC7bPf51ors0sfzXJKJjWPJ-t-Vmjhg3mnwHX-rJSK7eJvCPPigKhBb3y7mrUJwhevUZM7WnJudkrK5OWxpTr2YWXzT1hTJqjBvu03Ht58MLWVucbeKvbsEYvkyukzqemjaVWGZkHE5MhCMtPbz5YwSVHUo2Hr6qzJGCFoFcpRmxYUaG-EnCc5SIBu9QlSnld8ZxN6qMuiNRfxDe5wRLGSYfG3wY0o5acUgPJFRP4YG3tH-4urSO2PMB59tGMZIgbOGTTLhxbNAz9-R6dFusCpDUHBGcucdbfZK_HrnvkmaC56DCtll9ltvcau3mpoah4wpiLNY5qzZE0zE6GfqmUE27cGGXnZp9y6NIAsS5djlzI92OC8G-QlpE_Ar9aJx57UaR_FHITRanuEQNbu6ouIeQwhciFl09kzI9cfVgEEOpv4Jjr677DlrJfIGRbupgRPSjnvotvJBPA90WD8mAy_DePNa1UgNE_r9yZ9eETfreovKSY_PQWMJLj2FnUUGK0-zNTn3rd_FQRaDn4p6ke_WxqTi5ERiblPKeRHq_Jl3IUE1MK50PWUjIGRmLq7QRTYW2SRXLBtazK_Nr4k7EzdbJitgqnX7f-qVegh_DGDKHznSNi0o-qdVNnQoeVbbn3ZjO2Sih5qCxJG_ckXfAAA1MJBU2Wf6cj7gAE7JTL_q4X_P43H1nyCzTznD8nlQ6Vfo3ojKd_FZ2IGLxXbQB8EGch4ELfzhXUqg74jXnkVXE0zCzSoPek-TPCX-wer6ly9g_SiSBxGqeVGMSKwauUQ6VfU2l7GlH7mBAYEQpxOqqL1UFCMnujuU5l2gYfPTWeKlKp2mx3qRPedFCrfLvIxLUXJndB_RymLx4EjfzZTFW835eFNmpKWUY5jK2DRTzKH6o07OO6nc7pD3naWXBAX0-oc6cyvEsvu1iyNwRjHgVpvWSNdRWE59BXIYIXKAkz771xl93xZhD4zZp7y8TKOhVj-ABKYh99FMUPWnZpVkdnsK_8PHLgkp5Z-7F1y3WNv2Sf4_cDkYgPxODhLOyP88UWLPZYL6sY7XHSILE2lsl4cc_1Bpr7WG90HZDBmWA4AeD_bjwYatEXXYPw-PEbYDMan3XPWqT5AL_VOGeht65yZb_yeesKjTfkEiBD0u8Y8bLNNTrL4Tye5qsa5iS24vxaSYhHq9pcYS7gsQFUx8mqCYl1jg9NEC_SJvbvbDS7bk8Cb26Yr54Y0AVL0zzC28NZucvELW35lfBA-aOzZQ-Zqp-v6DkCT57x3gq1rkIVyM6hgsh41PZZQWwhdsQjMo4OkrhSeoKTltuFP8o-zhRG4ECZoCxzt6n7y42IGE7TVvA7H_V2Rv-JU0lL3QnO5uHubFcUmz8Tv53JE_cXCS7jgEw4-Nw8Iu7y-ffxE0ZLZEty-wMINWvXeSgkwP8Pw-NvVRzFH1BaGXW5v8lX9FBXm-Zhr6Pk6cOc_DDa51fGJrJ_rCuEDyZ7jLTBth12zyYnezSC3rhp3vwBSLg67PEkBoehLPnmqr6eXWksODy_7hSYn8EMiluFFXDrOqKdoDv53k1juY4PniOg_52JRx2TBPu08uioteNwFS8eiZI6bGlzj7Z9W0oRpC7W1lajROSygDagIzHa1gJxPJyz8pbFHn4nXLegZe2iCDDwzEV_qsvW9m3cjxWJyhQMioxdSgawIwrfxRQJ5N34SbCzwQabWpyH0ll--1IIw6t8iSs5JznWUjezkxsOP3vfctXLkcBbt29V99HtbUmTzLlI2t3HPB-41IVY-0rnvLnGaZPB_bGScmrzbJ6dXJVcvSAOP3KJjr5vCDeu7RPrvnapUxvQhZW_ObsFU5K7RTZEawukf8YdKLINwnda6W9at_nH65QHo2X3K2io_mEYZqWaYOw2A1lDsmJxm_cWVHa9_S9w6QEpHyrquFDIt-VqepkbcuSv_qOrli2-XXXjA5zrNjoMG5tVgif6Fpjt6xZd2k5N0_nfwhq1xgwfqx-YypGNjCCF_YhjtUIIMGhc8U0UZyNAn_YMiXHSNMur3w8bt18aEmV4iHMps9rknSg5QcKmLOlHXbwwqRWFymWp4nqIvef_WeZLeO0OJfjs0BSGkTV-5Y9O4BSCjhNZH_tlhlhEJ3Dd8EDfsMTF3f1nNdsoUAaZRdbTat3ZH7e3zEiS8D_xGBr2zpNoUraD9GwU2CsJkN92awkMtLX0qrYkOEudCJO55iClWH5_0Tim2iev4nK4ngD8k4GVj55h2lRqmuKh8gQ9rtbBTFordcgP8LBVe0mzpJeBDG8PLEIC0KkPMz3WpjPmBWgA5zoa6PvN-ooCoVY-wljahpAZjJMFLfTWjvUTlj9iFWyJMADwrLUY_QWIewMFgQLNPvoFIQoAwg_B_BuQ4Q-NmiVsPOvCzhDLfQUwjwtG0uEhX0yVRQTujj1-5sxU-UDMNeDX_HKMbvOlLIajXBsFxPp66jG3GsmUNJViE0wqt4taHRnNQd3hMJyPzbtplby5n070pCY37JzaV0ZdHpTw5byGAPNZ-nO5l4jOilu09gYm-klB5No_IYDFHvq9GIFFbx_OtEA_sSnVAvdvU64LhhsVRWInMkLnyNM8p83Hjq-WST_Os_fUhGSzeoIxBVnszFJciP5GM9QrD0ULjw6lfJHVmPjWXLdGCMkVUJeK8X-MT2sHVYUiEqvNJ7lXjtCpyagmMZvKSRfttowYIA9Z8nzxTTHenPxIptq0Ro3czlDh_k7Wyrbxg_phR8Iy-zMxeJzqmMhzcxwbwQGRPiOzNtmTYRN2CR6H1eonk4W5ncr-XZFrAR3XGzww4Z6ZYCTsQQmnry7tfcK0c0512N7G-gRGiAzUoNmSYj1scFks9TrRU6HPaImcjeVDZb2KiJoJP1L-txsFxcEEZk4ch-7VJfkNKgFI46CJ1wToijnEHe2XOw6wDZglPC04tR4BUu7zhcVBGRf_YS9ngE7Bp3qT5u1rJhAPi0CUq0ToMD7YMgVsNa_krEtCfkkAW6-xDnmO0V-dSPYQFYhGW4o16VpUNynD4V2msFOBmO6q3vp8WooPU70V3K_WBtsUVBZDiJu2wVTNldnghIgBqW61P9lTe7ahp_cT-GlRqJTpCN1p9mm9Y7IzqLb9174V0bw9bvXFvRad2YV2uEUXgOdYDthXOr3XsTQu2OzeE9OPhdstRS81JDoG5ZeyiKjXQ6bZJ6rXCBmdVf0X0N34i7mgsl_TrToWQ3KwRX-8K8lsdFyQByeM-3uZe1NF-h6dEWfAe8vc3MmgJhpa5-FIcyVu_GFoFKdthXl4Up1QHPkbb2PMZzCeCbH76x2qDeh3Z_AIuNVHftAlp-2MGj1qjBNlRL9nZzDyjAEadPM4uup3b3TSwx4WWLWX3msJp1hkkBI_E-flcfc-kfJhx-rAh7FGGRPaJeVVc4k5-OqwEkkA2roYRUYJavqRdhNeyH61D-c0BeX1yhH1kXKi6rswb4x1wQLOelfG5vDi5rxfAPC_8kAmyDHuaC7fRU6M0Pj3nI2jsxEAVxFY5ht2DmxDJxQm-20-X6Te5eHd4HOIcY67AOpXuyErFhRWuwyktTksiv7QHbivQqrTupoNht002WaT4aymyBUN0dcReuRV8pPbokBAPrur67b7wOnXtp-CJfMz93vtrr-HnSzW0PCpM83be15iUO2pBn7jGWZUqKqLmFTXy6mNIfCR5Ro9Ng-on-SU72sEQ-c_Wdn9rHd3cavBkRnwNtiWO12KgcZRZ2zbOREYTXN9N7MbetA6ui6WXxg1JJQKs5VOObP1BeCJWkKTLtlCXVDwDGZ6P0mnenTW6Rqogt6e26gXCbxMjxFzDDcPT0JTfXhRl-JaX_3gdV6VoE8HaBTti249V14XAvwej3zN_6s2bLmNJIzv05mGl-VZg6diGqhT29qBxkdH_owhuxBB3XcoqGbz688lw-OlW2hKCs2P1eBXvBeBfSWdEfVA1GwkkLX2L6zUif5ptubxHflQpaZcnesRrsvTn9SinHdXj-nnd2vVpRcUPwAWw_dWBkdeCfdnVdrTwIefSQc3Dncx2uhALOXT3xDxRigWcPUsHvQ9BEY0v-0954z3GP-ByKQ6J3MdomOAw1csHbnCh8qQA54eoiDABcaMfG6Hyj_OEeiRF5cDcIveB8_PhXgH37uXdD-bTzDzPsldH6DoIXY02hX3Jmz6Hq8LE3c-9oOZO4-RKOg8Sf0eoKqB1Pe63fKkk4Z8kKyv13dyN2SjLn3jBr53n6apOjY4GbJLORU_zuLjvRJTWBjqxKLDnwreBa76e61aynLCCyj2nWDFomBaq_hyuJcrTb2MJDKGRAjb4zTQQOj_S0TSdr9_-ebD82oMULfQk1080cfobllP4TbOG1IvaBytuRcF-qaM88ETqO2Sly9BPWnTkDIy_j3yU_XRUadckW_8HKGBLvRr44R4E7LMnmahyqmif5UVNnRV57XSHmuy9SxMXmENR0b4cpjV7vYpKwoIdIH0wQH0mmnAKGl4epRHFzWSKWDO9afBXz2V8sHuK4qvFJPXefAE8Z0O32Hx-Q9I9Z3U0p-2GhVOri9lk_01dzmNuVh555nMb5ERu0NMsdJ-FIokgLCiW16YDuURzvrDiEChRPa-selS7zRfYUBtARcnZH-jLkw_9M8gJbNfrPlPEOYwSmJuHoZyX496k6bs6xmbFVcxDSt5x8HBV1aN_8mMP7ic1aRE-4SnWX3vBg-emfELsiKqG_LuMdDhSRIG7SSKOirwBxxWOXQeXsTqxgv_JDo0a8dR0C4IQigr1mBw7mVl7cAimEPkYBOYysfW9bPQxQyK8C4u3pM-lCJHVYKaatHCVBMpNjTXAMCBz4j9__5sAhj5mqmTJYmIpyuQ9uHj6L5s3tqbUpTOQ48_UAoKhOtUkrv_n_SDT1IZQiWjpBatAXYF22Bcrghf5pqf8t5jzOVTuHDSz7FxYu26y8167zTvLmtjXQqtihEElAiD1q49YCnYDwuYBZ8IzazSQAsQZ474xQS-gHgM0WIdGLqVdgqPOucbFgpzTxp0SLMyFt89wVoCB8R0p79blueqXV5pNTlR93_PaP9FgwcrS3JxnRHm9lZqeea5SkBjv5R8ClQC35DhdRaQbCgorhLGXHWyuy27kLMhqSaCkJvh4rJJdEaOd9unQ_AEU0Yyz1uIWKoC0v80JYoqOYd0iXhgSGiPnGepokrQrFUD5TjSd9dgy5-wcs1I6hPn2SU6_eQRFKUc01tbyWB9ERBeTXWinetgt4XPO2VWE2R5xuSNTrdonQGRUql0SS-RktKtqwkiNlAKi3O1z4amAK4x-Q_vwLgVWMepMZ_giRIO_RPdbDTgTrUlSVu3Sjn_rnZoel_Oja4miFqnieTsB8ZGlAY7DPSKQn8NuAGo9fozfvbDGnpgS41jLjfRMMAgA8WoUz5cpqZs-l6P3PUC-lB5F_rAajbtC1u4my82HgsC4xkzBS7LlH3cOhbz5_8cxOpu50-lIOSthbJr528QyzYRTbfWFRl2o9ldJEaTdXoNrTDaThlsy-C2dGkOz7KdWdd7Jhh55OFjT-o2E-_SNPwj49OT4z3yxQ5eykFssRfN678tzIxW3ORKG5mSq12jRvTXqtVhw3ZFA9swGI96IZsp4fWuPnjE5fwRBZx3DzLp0iEWu6YC-4MT4LaqsiR-D4qb_gUX7BmfbZPh7pAxLlLQGx2KShWuNTRE5ItWlzcp80uq5AuKYd7l2TAAJs_KtMQ1xsMejwoTe9zEkGEsWU-1ym7-HBvUpucdkS49eHMYLPMoQ_saZAyntOfpXdi1QmzbZRh82LddVyGktNp_9GLAj829yCca3UxvXJZMUFr6cHb2hEVzHQG38HhNvF6OPnfLBkGi1zVOiZhHF0jswwv4vfCdfctf3gq4D7rlOiBAcc1jTbXHhqlQWwR9doioyTKPFXRnuMOAPLA9230cmpARvJ6sqryIJNWwdokXXcuK1fecoG54Nm70b4TUFMwrULiUOBgzM2S5QzT0b72Idlk9GiIzPZENXtCYXKKlIzxaWWm5iTjHuqB3ww6ZhYVd8o6W_GEsYlNt5xtjtJ_eMhpl8PS6ZeIxxSeXvAL6fLWn9fnQLTNw9tAxfey9wTsQ8QJaXbv5Hq4kSiDMppQ0mqkUI66RKHSCEpYfEgzsKajlboqk_j7THmI5zyExmzrrsDnnbUP480rJPAlVGwiNFaZKwcEabcpsBLPSwpx3HxOnbLuSt5NUbcHqnR6HzkFAGCSXTDx_EjOLhVx8NABnVQByTrqOGpiV1VpiuaCwQl3qXMA-FynOrQQq0X3_NXQzg4qE5KgcRWJkrIu1NwT4cH7OkVPuoEOs4RbuAoHJDxMnT6SOtE-RusbvqTeH2tfiePblk8I3WKB2_Fu08oX7wRRIBhf_2wk7PvL0RLSkOKVwpW1JIw4l82HH9YMUsz-ZQxkR2-tb3sKbCo-MLWehWpGO_olSh28OToV6B-c1bFf6hc3EDDcU7ZbmD8qPKE3mFk3DayJZwuVhP7jrIeEArE2sOEiyMekinXLrsC_0qt8HzGeul8Nci6ssWgI7wI1jmPwXsmpdTl_LBfdXKaVuqYrD22ejZIJmOV8ow7i2NlNY-QE8K6jd_CdaSMU-yNgTQZdtcH7-NUKpYuMueSD-L6USwdO8RNFPjFiGVca3aV0b2ctGNsfUC6jz5MDKxmy5ljpssJBM1xIZUxEQ-Th6Ast72PtQRxIdGzgWzSCRVPxDjWTpHEqfZnYsMc_dssQYaojC63_S4-hz7xnyhAuEMbfiHW3CoFVwZCtR0G-oTpMglTuAJ4gnL2WdfRjsT965Xj3JrFLz8xCvNPxmBE5l5x0H2QjsNUHKFrDR_-pPys7Cg8AJ4EK45F6DM8oX-Sh0Du6TrTU1rRtdpVuKU2o6ZWc1HeRS9zzM6y6u6wrGRodwGZ7FHPImJRGJafibZPoGOHj3BV0gLkd3o9-iXF3zJu3BYsqww3iWVD1Sd_sCZmizAX_f8Ih38SGelShQXNHBgsl9U2xiYVfWteUVlUNP2X43p2ObUBIR40lTu-RsPp-43n4kVYjfN0L_YYqlZggu7wq4uOedhIeRcLogPRA1L4xU2y_zfzAp5p4yEwHuXa8Ya3Ptj0Uia53_o6HXTI9kJL5s7N6WdK6Om8w9rM9U2kHiSykqHVDRBd4iOP7uzx__UfNEWiTew4N0_iNVF9sFUUCuqMAEjb_zAhgvgFia675hLK2-QxQrHbUwG0LIo7tskFWTKNIWja5wWzzzJ1GWOGsYt3Ez623mAg48b_g-DjV3qSP78II_gEvVTjYA7spG4uGGevmcjdBsLlo6IdbFkz2gNxsbAATIpZ0ZZnxQgeQJG_2HBqZ6E_JQZr4p2pLYk9KACJiI6ls_CILdsN6g7vUPdnsNex26RvMKsampdfuMjNw1DnyEgPILolzdPn8bGW7cz9GRfA7nx6pxmTQeqpREnJj5dI7H-cS-fMqtkqM5hZ3KPf5EpQjTe6Tj9rQ3hu8mukMPr1foDXmz4aMUlYbHrqOjnqhB7UOsldhe0NYpcZ-ny1eKOn-BhGtxXh7pHzI7JfE624I5a5wPH0FheWQOKcrR_q-UQD5Hb9lJlzrWfiSg43JFavb5F0dJHrb2B0ZgOHrxT7baelTDN_U8TeN4kSheuyTNOnCqpO_GSkL-NjDpWHf57W1xSayRrZMqSi95_3AUvtMQO9HdPLSbp9E71pff9MWpJutQSUEpZ3Yc7E3JAl8BUlZ7wVcp72smCBkoL8lwh6-qwKew8hL_novXOyW1ZjDHvpdX55GzBCFqzfYzsW-E8WaSLDqDNbR-AACY7jtMgwglo26IAdge54qh_LOg_JgcPKpWcEe1eMfyErYLaILoevMjgY9R4rzt-or52iOW8Pxp32BUt-g0rg4m8Mn6F9VpKl4kyldPKJdh0OUDtlUaUx2T0fuU0-zLwVq2C3nWxWAxmpLQZucw-sYEfPAq6BcBrP8Y7o_wJk4coPU_JFwOqvdcbx-tGrQVWBo6ULd_tVm1MgbtnGBt6qGngZtxF7epOxtLPaXpJC9dw56HQ5fkzLwz-Cz8T_OyDM9ObreIlXTStKxsyUoj8voEat5rMkaCLWbxU5DPKQrQ_j58_GVTOwZdP5uYpKG5ZtSYlCnoCg9T2vfIes1sg4bgSuvZAWmRjyU5_fZShh1Y8BKdGtsiws7zF2mEihXXaLFki_jA-bA5W-bzNHuvWdeBl_-LOxCF3F4KG7o2LMA7oa3ZK5X2UmabrkbIzX1qKRpsNUkIcbosZpGE1x1R7fwsnAn2I2hsfnxZptVos-ro27jyXb05rzTihmFACu9yjHuPVD7t0pAJF3gif2w8nw9iqU1Cj6BOV5iB8nWybZl965uC3cdLKQu0ZQeYfHxsUP7e3UFhg46oogCIbHiHHtwVgZEDvE51VaX_H183Oqq0uGVhw5C3dmHIPRd3f7Ros_f8vRc-f-vb4mG8KNCf9w-odrJ9dvKRZFxB6WQL2BkatDGkuqFAbqjnt8Dx0-CrLN5vL88pUdUqdDDXyCHZfvyuAAIvONTIy7hR5ECLE93pbrUBy2IqtC8kRNFUJWGu42aJB4Da4jRAn_bLX3RNMiFTFWebnxzRdIs8K6_od74pk-i3KFzIK50TLvioOokXJrUX8Xihhy_THaZWEWgtAYmJ1QOj5y-FvkP7SuTatqkxjE6U5dwA2nyOwYNvTT21mUtgoG25TVcE1ZcGVHfTETzvDvdTE2-32DAodveUTLpWfXJtSU7IO4rCSr8ndN3870MM2P-PLFzc8mJGbnAZIzmnhFr9pKqsVLgRQTIGgK5Pn1imhp6sQR-bXFIm_DDcH9LreamGqeTCUSHI8FZ4OtgeiQ14K9zWQgHrNvoWZInFJ0V196i-XJcyNY7Qqs7gTvXmNOIlFwds1iBOWCGneQJNQHUH7ElDZQZiiWxWwpT4TFqwE1EBMkjZOkuATw9H_D-O_eeHC5jlm5j02fKKTvgqa8NHxrZyrd_kyFCqPujQDThHbctmrRDoaLMAclqNUfBLKVavayEQpJ6dqkVnojPlfgHVFo5z3KD6ytjMpDOxtYPengsK1QzOXTrsq816k43ldZUNzhW8KkLa-HktuN5RKTSmIrDd9AHdfvaxZYivU1Izhh1QwTd4kQ0KEJO-i7D4v7bUPI9SKJVg2VgA9yKAj1qW99a8_ZUYi2Q55ojQrmD94Vd7MBOKFyjE6pTYob9E1LcSvogM3EBJZ1cEst-az6EOf5vuHj8KD-06QaBT8K2w8a8mETYYqAZxHJScesVET2pvRwRbPlzm3sgDoVzZcXgqJsMcKePmfFx6WiU6cybAcgs9xt8FM1uOfdeUF43FrACPZNCfZEtbbIK6MCu8rcu7pUy5f3B3h_8BgcXNDddmU2-mJ0yp5TR1AaFND7k2U1airU-t6OSxpd3KQUFshEYxcZOuQAa7D1WH-8dJ_XeOpnQt0l6zifsp3rGLfAXP0Of3NmOdg8B74fw2BP7GY75AtYYD03THRJhgg044vIPaCd6CAH2MTCJS7lkJFjxzfE1hVv1fH4OuQrliTRpoJkdFMZmYTD75-Gx5jHAjcsV6g_mSrX7a9USkRtPYV-v9VE-vCPnnAhmodUwvkjTp8sggIWqzuZ8_RZAOfKzfkDWqaj6aCB1yUoVcMK0hGqbMBOMoDG70UcR-MhMqFHxcz6LtF6LW-gWu9XB1PoK14nTwJtuym0JakJBvrJuJu0IdMgqJ-pV9V_4i3xQVXNVA0OT3jwWkh_uGa5KdOCrJBFzsAy-RfKx-DUKVmjeOvEKLiD9IQeBgP88wdoefLG2UxGpRiko9DinqerY6ZIzM8JNuOfNbi8_13hJhjA9wcDo8edG7JQ-rKe8l4wrF01Xva5skhepMYzWa57xMsLp6o3MeTj07ifqXZdFCnFIvMmO7-IXKY44SQrS22UpFo-uokb-pvKZuoC3scZzqeeQ3wT8ZzRui6BA0fSDyCi06PXMA8vw-7ihG_GYXGZkoz-ppBVZ_eaYzEhzaVEL-4dnvleDExCRdiQQzmF7W-AKxq_fs23eqM-hMwviUvyI-AhnMe8PpBWT-bgEo-F64RqmbUB34XVXcasbJnbrlCi669_Rdi1rfciplb76NGkCpV5vz35P_ZbeU1wQMpJM2_sGEryTa7bgKJJnOGRu8CdpJoI5SO44zhn9FlkKWM9a1cWzD6NlGz6O0EtjKMLy6v0JZO9B0sqn827h_1mVGV3HpnvzgNchKLqzE_uBO68KpNWDi4WmSKMd_xcJO7FDsi1V3CyKG-ED8izJ_b9mkbK_rmApTbscINpTWgekR_RFKHxNfbQvJkCGQmyKAAq5SK2-rCpnB9WbQSJMIzgBMgstB-VRRFivo8ei225osB3Mn0hgV51F1hKuE26BJkMzJALKsRSxD0QZv5XYnphsPo4NU5QVbznbxYHxYx5iqdmrqp_qhog9aRAxMKqxvy7zdbQiIeaBStDgcu0RTXTdO7a-z7Ax4yOo44NdHrOren5LIfGyLf-1F5f33tlqwPfk4vuqaI2ag47lYvsRhxqH8-efJFaaIeUZEvYMtib40neFPb2iVizM-jD5MOnbcBVenm544g4qRK4ITqVLKpz3_Xvrsov-tIkH4R_M7JkJGRCghNfjbZi7RQqpQxVEuTDgr0d8OziHOwTKjU3xx4lurtRg_WjSmoefAigob5buIFf-X2ssDuyLHlPatxEQQWINjFCovjfiLQ-2Y7BOtJWZwYU0oaEhcI9Fz1rWdBWVB2BnYPC9gIXutr3-5Y_BakfZ4oUXlDyADunqGoVYv0rOrAhXofraGaXuqt1D2c9_RsHq88mvYUvwDJFOFkTygyUUz7hPXVTRjsyY83FF55UAPq8o4ndNm7SuZqYY5bpHTKQPEuSadWXxhx4gJt_nf825VYd-n8V4q6idLuw9R4COfcQOticoACfvirK_zy8N56Gf0l2EqLPWPoNOK4r_YTUuAZ046Um0whZurE0sXTFmzNTrHLnhoOsBECJiz1WFhyOvSYmHG3b11tSpJPcz9tP8RROisjJzoGuHJa0ZT7bwLKP0o7CMfv8X2TqDcIfMUqxOuDEYEEmHrq7PdqPXElthdIHQXbfP66mJxaZ8XYGUgAnlpeBZBO1oRlGDaOvjH6SV0jEsdcTBAmgy1UfaySBgPezCLKpSAmb16xE1AnWNkZ0hx7uEs2cYdmgtoHlwh7mJS8xMJpkEOoGrgwdL_e_LP20TsibWgl_hDHsRzG8W1SQ0yblYn3e3TDNmNjg_wsyOeTfrDeeC2HrF5hoTq5IgCwXlXI-f7eP9WHPBSk4Tm91ELymIlPExMHSV-UTIuiRQE2ksQjs0YoLtK5RjavL-9LyOD-lNl8kPPmEsLGpaUuTmTdCFjyCnW2otLTyboWAUjAMNaR9SrCpU_geHBqrZHdB4qvR-3qyd1jYSK1M3j9wLzugHoLSDpQcaEY15wdMoj7SQUHX-99cutmRYeLS4W1Dk7O2veoiFraQSM9ulURVnSmApVr5BXTsHR5ur6GBvFztdv5g_-uvK8hBbFZ-jEM0TTZidXxkLujjg3wUhIMs86K-lzyFCTwmb1GBXREKZDOdMPSRNCPgLuVTE_Z3jqcDfQ7dd1oxk9KeOL5zkmlq1B4kT9YX8S4NZCdDLabwATPljz1aunA3dzWJn72HN0OHZaq1Db7x0xEHB86NA8MtkLcRshEmQvge19yTufXdUZ0_uHTT9b7eg60tQIacPyj-v6aPKL6SZ72SDviONcvSglTVu78gReJKByGMWpt43wsWFIWTNqe_mAJJMdjqqcMDEytHnUqh_vpNGaWEac3AkL535e7TZJ1teEe0uGbkvzP2fCrkxOUDcaVtRYj5NCNmS5oe9ekc12aWhKAOg7_yJwN4Asj2NEcI3hTvbnHo9fsDe3PPjusLyPLAN_Ve-xBVqLSCyvSc0qJK93JqtoEG_jh5Tz9zX47y9HYfmOyP-h268N783TUJucGAUndkhXPqYyKk4mwNgw9HIM4T6vjR3Kl7puKCYVDDiYkxdSgx4RY5Rr7bDRNDJ43yfqWflMmTI8Gu-jRKRorxiHSby_exACvP7pfUhj1iJxBqzUCPCe6uWjQDpfddJhXPja2gebY5hi7InNQegdgcUFplFmh4_LNHK5QhYt7JMe_YWAH8ovmxOe9P_SMmm-1q8ajHfSn4sCbAaTy8Ww7_MDqnQdrtUkTipIBYB26Kbpk9Wtye7l0EUX7_mWFJyjqfz_Ze0C-KCoYAfMdV2bU6A_6VPgrKXID_AUqs2svM3jdNOe8qE71Uz0bSzD_pZYcuSDKRQi5zPX0dIh-hn_8eheNQnHFsLEhi9WjjON1FWZq_9jwD8LE4t6qUUjw2OGYvV5BVgSxQJ4OkjnW2Go1fA5dE0l0l-RITHzsGFT0whOxRLS6Ugbtg97ztffegzpAMwIZAj5OlGAcklHMET70RrGt2H4G9rLaltgq_2DBXtrzm1IHu9lztYOwhVw9wVenrvNZx0_HcleyMN1kX30QZjODA-FEKN5TYzUvym-BIs-5XvRUbP5xWJAR8Ma3ksXAIUoc0vaFIYUmHgPqxJ9-UhUQY2c68kW3PFJdu_SvgOVY5Bnn1h9vl8qXsaaNDRlx93asPZ5lcScDtjmikcQcg0YeWWQL2NktArxMjYK7lUfmP8F2qDaG-b-ayUQ3vwdN75E-H2y5Vb3SYIobevkSL9giHhjuJXwGZ0kcpEl8Sd3GiGFvMQx0HsJ4oOTI7v-_QvuuIgUPhoHpwy1hpSVAPc5KzjaQiHZogi6n1DTbdnGKW4uxm5yh1gnW79USifWaz15NbiQTtUd-VGteiEy1p9pu2j_onqNP_roODbZ2wiPnVMKGwKPipIGh0lIaY4UY3Q5Ku5Lg3B2Jleh5G9Ce9-trqJIfoUnrQmK5BiQrWOy9iwFuctzLZRWodyxX6Geg8sqBDiNnQdttE-DNWgUsHMAgS5RnrcmgGfCXYWHL4OAkZ1cmMP6lA64WVPY7SKXt-WqzamX1fqCDdxAJe94F4jFVDJBowmL-g5m0JQozUID45bt1QQIh66HzIo6qokwgxzo-cDWn_bdd8t9AjyhNksywAtGnFm_BI5dwdHRCz8x6hXJTLTZR6GGPlSVWquiUHSxSKyC0wraRNNSAj5zEKbIdMcVMT_dseQ8wMoiKCP4M79_IYRIZWOWKsEOsOdPo_Nh5RvWNfd5Q-CkZC2kIe01kqcX5JnrvSljfMC_3Fw_cjJR380M6E_FvBIEKDe4FHN7IBqiB1tm2GR-DU-0ATkspZx9sJYeGhwk2GUpx0YxW0oYOD3Ajg8DYY6H81Wawt3ciYUyx6JnDSwQMJ_3scFhPCBgxI0qJdVOVEzcSbb85edXXWnc48t2fG8gnGhZ0NEv8ONvQZ0j4nqfdgxxpFgXEoScBfvlvWid7D4Ue95gC2XRVCJ_DGRKncuk7ISSBoGvA-XjSOT-oR90uwFYxgU1d2AeX6Ts15dhTqvz4oEQ5xtP2COdZQ5qCcuzXox4aut8Pb7_q8qLlgW9YEa0jDFSKkeSArQk9Ba3Gx2ed7Qy9i9JJ8nax0Qw_4zB6Y9ApvKhpbki7qE4490eTVookCPy9FXrDE41crcQmdmaYk0MRzHVWMFaTLU2BxT9LRzKPWZRmM-9p_uk5Gj_y6MvvCaNEhaLJN2UVthq1_LGyt7XxldnVB5YdiD0nsVl2dwVUKU6qN8eCV1V1j1sY43EMzfsSJdUp9rSWGzxcK5fyn_QlRWpQ_i7jRMJbiInK0lONBEtnNf5OM4BqARG6zJkLkWnQ9SBINfI0z7PfE3W9QGs4Jw4ZL2onVSsCWv7i-r34fKaMZOKJmuJjLToFzDQEA6JCsinvWvEsddeFBsw58zS9uG7NipPc4TzRnfJT-PGr3a7ll8PkLPb_Shzm11OQe9WEeOeSkEJbqBjXNbYT0P_ypGu4oVCgnHZ0XYk8tNCNwYjG3V3QE4Xbz34Tn8garyaA1y_WuPJ_PXFRyWKCM3LI2qEatCu6R7ldZO1pJiCFblpHPBhWZvg4fgeu08un0f371F7grIbz68TxfBAMq7Ux366Kg5GjgiiOg4FuGYbkcXUFI8gT512C4Ce4kOQnj-urR9zx1entRFH4_863yTyyYSyU7QSUsg12Qq-3We_nWOVhtLs1DeBBP4CFZBYAy00e1Twk9fj1rM20osxTnBhEP99hobG1A3JShXoNwme_w2DUEnO_S9pwHm07M3z5G4rzodkVs1NLIWSnBdhsRYYYnEwSp3akoFaGIhi9sZJVEg3bpJOHdurwZuwKB7LDv1Kw7YkM8jyRWO0IKfeipajTVhyAfON-ecQYtiVGOuo4G9Ye60TR0aQs8RwM950NJgc-ima0GnYVTzxyUTKGdfwhp2vTja5Yoe8NVSPBuBRQChUSvcP4GyzSrC3TMqCidRlVtycvmbxxdqRSfkTrEBGu4zMuaWqgAax1PPV8AbS_mPHRBKIIN__qY96I3PX4L3Q0HFkGgnGzW4MAfebcBOrpbX-8azao1YazgFRaxNjv3k69JPmrogmOlTJBaeMdOkN37G3x2vkfYJ0paQJSgiwO7obrSSrEuHRA5yGxskwnoQBLeWMmMmxn1utqLnPOuhEr9t3shTWUNZBez5r7Eblyl2FxrKjg3T-9MiW0zwSU7_l-LYcLQtbdhrmau5RHZNuB1PRObUNynrWDNafM4W1gDvsMXGjJHwj03WTmwNhEdcToqLUQu4bQKsKAe0D823vppeIHPo-KDD6mCjmJEnRRZwtQqschArbVobwYllcRyLb9YJmZP9LPeg-UeQqXprLm7B1pZgwXKTO2RppKOfgn4jeJUCTNhYWdm6U5uHa9sGtPqMxJQxOhlvNmZCa-32ecX36eUUxt8dEeg_Ry69y3ETFqbynY3tvI-T7AjQc0twrxHvDYOUUqZv2oD094BJs15hSgRPxXKGc61dIaSES8SAO9ARDo6RZHFTRPxgQa_QiOhUBgTVtn3DCJoh3lsFhLl7Oas0MnA8bE1tpNaeuUHENnBd8y5JslDdrZqos7-3Vv34yazRH6Uy4CmIP3XZnZ-fppNB9RtbZRxtr0h5-0gg5ndNFVb3yp0yIU0U80K9ayaysY26UH92x_6uDYPBplV9KjpjLkf7TUtr9jS8UgUAkTSueSGWaLL0WXRjml-DyNXyb9bDHh9EQEOOLR_chWzXSIJGIC5ham1-3oSqJ_AtsaXSJiQKvlAxPrT1r1PpbrlO5fjW_Nzn6NTNPvsQSdBnw70CqPgupig0LYRN9HXO4BjIMEjN3SOqxJlJ8YPIGNsClPjdhJFej6diI0ciQ96q83N0JmoaCzBJ0ViokabiQnBnxgI8UjD0fOeM2KYylbF7W4sZn0sGwNMlOgGoRPEew3qiHdRgSnmisEqygkVPh4VWyuheu3bgQjNyvZE50G_Yj818JxGP5RNMhhkYmNYR92WVNgqRkjX5SX6maxbwa5otgm-65WTRGMCD6MHs_JAel4rPL9g3UwoOZdZuA8N3skcdEfz8Wwt_HUkbvp2pZYwcvxMZHCcUE9axm1V_3qdyvnU8uCBLWb-lIdKtK3vUlJDqgB-lBU8oauQPhTf5MH0EZlNKU8EAjCW6BlCtmlVwcZKnxVEiaUDAwU7WvzEDsbgQD-w2Zy01eZxsanTLvrqDNa8a-keb_OQA5QIeWMw5t4ruTqTNJtt9tTCvO51fEQLfh_ggFge2EOQVJOri_S_1HL8kC7aEsc0EYbkFZqwl2Djy2iRosSCgBRiHar_qgYn809pwyRIKeLcISFTXv8aYjguPU_U1xn3lcG9S9AmTgSvch0KnEhWxeXvk8bHdSOT2WpH2NmjzTjl_mbFC15npl24JoOf7wsJJD-ti-SS4lZj_eXRyu978w46NyKCBO0kKstX5lcUPD29IVYYUho44kVND3VFWOJSES_38MzNbPIIrDy6oHUEb5jpOtkwYIkBZe01j_69bba3YuUL_UKXcFFhqc-TzKdouh_g3NmlMoRmBLsEpLw48y4QWbhy9UOuCv_4szxeFrpqJMpSTma49KMUfmdtMP9HTkLrp3ryzhcU8dgZwUNLX1ZZseF_btD7sQ8mi_PfbRgsLtu_E0cD8Bi_2OaHs47VrSCpq9ET1fe3tvyLDy3aEau4Gd-D18dURFvNyos7C6xS30DwN0cWQvnPdlhETGIHqkgDs_uvt_ZqkNJwlisRQF3T7ISCxvXW1dfMrGakbsSjLbAjmRm_P0kngdqELKq55k0VkXIE0O6JPMDJnT0hSiIDdlFEUpFKHrKQmWhAyTX2lTVklowIlV_HTf8fnuH181MdI8m7K3BO7AB7tvDhmwtyik3TWdAmq6DMnX3sSfLA5Bc5UN3WE-5HeFx_drwqlz5v1qCq4g_GB_WK2aVc6W3ggCEaSd-emkvCASJ-TVG5T8wJHB_zaM_StTmOyecY-YWvZsIlzBoMdJdcIpCYV9JRIoGOWL6aS8_Z8risJcTWF_0g5zY5B6BH79SyVkyxBk1X09_2r6LnrPywNAGjP4uZBIKjEpy4mEpM7eDCFXkHGb9iFv6r8p1jOHw7QmSFv4z1bXZQZq4vetQavGjetVPzPsssoEkdsZO_FbgvSVos2JxSWVn6G1Ezl5QaZnL_J-KXXHTxMNzJ8wKcMwU3KLs1MmdHhbQ3kfqyTeXXZOKdp0lTUuYcyDok0ahpdUSoKclyMGaIJdYo0gESqGldqc1HKPAZSRUeHy3J04V5XB1aLOK6iJcqfsBq_NmIaEINEAGOA6OEJ40Y7t_c-eQRIEfUvwngRV86j6ZtQizjvRso_99MHpObLnRyhlNzGGi6c2sJr7LTgeCwYTuwH5Gzlvsblf9W0PIKiNXpP6N0P5mBiH0e6_b2n3ClQlEhrXPaL7HDOkVW_jMECMkf_dQjcwJgZvDyzcq5lYcAuZvnuEBzmVzDLzgb07SHMR64qmcZCWgbfc__dZalAINgoeVUzSeBZx58XTYRiKp5DHWZcCKpShwTUcQWKhDt8oPfQSIIBFNKRKLGYx2kPxP-gjPP52_g_IUh7_yYkmeUmjB8WNWDOzz_Pvn4R353mTdragfJjbHcRuMQIy0VfP2OYSa6oBCwXeBR7QPmf23Mtsudh0_8lQbXPo5g2T3qss_JzztoG4frK5LHDCbLa1_ph3Ccb0WFtx5AjqHXdW3z--MeGGj4zKuJQtf7Ir9EPzluOtso7MtBgMDp9lvs1BGc7ri_V6ECpJQNt5fgPSDn9TJ7Dt3xH5b79YmuT_Z34ZAJq3-Oi9bK4wIyoRuRitlaLxQz2_09_JgUA2lMJcbO3fuhhQTpC8ASbuxKQjgphKKBl1vzI_fgamh25HRKnpOpm-whHVg9-tnnU7bWPlyFn0enWlUQrAcT1-9r4nfo1jAVdfU_lQBGMs-ME5Xccwi7Pamrk9OGymmABaJuMagW3-AScDpI0GzSDoD4OaBYsKvSn83HAWrP0U_NXXyuCjd-U4QdsotsLd9TxFGD9hWpLdipXM8tSLk1tZFuufsatiC7UxPoF19hWvx6ZzCbtu0O0sBkA9rYVO_-o0GuzMWdQLUplK8dN1dHGp7InAzpgz6iRthnWwt9jri3Qctfh4HOZRUPzNgIWX37tRlWTEal1M7Uf0tHN8AsO7bnms4VDOriDY8WMex3K2ZLcHZQMAIHSAAU9csJNpoABiep1Yq7abVxNjgwOR3AZ9eYumxxmtbp7gIV95zePmhS4hyx4Lc_ut9ZEBIxtVy3NKHblRlQLhmsBXkh1zXHs-bcLVwkN0KuxFXdQ1q1oxtxefDSIl4BrcTtnU8SzwVJF4hK7tVfQXfXKmhWpb4fBT2tAW6jVvOG6Kov5gdPbG7iqLre82kVSQMao3k_KRm3-_GhyLNY560NLFXZlRewkJcP_i9MP67-P7sHKgxs-WKpDyZqR4LmHb4nyHCKAlCW8O2QwlC48ILcKG3Fw12nV_5eBmiWFkpml74BEbM-aFjqAv_YagYiyngkK04U-XUtPr3bqnpfReG_WKuAqJ2j3JezwkjEP-LbV7LrIIbs9mR-sRRmbliJVOtCnm6BlSwRfGOOi6FqzddbTl8yKgZhbKB537XEbp6WNP0_svThReZtYT2om2Er0ymYlfBeiz48iAVcVRow9gGWAoS4xwYGQrKqP0E6Tj4edbEECIrgcrm5lHYfQErpgq20WmiR9vRJwTpFsEWVcoj2iv6hR4aP_A1oD6my6l159K8vn6k4zqN8I8v-FK8_PbHOqFJs5o2QNDGm2YzuKYvY9Ns5NcMyZ0dEURO8YW9eAuSSRAJ0IWu-Z2ayhv25tWb1DEY8nxHmzp16v5dt8UKals5WXHx_dhtyGTyYkdPZSv3vRpDu636I0g0QXOsDJaq7ME41BWHNBaGMM7tedDNu8MiNiipRO1hd-TwXMNLJBjG72h65BuRUckg-CY3fMgzDoKu8FflA7e8ix69zt1xHWy1DHdtN4-xL47c-KwducsMe8y5oOhb_Zg20NkHtWSyVQaBGYmtfBoS1pRYa-kQi9Lodi69ycXi4K-YHswGvuwGAQs2epLZHcEk4osoP2Bu0mjrUtQmdHOxw_A1HaKBrbkGXfd8AlCD1QdCXWsqaHI4XcEx2kt94JfmpaGFHpTnBu_XUAIfNvO34Tz7z1P4AqcnIgiq7ptxnDmTkcRaId5JWLU9Bn0iNapcMNBr0rT6N_kD7dsPqoj5v7RQdXrxfuuAQnj5p6AW1LhvUCKCinQRfOqAezezXWeSPDgK2bRdUpPVz3sqfmfxMElY8de2vyzDiOsm3FrfhxJFnJxsUMui0aqLd0gJUw9OYIPfTYt-ktsCwudARociE9ZyZ3WJJYOQFeWBxsMlSuUREmJ2bTLkGdJmjWhydrmBm6Lh-g1kys7aK0kAaCFxruUFFwdUsqhhfrDQ8MRH0U9GmDdMl0RWFFxT4lSdM5dRAkVCxDy0FQm5k2bOpoEv_nribS9teMk_4XtmOrN_ooJcRf4lPJtD3KExaabvPl85cMpBL11TP1DQXlxVZYj5TFBtjSBl83oPcE1XsOh-pTDLSCI0REPvIWAMTA6yzi-Dy7S73Kd79MOnLNj9rMhvuqCSdIfDWqTR5b5G-1uUWcEOfcL-A-UxQWuVg_zLPbRYwAmwye18JdIBifwEBdbhubpt2JAGbzcbIcqMsa7GTzBFdoOoOPMGYSkyjm45jpIZI5Pu2rpH9xYRaHIJ74Bpd7QMV2AuiJlVMvHUHNiMIdHq_jp4_lw-uv9EjD9U7O3Mx7mmQN6zDLXEkblM_xfbCsrpAwVUtcsSwK1efPtGCVOruCUdHcwWrrrtDcRNqC9acfJb54RHhXgIN9JGGIXa_Qcfae3Ort4PVurVVYwL6hPSk8SE6LPF978LgGp4GsW7-bCKTXX4syQASCbUzJGYGzKqahIvCyok5g0veIIl9byhGp__FxqY64I1_FZND0qXEh2wM73GZ0e71FTVwgjB0dmDzZ6Q9TZpTwEW9hGe-_TbDorH_mjOk2jsJBerNwHE9CUz7w2Sj_fkmPPSl6nzPh24qrdEdBcZxOFqTnWD_uvx_C4fNPfw7k_bSDAOiSmDpf6gZXaBbSyX0lX4OLFyWP9Xja8W2hdkh5h47JA5Lsc6Sj4gqXdb_lxUIcu9L3WdoFN7XMkOkPI6fIJoistCX71w8NW6Tjk7X6UQrzk2jiVKvAzyyXIzX6Ty7RRYe9PF-aCXkt4-0HpK6TZxi_HL_NIARqERasAKKEwsordWJ4JA516bEKD266PjeIZngUO58onRHtWLqUKLhRwGIsVl8GLKnfArRpPoYMs64sERaHP0JBmM6Jh45vzaUL0n2epSlFjem3McPFitvThwlqMH8B5PK5w7Y7ku65MWXoyUgJ7Ul6MiGnh8XfNX2X3EhSA3oC5-z1rkcVtcRcpnz_iNojhfHofBQpxjKRK4hCPxrOB-kL5x-9Tho8wOMeOwZG4R-k4sW-a9J4uOmxmeV0VqEn_xD4BRRZuWv9seBYixJlmRhCSoWg9OSS7hKK4pOBqbYu5AahtmWs60iMyi5RwKF0DK-KZj7C9J3UnPXc-lH6yWvD-yfVn2lUFL_LvfvO26nPrSSXvgD0bba6zzI2VtEtaEdGbFkbZt2cNuj56RQYuzIzfwMVKM6QwwnInakiOBZXG5ctYlk18VBa0xPKrZjqUh-Pr8V8mRyDfgjnR6zW8csyYQC6a7R2JFdLQGFIvG2VWpSW-IpJgUK2GMcVblBYnK7CJF7VF9eWrmNNpXgiINVzZ_tOExs9YkGBnkiOQliPBkWtvp__eyBeDH71s42Yi6Z-yvbHQYQqFBKoQDaiJHZQFBIjWgZkFpw8pA09mbUbxAsxhj3KtJzlocGwJIbnLdaSAe2lHvgCSDuwwZmVQCcma-TMSrzrO0fouKWwTqUEAMdKwuGFLrafbjKszdijK4DlUDCQW2XnQyDwK3amxQ9YDa1teiDENm3qUqYn2hBZscdTcWb5vU_xTiakKEwWTSmMtOH_-FKTK2Ial2Q3y9ZKinTWPtprh7dOco4npIrDIOpGfbNn7YqggukcfmAQv4Vk-TDZ92safANxm--M0VczhxHppEkJocuaPXzxaWJ4VXW-FCtNZE6WkEoCJEA-2ZkVvPTo1rJQU32K46MHGPjPSdwe_qa0NpJcVHYJgeWjXEoL5LM0nYOp9sh-8E8IrORg4cuaKd_TRDMWEL-gn_eI3srbGNBbfy2bGtMKHQ4M595eKKr3uEl8ifocdZPRVJLBr4zGxZs_4jRMelQJOmfLgwcCHUK2mNepo2RJfjqcz6Da6bviyPixVAxMs4Utkc4EES7F-9bvIrBM5Ie3uE-QOHDbuTcZzy5ZGq9RpSUlZUkwAsfW4vuGu7c0UjI5aupPlHIJNj_b6ILxdfiN6Xh0VhnECmcI0TIgY9NQRW8mZIn35PRbxdiVF9UFrEhDor1uNeNVy40ryyP0OmZQ5zRlefYfBKUnv9g6k1NcqfG-fKPwZOcjjKNGKfa4HeILt_9CFPbGxsSAK7e_PJjWuY-hNG-wjrVDnUCQ7PMDxlfC_BAqyiYV-3aHn19UsRFXbG6XMfF7wyIX9TSCc8ommWQEbuH9Up6g63B8VuFJcgrGkd1Yb6hW82nCvKNTXHjRwHF_nizjPvg2SRps872duB0tWG2moFbuxaLXHbQNjYnkxgxV_XgfqaVssrnUvGGnW2Gsi8vHq7bcdwG3WTmkWD4IK51bgAAhyhHtuQPPrfU6QXvMZqDC9Q58PiW1xnoo_LQQWIDzFmsaMcN7nmyEHJ3j97qqkqz1nJ97RK0kGo1CzyuxTNHjgzp_eu2KumpfMIWa3r-9_ff4dFu-1urjZmm0ZaB4TkKivoPANOnVbq-taCRUD6EY18Pz25beCCCKgtUwuvMJL1C7swNG7CVUToXaNObjDqM111vvNSMWzyPNjFSyWBb6rjY0spcdHbYdJiW7jAqHuhfryM5IKyLmwsqmNkW0kHnsJ8rfCZ-iwjRLV27l1DKD872ZgeR4IXtLJHwvw7oEfDIes5UTorDbPPtO2y635vuB7xv7ZWrYcvelYYwUrF6c-LFRZ3kO2qWmEKdtZbI2oip4Gbs9s16VDIRRCzwI0cJ8JXq4UZXZl_fb_F_3JHKDM80ldF_kptIVDDpWY_fBcyoMPcTKPljc8e2U4S7AIDWoPnqbDyKFPvnhzGECxd5TpQQp9y1I54eolOLqXrNKHl4SwM_Kq8pGYt-hQ74TLsallsWYxdp_qkpwdglj21kt2y_8m5JrITzQPR5Yzgcn99MtLlfALBG2hAD8pcRq1mtfd4bM8kMgH_8Tif6LICNUr1tXNLeEFn7plpNxhYgG5N2quYIe12XO17W2-JDKSuy9Ol-LlGSPYBlFSB2Nz9WHr3PSiVWoAu0hp2rPaP-RlvzxXQuXztmnqfGL1oiRDrYqRyoNKhPY4kigN27-_FqEmO2-rNd6qfbYsxdFd_HiTi3jrmfqaSqZrCKh2eH6rLjZa1CL9kxkDKlGPyjb_sjKXxsJ7mDvPtvKqfqFCGDTJQDt0MEKksGMsMFubyo9F4aBpoEBPO2Go28oi0rHdfwKRXzqFXB1nZeM4QK0KDRpOrpdaLOAPn3orLR2LN4qhxE5QZRPNubSUCS_6K97y2yTSETMKso83SAuYcq6lY2I3jd7gOgKdrjCi2JtS3HNigLZ2uhBjNnmjM7F0_1iVRw2c8AGAH5frg2n7lhBkuesTIkpiJtiVC-y2FdcNK8blfteAa9sox86VpTVo_kxbzz2SsfFOeAUerl4tEzO0ft5SQ6vxDtx0NmWLOkhpW1MsYTfCW2Ybu_3SZr78A-1ikyrrHtn7MDqWcxGbcWQ_RXIDfwPsuCbzLh3Nd1UnPdIGsrYC7M5qH3SSJiUcu59YQAKsLc4d9fzT7ix_CmxSzsZw5cLNHG5PAEQS7eRYTyef0Pb3iFzj4s_n0_wV-VVbv3o9Q9P8bVfBHJH72P0oZx_jw-CWYnfJ9Uqhs1fiG1cnRtYu6pe7VEfg898U2BOVupTkEv7CBjGUAtFbPSACobrdVCoQtz63AbhyoFIWqdHL2hfb2BPAiNmQ3OXpWVs5PclabacX4gFshaiG1hx7mL6dOrr_Ob5mdz14j9cqoI6euCDPKE7I5jxmnzt90HlZ3045zGbOD19aRr7CUz2mMUXzIauorQL29ZEqqibwLz10qf6-pF-6vq5B45zH2B_K0pTTV8x11n51ShqPc7Gyhigw4vwSFBxxHZQEFd0Jfv8ANFx0dFF3ChL81UyxEiR0t7XOHY55yf75zOWnWGXepTRA2YeYrOna_6MgKLT7KbtkHdgqjg39iuVQdjhUrPJZLe4AIkovr51o67S1jJWNPIgA5aauW_b6yJpeldeeBI-8SrJYGQK3DY6nEOYC-l5Ss9Yx2RdRMQf4bDuQrIdUaENrYlnZzA3H8tdCBHAi86agCdjSEayAUNzNrnI5kb9MjI_YCD6JTAerC2ErxJ4LVIMHWJ_jO4nDQ16rnMHLZ-WWSsSgths27yg-obIGetPO5et7Ijw9mKwEq-nPhfIHAwyQhtlr3rjw-xURIAy3gh9fDwMauzUn1yT3_vTmR9JlLrVMZ4_IeTA_d4NVgUhibqmWdKWEHUEJOv6uWKjrJGw9ifO2ZxBiWzopK6jxi3TP-d58D-jJj51eqEI3vADOKJvzU_IznstKt61SvCUgpyct4rJ7RXOyVmk5bohMxWb6F9ygOk7TLogrIrX8oxzhWbVUMvRjqVclpgDyHH9Q2bpBIAop8FUJIsSr5YhPgP8aeCDiH0FGtOePN2VKkRq7FcpXWQO-t58R43YxICaYW7jSjZ_GTwQsmzM2L_3aCkaViU-ERIfuNyw4ARHtuqdCbJItxhHtUkUsoVGgnwSfctbHCx3iKFHPg5iJRcJ8smIjlB1BB63xByTinwMUiH8IPrO-sCJh2t4vndN6a6OfhiEym8NcWmT_7pCvFbZb8EPIg0kLeQpfhEZGpw25eQop85DLFZy4X9qe-YHYjMTv3L-OfL4407oD3g2utWbIUw-2t6dkD35mk5cIVF1USgJjon8El7DToeexUGaqckrmxEuT0MI7NNloBw-gRvFvZGSGEHgGYJMNZzYRzbpzfvD_UFcB41Pg_vS5OIRTs5MLbcrmcMlOIJM7QEoVwqDbGf3Zy5X46cctf6elQHKHfwDyzIYnj8ok_HwRJAizqiyJ5DqqB5MyyMvti-Qj3CLL2u-eo6kZBSfXg_G5ZDa2RVxE5zn73Vmkczx1ArkLa3e9ipHGJf8zC95mdgcgZcpCMCukTVuaq6eKgoAcdk9Q7r_GCQ6fni-c6ee0SPBNA7zMBMWsF6J5AgFC5W1b1gz8jR253tpw6-5_K9UBUhXOlelgfOZk5RRWxBTS1TJArXlFj3aHHeFCZTeLLCs5nzBcobNlrvUtKph2Nt-RZPXXAXWLp8csP3-oJWumheQDjeoL7aqwLlguqsRRV-nt0J_qWtNl6dxPpl7Il5nBMaaTx74vR_ch7Ki7ik_W-DK3ShbkIvNavMDPgLNH_foal-LwQ2cCbuuXGjCCL_4zY5_pTLnaAutUh7Lo-kEwFiQViouR09ExHkV5cuC505WBtm7rZ9OK23FNG61m4E8fDyP6tB_JET80q-xWuEFm2NoHHDZoQe0DWhydpIOVLIl-_QyHR9faPaJkOoomJtl-Jg79qaUlwsQW_FN3XeITiuV93XcaE_gSC2U1i2hm28KmzxJu3DVfRZuE6Nz5E5JQ3YZ4ncPVLQ2cIlET7FORIr_tyaQhGg_waLHNh4hILAk539h7qdZaUOPUBjiGrc9QgL0adiK3PxOtGPVCBiPJpJH2S_wb7kdAGkv9gEO-qv1m6nR4qH6CWdy7l6Kuhy9UzgtgFF8-h098OZlgOKAsQzh7_hny5kadAQztxK8qQBfjOFI__PvCJMGyD6VGMklS2PWKKyJVEcw3jN4m8mxTi5EeilDRAoh_9YyinWhnmdQ6AsbaOeUNdWAEVLNBPXLlSfWLLB6rkrDOQfdC0-wqk4n3AOJGBygqLMvrlUnAoLnHT5T0MxO6BhqHSIMt2x8e76YFSsfioM_6NQCD9EKyVSlSeTwCTIdtfrFULMcHEPfBhNBbQB4CdHo3yvp3s1NUSA3QrpI2_Csm9c6zzcULfLY_vo7NjuTMzdCFXv9N3grKu6vFC_foD0GntwgvPGtO7aaNofR-F9iuU_FGdJH4RxMJb_1HmDH73L4_lqmEQcXU4IvGRFm1kURATnFPYZ0Io5cO5m97dNkMgm8WkPy1noC3AmGn9KTgYP4QH1R3qUspVBGL-ojlXRWbPtHtCgC3O3lRJBIXuYCjsGDIzQrD_YNgfVmgJqvlkj9_JVTpSUXS_TsXVlq52N58EsHVDhNCN3WjSx_h_sip76X2WTnQXiTcvBgps0uddmJ7kA_ifJV3KhLMADpX5_i4Vt7Omc62xJrHUVonZAt-X44wsADkftrP76G4NS5uts3pe1KKX9Uzh30FgulMJJkYrJT4UOjrkM9jB8IgOI1AG2-X6_iZ9-Ny8PHet5DzO2hXGZLJBlziWdNKvXLuI5u052ygnMVz8L8qbRckCQ5JniPGmiEHJ_3OnxrJbpp7fpBeiMn9H4NXbmOK6GqPIZuET3rfMUYc5oqTyB1C8v8onyickl3auhmd4xgCJnd0opO9UDKxGoXNj4sg_mrReh_Q3VhH6_QEgzYYmyvv4D5j-J0k5cCtSWqu8DwRJL2_eqH1R4Na-e9xo8V1-JDra8h66k4vutSUjz_HFNIwzducgYtHvKFYxL0aOGACQ5TIzhcFdPNuAQ2EicoJspq4710UFbmU_DNRxIp5h8ky3BqxT1kDFs0e7UJ2Kc4oimoafkJ5dz7tIlJdY2zJAVJ8CwZghSc8qUvSBNMfpqkX6DKhTAE4bf2qpDlEnZJ7d5_GqvYYIHJjXwmWq9KhRrDJoYknNSrbp6bsp1vHlfLOLSyeRcHkvERxcQRtRgGext41AsQpFteN61V75QQDgWTLBkcaP6YkiUS5wSI7sVyqIBqfogxQ_dTlwEpYpy_RwqDCMhJKz8UMuD-I821Qj4J3ydBIiO8dCRFIormYIcOJkN5YmmKd3_NymalswTrtQEbOJapPXYEdbeUL47b1I4BUh8QMdrtN7mwMO6Tts7CGOZZAeBPpDGmuWvKL5XD7udQaoxmFT4BFwgx46Nqv7uDrTwhpt_sJkbQexjtbVfsU9NUgfGYH3letdAjHdXp2WUztSabZGUHJ2A2kluimOD-b3nej0YBnwteEEC-bAcM9b_IYWkrMiU80U8eTmMyUeb_2SvqFUwdJ_SN1gJTmOzLlVfJZ8eAWIJptyXd-eni8kbG8eaVqJzZsv8SHlp_DEfMa_KfQ1E-KC2fZ-WaF82jz41SANQOnkTwefYH2JZzKYEXOzbgWqiV961W__eU365LFRKAkl1ok8RmdveXPrcJM_-x4ReXo2O6jDO7CHB3xovNU5zZxqQtVxfuLzqyQ9XGN7yU7ijvSC77IBcpVqwOaZNikbk60L93K6QRz3q_mhqfLKJL5mToMjvNDaGLBhyAuIka49qu7akydwohYzAdQCFnPHp5XnNg857bH53ZqoqHmeh0jXN0WPNI3gc9EjuQn5_ITa_3G35rivAefHS3vZYuNVg7nhM6wTstiFyLh4OeGMSWbhQdD2YPfCBOUY5H6dV_pXHe-t3bWyCk6AaSC5ezP349Hnq16RWOc9rLjxtrw_cRyZRDX0J2e6x2Xa-bZHi7pyVsaqzPi3hWiU4pcX4cOAts-bTkuDm_lLEqmxvJZ5qDytmwzRsxTPSxOAGazGAvAOpedl0wGPimroFW2gV3ktk85EOtTRyGomYV-Bw1EEFMxqxp71rRDSkCbeGFGb9lAvV72QbeU8B76cretTpbqXpKQ1cXTXC34bJeXidnIYtWt13BAaj8qK_cxKmgzLvD-aljnSc_1AiFnuPQama--jWstcxBCbJgtSIOPyC4MeubkMlglnDwO0RMG8O8sY2Bp7Nv9XPG_TetH6g44O8gqvg23VUcvjwxYkEU2Kzxvc4v8WuDcII5h-xvKDZyNRv6rY-jnegx4TtTGlrnu9Gm0YH8O22mIuTNwpXyNYVs-cbmIeRxLITyBtnRQfU9lsEVQ3nVJOkzNCE-wa105l5cxI_PDM1FZpNMKcNy2yKJ-RR4fr1ZvxvwYbxhd2R8RffmuX22nhbOFDFnFg2LIC1OeTnuPU5o1s6YFyDoD3peGlQ6Ne2HUEkYpO_kuUqtSxgVOOna_RWbiR1564kq8w2qfowsUssfNgjKHzL79TBab9WNy6NtblbQsWrMqXArH0VW2h9Kl9yuXTxqeuujZ7ri0NiogvUfKNwKRHb7xzZTwgVhLdMbq9FcMoDM-oRnWZeVQsO2R4_b1I8AABjAvOrlz5SSVA4eIl0Khb7mI8Uosye8_XdClxcI3nMAJceXeKBghvMuWYCd8juHRrJKbnPhJ2e70uhcszM6dpgMDFgbtXbA7AKgfXv3V9ZzfBu2Wj_C4Fu8ROoP23tT7w_kR14FIWBaJk-1jT-aMAxCBRSHl-Q8US7jmdmX5oNxVJh_KBgeBxloZsPiPeZ7vgrjIpBm6V2oUZRNosldkHnGVfTmDmYiQ-IcBZ6rD4yLegtmWb6N8VhROko_qSS9cFC4vQ7emu_qnhCZnT_lKG25IyFmeBgH2XxnPckALr3tiNDDbgKBpGn11QROgU3BAhwQPcxn3Y5jf1qYx2LshY5LLh8QiGQeW55CJM8Gsw2Oc3M2JnFiHH4RWMw29CJPHQOrUkqix_AQmvFJLB4Ti5zNwe1vOrIlwbR0dW08e4Wh4Ydc8ppm9OBmCVzlNcOBHHxB0ng4wDirM6TKQALCKR6iRzumtoJctanZzqa1PcT5wAXgNB8JVP-WAEVJd40ViHqz-1ACJ_xV6PTYDnqjWXbJdc6cCWA5cOQ5gPWyr2B3jzne-XFC7jxWYqklGT8UXn49saXHzPpYxt3qOZr9JeTtInl4agvo1FP4egpotiffpgOe6w-L9_Bz4qbB3QFg8zbjwHFvWOyHnkN1VNGspbrGEYUyjSGWUIiwjFF5zhEmEye3jGRz1CYYK21C3SmSqxLeDsqGSovFa-MYALYNE3Obehiuzyc4C2t3sSOfofCZAJa1fJdGdfNBE5cVrMNxf12XtS7sRKd9Fn013BnLp69W_DG37BIGtc1UVsHGDbpwkvc7Xfobny_WpZx2vq7Fiq1ZHh_KfZaUGK_YLInPa-w18LZ-iMY2ysOjFF-8o4YF0WBWn8KmlwK3a3q3iLNYq5yGc66yLsqTpa74IX6AdM-ZB1k6g_mzKp-uyDS0h4HQqXTApMQD79ONaIChD-702O3lAchmofjLI6QSpZ5iSFA2fWGpXfHWCxFL6savvkMfi3FajnKKGNuH4yYqWoYzfPg5JBqPu7VMtxutJhNL83dfLOUujLs5ixDzihSaReFIgljl2aFlJ8XfITjFlyNoAu6NF7eaRAttBjDBmRkZXa0_AttPUYJpR07JN2vzCSkratiND5CtaeV3QzlZ8Dlnw5TvnTXP8Eqq9KTp7Q-wemIoM9YPH-Y-kOhUNeyvxadkg-F4y7UEjhp-_4vFzQ1B6Eag9XAuj-bKGhqaripxQj3L5QlPYOlwA2HN_W6bx7btYcoo1n3SledyNy-e-mEmy11AXS-fkW3-nY9MTT2Rw6GRW6dvD-cPq3JdxSTTJ-7gwJdmtjepy8wJECgt78Kg8xladck8NoBSg9nKj46Dc-e5MtZ5J_AJZhNHYV2z-uAKB_wsUb4EEi22tJuKsESoxv-YaMXLdMJJGeN1fNAMkHJWz-Vqf6tSS7fyJ7WRnFCp-_9qplHEcJei-cux9BYnZKsrBShm-Oe9XHzHaBJSafScuE_uzQ-DHghSGa3gqNXE3EN3QNE2Wx2nYN8b0kAxw7TR-K72k0Glu6LKrBAlwCIzXUvHjImcNK7ewXEQztiXG6KN1d8VnTpuuxkNL4iA4d-Yk-KCBnANk1-DuxEToge-irrfMndEN70Ej8FjwfWWnaqALqCOebhp37ZKnC02msECj_kEPQEQP1EBBtS-PdEDMn40yEEU5gBNM26U6Y3eNgBR6gkUcG2fLw1KVjUqALc2eNA5W-XVBxOBWIy3pdGrz1mYB4F_zU_PtaxniWjUy2Mxp59DgrqgbncYjAm0kViVPIN5W3YWXFznWE9jRJQgvhA94JZztFLwSf0bytLicMIy3MLPcKg7dAEJr7e287eT2PIsNzCtVAzfQ0j6sxyHbekVjxb6SuATsaM4pUJ2nrpcJTJMbLkjAj2pprnLcWkcXOtLlCu8bSDYpDuoC9UzcQsTqsIcrbCnvuswnSbhmF1BBHvRO51Ac1wwLVxc0q6usmbLyPKHO0fOG38r5W7NgdvQKpBzYbiJeTqWGodgmGScAfvv4Q8n9hbi27cqASUdoTHFIC4BjfAiRcrvoBHEWSw04xXMpRBdis4D00B7_jZ8jlLCDxHzYqXqcUUKj2p-IX1XN4wK6EDoRYXdo955D55zuUW-noHgjbZ6df9QLNCoIiv3MqM0wKoB5_jR_MDaeX2NSBdCNGs8sxf-FZS2PX6xRBzo_RFtPZ9awWP0WCp25ahB0Vph1hWuFB1z4lZjzwyQJLXZnS1fUsO5HNWW4XzWcHMqt01VTNnN5mjHJLYHifu17msfQqT64toaEN1t9MKjPWu_BRbMzCJ11xeZdKJouhmdtz21R7cQQzqXoQ__t19LAptGDm6ovwHjzvT0nziJP61G290HFGI3FPgTWRSLTVmAuPzHpQSj9MVTD4D6EKlrRGsMfFbqXKps4xtJxxRAjcjYeTcyJd8KtabDVMeahwSkpx4H-byHqsM3av_5hvQgzCU3KnMm4hTnoa4lrmxrEnXVM137QEzpfenzbkI5s1YcFrnkAAwwsMYQ_48k8DRge7SUFNIcrozGcVM3BAFvGZ3ookSI3xdfaJNR-D7xhIMg9IRbJCboM_5MJrgnHvKDYqVe3sLzlPnWtW1IR_yYgmOpWbwwHZdHzOzX99vQiowkTLjxaLhbT4Qm_kmEQSwA0hnMII_Hby_1rBmEPPPhrjsqHo74eCtkEQtap4qjp2A61-TNH9u8Nd_577D09nZGwoy58K8jy-MMw5OSHioOmXaDvuxkLNpKZ16GiM3emGf8jYV0Ys6KIYthybM4zUo2zKxlmTFKUdnrNkBE8CukfmngccI72aSs8cHZ6Y1qFfSnJ9ctRXQLTJWRnLAXzzX5dSxZmOp1WGctA6fjwLEX-hlAnoJQ-d4MTIoQV0lQVM-Chb8xxIZ_tNB4iaiEOJ-iNGJFqLhafdBsBiunskeO06PllHIK5RAI0WWgf0Q9Xm5zzO-GgcXfVFEbIjRZlHZnsxtR-ZMc1jZyPPkTmgBAKbgQkRxnvvdn04iXkWmiXfNHhIH3ugWn92HiwKRED0cLkFDEqVlGII0f7oqxlniq2eyV-Wn2-fECGhhpGUPBefFUz3bpwBd1P006l8jmvJGxrKGVgpamONXOoqx4aAn5Hm_nNZzScvPmtlv9oRwzEIfK0u2FgTt289kPXxpioPqi3r1C37swjX59GajPDjG1nb4dtHjjdWFDC3cBIW1eDp60B3IqfMZLc0ua0EC4S0FZxLmsG5AHf0R6iNvJvLrrTRTFRypT4StJ9j9oUyZR3f87I_ggSPa47pZglcf76y2c1uOOzJOG2CanSLr3sxK3KuzTgiXJd-hzCAdQSpIfxWBxmkbTnKg20kP9BvFrK35_mPQmLky4UaELsTZYXqChvPtG9HMZ5WYuvlbhV5rHRQSpGEWyg7KWARp7dS2urtOGxhT8O0_hRn9bCBKrMtYYLwbB-BzofkUoPXCDkXCLlJuUaxe3JshBnTP4K3Y65-U8Ncch6Z-YWl_iChW-zpUXBEbC_2eqZuQ3jsf_QDwQs6l23jE5pKMrqPDFzkwhZ_2XZcMRxoB6bTiSFW69uyw-h3c4vb9LhahsZ4mmanPwbVHm1mhSrCVes40oYofwDzi7A3-jPlUUYN9m-Z_HsP1WBY8dXGLcQomErNNp0FNBimy6df_Bd3B3A6ImLPsReRndr_lDyWKhYW0reIheOK0vRytAP8e-hOEj14e2DiHAUxlJb4FKcTouMY_j0Eko0-h5WjRgRqT5LNtod_0ZxnhVTEMbheJCjntJGetOyxOidtDWiMzxDJXDXo2ahuYvgwZJj0F6KZNoTIskisUZIQcdkkwV_Iu0o54jwPOOWbFv3kGidhFgEBe0LpoFE5-pxvNsr5MPdL0wLuaGtSXW1VvrVCuaHFg-vgWcDRCJlT8bCn5jsxkJQVST2AJoU1eHjZdrpzcOUyUIHmdzge7atyqExxwm58iJSSXzIviAxH6782qbRnIAg9exYnO5bSwwQKzac0U40Ec7XgAeJTksF_n-a9xMG8AFKI469yr1qIndReUDhIJv_zkr2qERnqaB-kmqOVEtYOhrkc7oHmwcucUjywttXqxbxg29OJZAgfKywf15n3p1LSw-lKWsrXN-gkeyHZtiZ5yxStxYVkctnjxOwC2yA-yvQEyDUJxm8jH6d7KWoPlH4sAo4c2DmPIML3WFm5rO-DTI5LH7e539i8F3maZjhWoq9ONMPvPBOj3hMuW5T4v_myeNymZ3KxlNxYJj_LP_4cXOHekm3Wt2Y8ybOngBSPozyho38uaVMRGNCgMxz28WCxC7DopiL8-Q8l6Z1r4QWnUWJfu5DHYkJizG9--FUOlzaugXJrIbmqRlpZe6Z1LJYvBSVHaj6Lx3vfIiLLIEghJ8xeY2cFU_arPCnLx9bTKcjuFLuHiGbYi5oy-mGG9M67pPOOzUESWnoiaq2qDu-3Ap_8hNmvvw2CcfJuMG6V2m3CM6ntbp2_hRBbZTbmTt_Vy5NW_uBHpYYIrUIemDXrUaVY2_Yxy1tQ6gWPQkLJZP9OuELIOy0WWzLI7yAZud6XdPMuzwGvRs314ciQ2kPt1d7VgKBw-5UVqZ5VjrthyxTSwHa1x6ciz_pRqqQl-twZ2OXJliDqRuLYK6wWoR56OJRr2IOoffxnY_QJVvxB_vHAduKgJAc1I3-m0gToINhgKZvd0uTWPPXNNlQWqHLDBtzgc7s7SEi54J2Pion3WCpcSmKXzqm35BodkJiHgvNDnv05Kh1NwFTjcQNrdIu6yuBEhK883apce-G6a3yYBBnsMdMUFCSmqVDmDSKgnFI5g7uWu_TF_5Sn_w642t9aPO2yvNeY0IJ7kttGhlJ-qP2SNHB1wRN7E6qWT16XrKT3PnhNnrS_NwFQ-tCPGELAsCI7yCiHg4AF_iipvqjJWdID4kTBLcwngOyYoTduTSPUmNvQGY7q4HJFkGN5uTn6LaRp7Fp8FaBlSpHPKSSovcbENx9F4gCPkqOUriZ1IM6kWtuEnMCic69aYGmMlPQmIGrHvxKacF-CL9HUK394yhefGiaapghdWbma4BRtxQqh2dc1GhrZWdc6T_5uCtS4gWDNxIJ4WmewA8s1Z03zoAVICETLRTjT-Rvi16udPfDggibIWoqARownZ1ZiFQ3oKP5fwYqIavtCVDw_V2M-vKh6DphZdovQOnqWIX7U40zLvTG2oUEx6pV-t3iKXp3tWGg49e4bGxaYVmnv0Oiy0wjy_rGdjf8_NkNgUgDybIilN0oDeYiorbl5eIpzQQdxSvOcbEZ2CqWV5n-cUMfAiGXRngraV6Rrkapsa4hsBVYqqXaK5pcOXV3CHNKNQr1_3HEGJkaTEeByt6n3LzylRtyFtnrXm9SQr4--b82aUImLjh4h9OwXxMGIL6fp8UOjCs1cmFjyWLi0Ck2rTdvCXlD1UdsQ1ck_xtyQk1hJdf2Z1gO70OHxqErSFoU7Xk2Z6_mQCAu4rnqrB9aUDKPMWjHBWzttGrMv3y1p6D3nMEI2VpH-n0Bp5793c5vDbzktOLzlsmKeZPEyU4uqwV-90ujm-o6CQs5_AIepAFH1vGzrrenAlOIqkTF9zRxi0_iuxlr82pFsYadqaxoxxTATKpW0i4JCujr15j7EOVOZCZNsEbvgEV59C1I3QQB54t7oz9fEs5-V9Hy6rNjNE-3kdoZzlVqt8yodHOeM2_ANbq1obfbPSwQiPwrupV7K-BUNgeNT3B8bJYmRwLe5s5KJq8wVG_ZjLUh_y3gDOnbCoTbzD8qEGBfNGa6-1iqpxtiE2WRltSh_batN10w0jRUaAZbcx1Rm13KC296tiBaiwCHqts5HnPzkVKfenXOYtJZEqnWD7KfiVNyO-YwhldFSmBbXOujIM9m5hLiOBqNZ3oKUqtbKIJ9n5FpnAqSuF7S_5-J0SDWFXMjzub9dVbBFbl3SfAA_sZrGeokDkE7Vax1XXsyNvrLIFlsfar-FQfXX-41B6eqPRvSJ4BezRLrF8YF4Wl3pWmu-OuIav4T4JEsfGeqNH7seycqwhdrD54PlPL-DbgWLxaeE9PWJxAOMijNZ2-6LBti8hw6mp26E-UP3YQntGpdXCpangNMpdBu7oDNSPTAfy1vChDUUpIo0IDFVPRDXJ8G9T4lQqutddoxyeJ-kVF1cr_essxGGaHL_YXL7wOEbLWNmO_xmL1MktdkAgMUqrKS4oTLgdPt-ziNTALqjqAQPVWtcqGlLqnjA4BXUh_TS2f9v8tRExIUwLMz8y1tatya7Bnv75F-2u5_kKOAmDpy6WNNvmk0IF1quiRKaVVLFQDuWxWLaW7l6JbOOwDT58tPpqitS4q-iYD-agqKgPQjzxz3MVWXui0KDGI4myrHadvdVAsREKh9GEtbrwltf5weWSKGo-ki5jRxNY8b5uATTa_pv2F2HbFUsM0RCVTsRVHjmCtIIFs03s7YXDNHPwH-eQyAxCpGPZ7AeXbjLAkoD-ZdOSjeJajZjBmzorPiKqcvRIUrcDz2Ivsh0soQLiK4QbRFR9CDsPjwu3I5i1vvoXzXgk7YuhSPY0xP5sugittALVCUBc2eB1Qryf6xhxNT-tupCgqiueC397RKi49LZtJKoo-sGUHtzUKV9Cnr8JBHW12Z1J-VHxoL0uNf4jAsZobp2EF2DwrLFmGHQV-i8NldVDYvNqB9OZKQQ9BByLAs-5ag1asDiWhlltrVjeQgpV10aJEBOeSqFTxfOpYj5yxlVHarGXpz7Y_ouKez9YyHi8SLFhM9Wp87Fx-ri7CUDTUfv3kcD3a21fPeFXtVSytEDoM7xCGElrIdG99jI9pCam0ZjDGFKEfCVfOBVc0Cdgov7aId0Kmya4swgQ7lcuiMy9SHUag3bI-cbTaUm_NCBfEb1b31YcoydXsD218cOS1jOZ_iO1odW1dkWD5Tx_D2zHAS0Y0tdldbw_d22UtdwaV94MrUU9cq1oW4qYIZOk7vF7xwQOWLKxNSjL6hcfUGuM0X2eHYUzmaoCYEWdLvFlGDKQKHIU8KjrdjArBIWz0BSiW__ZZptNS2mxkawXcaEry-Ufnf3VvbWLvi3SgYbXxLuQALtN_dRtuvoY7kwZKy5EgRpmZ6-LbgkELFap6kcQCUs0CBb6bINzzdN5Jtr_uAd8Z9M1hVXIXPiww6PXNOudPGLrxDQNIlaHHhH7qzViF3SRQKlJ6fVqU5GNbZgj7nAemUU4567QYI4wwIA3taKjQ4NkX-jOSu-gebW7qTZHXi8cWGUC7KTsOy4GACGS-cs5IaWu7dp-NzuHbVTF8Q_PVw6F5ifPjxptELAAUy3bTmVBnjDMsDi3_KrdFMtsAvvhqpXckbDgCATZMWNQHn33c7eBv4_AXbis5N4WYJN_8IXUQp8grOkB1soCw6-QXOsQWveEXdPZXZrMY5yMnwqEc0rOUtGHmLq5mrqaFZRfk8vvyWS2f3myQLT3Om4T_dz9fpBlT9Zho5tlJihFC9rRQ6Ejqioeq_hHOzkviQewhXwvEXkxXwqbWKoU2U8xe0erOUN3Q8F9lDG-epsGGFaiWSLdOHJq8PBrBZQEngT3cv9zcFm31t3A2VjgzJhqXCl8ZuVzWZwCQnH00UwH7-03bBWk630Li4plRgbEbh0gltAFR843Jjd6kRO3l_Joi5QSwu9GNFFdxSwfZODkekgBMSg0N0HQbytEhNNLvTZUuOXhBcdAglsDs8PGg9EEQKKIMcuqll-n0Vl-rcpfnp_jHRict-J8M8NdrWUwgk-1TatbpasuKcb_2buAv5oT8KSU7rDNaPY4oA5WXiiyiLOeo3X4md8iWA0aIZgJQdh9-0wCe5QGMbSEX3uQlhadBe0M5BqKsiBNyVZejTOidAwFs0VtWIypODMZ0lJPTBFuLfVVmeW9y-2koZbCwO06tZFScSs0tEdaWYX3MSTftgUjYKI70fY18iH1x_mcc4Ln-mLSjuzXS-9ooR7rmVkbj9gBkChUOvtXaMsB0SrKMCGKw0MGlax6N5Whau0MhQlBSuqtxjTvp-h0_5svosmkQ9BRCF3X3u7UpfvF2d6LUqwlL_oUM4LIK-VS3scnI9NP6bd2V0OPFCecgz3W7z-dUdxya_Y_GiYfvCoymvXTG7nX342xPtjfiDfLkMdeyfnsccwnbhVLdI2C15G4So4-kmNJByoU72EQwfvxz41vTYtg-HHSYKSIsA0dcRstOL2TOXiojm-r8ZDCq84Wv__RhmK1lGhPpjXKiIghDift3XgNxZhetjprHcBPW9ht2a3cWXDzKYrAeK4cWveDDZGUDDtaOmsI_WEWFn2WB9YIZnfKr2CX_WEx1hsyi8_TFls-vYcvIQoYqZmwQUWI1x8Gi_tgU9GJ5e4bJv8XmV4ahLOC62RQQrjIHwuCmtwAwbmXIG1aQIe5RObEYxJrkok2KK_e_ZGfC8QVBsoGHVwjTKUcH_px4qsgW7by6djafcJRqPmnpvDzzbbu_okIkF5evhywUyxQN-QHEH568FTj3iv7haT9nowSmrFjVsKqQfshQ01FiUgD1ftPHjO9nr4jUHWE9mEf4nC3fUsN6D3O3UO9lx7D6bZTF_Osphd4bmomFRS7TrPVgfvizkFRRynQVTx3HmA2CmL3vTrUMntNAM-9Oa1AfKa03V7r3gdXQ5qb7pnba-IQD1JAft4kCfT1u8Zjvqp5YnZT7CtF-5_GJL1SxSazhLBJnmjPqlZFa0mfTwy6I1AEa24X5NMAiDRxKA_W21MNc5mD90v7lHqPDbUxh5l8xijGZN_WSJje5ZsDsZqtIVAzzxT6KDDAWOyY_9J4hmqdI09iP2U9Ow6y3X5JZ_bI5U7126wX584r0a5N1-oSceaFpm3cw_j_qTOp4SrL87H_dsBzBeVFY424lB5S6T-w7X5gOYhcVbAPrFWjogHNcR5cATv0IRnc8bfXQfn8BjBoOMnq2HQveaib6VZURZLZW8EaI1rhCYwf9GZ41pYiwvZDRiJgHiHq_LuunFVEY_AJnI7Wo3OAJZmwAMOXLUHS_ERWyQfAhn99buEXWgHLfSkEpWlcUPGp4vAvbcBJyqgjm6dsGEjjOLRof2smrYHGbiJMbzYyyuIXiivSFmGzPBNBIPRVbjjhP7jbHgSDRp7ZDaEey6AtnANIMqeYan5UDdK1HrieT0CBK_E9ssDL244JT6r1AiugzLOAu4DX_o24GU8_c5gNd3nFpkUriP5gHysRtoBcPu6UDA03GZ7OvbHDzdWHTu37Tl0EngJSFH--gkK6dfRAAmmz0K6bk9hO2rgTJdAJ4A4X-JGC5SY1Uq-GJE-F10wYDoM9vXPs6lgP_yobMJxwRCC_QA6sruGsuc20zW65zmkguGqenqxmFbraUl07qBcD2LMH8hMuMg5M-v3-TbIEz3mI0OUI0GnT2xrHlEuKhlDg_MkhjiPEVZfWesT8iftnhanv1dPH0V1tvOOpoS_DTiyrSMzMVNqi4YbK8WEzS4D15A-cI-96mGwOIMEaIxunMcqpFy1gdquH70-dvsj29UI_lhgvXCT6Xtkr0A-x6l6YcbjTrTrUtGEj9DVT2-b1fVEl6wmw4ekJ4oA5EK27afgfaE2naGSSkikhmYx9NXyxe4PJxUwJy1x80V3LKlxywTX77T88e7H_gngKpXRD90bAxUIju68p9nd9QPiCILzUdPH6jvU8Cdk7DLO_9UXjanTLxdi782NebPwEdPO1GZERTx3Oq2v6OuTC9hGuzlATAdl2dlfmGeMhZyJLNgWNZau09FyQPbzJ6coityX9LlELtY-113RukZ1QUbss4R_8DCiBmvt0UTNrXYwNEstMVrksIn48lxG-GBkA2MyL2SSXP2v5I0meuYvjkZsjlumXF6niqG6ms_-waym8p7y4g3j74PAbupxX3zYHAC9d05VRhfdPI5XPuk1Yhf3QesRrmKcs9iK-x0NQV0moe_GN5MhuAb8EscYj8OOG6oXXrddesl8xgv32QOeutheK9re2yoqtQp72VDKNqgChdxt5rHQVLOQT16eAbzniN8uO8LcYI_6xLubgLlYvgFhkndQVDPHDTxz-QNxqydIs7taBb-q_iZIItlDiECsnmZ3q5ZUhmCvL96Qq-T-ey78infvuPENeu3372lJHSr2578prk1CH92AF_sggTTjKZQSiLUCbhT1xJCa0OSzCuH4jie-zDzSu5VmEFfbGPpE_6ipf-OBOOnCzF0S5iSZophi9CVapqJqLpoOhSD2Z7-RQku7QIaUckSVTHgUOsaXXcZVdeM7nwh6I0UveJmcmBaAQ9JTKk7d_2pUm0NHKiMfjq6p-rShBypsqviT5C6OBQ9jJ3gFYOPTPPhqMKGvV_ZdxXuh91cwcIfd2Tx7pYOs8XoDGW7eaTyFwyC_lveN41qpauSX0eLSufZL1-R-o0fe-Al-42kVZ0Q0aG0prl6rW_so85H_lKnOE3HQ7R_dl9z5NvuvBZJ2hCyHvIzJdpgSkQ6y0PPWGBHfcXLWH4fUPuQ5a58CKnPWvqhwGMaljZXaq9MIQAfjy39C6E4jRLradQFEAhOBLTtUBQ93cVpGO58oUffBctdZ5KuAU1vT5M76kEMEotzimGqcA3qGXLXDc3s07DWjAJsDYRKlcrByiCw6t5R_2LUVtE8DokGSZB4IjaiUzIZWjGa8UyH2aKcOpbG25Gw540OJ-FMn7sp5zDveWkG9MZjtp_nE4F9VzXGvSYBY5zhSrQ5mFW1wIG4PakHrz-OjwAZ-yBsjaSKA92Wiwo165FXS-pN8iLqEHioYzsSwy_whb7-0o3FpsLdbpM7MUwsKNn1tIanrrBUCfu9etnF-e0d14fysv5Y9A4euDqKzsF-FsNZQNhIvRvv7aFlO4pYpQfEehQu6g3D-jWzOigJ3ZJTwQ1JvgjeHTfCy7AU8dUI4pQoCJs8jCBnBPV0opupS6b9xFmDdKIbAdbR0o3GMx1B3wRfv8I6eAGL6oizAfXUMHrT1aT-SRrxjvNXYdrjUwjN7KJ_nexAb9yFYwZCcbrThYoMBO7qAYFmUAf_yHY16vESNHUeCMGopByTjBz6Gno_N_xMZ7WVN2RpHgGdLW2Vbz7ciqYR1bnNqzwZiFShWE6O2ZIIYPPR4XilZ_79DCTk3kljMH8w9MKJOSJJmG9NOJfzQF3306z-9KEv-Y_Dtd7KeMfv2sN0FxPJYB-4R1OvtTimNKqh_4U0fJ3g04IgOWOWHuYMXBf0Ww0cdbN2olFhT9BVFLz-C5wZ-jWhvczHCjFNCuUpY3e5mVqOfriGl1AMm2C86OgcW99WO75XJvUcGV8o-k0wmmsreOB3o9CaxjZgNsVWjsZ7QP4N2E_DoqaWztG6tB2O6YjeAdLj-EgAjrFrQN4kbpksL9UcKv69H-PgFa9rM3Kcl0vW15gE5LVNRn22JTXUAHksPU2TwAto4-PxtMPyxR_ff4u6VOJsREJPv_E6A1iGDVYAp8H7OE6Vs4yHrpLVg9I71cWczUuxF6I54GL-3G8vugOn0w-_FrYTLNdTxprvtwbMq4j-2Svrvr63Qci4r8KFG_nmu8Fw8XD0c5skotR4FMDFH167uCflO8457Mtl0MRYrswtuHUfkLuUNTNppcwlNLfm6T6DUF_Fp7fQUaiiyVhxZLt29kYsWidBsIeaC4MmqLai1zLcz5bhYYAkoJXmDOSlyDpl67L_kWUeEhwEuVYgF-Pm1H7jxYP69hBe0DEACIblm8xxzkoHElchNvh6jRo0F4tygiauBY-pPRXS8cky04SUHwC1vYycM5-Phdc-IlBBRRrNcfLmf_dhCxQAFYjLNhaqG58doC2pDOhyPOyJp5NUyxS2JVJFXqFJ5bl4q9WkWITmmmd6H9n9IxUP42MSs305DAdDRPTgJFsjhKUcgYqVKmHOarrNt1O4M_228Q9tCuqIKHW-Mu0tN4pQPNvJ_1dqUru_yTlwQuUZ_uSjgygA7rI8_zzmdfgwD3XzZ-nNyu_4332A4b74WNzme9atJ3Zu6LWq5OzSVDN_z7e1HRK0UJcGjOtrTZSVb4-GyoMRAC7N34IeTg2gpnG-UAtNN3vxzw1Gh_LHgEG5GUQul9LjLC5fkXPLdlIRwNd9QT6zFH-sTmDAjgdhZwcpT6lP0hIB3f-bjf0fey5Q-D5oU7Y5HnvSqfLEUL7DvJECRJLDjDxXPizs2GaK2aD3ZYGdncVY9izY6EntOj1V-zrZK8xmw_OdQHeGcfmsUHG0uk2xKaw-C5W5SE_Q0ACYB7dji6uUvQxoIxzxlka7bqoniFmFSzvMLeRx01n4maXKsKL0dhgUFhP7OnnWtpLymKpaQpWldIscmTnNpngHt8u_Wp6zxSY9PpPXI_HxZrOB4-mMbfWyIMDAMEOwS1e7mP3CRDzFiG4kCJwRg2J_s7VaeuIYfvy8mNd9EVnky-97gFcpFPI9v7_HGg6aVUwlURSDEkUUHf2h9h8CgBS6U3Pl0jXjJeCavt-_tCsOFnZLXLRd-INXZGnSWpcTOx70XrPWjFmHKRY1AoggGPRXGlwy_RTtdpOMqmhpb_jEfQjnMBLBSvOtV3BbhJ51RrEp80YG4IQwLwwOPs9fXFjJDJNsz5wpTp85wobqQ0xJGM_7r3N2X4ke-U4e8BAgI_wjZM65dRFAqcsQ9yFs_2ioMkrSQQdOhPLS90l_D-cuIMnqAYuNW157n51__jqntVJKYT-Jqp92yGYZMA_Nv3VXtXBhrSgtAtq_60Thb8U7vS2_BUKohaAPdcv33IcGNrxVccvB18bEbObWnrbiNPjv3eB8zN7oXIYWOJ7ro-DuDzYFFoAFNc0MM-qWx47PRkhlP2JaH3oCQpQbu1Z7KUFXqzny8I8v5zpM6M3vao4QZcWXwmL1PGtA8N8Yd0K30RsGHUBPd_0ErKTLNNHtVOwFEeNmpvUJuHGC9Vg6FBD1sxclZ9M22g-f3FoieKgeuWFgYH54-udkzZp4MkvC1QXjtE4x1rordEgJy7iU9qE3HM6B5dFLW36DBVEPtz-EdCSFhUxnlRTZ56kbjEU0-U0VbGmODa-AvQne8kb4h3U0SWP9bfCn-DgiBBRhoA5lYgWZ2QfW1ZnPJgzzhNnbeVlSZiVNfqDodQLPeF0EUPGbDGNbOKiybmvm0LjylS0smo9DjBBdPu44AySYE4ZJ_qQVSpqmXOxPNxY2_MeO3LUL4S5q86o9i2u-EGaMP7-usAIBEwjrl_hAbNlR8Iy09DrgSS0Gzj9i-TN3LZUthFYznxSTlSpo25sIhTOZaeK6uGs_yN53YqdX0WBZ4UvjxNJV1XGS44bQenW0BG1lk67BsWbRboXKv0TPLD-RtpJfyBcUdlc-7woF4PZIJ1DRPBqb08C2zrpZdaHrMpRzSJ2R87dx2CICCfeP_HVp1xdddqFN5c8WZRyJX66l8PYwTIrSpkmGWcUOFybGHy7i7hmI4k6N-h7t4YANbE0N2QWIcXx4kFof2rORsroTl07uwue6V8VxS4c9oiT5IUs9MhU1ZYsmy2Ybx4WvX5tfPyQsNz27axD6SyHbja9HE_w0JLBpLi-LbhFBLeWwRKFlFa_50lf8YIKxE0WOjpnQW2IksCtnC5saZJKa6cjuBNv0m9lv1qtPljoelSb7e7KkiuRqXzdK3s71HjCSxiRyu_mLph-q6FIl4NPGck6fZJ-c7909V1ZL-N1rxoyJsBnup3jrVrNuYKWk1Zp8bNqRBi2aXQFaztFdX1GNh_VK9UoslotIyKfEbEzhlfqGQedMy5vM9UTXCg4hAwWshKU94EfkEKrHIvCbFduGNzKsUM_5UPhj4WycVcKonzSvyuKZuZvdUA_-fpkbVQOXPRl3zzaG0i5Y52OjQeF7eAN_A1ejITfjzFnWb5xrbYIzjzjCSVP3cKrJ_EAXZcb5TuaJtdJESwybVCta_ryMEKKMLt7rK11B2mzwdvVLqO7uGOHvy4KA6cRFhJFTENh09Uu2sUYXYdr8U9WdFalM9KSsCkb2_xNyBNpp7_uP3_AMfv6q2Y8n1iWczEjrjyBxtqg3WpxPzYRoK2q-mGfrfkS5mQsfR77d4eGvpl4HOhoIgP9gqsJvROd8vuNrbWh4RvjyhlpqEte-jpgcHhJ7ToAn_d19lFWkYLm9xGPvXx424ymD1oGs1xkT-2ORwFNcaqh8mbStnPiMO1SN2uYi6udnXHxOz8U_VDy4F4wU40I8rdRkSxhByGa9Ieic8hisSMcM11-qwsC7Wnl1TnmeUbh3PjZMveerasba-nnPWEvl37pq7wK3ew7rMTjTCTNehJ_vok7DILqq1KwjDbzJXWBtvtUmD5datweB94Gcp2iDa3oPlVFfhKzBg7LpOGxmWIMnIs8AYNS8fHhKTp2CW3-iSZsYxidj66hlWcL2e10gZVvjWFpAidjv0btEpABUCFDv6bvxtQ3EbBzppCMjtmrmy0sVfnKE3j0cgYu9DHr5zZ99HMuIYIBa2eijTC_R3I9saaVVXt7nD5rWoMrDv9KxYzeZOcPNEU0VgQz33pBKWUQjVThGoHBE5HEqqNy3jsbG1kx1nb92FB_QEFqNDOuXo04Bon9GzVf3_zNXCO3XzGucFRZfRRv4QCRA6onvIAO0EN1yx-SAgWGa6OZUUj7M1nnZ8xFJ9KndMAiegPc7ljDhyM0OlVax39SzKJ4F1RyPAb5VXGRvVfi2uOclEb47QRD9MKaU7qCD2hBfU--bSCXMR5B-z-t3shcR_qJ_T5TZ8EVi2ZdQV7gRJ9L6FAf1WhpCxHABuDYveDrH0z8RKUXLcWCo-MyRDVpb6suUEhBEglAzqtAXJKBWu8JSqouUdVMSRc1rn3-oOjh-9drrbyWZDK5eC2ulSA2vCniCGOEbPsbX_siO_VpGeDRVIAuMfmHIy-8C9AgI3ME3v6gZiFDmaUVtYK_nYsbJADZOkXgmWBAUrOw8FIwSJUWwPxKTWBP6g1K6urbvEliT1336hdH0AAgImdPjNMYrcN6GDygvy0qEtBCVKh26elaEdM4dSb9IieA3vxOHSJdZWC2i8_MRQQanQVI0MD8JmfYaMT1rsMvmkTRMm2Syys1AyKRxZG6MmmU8gDaCxzsalBD-T5B0mZPSaCorPdQtLMXp6Fpl4R8nS27lTuBAiScTnuVjRzQdmFDfUNTDHXE_fgcd0ea75gz6KEpQk4cBx1ZC47VqXwczdqPkc2lKhNLCZyxq0FZToQ_hu3b_QDAjDyw7xxoVD4XhGUCikZQ99FgbaO_wEoJjqa-Ar6mtE9EbNd_mfdTWW4iARtkJKoRy6KSHXLASr3kh1alfTv5GPNQZBBIJ_HLX0ihTy5AvDZXlaloa_CuLbTs7Irg7qH_R9tJN7rUReq3qBaQRzs6thM8ezuOCWBLYk61RWKGQ8kgTi2aObFnSablS0zHqXIG_9lXccfljXvesnRDi_7yWA5yXnc33kazWvJnNTYy9wqj3Jal3maM72TFTpEeHgFD5Ui0cICKnkjlp3VrdiucFMyj_qO1c-QzL2YDC9suw4ZSj0lys85TYUBzDS6WhIJ_y2YNWXeasvuKSWzGQvRkoJt3gaiIAadfGw7kJRhHPEwvb13u9ieCSipBbzUxEBGXtn_8ORSAOIpMuACmOPRYCm1pvHyzVGjgGBFTdDdOCl6Nc1L_Nov9NlsQBV6doWKEYst_2mrnOWrybai5PTq_Fp6R04n0ZIPR03_93JVAM2OKw7YU1ZqevI_PT1mHMvLCCCp7GLknR5dM73tR-XLe4xsAhUP0L_q0pJTo6mLnowKJ1j3RBsbZ1N-COcytmRy6XGfJOvmjJgRcPgN_vJn__EIlXnnAzHMBXTCX42xlDzeLpjpeQQ3lgv3ZAuOes-MDTLNNWn6yIddQANdgUEe3s_Y8s9uf6BcTPdCtD0jY6L827U537CXlGs4pvate-P9b8IAfWPUI_UIHtfXwSQ1xDMMN2Q5GNarjPrFgTN5w5F1DgcLRCEug-7VKwZjw2-f7ZjbvuPDuDKYGgowlxZ4cohWHO55fiul8C0_0A0CX2qgmtTL61TZiryrwk4edAF5-WHbdJqM4wqYlf3FduEB3XYyBfnY17pXK8z4L-zfsRkvy1Aep9CeMUVWUorGpvtHFTnBAoc45tqLN4I9Nxq1DDiybNDZSSbDVjCC6tbm4S6IxJilCGwoQ2sBKjcNohsV2gScOEPyxym221ggwawjC5S35REM5zaYw4UneLojQbLIbWcABdnKs-FXF0288aqWLrHxvtyR_M_5aeXGTW36jTAaCmtQFoEBJholohteFLul_pZg7ApeO4sKjplIqTTrb1ecTjrxCwQe9OpeLXoo9eUQhYhf3HtxjMy6kcs8MLIXaqiH2oZVC__W5YCF3mK9363QLoN7p7KYx5wWfbSN89Rs0sso7jYuhBV26xUV5jj5S-tNfdOIPbp-NB9aOZ5FFTDqAa_qCyB6MG_HEIesUrqiskSaOliBNqV4X_9hHPWNmsihiJHANQ3bMLkikHK1hL4dNw8KPyTBehV9VfPOamXi3Q6qZOaJqQDLP1SH6AlfBxzoG2g8Yyh_N3EQkCFNCPf62O4zg8NaCSSMvITG4A6_lh_zfzcvbRTlGY7do1aAz94YihyhpCZct9TCK9g9gP_RtdDPGOul5VGGe7oDeGCmJJUXkkLoQONwKyijAZ2thtlbTTulVyLwy7fzBGX1NcL4ODwzme4szEURK4LRZJxjgDD5gFIQ586G4u2hboh1Sv3lTvqAW8urSx7HXt06rRps3RefeS_KWIrNT7AH2j-plhU5OHeHs-iM11LJRgTHg1bz5jW688NNu87Wz3BRHG6Kz0N2cPyxBceLVj5RUSsFDEh4xJ2yfE-F6W69LYymEvyPcQbHKCrJ-AxIzh5sh9sjMjH_mYV15x8kxTh0S8cdaWOHW-wkpyP-MbBEMCXhVoZtTKgT0piEeRZqdZtlJkPUblUkic9lCz8KgRWF_6wByQ65Gp0_Rbv9ikhhGtmxaAORuvcuy_ugpnDFQpNfMj1DytIyfI8BRu6GfH7r1p1D5tfg-LX1JW-WDjqpjKVr27nJOn-_SnL5m0q4FJ7M_cWBfsIQHxVIxQV939kxsDQ710w0bjNOj4xMvBa9n3TPxsr-36jsRPAJeNbgZCcyl0GyLNnAzNEGiaCrMV30dOWr3nPpDtt5DHHxuTkbBsnSrd-kdAIV_hAg9cDg8zBebcog-f8KTMZVjxjHkzkrjMPsq_xa6blEUntt8hmLBS974x-ErLgsXl8bw7ZZY2bCABspaSVwgkibMzBVGpY3BRx5F-nXSwJmg5p9XNlCs-RJFjcWVkEncFBr-tHqzdLBuS32BYAwPCegoDfUMefy0OitpQMsMEOgbaCpdfp1lRWFJLs1PJjaqPXEo21xyuWI8OdMkZQDa_uDmrNklXQj8cHHWSYddvsxZur2StDrOLzaDc7mWRPGZoiYt1Lz-j2OtP1-W53DJZxzLMmpTmAs2W5f8rSb0nR5x4Ib2ne6ex0jJTQGw4WJwzXJ8qtUto8j4rJ8tf3DDjLPx9lbVsUh-XOVsXCvOOqSFFwKyKaj9V-6Ik5hgNnwzuUBxlJeE0rDIFSMt-eWWkuE91DYHOIYXlkjdh0IOJwLXr8DtTUptypehsdB_UWiPOcge5ZX4PQdfTggMnUQD4EHnXg0HGDrA48IVQ3Pr6-cDuvA6HXJmF6G4SN1kS8ST7kmy1Kl75EWUTVq7z-us7mSemVjYOhVDbYhb8O2QdLluSzuEYrdPjhzQ9iEOQyxorToCBnfLHiszLJfYuvu2EZWCGSjQjxVbOX_5oh53_jnOAl-IHn1pPrXQVwSkyKwtD1XChulCfCY3rDl2qbSEaTwCfeEEKI8xBr4-sIJOjZUP7tsY3yp23cC3ZzK__bB1W6V-qHdkJe52JFMb6pthtO0RImJgKTsAa91dY2h2Ca3Zgf-yklnBaf7wvuGcvS36nz1ijWk2Rxn0YdN6yxVkOkK7eC6gQhAD5PV_V_nDpF2nRuH3icwkFPqr8zlnT2P8h26Dq5p_uOXnRzlmYRNQOdmtgQ8WTuzKmFHGSv7HOSVu2eapZMX7b0YZKUW8Q2HpHGKqmBd58Xnv5-wWF675kAHONSMnCkag2Fxn8oNUqH4PhGRYXTsAW-4Wm8-33p_wuYe3XUlNsPy623dvNakPhsH0Fxulyu1mx0aq6sxBGDhc25IvQvEhgBWABv4WwLWRE4zOGyyIBTr7i83Ki66oGfzsof-fy7hFOn1WfcnGJCW6eLm-ysSLK4gVd1djmdEdMlXnk4zfO3B_ggx9AzkfnMZQbe6dZVZFR8OGjG99hEyq4-goVwExUq-Y6jQxgRI3h9hgwIKxcAUbwtSJi0CHijmCSbTPzxq9oNZut3mGfEW0yA0d2wKGzah42pg5tyJO7jxPnlBZvxgJB1RNWzO1rF6tvBNFFJQomiTqbl0WERxxJeaD3FgljYmlVl7GmS830y7bUDzdYWoNxOzsLz_UOh3NgFkjTsOmxs3NBcS9Q_mXw-rC8W-2r4hk1dAqQNdMhahQ67JsnNqapZHt6kk5IIOoCjmR2FqDRNGtKnZbR_Q_dzIWLB6R63rp--K4mbSmuyE2u42136WJODXnawTatmMPDtQn6w7IryNEPKcWABFaNvNPgwmuE6O4PVuIXNBOXbK3oAVm3n3aG4ErFPLpEHrFQej0Z2Ybe7IZcWe0frcwZo5JzfhuZaa_zrL_gh0ilSDYH0nBZeByGkCY4gBzyMPpevSI1uS6deJr6jsqZF6KYCkBKGZFirr3qi4xHk3rrXVXYX6tmszgcpmJLPBdyGYJlLlnrZqj4NWjKFOq2JI9edBd-4CWitq9Gnf50xjgh8IlNkIjGdPaVERjWi_umaFDCBqEQ1ABwO5MAeNs0787Ht065V6QCppaRfIYALCNKf05j4zgXpmeeN10h8NDQAupmVAQ_CwSAyJACOEyFWeApJygk_msXrzxyNFBR6PGxpcdeaQCDZ30XNmknuRyyt-P77bkEDLIT5Wk_kiWmmTBw6E7ES7msR9H2saQX-tYEdX6hdbBeIE7W85gbjmV5cKOJp0qCv-1vLZTaTL3WnSu5K9HnK4Cc8wQH2_HT2AQiI-LE_NIisxxOzG21blpcFS9fjgBzq7IVt1ltZxg442EaJqVXhrCEEbRGAJb-xsnykFQnpKajt69LI8hPzCesYrneK7MAvuxQz_doeE4w8_xaW_t06iE4kBQKSrTRCvEF8Cs6cEHsa2w6iY-zk-31-FHoPS8SfxU9310wEeWyd_ZRbRDmVz_fZct8Pxv5yNP5qXLwNsPdqxwggWdO8B2N0dJ4HD5DDxqaWj2nfLEgDAGVAZlA7QDVMHZYzg-6JTqNAoy__CFpVqmLRGQ11aa7O2OSBSi614Ku4x5rPwwRZHasiLlkEDGqzOJ487m7GmEyuZ4pQbqJadDOdsZGhJJXT8LQnW4G75QQx8QSgL85ojnZ-E1lC8dPPDTmMhG0htjkWUNngmAQy8cK7aNzCkRwpCoYrXvbXG30ODqkrn-UNheK_MYrE_EZB_TV-nf3boIamyQ4iH7MpIx4RpGo1WQstXOngyVi_88mtmW2qI8M5VkJjrBZZpTMqJUJT2RKoU1eSOGZGRVncR4_U1cGVKcT35hYIwQwnle9_pMPXFwvoaNbN6g44oFfOZjgipEu_sDTGQaZD_GGvfN4QTGMSheSPb1hxZRJfH3be9DsvQFkwheH31fRnDmALb2jumHS1C3psIjNpCS30fa78MkF9nofn_rFDIsVrTEXEvCINSe1QHYbpdk5H-Gg05Hj1jhWdTBk6ugIM4v5ViHf74_ZtW0qNb2VEw9D7I36oalT_0RjC3zM8egAZQmAU2S1dkBz1tn16pDd5eWhzGSJ4hosRp0eEnWuuBz_grm8UUht7cRK-Eo5nWWeLQ9MuA3SuiT_M2czm_l3D_dqwMnS6RmsPzC21a7sAR3PIG6nM5Wm5d2TsQie4xdwB7ZSeM74xGoOJ-w5PRpbLHzI_b5Ik0d3SYJThjvg8tBmOvEk14i-jIhUPXCzVym5hRakJmOq5z1tk1JNa8jTN00-NRvZGQfXM2RCxr0VPlIiUjLrm1v_0QdgUMF2KEYhlqbTB3d4E06SiZtBJ5hUBQM9YMc-RGoybvO7I0koalIbMMVEDIYx8QBnJsfVgwBWciUVWPEH3FtOBnVH-CZV8JUf-sllyViGFG6PdWFJeNMugpaZqI3XqOH_04eAZ7AQ_5kcaNo550wZrmZtDVzX7aplycICwid3tO46eE_-qYtloOJxkoN_4RHsNUUHZUfL8Xf9pcufnNSnhfRInOxwUckD7j-Emg_szJMPkyYzelgE-WCNL8kQIP5_y9vQpi1S9ATBTLM64nswHNKbMK4DNfA3dMokb41Dc8VXLDkicJAWfJN6RIcyQRTi9GR7-2jzvbAI0JWiTdmo4w7QvXdGlv0ItjJXnQhx63IhuNDsw8pffKywc5qb0qoTmKcAB7Fm_4VdgZIw2k22fmDV9bEpDc5P2Vs1Qg7YzEKuPsmqgyHmDKfqWDHLa86D2kg37N2jhRt7IFIrkTPl-_FPb2-7wHDePdp9oJkVISpMUvGLuqwuHsT6bcI0umULiTgo8WMXhFcBezXsnzUv-XpExtZdJPA8Y6mmlf3i_MUe30knzX2B6poMo_bRGRqcNY4fw7TN-vg82DBpGc6oZQ3KBzatFDb_thNkp35mGH2LvYSnYmhoCBATWzUCij7g0tKSOV6_gdDvtQmRPKeLxIFCR1B_QXo0tAk_eC6sT7TDC6hv2Cprvc5ibqqaVQAnQXvKbMRqQrFcP-foZ49Nz1w-QCPrXYNx4GCvuvLXsPwPBCBHok6m1Zf8gRy0BZpH2N5WSXZwDCsxiYeAyvjm8_0inawsVRCdB9Zg5zkTZXtZJZ5Cs2I1Ihdca6Q-du0IaNp6ePMEXuQNb__MxgEDLNNQTzrlIDpg64Xx_qRuRWwBlpWUNdOR2jAt8pH7jynOZpJbY3Mb3ouyPOyz-gXUWX3RPS2h8WfbZs4Y2r4XT344vZlRmI9EmxDvqp4iZCPavkOG5uks6uz2emPJbtLxF7gi6toxlkAlj_PzCmyqrcTY65hlpRj0PvzMzOawRGzE8WCtmep0MTL6bimvpEhGbZihNhdIO1tZ6P0GOTPvrzeKvAzoHv190UXKqr5_32PzYZPSI6RMed6y38R8qT39jT7eJOHiW34JYgLO53U6dWCeQDBRGQjZMc69P0HdHfHzHh0G5IM3_paYn4_P2BU5x5heeEI6gp8cvvvQV-XEGZ0dRV4IdfA9SoMB4VsWvTEFayMjeOSOJAAM-pXZG_3bEsFuaLfHSoi7_SoEgF_AmemwYlKTp4udoQpGxM03JiM6WqGM0naUCm8UbjAMMBxvEhWx6gV5qLZU_hsuRwRLMBKN_3uDjfFrxOTrSdfKoiZWhRewIGuYHLWqLV7kMmVCdnADRm1UBh4Fjszww2FfcjWGSL3Ur2c_eYbzALRAQTVUHz0wAT0DUgWvqOHcXKB0k4FSZIgw3p93jSxVuVgrO-uZJvBRiJ8YPBYbaje7WjjE8_izxgNMMVsNGwAoK1B-Jcgbm4EX3daE7FOykw7v1Pi-v3HKWPl9BeoXvLt_Qkn9afiQrqxD-hBvinAZyUFhkpm9zRuvNq3e15tkJFHjNPPLVRa_Y3AayS3u1y8txlifxNthbLznIkKm2_mfQWehb-S0rh5xqdezth4wn-5_7R8ws3_YH2pT6k1psLkLlW0gqDC8JwXI4BV7fHEY_psFe-XvyMqtm7x5Q9gHYKEAwywErPcEDDYldGtL9-wUxUocqXEH5jDPY36B9q8FjS4sSOAK42ty-whsiKx53T0FrojdTZVqGj2Si-85iSLkv-70ZjbvEjlrVxZGv4J9Goy-wI7wo3qq_iDxM3owVvtuwUs-GTv_jCcBP3tMM4REo74XmHPsX3bGNSI4VLVYRtvvfZMzKRYGF01xi-I0fjFTNwmmGHlmOX0G1Lc_Zxz0fiZAaW32CADpTXcuxqggLCbFqL8491QYwwU9vlR2M8KSVOwlo6hGodKPIviOEAetvqUNd6ErVLzmX4EGpQcgfJK_CGK7mAEezU3MsiTdX1cxrpEWa7_Tu__qZ3nd16oHMnx7Nft2Ec_0gJmD9asD4rbdvQ5PgSJ2dlQijw1WbHfTMKSUUDiC2ZAEh55eQbDn7abI-mj2BZQfrI3JsUJiUjIH6UVDXTKv4OS1qDkDwSznHY5ETSI4Jy3iZy92ucDMsos3PXWgB3NGXqNDXXuk8Q_rUoRjCH0NWRFm5XRuKGYUMl25nzbzFW5xXJXS8tUD_eB9pGz2z2eflFDEg59cl9DXl92Agboa0QOTNxWbbpXiwKtsEmxYZl_N9frabAD2S0gj4fkCUw8uV_zzwL0nu8tsBpdiNnYscZk6q8BltGA-yRMoTKukE_ngBpWOKftFyERt-OLFUNkiOlYdOwZWf7o0DjvTN5YUDU_JvecnVySSAAhsaA3zuS48Pghsk2HpejPIujXbRxwygHr-xaWWPCjUz1SMMLGrpdd6k24_JbQZy-F71hkzNKGDO-WNFjXtNNkMH5tJ53-2TSqqHjNLSVIHgzFF-fcc1zFnWpwh0WZSIQMw2XmQEnFLQFcyMYiQfHU2VrmpkqWSzUZHn_avzli7Ws58iYOdVa1ylWKmVV3YY16W6Th5tfUABWwH0tIDrmDrbtAZdbI4eo_aOl3qCD2NVf9x0CGGxU4MN40g3KLjoY1-goFx_fn-eYp-ueWZaELJCgbyyvnuCsXzOqKt1JqcQly4Lr9x2NRYsZ0RdqkgSru0f1wvQuyt0AaOXSQ3XLujOsl2sMUkFXzfTMS0Tk1_3lHzhpDu_VjOFIFVo3x0A-TW6hZNBVjebhVTqR4I9Z0LCv4zU-vOn5gs_JE-nYT7guLF3yRyar9rvaCezP6Xe9Dbs0SozGo467YoqBVSaPJLNdzbOAA0wKEUoij3mqZ2Xp1pokeRjp3tMQX-98lCn81YP1gm0fX8TOMtvfrP3TuMDhSjtDE5dirKGu41usPfNnUnp2X52Ib--xWGb-vsTgFDCQ8F6L7JNq_ahYFU66N9bz_lZoUaojyEkyTv0B6LRB5IPevBkVjA9VTxVpTIqzmW0WWPSLJe6M2zFD_hDM2kVtVYeah_1EeNyg_1OiPmJ4GHzwIY2eshCeK1Gg0PuKqVDqP4MoCW3cL5Xbo3TjBnSbMd8W2rvJQFxPzL7ArwHMj3HXC9okl6PZVHBzApXLvrM_ao4mpmjt3-YsUAfNoBTgmafZGtya8rAh823evtjzn_ZDmtKzwGMh2XRVos3Vl-tO2dA7vKCXqOoMx3zUm1TltQb_atsUxrVGPO81oSAw4gShqYX6rSz2m6uMm_tVQwiweEOO-UZ96halO0vV5hWwIHPonLToTHMF1Sn_J7yvoUbiCaAhpfC6ZxMOASGMj30rT7wXka_PKTcUrFANQ3wvVuvjUJ7OjyFjWGdiQOWDSiqgkc-vnGCkEAAV2RGmyxHuQ6QSxypAd4-1FQ9RMgFGh1h4bs9WOUP2BSRBgcAZQjYtqKTTsPZuhbWvRG8ktJ4fw7VXujDbL1tzHP0kZVGLdL_q9DwZaK8fmkndjCm8R38wgEyJ1ZpiO610J8E0G3YeTFcPDuBE6B57m4jPKDGclOaWSJRz5AGQRJD0cNj3tO5pZQqNFQAjTEumaSLcUcd6Zprc5-hBRA5KzCwrvlHV5EUUAHnw1jGUG2uxtmPOloaT7y_LUx4WkZiWhDngNeU2NBarAJu-CccX98Vs-NRJKs9e7AxLKykMjtkcqxjHrkVqcNtKwfhKPF8Jah7n7vQ6xm4em-WKlqtyw1a4JhxDovQt16_910NmkLAehVQ2QkcWuscMuJdFyUppFBr_a4ZTtKQtbxgqkuYVennZv8XAaxDbKj1mjhFbov7FMNe9BT-rn8-JHVy587qUPsGjNEM6UKyplrypCEBN01mm3JYR30tn19K0LcwQ5MMpacPHNrDwPzLq9_whm6Z6j4qARx3iL-yu7UFfvsiUB4xEyRSk9W4TLMp9CrFA2jsJ96aJyqHBYjIkv_Esy8O6aPmi-2Fdy-sf6QO6s02ethiCf17PhAEYEgzITpzbXSblN1l1N5QVYl9GWYLsDzDTJm708vmuFABzY0RaLOOaYsSkdK5_5L0xxCyvqsYelEnjKTD6aJwfHEmYIhAjpDcVmF88RYmnODVeh6p40Ii6iGMByYHksG8gUjZyqDTlxlIUftm6khKkLoGC0yqbUQfAbBozxnoNBSkmyGrYqkc92a2SgjgmtgunLTn0Bff2JZgMkrUMtPwkbHRLwqte4Wwf0QuXU3-agAIW9q9c6281aw7mBHeeqEWKfqbCxtL0lHgi6mUOSp7UnwkhynmtoVyOInCfBJx4yc387oNXCSCbLBoK_npRgPFZ-jNHeO6vlclLBFy7k4JLjYhYaZSqEF4qqPGIZk44COunpYl9E8R6rx2iXQ-AqoXqDUdlDXUfxWGFQRIs-pmhd3L4lv5GDbw4CvUYfxS3hm9sRMGF0Ue6E1XK6AQYQhlnADNM3WSBc5gVCqKM98bSrnd93GcRmIWKahqENWqb-3w-6N7-ctw22js4WxBZSjmbifnfu9aRkDwsb4Stvo6Yo4X1iVPZit-cd0SkBRR_YQUMKkCINSuMqZZv-HGjSvGALa8BeHn0KrBU-uSO8vnWZ80BHfiTq3QIhR0Wd112Z1K8mBclIKr3_JHPpwMw2B0u3IUMtOgFptQHGqBn9mX_lc7utI2j97xmhWU6T5N7nlDAKUI3M6aPQiEuH5pPuj0mxzUgp_D8XuE67NheW5Sj1yLf8AtnqNWotp9tqW2eSptV72lx8w48Ys5BCGFNtxRhXRKxM1xbeNU64F3U9xNZWDF2qavYwWnGoTP4mZ1lPcAI6QTwmgS7rxwsFmDPlLmkW57D2OsoO_Xn2WVN9vcbkhO5TLWnVG8pLSCtyG0zDa4FGZaK-pYvhKzzvso8bVFZrr1lrT-1tzNwHvnthFT3XEv0Z55TPYBbbutbjkf5GXReZqdcqOAUat05RAVGB9qVokmvxVq-GuTFwhjhHpEn1F8UFs2tWbj8SyiUIRZdIL8u5WZ9Rd3RrgLgREBIMpbkRBTQEgSd8ej_ZQP5VCmjfPSj784s9FSIswbkvN7Iw3oA6btxsNMb8S98CVLlAMWaYQqNnBQ0KaWX70lD-1gXyAS3-FYeUE4aYSo_1bYITOHXMyl4uWKqBKVqATu2Ch332aXm8-fJ2xxoisyVqKALEe-TeGXDb0h5dqxsjozcNyjPEfE1tOWKmk0i5ukydFXXNeBYAfUWsMVJWW9nBVGVl18o90SoalukWQLkqNVcWvJQucX9QMdj4wvcJ-EhdXi2OJY7JGgDkkRLwpgfqLXIjn0-_1iJ-2aZghhDrdhqHt3Dij2F6ZJaRG9JcMmbDYwjywzba-XFWl0_hj0afX4nUkMZZlcUoTGwYfM1tNwdpjEYwGLrCX8Av-fnCCCtzPFYu8wSTY7P_YtHjghzoFCsJcp2Z30Zclz_RP9T2qRFE7TEOTHwux5hxO-H3uqJLHqN0LBFt2J1Wfujf0bzjuQpxseEE-R6lvxJ9H2aJkAM1omcDEf2_VRwZAWaUh0piNRbIO8ApwxpJ_4os7ncqR7DUA6Or8q9wPYHguuKYq7KGQqkXnKz6ZwykyNVtYfYi1_ilndZ9YMyDqRrboowEpez8U5wC0LGrIpmZ_DPO72f6Wh1IQoxXQycAxDUn_3Ch8YncpvV4ZfGhBBdL_joLpu3J1LmE4N4Wk4K_cnhI9M1smwmsCL0-uDpf7ah6WPo-bECcr5jrT1sDTaf420fQhEsfm_Mb6f3x87xNc_31q22LbiawvQcxeFk8uLgT2KFOfpTpatmJioAsq42aUy1g_wbrBEDEltIp3tTbmLAbdLTnTkT4H9kdRnrdoeRARJTspg46WEP6wTiOZINdSI5TODtzSiEQBmf4-ptxCQAd_3Cxm6wFnewXKPocekS5mXzYJT3l383Brwee1HSwxeG0kotZe7-o9Qd_LIyshH-N1eZXEFHnVRSWMzTVVunohkuICm8nVQkJzVMH1UHDuIiR2Wqiumk62pJZWpNGSsWwD-TsaPKQ8J6IU0GT3CjND3FzI-xSp8YS2oyYcbE1VkoGB8LbTZ0WjmQCAbZiKZdiZ6YsGHm4vgzqxGIkhKK9p-6CCeqLjFc4dL6swGj3a6SffqNs1jWYuN3ULC5plUmbcRN71trJs6tS-Vo8tDubWlvc8kwo1MTO8aReey3huFgj2vO0GHsrQNk5Esb0lvtN3s45M1yZSamGqJQy4HUJvWrF0RvsXM6f0RVltb1zaiISd35hCNwtOqN6Q3uPESwGUC83Jek0FCnvB68Di4xH1PsXWFO5Xk0rgUUXVs6-7lY_h10l5QWd1Oi5cl2KPesXjS35RQvtBgklZqNUc7o8Z1O0qbtw0c8PNHKdylqclT9rzHtzrRRIbTwYNIZ2Q_0GO5pzRYnePwzetxWdOJarBaiea2YBrUM7fwfSnY4UaPpesr0byTDhQP8w4mV1FOX4eDuDVsf7NCiatpKUgBATKkj5S3qwNstbHS__Wga4lStFI-NSXFS1zC1PmibcsStNc3NxAq5NmwicA3QnkQRT4kYx4Pe9JuowqRyDcdVVj3TMqSGcOZaPqBWNYASZP1T1UOoyS4AJU1RqjSiXMSSXQLfvVmOTWuwT72f8Y0jaLdylQvOsKfeOt0ueH6qKDgD0BoTkX0LjH3eVHPRp1KS1wBLK4sDsFoyVoQKvwulq0NPC7QqA-bqgqY0X7qjyeKACIqaAuD6jeJfevcxjdVetWBhUB4mdQVg4kSJtIgs-Y1olyuMVQlUsGsGGQr0xengRKdpQoqdLwHabLqGz8zw80c1mx8dRy0KivnVLInD0w4hz8ZEfrzp0gch1VQDFPTVnf8IM7cyG6scotKymBsAhD4grYzY_D9kT1QzJVse4AhYNn0LzHGjnswq_CseKnrIr5fsmgMbzf7Y4tQS5-R3ApS-uPqnSM2tuDfS0OTGXOEVUZCXYgRXV28bTQRGos-_1DOfeZq-fQtOh8KH9opXcaDeq__DkNDBDCQPJv2O1MTGbeUtjjAb9mPNHm7QUtw3S47_FFIK8l-bH6r-DuuA1Xck3b7LDnpBvgcPp7WDbbEhFcjiXvKNIubzvtUPKvAsqHEXdPUVrwZvXSiCaOpLna42P6988efC3M2tFy-pSu1B--0kRQfIu8cWjuXRkpWWBAQlPl13-P09Db7sBK_vhk8TZG8XfInsFowddKh58FvVSSbfSNo5eHOyDoRKiJ0jQITjG00o4snMKL7jdQFBmOn5pqbwK__kIJtXrtJfo9k-oi-pArtxqsEnAprsbc5YFummEIB74V6jB_X75TOVoz3bKS0ziEZQh0vrjeCD_EUZ9bLSNkUcaVfxBOLrYm7cKbeLyaBYMMMF74WPUGG3ro9EWB3gWwL0LAUWHfg_kcty1c5vnfa-_U21s6bo3b4OkMpGCp0ERvPTw5vBdc5h_Hk7U3Dl8-uldtRlCL_wmfRtLQgUsdWSxvfUA_2sJ-VkCfel7iF-2r1-mbwUrAI6EeVxnfCflFEeBvuhW7jutoW7YVVAyJNqHNi5e7wPgtqhn2XrGkpptAC8JfOLD1ymsGtrfmHLNwbOt7o3Y8UigdcLqjirCjgGrRmel5RAGqDwQE4Hg-PJ0f6ZLQzn7OkFUMamrvGjeH2IcJNitfjxkQT2zygzrZy9XA65hEh_yJNqn4IUz85Ouxr-maGkxA_OB4glUd3uowIQYTtF8giEn90Yc3Le5K_cEyvrX7G_uXwe3n5ZgRkDxlvHUbi9XJyLZmNwvddReWaDpwAQcrRnk8flgLJQrCxN9kqc6c8yl1HkZ85ScsO913Z7w594c4YcpA1NoE3dQErVf9FFn4hTEHoYSvqCDzyVUFBioWXpxSv08lrRwTeOtfq31uOvvl_N7BujvFVXrQKxoukVWN2e2uXFX2neVVhzwl6ewaC23OZwYLqRKjnxas-QWoG5oE7B-5R4UlsxhMSbZF0DTtoVBPxsiQoWa2vzaCH8PntIz82sSHWBGtxYAuNQBrKRB1WDj1wwx-MgY8I2-ofda0HkvcywCkxFiD0dqGense88waUTDYDb_MFwjIxYigtwKQtYcGL25ZKclbDFJo9WuGXNHfedXpsAJBKDGT2C1XOwSTo5vdtbGhbkcRZN_MidtoLgRvpfe-7i-EN_pzn-CX10R-87_MV-BR3KxDYIrY4obQQK0F8SeJs7USSV9KJtx_Ss-XX1PwU-UogBB0CI4tGvdIhaapkHvCEpRHiGIc1Y5MM5D8TEHav50bWr_7lbLSrsexrMqRjjbEC2iLFzh9tXLhdHtZ5awQFlz6L1ZlxVdC_DjK8qftKqEXoo5fviruIz8-ImT0OTosiY4OHVuRdVNag2W4-wK8ZXVlBiXteVSOciccHkjaRi2V4FIAw4UrYWU4mJBAq43Ii1fstQ1ih3TTsMRZW4JEmTEcEyGtILkRZEulCjkMQE7w2evZ9daezI5dl0GvvUXXT_sBlo3jJOTt8ujA2HIeH_FbHWnKAvHBA04wlIr7IleHegnFk0Zlh4TEWbP_15MhQQnsgXRQH7ubcW1dta4JUKXewHOM1JkXstiTJ1f-9T8GCcEeaUUo45V9tVWky1p4k2x3aFqQLwiFHWZoWpHJI2HTvCvk3JwiO021FYhpwtelERhkrGYQGjgob30_-uCBh6DCFZmlad_3VLlkNVxCInYl5Mk1u3NtIC_U7yFjh0q-hCPXBFwuGuMNmHu6kF4w8pQRnjOVuSTZRI02T0PvpudCaE4CBynFB6yMLKKMnUu-YmSW2_PAssj9ugWhhY50dEEtbuqxxjFGKpOX3ok6kUqJCearZUO0nqYFn0U_p7J0Z91970_VB65e6yEm0zi1oUrqZyMoKguDvPe6ef94uo6nA-4UyEYBIUrnUh6F9k4otQbjS3V2b9AUvy_nKBVPSecwEuz_0cX6So-NKZmAMWrlch8or3JD6doOKUKneS68wsA10ki95UAucnm5kyknmqG-znaajttn8p_ygbVxVv6DugR-adZXZ5xdX54i-12KbyJZAKoKJPaOMRebeDkZeI_WRkemK4tNv45J1nG8CV7q0i1fOLriVcB4eY6H75Skp7qbSPWxegCFrB7kOsht5ul__RWo870Zl3EnjcjOCyDSxKr8lSHOdoxI9b3jlc4AJT-1Itf5KdXrDP8VgHb-vVY5TdZDNFMwwq9gZGFCqI2BMLcwEUnJSLR9y7lUkil9ks8R5wnmXNDjzb_vFvpURA8BS29pwe7oyP1ibxZxz2tm33m3hHmIm56tUqHo0PI8e_Y3-77GU7lLXJpM6uVOSVae2cLh77YA66fvJRMPhkKpP_zEASYjgVvCIky3k7c3wSR3CZ0qt0CoovDuQreaxafG9NLmaE6Sg1ZXNuVQrBzaLiwywSHQPqZICWar278R4-gFAPOSv_7fXP6BTH67N4yJj_0TdnA9JxFL34M0PeL8AJ6c53__s4zewKIuF3iLRvSFWimlHaKjBrJQR8UTtdQ-MC4Cybk4ssSKjE9YTm9oKL0gV8z29qx_10F_w38m7p1NukbFzcfoO_6JHWu-fcDPE5aaU0XZLzzG5OlGwWJs2cgPz892BmBi-fMl5zVrY1zTEzJBBatYp1X9I9pERQkG9hwXOHsnEUbHDlKvnan_r6FaBzADqXH0Wokymr5hS0nXY5Tav_3YIb24qGjww_73VSn-lbY_B_QiJCT3RG0m5RtQBjgQnTx7SkDcyxo_93S841WJQr2AwDaATQ9TYKqOs6Rcrur2CijtiIM1mhwWPbFLqYQvOMOTvUQ9yzIrfRu2CqLfEOfOmLEmzP5eNVhIgq2mwLErICecl3pWNTIck4yDe01gFyWSPjaaxus1v8av99X4Vr3DrByirLHfxcIsIgah9BmwtUklPeMtgTGQLG4lQEeJyOkmysisdlzJnllsFiGnzNu2BEZxk8olHp0iJdQsy-mq64FgHfkTJuqQtiuEbQcqUM5MvkN5yGU8SD7g_Dv9lKpO-kKu_6dfnqj1I3BebNPWq2ng9J6jCVZ1My7-9PVZ_i8_uNUKIMm_h3VFGqXOy9JZYkXw8p0aL6jPxXgJpws9OtPX4KZHKIQxFkZKUbYxx2p0pUEZPnJdz7DzC0ep9kCPMWNLYA1ksr3MgstlI7lo70VoKckVyDbb6wg9oHBDHL1Hui3y8AN1EhRQ59BoZu1qme8lNxndbZXG4iuf65o26CEUY99Km5b6oVO-eV5GwfVM41ikG7p0CpQ6ZxgzKupu8p37vVcd6wnZe7oGBkGT44QstFlgaoMc94-sfB3CNw4j6XFNRLKjprHAz6ivuHsk_5a-LdZ-_88BqaBOLJfRI3o5otfJ1V67l_0C8S4buig03aX-AfBB4FUerMkZrnCzc5_GM1_Im1xHok-Dh09ZNt2mu5ooL3bXZLTLJ8znRoV2dqxdBvgJpMZIhXBP9dXhGciuJJr3w7EhUK1BbZE0a7PvNz7rbjWdXM3FPH7HjeSx8gwekOgOoRlD5EwfBZv7PkHgRxKpCuyoYdsWxxoPD9rsLaflasypHWakblPUWObl0ApWEhwGg_18J_sNmpKDx_X7OgJwhmGj_7UOZvvGRPBOfn19eW4UgnNrFhbPNikfytKDuyv9g3VgbbQ6U3hMbKMV679kG1Z9ysZCO6U0cqXgUuLIzGyalt-ZdjIqaqa8BoxUvANj2WxVoXbaaDZfvyK9DdrpZmbZZM9ATcrSUqD8jwGo0LBfubxP7KkaWiVINUZW40Xr1Y185KH47W-87fTDTg4m1-K81ZGP5laPPL1WqPv683VyzNDN2az2ycKsUFdqv9_O0yxQ42cQQFjrTLknG0HygH5JHVfe_koGRDbKvFXncwPI4Dh9L2XHjVgiwtl8iA_LWdukz5QjqnIX-6h8yqOHFv9PHAcKKRoC8WHlFT3EbwKABGzpr1p8hWc7rERbT8g101zUaF63eVPC9eXRMh4HoREKNLy0CO7vV4tNE1Z5294XKLkrFDKnnnmp0POMngcmFm4M77YcOBm-8BNv9g7Uro_DhJ2Y9wJW2nO0tLp-x4zQBARSLKvfa7nc92VwK3oUiljdlglfKQI-ISTJdq0xTzpU3qHoPdYBXIm9jsN3wSn6wYhz84Vt6u6LEkZhX1Ylonsx-dlVDsLgHGG6J9hS3Zgh_mlofo0Ziqt0lbga78d2dn8LCrk7tREfi4qSFCYm-W_487caaPFdabEeGeuJZCnaO8NLcNAQ11NfmE1mr_dxk06uN5nL8DsUuj0L0rrvHj-DwMPdAUocKIBHnaGmEHE2zXjFG2liQR7NEy08G5KKSUc9WHX_8bfE4KFf6mIiXUk_FienyBnYj_IQxeOAJGBUuMBaW0WdZnO_bTshxyD4rTUoi5lnJXI7TPkEcCT09LC5-AOW0kxBixawufjcBKg1lTISR9PDBhQjg3l3IoHVaJgVOLFD3tcMenX9_saG0YRoT1q33QHai4eT7DADD8Vdx7nueBCkj5zwzE2v8Prux865CFoKZSy3Ld4IGzyTvkruzcga7e769Dmcx9Fm3NfYykAv6sl-U_vHHBNtSfzWvPxXwu6mcXBMOfRZT_r25BULnftMkW7JLRHvalQXyOqSa16ZlEql8DaqTHMIM0_LoHAvU2MyJRdfvSfoK52V3ptG7bid7VkYA4yHoWRxs7zAtdgk6WN5DxnKET7P0VHoHBRUASYdjnzFhTeXaObhXtlCnoerZgRh6K_VgXKlO-Cvx8Fx_9M-St77HCCZw3SZ8yc-lzi45jp4E578Wn9M2uFiBXVbZtA49E-fF2TuosRUXWkfyNW7nFTfF4cRnhZNbCnBOJOQy7eR6XDVzGuzhZefHF_e5IplWrkOBre9UgYIROlJwjyyLdt86KJ4txZzzc-k8cKvBl3Ur8miEGkL24BI7niCC-YXB1Bn25oil277_M1XH2oD4NwemyiUcYDyTuBehgWg45EuZwHDHltJqNzrGHKr4XleqpwjRmVobxmcub0UUd2LwPLJQmTCVApH4PD3rke_1XgUggm-ir23b_BMFtrFaWy-mcb6-xPmJcpuuKpWBSBpPQnV3tppT6WoXi4YpxEip-2B9kaBVjap-h7veLDf9bZfLBKJP3rpJsllPkaf5oBS3td2cJyK8_FuUmFFhqz_mHfnqwX1fNEz11jYFGjfjrtnBTxzaPYcHfdWX-eutfX8dwf-a6_SVG-7b70kaIm9Qp_QgCfpP-2eisLPXWzWyiqizZMxZQu5LA9xwNv-549P_1669u2f76bcvwIKkW_fU2HXMh16p_c8zU_h0-IiYPvEjULIQKhyNNyi4qbzokKB5w8AlqMDrvzRyskno7qEAyn_ZPXtAxZU-rkLGNe40dbHZ4EDnmNMq2mO3DvD8QknMPUhealnWEiIY-_dGvSWUBk_jKHu5A9h0u2aNEXSDLJRzQQLVm3pQvndbgWvih6XEmejyquUetAqf9fJJqCiYavzvefc4YfX_T2nxiN3YGwdTV8SW7oBIuy51o5lJyS3IXxF7JrwrGufl795lRiU9BrfJk532tFxXdEvSDTrwVcvkNIgmcA8hgSKeO3mPrwYE8EQhgChTZ5zKyW8hdZHDnYlsNMqbCU5o7k-r1PHgGvdiYxvE1DZHCVqXn3LV22elA7CLuGvEAlmwar9eVHcYGyZNfuyU_nh4FuEKXmCIRMXGrLq2c8t8ve2ATXV42PXXdpfxu50JQHNAuz-loEiLbCxfKLFI0Q5JQ-jHjnqLK0jy7MEjzcb-8fAk4DOdEpT4f9MYFEoNbciYd989ax4cIkBSudgWQsSFT4g677FeUThEywspqantnDzalPCHd_CGRyPs7HejiRFlkZPDUQmRH4yXG_LHxvm5vt05chWeAufSlPYbAP0MFZFEOKfAvtPjou5cBLKrIbwRsbfscWpxsoYtKMZohcgeYXDKGS51GVXPxawx-YUDwWef3uICvss_eMMOg89YMHAj8H8S-H6zS6t0wvRuUVDl43MKwocquz-N4cUjIOphy118YhGv2cVOqLoirvAMsILC-qeWsajBTMH-OEMsvkvwkOPtsTLKqS6-xLdGxJgymSeRITnGynufIph1G4r5Anl2Cbpq9jzsVoDBlm9poIzbQDNUniovbMjNlc5hBJxihl764ed6kWuxTpN0GByQwK7IQ58Mm61Zm-ecz1c_t_jmUwQiB4k3DCPAsQ0n-PcYZh6Ahl0asoisBy-Ye8WTz6ShmqfEIIFtI8L55mDxuuQLk79vrD93sWZDhgVORnPblH9uc0Ngsb-8s8tP3wH7z0ftmUEui8HpK0cJ-03JRs0DWxz8fJW5Bu14O8Qr3TPFH02V5kJg7iI4Zyt8t31bL_zHg8hYRT7IjU0a5GBLOYEBGq7CwoJD1sN6Z55xdAfgna5POVXZ1jRkDMeVdIWnBWC4tQ4L96B2cus6MwQfl4RKaYCKdanFYqcXgVx38pJ8C8NxtZfJnEIcibrtHFigHAGoi_dYvWQB02YhG9s5-2CQvEcZvzdD0ojjhcM5_5h7YEX7zDM5yaZcTOiiRKxJjSVht4JxgCazUHPdKhLfxz_nr4_kqi5XBMg2SBj1gelpOHjjCxgWSdE0zOP5i_eUX2JwZOz3IsAK0E84P2RVPWRwxBzh6-qPUsMvkQJKa8KTrFU_GoN1g4tbNh81ZF48NQoMv9ohDbKjJPMHGfZsBXCDG8ulrjYnD2rFIsWZc0fMks2ARzjUMBysN4UFKVxNfcrKRMFQn16bVCgXh9NyUyKfWGIyQvoCVF3zaRvx2WfGfkghBPRRRCZVGloF5w7sZSJCe4g-0iASepGu9GpqkrzSXTmZjYTyc0mBB1RLrrfQTYUkVjuKfCbldRomQkdyrBU6BTJF-g6My2cKMtxzQ6rL7EiH2saU0GcXqRhISmGSBeKxQ7GVw7mnCQKBY1jg9mENhCKwLEPk-1moGl0GngYj_IBnzssdi81hg5Ka7ro15gGkOZy2vRf52NEdpsf87EEt4-9Du1Yi5bnOWJKQoh-LCP_Ek8v1YjpTNQt1kFvWEWNxLjoOuD7vDiRR_YouhkUGvvjW1s_VQrfRJU3U-bxwGkgHHL3Mkul8mG8amTOs1fXK01NIJmq4ePPq6rsmT0wiB_0cJHEmO4DiE-_rToSxcHLap8GOp1XH5ORYpiDZPPzOSiev-OKZGyuXj72-UNwKJbW3_FuLAvFlznUpAWlmtGM05WBKfEx6ByR26VY7fu1cZUSUJeMx9FpCbd8qNF7oaZEjZ2s3-pQ98P20Q4z3fmwWpUBN5f1C2kLcQoee_LFmTFac8-CXLPTvsscK5Drk-yWWTBLyNMR6TgBFx-XFjGOik_YJvFP_9hPNpk89fygrrqso_ZX9oxIUy3_SU7Eit1KdJ3T8sP-Ic66uM0u937MsEKFhRi_PPiKG4G3zBP99fCV_dIHAoTUUYssZ6ta6ZfBlvBrZMc94tlB4iQHIDk_hj2YznsRywfra3XuFXZlM94fINr_MOELtPIpw4V8Ms1F2LFHBfwHLV0T3x-wpfsDEEhUxfmrO4VNijDPhNwneHDOMIQHBZS_z7Nh21jx2ogqLh3pU-KEEiDhHNsgKu_y0C4lpei94yo47dl58RSiNRFcDJ_bsWK4LNIlkEaVVCDrP_1xTHuzsvk4Ly8ke5Jf23GA6Dw5gBs8ZCSUMVHP5-uzcWPSawncqq_sYWNy70KRajGVC6KplqgSLVdsQuqYsQhVzpii1YJMLF77zUAusjWsUUSI4ztD2IZBvIubQ7jGdv7fQOA6LgEvmWQp6GNZSizfQ1yeSX8rt2czIUZFwtbD7sa3RHRgDZEkxHTUo801-x_DMFCVKlGPA9Zv4eG_5BHANQXVN5Mp-56qS8tWQCHBt8nsMJksjxbAdvV3jei3SEFtvbRZmWM3DJe15Yh0n-oISrVsFXfBVqNlkbXJhfD1vvyrOvdMGGFq6yp8EH-zLg6LjV5LwMCltnNEBo2ws0-R0XQa53igY0NaXVsM4iLjdSZxRaIobnwX3uueOVcSIzF2RsmIm8hKmy-1LwNWy7aajoXwNCQDttNYj7lNbWUgGh_FKmj_XwhOiJ0dmeMRR6rrxHeiQ3Kb5wau8ol5Xw42lQKMSClwawHD03CjGLtRIRJ1YfSjqozf-_AUYP-_Z2lgHIfwD4ATDeek2eUfiqwYCn0K2RT2JcmNqGx9D2fnDSJZzl5NsdErp13xoIdodYJp4XZ4IDK8By4vxO4Nfe_xjQ8Hm3OP4b7YwV1BMhBaquxT0Kj1LC_lyfIscwWBBnsk2g3E10WtzegqOCKHMnRsXExmV1aDxJA11Fq_jaxmpK1kPQNFY2sPyAnr2vCUa2FUtoHrqkrYHDuLWtmCOYeRk5Bb7ZJzgMz8l_pxkKLDtyw0fUFQvAI7KDiYShoheb75wG0YwiwzsFb7JbOkIXxyi_ix2vJf-0PqeojnhRsKFohHxPrP1tx-je95YZ3DhbcIFH5S9oX_rshuXtKBQe86X_d0CJOedMBFdyX0oV5eAzcaXHCl7IbEe6reiygxPvxlWeD9yViTCmNXW2SOerNEnMbhAFMChtMPIxI5u1jAojR1sPqUW5gmfvk4wB-i4mHuECTUWtMzsARDixTiTuhQgeRnZXUNF2Qje9P2qrEQzDzwA939ZvoipTyyrYU9hxChuQf0VwPrYNC-cEwkQJ3_lh5pN8R-iByPWfO7ZoLbAZx0hLrEbD2YdRi9uZFjQVTEBVEo8MxKrS32peHNPQShhYfsEsyu7NSuNOqu4Uk7q_lEQ7rpIRj8CEL12KQfn3HcdWb72FAedY-0HyUMwwa1fZRwORHtPb6PvSVExQjnbEMump8IBb_5w5Y2j19SyJlKq3iLmG5Gd1kY9ek29MUqRD54cWRTjs9MpVc_wFcsogNy3CnVQTR68SQzjQR_f5sQzWXqQLFewCDCTWxiSwCzW7Dw7ufXGYfbtLHsFN9waW7V0GFvx_Gm-Yva8BbBTgzF9amqPsIFGWw-GZ44LxTJ9hQn92wfhBNY7UDtXN-LpfYokrF-RQVPpvqwg5_P5V75V_GeSncqpn4Og74qhQqWVPaxeGL7ffY-2owIh0QIKcDbX97JY1uZXEwyzYvIOTq_fSmAeVrgD6abZz7Pd75JEUaQQBV__BV_sKF1wqpyrBXw7H4zIfMNdr0iVaMOqVU6oIX1FGdZf8aKecZ5XtDJh_-9AJIM5fb3gvlEDzPMLUqaNPcDHiEda9FowAporUFrOdub35NMAww2VdsfzOyHc6oBd83IHlIlsoXV8dwwmIrKGsYaSYV99X2B5VBnDDbLVF6L37cPvXh9fsll494ojGZ9eMaKVZCRFV4KQGJrcbRRjuhCb-mpHUjbtGOnpoeIYzIrOPqGFgTxjuW2oYv5lC8iicYhhhqfPMgy4Teu99sERFc4HRChVX1jVjroVvjFs1tUXrggNgi3djfTV8egtWNyGo0a43jR4hr49ZzoTF3LN4o7QEe95Dlc82fJJTOkDFVksaylcGA_It5h_HvPC366-BSeJe8yqwZ3yRImLakHOuOyS1Ou_WPUJ3Bi6CbTF3rHEPJ8c_aGg6XPhk9R8duaub3_7cjl_kNpTN3MX1Hr4k87TRcJT7DRy7a3bmjVTJINcoevkBHcOxC4IhglplJV4F0tX0moaNHm-RnaMbEdahfUFNQfLsH3GyIfjG_exsRAUHN15LSb3pb7L8SnXsqBXjLi3TcCuiHE_xJUhh2XfD2OE7VJH4vxuhSG-aqewRl9Wm_9yrKDWP6co2nmLKMy7_KAD9SwqP7pU8ctGtrNkuHW--A8m0_-CQRuR9N7_wF4x-kSJxi47nJYegUD7Tru6C1i-IB2d9z5gHE62gaYS80aDsAnGFbHl0W7e8tY_sntoFEeGkMc2sG4Ved8bakq4LM99CIsT18n9cK_9YlstIbDgItb1Hmf2yFUacrzUtcH_LWWl0kKre0Tw4pTSs-yzF0HZ6Ej0cwplvLFfZV2HTNfB61oEDyEAdPrJHBAU8JvW8J8ipFqBABVdLqfjpq_IGg7sNCm7y9aElRONsRYPfw2H6ge1fgClksDotqJ-9Yy7Llkd6eZzB8-RvROAQYgSxvFv_1VoKljRDcDW3OBDVLl3VHNJNuYTh59PB6Q6pU3ZrLVAZ4JRFT2R1LV82f7VQz-RtVfdrFBxy94uQ7B4KA-ZhTgFYSsGblPwrEKXjLA8-Nc_K669fbcW8NsehV7pDRUFntsNQIJHSnoLTPagPgj-JrGfRftBO-6SNLV6lZIFftj8Y203BiNz5GvGgDpyu-mHjbh56-6Owv1dIDDN7PeUXPv341Dhzc0-IoourrX13Janq9g-cLAzqtpxn7yjlKkVkL5AFMFlnawW1j6kybcX_qJyUxQQowaKJqsNcwb91pRw7kD_X8XCRPMAHfKM8Pb7MQEegtAuF5Me1L0-RyhIFC_f-kNN6w21IrLN8o991K-0FhR2J9MPZD_i_-yFTOV5dg93nqVLGNYfwEH7adCpez03XqhjWcoyg-j2DkVzwT1Oud7mzcudZi3Qdj64uvZUbm26Mj_uPdy1Uaa73oTA1TH-piztYfpYwRAQXrPYTy0z-ljwKMzql80lYNwNrqE8ODP5gRSbjtNsJ2oCFmTadGdYtCy__fJOi_8TmY7VaCpM1K9dh4O5n3JquoK7v5qYamwFqmlvDi3vLJjl0H7_-DGjMzhLhlrjY-102oHxCURgTo-SEtZrTgLN-gJpJWJK-WyXfqjjCl_rTKhpBCJCmvgTvv1825gbtJKiCMS1TyaJ512RCPkU4iq1WDr-pnbfcwbk6tCQm1CJHuw4E_q0a-rwdvqTNZYknZPitV7zy8sNCjNMEGvNsrXGvtQpR5QHrQufKvDyJmd3WWS0sJndHUt1eHZ6nSaG4pZX4pB3H0uG3rtY0_HmlUkyem2UKJDD8mR-evTQPXsLblsQvP8rdYn7jAgDZV4PxWNk84q2WLPDFR9eH36aN-TlzvWSHppz5wLjKaF3nhv-W0NO_fEbfzIIOLyH-1v4x5Fw8RheBceEE6EdQhB0bNfHQOVEC2omWbwUYqAjUlL7IsMOZ5gkY2S5Hf2Lw-Sw4WhPjzQ8a4QqIsX-Hc2pBIQpfy1lIx9hNfW6vpdkhSD8Xprb6KTSFVXbku0TJagTPKyZRXKJXxKHy5SRY1l5jHUml0OVthI16g7t6TH5nspew-o2SnvfhsTkbD9sM4xWcji-xCw82Mg6o3_L1RGaM9pHUeuyyY5hjAyvI3ML4AOqK30bc7XV7u82cWqdmXXZG7ImTiTtDh3gNM7Ubmw7LKR-4QBn0I1JzXYUN4S2_tSZje9FMlMwfUlYun0SYFo-B5qbVXoLK_GoY96SnDUisqtVy9ZyXhE3CLs1wjbkZZ4lEMJtTvBQ136XRLb-DHsrzVbPQa2VCgLZtrg-dJxbk0b8Pb5TOiV6sTb417zxoYylhdn3SJZDRMobQQYDoM0cbKjUpNlakxO1C_xkCkDwbFw0zHmjmvsHD785cwqnNpOPkjmXjD8zDl3rU7VoLSGcShOVSzZxNUKDaKHQRCcQBj8l-KBazXetsbWUZlsnz-S1EpM4Mrmo8CRJ2fLUJv1xAHVgEZGqpj5FBPQgzVV5z0Vqr9PupoCpGdGIyYvwvT9fxw_HbvdnXPf6IitKa8GNGYQjn7Pb-98FfbzORS5me5_p15PYABVCDZDbj5aVp1Ubt9JbIN7fy0rIQyFpRW3HCHdGCUuurumeOykJFHmxdnWskJEJ1bnFzVDLS9EYD1f9RnErJapypXViQjIa_z61X28ULZMlku-VtFdyrUwWJd7FpHJiUNKIHZYT_JOQzWrASSqDm42wt7kY-KItGcpEHvN7pb7fT15ghpZEeZFWOGuTAzL2aNy-8vh0x-42qiCRCZaFM9IJiK_wlZpjc1ck2GX6fLTTZ_57fZjK5gzJOXPUZRtOjVWBCy9EkjNYckUZ6QqhnaPfEdI7N38pn1VEho21keySZsGweHRwtgf4-xq2027XOfvVZhMieqWJFF3k_uSIdA5jcAWrRiGrQk3EDdzuqnU7OeO4sEskVYuvQjWTkd-tFt3y70giNM6byVoYQX1qrGfeKVMlMB8QsrVcJyc6Y8bEDkZs_FNlhzNYCXW1oHbm_md-1ebGvcSIx-4aJ6iCFOyGnQwGdnYSrSkvMuXNHPtBCHGoz2Z2Fjp4g2eLmt32jku-h8IAyMd0uEelu6XlH74gwffV2IUpxuPc3DnSSLs4ljyeKuio01aSTEidPNwj2qUwZ61z0cjt8z0VBMmvggmyXwhE0aBMAYoSw6A_aI9E6GFwpiZv-waSaX6pvcCcuSKdDEQHez3Prd-xXW_9kbQsrQla_VJmA6WZ8U4FePPDQCNvUDcq4NseNgp8WfaXdnckYbsMvoI1n03JHZZBg3jMV6KSer95LoDkJRaaUqqdlMENoybg555qX3BVkq44Cuf6A9RUAabjNw3n4qA9KHtvXrc82bgdjoyrRZOLyaVH91RKmjxjm3-gl0xY8FiAljd49sbeTuxjZHMKEGu7bkLzg7-GPfB3-cY5z2VK44iIy_FE3GNmDJ7hb3J-bCT8GQyMPCl9YyX2jKx363AO3KItTh29Uw55hJ-dyTO8Bnr3zhDgM11ncCEidhxcFGQr-U-MsGevfBWMapy3ieFFgruxLX94fdkRZfe06JbWMh21L-3g_qBIbM8VB65Rlq2k9KhRqMK2g6xldF_GPobpt_PuA-saIJLF88aQloKlw8qJXR2mXGWXltu3oWnO25TzldXoPAtC9ksdLsfZxKW18nEoeAABDht29f7A1eqw8tiF2qGWxGCYSiABEQB2P8YywXn_QGDtA12hnJlSsqmdxOEHUyw7KU4JmcI7IhdwWfmyjfOfB-t4yi4a1B85brcTot-z6Uof_SQhFNBqJyt3sP7Y-6yPorBXqGt5svwY8bUdfOcxRypcvSBUbcZwWuJNpAIl1IgIQ8xDJXy_S1zivgHJdCVDghWaQ1KPhvx-SP99UqICiRCkFscsQXp1ko9CSMNZ_COJcv3sTe6JUBy-FRM6ebe2homz6NgEqxPJgw4vjYZ4ja_7FCaU-HJuYWq3rJkA16vbEbmZD62gRruims1K3K-fWOWZ5Cut80RZkVfRR4VEwyaJeujwDB9pn3oeVmKZimv3UfVOGdgeJX-6wyx1g2PU4bDHoGHUn7hgu5DgZTehLYNjXxz-tlocZSAHEbtmeDU0RUBfu6yNCN2CnaRtDzp1SMgMupquR3EgnVh45tIS2ccdY0I5sJrw0tgDjAi7qYsW6bKTXQTLiyJfNOiZoi-j1hpOly4xOJEDPKYPsADnetgc77nsG12MkNb4JKHrE9pzRzz40-O_mkqt5FrQ6GoKABgcw8ur3x9m6tsYTrgN5tLB4iWMFPbwQLC1nHeZCUdFW8Z3ih4seyouX6knAwJpU45sNTbQkhFGwSYikdDCu9m_J-B8_QtBpkB4Jkl808VwKXWaanoHSL93nyWgp4DQlRADfl8XE7Vi3Of0PBGm1kS3XMP3n3XFmQdBxQ9gbXpJ3EKBOoagY4D_Akc0-IRdOJOBIDXZ2qx1t36slfHFdAbJ7dG2cB2OSboBY8vbT-BkuxzmLUQ6vleCHqTCp7FIzdZOGPJzE6CTQvCP4qf7C7vtYJPSDm39c19ERxonqdRdIGyGFtQ8U0fFlavm768lPFNU5ab6Tf11ZPOKDGerEhbGf2qF0v4ky_fwswC6ORpNAObgjyvu3PqlqWY-bhySwWcWT8x96PpvTbE9yu19Cs_JYvT8HGHS6mpWJFiH56b7ScDBxvZiLuB6jfplll7c5kZ-4q6dTq3GpgrNgPHy-cFWnPu-ayynY_cCbI4-vfq5UtCAmym_7BKHQU2VfItIX338QLIdQMbHvsqC-OJszFD9Mf45S3pyEw8laxXkpWH-_VBiRg7319ubMmVn-FAwCAXw-NqFRoliHH1M4NxnqlOSNalZ1OFv3N3ITyenWaVzJxoC9rAvms7vaNDhoSPh5wd9ACjJwdYXxcF_gC_5KHMf2Onl8oE2cp0aAn9XL0l9gXk5j3YSwxOCCG7r25XlfDozE8u17nQfvTl226J0gBORUJ0Cjt4XpeWnwGLyiDxZGhoZ1zoQYjVhKIu4iDA129ppYZ9r3forElmpo2ZhlsYmRV3rw-Tc2ey2JF700qch6-h9tgGJ6zA--cFkRvxsyX65bFNqoAHYAjsRIpVGJzRYMn4CB0sF5DGcnVcBwfTWVzTdnKKztcpFMux6Tb0V-DYKFgovQknQUkSgwfopSG8tZnDwTiqfkEOo5UH6lvX14z90SZ_l3F3Z2SfNmtZvmnCAWQsB8OnKc4y9S3YybUAGTr2T5WzKKcB2tZ4vqUm3Yc3s7ZD1DAHGvMu63Pz1k_JLtna7BCdtIUgXbKZhzZlk0DJzhhvxOvObXluqqxEYXF4bO12jYzpdZu9sFz32UbiCzziKp3pr2BuIxyYAOBQ7El-rR8TmKujwVBIu3PmaucZd-ZdUG3tzHoui3igtB7Kbj1tlSGha01NndskgeqAY261Lrd8lGBCG5o3w8_QP8X_sV9C5FqUTlv4KVBYhOpV4Bmn4BvzSjIIXqvppT2uGOeosX5_Hw-eg-_GPS0Ai1vJ8MiJp6khRaR_4jO3CLIdDJ2kgxxM6v4f4A_PBE4haLPtBGfOf_HApR8U23pvJICO6erpJeGqf6hPdXyuA8X0J3mzWkstSfvui7JbIo9s6N_fExauPDb775CmR5_7psRHDX67dnHQJ7okipgo23f025ysYaliWZ0LxyFUElxzZjO5eUZYVd5HN8AeUjsTrmUAJx-eek3vF4wMNSaNwVm0DY1Kf5KPB-wSbZ4zmps_WKU7_OVgro4-CkD3S3CefnMpe_wl0S4rncAXPzVe5hfgu5DvhBaZxskmOuR1Qljy9Ama_JE87wBKHeG3VcraH0qDVeCfdC4raBA2HiefkVm6SyjM8Gffn7yhTor1m06UcvM3BxZ_lLYirTFRIam5XRTkYbwue6LjTP9_0GBzeO7R87ivtV86-A5CiMP6Wb_fA5BPTseC3VpaQGgSCae0fAW6wOG9dijgn4odRRY3u7uvb3Rq1Zdz4x_7bffc5KvQPtQN3SEbALB4wRlAQ0cmiOuBN-pc_-yEZ1bwIp7OQRaFeeOKpVtaLjjkC3R1-Uykt3qWQBuqtxRz8j4Bth_dHNgnX6XNiqZTol1dJpxLDDrJkY092hqXsuVmDEmQNOTywm_0U2Y3yO_IPlQTJcC05--lQa_9jWSsJO7VGyPPKQoMb710JNa0zyM0EQuRk1-to5UMtUx6PtaLirApBOlu7JnowhnvnTQoB1ZSxPBcv_7cbQYBDIJodxSlSHiFPx6AlpfTyiGF1OJ0vZW6e6f0dNLaUuYcldVyCbTZlzik9uuNm1w1EPjfmdMt8asw2kdrP5CJ47p5s82L4DZAdCnBk2fKx-zRgh4HUnmPM9rKQfqFk4jso9p387X805gYUBmbsH1E88twtKfs_6-fC7mrO-coihsPiZA1qvC92YR8eSKyKhDssVQiE85mmApu5p0eZGXl5WoL9bUEb3U-3OtOCF6BitqLXZgrYnrzwy3-bv0myr_YhD-nT3o_x31s6z2BLsJkzN1PPGY7hUqnoxUpGx9dx1ikoNaHjl8xEqWsn8HMSgB86zCc-IClMbusLFBmWUjH3OOvNODGkjU8efkHTPiwEqhmNnrkrwIQUHYSEmydVA0A5le9G20n6579jr0K3sdOOlckQWXlWHu6WmswWyTeKerwaJ0XozSqGTBI4GZ_iUJqDNeLp2ClYdWLBcCfeZZ84wfbMW19giSurKam5ehF8ELEIvWzYw-EBPavukaATGHqfAq5w3FDm7TDYgxm1dPLKffVaLQUsfPgXD1PMXX6OsOWpzCaXZinccjf9ujPVAdgpR_pRioQe3ku1d2IckiaaUvhVN0nl-SR8ZsRRaSJ3Ob4Z6Rg3_m_cMkkGATBtbMUnQol7wu10cnv0U7-5GxVn6aJ5uvDgOWkYb2oO6QW0V2198Zt_jdJEqm7cxL3Q20DJqZip-_hNBpB7XuculpZ51YZtNUnVgjwpjPn5JOfZMHvL9Dy__YKGiFrBhijNHH4LKgpHuZ4_u3CFjquYicFy0dzICd5iIaMSPzGK6ol1zauemYrPZm1q7GnCn7YLxa-8rcpd-3Ch8OyAlEdqlRO4ZAdydjagOVUuH2Kxc4MInFdimIpJwvIxk2L0Vgkng8VY_T2dCDdAIRKWnOhL53yUufSqnLgr-_Yl1440aW_uX02h8s1n2WgvYhb1VadKmbkFQEpQl-7XldEnh44ZjBevYYMOU5AFNNn_HiBSz7EOpVv2V5ZYcFPolX2G83Ia7fo_VCvyorcpUQJwHZJx7fZ3_9qtnDzlMFGxM2SqHhdxtMB3fd714k__wv1aniFTFtilneZ18ovSx6dwJZQo6BP46rwv1r6V4UJwMB10ZHuaMxNvWJ5LORzpH-FAIc-lnlA1qgd3UNP2rYB9Z9VtLyZdz900OxRA7NydIYgEMJN0SVEwREEYAdfJx5qBFzW4rwXJKErH5piwk0nkRm1Xvh4gFDZQUbbAKY_m5FctYyEf4r4T_1lvGA4S-PqG2AonWSI3xTvtxWTldQK7Im10JCd4eQ83JfBVALURnxWegH6v3uedXvoM4HwDsg_XvhiwMdG50Mn5QkKd0EbVEOwfwiyP1ngwwuuAK9P2uibp-fm7CzT3qPbb3uBh2XGYl8e_wXi-4N6gJzvAQLnOjU878xrI5WgkY4qtgIiZbfS3TeDVr4eFER_WCG0AHT-sBR6SPgW6rHoxsEc1TxmWE9p-a___Kd_lQJyVd3cDkPXO4nGOC5vaqC5SrQpuedkxLXMt-6icNoipsGXrXDao5xgjSNHoCaKOZWnQRwOftuReMYqGlhfRhVKcdzCSepruSHsNdJZglTdkU79ej6QPxw08gSBDJQRXXWlgZ8XcYBHjxzdz0rOj4Eg4Im-33l7PVuRLxQO770fWpHkr2kYz6BoXc2bwWrlhpUPOvWKCdTr_kaB1EvaDmrMYsWibhutB998_SMsOUNCIL6-O4lllTUf8WDIArff_ta10qP5ER2FfkY1c0dRp9zJ9NLvUTmZB0YKz4cec3ir9G1meAm4WL2h2M-k4aKelphIhIAlDT4LMHqzAK2wIyHk4EP2qptTM6ES1q44RSNpZBoBzXdHUj678niBdhp7mwK8jDftKljVD-CxwS2Ec6uzG39ERu80lifO4LEj8oIh_iHOi-gVYP9LpVbLZ_NZ66yVAectNahRapnvZGOo2_LAfUjjWO6HJyhGDlTUTMHNNBXO3nR1cZUVZSldm6haeeEFuyS5nuo1hkZ8wU-zSNuA3Sv24_XXgGumy7zG4toD4PLmOJOZBMQEGqLATgGhThsKovAfMjxUy1vRSVYl6aePL2tHpgkKpzwskvWa38fn52Tl65rkO89XsXuBysqN1nBAN-poVAkJ9FWTmnOkUT3_KCtTjLHsX3Y4bip55RRBKUZ4S4AdcLrX-2J3zVL0VEwydHkiSQQIgxU8potiI5wt3UqZRht9UWS9JU3OSkE8p5P3gOIFacS03QJ2i90CA0zlqp8T_p8YWaUybe3ZDNIAN8iEh4jGZ6LpDR1d_ld7F_E9QSrIRvKjBk_1F9ZJzJyDenhBgG4TqHUAd387sDr0MLsq5edwgGgQxLXd6m5Fq08vY3gW-ObtGLoMKWGcSyZJZzbmJJw5bc3eq4ZJGHinisj-G_GwUbTLiXefXScCUVOyTY7QZw1reQX7JWGiETccjTP4h593EvQYMw5AdQ9JInwSuwh5GFTVhZdHYViHKnj7Y-4tH0M9SOPSUOg9voxkOmbjV0mH8UlJAzfI9SsEzXdj35FZgU_ApeBU2Oe8RpDOFTET_VjMKz07QHcZBBGA_JPR0jI76weLERTA9BQaO6mC7RO0JtmnJZoHVyl-RYk9aUc_TP3ImPUMO6Wikpeagc37fwFxPnCY7XutYw8gIVzCYfSyHztCs9Qm47-EJUqCh9rCvUsYzSNWpAc096q1uyEWfnze8I7dy5DUv9Lp1QXk5quajA022he7Sx4yBBLfmiyfjrKakVMNpD5Xx2sdr8w7G1pR9cgB4tMz3BLYhyMDjt1eZ1NfSqtLU1Q_ekR_61sUVKONHGh5nrR_3ymj5lNrzPq7uP9tkSXFfZgCeTF3dEtxhQeBwMyayxVhujfbwoGP2oAgLuZIw7_0Ybcb9A-nAT-DhEsZ-bxuvg7CplwpzsC2KbFUkA7TwlCWmTVEHMUEEt4ONbj1a8RW-Kjs9H2pcy6hADGDgRd0hhyi832hZC3t6G48Fr_eve39oG2YtyKBlJEEZYO3Eao5F3iXBCI7Eb1w4GZSaJ3YRVmBRi1YCa1O2yzM6Hid40Bx_U5qnpTaPONNcBkKepmXzCwQs6h7POHv8P4EZYq5WbXZBl83yeXPkDQHHkftLOQ5bwArewcBBnrDkCuAYLx4PQlBXIuiAumQ2YxMvYtHWIi3ydhxHuxvjzgQyp23OL8e8M_8V6FBbVZ_b21lH0DAUZ1yV08lZMCZcUuotHOQgPCEkOin7oVdX8-lYgm6C_unWKACUkd-46F5ERQbudGoPMTja_GskbhZgRtsNOEkb6YIrmO1Ile6d5TufY7D428moGS288Kv3kQHtdYDgE9qXYUvbjJaHh0JbthlgFuohwDSP0ODdykCtWqvU8KoAz8K-6QnbjvS8oP5cmFYE0A_MJ9_Ssc4CtvzI94VN-w0EtGSGohMFUzdxFdmPzFfVgjCHWdkXtFErRE7Cjb7f61eA_fkrI1Auq3G9B3biK5KWqv-bJ3i4wePa51Xv3jY_rOrU1ZA2eOMLnbwx7_6D9LunftNliWgQ5A29mOakwU4qibTo4qQRKwjY8NrVFWcp_s4PuezrzM1q5mEyF4TTEjDK-L8vqfvl4FIKtvHiSXEa5BhqS9NDiUVv4R7eXLjoBzR0-ZXtZhF73nsVUuObKCtB7ZmgCBUpTPYofnHSvTCki3-0WVA0YU1UUu4zU2vCdocsXFos8zRcEpctmvshmmpssD74cq-oyczSI3HqJtWA6HT8r5XwAbk3L3lITUQWlgdjOGzB6QcI1n2XS0R9SswH3vSWdri7IXL-7cipG4ndxOQT9CzVkLiIlzeX035BJGELyeZhvclMwFn7zHIkQf70lOEJqAZtdHYJhU7-6-NCbji3XCJvCRp65smbPoqkInKLKqsC1ZTLh3L3-m6uw1lUPdfphZp9UFz4oj4xh7mn_0BBNHthl4Vuzw_dJNLxv3rLcoioJ1shBK6ce9xfU5yzXayndeQOPcD6jkTc8pLzUyTjRYe8FNnKrkYp_Q2eaj3U7i2F1RejshG_8pZLEy_-4f2BlQGXIJrY9eQHwXp5syy11tSnneLOdwkPjY-OXdGX9lclIjp8qxNJP9gkK2iecH5vsGQF5N_t4hVH2RgDhpH_tYU2rAtObbNXR3p0Xwo6mOdUpSanAHwWwYlbSa_L4755571h7gq-MPW0U2AbujLpNshtOIQTBp2Aqn1ntY-mnznR6Grxmh6LuDUnSWEC4Gz--WB-6YZ_oaWe9aCZYCq1kvoUThuj9vOuBz66kwb7kxStW_9tsuVlVK2EMZdVHlBiIx-uXJH61b9rJ21FtAObZEThdsV7VgTraEPSakycDy08Kv8FLIm3NMGlwAWolauDrW0nO_tY2thVAnF0loJZqMyONav_MvL28GFDRdkTUV5WfFYISMfVAxTWOzJb7rx49HLLSfDrqJYDTLyklT_2VduXQCXXeQjTffNp9m5XeQuzA7Hsv2uGC9a8FKgtpvTjcb0qweoNB5gXtkPi_fPwXOn5DXwxNijpB-_pONnDmyjKE2vu6eMYf1NuMJ_cKZjqvccbmMs1wv4oS0UyoQCT1KzPxV3coa95UvdOS_8_mZK6cTl1te3VTo3PP9YJW1qY5WGHaCOiimILpjIoUYU7NYpFouyci9EbUPrLY4f855j3q4hmhmRU2JKD0K6IqReoRpACZMOjRebK_pI679iNSxGFO-3GA_6UDaTVrVH3K2BWwU_biu1l5One2UlMEfL0dFGORlsUL8gd-vogbU6F-SXyrngIXYE7bXAiiTeMUi9rhH8OI9-DwFrC0Jw38QOkFgoXkB-1yO3rDQWti2bZCwUapyDkxMtXE_7s9eJpf39d1eUsY8GYfriyZX5yDQj89z3hbQKz-Ds1Wg4AoBLxz9467z1BOO2hxXDaKv6heslEEUoOZlMwnPq17iSB8Z4U_DL6aepyP_SrdEBjIA0MaQpWtfQbJX3mJWSSNprj8LYj2loZfSmOJtMldj-DEX1v7k-IgJHrka7q1xX3rdmayziIdiNUi7okpZCH6LWDlFWfNepJZCdtFv65u9hU5S2pb_vDSr2OQSaAGU4JccgyZNjZ-jbWXpiVHf3CiIuoAlgCGzoxJuYvA0YS6tJ8DGbQ2qtCZIwG3uqlmVDy--QYnsOmq90f2LRxApT9_-Msz5tuhbBwcs2o4_rxWxh4xL5lkCuLQPqB8XrOjRVwaXfXxreeebi7IDbZWb4PI3jsVMgLwGYqGiBN8OndhEdIv8xZdPBHEhfi-2Txr4ErEdad4OvUvrD9FKWgXToA50h3IpInoQrXEDWHfP2gkhUHcuYarly1sv8W3Lb9IkGiGjgkftkpwMBpoTBw0YoXQww-8vQQnIxwKL2-ndkkCN9tqiGnctxDsAB9WhKMlJipsJQDLuCaLGuywn4XMBKlTBVIdXMTfyN0fpaxR1Ty3aIcBE_bJkNqr7GfumDstUWwlXaMh7FujQkZe7Zh623sLn72bf1qjIYyR_J3SdcXbestDYCyqmvIm5zV7cq7ny0nVyF7uA3RCAjqhZ5P9AWge8PARxU9EKgqSqJnjlaAUvTz2cYds8q34Rhv2Sz0vx6kk0zAx7N498G-hQ5CyKhQZ2z2s03Pd9745s3Cw-CYJ0pj42nfqBCeQMN9cg61YwXa1itl5zQsSoA3dRL-F9B4oDnITjyKLxCAVZj5wXDDzevZmuOVZL6CJZeR-rRB4Zu8nuB3rgVDZ7_7x2N6I_ZsO9djXhTyRa_89ooe-fPjK-6oDYXEH9jrnkjcENYFBn_5oUK0yA16nJfpLBkb4yA-fd5McuW88zDkhkmWNV_pdBlQh9GhRub25NoNOnDVXvv_R1h0NbwN9GoBRj4sp5yDj8c9M4NCZjo5hy8_d2uCSYL1enem56s4i2ONSedOP0vSZIA3ycPX4Ecc39Pr-W58DyQaU3Km88RlGYqgR2wefAub1AXFpZGwVLxETmhf2a5ViokBegWn2cW02vHSooFf_m38gGcxwOEJzuOtz7rynvSb7tje3x_mBurJfCRVjIUxnunyEe761RT1QlbxNi-jGtWeFIW5DEegKd7IyHJ9c5wOmRVjn2RpYQTjBN8p0TOVfZOF-1ToIEIDHub_pH1IvZtL31btwN65-SY2CqpD1obZ__wtlKQqB0SmGjaC1RQQy7bMgo32Bi2GFYfjNtdMlpAijZtWtDIm1cm91zQRLrslqFg73XXnv71INWlzidUdOaVr7lBWme431-Li3PiDpNFvrZ8nHW27-EU8IIjGsxv7th_89gM7IlmoAiuDTWkfj0x4lYZ3sJhlZ6nA9xBJAcAzQzD3iOFzCURz_Ghh_VoeQ5l9KwFyC4HEGRqrH3k5njhExWDU2UReQU_c81or2uj_O8ITV1nhlUeodDm2kzPGHYzrkVJ5l8hkHt5OFopmVohQj-G4_0G5Fp9nR5fOkv_EqYUL4sjD7_DQUYBP0G2c8TWTyypoMBO9Vw_L56Hp_BSghTZ7wDDa9pDkPGavqlD9X0gCSPyjVkQMV2aPUJGA8C5okLFsBRdy5v80FWCSet47umRHtpIHz0ixIVuYuxSTFMUziq10DhMEUXLEw6liUp4Kf8yxnhqbXxoDxBdZQbIYXu1mJG4YxD--vsXg_57ANKGB6C4EbGueQxYi7tQWqLOhSQf3JMZSe-vSZrHybqKMWS8CH3LFifhQmJqF-68OBWbc7OzQrUUaNUPG7JscK8tr11PBfWyXlC9ltk37zV-i-qS0ohcmVKBmzLRPx6wb_H9TmVhXHzf7aHpqnEAaFoIf0j8Hs3AQuVH6GqQT_idWl578aIdjjCzr2wdjAaOBXyYqNoQ_S8DknqyfZDqffbUc5uGrmxedXS7-N77l-H6aDeBv70DGMLXvR5R_TWC6-ZjISRbaB5aXgCcuZpvzuzoi6R_9D3qAE8wL6XHBeQE4BtJnKPq_kdGIehnlv-mFiAnGgjHbcO9vK7VcxgqBAv16P8UJeOpNfad7JuXFtw2A65YE08GDyfwTQlQy2sknFfRoy0ur__xja3tkQxFfPthkwpBf74-FBeU5Y8FkbNaW0p5S2t4sIykUobigj6TTuNPNi83WVcD74QdQhCe4A7xj0btsAa1KBXsToevXL-AXBCkIrz_PNQTORTWiBA6W2gsSt0XzqCWVrXYscwGUMW2DlB_mjO2lx8PpH0mMRtw_m1EUsWjE1fTEe5ywC2nalmubVzQVkyb5masCOeWHK09ZRo4K_n03ktVj8WByN09kjmuqV1gyuE2P64FT_cj3aIYHWY01zFabQIfmxROkpGwEsoV_i2fQcr9RYTdlUnCAxKRwSBmV4r1x05h2SsMJuPgfuOdc5R0H5Ay9WqZLCU-gkatNQFQGH7AcBXqPU8dLCCH1x1MkV6WLGMAG1ORC4HOqRmxjyVRzoQfYeVc8y7sOncVMNHMwQDOLLWohyoMY_L8oIB3srxrD60_sMCM6qBtOFr9zO7FrtUDLdXE6UboViVXreFI3lsmBmBj-TEs6eoCiJDrYc73_reEKQ9dMeT3LcQL2qM-71OlrJoMB6QHc5wQ6s03ITr8jbcxDgiu56a-5Uv8Xx_uJfkKjDSGsZ2xaOCjFU0Jw5EeBfryFgwztPKLXQpdyh2cfueMkjmq5RydmcsUfPcKUKT7Y59KvAR1oU4STbG6Kg4XULEiblBvkegeZYONW7T5O5S2oRhGrFfnxRhqF_Dsm7gRZKwtEOiebZB2yXWcNd2-hmnrXXjLbM67j64D8CnBOWSpJDrRkglRSQBQipaa_Pjx3W8Iw3lSRHBw3j5JTRAyuZof7kV8PB-PaLs5gQRE-7P3u_ldWR5b22djVFVuZMwroFQm9wX5ZfFs-9lXxIhAJv24asGxrMiLhKMHLOnF5c97LL0PnjxpF1yDbhlAMKPqegrYOy7yXqLr9CZ0s5X5tB-jQZEIa-if2837f6YL7PfLM9ikcx0u1jeyr9BF5BXFOJumrMujFMJuhSSmLKF6RT464t3mm_U1hpdokQaMLE1AWWFt3AVDBO85SpgbabwjBMd6JbzCIQ__ava91ZQ3QvO_qFN17Ot2M2-DCxqAO0fxcE8GZYfIkQxyUy2HHuwzbtb0T28R8W_3pouiOSfFMIR_z8a6v0ZksfOhiRu6yB6l5zC5cUx8FmdC-xJTGoR084xejN_oAoemhiqKsnUF3FzUwgb0bYdlO8qljhLuZtTRKA1YPnk_gVApsiGq08GaDBWYOyjvxI1ccFbVuJ9CbS-_YO__ExIqHVGLCLQhDc2cICR8eQvUGgF4-E93ZHCxATYUaa3tZlxQOfEoBtn-5xHFLXaXlYsBum_cksgYuZLdw89wtSl_02oR_DjXw-HKahX4bOINWcKKC5L2hiWmujvT1LzUP7wcdj9_lvIg4lfgzAC-5Q6iOeXiaFhMj_piyk1b8tNZjfpVDnpI6VhSMClbIjyS4cXCEH-HFwLD684MVHir_ObFYQvZ1R-tKGY-ArQwC7j3uaFmlLUc7tMZmzIjbFwX5_2XhK8L4bYm3RUteMukJAgYtj6FMuT6FEuT3QFomjIEvF1eO1-dsFhHpp_MZz04nwCunZgxhnDr75uJPU58fmqi8i4NxVFgIpwcpISkNqp0qMYHHGgTd7qFLB3OvQZQGDtcZ0iE0iXyqW9mEAGK95URiqoPxTMFtNxNV-f01QgndGldqt8ZBmTMH29KDetYUIiDaNwHxJ5mVv1JFFKgn3zbCCtSKcj1o3yK09qgVWOga56ihNOs1NbaXWugAvSyB1csFGlH05MaEi93ZdkbwutQxCiUGWHNhYz4OZFoQRcbGtU4KFqogsRsJBz_0o35FWK7nJOVyt_3kv72lSjaBmgHR6JxNGuREq2PA6sRjktCzeWi4iifSSCAKeD1X-6xghulkA1yoCslkjoqEl4AbRC3f_MNchyojQTeezOjyqvr-33xgbO4Uf0h9RyNd_oFpJH9Dv98_CNmYhU1VFQLot5_akXyRcQzGvLkgr7TomikbJmgr363bWiP9i_Q4iTIeur_LJuRoItTuIvmLlmn2lpUNugbXUMaI0oCOx8o6_CMjiFl7n2JI58upFdTzNRxQdYI08Y7vd9zY_mwvhkjNourJvFe07xLrj3SRNtCv_UMTzyckxPLkZP5RgEWC5f5xZpAHM9ihklvi7fxc73REoanFG52CiMAg-j3XaBojOTT7dVwCtiR8ETbtkp8Gxug7Fd3nHqzz803WDIaSPYUewDaU53MYt6tqmHkQ3-iL7-HdPDyO-4BOAI52ybj9dRf_MMHR6Mk2RF51aUqWB_WTdBzKoFrTS2-OxNWO8FGkqZs1lt2JyrE0cfZfXnzdu4jMo1d6XNG2EzlZsoaEnpOoURB6sNvYHG_lagbkQjCZP2_wF3Ppz1nF3WJSwsP8768yYbEMtTmX8XDMiSFf3nX4x_HDpJgswW5VjNxqg1IfbhS0dMqePDy-1fpBjrajMvYr19FeTo6o05DrzZZSpeLONLIN_d18KYMn3OiCs_jmGIv1ZQFbKFWAf8pMxOVUmjLV1CYd5wG5poRWOOQCJugsgarR4yBxPmG8IjLERjo2kkxZOImL3BV0hrYEafPwe9BzSFGpbhNOQWsw1uDY6zwlRQkw-ufkyC_L1d5Y-XGIeOx5cI1QbFdONJ9ElrQVl4CAXZNBQs3Wj5r8UbP_TsTj-FDWys_CLFr6pNB83dXxfUiG476tr74A932pm0ISA7Ytc_sKnGql46dAYufglNdlAJ_ThxwyzwljgU1m7cokR7n6wPQOoJwUUooT6OUCnZxR99JH8wYE8EmRgMSNdu2LyRGgNdjTMaYJePpPH0Y-7fyJKevIYIpmwuOK-kgjTsoIqOaILNMFjaGRGqdUItBdN5_IqLB5ZrKyhwA0E7U-DO0-5DUPCGy8ZlEmaZSnFGMiFsaKLI4K0w6hHJ0zpDmyrjiXAGyE3lsUshYfjlrylVX6mL9yvpoJQxpb1gBdDX8at-Z26Y5TWb9-q0NkBpVJxFGoVYMV53B1wZoYOe2E5veHcYmsczOGwcAX7IgDWLb2EC6DluiFr9bpCL36KY2rMTVfN5JLxdmK6ViznSpkYbgkGM0pX374zqe2pvM07ARfXRswst--UNzKDNRXbKBhle3yRRF2i-yp92U_Qy4cG5tED6sHuH-rW-U1oaEUc4Xg134-CZ3PyikKbnkIO9Pxk3lnsrltnYCyeJDsFqgECTFC4fnGr7e1SCImIOqzlB36aA9djDHajs2m1Q9OfWkKwiqGbOMkTcP_Vf1bQwzwWE4kWgeix1XEsNXOaf1lLsM_9MTe6ZtPJiTbOyb_NJ8L0NHBIzXN7jMFEcoCC6daY1Wn8OL5g5D7GEDnOUEZYE0PVweL7R4Sng2sqOsET5stGPTgJYokf7Aky_Ux3Nn-BGpkn3rdrBYcwpL55b_hWfjpuNX5QLoOfWKUOe1a-90uOjJ5IfG3quZPece_0C2BAOWj-vxwBk6rA88H5ea13slNFvT1oHUixMlW02rpOOTXi1ZH_q-Y-pkLXhFnojwwEsXJ6YlpP9dAydodsbestf9YlDNPJgBy3IQwuR7bzzzjJlS1GWWh4_qCygfx3_YimgDti8FXpnPpxhqdFhj4zh4OYJvqMDnEEV9OF2RLFED2EVA1TaRwKj0M0j70bWp0HUemQ_OeqXEl5l9Qlu5jW4ZhS1gz_CxKrR_cyjDu1fyBkW9gJwf6roSFzBTUfc727Bw-DtCuZRqYoJhH1huHvNGLIIJCXTO_fftxrZgBX8H7b5vkgBAeCe8Wkt38_HlFZb0nLZIJ7u8Em9XD_I3qIsvjp5Tm45nsijNtGMsi3Zi6AqLReK8amkn3Zgg738ICjCkWeO7Hrk9tG1OhxWQwvA2jn90OFHJjrYMSuUwAYedrLuNtjJAOnxiAZplfzmUC1X_BID8jhqMbUtIYirsO00GCe5bx3c6ho_MkLQKgJlb_aeWOJSUwFQKdOUKbkWc3y5Ddi3pJwyHb7Nwnfe0YaCD-erm3RbmdIL8kIPX5-iiFzZcJtuyZZN4JgxtxBTYLk-plPb-O8I_V56GcnxBNG_eutYtiR3r9Wz7KN4PVo1toSIYlVwRfRG7p_gUo0Mltv0VpBEkyH42lPKAk025W-FRYX3GX-0pDW-HO7GAf2sYIFE8d5kWSOrQS2aYWYoRDQpfmPNLk06qzwGdS2u0fMwcOnAsfCtzu_S1gcTdGPkvV5uNuq852hCeyd9JtiRkqCzF9zQaP2oN0bpmZnfRE0nM_0GekHx6mW_EVnGfo_a4VUZ-AfodfaXYo2mCuzXDsna_I-g0nenlB_sVzDiKsH6KIlr9k3hE6KBp3r7raa6830EmwnF5fhINX3dUqI7yprScP4yq1yyjp_ttA0EajtMRq88d-ixCNcD6A8wiVoafbi5VKHfzazCdOOYJdsPzKxHnMDx3TaX1DCnz3udGpeqE76GEchtuMZcWo-0IqG7zOFpWFYu00T4KS6AejJZnMj1IF1jdD_WJW9jJHRPDCUNdcGXPY3SupqRYl9X7vjROm_73IMMu1nTJ5qtiCaZ8yOXF7bgq7bwOnyUaiEzuF4a6NAHE_UPjUItwEpnObXla-tnHNshSRvGoV-kimfXUz5MsSCsswPQmvZO3xfSgWPZs2O3owOcJh1XtlePZNtgBll4V9gpwgupkh5E3D-cyaTqOuG73tVxsTl8i5TSh-osgcgo6dwxJxC80Hz1pCa-xsFm8ACm40PHVbzqPjaFOEbQq7UWd96nBJyW_dnnttnX_KyJHC8SsjrkvNfs_sw9XKrvKcybHj2QkZEyCoxrF59BTz3AkDujDub240nMEb9I7yi9P5s2TxeGdRTkqQdC5rjvfD0RzeJlpF5P-I_v48NbGuSjmxCiUlI5djJ0XWYfea4UUkaBzF7dvusYVaYegHKpbf_7FohnTypzpsUFGYD9KT54knQxMZqi8lfqmAYV5LKurFefZwfys9DW2n8JZRhzwddBjEZ2vb1F7CpBv-m1Fi3gucNS3YnfXhlNmZGjHAkyHa6z4qPt7iCsUq8ijxH9RzCWPhVFQjRUm9aVJjh1P3kPmc-t1xjQqlFpw8WyLh8AdrBqIoPVVnSUDvsXNVYaJXmmanE5kbCPV59RCZshmgHhT0twE3wby81-uu6rbHGC6w43fyCCrCYIjlRNLpGVNrEYyrcxPY6rvRHAmDkaLzITAiU_f0nPegZ66BTCYiSxWEOy09YJPxjuz-HRzR6-_DaKS6Z5axRefc29pc0cyajryUVjuFXM7Kf6wj9MRHRnJv0EE2Z-YUB_G36mIubV3ikT9CAT73iYeNou5bDKl1vKDIDMy8mHGZiI3IYDvs2NdU3G9Su3LKEW1QxlQMQ0ITxjomFBtFTk1EyRpzppEoDE2EWTf3tD1gKktk9Jnoi1p7FH9gtDutnLAIH6jGdt6mqmY19q1rdSJIcM4jxXYnfJc3CTzuk_Ke4MPiItx8je0NPkHUiKL39BqXnAW5IYPGGS9jv9TXNbVkxWlZnBL3CC2e5qoOC5s_ym4o_Ozx566c66EDzdDaY_XFHT88TOchAe1bkUiiRBvOWAroNMXKaWcF6y4EljD1QLbFOAYw38PSmypQC3kWdLZT99InlnK4D8aVU5RNSk5ngWJqF65r4trokr9qmodPzc3mHF4peM4TpHLnyTBkdBGT04qPtKljFXGQiJjpgDq3ZB84GVLVFrFKgjixwqpHkNl8-oHmh115cTdZ_7Wgd6mILciTWU1Q_swWOidxPOQBcLJAbsxNp4zNMWeS-TLq1zlEVgNG5Jz3PpgcYtSvsZMZCA4woSeQrY7HbCmoTqsq7LgufWINfAe9isk4TllVPEtssFFax8SOxNHvF4T-RP_TbbcPTp8ygobfOScv2HRdfk1UnUb73_w08C713GcObznq3A6P6_evJpA_-GmOluJ9tBipxUXrvEDc4gzY2V2tNEZKPgDhSbrcGLORGq9hlJiaClTbLNHVKpvXOmrHX_m6k7LkCPza22_t-dF5JV6GplmfL_GUSEFftzkdpkkSwvE6jsm8VPwUMl03FM0tE8Di1Q4TOtLJh4LWmbsta8Ne4UIeOykbgOKfKn6UnMPlQJVNFzULLmT_u7ia2SfncdgTFnYkJxzOD8niIyp5XRBReMaylrYkU6X2UmvlkTzylueXff2eN2Ix7Zn2VatEPh6peRizQlwiz0TcZCdkD7PRw0sWqTCSHmJ-_Bvtle3nseWkvbV5kOGx2Zil75AkuLwrkxiwpQgufns76ExeVNCI9AE-mgYO6XbdRMVAaYCr2O9lGapgx8gssxQhMsCxArC9cYE8GGYLq73ODIxLjT7Z2EqhhTX9aqXqCIqcOuQEJPUfY1SwjzXdNaDlYLv1thRNEJuUwrRL_8Gv8jbbGsElM6EgHlikNg2Dmnd7Asd_-IVR5rm9pDK1nXiw73iog6RMc06A6yh4LFcFfroCBLKtSfEi8kB-VKMMzqYP29u5hMhdOsC5mgmZpEumgu2XXklPjQwUDGz-Nnx6H5oCJTCSnFPQ4lB9I52bE7kI1AZt1cRcYe99QCA3w1AlBWynY5MRBx-IycwVR5nYYn9sRfWDqmrlDVaPCoj8bvln3FHub6hxpJsYV0Vg2Z8nOhlyIWrflKO9SU4TGehJ9X9vJ_7q11NFFs7g1mq1Hna4ECGBzHCb9nVChOCnidsIP1mQqHerwjcHvNUDe5SKCjLYUeEqdRA9ksDZmbL4F64DskFOnXl1c-SK_WYJtuNdsXpDYovOm_iz3Gi3iSoaQyRq23iAQCy5ctabI11kSL6lViI2Z0_Sd8RNn9l7AgThiyjU2dj6MRL5-zLoxfwuQQz5yZzrJOTVcLaA-LRGngOYLzcZTBYDpxXa7bUt9vnx_VCp4x4_LfBTx2Z9A3sV2Mm27mTba1DqVRskC85_a3qb9Uk1Lo6u7UqKwHeo5jC73g8V2nUgkmC0-bAL5ikurLLoUTXbm5nOSlnWNeF0PC0A6wzmWP5ZE8qRrXCYnA50zlTenxA7TXQwRJ05hNX8b6TiRC5pU27F775QobA58PRFA1ecVduodxI05z09KILuJ9MkoFzZWJcTf9O25ErfNt8SnXYr3Br-hnVHjBXLYfRyEi5z8998rwgl1L1gcvofNBIZ8Gp2RPr7kZ2Yld4QgJSWLIwj-lR-4rSeJRKcGj5ZJ9rQtH6ty-EQ46qMzyT2yJQm3icTgdU51zdlhpA67aGXz6oM3XyXqWqUl-4C-2hMfZCijMtPvwzeS-ihXFnuegir9Pu8wiwFZ58lWUFTM8P7n8oRaLu2ilSLA-_WH-MY0Z92d4J6Q8yoiZEAkUH9X9Wx_PlR75IIyGptRUp3yi3PbzBeftGnxLzBsMYN3q4cOuQvPbVW25jnrMgUwcBBY5Xn4fVWmROIFHIdsnciztVMQDAFYbeVCtJZ4MkcQGq32fHUAj-41gF78925p8jjwUolfd_btfBtNgsOX8wqkskRPdZbkfXC79RbcHILwVvLP9DwGoJTHwHuN8_OUerTknVNV0ujCozGuVcKCNS8-8ulpcxM-tFexOKXE2ZVUcmXEbxoaI4uvIb8Y8LDR18dJWysyewfw7ZgQX5R5JRUIhF6K8-898zN6UXch9HBIZjxNX1yZsYmoUuYpWLVRd3u9VARWBg0jmB15ALeMLaNfSaKKH9iOJu8_acBhIn3FkLBi0ZNgRlJq6rR5tvX3NE8I4SRa72fnSb9Ag8flLmVD3RdFznHVcY4eHJjmMlUXTHKWS1j5hS8gRR_WDIA7CnmQ_ql1EsaTyKi_SI0nDPQjXhxQdGNn0u7iLnGYxwfXKBihTep41VXlq6yCraiQTpzg4HBO457dSAcaomnFpmmvBhGpo9Sy5Hg1FnXMc0AYJSdewodqIBZBlqa8oEC0gwUzRqjiepY2hkRT3B_UbdZv2Cqzz4PhE_TNyZzg2eSiENS55LPUHIFk_scULtrnimpCTLUQSevq-10OBCzCaYVyDjSwbbNU-cCfKArpLD_N25ubX4AT_VStCS2974qiyADX4n9JYh_wiEjxwm4rDOst-nc1mtKDAm4v4hANVM9LFCLUPP5L3uyVOBXIdc7jaCwdI-JdM-08v76vVoMqKBGFfstpNryRz3JsE6aeovupjf5ALAu-AAf7fuuXm4I2o-1OYPsy05KWYnHcjREkmNXMcN8AO_mbel8SJ1huR8Z6fvbmghbpFC5jTL93y6-LEKXJjVaUAgYw6p_1lV4Z5VktWWRC4gVawaVUL1DIuiM8IMG03Nxi_maYNrrssMsKJwd61LpjcKjpURtNYGHCfJNVjyfT7LvAiYgLHZyBKPQ5ja2OhBAsqbHONoi-R10aKx2-vI2uYcnBkrmbzk6Poo3gVlZfdcbfac_R_KXczbw6O2NvRni0DNs0uuUnkJ2UPHccDK3mmGMiBR67sAToe6QBdTBbM1RwSNe-KbxYE4SmwdAbfTPyu78JJmmyljpIoOtUTudueXWdyoFWDH3q9tHXTS71wvmZQ6VHqeXli-nHyu8KgOLGLPS-ZuGQmPtYeEiyGyb1OWKKGo_3TeOh310C7jmiZzf2JcdaFWUNpaISLU9GTgHugyOl5vkhyRBcNIIg3e9acjCN9IZcy2xomRF5-uy2yqEdRO-2ja9U_iuPoYFFHUu6TUmEUGWzcIfmOJSJIJD2tIyzC3MBGb9vbOB7LsIHCOHaf_hyNhYK9dX9LN7GvIMgLmp_bKK57Llu7FzKluylhabVdVTBP6AS96u2quyY88AkosDxxjZ2Mwy_2kdKenfDsnI_2MDD2_-gEbrN_efnmcPm1_2geYNqOtsoXcYJdV0w2LnXlgPyspwD4o5ZLf52dYIsmFj1Xkz-ECEX13nIYNxwOiZbISvJNk4ELZUtdrqmvua1KLjUGAkM7qB_GGyzjMAvmw7yPSUeibQL6IBNktuOExyKjnoTXtbS2wqUgk09AMLgX2RZZIzuumcS059MLpCAyQzRVA5T9yn1MTu2wBtqdQhW9x7fwCw3NRVch11JfXE-LgEaALejBNALIpt68jo1pYIMxfjk2JFLARwOutJ1KwimtwyHhLrIDelOeEpcxjQyeWZFwK_8jsMmrc7Y9pfMvW7GKSGW-AbyZyG_lYL0RHMoajq5raCjW9B0FXTQsfUpAhgx0r8KhFumRkVpY8vfRgrDidC8oSwzFerDq8E3wJbXaeQ2HeMAHEheh7J4-UKMOBfqoqZm4QCargh66m1b3gWM_oTjEszCmD_m9saYkDIV7S0kIMyuaWl1DeZzFDe6EP3LxUyQuClJu1WZ03du8OhIE1RLmHU_xKxDEyel2WIVTFKhJosHqfRFuIolXFylFMgx5L5WCqaeiCTY1Yjh3cZguVBzKrkntrQeS9lq2zNt5srBMopqoqNV7voYqkAZRwLgjDuy8fIv1XlHb1MWvrJoKRbqgaCXY8Jl32gRxRz1uE-5JFFHH3Ej44kB6wZJpOUII2ry_Tky_arN4rQ5PDyJQFUSH3tlVSvUl493bGWbDAriuo5jazqXR28wXPoex6EU-1ykNKjP0-8E2m1d5k96sZDx81o9wPuIzoK7G8YcYpqZHgmCeaTdAKgMtj1WecnydIoS8onX9ziK2Yrz_PwtXlUyANX44XPkK_VidzEyn0suZEwY69Jb39JsKqY1Req5ZHCy4FN9cXEvavNYxU45b-GohiS6mohLa0FRM2db708f4EvT75RaPhtokJZqLCMidRhzvLwJn_XTzKamNYsdu6M7UE-y6pMXY7F2JYuzzqecQCL-tk36frZ8i6LWtQHu8icHKe3CBXEqk6DO8APCA5iNoTbm0lCKlcOn4dUuWSgozCMKPHeLpWYE-_EJ-x6bClrPJFhNGRKwfUF_nio8z3l6ijeuQEiwQoLBoASEjd7V6Lfiw4jpLbRYrT6SHD1B45C2KnXev9VPApaTDNj4yagqVnaz2EvLL1RZEPjaSwX_6THFgIH2VVTdPQ3xs5aUGqWPS7bM4nm3rBHR1PjQ8xP-a59jWAqpPc7frNykatH5PYRb7fFeUZVhDXkNoKId86v0Iq0Q57ltZAKO6ugjlwIJ1k23LlNNYxNOVkM8KN7Fz80Ss5DYOKHk-L10_db3mkbGHgqtWcIJOashVE6TP-RqQPgTy5uFclTeB-gpOVDeWe0YVWijGVZpzA_gRb85effzNa5FGpah238ZtYwytlRBpuzyO3zdt_4ir4rtZJT0_X4A-llzRDEGKtY2xIwDP3HKskQ5BtOMBUFrmVfnjHEDUvQaF2sRt1bA9S3epygxM4iUKnkt8Ws28sjLylWuu9gRriw6w--FkY56fT2h2fp6R28gU_WlnDjNMyEUMt4UC7546rjv4yZVhhhQ5nzzRWiLOf55bgorSo-OieyXQD9pvfCk5SNGB3r7LVkM0ZP-yvaW2tSMkncrkwV_xDFnDtrYwkw7LeoVifDSwiBz9PuO5Y7Hi4PV3nS2InrlobnDWaxV9wVKj1xHGelunHWH-RIqwisi5zUKKMFPZIS3Uz_RQ0XN98GO4zmp3LSk7hS0QuFp7v1uY2KSIIPWLDo1wNZzNYsQkTB9gCvhIXC2T0dYBfqHDan9gR1b5nPOVHuve9UaoshcyHwI3oQk8P9KAsLHSuykg9vdFvLSMUZuKTRHjsQxcmgCdzx_vwmAZEYNH_A8I4FZkiHkye_9qXG8rlh8S5HDspaAi-YuxdZeWgRMrqW900xsLFmCzYWYI8ylQNizTlC8zZFCTS4ucVonbLxR2djvG7UduSYgzwp9tBBHaSdYhDhosC0Jja26t54MYmZw40HPLoKs7AuhTntWV-zTcyARafmTWbKqz9GqWxEIuQC3KvKodBap26Mn70ewypnuaCkMfii1ek4hwaNedZdkdGOpY723Yu6ipwaUKj81aniQDRvCsUl7T6Twq5g8C7D6GtbvqE9LqBApF6NDqKeYl2EZRcHJru2o1QDX3243_gS49KeeRR_YPBPGLcDgXBTh_gYHVfPIiW-KR0t8yFGaPKFmSjvi8cUF2mJ8dM2Jx5C0oaH8A2EBgvYLyVBHcC1yHevewsMGg73kB8Hw8c8cv3jaijLoV__zhgMc0cIgaJRIoFwJF6WFp_pMlr5hY1BhAkyfaUUNEXqAQyz2IbXsvCXFgYOG0UKNjTqHpqHX5rULX0bxixT9ny2FtofD2hMXZm6qvw-qAShUK7Wb-mukT9nZyXxzii0QYlgMaH69aeHhYDo1zuEZKU23BfHglWptUb6Ttoqi-hD816t0eHuSErIialwn6bQuE8qTjM0i1PRCsbv1RF2MGi4ZPrZOoMq8x4-HgtcCdFJtGVS5-mJ4Oap-8FDx36iFVxQAOOtgLGXUxvWyD7rtm9EbW2SJ2irB0ci839QoRPzNCjMDUVE7RnV_UymEdH-nmUOIwRytzWoJ_KOjAo9sViVPXWwxZXLIyC34ldzigOj0lwt1Ab2aB5HoRSN8RMQIz38x07RDXr2VcE3_1W6QZAtJ98WwM2_wz26iSieRugczikBCQzPotDrIv1INZWY1iXK2oOkFsTijZRPD4nBlArqkGRFvrg7_fEScs10XyQ0eRv94XYGQI1WpKTRXbY1ZW02X5_74qG-9YLfsPMCTePH_FI99HHf8D1vP-mvnB9NAbTczuMxwjNm_etTF8n0Q-hU0xSSWzs9CeGps0yuW8KmNemEzkoADZdgWUxA9pZLpEt8TeGR92-9y99DastszbuEEdRAS9YvLt1eqEJIZMHDQ5zigogdW8hxhl9WqWPKMKN6gG8miNPrUjTB5858wM0HGliCofy1kX5oZNNzSsclfyIRuux0KcYnp3aZ0YdTgrGTX-k1l7AOGYLBvQl9CQ3ewUkCAD2QD_3zx1gv-5TQVMWhVXLjqu3K1ILEfg-vZL-VivvWrZnn1-g_enDCwraV5yiZchqu9j-y_msNg0ss2KVtpSaJEXABe9DA2waFOTYOX6QTXTVj5F-J6xlMtWjAgemav4vxYM3yT2uvCDyls7J6FNlRYcT-mWN1YJn_PvRtZtpk_JCf-y9PDOw8v1lDmj9WUoE36L0PV4kw1ANojsukzzKjWpPuoQHTm_AUPQ6Krr4atpXEzvnoSqOc7RGpoRWzH7b3Kk6g2btSZrK9_xCJ9iVdOK9JwQyoTmcAXXs7SclOZmO5ITRx6wjb4CGqmdLtE5lUY8ubAze0XgbuLybyqNCQBmD937x_MVXShCZWT2iRt5Jg34SC8No98TvgRRqUAKn1qwZYZFoGeb32ubiu24de9rgZVRAQcOpx8FwXXh7utj66qlDdBHxKpYlmfOeH_CHn4SVStf4HLn4u1UoPTksNuTWQ-N_TbKG6AhMO-K6aIdcJSBLe5JOcCOaHfk2FU_W_XzTxWDMavagKhF4AyqCM-S644sn7QtS8c4zHQJO1iOdKdUXICSvHLi7cePUjUL1JDZERw6Se1GsVf0y-y3HocA19o5Coh--S22t3bIv6F86nQgCasADRqVSJF9TD4nibVKv_DPPLTXb4vMMGsArhACk2bnG-qXexwPuYuQlqHAFI74sSnlmOJCnuh0fwoYT6oAzsB0OBBaVwTEfDlGZKhewlPwHV2yDXBrR_twvB4U61pp_eN0SM2qih_n3L-jALB6FxnxctX9KlkMo5cTpqZDa_ch01apiIzRQOIqUVBsVIaU1dySZy7EMJ7Qvu9yOoKRXlCLIH_KNArN9MFXGL8oxYHr87I2Ol1ROj0TueODFcwNyMy9rOEH4dI09ZTMG6FDkillKwU8HiKPqO7zf5YjoB5X8aSr5teryUazYz-nMqtxXSlU4_8BCMn1w-GTzR8XvAh19_SpZ-EFYxumEVWDq1b_O3wUDc1xdLCMl6UNIN10B7AlAtfuRM5hWvNnzsZi8ufR-gtlbs3NT4hypzS1gBuKW1zONS-B0ERKGGFCDW7JY7siZ8ncxD_MpBRTSr6wQdk5uaGhbOZPv630bBhTmIjwxp8yxdNWG6cgSIOLNymk3ZLt7NtzPtYFMc8BrU-TBXQ1R_BtC87ttIXGEiN0toTba07xswbj4UWyv1teT7E8e8tSVah3Vy4CKCVZ8BhNFydxChhzySfcueT1tu_cX9s_SuhZzD62OfLGLKlQEJ-pyjzqTYjTnGEDsZ9b-qGVregAHj_5NfR69cyxOsKI7BetgQhSzroje7bnYr3SIqAY0qkl53qFVNEpIAfZhodhcI_iei5DJqaLiD_ToJYb3mJNdUx3vkko9cIHLipVGY2ownQZTL4E8TXVm4tNyamJH-etflLaIEBpsV1DpntMuI9i9-j4xNSmLAWnRXGoThCI10lxwBdud0QPJqVYreBybuWSnyLEHgHWbNyLagmjS79cf6zJD8Q9O3_J9UaB_VdnyXfAoddDlK6fOUIbLMO8iGAx6-xhfN154YBsKuuzJl8BHQ99XvffuWzR30kt4LT-aVhyepESXsKXrnlazPlUPpj_oUX1RUf6s3hYKO1UhhDY9OO2QDtGCUwUxvSVuM3UiM7psJtDppH-lIRJLsp_AeTU0FVpyeDywcTgY0DMwtlyJRi-ie1nkRiddullB_73ew5yUNQmuDvqlSw9tsJjAlYt77dsgukb0TIHeMIJqpFtrY3toWCEXPc_caKY_yaqDtdztTxslIdi350H7vSxXLtuiAXWAugPRX6976gyyGMBRlHokukqU1F3_sJViXLL7Sfoy5JS5ljJbS8cRbgMY_-GwBZCr5OPa6dQ4NK-K4dhWEjBuH-oNO9AGZWKAkFnhtWp5GG_04hIrrz9IOhgpKpFPaUiHx58teY4K1FkLQV6ejxEgoBDP37GqAJqTwn9Fnimhhnh61ZQZGyJoXFngmhN4SfyLxP6_pv8iR5RQoHsQwki9DHPJON6V_GRQOQFtr7ckXZdwTbFTf2O554gxakX1-CuNpTCLeXm2TBluJ99PF6fvWH9KqY9x0RRuT66foOTJBFzfrs4QYdi_yPo9-rNje7lkTmDYDjNAcxyoTpbPzDyF1Dm8DAVbGVlGqVLa6goyr0-zyZj6c0f8ZIN6AuWTtbrumCfT6tZTYPmxwi_v8h2e4fRuED_3lihlI89qU7mXyUvN7LLwSyiNU4CX6f0w78HJd5xgQzheM-iLJpDwcc20pha19lSV4nOqq9kE8m1xD0wdX6wxCEgKZn_n--HJhugzHnWA_zmIYpKcVUx1ivwcxo3XPNdVMTf0mIadGgshYTKxON7VWuOCt0Q3LznpaifVyUrjsyGOvBQaCZrInaos0h6NqOCh15HUon0BBErtAYTT83lWlqY8OqcIn-iU-ra2kniYIFEG6kELD-XfGclTnKmXMPwFbIpfVlGFv0LZQGg2QaIBujvQAlTSC8Vha4rrjK2rS0kYmxAmOULc-WGRw2C5BwKDtiIZXvSAabsTJn524nQhYawXbBkzroAj8NK31qEPS_jfzf6jbYR-TCbIjYJY2Jv-6UAEop6qj3rgGqAte5zXfCDmP7ERONfOWyN5UtRk51M8TC9bjSjNUyy9ImJ46lDzQZ4B2usZcjZXcAFU9srOEu2Kv88JJEGKpyhfliV0ZygPm9o37627Hrt7dfXuuGgUgwwjteOEP6oDqlE0KZMwtx_IuUm53IKKXTLX3xN74xwrEk-vHswhtLBGBN4m645R7HXK7pTYZX86r6CfoqnTlpHrYq6ToJd_7lgGRnBX5HPlhndgHHgln2KQwEbGtzGaxRENh_80wjZp7BF6MjkGDyxaSGpxutJaG-YhzNdDyUMyDTDKVIis0vzwSHO30RZjJif_I_GEuwYu37lpaMHVUTCgnHygyK967xAUUVEXFvLUkpQetdwrgevbH8j8jxVUz501mNRd7cZJd_EZqROaOPduYCisEYtcBXJ8k22VrFuBNscRmPB8iJKy-8VxfPwwnpt3X5KCP9lI0Rj5F8F0owiu7Bofh02z8WdDYUPh5NyuP1_M1eV8dLTuKAuol9GNlx9QO3gxDr8Vr1ggOL92dhL8wyaFtj_0aKQJBnd1HKTSjVVMkFlAggtXbehYuDA_znUgvzl3niIdsglJ3j_92BUlwbhGSEDYQm_WXwSfU-ZBrp3aQy5ihXYUVewFc8RUCCTHhEyJ1SqkewPChQuLKyLJLOaZ5oBt6FJ3yyTJNcnTXwCeb3a0HcRvfCRDOL966baa5WgWAFzn5jP_UWxFj5GPP3W9GJOAebdLiLlCG1ixRVSOVYoZEOWDjZD8tqxYwZC-jsO09zO12lyZ0XyDjyCjTAgYQyF7ep_oq8INU7_-7HZ9t3aWBvuBYMsfa6MU7b2xy63TKPqhCQ5hGMGkxy-RgnZm7nBS718qfesvqalYKXdd1p93ai1gLIilMaw5XKaxrVMcqCL9HQ7yQsQSh-PtLW7ZSYp2iTA1-7Bz4YRy7-jtKFO5_PLWJBl7SM22XmAHKHXOQK8GbtISu16XIxaZ7adlK7pVAoDhJUJB1EXIF_UdVzwOUX-hD-HpllD9TuGZe3R5CeGQFE75EOGIvElud3nFIDq7DA2rwmoK25dkI8hqi4RWyRMDb2VHOWcAyFTgPrH-JJUYyfh4wbUkQ27uHdOO-rcMXtZZuHvX1c7mGeSJrbLMyBhzeCCgj0rC3S9Opw54eja02-1dybsRI9yA9Zkq7A8RrRH3HkTGcij8OPbVXV-TLEYPrn18TrR_GOkkpeMlsINFPDWFdUI864fQLDH7EsXDlRJ7A_KcSbWjtHCs-rq4uewPCx67l1mmtYrfr_6ttseJkiaxQunOubM9CJ8UqhWTWd7N-ONgdJwNJjTSAb0BWFb-TD3nW64NX_30ucHCHy9OBm6lDVm0coF1OD5Y11lpq2l_eRjHIGY80xa8KBsERvz42xrP29ycCZcrOx4sQE2Qd6r8aWD6bnoeZNc2ybEE2Pf-DZ54Ej9XAf_gCuxikZ9777gkuXEXrXm-C-J8vEvyIUPJDbVCA2I6Uhnqjdq2a7Gu6whCp3bheRDCPrS2q6K5cEsr0TkVn4OH5R4-9MIoQlHm8EkcC1kEcQOAlgFfjfmMBValwQr7IML5x253zi4sTn3TP2RZDfTfYsPiyOOsUj0SO8AyUhS6v3oeJysEGCF8OC3cQ5yKp014JZs7mozqjxo0MA-UbraUnCdK3RIuT2F72TeVDBI8eLoQW4FesH9VM5cREGbA0nxqsVqHlw-WhfQvkz2ZnRelWzTA66-LpAt5LoJUryzWsSHao_ndIq51Yy442VFCMmXpWdmisUO308gjPqHDYJLwz1A9zUtlcEGE76zDL7Fz-tM0RXk_mevVgGqh7TDdw7k8Gp5mEpGC5aYKXJtDdnYoXF3jPyDCrU6FVc4LlpAbPnSFrI3fvGMweiwqgAy6zZoi4TXbWmgKsy_e0lAHH0qIxTDyh3Ub1EMVzwAfIKb31fdqVUzcGWKgaSj9GGWrQawjBWzWx2_6WKmUJ2bkFbpB2TlP9D4DBmDo3coN1FTBaGiOJE_4RwlknKtqzP4PsR1F27280_2dTXFXicBf_I3iMI6sVB4qQNZN_lZuvj8vlmJhRaXs1xVVkcRIdSv4lGZpT4TijJpT0xnAhF1jfHPBLVAX30xpVAt4RFAdZku8bSsHTHxCSTxdq5lu0m01hexgTXLkHL9yuCj6GhrpXLdRDCwf4jiXCrJXTy-gt3iNw9gHbQhCztfOfpKORGth0ltpb4LKQaALoRoJ2BprDtEUUXHV8B7U40U42Ohiwe9NFRpLQTB9lx07OIIpMK5Hpro-23YSHHWV3g5RQpnnlS8g2KJBNbnaoSZcW3RdJGiWAPtsKEWg1ZlEW4ARSU65xBK4bZmabSpNK7iDdJ1HabiyhZZuEaM8wrs0tEb5K4ZVzxnjiu6BOhSBG6ZsfwjPGCnPovC3zvAT1AUuNrpnV14tsruxVhG6fvqsxPpLR_-xepKZc-aU06jzzUgX9QuxyQ9_q3mcZYBCovjzh05XtR4ihWn4a7cvanZ4XzHjn_1HUFLcaWgxNFWO6ZthktjCi8siZ-Hh8xsWNUgzWjAQGMQW9spwvyO9OOTUgX1qX6JjKlvAfs0Hh2_yt-D9lWbCN5zJof6mWnF2eWm-ot5C9acBnz49UBDOD4FiUii6OuLS9OLjCZlNZGUmWiJ11K6GCUGL452Rx_pLzHGRnhL5fKiSLcsPzfaVhfx8rPpfwRlKjmF6DfEQZWZkG_IL7NM4cA8FAa3Vy207cLVnQlRWYt7s9B-zTa18ANobnKQ_rQMjMBl0aU2jZ9TsREmEAhHvFkzxpSQL6FRxu6lsGuyckzDgxVpoWbUSAWqB0hu2KG5cZ1kraRkERtbIRi7kDiWYREVbqIDK2bc0EwdETo2_aYY1W-gsPH32-J3LnC6fBPRmqYbksXL4QhTHwoFB8IpyGQxweXS3yfabd3BlMUu0lOxLx1dJ1bcyE6yU6dHm273t3D5xcmazFGjhnEGhqmYSaqIAIRSeC2ynPpkJdFyNXCXSeO3l8hor3Jt9OSLzBObVyCflVjS0L8--cMDpKvyzvIz3LAntet1CjAgN4MFGy3zU-yJqzduZ-3ZU_gWyRSO4MqUL7VyU3BNuaHljI6-Q0_v4gtYuw8MOyDWFHz-5cQ0VHpvg3tEBQ95Sg6owkNOM_nGzROCEPTjfDqZsx4UPQ8FnvV0xYuN1hRd_4azKcQfV8ZCgmSC_4TbJ4TlkitIU7aZubjfDusTCLHCRRALgm5gZHvOI_48iwXw62QJPYEisWVyTQB2cSIcvKnnrM4NZ73kAqBSohhw62z5NWtHT2yQYrifDaqgwjcpE40FQbqkuBymNHQc8_aQbjRCfAwYVksiVVhtwGzlkXM9a38gMpq7uNbe7xFZ25YalY5_3Y3xa5Z11fswXIfGaWm3__9yG_XbDoPXvdkNlmclBFg8TrgjKdfG84y2DDIKKeHDuJ2CvbB8-PAna7jDxw2Q1dmvUjtExB_wJUC2BKjvzux3VSdjkdTlWZrW-tOpWDbT7MUCA1kOc43c9-wkfdgFk-7EkFgvJmeYCuZefOXpWDoAMSdPsT3SKfiGXAvSrbGJ4prUaYu4KO2Zr6k15pPiCQX5exG-X7pYFrc3m-J50s2_W9Dh8J1f4kcsL8OgLQJDCZP7Tka177DHi8rnjSq0o5qr3tj1zQFj3APPelyIWBudfNNzAQkipRIVczGJ8TyR6bVYZxguDAVTfWV12ZC9JTISas_zLPvc4WXfwezNLRnnXVQrHAyEVV_wCVT_igW4TBXBxVdao8rD1oOtujDP7XVj0nhM1-ycK9jbNtkiiG4eBU2apWieDA5L4kuJgurUMPDGVomm8YvY2qAWHNQIpdoDpGn6v4dOfty4lfNxKglKReO4804ZIkke82MSHuJ7HlBb8YYr-fOrLgxjcr09eeW_bwCGOrDDT_T0LP9tH5iy8Zq4I1OASqojRkv_B4YF7w9ej4cb0gJ4xjhqNYyB4Akk7qYIrd4sVFTEChQsgGeG0gALnzmfrMcj3I8M6dzP41nTyaosalYF12YVEivXJC81Y9-tKEMs8f_4wQXsBHDl_Z4ZcPNQLyaw2B4w6zNEANPZN9e-lSuXHOW0vES26UI-sgoLtjXFgE1XVrKgYNRwL2qljZKQnH5-SbsJ4BPYRoO-b06_F7_3NtwY_LPsxPjfxoUk3foaw4EAydYeE0ficKLmFrAFF1HbEnCnfcRWeRHDPaXQ9y_4jJ4Ybi5a4R5Sj7nJYPO-j8pwiBVjoBuQyyCLTcVhgmSlOfr5kkyQGVVsFVFhExm-UtJaMD5Rjm6bbENxyQ9ULVQkXl0BsVOyFF13uKxA7YVq-ZGPon0ukt0y-qHb_k7iJoN5kfGh2BQrJYWOIbV9iSp_kEFSjQn_8BpIN9uum_YMZGMXfrK-eKcalv7w0utIpwRu9ipszXaNI5L3IKCZikfomIcIiFdkzH0zgCPu2oPdhgNn0U9wPvLNaScqvxBG7sMSija3XFArPOt_wTg3JZXE2_yb-zrY20yfqOr9RIzXK9Swe4vFu--1EfA9P14jOavDKi0cKw8qVrGr6RZH5cwiAL1VPqbNP2Yf9yNvwAIWDatt296pSrWEFpxGGUghLsMZB5vmvWKIqXH4FzwZc8c6ISLPnXLmEUVTCON7sxbbaj4Y_4DtRLLzu4zzT8a8SOSiXeDeSE8CozWXhgLRuFARNv1Idhb4qdQMbo4JOtsZf0aerd1j2qLAbFf4o_C2rHzixMTvBhwTsuLqTJBbGhqXehuk0PSYjS6nTADSy889-vFbhM9ukh7xapUFedrwbc0cAWzUiu4ImrJkT65eZSR7VO0QK6kzyvumHb7GtlFEjtxn3wkLm8olTfE-ZqFIom8CVzbcRlic7wmI81KdgqfiDnvY-w9urhLh3Mtg8ymdrWPOCNbyYrF-PlSKnRTwZUpIzpnz82R3zRFybTWSErKyr6j3yxk7dkKELarRU3C4rnjJQQEu0xCmKYNr5PgSHzA_QDBnPgK2mLXmegwLM5hb2AglOIXCy0eE_PyGfK--0Xor7DIsihiIRXlXXtbbKnR4NysyjE2_1546gXoCYRtp9VfViv00Kguzh-tsNSqWCjNrUKS38qD6IZ6kRN4waJtiWD_ZkmqRekvhDH3egvZOuuD6X8FcjYZj2N8abzBi6_Lz0bS0R76S7ARCIzcGIMyQMv1qtDoehtVkwQfw66NJwy5Gw4FyqwNS4MibKgxqiXeL08w5Rb0DaUAZwSTgScpelZwWOSQecqZtiA5WRVvDLL1luL3MkLhg7MY1_zpCpn3-SafE1c_BorO56oVcfOugk_XCdlVYSCKyhjwfdKfwHTouAbVDrZ9NN5ufHjbx_QK78D4S0jL3tMc0lBjov9f7q5mCmXxDzycwOG3Zr96H0qq3jhees4kspLPihyab7NwLnbtvhMR-egElpPEVcZw9wOSHGMatWBXfUlp2tNwXHxwDfHOT8sMt1WApadPpCbcfWBwQI-WM-_hY-IcDe_rr55JSobsnRxwISFvWGM71hISuLOx2KO1_HkLXpLHV-Pk3KQFjuzwrtMADJhDVeNWGvHPO3djJAcmLJDEcMySCZ7CZzLiYa-pqrJUPu2yJOpqE6lSnyjM8Qird8TytqMr9boS2lKRvdeFYhlSsC7xejUJL59EuzBHR4POGhKpP6h99b4LPRw2K_50i--8egAQ510WG2nmScM0PzQ_SLwtZHi6R4v1OCaNx7zL7klO7yTczljzc19cTMtlweglcJFpdn7sWBcV9RxxXgOesyJ7EXzPA0uZ8lqyT9i-23rovKcGmJOavyw1kecfwZrrFpqljcflFRtxdFFbFh6zZoupn4WGGFUCLzzIFru856mgsTNcamLiOWWJdTrGIVrJwpCJ2SactFB_pvLpEJZSUYtrsAeObySqsESr1Yav3rQUYk7pDNCp9HtZaNhKL7pjSjgX3_nN4MoSSAR8M-25Nk9paaAEWYJPXUL9jDiHAmN1arYaTA3AqKJKYh-HP9qdGO9bYEN6Uw7I-zoPmaN1i5vujJWqvMexfSaX9c22RN7jNSGD6joFHtr9CQOrcaCvBS_n7boioxnUQEBlso6YkqOKUFqtwetmENo9ur4-5DyGjpMh5HiqIk_gd21FjEqgzk59BL1coza3tv4Xtz9v8WlI4DWFmHZ6qXI9CPitSQj8-EZz5BX6Sagyu-hQWT1TDfbBZfoFr-z6RnjsFoqiRS65s9_Df6MSTZNqMs4IfNkruOvVQ1Irdaxe03rdXTAubIl2nt3NKr_Oeb5-zM3GYYfdcdcamy6q6rtanO48xvUcppGpfdR47ixLYvOQOjrPbzxeIe4-AuIdcZ5PdKnPBPEi7s04iY4B_1-pJg4xuKdA1yU07X9pKck9LmMIHnyXRsPHqZOXJrYx9yX3N1quuFN3R5y2GEYu0fPo_S3-K8dBTXBwMbugfzLBvE3uB6FZw3ZZbzl9cAXWcOfiUQDH4-f9aCkRs8R04a5uUZ0kPRcdwsVpAsbfUSQwLb91UmYpJt1t1Bda-4W896YnUEdkG3j_T9dWA7xJ7VWhfVxauLSibEKCh0_dZPyBl1AybxMsVCB1grSySOngPYvij-mdgf-RIuDrsKyBTMft9Vm1chngsKsac-IcclgPg3wBYXm59NAKDleUz_GLk4CMoI0JPDJ2aZAks90uBP0jtt0QAaZl6FTzit0vnDMIJ1vDqi09_MYk-w7HfvjGooJCi_S6Ley2zZ68v6Sih_g2LKJI2C0wlB7WP3kjSN08Vgy7VG9CNWbyQwmBYiDExRFJPvxsLMss_W53ApN-XD6wbwpSzweZ8o7DJkLFZ4RpthZ6yByAWFbtYUEygJKSUJSlb76pJIrBCQLATgGeS6o7XfklFj76wzwxzR3_oUWoBOghUtlR9D1FPqYt3hcv9XL3Wbegxlgwk3axBatnztrSRt6SU3te6bjgnhINlcSIX5YdMd8pN5i4k8p_JZmSEEXR9MSxws2hStWp3oXBuH-JYKan42KEaZ5EfCjCNMpZkUGyUD0KlB-JPJZqoRxMcAHeI1XNThsLAVM5fEQMyJAefJjoGPWePe1rcWKSU6I_qzoqTeJNiXUUKfHgf9CW554vz4kMmtLsBqQtzGHd-6mkFpYCIxQNW4YIlPABoTUzFf5JFIQYRJaLnlnpKtbaneiQg5vkwMHfMyiYLqQyl91xFpzt7pUHk2-WTe6StY9s362VlHmQWeMVnTAFeNBLaFemuKjUDs2uwGTxyx9MfO46nQKaxmjFtn0eaz_Zc8-R5-M-rQcENa67nD3mCET_uIjm3mRVnRRJd9lPRzTR9w3977cmzWfHdj-7fmZ8BiaAtsJ4IizklTGoUzDMAY7euCxgs-dW0Q0--WGYUgckNCKWnuTeZl0fY9D7L8Cj-XAnMShKNKy98NSrjJmovR9WsvjWxmBRtY7de_l6-6ap7r4QhDZ8oBQKyhEcvwIXc-joguKwtxAuCnnj6ZjDL4SiIZEpXUUEdmZJ15ZCV9SSSm4O2SYQWZ24dX4nOcVCWt9uSAFU95ftkqntDnHrPZXRUrWPsNBMqI-dN9gfUG822aP_jt_vmT-6cPyrjnjTQ2cfhYD2y6mb46C3dZQTlMsuHyFfntj87-SJUSeEb-3S0Wk9i98NnEOLjyUJB4N4Ug0SQzS9QXMWhrdDm_3_3lwyyQdd5PGlXFBPuNlekZ9AQMEVZtm-RLSA51k50IibSwku8jfNaGdA-wh2RZdC8LOq2q8e0dfA_R_CTgTI82t7u4I7LLCGn4hKd1NRdmRQTnpQzJDx0fp83EIJEr-FNpWGZ2EuXQ9IIHmAd5uvX6ucKRrou2oDd7l0aOlYlNYXRghCg2PCB_jpWQUWgXgvQOKSL729ZZcqVFpu1_0Q_MOumnuWIOVEJJRI-aFKIaup-cfGWvIJxsjjpk7hisfi7biTbko-Fbc0orZxCsP6JQFfjxgRjVQ4ajPrwElFXzlEHBQE3PdEIqwvnxZX7Jn-5jjMdf0f-6SjS7CzlaFlQBOvKCf24a1lGQoCiwqEc0TRjYA5v3lkeTY4XrnqoGTGOVRrZ9cdKYdo_QDQc8916-K8fQ_XVDPE61xS7ZpNsjmSecgtEYKM6Fnuigq-ruOfRRNv_clPtahlZHVPEuTPV5Btzf4s2iaKGwH5W4KQwcIeAysRAD8Q0rc6uCIqkmAFKdU9Vmd52jEavXHrBwrcdpUgigXwabOpbV7kdaQGiNPiv8kXSwfbVyEmCs7gYS6sTU-lWe5YnHkHJFH5ki4lFnAkip371pbpAC9B-ATylfhLN8ha64ftveITsweKmPuaMBuHvznBXEHtKbAZCAmImX3CeCn-PCbfqzmlPURovOSVnUC8XnDIKzHQbpFa3U0Hmg4jC9ZUo9ufOIDVCTBjNVk2xzHNHBNik0eTvUpsqkAgsIywi8oGIfWWGSwSOsFhdNgOc52-KbA57OsKxF4BEc6xNV47SfeQ9bk6y42NJBRLOGM0Rrm5Sjhh06zppZ0XAhXKxBLx6xyUxswnMHkI9verHfQ6yyi6M-YeW_-7y-Gq8qoOEtGYSFbkrKH5XmDoQhDusfmvzXUQRUgRIHLpeQDsCIBPd4igf8nrqsqZ9QNscoxq7SDUkRKjxWTkdmu8YIIGaSI325U0H8AMSn1etC7i1IwY8X3Il5tAzoRedH1GqxsNHuQxo1KGFZFh9md6aQYImy8p37sCZf3D1WloAU2LAuzf0jukfdzxk40NYITxYJOyvOS2IvTARc0e2EVhODLBbhBYey3-YeOuy2GG0aZOdd_HMlfwMNT2H09qwnw_cehYveaFXnO1GuDCcmgVrovwwfFFRbzFPqe7XegaVLe7q_3w7-9zedEC7eJglB2tadxBKqzZTE38eWI4pwh0ONaju5kEd0ptaOQ9-3bbLdG0CIHwXNXtS_3l8TovTxqzwYdvVzS3QKoowgG8-jbRYxbAlYorAvnYpehwKOi9QPbTmtRp0zXsgRtHRD2VyFwrlfrXA4F06oYZYaX3FiQptb3p_-Ygr1KxsI1hEJUSWDITrwmY4o-WJXr8uhm7XRpFp1eTmnxPCKaYLJps060i9ZBN2xzcDTqB9jG-AyTb9K-8Y4mexJOKADQYFwEx6yQ1mH1jC0FzGKBnxjpV3hlYdENkKYO2Y9qSeRz4rSaj4IYv6_djger_aGotjcAv_LKeyQ9BgbyYCsJFChwSV3Bt78ud1gmp7TwG9FQAU_zs0LdergSkJYvbgTfiwNxOzurJxXW6yeXNktVZAawEVkNC13BdufkfTB0N3krG0OVLzB47_4nt_TczVAPMVWcBz0VY_m8lITqLBp_lAqMstpIBG0czCSwj9Gnjk5dAr2T-DX4soLj9DbV5Xz0HQDYn7pbLDwrHF5oc1PqKhiSq2iQGDUS4j5U4BMS1RaA_oNc56AyrNhtWu588v9w7fZUPfa-2j9ioDq2Q_Y87vQhp62COS7Hk9x1M2g6hvf3ZL9ByhQdw8AvIgxOBqdR0FxI_qRDWcRLAXgqqGbtD6JRsKuK8cXio9vsSC590xbZjeWZOWt_4E7TWRHRwQgDg3YCDyrbCwBOmqkAmHGw0tKVTZafjGAM-zYdcvtrDfSFbTVkUE-gKHw48ASJk-WsvPbas2UXdO5Js3X0qzdNykvuNNfTfNJDN_UeBqogrxbx1O31hH_rwZcVwpet4ApDn6jpNSjlaazRdBd5xuT742lLsps5dnmQeYS04dzkRdAtklo16dB-5_dtoJxb5DXPxM3eKXWyvglzWDctlOT_ZQ1yfPymEQwzuHRWSYiXqhHIOPLEF-erQEv71_AnDEOwy_XPp9eavELhYLC-IfwW--99rgAcrJRevh5E1JhBn2U4wki5N5HFPm7M8Fdxm6pfdlXmLB24dMArRVWyQXibMjwvJJ7BRjXt10G7GEWtZk41oh1leOxLgc2UxRKfMnykS0IDw1Mx3w1luazX9IBBTdW-pZKh-LwL1KIh7SSQrXLNGtgD0W0PBA_wnVBccPjOCtuBnY2r3eawHhB739DBecl88neSILLymSs4B2C4rujHzK5sLdnoeZ0foA4UcMG3eKdph2k2krKOjfEv_lfwSSec_nnfSN6yZuX8M3lXLqYcnikusLJODOEoXT0Kg56v8ntMZDn4EbephmnBv9Un_btLqeVlxWQOVE_K8iu-tr_qriWaouoaPApP98bW3h3LfSfRxdQLxr4f9gOCd9c9vNAvYeKiYrAt9TZBc5W_VxNzlATQUcCcQ-MOtm26VlrMefwunMnWKGevHQjvytXSlwbvg7IpAYRwJH_BIv-wQNX-0aV2Nb5BX3l_GG0_zOlG0uPdUEj5SjQSj0Vt5XbHWaaSuPaaAPOBFcE6cQowRNjGDhAeQpFQfnTKaMT409fv9-Z7Dt-yzs2wmvGvgvsD064aIcSIWooY_u3LQm7ukXnHQUTMvsMaobTXB46SDMDs0HcvauufU6s9Bu-rlU5PQCGaPyW-IA4WjPBGRCIDe12dntfBDfcS6Pt6PvetoXUKrghT_-uTb_ce9grzC_djon1ybQd9ssyAF244AWOJmirU6snBSI4WpcESWDvDlCswcKQIkxvrZF-jF22HMmn2OaNWPZQL3PTMV8mS1jtM3x2z-gpfgBWWuWoX88rEhFiPsNKPJ8SLJxwyCYBR1X3zQnuF9iPaSpP5glh6WcP-vgz_AivXJ3yQCxNvRcC6yRixvZCEp1Sh3-5aUztyFfvrWRQJba8ZlmfbYva8nSwazB1rJK0ZkvydsP7qDD6E3iIfZYXa87rLacQRAxeVXTsr__tlkZhSW_Tp3AU8dxkjsyKPbxH7OgObA1IjkiPTyzP6YuDPdRMLHKjdyt4gm_ajBRZ2qWy-pgKZMrLqCUq_VHAefozxtKBh07ZF06-WfEXFIY2fLzHM2BPvvpUuGYk2NM2asTxpxWaZVcwNA-DMIBuDEtixhsqlY6HZNX3GOyWOat6PuUC0-wQcQpEb_tkO9l0CL4Z3SAZi4pMu4QkOESaSVGJjg4_3OlctroVo51lUumJID0PcEBbBDy4xje9gfdHc2-9gO33wpB3L_uhJA4cK-I_o939O0LJUlQ9dLRyu-Rewzz13JDiD3YUDgBLPC9LWXDrEk95ds5DcCjaF3s9iJ8pgR7nIlz6oqO9qm9kw2JVe_UhM6YVIwHdzhElXxWj3QhXH4lMKt-BYssJueSAjNl5qNGSpRSJgMvGkAS4mJqv6ZaO1q9onLIvywyxljfc1y01gLezq_rqMjis_d2eAvu_fKU-4b32q04ARAinOXSsulsooAqSMpL563DZznewU7duWE4LloEhUDKEPXHDQiEKnunNPIsw-hWLG87EKzJZbfnzzfxrI3JK8XRxIX7vO8pAWxB9zCL5pI6DB00kdQgxptgLNagAUtFqXb9I8Tatb_PMW9Y2-lEhGC9f8bqhZ5OiiMJ8OREfSGdWaMWiDDXL5DmB81JU3LLRzr0TivRwGvb7Y2pq4To-2Brf-FQLKni3JL4JkYYazrsnzi9w-K2vDGZEX2g9QEmY5rw2AhUUvrfkwtZog9Mp5yhLerDPiemeKz3jV7tkjDqBHZqc2yXfMtj4CO97l1vGuB1nk7hHfIIonQm6AlHoSOhNTwlAUHRJGlbZa5DXRQ9BYAMO8Dd1h2SnuG9Df4GubWF1viq8eS7cPq8PERQy47V0OpXmSOfqnScqXBbd7Y-o9o9-5TZmT71eTij-XCYdsdlwXO2j8rr9-u9qRa-T1xu4q2kNP7kxD-lquIoLyMvk2LIQQQo4vaBi1A3MzLEdG81hLxBUc0-EdO30NvT4CydZddLM8DTgJ2REzmlmODEXLX3bax6WvRrboqz5JLDnXEtpdLH06i6fP7-QtZh4kpR4TtBgEatr2x235j8YMGAzYmmQa18nvHOsRt7U0dvwRMAoJ26OMPe6DpmLJaned646bOSeNde2X5StY8zF3mUAOES40zj27qTpzyOtePHsxp28ZlYA_giv5rY1_aQNsNGmtjJ90J_kbGD0d5g-iPG2MWnYu1J8lDWgL6KczfyzsFtXPWK_g00mD4-auUpa8czmQrQ6E0xWXS-HwuZH5aX_1iC3kKCQA98oI5pSnQFAObQU5LfIW3ZJ8tmryDXSHa46J0VP6jYrVgZksEu5dIrzUVG-CqrR3RyZ1_AmSTQHjj2hlTIEYO9Oy6phG_JhIwktpRKwGYhcEspAJuTb63zb00Y97_hXd6kZK2w6P-Qeqs_zbWiad3UyU9GsAhpeIozHCKy5IEPgjLgRWrwdZYBCQb0-M59idnpMbWBlWWuy6YKUpZXlcMMpvvHiM7sBdtd4KyHUqQkBY0oV6x9y02bdcEKH050muaTbLT46RH40WBZnfYlRNZE2JXMz7baHmoLbG3C6c32PHJsDl_GYQp0l137KB3pONjrYPK3pN8IaU0JBoH8-0QSSTEbvFMQ2on6QLTel81tA8aEhQBKM8XeyZ8gwPziNWUTKrZjrsQ5tiGbK0SUGQGPe_q2He1KvIBVWl6drnuq685am6zSFsICFzFK0wGHFl9GvzdYX9Z2eT54P_dn3u-JqbV7_pvLG27QyyU_KLICohEfZ6eFovRudlCMInb379Ur3MQS15m-i2z1WoGDv2J5bw7S46ksWnvK7xXAHFvhsq_udb4KEPmPn9-ZZ5NNXp0YUMrJ-KpGXwtMky4BlgRri5gZ5yiAU1vFRsrySsKycFBgAIDJfs14KfmnY_vUPfCLmG5GASfufklytRWkVqfZqF2-XkfkBzZPtr3qil21RY5AzCCKGr0VXHUEdO43SW3xcLsXOjUtYOqop9nAaWfoWmAhyWTZymcBM6UB2zrJRNpYYrkEC_xjHa4oBRK1SusA9zspTcx93G_7i8zZuB9mnF_w6Ba6gVk9LngKavwqtVDyPgaCTqSm9OuG-tkZIigmTcQLcDSy0JSYM-eP49eQ1OnfQiJxqfsJWQyj8SHQqrVwbbq0DS3fX6Yk7Y0T2oJvxCivr2OkD1sfGXm8GCcPpPpjNVLDTG47aauYGf_3STMaf9gcSQXRd5ifXhyvxBu01jGE1EOd-4CkX5YyrZa0zL7GrGa0shmHN_mRztQ3ZG3fiY7ujDyAQUv2687-mGBZeb87-KxUlSGf21P0GVf7_Rlm72scunUmyuvVyuragxd4nUu9hZDheaBkBgKBwkNLucH2VajhmFV-y70P3NELMBgOLyId74t05bD31QVzBMXtDlimn4vhgBnKRe0-6jMWpHAwYQ8b4KxPbRWRKVbHE-J0GxP8KxOzyMJ9G2whtVltHxLg8iUyOR6qGz69YrCABoB4zoM1o4WmxjUCsl75zIiaRK-uICYwANUU_wVwAkkd_DGCY7UyXstXWHT_ca8pdmQItaaGO13RVc7m0-6qTFlkP4w6sLr9LbtiUvDDLQpo1fOyw8MFqgiqRiHo1DckSSELYQ82HZT5SbA4jYdZ4XGaDbnk_EsVp6pML-xI7D7VOwNNcx8_UKuEe5x8kqYel1g0g7W5aZm_DScLJH6_XLgcy1PP16hHjS3noB-ewghl1GVL8kAGFm478tZi4KUghNH1BVl2L8RVViWBZJc1qNZmZWFFgvNvu1nZQ7_5k2BzWgezZgzIsQ3PUpaELcd37Dqor4l91TLnYbpiGFjxCqLfmZcKCRTqS1Pyu6ILJcynvtA8hUdFKB_3j4uuRi-uICSX8n7znzjzv2FsmL-gxtwXRfYswu6Fk-m-fe7r381mHjEZpOsgn1fAVwodvVsAeLFtISS2U0kcbyAtiVrIoL5TcG2Z8IPXZ89Bxzi5twIkNnAP9-KkOw8FTlAbLkuygZTApn8b9a3pvkGCFRFhu_G4b9lhpsjWjDGAUQYAbMkJx47wsYSlvE2fyr6KRxpXcHnPUboBpk6oHreprD3VzRTDp9L7_RBQzj-Y4KhGrNVfPZU2NVXmQoaYOI0LbeqOPpZ1ZUOWttMZhDATs608TNPJUI--rYXf8AWyrSGao4lniDwJ4NcqRstZr6vgLoOryueW47uyLqpiuu8JixnM7EKtCBs-sBgO8VQNxMmRAJ7NpnfVNz3DFTS78x5aaTJGp7Ka4APItcGPHsJ0cuIH6dEMAEN38-kuP1hdz-6TzLeW7mHWnvtVIcNVDbrJ0BEQcDTFnre4HDZIu_UBmiaTxSwtQtUe1Y-I9aIvPcXJkkGM3B7IORGutlmzPMR_mnWyC3PPalZB5wwWlAJgCU3M6Xf6KekNF787ShCWqs1lmnI4zul4CRN62_5TJnrNOMTbU1oGqqJLt-RBtTs3O-vb4k76g3huXBy5woTQgbiBRCZIisBRwAUR26TOYS4zHLAO6BdfS39yiDcLEclsNNiaBrUjXvtLMwlhZ7x6wdOcwf-CmT5_Gd46UDb2LAoXnEHSW28caFvLvb25bzf9XPDRKGbeQYQVF7xu0UdHJCs5Du8NgtFwQuAUqmnyhOU-JuA4r6skkpLtrh5V3HOG6r40saFx_m8Qlh5Bm_nV8MlJmGH-lNgOrzoerxE9cs5KU_7hhiBNpcisXjz4guCL7i-B1GiaeBk3ctNE2fTlZ--zNh6WsxPgs7no_mvfRG8bFnOSTzmrVqK5SbWBbNB9zwoYOWD-ByZeiCum5jFtqpXkmP6s39vg_9f_1GSByVFHBvjAW7mlfIC1OLicGtVCl7UKSEjpqYu5C8nt6ovzA2wTzvzbrLtLsPDQlOUuHfBd8JdFpBZN7HI8Q9dfT6NoG70DuyyRTn1cB7LIkEPIjC48FIB1rgW_zhm3KlkupJfg5QJcWWVQXVus9vPXiW5pajAX5dl0UAKUy9SclgYRzd3r8lvPQ6P5VPg1JYv3nbygN03LwXogh9xZ09TKrwL5EfnGDrKpL1T8StCTZtPWSGqTTygzwqxcG-5xhXWm2qvoWB1uWpXMNtG9GMZk-5Ssc2tEGN3lwEk5VagKCSHmdu-yUOb4H3LrsGpTVK9fuSkYNEmG5rVjNbsq1orCy6kZDNdWesqFwbVX0w_A-qgue-ltaVA_6_dnKxQ8uRhBvzPTRa_yNUhN4J65dY_MipuQbVOuM5yiRDJYM0CAJr3wN325FuwG0QZuUdDiZxJZ5LIfmgHgCpYqpRKivHd4akTMYHTwAbpYbQlye4fGpykMMs0FatJtB-R9BABmSCR_HbVqXDyOBw_HpJM8j7E4KvojGqkeQq510fYNDP1j6fzldUDrprn9QiesaJwSGdLIBHBouj73OMhcVCqZNWMWq8Nm6KQcPRQSvZWGZ9syml-AY_NDLgRdE7MrP2kjQk107xOkwtvtu3MS206lM5tCoTly1gUB0bDADcdNN8BpbPz8ZWPmWmfbOkwNyVNFmQrR_SmSpboBSMygSL_JcE1rXITOMU2EifSf2twjtoYYqNj5VjiCKlH1Bs2n59ad8fxMehyl_3lOE63NZYmEZLc8eLulqe48bUAZ4OYySe83XyzbwfimcIk8k8hhxgcOqfOKkDEmkJ3MLZWcQDDZXTWP6wbK7zX04guPxTVlcmsV6ppqHZ4MW3xYC8r-712p4claTJWvkOBoHpgKlqx3SNKNI_pO3s8uktqNonFTG7HpKGcfI-Lo4GroFedPjpocd2uUzoWRw-qieWLVqfCeOwM4a4zT11emrIDiwfXSUCWmI3ikisqR78AU1AiZQnDRySvt2InskBeT7zFezNLC9ak4BR8Ejwx0bzHcEscUpakL7nq68wqvmpOo52a-oNxbxGrfz4YydA2QXuPYE_zIg2-AchWCnwbNHGJyu9p5_WxxqODCdHp_eJn3wGq4HchjCZu3rcLT03N53zBqAFwEneTG39WQkSA_P9iXY-AdwwcCvrRStqax6evh9PjC9DCtzmsrhUtIVI-IoEo6ZBfPAOpV5Sds6bozm3OlxsRsLxDuNM4yytm4MhbI283Aov5ljNniZrNaibl4LXeKoXMvg_wpR2LO6vJHeijXiv02Kmcl9RHbQ7AZb8NYnYtifCR-o5WkSZ1I36PMxIQpyeqAwGJjaA7dn7POnuOIODbzwutHTnDN39iJsHoH00FO6BDN2Cls-nn-8DX3rhDqd5qPuEL1-XFUW5DoP6R8nkrKHkkIP75-uuTWiJAOFNO1ClJYiqzByRncAmnzr96rkMG3gWtzpxiCCoUDveay-jCkNsiPrFx4uc5l8YdxR5_XqZBbpqb_wPA2nQbtd2vqGcJaMX4Oh5_8ojhQolQjdphkntimMHIim5Fpj3goFf0NiTaqsEPsvQcVQ6RZ4RCuUhktp8_79FJGnsWzF4rBtg1y7h1WtICJ0NYmmysiuZoakpY3DqueuxlIPfu3myJFYyeSc2kFeuDTMsCGEooK-awHbB3KiAScKrJaOh4ygei0pBmQweb8B_a-yvSKsIj4jPCT3ADtAQJG1mqIzmgF0KG6wdWHhLBcuLMemgUdLHW5CXHJv1prp--hqG2kwZw8zrtFek55V60LD_m3f8sWoBPTLyVXmSNZH0lr_zGKUYNR_YW3ylSwHUfl2oxGpjtQJfjMTKWpxm6HpHqKnFnIGwbGs3r3YDboxAIdOJVuPPcunj_37ati93w0v3tiRJiMMkKu1Gep2_WdjOieI4TpIdqSLJ13JP37_OH3S1iabHXvOlP6HcOBadSOwdSaq8IZiujPdtw-7xlDz4sGjjG7QXQfp3Im9c7W12icOxxHl5bO5-mkxg7u_E9AQhenR_S5eTzUefvosrYGT3-bSvnT_04HHxNZ5kVL2pKYEP2vEBL7NwNq8jGfy6na3_gXkTS-3K_XHMjX2hL4yrzmvCrhFdFeHHZBcZMJ8OTqKfo9TzlczVk1Qty7G0V7wWamQ8cZ_sjMHMlnEoie-XfLL_6L0czwWwHocgiETTmuaGGQZqM8NvydaK1YoMYSUy0S7TZ8hnk2O5a5oHID57O6_Pj68WDHH0he4NoOSOu8aV76VPw3Ce7oQ2PbVivRZbFZVvmL9oINoqCwEqMgsykyKiAc_jaDKfsymgpWzZ_6vUBrsqbdQJ8AFRThlyNNPUX0uyr9LZhSNeIaZRwxkvaY4KwaZYo46DbJdUlkz6PcVS3I4c23QKNX7bn6MrKA5u8bM_UszCjTaHFb3zl5NEs-uUOr6X554rJQJO4y5e8aZ7KpwntjL_auV1vuXEnvQnLPKkq1dhBSIb9HhJp2SO6XI54Ffz0ZTSX5aIF8pOe2yuEdMHrrWmCBlLo5h5uNoYgfzlvJdaYWfZVmxdT7qqVjcYwFWZKLpB3V-O19YVRPid_CJWoo3_0WN_OR7XuY3w_IBPkzsB0dYnGKbVyt8T-gNhNykZKIYzwyMeu5v0K9k8x6rzPZftl4mR3JTueJXHRnSFYp7os54zrc87MC2aoGh63x-9qJZpo6M5G87ruvDtVbyMnxd3KHml7FpiTYgHrdti39fZA0KoUUu1zoaZ22PCPDCzRIB_2tLxjrUG9uwQD_67LMVlZBfAXP3FbUu7rUkZKPm_Xis3QFgfhliVG3AmGJ55RdjtiB0jUfJufgjXSjU4Csexvx5wavk9Tb8wOAWYMOSTSBkSUvb2QI9gQzB-kxiANADmFNGlKzivwQymtkJsNk1EyLuyEJh_7hCI15h35NCEhwpg-dUA8nDaS9dwoOfOqvlDpyxyMhf1q20un8I1pEVfZVUxoKkViQ3aROSk4HZL_ZttUpKlojO-iQLwQStqu9H_RStkGbEzOXSr5X3eheF5vjv-rb14We8jL3HIfNXkSC0Ub2ucCdgMLyCn5UsMrA38NbI8onNrr0zyrtNp4QMgbx0Li5kbE8WQqqG1TKul9NIdiJ6q9odwzW6PM8Bp0iH9JpSa88BX7TgNR3lpQQpIlIb0er6t2l_IdhCKL-bh2Bwgy83qTYUedZQSY00hKdn_xHN9mFPrTu54AY_tnIhE9rHUPvnho9Qg4dycFp1mchb4MLal6RNO1-dRWsM2cqiDo0QDVOh612XbED2MKZunJLkZjnz5NJ5yqPI2h-KzXV9acIdqpCLSfefXgzPqKGjp7L9DeJ6w5SeNDa1LCur4WaFDrnT4qNgVMRBqD-KApjh2TqJDwniIC7H4ZqFX73jIP3tKjfVZ_boSrjjBQ2r8PSyZ5fOEtcFsoC-K9e1stEt-2OvUrNRW_yOFaHZYK225G4yleroTYa7JQogTgQd2j81yS62I-e0AMjeP5q9vCRaNjkQ__vI-NfKNVItUe4W4GUCz_mEXHX9olUNucPvzngnzYBZwsqGuWktS-6y8Y5oyFi8ZKHQEJ3QBsYdlBU43eQTU8JiJJ9OZwsiBHnUX6rBH9qM_JZO58BS319I754mIKEHF9cTVhDcmhyrF2S6MRgaCHxiW5iv5MwgGmCS7gU7eQTTw5eqfkgAKsD8TrP-a2-pzZMLAKHr_-gXpRae7ZaE6eGdXxDVZIcOAQe85HpR4jibR57kA-pIbRNYpXeKaVyZEXCp_jI_K_bkC1j5lexUEYEwYiZIloNL5bFzcQt_Aipi9YWAQqz3F3jClvvZg8OSFt0jCvs2ch_B9BKsiAHLEX8hlPk8Pbp4Rvzw0-PKN0ZHcZMnWTQN-TJWmUmFs7uuMqHrxjHLq7Q8k7pqg-ez1Df7qLBLwSlj9sB8rWf07R73fK34eygAiZNVLZ-SlJPY5al_vqfYSF0pZfc1gmrbGzCPv5dcN8XNo5ZmsOlSLv34Pgyp-8Vs_VAVszBdl8R4no95YvmhJMtrkZK5kzEtRMWGQY2-dpa0H61FjvHevxx16p7u4zTkU9UyDIYXuvY2npRcIie0ve7FJ_dvSYmu0zFf_BXJ5pn9ExxJDomn1f9wzod6fTDwfp2npvAGRpvEoC_ehaiAkv_Hpl80SOoKz6a9lTNTAlCF8XQKoOVyC94HLQ8Poq_KucVSdpHPQId1KomMuFTwbI25ZC3_Qmz2rXkpTI-8cn__s2m0znX_ZyrjABrret0fuZTnyJLxzrqtgR5xzNoMNQdBqHcdJ7E5x-xjKniGxmRShR44OYV8o_Y3RbrPnLP-Bl9oXliRyDIW2DNg6YtANCjXUDYC4XelMiOOApMAWB1QLt633K7VgebRTULZpCB_f-hQsIJp0Q_Ez7ZgPNGeEcIB6f2OcCrumDJ9Ow5TKftDBs6CJb0e-L91g2Up8XQ_ocTV80OTnAdnxy4gPR6kGSHVAuFwsZ84f7ZsJ6VVBhtOZv56mROVQcUSB5na6DXye8D7yvCMapDVpvZ77IdM-4bgg8O4Yo4gYMM-041jjCX4VIyVpv24ILK5to4_CcLTO10NOL6Yovzw9d7QRPz-DBFbUS5In_s42NgRtLfNAV4MpQZcK_75oRUYx56bvvf0e3w1RC97s1cQWO1YdRJ7penPXL9GXvqA2Q9c8sC60zf4E8K4WB5-8OBkOEd527V0NC0_s7VUh0gqayYWV4q61f1yN58boLhvxN6GDVIJo8SbIMRGOsZ4Z71oMC1bIyl113bHsBM6A6fzRmQXd0GYUEmkREaWSwZtM-p8hpYPjZc1GRQMqd5zABadNJZq0oa4-lvkj6cIFUUDEp0dzrTMpJ1xILuTBMnYDnJM_wOtvMh6bMP3OOnLWOO-cdEcNTwmIGoQKq_hBrGGWWKn3PtaqrVg52eRScmFn64yR-bQpq-D14R4OuSWbA4QZz51vSSuJodLXHuHOtUYETSMfM7TZKShHLb8c7TO4N0klYM0XW6-YyKeZbq-2Ovi5LTgH9LzAm762DtcckohG48_0SVSTjw_rPoUblpJIFRZZIFv2u88CWE1VYgNfdq6dHt00iMpC0J0tKY-AotUdH99P45OTRdlra-imhj_AECNwZXctuMuTos0rfm8oB3QLEdIUZI8mykIjUaKJzVgSf8aIk2tWiFselxyLCjrPaj2AmSVW9-aMXGLi54od6Yf47lsz2F4A0-0wjJZP4j5_GQLtRUMSB0Y4mQKd-tSKG79x67W0nJRWAnkSaPpCtQf7PA8ZEUdQ2LfIVupQysBQzORQJqjxblDuO45yQ7_sWNxR1gp1dWcX7NinXwtF2lskuZvAQt0J8RiP4e-XslSN9s0r_yuz2qsuK5zFUy6lXHZLB50FPB2cyWVnt0TMHDNZCHTqUE-87F5gOLYdCF4XJ2xbt7KcmLRe1wt5R7k8htbNYSsGF7eC66FVd0SKKYpAT_3ty6AmhVOWE0Vz6oNkXdGDPJNM-9MPY7ZuUz7lOTqVuBMo0tJUNwxKVcwhJsSdQkX_IHWx6JWi4mba92LBdGilE6Njus6YwGnvEt7627LxBwHtTcl-PpiEUgS8c0HL8Ikytk0Z-nXg8yVNkJxnRP9jcjP0qe_jS-6uyDMVBa7e9-7paVWzVTHP0rxV1RmwFrnbbz2DMXproFKWl2h-Y0h59XGxOV6HOd-I3r4YViGZ4Qkn1LYZdCAUwh5xEPg3ZTxQZs_rQZa4hL0kC_sThztub4LrgoS2w6qnHN-wIUiisSgp55uwyhE0_5LyPSMVSa5NMRA1-OwyzeZNFQj9dd1TLMPoKphUaj5RVdYaIGWMf3u84BiYygZS_9oBJORS_OP86F5pX00z0o8LbU37UiDl9Wk5xG0c6RcioyyNDpKeES3To3kb3Xz2R37T6-M-f4r3jusZP0jIET0glIkzFTb3CeaWpf69nJiepULO7TfvQSn-6gngor_pT2SJypusfW0tpcyY6UDzzWre1lSC8NZhBKVAGUaxWvV75f1JtvIdW-qlZWnJwOvpGo6eRsltZuQSAIZV8N9QjrGR_Xr5rUkidYVb5O_gJE7O03wB6-_en_2janCUOMmefIbxe2OSFBdEdXF-cEiXqjmGRxS9ZR4u2uptm_tE4AJlQ408kbkTR-K4ApLMtPs6zROmEgLpZ_pTIrqnEpNXX_2kojQKxWkozyai3w6uz1yK4PWu6489tpSpEZJ3RR8PTjWPs8KjrgLutwo4gSQKdGwjp9Nj0sOe3ldel60Njql3HGFO1Twg2UPPEeTU2RaNobHGiEYc4wwBLOXT5EN3YJCX1T-UU-7cycCpYwySXqT3F2KqvGrtd0OkQI7iUt6c3NvgTUDF22hIviUu91JbiuYpNc6WHHYYG1FwMsyiOrC5rOoo5Yj78ZcaBtPatK0NySIwOXMdYLYOLuHTuBvg5cq2tJmwA8HP0rbFPATOkDw3fUPyZuycEkb7y-kc15KX-u5ZxjNGcCWICcWRfftSnJ8rZ_t6eTt9PA7K6aKU3nb3LFTOFVvXD-eugguC1crpnE-W2HCuWRMLi4Ee3J6-hT74e0L1OCiYw4UHD3SZ7XiQC4LPIdEhhFexfZ98NDOabo_ke-jklaLH0h3rW8D34PgcJxyymyKLvVSxC3hE9Dfnrco0oBYOd5812nj5T3vpjGCTtEdS_fYYZ_nIhoNQwPi1WGVrXTZjQ_ySAjtcGF8E3FdhGkj1qbQAn3IywhjAJiit6a0blaiI0S5tLJcxQkFpZSZ2XE5sPwY_OCA5MVggfL5Oz7cnN13MbrnZdthOB3gWZYzQEU-Ec-XDE_d_6HcZ8CsgEK--usGcccUu7VBCcMcUwcYaVE9bEH9V-InZYeJG2lins2pZ20Tuc5-mKQhh3frYB-1_zsV7xbTBp6Jdt-N7L0Q-qN9HwCIWg3Lnx3jXmDb2Htrv4D-NB8QnNYE1MnUhidoxNoECqyhd_3S-vxMOZuwCY3kxwgT8UqLaToeMzdukS9hoMxhHRqc8PDkEPUNVYYbOHruN02vq_n8dU_CrUau3cBoYgvNZN0-u9D3QaQuw_zNSTCmmDzqJESGBPdk-cVySjbmbYFcn6KnKYp698aWfyiwVi6G9fyHh-AAkPmLsfCCqMDo-JNOFVU7ae6CxiBxK8-t_VxVHOaRhE1UMFQt45hQyzvu9DwEsUSqyll6GUZjq8w6wK20CahI4WghWnKwUhDy9L1gAIpsHIHYivfFPj4HcChSsPnw5tLhriS054cBUPOi3KSrZi0XAvP-vNY3-t9AwxkGhaOLxuG6r2qgiV5kB5UcXZOEXP81MStK3L1yhVM3lOXbBkGIfjoo62SIi0WzaBVg0pzOkZb9z1Y53goLguNSgaDejkeqPUrIu6EFRbzwj-yvIJiTJkjm8uH5Xdur29P1EOEagsxVrQQnP1t9rWMGcAFFQPFtnqrrLiLeX3h5b1TVUZtJqvujSU7fe2qyUOQsD6-GIzk7NG5x2qIe40KINBn55R0TYuzc-BQ710xpMHtRHI7pQqdqhLaJtG003HdLnGJiVwClfewkl3wYVrGlkWTgMbbSyNch5NXtJV8A97n5s9ue-nLIlfu82dhUTtRS6OtjoRYrgBBFcXrQV_YiK9FhZK37ASaE1_KF31LxwBfvwxghOs2nLVB8lhpNEmsStoGazSv7hKOXQUCxEViln-NvAj2yHyXOvWdim8e3gOzFkBIsU_ggQ7JhMe1K8Fvxo1dS3ESYe5KlicWxslPjDh4ekxdDFuvTANmj943g7DQuNl_zqqSGkZdBXAmTyAxhYoXUf-bBAHhBc8VAD29iLu5jqSaO0YNsomN3tvDDsJjvhq9OeZU-VbCshdhF91iQ9IEu0C0YCqOYj_hGM0p2jAshTG88RT4B59OWPe1EbdkVjUAve1rWBcgXOegfp6G_kyfGxL1mFDyWd2_9CaML7mIsJAOKZp9cc3SeGBVbpbTOHTrI187U51BelzKdGxDf2ndlsGsWRTZEK3DQbmb0msANVZYPnLro7Q_gZnp85NYFn3Wif3rjafRSaYXJmSGecG8eUKUqrfnEuP7T9HSL6bursYt05_JWvvTQdHg3MiQA74fcBnr13pA5Ln5FTWFEouOjXBs28AUZlYlD85jFHopn8iuWKYLI_JvljPrkFTnPqx4m-LUtU2xh2MsVJ7rTSPfNcYGzgiTgxl9AuEB7xmQ7fOJG9UrWSlG2kCwBRS3sLVs6vxAf48r1fRjOIvrobku2Zovt152vkAvPKW-_n95wEOUbdSV-a54EUVD4GZHYn21Tn6A1M9X85TNWlpUc19b3nSBQgTds-3HsAYVsV9Tl9zeHz9qxxiPgimtztILHsO8dZI2Asu2cJfusv4Vh1TSrcvjeGnr24Zwg621hLbzPTX5mlXF60QNQU9U5NnxViFLuprx_6R1oHqpEBO1v2p9T43aMHSwdb8UIcbpU7TVBvjssnrg4itR5-NYUmXabq3VMeDXQ6ZqDpPmtQ6vXchUwsgBLXJAuhia09-a7g1D0T_-Lvk_5iUlfRuei7la5PhGzkRSfox6LcDDmXShWr0EghxvNfSZx2r9ZXyqpUJgv8QpMfkTiTUA6ZGJzsyg1alLG2R8vvVkraHNPZzKglXwIMCRdd136c_DNhie_eTOKM_PxMPy4XrI1AimSkAIkKWZTFLCk2HSDEY88XZzKl2dREJagZrVzZCuaGgSi_Zzl7LL44hNSTYmhmk6rSaWJO-rTtbV--fddAWyoyRwP9WnKk8ocDfPIu0uD9QeZBALmO-LrvfhuWiQMm8OwNZKZJjTLE7CaszJE0dN5kFcY16cTonnxEMpQt176QxdH924F4BrFgQ6g76lMlJz6EpW_f1-BaMKP_K2pYt7BVygm7QwV9wxKP42jR1RglEj4AI_gzFMhPotg9R_pvTElGB3BkjFMIeEW7am-ZD-u9pDT6tuWXWlDmxImoY3dZXg8dVSWALhgvZ4-EXixULIb3cV8IUxsNIU_n5kxKTYb1KS4sTniYx9RMmiQuw7ezcfRNyLSdHrUux2XcrjF7UxUvvCP4vEI7HbDrVpftlvSwH9o6zeqsJhiX_7MIJaOQEcN-SBQcEXJxJeGjUJedOX2y5GQvYPCSqT_ktQn9NSE7biUbO867f4m-4bDEWN2mm9xOodnGbOCe8r3c6Jc6cdpZUCI-h5F_Vkt0RZRLiK3rGSBduU0NlcD8Z213kHSy9s3uvpNCUzBbI_DbVz5X7tQZk0ASGDaYxJb4NwTBPv7fovh2b0OroliHbEir7LCtmirKS1zTt5BdCoJAzQGPy3O3aNrQLz2nlYICDB18UFk7KX18MwykPxw_LszcIdXZ1sylXhGvAVAizVxPeTW4ynd7vfabZw_kuVrdvg7jTUQCN2ngtrg66e-epJm2vsg_5z10i2k9xWVAgemOPEBInKeuuZkze7e-X2ZeV0rF7V7zyaTa8zM2ZlGk0fWivQSH0-4RqPPECkJI8MH8zLwmvqDTt5EPePjEe0KlSp-ygKpOXNeopM3oRmQxCAVLVWURzCjWC1cH5rOtEFxLrG0B7dy3gxdQBpLInN05nRJwQedd0v-Yp8mWcNeqCmHx5vIdhYmmidOH7doaEVR56wZwGBoL2HKd5-NotiF9fqCKALYfIgxTr9uKSfBDpGIc8zu-lWyIiokelF5nhP6oHLZuBR7K9DxzkvconfgJaB1YGn4AP4lBMqkIDH1q360cgmGf078J8RVTLUfaU7fG8ARyHaqgUS2y5l-PR4prHOTFlKLcIPPgumAnsM_fTvRxjgrlWSvQTgW6engsJ6ReR0Q-6KUjavt2omCs8Hzd_Yto75QuD6N93iWmaKTonXHpvZSrPwB7iYc5h1UZtrCasvyKd_-Ygt1Lh7b5JRgOV2x-kzI8cgpF0H2thkDcrs_6lN6du7xJHfwsIk-uIQBsWg_oCqWRG5aY-QsnVpdOpZWLZZuAiucKd0deMhQy1oHFc-ezq_rnTh-CtoQqkFaBWdunzVZ3WSUs0yhLasoPYjCem3f03n-THrPXC7h9JNHySZpAbDmUptgwMTeerT9OpB59vTMSMnzAE24nNkiWEZ0v3LawXNYKoS5tKNAjf32jFwwHwEHmYAf5xvgEtiUvMd0m00_EUUM909Q9kq7clOC-sN0h1JGFkQzp2I4wKkdYsYl8zNVgm-vf_YY8pLmiB8F97epxIrlutqoWgB3dszL88z3GoCQMYRH5yTl6OT4n7sFTttdCQzf1ADWF3YaD7ZcP1dpF4TzV3Vboyqsy4P3uZ3Bl14sboAV0MFviERLo2AkaL6g1s6lHMHbLXagwZheCJl0KvNMiIurgMn1E29mNPxCDO6zieFoO4hOsrs1FrAoZXPsWwDs1oYbL7e5w17sIC8Sj-2cDPFGuKG9hyqzCQrGvEIeIEzhXtrw1YFDIiqXLX3dmM4seLYF9p8IhwEXvmcjTz6GPFSjzjYX5Qp04EfbbqE_mzcISwiLlvSevQmm-IfBbfz-p7mEacXjvsRKjy_195z8ERCqsBJU5So2PYFz0QWWCPji45l3WZz_sE4tXZK-aebdNmJPKKTc3KreSY5Rzao2rS8rO8phB7-UDLlr6IKmZQn9hbxDFKQ7A5aNpmzuvxd5lNasPklo_Tyw3mNxHn42JiKBgEP-N1-WB_iq-i2sz2BjYxsf93lRr47PUUqOoklHzWEnWCagSIF95GU4YNJcAoVcadIPxgGu-KJhatYm-oddhDH9UDRyoTwyxXhRz2EiNNdv6CnEMAblvtWoPzR96Lh1SsE2UXpv2KbNC-vAXe-5tBsnwg5eYnlMqkJpyN26w7i6MiivjmT0FcgByTrs3ANOCU4lUIfV60x9rSsuitkAT5KMrh1MF31kGb0JAOnQwxjGqe9a6dadjaUI0CS75KjktIYRfWDMJOn9tadj2UZIYzFgoECeLbcUet8Kh6O5DVaXfFuJFdzVjKltkEI4ybDcxpxZ-yYRzgm0jNomN38uq4J2PjTJVQq_OYLqYCdjaTZmOaqMY_W0c4IcH8xApS0A_JukLyFHnuoq3mh-eecbzUDDYspcaTI3bJMvnH0bydvnlyDiQXs-3IZ6LKDv4gROuh8h08DW94PazvlHTZD6X_Fmu2BtgbJzKVdTCIdVl3GiovKMIkqns42f3I2AX8lXKUAXWUY9WjyrUd6yM2JW63FefiJ4YgEf7_yUicPKYCzo51rI7nXIC5PzBOHxo3INkorcaPPT9yTxmj0Onibxkc-RoZD-nNuuM082i94Qgg5CLhuU2YGP0a53ax7lVsPzzMwWxJsHfwGKd_2muVpypKW0ucX0bz7p27NsGHu1LcNAplng65Sd1Ym1RFFrdYf1xaxsKOzekXxbUQPoTFAWE6zdLPvuBNaU6FvNdyaFK8ugDCGP_2PnBeYGuPrCo_UroRPCJVqIV_Z4D6p_HLQ_6ZhRramaVz8n-B17Z1Q03tUKFiEvUHpTrQxatHY_aa7r_kJQZuiSfWwPKavgcqy2zXS-EDYJU5K1DWpdDBDDEMCV_ilVrVWzSYDjGmJGQOtRuHvCdpKcD4HZ8Me0au9_mTrPWL7dG-iffq6YbM69rcT3hsDVFX0E3c_R0MxboXpoq2_8PfB5CkMYp6m9DFvILnnHX8NaCkJy2031rZdXVHVS6Aq6tkBqty35Yii4JX_Jf6ADRJMmF2sQaYigZ5BfhjR10weK4MbDiNJJooZ7QGNbT4e79G2V9TGrMJ4-Gbc46IRlxUIWyeiFWbWxcOKFahwJKdIkZ4GTdANX4v1zTdo4XaspWf7SO3mALmWaRSwfbob0fLhXW3rp-DWrYjP60Z9HVB8WH_bRO-c1AVZRksbC3ki0Ydz4ihPBCG9dM9REHMEaE59f0OgqAFX5bfq2Iz_Oua-iwFNusCz-8tEbNaDvXfvkLwZU_LKOAGrLvZ1fy15WRiAte7dMs6ystSPGfXUNXEP9n8GKdsJhd4ZL0FDYpBdqssOyEXqnRJ9Ut3ZP7Sr0e7ritjqFxMbgqileeEdj7gqu3Fg__57SUom4RwY2RYOQLLHRekD4JJK1WXRukfLnF4mgefk33q7bLhmxsTxraPIz2BRuiOlGNLQ_l5Rup5IiZJqbxM9nydIGu3IMoJANn8VbC34PPnBWoMSIqyvkdkM_F-yW7kfVZcfR0ThjyEE7FE30bjmhdgyvAJe5aAV2EYoa-4nonZaQHkskM-CL7WjgTk0GdibcstQaVdC21VEvy_T2eswfYtcKc2N8Ce0by7-VYiw3utl2iZfgU1uA5z0oX9tqAbIiw-Bpp1Vt24yhAMM4DP1H2TzEQgqIVXpAOxb9YPOZxb-_6EPXljbv0pglxjBsDWCKnnsF5w66tXvxa3LGlvczqpozK2MifR4nqgPzNhm4B_9p9Z4Be6Qrdh_nKlg41u0llXEhUyevrIPLZsYvBqUp5ptXhfQbp5XygVVp3f0h2tO0y8N9kZ9prGVSlLpY8L-aRPbRhBzLV-oDpCTqNu6kxAtpDTkSGeQcGxBoTMyS7WKM81acSvw5sldIxXgvmVZ1Wi27_DlKyXDoVf8C_eGNvK7TUPJ00SYnsN_T_a9NaJf-MaeFT2f4_1PfS0fBgrq9ow7X4k39iwuoP3p8P_Hrcta-JCWYR7NrYrXxqizcQMZnwUF1RO-D3ZMJYTrgUDR7Qm3F15sidQkT89095EaDzh6cty9uC_iypRsbq7j-ttWNb1htlSeqotHSjiRi4Jae2QJVOVTaw5v-jLuvdxeKdlh3jWdrtQYE78GlmcOxnPaaH4Wo7qdb5Ix4nVTvnost95pbzNo1s24QhY20IndV8keOqozQPKa3FK2UGl5kNqiXKU4WguvenQXtbBlI6aZCGLcXVhNESOFCPnuNq6hM7uTJR6W1Df_rPlI9AHKwkq5IGrUbHIYBwhOouOVAPjhIsf5w5ATpeDVOc5ur6fh4XbCcc4mYGkul0AiW_g8L-JWKjzzcmYZuSsy71xQ7Sh3H3LfTFF5ZtDe_Fqw9BDxzmiGflaT3SLORPnnuwxSi0VEi66WUDPLj2LjDrrwhYVz-zu4UEaesE7l2w3l9Bovj1CbBF5MQ-UrzpDNCxcZG3I-pzJ9f5a8guaIiMuHZgbPvJd_TRsTo13N5e-Ay4XFD0tNNL76iFFKatnGE_YlUkF9j-F8qi-Oj1XAzCfMWQLuZ2a1dF7xMZHSLb5aKv6JoKQ5vxq6QtKymEJo9JpKgpeOJ80526H2ygn34jlhMaBr9GQZXzbBtCZkmhYWWPlO6QIimKbxvCmCUiwA7U1GumuTcC2FYur31V6jKgsmTF2zQjBZktk4PmW1S2zbSvYA1lUF7h1lwI_pa5ualivUiVAwC3wsm2L9eZNzQuhe2zGdCgzx_ntjavJJ3c26oZ3GHC-lV7kZb2K1FwByL4E37zh14R0A9HA00TCc1fZ8X6Op1yiCQn9a-58yblsI-z-4OqwwmcNrjNbXs5stKAPKKU0Ie0C4bD4KIbONv4ohvFgjYghWgWKYk7aDXXH1tudaHBfUMNDQH2J2PVtxbfziwPhROeFxGhRv3GAqj6i8YfPoS7xPCOuWMnSmQpuJCJ7Z7ebDb-jmRpJeQgVBes-EnwwudsBvaH3A_npVkOoAHnajbZKCHsFQ40hHZM74zrYN32b9Ug17LF9gAZ9DHRPSRd5MlhPEPpX4M4Wp6Yf-FxVa-5Wuv2BZQ3PxH-TTUtnHTA1Qxs6ukpLplECCPBx-6M6Q-RLDuVQ7JtUFOl5DBpBrRDL0Boqr17NCuq_25OS99pvTh_Uezigd7DyA8rY0V5igcE0rrruxJEuYRcArUi_nl-lBTZJKJVEAQJ0GXcuoowN-PA2I0g_p91YQini-CgYIvyEoaCIAbGd3TaJ2e5JmD60hOdEwK4ddZsASEnRJu8hSocx_4MD21j7rMNXFC9Yv9KpPIbcMHZ32PJ4wPefxJ77UEYOKzTIK6e09I5nYcyhbx3Ml6AqtC4vOYzQR3gV2R5dcb3Q7nYs9juF_HSvNouuOJNIkHhGVv863akoh8QmXcJMajYun-XipGcXDwzcikAszx6Z_-ZH95WThDDX0nM21XhXbyuIfSzecj0ZHNteszG-3w_v4CwdMp07VWHARrD0EXnW-eMmjUHCorRoluUa5W46q3iP2Vo2mI1FjlZz1EyYUW4GzkLy95GcbGq7Nv4vMRZyL8fGmwe7sfY7JByZVjM1K7vewv1oWOicxR4VP1Yez8zTOgIdA83Q44UoDk5p3VVxZ-aZNKc0bYPyA_hYaO93EjatHnHKrKop2fFj-QZfN7m3B9RROBlV396Q9vLhqFO3EcxRHHkzyKqNpPkbOHTnaSHoiagutdHJUdDoAJKBo-jOsupXS72_CZIy8rFAQsWIsl460cNPNW1pXOOuAQC9WMxfM-Dz72YU10iMHiXmebWPlbT64TKTK1yq632OIGDVJPq_lh5zi3_S99T-whzuVvP-2wjurajBC_9RfjMplvHsUpFOZSzPr-dTuo1H1rEG9sUQGYpTCQ6gDC7FnbgKLhP2QKkbFDU0OyNBywE6xDDc8SKXM7ERtsCsPH3VwzIOCUvGv-eApzSiQVkh17uFKbgAEPOF90azRZilUqSUnz6ejeponKQAjn2jCFoV0p5prsSzgub5k5EtTO-xxBGVGbOJWmI8reZWpwqMtGG3hYicjiYcB1OIiHyDyf2osNd1sSr67dRxFec2qxaGqtywvQq8cog9t_9WlMiEx8nqV43zcLe_5oVnDe9q7cAwxOYndOyMRXWi7Qd8fFUnaLT3GpuzAJ4uZr0kOH12uy_tbLRmcz1ZevGXh2kIzCko7g-zb6FMTtZQ653iTDi4bCu4GHpVrb_3d7iUGN1GQ0H-DRXINFjT04C3Xpgvb_GqC_F16gmQMlBkYqNk2SzC6KjUz9uN46SoDwhDYDbM0m0V69CaH940U_RNZ57D7XmuQNnGCEtCXtc3LyBl7McjNVTInQcOUqiUstxLxSFV_L-2mcfLKpYAPvhTTEJ-8BFp1GbwtCh5wLe5oqCS9xPb-ale0jIVrmDZ2nFVhUM2TX1ZxjXUy1PxjHB3RuH4QbLgK2qRSW_vliPHJRMOy_v6LZu9QX5XGz0wKy23qFx1e3TrvpOZP2pjG8XNmWgxlXGleKC8rs0VAj70pfwyW3qKZw7Qui0m2Dg-FBowc9HPricCIhI1ZoDA_IcNVFgchK7YR4EoITZqhQvx8dZ4JQJP1fqQuUnibjmqCGOEKsy4XuR2wXsue1_Q2CpxSGFrw2lMkCjPIwl0jOrOOlcyU1zm_E5jMQeIYQqaq-vSg9oJWwqHhhca4HNCvTmP_sK8JdV_Xza_SvCTJOHM_u9gyOKG5q0CoEbhDQ_boVIzhyMvru5JCI66GKglpMf9fy1Ufs9d0cIaWnkkKco1z7A4Cos60VIDDKUIesT39lL2aA2YOuQAUZmCQpGs3QNhF7USYv8K4KthZveekcGkaoYFZZ_Z1QjjFb2U7z5SQyXY6Raivfuzw0_6Ja8jvDIG20oupbQTia2uKd47A3_aOlanNcaKvmJBLEjwQpO3XmmDViWpgCHv3YK8AnGBTvhsLmBEgosDBs3MZs9bvsKnyQk8gM3vSWQQhqzVUJ_fdjCrJxms7GjiJGDxzlswWpFP7nGVsVTWp_7nLhQgQS-U5HOiN6WaOU4L6_04e6IxnMeEYw25XzAsS1kfoCzXLpAcrHy5lmzRAux5sn5Ikv6dQ-icy0uEzgM3RbLCwL-Jt5rLSXVqhhAiBk6w6MDs8HrIiDiP9SP9cKZilITLQBYd7_xd27uMg6cYC8k74gkqXFhR9SokQtD4mBdsHSd10PpLbLwr7pFV2cxtN-jAk2Ubqag8Tw1BcZLt7SbSXjXKniJhHYQ95fLoWPlO2Nhd_0Dt_crIzrcPuFVfTevqz7ODAQxFQJlZ339mfsbm5s0bfAPAEGLzm73ns6NCLdv_Wjz2fTdQ8rvFLnYfNHR-UGdvjpgNB2a_SQTj_EsC77xiRmdFb78PU17Lg5b_kjb7bBjaPnGoIWmsVP-Mn9dRzxCXZ3q4U-j56UG6Xc_SBVfhxWINBw6vRP7E6n7d0WWWGu9rqUOv10O-3qIkG84eWr4Fegy9yd4BSL7ofGcg9FEB9o3s4i59dCL1nqG0FHg7GMVLztWEIu9yqIafsBLkPiLO-9bJZAYgL16Ttyi2je2vsLQyClI4Zc9tWG4Rji5cGX3WMS-ctFUR1dx4QGY4vEatPJVyS2sGI9lEgK3WrkzhOk0bXgfmU76ALpbF5BSuuSzaT_sHRSTvS-Ez0YfBE6yuCWEMYsvjTRaPB6xmm3tT4Zg2yQVKsO0ELzRatiXEzfUDbnlam8wNsTWyfRXNIPqTL3PqMzdzTnC7v2qtZh7KCJN-Tgi-7SzWBcEe5VkkTjCVGR0a44SVhRcA9Xm51syBF_Y3mVy9-DAryk84kNmbrFP9s8HWM-CmfB1ukgNgU7_qHokibLRyIN-K9UuDvl0n-xOBI8Y04GUNNXnILn97HznkETAAe4W-zVJ226BXwng3JY4DxwZPBcQpm9BK_Rk-2nvzCsoouRclGExZZA-32xaz80-sNp5SZABYDATq6JVQVkHr3mI2r0QFchOZ4dOSN8tt0op3xkn8_6NJbEk47et5zQcPXF0dTdh7vMHpZ6RF1SJf4U1mZp2Og_WKC1OJSOOtoQEk1gx9BmypZneli2POwAoC0X2vQu0TMDdnZCy-7bYMuMe-w_CuKyrK8mTXib2tVga5Rsrc0iSkjfschzK-N0hx68I0JQJfptiWYmWxOXHWYS7OFvJsneQx5Q5-rZP-gUORZ3rVH_9PLcpzf2M8DmZFRpeKYFnSSQM-WC8SMXfVkdX5Wg39i45Z7bZJ-fgRRP__yJzekY6Wdn0xcyvpkeZ_OJ3wPlzt3sD1otN7M2Po9umHK_5rNtyKBzeDMExh35FPpFrbi6iBWsUGhH0MDtWXoPSRKRhw2HRwGFm4hzW2Pk5KMk64a3C4Mh7tCz4-BphPtkeJKfkH0981Cb3U0URmny9PAUx3fIMB3aZhVr2IcqtpwkIdr3Jm4U_Cc_U6bxjfe3AQfg-vTVZ4DG9ritb5e-lABlsKcM0APFJ1MitB-Me5yH4n5WF_E7vc-oFNji9Z2Fql2bHQTUm76i76znsVxJm5sEybQaL70tGysXsYEllUQBLvBqGoZtONsJVmm1v95eOBk_FBzque_chWkMiM6bkA-D6ZVaWYQ4Sa4IzkEdi5e2b8I_DWVKyNiE98_Vk5RtYGcRuGHY9oPMJOgk5qIVyjNkxGDVL5hVZSyU6NhzZClmKFZzXm09S6cOkL-psVrVX_7OlvON4qxQpcJnN9d562hxy41vAo-UCqMBiCePjlxLbcLXlFuSyjT_saGd26oURBBgSu3MdKmjihJImpaakKiNPtdKJfpFbOND32IVBvHJl-CEhFlQ--h3Iz1T6iiwfJ5PwLmcTtFfHWUWg0C-e8On7koHPw8r2B3-so1wCTBFoLVUziBT09sSwhhmnkgdd24AV155pRSIPRtMVGyJBfmG6mU-mEU_Cj5GOKM_WR0_3Ta7UflLZkGrIiEU10RNdOb-5V44CyK0-6OiY7qg--uSmBIp-IL0ZYKi5O9Zk-HCtn6chC6pG-l6qGhMHma_Q6JYDevikbksgjCKUremngTOuRbRLEfLxIksomDUCrF-GBflEo240QM_9NMMEOlh-6d5LaAWxgQNVDPYBhn4gdeseLH7kyg-eH_Uuj9Kir-9ptuQnBs8lxxXbWqyJnX3VquTzRekvjbExeql7DF_t5tyRxYkSrGIqbJkPi84ZpxtTyGQYlXHvmua0Wg9Wnx_c8o4j_A2adY_RLpLqlA7cZaeWmMg_TckQaSn-BkwqQMj-fCP65nianRpr0tH0ZFT78XU-beSzFeBxflRhMrDRyvxj6XN1oFig46cBOW1ow5Ohea57wBl5E2dkkCaKPDDJIBMSVuxAWJlIhxc9EoThYs1tPc4rVDiCMWzSyL2nbZg3MZlqh14XO3VSpwem5erNma0w8rhUwxQpCIr8QKcQxyyPPSTq2tgJLQP5tUU49Rc8a4DLstz8glRR0hZa92vYSOfjeh_uibBymQIMzhfhQcRMyMnNM1Joj9Nlzf_qMyiLgk8vz1jUP2kD_yC9zF3PG7BIDbeWXz6NOJDi7zkOhXtPS_mUUIGYBSxYMuJUMH-GTfcc_OLj18K86hjqwK9naWaeAT4mGpCjcX7nPdTlrqO8FIOsy3kEzSZ09YJP-AUprUIXdI8ePRKP_iGQO-DrenOr93Dyc4Fj5QVN0odtKyM9Mt4XwolpwnHJo0krxFM8IMWqyFOcBkhiX7Co_-ACoB_iqU2ci5R7sp6zaBJUXBpQLCMPHD85jeZsMEv83_n3J3rpBeCbPZqPwXAPQWQaGjVF6V3_1Qha-NG6o5clnary4Gzp01NTrhVKXXII7Z3Sb9Ezc_2kUCvW5XqBpRZje1rUBLOBl7WMRQ9jAgyTUK09Vc96pfRrV0SoQO0NQ8e9na0dvGRVnc2XCR1yLTTg6WPMgiSqj0MWOqM_9iGAnNzSEVXIZVlwlCxyuOxWdL2wc1XSlPxFdNIIAmfQNEtPUNhfdNCipQgAXu51G725VA_jHSIR1_fKayTfIUQWR8_8y7irmHWsCMYLG9Mva6UGBTWmF-y8cSKi0S0NuvqPvAd8v19a7swnqgXzPQVuz9bo9c64qeGNn2THVP268bSfoxarERRQpHj0goAVQToH4k_eMQMamY9WO3GuvOiwNAYGt7xM5smqBGMzYB4kudH2hhlu2lEZtlIwxy87un6jWG5GnludFcXDmOBeT-H8R_utoWWJRGo-lSkpGAmWwJckKsrzQ7DiebPDNG5ep6rinpjo5hYw1PgSxQTme-de43UbPyK88EIB5n1whIMTOCY0e-cYyRXK-SgYuWqiqj0k7fRHvE-9FM-L9HGFql8G9CEdigEyQ5jC0iCZV2ezfRn0e6Y65LR4vSmGUr-gNNzzpv_cFRlr3DUuYVDU4QHys3HQ0-VT9sY7Ss7UCIIjtYE4IExOFmNkLky95tmPc4IXnmAKlp9wnjOPE6BRdniTiGSKTrAR1yKMBHwqf6s08FqOMFrTmH_6G9AcH5fKOmnSaQm_6cnqBJZIzIAavE_ZGy3x2e8gxdZAf3AWBA3eq9yy4_7jiXHFqiMlMb2L7Ale6UGErb5QEaxwHBiJ6TrUn7krNVsyU7yel-cuFTj5I4qz_S6vrgNMCS3e42H3OQ2m34x_1qQvB9iKf8m1BkBk1ZY-bTF2GlWWuq5ScGSiA4TTti4EqClSVsYc8XGAqXXMaoyWrtU7JMS31q_cW5_fk0UbmEra8YTpgfwp5CN6KZmXikfPf7eIlMSapoZ9Cqd6fvrLm_lOKbJf0fHDxY3HhclFfwycM8_8vmpRmaWJ38d9kVXwy2pBt-6awHz5fZPxeDV8K8iLcptj4W0iDoCwPSS-unatLenQAKz4_u7_vnm3ZSXcQfb57vgvhm65jYmwr8o00pZqVvMLgM7S_lbki9cM0sXMFLOs4BG5WCqzOHWPAHlJKsriYcOOoi2OcDq7WqZKy8b52yXQs2FCYaiSANVLXYAeWbVWOdNIXH80kBbaiBgD6pqFbZixUIX3Fwi1VIRSlTJEbm3v1IPSoOeZ1PhFKP7n6BghjcyiEzyiA0dkz1HKoazCSWKf5XxlkaljUeRTn9yQg6b_oKFlBzErTiao8cytrw5wyCtv25HgsMqX-X5WImpxOJIZH3UhSAquFmOVTtCw426J3_66vpAfibtH98w4KloDZ5R7TGMR6H_gxFF3_HXh61w84CD-7FGpOjxfP9SuzsbSr0JPgoi8HGQlaLaDfogCji1ZpuCWax0eb0Ej71-MhAp5p9QElvafrIqR9DVvvPELMvmih3rI5MtudaYZNXLIpBoWVbU7R0aGFfKk05qT8zrmJ31Z7zr4c4R_64FqnrFeQdSknsDHVmeO7PnXos2OZ9CHbHMfkk0_H33M9dEfn1mnYfblYfqUhZFKxR4Ur42Dfi4vV8hlqSpB-glK5zf0XuivCpnIzJKHm2foINPdBjhA3e1rsb_6BmEHjbKzv32kNGSDyTzc3xuhKdX6_3A0EClgSr70q-QKUs2xe6DyV_y-NF9nmB5eeIRtGJNZd3nNgiTP9BKIINmDPEOILza9HVacgA-qyPVAUppNvOZPoC_KT4WcQa_amxKWppDbafJnBB7R5btEkhqziUjgyDV8arhOo1ELntUC_kwbldtcFArG-ZRScg_KI7P5vTGAEynVGO8qfdil-jwtWKVnWg0tXl89a2y5id_8TEmcXI5Xq8wuPvbzhTOcQrMNuDAfXrsy_1ApmDEBu-ulnKw_7L8g86woioqRKmhZ9d4MkEOVveIvwCYVSoURE_2xT23j2ZGwkoGV0SrXB3Vl99SSRP2IU91fkIRuQmVaf7M61sN7d2KYz5O5vtpMpbXoO8jgsLIsP5gjRyY0bHag2M7SCsddRX6fnXLoy1dERboSoQIT4ERI8jC69H-jnnlwfafAK_uJC2oR_gmQhNHiuAbWAgeR3jLXRg4g2Ak4LjLBneEWaAczF5HC25waK3N-F5iufHtXUzlZN-iEkDc7Bh7q9liPaoIhgBI7vWLHdZWgM2Fx-NAxIQX5sjzy9PnxBn5zsdZ1bzSrOFtdWQlFdnFK0kBXjszB0t70pMRfOytm2BkexsBOigVc-vjKTJZugCIFiNjijw_wnQ0M-HJD_ligm7EJnGo68gsEOAa2Y6Ub1Usmhc7hC05BuSk2Ha_xXczqgXAJre0tNBhIEyZxO8O45vNKqBmKQLByrUXOJbTmteku2G7_Ms6QImiivCteRTfM9c0tnW1FeQCijUVCEAxDkyiLy37Biuk2yiepxSU_oDUGceD--y0rRVZiCads8jnXsc-9Sqw2GDekJFzQSkVySmt61GRqJxq3w6mSdX7X-mi2bMmE4nKpEqKnthLVYRn1w2MJfP2p11i71AC7BcvlYEZUM42-PoJHjfikVI5szQMuzsZ51j0ud5_zLf6i-dOHzwqcQjOUzONki-YM8CLgSo3ENr_hBJOHaeKAv9X9EfPOarLw03lQVzMjEUvfClQSTlwSuEedsKg1gYYR7_hY8FcIwHveQwKczcNnAup5xwaGMoi5nLbJsV6VVIfdgILOkWwBv8j-z2xkTLki_GwzvVWU4HOI5gMMQTbDn0hyDCBPAUrRchFLtWxLwBlA5e4QiVgSm4JLIOzgu_V0clW4fVDFftiKEnDglCkwGiGySE0NzoAFmLr4VhfNT9Sp5y5dQ1ZLGnyMHoffaidIun262STHnSskHw1ctiOtwzjYYS5I_Bsa4wdasXoCHhhz8e8GiLkI9VIy02I-9VxhCVrQoe7CHi2BFV27PHgcLUJDXXLML1uQqpezJHFc1TpwCWGTrwWAfyux9etHzksaMf1av4C1KeKFmx-y3X_ItLfWz1yxkgSz8Dgz7_93p2zEa6DrGQ3BpwXtGQsHBzrq_0MF1iIbSQflH8wn-yL0TdmWOwsygGa_et9Z_DwoIS4aaufjOCQ5l1vkGgikG_pFnn9y0TQqSxCr2yH1vhZ1ZzpDZBYOPOkUH4depjL03K07uOjBbLYCW-JR-OW_GrItQ4KfauXHg2D4XsGsPX9ARY2-XtHwa69uSZVWOh0G6USier-YcJOFe7baSro29VkZP1DmWNcyru49885cOPLnzn_174--PXA4_SL191STrZvbxazFw-E1UWmmg0JWE7wpnDgayCO7Okhydor8WFPJuqxANFmJd90x9gSFRSBEnZ1Nyw5f6bJtCKyMhxEuhQGM5u52soI3ANbCte3Iwyo_lEYfULNF4FdOciYOBmomiDA_fWeBkiugscjV0deUMjEG4K2uOWcNQ1to1zQQjFruFGIpJmxs1X1thk7wViMHhunCRief4JTKDh7N_h89R9Pw5y2GKHCEbZpV4GV9kI8jWg3a40Vfn_CDLnYv-qMlR8niUjjA1Xpb0fKwXf9AclZB9bNQt0x386uEgnm56sDXv-EHy16-rl-KCWx6iadMylUIIXJI19mYJ5I3E5PdoMGtvLhkZfK4oSJopzZliKK-oAwqyp464nyTwBuAFTMdqXiI8GaRk-_WuWXEfjM8qAtqDSKd1owxJwhLKkXcJ-Jp_ZeUyhyFM16mBSQ29-3D0TZw5TTVZ2hp1bKz0qbLaCKwJRSaVdC3DaXnNkJYjCo6sVmum4Q40mKZv5cgnQrZKYLjYRlHJ80k7wI2by96JvcjctkGZuEcHiOYkq_ggYG7yWauFFE1KsLLsy9bD9gSHJdvvwuidbW00r5-tRE9lqpwfBDrzaq3NbqRIP6HIHc1r65YpX8BmLWgHXAG2tj_hW0AVKnqqRH-L3tA6XzOInjvwBDUNiZYufnPJD1akDDKEP3eV69_j4TQ9qCEp7QDDqV7iqvbvjhzkBTX72RXi1trh-hYH8OcEjnB8qgDYesN6IXnUt09X3CnIBqM4KMoxL_V7hINpmiw28Cc14xMCyDwruEnaKuoUfbBbTUrS3n7767NO_Mkrjr7uXd-t_p-Qj1JCxr18wq0_WMI59QzQeyMlauqPO7_KmNir8Y4NE5Tvx0p5MFbUkeAd9n9c89guGr_PKDl1rSreo7EFCyjxpebqId14VjRSN5ILWniDHYark6JJHvMxomDiLaSqRvOf9tAC-PCkpCHprd5EFmK3uJu2O7E6CNUwc3LnexwbNq895rbY1IKkTHMgJglnmn19dAKUdwdkgoyk9v9jnggNzCdR2qST3Z5weoifRch4BC5yTxB_eIOsTT0ETom38Dn1ShJ-YQD8uj0oWaz56yZxG3EVcuqswvXztlei0x0dziYITMNzeFrl-Tr8OBllpCGjz_NHOEplo1kTJLak--JJ40EAxfu6s67r8j9B-ngKC7HT7lTsrsztzZdbuCDSWvjzuOKRuA5aP-wGmcoD0QVZue9rKLLl8AkWfmLsvWoWP_FtxYbp6VHednmTAcSvVvONg9vEY32UqFvNUBxHPZlYLHJwsQBgKvsg4oKZOTphxBUu9XB0tr8g3YBcAogzoHYGTFS1MP6Fut8dC0NKEnNci06PbbGTc_cAz247nO9B0D451ucWwTaHpGE7ikVbyShj_L64ekAYcFp-fOq1Q4RWmjvfc-6xxNUYYaDcrtGmg6GnYWMxmWzfxZO4kKRoA9HCyHIfxRhxoicIcvYnWvVCqhNwsgSpu3bEh535i3hSZokG7mCi-VVYTqjfIVmCjA1rWP80Y59kjibCuJqZBga98Q07zodlKzf3s3qj6yaliICoZ9p0cdpDX6AUPZTPNkmu8G7kqxN-Kcvm45hniTKYtFqQUjW6_XUCsyE3XM3pln7lYivTqD0lWoWQz4t5f950HlgRX_bIvQxd8TJ8GJGb_OODYnwfrBlQ6oCXHoYItuwn7ypm-mBNEtTr6GGcBlsPERW0koAOXl-TdRQCIwE0Jtb6Dn9nsd6jMnA5HMVarwim56pPGUd1VKKlU8eOEd3UD1yaFFhUJSF-PUk4K_eH1hkftDhsSGtjrCe1ucHsnNEavqh3cU1eOMbhpZGyBkvoQTnCv6OnwshLRYk5KQ3cAl4b-Pf-jzi0kfCH9CEE5RHWXj05y1GiLA9S8YUvX6S-9y-AFaxNi_6j0hij8z5mbu7RQIQVJSgoqggqz9Q6p0qPz_Drc0WhzW8anj36K1ThFOJ5PqQ1QA7sS2LXjVvqk7gniaSCAKmfCu7vmOup_g_wBNmsL-Fu2wrX90SNMiHE-HGNgjzYDFZvGaloidIAe55u_71ayE6ebbl6dcfz8YejK-IkGOczFF87-J779ULpHCuF_SWPcyn4AZcsmOiVGeT2uVvm-kP_nN9BC-V_D0e7BqRxMtL18fluaFKW1ggSeTQ5JCvt9-jFuj92ShiIHkeeY6AdSQjal_LtIVEUnbUSDizwRkKvCwdXc1asBAt30GGxattjm4IEbEvDRKNOGP_AosflZknDRyuHTKxCoZCtu2B8IG1ifUuUHGr3kPAAXqrs2GocdnOlIgINoRVy7UdHIf6ScLP9RkmFL40dEU7v3xZINuY6TisI6oSYNYB5p880PSsjqBTCk0OJt1OHdtej7p34QB9d-H4dcktgChR-0-Hlh0dGKhPldKnYfa-kWRkmA9bW1n42LjdwIntZGIT8xhCLQyyrV07j26_pNyxEQ3e5Wz6wIvdHoBgVi_L2Xyc9lRCPMcQA4S2q2fJ3PJGkhi2UxqOfY2T9ttAlO9iBNSKub4mOo4SUFXi2A-xy9d0Hwunwkowz4jlAevyGLH5siJHLt2hsSrjXmpJMccvZikxBgwwJvoP6Iqg92tXXr6WNsg_xKsXD7Xu3sE70gGrgG50cMm5YDuew0a1lVhCQwraXhxuacAAzuZ4BHUsacfAvlwVk4CO3k9cw9KT1xGjyWhUWpomcRkLfi2v-yTy_Z6kB_stvHbN9xW9mF2ahViMc03xEdo7-NA4DijAP5Ua3s7PeG2pr4sQLVo6M0mxNCPqAb97I7Kz30ML6RgnnS8haJQeTKODjpVp4jJa0Q1zYbbrscF94Jxmi4tX_YKmjqF2GVnta3jXyN7gIO4-eAUxXjgqg82xIeFEt8XoMLNyZpzdnUqwVp2HK5QmhtvzQ5pMxTSfqbFcm3PIQrzxAnfttyDLdfeAltvuX_SSCPrDg6Qqstjx5hco8oWAT446k6d3pUFhYVhADOLnGT7cYrH82TPfbuZeeo4iqflAaEoyJvmc3V21wFeeFyvrmIktkONEtlkcd6ql5aRDVTeWGxPLjez_Ym4wm0JmHg1YUi-mqaTYhnQmYY4Jc13B6YVPUZSqV3JUc6TVoBQTPOQX5lfQC5oSDS-WdAl_HLEu4iCzQh9bFd1dqxwfvwkiKA8JEmyWfadCv4WHx-dBMPMBYu-fbtTbBHx3C8W4geZCuvz1GgpMpbH9RpJRGgkRxyfRKaz0kkLMxMeftZar8gm76i85uEg3nsuF0_qJmECKdfa33l4K-coWNvzSE6fHkPNdE4Z04GcRfkFc8lZt27yUQV3GFjMIvBouvkQJguknWWr7WhE44g5-vKtbDfjuudEiZw_nzFRhpvt4r1zbPjueKsN-V1hh_6UDH5aog9C-MlD_0V0-YaicLmZuuikNa5pPpjp9XSiw-qJqindOiB-nzhOtJJgocEuXqRrV3jk8CV5Ztf9aC6PZZ-tSN_NCgiqb9ojxqPsa1bta-oWYtbjroJo9ayvA3E-VRd4firurRS_5f6yUytlvIswAX7J_g9UuYfokuvOSCwxEFOSSkrCykxm8QSVnAj5StI7uvvCEVkYsvn6uMHSwWaBzS431UvjIZo1SB8M-_R7IWJxtxKb7k7EBPT5fyh6OcniU5o3O68mzMe2muP67ZmX10JZtxXyssgzGnXwCNgxS25KvU3rp1zb8X4Q1tmAmDdHkT7myNaLMUOH2n58JeNVRMyTghxegSYDC27C8upm-FEOxGbcl5yrIemog2fdK-kqdAq0AYk4iMTQi9udgZWeB2uum6SsjkJ_kpBOA-7Pjgsu-lNf5RAGauHNiDJ8szrJ51oJC_IP9ErsU4bmckdEwUY_II_F55RpqWvsu7-cL3OFEahMbd113eoX6wFAZVBB46De8HZX_5J0KG66ecv0xNbb-UWGCGI_EigFR_2nUwgdFpxXRm5F5muyM1XCmsVPbyxgcGUGO-we7uQFTUu-6Owxtl2hXBxbR1ieOBZevLHcdyvo4lB5ZWl6BddDDdH_BLWI4OwG9L32_iY5iUrgsULOXPveSvHnBZbjIXDM6pv5dgY_4cgJko8KO5RLudlSbRzoMO2TddAUr6vBt0oU-y-5V8etASKYVSzdFDt8idZHqDA_V-qVm_e_yl5umrfDlMH2RS8d83mq6xK1H5myjO13tJHbNKpn1VwqEHATZmirIhkxmJcHNUGfVf9rkNSEOyZiwv5iHozDQJMXN6z_yBbVNhdlcR6G-BfySHr19hcThCFvhb2dyqTrsf_PqzuzpVG7zA7Jzwd5U8R-YllBJyOI7jI_34ODWQgZIKXrLaAM3Vd3ZYdyfOhsIJiUQJiR3FEbgYD4CGumx2I4sii3mPNQNCK7EcnbLFhMBY7qLikufgotCldd3r-WD1rTT6J5SXAAykPSsjzQ9jnMdIS-fZtnG6Xji1aMU2jG0vBb4o8nWDp5mZH9FOUpJAjspugRJi1MiYoKsBdO06OWazySSXlkq3l3yXCUC_Tchxevqfw8iQdLbqgXHuh-re5TGVtjs3qSw1J9L6ypCc_Ng-bSq4NyivyO9YK-THBqgF8iDGXFUcAsOWTRSCg4odaeS3JwDMfjHOKocauK71_G-X_if28-O_1lcGSPRV0YgPYu1oRVRwTnUHvajicS72oet-L5P6U4hIH-ew0zFBSdujwEKn3pUBTWynUkZs4crXifU-pfVXns05ptI3V1rkNDvWMo5zi8NKFrUpeDb4T_barKtXu3295YX7U10olDWZXJgNBoIXOWAvTT39MAaCFI3-NWbHlKKKchTTj9aF-KGu1aPuXwHm7luGitFiwiCunHColwY-8ZXLbpJmKO1nXQjSX7oI8iZ0OpmSmI96TmfYPJpH2tnYtZpFd0vZCR8ra93AsqykaWXXuGNTk8hB7zPJ1KGg9-4DTdpcjUlzEzVJrLmKUl4UueU-Q4O6av5Go3rB6bYYezqwDkxznqsUiMzQeHBKmst6IGDZiUdSk5898MuuVVIyOeoztKboY8B2-JFgYvSeeMe_4jq5K5VwPE2yGCdECkLYmdBoqL5lqJ1al0uizAvKTsxBB1GSjTMIeJ-KyUKrg8Cm-kkYtxudGPeHuD5FjfGTGuRUXbJsfTXxnOMSKjhc2OqPl5pkDZpm-3sm8-tMYK0b0CauJuPCkc_zvyAj0EjigjdUoPh0BieFFXD_HCKXUJVdBUeK8joSD9iEHSE6pOoD9B5kH1vHkSl5wz9SQLCnnrpneTDVXhE7uvIOxpd2eeH1Hk_ltsMRxTyiOsEbgTxem8iLfm1ibXeV4EM11Z8bLdcCOve_PaHTbuRiPRpM3DxQuGCNU-ekoiFQnLfz2iVzbQHnEbJ_pxAx-9UAAG98liRmDWYVLMjjj3gFG_7VWYAejT3fa6h0f-dkUXPrZugZKBH4jQjVQaV0zNvEyGzS4qfzsWsPU61ZFzabGb6TZbFbUWkT1xyU6sdJ0HSVvMgy7lO89ETPYjpCVi1ad4En38_OlkW4uvm2PR9jEgXDFW8aU0diO5NF94uRASAE_PlLMZzzKIygtgy1sHGtttWYQNmtnsv9mfXI6pXnAh2yPyrmupz7Goyi74KJcCdauK_QyOL1qNDfA5uoF1gC4vNMyySXD2C4sQnJ0LFyZvIHBBzlXKwSrbNQpgNMGbGagQvlNtkWZEY689JMTSuF2HSt_fD4P14PlE46SdQG83uQ0Rw8GDxolhTa8gMr63jDZNLBUDxzVVdAPvaOALpWDIX1f6NMDopkt1xWTF-Ew1A2X_OEqQxF7ztH3B5rM1yMiNIVJH4OMet8JrwI8_6Dw1EiDFllhR0Dynag6NzOnC5Y-FfrItCRhVeddekocUIQ-DDMTifYPOViMtXGSdisNO-HviBByXLVYiE_x08_jRqyvEOVJJ2Uf0Gg93937YPaZNdcrrUIFEmqaP9rfMqksoI0N55nIGJwRxgTUaDV0MIBZzFQxuaYxVZc5XBnu6OaLeWu0gQ_0Lb5kzSqHehrN115WpSRKXA2FDli5eySwPxUhn59Nhrdlg_HI90svLwqwawnhALBpce8jHxFV87mKCaX-VOIZ1g2sbGlzUEGYIo_nnayo0fbeiy45XZ5WLvWEuHjkAArF58u1L4KYU0o6xrbKrREcxAF0SNaVWHSKyhwRCbXOj9djf6zGI0115xqB2VvDUqnkNPrGRnvIETAVsvC7p826ReP-VRw6ND32hsVUAokF89AZBc40pi_rJxgZRbO5SaUOZoraQGTpRjiBk0xiDiUf4BczU277WaNXw56jEo3n_4V1Rx-qhC50GSH5xAMvQ5anonertqI2wGpwZtxgg-bAqnxpOrxCIeqNhp-qNXXTGt-v0ZsPAPoAT6gRKiAjCw5r0uOinZnbhj4GDpsl8RhTQTKqSWu_bdIWosSKsZvdxkL46-N0bfcJTR0sMLbPurTrvVrzDn9GdPwC8LbRZWU9LiveuWlfLLX27DYWzRZZtk0l12VncYK9pE1WA3NWWjaPYzlq4iPT7FBTeVW8qehAQR6rII0sgpomaPQcQJQ9tcK9Q3h21bBAFQZUvhYSzdX7vV1_p0drPX_iJ4ny3vzuhy8ebqx6Xk6rkg0xjD1g0B_F0U2H3EVL3x3qhKGm2uewzIcQE2Q7yPZdwLZ95BFaCxnIdnonaXk9bwAFVCY28XVibQNF7C6N5eviL_I1De6nxWUhZ5cffWwbPV5WFfmi1vokN9PpeJ-O5z9EDtTOvFv8zlZoWZQ_bAlPmBuCI98k6BN3yCskKZZ-8VU_MbW3IBFsDX7U3Je4iCB6-VL9XS6tjTXiDu-eNORAbvPips_kW5MTZ-XJZ5RASO1IRlGMp62HBYkrXPhvYqEssddoKrC1bPdcnofvHHgFDrm9xf_5z8dFLzzfR9xCVRFV8HzqoQv7UUSGx5KD1_XjuwpUdeRCxILFbxFV0dcqjfbnIpUybiSBrmQXqY2QZ61wraNmsggil5Ot4JviOn-NW4Cg1NYmYYS-P0sRZo1cHC7qAhC3FUi5G08yUl-UF-cXORSswFdMma_2n6pfmKmsxPMvm8C2YNYmyGFlxLOYE7SLkbVCpadI6a3UVB0NzHgSWDriWNFAmxpHeDpTBCkn9P8x6qPpoXMQsiMT3lCt-0ttlTexgNmAdEyRXOINZgQn3FB9-arE7s8ub9F28e3wYVaPcAiLrxBOJQln74EjpnKBVxxEMHscDQYbYK6UaWf29ejaiH5zxYqU_7GAWEWLUIxbEpH14lMSEwRZ8lRFv94g-Os4jHgtk1HttN9J4jHX5i5LToFzrGxol1gng4WZmb9tHZZnCGQpu7eBnpycdnmpipC4Qe4tAEKdDO5hBaRQMik61GaANlZVITuhCkYmwcCE6zZlWeyCXyjnwsy9Nq70XCkekPrB2W-IN6RjhMf3fW2ldI-UvMbSrh6m07qMrdhXirsRACtNXj32sBevPU6sK_9zsLP1llOE3DIWPDAnr3Dn4-FPQg7qLCo61dhUXK2IdBFGjIPQWG7vOZ8_NaE1UaYwfdHW_YrdL85_M9xPBPgCcxf5Ct08ZStuf122XQAqJhE7Xdt2bxRyDH8DlW3RHdvzMWOMMFZZa375mGUAyVEtORQ6e_sQNYV3eMVFaVu-wh8ZIy0uFFo42KbdGtOwJyX4HaU8Y5GYJuGdRQIrH4nVgKdDQGKRTd3lBUoLtMUCpFR-8WsNVCQ5Da8duzaKN-roa3TxpvVb6jmc7POqrijFHcQ48d51i7oQEprAyB3SYF43aRww1YddG_eDiXKfZ5jv80ZKt5heKtoaa5QcD9DsbE8YGWidIoYXIOAfO-1xM4M8VeuQHj1PDP645a4UZIhFttSukGh2QCCP2yZZX-t0WpU78lgIV_4MOMgzxFFJlaJ829oBQx_u5Nviz6HXtSZ6fGTKiV3zr7b4E1anzbbn9ace8urB7G0YJqSAg3DGvvEAWXPeVy6nU6jgGxZ8OJBkPkg2Dli3dlIePZbLJjGngKbFje4C-B5kGpobTBAhPpU31Wkw17ILbVnd8jYNevapGtwZ-K1wXr5Xoel53b3s0IUy-eZn-SaeJvU5c8I4OzfnXWmnULdZaaja8Jkp29VLpPMbmv4c4ftnZIgFIuyZfS2OjBwXIYqJFXqPmmVf5EU0mDncTe_qKpAMDt_qnc7Pr-0gpaerpzP-dakTRDxRnFYJ1sBur6Nem623woIZf6VrDy48mGy1fk7Dp89CQNj3V9XroOBVF8Q79eARMN3wVtAf1esv4yoVVrOLfIdKCudrAmAlVHjwojdsGEP_kCj9bPrGRS126K66HOOSEwL1KL4OzZiBwBZ7VHFits5N450aj6YDUz4d2rpgMbY0SosWdXYBbSucjdn13gwG1lSH8RITnBi8BibvQBQU-1yqnFgR3_Pcf6P-s3HoimKrFNhAqI66eKBftGogU75bmgsgLfUKWVEKcRxwcz70p8xWJrPCk_XFS6pJydMroxHPYpZNSbafTUJoqh_ldjTAvhbYBiX8vEgQsYBiyLnoV4mYiwt-USxUcLxLzRcmtLHaJHc9pyo37gN1n3_kEAdGoy4aj-pa1miMRnNbDbUpiJitckzoaRkMnVG1Lis6S4fmPsi2ui4ylXilMCiU2fHkEiMWefRCsqSumbAF6v1wQk4sV--RXT2f7UdyPrHJBwaIOrwhV42Gq3XJcITiBbCvAOdCTqVwNEH8eHMTvgt2UnKCEkdx31LPO8i_mqI9SjOgwRGi7DYY4827CsRnabhUYZnfTdQs4GgcHZaycEzsQQTA7q2eAzzbOL3OocrNbDmlL3GscDmXttXcfyyr7wD0c8WHED1LGYbekTw3w4tH0sZImsg0XIZF-e8ybgKIxpHHBVA0Qy-8G25hv0GYoN3JdTD_tM2R0z0WQz49J4jIiOZXyHspfZy-krLK9CuGdXIIPPwV6Jel5bO6boggOOYo-Zba8Wbr01X_TSk8USxd25UrNYRN5HLjtYu2F-icol0caCRBjY6XmRqKSt3omJ12ShO1iKZRVYk0wdvEVfdu4lZw11tuaWeRDV2upRSaMcFqYV6RyIrx-xxvPKtt_a8zNZsBPBz45x5p3GBa9kv4bI5V88XaYX-sRfsqbM3aZH6JeUpc6wY5qJIm1whCRPxWUqQdyeeFnDk7Q8d-dmwSNMWTYlaK3M6zi820_TUyjKGr_8OJWnPoSVdRjULAM5jBmlWKslvRAjm1Y_XMGkipwKGJhZzpnCNcZj0Z2LMbPUoaoGoLz2kY4TP5zTSdfmuMatHVGuwIbw8R-Wb05yEwHjHCE7O4QMtPz5IhS4Fp6-A1_yLDxtB2Pfn03OYxsBvDXlTVdgLVeWV0QwbJ7BN39K_KmzKa6nQ5MNJA8AzZr9x_dua98jD8RukLNk9pTd-BCb-pzYrsTL9ntxxuO9qid4Gm9nZHfXWWESAs6M9ctuPsJ55Dq1yvUXd7Nq7vrzFaRIUWevcacLZdUruG9ZoHkgC8CbKzFPQv23fmaul0noRryXwTIu-xalWvsBF2RchSQRvFfxL5o_qlmmvPqGTJmyRLOr_WuiJuyeHkp7FO_sYwQZ9ISy_AxMAl-fJJpJU1hXfc9UJjeDrrJMKoryAwP3IxEBpoXtrJYrMRZi0wy8YcXpYl0gxRt6EdQ8W7_Lhk7eHDr9kLt76erfj2rs7fhjjgzGT6wins4dc1uHg7981RRUG_QycwPHRlzuj8M7cfiOlrlRgZWn71-lrSuVo5DBCR-pBomR8qg7KV4kDxC_VXMCQ_hKlsK7G9MC30pWFK4flurGXnZbR8CQ6GlP_yllnVIVuSWTYCyK5Q5Jiy-z6Yb8Zb6VnkwNuJjJFtV_Tijexde7ZwfyldzAeBZ1N4mLJCA_SJRc_A8plpBGj432nPznB7BaWNAdIyrVpSPcdJ9xgWsQw8FaiaMOWiWmJAg7Txg7e7-9I3_LpQIw8cAZWsArvt10nBxlp55aLsHMaH_2afaDQlCJzk5MBsg3dg1G_lH4jAMiLv8hCqksrAo5b1EfTJo7gX5kvYKNKNmC-j2_DmnHe7vSD0KRdb-e3m0twqzBrt2MADhi6RLFg7xV5qc6wDM4tx47WarbTSGI6bI-j3Z3w-gmoqt2eTbdChx4Pr3iIPEUo-EYYGECSeAZ4F4TfjnmZSYNcLWeWX1QylJG4tVQJY4zCBnQEDMWbCd-MzzIw9QXCEWoXW5jJTEd3PWsmvjfAg-5U0hU1a8NJsWSxYxykUcYJHFlzZ2xw0TiV2w-ZuGnXgLGYJXJz0IFgdT619rYFh8sc5dg_8-MsDZxpBXMIq5k8XHGRBIDUhf4cUufmbGQYeH-8NrwZ4CKqbMADKbM-RPrjrTiIXyeAIxnKYh7f23VrUcdOFSf2bllk26pMoT7hm-mw-OEsjBghjjPPVhW4WmYBQa70E4LpnUEFica2xw6cSQwRF0PBzWYg7PPiuKjyGac8702_cTNLd0s7Hab_WV4X4-aFspLzr3ZT2NM0PphGLe_ekDDNqh4gOrdNYmDVN-0sG9Lt0HXDfSGCIcme4rSRvStXvvgkeArS0qlvDfHq8Cff7vdaSixpyWO8F69WD--Tq-oLY1K4fKM7GHj50jMuEogY8aJYM6YHe638tXfpfz0uI8hPC5Rar8E_ba8FvTmOWpjzPPGHwpYzFMy8LxbA2fLIO3c7kBzuVYE-410YXHhV7EIDrlRx8Lox1Edfhh7gjaYlsMV13fB3C0wQNqO7n2xaabnjsCSfdFHDaCl2d2grelo7a5tParSBEeyr8e-asUZ4cIPa01jI19Fak4QvSUDNwSLyo_VjCexQCDZo2fu5zvLBFR_o2TIQx16LrR_lbQDO7AeppCGfY-623FuiIkkW6sKkR5M7kiBXlZV3h0BpHEy64zoUwHJt25IKrhexEA3taKxXt3sHLNhVA1ZmUbyZMOlM1uzvFl8hvYGkaDkPoGmiw5KUhbIQpvnMYrQ8LkjqeFJ35CsJctlXw0L9dR7G7aCmvVXQPENe7c9qHOIG5jivMZQTv4OYRzfA7eVWDo8VCp47Suza9AukAMDbNNc8dHRjplckNlMcPfVakPZAYfjHN7ytX9JQy6KfrvbjofIsHcr-zzozSK9SNpZQ3CWN9I3ai6L2Lz8oEMro-Ll3fDn_l167mAJCjspM-lZpeC4MVEqeStAmiBwg5O0Z09zBM00R8rAkA7JmvSMK6xrzrXDDyQmjYo14LLhVaZ3fhHBWFosFs--q0uNWVium0aQAHFsGOt2IoxRQcIx_3wv0H3ky6OPWurpydI_3czN7r55sQ916vAvawGw7VVLgGCmtRxWg4QJplfn7O-Oq5Ww2QbS29ptnT6vlccmaSZAo-kBcA5jN8cds0MRefcDHT2TjeYLMYCaZa5resh9K-C5e-31cpGgodt0Wz-2UdnJD2PodXfB6bkICWXPPILSUKjzeKC1QYgmvmgPHYC0Neahvzfnt86tW1S23J_xxYAjp768xoHrRcskl7cIl4oIUK1xV2czLFlA39rO5YZG8bAwcVW7Q_6mWKjZzt17wcISMuJBvApgNBZ9iz3wiB0UObxuSe7XxIjr54blALydEEDmCatVQs5NSgYGf78QlIpqHItgIieNkidiqvqoEvZ1ZuD4-bH_6wPSwjyzvfQ9Tl-EvaT6UbDiJvdr2TzBzUn9gBYZBPj0ZOQiTN09_xP45_YedCJULo2Kn-dssIxW9Fkkj4CBexIP3TiQb6_-3UkumpVayS9qPql4hWZj6pkQE8zZelOr7j6lqzvVOQ7jcdnmclYhj50lB20yniBEczuNFO9iJZUXdlTXN6PbzU0EJyMOgLdHTqrWbiOqV0b2dsu76yoyFrrH5B2dT2mxtDY68ULh4wTimpfMea96P4IN5Rd7IBtdjgd2Bh_RK2eTeMtDvXpBgq6_poEXlyD-JDdevlbNUThQ4S3Furhxri_M2eAM2sokoQdnEnegrTexiQUCQ_tRf4yGJqop7bZqssM5i99DybPGkwWf6ErYAKUlWmXJ3tpfMeffiRDjbOTxfX51Nu-CycniZJHejl3rTOWhiw_ofb_Bv669USdsR3kLFFtC4rlDHCrs5VuX2zbKHKEUw0l3lHRfygLTAV2xZUyjlVhuUGyVvitMX58kuNfdVXHH1JwM4-ZCW8gYE4ZsU5RAn02AOyWaeqxpv40U_Hx1Z8fnnhHj3pSS2ZDUJ2OMsgK35FKIeHCTvY7KCyRQ_cDPmZLV6peD-vlxmqzdacXVHuVgqZT14C3QwgsWOjuqZbJ3XsyllBRwdIPMJub30-ELhFaEnp9KjwKDO6eWpUkOAh7Z6wO3y-sGNkYkOfUhcYDlmqCvx8wH1F4kdBXwi_4j_3fXzVKtNDGp86EmxqSRv4AgxZubGoAqpuMOtc1bDWgFksSec3mAHfKdt5hVtD19G_FL9iuaeI3eUPqOY5LMt3MM3YpTSwNOphqfZ9jY5xyywHi5pbll4jl0inUPCUavl1sokNTZBxe5zePjDwrdaeBhUN7sxK0PiUB649n_iSGW48ZWv5GddQAobHlhiAIYyxi3lIIzAqpBq28UlscDRy8h1eQ8ymkZq5VSi7rdpfbxyjBQypY4Ee7WLgUek7wbP5aTpvoCXeSUE8tynUCIoVEZ2YjmlQ09Ae4jHQS_ByuFsyImIB8IcN6tbBQNGvvdg84tDUx0ltCY6S3RER-baFRRAmJTmR2GN9ATV9fRd8JglJq8ELEGauQJcR6M-3VTQHGo_aHVlv4WJEXhprJKzFV6K7cDOkLwVK_nwJJQg41Ow7bdGox3AVyEFhXOCRQdcHaJz9DC3l190hzuu5uJUZ2G8365Ddme6ZhrwJYWe9O3JPA-s98XfcGOiZaG0OsWZXMYk7YZwOSVOTeOgmo9dho37pkUpCaeYBVL1WCXmjiKvXYEoJ-cjLdkzpKzNx8xRTr9WN76zpbVJ_oS0Z5K3xKjMOM6yUpGTFmhPuveM_wy_RbyWaUWml5LICuKUxh66JHuJUEt592UybmtfOPNaX2UoXQAMGdCTM_Xt8YkP6wlkqotfXW780ilHbPKiylug_sCblJx5E1B85yDCei-gQJ31bopLiwSu2mY3zTtEmk1I1HchDKaIsTaUoiilMrkLRSkgATk_82WC6omQ2IfnhKir_sC9lXuzaBVFq0SaucpuOlIrSbjJZ0QrRDmnpHecYZkPPnG5k_X2Qgxf9Y6gfw4GaVTKVhKJ0I8r0v8k-fGT6teC3ZWYaYfSZ0BLO8D4U1aa5qXbsj86tYlMqQw1p7jSEK1yuuYI8lGmGnAMd2Nrd4rxANzkpicJU4J_c6ATww0SNGrBwnm3t2BJP2s2E3-a30O1hZ_T6QWYuIneznVEGqQmuHx00e_VsxptKLdFt62XjzUJSxd4Qd8t9oj4b9aj4XmSrVxDZPcExd0ShSg13jULYejFYXuLE63fecoQ-UUYoelfLLSDds7buudZ2pHBFENtLCnlSnxPJBkPazd80OaJMrAOI1LQtOCK5XOddk2DFQo0I4Ue01t-wfE4mQbjabJdaxkEeSK-kqPYrLp_0xAXF_JYzCml1Mb1Cp8ahij-CjN5B9EXi78jLb-7zrVjF2ivllIB3T6Z1EHHh2qqB52yntJ5fIUrXqv6LvPFbs_bfzIGyF5GKUeJVTy1C80gQQOgQH6hhcSLTbkcynHPxiDRRIpvttXZ2pbPOhyzL4rbCa0La9H5rSzlZw4KLu_g7y-13cYD-PnXd0gcZMnI3InzxeefxfSSRS5aDGQX2kE8W7OXEnNkwVOD8fCtF7ZzOHsCl4j97q_YEak6QhZ8oLU7W5DNx3oncJWsa0E6Nn8ayV04bWrUCG021ZGPSOsyyEA8VpKgQT2aZePMs9Dd4TcFhg_XxFsdAkoq5Mtt6pSmJ7SwwAjHS-xNtCSuUv-Xf7IitO-zHN14kspkGiZmTwBUev71fD8Qcxd3UzT6AbkVzce9ta2LskE8Wv2ezAlQNSogdB0rFko0pz2A9vNK0rRIypMaLH5qhtc-R2XZmkBhUkoy3_UdvPn8xFGlJxF2DNtBVcdZJWzump8Gkw2ou-yN-6uokfrPV8Nxhv0RfL9J_7HVkhhMawdvR0XPfGByhuCk9RZX0w8I5Bbxcbrbnxasvf9yyTs3KXQ4qqyGJr4Ez1YuSHnxqdQxRs6Dr8U0AvQQ3kaLh6tSw2RnpdYjaqZaaSkJku6-LZucRC2Ska1vUv5q0G6oCCzDvmkTOQWUbpNqP_ii1sAxDzXGOXz9Qtg_F-8u0fhJur4ecIpbkqjchs_QlK1P9QsVTFAeQ-ljVXqHkviZMEms445QO09KHDq3Ckq4imVlOBosK0VK_vmUNug4Ln54R8ixZjvR_qgEcZzd99me2q-wlTC2UlI9vKON0UkspfoXit1TDP1vp9XH66sK9cen44K8ZUq-OhnDzenqI-eo8Sp9cK0ogM-BpHZyGtrZCwwGKYrLVRSJQEoRVODnK9dI19vrW-tsJQgLXAAU2PkAK7DwM4jNKeT0Jpsd_wrDQk1HFuljqT9vENyGumjkI22wCuSVTy1do1-HU0Xogtjc36PH2VyzVPiO2xSiOqSf4jX3FRQNcbXk7qQmIV5wxLlG3PvqvX645wthXEF9lHsr5L2UZADl2asYa3f3nrYuGWfppW8d3Z5rzjZfT9pjFsv3NhYy0VILQJzHBbxy1i2Vczn5OXmMKNkH4s86TkaHGrQMU4goIqTp8Vb2TGt_qcfh2hSVrGhCdjVc_a3jBQMR4WLL1PLej_YezL9YFfXjMhQgh0RAARsw-hX9ItVBuWyne7UfpF_oJlFqYgPs1okg-T4OEeiv-lcQObTOgPXIoZ63hXqdynzp0yfQUq_aS2mKiIxXGey0p2LDR9KyX45AHB8iurKdCfwxEcc0g6BgGB9EDw1u9DZl9CYbZSvL1BlpbMCXjJ4_n71JgaVUVR7zpKSZT38UZS-T7oPX86_TlwV-iR9-C2DXCpy3fO2okuK8zihCrgqqVGawX__f6NFzf4YSBdPled-B90Cr_nWUd59VWWpoBbyXziwFxx8sKEGgsUiXD9_YKObp6oESSOsa2WJ7UOqnrkqVJ4f2GmH7e1SAPICsPIBueO9IhLr-t_E8mcjkpUUPP7GcIS9SrCEcu0gEZO4KBOua71oJO76boT10szDRX-stKR1ef9WYmueQCHVKhaUXYSyoaQ2Pda4mLslGlKmno8mdohgR6Zvz52RrvVJqT0QNQyLLQrK_WdCR8OhPr5rdL39h3bCZaEfCzVlqO4XV9Rp85dpmNP6X777Zj99WxaVdIm5Ch_zqTJEAGk3Y3i6m7-hjt4AtyE0qp9oXSlG2nPbiKR_RmgRsjtLPScLEZy18oHAxii-14sCIrCClXIs1j03zfnzNZR4WuvusjQ1HKM46cioFL59C4GOqIv2xzreiXVL9RA2fstZyl1GTbGkzk9katePGRbg0bQx8teMGWctAV4Z9zwz0myFJ_HZbbftjM7mWocEJiH1E8i7IqhvFnbxIoM4mlKTtTBlbmZrjFv7oBA1_cKRrmIKQUW5RodfTAlnNOgPqReUc4z3Nsu5brFuAGEueWaVkRMLsDmkRxtYdcZaJP07K4FUSZ7RKfdWDE3-tmiytpZnNwLIPUeqXtDwwgFXz8mHM9lvPfXMxTG7QQCp3i1OnOoLNwqAVJh-Jxp5XSufGFaXHm63w-sX0g0-ylOU85Lry0cVJiL2yFUDIIwGfczp5bXRYHHN8h0iP3dHj63WSwzbEAvlrGt-Sty3yzglSy1eAgeDYWVd9T23z5Ucdcdiz9Z85PSfrqWxjmczKCsiITM3023_zMwKTUX_P1dQN4FCHEu-jqf04JN387oKQbHiWVNKZW29Vy0nycpo'),'monthly50')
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
