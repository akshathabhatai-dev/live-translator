import { BARS } from './speech';

interface Props {
  levels: number[];
  /** How much has been played, from 0 to 1. Bars after it are dimmed. */
  played?: number;
}

const HEIGHT = 48;

function bars(levels: number[], from: number): string {
  return levels
    .map((level, i) => {
      // The square root lifts quiet speech, which would otherwise look flat.
      const half = Math.max(1, Math.sqrt(Math.min(1, level)) * (HEIGHT / 2 - 2));
      const x = (from + i) * 4 + 2;
      return `M${x} ${(HEIGHT / 2 - half).toFixed(1)}V${(HEIGHT / 2 + half).toFixed(1)}`;
    })
    .join('');
}

/** A picture of real sound. It repeats what the captions say, so it is hidden from readers. */
export function Waveform({ levels, played = 1 }: Props) {
  const split = Math.round(levels.length * played);
  return (
    <svg
      className="waveform"
      viewBox={`0 0 ${BARS * 4} ${HEIGHT}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path className="rail" d={`M0 ${HEIGHT / 2}H${BARS * 4}`} />
      <path className="later" d={bars(levels.slice(split), split)} />
      <path className="sound" d={bars(levels.slice(0, split), 0)} />
    </svg>
  );
}
