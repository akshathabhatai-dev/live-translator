import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { type Config, loadConfig, translateTurn } from './api';
import { type Entry, EventLog } from './EventLog';
import { clock, seconds as inSeconds, kilobytes } from './format';
import { Person, type PersonState } from './Person';
import { type Measures, Pipeline } from './Pipeline';
import { type Recording, startRecording } from './recorder';
import { Spectrogram } from './Spectrogram';
import { type Session, Stats } from './Stats';
import { restSpeaker, speakerReady, wakeSpeaker } from './speaker';
import { BARS, loadSpeech, type Speech } from './speech';
import { SAMPLE_RATE } from './wav';

type Side = 0 | 1;
const SIDES: Side[] = [0, 1];
const other = (side: Side): Side => (side === 0 ? 1 : 0);

/** Below this the server hears nothing either, so the microphone is probably muted. */
const SILENCE = 0.01;
const SILENCE_SECONDS = 2;

interface Turn extends Measures {
  id: number;
  speaker: Side;
  phase: 'starting' | 'recording' | 'working' | 'done';
  transcript?: string;
  translation?: string;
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
  const [entries, setEntries] = useState<Entry[]>([]);
  const [session, setSession] = useState<Session>({ turns: 0, ms: 0, cost: 0 });
  const turnCount = useRef(0);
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

  const log = useCallback((text: string) => {
    setEntries((now) => [
      { id: (now[0]?.id ?? 0) + 1, time: clock(new Date()), text },
      ...now.slice(0, 19),
    ]);
  }, []);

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
    turnCount.current += 1;
    const fresh = { id: turnCount.current, speaker, times: [], costs: [] };
    setTurn({ ...fresh, phase: 'starting' });
    try {
      recording.current = await startRecording(config?.maxSeconds ?? 30);
      setTurn({ ...fresh, phase: 'recording' });
      log('Recording started');
    } catch (reason) {
      setTurn(undefined);
      setError((reason as Error).message);
    }
  };

  const finish = useCallback(async () => {
    const current = recording.current;
    if (!current || !turn) return;
    recording.current = undefined;
    const { id, speaker } = turn;
    const update = (change: (turn: Turn) => Partial<Turn>) =>
      // The cost of a turn can arrive after the next one has begun.
      setTurn((now) => (now?.id === id ? { ...now, ...change(now) } : now));
    update(() => ({ phase: 'working' }));
    const abort = new AbortController();
    request.current = abort;
    wakeSpeaker();
    let voice = false;
    let latency = 0;
    const pay = (cost: number | null) => {
      update((now) => ({ costs: [...now.costs, cost] }));
      setSession((now) => ({ ...now, cost: now.cost + (cost ?? 0) }));
    };
    try {
      const wav = await current.finish();
      const recordedMs = ((wav.size - 44) / 2 / SAMPLE_RATE) * 1000;
      update(() => ({ recordedMs, sentBytes: wav.size }));
      log(`Sent ${inSeconds(recordedMs)} of audio, ${kilobytes(wav.size)}`);
      await translateTurn(
        wav,
        languages[speaker],
        languages[other(speaker)],
        (event) => {
          if (event.type === 'error') {
            setError(event.message);
            log('Turn failed');
            return;
          }
          if (event.type === 'cost') {
            pay(event.cost);
            return;
          }
          const took = inSeconds(event.ms);
          update((now) => ({ times: [...now.times, event.ms] }));
          latency += event.ms;
          if (event.type === 'transcript') {
            const characters = [...event.text].length;
            update(() => ({ transcript: event.text, characters }));
            pay(event.cost);
            log(`Heard ${characters} characters in ${took}`);
          } else if (event.type === 'translation') {
            const { text, tokensIn, tokensOut } = event;
            update(() => ({ translation: text, tokensIn, tokensOut }));
            pay(event.cost);
            log(`Translated in ${took}`);
          } else {
            voice = true;
            log(`Voice ready in ${took}`);
            setSession((now) => ({ ...now, turns: now.turns + 1, ms: now.ms + latency }));
            // Done here: only the cost is still to come.
            update(() => ({ phase: 'done' }));
            loadSpeech(event.audio, event.mime).then((loaded) => {
              if (turnCount.current !== id) return;
              setSpeech(loaded);
              update(() => ({
                voiceMs: (loaded.samples.length / SAMPLE_RATE) * 1000,
                voiceBytes: loaded.bytes,
              }));
            });
          }
        },
        abort.signal,
      );
    } catch (reason) {
      // Once the voice has arrived, a lost connection only loses the cost.
      if (!abort.signal.aborted && !voice) {
        setError((reason as Error).message);
        log('Turn failed');
      }
    }
    if (!voice) restSpeaker();
    update(() => ({ phase: 'done' }));
  }, [turn, languages, log]);

  const listen = useCallback(() => {
    if (recording.current) return recording.current.sound();
    const now = player.current?.currentTime ?? 0;
    const end = Math.floor(now * SAMPLE_RATE);
    return speech && { samples: speech.samples.subarray(0, end), rate: SAMPLE_RATE };
  }, [speech]);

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

  const activeStage = () => {
    if (playing) return 4;
    if (turn?.phase === 'recording') return 0;
    return turn?.phase === 'working' ? turn.times.length + 1 : undefined;
  };
  const from = turn?.speaker === 1 ? 'sky' : 'sun';
  const to = from === 'sun' ? 'sky' : 'sun';

  const choose = (next: [string, string]) => {
    if (busy) return;
    turnCount.current += 1; // Drops a voice that is still loading.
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
      return `Tap, speak ${name}, then tap again.`;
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
        <Stats {...session} />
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
        <Pipeline
          models={config?.models ?? []}
          measures={turn ?? { times: [], costs: [] }}
          active={activeStage()}
          from={from}
        />
        <Spectrogram
          listen={listen}
          running={isRecording || playing}
          voice={isRecording ? from : to}
          turn={turn?.id ?? 0}
        />
        <EventLog entries={entries}>
          <button type="button" disabled={!speech} onClick={replay}>
            Play again
          </button>
        </EventLog>
        {/* biome-ignore lint/a11y/useMediaCaption: the caption is shown in large text above */}
        <audio
          ref={player}
          src={speech?.url}
          onPlay={() => {
            setPlaying(true);
            log('Playing the translation');
          }}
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
