'use strict'
// 三榜的日線計算。狀態只在本機讀寫，唯一顯示輸出由公開介面包裝。
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const pos = x => Number.isFinite(x) && x > 0
const count = x => Number.isSafeInteger(x) && x > 0
const code = s => typeof s === 'string' && /^[1-9]\d{3}$/.test(s)
const nameOK = n => typeof n === 'string' && n.trim() && n.length <= 96 && !/[<>\x00-\x1f]/.test(n)
const pct = (x,y) => 100*(x/y-1)
const requireOk = (ok, why) => { if (!ok) throw Error(why) }
const asDate = n => Date.UTC(Math.trunc(n/10000),Math.trunc(n/100)%100-1,n%100)
const day = n => Number.isInteger(n) && n >= 20000101 && n < 21000101 &&
  +new Date(asDate(n)).toISOString().slice(0,10).replaceAll('-','') === n
const cents = x => {
  const n = Math.round(x*100)
  requireOk(pos(x) && count(n) && Math.abs(x*100-n)<1e-5, '日線價格不符')
  return n
}
function coverage(a) {
  const tw = a.filter(x => x.market === 'TW').length
  const otc = a.filter(x => x.market === 'OTC').length
  requireOk(tw >= 850 && otc >= 650 && tw+otc === a.length && a.length > 1500, '兩市行情不齊')
}
function validState(s) {
  requireOk(s?.version === 1 && day(s.date) && pos(s.index) && Array.isArray(s.points) &&
    s.points.length === 61 && s.points.every(pos) && s.points.at(-1) === s.index &&
    s.items && typeof s.items === 'object' && !Array.isArray(s.items), '交易日狀態不完整')
  coverage(Object.values(s.items))
  for (const [id,q] of Object.entries(s.paused ?? {})) {
    requireOk(code(id) && !s.items[id] && Array.isArray(q) && q.length===2 && count(q[0]) && pos(q[1]), '缺報股票前收不符')
  }
}
// [最高分,最低分,收盤分,股數,當日因子]。f 是保留片段開始前的累計調整係數。
function bars(x) {
  requireOk(nameOK(x.name) && pos(x.f) && count(x.n) && x.n <= 61 &&
    Array.isArray(x.tail) && x.tail.length === Math.min(21,x.n) &&
    (x.H === null || pos(x.H)) && (x.L === null || pos(x.L)), '個股資料不完整')
  let f = x.f
  return x.tail.map(([H,L,C,v,k]) => {
    requireOk(count(H) && count(L) && count(C) && count(v) && H>=C && C>=L && pos(k), '個股價量不符')
    f *= k
    requireOk(pos(f), '累計調整異常')
    return {h:H/100/f,l:L/100/f,c:C/100/f,v,raw:C,f}
  })
}
function advance(state,q) {
  validState(state)
  requireOk(day(q?.date) && q.date>state.date && q.previousDate===state.date &&
    pos(q.index) && pos(q.previousIndex) && Math.abs(q.previousIndex-state.index)<.006, '指數或前一交易日未接續')
  requireOk(Array.isArray(q.list),'缺少行情')
  coverage(q.list)
  const items={},paused={...state.paused}
  for (const a of q.list) {
    const {s,name,market,v}=a, k=a.factor ?? 1
    requireOk(code(s) && !items[s] && nameOK(name) && count(v) && pos(k), '股票代碼或成交量不符')
    const old=state.items[s], O=cents(a.o), H=cents(a.h), L=cents(a.l), C=cents(a.c)
    requireOk(L<=Math.min(O,C) && H>=Math.max(O,C), '高低價不符')
    const prior=old && bars(old).at(-1)
    const [last,scale]=paused[s] ?? []
    delete paused[s]
    if (k!==1) requireOk((prior?.raw ?? last)===cents(a.factorBase), '除權息前收不符')
    const reset=!prior || Math.abs(C/100/(prior.f*k)/prior.c-1)>.115
    const row=[H,L,C,v,k]
    if (reset) {
      items[s]={name,market,n:1,f:prior?.f ?? scale ?? 1,H:null,L:null,tail:[row]}
      continue
    }
    const x=items[s]={name,market,n:Math.min(61,old.n+1),f:old.f,H:old.H,L:old.L,tail:[...old.tail,row]}
    if (x.tail.length>21) x.f*=x.tail.shift()[4]
    if (x.n>=5) {
      const last=bars(x).slice(-5),mid=last[2]
      const sides=[last[0],last[1],last[3],last[4]]
      if (sides.every(v=>v.h<mid.h)) x.H=mid.h
      if (sides.every(v=>v.l>mid.l)) x.L=mid.l
    }
  }
  // 休市不推進。未報價的代號回來時另起一段，不能跨缺日延用箱緣。
  // 只留最後收盤分與累計係數，供復牌同日除權息核對。
  for (const [s,x] of Object.entries(state.items)) if (!items[s]) {
    requireOk(code(s),'代碼不符')
    const b=bars(x).at(-1)
    paused[s]=[b.raw,b.f]
  }
  return {version:1,date:q.date,index:q.index,points:[...state.points.slice(1),q.index],items,paused}
}
function range(a,high,low,f) {
  const width=(high-low)*.2,hi=high-width,lo=low+width
  let side=0,turns=0,inside=0
  for (const b of a) {
    if (b.c*f<low-1e-8 || b.c*f>high+1e-8) continue
    inside++
    const atHigh=b.h*f>=hi-1e-8,atLow=b.l*f<=lo+1e-8
    if (atHigh===atLow) continue
    const next=atHigh?1:-1
    if (side && next!==side) turns++
    side=next
  }
  return {turns,inside}
}
function data(state) {
  validState(state)
  const {date,index,points,items}=state,list=[],ranking=[]
  const tri={date,market:pct(index,points[0]),universe:null,rows:{},ranges:{}}
  const relative=pct(index,points.at(-21))
  for (const [s,x] of Object.entries(items)) {
    requireOk(code(s),'代碼不符')
    const a=bars(x),b=a.at(-1),c=b.raw/100
    list.push({s,name:x.name,market:x.market,c})
    if (x.n<61) continue
    let vol=0,sum=0,tr=0,top=0,bottom=Infinity
    for (let j=0;j<20;j++) {
      const current=a[j+1],before=a[j]
      top=Math.max(top,before.c);bottom=Math.min(bottom,before.c)
      vol+=before.v
      sum+=current.raw*current.v
      if (j>=6) tr+=(Math.max(current.h,before.c)-Math.min(current.l,before.c))/before.c
    }
    requireOk(count(sum) && count(vol),'成交金額或成交量超出精度')
    const high=x.H===null?null:x.H*b.f,low=x.L===null?null:x.L*b.f
    const r20=pct(b.c,a[0].c),cash=b.raw*b.v
    const row=tri.rows[s]={date,c,high,low,vol:b.v*20/vol,amount:cash/1e10,rank:null,hot:null,
      atr:tr*100/14,width:pct(Math.max(top,b.c),Math.min(bottom,b.c)),r20,
      clv:b.h===b.l?50:100*(b.c-b.l)/(b.h-b.l),r1:pct(b.c,a[19].c),rs:r20-relative,
      top:top*b.f,bottom:bottom*b.f}
    if (low>0 && high>low) tri.ranges[s]=range(a,high,low,b.f)
    ranking.push({s,row,sum,liquid:cash>=5e9 && b.v*40>=vol*3})
  }
  ranking.sort((a,b)=>b.sum-a.sum || a.s.localeCompare(b.s))
  tri.universe=ranking.length
  const quota=Math.ceil(ranking.length/5)
  ranking.forEach(({row,liquid},i)=>{row.rank=i+1;row.hot=i<quota && liquid})
  return {date,tri,list,market:{d:date,c:index,previous:points.at(-2)},
    localScan:{date,count:list.length},catalog:{complete:true,asof:date}}
}
// 與網站共用同一份情境樣本、篩選門檻及排序。只傳計算欄位，不傳日線狀態。
function build(state,uiDirectory=path.join(__dirname,'../m8')) {
  const props=data(state)
  const box=vm.createContext({input:JSON.stringify(props)},{codeGeneration:{strings:false,wasm:false}})
  const run=src=>vm.runInContext(src,box,{timeout:5000})
  run('globalThis.window=globalThis')
  for (const file of ['tri.js','radar.js']) run(fs.readFileSync(path.join(uiDirectory,file),'utf8'))
  const result=JSON.parse(run('JSON.stringify(M8Radar.make(JSON.parse(input)))'))
  requireOk(result && result.date===state.date && result.index===state.index && result.previous===state.points.at(-2) &&
    result.eligible===props.tri.universe && result.listed+result.otc===props.list.length,'三榜輸出不完整')
  return result
}
module.exports={advance,build}
