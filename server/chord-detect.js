// Detección de acordes local y gratuita (sin servicios externos).
//
// Método clásico de "cromagrama + plantillas + HMM":
// 1. Se decodifica el audio (MP3, M4A, WAV, FLAC, OGG…) con audio-decode.
// 2. Se calcula, cada ~0,19 s, cuánta energía hay en cada una de las 12 notas
//    (cromagrama), sumando las frecuencias del espectro de todas las octavas.
// 3. Cada cuadro se compara con plantillas de acordes mayores y menores.
// 4. Un modelo oculto de Markov (Viterbi) suaviza el resultado para que el
//    acorde no salte de un cuadro a otro.
// También estima la tonalidad con los perfiles de Krumhansl.
//
// Es menos preciso que un servicio comercial: detecta tríadas mayores y menores
// (no séptimas ni acordes con bajo distinto).

import decode from 'audio-decode';

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const MINOR_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];

const TARGET_RATE = 11025;
const FRAME = 8192;
const HOP = 2048;
const MIN_FREQ = 60;
const MAX_FREQ = 2000;

export async function detectChords(fileBuffer) {
  const audio = await decode(fileBuffer);
  const mono = toMono(audio);
  const { samples, rate } = downsample(mono, audio.sampleRate);
  return detectFromSamples(samples, rate);
}

// Separado para poder probarlo con audio sintético.
export function detectFromSamples(samples, rate) {
  const frames = chromagram(samples, rate);
  const hopSec = HOP / rate;
  const smoothed = smooth(frames, 3);
  const labels = viterbi(smoothed);
  return { key: estimateKey(frames), chords: toSegments(labels, hopSec, FRAME / rate / 2) };
}

// audio-decode devuelve { channelData: Float32Array[], sampleRate }
// (versiones antiguas devolvían un AudioBuffer; aceptamos ambos).
function toMono(audio) {
  const channels = audio.channelData || Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c));
  if (!channels.length) throw new Error('El archivo no tiene audio');
  const n = channels[0].length;
  const out = new Float32Array(n);
  for (const data of channels) for (let i = 0; i < n; i++) out[i] += data[i] / channels.length;
  return out;
}

// Baja la frecuencia de muestreo promediando bloques (filtro pasa bajos simple).
function downsample(samples, rate) {
  const factor = Math.max(1, Math.round(rate / TARGET_RATE));
  if (factor === 1) return { samples, rate };
  const out = new Float32Array(Math.floor(samples.length / factor));
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    for (let j = 0; j < factor; j++) s += samples[i * factor + j];
    out[i] = s / factor;
  }
  return { samples: out, rate: rate / factor };
}

function chromagram(samples, rate) {
  const window = new Float32Array(FRAME);
  for (let i = 0; i < FRAME; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME - 1));

  // Precalcula a qué nota corresponde cada bin del espectro.
  const binNote = new Int8Array(FRAME / 2).fill(-1);
  for (let k = 1; k < FRAME / 2; k++) {
    const f = (k * rate) / FRAME;
    if (f < MIN_FREQ || f > MAX_FREQ) continue;
    const midi = 69 + 12 * Math.log2(f / 440);
    if (Math.abs(midi - Math.round(midi)) > 0.4) continue;
    binNote[k] = ((Math.round(midi) % 12) + 12) % 12;
  }

  const re = new Float64Array(FRAME);
  const im = new Float64Array(FRAME);
  const frames = [];
  for (let start = 0; start + FRAME <= samples.length; start += HOP) {
    for (let i = 0; i < FRAME; i++) {
      re[i] = samples[start + i] * window[i];
      im[i] = 0;
    }
    fft(re, im);
    const chroma = new Float64Array(12);
    let energy = 0;
    for (let k = 1; k < FRAME / 2; k++) {
      const note = binNote[k];
      if (note < 0) continue;
      const mag = Math.hypot(re[k], im[k]);
      chroma[note] += Math.log1p(mag);
      energy += mag * mag;
    }
    frames.push({ chroma: normalize(chroma), silent: energy < 1e-3 });
  }
  return frames;
}

function normalize(v) {
  const max = Math.max(...v);
  if (max <= 0) return v;
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  // Resta la media para que destaquen las notas presentes sobre el ruido de fondo.
  const out = v.map((x) => Math.max(0, x - mean));
  const norm = Math.hypot(...out) || 1;
  return out.map((x) => x / norm);
}

function smooth(frames, radius) {
  return frames.map((f, i) => {
    const acc = new Float64Array(12);
    let n = 0;
    for (let j = Math.max(0, i - radius); j <= Math.min(frames.length - 1, i + radius); j++) {
      for (let p = 0; p < 12; p++) acc[p] += frames[j].chroma[p];
      n++;
    }
    return { chroma: normalize(acc.map((x) => x / n)), silent: f.silent };
  });
}

