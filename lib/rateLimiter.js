// Simple in-memory sliding-window rate limiter per phone number.
// Protects against a single number spamming the bot and running up
// Claude API costs. Not meant to be perfect — just a safety net.

const buckets = new Map();
const WINDOW_MS = 60_000; // 1 minute
const MAX_MESSAGES = 15; // generous for a real conversation, blocks spam

function isRateLimited(key) {
  const now = Date.now();
  const timestamps = (buckets.get(key) || []).filter((t) => now - t < WINDOW_MS);
  timestamps.push(now);
  buckets.set(key, timestamps);
  return timestamps.length > MAX_MESSAGES;
}

// Periodic cleanup so the Map doesn't grow forever on a long-running server
setInterval(() => {
  const now = Date.now();
  for (const [key, timestamps] of buckets.entries()) {
    const recent = timestamps.filter((t) => now - t < WINDOW_MS);
    if (recent.length === 0) buckets.delete(key);
    else buckets.set(key, recent);
  }
}, 10 * 60_000).unref();

module.exports = { isRateLimited };
