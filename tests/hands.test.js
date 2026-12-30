// The hands-on puzzles: is each one solvable, true and rare enough, and does solving it never hurt?
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  E = require('../Primordial/Web/js/engine.js'),
  H = require('../Primordial/Web/js/hands.js'),
  FIRST = require('../Primordial/Web/js/first.js'),
  { BOTS } = require('./bots.js');
const words = (t) => t.replace(/<[^>]+>|[[\]{}]/g, '').split(/\s+/).length;
const KINDS = Object.keys(H.WORDS);

test('words: short, and every gap in them gets filled', () => {
  const known = ['gene', 'n', 'danger', 'job', 'a', 'b'];
  for (const [k, w] of Object.entries(H.WORDS))
    for (const [id, t] of Object.entries(w)) {
      assert.ok(words(t) <= 12, `${k}.${id}: ${words(t)} words`);
      for (const [, g] of t.matchAll(/\{(\w+)\}/g)) assert.ok(known.includes(g), `${k}: {${g}}`);
    }
  for (const [name, job] of Object.values(H.GENE)) assert.ok(words(name) <= 2 && words(job) <= 5);
  // every gene in the game has a job here, except the half one, which can't do anything yet
  assert.deepEqual(
    Object.keys(H.GENE).sort(),
    Object.keys(E.GENES)
      .filter((g) => g !== 'half')
      .sort(),
  );
  assert.deepEqual(
    H.KNOWN,
    E.CH.map((c) => c.need),
  );
});

test('the pieces are real DNA: A fits only T, C fits only G, and the drawing agrees', () => {
  const shape = (q) => {
    const d = H.piece(q).match(/ d="([^"]+)"/)[1];
    return { pegs: (d.match(/[LA]/g) || []).length, out: /L\d+ 40|V35/.test(d) };
  };
  for (const q of H.BASES) {
    const mate = H.PAIR[q];
    assert.equal(H.PAIR[mate], q);
    assert.equal(shape(q).pegs, shape(mate).pegs, `${q} and ${mate} have the same number of pegs`);
    assert.notEqual(shape(q).out, shape(mate).out, `${q} and ${mate}: one has pegs, one has holes`);
    for (const x of H.BASES)
      if (x !== mate) assert.ok(shape(x).pegs !== shape(q).pegs || shape(x).out === shape(q).out);
  }
});

test('every puzzle has exactly one solution, whatever the dice say', () => {
  for (let seed = 1; seed <= 400; seed++)
    for (let ch = 0; ch < 8; ch++) {
      const R = E.makeRng(seed * 97 + ch),
        c = E.CH[ch],
        v = {
          ch,
          key: c.key,
          need: c.need,
          seen: Object.fromEntries(KINDS.map((k) => [k, seed % 5])),
        };
      for (const k of ['copy', 'mend']) {
        const q = H.make(k, v, R);
        assert.ok(q.strand.length >= 4 && q.strand.length <= 6 && q.gaps.length >= 2);
        assert.ok(new Set(q.strand).size >= 2, 'one piece alone would solve it');
        assert.deepEqual(
          q.gaps,
          [...new Set(q.gaps)].sort((a, b) => a - b),
        );
      }
      const s = H.make('spot', v, R);
      assert.equal(s.a.filter((x, i) => x !== s.b[i]).length, 1);
      assert.notEqual(s.a[s.at], s.b[s.at]);
      const kin = H.make('kin', v, R).list.map((x) => x.join(''));
      assert.equal(kin.length, 4);
      assert.equal(new Set(kin).size, 3, 'only one pair is the same');
      const key = H.make('key', v, R);
      assert.equal(key.list.filter((x) => x === key.foot).length, 1);
      if (ch > 1) {
        const job = H.make('job', v, R);
        assert.ok(job.list.length >= 3 && job.list.length <= 4);
        assert.deepEqual([...job.list].sort(), [...job.jobs].sort());
        assert.ok(
          job.list.every((g) => H.KNOWN.indexOf(g) <= ch),
          'a gene the player has not met',
        );
      }
      if (H.DANGER[c.key]) {
        const r = H.make('ring', v, R);
        assert.equal(r.list.filter((g) => g === c.need).length, 1);
        assert.equal(new Set(r.list).size, r.list.length);
        for (const g of H.DANGER[c.key].not) assert.ok(!r.list.includes(g), `${g} could pass, too`);
      }
    }
});

test('Share brings or passes a gene exactly in the chapters that ask which one helps', () => {
  for (const c of E.CH) assert.equal(!!H.DANGER[c.key], !!(c.shareGene || c.hosts), c.key);
});

