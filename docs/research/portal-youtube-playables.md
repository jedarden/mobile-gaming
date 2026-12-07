# Portal research: YouTube Playables

Research date: 2026-12-06. All facts below come from developers.google.com/youtube/gaming/playables
(fetched as the docs' own `.md.txt` source renderings, English versions, which the docs
declare authoritative), unless marked **unverified**. The "Implications for our stack"
section is our own analysis and is labelled as such.

Terms: the requirements use **MUST / MUST NOT** for absolute rules (failing one blocks
publishing), **SHOULD** for recommendations that can improve visibility, **MAY** for
optional items, and **EXPECT** for likely future requirements.

## Sources

All accessed 2026-12-06.

- https://developers.google.com/youtube/gaming/playables (landing page; "early access" notice)
- https://developers.google.com/youtube/gaming/playables/reference/getting_started
- https://developers.google.com/youtube/gaming/playables/reference/sdk (full `ytgame` API reference)
- https://developers.google.com/youtube/gaming/playables/reference/monetization
- https://developers.google.com/youtube/gaming/playables/reference/test_suite_guide
- https://developers.google.com/youtube/gaming/playables/test_suite (the SDK Test Suite web
  app itself; only the page shell was fetched, so its individual checks were not enumerated)
- https://developers.google.com/youtube/gaming/playables/developer_portal
- https://developers.google.com/youtube/gaming/playables/certification/requirements
- https://developers.google.com/youtube/gaming/playables/certification/requirements_integration
- https://developers.google.com/youtube/gaming/playables/certification/requirements_stability
- https://developers.google.com/youtube/gaming/playables/certification/requirements_design
- https://developers.google.com/youtube/gaming/playables/certification/requirements_privacydata
- https://developers.google.com/youtube/gaming/playables/certification/requirements_monetization
- https://developers.google.com/youtube/gaming/playables/certification/requirements_trustsafety
- https://developers.google.com/youtube/gaming/playables/certification/requirements_i18n_l10n
- https://developers.google.com/youtube/gaming/playables/certification/requirements_accessibility
- https://developers.google.com/youtube/gaming/playables/support/faq
- https://developers.google.com/youtube/gaming/playables/support/certification_faq
- https://developers.google.com/youtube/gaming/playables/support/contact
- https://developers.google.com/youtube/gaming/playables/samples/bundle_analyzer
- https://developers.google.com/youtube/gaming/playables/samples/phaser (Phaser 3 + Vite template,
  repository https://github.com/google/web-game-samples/tree/main/phaser; the repository was not fetched)

## Access: is an application or invite required?

**Yes.**

- **Developer access**: the landing page says "Developer access for Playables is in an
  early access stage." To be considered, you fill out the **Playables interest form** (a
  Google Form linked from the landing and contact pages).
- **Publishing portal**: "the Playables Developer Portal is in **Private Preview** ...
  Participation is by invitation only and may require additional agreements."
- **Portal prerequisites**: channel manager permission on a YouTube channel "that has been
  onboarded to YouTube Playables".
- **Release**: the certification overview says to "contact your Partner Manager".
- **Community**: there is an official Playables Discord (linked from the docs).

## Publishing flow (Developer Portal)

1. **Details**:
   - Upload the bundle as a **ZIP** and select its entry point.
   - Enter metadata: title, description, genre, publisher and developer.
   - Upload thumbnails in each required aspect ratio.
   - Set the language and any translations.
   - Choose ad settings and optional accessibility tags.
2. **Test**:
   - You get a preview link (and QR code) on YouTube and a link that opens the build in
     the **Playables Test Suite**.
   - Work through the integration checklist.
   - Test on desktop web, mobile web, YouTube for Android and YouTube for iOS.
   - The dev and staging links must not be shared outside certification testing (Trust &
     Safety 3).
3. **Age rating**: an **IARC rating is required** before review. You can import an existing
   one or complete the questionnaire.
