'use strict';
/* MoonStream Widgets: plugins por URL (Streamlabs/StreamElements) + copias integradas.
   Los iframes externos NO se pueden capturar en la grabación canvas por seguridad del
   navegador (origen cruzado); los integrados sí se dibujan en la grabación. */
(function () {
  const $ = (id) => document.getElementById(id);
  const layer = $('widgetLayer'), listEl = $('widgetList');
  const KEY = window.MS ? window.MS.key('moonstream-widgets-v1') : 'moonstream-widgets-v1';
  const POSITIONS = ['top-left','top-center','top-right','center','bottom-left','bottom-center','bottom-right'];
  const PRESETS = {
    'alert-box':'Alert Box','chat-box':'Chat Box','event-list':'Event List',
    'follower-goal':'Follower Goal','donation-goal':'Donation Goal','stream-labels':'Stream Labels',
    'now-playing':'Now Playing','countdown':'Countdown','poll':'Poll','leaderboard':'Leaderboard',
    'sponsor-banner':'Sponsor Banner','credits':'Credits','custom':'Widget personalizado'
  };
  let widgets = [];
  try { widgets = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { widgets = []; }
  let alertQueue = [], alertCurrent = null, alertTimer = null;

  const esc = (s) => { const d = document.createElement('div'); d.textContent = s == null ? '' : s; return d.innerHTML; };
  const uid = () => 'w' + Math.random().toString(36).slice(2, 9);
  function save() {
    const full = JSON.stringify(widgets);
    try {
      localStorage.setItem(KEY, full);
      if (localStorage.getItem(KEY) !== full) throw new Error('readback');
      return true;
    } catch (e) {
      const m = $('widgetMsg');
      if (m) m.textContent = '⚠ No se pudo guardar el widget (almacenamiento lleno). Borra fuentes/imágenes grandes y reinténtalo.';
      return false;
    }
  }

  function builtinHTML(w) {
    const c = w.config || {};
    switch (w.preset) {
      case 'builtin-alert':
        return '<div class="bw-alert" data-alert></div>';
      case 'builtin-goal': {
        const cur = +c.current || 0, tgt = Math.max(1, +c.target || 100);
        const pct = Math.min(100, Math.round(cur / tgt * 100));
        return '<div class="bw-card"><b>' + esc(c.label || 'Meta de seguidores') + '</b>' +
          '<div class="bw-bar"><span style="width:' + pct + '%"></span></div>' +
          '<small>' + cur + ' / ' + tgt + ' (' + pct + '%)</small></div>';
      }
      case 'builtin-events':
        return '<div class="bw-card"><b>Eventos</b>' + ((c.events || []).slice(-6).map((e) =>
          '<div class="bw-ev">' + esc(e) + '</div>').join('') || '<div class="bw-ev">Sin eventos aún</div>') + '</div>';
      case 'builtin-chat':
        return '<div class="bw-card bw-chat"><b>Chat</b>' + ((c.messages || []).slice(-6).map((m) =>
          '<div class="bw-ev"><b>' + esc(m.name) + ':</b> ' + esc(m.text) + '</div>').join('')) + '</div>';
      case 'builtin-countdown': {
        const left = Math.max(0, Math.round(((c.endsAt || 0) - Date.now()) / 1000));
        const mm = String(Math.floor(left / 60)).padStart(2, '0'), ss = String(left % 60).padStart(2, '0');
        return '<div class="bw-card bw-big">' + esc(c.label || 'Empezamos en') + '<br>' + mm + ':' + ss + '</div>';
      }
      case 'builtin-poll': {
        const opts = c.options || ['Sí', 'No'], votes = c.votes || opts.map(() => 0);
        const total = votes.reduce((a, b) => a + b, 0) || 1;
        return '<div class="bw-card bw-poll"><b>' + esc(c.question || '¿Encuesta?') + '</b>' +
          opts.map((o, i) => '<button class="bw-vote" data-vote="' + i + '">' + esc(o) +
            ' — ' + Math.round(votes[i] / total * 100) + '% (' + votes[i] + ')</button>').join('') + '</div>';
      }
      case 'builtin-labels':
        return '<div class="bw-card">' +
          '<div>Último seguidor: <b>' + esc(c.follower || '—') + '</b></div>' +
          '<div>Último suscriptor: <b>' + esc(c.subscriber || '—') + '</b></div>' +
          '<div>Último donante: <b>' + esc(c.donor || '—') + '</b></div></div>';
      case 'builtin-nowplaying':
        return '<div class="bw-card">🎵 <b>' + esc(c.song || 'Sin música') + '</b>' +
          (c.artist ? '<br><small>' + esc(c.artist) + '</small>' : '') + '</div>';
      default: return '<div class="bw-card">' + esc(w.name) + '</div>';
    }
  }

  function renderLayer() {
    layer.innerHTML = '';
    for (const w of widgets) {
      if (!w.visible) continue;
      const el = document.createElement('div');
      el.className = 'widget pos-' + (POSITIONS.includes(w.pos) ? w.pos : 'top-left');
      el.style.opacity = w.opacity == null ? 1 : w.opacity;
      el.style.transform = 'scale(' + (w.scale || 1) + ')';
      el.dataset.id = w.id;
      if (w.kind === 'url') {
        const f = document.createElement('iframe');
        f.setAttribute('src', w.url); f.title = w.name; f.setAttribute('allowtransparency', 'true');
        f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups');
        el.appendChild(f);
      } else {
        el.innerHTML = builtinHTML(w);
        el.querySelectorAll('[data-vote]').forEach((b) => b.addEventListener('click', () => {
          w.config.votes = w.config.votes || (w.config.options || []).map(() => 0);
          w.config.votes[+b.dataset.vote]++; save(); renderLayer();
        }));
        if (w.preset === 'builtin-alert' && alertCurrent) paintAlert(el);
      }
      layer.appendChild(el);
    }
  }

  function paintAlert(root) {
    const box = root.querySelector('[data-alert]'); if (!box || !alertCurrent) return;
    box.innerHTML = '<div class="bw-alert-in">' + esc(alertCurrent.icon) + ' <b>' +
      esc(alertCurrent.name) + '</b><br>' + esc(alertCurrent.text) + '</div>';
  }

  function beep() {
    if (!$('chkAlertSound') || !$('chkAlertSound').checked) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; g.gain.value = 0.12;
      o.connect(g); g.connect(ctx.destination); o.start();
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
      o.stop(ctx.currentTime + 0.5);
    } catch (e) {}
  }

  function pushEvent(text) {
    for (const w of widgets) if (w.preset === 'builtin-events') {
      w.config.events = w.config.events || []; w.config.events.push(text);
      w.config.events = w.config.events.slice(-20);
    }
  }

  function showAlert(type, name, extra) {
    const map = {
      follower: ['💜', '¡Nuevo seguidor!'], subscriber: ['⭐', '¡Nuevo suscriptor!'],
      donation: ['💸', '¡Donación de ' + (extra || '5 €') + '!'], raid: ['🚀', '¡Raid con ' + (extra || '10') + ' viewers!']
    };
    const m = map[type] || map.follower;
    alertQueue.push({ icon: m[0], name: name || 'Alguien', text: m[1] });
    pushEvent(m[0] + ' ' + (name || 'Alguien') + ' — ' + m[1]);
    ensureBuiltin('builtin-alert', 'Alertas (copia)', 'top-center');
    ensureBuiltin('builtin-events', 'Eventos (copia)', 'top-right');
    save();
    if (!alertCurrent) nextAlert(); else renderLayer();
  }
  function nextAlert() {
    alertCurrent = alertQueue.shift() || null;
    renderLayer();
    if (alertCurrent) { beep(); alertTimer = setTimeout(nextAlert, 4500); }
  }

  function ensureBuiltin(preset, name, pos, config) {
    let w = widgets.find((x) => x.preset === preset);
    if (!w) {
      w = { id: uid(), name, kind: 'builtin', preset, pos: pos || 'top-left',
            scale: 1, opacity: 1, visible: true, config: config || {} };
      widgets.push(w);
    } else if (config) { w.config = Object.assign({}, w.config, config); w.visible = true; }
    return w;
  }

  function renderList() {
    listEl.innerHTML = widgets.length ? '' : '<p class="muted">Sin widgets todavía. Añade uno por URL o activa una copia integrada.</p>';
    for (const w of widgets) {
      const row = document.createElement('div'); row.className = 'widget-row';
      row.innerHTML =
        '<b>' + esc(w.name) + '</b> <small>' + (w.kind === 'url' ? 'URL externa' : 'integrado') + '</small>' +
        '<label>Posición <select data-f="pos">' + POSITIONS.map((p) =>
          '<option ' + (p === w.pos ? 'selected' : '') + '>' + p + '</option>').join('') + '</select></label>' +
        '<label>Tamaño <input data-f="scale" type="range" min="50" max="200" value="' + Math.round((w.scale || 1) * 100) + '"></label>' +
        '<label>Opacidad <input data-f="opacity" type="range" min="10" max="100" value="' + Math.round((w.opacity == null ? 1 : w.opacity) * 100) + '"></label>' +
        '<button data-act="toggle">' + (w.visible ? 'Ocultar' : 'Mostrar') + '</button>' +
        '<button data-act="del" class="ghost">Eliminar</button>';
      row.querySelector('[data-f=pos]').addEventListener('change', (e) => { w.pos = e.target.value; save(); renderLayer(); });
      row.querySelector('[data-f=scale]').addEventListener('input', (e) => { w.scale = e.target.value / 100; save(); renderLayer(); });
      row.querySelector('[data-f=opacity]').addEventListener('input', (e) => { w.opacity = e.target.value / 100; save(); renderLayer(); });
      row.querySelector('[data-act=toggle]').addEventListener('click', () => { w.visible = !w.visible; save(); renderLayer(); renderList(); });
      row.querySelector('[data-act=del]').addEventListener('click', () => {
        widgets = widgets.filter((x) => x.id !== w.id); save(); renderLayer(); renderList();
      });
      listEl.appendChild(row);
    }
  }
  function refresh() { renderLayer(); renderList(); }

  /* Añadir widget por URL / preset */
  $('btnAddWidget').addEventListener('click', () => {
    const preset = $('widgetPreset').value;
    const url = $('widgetUrl').value.trim();
    const name = $('widgetName').value.trim() || PRESETS[preset] || 'Widget';
    if (!/^https?:\/\//i.test(url)) {
      $('widgetMsg').textContent = 'Pega la URL https del widget (la de Streamlabs/StreamElements: «Copy URL» / fuente de navegador).';
      return;
    }
    widgets.push({ id: uid(), name, kind: 'url', preset, url,
      pos: $('widgetPos').value, scale: $('widgetScale').value / 100,
      opacity: $('widgetOpacity').value / 100, visible: true, config: {} });
    $('widgetUrl').value = ''; $('widgetMsg').textContent = 'Widget añadido: ' + name;
    save(); refresh();
  });

  /* Copias integradas: controles */
  const on = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };
  on('btnAlertFollower', () => showAlert('follower', $('alertName').value.trim() || 'NuevoSeguidor'));
  on('btnAlertSub', () => showAlert('subscriber', $('alertName').value.trim() || 'NuevoSub'));
  on('btnAlertDonation', () => showAlert('donation', $('alertName').value.trim() || 'Donante', $('alertAmount').value.trim() || '5 €'));
  on('btnGoal', () => {
    ensureBuiltin('builtin-goal', 'Meta (copia)', 'bottom-left', {
      label: $('goalLabel').value.trim() || 'Meta de seguidores',
      current: +$('goalCurrent').value || 0, target: +$('goalTarget').value || 100 });
    save(); refresh();
  });
  on('btnCountdown', () => {
    ensureBuiltin('builtin-countdown', 'Cuenta atrás (copia)', 'center', {
      label: $('countdownLabel').value.trim() || 'Empezamos en',
      endsAt: Date.now() + Math.max(1, +$('countdownMin').value || 5) * 60000 });
    save(); refresh();
  });
  on('btnPoll', () => {
    const opts = $('pollOptions').value.split(',').map((s) => s.trim()).filter(Boolean);
    ensureBuiltin('builtin-poll', 'Encuesta (copia)', 'bottom-right', {
      question: $('pollQuestion').value.trim() || '¿Qué jugamos?',
      options: opts.length >= 2 ? opts : ['Sí', 'No'],
      votes: (opts.length >= 2 ? opts : ['Sí', 'No']).map(() => 0) });
    save(); refresh();
  });
  on('btnLabels', () => {
    ensureBuiltin('builtin-labels', 'Etiquetas (copia)', 'top-left', {
      follower: $('labelFollower').value.trim(), subscriber: $('labelSubscriber').value.trim(),
      donor: $('labelDonor').value.trim() });
    save(); refresh();
  });
  on('btnNowPlaying', () => {
    ensureBuiltin('builtin-nowplaying', 'Now Playing (copia)', 'bottom-left', {
      song: $('npSong').value.trim(), artist: $('npArtist').value.trim() });
    save(); refresh();
  });
  on('btnBuiltinChat', () => { ensureBuiltin('builtin-chat', 'Chat (copia)', 'bottom-right', { messages: [] }); save(); refresh(); });
  on('btnBuiltinEvents', () => { ensureBuiltin('builtin-events', 'Eventos (copia)', 'top-right', { events: [] }); save(); refresh(); });

  /* Cuenta atrás en vivo */
  setInterval(() => {
    if (widgets.some((w) => w.visible && w.preset === 'builtin-countdown')) renderLayer();
  }, 1000);

  /* Dibujo en la grabación canvas: solo integrados (iframes externos, no por seguridad) */
  function posXY(pos, W, H, w, h) {
    const m = 18;
    const x = pos.includes('left') ? m : pos.includes('right') ? W - w - m : (W - w) / 2;
    const y = pos.startsWith('top') ? m : pos.startsWith('bottom') ? H - h - m : (H - h) / 2;
    return [x, y];
  }
  function draw(ctx, W, H) {
    for (const w of widgets) {
      if (!w.visible || w.kind !== 'builtin') continue;
      const c = w.config || {}, s = w.scale || 1;
      ctx.save(); ctx.globalAlpha = w.opacity == null ? 1 : w.opacity;
      const card = (lines, bw) => {
        const bh = 24 + lines.length * 24, [x, y] = posXY(w.pos, W, H, bw * s, bh * s);
        ctx.fillStyle = 'rgba(18,14,24,.85)'; ctx.fillRect(x, y, bw * s, bh * s);
        ctx.strokeStyle = '#8b5cf6'; ctx.strokeRect(x, y, bw * s, bh * s);
        ctx.fillStyle = '#fff'; ctx.font = '600 ' + Math.round(17 * s) + 'px system-ui';
        lines.forEach((t, i) => ctx.fillText(String(t).slice(0, 42), x + 12 * s, y + (28 + i * 24) * s));
        return [x, y, bw * s, bh * s];
      };
      if (w.preset === 'builtin-alert' && alertCurrent) {
        card([alertCurrent.icon + ' ' + alertCurrent.name, alertCurrent.text], 340);
      } else if (w.preset === 'builtin-goal') {
        const cur = +c.current || 0, tgt = Math.max(1, +c.target || 100);
        const [x, y, bw] = card([(c.label || 'Meta') + ': ' + cur + ' / ' + tgt, ''], 320);
        ctx.fillStyle = '#3a3344'; ctx.fillRect(x + 12 * s, y + 40 * s, bw - 24 * s, 12 * s);
        ctx.fillStyle = '#8b5cf6';
        ctx.fillRect(x + 12 * s, y + 40 * s, (bw - 24 * s) * Math.min(1, cur / tgt), 12 * s);
      } else if (w.preset === 'builtin-events') {
        card(['Eventos'].concat((c.events || []).slice(-5)), 320);
      } else if (w.preset === 'builtin-chat') {
        card(['Chat'].concat((c.messages || []).slice(-5).map((m) => m.name + ': ' + m.text)), 340);
      } else if (w.preset === 'builtin-countdown') {
        const left = Math.max(0, Math.round(((c.endsAt || 0) - Date.now()) / 1000));
        card([(c.label || 'Empezamos en') + ' ' +
          String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0')], 300);
      } else if (w.preset === 'builtin-poll') {
        const opts = c.options || [], votes = c.votes || [], total = votes.reduce((a, b) => a + b, 0) || 1;
        card([c.question || 'Encuesta'].concat(opts.map((o, i) =>
          o + ' — ' + Math.round((votes[i] || 0) / total * 100) + '%')), 320);
      } else if (w.preset === 'builtin-labels') {
        card(['Último seguidor: ' + (c.follower || '—'),
              'Último suscriptor: ' + (c.subscriber || '—'),
              'Último donante: ' + (c.donor || '—')], 340);
      } else if (w.preset === 'builtin-nowplaying') {
        card(['🎵 ' + (c.song || 'Sin música') + (c.artist ? ' — ' + c.artist : '')], 340);
      }
      ctx.restore();
    }
  }

  window.MoonWidgets = {
    draw, showAlert,
    onChat(name, text) {
      let changed = false;
      for (const w of widgets) if (w.preset === 'builtin-chat') {
        w.config.messages = w.config.messages || [];
        w.config.messages.push({ name, text });
        w.config.messages = w.config.messages.slice(-30); changed = true;
      }
      if (changed) { save(); renderLayer(); }
    }
  };
  refresh();
})();
