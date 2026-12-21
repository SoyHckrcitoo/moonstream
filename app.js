'use strict';
const $ = (id) => document.getElementById(id);
const stage = $('stage'), statusEl = $('status'), chatEl = $('chat');
const params = new URLSearchParams(location.search);
const guestRoom = params.get('room');
const myName = guestRoom ? (params.get('name') || localStorage.getItem('moonstream-guest-name') || 'Invitado') : 'SoyHckrcitoo';

let localStream = null, screenStream = null, peer = null, myPeerId = null;
let audioCtx = null, recordDest = null;
const sources = new Map();      // id -> source
const guestIds = new Set();     // peer ids conocidos
const dataConns = new Map();    // peerId -> DataConnection
let recorder = null, recordChunks = [], drawTimer = null;

function setStatus(t, live) { statusEl.textContent = t; statusEl.classList.toggle('live', !!live); }
function esc(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

function ensureAudio() {
  if (audioCtx) { if (audioCtx.state === 'suspended') audioCtx.resume(); return; }
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  recordDest = audioCtx.createMediaStreamDestination();
}

/* ---------- Fuentes de vídeo/audio ---------- */
function addSource(id, stream, name, kind, mine) {
  if (sources.has(id)) removeSource(id);
  ensureAudio();
  $('empty').classList.add('hidden');
  const tile = document.createElement('div');
  tile.className = 'tile ' + kind + (mine ? ' mine' : '');
  tile.dataset.id = id;
  const video = document.createElement('video');
  video.autoplay = true; video.playsInline = true; video.muted = true; // el audio va por WebAudio
  video.srcObject = stream;
  const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = name;
  const meter = document.createElement('div'); meter.className = 'meter';
  const vol = document.createElement('label'); vol.className = 'vol';
  vol.innerHTML = '🔊 <input type="range" min="0" max="100" value="100" title="Volumen de ' + esc(name) + '">';
  tile.append(video, tag, vol, meter);
  stage.appendChild(tile);

  const src = { id, stream, name, kind, mine: !!mine, tile, video, meter, gainOut: null, gainRec: null, analyser: null };
  if (stream.getAudioTracks().length) {
    const node = audioCtx.createMediaStreamSource(stream);
    src.analyser = audioCtx.createAnalyser(); src.analyser.fftSize = 256;
    src.gainRec = audioCtx.createGain();
    node.connect(src.analyser); node.connect(src.gainRec); src.gainRec.connect(recordDest);
    if (!mine || kind === 'screen') { // mi micro no sale por altavoces (eco); la pantalla sí
      src.gainOut = audioCtx.createGain();
      node.connect(src.gainOut); src.gainOut.connect(audioCtx.destination);
    }
    vol.querySelector('input').addEventListener('input', (e) => {
      const v = e.target.value / 100;
      if (src.gainOut) src.gainOut.gain.value = v;
      if (src.gainRec) src.gainRec.gain.value = v;
    });
  } else {
    vol.style.display = 'none';
  }
  sources.set(id, src);
  refreshStageClass();
  if (window.MoonOBS) window.MoonOBS.onLiveChange();
  return src;
}

function removeSource(id) {
  const s = sources.get(id); if (!s) return;
  s.tile.remove(); sources.delete(id); refreshStageClass();
  if (window.MoonOBS) window.MoonOBS.onLiveChange();
}

function refreshStageClass() {
  const hasScreen = [...sources.values()].some((s) => s.kind === 'screen');
  stage.classList.toggle('no-screen', !hasScreen);
}

function meterLoop() {
  const data = new Uint8Array(128);
  for (const s of sources.values()) {
    if (!s.analyser) continue;
    s.analyser.getByteFrequencyData(data);
    let sum = 0; for (let i = 0; i < data.length; i++) sum += data[i];
    s.meter.style.width = Math.min(100, (sum / data.length) * 1.6) + '%';
  }
  requestAnimationFrame(meterLoop);
}
requestAnimationFrame(meterLoop);

/* ---------- Cámara y micro ---------- */
async function startStudio() {
  if (guestRoom && myName === 'Invitado') {
    const n = prompt('Tu nombre para el estudio (así te verá SoyHckrcitoo en el panel de Discord)', '');
    if (n && n.trim()) { localStorage.setItem('moonstream-guest-name', n.trim()); location.search = '?room=' + encodeURIComponent(guestRoom) + '&name=' + encodeURIComponent(n.trim()); return; }
  }
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: window.MSSettings ? window.MSSettings.audio() : { echoCancellation: true, noiseSuppression: true }
    });
  } catch (e) {
    // Sin cámara: solo micro
    try { localStream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e2) { setStatus('Sin permiso de cámara/micro'); return; }
  }
  addSource('me', localStream, myName, 'camera', true);
  $('btnStart').disabled = true;
  $('btnMic').disabled = false; $('btnCam').disabled = false;
  $('btnScreen').disabled = false; $('btnRecord').disabled = false;
  setStatus(guestRoom ? 'En el estudio como invitado' : 'Estudio iniciado', true);
  if (guestRoom) joinAsGuest();
}

