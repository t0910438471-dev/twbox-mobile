;(() => {
  'use strict'

  const WS = 'wss://api.fugle.tw/marketdata/v1.0/stock/streaming'
  const REST = 'https://api.fugle.tw/marketdata/v1.0/stock/intraday/candles/'
  const date = ms => new Date(ms + 28800000).toISOString().slice(0, 10)
  const minute = ms => Math.floor((ms + 28800000) / 60000) % 1440
  const valid = s => typeof s === 'string' && /^(?:\d{4,6}[A-Z]?|IX0001|IX0043)$/.test(s)
  const price = n => Number.isFinite(n) && n > 0
  const trading = day => {
    const d = Number(day.replaceAll('-', ''))
    return (window.M8Insight?.sessionOpen?.(d) ?? window.M8Track?.isSession?.(d)) === true
  }
  const stamp = d => d?.lastUpdated || d?.closeTime || d?.lastTrade?.time || d?.total?.time || 0
  const idOK = id => (typeof id === 'string' && id.length > 0) || Number.isSafeInteger(id)

  // 行情只在這條連線的記憶體中存在。收棒與盤中提示由既有 m8Intra / M8Insight 判讀。
  function make({onAuth = () => {}, onFail = () => {}, onUpdate = () => {}} = {}) {
    let symbol = 'IX0001', secret = '', ws = null, auth = false
    let session = date(Date.now()), opened = 0, heard = 0, lastSent = 0
    let tick, paint, errorTimer, restTimer, abortTimer, pending
    let tried = false, lastRequest = -Infinity
    const wanted = new Map(), channels = new Map(), bars = new Map(), quotes = new Map()

    function resetSeries() {
      clearTimeout(restTimer)
      clearTimeout(abortTimer)
      restTimer = null
      pending?.abort()
      pending = null
      tried = false
      bars.clear()
    }
    function roll() {
      const today = date(Date.now())
      if (session === today) return false
      session = today
      resetSeries()
      quotes.clear()
      for (const v of channels.values()) v.early.length = 0
      return true
    }
    function publish() {
      paint = null
      if (!auth) return
      roll()
      lastSent = Date.now()
      onUpdate({symbol, session, a: quotes.get(symbol) || {}, quotes: new Map(quotes),
        rows: [...bars.values()].sort((x, y) => x.minute - y.minute)})
    }
    function queue() {
      if (auth && paint == null) paint = setTimeout(publish, 100)
    }
    function close() {
      const old = ws
      auth = false
      ws = null
      secret = ''
      clearInterval(tick)
      clearTimeout(paint)
      clearTimeout(errorTimer)
      paint = errorTimer = null
      resetSeries()
      quotes.clear()
      channels.clear()
      if (old) {
        old.onopen = old.onmessage = old.onerror = old.onclose = null
        try { old.close() } catch {}
      }
    }
    function fail(code) {
      close()
      onFail(code)
    }

    // 指數可只有收盤與成交金額。成交金額缺收盤的分鐘不補造點位。
    function candles(d, fillOnly) {
      if (!symbol || d?.symbol !== symbol || (d.timeframe != null && String(d.timeframe) !== '1')) return
      if (!trading(session) || (Array.isArray(d.data) && d.date && d.date !== session)) return
      const isIndex = symbol.startsWith('IX')
      for (const k of Array.isArray(d.data) ? d.data : [d]) {
        if (!k || k.isTrial || k.isDelayedOpen || k.isDelayedClose || (k.symbol && k.symbol !== symbol)) continue
        if (typeof k.date !== 'string' || !/(Z|[+-]\d\d:\d\d)$/.test(k.date)) continue
        const ms = Date.parse(k.date)
        if (!price(ms) || ms > Date.now() || date(ms) !== session) continue
        const m = minute(ms)
        if (m < 540 || m > 810 || (!isIndex && m >= 805 && m < 810)) continue
        const {open, high, low, close, volume} = k
        if (!price(close) || !Number.isFinite(volume) || volume < 0 || (!isIndex && volume === 0)) continue
        if (open != null && !price(open)) continue
        if (high != null && (!price(high) || high < Math.max(open ?? close, close))) continue
        if (low != null && (!price(low) || low > Math.min(open ?? close, close))) continue
        const old = bars.get(m)
        if (old && (fillOnly || volume < old.volume)) continue
        bars.set(m, {minute: m, open, high, low, close, volume, isIndex})
      }
    }

    function aggregate(d, snapshot) {
      const now = Date.now(), t = stamp(d)
      if (t && (!Number.isSafeInteger(t) || t < 1e15 || Math.floor(t / 1000) > now)) return
      if (!t && (price(d.closePrice) || price(d.lastPrice) || price(d.lastTrade?.price))) return
      const day = t ? date(t / 1000) : d.date
      if (day !== session || (d.date && d.date !== day) || !trading(day)) return
      for (const time of [d.closeTime, d.lastTrade?.time]) {
        if (time && (!Number.isSafeInteger(time) || time < 1e15 || Math.floor(time / 1000) > now || date(time / 1000) !== day)) return
      }
      const prev = quotes.get(d.symbol)
      if (prev) {
        if (t < stamp(prev) || (t === stamp(prev) && (snapshot || d.serial < prev.serial))) return
        // 委託簿可能比成交先更新，不能用試撮價、總表更新時間或舊快照取代最新成交。
        const status = window.M8Insight?.status
        const old = status?.(prev, now), latest = status?.(d, now)
        if (old?.ready && (!latest.ready || latest.tradeMicros < old.tradeMicros ||
            (latest.tradeMicros === old.tradeMicros && (snapshot || d.serial < prev.serial)))) {
          if (snapshot) return
          d = {...d, closePrice: old.price, closeTime: old.tradeMicros, lastTrade: prev.lastTrade,
            total: prev.total, referencePrice: prev.referencePrice, previousClose: prev.previousClose}
        }
      }
      quotes.set(d.symbol, d)
    }

    // 快照不保證送達，也可能只有最新一根。等快照後仍缺已過的分鐘才補查一次。
    function gaps() {
      const end = Math.min(811, minute(Date.now()))
      for (let m = 540; m < end; ++m) {
        if (!symbol.startsWith('IX') && m >= 805 && m < 810) continue
        if (!bars.has(m)) return true
      }
      return false
    }
    function schedule() {
      const sub = channels.get('candles/' + symbol)
      if (!auth || !symbol || !sub || sub.id == null || sub.leaving || tried || restTimer != null ||
          !trading(session) || minute(Date.now()) < 541 || typeof fetch !== 'function' ||
          typeof AbortController !== 'function') return
      restTimer = setTimeout(async () => {
        restTimer = null
        if (roll() || !auth || sub.leaving || sub.symbol !== symbol || !trading(session)) return
        tried = true
        if (!gaps()) return
        const controller = pending = new AbortController()
        lastRequest = Date.now()
        abortTimer = setTimeout(() => controller.abort(), 8500)
        try {
          const response = await fetch(REST + sub.symbol, {
            method: 'GET', mode: 'cors', credentials: 'omit', redirect: 'error', cache: 'no-store',
            referrerPolicy: 'no-referrer', signal: controller.signal, headers: {'X-API-KEY': secret}
          })
          if (!response.ok || response.redirected || pending !== controller) return
          const body = await response.json()
          if (pending !== controller || controller.signal.aborted || roll() || !Array.isArray(body?.data)) return
          candles(body, true)
          queue()
        } catch {
          // 補查失敗時保留即時資料與缺格，避免誤判為完整行情。
        } finally {
          if (pending === controller) {
            clearTimeout(abortTimer)
            pending = null
          }
        }
      }, Math.max(1500, lastRequest + 2500 - Date.now()))
    }

    function send(event, data) {
      try { ws.send(JSON.stringify({event, data})) }
      catch { fail('offline'); return false }
      return true
    }
    function sync() {
      if (!auth) return
      // 訂閱額度以頻道計。退訂確認前不搶先加訂，包含剛送出仍在等 id 的標的。
      let waiting = false
      for (const [key, v] of channels) {
        if (wanted.has(key) && !v.leaving) continue
        waiting = true
        if (v.id != null && !v.leaving) {
          v.leaving = true
          v.since = Date.now()
          if (!send('unsubscribe', {id: v.id})) return
        }
      }
      if (waiting) return
      for (const [key, data] of wanted) {
        if (channels.has(key)) continue
        channels.set(key, {...data, since: Date.now(), early: []})
        if (!send('subscribe', data)) return
      }
      schedule()
    }
    function select(next = 'IX0001', others = []) {
      if (next !== null && !valid(next)) return fail('format')
      roll()
      if (next !== symbol) resetSeries()
      symbol = next
      wanted.clear()
      const add = (channel, code) => {
        if (valid(code) && wanted.size < 5) wanted.set(channel + '/' + code, {channel, symbol: code})
      }
      if (symbol) {
        add('aggregates', symbol)
        add('candles', symbol)
      }
      if (Array.isArray(others)) for (const code of others) add('aggregates', code)
      for (const code of quotes.keys()) if (!wanted.has('aggregates/' + code)) quotes.delete(code)
      sync()
      queue()
    }
    function packet(m) {
      const d = m.data
      if (!valid(d?.symbol)) return
      const key = m.channel + '/' + d.symbol
      const sub = channels.get(key)
      if (!sub || sub.leaving || !wanted.has(key) || !idOK(m.id)) return
      if (sub.id == null) {
        // data 可早於 subscribed，先留在本次請求內，等確認 id 再使用。
        if (sub.early.length === 256) sub.early.shift()
        sub.early.push(m)
        return
      }
      if (sub.id !== m.id) return
      if (m.channel === 'aggregates') aggregate(d, m.event === 'snapshot')
      if (m.channel === 'candles') candles(d, m.event === 'snapshot')
      queue()
    }
    function receive(m) {
      if (!m || typeof m.event !== 'string') return fail('format')
      if (m.event === 'error') {
        const code = Number(m.code ?? m.data?.code)
        if (code === 1001 || (code === 1003 && /maximum number of connections/i.test(m.data?.message))) return fail('limit')
        if (code === 1000 || code === 1002) return fail('auth')
        if (code === 1004) return fail('timeout')
        return fail(code === 1003 ? 'format' : 'offline')
      }
      if (m.event === 'authenticated' && !auth) {
        auth = true
        onAuth()
        sync()
        queue()
        return
      }
      if (!auth) return
      if (m.event === 'subscribed' || m.event === 'unsubscribed') {
        for (const ack of Array.isArray(m.data) ? m.data : [m.data]) {
          if (!idOK(ack?.id)) return fail('format')
          if (m.event === 'unsubscribed') {
            for (const [key, v] of channels) if (v.leaving && v.id === ack.id) channels.delete(key)
            continue
          }
          const v = channels.get(ack.channel + '/' + ack.symbol)
          if (!v || v.leaving || v.id != null) continue
          v.id = ack.id
          for (const saved of v.early.splice(0)) packet(saved)
        }
        sync()
      } else if (m.event === 'snapshot' || m.event === 'data') packet(m)
    }
    function connect(value) {
      if (ws) return
      if (typeof value !== 'string' || !value.trim() || /[\r\n]/.test(value)) return fail('auth')
      secret = value.trim()
      session = date(Date.now())
      opened = heard = Date.now()
      let socket
      try { socket = ws = new WebSocket(WS) } catch { return fail('offline') }
      socket.onopen = () => { if (ws === socket) send('auth', {apikey: secret}) }
      socket.onclose = e => {
        if (ws === socket) fail(e.code === 1013 ? 'limit' : /auth/i.test(e.reason || '') ? 'auth' : 'offline')
      }
      socket.onerror = () => {
        if (ws === socket && errorTimer == null) errorTimer = setTimeout(() => {
          if (ws === socket) fail('offline')
        }, 500)
      }
      socket.onmessage = e => {
        if (ws !== socket) return
        heard = Date.now()
        if (roll()) queue()
        let m
        try { m = JSON.parse(e.data) } catch { return fail('format') }
        receive(m)
      }
      tick = setInterval(() => {
        if (ws !== socket) return
        const now = Date.now()
        if ((!auth && now - opened >= 15000) || now - heard >= 68000) return fail('timeout')
        for (const v of channels.values()) {
          if ((v.id == null || v.leaving) && now - v.since >= 18000) return fail('timeout')
        }
        if (roll() || now - lastSent >= 4000) queue()
        schedule()
      }, 1000)
    }
    select()
    return Object.freeze({connect, select, close})
  }
  window.M8Feed = Object.freeze({make})
})()
