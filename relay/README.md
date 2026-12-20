# MoonStream Relay (directo a Twitch, Kick y YouTube)

Un navegador no puede enviar RTMP directamente. Este relay local gratuito
hace de puente: MoonStream le manda tu escena por WebSocket
(`ws://127.0.0.1:8765`, solo tu PC) y el relay la reenvía con **ffmpeg**
a Twitch, Kick, YouTube y/o un RTMP personalizado **a la vez**.

## Requisitos (gratis)

- **Node.js**: https://nodejs.org
- **ffmpeg**: en Windows, `winget install Gyan.FFmpeg`
  (o https://ffmpeg.org/download.html). macOS: `brew install ffmpeg`.
  Linux: `sudo apt install ffmpeg`.

## Uso

1. Windows: doble clic en **`iniciar-relay.bat`** y deja la ventana abierta.
   Mac/Linux: `node relay.js` en esta carpeta.
2. En MoonStream, panel **Directo**: activa Twitch/Kick/YouTube, pega tu
   clave de directo de cada plataforma y pulsa **Iniciar directo**.
3. Para parar: botón **Parar directo** en MoonStream. Cierra el relay
   cuando ya no emitas.

## Seguridad

- Las claves se guardan solo en el `localStorage` de tu navegador y viajan
  únicamente a este relay en tu propio PC (`127.0.0.1`).
- El relay **no guarda las claves en disco ni las imprime** en la consola.
- Nunca compartas tu clave de directo con nadie ni la subas a GitHub.
  Si se filtra, reseteala en el panel de la plataforma.

## Límites honestos

- Tu PC codifica el vídeo (x264 veryfast): en un portátil justo, usa 720p
  y bitrate 3000-4500 kbps en el panel de grabación/directo.
- Emitir a varias plataformas a la vez suma subida: cada destino consume
  el bitrate completo. Con 4500 kbps a 3 sitios necesitas ~14 Mbps de subida.
- Si una plataforma rechaza la clave, las demás siguen (onfail=ignore).
