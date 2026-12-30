// ===================== SOUND =====================
// The music is recorded: assets/music holds every song of the score in music.js, played by real instruments (the
// folder music/ in the repository shows how they are made). Each chapter has a calm recording and a tense one with low
// strings and drums. Both run in step, and the tense one fades in as danger rises (setTension).
// Everything else is made live with Web Audio: the sound effects, tuned to the chapter's scale, and quiet background
// sounds (PLACE) that say where you are: the sea, a hot vent, open land, or inside a sick person.
(function (root) {
  'use strict';
  const AC = root.AudioContext || root.webkitAudioContext;
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const { SCORE } = MUSIC;

  const LOUD = 1.9; // make-up gain after the compressor. The limiter then stops loud moments from distorting.
  const OPEN = 0.72; // browsers turn a limiter's output up by about 3 dB, so this turns it back down
  let ctx = null,
    master,
    musicVol,
    ducks,
    fx,
    air,
    verb,
    echo,
    noiseBuf,
    timer = null;
  let vol = { music: 0.7, sfx: 0.8 },
    muted = false,
    cur = 'title',
    cfg = SCORE.title,
    tension = 0,
    step = 0,
    nextT = 0,
    files = {}, // the current song's recordings: { calm, tense }, each a promise
    playing = null, // { key, next, ends, hot, calm } while a recording is running
    place = 'title',
    bed = [],
    nextSpot = {};

  function build() {
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.22;
    const makeUp = ctx.createGain();
    makeUp.gain.value = LOUD;
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -5;
    limit.knee.value = 0;
    limit.ratio.value = 20;
    limit.attack.value = 0.001;
    limit.release.value = 0.1;
    master = ctx.createGain();
    master.gain.value = muted ? 0 : OPEN;
    comp.connect(makeUp);
    makeUp.connect(limit);
    limit.connect(master);
    master.connect(ctx.destination);
    // reverb: a decaying burst of filtered noise as the impulse response
    const len = Math.floor(ctx.sampleRate * 2.8),
      ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const k = i / len;
        lp += (Math.random() * 2 - 1 - lp) * (0.7 - 0.55 * k);
        d[i] = lp * Math.pow(1 - k, 2.6);
      }
    }
    verb = ctx.createConvolver();
    verb.buffer = ir;
    const vg = ctx.createGain();
    vg.gain.value = 0.9;
    verb.connect(vg);
    vg.connect(comp);
    // dotted echo
    echo = ctx.createDelay(1.5);
    echo.delayTime.value = 0.4;
    const fb = ctx.createGain();
    fb.gain.value = 0.34;
    const ef = ctx.createBiquadFilter();
    ef.type = 'lowpass';
    ef.frequency.value = 2200;
    echo.connect(ef);
    ef.connect(fb);
    fb.connect(echo);
    ef.connect(comp);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 6, ctx.sampleRate); // long enough that you can't hear it loop
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    // music: the recordings (they fade when the chapter changes) > ducks (dips under big effects) > volume
    const end = { dry: comp, wet: verb, ec: echo };
    musicVol = makeBus(end, vol.music * 0.55);
    ducks = makeBus(musicVol);
    fx = makeBus(end, vol.sfx * 0.8);
    enterPlace();
  }

  // A bus has three lanes: dry, reverb and echo. Fading or ducking a bus moves all three together.
  const LANES = ['dry', 'wet', 'ec'];
  function makeBus(to, v = 1) {
    const b = {};
    for (const k of LANES) {
      b[k] = ctx.createGain();
      b[k].gain.value = v;
      b[k].connect(to[k]);
    }
    return b;
  }
  function send(from, amount, to) {
    const s = ctx.createGain();
    s.gain.value = amount;
    from.connect(s);
    s.connect(to);
  }

  // one enveloped, panned output with optional sends
  function out(bus, t, peak, a, d, { pan = 0, wet = 0, ec = 0, hold = 0 } = {}) {
    const g = ctx.createGain();
    g.gain.value = 0.0001; // silent until t. Without this, a note can click at full volume just before it fades in.
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, peak), t + a);
    if (hold) g.gain.setValueAtTime(Math.max(0.0002, peak), t + a + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + d);
    let o = g;
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p);
      o = p;
    }
    o.connect(bus.dry);
    if (wet) send(o, wet, bus.wet);
    if (ec) send(o, ec, bus.ec);
    return g;
  }
  function osc(type, f, t, dur, dest, det = 0) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.detune.value = det;
    o.connect(dest);
    o.start(t);
    o.stop(t + dur);
    return o;
  }
  function filt(type, f, q, dest) {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    b.connect(dest);
    return b;
  }
  function noise(t, dur, dest) {
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;
    s.connect(dest);
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur);
    return s;
  }
  function fm(t, f, ratio, index, dur, dest) {
    const m = ctx.createOscillator(),
      mg = ctx.createGain(),
      c = ctx.createOscillator();
    m.frequency.value = f * ratio;
    mg.gain.value = 0;
    mg.gain.setValueAtTime(f * index, t);
    mg.gain.exponentialRampToValueAtTime(1, t + dur * 0.6);
    m.connect(mg);
    mg.connect(c.frequency);
    c.frequency.setValueAtTime(f, t);
    c.connect(dest);
    m.start(t);
    c.start(t);
    m.stop(t + dur);
    c.stop(t + dur);
    return c;
  }

  const note = (deg, oct = 0) => MUSIC.pitch(cfg.scale, deg, cfg.root) + 12 * oct;

  const near = (m, low) => low + ((((m - low) % 12) + 12) % 12); // the same note in the octave above `low`

  // ---------- music ----------
  const LEVEL = 1.5; // how loud the recordings are next to the effects
  const wanted = () => !muted && vol.music > 0; // nobody downloads music they can't hear
  // The recordings are small scripts that hold the sound as text (see music/README.md). The game loads them like its
  // own code, so it needs no network calls, and the music also plays in the iPhone app, which opens the game's files
  // directly.
  const load = (name) =>
    new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = `assets/music/${name}.js`;
      s.onload = () => {
        const text = MUSIC.tapes[name];
        delete MUSIC.tapes[name];
        s.remove();
        if (!text) return no(new Error(name));
        const raw = atob(text),
          b = new Uint8Array(raw.length);
        for (let i = 0; i < b.length; i++) b[i] = raw.charCodeAt(i);
        ok(b.buffer);
      };
      s.onerror = () => {
        s.remove();
        no(new Error(name));
      };
      document.head.append(s);
    });
  // Loads the song of a chapter. This may happen before the first tap; it is unpacked later, when it can play.
  function loadSong(key) {
    if (files.key === key) return files;
    files = { key, calm: load(key) };
    // a missing second layer is no reason to stay silent
    files.tense = SCORE[key].tense ? load(key + '-tense').catch(() => null) : Promise.resolve();
    files.calm.catch(() => {});
    return files;
  }
  const unpack = (data) =>
    data ? new Promise((ok, no) => ctx.decodeAudioData(data.slice(0), ok, no)) : null;
  const heat = () => Math.pow(Math.max(0, (tension - 0.15) / 0.85), 0.8);

  // Starts the current song, unless it is already running.
  function startSong() {
    if (!wanted()) return;
    const key = cur,
      f = loadSong(key);
    if (!ctx || (playing && playing.key === key) || f.busy) return;
    f.busy = true;
    Promise.all([f.calm.then(unpack), f.tense.then(unpack).catch(() => null)]).then(
      ([calm, tense]) => {
        f.busy = false;
        if (cur !== key || !wanted()) return;
        const t = ctx.currentTime + 0.1,
          bus = ctx.createGain(),
          lane = (v) => {
            const g = ctx.createGain();
            g.gain.value = v;
            g.connect(bus);
            return g;
          };
        bus.gain.value = 0.0001; // silent until t
        bus.gain.setValueAtTime(0.0001, t);
        bus.gain.linearRampToValueAtTime(LEVEL, t + 1.2);
        bus.connect(ducks.dry);
        playing = { key, bus, next: t, live: [], sound: { calm, tense } };
        playing.calm = lane(1 - 0.2 * heat());
        playing.hot = lane(heat());
        nextT = t; // the heartbeat in the last chapter keeps time with the music
        step = 0;
        round();
      },
      () => {
        f.busy = false;
        if (files === f) files = {}; // the next chapter, or the volume slider, tries again
      },
    );
  }
  // One round of the song. The recordings are a little longer than a round: the last notes ring into the next one.
  function round() {
    const at = playing.next;
    for (const [layer, to] of [
      ['calm', playing.calm],
      ['tense', playing.hot],
    ]) {
      const buffer = playing.sound[layer];
      if (!buffer) continue;
      const s = ctx.createBufferSource();
      s.buffer = buffer;
      s.connect(to);
      s.start(at);
      playing.live.push(s);
    }
    playing.live = playing.live.slice(-4);
    playing.next = at + MUSIC.seconds(SCORE[playing.key]);
  }
  function stopSong(fade = 0.5) {
    if (!playing) return;
    const { bus, live } = playing,
      t = ctx.currentTime;
    bus.gain.cancelScheduledValues(t);
    bus.gain.setTargetAtTime(0, t, fade);
    live.forEach((s) => s.stop(t + fade * 6));
    setTimeout(() => bus.disconnect(), fade * 6000 + 200);
    playing = null;
  }
  function pump() {
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime,
      sp = 60 / cfg.bpm / 4;
    if (playing && playing.next < now + 1) {
      if (playing.next < now) playing.next = now + 0.05; // this page was asleep for longer than the lead time
      round();
    }
    while (nextT < now + 0.16) {
      if (nextT > now - 0.1 && vol.music > 0 && PLACE[place].heart) heart(step, nextT);
      nextT += sp;
      step = (step + 1) % 16;
    }
    if (vol.music > 0) playSpots();
  }
  // ---------- background sounds ----------
  // bed: layers of filtered noise that never stop. Each is [filter, Hz, Q, loudness, seconds per swell,
  // how much louder it gets at full danger, pan].
  // spots: small one-off sounds, with the usual number of seconds between them. Danger makes them come faster.
  const AIR = 2.6; // how loud the background is: about 12 dB under the music
  const SEA = [
    ['lowpass', 520, 0.4, 0.07, 9, 0, -0.3],
    ['bandpass', 950, 0.6, 0.03, 13, 0, 0.4],
  ];
  const PLACE = {
    title: { bed: SEA, spots: { bubbles: 6 } },
    lab: { bed: [['bandpass', 420, 0.8, 0.08, 17, 0, 0]], spots: { glass: 9, bubbles: 11 } },
    soup: { bed: SEA, spots: { bubbles: 4 } },
    // hot vents: a rumble, and a hiss that grows as the water comes to a boil
    swap: {
      bed: [
        ['lowpass', 420, 1.5, 0.09, 7, 0.6, 0],
        ['bandpass', 1700, 0.7, 0.012, 5, 3, 0.3],
      ],
      spots: { gloop: 3, crackle: 4 },
    },
    // lightning is one of nature's few other ways to make nitrogen usable
    nitro: { bed: SEA, spots: { bubbles: 5, thunder: 26 } },
    // the bubbles are the oxygen
    oxygen: { bed: SEA, spots: { fizz: 3, bubbles: 9 } },
    merger: { bed: [['lowpass', 520, 0.6, 0.1, 12, 0, 0]], spots: { gloop: 4, bubbles: 10 } },
    together: { bed: SEA, spots: { bubbles: 6, swish: 9 } },
    // wind and a trickle of water, and no birds or insects: there weren't any yet
    land: {
      bed: [
        ['bandpass', 480, 1.1, 0.11, 8, 0.3, -0.4],
        ['bandpass', 820, 1.6, 0.05, 5, 0.6, 0.5],
      ],
      spots: { trickle: 4 },
    },
    // inside a sick person: blood flow, and a heartbeat that keeps time with the music
    today: { bed: [['lowpass', 480, 0.8, 0.08, 6, 0.4, 0]], spots: {}, heart: true },
    finale: {
      bed: [
        ['lowpass', 700, 0.4, 0.09, 8, 0, -0.3],
        ['bandpass', 1300, 0.5, 0.03, 8, 0, 0.3],
      ],
      spots: { bubbles: 9 },
    },
  };
  function drip(t, from, to, dur, v, o) {
    const w = osc('sine', from, t, dur + 0.05, out(air, t, v, 0.004, dur, o));
    w.frequency.exponentialRampToValueAtTime(to, t + dur * 0.8);
  }
  const rand = (a, b) => a + Math.random() * (b - a);
  const SPOT = {
    bubbles(t) {
      const pan = rand(-0.8, 0.8);
      for (let i = 0, n = 2 + Math.floor(rand(0, 4)); i < n; i++) {
        const f = rand(380, 900);
        drip(t + i * rand(0.07, 0.13), f, f * 1.7, 0.09, rand(0.05, 0.1), { pan, wet: 0.4 });
      }
    },
    gloop(t) {
      const f = rand(190, 280);
      drip(t, f, f * 2, 0.2, 0.13, { pan: rand(-0.7, 0.7), wet: 0.5 });
    },
    fizz(t) {
      const pan = rand(-0.7, 0.7);
      for (let i = 0; i < 14; i++) {
        const f = rand(1300, 2900);
        drip(t + rand(0, 1.3), f, f * 1.3, 0.04, rand(0.015, 0.04), { pan, wet: 0.3 });
      }
    },
    trickle(t) {
      const pan = rand(0.1, 0.7);
      for (let i = 0; i < 9; i++) {
        const f = rand(600, 1500);
        drip(t + i * 0.11 + rand(0, 0.08), f, f * 1.25, 0.05, rand(0.02, 0.05), { pan, wet: 0.35 });
      }
    },
    crackle(t) {
      const pan = rand(-0.7, 0.7);
      for (let i = 0; i < 6; i++) {
        const q = t + rand(0, 0.5);
        noise(
          q,
          0.05,
          filt('bandpass', rand(1400, 3200), 2, out(air, q, 0.16, 0.002, 0.03, { pan })),
        );
      }
    },
    thunder(t) {
      const lp = filt(
        'lowpass',
        600,
        0.6,
        out(air, t, 0.2, 0.5, 4, { pan: rand(-0.6, 0.6), wet: 0.6 }),
      );
      lp.frequency.setValueAtTime(600, t);
      lp.frequency.exponentialRampToValueAtTime(180, t + 4);
      noise(t, 4.6, lp);
    },
    // something big swims past
    swish(t) {
      const bp = filt(
        'bandpass',
        300,
        1.2,
        out(air, t, 0.24, 0.8, 1.1, { pan: rand(-0.7, 0.7), wet: 0.4 }),
      );
      bp.frequency.setValueAtTime(300, t);
      bp.frequency.linearRampToValueAtTime(800, t + 0.8);
      bp.frequency.linearRampToValueAtTime(280, t + 1.8);
      noise(t, 2, bp);
    },
    glass(t) {
      const f = mtof(note(pick([0, 2, 4, 7]), 3));
      fm(t, f, 2.76, 0.6, 0.9, out(air, t, 0.035, 0.002, 0.8, { pan: rand(-0.6, 0.6), wet: 0.7 }));
    },
  };
  // lub-dub, plus a push of blood. Twice a bar when it's calm, four times when it isn't.
  function heart(s, t) {
    if (s % (tension > 0.55 ? 4 : 8)) return;
    for (const [d, f, v] of [
      [0, 170, 0.15],
      [0.17, 215, 0.1],
    ]) {
      const w = osc(
        'triangle',
        f * 1.6,
        t + d,
        0.16,
        out(air, t + d, v, 0.006, 0.12, { wet: 0.2 }),
      );
      w.frequency.exponentialRampToValueAtTime(f, t + d + 0.06);
    }
    noise(t, 0.5, filt('bandpass', 520, 0.8, out(air, t + 0.02, 0.06, 0.09, 0.32)));
  }
  function enterPlace() {
    const t = ctx.currentTime,
      old = air,
      oldBed = bed;
    if (old) {
      for (const k of LANES) old[k].gain.setTargetAtTime(0, t, 0.5);
      for (const l of oldBed) l.nodes.forEach((n) => n.stop(t + 3));
      setTimeout(() => LANES.forEach((k) => old[k].disconnect()), 3500);
    }
    air = makeBus(ducks, 0);
    for (const k of LANES) air[k].gain.setTargetAtTime(AIR, t, 0.9);
    bed = PLACE[place].bed.map(([type, f, q, v, every, hot, pan]) => {
      const level = ctx.createGain(),
        swell = ctx.createGain(),
        src = ctx.createBufferSource(),
        lfo = ctx.createOscillator(),
        depth = ctx.createGain();
      let o = swell;
      if (ctx.createStereoPanner) {
        o = ctx.createStereoPanner();
        o.pan.value = pan;
        swell.connect(o);
      }
      o.connect(air.dry);
      src.buffer = noiseBuf;
      src.loop = true;
      src.connect(filt(type, f, q, level));
      level.gain.value = v * (1 + hot * tension);
      level.connect(swell);
      swell.gain.value = 0.7; // swells between 0.4 and 1
      depth.gain.value = 0.3;
      lfo.frequency.value = 1 / every;
      lfo.connect(depth);
      depth.connect(swell.gain);
      src.start(t, rand(0, 5));
      lfo.start(t);
      return { nodes: [src, lfo], level, v, hot };
    });
    nextSpot = {};
    for (const [k, every] of Object.entries(PLACE[place].spots))
      nextSpot[k] = t + rand(0.3, 1) * every;
  }
  function playSpots() {
    const t = ctx.currentTime;
    for (const [k, every] of Object.entries(PLACE[place].spots)) {
      if (t < nextSpot[k]) continue;
      SPOT[k](t + 0.02);
      nextSpot[k] = t + (every * rand(0.5, 1.5)) / (1 + tension);
    }
  }

  // dip the music under a big effect: hold it down, then bring it back by `time`
  function duck(amount = 0.45, time = 0.9, hold = 0.04) {
    const t = ctx.currentTime;
    for (const k of LANES) {
      const g = ducks[k].gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(amount, t + 0.04);
      if (hold > 0.04) g.setValueAtTime(amount, t + hold);
      g.linearRampToValueAtTime(1, t + time);
    }
  }

  // ---------- sound effects ----------
  const S = (t, peak, a, d, o) => out(fx, t, peak, a, d, o);
  // the chapter's notes, moved up an octave in the deepest eras so that phone speakers can play them
  const tone = (deg, oct) => note(deg, oct) + near(cfg.root, 46) - cfg.root;
  const SFX = {
    tap(t) {
      const o = osc('sine', 620, t, 0.08, S(t, 0.22, 0.002, 0.06));
      o.frequency.exponentialRampToValueAtTime(880, t + 0.05);
    },
    back(t) {
      const o = osc('sine', 620, t, 0.1, S(t, 0.2, 0.002, 0.07));
      o.frequency.exponentialRampToValueAtTime(400, t + 0.06);
    },
    nope(t) {
      osc('square', 233, t, 0.2, filt('lowpass', 1500, 1, S(t, 0.26, 0.004, 0.14)));
      osc('square', 208, t + 0.09, 0.2, filt('lowpass', 1500, 1, S(t + 0.09, 0.26, 0.004, 0.14)));
    },
    grow(t, n = 6) {
      n = Math.min(12, Math.max(3, n));
      for (let i = 0; i < n; i++) {
        const q = t + i * 0.042 + Math.random() * 0.02,
          f = mtof(tone((i % 5) * 2, 1)) * (1 + Math.random() * 0.01);
        const o = osc(
          'sine',
          f * 0.6,
          q,
          0.16,
          S(q, 0.26, 0.004, 0.13, { pan: Math.random() * 1.4 - 0.7, wet: 0.25 }),
        );
        o.frequency.exponentialRampToValueAtTime(f * 1.6, q + 0.1);
      }
    },
    share(t) {
      for (let i = 0; i < 6; i++) {
        const q = t + i * 0.06;
        fm(
          q,
          mtof(tone(i % 2 ? 6 - i : i + 3, 2)),
          2,
          2.4,
          0.22,
          S(q, 0.14, 0.003, 0.18, { pan: i % 2 ? 0.7 : -0.7, wet: 0.35, ec: 0.25 }),
        );
      }
      const g = S(t, 0.09, 0.15, 0.4, { wet: 0.3 });
      const b = filt('bandpass', 500, 3, g);
      b.frequency.linearRampToValueAtTime(3000, t + 0.45);
      noise(t, 0.6, b);
    },
    mutate(t) {
      for (let i = 0; i < 9; i++) {
        const q = t + i * 0.045;
        osc(
          pick(['square', 'sawtooth']),
          mtof(tone(Math.floor(Math.random() * 12), 1)) * (Math.random() < 0.3 ? 1.06 : 1),
          q,
          0.07,
          filt(
            'bandpass',
            900 + Math.random() * 1800,
            2,
            S(q, 0.6, 0.002, 0.07, { pan: Math.random() * 2 - 1, wet: 0.25 }),
          ),
        );
      }
      const g = S(t, 0.16, 0.02, 0.5, { wet: 0.3 });
      const o = osc('sawtooth', 70, t, 0.55, filt('lowpass', 1400, 6, g));
      o.frequency.linearRampToValueAtTime(210, t + 0.45);
    },
    shelter(t) {
      [0, 2, 4].forEach((d, i) => {
        const g = S(t + i * 0.05, 0.16, 0.1, 0.7, { wet: 0.5 });
        const lp = filt('lowpass', 1300, 1, g);
        osc('triangle', mtof(tone(d, 0)), t + i * 0.05, 0.95, lp);
        osc('triangle', mtof(tone(d, 1)), t + i * 0.05, 0.95, lp);
      });
      const g = S(t, 0.12, 0.02, 0.45);
      const b = filt('lowpass', 1500, 1, g);
      b.frequency.exponentialRampToValueAtTime(120, t + 0.4);
      noise(t, 0.5, b);
    },
    gene(t) {
      [0, 2, 4, 7, 9].forEach((d, i) => {
        const q = t + 0.25 + i * 0.085;
        fm(
          q,
          mtof(tone(d, 2)),
          2.005,
          1.4,
          0.9,
          S(q, 0.2, 0.003, 0.8, { pan: (i - 2) * 0.25, wet: 0.6, ec: 0.3 }),
        );
      });
      duck(0.5, 1.4);
    },
    death(t, n = 3) {
      n = Math.min(7, n);
      for (let i = 0; i < n; i++) {
        const q = t + 0.35 + i * 0.07;
        const o = osc(
          'sine',
          560 - i * 30,
          q,
          0.26,
          S(q, 0.24, 0.004, 0.2, { pan: Math.random() * 1.4 - 0.7, wet: 0.3 }),
        );
        o.frequency.exponentialRampToValueAtTime(110, q + 0.2);
        noise(q, 0.08, filt('bandpass', 1100, 1, S(q, 0.3, 0.002, 0.06)));
      }
    },
    virus(t) {
      const q = t + 0.2,
        b = filt('bandpass', 1000, 1.2, S(q, 0.55, 0.03, 0.8, { wet: 0.4 }));
      const l = ctx.createOscillator(),
        lg = ctx.createGain();
      l.frequency.value = 19;
      lg.gain.value = 26;
      l.connect(lg);
      // two buzzes a tritone apart, shaking together
      for (const f of [220, 311]) lg.connect(osc('sawtooth', f, q, 0.9, b).frequency);
      l.start(q);
      l.stop(q + 0.9);
      duck(0.45, 1.3, 0.8);
    },
    dose(t) {
      const g = S(t, 0.5, 0.01, 1.1, { wet: 0.6 });
      const o = osc('sine', 110, t, 1.2, g);
      o.frequency.exponentialRampToValueAtTime(34, t + 0.8);
      for (let i = 0; i < 3; i++)
        osc(
          'square',
          740,
          t + i * 0.16,
          0.1,
          filt('lowpass', 2600, 1, S(t + i * 0.16, 0.32, 0.003, 0.1)),
        );
      noise(t, 0.7, filt('lowpass', 500, 1, S(t, 0.22, 0.01, 0.6, { wet: 0.4 })));
      duck(0.35, 1.6);
    },
    event(t) {
      [0, 1, 0, 4].forEach((d, i) => {
        const q = t + i * 0.12;
        osc('triangle', mtof(tone(d, 1)), q, 0.5, S(q, 0.22, 0.005, 0.4, { wet: 0.5, ec: 0.3 }));
      });
      const g = S(t, 0.3, 0.02, 1, { wet: 0.5 });
      const o = osc('sine', 60, t, 1.1, g);
      o.frequency.linearRampToValueAtTime(48, t + 1);
      duck(0.45, 1.5);
    },
    warn(t) {
      [0, 0.18].forEach((q) =>
        osc('triangle', mtof(tone(1, 2)), t + q, 0.2, S(t + q, 0.36, 0.004, 0.16, { wet: 0.25 })),
      );
    },
    win(t) {
      // In semitones, not scale steps, so every era ends on a bright major chord, even the minor ones.
      const home = near(cfg.root, 57);
      [
        [0, 7, 12],
        [8, 12, 15],
        [10, 14, 17],
        [12, 16, 19],
      ].forEach((c, i) =>
        c.forEach((d, k) => {
          const q = t + i * 0.24 + k * 0.012,
            L = i === 3 ? 2 : 0.4;
          const g = S(q, 0.13, 0.01, L, { wet: 0.55, pan: (k - 1) * 0.4 });
          const lp = filt('lowpass', 2600, 0.8, g);
          osc('sawtooth', mtof(home + d), q, L + 0.1, lp, -6);
          osc('triangle', mtof(home + d), q, L + 0.1, lp, 6);
        }),
      );
      [12, 16, 19, 24, 28, 31, 36, 40].forEach((d, i) => {
        const q = t + 0.95 + i * 0.07;
        fm(
          q,
          mtof(home + d),
          2.01,
          1,
          0.8,
          S(q, 0.1, 0.003, 0.7, { pan: Math.random() * 1.6 - 0.8, wet: 0.6, ec: 0.3 }),
        );
      });
      duck(0.05, 3.8, 2.4); // the era's own chords would clash with this one
    },
    lose(t) {
      [4, 3, 1, 0].forEach((d, i) => {
        const q = t + i * 0.36,
          L = i === 3 ? 1.9 : 0.5;
        const g = S(q, 0.24, 0.03, L, { wet: 0.65 });
        const lp = filt('lowpass', 1500, 1, g);
        const o = osc('triangle', mtof(tone(d, 1)), q, L + 0.1, lp);
        if (i === 3) o.frequency.linearRampToValueAtTime(mtof(tone(0, 1)) * 0.97, q + L);
        osc('sine', mtof(tone(d, 0)), q, L + 0.1, g);
      });
      duck(0.1, 3.8, 2.2);
    },
    star(t, i = 0) {
      const m = near(cfg.root, 69) + [7, 12, 16][i];
      fm(t, mtof(m), 3, 1.6, 0.9, S(t, 0.22, 0.003, 0.8, { wet: 0.5, ec: 0.2 }));
    },
    rank(t) {
      [
        [0, 4, 7],
        [5, 9, 12],
        [7, 11, 14],
        [12, 16, 19],
      ].forEach((c, i) =>
        c.forEach((d, k) => {
          const q = t + i * 0.19,
            L = i === 3 ? 1.9 : 0.3,
            g = S(q, 0.13, 0.01, L, { wet: 0.5, pan: (k - 1) * 0.4 });
          const lp = filt('lowpass', 3000, 0.8, g);
          osc('sawtooth', mtof(tone(0, 1) + d), q, L + 0.1, lp, -5);
          osc('triangle', mtof(tone(0, 1) + d), q, L + 0.1, lp, 5);
        }),
      );
      for (let i = 0; i < 6; i++) LEADs(t + 0.8 + i * 0.07, tone(i * 2, 2));
      duck(0.25, 2.6);
    },
    data(t) {
      for (let i = 0; i < 4; i++)
        fm(
          t + i * 0.09,
          mtof(tone(i * 2, 2)),
          2,
          1.2,
          0.18,
          S(t + i * 0.09, 0.1, 0.003, 0.14, { wet: 0.25 }),
        );
    },
    // a DNA piece that fits: a wooden click, and one step up the chapter's scale for every piece
    pair(t, i = 0) {
      const m = mtof(tone(i, 1));
      osc('triangle', m, t, 0.2, S(t, 0.3, 0.002, 0.18, { wet: 0.25 }));
      fm(t, m * 2, 3, 0.7, 0.25, S(t, 0.1, 0.002, 0.24, { wet: 0.4 }));
    },
    // committing to a hypothesis: two soft notes that belong together
    chime(t) {
      [0, 4, 7].forEach((d, i) => {
        const q = t + i * 0.085;
        fm(
          q,
          mtof(tone(d, 1)),
          2,
          0.5,
          1.1,
          S(q, 0.13, 0.006, 0.95, { wet: 0.6, pan: (i - 1) * 0.3 }),
        );
      });
    },
    // the stamp on an accepted paper: wood, a little paper, no ring
    stamp(t) {
      const o = osc('sine', 170, t, 0.22, S(t, 0.62, 0.002, 0.16));
      o.frequency.exponentialRampToValueAtTime(52, t + 0.12);
      noise(t, 0.07, filt('lowpass', 900, 0.8, S(t, 0.42, 0.001, 0.055)));
      noise(t + 0.012, 0.03, filt('bandpass', 3200, 1.2, S(t + 0.012, 0.12, 0.001, 0.025)));
    },
    badge(t) {
      [0, 4, 7, 11].forEach((d, i) => LEADs(t + i * 0.07, tone(d, 2)));
    },
  };
  function LEADs(t, m) {
    fm(t, mtof(m), 4, 1.2, 0.6, S(t, 0.15, 0.003, 0.5, { wet: 0.5 }));
  }

  // music on or off, after a change in the settings
  function listen() {
    if (!wanted()) stopSong(0.1);
    else startSong();
  }

  const api = {
    ok: !!AC,
    SCORE,
    SFX,
    PLACE,
    SPOT,
    // must first run inside a tap or key press, because browsers block sound until then
    unlock() {
      if (!AC) return;
      try {
        if (!ctx) {
          build();
          nextT = ctx.currentTime + 0.1;
          timer = setInterval(pump, 40);
          startSong();
        }
        if (ctx.state !== 'running') ctx.resume();
      } catch (e) {
        ctx = null;
      }
    },
    sfx(name, arg) {
      if (!ctx || ctx.state !== 'running' || muted || !vol.sfx) return;
      try {
        SFX[name](ctx.currentTime + 0.005, arg);
      } catch (e) {}
    },
    // starts a chapter's song and background. The lab plays the title song with its own background.
    era(key, where = key) {
      if (!SCORE[key]) return;
      if (PLACE[where] && place !== where) {
        place = where;
        if (ctx) enterPlace();
      }
      if (cur === key) return;
      cur = key;
      cfg = SCORE[key];
      if (ctx) {
        stopSong();
        echo.delayTime.setTargetAtTime(Math.min(1.4, (60 / cfg.bpm) * 0.75), ctx.currentTime, 0.05);
      }
      startSong();
    },
    setTension(x) {
      tension = Math.max(0, Math.min(1, x));
      if (!ctx) return;
      const t = ctx.currentTime;
      for (const l of bed) l.level.gain.setTargetAtTime(l.v * (1 + l.hot * tension), t, 0.8);
      if (playing) {
        playing.hot.gain.setTargetAtTime(heat(), t, 1);
        playing.calm.gain.setTargetAtTime(1 - 0.2 * heat(), t, 1);
      }
    },
    setVol(k, v) {
      vol[k] = v;
      if (ctx) {
        const t = ctx.currentTime;
        for (const b of LANES) {
          musicVol[b].gain.setTargetAtTime(vol.music * 0.55, t, 0.05);
          fx[b].gain.setTargetAtTime(vol.sfx * 0.8, t, 0.05);
        }
      }
      listen();
    },
    setMuted(m) {
      muted = m;
      if (ctx) master.gain.setTargetAtTime(m ? 0 : OPEN, ctx.currentTime, 0.03);
      listen();
    },
    sleep(on) {
      if (!ctx) return;
      if (on) ctx.suspend();
      else ctx.resume();
    },
    _probe() {
      return { ctx, master };
    },
  };
  // the first song can already load while the title screen waits for a tap
  if (AC) setTimeout(() => wanted() && loadSong(cur), 600);
  root.SND = api;
})(window);
