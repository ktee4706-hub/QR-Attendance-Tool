/**
 * Lightweight in-memory Server-Sent Events (SSE) hub scoped per organization.
 * Broadcasts live scan and member verification events directly to connected Admin panels.
 */

const clientsByOrg = new Map();

function addClient(orgId, res) {
  const key = String(orgId);
  if (!clientsByOrg.has(key)) {
    clientsByOrg.set(key, new Set());
  }
  clientsByOrg.get(key).add(res);

  return () => {
    const set = clientsByOrg.get(key);
    if (!set) return;
    set.delete(res);
    if (set.size === 0) {
      clientsByOrg.delete(key);
    }
  };
}

function broadcast(orgId, eventName, payload) {
  const set = clientsByOrg.get(String(orgId));
  if (!set || set.size === 0) return;

  const message = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of set) {
    try {
      res.write(message);
    } catch {
      set.delete(res);
    }
  }
}

module.exports = { addClient, broadcast };
