(() => {
  'use strict';
  const origin = 'https://t0910438471-dev.github.io';
  const root = '/twbox-mobile/m8/';
  const paths = new Set([root, root + 'index.html', root + 'quotes/', root + 'quotes/index.html']);
  const dbName = 'twbox-mobile-m8-vault-v1', storeName = 'device', slot = 'active';
  const failure = () => new Error('此裝置無法完成本機安全儲存。');
  const requireOK = ok => { if (!ok) throw failure(); };
  function allowed() {
    requireOK(window.top === window && window.isSecureContext && location.origin === origin &&
      paths.has(location.pathname) && window.indexedDB);
  }
  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(dbName, 1);
      let expired = false;
      function fail() { expired = true; clearTimeout(timer); reject(failure()); }
      const timer = setTimeout(fail, 8000);
      req.onblocked = req.onerror = fail;
      req.onupgradeneeded = () => {
        if (expired) req.transaction.abort();
        else req.result.createObjectStore(storeName);
      };
      req.onsuccess = () => {
        clearTimeout(timer);
        const db = req.result;
        if (expired) return db.close();
        db.onversionchange = () => db.close();
        resolve(db);
      };
    });
  }

  const algo = iv => ({
    name: 'AES-GCM', iv, tagLength: 128,
    additionalData: new TextEncoder().encode(origin + root + 'vault-v1')
  });
  async function seal(raw) {
    requireOK(typeof raw === 'string' && raw.trim().length);
    const key = await crypto.subtle.generateKey(
      {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']
    );
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const input = new TextEncoder().encode(raw);
    try {
      const ct = await crypto.subtle.encrypt(algo(iv), key, input);
      return {v: 1, key, iv, ct};
    } finally { input.fill(0); }
  }
  async function unseal(record) {
    requireOK(record && record.v === 1);
    const {key, iv, ct} = record;
    requireOK(key instanceof CryptoKey && key.extractable === false && key.type === 'secret' &&
      key.algorithm.name === 'AES-GCM' && key.algorithm.length === 256 &&
      iv instanceof Uint8Array && iv.byteLength === 12 && ct instanceof ArrayBuffer && ct.byteLength > 16);
    const bytes = new Uint8Array(await crypto.subtle.decrypt(algo(iv), key, ct));
    try {
      const value = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes);
      requireOK(value.trim().length);
      return value;
    } finally { bytes.fill(0); }
  }

  // 寫入、讀回與驗證同屬一筆交易。驗證失敗即中止，保留先前完整記錄。
  function transact(db, op, record, raw) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, op === 'read' ? 'readonly' : 'readwrite');
      let verified = false, result, done = false;
      const abort = () => { try { tx.abort(); } catch {} };
      const timer = setTimeout(abort, 8000);
      function finish(ok) {
        done = true;
        clearTimeout(timer);
        if (ok) resolve(result); else reject(failure());
      }
      tx.oncomplete = () => finish(verified);
      tx.onabort = () => finish(false);
      try {
        const store = tx.objectStore(storeName);
        if (op === 'clear') store.clear();
        if (op === 'save') store.put(record, slot);
        const read = store.get(slot);
        read.onsuccess = () => {
          try {
            allowed();
            const saved = read.result;
            if (op === 'read') { result = saved; verified = true; return; }
            if (op === 'clear') { requireOK(saved === undefined); result = verified = true; return; }
            // 非同步解密期間排入只讀請求，避免瀏覽器在解密完成前自動提交。
            let checked = false;
            unseal(saved).then(value => {
              verified = value === raw;
              checked = true;
            }, () => { checked = true; });
            function check() {
              if (done) return;
              try {
                if (!checked) { store.count(slot).onsuccess = check; return; }
                allowed();
                if (!verified) abort(); else result = true;
              } catch { abort(); }
            }
            check();
          } catch { abort(); }
        };
      } catch { abort(); }
    });
  }
  async function run(op, raw) {
    let db;
    try {
      allowed();
      if (op !== 'clear') requireOK(window.crypto?.subtle && window.CryptoKey && window.TextEncoder && window.TextDecoder);
      const record = op === 'save' ? await seal(raw) : undefined;
      allowed();
      db = await open();
      allowed();
      const result = await transact(db, op, record, raw);
      db.close(); db = null;
      const value = op === 'read' ? (result === undefined ? null : await unseal(result)) : result;
      allowed();
      return value;
    } catch { throw failure(); }
    finally { db?.close(); }
  }
  // 同一分頁依呼叫順序處理，避免先前尚未完成的加密晚於解除操作寫回。
  let pending = Promise.resolve();
  function enqueue(op, raw) {
    try { allowed(); } catch { return Promise.reject(failure()); }
    const request = pending.then(() => run(op, raw));
    pending = request.then(() => {}, () => {});
    return request;
  }
  window.M8Vault = Object.freeze({
    read: () => enqueue('read'),
    save: raw => enqueue('save', raw),
    clear: () => enqueue('clear')
  });
})();
