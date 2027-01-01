import { useId } from 'react';
import type { Language } from './api';

export type PersonState = 'idle' | 'recording' | 'waiting';

interface Props {
  label: string;
  tone: 'night' | 'sun';
  languages: Language[];
  language: string;
  onLanguage: (code: string) => void;
  state: PersonState;
  disabled: boolean;
  seconds: number;
  limit: number;
  caption?: string;
  spoke: boolean;
  onTalk: () => void;
}

export function Person(props: Props) {
  const { label, languages, language, state, seconds, caption } = props;
  const id = useId();
  const name = languages.find((item) => item.code === language)?.name ?? '';
  const clock = `0:${String(seconds).padStart(2, '0')}`;

  return (
    <section className={`person ${props.tone}`} aria-label={label}>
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
      <p
        className={props.spoke ? 'caption spoken' : 'caption'}
        lang={language}
        aria-live="polite"
        data-long={(caption?.length ?? 0) > 90 || undefined}
      >
        {caption}
      </p>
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
