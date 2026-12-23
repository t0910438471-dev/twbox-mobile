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
 if(route==='monthly49'){
 const pair=await unlock();ok(pair,'請先開通')
 const b=await decrypt(pair.aes,un64('yHT2Cokc_Wnl5VGDMtWkID2d2ljmIl81I2Lba81h2xE92olc5pTqAm7_rTMou2WhLI8MElBZ2jLyvDT2-qY7sWqwNZgkHV4LMP8RATz53yJBdYtx_JT_a0sIWA9h74FoXt_G7cijabJm1AM8bHJSQnRmt4Ysx6Ta8MtW2lfSKbQNsP_wmNYVK56SMlXpuPy3SNODyVWG_uPT0h8gT1pMYuJu66XVY5F6C02i7jG-7XqMk4ZpuwWv2vnbkImUXJn5zk7NAd36v-GXw5IDAM7KVzdIjSq9ewyS6G2mP_g0VBPqt3_EgqSa6iulHTNCXX3qvggaw1w67faPDOVLYZgVDj1l63vNOO93i49URBK-Lu9pALSCkPtoOY01kNRULqs-31x_JTPGX-JqM384NqlMyhHz4wnVSGUurAJgFgVObG3CTBtwjuLqvSYuWICCOy8rdSeBxwcf9_qkLoKe5MbdhwAIYvmLOO7cwp2-UPN8JI_Hy0IGbHF4XFr7rVdsEQgcq1xviVYtv4xfX9zTXX21rkUUs0pviPezDl1aHXDXCjEKkKBDIp_d8t9cpbWuo8T0UE1LSUFa30mq97WpG496xGSMvi6w7Y1DKrGDWIwfSydW6yQG5u1CjZT34W0BF-HEclr25xEEIwsyHoO3MVwVewF7TyJsg6WTi3ZjY6dVLQh-wWuH8OfHakByEJJutUHh_qMPbiOrbLm8ABB0FqSUA5pam9jgn23OmvgrqGlv6jSyrWlI5NR1alVarIvPgbH9pXowc1dJQ9cpxpQdUHaRdBXbdHHeyjnIGsV9_IsO1UlJmiTe7dJPOShHYZWDZuYrLedUbpszpHqz1i-f_EzIwG6dpqxow9SVpi1JpoPFH55urmFojcw4GVR71VKPiY-DFP5jisfcZNOsbPYsGdpZnEuDz6ytXpJmkDShgYehNrr7ZGXMDybet5K3bNrIVc_o71jSCyrzzX3TWygMhgKWJuxHKDOOcdCJO9yQZJDLFuQP-bAr6kXywZwDESkSGu_IXqC38UizJ1UqucBMZX4tJUPj7tYDHaRE-8BvHOszGivG8LJS4hESV4ViEu-IEgD2fjYtuHH4y-4QhxEKKbfpVr1tOwSoN8wmoDrxDi-9I7z6ib0ptriEeYkCp1oVwyreSl_5kHoaXDkGou-IAM54U1wnq29e7Vpvg5OAuhZsgrWhZR0Mmz3L38Z6K4745RR2u_g8fFBEzqP-_JOCcP2Xj1MTi9AqkYKhhrJUTjwmnWO_0--vKLQocnfNaTd7bK4Lw-43lUetOmz7hVedsh4mkh4JBGhllRc4ZVY1v5Cbvcu0FdbhDvxMjBmD78kKTxR44oyVJ7VPb-BbZXbtprMRjnKTW9JDfOgDsQokwPRHAR7iZi9Zlavijs638LC97CPf1beATydh_-d6XP1kPbdT08caAMZH-QDkbhGA4YoTGdO6slI_IEbibXYZ1EiICLDK0Qf2d1JOGCl6d4-gWEsqExRE-qQ7GlnP-IpBQKAWnuwCZPyoYWU7yA79DXRSVe9is7POpo9gqC74Ggh7JtZB1zT1dzqVVqH7ufnD41kmyaN6TzLZ07Po7bIyFiH1PE7ISi5AA2__lQ2XOa1c1Ob7ASTgxUJJckg1mOOY0FDIe1wsHw3EUqr3Gok9OgqPnVWNFsYIrCgdf94Wr3gzWrUdC6haGP08k5v0w80L-_UvYS0m16PKGQ9NYvbf6rZAMgioDijLjxPIedLm-p4thO0DEiNNxbFqrVp4vDghabs4Rek0nSXjWazduaRgjKltVT2oeR2zsYOGyLTljiHgIqaSiKzZhbiyIHBaeteui8TC5dFcwUyDLdOSBqGJni80A9yQ6aYTAmB34c7ugVtpDu9bq1OmRZJvVOn7GxNaBUgGo1dyjgarjnltRS2xuAzWLn8wr43yRwLFI7veeIzELZ-1Y4t2NErRKY-9-yeijY5VjwNe-pw72GPhT17JLnyP3gR7CwCULQPb8Nn_VVmTRLIHgJ-_gXrIipeMcO0pEGNa9mCCOS8dDFvtNO9LyBAhJCpzMfiR8iGSHjsLQQQsGzxmywt_aIg1XAqoRfrIp9w_Oq5NhkIPScWMt1YmligBk-AyCLXUD2nGghUg-sfynDm1t1kv-ZW_IVLDEBHCO2AfFt520L9v1SkcWs0EAQcNdg5U73r1IDguH3I2CAk3yVeZ9CK2e9xUSw3Vybtc9Tsaqs5frw2ZvqbcLbnnaNUSq0VT-vz4CrtiEGik1pR7J4rofpzNAYUpwaDVCHsfDVcpVKH-_wDpxKqLdgG_VigCLVcEqjH22WK1o1vvztCAMFsiEDJn2XiE9ZC0UBPJa3xZHWemL10SPfyDPEnzcjKqnxTEIdGAmJdnhuSTsPfZbz4JE6szkPLoTH3FGUaddLCqYgNydFpVeIvqhTgYF9ZUFPabv4cNRbV8qlD7XIwtAELfbZScX3ZKCW-fbpMnlJu3bQxAP6NUFmCAazh2IcNUn_54PZW1JmKLWeNEsqcAvhYbQSFIgH4c7X-HOIapwmOQvEpD78_YfRUlJqQbSw7Ng-uSq4g0uhyaN_NnbOcK4NixElH3gXP_s23L1ejVj5akmC2Jy1YAIJaS5Oj3YGOYaYFybggOzx7Qkrt1tnTzBBO7vqqFVpSaqFQDyG6YLANdffxDt9CSwpYBQQWdF85bmV-5PQlm1qQzJ4aiPMYzlRS5y0-bVBTOey4Bp2j21ZYipzc4QCm9OKIAzlm-6WdUFdKJJ3NAKOKv1RrcJsmGV_qfQ4deXAF_LtdY4ChTHJxTXC1yEmQyDLVpGoFgabcqqab5WltldYtkplfm94YdP1zhwSxWIhJR7aEADWYEn-dGPBCjm7P5nztllnlTyZba_oWNQVVcdkXAGHYrRHxWnGdKS-PLpN20IciYsR68IAmhVZIinMfAFVdk0D9lihUW9vhFE5S_Ld-R3yyLEBfRz7u0HY1Bkkkguj23SC37Cy3lkMyMTPw7IX8wQPnRJkCTe5wcScQnX4Qvv1AsBrFuPSFMXajVNnLp9ygGJmb1WDnqhPEw_QUiVfat_rzNVLmDkX-h6naq0Fogl-HOgFelkNIZHxPxwZ7m1wzH4-6Z_aRqRnn8jQaNPWL31dFO3OZwV2OItrMqC1R2cuBwflUGLO7oqUPH1OQnphShL4VyHOBUDPox13jYFrM2Qn7nLaOJjhf8c4gHrlPjuLwBCQMsBV8RKZU4usVyROvLXaIyeBLi5KKVQ0eFaqzdfGylzsiNhOnS0mqZ4QYmer5Zdf0GULaRteKhZWa3cjxbm0L17D3r5qO06vz-aGQNAKAVSjy-AqgdpAmaTWlZpSMNLJvVyXX8_71QTijEPHpNUS1Y_puJFh5KiYaeLQgTpb8AqqoNra7JCcMhJhU9cMNbNREN6H64gymviOiyJzM9EckFXAEBbzQMCy-qDN4MgZPSPbwRUz3EBSKWhKlBGthax1tqCSJ8L8PGspGn9kCu9AQwhR2JIwLiUqA1IjeRIYZGcxcP0axWwQ2XZV1hfv1JExFbv317YaKElb0aAvFu8_Y9nm0IqC5wI0WMb5pVkwsjD-gAxMrPqeBnGa1nAdoMvEw01gxZZHHZ8CuIY98N7YIz4OeW2i4cDOhzO0uNilc3sD4mtHwEgxu6G6WOQeJ-B9inlWXk91gTDYEqGYYwxjvrsb7GJL11QU0C_cA5qIumIGecW3g4zHTIcp4iqSzaoLf8NDajYu-PmpPpLVbq25tm4dr4An9rZ9lMD5FeUtLWsh1TFie04lKoVcn7ciwkX4D_M1-6BqGHcgWGcgFit9-UY68mneR3xb6pCOVGKowbOlO99NBJZCw50ZwOCaKJxRnN01bCEc0lMHHta-za0YFAXLP2-YWF5v4hX3sUlnmofbkgM6AcCb_FpIlKRGp3K4cr7-qOLSsv9zm8IUoeoBpPJjAH54uaBzEleJpfOC3mgfT309qgjN7SFYq8Qp8mV9Yd0JPvx2JRHp8_lIxx0Bo_6MLCgT8ngCbf8X7XSSqV25YgRgg4y4Pw5mKPZUy_07iNiqBo1qElRoyCsW3WCx4-vSqqmuUzCP1PkRNAMmB0KUV7jA_eTXOsj_Z6dY699WSvl-1yq1_01aDUlw3btAunsoxlrWQ3VxI-6s1FQV9zKhezmh_XglOdfooclZIRjYdV3FmMOE6qmnE9DoctIrY_yLZf8jroh5cpCzdGA0XvBJ6LlD1madc7N5yU_ZFkQmAVXtMjBBtxLbwZu5iQaCKvG5RwC4Sc-spDhI0zohADGMY7PGBuoqp4OUOuRi7mxYUS4PEXXsZk-eTb7L9HIHRDICfb-s46hwbKSCOLYYofOISLadH960nu8oOWewI2lOh03Gcff8I7HlrfmnM6pqlPK-g3jPIabOlFcvF4xrf4VOoJ1rT3PiSiW_owfmABUK_eoELqj5Y3XARn0khRXms95-0nxzZr5gPX9weeP0oOEi4ACc-AlrbRN5dUL-kKVxo_HnxjS8RBcBxnHXwWBV8emvU8FExbBR6_8FyXRNxlLFLaty-mQLv9DJCf4_HM7kLh6xwahtRmkelg1436_TLtYwUzxGgtFuxTc7e_33ihgdyIkYKZm0pEjFhx0gLY3q8-r5Id9c0r7gm4J98xwVDajh5M0Zjq2X94fc-iLSV7ImcaZ1jCBUBoVKRJDaFEoalxbADrKdeoHfVIhLFjESv_PPoZTTx9kDhb_Jj_UlJJf-hr8XM-p8ZViCvGhBjLitUaY98Gv2ptUuPY7EpWyLqrivsmeJ5kjOwxkKPtOXSg_CtZ1V6QOrDasRsxvNgHfq26ot6YtjPiyb94tVWknwmaoqarQF0pQbDgH2GhrCGaFx7Dqf-PcY9NFR2rJ59nVJGAv3PtAOuPlEz1-Qv-eYtQfziiqyTM9iCRnI2p8OCxLLENHmSEJdHftR-7E71HLkMm0vzb1dGsOX5O1YOUlQZv8GeEVtT0UF40vXjSA8yegSTkqtD3XMIleps6WwGrhNg6JIy6IUqbB0J7gWY7jtUTjP5Ar47ZU3JKH88R9AC5QNuV8n5jg3mPiv3I8u2eJ9i5x_iTzyXilfJqDwN8DPonCZ9WqQiguULoKPX3-_GCi9qtQ5ncECpN5EL2nMzxHq_cdfxVLPx-NjuzfrL7pF8MdonfZFK7N4ywMyAWuXSEnRC9qdC2rTlw_oxaxCWY1vcIzp71TRX5yyghV87Zl03mxQZZbcZ1kZZIuZ37Mop7A3ig3vhm7itxdg8bSS0qxtXuae0_XiHG2Wf2wV8Ci8uTS7cqDQg4H9zXDGODcGCRofU0VzP1E0qZ2-K0o8MvlQWaMnRP8rK7-TLy7t3e-zkmqM6fWIG1dPbkNPVLu1bLyeF7ublgAJvIQzC4D3Jel1NVRaA0s0oes0fcD17ov5c6jqU9KEC6vJW7ruxlyjrVcOWPlCc0z8VK0bmLKDLkYTN4cE5E_2qPMTCDSu6B0Wa_mpPMGmVP_q1cUEmKNBEt9VMNuoj3MK2VhG4fOHWfi_Du9n-_EsjVEmhWRhkolo58ZlfaALnFCTUGgrjdaMlsRbGpdADOSEH3dJfJCa4BfhT3Ad1K0xgmvrGEFGwImFsUHahVQ3jI0fdFB4Ut17CpsVavJdn5ukS4fcw-K-GKyeqBO3Q3NbQVD66Kf4voHlDw_n18UcgC8E4SFk_8e4AscmiT59YlANQ3H_q91y8PQ6atHYImRr3NorHei3zlXXi3Y3WqLnU-Re7bHRk3_Xlf6hPCkE_DGq7VqinSGNDHjBm3IC6Gn6U6VlD7w3vEHbvOMZ6i7UK3D6m_WlRnnmCX-n_bYHn9IjT7Y4muO65ked5-NkNtu_d9neC9WILJQnI0z4grL7-nPTpfCm7Tfu2vLA81VVAUTwc5qPKCaqaWzFhVQWBDcGLZPLYsVgm-3WefLCd8KlY_vTJUKj4WJVfuK9UocJ60RG-RNCSkqdcItSlW34q6lJacEaGlTumTuPnvsUqo-QXsfe1OT_c_y5Gz9rW0zKuMnQQ_urHivesFoaBKdNWekHlKjC3xgbjSl7FsoxZwd4jNYM5fKf9MLtL8_w6fJYndoymObx3G60NF__LXzUWI4nl-3oJmMTkShJvJBRw_fQ5eMGbJHp6-9K3dbxsmN9ksS9ntFtBd-3ZuSfmP_NCuNG2XoORGheGXS6KxqCzhwcM56E8ObcqIExwQU-hZ4RwlN34fiwRK8hGM6X-balw6p4BQp4rLHPkDaYm6rjEb_pxodESeBfmOHolN7w4jsS1cms_HIri--BpU5GRXojEXycx9gARE-AJoHBpxlEPghwX-AQxTd4hGUrv3wRdCOxIeaAqbyyOaz_Yt8iihDCN8XWyZstyF8dY57aAR7-EIMBlzxMLCoPZb-czJrc_d7WI6yzxRUMXZ2_aclvs1g2lB57ltk9EpKCLj2gE3upDPBRPg4B8bUjOLMHkxZVkjdSLJIFQM3dZC9x1Ye-uR1KfQ7KB_ZFxUCcJJYVd5VUuXc4cjl0YqEpELFQ3Oc1peQQRsC0hL86Vyh0p93p258uZ8R-qnXZaGbBEvShbboXR566JFnd-EA-sKm9x4DvjC05Yoy9HVcVf-MXCJLJeuoyAOlrE1XurMYHsxvZG7y1iH8JvJF-LHc5mA__J0v0TdpoP-fxN1q3FHiGV-zkQhQpJJj1LvBY1ZincWlrBaCnK5UCy6Rmpg-anwuFdbl_ndA2_ibxsQkiUXxyJUJ4BnszHQ08IlwpSfYc5emgipYT9zX28Rk3v0-gM8xEYI4afPPwcjgNh41T9_kUy0WFcwjWN6j5bDSPLSV6cSoZJVlfp5evAy8B9r6pzPrg1PD0qiSh9FmIn5nliYc9xyakVS_cLX3l2u5PHLk2gBvgVznfwuNkb7WG65eplnFmZ2uxmSXbHNifn8FiblA8st2YJLTK2IeUbkrwhE8rvSuZVLQ558_iBa7x_RQDU9icCWl5NE_zHbCEcLHu8kh--oCb_ENRH2IMsS60EhtyNktbGb7MxEzgC9E_vH-34QBp1V0fhP6H3MA45-Z6FNUM6tpA6-6RubwfzMj2GbHMA8gn7AZZxA8-Zcto-ks_kJOoAlNLU-yRCsbIqd9ZWT_QsUB8C6w8YOLAsAbtjNSStNt5S9KTEPrhrvwH4TIW4OrRg51NcxjgizG5lwRof8uMfQy3Q_G-u5l0NxAKBLfB2F30F7_JP9ghRNSklOFKT0GOngXw2vp6x2pQx2CWzGuJmylfzHDVHx3M2ADL4xcn_zSDeXbsajssBIUCfPvEsYtwyiMVKG1CvmRjRe6A47UoaZIfHrozzsPKx_gwXySlnzExirDEzBY-IBDdUu0URzlAWxnErBudMUhsD5u_of795ptoRYAYvVR4QaWC7q6TrP5dwijOHBed6CItrxj7a4rrUyfYB39ebwKyr0O1x3SvBKFGKcuje8cRU3Fhr3IkD_dmbCTy4reBaQlqk8oD22oDO-K4BLAnfPNl-bOSPAV6jA85IE2hyLhbgi43nujohnRt6BQMmbkicPsNkqtT3L28FEob0OHOHWo_dPhv8Ukqi6NeeVHdo70VbFznzfCF0TFTyqqaZrYzeLTkBO2si1sGBJkFm8NjOPI2XwiJqd-zuznPogkqBXSGB_Xt4-uPyHHhtV-jo-JY-usFoWCcvvt4xXsbssRENbnf_BmTUjct8pO9wgpIRHN4ji_u_IWdBRvl4p-g3sSiy6r31nFSpXSWaElG9OVhv0jSaOrjePtlAVKiQmJt2vg97i8crJ40jJ-xTmM2cPe9uCz9a6jRjcOjvSf5VwVlcuI8vlkPoaMJsctlE36MFF-ytDjmvBdpPH4DE6xVWdx_wzylNWTXZsBYrhoRg9Brt1QrGq_AKGFIv8yOoMm0nY9VdU_Ke74WNgElKCOxppfNHjo8p_DagqZF9-HVuv_j3EXugS_ZT84Z88UvjfXBDMYszqFb4Q0n2GjOaWKLUpLId_nQjHuo03db9ufM95RSEy0gDSH_oGut_-AUNxXnFO4VMllLjYbQ03GIrr48GuoDapjR4QQ88NWdU0YHyx__EfY5i7sKA-06AEpWn_ZxF03zLApy-_4RtUAQEtj9_VZvhHiwI-tG6QxEPCTQYf4J_hfgzVn2PTjBTrjLeWgAsUX_Dtw1uxPy1FgQa-o1bDHyPMkQzaMjhPcP_mD_v5oP00zVFkWlOXdaSGSwlaZgPkko0Vf-QGHh-Gu12gVNEwbOAV7ifVRte0KOKqGgQAVSr7sehTq15oYPGAyYVBNY8_Shh5vCTz3NB50p5qaTTvWvsIcJDV-t4ORts0ZLKqtJCNY_O7iPJCTZBf68RJz6-p_XMD1ljKsYeXemq9gsaU17gZMACJEMmsKeaFVikCrPm-NhRCGX7W_xxkN0U2hIVCS0Q-jbe4KwJ65-aqIZV69tAgFdob6NfEkaPoy3P4sVEUhSYCpQz6hRrVrfgjyNrVYRecDSdlt5bYtKsQQFnUe87Bmky_2k5fxOJtDbpgn3qfVNLh0cts5zfsUhKv7C-osHDGtoskBafmmZDAE5e_S35twTgJgpBJYYs8H6SOWbZCpWzdO7kKaDoV7tBKUjmNz_d3i399SI9YOxfYuwnu7Y8cxRlc2yypjgXQFBQMqGgJZhy5xuYBNdRU-7SOeoF89dZUWR26-9_OoSkZ6btRpukgN0ENoz_BiVIQQryCPGAitxuLos5VQYc-II3zn8zNY4o9wC1JqSVV3gWEP8IU0tJTqZrpLrqmOpGIoV92viviuNLPb3okszE6YEVem8ofCU9diO2VTqPaxAmMG_9HITP9I7F-uW-TQvn-s61JppSnkArAJ-mldo_LO7JaFKRY9xO8jSqn4PpsUvU1dPNUz8bIjsxaIvKn5ubW5aOcCCU_23Yy9yidN74IfdFpI5LG-3vI8UsfPJP8TQCnHHLtW_PeyyP6E0zIGCLyxg4htiRx5-P-SNgr_kf-pFGAtvIYSWSxYhqq8iExuYQ2JvrB7WQ61TuKzdF--qGr3G2kUcvWkNvSldVbCxlRJM5i_heXSgNKb9M2xihTT4HdZXZmV2b7g-QPB7jKvwSB0RLE8REdeaddIuft8VsvxSF4FSMqbPNM3GPrGz1t1kGr-F_RQbu-RrBm-qTaERdnZT0Wzo_o6lwKfiUdFS1RkFzvCtdnEJgxRIUGQDyns8BA6jrBGNv80rnpJEgIDcYghY4GyatpP8GmwSsKn9RgFUXJ8I6mjz26I_tBzx8R0-PuvxaBpQM_x_65GMPWm0Hx5GL9o16II-waL1j76paRaoO_ZiupI_NhUauBZ95fYC2UBLe-WG9pliGOKn_AtbDJBCM91Y0E02FS6zMLJr8SY5SDVAR3z-Am31zM2ctxtD0xIFHUkkaimBuFGUK8L-CTngQvUIP6hPjNkQxvAqmEGud400ZUjGpAuFadwsOgDBVfA8s4EoZvt9D6s1flGU__uJ5EztcLFOze2HP3JAd0XHZ-gLxHd3oE7cJCf2EoLIiaeuvp6goIcs0MkcDYhR_DvsyDcPSE1l8vO8j5mAw2BkPQJB0GHOYZ0uNtUbqCklrZJG3EvBSNeIaCJe7SeDiM93ArDbpht4Ug6WN3Xp1V11pSUKkF-sys4-EfZpUASJFDj2GhwxaSC5SIesAuKYfU01DxH_n0rK3_xtjo7hpg2cfBzFcjvaM1o26c67EG8pZ-_nZR2mInAydhRUUeT-XZnvJIAu4btlNA3LR830RqS1djZdCIXD9OWQH4pcKdWJCDJAteg3uF1mEENwV4yquFRuUhnW4JL_DhaCv5Y1rBaKm_WdH7ONQX1CC-M9eoImzoqPiD2ccrOnuSafpeOtk03YLLK3atGrPogBpGIOV7Fat2bsE1mEgRk1yuRtr-7A7ps28V5sh3Dif7DFOrXevFbG695eFU6CbTR4oeiKPzBM8_0sWgfOKiPiny7RgT3u0D8tkxh9Y-_ExA8p0gmMevUmFxpwuYJN2dV8nF6p5S8TrtOFJHMwwk2qVIzkqmro39A09zFPzyi75WBOXJ5H7JLKDA0GOOU9lPci8hqLKw6d0MLCHZCNYQ7ft3vg8enUSqkzD50GjpiD_3o1pRGHXe6W1iHlO0Xovle63VdtdAmBdSzWrZvD3MBq0eJV37JfZuSyE04wrKJakE61WCsWeuHSB8BfM6FOj6zt8GW5Z0YyRDXD_wpwCPQ32TXqJhg37LEHMcxxL4IBHRaT-HXkkHB9sZ44CBWmh8fHqDql-6oNOGpJUq40voff2Zejg3vfY6AAlalYfiuY920-_z-qDNkPlLP_gXxfKNwpbdatRORI3JXoFTOY_prM9Aes716VEgGMSfCLvPuWw7RPkHGL1g84wwA3EwtD0X4wZGMXK-x9t_xEv8hxND0b4k-aPBhhwO4AATVjGH4NvryPK2Et-rKkhaQ8Za4yUBFzibDcC6ZR1Fpzwp6z4aFeDAQGeOwFR1rdeN_9PHDhj1j4bH2R03Xt0gwWllGm_QPQVlbBNIsj5XGLLcGueI3HF-D59KBmEZWXZ8mQEikc0FmBIcqHpTLL0Cp8rHlstT46Q1VA7TruLtna7Hq-RhdQFWkXnxGoOwC3dvY6v6_pKe6o1HGwBuVYJQUmIqso5gyHvHQ8Av7E8q2l9ynrCBv-v87vZcYzYq80PvgbmLrDZG1C0_6cWjSerJAAfZdKWF-KyRHHIRjR0NxibYhLWDeX5oDIegfCq7AlJtcBygJhPVg9AL7K9GY9FUB0EXovMR5Yuqy_aND55IsyfypB6kcXRu2bI30HEl0Qxc9mBeHJgWguxapWu_wDfZNk4VegeRzSdJlhLtOFGWoMMjXPeVXlndekTMJaRydxDV9DG2c7EhLJOm_FKLh3PUxA3eCCj0FoHyKeh9OYT5NpaDF2sJd015V8Bp1zCaSRbaPPsEKTHpnWutDIl5ZaJ7gJrxrGC2P-t-GTbdK7u7deZ2DAV2aFtXRX1unsbYmHggKV8DOWvNUw5dE5MvVSgtB6lg9reqzBwxFhxjRjlDwW2Ll2QgKjHQNvOTX6dybEMp1REE1SfNp3KwY9AgwlHI5U10atdqcVZLxcq9xNJgo-GDNwWIIlwmEjHpGZK9kxCSOdtuB9gYSUbEG2QcAGy3443Dw8vMYa9U550R2sxlonEspTdtALOU6llwlr2PwxZLo90EQKBXCoGLy0OWNJTHNlS--NelX4sHh5zXYR3LDX6EbsA51Qfe7PXF4L89WVqWWJLGzwWnnbF_7LYcjG0LMaJILxwAg7iP7Owm5HX6ZbKf6mBpPOebSyHAqcvch__SwbTEwqTGIhYi3TBFfxI63NrPQlQQU4WVwFuwpLOCADgH4qaQc8hbkkOV6RgqaCUl7uOMXaMVpz6MRLQpPignz3vm-GhrRMqqGceoXU3HsJmT_lQ1QvztPpUded0GGw5Bw-EXsxx1L2rr9Gh5ZJfFiMp4kfPPhdCCDPFiBtqKyMyR28K6hbotiANl8XeWXvUknvcmP42Z6CF4voHXwrRngWt1cVdljBVNCS_OBYg1477ZAiGCMNZhw-g6JEgEAbXaPBJZQQz5lAcoxQe6-y6h-pSEjlMzWMffmyIbHzMQ5kj6ZtNqluIiPcrQROao_b2mxo8p7m2HbcEOR4TOzLuY1jwBgNL6o495ITJqwrs7qkb1_0163C1eRx2GeIPh1X7iEOHPx_SUlyrAukEijqs66RKdqQD0CSeV42Ur8tU8dAGbwRn5j1-lL3nSBvJtXWSTZ_IuVrjsJ2jF3Nq8gLFjwQjN9VCYWkbD9kxDh7gQAUBJIRc6G7islBEEXaB_4K3u641gVYUhA2xE730YkM7jJ6oe7eDSx8kbWLTElBSp0ccgiyGQw9imBhxndEUXs6DfNWI9LGWkvdkmQZ64TseHSiZI8_yLAvTG9dYP50yy7y21wSTeyIppd5ozId4jZQqFvxPrmLPyI7RNB5_KQKP30AqWppfTGnqNnwIl8Fm5krKOU4BRN2JHhPBmRdEkCzXsANsN7FG1v1-I49VNfG4e2CB1i6MN2mMvN_TIG1MTEbMmiFZPC1iVYnAUvCfk8GLFO3g1s4nurBU9OC6Z6g1p2giYIbfVHvX1dzTLerV1WAeclfh7-d6ZP2XeLqKj4sZk4aKizk2LxN8yx3HQQFkhfqVfNqD162bxTFJPB9Mr3ywwkUE4YLvO2LxQcDZDTk2sTjBnWI_Mwf2Bj86DY1YjzrEacxsg1ndiHgRAuxFIC2foWohvCCBSng3q0G3YMS4Gkz_jcHs-6M6teM490xlHIWXXuQpRvTqE_qrjqaS7VS6u4b5xhILXDoiDOuJHr4_wBZSeGWBA6a-AYY9HmiRYqwGnzmVQaeCzthkl1xhKZCcShnK3CeDVbBLGOdFDhNWPRVbPanRIQeqUTfgMyZ5r8TEJ9tU9EoKgbyMxF7svbq7uWFA96l0oo-3LYH7zxjI0pDR1AzGC7SeH-sqTw6ANExZ8rniqu52cHfcE-IsERiIF1H0m-urV3uQAK_1CaLi_4Adoe3qnijduNB5hMk9nl3kQqRsY1Xnwi3ZS1oNP54_iDx3fFioJiUlGqCX5OPf45T_zjNKpjgL7YlLEW2OmI5ULRRemaAM9zTO7F97iCy61-GYdvoBZW9Q5zUEtCYx3jRqz8gZKxwH2yqQJoxAmF092Q5JvEhqrdYXt4iKOnrhT2Rh-nVWYH2ecrb_cFTfFe5VD2sOyisc7Pdi44ez5uMndRSIeWVFeVzoD-QsrqyX-4xV-Fy6XgJ4btWuyClQNEpp2VMrwaud6wSH0qPeEHpCIa9HY3JyV2XbUnsZkYZ8SKLYkcw3Q80PBSA18owc2rRpxQlpiYR-X-aHc3bXcJHUN4UpeHj99xaW7Jv3bvjnhI5keBpoBP720gog9kcPNdJBIVMWk57ShbwsEDAR1cnYtEPS7MBKF2tXDshxXRQV1CpOmHJ0_dD-Ie_FS1WgH-HmaTLAkn9uxQKajqaazT-ag3fYs0yFHVGB9tKRw3JWrH-PDHXNPvrxjV4wxbDdVjOos9eviVDHHxLaFdAPopU-StBkZ9X0sxJRfMlax-Igx0anbsJmAokYU3r_cq5M7P3EYQnM8hTt5SoqouwKlj7uNIvxKX_-6qcIIetFkV02PeQKJT22ozf62APvK3jmWBjtBZ521s4_YgwyPBls9Q0LnEUAzES3M-BKS4G8SARgbgx2tRZEpPf8YgXmGr8IV44FxiPKFLjYup_oTvGoQK3GdvGVkYjUd54FwrCaTEHHdvjN8EuGxWRmGqLLBvxO1y8c44dHbTOKPqwMCCcKEuSEcJvNp3pjOAYewX7KUNmJk3EdEB9Q3hJWQ6UOgsQrhysGCERHlz-iEab-E6ZUvNkU376bJXBSJNYkOGD9XPhd78xPxNxstXYvFSmmnVjAlYnkTBgJetWuiNCzYO1Ig6lCNUBkNpgW5ewUyhIwBSZvYiep37Yzko9o_w13ZAnCGuq6K_aoWptzKW2vp3uhLQi5MSJfbO5goaBrGrI622KngoKTfVmV_YSJl7_5BK6iPhugs2XRh3ps26WHpdMUex4tcu0nZl0NK8yFDoKyWuUeYtpL6p7UbPJmvUI4w9Wq3l2XYPDju9fo13AAzN5MabEl2B7DIUrO_WuGiKoi-Xx5Q_RVDQbaG0WbwA6L4y1ulvq8a5v9hLsAJ5tr3Da5ZDW8EqE-XzyH0OCJAMidTAYAXLBiS2z3P9CViB_aKZjhaUpW9pmDdM9LSn4BbpWx9GXEbJUQkRpJfHE33mFfuHepdVopNYQR5eyc-HjjDHxftHoxkEvSAozauufGwHDcZJkcbRyBpy0-FLpUxqLT7UY5ZN_iirhehBCOIW3QvvVqi7zSXhk7VWSE90YFLi3pLnDenwVF53vYX8S-wD1Vy6YfUsomr4L5qqiYqdvURA-DAVtG9tyDM5pySgdqAcS58aJhy4SnuF-qzV7_l6JFZtnnc6OxdT3Kb82uGUsdkmNKxZ5T2vzMTxMYf1aYAmnBvRRf_bXhbxYuCUlpYBgyV5gTTqJlPC8AGn7tBl_3oK3SAg28nwyBs-v8gUzWe-pe2bUBh_ma3-FHUMV1_i9VSNDv980SZgCb9DFLR--AFkrQ3QGRkOgGHheCBC0uuCDv6B3HRxBNwklU8GrDuyzMgEa9b6P8dJEdAxhpMuDrQHI_Vg5YUds9Nb1JO-d6NLIagueIN8P96nmtxjySLvIm_i4Y9TthViJzg9sxbbvrcpxodhu7Mei1GBHnj58AgHvxog4I3h6w7YhVTT8-PlEDV4s8bLAZZ2D1anHXR9Hr1u26PPEzyOA6BJNxbU3XRfnmshzX9V6FzT8c-2UNHb7hphjh6m57KjYeePIdPBc_gYS8UjD6KaQJiNkRAN_2GlfYDx6-y_afLqBmdzdGFYsn83X-3q0_1PfB7PWpSJJQtlVeBcfAanYVUdbV-wb3zIZpI_lnRSXLbMp-Q7E4HZzz_i0yjvOopAH1ZMELstrFuPly454tZ81D6_W0GjRbLBaJTIrBe_kS_DLz-EYT4T74MR39qLXali0--cENmQwCd8kXe0NhlCjKXdhRdbTwvZtAWmhTVz_CLxVxPJzy8-lBhn996kR1e3PjTsb9mLBZ65--7GUlh3IA7mXZLNVY-HQXHPwH6vcHyRG9NJIzU11fcUZtTDphQ99LGMRp4s82YN6nJhpgkFHxa7vP9UT1t0QDdTGuuwtFeDm1qq-GNMBPs0c_8KPK44k7_b3UnL87L7_KVcBxM_D8DXaN6yBGolXD1PXAQ6mkqMVyFWn55mOYHSg8-W91Jj5cxlfSptMrZnBkWPSts2wBZRMl20TWSUkGVHZ2bTD_VLSQDSq8eqpmEhURNZfTw9x6-wuhzExUGCKP7-Jc0894Zl7wkce4jqtx-MY8UxDVnL04rKRcRlrIDnJs30ogj_aFQczN4f3LNRVQTPUVb6H00PIlTYMhqAQML3vKyMrlxaOwrAgfYmEQ3KFMGBlZFzVSCmEYcSILcHwv7_SolYJZKEJeiPVKMFfwjaqvfU6XFynf5ydC3gqQKb_pgnD2plHQ6nyl25Z2p2GQKghrRVYzt5yK-FngEiEVZKWUPlPa-WPc7JJOC_3khZm0AHyvMj_pRJc9gvx6srSW9j3X9SvalGGJRa3DHASCcg18imbpNO0Sa7ijK9g_yx7a_sCz8OKeKMOmldIQCquJRCTnURNyLRd3xcmmw8EPfFcHb6JJgbkjX8bfLZJxI7py1dlnJJX4XkXoQoqmOG31DJ3KydC2kbuFzxQHkpCP9d4wxAmElhWUAG29amYM-AXlwyj0UdlL9_QOJs9L3WmdXE65AyYtcnfM96CE19uddrNccSQ36ftZdQc_5LPoLvTFg7TkgDwA3xPIY9f_zGcXNP1u0Hwfp2IWXrHQ38proFMj7e-JhH3JG7umYAONAYSkDegNZtBvcjG6faLM0wJsDIEsUEWnQaqQWbikF-HL5_cN3IzIio2wv_6pAi99eEmvwMf7UfsnfZKvlHmd4j7Gs8bcCxStubZeVMuIjgieaIX78fvAdd_BDqBNQkVSyhmHhPvTYXNvcGIgV0krzeIB51YY6MhOTco7w8vT9ng9UF9t_f-T7zFhnTsTft1RdcdL5hsPA5k_7IgIcqKmTmcLyRAfuvxAxGwEN9K0U8z3i3WC_madEcDdrX1a8tg3Ck5AkXUI9u6TC1ySKSqCeTwc__aawqKDJMJdVtC-_iuontvurJyP3tz3bjJaCGIQA0qX7iJANgtNBGyBXgjqANpkIudwTK-IpQy3pVp0JurAWwtsT0NmBfeeg_a-8c6tvl0_mpoFMHYe1xDfhVu2Mejc1CQz-BRv-THdx3avFTZhwDFuGr8LuznV8qLv7l20txOS8_dueW9mBcGE78peAsiBYnOFXP5RyO7ueTYClz-eutO2VXpNRvRS3IPsDTHUFoLyGrZgF9q8UMRtD2oBIaPeT7kZldRmYME7zsokc6xo5uJu9TkIEqpOMRWbeTT6C8J9er6bua1ce58RDuN3HmAJ-N5QCCM5TbSLRsIV_9jkB9r_f0iu9SyZ1kpSwGJsrxwK4JIwKD03a4z5wF5wii9I0BVS2GyIWjpZLEElBx77A5TxNk0JtvXZlYSg4oZHwOS9gktW1uwCJkhYhYPAJP6jGt7YV2HrVpuzBnd4ZcbjBydidWzUKld79YzUPmakni8nQMYJgmuKXgfuEBxe7bASe3Rb6X64DgRtEeeaguGHjgiynSM9XTceFVmvOylDnoTwbSmVKWTAIR8ITGp-9Ct9-bNhVtd4iV3Zn5ubF40XBqNJf3U3821PB8PsKUi8xvkVGvVuNPPTwMlWt64urhLno6KHi0PqW1W-KGv8iO68DZ6rJpjm4gy8AYF605FSqF6sNPXT4dRA0zSFD9sTtQofoX4wfHVtGnEe_krhrV-bmps53p887buD2MIu8k5MelrBDa2AxnnOaHayurEXezIJCX9chO2sTDkOMI3NCtqE7xd1dWXnRmaq2X2-ZRDc-PSWETuVQc_Z3ABr7Qq5iYMmWROqQVm_mewKUAVZkdKHYizNtHL_0ilM3dwGNTbQBgFP68hcshghe9YM_Eqq7FdA13GMeXKbq2-WJ22XEU5QzoNXKtG003FPHHoLsQ_XUbmQc0vAntmbcJHngHDKTweCzCQCQkHTKCx3HDq_fnkEEWQI1dbEQ3G58pcGC2OXrsIuLrMHMrjU3nvKp-HRFiF-qlixHi7Ts2SudN3S-LWU1xY6sLBQHLVTANmcvp2nZqqp2kWr0UxgZvbTDw5fcQw_CFrtdq6Gxr2Pj3bbReuFDnuO4piR5jf7Da_QQFAVLjE3yOY9p607uaXQP6y2sY7gKM8Ma4YkQc39SLYS2a8T5C3ypBMAI03LGVHBVYjWLjL-LOS3Hhtn-8r_EjjqF19q_ZMR8xukztsEB9IA-T-C0KRzK_JWvdgrzck6LWFxietSf8uk7eYnOGmA_0L4pcq7YJuagvTfq0sL1hIVpF5st0SaPB986Xb40JvbXFqdnr_pdF6ESlteVUAjS8gMzX4qwQG4qL7ifkwvq3xPr4v5lEghLh7xIm6UtKxQGpxJHmie3124YsiVPyT6TD68KX3AwjDvy-7bJOdEpPVo5uXJka14kvSi1kgqW6zqVAa5hLFvjVo70wIJKMAtSaQFQlgUvqANNMq6gd2FdDSceQbNuE0_ZYvRzvVYrjumURvOCewQ4ebLh0_wiq5k_l7F85NGvnPaUwpD90_uRwgBDZOwQndRrlu-KaFnGNGJ6p9dMmtXJnXQQsKRvXoQJYN3Ha4GiNTKJdS2fgUMtI0gNQybxo1y4-5LZbATwdhO3Rb0F9QAAhX2hWM6CAWcv0sBKvYR-l-nUnRe5-VWqOFZTRm0YWyGIZlFkKMcUAYMhPMSkigHyGsM6c9qhKoPZQvax3trm_U5vO4MftiG3hM04e6-Zw2a3OJBmydb5PnMc4kGwHYJ_mfXgI5HYMuAnb7mG4XsveHcxVfQuGGGb0YfFEM_hqiRt16NULjSmP6Sa4o_PaMm-F0GCHm7Y08PnXcVRZ4LDJKpLvJsQoNACl6er0CGTNIsyB9jCDynHKCCcBk50PAyOYPkMtsZgtvCiGqmkSFVeJ96vX8jhVOp76xPx7xbmkpqSPBdMp0HrI_3mQMO9cw7bW4eQdkSUFuaRKGDv4MJBcwQvHOQEusXIJheuPEWr775DAVtm2EXjWwr07qwf84g2uWWaGDRmu28YF88HTWzUfpgDVej4w2v1xcQULfEC14ceCqJK2OTwSabxNuvwhjmWvYXS2mpWkaauLhe2ghbP0i3dWq58WRYN_nVUmhvUPzTt1x57_aqZuGRZhB6x9bznL5KalGMQyNT2Rn1P_UOsJSAJqMNdFRWUeF4s2rq1cJeUWb5M_x7xfK-kIHH1XbUVNaYUa6o8aw5gdAxDBgFx8Pe2-yOyJf3AxhGP1CSo1xr4zD_3TA_yClgza1uRNboJHLimB80sTdy93gd1Im8Ed3DmXtOexZqEMpLPVTe3Ot64cFlNuU43QO75AaNGbsPRMh69YishJGgrKTb7iajj6_0e6YSNxuKg0sif5_oRQxbY5-jPSc76k0bkEbr2hhQpgq5jgl_b_Ns_u4ng2WXE5OPEMoh3yOXcKGg0g5XCUwzyZYTipEX4A1neS8wWnP6DyLvJU6yrBb-7i6zPrzFUvndXB0rkKsRHloeFxtO3wQiiundJuZwSHxuUuZwyU11EeZjCJQnCrlldcGvx7jC53fBVOdEC6_wQHOlkRLD15ExnCb8SRitjT9O5Yf30oENIw0ncVeSi8d3_24LrXy9xlkKb_O3apyW5fS2SW9QakCATBi-PXIKAegmDmJBJ4bi1COIxlOatowcT58InKS1a4yrVR8eaft2XNP6cCtt5hu5Z52GxsRen2mmWq6S73KPCugfspMDb-kHs-8KhUXzlndU2xV8ko5ZnorNJgHNNggi7b6Q9_K14mwXvKGp2cDSRFaHjsT5G-IqxgkHUk7saJnr3VYEuHSAd8npwkC6OC5ZMbWBE4UJcZOyKtkorvL9WqgrBma2ETK6jrN1Aa5VQrdXDPXQfiUYkWwhs_Xibk7A-ycOjxzFerMfrno8CJcrMY-Hm5t9KOlPlg1AxeXy9SRHRT7Thr0H8z6Tnq9C1DxO91SP1KL6tgGOeE9PKr8e1LHYhGVxpXfOmtcZ-XJJvgp_pZiYfE7SrlukJV-ROd_O-N6wso-_Ug_wDNDpqvezMOe1cQabIDDihBBIl09Dex8GtoI222w35q74T7jkgara5svjwZJcuWAONE0pmOBe3tKkoqvntmKrLXSFKuHqvoQd2zfVuioZY1QNxJJaRGE9R8-PO5PtJvSx9iBkJQrPZdwI0gnk1SwGEXCqEKmCl7mjMTTdt5RGXHfylJvSUx6nfcu1m7X4-hXZTdpFt751OMvyUuzOv7HF6kt6zcIUMkdqM3e4yiQ9eNQYm8y3XUZFWO0bN5NWDQSHwBQwzotbf_h97lLK7FsYgL8HAvyDX0AXARo4kdOqSvQMpPynodNbdmAZliHxrsVOyMX0bwd62cAjNCgMVqYvW7o4cMvRkDDd3f4KxIhU-z-VZQMXXn3KcUcuqxjifyyity_tKFS0jXYEG0DRvEp_B-mdqs3yZ4_Zu3CP8Flo9ScNVOhxoDt17hB7LLz5pmC0_GXD9meiXWBQpcpj9EZBuGOzJQkMTYbiacMlk41QAkWwV4sUDhpS-8aEGbnGjmjNkErZVe-Zx9FVeEWGf79ABCuEFFG0-uMtmb68D8yus0sUMlWtXejP-VwZpLESiH1Mrm0Jk74LfjvA0sI9RuQYdzh-KrAv2aY_Cg47bzDNxEJh41foVh_Y1b0kqCDDUdbuErUyWQVqEmU8pemZZ6KZ3p9Dxe3MIUXgzK5NS7KM2vcjstnnFgYcLvad6zmmb-YkGV8xYm2AinaOPqosyBYvN2nWPD5Vb4aEEAGGhgArq5EH7D8ZD5gehFOB89lqA6vBOmdBS6EVlm0mdFzhYBwy4HXhOjQD_4HbknfbwXwYuFiVk5A_WiW7s4Ew82eHjbBDl7dSDRayg2TsZUuqQpminB98F4_CvMZb11zro-_Fc2RYYRhFWxdUC0fQ7amLyVSUwT0TuaxtJTS1OrIB3g0L8J4BNxTfQdFPj0yRCYXJaJfkhQ-MehJroSAszPb8pHn-Pcgo4CXP0_pdfEN-nKGJylam_cOrG8ak_OdKNg5EsK1kNIWCFmIP8s7S7CY-jdumiHKmwXoHR66wCSrL72PwQwsxg8KoCLWLe1ytbseMNutLNmPzL1tNc4ZJwUngoXsKY0ut_GFMNXA4UazFYnY_KVCnuA9ikbFKoyl4-Urd5Ia8I8V1cqjBnBlHRsiRVoTj12g8wm_EcagP606KrJC_fCwm0VVZHuKNIe11tn09CJm6BjfUeNKjqcSN_y9xudawVPqY18guFaG_l411gaDLjuVaF3_6nGb7S8mopQUAzf0yO4m9jWGmF1vcg-X-gcAa69JVI4uDQ80z-o-NEyBMXF2IIT2u17aLer3wgsEf7gNajnJmMNZMA5AQTVaNpdj5Iz_SUKxCXuau-7diYELbbNfe39qnZ4siuFW1P5NPNobn7yeXAabWCf6QRGJo_5ChHSYXuUtClhCfj717Pwx4o6KEWsN99x3AW181MO7Q4IqAMt1a5d0ouc7h7uX2ScGDwaSRWoRZF-Xy0QKTDee_8_TKgfxQBc2WC2mYGTLb_9CI3FaKVqNFktZtw20cJtFpx0nH2JIP68BLO8Qss63w0wZdFYHyAFWWMxWjeMvyufrOxRxWAwaaoBtFmdNhzdeDOXDDDJw0DjLTxhEaBX78AdAxqR7IusR6k7Y4-b-NqvSPHI9hbpvEvOWqMwC-2wUPkHemqRREIOqFlONhcSIkM0o2OWZygKCRu3NE4RShnJNcdHZ9jDbLfCWIGJ9vlkkNRA-pva8n1KxtvPqan80qgGg7HaWSObmloTJ_cmJDeTkbqMaePdGSm_lusNL73LZ6jwbjbnn7dT4meZsfjPWdzIoNw35kVwRxZsl8g2_4gOmm-i3D24fKu4UZ6gq1V8m9mfryTOcakfYM9OkQCMC4gGMNXRE3ILZ5ko9XQsmLy9PxQVBclR_Vz8kWUn2eYmRToO6psfRPg6UeF3e5t96eTANmosXLUvUW5qBy3WD9iFQsIteWH2h9tPrcwSBxqKJ7OplYfPKv7YtbRPCLt84ltHBSVeOmDP_OohIUdvwAz65Kpn0X6p3BWCSKgDIlZUAhPVojr6etQZ7DW3BtCg_comnRQyq_XTOiaoKH5iKwkyYm-WEYhJNBf-HN4_CnytfMlwJlQOaDPOnYE2ngnTj2mXftIWOKhqF5B8KZYhTX0mhCzOvdxsQVViU2uMiTzTQTeu3DPY5EATkSZqlGLqvF8y2KoyOqLmZBKtKm7XDNX8LZYG1deb23W7d-is3Gx3lBj54DjTCqk1XlkSAegIIEBxn22MSWlPkuDIwrHFhgIWMvhma-2xSsJ-ilWm66X0TjMA1eXNksoHZQOp5haeR5zgez1IR-kUCIY1Bhpqo5tOOvAUBST6puCbY3B2etOFblZ1B_R3OUDnBVWHzis_kh88kb0S42gvbKyFHVBxdYM-RxayqWHbGMwWbCpQgqVRgzNCWyrbO93pFfSbRWwxUS84PEUe0MhDot1AwfunaA4-LzixKLkB_drGvnQWnoK4DdcmlgPyxjJB0ik9QxcXv2Rb0Y1cP6d9AorEjaCfceGrqY7biL2P6vCHiDhPM50Q-pcELKPsq1iWBEt1qRyVC_3uFwBJgAwSlbndBr24pQKh_AxX4ydMjivYNYzFM3vQvcJvL6vNLfMbnz1d6sICG7GKvz8-krUGnNj19gL0P7WKN73jRGCN6Oo4PI6_upr_NR5Snvy5mCOCQl-Tq3oiC87oxTSt2s4pzbeoWZ4nCpA_sq5XmCCW6ARd4qqCezgj0bTxJO6EA8wiNrezLiIUAW0jEMaznvDj0GmZPbrTXzilF7ARUgBoRZ6gBxo4wMlAwbTocmBnlBsnTWP8gRn96l636t1509fmcRx49xA5wq-RhIQmBjYv6NN1xFlDgWT3NX6_wDoSvfiP4HsyQzA5YNDkzbx3sQlYH-0fx3RJct7jWcrbx0XrBBTtF6sn5PDT-f5dFRFd6isFX_x7t8Bd12rr6jq7WyI-zk7nsxK-T7jNr7uKBSYYP8o2UvWQdbvEC69Plm9W8H1LCYEMMAwmQP_JQTzoHomuC9D0v4gW-qoS6XanWmyzqJH7K0pXENTDx-tECHvsH6SQQeEaXI9kNlhT2ukGXDPwa28RtMrv-NKfepm_jGg7W1q2RLzaZjYzXDJexVTyOz9Ku0BdoDgap3PQ_Mk0rUUJVB0YEN_Qi4VZ6LNEo6TLAtOHdx5jHAzp_JvyATISyrx6cnb8mriRIqTinc1UqqwG5Do8Q0YoHRvxDSUlY7d8S3FfzqnwWjxHDiGjl75e_1O0qyXK6JttzE8WmTlqewfrTMxP_7_YIk_vIvGLL82NIah1GioLSbceliEJwPk3PV0oFyf03T_uvOS4sXxPPGqwU3bBWoQ-yloceH7Ck79JZQtk26H1Dfw-FjzjAVh9u4qQWT5JEgH7metPOqIPmpNaNbvo8cb48zIWenVe0GC_2y83CyQDflxCjuG6s7AI4PGA4aKO0tXk7sbSNrMUkpX_WCwxKKs0nCnFmrKVKff_xSW6bm6QIxAUsEikfFhP8u6F0ZN49RZmHBytCyabkNHhka60WbtqH8rs9N645oW0-xFB7aeL8_DadyUm9gBZiYkpiWZd8BW0YCF1S5vw4HisdYEGBo-LyX1EpfYlopMF20AugjWo98dPKACRNmP1IBwlbpx3qX1-8WxW3gh7GUJJ7d0zxoYE05aF0kOAv4BuhBMAlzbCqLaI1rvrjBu5M68-5FJcRBXCVDdEAMoaZ7tbA2-cqnX_jO0piJeZkrxwZVguPAhH3fF7n3s-sIbq4Szld-_lcpfetBsUS1Sm7xpoY6m9nGPeTtQXT_ddHOT2JR3fVH2yx55QNUoUsgsdZjBkplwT11mBh0qUqR5wN395JRdXBdeXF2N6AyjVThn8O7gq6zrCYRAOACiaKibAX_A7HAnUxYstcyzcBtFkaunEvaWnt9fwr9s6VIgGV_PC2ZoCWU9rjLDbnp9esLeoAk4ZuTpBLk-VaHYGjmQPobBb65V6aJff_ijKA8T1oj6QSuIYJKKB6Lv22GaPZxHqVIbxHpCdhHgHTJGO8EmxC5yL95X29lrBkq3FboWzXQIZTcwsqr5fs69uSRV8Nl0GLiMr0TVG-5PhZteIkD14pYToTkGZ-87_FbedFqYEoadM4JKb0ZgY48NSSAy9D34O5O1KXhxlKTid4g4Ru2yFiE2g-Xkg40N76wxf7YSyQzMPXZtQT9PGO7ryaXrumWp_L4y94zmZ1nixp_jmvBiYzRi90YEIkVeiwG_1S1JMMkfYcmclTH9Oyk9FGDlcZBRdX8ZW5qXatZ1Awt5JW8rE_pfKoC9Fe7_RWFhBze2l9V9fji9fLL2x5T1oQ8SYqBpAxsCUqfoWi1ZKksl9JwqEKrdpWEwtZ_Pau3NtNcOhV9NHqCXj1x5Qwl24ny77_k1MXcV0Lxv7-1ruRP099jGU4zraEBbAVY93p3i0yanc_9s89OW2gHgyOvZdpw8dToszb8MAauBlTxSSkakHQ8sP4Jrg_9JxnSiIQL_sbqFtkbD5G5RcT3TZo2zcQSJgIuqErv2wu7qeTjMq0SC9JH8nIluVMxLt4az0dZ48dfn1HHhGR0GeyVApcUm_JGrCvVa1jv0PQDjFhWVMxiKCoaS6oWmabnnj5xF_WT0uPMVpdlUAP3Bos2U0xTlSlEW4UgPhl9tsIBqKcSMU6KBNI9J2WYiVPHpU5HKxK31LUmK97wMUtGSRBhW1_WIsolE5Gl2tTVDd99gO8E5L_qSXQkOg7hnRoSWmhXtpAIZloPsjEz3Pcl0oam97zdwEopMbDiNDpYi1fUHpWPH93YqqVPmPZ0cy5hctVTI2SEkB5DSRtqZx3Tj0B3f4CIFMbixy1o3wgc6mluWlQBdizOwOKRgJ3uBa95rSd6X2yHXSadikOzfPXDWMwMq2wLoVxIJZh129EGXkqjvBEsTDTk3tHegHrUsjP6SA3Y2tjp1hnxZXlpUsSJ_erGF5y-hqrUMjbhRm3zOHhXplIkKipp7J6HFfShQvjcY-oHEc09SB4cTyWKMVQFMO2tIUH0425letlajl5foyIISnn0MwGaPszy3uhMPBJoIEPdX19rW1E0taAK4xUf9-QAQjwA-eC3GJuUTmDKyXopxj2xvu3sXpPPGRM0QUL9PDareMftj9-CIC5rMhJSGT63JwV5SAF0uOESij4UoHt8kRVu9w88_9GVr3-r2ES841I--V0CFBRxZyKQgV6QHtJV4zBU6Mtk7NIbZAcG4Y3d8Qmg90ZwLfYC4rfhgn9fjr_PMPNM1bQtuUKJQ3KISp3TnaOPZ2je7e3RP6BGZrkH_2JI_PhAPgFbnTqj6zfUSWg58Sy2kFyOfcawC3UtMilhdEAsCI9dl5mPC0MVVdGr3UAQOygmCLULjsJ2kB29DMVs4oLaT-wt2fkhfxS2JyTG_GAKtfkR4kwXt4IBxWYEml41lXjgOGzojK6Qi2NUUV7IZKEUoo1guayDxUOQaeaaFVhD83b40p7iM4pgiXyUGOIFZkQzY87w0vzMoV_DAh_m4yfkJrVrR6lYpvIlsvmwRiY-ZC_uRiZHVnQVdacokGlmtclSMjQ-u_15hzA83RBu3JU5VUJwskxfxCbDZvGubBZWFy77N1mRnUdnM6NMyedvp8x6oiIPqegO9z2II2P8p0sO92_rjcEYi45ulXjZn8BGFJMzWdo_xLeky6RZvoqirsR56xGf6XGTP-s3X-8fSICvFQ_RoATfVmNLWoI3zQaAfY7Fmjjh-PFCoMbwnuL-y-uvCyjzH0zgwLnYIKMEXzEt9SD_Erm1LHspoNf_5n2u7_7H5kujwjWVeRA9QK_Aqj3-HkclYHte_JDP3yeKhAhf_vdeGjAslQSEX4RY1l8wBtDL2bIw-oWHc4NkLdityl0zO6aGWb0jqTQv1nz-pQmqhvNec-v0hRxeB-VNKDqbmbiTwz6YlPsXxRUvErmdADucgracJUWNNLfNgSXRd1JLHLbug3Zz_jtp8ZuYVqrWWlee5AWldcgzum9URUlw_rEByJe_2D9N4vhqj7DLUgmc0tSCWYUowmWuV-wVbw_N9wowNjDpapJeFecnjvs0UgB3x3RWt7U3M-G_tNN2EH-B52CHwR4YusPtu1T4jqXRg4oNpOyz7Kx-YEuGk9IQveXWWaqI0tS4mXBngg9z9IE8SY3a-xksO6wIeRoddWx0CoZF-uKF_824jfLiKUbSHOGHEoUdz0p2BCNZC4ldkQrT4TfKJU8AZXBNSpJhoGNGpSx5NN2YaOmOMYmlxOxpOwFw-6bV2gMGQUvhpcjZtFhK39bLZRf1rFo0yuhRazlBLJrmf25S0u4eVAUkfdN9atqgU5o8oc7QbuTtN6ZicwB1OZohzsLpBJfiMVyD59alRzAQ7rxreuSFV0VqVKrvCZeI2nXn8tQPfRCkD5wD06GRhXuKWK8eRDF7uZSUU7nHrh6wv7FMWc9_Q0RY_F3gF_KjgrbMenXlWY5cjPEn0af-1oDO8hjuSVAL5-4gNn1jHyQbqbRNpzCX24d9Mns7Pc7JNpK9npX2SMuKQngIXk6K1r1XzNLYAJIkDt0rAw5jpbjT3J7wCcBidFziz-G0vTJcZnuVgra_yGM9Wev3VCsFsE6ciug49WC-EDktkHGIEThcIwv3YpCzpxWB1CHZwa_JPLt208AzYlCR_eT0IV9TtdTdul06sngWvuXLqQu5doMvV0nik17PCDKssTbaydZkPt-xZpgSHCQPB6xHVB2_GC9O-SVjFTab-mnRLy-yhWobV-v0cXlNALdOKG9sGRi4d-25pth-Js3pfQoPwvUHOYYHEwg8d9BwEpXWEg6B-N6qSaOrs5AJTesmPAIw45VxpWQUUMrbHpWxoSPBvYZafua-PV2alIVD2DXTHq166UGVk_Yellt_wKc9duRD7ATX8L32Mpwz5aAuWwxKpG5q7O8eZbEwypSup_pBy77SXEtbyDqWK7b5ZWIwEqc5nDPNkepQDKMDNZGbICgPwit8QXg4Tubn-Y2SVXTYf284VvGwLM8mmMSmP16-v83YDuUhFgWddqZVPw2gnbwU1SM_gh0b66MFmtHdCJcy-A26kZ1oseXFF_DAsKRm_qHzt47zYTVFbCX5WkpPIEWTllanD6hKnL-SRuKlBCJ4sO2IRKgxR6CgmOanpgE8YRUhZhHLyDIcdxjoqD6tKKr4YXOJtWYnDpL7EWo9BH8z6CQG7Kp0mjD9FIREtRKwnlN2bLpC36RLJaKjHAnrwFUK4PHKO5ZgQQt_3VRbeCop4gwKPIT7UI7n2B4mkcglA0OaKkK1ZM6sj8g-onoNHpRiAcu3Q9RGyBzyNSGBpso7Cc7MUpwer2raaoAOx6l1koPQtzyyKb6p9SnwecgdDoifJyUhkwocOpSgsf8S-fRGQnx8OHWFUJGJmUDVoVgPK4ZCi2jFdIk-WQISUinIZGpjGVrGPUx__HvOvL3e90VIt-QFLl6b8Jhui5B13PAOY3HAR55QaSeO9RKmz7JFon6BYmWsj1ciyhteC31mH77bC3mrYdJnu2suZo2xdyo7ga1Tgi6I6v0WrJPnXOShKTG2ESg_pw-xb-msGH4EBZq_30kfw0Mo1Kg-Cyq9nSZ0Kq744vDIW07s1p2QMPlUrpTLFfMZ0rvu6sClEGBW_i5_qCkCENfJgmpyiDkH3lklwr-47VxmEQeAQM5BRk8ZCQrobzle23TDBuqHPSrm0GeNuhfFK9o0mG7b1BnTAKWujvJ1EnM9A1Ph4t8OoImuTmu6aTzRCMcTt9Xsi-jPjqOjIA_sYW10EQcrN1wNN5QqJjHIPnIZQBYnxCm1hn5z6jX7wUHNbtsAGQnt0yF1C5JjZG_QKjYaKSd4eGuGgwmte9t0Vb73VJR1qtX1PwcihrV6BdnGR9guCtakY49fZuv76ZhEWACZhwcR_0pIBjYr8M8wQ4nfDfT9vXqrWpMnPQJRbh74N2pUlM-fZ8ybMa_3PDQHykFW_WtnQBjfs2qpuqq52uGsyjJIkak9Q6oSwx6CJXGxpWyUzgV-39CSo84By31RypbN3vAyEPtFLYXpPExqCWUYstFM250igmwDkThlBfo28l1MYFc90nOizDVbVrZybPAe0E0pOFEjuQirjshs53bKNMLvr7re3OLNx9YQNexwTh_WhtwTE-PzTBhg8u3dFJPRkgpF1rK42Bp7t2_nrCNdND_WwWbxjxx_5c8fktyHb5nizMx49nExHR_B5iablBio8gejkE96WkiiSFtJh3CoAvIta_k29tPDwnJXgkzdp9RpvyJPmA3ToObsHEH2hOEaCjkR1wb1POaax4UoTMKYkOHDvK-TeXcPSiby2UYzmjhi4UydS9if0L1OD8Q093zIyxv4vZ93te9D8_VKWlYWA3shG2FuDGHLqDYp-reTBvV5ZDGG8cqDxvP9iZO4R8fEibHRhCJefUGVTiMU7pKeD2-_QSeJ2JYG4GVerY_kkSJ_KhIiJVTeGb0K1hcr808QNOGSjlRl0ZP3WRESqOR9Gn5HCW7yLWsRNc-0PsMGXrvthJwRdoVCagYqcnQP0QD9aHiqT5P5tPMpBQ2ha-8vMwvuFGytw9dq0avQhMawDSSdGCPPER1oGeglYq2D36uXr8LWuMeO5YYe-frUyPVey_5bg8E_r4WspZbErJM-EynU6yP3CaSofB7W3lXkjnp0RqGz5Vt8fDaAJ5iuujPPy4TNhl_mpJVefCA66qJoxPv1qR-pkm6iTXZNVMi33fHKsTgohOmEx5rP4kxyLyR6C7unUtMpMcKot8mFMVifTbG1DJbqf1R0j38t33969LFG-k1ThLA-9om_vW_9eE0Ee1qG2FfJSsNLraMWIOWmGeMfCM0x_y7L8RRPwcxXVoynMyReJVBWEh5xy3pCF17GXD--O4GUu0zScm03xLh8YqqMnUubB1A0l1RPvHYme1Y6U-v8nBEWyNvDqAz_-Nx9ESOPM_2pi1jZwFS9lKwPVj2Bp7NA-XiOCy1EVLC4d_UekURs-5sjCChRMPasZZ-f9Tq_FgqOdZ8SRqNajJYG-9igqpEQ9sk0fTZiii_lsZ0LLaPWu3saQd-5Utw6U3X3gMUKpAwB2Om0nf3DmsGd6tRYZY9DhNrNUQDwl3iRF3UhH_S8sa9PbFhvBrawm6t9K_teHwoobIzZtm90xE_F8ar8rw-HIrDFURNMRdvn0e5r1q8WKxL6_gOatuxWBcjnZPjBkp3raJjgELgFTNS4QWYk8cbFwzjr_S3qutYwQpyvsuBIzWIodpBYau_dB_tYVMXOZk8gsHV8gPTqHq0ttTyaOvHylUjLV-B-6B5DjSwlWXdkhTR7eXyoUGwFVwPOogiuT5paEBuArTE9auiVdzICKnQxuUCRYs9467NKr_UJfRB4LSRNTs665m7SJJ65fnLKd9NNKHeemhnJom1hXtYCRACv5yXBvKtA190KVYvpqgU6jiOqUE9AuoBLFWn8mf2XWp4o8qNBKpik8Go49_eo8768A3FvwN0hKgLdoCxpnd71QeSSdYf-nT7QdoDbeqNlzj29jV3VKf1lydpv4FsnRIpmXhMusLPhL2Kf_TuPkVMUWw4KfWDo4TjhK5NEYqdvfeWsjmfG_rfz9EfDr60NAgdBQlBYy4N4yOMaNpnAWh4b_aOwPyH1I-By3kwbCROWJb_N3TTgFy0gij36_1uz1SyzKeKFQwRIMcYrsUyZCeMDHLpF73kHHJdfkQlJn9E7Yg8t_G2KiZwlHXvvZqZsJG1ok5Wd7I6kWXZpBeqPydgZWSmH0xuY8iOokDKi7IZpZBM7sQ699viAGhCndpx1NTyFOQzu6A9oCdMwE0V47vX-0EyT1VvPdjKnXDJ5fAj2L81uiTAsYM-Oj0wN4puOf33Q09Zx67-fhHbnUybLK7Z0UO22VMvDFogGxqZUGIsxMR3SRRUzkTke9wGJva5m1YuvdHsCuFwiWyUZEVA5wgnkoxOAvBvnVhOBqehAvc5As4h-oiE-1z-uRgC06tBc-YKCa9Ogl9XSabtiQw0yyI8pfGnnHHTz-uaCcb-s_ulLj_BR3-_9cLflTqRVXjMlkNZgxLZCtz1LViYiWrfTx5YYqunysevuvilUYwL39Vh5rVEUY3ln3QswxPMKRIWPsuAJ2JTGbEsY-2FF58R5wX0wIr1rB8-1LznpAYWcchD-UjrC3DGdmEjK2o7s47T1UbV66heGg7swRmKbOHwO8Ld9vQple1cg5DZscon9oJJx7wFta6NZgXnG6O_UCcxPokuzKyxmDZVj-YTp2vsxnyI12A8OxNRVkdhkQGMy7jfIaSn2FZow1rt0JPJyj9DNINfaP1HtQCwXOQxv_qPdTza9JsZE3UhjtXgTu5oStkbaO688b1hNW9gcTQb_PDAdxCTntNS0MUQ3vFYB88ADPbdOhe1Oi8KIcfsBurrxuSpH_1Gl0r7wQIlS38UOU1TYB1i8NNWYkwrA9jxp07WhAJ65-L0SIrLrVQ58Uqd_SFcjKZ3MvNuZ48ZA3M8TTkEQILgOh_CLTrxTLd6x4BRrKnDykkZu4N7i1MMm2PHJoQZFi3uKHJ7PWEu3PdYJ1O0Kdr-ZdIJ0saAb_PiEA5opgmO_klYNmL_6-FhztvXx2ffuopox8LPJrRL8BcaJaWN2iCo7gNfORLwxMkniuPrcvONbmmWOmSBMjpMmXPwgRDQaeDwV6-u6g8WZXLyqsEXL5fPLOs9IdQv3tVfn0dYx_6mjzli0H7opL6H_Z569_hXkPsxJ5n_c5cCiuPUCdFL4ssGSp-j4xhckZy4CfalpnZdG1rzsrvEuaFPRvBsJQsXC7yd3qNtL4ndy0ezYtcUS1zEYqEqCq6IdV9GsHdNkivm0bo_bRYDbTwraGCMapfvXSP39PaWwUQrPA4B3ozdYcwg-A_GwpS3ilUuR21xe7ke-CF_EMES5GDh_HCeYdq4_wFPVH8kgjYzeEHiZTwNJ5FpBBaSLS-Un_pIniV1PpOwxjyBrfUJBJ2foub4zsIn3g-e6ykLV6AfPj1C7-2R8VI94Ftgbf-Fiie2nVsxt-5F3jSXdF2HC_jj347gP7qybyk9AldeJhH0ME9N30FfJ97Kv-Kqx6svy8a84MJsXc0qfuFm4iyx-guD6kKpmIe-yyrgtoHmJEyFA-WTQairwusBBcZn5vNMnk1qbieV6eGFUCnTnAq3rr9FWACGiu3r8rsUJp5EjP3B0g1406h-Rud7akCwRpLOi4jWaJT77FfMYqzn8xh3ATpumFS4miVmybwPh2Q29FUtRdXAbRKS5TKKBJtLt8NyjRdJIV6q2wbErlEGlHS3tT8ajjjG4L1E_hX1LfFC45-Lwq2JurCHvpIrS8VF2CNnR5HgNc4p9U6t8_2g7ta-dN57WDG6PwytAffnGaAus0GCDkfTi27U_kj98925qHDyQXGEzNjU_sACy5DlnS1YU6qOPXHsjDaAYapTLeDyIIc8YAywuzNrn2GT96rLiYRGPU6gwrbE9ShtNhpGlBLwnEFNahrJY5tGJsTaTmNg0eR537RQM9aIC_j-6RJI5kxrI2rbyo7VfkiY4a9k6tE5dRcvAzw8TIDBfitgGdrRGUii9vKvFit7wd9BDXGLCj2AlDGfY-NNeJobowk7A9-dXy1GNfIbq2iDa-T1GilOhQyi9oR_GrKJ1P2Ce5hRTv0DKrD3CZHuADhymGCckg_baV3YD_-0KExk8BuI1nIbr7ZwQOv4jMrekvLVnmQmKRsWw6KM1Kp5W9RBqoWpPUSrUFzhruh_KrTKZfD6be0uLvur8hgEvMEbuQ1aTtawRKlhn1LF8Bw0UKKlH5GU2t07w1sSCMy_0gv-AYI7L3MzzcNJ3pD-mr5K__P7XreMrYyNA8sMRJo8tO1Pt7xzoitWaHiUNehT7TT88nuEnxyZBVMep8lteWYK33nfo_5lnIlktvTqOtpHKdU8j47_NdXLNbBoXnBy1hdd8fJuSd71Zn3huYVT7UngkPvDduAE-p2TgI-gTz0df6dE89hGRhvVT8btS3Y4o2BXuwY82mMrEBL0yB-OvLAPbFv_TyfIabFceFXII7PnwuKJYzK8vN2pPZHKGDpe_LnRinTgSPp8GONeEKSdwYfZZw7Uh_Egb1zUjSuDdJvBV-rwzaUwBxHc3gY0BFJqhIBsovJQ_j6jrZW3ew9wtYWhesHH0VjJdvMuKCS9ygSxyQqS7k8trS6BtZ6iROTXl23hRfj4jV1qEhbXiqhkpoyl_yzJp_Pkvv1ZdzqM0-l5cx6tRfZPuCgK1KtFjHN1mndfiORoK2O9hOfwpgAwuxFkgi4zKpNO559EsdEw9QeVf_dslYaqOulx5GtwaHSarNDULFpRpk686aaaNpIdpqRDfO26RtNqpnwDb-lnHk_Z_UNf_zn8AEyi_7n4InZUjedvtxhHAr3oZ4xVn5_QCR_W-jiEE0LSDzj2wyfLXrejKtRoYbst1ZDM5NU_RI-rhTk-TYB8wS3ljNRy-YG0XjUFqWMwKAda-U_md_fCrpqM3xoVa5U_MRp4AkonbEBF5kFW2tjoymFL6K6MVzrXIyifOHU6AIreD31JUp_FW2ifeO1tZ-X2ozYWFMsDt7hKZWKggB_U4xzYBuTl6YhwwAhnh7De-tqVIfoTjw5JgKWFvD2M0R7Y3eW8Pm0_HxpOw77JLry5S-1d02jYFyqnrMC2CWOLG2dg0FJjBVBnhMgYM4LWxbB0-HD96HgE22jl4iqgaI5aGSrCeJ9ZhteYgTsrL3ZNM16Twy4k5ZojzYJq806-g5Hce0BBN-0AFC538GCmtCAYt1DZ6HkaW4KdjActDnRvy6jhStyEmhqjHVQpoLjwFYh6B2Eh8USbVi7rPR05N2kpzy1ca5xY98Emt7PTYKl6CNzmbeSeMUmXqDiybqR0L1WhzeS8i4BOjYRQpbOdGo6PQMIzr0QB1J8C1nOJ2wGEMBw0oZBQJVKWUbz1nw3TJXMLhj88uoJUoEk6gdWdcTZwNygY7Lc9JuXhBR-X-LXJlSyhd920hWqrhiNG8Z7WHnE0NvWBenVIv7_6nCKayPqpzK0GMuhoL0tiEEiCARBHyRf63A8LHs76zDmp0ta2u9Ipobihys6CpXUSGjFUBR1gVH2boecAbF9ZIUqYeBq32ojw2yU0h3fiTnAq3iZjCYu6wSdiDwSxSCcJ2Ol7PxUzMW07AU_gAdsYNIE9sc20yDNMux1piRAmlLgKLOoyd8qTRFSbdMliQZxH-nQZw0dK0WtswPK2GCpoVZddpFzRLgHUwIgPMvbbDYBTZvfOjiKHRZWoMAfkhZg9mfdAlaTwc8xkHKKrKzd6_GlAAXz4lQh5ZToLLQHUDvC3_OpZpl7uqha8siilG8z4mVNQ7yTpYJBJ_jD8g5_Ekjzz8UBOPs2uhafdFChYP84rLRL-bKWdYdDfLFgl-4u3aUqwnU2ks-E7G9MZIMawsDW2LdotL0DmL81jDdRfPuejpwO9zOztk-eOA63wN2TGjL32XxqU8-AojD0VYMK4lT3b46FogSyOCjNcJpok55GE3B9xmrnYDIdLCVJ5uAZKY37wvD7pR5eDry9yAUkanypYjU6QFsBy3j9FcvmZJLEnxTySA1O9G9OcX0N5h84EWLWSVIVxSqCWsqokiSwfmt2wyqOz46619b-4xRsMALDL9sG4M8Vna8L4FE7uT6QsVEwzr0bjR07i2SF3xtm-bTu8MtOIuy8XKzc8Qv0M_1dK_IoLOYqiW7yoj2LXlCgLqN0GIeWLmsB3qO3CKoyyzDBmww2QokMfUoOEIv8ONwF6YjLxjJAgqAH1eDTUSLTYLH0pYWZwYF0fa4UdU3e0ZxisT7MlOEsgiCJYbcy2bfbVk-5PsiRBohmB2GtlbSWwZCRtsxvPAltbiBVJGin9_Qi4kT8rohKLtFgt1EztZwiQEjra0KhybdCWl2xq93bOTu1_kYXUKAjE5srtQoE3FaMUU4k2v2ywPXSvfhpTe8NpzhZ9ElPDoira1QHz-AC4b1DqZplt67M1Lg3crXHdU1v7-NcqwyimVe_qCtRtt-3hoo5-Fzvxf_fRch7ck3t-V-3UBjHrXvEcKMQK64KG6Z4CQAJScZqy4Bkji7ZE-zGJqebXTIyTY8ziluKz-GblzDJV_3zPjnHQfGPR70Rp4t6UteTuvFZsc_2E2kBo7ymqmzvKwWQ7Dx3Hch8pp8DIx9oJjYdmdTd9g8k903r3LnlMgi6pqruAfGCvzno_hb5i7JHOqT9XZ46UevYE34ie5yIcbsmQRkj8ywH-TE32wY4IR9Y1ANhT5eCxcYncqyEMWEUf2qVnTdApHjFhxH3oAy1AJy2SGckzA6uMAmdU5F0AKg9cCantPVS3cYxyrAg54H2uQcW4iIFRTXh1tVPIhEVuyTXADY2phh-ckRoIKxLOVjVYhMendj4D64kSiG0jM7eIq4gYQhIM38yAmS3VNm9-WeYZoSL6RJzpdlSZ7vdhbHpWquoBR_yRnHFD-zX09Fk40z-dNaiY4pamENhxwAKSOa1gwFhZW4my5RJh4vQeI_BM47VRAU0G8MPyBDCRvQrA_eEpDBwq-p8U1kdC6_MO_RCLEFJujftlLa1UChiW1sLLutQAMWhCRU3asvyn8Ocel4nnTmMQfL9VczcE6QEP-WowbqFGSlWTqT4tZQ6FWplWPy7eXuDK1wFZNqxMqvSqX92jJPhKgnLO15daZgClG1D-Aa0adNQPAcKyd6IZmxDIBiJcqLNRalNbSQMsOI7cAxaWaJ33OKfYTgOHYv06DGshZEexiCH9ocOP43FonHq0BzxsClfMnECGPTMzNqNI17JAdL5kjcq4MVpjcK6BtvWdis4-QX6T5zKknQv3cw105-EDmQAB6YSB19oIRu4lzxOg_k7G8AByMagltLWfk1EeU_MZLiWoNYqJT2PZmv_XB3UMfeQ8WwWNOdZHFezhX262NmZ3ECgze9K5nknf3Z0V6XbKQAinLaAlclkxERNxYJ70UeqNsWND865VemBYBJ1c-fZbxtqDJxuaBeGiISs22GMgm8T-BX-wgwXBmtifpdQa3qzZ9UtAS_7H4S_RMls6ueVGhR-ohGRY_8-mUbbI12GhKcz86XizDmOV5nGEKdYRfrGUwXw5KVevAWrtfPqe-6yLBQmc2fs8ykpGVcpY7K1XrelgV2ukxy_Unt0-JIcOqoU9RAEhY-z9JAJxvhl267h6sLvaOxIcn_o78E6xwuHhLsx0anoqiKkTPJb_cqg46sYFY8xJMDmYPR6JqgubgWtI4t7tDZFC4ZAm-4TR6IpoOmbD_zc95UdX_K_KCsSEzg6WnOd_AMmTn3XjDgkDlAL6eeJ4Kg6F3LOuCe7n1JGz65ebVBQlQcL1T0Mb7J7FYzUIO-P-zaDf4Xw8Ef5HQYrETYxP9MiI9sRV5T2SZEtVf5fjF3dcNKBTUofZVgyuDuihY8UzGxGfzY9BvXhenW0db8RPkENLOFV7hJlUVj0vAIj2lgSesH2Olsw9G4JI9C9Rx-FxDwhZkpR4HKhLwFjcdzpGvxNHRZfyiD1QoP_nLQBsy2475pjJDFGWFF92aMvv4xIqcZ51fgFn7HiGCKB6XAhgZocZVi37aAW_wOD6w7UGs9elx2MrWXYcgRaDUB663TpLbzcZvoxQlXrVJhlMpCsJK0QH97oABdLFDNfK3KLKziVKC6v_w75Dm8Wfj4Cv7co1QUme_SKkh4AEnsWztlOVVZT2mOcmCQaMtB1pkZMtvH7-cAgv-gOH7jtdY-ye4jipT4uQxmCDzUW0__ITpOCFEpWjXXIEYbAYl2LB2gLz_yKKmIxyW-IB-TdTj7ryrFnUoBGNoqXwcDG2LxngZlOX-mCIhFmxXWxzbCJJ43BOofII1W3V7vlEVMHUUOVCbqWrvJljtbiQWV7sFmZ7azjpRdtLOLsaMp_FjeU4MSZoLgW_Mcn1Y-CXsxX7eLyAQtkAC--ee0NtjmzZ20xAS7CO9XnOxIPRZ5-8Ayjg8vNTbyIIWBzjVtoVziHeQB6p1vEdTzuasPKblqJVh1jqBCIZfvxZVdrcusWfX-1JOf8JgzLHWnLD72Ey7oLOVVhdjIggBKq0dY3F8My_bXbJbVh4V2LdM07WpO83v5gVtL1T4_QfD3lkkPdKOS27P_3N3tGeUI5x02I63hg_QtpNHeLVNjHjRLayucpwRs4KwmQaJtJ0ccd2xzvdI30rQOpUj7QaJF8XIftZuX8-lljDlhr3BcQN5Cqg_ZY_wthWQDPksf5HKdJtFE2XJ2aFEIAfGcPbWcIyzAKHL94waUcTedi7Y457q9gW0HUcgUqSnuwKdz2yJ0UKNDQruD4Bmp0EvBee30O-IHOj2i5_yaMLKwAidX7M4mZdCZoeVzv6lbzEDkP6YvHVj5AFc-LQPjG1UygO4a9nSsngHvmvpviiwKHe-0iIpY2I6YsmjmlzAVIMD-Q97ahVjjmUqSCEWdqOcWR4QPqsq7I0gjmNrPtS3PVbdu-SExXoSP5TKbG_GHwsTkmfbHqnGA4v1tnlwVuGr9jPaqJ11xaYwNs0xc6ti8WbbcqdbK6k2xbesIKHYZEKaWOtuM4arIRjZk_BKzS54c-iMAClkG1WWClOxpF-TdQ35KoeHYsd01e1dNusB_2DOPvMny_j2zAL3VaqTbGwn8LWzBh1HCS7oCiu3cd3_UNA9fmYityUGAzaWe5OVgKwCkTtRp859kAF6I2fIvxjSMdrtzqvEDsGsGvv0CU-eAXeoyx606DLLxxU0UxG2JKqcifJVA3-Ubsi4KpZzBRA3ovKWACdiSDClKs8hn2N6nrb6NXFQdARGQcptMRuzlZ7zA-7aIOXmSEaRxOkOCuwQ4gVtAxmQQQWXD6BvBV19M01xfUCFmcmD3bCm6WpZVhokH9J1frbk975MB5tcSTL6P4teAG9QwG-dp2SW-y7sMAhIr_5Q823UnFZ8LEWGcbKeGw3mckA0lyocNjohRkWzy8LiRjSf9cyumzWPJ7y4OqKfQuG33L_eUxVbLKNdG6zG9QtdLMXg7c7RogIPu_iXUq2SvTxiamUwMnzZ0uxGBq25XgOCA3tMZQxB3SgWCDg1uhk9l-dIAjdo2dKfdgPRUQgYDsXHmyrVVHUFkJkjJJdeS5bYcVECqdk1tkh48wr32jvy-dEFMQ5_3RKb1_hHpJIOXPKP3pwfRug1btVyAnYrR6SzwMxmnY-p4TarbDsjRvwNMSCAg-yI1I5Rd-GlzLGJ-raIgEr3LG3zVzlMrD1SxY9NdoyG7SVAQad1oLFaYpLEe4qwqcrsbFmS5IBQN-HP1opw2dMysNDeeZ84mFI7DVnZZLpgQcxcyEjnR8FrMY-2d_OQVsXKqoj6NOkVNqqn7mMlTt-S-pBFZKuC-UMpiy32dC2G7O08P7fsr8dhC7NZ3YEup6dYK6O1gHROOgBdKb4VlexdCjpKdFNpSYiYAG9PrbIoJwXUbRRVXNb0ebC08WBptDRqaCtObK8nJ6i7p4khgdlT9rIEjX7m6gZJYkxvSy20POVtntYm2cz12KEDGeuwzYcClRDE3QuCMf1iOGrjfa_83weWmzoR27SFLUh5NaL_8DEelJ1e0BIoZXeCfgMo7mvdxefHODP0OpbyLV1TybLnsJcXrETdE8d3F1pIKQhY5sMKF8U-G0nxjdGJLXpHOe45R8I4z02lgiH0NMru7WZE6WkAA0PMphBeHVtRNGtMi5AmWWagpDwwm4PazW6Ite8gtqkH3l3i-fTyGL2_I6NMKslrnjgMYjcHAvpMJB7SI3ZmtUoMvfJts0znX2DCB6gcDYE2eoPkjPQG1Kx5RykjFK7HscZwp1el8YvKk_dlcjyIgKVlANVTlciigi62E5ueQxhkL3fH-2yqzC8opc8L1g4AXgYEW3Dj1cLszZ9T8hD-_s8NXj8ZjOHsy5VnXbbVSDdamj8F9s8ltKRwP7SIq0Ubusx6heFEjE7notCPT0MbSl2rnPactc-xsao38hP2_Pxp_rB6U4j2ZBXZL7IJq6ti-lISspglWkVjNICTBQlt5fdoO2mOKvmbmLIF2o10hOdOK3lnxMDb93swvEpkrNUbHDYsI5DyTrAlktef8cQ-vPTgqzi9FWLMre8bVQstUL_9yVxhxZb35euXsLib1r7s3J9ZRw4AmvTppC1TuHAj_upVauoa9WOEiTHyCVMC0l3hjvUxLI2D2w87o4zkND2zZh4TPeos4P6r0j5BmKUi4hTjmCbVI_jCq8P1wiS0uWnl8UNrx27t1JQp0hPGkWvHddeoUEKX47j9Txo5lq-_b8mt0VoWxYWNGRQxVocaAZfoi2RUgA6Ly4qbtlww-oZAi5-RT2RD4kVbrwou-K20MBnehrCA6LFlxS1klehBvR-AC4ga2J721I9vthOgT96mhJAWinJ558QsDhVWLa_4fX5uOWSSMiNAEubx4_gW3Y1ox1eeiEEKTJaJCms8gEkKH5SYtkG4dHUgQQYVw_p1e1LjVX-PANYNUuKgIu34beU9-O_u-NKOjyfLV8dLodak26FUw9RieugrkZDuV-Nxto2yTDfyS27tjChOVXeDGBs7G0OUPDXKMDOO8h23ll1wNMbpdn4UXJzxtk6iwG9gmlTCE30TumxnOSzHHL3zsimTrZixRKelxtC-VIxytdgSBWD65WaOIMtEfnrcVHIc1z02yH5EHFGFy1dmH19_R764ZZM_H0HmBM0NYcstqNdX90ThB5s042GXmQIalZXFuhmChhT_NoCZ4mLbs1acOlPXxIQgPRu-3imdVjvvvt565ds6RSj4tvkaKct0ENEDQwt-BYXLQ9XNWePXn9v4gYdjDHLU_mTXODyvMnRmff7D6219l3sywXXdFfFSACgha2WaZ7co5AselQ3e3QNHemXX76w7IIsAIHsl9cECErsr_kJEB6IPyR8DbRSVdq1MVvpVsQvJ0-GEmbsugOsux4EhIrop_Aetts9tK_lT-krxmfo8fqLNAoX0Uffnj-R7YoaRWBhhXk_9Kuuvzod-bfwfpWLpSXIAF_coAD2qi80E4w5arFwJ0wdmlH6UlAK9EJnWjWHM_awL30N0CavGAu5vqzf-w2aoP6sajAPUBqiheEW6tIBRBhnbtcDCmWD7qTe0F70NzB4D8gvbkJb79ae-agjLs6C071pmukTmZkL3FZiSuqozsWOqv3C5OjXMR5kinDaVdTRASE54i5xS5aC2rHRQLJZGuZkrvPvou8amJrLC5i1Ed271nlB3K2_GIGy7YxpHypyG2RoAD7VC2jPgALuA5fxU7kV_k9yxFHOpsEBfTGCSY4p6CQrnLvqO-EomcYXWMoKvPWytT_6Xko1DSswA4WgvDZ5PSSpbIrFMOovcMhVHmT1IBWFLHJX7dQqqN_K_oXcR1hYqj5Jo5iZWd8B2nEIPzmp6VKTP20ZrjjdVQtxgrq1pfKflHhDkM91V2n_DDVTH34jdyAG-MwstyPRQVycSae2dfiOWsUN0WP6fNmDiiWJYKbPYCfgrqqB8sL9izcK_wa_7kW4JusNE4Adn4uQW7uiPJEWdI7ndO63xMMuCPmI66H3vrcomkngeH4_DgR9IQX6iiWqrizgfUZtItjGTIwspvxE24oPXPJq9btbNZIDheEXS8lfQjoTAP3Jq9CXb9Y3Z9PSF0H0-knGcunBddQ6rDcg2EEiy346c1xOqGqkORfb6d8CFAo_UriMRAQrU3-evRQVyv3KVZ-37WWxF-ET3uJDnLoNmGefkf62RzxGz2uuslFkidU8X-Qgn2QqSvb2z3UBLcN-blN1PCa7rzmAnaHI2YihSGdUIAASzR3b51C7If2Ay7t_aOrLfrIYl_tWzDYixS5PJ6C3VfKBd-d8I4HWmrKn5YXOH-xTkFsI_HDKkKwgHrjQSiIDplQaxBKP-j791TOCUZAqN5DS0bredhfCjP3_1sLXHPCs7WBggwWErz0VgLgRduGsvJ-spGkQRiq4Zqr4JsURFMkL7fb2wAL9o28Aj4dylTPAW5injc2Tb3oAkZ7NoC2UhYfOPDp1Rws1FLgUvCw6n5bWgwGyGvEyUHXVrlibkG4QqWHhXazfc8hP-XPUB5D1Ys7FfiHYoL6D4QdKEFo2oDZ5HRGFR6oVDMqJ9BVCcXL59lettwwVSDuYmRh7SJAUG21GmOBDhNGqb_uHJfLvS-n3DkjXSLKnBA3QpeCWn_H5GGnMrYHmmU4iWVshXpTJDAOtugFgO8hgHHI-7h1kAHw1u1Pdf6V-eSoiIPoUHayi3C9ioSalCDtOzD2XDjPXxsPLh2CBeoUi3wbGmS27E3WNdM3rPAI1u80qvSvBpbGY80bnYZyIw40CuHTjOvCaUyNCLDzU0kR17PISDtRoDyt2UdTCxYWgPV1EcOTDhNINn9o7u8rCDm2vgqrMBfk0kn38q28UFshCFgbn6rS_kPQzcq1LO8A1Zhu6QDvvVmWM2ujHWAaVYyt_AGxxOe9sg2Qd_rGX4JYkMGimHHrIEQVdxIXwtCiCjOsOVoJ92NElHC5f6tc9iEWnQ-lGYjS4aVTrPaqYbX8UNEt3ViaKP2klKcO3lKqQXjr0hoQ_IfatmskQOI8FjlSBQbz0ZlZi0FDa4FRNoujXPVoilYhI42zRQZEBXvfkuuOL9zv-ABNgNNqrg5fx-trOs67qqNkSW1UAvV5PALU5GP_BHmoMkTDJuR6U3ZuvW13UFgRmFjcnw_9S1fD3oyBpLueb4rtr2lhn-RlLTz5rjxhBKtNA9JOrdH1yELkvfh3-6FHO0_JUkxb_kdWJP9H-shvLd0i2RF0EiPFsMX6o6uS1VXun8Fj6zHBrQLjxEzE9W1iYz5zj3T8vI_KdNQnp8cRXUvRZBrQfjAYmMkfsNCgwhbrfXV5COMwdHRqpgG8xt-aXEJAn-Ioenz-xUCuMFaPdd-a7-br9upResKgwvdwdTCQARjAyzdyL4FRU1zCG5qzJvFep6mCsIw9RS_XRcQUF_KdXB2AvoXbI2aqjRVXFnGsweRkY4tNx5hOFWVFcv-OnFBYAF0LssRtKTXBfRiJnqAjMXbeOyicsYqTFIOzUqYshHyekp1wZOEhO5yvwCTws5EMDoDYrhJvJs9pZXHcQe9ZJpchTGAQgUp4V8IFFSlU52W1o5uoksMyhV_LNoSVJvp5E0FTE72bQjJUHgsUSSS74DYpMXsHC0fd2V1-RKyJrkVWp-BfjWrRFndppaBmKPHJN_gFKAwnl8iHk934E3xZqHC5Ot6pS54IpcQ10eZerl8JMdk8pyxB-Z540cGdZb39goAwjYYK4o4wccluPvA_PBgvU0WgTH-LQD0ZFXF7jRYAqzBUjH78UyZHhLkrcAagaOpon7dX351PXAiY_o9xTxzsmS4DrQommoOrK7k_nE3fWgek6Deyc07TAil9GX2nFQje7SWlwnx75VNUOUjbhlm-8q_RhzF-7R5a6UdDrsphaXqtnGkvCpeXlBhRCDOVrADwp-pejdTPB5r2ncH6M82vt2wwAp6C6K-1--xtHOVpbGVhRwMArmNfMfT0Pzqyj2l4w2quOMBJ8r4P1mAvqhHlH8frkc95ksykLW3zx58MfQMcA1F8jOXaiLRiN7ve9ZwshAXTffCuMuE8O_hv30jdQBCRziNyxD8W-7HgHNWS2K9Hu3LfUJJQPRyzx2ZVwy1gB60YbX9DfoQPSb80vY0o-JbMi1_CzU6LzIz58vCC6WS6FCilr1RXnRxAJMepO1b3wO_2pN4-Us52MHf595xS2jqxHdIaAhdZsX8a0n4PgiSUkGNBCnzgy7gqJ5Q7A_nCjKYC4WpiqINAhHBh2MrmKZ6a7nNiVTkUKyufx6iEMjrqYFPHVwMPb1FA491CD8ntWDDF7ctRxAOYXbwZELRHcLnR4-QuuhdYiWynKbt1jnyeKeDA_GF8pjUw-Dpka93Q4w2M648eiOFAO4UBJl_wSGjyQjfiCB-JnoChkGR_QQP7PxWKYlfr7LpHjTNaWdIqNcX6xS59J97HVnYF0d1LZnr5X5eYqQFPdaxiGHNQlUy8M-lvPiOrZq3UhEiQzmzWJSzj4x670Zl2ukAL6DQTRjcq2sUS7Oi13W4Qt4-Gv_1C0hM9PsfY7SMJR-XFIJbiFjv-VWO1o7Q8yDT2CojUc1E9BhgrdKH7tAuTjHo6T8URYW5ZLC9e0MHsySFS6qJ2NnUyFre1UvZg5-2QNZsSkxDqTPpbo2utl5MMUnanYNdXFs3yabK8dW0xg76MVqAoCFPZ5u1fu62ZNEPRICLYnvs4H8j_ss80S9PlIFWPqKlcxt-1f-Y_8FqKgaAfgOPRCRUHTrBrnv-XNRicKva0yCTCNww6t8hial00uTIF0Bjt5z8J6JerBe1eqJjyHN_tu3SdNasz5RBPnJys9goBZBow9Q-7oFyJCRv-rNNHxfn6LR4T-VdebFTtZtRb3G0jmP_aI76IuyjA_w-Kvr6Onq2oV2rJc_W7vwPomRme7EzyH0y4B6Rfv5KUDA5K5TZ0D6gsG6M5jR3Mln1SFu3a9ZKTKeZz7KwfzjjXd59pTG6xAotdCtGMv_kv6s4yALW95959wbA9DwKNtmPAjC835wMHWzrMlzbYLB8PrWDe61sqPEYMklpqBCtD-h8eoHliHszLc0J5edXb9ay35poNglFhhvT1en4_RSro_x-Qysghto27Cpm7z3BlbhdjdLLJ9sji4f8J_QB0_VJlGQuK-484DoLjpHL9Sj9iamsg47pl__3bKyqSTbygTtb_zW8wMRI1Y48Wh4WaZIER7XnmOUCEHjaoX-8bi6hNcEUCVmz4ZfUGszLICm-j6_9S72Ifo4DqpO6_8kihOhWPeqoF6WhpcXzp50epcBzIiclTflfl8ev3lKfs6jlyUs7qAowD7z7ucMBfL_z-GmH_BGyO_7Z4n80dhr5d9ecBAWdneYg_7vfslBJ-zX-hPyehE2630vmTeuexMuPHpGAZPLJhxlByEY7CXfAHvP_YvMJ_g1iN9f9aX9CyPgNslzD60DbXNCzQNmQr728V606RVW8kQQxHm0TgqPIPvWAWjZnWDLmpyC0C3JJCVlN5Nj6DvyJC2X2sdpK28BiF89GGp1KeecwTYQ2dnw3UJ4zQKiWMU1gGt9u3S6lX-iMlTxDNCmB14WU_-FJSuF1GoEjhCSfu_DjTw7cfqdoQUXH2zvOlQfFDZICctmFZELe7NnF6bxs1USOVze1KDLkfgwyv1a1-KuqPbH9dWI9zM2O37tn4cYflvJdwXxyk7Day34u3uAkf3U5lZ45bVOpFWq9GJTTOfexQCuFG26vRFXBzM9lZw6ikvyvYVTBesviP2qFyaTbX6oSf5ctKaXO6MVQhRKu3u4kJABvrPev0ElWc-E6uv1QX02tQnu68mMjNwMKJuCniZKlxNzq6ibLV7e-nOV0sqe5fe8BrZZTCT71Qsrh_pnQZuJLKo7CuNfW_jTO9OvvPTpaHUDjb5qI6NruQ-YKHwtEdcq8UESrFVSMK4LHcalREkEVIh7aLsNuuwvdzvc5vGndp8W1gFZIvqTJcU_gmJiwjlgpyCwMOJEn4HPAllL7_uhTM5Fu6mV6V_k2QoV_tIo55gx3td1KgiWG-Lqktd9UCgWAxVW4ETv7Hz22QAg9rzc2ps4rLwqvzSSBfg6X-QNssFpwf71T7GFcYVml0-vbMxJRvqqOzUkB7-bxMTvyTqwFVuyZXvHxUQrmmXTAYh5p1nFFsPILs_uG1xUCHxD9i55Iq9X9pfI2RTowPFVTJmI5gPGGxg803wB-KhzIGJsEHoi6jsRgznnsW1x5MGE7VZifGHffU9LlBY-IC2v2gSv57w38JS2TRVyr32M3GM4jl47qjMdBlmLBRe9hgJFAWSRZQ7XOg6Ns1b7TQBDcyD-xYmjBjXe3L7NOanCoSvmZRtAOqxlAFO6pFyrNQZjYBivR0rn2CqiwVcw4TU_SIR27UmfkoIR3ecRaS165jZqSlrlwvYqUZTBVihqPai3aIxAeSgeYiVy0Drf2zfMJwRjTX1aHzcAN1S9ve1VvLmp_q2IHrjmSAMqv62tVeZu5vYUfkK8EYQsNWf9p4QVUPV_0f-4kdbWB_k5kMbY6ugE3cpv-GValmb3fo-8XXsQeJsGjTP1jnHuNP99DgH9-GW74wWcgjdTykD5p7HkIkVoMkH5rvFJSR55bkYpXwrS2aA6Y1Te6UMgmDLvy1JqB2t5Pm98GPw_rmeftInZytm8tfJcexLPJI8Qpi-oC98yC74Ebz2bDO4rMcbTBbnHy7O0VccbsD2diaAp5IibpsT04PXAGvedU7FHkyCF0dQZNxyrhUKT40aaVytQYIi82WLkoOgE14rJZGAwZ4bjOQI7nGOjN3vOPu8ebSSXAusJQipgIpjitgmJT7h0KhQZI_4cojRTFDIOw4m0Izye9VOl_Im9l1aGobMkxPTTXJeHyuW-thap9evcz8GkCDa2qzMruJaj2MxJcQfGpPQ9s_FgHxUKZ3e-2urA6lMsjBoXiNrilaEx5zPoQYs_uaGJwdpYdyj1xpJApjkGkRm8YbKv6tf1Z3ZhKp4IdFWrpJDukm6zgkeOnbhh-YPKwYhqNlBaw2R2AsG-6qrAbq_SpWkHMGnz23j6Eafs0TGe8WOeAlBagwMkPpPRdppbDTaB2EaWcMEEh99LZYDaMM7WxADka0rAkjOSFDnOMD-geKQqZHPQnbNVNjDdr9tSGfQ_xUQ_gQL6Vvcqz3JRszteqZD9JvCMN3RgD8FyalNQwHxEUqTMfoWTEM4fqazEBfqhVltUYOdWh4Z0z1inTuonhOAPRhF3_jtf_vvKjfVtYSgFdMHh4tCR50ZmwtZBfgLx7YzvN4OPabaHgZhQ0c7_HnPmJIqv0FzVYpbQkfZmKjfovoPOkf-COFGqngKsvB0RYh2OZyOrVfRUIFqkNHaHysceg8Rdbmlh2SaURhgNCvyg5BKoe5338eMwwXdsju1fvlyTICZooKcGzbPiSobbyHzAp6ibc4SmeULSdUko-1zn14ZACi0nrRh2Nejsw_Q9Mh5PPnsGC5O_nhsa_15Tu18w-3ewa60yEySlmEgZ1Oki4F4nZmJK3gCFel4l5Qg9oP20jmmWKT81ouVEFCXrq8P3efp8Wplxv0tTr3mzMMwqYpTVVM2XQqHeuTJeAq19rirCOu3rQ8HaN--L6D5rCv0hO3I5BiUEya49Kkgaol7iwCdfibvYOU5BkCKqlL5AGpw6xzTS4GlWBusOLOpPEFXbcud-go2pcFetaH_tuVsWIqLHfm3Ek8j6XEU0gleHUwULsOV_gmFCVXmM-2SU-kWNlHic97Ht5LGYg964SEnNPR9jWFVzmogx2jC3N2RxrBMm_2J_an_5qERGZ2vCL-eEBbkwkNf8yvr2FS0hY2-wxHf0GJqtAzsaIgjkdSAAHdpjA9K_lj3w803kjB7Yqb63jM4RYc7Yb2VIC4Oaz9ZH2mGGSAz2UUv3nQKDk3F2WiRIQrogR6JGO1oTDdRKa0u54LJUQ6XKiQ001yzgoH56QBv-iyNT7wrWS3DnfsG2niCMBjHqW5rMCq_04Mb0osO-tULjh5ZFras2eLvJn1kXo7NbhPChb3FCglX69kM5pQWNVnYVaG3phMk-_y5uyLNrskYtWlGNvebmu4r2DceuvGv9ysWhrkaO1fum3GD3I12ZB3mOeBZrxilT2lzARwscPkUBmDRgMZDGKA7w0Ntk9hZMh9znBuaKVlkUr-AK-koqk2pMA74lduV8wqlTTh2LsGifr9VwISdFWk1N4JOo0i3MkDRyC7mcFrpD6IU4AhdmcoZb5G5hB7uMQKZ4qFUoeqG4EI0e9Y0upHDuPBmHJidNfqgLOPVYLNzsj1rsMSm-F5IDWJe0nY_CdMZalffRcSQtytixIppl4TQO0B1ywC0u_lwdnL_GYBRGs14VY-EOSukuQKvFfm3wqcI4vt3l8yFtW7GmGHTB8eqhjSDAbwhoj-uz8XMJiulityQMWnsdauYs9M6grPYmoqA1rUiHW0YcB2QyX5MeRxRfWEOl3oSYmXCoIOuQrFjJq2jldZj6UvX1QNFvYdwsX-ePmiPSWJclE4uUNkZIR0LoSwHl54k51Uqs0pyQQnm0G8mAwMQ33sgThN4A40XJl1jUsC5_6gO4PhIQZHadG6OoL9Bf9iJLRCZhn05n9hnZzn3bJWVWEaG0EuanHfzhzwCpmMVbr1UtIAFdNAmA9p0h-ck9xBnlpBWTzblHyqPieg8LodqvvYBrKUg3orNlUgAfFsj7JlVZsvZuJLEI2_Kv6fmSNs3s6-j_iNd2pvJaaGMkk-OhGChexEqFYNKB44gXxjoNRvu4yJBZGux2XCgAdbeNVN2s6m3lfzmFIPfZcjamlcYIOgf-RwVBbTegpXiHLQsPp6TH-Ziw_aQQUiETSxihyhfZnCvhyOqWOwLtLTFqU4j7pgOtEgg_MKLsTNrCNsrXTbosubXypBoPPbE2gYmxLv49vFvJIp3QBYLlEohuAVa-_Jxf_2g_B3j0L_xWJPC4yV75mQrukQJS2cqpWjVdUCseyLsyejzgUny4eu3aHkCPXkxFtNPohpWtLyjlIWeV43Yxyx1NTU6_XlXOK9eeuuDZrQHuMBCkFUo3DDFLXZaZI-a9uU0YTf_da2QMHoPcFlH5x4M0fpiPPO4ZP4P4QJrxOQll_EHCZTonCKNfUGa44Jbiu0k86WASXFSCVXCtZgfGMdQr7h254La1eqavKbSeVBb1r2oYYKBuUW6J5mJjHE7n1sNo_uPe4Uzi1rWoOwCel4mfZ5F24Y-w0bDO8tzhZ2tda1jYgDa7X3_FqLQp0AYN1jbPxGDPqJz1ZVbcgupfNgxpCD6rX3Yc1kgG2rW45p0kMdRESjLhp9DEk4V7Ga0tUjCkkh4O5ZBYuObfn-c6-kc0Tj5p3TjvWYEl25h5DFI21abuJknKk2FQ1K00t9jf1axJFfz64ZaS5Arn1cqaCtVKIqKyo2oMr4BHIDXs-_9D2B1ZDQrwwmu5s9bbHkb6IXki1AQvEMlRd5YvwvpP4QmbnJ-m6TeHeCOtM2Uuwsj00VXKlXuJUckl2l7ZdXtxBtWpRnLvpnWjyhLs0Jx_-_nzIBHnPR2UkkgmaZ0lXm7lzg8oqlkD07_ySGwrZSiNGT-CpXBDi6UtgORMdItjfv2PP17bscEOAp-Gb162XKS1j0dsuy2CH6jmqBZykGsXWv76m9232VtsGQ92V5r1CT5LWFyPvgqsozS7kJqU1Z5GiK5AQS0HdPKHPDHjL1ECta7NlC3UXiAR2Vq8-Y4veTmT0yAVwmM9OFS4Z-7xjFga8XV0ilMtNGaUty011fQthCkAhz2hrx4LQOHMFjZpcBrg6j46bkqmGSGfp4QcmsmeM05pqZGmCW1xKbCJKlN9QfVFHQLhTgkkoRUUm7opf8LnC4vO2euQeznCRSMfENaOGOFB1ZFVEVw3wilMz7E06TlxyvGmav2webcpWvviZWvIk1sf-_-NrUQlIFNP_xp0PKmSBqoH5zmyO1zpYRBPeVFMe3Tv2LKdz1AaQqTbQboxgCp1THzBd2mheowz8t0VohUxbXVcGR8PiBk6IOuqaoOMDqm00K61WqaW771vuLV-S_IBs6Zxveko9rIZnu9KH7v89z2oF-xksN4mFv1NGcE-o43Ni0xkZOVjPaWGe1O-fGy-wCGeMlhsi20aW9p_-BL04SE5mV2L2F4TNyYjDwTptqNyU38cVzNFC5mh9s69bgAFc-SNVLyyeipPtYgjsDUltohSlvj8Fy1XQxEz_m-0avfkvELVR--97Z3zW_cY0EKe-Il5q7cD-1cVszjsYCfGU6ukGfYonhWcc9hM38hw5pYtuPmGHE2azqRikjuWh2k6jYpq-po6unnXRDm5vEZdmaoQx3_yxCC7FxPRs2OCrnuE0pQ9umYkxDhr-JkK8X8qB1MjmCKN_h_CjdG35U6QlL4wMJOZRPW8f-VcNECGzjygaa0lj4QoX_ldQTsLUcpzFGOK4W8xuKHgMDcqYT5xKxp5aCTbVlD6mh34lyqkePy_cWHJIvX7eJFSDka4n1gXMxVO1dUMgJ6xSE6n97G-xMkfDt9ZPe9zvHivNdWjvil_PW-Jiz7ZO11ylCQopA1GjWxzltBZ0QytKZawFSWM_dCZTS6x-aAzmQty1d3ZcXbrLB_TjYFN5kvLZ70zwrF0FcKRdklJNLWNpEFjWjwYpsz3qVeG0MJgvISaB3dW6PiPJ2DGEgOda_11ykgFakIWLo-6Vjf20IeP-nVsUpdSjISQ37xQysGGs9nZDxUbF0PT_LXHEZfR65VYn4Ax7R8EK2ThuPKvYrNKc1Vg5rAFbDf80iTy63fTXCmlbf-Dnh-ktL7cV0r3CyJJSg_P3zu5ykIhhSiEK18WMkR-e1DGXLnSQVWfMz-A1w9wLat8BXBedzqtJZcVIbU6YZRGVNGIycy6OuRZmgJBsetKT9KHNazcY5LerzxLkN8VnafhnAvGgPwFA6-Hwgajy1loRtoOd3q59RMvPy0gDUYz26aqkfwONbZxaWQ7Jo7Gz021VBrmgx-_V0Jw_QeJczcaljbBkBjPHgmrDSrfy6nxNR-UoHx70OV_bEkYf2cYlpuQj9aWFauoqNlQQJTp9Qf8JKxXMyaJ5tO5k6dBk9NMX-e7MJbH95---Gb2GbLUx-DxuoF23Pv1K6mC7MxWX92nqmQAlfs0ZWj4yyvcVaiCFi8PlwCLHAziA7q2auka9LfSB2kCqdgDv48jvJ5ogQGjnqJBZq7Z0r9zfYFUDhcgulxbbKxCkK1CoqQfeT4ayeblVmGKk2xUbhjFJkkBufMGiBY8OWjh5Ydv088ZZ86eNRn98tza0qGpkKxvRE0ALxW-SZh1lefmliQ6nxC2WVvhOA_QAKqWDkC95leIX5H9hLkiyuoT5qMENtsR_7kYTkeRek8GqgEREBt2ZvF2EHw4hwodaAeToajoFn1nj1RTfr07Pyjxrm664oijWvftcrrz3skKxJrCuwqw9pUEdnm01xT2Z3DvaG-wu95A1QZwH7Z1sPzIhWALuBsmhRRPtofT2pKQSVQCVpZ3GwJv_oEk6WmQ3Xa97jOCx3YlzOinFZbLERsCgIMuEa0uG3YxE7RdHUjvjMS41KUHhvbOfaaDj_9nWJYij1ffImz3cQZZu5W1XGBbfiG6gLSJ5TC_WsZ3oSIxGUcwlq76obQ1SUU1nzI7HFkq2Ys6b2dhBuWOr1rwf4YwnGfjkOQOap2vNJeMUXRYfQoimhy9-cBWcoXhPB-mTbseDY3kTilKX2sMv__cQ4u3ZFrEVXexbO4lusuAEylq3dnP-Z8TJFDZMg_Ky-zPUdVs2tGENbEMY0dl-kB41Eyg1d1pTYG0sOLPUrv0rcf6oi0oxFJlvCCIPr7LzexuSuqKmwpwz4P6OpM0jnfG5yJpieCbekFA8mptC9yAs01wumjKqNB-sKjhY6Q0RaR5h3sSodavcwp7vsOT9GcWcV4iGVctva1EnyMZZ7fcfBKRbf5deJAU861tZC0e1F4NTEz5xfFPteb8kfay-6xkoU4AarSArDypYB-17Zx9hzxxMV99AULThO88w8V7g9uTXTtJtr4HpprumqQrJBNcqpp_Yj7IoO4IWOZzZcAcGTYtQk5GzYUdWrCjwAIk-jjhCWs7atIqo41vOreMQRo6j3SBukC7rVJCiPXXI18upOLkjmtuDxtBTecwp3k7TamnxmB3EdQBJDAYHPAuJCpeCHDkk_U5wnMFS_IVTTDjCMboCoUs528ysBq11yZimxvoOt3ztr7-HGeQTK_9BF7NKN4crzrzrFJ8tfXiFETBI2Plx3U5P_qt6bx8HUAuYyvx9niKB1YyZ8OxmVzhui9wgsaSOYd8GPJlHMruuaNGyIaiJI67_Pb_34CkNwFarF_q4kl9Yu7AEVROd_2mqx80QDeTCSyitqcELv6nh_ekXzP9e2ZNlLQMR-qU4Bc1o-cqHQCQhhlP2yDlO5xky9xrpd1eQ-SJgGMoLUGE7Bv0-QZ6pypwC_24_wjslywQEu-vDT8XUeoQ2L9S8xvTxNBO-zpkSY5GLA1OVSkEaaCe54wpMxSvSd1ExIDs4caNW_phbXd5GHy1Wjd20V0tnX3-YpUH64uznY6aT129abZWRU2jeZ7Yeu_SAwSmOp2od-RZSIcjbqCKvdFOLKNlSVz-HD5HZ7QMLjkmACUHoRllI3VnVNOUNhIgr4c_CudtRgDndcdaH9kGgjhTY7bC8TCT5la05Ct_3KN5kFnzhYVf8bWq-nhSli5lX8vofg6bU3y8nK6J4peJ7u01gL5-NDPIxE2cS1J0tgmwDwMfwwH-PqKME-mvd7c4yLAXcZc-239rsqEZto2yJBgBFp7KLEQfHi9Z-wqAnPS10Hutza3qUwwnF-K8_CCXgu6uGsJ5LzqNxGTms0qDgXPaLylyYVcK37ycS0f4ClOGUq4mo41hEgYVH5EsYb49ja0wphcPb8jtErmRyJdJ_Ifj637jSElsmxNqyQCNdVskLJp68yrowBTG2aCuTxA3h3Yo4B9I6Z9_R4yjEDSDy8nbeRK3CYW2bcs7U2AnFI18L4O6XCIwvLGtGq_bUEPEYfNAKzV8E5tuJ4gOISK3vMeC28J9ahZCxORUbP_YSqkbbuzj_d5pRYZWnYo1ePMazZwW-04OC3vliK4bFnaGCPZFaornSz5N15-T3L4xn7na3SxE2Wj0U2J6Tw7aih9mvxToa1NyGOPcu4Lj4LoTOmceI7h2gLiVTE2_rDKpqAczg7l9SKR43CBLf3KCFLOLG9cY1580XwPyd48DBCb0fibNWdoaRziN4JR_JbpfHhTv-Cy97mu6plJPnJ0ArWaQ1-K8nZLLgSLGw92M6wIv6AnIVae3iZyOy9HY0s0WVFLl9Rg6kvHExhg13SH3VRjsHebjGNO7llnDGjr-ta-bf7ci7UA_Y9rxq678uy1ddnNvcbPXi-zxFc4JOgJt62SWIigxOqybvRrMRKBeRwAtEW7CbTZUIJC1oLB6NUKiwyh8NjR4bjU4PxBp4ruxUUnyWhbuM7XyiuB4S2Q5Wqc1ThEx_j0uZ_vHqaMDFSlI8PWZm3MkOf8t62PRHGPukcxBFzDJ43va_CUKqiIluDpmZtrRHJwQZKTUe8WL_HhDjHqYSwiAvn9Y717AWxKa78dypt58Ute5zk80KUak8JuusyzPuYI_mcS1rwCFVvfjMoyhTxWPAxVUzfG3uoMrAF8Em4T00Xqn35Mz3JX_wPkMIUSVOmhlEOWbqVnAiXFm5XsW2-ReA22cRIQH0MKyHainJqpPDw-kjyrR47iTWEt83BRkADOn_BUzZGgzRveFw3ad3Fd9gW-dTmBarpKOQugnvxP5QhJVl6vh9V8AkmPjWJpGDlO39d6C9t8iL8FTHaq6J_bfBlyYy6JedNbmIYPT5G4YruSdTimn8elua9TSqVJhKLkr9lPFZM1ZkqQ8xAl239uIv4gBXaCNB-iXNbD4YtBwgppbZRsTMn6GFqEarmY4CfEMinj3M9m2iZQT4LucjlI3iKV4xSDbr-GJX0ZIHmmeBwWdBmaw1A4LVW9LrmfyBW542rJ0I7O2YguLO97Tk7snw3IxHglAznaz9OcQFaYOc000YHU_XDrt8wnV-nJ5Peofvrbrt96K0ySb32k9qhEVmkMg7NPaukvMOwy0uwU_VzHzz-7cXtottFpBHtn7kRGy28b8aL0Qs3Ji288bwAv_7gqcmYYLrkWRm7yWOjTFLHEYB4D33_LKuyzcepV4u70Dp0qQl0v0i10ZVltcjdUy458cVwC7591OBh43ZftXmpUC2zykuSQiIYQt-TVrd1cCvtY2P8c6gYgf6Up7vS1dTbKcFIT4uUEfMn-JIOh6vFPecCS7wGCMIioF3BiejpLCn5NR-NBptiFxbxXoAdU-bLWXdtU86qIbmuoTw76L3NZM21ueFPIkOLa08meHeewMWWgpWH3E2a17hyGvWPmjQMKkvVMK2mu5y0ltoePrU2o2rFsppOlKlk31Zp5aXmavNhz-w1qX9LQLGMK8b1Hi3UQuv7-24Ti2qU84Y9c4YyQbzqTmuQv8YnL22ao5wgAp-A4d4a8xlq1XbLw1ehDyW-MLpzlXbgahW-WqeOPvf_gyrWU8X115shK-452Yq7I4l5YxQs0sn9ckDMY0m-cCpi7CBzMvO1M-5FCG0dgEUqH0PQCrWJTJQns0BRlBKTOaiKBs6iMmofod95T8LUE4oq3gcjY-IaLXnCzX7dKZ7ifIpPcx66tWYJ662Uv4JSo5GJGGwbqrIczdHGgJ9gvGgh6FqyQ67EdqEpT4IwSjTHlb4fM1Qct4Z9Er7peo-4tU7M2g-LSRe9VMTMeQ0M2zwK50GbgFLPI3PiARUAZ7C1tpwcctDudadZJfRK8831zxmxWaCAlkk2gl7mUi9nJAH49SpiZlyeEnsEfg9lH79eb6czk-ux5qcr6ahnuAdVLEkjfpdnZnDPO6c6VGz7ZqNmLwb18jvjhqMm9bDEp5m2TPfTmyjQm0vE1y5YFBEpABUkIQeS8DUeesDRm464buhncrp7IRRYkq7BiY7bBdQo0S7Z5nm2Wn79KJ02-cian3cM78hRBFus1RyHysb2BGmjIIE9QrBys7oq0KkGFYVvPsdFPexKy3aTCXo2vJ0Y5xTSwkI4Y-HiChLuzGgCmgEiPUmqCIohZfJfBnYN3y-Y1pN9HNmt7oySgyAyhYEhozsx_RA9gXd_82UN54mZ4_Tmgjmo98qphpTDVFWRFa9i8oHz6SOMouV4ooIJcR-je4I85jJaShyTIrESIaZxjFsp4lTnVqvlwlCDh35I645WRNmpwQl-zul4BLwBPOzwcmIVc2_Cchxeth9zPL3z3yQRnCcv72CSqL6Pywrk993VD9fsKK-6RIot78SLAmwrEjVpJDpT1SQv5Jr3PFDsX9ZsulpwSX_fWEom0i84VohHlMjiIa31rfWCE-_ozs8gwi68SbuqHRzt94-aYaxe7eOSzgVHTDH72auXit75C1OdMX-7Ez1NrYmvwGHhbs5Zzn6gZE1_uCn8lcnsJs8bPM1aOzm4niYoDpMYT2p67gaiNQCgIPpPIxQCJjFLYmoB6q7VR8naJIy8fML8KDyqLguC0TvC5VQbDlt8AdocOBIiQTlRy1XGJVW9kdK84FqZG2U6YkDbvUMQmDpVkymhz1Z27Ize-3HvRB42DHg0GMwXRcm8jfM0POpf8HqLzymVf1X_FL9d8H0c8aGcTj4B9bMFKHqI6sGLBEtwM8HQlplg9NApGSF--25BH_MtKD5KI2qXOWK6siInIOEfcSk2K4o3GjcduMDHt6TXnEJgO9q7dL6wFgVrvtkR2GR-FqBRSj2J5bAZCY5P1ukit5RYeE96i11BBXq8pE4O6peF5YQCv1s-L9e_YTcaQ7Uh1R0QVlV7db_jEBewU3qNcUVd5zMeWRWg3jp97KhMcWGdN-3xEPpMfD9-7LLYDa6ZBh3inoc4BfOAtRd6Nz0e-n115iDlsHaJrix7TJXOmEkQayJCQREzKgsB33kNt_6TOs5u2ZpSMw9iPa2e9lIVACxgXrtaMx8rWZ4M9jeN67B6vmwFk2RFUP58BM3sf_CLUeuf24ulJ81od5OZz0IoNuK65lfKHGqa5O727bYERsvizIAMHQ9pYbf2aejNGQ4cTl0B_I-d0437cZsD1I0AJoczvGN2g0f3TAyFZrJty5wL-rKfKSvuEqIyIpha1x3O1oEg90nFWKEJn3DhG-TaRuqjZAbq3zwxWY1aG8RzfoRPxeUdLHWLHCKOs87yXMR25mwCTpFMjyuAyI080vm3GciN7rcEitTjo5urag1i2Fg6zck9ve3m6VipzNvd9T08z3BFUeYEJQgBGXSb2zeY7jSz53Ys0pcAlB1z47Zgl76HyJJbJ-D9yXg96uz6Kh7HcKeR-ywtgvJR4EhzJZVwfcUqbwJ2R8D-3Z1aFKnZGCRwcDsqksP_ZOYxhXnwJPd4xRfjX3rRgwdGLh4HqU7UUsy0fyELBKYwzDp3ybx4qg_Gm5xiFAuEUawYiUWR7lnoeXkzxY3W9EEFnd8Scx0xa3CA_SmBLAavvZWC5iF5OD5ukxsXDfAfjvOGm8tvq_JproRASv4Qywa-HuhU0ymI_iQInR0FUgnCuMubc-c_8KSgx_mQ-sBAttEWognOrnSOL375YrZsZaY9JSuYIH_S7aNZX0TUx-wE4WNwH6M_iyr2_1g5ArIkccuD70dZ-LdqUIBCkQrQNSHYgnU1EqAUNAYm0HFpPjQ29rKuNKkn6sJCUvtPXT6t_sWLMS8Avhro7XLVFdlr2wumq8BD1M2wvwV1HtxO0Id7U6uHbidPQ1tkim_Ft3QHDviuCnhS87CB-kKG-lSfraejPjIDWxrKQO002382hO6kedkHYumgg8p-HxX0uw6vXKalqNEiZnmD--QvJHF4SXw2xyN6cczQTRoMPyRtizKU371dx91sUkYn2LGY7wcL1wwPjvXr-Mbme0qqICVsCLy3ec7IrJDdtvUAeE2TEuF18NQsG5qROxZrN14ySEy5G6BE3s5nqi8qIuSbFYuyfdV51PvojNQIWpvAWJMMwmTqhfDv-4r9EOLd-tezZasNyGh54Dr74zyt3XXOp9X4dOewY2Y0K1Cv-kq_gzZybwNih1_18TgSmnAy-sWVfGTeHCpgQPvfdd7-tU3T9hb9IF0fwz6Wo3_yDmt6H45L5bprUpxREELo9qJjryaTQGeM8TzRI8fxHFFXIYtZC5XAKMQvOiVVV2XaoyjXeV9ME9tou-RTJw7AlpqxMC5k1juo7OdHxW9Jr5kLnGsHqSvjPvQc-w86vsrYf4MSsDdl7qWvcVjVFsH4Qcj_p0pvdtW2f8tviLOz9rNlsYjlJDQ5XipaxJp_Jauje5u7Hx-AoRaxIY16mZjL1qsj8rllbbUHbiquvY9BoWUkBOw4v0_V516ifB34YnpQT7el0P3kw4mhBfxVduXDcM6aFIjBtuxCL2TpsU46dehou1BGw9hEx8yRS8LAC0mIeDzemhY7U9qAtm8sXY8pk9hoOzW2YhqEB2zy2AuUSzqBJr35VRfQF16mrBSc3eCB3H2DM4yKMbdzvVyngCZdP6rIq3RpYVGHdS2VJGYbdVgHa39v3jqzMZA0AZaIABJghMeQnhAjde7Sf0vZqERFjYn2rBPqjqtXWr6Y9MbSdOihX5McdV5CRz2uagO-vTlukBVgjEcN8OaRYvIr_b3v5zDgH52N2B3FTfT7CJE8w6LefwR8mQHgOgqlcW_JblUu2Of9AKEmhqHbvFoGUi_QeAU1uFDFW6s0rJHeIfQGUCsiE_HFXiD_Z2MyW0fAXhsXq1tagrrUIrkPF5JVf9P3w2D2lIm3wT3mWfqAEk50ltf25ebr2TBfJit6Vg9eq-Uk_2dzHCG_30-dyvGwGAuGO33Zoa1qZnNN3ZeKcl93Rxp5jd7wEsXD8od7l_1jy1MfeP21vhY4x0Dh5Msnpdrec9-OtbrajlkMpvX-f6NeW6aj3MBiLLhAP5mqkToZXehWaO6FiA5TGOxlWz5N04UnHiUB-vfbZRfeRdvH_BKlH3ZqDHCqTEg-YrxNTRZty2GgU-OwxU435LGjyJzdp-jDiUhzZBgnXbWIpuEV8CAQFdS64ioTBOA41m6Ip89VFXxgwLDYGf5DEy2l7z1gTXSl6rGIpLioedACVbMDl3m_iQvjLpIgXiPU7gEeRzkyc7WKzgHZZBSwIO-e_TycGcm0RvwBMF_M5OeJqz4M3xZ2LoQHPXv5uJYxlucNc-HFRpVvzQVWWj5pgeaqEMi8Z_vqxaITvxAMCEz8kX16RQ6vVAFlRoG069poWaS6sN_E-DIOgz6L1l-1km3OQDrRmt-cQfmRzZLZW8R11WyzUdiwKTNdsXhXyjnCdrZnKeR3ejsw6iC6i1APPTY6TYmxSUOBQit30ldvWXJYSzZfJJRybmhzOYITsi_QyrqzTIvNnoq1vSHgI10Tb2N1OnPuEKTMMSd6Z-52pZgGwNnemoNMgxbzOcwEPGOg_LDVnRS2HzOrRnKLomp2OFS2CCBpxr1VIWx3KzVZCICB0XyubnXNFMeaAoyiPL415ShP2I0apR9plk2zxIr0QqIRczr9mTZjPU2lTttNAOh_D3zQ55UhT1xaIQ6zJ4Dn-iXfWMviYs0qeYszSfrxH8_m4skIzSaTrbja3SamEMZVXAT6nndve5x1reivcch4j9sXqudXM0ofaAMNlADZ-iln3EXWwLkNrTg8geZNcEq70wy8Q8QIqYwMIXdbUQFuqcw99YNA38gWA9a8BKY4UulO7SvvLQ_krdrerAyannhlb-6RRRhKpKKAdpyQZmyWH9IaM7HpvWlsuPs9Osl1Jf3MsdaRhP2YAko0OMgxcG9FO63G-n5V5lWg-44qXq6SUYZTbkBHULPl6ZL39wuP3DIvFSaW3sj56EpePckQuG3YjsIgBuZXigzCWJSajcQx2Yr2zqrTq5XFjLgQWwIfQv3ruH5xWnb3fc-wreaLSOjkkuvugdO30A-Vdn_zXvhuJApa5QnaMRddko5Lkti8ONYTyaGKZLZ4qfVWGeIn5QOXQBJ9quFh3SIw9OlpUhg6hMIAta8IjG2MU0_nZnubK2HUeHLxiLuqK5wWt5BIRXiXtrGUWV23ISO_S7vFcho8X8vw5Qqh8nakoloYpF1HL392HIsVrVxP9a8oB2POwN8Xg8QYjCbPYZXkauSfNY4bIj76NAImuVvP-7Z_24R07YaWL2M43UoaJgi6pY4yKrXygp_scI1ZjBWMajPu4xQUw1UPAnBHV9Bs0su21ZyBAPYq9pWc7afpmRmUSrd6m78SGNVwKC5TA7wd7dBCQ4M5a5QcUO8AXRocuVACg7z2_Lrwcwzs6ca9jUs4A-3PyqFIpT_MT4WW0QE24S9xrNufWfLpBK9pyug6mK8SBLME_RF4X55Rm21dmKP1BSYIS2Vg54Et1HU4ztuGwjS11U1ZJt8AGotJNssr9Au6fZ9jO2Z88idAERylkv3CtHPbbDSkAI99s5BKTyP_9RW8NTqjkKSZg_oJv9zE_FanXBKBqC3XxcAa7aUPv0bJbmsVww9DhPjhg59wsS1dvZuY4w7ZZ8DxRPa1E64VRNrRat57uJ6dEW3QikH7PLb4yBPws6lRV_fpSB7hKhSxHi82JFCN8v0r-g7K2YMafu_xBGMR2mBq8xuWk-EzlpL8mmufWhzD8vsudL2vS4P6105D7PBBA-ZsageuPB_eiYnlRNsGy_3nj7jy32OU4cb65iCB1Vta6a5ekt6Mfzjg2hGVDlBOCRXOgM5eGLnTearJ60q4HAPw-equdc--yA7gJb38FXkeAljbIqJNQvdDbPSVy-sood0XAgGZVItwvRFL_msVUsj0xxvEHOB2gvwVEXVT_SYmJlZ6k84t0RxmShbEubmbwFsAV7gyMYrtpQjlneb850oYvNq9-BJ8cMFIPeGFjaMCkOeHSlv6pIhBxIsGPOlq6nQ2eeW8iJhdcOJCfqkWbeeb922Go3epols_pQpEBMEDpWtw2Q9PFa1dRwudW8BloZho-4BkD7K4uvlw6BppFy9g2kJJpd2DRekYPfrWnocBfj_HS0V_SsWCi8R9puu18NAtCg2p_UeQ4lvI9nhwnGG00KlosMq5hMhJl5EOcniYwXAjIGjQzImbhMMwIJjXkDiiZGQIQTNk19-kiCm4UnuSxAR6GqJdg8Q-KtulY0-VoFci_gDT8PNish4RfwG_FgW2W4nGPkjibDfGwbgsJbUg5YrzNJn9-tEiyh7yJ52nqKNXOVwSGkKOF6I8ADQy6A52aLrEvxaVh16j_ELaeNywmC3xCJ2Pl8k503IFjtJyXyQN1ojB0rg8ycL4kk7BK2XujbnfTRSvW5dSGI2jLpt2vNiYHpZaH2ro9Cslfpm1s5dKOTKmU1HubsFNFCE7nxwtP9Z9Z9ecDVhttJ6Lmf0xJVohZObXEKfW59ZdcLkf8rCqxR7_VAXJ4zyt64b7S6zpCdhsSESyfdKFynlz3_hmbk543E8-AvYztsWuviQO5lZqMAIZX2xv4Sem3EgTvbfPjoDZ50Eo_EdGefNuOOAL6maBU8SwmH7ywsvZ8NT_7I6y7a8S7lzpa4UnoW6dmBwV-ULqhFklEM45UStXkv9-z-a8gEbOjWqcIykEJdAvXPZ5gz5J-DP6HWeaQT_630Ej6OLxN2qKTABDgj8Q1XCgMPLxSsya0hld_NPGgzKY4nYIgGhxAKyaCX52ThTl9GTDMr02LMw32ZCbVDkRR6SzM6UDlEiNQq3FUW9TAmfTyB5uScEgaYCAFlAniQJHFD18BhWY0nwCFKnzJTSKaGJXhd0OvUopiz2mvTR3r1K4Ic2fZjBmDw0Lu5NNsCj1wDyugXQ2DonC3CiBduncCdZ9qIouL_wKfnwECnylbF4Ee7W_sGT39OITnjpCzClJ35erGxPORvokWLhqWB139ad19_tmx8_if0ypxJGFK2hfcKZ4DCe51Yb9oFKRp5dGJhtfolep7S19_LW-9ONIBxiQfQrpLgXZlP0de_kaQv0gpYyQroMIoZdO8qCIV2sJEXIk6gt_o7uxybHfyaSUEYCkfo8pKMhNI6dUX0QaRTIHMT8oTIuyE9muSM_ouKqk6Ns98W-cz8eD8_0aEtrgX7BQqo0_IoFW4gYEY2DxQZ6rYIwcqW7zPZPr7OT_MpigsgiAjwl_xlqQtIV10hV8kYBYvD_NoHqsehuZhJTSNhaMzFFmkzWj7S6vp60-PMtF8Ia-B0CgoGl_-4o81CoDMA8lFZVRGEvqidEd49YnvCedcKnq9CJAcMDUCJ98zLa8HMGqPU5pLAuV7oXGDwoBNgkp0pqrhwO-FFnSYpRDtqRV6MIEuJNnv5x7dW6z9Aj8QeimeyThqbUx0_c7paXACWsPtdl6PsAgewtmweGMOApIkREFZrn5uau0Ru1mdGkCtNpd6Xeghpn3eyagbLRQ-Hcwc1uU28gpgfhtP1AfIa_naYELyZaYb1DgaejHJ_5JtPOjtUVEl92KwZLftGYMWjPp_mUyEvOSyPY46E19JE_F8czFoHDRkfY8361dVwPjR3eGeCefMtYhdg0MkrUSkV7whaHnEcKEOfjwwcOYtfZoeyHrEc0ycky4kf9bFXXZcx16t8E4XHlIzDP1K_87baFBjPywl9DXPg4G-GOuuvnrtWA81SHjKek_w1Q2n_KPWPSgSDkLTaogE7VtYhOWE9ggr6oIFhurw7PoMbS75Y9mBb-GGLs3E-EHhCd3hE225tSrwhB96-YGpmqtJbdmqlDilT2LIhZagJBzUruK9_tkIwev7-w-U10grvvqxWnP9Fnjsw8KR-RetXFEPuApWyvzpOZ5CjCD9tn12b4YTEKJu28BvbHcVxxbYWpds-LaEYjZd0xatJLfWZFTTCYI4HhOZrhd9AWPYuFPTaJeD5J1UVt0gmgCsE4mAI-MhMBXgJjOpDQcrIZbRrP0KxfQnXxJ69R1DtAv81Kt6ld9F7ofWSyhZJfxwRsWKOe1nkkgjlmtwcdnbGQQ01ZYC6xg9gFMIA0SsBA9ob9xk3-C99_xgt3vS-ck_ODkghrS75bN58jxyH19pa4k4nVqROVdm77QevrThy9lDNIx95fswQDD2p1eEqGLFZPe7hiZ5SyItrHkwWnwUPJTobUq6dnNHI34oIpdgnD5CHviw0UkYXjrEyFrj5Q2AHdR5q_ZSGyLnF5-nJUshX1ENtdf08FjxMay0yEDgrFUSOls5Ziv8hxFePBafvJplkrP9c5kReIOYvxW3ubuhVZe14UMbecTitziazL4Vwr-42PuDqc25IJ8uzyQWdeK9OmeU8q9TonSdM0JR-_qX_h2ngOgTatM0ztdX0Y__oyySZHhrouRi1fMcsNMONsAhrsJumcix7pVJDIf1Aiwq7tEY-tIgbq8wMwtZopRohUVCxPnH28VSVXIyBta_ZqKCJ5jkxcGknBm4e0XMFhTaqgcnszJ-Us9Mtd-HnGfmEf68WAlFJIJsMFtEFtNK_CUtIFPqx4PrzYCpj2C34LD9IrIkrFVu6rBSRJN0TDwtAwKgTsQ3EzB3sCcBsLXaHh8jglA9cz8J8P-H9jXpX1jRti-7jfWrjAl3ZR93dRYqp_UX9jyqA91DOCochNyw4NrYW1TOooG-5DLLoDtRef-ITXxdnvbCwYhYf4hLMM8f8Lqq2wLXX_FURel4SgcC-pz8RBV5d3GKbP9shvJBKidwRMNu1AnUcO5z19RciH6pitlRznHSkElVnvuOPWe-P2eA-sMwOa3I-h9q_BH1p4WOG0Nda0dtV0M3y9TcMV1-iN9mFGQr5nKJ1v0yTRoHBvsjQ1GXTxFFL07r_PxDG4t6B_GdRJrooyTWV_AabneGstDqKf1HCPGqrvuSAEh60VkDyDGQTZsKK1a19Kle2B-WijFgznBfaIF4qDqegYOpGeuo95JFSHW3rWSJ1gnBxj_A4adfxXcrSjg-2l0mSBraXUBXwMtI-fzGDQHgO6WL1PQ3ojPAK2VK2lJV9QBWF_Yug3fLDJ7X-xnxR56yPKzFZJC-1h-XGEwjg3Uyk2auVRN7ERWJPZteQC_C3TnQHYoSyiwMgXOPAUFsKsZJcTLSUcq9_iUyOcOVYY8DLq-OzV61plDKHOaSZf4Xbk-yZdytj3mKYzMBqzpLCDAZhRuJyjSY-oTGCSgheoJBEajamuBYzJvh4-RFVq6YMLj4RMeCkbTABD3ymz1Dn08O0hA0xCGWT2C6uirPIz-JRjUmImDXpRddewDvX3RsZ4KZEmvviDOw0ZD3uQiTgEfPvNFdW8QHKuMRO4mX8qT-UO0uh9AFVm13V7oTfUH24HVYPIP-FcLhv7Y3S9pBYjHVhCesZSTJ25umrXvZNuMjmBuX1M4I9VkQrobtKdLl8V6LMR7MscoQytG0wOUEltlnqdzmBUwyN92IGq6PeedhgWL45ZjreKHRL9RXaTI2NtBaYD0EKAQPMxh452xKW_9owFXvlQsXQzDSyRmT7ACuKAhFjF824ppynRjhTPv57tt6sHncl5lVTnNIO1AaVmO4QSBOcvTu3cwwX9SHExiDGPXhJNhL5dZCSgEdBXcglLJlVhl-Ej-qxqP23Hp3T0XA1yGygZciWo_w9Nh4nm5wdIAqASTyfEGQECfLsOlb4R-fT93J0FnwSogt1G7UReQ05mf1Nb1PofqdG7Ki3i75XGjXHYQ7nr334fEQvq-zWmHyiFU9QgFFkEXTW_4Ic7x4IC_-emwKS_O1To8T6QFBVYUDSYKoTJ77xzHo_vHx5UB6yjOGiRr-ZWY-3vuLZRcksy0meYyDJB-cJP_eKNDL1dbpVzyNNLbV6d5x5Zz9BuAIm4-YDVTbNggQSzzbyV_6Rs9PNN_DZF6Nx90qiIQQkJMqhie8GciBYs6WGx4etGmhrOC8qnsU3pE_c-7fD4lpsVfry9Emso1JUZVHAvJSeD4Ys27RSxpl9fwTw_oz3TdyMpNayXddzwE1PzyNMiiV0u9zGZTNnvg6Sfx5Bg8lS0vw6_R0SFWirdNX_zmeSUk4E7TK3vhoQ3sP-W-KU_K1_IIN9ppaQ0cqzRxRbPhX42sXJbH4_KuO8X3n3QsKNfNTSWcZ058o0ujl_L2RlshW1I52vDOUnpfxwkrSN8RdpN_oFzLfx5qiOaUfLyHMNaSFMl2gJ_UbTmkIu7yLud0FLXwfKTHABIKZWqJ45YLumHXoByCO17e0CuCXvAgy44N6MvasJXH_sXyqmRSXLeNu5Nw3TQ7YpHjBPmgssxw5NNNylPaoNUUEqIqu9ViGy8qUc2ghWO8n72vZjjV-pEIb3lR2knA8AaaiVsNdNKea2cUC9T1qxdCbvqKhlBRhwLKgp3mXv449Y_XQS33WrOAxY8OOrfrzfHX9YznT-7xBHjxjwcl0Wg3jo9jx1zF6vH9MNSC5eaRXqN9F9joFdbIhsaYEACPUZUX_Gqx1kIHjrcYM0MU4TMPuVPY_rt9SCLM5VCRv5AMaBlYTFlbKyWEdelQ7GN6Jq18gCRjRB_Pwxzd9FX4KZTE4f7rCKQTSeGksolpeurGCbi9GNf-g94QyH-AbO1U9ahS--YVRLoZUMC4rKSlqYfkyVwd7JM2RFzmYACAAP8snOWXuSbGE0Vai0zdcQz2_JQRqTxQZ7neTd3E6-uVRaL-GlW2OXNgXj9IntTn-BLjvgXCSPYAwRTuQy66gKZvbhDZCYEILaYvHUlXyraDxJcrh7TTt5MBq9Y06EWdSRk8dce4fOiBLZrahf8p27_A41wvBSHrEaps1VQa8GU6I7cFWlADOcieDzzsd2tLaxyeSs1Tmfl1Fige7WcLApubF4K-L0zpJWhqt1zagDqnB7i8rNJXGRZBl19UEfHAsmex1OS_ptduOnxIIHQmlikPTz4z-MQ-qvrlpDoZbmX8mxgf781mxrZWOo5Ar1Q0vLOJhyGz-7yG0EhFJp5GoaGkfUcCTGSUMHcEXsRLFVgu8UymeEbO2UZmKhEbcAIEdAV3mP406PGUqRiaeJFg5UnOUVIkNEWfazBGvHwVyvzsJrOUE5g4stBP7ni_HUBuLU38iGqcFCcKs8QKJgg6-uAOKbOJSq9cWVB8PpMYrBNZO8-tPn4YP8gVCnxog7rnnBkUg4fShCXAc5PMcRpaH1i_YWnP-aE0AtppE7WcRO2qhHb2_wXNay3ZgrtYFPgJ2yLXlZ5ldPW6NuInAt7P31bHBSkfiJ3997Ummn6uchqSj4suSzUC8r2KIHDK13p7VRmy3SJFcJ66MxtEzjagsqg_0t5ye-UG0seii5cLHjgfl-be7jd3dEKLaw01JK-lYtfJpFBhoq12MvG2wcxRAOWF0aeUMllKJcjJs1P-m_487vKl77B8RZD-bMsEtGdusmR1y9XpMAcSKGBZx8qSZAlKfIWV72RGunCtmXUuqx_zXs96MvszVozslxCby033kj-NN0Q1MErHTiU1E1lk0pCW6JNrCJ1Yj-9IrmOsww8wuRPGGZBwA5H6IP98iKWcJ-EPLP_GNqphirzgk-IT5r2kPEUXRQlUXrzDd8UjID_v7UN0dforckgGh40GW0k592fqCJpbBk053D02hktryhtepj4Ib8XSEmzk19xSHpG_x1dZ5uiMBl1_UD6kpDXzZbdbUlqgVBhADz0istMqMNfzZGbmzHOs8bm-uIBWPGPAh9wrLOZW9YGzOdJWm2Es98fwnRb6cgqv3iYKE_V7uZnMfNwoBtLdeVlwGfbXa0s-Gbv3EIV95A79kPKDJYvEpsGJIFGaLqKbOXKuU6O8P-n-m4iG_3ZoEXpfyugpyg1morz06C69leO_-Nu9acN8x4PZcq55HIFjTu_768EiQZ00dGn7-e7ppqW40U3jsG9e3qYwbP3U6ET0-ts2wFSuHyacnd1FwHOgaNEexNQP9pSOFhFcX-tQnFiNG4RIhcZjnY14rVKB-G9JiKkA7ATdG8KFxeL3AnK0skTFZ17zzFRfQjVSmIoQALUV28vv2it41LoqKado0_zKt4NfsD5FbvO0hhHNEr_lmajoYrL-jf9I3eVocpzugQwqb_OpnmCAWhwGSUK8KPC3VNV4uOqz2JPTTJgZuLNZww24n8Gp5zziWCNkM7ju2VmByXFXzPPx2o_SGKw8NrfjCqrdjfbnW-QNFHl21_y5pavCwE_8O_MSgezEkVztnOC0RyvG3oXxOc3Dj5kJiC4nTRKzcrkq8VKcvQ4IPufC_4qOC6WuRi_Zp0A0bs4BxcI0eap2lEAuJpH28OMF-dN_Z8mS6wHXqjYjMDKRSjTdTWNT0XvHvxHFfn1d5Kzq-3QNTPK0xn4VrgWma1eOmTnPf8x646DoGtJyKy39rF6Ur1U4DFcEzSDbxpuaA4u9D_Zu1jCBIq1rgc4fMwSmJ3X8Wdd2Bi0ptFOqGKfi4sLRgD_BJfwVoPMOLUkbRPGKEsLyNnxyoe9ZeewSrdf9_nyL9JN4B_RiZTjpkuTH1fX2MdmDJnAhgXeqGAxV2QFwgkPcXX6kV6nXUd2o-iynxpT64T0lqSCVddgt4Xo9qRIM6lXLOj_MYKEjoBl2uMJjixNuUMDWC13w540BdISxIpkRfcs_EPI1bIhxEM2eWv_eLMbpz5Su3aqV9a-EElLX62pZrlAsikA-cJQPHT5Bh1pM4sgBkIASVw45KU4dUVsegJ6yrIdUq0C_-rWhxUc0x2q_s7IfpZbhD-nx_sMbNFI0suXLhlyiAG8eEyvsYCqPQEDK3u_NBuQjEYhkCZhdFKjUC0pxOhsrzeGJ76YhH0E1EJcHov0jiNaf8uQvgBGAnoGV4RIFHHtpa6cdqVzfbcwea_NrhGy0yiOMzmi5SUAhvRwGDGTpXoMW3NPWWN0Hj41y5DjghDM8hGCkL1ao9MHfpx64AUiXMdvE1my_kbkQyM_CloecUjKUvYtJCZkLx4uRqFLBegLs8nM_Koc8KUCmgm2H69pM9wd6Ws6lgNu1lHMgS77ZbwncEbVM8_1YQ7KHFH2Z4j-JjXuM_tF8A16rwSlXbwE6hOrkZKo7C9o8KCMvm3uptFvdR_OfSUqhIHufcaunUN5HKAnZjOmxEhJuSfNV8NonfzVlDF8Zv4LPVPhQO1EgXHNU5-noTBBg4eRX223GNXSQXYPyWSXIcVEn5V1IUSUWikknp8GFeVrH_BlU3j1rJjxveV2blOVNgAxM7vu7x263ClbkzcDb1ggqbML9KtmWL1JaUU1cFZ-4EGoB51lGqN_PliB9s6EkAHa2lvFZsJCq59NNmj_-fBaJzSz9M1IiDdtKUXaOkjCb5B63JZNc-TkvF_N55QYMqFmo1fKkJcTHm2lx03dYWQ8KoKGKwexVL4YywsnIJZZO8NkLvhicgepo3S079oInpj9i0DC9ByrRBDLoRItabol9XT3fWfWf42znmBzPrIUSv8PmvVaJy1IuyntUehtLKai7x-vWuk8XrMsWJzacxoym-aS2oPxpQatjljhemZ5YuhPY0Jhsg_OxHfKdoExIlZYodAjUvFwJF-JeKWko1D0u8j0tib4bwB0DK1MzZnfAVbT3aeydOIxy4Il_oIX10TMBKEdylkda4yOXrIYzxDDiebk-ilkmPUIU4SVkWdvGeJ_Pbn6q8y6LH2kifTMjfZjkyoxrsWvloRE_EeAiKRGr-Nu9J279v3xrIrQw970P4rp79CAEsuHokGerUF_Qe9RhLxd9CD57La_HOo6zExK3RjyBy0Ud3zcyEQ1pbUOvZXy6JaSNvifFfsIeI8Au0irdix4T_O4fJNKf9Igkrxzd2agyXkPM8dzufRC9PwhBvIWmI6n7FgcndJ889lSwZyYsNkueVR9xA73SCNqdtEozjrDT5PsIQoH1TtXoCnKnDLs83JrRCNNdQZ9gW_bFGXiFSpWsd6L6U1Q30EZhrYi053K2kXNVIdODEIC0Sx9bi85hTMe2Ac_28g2OIql1_QzdtB461ARRzXCAVDwGJ7ljP0Y-Ael06emsEafm03t58FF15zQhbUFJAZpU6S_BnZLe9qUrKZ-TkD__Rn-K_pUp2wEICcz2KrTEpSyzwZGRI0v3XBHdW7osFFnMal0-RTCJQSDFR7gUhbV_HpxQG2yk0SB0e4FrVs2Qs0VyT0ESPC77GpQhzZ6rg3NvQUPQB_PsFAAo412n-mz5iXNm23TnEgs44DNxG6jTDdiXd4GIp8cOxL07YbvT91jcg8MZ9pOAVVmpRilXDximG-UmM2eGYuIGDfRnAXPagpH1astE7Y8RFgAB2mZiW6e475W7d-vYDrtTrRX4-B_04B8uiFSBBjukLQhVOxeW2_-HRc2vpSASDGQBSu14W7cU_HUWVbib7fvGyGHuLf2tO-SpOHpEecGRm0WydXZkFcOD2MVAXr0PebSSXGFeejCFj5TILv9AEhOwmd0Ws_6aDdmJelPrn2_RsdbpJwp0SbMTK1cr60NyplSWrfQ05XUbCsrx1qAZmzzdawhRmNrZ09m29oakd5Jb1XbfTi4LnOTA87wt-i445k-A08aVT7RBw8ogu8xw8U7o9vWkpvqAgnibnAxdtWw0MTSBLQv01Qmvgc4CG5UCs_tRaplFFrMKPBEi5Du5MSXwyThtg8HoSV84kBTLGbUvqyNBQME71cFETpDajJ8O93FcHRGw_OL3W3CkzrkTl5yXKrCYXBzMgrI7kHKRu1ZcSGRPRq19GyIrMht4Zruz_oatoSGzDJjxypkmiwotDLmyU4TtfTdz5bY8OWgFOyu95cumEefrOpw5a05gt2NJ0BzI7oP0OI7K7JAGsr-oRzHuXDvvkr1ji4rnOcsFOWI6kFdOa5mputaMbbXVZuvweGTm7XiXusiAjoHjcqJq8d_otZ06v91mdZe2uMn05qIulWtutWHtjCAOgd-3CpSwY0VFiepmx-LNByqwfA9vGk0D9P700tFtkcb7Ppj8lnZy75K-OLCZt8uM3W4FuTXY6tu4cl7qj_dVRIywo_ElWnsOiN2wrGB1spQ-jmnQwLBERUtm-vVVu7bztKlNOr4bpjNWLnH9e9KK3pD28e-b7nfIf8gRYd50Mc76N8qYcJ2_9GVMyBhhjQbyhbG1YDNLDXVNNc0lK0n1-5dn2ztbYGK-urrZBEksUWX8B_PFFpqUdmif6ULQbJ-R_bT4FWRSnv6lkNrc-ytqRWZ3ROuK-xj0o2l7M_k614LIlninNUgLH_HrDoAObQv-SEfhgl4tgi5BkNnTwdjSZa8lIstmyCABOx4C7VW6C6paiXx1CXbbSsudrB3N3S0ZmduFfjPa8t3SF6NtcTgwOy_AYMTb6q1vrwsB_NLu_0LFtpHr2of4uXJ5TpbSfYxrFOlfYok_tWSEmtdaHETfheXskQKCBBiMC558dnpqkn5myN3IPnClxWEUqnyTPSxa_XJQvkmwPgNaIP3h535cm7evPWcOX0WvNgLxvBGAlBgOfI24xImadLm6vPQfBJ1b6pL9NkhCRcvaBOgpP4Yv9z8slPotjoZe42lgXaLX8b-UcJSk84oDpkv4LXwo58oqBx7FLfBWJe0WOC2v4e1jDzGxyR73LSmGbF-u7h65_D84NgRhHXOae299caWeZnH2tjJrhGpqMt-ov2nOJ_BnZ9wBwtecM9wih8LO-YVOubfwTxGbvwxsRZni1EbAtuV-TJK92bNtWe1U8Vy6VO4umuiv2H7f5WRVNkxEkU4ybSdVc0n3WYX5rH2BscYlYpzCMkss6sZjLquZkT2CqMhfcT4EPVhKi63IpwUwOAR-sWIk6bCTjGAgATUXDScy3KStP5Dm3dFVuW0fFWcsCsFSMyUD4uOfjs9w1zgFWb-sqDWXFzoCfsO-VDTS-Nzo4cymVEj-caanaxNkaxQNWrfEpBwEKTCycHgVap2l0zaKzmBu8ZSTdf5vvNiEOIYwuAqPpdEoHmN4MlKCybB1cHOZWNr79ak7rw8AOxHaAIXcNXCUyPWEtKke_lYXMra0i24iXpDPCIXCwDBQaJfeS8FBgeqoQLeRlOPWi2iCLLbzQykx4p100FE-BF7Xp24mAHrNG9URFHaM_kxfOdoJMpP6VxLZGpfY48QMpoH1qysON4hX0NQyb9lvvCosbGw86F_DQJXDbwqgDcJyzfPEPc2wAHh4ELKjsi12V6387jxTWmfC5YPdR0g5X9N1-AnM0TQZZ9Aqq-sn1nYYq1pf8fFgrjSPzixzOiQbhhfk3b3JbarMjNCA1uydLLkDmYwH4YCHfsJ38CNajgkL1OatJTdoUP_r-gbDduNhsuFEWiu8rtvF-GBOJF1mCmMdnfgaSkHbOy6mfMSzDp6LHyq_AYwh9YSRLjLjVx5oY0ONdpIAIYoj9JSOB8jITLcraLRfzu75xwX-81QMKz50bXJJb0EEGEKjbE95JPx9tADgMq6h_yZJvW6ZGqMHDGAeLUoiaj0lb27WHJaiSUavPJUv0heioou85HbOV5JlwN-X5bXI63jh9BZxRZcpqJYt1pdmHiGeeJNRBwGHuN42akZbrI0Dk89kRM935228yvVnVZdCi9v6WSI3IY5_GvVQOVdzXZ6VivqxSSOvLQYEjKkeooW3v-_WcSch3-OoVBbaAV0tbu0m8Dm9CcQmT6A36w6q3ystBwg2ZJuriVwGw8XfDGYA0ini9Uw945f4iW0gqsfjFHN7Snq1-nBoIcV5JRLuSo343R6I4aJB_mvOYSk7J6QNyEg79-x51sVV81VW4slsbezMDNYNa1ze40gEgVJJi7WakXWmJ30nWCBWVxEwFAlM2oQasfV81X_a2HHXgx9f0tSSYkCmn_njZxIV9sKubPNqMrmU43PYkj-7rHE0-Ru4ixBxArQmV0h5fcJbkFKc1Km6rcrm41cFEwDW8a3utOhHa2-APXxqOy2KlJfwj6HsZb9tDilV2G-hE8DpFK8Zr54CPGF-syZLQxukPWGjqk7KZHu1wSiWQQgmjvCVxfqAY1vHeopRUonaJ5X_ugLpSjRtjatHOdTtSzgktOYR5AD6x8bKtMT8XGkBFeZMyPCqg7CJnUYfpMrdf5Ws8A4pxwnBUAa_RQxjud9NybS7bniO-k3x7MvOcSHJgk1CsPavz85qAp_PnH9DblHSBvz43vg4qK_NXwBUidv1SGJ9s_yzMkvCkzQ1ggmmQjWd39SvxugQlQYAiEkcPh2Ir5Hg5p39YvepvYiyqvQJE53-ODUtisrsVARmqflHcNXsi18H4HnPgBcednMparRwQHH3JBkeP569JON-r_s-T2tWpvwaS0kGdiNVaYxEfzbLPNxO_Ru-Vb-rtWKp13IpWQ9I-m2r3dr9xgATub_ESmu2sz7MGjydsUf2Snl4QZNwhwM_uel8HGDhrnY8boZs8x43__lYAQpHp_zPXhnjPicookzteiU0BHKA8n9IxAzSVDF9uOaCiGYr7khS5tKwcfr_4FcdAqoogzC-pA6agvwQPzhMXtswO-l2jr2J0rzcyAucSjzDqak18cNcUm3tBykO-FFC9D_zT5a7cPMHltYyka0MVNjpNIOxhPLIWsmcFLumXeBNOdUCdcA6izdm7H94b5yZseo391weWl1B88pUqmOmGhMtpevtsw-1s8oY_Xk9Y0UjK4r5cqkwH3qIGQHUvAQzsh06lVDC3XGQRHl68ClIn_RmaxbGLxxzivIVRdzLMjIZ5WZD5XzITK57_kNEyQbQIFZN_hoqw8tdrXzRMdPk8CqwivOd2zkluaoxmtgmDSuI7yWvd-hsqgpSjQqLQtUJP1y7nGwmwNKE9e0ALywsvl6wajsQia65OBNNmkVEwL5j-_3Cn8FaXfJljiEXc80wXSMyjeSlgiJMV24ScaBiMiGNYU6Z_BTB18XI5U-46q_Mapaj3chjzsKGa3NK8_DI4shUhs7dJ6CumWa4lh3qs843WJu8q9P1aov740pg6xYCwCpN0P8uwRwwJKYWo6C3I1r1drvwcYrJX4SFP_874Q7CVTIVofizmWc3p8cWCjb8mCItoCer_MkE8qDENKVjat6ELOTfLI3HEtHBOX2C18U2s8sbbMVC-Z2pOT_OXbUr06GvH9SXuky2Ki5RmHMgwkbangVxRK4h4790L1pAOxCu8xT0OA95dpnUoIXeIms-V05pEnROW2Mm8bL0IY4sG3_c98jGVPY1D_fOAKxTFEqiczmfoihJNl-6LvWxl91f1t7mfuw30hhsbruMbmyN7vJaSct65DWVt4W_iGoWx17WFaUDMGQnoPtvb7jyRgGxG0Qd8gypLTJE86VpyXGN44TM7o8OryZumO4W2gDHUVNztts9B3V_oYPOOKsi-18r5SJXsxEFfghmINeQUfadQJll7U155I53nwggLl_hIK4C0FPEqxKJKpG9_e2paEKJ3GwgwXzGFDTWZveYPvvVWoVPG7UY3KgeXxCFn0kadaWCiL-9bjYX9JxceiJj1e1E247ee84FX_JwGXTI4JPMLwP2ulsAiSqdZtCDA91oHEVszXTofy80ZBu94KJifb7m0fzcvB_5ecEETJ32r7Z_EWEx3NQfw6DQXnJRRJj4TF_W3OpgFL5aEnnzITsTSkEvkwDlWmnqXTaZ7_qdhqeHhCsgrX0a_Q97ErriiF4a9JMeoKhkw7PqgVinRKCInnz3p4MibTZ7aCSYIXST8bOSh9h37yUSB37oAG8tWHRpCLuB46YVY--TL2VfOanSPXzjpYJUsMojjWuMMlhCoutPKBOcpJjVBbtRGz8u0OfelUw-bO47AWhqeMsQ3qr3heU07h8uX3o72m774-3dsCrxjng7f9enYZqIF_NpDbzpM1IDYK9wOHxjRZAJ7ryUr2Ex_KgDFmnA2zv4gMjOKnOOTQJM1k8U5UCtlkDnVn23Kjijlo4AzEqJX17gu3VXLIro0Vxh0N7pZdE6bB9HKPbCpwiHikORfT31ll2G5kGeopEpB1SFOsAAlKJaSA2bfGMNR5jgD6GxLl0dU9fr9vSPYMqDyC98IfbbxOfrw0b-bdir3cga2iclwNjiLaQp72UA7yYSJnwjz-kH9E639QO711xgEeyK1N5tBcFjVbtHjYiS4ZXDBW987EquZUnppD4XS6Wv7qaY9RlWYWX-5kR60U73agcnHCbXDfoAOo2I1KI9kFDbbl0VjlqNku4I43YojaL0ZMHNTiquLuWUvzKC2_seD9LC4o4LtrArWlFdIFp7NVrLsIp4sLsDfKStC-0U_2q5-Lcrfkn6D1e3Q5FVhAbn8bq2g1S8-uB7i5ZOpLta6_PToQOei5ASINBaKMCEvabftzePk5RtbAzjZDQNurRZsYNZM6W_yZGJfdjC_wQviXNXMeQEv2agK5idPVxw2d3FFkgnqVv6t1LndYzFMPCo3rgCO-Og3cPfgalNNCHJU8OFkeiyLmYXHxPWkllzq99NLFn57JGh4cO9Ot8MrQSP88C0Fdcv7hHfvgh1MJ1RuzJyNeVMorV9A28bZwOeRpZVUy8PXwfFdspxfiifbm7qw57je7lV4Wzjt8y1ofdZzcjahjC7mjOEnE0r2V9ZWrXd-pzmnUtZIZU4PkR1v07WcjEMJvh49Go6dPBEBEI0SGnQY6EWaarBOK1BFyYRuw9WnbfzSDi5suAHnAMdiMoDBGFi04GH2WcGCcnWJ94omTi8VS12SKz6JbtHBwR-ahOdRdp_VqIukhJIS6wBjseLOZLzD6J6jLR03M1vVwmynDSs6PDVxch4VYVVr7LrTL_5tu0yeL5MO76ridl-1mjca_Mk14WJFuM6TQsZYSkGAnufsG3AZ6MBXfe4x6GRpABSWVDCPNLLVBzpBrK3yryHHHvmf66rR2GSf2Lc5ksIsNCQkcgK0qCd4Q4vj5zrFle3uRI7SIOfvlTh66lPXztVHZ6XSitj_u5hNA2-sQk4sakxfm1iK-T-rmjPofMl-4GDRTE3E3tDktcOnBp_1EKV6KkshCSRFcd2F2G4dY1FyPomAljz9qZ-8KJeAEfTE35S9C6c_ApuOmiojzCeMTbBGeTqMOQGvRP9fRz0dUfNvC_HU84HKQcCK9cy0se9BKfe704azI6_779bRUN92DAfa3GhYTMwPKLj_WTjlxba1bBxzH-1o9vCJ6309YEK32HaNcj5fSBXdmUQyFjHJFi3mI2K8m2oqSnLccJAtv1QzkRH0I1kxMGmNme7CdaxtHZhb71-ji08C-mIyKNqIYw79JxX2MU-Rftg5Q6IfCDe6lykJXcqNG17_6mj7ltB3vTWaW5WvIoJ2VUj9mwqgZFXagGTN04fPeqkvZfXs3Szq4tnVJZ32QmLn0K97EoEo6MlCx0k_LnyxeKd_JwDwJB--l2mOaIZPvsP6hdHZ3NCG43WgMPaB2FlQX3Js5XL46gAhdD-ApCKYD8AjBHC8vtGQRO2nMfm8JuV0acSTcIFiiArfJ3eOcuabZ3vpuKXyjIB4SVP5oPll9kWYXLNmHql13IPOaIuRKJN6w-zgHuZ61BvginDGv2aqgv1aJf-5Y5TTBvd4X3j2QSfEpZinPh8nEQ-fPxFdnA1K9M2m-JwNsaM229W9xwWwFlYg2pEinknskde-Gt0NMdrRZZJuB6cZofkjWvy4Xu0uYp_KsdVLyMu9nVWdqHQbcqyS2zN4EKEe6x1LlyOjcvjkpx0Z1hwbHQxQe8C8q4FIus6qTJPhPpjGiZA2Y2gZNMzhjD6mk4pQGCShsf_8Ipwbz68QzHogu3YHyUgyfv11mZo7DKP0dOTT362FecU4nmu-Amhe7SegWT9jKoui3HVEaYfa-7okxbbTqF7iZpepHKjhhN5ax_CqAH_fToZuLfmBuB8qaXT8CZ2e6nRoT04v3nLAu7b4mmvVsOlJkZTEbxVMgc2lZI5NukBXNAO_D9qyoZsjqpz1QtPuW88v0S8a23aXRwAGcO_pfJS9uYNCumHUZydBX_dhViLBujsdyQHiZJmyiTnX4ptE0jhDfOzg18K4JehTbDur-8h9P5YThMD14_GzrNBAilmxaW7tmFIClTSfdE_DhSBuDArWKkTeF8BrLRsCp-h5gxI9YqhfTDRsTNSEWft-0LqYLqKaXIgLTZSV2MsvEf6mXzzAnMrIrn18sSvcr3ZhxhNVnHWkR3LE8YQozhrrSxs5jmZDrPPUwvqsrKmgWTqrFRJwa00Cbn_zQ4lDTGOHib_X8btE9knyYHRucZ2FlartzXEePo0mh-Nbw7j8_xEcAu1p4s1ddFME-Zn-eAxLsnYngb5D3ELod0tffHb1muHwvQVkYoLFvgZZPYp4qOky2JyYVNRDl-NdZJeFnMM_pxhEtMLCesBBFmJZYKbvmXQBZN6JInGYd_7oo6w70u9sgpmICJa2Yt-q9urvgVbVFVz0U1kJVx982ehrW7XQmJhF5MCybpcbm2LLEj-dmHQFdFuy0jwB4TIvNn3J1DRwdJcz0_ivwCkBxFTW3z7e33WY33CKZ-6EfwGlR-6lcNX-t-k5WBL3hr_EDxxphWnzJV17X__lJV5YmW9N-M6t3E9K3fE2_ih5syyRiYR9ZUZrKr9rXBDfN8cmCcjvHb_gyBg0J5WfnOovHmPND1H8Oyyrt3jgNyXWXmha6Sn2X2q7arkrudmKpoJ2Pdc92_o3Lo_K42TyR8wJoGaaWZ6hnTeLMeJXF_3XewFq37k_pUTn-PSsOauUJc7DmA9A1qCH2sv0Phb5Y4mPg6GPCHvTw4imWxzRT5slxcfWI5LOYpJS6DTb-q25otVbemSNee1SQYBzmLbibw11oYhw5gl_CyuuaTBd20rCs6-7X-Vpq1nduyz91blkn6DWr6t3L6IKjNmxHp845u4vL2UWEO9S9El7B7zkHAJi9B-7QazGDldRldy9MLExZFa3xxPjUDMQnr-K6DpZpW-maqIOWjuwzmlB_vjzhsEFyd9UuAURbYwDxt1Nlc2-8uQiVjfIpWrb-gVZOjTClCqh10ozN9_LEzLktWjiynwQ2NvkOBtH6dvlwPdGqPwiZg6nJREGUmf6g8KWpEORfacPWIWj4ctbbpCdvphpamLiXcXFOQVv1BanNPcd-x552M-w8e4JnzUoRRv27zUL-5Afj1V1srBmBPY0u9GC3ffZTH2OQQ0p2EzLZh50y3OKGQF7j2d4ZTu_ocI2j3Flr3ZfdiPAhE2lW9Cg1YZixUq7XDAKHQrqPdF9bFOM3JjyyWYsSYNh0haF5SMrq4PqgBPX2dwWPY6G-a8vCoMNqsvICIWTt1_QjHtlqckp0iRTwPTf3tT7AosZD2pDHa-vd531ZD5dlYgc4xjl0iN-HUEhSM4VZDgtpqC5KIBZKT7-b7JxNOD_UH-UZ2udOHes2C05fyO6dYz6a0KHWC7TZUjv9uzREovQTgHI-W9gtL3ScGOJP0MoFPaCJdrEJ3kbgqcpUKooIxQ2Xxq9mhh_p5hV1ckKbVipDsCozZ-SHiHY1VN4Vq8vNqK-GAE37JZTzXkJRb23tm96KxoEz6p6zhAs0MjoTefMYxaII95NoW3z7JQ20Bzzy2TEZ2-kBftQcSBjZDSnYNVQjl86xR6gweSTl3ycka9h50EtJcGVe9lzN2jn3mO5bXYNEoYNJRFEhLEYW55_dFFFXGupsTnNrUYb41JUFMckUWQrpY6J6iL4FPiL6zHRXSdAXS8Lo2hCnFiFQTSmQzYx7x_OL8d_OZasIuX7u0U37F9scL2zVONjOuT5ioC2Hjlk55frDMCFD0ymmbsWgtNY8jL5zlagW9LLu-WRVXX7OyZDvCHt9BSwUylRfpHSDtfnulhpbnPc8ilajWgtLsVMENIbsxykUrNIwJjw7QbAA5tktpH1BM2pZnuU93snUiq6CfX4JEOqnPvn6tab8UkMp9p9IkswWIryo0j1rPrIP4afdSSK-a80pyCA7h2DaoxuK4jrQFktBlECt85b3qXB1BPNqzzjT8RXCuIuQaWiQP_CELFMnipa5aVKneh1gtXzCcPTa3jwIwj7EU83OjxK3_5DHLuAV95xCRFtOJoIK8KbXyAoAWFCSVlZ8zkPBUHVvtJLHjkn6Jn71vvSXWSSQkxfVbiBigownuR7jZyaLQrOMAZ7OzfovsiiWC5CqkKbwAi56I4m4p0dwP61nz-Bs0mgOz_t-4ATLZGr-XUCC37lBdBqOGqNU4Z18gl92VQ3H2Wbd48MTyzSBjjU073XZhgFUX_WNpQrqYe-2q3m0TM9BApUpZmAuht2_S8oPBBG9MO1CE4Qqbvk2MaAfEQdaDwg6M939acVp5OjoWPbtqgpEbO0-LV5EP1JFPIzMVIB4Pka_JEBJfLUmSrKwXNbdOide7CMQAC6Yd_ZJDrii4CiQMFZvl2k8-ytFSMl2SvdR5XtOSGaLcFRQAEtR0gj3VLxY-DxJZHdThQFyuDUZHHPRecFhEVubeaGzlcJAZwR-uTcqI4BQV1KA0dLtzDWRVdkNWiVYEZ8udaYgUDXwOj6FQhqujJ8ze3AHqjVXJauiJbdgKb4ercf7aAS_e94RPmpL6dkqaX5FN56BGrCl-Tvsfu1sirSKkl4vXJ4OvbnzD6OJhfykStXP6WScHVJqpw3uVh0KWoyvqUavdTKoMvsOHg0PjD2V7D57v9BHg1QgfS6Eb_imev8ScUCYzexcCOKtGqKEG-1NNtVMBmYIYGfhktxhERt8iOIcah0ur3d7B_yQjug2AoA5iaPV1L_F3ecBjjIRWIdO3SsvRf56t4WMuWO33VxmFjDVmCb72onAwbTnhXReSm7TMCuG4xbuihNfr94wNM3p9C5RdvA1TPZ8zDGRjYmpHx2AIJhiRokPNljoS4SIHA9WG5pvUvxNUuN5mYjboeSXjvA72J3SA739ep2Pww7SfyL8UQrgDtINcimUrnwOPnvcz0F5x5cHooY--UL0IdVgToxTkuu97cfD654cFxmYxnKuE47EnYweQW9OShoQyJZNWLxfYi8Fl_79PWltS48cffz7TJxT8eE1hH3t7Cz0e95tbIYm3ikVd5Er-eccZGFrqqOKHign4J1XQNcJZcM5-kUmGG7DImeP2vLYPcVU-zRkLMl4A7-mXy6vJS-0l4Z2fMmrwBD8UIJJsYZBeIy8zBzU_-KFJRECvJEbpTYNyygrVXH1NgRCvd3rdiYpgsy52TSy1fVPjgj2QPcHchWjRTajs9NaDk8uWfAEGg8zQira3RvIP0WU_LalE6apaV_Mr9AWUmYqdxzywUQRk5Snv2RGqPPvkZzF5Rdxz62-acHglVj7OC3rn6dwHftxPFAUXzsL-DbwnD5TwfLAetxQpgN39QNkEWU8qbqI_iNvHW2LPtM4HN3Q5eNe9DxsXqiwY57CfMmQSdC-jjSNQBeXBJP_OFbbpwe34mYEIdZi0PMiXaVPfZRAUGvisMd447XsEUgCplot8frg4vkAidP4rPu6cVRJ0xHl0ohWaE-8ap3MpHBNLAcF7tCmt8-EVTtnXEIq0tdgp2_KDz6bYnud7bfMM6n9zFwP7hCgayY8sqs3yI_cQx2FwVHwpVMWvmQheDVCrItuTtjzz1oEOyrKUAmeUVXiEp17o8o6ZklW7wiTofpnBMu06ZA6gRKU5irtt-knEdsxh61omb3mWbhpweQDjJMb1Qz4uBJ1p51suVbM6Qcuc7QdlbcH01UiujDvEm_u2KH1iSQEEHmo2WY66_W65X6k9yT7L1s8cA9Cf2EF5sUib38k6Db1xm0_dt7XwcuEUEz49iSaVszBBw5ip6IaNP534TYRbWev6PdJBFHND3ArDiuVawM067cVXgTNOJzzECzvt3jHnnI1dSMgwGBBmpPtn4seAP6pmruQneTLlna-W2xEHviNie4MKoU6ll-Ckr7q4hd4hrxfuiC4i1e8KQEVpLZ46S9DsZAaTD6D7aqn5irA-_Tw_osBnNjojBFKQBKOe1SCi9RBSphkQelMdlM6JMnf0wR-rtqd0i7BgDRZAcNpYZF6ru42RpVjaAT0zathwFxpBAuG32ym5-wppC_KRSDhIg5DbAcS__yajFaKKWEeh6A-LyfSf1rlrS7mWTeyGpyHaiUtrhaefUCjBgpCkkWbQkV65j5xvaSNscMbbfXDsUQ_8NJHQtYrps8a4xDvppmEi0bluF4EHsnvxQwzRp5RWRY-V-kOuaUBnE9-CPjTaSlNnuAK-eTflajN-99YVirlP0yYfNkzXpYn65sp0epnsz1AIjAjICgX6gTbKzrO9JEhrXvc1gvW6JfIDdbqTW-ZcOM_YAcJm5nKKoaffalVFffCND9i3mfOi0vN0i9J7OgrjisQiJQJyfG4WDk1a9APiT6Ovuffs1_vamiSvtM7xKexB9OJ1Ej5CWpPS4JTUv0L-0aNEYTwCbEVoPPz0c92G4tCL6-LbfIj-lw3Erpff53PbNDRFUTAYxyjJtnP8wlvmYwedeXMac1Sv1DE-IdvFULWgCqXMHbuEbsSYHgHFQ7osze6SnuzCcV4O5DaSXuqpX2YgH8ykvX4POpXyxYQMsQCJl8oX06zku6lPGViaro3HFNXB7BHGdJ2tjJAKXEiOKPaEOKpbh6I6u8CiljZB2CF6SgGJDZ64bvlDKn2eQRdV3Xg1VtpT01b51-XszAfU1GXCgFuyTOxqR9CA5Bx-u7uAV2GHa2FGcaaFfo3TCLhcbpHI3Msfzwzm0sWpqkJqN-046J7t2rfZ2YS3i8pNGXEXuftQbtgWXJ_F8KNBzbAV_ZppQNqBkYS0QKOhfF5d0gU_Y4txBO1oDOgKRx8d1smsyR2x6RCDVhift9t25erIGLEYnlPtxOBFVqO2mts9DNwz0HcE72keoipJmw-_S7gVJ8Vdx2TuQPL8DF4bId0oUEnNagjgaPiIr6wIKXw36Mi1IaGlJGLmTTH_qWaQj43gYBwfPJaMRfek65ZHbvr2HHroA1_k-6b2jkSZ4Y9YbIyBpVDHRjno3xRa1imYnWSiphzlW0CeOt8rrXuXeWmtQU3VxWwrNVL3c02-S5vT5sf7lPzMTSt_z6-k3tvX9ROe2IkNiXH8yxvDvw1oI40XdwAlYwHE1H8TtODIrpSQOhGR_YI9pMevM0LJ8GZsyBvc1CNbV0IHJ12RRIBtiCx4whCIl5nYHD5FsMuTD_GKSygi13_ifJiKsj4rlOJDKRgHeBeSNXYON-kg3yMn42W2el19N2DRRzs5GfNcP7JLpVE3tv9jJBp4RkUx6Er2vT3O1VE7GcRUiIk847nugCYkmbz5_lBVKQSXbytLZHGnkgSTBD9sJ8jYFded6JSym2sxxZ-3D7IEdopAjVP4r1pHnyhktcE1aLkNFZfY-sDZ1cBNMR9nw6wPGtcrsmOnhh1zHSEsqN_V-rDfVG5bz69DajUFNXFYzW3Zrd3G4U7_FNKetgyPCwoKO5seblevKqfWxZHCIAz-HUxYY8hAg-HoiSwLFWB1374Z6c-pZIPtoSYEnaMM2i7xzED1VeqBm-T8ig9BzyNZFMN4TaxurPu5C63aMsRcnxuWbyTxlNpo6iozMauc0POIiptBZTk0o1y_wR3UlrJ3JYQlw3OQ2pPInyMazPhJVlzKh33Dkr4V4uRnvezSMBABRrCAoEYVR-cI3NizgSVNkoRf_WyoTgL1zYxnX0pTLvbgHoNnQIn48MSHJedNEcKDQCAVEbU3ZX959u1Mkin-FZbwOUQCos9XmWiVEOXY0aQorjzfiAfBwpjDSIh0KrybkyJ3C-DqETSXzkaZdluKWy3cSzkHQopQnbxzlRpIAz8dBFU_Zn7eseytpPyDUhw4HYpiqTsh4ZR2fTqNTN0wso3uAeBTXFnBK4SdQwsxHJ79fR6Gizf01Sb03HscDayhmz9olX-nLPtuOhuRKIEcaecdeetGIyOus0PAPtqIMOTzzVWncydtkwSO-6GlXO_IZB9nUQ0_WaVst8FV5K2JcXAodgQTr8haD97dI9CnouIEa2b1HmOcQz4RvwUe5cvG_ZwG-te_iFTtpjzk3TfiWJ0QhvreOL8b6rkD2Nv1hCk16a5HqD5V4Vgh0oaA-ouEMkFnuAaYTIm8MkIEGVjPJGoV3kiIpCgOtCBFEwHpAliHMFo8eNG__8qdbhREjgtAZxWX2hX5PhjGEbhopL3fu_nxdN9eGPIfjiSQ4xej-RYdrjdr3tT5bcETFchuqhrnD9EoI98K9FxjRZ0f2-7nWHlx50Efk7wrI0xBJn2Sf-iTIEAa-c1ynGEz2xFHaHNb0vXGuqy_RPzm2cU7kS6nzEzuCKvFD1yfRZICarq8XyFMhsxjmdwOe184TM8CYiq3slRhG4kwH_t0USA00fJfs5l8Pi-g6hL_yZuT8gx9QjqOINTtEP4wEQvDfM7OsrEyYIi40UojzgjiUtfVlD9Hxin7vprEGCuLM-7RfferbqAAt6CzVKJ_ptyM-_iBHxqyek-ofXmkqGp8yNfmiM0xwelMA2vmQj3kCvJhaqE2KZZKff0hKWp48Pc3ld30q3qtJAk5ptN_oN_Gf-Sv4j_-ZMOcebptSRJoKCBZd-rBgbvDXr0clYt6PK3tlyfgkk3cyfBBAuM-_isXywrb14dQ9Lya7LJY3FQoGw67rnbURwNNzNegJUGSmi0719XOIxN_2METqPw060UDo6TCB19Ccj71kM9qsMNU2etC4RT4aLbuWbCoLZzphzGDxu5L1emCuboRLuCkxsJh6uz7Xu3OSvwc9A81zpyFXpayZe61kIHhnuzAj05V6q7mbgMDIK8vE7i1QZpLyQKQ9XxybOKgPOAShYBBbrLB3GZp8naeizir1yUiXJVqI_GEuXZVeVL6IxppuaISnwLp69eCE5N8q5Q9fD69cAt0gu1J8I9m6DyLH0E3e3ZZNhgmC6KX9UVFZZBIRnXQdN8Sb4Vx4-omI6wg7Jv_CZy8Hoe3I0ZI_QBJXND-u2isFZmjHD9y6dk5kMXOfxYoe0vwJ5ZI4CwLZ67P1XKGG0CHgEAMSiccF2ubcKCivCQECJRWveWGKo0-wqnYI_2saxcUxxKvWmAdu3Tl9JOrIZwuinXwJps-RrXgTKp7pqlCngMDWgnA_zlomyxYkZ6Wo7TYmOuU3rE8t0VA_JrUKJ_bZk3Jr3rlBaNocqIGUz_g3-JHlQHwB_CurPDUJA2j6WNd8p2Xlvf_hvUkW4ScIEcBwYM-AmtoskBnXy7OuhVsQWBy5Y_fl30cy6tzWjEMtQRx5y-9glsW3-QUTDvEK3cYrye3mMY47z_Fny-QKJcjZV2jbWFjJBzvnvxnjcGKlooYdFMcKPgZozdUOWQJse2qcTXEaAozfzvLvMwuxynehVv07ExaMJOhrsy10yLPUjMrQnEWhAFPFATWRix7DmrNn9BPK-0pbVMdV7SOgqbv_2RA8NRIFSLoBsGCX2DEVwoOwtuMLGM7uBYVUpygThTvDjy6BYwH5lquZbRFCLPH-ELBbNMUm0kpJ_fPJbFe2J3OPikg4rWGYBs0cboxQKNn1mKV-jngDUudGXVUcO-rFgO_W7sfP_gUOdOEFmXONFtqOaqKl61NFPVk-0zwMkbG_llrhAk6PLlu131VqdrcsWKAk1rlkDiKle08Upchw4sQFcCu49qEgV_gU0v-Azk_kz442zI0bCxX6D0rlyVy2e6wYTYCyPF8vEPVbIRSKHGSpc3zU1503Qogk43xugeYeETMd6UkDhUllxjA2aMpZaMkyJtUMuXijXAFxrAci_7NY_OsZ6YsnEbMWAGZ2GxiQUmyNmLGHtSwYDv9Qidu698JwCNzlpTtLlk4dc1kqvRXD2CBuH-Ludy1mXjwzSmgqpJTIt1ChjTYXCKlPrTaOgDWDKWd-EtVM2cFvkweLKBpqIrXH5jTwZ4xvMKru1rYeP4-NVzSPdPVGM79kIH4B9uq5rUcxKxPKqx-9EVgOEztN_6zN5vgmdYStP2oA8B4cuu1yEI3ioFuZ4UHs56_I-iISQKRo7LxNAOeFNd6UOg2gsDpJTFvpsx_W81w80YzOGbSUG-SN-grSDn953gC-k-kBcGivDRB9KyaZjIHrSs__gdd6ys0JlSwczU2YEIxcGig_wJQOnqvL98yWjiYP97-RuddA3yJ3KQBeEs4ECKE0wsFHdxUghLckTjw04jDpJRpEEr3txSZvk6Ssj1fExqJ4pPjdoG8DQVbF1NnG6AfbyM104srH5zNOGUfxZrUNOfIbwrGN4oj-DVROIeGxsRdnKR6sh1Z5cZ9Egg8a9oTK_5CBENBncw5JMTzm06kKHcioYUberazdhvpfkqbYnvjnTY-6i6X4YkcrcQQFxN3PBgenWKPPRBBNRjVgDPo5z03fUtT9m4Tm86m6eaj98UeSLKjWigAbYrUh0a_Gz8fEdak5NQZAZXLxLYybMdclVXUYS79HnvcyNo1FjLhTB1qK0ThtHMIF9aMdONfsWVQqlkQc5fUPSgpScrxPKrLX5vB62UtHWMERzjPiMgpJ_n9uW8X0Cmfb4kWPZum-VnugxadQegXgrMDUz7-aVu6aJKP1JGDap7NrIIdj_BxkVEQqAeQOg3eyDhisUmrzMifZpnmdA_7L1h-8meHkH6Wq8BQTbUaypMgUPfqdO8946m1MSoGofHEFXCpGkZJM7iCGO3JlqiVwO5c3rXapovoQXMQ-ju-7WTmlfaEphGP-ZlN65BtWecVes12hdR-8euy4ZFJqTceIpIjmnl5xADE9_lRv2QxZDtHKHX9wqcHVw9bmaG9h_cKN43iDcCn9E7BTEDAp9nI8QpLoonn-lyOorJRa4UaNXlAJ2AmO_UPHDCeR-RF_EQ3cXINRaB6w5eDNmCklkN7xrOamEQIPH4z0jQHP2HvJy_RztZzkVMowdakUEKuSL9v078BpOXgVFB9ZElUGLnzNn96eQeve1vVM1xQJI5tp5u0QgyH9865cJvcYPMJQUbiTcwKOx5hRq_vUHTw__QxhzLVLWsWBsmwEsr1HjlLTDts86dKC7rCK9i-rB99-glFhjCMncPCYPVf3bNklSmtUHzlWuz0wMOFTcU3D8m4H1G059YH0OYaiPcrlu6VPpK2Q6Wtb1kdQyrjhE6LHq6FdAvZGXLGDCmcggLkkI3aTk0jegzzehx8j31wQled4zhNUoc0AENrlkandxj_BkVlFykYCF7MtgBrd8w-6qAnAQyhONfOgaPtBUBaLNiAGyMxYQPLq2Oog6p2gu7v5x7sVMamrelAoklUtrAZ1w6htc5JeilGRNLonj3QFXhzRwyIWDB0c7uukN-IyG20YSPOsH3jlp_2v3I04Kxa4Ku-d4MWVg-cdvfFmOc8RTTA0xxSOe0RJYjXGIWmNflXHSGP5GKNpfe---5Gzh18m_OvP-uYbif2MMdCS5O3_YFv4U_mcNgY2wz5xARO4yy9p8hA9m1NJGpecM4Dq4UKM2n9IPb2cy9ydIgeXacOiZPV6Pc7FeQdJcBnelkzb2o5Z0s5tKqplVmVeX86a1pBb0iZoCeH_YCSzSH5q0rKyZeQzPliMwXAuVL_mi_zz4WmqYQmpnntLttyyVUF14SIMskjbK3yVSg_IPTBsc6gzEBHWWZ-2FprqHnw4BwZZRVzT5JKNW7F5aajn47KesAU_4Og08bO5HjW3u00rW2UTF7lYfvWEizddBBuVpUPTPzsHIsHgo3JL0ZTcI-2ofzXb245nrMK_tFagpjTaimV9eT-1WwSLTISoupJhtY--lNGA3zYEVmYpx_n8fVZpb0_0W-pPSJ9LMrJ1cPrraguAT0TTFHWHlnJh6boPloEkcgl6rExRw5DYq00oGFwU5-dfVj6MvJ5UhlyQl3zd7XcRn8MTEjlHjn8fYGZHCZIgVvgCtw1JjUEGB2m3oK0WtCcmqd6NppAe_tMIQDj8TQFIqhNJcoxh5pJ-2NX5S0sAFOziB-sCtcB4qCs-b5cI4PCljvS3Tq6MZ4_LQBTq8DxFH93Xq9xko22EhhqYEEOnfimA5_0g9j0xKUlo8JU0cizNKk3z0y4itj7_umclUiIQObPX3iN1NjeiZlpvML6GJs_5lfm0vfaPBXkxShK3kAaxxe7xCncAFK8kfjIdd7HLA42nKaTTNc3_KXxlU5stUOLnQzlNRF2_Y4JyPhUC9eGJPkKK16TdjIFViihFRP0BWPKKFNTkbMhURrrF7GwPfrOqTEbgCbjxFCFC-jzX1KxR5mNv7inVjPIl-k0NK7_V2o0TBKvBshh6QOYoGEBDW2fegcGGPh7zQ_MG9LhCdq9GdW51Kg_iMsIJUNAES9jrlcjbAAHn5XTLVHArzibXedOHdeAnYEocVu60idbTozvAgRAaDfJhcrUNu-hVHFGeUE5DnYJcQe95Rcas1wVGC5H1b066igvYmDG1MO9s9_S1GEF1v_iHKyb9olQcQYRJOKRDvbcpV2ue5ePkjzwAoEZifnIhqhJgKFu7O6FfRQoolu6ufODbhHMSvWOEBNLshK0SF7XY2NPYYfVL04qfe3JNq2W1BnG2yLpwCyRZgA1fZ5oKg8_izY5tu0rPVO5nyTArsem5GL4ERNSHdV5K0CxL98Iucqks6pACWJvRtK_kYi9K9g2PY17cEO0Mx4Gbss7ebXbrXpnrYIE2t7x7n8gmQi6dlAOI8TAogQbxfgaA6iBVHcjor2iQY8bQqQGEBPHVKvSiTGDcRhSFiZDgeh0rJtdQ9iG4v56Oce-zdTlC5OdCNcD9XZL3vjfeaHr8iGKVWKdEh78p_AD979e1UsVG7w8_rvq2Y0Bwx4p37X7rvdX67jFRuTiazsBwFWtzrciL7dMD8-d1_z4FOBxHYG4mGlfvxFwpU88x0qd5AOSVJWVnNHJ0nPz0akK01yKdkOVxXGr6MTtNgmPLXO_J8weYZJT8NYRkcAhi2vVNgjzBXW1olpavn0yPbHcga5VOYiJCbkpuT1AsuuJ1Q_f_Nsf77sWA1rVHFY38HWu_sjQaYyvbqdTXaPAJ7cGj43vO13QyDrVhaYn_QqaOqGQBHSTPriAkVdvfINr63qDTZ1FGl0rdMY-c0VQQnnR81t5UIA_UFoBldU097oTsJpB5jChd76aoYJZ7NpfePQGUvq9f3ZOezGjlXJwSM_dfXJ5cMtkU9G6OSVwXtZ3D-PtWSQjjNBMVyej1MdVTnPig4l3nnr_OxQQBKqexUtnWMl8iyo1jrIqmT0VxzypUD9oVfnvRQsCBAC2CG08PrJLpB6JA0JvTsxQAH89-pmGZugQCd-VXBktCGyw80A2-yGxaB-mbyDjlGG8N8cnWAlvgRhZrB0BRD8ZQTtDTIzBy0-ajpbq_VjuGsKP9ECGmNQYqrFz7GYO3MpO4rlHxmGB_D_Evv16ee3S95D7hWCmV2xQl3M7yyhgZRrhly6Fqg1vJMH4NPBW1uqzxcpn2vMxLoy0f9pahzj3rqCpdW01fV8HpfayabSW7wrELaz_XiQl2pDTIyL_Uz64LA1skL1Wn3I1zWbPy_nogGxnFd5kTJ2st294ii4hea99_t31cYyI5FjtCGxRE5pxJx1339E_sok1_PhobQD5uedjT-P6GEbUWqfcRUo-j6nXnFb2OCsAqtv7I4FikbN_MoG0uwcwuAsUqTIGKi7d0ZNWbHnr5HNA2jlMBYxSfVf546Pt7CFNwUFDcf1MiI7Snk8F-YZs4axvTZIMTzNiwSncQpthqgMRv1_eSGIyJ6B6bmgf1CcCXLamRbx9LwImbhUm78D4mJnsMOeUbJuUuf03IOBtrruPpfmT91XJzofn4OH4tIGqFKKnyvn7IcWKxRqyHkXYfC2JydbVGlLtIbq0Qz9ZGNL_C1XKYxKk8cYIE1a6Eqj6sXO0t_ZdQWDm3eN8ehQ8LH6s9OjRG58Jckf7rQARVlNbhKVSyadamu9GARCWwq1sVzUJuNipYLntRN2iMlxVt5xEI4yYPH1sYvHkFFiBMpCWzP-aHTRcuW07dRVLq6ROND5dczIHeORBibO0b8RIQ2D_ITgDwurXz7ocfdZFQv5ewPolZJlobrdPJsBQztJWSXuwBO-UjSfFjU6pc2MNEvnAz2LTIkKJMPfJMeAYFtPY_vMMr2fgzoqGqAlqKhXs_kK4mGO_qxlPImCQV0JdA9DUE3shg2wFXdolb1pv9S8OFlfujLtDe-uMMsMcvkcfGzraG-mckSjetOkGKmXoSLnqwutDUq6Z5g2aLEOioz1RgbLtC1YIoHHzrZtWjh_VSMXkcNNl2u9SPimhVqiDR_gO8i_HBGoR-cAuJoMAs7fPv_r-Pu_iV6pQ5f9_qe2LiOY81R-hSeKKTggb2JCXYKtSIZ6qWGc-yr6-ulJysO18KTS3fTpZvlVrqtfPoB8Nd9coLosK6se0I0wigjesRwkU-z8DF6Bsaby3fvBqsQUzfWJKSdn0ApWTVL_7JVUw6EBqiE0Fhh39wJBdGRumG_XLkl4vPdGe0gHn3KqOWagT6AeQBbztLllOq44O3wEmCbYIao2lqPnCyPNfaghZGJ3NU4LHoyddsEgVYX94gPwfF4Wqqtiu_PqCiz0kjlPIRUJfqSH6M5AeEfBfBdbmTE7qzteJdnh_rurLV70gjfx_6irVi7xhUCZlbnN4BW0zQ4qcpgq7oRHiyQfm-eaQbTqvyRjYCsPCBdKeE8zKXKLapnGW1b0poqwQ6yJ7ggjjXsoOSYOmSo-sBX41Wc-yvh7dc3l19uplWX7cl_PhIOobUheE7zVTvt_isXWxEZs2Etk1anG2jL_9jjv7OXKSqD_WIK8mvM4CkrMyfkM05He-vr5O97fKtKXLGk0dm3oUtqmBf1Nphf_q1MXtxeupKYtF57LLO74n57ok_ZbexZpXySJXYpSqA9WqGXu-UGNUDzT9p_yS5truPblAsoF3OW1Q-8xuh4BeGrGSfMBiY0z942WAFL1Nc_s6yevI7RcYIiMWjjnWC9Rl98EqlkLVrD7-ZLsB1kpZSM2qsOkLCL-Hd0dh-wJUX0TSc7SnGa3pVKq_LEXhFzP9DAbvV_vzYWP-KbqbY8gAlgLP52NWfNpRF9j6tTPZjH9gIIfwIQX-asAw7h5FC-3WVBIdn5uRIuMMWDe7eQdUd1cyRWxAXrLIwp48GKqzd95gKFiokjEMAcZdWgY0GRhNfAy_g9_OCx_sRCu_ulaU3J_S0YmFxoHvJOm_b3IkiP8JTr0elu7vCENiRl6e-pdV6iBFOP7uLGCzRCGNdbdVZSsAcLhQVbXvOvcN3NqMlvlb9p2r-PiByNT_5K80INQ7fjJG6rGskbXGlPZ74kwyU2uCEmtkpya2wjZmSL5fK91wPZ6weH_400RjEYlGVCad32FwPem-jXbaKhOgPf15b_FlwvtMhd4WQlOH4nw0Mghr4dwee0k4HB1QpglF67GcQy8EH1MrZHC_1F2A2bFGk4KdLr0hZCP6zqkaOSgwt6GtsclYzUCM_ryyrR-k2f9Mygk6bpQycKYN2MBTsA1uwnYl4VFxfJpwjZvkAXA0l9O93QGAv_vhXXCXa8xsnbhkK_OnYiDq4svDEi0G00_K_Xq8u-fRWVwzh5tSduX0lKtqUxIgjdDWdAYMF7IYYGYUevNXY9chdjtFY7-1Ed_ikpYwy9bIkyNxhmZa6aWslRhl4-XbStidWSEjdk4R4zV0Gg4Wjd__h_kycZMKvfqOZyeovTPJK1mlykZcmLYgZG4bKBkPZk7BK6j8HNDRDCSu0Hink_9aG-BG7f9JArh3RA9QBkjSDY_7kduiAtLf0cN7u5ario8ND-etfEuyVx-kAKXD-Pi9eyjNzZORtuSwJTahlgTLPaekI98ppz0-0PjczMqAABwuhedJXCgHB5rmMzB-oz6-GF3FNrgSs8TzLbNDr0WmevTVcWdixLl9kY6rGe2vh3l5zUEX_KHMyupXBxgSwHat2zJPGSF_IAQJwSq4iV09wi02p1qHSfEpdg8zHR-bxYxgvYRmUDSCo6ckKtHviKJfCP3ffwOV7t_WGMcubWF9oHUX8jWiDoYmWiXqPhi3KG5s5n83ra5WNZmdTxTb3-GCWkAukHJygG7xnfkmGq4mVqxGX6QDmxn897eq_vBtnpaWHf6ewsBi0t2U4ubEtyQn-wTBqsz-qSBI0xmERHNgiEO2rtN7I466jDU78VH3E2rNiphg45q_7DdlvWXm5BzcmM3CkoiA97l0u5o_yuheVmzN10tjXdXu0v1i1ZniAKDDHOTlPUmslhW6HUe6zvN9DZB5th8d-BYruvhUdzKnq2BqyYX-XtVFYyq_Rw4r7AqvfwJw1Nq85CscZshhLKB4uXYuVzjtR4jA6OguCDv7aEDDzxwr3qWiZgDwNSUOJbCa4qTgJONFn3pzgBH9Tl1P53TnieWDNfVyqDYbkbOENZkLwV1cyTSgXEh3P0_0FibP5QiAfvf43DZ8YOZdyPl2MS-jTycSW2JOpipub86nnSR5uAjhIbAhV8xqr48N4GrI5fw0HoxtgRe1S7M_1yRwtmSMdjq-0IC6nawUdJROmgwTNZK9Jap-Hn7Aw0vjQX0ukNbPktmFYBuFmQX-JmwOHskUyxgksu-AKEU0n388Vfz50LIDRXxu17wbTLAV43CE5EkVWodSZ7hGUKATrBeUDtGikg8QkBSmL3dVraCsPdkaVm9Zz3gXe0CcLYmPPLT52T0tPGBpJBRjOWUIcIyQD8z9YAF7BcWfrSgjVtscCeubkaN0PESz4qtmJVVfGTmxyyX-whyWCZfW6tLcgybXGtiAePA9-B450P25WBGBPo5q_0OlLrOddw2j2At-Ze8cOy7x_lBJkesCmgs25fvRVFc2I1nb7PPYDeRg8ZJi6whp0ZT1n3X6LC3y1fRzT9MUYFRY-2XBeoD_SEJ_7_naArV8RPYl2AZTccUucp3hoAYAYgwLeA9QwOLa5HKhqcetkz50U7FOIQdkKW59mtk0oXrOJMsFq_N0l1ctjQwb-x8VRRrQYLUvHJnASszh_RHKaVRDRtGzFfqvo3OjOxmpCyquHdJdCKbCItGP6nGMCuh0SX2FLbyIz4mKEinylXrHOZEuAIL5-ps4lJSdWpPAzm77NXyhZ4tPczjprXWE11RmU076jFjL8ZVWwreFRF82ubU639xV1K_mquHemcVBucbUXqwfn42M4sedAk4jThCE4w5iLPnYJw7pntQj-Qp6o6ut4_aWg30TUqGjVgpqhoYXMQWhVdIndQbvPK632y-OdH53BgYFqi3pYlFxzWbKXEmeniRS59vq3rQS7663Kbjp700H6VXYRyuIu4l0bvYFdqpIyR7ljbiZ316OSSt0PuR6cKNhfh7MdeD1C47rQRQIhWSGg6lg6bSDY3zkEaSNa1J3gdSCJnEnQ6BmaZJsNoaL2_vVrj5ZuHNUzhCD2sX0koEZ9Lf-agmxdg_ARAJ7Q0kOxfGU-C9DNsqyZx3v2dCeGelboiAsjLQSF6zX4tlxjonpKuKVP0Ns5E3290tFUMND51FQaL6aVWaj7G5zkXfgc7QMvTRoVGLW--e5WFsLXUyeiS7n8AB7kY_o9nuRJUwd8ivOc8GDI7yCdAINjajSozpoGaZi58eZzJ3tgB1foFinmKpAv5K9LPCYS6BRUfaCApGq-u-gSSGzg7EbqCa1hknYhL6vztkP0beAco5EeX0HbQGEWYbbdmbMIlTYDk_FD-6r_aUIWO4eAj4YR8cT1eQa1lMocPhVHIwQqug4ArcnuJ68ymTixQi91uFqj9YCYhYeMPtWKp-haR_Ai1Vs0Eas_WKDxrwS372lw1WZQV6nIFKhtd56XXmVWHxb5waYf_oXACJAId3WAAuM_WnUvK2MalFwaHv8u-2gha6mNapkv9bBcTcN0P3wTJ1kaiQrkTQZoJSRTKp4pMx8qCbJUazTc_kHQtzVSwuGfnVSg5c-ZemWBS0AtJy29-Ok_cvYH-RXt3Pi40nuK-eknT4hQlDv02MyFhwCF9ydx80v5P1cQU0nCZ75m4OkaBmezC-nOq0ZUBDNiqOvtwSzjhKIScLXUBIQmhX7uixTwbzNjoNL6NcmRZyXWkpOUfh_BDwpWxanUSukJ98HXaMUzO8VpYh7VwOx3ZYsJaBS9B4s7-Qq9lkBdGDttLNoEs3P6NO7hgRZCtQT9kk4Q25xaZxfEk5dxNWd0kx6QEfYjCX-p7wNLePGJmyeDS44XMy_5gxgmbN67B64mn6O4raS8vyhxisqXiFSNZQq0G0yFHC7SRxFzzU0gJtV-ekUzeobtJgvYgEYfamPLUiPiHb2wq41OsQK7igw5lHufmYl6E1H_u3sB7r_a2Bcpm7Iy1wOxCCrIDk130D2MOZnG7A5Z70N4KL1DKv8DObGuYxE6t5U1XquPPuxe21PgQb87Vr0N3B41nfjZZeZVkFsYewNDdJBRt5OpoUhuup9a8aBLxa1DD9OPPYNF1Ej2erQxeaabB9lfTZHkRqL52HJife8NGhpC4YnOzBJj7wF5OHKzkBACJR3lJRfWrSpuz84BrcyCS5h_1ZP9kJ9XAVappFxQjj3VS0ItpUJKCi4yT-kMWhAYmeAweTzYQ9-guL0zpXpcG-tugyabSxJZ1klsH8TrlkbBdfCi1UVKdOtmfI0ErtdlE9Jm93UImu-CFB4q2oK91yGTYWTVHQbtMCjYjn4uohdptV4_kv6z9ezM-nMHcQITqZogI_eKzJbWpSkhgZqrmUYekFz0dj0tRJ2eoZeG9mqwIUJHjswrRw96f8nNwa-qkQ8N3bTqQwIggU-I11nWLHeACgHHFkQWao5sDgvBceuyQj2OFn7ZLamYz3EWp6jKyE4SvsSSP9NeMmn5zqINJ2VN7lZ1Y6r4rx0JhdpkF39R9V6chxxiolFoqX-QN4gJcUkdINIeN5XkCfN61VhCYLTr2FxqrCsRxC0h4vUp047in8tgbgHJ9iCwPlOnI_dDHanUsYICbeCLvTL7wEajUEJqibiMLslivgcya-gbeWObBDc-bo_1IEL-8lZ2SWkxeoI24P_hzUJaA9_YC3BakIZ9x1gFzSSh2rxee_bThnI6YVepWN-uhYY3NK2YUt-_v_lVeksSyGdMARNRrfIk14dYU1E0HRMc9Xc3b45GIDHirL6EK6X_nKvNWhAkChz7zVXidSuoKaKxiQ_5PWNFvup3qJk9WzORkzgPouXhFAnbB1BLNrXD9sAtPAb355Q-MBnEOVEgLdfg0Uak_Am6cB44xxcMuNL0XZ9qIaE2qA0ok7nGhRcjvX5KEPLez3hPJfpWMwZkkIC1u9EEq1S835EfH4gurCqZBAkioCsf2HqchQc50hBYoRk7mOAsLjiLJBmQLkEcB3QUPuAkugKxCN7wUgtlOqN8qz1E2upkwIp-4LvEJgv32HIu3t66uwX-oUzmt-7vI2sRKD-IfeRel7__-XU91b4iRxBO9iAhP8_CTGubGyYPaqRRXDhKE44fL9f7BWFc8r7z1vsoTrK2OGKmR8Op6SQDJmnW1a_9quSh0PEe8fZE_zy-Q29SUbr1Tr_0DhWUmmVUXeIKNjIkHOY6GVKPJ6Y-1-jvu6txFzFVDIpO0uklQDxWr6xyyopmAi_-FtX2TSvAZu9E4iyqbJ3CoaeUqqqZg1_ETLmNhqQAQcFSXJOk8ZeP3C_xT5s7n7YHiXHVRb0l7MOhEAD4wb-w5Ru2cQGz8VoONJGL1c8tk0yIb8vsCVl7CFK4Fp4b9nLheLh_k8KDN09oXvLh2k8x3UHGZcF-67Gv2PFDGXPHko7uaANyGipcRCTntoL5HLr0hZolWxl0U1No-PjLCDYM5Lx2tELmIJUkVe-bOCv2mYoRL4ugPOHjXNnQdWCTCTLkGwhlka9Lj3Pwe9Uh-IKJVyZV4beuORjo1sx6zGVIgtNkSIrBovugbynTS2OmsmbDHDfjT0jyZ0eTw5BoIOz5qI2ir1DxWT8talP2f0CIcm7x5v4_78bl_FRbItL4l1EpJf4t8ESTODB920ucLvDbLoce7tVC_2eSxcl9lFJsS7mmLaQDd7UIG2mploCBOoUwK_nA3lvbnJBer5WVYGu9TRaRVJ1aa5UBNW8VNe3sRRUIZoXYXFJb5xik8A0fWB_F5FizB-AfCG5CGbkB0UTctgfSKLi3vGeiukdZl_KuOoYsf1nJQeteHfw5Vs8QvCPIy8tGQjnV0RDUj0SVWFQN-VfbQg-iqUrsqsdlwFIK8YV3r0mtupA6bQqX9RQoOlMMV5VKY4BlIhWajaqtcbl-b0nWgp15W3D6j1Dy3bSjRhT2j83tPgNjOc2LIhw-Gt3Is5kl1zW6Yq9nMifr9GeCmVrLV3pseQn4eqiqOs1IPq9P7b9jYKEF81FnEEWoZm2dlHLHSgdQRaEljbl3UYf0aFShthn-8kv0Tzz2qGZsHPRjvJdD61C4POpvvjnou6kYwXc12onoHtNoMqYroJfLeCqhrxLDB9Og0p7AIvTNgW84YhB32gtJiL6_eTAIPn_V0QpGPbxoD6W8PNs1srGst6UW38Gq4NAKwHMkP7_J_c7pUs6yJZX9Ld6ylzAlWZivFaquPRAG7STpNlaVtL9U0kwBhHh_VMu2OB3bcuXHatI0yNokvWB0EXsXd9RnU6d5ZvFPQWUtMRIUlonX0Sk2UklNL9oIqQwyhHLF_s536h7lbyRE_5xHXYiQmp121KXU1ffOKBSzcVoOlZYJcvxH6mkFAyGRxfzbTBTXJ5arP3nsJPTUfDT7xPcc1bhqaRF2Vybfr7BkxXIEZhbwkcKnXtZjcmiLLAkD4tOgKS5-i21UOHqSrHTWF5q_v5P2O1wjfZIHQeJlbvZBEudVwSvOcC_ITC2jmcQhNvXnGKbkNIUh4riqx3faXkrysZ9OT61uoJ6ZR3ZuPES__qtKwbBnBBi8GdrZcMH7y4MxWAl6jyLTvUjmnaUtXXbLzF2qpnuqkQ-Hx_3-4Fj1cyPioCg1pjBlIPKKyUllPqwFCJeA27LNApHxiPjzeUfjz01y89zwTkeuc2rJOlKrfw2n9IU4ZPH_DosWCkmAOSKw1Fb2vBbx9hwOtj98LiYG0Z1jq21NIoD1vmo_xpUTl_tUdP-kIH3FL4U3ScUE8wQfbQK50RyC3BbznPIOjYCPHEzDgh7fa3sVjoB78UwJHUTreJWepr1KsTXO6PE4ASiJGY8UVFKWtDAW8RcKWVQ3hHCC9ELDFtJjTwgnuzI0aiTP6SoRzpgL7wQeTollE1hUfeoiA0lqjpoip0QHauq7KKXYIcK1wrM932Rh6JIfIGGctzwhTuIYlea1fiD66i03IoJBU33KQ3DvUeWYxeZacupv7nj33c79hd_H12G7gwzdSTMYmhUY4254ojN9Qh8e7fnDkUcltxT-yyrPcT7YH3c87meWzVnk6ttLFptRzFd3LsucwY_WGhH8uwJlk6BGBRYV094oXy6D8KEyLO7n-3JQ7omIo3eE9Zc0vKPxHBOaCPGiYfBFIgaPQHvQTD-q2qh4AdiL4KE_z9EU8GKeAyFtwpEiaDVmO21lyu8tzfctYkQmKpkvQgVNVlqkoVcetbK0j8gYSj-6vdNgwb5hPkRToYdrx6RHo-EmIuhCPR59DL8g0GzQDza79U9osb60uPh7VDWi8lQeObjG8jfqze_1X2sts2fEVjCLcxRPI2Fb5dOp2ZxRR8IW-r2paPoaAE6xxtfdCEVfievdpwBBJwktLmq5lhk5kYrLrIbSNZybk0XLM-UMsX5GBUTO7P4cUNZN_p0V1OD4yxzEbJtcIWdvqTItIE53w9Zj86537l-mjO1HYmuIE_OGY2-mVCq2q8RbM0F7ILZz3523SEogeRRazn7vbtdUF1Ra6b_kVa2W0Q42WJwwwwJWWO0Ki8sT9jllEU9avgsvzibAu4Qq1fUiLR7yfN4kADRWbgJr6lag9qkx5zR-8ODAzIJ78gXzvArQScDgU3N857CF-QncJJaBT5_DCiZDEh39bKzHOecFe9Wv_J6Fm0fy0mWbIvI-pS6AsxDW-ZRuCt-HCgY1FCKNuzKAGJeV35Pw45gCdYpv3_4Fln4q9KzJ33k77LP_TqH4rUTL2LBlvtzrgf8mCwAKlCufP6793GknxAgiJwa2EmJrchShUGHaSl2kzGfAHag1FDscmHqfUPOxfQ7u8NsESkBwhOSQHenE-cIUXCfWa1pPp_su3sNR836vaux5uUgmnAhHXjiCdhrWSRVXjdwJQlAjKCFW-_4LAkM6Ed0eiLf-ezGMQn205dJDr_SF3nXjrK4ibLjiX735rbHykTneJJ2nXn2-_vV-OYfSRIGC0cw_tCMr80qttzUMmL54qhj7trGizqLDp7W15zymDvo4qa2W3ZukdY2k2AvSXIbj8r5tr2MFa7d82uMkhm-oDrkmUsnf4iEDBkiHZJokuoYkc4Svj6TmhLRmkvfiI9wNR2oCO7DSamtmp7nGnc6rnTSjKfIW4P2k2FygOqg2JlFKZroXImbyIMfOMrExzj_mockC8qQ-xU4uPyD2PRYeGdwS7XvYgdAoi6hET-kjaImEx4AxYBw8mSBXfvdizBP-3gwBMMwEc022hIQTIvgUWnl0szIVzt-z9W93ojKzg3mLv_zUsnuF1GEuYAxDH4L0x_Hfk4eSfpHKJWANknqEkuqId9NN49Juf44cpauw0Iugh8tneU3JEH9xVkcw8rpD2cIJzrhChixS-BSfNOIdffU3ZklTOoun4ZCnqAKUInu8hFUley5P_7L4i1HerRZ2dfEobJx3AL0_r2IUOzf8TjsGS5VngozZuHdMBE7ejJ_nZe6UWjOHktugkrGNPzX-4K5GXRa1AwFS2SzpdV0eRJdBHpeEmfu7iVRy1_ZP178HSMGJcyyDmcCZ0M3EtLBnikq6O40SNg82xe2YTTRHMnsKMD7IoGhhHYW5939B_6sw8zQH7uluGLHmdZVo7PsWpZN2-IoANyWyFWgE6igr0ZmOTAp-xf6c9VN1BRdYU_oDEnlXCCTxx5jUx9XTQXSV1BgMuaZC5Yv8rxidv2VE28tFsGLr2VVUMpCA7Py4PrGXJV_gYQVygaFryGsKclh7q8B6OIPLtMOAhsL-0mnwK7F_Qp3YUnLQ-FdP12Gw9LU2cVVp-cXuEz2I1V9Nt89EF4SK7v-Tp70FxhbHab-T4YbM09D9qNsseXFlbsU0zgVTHUPcYimNlnCYbM7Dlz6zPK7FSCsK4ggK16jbt9EvJY_Co-OUpTE0cxzMBhRRXJ9iqomKhsl3Mljonot2DHf2w4tit5mHKl5j5pQ3ibaoJ8OZ09v7t6neeTrsKCLL54U_6E0qPCSx-SQn15iTUxpX8qBwBMwacNKnuOk5oAU1v-W8oyieNI5K0k7SmpL6_h9VMG3ulTCd1_ofQHcbwJ04tOlRKOeJ8y9wz_FB84Zdb6MZTkR_6Q8Gqy3XzTZ4zJ7cQxhZC60dFwNRm__mIiaYZS1g3VApFy8k7JJu2j_I_A6h3W5TbeEalYfpVt1cnP-Ayrp5aHqggE6zj3yDbDDZnlFYHXTegT6rsyVX3M7Wg5wYK9IojZwFhuscbpVOID6Xr39y4pYXd6ib6xPiAIocJ7_FqittMenoqDzFRPYVskIUeWNLNCaVvP9CEwTX_Mlarf7JACBzHVXyprA-sjmheGN5NRIkgJbWY0qS5y5yEG-MKYhx7pwcpmz7h_kVJYYMOHhezQBwVFvjDDE3lQm800VFvOFq051P0eCr5GrOPayBMEQOVDEROCvB5fgSAjs6GNPlvTsABYM-b1Agi7-R_QHeXSX6v5BcxtBPlbb0IAauwP6j4Pm3r-D3SjAF8z_m2DIVzbcgSliBbkSZDEPJI8WYqMb0cXtoAl7kQNnVsWnvrj9AWJDCRRqiP2K_1oZZcBps9MLWYO7nIOJ4uGWrLcHaJVKSl6bR8KN-G1FIL4ZEqaUc07OEfOjjvrVziJiX9PZSaGN15BnXFYy9SVc0zbZ_NsjN2aP65qH7FJnTZDz8rhcHMSazj21w3ebJFo8lI-AVDTEbkCt2f_1YIvo4foAZKzYeN0cwbW7XMK4cWW3K9b7O6fjiTa714e86h1EVk7apcyoqrAi0DNq8Co7TmHg2OwlJizw1QAIb9mUzIQuv8-SUipaXMxrblD5_EDRDuz0-tQ4kZk82ybXvYm8HQ7zBxe4261my6d4iGR_joiH4HIVz1zxmP_HR8Mowp8EcPSjRz7HUoFAEBZuLSvUzKKKgM94yZBWaY4SPXUct1eXpHFFTCoJ59ZIa5If-T56sR0c0-0Dv8Ivk2eZXuQOYFEXjmPNFAZWmY2Z-EGoCaMGuQt5l0Cw0-nnsEDevEpme_IcotIIiaTYa6Zw7UdlnK4ESoykVbnb96rghLyYdw0po_dLQpfFG4OxDs0SjdiOiOKdBVFrznLm-gGUOi7pS_tI0dev3AfIJLR0dB8_xtQtxGZ43PY9rijGe0dX6rbOJ1UfcEKU1u8b03ZYSxZjSrutHNsw9GO3yLFLoX5eQhcWc1kEkaCwOc3ERNhL-YZmUhGI68giHWfZ8CAk__rM43-Sgdvv7ALIuplpYlo8W8F-FW9fNQMramCuccZ2EWwZmcjk9OGsIMA-U6Uaex7h3-OO1BcDpSO5ivdypx5TMwOIgWDkaoksnDTa9vm6VP3_LjJ1rZ7hk0VPZDnf39FJi75H4V2EGmf-N51PRj9_wYLxbvCXQHXi3VebA50Ftg9d8MnE1Qqhmg0rBt1vM_FD10wqb6OWubh-Lv_Eb3aCki3R5BUZVckA0J20wYMg85k5Jq-6inXBYHGvmSwqqw4cKRATislKQPl2enBjcxXSw0dB42-R-xRPa3LXTc0TViC14xY-Bt_pqq0VDbTt7ykiHzflpzoHsrFsf6twnoOVeFvRx7fv6keyXgOKo91b26mnumcbIMSXczb2e2oEQyAninzg6oYKZj2Hc4CeK4wqbjgJKj6-7ctMZ4YT4tzMNWLQ-eHm-3A1enKKXk6zed_TLA4Dk2AAoibsqr6hBVlEp5MMBaQ97Ru-omjwVwqW5prVwO1_s47ZW2M98aS-WMgV7urNIXj5B-7YyvtrIuSSvlwrxqTrdE-reQfDxkbWKj5Oq8x7exZ-jFqXztrLi5wWEtacVnNMxXsI4UnNzTA5WznzZFeUrZjTbrTvdORP5ukpq11TWX1guzE4gVxqgd4GU752bcovSeOJScM8ZeGyJM8ZT3-cDiXW9osuTJ-WGz1qglYH7l-rqxvahN56dWgllJ_2gIWTv4HXS-k-ZUwUCoiH4L3AMrH2n-7S8MfRCW_qv2dUdv5hBlmpVARlRKiz9OLOPqUT7XHy8P-5F2yg7VyRRvdnADbT0jsOfKxvQ6wNqv4Rz3i9kKvrbToc1mFapyM7JghPcDb3wX7S-r-yXLgyK-hC9z1RM2N69yuGc9wVQ-slzSKGNlBVm0BwWilQWJw-g5gQwVEENYmSrNxmxt1sTIYAXybfd2xhsGh2gcWwnal7P4CgXZ0EvewzSzMXOxx0OEpCjpT--BDKXrCl2mljldxYonWXQQNDg5S2pECfgfVUOnZzKDMIMmX6rZPkWYnQ3SwjKDeAqOZehrS3-w5Zc3N7ZpJsN1ZHUQfmczMo9Twa9JiqKXDDd93zuMszG91XzzPGxWmsC2ulioXJMGkLkHg5X5XCT33nmi2A9LjHE5UQEVFBtTxxWh8f-awccjX52N1efTwwOXIGbkwGhKrsapqQ-g_rCcENdqpA0_puORhuK7pufrBErHRzrzwIef0mvkCyZMY8NuwBcc9JaFQTrWisyvJv3afTbwtqF1AiwTafssXrN993ccyFhthSjj_eL4dmosgY308kihVt74dt_Sipd3PDF9TdkpzSmgZjvEOvjQX2FzWKRrsOZotZS3ULil9vnABM6eJoWo92pzghR9C91x7AvC_0kHsxt9qy8FSTrWTjzX7p10liYifswjBsZ8IIz8Eagy_p0RidT3j9p3HEuznYnbFy5Zz76Mg8okzhr_azZB_mDTwJwjDWKmIdylRfOsC_cxeMhWywiZrL7JbR8lTO5hqDMZrOluiS1LBFiQaC1O6WBAcXx2bkxOD-249RnO4iFoQDSSI1Qb4dh6apccrxWVg9jGlWOUR9FQZX1siZ9ndVSGHYlXin3Zk0mYvGLNil15v2EaonxnPW2TDsEoH4hl012YcI14D4l7x4T38GUru4P8OsLR7l3pxjm6UJ0geBSD8yYT--sZYUx0xxKwV0T5CPWuMbjPvBKqKtLGQoH-xwetFnhKlxFlSPhheKQvdcQKWE01xzCyMeaWUFLR9yzUZ_zPt8j2axASkw4a1E9NLrekDkIDf83nLkPmuNhdLL_bpVCTOdsqQk-n49AzCTMS-4lXImJVkPRebsj9_p0dt9uvCyg60LhDXq6qHAyCLL1sW84M7-TgA6h96XUzMl7Fo7sJnjTpw72sj_Ttt5RM_H7-dxPexBH8mDFZG13R9eutJb7THh_YaUhF_U633XAZVZ6XHaW3WDE3oO34dOd507ea3sgNMBp1rEnX8F8gv56bzB4Ng5XtVPmx4GL9ui46eNjfSf-iiBhiy0-rFvvcJHErLa81a2lBfyE-q6_jMuvd83Qi7-cp8EOG3X6RcGHO1lCiRKGLBhWoEcSjWDm-cdrA9McasddCVQk9b71cAWRaKiFaCiBJphwwwFxmjtjji3h_dH775tA7clmg22oYdHDBZvkuWCqD1I0uBjv4hus0YOJM7T9xvRuWMbUjMT5E2xMrlgvVYIHc9N88fSyU4BmWOhDnxQVHA3guh_3XtKsW_ptmXtoAxs2FvSHtj6BfrK2QRS0RpcUx2-3UVCvSgJF1pjYhxgAleLijoO0qEZnpSDo-C4uxrlhEwp1XkSBaJxP15fQGjD3ODYJ8fNs07kmMfLt6rp7rjp2zYpXkL1YEK3ijj_62smry9XQw19oPrCa8dAf6zxrZlkMDHmifAOrbQGDekmniX7jGMX8xzAjfSNXts-J1a0P45JGUBxl_C-8gYK-kVv2wvGjvYHiB3etkyKiEkJHxy5jrpm1YY6dxJX_m9r_L_VQPemi2OQe7RHXZSBt8p5QdBe-SVrGHuoJHEmNvMQuoL1QycTm4XwPcLJwL0AH8kBdJn9Q9eOniQnDF3DaIJ1605diR58i1F8Qu2ctagd5NuK9imVjQhTeQ9TPQhLh4peP8NP1WB7Y2JZO205mgRIn8E3yxlhMlVqUMIyqyvkm3sQoCAq6yQo9AUXp3QZ8Vg91VWDi3t6bNjH8emGHblBvMQFkW4-a-q5TcHTZi1NpeVN3mMXvaIC-Il0iDcBsKb_qECbOvWmJNK8Lo-d1fEQuhEDsr3lzktRqTiKTxPMOnsGYalQJbLO_3BO7JcFl7cEANYafzagjkuy4zI--gTYTCA66J3dJlYdFZ0DIrbf6RgMsSQ0ud8DnQ3wKXRZcvvW25SRpZs0dECXGBFtmxPCb31C0LBpkQ0JIB5PzTmScRrWJB58rKSoa6Oxt_4RGjhtYqk_-sTN-89ZCAIxC__gnGGSyvLMFjOs56CLlwgDbskzKcBKB24OdCzu0ALHjNT1LlvRmn0WUpoBrSYV7FQtpyYGjcbb16GZyBd-THGSm8MtfBw_yJ1hm21CqQV1LLOp8UPeVx45yL-jfu9OR5fG1Sv6ufjCZDVN0ph0SSN_uMB03RUccQVEQqTViN_dNt_cGVVtHoMjgP0o1zPwP6x-I5EfU2j7atBnO7wO8mDlQ7lZA-73JgnsM6vacxRmaLxEg40J2vgb_9keDT9EyKXklaA_7S5ljGmE0Yd5AUInea-CxY9xzLrqiTEcNT2h7Jl_zXl2L70hKSpWkxN5Fn7ikElZlzOB49xmrkv2HhRoiunBuXvHXr3ZI6OZxb8NMC8gEAcyy_V476n6ST_bs0t2fbkSxKyDb2f4S8fzxn4G1Gog2VMRZxIrwctJzWVxoDT3gQVSi_3WJq3zDd5GJsP72DNVP1s5Cnhh1Clx1quXWpI6SJdvmlasRlc4nnAVwL4AmYYk6SZm22C3NRO-b-PkzQkCMckV0ySVomlMEyvRxCUExWokukO-T9zfX8H1uljjuxx_QaoIodI0KfsyN14uJ6lwm_sxqyMhLdsauN44dZ_wfvvoX7RFCqb57CbTARyiLb5SV7RWJ-sXlwmGLnDwyv1zXXuVNuQyASoNRbxSc2uTRh7-uvS0yciByvL-nvouDIakg63pgSTGoypTOJi9EsHelivu4v-ev7C1sd_csk1z2tv7Cy9EX5fGiW4gnM8JI424HkGDOu_VaHxo0LSEAbcExt8JtLiwnpuh2kgE1_yLpR4sYZ3CGxQr0zj6oQwkFd5K3Kdd5IA95v_yHjKMKknxvKCqKmbhaUHhgEmiNIUFJF4P859qMXsM4BvwDsYONCDtK_ebMIuGv06zxXr_TWXNYngL0vQxMGwIt1tFn_OrVBqhmvLWVRGjnydM4Hdn49JnXsqw12aVchJXfjERBUy7iTqnoq5PirhKreNqR2tUwET-Sz7LQ7weUU6Xh0CvjRVD5RJAL8S5Pe5dyhQRCu49_riovzgrRCgBVJlB0Yanw1ZLoDnsrPK4t46AhvGNZDpOFZHHrvY6a-SFSFCGm60yhuHLydep3pLW9OUSMlHrCsaTeOLSYd_n6tmZk_RKbsZleS944fuXUmWCzSjSZeQ11S-yqnfNwBMNhbS673E4s_FSgGO6SNoYmc5DszC78wqhtziyoOCbDj3aK-dnNPiW-jnYLpPeVIcK88daXx-0wNgc8hQMk7U4DRSgv5bfWqez3SU-8JX-bibbsBS3gFIBD7RLtNGvfyhcNsTo1rvtMyzlxirPwrwE5Zf6WvoZODvstoaJMvD2VZk9dP0OiXtR1yGS7coAVnqJahmZEg1lpx0rvxIBptezYFmjRzTE-LLDLcTchVOJABbbTF3Vz0k_rjatwiNE8-VoBaEDn1QFfn4PzrpDIe5dIrh2XQhlDw_6ikCE6eQBe4Ci2tCAZhqPA_6EQBiHnqMnqad1konm683C8n8UqN2FGzJcu8-_IH-inE1VnQzOCX6Ofbn1lO6SrkpHzK2b-Eml1L1H5nEE_4DB633ZBhmrxLebJWZ8srvu5xP26j65bfkwf6F1pDEBHFpsGIqkDthLuRefJe32YHJGvUGw9dNiU7m0qFzOneVBSDFvoVWxt9W0uf7lQ0wCx9jrXCq-mTAIE3WE3ONvMqS35Vz_RcRmEL8mjio_R3kQSByXMjziGrZsxD_9ojvVzBZBhcukAlukP6MonZzsJ_4N78fX4PWkL9YJXl_8vqLRMfOCsoFzoEk8JNeuBuojXB12AfKgqUPk72Dk4MwyKssbn_a7OGOuAd52GehuiWM2sCa69J48HDzfg7RIrezsmF_jRyedJGhkySuwYrW8Ikttv-OnRSgb8es7wmmpeGgM9eXT2db1bSATfUYLLhAYIaANHSRahD-syuwTKupMtXBLOk1hVVPcly3-EBtfJ8lnOBOoAneX_5ttygU4eRqvXUHg4-_hj-Hd3Co2HiSHg0Xtu31HhAcVVHpndlR1w_YhK5GesZRexnwxJ8gDlyKi0yd1gtscILfSi2XON8qiBH8Du6ob8kJ9caML_5vnq5DOxbjMOnH48REuhMGw3i80gqrBJ8w7HJDwNhIiXkanZaaoUjCVLEypmzzus3QtFN4wEMv2KfKkVpHUew87Q-sPdPwp0Aq3x_pzpCSbZIJRD5enR0Wah0aDGhGR45Nhe3ZYDmAXGQuKhKUGCMGj90ZCywtDb6VzMii7Imllr4LOGjRFElQEDCOi1YlS-m6zdQnLITT_2nJumDbNraGcENKHEtnUOExtMJ9ijmFuhQipZ_0JCJ5Vz7J1GY1N45NxZhJqPM9bXMfIUHXKzXmoatqsmuZJkKd65HjNsKF96lTDdkt40y-7cD1RhMv5k-RixufgSsszCLJOeiO0sYMTay_Rqcv9NAiMFwu_Cwcf51ziJjmd4VklSku2KW6Jcw3yqV5cuzAykAqx1HX7AzWoCvQMifBJTMkovBtnTpropk4OAt7YBbgdXAVVWXW371cDSnZRl9pO1QGoUynBuFC5x8l60XicWBvBaZbDpruUlyENwrRtMPWWvd4iSd98sbhPLJ372L76J7Z61kxk4_HQXeL5-XQ7M_HwdFHQW4t5tbHOb4X2j8raS5TNo0LKPFjwy5UWSKjCEEJdu6pxe3wKBR6a6a008NVCI06aLGA4lz_BH7yrc-ror3CuEbCGsmTQFTggViHmMjq8s1wyTh4RmYsKJj7JrlDjZpDUf0qUJ_Z6cFDVTwmCmMC2F7C5-V6bllJYWG7qw58dFhxU231Th28HTn-1tUmdY3wbGmtKnKIPM_2wo8ovF9ViG5LgJi2UDqQ99LaI0esUM4JU-Tx1yOE6hgvEr9zMH3AvbAOhuzK-Im7-VR4PWDHJ64Kf0XU5h516fAicgrrDnS3kn5nrGEmicdSzECu40q0oJtvCTv080eaQQElzFF21kphGLzcB9r5Bddk5vUQFk2FpaF2iDdw_1KJRvwku0EXsLC1DFEi_3vc7uPO144JqJD-Fa7YiHUxESyUfGkNBTC9i9v-ZLtY68RgR6YykvwZijjlPBTsYc8K_OshSeeqbFVc44rfMXd__B1J7ifB2TP_6bmXoW81MKDwWvxejcwsRSaP9QevFKmd8MBmbGeL3phc5BMvkVQ-fugI_dFVYr8ynttDKSWd_4exUJ0XYoPPXH_WqGpS9jwni3xE6d-K31u7CDPPVDzrzhDmVU3eUhXFnMlQxFMr52n7X8mLDIXYe9C0YbUtYB86dWv0zk-yKiU-QgOfmKmY1T4hnhC6COQGrwrWHo5PeIJVP0W_fCkIkqQ3oD7etd8WYeTnTBXuN3gD1lgNxFtTLMDbjxFQd_jvCM1HKBfBxnmN0bRLPLDc5XGRQuKg0Nd-TXzRdiMjtCcFsU6CCCZrFwr5VsDMGkQoBP0XBy_U9Q7ip7ayw32vnVGyQOzmtmPQgv6LCbm636YVBdzCiX5fM_o9oz9KYHxXQgrZ_F9coExZlESzuJCssZX47FthtjdNPLiU4iSOHYWKsB_0stNV47SDNfj1xanoxaMZHFWnLFHSqeyQJ5DtscM9uiDH4hiWL9z_uLYqwgZecGwxjqLcgvdVRfEZx66PBnbU10CNFmqcVz0QVSPYEHcC-EL3-yuuwxtNoTEvnFBqmlr3DnDYcvyyXGhUIN0VLw6HkPSX_b_LgtPRMoCohO5VRE3qKQ2mNMmi-F-ACheWOMy7FWE4xZoRRbYRYpmOckeg_x1BRFIzD01nJO_FuWUZON3RsiMccWgU65oAiekToJMjfJU00EY3BewOwiGAHijN-rOQnIdal0l_IEe1dG9zeY5_UyshjDVt7xxZTP2JT_lV6QyhOvf7QrB-qFIodIz584GcybXlh6tJQe924X7v9BBO_LnJRFoTY9n-pwMslj0nZwnewIQWj2FFYe0TfWt7BeQojyxJOj833zPq07GXe4b29isdbCXVxD36VS1AZtF9aCtEzVpbyQvkTdbqQF0e5X5Dp5AEvXairwGNVtaEviAY8C3KTSUkXpKzkm9j5UUhXPJr2yuRfQ0T6fuu9A-X8sgQIQ0TLeGx_97qVDlc787cDJsrH-0ZaxoXnwxGmjoQVjmtnUnW_gYRh0H4Goe89uPpB4zfK7b2pqPMz2F43DdXaaLWygjg74MomHd8lYAuF5SvBFUOyKZD6N2hq6fXFHY5Gf0Mwx5tYHAqeFncc2XeMJlTBvpImOM-zlj89DTiKV02_VlO9Hg2LbkG2-oezcJKZbxQTTxGbjrpGCdxxJ94pAh2tffvduhv2ZaY-kSHIS0J50Aip9vvi_3xbLPMf1FoXvkQInr6CeJMA0LzE9zTEPqJg8olSOuHY9oMQ6hq2diwB3M5l71WJGkwI55tgkXFw0RVL5INQC63FLGjWBIsWgBcrgly5xDm8ZZbnWsHW_iE-LFUrJHt9Dz3uoqy9VDOAU-UO7_5LtmHDa1TQ1q_ATNc-06aRtooW0qoChPjIPh6r72nfwCPo71d7QrQKlAu9A5IFkvdWrPpaWcPV1cW1vTdE2WVYT-YnNiOLY3qQqgOwSQef5Zu2L-Gx1BzEXYfRycTg0PQCrTWgGz37eV5kjfCi6mBvr_nX9tU_laCN2gVTZ5sDMBKWi9Vy6aDWuzXKe-Vc96I2H6fBQG4oSh2c8G8y94DkXOFx3SalW-gWd9pAmc7wX8_YCentQkJImMhr53Fpb888NGUtBhxGSJ_RsCLIzAp9sCvzzslwhydF_72YEJb2C3KWvcoEB0OYFJlF4YFrMZuHZkSa0XZrPVK9Kn3CabkgIl99bMNakH7Xzu4Ap1yAamXqC27DczgxC7OgiQ0h0G3fmdSkYfJL83D4Mcg0VcY5i3yAOScR_D7ey9P_NzwSjmS8qU4SigZ0RFyOzkHSKjZF_8c6ySwzmZ49v8L2ogsDk4QQZMo8xrNm0ImGpJT8w2D6yVwP9qTmKUntyuXEMIr5R1CFT5NOxIj9-9YvwHCBzrEKI7HBhBOyWylQiiPdbtNposC0KDqhvqxeLhsdHrep2_QgWvupelJ8kIrxIhXw1CqOAQEwhjWU9vOBiqAzh6TEKUuKoalnT-W7fDED32CX44o5qICRSHOcuLa_AEWGCZT_kR8aXVDTBj9g4K4685HFtr-i8-otYvX3yHOMj--TTTqN4nUUYQc-Rs0_rSu7hfKUwhk10SoMNjj1eFilG7_RWzQtWbfZsv2boUWYwbZHEO1Am0GPVirR1bVtkOz7VxOQrVPQajLFHfo-szIbb7T8W2ndiUD5trPPMX3RtilkMdFXLrO0RLObL72sRBzLV7KyDMhZe0Zdzl_aG3RuravKMNklmuIepAyFeqOU3nNj9c6oSq1y-OGUtzaLJFwpUZiRMRU3D0IxsNl6g4flHIwlB38gMvuMYIhqtT4pEQzaMz6JZZVtXfaQyns9awY51ly_uZWaQO-1opswylOgZujj3uKtEhb8xTqeR024YaZRMTlPP2DrTlt6p2xZ4aF4diLUheIVQLmKncXCA0s_6PSTX_I_Vnag4OHJgoxqd2u7u4VXMRxpyhqpgTfHkn_CN5w1KjLnUfx9BxjRnx1vIQIzh3Y-IWH39Qyas_e5mEt_W5jUUMLVOrrpMPpDiDSgYkbkFi8_wUI_1WlLeKPOyUTnPp1TM039WALH09ar31cw-1pkwGEoj6d8-UD33VaCsjV5fs0vYjNg3dbtvDsF46d1KIDcAZ58bD3TggeNKnxNQMOoJTUiNgsRpq3Yohi3_2H9tD4ATNhRsr_koOYfeszqWmli2SPYerDb9HHaA76ULSCAwSDH4uoS_hs5KqN8BrmgwCVfM34tfI5wKiYPZJZWeGagUaElw7y9CvVbBiUVgQyygHoI5aEGIQABngaJdCH9yxLJht6q2Pco7oH2Qot9ydhB9NqJgMPwLz_jacOhj6xkBsCu34l5uOzI9ahsEgSZWSWjJZBujlZeNxg1unMm3kO5KrmOFjUQMMIA98uwVi09XlP8S-wY29JRyyc_hh9v8_nNouuLDbRtujHkUtmRqYvCKvFjvkHBGu0_ZQ5250lfSLZjXa8G1hA4TeUXhMO6xqtuEE1hGAuAdfdts575as958U9vfB_1lg2RnUZokEp7QewFql9osLUc0_vLPxqHcb7AWdp139fQoSnOVIEvaTvGQvlZCkFg_tXJ3z_172Aj7ehs52auFcS1C3PIrlU_T-P0XaYeGI7WIN1fpB5LWTJun3yFutYpH2GWKex_gR8bNWwK2DItW1p4XeCqI6HeDNi7e3pInZgiBfO5Q_81ooRPI_r9cPRc0T094rqIkCL2m9Bnc4zYho8EP-qP7Dm816f93HTRmq8l59tI9mqkL8h2b_X1tAbYGw8SlY3qYs4OeTPxUL5FXR6-zfrb8_oKds0jVmntc2cUwBdT_hvROuHQKLonmz5UDjKXICWhV7hUP_lIn3WWY7GqBzGcdH6uovMM3DIsWSZMqyV6ImSBuGTnIHW0fHcWMlsQYPPktKNJvFjXjKkvd2IBPxgB7h2wwQ1hyt6o7cfAUEzDJQkBDhCxerTPYh9Pimdj6HkryQDuOMHk3vmAbnxKUBQ2KsSkmsoxSXYo3sxZu1O2c3elQkI6Wm2IZMv78cVF0-eIfEIGbf_aPBxOWUBRb-mJYU_27MZPro82WEtYeGGo4rJl23VMkTg3PAcHVmBrynxARy4Lp70ywIHiat8upKqeFnqzltdUMaSNHGbIxoOWWuBsN5JdvqAY8mlTXn68RHBy5p3pZ_s2YNXqPSJmcjGTSuN_cLWtKpeSz9dTCJZ7EfX9_yN-Us3Wq1CfpAqxEnp2GYTjtt1OT6TF-D3kW3NaIuji-7Tiyl7lVPdzESLasVaA7y9AYyYB5LJlecVrfexCf7909fT99scdmcqpVks39BBhf5iDWOI02GME2dt7A1Iy9BLn9Ecmtoqa2ZBkAbQkp09ZDi8740zaLauW66Qy5nCBW0S3pXpxhU9Pi5li0sVZNiex-Q5i-eiQMXZ0alW_s57easvFdy2L7xl-OwvFzVowj0mzyylvs5E0PuubK4y7hUlLlG_nPJE2ND-3fY1N1l3Kaf_FayDd03yR2e-0Hs7gRObxlzySaK0-7WYX6Wb5MuqplEnP8jO3FX1S8RECQCefMzNwAMhFIU6KN4py8p3gIJobkuY4yc_q14ks8HOXtAZsYm-sMXub_EU2kak_WjD1lTI9rE6UBlPBfwm6_87ehxmXalm5Edv0GlsJhA81gsEkYD4RS_bpmlaidb-NMjCLiGWxtwXc512dAxOjhcdo82xsyM_KjbN08Oyqp_uu1jt96SaiobJh7BRXR_OJkPj8hrDKs96umfDVRi3xc7NmX50yLMj-Ngtgj11c7sGFjtLvvirRfCptr_pgiqpAwo8xE2ka-gh4zRLNpg8TjW_MC4vb3VIzlfDlaRDrzLGYjYQ-u604PTKLl1e33rhuS_bbIM3lkuawz-skHM10ufPGQwbq306M2NOYvR5xk8ikn3hQ2DV8-75MvrDh2cCP8y-5TqzARJrGjrxIF30BinxoPfmBSqJpbvQivChVSoxZa17GtmpC5PKT4h1458EqUwWgHAZzo_5NQu4XcU-B7qL__uTkdiCMpbR6dUsnbH6RDFR3MYuAJB6k3-sI0MbrqPJKxYPtyDqMih3syBjZ5WAJnfyJcJf6yQwdXVJcIoakWylmMqz5BmaRpW0ZX9pr3TopqzqWi9MpBRcG2YLOy9-zBFXLe-Jf_RqoYehregvcg9zMT-rRSSeOepZ8CqLaZxIjf-jHrSJAV925nNV-5muoTtmNzEGgqg2_q5WDvN8_9Mc1hnXq9S6Tk6ft83U-dpSmGOg1LuSZ8XANDR-dDgcwCcNO3VZGVk79Qa91OvK1LW6qdrrfP8mwYwkmgWV8ZRvHVdijExpuR8FXjxKcf4283b4jybW6oXlr3EPPK9q4ma1pU8e3DtNKOBhW-c4N4rsnlYeOr5pl9UEPfnFf17C4Msh_K3apAgw6R5mtZSVIaytqUf8a8ctN2YO2LO5F2OC8J5T3Yj3WQwv0EMF1e7-xTUCK4ckbsvL7rf4ZPbKx5vUQn42Gb2NQh1QEOcOvu0BhjOVzwyODE2zwhXhNV-hchbup77xVu7OrDg-qlfDAaDvU2ujuxGjTDoKGbYfuR7g4BMEM8AyaW-xy1YeJpoA4f68rT85slmQLsCSudEGWhjHMp0Hmw6-T0b-JgWHcAMI-ps9Cr7vtyLK4BJQbhUz-TtjD72hz645WQrV7PNgIMzrdKZShgKOCdkhN7uA62GENBTYnDh7J1oklk7ZnfrnTzlMtXBEGp5T_JovaIejDKUMJkTbeTg5zEP5junWbOyrVH43ClOKRImHhFw5i0MTVDPcUBpgq_o719BPtR66tE_FigLqN0OQealMvTgjI9WgjuCe6ib0gj4JiN4GY15fqKE68bKvzMsTUSXyaCLkWLcpOSjl-pQ6hTJTIZPvrpqijiLFDmuplGT0CSRdUt9kJBpxg0g4D1PLslosomfuAIxapR7R7MZCLWQMPCBH5yzcNhf4ah-WX98EWAF9fbS2dAVKGtdIyfscvqCFp0B1eoFjVyX-8bIznceu2vSSV8XT4Vw6rTaKKUZLVOdbcxD8CH2zv7BQjlX-geWalJf0J9HYVdg_WVWL52dVeTAFlN7LJYCRkNPWtnXJVvvW9-bNEIyYL6NlBWi1IHuicfV7xciplZs3-CY2AYPfatvjO6CQ071MsK-ahOA8iXyfcf1-zG7WM02YvXzqDfS3XYSUncr8Pon_6ts94Z1Cu0Dp8iEnvuE3mC59cKemsblo9xiqwIoyYEitKKBpTKeoP3pwJ5IagrMrUi1_SgWyAysUlRvO7HpyTROh-lKl508Nep9YQjBDR7xJ1VZHu5hdhhsLXYn2NMyw1bn8Bxxk_MQgLuIsVddWUKw8oFDB02H3Jp03ft_vD-hodNIs6ceyp1DDS0F-mri_oDgjGHpb1Ww6mYiE46usgDZKKTp00b_B10gZ-531VUPbepIX6CC40vgdDzQSFZfs8XEMk-xoiG4F2Ls27s3UJjlRChZko7fqkavs3qiCfyzv0zlwqqzEeWfw4Z4RXf2SmPw3g_FdL15Y4w7jKOGe_YXMzbGcBScYvzTsDMdqJ1yLKJUTB3SJeVNfU4qYqtj_QbJoDljVOmzNn8WlPWJbf3uwdAKG4jZ7emVmKlIKIp7FU0axb8HKTuMW1zUyllAPMPk0JKKpkGroffpR4VbZ5TcNzuTMs1sZbVNva2QRd_4aq_gMhBS-jkXiTjWWjjW_Y4I07cXMK83s1B5nwaKs41YWAGKzpmgHERDW9F_zgedGJThX6YVoX-m1ftfiMdaRYYSmDUhaEgW1Q0FnjDKBMXRJ28DgD2BHko5I2D2THh-EEAQVJAVEph8dfEzuFjvtsd0PU1H7EXlD2HvyWU1zD1kEzqpx-Nv8rnnBDB_gamLPT98DnI3FyK_0CdzTUGz4N2lUC5dP_gsz0Mr-XewW4_BolMEHuYfi5ebMKI2E-NQffkw2fXZhpjxrGFJwq2bqQ2QJjNYJAnDqUZamyCl2tVg__tsxTGJWCbFXBq5-Bl0dejpnO6XFRLWBPPuemej8zFdbKa6XiFM3_CL2LAiyke6fSlJ2uI-1-X65FCoN8D_FXCVXqe7swQL1Io739uQqZxvaLSf1Uf354aqxpnEMXtMu2Dc4fAywbwYIZeckKHnxeWMeiY6n3jK0IAt6pBbpg58gR2R86VFbMiRaifVMlJPQLh15Sp7JVq0qHs4UebU69nkXg7SjKo4jydNPGnvKacvFqhWyt271cF7AvGryxc9fmcJrT8gEQEnZvh1n0qcEY0uggSedLZcpyCcYLyrljga6TPm5W-hVaWtwXByHFQ0YPFnbtcUW6cYLq6hDZHMssVtjUEHeQOq7w_wDwXhVrclXuiJiuId-o7QoqydwIcbAhACW7G6EpqqK-9Pld0VWGNMGJqH5Q6xy-kWGKQT_v6R0dw_qVPprGdFiKXf5WnKood6us_yKnWo58PLBao2fsG2_j8dtUCEc45BKqp9-zZeZPQW9Cr98VEr4a14KtCZuSH9Ubli3aqapPaXkV6N5zZzEV9c49tO7LAzQYog_Hq2aK3bt2h9ZlEKKAPvOuvRfaypRWxj3_lZvV6nv9jyNJINfZYnfXjHUz-UOXI-v0JtIYQV6oVAFnUkzdnrdkJMjim9JRibSPA0Dt9gGO9TonZAbUJuWxicktSkqmcGlUTu3fAF9BXlz1A7U8jSt3GzdJ8EaAjbS2Gk4hSzr_zAoMAfbWHAscK8jtzQcoUZmXIKoY9tksBKif1QUNaGDW_icxsIjBUzu5X75NZirDEo5QZy2aCS44cgo7TWtz7l-LaJW8THOGcw_OJ2zI2Q_QybYyDfElcI41nzEX14CSR15APvoTxq7V8C1uwDAef0-V9bpp0D2ZAuHlxfCmwDGlj_8QGmM54e6S_CifkI032-IWnEdnk8tpTbpMkqDuTuNvgmhv1xy58Cs_TiQ6g24VjphQUTkG4YU6QjE0YHnG5Kpg2ptxvsC37oHKiUo0R1l5uDfdbKcQAB6z7lBU7DFYAZDRBt1maB-GWXte_JE6qYA90Ri2SlRvO4WUGVSCmK0DFm6Q2uIdWKH2bXrheMo3puPyt3bppe4kFjBqFvkpVS6tOXftgF4s4sku43Zx5E1yBGSs2Rfy0YriveEYSNQeU7bhH06_WIpeo5-LdgUvXSbiQDLYcqpbzhHAycT4D1R0sgEZQGrJCwRdqIFMkRo0rHfuRR_AX8ASFc-3Zw3Pq-cq7GCSTeZ0Qt22VKoEjqwvLOChSr1KHrjE5mzg9mLeXgBIv_5ZqU-OoqPTRsO_IxtNrajvb5nJ5MwPb9vXVzHfKEzFnC3AQmVTiC8PaAQZ5tIV79CU9QVXPNzdlv_m5v0JPPPMq5udITQXqDICafM_IzL7ljzTFOnu73S0zFDqltQCXVMxqXHwS0RUGRogLROekNk70S-sBCWqOK2tHUDPOr1vdaFjlXdwpX0UxwXHbAIuGIOgKwMFRF1uU9e2_VHTVXSnFHymeo62zz-8SPA6RULzEEVVj8kG_umC5wgycp0O0MauV7fuN_y9n38Df1hCOE_nnC8OIoSuty43nrsBZ7A75U_M_k7aVM43igvy9g2rgeekTs218wjW8nJVFj8HKYucY0v4bZTZ_LTnRdiyxTq6JJP7pvlXKSbXugZtabJGBt8bbHHdV6GTe1cX9FNC1BeIhn8MA7a1YhWuS0U9aEse8USEBvcyKOVh_31Btq2dAZYQiYx1dxWZNbjC1IftWgCQy5yDwYW06pWbccfcZyKSuE6vR1-dfdyTEHfKMAUxBxBBoM13RBjj69ykyAR59sFnRRLPb5SCa3qvXJSIoFlGi4W1H6ylafukCj2NYLWFAI6ZvwW17uUeh3Imb_zpMmVP0fH3HicG7uHWrADJalEktEGlFnshsUud0Xk-3psdtZdxCCzqDOwklxHtcl4FsuBfl9uLd9zoBAEb4wjsBqFsNXlRbiT0mfUtmbwTssF73qGLrqqlbFhhqAORoXC2-z90E7A6Siu1mPyBLbEECxi368dCCX52WiFBBoPjS3VPw7I8YnixQYKzQSKrPG8yZX5yZJrpW_wjZxx31DIpzKM3PyTzVsSidXoe7feYDCEKIGSv3rZWvB7nnD-HgGOaHBkaGNcrHgwY6TSB2ZZzDvLTKsN75UD8BVePYVBvKg-VB58PoXeLpnY7pGGHD_HQ4dEeAliMXRhM00hgAfsuWxGNBxZ8teNdxtaJYJV34bQoxfVwvWJGW8oWV6UaCb2_GAUVeM31NuqZ-PyS2J8dSLWBfc4AUKi4yOWdfAq8kzs-bN4HcZdlZSeuP5_WRjLc82GH66y04Y1RQixgktIYOT2xUziGx0ebdNABQTyaI9xGaQx87MDdG-yuaD8gH5B_wDe-VTxVfMkvQYFtsQfDMLIuyRZXFY4NYXvlHXbcs-vd-ojQety6iPIubF1nBS3Zch4PqT2T5v6JzE67drAjLaT8TbBSJsd6kUebQrLnvhlgJjy5yLpUVQ8eslnORo6SOZJxjIM2d_jux4UJbeJ3fvDiwXeblxgKxZ0t590mAvjUtzLg0b_qQlMLJscK11Gh2smx-gjot9zWuWm80wyWs13hbBCF-ChK5nmD0riMPCi2c1kuEUs6UPuT6sUKGldn3DvUn7zBZFRuzT_0ROl5fuldSxk3E5LQJJ8-u4H6R4d5LAtukWhCcL2LOsIf-6_NBVEymvlPyXngWafGhkMkgiw0oIHrh8U9B-jVSpeCspzSiFXDhmlThD-5yN4VQMZA1cDGmfvMf0fVfAsJxeLMbzpNBDlxLWMc-bBcCorQmZlJfIadUNZ8E0uLgA4Je8clniNyrAdGXYj-CRHw6o-J3Q7NXFbRsHRzeiZmsE0AN_E80qPi-lzNZ3JKHiHmj-BALKhmPXQkAC5MX1UeEyl-CTUeDN--tNmj8kwExmBz0dYASo4GrYUON7gRiuTrSzavzJNTvloospM_qSP6fMO5MZ1RJHo3XU-jajnz6On00g2dyItEpwbn2s0VIhhaYV0Z7vmT8Nr-JXknJZ32ERHKmxVH3noYRg4OQb_k-cgA79-7CxCroHzrVrzul3QR1Y9ys9IKp1PLcMXNA8hHGKrXCFxpKxN_vPNPrRTc2f2hW3XuvCW8R3zUMUq6cJZPllUoxcBUp-8Dl-lIoXuYViKAJ3PiUZuHGsx3fR84z5llfr9Ur0BDLBmZ-NygzqrH4TGg3ZPRSJjtsZUlt1mahbIIlJkVbZlOrXG3a-XhC-Y4EvnjRqUneDUCPfgCGoJyInFxOY1GqSFyKUjkmnP6aez1CNDLI_5swRGgOYNz7PlnpGpWuhIQhxxWB7U4uVAGe4as4UX1TVIC6EKLBQbic4t1X6J_FN-awS8XLkipIvtq1r_IZlFLrbMfBKDEUuyjIntRn3Mf9xKNmwuhyJ_RhnSq96rUA1W44VnlZ1cJepBkfKTm_YCUo1U653qOoPaslisUGn4TiqVMztxGBdNn6nyShGpsRlVXs0tJolOuHrwnH8DatXCVrkZjxD0vUrPle6kIS3vOFdv_ZHD5RJVvusLvgsVwE6pUvb6OOvUByZw7fz8vZQ61xcuYHbMO6cANpBxEiAcGVV0fGevCOZBVPnEcE1s5mGTXkkEO5fiCJWvNFlYAQtlkbMkhFm4CLW7oJVjnj2pahJLlM8lJAdR4WU0W-QDwysNahrRWrMfdbgucNnoQHVeryDAktCMGmUcIo4wZJjEMgNP6TYgYJu5watL4ewTpHjUpgf1Rah8Jha-_5oP1oqKioJFcKXCOj0YyHrEyl1vUGk4cQkQxn54j3DMxqhzoDDftXtsqIXwYWhLj7IYH0utbsGuKDcwzc__7hOEnleGUas4VJYoi0lRPCl1fUP-A7bRsBcTKXViKNh5-FDMYP0lLJC8baykow70c_DxWL6qrfZDqKraE_byo5CkvxMIMqR_r0Nlz2MuE3rGc0v0Jp9HR5TAJNCf-92Klep64yxX_Y1NjGApQCaV_ZdgNNLGvv-qk3KH12FnKYwyESpG42Eaej7Eqf43aBvGRuPmQlQQrpLLzDYNyP4Q7UjrSkzcUibkb4jAvrI8-7EBDGTDh-4WCyB4_EHwyXK2IZZWVY79WeJTeLB9otczg-Is8CLzZrNTvn81Cfp2B3eiPqWVWs4oSO-KeSVE6uq0i2kQyoCI4B9_trGGGJmdeHTaxZNjWz_VHF7et15rT5K8YaE-n7IziTulqNP55eXvE6Fj9t-s0xpq7O4y3hSpOtkFppGTGnS9AHGR3gLvLEjdB64D8EZlQux3ddoKqHZ-jzUWY2Np0eCxs5VakMNxSwimXM3-h-yYHCYwd-TOyG6oXSO3XCVKvnm7ovXBISem2uAghNvUmLuO_H-oqyAo4VyKiI6kOb_SmDXAzkzLk-LJmNI4pCRx5k_dooPX0NYkxBslg9axVq_QhwkPfK45nt0QnIzFKvdfaUe8ecc2QXegrh7v2DMcYRujTLT5VKsOhceiEHneqEErxqn0AvmyeyckJZ6ovAJnJgNR0ijQIAu7bcGEgoYEH4bhS8f0aVv9idH1Ci2f1jBDISOnQKdE5V816NHK2lYD5vwEKUt3nYDywCFdjTfSR-5wrZMFzH4vsGn0CbQUewaG9HXs7HLSvWb494YuA1iZNny-cPVLxTtQTC9StTNIu-Wcy96hhX_ajRp5yIGARzC4j-Ki7iaFgqbaWvBFMBLN-xQ6Eq6E2km2FuWS0LcbmnlvujLDiAYrwsxTPR6Lh-VDRqGQqmxhk_uYZSUQ_CBZWVtPQTttQgUJ_VsznpDw1n9f9VCKn7_47SGl4h9suxsLhCHfklTiOAoNj_gk_ZN-d52cMWB1HGnCXKIu14aCsQLhpIKcM9Ee8C5iLswdk95Ik2TrL6p_jwVzHjAWWgRprgYNFI26siwvIkAHq7qtzjeV_xci2owJ76psoJMbC7QW7-RZflcF7wCR7UQ7azE0du-cJ6XrWOlJhNgnGQhwyJOsWkdb3CeSzMIsjYsvE9ZRZcrdUy86Hz3Tu3W2zLTRa2vd_malkdANWucxv1yeI-3XdsYxIzEHe_m5_FQJj9EUi2lFyLcDZN2eZgbdB5_zbZeAGwATZnu8-7C6girpdrQY45LIUUybH9npcDQKfbRnNAXSAFpCIeSc4sDg_wtZsfEqyGq8YSp50e2qAGN0X-jOcVvOJPG3WHVuM3kY0bn1E7dxZAUie2kJLGxSEzTC1dpIqzC30lc-MKSRK66Se9uZEXyTxUVsGj6QW-XAUnof2utm92zibWHyAb6fi3ZK0rEl6KifkN5XkZAxjHcC2rSsouR5a2Zwwhk77SstqJE-N3GKFXM1IShgcAuHsgGE9NrHQ2RTGRpTh7ABTHK6ThUIinh0e8qN0KRx7fSSzgjh77LU5t05iBcYkxPc3dgGWA6UfiedD7BUy7lRi-xMc4FLakJ9LGP_EaWwjd3SF77qkvqzjXLPymRKe09LyBornpl6pZf6FUBppyd9oxnQYkYPoNfPnAS9-65-h5EJubT89Cv7PPGGauZXRxazvCKPbpB2SNh7fZO9rxAvwlEgJVrRgosEkl5OZSiiX5Km1g28o2_lsvHFFGsEn_0RhSYLj8nZxNISprRGv6vP7kOaEUZlvJqZr-eY5elWw1hL_kTCJct-jkWJwGkqNM-a6QaGBb-qRk1lBfNpumHAFfv8-s5IZsJGAVKcuvlVYAwhs-P6cpjK_unp7UKS74xVPJDTKkb6XWYeQ2JNTrUIC4T2geBhYppC43miHqOAO7UCrtTgkEi6tkD1SiPh_rbcZzBu1qod6tr6fchpQrIt9-NV9s2ZSm0cvLkNEBfSnt_8PFbAxvgcEQcpEHxv6U0ay8DBVK-WoxauDFajj4vzF18I2e0CwqHXBL8z8SW7UtLx_i_xrV81snHk-BnQXPiu3k66J_CVY1TrU1KgNGBUndbXa2qPvKxRuGPK32jhf18hYz6Dfk4H6DJ5dNQXFHV1jeNDIujnCBam4DFTaiTrcHykiGSnTm1RYtxBfjkUhAtjG_tlrMk9yLPnsBagq_lw_F2jfR0nE94HYXws_wBXAHGCD8JLXYuezz-5cQYjdriUAUxJpH7oAhGdMJdHHnY19tuIfKSdgeZtbE4G9eKr7iTX_sO3HHgJqyH9o6coIWsE6r6B6tw9mN6E5oLkxoq3kni1nojq-p1ErMF-VHEBzH61s5ci7YX_vix5Usdjgnaz-GRraAUZiiuql17a6wc-KWutsQrC54dBbB8BpQpH2uaOPp1PnyMv1mhhPT4xKRvJN2UxRXXZ5p_KMDQ_92acm0fBq0_4UrvFCPRhJfCHv1aR4qOqCOdvilJG4vVJGe0D8NJL71lqPBCQDsSU5HYWNsxxemY3Yt-PGGzrza-upBz7p8XWqZMM2CC20qrmHt5oara_COUboMnRS6m0MN8u9BFeAoGYXggahDc11PdmHmPfiyodef2mR5OXj3eZI52n1iOSo3TL6nD8eBQY-NNFK4uMuCd_axi-m5NRoswXnADmn7mSNN4eOIHvVmVjB9sGkuvmAEWNANzEI3kA7qlRzlIT4LsUKQCCI9KD1n6mejy5p6Nblfck-MWZqwnDbFSV6hiHteO0w1MCMcCxCbAkBvfl8wGWL2DywvT1qYxL-G-ecdeDl_HDSl5jPTjdMj1nq_GZWXmoz6QMvD63KC66J14JGK8vapxBbcQ1R5TDN6oXkQUaKXPR2dHbo8gJmc5CLdvEN9H3PC-cdDQ5Q7hHgdC4CuQI7YYawpD5jC3aA9aALjE3PCRHKb9Lffs1yqHZIopxFKpPZ-UKezq2Ot0lJLCATvr3pQvHf8VuVIvhTYEeXivNpkHVtEMxxVMnKcRPQfbxcuFgcKMApoE8eeZXDG6la6tavOOauk65-QZA15lMMv2kbQG6l0QzfwE2WghMpqae8n-iZSFa64ybZe9dFpFcMzPI14YPusNoZ0zYqeA_T9e5XjPZgDdPtfkIOaQlx8c2MRH7lG3E_DtpsPQdgNreglmTgitLo_qA5UgtJ7ndPtC_HMHjM1dGKfPFT1xzX07PnPNm90-_9Yeu77TnekodU8C3_23qKzbdWn2JsqDad9k_XHGvqisImEL_E99_yBVLpQA-1F61UXTRLfYQ3VB-FvuTFQQN4gYyhIXyPe2ISI1bwwXdCQkqiM79ZBJ15Ymo3p8HjN8JaH0svXaZEyTO0Af1sjQqCc_yGpmg5xE_pp9BZdn1mMSP36uFX7iR19CMudU9oaWjwWOpMvxDkjsJLjRcQEDRZkLJKQ_W39ic0TjPhQ0v3LAFN_GLo3UQWHU4_8V7XX97vSQ7MdiWADMObjyDSb31sc8UPvfrf49d5QJoq5Dwf7d_ZRCBMmCWke-OYf1p6Owuwtu_FBjZ5D6qiOP_p5EaAA0IHlUPPZmnYBbN3LLRlaYsjCxNrSZiySJgIZHJHoI0TmrevDdNchsRRbBXEmSL8Fq88mygIrD6zJ7AVtFiGtXB9vjQ26p11GeCpwAEd3CeHgt1hDdKMUln-DaHcPPv8qmjpvb7e--hWTj7iNGL6fsOm-FR4LMgR7EjAnSKl9giln2oj87Xbsm_yJ9anul96AUOjjG9fC1cqSXB5ydBHDEnDm58YVmk_xHnDzyahJUTjmYkuh3AVdVcGwdvyvoUwHyOXgCRPvYJzweKqDTzrHHkDuYL6GGy5wPqgf9ZG--Ei__535UD7w1wErHA8qQNEtTGgAfYh2rNok33-6eLIMvIb62K9IB-8UbyeEuKhmftUzzAYoTsogRAKRV0SGJDi7FSa8OYowrxfimvnT1_qXhNZ6thSlIhVDU5BHtO06eJXzhlG8qNVlhIl_2RwRqyZivmS9g016GJ_bDmobERT0CZT_FNY0fJBfgsS6ctF26TTplUl3fUrP98WteyTqNyN_2jvKgPnZ7vaZRfMDa15lAbq14kUSBv7pKUZW-I2bRSNajJqKe8_pWx-FU5kVYn-ScQjyM8osjQXX9TeGB0jjrZxLeOCC5J5mvGQXgBGhyqEmquu2NwWpFlvknMYCryOPRLJpbDrd8AsX6UEUYU_wFQ6qL9ktIIc8dAOPT31RojXZQwdC-tUJaWlQo0GIMDoDyE1qhrscghk2bFl4bSw4odABXgL8j6-ydHgaCfprmCxwldMcitbx0TUqnvwKo0PdfoJ8gqNYGTipC7KclZpCNrwFdYmTFerGa5_hXrcZcP43RaIWJK4sK7C1VML4w8-kGNpZX3NnXmFWMeK2wrXWTXnDLahkTH_GbpLqHomsikVpQyYvw4yJmKeOaogqMC8yJ9O-D4ywfBWEHyJ7OLGxYOvlX7bY25tP1NJptaHB6XuH7q4Txl3AhKY_ZIz2Osx5uWzJf8UebLTEfWRJO0RLPecIGTk4roZvJ6KVZUMCPuveNheMlxG0LGGHestjVc7COIPw-P5ZEx3EQJc04OAtSJ527VwLJIhVvI6SX1l8xr2COxomCSekwWr7IzvBhKEYE3HOLCAOPA7L9BHAG8PBXLdSrIrzRSDMljfDFbnFNECxgJMDbLnkikXuFcEIZyg_0P5lVwBtdlwcUP4TFS8LpL5hoR-G1M9jrSvbV8BC82rtE-n3M1DiWVZ2TcvA0D2mruz99us-whvFQAfwTEtI7qt96oO1Tt1Jotq1s_eyUEERBTGjCPc_N2xe0IGKWQt4G9K1QtS9wd6klVl_Ri_ElEYF_EZTNYPIBjRPktX_Ruarud6d5DWJEQYmbAd-ZEXGDZRK32rZbZEHB6ND5tlFQAVf2qyozuJl0RupAUxGRg2QUnS7nmpd0sAjdHWNsvxdTqyTnDRl2HQvbh_IJYLelQY5-b1ZXGNbk0cNryFx_eas9C10u67MTVXcErwDPwCAEeFU3h8XImZAmUZRMCBrMsxV9p50vM9v11g8z0tuT8jKNjgz9aNCYg-mI7Fra6BjEzx47abYCRsTt_449ASYqU3LhKxoj6vb5hCVm-pIJLrtmDtLuhE7u08VgO0ZKi1QL3qu0kzxk3LD0APSPWjEHdvKEdKvspSEmtRjXaxv5fOYdJmZDr1Pj6utkAGPEetH8Cm3rq6jrB4X5nHfEDk3vQzh0tmljAWsdRFqT0JID4Rc0vPIb0JUXtFTRDmi_9BerZy04IE1_PEWmccSnBVQrUoAq9ro4baL3bR8TP1on3DPgop4cIsR-pZSOEhu8j_IbmBfWsx17vS2R-ZmWLKtNeqa1bLa_OJe-NoJEuK9aL1G5_FBBbQbvGsrgpt-LLN-y4KDm-AJYCCjF_XPS3wklOIc7zSxMa0hcTrfHlWv0n5Q0wO3Sqe7887RtAwrul_oBqo08VSbryfDqTKvlO2BzyxVncqbIL8ueOZ3-b6CTx_JSNx_ZG13N2BJPWOoLIk0RSgBVs_Xzz3f8baNH0YZGpg7EsLlQ2tlVaitvPiUlzXaiRxdY58k6D6baueHVjDHIHw_lfWIGK3e71JaxbNCoaPYhnMIgw2nMa28M6_Da7TgEt-bGLeCjBdWIlNJQ5dQ5dB8bytpB_-4TDRa4Ta76L3fSiuTgDB6lGVHCisLXOK7pnRALRFdGy654FtxCmISkN8pLIJ3-l6C_RP65yqxn7yBQl3pMtBYHw8m_p8woZpWxyys-23eBYxvWPXmmvgBVvHsy7Jat5tv_zDJDVRZbNIzi-eKCZbCPttkYKKafAridDlTtuM-aTRvm3DV0Ooj6xOL01a0JVppCsrc06-GEpBZFSAR1h0FImdv60zYihm_0YK9cqQaaLF22D7ici0GylTe-FwaxbRbGPeRjd2yiqOKRcTPvRy35SPrN25VbX2mPZRmrO8j2dXHIbvhQC9FYaZhJJFOnV1W5MADN2iYJLWKKSfsU1knQq-uYLQ9GQ5Jm6J1TXWAQMpuUccifNTVqS1F6SXAeiVS-va9FpOeGCpjwP1LTTOHmW5JfMFLQPqnUaB-SQiSeBszTR5MSaZ6Y9ZnaWx9AwygGeBVf3wCwDIDdUQIMg5wPpNmuSgRGDW97aRF5N1pC_lEkqDJQafCt_YNSlKPELkR95d5esTX3yIvrcxJH5nXPy2p4PgRrciZovPGKxLCdOElnXQrwFIL6QFTs7N8zoqUWyRwd4D8XAGoGkgQ48RXw9-3msCgkRxEl_9oTEg35gkFmh1gYs7b2MPRYQUvcKM3tQ_0CpcF5aGwMYxmkK6em03swUqnw_4O0yyd0k57rYk8n8l_c7cfz4iwT51CT0Kzlb3bAGtOPNTWCjdZ99qHoY4ITP6_QtCSjMvukfGMN8ENKjlY62UB2BAI8nVCSvQrrquX6G74AMTlqYN2iEHv5GZCcLyNiBjxAN8JfAummENlfX7WMQveRvKXF6IyQR65IcgaXEneSIfZlR5K0RoLIMyBlaypYgEfSIOh6Qr7835MUYtrYwj9HN8h5kCrhjQmaZSK_uVzVTTcu42ncH-MscoFllsAe22R2tEJhbVcKLbeI6y8F-NRZ4YNdSdm-UwfagCZZfjdqDnkljMCv3iRG8ql5zVs-6qiVTwuf_pEE-5k9bcr-SLBBj0LWID-nQMA-JalDUGvUfIdzAvOyDhjNIAgBpRuI4gPnPYG0YUdGeu9kO4k_357qBrnqHWmcYQoX2mxcgAy-SlsbBzIkIBDOmbhSia-aMVDvRGg3QJODB3i_jxkotImvjgM18XJR-zhxGnb_ITqaxmUxC3ZO_Fqka4T8bT9CPPtXKjvkMoBWsF8JSiPc72BiaLtJHJvYkWfvDsNjQSG01CUpVxLhPDhry-V0JfKuB1l4n70cXKhBXTz_Qkuon1EnhRxPtjb5EN9xv5xjNNoivgbrdnlycSj2ri14PU3yuq5cyW73NGHSCTO9VtHMjOXOJML_qoFRl1rkRWUbQqGvcWk6d-esj-XZWk25ZDLnOprKYieTBSqfiKHTDrhX3QUYnHaaHO24IrhLLeMqwmeSPmd-DhAWqT_5ZRCsvXqZjABhZ1YgJwvG2-PZLAKEWwTIQ6zlQimrzEZIyJcLqU0-qrMnpxCk8Pwy8FBTfnVJ5PfiWYT5i9EOmWq61s9OpJfhhHD_9zmggmQZDJO2GsWos1qXlYwsQCZs1ZR9sGl48lNEUtNp3XfEUKqSi3kyiza38Fi96iznIJKUCs-wJjT1HHd5kUwjeCO_A7cWOeCv8bdrpvhZ5cGjkrz0EEfcmUhIJei0Q3sfGZcq0CJ5wOuYL3PmKi3eok5_wsbQFuOupnXkLMd4TV9vL1oeWPEAOPnudZY7fmNtptxVdh5-Cp-ov_t1x3xwgmEob6_p6r0E6S7qw4QoaCcB3Cyx-yd-9kIN3iJh7ek21QNQamvAGHie0QYapms2PvYx-GtjeF1eup063WGbLEDbRhLHm8LpBf74wquJGuUDoqpWvwdQ7RKv89jhrrB3tfrjn9xS1BVKN8lxm8ZIkbufhCTIE41PLd-G3gvDEesD31TgbKJsZVFn6b7t9Zi57d_-Txa2_ykNt0KLAKXCDpix97zme8NasW4flX-i-Xeyj8Dkm4onx19PqCFyC0HHMJl2HhRnrbDU1fbh8mNQ1SqH-TeIf-e0XU7Pi3Qb8oEiK8RXzEgQ4iSgiuaY8QAoROXcYhrTCtvcMEfdOcHyK_aQYNznQ4leJYvcQiala1SnJLOQJkh8O8EUEGbW0SXNQPAqIRCvo0hivha7j0Szh_-ZZrMQzkhwj4f0yled7izAYQD8aT06klIYYPydso5qoVlJ9utK6_uLDqT4iD_PONeAan2r74NVWEgKWZG2Rc2X7NmBiz8ZQdInMjwwz5FuMKqhlTlCX9pNinra8a_00V-CVKW2kxiv-sG8HZRQGoBIRTvfG3ez6M38ttY9lod173fRrTZaTz0m64eXDp6w19bbeQbGdDbvMKefcAxfHkIm5RIDdaAuzdDZTdyCBdw5xCqbqL4VtEWcHTem2uoiv1BWz9dG3Y-LydRlNjWRqoLUIu8-VZHv5ipdtHL9e2O4vorBQuGwm2PPwbbu_fW8Rz3hTXFs4A4T0TKtKr9qf1E_DxQvRsM9IDumFppvN4ppbwMWy7rJbUSXTmTbCAbx-thhGmKUMIWUPbgSzIT9x6uU4NcVSyrVzF6yWXGrGIMj5RvLjxDyWvjtnp_biYv4aV1g9krJHBw2A3OSIr2b88uIdmf2k9NhGxEIaDejtZJxUXiOOGLwRzlmlTd9j8kbSIZ-DWBKwMFNjJ5uw7cThFah4xl9rIaJa7l03pEhKdfrsS7uGoL4VYv_K9CnF6Bxj3y_a3p_Y673YqdTvDg8f3PV54oy39i3PHP9vhOOFcjw3Hyv2NM5Kv_t6nMTJu2slhCyG1ut-PPuoqKyvCHpakIWkt6SL-vAU3G-jek0hSe4OZp5AkQDtkZfqxB2H4dt4fl3ga_q2IDVtIccBh6yRuVLdJLvqkxDvfmYAv0szV_o4Rr9zeX3VMkgh_PmFoZXmqtPs65E6c4nSeDKL_lscKNu00613O-ptH90Vemr4CqANM98O5QvSVSftQ9HBJv6ZsJE7gWcA8RPaqOxf00bPjZpkIaxf22tG44AUudF6yhitJsJ0XAOcz1aNK00KGACgy-EhjZkhr6EZu4PkCaZ3jNmbzbQ3GKLV7Aqir-QlAqII5WrFsADWIUg-kPp1reRGYXaISr7_EEJCIz5V1PIIybaROfFLRE4agsskeWvfaJ81ZcLREwD_E-aVtvo4jKVnVUocny_ALz1h92KQGJPlpF7SUimFxKvmr6JhVZVtkpYqc7mPjf3_X5Fc1IBMf1GXiQDQFKvekWcuqF1TeFbKtGuM4GrIL0-qcFJLl8-tDRjoq2NFdcVjHKq3zDotQmkIqB0bdniMFZaEqYQpqcbwtLgdKhPgSWoY2P8WGdgEtp6NAwuy5nTtG2aAU9nW5CCmE3pu6_tI6TC926-tsS9E8Z2MSru0RkayqVztFs_Yg9pivrN2bpd46om3UBQsGHwu91WhsqGHTaIqua-n4uDRNCNcIQo2UW2SYBIlTu8nr5OF57WRMnAk1F6zbKa4ciuBer_LGpw0NSdCyJW5g-5u7KyuouV0pm4CPTNbtMOdh63wnw8tIbfJF0ZtVwM6T8tOW2MiXX8q1s7_23tmU9YgYGr6fJpDzMdWwOmvtbag527LhnnpismIRyem-Igv1L7BowjNs3YEicAR3CWamfa5q8QibG_YPKW2DyJ2UVvPCCWjUap1K8rEDJxGzzgCi-6ZZOsHx8YPudtQceNXAeYdwRnEXKhoaMRVcCoQOm5gPnAZ925cV21zAtr2dEO_PZlHh3dDtJ6OF_9oZIgXtkfXhs5jc4pbJneQDTu44zq251Pik91H4h1GBmrlt8YUFd6BA9OtDbTw5-7DaRULoAOjHuczLt0odjEhORGotlqm5bTWqRytCRiNjyef92sPgjd8YTiJ4VKEpOXFbJxMXUoh-X1utm44DB9Y-P99N8YIKcc0Y7f9zowr4hrSUvjWDZ83KPvcwov3Lc2Ucj8bKL6B8k78IDfgWlANx5ziolEdMw8uyKdw-uDCe57piZ_vcuv8VTzmHMAbso2Rxv_hgpIIZqKtSUkPZ2Nj2hJMI_W2rwd_nOS37cIGQnY6Tww7kKe2pcCQRvMzbxifwqpM304o2andd3qYomFKWCArdYfND_bnZs4l9sIPzP0OJm5lkNSJFVipI7aSvcUPhXrHoKvO7P5x8O0pzcoI9f6Bk6u5SRAhzDkONvGfiRwvIRMENlqvvl72cQSmVSPPwWIA-PY2znY0j9bhctMM9K4dSN4RX9XQzwovhV7962G9aNIY-8CsG7n3gXr_7khoP8cLZxNv5EMPqfYRAoNTzeIw_jej0TZPZAXk7g0OyqjkUcCysxIBMbfolavupCJu9B8oTk2p2pYV6V-YylQMx8bLWmFsY0WL3alhUGriK2QB5AQGlQ4QT48rs0KnwcbQeC1qryi7ncmKpmJW7ow7-6noUyXPBagZuMV7eOhsxnUTSPJiEOhE2Vq5BW4HEOwJbzvXCPNr9V6vafHtvV4rg_iNi-KaDiJ9bjWu8yl21qetcBIbCQ9mXE0zhGXcipYgMBhE5YxQQ5aI-CKFisSk8t3qGFVyjVb3wl07RKm_FatW7UvJWHIYDJ-YPz7iwdQ1UrQNnnpeYWEKTlHmBVHmA8rA2n2kXoMi8BVlYIMBsh_aIcqSTG2hLqAc1uPYvOLp1xWJv8eJ6JjG7U-Yl7eFuTNmyz-PHZPCUAUWcHEeSvp07ePsOa7opNMpevv9u6sy-JhTrQxWfhFGtF_cWic-hYRDdv_d-mpdK8YYw96Lvjlo5OKflNwvJulJ1_boeKrSu9M8_9Lg0WMQepKFiGo1P4KGTU0cHwxJY8zoNUQoA1vu_aJZ0XMt-ubJ7onMky1YnOJDd5qTCCFZ-gjygPn96rMUoNdVBe6IfBkYmB5TXb1BcYq71YbUqnLYUb32vm3hfQ4u_53FT7v8cJl7lm7qjnkm182ZvfZBlixcsFugVF9ItsNOnBICfWrihSMsXMARm-lYSuRpVZS-sGW58v5vSNOKhFeStBcGL-EcCprzGNtoo0_FZkNvshCobNOIZtPijlTJ2kLjkLD32oyl9GqnC_KeQJ9ossDvF-xjya7xWpotXRjpsYaGLKpsKCj_rsUbny88d-d8njFzwW-ECmLhXx1fF3qPZdnuheqbQTs3PVXK2BF7I5lfFJRDtDGX1sFWpWhzc74yRyg5WjgpD6vO03rsT32XWYv6E0LsVpZn6rfKItXZDAsy7atZ8IvsPh3vHVQY49IlEJzsftE4C-UDBJXj5O0ruvLqlEo5RoC4DmCGmBqB9qZRP-S00FTuYJdKSxa5iLHGjpNLK2HfaBASvYyiOWYD-NzZp6mvpHHk_Rxhn7lTpyem2D1lAciJrh7GyHNdvKWw_ycqk62_C1lx6UtrVf_k0uHTldA059I7WScp9iqOE6djBX-qPRQpAe5Y8bIxU2AhyvkInEudf2_sfQPy0yn2RupgpQz2I1M9kHoMXDasYVNIqj6O64Nt3XCdVUjHy8YvZ-8gA-lA3aBtuOXrZvsj7RoZidm8_Zil9YwvlFjJS9AaKKfv_qjEzEc0x99LWQ4uyH67XMkpT7P9dnfCo6_ZPisPHG1ei18jTwPSDu2b-ZX0h9F0dnJG-LMOBtzdFoY9-K2TdeTlnpmeSJxT2IyfEZ2qeBZZAiB5FLxrhy54M-3L1k4IvZNgkP72jpBO-DOdSuRoqkcGCrIMn-XFOOFdfcDBiL6Ju7BND8Os1TnU6HkOXRca7QKt2gKKN3naqPVcTOxYrCiDL2kelE0xsajA1qN9AiVBg9in2DLC8AivccjkiDHSi0qfVgb9yK6DPS60hR9jIFKXWRwV5pvCmbwDhQ73uKwhMPZNGkISsxCx33sxTqsbniCe6X2hFADbA3m3Rj6-GwvdGvNZT3OYDhHP2jo8SmN9qG9fgdhLq7KuazrigkIJtOaeChhU-5Kt-oitz5JDDquJD5CW2wN5FPeuKTQ_ZEfO6r1lsx4lOmppZc8iLnWZjVghopMjuK-nEDPtOhqvYQS4pLHHPxlzEEiRZNW6qYEDmVw0CWbmPCRB64oOfGFad3_FpZiqG_UHX8deAyAsax5d-oYtw2f0NbyzSRFevDRtAJkpHD7qduaCF4Ee_KbTCDLXRzoRzkK8yZrTeb1B2ECA7wZUDUcGWHrGI729xILnmvuOcOB-qrCd7Xv8C65yQGGzrgOgc7O64WrV8Pc1MuYorx9Jf25RY_Q6gLVKKM14GK_EMjiNplas_BXs0liMv2xrCkRLC_DILeW2e2CGRa_rgNvZJAbvYbFM_6-JQYT_RlN6fpebL9HczotG6n6ttlciucxPJW7orEHVUx1Aj0OND86JmXVBLj4ZFtnkieq8zf9uOm2CMSvctYA8UPApEJWWGnRdpkvGZbI8jAdjgBX1xiKu9pqxap3gU1DIb8i0CUkhNro2U1BdANC6ej_iY1Gz1b6LwZyIRPeA7ICYNQ1KtH3q9g418Gz805r2pa-3TdfRJtivsnhxMZbb2PZcGwys-qFqLfq8kdAXp9Pa9JhGKgQj-1WYBM3L7vBLbZnHSASeB0pIHTvHYkw7xevJopKQ3QBtA1KuHF6cT8CMOVuQRNiYGAe-Nh4fqsW72EXk7XmbUEIqM85qjt0UD7AvzwHV9ai14d23ZfbAw1DwslkiGfC5YWQi6fSNesAXAQx1uhznN6vwd8Rt3NmbAY2L7w9RrCz51JVPUxSSD_WxlCPx1HeAMdQN_slbYPD0GfWWQgq8JCy24BrPLe0Ehv8XtRaLhS-NaU7HbI6Nyq4tsq4hLa646hMyZaQTiq7KQF2Z7WZUOzlWvikfCHMvJiNylXcOwf07RohUfI1SFkasSvjEIkYWWaaEGtvQLL9mtKefZflFQD42VXp-d8LPQersSIOoM021MD-1sQ8dP9YZPq5VbTtTlYr27oj0tO8w8fYYAlXYdrrbygzHFa6mwPBuQCbgF_cxPHVXl0MV_YA6NAmn7M66DVoX1q6lGUVAb1yixzcS1FqWqVrocgEEyWsMmOPxk2FIXDsINo5_GIxkwNvwECRBPxe-Vn4hnO3BPsq9PHOL0V1BRhx8wknHiAssu5LmeaBAga_Yzivl-xxmM2Q7XdzRgBdihwHLKjqLEn35mdDi7guBcO8yfM9IP3JOBGDJ9X0SHaKWFQox5Fyzh_0XuFV2neRdByIQo27F8nPTFe_6ruYQ46FP-f6MOrqvTrk2sisj7wjj3eZAvlX5CevxfUVpNeFqXmCZXNmoj5Bbsugn8h_rnMQwukGrns-wgHdcdNpcmfoltjhzsfanJU-ae9YWuyfPBZn4q01NgDBY7V91eUywSJZGtor-E6FpOKW5N9tl8me4LJnZqCHaA0LbhSgEJcNe0JjA0OFJcAMoZISfLp-GDDpSpXe-yuJxiiY0kMMagqY377JVUQeKoUZja3EePkTSenrYyoioGUJbyIWgqgsGseU9134Pj4h6Bs1Gnt3IrsD-OGM8Euxlzdt2RVzbAPHFoNLZoQxrJsfnFwlB1kzvEaJpAXjRyPl9lh2zqSSSDAlb8Y3uUEILrTJupU5VmcWXXKdAbA1LKzs8_XV7bpAiw8aE_Tw1-bPxzJo31eNaxYmHVw61oIepJpqr5O1GVhl-AIKsUXsqpVzA_eHY8vJpvaHip2BL3qK3EmuODIaRYqaum7frtQWuw0gyUUOZvkqEGhNC3QjAX4ucbcrF0Y-mWow1AglWfGGppSv9bdUpP1AkgGcm624zO2zY0uqPIb_FZjFaFB83fITDXyHrhJBayzw61IU_gQ9O9zdCRhfTQUNGUQ-QTGXLfGhSiGO0Kc-sUGssCzoxP3UyBmoZnF2s1WDZKzeWzdM5dPQLWuoCKFCh2yEysCcI2D7UfMRYbgzQUtj78xOmf4Wz6PCHI1xLtKclnSV9k5yCdSsxQ2PMlCmJATsEHanon2Kscq1AqmTcjAdn3b_8Ne8lZuzb70L3eIlGQNQFL50SjMkQeFqwTvfH2mMWOf1SQLh55SAAX8lm8YTd9k2dRRJFCbCd-iznE13eU_N10oIT5OEZwkHVO9Y10Bn-ftsJTBk_LEqYCFI6Qv6fLTCsa-XXGQAEpnuTTPDO4FNtCfYEQe2ls-S23LD7EyaZrMyvqtYhvwr7p5gJLP9_yemWOCjWabd5zsw6iFyDXyOmfX7XE7gJytrJi2enumPYSuHbK7BoAjWr5O0zjqTRWpc-xJSyWztaoUem42lFrCNJDp7EskbXkl8lS6DEjmZUUB0LcuC6K391l_4e_iKmQSKxLUMfSxf8KsFWWUYvQDyUUMS_KR7VzhjCJpLK59MrrRxTr0RVYSb85R65tuwGDh8EGTNHaBIBX1c2UY3IKaN_5NVxeXEnxZYNcHaenpGJpUzPxW-wqqp4en37klKBGNSHRM9FCbHTy9ePQj7lQ5d4vqetZBaueYZuYvCxGtZqLJyXAYZJKfP6oJabOgE58LxJlRbI0LJAFIs1D3aEsrHh_Wmmw21kVYX648R_qfTyNlulqBDehsCAM-FShOaEe10SHrKtRZNx8Tmc15t9U2d-4vMc0vAQ32eAvy47aVECpELz7v8HyQg1lNguYhBIGQDHU3k2ULaurT1mjM-WJbT4qKzp30r8W8T6DTDZzxFsXjIxpc30XQYOWn_5wQmli-uHcrpUHwipmnsCOifjUGvUdPothVXhLFElS_iMXL0COpyDQfUP8vJw3Kit2gZYnViYqPyWaxjLG3icxbdwfyBsBAXxZEi27BpVURATVFyoEwneagjoooTY-kxi7kFwyDfknlqNy7lIKu4KJ7iCQSR8JZqrciI3emAb5fWisx7R3qIWkxhebywk5xUs-aTCdli3uaF2sMI1NtxVRg5YHTHOYvq0k2e1BixVGKabCBdCg2TRPKdhIvghEdpeYTV4e2j5seevdzY8RTrAPsfSySf3APaAtIeX6CWCsU510cNUBIWxxjkiSiAIV7L2374wkkLiSTsYO5kaHdibS-nfgq3Q_8H_BX_Zy4CcMS_nZpRNd0M6kun_0wBJeqXCAMxgVnG4vstwbgME4rjzTV1hXIVAyvYox_pLxLIQnJ-cTP-YXvyDSZyekmWR2fHF7se-RzLMKo9ANegoP9y4MMFX8tPuA3ld4hIludNuNqAg9KBqdBUIYaGsikmX-k4Szzl0A9WHpkx4NB4MIOP7hcULnio3A3iqPtbzhSURAChnYw7_tbXK1CB4uKq2BZVdhU25LWMannMiFE6_A_62EZiyjmN_7F452dNR62ROvx0NIZARgzpQtHgwlXOMewwZjqu1b6JCSq2u2xIBXZuTgH99F9Dd-b8oH71cfVepuYIXy5IEN51ZMUvMLPxqPIQiGahNOo08YMtMWQCGFtpCnASf1Bzj_EBXGHpS3FOoYl-1Z5Pz0F9SJ2xDnrO4Zge680iimWUF_djlsWd-NmxIDtUVtdKDCdT2Lw-dhjpBaHN32eA6nWR0KsLm6Z_meTWIUoR6oLxt_enPki3kqz5tV-McV7DrdS7V4MJVlkCyCZqar_XWcy20JIxkKWBnvcaYWiv3qtgLZ4H6CFNcJRsK-VA2wMV0hv8r0OSNNO8N8pJpZVqU7BHQ_SYyHDuLQoCOUN86HF1T-zc6P07Rg4fu1K9p62xAiCVxq1wP-C21HnJvPuBnaYqkji3w08aJlWGd2i4-O_3lAZmf-nJD_iPUAdqOaO0XCJkgk-BQ_qzWcClCoJ3R6a6RPYomVJxCQvKeyAC4JHdEXRFpBXMmOp103FZsYoyjyvEZyh5tTET3rXpC23z_phGwBEcaUme5i5fN1Phqs-tzrRIBRr6MDfrXDwNRJUm60sTUD-9NRDczwShv33901MgzCGxMxAbA9XsSFSuLDYZrRMFGRH0MWv5WNeIXYILa6Lmpcdy6fBL-V6lYQ3cWGWuCKXtMXg6_BPJ9BK4zRYMMNn6_bnFOD_NU_ubp7g3i9Cf3Rx9_7V-pRgWaRTOO83tWzUhpOlEEvUDTMuVaslA_7tWJHpMLA0hK8UQIZFRBZ94l6La1E2sYegFFU6a0tZwOENT_tq3CVpbXSAc0UNAanjrghlkaPuM4MQzxfwOu1r6T-D_8vVzWjR374BZuSXBc9vG1BkaNjiLhA3uIKB0PTGDW6eKpRzMbErRFl71orX6U52mOWa9UvYX0DhAowfT-BkO2DfbphtlS1yQvtseTxoeKW5_gGeInBeusU3TH0KMrddac4uhPQl67YLQlTD5W1QVQHFj1YEZvCY1MZv1_6lFtXG7jy8jX5SxmbyKzFy4VCiUQHGTpFFlgSk57XRALUWwFLLtj5RabCCuwdqn_vJbMwY1oCAVtUE3LOy-POn2TgRbrO0YGZV86YYyPWCjRQr5CHKxPPm6fmXGo7orBwupSACJIR-nc5a0ks4uWEjsh1slWtEiNnAb70zGS9QkWoUOk827ySS_9HmqCwppEJrEmPkNsmQrzGrppXMpcX1CMUbsXB4-0AnBe8RQ6RSJCSX8sHx53pX24mqJBk58IbkPGPBeEUkt6MZ9qin9zRJPCGospICsAeaUdp4JVT8Mc_155OH38RVBpGNXletNk3y3KtL_MZEOFflgDD7dOgUASCcy3ZtJkgm5vjFZCwTuY-_QlF1uhWwecR8Mc_V28X4AZ2UWrXDFtwsg098yZoCg2cGSfJSIKclkRYTrrqPlJ_YiRCMgXHYeYfrA1ugFR02-J1s4m1YVRIIdL89DAWmjojxeDOspmt7Ew7O4KhItb51tZlDHdc9oH1ABtjSiH9NJMYTHC6m-EBksIuTVkkCbwpHmjxuibbTYc3SEyfXFVebY90LhJzdtU6-4qXUoOJu2iz0X5p9BrxPVasc1TvDYobAoyENkDGr6bAS9W_T6xwpSH8UMrRNmKl8n0qXABKj-8G2BjRU0cujgYOXTrRRqz8cuU24TwHWvk7n4m7nboyyNYMJM2BgaICdNkxtWtb7PX6bVXZQO1Qpq3g3njKZmG1DX4ZK-kIoS0CteBDyqntn2HkhvHVWnFcsKUB6_73b0Nvr8WVZsbN9I-p-cCIM9dgrcSCHSUkiPuuB27ECW60n-uff90rqaHfiFoxy5Z9djXsEBPHIjJWlpWhQI9wp4UiEbcX86RN0DGiZ9PkNKx6GMtTNJ8noUx5FLhhktLAvxgjSqvfcPzChB0fBa7dqJjczlw7GDwjnHPC9ZXWCar7kmMHe5aTdMCsH1qgdjrVuEKtnWOQcOHc2I5B06Q4uP4GhM8ZgqTviEajE-1cfJGjW9TdwzaUcWHTB5O4pScvGGIlVPCc95VaieMGvmUqYHpu3-QNKtr_9C_jUutVG4Abe1nfMoRNWYeXeXJv5SrqtBqP61vsuZkc1RELyJz-VsWb_wz_T8MmD5tmZCrZbIyaoV4kadEj517RSMuX0n47iizD2SP5oYgRffcq1osyk1i78VxZVo4lwJjkX2JTdMlmwdhmyhFlYEeISdsnuBHmOtTe1zUHlpbcNJQVJSOwltN0IEJn5efiVS2lG0TMZiLllPRCp58rbuGUdYl-AjxKh64kiAdhcxRKo3PUZc9zNaBdR0CC5fSosefogJiaEMboRABi-SS1WPdBeO-anyiLH0TRrxcLCDXmdjMNNWlGiSpt7skQ4s-M_ZfNrxxlTxUocuRke_37_p9sbpLeN9mgqb-g8QqZyozWmBHIPBYuTD9ZtB8zXBbQPMwz8I7wectJqeRYQ6ahiTdny5MtGI7Dbfn_j1yWfX2de_8tuumW5DWytz8B3or5CmZsKQfvEAqSxuQzHW_4W0toRnY-YFBGFJF_XXF6cLWe7Fkqd_oYHDzUT_G8Ir7mnwB1xrLCQP6bnN49S4MM8T5sXhBF5lUbx4YRsUTxYg8zvB0NEdAk5cktj_1XLST374qAwnerlZcH6C7pCKFub6jIxIoeOQyQgAGgIyFNneeYq8jEPWArhAjiQCy3ecRRvU4RHgfju2KvU5X7_A2_WmIGmK7re9sPQ26rF-3YCgnQqPaG9Tn5zVZdGsV3gCWOWvIIXH3edxaMrTMuLiDBCQaXtaNSDWy5VOoZVADgIFEUt7UQUVB5MB8tsZD5p_oV-flu1BkOLM4rT5Qr9XUZ4oP2pc42nfQqtsChOHvfo-p3FHwYZ8kOttFeSKuzToZ2x3tyQEyWWB6hRJpNokoS-CRuynTVUehD0-KOAp3i-PeENvJG3DHmRvPnyU9l3goS2CMny1-TuD-esWZ1jShtPgh7RY8p67_CL1gcq34pXFx419rmZUqwL6BmoZIZiq7iLad4kC-MxsCHBPy_4RzbqO3y_FhZT4E8wLEbRVrRNyjrzpE7bjmZXe2ToP8v5i_-aMvd6kWHroYKdJGXrhjqmx2RrJ7DuE5Mi03Ssy0VKj0YZuKR9Esfn3hMf7bCtQ7gaSP7QwtYmF7DtJu0Lx27o3U-Cm2f0stTILW07EOMR9NGDTyQYN_4vyH_sGr_-QfDfMNtZX6t92UHRNxZRWynuTziVG_JWCFlUzv6BOI8-moCFcE7FUccxkFHiovB47xqm6bx6eCHELbDv4L8hWSl2Xuwqvt3KwD-t2ygB_snPzqaGWsCnlaV7E4wt0V6DbY07gVHAOcfk3q5OWw77fqYiv81hXjck8AVVsEaqhPbcjIdKEmAoyMtd2Xuif6eQJ46W6HjvJZpB-wQ7M3kB75b3UwBFwXvGcdwn0LQKqfR1vAEX_ncS-6RRQ_AuJpkaDk5LfNI_SwO0XEQNZhZ3ZwzHsMaxgGbt_ynW2vcLCJyZlTnaWItKaP73ZNTMv-WKiIgmwrodwSBf09DHc1nZFiGoWK_VcAvHj8tNdYZH_SkMm52WFcLUCTiAaJ_0MZFmllc4JBWqjNxCnfsjS0VWINTrQiZw5g8FSdSHuOSKpDkB-OtPecA-XdwFjahOjE6ZkUAj02zlckbpezNR6YNkaGegKqG0jNrr3WLkd4366apGDijd7toAutOukf_9omeyWkpWaChnegrXhlCwDk6SGZUsRotExT69GoSU87rQGTVyC9Po3CQTlrSrIyTwqeBwfBS6ZWAB3i2S1WFCxdaEEpl5BYqSdYtfIUm0DVSLloNsNN6fgXmASHCmMU0LanCmFsO0XNQQruszKEisHA0sfU6qj-3YpQmXwtd3211E7-Mwh_5QFQwiFEYT-T2v-rc_4S2hvXnEqDnNh4aUA3-UpMTDWz3mn3eItnkyPv8MJNs5ViYkO1u3XY1Up5jdy1t1PZ133ZZfz62fHHLw0F4Xb7CCM3eyK8vnbPcLRA_ne9UWe4gZWYkwhPE-ByO7cPp2e0brI_hPGrby5dmi3JgJ_piAbFFdRfLE519wrYrbV7UQdsq0mUm3yHrBoSvvNPX2LGTSjIhGmGIG10rGj9tmfJj63rz2UUcCwHKGQKmggSI0H39tPY0GzCyhzFgU_cRKvoLWCuwaFh0m2lY7pxps7S6Qz7kDiexIF8rTW0UCelzzQEJymfxPIZY3gfgrKZmW8AOeznGr-bk0HDiAWr_KZ0_iJG_KKtENNxzGExRf-bJ5GMXd0u6ZF14xwxF4NE_6cxc7_eNlvee1vNPyN30eVp5_UtoXFAMtYlqfS62OZi19x2ARcg8CIf6Nx_JuVXGHmQrv_krRntYoHugcCw2QKcQeUFsSgrLlfAj0AAhKRJfU9K7ICnFzqMhIyCjNfcdCg3Xykvfifp04sGqV5CaToilG989bJxTvIXw2cmx_zWZvGWJqfybHIh7zbeocOl3ojYMhXOBp0_dxAG5KYCPiO3OYNvMk1Gy7EfLKJFBkqzgw0rA_iNtX1__9Cw9sRr4jAG4y7yZr0Zp1XYMpuqWauDLJ5qKJq3TZLGUb0Ubqe6oGbMy746UX5ew1HueBSCTeBX_uv3WJ8-CY5cxXspMnqJwewKk8FC3A5_r6QwVzFsqJKc3odzj6dJHkZckv3KchsxsBDj0-fWZPeqTGII3rdAHbq0Wibi6B02AFMSaUs6Hak0db3As5RSUV8p6x-BhQUa4Du2A-coAXDhqouInC2I-ZzJRyh5N2vtpoo_3mRDXPQcI9OsB0U8Ap8nLbhoCZ23cLGW0qRug02jQNklQuif4a3h6XIf1jHPYoovgt-tiDGPWaGW9AH9RkVqb9GHellsFvS8gRpeYYtZgLz-9eYhr9qzfzWr7aFYgXbd4xOPz9f3Sp3QF0iL3ND62yEiXgmAgmfYEOrdA1hrZiLts17e5WTdxEAxJO1xOVeysw_BHkvsAZtze84wLmIVpNbhHowErUYIoILPoTVIR38ud6Xczd2anZB1sa2-wDnD5H32GOw1vEyN0_-q6b2ksIWUwH6pMj9-8k0qmnUjZRnSCehIZx-0EAdZT9n-HMgkgfi85J4Dm5RcNltbhgSvRymMZIlOAbl5O07gC7m0LjIKhYgYBy9-t-2SVUXIeLzm9RczleNiLUb7dzVQQDuLvQFBoxvzkQY0Tw7upETwerHxr7fI24BQJkz47qOgE8CyfZ4L9sD3QXtk1X8mzAqje8FdmkfaiOL71xhG9uHfbX2wPbcqPaXCFMFSG77icj8812BKc6PyXanmYw0L9UI98vJbwMECUWBG_o6kZC7RSC1CK5OEeRXD9DHvfJd8a964EnJL3V-dIP3v1oTRMXE3g4ND1mvNu9nu0WX5-kXH_9Yb2U85G_MWVAjlNleyZ_OiXLvANY9XjGhDVxtYUzIQ1R3s3kFzbLCbUgHcfWzJoXqYSn5QwrEJC5zp7asFQS8pjkocDG3gYmTZF4PE_FbfUPPa_gP8TKifhpo5Hx63vesHx5pwRDHH0rsZE2eqAX6--xyJb4GieAYmpOAdxBr4G_kUawjL00vfCXCv3NUpGuyR0q4GW4r5HL9DzBrkwbbps-hYolmTtkBlh-FQiiYDmmogOEWupqyLYMTxZ0yT4hAgb5vTzGNSLbfii1mAGXwgxAU4soJl66OYia9zS1ZVVxMqI4qJdtXJdVsXgPD1JhGRMYgMQChX98Fdk0pSDJNOuluJMGYiUA4aQO0xijCFuR3Sco_8qNJMVAD74EZSZTFNCNCYEm8-JrIGiIJ32JLZyN8NXIMMlrZDVLhdwISbF7pfvBAtAxXabcXN49TX0INStf4Hzny7KaEbQj3hS_UqZYKfVnvkktcBSsEwNIfmq3YM2VxijKrqsTj1rpXL9s1s6qAfx0D5hhWKvAHpOnKbueK2jMad_Rd6rQQIs8FEbq9o6JxdcIsJVGW-2tNpcSqgVBgvRHZJ3rKZ9OsgepBnQVVD0J8YGmFjqLHT-w56edVfjfL3HBVQc_SETKBR9ixzePSI9uMNgtHTLMoKmC5w2n5MKK2Z24K04sbccbkyGh1dVLvxM1bNXrAMokPTqPD1-CPTGoUmXIJNC3Reo517gaXn6OvEN0MALzKYLDmzvUvpCsNm8vuYcsRnWPzGZ-cDuCW9iQO_rIhsAwfgypLlxyPvUg88qLwqEgFVXrKX8tKkGvl_aVtKGmsFrsXe2Eq2HkQNHUF8Za8Gd1V3Oe-vqu3V-YniunJkDGsLUddHziHxtZKjTyPAQ9xxbYyPRnGLpNv3XKRP-_0W1eSefhJcw5xgLz2eXpys2op0ojOylwCMXL_BSbE2U17yeTr7rv7oUC_Y7OngyKDEpgJFvC02VIMFdCEoNdVJlvybvfrgIMuRV9bIMRmkXpVXgfCQPv6t9UG-THMhBtmlrS_2WOhgCgfDdJJ7SQm3LeX7aw9xOar1EsEckY0qKbTD9vZYZzGs0uCbD0ZknWmHCfPSPf6RcLZNsz5j3WGQ84Gl8geUZzCmoo0VAyXLw2bjGHFkz7UDDh35bJi5xLHnIjEBvl6i0Hemiq55ReTPE-mq7LvCFcRScGdif1xG_Fpt_BdkEgzicTIQYoxDOvFhRxkEJcbsegr1wCwl-encbXXr7lyoq7TKU2SWP7LkylFYwaBX22pRCubx1h-Fbgj4QaG2BbbdagUg7n0Y1FRXZiV9D-Lj68EVFXZiQPETnYx0SwtCFjwDjzyKGUk6FddowfbRYv63x1_zO_fjSwHlIjkBq16VwAoceAHu2vfjtLGCMpzvMTYK2BQb8KtZEben8l0jugbRXEF05OvAh34SJzH3yf-Dt4Bwrn41pMCPlk_gckDP3I2GIpsey7LIsUvgdOYA_dXqiUnESVAkwhHc6l6_Zr0GX9trdhUabd0jVbBO0HbP--fGML1VnEttzYI4eCLIejUNzdplmqar73E0DSPrAIFMZe586F0ISBT7-Byc0AFB3IYwB4CxupaP72dRHetlIBQruAZpRa2QZm27QjPVmhc_Kh5qYmbhDEkK-D4Fq1DChxpUHkZhLot1ctX9HjBV6ISCKcGIxzvDiNUtckerccW5UGG6Nlfv6STiqAwk5k-FNhTGpu3OMxpUQLZk8YLHPPzQzhyw8JyFIiRro4j4B305o0Hbt311tPR_SVQNC9v3LseUQmZ5hn9bkZ25oAJMC6RbhWoWvDxPYRgBxpkmfkTrhE7b7a8mikd_r7iuvfw_x3WurbSgGnnNiOAADfAD_0yGtZEUp73zz_Sjd-HmhysJzI51c4RNceCJQcKIh3dJ6FrxBRTi2iXyEExBp9jd439_67OTaBW7orAt3FrhHHYBwUDTkg6FS9xkATI-nJNNcfH8TUF9-Rr4-ceofdiukRLTJXQuFfkIzx9R2hJMPLhbv1dKhAgiXilLzwedg3SWjkysxgRPBj3Bt8iJpBF6_JCjNSqM2091U6o8YnhrtS8ucqGf8AgQY72pwvqNat6VVwjyyD0kMv9w_eI_ZGQrN_7el19DXPI7qKzMVjrWfC7Tn_FctDQ-eK_fbDgW6JscWqq3pITwEdNqLICu-ie8oU0o7zokG9YzFtlGzMf8lgm0eAgvs-FR7wESzfFC1OvUTthoSzdzAfkDzqtzR5oPAyqr-Q3w_ebKazxN-GGW1r0PxRQX82F3DkBcsua5qDqx3prbhwKEVFxXz1zpopDjLJiOkvsGr_swsPUXg68y8vmLDeIi6uT1xvps3oshZj5HhN8zixMGAOuqQ_LQSZEwVh3L5FRqDRwmiPos1RuMv0GPYSePK-6DtCmZrN_2EF275fPjIsmYK-5qxgMPB8htTF3IpFD9cZI81GDOXZjr5mW0Lb4zl3B2rWAUJcJalVrf7DLTPw-jDs-P2hVbU3Zoc9ZsnjMZc_dxyV5Shi2LPaH_IKXT8vIzc8YWlIXVlcaXtkYLHmXQSGZD6tgxK1rXlOpRS4GW38nYGVrEKeuWGP-wXU-bvM8FF5rPFJV4v0brW9_PtwyaqgLvOQHfQ8tQeuZcBp0T5Kwt6zBw9hOz7ElcUdRUfstSXqMygFZUqZQjQar-U46q893bTq_SOiPidICr6bx8vgHxYax1p6gox3qdCqnyMrRBBHK1wcjcYo2c61w0EIMlGLMFC3cvTHAY2evuAeKiikzcJVUH07RfNp5vUHmuToaUxKN7K5ct9NQXANhWZa0qvr3DpHGwolPOPMcbl8E5wJH17f2FPKJm6CSXwVheiUASgmTLeO7YY85FL4bcso62boXvUKgff4__clSjGNbL3I5M5atbx0nX9YgNV8RV87SydkATOGCxPnBWAKqj-3LvfcK_Kc6HWCn1uQux_pao5mKdcszoBjGI00bBGtVAHCRzMj1HPPPmkd0Fi-RajVkNo6LcjOa2KMFIfYtoFAw4XMZrr-SUEYM1LKatnJ7p7bVb0HW5gL4a_keJRymsAPvssgng2D2yW3BoVDh-FfzxArUpImucjCalk1hFwo9wGsQ18WfPyEtSocfTssn6la6wfkXpY7z3WTt0ITxgBdSlC5Cz7wRBGCqzDB6Ikpk7H6KiIXuXa3IEUpQFf3Fu5GW4kQvSpkIDt2OgfDNnKLNanfGvwAm-uU_uX5hAo42N6FfcaCEuJHEHRZT-SK5yLZqu1pTKvOPf6tm-z10lrHXj0EE2Kl_hD7YXiJ8vjT2jFP2KIuLuDkob7ZtNYFlfpesMdIoBkG2m0X6bRGIWmyBLc7RzvJiREUc9iNRVeDXxJA01czBUjxoFfJpuRJGOzX8N3kbXo0WzoyLmqIDZtYixTn4gVWasbcie_7deQKM_qhailhJSSgBcxA14jjFNKoHEDP1j8KJ4OaJ3vmQcr_lqPOvvAQf2VjgZQSMejQANfM0JnUJPHV7q-ob99vJY8pjxIvEIB3bt7KeZ0Z1jcVHPbNVZMEGeM2kGZztyICmMLc5V4qbTblcIPR5d62hljhOBUgmnRQyRwN_vlUWr5qgvq_J-QXJT5dCWtx_ODy0GMdxH4QqPwaFqzikODEadqpZz4KfX0_aOLpsnOMSf4q9qns5UjkMvViOxxeMxlFW04cfNIKgcQiegLWrND_0GBlCLjZJNabHH7a4SQgaF7uH-8eSmp-Bo9xY8selRCyFK7UT2n1R6dZWkaPUyozUOyLLl3WfysWRuWpxgyxRAX2_5jPLAxVY0U4KrLzCJ8FrsS2NfDnM-1-MOCdBEQfJ8VPv1gZdyBKlfjGimkJslcG8nXUvgvdUJs0JDNcO6MJAXJD3RRDjNmkdE80sIW7gMeGB8WtjAr_MfilVf2gPHWk1uL3X2Ps_Z57Izjnm0v4eqfqH5cgFXVT749jvLKFMGo_pLhV3f5HDF9sqQK4n6EI1x6UU4vRmQYpyAom2SUL55_NaT6EekoW9iMcrQ50CxXrT64YDJ-yHokx1CLz_O13t7Kr2pEM_ocHQgsmmrzsaLj2IM9TT96nK08LYeKFTa3fBLhVEjOV1fm_6I-urdMDHVPNYWRteexEB94haYeeFUPpBuKRx6YfNsrpFFTGtfWMiEZmMETBCnM1JwVfw8tlX8yUV6U1UQze1JvKE_x-kjmUzj_TL-PZZz5tTMZh6Am00FomObIImFGUIE4pROe8kXW-2AOeFZBjjwpw6Ra_EoQ2NbrVqAgO0jS8R57hGtIazrJwqs2sB1WVyqbmO_btw4Yi7Rz8ESGsfD1FqEEr3_l71aARCpMDXEHn5J5ONwijMqEtyUP6JIyxiqEC4clc8zGhBmGSHOdy-sajLZut4-ZdjS9XVTyzSQJzLTXRQJjoxKPDwdz-Ld-w5s3QH17siYmUFJ7ZM421lN4uRaY7Np96ooN3EgMqutfodMtXKDfmSrhYC1Z4Op3R7nbEcoTwUAfmLD0GxV-2ykxDW8yN5ZcK6_q8-jHs5rCQLQTjrA5EgRokbQEPLGDWdFmk1P5HKLasCnQXlp6QycT3NsFHGgmG7iATCwI5xASPmacwc2Lgi4P4ZqZ3j8nHi1_LeLHcfxzysqHjywV3s_4NBVrPmBtRl7_D0Q4XlKiUAng0Wvn58CHG50mSsGQgEDXKyIu6Z2wbBgIwwhlJL4m9gd0D7ZY5sM52E1BDA7Sif8cTyc11LQnyYWASXuIfFBBOLRV_0C7zUeWf43N8wn_cT_VqM7f_JrH4U7nlrscvTor6mpWi5cL_B8nxIcfngVEaKD5jL_7E21GQep41uGE2LJxADpAyy-pm11VNj2DZsVXxd8agSnYOo2w-UXxRemNIyOKsua0_hE32cz9iAAehdUBoFsYAldlPYVAZV-9m1H7RMRbH6lU7ImVnk2VND0fw-c7tG1oeRV6YYWLY3JtiV2Mu0XYY7S-WCtET6ZclrCke6zYPSAEZkl79BcRQ4LxWsGGUbjfO0rXsNJkJB0VDFlquNTQX_P6obwiqU__vIoOTOxVeJ80vvOu67MsM3AW7UWVNRZfAcTgSTTZEjPqXjG0ene_1XsQOzsUs7RKN146BAhboUs_5Tda7eR-n0XWeuNqNvEoP_Bmmzv_T5k7-xHpy3FbyhkuEu2rCUI7P2gPphdFUPl-Vcw'),'monthly49')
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
