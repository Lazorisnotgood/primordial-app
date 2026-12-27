// node --test tests/audio.test.js
// The game hides sound errors from players, so these tests play every song and effect on a pretend audio
// system that complains about bad numbers. They can't tell you if it sounds good. For that, use your ears.
const test = require('node:test'),
  assert = require('node:assert'),
  vm = require('node:vm'),
  fs = require('node:fs'),
  path = require('node:path');
const js = (f) => fs.readFileSync(path.join(__dirname, '../Primordial/Web/js', f), 'utf8');
const E = require('../Primordial/Web/js/engine.js'),
  M = require('../Primordial/Web/js/music.js');
const web = path.join(__dirname, '../Primordial/Web');
const settle = () => new Promise((ok) => setImmediate(ok)); // lets finished downloads arrive

// broken: { on: part of a file name } makes those files fail to load
function player(broken) {
  const oscs = [],
    noises = [],
    loads = [];
  let now = 0,
    pump;
  const num = (v, what) => assert.ok(Number.isFinite(v), `${what} got ${v}`);
  const param = (value = 0, loud = false) => ({
    _v: value,
    loud, // a volume that nobody has set yet
    sets: [],
    get value() {
      return this._v;
    },
    set value(v) {
      num(v, 'value');
      this.loud = false;
      this._v = v;
    },
    setValueAtTime(v, t) {
      assert.ok(!this.loud || t <= now, 'a note is at full volume until it starts, which clicks');
      (num(v, 'setValueAtTime'), num(t, 'time'));
      this.sets.push([v, t]);
      this._v = v;
    },
    linearRampToValueAtTime(v, t) {
      (num(v, 'linear ramp'), num(t, 'time'));
      this.goal = v;
    },
    exponentialRampToValueAtTime(v, t) {
      (num(v, 'exponential ramp'), num(t, 'time'));
      assert.ok(v > 0, 'an exponential ramp must end above 0');
    },
    setTargetAtTime(v, t, k) {
      (num(v, 'target'), num(t, 'time'), num(k, 'time constant'));
      this.goal = v;
    },
    cancelScheduledValues() {},
  });
  const node = (extra) => ({
    connect(to) {
      assert.ok(to, 'connected to nothing');
      this.to = to;
      return to;
    },
    disconnect() {},
    start(t) {
      num(t, 'start');
      this.t0 = t;
    },
    stop(t) {
      num(t, 'stop');
      this.t1 = t;
      assert.ok(t > this.t0, 'a note stops before it starts');
    },
    ...extra,
  });
  class AudioContext {
    sampleRate = 8000;
    state = 'running';
    destination = node();
    get currentTime() {
      return now;
    }
    createGain = () => node({ gain: param(1, true) });
    createStereoPanner = () => node({ pan: param() });
    createBiquadFilter = () => node({ frequency: param(350), Q: param(1), gain: param() });
    createDelay = () => node({ delayTime: param() });
    createConvolver = () => node();
    createBufferSource = () => {
      const s = node({ playbackRate: param(1) });
      noises.push(s);
      return s;
    };
    decodeAudioData = (data, ok) => ok({ song: Buffer.from(data).toString() });
    createBuffer = (n, len) => ({ getChannelData: () => new Float32Array(len) });
    createDynamicsCompressor = () =>
      node({
        threshold: param(),
        knee: param(),
        ratio: param(),
        attack: param(),
        release: param(),
      });
    createOscillator = () => {
      const o = node({ frequency: param(440), detune: param() });
      oscs.push(o);
      return o;
    };
    resume() {}
    suspend() {}
  }
  // Checks for real files in the game's folder, so a wrong name fails here and not on a phone.
  const MUSIC = { ...M, tapes: {} };
  const document = {
    createElement: (tag) => (assert.equal(tag, 'script'), { remove() {} }),
    head: {
      append(s) {
        assert.match(
          s.src,
          /^assets\/music\/[\w-]+\.js$/,
          'music may only come from the game itself',
        );
        assert.ok(fs.existsSync(path.join(web, s.src)), `${s.src} doesn't exist`);
        loads.push(s.src);
        const name = path.basename(s.src, '.js');
        setImmediate(() => {
          if (broken && s.src.includes(broken.on)) return s.onerror();
          MUSIC.tapes[name] = Buffer.from(name).toString('base64');
          s.onload();
        });
      },
    },
  };
  const window = { AudioContext };
  vm.runInNewContext(js('audio.js'), {
    window,
    document,
    atob,
    MUSIC,
    setInterval: (f) => (pump = f),
    setTimeout: (f) => f(),
  });
  window.SND.unlock();
  return {
    SND: window.SND,
    oscs,
    noises,
    loads,
    // the recordings that were started, in order
    songs: () => noises.filter((n) => n.buffer && n.buffer.song),
    run(seconds) {
      for (const end = now + seconds; now < end; now += 0.1) pump();
    },
    at: () => now,
  };
}
const eras = [...E.CH.map((c) => c.key), 'title', 'finale'];

