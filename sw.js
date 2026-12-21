'use strict'
const key='twbox-mobile-v773-1',root=self.registration.scope
const entries=['','sim.js','worker.js','view.html'].map(f=>root+f)
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const c=await caches.open(key);await c.addAll(entries.map(u=>new Request(u,{cache:'reload'})));await self.skipWaiting()
})()))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const k of await caches.keys())if(k!==key&&(k.startsWith('twbox-mobile-v')||k==='twbox-mobile-shell-v1'))await caches.delete(k)
 await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
 const q=e.request.url===root+'index.html'?root:e.request.url
 if(e.request.method!=='GET'||!entries.includes(q))return
 e.respondWith(caches.open(key).then(async c=>await c.match(q)||fetch(e.request)))
})
