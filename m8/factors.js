// M8.29.5 公開彙總只讀，篩選與盤中判讀均在目前裝置執行。
;(()=>{
'use strict'
const day=ms=>+new Date(ms+28800000).toISOString().slice(0,10).replaceAll('-','')
const clock=ms=>new Date(ms+28800000).toISOString().slice(11,19)
const mmdd=d=>String(d).slice(4,6)+'/'+String(d).slice(6)
const dt=d=>Date.UTC(Math.floor(d/10000),Math.floor(d/100)%100-1,d%100)
const finite=Number.isFinite
const valid=d=>Number.isInteger(d)&&d>20000000&&d<21000000&&day(dt(d))===d
const liveKeys=new Set(['price','change','volume','br','newhi','vol','hold','bull','rsi'])
const realKeys=new Set(['rev','yoy','mom','eps','corp','foreign','trust','dealer','news','noNews'])
let cache,flight
function inSession(t=Date.now()){
 const m=Math.floor((t+28800000)/60000)%1440
 return !!window.M8Track?.isSession(day(t))&&m>=540&&m<805
}
async function read(){
 const now=Date.now()
 if(cache&&cache.when<=now&&now-cache.when<300000&&day(now)===day(cache.when))return cache.value
 if(flight)return flight
 flight=(async()=>{
  const c=new AbortController(),timer=setTimeout(()=>c.abort(),16000)
  try{
   const r=await fetch('https://raw.githubusercontent.com/t0910438471-dev/twbox-mobile/main/m8-public/factors.json?v='+Math.floor(now/300000),{redirect:'error',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:c.signal})
   if(!r.ok||Number(r.headers.get('content-length'))>1800000)throw Error()
   const x=await r.json()
   if(x?.version!==1||!valid(x.asof)||!Number.isSafeInteger(x.at)||day(x.at)!==x.asof||x.at>Date.now()+30000||
      !Array.isArray(x.groups)||x.groups.length>8)throw Error()
   cache={when:now,value:x}
   return x
  }finally{clearTimeout(timer)}
 })()
 try{return await flight}finally{flight=null}
}
function enrich(list,packet,tradeDay){
 const by=new Map(list.map(q=>[q.market+q.s,q]))
 const now=Date.now(),today=day(now),periods=new Set(),corpMarkets=new Set(),newsMarkets=new Set()
 for(const g of packet.groups){
  const {market,kind,published}=g
  if(!['TW','OTC'].includes(market)||!Array.isArray(g.rows)||g.rows.length>20000||published&&(!valid(published)||published>today))continue
  const belongs=d=>valid(d)&&d<=today&&d<=packet.asof
  const complete=g.days?.includes(tradeDay)&&kind==='news'&&tradeDay<today&&tradeDay<packet.asof&&(!published||tradeDay<published)
  if(complete){
    for(const q of list)if(q.market===market){q.news=0;q.noNews=1;q.newsDay=tradeDay}
    newsMarkets.add(market)
  }
  for(const r of g.rows){
   const q=by.get(market+r?.s)
   if(!q||!belongs(r.day))continue
   const days=(dt(today)-dt(r.day))/864e5
   if(kind==='revenue'&&days<=65&&/^20\d\d\/(0[1-9]|1[0-2])$/.test(r.period)&&+r.period.replace('/','')<Math.floor(today/100)){
    for(const k of ['rev','yoy','mom'])q[k]=finite(r[k])?r[k]:null
    q.month=r.period;q.revAt=r.day;periods.add(r.period+' 營收')
   }else if(kind==='eps'&&days<=180&&/^20\d\d Q[1-4]$/.test(r.period)&&+r.period.slice(0,4)*100+3*Number(r.period.at(-1))<Math.floor(today/100)){
    q.eps=finite(r.eps)?r.eps:null;q.quarter=r.period;q.epsAt=r.day;periods.add(r.period+' 累計 EPS')
   }else if(kind==='corp'&&r.day===tradeDay){
    for(const k of ['corp','foreign','trust','dealer'])q[k]=finite(r[k])?r[k]:null
    q.corpDay=r.day;corpMarkets.add(market)
   }else if(kind==='news'&&r.day===tradeDay&&Number.isInteger(r.time)&&r.time>=0&&r.time<=235959&&
     (r.day!==today||r.time<=+clock(now).replaceAll(':',''))){
    q.news=1;q.noNews=0;q.newsDay=r.day;q.newsTime=String(r.time).padStart(6,'0').replace(/(..)(..)(..)/,'$1:$2:$3')
   }
  }
 }
 const scope=set=>set.size===2?'兩市':set.has('TW')?'上市':set.has('OTC')?'上櫃':'待更新'
 return [...periods,mmdd(tradeDay)+' 法人 '+scope(corpMarkets),'重訊 '+scope(newsMarkets)].join(' · ')
}
async function symbols(){
 const ctl=new AbortController(),stop=setTimeout(()=>ctl.abort(),10000)
 try{
  const r=await fetch('./quotes/symbols.json?v=826',{credentials:'omit',redirect:'error',signal:ctl.signal})
  if(!r.ok)throw Error()
  return (await r.json()).symbols.filter(([s,n,m])=>/^[1-9]\d{3}$/.test(s)&&typeof n==='string'&&['tse','otc'].includes(m)).map(([s,name,m])=>({s,name,market:m==='tse'?'TW':'OTC'}))
 }finally{clearTimeout(stop)}
}
function toLive(q,live,t=Date.now()){
 if(!inSession(t)||!live||live.s!==q.s||live.market!==q.market||!Number.isSafeInteger(live.ms)||
  live.ms>t+2000||t-live.ms>=90000||day(live.ms)!==day(t)||![live.price,live.volume,live.ref].every(x=>finite(x)&&x>0)||!finite(live.change))return null
 const {price,volume,change,ref,low}=live,k=q.seed
 const out={...q,price,volume,change,ms:live.ms,br:null,newhi:null,vol:null,hold:null,bull:null,rsi:null}
 if(k&&Math.abs(ref-q.price)<.005){
  if(k.avg>0)out.vol=volume/k.avg
  if(k.top>0&&k.bottom>0&&k.top>k.bottom)out.br=+(price>k.top&&ref<=k.top)
  if(k.max>0)out.newhi=+(price>k.max)
  if(k.bottom>0&&low>0)out.hold=+(low<=k.bottom*1.01&&price>=k.bottom)
  if(k.sum4>0&&k.sum19>0){const ma=(k.sum4+price)/5;out.bull=+(price>ma&&ma>(k.sum19+price)/20)}
  if(finite(k.gain)&&finite(k.loss)){
   const up=k.gain+Math.max(0,price-ref),down=k.loss+Math.max(0,ref-price)
   out.rsi=up+down?100*up/(up+down):50
  }
 }
 return out
}
window.M8Factors=Object.freeze({liveKeys,realKeys,read,enrich,symbols,toLive,inSession,day,clock,mmdd})
})()
