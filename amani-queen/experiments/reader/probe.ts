import { loginWithQR, type Client } from '@evex/linejs';
import QRCode from 'qrcode';
import { inspectRead } from './event-check.mjs';
import { createReaderMode } from './reader-mode.mjs';
import { createAmaniBridge } from './amani-bridge.mjs';
import { createGroupGuards } from './guard.mjs';
import { parse } from 'npm:dotenv@17.4.2';

// Credentials stay in the local process; the browser never receives them.
const credentials = parse(await Deno.readTextFile(new URL('../../.env', import.meta.url)));
if (!credentials.CHANNEL_ACCESS_TOKEN) throw new Error('Configure the local .env channel token first');
if (!/^https:\/\/[a-z0-9.-]+$/.test(credentials.BOT_BASE_URL || '') || !credentials.BOT_BASIC_ID?.startsWith('@')) throw new Error('Set BOT_BASE_URL and BOT_BASIC_ID in Amani Queen’s .env');
const info = await fetch('https://api.line.me/v2/bot/info', { headers: { Authorization: 'Bearer ' + credentials.CHANNEL_ACCESS_TOKEN }, redirect: 'error', signal: AbortSignal.timeout(10000) });
if (!info.ok || (await info.json()).basicId !== credentials.BOT_BASIC_ID) throw new Error('Wrong Amani Queen account or token');
const makeBridge = () => createAmaniBridge({ token: credentials.CHANNEL_ACCESS_TOKEN,
  baseUrl: credentials.BOT_BASE_URL });
const key = crypto.randomUUID();
const guards = createGroupGuards(makeBridge, {
  self: () => selfId,
  chat: (chatMid: string) => client!.base.talk.getChat({ chatMid, withMembers: true, withInvitees: false }),
  remove: (chatMid: string, actor: string) => client!.base.talk.deleteOtherFromChat({
    request: { reqSeq: 0, chatMid, targetUserMids: [actor] }
  })
});
let bridge = makeBridge();
let client: Client | undefined;
let busy = false;
let selected = '';
let since = 0;
let selfId = '';
const handledMessages = new Set<string>();
const readerMode = createReaderMode({
  async send(to: string, message: { text: string; contentMetadata?: Record<string, string> }) {
    if (!client || to !== selected) throw new Error('Reader group is not connected');
    return await bridge.send(message);
  },
  authorize: (message: { authorized?: boolean }) => message.authorized === true,
  canMention: (id: string) => Boolean(bridge.identity.user(id)),
  officialId: (id: string) => bridge.identity.user(id),
  async profile(mid: string) { return (await client!.base.talk.getContact({ mid })).displayName; }
});
const readers = new Set<string>();
const diagnostics = { totalEvents: 0, selectedGroupEvents: 0, readEvents: 0, pollingErrors: 0, lastEvent: '', lastError: '', rejectedReads: {} as Record<string, number> };
const state = { status: 'Ready. Use the NEW regular LINE account to log in.', qr: '', pin: '', account: '', groups: [] as {id: string; name: string}[], reads: [] as string[] };

