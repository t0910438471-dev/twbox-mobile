'use strict'
;(()=>{
const good=x=>Number.isFinite(x)&&x>0
const fmt=(x,n=2)=>Number.isFinite(x)?x.toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n}):'—'
const signed=x=>Number.isFinite(x)?(x>0?'+':'')+fmt(x)+'%':'—'
const clock=m=>Number.isInteger(m)?String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0'):'—'
const tw=t=>new Date(t+28800000).toISOString()
const day=t=>Number(tw(t).slice(0,10).replaceAll('-',''))
const ds=d=>d?String(d).slice(4,6)+'/'+String(d).slice(6,8):'—'
const mins=t=>Math.floor((t+28800000)/60000)%1440
const cls=n=>n>0?'up':n<0?'down':''
const flat=(x,y)=>good(x)&&good(y)&&Math.round(x*100)===Math.round(y*100)
function status(a,now){
 const time=Math.trunc((a?.closeTime||a?.lastTrade?.time||a?.lastUpdated||0)/1000)
 const price=good(a?.closePrice)?a.closePrice:good(a?.lastTrade?.price)?a.lastTrade.price:a?.isTrial?null:a?.lastPrice
 const ready=good(time)&&good(price)&&time<=now+5000&&time>946684800000
 const timeDay=ready?day(time):0
 const current=timeDay===day(now)
 const ref=a?.referencePrice||a?.previousClose
 const trial=a?.isTrial||a?.isDelayedOpen||a?.isDelayedClose
 const stable=ready&&current&&!trial&&!a?.tradingHalt?.isHalted
 const final=stable&&!!a?.isClose
 const ok=stable&&((now-time<90000&&mins(now)>=540&&mins(now)<810&&mins(time)>=540)||final)
 const label=a?.tradingHalt?.isHalted?'暫停交易':trial?'試撮中':!ready?'待成交':!current?'前次行情':final?'已收盤':!ok?'最近報價':'盤中'
 return {ok,ready,price:ready?price:null,ref,time,stamp:ready?(current?'':ds(timeDay)+' ')+tw(time).slice(11,19):'',timeDay,final,label}
}
function daily(snapshot,pick,quote,now){
 const q=status(quote,now)
 const valid=!!pick&&snapshot.next===day(now)
 const basis=valid&&q.ok&&flat(q.ref,pick.c)
 const ret=basis?100*(q.price/pick.c-1):null
 let label=q.label
 if(!valid)label=!snapshot?'未同步':snapshot.next>day(now)?'待 '+ds(snapshot.next):'請更新掃描'
 else if(q.ok&&!basis)label='參考價待核對'
 else if(basis)label=q.price<pick.low?(q.final?'日收破防守':'盤中低於防守'):flat(q.price,pick.low)?'測試防守':q.price<pick.high?'跌回日箱':flat(q.price,pick.high)?'測試箱頂':'站上日箱頂'
 return {...q,basis,ret,label}
}
function read({a,idx,rows,now,session}){
 const q=status(a,now)
 const valid=day(now)===Number(session.replaceAll('-',''))
 const r=valid?window.m8Intra(rows,mins(now),!!q.final):{}
 const short=[]
 const fresh=r.last&&(q.final?r.last.minute>=810:mins(now)-r.last.minute<5&&r.last.minute<=mins(now))
 const active=valid&&q.ok
 const ref=q.ref,px=q.price
 const box=!!(fresh&&r.coverage&&good(r.high)&&good(r.low)&&r.high>r.low)
 let headline=active?'等待完整 5 分 K':q.label,level='',desc=''
 if(active&&idx){
  const span=a.highPrice-a.lowPrice
  const place=good(span)&&good(a.lowPrice)&&a.lowPrice<=px&&px<=a.highPrice?(px-a.lowPrice)/span:null
  if(good(ref)){
   const pct=100*(px/ref-1)
   const up=pct>0&&place!==null&&place>=.65
   const dn=pct<0&&place!==null&&place<=.35
   headline=place==null?'日內區間待確認':up?'指數偏強':dn?'指數偏弱':'指數震盪'
   level=up?'up':dn?'down':''
   desc='相對參考價 '+signed(pct)+(place==null?'':' · 日內位置 '+Math.round(place*100)+'%')
  }else{headline='參考價待確認'}
 }else if(active){
  const last=r.marks?.at(-1)
  const signal=fresh&&last?.minute===r.last.minute?last.kind:''
  if(!fresh&&r.last)headline='近 5 分鐘資料不足'
  else if(!r.coverage)headline='等待連續完整 5 分 K'
  else if(good(r.low)&&px<r.low)headline=signal==='down'||r.last.close<r.low?'5 分收破防守':'盤中低於防守'
  else if(!box)headline='等待高低點確認'
  else if(px>r.high)headline=signal==='up'?'5 分收盤突破':r.last.close>r.high?'站上箱頂':'越過箱頂 · 待收棒'
  else if(flat(px,r.high))headline='測試箱頂'
  else if(flat(px,r.low))headline='測試防守'
  else if(signal==='back'||r.last.close>r.high)headline='跌回箱內 · 留意假突破'
  else headline='箱內整理'
  level=/收破|低於|跌回/.test(headline)?'down':/突破|越過|站上/.test(headline)?'up':''
  if(fresh)desc=clock(r.last.minute)+' 收棒 '+fmt(r.last.close)
 }
 if(!active)desc=valid?'暫停盤中判讀':'等待當日成交'
 if(active&&fresh){
  if(Number.isFinite(r.move))short.push([Math.abs(r.move)>=1?(r.move>0?'急漲':'急跌'):'5 分漲跌',signed(r.move),cls(r.move)])
  if(Number.isFinite(r.ratio))short.push([idx?(r.ratio>=2?'成交額放大':'金額比'):r.ratio>=2?'放量':'量比',fmt(r.ratio)+' 倍',r.ratio>=2?'goldText':''])
 }
 const marks=valid&&!idx?r.marks||[]:[]
 const overlay=idx||!valid?{}:{high:fresh&&r.coverage?r.high:null,low:fresh&&r.coverage?r.low:null,marks}
 return {r,active,headline,level,short,desc,overlay,marks,fresh}
}
window.M8Insight={read,status,daily,fmt,signed,clock,day,ds,cls}
})()