export interface Language {
  code: string;
  name: string;
  native: string;
}

export interface Config {
  ready: boolean;
  maxSeconds: number;
  /** The models that hear, translate and speak, in that order. */
  models: string[];
  languages: Language[];
}

export type TurnEvent =
  | { type: 'transcript'; text: string; ms: number; cost: number | null }
  | {
      type: 'translation';
      text: string;
      ms: number;
      cost: number | null;
      tokensIn: number | null;
      tokensOut: number | null;
    }
  | { type: 'speech'; audio: string; mime: string; ms: number }
  /** The voice's cost in US dollars, which OpenRouter publishes some seconds later. */
  | { type: 'cost'; cost: number | null }
  | { type: 'error'; message: string };

const UNREACHABLE = 'Could not reach the app. Check that its container is running.';

export async function loadConfig(): Promise<Config> {
  const response = await fetch('/api/config').catch(() => null);
  if (!response?.ok) throw new Error(UNREACHABLE);
  return response.json();
}

async function failure(response: Response): Promise<string> {
  const body = await response.json().catch(() => null);
  return typeof body?.detail === 'string' ? body.detail : `Something failed (${response.status}).`;
}

/** Sends one recording and hands over each result as it arrives. */
export async function translateTurn(
  wav: Blob,
  source: string,
  target: string,
  onEvent: (event: TurnEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(`/api/translate?${new URLSearchParams({ source, target })}`, {
    method: 'POST',
    headers: { 'Content-Type': 'audio/wav' },
    body: wav,
    signal,
  }).catch((error) => {
    throw signal?.aborted ? error : new Error(UNREACHABLE);
  });
  if (!response.ok || !response.body) throw new Error(await failure(response));

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let waiting = '';
  let finished = false;
  for (;;) {
    const { done, value } = await reader.read().catch((error) => {
      throw signal?.aborted ? error : new Error('The connection dropped. Try again.');
    });
    waiting += decoder.decode(value, { stream: !done });
    const parts = waiting.split('\n\n');
    waiting = parts.pop() ?? '';
    for (const part of parts) {
      const event: TurnEvent = JSON.parse(part.slice('data: '.length));
      finished ||= event.type === 'speech' || event.type === 'error';
      onEvent(event);
    }
    if (done) break;
  }
  if (!finished) throw new Error('The connection dropped. Try again.');
}
