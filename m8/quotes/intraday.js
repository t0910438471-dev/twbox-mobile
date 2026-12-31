;(function () {
  'use strict'

  const positive = n => Number.isFinite(n) && n > 0

  // 富果 candles 使用起始分鐘。一般格 09:00～09:04 的收棒時標為 09:05。
  // 一分鐘缺報、重複或價量矛盾均不補值。只有收盤價的資料仍可比較量與漲跌。
  function combine(rows, minute) {
    let high = -Infinity, low = Infinity, volume = 0, full = true
    for (const row of rows) {
      if (!row || !positive(row.close) || !Number.isFinite(row.volume) ||
          row.volume < 0 || (row.volume === 0 && !row.isIndex)) return null
      const {open, close, high: h, low: l} = row
      if (open != null && !positive(open)) return null
      if (h != null && (!positive(h) || h < Math.max(open ?? close, close))) return null
      if (l != null && (!positive(l) || l > Math.min(open ?? close, close))) return null
      if (h == null || l == null) full = false
      else { high = Math.max(high, h); low = Math.min(low, l) }
      volume += row.volume
    }
    if (!Number.isFinite(volume)) return null
    return {minute, open: rows[0].open ?? null, high: full ? high : null,
      low: full ? low : null, close: rows[rows.length - 1].close, volume}
  }

  // 單峰谷左右各兩根嚴格退離。連續平台左二可等，左一及右二須嚴格退離。
  // 只在右二收棒後確認，形成時間取平台最後一根。
  function pivot(bars, key, sign) {
    const j = bars.length - 3
    if (j < 2) return null
    const value = i => sign * bars[i][key]
    const p = value(j)
    if (value(j + 1) >= p || value(j + 2) >= p) return null
    let i = j
    while (i > 0 && value(i - 1) === p) --i
    if (i < 2 || value(i - 1) >= p || (i === j ? value(i - 2) >= p : value(i - 2) > p)) return null
    return bars[j]
  }

  // 呼叫端只傳同一標的、同一台北交易日的分鐘資料。切日或切股時清空來源。
  window.m8Intra = function (rows, nowMinute, closed) {
    const out = {high: null, low: null, highOn: null, lowOn: null,
      highConfirm: null, lowConfirm: null, marks: [], count: 0, last: null,
      ratio: null, move: null, coverage: false}
    if (!Array.isArray(rows) || !Number.isInteger(nowMinute) || nowMinute < 545 || nowMinute >= 1440) return out

    const minutes = new Map()
    const final = nowMinute >= 810 && closed === true
    for (const r of rows) {
      const m = r?.minute
      if (!Number.isInteger(m) || m < 540 || m > 810 || (m === 810 ? !final : m >= nowMinute)) continue
      minutes.set(m, minutes.has(m) ? null : r)
    }

    const prices = [], history = []
    let used = false, breakout = null
    const until = Math.min(nowMinute, 810)
    for (let t = 545; t <= until; t += 5) {
      // 整股 13:25～13:29 集合競價沒有成交，13:30 撮合才完成第 54 格。
      const slot = []
      if (t !== 810 || minutes.get(810)?.isIndex) {
        for (let m = t - 5; m < t; ++m) slot.push(minutes.get(m))
      }
      if (t === 810) slot.push(minutes.get(810))
      const bar = combine(slot, t)
      if (!bar) history.length = 0
      else {
        out.last = bar
        ++out.count
        history.push(bar)
      }
      if (!bar || bar.high == null || bar.low == null) {
        prices.length = 0
        used = false
        breakout = out.high = out.low = out.highOn = out.lowOn = out.highConfirm = out.lowConfirm = null
        continue
      }
      const prev = prices[prices.length - 1]
      prices.push(bar)
      const h = pivot(prices, 'high', 1), l = pivot(prices, 'low', -1)
      if (h) {
        out.high = h.high
        out.highOn = h.minute
        out.highConfirm = t
        used = false
      }
      if (l) {
        out.low = l.low
        out.lowOn = l.minute
        out.lowConfirm = t
      }
      const {high, low} = out
      const price = bar.close
      // A 防守採最新確認低點，可上移也可下移。回箱看原突破線，與破低同棒時優先標破低。
      if (low != null && prev.close >= low && price < low) {
        out.marks.push({minute: t, price, kind: 'down', line: low})
        breakout = null
      } else if (!used && high != null && prev.close <= high && price > high) {
        used = true
        if (low != null && high > low) {
          out.marks.push({minute: t, price, kind: 'up', line: high})
          breakout = high
        }
      } else if (breakout != null && price < breakout) {
        out.marks.push({minute: t, price, kind: 'back', line: breakout})
        breakout = null
      }
    }
    out.coverage = prices.length >= 5
    const n = history.length
    if (n >= 2) out.move = 100 * (out.last.close / history[n - 2].close - 1)
    if (n >= 6) {
      const avg = history.slice(-6, -1).reduce((s, k) => s + k.volume, 0) / 5
      if (avg > 0) out.ratio = out.last.volume / avg
    }
    return out
  }
})()
