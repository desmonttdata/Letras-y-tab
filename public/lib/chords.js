// Normaliza acordes a cifrado americano (C, Dm, G7, F#m7b5...).
// Acepta formatos comunes de detectores de acordes, como "C:maj", "A:min7",
// "Bb:7", "D:sus4", "G/B", "Amin", "N" (sin acorde).

const QUALITY = [
  // [patrón (sin raíz), sufijo americano]
  [/^(maj|major|M)?$/, ''],
  [/^(min|minor|m|-)$/, 'm'],
  [/^(maj7|M7|Δ7?)$/, 'maj7'],
  [/^(min7|m7|-7)$/, 'm7'],
  [/^(7|dom7)$/, '7'],
  [/^(dim|o)$/, 'dim'],
  [/^(dim7|o7)$/, 'dim7'],
  [/^(hdim7|ø7?|m7b5|min7b5)$/, 'm7b5'],
  [/^(aug|\+)$/, 'aug'],
  [/^(sus2)$/, 'sus2'],
  [/^(sus4|sus)$/, 'sus4'],
  [/^(min6|m6)$/, 'm6'],
  [/^(maj6|6)$/, '6'],
  [/^(9|dom9)$/, '9'],
  [/^(maj9|M9)$/, 'maj9'],
  [/^(min9|m9)$/, 'm9'],
  [/^(minmaj7|mM7)$/, 'm(maj7)'],
  [/^(5|power)$/, '5'],
];

const NO_CHORD = new Set(['', 'N', 'N.C.', 'NC', 'X', 'none', 'null']);

export function toAmerican(input) {
  if (input == null) return null;
  let s = String(input).trim();
  if (NO_CHORD.has(s)) return null;

  // Bajo: "C:maj/E" o "C/E"
  let bass = '';
  const slash = s.lastIndexOf('/');
  if (slash > 0) {
    bass = normalizeNote(s.slice(slash + 1));
    s = s.slice(0, slash);
  }

  const m = s.match(/^([A-Ga-g])([#b♯♭]?)(?::)?(.*)$/);
  if (!m) return String(input).trim();
  const root = m[1].toUpperCase() + m[2].replace('♯', '#').replace('♭', 'b');
  const rest = m[3].replace(/[()]/g, '').trim();

  let suffix = rest;
  for (const [re, out] of QUALITY) {
    if (re.test(rest)) {
      suffix = out;
      break;
    }
  }
  return root + suffix + (bass ? `/${bass}` : '');
}

function normalizeNote(n) {
  const m = String(n).trim().match(/^([A-Ga-g])([#b♯♭]?)/);
  if (!m) return '';
  return m[1].toUpperCase() + m[2].replace('♯', '#').replace('♭', 'b');
}

// Convierte la salida del detector (array de eventos con tiempos) en
// [{ start, end, chord }], fusionando acordes repetidos seguidos.
// Busca los campos de forma tolerante, porque el formato exacto depende del workflow.
export function normalizeChordEvents(raw, preferredField) {
  const list = Array.isArray(raw) ? raw : raw?.chords || raw?.chordMap || raw?.data || [];
  const events = [];
  for (const ev of list) {
    if (!ev || typeof ev !== 'object') continue;
    const start = num(ev.start ?? ev.start_time ?? ev.time ?? ev.curr_beat_time ?? ev.beat_time);
    const end = num(ev.end ?? ev.end_time);
    const label = pickLabel(ev, preferredField);
    if (start == null) continue;
    events.push({ start, end, chord: toAmerican(label) });
  }
  events.sort((a, b) => a.start - b.start);

  const merged = [];
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const nextStart = events[i + 1]?.start ?? null;
    const end = ev.end ?? nextStart ?? ev.start + 2;
    const prev = merged[merged.length - 1];
    if (prev && prev.chord === ev.chord) {
      prev.end = end;
    } else {
      merged.push({ start: ev.start, end, chord: ev.chord });
    }
  }
  return merged.filter((e) => e.chord);
}

function pickLabel(ev, preferred) {
  if (preferred && ev[preferred] != null) return ev[preferred];
  for (const k of ['chord', 'label', 'chord_simple_pop', 'chord_basic_pop', 'chord_complex_pop', 'chord_majmin', 'chord_basic', 'chord_simple_jazz', 'chord_complex_jazz', 'name']) {
    if (ev[k] != null) return ev[k];
  }
  const anyChordKey = Object.keys(ev).find((k) => k.startsWith('chord'));
  return anyChordKey ? ev[anyChordKey] : null;
}

function num(v) {
  const n = typeof v === 'string' ? Number(v) : v;
  return Number.isFinite(n) ? n : null;
}
