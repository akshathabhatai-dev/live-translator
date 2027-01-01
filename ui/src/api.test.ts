import { expect, test, vi } from 'vitest';
import { type TurnEvent, translateTurn } from './api';

const wav = new Blob(['x'], { type: 'audio/wav' });

function reply(...chunks: Uint8Array<ArrayBuffer>[]) {
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  const fetch = vi.fn().mockResolvedValue(new Response(body));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const encode = (text: string) => new TextEncoder().encode(text);

test('reads events even when a chunk splits a letter in half', async () => {
  const bytes = encode(
    'data: {"type":"translation","text":"नमस्ते","ms":5}\n\ndata: {"type":"speech","audio":"","mime":"audio/wav","ms":1}\n\n',
  );
  const fetch = reply(bytes.slice(0, 41), bytes.slice(41));
  const events: TurnEvent[] = [];
  await translateTurn(wav, 'en', 'hi', (event) => events.push(event));
  expect(events[0]).toEqual({ type: 'translation', text: 'नमस्ते', ms: 5 });
  expect(events).toHaveLength(2);
  expect(fetch.mock.calls[0]?.[0]).toBe('/api/translate?source=en&target=hi');
});

test('a stream that ends after the voice is complete, whatever follows it', async () => {
  reply(
    encode('data: {"type":"speech","audio":"","mime":"audio/wav","ms":1}\n\n'),
    encode('data: {"type":"cost","cost":0.002}\n\n'),
  );
  const events: TurnEvent[] = [];
  await translateTurn(wav, 'en', 'hi', (event) => events.push(event));
  expect(events.at(-1)).toEqual({ type: 'cost', cost: 0.002 });
});

test('reports a stream that ends early', async () => {
  reply(encode('data: {"type":"transcript","text":"Hi","ms":5}\n\n'));
  await expect(translateTurn(wav, 'en', 'hi', () => {})).rejects.toThrow('connection dropped');
});

test('shows the message the server gives', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(Response.json({ detail: 'Too short' }, { status: 422 })),
  );
  await expect(translateTurn(wav, 'en', 'hi', () => {})).rejects.toThrow('Too short');
});

test('explains when the server is down', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('failed')));
  await expect(translateTurn(wav, 'en', 'hi', () => {})).rejects.toThrow('Could not reach');
});
