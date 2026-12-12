const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

test('missing LINE credentials block production and leave only preview health available', async () => {
  process.env.DENO_DEPLOY = 'true';
  delete process.env.CHANNEL_ACCESS_TOKEN;
  delete process.env.CHANNEL_SECRET;
  for (const timeline of ['production', '', 'unknown']) {
    process.env.DENO_TIMELINE = timeline;
    assert.throws(() => require('../index'), /CHANNEL_ACCESS_TOKEN, CHANNEL_SECRET/);
  }
  for (const timeline of ['preview/123', 'git-branch/main']) {
    process.env.DENO_TIMELINE = timeline;
    delete require.cache[require.resolve('../index')];
    const server = require('../index').app.listen(0, '127.0.0.1');
    try {
      await once(server, 'listening');
      const base = 'http://127.0.0.1:' + server.address().port;
      const health = await fetch(base);
      assert.equal(health.status, 200);
      assert.match(await health.text(), /LINE is disabled/);
      for (const path of ['/webhook', '/reader/resolve']) {
        assert.equal((await fetch(base + path, { method: 'POST' })).status, 503);
      }
    } finally { server.close(); }
  }
});
