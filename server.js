require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');

const { sendText, parseIncomingMessage } = require('./lib/evolution');
const { getAssistantReply } = require('./lib/ai');
const { getHistory, appendTurn, resetHistory } = require('./lib/sessions');
const { logOrder } = require('./lib/orderLogger');
const { isRateLimited } = require('./lib/rateLimiter');

// Fail fast with a clear message if required config is missing, instead of
// starting up and failing mysteriously on the first real message.
const REQUIRED_ENV = ['EVOLUTION_API_URL', 'EVOLUTION_API_KEY', 'ANTHROPIC_API_KEY'];
const missingEnv = REQUIRED_ENV.filter((key) => !process.env[key]);
if (missingEnv.length > 0) {
  console.error(
    `FATAL: missing required environment variable(s): ${missingEnv.join(', ')}. ` +
      'Set these in your .env file (local) or Render dashboard (production).'
  );
  process.exit(1);
}

// Don't let one unexpected error crash the whole server and take down every
// client's bot at once — log it and keep serving.
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err);
});

const app = express();
app.use(express.json({ limit: '2mb' }));

const CLIENTS_DIR = path.join(__dirname, 'config', 'clients');

function loadClientConfig(clientId) {
  const filePath = path.join(CLIENTS_DIR, `${clientId}.json`);
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}

app.get('/', (req, res) => {
  res.send('WhatsApp Mall Assistant is running.');
});

app.get('/health', (req, res) => res.json({ ok: true }));

// One webhook URL per client, e.g.
// https://your-app.onrender.com/webhook/example-store
// Set this as the webhook URL in that client's Evolution API instance settings.
app.post('/webhook/:clientId', async (req, res) => {
  const { clientId } = req.params;

  // Optional shared-secret check (set WEBHOOK_SECRET in .env, and configure
  // Evolution API to send it as a header, e.g. x-webhook-secret)
  if (process.env.WEBHOOK_SECRET) {
    const provided = req.headers['x-webhook-secret'];
    if (provided !== process.env.WEBHOOK_SECRET) {
      return res.status(401).json({ error: 'invalid secret' });
    }
  }

  // Always ack quickly so Evolution API doesn't retry/timeout;
  // we do the real work after responding.
  res.status(200).json({ received: true });

  try {
    const client = loadClientConfig(clientId);
    if (!client) {
      console.error(`[webhook] unknown clientId: ${clientId}`);
      return;
    }

    const incoming = parseIncomingMessage(req.body);
    if (!incoming) return; // not a text message we care about (status, group, echo, etc.)

    const { fromNumber, text } = incoming;

    if (isRateLimited(`${clientId}:${fromNumber}`)) {
      console.warn(`[rate-limit] blocked ${clientId}:${fromNumber}`);
      return;
    }

    if (text.trim().toLowerCase() === 'restart') {
      resetHistory(clientId, fromNumber);
      await sendText(client, fromNumber, client.greeting || 'Starting over — how can I help?');
      return;
    }

    const history = getHistory(clientId, fromNumber);

    let visibleReply, orderData;
    try {
      const result = await getAssistantReply(client, history, text);
      visibleReply = result.visibleReply;
      orderData = result.orderData;
    } catch (aiErr) {
      console.error(`[ai] failed for ${clientId}:${fromNumber}:`, aiErr.message);
      await sendText(
        client,
        fromNumber,
        "Sorry, I'm having a quick technical hiccup — please try again in a moment, or the team will follow up shortly."
      ).catch((e) => console.error('[fallback send] also failed:', e.message));
      return;
    }

    appendTurn(clientId, fromNumber, 'user', text);
    appendTurn(clientId, fromNumber, 'assistant', visibleReply);

    await sendText(client, fromNumber, visibleReply);

    if (orderData) {
      const logged = logOrder(clientId, fromNumber, orderData);
      console.log(`[order] new order for ${clientId}:`, logged);

      // Notify the store owner on WhatsApp, if configured
      if (client.ownerNotifyNumber) {
        const summary = `🆕 New order/booking — ${client.businessName}\nFrom: ${fromNumber}\n${JSON.stringify(
          orderData,
          null,
          2
        )}`;
        await sendText(client, client.ownerNotifyNumber, summary).catch((e) =>
          console.error('[owner notify] failed:', e.message)
        );
      }

      // Clear session so the next message starts a fresh conversation
      resetHistory(clientId, fromNumber);
    }
  } catch (err) {
    console.error('[webhook] error handling message:', err);
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`WhatsApp assistant listening on port ${PORT}`);
});
