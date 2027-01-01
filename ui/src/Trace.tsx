const STEPS = ['Hear', 'Translate', 'Speak'];
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

interface Props {
  models: string[];
  times: number[];
  working: boolean;
  /** The speaker's voice. Hearing takes its colour, and speaking takes the other one. */
  from: 'sun' | 'sky';
}

/** The turn as a timeline: which model ran, when it started and how long it took. */
export function Trace({ models, times, working, from }: Props) {
  const spent = times.reduce((sum, ms) => sum + ms, 0);
  // Leaves room for the step still running.
  const scale = working ? Math.max(5000, spent * 1.5) : Math.max(1, spent);
  const percent = (ms: number) => `${((ms / scale) * 100).toFixed(2)}%`;

  return (
    <section className={`trace from-${from}`} aria-label="Timing of each step">
      <ol>
        {STEPS.map((step, i) => {
          const ms = times[i];
          const active = working && i === times.length;
          const before = times.slice(0, i).reduce((sum, time) => sum + time, 0);
          return (
            <li key={step} className={active ? 'active' : undefined}>
              <b>{step}</b>
              <span className="model">{models[i]?.split('/').pop()}</span>
              <svg className="track" aria-hidden="true">
                <rect className="rail" width="100%" height="100%" rx="3" />
                {(ms !== undefined || active) && (
                  <rect
                    className="bar"
                    x={percent(before)}
                    width={percent(ms ?? scale - spent)}
                    height="100%"
                    rx="3"
                  />
                )}
              </svg>
              <span className="time">
                {ms === undefined ? (active ? 'running' : '–') : seconds(ms)}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="total">
        <span>Total</span>
        <b>{spent ? seconds(spent) : '–'}</b>
      </p>
    </section>
  );
}