async function login() {
  if (busy || client) return;
  busy = true;
  state.status = 'Requesting QR login…';
  try {
    client = await loginWithQR({
      async onReceiveQRUrl(url) {
        state.qr = await QRCode.toDataURL(url);
        state.status = 'Scan this QR using the NEW account in LINE. Approve login on that phone.';
      },
      onPincodeRequest(pin) { state.pin = pin; state.status = 'Enter this verification code in LINE on your phone.'; },
    }, { device: 'DESKTOPWIN' });
    state.qr = ''; state.pin = '';
    const me = await client.getMyProfile();
    state.account = me.displayName; selfId = me.mid;
    state.groups = (await client.fetchJoinedChats()).map(chat => ({ id: chat.mid, name: chat.name }));
    state.status = 'Logged in. Select only your test group, then start the check.';
    // Group messages are inspected for explicit reader commands only; never stored or displayed.
    const polling = client.base.createPolling();
    void (async () => {
      try {
        // The package's push listener starts its connection without awaiting it.
        // Use its explicit sync polling path so transport errors reach this UI.
        for await (const op of polling._listenTalkEvents({ pollingInterval: 1500, onError(error) {
          diagnostics.pollingErrors++;
          diagnostics.lastError = new Date().toLocaleTimeString();
          state.status = 'LINE event polling failed. Login alone does not confirm reader support.';
        } })) {
          diagnostics.totalEvents++;
          diagnostics.lastEvent = new Date().toLocaleTimeString();
          if (selected && (op.param1 === selected || op.message?.to === selected)) diagnostics.selectedGroupEvents++;
          if (['55', 'NOTIFIED_READ_MESSAGE'].includes(String(op.type))) diagnostics.readEvents++;
          // Amani Queen's signed webhook correlates identities and checks the actual bot-admin role.
          const target = op.message?.to;
          const session = guards.get(target);
          if (target && session && op.message && ['SEND_MESSAGE', 'RECEIVE_MESSAGE', '25', '26'].includes(String(op.type)) &&
              Number(op.createdTime) >= session.started) {
            const id = target + ':' + String(op.message.id);
            if (!handledMessages.has(id)) {
              handledMessages.add(id);
              if (handledMessages.size > 1000) handledMessages.delete(handledMessages.values().next().value!);
              try {
                const message = await client!.base.e2ee.decryptE2EEMessage(op.message);
                if (session !== guards.get(target)) continue;
                const observation = target === selected || /^\/guard\s/i.test(message.text || '') ? await session.bridge.observe(message) : null;
                if (observation && session === guards.get(target)) {
                  if (observation.action.startsWith('guard-')) {
                    await session.guard.command(target, observation);
                  } else if (target !== selected) continue;
                  else if (observation.action === 'link') {
                    state.status = `Amani Queen identity links: ${bridge.identity.size}. Now use /amani seen on and open its message without typing.`;
                    if (observation.authorized) await bridge.send({ text: `Linked users: ${bridge.identity.size}` });
                  } else {
                    await readerMode.command({ ...message, authorized: observation.authorized, greetings: observation.greetings });
                    if (!observation.authorized) state.status = 'Only the main owner or an Amani Queen mini admin can control reader mode.';
                  }
                }
              } catch { state.status = bridge.status.lastError || 'Reader command or identity linking failed. No greeting was confirmed.'; }
            }
          }
          try { await guards.event(op); }
          catch { state.status = bridge.status.lastError || 'Guard alert delivery failed.'; }
          await readerMode.event(op);
          const check = inspectRead(op, selected, since);
          if (check.result !== 'reader') {
            if (['55', 'NOTIFIED_READ_MESSAGE'].includes(String(op.type))) diagnostics.rejectedReads[check.result] = (diagnostics.rejectedReads[check.result] || 0) + 1;
            continue;
          }
          if (readers.has(check.userId!) || readers.size >= 100) continue;
          readers.add(check.userId!);
          state.reads.push(`Read notification received from reader ${readers.size} at ${new Date().toLocaleTimeString()}`);
          state.status = 'Read event received. Compare the time with the person opening your test message.';
        }
      } catch { guards.stop(); selected = ''; state.status = 'The LINE event connection stopped. Restart the local test to retry.'; }
    })();
  } catch {
    client = undefined; state.qr = ''; state.pin = '';
    state.status = 'LINE login or group lookup failed. This unofficial client may not work with this account. You can retry.';
  } finally { busy = false; }
}

