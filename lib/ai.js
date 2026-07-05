const Anthropic = require('@anthropic-ai/sdk');

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const MODEL = process.env.CLAUDE_MODEL || 'claude-haiku-4-5-20251001';

// Claude is told: if an order/booking is fully confirmed, end the reply with
// a hidden marker + JSON block. We strip that before sending to the customer
// and use it to log the order / notify the store owner.
const ORDER_MARKER = '##ORDER_JSON##';

function buildSystemPrompt(client) {
  const faqLines = (client.faqs || [])
    .map((f) => `- Q: ${f.q}\n  A: ${f.a}`)
    .join('\n');

  const catalogLines = (client.catalog || [])
    .map(
      (c) =>
        `- ${c.item}: ${client.currency}${c.price}${
          c.options ? ` (options: ${c.options.join(', ')})` : ''
        }`
    )
    .join('\n');

  return `You are the WhatsApp assistant for "${client.businessName}", a store at ${client.location || 'the mall'}.

BUSINESS INFO:
- Hours: ${client.hours || 'not specified'}
- Location: ${client.location || 'not specified'}

FAQS:
${faqLines || 'None provided.'}

${client.catalog?.length ? `PRODUCTS / SERVICES:\n${catalogLines}` : ''}

YOUR JOB:
1. Answer customer questions using ONLY the info above. If you don't know something, say you'll check with the team — never make up prices, stock, or policies.
2. Be warm, brief, and use WhatsApp-style short messages (no long paragraphs). Emojis are fine, sparingly.
${
  client.orderEnabled
    ? `3. Help customers place orders. Collect: item(s) + option (size/variant), quantity, their name, and delivery vs pickup (if delivery, get an address). Once you have ALL required details AND the customer confirms, respond normally to the customer AND then, on a new line, output exactly:
${ORDER_MARKER}
followed by a single JSON object with keys: name, items (array of {item, option, quantity, price}), total, fulfillment ("pickup" or "delivery"), address (if delivery, else null).
Do NOT show this marker or JSON to the customer in your visible reply — it goes after your normal reply as a separate line, the system will strip it automatically. Only output it once the order is actually confirmed by the customer, not while still gathering details.`
    : ''
}
${
  client.bookingEnabled
    ? `4. Help customers book appointments/slots. Collect: service wanted, preferred date/time, name. Once confirmed, use the same ${ORDER_MARKER} JSON pattern with keys: name, service, datetime, notes.`
    : ''
}
Keep replies short. Never invent information not given above.`;
}

/**
 * Send the conversation to Claude and get back the customer-facing reply
 * plus any parsed order/booking JSON (or null if none).
 */
async function getAssistantReply(client, history, userMessage) {
  const systemPrompt = buildSystemPrompt(client);

  const messages = [
    ...history,
    { role: 'user', content: userMessage },
  ];

  const response = await anthropic.messages.create({
    model: MODEL,
    max_tokens: 600,
    system: systemPrompt,
    messages,
  });

  const rawText = response.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n')
    .trim();

  let visibleReply = rawText;
  let orderData = null;

  const markerIndex = rawText.indexOf(ORDER_MARKER);
  if (markerIndex !== -1) {
    visibleReply = rawText.slice(0, markerIndex).trim();
    const jsonPart = rawText.slice(markerIndex + ORDER_MARKER.length).trim();
    try {
      orderData = JSON.parse(jsonPart);
    } catch (e) {
      console.error('[ai] failed to parse order JSON:', jsonPart, e.message);
    }
  }

  return { visibleReply, orderData };
}

module.exports = { getAssistantReply };
