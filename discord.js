'use strict';
/* MoonStream Discord por persona: mute/volumen independiente SOLO cuando cada
   persona llega en su propia pista (invitado WebRTC, captura separada o
   dispositivo de audio separado). Si Discord entra mezclado con la pantalla,
   el navegador entrega una sola pista y no se puede separar una voz. */
(function () {
  const $ = (id) => document.getElementById(id);
  const KEY = window.MS ? window.MS.key('moonstream-discord-people-v1') : 'moonstream-discord-people-v1';
  const uid = () => 'p' + Math.random().toString(36).slice(2, 9);
  const esc = (s) => { const d = document.createElement('div'); d.textContent = s == null ? '' : s; return d.innerHTML; };
  let people = [];
  try { people = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { people = []; }
  if (!Array.isArray(people)) people = [];
  let lastSig = '';

  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(people)); } catch (e) {} };
  const sources = () => window.MoonApp ? [...window.MoonApp.sources.values()] : [];
  const audioSources = () => sources().filter((s) => s.stream && s.stream.getAudioTracks().length);
  const isPersonTrack = (s) => !s.mine || s.id.startsWith('discord-');
  const sourceById = (id) => sources().find((s) => s.id === id) || null;

  function applyPerson(p) {
    const s = p.sourceId && sourceById(p.sourceId);
    if (!s) return false;
    const v = p.muted ? 0 : Math.max(0, Math.min(150, +p.volume || 0)) / 100;
    if (s.gainOut) s.gainOut.gain.value = v;
    if (s.gainRec) s.gainRec.gain.value = v;
    const slider = s.tile && s.tile.querySelector('.vol input');
    if (slider) slider.value = Math.min(100, p.muted ? 0 : +p.volume || 0);
    return true;
  }
  function detectGuests() {
    let changed = false;
    for (const s of audioSources()) {
      if (!isPersonTrack(s) || s.kind === 'screen' && !s.id.startsWith('discord-')) continue;
      let p = people.find((x) => x.sourceId === s.id) ||
        people.find((x) => !x.sourceId && x.name.toLowerCase() === String(s.name).toLowerCase());
      if (!p) {
        p = { id: uid(), name: s.name || 'Invitado', volume: 100, muted: false, sourceId: s.id, manual: false };
        people.push(p); changed = true;
      } else if (p.sourceId !== s.id) { p.sourceId = s.id; changed = true; }
      applyPerson(p);
    }
    if (changed) save();
  }
  function statusFor(p) {
    const s = p.sourceId && sourceById(p.sourceId);
    if (!s) return ['Sin pista separada', 'warn'];
    if (s.id === 'screen') return ['Pantalla mezclada: afecta a todo', 'warn'];
    return ['Pista separada activa', 'ok'];
  }
  function render(force) {
    detectGuests();
    const sig = JSON.stringify(people) + '|' + audioSources().map((s) => s.id + ':' + s.name).join(',');
    if (!force && sig === lastSig) return;
    lastSig = sig;
    const box = $('discordPeople'); if (!box) return;
    const mixed = !!sourceById('screen');
    $('discordMixedWarn').classList.toggle('hidden', !mixed);
    if (!people.length) {
      box.innerHTML = '<p class="muted">Aún no hay personas. Añade un nombre o pasa el enlace de invitado: al entrar, aparecerá aquí con su mute y volumen.</p>';
      return;
    }
    box.innerHTML = '';
    for (const p of people) {
      const [label, cls] = statusFor(p);
      const row = document.createElement('div'); row.className = 'discord-person';
      const opts = ['<option value="">Sin asignar</option>'].concat(audioSources().map((s) =>
        '<option value="' + esc(s.id) + '"' + (p.sourceId === s.id ? ' selected' : '') + '>' +
        esc(s.id === 'screen' ? 'Pantalla (Discord+todo mezclado)' : s.name + ' — pista separada') + '</option>')).join('');
      row.innerHTML =
        '<div class="discord-person-head"><b>' + esc(p.name) + '</b>' +
        '<span class="discord-state ' + cls + '">' + esc(label) + '</span>' +
        '<button data-a="del" title="Quitar persona">✕</button></div>' +
        '<div class="discord-person-controls">' +
        '<button data-a="mute" class="' + (p.muted ? 'muted-on' : '') + '">' + (p.muted ? '🔇 Silenciado' : '🔊 Se oye') + '</button>' +
        '<input data-a="vol" type="range" min="0" max="150" value="' + (+p.volume || 0) + '" title="Volumen de ' + esc(p.name) + '">' +
        '<b>' + (+p.volume || 0) + '%</b></div>' +
        '<label class="prop">Su pista <select data-a="src">' + opts + '</select></label>';
      row.querySelector('[data-a=mute]').addEventListener('click', () => {
        p.muted = !p.muted; save(); applyPerson(p); render(true);
      });
      row.querySelector('[data-a=vol]').addEventListener('input', (e) => {
        p.volume = +e.target.value; if (p.volume > 0) p.muted = false;
        save(); applyPerson(p);
        row.querySelector('.discord-person-controls b').textContent = p.volume + '%';
      });
      row.querySelector('[data-a=src]').addEventListener('change', (e) => {
        p.sourceId = e.target.value; save(); applyPerson(p); render(true);
      });
      row.querySelector('[data-a=del]').addEventListener('click', () => {
        people = people.filter((x) => x.id !== p.id); save(); render(true);
      });
      box.appendChild(row);
    }
  }

  function addManual() {
    const input = $('discordName'); const name = input.value.trim(); if (!name) return;
    if (!people.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      people.push({ id: uid(), name, volume: 100, muted: false, sourceId: '', manual: true }); save();
    }
    input.value = ''; render(true);
  }
  async function addSeparateCapture() {
    const name = $('discordName').value.trim() || 'Discord separado';
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true, systemAudio: 'include' });
      if (!stream.getAudioTracks().length) { $('discordMsg').textContent = 'Esa captura no trae audio: marca «Compartir audio».'; stream.getTracks().forEach((t) => t.stop()); return; }
      const id = 'discord-capture-' + uid();
      window.MoonApp.addSource(id, stream, name, 'screen', false);
      let p = people.find((x) => x.name.toLowerCase() === name.toLowerCase());
      if (!p) { p = { id: uid(), name, volume: 100, muted: false, sourceId: id, manual: true }; people.push(p); }
      p.sourceId = id; save(); applyPerson(p); render(true);
      $('discordMsg').textContent = 'Captura separada añadida para ' + name + ': su mute/volumen ya es independiente.';
    } catch (e) { $('discordMsg').textContent = 'Captura separada cancelada.'; }
  }
  async function refreshDevices() {
    const sel = $('discordDevice'); if (!sel || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
      sel.innerHTML = devs.map((d, i) => '<option value="' + esc(d.deviceId) + '">' +
        esc(d.label || ('Entrada de audio ' + (i + 1))) + '</option>').join('') ||
        '<option value="">Sin entradas detectadas</option>';
    } catch (e) { sel.innerHTML = '<option value="">Sin permiso para ver entradas</option>'; }
  }
  async function addDevice() {
    const sel = $('discordDevice'); const name = $('discordName').value.trim() || 'Persona Discord';
    if (!sel.value) { $('discordMsg').textContent = 'Elige una entrada de audio separada.'; return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: sel.value } } });
      const id = 'discord-device-' + uid();
      window.MoonApp.addSource(id, stream, name, 'camera', false);
      let p = people.find((x) => x.name.toLowerCase() === name.toLowerCase());
      if (!p) { p = { id: uid(), name, volume: 100, muted: false, sourceId: id, manual: true }; people.push(p); }
      p.sourceId = id; save(); applyPerson(p); render(true); refreshDevices();
      $('discordMsg').textContent = 'Entrada separada añadida para ' + name + '.';
    } catch (e) { $('discordMsg').textContent = 'No se pudo abrir esa entrada de audio.'; }
  }

  $('btnDiscordAdd').addEventListener('click', addManual);
  $('discordName').addEventListener('keydown', (e) => { if (e.key === 'Enter') addManual(); });
  $('btnDiscordCapture').addEventListener('click', addSeparateCapture);
  $('btnDiscordDevice').addEventListener('click', addDevice);
  $('btnDiscordInvite').addEventListener('click', () => {
    document.querySelector('[data-dock="dockGuests"]').click();
  });
  setInterval(() => render(false), 700);
  render(true); refreshDevices();
  window.MoonDiscord = { render: () => render(true), people: () => people.slice() };
})();
