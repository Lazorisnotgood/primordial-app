// ===================== PRIMORDIAL SCIENCE =====================
// The imaginary journal that publishes what the player finds out: papers, citations and covers.
// Pure rules over the saved progress and plain strings, no DOM and no network, so the tests can run all of it.
// The words are in content.js (PAPERS).
(function (root) {
  'use strict';
  const NOBODY = 'Lead Researcher';

  // ---------- the save ----------
  const whole = (x) => (Number.isFinite(x) && x > 0 ? Math.floor(x) : 0);
  const okPaper = (p) =>
    !!p && typeof p.id === 'string' && typeof p.title === 'string' && Number.isInteger(p.ch);
  // Older saves know nothing about the journal, and a damaged one must not stop the game.
  function clean(D) {
    D.publications = (Array.isArray(D.publications) ? D.publications : []).filter(okPaper);
    D.publications.forEach((p) => (p.citations = whole(p.citations)));
    D.author = name(D.author);
    return D;
  }
  // What a player typed, as it may appear on a cover. Empty means: not asked yet, or no wish.
  const name = (s) =>
    typeof s === 'string'
      ? s
          .replace(/[\u0000-\u001f\u007f<>]/g, '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 32)
      : '';

  // ---------- papers ----------
  function hash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    return (h ^ (h >>> 13)) >>> 0;
  }
  // The same run always gets the same number. It looks like a DOI on purpose, but a real one can't have
  // letters after the "10.", so it can never point to somebody's work.
  const runId = (ch, ...run) =>
    `ch${ch + 1}.${(hash(run.join('|')) % 1679616).toString(36).toUpperCase().padStart(4, '0')}`;
  const doi = (p) => 'doi:10.primordial/' + p.id;

  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  function title(W, x) {
    const { gene, crisis } = W.topics[x.key],
      who = W.who[x.trait] || W.who.none;
    return [
      `How ${who} survived ${crisis}`,
      `${cap(gene)} carries ${who} through ${crisis}`,
      `${cap(crisis)}: ${gene} spreads through ${who}`,
    ][hash(x.key + x.trait) % 3];
  }
  // One paper for each chapter and branch, and one for each experiment.
  const same = (p, x) => p.kind === x.kind && p.ch === x.ch && (p.trait || '') === (x.trait || '');

  // A win or a supported hypothesis. Returns the new paper, or null if this was published before.
  function publish(D, W, x) {
    if (D.publications.some((p) => same(p, x))) return null;
    const p = {
      id: x.id || runId(x.ch, x.kind, x.key, x.trait || '', x.run),
      kind: x.kind,
      ch: x.ch,
      gene: x.gene,
      trait: x.trait || '',
      title: x.title || title(W, x),
      date: x.date,
      citations: 0,
    };
    for (const k of ['n', 'k', 'gens', 'stars', 'tree', 'bars', 'after', 'note', 'bold'])
      if (x[k] != null) p[k] = x[k];
    D.publications.push(p);
    return p;
  }
  // A later win cites what it is built on: papers about a branch in this family, about this gene,
  // and the experiment behind this chapter. At most once per paper and win.
  function cite(D, x, fresh) {
    const hit = D.publications.filter(
      (p) =>
        p !== fresh &&
        p.kind !== 'issue' &&
        (p.kind === 'lab'
          ? p.ch === x.ch
          : p.trait
            ? x.traits.includes(p.trait)
            : p.gene === x.gene),
    );
    hit.forEach((p) => p.citations++);
    return hit;
  }

  // ---------- the family tree on the cover ----------
  // kin: for every cell that ever lived, [parent, turn it was born, turn it got the gene or -1].
  // Returns a small part of the real tree: some living cells and all their ancestors.
  function family(kin, living, max = 11) {
    const has = living.filter((id) => kin.get(id)[2] >= 0),
      not = living.filter((id) => kin.get(id)[2] < 0),
      some = (l, n) =>
        l.length <= n ? l : Array.from({ length: n }, (_, i) => l[Math.floor((i * l.length) / n)]),
      tips = [...some(has, max - Math.min(2, not.length)), ...some(not, 2)],
      keep = new Set();
    for (let id of tips)
      for (; id != null && kin.has(id) && !keep.has(id); id = kin.get(id)[0]) keep.add(id);
    const kids = (id) =>
        [...keep].filter((q) => kin.get(q)[0] === id).sort((a, b) => kin.get(b)[1] - kin.get(a)[1]),
      rows = [];
    const walk = (id, up) => {
      const at = rows.length,
        [, born, got] = kin.get(id);
      rows.push([up, born, got, tips.includes(id) ? 1 : 0]);
      kids(id).forEach((q) => walk(q, at));
    };
    [...keep].filter((id) => !keep.has(kin.get(id)[0])).forEach((id) => walk(id, -1));
    return rows;
  }

  // ---------- the cover ----------
  // One flat drawing in black, white and one color. The page shows it, and it turns into a picture for sharing.
  const FONT = 'Helvetica, Arial, sans-serif',
    X = 40,
    WIDE = 600,
    HIGH = 800;
  const esc = (s) =>
    String(s)
      .replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
      .replace(/\u00a0/g, ' ');
  // close enough to break lines without a page to measure on
  const wide = (s, size) =>
    [...s].reduce(
      (w, c) =>
        w +
        (/[iljtfrI.,:;'|!() -]/.test(c)
          ? 0.33
          : /[mwMW@]/.test(c)
            ? 0.89
            : /[A-Z]/.test(c)
              ? 0.72
              : c > '\u2e7f'
                ? 1.05
                : 0.58),
      0,
    ) * size;
  function wrap(s, size, max) {
    const out = [''];
    for (const word of s.split(' ')) {
      const t = out[out.length - 1];
      if (t && wide(t + ' ' + word, size) > max) out.push(word);
      else out[out.length - 1] = t ? t + ' ' + word : word;
    }
    return out;
  }
  const text = (x, y, size, s, o = '') =>
    `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" ${o}>${esc(s)}</text>`;
  const BOLD = 'font-weight="700"',
    END = 'text-anchor="end"';

  function treeArt(p, col, top, high) {
    const last = Math.max(p.gens || 1, ...p.tree.map((r) => r[1])),
      gap = Math.min(28, high / p.tree.length),
      y = (i) => top + (high - gap * (p.tree.length - 1)) / 2 + i * gap,
      x = (t) => X + 14 + (t / last) * (WIDE - 2 * X - 40),
      at = (n) => Math.round(n * 10) / 10;
    let s = '';
    p.tree.forEach(([up, born, got, tip], i) => {
      const end = tip ? last : Math.max(born, ...p.tree.filter((r) => r[0] === i).map((r) => r[1]));
      if (up >= 0) {
        const c = got >= 0 && got <= born ? col : '#111';
        s += `<path d="M${at(x(born))} ${at(y(up))}V${at(y(i))}" stroke="${c}" stroke-width="3"/>`;
      }
      const g = got < 0 ? last + 1 : Math.max(born, got);
      if (g > born)
        s += `<path d="M${at(x(born))} ${at(y(i))}H${at(x(Math.min(g, end)))}" stroke="#111" stroke-width="3"/>`;
      if (g <= end)
        s += `<path d="M${at(x(g))} ${at(y(i))}H${at(x(end))}" stroke="${col}" stroke-width="6"/>`;
    });
    p.tree.forEach(([, born, got, tip], i) => {
      if (tip)
        s += `<circle cx="${at(x(last) + 10)}" cy="${at(y(i))}" r="${Math.min(10, gap * 0.42)}" fill="${got >= 0 ? col : '#fff'}" stroke="#111" stroke-width="3"/>`;
      const more = tip || p.tree.some((r) => r[0] === i && r[1] > got); // else the dot would hang in the air
      if (more && (got > born || (got >= 0 && p.tree[i][0] < 0)))
        s += `<circle cx="${at(x(Math.max(born, got)))}" cy="${at(y(i))}" r="6" fill="#fff" stroke="${col}" stroke-width="4"/>`;
    });
    return `<g fill="none">${s}</g>`;
  }
  function barArt(p, col, top, high) {
    const m = Math.max(1, ...p.bars.map((b) => b[1])),
      gap = high / p.bars.length;
    return p.bars
      .map(([n, v], i) => {
        const y = top + i * gap + gap * 0.42,
          w = Math.max(3, (v / m) * (WIDE - 2 * X));
        return (
          text(X, y - 5, 17, n, BOLD) +
          `<rect x="${X}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${(gap * 0.4).toFixed(1)}" fill="${v === m ? col : '#111'}"/>`
        );
      })
      .join('');
  }
  // Special issues have a drawing of their own, made of the numbers in the text.
  const ART = {
    // cultures of bacteria: the earlier the lucky cell, the bigger the jackpot
    jackpot: (col, top, high) =>
      [1, 0, 2, 0, 24, 1]
        .map((n, i) => {
          const x = X + 44 + i * 87,
            y = top + high * 0.62;
          let s = `<rect x="${x - 34}" y="${top + 10}" width="68" height="${high * 0.72}" rx="34" fill="none" stroke="#111" stroke-width="4"/>`;
          for (let k = 0; k < 27; k++)
            s += `<circle cx="${x - 16 + (k % 3) * 16}" cy="${y - Math.floor(k / 3) * 17}" r="6" fill="${k < n ? col : '#d8d8d8'}"/>`;
          return s;
        })
        .join(''),
    // 250 dots, a million viruses each
    sea: (col, top, high) =>
      Array.from({ length: 250 }, (_, i) => {
        const a = i * 2.39996,
          r = Math.sqrt((i + 0.5) / 250) * high * 0.5;
        return `<circle cx="${(WIDE / 2 + r * 1.35 * Math.cos(a)).toFixed(1)}" cy="${(top + high / 2 + r * Math.sin(a)).toFixed(1)}" r="5" fill="${i % 9 ? '#111' : col}"/>`;
      }).join(''),
    // 48,502 letters and 735,000 letters, as rings
    giants(col, top, high) {
      const R = high * 0.44,
        r = (R * 48502) / 735000,
        y = top + high / 2;
      return `<circle cx="${WIDE - X - R - 8}" cy="${y}" r="${R.toFixed(1)}" fill="none" stroke="${col}" stroke-width="9"/><circle cx="${X + 52}" cy="${y}" r="${r.toFixed(1)}" fill="none" stroke="#111" stroke-width="9"/>${text(X + 52, y + 50, 16, 'Lambda', BOLD + ' text-anchor="middle"')}${text(WIDE - X - R - 8, y + 6, 20, 'The largest one', BOLD + ' text-anchor="middle"')}`;
    },
    rescue(col, top, high) {
      const y = top + high / 2,
        x = WIDE / 2;
      let s = `<rect x="${x - 88}" y="${y - 36}" width="176" height="72" rx="36" fill="${col}"/>`;
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 - Math.PI / 2,
          turn = Math.round((a * 180) / Math.PI + 90);
        s += `<g transform="translate(${(x + Math.cos(a) * 205).toFixed(1)} ${(y + Math.sin(a) * high * 0.4).toFixed(1)}) rotate(${turn})"><path d="M0 -30L16 -20V-2L0 8L-16 -2V-20Z" fill="#111"/><path d="M0 8V30M0 30L-14 20L-20 38M0 30L14 20L20 38" fill="none" stroke="#111" stroke-width="4"/></g>`;
      }
      return s;
    },
  };
  function cover(p, who, col) {
    const size = p.title.length > 74 ? 30 : 34,
      lines = wrap(p.title, size, WIDE - 2 * X - 6).slice(0, 4),
      base = 668 - (lines.length - 1) * (size + 5),
      top = 186,
      high = base - size - top - 34,
      note = p.tree
        ? `${p.k} of ${p.n} cells carry the gene after ${p.gens} turns`
        : p.note
          ? p.note
          : p.after
            ? `Repeats an experiment by ${p.after}`
            : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDE} ${HIGH}" width="${WIDE}" height="${HIGH}" role="img" aria-label="${esc(`Cover of Primordial Science, an imaginary journal. ${p.title}. By ${who || NOBODY}.`)}"><rect width="${WIDE}" height="${HIGH}" fill="#fff"/><rect width="${WIDE}" height="14" fill="${col}"/>${text(X, 46, 15, p.kind === 'issue' ? `Number ${p.ch + 1}` : `Chapter ${p.ch + 1}`, BOLD)}${text(WIDE - X, 46, 15, p.date, END)}${text(X - 3, 112, 67, 'Primordial', 'font-weight="700" letter-spacing="-3"')}${text(WIDE - X, 112, 41, 'Science', `fill="${'#111'}" ${END} letter-spacing="-1"`)}<rect x="${X}" y="130" width="${WIDE - 2 * X}" height="5" fill="#111"/>${text(X, 156, 15, p.kind === 'lab' ? 'Replication report' : p.kind === 'issue' ? 'Special issue' : 'Feature article', BOLD)}${p.tree ? treeArt(p, col, top, high) : p.bars ? barArt(p, col, top, high) : ART[p.trait] ? ART[p.trait](col, top, high) : ''}${lines.map((l, i) => text(X, base + i * (size + 5), size, l, BOLD)).join('')}${text(X, 702, 21, who || NOBODY)}<rect x="${X}" y="722" width="${WIDE - 2 * X}" height="2" fill="#111"/>${text(X, 745, 14, note)}${text(WIDE - X, 745, 14, doi(p), END)}${text(X, 772, 13, 'An imaginary journal from the game Primordial. Not a real publication.', 'fill="#444"')}</svg>`;
  }

  const api = { NOBODY, clean, name, hash, runId, doi, title, publish, cite, family, wrap, cover };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.JOURNAL = api;
})(typeof window !== 'undefined' ? window : globalThis);
