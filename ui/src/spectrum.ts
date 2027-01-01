export interface Sound {
  samples: Float32Array;
  rate: number;
}

const RATE = 16_000;
const SIZE = 1024;
export const LOWEST = 80;
export const HIGHEST = RATE / 2;

/** In-place radix-2 FFT. */
function transform(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j] as number, re[i] as number];
      [im[i], im[j]] = [im[j] as number, im[i] as number];
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    for (let k = 0; k < half; k++) {
      const angle = (-2 * Math.PI * k) / size;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      for (let a = k; a < n; a += size) {
        const b = a + half;
        const reB = re[b] as number;
        const imB = im[b] as number;
        const r = reB * cos - imB * sin;
        const i = reB * sin + imB * cos;
        re[b] = (re[a] as number) - r;
        im[b] = (im[a] as number) - i;
        re[a] = (re[a] as number) + r;
        im[a] = (im[a] as number) + i;
      }
    }
  }
}

/** How strong each pitch is, from 0 to 1, low to high. Bands widen with pitch, as hearing does. */
export function spectrum({ samples, rate }: Sound, bands: number): number[] {
  const step = rate / RATE;
  const start = Math.max(0, samples.length - SIZE * step);
  const re = new Float64Array(SIZE);
  const im = new Float64Array(SIZE);
  for (let i = 0; i < SIZE; i++) {
    const from = Math.floor(start + i * step);
    const to = Math.max(from + 1, Math.floor(start + (i + 1) * step));
    let sum = 0;
    for (let j = from; j < to; j++) sum += samples[j] ?? 0;
    const fade = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (SIZE - 1));
    re[i] = (sum / (to - from)) * fade;
  }
  transform(re, im);

  const binOf = (band: number) => (LOWEST * (HIGHEST / LOWEST) ** (band / bands) * SIZE) / RATE;
  return Array.from({ length: bands }, (_, band) => {
    const from = Math.floor(binOf(band));
    const to = Math.max(from + 1, Math.floor(binOf(band + 1)));
    let peak = 0;
    for (let bin = from; bin < to; bin++) {
      peak = Math.max(peak, Math.hypot(re[bin] ?? 0, im[bin] ?? 0));
    }
    // A full-scale tone is 0 dB. Show the 60 dB below -10 dB.
    const decibels = 20 * Math.log10(peak / (SIZE / 4) + 1e-9);
    return Math.min(1, Math.max(0, (decibels + 70) / 60));
  });
}
