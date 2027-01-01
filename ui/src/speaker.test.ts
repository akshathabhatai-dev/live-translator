import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { restSpeaker, speakerReady, WAKE_MS, wakeSpeaker } from './speaker';

const start = vi.fn();
const stop = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  const node = { connect: (next: unknown) => next };
  vi.stubGlobal(
    'AudioContext',
    class {
      resume = async () => {};
      suspend = async () => {};
    },
  );
  vi.stubGlobal(
    'OscillatorNode',
    class {
      connect = node.connect;
      start = start;
      stop = stop;
    },
  );
  vi.stubGlobal(
    'GainNode',
    class {
      connect = node.connect;
    },
  );
});

afterEach(() => {
  restSpeaker();
  vi.useRealTimers();
});

async function readyAfter(ms: number) {
  const ready = vi.fn();
  speakerReady().then(ready);
  await vi.advanceTimersByTimeAsync(ms);
  return ready.mock.calls.length === 1;
}

test('the voice waits until the speaker has had time to start', async () => {
  wakeSpeaker();
  expect(await readyAfter(WAKE_MS - 1)).toBe(false);
});

test('a speaker that is already awake adds no delay', async () => {
  wakeSpeaker();
  await vi.advanceTimersByTimeAsync(WAKE_MS);
  wakeSpeaker();
  expect(start).toHaveBeenCalledOnce();
  expect(await readyAfter(0)).toBe(true);
});

test('after resting, the speaker is woken again', async () => {
  wakeSpeaker();
  await vi.advanceTimersByTimeAsync(WAKE_MS);
  restSpeaker();
  expect(stop).toHaveBeenCalledOnce();
  wakeSpeaker();
  expect(start).toHaveBeenCalledTimes(2);
  expect(await readyAfter(WAKE_MS - 1)).toBe(false);
});
