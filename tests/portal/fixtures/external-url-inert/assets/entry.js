/*! inert-fixture v1.0 | (c) 2026 Fixture Author | license https://opensource.org/licenses/MIT
 * License banner: the URL above sits in a comment — like the ~1,559 banner
 * URLs in the real Phaser chunk — and must never become an external-url
 * finding. CANARY-INERT-EXTERNAL-URL-9c1a must never appear in output.
 */
import './style.css';

// XML namespace strings are identifiers, not fetches (createElementNS).
document.createElementNS('http://www.w3.org/2000/svg', 'svg');

// A URL held as display data cannot request or navigate anywhere.
export const docsUrl = 'https://example.com/help-screen';

export const fixture = 'external-url-inert';
