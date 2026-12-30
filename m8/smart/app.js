'use strict'
if(window!==parent){document.documentElement.classList.add('embedded');new ResizeObserver(()=>{const frame=window.frameElement;if(frame)frame.style.height=Math.ceil(document.body.getBoundingClientRect().height+6)+'px'}).observe(document.body)}
const $=id=>document.getElementById(id),set=(id,v)=>$(id).innerHTML=v,show=(id,v)=>$(id).hidden=!v
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const fmt=(v,n=2)=>Number.isFinite(v)?v.toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n}):'—',pr=v=>Number.isFinite(v)?fmt(v/100):'—',pct=v=>Number.isFinite(v)?(v>0?'+':'')+v.toFixed(2)+'%':'—',tone=v=>v>0?'up':v<0?'down':'',diff=(x,y)=>y?(x/y-1)*100:null
const iso=v=>String(v).replace(/^(\d{4})(\d\d)(\d\d)$/,'$1-$2-$3'),dt=v=>iso(v).replaceAll('-','/'),md=v=>dt(v).slice(-5),num=v=>+v.replaceAll('-',''),clock=j=>String(9+Math.floor(j/12)).padStart(2,'0')+':'+String(j%12*5).padStart(2,'0')
const vol=v=>v>99999?fmt(v/10000,1)+'萬張':fmt(v,v<10?1:0)+'張'
const press=(s,k)=>$(s).querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.value===k)))
const sign=(i,v)=>$(i).setAttribute('aria-pressed',String(v))
const get=async f=>{if(parent===window||!parent.webSnapshot)throw Error('請由大盤首頁進入。');return parent.webSnapshot(f)}
const notice=t=>{$('notice').textContent=t;show('notice',!!t)}
let C,D,rows,seq=0,A=0,B=-1,zoom=60,mode='daily',method='short',signal=true,levels=true,graph=null,focus=-1
const asday=()=>C.dates[rows[A][0]],tdy=()=>rows[A],selected=()=>C.picks[asday()]||[],last=()=>rows.length-1
const ix=(d,a=rows)=>a.findIndex(x=>C.dates[x[0]]>=d)
function earlier(d,a){let k=ix(d,a);return k<0?a.length-1:C.dates[a[k][0]]===d?k:k-1}
async function choose(s,d=asday(),intra=false){
 if(!C.names[s])return
 let token=++seq;notice('讀取 '+s+'…');show('results',false);$('query').value=''
 try{
  const v=await get('data/'+s+'.json')
  if(token!==seq)return
  if(v.asof!==C.asof){C=await get('catalog.json');if(token!==seq)return;if(v.asof!==C.asof)throw Error('行情正在切換，請重新載入。')}
  if(!v.rows?.length)throw Error('找不到有效交易。')
  const idx=earlier(d,v.rows)
  D=v;rows=D.rows;A=Math.max(0,idx);B=-1;mode=intra&&D.intra[asday()]?'intra':'daily'
  notice(d===asday()?'':dt(d)+' 無該股成交資料，顯示 '+dt(asday())+'。')
  show('screen',true);render()
 }catch(e){notice(e.message)}
}
function search(){
 let q=$('query').value.replaceAll('台','臺').toUpperCase().trim()
 let list=Object.keys(C.names).filter(s=>s.startsWith(q)||C.names[s][0].replaceAll('台','臺').toUpperCase().includes(q)).slice(0,12)
 set('results',list.length?list.map(s=>'<button data-code="'+s+'"><b>'+s+'</b>'+esc(C.names[s][0])+'<small>'+market(s)+'</small></button>').join(''):'沒有符合的股票')
 show('results',true)
}
function market(s){let m=C.names[s][1];return m==='TW'?'上市':m==='OTC'?'上櫃':'歷史'}
function fc(i){const d=C.dates[rows[i][0]];return D.forecasts?.[d]||D.save[d]||null}
const validPos=p=>method==='any3'||p.short
function marks(d){return (D.marks[d]||[]).filter(x=>validPos(D.positions[x[2]]))}
let choice=''
function state(d){
 if(d>D.signalAsOf)return {m:[]}
 const all=marks(d),entries=all.filter(x=>x[1]==='B')
 const lastTrade=entries.find(x=>choice===D.s+':'+d+':'+x[2])||entries[0]||all.at(-1)
 const m=lastTrade?all.filter(x=>x[2]===lastTrade[2]):all
 const pos=lastTrade?D.positions[lastTrade[2]]:D.positions.findLast(y=>validPos(y)&&y.e<=d&&(!y.x||y.x>=d))
 if(!pos)return {m}
 const base=earlier(pos.e,rows),factor=tdy()[6]/rows[base][6]
 const entry=D.marks[pos.e].find(x=>x[1]==='B'&&D.positions[x[2]]===pos)
 const rday=entry[0]===0?C.dates[rows[base][0]-1]:pos.e,rt=entry[0]===0?53:entry[0]-1
 const arr=D.intra[rday]?.[0]||[]
 let firm=null
 for(let k=0;k<arr.length;k+=6)if(arr[k]===rt)firm=arr[k+2]>arr[k+3]&&arr[k+4]*2>=arr[k+2]+arr[k+3]
 const end=pos.stop.filter(([date])=>date<=d).at(-1),j=earlier(end[0],rows)
 return {m,pos,entry,firm,entries,top:pos.top*factor,stop:end[2]*tdy()[6]/rows[j][6],end}
}
function judgement(){
 const d=asday(),x=tdy(),c=x[4],H=x[7],L=x[8],pick=selected().includes(D.s),flags=x[18],r=x[15],sig=x[13],above=H&&c>H,below=L&&c<L
 const bull=above||(!below&&x[17]!=null&&c>x[16]&&x[16]>x[17]),weak=below||(!above&&x[17]!=null&&c<x[16]&&x[16]<x[17])
 const headline=sig===2?'突破失守，留意支撐':below?'跌破支撐，走勢轉弱':above?'站上箱頂，觀察能否守穩':bull?'均線向上，仍待突破':weak?'短線偏弱，留意前低':H&&L?'箱內整理，等待方向':'波段仍待確認'
 set('reasonTitle',pick?'入選原因':'當日判讀')
 set('risk',r?'風險 '+r:'資料有限');$('risk').dataset.high=r
 const factors=[sig===1?'突破前高':sig===-1?'跌破前低':sig===2?'突破失守':'',flags&1?'創 20 日高':'',flags&2?'量比 '+fmt(x[14])+' 倍':'',flags&4?'強於大盤':'',flags&8?'均線多頭':'',flags&16?'動能偏多':''].filter(Boolean)
 if(!factors.length&&Number.isFinite(x[14]))factors.push('量比 '+fmt(x[14])+' 倍')
 let text=pick?'收盤高於已確認箱頂 '+pr(H)+' 元，成交 '+vol(x[5])+'。':sig===1?'日 K 突破前高，未列入當日推薦。':above?'原壓力 '+pr(H)+' 元轉為支撐觀察位。':below?'收盤低於確認低點 '+pr(L)+' 元。':H&&L?'收盤位在 '+pr(L)+' 至 '+pr(H)+' 元之間。':'尚未形成完整箱型。'
 if(!C.picks[d]&&!C.partialDays?.includes(d))text='這天沒有推薦名單存檔。'
 set('quick','<b>'+headline+'</b><span>'+(pick?'量比 '+fmt(x[14])+' 倍':r?'風險 '+r:'')+'</span>')
 set('reason','<h2>'+headline+'</h2><div class="tags">'+factors.slice(0,3).map(v=>'<span>'+v+'</span>').join('')+'</div><p>'+text+'</p>')
 let f=fc(A),u=f?f[2]*100/f[4]:null,v=f?f[3]*100/f[4]:null
 set('forecastSource',D.save[d]?'當日存檔':'依當日資料重建')
 const high=H?Math.max(H,x[2]):x[2],low=L?Math.min(L,x[3]):x[3]
 const path=(cls,a,b)=>'<div class="path"><b class="'+cls+'">'+a+'</b><span>'+b+'</span></div>'
 set('tomorrow',(f?'<div class="rangeBox"><small>隔日收盤參考區間</small><strong>'+pr(f[0])+' – '+pr(f[1])+'</strong><small>近 '+f[4]+' 筆　<span class="up">漲 '+fmt(u,1)+'%</span>　<span class="down">跌 '+fmt(v,1)+'%</span>　餘為平盤</small></div>':'<p>歷史樣本不足，暫無參考區間。</p>')+
 path('up','轉強','帶量站上 '+pr(high)+' 元')+
 path('gold','整理',above?'守住 '+pr(H)+'，觀察量能':below?'先看能否收復 '+pr(L)+' 元':H&&L?'留在箱內，等待突破':'等待波段確認')+
 path('down','轉弱',above?'收回 '+pr(H)+' 元以下':below?'跌破 '+pr(low)+' 元':'收破 '+pr(L||low)+' 元'))
 set('guard',L?'<div class="stat">'+(below?'已跌破支撐 ':'日 K 支撐 ')+pr(L)+' 元</div><p>'+(below?'若反彈未能收復，留意續弱。':above?'跌回箱內要留意假突破。收破最新確認波段低點才觸發出場。':'收破最新確認低點，需留意轉弱。')+'</p><small>低點 '+dt(x[10])+'　確認 '+dt(x[12])+'</small>':'<p>低點尚未確認，暫無防守價。</p>')
}
function intranote(){
 const d=asday(),s=state(d),{m,pos,top,stop,entry,firm}=s
 let h=''
 if(mode==='intra'){
  let buy=m.find(x=>x[1]==='B'),sell=m.find(x=>x[1]==='S'),ex=m.find(x=>x[1]==='X')
  set('status',buy?'盤中進場':sell||ex?'盤中轉弱':pos?'持倉追蹤':'無新訊號')
  set('quick','<b>'+(sell||ex?'跌破確認低點':buy?'回測守穩 · '+buy[4]+' 買 '+pr(buy[3]):pos?'追蹤防守 '+pr(stop):'盤中未觸發進場')+'</b><span>'+(sell||ex?ex?ex[4]+' 出 '+pr(ex[3]):sell[4]+' 待出場':buy?(firm===false?'留意回箱':firm?'回測收高':'觀察'):method==='short'?'短線加權':'任三週期')+'</span>')
 }
 if(!D.intra[d])h='<p>這天缺少有效 5 分 K。</p>'
 else if(d>D.signalAsOf){set('status','僅行情');set('quick','<b>五分訊號待更新</b>');h='<p>五分行情已到，訊號尚未計算。</p>'}
 else if(!pos)h='<p>當日未觸發這組進場訊號。</p>'
 else {
  const e=m.findLast(x=>x[1]==='B'),q=m.findLast(x=>x[1]==='S'),exit=m.findLast(x=>x[1]==='X')
  const status=exit?'模擬出場 '+exit[4]+' · '+pr(exit[3]):q?'跌破防守 '+q[4]:e?'模擬進場 '+e[4]+' · '+pr(e[3]):pos.q&&pos.q<=d?'等待出場':'持倉追蹤'
  h='<div class="stat gold">'+status+'</div><p>原箱頂 '+pr(top)+'　防守 '+pr(stop)+'</p>'
  if(s.entries.length>1)h+='<div class="alt">'+s.entries.map(y=>'<button data-select="'+y[2]+'" aria-pressed="'+(D.positions[y[2]]===pos)+'">'+y[4]+' 訊號</button>').join('')+'</div>'
  if(e)h+='<p>'+(firm===false?'回測收盤偏弱，留意跌回箱內。':firm?'回測後收在上半部，留意能否續守箱頂。':'回測強度不足以判讀。')+'</p>'
  else h+='<small>進場 '+dt(pos.e)+' '+entry[4]+'　'+pr(entry[3])+' 元</small>'
  if(!exit&&!q)h+='<p>5 分收破最新確認低點，下一可成交開盤出場。</p>'
  if(q&&exit)h+='<small>跌破訊號 '+q[4]+'　下一可成交開盤出場</small>'
 }
 const prior=D.positions.findLast(y=>y.e<d&&validPos(y))
 if(pos&&mode==='daily'&&D.intra[d])h+='<button data-minute="'+d+'">查看當日 5 分 K</button>'
 else if(prior&&D.intra[prior.e])h+='<button data-minute="'+prior.e+'">上次進場　'+dt(prior.e)+' ↗</button>'
 set('signalText',h)
}
function compare(){
 show('after',B>A);sign('vs',B>A);set('vs',B>A?'收起對照 −':'對照後續 ＋');$('vs').disabled=A===last()
 if(B<=A)return
 const a=tdy(),b=rows[B],d=C.dates[b[0]],n=rows[A+1],f=fc(A),adj=rows.slice(A+1,B+1).some((x,i)=>x[6]!==rows[A+i][6])
 const delta=diff(b[4],a[4]),date=md(asday()),label=md(d)
 $('other').min=iso(C.dates[n[0]]);$('other').max=iso(C.dates[rows.at(-1)[0]]);$('other').value=iso(d)
 $('brange').min=A+1;$('brange').max=last();$('brange').value=B
 $('bprev').disabled=B===A+1;$('bnext').disabled=B===last()
 const next=n[0]!==a[0]+1?'下一交易日缺報，無法驗證。':n[6]!==a[6]?'隔日有除權息或價格調整，不判命中。':md(C.dates[n[0]])+' 隔日收 '+pr(n[4])+' 元'+(f?'，'+(n[4]>=f[0]&&n[4]<=f[1]?'落在':'超出')+'原參考區間。':'，無原估區間。')
 const broken=rows.slice(A+1,B+1).find(x=>a[8]&&x[4]/x[6]<a[8]/a[6]-1e-7)
 const cell=(k,v,c='')=>'<div><small>'+k+'</small><strong class="'+c+'">'+v+'</strong></div>'
 set('verdict','<div class="compare">'+cell('A '+date,pr(a[4]),'gold')+cell('B '+label,pr(b[4]),'blue')+cell('原價變動',pct(delta),tone(delta))+'</div><p>'+next+'</p><small>'+(a[8]?broken?md(C.dates[broken[0]])+' 收破 A 日支撐。':'有報價日未收破 A 日支撐。':'')+(adj?'期間價格有調整，原價差不等於報酬。':'')+(b[0]-a[0]>B-A?'期間有缺報。':'')+'</small>')
}
function render(){
 const d=asday(),a=tdy(),s=D.s,picked=selected().includes(s),intra=mode==='intra'
 if(!D.intra[d])mode='daily'
 set('name',esc(C.names[s][0]));set('symbol',s);set('venue',market(s));set('asof',dt(d)+' ▾')
 set('picksTitle',C.partialDays?.includes(d)?'本頁當日入選':d===C.asof?'最新入選':'當日入選')
 set('picks',selected().map(q=>'<button data-code="'+q+'" class="'+(q===s?'on':'')+'">'+esc(C.names[q][0])+'<small>'+q+'</small></button>').join('')||'<small>'+(C.partialDays?.includes(d)?'無本頁個股':C.picks[d]?'當日無入選':'這天無名單')+'</small>')
 set('last',pr(a[4]));$('last').className=$('chg').className=tone(a[19]);set('chg',(a[19]>0?'▲ ':a[19]<0?'▼ ':'')+pct(a[19]))
 set('status',picked?(d===C.asof?'當日入選':'歷史入選'):C.picks[d]?'日線未入選':'查閱')
 set('ohlc',['開','高','低','量'].map((t,i)=>'<span>'+t+'<b>'+(i===3?vol(a[5]):pr(a[i+1]))+'</b></span>').join(''))
 $('periods').lastElementChild.disabled=!D.intra[d];press('periods',mode);press('strategy',method)
 sign('signals',signal);sign('levels',levels);set('zoom',zoom+' 根');show('zoom',mode==='daily')
 $('range').max=last();$('range').value=A;$('base').value=iso(d);$('base').min=iso(C.dates[rows[0][0]]);$('base').max=iso(C.dates[rows.at(-1)[0]])
 $('prev').disabled=!A;$('next').disabled=$('recent').disabled=A===last()
 set('source','M8 行情至 '+dt(C.asof)+(C.complete?' · 上市櫃':' · 資料未齊')+(d<C.asof?'　歷史重建':''))
 judgement();intranote();compare();draw();if(window!==parent)parent.stockChanged?.(s,d,window)
}

