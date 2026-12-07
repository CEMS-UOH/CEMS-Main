// A thin wrapper around Groq's chat API (groq.com - not to be confused with xAI's "Grok").
// Uses Node's built-in fetch - no new dependency.
//
// Request and response shape confirmed against the official docs
// (https://console.groq.com/docs/reasoning, https://console.groq.com/docs/models) on 2026-10-24:
//
//   POST https://api.groq.com/openai/v1/chat/completions      (OpenAI-compatible)
//   Headers: Content-Type: application/json, Authorization: Bearer <key>
//   Body:    { model, messages: [{ role: "system"|"user"|"assistant", content }], ... }
//   Reply:   choices[0].message.content
//
// Tool calling (confirmed 2026-12-07, console.groq.com/docs/tool-use): pass `tools` (type
// "function", JSON-schema parameters). A call comes back as choices[0].message.tool_calls
// [{ id, type, function: { name, arguments: <JSON string> } }] with finish_reason "tool_calls";
// the result goes back as the assistant message itself followed by { role: "tool",
// tool_call_id, name, content }. gpt-oss-120b makes one call at a time (no parallel calls), and
// the docs advise a low temperature for reliable tool use.
//
// The default model, openai/gpt-oss-120b, is a reasoning model. For it:
//   - `include_reasoning: false` keeps the model's private reasoning out of the response (by
//     default Groq returns it in message.reasoning; we never need it).
//   - `reasoning_effort: "low"` - answering from a short list of events needs little thought,
//     and low effort keeps replies fast. ("reasoning_format" is NOT supported for gpt-oss.)
//
// A real request timeout: a slow model call must not hang an Express request (and the person
// waiting on it). We cut it off and report a clean failure instead.
const ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const REQUEST_TIMEOUT_MS = 25_000;
const MAX_REPLY_TOKENS = 800;

class AssistantError extends Error {
  /** @param {string} message @param {{ rateLimited?: boolean }} [info] */
  constructor(message, { rateLimited = false } = {}) {
    super(message);
    /** Groq said 429: the account's per-minute limit is used up - try again shortly. */
    this.rateLimited = rateLimited;
  }
}

// On HTTP 429 Groq sends Retry-After (seconds). A short wait is worth it - the person is
// already looking at "typing..." - a long one is not: past this we give up and say "busy".
const MAX_RETRY_WAIT_MS = 8_000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** gpt-oss models accept (and need) the reasoning controls; other models may reject them. */
const isGptOss = (model) => /gpt-oss/i.test(model);

/** Temperature with tools: low enough to call them reliably, high enough to sound human. */
const TOOL_TEMPERATURE = 0.5;

/**
 * One chat-completions call that may use tools. Returns the model's message: its text
 * (possibly empty when it is calling a tool) and its tool calls (possibly none).
 * @returns {Promise<{ content: string, toolCalls: {id: string, type: string, function: {name: string, arguments: string}}[] }>}
 * @throws {AssistantError} as askAssistant.
 */
async function chat({ apiKey, model, messages, tools }) {
  const body = await post({ apiKey, model, messages, extra: tools?.length ? { tools, tool_choice: 'auto', temperature: TOOL_TEMPERATURE } : {} });
  const message = body?.choices?.[0]?.message;
  const toolCalls = Array.isArray(message?.tool_calls) ? message.tool_calls : [];
  const content = typeof message?.content === 'string' ? message.content.trim() : '';
  if (!content && toolCalls.length === 0) {
    throw new AssistantError(`Groq returned no usable text (finish_reason: ${body?.choices?.[0]?.finish_reason ?? 'unknown'})`);
  }
  return { content, toolCalls };
}

/**
 * @param {object} args
 * @param {string} args.apiKey
 * @param {string} args.model
 * @param {{role: 'system'|'user'|'assistant', content: string}[]} args.messages
 * @returns {Promise<string>} the assistant's reply text
 * @throws {AssistantError} on a missing key, network failure, timeout, non-2xx response, or a
 *   response with no usable text - the caller turns this into a clean fail(), never a crash.
 */
async function askAssistant({ apiKey, model, messages }) {
  const body = await post({ apiKey, model, messages, extra: {} });
  const text = body?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || text.trim() === '') {
    throw new AssistantError(
      `Groq returned no usable text (finish_reason: ${body?.choices?.[0]?.finish_reason ?? 'unknown'})`
    );
  }
  return text.trim();
}

/** The HTTP call itself, shared by askAssistant and chat. Returns the parsed JSON body. */
async function post({ apiKey, model, messages, extra }) {
  if (!apiKey) throw new AssistantError('GROQ_API_KEY is not configured');
  if (!model) throw new AssistantError('GROQ_MODEL is not configured');

  const res = await send({ apiKey, model, messages, extra });
  if (res.status === 429) {
    const header = res.headers?.get?.('retry-after');
    const waitMs = header == null ? NaN : Number(header) * 1000;
    if (Number.isFinite(waitMs) && waitMs <= MAX_RETRY_WAIT_MS) {
      await sleep(waitMs);
      return read(await send({ apiKey, model, messages, extra }));
    }
  }
  return read(res);
}

/** One HTTP request to Groq, with the timeout. Returns the raw response. */
async function send({ apiKey, model, messages, extra }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let res;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages,
        max_completion_tokens: MAX_REPLY_TOKENS,
        ...(isGptOss(model) ? { include_reasoning: false, reasoning_effort: 'low' } : {}),
        ...extra,
      }),
      signal: controller.signal,
    });
  } catch (e) {
    // Network failure, DNS, or the abort signal firing (timeout) all land here.
    throw new AssistantError(`Could not reach Groq: ${e.name === 'AbortError' ? 'timed out' : e.message}`);
  } finally {
    clearTimeout(timeout);
  }
  return res;
}

/** The parsed JSON body of a successful response; AssistantError otherwise. */
async function read(res) {
  if (!res.ok) {
    // Never include the response body - it could echo back request content. The status is
    // enough to log (401 = bad key, 404 = unknown model, 429 = rate limit).
    throw new AssistantError(`Groq responded with HTTP ${res.status}`, { rateLimited: res.status === 429 });
  }

  try {
    return await res.json();
  } catch {
    throw new AssistantError('Groq returned a non-JSON response');
  }
}

module.exports = { askAssistant, chat, AssistantError };
