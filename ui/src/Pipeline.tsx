import { dollars, kilobytes, seconds } from './format';

/** Everything measured about a turn. A missing value has not happened yet. */
export interface Measures {
  /** Milliseconds spent hearing, translating and speaking, in that order. */
  times: number[];
  /** US dollars for the same three steps. */
  costs: (number | null)[];
  recordedMs?: number;
  sentBytes?: number;
  characters?: number;
  tokensIn?: number | null;
  tokensOut?: number | null;
  voiceMs?: number;
  voiceBytes?: number;
}

interface Props {
  models: string[];
  measures: Measures;
  /** The stage at work, from 0 (microphone) to 4 (speaker). */
  active?: number;
  /** The speaker's voice. The input side takes its colour and the output side the other. */
  from: 'sun' | 'sky';
}

interface Stage {
  name: string;
  about: string;
  value?: string;
  detail?: string;
  cost?: number | null;
}

export function Pipeline({ models, measures: m, active, from }: Props) {
  const spent = m.times.reduce((sum, ms) => sum + ms, 0);
  const model = (i: number) => models[i]?.split('/').pop() ?? '';
  const time = (i: number) => (m.times[i] === undefined ? undefined : seconds(m.times[i]));

  const stages: Stage[] = [
    {
      name: 'Microphone',
      about: '16 kHz mono WAV',
      value: m.recordedMs === undefined ? undefined : seconds(m.recordedMs),
      detail: m.sentBytes === undefined ? undefined : `${kilobytes(m.sentBytes)} sent`,
    },
    {
      name: 'Hear',
      about: model(0),
      value: time(0),
      detail: m.characters === undefined ? undefined : `${m.characters} characters`,
      cost: m.costs[0],
    },
    {
      name: 'Translate',
      about: model(1),
      value: time(1),
      detail: m.tokensIn && m.tokensOut ? `${m.tokensIn} → ${m.tokensOut} tokens` : undefined,
      cost: m.costs[1],
    },
    {
      name: 'Speak',
      about: model(2),
      value: time(2),
      detail: m.voiceBytes === undefined ? undefined : `${kilobytes(m.voiceBytes)} received`,
      cost: m.costs[2],
    },
    {
      name: 'Speaker',
      about: 'Voice output',
      value: m.voiceMs === undefined ? undefined : seconds(m.voiceMs),
      detail: m.voiceMs === undefined ? undefined : 'of speech',
    },
  ];

  return (
    <section className={`pipeline from-${from}`} aria-label="Pipeline">
      <ol>
        {stages.map((stage, i) => {
          const working = active === i;
          const state = working ? 'active' : stage.value ? 'done' : '';
          return (
            <li key={stage.name} className={`stage ${state}`}>
              <p className="name">
                <b>{stage.name}</b>
                {typeof stage.cost === 'number' && <span>{dollars(stage.cost)}</span>}
              </p>
              <p className="about">{stage.about}</p>
              <p className="value">{stage.value ?? (working ? 'Running' : '–')}</p>
              <p className="detail">{stage.detail}</p>
            </li>
          );
        })}
      </ol>
      <div className="latency">
        <span>Latency</span>
        <svg aria-hidden="true">
          <rect className="rail" width="100%" height="100%" rx="3" />
          {m.times.map((ms, i) => {
            const before = m.times.slice(0, i).reduce((sum, earlier) => sum + earlier, 0);
            // Until the turn is complete, leave room for what is still to come.
            const scale = m.times.length === 3 ? spent : Math.max(5000, spent * 1.5);
            return (
              <rect
                // biome-ignore lint/suspicious/noArrayIndexKey: the steps never change order
                key={i}
                className={`step-${i}`}
                x={`${(before / scale) * 100}%`}
                width={`${(ms / scale) * 100}%`}
                height="100%"
              />
            );
          })}
        </svg>
        <b>{spent ? seconds(spent) : '–'}</b>
      </div>
    </section>
  );
}
