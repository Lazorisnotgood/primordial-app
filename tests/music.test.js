// node --test tests/music.test.js
// These tests read the written music like a strict teacher. They can't tell you if it's beautiful. For that, use your ears.
const test = require('node:test'),
  assert = require('node:assert'),
  fs = require('node:fs'),
  path = require('node:path'),
  M = require('../Primordial/Web/js/music.js'),
  E = require('../Primordial/Web/js/engine.js');
const songs = Object.entries(M.SCORE);
// every part of a song: [player, tune, chord row]
const parts = (s) =>
  s.form.flatMap(([row, , who]) =>
    Object.entries(who).map(([player, tune]) => [player, tune, row]),
  );
const TUTTI = ['strings', 'choir', 'synth', 'drums']; // groups without a single line of their own

test('every chapter has a song, and every tune is four bars long', () => {
  for (const key of [...E.CH.map((c) => c.key), 'title', 'finale']) assert.ok(M.SCORE[key], key);
  for (const [key, s] of songs) {
    for (const [name, tune] of Object.entries(s.tunes)) {
      const bars = tune.split('|').map((bar) =>
        bar
          .trim()
          .split(/\s+/)
          .reduce((sum, note) => sum + +note.split(':')[1], 0),
      );
      assert.deepEqual(bars, [16, 16, 16, 16], `${key}, tune ${name}`);
      assert.ok(
        parts(s).some(([, t]) => t === name),
        `${key}: nobody plays tune ${name}`,
      );
    }
    for (const row of Object.values(s.chords)) assert.equal(row.length, 4, key);
    for (const [row, force] of s.form) {
      assert.ok(s.chords[row], `${key}: no chords ${row}`);
      assert.ok(force > 0 && force <= 1, `${key}: strength ${force}`);
    }
  }
});

test('one tune runs through the whole game', () => {
  for (const [key, s] of songs)
    assert.ok(
      Object.values(s.tunes).some((t) => /^0:\d+ 4:\d+ 5:\d+/.test(t.replace(/\s*\|\s*/g, ' '))),
      `${key} doesn't have the three notes that Chapter 1 begins with`,
    );
});

test('long notes never clash with their chord, and players stay in their range', () => {
  // the notes that the recordings of these instruments cover, as MIDI numbers
  const range = {
    piano: [21, 108],
    violins: [55, 88],
    violin: [55, 96],
    violas: [48, 86],
    cellos: [36, 77],
    horn: [41, 77],
    flute: [60, 96],
    oboe: [58, 89],
    clarinet: [50, 89],
    marimba: [41, 96],
    pizz: [55, 89],
  };
  for (const [key, s] of songs)
    for (const [player, tune, row] of parts(s)) {
      if (M.PATTERNS[tune] || (TUTTI.includes(player) && !s.tunes[tune])) continue; // these follow the chords
      assert.ok(range[player], `${key}: nobody here can play the ${player}`);
      for (const n of M.notes(s, row, tune)) {
        const midi = M.pitch(s.scale, n.step, s.seat[player]),
          chord = s.chords[row][Math.floor(n.at / 16)],
          where = `${key}, ${player}, tune ${tune}, sixteenth ${n.at}`;
        assert.ok(midi >= range[player][0] && midi <= range[player][1], `${where}: ${midi}`);
        if (n.len < 8) continue;
        // half a step above a note of the chord is the one place where a long note always hurts
        for (const d of [0, 2, 4]) {
          const gap = (midi - M.pitch(s.scale, chord + d, s.root)) % 12;
          assert.notEqual((gap + 12) % 12, 1, `${where} rubs against its chord`);
        }
      }
    }
});

test('a pattern fills its bar and only uses notes of the chord', () => {
  for (const [name, list] of Object.entries(M.PATTERNS))
    for (const [at, len, step] of list) {
      assert.ok(at >= 0 && len > 0 && at + len <= 16, name);
      // every other step of the scale is a note of the chord, counted within the octave of seven steps
      assert.ok([0, 2, 4].includes(step % 7), `${name} has step ${step}`);
    }
});

test('every song grows and leaves room: a quiet part, a strong part, and never everyone at once from the start', () => {
  for (const [key, s] of songs) {
    const force = s.form.map((p) => p[1]);
    assert.ok(Math.min(...force) <= 0.45, `${key} is never quiet`);
    assert.ok(Math.max(...force) - Math.min(...force) >= 0.2, `${key} stays the same`);
    assert.ok(Object.keys(s.form[0][2]).length <= 3, `${key} starts too full`);
  }
});

// how long the MP3 inside a recording plays, counted frame by frame
function mp3(file, name) {
  const text = fs.readFileSync(file, 'utf8'),
    tape = text.match(/^MUSIC\.tapes\['([\w-]+)'\] = '([A-Za-z0-9+/]+=*)';\n$/);
  assert.ok(tape, `${file} holds something else than one recording`);
  assert.equal(tape[1], name);
  const b = Buffer.from(tape[2], 'base64'),
    RATES = [22050, 24000, 16000],
    KBPS = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
    KBPS1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  let i =
      b.toString('latin1', 0, 3) === 'ID3'
        ? 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9])
        : 0,
    secs = 0,
    frames = 0;
  while (i + 4 < b.length) {
    assert.ok(b[i] === 0xff && (b[i + 1] & 0xe0) === 0xe0, `${file}: broken at byte ${i}`);
    const v1 = (b[i + 1] >> 3) & 1, // MPEG 1 or 2
      rate = RATES[(b[i + 2] >> 2) & 3] * (v1 ? 2 : 1),
      kbps = (v1 ? KBPS1 : KBPS)[b[i + 2] >> 4],
      size = v1 ? 1152 : 576;
    secs += size / rate;
    frames++;
    i += Math.floor(((size / 8) * kbps * 1000) / rate) + ((b[i + 2] >> 1) & 1);
  }
  return { secs, frames, size: b.length };
}

test('every song is recorded, long enough to loop, small enough for a phone, and saved for offline play', () => {
  const web = path.join(__dirname, '../Primordial/Web'),
    sw = fs.readFileSync(path.join(web, 'sw.js'), 'utf8'),
    want = songs.flatMap(([key, s]) => (s.tense ? [key, key + '-tense'] : [key]));
  let all = 0;
  for (const name of want) {
    const f = mp3(path.join(web, `assets/music/${name}.js`), name),
      round = M.seconds(M.SCORE[name.replace('-tense', '')]);
    // the ring of the last notes, about 4 seconds, plays over the start of the next round
    assert.ok(
      f.secs > round + 3 && f.secs < round + 5,
      `${name} plays ${f.secs.toFixed(1)} s, but a round is ${round.toFixed(1)} s. Render it again (see music/README.md).`,
    );
    assert.ok(f.size < 900 * 1024, `${name} is too big: ${f.size}`);
    assert.ok(sw.includes(`'${name}'`), `sw.js doesn't save ${name}`);
    all += f.size;
  }
  assert.ok(all < 12 * 1024 * 1024, `all the music together is ${all} bytes`);
  const files = fs.readdirSync(path.join(web, 'assets/music')).sort();
  assert.deepEqual(files, want.map((n) => n + '.js').sort(), 'a recording that no song uses');
});
