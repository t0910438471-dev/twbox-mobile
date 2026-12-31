// M8 唯讀首頁，僅使用已驗證快照。載入與裝置配對由 access.js 負責。
;(function () {
  'use strict'
  const el = document.getElementById('home')
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
  const num = Number.isFinite
  const fmt = (x,n=2) => num(x) ? x.toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n}) : '—'
  const sign = x => num(x) ? (x>0?'+':'') + fmt(x) : '—'
  const pct = x => num(x) ? sign(x)+'%' : '—'
  const tone = x => x>0?'mh-up':x<0?'mh-down':''
  const date = (d,long=false) => /^\d{8}$/.test(d) ? String(d).slice(long?0:4).replace(/(\d{2})(\d{2})$/,'$1/$2').replace(/^(\d{4})(\d{2}\/)/,'$1/$2') : '—'
  const today = () => +new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Taipei'}).replaceAll('-','')
  const $ = s => el.querySelector(s)
  const $$ = s => [...el.querySelectorAll(s)]
  const paths = {
    search:'M17 10a7 7 0 1 0-14 0 7 7 0 1 0 14 0M15 15l6 6',
    sync:'M20 10a8 8 0 0 0-14-4L3 9m0-6v6h6M4 14a8 8 0 0 0 14 4l3-3m0 6v-6h-6',
    next:'M9 5l7 7-7 7',
    close:'M5 5l14 14M19 5 5 19',
    clock:'M21 12a9 9 0 1 0-18 0 9 9 0 1 0 18 0M12 7v5l3 2',
    bars:'M4 20v-5m5 5V9m6 11V5m5 15V3',
    target:'M20 12a8 8 0 1 0-16 0 8 8 0 1 0 16 0M2 12h5m10 0h5M12 2v5m0 10v5M12 12h.1',
    check:'M4 12l5 5L20 6',
    link:'M9 15l6-6M7 10l-2 2a5 5 0 0 0 7 7l2-2M17 14l2-2a5 5 0 1 0-7-7l-2 2M3 3l18 18'
  }
  const icon = name => `<svg class="mh-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`
  const marketName = q => q.market==='TW'?'上市':q.market==='OTC'?'上櫃':''
  let cleanup = () => {}

  function freshness(data) {
    const now=today(), d=+data.date, s=data.session||{}
    const complete=data.catalog?.complete===true && data.market?.d===d && Array.isArray(data.picks)
    const live=complete && d===now && s.now===now && s.ready===true
    if (live) return {live,complete,status:'兩市齊備'}
    if (!complete || d>now) return {live,complete:false,status:'待更新／缺資料'}
    const closed=s.now===now && s.expected<now || (d<now && now<data.market.next)
    if(closed) {
      const special=[20270202,20270203].includes(now) || s.now===now && s.label?.includes('結算')
      return {live,complete,status:(special?'僅結算交割':'休市')+' · 無新訊號'+(s.now===now && s.expected>d?' · 資料過期':'')}
    }
    return {live,complete,status:now>data.market.next?'資料過期':'待更新'}
  }

  // 兩份資料的日期、價格和動作各自保留。新日報不重算舊分析，也不串接到舊 K 線。
  function newer(data) {
    const q=data.quotes
    if(!q || !Number.isInteger(q.date) || q.date<=data.date || q.date>today() ||
       !num(q.index) || q.index<=0 || !Array.isArray(q.list) || !q.list.length) return null
    return q
  }

  function latestCard(data,q) {
    const delta=num(q.previousIndex)&&q.previousIndex>0?q.index-q.previousIndex:null
    const up=q.list.filter(x=>num(x.change)&&x.change>0).length
    const down=q.list.filter(x=>num(x.change)&&x.change<0).length
    const flat=q.list.filter(x=>x.change===0).length,n=up+flat+down
    return `<div class="mh-status mh-dual"><span>${icon('clock')}最新行情 ${date(q.date,true)}</span><b>選股截至 ${date(data.date)}</b></div>
    <section id="mh-latest" aria-label="最新行情" class="mh-card">
      <div class="mh-current-index">
        <div class="mh-heading"><h1>加權指數</h1><small>收盤</small></div>
        <div class="mh-quote ${tone(delta)}"><strong>${fmt(q.index)}</strong>
          <span>${num(delta)?sign(delta):'—'}<b>${num(delta)?pct(100*delta/q.previousIndex):''}</b></span>
        </div>
      </div>
      ${n?`<div class="mh-breadth">
        <div class="mh-line"><b class="mh-up">上漲 ${fmt(up,0)}</b><span>平盤 ${fmt(flat,0)}</span><b class="mh-down">下跌 ${fmt(down,0)}</b></div>
        <div class="mh-odds"><span style="width:${100*up/n}%"></span><span style="width:${100*down/n}%"></span></div>
        <small>上市櫃${n===q.list.length?'':'有漲跌資料'} ${fmt(n,0)} 檔</small>
      </div>`:''}
      <button class="mh-look" type="button" data-search>${icon('search')}查最新報價</button>
    </section>`
  }

  function pricePair(old,q,now) {
    const v=now.byCode.get(old.s),has=num(v?.c)&&v.c>0
    return `<span class="mh-price-pair">
      <span class="mh-then">當時價 ${date(q.date)}<b>${fmt(old.c)}</b></span>
      <span class="mh-current">最新價 ${date(now.date)}<b class="mh-price ${has?tone(v.change):''}">${has?fmt(v.c):'缺報'}</b></span>
      <span class="mh-daymove">單日漲跌<b class="${has?tone(v.change):''}">${has&&num(v.change)?pct(v.change):'—'}</b></span>
    </span>`
  }

  function outlook(m,archive) {
    const a=m.samples||{}, n=a.n, target=date(m.next)
    const valid=n>=30 && num(a.lo) && num(a.hi) && num(a.up) && num(a.down) && a.up+a.down<=n
    const header=`<div class="mh-line"><h2>${icon('target')}${archive?date(m.d)+' 原':''}隔日情境</h2><span class="mh-muted">${target} 收盤參考</span></div>`
    if (!valid) return header+`<p class="mh-placeholder">${esc(m.observation||'相似樣本不足，暫無隔日參考區間')}</p>`
    const up=100*a.up/n, down=100*a.down/n
    return `${header}
      <div class="mh-outlook">
        <div><div class="mh-bias"><strong class="${tone(a.trend==='偏多'?1:a.trend==='偏空'?-1:0)}">${esc(a.trend)}</strong><span>中間 50% 區間</span></div>
          <b class="mh-band">${fmt(a.lo,0)} – ${fmt(a.hi,0)} <small>點</small></b></div>
        <div><div class="mh-line"><b class="mh-up">漲 ${fmt(up,1)}%</b><b class="mh-down">跌 ${fmt(down,1)}%</b></div>
          <div class="mh-odds"><span style="width:${up}%"></span><span style="width:${down}%"></span></div>
          <div class="mh-line mh-muted"><span>相似行情 ${fmt(n,0)} 次</span>${n>a.up+a.down?`<span>平盤 ${n-a.up-a.down} 次</span>`:''}</div></div>
      </div>
      <details class="mh-help"><summary>如何解讀這個區間？</summary>
        <p>從 ${date(a.start,true)} 起的相似行情中，隔日上漲 ${a.up} 次、下跌 ${a.down} 次、持平 ${n-a.up-a.down} 次。將隔日報酬的第 25 至第 75 百分位換算為指數點位。實際收盤仍可能落在區間之外。</p>
      </details>`
  }

  function market(m,archive) {
    const env=m.env||{}, delta=m.c-m.previous
    const secondary = Array.isArray(m.reasons)?m.reasons.slice(1).map(esc).join(' · '):''
    return `<section id="mh-market" class="mh-card" aria-label="大盤分析">
      ${archive?`<div class="mh-archived">${date(m.d,true)} 本機分析</div>`:''}
      <div id="liveHome"></div><div class="mh-market-top">
        <div>
          <div class="mh-heading"><h1>${date(m.d)} 收盤</h1><b class="mh-regime">${esc(env.regime)}</b></div>
          <div class="mh-quote ${tone(delta)}"><strong>${fmt(m.c)}</strong><span>${sign(delta)}<b>${pct(env.delta)}</b></span></div>
        </div>
        <div class="mh-period" role="group" aria-label="顯示近期交易日">
          ${[10,20,60].map(n=>`<button type="button" data-period="${n}" aria-pressed="${n===20}">${n} 日</button>`).join('')}
        </div>
      </div>
      <div class="mh-history"><span>加權指數 · 日線</span><output id="mh-point"></output></div>
      <div id="mh-plot"></div>
      <div class="mh-reasons">
        <div><span>60 日漲跌</span><b class="${tone(env.move)}">${pct(env.move)}</b></div>
        <div><span>20 日均線</span><b>${fmt(m.ma)}</b></div>
        <div><span>上市上漲家數</span><b>${fmt(m.adv,0)} <small>/ ${fmt(m.total,0)}</small></b></div>
      </div>
      <details class="mh-help">
        <summary>為什麼判定為${esc(env.regime)}？</summary>
        <p>近 60 個交易日指數漲逾 8% 為多頭，跌逾 8% 為空頭，其餘為盤整。${secondary?'<br>'+secondary+'。':''}</p>
      </details>
    </section><section class="mh-card mh-scenario">${outlook(m,archive)}</section>`
  }

  // 僅採用已公布的日收盤；時間軸以交易日等距排列。調整寬度後重畫座標。
  function setupChart(m) {
    const plot=$('#mh-plot'), point=$('#mh-point')
    const all=m.daily.filter(x=>num(x[0]) && num(x[1]) && x[0]<=m.d)
    let period=20, width=0, idx=-1
    function paint() {
      const rows=all.slice(-period), len=rows.length
      if(len<2) {plot.textContent='收盤資料不足';return}
      const w=plot.clientWidth
      if(w<110) return
      width=w
      const tight=w<500,h=tight?188:236,left=4,right=w-(tight?54:63),top=12,bottom=h-28
      const values=rows.map(r=>r[1]), min=Math.min(...values),max=Math.max(...values)
      const step=Math.max(1,Math.ceil((max-min)/3)), base=(min+max-3*step)/2
      const x=i=>left+(right-left)*i/(len-1)
      const y=v=>bottom-(bottom-top)*(v-base)/(3*step)
      const line=rows.map((r,i)=>`${i?'L':'M'}${x(i).toFixed(1)} ${y(r[1]).toFixed(1)}`).join(' ')
      const grid=Array.from({length:4},(_,i)=>{
        const v=base+i*step, yy=y(v)
        return `<path d="M${left} ${yy}H${right}" stroke="var(--mh-line)"/><text x="${w-1}" y="${yy+4}" text-anchor="end">${fmt(v,0)}</text>`
      }).join('')
      const labels=Array.from({length:tight?4:6},(_,i)=>{
        const n=tight?3:5,j=Math.round(i*(len-1)/n)
        return `<text x="${x(j)}" y="${h-4}" text-anchor="${i===0?'start':i===n?'end':'middle'}">${date(rows[j][0])}</text>`
      }).join('')
      const color=values[len-1]>=values[0]?'var(--mh-red)':'var(--mh-green)'
      plot.innerHTML=`<svg viewBox="0 0 ${w} ${h}" aria-hidden="true">
        <defs><linearGradient id="mh-fade" x2="0%" y2="100%"><stop stop-color="${color}" stop-opacity=".26"/><stop offset="1" stop-color="${color}" stop-opacity=".01"/></linearGradient></defs>
        ${grid}${labels}<path fill="url(#mh-fade)" d="${line}V${bottom}H${left}Z"/>
        <path fill="none" stroke="${color}" stroke-width="2.25" stroke-linejoin="round" stroke-linecap="round" d="${line}"/>
        <g id="mh-marker"><path d="M0 ${top}V${bottom}" stroke="var(--mh-gold)" stroke-dasharray="3 4"/>
          <circle r="4.3" fill="var(--mh-gold)" stroke="var(--mh-bg)" stroke-width="1.8"/></g>
        </svg>
        <input type="range" aria-label="逐日查看加權指數收盤" min="0" max="${len-1}" step="1" style="left:${left}px;width:${right-left}px;height:${bottom+10}px">`
      const slider=plot.querySelector('input'), marker=$('#mh-marker')
      function show(i) {
        idx=Math.max(0,Math.min(i,len-1))
        const [d,v]=rows[idx], prev=all[all.length-len+idx-1]?.[1], move=prev>0?100*(v/prev-1):null
        marker.setAttribute('transform',`translate(${x(idx)} 0)`)
        marker.querySelector('circle').setAttribute('cy',y(v))
        slider.value=idx
        slider.setAttribute('aria-valuetext',`${date(d)} 收盤 ${fmt(v)} 點 ${pct(move)}`)
        point.innerHTML=`${date(d)} <b>${fmt(v)}</b>${num(move)?` <span class="${tone(move)}">${pct(move)}</span>`:''}`
      }
      slider.oninput=()=>show(+slider.value)
      slider.onpointermove=e=>{
        if(e.pointerType==='mouse' && !e.buttons)show(Math.round((e.clientX-slider.getBoundingClientRect().left)/(right-left)*(len-1)))
      }
      show(idx<0?len-1:idx)
    }
    $$('[data-period]').forEach(btn=>btn.onclick=()=>{
      period=+btn.dataset.period
      $$('[data-period]').forEach(b=>b.setAttribute('aria-pressed',String(btn===b)))
      idx=-1
      paint()
    })
    paint()
    let redraw=0
    const ro=new ResizeObserver(()=>{
      if(!redraw&&plot.clientWidth>0&&plot.clientWidth!==width){
        redraw=requestAnimationFrame(()=>{redraw=0;if(plot.isConnected&&plot.clientWidth!==width)paint()})
      }
    })
    ro.observe(plot)
    return ()=>{ro.disconnect();cancelAnimationFrame(redraw)}
  }

  function recommendations(data,quotes,f,now) {
    const title=now?date(data.date)+' 本機推薦':f.live?'今日推薦':`${date(data.date)} 推薦`
    let body=''
    if(!f.complete) body='<p class="mh-placeholder">等待兩市資料齊備</p>'
    else if(!data.picks.length) body=`<p class="mh-placeholder">${f.live?'今日零檔':'當日無入選'} · 已完成兩市掃描</p>`
    else body=data.picks.map((s,i)=>{
      const q=quotes.get(s), item=data.stocks[s]
      if(!q) return ''
      const row=item?.rows?.at(-1), support=row?.[8]/100
      return `<button class="mh-stock" data-code="${esc(s)}" ${item?'':'disabled'}>
        <span class="mh-rank">${String(i+1).padStart(2,'0')}</span>
        <span class="mh-info">
          <span class="mh-line"><span class="mh-name">${esc(q.name)} <small>${esc(s)}</small></span>
            ${now?`<small class="mh-old-link">看當時分析</small>`:`<b class="mh-price ${tone(q.change)}">${fmt(q.c)} <span>${pct(q.change)}</span></b>`}</span>
          ${now?pricePair(q,data,now):''}
          <span class="mh-reason">${esc(item?.reason||'僅報價')}</span>
          ${support>0?`<span class="mh-support">${now?'當時':''}箱底支撐 <b>${fmt(support)}</b></span>`:''}
        </span>${icon('next')}</button>`
    }).join('')
    return `<section class="mh-card mh-picks" id="mh-picks" aria-label="推薦股票">
      <div class="mh-line mh-picks-title"><h2>${icon('bars')}${title}</h2>${data.tracked&&data.picks.length?'<a class="followLink" href="./quotes/#track">追蹤推薦 ↗</a>':''}<span class="mh-muted">${f.complete?fmt(data.picks.length,0)+' 檔':'待更新'}</span></div>
      <div class="pickStamp">${date(data.date,true)} 收盤 · ${esc(f.status)}</div>
      ${body}
      <button type="button" class="mh-browse" data-search>${icon('search')}查其他股票報價</button>
    </section>`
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

  function setupSearch(data,open,now) {
    const dialog=$('.mh-search'), query=dialog.querySelector('input'), results=$('.mh-results')
    const norm=x=>String(x).normalize('NFKC').toUpperCase().replace(/\s+/g,'').replaceAll('台','臺')
    const source=now||data
    const index=source.list.map(q=>({q,key:norm(q.s+q.name)}))
    const picked=new Set(data.picks)
    function update() {
      const key=norm(query.value)
      const rows=index.filter(({key:k,q})=>key?k.includes(key):now||picked.has(q.s)).map(x=>x.q)
      $('.mh-caption').textContent=now?`${date(now.date,true)} 收盤 · ${fmt(rows.length,0)} 檔${rows.length>30?'，顯示前 30 檔':''}`:key?`${date(data.date)} 收盤 · ${fmt(rows.length,0)} 筆${rows.length>30?'，顯示前 30 筆':''}`:
        (rows.length?`${date(data.date)} 推薦`:'')+`　兩市 ${fmt(data.list.length,0)} 檔可查`
      results.innerHTML=rows.slice(0,30).map(q=>{
        const ok=picked.has(q.s)&&data.stocks[q.s]
        // 未入選的股票沿用盤中看盤入口，配對首頁可在同一條行情連線切股。
        const tag=ok?'button':'a'
        const action=ok?`type="button" data-code="${esc(q.s)}"`:`href="./quotes/#${encodeURIComponent(q.s)}"`
        return `<${tag} class="mh-result" data-quote="${esc(q.s)}" ${action}>
          <span><b>${esc(q.name)}</b><small>${esc(q.s)} · ${marketName(q)}</small></span>
          <span class="${tone(q.change)}">${fmt(q.c)}<small>${num(q.change)?pct(q.change):'—'}</small></span>
          <span>${ok?(now?date(data.date)+' 分析':'看分析'):'看盤 ›'}</span></${tag}>`
      }).join('') || (key?'<p class="mh-placeholder">找不到符合的股票</p>':'')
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
    $$('[data-search]').forEach(b=>b.onclick=()=>{
      query.value=''
      update()
      dialog.showModal()
      query.focus()
    })
    $('[data-dismiss]').onclick=()=>dialog.close()
    dialog.onclick=e=>{if(e.target===dialog && (e.clientY<dialog.getBoundingClientRect().top || e.clientY>dialog.getBoundingClientRect().bottom))dialog.close()}
    el.onclick=e=>{
      if(dialog.open && e.target.closest('a.mh-result'))dialog.close()
      const btn=e.target.closest('button[data-code]')
      if(!btn || btn.disabled) return
      if(dialog.open)dialog.close()
      open(btn.dataset.code,btn)
    }
    return ()=>{if(dialog.open)dialog.close();el.onclick=null}
  }

  window.showM8=function showM8(data) {
    cleanup()
    const f=freshness(data), quotes=new Map(data.list.map(x=>[x.s,x])), feed=newer(data)
    const now=feed?{...feed,byCode:new Map(feed.list.map(q=>[q.s,q]))}:null
    const warning=data.scanIssue||data.quoteWarning || (+data.quotes?.date>data.date&&!feed?'最新行情尚未通過日期或資料檢查。':'')
    el.innerHTML=`<header class="mh-header"><div class="mh-wrap mh-line">
      <strong class="mh-logo">M8</strong><span class="mh-brand">台股智慧分析</span>
      <nav aria-label="頁面導覽"><button data-jump="market" type="button" aria-current="true">大盤</button><button data-jump="picks" type="button">推薦</button><a class="tapeNav" href="./quotes/">盤中</a></nav>
      <button type="button" data-search class="mh-find" aria-label="搜尋股票">${icon('search')}<span>輸入股票代號或名稱</span></button>
      <button type="button" data-sync title="重新同步" aria-label="重新同步">${icon('sync')}<span>重新同步</span></button>
    </div></header>
    <main class="mh-wrap${now?' mh-two-dates':''}">
      ${warning?`<p class="mh-quote-warning" role="status">${esc(warning)}</p>`:''}
      ${now?latestCard(data,now):`<div class="mh-status"><span>${icon('clock')}${date(data.date,true)} 收盤</span>
        <b class="${f.live?'mh-down':''}">${f.live?icon('check'):''}${esc(f.status)}</b>
        <span hidden class="mh-source">${f.complete?`上市櫃 ${fmt(data.list.length,0)} 檔`:''}</span>
      </div>`}
      <div class="deviceSummary"><span><b>${data.localScan?'本機已掃描 '+fmt(data.localScan.count,0)+' 檔':'上次分析'}</b><small>${date(data.date)} · ${data.localScan?'入選 '+data.picks.length+' 檔':'上次電腦存檔'}</small></span><button id="runMarket" type="button">${icon('sync')}全市場掃描</button></div><div class="mh-grid indexStack"><div class="mh-left">${market(data.market,now)}</div>${recommendations(data,quotes,f,now)}</div>
      <footer><span>M8.29.3 · 裝置端運算</span><button type="button" data-forget>${icon('link')}解除配對</button></footer>
    </main>
    ${searchDialog()}
    <p class="mh-error" role="alert" hidden></p>`
    document.getElementById('access').hidden=true
    document.getElementById('stockPage').hidden=true
    el.hidden=false
    const info=$('.deviceSummary')
    const grid=$('.mh-grid')
    const picks=$('#mh-picks'),details=document.createElement('details')
    details.className='marketArchive'
    details.innerHTML='<summary>'+date(data.date)+' 盤後分析與隔日情境</summary>'
    for(const selector of ['.mh-status','#mh-latest','.mh-scenario']){
      const node=$(selector);if(node)details.append(node)
    }
    if(info&&grid)grid.after(info,details)
    const warn=$('.mh-quote-warning')
    if(warn&&picks)picks.before(warn)
    const prior=data.market.next===today()?data.market.c:data.market.d===today()?data.market.previous:null
    window.M8Live?.mount($('#liveHome'),{s:'IX0001',kind:'home',prior,priorDay:today()})
    const head=$('#mh-market .mh-heading')
    if(head){const c=document.createElement('a');c.className='followLink';c.href='./quotes/';c.textContent='看盤 ›';head.append(c)}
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
    sync.onclick=()=>run(sync,()=>window.refreshM8());$('#runMarket').onclick=()=>run($('#runMarket'),async()=>{await window.refreshM8();if(!document.querySelector('.mh-quote-warning')&&!document.querySelector('#home').hidden)document.querySelector('[data-jump=picks]')?.click()})
    forget.onclick=()=>run(forget,()=>window.forgetM8())
    const closeSearch=setupSearch(data,(s,b)=>run(b,()=>window.openStock(s,data.date)),now)
    const closeChart=setupChart(data.market)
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
        markActive($('#mh-picks').getBoundingClientRect().top<=innerHeight*.40?'picks':'market')
    }
    window.addEventListener('scroll',onScroll,{passive:true})
    cleanup=()=>{
      clearTimeout(timer)
      closeChart()
      closeSearch()
      window.removeEventListener('scroll',onScroll)
    }
  }
})();
