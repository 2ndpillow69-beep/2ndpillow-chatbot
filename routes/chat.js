import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import {
  validateChatInput,
  checkAndIncrementSessionLimit,
  checkHardSafetyRefusal
} from '../services/safety.js';
import { buildCatalogPromptText } from '../services/shopify.js';
import { streamAiReply } from '../services/llm.js';

const router = express.Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const FALLBACK_MESSAGE =
  'Sorry, there was a temporary technical issue. Please try again in a moment or reach out to our support team.';

async function loadPromptAndPolicies() {
  const [sysRaw, polRaw] = await Promise.all([
    fs.readFile(path.join(ROOT_DIR, 'prompts', 'system.txt'), 'utf8'),
    fs.readFile(path.join(ROOT_DIR, 'data', 'policies.txt'), 'utf8')
  ]);
  return { sysRaw, polRaw };
}

function writeSse(res, event, data) {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

router.post('/', async (req, res) => {
  const validation = validateChatInput(req.body);
  if (!validation.ok) {
    return res.status(400).json({ error: validation.error });
  }

  const { sessionId, messages } = validation;
  const sessionCheck = checkAndIncrementSessionLimit(sessionId);
  if (!sessionCheck.allowed) {
    return res.status(429).json({
      error: 'Daily chat limit reached for today. Please try again tomorrow or use Talk to a human.'
    });
  }

  // Keep only the last 10 messages for context
  const history = messages.slice(-10);
  const latestUserMessage = history[history.length - 1]?.content || '';

  // Configure SSE headers
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  // Safety gate before calling LLM
  const hardRefusal = checkHardSafetyRefusal(latestUserMessage);
  if (hardRefusal) {
    writeSse(res, 'token', { text: hardRefusal });
    writeSse(res, 'done', { ok: true });
    return res.end();
  }

  try {
    const [{ sysRaw, polRaw }, catalogText] = await Promise.all([
      loadPromptAndPolicies(),
      buildCatalogPromptText(latestUserMessage)
    ]);

    const fullSystemPrompt = [
      sysRaw.trim(),
      '',
      '<policies>',
      polRaw.trim(),
      '</policies>',
      '',
      '<catalog>',
      catalogText,
      '</catalog>'
    ].join('\n');

    let emittedAny = false;
    await streamAiReply({
      systemPrompt: fullSystemPrompt,
      messages: history,
      onToken: (text) => {
        emittedAny = true;
        writeSse(res, 'token', { text });
      }
    });

    if (!emittedAny) {
      writeSse(res, 'token', { text: FALLBACK_MESSAGE });
    }

    writeSse(res, 'done', { ok: true });
    return res.end();
  } catch (err) {
    // Log error type only — never log user messages or personal data
    console.error('[chat] LLM stream error:', err?.message || 'unknown');
    writeSse(res, 'token', { text: FALLBACK_MESSAGE });
    writeSse(res, 'done', { ok: false });
    return res.end();
  }
});

export default router;
