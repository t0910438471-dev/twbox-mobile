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
 if(route==='monthly48'){
 const pair=await unlock();ok(pair,'請先開通')
 const b=await decrypt(pair.aes,un64('_ygUL7etRO6qCFgdcsF8eayJvggD0enhVVcF3zwLElyBGin51UREeTU_WVepPqbG9sk_u1xwhZlT6qJa4PfNxRedf7hmZ5dNSxkF4WQy3X4Dz5di-SRZRS0UYZ76FHTh8H5zn10I_mqXCaO6uwskdp3vli5TLCOxtHDGbi1TcFef_CjtFjldfU2B9GXVj4ScrYBPTgsgZKi7mZzmrXggob6qa8c9qpnumhg_sfCw5DNhdjJHW2Mr3okyRc5_6r5MUMImOOI9UkMc6PWDFMWJUVLLCEP3-1d-irHsh4cD0oSJaSCkVstsUaYXmhKzVtypu22Hil2fcEaeBNtWdBoSmmAF5x6sKKM6ztQdfKZd9mqATYM6Ui6T0pT7iv-vzOOan9BvqAfWFKqt3NjZrUIkPp5ZaNr2rIXn7HYrhjMn3GYifhArs2WSuBqw503MylfUP_sqGkC_CeW8uWswD5EyG9axXrsjzTZoIVKX6eVmJM1qMuYiXLgGGMlmENp3RYwnRfj-Zo41imcLhqWT4thmHMD-nt1HdIUpUsEotBdTAqTI_L31b4WywD__sbZ40A7Iz17a5pV4v6BEXQssyVmUha8UBwN8TdFEylXKHk1K3zhWzsEHXO0Eu_m6Jf_TI6zhvKdLFD8nlvov2rcpWvLsqxJLHAwi20Swpp0XBeuTEkY9cp3ibV5Wa8aKHogYknFnybIUJ71DXK9ATv3Uc_RTvgMlzwTruQaJgoM9BHCZW57rd2Z9rviYihVo_iwgjXfe1xzSrZtiYJUG4-vVZ9z8QTcmQL4iA9vDmpOj8JO6mbJY2TxW7_fVqU-u3p8eKtqUMsRS7AOxQJ03JoHtfJdNbNKwGX8xuiVYG5w6twHgHMyk17DKAzuShPqZolTJfICBjeiLYa8LXEMRyiKM-W0djVp_VwJ41RNTriqcP9ZiJVWNgYyIdtdT4GBbJz0IFTbAqeHj4BWmmBIj77DKu3hlflvOhSAbx5A5QqFTwHqu606daUXQSYJ9Hllj7XHw2F8fgc8B-PjtB5buRENFPlDQ1nI--3Cf82uIkLMzcCrpmhjjGghqAd-ldCDajynSpv0kmh9OKnaQHhI1A0tcPRt4axIjBbfyqok1tfM8JSUqqv7iJ2u4AQLJEl8gqaQQKxO088HPRvDAmAWXxoQZMofwq6snpS5SJTNAeDXhBkjHmv4Xp6v-r8o5MJP0f-WBV5OFilSRZ1eoR4jj5r-K6kZ7VsQ6EyvyHGLp-6sAWSLlwGViGPvrxS9ncjJtowtBQm99cRpz9zQKAisMC1crFE0Ok14LViBE3K0gOVjC69ASY7TSlMU1yVvDzO3hn93M9s8v0xsm5KN1uPjoFs6PZePeSqy4Z82cSCozsFPw9lZtMzGoJlY4Rz8HAav_uWhIpMJ5DVxjTwsc9YS3croovejY5gjyiXuDFygQT4LmnOlKiRo7oDfhUEzUJf2amwYPh3Bjyynm6lmEZlVmxEok69MuasX3gY7OJBrWQGI3ijOsxkTB59RRf1qHHQ5z1OT6ffsi43cNN9omlp7aieK0c6Xh6Z8N8CbUHFSdhdZTT0ew1-bcbQx2spW5Szly35uLfiTAP3kl9qpktthXQSq4V0HTTYihleYZ3Tv7Fqo-g7b2Pp0L5g-T_yD-7z2POZDcXn1NUAD_QtS1LorpL5r9C7aE8o7h9xEj9c6RHY3eqoC5b6iZD2I1qe6ZFtPuV5CMIJlktuV6jaOQ4wBoBG3Fo-gutTNDjCVkkE-H4xMGlBt9tckmlB4HpVc0KEPSgnWcf56jjueo3LJ_w9--Jrr__mVHF54X9SuyhCE5bqoWBMnvNM_ehvRbQ0VMy3aZdNewTqJVfHCZvk4mEtQ0AtkcuBBnyosOIwGfpYSzD5iIXViOYc9NNFLHU6XtLO17qZTEHh5Ea8rpZuNsiQCyZZJWeMOBjThJlOHORLHa10X-F8jx1QC8vP5nFXOSJclLa_KX5CXXyvx3iGzvxw1DBysp50eETTLqkgmvQ71M2_7MCyvehw4vHZoghe9-0cKSGD3wjb8HmU0vZUY3vKhsaexWcADk8a-VzaWf5bxp_HPCd4ZWbtaamTwonCZBhbyVc_NL72L7qfavJD3Tz2l__rI-n1CM6zGtCflDL4e4EZr0FPkmgZ3AADloLXoALssrckDMgr7IkfqVHO7bobryzgjwQI9DgPW1hiteDfAoFWuJtK7Ekoqq8rUHlJXox7K6EA3LL0yCcB9FYT2kPftS33z2h7YOSMG4H269KtC4qBp78WdjY9rnQN2UTnLssfqB8Nt3wzw80aT1VZlsu_YpGkWouTvgPenMbML00zaEdAhG-MntuKsfwdP_SyAd1DnlceSHYeFhyG25OIYZqbUhTjxFhSMDb3eW8cLwW4RMJOUZy9BuWjQbKvA9Pr1GH0XN36hGRuFWih8aTCPZCPIqAg5mz1lbhH5JtVp1JwhL2tkJTgAfqFhYiSfNmaTiMOxNT8ioWYDIdg_MoNQZzBfR20bJsnhtr2EEJJfItDduSw7ppZ_w2608yINeLv32XRD-wKFpjcxrJAeaNzspQeF2sn1QGsuIOBtsgd8hfuZ_X4Yn5aggu7KAxo8uzgxdT4-KjYNTwH6pADsII1lRwneZi2D5ow-QPQkVz5NBj1tRKklku36hsCRoGR5pCGZ13sWxk6Pn2kYOHOm1hj4WIzrT8E7ew0KfaJ29ek3kXMMUYDKXJgz0Nipp9wO0OXkelJvFHgxSzvqFRXFL4fW9zPSRUt-V42G2By4zPdylGLIFckbtguItFku4hAvpBrfQeXJeB1s6t-kaueldF6Euqq6C0fUvZeZvHNOwktycA8xyW6Uz20Vz17gK_tZTf_gW5qT1BwJfqzt7f9TqhOadozoIz4PbCJ3pMWpdZ4Tp4lTBrtIH2nYQlMnuSiYQeHv9QsNQ49iXqjjvsOYUMdZp6jVTh3lxD7myVjva_0-iNy47QXFXC7raKdy0vWy6n4lKHD034YJnZs2AY_j7CmvXpxxLkpLmkbAepgTuhy6WknB8OoMZPk8WBfw2nTpV1sVTVnU_zlUgZRLfpHmhuYu2KxkyoVFW5GPoLoKWIFHiHdQ_8yrf2iY5E7VLfcLfa9uTOSxXglNzb7mLQ2nvMoteKLo5wlsGsh8O9kBO3qb96mDPbAQASiEnsqXFB5arJf9liB689dCMNjgXGIUgZHlpeAveSLlIHtAmLnABEFvdVjnwizgTfZqAS7J1Mnn8-ed8GXJAZsSPrt0LMyuL6Jnjr78hKGck1gqJC2PL7sXW9fjyXgIXekU6uGoynwE8CzKBvQrewU2qrzl-J3sEB5H_HtWrw2HPTJ4p8dCmnmpvaSgOdxZnUQmoYM_MeUVFJZgSr2wPh-OhcNUD-tsHvxFi9eG9clLs77Cf7saXYWVtmkSWXZ2HtnwkHfRZcYyiOa2Lnyddl9MPAcuyUUl7wxQ8ckaf1v58VnoBPW-ReeVyLymbgd8G-esC7eh1MSOLJYRi_DsBIvtrn8bGsUBzQ1H8KZbwx7MaFkh7Jtxz_D89UtXgAC-UwFMayuBm0jwhhf5zf_6mzh81p624BczmPfl6afg7b_0_pShPFFhvX-UdNXgTyH8MAxgj3DhwBsaRMKYmY5-q0wpl2CmUhiH8_X6KGjgWchV2A2Lf0KTkjP1g5YZOIYIZ5PR3-U3sVh2InU4UREBWSA1xNqL6T-LR3dvmdIXu1VAdmCCi2M7uwy6mxDdqep9-2ohmfT6PVYtMIzpKrdx4xh84cXzMIcD6-omXvBPmpQp8VZNEsx9lbsGlU4JHXa4nRvEsOPqzmJjjahhjt1Noo1KymnMjAGOtOmijUxG6DK_6PHRb4eR78yvS3TVhlBhOrNtdrHJTLXu8ELa6alaUmQ_YgEyoRvQEYKZg-ClQXng6Cmi8DhT6Gm8HER8U2Qj3bXXSqBCVPIUA8cbDWlFN1o9NzX1vklUny5BJIxn5BMQzhivTfRoNMC-n3JfxrfkN-xx8RkU4vorb-oxNEmjqafDIYXWL_JZXH1ZvRF3gbxhEJZX6xptRu2J0cy6HkcIEsNOYcQLkdbZHxMJv11eHiczvYZcoCAjjfHPzQudcybkBKZfamCZM9aNF_dOitDgP3ZD9zOewcSVOZDtRrzkG1jby1pHgpNSzaOiaDC_ngsSTemONqEuUL2YkB4c-H1-bdxgrCTIrg7u_T_LkhwDUHmektg1kBKODCPlGfNVsP8zZJ43ZJk4mkX5aUQlmCnsLmgaudShiZh1D94RNaYt8bMzGsLrtsi8aaW7B2cQ2Cz78WvVQVPL_zrhXrOJHrN_bXfX1eObVdYaInEFr1vBO_t7aoLJjeJPGgVya4WygYaSRP8ODy6-_WgKjIxV2AxH3xB6drdO2IXRRqOpaanDWkZ0HM0KbEMU_Z9Jl-JSi1x7fuGU8A7UIy6LB9y1jEbOfjSXlAAFvXOerxAwDoCaCJQLMFqxJtpEZxBwGnia7SS4_00-46JGgQLX5Bstc841OUl8wZ4joBUTodXV3KmZUqvQEOa8BJVAy6Y8Vdb3dxMR2FhBOrnYs9P_pUfj15nYIiBgOymYCUV3ZadvTvI81cydImEBekslbIOLrdTDWpff-1j9InqoiKdIQwbrr-QRwfUtIXSM7GvWugdIPvMyV-4mf8PlVcEs7J4KhvqjIg4jcIq3OlwiiOJ2ELHxslOBQfGhwZ3DNuwQfWxhm7BALSq1gGB1GHI2PotGqFg3Di5IMknksyjSS1PYzSHIJfECOKW39OIabwTWMSb_7tzqLjy6dvCWR7LKfi_AkXBEsuNc4AnB858ml2l11lQxf2LgKUgr_q_dOGTjnpYrgg4FRYW4DObrbQBGLx-pMjxBpnyrjlQsF5a5ouzVbSaUpQwUoQawFNos8NGtjbbNO41OJkkKccfL6ruZyCydIfhgxMydkoR9mN1U_X1iAAwMRDVAJXSl1Q839LwdasfmMR-0VKwaKa-itZNMsF6I_Yn2gz6xn5EfOIbQ9gFdnhATu82F_L5lBrHC3Q0mo5xMAwy4Bz38f7f6qgU6QpL1lbhIV-LowPvlUgapYMi2Bw3xoUHyRzjTRtMnLTnFye_oLVuWh5JJcknnpsVBYNc0uZ3CLTlff2-eMD0GnXnSH-PgcLgWAJSoDHhW-i6T9H_dcgOscsKh2fo9sD9oZsHgfsEYx49o4FcjoBnhBTuZsGL0uPiGp7EoqUC0161Cqkmqq0RQUxpdzh53PYdl-I0oa3nYw_NkuemCMJzQTOGXEavihuTqOVPBThTaad922ptMfK5lpaPU4MQp4tKBail6cBLVH9MbWzs2w1K7_9TNSz1IqnNua7DB4fKOLq3aZ5rQmHatl0938M8h7CrRJWtGpFwsjEfJguTRuzL2JstHORMoyxPPd_2spFGtM9tfdBV_2NY3M8Om_jhkBgaUkfNTq7gb9yQJAWSJ3-Bz1A-TnGh-6lgInSU4eU5AxZ1pKM6Py9o5BIgs0rvsD8BVQdmsCM3GSiwHESkc85RZqUuWJJR4AH5YNi3EyL1VI6FOJkKFifmTgnCwKBrV2PlK5yRS8aYyVnkmWQczzZrdrJq_vJBEDI5FBphWAjBX56rbgJwj-ED0TMd8EAmwe_LuMyXDD-XbPaAgq-Yad7NgwJ-_xFtkBA4MGhCC9WFcDMNVq4rQj-cezYzkA7Rl4_xODg8in8Lk9-Oeut3aqgo5jmB3_G7h7Fy2f39RUIOOTTXBjVNNVpp_u30MJXghOK-PE2g1Q9bvVrPWoUGjHKvzNfVpAkxfT-zR2gri95kzDP9BfeGBcoOSqSJXAkAV-nHuUYmyuI_LE020pI5-tzPxLsGrrWldU-dJZsZNKGWLYnl_MxtlBjOCY1rzUX3_L1Xobpr41PiCEo9pQVMFm7qFGcmQreXgAw9U93iCSYxygkmz6x6FAVD33GYxAzU3fPmO7pZcERdJhpiyb3Xrh-YJj_kYkpWhgWtUvcxAc0LLtI54CJc26sZ4ejz1yEwz-l-CUadKPpiDYysfhWluUn_4Qh7TB346Rj68n5hIrlXwOr23Am6BZ7kiAkdBLwybtuZkj17m9JdNcCVQ2t2WLmEM2iV_o7qbo9XxOnBqLOkEDgyR3Xodn3s-quStlx0cZoqomvvC7OS31ZtikPX-JUfK7PTpCMHcntDqDHCjqZQcERXM7mohB2VZ2PYSKjk_M7c4FXk3HP5DNx_TuQbsqv8ldELLpzey-SHy2qNGB49qkmfzvufDPLSuuvrazPcu6MBUgJAu35kKf1pFxpUIZyxElAaU8K6_yXH2rfEaUPtlQZ_UVhamWFfqnLQjpcFFWHa8_N0fImMKTkFIykvM0-3t9Csy0eO84BY-9wutmTzMwVbTxhzoyDcF13NTIE63uXIZ1RkC_Z9x5n1WSmrMQe2N59z2TGSroMDDyWxCtaqrwG3_YgkdVGVrBz5xIJSCVEFxKk4FHMdN7TeP_UVgLmrybBQ3olFpYgkqKI_8iqoKsmVMf6AFiVi-oPXuYVRnR7UpsjMVqMk5FzfRDMSCFWa3z4HOKrxqxq1HeC-0oLFvDDInEVN15B0Az68N4hDtS-Bgl7nmT-s65BZAHu-o9p_GQ60CgtU63qwNSvPXUFiK-p56pQ7iIY9mQb99AT1w2M-eNrIHuRQ38RXeutiO95AR-VYyGK-Hvgc0ywPdDEhVF-LQ6795WpzF7RwyO_MX4yDw-Clg2PjzmkwSjqL7LvmixexK5mHJqxg95e6mfoTloIqsoH5scYrr1QgCHznYHOQhcTHGidlLNzHhkvo2gZowk_cuzZoLQantOi9PLmX1VsWexgwtxDqFiihGxstPI8nznPaD0UpYkNnxFguNtKB5rAWK7lFFXrVtMyNf0K-UxW0Ure7_pjQOMjndYEsshYhZOAPqUyHyqBNtxlprG_QbBwfQ_wwDDf-22Vym4A-4AhxIlDKbqBDR-NhAjZb4gyjLgkBLcvkigr3b3AGg1ZpAzAe1BUnYrFG2ox1Uku_mE-X5tQ-ZnNz8hpOY5ku249KHr3eZfupJ4X_FDk_xfU56mpEJ56upf8fc5Vh_ttVMjgw26jPlP5iFBMR931FngCjPOxI3jWnaeRgUf_FBhnZ0zfb9tuZJIw4kbNwQ1e6643eBQGdhekPX9HOyBHayq5B87gZxfn0Y1Jz4KSgfekE5UKHHwrLpbPFMnzqojnIB1WXSSyseg_7j1Aqlh3DXE2yWLwIatwFl7vTPGJXfG110OgKX7zelH8XSeeaxPb7zRH30O9-vnmooBzEhZVWSetDehJ2e4WIP_jj3lYHSwnbIBy1ia8lKXvE88CrhEfCzmw74Uh68NsWwxX2X0cxdXHg_Gbph4DVetEOxPPRlYpG5wPmMj1fwrj6jj4URwOMqXjVYJfBZ5KBU9zWTfjYelNZiEJpXR_G6y-BopCoZWxokfk5eeEZvGewTuGl0FWV8Ckp1NiyohKC3DHLSTpjnTUg0tuMMU_MHz6Yc54dsn6OOHG35QUWk825Ng3F-9J4_rkd4IzS3VGY-eMlZpfQMgLoHm7m0478Nf-ZoEOOZPJQT0tgrPh29RUlbRlWj1ZDkpYSEOJY_ak4C-6_D5EEqtXSR1L3HRJ0mtxOQPd7TZ1WS1bjN5pj07ETnh2U578pq7S0qsqwmHhG114Y3xh5Wdl5zBC8_0G9k0u3RFVcwA65kbZSOCoQ_G1pxYk2nqpH0WI33LIMscdwQo2EV-IoBxzKPCf8_2vsBSGyOAtR8y3HcpvkAJPLqT914fHmDjd5Kx2N0EweOvj3OFaeDOSIhcLu_aAzuFTW81CUS0j59lL20GEw6bW3wNGURaZiyduK-HgVVU9HoQ8STRUX9YDfCaMBm3ddqCStZ9cSZAXxcXqBZ2Ah2ZAu3VXd2DO6VdAWNx-IcmN2QhhXHNQnaVRHVtmA9gYY-PKYG2-rH_tfMQxFQ7eZHiVI0HBhmXdaLgUBcQctpqb2_jsR9fE1ZaOzOLfxvqM9CeJF0Di7qgIphseznPx83vAzOlHfypbQEtz1ME4nUvk0hN0gu30SU2cCuPRgFlX4OWvGmz5Uj7JG-E9DhWZPk0vvYSjb3tcfbyN-6-G4Vmub_862B1BVOfuHUuuGOCZ_2IexujFe_naks0poCE3J3tMpXbQvJ9AhlRZA1gV-aQhIkzrYbf0mFp6rRI2NMigDpySSjGMSJwHenetKoxocu24_utS-nWEysIxI6-jAcTTCLzDY1y8VXZX9jShN5eHGk-n7viUaiHtcbQXNo2HWhKFjg2cE8hj3-ugQv22otDHTcVMpOIPg4Vj7hq2LMj1YowixrhPRCt3_EkD4Y5TtjkSmyd-1hgihW0kQnBCnAyggoVjL2ttlrRZ3DwSxAI8-3Nky0wSNr1UB4JXvtfZFXrh0_3oK0VU19MD67uJYgvUmOFEw-aHQrvTcC6kxuQsvJ_zNPp-kcK-OK2735DsXBJs_75ljaQgnfuSx_mr7OSmR94TjKgspZhRl-kv1p6fY_DjbbW85Xcf8HRpEUCRjdesRCqJ15xcBNpl_i-f_sErwo0UW9NxOhVDvlRj3O3xUuu--iZkpePgEcCekKhMFkb0jttjvQ3mviy4UffGa22XehfqkAlwCG0kpmvHNE6fmzC43zJaexQbniTIqCF308gXD8xpDMe6w5rwqvrDB_o39Ow9-Rg_NU0XkkoSLsyOr14zgxy_EocNpUjK7F37TE9yeNklZkmQ89rsHUyYFEvLTP-cjZlI8_eWhGKZa6h78qG6l0ORaLj7AjIjNSQoW73gT4x43kTY_qsqLG47kXOE_DSNb4Dpt38ZSUS4ROH02gfzTTje1uFhM4aWQcaTcK5IQUR6y8JsZ59lZj6r8ox6h9OCdomrPH70lpr9h1T1tH26mT4VJIZl5CTyM9bZLVzDTQtSon-xVE3jGkCinaj9_amuFfTQqCoJy2S9Y2cCHD3HxO8BmYH38eRzSTwNRSg8F937vKKfUu2wsEqDVLunFG66yLbpRYuECTlQ99PMpQdDB-BYdJIaNCqfgzYxCDxZrjAE81EFwzT66tvzVLTN6glDByq9F4F83ngZdabTCpB9nyHH2GGVOyXFWuaEtmbN3nH7nvfGkmfPWiKzKUEw4CWLL9D_4MrQFsSLjFrn9-HcNf33ETkqsd4PBrIZCc0p3ovOKNDG4aKM8vrWJUM1P67rNz2y9x0KF3lbnFjXea8a80H5jlRHkZJ4PokLNT8AB47tOqauzHGrmQ_9F2o2AO-rFfP-QSVxdIW7NzHascmXFPRH6oiqM9FpkQZcRXJ-eypmmunQH1gIDMuLbseOUEfprTVvLS31yGFB5yWB98I6qBHm946u6N4O04Y8gKFOgvkINcz8NpMrAipNSQiZdai8-aVsR6QQ8y7oZsuvH1mNf_m2ymfkZlVWAR2gYI50hGwgF4MC3xWpBnVSeiZwZiaG54rDQ3Z3m0QI_XUWz5AoBjenlSP4kyCz9_ulaLrs31oWuGzHssJKUKPk0PlH-sk0TtSp3MuBf5lGtKLClaAxkcL1DQJSPf1PB5wcoDDLw-JUuOd8lTikCS7n8a9NKRpCPg7iYGxQst3-PigdDIug0eF76XRQYFWd7shEDazKp0edyZgUt-DO_jyYd2aU0kCK_fTz5t7ldDdXxV92fBYTk6iadv32_noGPOLe6AnL_ubgmUUW18cjL3CstdcZwlaZRIZtCaw3yRLg1l2cxvxx1yffhXktcBa_lrP5sSbchwlKkV5DXVqR1WVh9f2d3qxvGoWz6IwbF42Sp9H3D6VxJenjZQNkyfGP9y5PH8ciiF4_IZfQKYidj3DWRAD3QX0jYJcRveVWm8ndL6EWQbmUGAV64uvGkBCmR0LRW6cafCT-eCDW4tbwBjREFt5GY8tysylrR2jOLP93FY3M-rBgjZqHYUAmmTJ0BrHqCg3x-Kelw_T9yiOydnNZ7_RlEmvNUaEEjHDbcx4eBDbVsVSN8R4km4kSP70Uqymdao6KOdxlBmw_5cWnQJty0luK6Wz1hZP2JAxoM253H0DhFL8ljqOA73CxwXHDX1hNPGDoajZQ91WI0MPGMUmKjfWmthRLPGXeIA_K6sMeKjL3fKlBrQuV4q4QO3KPMJmBKP4HKbXqOTV-kR4_0vXqBUsU-d6PESD7iaiBMeIRaxz-Tycbf0I1_IH4ZRSKeo5bXtd7vy61DCFlh54B_m8BOgY3bi_WTiSyqVnzpikLEqvoqNdnPEGvJCZbZ733m011mNS7a8X-IgHnebd4RXpS4pnIGFWenIAVQrfGe_3GEoSDjTgh5OxNVblLxmIvGcWMtnMUtbsbPngLynuDoFtuASGweQtnDqnn1sF2sM0xQBVAKIq0LPwD8FARgxW8vjCzwna9cT2PiUbaJlcTCwdvBZfzT6pLocwdIKNROKdpil2-VCLbz6p9tKHVwp7Fd_Y5lpFiyptVtg4wia8kncpvjQgEIfq8NRis0mgRGwwF7ZzGaNHWlZRCm9wCY2IJr4XVRabVbucLhw47bvJHdqya6Cw58Ge66b1AHKLeqgWwrdLF3XMewZmweFanSF3SrhRNAtsRm0sQh5EmKeOi74KMXO_jxhwmLUP471X0l-i6MxI7dyoIIXtmt656MNf6YV0mSF9eJQff_j2dmyTrsKpbYHjBC4_IbuXlZFCK3QCCjo3WILX0gPjleVUd-M7lpABoT0FNsVWnUlLwwgC7jl12UCD9HRo_R4aIsKPph87Dslm87H88lyvm9KqACpcoACSN3IE3-z_szfNkZMUNKsIAPUrf94dPKM5v6qvVGYsp2jwRC9JhOH080p80R6kGmbjnOYFYPqG-HjcEpuEmxxLEk_UGATDh1FreE9URH4SL1RR2qtgQb-7OI1k-_KNRQhXfbFI-HvdwpOLpEQXqeF4M17IlFJf14yVL3IUkB8WLKCkVb0Yn7w5EWYNDWDgmekfAk7kiWBEufdlA63J9j8ZE-Z4CkLka95jXOEHx6m6SAhf0HPncTYQFkdSSYAzhRzWdngVXy-ECz9_iTWOv866A3KbrXDyIKnPJ64yo5ekL2XxIvGprS_aKRy8SCn5PHTJ3rn3oa9KcQTl-30eARhZI1o_k8RSKBriu25leA5eq8url4wVC-P_l4MWizbfSuT-oFdXYw138QuLVSygbp7VJIVNw0bsJxHzS9kHIFwe05WXx8DtJIhh936eWNS9sTCBQQSqs2VcPPl2gSfGS-gYf3Sf0hwl8G69W2-XB4b-Dcnl3_kAlXCd4LLyEbGoqufqQKzYuhyvA26aCKeJcdOysQvu6LmltRFHwuqNLP8u_wL__wDAOxfOgoNTzEKIzxCDTygXBTLoLSpFZbrjTtw4joXi0tm2EM71lEqiAkZrh48hjE6rc_8JUgmxHyw_cPZ1Myp1ZYg6hznIxlcVyKaX9e1sVS13G0cFQ8v2sOYoxF6mPV8eed9E9c9pB6giKLn1WkNgOyZDzLWNeXRV_F3CPvWk6lH9bxBNFxGt1cUXgDAkI6jfXuszdn--uJXnfwFb4sulchBVvHYkFWnA9ut8Lrli3gqeL7RGjeLqwBT2MI_99vz3AWaXhrXtLkULDXiTp9hsKum8C5bU1NnEMwh2KUbS0li3tK7Gs_Zt2BY9r4Oty7SEJV24n_owqOgTm1blxzr576OmHleZGbQIHMfRg0OMF9fQyN_P2CkIe9s6kSj7nXZHnuGkVkX-b7Wu9Lrlnl0b1CDERYNhHqbfh-2q029tjksQX7WW_ETR6ZHPFRNVI1N29BuAeJaikBxiHSAdfEw1IezH3rPRNuHOLEc6GjjJeGIHTrWBfm1E1MKCA3uHdSYxEaPGFW0iuxDObAtRuOOSSSkiwhMYzlRKGDXwKFXPwaM9bU1ZYVT_bc8WigXHoqfcVJ6rdannObIA70s4NU_nzQbUT8gVkL1oQli-Qz6b8JHM10xfjzdqdp5dDmxlHByA00RQot3PN1OocFF4mUzCoG8FiFGOS1YqxyGxQII-tZOtIPDabRz29nt0kewYvhQ9czuIsAqkT8o6vhMV4DGvaKX9XTvufog7Q9ngwJqM4N4G4ArMpeMqVfJaBk3DOwGK31yZt9xQ2_t5EV9rsubGWmdAY1DMMkbl3xWB5EO4-_7ip65agTdkn0BSP2aum9ntyplwARCS_hQFxnxR7b10eGdYVSHhF-eRuzRQxI6fq4NQexcYgQ-qTkHrNsUuus9T3U9QT8PjexwuYr8D7DheTIcQxkLpfKXBxDQ47P_pXNekRnO1OXX9YsJMRJfO6vKufIyYAdPaRmgua0Zi3mZZ1dDmIynBaMEk3R7iFLskGOul_sV9iUob9NyweLi8LOsoJMbI1Wv_pIs46jXKAwXAGFYLo5NLvgFqXz66CbDIj-rS9ziNvH4jqUxyj6TctNRa_AjRG84re_jh3fl00Xeycf2DpDEod9eG_-SHZuzL4Ts2IoazNbYt7Jxv1i1xR6MnuxWtplMqjNVvyjVYR1XLuMTBptpFjsmpamxE2MSnW4hnF2xEJJuuoiv85HhEz8EcaLiIhExf576d4mt-hWmVMLdiQARNC7t17CpNev6f8Rhw7_JY4dIYcuyY861w7zL7eXkee_CtCC24-1rGAwxvhiJQbY4WVwUHK3gOr_wUsmBy70e5PIdH_guFC7eqqe2W4IRRPZggpKSZLmSPh_1qHcu2Bulx87dPu18WK01LL3B-1rHgxU24woq3oxxBPxTSyTrtXit3LiDHoLqNPFuYey6kPTc6cnlNVVOW0dbtbNYwtwswpCLaPrGDgLYMr3uM9BsmNN7yNRTh4hluMRQy_UdrjmtWTPgRxgDJjjFCf0jGYREvXAfbxjjRVx2OXfEM4vDI5pUEOlRbCDNXhL_-nbsae81uy1f2_FflQP8WqMFhgTz5FxopijvIxzbbkK87lVpj3Csxwd7tvN9Bf04M-f9mPzhoxN9cRSCj8jqasiCjc99bjbU3Z3etTpVfJaThkOUojfQE6u0QktXdYywP3spEf5NvC4r0mPGN9wqSgMK8sg-Kawn0k1rCdVM4tGUkxXHFIPcvgxiemPgV2n7qOSnMKdZUgdItYSNRhW5OGg6vIgB0sEwW3ujucm_iNffqIQNbRIUgvEuZ5__BF0I7EgnNzZrQ4XdK87-Y_SVoW4Fedr8grUhtwP9ATau0X1YWwgIWF_sYhyfzabs6dxzZiencFKA4PV5oYwJu0zYzqCDvImNoVkar6QfL5a1JbVGz5FgKf1EKlBtIYirchZmMQpqv0jHderbepIxrjWtQmr-RWMTir7vZi09nL8tEwt2HEbKzmXQh4wJEVhSwiagxXsgEHT7kZRHx1t2VVib9HBa9F_5JvVwbKZpmdeeUw83kjCiINAD9qgTNtJebxe4TOQcHHLgxknv2dAJRsucAYixyeTeCRSplqruVr0JMnXPDHoEKBKZwg4RBNzeuGo7Usd5Q1cOGscGnLJoVfdowYzGTYEiAuz_phhs2V4EBclrT9pU_P0gda_2pS9WJKYnGBE6slC1U1HQK6I_EyoayojmPLjZVopcOkz2vwTp4_RGLor-MzDu9Eb2AU6nm93OsxSTyRzEwzoDdUToHwUm_docgO5T0vy4mUfPvFsUZZnGMuPy9LLr1343iOjWoUjrN9g4-MHQuMmUY53YkXrybGxTvL6UrApdoZsC4M-0m9pQtyHF7traJTSzOVJieD_ALTl9hhROoQptoK3H4KhhRx5Wwp3ZgQaIcDn2m5bklYBaxid9Rdou99Ux9I9QU9F3ueV1AoBFRbBW-uTjFa_hm9orelZYZSPNR49yjZg5QW8NqjQB44AMGREXOeBYfPPTz8-8FOX7N7MUNbBqtcfhDV3srOcds5D2LPuD371zJ79ujOCaIZv7bEHJDhPcDJRQ0j-BiiCAfEjB7ITQDPxIDPrOH-A7c_WY9hONMb8IhWSLr-OHQbAQU9Z7lV840VivElYooZHkOwYd7fsDkPBg7yJCyZ08I-SGaRFAGrY98hILgW9lrF6_eB9-bmcN_9konu0Jsk5LKmb2pgVveiba0-moiaOpYevHyJ2fyWID_2VJ1kdnGf-YvBUWNPVcTp-f29MIlOMEQuWioD9-_2Oho9l-q50ZNIC0hl8uAvhaDZJfu7IYZQ5lEYnsubhFFoUg_kuWOiMCdYoK_T4l4CMAupZxVnvJ_wwV4eTVRCwc8fZ_Adc52msAy9sOdvp54y2PQpqWWyjtVvryjxvNGzLtxPdOAd3-h6421xn7JgIMRj72eW4gQFXl2uib-Pj259iGGuHwmypyfV4bRIOWXLqKXbTHIwwMClWaG9vmM8O33cAf8AYdC1pZwwkXV6MkKRi0kXJNoA_evpeCE9wRat0JD4CMlYqt523AUqhfZnuVpY_DCzpWxCxkfh6tP5VHZC1hrZCiMNEw8BkIlkmZo00rg0Wd0MGka4fj0YhDVQQHCjmosEbV_MOtmIRDipP-JKQpCR2NE535esjTEIPO2P8BLNJDO9NJUgGcrF4HbQStujEEBh-H5LBDZ7afCyaylqtzm7F0HnvlFos8avZvCOlpusucVhxThFuSho1jkhFgTUybJrSE2Tq_upvxv39Kn319x5rjNJyQArjdwDupM7kgslryBi0rzfO2iJoYsywZCPWF_UQyeq-hbinIZ3aGnt01gDskmpxwnvEm4SGX0FAKL6SSfWVzn_HQTSiAoiyeIxqnrJuZh1AQB45IDAckpfbmJqqvvV0Xs924o1S_OxI-f71FofxdW6nJ5eEx0qhpovgA7LMVpYAnGay0tUTq-IR8U9lb2qcC8UgvidQxdvg_mIii2j-YB6AZIlS3gbSO2lootR4Q9I9IVeEegAQBV_DRjNoD_Qi8X9EDH2cayZYqX5pNHt_bwn5kJZ-aTgxoqTYHVBUb8ktGQoR-foqdHR7sT6Rl0HNLJfwU-_CeAfUeJUSCggYT5i87WDmFTppn5B2KA69eM4RlDdO0yW3HdxL-RoCjX1hDpJKT76iQXhURPQo2PqpMacMpuXwaqVVnzKU8j1dLFZfhlWWWcRiq9hanxcLaQLaXrgFtKiXpO0rVvOQEKVVQGv2_hDXihK4lJ2l8xvQcwdT7tZeSOk8Nyw0MDrBq3KaAGTe0XHGQ2cfU_K25VX_Tahi4WLaLOsQknnz1nqTOKQPESCTwLtoM9fZZx-MCFo__k2was5N1jSmowWVDP9subxEZ8P_vJiLP4XpTpeQYp53TOwvObiFxvLNd7x599ooRyjOP_dlKdrgsf2qUZprgE84Qasyxc8yZSLUUisnNVBdV345Yi68Cz8I3n2ZnvL5Ytr0KaJT742e0LWdkMNLHHAZdvdNUBUY4YVq-UbmarcPrhBBPshXle1fPXgj6jQcdZWrSPK6r_Lk9BMIqA6BxSsfne0azdYxjyORpwBvxkEW5BgwssQb-LxhAlV2pPtql7ZvjOuodc-RhpfNoR_GTWvtI3grIzpCEc_3OIa15HPkcZKBu6YAyr6bcNkqt0JaR25HAD3w2d-k3J6_aWBIp-PVuQ1AlSwTKjqORjZYsz_pocddWTYJF6LpSntWV_hsN-Fax6yH8zukvqEzsoS2FlV1uvWpcsN1xAy1HBvb50LBYk8yydlsXgL_jKffeUWhl1ZRL9skwqA4wPHgNk9PNiQrCO3BCNntCi6JYZtYOb1j48md7WvBDWc9QCYSGe2z1T86NqKxWRqKX0ZE21WYopQyz-IYAxSV23kWnE76d_AFE7Od-aF0qpqpnxedVP5Xna_uKsmVW3NMM8dz-Q1H8B0QStUo-YI9SWT4Wq-aq6esMS8S8fkzMXCAEvWzytPUupFT4iSFMLTGtKBE2ZthDZqvunAObVdqvmxbnsyOg0CV80bGyUDJdDE8VywgoYdTICJt8UB-27Ndl5zddgVHYhNHC-nSV71DsTEg1smkkLQEwtLG81EyQd0iBifWGzSj2CHCxqFV4bsxFKT6KgNoKYOl2kjL0DJDAXpEfVNHFc8nKdlJ-E5xcTum-NpxTg7A7Xrzn6bX-hHITL0L72l8-E138ay3Xb6TQ8GO9j1KOaHe3c_uNsg-0shwHobZMPztkmjkvc0meSn3ltWEAMmLXGQ-S4EcJmvmz9Hv2X27zrS4x32mxGkio9FORCB5_iIIx6hNvpqKGahLRmCr6cOh9yUn5o-ep4oiS_LAi2KMniHDPoGkmluG7spN62r3tVIaSi9xS0ULjE0xISZNMH7J59k8W4GCLyao9z8qD9i3Wr-eB10KXRND4jHimwqqEvl5yWEJml-S3zlvhKX0FmFDtjB_LB_qY5p4oTrJiIw5YwV7CCFYvmkVG5wgNW8SbXScYVN6gJWYc25PBsBJl7Y2VCrWxIxYYADG8HZZBNDH5Ujl2_VgTcWWOqMzAkT3D4QtEX9A2CJyGXiguQ1cKujQtt5KA7pm9IPDV41YAULLdNK-nCKOFLkaWeQLrsGPwvPtQPKZbOk5K4wmxXngu0WnKsNE4uMiQtEGFTmg8cS81R6Jo4XQCJEjpL9USj2-bvND8okcrAZg9cWQVcF5HCzxt-Mc85zE-NlewVDVhyViUoOnqxy_BkAgeeEA5l-p4rCIm_7Jgy-9oHssAbydiTMdTNwCHVNz3kItjxy2nNrkkCmp8YTwY3sB9yp_GohyQGc_b178BQ7iXoyIdubEzmB5xoGEv57tXPltWDVcZ62zkZpITpUZ4QB1RSadgiekczpS2aK0m2N96VKj7tVJzi6MZ7PSSVEBJqOqqqbGgr9JcVXUJwrVeRBgUn2Ru1rSQ9goac97YKY4z43XdSXtlSAbnulBJwJ1E515EI_4HE2WhC6YFKxMNgCcQqRVsDWklvbjMvV9xvvt8tf7rRL1YgruQjetL-GZv304Q3muExD__Pr_xwU7s1lLYiPsf2CEeYuWdiQd2-bWuWiXoYnlkxPxyjlVWAQyifPue-5HYlXrcZasWKGnJGiXsa3_vhf7QtRF_KTeHRldY-YvsgFfj-Q73AFv263iZnC2xEVYPOKc5thl33Ogr4x_qOPUT4Vx2F0RiRSlOsh-YImNVqbN7F5rbvUPHua1wJY6ADsCJH0Y54Bw7cWXNrSW6ylVtROACZlX3ciG7hhcgIyVfaisIrXVwb1vCbDlu-Ah01WlZN3p3d_KCpBFZiMxv9paPoud9t10DykRtI2QKG8JOav2tk9gyCG6lMsjE2ZZ5gOisIbh4u2Q9K3atyx_jIdK6nr5H85B0wxyic7rYaxZoDebGVAJ2o5kf_C_Yx14qIiuMStAiUS7e3r7fSg45vsV09ARiRg9gWlkUlqkFexxdp2m9vTqX_EWHP1SLKdDw54jJOoyOTws_WMZOXstfWv6L8RHz5f6VJXk8UNfVU_EIn5pSv60CuTNiby7jQUByQxnTFax_dWmYBg1Evqlal7Gl_PW3m9IhZhFE4m5tto14SDcfZOdvx-YQfdx7qz3uKPPal54ez0WPk-Nl_AHORXh2ehFF0i9jZGGv-kX2OVH6qC79_diFCcx6SRXxUbC0NN7GKZrNNuvVeVX25230TU8KBgopRJPplpCaDuWMtInBKFGB_eLFiQnY75cQUECZwsWOSl4SwesOS3mb4Ehv9czpGeL4mNdXS4RQsTIRtqDnIu5w2vBEgaKzxO7KqqVGu3l1iXoq8axrBK8RjMAy7W-J160liTi_29iQpSu5-dV2rFWniYbIGkVsxD--0umhkiLrdYaPccbW_keS_MPH6DvmhFqItJVs_nSSDERTWzIn_CbPgRUVOCvWdkKhCBa8GOhqMkdFwa8Gzc2hs8JurjcHGAoYgoISbS0mVIH9BdccJtK6w5uYN2jHpcYM8V6DhLxy-sg-unBLSSaz9ztVTMarjdCqdEMlWExNEWjiZMsQfS-53dsBTIlmihB3DglLpLJbwoV1HC5P_PaqmWphSHU66uK0fPEFw1HziTKBYRL5A61oPok7ZIEIVtntR87nRjkUbY7Ezzp0qTvqo9SrQ_ViCiChTGgYfhK-FMfHKDtfZnTiIsSAam3jrCJU6GCo7t0sETVqsBGHaLhEoQ3t5Cy7zLT109WTT4dkHH58TrZeeti9gK3BBmUzChvM1MZvLWCwVmRAe9OFFM4TDw1GDKuZl3zTG5Ai4OAPvTSTabgfLJ3qqwZq3h0FA6ZwhRFnvBANfn3Ax3udqc0RCshYqgnpXY1r38gbB1GgKcjBQPTXHJTANxcLkvu0biCm7neBfKyOBicmFSdoS_4Hbq_wMSPlCInoC3UNqT_GmX7wpaGMGNLABZg9KYrQ52NdtAPu2664P5pLP8z41H5EJiE0NQp969QsjnZt7414eYQVcijKmscRFL7YeekHhgpk72ZqIlb-U53CGVTwgZLfZZ6kgNOGyNOlqJkA5XT1IC4dNi7CbPVx1M31Dr3cvjnMVptPw9fnWQ0yVvr7DgRWxAwFbk_h41ujXrCalabBWmN6tE3-PknTjtoc9odYkG7U56mVFJKrXqA8UbvDmwFXjO7rP5AsbXPoWQYxmb7Od16kVyAkICfyLkotp1uXfbEdHI8vCBCtds3PvXOQMF-AEFzf7DfFOhTbwVFr5F7o20s5iOCD2Ypu6yy-_maOa5TSPJC7zRNG6LdXbMJ6pbCspXGDl4WIQrROUesUUzyg9dEWm2gsjUyTvhSawCwcDQCjKE0qbBFOzyEIjJxyQ24XDc2y_n1CzZBedsZpi1huWoTLXrgyCoMRPQTOu_0PxCGjw0u4TxdUma7KwRsAlGv1lb0QlstoVGIkioiMaW4R_mnnMcJrZedsjOEcyJqA2246iGI9xnjhonHzbS7PUbjwzlbY3S1mucMCvSASLt6dWWDfv-c8BEt5-xp0R0eSP46CwBGGidBkAjQg_AskjUBlYn8AQe3j6m1ccBkI9YrbI8p9VIhYcziEwhQ8Ii0k5U9zKJVY2qesInIcrdmoN0sk0B4Z7K2DnZw1soOOk6Mgf164aIJKGzntl3-gvkoiGihy3ZQ5sujfbXOY_9KwUkLewQ0UdMlP-no29ckc-FS7JITFmSDq76bg_6NcrTCQimEwSYI57wD0x1RsSxdvlo8jkMIsq5dom434zbBuoD6CacjIPHsE2tP4fFVGg92aXs0cdkiSOzOnKpr58RuCOBu81JqOYVA-XrBPHz991PMxN6TF28Q3dD2lxtoImOIoItulXR0mleEwy2BLAcnE--CCkssZ_rdk57qldBc9E7_0zCc9Q8uF3CdGxba_9LW3MdDynbNDjL9LpELkU2S4lrYsoVsu4wZT0MPRptTl-6-e2s0vBTMDihaOgPJTRSxXVOTGRCrnVXqufo0xX7oOmfk4hp55J7wz_RqSUtZ_V384dRIkqhSO0jT8panqZf81gOKl56rzLuw3CG3gbegzrYVABhAQ0R7NcR8FAh1PeTbVMYs6Z6weyBGSjxu4U9UacO9DIYdE7JQanjddWRcNudhJC5LI2sIED93JFXIiG5IHgJjhDFN_S1T6M2AoDkRjYhe0IVH-moifvP9eCshrq-WfZWi9ZgzAN92qUZIE_iLQhzpx34ig9PnlUDZUheJbUneg9d2Sxl8NGK5IZmOXVoJU5WopPoPMUekUWHjfN-2p3cXo_-oUvJa2AxUWGz-35gtXb9ZKOPD81KvB4pwjv9sZD0dQrIje5xLYIFYSDBFvd46hWwaQP3sr_BoA6GBL1iTg7GfcfWP78jX6pFKdwf0OtdFXCAoAZt77XufJUqQfOWJhzkQH6YzMZf_nLLz-ZPw-uk0nfriBbcNRY4MTzjatRufLuFXv2KI-8NVyZrNKyiPijkkfFFuMWmGKgZevWj_ZLny0ilUNwZ5CiNkStCqEIYEpn4CR9ya0zHCIU0Af8LnfkeweNWFCIprotP5WquvR2gL1UHsbAsJ3a_W0tS55MkLc3rzWSIVLpuszuN6qHLZEIQX1V06Pu0FjT3g8fLf3Xz42Flf73rwGEUOjePNFdGYMaWBGmtKQ9WiBtgbYm4g1w7fDHcidmRb0tEfUge5249O5uHMqlyRRnCXsQKbbM0_z08aH3oZuNJQylUzPnci7r_GEF-YT1MSR9Eh2ApJh71cI7kx2Gm_t3_FwBJMcwSr-lFv6hBus2JJfWJg-VO7N93LX6VJ_yf428giCB2B_oVWe7sVjAX6dKI7woCGGTxSbaHOYbMS4vQaIOeVmUIAUhNEOKt7dxV75Mw-2ufrzfSaG0ccmGfk-XkUNhF2JxZwUv59bUojTwWvag_I2lX9dyglWferckhE5EYPwsSuMbMaXcsnXOumn7OmuxWpKXxDR0oKLOLRqLLpmITbYIA5Z6Gf2Pmt9ppRs0fM38tpS_Yi097r_nMKr3KflMNNJfiMDHJIANnXyjsKtq-aKxdc_GCOwBeTuAj6rr7_oNfuysKBKvhlvF_VrgJUOfb2MfBeAC-OSL0YvWk9j1c9naCNG8DSDrDwF3oP3Z9_OIBaQPZMUwBKckoiIVbGFOqaRdRo7pUCBAOm4XcP8VwZ_BRUgfFXiQYETTLnHKnkHvUWeqYL_FhandqRTn38DeduC2m40bfhgLDYTEH_PB2nb3Iff_8zW2pbBVG2H9PjzesYTgBrJuAhtFBZxZonFO10KDuL3E6n5g-h8LPy6CaiHPJs6ZPLf3t_sBPPxuz3dX7c6hJ0K3l-hKY4iS_GAv8DQ2vR8zPBF6HkG5yB8Y91qF2SPuU4L858JkjasEJmij_QXlvI3Ylv9L3Q-PkcUsVsmkfzQiH7Wpxj-H_MJsDmHjHUICboU7oj4pQvROyy18QcthicTERopuzTKGVZiZ0JcRnaGqtYqiY6t5PbSeAsZFsTNMEbVODB2vYzyVtMVMNSkQO7CuGRBUV0EvzAi-5uK-5oWKjb8BAZClxPLYT7YwDz5Hm3A5WJZh3SCwENgB7FcxVZ7-XLPxYv2A4pA_AnGREdq4U8OYJYZHMEyK8aNYAccHsHvxH2DewcmSwoHla9IDxfWxvwEtzN63EGMWwKAVTrtToGhpmm2n02amhVXxkZwWG0PHy7HykASOyap2z9xvliYa7gI8cqL9o4bhPWqWsgnZ5_iTTJdDErNL1au863clovt_3pFVN7AtzfI0vg4hEs6uuMS6EQdtSBhwOY4znP3B9GeNPvuhDPBm5YUbqM8E3zsnGpNwJJCb37Cqqa72A9ErzD65xvcPDsQQyo2B64DU8VB747rJH33pV92gNm7QHogNqdTWVVG9-vbWh-QLF_Hh03tOihlITfA1lJyew1cbQIIVQaRZMbaeqEYf7hxMzSURj94jFUrcDhIiNPA-ZwXdV8wBMNDTDQ0uHL1bUgISKPIAEgzub8teXqQxsTIhrj3glZXqaTIpnb0UBvjZeUt3j5YkuZyxWIh7GixIKfCdPFt_USyc-LnWwPO078W61_bBW6DqIW9ApDqHudB37ChTRB7Xr0vjeNLPkZQv5XGOeCsQji-PO8aaMraEqUanN_Yt2i3BFul23uaIH3qtEPbyexJd-rGsTw_TFbbGf6AXvLUDN5VYtfsT6ek-Yvkl-rmhhk-v8cvGrgEABp8fdrwSHW5l1fajWJJtQl3AjoW87tiAV7w__sZT1FqaIRz-laVZ9ixrN7VhpSQtm1IQuz6UWQZKZgtwEF4S27TgbPKYoFAcugjx9O-n8phHt9cggwj4BYje_DaeA5Q8kIExZtqolWbSFyQ2TKmm-p5xi90SuHsgjNB1wfebGlwuvjVYdGxE1K2E6CBnTXTGSUF40BWLMf8WpOTEov-IgV3VP52J7kl7SbJDWISnjgM0YGS4ZMaseN5DRQnTR6HQh3wZ-THMmTrwmNV_PcbUvFgnn-Cvler9iH4UZV1qlhhFav_q_QDDm5uFsuqrtzCdLrM0muBfGsXXwH3cJrj2k54L9U2iPW7WmH3SGgxGwKOF8rpJrjo-Vlaf2PWdbk4PrtWH1oKsYXKZld6m4cKt2FMeNujNZZu4Dw5fzoe3HWXUSccQyf6eoKqrwj18oGWhxEWLFykwI7VgCR4qzHKF5mJ58aZS0lwG1s95N7unfOq2LBDPbTo1mHiE8lklRnCwKkYA3IZufhd_75I3Rrbz4p_W9MLVZKj2fhQbKi_RKTie9O00iFqVsYwDYWmL0WTh6EkhHczNVLuypoEAPNHV5KpoRyDXpRqdvXe6PeZ_Lp_M1xkcvLpfZj996wV4A0Vb3pDw9GAnrcErbSJiJyl8oMIagODFPAxbtiHzVsbp8F42oXEZXutMpYszaZF3ihRuK8bPVK9LD9Jr6EW-n_4NxFKn7EKYjjCLHGUKCsi9vn8gsf5UDJlmsmrm-77t21Vn6LXJTMRLXfdzdDp-d3YBWWmvYVQcAoFuwsCTMyg-rmkLd20XuosbPEoQJFUefQ5i74ZD2kqxX_Cx0801pUq5TNuX1mM_48pzJiY8hhGRB7WUAgd0Zihu_I3y9dYv2uEq1W3TJIT2Qtt5evYYoBLHJ4x6UVCN74y7pciMqzlvHsZyF044arZORyAWo8EuLo90sQ86RfBZARVLlvK92g98Xi_xCaQ_XWSAacOaXf5S7xMo7FEqWyQQI9wHGYKr0NvwGr0nUowjG7IN14Yo81OuoU2JelCpyZdhdVYyDwVW_R_ZRYsgtNhSpA-WnUXJ1udxrbdfnWSzrsRl_bgC8Tf2NkutBkq6VHxfaVAIOadA-VvPERZjoTUStll6KhkXwbVgLWDJwUiJx5fuPJ99_6NbOjtP7pOHCLPqrmFsm6v6WW9Wl2wLmo-Xz3d32kpckKRWlkPUIPv-QUC_gjnF5xHpyt51gDngPKwYCjUSqJXgMl5toZ5h49ieSli7pUQ6FcgB1r-LHfUsVYP0ZbBAhcFThta3Ll3NxPbhRKfNSHoDdQtdMOeKR96q9JvdJrRm09W6PJNurhQ3qB6wzPMEBTcjxp2Q8lhDoUzX-PRqMjuOz9MBY2Ev1dcsvlxLw9PIxO7dXT9nfJixw359SkosYqMeHzEbDgyZlBVOecQ5ZzeFQH4HFQcjzgcFYE9id9-iIAFHh14WxV5uMCP1VJla--YeXghz9wvfw3odUC_dBf9NoAzKZH6cDxXusgscMYW4wBCoLUbpW21oiwn5EO1_PpWRJIJXGdDxPx5jrL2pfXlTGUHC2NmXrDsLfoXluyQ9epmiPIGvp0XZb_vn85OtSd4T1THDjj9CgtGvKJbAh2iJcbl_w6QXq61ALoaElWP3Gcpki_VNI_LhMl3idfN4A9UVfUFjgEC-2n9XvxrjowtzkZDZpTqeuQddK945CeWuNzUfQtJ4z9-RtrLr1RkWqB7yE03BDrGJFN9bYgUzvfTNY-CFuNbYS5S7-K6pt9WNnmPpd_Pc-3LuipWE-WovdDwLkHIv7xvIlkezqJ0u2ycrWnvtTA6EE3-MfUsw52E0wiNfKZFDEk8ENak9V2CLOiAVoTKzmU9xX6BKl2TF4s80JXTF3ucc2O0D7whneLw6P4v3AsaMZGCff1hkAgSBJ_8jDyNMHbGgdm4ycHWkDJex69cWZq9UUiVxlpJIXa3ASA406UkopM5fk_Iw0Hk_Muu2emXxY3P9Yz9qxhFqwurHfMLiWxUr6qr8CbL8JCPauZO8bkNM4HgLjxWUxbCmWOc2XjQx96YP1t9qTCDibpwi7ZjbzYIIQWIoxs7XSDRFv3W5z97j6gLTWZvX9elKzK1PMrLCizjgDw4h-0Pc5uMva54Cp6EBuNe-FL2kUOmBl1F1dYhDiDwfuNlz6iauIVjbvOWreZ3r3OVqcwzuRKimr_IbKaaqK8NIJNNEEwdZDFWhZ5zYe98huN7KZbfDk-qYQoGGtgWO3aj-tJ41f-DdRilnW9VqRDDj-Vm6Rg_nRciHeU7WVRINWRF1NFN-W5yKEp2IF0nH2T5-dCma1y-PckfgN7NFe2c97RglDUTTQcJh6VtArvYAD9jstbA9qDjf8pZC8Ogs_isoLZeRIoZMxtpduJ9WTFFqLrZpp3YcqxMiZK1aHcmuUVq4C6VZGahs3NP-bxerzkpFtQ4WdDieiLyAaRbQp_QY727d2prXwJ88Rxfy1oitDPMAXcTBs2C2qwAcBtJp_GDp_Ieu7jGfCxDqM_fp_8ifZgj-M4XD4Ts-gD50LL5gNULya8jp08iEPIufyicrxUQ3w4FFQEhjrjZgEloQLFDgj18qTCiYhX6PgjnSsTjgPKMTcb59s85tItlKxAUnMiGG3sP3oQbjXqTIc4K8ZUnJqSu5Uo6NaQksMI72FmyQYWtGXvPYx4wwtGSjL458F9KE37mrRU7ori4oZeeLQRKMP0TctbRBAtQ3vJ7p9N373rLBEl7KhdKfhieRmgWkRHEUk3GScOf7ZPQTP9KGgCk4Qpy5X24lET4asyFAOfb1KnynaQUDjVaBYowFM3qtINbkvVzkDMn2C1QfyiUzNxpuNLc7lfYRSS_J3sXaQxFQLniwDXHHFYGqpj_pzjQ1bJuACiOqVCv64tKU11HMG2QzE6RVRUMwvjI6CRMqFwVYC4aclrdgkNQ4iQJPa5mIXkr3U-emJmP_7flT8AE-PMMHHTJqCdkwTA6rYjejPa-5WFYynwvXmS9GvSsfmQRdaXn5Se3cbsXLOuli4PZ9liCX-craymFe49TFccBhEIvZM48JACcxKse8_RQu_742cnDxumMk8lr35npseU2rAwksBm_6Wnv-O9rs24ICdoAyC9G2XOmi6j1pKubTxI3MHclswIyKvWYqgA7X5UcYMZn4rfj-ZVmRkxRlMvD0_txkDpFbCVOH5276aOEORXGuYkMXhbAkuVKB1PRGhnk3uTvslGoSMHGg5NN4hq2ZJxszY31aw1FNI491bR_cVe7i9ZmkL8cVYSkJEuwbsSaZPspaqxaOeXOt8FPuB8FVfeF9PpaXR7oUZRViawnsxFT2bXcDdaSIKZYcdbQCtm8PMoisDFa9_I4jDYpSQ6Ng5h5Kh1MgxtNgHF0qXYTSEK672j7xo2DmWFYpW8EKefRZzByB5vnMDtRQ58Lm7FYaSS5q1xdsIRYxtOmi11aaOUltlgDi-ipx1xRwEad7oIaCjqloRfW-Z76bREK7xM-wXkJKtboZ9OUmQbls13NWuxf659BFqGjCwDb_KrTcCkOsuFThsMfJ0w38rRlgoWT48yzw1f5kArEHR3Fxk9DTOYHRc-_xOQFA49VrNt2XlxybrIgKguGyRpVqdgweb8NdA0v2HByUqsOlOob0Ei0QDj1Cql0U2c4Mpxxh4g0AE1OfG2qmlsyOiiaymAYQ3n_lfLfvlROqeU1FsSxklsG6hBng31xuKMq7gIEnLoj7I7s8k_HKkpis_1RQHVeutR1WYX2jn0S-OKnVtSHY_mHa7IsbDzZ--QIZ6KxLoaC59dBarYd6t5tEv9n__ihypF49p1tGSv2WgnP6gSV-vKt0FJl_mbExdVaa3dP1Nlh7XSSJrn1Li-uK29lW3JhQS_p2-oaOyYTn5aG79YtSb1h1a0gvE8J1X-97tEt1FRy5iUZXvPUXGVeLe8NwUt0EasMILTtWFmq3BpeoH5FHlSQMInxYhFQllKoCDCQwBuYeid6epzhl483TfTzvz_RIU3iqiffhXpBenzXtFkoIlvpHUkxqIpIFnmOpeQseP0ovYHkxsT1BGBm4uTLooQUugZUUz9MlYGrXl-2jloAxZ2zN6WSJ99MvkFUIW36dbxr052jylxxtaspjl40peO5m907l_6Ensz098AVhBf5zsmwKiDvPoDKuSQXZxJs5diX82VPSAWJEnt3WUJ8lr0E_b_MYPdFtBwPmylT4ADgaI0PpV86NQLhswiv7YI6sv5sg6DAhPC4RT7SHBj5-ezy5uSwVWtLfkMiFglxjZw5MbNVAjY4Qo7vAYMdSexxORFxGhI28U5QzUd6CtbyfS7UoBaul44HNzGehP4Vne3LA6NMdKBPreySH2QEib9wJHWhkfN5rPBfFrF7BcQgaVOKlizfxzPF1YVqnb72NLYp4SWGEUTZJ-HOMrg328KicR_cmt8M0w6M1C_KRCpe9ldTzR33dNvaCocUho7JjIDF6eeyDhibhNUMqCvTUZju5-jTw4KW8a-ckUdFDXOzpMFWxmtkxwiM7O71CA2q335RvGIpERTdFA-6XFOCZqxAXXHlSPik3w7RcwmwfiSnBmEGDG7PcK4V2VbhXfCUwUsAqkbcnaJ8T5vFrYFXQhFuiEz4Ixv4iwjZA2-U9NRcSH_Yw2hKUcrajYAiVV7DJYfmJ9JhaqoEoQd4K3fEK0fjypugRYPk_uUZ7uxGAlds2B9SLzYLWDC7vvwYVrGioeEA_ABNUHJhmAGHuQHge-BgwRU5z-5sD0ZMZGoEiB7flVdU-zMuVcggS7mvCNcWKiWnITvx9GAs42YRuS8ZTSSGRXfQEKzucFFofwWVLRhcZvCACVMQ510t2oBjOdnSfmDfabX3r35trHaIooq7pSNhVmnJLJkz3jbqOF2o-MpsvrW2DNTepFhneMwtAUuMA7Jj8yUSVND4nlyNeOaFGULWgoPp9_7h-82gmSfbKfkX6iBwQUODT1VsVNE4t6oi2IRYSgbNO-dNt37LMEcuqYiJ8XFNllAjOuLrhLFKhaMKqNDx2z-VHqm0MB8wMEkiZfXyGjemsw_Ef8Nyy2gBDapT6cm1JN67mm8eZsKgI8UucIpMtfn716IgIUGD24G0LYyGhaXV3WZIGel3MUch1rOQN1Fl26ksCnHaMgF0qXoVC6j6NTsYlv3Xi4YKqrbB0Ti00fh-KrvTv_9bTSSx6ixNMZNoGGeR7JVzT4X-06MnnIqbWmL_hHp2eK_nYv9O5a9kARwY8EnXqkc80ScRXZAILZ5EmGisZkVnVVNEnn90xC7RGCeFhtD9lZTnxTd1X0gojUsGXEwNSn-OgHXjkvXG-Hydo9jn4stly5gTmLMXzw7mMvhC6gGsoR18_Kjhv1WH8mgMyOAgfTOAiBqHpgbMZRxruGlE2OPOqsrQ0R8zJDyBfmZZ3BpHbinf7FcMknPELFzrUgwWG1NRSiPj9HaTv_x0nj9Mn5TxDaQDkG20yYuafbSZjKqaNaRzkSJcCKt2TW3XVMcJajk4YU3i7D1gbbj3G2l9DhbazUFBNq_ypdCBtlDlDgrjbKyXw8dDwlwh21DSoYYcI81aOPOygNRzVWdB8SMqpGTd7DE-J3NcLE9cbXQpPLgS89VJGX3tdEwbGa21b5Yfbi3AAq9w935F9YfXGNqYKRKKfA-YcFxvBv--Cco8qafF1jo7O_WxS1UlB1JUD2kneNAo_y4BjNEDcGwsunRCTqQaoR8pP20YgWysZJNiwzX9T8xQFxGMKcWgGbk-WM30FNTjarCOxXR3ji3143sOtj2CMKhGvI267_BQAHj1DD-bSczCJJCPAg9nUFu3LQnSUKAeGSf3h9JLVdoteq_YGutOms4dORMiO8y3_P3BY8AbUk96Jo_rOJysyGTsev95cs0Selc3X84lc0T3MD-bVLKA8sfDTzWv7PNAJhpf3HZI1ftK7TGN2OnYMk0yDNZ5gootVNa4GXLVDT2Nay0Ux9DikaSku0nhueNMIiskH7wbhyrMD8-uu1n_rc5t_gTHg2-IvaDMxZ1P1Ymn2ExC18qFHqiq3NxsC0XpiNag95B8-MgGsANeU8-BfXNHWKZZey4cBFihop-Ldc57kJ-l6h2Fhr23pSnTFm6lo2ylJnZPsE8xjHano1GA1vIY_V1qk2uS59fMizsLr8JQwipo7W72GQkF5R5SNs0ieZQy3SDMESDP9Q8uaY7efU4vY3mnbur208ktZgxzwv9ApiIjuAPh2Ntztr5R90ev6Rz9n4Vnq1Krb-naXb_Ix1SlDkwqcKeDTOXzU9w23wvMR6yvp0r5FCItgbt7Dh6zT6lYUY0RHp5lWjrydH-czINeqwYLBQjVv6RhG46LjULWQu1L2Wnn87Ei9z2pD7Z40dfPzlwqjSoVHqmULFUOMu8kBVarWXmD7QYk9BHsMv7fgG6ScaFn__7ExZIgtb-3eV-qU0P7aEg3O5oLTZ_OuxPAVLpQF7rRduu4wCP_mIJG2O0eb-0zcOuwA8YyD7oQPMXqNft9IIonDRClg9PhRxO-r0XB9rjD3_TVeMStxEIryvDgv9QX0Kh1CZQgwxGW1TRS5I6HvdTKA_bT1dZJvTumEaXkn-I71VX0xKg2ICZhURaQC-BJcFzJIRryBytQ_11iOxdDA2mhtWpkEppA556CtZsfBLqNS_PeVOY51Y6DtaQRZjfmElDyJsLp8K2tKQuduxaOvNaDcRgFvzzaGda7Kc2GgY-3Vua1O397bgpymU-9lscZ5Di34aiW_ek_ZoxdYL1dvA_894pOLzoWnVac8IcGuELYjP0-wutXREoQXbYyi9okzNzkmEtl2u3Nm_7Ea6jr28OFgTLDLt1-YGnHXPfPoIaW9GzylWP4vXd_S1ESdzUSek4oZAABS1b-ITQ-H40t9TSuTPKTGWqNPPquLzLuPc0-UuC_bruBvpm22DWlfkm17tBmNSGS8KaL-6SJ9heDLSDqMZV7RY8NZXf_zpijMC7BkrvicwqAP7AA7lcNd_xmenN1ZG3rLluC5S6cxqZ6-P2VMPzyKNjaAu799luIwUe9ii5nMh-OGMiDnikI2ocpsMkXt7tjGUaK-iOKI--LqjLf66j_0oimf2OaQMpBlKjalxGr3GneLU_QqF_viVa4BVZI69CG1J2nrEnes03BnOsSe9_WgCxsanzGHH5zyrIWP4BtRj_tA2jAmUgByhqBKBn1q714BKS4QXVWZv3v_pXBesRHazbBtKNScxhvHwM0ArDLJjKP7c0af9NLnd3wEOkqPsNcHil0YlubvqXHZ-apLcDSsqWs1ql-Q2o6s6YfshvT9BcLEnk3reK7WjZuXlYWqQZECs_LkCZQ4NhfDjQLSpnhZ6tx24yB3KaKD7mOuYi6jXJqPppWdARtQFNEsRcSQw0ghSMbLAtLZFuNJgf6RuiLPWhfe0iBRB6PvvnOs9tK6w7ulCvIUTnE4PFcToCOciY9czQwR-6PlnLLQ97HUuJ9LqRaECdQ2eGFt5kUZlDkRs0ex4FFu3sm2LiKA1ZeTah3hTHpfTsJ17EfzPJsrJIAcXUdfqqpMyu7XipGm42kP2CK2I6hU84AVY4iIUEkszxJAl8cDlXUmS5J1h_2QFr3EVSTe6J4UUVs5JDqTvpF-E5DNaVw035kYBeD1GZUYMnvmSfMYnH-qTRfExfhrLd7300IYt2bZlW1yPRyDH4Wz_DVI6bW330nyqcyN6aYSiWDfDQzWcjKSXy4wSjEmzBMXGYOSaJ3H_bAnMWw8Zny7FOABsfuzgb_z2wqAh15_FG3BybLDAApzBdniOO-B1hLROVIoJdas86-FVWBUJwDjEzevjZnx2Iq0FcXVwVJZl9Bl7C_bARzz3znrfw-NHzm3FDljzwWUI7IZmhn7-RBCNKIVgF97ynO-y5HKg7VkQKeONM7MHEFQDPcC8hWlOH2IXawtmMtsDN_p55vGNzGkNCfA-RGSFhZHBt-zucCzXhk0kmkl_EK0SbL7LqDh7ZEmneAUPX2kN967_t6uQqYbvNJiCJSOAh3Rc9eU9ZSjG7p0E7IdexeUHExiS7dEsdERhDNEoLmRnMpv-kydQ4r2oH3NkGsUJ04MNepoNolW9Jzm4fgGrJn2CGoupLtAqay08y22CukIfIPF-qwBYhe3l1xbv5y7EpIRtqCSfjiT4aknQi-4wLZJoSFK6K48RRCZRiMs6iMN8bIBFW82t1kDWBnOQ9EhvbX4souOcE_w7nUD2M4Qd5JqjAZ7rG_oGRRSMMUJg4lb8HNhCGQC3FBSUcWI6qHcdGhZTMJiE_RZO9miX6p5b2MlsLn0VeuTYXK01Yn9gTayqId6F_znt5EFBX0OHtwDgisEN12EhLanssHNMyu5elgJ10ZsJkPs73Ra_WRN4CFSw3kjUtoJZBcmjB1l2ZLuSxJ1XgJ8705YU_S50yDsNQCIPedRLC-C55I4j9I6gqjMNAvfUlp8u2CwOrHxPAshXW5XnWv_TQLI3aNyaNr4gOwkHPD_m4NzSQcTn7AGTIyU-Qcanr3s00-ouUDU4g20d3_kz8-Kl2F4QJqKjVJadyHC82G6qDYf7UdpFnqlLQRiA61dBL4PyRrpJOZJOG5sfVhNhwIKsMaa9JDzMGtj8Or22DQY0Y1W1gkR7h18xsCnBe0jGPi45vzBPLvOB9V6oKO8-A6MEfCwSKOntt3cQZxQdeZlGu55U4u_NfgYucYajvDaD0RTwG2sizg0XC_gcAanD1ArZIsSLzALzR9P1JO9oxdf9aTQ6WoaUq86k8DxafWtTV5EIVi_xvTGNfB3dxJf9jKmJkB9PuowpvukASKez9skYJRwd6wb2dpL_u6vXfvGEs31Zwv8O8YxME8ReSCACoX8M8OG8ujMgfe_f4R5G-lrOcTk_dglCAKpWDHCe3KRLHs6rGrs0fM8kg-3htxCpb6BLrn8_gZk6MN0M6p3Z8IQDHnA_NRIwhz8nfvso2lxzX-lC8d3C4Yqwq9jjaM5p1iRzzyvDNhMPJ9dersnft7apt6203ZU2LqGR0_YsoRLUPpTTz_kLsB-v0C-IQSy_xyr8Hmc9aK6mJpekfW46agjbnTHXirdZYatF4TWXeE1WpFbL6zojlHbykpeNaq3-SmY2BSBs3pOL7Xm3YCbGCoAS7SSvJ4pZMiKMNfkyxAa-F62dKkF3zGTLKNPGfO5sIAbBHzBzNdR_kFg-_X54omV1GlryhyQ4_V02FzW4lyPXlWh8G6F_AXyocsozZASKfJF7UN7bb2IJx7hegehFLqek6_gDuk3hcMm-RjJK5CXROv5rzQBwqmgM_NDcP4mg5i6UnrcsjuSkrwIAOxBDRbRXlUVxhOO_dZZMkP72ov2dX9UP2IFcUnuGu4IaXsEP71AA2w4cUYuNofG9cSBX8eS2kjpoArKM04_NW3SY0MZVPRVT480jH6H9c_3HXrvesmIlHqZwxvSYYtPNhR_tzpakkYGMP-Hnhkg-LKAQJBwFg0qmraXL1_JWIRepKmTI2YXjzRPC-OQZu0TURJBuZ_7a4ZCuAbiFtWKqLx9xbk60TVS12T6mMZ0TmBP5nThPwVonbuPfBwzs-8jWqsYsZiv60iEFu5X7fp_6-ARN-1HpwB6yA-cxGn1_x1zcBgDEegE4Zk73uNrka77C-B2Cey1fjb3ipGnP20mI8PAA2T0wO_4sEZx5K8s-nfxrsoKt1iGfie03VZdAz_jZdUdJg36qscpTnoVxRcGKjIfGHzvOasnnd3OUsIYPZLvsxA57nrZGgqXpdn4jTBn1jiSTexCxWI0z-582ovw4z7QMNyiQMTkfkRQWvidX8jGVf4ZQzCi1TLizKPwPYQN2FUwGNhm7yw2KA605KeaJC3vjLH_X5Y9FEwa6J4HRZ-JSGxWNtoSChjensr7fWGNDK0DDUUfxID1tLtCiGZLUyZA10G1oUu7WFqvRMo1vIyLowjoLf3MKaNCceiXKLsbXzsGQ_rHbcrvTYgo4s2pduRYFjDgQt9UB7cLdFRj5lZUMUr9_Zm6S6NYESz1ZWqgK-eZvEUX7LvG-G7x_6-4AN2utVJmpW9yCzFtGp20KHJilouW63ykG8V3EjwOXwi8CbD4eh2qNUbTQBFwH8Y78doum_7wzJ0Cv5504GL3vY0PQeQRO7hMyD4XTJwmCx63zbOmIrtZRpksPDGOK-KlbP6Fcg_zvJAmTLQfB1jtfnvyyyt2HS5MC97v9n-6wJAFOGfcI8VIOSdx6LhrsB2KSo6HVhcrV2cw6BEF2zZ-Vv4JTt7gXW07irA5rRki80b2gBMh7CZm9GDU7VfPY9k8LA57E7oLJxkbbRHsCeNPaSYQkslJfFZdCXskA4Au3jz20Xfac-9AjEbmC_F7Vz1iaO3tctyFMyYQk9F7Or0BL-0wIF7NKZJkj-ssl0G8bprsfLqjYbXcEtsvJj8f__TtV3TBkTdFdopHQdchO-wKmK0JE55t4EZHK561ZQqHo6xGvjpwjCqHzD-_U_mZzpH1E_CSCxNqWabyjq0B5GjtJwzcLuQ_6B6YJNgUHt-OZuCMUzpDnA2JQXXryLdFl5q0bt12A9XbMIx5B2_KYf0-CKZ3qYKbegUTwsLfPF5vGL7aI1kYNqniOylUi5DP4apRBbCTQ8m7-njSoa_jxGX6SiyLGQlA2qUlZnPbZv2xGghkoLhFAi9w3NAFaeOr-YcH1ZX5YjmXDCecnanxcqD3FTS2IBI_M6bj73bzME8jOYfNamnDz4CdqNVHMC17U4N3QUHKx_l-J4-0hTBssyAh-gB83Vj19Vrz0lCiw1AX0k3vbtW4XeIBNhsrgjwRkgwSha4KZcylgb_e--X6zBDDtrl5Eg--vmAxOZnKFpujvrE5-sl0K-g3nPBwlj1okDNvPHFh8DsuqDaxaeApjXNJ3fAFtE2oa_Etu-Q3G5vlI9GsReVs8xctny4vsCWvuhzp4p6M9ZzLjUFPiOBgkSws08hammd_CRW0GasuInexRcXSQxaDqQphzuEicxJ8tF1NzDLBobdaOE6eLm-7tMUJMd9N5Uj-ZBaihl4vm3ehar693NfZILHRIqvPcgEqoz3kaMyYaBILeZUNROiG62D7QVJz_gtRW_HOk0FZsNnCnDeYDw9hv1ZxMyRhHJe_P8KSlt99ZzynVCBLg3CTKgJz2F2cDlSWv-jOqXydJPrKPGntCi8nCgJBK629Y6Vtq2FqBWxccDO1sDDWZrqp9L2a0gM4MO2Sk2SokGMNRv9hMKNb-9JpljFAwHZzDYBU5tva3aXpjdqeyGlU52141Vg9rQGUfXalKB4xjOqF9e9Llj5ERMgEDpTJweaNtlVNIBHCZ17tkI6mJfiQTeBPTV83Ut_U8fdtBXsPJMB2s6PMOXYs2kf-zJ85_8SinKklbBH_05LJhevUyhTV8-rQ3FCFpMYIOzGSNj3sS6GwShxFA0D1SDYWJatXndSQJXqOJLmkutzWP0lVN6NLsQbjYop5DtaheK36avn9VZV7W3GpOTFjjGkIsOIICNMZrdE9SrhV6VRXnRSxwJtbFKvr4QQgCqsUk2qwO3dqYQP1zQ3FyBBBfPGRbfIogY4peyYXBZdg8v7_OQaIJ1vneEgmg7ZvYliWTz43Tr9uQTcatun9UibBWOZVMq2TJczZkWtvtm_W-ApHGgIFzOHQLWF8KxuOGbDBNJ1khN-HAxrTl8IWx_ePjrW6-Rvih31ucEo-olA4BfNPh4_o6uTjGE-feQHG4q7kc0EuXJcHj0ug4FPdqnOaEOYMp1vsLIHzz8vHSxsk66L0MzKkF8jE1jn-guJsRBjm4VZ_mpbAYMUIBdBDM8ZXDleH5fQdhaSvlDqztQ6lhh3z702aUkez9fi3tAV6A4U-h24hAQHj6HQh-ZaUmwERy9dwVwEeiYQedECWk4WTa43DNZepZQxZElHJDX5BTmY6631c8GuQBEh5G9QhEzxHpLWcVskHEOiJ2o8SoFU3uv2DWrCcoPxoc4_wd4q4cQoBZt9B3vBKX8t1QSFZ2e9Vvw7CGQCnLEYTUGdiK9CL0qAKdK9a2ZR1tx5btPWLkEqGAZOpNFQ2xfPpYyLsF4eqt2C1QHBfxRjogQs5yj-ghLET7Bt5nkjjG6h9lbdGao4Kvuwz9AJxwnlSMZTNHaanlFULu7tVaMnQtXVzeG7sjlsiq2rYPHqoQFrwaD9k127Hp0zoXdsWNLhICneWle5wJmQSKI3w1acI7c9UtN3AiOEx6VPW5v1g8mjzBjzULFvRp987DJsk-CL15oH90jtsXrQG4hXmNOKtJaI_ymP57CvQnik-S1yy3glzilKKK_BbdOvo_GaV70F7ScUYU_h0xhqiFMC1TZrKygss0Zscp2B_rFeBVzA3dtQYNyCpVg5PLp2T1fvuTHCasVIcur-GwFggcrOv60nATPGPmGDaPjE5kUdiP2h8AYE5_dKdqUo_oAVQBPpBnYh5XKSMhnwvhprZ6MaTenNPVDKDMxh73MWqnlAZ_p0rw8d-3gNGPY0OH_U5dyOs6aS8e1DVI1zgKln4RYKpWX7QgzSdeJw78beS3bZIohujuKmR3GLVbYTUUWtjSgh_0C-9qRC22cdO55ncu76mUxSsAa1kF-mQZzPXNdbeYOPojtIKnkXRrkk1zlapXu0NEdJTsm2GkDnQOV8r7ZLw1ujFu3tKZTbQ6Cma0lTdwW9_9XnGrSoAdxw7BB6R1vLpjomUClhsUvkjbc0NcGvHH0_noQ0K8D_5RL4hExvtADkDhWDPYJ5Ec_EHzh80K55q5heaL2PJ2iBY2gfrfDxjhUzKlDJybUVaxHaaqYOYhwUXr2WIBrc8DNdUiS2g9cINaXptorrbmKjwWdxryzkn4DPcRMTi3K4Dihgb42FpDkJMrm9uTwGO-GUQfPjzhwtn1LPlXwJ1E19o3pyOVeFz5Fcv6uq6PXXdUWwI4ZO_LEKnl1F3LuqAIY3jr9fIaQX7qQMoT4v1TZbWNks4DZto8HHzva3Ngq1g0glfJXU6Y_zDOSIUde1YQtt7gIl8fKc8HrpVAbbyuvyOBD-_j9a_4-SCXsnzMDBBHgw2HeqzqnWbxHN-Fqkjzu7SgkjQ-9rTu_x0lRfEF9hL21fKFuw8atHbyohfNK8OVb4hIE0xWPBAWDzNs3dcFpznCWlJCqgm3SbbN-F89TzPAtTUTK2Oe-y1hKMn53dQHfc7lJJtpUoV_5Gqtr_HAmTbqm-MW4dCsgWPWD2sEzpGcPZTxBiJai-W9LTpajn7QCabBfsyIq4r0z1xXtGMGtrcKBaeVmu1w8JbBxnKSP9eO3K9a6ZKeCi7hE81s-2j5jJ6DgnIoIOnXYKt1zSEP0WruQJ-We-rcJCXeQdrmdmAQIUBC_FwO0LDXBtJigTVh3Lywsu5K-UQ65jG-l15Nmn6Jt0QXMpHR1t6bFmsAGpHfBMekjPdnabQ-CT0M3FXv9f3q036g_DjngsP5UfY_JEQAkhuQ8sWHF3DWJkK_6W-SYigulZsHkwbQ3qHuz45JSKHVjrAzpSxoZ7l7drwdfpJTWG36_I8YHNH1IH3FHW_18HqMar0wKnyqL-G5Bf6wIp6g54qW-w4c2y8bIEnU7C-0XYdhN-j73yA-vJINRZtZz04vqtx5AFQjsZtmJuepQoBFvwr6GmYEpqG9cDtYWnNDCftagYR_xThECNHOl4T6ZqVpbHT1Vb6DX5xlDxQq2eS0GpMmjC1TS5U6_1w0kWl4J-7SBfJ72yUHtF16nAzyUBy3JMDGPYAt38DjKkeHixCamhnYTuNc-2b1l-12x5X7ecvIBmPvTinmhAqyMAJxb0YWqFPqki9xxu0RMKUGoLDeFB4-hhr575CvN127Qc9ySEvN4KqV48brgoOck5CMhoqLZCzej6VJ6mz_8Qf_x7cGI8yyBh2iZWS7ouDrlMH87f0kpKcrj4ZmYEYdUO-GtugvB0RFasnXyPKCCcT5b_qJjOAvgv5TVJvsuZw2ThlWPrubMVnA1nqaJWANUVkORGrGlz4n8o1m-kNeyXaF5CYPowzxX6m1uyzOTk5Hq4BAMIP4Hv06VuVoPopF_9enN1O_dOU2eLfX7Tr6gcMXHod_l_q0p5tL0B7UK3kkV04BxQFKC5b2HWGLbi3dskgV4cduFS1FhnBCW4uv85ddkAf2CBSlsyqEEy4ve7MEs2rWLwn9zFLQQswn4WfwMZdiPzUQHM6nvUSyS0YWXRiHd7dE-TYTMyQMnYz5rccyvnZze0TGk2gsz3qIlJcn_KZD785wHbPyT1dsSzHBN0mnL-z3rNRtBY1G_ArzY-_kfSVBD4GBMwwdYl0ClJdDnFI7iRBK77QxCFrAQu5l031nSSvEJW2zu09tBDhZhHinDwmAW8djbPxWsYOzS2YgKjcnEag5k0ggxPvI3t4prM407wNfegjMyHsW0ENIJxlEzPdaw73wU2FMG-7hcR0Rbuftx9Q-hzrICJfcMVoGlVENFvGEU69ug2dkY4wCV1soKLAccGvmgfHRUvjLZQk6B1e9o3YM2ivcvHyJUbcXL0p7w11npasg4FdY6aJYvGqZ1vHt9LWNVVpkFbjuq2VDM_hHcixlKEIFqfhU8Ma09l2z3fprlhG_qLwAD_RHVJor2ghvbfSwgMmfx5-GcmdQYAEQz2p6XCRilNyAokRFcoiw3uBByTEwaBb_qps5YZZquGRLLYYVpWADFcAgiD4EuX59jbU2WkzdtDzBcl9pXDohPDNdFsPzfuHM0TRWclvEOVZy4HhiW5TqjtDBVpH4dPllQQzomFexswoQWS1V0iguY3uDWiQKGX77g9rwoOT9iBiwlGR_fBQ5FY2JpKsj2O4vECb4vqziYCdwCIccesJzy216voj6tiTbpUEvNdSN2mt98OKLHVvObBEUtBTgJxnfcq1pG28fNaqrXhtIIRJY2awGZMdMf_HBbO6V35EZotIygt9mWlcSsHmPVEI8dx24hbqxSvp0jUO1Ey88SmUZRtJPPKPsnrnGMbe_ODIsATL3zXtihBvSYbONSAvlWpRZ2oSq12MMWSRYS6_wQ5nv87kUmuwWRPY9fOkMJ_HRRKf8QDdSDukFeZZ89odmfrRVF-p7tmRdv3TsfOwQ22JWycmQyR6TjB9JXZIvl0Wh-YDWVVmLcCgzjDYUtAHYG9Cvru8szZTb4eBo0_4x67EGD2E1cpUpmwHWmjArUBTfvWrqhJbUW66uy2p83TAjPguWtzViLcq4vNgh9rKCvWilbZMbQ16nuZgDqB_OhEWRB0OxK_YVBW_qApWfWHxBxx0tM6QaG2lTcYpj1cVU3Ox4_vqybiFO6THYA6HelN9a5opTKopzJMCZjIUrwKZtMjjOYibAs1hf4fVP6Qe10VWJBw4vEeV55LPzBSkfyfTlp-RZcjjymPDQpsynxx87c8INTz-FqxyvOz2tmNM9C1MrZYAKDNDutAFVrAcFe6Jacx4DDkgsMy0iBItSLQanEB7m014AGJlgO-3od5Ck4o1Z_rpV9tzoOup0X4l9Xm9OwqjB2iD8B4J36vGDZj962eqHVBgc-Oo6Q2WmnpTHkIBTQY807RaRAu5qM8vzwKLouX0qR7cv7HTQfnU-R5IUexwtuHbwRqv3AdM_mewt14Q3fNMX4B4o_oTKXymEjaUjbwYaJxfNKZHIgRAiX7B_vHXyR7NpovnZR6H4CywT-iK5g83dk3qOQDgwBuRiOk_yhk398Nl66-wLr0rHlCX1Ao1rdTGy6wyxxUSNsC2GGyJq9IzGOo9VgbS4WrcxEIoQgwJcd3cqaNt31zC8xII1-7uAGT2-YNKUuOrAc455PjCO1YkDulhi9q2wNdsVNhHP_QKugk5OogPLxTSRhQiUZijmuc2Ebs2ttiWsMc_mjDTuHhY5r4JAa5KPIFUs6fw0-pon8ZteNwS5gRtUEsLS4pqGAy5GNdfZazP0FOzAX02N12ntiQABdIRgbgdws3XTBzHmDpMeq2aiVwgdujs5kKbre01wUoCcPuGg8kWTURjIIW9LLKynJlw4uDETTSELfihrnh9LdMSrXBwQddX3Cp6WfyuPT3lnaDYtEMjGkw_eLyAcMickQSzdiGIB1tun3opgavXfSgsregoSmZEXPAiPd7dxrPpqm0evowhzCtLON4Zy1YRHyiMful6xn2e02dU4Sp0aemCXJZxgpYfJQZcFn2Tt_simQUisdezt7pV0RxLOL2tI_tukApYmtBSVe0OumX6GFx_xz_WTIPgrREBe1jTXRuRFmKn0I6AMrC8uGLWUUlUDOwjHdPB_DkcSxWnJyErPbm4HHMchF-L__tS_nEb3C5AdnabCe1Rv99EZ4YbSi05_uZORv4qiba5v-2CWzLKhcCYeXQbvoe123jVyIAtKfmrWGs7fn44qnQs9t7aAXZE_nrs5RIU5XadSGnJXqVsJP6WbEs5VvznPhS0z2BUXOOTyCID30lHQglPOsLZxBychcVQdyOUoKNUkuogKXDYyvsGzS99_HtUPT8lGetpdUvmWI1jqxThojFaZkglOTaVPT-sOIHPpdg5xgFbobLZToHqYGpztEuNWC__PjqBAfbzGU0VKf0spgX8FxX8XBwuAr1oGoC9Gv0tZL9ftdihez9f4LTKx1nNASCHUuB6d1dcDu_NhZgZ6_yB3da_MpH97h-eEpV5Z189I6O_sVX9sV1HaqTVvHH9bIWoRsThwLIIB4EYGlIsskJMnOPei-ON9lQT-f_BAhA-yYqqy3EAWmN1aEIfR2nto7HRuiE8vy80sWR2dkfdCBnrFChhW8J3htgKMNEX94uzu-xKyAgcbM4Zryx7vlHsFiJMVieM_RG1QKJ5ZzmcpFJLzr--37lYteskG-Fs5kmtgTCmFO6oQ-xY02fLrGFxBazVwpdTe9_Ea4ZKd_J9e_eg-zVwo6VBP-JBxnkhBIb5uaH_zOTiNoa8mVTEBCSgSWDL2AQnVppVyyHdYGE2ncluADUN30AVbPQvGCrAY5X8X6IZCdqnssQUJh9GU5YJ04eLlAteuTWjKY-8cz-4kZl2t55pbahI2Wf8ZZIhYLTjMS4zmxqnzHar1WszQIQqwdBwWDl-326ITY08IJGjTclV21kA2cnTMzJc2KfI70SQIcOFrm71Jan-GbLQ9DAGqkMg-APWEzX4k3zF532HdQZupBIJYZ1fdqT0AHy_gxUrmtklto5m4urdU_Q42T9k0DRiPFh7F5c5ga-SlhAz71mAJpRBasxRRfj0eD5dipb9ESvqjePL-BAU4iaOwndhxhwkOpalfZcm85PhOyjm2YQc8XO8YDQ5Jb-UO2khGUUQaS-63D7ZRXAEm1jVzQX8e1PjdQtTmmwaO-CKCk8dTK1z2le3WKmCXLK9dalSTnTv6rw4OdkYoJyigwbbCJ8J3n9ujXFKtwE8jxNd5SDyVOnipkRt2e-nCYBOKDmvZ4FAEsQ97BqDWr-SkyMe2fZiEy4oOZRrVOUqVB3NPkbFasZ25c9DgwpnUh91ko9C9mqot45uh86d14Em9jnfLZOFEYcoimi0Qyhad4YvQoejJi1sah4HRYNpVN26BArI0cv6XJty__k62oGI25WKfZpq4VuyeF-RZ946fe6AimmzJAj6acwFLc6MVAVQKxlP62Q0RKVH5O645syjm-hLK9jMOZvYN63yzUGrRFoyFLgW9ISfiaV16tRfE7zl-p6gKwppM9kek3Cm1yzuK_gftim9P2u3zx0_0F-2nQDggoSmMZ9Y4viQDsALF6LwOo-DwSqAMn5Jb_bmSz4a3jpoaDn7-eZHPkzKmIr-oBM0DKXkyLwQoHuOpbd3IchGRBsCtn2Xw6Froq9kjoTirfD9bt8Lzt-w8cuGHKZxMdLkaokXF_dONhMongxzsVnyquCl98yYNJvwfOidkbcaz8Awi70bGv5lOMX2FOoskYmo6A-Uvydo2zjA855P9WIkaqN-jiY1UobdmqxRvtf16FuBDxL0fEXzAWuHar4OGT4L64qtMSFp482zc3LAaKEi-AAtVz8mS8P7L5GHJPPppPgfViZRiVqvJU01wqyJ6g5rS3WsGzXuW214k35OwQ7UA15hicGlS4s0K2CdcMs-kFNg36Ux0WG2aY6DgdZODLH1T4L6uPbNNlfn0R_zU7opbUxsA--tMpgS5y7KqbOzlZcUjiXOYlyUFWdkT41gpr2Rvw3OTLJd87T4Qyyv4YMk0VdNojhbyLfrZWESVuXwZaWhmT3F239X7aJYXU5aZLA1xQx835bJtwQ0qSRvbHN13KrwOmoQiiYoA7Q6IuqHjJIA-BljdUrusIOSkiF0PhuTOyi1o0AEJ58KLqsVrPaTGG-mrtmrxvP002zCRf0JvQBLK_KyPIYN_h_Ne421GCPh9pIeaBfQpRmJSbxaxYJAQOHK-xnfJzsuc2eKNH8g1ezUSxKRpozXGm0HxgbZojsAisXn3pSu4cJtoS3fkDpyAOOb0gP8VyiU5gJrfbuNrzAEUW3qbytWN3L5_KM9oQwtr-uds3uZpQuq-DxxkC9iiMeLopRJQRejh3eCVyyRS2dSzd-iFCHsXSaucmxMwlvoxQFzQWfC8UYEIddbWfbsWa0R9N38YkW88ulmK8k8eL_7C1nj7T4iPdgc358pgR8oQBM3v48Bul82jJruUWCQdvnfm8Q0ovbEH3lZ3-0CzklDXkVNh3DIC-8stvSS39bb6OYkX-Py0nfTWIZVNTbdkuiBhv0LlHxUZoTAUEAjsxTDSBMGO6nOYd2KM6yP82AEfgWw9MGLB-yo-x-6Qdoq9wDo_AnevBh-RNxQNHcXDhDbXL8C99Bve2ye6KpiMsGjr-jQ-a8-TjC64FQ9WFioxIb2S4UnJzRY55hlrsUxIPmUgDq5VxswOtC4ipIXZBopjpgr29ouOmEi3FD6Vf7FUEZ6xX1kx9IQdtmH5SCzDnlDIT4W_M3_gfyPuaAsOgekTHZWNoyDLOQbQBuYQ7WCyv6M3nzoy04yQyDeSDo_btCerQPRdsuS7BUIfb1FKVOkD6wJrIdhKwrbDq_6T1xeV-R5i6Jxhk-N4sPHeYO29H-adY9NiLcNgysiQWm8ENZH82C19wFuBBd_-CWXz61ouU2FfTo4Dx41cnAe5dsQ-t5YCfZ00koqbva003ZIhgwSNnCX3PIabkAPf42XmPACbB0Xo72R-BSi1T-bbDEX4D66sMhxhWt1ReQrV9agetsLHDURv-9ZqOS_oLc_Ow60-c4IfeTvxwgyWVRbFPB5PuBGoNDHQqbuYiMUVmIYWRG4PDpqmngdjnjD-JVpgzzcNT5C8Ne0nB4jOp4LwLjdFZyMzOeZ8XBdj90R6V8ZpNElaSIwo5MDQdim0z3xO5yh1Mx425HPr6GdBYqSykQ4mdLqyK2MLzkQ8GFYKmIMn-CvFxEFtgbXzx_9AnBZSOqRWmNwYH-5uFT2yK8XAvch_LOY6taIhxf0OYbf0NZWlaqIWgsjDQvw9HqCPfuFz2scD4j3QU6N30Wo-bux1CX4QkuyLkf94F4R0jGdx9DrITZZtOGgj7IqzA24cknIWxF-MiqrE6AS2nuaj8RnE27mTugEsTHg1vXPkBeIrsDCurJrX84WyxA4ePObcwXqRjiZv0AApMFD9SIy6FU2ZAfm---QF8ROLMWuyvqlQiYl447VIpYdelaot15eFxL2W7-I_kx35XnoftMkxa552AwIg2yewQ7ElaRFXeMmubf-a__VLHKq6F_wfR5HkjoPKMkUBt46HpNc_KKYll1yqbdIQJF6PHSX-JKgqjAR0p_KXb0DH2GBsyA_ZS-yEiMsZOVcBFr5ZggNRy4_OOoe2AkxnddBzaZwo-_jETb0ruHAjQwEn2aVLei7Byud3kcH5DCf2PY5n0nQ0_0Yr3McDg3dNMSWdRk3NVDB855XH-WVul5REz2mmaQglOnw35l0-IqiapI9enyfpxWITmGrbvATPBWIrEhuQn_gVTk6NFixR8DcN3yojR9IWMJ67CbCrV4c9xFE89xx61g_QXEuS3eIsxkXzNv9da3RUs-g2lCBe6icjPGS0asqVzHDdynN7zbvLisUvXIvighGSxYbaqkvbGJjD5j-XUk7SXG8-jXNq-Evc3eYwQg_pzOqA2axdGVtpJXUp31wFrgSJtEAcHYhMuQL-eeTCXjfcgKCoTEFYSEQgB4XX8UF3FVmWFkEJmFJV2USAhJHt-tHEHU5YXkfU5yBbB84D1plMjB661rmh3uaPD54LXRbobKygaOFzjxUgyvve4C0hmpG1chcNAXh3M8fGRvzVNQZkcoKLhcHugfgX4vJycVYVJAl-dReebyjvu5zL_WqZOw-RRrX4SaWT4bZtG7KHH89peLdBxph4Gs1kJ7bWXDttcTHSnQnpp7-PoHJudbPQ5D3s17glCc1_6onkITRUUtgdbGzSiFFrA1zlRyiEotHlWutMS8qrEcLdjbaMe02BDRFXEv1dIf0xIeVHReAzKJOMufkyJPuTjwy98osiafnBOUQt2O2oCvCf-V7FqxDgqkwhRgm_rCenok_IbfsV2d0d0-_mRypmUAGc_E1BHkkIGNkWC7TUuxMQ_ykt9iWUqXdD8a_DAbOV5FvffeIm6AzHxXaPsy822sPMgyN5Wb-6afkWYcaDcg4yd5mOi8ovlx-nYeRMegf4lyFP-AX7kRQk70uyRcEno_NuqjbUhzD4Zj9DeHnP8p8zCiuttkx-yIkVI3xMbLUdYGVvnhC_xJ3_em1XxZq7S_K1sGg4ecGDkhMQrbKoGgmGupjmnFAqXQO2F4dhSFjPfmDX0E61OeoFTXzXE7R_0oqT2hCtiE2zQHFzUedadNG7h0BNoXNz6rh1jrvqn8oOBym4lQEFj3gwwhzcHPWywPbIbt_8uroNNM4GPqVt72k_iA2KPpDkRuoaFEjyHwKpxEy_X6kRamNeKj9Id1MZZG-P38Khp2qKwpHHPiK5d5UN4g6BJ44jcwfO4yVV9ekhrFqs5KPLkI5y9TGT2IuUZ2egKTmHZjgJ_mNsguQjD_xpnlcQsADWl4gUE0aD7UTFC6KDpzQqkF0ibRbHeFtgqy2V714QumzR7vizMaYmwFkVHrXoukdYcUYwM_KOkPTs8H0QuCccCqphxdUy2v2ib6va30RABAyXLDWD5uRHui3AdFrP0InfuMI4qXmTYFE5n6G853KhGeFer3F8is5J-y2BK_mr50_u57slS1Yqf1rghmWeaFqd-zN0QZ0KgoYN16P6XmKHzOc_fLxN2VTIaTwM8CaeP3PtaOBkpb38Eu6Oq4XjJKP9xBmxQWVR-Z26y2PcIbmRULz6vj2T_iToNYd2P65xl1kTihjI-eO2csnKVfE8SidQ6TX9TjbXhAruQllcx8A7X46jZ0Vq4Y5SBu810YSLTNHzEtkx1amVtfVPW2tQsG-q2h8Rp10y8E3jufSrPlqHTUVivqgoCZZX_TPOIgPu4HRm2NTCzYqbl1zw13BNEkTsSMJoJrE4QYBl-k_a9MKz-8fMZpceEYqicb08RUX5k6FGZPvY3KjQ1kC24eGGE2cRDSfLb6Ufu8kHCCOx3zbBPP60iEwm5u42dQ8y6g9W5vBe0JhLcWWqENN9XYWa9tfEX-ot55Ffopu1JD6sv2Dk96toGFhwn4PaXKbywGHu0Ik_PU73mT6Q_DxT2c3NnKMS6dsB7_yqDRsu8TBBGacsbUS4sLufaNnfiRRbnmZBm5fAOQtpTSwmOcVxSWjllsUy0Atv-3drgrtj0gx-aom1B-wohirnbyZ0gwRSVLfyJP3kUjwyCH7FlIHe1d1bGzj7uEhd0n0MnmDV2r1SPiRtekeRwcj14QJvlCs24VYqxXvdFApUFJ1eIHND1fZ3JWM5fg39PQhRRTcdDSZP1z8AV26avPXDorPdDQDC8QX7rjZvg7JFEe3ktFdppByO2OZL7sQbvu8QJi1seu0LHxe0Jd_59M3ERc2RGYn2XsAKrmU-KshvZBChSm2bqmLaIHiEI38y9Itu8iwf2vFlHGqJ0jaZG17dV1BOvbaIrs-dx2us7U6u_cJ4yHZft7axjwY6ChLcDcNbcMZNAjFyApOuNv_hKrrRaFi4itlu8fCIzVc238c5ii7JvawXj21TSZ0vgSFVqZjMfzFHbYcFtQkk5NqeX37xgX-s3x_XhvGcyeeKGNFhc7S6sneqbD11qZZvUzACY52ufHQ7xNqo2OkbN--TpBrsTxKIRpHcSaIIDeWuXuwy7aQPmYP9U6g-MSTiCzqE3IwLhxQXp2nsaxOOPq5cok6C6xkh0EOM74J2A1nQ0BO915Y9GyB-CeWh3WoLx7L8DNvzgA8eOWekRqbwS8VhbzmFfhXbYqyM800vkesrJipX8JqxfR5p1EBnDLaNONbebdvqQrn4MY5-rWKi1uFUVAPnnFzqhJ-SqbwpLTUdm_4Lx9yr_HZ0LlnvrbM02RWfp3Ilqp8Y-4-LSfhnznejDm7uo_9ThKZ-8ipq04UPgJ5LxDApqAlDpO8rZsfIWLHQe_MGKaAuSPORJlP8cj6aMiSLI2v8TTLrSWENEwDPtM1jbsjK4KmAmrflILkRZCaaiVF8aCBs4gBt76EWEVr4EYLtE2Kk30gJTzX1ZyfnMcfBjcSBXInnS4DBmOafOg714FaWIA6R5tOh6WG5ffkVVi8_tlQ1cTQFuopxd6Whxw68uXepwiU7BkOBM2GK0N5fVpZTIgIAQtgn3-SSkPfxGIHd-ZhK-B4jhrJbLdk4OTxpdm37k5fWZLLVdGKHRAW-kKtcyncCQeMozFzGDXlLFiF_DFeqo2MUaPNeuewSh7ALYnVPSztClYKXLeWFB2CZ5kqxM4XkHCeqLQV9wJ1UVOj6blninCNNRPDpJplh73WCVJn8L82OiQ7CvEBcTSCbmZnESi_6nFLz8A339Gg6dPqtjFV2jIEnZZgk4LKwb3MgUj5V-spYjALJ2TdUsVAzuRw8ICbOQhBLKQ5y5LMaMHn7ZO8kU3GtJzHXPfyPxET8izc59HDD_7SlrH4wCMZHCNUuKcS-dWKLDMNVhUQpy0sSyU2D_2Tym0Wcc9WT7ngOKDJ2pTpDnIFcaKDTb6BnoXBrOyGe5Zc-woLLmuPHXjFoq1rtJLFPXWtCaxizkxTRmRtMxzLF_XCOFvQz3aKe-EXh2hRtNfbuslXQ75tYek_kCNDKFS30pohaLBJJo05flkTe4-bnOACvSlPAGnQwNffZrf3zxfWktJrByO5bDdJsRymnfvjQQzOWqM1rITxciatl3scXL6ja-Oubx2U9I72TmPJAqLqRbW-3K8kGC7OKcQ6oY-Yu9Pk1CE62IBkxQrN8ErGA0-REn3YlPU8ZvIpLZgRdob9svzArqeClT6VJdvxk93JOui_PxQjV73z0r1pGjVfINdthUd1wHfgjhoGYR0-_oQrIZ9mEBC0pSZ2f_6eFa_YkBMhV-m1FwEKEt27Dn_Wp1mNn0xiOc4d_OM_V-aLOju6fOxdA6YKzIwdSreT-ms5q1VGeGH-QBUwLLp5hudCW67Hoc7v2OIdLSEV2hoPfNxOKYGe00wTD2lLFGEunfdGU72EQqF2DOJRnGVrv4pCqP0AtMhCmPHlS6OXOg5fFkcrI8j0PVOssInth8kiQ4nofQ71rdXBMN2v0cR78ehx_2wbc5wW69jTBK9ShrTAAM-tsaA_7pDMeZwrxLX_tAMNEiyCvXCViYN8zKObqNBNLz_oDQkcgQybfm4uDZOehdJYLI9k7QU5jGZoUKA_ynj9WqQxLBKnlkt0YcE9PBVco_U39aPckP3BOURIQwMPFoDFjBO65YIreM6LpYqGCNYJfzidC0zlQB2QSu_ZoByKCH1cPWAyUtXlafXJ0I56Md5RK-Z5fk0_1h2_OjZMfwE1YgScxlKckmqvjGiLoEEotZcEPhxvyubzQ8SioBxX-2rhKnfkuCS4FpnQzRl9g_ZkYE-o7v--0xo9N2_bOJY9uqseZ1G384yuB8DyKlo4ONpq5w_C4T55QJ-xggrOWDZmKpFSM6i14ZmQ8bg12knyQsXO98sbM15v9k7kPj1dyYjs9K-gc1a1vFv83hD3KTmz_L0JTKcFl0-w94xXsIrte8l8b87RQ2k7tVbozjsDJ6BvRVgjsG-7CwKT3B-CHkZYGU8Sjl26tT6tkLjvfgUz7MozhvdctubRQpwNeccwYiup7em-w050yil4bpWiGQ8p5TAZLyESBMVR5R9VaxJte6uYcRoR241WbYY7omWbdYDOGJLmqD6Ext-1q1nSnOiHwUiHoimP_8x4reC6961FX2u9UUMFn_1bfcB_CPKKms-QkF4lZW2sZmB0bjTQqL6o7IeId0bHYY9pqcbuFWHYoKyoGLV9BcZXSzr30Kk_IqDMFAlVm3ki708jVK93kcHxGnCt5wfREiUrbNNfwL7NmNlblKIqYk6qVqgNmmzVITXI0h7pW4S6rtwQiKO2Xr3h2PMpbf8rv9IVM_HeFSbD70J4YqrSwayIlUhK4T_06SJynf8JxYRlt0zmC19bFkvo8tubSoeVTk80yv6_O01iO5Yv7fjNQzx-k5uAXJekYi7N3vgmIw8nSHiNgtQ9Ppl2652iKHhQ70xN7A9sqBAekxweg1fPGaVAoW0bNwguka2-UPJObcG2JDk-x9B0_Cy6oazU9K--TezvCVKYXMcBd63VmDSTIadKPM6_UPVExn125yeYVyLLVF61bnQ8U9s92WO0CrgPpwcLJHmKSWbQcWGixE6qPN5cd-9enF1IQEYnyhAJ2aOGJdE_6qhDdJSoJxNpt4ZKDRiDshmLqjqObzxu6gSfYtchwavZaPN93MrBHGflo58ucFDUNKkQcZi8NgFan9I6ex8pBBdh8UKLn2ijD2PNFjtPrXkO8ImwrQBYmGJtZdHfECEIZ8ysbwtwnGKHYEEJQT-gDyUOkjuf7kDggXGbPTQe9ka3iQOEqxYJUNXhIwiw52g3tNVHgXWPa5Ppcu0N1jPDf1PPG6kiMkkdFVk_mm1OVGvrDhV0KRquPAdblWF4kpfleRYabNcBmRA8ZPyS8CAj5Apv13R3Xe_0QYxbfxc9L3A66Pav1I_6udHFVIbldDvsEIm3HSturOWGzUhpxr6fZu2dqGYm5CkM3VJfNkVwHJA4YWmi2lNg2vV2dE9P1z5tS_Dx1U41GZrR2cYT63x3IjLwcPJgx5ZNdR6lNnDhrlq8CQjTu-ajHeYj7HNts0MhKHlmMimvqmVA76sCI2I8TVK4hrzyCj3qfYWT_wpvQvcv3LbF1oXCq7R7jllc5WpBa5tZRg6C9by2yvHFxopHmBEKVpHTp0rpq3RQUtOtQ-6fEpF5TH3O74H6bONI1glBC8wkHOwBuNbIWnXdF8Lv5pe7F52vMuS19T6jXAYLzyrzp08KA8sRzJ-M7L2QWzxl61gBSYAe7EwP0-IL-4dHXuXycvl0Y4PBr-lZLDz4PpPzrJDOzyVjKbFvvr4LOKCH4YR7PyMTIRNDgAp51Gj6NhcHV9_30-aya5UAgspQvZ2MxIor_txYwkxtfpDoRqjSP25wowxuIk_D2VH63mMODma2-NIkC8Dhf-ob7TG1FafCBm644eD8f8qR1hrqC9WEyHhNGyC5e3x3Xxzc8k5QoFPGe3_yhL2k5F2Si5hdysoVtJ_vwWPE_Nt-w03igxsvwxWXXO4gnJ0Z2ukNzmDErYJnYBkFAGG0CH2a-IxupxXkdTz-_STiixF6HhTlZ02E2QoJG3S9alzBu9cUyPE11Iq1uqpKGAUZh_bGT-oBvPFJFIAJLHv0biXIK9V_Ip7G6fbBC3Fv-Lq7EtSPWYxAU4QtB8OEBMxf88aZ_o6WDUcOxzBH05v80YWC8oGJYozg54V3CZwhN9ZgGD4yKn8idEhh8KkXRtS28FGTGBETaobGaONE6OlTAKfOHPlphsjELBK_cb0vddFd9JaZ7B_EzcXp6snvwDwCdWxFoVMQQ_K4BOe-ji2CDWYGQ9CmlrowdWxN4Dm28R_U82250nizhurf854wt3ueXZMiitww8f8O8kvc4HnMok-mQqQpI1UgJMOD0AYYEAU4FgFgJpcYvmHabj7WpG5q-N1gdRQueWXR9oofEkzzR58bDIHmr15_asWeg8N-SEGsmSBHJaIOVXyD1TSDn_c6dUV9_dHce_NjQtgW4zoCqN7DiAtHvF3WfmkIZ2U4dkPgXjcW0GGkg6UdapsMHtrg01qDz_fEtAVysQxaYgNXOsqLk2abRlTNZ-_R5IBnice1GOIGcAwbEeAKTAq5q5NcJ9bZiwyw6h5nwBoqmy4Ibh3Itsjyk3CoCZlN8p9Xp9w0hGF5phyr9K6eJYndeONd3iLMV7Tdkdd7fcLTPO5SO-rCxzkQ2PYKiTSydlZphpZUCkLTz_Ue0-TaSh8jcHhl2bnje7MexdZeiMFuabk56j0q3e2WhClIdOPU0HcWKKceCjalKpjRCDXlQi9xdscVQACv0jGQzUcWQESBC9vmAtfdYax_iMKJMszAeU_RFxW1reTeCu8RK-pgK7tYbH8D-aYeHyz-18ffGvwb6MnEaQ4no8C51hReF4dbf17PjartLMDyBM3Dv1S4yZHZN52RwfX_6kLqRRMkSPf6UdjDe-AOQ1i4wTuLrLhmdRKP_5ohzxgyKZm0BEC0WQKkJsN-Zi-AUHT74k_RQv6lsTI_i4fqYsp8HEvbyz6bKiJiMzlyCUvUVJyqHxVukeK28LKm7F-bkPfiAYhG8rhv_eOmq6Liv2YrDterKYb67tj22fsT109dFw35NC0_Zw6asdGaHWfQ-1jrNWqYj9olS3YIMDYt0ZRSCVQxmqVTOU9pEsl09qgHtEeDW2eRz1h7as9ibYYdSRMzSDFJLni5HxHwLsuxIruMfjDRNCBL3kgSenO2t9fZ5JFQoXiw9kL2n1grhatemEMnist4g3NPCyOOYe91P3Gfsvnct3B3a1DubkKepDsBQCx7_aAyUXCOJaP3q4MvG8nK652uvU0TtpPSNLv0pc0EZkqiFhCe-RoUU0pK3LfR3DI4LxxxFRD5z1IO7TLiJvmMJDPD3k1oikfTtzI8GJGuRxdIKeKGOTf1YSfF7LUN6PHglN2jDGy-1I-BiT2CYujbMrmi2Xd__RcjPh4adVSoWBuvPGZWDvIwSXtd7IIDWSE-jD4F8ONBKmV0FuIWpSGBopenvBH7AsIiyettPLC9vUrHMj5oP1AF8pKM2gS0TZLOeSJFBqMmZA9HuhlT9EfXdGI2GEW_wpdnfGrm0qQ3jVzeBDmPpnopPqXiHMfDCcZKv5MWVPKfYnLI4QISswWmBfFd2rUAOtRe3Du261KxPYewLhY17cXLxj1yvZXUJZ_va4VvBwIzxihVsQahDjAbBn7IiiYGXEducgXN42lrgH8TtrHtBqe17g77SI7voBkbA6O_9nk2e-SkpfhRYdInMJTKCvxhoqVta1NSIGAjK-tcRXxNoCDC3uM-Q6_osmPMMBDf2ZXMQL7FKQ7G2fWwrSNB2rMFD2GfPm86t9pUU3rBhWg37wl4dp7TbnTPaX271a6rqqTr-72B6NaX7YeN1OfqwbkWiWpJi_YUIbn0fzPR5gwDceOh5Zh7uV4iQPb7_Zp4wFLcSZvwn-9zT77FXXgKSMJY49pdzPNodBvhfyqUoYI85Gc4G12Zk7X2Wz3iWwpv-O6NhJVPlKvwvXD2mAkaC91H61KhfVlaqacfHhUitx1F5eGxa3Ki_OD-h0b_Hxq5MJD0yuAVm41cDUHugBsbfJmUJKCizFW2UPYgtkJxaWwLzwdhI21Dr3KWwCQy5-vTxmFI1dU8gpXvK_DWJkKurDl7HjSOk0DaKBGDclKXm_t7eiAyEElX3bo96s0q26hGU2Svmsxd5rAjbfzvd0_BXpgwoir2PaKZ5-mBQKkrB9qdkce8Vd47P2a54daMjg8eM9sA8MVLdlQXSTmZPBW_7iEEBqlyG6I8ptvkf1j8Q1NP09ArziaSPvksABmharNAOBs_VtEGF4bfmR6_3tswxzLmvrp0l4KPSSZd2Rp13G3yRgQL2_39oMaRXlXXRo1g_U--Yh-nzdM8bjXhYFDv_820JVUwPGCtSPSWrSmf_OEZ9zgpggqj_h5ew1RXD580nQ9MycKhiPO1TGNGG_zdcNGosigmie4Yv9zEYwSMutG8MfsrfXXARb904uJDEnCvi_eFK73SXj-VpE4tpQSToks0hkpD4O9SiPhXb2TVQqJAP2oIgYme92hL6a98Q2EExZ-0R61jDa6HdsiQU5U_TVqT-tGi1NgT8dsHy5V7F1CqNWNgwSiRtpx_Z8jyF4LkvEtO4niKOO56ezQxBe_IrEJnHp5NEcvsuSisRuT_dAOoMzaFXdKuyAEJnloWnS5QxAbpnr7UDezKrLM4A8nAyq22fn3EaFV-MTFISqjIsqHEDFw4gjnX3_BFwusq57kSONDk6ZxE8XV7AirFnScwfCsP9uSJZLLIaoHbDBHq2B-q6snWMxjr7Fgx_KsQzf41dDNnjsAj4Jtz4JpT9CXyqUsl5tlfbxdRV4D7Zk-pP9gLDQZvsq08T8Y8J0TUwC5eCw_BepsrZFo_zEdcLB59MswW-I2deUjAd5_xjuVOe24LRbWLOURpydQlcXd_gzYo7hv4U7_kVrrmvokNmKX5k1JIortpwWlrfv93J9wER3rVJqZI2OeZICBJOVGULtcrMrtM8yHLVyqO1ibutbf_g6vkJXH4-daa3hvDndW3_d06OibC2YldHZOJb7jf10ijSw8zlqPkYq7-vCJclzAI4RfdUxfInEQvaeAo7IwlfJXxrj571Lc0THcPgfV908eJMCu2M3hm0rvWo4Z49i-AP7ZsId_-31jXPqFlJsnyH0LAj4CR-qzsN2rBK_O3ZO0bW131SktVjbmyB8CnCoje_mosw99Yc0Z88F_LrFTk3-cVCU3bEZ2yl4JgTUx_DEaucVI322x29IVPPnUoGeKRWVzmaqiGBHxSeSbK4tICnxscp72v9-eQYuS_utIX_93fvigBj4A2T6MaqEKqstEQ3oXMavpjldV9WORPvz-7rFA2LX6HhZtw8iAOB0wcrxOESpt4_ObNPkEsnLB75LKULOR0uKrXR9d0tIrhlDK3kX3xjqmkyW1JhSBFKbJD_v4cOen9NOLS8gSHGrK_khSTNA4ooUG7cvJFT8bjom7ku5Md5QghBMQunrU3P4FxyZA4XGRf75fuZWIJ5t5hxYov8aN2X1A3LA4fY6R7sRqnfFR7yaKrW-NoE1TYl7incVeOlvVDQnzQULA6LMNK60wBlUN2lYyNdwFEcgtUh2EBYuT4B0w0ndnFBATxxnE7JlTBCdO1xt0qHaAjw8OTW0hGWn9xD8OSyjjNfzj6p4AHnY-ogNiJwcslLx22zdRMmSWhkFzLG8vCsmrL3CQTDhWZ0578jq15SmoL5UgYnr24pvwqTveNvxBZsZT7785i4dh9VUyP1_q8Fol7YXoRXzRGRvjcpU5BHHLEVaHGX7ER8OC16S3aVeLr6d2qsCGxQcOD6Ka93kQi__51DTBhdb9w8o4g1bD67QCYgjaG0Kec2N6hIyZk8kaf9jDveby7yBUbhqOlJdHXRZDfCE2C3Cbo_cHokNFzFjn17AfuRQ4Pnr6cC4qLjYwfW4GKsktzj_QVGivO8bPcYUtmPG2rHYPzRzNCHR4tZgmI6hggAj2qRQlyTvgptISUeu51IodKZKNJAy6Wi32Ci0IE-6EIWPF69VJb76VBdh_qEKpkivH9AZ7V-G5qhtXyEUMFA1elyOAWJpwIYZTCQujG-Era-hybrGn8QWNaKNGmC7PYQNNemqe0c7y-v4JwUZ5Ufn6cCFVLrJYudyVCg2Ce039KdFmWUDffX1BsQKz3T58Z7YO-07GUT3ucwzNxoYfcRn7eKhFx_yGNifeOv1KI2BGWPVpiVhkFIpdAJNk8gwLK5fqxUf1R_sGpPQz1fVuW4J8vzQ9WtbTV3Ns0GM3ElE8B2iaBwdZq5HB3IOnEC4-DOcXdrmLjVZ05WpF4ewKEo4jZqfNFdDbQqRmHNF0ExvtGJhiKl3RB8UnjCc-D0Pve9g7n2U9xAdp1Q0jeBhNkfT3EM2UOuEEIty-XuboZpmYB4xcWaYPAd-WUgI6a6oOswuvHaFN8cN_NCWp54fvx018B8It3aq5xI3b137yDg3U9PcXXlVeUggHy0hF09JcOs_cnGJJOD6-sgQCz_57280wGtKEQKZI301Fy6uHXTdtmbN60F73KwFUGtX4y_YjdVYnl4jO96WN6KlyqQ0-4eD0QXHIYWC7uvThjVNRbycd3taaMpLgXKspQ6aHnEfv7h8ss_l97VApnMoisY_3rtZMSqXaKVGnYAMoJnTS0j_UYnGIwiJ5m6c6Syetdd71qEp5mNJ9VNoLO8azFaoxoJe0fLDj9FaHN-qkySIF1w7K3GtMPZOH06qj2B29Oog7_2vLYZqWUw_ktEG-ebkUBDvQo3tLaHPYeWVaKh4oszxDHHUQDVWYeoOKDZw7AyMROcPxbQubr8--bS9xdHL7Ov_X2lqKtRr2AkdkeEjJc5TN9TBfcO1R_--ds5tt1RGnZrwYcwFA3wbKzOoeKU9Z9fEsf94pskP3hZCb9uHlkyTsoghbxhdkB0nL7XVbHynQSrpFUKNyrm2eM_MB3NK-b7gj6vEEqkLw7xr9Nzu8ihEq5biBTz43OaUa6Nac0AgOZ455ybmP1GpAvKGz4SqguKPbsdlQMjNqC47P-FAMdoQ9ZaPzA0dEqXSQFOvnXHKNnL5YajaR7SDflfOGYW5FYo4f00-RsSugaoLqkyLlnR2E1e8CNdVittUDiV5C9_8gN9WgTGnBVcDLsYPCMjRs5fd59lwZTrL7JeNafFYwH6PO0vIKxzfY149B2FpXV4IPk7YO7pAZtAcppvgnAxP6QFqxD8nGjSmbgvbew-Vly0odJWvlrHRv0RC8skSPnRhNS0de07runQfvVlk3V8pU4AXP5JLuFEn9f5ICq7L4USq5-IqO6unPnfpzHKaA6Yi8smRarRLd7pJAsEIJuxzcCbvOXBIY6q44Ba4BJ8YdRDnaBsro96XxC3Hn7-7et2iv23rgbFMOuZp1lV2vd0n8-XGyuHxIs-yq0xrohxtUZbUYjrygLM8WW9vesTuiL3eJjuPI-MqL8FawniBMVbDmS35EK9T6Jq46Ydg3o0cVsKRCsFh9pAdKe1Ou-GjeZoC51__Ls2WIsqZTaC0yHOcMbY1Ofs3T1WCgPsnvL1QtKUFVIH2wulcHZ2AtibKqirJt-DZzvVE0-ax9S_F6vlPN0f_qVUFQhE-WbpAgNumEmGtIU8uGMYczS6xYEpTha01ubtkkQwreKwo9xqfyOBuDgmO7H0QCDnRqEx5iP0Fql5vwUoLx2mYWQco1CNf-KIqLnCQlihwTKqHqhdCX_SzAyPF5pCFJuzECnfJEQhhMPzyQ6ZFVwpMsLW-hNutpzzW1ApTiwQSTub64CD28RCHUPDd-dCYzQkHR2b8Y-rTDO6w9kDCJlUW-AjJOg35Uzt8QA-o5MOhPLOmMzsjEdo7jZDJNJSW5o0dvXm0FzqLPvvbQsc282JOdDfH8k2ofhpA4O7niGwOL2r1kn4KI-H2LTxJXq7V0RRtH-NGSjLoCh_b7mwAlcMxaRfLFIOPgmwnpNpFipVvXbsoyRs7CVqE0CIQu2DmBporzBZowvybovkE3ExeZK7Ndrt3L8qI4scM2F_5mEtxdlLZq4pKe7MEOYOAv4d-zFOBpidcXLM9KZxwZVGa-IpGwxwg00fjxoOWdUproFp0GMmvPRNaxjFculLcAiUrbUaPt3cPxWMSfmo3dapQUbNnfIL7IEsG8_PQyuJsUOECqOqdHaKS7FCZ2UCaURZpfMffiY6WhYYaffv_fSTY4f3QZ8pwEuxTJvGV3GAVRnrj3bnQqlZcYXaaKbSRZ4OT_41A6dsbR3TQodNkIGcxwfdj5jK3vBUV9VPMzaGLxEVrY0bQ6KxCK6vnfX84toQzoTpj7X-ecBYEd9DliEY-KiQAL2jY29s8DeuldOSscaNQcXifV_Sow-sAH_eV3qp2J2QTFo3De_iDJ-nzpii3Y2HtdKrGZnOVPp6WDTEIp_ShM7sYkjxe9VLLQ0xWwMgCIDXWXcj4l4kRo8zhJsFkHEXkBiUNMyjyehEHPKnxDzCyXVOr2IwAs9t-3yCxtnuGuTqc8UorjcW76vk5vMQu9AHTsKYBuxlMIT9cluolJIjfwjjP9ju4n-JYdCEgwHc1xbvGQH7m5CxxMq6kPndWM0eNSAR3TOVHUBRmoJnO-kUqf0dUOK1HdedNUCUAkTKiuPng5SDAUHgvmZrb9w1bhhqAvXpM_vwWsPkhbmO4fxT9oUTUd5hKhbCCeth9cG2F1UFHocUSIa7O7QPUcB_gkRg6BIWuaL4raOx7kNxPpVMmDZrXsM_LaqL1Ki5tc0n7-gydHqpneHLxP_DDGRTQPAIMNYTUmbU3NO47WA2MotIb8z4lzhxjA7Q_I_niS0R8MOi5tONM0EkO5sW3_xfUICsyYx3wjKZ_9_4JDBNvBNYStBY0LIuTfBaqfLpnAgcJpvl5BkhXSedWcHdeY8fPZ3Zqahv1-smA8atfAdYNuf62mKlYKjWaOUD5FOcXPsqTJ_SajBbzZsIZHLdaMVZkL6U5Lxqda249BPu9fDIlkM3b8MjVMyqvttA5KmXfbVGRt3LrKOzLFyw9BHaQ6Lmj-xDflSByybxmvX0WJQg1XllWMoYNwA5Pw6teOmwy3mFI2gC5kpKbB_XNAgpkpZQET2vmHhaN2UwKXBfCiCNhf6G0EtptVt5OXitT78k3kULTM24sj-BAnx4SsDgDEfv8kYfSkOrll1IwhYhyv4nIvGzoLSFSNDKPu40XhcIcb0VArK46de4ACLh2pj5EGMw1j6ffrtamuALlApmeMkhVnJSYuTZmtMKzBRo9pzWPVvwlPvEr6G3jlkI61FlLYnkQJRm6WYrOFn_Zq94j2wK85I-VGx5LlL0okOuF4DzjIEVYeRuVnMde9R3z2cZIOo9qE09QSII7UkhpGKkjJBp9-lG6tOZ2JfSaYP9tJVnc9HectHCLn4yrKyk0Ey0n8Nlg4FJjuk5wEDb6F3WDfOzDLvSZiXTWofsnUY-SYS-p9li2sFbbcNvIDNFHuzaVAaeldLN5TNJArDAYmrw2vyRILP9-Iv19yDTySfxYA0HFyrdNGI3xMQXuVw5qGscTpkYECUnYRwNuPOPyD-u7RRXWWp1E8jGV-HhdUSgOcT4LbnjMywWkp-Op73qrPSWhPA01fSTx0Ht9jfGLM0TihpVYltwMujoYXduzDVeoK19JEeMr4wfysykfVbC5co3Xkz9E8R9avpa9j_AdMJiccIblWKx4HbQhc3eF2GlzRz8V_P2ZZaDCs3bdmkQQN3Dq5aAk9hV5PX4sQpqlhEO-mq-jbJ7uijhYeob_HYkSphCNT3OXSDsJvmmlkmI41DjrgTsuYLdRSPcyaZH5KuFPIrXXK4OWJwY6F2IbuSaYo4vX_6NsvEzuddjfQN1X8TS3x8eLHn5TmmC3XVglOFYGDZi4kRwz660DSlcM-AzZ0CzueaemvgGV9DjBatEVkKzDHmH3nQhEHPcMqCR37Z2X2evZlD_DRon8rZl4oo6oJy1pmbYFuHnB_julJ0Xr54adMJ6AWcMFVYtu-Fh2xJBqgkIYJ5fS35Uv-dYznlgkZkOlptFxT-drXw6zdzspwrWL4XFlLbzktEi_UCUJmLuB7SO27jIFLwGiETFWjnUx4hbp1VrWgXpf41mnNd8KwgDXpdWNxLYJ1GVPqwUdySGVe2DEzBnHh5wwjLRUnwDWNJHY4BQ6Vgaxd2SI8fwBLj4Bj4JYl_nZY6QAb-j00pu6xeuAiFgVhEK81u3A_0JVFq4zVEdRYw_QucfsduBawNnu-51fEnyct-IfJO8K7vmdmGeumyI_tj95_8pmuutauZUxmOomqxiywRzsFzr1Ca4nHjVj72IaiPCj1IpmzKI0abbiC9fyuK2JLSZXzXo8ZopKC44XhtUz5LqtZDoWgiYIvkJUyFNdKsVwXRSI7xg5M3FnB1DmDlsRlFCNB9BHoY_a41WWkmthJ8-jN4E2ISCjFJ4M5jVhaEPjnil6Xe0ZJfkDzqUZbLMxAozJsEMyomOh9MIh0vB8qk0a5siKYa6TVbDU2eazI5ySsc3_jqSSELsZgoY82pL5w67hSK5ydKnFB9S2l9aGKbCwo6xuZLwVmXRLUeXLpIaWxaXn_vy6Ac1Cu3l3v_JMun01nBzd4YOp1_aUvKy6ZoE16cI1UVg1OzVvnMP81tlt5gpKjIwfECwJVIyZjo3lsgoZ8wu3r3cgAU1TozRxZOIf90xLt6HdtAkoE5fTtChkJKraxeyHPnda0GlEiZHjLb05EIKdd8M1utGCcFHZDGlj-uw2VkA1ODJbssYyLN1Pp2UAafIMZfYDQZWcKLuTEsE2WEV0Idh_x_nh0OpdvDOqQR_xZlqowOi1RuHFKrHVr77EAE30Yh8axm3TPHOTqLgKgQgWX4maJvfQpAD45cLA-J-k2LCJRm3xdA0psL70X3eU9BTYNNu5DaMvB0ivaFBptJuUnRB9HsXHGwauLkkt5TOEdUtaxFY1--7AnzU4npWIzyqJ5iK8js5o4DwaA-YNdPudrf6ixyBJ0b6dpxG0yyurGeAvR3eGgVViIPiKvS5QLZuMa41dl9SnkJ4XpxtyqlwRMGss6LFBo9ghZlXLCDVVS2LXgOv8QH17fl_7LBbndmpLADxOZyI779fYhK9Nv8YhxsyELt7KdEN-7sHS-qKCk8679jtgcM4f4suIROTCj9Pcd2Q3PPJsXiQczdWuC4CdRP9AnvqjZLYXBG6o-oSgDbVu3JU7KO9BPzd_bZrBNQvOodYC9npn0xmNPPKjPPHohHOHXCxvAOZhnigYth9SJ-hVZnyjwb7w6Q6qGorBTxaIQkcCom5BFNa1t5ikVjU4hwFgFkkzMbp0QnFqF9bXisi0-U0ayYxFdlPyXIR28AyRkl92xchn4Z4OUOVAeV3uJWjAfy_i9MQUoJzUE5aBP6Fa2t1v1eDCJ4_aXgJiVguJ0DPwhbd3482_wCqWXemDfzot7Z7nYEdnhQCGnNnlJBs-JDm-YH4zSU7QTCxon2ZHSSuN_1mTbEjio3EKA4FCWkJFJLpne_b59laPWf9LoDVmOPsvFu57zDkJ0Qhlj6KIcgXj_KdJy9Jg1VM-bJ1qLCfBAJP3QqMzV0FetZLEjkIl2OZUA0aroFK-Ww8p9tP0-eQKz65iNeuTVy-B_wcwqk8Z-3DOTbXGWA0wF2jx084yksBAPst4hVBRb6S33C6FkbjaOMNjJrUv_zm5z3j00Nat9vQ4RDpJTjEvFihkxR1-uWZ87FYRRtQgqp7o6PCwpG8gjv5tMhS504O6Bi1rKdm6XHIlauARzPm__sPaTW3oHZfWfZqAgjbdzpXbibAT47LxdPw-sVtpglvKr7cfh1W-E0HtBm7KTmONZSljh-TSJcDlE6qLjxF9WJDYuSiCOHaj0l-UIf14bWjY1posokxieSMMxVoyZuhAXXqR2x5gkQvjEA1jr3l90Fuk-u34E_PNZTvKH-PfJdctFvgGtgwXj998SacsMgJ2o-_dBEgPab07N5th2nGF7vMJeRLWjNwNFGsVMJlRrNi2EOLyVgYR0Q3cVt5VpYXYArvVf_VagPle8At1eIaGSVHYc4EboRpU0KKvENStKzxrL7zhzZiUb7plWXk5LO2A6anYh7ZHFbn7HBI0nk-OYDYV6mlq3G89Akgka_wdudqUUTiPXDvH01XHPpn-oi3OLLVYN8pWXKYUHWsmIPklI_XB1wOiLhRtcNk0L-40BC4wXj9BQM7takJ8eF_5T-Lzx2h7l3nAz0SlM2GQXlIkEolOVMPGxqooFrkZ4H1EEc0FiwyKq9SqjdKjcfxCO4pvzrz-BUR0IPf7gdy3xxdLb1Y_Jm06Ns-T2p_M13ROVccJl5uZRHHMHj9A5O9gNXKzUq9hf-4grFZsCgBt-g1-xQC30KCgLnRSWAYC8pA1txMGgOq1bk2loSnl2hxFzzNnyiR_23NK4P6uHRoG0R_drnkatYGY6_-1ffOgJOgIC8bPUry4Qb-xfolebrZu6BgFaGcgpRel_epU9gkZAF7f2u1rkuAZqTzxLgChU4NV3YhNIEWjBElw_FVaYNq58oONsrf9seE7nqCX9vvByNXAQ--Qrl5jxyb5zG-L1A0waqdnllpytAza99fT3iRUxOTvjQkLaU9hkRewR66qSCWyGY-V4EAYbcIvTxaOE6KqNxOCEneNJEHWgWM3DQmqm209VXz0bd5gED47o4mNrD-m7lDB_nOlpqU1MzyJN2GAZEXttppMf7_B5pgoe7rGDpRIN621Gn7FCcEbvax0H8XWfsIKFMYd8CcMwcXpRTiqruSQ7cgQajQQc4kTgofFWXqBhs8bhE-RZ4erIgvUmwGBwZ5lOxhh60PuwFhxFoI_h88pfMRhP3dhhsueZy4BCUsgYEklIJrFOcML3tBT7Zqgu1oaji8It1kiypPxVPyK91q8TyNDplBwtFWqhlj1ScvOZcWdP6Ut1_Ex-KMO57htgaXNYI9ka8qxu1Xzn5EijDhupNJMTHqyun9FTHV2Hu-zaIj4otNAGz9YFqgKv_-YohqibNtBGCY62JqCZmJMguKJ3KX2qujpdGZbMiNruXggqlqRazEeFIlTGftYz5QAVciqrWcYlXyg_2dovct1o1OvH0YZiyxTI7IOpwhB1gKMn2IXjSkhFfoo1KyFv6B97T9Kj4pKoLrs1Oec-4-H-m0KOP_csLUCsIgpfIEqr8ce7ed02GGoZKoTenD4gEmOP_-yGuUhz_0wJDnzLYypL2uLlUKiUxaQzMHxEPCRpg1V9HwUbEMIVlR9tl-R8spPrN6YfN8YiZMzfpLn9hA52wJHvxkFcGbHVylX09U917tqZGNf3Sr598hwGheOXHL-T04-OqHnOI-FXKdu6O9E0FRibbwEy3DZhpAucN8A9dTif-jb2RlUbiwrQlG1iq20rDtn44kmaST90dQzMVyc2gSZRuUU1HnErEmiQS5P7vw319A3OASeHEjUccQZAqSxY7oE-5QQa4sUrtW-7FqanuTzzuJ8X6KiHu6gjIoOL9tCauiflNSC5iUOT0HuAP0Ec2U44wC4yOQ7prcS7eTS5kLAiBhtm4_i_Yg2lwc2d5HktW7jbSomM53YlXkSOyRc2d039oj3G8hSfLcZ6V2hmYbqLJXOaRgbWq_tZDWg3Ucsmp83_XjNGsNP0OHZjys638XqO_ChzuPvPLaWR-UB6NqDcCyCLMIglqWTKv1WuX3XAiUK8li553fJREBB3U3ZtHlE3vS6CK5FrxlWKeV_brvXo7-LZwYihWNlnhj1napxdLS7YCeQXd-mknslfIqOYS-GSXGUrB6UozTclHW8d35N1BX2hkF1mo3gJKdUMVbsTNlcfbX6kDizUpBDqTHS3zZqP5RGldDDs2arin-KVo391Koft6T4kZbl03-kk-E3f6UbMAU8iSAlWMEWHMLG9WOkXoNDZKeoDhYVPPj8VLYwCsSJ1iya-_pj_fQDu4NNJ6wKkGXnWsWUBQhbVFTxFKHpdUagp1qOmuec6eH4iNKsLikIrN64j-TCq08Gj0WMlCfJstKwP9db3hOaQHs_rpEetEfUSJ-Ad2yT0wMUBDdrNjktb7ctU9N5F7oWhfA1G-SjB9OcOblCmawobpCIY0-3RMlyfJYz2WXrgatFv8LGtK1M6EKjkRSxmJto24OFL-htI6b1as9K895sB3MWc2WxBeGMu7du0bEQ7x3od7a9N55biuwfEp2oijtIOOufjatKlrlapu4bCdI2gEjL5GVgDh1oheGzmclyiAwcSfSyz50g_fs-J5A4agsw94KHDYKcpcGoe-mj6-6sM0WMn1EpGmsXcVX0G-LxL3cJLy16GZRBxmY_stShzaUFd4QXNgPNQKy9Q8XxF6J37tEqpDTN0_Auchqr0wpF3c19FrImePfjCRCXV5nx2tDK5QPZPmGSUz5_N6myFRznnjEBp59iNE-NBek0CQ33fU55gK4O3aEYmouT0E_9yFBsL8O1ukWVL3Z7p9CMltyi82_ckRr7DCPdU5liNutUIHD7xdkIBmKCTAtUjYmROLs88cESQG-M6Ch-MacliyH2i_cpOAmsb0p8dj0VNC4KEbEsGIQX8kiWu4KnBUbPelM8VEvSMLBIjEAyeKXIKc8wj9GLmR945b-v7Llohr1-PaW1pH3AE9Tyh83qYc-arblqvhPwDpAcawfKF8Ev5lM3jxVDRJm0MmxkZk4yAjVHUdPD4VAQIb0dUXPM2Too9bOvRppfn2YaxMsiwor8YQU7646mT_11uF9pC0iVnNZJ00oxAVy_Mvac-oKy5kDOUIpa-FGsMkysKLAKCFMdeNmBsExMp1SoLODowBXSjzNhBgbpGOFHN7ke9jhm_SZ5Q_8o-nV9pnLDyFXjGr2KPAdZO3mNJBWDvq5DVw_5BIhp8FpR7KXpOSpMil-bZvADgGxbRiH0QM-C0wD5QG8Bwzw9Z2LgE49bIK6cDNU53Ox_Udesk8xWkQaXfQZ1-8HO9Ax0sqOSaSP7JB7ip0h_ImMdQmXOZ4OS7jx3f-hGc2kSQ9QYxAOtaDNk0lbhQC5iI0dxOSxY_QbZrOn77EgdWkvneTPgQivHyg8gukwp8z6ofaGQh36s_3W12WrDCjDnXsEBCvrI0AkE21LMug8QGSje1n81Y_ZDhHR6twqI2nqPUr3ZdgWROvE5ftdxL5Wle25IMxSmRQB60ZvMmR19SJjqYG4RQP3Vz88TVHkI478CPnycwlMDoaE8vGBCCxgciUYaPp1Fe-spy2hqyG_FoqBezpLuQTzgNyQEIpJVkw6MZsKN9DLKR-i8PdNe0qIVSwL1wJ13SApkQI-Dwwr9MfXSYRXRRI4-9rknplsZLVyMf0qCEehiqBqv1mVLX7dFlqqbylxAli6B_SHUeBTE0EL_JzGvMLkcN5RAiNd_brZGmMuIXM7-iMtNYCwfQ1qlZeEj7XWEyb7i0_weudlckzwJLcjySKf9j88Ksa5b3HwplmQ67x1aKPTMvC5qXI1kLlLVNgj-RAG_NTL0b8aPbewPHK0TsM8GUsbS1YJKlEbrzz6lHzrzghs0q5vusFVssHygBTnJzYTUZn1s_S8-XACfb_TKs3o7J4lnvDW3iJRjRQgZTTLSYZ2lNnODb61o2G6RE4nWSwDTycUE1wY5YjRxsHQr4cHY4kyC2Ed0bhberWW-LRLXQrUFlS2A8E8sYyTxP4R-0WZsxfT4xiNngaCpdDDk7Z0mL7kyJe5G3qesFNImSq9ACrhKTgKybms2t79xRatIYZU61FJ73EAm2siaUoT6Dva7W4FxKFqCg7MM94SNNWAYaapK0BX7vrovebaPwn3JOcUY3QC37OoET_ysOHB6-UIJ3u0rxFdb7w3PUgpRYtEY8Zwwd1fJu61QrHmMVg6T-TEJeAJR8y_eQ1iM9rSXcVlg3HTFzFL5Esxoj8bx7BaqBWE5OXueVtbjsOMq1tNhZ-xhA5nzmOCkmCaNFV8t4soevGXAA6_seN45vMvrg4WEM44EWhWHiDCq8dxEJN9GuNMLLRPOFoJ0tllpCczIjTYoEJ4FBqkHrHAepGwZtbEn8Ba9r0JHu9uGLqgY6Qey5dLuo6h8DvZU4pQ6KCI-nPT1vT4niUN2Xtn0M9wtCuHo9qioqWwvEseyTeCY5dJexhRuM9P2KBoTTXcC3NZvm2899Vc8iUeQjITSUVl7BiBqQocrA7sYHsWAP2lIjWQt-oXq2UK5auyGZuYm0IO2d_-CAoGApjOVnYEhiN0S1h7CBrY1PMOIXKnkQfJJtTtKgpYTb22OadrzkK_IWMZkSuMX__lzdcP8n9LH1YsfoaIPl_wbFGSDObvlA9K4108buXACsNqp-zlr0jtsZzpyvCyK05aE10WFp83kiybV85MwUqQOGmqU2_uP6al0qNZjR3cHk-hDH1NlrjaS_wiFFiGW8rLoW9i60i-6tU4RRIsVm-d1BV85ZokqT_EIAk_Bo6Kd2olTrmAv-tk8VxMfz5w6d6XmkuBTQJb68ndHO5UrV2EDnYSg9Bhuob7n_Y-wUoeQa7sPekU3xkjCsT8DmxemefvUDciB7yR0-DlSNSUCfMO4MZu5E9CBf_J94CrRh9YEMvfk6xmRFg4nz6UR64sanHyXqki4D7yzMZtmYBkfbaEIyXQcorPAQ6gSazvmSRZpyqRvaZKDmfVKKCdxMpRSlFxizFkiRIhsPma_Ahcq88I3DFpJCM0RxQGBEHa14W7DzJcSiL2_z_2KQH8VXATFRpx_a1s-AyJPKU9kKih8Y7baJ4qSedCqhV1JlSHWomisAizuvs1R2NCG-axeV6JcSy9RoIRg7PRAHZF6bUnuK7cqsV4NASRJAozJ2WV4K5qrGX8v6TpahAPPtkz_TzyncFBFT29ID-VR9iCd8fuAMuAiOboAhuUOSHYKfoQ_gqyVO3kwOzDziKhjTTIgx9LAvozV8GXudusbOKKZawHQmiGzoHb2SwuglXc2PuxLBdztDOCBJfWbmFpyiaapg0HZbjuZ0-B5GDKa_nbsU3Hu8vdziMlXGkjidqbKrm5xI4cynFEKMp3NtiFm4CgZHAsnESe0W9QnqEw9VIuHg7vRHTERrpsxa_E_ludr1lxmU64fbiMW4_6ogjMdGZtNI3Xz_U10jviv-jGbMFoYJja_SdOWYxrFgGiVOF6kzrmOEOxeYvNpqKYuqfcWID5niT_pHSGKe80QMI7l5o3gf2OLY7mwel4khctMNJmuHs54Ks456Qke4jJ26Z3Rhelg9EdxhFkgAKub4q98gAU0zazs-6vYs36ZsvY1MBadMPY4gNk2rR71q205TLOH5DPwosc1Hz2FyVzmZ9Md_1R1iGHk60l1MZqlqlvIk633_vrP40bV1y8MKDTIGlwTgxdXhaifY_FvaLRq1VhXZNb9fdiX2tRPK3sjWCUz3Pc0UJwdXj8fn-emg4F62TjTQPI7SN6rdGW4gBRsupf_puoFuaH8c-EwD5C8lLCfWP3KLgld1JRTZlATen5KCc3PkfzIvRlDeFm7H3i9Oy2nWqD93y-WGvmF7LRoQcb8m8Uy2QCDFsEFgRovXaaUzyxaxMM2XHr9XdCojwkJAW56nyRYRY3cRwiSnQAPxcmaitJJdLuEhGEHL9_K5Pvesuc9NMhLSmCQEW7zqCStNyKs98dxO1BsUe4fdg0G5IoOuCIdPWnVViH5JYpZd42PHtFfSXKMotMuTIwrSM3K5YHI0e-z6mdjV9bpSaCoqudngGVIC_XmfCWAPxSaI7aTpmACd0V3vfn6f1tymn5jfx71SMsD8dfW1DHugZIvKXn977jYlqRXB6cWAu14JzAje9hl0MIgvr-nRW4cfz9tC-32ShSf4aTlUh9fj0naqbvuP8IhdSrU4ALfqO6qJR03LPKfXaI_C9avphf_hJv_Ydd66KlRFpZ5rzSvp93__u5jhWEcU3llxSdslidhCWcZrgQvEOpw4KFdDs_dQdl4KGJaFB3VZjit39IByYVOOLJ7jdWK0StS_V1FB8mcekFGTX-nIRTKFRHG6ylUG3q4bt6uvLnQSHiogkrCHWg9hGf3tYYbl3YAJ25xiE6CBOULE6Fo-UovDs-HWAx2SNMEMn-l3D33MHROAprEx0Zsoe9LAPf6K7O4wQy95BtGR2-nsaBp-dqRZtOPLX4pGCJRI5oJe-27IewT2Da3-CRt8_i1TUVr4zxXVPs6VQcNVpkcibODpkpWrh96s-MlGkXXepzr9NQh8dkC1QnEvLLMQ0uM9QG1nZWD1ONZRinnjPslkPP6DMkzdjWc4-bkB3BzfIetcxzLvYwgzB3eTCH3KYRCl9EkjPQDbghPAk7exlO3FS5C5vJK1EcHrng1fsd6sAZH4CCQNQRVLoKfL_5erqemxnnx-N_Nx01pxS89S-wjSpfilosYU9Cfc_W4wtiXAV6lYI9d2D4R2PAQOIqUjwiZ4s7F-DpvOHoyzD-ockyfUwAgzMNxhxyW7jN4sJRZdstgObwEcfgnS78l6QgDFw4MsaoDE0zniTTzpwbJ65W8ncaIuIcaMafv_8cOi7L9O7dcBmrmfhu8cNMe-UvPHhusVE__hciCp__C4ztndJl7mO6f7xQQcbMNd9SS4-ukp9F2MSlJJiTYp0du-Phe-ey7UI3AS20cPibkzOfweSktyQNGGnP2do-_D4Ul7m8jvCRlTA0zngLmLT9UXkGMs6DB-MaVoOijBySngT6OPH4QIxMFnOayAkAwkhJhzesfPgm4KoY0CupZXNLXxaOMZEIz9lK6i7AIcPnXrWd56mR8ikIk4Vpa7ParGhJ2uRivpqi3lItJj41nLvwtzQ1r4cIKTCPq_x0X5JIiBkq2ac-Wt7mXRZouvPD0OGklrMpAM77aMxSfx42dILl64yTa7NsyXzqluGws0YqZu2jQn7LQMabaj6Rf2JVMwsjhdm2AWRpb0y6J2EAy7KDX1o3XCxrmrFvvKmPGVDxEb2-CBK-FUDKeXmTWHrSIdc6Fn5FTRF_a7Su1YeZZSk1SJ8FP_JkTVsdjQ63VICuWZ8Qdk3hzziCuPXp1FjQMm1qj7BgzULD-7mF3FHWUHdjvF7J-3IcU8xfrjsNLyPfPviW-vOobdV6jiavr_RoePBGo-ktw6baAisnICY_Kfd2nXVWC8sIVdYd6rXYkfcpV6p6KeG3yCIeq0bUNqc8AzJrr0eVamMVQ7U4fVrXBsJP3XwiIiwQ_wTgg9xQ-Bveb1r072HfQEmvL7DVuAec-PoG5yYruhfPtDmsmAFzopXAc0EofwESyFHHIVscbV589jbq2PiCWXe8MdePP6sDc0JUeCVWFZ0sbxLJx62A-aM3Ii7kLQpoOVuJTLHCH_e984s3eVp8zgbpcQcKNZTTDeGDQRmsFmjLgYTYHbC1CLZeaRqFDMW_IquWKWd0B0JaXsx0m5fU_o4rZJM0v_medr2OP26KBVhOP_Q2ktrr_HW6Sub6bMZ6d5jO_TBilu_ug29JWN8xGghNE-UFrkYm7h1ykB5hp52PJ64LUIQf0njoeiCk1bjc6oT-q0itqN_1ASlVaf7EmSLClDOSm9_Z1dx1MTWGEzAObIZLeOJ2lSmsdIYsdO79NNuWlryeZuIARZQ-sXhg-xjFjdWL-kk6chuVHLIvP7MwKwlzKrQ-vkgjAyBnT1NOlmE7yTaT0274vCZ-wClTu-z3f6s_x4XFGAq51Y1305UTGUjwatmnIXLa5B8DoixStkhnQWFN5NxvrVGdfXaINuZ2-lqtuehRR2jtuJbapM8KRd2VkLUz9EoZTuVnzCZJyW0VDIx4DVmUtC-7s4QVqBNxR1Q8VONVYRFyb3Hv7yfTa-LhDQm36qNpb9vfYKhW7oAh7jfDGGHbAaaJt8A3af-v2-EXolTT58-sTY5rvbUdPB5J_mNhxbKwARvz3Dyp1oi4aexSaWzAb8IoASk5Wdir-Q_GySzI6VK4ngX4cgpAihohwgYrRyxcWEClEw_dueYqxIvYe9hX6CM_TBICFBkStAyXCK47zhvrNzcZjjc0xcj82BNJ3Ykyi3HFyyYaHO7U1ITsY4zTt6L5O4Zl87AMX3oHgK5bwIk11NgLijwtMUPsr2b52fiMdyNd_sQsU_wDfE7HZNPps2sDNJ8osKcwmL8Z_iixSALUcx29pSIxZOfmQxfKiKq54y_z2a2YV0zBffa4eki1Ieau3dXb5rywWXc2D0QhhU-K7U8XlZ4c3TBETYVkCyOGOGv7CDBLDtbRhsm66jQGk9ZWsrrxYmMraklvMLtn9Pfw2O_IdIPBF2kobvDJYAyJomzlMIpOtr2LJX5AaHCmyEw10TggCJ6ImjsMT9ruGAhzgPAxDMOoeoTfrkKg8ZbNIWprU-105eeNnwfj8WggOY4HrthiKFb5LHrHzLoR6l2PGRMdLDGomPsHCyZGXgnkbxU5G4Wy9J5rvCL2uahAPTzoN4YQui4Vtgpdv15BbAG9ByyQylsI_m0Nvo4GDVgVRNB5-a23PWrACO_0nV7ymS_grUIVLKY0QsD9hfdOdW9XtsLGpcVxf7ePoHjThrT21v8w7tUKwCsR8D1wQR6qguwE_RD8TcEoDHcLM7yRUm1qO386Y1mb-heIcZwLtg81hWBv88US8b35JnoZW22PswDVkbTmavd5gEBZ7EAUx-XWegxHztZaSXdrzwugEr0Akjb23JgkP4bKqn-5amMK5SMbd0YBsrqyetIzpEdUEGI0jm6UkjS2pn4Rhqg9OZ2X7V3d29CWYpS0VKqngXWJCxRWLw4tbAj5TPJIBHB3OJ59S8ibPOUR9iIAQKa2AVz4A1wuy4qgKdKEtiPCYLqVGiSfdgTm5_qFA9_AlZ7TcgZ3pTOJZsNj-n7aQcUqtnzDRKmkarifWmYsVHE8R2Dl7R5zukMjR7raTOn9VEgTQfJ7cUhTXsHZhcTQpQi9At8nNn35EXfNEma47LBrKvIxEcsZKiMUEvG_aabdO9OTii8xB9cTCAvh2MyLGY0utUxkuFNK_GVnW-DPwCXb9-ToncjuU9e5UwqcHIt9IGqqXaN6LEhfxQ3GFkrIA2sk9I3xE5hcTpsGcms7yddkzdl9glmlw-KK78lFuHqzLE87G-A8fV0DF-mCVaavWMjbuCzwb9YDBoCyfpFFBdum4_jYjThiDdQwKRHp48hqvg4D_hNJEMNZiNfAD6tIrKPmA4OP8jwuSyJht6RjnExMxcuSpHRu9zES7KPOVDwKfq6raXcOlvdoerlyNSAyqtYHuJRV8HvTh-nzrAcDpVa6e6NhZ-av5gUUMm_VfYb4W5upd-FZgjE-v3tsSu122Esx3tzD6RnBXIAkWKEM12ayRxmQr58QdsWZ8meTV8B0kL8z_Op7bZIaSn8AL_5ya0xYRNO0OX-HTwmH9-Ss5KleVq6DFL__2zGpw83-iueYWyg-FxiMdxJESutu_8RTkagIiLUqhQdR3M24piVxfixMGvJ7fk-Gl2Sb7G5ByGKfnKA_g-z7HuAtSREhZ1FLHReHWCUUEHYVArOa8L2V9bKU2Ayc9YPSir2o8eWmE6B1aw7ZlOlMZGprn9gvwDz-8KU9zrP4bRRH7wHaY0kk_g-ZN9x6zenKI0RM-8bx7v8gCjOrN9x0m2UeDqIJAGVRgMTKBY-1fSMaWt3N_Hy8r5yl_aWA3UEeou85ytnRv-e60CjKHLT_fD8kd8xXTroTvDpc6CZ9-aZewMxa7GwlfSaGmwe_0Oco8tIFW3e7qfe2FZwNNib9s6dQ8FRE4NsLtvC00TXEydzKdhjqzEMGgc7GpdYq2mpzw7i3xqbmUlPjE__2ZNCuVs_fbf4G2ZbSPTKfsWLHDxgwslYsoyw7X66rh9dEz7BW1Nz4qPfj2EWzTc4iIl3DiTe0CSsxjCNpEQ_d91MXwJtCixttVNzRElCO2oNW6h4Cy9keAWzMi-qN4zhbq47gBfjn2dUP85Kz83G1Ipzt2oSfZxGdJTuv0SlgPUwlXTrVptUYVDACGWHPHuJ_-o7rWALtfz89RFY9yghUCsT-d9MmN_jzRtnhgUin4u1Oov_TgkGa-0SLbYPWpmR-QS59InG-_2h4FxTwbM1FEgRqTfsYiRGu-BN6AZHPj2rhZnuqRX5GHby3hgb3JvehE8CFELDRLpmFkhxlu2eZf1kREonPPYBsgqQwf-NKdgOPC7xfSzyjaENigoWhE66vu1GA5fu1KOglN9HaXAxHP6XrRm5CXSlPRdSkCepGMSpH6VEOgzsTciwyjs7tCSpKbQpMHZGqX9SjFVk4eQvmu3Uido6lMcWVYNpYvGLFuFj3hjt7U0IY-tt76VrX_dAJeYSM_WMaul_JDZagXhNoB6ZY6sl31euzdX7cQj4tQJKr1nMKCZO2DURn6O9zBr5qGOakJBm5TEu392x5Mnl1cL74yJSfcqgbHk3TB138-tRNeyWt1jCIY2OHrg6bIrqr1S396XfZmUlOBL0mGB45kvXO4tVN2J2j6pctNL7v8O0Ftq1_fuZYdewc2LtSr0Nu_QZoEcijicm_PnNpPZTq7kDmd-ZQsfQgxGrbA-NpklPdS11ba7Ce40V494hAgO2nJDnjoIPT_MBWmsCqqSgiaO1BYzwlQiGygVAdpFCr9a8_KlrgduT2DQ0SyA1eBCuTNJynV4WOovyOtCLcJpLUQknPOhhJhV_nyjQONgWQKvdgd9OXe0rkrd3oUex5fmDUg30extoK697SFOsblXiQM4i0qM6HYxUrYTNRlUNRiKIuKb7Fg6CpKezAvJDVrjiWxk0HAe3WycgQ6X4DBWpKDTxGQ9w_zvxzIsfmtKbMneZ7g3NBI0c0ja_KA3gOevJBOyCpgdwK-wNjnDONmx818VXmupYEJciLzSjWVKQIXTk148SmOZe4BN4RBuAPal2OUSU_JACNS9D07eervkrao84bUrfGFbNdVp4zeC5Pilv-lh6XQdFIcc6YMwmRm0obxSIk2PT162SS9eELMIIAQ3YpsWnnQgVnKzHckUxoFDIQGCC9Q6jR37jh91sw4FKao9FPKvxOED8SCUFL4AkgJNDGMyHLk-2KSK2R0zw53GemKdOEiP3hrQCZvKdipKBv0eK80aR4VrMe2zkvNtQRmXu3NvDG0Lfi_KHuep4BZ_R9awDpEhfkJzjfgeLsq_9Ky52xZTIaRTiugJC7ipGwUp4qwuK7K-55NahYHjwE3p4VZ_vb6bj6SKgv2kmE0fd86olbQYM4Q1APdRk_-kEFeChcUPWmXE0N9C7i2tOv33fmHy0pKeHunCrJZljD8paR1Yr4EUZZgBN4cGZ_FxBt2MxxmYyVqlOZUfyuPf1bLVaykb-R9JEO5G42BRPtry6c2n3O42WtR0e25s1F1eFMTikMe3cvZLSZbDo2V13K2EX2FypLbWH8PE3oYXOWBLY2GrteEN0u7lcTvPR93AHpXIr-P4yWHmS2cKxUoVDEEXJiStN4T0hRIl3qlPSq7PNeDwDg04whyJi_tDftnb4ysw__GcSLfIvXWJ_cqGA4ZylBeZ6YXGph4K-CLs7BbO4DM69hw7-NfRodBDdbsDiR7ui9p6gLIvdljxqFCaYqOh2kFMFE1nsFx6pB9xe8GuFoZ58U7HdUZFW2sSonGTGjtgCB2puDiHUA99UZ8TvH4tZIvH3WQbd4Z0myXTFZEing_5FeXarsKX7pjJVVv1RK_FbPa4ojF34x_ZyKhhGe5SXfaoM9w4_Etwf6_QFM2EvlySF5pbzleg8BzjX2OG6bN92gZusl03Y1gpWKDQ0IZBXMz-FwCNpC6Z93-9RzjXNSs_nNHuytykRRIYPGXHPkJrBWZ5CdNlKI2NHysav8jcmNOeQUnyftU5U91p1rdspXmmYMpDxKOWjNJXAJTlOkp1zn4Y3QenJ65Iui5DKkP9pfcTUlc6sQK0LVjjKgb-hD-7m_9H3CqfhzGDrx1sz2gyN7Q8GUpdRE_bXTBXZcXmq438eG_IwM0R6H8kjsnTz9qS79QsTaRCEiQ5lvYguAeE1IZ1i3XVL5psSAFGMpwqF4YcZetBbKoweBbnWBPM1ZSwwimsKPg_ogAQ7TY9SQeQ8tvTIkdVOgxERXxhe1ZdxplnvV01E09x0XxwWIIYWxPWESAJQ1v8LwSmjPC1z7sahDHWZLsO3pt1JJxZWYpY9bp2tUzlAwlUS4_3aUSPKv1k33Juk5-iRQQcvbmp1rr-mFaGz-Uy3b0U0HfNO2FqLRw-crTvXKmbsuaCxdeeJZniqc53WDrFS1yvo5356JfqYGtKyKDDm09KH58HU9aOTJuCuYXcD3EKEsnLKV4ioUtQ-jOy05UY7iOR2R6Pfjo4GiHFMYgTcyhVz4GfcCt4IZZeZA6cQIUYo2OXFAM7xQd4EtaG2HyR-KudBRRAvrBkKSekS88df4ywl9UiSDl1tof4GGdaauec1e3YOKt0kRLu1msD_alSdy1f75CLDDQuip7NEd5phiw0MnX66TFkHskTtcNRn1b8aLGxFGZs9BWcIBVj6IoGvNkuOPKY50sf50zGBz3GZTMTMG4Iu8qLOcEN2JCAb6JNKJQHwcFe3AxmDEdwhPcbcpiRtNM9r20OBzPHAtX2dwkISDJqRRRHg4inPeM_RmTqnTwoXKoxvUXmQu69SsJ1-_X3NzjUxktUXUQ70V4rZUcVeI6s3hDU1wjf4SFCuCzQ2nEGi2qSxaycooFfuNE_Ueob2WtJivWOKS4Yq8PtUJVsLx9gpT-WVR-Zy1oW3ebqofOjvkwQD-3_Wu73b8w9lPztv7mNPRyyiHv6vd2K2ksn_936uyuTEQYZ3M901kdvf-eon7Wpf27JzUZc2WZLGGpX1B7Bm58ojP4mgL_GdJfuzQR-kdYf1-BhS1Q1R94Xduc_u9UvjSiggm6Tu4WzgZIJGWShkLj2aWvyhDjpCyBDWjQKn1wvZ2NtQq1ORr_L2S8Md3pJR54Zy2s7z0T4g_j2XLbJuf1d1yFcB8Njy8roS3CLpq0efuYOl8xBfzCGdgTpiFIpYlI1TUxPGZRimM2XNrFd-i0gxmsIFGq1nAwdexXDX5ZYNr_RmY7o4nnEOXbFapcwqwPUCDW0QzvavE1KeBK_09mzaB7NcSRzjLrFTjJ3SjxPuj7sA1Sp0Np-4Doa_fKN56TrdZ8afqOHuGBQLMrd8-T6K5WGwO03rSGrL86lQG7p-e8krtZ_ejRwNpgNBGhs567DcR_Kf7m8mhTOYzXLF6f7AAGDL_0ad12895w7LKN-1Yxe8biNtz898YLmQsp2bFkgbjQQ3qi8F7UQFPKww5k_FCFBi5fv0EQgzJ_mKHaxtMzRpswB2nWkslC_h9lKZpym7LbplPRjN7HJy72sn-31i50RUuXv2F2Tk9SWVYT-Rpf--SuvWV4dGM0PMJLCH7kIsxDMK2t_s8n999RERfTkzxP0keY_MHpx-37su65Nk0ca80QPhExx4HldufOEGX4RZ7yznn2UOj2cavYOh0jgPUPTeirDtQhlG7aoJIATUl78PgjlN2uRiq40NWfA0uuNhl8WRnPKkRIU5tqgcSyWx7FFGEaTTZ2UGZ4ysX3jiUaAjOxCqzrw4r2jm52p_MYgfnwQ7zAQP3ah7HmhGVuQ0-e1tGyBzUOsj8AHmjnvpmunqE2dqCAuwfF0ynUvqQHOkSUCAJAYi_5gJOacSoXJMBPJqaUnoYVbh4LXy2oKgb1Sg3TEtXaUbNbnl3b_3KgTjBkTvug0eJZfiXrReAhnJ6XimFzPbaQJxH4g8mnSSxNnasF9hLA3uBEJM1WBCEwUQlJVjgiVOag9O5c2q_LqDHBHRnbQfP7zutRb2r42yeKofseyDO_uKMBIsJjTJi0ptjyLas5yhHaagJ8bjlHTG3_XnkpiG9DWKNTpwbVtEuGhgl9PEV2arYYxrbvYWZQiQBoQCVxI1w-5bXCg6C-GkNtvBrwnI1Fl6BIMJKtPtoc3sQ-YSwL7JFKJN3hcP716eu3v0V-gz9xhLjrdoYvflws79lRAusHhvobfBTdBJhSNgscN3IGQL21OyRgIGcC1T58B-qLZpRn3jP5kaOs-YBSXg2hr7Fr1cSOP1YhPzZsl6bNj4pJ2sxFKUhy8KSIyQTCQavEZLc6LYAxnYfke4TsU8Bj0CkgtUmLtIZlEBACFTjNdG_IDlL1HMbI5UdzHhWDfGqbCMaMVf419MwTOVMm9ou5yOVxz6Xn_DPVcjMJ2al6UffJoC80n6Tl4LeytJnyg0opM6HIovtIgt_v8cJndU4Gn2-V5kAuckxCoWg82mRARdge1Ja3a0AGfG3TJD39jrrxFo856jAfNC53ylaB4BLXrifK8M4l9ylTeECaycIjSkCtXKciOftc02-hvIZoSuZKVMR5hBZRjUBvunX9yQwA7WnYrj5fg6ULXSm7CeMUjcQkMxQJHdXUhWCKc8ABiL69vk6u4wtQ-6CS05HcsZcOkuW7t_I1meeq12M1C7plfAHe9Olm8yercXJ8k8dHGw2Lm8wb6HqbuBimuvkvv9klaw3QNsGW44cX0_XH11WXDda0tH1FsDG_SsUMSYvHHZA-aW1i1_I7o-xFsOMrPitPYwosjbz3K8uyd-twKMeYYdTAMxNbBhFEH0nz6nCflb4JimsAIRmKmWUnIU0oRWivOlvmYxsdn2oDHyZ0055SuWGpwY5gRUfq0o0l8Jaamim13ZCu9JzdrAuh8tiwFRWdldDyHN_82tCP5gKQ6xD-OEe-vM79yrz3BEPbpqHsSQV1c6LnOCvvdrCpJZx0sFh7X8qYahzMR5PO4wRwLSOxDTIhvUmYNOT3gcUvkaVVINS7TBN8qLH5X5KNoxTQ4AaFmdHrLBeoWNgT61LrLVllf6KH_CngWsI4_oHIOUEGicDiNxo18pja4nX27skFN95k-Q4BeoGgl4u9YufS_6owxTFPWtJf1e14cdpviwoVVDgZDZasi4u9nySrZkUTgRGcxJHEyI3zGNwgsg-2fahNzSGmRKg53afzXR-DhUk1vhkPCvskU6o6Hz0hkIqsTPsToyFCIK8qLNvYZLwboimyVD3pqnA1nhWq39Etr4c11SrT90YS3G1faVfTlQLpfKU7ny1_2cg06VQwRumTL5ZIUGSzIBKfxyPM7lgrqiZUEmJbsjUOVP_pcUe_G-0tg6XUF7tPwNfcU8HSA2CHGAEo31Jy7nOE4xYgKSZ2CWm16vagNO6Dg7aybZmSo0Afm0VixzkAST4Rlz3mTlZxofrFa_g7pqP7FK8RKVSbrjGGO8KpYCoZGetY9p9UDifkM6Zkzw_SltzZRcMe4x9S-Z7ZCadfS9obRPyFcEj8Y-SrlzpssFVvTJQK5E5BRdNOvRp4WRtq9q0NQL0eeqnMvoEqxO_Id6AVet-PFcENWun9ZfEXxHF7z5IpmXPTb_P2Tvmy_KKnT_kKjfq3OCZtzykaaTA7440fmEN-zcVYhkXnRtR5W9KZTQ67H8zdTApkmkSpn8JllL5pxO2e50G--fvCfwkt-WYvAbi2gUeQlC4w-1qnH2qttgVQZZJWzJM-EJRSTqfwHPcgGVTXiELCidPw9cTH4YMSw2wRG105ILCGCLXvbfpsp2Mt04jv5p7eZ3XyLT0H4QXHlsmA0BA0CktcqRECKwEwM933Sngsm5rm0_9mZfHFoXHG6Z-X8r-9aNMHWypowI7m5NNh5cjdHqkkwdrxg6JWmDDAV4PzQBoXbFWFW6D-VwTmPRLbijQfr1Tkv0ZKOxNdZFPHUmVLXrX98BFRn9uyEtDikxf8C2gfj7KPhmm3nQRiFjl82QZASFOi3-SDB4OIuIMk22BkUZsrH5hJqqJFoz1OErTZ-JbLqIdZWO2y-y-kHqFobpMACQGzL5KcwhSSpGSZZo1v8Ut6qrl6Wb1SdkT5lKi1lm5WhVIunRP46BYYDtaU8mh6rD_L7QCtEBvNINgMTkKFXWHkuPIZOeZCS6LGNAd_4toQzfMNezZ5uqlk4oj-S8ZSIgceUJLGIw-yPETTIUJvGSFp5S9RrqtNdcHr_o9tttOvZcM9cY6rUw7Di-mVDbWlidT2MNwyLFkfumJCEznkwOO-iXzwv0MtXZIINU91t_QNIJcKdhfVZvLvr5JTiAyZ5dN8IXBjRgOCNv_3-YAQjqDaje3vZ2UEchO_P7aiN88EEdBgyGK08acHSghp0Je8czbsXD0bSzqAYPGSGdSSwobggV4nhxoGt5U-K8C6cWRWNtfTU_17ARx0qtv-roUNOSqVJplfI8OVfD9SSsx9r7nqVPURFkxp6TFlSxS6_dbQfOKLaAOlrMES5Yome2ubLG7PnEzxFo9YO1qTkXyHaLMYSyby-h9pi04XdS-pSbLuoURgll4l-EcDSfPn1mnPfaP41Wt7MOBtjzq9fmpLvXJ3mA-R2UkI-b1Xv9daiql7iiZ3uBpZ_UCsVO3_e4WNm41CDlI1HMRJd90QcRdjJjCtBqXeJ7YOgU4SDWE3JKdR6qVaRGbf-3y2yceGNEdMfM1p1QDrSvYcrZZk3lJ6ur74YIHEKqLEEGvB3nK-SIcT-OiHrws1OaSmTx2J9NLFzsDsAcvBiJBJNW0sy9DwvDgSMZlBLSSIyPOtUFujaEm9u9nU_XpZ5ydHvDTGmSjVB900mNJrNRc-Gf7o1spOAWzHc3wbfenIVS1XChg_W2Zlqzg24uK5cAnNF-d-ZiIwxRc9GvTQxsT35DnFdijXnfPzz46riAmP8j6wrtZoXbJKhF0nNq0KaRYqD93-v_XDkkhNG4rFfftrYSn1hOrMIDCcpQ3uGaT_jeIszucageQinOAWj6uaDUTIRaztCrigrSGWiAjCCbAyxX1QRBy_UqMShWZJAm5IRpevYeG0ffZEgRcRMuhCWlC_dwDxJTm9JfJJNaaUCocDVHDnPIGnPWQ614LinSNnJbox96ywIhegGdn-PNxlBjq-lDFj11fqqd3ll_QsDLLJITlQgUDYxwEe-b_XoNA7B4KZ1GuVPvq4GsPCHy13kHVcwHBa9L994fz-nTTeUJykf4d0kPB7UoGctRg0kBzFPEd3wKGbIdRvjpyWUuTmEr6Sj01pAnolhMfRZhndkl7PWB-RUzGIJIc6GfDib04AQ8Y_ox4VrKlJMtnPrDbROETFU0ZSSl6GnH-52zhkdqgmaiz0pzz5j43DXYdWsWcBcgA9DvwYTOlVdKdOUJONF1rW-hxbXQhCeqK5CL63QJiL2Qpb23gYMkwr-iFglmMw7Al924NzIufmDWCp7ZOI91JfgtcJ0syGijoR_7lrZOnjzIGQj1OsweN3oz3m52sR1zf0hECJmtfcn6pN1TMRLFhGvIivOziqbAkC6DYnB_-1RZ4u9VCP_S8PzgtEYHwxJPQr5K7huMyOJ-Sw-CjB0plIiKHDna-0OToeyBiMzh4gtSh9TCGn-12ChClUiaXnFP5CcQ3NuAZM_6z-o6kwOrJICvuRKpNW8UfmeTJE7yWJtqkPLjj-bhkFutEgitfkl7P57dlfQ0h_JwEvcbEmZPvmp7USHDHbHNlqTrP49tzOgwIz8XFlxDeTpr7lm1O3PFW_GkW1Mz-GdglXzmwsOEruZtizg9Emal3SjoCDoU86NrOcdESLSZtHiSM7hmwysprdZleVMGcAwADqYcNERA9KmtgtY0PpDc32dy6uMJtqt2x2cPmn3H3DgZ_X2v0_KqHzQOWr4c8fTCEKCaXidFiSPcguvjafondYiau_IoVW7l_THVK-wgRLvg1r8okNAn8OX37BfMpvwfRpl6aYtsDq06WX3qK_92-SmyIVnDO-uygLtObwWsvigOflZ-0H-_b9QtT2Z7cvHwMQ8f6nHv0PDU5k7_sNplrlkycbiYdgXU3eo1z2u6jhWfbQ-GZOuoK_9-vRiky8Scre1i-O6NyOwKP8Ng1W1ZFgwgtXIUjtngZMCLJznlQ5sfEhRG6yKmsjJbmRXZDRLv7m9r_2DpIHPHnB5yB-Zf1RGLok1ivQT31-7N1ok-0L1wYTtsqquHFjF10Lyefg-sZUfFyrhXfHKQelwYFq3EEWCSiR-2sQGTxIZ4CTluFAHbFDkd5iJ1BPZHO18uJfS-LDZ7EulhE7419VeJNYlf_tAXseQlD2HY_vYNfOBu6t7rF6KEjvp7ezmw8rUnNRVBngXe80_jha4EWt_W0Rrn_L73_-rvyAvBgOnDUsbvstYEVBO24J1M0-fIv1T7bZRQ2A9lLZvUCCFDU7fkZsEb4dbSCI3sLLl1myYrCCtzej4JTXsUGF0xu1cMYQADfRS1KcDThCJkIKCzQSXaQ5gfppUE20yFSLCDlR45st-IWuYfwK1K7E8rvi_QNkD60LetOcCZuuY23eb_cCwePuhVQC4c8VgkYxxoeKBjvQnw40HrBQPbXL07LPUAu17W050mlHLUqLqO3UEaXVSiylrkDr6q1dgSVD7GZlpFrNGtkEnBS7ZVTMo0LlK5qejEggzUB-PCGLOKsHQZ6DVCDuP80RAtEGpUUOeJndmNkuJDhA7CGJIT4XUdw36nExDDxHcj1abz4Mxlx9qYVpzRLWNvQ9PTRlhnZvcAf0uTg8Yu4uSCWovt12FtVcz0Rc75i6KiLn0GvKy8Yf8u2M6P0iCJeHSRIA24R6cwbgNqa0YxSB23AXPgtIvAvftLZmxh2xn2WY7y5i2qv5wP6ywEtArdNaDntc8P9jlJiICUI65wHP_7aVTwpzLCw1Bew8MRMrd0vKzoQyB3KWvgaDdwRmPjVTWTjfc7_eYP3ChNIaBBMql-7E4v7O4N5g9WpTPcvZ7tCnBH2B6X1ndybPCpYbCiDF1zGAg8kLrkW_yNCWLkWuFzk8yhjUd-CMhsZr7S1OvrbK7wYpdFzfFGnHVTCgCKTMAWJwcd17V1U_g8U7vgBpa7aesTCOLQsNgXrSA1uHUg0Ykjcr5DSNb30PfkxamYGjeqL_ZkKimaIel3le_N_WS1FRQqzBUFxM0mMVKsIXDRCL8vpWcga6LFOqPXbHNT9xfyRV2KyVSFeAAuDDu4olP5TOnhwMgpKNIxuHW7RyqyC07q6VxwrzMyvB2XDKqmUTifCfzRCiEI25aC1wgSk034V-CNHIZOIckxnzUgU_O7EyYxOUgnRrCxdnd6t4p949NGfnmKBtKX_TZA4LtzxQiDrnFBHXIVO-JAr2oFrtbdxm7elneWFkCJztP7RqzmY_pWF2Tbz075uAvwG6itDY0PG-SPBMNBediuKrDMTj53SDI7d3paUMH22EKUggzCqjZYQhYV0dhusTpkfuMPYgCJ6IGCXDdy1SQO9xrYfUHDeCzt97nC-jxgv9fMUELb6YOlB_ILZbw90grU0bwHGvhLJWPFfknc7j_SjbMk_2SMY5jPHovt_4-sWyNcosOZ8-rhetgGqmf2ZExkuduwG9Jru7zl5mirRE_ubMPgyHIkx4yly6tCdgGYmO2pTXhOkj_JghjCyMUbYLTrc9npP_RT1vd-koJoIlPRBftu05budoAs2a12H2dQh3wq4vYLWN7-fYEm2cJI80nBa4dkA0wdFsG2Z_211NMT0fCA7ZE1UzX9Nn6dO5RENzvyZKPS8TW9g4ZpJdELJHbLhOuZQNaXJxzR6b8zexrIOAVpc76YtHaPDBaIGmQrQlVPVE2Z-rPfTS3NeAj85Yv1VvjRSUfmDiG1NM1j_yGdB3Gsq9N0ky5jv172NDlo0wJhoDenwls6ZZ4ACrVz1eKJdhGjNh3WkQ8x1QlwlCrEVFUNBSOgN0L65orBtBxnqFsiBZOw_uMJSgayuj1v5JoRsMwZVt0sICFaPUHSf-ZuIg7BiDKmxMuCncuahc6btVxnsKdAPtjl3UQqQjBP4kT2vsm3ynL1_sSNZSSWSw6g_EezcwplfMOcvd0_svywBF1O7GwBUpjMDWk0-OoYFmAg9jdsbmq4yKAix-9JCMvuqa418FznIs8x-Ok3_JxEz2O-DlAf_csWpdGRD0aB1OiLPItyk5yorT8d2Ak4zXT5dkHtQ4GFoKlB79eNVpv6KPe3c5NvNzxrygorfdHoW4NB7PlQi5veAGOGfws3EGiZKnZiy4v6foR7i_8IyVeCu95-6kTyNav6UaXWawKo1buRNVAmMSYOCIhKZUaKC2Dy_LHsMAWnxsicq-_9mK24ViI5AWqwpT7q0OKJLvgC-dOnBgbnCQp0rQqF3wz5c9HuqctPvnG6cgRcSNDERwxWzLaOQsvIAfF9cGnFabYpaK5uJdAaUr5nAHQhQABBlbWyso15_X4Oa_xFsPG2pnhxxJdU7fKhK8F1_Sjc0bEVpGF4zs2FZd_Lm5xiiPcO-4XDHmJtFEYsOqZh7zMMcYRBAtgMFgKeTN75j97mwghqVciERw29Nt3CO51QDCuKUmIwKBcsQADZeAsWTcQN_VF2HBBlWzd-OAw2gdcxYZ-BkK8-GJxfpbxGrjfhRZGvjUHDG9xAepqbf6ow_RWD0Hz3Jzu3Ku839vgz_YRK_bJenmlsJKeeEXoUmmBwSZZdpDhEB8Ep7C1EY77HIcCFPrVCQeVjNRQVK6_4CjmGtKOuXo0cgzyLN0AikufJRTVRJQUwjEbcMCFLrQQ9RabdHSyXTDvOy3s23U9p8yuw6lKDrj4nj8wkH0rVAWuf4-DEx-6wTF1BYRbJBKWjmNGIwOcRhGjf4HZF1MKUhA9Rq_xYBs4onLKP8EiHuQVsBHmXyVt6Z-H8h4PbjyTD44DRdbTk265aS3lNrpFFBw_DF6BNzqxE9A8ecuZU2_t94Aak8hC6L0r6yHFHxDO0rt61tbS3qG3_DPOIscN3GhqmelL9gtFrhWOs5XSrJWHtpr4EiEb-6wnsdCINR9pmIXgxMfwyNbE4bz5nmImkCbcxX0R3v9uo3XfTIChSEfoExboFsZzzXiObKfTlb7GUuddMcgXxTkLN3ZznNlxKlZkQzUkfNaJeZdauDeE0HWvurnEtbAuN48UEtl2pJOVomo4LGaP-XyBhho_CrkDU0UAyAKr-d2XtolUmP62_1igioO8ZN31-XHWG_j9DwBkkPmfv_MwCuXInUrCnrvqbFHlTxTteWUsUFOx5mU71IH7yGKK3p_nSeEBoDlkGtTIRKnL9nRI6UrcKTkhb7zsthhaW7_7SMuxKLNxFD37JXXgONF3SMRSP35PBJlD4D2Nm1enC_R-q5B3V_sFz9sK2r5ggwBpfOzkWpwRyn1ozyNdzE5p6YnEpi5TobI1IC_vS0ino_yHR9nb2dC6XdTHdqUeLIKF6JaJb-I1gPmxsht0mYCt3D6wV7JKUadD1ACvnc0d8f4HafyF1F22YHzrevXAgFjz3wwj71suybCHzQPL-9wHu0KyTQWwxIirAlGfgFydWgmJipZ4odTiXDAGWhYVWmWN86Vn8c0FhXxBQU43RaB_OwVY_oMnBSEuxY3JZP77ThbxwWNv4z9hysfujUAPwbJN-3ilY9hMeHZCuWWq7w-DXthJdvNP1ioVcZZMGfe1aD8I7sKlr9bN5ZLiCuHB40LEGGPdehaLrRamDchK8Pgw1dIzgFdz1uKIrXutGPe4ldUzePRVDFYyr46lCa6KsMDq_4uxBUVcT7pxOuAb6KrLA8STuXPb6buB6igkYjYX8AgebINX1gamdQj_WB6KaBASVpNk7FIQQT1spkkg7_gdWa2h-6ar0urjyjwwjd6H7MSJl83G65SzZkxHpkXB7wxxLf6E7Runyhd_Wrp0UxxBOYXWeQoy2ggYZdACgDBxT0bU_p0XkBW3ebSQDiWjd_jO8Y4sT-lwb0Vvx0gV3Pam5dB_q3uFMTuVyL20Yz1TaS9L8gOVZYzTv9hpnbl08mixTG0rPeX0ZJ8bXtfS_6RiDhoGN84eBZGb_oitqVd2ya7BI7dgbMuIcNTuGolQlPQOYktI5MauTjx_xkSr9dQbv8q_nK4eQ_jj81xYPxe0N5RrqYGZd5HyhxC48N1l84lI2v8XRIQXKrne7hPq-_zRWUIL2ylA5r8Oq7id9K1FCp-e5h1I9vsLhlEOEIr5oXmsc6Nz5jStYcBgJ5cUpoNDiQ4v8XRNAbgsAy8mIPC7tiU0zpI_NhpP97B8Qj0oeTkuqb98d1iuj8F4WPFIa4MpqUXjWQMA-o1EM3lfG-gmZSaVXaGE7DHVqSAx4Lhl9ENDD1FYIvUnUqIFmzeG_gCQyRPWsrRHhghP1Hjs1tZVBqGrQ4QqaeiWKpZplC-nzwzSzHYjiFx7kwEo377m61PJQKVlFeB34_32VdCkiLDWJpXN310-5V7m1RtJmnXH9jbE2a5fkjpLLWA19rApm9B8V9jXaESDxaU115Nxt4DSOf4BbL0HipmeNbt_KmFecKc-4VMF4ePjiSHj-dbhztBTodilcrUdC-RvhbTEI72A-zprDPgAtQw9giGZYRf_tCbRb8RidRDogR3PnQZ3ebziGX0magBCLFgjTlzsncZpiZJRR9ohya7835pKK6HcuELv0BkZupjvaqjBm664L4LSO3PPN44K7t8U4mRz-TCakMGOMu0zCPxfMLkpIRrMFm5NUR3EVnqAq2MqFk2nWvrMR2u7LWeYycwzjzq2dQKPhlbb2MxdUG73VawTYvifYkHjduB2KE3og3WBXot_KT7npjPdrZMJs03lfIXEfm42tgrpFl4CcBpN5Uytj6YBcS3ItP9okZXE2EcdzByLLIsa_ST1czHzaZelouHbHePVPXIlT_SoSnJ4vjho5mq_I4DBfz8w3zGoBRWgYaQbI_nsjr3XftK_eWIOsPhuvcmGyVvLv3qCwkJ8QFvG99AGmscc3Ip0K_Dqe4smY4yhUtVesDlRVzI7GoN1BTHa250Gt1DObAQSUTrpanN4k-b2Sd3bHGZLoK3oZSGVzb73Ly0EtKWTHFrrXVUzBG_CrVrXMbfi_d4xdSll5swPYn-dy5M11Nk8tBp6qK70a-_CvngOElFA0wUx4-1Nhi7YJJqiUEWQHZ7ALOL9Ebh1Cdk2Zo0jt-J_Pp3vkDyXZf8pNtDnxjEQVKHobl8Ct471h9NE1dobzYGK_gejMv_2Sxb4B5b81Qx8oX01F9tZeiiTBcWC1nVcT3Pc4QDKEW93Nq8ItHK8Kmt04y3g_RCiS6e51UA54MuEodeR_c9vv8eIdotgwFURuGqnMTLGhuClOBXPYkGqssHaGIzk-ded9P7Iz6K3fSB9JyiFI0FNibeOh9l3O5ok2AeQ-zvdpKltaG8w1WERNxHkulPHLWKEiD1fcY423vb3P5DWW3ws719NGAS6qlQmfhyN_abGLg_P1SDTr78wSCN-zC_WwAZC42cVybq4utgmkpj8hed_SzeZacydV6AE94G9l6mcwG0zDtJvOwRwagSvRgBpHKkB04FjHNY1DzAF6KQ1PC4k7DZSR89UJWaQc4GgTCJFH_z4jpbSSK4uW7oS7zg2GjPcaGK1NAr1mshJpR_iH5rZveGFxZP63eEu7gJZMD8bqmwIcgbWq9j6aM3jkRJGg9ydCEd6n-49VCJq-CJ7E0XajKL8fFzknfTKst7dqRAs4VxO1hK2SNUsg3VnBdP4cBYoOJVMFc2m9QA2Hlfw7rUUkMix1ZqDs0Tg-IOpLFwwSlaz9U_zd9VDD2VpeEukjdVurUJglF1FcJJYH63dp1qAhRnoczOs3S0h-Lsgg7_WsOC-tlD1ZpQ_3SNGvO0xJwheZAyoXxjVC5B-zyVa6Us6BjSqPmnuno7udna5ukA4aj7bR5LcWeY80N3CyXRyLAQT3YKBW0-V-o0vKZB9QtF-bV0pdnf2Mp1a-9MOmdSr-eVvUnAkXY6cxr_CLXKoKrKbvxnTPBk-y0Io4F7pRRpGhpdEPFwXFDq4razmkIBBQqIaXl2dWlCRkKzs6mlrRrCYDMd9Wwk2jK3pbiSqN1jy2Rq3PoAVNJ85ZuAqEYfLXUkMuexYykLScJM-bKEYa3-SkuKyniexMEjgSiPu1MyG06tX4RNmMW7p5QSnQ-P6UTVPRB2lFKofBY3eMCVODcxEgGGJQxO5l1lNAcydMLyiwhuQU181xsWSzthrnHIcbeKe63ds3UtZBND2KgohrTu01bglqFTej8ud8_mxiXBLtxU2imW3iaC_dcr7jBpzZjJn3eYL2a6pT35KdNqjaXPzas0fatfvrn5yU-TlXTW2C3jwvz9l7PMxyiTa3pDWu2nDtnJu4i4Vqf4MONIVMeMw6BmUm1WWuE3h5VFV-0xbuWHYtMolnh98cV8eAZ8c7kqLcyyO77C5OLdB--Jvvbjpr2KKBIt9dUd3m-djpMGPO3eDRMCbmCZOQJK7OY8IIXcZcPLA48crDj0KkTBBM-giGihbD6OWBJL9FMY0c3EhfmE-p0pJjceUQh33RUcI-9kJUEYGlnSTfPqleBDlZLhV7TByRt4FCDNTjaBIQHTAjeifS1kRVVNsRU0eiNg0JkywMWFeMORL4lN4O8HtoMfCRBYTdrbBCnZYSaq0XK2h3wEjfCxD11T3Ei4YVX7DzoOJcyELMveRgkvr-9D6TPR1MwUGIumohtrAQXCz6srlg1GZ9AfV6ZbH_OPmuZixj_qyIuIykq89tU-aLwdSceXcrvM5pytY2qCHzZ07Qfz7SJIs1wxC4cZO10BCt-IDaVyp0q2-g4t3lwtzSMduj3hJFB2otulk9UsB5Y9Rsp6yW3-vNisGdwP57kYuFJIggOlYbwYcOICBb6vFvu7SJ0MjZy5QZ3sFTDTT_4jThGRZmjtv9zcpeB1gUbN9ZvVz4nstiCPio32RScrClOP-baA8OCZqL1LiNHzJ4TczRdBFsbbvZjWgSKR5MeRRCsuZiyYiczODT9iW9_ALzm7m1Sxz0JFKC_6ZMMyRnFqyQ_fo-CbndLGvZkl6cD0oj-owTBMAdscEG9mOayS8zFj1nfoKenV6peN4N7yuKa5cM0pw2r6sHaVLtqsFJdWDdQ8Sljq9-Zws-vvxYdmebmLcpkZ-VT5OaIdM5cbFpfQtLmNq4Pak9T5-pZ9tfcRIIbmyjkQoFVuXKai68sHcjaZ82DyxFYeuB_dab6sToCFxb81t-mHeLpaOpYC-r1aN6wIdRI8W9JPyVSQdLyNVSWse39xQC72o2L_BvFhBeDTsQBJju_e_mMaEJLLCasTwsIp477txa_sAp-9Cfsi3_mryHKVnagg_sh5BDZNchUGxrJXYcf0j2SrHO5MnzUkYJMled3GVpsMSPFdwoxuPXlWhp4uzvmprwtE-fo84XC3PPYytoB6SSkBmVFZH4hnHPtTmENAF1Igg8hV-Z8g7N_yBQ_LzG_P55UWEkk1cB4jUNALOrFmaXykkePpTABQKAzRyXhpXg-oO_PQJprotCA95c6t3Q47JRk9oAKKAZFiFNjSsyjxYj7VHCWmomPmgZxyRC40C3PZp1UTnIyinAD88_AhaWzZrMlVRKNrxr0L9T_cf4L8OyS1LiFurI822EsFlz2hIqcFe2UkS_MniJYYEpf_A7l1l4azZE7sUl5rocKkmSeq6mLihUGy1fPEbkr-_b6un0U5A7cC9TfgY1Fl45EuRhpmAaM4ASEsd9A2jGGfmqmM_E5oPwczwhPpM2XJWgA34I-HnZ2kGYDQUCykPGYPahJune6o29UbbI43xy6qTuGQFjCMrn7QfkP033BQrQCevtBaJnwvRs_rWuoaSjRztVLGF5H1ajb_1vZBjMvzPSrdFo8EQAQoKodXEsev-dhD1-FmUffydqaKlYHHiaoqPX1CJcRexlTafoEeqjQS1_g1mnq5oCL0zU5L4RbsOlAskUF9EEFDhFmpgtIPPblTx3J4JLnMNX35ZDReuC3HCqpvAKMBW33U6T2bAgqCJAG6NI2nLI6vfK8-vq1vFz6dD2EfBG-DQGg7q7bwEk1DYC5Ka-kDhVx6yUXoRH2vetyx8BXHDNK0hm3hvR3LW7rJ6bC7fR9c0lPqnDPvFlNKyRRsEqYxBq2TFO4REYa5CJAj9Sx5ifbTkNIn5zn5fXUv7URPbyWAl_AxoA3WRzH1dqcOhPH8f0mBKjIQMcsP10w5VzV3Ob0hnq1wKrHkoEgCujqPuCkC6LZBMHEbxGCngke7oroE-HopEj9v0vF9qcxJsYnVJJ9azFwqp1i-RgT9GVyYmuh6hvS9q1nqBTWZRInaT-iRPH3YqR_46YPZWwEWqRo9vh-WspxPiJ0s-pWgWVjycslDiWQdvW5y67xCzdAIR5Eq91LcdWQzY-L2YIV90JljE0Vv67sXxDmLXhBw2ECBJ8HpNDToYsDIy5sWYx0cV0RLfZISkg7VIBUPTEUv80b4qtWQBdovCSwD2LPwU20062AkAIT9Pi7OC1snhWTgsdn4ojFosceO-NVj5MA4SiAX8B31_hxfUkNPnxZYQ6VH0EznXejQ1Djbva46WmqO2zO8m7zDVSDgvKPcyucWtVi2cWvlXa88L5ZgxrXKMlsDGeIiYQH_KPvTde9lprMowi4Zlo9Ixz44JZ0Ypne3XJkXO3zWMq4LVBKpLxLjh9varZGaTyc0SETU-m_ciLRBOdZJpiA390kKX2CXAs6KkelM0-gNpF9VhKD_pD-aYZJXu4blZH7d1ou2BskPZaGIeBDx79dF_66WPNpZWcTZmnzZBDOocCjYwVwIrecA3X7h1uNFe6Qq63u0DaF0aW9j8bbp0HdL2l49eK4We10ah3PAh4r77cGq4zsiQW0Es7-02qxpz_kWtwd9eZQtGz3VHoremzhmsh3fiDhjLxPemkA7-506E18RRzv-GdGrlVIOg0K0m30J8mXbcZCMqt2pup2I-t8SdOY3C_3I9YfjtlFPCipfDSzDUv7YNtdoQBPqKG2z5rTm9BaAvREDh_SH48GPBkCtNwrZP0Sl8xcLuyKRL7sCMV4up6nw200DNkjap9rWVEJdTfB2q6vYJtSG8kSkx5nf-MT704ABRJmb6gq0AZXzbFi4S84GdWXPjDoH4FDMBkn4er0zd3O08C3UK4w9F-dEyB64Nt8_GaRGUZASmOF79Qw3WPAZi_K0dBolg-yJOiS0eAKBK7MSOTaLw1mDLPZ5yUAnYly0G0hpLUQyAhDrHs6MuYhZ1n7qqsI9qW9g_opU8k71ZSZR670GIFKuU8GDnhlUK4nTJ0ipZAsUyQ5cTZlBx7QIQ_p3JDcMC5dUiw3AckFVEE9Jc6noienwnoh-824H0HxwgpH_wxaHEinTQNj2VGVvcawVs2BXEkIwli1LHpLi0-6KwSAZxhsqIdgIcj33BYxXM_8b_XgdD-33-uG1VYkK2n6gTA6-Kw5Lf_4zZcBhTp1ijJZx7RebnTYgJ2mvvyxNdsVHiimu6MuO2pKYr2Rb8Weaa8nKJEefuD5xhZuv4vZZ2FnvcZusxZZtOJMlWU0PBZN9hVsu8cV3VxHDMjvy6Zaj1DIO59V28Y6D1iPH_QkyMCHPcSS0RmFkXslHvOkFJ9UTVev34NVjzZ4vRyykdvjEzFWVSV1d4Hl4Mv2YXPtaK5LFx-nNk7IGce5zY0cUiSQcvMPFtIsmWfAGAe4B0Gw6adZDR8UN597itdXwgYtQ4F9HmQAPOUz9YQWlYNh68mn_0p5AcnUz6dKVqtIMxvsqyxSk1LOaFw1var16qMYQGKUrBi6ABJSaoVA3ayiz2iq-h8i_PwcDB8Vu3vOSgVwTiWx2zIu0QIGeCPRHviWGxiTnuh_3LJJHLRJS_wbYQ-vnsQj86d4pYp8gPcKWmTiHpVwmixIlDS11-xysCuFEddXFINoiFjLBjA6g3AWnQdf-RorW3YfDLsfd_z6zvMPp9eyioNFoY54a0EN_Y20ix4nXbNXTu-JuQj1j1UWHzRJtmUke7VgHx0c-QTzRcx10UgfI8MMip3gSddIZmdXTj4CDdsq7LpbT008P6xxqMo5bAJIW1kEQVedXAli7YXYZI3HnPr9IsrJkwi4c3ZWEamvtsGPyEePsSojymc4OFM9TiWxFFmSF3rmqTCdXaMKZgxWN8RCCE6-RTCYOGTniG5dX15dQVeE3so80epOp9_EDDC2hcjKVdXS0LhX5Ih5c1iU0_uog0kh1CJkwoIZkYuKPvTi7W0xzE0U3XEF3M507apsyAUCEEPyBAtVJRAlwRP90UtI2J6JxlkeltKJja3IBhALMwrzXqrfDXc_0wGDyHMBhFpal1cwYkA9nWSfQMshJINf6B0ie0QeAOGMq_Xhh_JIjOWuuotodWQYpdRY24AvFQbU8DmscDn5rzRlIMzdiG2L0LyMZKEm_4qQPQ2BM2HJnq4uhNEkKvVGqgwly-6D_irmLqyVgqnyR98jUCOUSjB2VgymnMI74Jk5l4-GXJZtlvO3_NS93kAE5p2pNM0Ht6rWDNkjV4qOnEEge3qBdpz9-0wl2z_hUMjSCJRHevnskZjKv-WD9clbtPAPmyVrsOmNMmMJ5QYNb1nEUVQRKbcPXe5-igS6Bk3cTwTkT7MC53hjxRFjGDjbD7XnopIoN4I9Li2QFC3U0hNaFS_yjLP-kdIWKwuxeXSDwyar3flD_PpMo-yD9gdswOUayCj4Xju8WABkLDTct9buRQcDng9OaHH3If3YRBCiSnGcIJnon1WKDkfVsSIm3I5bo2alY7P2JFecZel5ydiohsx0QV3pmLR5lidzuQkwU3K2lyQIQRNq4ViNy1jAjgiCXxMx0Z6IrHwpyM7kJa0FKfIfYBsyGWxIqvVCOJqWTF9y-cWXgNx48yuUgQvZ3vSu7BLyJNIy_uuGWVnswuy3_eDj0UfGE9AFvkuSxc4gCq5t3wIhLdTXEanKrvUl3ydIhAzY0iPpUhqoADdCFddCADCYYPH2QiXNSVd4uQKQb_tguptW1Dfmh9Snwx9i_JytcVl5nTZW9ma4i8VanUzN2h618Y-ZY_u7mDuRO7XeGkXFV823zQI0hY04brj7GDcuc7I7onAfwpMXDYmVHREBoiFl1PRetegnbGqXEuJWdgFrtBu2nFQbMyb59tdLcnNOnCI-bh9ufv-QNu8h_2pL-BGY3o9u1NQJvT0bKupwc5nnjHHzwGBoJobMkkVWgBv-A2RHFkXsB1XgADk5IoXZ0eiLjniVp_skY5nY6UsVcIC1oQ1wbc7JWRR-p-b6LbfdrqIjXv_HX8UQuutRUPaFwkDkIaIT9jC4UuypRS37O3RWRAW6V0bUaweO0w4WJRMo-UXORnp81gwDXCNV4eUBvgxIMdwvfkHthcID_NFkQO2j5fe7kuyQbLRVpUf03kJRFtxCdkrESJUD8JWu0m1-HEKLbh9tBCUVaunaWOTf0JVZ4D0oddzAfaccupSPAaA8vbAQ4keJwpS__FmkrX6YWfIPYeZcgm8A1UDWWmoIWKjFbZw40hoVbS6C9vSToyEVcOvsRyWhbVfYPxTA2NmZM7t7jwPeGmqE7lj4Hbwpe64zuubqTdluoAF2qTh_eII_K2jXLpvbV-WEmF8x3jfVEfXbMi5MXzPNAoZt_S4nyDd4ERR0LdS8cqQA9MFmG001ecU8LbVZWR3Vfi6CsB6lzlIG6OL-QPcZznwBYzSWfnaju1IBd7_ZeenS_pEAxnvNww_ceKkjAOAlWK2b_6L64zHdu2wiLoHPRnm_xwfZXAkRVu_3aDFFxlEZoTbuFeVw-3qphIP3m1Uqs4zk10_rK0PnUPqA5NRx5iX960EWaknAd9VbVnBYSZwIYw0DNLVTLR18_xw4gEWo3Ljc9S8ZxiNTulcheT3_gNAX046zxMrvHXhPr15Aj6-C_deciruQJFYpHWYyfKVjADbyTsTRbkcwW3KBfl2VO15XzIH4vPyY_kEUSlip_KScUAbbdYOKRmBmg-AXso8Bqj4DN5qzybdPoH1X2vF13Lp53Zn7JNX7hTOU0F0dVKBmxkYftIqquCjtFpFDj16u-ObH5oA4_S-som27TcyUmIbyHjcGi0s4kdRQCJyH4oirByK9RZjrWvDdjCKUP-kprzw8XdqwYpKpiYlaXKXs3JzqJMXzbNHeMbhkJXPXmj8JOvPYRp73m3q6xGTnwXne2u-9zsDG4VZo9l7e_yu6Xo_BykfkuPWaLBGN7dx50dNJbIJGmA0SUDPq3PM6XkMguEL9zaXnQOo1rFW7PvvAHovOCYT2-tWNMJub-XrQMbLPv9i7gMv4Howjv47jYMfoj_G6Bdnc1N_A-63OMmf0FyHfPJXWA6RCBKlFGLo98QmFWq_MhNv5Jk0zIEwvjZpR9jb2sRfPvhs57LeZ6ULvEHubvnf3i6Fo_csm24KMxMvaujeBLPf24uTjUv9z6-XO0L5xlzmj6hE2Yoc3Nux6wz2D9zIpONOy46AdyA_lenGTz5u1bH0f20vzrUHYIg16-ctEoDph4Sl-kcAE3GHHL9ykS0siRx7z8vM6m1pgtPxPXHS-jyoFxj0H1RNeNab22joHuRch2Ha84fPmY0AaKqBefkrefgEsZd8Ta29KLpWlIECMnE52N5he27wSfHhMJwq7p6xsN9ziZ3RrXOHRhsWc9PwwLo5DBiyvSOXJLJeh4_2iRuUGub77svJ3vAu2Dp6_WwljKiIb4JtrzNmAh68AYoi0uMJbsiGoQNChN2S1x2DThS5uHy4nMfS6hT3-cyN3Ios784HoT2r4TX5L9lMK30D179lyTbIhQcZjxmtA51Z_1u79oaCw54lun-nR5dhlKXye2UkXd7xPT4EyHC7Lqn0busosQIl2rixnATC6blDP3FftqPO7b-0INPch5leNVK9fKoktyZ5uWFSG4QVbohJ3gGmjASI7poEQ6zpRInXXYR88TGo36_tyel_VGQoy1o2g19OwYaMpxFdPipb0Cv7IHlXXExtQmE8O3pr4NNgJjDnjx59tOEo83UFQ5kJnlvcMobF1wpNIVeUHwOnS-vnCGZwSAha9o0h5IAQygDG-NidA8IatF2zTpjL3AbLSuiRqLqYVKtqc1xi8CudiacJQHYvyxf4ERLIlBkd-LE5nwo7LFJf_ug03Hf1oeuDQOzu0IkQYfytgLlkLsFJJerZAeTRINqfbSHeF0KrEMnblNTnROVNcsXa9Pcl2qqBbX1Ws6yVmDgZ_2g2lYomDAoj8_SfVpboEcdTKYGXO_mngv5xsHyALtJ__vxT9AsafF_aLq1bEYBC9uT1FY1nLDwqczKgkIWnPxDuyImlTTO6KLkksEwVWv5cu339kHT2DOnzg39eZz0h6nU7K8bHzfVR2nZSrvh3rclQyfzJSnQ55Wvc8tmg8mbhIP7oIizCq8ruHOtRwzWxlHRiYlBN79yAreDi6cQ7ppRLh_MXSdj59pr3m7E0NCFh_E_2dyNDekwv0GjTKJLyQJfAsLYhEFEnGmKguJcOEVfKqMB5CS69BV4l_JYb6fIIP0T6yXF4tGNklrWsueR41g-_FOZgVtvFWHC59tkWUCSxbMiIBveIz7SjpCu64KYZyviAFtmcvpZTbLAZbeska5fyI1cKoWNzPIZLFmgAqLDsXWtExSBxu3xRmlFH-r_iA_k5zqT-VmfM-wu2oVHRaroL2HfEF2IyrnHauFCxcKuVeUfIfDndrD6qhbQ0TrAL3rDkXVrzj8TVIwzJ4lB5yT6x1Jbu7PzxkZi4D7OyC12lLKVzzCIa2Z4LBAcpBO7ibbcKYr4zpMdxnUefzGS9h8uvphaSPbgzcwtqygQtK4_PHLfsqfyXfmWgRICJjhtyPefYMaE-neurttoyrlFr1Vj79A8zs29TdwBTLrqo-6kS6DmFxsSsXlcTwvk8UPVT7Z3K6UD-wGo-cop8AQGOcUt4ksuH0qdn2Uqnv22jnqt5N71jw6GwQ9A5U763sc-yq4HL3vV_XaiGjRtF-gVOZkWjp7ORD-J1T_WoYbK7KdyknbQaHpg2xkPiOykzYidcKhlnxKRKVGb5_M71choRV3zHNDWEXq3NpzdJfbJBkOUWGc8OVwnJi1079NnHS9RXxE16HrHCN7UMHV47mo1mDOLUBUn3wJ-fSZD2tb5o07gmst3_YnHYgOQZI4jff_UPqIp7L1DKc9O_EXAxIGHPV8JmXxq4I2vqYhFzsoYdW01rEOqzUdESd5z4Xu3eY-zmtNaNKtEnF6R99W4Jxk30iukvqSmleMHIAUGVyQ77tmmhr7phhaVV9Sexcbwo7WLPX5yDTOM8WoP7CYhm9cxZRpxW62o5n2Yu6AtU_Z43d9hEmM2M9p59rkTNWk7xXREydJXhVSzrtrB2RwfM6YUGAU7-RsKEaagE9Pli72OeKRItTmecZEusQ6tOwuLp5zkQ4jcbqhJSrZcxGpVXBaDk8iURzaDUdf4Ri6LElr5qrawR5-RQ3Pvfj-4e1MCj5tFDsXSFwfJFEKz9OHlBbJZdMxJczLpzN1lncibYIZuMb2m190UR4tr8zKZBhFPN0aaHFBAc817zRajg035AQF3qLFsIMHYmM8tPoC7audiNuv5ib3gFxfp0I-IZdaTPQ3_BxXJ5xJEKCBx9Lvd-7mf1feFvspaPbAc5urn8Qmcy5RXT8-iIYGvxOCBbSa-qRyv2dvFvQ8J5jzGEAHTkvgCOAxt41_NsRSgEyj0Q1h6J92E7K8NbXVPi9SCkVjVxKakUvldwQtSaLfesUdpKa4DcRI31nj0JfzbFFPAvh6gHJcSr1EFMx6cGrWdC-3ogmrEEvuU-R6wvXpV6FWhZxAkvayrmMo7K9Up-H4JnVbf-GEsyOwGZSmYqd3RcDGQenRTOh9qaA4QU1xmMCIJDpXgroQbevFb8g55V8pU0dri2Wco0RMYEfsIUTCA51SRJWhW94mCqEJLmuhUsWtIl0ADfdb9TxSDJb3gHejAx7pTqRomVGNmIwtr-jskFSSRU8g84HSP2U6HvwItE-L7EeYucSBijD4Ad-sW0yy08zPQSGiCecoSR-MOizzv9RgFq2NKkXeT5XA0XvN06o6Ao7PNbJeT-6juXk1Ih1O6TAcGQcbjov5BvrpRDIIi3RJT1EakbgrQcRPEPEbW5IPhqI-wEj-SrwpjjgoXxeV_IhyQO3MpAk13h_muG3m9wQ22kMKmZtVd1s4DGgB7XUYr36Kpu5P7yonb4VJqyyHAzbYNCpMowEN81Vszj3JjykcJz3E2akybMqkb7xxXBhY6gGcjSNuT-U8d00mpXBHrcllotJ13zpDtsrT_bo8EbM7qVkaUw3aMW3S2hVOcEJqgLUMLFKxXJTNFVlhmtPR_N2x57DdeWYnpBI9_7YHTrjif2X-LZenBdEl9zwF1cbZvxgREFCUCa0txthrG3AqKg2km_EAC90KxTLhQFUfq-iFoNSXXoOEL5_UTUP4-xaWSpeVCtRZQWnw80FPHerzUEsa-NVwQNX-FhIqds1nTfF2y4A7an4cND-q2TNTBWTcf9p32TLV3FktS1G2DfvS_7HS1uLdpvSLfJBDZGTEpn_vktYz-c8OiQL4N3Dtfj49lj0hhHO3kPGaeipgS2CBqh-jwYZ6GpgjSNvROnN-KaMsyfFGQTXnEb2BZl2L3xMgHyhjF6ZCx23mo9rQYcsDct_U11VwheU4n5U6ctYDs1U64380mZb95BolJygCeX3uIzDQa8k51OhG00Lh5Y-pPH5uXTjifFyRVlUHOMIRCmv3LacIUJf-0v2zR17r2dKPwjhrke3Sopz6c8lD0gtVzZuuaW2GXrPRCmh1rejkQI8Jr6qay8UdyHTtzyl50743tz_fzDol77hH7FnP3MDA3FD0FvCgLh93UphehYHVCDlLEbJpQlasNOhh-HBs_GK3B7QAPhyEx0OnAEaw7DCNzIa8kLrDuzwITxHf2lvQQFn9pTbRy4qE4pYDLOLBTTEJB52rYgBjKrM1S_C5UsGrkzKXonD_Hz2PTLPpbwWzRmSPkQGyg3Xw07R6Jp4Ch7vtr8-6DT15E6zLGU3ouyVKhT52rcuqVK89lWLZ1On-cpxQxAVDKOYYaKUvNDyQkr8RAE_sx_NH0tMVSFbBj3hfu7tcqBjSBSgGMftV4f95DVQqoHpGcm6OHYefBuohhw-fvKBaswMLYPD_NeCPAV82WZLV6OPttmoGtWygvp6UQEGxdNirieu2456OUI5aowseJMYE1htGu9taQ0LXIPWD7JrTtyNYTJGHgP8DgnnejFhXr1SewqOdwCPMUBgSLL89RhxNdafy7spkDWFV4oK3nM2N0VEwDtvGxUYcOpMLaJEdg1wFl7TLGCVUbRuFC8B-wA2GRbR0OUExvpp8O9J0eRT48BEYFuon-jNinLPFd9Q5jTQMVOuJ3roK6owli4cTRZCzkrgBUBv8fMYhDE6rPUeaezWKyQXVuJq6Yy3ZcROJ9Aj3PKIPJdsBHq1EM413n9aP6HghMPQKPScgO53FDQBDcSWjGDHkyUUcoYHGBo6w52-uCkhFC4wBVuCQaRvThtHo6Qva_7Wd6NLFn3X_6hFAF5ysCDz0q8WLF_zvBAfgU1waHK28AxGULddA7Ocv0U-XESLHmmm6YfXwxTG1BWHsLbrEy5wKM2Y6zO177_yadAwE7ERI1_AcFaydqOqqEVLCL_R_x0l5efDCuLuVhbQuf5bsuKJSP34-XlPtmpiQP5IZ-jsqjWoo-WYxhD93y0Q18KbAuycfqfQyzsdLuO8Kl7eiZkCfi5uSKX56b6dy1HDFJe2SxuoMbclqf8B1jSMZjkN-27r5NncjCZJTg_VRp47qZFruEnJ2CNzGR_RpRyRJDeLyXSiDIYSFq4dqLa49VfeLBukatiol4QndtZ_78sfVrv_xEZWfhJ7Go5fc_2q8bfxJW6uis7gI0Tbxeb7fDSzehlUZt3kAtrfO7IiW6F98gFCmFwATNqUqXv4wKDlq75paEmdibPlcX_fC5hiXTTXVL5dXI_Wjmek4K0ZsmFEVEU8NZ0S9tUa-YtyUIx8yDltK_jaF69qgxKxbt8NoZL3E7WXuXm4X-bqU0M_9_O5HeCLs6S0ZYahWfHwD2wl-HbVI6l2cfpadj_GtT6T42mZ38n54Jr6d3e4s7xXrtuJB7LiAo5EMw8_BbYNM8NSP2_w_4LYitviMFnatwo2a_osx8_yFaBWXdaC7SAKKL3aHN-Gm3BKe2L-HRGs2MHbqnuQXm_JY40HGdRT2Z4FVt6hqIEautdnvf_7Z2OSl1VJbpRBwZUMWYK3fKV_uzrFRKGSD2wzLoDndc1tvw7Z3vDFVIPT8zD7OffTZVtoD1qC-b1oL7jDcbbsfEwg1yLD4Lb_qhZOfVf_cpZ5yZELQU8nyff4ZHmeGIu7VGz7-Mv5eSbyAXt9qjiZ2hbr-lAVMvni3fGE5hIVGxivOGXI1b8YGY-HtZk4y8TZu2SDl7Sdn4AxzSFO0O3K7ZHwDzvaQBg5pQ3TlUnGWTep-Op8Prn_fahaBsHxJcNdMPF8OgSTc0AxZv3aH8YmNzzs1ALXAHWSWu7L7vyareuAg21YPggySH02D1Swmq2vT6ZjPY6ZSWJWS8YwxhL8tsabLefWYXMRCAWVv895F1Km6-Hq4lGvInlRKOofzDBuLJvmvJX3bldNZeiLURQcLeLrdLiIVJoeJDe8xqUSSHAN97DNqC_fOld2Y8UcoiR0aDG8kWgwymjFbIiiaKVbo6VR8jixBLqYauvbzvpSBls5PoXTEyZd6EdLcneOP3LBYM6s3EgsthVvSKBLDa8MEAMQOP4A0v8a79cyIL2dkeA_46KTfzhNRHh_-HJZA_AKTEwJEqf9XORgwM__4zL5IyMTTYGUV3dfr95r-sT3A_NP2hDaHFXFD8ZxdmLao55XQeVAEa-GAaZ7ojX_x9Jhbeg27HO4xR_7NJYCOYpHUWSYv36UQxC_K6NzmaikVouFZtaExZNx7MFBH7vlQO8xbg1egspToQSTCHLeeF3XeZg46mzWMWkkWGEfU2GaHBc3C7aZ7K4FAkPg4iY-wsNFZZPLrStBrgpzBAkBaPeBpCrxG56m04KpwJy6npypDONjDA-fuUAIi1P10PFDr-PCan1g49VULAViuQijq-VdY1nHXWuI9H3PcnmiSzc-YtzNGlBn8XRqeUPwvu4FDu_64t4HcIT4Y8oXObKJqZ09WlYbIbzxwxUSPwbGq_lJ9aE3g5VF-ixWiq82L32wfh2gRe0z-yvxf3Sk60EvA2qbqCb8iXtFnZluRh3tX_hdBWGmKUf9n6CRe35Qy_nZFFviuNKMUEzsSKR9lslhPg54zckzxN4iFuXW2LGCh1Cd9ccn8rTZJch1QmAqcCcSFfMBDziMr-ROAcqrc3gb31Hk8C74YSdjkbMeGu2W9jFvoP_i7zfuMT9U-QqL0MWp1XOjU8JanMCr5tMBwbWW0pC0UNewS7q-RxWZgY7Xm0FLzbseIS1JW4WjVZWf-sh_o-qsM28xyYjqfFnQJPUNELISB4tcNaSNxs2gAZhwzyHrIJPCBCIUFuDJNxuUUJvRFFiutk5w78ZA0s7A-kDKqT2KI-w-3dvoiZFPstRQrJNFudy5z7U_RFYPH6xLdPfhebkNnE5axE6C257YQ8VwDpXEBvlphxmVazeaUUoM-34XIQQUe42xdrBUsrNL5nlfzoxJGo1EN0rNI3MdqVvpDNA1BDRblldqnmjiYOKVkpNwPhWwyva2qqiWTWjNwn6pjGE-IR1BZ37HuNGbbPJ4TvJJSrahMlFQlQUpstIK8qhDVtpBldxaMhALSnS6KpC6YK7oqBifwRJ3sqf8fV8YddLTfRa4LA0jnFbEbdXWu35cMHROqHN6ksr0ix9p9ulqieWh1XGIA9u5e3j0CM45eGJBskYPWGW4a376zV6zb-UQpoGvLtu-nDZCP7AuRtdFxiyKPjIO7Xt1IH2IdwQDScNSuKXfAGBlCKPBegkgSXjifYuQ-LLvByFTHxYzst1pOER47Ez5ro0RV1yoWOkt6i1ZlPf_6vvLzWksdLwSI2JPU0OukjFPJ-hXGqGMwI2gvThnt-A0J8h6wNIgH7pof_uJpHP1f_w9v-R4TCtQOkdcYQ17bpgUT92UyQwxaeN27DikmV6DT6Ru3-4yxv1l0KOlf23E35-kaUNtB-a5YAkpdHqfKqDF2aGkUDYgLRQWNVCK7_utZQ2lS81ixqkrLUJUafvmaIJfPlVjlW4KUIzbpn4r2esxnYsC4NGBKBId4a29uRgotgBQjfOd3VfO8Dv-vlLrtkdHNygV3R5xw-PORKey-xyZnfHXEVKeK8-kKfXYSVNLzbKip066w2CCX_BOD3XCz6OX4fXN1oZiKV8l5G-gkdaqrYB2S4mAk58gZIH_YkXYLJTet988DGKlBpXORu-20Zzf3J2LttNkK-WwiQF4azyy3o5VZ8vGJ6QpLgMzVyCdhhOs55xhFxBBZANA8novXuVS9luuYhaZBXLKC9lXsA1Li4iD2WI0qibffP3xTJaFu-2sdioy8KvGnu6Y4-otciZpmpwG0sVmZ9LooYyLCeZtZ1Jh4eRNZuIvtmtsw2ChGzBspjRu32LhSoqqLB8PMBs1lCMz8s5v1-lOl7UW3OekdL_o-27Oj7ct8hsSS3MrN5StMtOSBYIhD2d6ADmDHS5ZPt1Vz4pvjTcEIF6sxGjyPLL8wbHN-QyCXytTBgMrYX2kqIxDwOWJXNDh8DoNC2zNYQiG9m3zPSQ9rx8cWfk_gHRwKhKPDIYItows0RK-JB66Icdvn9ppluf4LlEOD5E_bIjZikIfGv5WO-47u0nx5KRUEgN9UMtE4jQnoouQQ-g_6BVIDAuQvilyxUAMIq-rqF0piPVs_bWWVPiITV4BnAzhe_bbK_rTb5u6JD3sYLdoEstHNCrzKRG7qHYyLLi30acP0rGzkbU3QDGSJmKlNyr4tjv-zhxiiOQvFmwW1Cx85DpTFHwPvNmg1_50uLTvkAPNl_wMR35CESLYIJbNXI2MAgAB73MKJiIGjPm0D5OnKU1-5nzWZ_l4rRTZf7XTC9LIH7x2beLoEQbacO65wjK9bkwmSw7wVnPXc3kN_FFSkSrmaGuf7ejZRk-zgumX2TBUIM0TqfHxwmAm-khU4NHCSnCe7_PGer0ddaKvU459MOSOzyJPHwdE-kOYxrGdBm8gygu5xEN1768X07jsvxsx4kBPBkffJcLaei910Q-CeFLB6kL8o1RaYwsKwVIbxwloB_bi4p4ukPWamj0QU3kv05q76gh9nDogK-tmZTYDjMbHw5vzpInPZZXIWH4CxJMAcGln9C5L35D6ojsVh5fLSN1BqV4Fqyuui1vNB6DXQqpQ1WhEOdAUZHyBbYdVbf2DXBlzF0YtgEC79iX-CRstOBTcICMw3qZ9lB1M_BNDihLV8RLTQKK_dBs5b1JKl8AnYp1fQx37WkLV24Wt89-eCo3K9PhXm3ziU7r0LC0poYLzfJiDPKSGYtGscVn7PVMWcvu4JSD9wb73hdQTJbwPE1q8hWQkjkg6rl7afvNLbtoXIrRAMsH9IvNfKHWLJ_8eVEn2xg3UaNEb-mUikaZXrPfrbUxy9d0brqK1rkv31O2RjxtfVj29jU-3UCMvyzHiX6TxfEppMmBcMaeEZL1b5ozX87Z4LvHkysz6kuV7at7M2QSwNtkLliO9_4IXlPfAFOEl0hnDYRHfYMYTnK09EONBfDXp64jUH1R0wrmYFeDhZCRgkTbcihpYJ_YBdcLZaW9Se_1_m9f7RrSFsP6PprO9tkD5st-I0nGv47X_fw9VU8ixWzGAoy3jSFc2TZdWSZKmpOi0_Xf6uELDNUkJmZFjshtjSbXnAncf6GeUUHv30B9H35xKTkS3FxyAUqe-KP-gaV-TTYTEf4aoTEk0D8EF4Bngke5DBYPh1B2YrEKN1W5FMO2tWMJgBIphKKJmV098fy0JHtHXQovHTeivYEYghQ_wWozgmtVll-u10tZAobQkRSBEzhVtpsJWVihRN2qfd7ARbCvSdupZtGgMm0eOAENAujLlSTcheC2rKeMI-awuvNylN5X098xgF7QkGI2DFugEmcgNWzpXNp5dDewHFIKkaI96WE5_h-thQYrDna9osuG95epuVTO5-YuuRP8gbg0ZMTbq6n_BQJ_hdHeIVX9GnojrPFWoU0kBZf3X0_rmzeW3gUcCDfodMIttUWJEuAMeYzEAnwZG7MkvpkdQ2nApV-gAMle6TMbwNvk-reZyDdI68aGQYX_6Sj6c53p4U6YGDJuv4HK8c3jshV5PHqaNxhwusawzgIVANUGG2qQnMz8UGADAZkgNDW9RUU3MoXdZAJ6n5aXjH7zuwW17GiFMpAOFn2nNYg-ocEYL9XHfWBdjK7NqEP4JwBgbceJ0kXYkrXC0H3Cre9mR8He1HXpDDFu2Sj-DXkADV8i-bkRdQ8ZnEjerxFXLh9oh856uDGgE0q8eTtcsMYlGd_vMgkb48x21SJKtLnkmQum4v4oqyBIqZPlE0TwFk5rKeKRX6QbWs1BpGKyVMcQTkfSlzgEs2pHbLg5kFj-WGfAOJWBwVSeYB184kCo6gIHKj18-e0h9gstrCAIkH8mDD8-vOcYsRlQcEANqy6W7YOtGQvy_Pp_rL0JRwd0_KzMnYo0bUWqz-0RKG3EHBglnZKCgpxqPjwQGd6xHiv4dKQ94yNr5LWTLACO33yFUSMdzcs8YAxb3KsLsrTePZmp-ITnPGhTuVp1yDATKeRAnhaPgLNLC3gKyrMU01O7fFs5XoSX-j7H_mh-2pcd8cfkoH2lPx6js4LB1VmQB1lin71V81_TKAQuGb-IQYSNKiWQncdMU5iU4SSjyGkJuRsPmUGYIP3d-zTQzUIhDizzsExPV1im8YwXvc38uPn07WtvdITNAK7hELljHoi2smL7k1CvZhsY19lwoHjOUVyagWDjVQAR5L6AOl48hImjNQlX9cTGrA2e3qoG5VvnwnpFYmO4GqeLjfNT1Femku8tpUGWmnQ3IbyZ-WDMV_aNG6Nm2h7S4VKFv2XPa_tHmmMngBwY1SaZg-y27l4d9IZyfeMibu5PQA_du-7w1k6D06n9teh3H1j3xRamQRkNKsRHy6tuiE65Nv9SNGuOxdIkpbCVFGUGsUopLEG1nsci2EBvdnjpTcS62PNIECeTJKVuE0GqoUtWJCTsbCaLK4-OWxsocGxGRW4-9Z_BNFT1LIAFuscgWJXXTEuT3JzUPnmhdsUzGZ7KJNVaUhXF_MYCJmngqqIt4fWYGdcGc9NPp-KanyA8Oj2--sceWTx2V1YsEd-YobsAdV84RdywdqkKArgP6lEby8FSBBWf6qIBQv-i7peRgCfbt_CCvUxM8BGFJVfvB5lKNjQ18Vn2apQSlFBQXkkvXRhG3frViklKYJ-Td8Zx2WF6qp3c7iqvtMeIFYPOGbDgr8A3oIyN-JA1Zlulf24vdSzZhucxQ6by-lwkJFy8-rDxL4wHvEstzKdiqC4rNLV6TtSP-Y2865Z_i0l4GNBQQV3vOC_tf3e_yXsX5cWriY16eIdK7FHuQLircPXwTD26o1sw7O-AXlbGbZdktM0Op473erWIrxVIOhkjmWwn4SiFXCyaVwRIKIQqQqnmLz-qfJfS-9hBNat2YsQ65w1GZ5yQiYtqyXuU0OA7hOKGCWzA3hHeBFzSjE1ExpNXT6oauIv2tfMFJ_5_2wix9VBEVJcZ_muE2zi46e91xj9xlQo9jwpNjYsxi91WCst6P4iDNDIRBL-3N5HcJpun-DHLj9HUaQXh4an7afV8EvR-t1995cfyzOINoT3cBcyhI04KRHsRsLmqwsaYXh_fG7ySTf-wB8R4-PornqkW-TbY6Y0bDB9gtkcW4GrM7Es_A8K2K9w'),'monthly48')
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
