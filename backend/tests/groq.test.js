// Unit tests for the Groq HTTP client itself - the one place that would ever touch the real
// network. global.fetch is mocked throughout; Groq is never called from tests.
const { askAssistant, chat, AssistantError } = require('../src/modules/chatbot/groq');

const ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const okResponseBody = (text = 'Hello!') => ({
  choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: text } }],
});

const jsonResponse = (body, ok = true, status = 200) => ({
  ok,
  status,
  json: () => Promise.resolve(body),
});

beforeEach(() => {
  global.fetch = jest.fn();
});

afterEach(() => {
  delete global.fetch;
});

describe('askAssistant (Groq)', () => {
  const call = (overrides = {}) =>
    askAssistant({
      apiKey: 'test-key',
      model: 'openai/gpt-oss-120b',
      messages: [{ role: 'user', content: 'hi' }],
      ...overrides,
    });

  it('posts to the chat completions endpoint with the key, model and messages', async () => {
    global.fetch.mockResolvedValueOnce(jsonResponse(okResponseBody()));

    await call();

    const [url, init] = global.fetch.mock.calls[0];
    expect(url).toBe(ENDPOINT);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer test-key' });
    const body = JSON.parse(init.body);
    expect(body.model).toBe('openai/gpt-oss-120b');
    expect(body.messages).toEqual([{ role: 'user', content: 'hi' }]);
    expect(body.max_completion_tokens).toBe(800);
  });

  it('keeps the reasoning out of the answer and asks for low effort on gpt-oss models', async () => {
    global.fetch.mockResolvedValueOnce(jsonResponse(okResponseBody()));
    await call();
    const body = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(body.include_reasoning).toBe(false);
    expect(body.reasoning_effort).toBe('low');
    expect(body.reasoning_format).toBeUndefined(); // not supported for gpt-oss
  });

  it('sends no reasoning controls to other models', async () => {
    global.fetch.mockResolvedValueOnce(jsonResponse(okResponseBody()));
    await call({ model: 'llama-3.3-70b-versatile' });
    const body = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(body.include_reasoning).toBeUndefined();
    expect(body.reasoning_effort).toBeUndefined();
  });

  it('returns choices[0].message.content, trimmed', async () => {
    global.fetch.mockResolvedValueOnce(jsonResponse(okResponseBody('  42 is the answer. \n')));
    expect(await call()).toBe('42 is the answer.');
  });

  it.each([
    ['the API key', { apiKey: '' }],
    ['the model', { model: '' }],
  ])('throws without calling fetch when %s is missing', async (_label, overrides) => {
    await expect(call(overrides)).rejects.toThrow(AssistantError);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('throws AssistantError on a network failure', async () => {
    global.fetch.mockRejectedValueOnce(new Error('getaddrinfo ENOTFOUND'));
    await expect(call()).rejects.toThrow(AssistantError);
  });

  it('throws AssistantError on a non-2xx response, without leaking the body', async () => {
    global.fetch.mockResolvedValueOnce(jsonResponse({ error: { message: 'bad key xyz' } }, false, 401));
    const error = await call().catch((e) => e);
    expect(error).toBeInstanceOf(AssistantError);
    expect(error.message).toMatch(/401/);
    expect(error.message).not.toMatch(/bad key/);
  });

  it('throws AssistantError when there is no reply text', async () => {
    global.fetch.mockResolvedValueOnce(
      jsonResponse({ choices: [{ finish_reason: 'length', message: { role: 'assistant', content: '' } }] })
    );
    await expect(call()).rejects.toThrow(/finish_reason: length/);
  });

  it('throws AssistantError when the body is not valid JSON', async () => {
    global.fetch.mockResolvedValueOnce({ ok: true, status: 200, json: () => Promise.reject(new Error('bad json')) });
    await expect(call()).rejects.toThrow(AssistantError);
  });

  it('aborts and throws AssistantError when the request takes too long', async () => {
    jest.useFakeTimers();
    global.fetch.mockImplementationOnce(
      (url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        })
    );

    const promise = call();
    await Promise.resolve();
    jest.advanceTimersByTime(25_000);

    await expect(promise).rejects.toThrow(/timed out/);
    jest.useRealTimers();
  });
});

describe('chat (Groq, with tools)', () => {
  const TOOLS = [{ type: 'function', function: { name: 'my_bookings', parameters: { type: 'object', properties: {} } } }];
  const call = (overrides = {}) =>
    chat({ apiKey: 'test-key', model: 'openai/gpt-oss-120b', messages: [{ role: 'user', content: 'hi' }], tools: TOOLS, ...overrides });
  const toolCall = { id: 'call-1', type: 'function', function: { name: 'my_bookings', arguments: '{}' } };

  it('sends the tools with tool_choice auto and a low temperature', async () => {
    global.fetch.mockResolvedValueOnce(jsonResponse(okResponseBody('Hi!')));
    await call();
    const body = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(body.tools).toEqual(TOOLS);
    expect(body.tool_choice).toBe('auto');
    expect(body.temperature).toBe(0.5);
    expect(body.include_reasoning).toBe(false);
  });

  it('sends no tool fields when there are no tools', async () => {
    global.fetch.mockResolvedValueOnce(jsonResponse(okResponseBody('Hi!')));
    await call({ tools: undefined });
    const body = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(body.tools).toBeUndefined();
    expect(body.tool_choice).toBeUndefined();
  });

  it('returns the text and no tool calls for a normal answer', async () => {
    global.fetch.mockResolvedValueOnce(jsonResponse(okResponseBody('  Hi!  ')));
    await expect(call()).resolves.toEqual({ content: 'Hi!', toolCalls: [] });
  });

  it('returns the tool calls when the model calls a tool (content may be null)', async () => {
    global.fetch.mockResolvedValueOnce(
      jsonResponse({ choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [toolCall] } }] })
    );
    await expect(call()).resolves.toEqual({ content: '', toolCalls: [toolCall] });
  });

  it('throws AssistantError when there is neither text nor a tool call', async () => {
    global.fetch.mockResolvedValueOnce(jsonResponse({ choices: [{ finish_reason: 'length', message: { content: '' } }] }));
    await expect(call()).rejects.toThrow(AssistantError);
  });

  it('throws AssistantError on an HTTP error, like askAssistant', async () => {
    global.fetch.mockResolvedValueOnce(jsonResponse({ error: { message: 'bad' } }, false, 400));
    await expect(call()).rejects.toThrow(AssistantError);
  });
});

