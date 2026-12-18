import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import chatRouter from './routes/chat.js';
import orderStatusRouter from './routes/orderStatus.js';
import handoffRouter from './routes/handoff.js';

const app = express();
const PORT = Number(process.env.PORT || 3000);

// Trust reverse proxy headers on Vercel / Cloudflare
app.set('trust proxy', 1);

// Restrict CORS to comma-separated domains from ALLOWED_ORIGIN
const allowedOrigins = (process.env.ALLOWED_ORIGIN || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (!allowedOrigins.length || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Origin not allowed by CORS'));
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type']
  })
);

app.use(express.json({ limit: '64kb' }));

// Global per-IP rate limit: 20 requests per minute
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please wait a minute and try again.' }
});

app.get('/', (_req, res) => {
  res.json({
    ok: true,
    service: '2ndpillow-ai-chatbot-backend',
    status: 'running'
  });
});

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: '2ndpillow-ai-chatbot-backend',
    provider: (process.env.LLM_PROVIDER || 'gemini').toLowerCase(),
    timestamp: new Date().toISOString()
  });
});

app.use('/chat', apiLimiter, chatRouter);
app.use('/order-status', orderStatusRouter);
app.use('/handoff', apiLimiter, handoffRouter);

app.use((_req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

app.use((err, _req, res, _next) => {
  if (err && err.message === 'Origin not allowed by CORS') {
    return res.status(403).json({ error: 'CORS origin not allowed' });
  }
  return res.status(500).json({ error: 'Internal server error' });
});

// Start HTTP listener locally; Vercel imports `app` directly as a serverless handler
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`2ndpillow chatbot backend running on http://localhost:${PORT}`);
  });
}

export default app;