// Plantillas: 12 mayores, 12 menores. La fundamental pesa un poco más.
const TEMPLATES = [];
for (let root = 0; root < 12; root++) {
  for (const [quality, intervals] of [['', [0, 4, 7]], ['m', [0, 3, 7]]]) {
    const t = new Float64Array(12);
    intervals.forEach((iv, idx) => (t[(root + iv) % 12] = idx === 0 ? 1.2 : 1));
    const norm = Math.hypot(...t);
    TEMPLATES.push({ name: (quality ? MINOR_NAMES : NOTE_NAMES)[root] + quality, t: t.map((x) => x / norm) });
  }
}
const NO_CHORD = TEMPLATES.length; // estado "sin acorde"

function viterbi(frames) {
  const S = TEMPLATES.length + 1;
  const STAY = Math.log(0.92);
  const MOVE = Math.log(0.08 / (S - 1));
  const BETA = 12; // qué tanto confiar en el parecido con la plantilla

  const emit = (f) => {
    const e = new Float64Array(S);
    for (let s = 0; s < TEMPLATES.length; s++) {
      let dot = 0;
      for (let p = 0; p < 12; p++) dot += f.chroma[p] * TEMPLATES[s].t[p];
      e[s] = f.silent ? -10 : BETA * dot;
    }
    e[NO_CHORD] = f.silent ? 0 : BETA * 0.55;
    return e;
  };

  let score = emit(frames[0] || { chroma: new Float64Array(12), silent: true });
  const back = [];
  for (let i = 1; i < frames.length; i++) {
    const e = emit(frames[i]);
    let best = 0;
    for (let s = 1; s < S; s++) if (score[s] > score[best]) best = s;
    const next = new Float64Array(S);
    const ptr = new Int16Array(S);
    for (let s = 0; s < S; s++) {
      const stay = score[s] + STAY;
      const move = score[best] + MOVE;
      if (stay >= move) {
        next[s] = stay + e[s];
        ptr[s] = s;
      } else {
        next[s] = move + e[s];
        ptr[s] = best;
      }
    }
    back.push(ptr);
    score = next;
  }
  let state = 0;
  for (let s = 1; s < S; s++) if (score[s] > score[state]) state = s;
  const path = [state];
  for (let i = back.length - 1; i >= 0; i--) {
    state = back[i][state];
    path.push(state);
  }
  return path.reverse().map((s) => (s === NO_CHORD ? null : TEMPLATES[s].name));
}

function toSegments(labels, hopSec, offsetSec) {
  const segs = [];
  labels.forEach((chord, i) => {
    const start = Math.max(0, i * hopSec + offsetSec - hopSec / 2);
    const last = segs[segs.length - 1];
    if (last && last.chord === chord) last.end = start + hopSec;
    else segs.push({ start, end: start + hopSec, chord });
  });
  // Une segmentos muy cortos (< 0,6 s) con el anterior.
  const merged = [];
  for (const s of segs) {
    const prev = merged[merged.length - 1];
    if (prev && (s.end - s.start < 0.6 || prev.chord === s.chord)) prev.end = s.end;
    else merged.push({ ...s });
  }
  return merged
    .filter((s) => s.chord)
    .map((s) => ({ start: round(s.start), end: round(s.end), chord: s.chord }));
}

const round = (x) => Math.round(x * 100) / 100;

// Tonalidad: correlación del cromagrama total con los perfiles de Krumhansl.
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function estimateKey(frames) {
  const total = new Float64Array(12);
  for (const f of frames) if (!f.silent) for (let p = 0; p < 12; p++) total[p] += f.chroma[p];
  if (total.every((x) => x === 0)) return null;
  let best = { r: -Infinity, name: null };
  for (let root = 0; root < 12; root++) {
    for (const [profile, label, names] of [[MAJOR_PROFILE, 'mayor', NOTE_NAMES], [MINOR_PROFILE, 'menor', MINOR_NAMES]]) {
      const rotated = Array.from({ length: 12 }, (_, p) => profile[(p - root + 12) % 12]);
      const r = correlation(total, rotated);
      if (r > best.r) best = { r, name: `${names[root]} ${label}` };
    }
  }
  return best.name;
}

function correlation(a, b) {
  const ma = a.reduce((x, y) => x + y, 0) / a.length;
  const mb = b.reduce((x, y) => x + y, 0) / b.length;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < a.length; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return num / Math.sqrt(da * db || 1);
}

// FFT radix-2 en el lugar.
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const a = i + j, b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci;
        const xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}
