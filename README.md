# Clip Studio

A desktop video editor for Windows, with a layout modelled on CapCut. Everything runs on your own PC.

- Import several videos, then split, trim, reorder and delete clips on a timeline, with undo
- Auto captions from English speech, in 10 styles. Drag a caption to move it, double-click to edit it
- Background music with separate volume controls
- Camera recording
- 9:16 and 16:9 export to MP4

## Run it

You need [Node.js](https://nodejs.org).

```
npm install
npm start
```

## Good to know

- Exporting takes as long as the video lasts. Don't minimise the app while it exports.
- Projects aren't saved when you close the app, so export first.
- Auto captions download a speech model the first time you use them.

## Files

| File | What it does |
| --- | --- |
| `main.cjs` | Opens the window |
| `dist/app.js` | The editor |
| `dist/mp4.js` | Turns recordings into standard MP4 files |
| `src/transcribe.js` | Speech recognition. `npm run build` bundles it into `dist/` |
| `qa-app.cjs` | Tests the real app with real videos |

Speech recognition uses [Transformers.js](https://github.com/huggingface/transformers.js) (Apache 2.0).
