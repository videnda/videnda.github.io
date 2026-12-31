# Handoff

Last updated: 31 December 2026.

## State

**Step 1 (feasibility) is complete and passed.** All of it was tried by the owner in Firefox on the PC and on Android.

- **Playback:** works on both devices, including full screen, 90% and end detection.
- **Shorts and live rules:** about 3,000 real videos checked. No normal video was hidden, and every hidden Short was also on YouTube's own list. Under 1% of Shorts slipped through, each exactly one second over the limit.
- **Google sign-in:** works in Personal mode on both devices, including from the phone's home-screen icon.

Next: step 2, the library without sync.

## Rules for working on this project

- Never put keys, tokens, account names, private repository names, subscriptions or viewing data in this public repository. Use placeholders.
- Ask the owner before pushing, publishing, or deleting files. Move unneeded files to `archive/`.
- Explain in plain language, stop after each step so the owner can try it, and keep this file and `README.md` current.

## Next steps

1. Done: the test page is published from branch `main` at `https://videnda.github.io`. If publishing ever stays "queued" for more than a few minutes, set the branch to None and then back to `main` in the repository settings, under Pages. That started a new job when restarting the old one did not.
2. Done: the Google Cloud project was created **through Google's Personal mode page** (`https://console.cloud.google.com/auth/overview/personal`), which creates the project and the sign-in client together. An existing project of another kind cannot be converted. The API key belongs to the same project and is restricted to the YouTube Data API v3 and to `videnda.github.io` and `videnda.github.io/*`.
3. Done: the Shorts and live rules were checked on real channels.
4. Done, **1b:** Google sign-in returns the subscription list, also from the home-screen icon.
5. **2:** library without sync: Takeout import, feeds, Unsorted, quick sorting, feed view, search, player, watched, saved, export and restore.
6. **3:** sync between devices, with automated tests of the merging.
7. **4:** "Check for new subscriptions" button.
8. **5:** finish: installation, error messages, privacy page with a link to YouTube's terms, documentation.

## Decisions

| Decision | Reason |
| --- | --- |
| Name: Videnda | Latin for "things to be seen" |
| Its own GitHub organization and address | Sites that share an address can read each other's browser storage, including keys |
| Plain web files, no framework or compiling | Fewest parts that can go out of date |
| Firefox on both PC and Android | Owner's choice. The app must still work in any modern browser |
| Player stays open when a video ends, with `rel=0` | Owner's choice. Related videos then come only from the same channel |
| Follows the device's light or dark setting; dense on PC, airy on phone | Owner's choice |
| Marked as watched at 90%, or by a button that can undo it | Proposed default |
| API key sent in a header, not in the web address | Keeps it out of logs and history |
| Client ID entered on each device, not written in the code | It is not a secret, but it would link the public code to the owner's Google project |
| Sign-in code loads before the tap | Browsers block sign-in windows that do not open directly on a tap |
| Shorts one second over the limit stay visible | Owner's choice. YouTube's lengths can be off by a second, but a stray Short is better than a hidden normal video |
| Music exception in the Shorts rule | YouTube kept 1 to 3 minute vertical videos from music channels as normal until 8 December 2025. The API does not identify those channels, so the Music category is used as a sign. A music channel using another category could still be misjudged |
| Hidden YouTube lists (`UUSH`, `UULF`) used only to check the rule in the test | Undocumented, so the app must not rely on them |

### Design for later steps

- **Features in version 1:** a channel can be in several feeds, and in "Unsorted" if in none. Browse older uploads, save for later, mark or hide watched. Search covers loaded items, plus a link to the same search on YouTube. Shorts and live each have a switch per feed.
- **Left out on purpose:** comments, likes, view counts, recommendations, autoplay, background play, downloads, ad blocking, servers, paid services, unofficial ways to fetch video.
- **Sync:** one indented JSON file in a separate **private** repository, written by the app with a token limited to that repository. Read the file, merge, write with its current `sha`, and retry on a 409 conflict. Never write in parallel or overwrite it with an empty or unreadable copy.
- **Merging:** each channel–feed pair, each feed setting, each saved mark and each watched mark has its own "last changed" time, and the newest wins. Deletions are marked, not removed. One time per channel would lose a change when two devices add the same channel to different feeds offline.
- **YouTube data** (titles, thumbnails, durations) stays in browser storage and is refreshed or deleted within 30 days. It never goes into the sync file. Channel names may be stored there only if they come from the owner's Takeout file; channels added through sign-in are stored by ID only.
- **Keys and tokens** stay in browser storage, never in the sync file or the export.
- **Sign-in:** Google's token model, which needs no server and one click each time. Personal mode allows only the account that created the project and cannot be changed later. Do not set up another sign-in mode in the project first.
- **Independence:** YouTube, sign-in and GitHub must each be able to fail alone, with a plain message.

## Open questions

None for now.
