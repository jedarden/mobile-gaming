/** Local funnel telemetry for portal builds (plan §7.1). */
import { logPortalEvent } from '../shared/analytics.js';

export const FUNNEL_EVENTS = new Set([
  'session_start', 'level_start', 'level_complete', 'level_fail',
  'level_abandon', 'hint_used', 'ad_midgame', 'ad_rewarded_offer',
  'ad_rewarded', 'portal_error',
]);

let gameId = null;
let levelId = null;

export function setGame(id) {
  gameId = id;
  levelId = null;
}

export function setLevel(id) {
  levelId = id;
}

export function emit(name, props = {}) {
  const portal = import.meta.env?.VITE_PORTAL;
  if (!portal || portal === 'none' || !gameId || !FUNNEL_EVENTS.has(name)) return null;
  const event = { name, gameId, portal, levelId, ts: Date.now(), props };
  logPortalEvent(event);
  return event;
}
