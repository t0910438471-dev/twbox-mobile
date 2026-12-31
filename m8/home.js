// M8 唯讀首頁，僅使用已驗證快照。載入與裝置配對由 access.js 負責。
;(function () {
  'use strict'
  const el = document.getElementById('home')
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
  const num = Number.isFinite
  const fmt = (x,n=2) => num(x) ? x.toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n}) : '—'
  const date = (d,long=false) => /^\d{8}$/.test(d) ? String(d).slice(long?0:4).replace(/(\d{2})(\d{2})$/,'$1/$2').replace(/^(\d{4})(\d{2}\/)/,'$1/$2') : '—'
  const today=()=>+new Date(Date.now()+28800000).toISOString().slice(0,10).replaceAll('-','')
  const $ = s => el.querySelector(s)
  const $$ = s => [...el.querySelectorAll(s)]
  const paths = {
    search:'M17 10a7 7 0 1 0-14 0 7 7 0 1 0 14 0M15 15l6 6',
    sync:'M20 10a8 8 0 0 0-14-4L3 9m0-6v6h6M4 14a8 8 0 0 0 14 4l3-3m0 6v-6h-6',
    next:'M9 5l7 7-7 7',
    close:'M5 5l14 14M19 5 5 19',
    bars:'M4 20v-5m5 5V9m6 11V5m5 15V3',
    link:'M9 15l6-6M7 10l-2 2a5 5 0 0 0 7 7l2-2M17 14l2-2a5 5 0 1 0-7-7l-2 2M3 3l18 18'
  }
  const icon = name => `<svg class="mh-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`
  const marketName = q => q.market==='TW'?'上市':q.market==='OTC'?'上櫃':''
  let cleanup = () => {}

  const code=s=>typeof s==='string'&&/^\d{4,6}[A-Z]?$/.test(s)
  const target=()=>window.M8Tech?.picksDay?.()||0

  // 必須有同日的兩市完整掃描與明確名單，日期過期、單邊報價或補抓失敗都不能推論成零檔。
  function complete(data,d=target()) {
    const {market:m,catalog:c,picks:a,localScan:l,session:s,list}=data
    const archive=c?.picks?.[d]
    if(!d||data.date!==d||c?.asof!==d||c.complete!==true||m?.d!==d||data.scanIssue||
       !Array.isArray(a)||a.length>5||new Set(a).size!==a.length||
       !Array.isArray(archive)||a.length!==archive.length||c?.partialDays?.includes(d)||
       !Array.isArray(list)||!list.length||s?.now===d&&s.ready===false||s?.last!=null&&s.last!==d||
       Array.isArray(c.dates)&&c.dates.at(-1)!==d)return false
    if(l&&(l.date!==d||l.count!==list.length||!Number.isInteger(l.universe)||l.universe<l.count||
       !list.some(q=>q.market==='TW')||!list.some(q=>q.market==='OTC')))return false
    return a.every((id,i)=>code(id)&&id===archive[i]&&list.some(q=>q.s===id&&q.name)&&data.stocks?.[id])
  }
  window.m8HomeComplete=complete
  function recommendations(data,quotes) {
    const d=target(),ready=complete(data,d),current=d===today()
    const title=current?'今日推薦':'上一交易日推薦'
    let body=''
    if(!ready)body='<p class="mh-placeholder" role="status">等待上市、上櫃資料齊備與掃描完成</p>'
    else if(!data.picks.length)body='<p class="mh-placeholder" role="status">'+(current?'今日零檔':'當日無入選')+' · 已完成兩市掃描</p>'
    else body=data.picks.map((s,i)=>{
      const q=quotes.get(s),row=data.stocks[s]?.rows?.at(-1),flags=row?.[18]||0
      const reasons=[row?.[13]===1?'突破前高':'',flags&1?'創 20 日高':'',flags&2?'放量':'',
        flags&4?'強於大盤':'',flags&8?'均線多頭':'',flags&16?'動能偏多':''].filter(Boolean).slice(0,3)
      const risk=['高','中','低'].includes(row?.[15])?'風險 '+row[15]:''
      return '<button type="button" class="mh-stock" data-code="'+s+'" data-pick-day="'+d+'">'+
        '<span class="mh-rank">'+String(i+1).padStart(2,'0')+'</span><span class="mh-info">'+
        '<span class="mh-line"><span class="mh-name">'+esc(q.name)+' <small>'+s+'</small></span></span>'+
        '<span class="mh-reason">'+(reasons.join(' · ')||marketName(q))+'</span>'+
        (risk?'<span class="mh-support">'+risk+'</span>':'')+'</span>'+icon('next')+'</button>'
    }).join('')
    return '<div class="mh-line mh-picks-title"><h2>'+icon('bars')+title+'</h2>'+
      '<span class="mh-muted">'+(ready?data.picks.length+' 檔':'待更新')+'</span></div>'+
      '<div class="pickStamp">'+(d?date(d,true)+' 盤後':'交易日待確認')+(ready?' · 兩市掃描完成':'')+'</div>'+body+
      '<button type="button" class="mh-browse" data-search>'+icon('search')+'搜尋個股</button>'
  }
  function searchDialog() {
    return `<dialog class="mh-search" aria-label="搜尋股票">
      <div class="mh-line">
        <label>${icon('search')}<input type="search" enterkeyhint="search" autocomplete="off" spellcheck="false" placeholder="輸入股票代號或名稱" aria-label="輸入股票代號或名稱" autofocus></label>
        <button type="button" aria-label="關閉搜尋" data-dismiss>${icon('close')}</button>
      </div>
      <p class="mh-caption" role="status"></p>
      <div class="mh-results"></div>
    </dialog>`
  }

  function setupSearch(getData,open) {
    const dialog=$('.mh-search'), query=dialog.querySelector('input'), results=$('.mh-results')
    const norm=x=>String(x).normalize('NFKC').toUpperCase().replace(/\s+/g,'').replaceAll('台','臺')
    let list=null,index=[]
    function update(){
      const data=getData()
      if(data.list!==list){
        list=data.list
        index=(Array.isArray(list)?list:[]).filter(q=>code(q.s)).map(q=>({q,key:norm(q.s+q.name)}))
      }
      const key=norm(query.value),picked=new Set(complete(data)?data.picks:[])
      const rows=index.filter(({key:k,q})=>key?k.includes(key):picked.has(q.s)).map(x=>x.q)
      $('.mh-caption').textContent=key?fmt(rows.length,0)+' 筆'+(rows.length>30?'，顯示前 30 筆':''):
        (picked.size?date(data.date)+' 推薦 · ':'')+'兩市 '+fmt(index.length,0)+' 檔可查'
      results.innerHTML=rows.slice(0,30).map(q=>
        '<button type="button" class="mh-result" data-quote="'+q.s+'" data-code="'+q.s+'">'+
        '<span><b>'+esc(q.name)+'</b><small>'+q.s+' · '+marketName(q)+'</small></span>'+
        '<span>即時分析 ›</span></button>'
      ).join('') || (key?'<p class="mh-placeholder">找不到符合的股票</p>':'')
      results.scrollTop=0
    }
    query.oninput=update
    query.onkeydown=e=>{
      if(e.isComposing) return
      const first=results.querySelector('.mh-result')
      const exact=[...results.querySelectorAll('.mh-result')].find(row=>row.dataset.quote===norm(query.value))
      if(e.key==='ArrowDown' && first){e.preventDefault();first.focus()}
      if(e.key==='Enter' && (exact||results.children.length===1&&first)){e.preventDefault();(exact||first).click()}
    }
    $('[data-dismiss]').onclick=()=>dialog.close()
    dialog.onclick=e=>{if(e.target===dialog&&(e.clientY<dialog.getBoundingClientRect().top||e.clientY>dialog.getBoundingClientRect().bottom))dialog.close()}
    el.onclick=e=>{
      if(e.target.closest('[data-search]')){
        query.value=''
        update()
        dialog.showModal()
        query.focus()
        return
      }
      const btn=e.target.closest('button[data-code]')
      if(!btn||btn.disabled)return
      if(btn.dataset.pickDay&&+btn.dataset.pickDay!==target()){window.syncM8Home?.();return}
      if(dialog.open)dialog.close()
      open(btn.dataset.code,btn)
    }
    return {refresh(){if(dialog.open)update()},close(){if(dialog.open)dialog.close();el.onclick=null}}
  }

  window.clearM8Home=()=>{cleanup();cleanup=()=>{}}
  window.showM8=function showM8(data){
    window.clearM8Home()
    el.innerHTML=`<header class="mh-header"><div class="mh-wrap mh-line">
      <strong class="mh-logo">M8</strong><span class="mh-brand">台股智慧分析</span>
      <nav aria-label="頁面導覽"><button data-jump="market" type="button" aria-current="true">大盤</button><button data-jump="radar" type="button">三榜</button><button data-jump="picks" type="button">推薦</button><button data-screen type="button">選股</button></nav>
      <button type="button" data-search class="mh-find" aria-label="搜尋股票">${icon('search')}<span>輸入股票代號或名稱</span></button>
      <button type="button" id="runMarket" data-sync title="重新同步" aria-label="重新同步">${icon('sync')}<span>重新同步</span></button>
    </div></header>
    <main class="mh-wrap">
      <div class="mh-grid indexStack">
        <div class="mh-left"><section id="mh-market" class="mh-card" aria-label="即時大盤"><div id="liveHome"></div><div id="homeClose"></div></section></div>
        <section id="mh-radar" aria-label="全市場三向掃描"></section><section id="mh-picks" class="mh-card mh-picks" aria-label="推薦股票" aria-live="polite"></section>
      </div>
      <footer><span>M8.32 · 裝置端運算</span><button type="button" data-forget>${icon('link')}解除配對</button></footer>
    </main>
    ${searchDialog()}
    <p class="mh-error" role="alert" hidden></p>`
    document.getElementById('access').hidden=true
    document.getElementById('stockPage').hidden=true
    el.hidden=false
    const error=$('.mh-error')
    let timer
    async function run(button,action) {
      if(button.disabled)return
      button.disabled=true
      button.setAttribute('aria-busy','true')
      try {await action()}
      catch {
        error.textContent='操作未完成，請稍後再試'
        error.hidden=false
        clearTimeout(timer)
        timer=setTimeout(()=>error.hidden=true,4000)
      } finally {
        button.disabled=false
        button.removeAttribute('aria-busy')
      }
    }
    const sync=$('[data-sync]'), forget=$('[data-forget]')
    sync.onclick=()=>run(sync,()=>{resume();return window.refreshM8()})
    forget.onclick=()=>run(forget,()=>window.forgetM8())
    const search=setupSearch(()=>data,(s,b)=>run(b,()=>window.openStock(s,data.date)))
    let filter=null
    const closeScreen=()=>{
      filter=null
      if(location.hash==='#filter')history.replaceState(null,'',location.pathname+location.search)
    }
    const openScreen=()=>{
      if(el.hidden||filter?.open)return
      if(location.hash!=='#filter')history.replaceState(null,'',location.pathname+location.search+'#filter')
      try{
        filter=window.M8Screen.open(data,s=>window.openStock(s,data.date),closeScreen)
      }catch{
        closeScreen()
        error.textContent='選股載入失敗，請重新整理'
        error.hidden=false
      }
    }
    $('[data-screen]').onclick=openScreen
    window.openM8Screen=openScreen
    let lastTarget=-1,lastToday=-1
    window.syncM8Home=(next,force=false)=>{
      const t=today(),d=target()
      if(next)data=next
      if(!force&&!next&&d===lastTarget&&t===lastToday)return
      lastTarget=d;lastToday=t
      const market=data.market||{}
      const prior=market.next===t?market.c:market.d===t?market.previous:null
      window.M8Live?.mount($('#liveHome'),{s:'IX0001',kind:'home',prior,priorDay:t})
      $('#mh-picks').innerHTML=recommendations(data,new Map((data.list||[]).map(q=>[q.s,q])))
      const recent=Array.isArray(market.daily)?market.daily.map(([d,c])=>({d,c})).filter(x=>x.d<=d):[]
      if(market.d===data.date&&market.c>0&&market.d<=d&&!recent.length)recent.push({d:market.d,c:market.c,prev:market.previous})
      const local=data.tri?.date===market.d?{date:market.d,index:market.c,previous:market.previous,market:data.tri.market}:null
      const close=info=>window.M8Radar?.closeView($('#homeClose'),recent,info&&(!local||info.date>local.date)?info:local)
      close(null)
      window.M8Radar?.home($('#mh-radar'),data,complete(data,d),s=>window.openStock(s),force,close)
      search.refresh()
    }
    const resume=e=>{if(!el.hidden&&!document.hidden&&(e?.type!=='pageshow'||e.persisted))window.syncM8Home?.(undefined,true)}
    document.addEventListener('visibilitychange',resume)
    window.addEventListener('online',resume)
    window.addEventListener('pageshow',resume)
    window.syncM8Home(undefined,true)
    const jumps=$$('[data-jump]')
    const markActive=which=>jumps.forEach(b=>b.setAttribute('aria-current',String(which===b.dataset.jump)))
    jumps.forEach(b=>b.onclick=()=>{
      const which=b.dataset.jump, target=$('#mh-'+which)
      if(which==='market')window.scrollTo({top:0,behavior:'auto'})
      else target.scrollIntoView({block:'start',behavior:'auto'})
      markActive(which)
      target.tabIndex=-1
      target.focus({preventScroll:true})
    })
    const onScroll=()=>{
      if(!el.hidden && window.matchMedia('(max-width: 900px)').matches)
        markActive($('#mh-picks').getBoundingClientRect().top<=innerHeight*.40?'picks':$('#mh-radar').getBoundingClientRect().top<=innerHeight*.40?'radar':'market')
    }
    window.addEventListener('scroll',onScroll,{passive:true})
    cleanup=()=>{
      clearTimeout(timer)
      if(filter?.open)filter.close()
      document.removeEventListener('visibilitychange',resume)
      window.removeEventListener('online',resume)
      window.removeEventListener('pageshow',resume)
      window.syncM8Home=window.openM8Screen=undefined
      search.close()
      window.removeEventListener('scroll',onScroll)
    }
  }
})();

