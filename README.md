# Open Reader

Open Reader is a Windows-first text-to-speech app for personal reading sessions. Instead of relying on the browser's speech API directly, it synthesizes a real WAV file with installed Windows voices and then plays that audio back through a normal media element.

That architecture makes pause, resume, restart, playback scrubbing, and progress tracking much more reliable in embedded browsers and desktop webviews.

## Features

- Local Windows voice backend using `System.Speech`
- Real audio playback with dependable pause, resume, and seek controls
- Start-position slider to regenerate audio from a later point in the text
- Playback-speed and volume controls
- Ranked local voice picker with quick picks
- Sample reading presets for testing the app quickly

## Run locally

Install dependencies once:

```bash
npm install
```

Run the full app, including the frontend and local voice backend:

```bash
npm run dev:app
```

Then open [http://127.0.0.1:4173](http://127.0.0.1:4173).

## Available scripts

- `npm run dev`: frontend only
- `npm run server`: local Windows voice backend only
- `npm run dev:app`: frontend + backend together
- `npm run build`: production frontend build
- `npm run preview`: preview the built frontend

## Requirements

- Windows with installed `System.Speech` voices
- Node.js 24 or newer recommended
- PowerShell available on the machine

## How it works

1. The React UI sends text and the selected voice name to the local Node backend.
2. The backend calls `backend/tts.ps1`.
3. PowerShell uses `System.Speech.Synthesis.SpeechSynthesizer` to create a WAV file.
4. The frontend loads that WAV into an audio element and controls playback there.

## Project structure

- `src/App.tsx`: UI, audio playback state, and synthesis requests
- `src/lib/speech.ts`: presets, voice ranking, word-boundary logic, and formatting helpers
- `backend/server.mjs`: local HTTP API for voices and synthesis
- `backend/tts.ps1`: PowerShell bridge to the Windows speech engine

## Open-source notes

This version is Windows-first. If you want to make the project cross-platform later, the clean next step is to keep the same frontend and add more synthesis providers behind the backend API.

## License

[MIT](./LICENSE)
