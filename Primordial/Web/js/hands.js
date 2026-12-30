// ===================== HANDS-ON PUZZLES =====================
// Some moves the player does by hand: copy a gene, find the mistake, spot the lucky cell in the colony.
// Each puzzle is what the cells do in that very move, so solving it explains the button.
// Rules, words and drawings only: no DOM and no dice of its own. ui.js plays it, the tests read it.
(function (root) {
  'use strict';

  // A pairs with T and C with G. The pegs are real: A and T hold on with two bonds, C and G with three.
  const PAIR = { A: 'T', T: 'A', C: 'G', G: 'C' };
  const BASES = Object.keys(PAIR);
  const COLOR = { A: '#59d99a', T: '#ff9a7a', C: '#6cbcff', G: '#ffcf5a' };

  // What each gene does, in the fewest words that are still right.
  const GENE = {
    tool: ['Food maker', 'makes food'],
    shield: ['Heat shield', 'protects cells from heat'],
    nif: ['Nitrogen grabber', 'collects nitrogen'],
    oxy: ['Oxygen armor', 'cleans up oxygen poison'],
    pump: ['Power sharing', 'hands power to the giants'],
    glue: ['Cell glue', 'holds cells together'],
    sig: ['Handshake', 'opens the door to plants'],
    pal: ['Sun shield', 'makes sunscreen'],
    res: ['Resistance', 'stops the antibiotic'],
  };
  const KNOWN = ['tool', 'shield', 'nif', 'oxy', 'pump', 'glue', 'pal', 'res']; // one new gene per chapter
  // The danger that a gene from Share answers. not: genes that could pass for an answer, too.
  const DANGER = {
    swap: { text: 'The water gets hotter.', not: [] },
    oxygen: { text: 'Oxygen poisons the sea.', not: [] },
    merger: { text: 'The giants need power.', not: ['tool', 'oxy'] },
    land: { text: 'The sun burns the plants.', not: ['sig', 'shield'] },
    today: { text: 'An antibiotic is coming.', not: [] },
  };

  // ask: the task. slip: after a wrong tap. done: what it has to do with the player's cells.
  const WORDS = {
    copy: {
      ask: 'Copy this gene. Which piece fits?',
      slip: "That piece doesn't fit. Look at the pegs.",
      done: 'Copied! Growing cells do exactly this.',
      cell: 'Copied! Your own copy joins the colony.',
    },
    mend: {
      ask: 'This gene is broken. Which piece is missing?',
      slip: "That piece doesn't fit. Look at the pegs.",
      done: 'Mended! Shared DNA fixes broken cells like this.',
    },
    spot: {
      ask: 'One letter was copied wrong. Tap it in the copy.',
      slip: 'That one is right. Compare it with the letter above.',
      done: '{a} became {b}. A change like this is a mutation.',
    },
    kin: {
      ask: 'Which two cells have the same DNA?',
      slip: 'Those two differ. Compare them letter by letter.',
      done: 'A match! These two are the closest relatives.',
    },
    job: {
      ask: 'What does each gene do? Match the pairs.',
      slip: 'No, this gene {job}.',
      done: 'All matched! You know these genes now.',
    },
    ring: {
      ask: '{danger} Which gene helps?',
      slip: 'This gene {job}. Try another.',
      done: 'Right! Your cells try to take it from the neighbors.',
      host: 'Right! Your cells try to pass it on.',
    },
    key: {
      ask: 'A phage can only enter a cell it fits. Which one?',
      slip: 'It finds no hold there. Look at its foot.',
      done: 'That one! Real phages are just as picky.',
    },
    lucky: {
      ask: 'A lucky mistake! Find a cell that glows.',
      slip: 'An ordinary cell. Look for the glow.',
      done: 'You found it! Its copies will have {gene}, too.',
      cell: 'You found it! Its first copy has {gene}, too.',
    },
    danger: {
      ask: 'Who is in danger? Tap {n} cells without {gene}.',
      slip: 'This one has {gene}, so it is safer.',
      done: 'Right. Now watch who survives.',
    },
  };
  const INSCENE = { lucky: 1, danger: 1 }; // played with the real cells, not in the panel

  // ---------- when ----------
  const GAP = 2, // a puzzle at most every second turn
    MOST = 3, // and at most three in a chapter. The lucky cell comes on top, because it is good news
    TIRED = 2; // whoever skips two in a row is left alone until the next chapter
  // v: when ('before' or 'after' the move), act, key (chapter), gen, gens, gapped (turns from the last one to this turn), count,
  // skips, last (kind), seen (how often each was solved), shares (Share brings or passes a gene here),
  // broken, has, lacks (cells with and without the gene), strike (risk next turn), virus, lucky
  function pick(v, R) {
    if (v.skips >= TIRED) return null;
    if (v.when === 'after' && v.lucky) return 'lucky';
    if (v.gapped < GAP || v.count >= MOST || !v.gen || v.gens - v.gen <= 1) return null;
    let l = [];
    if (v.when === 'after') l = v.virus ? ['key'] : [];
    else if (v.act === 'mutate') l = ['spot', 'kin'];
    else if (v.act === 'share')
      l = [
        ...(v.shares ? ['ring'] : []),
        ...(v.broken ? ['mend'] : []),
        ...(v.ch > 1 ? ['key'] : []),
      ];
    else if (v.act === 'grow')
      l = [
        'copy',
        ...(v.ch ? ['spot', 'kin'] : []),
        ...(v.ch > 1 ? ['job'] : []),
        ...(v.strike >= 0.15 && v.has && v.lacks >= 3 ? ['danger'] : []),
      ];
    l = l.filter((k) => k !== v.last);
    const n = (k) => (v.seen || {})[k] || 0,
      least = Math.min(...l.map(n)),
      fresh = l.filter((k) => n(k) === least);
    return fresh[Math.floor(R() * fresh.length)] || null; // what the player has done least often comes first
  }

  // ---------- what ----------
  const any = (l, R) => l[Math.floor(R() * l.length)];
  function mix(l, R) {
    const a = [...l];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(R() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  // Never three of the same in a row, and always both kinds of pair, so nobody can win by tapping one piece.
  function strand(n, R) {
    const s = [];
    while (s.length < n) {
      const q = any(BASES, R);
      if (q !== s.at(-1) || q !== s.at(-2)) s.push(q);
    }
    if (new Set(s.map((q) => (q === 'A' || q === 'T' ? 2 : 3))).size < 2)
      s[Math.floor(R() * n)] = s[0] === 'A' || s[0] === 'T' ? 'C' : 'A';
    return s;
  }
  const SHAPE = { round: 'round', square: 'square', point: 'pointed', cross: 'cross-shaped' },
    SHAPES = Object.keys(SHAPE);
  // seen: how often the player has solved this kind. It grows a little, but never becomes long.
  function make(kind, v, R) {
    const lv = Math.min(2, (v.seen || {})[kind] || 0);
    if (kind === 'copy') {
      const s = strand(4 + lv, R);
      return { kind, strand: s, gaps: s.map((_, i) => i) };
    }
    if (kind === 'mend') {
      const s = strand(6, R);
      return {
        kind,
        strand: s,
        gaps: mix(
          s.map((_, i) => i),
          R,
        )
          .slice(0, 2 + (lv > 0))
          .sort((a, b) => a - b),
      };
    }
    if (kind === 'spot') {
      const a = strand(6 + lv, R),
        at = Math.floor(R() * a.length),
        b = [...a];
      b[at] = any(
        BASES.filter((q) => q !== a[at]),
        R,
      );
      return { kind, a, b, at };
    }
    if (kind === 'kin') {
      // four cousins: one letter apart, and only two are the same
      const a = strand(4, R),
        list = [a, a];
      while (list.length < 4) {
        const b = [...a];
        b[Math.floor(R() * 4)] = any(BASES, R);
        if (list.length > 2) b[Math.floor(R() * 4)] = any(BASES, R);
        if (list.every((q) => q.join('') !== b.join(''))) list.push(b);
      }
      return { kind, list: mix(list, R) };
    }
    if (kind === 'job') {
      const list = mix(KNOWN.slice(0, v.ch + 1), R).slice(0, 3 + (lv > 1 && v.ch > 2));
      return { kind, list, jobs: mix(list, R) };
    }
    if (kind === 'ring') {
      const no = [v.need, ...DANGER[v.key].not],
        more = mix(
          Object.keys(GENE).filter((g) => !no.includes(g)),
          R,
        );
      return { kind, need: v.need, list: mix([v.need, ...more.slice(0, v.ch > 1 ? 3 : 2)], R) };
    }
    if (kind === 'key') {
      const list = mix(SHAPES, R).slice(0, 3 + (lv > 0));
      return { kind, list, foot: any(list, R) };
    }
    return { kind, n: kind === 'danger' ? 3 : 1 };
  }

  // ---------- what for ----------
  // The player's work becomes part of the colony: a copied gene is one more real cell, a mended gene heals one.
  // Only on the easiest levels does a lucky cell get a head start: luck is what makes the others hard.
  // Where none of this makes sense, it earns 1 energy. Returns { cell }, { healed }, { energy } or {} when all is full.
  function reward(ENG, S, kind, R) {
    const m = ENG.mods(S),
      ok = S.cells.filter((x) => !x.bad),
      sick = S.cells.filter((x) => x.bad),
      gentle = S.diff === 'easy' || S.diff === 'first',
      lucky = gentle ? ok.filter((x) => x.g.has(ENG.CH[S.ch].need)) : [];
    if (
      (kind === 'copy' || (kind === 'lucky' && lucky.length)) &&
      ok.length &&
      S.cells.length < m.cap
    ) {
      const p = any(kind === 'lucky' ? lucky : ok, R),
        cell = { ...p, id: S.nid++, g: new Set(p.g), parent: p.id, gen: p.gen + 1, turn: S.gen };
      cell.how = { ...p.how };
      S.cells.push(cell);
      S.stats.born++;
      return { cell: cell.id };
    }
    if ((kind === 'mend' || kind === 'spot') && sick.length) {
      const x = any(sick, R);
      x.bad = false;
      return { healed: x.id };
    }
    if (S.energy >= m.maxE) return {};
    S.energy++;
    return { energy: 1 };
  }

  // ---------- drawings ----------
  // One DNA piece. up: it belongs to the lower strand and reaches up. Pegs of A and G fit into T and C.
  function piece(q, up) {
    const two = q === 'A' || q === 'T',
      out = q === 'A' || q === 'G' ? 1 : -1,
      E = 30;
    let d = `M5 0H39Q44 0 44 5V${E}`;
    for (const x of two ? [31, 13] : [35, 22, 9])
      d += two
        ? `H${x + 6}L${x} ${E + 10 * out}L${x - 6} ${E}`
        : `H${x + 4}V${E + 5 * out}A4 4 0 0 ${out > 0 ? 1 : 0} ${x - 4} ${E + 5 * out}V${E}`;
    d += 'H0V5Q0 0 5 0Z';
    return `<svg class="base" viewBox="0 ${up ? 0 : -1} 44 42" aria-hidden="true"><path d="${d}" fill="${COLOR[q]}"${up ? ' transform="matrix(1 0 0 -1 0 41)"' : ''}/><text x="22" y="${up ? 34 : 17}">${q}</text></svg>`;
  }
  // The foot of a phage and the lock of a cell are the same outline, once as a peg and once as a hole.
  const outline = (s) =>
    ({
      round: 'M-9 0V6A9 9 0 0 0 9 6V0Z',
      square: 'M-9 0V14H9V0Z',
      point: 'M-10 0L0 16L10 0Z',
      cross: 'M-4 0V5H-10V11H-4V16H4V11H10V5H4V0Z',
    })[s];
  const phage = (s) =>
    `<svg class="virus" viewBox="-24 -52 48 72" aria-hidden="true"><path d="M0 -50L15 -42V-26L0 -18L-15 -26V-42Z" fill="#b58cff" stroke="#e6d8ff" stroke-width="2"/><path d="M0 -18V0M-2 -2L-14 -10L-19 2M2 -2L14 -10L19 2" fill="none" stroke="#d9c6ff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="${outline(s)}" fill="#ffcf5a"/></svg>`;
  const lock = (s) =>
    `<svg viewBox="-34 -6 68 52" aria-hidden="true"><path d="M-30 14Q-30 0 -16 0H16Q30 0 30 14V26Q30 44 8 44H-8Q-30 44 -30 26Z" fill="#2f8f9f" stroke="#a5ecf0" stroke-width="2.5"/><path d="${outline(s)}" fill="#04141f"/><circle cx="-14" cy="30" r="4" fill="#7fd6dc"/><circle cx="13" cy="32" r="5" fill="#7fd6dc"/></svg>`;

  const api = { KNOWN, PAIR, BASES, COLOR, GENE, DANGER, WORDS, INSCENE, GAP, MOST, TIRED, SHAPE };
  Object.assign(api, { pick, make, reward, piece, phage, lock });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HANDS = api;
})(typeof window !== 'undefined' ? window : globalThis);