describe('Groq rate limit (HTTP 429)', () => {
  const call = () => chat({ apiKey: 'k', model: 'openai/gpt-oss-120b', messages: [{ role: 'user', content: 'hi' }] });
  const limited = (retryAfter) => ({
    ok: false,
    status: 429,
    headers: { get: (h) => (h === 'retry-after' ? retryAfter : null) },
    json: () => Promise.resolve({}),
  });

  it('waits the short time Groq asks for and tries once more', async () => {
    global.fetch.mockResolvedValueOnce(limited('0')).mockResolvedValueOnce(jsonResponse(okResponseBody('Back!')));
    await expect(call()).resolves.toEqual({ content: 'Back!', toolCalls: [] });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('gives up at once when the wait is long, flagging the error as rate limited', async () => {
    global.fetch.mockResolvedValueOnce(limited('45'));
    const err = await call().catch((e) => e);
    expect(err).toBeInstanceOf(AssistantError);
    expect(err.rateLimited).toBe(true);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('does not retry without a Retry-After header', async () => {
    global.fetch.mockResolvedValueOnce(limited(null));
    await expect(call()).rejects.toMatchObject({ rateLimited: true });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('does not flag other errors as rate limited', async () => {
    global.fetch.mockResolvedValueOnce(jsonResponse({}, false, 500));
    await expect(call()).rejects.toMatchObject({ rateLimited: false });
  });
});
