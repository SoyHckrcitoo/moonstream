'use strict';
/* MoonStream Auth: cuenta LOCAL de este navegador (sin backend no hay cuentas
   entre dispositivos). Contraseña con sal + SHA-256, nunca en claro. */
(function () {
  const USERS = 'moonstream-users-v1';
  const load = () => { try { return JSON.parse(localStorage.getItem(USERS) || '{}'); } catch (e) { return {}; } };
  const save = (u) => localStorage.setItem(USERS, JSON.stringify(u));
  const sessionUser = () => localStorage.getItem('moonstream-session') || sessionStorage.getItem('moonstream-session') || '';
  const user = sessionUser();
  window.MS = {
    user,
    key: (base) => base + ':' + (user || 'anon'),
    logout() { localStorage.removeItem('moonstream-session'); sessionStorage.removeItem('moonstream-session'); location.reload(); }
  };
  // Migrar config antigua (sin usuario) a la cuenta al primer login
  if (user) for (const b of ['moonstream-obs-v1','moonstream-widgets-v1','moonstream-live-v1']) {
    if (!localStorage.getItem(window.MS.key(b)) && localStorage.getItem(b))
      localStorage.setItem(window.MS.key(b), localStorage.getItem(b));
  }
  async function hash(salt, pass) {
    if (!crypto.subtle) throw new Error('Este navegador no permite hash seguro aquí: abre MoonStream por HTTPS o localhost.');
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pass));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const salt = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

  document.addEventListener('DOMContentLoaded', () => {
    const chip = document.getElementById('userChip');
    if (user) {
      const u = load()[user] || {};
      if (chip) chip.innerHTML = '<span class="avatar">' + (u.display || user).slice(0, 1).toUpperCase() +
        '</span> ' + (u.display || user);
      const lo = document.getElementById('btnLogout');
      if (lo) lo.addEventListener('click', () => window.MS.logout());
      return;
    }
    document.body.classList.add('locked');
    const ov = document.createElement('div');
    ov.className = 'auth-overlay';
    ov.innerHTML = `<div class="auth-card">
      <div class="moon" style="font-size:40px">🌙</div><h1>MoonStream</h1>
      <p class="muted">Inicia sesión para usar el estudio. Cuenta <b>local de este navegador</b>:
      sin servidor no hay cuentas reales entre dispositivos. Tu contraseña se guarda con sal y SHA-256, nunca en claro.</p>
      <div class="seg"><button id="tabLogin" class="active">Iniciar sesión</button><button id="tabRegister">Crear cuenta</button></div>
      <label>Usuario <input id="authUser" type="text" autocomplete="username"></label>
      <label id="authDisplayWrap" class="hidden">Nombre visible <input id="authDisplay" type="text"></label>
      <label>Contraseña <input id="authPass" type="password" autocomplete="current-password"></label>
      <label class="check"><input type="checkbox" id="authRemember" checked> Recordar sesión</label>
      <button id="authGo" class="primary" style="width:100%">Entrar</button>
      <p id="authMsg" class="muted"></p></div>`;
    document.body.appendChild(ov);
    let mode = 'login';
    const $ = (id) => document.getElementById(id);
    const setMode = (m) => { mode = m;
      $('tabLogin').classList.toggle('active', m === 'login');
      $('tabRegister').classList.toggle('active', m === 'register');
      $('authDisplayWrap').classList.toggle('hidden', m === 'login');
      $('authGo').textContent = m === 'login' ? 'Entrar' : 'Crear cuenta y entrar'; };
    $('tabLogin').onclick = () => setMode('login');
    $('tabRegister').onclick = () => setMode('register');
    $('authGo').onclick = async () => {
      const name = $('authUser').value.trim().toLowerCase(), pass = $('authPass').value;
      const msg = $('authMsg');
      if (!/^[a-z0-9_.-]{3,24}$/.test(name)) { msg.textContent = 'Usuario: 3-24 caracteres (letras, números, _ . -).'; return; }
      if (pass.length < 6) { msg.textContent = 'Contraseña mínimo 6 caracteres.'; return; }
      try {
        const users = load();
        if (mode === 'register') {
          if (users[name]) { msg.textContent = 'Ese usuario ya existe en este navegador.'; return; }
          const s = salt();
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
