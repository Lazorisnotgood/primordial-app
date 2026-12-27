// The postcard: every line stays on the page, for every chapter, branch and shape.
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm'),
  E = require('../Primordial/Web/js/engine.js'),
  J = require('../Primordial/Web/js/journal.js'),
  M = require('../Primordial/Web/js/meta.js'),
  P = require('../Primordial/Web/js/postcard.js'),
  read = (f) => fs.readFileSync(path.join(__dirname, '../Primordial/Web', f), 'utf8'),
  PAPERS = vm.runInNewContext(read('js/content.js') + ';PAPERS', {}),
  GCOL = vm.runInNewContext(read('js/icons.js') + ';GCOL', {});

// A canvas that only takes notes. Letters are as wide as Helvetica's widest usual mix, so real text is narrower.
function paper() {
  const said = [],
    boxes = [],
    g = { said, boxes, fillStyle: '', font: '', textAlign: 'left' };
  const size = () => +g.font.match(/(\d+)px/)[1];
  g.measureText = (s) => ({
    width:
      [...s].reduce(
        (w, c) => w + (/[iljt.,:' ]/.test(c) ? 0.3 : /[A-Zmw@]/.test(c) ? 0.72 : 0.57),
        0,
      ) * size(),
  });
  g.fillText = (s, x, y) => {
    const w = g.measureText(s).width;
    said.push({ s, y, size: size(), left: g.textAlign === 'right' ? x - w : x, w });
  };
  g.fillRect = (x, y, w, h) => boxes.push([x, y, w, h]);
  g.drawImage = (...a) => (g.image = a);
  for (const k of ['strokeRect', 'save', 'restore', 'translate', 'rotate', 'scale', 'beginPath'])
    g[k] = () => {};
  for (const k of ['moveTo', 'bezierCurveTo', 'ellipse', 'arc', 'fill', 'stroke', 'rect', 'clip'])
    g[k] = () => {};
  return g;
}
const card = (over = {}) => ({
  title: 'How careful copiers survived the oxygen crisis',
  chapter: 'CHAPTER 4',
  code: 'doi:10.primordial/ch4.ABCD',
  note: 'Fig. 1. The last generation: 37 of 40 cells carry the gene.',
  stats: [
    ['2.2 billion', 'Years survived'],
    ['Principal Investigator', 'Lineage rank'],
    ['148.5', 'Impact factor'],
    ['10 of 10', 'Mutations unlocked'],
  ],
  by: 'Ada',
  address: 'kroy3.github.io/primordial-app',
  color: '#3fa7f0',
  art: null,
  brag: 'Luck did it.',
  ...over,
});

test('years survived come from the dates of the chapters', () => {
  assert.equal(P.span(P.years(E.CH, [0])), '200 million');
  assert.equal(P.span(P.years(E.CH, [0, 1, 2, 3])), '2.2 billion');
  assert.equal(P.span(P.years(E.CH, [0, 1, 2, 3, 4, 5, 6, 7])), '4 billion');
  assert.equal(P.span(P.years(E.CH, [5])), '300 million', 'one chapter counts only itself');
  assert.equal(P.span(P.years(E.CH, [7])), 'Under 1', 'germs do not need years');
});

test('nothing leaves the page or runs into something else', () => {
  let cards = 0;
  for (const kind of ['story', 'feed'])
    for (const c of E.CH)
      for (const trait of ['', ...Object.keys(E.TRAITS)])
        for (const rank of M.LADDER)
          for (const by of ['A', 'W'.repeat(32)]) {
            const g = paper(),
              F = P.SIZES[kind],
              d = card({
                title: J.title(PAPERS, { key: c.key, trait }),
                color: GCOL[c.need],
                by,
              });
            d.stats[1][0] = rank.name;
            const box = P.draw(g, kind, d);
            cards++;
            for (const t of g.said) {
              assert.ok(t.left >= 79 && t.left + t.w <= 1002, `${kind}: "${t.s}" is too wide`);
              assert.ok(t.y - t.size * 0.72 >= F.top - 1 && t.y <= F.end, `${kind}: "${t.s}"`);
              const mid = t.y - t.size * 0.35;
              assert.ok(mid < box.top || mid > box.top + box.high, `"${t.s}" is on the picture`);
            }
            assert.ok(box.high > 400, `${kind}: the picture is only ${box.high} high`);
            // two texts never share a spot
            g.said.forEach((a, i) =>
              g.said.slice(i + 1).forEach((b) => {
                const x = Math.min(a.left + a.w, b.left + b.w) - Math.max(a.left, b.left),
                  y = Math.min(a.y, b.y) - Math.max(a.y - a.size * 0.72, b.y - b.size * 0.72);
                assert.ok(x <= 0 || y <= 0, `${kind}: "${a.s}" and "${b.s}" overlap`);
              }),
            );
          }
  assert.ok(cards > 1000);
});

test('the photograph is cut to the frame, never stretched', () => {
  for (const kind of ['story', 'feed']) {
    const g = paper();
    P.draw(g, kind, card({ art: { width: 920, height: 760 } }));
    const [, sx, sy, sw, sh, , , w, h] = g.image;
    assert.ok(Math.abs(sw / sh - w / h) < 1e-6);
    assert.ok(sx >= -1e-6 && sy >= -1e-6 && sx + sw <= 920.001 && sy + sh <= 760.001);
  }
});

test('stories keep their words clear of the buttons Instagram lays on top', () => {
  assert.deepEqual([P.SIZES.story.w, P.SIZES.story.h], [1080, 1920]);
  assert.deepEqual([P.SIZES.feed.w, P.SIZES.feed.h], [1080, 1350]);
  assert.ok(P.SIZES.story.top >= 250 && P.SIZES.story.h - P.SIZES.story.end >= 250);
});

test('the caption says what is on the card and invites others', () => {
  const c = P.caption(card(), '\nhttps://kroy3.github.io/primordial-app/');
  for (const s of ['How careful copiers', '2.2 billion', '10 of 10', 'https://', '#evolution'])
    assert.ok(c.includes(s), s);
  assert.ok(P.say(card()).includes('A drawing of a colony'));
  assert.ok(P.say(card({ art: {} })).includes('A picture of your colony'));
});
