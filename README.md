# Spectanda

*Latin: "things to be watched".*

A calm personal library of the YouTube channels you already subscribe to, sorted into feeds you define. You pick what to watch from a list, newest first. Nothing is chosen for you: no recommendations, comments, view counts or autoplay of the next video.

**Current state: step 1a, a feasibility test.** The library itself is not built yet. See `HANDOFF.md`.

## What the test page does

1. **Playback.** Plays a video with YouTube's own player and ticks off what works: loading, playing, full screen, reaching 90%, reaching the end.
2. **API key.** Saves your YouTube API key in this browser only. It is sent only to Google.
3. **Shorts and live rules.** Checks the newest uploads of the channels you enter and lists every video the app would hide, so that you can confirm none is a normal video.

## How videos are sorted

| Video | Result |
| --- | --- |
| Live now, or not started yet | Hidden by default |
| Square or vertical, up to 3 minutes | Short, hidden by default |
| The same, published before 15 October 2024 | Short only up to 1 minute |
| "Music" category, 1 to 3 minutes, published before 8 December 2025 | Shown, because YouTube kept such videos from music channels as normal videos |
| Any fact missing (shape, length, date) | Shown |
| Everything else, including finished live recordings | Shown |

Dates and limits come from [YouTube's help page](https://support.google.com/youtube/answer/15424877).

## Privacy

There is no server. The key and the test results stay in your browser. Playing a video or loading a thumbnail contacts YouTube, as on YouTube itself.

## Files

| File | Role |
| --- | --- |
| `index.html`, `css/style.css`, `js/feasibility.js` | The test page. Later steps replace it. |
| `js/rules.js` | Decides what is a Short, a live stream or a normal video |
| `js/youtube.js` | Everything that depends on YouTube |
| `tests/` | Automated tests. Run them with `node --test tests/*.mjs` |

The site is plain files, with nothing to compile. To try it on a computer, run `python3 -m http.server` in this folder and open `http://localhost:8000`.
