/**
 * LLM streaming service supporting Claude (Anthropic) and Gemini (Google)
 * controlled via LLM_PROVIDER, LLM_API_KEY, and LLM_MODEL environment variables.
 */

const MAX_TOKENS = 500;

/**
 * Parse an SSE stream line-by-line from a ReadableStream.
 */
async function consumeSseStream(bodyStream, onEventJson) {
  const reader = bodyStream.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const parsed = JSON.parse(payload);
        onEventJson(parsed);
      } catch {
        // Ignore partial keepalive or non-JSON frames
      }
    }
  }
}

/**
 * Stream reply from Anthropic Claude Messages API.
 */
async function streamClaude({ systemPrompt, messages, apiKey, model, onToken }) {
  const chosenModel = model || 'claude-sonnet-4-20250514';
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: chosenModel,
      max_tokens: MAX_TOKENS,
      stream: true,
      system: systemPrompt,
      messages: messages.map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content
      }))
    })
  });

  if (!res.ok || !res.body) {
    throw new Error(`Claude API error: ${res.status}`);
  }

  await consumeSseStream(res.body, (evt) => {
    if (evt?.type === 'content_block_delta' && evt?.delta?.type === 'text_delta' && evt.delta.text) {
      onToken(evt.delta.text);
    }
  });
}

/**
 * Stream reply from Google Gemini Generative Language API.
 */
async function streamGemini({ systemPrompt, messages, apiKey, model, onToken }) {
  const chosenModel = model || 'gemini-3.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(chosenModel)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;

  const contents = messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }]
  }));

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemPrompt }]
      },
      contents,
      generationConfig: {
        maxOutputTokens: MAX_TOKENS,
        temperature: 0.7
      }
    })
  });

  if (!res.ok || !res.body) {
    throw new Error(`Gemini API error: ${res.status}`);
  }

  await consumeSseStream(res.body, (evt) => {
    const parts = evt?.candidates?.[0]?.content?.parts;
    if (Array.isArray(parts)) {
      for (const part of parts) {
        if (part?.text) onToken(part.text);
      }
    }
  });
}

/**
 * Stream AI response tokens using the configured LLM_PROVIDER ("claude" or "gemini").
 */
export async function streamAiReply({ systemPrompt, messages, onToken }) {
  const provider = (process.env.LLM_PROVIDER || 'gemini').trim().toLowerCase();
  const apiKey = (process.env.LLM_API_KEY || '').trim();
  const model = (process.env.LLM_MODEL || '').trim();

  if (!apiKey) {
    throw new Error('LLM_API_KEY is not configured');
  }

  if (provider === 'claude') {
    await streamClaude({ systemPrompt, messages, apiKey, model, onToken });
  } else {
    await streamGemini({ systemPrompt, messages, apiKey, model, onToken });
  }
}
