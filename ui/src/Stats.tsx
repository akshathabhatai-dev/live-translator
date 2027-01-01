import { dollars, seconds } from './format';

export interface Session {
  turns: number;
  ms: number;
  cost: number;
}

/** Totals since the page was opened. */
export function Stats({ turns, ms, cost }: Session) {
  return (
    <dl className="stats">
      <div>
        <dt>Turns</dt>
        <dd>{turns}</dd>
      </div>
      <div>
        <dt>Average latency</dt>
        <dd>{turns ? seconds(ms / turns) : '–'}</dd>
      </div>
      <div>
        <dt>Cost</dt>
        <dd>{dollars(cost)}</dd>
      </div>
    </dl>
  );
}
