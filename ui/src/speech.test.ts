import { expect, test } from 'vitest';
import { peaks } from './speech';

test('each bar is the loudest sound in its slice, whatever its sign', () => {
  const samples = Float32Array.from([0, 0.1, -0.9, 0.2, 0, 0]);
  expect(peaks(samples, 3).map((level) => Math.round(level * 10) / 10)).toEqual([0.1, 0.9, 0]);
});

test('a clip shorter than the number of bars still fills them', () => {
  expect(peaks(Float32Array.from([0.5, 0.5]), 4)).toEqual([0.5, 0.5, 0.5, 0.5]);
});

test('an empty clip draws nothing', () => {
  expect(peaks(new Float32Array(0), 3)).toEqual([0, 0, 0]);
});
