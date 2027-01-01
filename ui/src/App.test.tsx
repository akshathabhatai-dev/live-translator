import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from './App';
import { type Config, loadConfig, type TurnEvent, translateTurn } from './api';
import { startRecording } from './recorder';
import { restSpeaker, speakerReady, wakeSpeaker } from './speaker';
import { loadSpeech } from './speech';

vi.mock('./api');
vi.mock('./recorder');
vi.mock('./speaker');
vi.mock('./Spectrogram', () => ({ Spectrogram: () => null }));
vi.mock('./speech', async (original) => ({ ...(await original()), loadSpeech: vi.fn() }));

const config: Config = {
  ready: true,
  maxSeconds: 30,
  models: ['a/listen-1', 'b/translate-2', 'c/speak-3'],
  languages: [
    { code: 'en', name: 'English', native: 'English' },
    { code: 'hi', name: 'Hindi', native: 'हिन्दी' },
    { code: 'fr', name: 'French', native: 'Français' },
  ],
};
const wav = new Blob(['x']);
const finish = vi.fn();
const level = vi.fn();

function answer(...events: TurnEvent[]) {
  vi.mocked(translateTurn).mockImplementation(async (_wav, _from, _to, onEvent) => {
    for (const event of events) onEvent(event);
  });
}

beforeEach(() => {
  finish.mockResolvedValue(wav);
  level.mockReturnValue(0.5);
  vi.mocked(loadSpeech).mockResolvedValue({
    url: 'blob:voice',
    levels: [0.2, 0.8],
    samples: new Float32Array(32_000),
    bytes: 96_044,
  });
  vi.mocked(loadConfig).mockResolvedValue(config);
  vi.mocked(speakerReady).mockResolvedValue();
  vi.mocked(startRecording).mockResolvedValue({ finish, level, sound: vi.fn(), cancel: vi.fn() });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const button = (name: RegExp) => screen.findByRole<HTMLButtonElement>('button', { name });

test('a turn shows both captions, the times, and plays the voice', async () => {
  answer(
    { type: 'transcript', text: 'Good morning', ms: 640, cost: 0.0001 },
    { type: 'translation', text: 'सुप्रभात', ms: 410, cost: 0.0005, tokensIn: 170, tokensOut: 9 },
    { type: 'speech', audio: 'UklGRg==', mime: 'audio/wav', ms: 900 },
  );
  render(<App />);
  await userEvent.click(await button(/Speak English/));
  const theirs = await button(/Speak Hindi/);
  expect(theirs.getAttribute('aria-disabled')).toBe('true');
  await userEvent.click(theirs);
  expect(startRecording).toHaveBeenCalledOnce();
  await userEvent.click(await button(/Tap to finish/));

  expect((await screen.findByText('सुप्रभात')).lang).toBe('hi');
  expect(screen.getByText('Good morning').lang).toBe('en');
  expect(screen.getByText('0.6 s')).toBeTruthy();
  expect(screen.getByText('translate-2')).toBeTruthy();
  // 0.64 + 0.41 + 0.9 seconds
  expect(screen.getByText('Latency').parentElement?.textContent).toBe('Latency1.9 s');
  expect(screen.getByText('12 characters')).toBeTruthy();
  expect(screen.getByText('170 → 9 tokens')).toBeTruthy();
  expect(await screen.findByText('96 kB received')).toBeTruthy();
  expect(screen.getByText('of speech').previousSibling?.textContent).toBe('2.0 s');
  expect(HTMLMediaElement.prototype.play).toHaveBeenCalledOnce();
  expect(vi.mocked(translateTurn).mock.lastCall?.slice(0, 3)).toEqual([wav, 'en', 'hi']);
  expect((await button(/Play again/)).disabled).toBe(false);
});

test('the voice and its replay both wait for the speaker to wake', async () => {
  let wake = () => {};
  vi.mocked(speakerReady).mockImplementation(
    () =>
      new Promise((resolve) => {
        wake = resolve;
      }),
  );
  answer({ type: 'speech', audio: 'UklGRg==', mime: 'audio/wav', ms: 1 });
  const play = vi.mocked(HTMLMediaElement.prototype.play);
  render(<App />);
  await userEvent.click(await button(/Speak English/));
  expect(wakeSpeaker).not.toHaveBeenCalled();
  await userEvent.click(await button(/Tap to finish/));
  const again = await button(/Play again/);
  await vi.waitFor(() => expect(again.disabled).toBe(false));
  expect(wakeSpeaker).toHaveBeenCalledOnce();
  expect(play).not.toHaveBeenCalled();
  await act(async () => wake());
  expect(play).toHaveBeenCalledOnce();

  await userEvent.click(again);
  expect(wakeSpeaker).toHaveBeenCalledTimes(2);
  expect(play).toHaveBeenCalledOnce();
  await act(async () => wake());
  expect(play).toHaveBeenCalledTimes(2);
});

test('the speaker rests when there is nothing to say', async () => {
  answer({ type: 'error', message: 'stop' });
  render(<App />);
  await userEvent.click(await button(/Speak English/));
  vi.mocked(restSpeaker).mockClear();
  await userEvent.click(await button(/Tap to finish/));
  await vi.waitFor(() => expect(restSpeaker).toHaveBeenCalled());
});

const stat = (name: string) => screen.getByText(name).nextSibling?.textContent;

test('a cost that arrives after the next turn began still counts, and only there', async () => {
  const sends: ((event: TurnEvent) => void)[] = [];
  vi.mocked(translateTurn).mockImplementation((_wav, _from, _to, onEvent) => {
    sends.push(onEvent);
    return new Promise(() => {});
  });
  render(<App />);
  await userEvent.click(await button(/Speak English/));
  await userEvent.click(await button(/Tap to finish/));
  await vi.waitFor(() => expect(sends).toHaveLength(1));
  await act(async () => {
    sends[0]?.({ type: 'transcript', text: 'Hi', ms: 1000, cost: 0.0001 });
    sends[0]?.({ type: 'speech', audio: '', mime: 'audio/wav', ms: 2000 });
  });
  expect([stat('Turns'), stat('Average latency'), stat('Cost')]).toEqual(['1', '3.0 s', '$0.0001']);

  // The voice is here, so the next turn can start without waiting for the cost.
  await userEvent.click(await button(/Speak Hindi/));
  await act(async () => sends[0]?.({ type: 'cost', cost: 0.002 }));
  expect(stat('Cost')).toBe('$0.0021');
  expect(screen.queryByText('$0.0020')).toBeNull();
});

test('the event log never shows what was said', async () => {
  answer(
    { type: 'transcript', text: 'My secret', ms: 640, cost: null },
    { type: 'error', message: 'The voice failed.' },
  );
  render(<App />);
  await userEvent.click(await button(/Speak English/));
  await userEvent.click(await button(/Tap to finish/));
  await screen.findByText(/Turn failed/);
  const log = screen.getByText('Events').closest('section')?.textContent;
  expect(log).toContain('Heard 9 characters in 0.6 s');
  expect(log).not.toContain('secret');
  expect([stat('Turns'), stat('Average latency')]).toEqual(['0', '–']);
});

test('the right speaker translates the other way', async () => {
  answer({ type: 'error', message: 'stop' });
  render(<App />);
  await userEvent.click(await button(/Speak Hindi/));
  await userEvent.click(await button(/Tap to finish/));
  expect(vi.mocked(translateTurn).mock.lastCall?.slice(1, 3)).toEqual(['hi', 'en']);
});

test('captions stay when only the voice fails, and another turn is possible', async () => {
  answer(
    { type: 'transcript', text: 'Hello', ms: 1, cost: 0.0001 },
    { type: 'translation', text: 'नमस्ते', ms: 1, cost: 0.0005, tokensIn: 170, tokensOut: 9 },
    { type: 'error', message: 'The voice failed.' },
  );
  render(<App />);
  await userEvent.click(await button(/Speak English/));
  await userEvent.click(await button(/Tap to finish/));
  expect((await screen.findByRole('alert')).textContent).toBe('The voice failed.');
  expect(screen.getByText('नमस्ते')).toBeTruthy();
  expect((await button(/Speak English/)).disabled).toBe(false);
});

test('picking the other language swaps the two', async () => {
  render(<App />);
  await button(/Speak English/);
  const left = screen.getByLabelText<HTMLSelectElement>('Left speaker', { selector: 'select' });
  const right = screen.getByLabelText<HTMLSelectElement>('Right speaker', { selector: 'select' });
  await userEvent.selectOptions(left, 'hi');
  expect([left.value, right.value]).toEqual(['hi', 'en']);
  await userEvent.selectOptions(right, 'fr');
  expect([left.value, right.value]).toEqual(['hi', 'fr']);
});

test('the swap button switches the languages, but not during a turn', async () => {
  render(<App />);
  await button(/Speak English/);
  const swap = await button(/Swap languages/);
  const left = screen.getByLabelText<HTMLSelectElement>('Left speaker', { selector: 'select' });
  await userEvent.click(swap);
  expect(left.value).toBe('hi');
  await userEvent.click(await button(/Speak Hindi/));
  await userEvent.click(swap);
  expect(left.value).toBe('hi');
});

test('the colour moves from the speaker to the listener with the words', async () => {
  let send: (event: TurnEvent) => void = () => {};
  vi.mocked(translateTurn).mockImplementation((_wav, _from, _to, onEvent) => {
    send = onEvent;
    return new Promise(() => {});
  });
  render(<App />);
  const lit = () =>
    screen
      .getAllByRole('region', { name: /speaker/ })
      .map((panel) => panel.classList.contains('lit'));
  await userEvent.click(await button(/Speak English/));
  expect(lit()).toEqual([true, false]);
  await userEvent.click(await button(/Tap to finish/));
  act(() => send({ type: 'transcript', text: 'Hi', ms: 1, cost: 0.0001 }));
  expect(lit()).toEqual([true, false]);
  act(() =>
    send({ type: 'translation', text: 'नमस्ते', ms: 1, cost: 0.0005, tokensIn: 170, tokensOut: 9 }),
  );
  expect(lit()).toEqual([false, true]);
});

test.each([
  [0, 'No sound yet. Is your microphone muted?'],
  [0.2, 'Listening…'],
])('a microphone level of %s shows "%s"', async (sound, hint) => {
  level.mockReturnValue(sound);
  vi.useFakeTimers();
  render(<App />);
  await act(() => vi.advanceTimersByTimeAsync(0));
  fireEvent.click(screen.getByRole('button', { name: /Speak English/ }));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByText('Listening…')).toBeTruthy();
  await act(() => vi.advanceTimersByTimeAsync(2_200));
  expect(screen.getByText(hint)).toBeTruthy();
});

test('a blocked microphone is explained', async () => {
  vi.mocked(startRecording).mockRejectedValue(new Error('The microphone is blocked.'));
  render(<App />);
  await userEvent.click(await button(/Speak English/));
  expect((await screen.findByRole('alert')).textContent).toBe('The microphone is blocked.');
  expect((await button(/Speak English/)).disabled).toBe(false);
});

test('without a key the buttons are off and the fix is shown', async () => {
  vi.mocked(loadConfig).mockResolvedValue({ ...config, ready: false });
  render(<App />);
  expect((await button(/Speak English/)).disabled).toBe(true);
  expect(screen.getByRole('alert').textContent).toContain('OPENROUTER_API_KEY');
});

test('recording stops by itself at the limit', async () => {
  answer({ type: 'error', message: 'stop' });
  vi.useFakeTimers();
  render(<App />);
  await act(() => vi.advanceTimersByTimeAsync(0));
  fireEvent.click(screen.getByRole('button', { name: /Speak English/ }));
  // Lets recording begin, so the timer starts before time moves on.
  await act(() => vi.advanceTimersByTimeAsync(0));
  await act(() => vi.advanceTimersByTimeAsync(29_000));
  expect(finish).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(1_000));
  expect(finish).toHaveBeenCalledOnce();
});
