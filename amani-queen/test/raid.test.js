const test = require('node:test');
const assert = require('node:assert/strict');
const { createModeration } = require('../moderation');
const { createSeenStore } = require('../seen-store');

test('private alerts are owner-only, group-specific and rate limited across workers', async () => {
  let time = 100000;
  const sent = [], replies = [];
  const store = createSeenStore({ env: {} });
  const worker = () => createModeration({
    env: {}, seenStore: store, now: () => time, isMainOwner: id => id === 'owner',
    push: (to, text) => sent.push({ to, text }), reply: (_, text) => replies.push(text),
    api: async () => ({ groupName: 'Main' })
  });
  const run = (event, userId = 'owner', groupId = 'main') =>
    worker().handle({ source: { type: 'group', userId, groupId }, replyToken: 't', ...event });
  const msg = text => ({ type: 'message', message: { type: 'text', text } });
  const on = msg('/amani raid on');
  const joins = (id, n) => ({ type: 'memberJoined', webhookEventId: id, joined: { members: Array(n).fill({}) } });
  await run(on, 'guest');
  await run(joins('none', 10));
  assert.equal(sent.length, 0);
  await run(on);
  assert.match(sent.pop().text, /test/);
  await run(joins('other', 10), 'guest', 'other');
  await run(joins('a', 3));
  await run(joins('a', 3));
  assert.equal(sent.length, 0);
  await Promise.all(Array.from({ length: 30 }, (_, i) => run(joins(String(i), 1))));
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /5 joins/);
  await run(msg('.kickall'), 'guest');
  await run(msg('.kickall'), 'guest');
  await run({ type: 'memberLeft', left: { members: [{}, {}, {}] } });
  assert.equal(sent.length, 3);
  assert.match(sent[2].text, /3 departures/);
  time += 61000;
  await run(joins('fresh', 5));
  await run({ type: 'leave' });
  assert.equal(sent.length, 5);
  assert.ok(sent.every(a => a.to === 'owner' && a.text.includes('Main')));
  await run(msg('/amani raid status'));
  assert.match(replies.at(-1), /off/);
  await run(on);
  await run(msg('/amani raid off'));
  await run(msg('.kickall'));
  assert.equal(sent.length, 6);
});