$('btnStart').addEventListener('click', startStudio);
$('btnMic').addEventListener('click', () => {
  if (!localStream) return;
  const t = localStream.getAudioTracks()[0]; if (!t) return;
  t.enabled = !t.enabled;
  $('btnMic').textContent = t.enabled ? 'Silenciar micro' : 'Activar micro';
});
$('btnCam').addEventListener('click', () => {
  if (!localStream) return;
  const t = localStream.getVideoTracks()[0]; if (!t) return;
  t.enabled = !t.enabled;
  $('btnCam').textContent = t.enabled ? 'Ocultar cámara' : 'Mostrar cámara';
});

/* ---------- Compartir pantalla CON audio (Discord + Roblox) ---------- */
$('btnScreen').addEventListener('click', async () => {
  try {
    screenStream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 30 } },
      audio: true, // clave: pide el audio del sistema; el usuario marca «Compartir audio»
      systemAudio: 'include'
    });
  } catch (e) { setStatus('Compartir pantalla cancelado'); return; }
  if (!screenStream.getAudioTracks().length) {
    setStatus('Pantalla sin audio: elige Pantalla completa y marca «Compartir audio»');
  } else {
    setStatus('Pantalla + audio en directo', true);
  }
  addSource('screen', screenStream, 'Pantalla', 'screen', true);
  $('btnScreen').classList.add('hidden'); $('btnStopScreen').classList.remove('hidden');
  screenStream.getVideoTracks()[0].addEventListener('ended', stopScreen);
  // Enviar la pantalla a los invitados ya conectados
  if (peer) for (const gid of guestIds) callPeer(gid, screenStream, 'screen');
});

function stopScreen() {
  if (screenStream) screenStream.getTracks().forEach((t) => t.stop());
  screenStream = null; removeSource('screen');
  $('btnScreen').classList.remove('hidden'); $('btnStopScreen').classList.add('hidden');
}
$('btnStopScreen').addEventListener('click', stopScreen);

/* ---------- Escenas, nombres, banner ---------- */
$('layoutSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  document.querySelectorAll('#layoutSeg button').forEach((x) => x.classList.remove('active'));
  b.classList.add('active');
  stage.classList.remove('layout-solo-screen', 'layout-screen-cam', 'layout-grid');
  stage.classList.add(b.dataset.layout);
});
$('chkNames').addEventListener('change', (e) => stage.classList.toggle('no-names', !e.target.checked));
$('chkHideCam').addEventListener('change', (e) => stage.classList.toggle('hide-my-cam', e.target.checked));
$('btnBanner').addEventListener('click', () => {
  const t = $('bannerText').value.trim(); if (!t) return;
  $('banner').textContent = t; $('banner').classList.remove('hidden');
});
$('btnBannerOff').addEventListener('click', () => $('banner').classList.add('hidden'));

