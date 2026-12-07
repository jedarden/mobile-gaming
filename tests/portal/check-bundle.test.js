// CLI-level tests for scripts/portal-check.js and scripts/portal-package.js
// (bead mobgame-436d178b): one fixture per first-rule-set rule under
// tests/portal/fixtures/<rule>/, each materialized to a temp dir — bulk
// fixture bytes (multi-MB blobs, 51-file trees) are generated at test time
// so the repo never carries them. Running the checker as a CLI process is
// the acceptance gate: it exercises arg parsing, exit codes and both output
// formats end to end.
//
// Exit codes: 0 pass · 1 violation · 2 usage error or build missing.

import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync, execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import {
  CHECKER_VERSION,
  LIMITS,
  extractCssRefs,
  extractHtmlRefs,
  extractJsRefs,
  extractScriptSrcs,
  parseGamesJson,
  resolveVersionFromGamesJson,
  stripJsComments,
} from '../../scripts/portal-lib.js';

const HERE = dirname(fileURLToPath(import.meta.url)); // tests/portal
const ROOT = join(HERE, '..', '..');                  // repo root
const CHECKER = join(ROOT, 'scripts', 'portal-check.js');
const PACKAGER = join(ROOT, 'scripts', 'portal-package.js');
const FIXTURES = join(HERE, 'fixtures');

// One temp root per test-file run; removed in afterAll.
const TMP_ROOT = mkdtempSync(join(tmpdir(), 'portal-check-test-'));
afterAll(() => {
  rmSync(TMP_ROOT, { recursive: true, force: true });
});

// Copy tests/portal/fixtures/<name>/ into a fresh temp dir; `populate` adds
// the rule's generated bulk content (FIXTURE.md documents it per fixture).
function materialize(name, populate) {
  const dest = join(TMP_ROOT, `${name}-${randomBytes(4).toString('hex')}`);
  cpSync(join(FIXTURES, name), dest, { recursive: true });
  if (populate) populate(dest);
  return dest;
}

