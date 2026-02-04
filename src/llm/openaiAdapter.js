import fetch from 'node-fetch';

const OPENAI_KEY = process.env.OPENAI_API_KEY;
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-5-nano';
const DEFAULT_MAX_TOKENS = parseInt(process.env.OPENAI_MAX_TOKENS || '10240', 10);
const DEFAULT_TEMPERATURE = typeof process.env.OPENAI_TEMPERATURE !== 'undefined'
  ? parseFloat(process.env.OPENAI_TEMPERATURE)
  : 1.0;

if (!OPENAI_KEY) {
  console.warn('Warning: OPENAI_API_KEY not set. LLM calls will fail until configured.');
}

async function doRequest(body) {
  console.log('[LLM] Sending request', {
    model: OPENAI_MODEL,
    tokenParam: body.max_completion_tokens ? 'max_completion_tokens' : (body.max_tokens ? 'max_tokens' : 'none'),
    maxTokens: body.max_completion_tokens ?? body.max_tokens ?? null,
    temperature: typeof body.temperature !== 'undefined' ? body.temperature : null
  });

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${OPENAI_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });

  // Return both response and raw text for downstream processing,
  // but do not log the body here to avoid large dumps.
  const text = await res.text();
  return { res, text };
}

function isRecoverableApiError(status, text) {
  if (status === 400 || status === 422) {
    return /unsupported_parameter|unsupported_value|does not support|not supported/i.test(text);
  }
  return false;
}

function extractContentFromResponse(data) {
  const choice = data?.choices?.[0];
  if (choice) {
    if (choice.message && typeof choice.message.content === 'string' && choice.message.content.trim()) {
      return choice.message.content.trim();
    }
    if (typeof choice.text === 'string' && choice.text.trim()) {
      return choice.text.trim();
    }
    if (choice.delta && (choice.delta.content || choice.delta.text)) {
      const c = choice.delta.content ?? choice.delta.text;
      if (typeof c === 'string' && c.trim()) return c.trim();
      if (Array.isArray(c) && c[0]) return String(c[0]).trim();
    }
    if (choice.message && Array.isArray(choice.message.content) && choice.message.content[0]) {
      return String(choice.message.content[0]).trim();
    }
  }

  if (Array.isArray(data?.output) && data.output[0]) {
    const out = data.output[0];
    if (typeof out === 'string' && out.trim()) return out.trim();
    if (Array.isArray(out?.content) && out.content[0]?.text) return String(out.content[0].text).trim();
  }

  return null;
}

function shortErrorMessage(text) {
  try {
    const j = JSON.parse(text);
    const errMsg = j?.error?.message ?? j?.error?.details ?? null;
    if (errMsg && typeof errMsg === 'string') return errMsg.slice(0, 300);
  } catch (_) {}
  if (typeof text === 'string') {
    const singleLine = text.split(/\r?\n/)[0];
    return singleLine.slice(0, 300);
  }
  return 'Unknown error';
}

export async function chat(messages) {
  const base = { model: OPENAI_MODEL, messages };

  const candidates = [
    { ...base, max_completion_tokens: DEFAULT_MAX_TOKENS, temperature: DEFAULT_TEMPERATURE },
    { ...base, max_tokens: DEFAULT_MAX_TOKENS, temperature: DEFAULT_TEMPERATURE },
    { ...base, max_completion_tokens: DEFAULT_MAX_TOKENS, temperature: 1 },
    { ...base, max_tokens: DEFAULT_MAX_TOKENS, temperature: 1 },
    { ...base, temperature: 1 },
    { ...base }
  ];

  let lastErr = null;

  for (const body of candidates) {
    const { res, text } = await doRequest(body);

    // Log only status/code
    console.log('[LLM] Response received', { status: res.status, ok: res.ok });

    if (res.ok) {
      let data = null;
      try { data = JSON.parse(text); } catch (e) { /* ignore parse errors */ }
      const content = data ? extractContentFromResponse(data) : (typeof text === 'string' && text.trim() ? text.trim() : null);
      if (content) return content;
      console.warn('[LLM] Successful response contained no content.');
      return 'Sorry — the LLM returned no answer. Please try again.';
    }

    // Non-recoverable auth/permission errors -> surface immediately with short message
    if (res.status === 401 || res.status === 403) {
      throw new Error(`OpenAI error ${res.status}: ${shortErrorMessage(text)}`);
    }

    // Recoverable unsupported-parameter/value -> try next candidate
    if (isRecoverableApiError(res.status, text)) {
      lastErr = new Error(`OpenAI recoverable error ${res.status}: ${shortErrorMessage(text)}`);
      console.warn('[LLM] Recoverable API error; trying next candidate:', lastErr.message);
      continue;
    }

    // Other errors: surface short message
    throw new Error(`OpenAI error ${res.status}: ${shortErrorMessage(text)}`);
  }

  if (lastErr) throw lastErr;
  throw new Error('OpenAI request failed (exhausted retries)');
}

export default { chat };