// Plays a chapter the way the page does. on: solve every puzzle, or none.
function game(ch, seed, diff, act, on, log, guided) {
  const S = E.startChapter(ch, E.makeRng(seed), { diff, noEvents: guided }),
    R = E.makeRng(seed ^ 0x3c6ef372),
    c = E.CH[ch],
    gene = c.carrier || c.need,
    bout = { at: -9, count: 0, last: null };
  const plan = (when, a, rep) => {
    if (!on || S.over || S.eventKey) return null;
    const has = S.cells.filter((x) => x.g.has(gene)).length,
      all = S.cells.filter((x) => x.g.has(c.need)),
      fresh = rep && all.filter((x) => rep.gained.some((q) => q.id === x.id && q.gene === c.need));
    return H.pick(
      {
        when,
        act: a,
        ch,
        gen: S.gen,
        gens: c.gens,
        gapped: S.gen + (rep ? 0 : 1) - bout.at,
        count: bout.count,
        skips: 0,
        last: bout.last,
        seen: log.seen,
        shares: !!H.DANGER[c.key],
        broken: S.cells.some((x) => x.bad),
        has: c.hosts ? 0 : has,
        lacks: S.cells.length - has,
        strike: E.odds(S).strike,
        virus: rep && rep.virus,
        lucky: !!rep && all.length > 0 && fresh.length === all.length,
      },
      R,
    );
  };
  const solve = (k, after) => {
    const turn = S.gen + (after ? 0 : 1);
    if (k !== 'lucky') {
      assert.ok(turn > 1 && turn < c.gens, 'none in the first or the last turn');
      assert.ok(turn - bout.at > 1, 'at most every second turn');
      assert.ok(++bout.count <= H.MOST);
      assert.notEqual(k, bout.last);
    }
    bout.at = turn;
    bout.last = k;
    log.seen[k] = (log.seen[k] || 0) + 1;
    const n = S.cells.length,
      m = E.mods(S),
      bad = S.cells.filter((x) => x.bad).length,
      e = S.energy,
      r = H.reward(E, S, k, R),
      now = S.cells.filter((x) => x.bad).length;
    assert.ok(S.cells.length - n + (bad - now) + (S.energy - e) <= 1, 'one thing at most');
    assert.ok(S.cells.length <= Math.max(n, m.cap) && S.energy <= m.maxE);
    assert.equal(
      new Set(S.cells.map((x) => x.id)).size,
      S.cells.length,
      'every cell has its own number',
    );
    if (r.cell) {
      const x = S.cells.at(-1),
        p = S.cells.find((q) => q.id === x.parent);
      assert.deepEqual([...x.g], [...p.g]);
      assert.ok(!x.bad && x.g !== p.g);
    }
  };
  let rep = {};
  while (!S.over) {
    if (S.eventKey) E.resolveEvent(S, R() < 0.5 ? 'a' : 'b');
    const a = act(S, rep);
    let k = plan('before', a);
    if (k) solve(k);
    rep = E.stepGen(S, a);
    k = plan('after', a, rep);
    if (k) solve(k, true);
  }
  return S.over === 'win';
}
const rate = (N, f) => {
  let w = 0;
  for (let s = 0; s < N; s++) w += f(s * 7919 + 13);
  return w / N;
};

test('solving puzzles never makes a chapter harder, and never gives it away', () => {
  for (const diff of ['easy', 'normal', 'hard'])
    E.CH.forEach((c, i) => {
      const log = { seen: {} },
        plain = rate(1000, (s) => game(i, s, diff, BOTS.smart, false, log)),
        hands = rate(1000, (s) => game(i, s, diff, BOTS.smart, true, log));
      assert.ok(hands > plain - 0.03, `${c.key} ${diff}: ${plain} became ${hands}`);
      assert.ok(hands < plain + 0.13, `${c.key} ${diff}: ${plain} became ${hands}`);
    });
});

test('every kind of puzzle comes up in a story, and none of them all the time', () => {
  const n = Object.fromEntries(KINDS.map((k) => [k, 0])),
    N = 200;
  for (let s = 0; s < N; s++) {
    const log = { seen: {} };
    for (let i = 0; i < 8; i++) game(i, s * 101 + i, 'easy', BOTS.smart, true, log);
    for (const k in log.seen) n[k] += log.seen[k] / N;
  }
  for (const k of KINDS) assert.ok(n[k] > 0.8 && n[k] < 7, `${k}: ${n[k].toFixed(1)} in a story`);
  const all = Object.values(n).reduce((a, b) => a + b, 0) / 8;
  assert.ok(all > 2 && all < 4, `${all.toFixed(1)} in a chapter`);
});

test('with puzzles, following the guide in Chapters 1 and 2 still nearly always wins', () => {
  for (const ch of [0, 1]) {
    const win = rate(800, (seed) => {
      const told = {},
        c = E.CH[ch];
      return game(
        ch,
        seed,
        ch ? 'easy' : 'first',
        (S, rep) => {
          const tip = FIRST.LESSONS[ch].guide(
            {
              gen: S.gen,
              gens: c.gens,
              have: E.carriers(S),
              win: c.win,
              canMutate: E.canAct(S, 'mutate'),
              canShare: E.canAct(S, 'share'),
              died: rep.died,
              broke: rep.broke,
              virus: rep.virus,
            },
            told,
          );
          told[tip.id] = 1;
          return tip.act;
        },
        true,
        { seen: {} },
        true,
      );
    });
    assert.ok(win >= 0.95, `Chapter ${ch + 1}: ${win}`);
  }
});

test('whoever skips twice in a row is left alone, even with a lucky cell', () => {
  const v = {
    when: 'before',
    act: 'grow',
    ch: 3,
    gen: 3,
    gens: 8,
    gapped: 9,
    count: 0,
    last: null,
  };
  assert.ok(H.pick({ ...v, skips: 1 }, () => 0));
  assert.equal(
    H.pick({ ...v, skips: 2 }, () => 0),
    null,
  );
  assert.equal(
    H.pick({ ...v, when: 'after', lucky: true, skips: 2 }, () => 0),
    null,
  );
  assert.equal(
    H.pick({ ...v, when: 'after', lucky: true, skips: 0, count: 3, gapped: 0 }, () => 0),
    'lucky',
  );
});
