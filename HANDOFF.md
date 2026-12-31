# Handoff

Last updated: 31 December 2026.

## State

- **Step 1 (feasibility):** complete. Playback, the Shorts and live rules (about 3,000 real videos, no normal video hidden) and Google sign-in all work in Firefox on the PC and on Android, including from the home-screen icon.
- **Step 2 (library on one device):** built and tested automatically with a pretend YouTube, at PC and phone sizes. The owner tried it with real data and confirmed that it works.
- **Step 3 (sync):** built and tested automatically with a pretend GitHub, including two devices, conflicts and failures. **Not** yet tried with a real repository and token.

## Rules for working on this project

- Never put keys, tokens, account names, private repository names, subscriptions or viewing data in this public repository. Use placeholders.
- Ask the owner before pushing, publishing, or deleting files. Move unneeded files to `archive/`.
- Explain in plain language, stop after each step so the owner can try it, and keep this file and `README.md` current.

## Next steps

1. The owner creates a private repository and a token on each device, and tries the sync.
2. **User interface:** the owner wants to improve it after the sync. Ask what bothers them first.
3. **Step 5, finish:** installation, error messages, privacy page, final checks. (Step 4, importing new subscriptions, was moved into step 2.)

Practical notes:

- The Google project was created through Google's Personal mode page (`https://console.cloud.google.com/auth/overview/personal`). An existing project of another kind cannot be converted. The API key is restricted to the YouTube Data API v3 and to `videnda.github.io` and `videnda.github.io/*`.
- If publishing stays "queued" for more than a few minutes, set the branch to None and then back to `main` in the repository settings, under Pages.

## Decisions

| Decision | Reason |
| --- | --- |
| Keep a low profile | Owner's choice. The site asks search engines not to list it, and nothing personal goes into the repository |
| Google sign-in is the main import; Takeout is only a backup route | One tap instead of an export. Names from sign-in may not be kept beyond 30 days, so backup and sync files hold channel IDs without names |
| Opens on "All"; watched videos are dimmed, with a switch to hide them | Owner's choice |
| Reminder after 4 months without checking subscriptions | Google may delete a sign-in client unused for 6 months, and it can be restored for 30 days |
| A list stops where one channel's older uploads are not loaded | Otherwise a busy channel would silently seem to have posted nothing |
| No fixed bar on the video screen on a phone | YouTube's rules: nothing may cover the player |
| One token per device | Each can be removed alone if a device is lost, and no token has to be copied between devices |
| Sync refuses public repositories and the older, broader kind of token | The file shows what the owner watches |
| Client ID shared through the private sync file, but left out of backups | A new device needs only the API key and a GitHub token |
| Client ID never in the code | Google's rules forbid client credentials in public repositories |
| Name: Videnda | Latin for "things to be seen" |
| Its own GitHub organization and address | Sites that share an address can read each other's browser storage, including keys |
| Plain web files, no framework or compiling | Fewest parts that can go out of date |
| Firefox on both PC and Android | Owner's choice. The app must still work in any modern browser |
| Player stays open when a video ends, with `rel=0` | Owner's choice. Related videos then come only from the same channel |
| Follows the device's light or dark setting; dense on PC, airy on phone | Owner's choice |
| Marked as watched at 90%, or by a button that can undo it | Proposed default |
| API key sent in a header, not in the web address | Keeps it out of logs and history |
| Sign-in code loads before the tap | Browsers block sign-in windows that do not open directly on a tap |
| Shorts one second over the limit stay visible | Owner's choice. YouTube's lengths can be off by a second, but a stray Short is better than a hidden normal video |
| Music exception in the Shorts rule | YouTube kept 1 to 3 minute vertical videos from music channels as normal until 8 December 2025. The API does not identify those channels, so the Music category is used as a sign. A music channel using another category could still be misjudged |
| Hidden YouTube lists (`UUSH`, `UULF`) used only to check the rule in the test | Undocumented, so the app must not rely on them |

### Design for later steps

- **Features in version 1:** a channel can be in several feeds, and in "Unsorted" if in none. Browse older uploads, save for later, mark or hide watched. Search covers loaded items, plus a link to the same search on YouTube. Shorts and live each have a switch per feed.
- **Left out on purpose:** comments, likes, view counts, recommendations, autoplay, background play, downloads, ad blocking, servers, paid services, unofficial ways to fetch video.
- **Sync (built):** one readable JSON file in a separate **private** repository, written by the app with a token limited to that repository. Read the file, merge, write with its current `sha`, and retry on a 409 conflict. Never write in parallel. Never overwrite a file that could not be read. The app warns at 700 KB, because simple reading stops at 1 MB: that is roughly 9,000 watched marks.
- **Merging (built):** each channel–feed pair, each feed setting, each saved mark and each watched mark has its own "last changed" time, and the newest wins. Deletions are marked, not removed. One time per channel would lose a change when two devices add the same channel to different feeds offline.
- **YouTube data** (titles, thumbnails, durations) stays in browser storage and is refreshed or deleted within 30 days. It never goes into the sync file. Channel names may be stored there only if they come from the owner's Takeout file; channels added through sign-in are stored by ID only.
- **The API key and tokens** stay in browser storage, never in the sync file or the export.
- **Sign-in (built):** Google's token model, which needs no server and one click each time. Personal mode allows only the account that created the project and cannot be changed later. Do not set up another sign-in mode in the project first.
- **Independence:** YouTube, sign-in and GitHub must each be able to fail alone, with a plain message.

## Open questions

None for now.
