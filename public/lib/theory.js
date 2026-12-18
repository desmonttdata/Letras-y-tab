// Teoría básica para guitarra: transponer acordes y obtener su digitación.

const SHARP_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const NOTE_INDEX = {
  C: 0, 'B#': 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, Fb: 4, F: 5, 'E#': 5,
  'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11,
};

// "F#m7/C#" -> { root: 'F#', suffix: 'm7', bass: 'C#' }
export function parseChord(chord) {
  const m = String(chord).match(/^([A-G][#b]?)([^/]*)(?:\/([A-G][#b]?))?$/);
  if (!m) return null;
  return { root: m[1], suffix: m[2], bass: m[3] || null };
}

// Para acordes menores y notas del bajo se usa G# en vez de Ab (G#m, E/G#),
// que es como suelen escribirse en cancioneros.
function shiftNote(note, semitones, preferSharp = false) {
  const i = NOTE_INDEX[note];
  if (i == null) return note;
  const j = (((i + semitones) % 12) + 12) % 12;
  return preferSharp && j === 8 ? 'G#' : SHARP_NAMES[j];
}

// Sube o baja un acorde en semitonos. Usa la escritura más común en guitarra
// (C#, Eb, F#, Ab, Bb).
export function transposeChord(chord, semitones) {
  const p = parseChord(chord);
  if (!p) return chord;
  if (((semitones % 12) + 12) % 12 === 0) return chord;
  const minor = /^m(?!aj)/.test(p.suffix);
  return shiftNote(p.root, semitones, minor) + p.suffix + (p.bass ? `/${shiftNote(p.bass, semitones, true)}` : '');
}

// ── Digitaciones ──────────────────────────────────────────────
// Cada digitación: trastes de la 6.ª cuerda (Mi grave) a la 1.ª (Mi agudo).
// null = cuerda que no se toca, 0 = al aire.

const OPEN = {
  C: [null, 3, 2, 0, 1, 0], C7: [null, 3, 2, 3, 1, 0], Cmaj7: [null, 3, 2, 0, 0, 0], Cadd9: [null, 3, 2, 0, 3, 0],
  D: [null, null, 0, 2, 3, 2], Dm: [null, null, 0, 2, 3, 1], D7: [null, null, 0, 2, 1, 2], Dm7: [null, null, 0, 2, 1, 1],
  Dmaj7: [null, null, 0, 2, 2, 2], Dsus2: [null, null, 0, 2, 3, 0], Dsus4: [null, null, 0, 2, 3, 3],
  E: [0, 2, 2, 1, 0, 0], Em: [0, 2, 2, 0, 0, 0], E7: [0, 2, 0, 1, 0, 0], Em7: [0, 2, 0, 0, 0, 0], Esus4: [0, 2, 2, 2, 0, 0],
  Fmaj7: [null, null, 3, 2, 1, 0],
  G: [3, 2, 0, 0, 0, 3], G7: [3, 2, 0, 0, 0, 1], Gmaj7: [3, 2, 0, 0, 0, 2],
  A: [null, 0, 2, 2, 2, 0], Am: [null, 0, 2, 2, 1, 0], A7: [null, 0, 2, 0, 2, 0], Am7: [null, 0, 2, 0, 1, 0],
  Amaj7: [null, 0, 2, 1, 2, 0], Asus2: [null, 0, 2, 2, 0, 0], Asus4: [null, 0, 2, 2, 3, 0],
  B7: [null, 2, 1, 2, 0, 2],
};

// Formas móviles relativas al traste de la cejilla (forma de Mi y forma de La).
const E_SHAPE = {
  '': [0, 2, 2, 1, 0, 0], m: [0, 2, 2, 0, 0, 0], 7: [0, 2, 0, 1, 0, 0], m7: [0, 2, 0, 0, 0, 0],
  maj7: [0, null, 1, 1, 0, null], sus4: [0, 2, 2, 2, 0, 0], 5: [0, 2, 2, null, null, null],
  'm(maj7)': [0, 2, 1, 0, 0, 0], 9: [0, 2, 0, 1, 0, 2], dim: [0, 1, 2, 0, null, null],
  m7b5: [0, 1, 0, 0, null, null],
};
const A_SHAPE = {
  '': [null, 0, 2, 2, 2, 0], m: [null, 0, 2, 2, 1, 0], 7: [null, 0, 2, 0, 2, 0], m7: [null, 0, 2, 0, 1, 0],
  maj7: [null, 0, 2, 1, 2, 0], sus2: [null, 0, 2, 2, 0, 0], sus4: [null, 0, 2, 2, 3, 0], 6: [null, 0, 2, 2, 2, 2],
  m6: [null, 0, 2, 2, 1, 2], dim: [null, 0, 1, 2, 1, null], dim7: [null, 0, 1, 2, 1, 2], m7b5: [null, 0, 1, 0, 1, null],
  aug: [null, 0, 3, 2, 2, 1], 5: [null, 0, 2, 2, null, null], maj9: [null, 0, 1, 1, 0, 0],
};

const SUFFIX_ALIASES = { M: '', maj: '', min: 'm', sus: 'sus4' };

// Devuelve { frets, baseFret } o null si no conocemos esa forma.
export function chordShape(chord) {
  const p = parseChord(chord);
  if (!p) return null;
  const rootIdx = NOTE_INDEX[p.root];
  const openKey = Object.keys(OPEN).find((k) => {
    const q = parseChord(k);
    return NOTE_INDEX[q.root] === rootIdx && q.suffix === p.suffix;
  });
  if (openKey) return withBase(OPEN[openKey]);

  const suffix = p.suffix in SUFFIX_ALIASES ? SUFFIX_ALIASES[p.suffix] : p.suffix;
  const candidates = [];
  if (E_SHAPE[suffix]) candidates.push(move(E_SHAPE[suffix], (rootIdx - 4 + 12) % 12));
  if (A_SHAPE[suffix]) candidates.push(move(A_SHAPE[suffix], (rootIdx - 9 + 12) % 12));
  if (!candidates.length) return null;
  candidates.sort((a, b) => a.baseFret - b.baseFret);
  return candidates[0];
}

function move(shape, fret) {
  // Una forma móvil en el traste 0 sería un acorde al aire; si alguna cuerda
  // quedaría en traste negativo, subimos una octava.
  return withBase(shape.map((f) => (f == null ? null : f + fret)));
}

function withBase(frets) {
  const pressed = frets.filter((f) => f != null && f > 0);
  const max = Math.max(0, ...pressed);
  const min = pressed.length ? Math.min(...pressed) : 1;
  return { frets, baseFret: max <= 4 ? 1 : min };
}

// Dibuja la digitación como SVG (texto), para insertarlo en la página.
export function chordSvg(chord) {
  const shape = chordShape(chord);
  const W = 84, H = 104, left = 14, top = 26, sx = 12, sy = 14, frets = 5;
  const title = `<text x="${W / 2}" y="12" text-anchor="middle" class="cd-name">${esc(chord)}</text>`;
  if (!shape) {
    return `<svg viewBox="0 0 ${W} ${H}" class="chord-diagram">${title}<text x="${W / 2}" y="60" text-anchor="middle" class="cd-muted">?</text></svg>`;
  }
  const { frets: f, baseFret } = shape;
  const parts = [title];
  // Cejuela o número de traste.
  if (baseFret === 1) parts.push(`<rect x="${left}" y="${top - 3}" width="${sx * 5}" height="3" class="cd-line"/>`);
  else parts.push(`<text x="${left - 4}" y="${top + sy / 2 + 3}" text-anchor="end" class="cd-fret">${baseFret}</text>`);
  for (let i = 0; i <= frets; i++) parts.push(`<line x1="${left}" x2="${left + sx * 5}" y1="${top + i * sy}" y2="${top + i * sy}" class="cd-line"/>`);
  for (let s = 0; s < 6; s++) parts.push(`<line x1="${left + s * sx}" x2="${left + s * sx}" y1="${top}" y2="${top + frets * sy}" class="cd-line"/>`);
  f.forEach((fret, s) => {
    const x = left + s * sx;
    if (fret == null) parts.push(`<text x="${x}" y="${top - 6}" text-anchor="middle" class="cd-mark">×</text>`);
    else if (fret === 0) parts.push(`<circle cx="${x}" cy="${top - 9}" r="3" class="cd-open"/>`);
    else {
      const row = fret - baseFret + 1;
      parts.push(`<circle cx="${x}" cy="${top + (row - 0.5) * sy}" r="4.5" class="cd-dot"/>`);
    }
  });
  return `<svg viewBox="0 0 ${W} ${H}" class="chord-diagram" role="img" aria-label="Acorde ${esc(chord)}">${parts.join('')}</svg>`;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
