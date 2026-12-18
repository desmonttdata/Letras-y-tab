import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLrc, plainToLines } from '../public/lib/lrc.js';
import { toAmerican, normalizeChordEvents } from '../public/lib/chords.js';
import { alignChordsToLines, activeLineIndex, chordRow } from '../public/lib/align.js';

test('parseLrc lee marcas de tiempo y ordena', () => {
  const lines = parseLrc('[00:12.50] Segunda\n[00:01.00]Primera\n[ar:Artista]\n[00:20.1] Tercera');
  assert.deepEqual(lines.map((l) => l.text), ['Primera', 'Segunda', 'Tercera']);
  assert.equal(lines[0].time, 1);
  assert.equal(lines[1].time, 12.5);
  assert.equal(lines[2].time, 20.1);
});

test('parseLrc soporta varias marcas en una línea', () => {
  const lines = parseLrc('[00:01.00][00:30.00]Coro');
  assert.deepEqual(lines.map((l) => l.time), [1, 30]);
});

test('plainToLines deja tiempo nulo', () => {
  assert.deepEqual(plainToLines('a\nb'), [{ time: null, text: 'a' }, { time: null, text: 'b' }]);
});

test('toAmerican convierte formatos comunes', () => {
  const cases = {
    'C:maj': 'C', 'A:min': 'Am', 'G:7': 'G7', 'D:min7': 'Dm7', 'F:maj7': 'Fmaj7', 'Bb:maj': 'Bb',
    'F#:hdim7': 'F#m7b5', 'E:sus4': 'Esus4', 'C:maj/E': 'C/E', 'G/B': 'G/B', Amin: 'Am', Em: 'Em',
    'B:dim': 'Bdim', 'Eb:aug': 'Ebaug', 'c:min': 'Cm', N: null, '': null,
  };
  for (const [input, out] of Object.entries(cases)) assert.equal(toAmerican(input), out, input);
});

test('normalizeChordEvents fusiona repetidos y calcula fin', () => {
  const raw = [
    { curr_beat_time: 0, chord_simple_pop: 'C:maj' },
    { curr_beat_time: 0.5, chord_simple_pop: 'C:maj' },
    { curr_beat_time: 1, chord_simple_pop: 'A:min' },
    { curr_beat_time: 2, chord_simple_pop: 'N' },
    { curr_beat_time: 3, chord_simple_pop: 'G:7' },
  ];
  assert.deepEqual(normalizeChordEvents(raw), [
    { start: 0, end: 1, chord: 'C' },
    { start: 1, end: 2, chord: 'Am' },
    { start: 3, end: 5, chord: 'G7' },
  ]);
});

test('normalizeChordEvents acepta start/end/chord', () => {
  const out = normalizeChordEvents({ chords: [{ start: '1.5', end: '3', chord: 'D:min' }] });
  assert.deepEqual(out, [{ start: 1.5, end: 3, chord: 'Dm' }]);
});

test('alignChordsToLines ubica acordes dentro de cada línea', () => {
  const lines = [{ time: 0, text: 'Hola mundo' }, { time: 4, text: 'Adiós' }];
  const chords = [
    { start: 0, end: 2, chord: 'C' },
    { start: 2, end: 5, chord: 'G' },
  ];
  const a = alignChordsToLines(lines, chords);
  assert.deepEqual(a[0].chords.map((c) => [c.chord, c.pos]), [['C', 0], ['G', 0.5]]);
  assert.deepEqual(a[1].chords.map((c) => [c.chord, c.pos]), [['G', 0]]);
  assert.equal(chordRow(a[0]), 'C    G');
});

test('chordRow no superpone acordes', () => {
  const row = chordRow({ text: 'ab', chords: [{ chord: 'Cmaj7', pos: 0 }, { chord: 'G', pos: 0.5 }] });
  assert.equal(row, 'Cmaj7 G');
});

test('activeLineIndex', () => {
  const lines = [{ time: 1 }, { time: 5 }, { time: 9 }];
  assert.equal(activeLineIndex(lines, 0), -1);
  assert.equal(activeLineIndex(lines, 5.2), 1);
  assert.equal(activeLineIndex(lines, 100), 2);
});

import { transposeChord, chordShape, chordSvg } from '../public/lib/theory.js';

test('transposeChord sube y baja con escritura de guitarra', () => {
  assert.equal(transposeChord('C', 2), 'D');
  assert.equal(transposeChord('A', 1), 'Bb');
  assert.equal(transposeChord('F#m7', 2), 'G#m7');
  assert.equal(transposeChord('D/F#', 2), 'E/G#');
  assert.equal(transposeChord('C', -1), 'B');
  assert.equal(transposeChord('Bb', 12), 'Bb');
  assert.equal(transposeChord('???', 3), '???');
});

test('chordShape usa acordes al aire y cejillas', () => {
  assert.deepEqual(chordShape('G'), { frets: [3, 2, 0, 0, 0, 3], baseFret: 1 });
  assert.deepEqual(chordShape('F'), { frets: [1, 3, 3, 2, 1, 1], baseFret: 1 });
  assert.deepEqual(chordShape('Cm'), { frets: [null, 3, 5, 5, 4, 3], baseFret: 3 });
  assert.equal(chordShape('Xyz'), null);
});

test('chordSvg dibuja el nombre y marca acordes desconocidos', () => {
  assert.match(chordSvg('Em'), /<svg[^>]*>.*Em/);
  assert.match(chordSvg('C13#11'), />\?</);
});
