/** The one format the server accepts: 16 kHz, mono, 16-bit. */
export const SAMPLE_RATE = 16_000;

export function encodeWav(samples: Float32Array): Blob {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i));
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, i) => {
    const level = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + i * 2, Math.round(level * 32767), true);
  });
  return new Blob([view.buffer], { type: 'audio/wav' });
}

/** Averages the channels and trims to the longest turn allowed. */
export function toMono(channels: Float32Array[], maxSeconds: number): Float32Array {
  const length = Math.min(channels[0]?.length ?? 0, maxSeconds * SAMPLE_RATE);
  return Float32Array.from(
    { length },
    (_, i) => channels.reduce((sum, channel) => sum + (channel[i] ?? 0), 0) / channels.length,
  );
}
