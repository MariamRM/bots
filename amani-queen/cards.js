function violetCard(altText, contents, size = 'kilo') {
  return {
    type: 'flex', altText,
    contents: {
      type: 'bubble', size,
      body: {
        type: 'box', layout: 'vertical', paddingAll: '20px', spacing: 'md',
        background: { type: 'linearGradient', angle: '125deg', startColor: '#C4B5FD88', endColor: '#6D28D9EE' },
        contents
      }
    }
  };
}

function greetingCard(name, admin = false) {
  const safeName = String(name || 'there').replace(/[\r\n\t]/g, ' ').slice(0, 60);
  const greeting = `Hey ${safeName}.`;
  return violetCard(admin ? `${greeting} Amani Queen is active.` : greeting, [
    { type: 'text', text: greeting, size: 'lg', weight: 'bold', color: '#2E1065', wrap: true },
    ...(admin ? [{ type: 'text', text: 'Amani Queen is active.', size: 'sm', color: '#2E1065', wrap: true }] : [])
  ], 'micro');
}

const button = (label, text) => ({ type: 'button', height: 'sm', style: 'secondary', action: { type: 'message', label, text } });

function adminCard(mainOwner = false) {
  return violetCard('AMANI QUEEN ADMIN — Seen Mode, Warnings, Members, Group Status, Protection', [
    { type: 'text', text: '🛡 AMANI QUEEN ADMIN', size: 'xl', weight: 'bold', color: '#2E1065' },
    button('👁 Seen Mode', '/amani seen'),
    button('⚠️ Warnings', '/amani warnings'),
    button('👥 Members', '/amani members'),
    button('📊 Group Status', '/amani status'),
    button('🔐 Protection', '/amani protection'),
    ...(mainOwner ? [button('🔑 Mini admins', '/amani admins')] : []),
    { type: 'text', text: 'LINE Membership\nInvite / Remove → Manage inside LINE', size: 'xs', color: '#FFFFFF', wrap: true }
  ]);
}

function seenCard(active) {
  return violetCard('Reader connection required', [
    { type: 'text', text: '👁 Reader Mode', size: 'lg', weight: 'bold', color: '#2E1065' },
    { type: 'text', text: 'Requires the separate logged-in reader account. Writing a message does not count as reading.', size: 'sm', color: '#2E1065', wrap: true },
    button('Turn ON', '/amani seen on'),
    button('Turn OFF', '/amani seen off'),
    button('Readers', '/amani seen list')
  ]);
}

module.exports = { greetingCard, adminCard, seenCard };
