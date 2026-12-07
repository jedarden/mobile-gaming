// Clean fixture entry chunk. CANARY-CLEAN-FIXTURE-9f3a appears in code text
// and must never appear in checker output.
import './lazy-chunk.js';
import './style.css';

export const fixture = 'clean';
document.body.dataset.ready = 'true';
