if (!process.env.DENO_DEPLOY) {
  require("dotenv").config({ quiet: true, path: require('node:path').join(__dirname, '.env') });
}

const express = require("express");
const crypto = require("crypto");

const app = express();

const PORT = process.env.PORT || 3001;
const CHANNEL_ACCESS_TOKEN = process.env.CHANNEL_ACCESS_TOKEN?.trim();
const CHANNEL_SECRET = process.env.CHANNEL_SECRET?.trim();

const missing = Object.entries({ CHANNEL_ACCESS_TOKEN, CHANNEL_SECRET })
  .filter(([, value]) => !value?.trim() || /^YOUR_/i.test(value.trim()))
  .map(([name]) => name);
if (missing.length) {
  // Warm-up can run without timeline metadata or production credentials.
  console.warn('LINE is disabled. Missing settings:', missing.join(', '));
  app.get('/', (_req, res) => res.send('Amani Queen started. LINE is disabled. Check the deployment settings.'));
  app.use((_req, res) => res.sendStatus(503));
}

const { createModeration } = require('./moderation');
const roles = require('./seen-store').createSeenStore();
const { isMainOwner } = require('./owner');
const moderation = createModeration({ reply: replyMessage, api: lineApi, seenStore: roles, push: pushAlert });

async function pushAlert(to, text) {
  const response = await fetch('https://api.line.me/v2/bot/message/push', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + CHANNEL_ACCESS_TOKEN },
    body: JSON.stringify({ to, messages: [{ type: 'text', text }] })
  });
  if (!response.ok) throw new Error('LINE push rejected');
}
const { createReaderLink, validRequest } = require('./reader-link');
const readerLink = createReaderLink();

app.post('/reader/resolve', express.raw({ type: 'application/json', limit: '2kb' }), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.set('X-Amani-Reader-Version', '3');
  if (!validRequest(req.body, req.headers['x-amani-reader-time'], req.headers['x-amani-reader-signature'], CHANNEL_ACCESS_TOKEN)) return res.sendStatus(401);
  let id, input;
  try { input = JSON.parse(req.body.toString()); id = input.messageId; } catch { return res.sendStatus(400); }
  if (input.action === 'removal-check') {
    if (process.env.SEEN_STORAGE !== 'deno-kv' || !globalThis.Deno?.openKv) return res.sendStatus(503);
    const { groupId, userId } = input;
    if (typeof groupId !== 'string' || typeof userId !== 'string' ||
        !/^C[0-9a-f]{32}$/.test(groupId) || !/^U[0-9a-f]{32}$/.test(userId)) return res.sendStatus(400);
    try {
      const profile = await lineApi(`/group/${groupId}/member/${userId}`);
      if (profile.userId !== userId) return res.sendStatus(409);
      const allowed = !isMainOwner(userId) && !(await roles.isAdmin(groupId, userId));
      return res.json({ groupId, userId, allowed });
    } catch { return res.sendStatus(503); }
  }
  if (typeof id !== 'string' || !/^\d{1,30}$/.test(id)) return res.sendStatus(400);
  const fingerprint = Number.isSafeInteger(input.timestamp) && input.timestamp > 0 && /^[a-f0-9]{64}$/.test(input.commandHash || '')
    ? { timestamp: input.timestamp, commandHash: input.commandHash } : undefined;
  try {
    const value = await readerLink.resolve(id, fingerprint);
    return value ? res.json(value) : res.sendStatus(404);
  } catch { return res.sendStatus(503); }
});

async function lineApi(path) {
  const response = await fetch('https://api.line.me/v2/bot' + path, {
    headers: { Authorization: 'Bearer ' + CHANNEL_ACCESS_TOKEN },
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error('LINE API request failed: ' + response.status);
  return response.json();
}

app.post(
  "/webhook",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    try {
      if (!Buffer.isBuffer(req.body)) return res.sendStatus(415);
      const signature = req.headers["x-line-signature"];

      const expectedSignature = crypto
        .createHmac("sha256", CHANNEL_SECRET)
        .update(req.body)
        .digest("base64");

      const received = Buffer.from(typeof signature === "string" ? signature : "");
      const expected = Buffer.from(expectedSignature);
      if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) {
        console.log("Invalid LINE signature");
        return res.sendStatus(401);
      }

      let body;
      try {
        body = JSON.parse(req.body.toString());
      } catch {
        return res.sendStatus(400);
      }
      if (!body || !Array.isArray(body.events)) return res.sendStatus(400);

      // Complete replies before ending the request in a serverless runtime.
      const results = await Promise.allSettled(body.events.flatMap(event => [moderation.handle(event), readerLink.observe(event)]));
      for (const result of results) {
        if (result.status === "rejected") console.error("LINE event processing failed");
      }
      res.sendStatus(200);
    } catch (error) {
      console.error("Webhook processing failed");
      if (!res.headersSent) res.sendStatus(500);
    }
  }
);

app.get("/", (req, res) => {
  res.set('X-Raid-Alerts-Version', '1');
  res.send("Amani Queen Protection Bot is running ✅");
});

async function replyMessage(replyToken, text) {
  const messages = typeof text === 'string' ? [{ type: 'text', text }] : Array.isArray(text) ? text : [text];
  const response = await fetch(
    "https://api.line.me/v2/bot/message/reply",
    {
      method: "POST",
      signal: AbortSignal.timeout(10000),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${CHANNEL_ACCESS_TOKEN}`
      },
      body: JSON.stringify({
        replyToken,
        messages
      })
    }
  );

  if (!response.ok) {
    console.error(
      "LINE reply error:",
      response.status
    );
  }
}

if (require.main === module) {
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Amani Queen HTTP server listening on port ${PORT}`);
  });
}

module.exports = { app };
