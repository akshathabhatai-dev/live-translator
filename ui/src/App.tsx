import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { type Config, loadConfig, translateTurn } from './api';
import { Person, type PersonState } from './Person';
import { type Recording, startRecording } from './recorder';
import { restSpeaker, speakerReady, wakeSpeaker } from './speaker';
import { BARS, loadSpeech, type Speech } from './speech';
import { Trace } from './Trace';

type Side = 0 | 1;
const SIDES: Side[] = [0, 1];
const other = (side: Side): Side => (side === 0 ? 1 : 0);

/** Below this the server hears nothing either, so the microphone is probably muted. */
const SILENCE = 0.01;
const SILENCE_SECONDS = 2;

interface Turn {
  speaker: Side;
  phase: 'starting' | 'recording' | 'working' | 'done';
  transcript?: string;
  translation?: string;
  times: number[];
}

export function App() {
  const [config, setConfig] = useState<Config>();
  const [languages, setLanguages] = useState<[string, string]>(['en', 'hi']);
  const [turn, setTurn] = useState<Turn>();
  const [levels, setLevels] = useState<number[]>([]);
  const [error, setError] = useState('');
  const [speech, setSpeech] = useState<Speech>();
  const [playing, setPlaying] = useState(false);
  const [played, setPlayed] = useState(0);
  const recording = useRef<Recording>(undefined);
  const request = useRef<AbortController>(undefined);
  const player = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    loadConfig().then(setConfig, (reason: Error) => setError(reason.message));
    return () => {
      recording.current?.cancel();
      request.current?.abort();
      restSpeaker();
    };
  }, []);

  useEffect(() => {
    if (!speech) return;
    let current = true;
    speakerReady().then(() => {
      // If the browser blocks sound here, the replay button still works.
      if (current) player.current?.play()?.catch(() => {});
    });
    return () => {
      current = false;
      URL.revokeObjectURL(speech.url);
    };
  }, [speech]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const follow = () => {
      const audio = player.current;
      if (audio?.duration) setPlayed(audio.currentTime / audio.duration);
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  const clear = () => {
    setError('');
    setSpeech(undefined);
    setPlaying(false);
    setPlayed(0);
    setLevels([]);
  };

  const replay = async () => {
    wakeSpeaker();
    await speakerReady();
    player.current?.play()?.catch(() => {});
  };

  const start = async (speaker: Side) => {
    restSpeaker();
    clear();
    setTurn({ speaker, phase: 'starting', times: [] });
    try {
      recording.current = await startRecording(config?.maxSeconds ?? 30);
      setTurn({ speaker, phase: 'recording', times: [] });
    } catch (reason) {
      setTurn(undefined);
      setError((reason as Error).message);
    }
  };

  const finish = useCallback(async () => {
    const current = recording.current;
    if (!current || !turn) return;
    recording.current = undefined;
    const { speaker } = turn;
    const update = (change: (turn: Turn) => Partial<Turn>) =>
      setTurn((now) => now && { ...now, ...change(now) });
    update(() => ({ phase: 'working' }));
    const abort = new AbortController();
    request.current = abort;
    wakeSpeaker();
    let voice: { audio: string; mime: string } | undefined;
    try {
      const wav = await current.finish();
      await translateTurn(
        wav,
        languages[speaker],
        languages[other(speaker)],
        (event) => {
          if (event.type === 'error') {
            setError(event.message);
            return;
          }
          update((now) => ({
            times: [...now.times, event.ms],
            ...(event.type === 'transcript' && { transcript: event.text }),
            ...(event.type === 'translation' && { translation: event.text }),
          }));
          if (event.type === 'speech') voice = event;
        },
        abort.signal,
      );
      if (voice) setSpeech(await loadSpeech(voice.audio, voice.mime));
    } catch (reason) {
      if (!abort.signal.aborted) setError((reason as Error).message);
    }
    if (!voice) restSpeaker();
    update(() => ({ phase: 'done' }));
  }, [turn, languages]);

  const limit = config?.maxSeconds ?? 30;
  const barMs = (limit * 1000) / BARS;
  const isRecording = turn?.phase === 'recording';
  useEffect(() => {
    if (!isRecording) return;
    const timer = setInterval(() => {
      const level = recording.current?.level() ?? 0;
      setLevels((now) => [...now, level]);
    }, barMs);
    return () => clearInterval(timer);
  }, [isRecording, barMs]);

  useEffect(() => {
    if (isRecording && levels.length >= BARS) finish();
  }, [isRecording, levels, finish]);

  const seconds = Math.floor((levels.length * barMs) / 1000);
  const silent = seconds >= SILENCE_SECONDS && levels.every((level) => level < SILENCE);

  const busy = turn !== undefined && turn.phase !== 'done';

  const choose = (next: [string, string]) => {
    if (busy) return;
    setTurn(undefined);
    clear();
    setLanguages(next);
  };

  const pick = (side: Side, code: string) => {
    // Picking the other person's language swaps the two.
    const theirs = languages[other(side)] === code ? languages[side] : languages[other(side)];
    choose(side === 0 ? [code, theirs] : [theirs, code]);
  };

  const stateOf = (side: Side): PersonState => {
    if (!busy) return 'idle';
    return turn.speaker === side && turn.phase === 'recording' ? 'recording' : 'waiting';
  };

  const hintFor = (side: Side): string | undefined => {
    if (!turn && config?.ready) {
      const name = config.languages.find((item) => item.code === languages[side])?.name;
      return `Ready for ${name}, up to ${limit} seconds.`;
    }
    if (!busy || turn.speaker !== side || turn.phase === 'starting') return;
    if (turn.phase === 'working') return 'Writing down what you said…';
    return silent ? 'No sound yet. Is your microphone muted?' : 'Listening…';
  };

  const notice =
    config && !config.ready
      ? 'Add your OPENROUTER_API_KEY to the .env file, then restart the app.'
      : error;

  return (
    <>
      <header>
        <img src="/icon.svg" alt="" width="36" height="36" />
        <h1>Live Translator</h1>
        <p>Tap, speak, tap again. The other person reads and hears it in their language.</p>
      </header>
      <main>
        {SIDES.map((side) => {
          const spoke = turn?.speaker === side;
          return (
            <Fragment key={side}>
              {side === 1 && (
                <button
                  type="button"
                  className="swap"
                  aria-label="Swap languages"
                  aria-disabled={busy}
                  onClick={() => choose([languages[1], languages[0]])}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4" />
                  </svg>
                </button>
              )}
              <Person
                label={side === 0 ? 'Left speaker' : 'Right speaker'}
                voice={side === 0 ? 'sun' : 'sky'}
                lit={turn !== undefined && spoke === !turn.translation}
                languages={config?.languages ?? []}
                language={languages[side]}
                onLanguage={(code) => pick(side, code)}
                state={stateOf(side)}
                disabled={!config?.ready}
                seconds={seconds}
                limit={limit}
                caption={turn && (spoke ? turn.transcript : turn.translation)}
                hint={hintFor(side)}
                spoke={spoke}
                levels={spoke ? levels : turn ? (speech?.levels ?? []) : []}
                played={spoke ? undefined : played}
                onTalk={() => (stateOf(side) === 'recording' ? finish() : start(side))}
              />
            </Fragment>
          );
        })}
      </main>
      <footer>
        <p className="notice" role="alert">
          {notice}
        </p>
        <Trace
          models={config?.models ?? []}
          times={turn?.times ?? []}
          working={turn?.phase === 'working'}
          from={turn?.speaker === 1 ? 'sky' : 'sun'}
        />
        <button type="button" className="replay" disabled={!speech} onClick={replay}>
          Play again
        </button>
        {/* biome-ignore lint/a11y/useMediaCaption: the caption is shown in large text above */}
        <audio
          ref={player}
          src={speech?.url}
          onPlay={() => setPlaying(true)}
          onEnded={() => {
            setPlaying(false);
            setPlayed(1);
            restSpeaker();
          }}
        />
      </footer>
    </>
  );
}
