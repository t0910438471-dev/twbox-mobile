// M8.29.4　只在裝置端讀取圖表輸入。技術指標不參與選股或箱型買賣訊號。
;(()=>{
'use strict'
const pos=x=>Number.isFinite(x)&&x>0
const num=(v,n=2)=>Number.isFinite(v)?v.toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n}):'—'
const colors={upper:'#d7a8ff',mid:'#f5ce77',lower:'#69cce7'}
const clock=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')
function series(bars){
 let start=0
 return bars.map((r,i)=>{
   if(!pos(r?.c)||r.breakBefore)start=pos(r?.c)?i:i+1
   const count=Math.max(0,i-start+1)
   let upper=null,mid=null,lower=null,ratio=null,relation='量價不足',zone='待滿 20 根',delta=null
   if(count>=20){
     const values=bars.slice(i-19,i+1).map(a=>a.c)
     mid=values.reduce((x,y)=>x+y,0)/20
     const width=2*Math.sqrt(values.reduce((x,y)=>x+(y-mid)**2,0)/20)
     upper=mid+width;lower=mid-width
     zone=Math.abs(r.c-mid)<1e-9?'中軌':r.c>upper?'上軌外':r.c<lower?'下軌外':r.c>mid?'中軌上方':'中軌下方'
   }
   if(count>=2)delta=(r.c/bars[i-1].c-1)*100
   if(count>=6&&pos(r.v)){
     const prior=bars.slice(i-5,i)
     if(prior.every(k=>pos(k.v))){
       ratio=r.v/(prior.reduce((sum,k)=>sum+k.v,0)/5)
       relation=(delta>0?'價漲':delta<0?'價跌':'價平')+(ratio>1?'量增':ratio<1?'量縮':'量平')
     }
   }
   return {upper,mid,lower,ratio,relation,zone,count,delta}
 })
}
function paths(values,x,y){
 let out=''
 for(const [k,color] of Object.entries(colors)){
   let d='',ready=false
   values.forEach((v,i)=>{
     if(!Number.isFinite(v?.[k])||!Number.isFinite(x(i))||!Number.isFinite(y(v[k]))){ready=false;return}
     const a=x(i).toFixed(2),b=y(v[k]).toFixed(2)
     d+=(ready?'L':'M')+a+' '+b+(ready?'':'l0.01 0')
     ready=true
   })
   if(d)out+='<path data-bb="'+k+'" d="'+d+'" fill="none" stroke="'+color+'" opacity=".92" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>'
 }
 return out
}
// 僅使用當天已完成的分鐘，空格不前填，集合競價 13:30 單獨成棒。
function intraday(rows,minute,final=false,step=5){
 const by=new Map(),list=[]
 for(const row of rows){
   if(Number.isInteger(row.minute))by.set(row.minute,by.has(row.minute)?null:row)
 }
 const make=(t,start,end)=>{
   let v=0
   for(let m=start;m<=end;m++){
     const k=by.get(m)
     if(!pos(k?.close)||!pos(k.volume)||k.isTrial)return {minute:t}
     v+=k.volume
   }
   return {minute:t,c:by.get(end).close,v}
 }
 for(let t=540+step;t<=Math.min(minute,805);t+=step)list.push(make(t,t-step,t-1))
 if(final&&minute>=810)list.push(make(810,810,810))
 return series(list).map((v,i)=>({...v,...list[i]}))
}

// 圖表控制不保存選股或報價。游標移至歷史點只讀取該時刻已收的棒。
function controls(node,{step=0,enabled=true,onToggle,onStep}){
  const mode=step?String(step):'D'
  if(node.dataset.mode!==mode){
    node.dataset.mode=mode
    node.innerHTML='<div class="techTools"><button type="button" data-boll title="20 根收盤均價，加減 2 倍標準差">布林通道</button>'+
     (step?'<div class="techSteps" role="group" aria-label="技術指標週期"><button type="button" data-step="1">1 分</button><button type="button" data-step="5">5 分</button></div>':'<span>日 K</span>')+
     '<span class="techTime"></span></div><div class="techBand"></div><div class="techPV"></div>'
    node.querySelectorAll('[data-step]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.step===step)))
  }
  const button=node.querySelector('[data-boll]')
  button.setAttribute('aria-pressed',String(enabled))
  node.querySelector('.techBand').hidden=!enabled
  node.onclick=e=>{
    const b=e.target.closest('button')
    if(!b)return
    if(b.hasAttribute('data-boll'))onToggle(!enabled)
    else if(b.dataset.step)onStep?.(+b.dataset.step)
  }
}
function readout(node,p,when,step=0){
  const band=node.querySelector('.techBand'),pv=node.querySelector('.techPV')
  const label=node.querySelector('.techTime')
  const text=when?(when+' 收棒'):'等待收棒'
  if(label.textContent!==text)label.textContent=text
  const full=p&&Number.isFinite(p.mid),idx=step?'根':'日'
  const mk=(key,k)=>'<span style="color:'+colors[key]+'">'+k+' <b>'+num(p[key])+'</b></span>'
  const line=full?mk('upper','上')+mk('mid','中')+mk('lower','下'):
    '<span>布林待滿 20 '+idx+' · '+(p?.count||0)+'/20</span>'+(step===5?'<span>可切 1 分</span>':'')
  if(line!==band._text){band.innerHTML=line;band._text=line}
  const relation=p?.ratio!=null?'<strong class="'+(p.delta>0?'techRise':p.delta<0?'techFall':'')+'">'+p.relation+'</strong><span>量 / 前 5 '+idx+'均量 <b>'+num(p.ratio)+' 倍</b></span>':
     '<span>'+(p?.count?'價量待滿 6 '+idx:'缺完整價量，暫不判讀')+'</span>'
  const context=relation+(!band.hidden&&full?'<span class="techZone">'+p.zone+'</span>':'')
  if(context!==pv._text){pv.innerHTML=context;pv._text=context}
}
function picksDay(now=Date.now()){
 const t=now+28800000, stamp=m=>+new Date(m).toISOString().slice(0,10).replaceAll('-','')
 for(let i=t%86400000>=48600000?0:1;i<=24;i++){
  const d=stamp(t-i*86400000)
  if(window.M8Track?.isSession?.(d))return d
 }
 return 0
}
window.M8Tech=Object.freeze({picksDay,series,paths,intraday,controls,readout,clock})
})()