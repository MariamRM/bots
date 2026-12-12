const { test } = require('node:test');
const assert = require('node:assert/strict');

test('reader probe accepts both read operation formats and rejects unrelated or stale data', async () => {
  const { inspectRead } = await import('../experiments/reader/event-check.mjs');
  const read = { type: 'NOTIFIED_READ_MESSAGE', param1: 'test-group', param2: 'reader', param3: 'message', createdTime: 2000n };
  assert.deepEqual(inspectRead(read, 'test-group', 1000), { result: 'reader', userId: 'reader' });
  assert.equal(inspectRead({ ...read, type: 55 }, 'test-group', 1000).result, 'reader');
  assert.equal(inspectRead(read, '', 1000).result, 'inactive');
  assert.equal(inspectRead(read, 'another-group', 1000).result, 'other-group');
  assert.equal(inspectRead(read, 'test-group', 3000).result, 'old-event');
  assert.equal(inspectRead({ ...read, type: 'RECEIVE_MESSAGE' }, 'test-group', 1000).result, 'other-event');
  assert.equal(inspectRead({ ...read, param2: undefined }, 'test-group', 1000).result, 'missing-fields');
  assert.equal(inspectRead({ ...read, createdTime: undefined }, 'test-group', 1000).result, 'missing-time');
});
test('multiple guards keep alerts, authorization, cooldown and stop controls separate', async () => {
  const { createGroupGuards } = await import('../experiments/reader/guard.mjs');
  const groups = createGroupGuards(() => {
    const log = [];
    return { log, send: m => log.push(m.text), reset: () => log.length = 0 };
  });
  const a = groups.select('a');
  const on = { authorized: true, action: 'guard-on' };
  await a.guard.command('a', on);
  const b = groups.select('b');
  await b.guard.command('b', { ...on, authorized: false });
  assert.equal(b.guard.enabled, false);
  await b.guard.command('b', on);
  assert.equal(groups.select('a'), a);
  const update = param1 => groups.event({ param1, type: 122, createdTime: Date.now() });
  await update('a');
  await update('other');
  assert.equal(a.bridge.log.length, 2);
  assert.equal(b.bridge.log.length, 1);
  await a.guard.command('a', { authorized: true, action: 'guard-off' });
  await update('b');
  assert.equal(b.bridge.log.length, 2);
  assert.equal(a.guard.enabled, false);
  groups.stop();
  assert.equal(b.guard.enabled, false);
  assert.equal(groups.get('a'), undefined);
});
test('enforcement is opt-in and only targets a verified current non-admin once', async () => {
  const { createGuard } = await import('../experiments/reader/guard.mjs');
  const actor = 'u' + '1'.repeat(32), victim = 'u' + '2'.repeat(32);
  const removed = [];
  let allowed = false;
  const members = { [actor]: 100 };
  const guard = createGuard(async () => {}, () => 30000, {
    self: () => 'me',
    chat: async chatMid => ({ chatMid, extra: { groupExtra: { memberMids: members } } }),
    canRemove: async () => { if (allowed === null) throw Error(); return allowed; },
    remove: async (...args) => removed.push(args)
  });
  const command = (action, mainOwner = false) => guard.command('g', { authorized: true, mainOwner, action });
  const kick = (patch = {}) => guard.event({ type: 133, param1: 'g', param2: actor, param3: victim, createdTime: 30000, ...patch });
  await command('guard-on');
  await command('guard-enforce');
  assert.equal(guard.enforcing, false);
  await command('guard-enforce', true);
  await kick();
  allowed = null;
  await kick();
  allowed = true;
  await kick({ createdTime: 1 });
  await kick({ param1: 'other' });
  await kick({ param2: victim, param3: actor });
  await kick({ type: 124 });
  members[victim] = 50;
  await kick();
  delete members[victim];
  assert.deepEqual(removed, []);
  await kick();
  await kick({ type: 19 });
  assert.deepEqual(removed, [['g', actor]]);
  await command('guard-alerts');
  assert.equal(guard.enforcing, false);
});
