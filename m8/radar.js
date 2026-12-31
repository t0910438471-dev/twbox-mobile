'use strict'
;(()=>{
 const keys=['up','down','flat'],titles=['起漲潛力','跌落風險','反向箱型'],sub=['看放量站穩','留意破底','找有價差的盤整股']
 const name={B:'多頭',N:'中性',S:'空頭'}
 const ok=Number.isFinite,pos=x=>ok(x)&&x>0
 const zone=m=>!ok(m)?null:m>8?'B':m< -8?'S':'N'
 const price=n=>pos(n)?n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}):'—'
 const fmt=n=>n.toLocaleString('en-US')
 const pct=n=>(n>0?'+':'')+n.toFixed(1)+'%'
 const stamp=d=>String(d).replace(/^(....)(..)(..)$/,'$1/$2/$3')
 const code=s=>typeof s==='string'&&/^[1-9]\d{3}$/.test(s)
 const day=d=>Number.isInteger(d)&&d>=20220101&&d<21000101&&+new Date(Date.UTC(Math.trunc(d/10000),Math.trunc(d/100)%100-1,d%100)).toISOString().slice(0,10).replaceAll('-','')===d
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
 const lex=(x,y)=>{for(let i=0;i<x.by.length;i++){const d=y.by[i]-x.by[i];if(d)return d}return x.s.localeCompare(y.s)}
 const band=x=>pos(x.high)&&pos(x.low)&&x.high>x.low
 const valid=x=>x&&pos(x.c)&&[x.atr,x.vol,x.width].every(k=>ok(k)&&k>=0)&&ok(x.r20)&&typeof x.hot==='boolean'&&pos(x.top)&&pos(x.bottom)&&x.top>=x.bottom
 function scan(t){
   if(!t||!day(t.date)||!zone(t.market)||!Number.isInteger(t.universe)||t.universe<1||!t.rows||!t.ranges)return null
   const z=zone(t.market),r={date:t.date,zone:z,market:t.market,eligible:t.universe,up:[],down:[],flat:[]}
   const cap=Math.ceil(t.universe/5),seen=new Set()
   for(const [s,x] of Object.entries(t.rows)){
     if(!x||x.date!==t.date)return null
     if(x.rank==null&&x.hot==null)continue
     if(!valid(x)||!Number.isInteger(x.rank)||x.rank<1||x.rank>t.universe||seen.has(x.rank)||
        ![x.clv,x.r1,x.rs,x.amount].every(ok)||x.clv< -1e-6||x.clv>100.000001||x.amount<=0)return null
     seen.add(x.rank)
     if(!code(s)||x.rank>cap||x.amount<.5||x.vol<.7)continue
     const g=window.M8Tri?.sample(s,x,t.market)
     if(!g?.n||g.zone!==z||g.n<100)continue
     const add=(key,i,reason,risk,by)=>{r[key].push({s,reason,risk,by:[g.a[i]/g.n,...by,-x.rank]})}
     const box=band(x),h=box?x.high:x.top,l=box?x.low:x.bottom,c=x.c,atr=x.atr
     if(!(h>l&&l>0&&atr>0))continue
     const noise=Math.min(4,Math.max(1,atr)),prior=c/(1+x.r1/100)
     const newHi=prior<=h+.0000001&&c>h+.0000001,newLo=prior>=l-.0000001&&c<l-.0000001
     const rising=z==='S'?80:z==='N'?70:65,weak=z==='B'?20:z==='N'?30:35
     const nearH=c>=h*(1-noise/100)&&c<=h*(1+noise/100)
     const nearL=c<=l*(1+noise/100)&&c>=l*(1-noise/100)
     const heat=x.hot&&x.vol>=1.5-1e-8
     const vol='量比 '+x.vol.toFixed(1)+' 倍'
     if(heat&&x.r1>0&&x.clv>=rising-1e-8&&(newHi||nearH)&&
        (z!=='S'||newHi||x.rs>0)&&x.r20<30){
       const trigger=c>h?'越過 ':'接近 '
       add('up',0,vol+' · '+trigger+price(h),
        (c>h?'跌回 '+price(h)+' 防假突破':'未站上 '+price(h)+' 仍有壓力')+(x.r1>=9?'，留意跳空':z==='S'?'，防反彈中斷':''),
        [+newHi,x.clv,x.rs,x.vol])
       continue
     }
     const fade=x.r20>=15&&x.r1<=-2
     if(heat&&x.r1<0&&x.clv<=weak+1e-8&&(newLo||nearL||fade||c<l)&&
        (z!=='B'||newLo||fade||x.rs<0)){
       const trigger=c<l?'失守 '+price(l):fade?'漲多轉弱':'逼近 '+price(l)
       add('down',1,vol+' · '+trigger,
         c<l?'未收復 '+price(l)+' 防續跌':'跌破 '+price(l)+' 防賣壓擴大',
         [+newLo,-x.clv,-x.rs,x.vol])
       continue
     }
     const j=t.ranges[s],w=100*(h/l-1)
     if(!box||!j||!Number.isInteger(j.turns)||!Number.isInteger(j.inside)||j.turns<2||j.inside<15||j.inside>21||j.turns>=j.inside||
        x.width>12+1e-8||Math.abs(x.r20)>3+1e-8||w<3-1e-8||w>12+1e-8||atr>=4-1e-8||c<l-1e-8||c>h+1e-8||
        (z==='S'&&(x.r1<=-3||x.clv<=20)))continue
     add('flat',2,price(l)+'–'+price(h)+' · 上下緣交替 '+j.turns+' 次',
      '跌破 '+price(l)+' 防續跌，突破上緣則停用',
      [j.turns,j.inside,-atr,w])
   }
   if(seen.size!==t.universe)return null
   for(const k of keys)r[k]=r[k].sort(lex).slice(0,5).map(({s,reason,risk})=>({s,reason,risk}))
   return r
 }
 function make(data){
   const t=data?.tri
   if(!t||data.date!==t.date||!Array.isArray(data.list)||!data.localScan||data.localScan.count!==data.list.length||
      data.localScan.date!==data.date||data.catalog?.complete!==true||data.catalog?.asof!==data.date||data.market?.d!==data.date||
      data.catalog?.partialDays?.includes(data.date)||data.scanIssue||data.session?.ready===false&&data.session.now===data.date)return null
   const r=scan(t)
   if(!r)return null
   const list=new Map(data.list.map(x=>[x.s,x]))
   if(list.size!==data.list.length)return null
   for(const [s,x] of Object.entries(t.rows))if(list.get(s)?.c!==x.c)return null
   const listed=data.list.filter(x=>x.market==='TW').length,otc=data.list.filter(x=>x.market==='OTC').length
   if(listed<850||otc<650||listed+otc!==list.size)return null
   const out={version:1,date:r.date,zone:r.zone,market:r.market,index:data.market.c,previous:data.market.previous,listed,otc,eligible:r.eligible}
   for(const k of keys)out[k]=r[k].map(({s,reason,risk})=>{
     const q=list.get(s),f=t.rows[s]
     const {date,c,high,low,hot,atr,width,r20,vol,top,bottom}=f
     return {s,name:q.name,venue:q.market,c,reason,risk,f:{date,c,high,low,hot,atr,width,r20,vol,top,bottom}}
   })
   return validate(out,t.date)?out:null
 }
 function validate(r,cut){
   if(!r||(r.index!=null&&(!pos(r.index)||!pos(r.previous)))||r.version!==1||!day(r.date)||r.date>cut||!zone(r.market)||zone(r.market)!==r.zone||
      ![r.listed,r.otc,r.eligible].every(n=>Number.isInteger(n)&&n>0)||r.listed<850||r.otc<650||r.listed+r.otc<1500||r.eligible>r.listed+r.otc)return false
   const seen=new Set()
   for(const k of keys){
     if(!Array.isArray(r[k])||r[k].length>5)return false
     for(const x of r[k]){
       if(!x||!code(x.s)||seen.has(x.s)||!['TW','OTC'].includes(x.venue)||!valid(x.f)||x.c!==x.f.c||x.f.date!==r.date||
          ![x.name,x.reason,x.risk].every(t=>typeof t==='string'&&t.trim()&&t.length<=96))return false
       seen.add(x.s)
     }
   }
   return seen.size<=r.eligible
 }
 const find=(r,s)=>r&&keys.flatMap(k=>r[k]).find(x=>x.s===s)
 function asTri(r,s){
   const hit=find(r,s)
   return hit?{date:r.date,market:r.market,rows:{[s]:hit.f}}:null
 }
 let publicData=null,busy=null,checked=0
 const cut=()=>window.M8Tech?.picksDay?.()||0
 // Pages 可能比公開的主分支晚更新。兩邊獨立驗證，先顯示有效資料，再接受較新的交易日。
 const rawURL='https://raw.githubusercontent.com/t0910438471-dev/twbox-mobile/main/m8/radar.json'
 let sourceRank=0,checkedDay=0
 const pending=new Set()
 function current(){
   if(publicData&&publicData.date>cut()){publicData=null;sourceRank=0}
   return publicData
 }
 function load(force=false,notify){
   const cached=current(),now=Date.now()
   if(!busy&&!force&&checkedDay===cut()&&checked<=now&&now-checked<(cached?.date===cut()?180000:30000))return Promise.resolve(cached)
   if(typeof notify==='function'){
     if(cached)notify(cached)
     pending.add(notify)
   }
   if(busy)return busy
   const dir=/\/quotes\/(?:index\.html)?$/.test(location.pathname)?'../':'./'
   const fromDay=cut()
   async function read(url,rank){
     const controller=new AbortController(),cancel=setTimeout(()=>controller.abort(),8500)
     try{
       const res=await fetch(url,{credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal})
       if(!res.ok)return
       const data=await res.json(),last=current(),limit=cut()
       if(!limit||!validate(data,limit)||!pos(data.index)||!pos(data.previous)||window.M8Track?.isSession?.(data.date)===false)return
       if(last&&(data.date<last.date||data.date===last.date&&rank<sourceRank))return
       publicData=data;sourceRank=rank
       for(const update of pending){try{update(data)}catch{}}
     }catch{}finally{clearTimeout(cancel)}
   }
   busy=Promise.all([read(dir+'radar.json',1),read(rawURL+'?v='+Math.floor(now/60000),2)])
     .then(()=>current())
     .finally(()=>{pending.clear();checked=Date.now();checkedDay=fromDay;busy=null})
   return busy
 }
 function group(r,k,i){
   const tag=r[k].length
   const items=r[k].map((x,j)=>{
     
     return '<button type="button" data-radar-code="'+x.s+'" class="rdRow"><span class="rdTop"><b>'+esc(x.name)+' <small>'+x.s+'</small></b><strong>'+price(x.c)+' <i>›</i></strong></span>'+
       '<span class="rdReason">'+esc(x.reason)+'</span><span class="rdRisk">'+esc(x.risk)+'</span></button>'
   }).join('')
   return '<section class="rdGroup" data-group="'+k+'"><h3><span>'+titles[i]+'</span><small>'+tag+' 檔</small></h3>'+
    (items||'<p class="rdEmpty">本次無符合個股</p>')+'</section>'
 }
 function show(el,r,open,source,waiting=false){
   if(!el)return
   const target=cut()
   el.classList.add('rdRoot')
   if(!target||!r||!validate(r,target)){
     el.innerHTML='<div class="rdTop"><h2>三向掃描</h2><small>待更新</small></div><p class="rdEmpty">'+(waiting?'讀取兩市榜單…':'尚未取得完整兩市榜單，請稍後重新整理。')+'</p>'
     el.onclick=null;el._r=null;return
   }
   const fresh=target===r.date
   if(el._r===r&&el._cut===target&&el._src===source)return
   el._r=r;el._cut=target;el._src=source
   const t=r.zone==='B'?'多頭留意追高，破底需更強警訊。':r.zone==='S'?'空頭反彈容易折返，破底先看能否收復。':'中性盤先看箱型，越界就重新評估。'
   el.innerHTML='<div class="rdTop"><h2>三向掃描</h2><span class="rdZone" data-zone="'+r.zone+'">'+name[r.zone]+' · 加權 60 日 '+pct(r.market)+'</span></div>'+
    '<div class="rdWhen'+(fresh?'':' rdOld')+'">'+(fresh?'':'上次完成 · ')+stamp(r.date)+' 盤後 · '+source+(fresh?'':' · '+stamp(target).slice(5)+' 待更新')+'</div>'+
    '<div class="rdSummary">'+keys.map((k,i)=>'<button type="button" data-rd-jump="'+k+'">'+titles[i]+' <b>'+r[k].length+'</b></button>').join('')+'</div>'+
    '<div class="rdGroups">'+keys.map((k,i)=>group(r,k,i)).join('')+'</div>'+
    '<details><summary>上市 '+fmt(r.listed)+' · 上櫃 '+fmt(r.otc)+' · 可排名 '+fmt(r.eligible)+' 檔</summary>'+
    '<p>'+t+' 各組至多 5 檔。按同市況與相近走勢的歷史比例排序，同分再比當日突破、強弱或箱內折返。這是條件觀察名單，未驗證交易勝率。</p>'+
    '<p>起漲與跌落先挑近 20 日估計成交額前 20%、當日達 5,000 萬元、量比至少 1.5 倍的個股。再看收盤接近高低點、突破或失守關卡。空頭對上漲、多頭對下跌要求更高。</p>'+
    '<p>反向箱型須同樣成交額門檻、量比達 0.7 倍、近 20 日漲跌在 ±3% 內，收盤範圍不超過 12%。確認箱寬 3–12%，近 21 日至少 15 日收在箱內，觸及上下緣交替至少兩次。箱寬未扣成本，跌破不等於買點。</p></details>'
   el.onclick=e=>{
     const jump=e.target.closest('[data-rd-jump]')?.dataset.rdJump
     if(keys.includes(jump)){el.querySelector('[data-group="'+jump+'"]')?.scrollIntoView({block:'start'});return}
     const s=e.target.closest('[data-radar-code]')?.dataset.radarCode
     if(code(s)&&find(r,s))open(s)
   }
 }
 function home(el,data,ready,open,force=false,close){
   const rev=el._rev=(el._rev||0)+1
   let r=null
   if(ready)try{r=make(data)}catch{}
   const next=pub=>{
     if(!el.isConnected||el._rev!==rev)return
     const local=!!r&&r.date<=cut()&&(!pub||r.date>=pub.date)
     const info=local?r:pub
     close?.(info)
     show(el,info,s=>{
       if(!data.list?.some(x=>x.s===s)){location.href='./quotes/#'+s;return}
       open(s)
     },local?'裝置掃描':'公開榜單')
   }
   if(r||current())next(current())
   else show(el,null,open,'',true)
   load(force,next).then(next)
 }
 function closeView(el,rows,r,loading=false){
   if(!el)return
   const t=cut(),a=Array.isArray(rows)?rows.filter(x=>pos(x.c)&&x.d<=t):[],last=a.at(-1)
   const pub=!!(r&&r.date<=t&&pos(r.index)&&pos(r.previous)&&(!last||last.d<r.date))
   const d=pub?r.date:last?.d,c=pub?r.index:last?.c,prior=pub?r.previous:last?.prev??a.at(-2)?.c
   const match=!!r&&pos(r.index)&&r.date===d&&Math.abs(r.index-c)<.005
   const m=match?r.market:a.length>=61&&!pub?100*(c/a.at(-61).c-1):null
   const change=pos(prior)?100*(c/prior-1):null
   const tag=[d,c,prior,m,a.length,loading,t].join('/')
   if(el._tag===tag)return
   el._tag=tag
   el.className='rdClose'
   if(!d){
     el.innerHTML='<b>加權指數</b><span>'+(loading?'讀取公開日報…':'公開行情待更新')+'</span>'+(loading?'':'<button type="button" data-go="refresh">重新讀取</button>')
     return
   }
   const bars=a.slice(-30),chart=pub?bars.slice(-29).concat({d,c}):bars
   let graph=''
   if(chart.length>=5){
     const values=chart.map(x=>x.c),lo=Math.min(...values),hi=Math.max(...values)
     const line=values.map((v,i)=>[+(i*500/(values.length-1)).toFixed(2),+(74-66*(v-lo)/(hi-lo||1)).toFixed(2)].join(',')).join(' ')
     const color=c>values[0]?'#ff757d':c<values[0]?'#43d79e':'#ffcf72'
     graph='<div class="rdSpark"><svg viewBox="0 0 500 82" role="img" aria-label="加權指數收盤走勢" preserveAspectRatio="none"><polygon fill="'+color+'" opacity="0.10" points="0,82 '+line+' 500,82"/><polyline fill="none" stroke="'+color+'" points="'+line+'" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg><small>'+stamp(chart[0].d).slice(5)+'<span>近 '+chart.length+' 筆收盤</span>'+stamp(d).slice(5)+'</small></div>'
   }
   const css=change>0?'pUp':change<0?'pDown':''
   el.innerHTML='<div class="rdIx"><div class="rdWhen">加權指數 · '+stamp(d)+' 收盤'+(d<t?' · 待更新':'')+'</div>'+
     '<div class="rdPrice '+css+'"><b>'+price(c)+'</b><span>'+(ok(change)?(change>0?'+':'')+change.toFixed(2)+'%':'')+'</span></div>'+
     '<div>'+(ok(m)?'大盤'+name[zone(m)]+' · 60 日 '+pct(m):'證交所盤後資料')+'</div></div>'+graph
 }
 window.M8Radar=Object.freeze({scan,make,validate,asTri,find,show,home,load,closeView})
})()