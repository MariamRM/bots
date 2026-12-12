const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');

test('warm-up works but LINE routes stay closed with incomplete credentials on every timeline', async () => {
  for (const [timeline, token, secret] of [
    ['production', 'test-token', ''],
    ['production', '   ', 'test-secret'],
    ['unknown', 'YOUR_TOKEN', 'test-secret'],
    ['preview/123', '', ''],
    ['git-branch/main', '', ''],
    ['', '', '']
  ]) {
    process.env.DENO_DEPLOY = timeline ? 'true' : '';
    process.env.CHANNEL_ACCESS_TOKEN = token;
    process.env.CHANNEL_SECRET = secret;
    process.env.DENO_TIMELINE = timeline;
    delete require.cache[require.resolve('../index')];
    const server = require('../index').app.listen(0, '127.0.0.1');
    try {
      await once(server, 'listening');
      const base = 'http://127.0.0.1:' + server.address().port;
      const health = await fetch(base);
      assert.equal(health.status, 200);
      const body = await health.text();
      assert.match(body, /LINE is disabled/);
      assert.doesNotMatch(body, /test-token|test-secret/);
      for (const path of ['/webhook', '/reader/resolve']) {
        assert.equal((await fetch(base + path, { method: 'POST' })).status, 503);
      }
    } finally { server.close(); }
  }
});
