'use strict';
/* MoonStream OBS web: escenas, fuentes, modo estudio, mezclador y grabación por escena.
   Los iframes externos no se pueden dibujar en el canvas de grabación (seguridad del
   navegador); todo lo demás sí. RTMP a YouTube sigue necesitando servidor u OBS. */
(function () {
  const $ = (id) => document.getElementById(id);
  const stage = $('stage');
  const KEY = window.MS ? window.MS.key('moonstream-obs-v1') : 'moonstream-obs-v1';
  const uid = () => 's' + Math.random().toString(36).slice(2, 9);
  const esc = (s) => { const d = document.createElement('div'); d.textContent = s == null ? '' : s; return d.innerHTML; };
  /* URLs largas (Streamlabs/StreamElements): nunca recortar. esc() no escapa
     comillas, así que una URL en value="…" se cortaba en la primera comilla;
     el valor se asigna por DOM (propUrl.value) sin pasar por HTML. */
  const clamp = (v, a, b) => Math.min(b, Math.max(a, +v || 0));

  function defItem(type, name, extra) {
    return Object.assign({
      id: uid(), type, name, visible: true, locked: false,
      x: 0, y: 0, w: 100, h: 100, scale: 100, opacity: 100, rotation: 0,
      crop: 0, bright: 100, contrast: 100, sat: 100, blur: 0,
      ref: '', url: '', text: '', color: '#1c191f', fontSize: 42, volume: 100, muted: false
    }, extra || {});
  }
  function defScenes() {
    return [
      { id: uid(), name: 'Juego', items: [
        defItem('screen', 'Pantalla', { ref: 'screen' }),
        defItem('camera', 'Cámara', { ref: 'me', x: 74, y: 68, w: 24, h: 28 })
      ]},
      { id: uid(), name: 'Charlando', items: [
        defItem('color', 'Fondo', { color: '#241b33' }),
        defItem('camera', 'Cámara', { ref: 'me', x: 8, y: 10, w: 55, h: 78 }),
        defItem('text', 'Título', { text: 'Charlando con el chat', x: 66, y: 18, w: 32, h: 16 })
      ]},
      { id: uid(), name: 'Empezando', items: [
        defItem('color', 'Fondo', { color: '#17121f' }),
        defItem('text', 'Texto', { text: 'Empezamos en un momento…', x: 15, y: 38, w: 70, h: 20, fontSize: 54 })
      ]}
    ];
  }

  let state;
  try { state = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { state = null; }
  if (!state || !Array.isArray(state.scenes) || !state.scenes.length) {
    state = { scenes: defScenes(), programId: null, previewId: null, transition: 'fade', studio: false };
    state.programId = state.scenes[0].id; state.previewId = state.scenes[1].id;
  }
  let selectedItemId = null;
  const mediaEls = new Map(); // itemId -> {el, kind} para imagen/vídeo/archivo

  const program = () => state.scenes.find((s) => s.id === state.programId) || state.scenes[0];
  const preview = () => state.scenes.find((s) => s.id === state.previewId) || state.scenes[0];
  /* Guardado a prueba de cuota: el estado puede llevar imágenes data: de hasta
     1,5 MB y localStorage ronda 5 MB por origen. Antes el QuotaExceeded se
     tragaba en silencio y al recargar volvía el estado viejo (URLs de widget
     recortadas -> «Page not found»). Ahora: si no cabe, se persiste una copia
     sin data:/blob: (esas imágenes quedan solo en sesión, como ya se avisa)
     y se verifica la lectura; si aun así falla, se avisa en pantalla. */
  function persistable() {
    const copy = JSON.parse(JSON.stringify(state));
    for (const sc of copy.scenes) for (const it of sc.items) {
      if (typeof it.url === 'string' && (it.url.startsWith('data:') || it.url.startsWith('blob:'))) it.url = '';
    }
    return copy;
  }
  function save() {
    const full = JSON.stringify(state);
    try {
      localStorage.setItem(KEY, full);
      if (localStorage.getItem(KEY) === full) return true;
      throw new Error('readback');
    } catch (e) {
      try {
        const slim = JSON.stringify(persistable());
        localStorage.setItem(KEY, slim);
        if (localStorage.getItem(KEY) === slim) return true;
        throw new Error('readback');
      } catch (e2) {
        const m = $('obsMsg');
        if (m) m.textContent = '⚠ No se pudo guardar la configuración (almacenamiento lleno). Borra imágenes/fuentes grandes y vuelve a pegar la URL.';
        return false;
      }
    }
  }
  /* Otra pestaña con estado viejo no debe sobrescribir este: al cambiar la
     clave fuera, se recarga el estado guardado (salvo editando la URL). */
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || !e.newValue) return;
    if (document.activeElement && document.activeElement.id === 'propUrl') return;
    try {
      const fresh = JSON.parse(e.newValue);
      if (fresh && Array.isArray(fresh.scenes) && fresh.scenes.length) { state = fresh; renderAll(); }
    } catch (err) { /* estado externo ilegible: se conserva el actual */ }
  });

  /* ---------- Capas en el escenario (programa) y vista previa ---------- */
  const sceneLayer = document.createElement('div');
  sceneLayer.id = 'sceneLayer'; sceneLayer.className = 'scene-layer';
  stage.insertBefore(sceneLayer, $('widgetLayer'));
  const previewStage = $('previewStage');

  function liveSource(ref) {
    if (!window.MoonApp) return null;
    if (ref === 'me') return window.MoonApp.sources.get('me') || null;
    if (ref === 'screen') return window.MoonApp.sources.get('screen') || null;
    if (ref === 'guest') {
      for (const s of window.MoonApp.sources.values()) if (!s.mine && s.kind === 'camera') return s;
      return null;
    }
    return window.MoonApp.sources.get(ref) || null;
  }

  function itemStyle(el, it, z) {
    el.style.left = it.x + '%'; el.style.top = it.y + '%';
    el.style.width = it.w + '%'; el.style.height = it.h + '%';
    el.style.opacity = it.opacity / 100;
    el.style.transform = 'rotate(' + it.rotation + 'deg) scale(' + (it.scale / 100) + ')';
    el.style.filter = 'brightness(' + it.bright + '%) contrast(' + it.contrast +
      '%) saturate(' + it.sat + '%) blur(' + it.blur + 'px)';
    el.style.clipPath = it.crop ? 'inset(' + it.crop + '%)' : '';
    el.style.zIndex = z;
    el.style.display = it.visible ? '' : 'none';
  }

  function buildItemEl(it, forPreview) {
    const el = document.createElement('div');
    el.className = 'scene-item type-' + it.type;
    el.dataset.id = it.id;
    if (it.type === 'camera' || it.type === 'screen' || it.type === 'guest') {
      const src = liveSource(it.ref || it.type);
      if (src && !forPreview) {
        el.appendChild(src.tile); // mueve el tile real (con su audio) dentro de la fuente
        src.tile.style.position = 'absolute'; src.tile.style.inset = '0';
      } else if (src && forPreview) {
        const v = document.createElement('video');
        v.autoplay = true; v.playsInline = true; v.muted = true; v.srcObject = src.stream;
        el.appendChild(v);
      } else {
        el.innerHTML = '<div class="scene-ph">' + esc(it.name) + '<small>sin señal todavía</small></div>';
      }
    } else if (it.type === 'image') {
      if (it.url) { const img = document.createElement('img'); img.src = it.url; img.alt = it.name; el.appendChild(img); }
      else el.innerHTML = '<div class="scene-ph">' + esc(it.name) + '</div>';
    } else if (it.type === 'media') {
      let m = mediaEls.get(it.id);
      if (!m && it.url) {
        const v = document.createElement('video');
        v.src = it.url; v.loop = true; v.autoplay = true; v.playsInline = true;
        m = { el: v }; mediaEls.set(it.id, m);
        wireMediaAudio(it, v);
      }
      if (m) { if (forPreview) { const v2 = document.createElement('video'); v2.src = it.url; v2.muted = true; v2.autoplay = true; v2.loop = true; el.appendChild(v2); } else el.appendChild(m.el); }
      else el.innerHTML = '<div class="scene-ph">' + esc(it.name) + '<small>elige un archivo</small></div>';
    } else if (it.type === 'text') {
      const t = document.createElement('div'); t.className = 'scene-text';
      t.textContent = it.text || it.name; t.style.fontSize = it.fontSize + 'px';
      el.appendChild(t);
    } else if (it.type === 'color') {
      el.style.background = it.color;
    } else if (it.type === 'widget') {
      if (it.url) {
        const f = document.createElement('iframe');
        f.setAttribute('src', it.url); f.title = it.name;
        f.setAttribute('allowtransparency', 'true');
        f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups');
        el.appendChild(f);
      } else el.innerHTML = '<div class="scene-ph">' + esc(it.name) + '<small>pega la URL en propiedades</small></div>';
    } else if (it.type === 'chat') {
      el.innerHTML = '<div class="scene-chat"><b>Chat</b>' +
        [...document.querySelectorAll('#chat .msg')].slice(-6).map((m) =>
          '<div>' + esc(m.textContent) + '</div>').join('') + '</div>';
    } else if (it.type === 'vtuber') {
      const cv = document.createElement('canvas');
      cv.className = 'vtuber-canvas'; cv.width = 360; cv.height = 450;
      el.appendChild(cv);
    } else if (it.type === 'alerts') {
      el.innerHTML = '<div class="scene-chat"><b>Alertas integradas</b><div class="muted">Usa los botones de alertas del panel de plugins</div></div>';
    }
    return el;
  }

  function wireMediaAudio(it, videoEl) {
    if (!window.MoonApp || !window.MoonApp.ensureAudio) return;
    try {
      window.MoonApp.ensureAudio();
      const ctx = window.MoonApp.audioCtx(), dest = window.MoonApp.recordDest();
      if (!ctx || !dest || videoEl._wired) return;
      const node = ctx.createMediaElementSource(videoEl);
      const gain = ctx.createGain(); gain.gain.value = it.muted ? 0 : it.volume / 100;
      const analyser = ctx.createAnalyser(); analyser.fftSize = 256;
      node.connect(analyser); node.connect(gain); gain.connect(ctx.destination); gain.connect(dest);
      videoEl._wired = true;
      mediaEls.get(it.id).gain = gain; mediaEls.get(it.id).analyser = analyser;
    } catch (e) { /* el vídeo sigue sonando por el elemento */ }
  }

  function renderSceneInto(layer, scene, forPreview) {
    layer.innerHTML = '';
    scene.items.forEach((it, i) => {
      const el = buildItemEl(it, forPreview);
      itemStyle(el, it, i + 1);
      if (!forPreview && it.id === selectedItemId) el.classList.add('selected');
      layer.appendChild(el);
    });
  }
  function renderProgram() {
    stage.classList.add('obs-mode');
    renderSceneInto(sceneLayer, program(), false);
    if (state.studio && previewStage) renderSceneInto(previewStage, preview(), true);
  }

  /* ---------- Paneles: escenas, fuentes, propiedades, mezclador ---------- */
  function renderScenes() {
    const list = $('sceneList'); list.innerHTML = '';
    state.scenes.forEach((sc, i) => {
      const row = document.createElement('div');
      row.className = 'obs-row' + (sc.id === state.programId ? ' program' : '') +
        (state.studio && sc.id === state.previewId ? ' preview' : '');
      row.innerHTML = '<button class="obs-name" title="Ir a esta escena">' + esc(sc.name) + '</button>' +
        '<small>' + (i + 1) + '</small>' +
        '<button data-a="up" title="Subir">↑</button><button data-a="down" title="Bajar">↓</button>' +
        '<button data-a="dup" title="Duplicar">⧉</button><button data-a="ren" title="Renombrar">✎</button>' +
        '<button data-a="del" title="Eliminar">✕</button>';
      row.querySelector('.obs-name').addEventListener('click', () => selectScene(sc.id));
      row.querySelector('[data-a=up]').addEventListener('click', () => moveScene(i, -1));
      row.querySelector('[data-a=down]').addEventListener('click', () => moveScene(i, 1));
      row.querySelector('[data-a=dup]').addEventListener('click', () => {
        const copy = JSON.parse(JSON.stringify(sc)); copy.id = uid(); copy.name += ' copia';
        copy.items.forEach((it) => { it.id = uid(); });
        state.scenes.splice(i + 1, 0, copy); save(); renderAll();
      });
      row.querySelector('[data-a=ren]').addEventListener('click', () => {
        const n = prompt('Nombre de la escena', sc.name); if (n) { sc.name = n; save(); renderAll(); }
      });
      row.querySelector('[data-a=del]').addEventListener('click', () => {
        if (state.scenes.length <= 1) return;
        state.scenes = state.scenes.filter((s) => s.id !== sc.id);
        if (state.programId === sc.id) state.programId = state.scenes[0].id;
        if (state.previewId === sc.id) state.previewId = state.scenes[0].id;
        save(); renderAll();
      });
      list.appendChild(row);
    });
    $('chkStudio').checked = !!state.studio;
    $('studioBox').classList.toggle('hidden', !state.studio);
    $('transitionSel').value = state.transition;
  }
  function moveScene(i, d) {
    const j = i + d; if (j < 0 || j >= state.scenes.length) return;
    [state.scenes[i], state.scenes[j]] = [state.scenes[j], state.scenes[i]];
    save(); renderAll();
  }
  function selectScene(id) {
    if (state.studio) { state.previewId = id; }
    else transitionTo(id);
    save(); renderAll();
  }
  function transitionTo(id) {
    if (id === state.programId) return;
    const kind = state.transition;
    const swap = () => { state.programId = id; save(); renderAll(); };
    if (kind === 'cut') { swap(); return; }
    stage.classList.remove('trans-fade', 'trans-slide');
    void stage.offsetWidth;
    stage.classList.add(kind === 'slide' ? 'trans-slide' : 'trans-fade');
    setTimeout(swap, 180);
    setTimeout(() => stage.classList.remove('trans-fade', 'trans-slide'), 450);
  }

  function renderSources() {
    const list = $('sourceList'); list.innerHTML = '';
    const scene = state.studio ? preview() : program();
    $('sourceSceneName').textContent = scene.name + (state.studio ? ' (vista previa)' : '');
    [...scene.items].reverse().forEach((it) => {
      const realIdx = scene.items.indexOf(it);
      const row = document.createElement('div');
      row.className = 'obs-row' + (it.id === selectedItemId ? ' selected' : '');
      row.innerHTML = '<button class="obs-name">' + esc(it.name) + '</button><small>' + it.type + '</small>' +
        '<button data-a="eye" title="Mostrar/ocultar">' + (it.visible ? '👁' : '🚫') + '</button>' +
        '<button data-a="lock" title="Bloquear">' + (it.locked ? '🔒' : '🔓') + '</button>' +
        '<button data-a="up" title="Subir capa">↑</button><button data-a="down" title="Bajar capa">↓</button>' +
        '<button data-a="dup" title="Duplicar">⧉</button><button data-a="del" title="Eliminar">✕</button>';
      row.querySelector('.obs-name').addEventListener('click', () => { selectedItemId = it.id; renderAll(); });
      row.querySelector('[data-a=eye]').addEventListener('click', () => { it.visible = !it.visible; save(); renderAll(); });
      row.querySelector('[data-a=lock]').addEventListener('click', () => { it.locked = !it.locked; save(); renderAll(); });
      row.querySelector('[data-a=up]').addEventListener('click', () => moveItem(scene, realIdx, 1));
      row.querySelector('[data-a=down]').addEventListener('click', () => moveItem(scene, realIdx, -1));
      row.querySelector('[data-a=dup]').addEventListener('click', () => {
        const c = JSON.parse(JSON.stringify(it)); c.id = uid(); c.name += ' copia'; c.x += 3; c.y += 3;
        scene.items.splice(realIdx + 1, 0, c); selectedItemId = c.id; save(); renderAll();
      });
      row.querySelector('[data-a=del]').addEventListener('click', () => {
        if (it.locked) return;
        scene.items = scene.items.filter((x) => x.id !== it.id);
        if (selectedItemId === it.id) selectedItemId = null;
        save(); renderAll();
      });
      list.appendChild(row);
    });
  }
  function moveItem(scene, i, d) {
    const j = i + d; if (j < 0 || j >= scene.items.length) return;
    [scene.items[i], scene.items[j]] = [scene.items[j], scene.items[i]];
    save(); renderAll();
  }

  const NUM_FIELDS = [
    ['x', 'Posición X %', -50, 150], ['y', 'Posición Y %', -50, 150],
    ['w', 'Ancho %', 2, 200], ['h', 'Alto %', 2, 200],
    ['scale', 'Escala %', 10, 300], ['opacity', 'Opacidad %', 0, 100],
    ['rotation', 'Rotación °', -180, 180], ['crop', 'Recorte %', 0, 45],
    ['bright', 'Brillo %', 0, 200], ['contrast', 'Contraste %', 0, 200],
    ['sat', 'Saturación %', 0, 300], ['blur', 'Desenfoque px', 0, 20]
  ];
  function selectedItem() {
    const scene = state.studio ? preview() : program();
    return scene.items.find((i) => i.id === selectedItemId) || null;
  }
  function renderProps() {
    const box = $('propsBox'); const it = selectedItem();
    if (!it) { box.innerHTML = '<p class="muted">Selecciona una fuente para editarla.</p>'; return; }
    let html = '<label class="prop">Nombre <input id="propName" type="text" value="' + esc(it.name) + '"></label>';
    if (it.type === 'text') html += '<label class="prop">Texto <input id="propText" type="text" value="' + esc(it.text) + '"></label>' +
      '<label class="prop">Tamaño letra <input id="propFont" type="range" min="14" max="120" value="' + it.fontSize + '"></label>';
    if (it.type === 'color') html += '<label class="prop">Color <input id="propColor" type="color" value="' + esc(it.color) + '"></label>';
    if (it.type === 'image' || it.type === 'widget' || it.type === 'media') {
      html += '<label class="prop">URL <input id="propUrl" type="text" autocomplete="off" spellcheck="false" placeholder="https://…"></label>';
    }
    if (it.type === 'image' || it.type === 'media') {
      html += '<label class="prop">Archivo <input id="propFile" type="file" accept="' +
        (it.type === 'image' ? 'image/*' : 'video/*,audio/*') + '"></label>';
    }
    html += NUM_FIELDS.map(([f, label, min, max]) =>
      '<label class="prop">' + label + ' <span><input type="range" data-f="' + f + '" min="' + min +
      '" max="' + max + '" value="' + it[f] + '"> <b>' + it[f] + '</b></span></label>').join('');
    box.innerHTML = html;
    const upd = () => { save(); renderProgram(); };
    $('propName').addEventListener('input', (e) => { it.name = e.target.value; upd(); renderSources(); });
    const pt = $('propText'); if (pt) pt.addEventListener('input', (e) => { it.text = e.target.value; upd(); });
    const pf = $('propFont'); if (pf) pf.addEventListener('input', (e) => { it.fontSize = +e.target.value; upd(); });
    const pc = $('propColor'); if (pc) pc.addEventListener('input', (e) => { it.color = e.target.value; upd(); });
    const pu = $('propUrl');
    if (pu) {
      pu.value = it.url && !it.url.startsWith('data:') && !it.url.startsWith('blob:') ? it.url : '';
      const setUrl = (e) => { it.url = e.target.value.trim(); mediaEls.delete(it.id); save(); };
      pu.addEventListener('input', setUrl); /* guardar al teclear/pegar, sin esperar a change */
      pu.addEventListener('paste', () => setTimeout(() => { setUrl({ target: pu }); renderProgram(); }, 0));
      pu.addEventListener('blur', (e) => { setUrl(e); renderProgram(); });
      pu.addEventListener('change', (e) => { setUrl(e); renderProgram(); });
    }
    const pfile = $('propFile');
    if (pfile) pfile.addEventListener('change', () => {
      const file = pfile.files[0]; if (!file) return;
      if (it.type === 'image' && file.size < 1500000) {
        const r = new FileReader();
        r.onload = () => { it.url = r.result; upd(); };
        r.readAsDataURL(file);
      } else {
        it.url = URL.createObjectURL(file); mediaEls.delete(it.id); upd();
        if (it.type === 'image') $('obsMsg').textContent = 'Imagen grande: se ve en esta sesión pero no se guarda al recargar.';
      }
    });
    box.querySelectorAll('input[data-f]').forEach((input) => {
      input.addEventListener('input', () => {
        if (it.locked) return;
        it[input.dataset.f] = +input.value;
        input.nextElementSibling.textContent = input.value;
        upd();
      });
    });
  }

  function renderMixer() {
    const box = $('mixerList'); box.innerHTML = '';
    const rows = [];
    if (window.MoonApp) for (const s of window.MoonApp.sources.values()) {
      if (s.stream.getAudioTracks().length) rows.push({ name: s.name, src: s });
    }
    for (const sc of [program()]) for (const it of sc.items) {
      if (it.type === 'media') rows.push({ name: it.name, item: it });
    }
    if (!rows.length) { box.innerHTML = '<p class="muted">Inicia el estudio o comparte pantalla y aquí saldrán los audios.</p>'; return; }
    for (const r of rows) {
      const row = document.createElement('div'); row.className = 'mix-row';
      const vol = r.item ? r.item.volume : Math.round(((r.src.gainRec && r.src.gainRec.gain.value) || 1) * 100);
      const muted = r.item ? r.item.muted : vol === 0;
      row.innerHTML = '<b>' + esc(r.name) + '</b>' +
        '<input type="range" min="0" max="150" value="' + vol + '">' +
        '<button>' + (muted ? '🔇' : '🔊') + '</button><div class="mix-meter"><span></span></div>';
      const slider = row.querySelector('input'), btn = row.querySelector('button');
      const apply = () => {
        const v = muted ? 0 : slider.value / 100;
        if (r.src) { if (r.src.gainOut) r.src.gainOut.gain.value = v; if (r.src.gainRec) r.src.gainRec.gain.value = v; }
        if (r.item) {
          r.item.volume = +slider.value; r.item.muted = muted; save();
          const m = mediaEls.get(r.item.id); if (m && m.gain) m.gain.gain.value = v;
          else if (m) m.el.volume = clamp(v, 0, 1);
        }
      };
      slider.addEventListener('input', apply);
      btn.addEventListener('click', () => {
        if (r.item) r.item.muted = !r.item.muted;
        else slider.value = +slider.value === 0 ? 100 : 0;
        apply(); renderMixer();
      });
      row._analyser = r.src ? r.src.analyser : (mediaEls.get(r.item && r.item.id) || {}).analyser;
      box.appendChild(row);
    }
  }
  setInterval(() => {
    const data = new Uint8Array(128);
    document.querySelectorAll('.mix-row').forEach((row) => {
      if (!row._analyser) return;
      row._analyser.getByteFrequencyData(data);
      let sum = 0; for (let i = 0; i < data.length; i++) sum += data[i];
      row.querySelector('.mix-meter span').style.width = Math.min(100, (sum / data.length) * 1.6) + '%';
    });
  }, 120);

  function renderAll() { renderScenes(); renderSources(); renderProps(); renderMixer(); renderProgram(); }

  /* ---------- Controles ---------- */
  $('btnAddScene').addEventListener('click', () => {
    const sc = { id: uid(), name: 'Escena ' + (state.scenes.length + 1), items: [defItem('color', 'Fondo')] };
    state.scenes.push(sc); selectScene(sc.id);
  });
  $('chkStudio').addEventListener('change', (e) => {
    state.studio = e.target.checked;
    if (state.studio && state.previewId === state.programId) {
      const other = state.scenes.find((s) => s.id !== state.programId);
      if (other) state.previewId = other.id;
    }
    save(); renderAll();
  });
  $('transitionSel').addEventListener('change', (e) => { state.transition = e.target.value; save(); });
  $('btnTransition').addEventListener('click', () => {
    const old = state.programId;
    transitionTo(state.previewId);
    setTimeout(() => { state.previewId = old; save(); renderAll(); }, 500);
  });
  $('btnAddSource').addEventListener('click', () => {
    const type = $('sourceType').value;
    const names = { camera: 'Cámara', screen: 'Pantalla', guest: 'Invitado', image: 'Imagen',
      media: 'Multimedia', text: 'Texto', color: 'Color', widget: 'Widget URL', chat: 'Chat', alerts: 'Alertas', vtuber: 'VTuber' };
    const extra = {};
    if (type === 'camera') extra.ref = 'me';
    if (type === 'screen') extra.ref = 'screen';
    if (type === 'guest') { extra.ref = 'guest'; Object.assign(extra, { x: 68, y: 62, w: 30, h: 34 }); }
    if (type === 'text') Object.assign(extra, { text: 'Texto nuevo', x: 10, y: 80, w: 60, h: 14 });
    if (type === 'widget') Object.assign(extra, { x: 62, y: 4, w: 36, h: 42 });
    if (type === 'chat' || type === 'alerts') Object.assign(extra, { x: 68, y: 8, w: 30, h: 55 });
    if (type === 'vtuber') Object.assign(extra, { x: 70, y: 38, w: 28, h: 60 });
    const it = defItem(type, names[type] || type, extra);
    const scene = state.studio ? preview() : program();
    scene.items.push(it); selectedItemId = it.id; save(); renderAll();
  });
  document.addEventListener('keydown', (e) => {
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    const n = parseInt(e.key, 10);
    if (n >= 1 && n <= state.scenes.length) selectScene(state.scenes[n - 1].id);
    if ((e.key === 't' || e.key === 'T') && state.studio) $('btnTransition').click();
  });

  /* ---------- Grabación: componer la escena activa ---------- */
  function drawItem(ctx, it, W, H) {
    if (!it.visible) return;
    const x = it.x / 100 * W, y = it.y / 100 * H, w = it.w / 100 * W, h = it.h / 100 * H;
    ctx.save();
    ctx.globalAlpha = it.opacity / 100;
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate(it.rotation * Math.PI / 180);
    ctx.scale(it.scale / 100, it.scale / 100);
    ctx.translate(-w / 2, -h / 2);
    ctx.filter = 'brightness(' + it.bright + '%) contrast(' + it.contrast +
      '%) saturate(' + it.sat + '%) blur(' + it.blur + 'px)';
    if (it.crop) { ctx.beginPath(); ctx.rect(w * it.crop / 100, h * it.crop / 100, w * (1 - 2 * it.crop / 100), h * (1 - 2 * it.crop / 100)); ctx.clip(); }
    const cover = (media, mw, mh) => {
      if (!mw || !mh) return;
      const s = Math.max(w / mw, h / mh), dw = mw * s, dh = mh * s;
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
      ctx.drawImage(media, (w - dw) / 2, (h - dh) / 2, dw, dh); ctx.restore();
    };
    if (it.type === 'camera' || it.type === 'screen' || it.type === 'guest') {
      const src = liveSource(it.ref || it.type);
      if (src && src.video.readyState >= 2) cover(src.video, src.video.videoWidth, src.video.videoHeight);
    } else if (it.type === 'image') {
      const img = document.querySelector('.scene-item[data-id="' + it.id + '"] img');
      if (img && img.complete && img.naturalWidth) cover(img, img.naturalWidth, img.naturalHeight);
    } else if (it.type === 'media') {
      const m = mediaEls.get(it.id);
      if (m && m.el.readyState >= 2) cover(m.el, m.el.videoWidth, m.el.videoHeight);
    } else if (it.type === 'color') {
      ctx.fillStyle = it.color; ctx.fillRect(0, 0, w, h);
    } else if (it.type === 'text') {
      ctx.fillStyle = '#fff'; ctx.font = '800 ' + Math.round(it.fontSize * W / 1280) + 'px system-ui';
      ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = 8;
      ctx.fillText(it.text || it.name, 8, Math.min(h - 8, it.fontSize * W / 1280), w - 16);
    } else if (it.type === 'vtuber') {
      if (window.MoonVTuber) window.MoonVTuber.draw(ctx, 0, 0, w, h);
    } else if (it.type === 'chat') {
      ctx.fillStyle = 'rgba(18,14,24,.85)'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#fff'; ctx.font = '600 17px system-ui';
      [...document.querySelectorAll('#chat .msg')].slice(-6).forEach((m, i) =>
        ctx.fillText(m.textContent.slice(0, 44), 12, 30 + i * 26, w - 24));
    }
    /* widget (iframe externo) y alerts: no se dibujan aquí; las alertas integradas
       las dibuja MoonWidgets.draw y los iframes no se pueden capturar. */
    ctx.restore();
  }
  function draw(ctx, W, H) {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    for (const it of program().items) drawItem(ctx, it, W, H);
    const banner = $('banner');
    if (!banner.classList.contains('hidden') && banner.textContent) {
      ctx.fillStyle = '#8b5cf6'; ctx.fillRect(0, H - 56, W, 56);
      ctx.fillStyle = '#fff'; ctx.font = '700 24px system-ui';
      ctx.fillText(banner.textContent, 20, H - 20);
    }
    if (window.MoonWidgets) window.MoonWidgets.draw(ctx, W, H);
  }

  window.MoonOBS = {
    draw,
    onLiveChange() { renderProgram(); renderMixer(); },
    recSettings() {
      const res = ($('recRes') && $('recRes').value) || '1280x720';
      const [w, h] = res.split('x').map(Number);
      return { width: w, height: h,
        fps: +($('recFps') && $('recFps').value) || 30,
        bitrate: (+($('recBitrate') && $('recBitrate').value) || 6) * 1000000 };
    }
  };
  renderAll();
})();
