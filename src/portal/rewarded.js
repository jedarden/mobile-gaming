/**
 * Rewarded hint-token offer on the STUCK/FAIL RetryOverlay.
 *
 * Plan §3 (hard requirements), §6.1 (Rewarded offer), DN-6, EC-03, EC-13.
 *
 * Contract locked in the plan:
 *   - Offered only on the STUCK/FAIL result overlay — never WIN (DN-6), so
 *     WIN → Next stays the transition's only midgame slot. The facade makes
 *     that transition-level rule hold in the other direction too: once
 *     portal.rewarded() runs, ad-policy refuses a midgame on the same
 *     transition (§3 "never on a transition that offered a rewarded ad").
 *   - Rendered only when hint tokens are below REWARD_TOKENS (< 3) and the
 *     facade reports the rewarded format available — rewardedAvailable()
 *     resolves false on Basic Launch `adsDisabled`, adblock and the
 *     'none'/site build, so the offer is invisible everywhere ads are not.
 *   - A "Watch ad: +3 hints" button carrying a video icon beside a "No
 *     thanks" button of identical size, font and colour (both share one
 *     button class; the row's flex layout equalises their width).
 *   - The reward is granted only on the SDK's success signal, and at most
 *     MAX_GRANTS_PER_DAY times per calendar day (EC-13) via the
 *     `mg:rewarded-grants` save key (DN-5 allow-list, storage-backend.js).
 *   - On a failed or early-closed ad nothing is granted and the overlay
 *     shows "Ad not completed" for NOT_COMPLETED_MESSAGE_MS (EC-03); the
 *     overlay's own buttons carry the transition as normal.
 *
 * shared/hints.js keeps its free daily replenish, so the ad is never the
 * only path to tokens (CrazyGames rule: levels stay beatable without ads).
 */

import * as portal from './portal.js';
import { addHintTokens, getHintTokens } from '../shared/hints.js';
import { storage } from '../shared/storage.js';
import { REWARDED_GRANTS_KEY } from './storage-backend.js';

/** Tokens one successful rewarded ad grants (plan §4: "+3 hint tokens"). */
export const REWARD_TOKENS = 3;

/** Rewarded-grant cap per calendar day (DN-6, EC-13). */
export const MAX_GRANTS_PER_DAY = 3;

/** How long the "Ad not completed" message stays up (EC-03). */
export const NOT_COMPLETED_MESSAGE_MS = 2000;

export const WATCH_LABEL = 'Watch ad: +3 hints';
export const DECLINE_LABEL = 'No thanks';
export const NOT_COMPLETED_MESSAGE = 'Ad not completed';

// Inline video icon (a play glyph). Kept as markup inside the button so the
// button's own box styles stay identical to the decline button's — the icon
// participates in the content flow instead of shifting padding.
const VIDEO_ICON_SVG =
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">' +
  '<path fill="currentColor" d="M8 5v14l11-7z"/></svg>';

// retry.js ResultType values, inlined to avoid a circular import
// (retry.js → rewarded.js). WIN must never render the offer (DN-6).
const RESULT_STUCK = 'stuck';
const RESULT_LOSS = 'loss';

const OFFER_SELECTOR = '[data-portal-rewarded]';

// One rewarded request at a time, per page. The facade's adInFlight already
// maps a second request to 'busy'; this guard keeps the double-click from
// producing that confusing "Ad not completed" at all.
let adPending = false;

// Render sequence: a show() that races a pending availability check wins and
// the stale render aborts instead of appending into a replaced buttons DOM.
let renderSequence = 0;

// Telemetry hooks (§7.1 funnel events ad_rewarded_offer / ad_rewarded{result}).
// No-ops until the telemetry bead lands (src/portal/telemetry.js); the call
// sites below pin where each event fires and which props it carries.
function trackOfferShown() {}
function trackRewardResult(_result) {}

function todayKey() {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD, like hints.js
}

/**
 * Rewarded grants recorded today (`mg:rewarded-grants`, shape mirrors
 * hint-tokens: {date, count}). A stale date counts as zero grants.
 * @returns {number}
 */
export function grantsToday() {
  const stored = storage.get(REWARDED_GRANTS_KEY);
  if (!stored || stored.date !== todayKey() || typeof stored.count !== 'number') return 0;
  return stored.count;
}

/** Whether today's grant budget is exhausted (EC-13). */
export function dailyCapReached() {
  return grantsToday() >= MAX_GRANTS_PER_DAY;
}

function recordGrant() {
  storage.set(REWARDED_GRANTS_KEY, { date: todayKey(), count: grantsToday() + 1 });
}

function tokensBelowReward() {
  try {
    return getHintTokens() < REWARD_TOKENS;
  } catch {
    // Storage unavailable — treat as eligible; the grant path re-checks.
    return true;
  }
}

/**
 * Remove any rendered offer from an overlay (used before each render so a
 * re-shown overlay never keeps a stale offer row).
 * @param {{element: HTMLElement|null}} overlay
 */
export function clearRewardedOffer(overlay) {
  const root = overlay?.element;
  if (!root || typeof root.querySelectorAll !== 'function') return;
  root.querySelectorAll(OFFER_SELECTOR).forEach((el) => el.remove());
}

