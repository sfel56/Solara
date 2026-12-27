/* Solara 洛雪（LX Music）音源适配层
 * 音源脚本运行在 sandbox="allow-scripts" 的隐藏 iframe 中（无 allow-same-origin，
 * 拿不到本站 localStorage/cookie/DOM），通过 postMessage 与宿主通信。
 * 只负责按洛雪规范取播放链接（musicUrl），不负责搜索。
 */
(function () {
  'use strict';

  var STORAGE_KEY = 'solaraLxSource';
  var PLATFORM_MAP = {
    netease: 'wy', wy: 'wy',
    kuwo: 'kw', kw: 'kw',
    qq: 'tx', tencent: 'tx', tx: 'tx',
    kugou: 'kg', kg: 'kg',
    migu: 'mg', mg: 'mg'
    // joox / bilibili 无对应洛雪平台，返回 null 走原 API
  };
  var QUALITY_MAP = { '128': '128k', '192': '192k', '320': '320k', '999': 'flac' };
  var QUALITY_ORDER = ['128k', '192k', '320k', 'flac', 'flac24bit'];

  function cfg() {
    return (window.SOLARA_CONFIG && window.SOLARA_CONFIG.lx) || {};
  }

  var state = {
    iframe: null,
    scriptText: '',
    scriptName: '',
    scriptUrl: '',
    info: null,          // currentScriptInfo 解析结果
    inited: null,        // inited 事件声明的 { sources: {...} }
    readyPromise: null,
    pending: {},         // id -> {resolve, reject, timer}
    seq: 0,
    toggle: true         // 用户开关（持久化在 localStorage 记录里）
  };

  function mapPlatform(source) {
    return PLATFORM_MAP[String(source || '').toLowerCase()] || null;
  }

  function mapQuality(quality) {
    return QUALITY_MAP[String(quality)] || '320k';
  }

  // 按 inited 声明的 qualitys 降级到最接近的已声明音质
  function downgradeQuality(want, declared) {
    if (!declared || !declared.length) return want;
    if (declared.indexOf(want) !== -1) return want;
    var wantIdx = QUALITY_ORDER.indexOf(want);
    var best = null;
    var bestDist = Infinity;
    declared.forEach(function (q) {
      var idx = QUALITY_ORDER.indexOf(q);
      if (idx === -1) return;
      var dist = Math.abs(idx - wantIdx) + (idx > wantIdx ? 0.5 : 0); // 同等距离优先更低音质
      if (dist < bestDist) { bestDist = dist; best = q; }
    });
    return best || want;
  }

  function buildMusicInfo(song, platform) {
    var artist = Array.isArray(song.artist) ? song.artist.join('、') : (song.artist || song.singer || '');
    var info = {};
    Object.keys(song).forEach(function (k) { info[k] = song[k]; }); // 原字段透传
    info.id = song.id;
    info.songmid = song.songmid || song.id;
    info.songId = song.songId || song.id;
    info.hash = song.hash || song.id;
    info.name = song.name || '';
    info.singer = artist;
    info.albumName = song.album || song.albumName || '';
    info.source = platform;
    return info;
  }

  function parseScriptInfo(text) {
    var info = { name: '', description: '', version: '', author: '', homepage: '' };
    var head = String(text || '').slice(0, 4000);
    ['name', 'description', 'version', 'author', 'homepage'].forEach(function (key) {
      var m = head.match(new RegExp('@' + key + '\\s+([^\\r\\n*]+)'));
      if (m) info[key] = m[1].trim();
    });
    return info;
  }

  /* ---------- 沙箱内 shim（以字符串注入 iframe） ---------- */
  function shimMain() {
    var handlers = {};
    var EVENT_NAMES = { request: 'request', inited: 'inited', updateAlert: 'updateAlert' };

    function toBytes(input, encoding) {
      if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
      if (input instanceof ArrayBuffer) return new Uint8Array(input);
      var str = String(input == null ? '' : input);
      if (encoding === 'base64') {
        var bin = atob(str);
        var out = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
      }
      if (encoding === 'hex') {
        var hex = str.replace(/[^0-9a-fA-F]/g, '');
        var arr = new Uint8Array(hex.length / 2);
        for (var j = 0; j < arr.length; j++) arr[j] = parseInt(hex.substr(j * 2, 2), 16);
        return arr;
      }
      return new TextEncoder().encode(str);
    }
    function bytesToString(buf, encoding) {
      var bytes = toBytes(buf);
      if (encoding === 'base64') {
        var bin = '';
        bytes.forEach(function (b) { bin += String.fromCharCode(b); });
        return btoa(bin);
      }
      if (encoding === 'hex') {
        return Array.prototype.map.call(bytes, function (b) {
          return ('0' + b.toString(16)).slice(-2);
        }).join('');
      }
      return new TextDecoder().decode(bytes);
    }
    function streamTransform(stream, bytes) {
      return new Response(new Blob([bytes]).stream().pipeThrough(stream))
        .arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
    }

    var lx = {
      EVENT_NAMES: EVENT_NAMES,
      currentScriptInfo: window.__LX_SCRIPT_INFO__ || {},
      on: function (event, handler) { handlers[event] = handler; },
      send: function (event, data) {
        parent.postMessage({ type: 'lx-send', event: event, data: data }, '*');
      },
      request: function (url, options, callback) {
        if (typeof options === 'function') { callback = options; options = {}; }
        options = options || {};
        var init = { method: (options.method || 'get').toUpperCase(), headers: options.headers || {} };
        if (options.body != null && init.method !== 'GET' && init.method !== 'HEAD') {
          if (typeof options.body === 'string') {
            init.body = options.body;
          } else if (options.form) {
            init.body = new URLSearchParams(options.body).toString();
            init.headers['Content-Type'] = init.headers['Content-Type'] || 'application/x-www-form-urlencoded';
          } else {
            init.body = JSON.stringify(options.body);
            init.headers['Content-Type'] = init.headers['Content-Type'] || 'application/json';
          }
        }
        fetch(url, init).then(function (resp) {
          var headers = {};
          resp.headers.forEach(function (v, k) { headers[k] = v; });
          return resp.text().then(function (text) {
            var body = text;
            try { body = JSON.parse(text); } catch (e) { /* 非 JSON 保持文本 */ }
            callback(null, { statusCode: resp.status, headers: headers, body: body }, body);
          });
        }).catch(function (err) { callback(err); });
      },
      utils: {
        buffer: {
          from: function (input, encoding) { return toBytes(input, encoding); },
          bufToString: function (buf, encoding) { return bytesToString(buf, encoding); }
        },
        // 注：crypto 仅提供占位（md5/aes 未实现，依赖它们的音源会报错并回退原 API）
        crypto: {},
        zlib: {
          inflate: function (buf) {
            if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('zlib unsupported'));
            return streamTransform(new DecompressionStream('deflate'), toBytes(buf));
          },
          deflate: function (buf) {
            if (typeof CompressionStream === 'undefined') return Promise.reject(new Error('zlib unsupported'));
            return streamTransform(new CompressionStream('deflate'), toBytes(buf));
          }
        }
      }
    };
    globalThis.lx = lx;

    window.addEventListener('message', function (e) {
      var msg = e.data || {};
      if (msg.type !== 'lx-call') return;
      var handler = handlers[EVENT_NAMES.request];
      function reply(ok, value) {
        parent.postMessage({ type: 'lx-result', id: msg.id, ok: ok, value: value }, '*');
      }
      if (!handler) { reply(false, '音源未注册 request 处理器'); return; }
      try {
        var result = handler({
          source: msg.source,
          action: msg.action,
          info: { type: msg.quality, musicInfo: msg.musicInfo }
        });
        Promise.resolve(result).then(function (value) {
          if (value && typeof value === 'object') value = value.url || value.data || '';
          reply(true, value || '');
        }).catch(function (err) {
          reply(false, String((err && err.message) || err));
        });
      } catch (err) {
        reply(false, String((err && err.message) || err));
      }
    });
  }

  function buildShimHtml(scriptText, info) {
    var safeScript = String(scriptText).replace(/<\/script/gi, '<\\/script');
    return '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>' +
      '<script>window.__LX_SCRIPT_INFO__ = ' + JSON.stringify(info) + ';<\/script>' +
      '<script>(' + shimMain.toString() + ')();<\/script>' +
      '<script>' + safeScript + '\n;<\/script>' +
      '</body></html>';
  }

  /* ---------- 宿主侧 ---------- */
  function persist() {
    try {
      if (!state.scriptText) {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          text: state.scriptText,
          name: state.scriptName,
          url: state.scriptUrl,
          toggle: state.toggle
        }));
      }
    } catch (e) { /* 存储满等情况忽略 */ }
  }

  function teardown() {
    if (state.iframe && state.iframe.parentNode) state.iframe.parentNode.removeChild(state.iframe);
    state.iframe = null;
    state.inited = null;
    state.readyPromise = null;
    Object.keys(state.pending).forEach(function (id) {
      clearTimeout(state.pending[id].timer);
      state.pending[id].reject(new Error('音源已卸载'));
    });
    state.pending = {};
  }

  function loadScript(text, name, url) {
    teardown();
    state.scriptText = text;
    state.scriptName = name || '';
    state.scriptUrl = url || '';
    state.info = parseScriptInfo(text);
    if (!state.info.name && name) state.info.name = name;

    var iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.style.display = 'none';
    iframe.srcdoc = buildShimHtml(text, state.info);
    document.body.appendChild(iframe);
    state.iframe = iframe;

    state.readyPromise = new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        reject(new Error('音源初始化超时（8 秒未收到 inited）'));
      }, 8000);
      state._readyResolve = function () { clearTimeout(timer); resolve(state.inited); };
      state._readyReject = function (err) { clearTimeout(timer); reject(err); };
    });
    // 避免未处理 rejection 刷控制台；调用方仍可 await readyPromise 拿到错误
    state.readyPromise.catch(function () {});
    return state.readyPromise;
  }

  window.addEventListener('message', function (e) {
    if (!state.iframe || e.source !== state.iframe.contentWindow) return;
    var msg = e.data || {};
    if (msg.type === 'lx-send') {
      if (msg.event === 'inited') {
        state.inited = msg.data || {};
        if (state._readyResolve) state._readyResolve();
        refreshStatus();
      } else if (msg.event === 'updateAlert') {
        console.info('[SolaraLx] 音源更新提示:', msg.data);
      }
    } else if (msg.type === 'lx-result') {
      var pending = state.pending[msg.id];
      if (!pending) return;
      delete state.pending[msg.id];
      clearTimeout(pending.timer);
      if (msg.ok) pending.resolve(msg.value);
      else pending.reject(new Error(msg.value || '音源请求失败'));
    }
  });

  function isEnabled() {
    return cfg().enabled !== false && state.toggle && !!state.scriptText;
  }

  function getMusicUrl(song, quality) {
    if (!isEnabled() || !song) return Promise.resolve(null);
    var platform = mapPlatform(song.source || 'netease');
    if (!platform) return Promise.resolve(null);
    var wantQuality = mapQuality(quality);

    return Promise.resolve(state.readyPromise)
      .then(function () {
        var sources = (state.inited && state.inited.sources) || {};
        var declared = sources[platform];
        if (state.inited && !declared) return null; // 音源未声明该平台
        var finalQuality = downgradeQuality(wantQuality, declared && declared.qualitys);
        return new Promise(function (resolve, reject) {
          var id = ++state.seq;
          var timer = setTimeout(function () {
            delete state.pending[id];
            reject(new Error('洛雪音源取链超时'));
          }, 10000);
          state.pending[id] = { resolve: resolve, reject: reject, timer: timer };
          state.iframe.contentWindow.postMessage({
            type: 'lx-call',
            id: id,
            action: 'musicUrl',
            source: platform,
            quality: finalQuality,
            musicInfo: buildMusicInfo(song, platform)
          }, '*');
        });
      })
      .then(function (url) {
        return (typeof url === 'string' && /^https?:\/\//i.test(url)) ? url : null;
      })
      .catch(function (err) {
        console.warn('[SolaraLx] 取链失败，回退原 API:', err && err.message);
        return null;
      });
  }

  function importFromText(text, name) {
    if (!text || !String(text).trim()) return Promise.reject(new Error('脚本内容为空'));
    state.toggle = true;
    var p = loadScript(String(text), name || '', '');
    persist();
    refreshStatus();
    return p.then(function () { refreshStatus(); return getStatus(); });
  }

  function importFromUrl(url) {
    return fetch(url).then(function (resp) {
      if (!resp.ok) throw new Error('下载音源失败：HTTP ' + resp.status);
      return resp.text();
    }).then(function (text) {
      state.toggle = true;
      var p = loadScript(text, '', url);
      persist();
      refreshStatus();
      return p.then(function () { refreshStatus(); return getStatus(); });
    });
  }

  function clear() {
    teardown();
    state.scriptText = '';
    state.scriptName = '';
    state.scriptUrl = '';
    state.info = null;
    persist();
    refreshStatus();
  }

  function getStatus() {
    var sources = (state.inited && state.inited.sources) || {};
    return {
      enabled: isEnabled(),
      toggle: state.toggle,
      loaded: !!state.scriptText,
      ready: !!state.inited,
      name: (state.info && state.info.name) || state.scriptName || '',
      version: (state.info && state.info.version) || '',
      url: state.scriptUrl,
      platforms: Object.keys(sources),
      preferLx: cfg().preferLx !== false
    };
  }

  /* ---------- UI（自包含样式，不改现有 CSS） ---------- */
  var ui = {};
  function refreshStatus() {
    if (!ui.status) return;
    var s = getStatus();
    if (!s.loaded) {
      ui.status.textContent = '当前未导入洛雪音源，播放走原 API。';
    } else if (!s.ready) {
      ui.status.textContent = '已导入「' + (s.name || '未命名音源') + '」，等待初始化…';
    } else {
      ui.status.textContent = '当前音源：' + (s.name || '未命名') +
        (s.version ? ' v' + s.version : '') +
        '，支持平台：' + (s.platforms.join(' / ') || '未声明') +
        (s.toggle ? '' : '（已停用）');
    }
    if (ui.toggle) ui.toggle.checked = s.toggle;
  }

  function buildUi() {
    if (cfg().enabled === false || ui.button) return;
    var style = document.createElement('style');
    style.textContent =
      '.solara-lx-btn{position:fixed;right:14px;bottom:86px;z-index:9998;padding:8px 14px;border-radius:999px;' +
      'border:1px solid rgba(128,128,128,.4);background:rgba(30,30,34,.85);color:#fff;font-size:13px;cursor:pointer;backdrop-filter:blur(6px)}' +
      '.solara-lx-mask{position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.5);display:none;align-items:center;justify-content:center;padding:16px}' +
      '.solara-lx-mask.open{display:flex}' +
      '.solara-lx-panel{width:100%;max-width:420px;max-height:86vh;overflow:auto;border-radius:14px;padding:18px;' +
      'background:#fff;color:#222;font-size:14px;line-height:1.6;box-shadow:0 12px 40px rgba(0,0,0,.35)}' +
      '.solara-lx-panel h3{margin:0 0 10px;font-size:16px}' +
      '.solara-lx-panel select,.solara-lx-panel input[type=text]{width:100%;box-sizing:border-box;padding:8px;margin:6px 0;' +
      'border:1px solid #ccc;border-radius:8px;background:transparent;color:inherit}' +
      '.solara-lx-row{display:flex;gap:8px;margin:8px 0;flex-wrap:wrap;align-items:center}' +
      '.solara-lx-panel button{padding:7px 14px;border-radius:8px;border:1px solid #bbb;background:transparent;color:inherit;cursor:pointer}' +
      '.solara-lx-panel button.primary{background:#2f7cf6;border-color:#2f7cf6;color:#fff}' +
      '.solara-lx-tip{font-size:12px;opacity:.75}' +
      '@media (prefers-color-scheme:dark){.solara-lx-panel{background:#1e1e22;color:#eee}.solara-lx-panel select,.solara-lx-panel input[type=text]{border-color:#444}}';
    document.head.appendChild(style);

    var btn = document.createElement('button');
    btn.className = 'solara-lx-btn';
    btn.textContent = '音源';
    btn.title = '洛雪音源设置';
    document.body.appendChild(btn);
    ui.button = btn;

    var mask = document.createElement('div');
    mask.className = 'solara-lx-mask';
    var presets = cfg().presets || [];
    var options = presets.map(function (p, i) {
      return '<option value="' + i + '">' + String(p.name).replace(/</g, '&lt;') + '</option>';
    }).join('');
    mask.innerHTML =
      '<div class="solara-lx-panel">' +
      '<h3>洛雪音源</h3>' +
      '<div class="solara-lx-status"></div>' +
      '<div class="solara-lx-row"><label><input type="checkbox" class="solara-lx-toggle"> 启用洛雪音源取链（失败自动回退原 API）</label></div>' +
      '<div>预设一键导入</div>' +
      '<select class="solara-lx-preset">' + options + '</select>' +
      '<div class="solara-lx-row"><button class="primary solara-lx-import-preset">导入所选预设</button></div>' +
      '<div>或粘贴音源直链（.js）</div>' +
      '<input type="text" class="solara-lx-url" placeholder="https://…/latest.js">' +
      '<div class="solara-lx-row"><button class="solara-lx-import-url">从链接导入</button>' +
      '<label>本地文件 <input type="file" class="solara-lx-file" accept=".js,text/javascript"></label></div>' +
      '<div class="solara-lx-row"><button class="solara-lx-clear">清除已导入音源</button>' +
      '<button class="solara-lx-close">关闭</button></div>' +
      '<p class="solara-lx-tip">音源脚本在沙箱中运行，拿不到本站数据；但它会向第三方服务器发请求取播放链接，只导入你信任的音源。' +
      '洛雪音源只负责取播放链接，不负责搜索；哔哩哔哩、JOOX 无对应平台，会自动走原 API。</p>' +
      '</div>';
    document.body.appendChild(mask);
    ui.mask = mask;
    ui.status = mask.querySelector('.solara-lx-status');
    ui.toggle = mask.querySelector('.solara-lx-toggle');

    function busy(promise) {
      ui.status.textContent = '正在导入并初始化音源…';
      promise.then(function () { refreshStatus(); })
        .catch(function (err) {
          ui.status.textContent = '导入失败：' + ((err && err.message) || err) +
            '（直链可能不支持跨域，可下载 .js 后用本地文件导入）';
        });
    }

    btn.addEventListener('click', function () { mask.classList.add('open'); refreshStatus(); });
    mask.addEventListener('click', function (e) { if (e.target === mask) mask.classList.remove('open'); });
    mask.querySelector('.solara-lx-close').addEventListener('click', function () { mask.classList.remove('open'); });
    ui.toggle.addEventListener('change', function () {
      state.toggle = ui.toggle.checked;
      persist();
      refreshStatus();
    });
    mask.querySelector('.solara-lx-import-preset').addEventListener('click', function () {
      var idx = Number(mask.querySelector('.solara-lx-preset').value);
      if (presets[idx]) busy(importFromUrl(presets[idx].url));
    });
    mask.querySelector('.solara-lx-import-url').addEventListener('click', function () {
      var url = mask.querySelector('.solara-lx-url').value.trim();
      if (url) busy(importFromUrl(url));
    });
    mask.querySelector('.solara-lx-file').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () { busy(importFromText(String(reader.result), file.name)); };
      reader.readAsText(file);
    });
    mask.querySelector('.solara-lx-clear').addEventListener('click', function () { clear(); });
    refreshStatus();
  }

  function restore() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      var saved = JSON.parse(raw);
      if (saved && saved.text) {
        state.toggle = saved.toggle !== false;
        loadScript(saved.text, saved.name || '', saved.url || '');
      }
    } catch (e) { /* 忽略损坏的存档 */ }
  }

  function init() {
    buildUi();
    restore();
    refreshStatus();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.SolaraLx = {
    isEnabled: isEnabled,
    getMusicUrl: getMusicUrl,
    importFromUrl: importFromUrl,
    importFromText: importFromText,
    clear: clear,
    getStatus: getStatus,
    // 供本地测试
    _test: {
      mapPlatform: mapPlatform,
      mapQuality: mapQuality,
      downgradeQuality: downgradeQuality,
      buildMusicInfo: buildMusicInfo,
      parseScriptInfo: parseScriptInfo,
      buildShimHtml: buildShimHtml
    }
  };
})();