4. **Review & publish**: outcomes are "Ready to publish", "Ready to publish, changes
   recommended" (for example, ads turned off after a failed monetization review), or
   "Changes needed".

**Limits**:
- At most **10 games in review** per channel at once.
- At most **200 games per channel**.
- **Every** update, including metadata-only or thumbnail-only changes, goes through review.

**Review scope**: API and technical restrictions, trust and safety, privacy, the creator's
YouTube history and past Playables performance.

## SDK (`ytgame`)

### Loading and environment

- **Loading**: add `<script src="https://www.youtube.com/game_api/v1"></script>` in
  `index.html` **before any game code**. This is validated during publishing.
- **Global**: `ytgame` is global and **MUST NOT** be overridden.
- **Local behavior**: the SDK "runs as a no-op when your game is served locally". Use the
  Test Suite to verify the integration.
- **Environment check**: use
  `typeof ytgame !== "undefined" && ytgame.IN_PLAYABLES_ENV`. The docs' own example forks
  saving between `ytgame.game.saveData` and `localStorage` on this check.
- **Other members**: `ytgame.SDK_VERSION`.
- **Errors**: `ytgame.SdkError` has an `errorType` of `API_UNAVAILABLE`, `INVALID_PARAMS`,
  `SIZE_LIMIT_EXCEEDED` or `UNKNOWN`.
- **TypeScript types**: https://www.youtube.com/playablesportal/static/youtube_ytgame_web_deploy_mpm_files/index.d.ts

### Required calls and ordering

- **`ytgame.game.firstFrameReady()`**:
  - **MUST** be called. "Otherwise, the game is not shown to users."
  - Call it once the game is rendering a loading or splash screen that tells the user
    loading is underway.
  - **MUST be called before `gameReady()`.**
- **`ytgame.game.gameReady()`**:
  - **MUST** be called, and only when the game is interactable (for example the main menu
    or a ready-to-play state).
  - **MUST NOT** be called while splash or loading screens or other non-interactable
    elements are still showing.
  - YouTube keeps its loading spinner up until this call.
  - The initial bundle size is measured up to this call.
- **`ytgame.system.isAudioEnabled()`**: returns a boolean. SHOULD be used to set the initial
  audio state.
- **`ytgame.system.onAudioEnabledChange(cb(isAudioEnabled))`**: MUST be used to update the
  audio state. Returns an unsubscribe function.
- **`ytgame.system.onPause(cb)` / `onResume(cb)`**:
  - The game MUST pause **all execution** on pause (game loop, music, interactions,
    network calls, rendering) and resume only on `onResume`.
  - `onPause` fires for every kind of pause, including when the user exits. There is "a
    short window to save any state before it is evicted", and resume is not guaranteed.
  - The game SHOULD save on pause.
- **`ytgame.game.loadData(): Promise<string>`**: the game **MUST await `loadData` before
  calling `saveData`**. A `saveData` call made before `loadData` has succeeded is rejected.
- **`ytgame.game.saveData(data: string): Promise<void>`**:
  - The string must be well-formed UTF-16 and **at most 3 MiB**. Use
    `String.isWellFormed()` to check.
  - It MUST be called when the user makes material progress (for example a level change).
    Games intentionally designed to restart every session are exempt.

### Optional calls

- **`ytgame.engagement.sendScore({ value })`**: `value` is an integer no larger than
  `Number.MAX_SAFE_INTEGER`. Pick one score dimension and keep it consistent. If you use
  it, the best score sent MUST match the best score in the save.
- **`ytgame.engagement.openYTContent({ id, contentType })`**: `contentType` is `VIDEO` or
  `PLAYABLE`. This is the sanctioned way to point at other YouTube content.
- **`ytgame.system.getLanguage(): Promise<string>`**: returns a BCP-47 tag. This is the
  only allowed locale source; do not store the result in the cloud save.
