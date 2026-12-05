# Clip Studio

A desktop video editor for Windows, with a layout modelled on CapCut. Everything runs on your own PC.

- Import several videos, then split, trim, reorder and delete clips on a timeline, with undo
- Put text, videos and photos on top of your video, then drag them around, resize them and choose when they show
- One-click auto captions from English speech, in 11 styles. Works offline. Drag a caption to move it, double-click to edit it
- Projects save by themselves and are listed on the home page
- Clean up voice: takes out background noise and keeps your voice at an even volume
- Background music with separate volume controls
- Remove imported media cards without deleting original files or timeline clips; undo restores them
- TikTok, YouTube Shorts and Instagram Reels preview overlays (not included in exports)
- Standard speed from 0.25x to 4x, curve presets and five-point custom curves, with audio pitch control and reset
- White Flash, White Fade and Fade to Black transitions between clips, with duration controls and export support
- Camera recording
- 9:16 and 16:9 export, from 720P to 4K, with a choice of codec, bit rate, frame rate and cover

## Download

Get `Clip-Studio-Windows.zip` from the [latest release](../../releases/latest), unzip it and open `Clip Studio.exe`.

## Run it from the code

You need [Node.js](https://nodejs.org).

```
npm install
npm start
```

## Good to know

- Projects point to your original videos, so don't delete those. If you move one, the app asks you where it went.
- Speed processing requires FFmpeg and FFprobe. Install FFmpeg with `winget install Gyan.FFmpeg`, or make both executables available on PATH. Restart the app after installing.
- Select a timeline clip, open the right-hand **Speed** tab, adjust the controls and click **Apply speed**. Processing creates a copy in the app's recordings folder; keep that folder to reopen saved speed edits. Curve ramps are approximated in 32 segments.
- Open **Transitions** in the top-left toolbar, choose a cut and click an effect. Split a single video first to create a cut. These transitions do not change the timeline duration.

## Files

| File | What it does |
| --- | --- |
| `main.cjs` | Opens the window |
| `dist/app.js` | The editor |
| `dist/home.js` | The home page with your projects |
| `dist/layers.js` | Text, videos and photos on top of the main video |
| `src/export.js` | Renders the finished video. `npm run build` bundles it into `dist/export.js` |
| `preload.cjs` | Lets the editor save files to your PC |
| `dist/voice.js` and `src/denoise.js` | Clean up voice. `npm run build` bundles the noise remover into `dist/` |
| `src/transcribe.js` | Speech recognition. `npm run build` bundles it into `dist/` |
| `qa-app.cjs` | Tests the real app with real videos |

Speech recognition uses [Transformers.js](https://github.com/huggingface/transformers.js) and OpenAI's [Whisper](https://github.com/openai/whisper) model, [converted by onnx-community](https://huggingface.co/onnx-community/whisper-base.en_timestamped).

Clean up voice uses [RNNoise](https://github.com/xiph/rnnoise) (BSD), built for the web by [Shiguredo](https://github.com/shiguredo/rnnoise-wasm) (Apache-2.0).

Exporting uses [Mediabunny](https://github.com/Vanilagy/mediabunny) (MPL-2.0). The TikTok caption style uses the public-domain Metropolis font.