// Run the checker as a CLI process. --game selects bundle mode: the full
// rule set runs against --dir. Default output is JSON (one object on
// stdout's last line).
function runCheck(dirPath, { portal = 'none', game = 'fixture', rules = null, json = true } = {}) {
  const args = [CHECKER, '--dir', dirPath, '--portal', portal];
  if (game) args.push('--game', game); // bundle mode: full rule set
  if (rules) args.push('--rules', rules);
  if (json) args.push('--json');
  const r = spawnSync(process.execPath, args, { encoding: 'utf8' });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

// --- first rule set: one violating fixture per rule -------------------------

describe('portal-check: one violating fixture per first-rule-set rule', () => {
  // Each case materializes tests/portal/fixtures/<rule>/ into a fresh temp
  // dir (populate adds generated bulk bytes; FIXTURE.md documents them),
  // runs the checker in bundle mode (--game), and asserts exit 1 with the
  // rule named among the error findings.
  const CASES = [
    {
      rule: 'total-size',
      portal: 'none',
      // mkdir before the bulk write: git cannot track the fixtures' empty
      // assets/ dirs, so a clean checkout (git archive) must not rely on one.
      populate: (d) => {
        mkdirSync(join(d, 'assets'), { recursive: true });
        writeFileSync(
          join(d, 'assets/big.bin'),
          Buffer.alloc(LIMITS.TOTAL_SIZE + 512 * 1024, 0x41),
        );
      },
    },
    {
      rule: 'initial-size',
      portal: 'none',
      populate: (d) => {
        mkdirSync(join(d, 'assets'), { recursive: true });
        writeFileSync(
          join(d, 'assets/entry.js'),
          `const data="${randomBytes(700 * 1024).toString('base64')}";\n`,
        );
      },
    },
    {
      rule: 'file-size',
      portal: 'none',
      populate: (d) => {
        mkdirSync(join(d, 'assets'), { recursive: true });
        writeFileSync(
          join(d, 'assets/big.bin'),
          Buffer.alloc(LIMITS.FILE_SIZE_HARD + 512 * 1024, 0),
        );
      },
    },
    {
      rule: 'file-count', portal: 'none',
      populate: (d) => {
        mkdirSync(join(d, 'assets'), { recursive: true });
        for (let i = 0; i < LIMITS.FILE_COUNT + 1; i += 1) {
          writeFileSync(join(d, `assets/gen-${i}.txt`), 'x');
        }
      },
    },
    { rule: 'absolute-path', portal: 'none' },
    { rule: 'external-url', portal: 'none' },
    { rule: 'sdk-missing', portal: 'crazygames' },
    { rule: 'sdk-foreign', portal: 'crazygames' },
    // Second rule set (bead mobgame-87af068f, plan §14 Scenario 5). Each
    // fixture is static (index.html + assets/entry.js) and violates exactly
    // its own rule; every other rule passes it.
    { rule: 'service-worker', portal: 'none' },
    { rule: 'pwa-manifest', portal: 'none' },
    { rule: 'share-ui', portal: 'none' },
    { rule: 'qr-code', portal: 'none' },
    { rule: 'clipboard', portal: 'none' },
    { rule: 'fullscreen-button', portal: 'none' },
    { rule: 'file-name', portal: 'none' },
    { rule: 'levels-fetch', portal: 'none' },
    // extra-script-origin needs an expected SDK script to compare against.
    { rule: 'extra-script-origin', portal: 'crazygames' },
    // navigator-language is YouTube-only (plan §14): the rule fires on a
    // youtube build (asserted here) and no-ops otherwise (asserted below).
    { rule: 'navigator-language', portal: 'youtube' },
  ];

  for (const { rule, portal, populate } of CASES) {
    it(`fixture ${rule} exits 1 naming the rule`, () => {
      const dir = materialize(rule, populate);
      const r = runCheck(dir, { portal });
      expect(r.status).toBe(1);
      const out = parseJsonLine(r.stdout);
      expect(out.pass).toBe(false);
      expect(out.findings.flatMap((f) => f.rule)).toContain(rule);
      expect(out.findings.find((f) => f.rule === rule).severity).toBe('error');
      // findings never print file contents — only rule, path, short reason.
      expect(`${r.stdout}${r.stderr}`).not.toContain('CANARY');
    });
  }
});

// --- parse helper ------------------------------------------------------------

function parseJsonLine(out) {
  return JSON.parse(out.trim().split('\n').at(-1));
}

// --- second rule set semantics (bead mobgame-87af068f) ------------------------

describe('portal-check: second-rule-set scope semantics', () => {
  it('navigator-language no-ops for non-youtube portals (YouTube-only rule)', () => {
    const dir = materialize('navigator-language');
    // A crazygames build never triggers the rule — the none fallback adapter
    // reads navigator.language by design and other portals permit it.
    const r = runCheck(dir, { portal: 'crazygames', rules: 'navigator-language' });
    expect(r.status).toBe(0);
    const out = parseJsonLine(r.stdout);
    expect(out.pass).toBe(true);
    expect(out.findings).toEqual([]);
  });

  it('share-ui ignores runtime-hidden share templates in JS strings', () => {
    // The real portal bundles keep RetryOverlay's gated share markup as a
    // dead JS string (both template branches survive minification); the
    // API token and the HTML markup are the actual bans.
    const dir = materialize('share-ui');
    writeFileSync(join(dir, 'assets/entry.js'), [
      `const hidden = '<button class="mg-btn" data-action="share">Share</button>';`,
      `document.body.innerHTML = '<div id="game"></div>';`,
      '',
    ].join('\n'));
    writeFileSync(
      join(dir, 'index.html'),
      '<!DOCTYPE html>\n<html lang="en"><head><meta charset="UTF-8">'
        + '<title>clean</title><script type="module" src="./assets/entry.js"></script></head>'
        + '<body><div id="game"></div></body></html>\n',
    );
    const r = runCheck(dir, { portal: 'none', rules: 'share-ui' });
    expect(r.status).toBe(0);
    expect(parseJsonLine(r.stdout).findings).toEqual([]);
  });

  it('extra-script-origin allows exactly the expected SDK script and bundle-relative srcs', () => {
    const dir = materialize('extra-script-origin');
    const expected = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
    writeFileSync(
      join(dir, 'index.html'),
      '<!DOCTYPE html>\n<html lang="en"><head><meta charset="UTF-8">'
        + `<title>clean</title><script src="${expected}"></script>`
        + '<script type="module" src="./assets/entry.js"></script></head>'
        + '<body><div id="game"></div></body></html>\n',
    );
    // Only the two script rules need to hold; the fixture has no SDK ref in
    // JS, so sdk-missing is not part of this assertion.
    const r = runCheck(dir, { portal: 'crazygames', rules: 'extra-script-origin,external-url' });
    expect(r.status).toBe(0);
    expect(parseJsonLine(r.stdout).findings).toEqual([]);
  });

  it('a second external script — even on the SDK origin — violates extra-script-origin', () => {
    const dir = materialize('extra-script-origin');
    writeFileSync(
      join(dir, 'index.html'),
      '<!DOCTYPE html>\n<html lang="en"><head><meta charset="UTF-8">'
        + '<title>clean</title>'
        + '<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>'
        + '<script src="https://sdk.crazygames.com/extra.js"></script>'
        + '<script type="module" src="./assets/entry.js"></script></head>'
        + '<body><div id="game"></div></body></html>\n',
    );
    const r = runCheck(dir, { portal: 'crazygames', rules: 'extra-script-origin' });
    expect(r.status).toBe(1);
    const findings = parseJsonLine(r.stdout).findings.filter((f) => f.rule === 'extra-script-origin');
    expect(findings).toHaveLength(1);
    expect(findings[0].detail).toContain('https://sdk.crazygames.com/extra.js');
  });
});

// --- portal-lib: comment-stripping and script extraction contracts -----------

describe('portal-lib: stripJsComments keeps strings, drops comments', () => {
  it('drops line and block comments, keeps string content verbatim', () => {
    const src = [
      `// navigator.share comment must not count`,
      `/* navigator.clipboard.writeText in a banner */`,
      `const a = 'serviceWorker' in navigator;`,
      `const b = "url https://x/no-comment";`,
    ].join('\n');
    const stripped = stripJsComments(src);
    expect(stripped).not.toContain('navigator.share');
    expect(stripped).not.toContain('navigator.clipboard');
    // Strings survive byte-for-byte, so real usages written as strings fire.
    expect(stripped).toContain(`'serviceWorker' in navigator`);
    expect(stripped).toContain('https://x/no-comment');
    // Comment bytes became spaces, not deletions.
    expect(stripped.split('\n')).toHaveLength(4);
  });

  it('handles regex division ambiguity and unterminated strings without throwing', () => {
    const lineSrc = 'let x = 1; // navigator.share';
    const line = stripJsComments(lineSrc);
    expect(line).not.toContain('navigator.share');
    expect(line).toHaveLength(lineSrc.length); // spaces, not deletions
    expect(stripJsComments("const s = 'open")).toBe("const s = 'open");
    expect(stripJsComments('const t = `line1\nline2 ${x} end`;')).toContain('line2 ${x} end');
  });
});

describe('portal-lib: extractScriptSrcs reads script tags only', () => {
  it('collects src from script tags in both quote styles and ignores comments', () => {
    const html = [
      '<script src="https://sdk.example/a.js"></script>',
      "<script src='./assets/b.js'></script>",
      '<script type="module">inline()</script>',
      '<!-- <script src="https://dead.example/c.js"></script> -->',
      '<link href="https://not-a-script.example/x.css" rel="stylesheet">',
    ].join('\n');
    expect(extractScriptSrcs(html)).toEqual([
      'https://sdk.example/a.js',
      './assets/b.js',
    ]);
  });
});

// --- clean fixture passes everything -----------------------------------------

describe('portal-check: clean fixture', () => {
  it('exits 0 with pass=true and no findings under the full rule set', () => {
    const dir = materialize('clean');
    const r = runCheck(dir, { portal: 'none' });
    expect(r.status).toBe(0);
    const out = parseJsonLine(r.stdout);
    expect(out).toEqual({ game: 'fixture', portal: 'none', pass: true, findings: [] });
  });

  it('prints one RULE file: detail line per finding plus a summary line', () => {
    const dir = materialize('absolute-path');
    const r = runCheck(dir, { portal: 'none', json: false });
    expect(r.status).toBe(1);
    const lines = r.stdout.trim().split('\n');
    expect(lines[0]).toMatch(/^ABSOLUTE-PATH index\.html: /);
    expect(lines.at(-1)).toMatch(/1 error\(s\), 0 warning\(s\): FAIL — fixture\/none/);
  });

  it('site mode without --game runs only the SDK rules and passes a plain dist', () => {
    const dir = materialize('clean');
    const r = runCheck(dir, { portal: 'none', game: null });
    expect(r.status).toBe(0);
    const out = parseJsonLine(r.stdout);
    expect(out.pass).toBe(true);
    expect(out.findings).toEqual([]);
  });

  it('a none/site build must reference no portal SDK (sdk-foreign)', () => {
    const dir = materialize('clean');
    writeFileSync(
      join(dir, 'index.html'),
      '<!DOCTYPE html>\n<html><head><script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script></head><body></body></html>\n',
    );
    const r = runCheck(dir, { portal: 'none', game: null });
    expect(r.status).toBe(1);
    const out = parseJsonLine(r.stdout);
    expect(out.findings.flatMap((f) => f.rule)).toContain('sdk-foreign');
  });

  it('file-size warning alone does not fail the run (exit 0)', () => {
    const dir = materialize('clean', (d) => writeFileSync(
      join(d, 'assets/warn.bin'),
      Buffer.alloc(LIMITS.FILE_SIZE_WARN + 64 * 1024, 0x42),
    ));
    const r = runCheck(dir, { portal: 'none' });
    expect(r.status).toBe(0);
    const out = parseJsonLine(r.stdout);
    expect(out.pass).toBe(true);
    const warn = out.findings.filter((f) => f.rule === 'file-size');
    expect(warn).toHaveLength(1);
    expect(warn[0].severity).toBe('warning');
  });
});

// --- external-url scope: request-only references (plan §14, bead 448e4329) ---

describe('portal-check: external-url scope is request-only', () => {
  // tests/portal/fixtures/external-url-inert carries every inert shape the
  // plan calls out — license banner URLs, XML namespaces, display-data
  // strings, commented-out markup — and must find nothing.
  it('inert fixture: license banner, xmlns strings and data strings do NOT trigger', () => {
    const dir = materialize('external-url-inert');
    const r = runCheck(dir, { rules: 'external-url' });
    expect(r.status).toBe(0);
    const out = parseJsonLine(r.stdout);
    expect(out.pass).toBe(true);
    expect(out.findings).toEqual([]);
    // Neither the banner URL nor the fixture canary may surface anywhere.
    expect(`${r.stdout}${r.stderr}`).not.toContain('opensource.org');
    expect(`${r.stdout}${r.stderr}`).not.toContain('CANARY-INERT-EXTERNAL-URL');
  });

  it('inert fixture passes the full bundle rule set too', () => {
    const dir = materialize('external-url-inert');
    const r = runCheck(dir, { portal: 'none' }); // --game: full rule set
    expect(r.status).toBe(0);
    expect(parseJsonLine(r.stdout).findings).toEqual([]);
  });

  // tests/portal/fixtures/external-url carries the request-capable shapes:
  // fetch(), <a href>, script src (incl. protocol-relative) and CSS url().
  it('request-capable literals DO trigger: fetch(), <a href>, script src, CSS url()', () => {
    const dir = materialize('external-url');
    const r = runCheck(dir, { rules: 'external-url' });
    expect(r.status).toBe(1);
    const out = parseJsonLine(r.stdout);
    const details = out.findings
      .filter((f) => f.rule === 'external-url')
      .map((f) => f.detail)
      .join('\n');
    expect(details).toContain('https://example.com/beacon'); // fetch('…')
    expect(details).toContain('https://example.com/leave'); // <a href>
    expect(details).toContain('https://example.com/ads.js'); // script src
    expect(details).toContain('//cdn.example/lib.js'); // protocol-relative src
    expect(details).toContain('https://example.com/font.woff2'); // CSS url()
  });

  it('findings never print file contents even for request-capable refs', () => {
    const dir = materialize('external-url');
    const r = runCheck(dir, { rules: 'external-url', json: false });
    expect(r.status).toBe(1);
    // details carry rule, path and the offending URL — not source text.
    expect(r.stdout).not.toContain('fixture =');
    expect(r.stdout).not.toContain('font-family');
  });
});

describe('portal-check: --rules restricts a run to named rules', () => {
  // The external-url fixture violates absolute-path as well (the
  // protocol-relative //cdn.example/lib.js). A restricted run must report
  // only the named rule; the SDK pair must ignore the other violations
  // entirely — the shape of the site dist/ gate (plan §14).
  it('--rules external-url reports only external-url findings', () => {
    const dir = materialize('external-url');
    const r = runCheck(dir, { rules: 'external-url' });
    expect(r.status).toBe(1);
    const rules = parseJsonLine(r.stdout).findings.map((f) => f.rule);
    expect(rules.length).toBeGreaterThan(0);
    expect([...new Set(rules)]).toEqual(['external-url']);
  });

  it('--rules sdk-missing,sdk-foreign passes a bundle that violates other rules', () => {
    const dir = materialize('external-url');
    const r = runCheck(dir, { portal: 'none', game: null, rules: 'sdk-missing,sdk-foreign' });
    expect(r.status).toBe(0);
    const out = parseJsonLine(r.stdout);
    expect(out.pass).toBe(true);
    expect(out.findings).toEqual([]);
  });
});

// --- portal-lib: request-only extraction contracts (plan §14) -----------------

describe('portal-lib: extractJsRefs keeps only request/navigate positions', () => {
  it('keeps fetch, XHR open (2nd arg), import(), .src, window.open, location', () => {
    expect(extractJsRefs(`fetch('https://x/f');`)).toEqual(['https://x/f']);
    // 'GET' sits in the same argument list, so it is kept too; the external
    // filter applies downstream, not here.
    expect(extractJsRefs(`xhr.open('GET', 'https://x/o');`)).toEqual(['GET', 'https://x/o']);
    expect(extractJsRefs(`import('https://x/i');`)).toEqual(['https://x/i']);
    expect(extractJsRefs(`const s=document.createElement('script');s.src='https://x/s';`))
      .toEqual(['https://x/s']);
    expect(extractJsRefs(`window.open('https://x/w');`)).toEqual(['https://x/w']);
    expect(extractJsRefs(`location.href='https://x/h';`)).toEqual(['https://x/h']);
    expect(extractJsRefs(`location.replace('https://x/r');`)).toEqual(['https://x/r']);
    expect(extractJsRefs(`window.location='https://x/l';`)).toEqual(['https://x/l']);
  });

  it('drops comments, license banners, xmlns and data positions', () => {
    const src = [
      `/*! banner | license https://opensource.org/licenses/MIT */`,
      `// line comment https://opensource.org/licenses/MIT`,
      `document.createElementNS('http://www.w3.org/2000/svg', 'svg');`,
      `const docs = 'https://example.com/display-only';`,
      `return 'https://example.com/returned';`,
      `const map = { url: 'https://example.com/in-object' };`,
      `const arr = ['https://example.com/in-array'];`,
    ].join('\n');
    expect(extractJsRefs(src)).toEqual([]);
  });

  it('extractHtmlRefs ignores commented-out markup', () => {
    expect(extractHtmlRefs('<!-- <a href="https://x/dead">d</a> --><a href="https://x/live">l</a>'))
      .toEqual([{ attr: 'href', value: 'https://x/live' }]);
  });

  it('extractCssRefs keeps url() and @import, drops content strings', () => {
    const css = [
      `@import url("https://x/a.css");`,
      `@import "https://x/b.css";`,
      `.a { content: "https://x/note"; background: url(https://x/c.png); }`,
    ].join('\n');
    expect(extractCssRefs(css)).toEqual([
      { attr: 'url', value: 'https://x/a.css' },
      { attr: 'url', value: 'https://x/c.png' },
      { attr: 'import', value: 'https://x/b.css' },
    ]);
  });
});

// --- usage errors exit 2 ------------------------------------------------------

describe('portal-check: usage errors exit 2', () => {
  it('no arguments', () => {
    const r = spawnSync(process.execPath, [CHECKER], { encoding: 'utf8' });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('usage:');
  });

  it('unknown portal', () => {
    const r = spawnSync(process.execPath, [CHECKER, '--dir', TMP_ROOT, '--portal', 'nope'], { encoding: 'utf8' });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('unknown portal');
  });

  it('build dir missing', () => {
    const r = spawnSync(process.execPath, [CHECKER, '--dir', join(TMP_ROOT, 'missing-dir'), '--portal', 'none'], { encoding: 'utf8' });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('build dir not found');
  });

  it('unknown rule via --rules', () => {
    const dir = materialize('clean');
    const r = spawnSync(process.execPath, [CHECKER, '--dir', dir, '--portal', 'none', '--rules', 'total-size,no-such-rule'], { encoding: 'utf8' });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('unknown rule');
  });
});

// --- portal-package -----------------------------------------------------------

describe('portal-package', () => {
  // HEAD sha of the repo — null outside a git checkout (a `git archive HEAD`
  // verification extraction has no .git), where the packager names zips and
  // manifests with 'unknown'/null instead.
  const sha7 = (() => {
    try {
      return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' })
        .trim()
        .slice(0, 7);
    } catch {
      return null;
    }
  })();

  function packageFixture(populate) {
    const dir = materialize('clean', populate);
    const out = join(TMP_ROOT, `pkg-${randomBytes(4).toString('hex')}`);
    const r = spawnSync(
      process.execPath,
      [PACKAGER, '--dir', dir, '--game', 'demo-game', '--portal', 'crazygames', '--out', out, '--json'],
      { encoding: 'utf8' },
    );
    return { r, out };
  }

  function readZipEntries(zipPath) {
    const buf = readFileSync(zipPath);
    const entries = [];
    let off = 0;
    while (off + 30 <= buf.length && buf.readUInt32LE(off) === 0x04034b50) {
      const method = buf.readUInt16LE(off + 8);
      const csize = buf.readUInt32LE(off + 18);
      const usize = buf.readUInt32LE(off + 22);
      const nameLen = buf.readUInt16LE(off + 26);
      const extraLen = buf.readUInt16LE(off + 28);
      const name = buf.subarray(off + 30, off + 30 + nameLen).toString('utf8');
      const dataStart = off + 30 + nameLen + extraLen;
      entries.push({ name, method, usize, data: buf.subarray(dataStart, dataStart + usize) });
      off = dataStart + csize;
    }
    return entries;
  }

  it('writes <game>-<portal>-<version>+<sha7>.zip and a sidecar manifest', () => {
    const { r, out } = packageFixture();
    expect(r.status).toBe(0);
    const res = parseJsonLine(r.stdout);
    const expectedName = `demo-game-crazygames-0.0.0+${sha7 ?? 'unknown'}`;
    expect(res.zipPath).toBe(join(out, `${expectedName}.zip`));
    expect(res.manifestPath).toBe(join(out, `${expectedName}.manifest.json`));
    expect(existsSync(res.zipPath)).toBe(true);
    expect(existsSync(res.manifestPath)).toBe(true);
  });

  it('zip contains the bundle plus portal-manifest.json, all store-method', () => {
    const { r, out } = packageFixture();
    expect(r.status).toBe(0);
    const res = parseJsonLine(r.stdout);
    const entries = readZipEntries(res.zipPath);
    const names = entries.map((e) => e.name);
    expect(names).toContain('index.html');
    expect(names).toContain('assets/entry.js');
    expect(names).toContain('portal-manifest.json');
    for (const e of entries) expect(e.method).toBe(0);
  });

  it('manifest (sidecar and in-zip) carries the plan §7.1 fields', () => {
    const { r, out } = packageFixture();
    expect(r.status).toBe(0);
    const res = parseJsonLine(r.stdout);
    const sidecar = JSON.parse(readFileSync(res.manifestPath, 'utf8'));
    const inZip = JSON.parse(readZipEntries(res.zipPath)
      .find((e) => e.name === 'portal-manifest.json').data.toString('utf8'));
    expect(sidecar).toEqual(inZip);
    for (const m of [sidecar, inZip]) {
      expect(m.game).toBe('demo-game');
      expect(m.portal).toBe('crazygames');
      expect(m.version).toBe('0.0.0');
      // null inside a git-archive verification extraction (no .git).
      expect(m.gitSha === null || /^[0-9a-f]{40}$/.test(m.gitSha)).toBe(true);
      expect(m.builtAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(m.fileCount).toBe(sidecar.files.length);
      expect(m.totalBytes).toBe(sidecar.files.reduce((s, f) => s + f.bytes, 0));
      expect(m.checkerVersion).toBe(CHECKER_VERSION);
      for (const f of m.files) {
        expect(Object.keys(f).sort()).toEqual(['bytes', 'gzBytes', 'path', 'sha256']);
        expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(f.gzBytes).toBeGreaterThan(0);
        expect(typeof f.bytes).toBe('number');
      }
    }
  });

  it('initialGzBytes is the gz sum of the resolved entry graph', () => {
    const { r, out } = packageFixture();
    expect(r.status).toBe(0);
    const res = parseJsonLine(r.stdout);
    const sidecar = JSON.parse(readFileSync(res.manifestPath, 'utf8'));
    expect(sidecar.initialGzBytes).toBeGreaterThan(0);
    expect(sidecar.initialGzBytes).toBeLessThan(LIMITS.INITIAL_GZ);
  });

  it('usage error: missing --portal exits 2', () => {
    const r = spawnSync(process.execPath, [PACKAGER, '--dir', TMP_ROOT], { encoding: 'utf8' });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('usage:');
  });
});

// --- version resolution (DN-10) ------------------------------------------------

describe('bundle version resolution', () => {
  it('falls back to 0.0.0 when portal/games.json is absent', () => {
    expect(resolveVersionFromGamesJson(null, 'demo-game')).toBe(null);
    expect(resolveVersionFromGamesJson({}, 'demo-game')).toBe(null);
    expect(resolveVersionFromGamesJson({ games: {} }, 'demo-game')).toBe(null);
  });

  it('reads games.<game>.version when the game entry exists', () => {
    const data = parseGamesJson('{"games":{"demo-game":{"version":"2.3.4"}}}');
    expect(resolveVersionFromGamesJson(data, 'demo-game')).toBe('2.3.4');
    expect(resolveVersionFromGamesJson(data, 'other-game')).toBe(null);
  });

  it('ignores non-string or blank versions', () => {
    expect(resolveVersionFromGamesJson({ games: { g: { version: 7 } } }, 'g')).toBe(null);
    expect(resolveVersionFromGamesJson({ games: { g: { version: '  ' } } }, 'g')).toBe(null);
  });
});
