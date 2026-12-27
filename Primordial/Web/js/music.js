// ===================== MUSIC =====================
// The score of the game: which notes, for which players. No sound comes out of this file. The script in music/
// turns it into recordings with real instruments (assets/music), and audio.js plays those.
//
// One theme evolves through the whole game: the home note, a fifth up, and one more step. In Chapter 1 you only
// hear those three notes. Then they are copied and changed, chapter by chapter, until the finale plays all of it.
const MUSIC = (function () {
  'use strict';

  // root: the home note as a MIDI number. scale: semitones above it.
  // chords: four bars each, as scale steps. The parts of `form` say which row they stand on.
  // tunes: four bars of `step:length`. 0 is the home note, _ is a rest, and 16 is a whole bar.
  // seat: the home note of each player who has a tune.
  // form: four bars at a time: [chord row, how strong from 0 to 1, who plays what]. A player gets a tune or a
  // pattern (see PATTERNS). `strings`, `choir` and `synth` are groups that spread a chord among themselves.
  // tense: the second layer, which fades in as danger rises. It follows the same chords.
  const SCORE = {
    // Morning over the first ocean: the whole theme, but quietly.
    title: {
      root: 50,
      bpm: 63,
      scale: [0, 2, 4, 5, 7, 9, 11],
      chords: { A: [0, 5, 3, 4], B: [0, 2, 3, 0], C: [5, 3, 0, 4] },
      seat: { piano: 62, violins: 74, cellos: 50, flute: 74 },
      tunes: {
        a: '0:8 4:8 | 5:4 4:4 2:8 | 3:8 2:4 0:4 | 2:4 1:12',
        b: '0:8 4:8 | 7:6 6:2 4:8 | 5:4 4:4 3:4 1:4 | 0:16',
        c: '7:12 6:4 | 5:12 4:4 | 4:8 2:8 | 1:16',
      },
      form: [
        ['A', 0.3, { piano: 'a', synth: 'hold' }],
        ['B', 0.45, { piano: 'b', strings: 'hold', synth: 'hold' }],
        ['C', 0.7, { violins: 'c', strings: 'hold', harp: 'flow', choir: 'hold' }],
        ['B', 0.5, { cellos: 'b', piano: 'broken', strings: 'hold', synth: 'hold' }],
      ],
      tense: null,
    },
    // Three notes and an answer: the smallest version of the theme.
    soup: {
      root: 50,
      bpm: 58,
      scale: [0, 2, 4, 6, 7, 9, 11],
      chords: { A: [0, 0, 5, 4], B: [5, 5, 1, 0] },
      seat: { piano: 62, flute: 74, violins: 74 },
      tunes: {
        a: '0:4 4:4 5:8 | _:16 | 0:4 4:4 5:8 | 4:16',
        b: '5:4 4:4 2:8 | _:16 | 3:4 2:4 1:8 | 0:16',
      },
      form: [
        ['A', 0.3, { piano: 'a', synth: 'hold' }],
        ['B', 0.4, { flute: 'b', harp: 'broken', synth: 'hold', strings: 'hold' }],
        ['A', 0.55, { piano: 'a', violins: 'a', strings: 'hold', harp: 'broken' }],
        ['B', 0.4, { piano: 'b', strings: 'hold', synth: 'hold' }],
      ],
      tense: { cellos: 'pulse', trem: 'hold', drums: 'heart' },
    },
    // Two woodwinds hand the theme to each other, like a gene that jumps from cell to cell.
    swap: {
      root: 40,
      bpm: 88,
      scale: [0, 2, 3, 5, 7, 9, 10],
      chords: { A: [0, 3, 2, 6], B: [2, 3, 6, 0] },
      seat: { clarinet: 64, oboe: 64, violins: 76, cellos: 52 },
      tunes: {
        a: '0:4 4:4 5:8 | _:16 | 2:4 4:4 6:8 | _:16',
        A: '_:16 | 0:4 4:4 5:8 | _:16 | 4:4 3:4 1:8',
        b: '7:4 6:4 4:8 | _:16 | 6:4 4:4 3:8 | _:16',
        B: '_:16 | 7:4 5:4 3:8 | _:16 | 4:4 2:4 0:8',
      },
      form: [
        ['A', 0.4, { marimba: 'flow', bass: 'pizz' }],
        ['A', 0.45, { clarinet: 'a', oboe: 'A', marimba: 'flow', bass: 'pizz' }],
        ['B', 0.5, { clarinet: 'b', oboe: 'B', marimba: 'flow', bass: 'pizz', strings: 'hold' }],
        ['A', 0.65, { violins: 'a', cellos: 'A', marimba: 'flow', bass: 'pizz', strings: 'hold' }],
        ['B', 0.6, { violins: 'b', oboe: 'B', harp: 'flow', bass: 'pizz', strings: 'hold' }],
        ['A', 0.35, { clarinet: 'a', marimba: 'flow', synth: 'hold' }],
      ],
      tense: { cellos: 'drive', trem: 'hold', drums: 'pulse' },
    },
    // Hunger. The cellos carry the theme, and it falls back every time it climbs.
    nitro: {
      root: 45,
      bpm: 66,
      scale: [0, 2, 3, 5, 7, 8, 10],
      chords: { A: [0, 5, 3, 4], B: [2, 6, 4, 0] },
      seat: { cellos: 57, violins: 69, piano: 69 },
      tunes: {
        a: '0:8 4:8 | 5:12 4:4 | 3:8 2:8 | 1:16',
        b: '4:8 7:8 | 6:12 5:4 | 4:8 2:4 1:4 | 0:16',
      },
      form: [
        ['A', 0.35, { harp: 'flow', synth: 'hold' }],
        ['A', 0.45, { cellos: 'a', harp: 'flow', strings: 'hold' }],
        ['B', 0.55, { cellos: 'b', harp: 'flow', strings: 'hold' }],
        ['A', 0.7, { violins: 'a', cellos: 'a', harp: 'flow', strings: 'hold' }],
        ['B', 0.4, { piano: 'b', strings: 'hold', synth: 'hold' }],
      ],
      tense: { cellos: 'pulse', trem: 'hold', drums: 'heart' },
    },
    // The sky changes and most of life dies. The horns take the theme, the choir answers.
    oxygen: {
      root: 43,
      bpm: 76,
      scale: [0, 2, 3, 5, 7, 8, 10],
      chords: { A: [0, 5, 2, 6], B: [3, 5, 2, 4] },
      seat: { horn: 55, violins: 67, piano: 67 },
      tunes: {
        a: '0:8 4:8 | 5:12 4:4 | 4:8 2:8 | 3:8 1:8',
        b: '7:8 6:8 | 5:8 7:8 | 6:12 4:4 | 4:16',
      },
      form: [
        ['A', 0.35, { piano: 'broken', synth: 'hold', strings: 'hold' }],
        ['A', 0.5, { horn: 'a', piano: 'broken', strings: 'hold' }],
        ['B', 0.6, { violins: 'b', harp: 'flow', strings: 'hold', choir: 'hold' }],
        ['A', 0.85, { horn: 'a', violins: 'a', harp: 'flow', strings: 'hold', choir: 'hold' }],
        ['B', 0.6, { horn: 'b', strings: 'hold', choir: 'hold', piano: 'broken' }],
        ['A', 0.35, { piano: 'a', strings: 'hold', synth: 'hold' }],
      ],
      tense: { cellos: 'drive', violas: 'offbeat', trem: 'hold', drums: 'march' },
    },
    // One melody inside the other: the cellos play the theme four times slower, and the violins live in its long notes.
    merger: {
      root: 41,
      bpm: 63,
      scale: [0, 2, 4, 5, 7, 9, 11],
      chords: { A: [0, 4, 5, 3], B: [1, 4, 0, 0] },
      seat: { cellos: 53, violins: 65, clarinet: 65 },
      tunes: {
        a: '0:16 | 4:16 | 5:16 | 3:16',
        A: '0:4 4:4 2:8 | 1:4 4:4 6:8 | 7:4 6:4 5:8 | 5:4 4:4 3:8',
        b: '1:8 3:8 | 4:16 | 2:8 4:8 | 0:16',
        B: '5:4 3:4 5:8 | 8:4 6:4 4:8 | 4:4 5:4 4:8 | 2:4 1:4 0:8',
      },
      form: [
        ['A', 0.35, { cellos: 'a', harp: 'broken', synth: 'hold' }],
        ['A', 0.5, { cellos: 'a', clarinet: 'A', harp: 'broken', strings: 'hold' }],
        ['B', 0.6, { cellos: 'b', violins: 'B', harp: 'flow', strings: 'hold' }],
        ['A', 0.8, { cellos: 'a', violins: 'A', harp: 'flow', strings: 'hold', choir: 'hold' }],
        ['B', 0.45, { cellos: 'b', clarinet: 'B', strings: 'hold', synth: 'hold' }],
      ],
      tense: { cellos: 'pulse', trem: 'hold', drums: 'heart' },
    },
    // Players join one by one and hold on to each other.
    together: {
      root: 48,
      bpm: 104,
      scale: [0, 2, 4, 5, 7, 9, 11],
      chords: { A: [0, 3, 5, 4], B: [5, 3, 0, 4] },
      seat: { marimba: 60, pizz: 60, flute: 72, violins: 72, horn: 48 },
      tunes: {
        a: '0:2 4:2 5:4 4:2 2:2 4:4 | 3:2 5:2 7:4 5:2 3:2 5:4 | 5:2 7:2 9:4 7:2 5:2 7:4 | 4:2 6:2 8:4 6:2 4:2 6:4',
        A: '4:16 | 5:16 | 7:8 5:8 | 6:8 4:8',
        c: '7:12 6:4 | 5:12 4:4 | 4:8 2:8 | 1:16',
      },
      form: [
        ['A', 0.4, { marimba: 'a' }],
        ['A', 0.45, { marimba: 'a', pizz: 'a', bass: 'pizz' }],
        ['A', 0.55, { marimba: 'a', pizz: 'a', flute: 'A', bass: 'pizz', drums: 'light' }],
        ['B', 0.7, { violins: 'c', harp: 'flow', strings: 'hold', bass: 'pizz', drums: 'light' }],
        ['A', 0.75, { marimba: 'a', pizz: 'a', violins: 'A', strings: 'hold', drums: 'light' }],
        ['B', 0.8, { violins: 'c', horn: 'c', harp: 'flow', strings: 'hold', drums: 'light' }],
        ['A', 0.45, { marimba: 'a', flute: 'A', bass: 'pizz', synth: 'hold' }],
      ],
      tense: { cellos: 'drive', violas: 'offbeat', drums: 'march' },
    },
    // Open land. The horns call, the strings run.
    land: {
      root: 46,
      bpm: 92,
      scale: [0, 2, 4, 5, 7, 9, 11],
      chords: { A: [0, 5, 3, 4], B: [0, 2, 3, 0], C: [5, 3, 0, 4] },
      seat: { horn: 58, violins: 70, flute: 82 },
      tunes: {
        a: '0:8 4:8 | 5:4 4:4 2:8 | 3:8 2:4 0:4 | 2:4 1:12',
        b: '0:8 4:8 | 7:6 6:2 4:8 | 5:4 4:4 3:4 1:4 | 0:16',
        c: '7:12 6:4 | 5:12 4:4 | 4:8 2:8 | 1:16',
      },
      form: [
        ['A', 0.4, { harp: 'flow', strings: 'hold', synth: 'hold' }],
        ['A', 0.55, { horn: 'a', harp: 'flow', strings: 'hold', drums: 'light' }],
        ['B', 0.65, { horn: 'b', harp: 'flow', strings: 'hold', drums: 'light' }],
        ['C', 0.85, { violins: 'c', violas: 'run', strings: 'hold', drums: 'light' }],
        ['B', 0.9, { violins: 'b', horn: 'b', violas: 'run', strings: 'hold', drums: 'light' }],
        ['A', 0.45, { flute: 'a', harp: 'flow', strings: 'hold' }],
      ],
      tense: { cellos: 'drive', violas: 'offbeat', drums: 'march' },
    },
    // A hospital at night. The theme on a single violin, over a piano that never stops.
    today: {
      root: 47,
      bpm: 92,
      scale: [0, 2, 3, 5, 7, 8, 10],
      chords: { A: [0, 5, 3, 4], B: [5, 6, 0, 0] },
      seat: { violin: 71, violins: 71, cellos: 47, piano: 71 },
      tunes: {
        a: '0:8 4:8 | 5:12 4:4 | 3:8 5:8 | 4:16',
        b: '7:8 9:8 | 8:12 6:4 | 7:16 | _:16',
      },
      form: [
        ['A', 0.35, { piano: 'flow', synth: 'hold' }],
        ['A', 0.45, { violin: 'a', piano: 'flow', synth: 'hold' }],
        ['B', 0.55, { violin: 'b', piano: 'flow', strings: 'hold' }],
        ['A', 0.7, { violins: 'a', cellos: 'a', piano: 'flow', strings: 'hold' }],
        ['B', 0.75, { violins: 'b', piano: 'flow', strings: 'hold', choir: 'hold' }],
        ['A', 0.35, { cellos: 'a', piano: 'flow', synth: 'hold' }],
      ],
      tense: { cellos: 'drive', violas: 'offbeat', trem: 'hold', drums: 'pulse' },
    },
    // Everything the theme has become.
    finale: {
      root: 50,
      bpm: 66,
      scale: [0, 2, 4, 5, 7, 9, 11],
      chords: { A: [0, 5, 3, 4], B: [0, 2, 3, 0], C: [5, 3, 0, 4] },
      seat: { piano: 62, violins: 74, horn: 50, cellos: 50, flute: 74 },
      tunes: {
        a: '0:8 4:8 | 5:4 4:4 2:8 | 3:8 2:4 0:4 | 2:4 1:12',
        b: '0:8 4:8 | 7:6 6:2 4:8 | 5:4 4:4 3:4 1:4 | 0:16',
        c: '7:12 6:4 | 5:12 4:4 | 4:8 2:8 | 1:16',
      },
      form: [
        ['A', 0.4, { piano: 'a', strings: 'hold' }],
        ['B', 0.65, { violins: 'b', harp: 'flow', strings: 'hold', horn: 'b' }],
        ['C', 0.95, { violins: 'c', horn: 'c', harp: 'flow', strings: 'hold', choir: 'hold' }],
        [
          'B',
          1,
          { violins: 'b', cellos: 'b', horn: 'b', harp: 'flow', strings: 'hold', choir: 'hold' },
        ],
        ['B', 0.4, { piano: 'b', strings: 'hold', synth: 'hold' }],
      ],
      tense: null,
    },
  };

  // What a player does with a chord instead of a tune, one bar at a time: [start, length, steps above the chord's root]
  const PATTERNS = {
    hold: [[0, 16, 0]],
    broken: [
      [0, 4, 0],
      [4, 4, 2],
      [8, 4, 4],
      [12, 4, 2],
    ],
    flow: [0, 4, 7, 9, 11, 9, 7, 4].map((d, i) => [i * 2, 2, d]),
    run: [0, 2, 4, 7, 4, 2, 4, 2].map((d, i) => [i * 2, 2, d]),
    pizz: [
      [0, 6, 0],
      [6, 4, 4],
      [10, 6, 0],
    ],
    pulse: [0, 0, 0, 0, 0, 0, 0, 0].map((d, i) => [i * 2, 2, d]),
    drive: [0, 0, 7, 0, 0, 7, 0, 4].map((d, i) => [i * 2, 2, d]),
    offbeat: [2, 4, 2, 4].map((d, i) => [i * 4 + 2, 2, d]),
  };

  // a scale step as a MIDI number, counted from the home note `from`
  function pitch(scale, step, from) {
    const n = scale.length;
    return from + scale[((step % n) + n) % n] + 12 * Math.floor(step / n);
  }

  // Turns one player's four bars into notes: { at, len, step }, counted in sixteenths of a bar.
  function notes(song, row, name) {
    if (PATTERNS[name])
      return song.chords[row].flatMap((c, bar) =>
        PATTERNS[name].map(([at, len, d]) => ({ at: bar * 16 + at, len, step: c + d })),
      );
    let at = 0;
    const out = [];
    for (const w of song.tunes[name].split(/[\s|]+/)) {
      const [step, len] = w.split(':');
      if (step !== '_') out.push({ at, len: +len, step: +step });
      at += +len;
    }
    return out;
  }

  // how long one round of a song is, in seconds
  const seconds = (song) => (song.form.length * 4 * 4 * 60) / song.bpm;

  // the recordings put themselves in here when they load
  const tapes = {};

  return { SCORE, PATTERNS, pitch, notes, seconds, tapes };
})();
if (typeof module !== 'undefined') module.exports = MUSIC;
