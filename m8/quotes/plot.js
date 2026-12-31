// 台股分時價量圖。只呈現傳入的分鐘，缺格分段，按臺北交易時鐘定位。
;(() => {
 'use strict'
 const active=new WeakMap(),red='#ff646f',green='#37d899',gold='#f6ce75',muted='#a6afbf',white='#f2f4f7',grid='#2b303a'
 const num=Number.isFinite,fmt=(v,n=2)=>v.toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n})
 const clock=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')
 let serial=0
 window.renderTape=function renderTape(el,rows,ref,isIndex,overlay){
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
  const bands=overlay?.bands||[]
  for(const v of bands)if(num(v.mid))prices.push(v.upper,v.lower)
  const min=Math.min(...prices),max=Math.max(...prices),vol=data.some(p=>p.volume!=null),maxVol=Math.max(...data.map(p=>p.volume||0))
  const center=hasRef?ref:(min+max)/2,delta=Math.max(max-center,center-min)
  // 僅作疊圖，不推算或改寫策略。只接受可對到已收到報價的分鐘。
  const levels=[{v:overlay?.high,name:'箱頂',c:'#ffcb61',key:'high'},{v:overlay?.low,name:'防守',c:'#68d6ee',key:'low'}]
   .filter(q=>num(q.v)&&q.v>0).sort((a,b)=>b.v-a.v)
  const styles={up:['突破',red,-1],back:['回箱',gold,1],down:['收破',green,1]}
  // 富果一分 K 為起始時間，圖上對齊該格，訊號文字保留實際確認時間。
  const plotMinute=q=>q.plotMinute??q.minute
  const marks=(Array.isArray(overlay?.marks)?overlay.marks:[])
   .filter(q=>q&&Number.isInteger(q.minute)&&q.minute>=540&&q.minute<=810&&byTime.has(plotMinute(q))&&num(q.price)&&q.price>0&&Object.hasOwn(styles,q.kind))
   .slice().sort((a,b)=>b.minute-a.minute).slice(0,5)
  const baseSpan=Math.max(delta*1.12,center*.0006,isIndex?.05:.02)
  // 參考價最多將原刻度放大 15%，再遠就靠邊標註方向，不畫虛假的水平價線。
  const span=levels.reduce((v,q)=>{
   const dist=Math.abs(q.v-center)
   return dist>baseSpan*1.15?v:Math.max(v,Math.min(baseSpan*1.15,dist*1.04))
  },baseSpan)
  const low=Math.max(0,center-span),high=center+span
  const color=v=>!hasRef?gold:v>ref?red:v<ref?green:white
  const amount=v=>v==null?'—':isIndex?(v>=1e8?fmt(v/1e8)+' 億':v>=1e4?fmt(v/1e4,1)+' 萬':fmt(v,0)+' 元'):fmt(v,Number.isInteger(v)?0:2)+' 張'
  let width,height,show,readAt
  function draw(){
   const box=svg.getBoundingClientRect(),w=Math.round(box.width),h=Math.round(box.height)
   if(w<100||h<120||w===width&&h===height)return
   width=w;height=h
   const small=w<420,narrow=w<355,top=narrow&&vol?58:40,left=5,right=w-Math.max(high>=10000?73:high>=1000?64:53,...levels.map(q=>fmt(q.v).length*7+13))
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
   const rail=levels.map(q=>({...q,at:y(q.v),outside:q.v>high?'↑':q.v<low?'↓':'',cy:Math.max(top+11,Math.min(base-11,y(q.v)))}))
   if(rail.length===2&&rail[1].cy-rail[0].cy<34){
    const mid=Math.max(top+28,Math.min(base-28,(rail[0].cy+rail[1].cy)/2))
    rail[0].cy=mid-17;rail[1].cy=mid+17
   }
   for(const v of [high,(high+center)/2,center,(low+center)/2,low]){
    const mid=hasRef&&v===center
    html+=line(left,y(v),right,y(v),mid?gold:grid,mid?'stroke-dasharray="4 4" opacity=".66"':'')
    if(!rail.some(q=>Math.abs(y(v)-q.cy)<22))html+=label(w-1,y(v)+4,fmt(v),mid?gold:muted,'end')
   }
   for(const q of rail){
    const cx=(right+w+6)/2
    html+='<g data-level="'+q.key+'" pointer-events="none">'
    if(!q.outside){
     const confirmed=overlay?.[q.key+'Confirm']
     const begin=Number.isInteger(confirmed)&&confirmed>=540&&confirmed<=810?x(confirmed):left
     html+=line(begin,q.at,right,q.at,q.c,'stroke-dasharray="7 4" stroke-width="1.4" opacity=".95"')
     html+=line(right,q.at,right+7,q.cy,q.c,'stroke-width="1.3"')
    }
    html+='<rect x="'+(right+6)+'" y="'+(q.cy-15)+'" width="'+(w-right-6)+'" height="30" rx="5" fill="'+q.c+'" fill-opacity=".13" />'
    html+='<g font-weight="650" font-size="11">'+label(cx,q.cy-3,q.outside+q.name,q.c,'middle')+label(cx,q.cy+10,fmt(q.v),q.c,'middle')+'</g></g>'
   }
   if(bands.length)html+=window.M8Tech.paths(bands,i=>x(bands[i].minute),y)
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
   // 優先給最近訊號文字空間。若白區不足，留下精確價位小點，查價仍能讀到訊號。
   const dots=[],badges=[]
   let tags='',pins=''
   for(const q of marks){
    const px=x(plotMinute(q)),py=y(q.price),[name,c,side]=styles[q.kind]
    if(py<top||py>base||dots.some(p=>Math.hypot(px-p.x,py-p.y)<7))continue
    dots.push({x:px,y:py})
    let best=null
    for(const dy of [19*side,-19*side,31*side,-31*side]){
     const cy=py+dy
     if(cy<top+6||cy>base-6)continue
     for(const dx of [0,-19,19]){
      const cx=Math.max(left+15,Math.min(right-15,px+dx))
      const hit=(a,b)=>Math.abs(cx-a)<20&&Math.abs(cy-b)<12
      if(badges.some(p=>Math.abs(cx-p.x)<35&&Math.abs(cy-p.y)<20)||marks.some(m=>hit(x(plotMinute(m)),y(m.price))))continue
      const busy=data.filter(p=>hit(x(p.minute),y(p.close))).length
      const cost=busy*4+Math.abs(dy)*.18+Math.abs(cx-px)*.1+Number(dy*side<0)
      if(!best||cost<best.cost)best={x:cx,y:cy,cost}
     }
    }
    if(best&&best.cost<14){
     badges.push(best)
     tags+=line(px,py,best.x,best.y,c,'stroke-width="1.2"')
     tags+='<g transform="translate('+best.x+' '+best.y+')"><rect x="-16" y="-9" width="32" height="18" rx="5" fill="'+c+'"/>'
     tags+='<text x="0" y="4" fill="#12151b" font-size="11" font-weight="700" text-anchor="middle">'+name+'</text></g>'
    }
    pins+='<g data-signal="'+q.kind+'" transform="translate('+px+' '+py+')"><title>'+clock(q.minute)+' '+name+' '+fmt(q.price)+(num(q.line)?' · 當時界線 '+fmt(q.line):'')+'</title>'
    pins+='<circle r="4.3" fill="'+c+'" stroke="#0b0d10" stroke-width="1.5"/></g>'
   }
   if(dots.length)html+='<g pointer-events="none">'+tags+pins+'</g>'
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
    overlay?.onPoint?.(i===last&&target.pinned==null?null:p.minute)
    const change=hasRef?(p.close/ref-1)*100:null
    const rate=hasRef?(change>0?'+':'')+fmt(change)+'%':''
    const price=fmt(p.close)+(isIndex?' 點':' 元')
    const signal=marks.find(q=>plotMinute(q)===p.minute),note=signal?clock(signal.minute)+' '+styles[signal.kind][0]:''
    const volume=vol?(isIndex?'成交額 ':'分量 ')+amount(p.volume):''
    cursor.innerHTML=line(xx,top,xx,bottom,gold,'opacity=".76" stroke-dasharray="3 3"')
     +line(left,yy,right,yy,gold,'opacity=".45" stroke-dasharray="3 4"')
     +'<circle cx="'+xx+'" cy="'+yy+'" r="4" fill="'+gold+'" stroke="#0a0c10" stroke-width="1.7"/>'
    readout.innerHTML='<g font-size="'+(small?12:14)+'" font-weight="600">'
     +label(1,18,clock(p.minute),gold)+label(small?51:61,18,price+(rate?'　'+rate:''),c)
     +(vol?label(narrow?1:w-2,narrow?39:18,volume,muted,narrow?'start':'end'):'')
     +(note?label(narrow&&vol?w-2:1,narrow&&vol?39:33,note+' '+fmt(signal.price),styles[signal.kind][1],narrow&&vol?'end':'start'):'')+'</g>'
    svg.setAttribute('aria-valuenow',String(i));svg.setAttribute('aria-valuetext',[clock(p.minute),price,rate,volume,note].join(' '))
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
