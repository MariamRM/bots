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

export function createGuard(send, now = Date.now, controls) {
  let group = '', since = 0;
  let armed = false, armedAt = 0, version = 0;
  const attempted = new Set();
  const last = new Map();
  function reset() {
    armed = false;
    version++;
    attempted.clear();
    group = '';
    last.clear();
  }
  return {
    reset,
    get enabled() { return Boolean(group); },
    get enforcing() { return armed; },
    async command(to, observation) {
      if (!to || observation.authorized !== true || (group && group !== to)) return;
      if (observation.action === 'guard-enforce') {
        if (!controls || observation.mainOwner !== true) return send({ text: 'Only the owner can enable auto-removal.' });
        if (!armed) {
          group = to;
          armed = true;
          since = armedAt = now();
          version++;
        }
      } else if (observation.action === 'guard-alerts') {
        armed = false;
        version++;
        group = to;
        since = now();
      } else if (observation.action === 'guard-on' && !group) {
        group = to;
        since = now();
      } else if (observation.action === 'guard-off') reset();
      await send({ text: '🛡 Amani Queen guard alerts ' + (group ? 'ON' : 'OFF') + (armed ? ' · Auto-removal ON for owner-linked non-admins' : '') });
    },
    async event(op) {
      const kind = kinds.get(String(op.type));
      if (!kind || !group || op.param1 !== group || !(Number(op.createdTime) >= since)) return;
      const time = now();
      if (kind === 'removal' && armed) {
        const actor = op.param2, victim = op.param3, current = version;
        const fresh = () => now() >= Number(op.createdTime) && now() - Number(op.createdTime) <= 15000 &&
          Number(op.createdTime) >= armedAt && current === version && armed;
        const mid = /^u[a-f0-9]{32}$/;
        if (fresh() && mid.test(actor) && mid.test(victim) && actor !== victim &&
            actor !== controls.self() && !attempted.has(actor) && attempted.size < 100) {
          let removed = false;
          try {
            const chat = await controls.chat(group);
            const extra = chat?.extra?.groupExtra;
            const members = extra?.memberMids;
            if (chat?.chatMid === group && members && extra.creator !== actor &&
                Object.hasOwn(members, actor) && !Object.hasOwn(members, victim) &&
                Number(members[actor]) <= Number(op.createdTime) && fresh() &&
                await controls.canRemove(actor) === true && fresh() && !attempted.has(actor)) {
              attempted.add(actor);
              await controls.remove(group, actor);
              removed = true;
            }
          } catch { /* Fall back to a neutral alert on missing evidence or API failure. */ }
          if (current !== version) return;
          if (removed) return send({ text: '🛡 Auto-removal request accepted. Check group history to restore the removed member.' });
        }
      }
      if (time - (last.get(kind) ?? -Infinity) < 60000) return;
      last.set(kind, time);
      await send({ text: '🛡 ' + notices[kind] });
    }
  };
}
export function createGroupGuards(makeBridge, clientControls) {
  const groups = new Map();
  return {
    select(id) {
      if (!groups.has(id)) {
        const bridge = makeBridge();
        const controls = clientControls && { ...clientControls, canRemove: bridge.canRemove };
        groups.set(id, { bridge, guard: createGuard(bridge.send, Date.now, controls), started: Date.now() });
      }
      return groups.get(id);
    },
    get(id) { return groups.get(id); },
    async event(op) { await groups.get(op.param1)?.guard.event(op); },
    stop() {
      for (const { bridge, guard } of groups.values()) {
        bridge.reset();
        guard.reset();
      }
      groups.clear();
    }
  };
}
