# WhatsApp Mall Assistant

AI WhatsApp assistant for store tenants — answers FAQs, takes orders/bookings,
and notifies the owner when an order comes in. Runs on your existing Evolution
API instance. Built so one deployment can serve **multiple client stores** —
each client is just a JSON config file.

## What it does

1. Customer messages the store's WhatsApp number.
2. Evolution API forwards it to this app via webhook.
3. Claude answers using that store's hours/FAQs/catalog — never invents info.
4. If the customer places an order, it's logged and the store owner gets a
   WhatsApp notification with the order details.

## 1. Local setup

```bash
npm install
cp .env.example .env
# fill in .env with your Evolution API URL/key and your Anthropic API key
npm start
```

Server runs on `http://localhost:3000`. Health check: `GET /health`.

## 2. Add a client (store)

Copy `config/clients/example-store.json` to `config/clients/<their-name>.json`
and edit:

- `clientId` — must match the filename (no `.json`)
- `evolutionInstance` — the Evolution API instance name for their WhatsApp number
- `evolutionApiKey` — leave `null` to use your default key from `.env`, or set
  a per-client key if each tenant has their own Evolution API credentials
- `ownerNotifyNumber` — the store owner's phone (with country code, no `+` or spaces)
- `hours`, `location`, `faqs`, `catalog` — their actual business info
- `orderEnabled` / `bookingEnabled` — turn on whichever applies

No code changes needed per client — just a new JSON file.

## 3. Point Evolution API at this app

In that client's Evolution API instance settings, set the webhook URL to:

```
https://<your-render-app>.onrender.com/webhook/<clientId>
```

e.g. `https://mall-assistant.onrender.com/webhook/example-store`

Make sure the webhook is set to fire on `messages.upsert` events (incoming messages).

If you set `WEBHOOK_SECRET` in `.env`, configure Evolution API to send it as
an `x-webhook-secret` header (check your Evolution API version's webhook
settings for custom headers — if it can't send custom headers, just leave
`WEBHOOK_SECRET` unset for now).

## 4. Deploy to Render

1. Push this folder to a GitHub repo.
2. In Render: **New → Web Service** → connect the repo.
3. Build command: `npm install`
4. Start command: `npm start`
5. Add environment variables (same as your `.env`) in Render's dashboard —
   do NOT commit your `.env` file.
6. Deploy. Use the resulting `https://xxxx.onrender.com` URL as your webhook
   base in step 3.

## Important limitations (be upfront with clients about these)

- **Sessions are in-memory.** If Render restarts the service (free/starter
  tiers can spin down when idle), a customer's mid-conversation context
  resets. Fine for short FAQ/order chats (which is most of them). For a
  client doing high volume, upgrade `lib/sessions.js` to use a small
  Postgres table (e.g. Supabase free tier) instead of the in-memory Map —
  same function signatures, so it's a drop-in swap.
- **Order log is a local file** (`data/<clientId>-orders.jsonl`). On Render's
  free tier this can be wiped on redeploy. For anything beyond a demo, either
  add a Render persistent disk, or point `orderLogger.js` at a Google Sheet /
  Airtable / small database instead.
- **Group chats and media messages (images/voice notes) are ignored** in this
  MVP — only 1:1 text messages are handled. Easy to extend later if a client
  needs it.
- Claude is instructed to only use the facts you give it in the config —
  it won't invent prices or policies, but double-check each client's config
  is accurate before going live.

## Testing without a real customer

Use `curl` to simulate an incoming WhatsApp message:

```bash
curl -X POST http://localhost:3000/webhook/example-store \
  -H "Content-Type: application/json" \
  -d '{
    "data": {
      "key": { "remoteJid": "27821234567@s.whatsapp.net", "fromMe": false },
      "pushName": "Test User",
      "message": { "conversation": "Hi, are you open on Sunday?" }
    }
  }'
```

Check your server logs — it will try to send a real WhatsApp message back
via Evolution API to that number, so use a real test number.

## Selling this to a new tenant

- Setup fee: R2,000–R5,000 (covers config, catalog/FAQ setup, testing)
- Monthly: R500–R1,500 (covers hosting your time, tweaks, and support)
- What they get: 24/7 answers to customers, orders/bookings captured
  automatically, and a WhatsApp ping the moment a new order comes in.
