const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  { spawn, spawnSync } = require('node:child_process'),
  { once } = require('node:events'),
  fs = require('node:fs'),
  path = require('node:path'),
  script = path.join(__dirname, 'serve.js');

test('npm start serves the game and support page and uses the 404 page for missing files', async (t) => {
  const server = spawn(process.execPath, [script], { env: { ...process.env, PORT: '0' } });
  t.after(() => server.kill());
  const [line] = await once(server.stdout, 'data', { signal: AbortSignal.timeout(5000) });
  const url = line.toString().trim().replace('Primordial: ', '');
  assert.match(url, /^http:\/\/localhost:[1-9]\d*$/);
  assert.notEqual(url, 'http://localhost:8000');
  for (const page of ['/', '/support.html']) {
    const res = await fetch(url + page);
    assert.equal(res.status, 200, page);
    await res.text();
  }
  const missing = fs.readFileSync(path.join(__dirname, '../docs/404.html'), 'utf8');
  for (const page of ['/missing', '/..%2f..%2fpackage.json']) {
    const res = await fetch(url + page);
    assert.equal(res.status, 404, page);
    assert.equal(await res.text(), missing);
  }
});

test('npm start explains an invalid port without a stack trace', () => {
  const result = spawnSync(process.execPath, [script], {
    env: { ...process.env, PORT: '99999' },
    encoding: 'utf8',
    timeout: 5000,
  });
  assert.equal(result.status, 1);
  assert.equal(result.stderr.trim(), 'PORT must be an integer between 0 and 65535.');
});
