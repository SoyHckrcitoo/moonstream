# MoonStream 🌙

Estudio web gratuito para SoyHckrcitoo, con interfaz y flujo tipo OBS Studio:
barra de menús (Archivo/Editar/Ver/Perfil/Colección de escenas/Herramientas/Ayuda),
vista previa grande en el centro, fila inferior de docks (Escenas | Fuentes |
Mezclador de audio | Transiciones de escena | Controles), barra de estado y
docks extra (Chat, Widgets, VTuber, Directo, Invitados) desde Ver/Herramientas.
Sin cuentas de pago ni claves. No es OBS nativo: no carga plugins binarios de
OBS ni emite RTMP sin el relay local o sin OBS en tu PC.

## Cómo abrirla

La cámara, el micro y compartir pantalla exigen un contexto seguro (`https://` o `localhost`).
Abrir el archivo con doble clic (`file://`) puede bloquear la cámara en algunos navegadores.

Opción fácil, en tu PC:

```bash
cd moonstream
python -m http.server 8000
```

Y abre `http://localhost:8000` en Brave/Chrome.

Para que tu amigo entre por el enlace de invitado, la web tiene que estar en una URL pública
con HTTPS (por ejemplo GitHub Pages, gratis) o en la misma red local. El enlace que genera
«Crear sala» usa la misma dirección desde la que abriste la página.

## Qué hace de verdad

- Cámara y micrófono con `getUserMedia` (si no hay cámara, entra solo con micro).
- Compartir pantalla **con audio del sistema** con `getDisplayMedia({audio:true})`:
  elige **Pantalla completa** y marca **Compartir audio** para que se oigan Discord y Roblox a la vez.
  El audio de escritorio está soportado en Chrome/Brave de Windows; si no aparece la casilla,
  que tu amigo entre como invitado por enlace.
- Invitados por enlace con WebRTC P2P vía PeerJS (CDN gratuita, sin clave):
  el invitado entra con cámara y micro, y también puede compartir su pantalla.
- Escenas: solo pantalla, pantalla + cámara y grid. Ocultar cámara y ocultar nombres.
- Chat del estudio entre anfitrión e invitados (canal de datos WebRTC).
- Banners, volumen por fuente y medidores de audio por fuente.
- Grabación local con `MediaRecorder`: compone la escena en un canvas 1280×720,
  mezcla todos los audios y descarga un `.webm` al parar.
- **Modo salida OBS** (botón arriba): escena limpia a pantalla completa, sin paneles
  ni controles de volumen, con los widgets por URL visibles. Captura esa ventana
  con OBS y emite a YouTube desde OBS. Salir con `Esc` o pasando el ratón por la
  esquina superior derecha.

## Qué NO hace (honesto)

- **No emite directo a YouTube.** YouTube recibe por RTMP y eso necesita un servidor
  que convierta el vídeo, o OBS en tu PC. Desde una web sola, gratis y sin servidor, no existe.
  Alternativas: grabar aquí y subir el archivo, o capturar esta ventana con OBS y emitir desde OBS.
- La conexión P2P con invitados puede fallar con NAT muy estricto (haría falta un servidor TURN).
- PeerJS usa su nube pública gratuita de señalización; si cae, los invitados no conectan
  (el resto del estudio sigue funcionando).

## Archivos

- `index.html` — estructura
- `styles.css` — diseño (oscuro, morado del canal, sin degradados)
- `app.js` — toda la lógica

## Plugins / Widgets (Streamlabs y StreamElements)

- **Por URL**: en el panel «Plugins / Widgets» pega la URL de cualquier widget de
  Streamlabs o StreamElements (Alert Box, Chat Box, Event List, Follower/Donation Goal,
  Stream Labels, Now Playing, Countdown, Poll, Leaderboard, Sponsor Banner, Credits o
  personalizado). Se muestra sobre la escena como fuente de navegador, con posición,
  tamaño, opacidad, mostrar/ocultar y eliminar. Se guarda en `localStorage`.
  Ojo: los iframes externos **no salen en la grabación** (el navegador no deja capturar
  webs de otro origen por seguridad); se ven en el estudio y en directo por OBS sí.
- **Copias integradas sin cuenta** (sí salen en la grabación): alertas animadas de prueba
  (seguidor/suscriptor/donación, con sonido opcional), meta con barra editable, lista de
  eventos, chat overlay del estudio, cuenta atrás, encuesta votable, etiquetas
  (último seguidor/suscriptor/donante) y Now Playing manual. Son manuales: sin conectar
  tu cuenta no detectan seguidores reales solos.

## OBS web: escenas y fuentes

- **Escenas**: crear, duplicar, renombrar, eliminar y reordenar; se guardan en
  `localStorage`. Transiciones corte / fundido / deslizar, atajos con teclas `1-9`.
- **Modo estudio**: vista previa + programa con botón **Transición** (tecla `T`).
  En modo estudio editas las fuentes de la vista previa; el programa es lo que
  se ve, se graba y sale en Modo salida OBS.
- **Fuentes por escena** (como OBS): cámara, pantalla compartida con audio,
  invitado, imagen (archivo o URL), vídeo/multimedia (archivo o URL), texto,
  color/fondo, widget por URL (iframe Streamlabs/StreamElements), chat y
  alertas integradas. Cada fuente: ojo mostrar/ocultar, bloqueo, subir/bajar
  capa, duplicar, eliminar, posición X/Y, ancho/alto, escala, opacidad,
  rotación, recorte y filtros (brillo, contraste, saturación, desenfoque).
