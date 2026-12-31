'use strict';
/* MoonStream Directo IA: Muse habla en directo en YouTube y responde al chat.
   La página solo hace OAuth con Google (token temporal en sessionStorage),
   crea la emisión con la etiqueta de contenido generado por IA y reenvía el
   chat al relay de Muse, que genera la escena y la voz y emite por RTMPS.
   La clave de directo viaja de la API de YouTube al relay por WSS y no se
   guarda ni se muestra. Se activa con ?ia=1&relay=wss://...&token=... */
(function () {
  const params = new URLSearchParams(location.search);
  const SS = sessionStorage;
  if (params.get('ia') === '1') {
    if (params.get('relay')) SS.setItem('ia-relay', params.get('relay'));
    if (params.get('token')) SS.setItem('ia-token', params.get('token'));
    SS.setItem('ia-auto', '1');
    history.replaceState(null, '', location.pathname);
  }
  if (SS.getItem('ia-auto') !== '1') return;

  const RELAY = SS.getItem('ia-relay') || '';
  const TOKEN = SS.getItem('ia-token') || '';
  const CHANNEL_ID = 'UCC9NGdDME20nqA5_5O5egfg';
  const TITLE = '🔴 DIRECTO IA 🤖 Hablo con vosotros TODO el rato | Minecraft y MoontopiaSMP';
  const DESCRIPTION = [
    'Directo con Muse, una IA que habla y responde al chat en directo.',
    'Contenido generado por IA.',
    '',
    'Únete a mi Discord: https://discord.gg/N5BPNCdPkS',
    'MoontopiaSMP: MoontopiaSMP.aternos.me:43691',
    'Canal: https://youtube.com/@soyhckrcitoo'
  ].join('\n');

  const panel = document.createElement('div');
  panel.id = 'iaPanel';
  panel.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#12081f;color:#fff;' +
    'font-family:system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;' +
    'justify-content:center;gap:16px;padding:24px;text-align:center';
  panel.innerHTML =
    '<h1 style="margin:0;font-size:34px">🔴 DIRECTO IA</h1>' +
    '<p style="margin:0;max-width:640px">Muse, una IA, habla todo el rato y responde al chat. ' +
    'Etiqueta de contenido generado por IA activada.</p>' +
    '<p id="iaStatus" style="margin:0;font-size:18px">Preparando…</p>' +
    '<p id="iaLink" style="margin:0"></p>' +
    '<div style="display:flex;gap:12px">' +
    '<button id="iaStart" style="font-size:18px;padding:12px 22px;border-radius:12px;border:0;cursor:pointer">Abrir directo IA</button>' +
    '<button id="iaStop" style="font-size:18px;padding:12px 22px;border-radius:12px;border:0;cursor:pointer;display:none">Parar directo</button>' +
    '</div>' +
    '<div id="iaChat" style="width:min(680px,92vw);height:180px;overflow:auto;text-align:left;' +
    'background:rgba(255,255,255,.08);border-radius:12px;padding:12px;font-size:15px"></div>';
  document.body.appendChild(panel);

  const $i = (id) => document.getElementById(id);
  const status = (t) => { $i('iaStatus').textContent = t; };
  const chatLog = (t) => {
    const d = document.createElement('div');
    d.textContent = t;
    $i('iaChat').appendChild(d);
    $i('iaChat').scrollTop = $i('iaChat').scrollHeight;
  };

  let ws = null, broadcastId = SS.getItem('ia-broadcast') || '',
    liveChatId = SS.getItem('ia-livechat') || '', chatTimer = null,
    nextPage = '', seen = new Set(), started = false;

  async function api(url, opts) {
    const token = window.MS.oauthToken('google');
    const r = await fetch(url, Object.assign({}, opts, {
      headers: Object.assign({ Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        (opts && opts.headers) || {})
    }));
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error && j.error.message) || ('Error ' + r.status));
    return j;
  }

  let relayStarted = false, startRetry = null, lastStart = null;
  function onRelayMessage(m) {
    if (m.type === 'starting') { relayStarted = true; status('Muse está preparando la escena y la voz…'); }
    else if (m.type === 'signal') { relayStarted = true; status(m.ok ? 'Señal recibida por YouTube, saliendo en vivo…' : 'Esperando señal…'); }
    else if (m.type === 'say') chatLog('🤖 Muse: ' + m.text);
    else if (m.type === 'error') {
      if (/ya usado/.test(m.message || '') && !relayStarted) {
        send({ type: 'resume', token: TOKEN, broadcastId, liveChatId });
      } else if (!relayStarted) status('Error del relay: ' + (m.message || ''));
    }
    else if (m.type === 'stopped') status('Directo parado.');
  }
  function sendStart(dest) {
    lastStart = { type: 'start', token: TOKEN, broadcastId, liveChatId,
      destinations: [{ name: 'YouTube', url: dest }] };
    send(lastStart);
    if (startRetry) clearInterval(startRetry);
    startRetry = setInterval(() => {
      if (relayStarted) { clearInterval(startRetry); return; }
      send(lastStart);
    }, 20000);
  }

  /* Transporte MQTT cifrado: la página y el relay de Muse se hablan por
     el broker público de Mosquitto con AES-256-GCM (clave derivada del
     token, temas derivados de su hash). La clave de directo nunca viaja
     en claro. RELAY === 'mqtt' activa este modo. */
  let busKey = null, busIn = '', busOut = '', busClient = null, sendChain = Promise.resolve();
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const esNtfy = /^https:\/\//.test(RELAY || '') || RELAY === 'pubnub' ||
    /^webhook:/.test(RELAY || '');
  async function busInit() {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(TOKEN));
    const hex = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (esNtfy) {
      busIn = 'directo-ia-' + hex.slice(0, 32) + '-in';
      busOut = 'directo-ia-' + hex.slice(0, 32) + '-out';
    } else {
      busIn = 'directo-ia/' + hex.slice(0, 32) + '/in';
      busOut = 'directo-ia/' + hex.slice(0, 32) + '/out';
    }
    busKey = await crypto.subtle.importKey('raw', hash, 'AES-GCM', false, ['encrypt', 'decrypt']);
    if (!esNtfy) await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://unpkg.com/mqtt@5.10.1/dist/mqtt.min.js';
      s.onload = resolve; s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  async function busSend(m) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, busKey,
      new TextEncoder().encode(JSON.stringify(m)));
    const body = JSON.stringify({ iv: b64(iv), ct: b64(ct) });
    if (/^webhook:/.test(RELAY)) {
      await fetch('https://webhook.site/' + RELAY.split(':')[1],
        { method: 'POST', body, mode: 'no-cors' });
    } else if (RELAY === 'pubnub') {
      await fetch('https://ps.pndsn.com/publish/demo/demo/0/' + busIn + '/0/' +
        encodeURIComponent(body));
    } else if (esNtfy) {
      await fetch(RELAY.replace(/\/+$/, '') + '/' + busIn, { method: 'POST', body });
    } else busClient.publish(busIn, body);
  }
  async function busListenPubnub(onReady) {
    let timetoken = '0', listo = false;
    for (;;) {
      try {
        const r = await fetch('https://ps.pndsn.com/v2/subscribe/demo/' + busOut +
          '/0?timetoken=' + timetoken);
        const j = await r.json();
        timetoken = (j.t && j.t.t) || timetoken;
        if (!listo) {
          listo = true;
          chatLog('Puente conectado: PubNub HTTPS');
          if (onReady) { const f = onReady; onReady = null; f(); }
        }
        for (const item of (j.m || []).map((x) => x.d)) {
          try {
            const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(item.iv) },
              busKey, unb64(item.ct));
            onRelayMessage(JSON.parse(new TextDecoder().decode(pt)));
          } catch (err) { /* mensaje ajeno o viejo */ }
        }
      } catch (err) {
        chatLog('Puente: reconectando…');
        await new Promise((res) => setTimeout(res, 5000));
      }
    }
  }
  async function busListenWebhook(onReady) {
    const out = RELAY.split(':')[2];
    let last = null;
    /* El arranque no espera a leer respuestas: enviar start ya */
    if (onReady) { const f = onReady; onReady = null; setTimeout(f, 500); }
    for (;;) {
      try {
        const r = await fetch('https://webhook.site/token/' + out +
          '/requests?sorting=newest&per_page=5');
        const j = await r.json();
        const items = (j.data || []).slice().reverse();
        if (last === null) {
          last = items.length ? items[items.length - 1].uuid : '';
          chatLog('Puente conectado: buzón HTTPS');
          if (onReady) { const f = onReady; onReady = null; f(); }
        } else {
          let seen = !last;
          for (const item of items) {
            if (!seen) { if (item.uuid === last) seen = true; continue; }
            last = item.uuid;
            try {
              const m = JSON.parse(item.content);
              const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(m.iv) },
                busKey, unb64(m.ct));
              onRelayMessage(JSON.parse(new TextDecoder().decode(pt)));
            } catch (err) { /* ajeno */ }
          }
        }
      } catch (err) {
        chatLog('Puente: reconectando…');
        await new Promise((res) => setTimeout(res, 5000));
        continue;
      }
      await new Promise((res) => setTimeout(res, 6000));
    }
  }
  async function busListenNtfy(onReady) {
    /* Buzón HTTPS: sondeo del último mensaje cifrado del relay */
    let seq = -1;
    for (;;) {
      try {
        const r = await fetch(RELAY.replace(/\/+$/, '') + '/' + busOut);
        const j = await r.json();
        if (seq < 0) {
          seq = j.seq || 0;
          chatLog('Puente conectado: buzón HTTPS');
          if (onReady) { const f = onReady; onReady = null; f(); }
        } else if (j.seq > seq && j.body) {
          seq = j.seq;
          const m = JSON.parse(j.body);
          const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(m.iv) },
            busKey, unb64(m.ct));
          onRelayMessage(JSON.parse(new TextDecoder().decode(pt)));
        }
      } catch (err) {
        chatLog('Puente: reconectando…');
        await new Promise((res) => setTimeout(res, 5000));
        continue;
      }
      await new Promise((res) => setTimeout(res, 1500));
    }
  }
  const BROKERS = ['wss://broker.emqx.io:8084/mqtt',
    'wss://mqtt.flespi.io:443', 'wss://mqtt.eclipseprojects.io:443/mqtt'];
  function busListen(onReady) {
    let idx = 0, settled = false;
    const tryBroker = () => {
      const url = BROKERS[idx % BROKERS.length];
      chatLog('Puente: probando ' + url);
      busClient = window.mqtt.connect(url, {
        clientId: 'directo-ia-' + Math.random().toString(16).slice(2, 12),
        clean: true, reconnectPeriod: 0, connectTimeout: 8000
      });
      const fail = () => {
        if (settled) return;
        idx++;
        try { busClient.end(true); } catch (e) { /* cerrado */ }
        if (idx < BROKERS.length * 2) setTimeout(tryBroker, 1000);
        else status('No pude conectar con el relay de Muse (puente MQTT).');
      };
      busClient.on('error', fail);
      busClient.on('close', () => { if (!settled) fail(); });
      busClient.on('connect', () => {
        settled = true;
        chatLog('Puente conectado: ' + url);
        busClient.subscribe(busOut);
        if (onReady) { const f = onReady; onReady = null; f(); }
      });
      busClient.on('message', onBusMessage);
    };
    async function onBusMessage(topic, payload) {
      try {
        const j = JSON.parse(payload.toString());
        const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(j.iv) },
          busKey, unb64(j.ct));
        onRelayMessage(JSON.parse(new TextDecoder().decode(pt)));
      } catch (err) { /* mensaje ajeno o viejo */ }
    }
    tryBroker();
  }

  function connectRelay(onReady) {
    if (!RELAY || !TOKEN) { status('Falta el relay de Muse.'); return; }
    if (RELAY === 'mqtt' || esNtfy) {
      busInit().then(() => (/^webhook:/.test(RELAY) ? busListenWebhook(onReady)
        : RELAY === 'pubnub' ? busListenPubnub(onReady)
        : esNtfy ? busListenNtfy(onReady) : busListen(onReady)))
        .catch((e) => status('Error del puente: ' + e.message));
      return;
    }
    ws = new WebSocket(RELAY);
    ws.onopen = () => { if (onReady) { const f = onReady; onReady = null; f(); } };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch (err) { return; }
      onRelayMessage(m);
    };
    ws.onclose = () => {
      if (started && broadcastId) setTimeout(() =>
        connectRelay(() => send({ type: 'resume', token: TOKEN, broadcastId, liveChatId })), 3000);
    };
    setInterval(() => { if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' })); }, 20000);
  }
  const send = (m) => {
    if (RELAY === 'mqtt' || esNtfy) {
      sendChain = sendChain.then(() => busSend(m)).catch(() => {});
    } else if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
  };

  async function pollChat() {
    if (!liveChatId) return;
    try {
      const u = 'https://youtube.googleapis.com/youtube/v3/liveChat/messages?liveChatId=' +
        encodeURIComponent(liveChatId) + '&part=snippet,authorDetails&maxResults=50' +
        (nextPage ? '&pageToken=' + encodeURIComponent(nextPage) : '');
      const j = await api(u);
      nextPage = j.nextPageToken || nextPage;
      for (const item of (j.items || [])) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        const text = item.snippet && item.snippet.displayMessage;
        const author = item.authorDetails && item.authorDetails.displayName;
        if (!text || !author) continue;
        chatLog(author + ': ' + text);
        send({ type: 'chat', id: item.id, author, text });
      }
      chatTimer = setTimeout(pollChat, Math.max(2000, j.pollingIntervalMillis || 5000));
    } catch (e) {
      status('Chat: ' + e.message);
      chatTimer = setTimeout(pollChat, 10000);
    }
  }

  async function pollLive() {
    try {
      const j = await api('https://youtube.googleapis.com/youtube/v3/liveBroadcasts?part=snippet,status&id=' +
        encodeURIComponent(broadcastId));
      const b = j.items && j.items[0];
      if (b) {
        const life = b.status && b.status.lifeCycleStatus;
        if (life === 'live') status('🔴 EN DIRECTO — Muse está hablando y respondiendo al chat');
        else if (life === 'complete') status('Directo terminado.');
        else status('Estado de la emisión: ' + life);
        if (!liveChatId && b.snippet && b.snippet.liveChatId) {
          liveChatId = b.snippet.liveChatId;
          SS.setItem('ia-livechat', liveChatId);
          pollChat();
        }
      }
    } catch (e) { /* se reintenta */ }
    setTimeout(pollLive, 10000);
  }

  async function pollStats() {
    try {
      const ch = await api('https://youtube.googleapis.com/youtube/v3/channels?part=statistics&mine=true');
      const subs = ch.items && ch.items[0] && ch.items[0].statistics &&
        Number(ch.items[0].statistics.subscriberCount);
      let viewers = null;
      if (broadcastId) {
        const v = await api('https://youtube.googleapis.com/youtube/v3/videos?part=liveStreamingDetails&id=' +
          encodeURIComponent(broadcastId));
        const det = v.items && v.items[0] && v.items[0].liveStreamingDetails;
        if (det && det.concurrentViewers != null) viewers = Number(det.concurrentViewers);
      }
      if (subs) send({ type: 'stats', subs, viewers });
    } catch (e) { /* se reintenta */ }
    setTimeout(pollStats, 30000);
  }

  async function start() {
    if (started) return;
    started = true;
    $i('iaStart').style.display = 'none';
    $i('iaStop').style.display = '';
    try {
      if (!window.MS.oauthToken('google')) {
        status('Entrando con Google (web oficial)…');
        await window.MS.connect('google');
        return;
      }
      status('Comprobando tu canal…');
      const ch = await api('https://youtube.googleapis.com/youtube/v3/channels?part=snippet&mine=true');
      const mine = ch.items && ch.items[0];
      if (!mine || mine.id !== CHANNEL_ID) {
        throw new Error('La cuenta no es el canal SoyHckrcitoo. No emito en otro canal.');
      }
      if (broadcastId && liveChatId) {
        status('Reanudando el directo IA…');
        connectRelay(async () => {
          try {
            const bj = await api('https://youtube.googleapis.com/youtube/v3/liveBroadcasts?part=contentDetails&id=' +
              encodeURIComponent(broadcastId));
            const bound = bj.items && bj.items[0] &&
              bj.items[0].contentDetails && bj.items[0].contentDetails.boundStreamId;
            if (bound) {
              const sj = await api('https://youtube.googleapis.com/youtube/v3/liveStreams?part=cdn&id=' +
                encodeURIComponent(bound));
              const ing = sj.items && sj.items[0] && sj.items[0].cdn.ingestionInfo;
              if (ing) {
                sendStart((ing.rtmpsIngestionAddress || ing.ingestionAddress).replace(/\/+$/, '') +
                  '/' + ing.streamName);
                return;
              }
            }
          } catch (e) { /* cae a resume */ }
          send({ type: 'resume', token: TOKEN, broadcastId, liveChatId });
        });
        pollChat(); pollLive(); pollStats();
        $i('iaLink').innerHTML = '<a style="color:#c9a7ff" href="https://youtube.com/watch?v=' +
          broadcastId + '" target="_blank">https://youtube.com/watch?v=' + broadcastId + '</a>';
        return;
      }
      status('Creando la emisión en SoyHckrcitoo…');
      const bc = await api('https://youtube.googleapis.com/youtube/v3/liveBroadcasts?part=snippet,status,contentDetails', {
        method: 'POST',
        body: JSON.stringify({
          snippet: { title: TITLE, description: DESCRIPTION,
            scheduledStartTime: new Date(Date.now() + 30000).toISOString() },
          status: { privacyStatus: 'public', selfDeclaredMadeForKids: false },
          contentDetails: { enableAutoStart: true, enableAutoStop: true,
            latencyPreference: 'low', enableClosedCaptions: false }
        })
      });
      broadcastId = bc.id;
      liveChatId = (bc.snippet && bc.snippet.liveChatId) || '';
      SS.setItem('ia-broadcast', broadcastId);
      if (liveChatId) SS.setItem('ia-livechat', liveChatId);
      const st = await api('https://youtube.googleapis.com/youtube/v3/liveStreams?part=snippet,cdn', {
        method: 'POST',
        body: JSON.stringify({ snippet: { title: 'Directo IA de SoyHckrcitoo' },
          cdn: { ingestionType: 'rtmp', resolution: '720p', frameRate: '30fps' } })
      });
      await api('https://youtube.googleapis.com/youtube/v3/liveBroadcasts/bind?id=' +
        encodeURIComponent(bc.id) + '&streamId=' + encodeURIComponent(st.id) +
        '&part=id,contentDetails', { method: 'POST' });
      status('Marcando la etiqueta de contenido generado por IA…');
      await api('https://youtube.googleapis.com/youtube/v3/videos?part=snippet,status', {
        method: 'PUT',
        body: JSON.stringify({ id: bc.id,
          snippet: { title: TITLE, description: DESCRIPTION, categoryId: '20' },
          status: { privacyStatus: 'public', selfDeclaredMadeForKids: false,
            containsSyntheticMedia: true, embeddable: true, publicStatsViewable: true } })
      });
      const ing = st.cdn.ingestionInfo;
      const dest = (ing.rtmpsIngestionAddress || ing.ingestionAddress).replace(/\/+$/, '') +
        '/' + ing.streamName;
      $i('iaLink').innerHTML = '<a style="color:#c9a7ff" href="https://youtube.com/watch?v=' +
        bc.id + '" target="_blank">https://youtube.com/watch?v=' + bc.id + '</a>';
      status('Conectando con el relay de Muse…');
      connectRelay(() => {
        sendStart(dest);
        status('Muse está preparando la escena y la voz…');
      });
      pollChat();
      pollLive();
      pollStats();
    } catch (e) {
      started = false;
      $i('iaStart').style.display = '';
      status('Error: ' + e.message);
    }
  }

  async function stop() {
    send({ type: 'stop', token: TOKEN });
    if (chatTimer) clearTimeout(chatTimer);
    try {
      if (broadcastId) await api('https://youtube.googleapis.com/youtube/v3/liveBroadcasts/transition?broadcastStatus=complete&id=' +
        encodeURIComponent(broadcastId) + '&part=id,status', { method: 'POST' });
    } catch (e) { /* autoStop lo cierra al parar la señal */ }
    SS.removeItem('ia-broadcast'); SS.removeItem('ia-livechat'); SS.removeItem('ia-auto');
    broadcastId = ''; liveChatId = ''; started = false;
    status('Directo parado.');
    $i('iaStop').style.display = 'none';
    $i('iaStart').style.display = '';
  }

  $i('iaStart').addEventListener('click', start);
  $i('iaStop').addEventListener('click', stop);

  if (!RELAY || !TOKEN) status('Abre el enlace completo que te pase Muse.');
  else if (!window.MS.oauthToken('google') &&
      (window.__MS_OAUTH_RETURN || SS.getItem('moonstream-oauth-pending')) &&
      !SS.getItem('ia-oauth-waited')) {
    SS.setItem('ia-oauth-waited', '1');
    status('Entrando con Google…');
    setTimeout(() => location.reload(), 4000);
  }
  else if (!window.MS.oauthToken('google')) {
    SS.removeItem('ia-oauth-waited');
    SS.removeItem('moonstream-oauth-pending');
    status('Entrando con Google…'); start();
  }
  else { SS.removeItem('ia-oauth-waited'); status('Cuenta conectada. Abriendo el directo IA…'); start(); }
})();
