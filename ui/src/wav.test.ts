// @vitest-environment node
// jsdom has its own Blob, which Response cannot read.
import { expect, test } from 'vitest';
import { encodeWav, toMono } from './wav';

test('writes a 16 kHz mono 16-bit header and clamps loud samples', async () => {
  const blob = encodeWav(Float32Array.from([0, 1, -1, 2]));
  const view = new DataView(await new Response(blob).arrayBuffer());
  expect(blob.type).toBe('audio/wav');
  expect(view.byteLength).toBe(52);
  expect(view.getUint16(22, true)).toBe(1);
  expect(view.getUint32(24, true)).toBe(16000);
  expect(view.getUint16(34, true)).toBe(16);
  expect(view.getUint32(40, true)).toBe(8);
  expect([0, 1, 2, 3].map((i) => view.getInt16(44 + i * 2, true))).toEqual([
    0, 32767, -32767, 32767,
  ]);
});

test('averages channels and trims to the limit', () => {
  const left = new Float32Array(40_000).fill(1);
  const right = new Float32Array(40_000).fill(0);
  const mono = toMono([left, right], 2);
  expect(mono).toHaveLength(32_000);
  expect(mono[0]).toBe(0.5);
});
