// Only store the subscribed owner's destination and short windows of event metadata.
function createRaidWatch({ store, push, now, api, isMainOwner }) {
  const windowMs = 60000;

  async function configure(groupId, owner, action) {
    if (!groupId || !isMainOwner(owner)) return 'Only the main owner can manage raid alerts inside a group.';
    try {
      if (action === 'off') {
        await store.raidState(groupId, () => ({ next: {} }));
        return 'Private raid alerts off.';
      }
      if (action === 'status') {
        const enabled = await store.raidState(groupId, state => ({ result: state?.owner === owner }));
        return enabled ? 'Private raid alerts on. Watch for 5 joins or 3 departures in 60 seconds, a mass removal command, or the bot leaving.' : 'Private raid alerts off.';
      }
      let label = 'Group …' + groupId.slice(-6);
      try {
        const info = await api('/group/' + encodeURIComponent(groupId) + '/summary');
        if (info.groupName) label += ' (' + info.groupName.replace(/[\r\n]/g, ' ').slice(0, 80) + ')';
      } catch { /* The group suffix still identifies the chat. */ }
      await store.raidState(groupId, state => ({ next: { ...state, owner, label } }));
      try {
        await push(owner, label + ' — Raid alert test. Keep link and QR joining off. Alerts cannot stop removals.');
        return 'Raid alerts on. Check your private chat for the test message. Add this bot as a friend if it is missing.';
      } catch {
        return 'Raid alerts saved but test delivery failed. Check LINE push settings and quota, then enable again.';
      }
    } catch { return 'Cannot access raid settings. Check Deno KV and SEEN_STORAGE=deno-kv.'; }
  }

  async function observe(groupId, event) {
    const kind = event.type;
    const count = kind === 'memberJoined' ? event.joined?.members?.length :
      kind === 'memberLeft' ? event.left?.members?.length : 1;
    if (!count) return;
    const threshold = kind === 'memberJoined' ? 5 : kind === 'memberLeft' ? 3 : 1;
    const time = now();
    if (event.timestamp && event.timestamp < time - windowMs) return;
    const alert = await store.raidState(groupId, state => {
      if (!state?.owner || !isMainOwner(state.owner)) return {};
      if (kind === 'leave') return { next: {}, result: { ...state, reason: 'Bot left the group. Monitoring stopped.' } };
      const bucket = state[kind] || {};
      if (time < bucket.until) return {};
      const events = (bucket.events || []).filter(e => time - e.time < windowMs);
      if (event.webhookEventId && events.some(e => e.id === event.webhookEventId)) return {};
      events.push({ time, count, id: event.webhookEventId });
      const total = events.reduce((sum, e) => sum + e.count, 0);
      if (total < threshold) return { next: { ...state, [kind]: { events } } };
      const reason = kind === 'message' ? 'Possible mass removal command posted.' :
        total + (kind === 'memberJoined' ? ' joins' : ' departures') + ' within 60 seconds.';
      return { next: { ...state, [kind]: { until: time + windowMs } }, result: { ...state, reason } };
    });
    if (alert) await push(alert.owner, alert.label + ' — ' + alert.reason +
      ' Check membership, disable link and QR joining, and save evidence. This alert cannot identify an attacker.');
  }
  return { configure, observe };
}

module.exports = { createRaidWatch };
