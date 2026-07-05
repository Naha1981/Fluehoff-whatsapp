// Simple in-memory session store: keeps last N turns of conversation per
// (clientId + phone number) so Claude has context.
//
// NOTE: this resets if the server restarts (Render free/starter instances
// can restart or sleep). Fine for an MVP / demo. For production with real
// paying tenants, swap this for a small Postgres/Supabase table or a
// Render persistent disk + SQLite — same interface, just change the
// functions below.

const sessions = new Map();
const MAX_TURNS = 12; // keep conversation from growing unbounded

function keyFor(clientId, phone) {
  return `${clientId}:${phone}`;
}

function getHistory(clientId, phone) {
  return sessions.get(keyFor(clientId, phone)) || [];
}

function appendTurn(clientId, phone, role, content) {
  const key = keyFor(clientId, phone);
  const history = sessions.get(key) || [];
  history.push({ role, content });
  while (history.length > MAX_TURNS) history.shift();
  sessions.set(key, history);
}

function resetHistory(clientId, phone) {
  sessions.delete(keyFor(clientId, phone));
}

module.exports = { getHistory, appendTurn, resetHistory };
