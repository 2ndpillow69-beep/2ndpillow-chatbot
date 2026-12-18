# Project Rules — 2ndpillow AI Chatbot Backend

Project: AI chatbot backend for a Shopify store (`2ndpillow`) that sells adult sexual wellness products. Customers are adults (18+). The bot handles product recommendations, support, and education, and replies in the customer's language.

## Rules
- Stack: Node.js 20+, Express, plain JavaScript (ES modules) for backend; vanilla JS + CSS inside a Shopify Liquid snippet for frontend.
- Never put API keys or tokens in frontend code. Use environment variables only.
- Keep code simple, commented in plain English, no unnecessary libraries.
- Never log personal data (names, emails, phone, addresses, full chat text with identifiers).
- Every endpoint validates input and returns clean JSON errors.
- Always restrict CORS to `ALLOWED_ORIGIN` from environment variables.
