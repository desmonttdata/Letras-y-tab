import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findLyrics } from './lrclib.js';
import { detectChords } from './chord-detect.js';
import { getCached, setCached } from './cache.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 60 * 1024 * 1024 } });
const PORT = Number(process.env.PORT || 8888);

// Qué falta configurar. El frontend lo usa para mostrar avisos claros.
app.get('/api/config', (_req, res) => {
  res.json({
    spotifyClientId: process.env.SPOTIFY_CLIENT_ID || null,
    spotifyRedirectUri: process.env.SPOTIFY_REDIRECT_URI || `http://127.0.0.1:${PORT}/callback`,
    missing: [!process.env.SPOTIFY_CLIENT_ID && 'SPOTIFY_CLIENT_ID'].filter(Boolean),
  });
});

app.get('/api/lyrics', async (req, res) => {
  const { track, artist, album, duration } = req.query;
  if (!track || !artist) return res.status(400).json({ error: 'Faltan track y artist' });
  try {
    const lyrics = await findLyrics({ track, artist, album, durationSec: Number(duration) || undefined });
    if (!lyrics) return res.status(404).json({ error: 'No encontramos la letra de esta canción' });
    res.json(lyrics);
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

// Acordes ya guardados para una canción.
app.get('/api/chords/:trackId', async (req, res) => {
  try {
    const cached = await getCached(req.params.trackId);
    if (!cached) return res.status(404).json({ error: 'Aún no hay acordes para esta canción' });
    res.json(cached);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Analiza el audio de la canción en este mismo computador y guarda los acordes.
// Spotify no entrega el audio, por eso el archivo lo aporta el usuario.
// El análisis es local: el audio no sale de tu computador y no se guarda.
app.post('/api/chords/:trackId/analyze', upload.single('audio'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Adjunta un archivo de audio (campo "audio")' });
  try {
    const { key, chords } = await detectChords(req.file.buffer);
    if (!chords.length) return res.status(422).json({ error: 'No se detectaron acordes en este audio' });
    const payload = { key, chords, detector: 'local', analyzedAt: new Date().toISOString() };
    await setCached(req.params.trackId, payload);
    res.json(payload);
  } catch (err) {
    res.status(400).json({ error: `No se pudo analizar el audio: ${err.message}` });
  }
});

app.use(express.static(path.join(__dirname, '..', 'public')));
// Spotify vuelve a /callback; la página principal termina el login.
app.get('/callback', (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

app.listen(PORT, '127.0.0.1', () => {
  console.log(`Letras y Tab en http://127.0.0.1:${PORT}`);
});
