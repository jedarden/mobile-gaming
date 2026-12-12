# Portal research: CrazyGames

Research date: 2026-12-06; store-asset verification date: 2026-12-12. All facts below come from CrazyGames' own developer docs
(docs.crazygames.com) and the current developer Terms & Conditions PDF linked from the
docs FAQ, unless marked **unverified**. The "Implications for our stack" section is our
own analysis and is labelled as such.

## Sources

All accessed 2026-12-06.

- https://docs.crazygames.com/ (introduction: Basic Launch / Full Launch process)
- https://docs.crazygames.com/requirements/intro/ (requirements summary table)
- https://docs.crazygames.com/requirements/technical/
- https://docs.crazygames.com/requirements/gameplay/
- https://docs.crazygames.com/requirements/game-covers/ (cover image dimensions and restrictions,
  accessed 2026-12-12)
- https://docs.crazygames.com/requirements/ads/
- https://docs.crazygames.com/requirements/account-integration/
- https://docs.crazygames.com/requirements/quality/
- https://docs.crazygames.com/sdk/intro/ (HTML5 SDK v3 install, environments, local testing)
- https://docs.crazygames.com/sdk/game/
- https://docs.crazygames.com/sdk/video-ads/
- https://docs.crazygames.com/sdk/banners/
- https://docs.crazygames.com/sdk/data/
- https://docs.crazygames.com/sdk/user/
- https://docs.crazygames.com/sdk/in-game-purchases/
- https://docs.crazygames.com/resources/basic-launch-metrics/
- https://docs.crazygames.com/resources/getting-to-the-first-frame/
- https://docs.crazygames.com/resources/midgame-ads-pacing/
- https://docs.crazygames.com/resources/html5/common-fixes/
- https://docs.crazygames.com/resources/html5/sitelock/
- https://docs.crazygames.com/faq/
- https://docs.crazygames.com/payouts/
- https://files.crazygames.com/documents/developer_terms_20250818.pdf (Developer Portal Terms
  and Conditions, "Last updated: 18.08.2025"; this is the version linked from the docs FAQ)
- WebSearch, used only to find the terms PDF. It also surfaced third-party revenue-share
  claims (app.cinevva.com, playgama.com). Those are **not** used as facts here.

## Store covers and gameplay screenshots

