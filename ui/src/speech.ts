import { SAMPLE_RATE } from './wav';

/** How many bars a waveform has. While recording, each covers 1/150 of the longest turn. */
export const BARS = 150;

export interface Speech {
  url: string;
  levels: number[];
}

export function peaks(samples: Float32Array, bars: number): number[] {
  const size = samples.length / bars;
  return Array.from({ length: bars }, (_, i) =>
    samples
      .subarray(Math.floor(i * size), Math.ceil((i + 1) * size))
      .reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0),
  );
}

/** Turns the server's reply into something to play and something to draw. */
export async function loadSpeech(audio: string, mime: string): Promise<Speech> {
  const bytes = Uint8Array.from(atob(audio), (char) => char.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  try {
    const context = new OfflineAudioContext(1, 1, SAMPLE_RATE);
    const decoded = await context.decodeAudioData(bytes.buffer);
    return { url, levels: peaks(decoded.getChannelData(0), BARS) };
  } catch {
    // The drawing is a bonus: the voice can still play without it.
    return { url, levels: [] };
  }
}
