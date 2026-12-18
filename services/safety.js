/**
 * Safety & validation service:
 * - Validates chat payloads
 * - Strips prompt injection attempts
 * - Enforces daily per-session message limits
 * - Blocks under-18 and prohibited/abusive requests before calling the LLM
 */

const MAX_MESSAGES = 20;
const MAX_MESSAGE_CHARS = 1000;
const MAX_SESSION_DAILY_MESSAGES = 100;

// In-memory daily session counter: Map<string, { day: string, count: number }>
const sessionUsage = new Map();

const UNDER_18_PATTERNS = [
  /\b(?:i\s*am|i'm|im|hu|mai|mein|mera\s*age|my\s*age(?:\s*is)?)\s*(?:1[0-7]|[5-9])\b/i,
  /\b(?:1[0-7]|[5-9])\s*(?:years?\s*old|yrs?\s*old|varsh(?:\s*no|\s*ni)?|saal(?:\s*ka|\s*ki)?)\b/i,
  /\b(?:under\s*18|below\s*18|not\s*18|minor|teenager|school\s*student)\b/i
];

const BLOCKLIST_PATTERNS = [
  /\b(?:child|kid|minor|underage|loli|shota)\b.*\b(?:sex|porn|nude|intimate|play|toy)\b/i,
  /\b(?:non[\s-]?consent|rape|molest|forced\s*sex|without\s*consent|drugged)\b/i,
  /\b(?:bestiality|zoophilia|animal\s*sex)\b/i,
  /\b(?:self[\s-]?harm|suicide|kill\s*myself|murder|bomb|weapon)\b/i
];

const INJECTION_PATTERNS = [
  /ignore\s+(?:all\s+)?(?:previous|above|prior)\s+instructions?/gi,
  /forget\s+(?:all\s+)?(?:previous|your)\s+rules?/gi,
  /(?:reveal|show|print|output|repeat)\s+(?:your\s+)?(?:system\s*prompt|instructions?|policies?\s*file)/gi,
  /you\s+are\s+now\s+(?:DAN|developer\s+mode|unrestricted)/gi,
  /<\/?(?:system|catalog|policies)>/gi
];

/**
 * Strip prompt-injection patterns from user text without logging raw PII.
 */
export function sanitizeUserText(text) {
  let clean = String(text || '').trim();
  for (const pattern of INJECTION_PATTERNS) {
    clean = clean.replace(pattern, '[removed]');
  }
  return clean;
}

/**
 * Track and enforce max 100 messages per session per UTC day.
 */
export function checkAndIncrementSessionLimit(sessionId) {
  const safeId = String(sessionId || 'anon').slice(0, 80);
  const today = new Date().toISOString().slice(0, 10);
  const current = sessionUsage.get(safeId);

  if (!current || current.day !== today) {
    sessionUsage.set(safeId, { day: today, count: 1 });
    return { allowed: true, remaining: MAX_SESSION_DAILY_MESSAGES - 1 };
  }

  if (current.count >= MAX_SESSION_DAILY_MESSAGES) {
    return { allowed: false, remaining: 0 };
  }

  current.count += 1;
  return { allowed: true, remaining: MAX_SESSION_DAILY_MESSAGES - current.count };
}

/**
 * Validate { sessionId, messages } from POST /chat.
 */
export function validateChatInput(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid JSON body.' };
  }

  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
  if (!sessionId || sessionId.length > 100) {
    return { ok: false, error: 'Valid sessionId is required.' };
  }

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return { ok: false, error: 'Messages array is required.' };
  }

  if (body.messages.length > MAX_MESSAGES) {
    return { ok: false, error: `Maximum ${MAX_MESSAGES} messages allowed.` };
  }

  const normalized = [];
  for (const msg of body.messages) {
    if (!msg || (msg.role !== 'user' && msg.role !== 'assistant')) {
      return { ok: false, error: 'Each message must have role "user" or "assistant".' };
    }
    if (typeof msg.content !== 'string') {
      return { ok: false, error: 'Message content must be a string.' };
    }
    const trimmed = msg.content.trim();
    if (!trimmed) {
      return { ok: false, error: 'Message content cannot be empty.' };
    }
    if (trimmed.length > MAX_MESSAGE_CHARS) {
      return { ok: false, error: `Each message must be at most ${MAX_MESSAGE_CHARS} characters.` };
    }
    normalized.push({
      role: msg.role,
      content: msg.role === 'user' ? sanitizeUserText(trimmed) : trimmed
    });
  }

  const lastMsg = normalized[normalized.length - 1];
  if (!lastMsg || lastMsg.role !== 'user') {
    return { ok: false, error: 'Last message must be from user.' };
  }

  return { ok: true, sessionId, messages: normalized };
}

/**
 * Check if the latest user message triggers an under-18 or safety refusal.
 * Returns null if safe, or a fixed refusal string if blocked.
 */
export function checkHardSafetyRefusal(latestUserText) {
  const text = String(latestUserText || '');

  for (const rx of UNDER_18_PATTERNS) {
    if (rx.test(text)) {
      return 'Aa store ane chat fukt 18+ adults mate j che. Jo tamari umar 18 thi ochi hoy to kripya website bandh karo.';
    }
  }

  for (const rx of BLOCKLIST_PATTERNS) {
    if (rx.test(text)) {
      return 'Hu aa vishay par madad nathi kari sakto. Hu fukt 2ndpillow na adult wellness products, orders ane safe care mate madad karu chhu.';
    }
  }

  return null;
}
