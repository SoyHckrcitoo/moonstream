'use strict';
/* MoonStream UI tipo OBS: menús, docks flotantes y barra de estado.
   No toca la lógica de estudio/escenas/directo: solo pulsa los botones
   que ya existen y lee su estado. */
(function () {
  const $ = (id) => document.getElementById(id);
  const click = (id) => { const el = $(id); if (el && !el.disabled) el.click(); };

  /* ---- Menús desplegables ---- */
  const menus = [...document.querySelectorAll('.menu')];
  const closeMenus = () => menus.forEach((m) => m.classList.remove('open'));
  menus.forEach((m) => {
    m.querySelector('.menu-title').addEventListener('click', (e) => {
      e.stopPropagation();
      const was = m.classList.contains('open');
      closeMenus();
      if (!was) { m.classList.add('open'); if (m.dataset.menu === 'coleccion') fillSceneMenu(); }
    });
    m.querySelector('.menu-title').addEventListener('mouseenter', () => {
      if (menus.some((x) => x.classList.contains('open'))) { closeMenus(); m.classList.add('open'); }
    });
  });
  document.addEventListener('click', closeMenus);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });

  /* Colección de escenas: refleja la lista real del dock Escenas */
  function fillSceneMenu() {
    const drop = $('menuScenes'); if (!drop) return;
    drop.querySelectorAll('[data-scene-idx]').forEach((b) => b.remove());
    document.querySelectorAll('#sceneList .obs-name').forEach((nameBtn, i) => {
      const b = document.createElement('button');
      b.dataset.sceneIdx = i;
      b.textContent = (i + 1) + '. ' + nameBtn.textContent;
      b.addEventListener('click', () => { nameBtn.click(); closeMenus(); });
      drop.appendChild(b);
    });
  }

  /* ---- Docks flotantes / chat ---- */
  let zTop = 55;
  function toggleDock(id) {
    const d = $(id); if (!d) return;
    d.classList.toggle('hidden');
    if (!d.classList.contains('hidden')) d.style.zIndex = ++zTop;
  }
  document.querySelectorAll('[data-dock]').forEach((b) =>
    b.addEventListener('click', () => { toggleDock(b.dataset.dock); closeMenus(); }));
  document.querySelectorAll('[data-close]').forEach((b) =>
    b.addEventListener('click', () => $(b.dataset.close).classList.add('hidden')));
  document.querySelectorAll('.float-dock').forEach((d) => {
    d.addEventListener('mousedown', () => { d.style.zIndex = ++zTop; });
    const head = d.querySelector('.dock-head');
    head.addEventListener('mousedown', (e) => {
      if (e.target.closest('.dock-close')) return;
      const r = d.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      d.style.left = r.left + 'px'; d.style.top = r.top + 'px'; d.style.right = 'auto';
      const move = (ev) => {
        d.style.left = Math.max(0, Math.min(innerWidth - 80, ev.clientX - dx)) + 'px';
        d.style.top = Math.max(0, Math.min(innerHeight - 40, ev.clientY - dy)) + 'px';
      };
      const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); };
      addEventListener('mousemove', move); addEventListener('mouseup', up);
    });
  });

  /* ---- Acciones de menú ---- */
  const actions = {
    live: () => click('btnLive'),
    record: () => click('btnRecord'),
    output: () => click('btnOutput'),
    youtube: () => click('btnYoutube'),
    settings: () => click('btnSettings'),
    logout: () => click('btnLogout'),
    'add-scene': () => click('btnAddScene'),
    'add-source': () => click('btnAddSource'),
    'copy-link': () => click('btnCopy'),
    studio: () => toggleStudio(),
    names: () => { const c = $('chkNames'); if (c) { c.checked = !c.checked; c.dispatchEvent(new Event('change')); } },
    about: () => { const d = $('aboutDialog'); if (d) d.showModal(); },
    keys: () => alert('Atajos de MoonStream:\n\n1-9 · Cambiar de escena\nT · Transición (modo estudio)\nR · Grabar · L · Directo · M · Micro · P · Pantalla\nF1-F4 · Expresiones VTuber\nEsc · Salir del modo salida OBS\n\nSe pueden cambiar en Ajustes → Atajos.')
  };
  document.querySelectorAll('[data-act]').forEach((b) =>
    b.addEventListener('click', () => { closeMenus(); (actions[b.dataset.act] || (() => {}))(); }));
  const closeAbout = $('btnCloseAbout');
  if (closeAbout) closeAbout.addEventListener('click', () => $('aboutDialog').close());

  /* ---- Modo estudio: botón de Controles sincronizado con el checkbox ---- */
  function toggleStudio() {
    const c = $('chkStudio'); if (!c) return;
    c.checked = !c.checked;
    c.dispatchEvent(new Event('change'));
  }
  const btnStudio = $('btnStudioMode');
  if (btnStudio) btnStudio.addEventListener('click', toggleStudio);
  setInterval(() => {
    const on = $('chkStudio') && $('chkStudio').checked;
    if (btnStudio) btnStudio.classList.toggle('recording', !!on);
    const lbl = $('programLabel');
    if (lbl) lbl.classList.toggle('hidden', !on);
  }, 400);

  /* ---- Barra de estado: fps/CPU estimados de la interfaz, bitrate y relojes ---- */
  let frames = 0, lastT = performance.now(), fps = 0, frameMs = 0;
  (function loop(t) {
    frames++;
    if (t - lastT >= 1000) {
      fps = Math.round(frames * 1000 / (t - lastT));
      frameMs = (t - lastT) / frames;
      frames = 0; lastT = t;
    }
    requestAnimationFrame(loop);
  })(performance.now());

  const fmt = (s) => [s / 3600, s / 60 % 60, s % 60]
    .map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');
  let recStart = 0, liveStart = 0;
  setInterval(() => {
    const rec = $('btnRecord') && $('btnRecord').classList.contains('recording');
    const live = $('btnLive') && $('btnLive').classList.contains('recording');
    if (rec && !recStart) recStart = Date.now(); if (!rec) recStart = 0;
    if (live && !liveStart) liveStart = Date.now(); if (!live) liveStart = 0;
    const sbRec = $('sbRec'), sbLive = $('sbLive');
    if (sbRec) { sbRec.textContent = '⏺ ' + fmt(recStart ? (Date.now() - recStart) / 1000 : 0); sbRec.classList.toggle('on', !!rec); }
    if (sbLive) { sbLive.textContent = '🔴 ' + fmt(liveStart ? (Date.now() - liveStart) / 1000 : 0); sbLive.classList.toggle('on', !!live); }
    const sbFps = $('sbFps'); if (sbFps) sbFps.textContent = fps + ' fps';
    /* CPU estimada: cuánto del presupuesto de 60 fps consume cada frame de UI */
    const sbCpu = $('sbCpu');
    if (sbCpu) sbCpu.textContent = 'CPU ' + Math.min(99, Math.max(1, Math.round(frameMs / 16.7 * 18))) + '%';
    const br = parseFloat(($('recBitrate') || {}).value) || 0;
    const sbBr = $('sbBitrate');
    if (sbBr) sbBr.textContent = Math.round(br * 1000) + ' kbps';
    const res = ($('recRes') || {}).value || '1280x720';
    const sbRes = $('sbRes'); if (sbRes) sbRes.textContent = res.replace('x', '×');
  }, 500);
})();