- **Mezclador de audio** por fuente con volumen, mute y medidores.
- **Grabación** con resolución (480p/720p/1080p), fps (24/30/60) y bitrate
  elegibles; compone la escena activa con sus fuentes. Los widgets por URL
  (iframes externos) no salen en la grabación por seguridad del navegador;
  en Modo salida OBS capturado con OBS sí se ven.
- Sigue sin emitir directo a YouTube: RTMP necesita servidor u OBS en tu PC.

## Directo a Twitch, Kick y YouTube (a la vez)

Un navegador no puede enviar RTMP solo: MoonStream usa un **relay local
gratuito** en `relay/` que recibe tu escena por WebSocket
(`ws://127.0.0.1:8765`) y la reenvía con **ffmpeg** a todas las
plataformas activadas a la vez (tee).

1. Instala Node.js (https://nodejs.org) y ffmpeg
   (Windows: `winget install Gyan.FFmpeg`).
2. Ejecuta `relay/iniciar-relay.bat` y deja la ventana abierta.
3. Panel **Directo**: en Twitch/Kick/YouTube pulsa **Conectar cuenta y
   preparar directo**: entras con tu cuenta en la web oficial de cada app y
   MoonStream prepara el directo solo (YouTube crea la emisión en tu canal
   por su API; Twitch y Kick dan servidor/clave por su API con tu permiso).
   **No pegas ninguna clave.** Solo el RTMP personalizado pide clave manual.
   Ojo honesto: si la API de Kick no devuelve tu clave, esa plataforma toca
   copiarla de su panel; y todo esto exige el Client ID público de cada plataforma
   (Google, Twitch y Kick ya vienen metidos).

Seguridad: la clave que trae la API no se muestra ni se guarda en disco:
vive en tu navegador y viaja solo a tu PC (relay local). El relay no la
guarda ni la imprime. Nunca compartas tu clave de directo ni la subas a GitHub.

Alternativa sin relay: OBS + plugin gratuito **obs-multi-rtmp** capturando
MoonStream en Modo salida OBS.

Límites: tu PC codifica (x264 veryfast); 720p y 3000-4500 kbps en portátil
justo. Cada destino suma subida (3 × 4500 kbps ≈ 14 Mbps).

## Cuenta y ajustes
- Inicio de sesión obligatorio: **con tu cuenta de Google/YouTube, Twitch o Kick**
  (OAuth oficial: te manda a la web de cada app, MoonStream nunca ve tu contraseña)
  o con cuenta **local de este navegador** (usuario + contraseña con sal y SHA-256
  en localStorage, nunca en claro). Sin backend no hay cuentas entre dispositivos:
  tu configuración sigue guardándose en este navegador, por cuenta.
- **Google/YouTube, Twitch y Kick ya vienen configurados** con su Client ID
  público metido en el código: entra directo, sin pegar nada. Solo si registras
  tu propia app, pega su **Client ID público** en «⚙ Configurar Client IDs»
  de la pantalla de inicio (se guarda solo en tu navegador; **nunca** pegues
  el Client Secret, tu contraseña ni tu clave de directo):
  1. **Google/YouTube**: https://console.cloud.google.com/apis/credentials →
     Crear credenciales → ID de cliente OAuth → Aplicación web. Origen JS
     autorizado: `https://soyhckrcitoo.github.io`. URI de redirección:
     `https://soyhckrcitoo.github.io/moonstream/`.
  2. **Twitch**: https://dev.twitch.tv/console/apps → Register Your Application.
     OAuth Redirect URL: `https://soyhckrcitoo.github.io/moonstream/`.
  3. **Kick**: https://kick.com/settings/developer → crea tu app. Redirect URI:
     `https://soyhckrcitoo.github.io/moonstream/`. Kick usa OAuth 2.1 + PKCE;
     si tu app de Kick exige Client Secret para canjear el código, ese paso
     necesita un backend y no se hace desde la web (nunca metas el secreto aquí).
- Los Client ID son públicos (no son secretos): por eso Google, Twitch y Kick pueden
  ir en el código y funcionan para todo el mundo sin configurar nada.
- Escenas, fuentes, widgets, destinos y ajustes se guardan **por usuario**.
- Panel **⚙ Ajustes** tipo OBS: General, Vídeo, Audio, Salida, Atajos y Avanzado (exportar/importar JSON sin claves de directo, restablecer).

## VTuber

Panel **VTuber** y fuente **VTuber** para las escenas: avatar 2D propio dibujado en
canvas (presets Luna/Noche/Rosa/Azul, colores de pelo/ojos/ropa editables) o tu propio
PNG con boca animada simple. Seguimiento facial real con MediaPipe Face Landmarker
(CDN gratuita, ~12 fps para no cargar el PC, desactivable); si no carga o no hay
cámara, la boca se mueve con el volumen del micrófono y parpadea solo. Boca,
parpadeo, mirada, inclinación de cabeza y respiración idle; expresiones
normal/feliz/sorprendido/enfadado con botones o F1-F4. Fondo transparente, sale en
la grabación y en Modo salida OBS, y puedes ocultar tu cámara real y usar solo el
VTuber. Es tracking 2D, no un 3D tipo VTube Studio completo.

## Discord por persona (mute/volumen)

Panel **Ver/Herramientas → Discord por persona**: añade amigos a mano o detecta invitados WebRTC al entrar; cada uno tiene mute y volumen 0-150% independientes sobre su pista (salida y grabación/directo), guardados en este navegador. También admite captura separada y entrada de audio separada por persona. Límite honesto: si Discord entra mezclado con la pantalla, el navegador entrega una sola pista con todos y el juego, y no se puede quitar solo una voz; para eso cada amigo debe entrar por el enlace de invitado o por una pista separada.
