# Letras y Tab

Elige una canción de Spotify (o usa la que está sonando) y ve su **letra con los acordes en cifrado americano** (C, Dm, G7, F#m7b5…), resaltando la línea que se canta en este momento. Puedes subir o bajar el tono y ver el diagrama de guitarra de cada acorde.

## Cómo funciona

```
Navegador (public/)                       Servidor Node (server/)
───────────────────                       ──────────────────────
Login Spotify (PKCE, sin secret) ──┐
Buscar canción / "suena ahora"     │      /api/lyrics   → LRCLIB (letras sincronizadas, gratis)
Mostrar letra + acordes  ◄─────────┼────  /api/chords/:id → caché local de acordes (data/)
Seguir el avance de la canción     │      /api/chords/:id/analyze → detecta acordes en tu computador
                                   └────  /api/jobs/:id  → estado del análisis + normaliza acordes
```

- **Spotify** entrega la canción, el artista, la duración y en qué segundo va. No entrega el audio.
- **Letras:** [LRCLIB](https://lrclib.net), base abierta de letras sincronizadas. No necesita clave.
- **Acordes:** detector **gratuito y de código abierto** incluido en la app (`server/chord-detect.js`), que corre en tu propio computador, sin cuentas ni claves. Como Spotify no comparte el audio, la primera vez que eliges una canción subes tú el archivo (MP3, M4A, WAV, FLAC u OGG). La app detecta los acordes en unos segundos y **los guarda**, así esa canción no se vuelve a analizar.
- Cómo detecta: calcula cuánta energía hay en cada una de las 12 notas cada ~0,2 s, la compara con plantillas de acordes mayores y menores, y suaviza el resultado con un modelo de Markov. También estima la tonalidad.
- Límites: es menos preciso que un servicio pagado como Moises. Detecta acordes **mayores y menores** (no séptimas, sus ni acordes con bajo distinto) y puede confundirse con mezclas muy cargadas o distorsión. Funciona mejor con grabaciones donde se escuche clara la armonía (guitarra, piano).

## Qué necesitas configurar

Copia `.env.example` a `.env` y completa. Es **una sola clave**, la de Spotify; la detección de acordes no necesita ninguna.

| Variable | Dónde se obtiene | Estado |
|---|---|---|
| `SPOTIFY_CLIENT_ID` | [Spotify Developer Dashboard](https://developer.spotify.com/dashboard): crea una app, marca **Web API** y agrega el Redirect URI `http://127.0.0.1:8888/callback` | ⏳ falta |

### Requisitos de Spotify (apps de nivel "Personal")

- **El dueño de la app necesita Spotify Premium.** Sin Premium, Spotify responde 403 a todas las consultas.
- Solo pueden entrar el dueño y hasta **5 personas** agregadas en *User Management* de la app. Cualquier otra cuenta recibe 403 aunque inicie sesión bien.
- Redirect URI: `http://127.0.0.1:8888/callback`, exactamente así (no `localhost`). Se agrega en el dashboard, en *Settings* de la app, sección *Redirect URIs*.
- La app pide un solo permiso: `user-read-currently-playing` (ver qué suena y en qué segundo va).
- Solo usa dos endpoints de la spec Personal: `GET /search` y `GET /me/player/currently-playing`.
- Si Spotify limita las consultas (429), la app espera lo que indica `Retry-After` y reintenta hasta 3 veces. Si la cuota se agota (`QUOTA_EXCEEDED`), deja de consultar a Spotify hasta que recargues la página. Para no gastar cuota, consulta cada 5 s mientras suena y cada 15 s en pausa.
- Uso personal y no comercial. Para uso comercial o más usuarios hay que postular en [developer.spotify.com/business/apply](https://developer.spotify.com/business/apply).

**Logo de Spotify:** las [pautas de diseño](https://developer.spotify.com/personal/documentation/design) piden atribuir con el logo completo (icono + palabra). Descarga el [logo completo](https://developer.spotify.com/images/guidelines/design/2024-spotify-full-logo.zip), descomprímelo y copia la versión **blanca en PNG** como `public/assets/spotify-logo-white.png` (el fondo de la app es oscuro). La app lo muestra con al menos 70 px de ancho y su zona libre alrededor. Mientras no esté, aparece solo el texto "Spotify"; la app nunca dibuja un logo propio.

Otras pautas que ya sigue la app: carátulas sin recortar con bordes redondeados (4 px chicas, 8 px grandes), nombre de canción y artista enlazados a Spotify, enlaces "LISTEN ON SPOTIFY" / "OPEN SPOTIFY", y la interfaz no usa el verde de Spotify.

**Sobre el audio:** sube un archivo tuyo (por ejemplo, un MP3 que compraste). No se usa ni se puede usar audio sacado de Spotify. El audio se analiza en tu computador, no se envía a ningún servicio y no se guarda.

**Qué se guarda:** en `data/chords/` solo los acordes detectados, con el id de la canción como nombre de archivo. En el navegador, el token de sesión y el tono elegido por canción. No se guardan carátulas, nombres ni otro contenido de Spotify.

## Correr en tu computador

Necesitas [Node.js](https://nodejs.org) 20 o superior.

```bash
npm install
cp .env.example .env   # y completa las claves
npm start              # abre http://127.0.0.1:8888
```

Pruebas: `npm test`

## Estructura

- `public/` — la interfaz (HTML + JS sin build).
  - `lib/spotify.js` — login PKCE, búsqueda y "suena ahora".
  - `lib/lrc.js` — lee letras con tiempos (formato LRC).
  - `lib/chords.js` — convierte acordes del detector a cifrado americano.
  - `lib/align.js` — ubica cada acorde sobre la línea de letra que corresponde.
  - `lib/theory.js` — transposición de tono y diagramas de guitarra.
- `server/` — Express: proxy de letras, detector de acordes (`chord-detect.js`) y caché de acordes.
- `data/` — acordes ya analizados (no se sube a git).

## Pendiente / próximos pasos

- Probar el detector con canciones reales y ajustar su sensibilidad.
- Detectar séptimas y acordes con bajo (por ejemplo G/B).
- Permitir corregir a mano un acorde mal detectado.
- Desplegar en internet (por ahora corre en tu computador).
