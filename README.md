# Live Translator

Two people, two languages, one screen. Tap, speak, tap again: the other person reads and hears it in their language.

Built with FastAPI, React and [OpenRouter](https://openrouter.ai), in Docker.

## Start

1. Copy `.env.example` to `.env` and add your OpenRouter key.
2. Run `docker compose up -d --build --wait web`.
3. Open <http://localhost:4210> and allow the microphone.

After changing `.env`, run step 2 again.

## How it works

| Step | Default model |
|---|---|
| Hear: speech to text | `microsoft/mai-transcribe-2.5` |
| Translate | `anthropic/claude-sonnet-5.6` |
| Speak: text to speech | `google/gemini-3.8-flash-lite-tts` |

Each result is shown as soon as it is ready, and the dashboard shows the time, size, tokens and cost that each step reported. Change the models in `.env`.

Languages: English, Hindi, Kannada, Tamil, Telugu, Spanish, French and Japanese.

## Privacy and cost

- Recordings and text go to OpenRouter and its model providers. This app does not store or log them.
- Each turn makes three paid calls. `TURNS_PER_MINUTE` limits them.
- It has no login, so keep it on your own computer.