test('every chapter plays its recordings round after round, both layers in step, without a gap', async () => {
  for (const key of eras) {
    const p = player();
    assert.ok(p.SND.SCORE[key], `${key} has no score`);
    p.SND.era(key);
    await settle();
    await settle();
    const round = M.seconds(p.SND.SCORE[key]);
    p.run(round * 3);
    const mine = p.songs().filter((n) => n.buffer.song.replace('-tense', '') === key),
      calm = mine.filter((n) => n.buffer.song === key),
      tense = mine.filter((n) => n.buffer.song !== key);
    assert.ok(calm.length >= 3, `${key} played ${calm.length} rounds`);
    calm.forEach((n, i) => {
      if (i) assert.ok(Math.abs(n.t0 - calm[i - 1].t0 - round) < 1e-6, `${key}: round ${i} is off`);
    });
    if (p.SND.SCORE[key].tense)
      assert.deepEqual(
        tense.map((n) => n.t0),
        calm.map((n) => n.t0),
        `${key}: the layers drift apart`,
      );
    else assert.equal(tense.length, 0);
  }
});

test('danger brings in the tense layer, and peace takes it away', async () => {
  for (const { key } of E.CH) {
    const p = player();
    p.SND.era(key);
    await settle();
    await settle();
    p.run(1);
    const hot = p.songs().find((n) => n.buffer.song === key + '-tense').to.gain,
      calm = p.songs().find((n) => n.buffer.song === key).to.gain;
    const at = [0, 0.1, 0.5, 1].map((x) => (p.SND.setTension(x), [hot.goal, calm.goal]));
    assert.equal(at[0][0], 0, `${key}: danger without danger`);
    assert.equal(at[1][0], 0, `${key}: the start of a chapter should be calm`);
    assert.ok(at[2][0] > 0.3 && at[2][0] < at[3][0], key);
    assert.equal(at[3][0], 1);
    assert.ok(
      at.every(([, c]) => c > 0.7),
      `${key}: the tune must stay audible`,
    );
    p.SND.setTension(0);
    assert.equal(hot.goal, 0);
  }
});

test('a new chapter ends the old song, even if it is still loading', async () => {
  const p = player();
  await settle();
  await settle();
  p.run(1);
  const first = p.songs().filter((n) => n.buffer.song === 'title');
  assert.ok(first.length, 'no title song');
  p.SND.era('soup'); // still loading...
  p.SND.era('swap'); // ...when the player moves on
  await settle();
  await settle();
  p.run(1);
  assert.ok(
    first.every((n) => n.t1 !== undefined),
    'the title song never ends',
  );
  const left = p.songs().filter((n) => n.t1 === undefined);
  assert.deepEqual([...new Set(left.map((n) => n.buffer.song))].sort(), ['swap', 'swap-tense']);
});

