import { expect, test } from 'vitest';
import { HIGHEST, LOWEST, spectrum } from './spectrum';

const BANDS = 48;
const tone = (pitch: number, rate: number, level = 0.5) => ({
  rate,
  samples: Float32Array.from(
    { length: 8192 },
    (_, i) => level * Math.sin((2 * Math.PI * pitch * i) / rate),
  ),
});
const loudest = (bands: number[]) => bands.indexOf(Math.max(...bands));
const bandOf = (pitch: number) =>
  Math.floor((BANDS * Math.log(pitch / LOWEST)) / Math.log(HIGHEST / LOWEST));

test.each([
  [1000, 16_000],
  [3000, 16_000],
  [1000, 48_000],
  [3000, 44_100],
])('a %i Hz tone recorded at %i Hz peaks in the right band', (pitch, rate) => {
  const found = loudest(spectrum(tone(pitch, rate), BANDS));
  expect(Math.abs(found - bandOf(pitch))).toBeLessThanOrEqual(1);
});

test('silence is empty, and short or missing sound is safe', () => {
  const none = new Array(BANDS).fill(0);
  expect(spectrum({ samples: new Float32Array(8192), rate: 48_000 }, BANDS)).toEqual(none);
  expect(spectrum({ samples: new Float32Array(0), rate: 16_000 }, BANDS)).toEqual(none);
});

test('louder sound is stronger', () => {
  const quiet = Math.max(...spectrum(tone(1000, 16_000, 0.01), BANDS));
  const loud = Math.max(...spectrum(tone(1000, 16_000, 0.3), BANDS));
  expect(loud).toBeGreaterThan(quiet);
  expect(quiet).toBeGreaterThan(0);
});
