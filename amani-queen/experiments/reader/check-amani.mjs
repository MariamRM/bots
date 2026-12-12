// Read-only checks: no messages are sent to LINE users or groups.
import { readFile } from 'node:fs/promises';
import { createHmac } from 'node:crypto';
import { parse } from 'dotenv';
const env = parse(await readFile(new URL('../../.env', import.meta.url), 'utf8'));
const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + env.CHANNEL_ACCESS_TOKEN };
async function check() {
  const info = await fetch('https://api.line.me/v2/bot/info', { headers, signal: AbortSignal.timeout(10000), redirect: 'error' });
  console.log('Amani Queen token check:', info.status);
  if (!info.ok || (await info.json()).basicId !== env.BOT_BASIC_ID) throw new Error('Local token does not identify the expected Amani Queen account');
  const validation = await fetch('https://api.line.me/v2/bot/message/validate/push', {
    method: 'POST', headers, signal: AbortSignal.timeout(10000), redirect: 'error',
    body: JSON.stringify({ messages: [{ type: 'textV2', text: 'Hey {reader0}', substitution: {
      reader0: { type: 'mention', mentionee: { type: 'user', userId: 'U' + '0'.repeat(32) } }
    } }] })
  });
  console.log('LINE mention-object validation:', validation.status);
  if (!validation.ok) throw new Error('Mention validation failed');
  const timestamp = String(Date.now()), body = JSON.stringify({ messageId: '0' });
  const signature = createHmac('sha256', env.CHANNEL_ACCESS_TOKEN).update('amani-reader-link:v1\n' + timestamp + '\n' + body).digest('hex');
  const resolver = await fetch(env.BOT_BASE_URL + '/reader/resolve', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-amani-reader-time': timestamp, 'x-amani-reader-signature': signature },
    body, signal: AbortSignal.timeout(15000), redirect: 'error'
  });
  console.log('Deployed resolver:', resolver.status, '(404 means the test message is absent; 503 means storage is unavailable)');
  console.log('Resolver fingerprint:', resolver.headers.get('x-amani-reader-version') || 'not deployed');
}
try { await check(); } catch { console.error('Amani Queen bridge preflight did not complete. No messages were sent.'); process.exitCode = 1; }
