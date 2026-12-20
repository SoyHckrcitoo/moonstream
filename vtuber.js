'use strict';
/* MoonStream VTuber 2D: avatar propio dibujado en canvas, seguimiento facial con
   MediaPipe Face Landmarker (CDN gratuita) si carga, y fallback por volumen de
   micrófono + parpadeo automático. Es tracking 2D, no un 3D tipo VTube Studio. */
(function () {
  const $ = (id) => document.getElementById(id);
  const KEY = window.MS ? window.MS.key('moonstream-vtuber-v1') : 'moonstream-vtuber-v1';
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  const PRESETS = {
    luna:  { name: 'Luna (morado)', hair: '#3b2a5e', eyes: '#a78bfa', clothes: '#17121f', accent: '#8b5cf6', skin: '#f2c9a4' },
    noche: { name: 'Noche (negro)', hair: '#17141c', eyes: '#c084fc', clothes: '#241b33', accent: '#a855f7', skin: '#e8b48c' },
    rosa:  { name: 'Rosa', hair: '#7c3a5e', eyes: '#f472b6', clothes: '#2a1626', accent: '#ec4899', skin: '#f6d2b3' },
    azul:  { name: 'Azul', hair: '#1e3a5f', eyes: '#60a5fa', clothes: '#101c2c', accent: '#3b82f6', skin: '#f2c9a4' }
  };

  let cfg = { preset: 'luna', hair: '', eyes: '', clothes: '', expression: 'normal',
    tracking: true, sens: 100, png: '', usePng: false, hideCam: false };
  try { Object.assign(cfg, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* nuevo */ }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { /* PNG grande: sesión */ } }
  const colors = () => {
    const p = PRESETS[cfg.preset] || PRESETS.luna;
    return { hair: cfg.hair || p.hair, eyes: cfg.eyes || p.eyes,
      clothes: cfg.clothes || p.clothes, accent: p.accent, skin: p.skin };
  };

  /* Estado animado (suavizado) */
  const anim = { mouth: 0, blink: 0, gazeX: 0, gazeY: 0, tilt: 0, yaw: 0, pitch: 0 };
  const target = { mouth: 0, blink: 0, gazeX: 0, gazeY: 0, tilt: 0, yaw: 0, pitch: 0 };
  let trackingOk = false, lastBlink = performance.now(), nextBlink = 2200;

  /* ---------- Dibujo del avatar ---------- */
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  const pngImg = new Image();
  if (cfg.png) pngImg.src = cfg.png;

  function drawPng(ctx, w, h, t) {
    if (!pngImg.complete || !pngImg.naturalWidth) return false;
    const s = Math.min(w / pngImg.naturalWidth, h / pngImg.naturalHeight);
    const dw = pngImg.naturalWidth * s, dh = pngImg.naturalHeight * s;
    const x = (w - dw) / 2, y = h - dh + Math.sin(t / 900) * h * 0.006;
    ctx.save();
    ctx.translate(w / 2, h / 2); ctx.rotate(anim.tilt * 0.5); ctx.translate(-w / 2, -h / 2);
    /* Boca animada simple: la franja inferior se estira con la voz */
    const split = 0.72, stretch = 1 + anim.mouth * 0.10;
    ctx.drawImage(pngImg, 0, 0, pngImg.naturalWidth, pngImg.naturalHeight * split,
      x, y, dw, dh * split);
    ctx.drawImage(pngImg, 0, pngImg.naturalHeight * split, pngImg.naturalWidth,
      pngImg.naturalHeight * (1 - split), x, y + dh * split, dw, dh * (1 - split) * stretch);
    ctx.restore();
    return true;
  }

  function drawAvatar(ctx, w, h, t) {
    ctx.clearRect(0, 0, w, h);
    if (cfg.usePng && drawPng(ctx, w, h, t)) return;
    const c = colors();
    const cx = w / 2, u = Math.min(w, h) / 100; // unidad
    const breathe = Math.sin(t / 900) * 0.7 * u;
    const headY = h * 0.40 + breathe;
    const expr = cfg.expression;

    /* Cuerpo / ropa */
    ctx.fillStyle = c.clothes;
    ctx.beginPath();
    ctx.moveTo(cx - 26 * u, h);
    ctx.quadraticCurveTo(cx - 27 * u, headY + 30 * u, cx - 11 * u, headY + 24 * u);
    ctx.lineTo(cx + 11 * u, headY + 24 * u);
    ctx.quadraticCurveTo(cx + 27 * u, headY + 30 * u, cx + 26 * u, h);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = c.accent; // cuello / detalle
    ctx.beginPath();
    ctx.moveTo(cx - 7 * u, headY + 24 * u); ctx.lineTo(cx + 7 * u, headY + 24 * u);
    ctx.lineTo(cx, headY + 34 * u); ctx.closePath(); ctx.fill();
    /* Cuello */
    ctx.fillStyle = c.skin;
    ctx.fillRect(cx - 4.5 * u, headY + 16 * u, 9 * u, 10 * u);

    ctx.save();
    ctx.translate(cx, headY);
    ctx.rotate(anim.tilt);
    ctx.translate(anim.yaw * 4 * u, anim.pitch * 3 * u);

    /* Pelo trasero */
    ctx.fillStyle = c.hair;
    ctx.beginPath();
    ctx.ellipse(0, 2 * u, 21 * u, 25 * u, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(-21 * u, 0, 8 * u, 30 * u);
    ctx.fillRect(13 * u, 0, 8 * u, 30 * u);
    /* Cuernos morados (guiño a su skin, diseño propio) */
    ctx.fillStyle = c.accent;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * 10 * u, -19 * u);
      ctx.quadraticCurveTo(s * 17 * u, -27 * u, s * 15 * u, -33 * u);
      ctx.quadraticCurveTo(s * 11 * u, -27 * u, s * 7 * u, -21 * u);
      ctx.closePath(); ctx.fill();
    }
    /* Cara */
    ctx.fillStyle = c.skin;
    ctx.beginPath(); ctx.ellipse(0, 0, 16.5 * u, 18 * u, 0, 0, Math.PI * 2); ctx.fill();
    /* Flequillo */
    ctx.fillStyle = c.hair;
    ctx.beginPath();
    ctx.ellipse(0, -12 * u, 17 * u, 9 * u, 0, Math.PI, Math.PI * 2);
    ctx.quadraticCurveTo(10 * u, -6 * u, 5 * u, -10 * u);
    ctx.quadraticCurveTo(0, -4 * u, -5 * u, -10 * u);
    ctx.quadraticCurveTo(-10 * u, -6 * u, -17 * u, -12 * u);
    ctx.closePath(); ctx.fill();

    /* Ojos */
    const blinkScale = 1 - anim.blink * 0.92;
    const happy = expr === 'feliz';
    for (const s of [-1, 1]) {
      const ex = s * 6.8 * u, ey = 0.5 * u;
      if (happy && anim.mouth < 0.4) { // ojos cerrados felices ^^
        ctx.strokeStyle = '#241b2e'; ctx.lineWidth = 1.1 * u; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(ex, ey + 1 * u, 2.6 * u, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
        continue;
      }
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.ellipse(ex, ey, 3.1 * u, 3.9 * u * blinkScale, 0, 0, Math.PI * 2); ctx.fill();
      if (blinkScale > 0.25) {
        const ix = ex + anim.gazeX * 1.4 * u, iy = ey + anim.gazeY * 1.2 * u;
        ctx.fillStyle = c.eyes;
        ctx.beginPath(); ctx.ellipse(ix, iy, 2.0 * u, 3.0 * u * blinkScale, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#17121f';
        ctx.beginPath(); ctx.ellipse(ix, iy, 1.0 * u, 1.7 * u * blinkScale, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(ix - 0.7 * u, iy - 1.2 * u, 0.65 * u, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = '#241b2e'; ctx.lineWidth = 0.9 * u; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.ellipse(ex, ey, 3.1 * u, 3.9 * u * blinkScale, 0, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
      /* Cejas según expresión */
      const browY = ey - 6.2 * u + (expr === 'sorprendido' ? -1.6 * u : expr === 'enfadado' ? 1.2 * u : 0);
      ctx.lineWidth = 1.0 * u;
      ctx.beginPath();
      if (expr === 'enfadado') { ctx.moveTo(ex - s * 3 * u, browY + 1.6 * u); ctx.lineTo(ex + s * 3 * u, browY - 0.8 * u); }
      else { ctx.moveTo(ex - 3 * u, browY); ctx.quadraticCurveTo(ex, browY - 1.2 * u, ex + 3 * u, browY); }
      ctx.stroke();
    }
    /* Nariz y colorete */
    ctx.strokeStyle = 'rgba(160,100,70,.7)'; ctx.lineWidth = 0.7 * u;
    ctx.beginPath(); ctx.moveTo(0, 4 * u); ctx.lineTo(-0.8 * u, 6.4 * u); ctx.stroke();
    ctx.fillStyle = 'rgba(244,114,182,.35)';
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.ellipse(s * 11 * u, 6 * u, 3.2 * u, 1.7 * u, 0, 0, Math.PI * 2); ctx.fill();
    }
    /* Boca */
    const my = 10.5 * u;
    if (expr === 'enfadado' && anim.mouth < 0.15) {
      ctx.strokeStyle = '#8a4b3a'; ctx.lineWidth = 1.0 * u;
      ctx.beginPath(); ctx.arc(0, my + 3.4 * u, 3.2 * u, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    } else if (anim.mouth < 0.08 && expr !== 'sorprendido') {
      ctx.strokeStyle = '#8a4b3a'; ctx.lineWidth = 1.0 * u; ctx.lineCap = 'round';
      ctx.beginPath();
      if (expr === 'feliz') ctx.arc(0, my - 1 * u, 3.6 * u, Math.PI * 0.15, Math.PI * 0.85);
      else ctx.arc(0, my - 2.4 * u, 3.2 * u, Math.PI * 0.25, Math.PI * 0.75);
      ctx.stroke();
    } else {
      const open = clamp(expr === 'sorprendido' ? Math.max(anim.mouth, 0.45) : anim.mouth, 0.08, 1);
      ctx.fillStyle = '#7c2d3e';
      ctx.beginPath(); ctx.ellipse(0, my + open * 1.6 * u, 3.0 * u, (0.8 + open * 3.4) * u, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e26d8d';
      ctx.beginPath(); ctx.ellipse(0, my + open * 3.4 * u, 2.0 * u, open * 1.5 * u, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillRect(-2.6 * u, my - 0.4 * u, 5.2 * u, 1.1 * u);
    }
    ctx.restore();
  }

  /* ---------- Entradas: micrófono (fallback) y tracking facial ---------- */
  const freq = new Uint8Array(128);
  function micLevel() {
    const src = window.MoonApp && window.MoonApp.sources.get('me');
    if (!src || !src.analyser) return 0;
    src.analyser.getByteFrequencyData(freq);
    let sum = 0; for (let i = 2; i < 40; i++) sum += freq[i];
    return clamp((sum / 38) / 90, 0, 1);
  }

  let landmarker = null, trackingLoading = false, lastTrack = 0;
  async function initTracking() {
    if (landmarker || trackingLoading || !cfg.tracking) return;
    trackingLoading = true;
    setStatus('Cargando seguimiento facial…');
    try {
      const vision = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
      const fileset = await vision.FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
      landmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
          delegate: 'GPU'
        },
        runningMode: 'VIDEO', numFaces: 1
      });
      trackingOk = true;
      setStatus('Seguimiento facial activo (MediaPipe).');
    } catch (e) {
      trackingOk = false;
      setStatus('Sin tracking (no cargó MediaPipe): boca por micrófono y parpadeo automático.');
    }
    trackingLoading = false;
  }

  function trackFace(now) {
    if (!landmarker || !cfg.tracking || now - lastTrack < 80) return; // ~12 fps, ligero
    lastTrack = now;
    const src = window.MoonApp && window.MoonApp.sources.get('me');
    if (!src || src.video.readyState < 2) return;
    let res;
    try { res = landmarker.detectForVideo(src.video, now); } catch (e) { return; }
    const lm = res && res.faceLandmarks && res.faceLandmarks[0];
    if (!lm) return;
    const d = (a, b) => Math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y);
    const faceH = d(10, 152) || 0.3;
    target.mouth = clamp((d(13, 14) / faceH) * 3.2 * (cfg.sens / 100), 0, 1);
    const eyeOpen = (d(159, 145) + d(386, 374)) / 2 / (d(33, 133) || 0.05);
    target.blink = eyeOpen < 0.16 ? 1 : 0;
    if (lm[468] && lm[473]) { // iris: mirada
      target.gazeX = clamp(((lm[468].x - (lm[33].x + lm[133].x) / 2) / (d(33, 133) || 0.05)) * 2.4, -1, 1);
      target.gazeY = clamp(((lm[468].y - (lm[159].y + lm[145].y) / 2) / faceH) * 6, -1, 1);
    }
    target.tilt = clamp(Math.atan2(lm[263].y - lm[33].y, lm[263].x - lm[33].x), -0.45, 0.45);
    target.yaw = clamp(((lm[1].x - (lm[33].x + lm[263].x) / 2) / faceH) * 1.6, -1, 1);
    target.pitch = clamp(((lm[1].y - (lm[33].y + lm[263].y) / 2) / faceH - 0.55) * 1.4, -1, 1);
  }

  function tick(now) {
    requestAnimationFrame(tick);
    trackFace(now);
    if (!trackingOk || !cfg.tracking) {
      target.mouth = clamp(micLevel() * 1.5 * (cfg.sens / 100), 0, 1);
      if (now - lastBlink > nextBlink) { lastBlink = now; nextBlink = 1800 + Math.random() * 2600; }
      target.blink = (now - lastBlink) < 140 ? 1 : 0;
      target.gazeX = Math.sin(now / 2600) * 0.35;
      target.gazeY = Math.sin(now / 3400) * 0.2;
      target.tilt = Math.sin(now / 3000) * 0.045;
      target.yaw = Math.sin(now / 4200) * 0.25;
      target.pitch = 0;
    }
    for (const k of Object.keys(anim)) anim[k] = lerp(anim[k], target[k], k === 'blink' ? 0.55 : 0.35);
    document.querySelectorAll('canvas.vtuber-canvas').forEach((cv) => {
      const r = cv.getBoundingClientRect();
      const w = Math.max(60, Math.round(r.width)), h = Math.max(60, Math.round(r.height));
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      drawAvatar(cv.getContext('2d'), w, h, now);
    });
  }
  requestAnimationFrame(tick);

  /* ---------- Panel VTuber ---------- */
  function setStatus(msg) { const el = $('vtStatus'); if (el) el.textContent = msg; }
  function syncPanel() {
    if (!$('vtPreset')) return;
    $('vtPreset').value = cfg.preset;
    const c = colors();
    $('vtHair').value = c.hair; $('vtEyes').value = c.eyes; $('vtClothes').value = c.clothes;
    $('vtTracking').checked = !!cfg.tracking;
    $('vtSens').value = cfg.sens;
    $('vtUsePng').checked = !!cfg.usePng;
    $('vtHideCam').checked = !!cfg.hideCam;
    document.querySelectorAll('[data-expr]').forEach((b) =>
      b.classList.toggle('active', b.dataset.expr === cfg.expression));
  }
  function setExpression(name) { cfg.expression = name; save(); syncPanel(); }
  function applyHideCam() {
    const chk = $('chkHideCam');
    if (chk && chk.checked !== cfg.hideCam) { chk.checked = cfg.hideCam; chk.dispatchEvent(new Event('change')); }
  }

  function bindPanel() {
    if (!$('vtPreset')) return;
    $('vtPreset').addEventListener('change', (e) => {
      cfg.preset = e.target.value; cfg.hair = cfg.eyes = cfg.clothes = ''; save(); syncPanel();
    });
    for (const [id, field] of [['vtHair', 'hair'], ['vtEyes', 'eyes'], ['vtClothes', 'clothes']]) {
      $(id).addEventListener('input', (e) => { cfg[field] = e.target.value; save(); });
    }
    $('vtTracking').addEventListener('change', (e) => {
      cfg.tracking = e.target.checked; save();
      if (cfg.tracking) initTracking();
      else setStatus('Tracking desactivado: boca por micrófono y parpadeo automático.');
    });
    $('vtSens').addEventListener('input', (e) => { cfg.sens = +e.target.value; save(); });
    $('vtUsePng').addEventListener('change', (e) => { cfg.usePng = e.target.checked; save(); });
    $('vtPngFile').addEventListener('change', () => {
      const file = $('vtPngFile').files[0]; if (!file) return;
      const r = new FileReader();
      r.onload = () => {
        pngImg.src = r.result;
        cfg.usePng = true;
        if (file.size < 1500000) cfg.png = r.result;
        else setStatus('PNG grande: se usa en esta sesión pero no se guarda al recargar.');
        save(); syncPanel();
      };
      r.readAsDataURL(file);
    });
    $('vtHideCam').addEventListener('change', (e) => { cfg.hideCam = e.target.checked; save(); applyHideCam(); });
    document.querySelectorAll('[data-expr]').forEach((b) =>
      b.addEventListener('click', () => setExpression(b.dataset.expr)));
    document.addEventListener('keydown', (e) => {
      const map = { F1: 'normal', F2: 'feliz', F3: 'sorprendido', F4: 'enfadado' };
      if (map[e.key] && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
        e.preventDefault(); setExpression(map[e.key]);
      }
    });
    syncPanel(); applyHideCam();
    if (cfg.tracking) initTracking();
    else setStatus('Boca por micrófono y parpadeo automático (tracking desactivado).');
  }
  bindPanel();

  window.MoonVTuber = {
    /* Para la grabación canvas y el modo salida: dibuja en un rectángulo */
    draw(ctx, x, y, w, h) {
      ctx.save(); ctx.translate(x, y);
      drawAvatar(ctx, w, h, performance.now());
      ctx.restore();
    },
    setExpression,
    isTracking: () => trackingOk && cfg.tracking
  };
})();
