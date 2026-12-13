#!/usr/bin/env node
/** Owned-target CDP measurements. No browser discovery or browser-wide mutation. */
import { mkdir, readFile, writeFile, readdir, access } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { loadGames } from './portal-games.js';
const execute = promisify(execFile);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const iso = () => new Date().toISOString();
const errorText = e => String(e?.message || e);

export function parseArgs(args) {
  const o = Object.fromEntries([['page-ws', process.env.MG_PHONE_PAGE_WS], ['target-id', process.env.MG_PHONE_TARGET_ID],
    ['url', process.env.MG_PHONE_BASE_URL], ['device', process.env.MG_PHONE_DEVICE]].filter(([,v]) => v));
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (!key.startsWith('--')) throw new Error(`Unexpected argument ${key}`);
    if (['--help', '--self-test', '--test-mode'].includes(key)) o[key.slice(2)] = true;
    else {
      if (!args[i + 1] || args[i + 1].startsWith('--')) throw new Error(`Missing value for ${key}`);
      o[key.slice(2)] = args[++i];
    }
  }
  const allowed = ['cdp', 'page-ws', 'target-id', 'url', 'commit', 'device', 'device-json', 'evidence-dir',
    'lease-expires', 'hard-end-et', 'games', 'soak-seconds', 'test-mode', 'temperature-command',
    'control-command', 'control-args', 'orientation-command', 'font-command', 'background-command', 'help', 'self-test'];
  for (const key of Object.keys(o)) if (!allowed.includes(key)) throw new Error(`Unknown option --${key}`);
  return o;
}
export function argvJSON(value) {
  const args = JSON.parse(value);
  if (!Array.isArray(args) || args.some(v => typeof v !== 'string')) throw new Error('Command arguments must be a JSON string array');
  return args;
}
export function temperatureValue(value) {
  const parsed = JSON.parse(value.trim());
  const n = typeof parsed === 'number' ? parsed : parsed?.temperatureC;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < -20 || n > 100) throw new Error('Invalid Celsius temperature');
  return n;
}
export function hardEnd(now, hhmm = '08:30') {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) throw new Error('hard-end-et must be HH:MM');
  const [h, m] = hhmm.split(':').map(Number);
  if (h > 23 || m > 59) throw new Error('Invalid hard-end-et');
  // Walk minute boundaries in real time; Intl handles ET date and DST changes.
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  for (let t = Math.floor(now / 60000) * 60000; t <= now + 26 * 3600000; t += 60000) {
    if (formatter.format(t) === hhmm && t > now) return t;
  }
  throw new Error('Cannot determine hard end');
}
export function validate(o, now = Date.now()) {
  for (const k of ['url', 'commit', 'device', 'evidence-dir', 'lease-expires']) if (!o[k]) throw new Error(`--${k} required`);
  if (!o.cdp && !o['page-ws']) throw new Error('--cdp or --page-ws required');
  if (o['page-ws'] && !o['target-id']) throw new Error('--target-id required with --page-ws');
  const url = new URL(o.url);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Expected HTTP production URL without credentials');
  if (!/^[a-f0-9]{40}$/i.test(o.commit)) throw new Error('--commit must be the full game commit');
  if (!/^[a-zA-Z0-9_-]+$/.test(o.device)) throw new Error('Invalid device ID');
  const lease = Date.parse(o['lease-expires']);
  if (!Number.isFinite(lease) || lease <= now + 30000 || lease > now + 3600000) throw new Error('Lease must expire in 30 seconds to 60 minutes');
  const seconds = Number(o['soak-seconds'] ?? (o['test-mode'] ? 2 : 900));
  if (!Number.isFinite(seconds) || seconds <= 0 || (!o['test-mode'] && seconds < 900)) throw new Error('Soak must be >=900 seconds unless --test-mode');
  const deadline = Math.min(lease, hardEnd(now, o['hard-end-et'])) - 15000;
  if (deadline <= now) throw new Error('No time before safety deadline');
  return { ...o, origin: url.origin, base: url.href.endsWith('/') ? url.href : `${url.href}/`,
    seconds, deadline, lease, testMode: !!o['test-mode'], dir: resolve(o['evidence-dir']) };
}

export class CDP {
  constructor(ws, deadline = Infinity) {
    this.ws = ws; this.deadline = deadline; this.id = 0; this.pending = new Map(); this.listeners = new Map();
    ws.addEventListener('message', e => {
      const message = JSON.parse(String(e.data));
      if (message.id) {
        const p = this.pending.get(message.id);
        if (p) { clearTimeout(p.timer); this.pending.delete(message.id); message.error ? p.reject(new Error(message.error.message)) : p.resolve(message.result); }
      } else for (const fn of this.listeners.get(message.method) || []) {
        Promise.resolve().then(() => fn(message.params)).catch(e => this.onError?.(e));
      }
    });
    ws.addEventListener('close', () => this.rejectPending('CDP disconnected'));
  }
  rejectPending(reason) { for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error(reason)); } this.pending.clear(); }
  static async connect(url, deadline) {
    const ws = new WebSocket(url);
    await new Promise((ok, no) => {
      const timer = setTimeout(() => { ws.close(); no(new Error('CDP connection timeout')); }, 8000);
      ws.addEventListener('open', () => { clearTimeout(timer); ok(); }, { once: true });
      ws.addEventListener('error', () => { clearTimeout(timer); no(new Error('CDP connection failed')); }, { once: true });
    });
    return new CDP(ws, deadline);
  }
  on(name, fn) { const list = this.listeners.get(name) || []; list.push(fn); this.listeners.set(name, list); }
  send(method, params = {}, timeout = 10000) {
    const id = ++this.id;
    const remaining = this.deadline - Date.now();
    if (remaining <= 0) return Promise.reject(new Error('Safety deadline reached'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`${method} timeout`)); }, Math.min(timeout, remaining));
      this.pending.set(id, { resolve, reject, timer });
      try { this.ws.send(JSON.stringify({ id, method, params })); } catch (e) { clearTimeout(timer); this.pending.delete(id); reject(e); }
    });
  }
  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ': ' + (r.exceptionDetails.exception?.description || ''));
    return r.result.value;
  }
  disconnect() { this.rejectPending('Runner disconnected'); this.ws.close(); }
}

