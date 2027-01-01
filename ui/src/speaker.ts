/**
 * Keeps the speaker awake so it doesn't swallow the first word.
 *
 * Idle speakers, above all monitors on HDMI and Bluetooth ones, take a moment to start, and
 * the voice often begins at once. A tone too low and quiet to hear wakes them beforehand.
 */
export const WAKE_MS = 1000;

let context: AudioContext | undefined;
let tone: OscillatorNode | undefined;
let awakeAt = 0;

/** Call from a click, or the browser may refuse to make sound. */
export function wakeSpeaker(): void {
  if (tone) return;
  context ??= new AudioContext();
  context.resume().catch(() => {});
  tone = new OscillatorNode(context, { frequency: 30 });
  tone.connect(new GainNode(context, { gain: 0.0005 })).connect(context.destination);
  tone.start();
  awakeAt = performance.now() + WAKE_MS;
}

/** Resolves once the speaker has had time to start. */
export function speakerReady(): Promise<void> {
  const wait = Math.max(0, awakeAt - performance.now());
  return new Promise((resolve) => setTimeout(resolve, wait));
}

export function restSpeaker(): void {
  tone?.stop();
  tone = undefined;
  context?.suspend().catch(() => {});
}
