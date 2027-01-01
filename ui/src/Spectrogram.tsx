import { useEffect, useRef } from 'react';
import { type Sound, spectrum } from './spectrum';

const COLUMNS = 360;
const BANDS = 48;
const COLUMN_MS = 33;

interface Props {
  /** Gives the sound of this moment, or nothing when it is quiet. */
  listen: () => Sound | undefined;
  running: boolean;
  /** Which voice is heard, for its colour. */
  voice: 'sun' | 'sky';
  /** A new turn starts on a clean sheet. */
  turn: number;
}

/**
 * Pitch over time. It draws from left to right and then starts again, like an oscilloscope,
 * so nothing on the page scrolls by itself.
 */
export function Spectrogram({ listen, running, voice, turn }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const column = useRef(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: each new turn clears the picture
  useEffect(() => {
    column.current = 0;
    canvas.current?.getContext('2d')?.clearRect(0, 0, COLUMNS, BANDS);
  }, [turn]);

  useEffect(() => {
    const brush = canvas.current?.getContext('2d');
    if (!running || !brush || !canvas.current) return;
    brush.fillStyle = getComputedStyle(canvas.current).getPropertyValue(`--${voice}`);
    const timer = setInterval(() => {
      const sound = listen();
      if (!sound) return;
      const x = column.current;
      brush.clearRect(x, 0, 6, BANDS);
      spectrum(sound, BANDS).forEach((strength, band) => {
        brush.globalAlpha = strength;
        brush.fillRect(x, BANDS - 1 - band, 1, 1);
      });
      column.current = (x + 1) % COLUMNS;
    }, COLUMN_MS);
    return () => clearInterval(timer);
  }, [running, voice, listen]);

  return (
    <section className="tile spectrogram">
      <div className="heading">
        <h2>Spectrum</h2>
      </div>
      <div className="plot" aria-hidden="true">
        <span>8 kHz</span>
        <span>800 Hz</span>
        <span>80 Hz</span>
        <canvas ref={canvas} width={COLUMNS} height={BANDS} />
      </div>
    </section>
  );
}