The [Game covers requirements](https://docs.crazygames.com/requirements/game-covers/) page
requires three consistent cover images for a submission:

- Landscape: **1920x1080** (16:9)
- Portrait: **800x1200** (2:3)
- Square: **800x800** (1:1)

The same page prohibits borders, extra copy beyond the game title, icons/store logos, and
blurry or pixelated artwork. Our generated covers therefore include the `Water Sort` title,
contain no CrazyGames branding or QR code, and use the gameplay render only as the visual
background.

CrazyGames' [gameplay requirements](https://docs.crazygames.com/requirements/gameplay/)
specify these responsive iframe sizes for readability checks at device pixel ratio 1:

`907x510`, `1216x684`, `1077x606`, `821x462` (desktop non-fullscreen),
`1366x768`, `1920x1080`, `1536x864`, `1280x720` (desktop fullscreen),
`800x450` (mobile), and `1080x607` (tablet).

These are documented as gameplay/QA viewport sizes, not as a separate upload requirement for
static screenshots. A distinct CrazyGames screenshot-upload specification was not found in the
official submission docs (**unverifiable**); this project still emits one gameplay screenshot
at every documented viewport so visual QA and future submission work use the same reference set.

## Launch process (two stages)

- **Basic Launch**: the game is tested with a limited audience for 7 to 21 days. It needs
  only the "Basic Implementation" requirements and a basic QA review. The SDK is optional.
  All monetization (video ads, banners, in-game purchases) is **disabled**, and no revenue
  is shared.
- **Full Launch**: the game is selected for global release. It needs the Full
  Implementation requirements, including the SDK, plus a full QA review. Monetization and
  revenue share start here.
- **When Basic Launch ends**: the game must have been live for at least 7 days **and**
  have at least 500 plays. If it has not reached 500 plays, the period ends automatically
  after 21 days.
- **Outcomes**:
  - All metrics meet or beat the benchmarks: you are invited to do the Full Implementation
    and submit for Full Launch.
  - Some metrics meet the benchmarks: you may be invited to improve and run another Basic
    Launch.
  - Most metrics are below the benchmarks: the game cannot proceed. It can only be
    resubmitted as a new game with significant improvements.
- **Skipping Basic Launch**: some games may skip it, for example multiplayer titles or
  games already published elsewhere that the team invites.
- **Updates**: during Basic Launch, updates are auto-approved and go live instantly. In
  general, updates are "usually processed within the same working day" (FAQ).
- **Initial QA rejection reasons** (FAQ): bugs, missing English, unoriginal content
  (clones or asset flips), inappropriate themes, failing the Developer Requirements or the
  T&C, not aligned with PEGI-12, or content aimed at kids.

### Basic Launch scoring

- **Metrics**: progression to Full Launch is based on four engagement metrics, each
  "benchmarked against other games on the platform":
  1. **Average play time**: the average time a player spends in the game in one play.
  2. **Day 1 retention**: the percentage of new players who come back exactly 1 day after
     their first play.
  3. **Conversion**: the percentage of visits to the game page that lead to a play of at
     least 1 minute.
  4. **Click-through rate (CTR)**: thumbnail clicks divided by impressions. CTR is added
     only for games that start or restart Basic Launch **on or after 23 November 2026**.
     Earlier games keep the 3-metric scoring. Because today is after that date, a new
     submission is scored on all four.
- **"What success looks like"**: the docs give these as illustrative targets, **not** as
  published pass thresholds.
  - Play time: "Successful titles often see 10+ minutes of average play time."
  - D1 retention: "Strong games often achieve 10-15% Day 1 Retention."
  - Conversion: "Top-performing titles typically convert 80%+ of players, load in under 10
    seconds, and have a build size below 20 MB."
  - CTR: "Strong games are among the top 20% of games in Basic Launch in their category."
- **Pass/fail cutoffs**: the exact numbers per metric are **not published** (unverified).
  The docs say only "benchmarked against other games".
- **Tracking**: KPI tracking is automatic, and no SDK is needed for Basic Launch. The
  dashboard updates daily, and D1 retention lags one extra day.

## Technical requirements

### Sizes and counts (Basic Implementation, applies from the first submission)

- **Total file size**: at most **250 MB**.
- **File count**: at most **1500 files**.
- **Initial download**: at most **50 MB**. To be eligible for the **mobile homepage**, the
  initial download must be at most **20 MB**.
- **How initial download is measured**:
  - With the SDK: bytes downloaded from the start of loading until the **first
    `gameplayStart` event** from the Game module. "This event should be triggered when the
    user enters in a playable state, so excludes menus and additional loading steps."
  - Without the SDK: the **total** file size is used, so the whole build must be at most
    50 MB (20 MB for the mobile homepage).
- **Externally hosted or loaded files**: QA judges these by time to reach gameplay, which
  must be **20 seconds or less**.
- **Paths**: use **relative paths only**. Absolute paths "will fail to load".
- **CDN**: uploaded files are served from a CDN, and cache invalidation is handled by
  CrazyGames (FAQ).

### Device and browser

- **Browsers**: games must work on **Chrome and Edge**. Games that do not work well on
  Safari are disabled on Safari.
- **Chromebooks**: games are disabled on Chromium OS if they do not run smoothly on a
  **4 GB RAM** device.
- **Input**: mouse and keyboard, plus touch if mobile is supported.
- **Orientation**: games must be playable in **landscape on desktop**. Portrait games are
  allowed with black bars or background images at the sides. Supported orientations are
  configured at submission, and the site asks the user to rotate. You do not need your own
  orientation lock.
- **Device detection**: use the SDK `systemInfo` (`device.type`: `desktop`, `tablet` or
  `mobile`; `applicationType`: `google_play_store`, `apple_store`, `pwa` or `web`). Do not
  use touch detection (`ontouchstart`, `navigator.maxTouchPoints`).
- **Tablet CSS**: add `user-select: none` (with `-webkit-`, `-moz-` and `-ms-` prefixes) to
  `body`, to stop the magnifier and context menu.
- **iOS audio**: after an interruption, call `AudioContext.resume()` inside a user gesture
  (`touchend` or `click`). A `visibilitychange` listener alone is not enough.
- **CrazyGames app**: games run fullscreen and must respect device safe areas.
- **Readability**: text and images must be legible at `devicePixelRatio` 1 at these iframe
  sizes:
  - Desktop, non-fullscreen: 907x510, 1216x684, 1077x606, 821x462.
  - Desktop, fullscreen: 1366x768, 1920x1080, 1536x864, 1280x720.
  - Mobile: 800x450.
  - Tablet: 1080x607.
- **Physics**: must behave consistently across monitor refresh rates (for example 144 Hz
  and 165 Hz).
- **Language**: English is required. If the game is translated, it should pick the language
  from `systemInfo.locale` and fall back to English.
- **Fullscreen**: CrazyGames provides it. **Custom in-game fullscreen buttons are
  prohibited.**
- **Restricted keys** (guideline): `Escape` exits fullscreen, and `Ctrl/Cmd+W` closes the
  tab. Support AZERTY (ZQSD) as well as WASD.
- **Content**: PEGI 12 compliant; the audience is 13+. A separate kids site exists, and
  monetization is disabled there.
- **Sitelock**: if you add one, whitelist every `crazygames.com` origin plus the app
  origins (the iOS app origin is `capacitor://app.crazygames.com`).
- **Personal data**: if the game collects personal data beyond the SDK events, show new
  players a Terms & Conditions and/or Privacy Policy notice. A simple notice is preferred
  over a blocking popup.

## SDK (HTML5, v3)

### Setup

- **Install**: add `<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>`
  in `<head>`, **before game code**.
- **Initialization is mandatory**: call `await window.CrazyGames.SDK.init();`. The SDK is
  unusable until this resolves, so do it on the loading screen. Initialization also
  preloads the Data module's stored data.
- **Async style**: methods return promises and take no callbacks. The exception is
  `ad.requestAd`, which takes a callbacks object.
- **Errors**: v3 errors have the shape `{code, message}`.

### Environments (`window.CrazyGames.SDK.environment`)

- **`local`**: on `localhost` and `127.0.0.1`.
  - Ads are not shown; an overlay text appears instead.
  - Other events (happytime, gameplay start and so on) are logged to the console.
  - User data returns demo data, and only demo banners are shown.
  - To force `local` on another host, add `?useLocalSdk=true` to the URL.
- **`crazygames`**: on CrazyGames domains, where the SDK works fully.
- **`disabled`**: on **any other domain, including your own site**. Every SDK call
  **throws**. Check `environment` before calling anything outside `local` or `crazygames`.
- **Local overrides**: `?muteAudio=true` and `?disableChat=true` force those settings.
- **Preview tool**: `crazygames.com/preview`, reached through "Submit a game" in the
  Developer Portal. It is the most realistic QA environment, and it is also a QA checker
  for requirements and SDK features.

### Game module (`window.CrazyGames.SDK.game`)

- **`gameplayStart()`**: call when the player starts or resumes playing (game start,
  resume, revive, next level). **The first call marks the end of the initial download
  measurement.** Required even for a Basic-Launch SDK integration.
- **`gameplayStop()`**: call on every break (menu, level end, pause). Do **not** call it on
  focus loss or tab switch; CrazyGames handles that.
- **`loadingStart()` / `loadingStop()`**: optional in Full Implementation. They track
  in-game loading time and failure rate. In v3 these replace the v2 names
  `sdkGameLoadingStart`/`Stop`.
- **`happytime()`**: triggers a site celebration (confetti) for real achievements such as
  beating a boss or a highscore. Do not call it on every level complete. "Use this feature
  sparingly."
- **`settings.muteAudio`** with `addSettingsChangeListener(listener)` /
  `removeSettingsChangeListener`: muting is a Full Implementation requirement ("Mute audio
  setting"). `muteAudio` **overrides** the in-game audio toggle: an in-game "audio on" must
  not re-enable sound while the SDK says mute.
- **`reportGameCompletedPercentage(0..100)`**: optional progress reporting. Report 100 on
  completion, and re-report the correct value after content updates.
- **Other members**: `isOfflineMode` (a downloaded copy running in the CrazyGames app),
  `setGameContext` / `clearGameContext` (attaches data to player feedback), and the
  multiplayer and invite APIs (not relevant to us).

### Video ads (`window.CrazyGames.SDK.ad`)

- **Request**: `requestAd("midgame" | "rewarded", { adStarted, adFinished, adError })`.
- **Pause and mute**: pause and mute on `adStarted`, and resume and unmute on `adFinished`
  or `adError`. Mute only when the ad actually starts, not when it is requested. Block the
  UI between the request and `adFinished`/`adError`.
- **`adError` codes**:
  - `adsDisabled`: for example during Basic Launch, in Kids mode, or offline mode. This
    code replaces `adsDisabledBasicLaunch`.
  - `unfilled`: no ad was available.
  - `adblock`: an adblocker blocked the ad.
  - `adCooldown`: too soon. The "usual midgame ad request interval is 3 minutes", taking
    rewarded and preroll ads into account.
  - `other`.
- **Frequency is enforced by the SDK**: at most **1 midgame every 3 minutes**. Requests that
  come too early are silently ignored. Request at every natural break; **do not build your
  own cooldown timers**.
- **Adblock detection**: `await ad.hasAdblock()`.

### Banners (`window.CrazyGames.SDK.banner`)

- **Static banners**: `requestBanner({id, width, height})`.
  - Sizes: 728x90, 300x250, 320x50, 468x60, 320x100.
  - The container div must exist and be fully visible.
- **Responsive banners**: `requestResponsiveBanner(containerId)`.
- **Clearing**: `clearBanner(id)` and `clearAllBanners()`.
- **Refresh limits**: at least **20 seconds** between refreshes of the same container. There
  is also a per-session refresh cap (`maxRefreshReached`); the number is not stated.
- **Errors**: `bannersDisabled` (Basic Launch, Kids mode, **in the CrazyGames mobile app**),
  `notVisible`, `noAvailableSizes`, `notCreated`, `videoAdPlaying`, `invalidSize`,
  `bannerCooldown`, `maxRefreshReached`.

### Data module (`window.CrazyGames.SDK.data`)

- **API**: the same as localStorage: `getItem`, `setItem`, `removeItem`, `clear`.
- **Cloud sync**: saves for logged-in users sync across devices. For guests, data is stored
  in localStorage and auto-migrates when the guest logs in.
- **Size limit**: **1 MB** of user data (error code `dataLimitExcedeed`). Data over 1 MB is
  no longer backed up.
- **Write timing**: writes are debounced by 1 second, and sometimes by up to 30 seconds.
- **Enabling it**: you must turn on the "Progress Save" toggle in the submission flow, or
  the module is disabled.
- **No local saves alongside it**: "You need to fully rely on the Data Module save (for
  both guest and logged-in users on CrazyGames) and avoid relying on local saves."
- **Migration**: copy existing localStorage keys into `data` for returning players.
- **Progress save is required at Full Launch** unless progress does not apply. Use the Data
  module (preferred), your own back end linked through the User module, or the Automatic
  Progress Save (APS) system. APS is not allowed if the game has in-game purchases.

### User module

- **Members**: `user.systemInfo`, `user.isUserAccountAvailable`, `getUser()` and
  `getUserToken()` (a JWT).
- **When required**: only if the game has accounts. Our games have none.

## Ads policy (Full Launch only)

- **Only SDK ads**: only ads requested through the CrazyGames SDK are allowed. No external
  or own ad networks.
- **No ads in Basic Launch**: ads are disabled there. If the ad SDK is integrated, the game
  must still run smoothly with ads disabled. For example, it must not freeze between
  levels, and there must be no rewarded buttons that do nothing.
- **Midgame placement**:
  - Only at logical breaks: level transition, death, map change.
  - **Never on navigational buttons** (main menu, settings, shop).
  - Never during gameplay.
- **Do not chain ads**, and do not trigger ads deceptively.
- **Rewarded ads**:
  - **Frequency and placement**: do not offer them too often (show a timer or hide the
    button). Never show the request button on an active gameplay screen.
  - **Button design**: the "continue without" option must have the same size, font and
    color as the rewarded button. Do not hide or delay the skip or close button. Show a
    video icon.
  - **Fairness**: offer an alternative way to get the reward (for example coins). Never
    reward on `adError`. Levels must not be beatable only through a rewarded ad. Do not
    offer an out-of-lives rewarded ad on every death.
  - **Exclusive per transition**: between two levels you may have a midgame ad **or** a
    "watch rewarded to keep playing", **not both**.
- **In-game banners**:
  - Only on "useful screens" that stay open for at least 5 seconds on average.
  - Never during gameplay, and never covering game UI at any size.
  - **At most 2** banners per screen.
  - No need for an "Advertisement" label.
- **Adblock users**: the game must stay playable with no penalties. You may lock extra
  features if you show a notice. No popups. Do not leave rewarded buttons clickable when
  they cannot work.
- **Recommended pacing** (guideline): hold the first midgame ad until after the tutorial or
  3-5 minutes of play, or until after level 3 or 4.

## Banned or restricted behavior (summary)

- **Ads and branding**: external or own ads, and branding of another game portal. Either
  one voids compensation under T&C 5.3.
- **Cross-promotion** of external or internal games and platforms. Allowed exceptions, as
  long as none is the main menu CTA:
  - Community links (Discord, dev website) on the menu, provided they do not lead to a
    playable web version.
  - Store links (Steam, Epic) on desktop only, and only on the main menu or at the end of a
    demo.
  - Links to other games in the same series.
  - Backlinks to the CrazyGames home or category pages.
  - **App Store links are never allowed in-game.**
  - Privacy Policy and T&C links are allowed.
- **Custom fullscreen buttons.**
- **External login options** (Facebook, Google, email). Guests must always be able to play.
- **Promoting your own products** through the game (T&C 10.2(b)) without written consent.
- **Blocking or penalizing adblock users.**
- **External requests**: allowed, but judged by the 20-second time-to-gameplay rule. There
  is no blanket ban like Poki's or YouTube's.
- **In-app purchases**: invite-only, through Xsolla, at Full Launch.

## Monetization, revenue share and payouts

- **Revenue share**: ad revenue share through the SDK, from Full Launch only. T&C 5.3
  conditions:
  - no branding of another browser game portal;
  - the SDK is integrated and kept on the latest supported version;
  - no ads other than SDK ads;
  - the game is original.
  If any condition fails, "no Compensation will be due".
- **Amount**: computed monthly from game popularity (users) and in-game ad performance and
  advertiser interest (T&C 5.4). **No percentage is published** in the docs or the T&C. A
  "60% ads / 70% IAP" figure appears only in third-party articles: **unverified**.
- **Exclusivity**: **non-exclusive by default** (T&C 3.1). The **time-based exclusivity
  option** (T&C 5.5) works like this:
  - Compensation rises **50%** if the game is exclusive to CrazyGames on browser gaming
    websites for **2 months after the Full Launch release date** and is hosted by
    CrazyGames.
  - It can be extended by mutual agreement.
  - Steam, the Apple App Store and Google Play are not "browser gaming websites".
- **Other platforms**: publishing elsewhere (Steam, app stores, Facebook) does not affect
  revenue-share eligibility (FAQ). CrazyGames "do[es] not iframe games from competing
  browser game portals" (FAQ).
- **Payouts** (docs/payouts):
  - Paid monthly through Tipalti: wire, ACH, eCheck or PayPal.
  - **€100 minimum** before a payout; smaller balances roll over. The invoicing threshold
    is €10.
  - The T&C say NET 60, but in practice they aim to pay by the 10th of the following
    month.
  - Billing onboarding (Account → Billing) is required before you can submit a game. You
    can choose "hold payments".
  - T&C 5.6 also says amounts are due 30 days after the invoice. This differs from the
    docs' "NET 60", so the docs and T&C are not fully consistent.
- **Support**: technical SDK integration support is offered once your games reach 50k
  combined plays.

## Implications for our stack (our analysis, not from the docs)

- **Bundle size**: Phaser (~340 KB gz) and Three.js (~130 KB gz) entries are far below
  every limit (50 MB initial, 20 MB mobile homepage, 250 MB, 1500 files). Each game should
  be uploaded as its own bundle: its own `index.html`, relative asset paths, and
  `levels.json` inside the bundle. Vite `base: './'` is needed so emitted asset URLs are
  relative.
- **Levels fetch**: `fetch('./levels.json')` is a same-origin relative request and fine.
  Load the first level's data before `gameplayStart()` and the rest after, to keep the
  measured initial download small.
- **Shared code**: our main site's shared Vite chunks must be **copied into each game's
  upload**. A shared chunk referenced by an absolute `/assets/...` path would fail to load.
- **Service worker**: the docs say nothing about service workers. Do not register the main
  site's service worker inside the CrazyGames build; it is pointless on their CDN and its
  behavior there is **unverified**.
- **Progress save**: build a storage adapter. Use the Data module when `environment` is
  `crazygames` (or `local` for testing) and plain localStorage on our own site. Do not
  dual-write to localStorage on CrazyGames. Stay well under the 1 MB limit.
- **Guard SDK calls**: wrap every SDK call. Calls on our own domain run in the `disabled`
  environment and **throw**. Either load the SDK only in the CrazyGames build, or check
  `environment` first.
- **Mute**: wire `settings.muteAudio` and its change listener into both Phaser's sound
  manager and Three.js `AudioListener`.
- **iOS audio**: add the iOS `AudioContext.resume()`-on-gesture fix. Phaser's WebAudio
  context is `game.sound.context`.
- **Basic Launch first**: a Basic Launch build needs only `init()` plus `gameplayStart()`.
  Ads code must degrade gracefully, because `adsDisabled` is returned during Basic Launch.
