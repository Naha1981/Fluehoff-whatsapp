const axios = require('axios');

const EVOLUTION_API_URL = (process.env.EVOLUTION_API_URL || '').replace(/\/$/, '');
const DEFAULT_API_KEY = process.env.EVOLUTION_API_KEY;

/**
 * Send a plain text WhatsApp message via Evolution API.
 * clientConfig can override the instance name / api key per client.
 */
async function sendText(clientConfig, toNumber, text, attempt = 1) {
  const instance = clientConfig.evolutionInstance;
  const apiKey = clientConfig.evolutionApiKey || DEFAULT_API_KEY;

  if (!EVOLUTION_API_URL || !instance || !apiKey) {
    throw new Error('Missing Evolution API config (URL, instance, or apiKey)');
  }

  const url = `${EVOLUTION_API_URL}/message/sendText/${instance}`;

  try {
    const res = await axios.post(
      url,
      {
        number: toNumber,
        text: text,
        delay: 1000,
      },
      {
        headers: {
          apikey: apiKey,
          'Content-Type': 'application/json',
        },
        timeout: 15000,
      }
    );
    return res.data;
  } catch (err) {
    const detail = err.response?.data || err.message;
    const status = err.response?.status;
    const isRetryable = !status || status >= 500 || err.code === 'ECONNABORTED';
    if (attempt < 2 && isRetryable) {
      console.warn(`[evolution.sendText] attempt ${attempt} failed, retrying:`, detail);
      await new Promise((r) => setTimeout(r, 1000));
      return sendText(clientConfig, toNumber, text, attempt + 1);
    }
    console.error('[evolution.sendText] failed after retries:', detail);
    throw new Error(`Evolution API send failed: ${JSON.stringify(detail)}`);
  }
}

/**
 * Evolution API webhook payloads vary a bit by version. This pulls out
 * the sender number and message text from the common shapes.
 * Returns null if this isn't an incoming text message we should handle
 * (e.g. it's our own outgoing message, a status update, a group message, etc).
 */
function parseIncomingMessage(body) {
  const data = body?.data;
  if (!data) return null;

  // Ignore messages we sent ourselves
  if (data.key?.fromMe) return null;

  const remoteJid = data.key?.remoteJid || '';

  // Ignore group messages for this MVP (they end in @g.us)
  if (remoteJid.endsWith('@g.us')) return null;

  const fromNumber = remoteJid.split('@')[0];
  const pushName = data.pushName || 'Customer';

  const msg = data.message || {};
  const text =
    msg.conversation ||
    msg.extendedTextMessage?.text ||
    msg.buttonsResponseMessage?.selectedDisplayText ||
    msg.listResponseMessage?.title ||
    null;

  if (!text || !fromNumber) return null;

  return { fromNumber, pushName, text: text.trim() };
}

module.exports = { sendText, parseIncomingMessage };