- **`ytgame.health.logError()` / `logWarning()`**: best-effort and rate-limited.
- **`ytgame.ads.requestInterstitialAd(): Promise<void>`**: makes no guarantee an ad was
  shown. Do not use it for rewards.
- **`ytgame.ads.requestRewardedAd(rewardId: string): Promise<boolean>`**:
  - Resolves `true` if the reward was earned.
  - `rewardId` is a stable, unique ID per reward type (a readable string or a UUID) and must
    contain **no user data**.

## Size, performance and file limits (Stability & performance)

- **Initial bundle size**: **MUST be < 30 MiB**, and **SHOULD be < 15 MiB**.
  - Measured as the bytes downloaded from the start of page load until `gameReady()`.
  - Measured **after HTTP compression**: YouTube applies compression after ingestion.
  - Brotli and custom HTTP headers are not supported (Certification FAQ).
  - Pre-compression is discouraged.
- **Total bundle size**: **MUST be < 250 MiB** by default. Exceptions are possible through
  support. Lazy-load anything not needed for interactivity (SHOULD).
- **Individual file size**: **MUST be < 30 MiB** (a hard limit with no exemptions), and
  **SHOULD be < 512 KiB**.
- **Saved game size**: **MUST be < 3 MiB**, and **SHOULD be < 500 KiB**.
- **Final flush save on exit**: best-effort, and **only up to 64 KiB** (a fetch keepalive
  limit).
- **Load time**: the game SHOULD be interactable in **under 5 seconds**.
- **Memory**: the peak JS heap MUST NOT exceed **512 MB**; iOS Safari crashes above that.
- **File count**: **at most 8000 files**.
- **File names**: only alphanumerics plus `_`, `-` and `.`. The analyzer regex is
  `^[a-zA-Z0-9\-\._]+$`.
- **File references**: **relative paths only**. Absolute paths fail to load.
- **Technology**: standards-compliant Web APIs (JS, Canvas, WebGL). The game must work on
  every browser YouTube supports (Edge, Chrome, Firefox and others) and in the YouTube
  Android and iOS apps.
- **No crashes**: no consistently reproducible crashes, and the game must never crash the
  YouTube app or site.
- **Zero-size viewport**: on Android and in the Test Suite, the game first loads in a
  hidden WebView with a **zero-size viewport**. The game must not stall at size 0. Listen
  for `resize` and size the canvas only once `innerHeight` is non-zero.

## Design requirements

- **Responsive, any aspect ratio**: the game MUST be playable at every aspect ratio and
  adapt live to viewport changes. Examples include 9:32, 9:21, 9:16, 3:4, 1:1, 4:3, 16:9,
  21:9 and 32:9.
  - It SHOULD fill the viewport. Otherwise it MUST be centered with pillarbox or letterbox
    padding.
  - It MUST keep game state across resizes.
- **Orientation**: MUST NOT lock device orientation or posture.
- **Input**:
  - MUST support **touch and mouse** for all interactions, including menus.
  - SHOULD support keyboard for directional or text input.
  - SHOULD let `Esc` close modals, and **MUST NOT call `preventDefault()` on Esc**.
  - Haptics are allowed but MUST have an on/off toggle.
- **Rendering**: text and graphics MUST be crisp at every resolution, aspect ratio and
  pixel density (not blurry or stretched).
- **End of content**: the game MUST tell the player when there is no more content (after
  the final level).
- **Metadata**: no branding or logos in thumbnails, description or title.
- **Language**: English MUST be supported. **MUST NOT use `navigator.language` or
  `navigator.languages`**; use `getLanguage()`.
- **Accessibility**: WCAG AA best effort (SHOULD). Accessible Games Initiative tags are
  optional but must be accurate.

## Banned behaviors (MUST NOT)

