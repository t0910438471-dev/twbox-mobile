'use strict'
const key='twbox-mobile-v7177-1',root=self.registration.scope
const entries=['','room.css?v=7177','practice.js?v=7177','worker.js?v=7177','view.html','app.webmanifest','icon-192.png'].map(f=>root+f)
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const c=await caches.open(key);await c.addAll(entries.map(u=>new Request(u,{cache:'reload'})));await self.skipWaiting()
})()))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const k of await caches.keys())if(k!==key&&(k.startsWith('twbox-mobile-v')||k==='twbox-mobile-shell-v1'))await caches.delete(k)
 await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url)
 const q=[root,root+'index.html'].includes(u.origin+u.pathname)?root:e.request.url
 if(e.request.method!=='GET'||!entries.includes(q))return
 e.respondWith((async()=>{
 const c=await caches.open(key)
 try{
 const response=await fetch(e.request,{cache:'no-cache'})
 if(response.ok){await c.put(q,response.clone());return response}
 }catch{}
 return (await c.match(q))||Response.error()
 })())
})

self.addEventListener('push',event=>{
 let v={}
 try{v=event.data.json()}catch{}
 event.waitUntil(self.registration.showNotification('台股練習室 · 模擬交易',{body:v.msg||'請打開盯盤查看最新狀態。',tag:v.tag||'twbox',icon:root+'icon-192.png'}))
})
self.addEventListener('notificationclick',event=>{
 const guide=event.notification.tag?.startsWith('guide73-'),daily=event.notification.tag?.startsWith('day-')
 event.notification.close()
 event.waitUntil((async()=>{
  const list=await self.clients.matchAll({type:'window'})
  const current=list.find(x=>x.url.startsWith(root))
  if(current){current.postMessage(guide?'guide73':daily?'daily':'monitor');return current.focus()}
  return self.clients.openWindow(root+(guide?'?guide=1':daily?'?cloud=1':'?push=1'))
 })())
})
