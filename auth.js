'use strict';
/* MoonStream Auth: cuenta LOCAL de este navegador + inicio OAuth oficial con
   Google/YouTube, Twitch y Kick. MoonStream nunca pide la contraseña de esas
   apps: te manda a su web oficial y vuelves con un token temporal que solo
   vive en sessionStorage de este navegador. Los Client ID de Google, Twitch y Kick
   ya vienen metidos (son públicos, nunca el secreto). */
(function () {
  const USERS = 'moonstream-users-v1';
  const OAUTH_CFG = 'moonstream-oauth-config-v1';
  const OAUTH_PENDING = 'moonstream-oauth-pending';
  const load = () => { try { return JSON.parse(localStorage.getItem(USERS) || '{}'); } catch (e) { return {}; } };
  const save = (u) => localStorage.setItem(USERS, JSON.stringify(u));
  const DEFAULT_CFG = {
    googleClientId: '1080340849789-50b7efcro4cgi9lt025j1g7mktkvr1a5.apps.googleusercontent.com',
    twitchClientId: 'v2dm5xs8a0gv8bocie56xclbmgt11z',
    kickClientId: '01MACR3HY3TAC3WX4M4KSBNGVP'
  };
  const loadCfg = () => {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(OAUTH_CFG) || '{}'); } catch (e) { saved = {}; }
    const cfg = Object.assign({}, DEFAULT_CFG);
    for (const k of Object.keys(saved)) if (saved[k]) cfg[k] = saved[k];
    return cfg;
  };
  const sessionUser = () => localStorage.getItem('moonstream-session') || sessionStorage.getItem('moonstream-session') || '';
  const user = sessionUser();
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const redirectUri = () => location.origin + location.pathname;
  window.MS = {
    user,
    key: (base) => base + ':' + (user || 'anon'),
    oauthToken: (prov) => sessionStorage.getItem('moonstream-oauth-token:' + prov) || '',
    oauthConfig: () => loadCfg(),
    async connect(prov) {
      const P = window.__MS_PROVIDERS && window.__MS_PROVIDERS[prov];
      if (!P) throw new Error('Proveedor no válido.');
      const clientId = loadCfg()[P.cfgKey];
      if (!clientId) throw new Error('Falta registrar MoonStream en ' + P.label + ' y pegar su Client ID público en la pantalla de inicio (⚙ Configurar Client IDs). Sin eso, ' + P.label + ' no deja entrar con la cuenta.');
      const pend = { provider: prov, state: rand(16), at: Date.now() };
      sessionStorage.setItem(OAUTH_PENDING, JSON.stringify(pend));
      await P.start(clientId, pend.state, pend);
    },
    logout() {
      localStorage.removeItem('moonstream-session'); sessionStorage.removeItem('moonstream-session');
      for (const k of Object.keys(sessionStorage)) if (k.startsWith('moonstream-oauth-token')) sessionStorage.removeItem(k); sessionStorage.removeItem(OAUTH_PENDING);
      location.reload();
    }
  };
  if (user) for (const b of ['moonstream-obs-v1', 'moonstream-widgets-v1', 'moonstream-live-v1']) {
    if (!localStorage.getItem(window.MS.key(b)) && localStorage.getItem(b))
      localStorage.setItem(window.MS.key(b), localStorage.getItem(b));
  }
  async function hash(salt, pass) {
    if (!crypto.subtle) throw new Error('Este navegador no permite hash seguro aquí: abre MoonStream por HTTPS o localhost.');
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pass));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const rand = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  const PROVIDERS = {
    google: {
      label: 'Google / YouTube', cfgKey: 'googleClientId',
      consoleUrl: 'https://console.cloud.google.com/apis/credentials',
      hint: 'Google Cloud Console → Credenciales → ID de cliente OAuth (aplicación web). Origen JS autorizado: el dominio de esta página. URI de redirección: la de abajo.',
      async start(clientId, state) {
        const p = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri(),
          response_type: 'token', scope: 'openid profile email https://www.googleapis.com/auth/youtube.force-ssl', state, prompt: 'select_account' });
        location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + p;
      },
      async profile(token, clientId) {
        const info = await (await fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(token))).json();
        if (info.aud !== clientId) throw new Error('El token de Google no es para esta app.');
        const me = await (await fetch('https://openidconnect.googleapis.com/v1/userinfo',
          { headers: { Authorization: 'Bearer ' + token } })).json();
        if (!me.sub) throw new Error('Google no devolvió tu perfil.');
        return { id: 'google:' + me.sub, display: me.name || me.email || 'Google', avatar: me.picture || '' };
      }
    },
    twitch: {
      label: 'Twitch', cfgKey: 'twitchClientId',
      consoleUrl: 'https://dev.twitch.tv/console/apps',
      hint: 'Twitch Developer Console → Register Your Application. OAuth Redirect URL: la de abajo. Copia solo el Client ID.',
      async start(clientId, state) {
        const p = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri(),
          response_type: 'token', scope: 'user:read:email channel:read:stream_key', state });
        location.href = 'https://id.twitch.tv/oauth2/authorize?' + p;
      },
      async profile(token, clientId) {
        const r = await (await fetch('https://api.twitch.tv/helix/users',
          { headers: { Authorization: 'Bearer ' + token, 'Client-Id': clientId } })).json();
        const me = r.data && r.data[0];
        if (!me) throw new Error('Twitch no devolvió tu perfil.');
        return { id: 'twitch:' + me.id, display: me.display_name || me.login, avatar: me.profile_image_url || '' };
      }
    },
    kick: {
      label: 'Kick', cfgKey: 'kickClientId',
      consoleUrl: 'https://kick.com/settings/developer',
      hint: 'Kick → Ajustes → Developer → crea tu app. Redirect URI: la de abajo. Copia solo el Client ID; si Kick exige Client Secret para canjear el código, eso necesita backend: nunca pegues el secreto aquí.',
      async start(clientId, state, pending) {
        pending.verifier = rand(32);
        const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pending.verifier)));
        sessionStorage.setItem(OAUTH_PENDING, JSON.stringify(pending));
        const p = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri(),
          response_type: 'code', scope: 'user:read channel:read streamkey:read', state,
          code_challenge: challenge, code_challenge_method: 'S256' });
        location.href = 'https://id.kick.com/oauth/authorize?' + p;
      },
      async profile(code, clientId, pending) {
        const body = new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId,
          redirect_uri: redirectUri(), code, code_verifier: pending.verifier || '' });
        const tok = await (await fetch('https://id.kick.com/oauth/token',
          { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body })).json();
        if (!tok.access_token) throw new Error('Kick no canjeó el código (¿tu app exige Client Secret/backend?). ' + (tok.error_description || tok.error || ''));
        sessionStorage.setItem('moonstream-oauth-token:kick', tok.access_token);
        const r = await (await fetch('https://api.kick.com/public/v1/users',
          { headers: { Authorization: 'Bearer ' + tok.access_token } })).json();
        const me = r.data && r.data[0];
        if (!me) throw new Error('Kick no devolvió tu perfil.');
        return { id: 'kick:' + (me.user_id || me.id), display: me.name || me.username || 'Kick', avatar: me.profile_picture || '' };
      }
    }
  };

  window.__MS_PROVIDERS = PROVIDERS;
  // ¿Volvemos de un proveedor OAuth? (token en # o code en ?)
  const hashP = new URLSearchParams(location.hash.slice(1));
  const queryP = new URLSearchParams(location.search);
  let pending = null;
  try { pending = JSON.parse(sessionStorage.getItem(OAUTH_PENDING) || 'null'); } catch (e) { pending = null; }
  const oauthReturn = pending && (hashP.get('access_token') || queryP.get('code') ||
    hashP.get('error') || queryP.get('error')) ? pending : null;
  if (oauthReturn) { window.__MS_OAUTH_RETURN = true; history.replaceState(null, '', redirectUri()); }

  async function completeOAuth() {
    const prov = PROVIDERS[oauthReturn.provider];
    const state = hashP.get('state') || queryP.get('state');
    sessionStorage.removeItem(OAUTH_PENDING);
    if (hashP.get('error') || queryP.get('error'))
      throw new Error(prov.label + ' canceló el inicio: ' + (hashP.get('error_description') || queryP.get('error_description') || hashP.get('error') || queryP.get('error')));
    if (!state || state !== oauthReturn.state || Date.now() - oauthReturn.at > 10 * 60 * 1000)
      throw new Error('La respuesta de ' + prov.label + ' no coincide con este inicio. Prueba otra vez.');
    const clientId = loadCfg()[prov.cfgKey];
    if (!clientId) throw new Error('Falta el Client ID de ' + prov.label + ' en este navegador.');
    let prof;
    if (oauthReturn.provider === 'kick') {
      prof = await prov.profile(queryP.get('code'), clientId, oauthReturn);
    } else {
      const token = hashP.get('access_token');
      sessionStorage.setItem('moonstream-oauth-token:' + oauthReturn.provider, token);
      prof = await prov.profile(token, clientId);
    }
    const users = load();
    users[prof.id] = { display: prof.display, avatar: prof.avatar, provider: oauthReturn.provider, externalId: prof.id.split(':')[1], created: (users[prof.id] || {}).created || Date.now() };
    save(users);
    localStorage.setItem('moonstream-session', prof.id);
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const chip = document.getElementById('userChip');
    if (oauthReturn) {
      document.body.classList.add('locked');
      const ov = document.createElement('div');
      ov.className = 'auth-overlay';
      ov.innerHTML = '<div class="auth-card"><div style="font-size:40px">🌙</div><h1>MoonStream</h1>' +
        '<p class="muted" id="oauthMsg">Entrando con ' + esc(PROVIDERS[oauthReturn.provider].label) + '…</p></div>';
      document.body.appendChild(ov);
      try { await completeOAuth(); location.reload(); }
      catch (e) {
        document.getElementById('oauthMsg').textContent = e.message;
        const b = document.createElement('button');
        b.textContent = 'Volver al inicio de sesión'; b.className = 'primary';
        b.onclick = () => location.reload();
        ov.querySelector('.auth-card').appendChild(b);
      }
      return;
    }
    if (user) {
      const u = load()[user] || {};
      if (chip) chip.innerHTML = (u.avatar
        ? '<img class="avatar" src="' + esc(u.avatar) + '" alt="">'
        : '<span class="avatar">' + esc((u.display || user).slice(0, 1).toUpperCase()) + '</span>') +
        ' ' + esc(u.display || user) + (u.provider ? ' · ' + esc(PROVIDERS[u.provider] ? PROVIDERS[u.provider].label : u.provider) : '');
      const lo = document.getElementById('btnLogout');
      if (lo) lo.addEventListener('click', () => window.MS.logout());
      return;
    }
    document.body.classList.add('locked');
    const cfg = loadCfg();
    const ov = document.createElement('div');
    ov.className = 'auth-overlay';
    ov.innerHTML = `<div class="auth-card">
      <div class="moon" style="font-size:40px">🌙</div><h1>MoonStream</h1>
      <p class="muted">Entra con tu cuenta de las apps o con una cuenta local.
      Con Google/YouTube, Twitch o Kick te mando a su web oficial: MoonStream
      <b>nunca ve tu contraseña</b>.</p>
      <button class="oauth-btn" data-prov="google">▶ Entrar con Google / YouTube</button>
      <button class="oauth-btn" data-prov="twitch">🟣 Entrar con Twitch</button>
      <button class="oauth-btn" data-prov="kick">🟢 Entrar con Kick</button>
      <details id="oauthCfg"><summary>⚙ Configurar Client IDs (una vez)</summary>
        <p class="muted">Google/YouTube, Twitch y Kick ya vienen configurados: entra directo,
        sin pegar nada. Solo cambia un Client ID si registras tu propia app
        (nunca el secreto ni tu contraseña). URI de redirección registrada:</p>
        <label>URI de redirección <input id="oauthRedirect" type="text" readonly value="${esc(redirectUri())}"></label>
        ${Object.entries(PROVIDERS).map(([k, p]) => `
        <label>${esc(p.label)} Client ID <input id="cfg-${k}" type="text" value="${esc(cfg[p.cfgKey] || '')}" placeholder="Pega el Client ID público"></label>
        <p class="muted"><a href="${p.consoleUrl}" target="_blank" rel="noopener">Registrar app en ${esc(p.label)} ↗</a> · ${esc(p.hint)}</p>`).join('')}
        <button id="oauthCfgSave" class="primary" style="width:100%">Guardar Client IDs</button>
      </details>
      <p class="muted">— o cuenta local de este navegador —</p>
      <div class="seg"><button id="tabLogin" class="active">Iniciar sesión</button><button id="tabRegister">Crear cuenta</button></div>
      <label>Usuario <input id="authUser" type="text" autocomplete="username"></label>
      <label id="authDisplayWrap" class="hidden">Nombre visible <input id="authDisplay" type="text"></label>
      <label>Contraseña <input id="authPass" type="password" autocomplete="current-password"></label>
      <label class="check"><input type="checkbox" id="authRemember" checked> Recordar sesión</label>
      <button id="authGo" class="primary" style="width:100%">Entrar</button>
      <p id="authMsg" class="muted"></p></div>`;
    document.body.appendChild(ov);
    const $ = (id) => document.getElementById(id);
    const msg = $('authMsg');
    $('oauthCfgSave').onclick = () => {
      const c = loadCfg();
      for (const [k, p] of Object.entries(PROVIDERS)) c[p.cfgKey] = $('cfg-' + k).value.trim();
      localStorage.setItem(OAUTH_CFG, JSON.stringify(c));
      msg.textContent = 'Client IDs guardados en este navegador. Ya puedes entrar con las apps.';
    };
    ov.querySelectorAll('.oauth-btn').forEach((btn) => btn.onclick = async () => {
      const prov = PROVIDERS[btn.dataset.prov];
      const clientId = loadCfg()[prov.cfgKey];
      if (!clientId) {
        $('oauthCfg').open = true;
        msg.textContent = 'Primero registra MoonStream en ' + prov.label + ' y pega su Client ID público aquí abajo (una sola vez en este navegador).';
        $('cfg-' + btn.dataset.prov).focus();
        return;
      }
      const pend = { provider: btn.dataset.prov, state: rand(16), at: Date.now() };
      sessionStorage.setItem(OAUTH_PENDING, JSON.stringify(pend));
      try { await prov.start(clientId, pend.state, pend); }
      catch (e) { msg.textContent = e.message; }
    });
    let mode = 'login';
    const setMode = (m) => { mode = m;
      $('tabLogin').classList.toggle('active', m === 'login');
      $('tabRegister').classList.toggle('active', m === 'register');
      $('authDisplayWrap').classList.toggle('hidden', m === 'login');
      $('authGo').textContent = m === 'login' ? 'Entrar' : 'Crear cuenta y entrar'; };
    $('tabLogin').onclick = () => setMode('login');
    $('tabRegister').onclick = () => setMode('register');
    $('authGo').onclick = async () => {
      const name = $('authUser').value.trim().toLowerCase(), pass = $('authPass').value;
      if (!/^[a-z0-9_.-]{3,24}$/.test(name)) { msg.textContent = 'Usuario: 3-24 caracteres (letras, números, _ . -).'; return; }
      if (pass.length < 6) { msg.textContent = 'Contraseña mínimo 6 caracteres.'; return; }
      try {
        const users = load();
        if (mode === 'register') {
          if (users[name]) { msg.textContent = 'Ese usuario ya existe en este navegador.'; return; }
          const s = rand(16);
          users[name] = { salt: s, hash: await hash(s, pass),
            display: $('authDisplay').value.trim() || name, created: Date.now() };
          save(users);
        } else {
          const u = users[name];
          if (!u || (await hash(u.salt, pass)) !== u.hash) { msg.textContent = 'Usuario o contraseña incorrectos.'; return; }
        }
        ($('authRemember').checked ? localStorage : sessionStorage).setItem('moonstream-session', name);
        location.reload();
      } catch (e) { msg.textContent = e.message; }
    };
    $('authPass').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('authGo').click(); });
  });
})();
