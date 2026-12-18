import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findLyrics } from './lrclib.js';
import { musicAiConfigured, uploadAudio, createChordsJob, getJob, readChordsResult } from './musicai.js';
import { getCached, setCached } from './cache.js';
import { normalizeChordEvents } from '../public/lib/chords.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 60 * 1024 * 1024 } });
const PORT = Number(process.env.PORT || 8888);

// Qué falta configurar. El frontend lo usa para mostrar avisos claros.
app.get('/api/config', (_req, res) => {
  res.json({
    spotifyClientId: process.env.SPOTIFY_CLIENT_ID || null,
    spotifyRedirectUri: process.env.SPOTIFY_REDIRECT_URI || `http://127.0.0.1:${PORT}/callback`,
    musicAiReady: musicAiConfigured(),
    missing: [
      !process.env.SPOTIFY_CLIENT_ID && 'SPOTIFY_CLIENT_ID',
      !process.env.MUSICAI_API_KEY && 'MUSICAI_API_KEY',
      !process.env.MUSICAI_CHORDS_WORKFLOW && 'MUSICAI_CHORDS_WORKFLOW',
    ].filter(Boolean),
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

// Sube el audio de la canción y empieza el análisis con Moises.
// Spotify no entrega el audio, por eso el archivo lo aporta el usuario.
app.post('/api/chords/:trackId/analyze', upload.single('audio'), async (req, res) => {
  if (!musicAiConfigured()) {
    return res.status(503).json({ error: 'Falta configurar MUSICAI_API_KEY y MUSICAI_CHORDS_WORKFLOW en .env' });
  }
  if (!req.file) return res.status(400).json({ error: 'Adjunta un archivo de audio (campo "audio")' });
  try {
    const url = await uploadAudio(req.file.buffer, req.file.mimetype);
    const jobId = await createChordsJob(url, `chords ${req.params.trackId}`);
    res.json({ jobId });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

// Estado del análisis. Cuando termina, normaliza los acordes y los guarda.
app.get('/api/jobs/:jobId', async (req, res) => {
  try {
    const job = await getJob(req.params.jobId);
    if (job.status !== 'SUCCEEDED') {
      return res.json({ status: job.status, error: job.error || null });
    }
    const { raw, key } = await readChordsResult(job.result);
    const chords = normalizeChordEvents(raw);
    const payload = { status: 'SUCCEEDED', key, chords, analyzedAt: new Date().toISOString() };
    const trackId = req.query.trackId;
    if (trackId) await setCached(String(trackId), payload);
    res.json(payload);
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

app.use(express.static(path.join(__dirname, '..', 'public')));
// Spotify vuelve a /callback; la página principal termina el login.
app.get('/callback', (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

app.listen(PORT, '127.0.0.1', () => {
  console.log(`Letras y Tab en http://127.0.0.1:${PORT}`);
});