- **External calls** to any URL or service, except Google/YouTube APIs required by the
  requirements. You must not attempt to circumvent this.
  - Analytics are **not** exempt.
  - Remote level or data fetching is **not allowed**; "all game data must be included as
    part of the game bundle". A pilot for remote data exists for selected titles.
- **Saving progress by any mechanism other than `saveData`.** This bans localStorage,
  IndexedDB and similar for progress.
- **Using the Page Visibility API** or similar web APIs for pausing. Only
  `onPause`/`onResume` may be used.
- **Using `navigator.language` / `navigator.languages`.**
- **Clickable external links** to other sites or games.
- **In-game sharing prompts.**
- **In-game exit or quit buttons.**
- **Icons that mimic YouTube's** close, mute or menu buttons near those controls.
- **Additional user agreements**, such as your own T&C or EULA popups.
- **QR codes**, or graphics that look like them.
- **Login or account-creation screens**, or collecting any personal info (names, ages,
  locations, usernames, passwords).
- **Clipboard access**, except in response to an explicit paste.
- **Code obfuscation.** Minification is allowed: whitespace and comment removal, name
  shortening and file concatenation. Plain TypeScript transpilation is fine.
- **Off-platform monetization**: off-platform ads, off-platform IAP, and rewards with
  real-world monetary value or tradeable items.
- **Kids content**: the game must not target kids or be "made for kids". It must suit a
  general 13+ audience and follow the YouTube Community Guidelines.
- **Duplicates**: no duplicates or substantially identical games, including lightly
  modified asset-store templates.
- **May be declined**: WebAssembly, `eval()` and **Web Workers** "may" lead YouTube to
  decline a game it cannot evaluate. This is discretionary, not an absolute ban.
- **Structure**: the game **MUST be a Single Page Application.**
- **Code size**: code size and complexity are capped at what YouTube's scanner can analyze.
  The exact number is **not published**.

## Test tooling

- **SDK Test Suite**: https://developers.google.com/youtube/gaming/playables/test_suite.
  Point it at a locally served build or at the `index.html` of an uploaded build. It also
  reports the initial bundle size; serve locally with gzip for a realistic number.
- **Local CSP check**: the test suite guide says to override the `index.html` response
  header with Chrome DevTools Local Overrides, using the CSP YouTube serves:

  ```
  default-src 'none'; script-src 'report-sample' 'self' 'unsafe-eval' 'unsafe-inline' blob: https://www.youtube.com/game_api/v0 https://www.youtube.com/game_api/v0/ https://www.youtube.com/game_api/v1 https://www.youtube.com/game_api/v1/; object-src 'none'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' blob: data:; media-src 'self' blob:; font-src 'self' data: https://fonts.googleapis.com https://fonts.gstatic.com; connect-src 'self' blob: data:; sandbox allow-pointer-lock allow-same-origin allow-scripts; base-uri 'self'; manifest-src 'self'; worker-src 'self' blob:
  ```

- **Script nonces**: scripts injected at runtime must copy the page nonce:
  `script.nonce = document.querySelector('script[nonce]')?.nonce`.
- **Bundle analyzer**: the Playables bundle analyzer is an Apache-2.0 Python 3 script
  published inline in the docs. It checks file size (≤ 30 MiB), total size (≤ 250 MiB),
  file count (≤ 8000) and file names. Run it as
  `python3 playables_bundle_analyzer.py <dir>`.
- **Developer Portal preview**: preview links and a QR code let you test inside real YouTube
  on all four platforms.
- **Analytics**: the Developer Portal has an Analytics tab after publishing.
- **Name of the tool**: the docs say "Playables Test Suite" / "SDK Test Suite". Its list of
  automated checks was not visible in the fetched page (**unverified**).

## Monetization and revenue

- **Ad types**:
  - **Pre-roll**: automatic, needs no integration, and **cannot be turned off**.
  - **Interstitial**: `requestInterstitialAd`.
  - **Rewarded**: `requestRewardedAd`.
  Interstitial and rewarded are on by default in the portal and can be toggled off.
