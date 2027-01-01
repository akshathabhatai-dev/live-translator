const STEPS = ['Hear', 'Translate', 'Speak'];

interface Props {
  times: number[];
  working: boolean;
}

/** Shows which step is running and how long each one took. */
export function Timings({ times, working }: Props) {
  return (
    <ol className="timings">
      {STEPS.map((step, i) => {
        const ms = times[i];
        const active = working && i === times.length;
        return (
          <li key={step} className={active ? 'active' : undefined}>
            {step} <b>{ms === undefined ? (active ? '…' : '–') : `${(ms / 1000).toFixed(1)} s`}</b>
          </li>
        );
      })}
    </ol>
  );
}
