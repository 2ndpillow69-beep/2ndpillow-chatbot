# 2ndpillow AI Chatbot Backend (`Mitra`)

Node.js 20 + Express backend for the **2ndpillow** Shopify AI Chatbot.

## Features
- `GET /health` — Health check
- `POST /chat` — SSE streaming AI replies (Claude or Gemini via `LLM_PROVIDER`) with live Shopify Storefront catalog + `data/policies.txt` + safety layer
- `POST /order-status` — Verified order status lookup (email + order number match, 5 req/hour/IP limit, no address/phone exposed)
- `POST /handoff` — Sends customer support requests to your support email via Nodemailer

## 1. Local Setup
```powershell
cd D:\NexAllince\2p-backend
npm install
copy .env.example .env
# Fill in .env values
npm test
npm start
```

## 2. Shopify Tokens & Permissions Needed
1. **Storefront API Token (`SHOPIFY_STOREFRONT_TOKEN`):**
   - Shopify Admin -> **Apps** -> **Develop apps** -> Create/Open app -> **Storefront API integration**
   - Enable scopes:
     - `unauthenticated_read_product_listings`
     - `unauthenticated_read_product_inventory`
     - `unauthenticated_read_product_tags`
2. **Admin API Token (`SHOPIFY_ADMIN_TOKEN`, optional for `/order-status`):**
   - Same custom app -> **Admin API integration**
   - Enable scope:
     - `read_orders`

## 3. Deploy Live on Vercel
1. Push `D:\NexAllince\2p-backend` to a private GitHub repository (or deploy directly with `npx vercel`).
2. In Vercel Project Settings -> **Environment Variables**, add all keys from `.env.example`:
   - `LLM_PROVIDER` (`gemini` or `claude`)
   - `LLM_API_KEY`
   - `LLM_MODEL` (e.g. `gemini-2.5-flash` or `claude-sonnet-4-20250514`)
   - `SHOPIFY_STORE_DOMAIN` (`2ndpillow69.myshopify.com`)
   - `SHOPIFY_STOREFRONT_TOKEN`
   - `SHOPIFY_ADMIN_TOKEN` (optional)
   - `ALLOWED_ORIGIN` (`https://2ndpillow69.myshopify.com,https://2ndpillow.com,http://127.0.0.1:9292`)
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SUPPORT_EMAIL`
3. Deploy and verify `https://your-vercel-app.vercel.app/health` returns `{"ok":true,...}`.
4. Share that live Vercel URL so it can be connected to the Shopify `ai-chatbot.liquid` widget!

## 4. Updating Prompts & Policies
- Edit `prompts/system.txt` to adjust bot tone or recommendation rules.
- Edit `data/policies.txt` to update shipping, COD, returns, warranty, or active discount codes.
