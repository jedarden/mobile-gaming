/**
 * Share-UI gate (plan §6.4 DN-7, bead mobgame-87af068f).
 *
 * Share surfaces — the header share button, the RetryOverlay Share action
 * and the clipboard copy behind them — stay on the site unconditionally;
 * portal builds render them only when the active adapter grants the
 * `share` capability.
 *
 * "Site" is not a portal build: only vite.portal.config.js defines
 * VITE_PORTAL, so an undefined value means site semantics and share UI is
 * allowed even though the none adapter advertises all-false capabilities.
 * Without that distinction every portal gate would silently strip the
 * feature off the site build too.
 */

import * as portal from './portal.js';

export function shareUiAllowed() {
  const isPortalBuild = import.meta.env?.VITE_PORTAL !== undefined;
  return !isPortalBuild || portal.capabilities.share === true;
}

export default { shareUiAllowed };
