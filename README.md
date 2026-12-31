# Videnda

A calm personal library of YouTube channels, sorted into your own feeds, newest first. No recommendations, comments, view counts or autoplay.

It runs entirely in the browser. There is no server, and this repository contains no personal data.

## Using it

1. **Settings:** add a YouTube API key. Add a Google client ID too if you want to import subscriptions with one tap.
2. **Channels:** tap "Check for new subscriptions". New channels go to "Unsorted". You can also import `subscriptions.csv` from Google Takeout, or add a channel by its address or @handle.
3. **Sort:** create feeds, select several channels (hold Shift to select a range), choose a feed, then "Add to feed". A channel can be in several feeds.
4. **Watch:** open "All" or a feed. Each has its own switches for Shorts and live streams, which are hidden by default. A video is marked as watched at 90%, or with its button, which also undoes it.
5. **Backup:** Settings, then "Export". "Add a backup" combines it with what you have. "Go back to a backup" undoes later changes.

Good to know:

- A channel checked in the last 30 minutes is not checked again unless you press "Refresh".
- A list stops at the point where a channel's older videos are not loaded yet. "Show more" continues.
- Search covers what is already loaded on this device, with a link to the same search on YouTube.

## Sync between devices

Optional. Feeds, saved videos, watched marks and the Google client ID are shared through one file, `videnda.json`, in a **private** GitHub repository of your own.

1. Create a private repository for it, separate from this one.
2. On each device, create a [fine-grained token](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens) limited to that repository, with "Contents: Read and write" and nothing else.
3. In Settings, under "Sync", enter the repository and the token.

- Videnda syncs when it opens, when you come back to it, about 15 seconds after a change, and when you leave it. "Sync now" does it at once.
- Changes made on two devices are combined. If both changed the same thing, the most recent change wins.
- If GitHub cannot be reached, everything else keeps working, and changes are sent later. A "!" next to "Settings" means that sync needs attention.
- GitHub keeps every earlier version of the file, under "History". To go back, download an old version and use "Go back to a backup".
- A public repository is refused.

## What is hidden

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

Keys, feeds, saved and watched videos stay in this browser and, with sync on, the last three also go to your private repository. The API key and the GitHub token are never part of the sync file or a backup, and YouTube titles are never written there. Video details from YouTube are kept for at most 30 days. Loading a list, a picture or a video contacts YouTube, and opening "Channels" loads Google's sign-in code if a client ID is set. Sign-in can only read the list of subscriptions, and the access it gives is never stored.

## Files

| File | Role |
| --- | --- |
| `js/app.js` | Starts the app and chooses the screen |
| `js/view-*.js` | The screens: lists, one video, channels, settings |
| `js/library.js` | The owner's data, and how two copies are combined |
| `js/catalogue.js` | Which YouTube data is loaded, renewed and deleted |
| `js/sync.js` | When and how devices are kept the same |
| `js/github.js` | Everything that depends on GitHub |
| `js/youtube.js` | Everything that depends on YouTube |
| `js/signin.js` | Google sign-in, separate so that the rest works without it |
| `js/rules.js` | What is a Short, a live stream or a normal video |
| `js/storage.js`, `js/dom.js` | Storage in the browser, and small page-building helpers |
| `tests/` | Automated tests: `node --test tests/*.mjs` |
| `archive/` | Files no longer used, such as the first test page |

The site is plain files, with nothing to compile. To try it on a computer, run `python3 -m http.server` in this folder and open `http://localhost:8000`.
