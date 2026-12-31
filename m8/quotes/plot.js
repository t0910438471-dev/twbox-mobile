// 台股分時價量圖。只呈現傳入的分鐘，缺格分段，按臺北交易時鐘定位。
;(() => {
 'use strict'
 const active=new WeakMap(),red='#ff646f',green='#37d899',gold='#f6ce75',muted='#a6afbf',white='#f2f4f7',grid='#2b303a'
 const num=Number.isFinite,fmt=(v,n=2)=>v.toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n})
 const clock=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')
 let serial=0
 window.renderTape=function renderTape(el,rows,ref,isIndex){
  const old=active.get(el)
  old?.observer?.disconnect()
  const byTime=new Map()
  for(const p of rows||[])if(p&&Number.isInteger(p.minute)&&p.minute>=540&&p.minute<=810&&num(p.close)&&p.close>0)
   byTime.set(p.minute,{minute:p.minute,close:p.close,volume:num(p.volume)&&p.volume>=0?p.volume:null})
  const data=[...byTime.values()].sort((a,b)=>a.minute-b.minute)
  if(!data.length){
   active.delete(el)
   const hint=document.createElement('div')
   hint.style.cssText='height:100%;display:grid;place-items:center;color:'+muted+';font-size:14px'
   hint.textContent='待接收分時行情'
   el.replaceChildren(hint)
   return
  }
  const id='m8t'+(++serial),svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.style.cssText='display:block;width:100%;height:100%;touch-action:pan-y;cursor:crosshair;user-select:none;-webkit-user-select:none;font-family:system-ui,"Microsoft JhengHei",sans-serif;font-variant-numeric:tabular-nums'
  svg.setAttribute('tabindex','0');svg.setAttribute('role','slider')
  svg.setAttribute('aria-label','分時價量，觸碰或按左右鍵逐分鐘查閱')
  svg.setAttribute('aria-valuemin','0');svg.setAttribute('aria-valuemax',String(data.length-1))
  const focused=el.contains(document.activeElement)
  el.replaceChildren(svg)
  const target={pinned:old?.pinned??null}
  active.set(el,target)
  const hasRef=num(ref)&&ref>0,prices=data.map(p=>p.close),last=data.length-1
  const min=Math.min(...prices),max=Math.max(...prices),vol=data.some(p=>p.volume!=null),maxVol=Math.max(...data.map(p=>p.volume||0))
  const center=hasRef?ref:(min+max)/2,delta=Math.max(max-center,center-min)
  const span=Math.max(delta*1.12,center*.0006,isIndex?.05:.02)
  const low=Math.max(0,center-span),high=center+span
  const color=v=>!hasRef?gold:v>ref?red:v<ref?green:white
  const amount=v=>v==null?'—':isIndex?(v>=1e8?fmt(v/1e8)+' 億':v>=1e4?fmt(v/1e4,1)+' 萬':fmt(v,0)+' 元'):fmt(v,Number.isInteger(v)?0:2)+' 張'
  let width,height,show,readAt
  function draw(){
   const box=svg.getBoundingClientRect(),w=Math.round(box.width),h=Math.round(box.height)
   if(w<100||h<120||w===width&&h===height)return
   width=w;height=h
   const small=w<420,narrow=w<355,top=narrow&&vol?58:40,left=5,right=w-(high>=10000?73:high>=1000?64:53)
   const bottom=h-27,volH=vol?Math.max(30,Math.round(h*.17)):0,base=bottom-volH-(vol?17:2)
   const x=m=>left+(right-left)*(m-540)/270,y=v=>top+(base-top)*(high-v)/(high-low)
   const refY=y(center),mainColor=hasRef?'url(#'+id+'price)':gold
   const line=(x1,y1,x2,y2,c,extra='')=>'<path d="M'+x1+' '+y1+' L'+x2+' '+y2+'" fill="none" stroke="'+c+'" '+extra+'/>'
   const label=(x,y,s,c=muted,anchor='start')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" fill="'+c+'">'+s+'</text>'
   const edge=(refY-top)/(base-top)
   let html='<defs><linearGradient id="'+id+'price" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="'+top+'" y2="'+base+'">'
    +'<stop offset="'+edge+'" stop-color="'+red+'"/><stop offset="'+edge+'" stop-color="'+green+'"/></linearGradient></defs>'
   const ticks=right-left<235?[540,630,720,810]:right-left<530?[540,600,660,720,810]:[540,600,660,720,780,810]
   for(const m of ticks){
    html+=line(x(m),top,x(m),bottom,grid,'opacity=".63"')
    html+=label(x(m),h-6,clock(m),muted,m===540?'start':m===810?'end':'middle')
   }
   for(const v of [high,(high+center)/2,center,(low+center)/2,low]){
    const mid=hasRef&&v===center
    html+=line(left,y(v),right,y(v),mid?gold:grid,mid?'stroke-dasharray="4 4" opacity=".66"':'')
    html+=label(w-1,y(v)+4,fmt(v),mid?gold:muted,'end')
   }
   const runs=[]
   data.forEach((p,i)=>{
    if(!i||p.minute!==data[i-1].minute+1)runs.push([])
    runs.at(-1).push(p)
   })
   for(const run of runs){
    const a=run[0],b=run.at(-1)
    if(run.length===1){html+='<circle cx="'+x(a.minute)+'" cy="'+y(a.close)+'" r="2.4" fill="'+color(a.close)+'"/>';continue}
    const points=run.map(p=>x(p.minute).toFixed(2)+' '+y(p.close).toFixed(2)).join(' L')
    const bottomY=hasRef?refY:base
    html+='<path d="M'+points+' V'+bottomY+' H'+x(a.minute)+' Z" fill="'+mainColor+'" opacity=".11"/>'
    html+='<path d="M'+points+'" stroke="'+mainColor+'" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.85" fill="none"/>'
   }
   if(vol){
    html+=line(left,bottom,right,bottom,grid)+label(w-1,bottom-volH+10,isIndex?'成交額':'量（張）',muted,'end')
    const bw=Math.max(.7,Math.min(5,(right-left)/270*.74))
    for(const p of data)if(p.volume>0){
     const bh=Math.max(1,volH*p.volume/maxVol)
     html+=line(x(p.minute),bottom,x(p.minute),bottom-bh,color(p.close),'stroke-width="'+bw+'" opacity=".8"')
    }
   }
   const end=data[last]
   html+='<circle cx="'+x(end.minute)+'" cy="'+y(end.close)+'" r="3.2" stroke="#11151b" fill="'+color(end.close)+'"/>'
   html+='<g data-cursor=""></g><g data-readout=""></g>'
   svg.setAttribute('viewBox','0 0 '+w+' '+h)
   svg.setAttribute('font-size',small?'11':'12')
   svg.innerHTML=html
   const cursor=svg.querySelector('[data-cursor]'),readout=svg.querySelector('[data-readout]')
   let current=-1
   show=i=>{
    i=Math.min(last,Math.max(0,i))
    const p=data[i],xx=x(p.minute),yy=y(p.close),c=color(p.close)
    if(current===i)return
    current=i
    const change=hasRef?(p.close/ref-1)*100:null
    const rate=hasRef?(change>0?'+':'')+fmt(change)+'%':''
    const price=fmt(p.close)+(isIndex?' 點':' 元')
    const volume=vol?(isIndex?'成交額 ':'分量 ')+amount(p.volume):''
    cursor.innerHTML=line(xx,top,xx,bottom,gold,'opacity=".76" stroke-dasharray="3 3"')
     +line(left,yy,right,yy,gold,'opacity=".45" stroke-dasharray="3 4"')
     +'<circle cx="'+xx+'" cy="'+yy+'" r="4" fill="'+gold+'" stroke="#0a0c10" stroke-width="1.7"/>'
    readout.innerHTML='<g font-size="'+(small?12:14)+'" font-weight="600">'
     +label(1,18,clock(p.minute),gold)+label(small?51:61,18,price+(rate?'　'+rate:''),c)
     +(vol?label(narrow?1:w-2,narrow?39:18,volume,muted,narrow?'start':'end'):'')+'</g>'
    svg.setAttribute('aria-valuenow',String(i));svg.setAttribute('aria-valuetext',[clock(p.minute),price,rate,volume].join(' '))
   }
   readAt=clientX=>{
    const m=540+(clientX-svg.getBoundingClientRect().left-left)*270/(right-left)
    let i=0
    while(i<last&&m>(data[i].minute+data[i+1].minute)/2)i++
    target.pinned=data[i].minute
    show(i)
   }
   const i=target.pinned==null?-1:data.findIndex(p=>p.minute===target.pinned)
   show(i<0?last:i)
  }
  svg.onpointerdown=e=>{svg.setPointerCapture?.(e.pointerId);readAt?.(e.clientX)}
  svg.onpointermove=e=>{if(e.pointerType==='mouse'||e.buttons)readAt?.(e.clientX)}
  svg.onpointerleave=e=>{if(e.pointerType==='mouse'&&!e.buttons){target.pinned=null;show?.(last)}}
  svg.onkeydown=e=>{
   const i=Number(svg.getAttribute('aria-valuenow'))
   const n=({ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:last,Escape:last})[e.key]
   if(num(n)){e.preventDefault();target.pinned=n>=last?null:data[Math.max(0,n)].minute;show?.(n)}
  }
  draw()
  if(typeof ResizeObserver!=='undefined'){target.observer=new ResizeObserver(draw);target.observer.observe(el)}
  if(focused)svg.focus({preventScroll:true})
 }
})()

