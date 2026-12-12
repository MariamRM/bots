const kinds = new Map();
for (const [kind, codes] of Object.entries({
  removal: ['19', '133', 'NOTIFIED_KICKOUT_FROM_GROUP', 'NOTIFIED_DELETE_OTHER_FROM_CHAT'],
  invitation: ['13', '124', 'NOTIFIED_INVITE_INTO_GROUP', 'NOTIFIED_INVITE_INTO_CHAT'],
  update: ['11', '122', 'NOTIFIED_UPDATE_GROUP', 'NOTIFIED_UPDATE_CHAT']
})) for (const code of codes) kinds.set(code, kind);

const notices = {
  removal: 'Member removal detected. Check the group history before re-inviting anyone.',
  invitation: 'Invitation detected. Review pending invitations in LINE.',
  update: 'Group settings changed. Check the name, picture and invitation link in LINE.'
};

export function createGuard(send, now = Date.now) {
  let group = '', since = 0;
  const last = new Map();
  function reset() {
    group = '';
    last.clear();
  }
  return {
    reset,
    get enabled() { return Boolean(group); },
    async command(to, observation) {
      if (!to || observation.authorized !== true) return;
      if (observation.action === 'guard-on' && !group) {
        group = to;
        since = now();
      } else if (observation.action === 'guard-off') reset();
      await send({ text: '🛡 Avi guard alerts ' + (group ? 'ON' : 'OFF') });
    },
    async event(op) {
      const kind = kinds.get(String(op.type));
      if (!kind || !group || op.param1 !== group || !(Number(op.createdTime) >= since)) return;
      const time = now();
      if (time - (last.get(kind) ?? -Infinity) < 60000) return;
      last.set(kind, time);
      await send({ text: '🛡 ' + notices[kind] });
    }
  };
}
