'use strict';
/* MoonStream Directo: Twitch / Kick / YouTube / RTMP a la vez vía relay local.
   Las claves viven solo en localStorage de este navegador y viajan solo a
   ws://127.0.0.1:8765 (tu PC). Nunca se envían a ningún servidor. */
(function () {
  const $l = (id) => document.getElementById(id);
  const LS = window.MS ? window.MS.key('moonstream-live-v1') : 'moonstream-live-v1';
  const RELAY_URL = 'ws://127.0.0.1:8765';
  const PLATFORMS = [
    { id: 'twitch', name: 'Twitch', server: 'rtmp://live.twitch.tv/app',
      help: 'Clave en dashboard.twitch.tv → Ajustes → Stream' },
    { id: 'youtube', name: 'YouTube', server: 'rtmp://a.rtmp.youtube.com/live2',
      help: 'Clave en YouTube Studio → Directo → Clave de transmisión' },
    { id: 'kick', name: 'Kick', server: 'rtmps://fa723fc1b171.global-contribute.live-video.net/app',
      help: 'Servidor y clave en kick.com → Panel → Ajustes de stream (pega el servidor exacto que te dé Kick si cambia)' },
    { id: 'custom', name: 'RTMP personalizado', server: 'rtmp://',
      help: 'Cualquier servidor RTMP/RTMPS' }
  ];

  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(LS) || '{}'); } catch (e) { saved = {}; }

  const box = $l('liveDests');
  const rows = {};
  for (const p of PLATFORMS) {
    const s = saved[p.id] || {};
    const row = document.createElement('div');
    row.className = 'live-row';
    row.innerHTML =
      '<label class="check"><input type="checkbox" data-f="on"> <b></b></label>' +
      '<span class="live-state" data-f="state">Apagado</span>' +
      '<label>Servidor RTMP <span class="row"><input type="text" data-f="server" spellcheck="false">' +
      '<button type="button" class="ghost" data-f="copy">Copiar</button></span></label>' +
      '<label>Clave de directo <input type="password" data-f="key" autocomplete="off" placeholder="Pega tu clave (no se comparte)"></label>' +
      '<small class="muted"></small>';
    row.querySelector('b').textContent = p.name;
    row.querySelector('small').textContent = p.help;
    const on = row.querySelector('[data-f=on]');
    const server = row.querySelector('[data-f=server]');
    const key = row.querySelector('[data-f=key]');
    const state = row.querySelector('[data-f=state]');
    on.checked = !!s.on;
    server.value = s.server || p.server;
    key.value = s.key || '';
    row.querySelector('[data-f=copy]').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(server.value); } catch (e) { server.select(); document.execCommand('copy'); }
    });
    for (const el of [on, server, key]) el.addEventListener('input', persist);
    box.appendChild(row);
    rows[p.id] = { p, on, server, key, state };
  }

  function persist() {
    const out = {};
    for (const id in rows) {
      const r = rows[id];
      out[id] = { on: r.on.checked, server: r.server.value.trim(), key: r.key.value.trim() };
    }
    try { localStorage.setItem(LS, JSON.stringify(out)); } catch (e) { /* sin storage */ }
  }

  function setState(id, text, cls) {
    const r = rows[id]; if (!r) return;
    r.state.textContent = text;
    r.state.className = 'live-state' + (cls ? ' ' + cls : '');
  }
  function msg(t) { $l('liveMsg').textContent = t; }

  let ws = null, liveRec = null, liveTimer = null, liveSince = 0, clockTimer = null;

  function destinations() {
    const out = [];
    for (const id in rows) {
      const r = rows[id];
      if (!r.on.checked) continue;
      const server = r.server.value.trim().replace(/\/+$/, '');
      const key = r.key.value.trim();
      if (!/^rtmps?:\/\//i.test(server) || server.length < 10) {
        setState(id, 'Servidor no válido', 'err'); continue;
      }
      if (!key) { setState(id, 'Falta la clave', 'err'); continue; }
      out.push({ id, name: r.p.name, url: server + '/' + key });
    }
    return out;
  }

  function cleanup() {
    if (liveTimer) clearInterval(liveTimer); liveTimer = null;
    if (clockTimer) clearInterval(clockTimer); clockTimer = null;
    if (liveRec && liveRec.state !== 'inactive') { try { liveRec.stop(); } catch (e) { /* ya parado */ } }
    liveRec = null;
    if (ws) { try { ws.close(); } catch (e) { /* ya cerrado */ } ws = null; }
    $l('btnLive').textContent = 'Iniciar transmisión';
    $l('btnLive').classList.remove('recording');
    for (const id in rows) if (rows[id].on.checked) setState(id, 'Parado');
  }

  function startLive() {
    const dests = destinations();
    if (!dests.length) { msg('Activa al menos una plataforma y pega su clave de directo.'); return; }
    if (typeof ensureAudio === 'function') ensureAudio();
    msg('Conectando con el relay local…');
    for (const d of dests) setState(d.id, 'Conectando…');
    let opened = false;
    ws = new WebSocket(RELAY_URL);
    ws.binaryType = 'arraybuffer';
    const failTimer = setTimeout(() => { if (!opened) relayDown(); }, 3500);

    function relayDown() {
      clearTimeout(failTimer);
      msg('No encuentro el relay. Pasos: 1) Instala Node.js y ffmpeg (Windows: winget install Gyan.FFmpeg). ' +
        '2) Abre la carpeta relay de MoonStream y ejecuta iniciar-relay.bat, deja la ventana abierta. ' +
        '3) Vuelve aquí y pulsa Iniciar transmisión. Sin relay no hay RTMP: el navegador solo no puede.');
      for (const d of dests) setState(d.id, 'Sin relay', 'err');
      cleanup();
    }

    ws.onopen = () => {
      opened = true; clearTimeout(failTimer);
      const rec = window.MoonOBS ? window.MoonOBS.recSettings()
        : { width: 1280, height: 720, fps: 30, bitrate: 4500000 };
      const canvas = $l('recordCanvas');
      canvas.width = rec.width; canvas.height = rec.height;
      const mixed = new MediaStream([
        ...canvas.captureStream(rec.fps).getVideoTracks(),
        ...recordDest.stream.getAudioTracks()
      ]);
      if (window.MSSettings) rec.bitrate = Math.round(window.MSSettings.get().liveBitrate * 1000000);
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
        ? 'video/webm;codecs=vp9,opus' : 'video/webm';
      liveRec = new MediaRecorder(mixed, { mimeType: mime, videoBitsPerSecond: rec.bitrate });
      liveRec.ondataavailable = (e) => {
        if (e.data.size && ws && ws.readyState === WebSocket.OPEN) {
          e.data.arrayBuffer().then((buf) => { if (ws && ws.readyState === WebSocket.OPEN) ws.send(buf); });
        }
      };
      ws.send(JSON.stringify({
        type: 'start',
        bitrateKbps: Math.round(rec.bitrate / 1000),
        destinations: dests.map((d) => ({ name: d.name, url: d.url }))
      }));
      drawComposite();
      liveTimer = setInterval(drawComposite, Math.round(1000 / rec.fps));
      liveRec.start(500);
      liveSince = Date.now();
      $l('btnLive').textContent = 'Detener transmisión';
      $l('btnLive').classList.add('recording');
      msg('Emitiendo a: ' + dests.map((d) => d.name).join(', ') + '. No cierres el relay.');
      clockTimer = setInterval(() => {
        const s = Math.floor((Date.now() - liveSince) / 1000);
        const hh = String(Math.floor(s / 3600)).padStart(2, '0');
        const mm = String(Math.floor(s % 3600 / 60)).padStart(2, '0');
        const ss = String(s % 60).padStart(2, '0');
        $l('liveClock').textContent = '🔴 EN DIRECTO ' + hh + ':' + mm + ':' + ss;
      }, 1000);
    };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch (err) { return; }
      if (m.type === 'live') {
        for (const d of dests) setState(d.id, '🔴 En vivo', 'ok');
        if (typeof setStatus === 'function') setStatus('EN DIRECTO: ' + dests.map((d) => d.name).join(' + '), true);
      } else if (m.type === 'error') {
        msg(m.message || 'Error en el relay.');
        for (const d of dests) setState(d.id, 'Error', 'err');
      } else if (m.type === 'stopped' && !liveRec) {
        $l('liveClock').textContent = '';
      }
    };
    ws.onerror = () => { if (!opened) relayDown(); };
    ws.onclose = () => {
      if (liveRec) { msg('El relay se cerró: directo parado.'); $l('liveClock').textContent = ''; cleanup(); }
    };
  }

  $l('btnLive').addEventListener('click', () => {
    if (liveRec) {
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'stop' }));
      $l('liveClock').textContent = '';
      msg('Directo parado.');
      cleanup();
      return;
    }
    startLive();
  });
})();