const html = `<!doctype html><html><meta charset="utf-8"><title>Amani Queen reader test</title>
<style>body{font:18px system-ui;background:#f5f0ff;color:#302047;max-width:720px;margin:40px auto;padding:20px}button,select{font:inherit;padding:12px;margin:8px 0}img{width:280px}#pin{font-size:32px}li{margin:12px 0}</style>
<h1>Amani Queen reader bridge</h1><p>Amani Queen sends greetings from verified read notifications. Keep this local process running.</p>
<button id="login">Log in with the new account</button><p id="status"></p><p id="account"></p><img id="qr" hidden><p id="pin"></p>
<select id="groups"><option value="">Select your group</option></select><br><button id="start">Select group</button><button id="stop">Stop all groups</button>
<h2>Group guard</h2><p id="active"></p>
<p>Only the owner can send <b>/guard enforce</b> to request automatic removal after a verified non-admin kicks someone. First pair each member using the code and a real mention from the owner. Unknown users trigger alerts only. Use <b>/guard alerts</b> to disable automatic removal.</p>
<p>For each group, select it and send its pairing command as an Amani Queen admin without a mention. Send <b>/guard on</b>. Earlier guards stay active. Use <b>/guard status</b> or <b>/guard off</b> in that group. Unofficial login risks account suspension.</p>
<p>Copy the command below for the selected group. A mention is optional for guard alerts.</p><input id="pair" readonly style="width:100%;font:16px monospace;padding:10px"><button id="copy">Copy pairing command</button>
<ol><li>Log in with the reader account, select a group containing Amani Queen, and press Select group.</li><li>Send the pairing command above with <b>@person</b>, selecting a real LINE mention. Repeat with other people you want Amani Queen to mention once per local login. Amani Queen should confirm Linked users.</li><li>Send <b>/amani seen on</b> as an Amani Queen admin. Amani Queen must reply with Seen Mode enabled.</li><li>Have a linked person open that new message without typing. If their read event arrives, Amani Queen sends <b>Hey @Name</b> once.</li><li>Use <b>/amani seen list</b>, <b>/amani seen status</b>, or <b>/amani seen off</b> as an Amani Queen admin.</li></ol>
<p>The logged-in reader account cannot detect its own reads. Other linked accounts, including the admin who enables the mode, are eligible. This bridge is experimental until Amani Queen's greeting is confirmed in a live test.</p>
<p>No notification means this test has not confirmed reader detection. It does not prove nobody read your message.</p><ul id="reads"></ul><h2>Connection check</h2><pre id="diagnostics"></pre>
<script>
const root=location.pathname; const el=id=>document.getElementById(id);
async function post(action,data={}){await fetch(root+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});}
el('login').onclick=()=>post('login');el('start').onclick=async()=>{await post('start',{id:el('groups').value});await refresh()};el('stop').onclick=()=>post('stop');
el('copy').onclick=async()=>{try{await navigator.clipboard.writeText(el('pair').value);el('copy').textContent='Copied';}catch{el('pair').select();}};
let groupList='';async function refresh(){try{const s=await(await fetch(root+'state')).json();el('active').textContent='Selected group — '+(s.selectedName||'None')+' | Guard ON — '+(s.active.join(', ')||'None');el('status').textContent=s.status;el('account').textContent=s.account?'Account: '+s.account:'';el('qr').hidden=!s.qr;if(s.qr)el('qr').src=s.qr;el('pin').textContent=s.pin?'Verification code: '+s.pin:'';
const next=JSON.stringify(s.groups);if(next!==groupList){groupList=next;el('groups').replaceChildren(new Option('Select your test group',''),...s.groups.map(g=>new Option(g.name,g.id)));}el('pair').value=s.bridge.pairCommand;el('reads').replaceChildren(...s.reads.map(t=>{const li=document.createElement('li');li.textContent=t;return li;}));el('diagnostics').textContent=JSON.stringify({connection:s.diagnostics,readerMode:s.readerMode,amani:s.bridge},null,2);}catch{el('status').textContent='Local test is not running.';}}setInterval(refresh,1000);refresh();
</script></html>`;

let localHost = '';
Deno.serve({ hostname: '127.0.0.1', port: Deno.args.includes('--free-port') ? 0 : 8789, onListen({ port }) {
  localHost = `127.0.0.1:${port}`;
  console.log(`Open http://${localHost}/${key}/`);
} }, async req => {
  const url = new URL(req.url);
  const root = `/${key}/`;
  const headers = { 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' };
  if (url.host !== localHost || !url.pathname.startsWith(root)) return new Response('Not found', { status: 404 });
  if (req.method === 'GET' && url.pathname === root) return new Response(html, { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
  if (req.method === 'GET' && url.pathname === root+'state') return Response.json({ ...state, diagnostics, readerMode: readerMode.status, bridge: bridge.status,
    selectedName: state.groups.find(g => g.id === selected)?.name,
    active: state.groups.filter(g => guards.get(g.id)?.guard.enabled).map(g => g.name + (guards.get(g.id)?.guard.enforcing ? ' (auto-removal)' : ' (alerts)')) }, { headers });
  if (req.method !== 'POST' || req.headers.get('origin') !== url.origin) return new Response('Forbidden', { status: 403 });
  if (url.pathname === root+'login') void login();
  else if (url.pathname === root+'start') {
    const body = await req.json().catch(() => ({}));
    if (!client || !state.groups.some(g => g.id === body.id)) return new Response('Select a group first', { status: 400 });
    bridge = guards.select(body.id).bridge;
    selected = body.id; since = Date.now(); readers.clear(); state.reads = [];
    readerMode.configure(selected, selfId, selfId);
    diagnostics.selectedGroupEvents = 0;
    state.status = 'Send the pairing command in the selected group, then /guard on.';
  } else if (url.pathname === root+'stop') { guards.stop(); selected = ''; readerMode.configure('', '', ''); bridge = makeBridge(); state.status = 'All guards and reader stopped.'; }
  else return new Response('Not found', { status: 404 });
  return new Response('OK', { headers });
});