/* ---------- Chat (local + invitados por WebRTC) ---------- */
function addChat(name, text) {
  const d = document.createElement('div'); d.className = 'msg';
  d.innerHTML = '<b>' + esc(name) + ':</b> ' + esc(text);
  chatEl.appendChild(d); chatEl.scrollTop = chatEl.scrollHeight;
  if (window.MoonWidgets) window.MoonWidgets.onChat(name, text);
}
function sendChat() {
  const input = $('chatInput'); const text = input.value.trim(); if (!text) return;
  input.value = ''; addChat(myName, text);
  for (const c of dataConns.values()) if (c.open) c.send({ type: 'chat', name: myName, text });
}
$('btnChat').addEventListener('click', sendChat);
$('chatInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendChat(); });

/* ---------- Invitados WebRTC P2P (PeerJS, gratuito) ---------- */
function peerReady() {
  if (typeof Peer === 'undefined') { setStatus('PeerJS no cargó (sin internet)'); return false; }
  return true;
}
function callPeer(peerId, stream, kind) {
  if (!peer || !stream) return;
  peer.call(peerId, stream, { metadata: { kind, name: myName } });
}
function wireData(conn) {
  dataConns.set(conn.peer, conn); guestIds.add(conn.peer);
  conn.on('data', (d) => {
    if (!d || d.type !== 'chat') return;
    addChat(d.name || 'Invitado', d.text || '');
    if (!guestRoom) { // el anfitrión reenvía al resto
      for (const [pid, c] of dataConns) if (pid !== conn.peer && c.open) c.send(d);
    }
  });
  conn.on('close', () => { dataConns.delete(conn.peer); });
}
function wirePeer() {
  peer.on('connection', (conn) => {
    wireData(conn);
    conn.on('open', () => {
      setStatus('Invitado conectado', true);
      if (screenStream) setTimeout(() => callPeer(conn.peer, screenStream, 'screen'), 600);
    });
  });
  peer.on('call', (call) => {
    const kind = (call.metadata && call.metadata.kind) || 'camera';
    const name = (call.metadata && call.metadata.name) || 'Invitado';
    guestIds.add(call.peer);
    // Al invitado le devuelvo mi cámara; a una pantalla no le devuelvo nada
    call.answer(kind === 'camera' && !guestRoom ? localStream : undefined);
    call.on('stream', (remote) => {
      addSource('peer-' + call.peer + '-' + kind, remote,
        kind === 'screen' ? name + ' (pantalla)' : name, kind, false);
    });
    call.on('close', () => removeSource('peer-' + call.peer + '-' + kind));
  });
  peer.on('error', (e) => setStatus('Error de conexión: ' + e.type));
}

$('btnRoom').addEventListener('click', () => {
  if (!peerReady()) return;
  if (peer) return;
  const id = 'moonstream-' + Math.random().toString(36).slice(2, 9);
  peer = new Peer(id); wirePeer();
  peer.on('open', (pid) => {
    myPeerId = pid;
    const link = location.origin + location.pathname + '?room=' + encodeURIComponent(pid);
    $('roomLink').value = link; $('btnCopy').disabled = false;
    $('roleInfo').textContent = 'Sala creada. Pasa el enlace a tu amigo; entrará con cámara y micro.';
    setStatus('Sala lista, esperando invitados', true);
  });
});
$('btnCopy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('roomLink').value); $('btnCopy').textContent = '¡Copiado!'; }
  catch (e) { $('roomLink').select(); document.execCommand('copy'); }
  setTimeout(() => { $('btnCopy').textContent = 'Copiar enlace'; }, 1600);
});

function joinAsGuest() {
  if (!peerReady()) return;
  $('roleInfo').textContent = 'Has entrado como invitado a la sala de SoyHckrcitoo.';
  $('btnRoom').disabled = true;
  peer = new Peer(); wirePeer();
  peer.on('open', () => {
    const conn = peer.connect(guestRoom, { reliable: true });
    wireData(conn);
    callPeer(guestRoom, localStream, 'camera');
    if (screenStream) callPeer(guestRoom, screenStream, 'screen');
  });
}