- **Where ads show**: "Ads are only available in the YouTube app on Android and iOS." They
  reach only a subset of users in eligible regions. YouTube Premium members see no ads.
- **Placement rules**:
  - Interstitials only at natural transitions between different content screens (level
    complete, game over). Never during active gameplay.
  - Rewarded ads must be strictly opt-in through a clearly labelled button, never
    automatic. They must never block normal progress, and the game must never encourage ad
    clicks.
  - Ads must still honor `isAudioEnabled`/`onAudioEnabledChange` and `onPause`/`onResume`.
- **Request frequency**: the FAQ encourages requesting an interstitial "at every natural
  break". The system decides which requests to fill.
- **Content rules**: if monetization is on, the content must follow YouTube's
  advertiser-friendly guidelines. A failed monetization review turns ads off for that
  release.
- **Revenue share**: "we are piloting revenue sharing with a **select number** of Playable
  creators. We aim to align with the broader YouTube monetization programs over time."
  - No public percentage, payout threshold or payout schedule exists in the docs:
    **unverified / not published**.
  - Do not assume any developer revenue from Playables without a pilot agreement.
- **Exclusivity**: none is stated in the Playables docs. But Poki's web-exclusive deals
  **count YouTube Playables as "web"** (see portal-poki.md). A game signed with Poki could
  not also ship on Playables.

## Implications for our stack (our analysis, not from the docs)

- **Size**: well within limits. ~340 KB gz (Phaser) or ~130 KB gz (Three.js) initial JS is
  far below the 15 MiB SHOULD. Keep each emitted file under 512 KiB (SHOULD); a single
  unsplit Phaser chunk may exceed that uncompressed, though the hard limit is 30 MiB.
- **One bundle per game**: each game becomes its own ZIP with `index.html` at the entry
  point. A multi-page site is not one Playable, but each standalone game page is already an
  SPA. Use Vite `base: './'`, and do not reference shared assets through absolute paths.
- **Levels**: `fetch('./levels.json')` is same-origin, so it is allowed under
  `connect-src 'self'`. It must be **inside the bundle**; no remote level server.
- **Storage adapter is mandatory**: in Playables, use `loadData` (awaited before any
  `saveData`) and `saveData` with a JSON string; **no localStorage for progress**. Keep the
  save under 64 KiB so the exit flush works.
- **Do not register the service worker in the Playables build.** It is not banned
  explicitly (CSP allows `worker-src 'self'`), but Workers are on the "may decline" list
  and it adds nothing there. Strip the registration from Playables builds.
- **Visibility handling**: Phaser 3 registers its own `visibilitychange` handler by
  default (pause on hidden). Because Page Visibility API use is a MUST NOT, check whether
  this counts. The safe approach is to disable or avoid Phaser's visibility handling in
  this build and drive `game.pause()`/`resume()` and `sound.mute` from `onPause`/`onResume`
  and `onAudioEnabledChange`. For Three.js, stop the `setAnimationLoop` loop on pause.
- **Locale**: if any code reads `navigator.language` (ours or a library's), replace it with
  `getLanguage()` in this build.
- **Main menu interactability**: call `firstFrameReady()` on the first rendered
  loading-scene frame, and `gameReady()` only when the menu or level is interactable.
- **Strip banned UI**: remove external links, "more games" buttons, share buttons, any
  quit button and any privacy-policy or EULA popup from the Playables build.
- **Aspect ratios**: the 9:32 to 32:9 requirement is stricter than CrazyGames' fixed
  landscape. Use Phaser `Scale.RESIZE` or FIT with centered letterboxing, and a responsive
  camera aspect in Three.js.
- **Template**: Google's official Phaser 3 + Vite Playables template is at
  github.com/google/web-game-samples/tree/main/phaser. It was not fetched; review it before
  implementing.