// Installed before game modules. Aggregate only; do not retain every frame or create audio contexts.
export function instrument() {
  const state = window.__phoneMeasurement = { frames: 0, ms: 0, longFrames: 0, maxFrameMs: 0,
    longTasks: 0, longTaskMs: 0, contexts: [], touches: 0, trustedTouches: 0, visibleMs: 0,
    visibilitySequence: 0, visibilityHistory: [{ sequence: 0, at: Date.now(), state: document.visibilityState }] };
  document.addEventListener('visibilitychange', () => {
    state.visibilityHistory.push({ sequence: ++state.visibilitySequence, at: Date.now(), state: document.visibilityState });
    if (state.visibilityHistory.length > 64) state.visibilityHistory.shift();
  });
  let last;
  function frame(t) {
    if (last !== undefined) {
      const dt = t - last;
      state.frames++; state.ms += dt; state.maxFrameMs = Math.max(state.maxFrameMs, dt);
      if (document.visibilityState === 'visible') state.visibleMs += dt;
      if (dt > 50) state.longFrames++;
    }
    last = t; requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  try { new PerformanceObserver(list => { for (const e of list.getEntries()) { state.longTasks++; state.longTaskMs += e.duration; } }).observe({ type: 'longtask', buffered: true }); } catch { state.longTasksSupported = false; }
  for (const key of ['AudioContext', 'webkitAudioContext']) {
    const Original = window[key];
    if (Original) window[key] = new Proxy(Original, { construct(target, args) { const ctx = Reflect.construct(target, args); state.contexts.push(ctx); return ctx; } });
  }
  document.addEventListener('touchstart', e => { state.touches++; if (e.isTrusted) state.trustedTouches++; }, true);
  // These APIs can bypass HTTP request interception. Block them before app code runs.
  for (const key of ['WebSocket', 'WebTransport', 'RTCPeerConnection']) {
    if (window[key]) window[key] = function () { throw new Error(`${key} disabled by phone measurement network policy`); };
  }
  window.open = () => null;
  const setItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function(key, value) {
    if (String(key) === 'mg:global:analytics') return;
    return setItem.call(this, key, value);
  };
}
const stateExpression = `(() => {
  const s = window.__phoneMeasurement;
  if (!s) return null;
  return { frames:s.frames, ms:s.ms, fps:s.ms ? s.frames*1000/s.ms : null, longFrames:s.longFrames,
    maxFrameMs:s.maxFrameMs, longTasks:s.longTasks, longTasksSupported:s.longTasksSupported!==false, longTaskMs:s.longTaskMs, visibleMs:s.visibleMs,
    touches:s.touches, trustedTouches:s.trustedTouches, audio:s.contexts.map(c=>({state:c.state,sampleRate:c.sampleRate})),
    scroll:{x:scrollX,y:scrollY,scale:visualViewport?.scale}, visibility:document.visibilityState,visibilitySequence:s.visibilitySequence,visibilityHistory:s.visibilityHistory,
    gameState:{waterSort:window.__wsGame?.state?{moves:window.__wsGame.state.moves,tubes:window.__wsGame.state.tubes}:null,
      pullPin:window.__ptpGame?.getState?.()?.pins?.map(p=>({id:p.id,removed:p.removed})),
      parking:window.__peGame?.state?{moves:window.__peGame.state.moves,vehicles:window.__peGame.state.vehicles}:null},
    ui:[...document.querySelectorAll('#score-display,#moves-display,#level-display,#level-indicator,#block-count,#progress-display,#progress-value,#pin-count,.mg-retry-overlay.mg-visible .mg-retry-title')].map(e=>[e.id||e.className,e.textContent]),
    canvas:!!document.querySelector('#game-canvas,#game-container canvas'),url:location.href };
})()`;
const layoutExpression = `(() => {
  const rect = e => { const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}; };
  return {viewport:{width:innerWidth,height:innerHeight,dpr:devicePixelRatio,scale:visualViewport?.scale},
    screen:{width:screen.width,height:screen.height,orientation:screen.orientation?.type},
    document:{width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight},
    horizontalOverflow:document.documentElement.scrollWidth>innerWidth+1,
    agentationMounted:!!document.getElementById('agentation-root'),
    text:{rootFont:getComputedStyle(document.documentElement).fontSize,bodyFont:getComputedStyle(document.body).fontSize},
    canvas:[...document.querySelectorAll('canvas')].map(rect),
    targets:[...document.querySelectorAll('button,a,input,[role=button]')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&r.height&&getComputedStyle(e).visibility!=='hidden'&&e.getClientRects().length;}).map(e=>({id:e.id,tag:e.tagName,...rect(e),below44px:e.getBoundingClientRect().width<44||e.getBoundingClientRect().height<44}))};
})()`;

export function requestAllowed(raw, origin) {
  try { const u = new URL(raw); return u.origin === origin && ['http:', 'https:'].includes(u.protocol); } catch { return false; }
}
export async function connectOwned(o, connect = CDP.connect) {
  let targetId = o['target-id']; let pageWS = o['page-ws'];
  if (pageWS) {
    const u = new URL(pageWS);
    if (!['ws:', 'wss:'].includes(u.protocol) || u.pathname !== `/devtools/page/${targetId}` || u.username || u.password) throw new Error('page-ws must identify exactly target-id');
  } else {
    const endpoint = new URL(o.cdp);
    if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password) throw new Error('--cdp must be a local HTTP CDP endpoint');
    // PUT creates one new target. Never GET /json/list, /json/version, Target.getTargets or discovery.
    const newURL = new URL('/json/new?about:blank', endpoint);
    const response = await fetch(newURL, { method: 'PUT', signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`Create target HTTP ${response.status}; Android may require parent Target.createTarget and --page-ws/--target-id`);
    const target = await response.json(); targetId = target.id;
    if (!targetId || !target.webSocketDebuggerUrl) throw new Error('Create target omitted target identity');
    const ws = new URL(target.webSocketDebuggerUrl);
    if (ws.pathname !== `/devtools/page/${targetId}`) throw new Error('Created target websocket identity mismatch');
    ws.host = endpoint.host; ws.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:';
    pageWS = ws.href;
  }
  return { cdp: await connect(pageWS, o.deadline), targetId, pageWS };
}

export function backgroundVisibility(before, during, after) {
  const baseline = before?.visibilitySequence ?? 0;
  const transitions = (after?.visibilityHistory || []).filter(e => e.sequence > baseline);
  return { hiddenObserved: during?.visibility === 'hidden' || transitions.some(e => e.state === 'hidden'),
    foregroundObserved: after?.visibility === 'visible', transitions,
    historyTruncated: (after?.visibilitySequence ?? baseline) - baseline > transitions.length };
}
export async function discoverGames() {
  const dirs = await readdir(resolve(ROOT,'src/games'),{withFileTypes:true});
  const names=[];
  for(const d of dirs) if(d.isDirectory()) {
    try {await access(resolve(ROOT,'src/games',d.name,'index.html'));names.push(d.name);} catch {}
  }
  return [...new Set([...loadGames(ROOT).map(g=>g.game),...names])].sort();
}
export function waterSortPlan(rawTubes, tubeScale, moves) {
  const tubes=rawTubes.map(t=>Array.isArray(t)?t:t.segments);
  const source=tubes.findIndex(t=>t.length&&!t.every(c=>c===t[0]));
  const from=source>=0?source:tubes.findIndex(t=>t.length),to=tubes.findIndex(t=>!t.length);
  if(from<0||to<0)return null;
  const n=tubes.length,per=Math.min(n,7),s=tubeScale,total=(per*52+(per-1)*12)*s+32;
  const point=i=>{const row=Math.floor(i/per),col=i%per,inRow=Math.min(per,n-row*per);
    return [(total-(inRow*52+(inRow-1)*12)*s)/2+col*64*s+26*s,16+row*192*s+90*s];};
  return {points:[point(from),point(to)],from,to,moves};
}
const canvasExpression = `([...document.querySelectorAll('canvas')].filter(e=>{const r=e.getBoundingClientRect();const s=getComputedStyle(e);return r.width>0&&r.height>0&&r.bottom>0&&r.right>0&&r.top<innerHeight&&r.left<innerWidth&&s.visibility!=='hidden'&&s.display!=='none';}).at(-1))`;

export async function run(o) {
  // mkdir nonrecursive leaf ensures existing evidence is never overwritten.
  await mkdir(resolve(o.dir, '..'), { recursive: true }); await mkdir(o.dir);
  const allGames = await discoverGames();
  const selected = o.games ? o.games.split(',') : allGames;
  if (selected.some(g => !allGames.includes(g))) throw new Error('Unknown game in --games');
  const run = { schema: 1, startedAt: iso(), gameCommit: o.commit, device: o.device,
    productionURL: o.base, testMode: o.testMode, deadline: new Date(o.deadline).toISOString(),
    leaseExpires: new Date(o.lease).toISOString(), hardEndET: o['hard-end-et'] || '08:30',
    deviceMetadata: o['device-json'] ? JSON.parse(await readFile(o['device-json'], 'utf8')) : {},
    instrumentation: { raf: 'page RAF availability, not engine render throughput', longFrameThresholdMs: 50,
      targetMinimumCssPx: 44, analytics:'mg:global:analytics writes suppressed without changing existing value', network: 'local origin only; service workers bypassed during online measurements',
      firstNavigation: 'first runner visit, existing browser cache preserved; not a cold-cache claim' },
    results: [], cleanup: {}, status: 'working' };
  const save = async () => writeFile(resolve(o.dir, 'run.json'), JSON.stringify(run, null, 2));
  const writeResult = async r => { await writeFile(resolve(o.dir, `${r.game}.json`), JSON.stringify(r, null, 2)); await save(); };
  let cdp, targetId, current, stopReason, stopping = false;
  let watchdog;
  const checkDeadline = () => { if (stopping || Date.now() >= o.deadline) throw new Error(stopReason || 'Safety deadline reached'); };
  const hook = async (action, separate) => {
    checkDeadline();
    let argv;
    if (separate) argv = argvJSON(separate);
    else if (o['control-command']) argv = [o['control-command'], ...argvJSON(o['control-args'] || '[]'), action];
    else return null;
    if (!argv.length) throw new Error('Empty hook argv');
    const { stdout } = await execute(argv[0], argv.slice(1), { shell: false, timeout: Math.max(1, Math.min(8000, o.deadline - Date.now())), maxBuffer: 16384 });
    if (action === 'temperature') return temperatureValue(stdout);
    const result = JSON.parse(stdout); if (result?.ok !== true) throw new Error(`Control action ${action} did not return ok:true`);
    return result;
  };
  const thermal = async () => {
    let c;
    try { c = await hook('temperature', o['temperature-command']); }
    catch (e) { stopReason = `Temperature safety check failed: ${errorText(e)}`; stopping = true; throw new Error(stopReason); }
    const sample = { at: iso(), temperatureC: c, status: c === null ? 'skipped:no-temperature-command' : 'observed' };
    if (current) { current.temperatures.push(sample); await writeResult(current); }
    if (c !== null && c >= 42) { stopReason = 'Thermal abort: temperature >=42 C; parent must cool below 36 C'; stopping = true; throw new Error(stopReason); }
    run.latestTemperature = sample;
    return sample;
  };
  const evaluate = expression => { checkDeadline(); return cdp.evaluate(expression); };
  const ready = async (url, previousOrigin, timeout = 15000) => {
    const end = Math.min(Date.now() + timeout, o.deadline);
    while (Date.now() < end) {
      checkDeadline();
      try { if (await evaluate(`performance.timeOrigin !== ${JSON.stringify(previousOrigin)} && location.href.startsWith(${JSON.stringify(url)}) && document.readyState==='complete' && !!${canvasExpression}`)) return; } catch (e) { if (stopping) throw e; }
      await sleep(100);
    }
    const observed=await evaluate(`({url:location.href,ready:document.readyState,origin:performance.timeOrigin,previousOrigin:${JSON.stringify(previousOrigin)},
      viewport:[innerWidth,innerHeight],controller:navigator.serviceWorker?.controller?.scriptURL,
      canvas:[...document.querySelectorAll('canvas')].map(e=>({id:e.id,width:e.width,height:e.height,rect:e.getBoundingClientRect().toJSON()}))})`).catch(e=>({diagnosticError:errorText(e)}));
    throw new Error('Game readiness timeout (loaded document and canvas): '+JSON.stringify(observed));
  };
  const navigation = async (url, reload = false) => {
    const previousOrigin = await evaluate('performance.timeOrigin');
    const start = Date.now();
    const response = await cdp.send(reload ? 'Page.reload' : 'Page.navigate', reload ? { ignoreCache: false } : { url });
    if (response.errorText) throw new Error(response.errorText);
    // Reject prior document even when reloading the same route.
    await sleep(150); await ready(url, previousOrigin);
    return { wallToCanvasReadyMs: Date.now() - start, entry: await evaluate(`performance.getEntriesByType('navigation')[0]?.toJSON() || null`) };
  };
  const touch = async (points) => {
    for (let i = 0; i < points.length; i++) {
      checkDeadline();
      await cdp.send('Input.dispatchTouchEvent', { type: i === 0 ? 'touchStart' : 'touchMove', touchPoints: [{ x: points[i][0], y: points[i][1], id: 1, radiusX: 2, radiusY: 2, force: 1 }] });
      await sleep(40);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const canvasBox = () => evaluate(`(() => {const e=${canvasExpression};if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,cw:e.width,ch:e.height,vw:innerWidth,vh:innerHeight};})()`);
  const play = async game => {
    const b = await canvasBox(); if (!b || b.w <= 0 || b.h <= 0) throw new Error('No visible canvas');
    const at = (x,y) => [Math.max(1,Math.min(b.vw-2,b.x+b.w*x)), Math.max(1,Math.min(b.vh-2,b.y+b.h*y))];
    const before = await evaluate(stateExpression);
    const dragGames = ['bridge-race','crowd-runner','giant-runner','jelly-shift','makeover-run','parking-escape','satisfying-asmr','merge-games','brain-teaser'];
    let paths = dragGames.includes(game) ? [[at(.3,.5),at(.4,.55),at(.5,.6),at(.65,.5)]] : [[at(.2,.5)],[at(.5,.5)],[at(.8,.5)]];
    let inputPlan='E2E canvas smoke pattern';
    if(game==='water-sort') {
      const plan=await evaluate(`(() => {const g=window.__wsGame;return g?.state?.tubes&&g.renderer?(${waterSortPlan.toString()})(g.state.tubes,g.renderer.tubeScale,g.state.moves):null;})()`);
      if(plan) {paths=plan.points.map(([x,y])=>[[b.x+x*b.w/b.cw,b.y+y*b.h/b.ch]]);inputPlan={kind:'read-only tube layout: nonempty to empty',...plan};}
    } else if(game==='pull-the-pin') {
      const pin=await evaluate(`window.__ptpGame?.getState?.()?.pins?.find(p=>!p.removed) || null`);
      if(pin) {paths=[[[b.x+pin.x*b.w/b.cw,b.y+pin.y*b.h/b.ch]]];inputPlan='read-only first available pin position';}
    } else if(game==='save-the-character') {
      // renderer calculateLayout: 390x844 design, first choice at height-260+30.
      paths=[[[b.x+b.w*.5,b.y+b.h*(844-260+30)/844]]];inputPlan='renderer first choice center, live visible Phaser canvas';
    } else if(game==='bus-jam') {
      paths=[[[b.x+90*b.w/b.cw,b.y+150*b.h/b.ch]],[[b.x+150*b.w/b.cw,b.y+150*b.h/b.ch]]];
      inputPlan='first-board bus selection and adjacent boarding move, production regression coordinates';
    } else if(game==='brain-teaser') {
      paths=[[[b.x+195*b.w/b.cw,b.y+300*b.h/b.ch]]];
      inputPlan='first-board center cup, source level target bounds';
    }
    for (const path of paths) await touch(path);
    await sleep(game==='water-sort'?600:100);
    const after = await evaluate(stateExpression);
    return { at: iso(), protocol: 'Input.dispatchTouchEvent', gesture: dragGames.includes(game) ? 'canvas-drag' : 'canvas-taps',
      before, after, trustedTouchesObserved: (after?.trustedTouches || 0) > (before?.trustedTouches || 0),
      inputPlan, coordinateGeometry:{css:{x:b.x,y:b.y,width:b.w,height:b.h},intrinsic:{width:b.cw,height:b.ch}}, gameStateChanged:JSON.stringify(before?.gameState)!==JSON.stringify(after?.gameState),
      uiChanged: JSON.stringify(before?.ui) !== JSON.stringify(after?.ui),
      scrollOrZoomChanged: JSON.stringify(before?.scroll) !== JSON.stringify(after?.scroll),
      playFrameSample: {durationMs:(after?.ms||0)-(before?.ms||0),
        fps:after?.ms>before?.ms?(after.frames-before.frames)*1000/(after.ms-before.ms):null,
        longFrames:(after?.longFrames||0)-(before?.longFrames||0)},
      gameplayOutcome: 'not asserted; gestures follow E2E input patterns; UI delta and touch delivery recorded' };
  };
  const snapshot = async (r, label, mode) => {
    const layout = await evaluate(layoutExpression);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const name = `${r.game}-${label}.png`; await writeFile(resolve(o.dir, name), Buffer.from(data, 'base64'));
    r.layouts.push({ label, mode, at: iso(), screenshot: name, ...layout }); await writeResult(r);
  };
  const sample = async () => {
    const state = await evaluate(stateExpression);
    const heap = await cdp.send('Runtime.getHeapUsage').catch(e => ({ skipped: errorText(e) }));
    return { at: iso(), elapsedSeconds: (Date.now() - current.soakStartedMs) / 1000, ...state, heap };
  };
  const closeOwned = async () => {
    if (!cdp) return;
    cdp.deadline = Infinity;
    try { await cdp.send('Page.close', {}, 1500); run.cleanup.targetClose = 'Page.close requested for owned page'; }
    catch (e) { run.cleanup.targetClose = `unconfirmed: ${errorText(e)}; parent must close recorded target ID`; }
    cdp.disconnect(); run.cleanup.disconnected = true;
  };
  const signalHandler = () => { stopReason = 'Interrupted by signal'; stopping = true; cdp?.rejectPending(stopReason); };
  process.once('SIGINT', signalHandler); process.once('SIGTERM', signalHandler);
  try {
    await save(); await thermal();
    ({ cdp, targetId } = await connectOwned(o)); run.ownedTargetId = targetId; await save();
    watchdog = setTimeout(() => { stopReason = 'Safety deadline reached'; stopping = true; void closeOwned(); }, Math.max(1, o.deadline - Date.now()));
    const phase = () => current?.phase || 'setup';
    cdp.onError = e => { if (current) current.errors.push({ kind: 'protocol-handler', phase:phase(), message: errorText(e), at: iso() }); };
    cdp.on('Runtime.exceptionThrown', e => { if (current) current.errors.push({ kind: 'runtime', phase:phase(), at: iso(), details: e.exceptionDetails }); });
    cdp.on('Runtime.consoleAPICalled', e => { if (current && ['error','warning','assert'].includes(e.type)) current.errors.push({ kind: 'console', phase:phase(), at: iso(), type: e.type, args: e.args }); });
    cdp.on('Log.entryAdded', e => { if (current && ['error','warning'].includes(e.entry.level)) current.errors.push({ kind: 'log', phase:phase(), at: iso(), entry: e.entry }); });
    let offline = false;
    cdp.on('Fetch.requestPaused', async e => {
      const allowed = requestAllowed(e.request.url, o.origin) && !offline;
      if (!allowed && current) { current.blockedRequests.count++; if (current.blockedRequests.examples.length < 50) current.blockedRequests.examples.push({ url:e.request.url, offline }); }
      await cdp.send(allowed ? 'Fetch.continueRequest' : 'Fetch.failRequest', allowed ? { requestId: e.requestId } : { requestId: e.requestId, errorReason: 'BlockedByClient' });
    });
    await cdp.send('Page.enable'); await cdp.send('Runtime.enable'); await cdp.send('Log.enable'); await cdp.send('Network.enable');
    await cdp.send('Network.setBypassServiceWorker', { bypass: true });
    await cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${instrument.toString()})();` });
    run.chrome = await evaluate(`({userAgent:navigator.userAgent,platform:navigator.platform,language:navigator.language,deviceMemory:navigator.deviceMemory,hardwareConcurrency:navigator.hardwareConcurrency})`);
    for (const game of allGames) {
      const r = { schema:1, game, device:o.device, deviceMetadata:run.deviceMetadata, chrome:run.chrome, gameCommit:o.commit, productionURL:new URL(`${game}/`,o.base).href,
        testMode:o.testMode, status:'incomplete', errors:[], phase:'setup', checks:{}, layouts:[], samples:[], temperatures:[], inputs:[], blockedRequests:{count:0,examples:[]}, startedAt:iso() };
      run.results.push(r); current = r;
      if (!selected.includes(game) || stopping || Date.now() >= o.deadline) {
        r.status = 'skipped'; r.reason = !selected.includes(game) ? 'not selected in this lease' : stopReason || 'safety deadline'; await writeResult(r); continue;
      }
      try {
        await thermal();
        await hook('portrait', o['orientation-command'] ? JSON.stringify([...argvJSON(o['orientation-command']),'portrait']) : undefined);
        r.phase='navigation';
        r.navigation = { first: await navigation(r.productionURL), repeat: await navigation(r.productionURL, true) };
        await snapshot(r,'initial','physical-current');
        r.phase='scripted-play';
        r.inputs.push(await play(game));
        r.audio = { beforeFirstGesture:r.inputs[0]?.before?.audio, afterFirstGesture: await evaluate(`window.__phoneMeasurement.contexts.map(c=>({state:c.state,sampleRate:c.sampleRate}))`), audibility:'unobserved: human listening required' };
        // Sample 0 follows warm-up; 15-minute default soak then compares this baseline.
        r.phase='soak';
        r.soakStartedMs = Date.now(); r.samples.push(await sample()); await writeResult(r);
        const soakEnd = r.soakStartedMs + o.seconds * 1000;
        let nextSample = r.soakStartedMs + 60000, nextInput = Date.now() + 10000;
        while (Date.now() < soakEnd) {
          checkDeadline();
          await sleep(Math.min(500,Math.max(1,soakEnd-Date.now())));
          if (Date.now() >= nextSample) { await thermal(); r.samples.push(await sample()); await writeResult(r); nextSample += 60000; }
          if (Date.now() >= nextInput) {
            // Retry/restart only game-local controls, never links, share, account or browser UI.
            const button = await evaluate(`(() => {
              const choices=document.querySelectorAll('.mg-retry-overlay.mg-visible [data-action="retry"],.overlay.active #btn-replay,#overlay:not(.hidden) #overlay-retry,#btn-restart,#reset-btn');
              for(const e of choices){const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
                if(r.width&&r.height&&r.y>=0&&r.bottom<=innerHeight&&document.elementFromPoint(x,y)?.closest('button')===e)
                  return {x,y,id:e.id,action:e.dataset.action};}
              return null;
            })()`);
            if (button) { await touch([[button.x,button.y]]); (r.restarts ||= []).push({at:iso(),...button}); }
            r.inputs.push(await play(game)); nextInput = Date.now() + 10000;
          }
        }
        r.samples.push(await sample());
        r.soakSecondsObserved = (Date.now() - r.soakStartedMs)/1000;
        const first=r.samples[0], last=r.samples.at(-1);
        r.drift = { heapUsedBytes:typeof last.heap?.usedSize==='number'&&typeof first.heap?.usedSize==='number'?last.heap.usedSize-first.heap.usedSize:null,
          fpsFirstCumulative:first.fps,fpsLastCumulative:last.fps,
          intervals:r.samples.slice(1).map((s,i)=>({from:r.samples[i].at,to:s.at,fps:s.ms>r.samples[i].ms?(s.frames-r.samples[i].frames)*1000/(s.ms-r.samples[i].ms):null,longFrames:s.longFrames-r.samples[i].longFrames})) };
        r.checks.soak = !o.testMode && r.soakSecondsObserved >= 900 ? 'observed' : 'incomplete:test-mode or short soak';
        r.phase='layout';
        for (const orientation of ['portrait','landscape']) {
          const physical = await hook(orientation, o['orientation-command'] ? JSON.stringify([...argvJSON(o['orientation-command']),orientation]) : undefined);
          if (!physical) {
            await cdp.send('Emulation.setDeviceMetricsOverride', { width:orientation==='portrait'?390:844,height:orientation==='portrait'?844:390,deviceScaleFactor:1,mobile:true,
              screenOrientation:{type:orientation==='portrait'?'portraitPrimary':'landscapePrimary',angle:orientation==='portrait'?0:90} });
          }
          await sleep(250); await snapshot(r,orientation,physical?'physical-hook-requested:verify-screen-fields':'CDP-emulated');
        }
        await cdp.send('Emulation.clearDeviceMetricsOverride');
        await hook('portrait', o['orientation-command'] ? JSON.stringify([...argvJSON(o['orientation-command']),'portrait']) : undefined);
        if (o['control-command'] || o['font-command']) {
          await hook('large-text',o['font-command'] ? JSON.stringify([...argvJSON(o['font-command']),'large-text']) : undefined);
          try { await sleep(250); await snapshot(r,'large-text','physical-hook-requested'); r.checks.largeText='observed screenshot; wrapper action, font scale not independently measured'; }
          finally { await hook('normal-text',o['font-command'] ? JSON.stringify([...argvJSON(o['font-command']),'normal-text']) : undefined); }
        } else r.checks.largeText='skipped:no control hook';
        // Native fullscreen changes Android Chrome's actual viewport and hides
        // its address bar. This is a measurement gesture, not a game affordance.
        // Keep a normal-browser screenshot and always leave fullscreen again.
        r.phase='browser-chrome-layout';
        r.browserChrome = { normal: await evaluate(`({fullscreen:!!document.fullscreenElement,width:innerWidth,height:innerHeight,scale:visualViewport?.scale})`) };
        await snapshot(r,'browser-chrome-shown','physical-browser-normal');
        try {
          const point = await evaluate(`(() => {
            window.__phoneFullscreen = {requested:false};
            document.addEventListener('touchend', () => {
              window.__phoneFullscreen.requested=true;
              document.documentElement.requestFullscreen().catch(e=>{window.__phoneFullscreen.error=String(e)});
            }, {once:true,capture:true});
            const e=document.querySelector('.game-stats,.game-header');
            const b=e?.getBoundingClientRect();
            return {x:innerWidth/2,y:b&&b.bottom>0?Math.max(2,Math.min(innerHeight-2,b.y+b.height/2)):30};
          })()`);
          await touch([[point.x,point.y]]); await sleep(600);
          r.browserChrome.hidden = await evaluate(`({fullscreen:!!document.fullscreenElement,width:innerWidth,height:innerHeight,scale:visualViewport?.scale,attempt:window.__phoneFullscreen})`);
          if(r.browserChrome.hidden.fullscreen) {
            await snapshot(r,'browser-chrome-hidden','physical-native-fullscreen:instrumented-trusted-gesture');
            r.checks.addressBar='observed normal browser and native fullscreen screenshots; collapse-on-scroll not asserted';
          } else r.checks.addressBar='incomplete:native fullscreen request did not hide browser chrome';
        } finally {
          await evaluate(`document.fullscreenElement?document.exitFullscreen().then(()=>true):false`).catch(e=>{r.browserChrome.restoreError=errorText(e)});
          await sleep(300);
        }
        r.phase='background-audio';
        if (o['control-command'] || o['background-command']) {
          r.audio.beforeBackground = await evaluate(stateExpression);
          await hook('background',o['background-command'] ? JSON.stringify([...argvJSON(o['background-command']),'background']) : undefined);
          try { r.audio.background = await evaluate(stateExpression); await sleep(300); }
          finally { await hook('foreground',o['background-command'] ? JSON.stringify([...argvJSON(o['background-command']),'foreground']) : undefined); }
          r.inputs.push(await play(game)); r.audio.afterForegroundGesture=await evaluate(stateExpression);
          r.audio.visibilityEvidence = backgroundVisibility(r.audio.beforeBackground, r.audio.background, r.audio.afterForegroundGesture);
          r.checks.backgroundResume = r.audio.visibilityEvidence.hiddenObserved && r.audio.visibilityEvidence.foregroundObserved
            ? 'observed hidden/visible transition and audio states; inspect audio arrays' : 'incomplete:background or foreground visibility not observed';
        } else r.checks.backgroundResume='skipped:no physical background hook';
        r.phase='offline';
        if(o['control-command']) {
          let disconnected=false;
          try {
            // The inspected worker only fetches this isolated local origin.
            // Remove this lease's ADB reverse rule to test cached offline play
            // without touching Wi-Fi, cellular, accounts or another app.
            await cdp.send('Network.setBypassServiceWorker',{bypass:false});
            await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
            await navigation(r.productionURL,true);
            const sw = await evaluate(`(async()=>{
              if(!('serviceWorker' in navigator))return {supported:false,controlled:false};
              await Promise.race([navigator.serviceWorker.ready,new Promise(resolve=>setTimeout(resolve,4000))]);
              return {supported:true,controlled:!!navigator.serviceWorker.controller,scriptURL:navigator.serviceWorker.controller?.scriptURL};
            })()`);
            if(!sw.controlled) r.offline={...sw,status:'incomplete:service worker did not control warm reload'};
            else if(new URL(sw.scriptURL).origin!==o.origin) throw new Error('Offline worker origin mismatch');
            else {
              // A second controlled visit caches the document and its assets.
              await navigation(r.productionURL,true); await sleep(500);
              const proof=await hook('offline'); disconnected=true;
              if(proof?.originDisconnected!==true)throw new Error('Offline hook did not prove origin disconnection');
              try {
                await navigation(r.productionURL,true);
                r.offline={...sw,status:'observed:service-worker reload with origin tunnel absent and HTTP cache disabled',proof,state:await evaluate(stateExpression)};
                r.offline.input=await play(game);
              } catch(e) {r.offline={...sw,status:'failed:registered offline reload unavailable',reason:errorText(e),proof};}
            }
          } finally {
            if(disconnected) await hook('online');
            await cdp.send('Network.setCacheDisabled',{cacheDisabled:false});
            await cdp.send('Network.setBypassServiceWorker',{bypass:true});
          }
        } else {
          const sw = await evaluate(`({supported:'serviceWorker' in navigator,controlled:!!navigator.serviceWorker?.controller})`);
          if(sw.controlled)r.offline={...sw,status:'skipped:physical origin disconnection hook required'};
          else {
            offline=true;
            try {await navigation(r.productionURL,true);r.offline={...sw,status:'observed:reload with target HTTP requests blocked',state:await evaluate(stateExpression)};}
            catch(e){r.offline={...sw,status:'incomplete:no physical origin disconnection hook',reason:errorText(e)};}
            finally{offline=false;}
          }
        }
        r.checks.addressBar ||= 'incomplete:not reached';
        r.checks.canvasTargets='skipped:canvas internal target bounds not exposed; DOM target measurements recorded';
        r.checks.systemBackGesture=r.inputs.every(i=>i.before?.url===i.after?.url)
          ? 'observed no unintended navigation during scripted touches; system edge gesture not attempted'
          : 'incomplete:URL changed during scripted touches';
        r.checks.temperature=r.temperatures.every(t=>t.temperatureC!==null)?'observed':'skipped:no temperature command';
        r.phase='complete';
        r.status=o.testMode?'incomplete-test-mode':'measured';
      } catch(e) {
        r.reason=errorText(e); r.status='incomplete';
        if(!stopping&&Date.now()+3000<o.deadline)await snapshot(r,'incomplete-'+r.phase,'failure-observation').catch(()=>{});
        if (stopping || Date.now()>=o.deadline || /temperature|Celsius|Control action|CDP disconnected/i.test(r.reason)) { stopReason ||= r.reason; stopping=true; }
      } finally {
        r.finishedAt=iso();
        for (const check of ['soak','largeText','backgroundResume','addressBar','canvasTargets','systemBackGesture','temperature']) r.checks[check] ||= 'incomplete:not reached';
        await writeResult(r);
      }
    }
    run.status = stopping||run.results.some(r=>r.status==='incomplete')?'incomplete':o.testMode?'incomplete-test-mode':'measured';
  } catch(e) { run.status='incomplete'; run.reason=errorText(e); stopReason ||= run.reason; }
  finally {
    clearTimeout(watchdog); await closeOwned();
    process.removeListener('SIGINT',signalHandler); process.removeListener('SIGTERM',signalHandler);
    for (const game of allGames) if (!run.results.some(r=>r.game===game)) {
      const r={schema:1,game,device:o.device,gameCommit:o.commit,status:'skipped',reason:stopReason||'run ended before game',checks:{all:'incomplete:not reached'}};
      run.results.push(r); await writeResult(r);
    }
    run.finishedAt=iso(); run.stopReason=stopReason; run.cleanup.settings='parent wrapper must restore saved settings, launcher, locks and ports'; await save();
  }
  return run;
}

async function selfTest() {
  const assert = await import('node:assert/strict');
  const { test } = await import('node:test');
  await test('argument and safety validation reject unsafe or misleading runs',()=>{
    const now=Date.parse('2026-12-13T03:00:00Z');
    const base={cdp:'http://127.0.0.1:9222',url:'http://localhost:4173',commit:'a'.repeat(40),device:'a16','evidence-dir':'/tmp/evidence-v1','lease-expires':'2026-12-13T03:55:00Z'};
    assert.equal(validate(base,now).seconds,900);
    assert.throws(()=>validate({...base,'soak-seconds':'1'},now),/900/);
    assert.equal(validate({...base,'test-mode':true,'soak-seconds':'1'},now).testMode,true);
    assert.throws(()=>validate({...base,'lease-expires':'2026-12-13T04:01:00Z'},now),/Lease/);
    assert.throws(()=>validate({...base,'page-ws':'ws://localhost/devtools/page/x'},now),/target-id/);
    assert.throws(()=>parseArgs(['--unknown','x']),/Unknown/);
    assert.throws(()=>argvJSON('["echo",1]'),/array/);
  });
  await test('thermal threshold and local routing use real values, exact origin',()=>{
    assert.equal(temperatureValue('{"temperatureC":42}'),42);
    assert.equal(temperatureValue('35.5'),35.5);
    assert.throws(()=>temperatureValue('null'),/Invalid/);
    assert.throws(()=>temperatureValue('"42"'),/Invalid/);
    assert.equal(requestAllowed('http://localhost:4173/game/','http://localhost:4173'),true);
    for(const url of ['https://analytics.test/a','http://localhost:41730/','http://localhost:4173.evil/','data:text/plain,x']) assert.equal(requestAllowed(url,'http://localhost:4173'),false);
  });
  await test('ET hard end respects standard and daylight time and lease safety margin',()=>{
    assert.equal(new Date(hardEnd(Date.parse('2026-12-13T03:00Z'))).toISOString(),'2026-12-13T13:30:00.000Z');
    assert.equal(new Date(hardEnd(Date.parse('2026-07-13T03:00Z'))).toISOString(),'2026-07-13T12:30:00.000Z');
  });
  await test('owned page websocket connects without any discovery and identity mismatch fails',async()=>{
    const seen=[];
    const result=await connectOwned({'page-ws':'ws://localhost:9222/devtools/page/owned','target-id':'owned',deadline:Infinity},async url=>{seen.push(url);return {fake:true};});
    assert.equal(result.targetId,'owned');assert.deepEqual(seen,['ws://localhost:9222/devtools/page/owned']);
    await assert.rejects(connectOwned({'page-ws':'ws://localhost/devtools/page/unowned','target-id':'owned'}),/exactly/);
  });
  await test('background evidence detects hidden history between samples without reusing older transitions',()=>{
    const before={visibilitySequence:3};
    const after={visibility:'visible',visibilitySequence:5,visibilityHistory:[{sequence:3,state:'visible'},{sequence:4,state:'hidden'},{sequence:5,state:'visible'}]};
    assert.equal(backgroundVisibility(before,{visibility:'visible'},after).hiddenObserved,true);
    assert.equal(backgroundVisibility({visibilitySequence:5},{visibility:'visible'},after).hiddenObserved,false);
    assert.equal(backgroundVisibility(before,{visibility:'visible'},{visibility:'visible'}).hiddenObserved,false);
  });
  await test('Water Sort plans hit source and empty tube using actual state segments and renderer scale',()=>{
    const tubes=[{segments:['red','blue']},{segments:['blue','red']},{segments:[]}];
    const original=JSON.stringify(tubes);const p=waterSortPlan(tubes,.6,0);
    assert.deepEqual([p.from,p.to],[0,2]);assert.equal(JSON.stringify(tubes),original);
    assert.equal(p.points[0][1],70);assert.ok(p.points[1][0]>p.points[0][0]);
    assert.equal(waterSortPlan([{segments:['red']}],1,0),null);
  });
  await test('thermal abort at exactly 42 C writes all skipped games without connecting',async()=>{
    const { mkdtemp, rm } = await import('node:fs/promises');
    const scratch=await mkdtemp('/home/coding/scratch/phone-runner-regression-');
    try {
      const o=validate({cdp:'http://127.0.0.1:1',url:'http://localhost:4173',commit:'a'.repeat(40),device:'fixture',
        'evidence-dir':`${scratch}/v1`,'lease-expires':new Date(Date.now()+120000).toISOString(),
        'temperature-command':JSON.stringify([process.execPath,'-e','console.log(42)'])});
      const result=await run(o);
      assert.equal(result.status,'incomplete');assert.match(result.reason,/Thermal abort/);
      assert.equal(result.results.length,13);assert.ok(result.results.every(g=>g.status==='skipped'));
      assert.equal(result.ownedTargetId,undefined);
    } finally {await rm(scratch,{recursive:true,force:true});}
  });
  await test('instrument suppresses only analytics writes and creates no audio context',async()=>{
    const {runInNewContext}=await import('node:vm');
    class FakeStorage {values=new Map();setItem(k,v){this.values.set(k,v);}}
    const window={},listeners={};const document={visibilityState:'visible',addEventListener(name,fn){listeners[name]=fn;}};
    const sandbox={window,Storage:FakeStorage,document,requestAnimationFrame(){},
      PerformanceObserver:class {observe(){}}};
    runInNewContext(`(${instrument.toString()})()`,sandbox);
    const store=new FakeStorage();store.setItem('mg:global:analytics','synthetic');store.setItem('progress','kept');
    assert.equal(store.values.has('mg:global:analytics'),false);assert.equal(store.values.get('progress'),'kept');
    assert.equal(window.__phoneMeasurement.contexts.length,0);
    document.visibilityState='hidden';listeners.visibilitychange();
    document.visibilityState='visible';listeners.visibilitychange();
    assert.equal(window.__phoneMeasurement.visibilityHistory.at(-2).state,'hidden');
    for(let i=0;i<70;i++)listeners.visibilitychange();
    assert.equal(window.__phoneMeasurement.visibilityHistory.length,64);
    assert.equal(window.__phoneMeasurement.visibilitySequence,72);
  });
  await test('CDP correlates replies and disconnect rejects pending operations',async()=>{
    class Fake extends EventTarget { sent=[]; send(s){this.sent.push(JSON.parse(s));} close(){} }
    const ws=new Fake(),cdp=new CDP(ws);const p=cdp.send('Page.enable');
    ws.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({id:ws.sent[0].id,result:{ok:true}})}));
    assert.deepEqual(await p,{ok:true});
    const pending=cdp.send('Runtime.enable');cdp.disconnect();await assert.rejects(pending,/disconnected/);
    assert.deepEqual(ws.sent.map(m=>m.method),['Page.enable','Runtime.enable']);
  });
}
const help = `Usage: node scripts/phone-runner.mjs --page-ws ws://HOST/devtools/page/ID --target-id ID
  (or --cdp http://HOST:PORT, creates a new owned page via PUT /json/new)
  --url PRODUCTION_LOCAL_URL --commit FULL_SHA --device ID --evidence-dir NEW_VERSIONED_DIRECTORY
  --lease-expires ISO_TIMESTAMP [--hard-end-et 08:30] [--games water-sort,bus-jam]
  [--temperature-command '["/path/program","arg"]']
  [--control-command /path/program --control-args '["fixed-arg"]']
  [--device-json metadata.json] [--soak-seconds 900] [--test-mode --soak-seconds 2]
  --self-test runs small regression checks without browser or phone. See docs/phone-runner.md.`;
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const options=parseArgs(process.argv.slice(2));
    if(options.help) console.log(help);
    else if(options['self-test']) await selfTest();
    else {const result=await run(validate(options));console.log(JSON.stringify({status:result.status,evidence:options['evidence-dir']}));if(result.status!=='measured')process.exitCode=2;}
  } catch(e) {console.error(errorText(e));process.exitCode=1;}
}
