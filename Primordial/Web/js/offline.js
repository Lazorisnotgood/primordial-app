/* PRIMORDIAL: what the web version keeps on the device. The first visit saves the code, the texts and the still
 * pictures by itself, about 7 MB. Music and moving pictures are bigger. They are saved once they were played, or all
 * together when the player asks for it in Settings. The lists are in sw.js. */
const KEEP = (window.KEEP = (() => {
  // The usual download in MB for each kind of file, to tell the size before the player decides.
  const MB = [
      [/^assets\/music\/.*-tense/, 0.4],
      [/^assets\/music\//, 0.74],
      [/^assets\/motion\/cast_/, 0.09],
      [/^assets\/motion\//, 0.37],
      [/^assets\/images\//, 0.05],
      [/./, 0.03],
    ],
    size = (files) => files.reduce((sum, f) => sum + MB.find(([kind]) => kind.test(f))[1], 0),
    here = (f) => new URL(f, document.baseURI).pathname;
  let job = null; // the download that is running: { got, all, stop, tell }

  const worker = () =>
    navigator.serviceWorker.getRegistration().then((r) => (r && r.active) || Promise.reject());
  // The worker knows the lists. One from before this file existed doesn't answer; the next visit has the new one.
  const list = () =>
    worker().then(
      (w) =>
        new Promise((ok, no) => {
          const { port1, port2 } = new MessageChannel();
          port1.onmessage = (e) => ok(e.data);
          setTimeout(no, 2000);
          w.postMessage('list', [port2]);
        }),
    );
  // Resolves to the files that are not on the device yet. Rejects where a browser can't save the game.
  async function missing() {
    const { cache, files } = await list(),
      saved = new Set(
        (await (await caches.open(cache)).keys()).map((r) => new URL(r.url).pathname),
      );
    return { cache, files: files.filter((f) => !saved.has(here(f))) };
  }

  // Saves everything that is missing, a few files at a time. The page does this and not the worker, because a browser
  // may end a worker in the middle of a long download. Resolves to 'done', 'stopped', 'full' or 'failed'.
  function save(tell) {
    if (job) {
      job.tell = tell;
      return job.end;
    }
    const me = (job = { got: 0, all: 1, stop: false, tell });
    me.end = (async () => {
      const { cache, files } = await missing(),
        c = await caches.open(cache);
      let full = false;
      me.all = size(files) || 1;
      me.tell(0);
      const add = async (f, tries = 2) => {
          try {
            await c.add(f);
          } catch (err) {
            if (err && err.name === 'QuotaExceededError') full = true;
            else if (tries > 1 && !me.stop) {
              await new Promise((ok) => setTimeout(ok, 1000));
              return add(f, tries - 1);
            }
          }
          me.got += size([f]);
          me.tell(Math.min(1, me.got / me.all));
        },
        next = async () => {
          while (files.length && !me.stop && !full) await add(files.shift());
        };
      await Promise.all([next(), next(), next(), next()]);
      if (full) return 'full';
      if (me.stop) return 'stopped';
      return (await missing()).files.length ? 'failed' : 'done';
    })()
      .catch(() => 'failed')
      .finally(() => (job = null));
    return me.end;
  }

  // Songs and moving pictures that this page has loaded are kept, too. The worker sees most of them, but not those from
  // before it started, on the very first visit. The browser still has them at hand, so nothing is loaded twice.
  function watch() {
    const keep = (f) =>
      missing()
        .then(({ cache, files }) =>
          files.some((x) => here(x) === here(f)) ? caches.open(cache).then((c) => c.add(f)) : 0,
        )
        .catch(() => {});
    try {
      new PerformanceObserver((l) =>
        l.getEntries().forEach((e) => {
          if (/\/assets\/(music|motion)\//.test(e.name) && !job) setTimeout(keep, 3000, e.name);
        }),
      ).observe({ type: 'resource', buffered: true });
    } catch (e) {
      // an old browser: they are kept from the second visit on
    }
  }

  return {
    size,
    missing,
    save,
    watch,
    stop: () => job && (job.stop = true),
    get now() {
      return job ? Math.min(1, job.got / job.all) : -1;
    },
  };
})());