/**
 * Render the rewarded offer into a RetryOverlay's buttons container.
 *
 * Called from RetryOverlay._updateContent() after the result's own buttons
 * render. Every gate (placement, token balance, daily cap, availability)
 * lives here so retry.js stays declarative. Resolves null when nothing is
 * rendered — including when the overlay hid while availability resolved.
 *
 * @param {object} params
 * @param {{element: HTMLElement|null, resultType: string|null, isVisible: boolean,
 *          setAdPending?: (flag: boolean) => void}} params.overlay - The RetryOverlay
 *   instance (duck-typed so tests can drive it directly).
 * @param {HTMLElement} params.buttonsEl - The overlay's `.mg-retry-buttons`.
 * @returns {Promise<HTMLElement|null>} The rendered offer element, or null.
 */
export async function renderRewardedOffer({ overlay, buttonsEl }) {
  if (!overlay || !buttonsEl || typeof buttonsEl.appendChild !== 'function') return null;

  clearRewardedOffer(overlay);
  const token = ++renderSequence;

  // Placement (DN-6): STUCK/FAIL overlays only. The WIN overlay keeps Next
  // as the transition's single ad surface.
  if (overlay.resultType !== RESULT_STUCK && overlay.resultType !== RESULT_LOSS) return null;

  // EC-13: only when the reward would matter and today still has budget.
  if (!tokensBelowReward() || dailyCapReached()) return null;

  let available;
  try {
    available = (await portal.rewardedAvailable()) === true;
  } catch {
    available = false;
  }

  // The overlay may have hidden or re-rendered while availability resolved.
  if (!available || token !== renderSequence) return null;
  if (!overlay.isVisible || !buttonsEl.isConnected) return null;

  try {
    const offer = buildOfferElement(overlay);
    buttonsEl.appendChild(offer);
    trackOfferShown();
    return offer;
  } catch {
    return null;
  }
}

function buildOfferElement(overlay) {
  const offer = document.createElement('div');
  offer.className = 'mg-rewarded-offer';
  offer.setAttribute('data-portal-rewarded', '');

  const row = document.createElement('div');
  row.className = 'mg-btn-row';

  const watch = document.createElement('button');
  watch.type = 'button';
  watch.className = 'mg-btn mg-btn-rewarded';
  watch.setAttribute('data-portal-rewarded-action', 'watch');

  const icon = document.createElement('span');
  icon.className = 'mg-rewarded-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = VIDEO_ICON_SVG;

  const label = document.createElement('span');
  label.textContent = WATCH_LABEL;
  watch.append(icon, label);

  const decline = document.createElement('button');
  decline.type = 'button';
  decline.className = 'mg-btn mg-btn-rewarded';
  decline.setAttribute('data-portal-rewarded-action', 'decline');
  decline.textContent = DECLINE_LABEL;

  row.append(watch, decline);

  const message = document.createElement('div');
  message.className = 'mg-rewarded-message';
  message.setAttribute('data-portal-rewarded-message', '');
  message.setAttribute('role', 'status');
  message.hidden = true;

  offer.append(row, message);

  watch.addEventListener('click', () => {
    void watchAd({ overlay, offer, message });
  });
  decline.addEventListener('click', () => {
    // EC-03: the decline path continues as normal — fold the offer away and
    // leave the overlay's own buttons to carry the transition. No request,
    // no grant, no message.
    if (adPending) return;
    trackRewardResult('declined');
    offer.remove();
  });

  return offer;
}

async function watchAd({ overlay, offer, message }) {
  if (adPending) return;
  adPending = true;

  // Block every overlay action while the ad is out — the EC-04 input rule,
  // applied to the rewarded path so Retry/Skip cannot fire under the ad.
  overlay.setAdPending?.(true);

  let result;
  try {
    result = await portal.rewarded('hint-tokens');
  } catch {
    result = 'error'; // portal.rewarded resolves rather than rejects; belt and braces
  } finally {
    adPending = false;
    overlay.setAdPending?.(false);
  }

  if (result === 'granted' && !dailyCapReached()) {
    // The only grant path: the facade's SDK success signal, re-checked
    // against the daily cap so a duplicated success can never mint a fourth
    // grant (EC-13).
    addHintTokens(REWARD_TOKENS);
    recordGrant();
    trackRewardResult('granted');
    offer.remove(); // reward delivered; the overlay's own buttons carry on
  } else {
    trackRewardResult(String(result));
    showNotCompletedMessage(message);
  }
}

let messageTimer = null;

function showNotCompletedMessage(message) {
  if (!message) return;
  message.textContent = NOT_COMPLETED_MESSAGE;
  message.hidden = false;
  if (messageTimer) clearTimeout(messageTimer);
  messageTimer = setTimeout(() => {
    message.hidden = true;
    message.textContent = '';
    messageTimer = null;
  }, NOT_COMPLETED_MESSAGE_MS);
}

export default {
  REWARD_TOKENS,
  MAX_GRANTS_PER_DAY,
  NOT_COMPLETED_MESSAGE_MS,
  WATCH_LABEL,
  DECLINE_LABEL,
  NOT_COMPLETED_MESSAGE,
  grantsToday,
  dailyCapReached,
  clearRewardedOffer,
  renderRewardedOffer,
};
