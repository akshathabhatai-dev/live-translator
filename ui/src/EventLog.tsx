import type { ReactNode } from 'react';

export interface Entry {
  id: number;
  time: string;
  text: string;
}

const SHOWN = 4;

/** What just happened, newest first. It never shows what was said. */
export function EventLog({ entries, children }: { entries: Entry[]; children: ReactNode }) {
  return (
    <section className="tile log">
      <div className="heading">
        <h2>Events</h2>
        {children}
      </div>
      {entries.length ? (
        <ol>
          {entries.slice(0, SHOWN).map((entry) => (
            <li key={entry.id}>
              <time>{entry.time}</time> {entry.text}
            </li>
          ))}
        </ol>
      ) : (
        <p>Nothing yet. Each step of a turn is listed here.</p>
      )}
    </section>
  );
}
