# Letras y Tab

Elige una canción de Spotify (o usa la que está sonando) y ve su **letra con los acordes en cifrado americano** (C, Dm, G7, F#m7b5…), resaltando la línea que se canta en este momento. Puedes subir o bajar el tono y ver el diagrama de guitarra de cada acorde.

## Cómo funciona

```
Navegador (public/)                       Servidor Node (server/)
───────────────────                       ──────────────────────
Login Spotify (PKCE, sin secret) ──┐
Buscar canción / "suena ahora"     │      /api/lyrics   → LRCLIB (letras sincronizadas, gratis)
Mostrar letra + acordes  ◄─────────┼────  /api/chords/:id → caché local de acordes (data/)
Seguir el avance de la canción     │      /api/chords/:id/analyze → sube audio a Moises (Music AI)
                                   └────  /api/jobs/:id  → estado del análisis + normaliza acordes
```

- **Spotify** entrega la canción, el artista, la duración y en qué segundo va. No entrega el audio.
- **Letras:** [LRCLIB](https://lrclib.net), base abierta de letras sincronizadas. No necesita clave.
- **Acordes:** [Moises / Music AI](https://music.ai). Como Spotify no comparte el audio, la primera vez que eliges una canción subes tú el archivo (MP3, WAV, M4A). Moises detecta los acordes, la app los pasa a cifrado americano y **los guarda**, así esa canción no se vuelve a analizar.
- La clave de Moises queda solo en el servidor, nunca en el navegador.

## Qué necesitas configurar

Copia `.env.example` a `.env` y completa:

| Variable | Dónde se obtiene | Estado |
|---|---|---|
| `SPOTIFY_CLIENT_ID` | [Spotify Developer Dashboard](https://developer.spotify.com/dashboard): crea una app, marca **Web API** y agrega el Redirect URI `http://127.0.0.1:8888/callback` | ⏳ falta |
| `MUSICAI_API_KEY` | Dashboard de desarrolladores de [Music AI](https://music.ai) (la API de Moises) | ⏳ falta |
| `MUSICAI_CHORDS_WORKFLOW` | En Music AI, crea un workflow con el módulo de acordes (Chords) que reciba `inputUrl`, y copia su *slug* | ⏳ falta |

Notas:
- Spotify ya no acepta `localhost` como redirect; usa `127.0.0.1` tal cual.
- Mientras la app de Spotify esté en "modo desarrollo", solo pueden entrar las cuentas que agregues en *User Management* del dashboard. Revisa en el dashboard los requisitos vigentes de tu cuenta.
- Sin las claves de Moises la app igual muestra letras; solo se desactiva la detección de acordes.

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
- `server/` — Express: proxy de letras, cliente de Music AI y caché de acordes.
- `data/` — acordes ya analizados (no se sube a git).

## Pendiente / próximos pasos

- Confirmar el formato exacto de salida del workflow de acordes de Music AI con una clave real (el parser acepta varios formatos comunes, pero hay que validarlo).
- Desplegar en internet (por ahora corre en tu computador).
