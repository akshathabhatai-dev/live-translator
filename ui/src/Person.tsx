import { useId } from 'react';
import type { Language } from './api';
import { Waveform } from './Waveform';

export type PersonState = 'idle' | 'recording' | 'waiting';

interface Props {
  label: string;
  voice: 'sun' | 'sky';
  /** True while the words are with this person, which fills the panel with colour. */
  lit: boolean;
  languages: Language[];
  language: string;
  onLanguage: (code: string) => void;
  state: PersonState;
  disabled: boolean;
  seconds: number;
  limit: number;
  caption?: string;
  hint?: string;
  spoke: boolean;
  levels: number[];
  played?: number;
  onTalk: () => void;
}

export function Person(props: Props) {
  const { label, languages, language, state, caption } = props;
  const id = useId();
  const name = languages.find((item) => item.code === language)?.name ?? '';
  const clock = `0:${String(props.seconds).padStart(2, '0')}`;

  return (
    <section className={`person ${props.voice}${props.lit ? ' lit' : ''}`} aria-label={label}>
      <div className="language">
        <label htmlFor={id}>{label}</label>
        <select
          id={id}
          value={languages.length ? language : ''}
          disabled={!languages.length || state !== 'idle'}
          onChange={(event) => props.onLanguage(event.target.value)}
        >
          {languages.map((item) => (
            <option key={item.code} value={item.code}>
              {item.native === item.name ? item.name : `${item.native} (${item.name})`}
            </option>
          ))}
        </select>
      </div>
      <div className="words">
        <p
          className={props.spoke ? 'caption spoken' : 'caption'}
          lang={language}
          aria-live="polite"
          data-long={(caption?.length ?? 0) > 90 || undefined}
        >
          {caption}
        </p>
        {!caption && props.hint && <p className="hint">{props.hint}</p>}
      </div>
      <Waveform levels={props.levels} played={props.played} />
      <button
        type="button"
        className={state === 'recording' ? 'talk recording' : 'talk'}
        disabled={props.disabled}
        // Not "disabled" while waiting: that would drop keyboard focus mid-turn.
        aria-disabled={state === 'waiting'}
        onClick={state === 'waiting' ? undefined : props.onTalk}
      >
        {state === 'recording' ? (
          <>
            Tap to finish{' '}
            <span aria-hidden="true">
              {clock} / 0:{props.limit}
            </span>
          </>
        ) : (
          `Speak ${name}`
        )}
      </button>
    </section>
  );
}
