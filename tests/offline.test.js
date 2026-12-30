// What the web version saves on a device: the basics by itself, the rest when the player asks.
const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('fs'),
  path = require('path'),
  vm = require('vm'),
  zlib = require('zlib'),
  web = path.join(__dirname, '../Primordial/Web'),
  read = (f) => fs.readFileSync(path.join(web, f), 'utf8'),
  { FILES, BASICS, CACHE } = vm.runInNewContext(read('sw.js') + ';({FILES,BASICS,CACHE})', {
    self: { addEventListener() {} },
  }),
  REST = FILES.filter((f) => !BASICS.includes(f)),
  AT = 'https://game.test/primordial-app/';

// The page with a worker and a cache that hold just what a test needs. `add` decides what each download does.
function page({ saved = [], add = async () => {}, answers = true } = {}) {
  const store = new Set(saved.map((f) => new URL(f, AT).href)),
    asked = [];
  let onresource;
  const cache = {
    keys: async () => [...store].map((url) => ({ url })),
    add: async (f) => {
      asked.push(f);
      await add(f);
      store.add(new URL(f, AT).href);
    },
  };
  const now = (f) => setImmediate(f);
  const KEEP = vm.runInNewContext(read('js/offline.js') + ';KEEP', {
    window: {},
    URL,
    document: { baseURI: AT },
    caches: { open: async (name) => (assert.equal(name, CACHE), cache) },
    navigator: {
      serviceWorker: {
        getRegistration: async () => ({
          active: {
            postMessage: (m, [port]) => {
              assert.equal(m, 'list');
              if (answers) port.answer({ cache: CACHE, files: [...FILES] });
            },
          },
        }),
      },
    },
    MessageChannel: class {
      constructor() {
        this.port1 = {};
        this.port2 = { answer: (data) => now(() => this.port1.onmessage({ data })) };
      }
    },
    PerformanceObserver: class {
      constructor(f) {
        onresource = (name) => f({ getEntries: () => [{ name }] });
      }
      observe() {}
    },
    setTimeout: (f, ms, ...a) => setTimeout(f, ms > 1500 && a.length === 0 ? 40 : 1, ...a),
  });
  return { KEEP, store, asked, loaded: (f) => onresource(new URL(f, AT).href) };
}
const names = (list) => [...list].map((f) => f.replace(AT, './')).sort();
const megabytes = (files) =>
  files.reduce((sum, f) => {
    const b = fs.readFileSync(path.join(web, f === './' ? 'index.html' : f));
    // the web server packs text, and our songs are text
    return sum + (/\.(js|css|html)$/.test(f) ? zlib.gzipSync(b).length : b.length);
  }, 0) / 1e6;

test('a first visit saves about 7 MB by itself: everything but the music and the moving pictures', () => {
  assert.ok(megabytes(BASICS) < 8, `the basics are ${megabytes(BASICS).toFixed(1)} MB`);
  assert.ok(REST.length > 40);
  for (const f of REST) assert.match(f, /^assets\/(music|motion)\//);
  for (const f of fs.readdirSync(path.join(web, 'assets/images')))
    assert.ok(BASICS.includes('assets/images/' + f), f);
});

test('the size on the button is honest', () => {
  const { KEEP } = page();
  for (const files of [
    REST,
    REST.filter((f) => f.includes('music')),
    REST.filter((f) => f.includes('motion')),
  ]) {
    const real = megabytes(files),
      said = KEEP.size(files);
    assert.ok(
      Math.abs(said - real) < real * 0.1,
      `the button says ${said.toFixed(1)} MB, but it is ${real.toFixed(1)} MB. Correct MB in js/offline.js.`,
    );
  }
});

test('the button saves all that is missing, nothing twice, and shows how far it is', async () => {
  const p = page({ saved: [...BASICS, REST[0]] }),
    steps = [];
  assert.equal((await p.KEEP.missing()).files.length, REST.length - 1);
  assert.equal(await p.KEEP.save((x) => steps.push(x)), 'done');
  assert.deepEqual(names(p.asked), names(REST.slice(1)));
  assert.equal(steps[0], 0);
  assert.ok(Math.abs(steps.at(-1) - 1) < 1e-9);
  steps.reduce((a, b) => (assert.ok(b >= a), b));
  assert.equal(p.KEEP.now, -1);
});

test('people who have everything download nothing again', async () => {
  const p = page({ saved: FILES });
  assert.deepEqual((await p.KEEP.missing()).files.length, 0);
  assert.equal(await p.KEEP.save(() => {}), 'done');
  assert.deepEqual(p.asked, []);
});

test('a lost connection, a full device and Stop all end well, and what has arrived stays', async () => {
  let n = 0;
  const lost = page({
    saved: BASICS,
    add: async () => {
      if (n++ > 9) throw new TypeError('no connection');
    },
  });
  assert.equal(await lost.KEEP.save(() => {}), 'failed');
  assert.equal(lost.store.size, BASICS.length + 10);
  n = -1000;
  assert.equal(await lost.KEEP.save(() => {}), 'done', 'the next try gets the rest');
  const full = page({
    saved: BASICS,
    add: async () => {
      throw Object.assign(new Error(), { name: 'QuotaExceededError' });
    },
  });
  assert.equal(await full.KEEP.save(() => {}), 'full');
  assert.ok(full.asked.length <= 4, 'a full device is not asked again and again');
  const stop = page({ saved: BASICS });
  assert.equal(await stop.KEEP.save((x) => x > 0.3 && stop.KEEP.stop()), 'stopped');
  assert.ok(stop.store.size > BASICS.length && stop.store.size < FILES.length);
});

test('a song that was played before the worker was ready is kept, too', async () => {
  const p = page({ saved: BASICS }),
    wait = () => new Promise((ok) => setTimeout(ok, 30));
  p.KEEP.watch();
  p.loaded('assets/music/title.js');
  p.loaded('assets/images/map.webp');
  await wait();
  p.loaded('assets/music/title.js');
  await wait();
  assert.deepEqual(p.asked, [AT + 'assets/music/title.js']);
});

test('a worker from before this file existed leaves the settings without the button', async () => {
  await assert.rejects(page({ answers: false }).KEEP.missing());
  // and it ignores the new message, so it can't start the old 28 MB download
  assert.ok(!/postMessage\('fill'\)/.test(read('js/ui.js')));
});
