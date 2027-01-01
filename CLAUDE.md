# Live Translator

Two people share one screen, each speaking their own language; each turn is captioned and spoken in the other language. Made as a demo for LinkedIn and YouTube videos. Local use only.

Stack: Python 3.13 (FastAPI), React 19 with Vite and TypeScript, OpenRouter for all AI calls. No database.

## Map
- `api/app/main.py`: routes, security headers, and the turn (speech to text, translate, text to speech)
- `api/app/openrouter.py`: the three OpenRouter calls and their error messages
- `api/app/audio.py`: checks on a recording before any paid call
- `api/app/config.py`: settings from `.env`, and the list of languages
- `ui/src/App.tsx`: the state of a turn; `recorder.ts` and `wav.ts` turn the microphone into WAV
- `ui/src/Pipeline.tsx`, `Spectrogram.tsx`, `EventLog.tsx`, `Stats.tsx`, `Waveform.tsx`: the dashboard. Show measured values only, never estimates
- `e2e/`: browser tests, run against a fake OpenRouter

## Commands (Docker only)
See the `run-and-test` skill. App: <http://localhost:4210>

## Conventions
- One image serves both the API and the built page. There is no hot reload: rebuild after a change.
- `/api/translate` streams server-sent events: `transcript`, `translation`, `speech`, then `cost` some seconds later, or `error`. The turn is over at `speech`.
- Error messages are written for the user and shown as they are. Never put speech or API replies in logs.
- Colour follows the words: the panel that has them is `lit`. Left is `sun`, right is `sky`, everywhere on the page.
- Add a language in `config.py` only. The page reads the list from `/api/config`.

## Watch out
- The browser converts every recording to 16 kHz mono WAV, and the server accepts nothing else.
- Browsers allow the microphone only on `localhost` or HTTPS, so the e2e service shares `web-fake`'s network.
- The translation model always reasons. `TRANSLATE_EFFORT=minimal` keeps it fast.
- Speakers swallow the first word if they are asleep. `speaker.ts` wakes them before the voice plays, so start sound through it.
- Check translations for meaning after changing `TRANSLATE_MODEL` or the prompt: models mix up "me" and "you", especially into Indian languages.
- There is no login. Before putting this online, add one, plus a spending limit per user.
