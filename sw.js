'use strict'
const key='twbox-mobile-shell-v1',root=self.registration.scope
self.addEventListener('install',event=>{
 event.waitUntil(caches.open(key).then(c=>c.add(root)).then(()=>self.skipWaiting()))
})
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))
self.addEventListener('fetch',event=>{
 const r=event.request
 if(r.method!=='GET'||![root,root+'index.html'].includes(r.url))return
 event.respondWith(caches.open(key).then(async c=>{
  try{
   const page=await fetch(root,{cache:'no-cache'})
   if(page.ok&&page.type==='basic')await c.put(root,page.clone())
   return page
  }catch{return await c.match(root)||Response.error()}
 }))
})