const gold='#f4cd72',cyan='#77c6fb',red='#ff606a',green='#32d69b',grey='#9fa9b9',grid='#292f38',white='#edeff5'
const tx=(x,y,t,c=grey,anchor='start',w=500)=>'<text x="'+x+'" y="'+y+'" fill="'+c+'" text-anchor="'+anchor+'" font-weight="'+w+'">'+t+'</text>'
const rect=(x,y,w,h,c,r=0)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+c+'" rx="'+r+'"/>'
const line=(x,y,X,Y,c,sw=1,dash='')=>'<line x1="'+x+'" y1="'+y+'" x2="'+X+'" y2="'+Y+'" stroke="'+c+'" stroke-width="'+sw+'" stroke-dasharray="'+dash+'"/>'
function daybar(r){return {d:C.dates[r[0]],o:r[1],h:r[2],l:r[3],c:r[4],v:r[5],sig:r[13],ma:r[16]}}
function chartRows(intra,mobile){
 if(intra){
  const [group,pivots]=D.intra[asday()],bars=Array.from({length:54},(_,i)=>({time:clock(i+1),j:i})),items=marks(asday())
  for(let k=0;k<group.length;k+=6){
   let [j,o,h,l,c,v]=group.slice(k,k+6),signals=items.filter(x=>x[0]===j)
   Object.assign(bars[j],{o,h,l,c,v,sig:signals.some(x=>x[1]==='B')?1:signals.some(x=>x[1]==='S')?-1:0})
  }
  let state=windowState(),h,l
  for(const [i,H,L] of pivots){if(H)h=[i,H];if(L)l=[i,L]}
  return {bars,ai:53,H:state.top||h?.[1],L:state.stop||l?.[1],hstart:state.top?0:h?.[0],lstart:state.stop?0:l?.[0],interval:1}
 }
 const n=zoom,forward=B>A?B-A:0,budget=mobile?28:45,interval=Math.max(1,Math.ceil(forward/budget))
 const left=Math.max(0,A-(forward?Math.max(10,n-Math.ceil(forward/interval)):n)+1),bars=rows.slice(left,A+1).map(daybar),ai=bars.length-1
 let a=tdy()
 for(let j=A+1;j<=B;){
  const stop=(j===A+1||j===B)?j+1:Math.min(j+interval,B)
  const block=rows.slice(j,stop);j=stop;const f=daybar(block.at(-1))
  f.o=block[0][1];f.h=Math.max(...block.map(y=>y[2]));f.l=Math.min(...block.map(y=>y[3]));f.v=block.reduce((s,r)=>s+r[5],0);f.sig=0;f.start=C.dates[block[0][0]]
  bars.push(f)
 }
 return {bars,ai,H:a[7],L:a[8],hstart:Math.max(0,earlier(a[11],rows)-left),lstart:Math.max(0,earlier(a[12],rows)-left),interval}
}
function windowState(){return state(asday())}
function draw(){
 if(!D)return
 const W=Math.round($('graph').clientWidth);if(W<100)return
 const mobile=W<530,intra=mode==='intra',compareOn=B>A&&!intra,d=asday(),a=tdy()
 const {bars,ai,H,L,hstart,lstart,interval}=chartRows(intra,mobile),n=bars.length
 const left=3,right=W-(mobile?61:74),step=(right-left)/n,top=29,bot=mobile?231:292,V=bot+14,end=V+(mobile?42:61),ht=end+25
 const X=i=>left+(i+.5)*step,real=bars.filter(b=>b.c),vals=real.flatMap(b=>[b.h,b.l]);if(levels){if(H)vals.push(H);if(L)vals.push(L)}
 const f=!intra?fc(A):null
 if(f&&compareOn)vals.push(f[0],f[1])
 let hi=Math.max(...vals),lo=Math.min(...vals),pad=Math.max((hi-lo)*.13,hi*.002,1)
 hi+=pad;lo-=pad
 const Y=v=>bot-(v-lo)/(hi-lo)*(bot-top),peak=Math.max(...real.map(y=>y.v),1),cut=X(ai)+step/2
 let h='<svg viewBox="0 0 '+W+' '+ht+'" role="img" aria-label="'+(intra?'5 分':'日')+'K 線、箱型與交易訊號">'
 if(compareOn)h+=rect(cut,top,right-cut,end-top,'#162537')
 if(levels&&H&&L&&H>L){
  let x=intra&&windowState().pos?X(windowState().pos.e===asday()?windowState().entry[0]:0):Math.min(right-step,Math.max(left,X(Math.max(hstart,lstart))-step/2))
  h+=rect(x,Y(H),right-x,Y(L)-Y(H),'#ebc3650a')
 }
 const labelYs=[]
 for(let q=0;q<5;q++){
  let v=lo+(hi-lo)*q/4,y=Y(v)
  h+=line(left,y,right,y,grid)
  if(!levels||[H,L].every(z=>!z||Math.abs(Y(z)-y)>19))h+=tx(W-2,y+4,pr(v),grey,'end')
 }
 for(let i of [...new Set([0,Math.round((n-1)*.33),Math.round((n-1)*.66),n-1])]){
  let x=X(i),t=intra?i===0?'09:00':bars[i].time:md(bars[i].d)
  h+=line(x,top,x,end,grid)+tx(i===0?left:i===n-1?right:x,end+17,t,grey,i===0?'start':i===n-1?'end':'middle')
 }
 if(f&&compareOn){
  let x=X(ai+1),w=Math.max(7,step*.95)
  h+=rect(x-w/2,Y(f[1]),w,Y(f[0])-Y(f[1]),'#66bafa44')+line(x-w/2,Y(f[1]),x+w/2,Y(f[1]),cyan,2)+line(x-w/2,Y(f[0]),x+w/2,Y(f[0]),cyan,2)
 }
 const width=Math.max(1.3,Math.min(13,step*.67))
 let dots='',lastMark=null
 for(let i=0;i<n;i++){
  const b=bars[i],x=X(i);if(!b.c)continue
  let c=b.c>b.o?red:b.c<b.o?green:'#bbc4cf',height=Math.max(1.25,Math.abs(Y(b.o)-Y(b.c))),vh=Math.max(1,b.v/peak*(end-V))
  h+=line(x,Y(b.h),x,Y(b.l),c,1.15)+rect(x-width/2,Math.min(Y(b.c),Y(b.o)),width,height,c)+rect(x-width/2,end-vh,width,vh,c+'a5')
  if(b.ma&&bars[i-1]?.ma&&Y(b.ma)>=top&&Y(b.ma)<=bot&&Y(bars[i-1].ma)>=top&&Y(bars[i-1].ma)<=bot)
    h+=line(X(i-1),Y(bars[i-1].ma),x,Y(b.ma),'#e7b34e',1.45)
  if(signal&&b.sig){
    const buy=b.sig===1,sell=b.sig===-1,color=buy?red:sell?green:gold,letter=buy?'B':sell?'S':'!'
    let y=buy?Y(b.l)+13:Y(b.h)-13
    let xx=Math.min(right-8,Math.max(10,x))
    if(lastMark&&xx-lastMark.x<16&&Math.abs(y-lastMark.y)<17)y=lastMark.y+(lastMark.y<bot-20?18:-18)
    y=Math.max(top+3,Math.min(bot+4,y));lastMark={x:xx,y}
    dots+=rect(xx-8,y-8,16,16,color,5)+tx(xx,y+4,letter,'#0e0e12','middle',800)
  }
 }
 if(levels){
  const labels=[[H,gold],[L,cyan]].filter(x=>x[0]).sort((a,b)=>b[0]-a[0])
  for(let [v,c] of labels){
   let y=Y(v),ty=y
   if(labels.length===2&&Math.abs(Y(labels[1][0])-Y(labels[0][0]))<22)ty=(Y(labels[0][0])+Y(labels[1][0]))/2+(c===labels[0][1]?-11:11)
   let point=c===gold?hstart:lstart
   if(intra&&windowState().pos){
    const st=windowState();point=c===gold?(st.pos.e===asday()?st.entry[0]:0):(st.end[0]===asday()?st.end[1]:0)
   }
   let sx=Math.min(right-step,X(point||0)-step/2)
   h+=line(left,y,sx,y,c+'50',1,'2 6')+line(sx,y,right,y,c,1.35,'5 4')+line(right,y,right+4,ty,c)+rect(right+3,ty-9,W-right-4,18,c,4)+tx(W-4,ty+4,pr(v),'#0d1115','end',700)
  }
 }
 h+=dots+line(left,bot+7,right,bot+7,grid)+tx(left+2,15,intra?'5 分 K':interval>1?'後段每 '+interval+' 日合併':'日 K · MA5',grey)
 if(compareOn){
  const aX=Math.max(18,Math.min(right-48,X(ai))),bX=Math.max(aX+29,right-11)
  h+=line(X(ai),24,X(ai),end,gold,1,'4 4')+line(X(n-1),24,X(n-1),end,cyan,1,'4 4')
  for(let [x,k,c] of [[aX,'A',gold],[bX,'B',cyan]])h+=rect(x-9,2,18,18,c,5)+tx(x,15,k,'#090a0b','middle',800)
 }
 h+='<g id="cross"></g></svg>'
 set('graph',h)
 let st=windowState()
 const items=[]
 if(levels)items.push('<span class="gold">'+(intra&&st.top?'原箱頂':H&&a[4]>H?'已突破':'壓力')+'<b>'+pr(H)+'</b></span>','<span class="blue">'+(intra&&st.stop?'防守':'支撐')+'<b>'+pr(L)+'</b></span>')
 if(signal)items.push('<span><span class="up">B 買</span>　<span class="down">S 賣</span>'+(intra?'':'　<span class="gold">! 失守</span>')+'</span>')
 set('chartKey',items.join(''))
 let note=intra?(st.pos?'依確認低點更新防守，B 為模擬進場，S 為跌破訊號。':'當日最近已確認波段，缺報時段留白。'):(H?'高點 '+md(a[9])+' → '+md(a[11])+' 確認　':'')+(L?'低點 '+md(a[10])+' → '+md(a[12])+' 確認':'')
 if(compareOn)note=interval>1?'隔日與 B 日保留單根，中間每 '+interval+' 個交易日合併。':'藍底為 A 日後的實際走勢。'+(f?'藍框為原估隔日收盤區間。':'')
 set('point',note)
 graph={bars,X,Y,W,left,right,top,bot,end,step,intra,ai,interval}
 let j=intra&&st.m.length?st.m.find(x=>x[1]==='B')?.[0]??st.m.at(-1)[0]:intra?bars.findLastIndex(b=>b.c):bars.length-1
 probe(j,false)
}
function probe(i,showLine=true){
 const {bars,X,Y,top,end,intra,interval}=graph
 i=Math.max(0,Math.min(bars.length-1,i));focus=i
 let b=bars[i],k=intra?(clock(i)+'–'+b.time):(b.start&&b.start!==b.d?md(b.start)+'–':'')+md(b.d)
 const title=k+'　開 '+pr(b.o)+'　高 '+pr(b.h)+'　低 '+pr(b.l)+'　收 <b class="'+tone(b.c-b.o)+'">'+pr(b.c)+'</b>'
 set('readout',b.c?title+(graph.W>580?'　量 '+vol(b.v):''):k+'　此時段缺報')
 set('cross',showLine?line(X(i),top,X(i),end,'#ecf3fd99',1,'3 3')+(b.c?'<circle cx="'+X(i)+'" cy="'+Y(b.c)+'" r="3.5" fill="#fff"/>':''):'')
}
function moveDate(v,isB=false,keep=false){
 if(!D)return
 if(!keep)notice('')
 if(isB){B=Math.max(A+1,Math.min(last(),v));mode='daily'}
 else{A=Math.max(0,Math.min(last(),v));if(B<=A)B=-1}
 render()
}
function ondate(id,isB=false){
 const d=num($(id).value),i=earlier(d,rows)
 if(!Number.isInteger(d)||d<10000000)return
 if(i<0||d>C.dates[rows.at(-1)[0]]||isB&&i<=A){notice(isB?'對照日須晚於分析日，且已有行情。':'日期超出此股報價範圍。');render();return}
 notice(C.dates[rows[i][0]]===d?'':'所選當天無成交資料，使用前一個有報價日。');moveDate(i,isB,true)
}
const dayChoice=(s,d,intra)=>{choose(s,d,intra);parent.scrollTo(0,0)}
function bind(){
 $('query').oninput=search;$('query').onfocus=search
 $('query').onkeydown=e=>{if(e.key==='Enter')$('results').querySelector('button')?.click();if(e.key==='Escape')show('results',false)}
 document.addEventListener('click',e=>{
  if(!e.target.closest('.search'))show('results',false)
  let b=e.target.closest('[data-code]')
  if(b){choose(b.dataset.code,asday());$('query').blur()}
 })
 $('recent').onclick=()=>{mode='daily';B=-1;moveDate(last())}
 $('asof').onclick=()=>{try{$('base').showPicker()}catch{$('base').focus();$('base').scrollIntoView({block:'center'})}}
 $('prev').onclick=()=>moveDate(A-1);$('next').onclick=()=>moveDate(A+1)
 $('bprev').onclick=()=>moveDate(B-1,true);$('bnext').onclick=()=>moveDate(B+1,true)
 $('base').onchange=()=>ondate('base');$('other').onchange=()=>ondate('other',true)
 $('range').oninput=e=>moveDate(+e.target.value);$('brange').oninput=e=>moveDate(+e.target.value,true)
 $('vs').onclick=()=>{mode='daily';B=B>A?-1:A+1;render();if(B>A&&innerWidth<700)$('after').scrollIntoView({block:'nearest'})}
 $('periods').onclick=e=>{if(e.target.value){mode=e.target.value;if(mode==='intra')B=-1;render()}}
 $('signals').onclick=()=>{signal=!signal;sign('signals',signal);draw()}
 $('levels').onclick=()=>{levels=!levels;sign('levels',levels);draw()}
 $('zoom').onclick=()=>{zoom=zoom===60?30:zoom===30?120:60;set('zoom',zoom+' 根');draw()}
 $('strategy').onclick=e=>{if(e.target.value){method=e.target.value;render()}}
 $('signalText').onclick=e=>{if(e.target.dataset.select){choice=D.s+':'+asday()+':'+e.target.dataset.select;render();return}if(e.target.dataset.minute)dayChoice(D.s,+e.target.dataset.minute,true)}
 const point=e=>{if(graph)probe(Math.floor((e.clientX-$('graph').getBoundingClientRect().left-graph.left)/graph.step))}
 $('graph').onpointerdown=point;$('graph').onpointermove=e=>{if(e.pointerType==='mouse'||e.buttons)point(e)}
 $('graph').onkeydown=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();probe(focus+(e.key==='ArrowRight'?1:-1))}}
 let timer;window.onresize=()=>{clearTimeout(timer);timer=setTimeout(draw,70)}
 $('phone').onclick=()=>$('mobile').showModal()
 for(let b of document.querySelectorAll('dialog .close'))b.onclick=()=>b.closest('dialog').close()
 $('demo').onclick=()=>$('examples').showModal()
 const choices=[];$('demo').hidden=true
 set('choices',choices.map(([s,d],i)=>'<button data-i="'+i+'"><strong>'+esc(C.names[s][0])+'</strong>'+s+'<small>'+dt(d)+' ›</small></button>').join(''))
 $('choices').onclick=e=>{let b=e.target.closest('button');if(b){$('examples').close();dayChoice(...choices[+b.dataset.i],true)}}
}
async function boot(){
 C=await get('catalog.json');bind()
 const q=new URLSearchParams(location.search),s=q.get('s'),d=Number(q.get('d')),hint=parent!==window&&parent.webTarget;await choose(hint?.s||(/^\d{4,6}$/.test(s)&&C.names[s]?s:C.picks[C.asof]?.[0]||'2317'),hint?.date|| (C.dates.includes(d)?d:C.asof))
}
boot().catch(e=>notice(e.message))
