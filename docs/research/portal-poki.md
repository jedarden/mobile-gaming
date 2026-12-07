# Portal research: Poki (summary)

Research date: 2026-12-06. This is a short summary from Poki's developer documentation
(developers.poki.com; sdk.poki.com redirects there). Anything not found in those docs is
marked **unverified**.

## Sources

All accessed 2026-12-06.

- https://developers.poki.com/ (landing page)
- https://developers.poki.com/guide/working-with-poki (redirect target of https://sdk.poki.com/)
- https://developers.poki.com/guide/requirements-quality (redirect target of https://sdk.poki.com/requirements)
- https://developers.poki.com/guide/sdk-html5 (redirect target of https://sdk.poki.com/html5)
- https://developers.poki.com/guide/sdk-overview
- https://developers.poki.com/guide/sdk-phaser
- https://developers.poki.com/guide/revenue-deal-types
- https://developers.poki.com/guide/external-resources-policy
- https://developers.poki.com/guide/adding-your-game
- https://developers.poki.com/guide/how-testing-works
- https://developers.poki.com/guide/web-fit-test
- https://developers.poki.com/guide/release-process
- https://developers.poki.com/guide/payouts-billing
- https://developers.poki.com/guide/inspector
- https://developers.poki.com/guide/p4d-platform
- https://developers.poki.com/guide/accounts
- https://developers.poki.com/guide/share (the "Submit your game" form)

## How you get on Poki (application plus test funnel, curated)

- **Entry**: the landing page's "Apply now" and "Get started" buttons lead to a "Submit your
  game" form (`/guide/share`) that asks about your team and game. Poki for Developers
  (P4D) signs in at app.poki.dev. Whether a P4D account is granted only after that form is
  **unverified**.
- **Every game is hand-picked**: "Every game on Poki is hand-picked. We keep daily releases
  limited."
- **Funnel** (all steps free and repeatable):
  1. Upload a build. It passes a content moderation check.
  2. **Playtests**: 10 player recordings each.
  3. **Player fit test**: 500 players. Healthy result: **3+ minutes** average playtime and
     **25%+** of plays over 3 minutes. About 5 hours per test, at most 2 per day, and a
     thumbnail is required.
  4. **Web fit test**: about 3 to 7 days on real category pages. It scores CTR, average
     time on page and conversion to play (C2P, measured to the first `gameplayStart()`),
     each 0 to 5 against category averages; a 3 means at or above average.
  5. **Final review**: a decision in 1 to 2 weeks.
- **Targets**: Poki recommends aiming for **65%+ C2P** and **5+ minutes** average playtime.
  Their averages are about 70% C2P and 6+ minutes.
- **After green-light**: agreement, then QA, then Soft Release (about 2 to 3 weeks; it
  cannot be skipped), then Global Release. Green-light to global release takes "roughly 2
  to 3 months".

## Hard requirements

- **Devices**: desktop, mobile and tablet support. Force mobile controls on tablets.
- **Aspect ratio**: 16:9. Scale proportionally to 640x360, 836x470 or 1031x580.
- **Incognito**: the game must work in incognito. Wrap localStorage in try/catch.
- **No external requests**: "Poki blocks all external requests by default". Bundle fonts,
  assets and libraries.
  - Exceptions need CSP approval: multiplayer servers, and case-by-case analytics or
    leaderboards.
  - **Google products, including Google Analytics, cannot be approved.**
- **No branding splash screens, outgoing links or external ads.** A studio logo on the
  loading screen is fine.
- **No ad-block prevention**: the game must stay playable, with no custom adblock messages.
- **External links**: must go through `PokiSDK.openExternalLink(url)`.
- **Not allowed at all**: in-app purchases, chat systems, and external account systems or
  personal data collection.
- **File size**: no numeric limit was found. The docs say only "Small file size": players
  leave if loading takes more than 10 seconds, so use progressive loading. A numeric cap is
  **unverified / not published** in the pages read.

## SDK (HTML5)

- **Script**: `<script src="https://game-cdn.poki.com/scripts/v2/poki-sdk.js"></script>`.
- **Initialization**: `PokiSDK.init()`. Continue loading the game even if it rejects.
- **Events and order**:
  - `gameLoadingFinished()` runs, then `gameplayStart()` fires on the **first player input,
    not on load**.
  - On death, next level or pause: `gameplayStop()`, then `commercialBreak()`, then
    `gameplayStart()`.
  - On revive: `gameplayStop()`, then `rewardedBreak()`, then `gameplayStart()`.
  - Never fire two `gameplayStart()` or two `gameplayStop()` calls in a row. Fire no events
    during ads.
- **`commercialBreak(beforeAdCb)`**: a promise. Poki decides when an ad actually plays;
  **do not add your own ad timers**.
- **`rewardedBreak(beforeAdCb)`**: resolves to a `success` boolean. Do not reward when it is
  false.
- **Rewarded button rules**:
  - A standard "continue" button is always present, at least the same size, and placed
    next to or above the rewarded button.
  - Rewarded buttons carry a video icon and are **never green**.
- **During ads**: mute audio and disable input.
- **Other APIs**: `shareableURL`, `getURLParam`, `movePill`, and optional User Accounts
  (`login`, `getUser`, `getToken`).
- **Phaser**: there is an official `@poki/phaser-3` plugin that automates loading, gameplay
  events and commercial breaks.
- **Testing**: the **Poki Inspector** runs a local game folder. It provides an event log,
  QA checklist modules, scaling tests, a mobile QR code and warnings about external
  resources. There is also a P4D CLI for uploads (repository named poki-cli on GitHub).

## Revenue and exclusivity

- **Revenue split**: players who come **directly** (bookmarks, search, social, your own
  community) earn you **100%** of their revenue. Players Poki brings in (Poki.com or Poki
  marketing) are split **50/50**. Poki labels these terms "indicative"; the real terms are
  in each game's agreement.
- **Web exclusivity is Poki's preferred deal**, by default for **5 years**:
  - Covered by exclusivity: the open web, browser portals, **Discord** and **YouTube
    Playables**.
  - Not covered: Steam, mobile app stores and consoles.
- **Non-exclusive alternative**: for games already live on other web platforms, Poki offers
  a one-time flat license fee with no revenue share.
- **Payouts**: wire transfer or PayPal in your preferred currency, after release. No
  payout threshold or timing was found in the pages read (**unverified**).

## Relevance to our plan (our analysis)

- **Exclusivity conflict**: a Poki exclusive deal would block shipping the same game on
  CrazyGames **and** YouTube Playables, and possibly on our own site, since that is also
  "the open web". Whether a developer's own site is allowed under exclusivity is
  **unverified**. Poki also does not take games already live on other web portals into its
  revenue-share deal (flat fee only). **Decide on Poki before publishing a title anywhere
  else on the web.**
- **Fixed 16:9**: Poki's fixed 16:9 canvas sizes conflict with YouTube's
  any-aspect-ratio requirement. A per-portal scale config is needed.