/* ---------- Grabación local (canvas + mezcla de audio) ---------- */
function drawComposite() {
  const c = $('recordCanvas'), ctx = c.getContext('2d');
  if (window.MoonOBS) { window.MoonOBS.draw(ctx, c.width, c.height); return; }
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height);
  const list = [...sources.values()].filter((s) => s.video.readyState >= 2);
  const screen = list.find((s) => s.kind === 'screen');
  const cams = list.filter((s) => s.kind === 'camera' && !(s.mine && $('chkHideCam').checked));
  const layout = stage.classList.contains('layout-grid') ? 'grid'
    : stage.classList.contains('layout-solo-screen') ? 'solo' : 'screen-cam';
  const draw = (s, x, y, w, h) => {
    const v = s.video, scale = Math.max(w / v.videoWidth, h / v.videoHeight);
    const dw = v.videoWidth * scale, dh = v.videoHeight * scale;
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.drawImage(v, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh); ctx.restore();
    if ($('chkNames').checked) {
      ctx.fillStyle = 'rgba(10,8,14,.78)'; ctx.fillRect(x + 10, y + h - 38, ctx.measureText(s.name).width + 90, 28);
      ctx.fillStyle = '#fff'; ctx.font = '600 16px system-ui'; ctx.fillText(s.name, x + 20, y + h - 18);
    }
  };
  if (layout === 'grid' && list.length) {
    const cols = Math.ceil(Math.sqrt(list.length)), rows = Math.ceil(list.length / cols);
    list.forEach((s, i) => draw(s, (i % cols) * c.width / cols, Math.floor(i / cols) * c.height / rows, c.width / cols, c.height / rows));
  } else if (screen) {
    draw(screen, 0, 0, c.width, c.height);
    if (layout === 'screen-cam') cams.slice(0, 2).forEach((s, i) =>
      draw(s, c.width - 330 - i * 320, c.height - 200, 310, 175));
  } else if (cams[0]) {
    draw(cams[0], 0, 0, c.width, c.height);
  }
  const banner = $('banner');
  if (!banner.classList.contains('hidden') && banner.textContent) {
    ctx.fillStyle = '#8b5cf6'; ctx.fillRect(0, c.height - 56, c.width, 56);
    ctx.fillStyle = '#fff'; ctx.font = '700 24px system-ui';
    ctx.fillText(banner.textContent, 20, c.height - 20);
  }
  if (window.MoonWidgets) window.MoonWidgets.draw(ctx, c.width, c.height);
}

$('btnRecord').addEventListener('click', () => {
  if (recorder && recorder.state === 'recording') { recorder.stop(); return; }
  ensureAudio();
  const rec = window.MoonOBS ? window.MoonOBS.recSettings() : { width: 1280, height: 720, fps: 30, bitrate: 6000000 };
  $('recordCanvas').width = rec.width; $('recordCanvas').height = rec.height;
  const canvasStream = $('recordCanvas').captureStream(rec.fps);
  const mixed = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...recordDest.stream.getAudioTracks()
  ]);
  recordChunks = [];
  const wantMp4 = window.MSSettings && window.MSSettings.get().recFormat === 'mp4';
  const mime = wantMp4 && MediaRecorder.isTypeSupported('video/mp4') ? 'video/mp4'
    : MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus') ? 'video/webm;codecs=vp9,opus' : 'video/webm';
  recorder = new MediaRecorder(mixed, { mimeType: mime, videoBitsPerSecond: rec.bitrate });
  recorder.ondataavailable = (e) => { if (e.data.size) recordChunks.push(e.data); };
  recorder.onstop = () => {
    clearInterval(drawTimer);
    const blob = new Blob(recordChunks, { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'moonstream-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + (mime.includes('mp4') ? '.mp4' : '.webm');
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    $('btnRecord').textContent = 'Iniciar grabación'; $('btnRecord').classList.remove('recording');
    setStatus('Grabación descargada', true);
  };
  drawComposite(); drawTimer = setInterval(drawComposite, Math.round(1000 / rec.fps));
  recorder.start(1000);
  $('btnRecord').textContent = 'Detener grabación'; $('btnRecord').classList.add('recording');
  setStatus('Grabando…', true);
});

/* ---------- YouTube (explicación honesta) ---------- */
$('btnYoutube').addEventListener('click', () => $('youtubeDialog').showModal());
$('btnCloseYoutube').addEventListener('click', () => $('youtubeDialog').close());

if (guestRoom) setStatus('Invitado: pulsa «Iniciar estudio» para entrar');
addChat('MoonStream', 'Bienvenido al estudio. Comparte pantalla completa con audio y se oirán Discord y Roblox.');

/* ---------- Modo salida OBS (escena limpia para capturar con OBS) ---------- */
function setOutput(on) {
  document.body.classList.toggle('output', on);
  if (on && document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else if (!on && document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
}
$('btnOutput').addEventListener('click', () => setOutput(true));
$('btnExitOutput').addEventListener('click', () => setOutput(false));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.body.classList.contains('output')) setOutput(false);
});
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) document.body.classList.remove('output');
});

/* API para obs.js (escenas/fuentes/mezclador) */
window.MoonApp = {
  sources, ensureAudio, addSource, removeSource,
  audioCtx: () => audioCtx,
  recordDest: () => recordDest
};
