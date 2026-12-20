'use strict';
/* MoonStream Ajustes tipo OBS, por usuario. Exportar nunca incluye claves. */
(function () {
  const $ = (id) => document.getElementById(id);
  const KEY = window.MS ? window.MS.key('moonstream-settings-v1') : 'moonstream-settings-v1';
  const DEF = { lang: 'es', confirmExit: true, theme: 'morado', baseRes: '1280x720',
    outRes: '1280x720', fps: 30, micId: '', speakerId: '', sampleRate: 48000,
    echo: true, noise: true, recFormat: 'webm', recBitrate: 6, liveBitrate: 4.5,
    keys: { transition: 't', record: 'r', live: 'l', mic: 'm', screen: 'p', scene1: '1', scene2: '2', scene3: '3' } };
  let S = Object.assign({}, DEF);
  try { S = Object.assign({}, DEF, JSON.parse(localStorage.getItem(KEY) || '{}'));
    S.keys = Object.assign({}, DEF.keys, S.keys || {}); } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };
  window.MSSettings = { get: () => S,
    audio: () => ({ echoCancellation: S.echo, noiseSuppression: S.noise,
      ...(S.micId ? { deviceId: { exact: S.micId } } : {}) }) };

  const I18N = { es: { btnStart: 'Iniciar estudio', btnRecord: 'Iniciar grabación', btnSettings: 'Ajustes', btnLogout: 'Salir' },
    en: { btnStart: 'Start studio', btnRecord: 'Start Recording', btnSettings: 'Settings', btnLogout: 'Exit' } };
  function apply() {
    document.documentElement.dataset.theme = S.theme;
    for (const [id, t] of Object.entries(I18N[S.lang] || I18N.es)) { const el = $(id); if (el && !el.classList.contains('recording')) el.textContent = t; }
    if ($('recRes')) $('recRes').value = S.outRes;
    if ($('recFps')) $('recFps').value = String(S.fps);
    if ($('recBitrate')) $('recBitrate').value = S.recBitrate;
  }
  window.addEventListener('beforeunload', (e) => { if (S.confirmExit && window.MS && window.MS.user) { e.preventDefault(); e.returnValue = ''; } });

  const dlg = document.createElement('dialog'); dlg.id = 'settingsDialog'; dlg.className = 'settings-dlg';
  dlg.innerHTML = `<h2>⚙ Ajustes</h2>
  <div class="seg" id="setTabs">${['General','Vídeo','Audio','Salida','Atajos','Avanzado'].map((t,i)=>`<button data-tab="${i}" class="${i?'':'active'}">${t}</button>`).join('')}</div>
  <div class="set-page"><label>Idioma <select id="sLang"><option value="es">Español</option><option value="en">English (textos clave)</option></select></label>
    <label>Tema <select id="sTheme"><option value="morado">Morado</option><option value="oscuro">Oscuro</option><option value="claro">Claro</option></select></label>
    <label class="check"><input type="checkbox" id="sConfirm"> Confirmar al salir</label></div>
  <div class="set-page hidden"><label>Resolución base <select id="sBase"><option>854x480</option><option>1280x720</option><option>1920x1080</option></select></label>
    <label>Resolución salida <select id="sOut"><option>854x480</option><option>1280x720</option><option>1920x1080</option></select></label>
    <label>FPS <select id="sFps"><option>24</option><option>30</option><option>60</option></select></label></div>
  <div class="set-page hidden"><label>Micrófono <select id="sMic"><option value="">Por defecto</option></select></label>
    <label>Altavoz <select id="sSpeaker"><option value="">Por defecto</option></select></label>
    <label>Frecuencia <select id="sRate"><option>44100</option><option>48000</option></select></label>
    <label class="check"><input type="checkbox" id="sEcho"> Cancelación de eco</label>
    <label class="check"><input type="checkbox" id="sNoise"> Supresión de ruido</label>
    <p class="muted">Los nombres de dispositivos salen tras dar permiso de micro. Micro/eco/ruido se aplican al iniciar el estudio; altavoz si el navegador deja (setSinkId).</p></div>
  <div class="set-page hidden"><label>Formato grabación <select id="sFormat"><option value="webm">WebM</option><option value="mp4">MP4 (si el navegador lo soporta)</option></select></label>
    <label>Bitrate grabación Mbps <input id="sRecBr" type="text" inputmode="numeric"></label>
    <label>Bitrate directo Mbps <input id="sLiveBr" type="text" inputmode="numeric"></label></div>
  <div class="set-page hidden" id="setKeys"></div>
  <div class="set-page hidden"><div class="row wrap"><button id="sExport">Exportar configuración JSON</button>
    <label class="file-btn">Importar <input id="sImport" type="file" accept=".json" class="hidden"></label>
    <button id="sReset" class="danger">Restablecer ajustes</button></div>
    <p class="muted">La exportación incluye escenas, fuentes, widgets, destinos y ajustes de tu usuario. <b>Nunca incluye claves de directo.</b></p></div>
  <p id="setMsg" class="muted"></p><button id="sClose" class="primary">Cerrar</button>`;
  document.body.appendChild(dlg);

  const bind = (id, get, set) => { const el = $(id); el.value = get();
    el.addEventListener('change', () => { set(el.type === 'checkbox' ? el.checked : el.value); save(); apply(); }); };
  function fill() {
    $('sLang').value = S.lang; $('sTheme').value = S.theme; $('sConfirm').checked = S.confirmExit;
    $('sBase').value = S.baseRes; $('sOut').value = S.outRes; $('sFps').value = S.fps;
    $('sRate').value = S.sampleRate; $('sEcho').checked = S.echo; $('sNoise').checked = S.noise;
    $('sFormat').value = S.recFormat; $('sRecBr').value = S.recBitrate; $('sLiveBr').value = S.liveBitrate;
    $('setKeys').innerHTML = Object.entries(S.keys).map(([k,v]) =>
      `<label>${k} <button data-key="${k}" class="ghost">${v}</button></label>`).join('') +
      '<p class="muted">Pulsa una tecla y luego la nueva. Escenas 1-9 siguen por defecto.</p>';
    $('setKeys').querySelectorAll('[data-key]').forEach((b) => b.onclick = () => {
      b.textContent = '…pulsa tecla'; const h = (e) => { e.preventDefault();
        S.keys[b.dataset.key] = e.key.toLowerCase(); save(); fill(); document.removeEventListener('keydown', h, true); };
      document.addEventListener('keydown', h, true); });
  }
  bind('sLang', () => S.lang, (v) => S.lang = v); bind('sTheme', () => S.theme, (v) => S.theme = v);
  $('sConfirm').onchange = (e) => { S.confirmExit = e.target.checked; save(); };
  bind('sBase', () => S.baseRes, (v) => S.baseRes = v); bind('sOut', () => S.outRes, (v) => S.outRes = v);
  bind('sFps', () => S.fps, (v) => S.fps = +v); bind('sRate', () => S.sampleRate, (v) => S.sampleRate = +v);
  $('sEcho').onchange = (e) => { S.echo = e.target.checked; save(); };
  $('sNoise').onchange = (e) => { S.noise = e.target.checked; save(); };
  bind('sFormat', () => S.recFormat, (v) => S.recFormat = v);
  bind('sRecBr', () => S.recBitrate, (v) => S.recBitrate = +v || 6);
  bind('sLiveBr', () => S.liveBitrate, (v) => S.liveBitrate = +v || 4.5);
  $('sMic').onchange = (e) => { S.micId = e.target.value; save(); };
  $('sSpeaker').onchange = (e) => { S.speakerId = e.target.value; save();
    document.querySelectorAll('video').forEach((v) => v.setSinkId && v.setSinkId(S.speakerId).catch(() => {})); };
  $('setTabs').addEventListener('click', (e) => { const i = e.target.dataset.tab; if (i == null) return;
    [...$('setTabs').children].forEach((b, j) => b.classList.toggle('active', j === +i));
    document.querySelectorAll('.set-page').forEach((p, j) => p.classList.toggle('hidden', j !== +i)); });
  $('sClose').onclick = () => dlg.close();
  if ($('btnSettings')) $('btnSettings').onclick = async () => { fill(); dlg.showModal();
    try { const devs = await navigator.mediaDevices.enumerateDevices();
      const fillSel = (id, kind, cur) => { $(id).innerHTML = '<option value="">Por defecto</option>' +
        devs.filter((d) => d.kind === kind).map((d) => `<option value="${d.deviceId}">${d.label || kind}</option>`).join(''); $(id).value = cur; };
      fillSel('sMic', 'audioinput', S.micId); fillSel('sSpeaker', 'audiooutput', S.speakerId);
    } catch (e) {} };

  const userKeys = () => ['moonstream-obs-v1','moonstream-widgets-v1','moonstream-live-v1','moonstream-settings-v1']
    .map((b) => window.MS ? window.MS.key(b) : b);
  $('sExport').onclick = () => { const out = {};
    for (const k of userKeys()) { try { out[k] = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) {} }
    const live = Object.keys(out).find((k) => k.includes('live'));
    if (live && out[live]) for (const p of Object.values(out[live])) delete p.key;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
    a.download = 'moonstream-config.json'; a.click(); };
  $('sImport').onchange = async (e) => { try { const data = JSON.parse(await e.target.files[0].text());
      for (const k of userKeys()) if (k in data) localStorage.setItem(k, JSON.stringify(data[k]));
      $('setMsg').textContent = 'Importado. Recargando…'; setTimeout(() => location.reload(), 600);
    } catch (err) { $('setMsg').textContent = 'Archivo no válido.'; } };
  $('sReset').onclick = () => { localStorage.removeItem(KEY); S = Object.assign({}, DEF); save(); fill(); apply();
    $('setMsg').textContent = 'Ajustes restablecidos.'; };

  document.addEventListener('keydown', (e) => {
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || dlg.open) return;
    const k = e.key.toLowerCase(), click = (id) => { const el = $(id); if (el && !el.disabled) el.click(); };
    if (k === S.keys.record) click('btnRecord'); else if (k === S.keys.live) click('btnLive');
    else if (k === S.keys.mic) click('btnMic'); else if (k === S.keys.screen) click('btnScreen');
    else if (k === S.keys.transition) click('btnTransition');
    else ['scene1','scene2','scene3'].forEach((s, i) => { if (k === S.keys[s]) {
      const b = document.querySelectorAll('#sceneList > *')[i]; if (b) b.click(); } });
  });
  fill(); apply();
})();