test('nobody downloads music they turned off, and turning it on again starts it', async () => {
  const p = player();
  p.SND.setMuted(true);
  await settle();
  await settle();
  const before = p.loads.length;
  p.SND.era('soup');
  await settle();
  assert.equal(p.loads.length, before, 'loaded a song while muted');
  p.SND.setMuted(false);
  p.SND.setVol('music', 0);
  p.SND.era('nitro');
  await settle();
  p.SND.setVol('music', 0.5);
  await settle();
  await settle();
  p.run(1);
  const left = p.songs().filter((n) => n.t1 === undefined);
  assert.deepEqual([...new Set(left.map((n) => n.buffer.song))].sort(), ['nitro', 'nitro-tense']);
});

test('a recording that fails to load breaks nothing, and the next chance tries again', async () => {
  const p = player({ on: '-tense' });
  p.SND.era('soup');
  await settle();
  await settle();
  p.run(1);
  assert.deepEqual(
    p
      .songs()
      .map((n) => n.buffer.song)
      .filter((n) => n !== 'title'),
    ['soup'],
    'a song must play without its tense layer',
  );
  const broken = { on: 'music' },
    q = player(broken);
  q.SND.era('soup');
  await settle();
  await settle();
  q.run(2);
  assert.equal(q.songs().length, 0);
  broken.on = 'nothing'; // the connection is back
  q.SND.setVol('music', 0.6);
  await settle();
  await settle();
  q.run(1);
  assert.deepEqual([...new Set(q.songs().map((n) => n.buffer.song))].sort(), [
    'soup',
    'soup-tense',
  ]);
});

test('every sound the game asks for exists and plays in every era', () => {
  const names = new Set(['grow', 'share', 'mutate', 'shelter']);
  for (const [, name] of js('ui.js').matchAll(/SND\.sfx\('(\w+)'/g)) names.add(name);
  assert.ok(names.size > 15, 'found too few sounds in ui.js');
  for (const key of eras) {
    const p = player();
    p.SND.era(key);
    for (const name of names) {
      assert.ok(p.SND.SFX[name], `ui.js plays "${name}", which doesn't exist`);
      p.SND.SFX[name](1);
    }
    for (const i of [0, 1, 2]) p.SND.SFX.star(1, i);
  }
});

test('every place has its own background, and leaving a place stops it', () => {
  for (const key of [...eras, 'lab']) {
    const p = player(),
      place = p.SND.PLACE[key];
    assert.ok(place, `${key} has no background sound`);
    for (const name of Object.keys(place.spots))
      assert.ok(p.SND.SPOT[name], `${key} uses "${name}", which doesn't exist`);
    if (key === 'lab') p.SND.era('title', 'lab');
    else p.SND.era(key);
    for (const tension of [0, 1]) {
      p.SND.setTension(tension);
      p.run(90);
    }
    const running = p.noises.filter((n) => n.loop && n.t1 === undefined).length;
    assert.equal(running, place.bed.length, `${key}: an old background is still running`);
  }
  const p = player();
  for (const name of Object.keys(p.SND.SPOT)) p.SND.SPOT[name](1);
});

test('winning ends on a major chord in every era', () => {
  for (const key of eras) {
    const p = player();
    p.SND.era(key);
    const before = p.oscs.length;
    p.SND.SFX.win(1);
    // the last chord is held for 2 seconds; the sparkles on top are shorter
    const last = p.oscs.slice(before).filter((o) => o.t0 > 1.7 && o.t0 < 1.76);
    const home = p.SND.SCORE[key].root;
    const notes = last.map((o) => {
      const midi = 69 + 12 * Math.log2(o.frequency.sets[0][0] / 440);
      return (((Math.round(midi) - home) % 12) + 12) % 12;
    });
    assert.deepEqual([...new Set(notes)].sort(), [0, 4, 7], key);
  }
});
