// node --test tests/journal.test.js
const test = require('node:test'),
  assert = require('node:assert'),
  vm = require('node:vm'),
  fs = require('node:fs'),
  path = require('node:path');
const E = require('../Primordial/Web/js/engine.js'),
  J = require('../Primordial/Web/js/journal.js'),
  { BOTS } = require('./bots.js');
const web = path.join(__dirname, '../Primordial/Web'),
  read = (f) => fs.readFileSync(path.join(web, f), 'utf8');
const W = vm.runInNewContext(read('js/content.js') + ';PAPERS');
const win = (ch, traits = [], run = 'a') => ({
  kind: 'win',
  ch,
  key: E.CH[ch].key,
  gene: E.CH[ch].need,
  trait: traits[traits.length - 1] || '',
  traits,
  run,
  date: '2026-12-26',
});

// play until a win and keep the family tree the way the game does
function played(ch) {
  const c = E.CH[ch],
    gene = c.carrier || c.need;
  for (let seed = 1; seed < 400; seed++) {
    const S = E.startChapter(ch, E.makeRng(seed), { diff: 'easy' }),
      R = E.makeRng(seed + 7),
      kin = new Map(),
      see = () => {
        for (const x of S.cells) {
          const k = kin.get(x.id) || [x.parent, x.turn, -1];
          if (k[2] < 0 && x.g.has(gene) && !x.bad) k[2] = S.gen;
          kin.set(x.id, k);
        }
      };
    see();
    while (!S.over) {
      if (S.eventKey) E.resolveEvent(S, 'a');
      else E.stepGen(S, BOTS.smart(S, R));
      see();
    }
    if (S.over === 'win') return { S, kin, c, gene };
  }
}

test('saves from before the journal, and damaged ones, still load', () => {
  assert.deepEqual(J.clean({ best: { soup: { stars: 3 } } }).publications, []);
  assert.deepEqual(J.clean({ publications: 'x', author: 7 }).publications, []);
  const D = J.clean({
    publications: [null, {}, { id: 'ch1.AAAA', title: 'ok', ch: 0, citations: 'many' }],
    author: ' Dr. <b>Pip</b>\n ',
  });
  assert.equal(D.publications.length, 1);
  assert.equal(D.publications[0].citations, 0);
  assert.equal(D.author, 'Dr. bPip/b');
  assert.ok(J.name('x'.repeat(99)).length <= 32);
});

test('every chapter and every branch has words for a title, and titles read well', () => {
  const seen = new Set();
  for (const c of E.CH)
    for (const t of ['', ...Object.keys(E.TRAITS)]) {
      assert.ok(W.topics[c.key] && W.notes[c.key], c.key);
      if (t) assert.ok(W.who[t], t);
      const s = J.title(W, { key: c.key, trait: t });
      assert.ok(!/undefined|\s\s/.test(s) && /^[A-Z]/.test(s), s);
      assert.ok(J.wrap(s, 30, 514).length <= 4, 'too long for a cover: ' + s);
      seen.add(s);
    }
  assert.equal(seen.size, E.CH.length * (1 + Object.keys(E.TRAITS).length));
});

test('the same run always gets the same number, and it can never be a real DOI', () => {
  const a = J.runId(3, 'win', 'oxygen', 'careful', '12:growshare');
  assert.equal(a, J.runId(3, 'win', 'oxygen', 'careful', '12:growshare'));
  assert.notEqual(a, J.runId(3, 'win', 'oxygen', 'careful', '13:growshare'));
  assert.match(a, /^ch4\.[0-9A-Z]{4}$/);
  assert.doesNotMatch(J.doi({ id: a }), /10\.\d/);
});

test('one paper for each chapter and branch, and later wins cite earlier papers', () => {
  const D = J.clean({}),
    first = win(1, ['careful']),
    p = J.publish(D, W, first);
  assert.deepEqual(J.cite(D, first, p), [], 'a paper never cites itself');
  assert.equal(p.citations, 0);
  const next = win(2, ['careful', 'twins']),
    q = J.publish(D, W, next);
  assert.deepEqual(J.cite(D, next, q), [p]);
  assert.equal(p.citations, 1);
  assert.equal(J.publish(D, W, win(2, ['careful', 'twins'], 'b')), null, 'published already');
  J.cite(D, win(2, ['careful', 'twins']), null);
  assert.deepEqual(
    D.publications.map((x) => x.citations),
    [2, 1],
  );
  const lab = J.publish(D, W, { ...win(4), kind: 'lab', trait: 'classic', title: 'x' });
  J.cite(D, win(5, ['hardy']), null);
  assert.equal(lab.citations, 0, 'another chapter says nothing about this experiment');
  J.cite(D, win(4, ['hardy']), null);
  assert.equal(lab.citations, 1);
});

test('the tree on the cover is a small part of the real family tree', () => {
  for (let ch = 0; ch < E.CH.length; ch++) {
    const { S, kin, c } = played(ch),
      living = S.cells.filter((x) => !x.bad).map((x) => x.id),
      t = J.family(kin, living);
    assert.ok(t.length >= 2 && t.length <= 90, `${c.key}: ${t.length} lines`);
    assert.ok(t.filter((r) => r[3]).length <= 11);
    t.forEach(([up, born, got], i) => {
      assert.ok(up < i, 'parents come first');
      assert.ok(born <= c.gens && got <= c.gens);
      if (up >= 0) assert.ok(t[up][1] <= born, 'nobody is older than their parent');
    });
    assert.ok(
      t.some((r) => r[3] && r[2] >= 0),
      c.key + ': a winner carries the gene',
    );
  }
});

test('covers are complete drawings that need nothing from outside, whatever the name is', () => {
  const { S, kin, c } = played(3),
    D = J.clean({}),
    p = J.publish(D, W, {
      ...win(3, ['careful']),
      n: S.cells.length,
      k: 9,
      gens: c.gens,
      tree: J.family(
        kin,
        S.cells.map((x) => x.id),
      ),
    });
  const svg = J.cover(p, `O'Neil & "Pip"`, '#3fa7f0');
  assert.ok(!/undefined|NaN|<script|url\(|href/.test(svg));
  assert.ok(svg.includes('imaginary journal') && svg.includes(J.doi(p)));
  assert.ok(svg.includes('O&#39;Neil &#38; &#34;Pip&#34;'));
  assert.ok(J.cover(p, '', '#000').includes(J.NOBODY));
  // every tag that opens also closes, so it can be read as a picture
  const open = [];
  for (const [, end, tag, self] of svg.matchAll(/<(\/?)([a-z]+)[^>]*?(\/?)>/g))
    if (end) assert.equal(open.pop(), tag);
    else if (!self) open.push(tag);
  assert.deepEqual(open, []);
  assert.ok(JSON.stringify(p).length < 2500, 'a paper takes little room in the save');
});
