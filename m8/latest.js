'use strict';
(()=>{
 const source='https://raw.githubusercontent.com/t0910438471-dev/twbox-mobile/main/m8-daily/latest.bin'
 const text=a=>new TextDecoder().decode(a)
 async function read(file,max){
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),9000)
  try{
   const r=await fetch(file,{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'error',signal:ctrl.signal})
   if(!r.ok||Number(r.headers.get('content-length'))>max)throw Error()
   const a=new Uint8Array(await r.arrayBuffer())
   if(a.length>max)throw Error()
   return a
  }finally{clearTimeout(timer)}
 }
 async function parse(b,wrapped,device){
  const date=Number(text(b.subarray(8,16)))
  if(text(b.slice(0,8))!=='M8QTE001'||!/^20\d{6}$/.test(String(date))||text(wrapped.slice(0,8))!=='M8RCP001')throw Error()
  const secret=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:wrapped.slice(8,20),additionalData:new TextEncoder().encode('M8/quotes/recipient/1')},device,wrapped.slice(20)))
  let receiver
  try{receiver=await crypto.subtle.importKey('pkcs8',secret,{name:'RSA-OAEP',hash:'SHA-256'},false,['decrypt'])}finally{secret.fill(0)}
  const raw=new Uint8Array(await crypto.subtle.decrypt({name:'RSA-OAEP'},receiver,b.slice(16,400)))
  let k
  try{k=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt'])}finally{raw.fill(0)}
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:b.slice(400,412),additionalData:b.slice(0,412)},k,b.slice(412))
  const q=await new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'))).json()
  if(q.date!==date||!(q.index>0&&q.previousIndex>0)||!Array.isArray(q.list)||q.list.length<1500||q.list.length>5000||new Set(q.list.map(x=>x.s)).size!==q.list.length||!q.list.every(x=>/^[1-9]\d{3}$/.test(x.s)&&typeof x.name==='string'&&x.c>0&&x.h>=x.c&&x.l<=x.c&&x.v>0&&['TW','OTC'].includes(x.market)&&(x.change===null||Number.isFinite(x.change))))throw Error()
  return q
 }
 window.M8Latest=async (data,device,prior)=>{
  const old=prior?.quotes
  try{
   const [binary,recipient]=await Promise.all([read(source+'?v='+Math.floor(Date.now()/60000),1500000),read('./recipient.bin',8192)])
   const q=await parse(binary,recipient,device)
   if(q.date>+new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}).replaceAll('-','')||old&&q.date<old.date)throw Error()
   if(q.date>=data.date)data.quotes=q
  }catch{
   if(old&&old.date>=data.date)data.quotes=old
   data.quoteWarning='雲端行情暫時無法核對，請依畫面日期查看。'
  }
 }
})();