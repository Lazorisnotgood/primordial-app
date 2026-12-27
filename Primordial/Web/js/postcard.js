// ===================== THE POSTCARD =====================
// What a run looks like when you send it to somebody: one flat page with a picture of the player's own colony.
// It only draws on the 2D canvas it is given, so the tests can check every line without a browser.
(function (root) {
  'use strict';
  const FONT = 'Helvetica, Arial, sans-serif',
    INK = '#111',
    GRAY = '#5b5b5b',
    PAPER = '#fbfaf6',
    X = 80, // the margin on both sides
    WIDE = 1080,
    BODY = WIDE - 2 * X;
  // top and end: the part of the page that carries words. Instagram lays its own buttons
  // over the first and last 250 pixels of a story, so there is only color.
  const SIZES = {
    story: { w: WIDE, h: 1920, top: 262, end: 1662, head: 66, lines: 4 },
    feed: { w: WIDE, h: 1350, top: 74, end: 1290, head: 54, lines: 3 },
  };

  // ---------- numbers ----------
  // "2.4 billion years ago" and "Today" are all it needs. In millions of years.
  const ago = (era) => {
    const m = era.match(/([\d.]+) (billion|million)/);
    return m ? m[1] * (m[2] === 'billion' ? 1000 : 1) : 0;
  };
  // How long a family lasted: the time between the start of every chapter it won and the start of the next one.
  const years = (CH, won) =>
    won.reduce((a, i) => a + ago(CH[i].era) - (CH[i + 1] ? ago(CH[i + 1].era) : 0), 0);
  function span(my) {
    if (my >= 1000) return `${Math.round(my / 100) / 10} billion`;
    return my > 0 ? `${Math.round(my)} million` : 'Under 1'; // germs need weeks, not years
  }

  // ---------- drawing ----------
  const font = (g, size, bold = true) => (g.font = `${bold ? 700 : 400} ${size}px ${FONT}`);
  // the biggest size, up to max, at which the text is no wider than room
  function fit(g, s, max, room) {
    let size = max;
    for (; size > 14; size--) {
      font(g, size);
      if (g.measureText(s).width <= room) break;
    }
    return size;
  }
  function wrap(g, s, room) {
    const out = [''];
    for (const word of s.split(' ')) {
      const t = out[out.length - 1];
      if (t && g.measureText(t + ' ' + word).width > room) out.push(word);
      else out[out.length - 1] = t ? t + ' ' + word : word;
    }
    return out;
  }
  function put(g, s, x, y, color = INK, align = 'left') {
    g.fillStyle = color;
    g.textAlign = align;
    g.fillText(s, x, y);
  }
  const rule = (g, y, h = 3) => {
    g.fillStyle = INK;
    g.fillRect(X, y, BODY, h);
  };
  // black or white, whichever is easier to read on this color
  function on(color) {
    const [r, b, c] = [1, 3, 5].map((i) => {
      const v = parseInt(color.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * b + 0.0722 * c > 0.179 ? INK : '#fff';
  }

  // Without WebGL there is no colony to photograph. Then it is drawn: flat cells with their DNA and the gene.
  const SPOTS = [
    [0.2, 0.34, 1, -0.3],
    [0.42, 0.24, 0.8, 0.4],
    [0.63, 0.4, 1.15, 0.1],
    [0.85, 0.27, 0.85, -0.5],
    [0.32, 0.66, 1.1, 0.35],
    [0.12, 0.76, 0.75, 0.8],
    [0.55, 0.77, 0.85, -0.2],
    [0.8, 0.7, 1.05, 0.5],
  ];
  function colony(g, x, y, w, h, color) {
    const r = Math.min(w / 11, h / 6.4);
    g.fillStyle = '#0d3a4a';
    g.fillRect(x, y, w, h);
    for (const [u, v, k, turn] of SPOTS) {
      g.save();
      g.translate(x + u * w, y + v * h);
      g.rotate(turn);
      g.scale(k, k);
      g.lineCap = 'round';
      g.strokeStyle = '#8fd9ee';
      g.lineWidth = r * 0.07;
      g.beginPath(); // the tail
      g.moveTo(-r * 1.3, 0);
      g.bezierCurveTo(-r * 1.6, -r * 0.4, -r * 1.8, r * 0.4, -r * 2.1, 0);
      g.stroke();
      g.fillStyle = '#2f9db8';
      g.strokeStyle = '#d3f4fb';
      g.lineWidth = r * 0.13;
      g.beginPath();
      g.ellipse(0, 0, r * 1.35, r, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.strokeStyle = '#eafcff';
      g.lineWidth = r * 0.09;
      g.beginPath(); // the DNA
      g.moveTo(-r * 0.7, 0);
      g.bezierCurveTo(-r * 0.3, -r * 0.9, r * 0.1, r * 0.9, r * 0.45, -r * 0.1);
      g.stroke();
      g.fillStyle = color;
      g.beginPath();
      g.arc(r * 0.72, r * 0.05, r * 0.24, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  }

  // d: { title, chapter, code, note, stats: [[value, label], ...], by, address, color, art }
  // art is a canvas with the photograph, or null.
  function draw(g, kind, d) {
    const F = SIZES[kind],
      tint = on(d.color);
    g.textBaseline = 'alphabetic';
    g.fillStyle = PAPER;
    g.fillRect(0, 0, F.w, F.h);
    g.fillStyle = d.color;
    if (kind === 'story') {
      g.fillRect(0, 0, F.w, 190);
      g.fillRect(0, F.h - 190, F.w, 190);
    } else g.fillRect(0, 0, F.w, 26);

    // from the top: the name of the journal, the chapter and the number of the run
    let y = F.top;
    const mast = fit(g, 'PRIMORDIAL SCIENCE', 90, BODY);
    y += mast * 0.72;
    put(g, 'PRIMORDIAL SCIENCE', X, y);
    y += 24;
    const pill = fit(g, d.chapter, 28, BODY * 0.6),
      long = g.measureText(d.chapter).width + 40;
    g.fillStyle = d.color;
    g.fillRect(X, y, long, 52);
    put(g, d.chapter, X + 20, y + 26 + pill * 0.36, tint);
    font(g, 25, false);
    put(g, d.code, X + BODY, y + 35, GRAY, 'right');
    const top = y + 52 + 24;

    // from the bottom: who, where, the four numbers, the headline. The picture gets everything in between
    y = F.end;
    font(g, 23, false);
    put(g, 'An imaginary journal. The evolution is real.', X, y, GRAY);
    y -= 38;
    const by = fit(g, 'By ' + d.by, 32, d.address ? BODY * 0.5 : BODY);
    font(g, by);
    put(g, 'By ' + d.by, X, y);
    if (d.address) {
      font(g, 25, false);
      put(g, d.address, X + BODY, y, INK, 'right');
    }
    y -= 58;
    rule(g, y);
    const col = BODY / d.stats.length;
    y -= 22;
    font(g, 23, false);
    d.stats.forEach(([, label], i) => put(g, label, X + i * col, y, GRAY));
    y -= 34;
    d.stats.forEach(([value], i) => {
      const words = String(value).split(' '),
        two = words.length > 1 && !/^\d+ of/.test(value),
        l = two ? [words.slice(0, -1).join(' '), words[words.length - 1]] : [String(value)],
        size = Math.min(...l.map((s) => fit(g, s, two ? 40 : 54, col - 36)));
      font(g, size);
      l.forEach((s, k) => put(g, s, X + i * col, y - (l.length - 1 - k) * (size + 4)));
    });
    y -= 92;
    rule(g, y);
    y -= 32;
    let head = F.head,
      lines;
    do {
      font(g, head);
      lines = wrap(g, d.title, BODY);
      head -= 2;
    } while (lines.length > F.lines && head > 20);
    head += 2;
    y -= head * 0.1;
    lines.forEach((s, i) => put(g, s, X, y - (lines.length - 1 - i) * head * 1.1));
    y -= (lines.length - 1) * head * 1.1 + head * 0.78 + 26;
    font(g, 24, false);
    put(g, d.note, X, y, GRAY);
    y -= 24 + 18;

    const high = y - top;
    if (d.art) {
      // cut the picture to the frame, never stretch it
      const k = Math.max(BODY / d.art.width, high / d.art.height),
        w = BODY / k,
        h = high / k;
      g.drawImage(d.art, (d.art.width - w) / 2, (d.art.height - h) / 2, w, h, X, top, BODY, high);
    } else {
      g.save();
      g.beginPath();
      g.rect(X, top, BODY, high);
      g.clip();
      colony(g, X, top, BODY, high, d.color);
      g.restore();
    }
    g.strokeStyle = INK;
    g.lineWidth = 5;
    g.strokeRect(X, top, BODY, high);
    return { top, high };
  }

  // what a screen reader says instead of the picture
  const say = (d) =>
    `Postcard from Primordial Science. ${d.chapter}. ${d.art ? 'A picture of your colony.' : 'A drawing of a colony.'} ${d.title}. By ${d.by}. ${d.stats.map(([v, l]) => `${l}: ${v}`).join('. ')}.`;

  // a few lines to paste under the picture
  const caption = (d, link) =>
    `${d.title}.\n${d.stats.map(([v, l]) => `${l}: ${v}`).join(' \u00b7 ')}\n${d.brag}${link}\n\n#evolution #microbiology #phage #scicomm #browsergame`;

  const api = { SIZES, BODY, years, span, draw, say, caption };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.POSTCARD = api;
})(typeof window !== 'undefined' ? window : globalThis);
