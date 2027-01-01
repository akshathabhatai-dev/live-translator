import { useCallback, useEffect, useRef, useState } from 'react';
import { type Config, loadConfig, type TurnEvent, translateTurn } from './api';
import { Person, type PersonState } from './Person';
import { type Recording, startRecording } from './recorder';
import { restSpeaker, speakerReady, wakeSpeaker } from './speaker';
import { Timings } from './Timings';

type Side = 0 | 1;
const SIDES: Side[] = [0, 1];
const other = (side: Side): Side => (side === 0 ? 1 : 0);

interface Turn {
  speaker: Side;
  phase: 'starting' | 'recording' | 'working' | 'done';
  transcript?: string;
  translation?: string;
  times: number[];
}

function speechUrl(event: Extract<TurnEvent, { type: 'speech' }>): string {
  const bytes = Uint8Array.from(atob(event.audio), (char) => char.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type: event.mime }));
}

export function App() {
  const [config, setConfig] = useState<Config>();
  const [languages, setLanguages] = useState<[string, string]>(['en', 'hi']);
  const [turn, setTurn] = useState<Turn>();
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');
  const [voice, setVoice] = useState('');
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
    if (!voice) return;
    let current = true;
    speakerReady().then(() => {
      // If the browser blocks sound here, the replay button still works.
      if (current) player.current?.play()?.catch(() => {});
    });
    return () => {
      current = false;
      URL.revokeObjectURL(voice);
    };
  }, [voice]);

  const replay = async () => {
    wakeSpeaker();
    await speakerReady();
    player.current?.play()?.catch(() => {});
  };

  const start = async (speaker: Side) => {
    restSpeaker();
    setError('');
    setVoice('');
    setSeconds(0);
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
    request.current = new AbortController();
    wakeSpeaker();
    let spoken = false;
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
          if (event.type === 'speech') {
            spoken = true;
            setVoice(speechUrl(event));
          }
        },
        request.current.signal,
      );
    } catch (reason) {
      if (!request.current.signal.aborted) setError((reason as Error).message);
    }
    if (!spoken) restSpeaker();
    update(() => ({ phase: 'done' }));
  }, [turn, languages]);

  const isRecording = turn?.phase === 'recording';
  useEffect(() => {
    if (!isRecording) return;
    const timer = setInterval(() => setSeconds((now) => now + 1), 1000);
    return () => clearInterval(timer);
  }, [isRecording]);

  const limit = config?.maxSeconds ?? 30;
  useEffect(() => {
    if (isRecording && seconds >= limit) finish();
  }, [isRecording, seconds, limit, finish]);

  const choose = (side: Side, code: string) => {
    setTurn(undefined);
    setVoice('');
    setLanguages((now) => {
      // Picking the other person's language swaps the two.
      const theirs = now[other(side)] === code ? now[side] : now[other(side)];
      return side === 0 ? [code, theirs] : [theirs, code];
    });
  };

  const busy = turn !== undefined && turn.phase !== 'done';

  const stateOf = (side: Side): PersonState => {
    if (!busy) return 'idle';
    if (turn.speaker !== side) return 'waiting';
    return turn.phase === 'recording' ? 'recording' : 'waiting';
  };

  const notice =
    config && !config.ready
      ? 'Add your OPENROUTER_API_KEY to the .env file, then restart the app.'
      : error;

  return (
    <>
      <header>
        <h1>Live Translator</h1>
        <p>Tap, speak, tap again. The other person reads and hears it in their language.</p>
      </header>
      <main>
        {SIDES.map((side) => (
          <Person
            key={side}
            label={side === 0 ? 'Left speaker' : 'Right speaker'}
            tone={side === 0 ? 'night' : 'sun'}
            languages={config?.languages ?? []}
            language={languages[side]}
            onLanguage={(code) => choose(side, code)}
            state={stateOf(side)}
            disabled={!config?.ready}
            seconds={seconds}
            limit={limit}
            caption={turn && (turn.speaker === side ? turn.transcript : turn.translation)}
            spoke={turn?.speaker === side}
            onTalk={() => (stateOf(side) === 'recording' ? finish() : start(side))}
          />
        ))}
      </main>
      <footer>
        <p className="notice" role="alert">
          {notice}
        </p>
        <Timings times={turn?.times ?? []} working={turn?.phase === 'working'} />
        <button type="button" disabled={!voice} onClick={replay}>
          Play again
        </button>
        {/* biome-ignore lint/a11y/useMediaCaption: the caption is shown in large text above */}
        <audio ref={player} src={voice || undefined} onEnded={restSpeaker} />
      </footer>
    </>
  );
}
