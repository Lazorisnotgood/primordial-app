// ===================== THE FIRST MINUTES =====================
// For players who have never heard of genes: the opening story, and the guide through their first game.
// Words and pure functions only: no DOM and no dice. ui.js draws it, the tests read it.
(function (root) {
  'use strict';

  // The opening story. Every tap does what the button says, in the same 3D world the game uses,
  // so the first real turn already looks familiar.
  // act: what happens to the colony. genes: Pip's DNA, as [kind, label, state]. view: camera distance.
  const SKIN = ['skin', 'builds skin'],
    EAT = ['eat', 'eats crumbs'];
  const OPENING = [
    {
      pic: 'ch1_open',
      small: 'About 4 billion years ago',
      title: 'How genes evolve',
      text: 'No fish. No plants. Only tiny cells in a warm sea.',
      go: 'Meet one',
    },
    {
      act: 'meet',
      view: 0.34,
      text: 'This is <b>Pip</b>, a single cell. Pip eats crumbs and splits in two. That is all.',
      go: 'Look inside',
    },
    {
      genes: [SKIN, EAT],
      text: 'Inside is a long thread: <b>DNA</b>. Think of it as a recipe book. One recipe is called a <b>gene</b>.',
      go: 'Copy the book',
    },
    {
      act: 'copy',
      view: 0.42,
      genes: [SKIN, EAT],
      text: 'Before a cell splits, it copies the whole book, so both halves get one. This copy is perfect.',
      go: 'Copy again',
    },
    {
      act: 'copy',
      view: 0.5,
      genes: [SKIN, EAT, ['eat', 'spare', 'spare']],
      text: 'Oops! This cell copied one recipe twice. Now it has a spare. A copying mistake is called a <b>mutation</b>.',
      go: 'Keep copying',
    },
    {
      act: 'change',
      view: 0.6,
      genes: [SKIN, EAT, ['eat', 'changing', 'changed']],
      text: 'Thousands of copies later, small mistakes pile up in the spare. Most do nothing. Some break a cell.',
      go: 'Keep copying',
    },
    {
      act: 'new',
      view: 0.66,
      genes: [SKIN, EAT, ['tool', 'makes food', 'new']],
      text: 'Then one spare does something new: it <b>makes food</b>. A new gene! Nobody planned it. It was luck.',
      go: 'And then?',
    },
    {
      act: 'starve',
      view: 0.6,
      genes: [SKIN, EAT, ['tool', 'makes food']],
      text: 'The crumbs run out. Cells without the new gene starve. This is called <b>natural selection</b>.',
      go: 'Let them grow',
    },
    {
      act: 'spread',
      view: 0.66,
      genes: [SKIN, EAT, ['tool', 'makes food']],
      text: 'The lucky ones split, and their copies carry the new gene. Copy, change, survive: that is <b>evolution</b>. It made every living thing, even you.',
      go: 'Your turn',
    },
  ];

  // The little colony in the opening story. It follows a script. In the game, luck decides.
  const colony = () => ({
    ch: 0,
    gen: 0,
    nid: 2,
    over: null,
    hosts: [],
    cells: [{ id: 1, parent: null, g: new Set(), how: {}, bad: false }],
  });
  function act(S, what) {
    const rep = { act: 'grow', born: 0, births: [], deaths: [], gained: [], got: [], died: 0 },
      copy = (p, bad = p.bad) => {
        const c = { id: S.nid++, parent: p.id, g: new Set(p.g), how: {}, bad };
        S.cells.push(c);
        rep.born++;
        rep.births.push(c.id);
        return c;
      },
      lucky = () => S.cells.filter((x) => x.g.has('tool'));
    if (what === 'copy') [...S.cells].forEach((x) => copy(x));
    if (what === 'change') [...S.cells].forEach((x, i) => copy(x, i % 2 === 1));
    if (what === 'new') {
      const c = copy(S.cells[0]);
      c.g.add('tool');
      rep.gained.push({ id: c.id, gene: 'tool' });
      S.gen = 3;
    }
    if (what === 'starve') {
      copy(lucky()[0]);
      const dead = S.cells.filter((x) => !x.g.has('tool'));
      rep.deaths = dead.map((x) => x.id);
      rep.died = dead.length;
      S.cells = lucky();
      S.gen = 7;
    }
    if (what === 'spread') for (let i = 0; i < 2; i++) lucky().forEach((x) => copy(x));
    return rep;
  }

  // ---------- the guide in the first game ----------
  // One short remark per turn, and the button it is about. It looks at what really happened, so it never promises luck.
  const GUIDE = {
    start:
      'You have 6 cells, and none can make food yet. Tap <b>Grow</b>: every cell makes a copy of itself.',
    again: 'Every copy is a chance for a lucky mistake. No luck yet, so tap <b>Grow</b> again.',
    mutate:
      'Still no luck. Try <b>Mutate</b>: half your cells copy in a hurry. That breaks some, but new genes are far more likely.',
    more: 'Not yet. Luck takes many tries. Tap <b>Mutate</b> again.',
    save: 'Mutate costs 2 energy. <b>Grow</b> first: it gives you 1 back.',
    gene: 'There it is: a cell that makes its own food [tool]! Tap <b>Grow</b>, and its copies get the gene too.',
    select:
      'Only cells without [tool] starve. The ones that have it live on. That is <strong>natural selection</strong>.',
    broken:
      "Gray cells are broken copies. Most mistakes don't help. Keep growing the healthy ones.",
    spread: 'More and more cells carry [tool]. <b>Grow</b> spreads it further.',
    goal: 'You have enough cells with [tool]. Now keep them alive until the last turn.',
    hold: 'Looking good. <b>Grow</b> to stay ahead.',
    last: 'Last turn! After this the food is gone for good. <b>Grow</b> once more.',
    lost: 'The gene died out again. Even a good gene needs luck. Look for a new one with <b>Mutate</b>.',
  };
  // v: gen, gens, have, win, canMutate, died, broke. said: what the player has already read.
  function guide(v, said = {}) {
    const pick = (id, a = 'grow') => ({ id, act: a, text: GUIDE[id] });
    if (!v.gen) return pick('start');
    if (!v.have) {
      if (v.gen === 1) return pick('again');
      if (!v.canMutate) return pick('save');
      return pick(said.gene ? 'lost' : said.mutate ? 'more' : 'mutate', 'mutate');
    }
    if (!said.gene) return pick('gene');
    if (v.died && !said.select) return pick('select');
    if (v.gens - v.gen === 1) return pick('last');
    if (v.have >= v.win && !said.goal) return pick('goal');
    if (v.broke && !said.broken) return pick('broken');
    return pick(v.have < v.win ? 'spread' : 'hold');
  }
  // ---------- the guide in Chapter 2 ----------
  // Growing alone nearly always loses here, so this is where a player learns why the moves differ.
  const GUIDE2 = {
    start:
      'The water is heating up, and none of your cells can stand it. Tap <b>Grow</b> first: more cells can meet more neighbors.',
    share:
      'The orange neighbors already have the heat shield [shield]. Tap your new button, <b>Share</b>: your cells try to take their gene.',
    again: 'No luck. Each cell has only a small chance to get [shield], so tap <b>Share</b> again.',
    save: 'Share costs 1 energy, and you have none left. Tap <b>Grow</b>: it gives you 1 back.',
    one: 'It worked! One cell took [shield] from a neighbor. One accident could undo that, so <b>Share</b> once more.',
    gene: 'Your cells got [shield] from neighbors, not from a mistake. Now tap <b>Grow</b>: every copy gets the gene, too.',
    virus:
      'A virus slipped in while your cells were sharing. That is the risk of Share. <b>Grow</b> makes up for the loss.',
    select:
      'Only cells without [shield] die in the heat. The others live on: <strong>natural selection</strong> again. Keep growing.',
    shelter:
      'New button: Shelter. For one turn fewer cells die, but nobody copies. You have [shield] already, so <b>Grow</b> is better now.',
    wait: 'New button: Shelter. For one turn fewer cells die, but it brings no gene. You still need [shield], so try <b>Share</b>.',
    spread:
      '[shield] is spreading, because cells that have it survive and copy. Tap <b>Grow</b> again.',
    goal: 'You have enough cells with [shield] now. <b>Grow</b> to keep it that way until the last turn.',
    hold: 'Looking good. <b>Grow</b> to stay ahead of the heat.',
    last: 'Last turn! Now the water boils, and only cells with [shield] survive. <b>Grow</b> once more.',
    lost: 'The gene died out again. Your neighbors still have it, so <b>Share</b> once more.',
  };
  // v: also canShare and virus. Two cells with the gene are much safer than one, so it asks for a second.
  function guide2(v, said = {}) {
    const pick = (id, a = 'grow') => ({ id, act: a, text: GUIDE2[id] }),
      left = v.gens - v.gen;
    if (!v.gen) return pick('start');
    if (left === 1) return pick('last');
    if (v.have < 2) {
      if (!v.canShare) return pick('save');
      if (v.have) return pick('one', 'share');
      if (!said.share) return pick('share', 'share');
      if (v.gen >= 4 && !said.wait && !said.shelter) return pick('wait', 'share');
      return pick(said.one || said.gene ? 'lost' : 'again', 'share');
    }
    if (!said.gene) return pick('gene');
    if (v.gen >= 4 && !said.shelter && !said.wait) return pick('shelter');
    if (v.virus && !said.virus) return pick('virus');
    if (v.died && !said.select) return pick('select');
    if (v.have >= v.win) return pick(said.goal ? 'hold' : 'goal');
    return pick('spread');
  }

  // One new thing at a time. In Chapter 1 the first two turns have one button, then Mutate joins it.
  // In Chapter 2 Share joins first, and Shelter when the heat becomes dangerous. Mutate rests: it can hardly help here.
  const moves = (gen, ch = 0) =>
    ch
      ? ['grow', ...(gen ? ['share'] : []), ...(gen >= 4 ? ['shelter'] : [])]
      : gen < 2
        ? ['grow']
        : ['grow', 'mutate'];
  // What changes with the chapter while the guide is there.
  const LESSONS = [
    { guide, goal: 'cells that can make food [tool]', fate: 'starve', died: 'starved' },
    {
      guide: guide2,
      goal: 'cells with a heat shield [shield]',
      fate: 'die',
      died: 'died in the heat',
    },
  ];

  // ---------- after the guide ----------
  // On the easiest level, until a chapter is won for the first time: where the gene stands and what moves it on.
  // Phage-Bot goes first. This fills the turns in which it has nothing to say.
  const NEXT = {
    luck: 'No cell has {g} yet. Every copy is a chance, and <b>Mutate</b> makes a lucky mistake more likely.',
    luckSave:
      'No cell has {g} yet. Every copy is a chance, so <b>Grow</b>. It also earns energy for Mutate.',
    half: 'So far you only have [half]. A copy of such a cell needs one more lucky mistake to get {g}.',
    ask: 'No cell has {g} yet, but your neighbors do. <b>Share</b> can bring it in.',
    askSave:
      'No cell has {g} yet. Your neighbors do, but Share costs 1 energy. <b>Grow</b> earns it.',
    spread: 'You have {k} of the {n} cells you need. <b>Grow</b> copies them together with {g}.',
    keep: 'Enough cells have {g}. Now keep them alive until the last turn.',
    crew: 'Nobody can help the {who} yet, because no healthy cell has {c}. <b>Mutate</b> finds it faster than Grow.',
    crewSave:
      'Nobody can help the {who} yet, because no healthy cell has {c}. <b>Grow</b> is a chance and earns energy.',
    reach:
      'You have {k} of the {n} {who} you need. More cells with {c} make <b>Share</b> work better.',
    reachSave:
      'You have {k} of the {n} {who} you need. Share costs 1 energy, and <b>Grow</b> earns it.',
    won: 'Enough {who} have {g}. Every extra one is a step toward more stars.',
  };
  // v: have, win, half (cells with only the first step), hosts, crew (cells that can reach a host), neighbors,
  // canShare, canMutate
  function next(v) {
    if (v.hosts) {
      if (v.have >= v.win) return 'won';
      if (!v.crew) return v.canMutate ? 'crew' : 'crewSave';
      return v.canShare ? 'reach' : 'reachSave';
    }
    if (v.have >= v.win) return 'keep';
    if (v.have) return 'spread';
    if (v.neighbors) return v.canShare ? 'ask' : 'askSave';
    if (v.half) return 'half';
    return v.canMutate ? 'luck' : 'luckSave';
  }

  const api = { OPENING, GUIDE, GUIDE2, LESSONS, NEXT, colony, act, guide, guide2, moves, next };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FIRST = api;
})(typeof window !== 'undefined' ? window : globalThis);
