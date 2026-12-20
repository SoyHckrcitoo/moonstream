'use strict';
/* MoonStream relay local: recibe WebM del navegador por WebSocket y lo
   reenvía con ffmpeg a Twitch/Kick/YouTube/RTMP a la vez (tee).
   Sin dependencias: servidor WebSocket mínimo (RFC 6455).
   Las claves llegan solo por localhost, viven en memoria y nunca se
   guardan en disco ni se imprimen. */
const http = require('http');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const PORT = Number(process.env.MOONSTREAM_RELAY_PORT || 8765);
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const ff = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
if (ff.error || ff.status !== 0) {
  console.error('ERROR: no encuentro ffmpeg en el PATH.');
  console.error('Instálalo gratis y vuelve a ejecutar:');
  console.error('  Windows:  winget install Gyan.FFmpeg   (o descarga de https://ffmpeg.org/download.html)');
  console.error('  macOS:    brew install ffmpeg');
  console.error('  Linux:    sudo apt install ffmpeg');
  process.exit(1);
}

function escTee(s) {
  return s.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/\|/g, '\\|')
    .replace(/\[/g, '\\[').replace(/\]/g, '\\]').replace(/'/g, "\\'");
}

let ffmpeg = null;
let destNames = [];

function send(ws, obj) {
  const data = Buffer.from(JSON.stringify(obj));
  const len = data.length;
  let head;
  if (len < 126) { head = Buffer.from([0x81, len]); }
  else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x81; head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x81; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  if (!ws.destroyed) ws.write(Buffer.concat([head, data]));
}

function stopFfmpeg() {
  if (!ffmpeg) return;
  const p = ffmpeg; ffmpeg = null; destNames = [];
  try { p.stdin.end(); } catch (e) { /* ya cerrado */ }
  setTimeout(() => { try { p.kill('SIGKILL'); } catch (e) { /* ya muerto */ } }, 4000).unref();
}

function startFfmpeg(ws, msg) {
  const dests = Array.isArray(msg.destinations) ? msg.destinations : [];
  const valid = dests.filter((d) => d && typeof d.url === 'string' && /^rtmps?:\/\//i.test(d.url));
  if (!valid.length) { send(ws, { type: 'error', message: 'Sin destinos RTMP válidos.' }); return; }
  stopFfmpeg();
  destNames = valid.map((d) => String(d.name || 'RTMP'));
  const bitrate = Math.min(12000, Math.max(800, Number(msg.bitrateKbps) || 4500));
  const tee = valid.map((d) => '[f=flv:onfail=ignore]' + escTee(d.url)).join('|');
  const args = [
    '-hide_banner', '-loglevel', 'error',
    '-i', 'pipe:0',
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
    '-b:v', bitrate + 'k', '-maxrate', bitrate + 'k', '-bufsize', (bitrate * 2) + 'k',
    '-g', '60', '-keyint_min', '60', '-sc_threshold', '0',
    '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-ac', '2',
    '-f', 'tee', tee
  ];
  ffmpeg = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
  let errTail = '';
  ffmpeg.stderr.on('data', (d) => { errTail = (errTail + d.toString()).slice(-500); });
  ffmpeg.stdin.on('error', () => { /* pipe roto al parar */ });
  ffmpeg.on('error', () => send(ws, { type: 'error', message: 'ffmpeg no arrancó.' }));
  ffmpeg.on('exit', (code) => {
    const wasLive = !!ffmpeg;
    ffmpeg = null;
    if (wasLive && code !== 0 && code !== null) {
      // Nunca se reenvía stderr: puede contener la URL con la clave.
      send(ws, { type: 'error', message: 'ffmpeg se cerró (código ' + code + '). Revisa claves, URLs y tu conexión.' });
    }
    send(ws, { type: 'stopped' });
  });
  console.log('Directo iniciado -> ' + destNames.join(', '));
  send(ws, { type: 'live', destinations: destNames });
}

/* --- WebSocket mínimo: handshake + frames (con fragmentación) --- */
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('MoonStream relay activo. Deja esta ventana abierta mientras emites.\n');
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  console.log('MoonStream conectado desde el navegador.');
  send(socket, { type: 'ready' });

  let buf = Buffer.alloc(0);
  let fragOp = -1, fragParts = [];

  function handle(op, payload) {
    if (op === 0x8) { stopFfmpeg(); socket.end(); return; }
    if (op === 0x9) { // ping -> pong
      const head = Buffer.from([0x8a, payload.length]);
      if (!socket.destroyed) socket.write(Buffer.concat([head, payload]));
      return;
    }
    if (op === 0x2) { // binario: chunk WebM
      if (ffmpeg && ffmpeg.stdin.writable) ffmpeg.stdin.write(payload);
      return;
    }
    if (op === 0x1) {
      let msg;
      try { msg = JSON.parse(payload.toString('utf8')); } catch (e) { return; }
      if (msg.type === 'start') startFfmpeg(socket, msg);
      else if (msg.type === 'stop') { stopFfmpeg(); send(socket, { type: 'stopped' }); console.log('Directo parado.'); }
    }
  }

  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = (buf[0] & 0x80) !== 0;
      const op = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2)); off = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (buf.length < off + maskLen + len) return;
      let payload = buf.slice(off + maskLen, off + maskLen + len);
      if (masked) {
        const mask = buf.slice(off, off + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      }
      buf = buf.slice(off + maskLen + len);
      if (op === 0x0) { // continuación
        fragParts.push(payload);
        if (fin) { handle(fragOp, Buffer.concat(fragParts)); fragOp = -1; fragParts = []; }
      } else if (!fin && (op === 0x1 || op === 0x2)) {
        fragOp = op; fragParts = [payload];
      } else {
        handle(op, payload);
      }
    }
  });
  socket.on('close', () => { stopFfmpeg(); console.log('Navegador desconectado.'); });
  socket.on('error', () => { stopFfmpeg(); });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('MoonStream relay escuchando en ws://127.0.0.1:' + PORT);
  console.log('Deja esta ventana abierta, vuelve a MoonStream y pulsa «Iniciar directo».');
  console.log('Las claves no se guardan ni se muestran aquí.');
});
