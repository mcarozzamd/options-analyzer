/* Options & Plan — Unified Options Lab + Private Local Family Plan PWA.
 * Zero private household data or API keys are stored in this public code.
 */
"use strict";

const MS_DAY = 86400000;
const YEAR_MS = MS_DAY * 365;
const TAB_KEY = "op_active_tab_v1";
const STRATEGIES_KEY = "op_saved_strategies_v1";

const PRESET_OPTIONS = [
  { value: "sample-calendar", label: "Sample · 90/60 Call Calendar (Demo)" },
  { value: "sample-vertical", label: "Sample · Bull Call Vertical (Demo)" },
  { value: "sample-putcredit", label: "Sample · Put Credit Spread (Demo)" },
  { value: "sample-diagonal", label: "Sample · Call Diagonal Spread (Demo)" },
  { value: "blank", label: "Blank leg (start from scratch)" },
];

const PRESET_NOTE =
  "Generic educational demo presets (illustrative $100 underlying). Enter any ticker, expiration, and strike, then tap Fetch to pull delayed CBOE quotes, IV, and Greeks with no key — or use a saved MarketData.app key, or type your own fills offline.";

function uid() {
  return Math.random().toString(36).slice(2, 10);
}

function futureDateYMD(daysAhead) {
  const dt = new Date(Date.now() + daysAhead * MS_DAY);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Hours ET is behind UTC on calendar date (EDT=4, EST=5). */
function etOffsetHours(y, m, d) {
  const dtMarch = new Date(Date.UTC(y, 2, 1));
  let secondSunMarch = 1 + ((7 - dtMarch.getUTCDay()) % 7);
  secondSunMarch += 7;
  const dtNov = new Date(Date.UTC(y, 10, 1));
  const firstSunNov = 1 + ((7 - dtNov.getUTCDay()) % 7);
  const day = Date.UTC(y, m - 1, d);
  const dstStart = Date.UTC(y, 2, secondSunMarch);
  const dstEnd = Date.UTC(y, 10, firstSunNov);
  return day >= dstStart && day < dstEnd ? 4 : 5;
}

/** Option expiration = 4:00 PM America/New_York on the listed date. */
function expiryMs(ymd) {
  const p = String(ymd || "").trim().split("-");
  if (p.length !== 3) return NaN;
  const y = Number(p[0]);
  const m = Number(p[1]);
  const d = Number(p[2]);
  if (!y || !m || !d) return NaN;
  const off = etOffsetHours(y, m, d);
  return Date.UTC(y, m - 1, d, 16 + off, 0, 0);
}

function formatYMD(ms) {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${mo}-${d}`;
}

function formatStamp(ms) {
  try {
    return new Date(ms).toLocaleString("en-US", {
      timeZone: "America/Chicago",
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }) + " CT";
  } catch {
    return new Date(ms).toISOString();
  }
}

function yearsBetween(fromMs, toMs) {
  return (toMs - fromMs) / YEAR_MS;
}

function erf(x) {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const p = 0.3275911;
  const t = 1 / (1 + p * ax);
  const y = 1 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-ax * ax);
  return sign * y;
}

function normCdf(x) {
  return 0.5 * (1 + erf(x / Math.SQRT2));
}

function normPdf(x) {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

/** European Black-Scholes. Theta $/calendar-day; vega & rho $ per 1 pt. */
function blackScholes(S, K, T, r, sigma, isCall) {
  if (!(S > 0) || !(K > 0) || !(sigma >= 0) || !Number.isFinite(T)) {
    return { price: 0, delta: 0, gamma: 0, theta: 0, vega: 0, rho: 0 };
  }
  if (T <= 1e-10 || sigma < 1e-8) {
    const intrinsic = isCall ? Math.max(S - K, 0) : Math.max(K - S, 0);
    let delta = 0;
    if (isCall) delta = S > K ? 1 : S < K ? 0 : 0.5;
    else delta = S < K ? -1 : S > K ? 0 : -0.5;
    return { price: intrinsic, delta, gamma: 0, theta: 0, vega: 0, rho: 0 };
  }
  const sqrtT = Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r + 0.5 * sigma * sigma) * T) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  const disc = Math.exp(-r * T);
  const nd1 = normCdf(d1);
  const price = isCall
    ? S * nd1 - K * disc * normCdf(d2)
    : K * disc * normCdf(-d2) - S * normCdf(-d1);
  const delta = isCall ? nd1 : nd1 - 1;
  const gamma = normPdf(d1) / (S * sigma * sqrtT);
  const vega = (S * normPdf(d1) * sqrtT) / 100;
  const theta = isCall
    ? (-(S * normPdf(d1) * sigma) / (2 * sqrtT) - r * K * disc * normCdf(d2)) / 365
    : (-(S * normPdf(d1) * sigma) / (2 * sqrtT) + r * K * disc * normCdf(-d2)) / 365;
  const rho = isCall
    ? (K * T * disc * normCdf(d2)) / 100
    : (-K * T * disc * normCdf(-d2)) / 100;
  return { price, delta, gamma, theta, vega, rho };
}

function implyVol(S, K, T, r, isCall, target) {
  if (!(S > 0) || !(K > 0) || !(T > 0) || !(target >= 0)) return null;
  const intrinsic = isCall ? Math.max(S - K, 0) : Math.max(K - S, 0);
  if (target < intrinsic - 1e-6) return null;
  if (Math.abs(target - intrinsic) < 1e-6) return 0;
  let lo = 1e-6;
  let hi = 5;
  const hiPrice = blackScholes(S, K, T, r, hi, isCall).price;
  if (target > hiPrice) return hi;
  for (let i = 0; i < 80; i++) {
    const mid = 0.5 * (lo + hi);
    const p = blackScholes(S, K, T, r, mid, isCall).price;
    if (p > target) hi = mid;
    else lo = mid;
  }
  return 0.5 * (lo + hi);
}

function legSignedQty(leg) {
  const q = Math.max(0, Number(leg.qty) || 0);
  return leg.side === "buy" ? q : -q;
}

function legIvRaw(leg, globalIv) {
  const raw = String(leg.iv ?? "").trim();
  if (raw === "") return globalIv;
  const v = Number(raw);
  return Number.isFinite(v) && v >= 0 ? v / 100 : globalIv;
}

function effectiveIv(leg, globalIv, ivShiftPts) {
  return Math.max(1e-6, legIvRaw(leg, globalIv) + ivShiftPts / 100);
}

function optionValueAt(leg, S, evalMs, r, globalIv, ivShiftPts) {
  const exp = expiryMs(leg.expiration);
  if (!Number.isFinite(exp)) return 0;
  const isCall = leg.right === "call";
  const K = Number(leg.strike) || 0;
  if (evalMs >= exp - 1e-6) {
    return isCall ? Math.max(S - K, 0) : Math.max(K - S, 0);
  }
  const T = yearsBetween(evalMs, exp);
  return blackScholes(S, K, T, r, effectiveIv(leg, globalIv, ivShiftPts), isCall).price;
}

function positionPL(legs, S, evalMs, r, globalIv, ivShiftPts) {
  let pl = 0;
  for (const leg of legs) {
    const signed = legSignedQty(leg);
    if (signed === 0) continue;
    const val = optionValueAt(leg, S, evalMs, r, globalIv, ivShiftPts);
    const entry = Number(leg.entry) || 0;
    pl += signed * 100 * (val - entry);
  }
  return pl;
}

function netDebitCredit(legs) {
  let net = 0;
  for (const leg of legs) net += legSignedQty(leg) * (Number(leg.entry) || 0);
  return net;
}

function firstExpirationMs(legs) {
  let min = null;
  for (const leg of legs) {
    const ms = expiryMs(leg.expiration);
    if (!Number.isFinite(ms)) continue;
    if (min === null || ms < min) min = ms;
  }
  return min;
}

function lastExpirationMs(legs) {
  let max = null;
  for (const leg of legs) {
    const ms = expiryMs(leg.expiration);
    if (!Number.isFinite(ms)) continue;
    if (max === null || ms > max) max = ms;
  }
  return max;
}

function netCallQty(legs) {
  let n = 0;
  for (const leg of legs) {
    if (leg.right !== "call") continue;
    n += legSignedQty(leg);
  }
  return n;
}

function findBreakevens(xs, ys) {
  const bes = [];
  for (let i = 1; i < xs.length; i++) {
    const y0 = ys[i - 1];
    const y1 = ys[i];
    if (!Number.isFinite(y0) || !Number.isFinite(y1)) continue;
    if (y0 === 0) {
      if (bes.length === 0 || Math.abs(bes[bes.length - 1] - xs[i - 1]) > 1e-6) {
        bes.push(xs[i - 1]);
      }
      continue;
    }
    if (y0 * y1 < 0) {
      const t = y0 / (y0 - y1);
      bes.push(xs[i - 1] + t * (xs[i] - xs[i - 1]));
    }
  }
  return bes;
}

function money(n) {
  const abs = Math.abs(Number(n) || 0);
  const core = abs.toLocaleString("en-US", { maximumFractionDigits: 0, minimumFractionDigits: 0 });
  if (n < 0) return `($${core})`;
  if (n > 0) return `$${core}`;
  return "$0";
}

function moneyExact(n) {
  const v = Number(n) || 0;
  const abs = Math.abs(v);
  const core = abs.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
  return v < 0 ? `-$${core}` : `$${core}`;
}

function moneyCompact(n) {
  const v = Number(n) || 0;
  const abs = Math.abs(v);
  const sign = v < 0 ? "-" : "";
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(0)}k`;
  return `${sign}$${abs.toFixed(0)}`;
}

function moneySigned(n) {
  const sign = n > 0 ? "+" : n < 0 ? "−" : "";
  return `${sign}$${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

function fmtNum(n, d) {
  if (!Number.isFinite(n)) return "—";
  return n.toFixed(d);
}

function blankLeg() {
  return {
    id: uid(),
    side: "buy",
    qty: 1,
    right: "call",
    strike: 100,
    expiration: futureDateYMD(60),
    entry: 5.0,
    iv: "",
    quote: null,
  };
}

function presetSpot(id) {
  if (id === "blank") return null;
  return "100";
}

function presetTicker(id) {
  if (id === "blank") return null;
  return "DEMO";
}

function presetLegs(id) {
  const d30 = futureDateYMD(30);
  const d60 = futureDateYMD(60);
  const d90 = futureDateYMD(90);
  if (id === "blank") return [blankLeg()];
  if (id === "sample-vertical") {
    return [
      { id: uid(), side: "buy", qty: 1, right: "call", strike: 100, expiration: d60, entry: 6.2, iv: "35", quote: null },
      { id: uid(), side: "sell", qty: 1, right: "call", strike: 110, expiration: d60, entry: 2.4, iv: "35", quote: null },
    ];
  }
  if (id === "sample-putcredit") {
    return [
      { id: uid(), side: "sell", qty: 1, right: "put", strike: 95, expiration: d30, entry: 2.3, iv: "38", quote: null },
      { id: uid(), side: "buy", qty: 1, right: "put", strike: 85, expiration: d30, entry: 0.7, iv: "40", quote: null },
    ];
  }
  if (id === "sample-diagonal") {
    return [
      { id: uid(), side: "buy", qty: 1, right: "call", strike: 95, expiration: d90, entry: 10.6, iv: "34", quote: null },
      { id: uid(), side: "sell", qty: 1, right: "call", strike: 105, expiration: d30, entry: 2.2, iv: "36", quote: null },
    ];
  }
  // default: sample-calendar
  return [
    { id: uid(), side: "sell", qty: 1, right: "call", strike: 100, expiration: d60, entry: 5.9, iv: "36", quote: null },
    { id: uid(), side: "buy", qty: 1, right: "call", strike: 100, expiration: d90, entry: 7.3, iv: "35", quote: null },
  ];
}

function probAbove(spot, K, T, r, sig) {
  if (K <= 0) return 1;
  if (!(spot > 0) || !(T > 0) || !(sig > 0)) return spot > K ? 1 : 0;
  const d2 = (Math.log(spot / K) + (r - 0.5 * sig * sig) * T) / (sig * Math.sqrt(T));
  return normCdf(d2);
}

function analyzeExtremes(legs, expAt, r, globalIv, ivShiftPts) {
  const strikes = legs.map((l) => Number(l.strike) || 0).filter((k) => k > 0);
  const maxK = strikes.length ? Math.max(...strikes) : 100;
  const hi = Math.max(maxK * 3, 200);
  const n = 401;
  const xsS = [];
  const ysS = [];
  let maxPnum = -Infinity;
  let maxLnum = Infinity;
  for (let i = 0; i < n; i++) {
    const S = (hi * i) / (n - 1);
    const pl = positionPL(legs, S, expAt, r, globalIv, ivShiftPts);
    xsS.push(S);
    ysS.push(pl);
    if (pl > maxPnum) maxPnum = pl;
    if (pl < maxLnum) maxLnum = pl;
  }
  const nc = netCallQty(legs);
  const unlimitedProfit = nc > 0;
  const unlimitedLoss = nc < 0;
  return {
    maxP: unlimitedProfit ? "unlimited" : money(maxPnum),
    maxL: unlimitedLoss ? "unlimited" : money(maxLnum),
    maxPnum,
    maxLnum,
    xs: xsS,
    ys: ysS,
  };
}

function profitProbability(bes, sampleXs, sampleYs, spot, T, r, sig) {
  const edges = [0, ...bes.filter((b) => b > 0).sort((a, b) => a - b), Infinity];
  let profit = 0;
  const labels = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const a = edges[i];
    const b = edges[i + 1];
    const mid = b === Infinity ? (Number.isFinite(a) ? a * 1.5 + 1 : 1) : 0.5 * (a + b);
    let pl = 0;
    let best = Infinity;
    for (let j = 0; j < sampleXs.length; j++) {
      const dist = Math.abs(sampleXs[j] - mid);
      if (dist < best) { best = dist; pl = sampleYs[j]; }
    }
    if (pl <= 0) continue;
    let mass = 0;
    if (a <= 0 && b === Infinity) mass = 1;
    else if (a <= 0) mass = 1 - probAbove(spot, b, T, r, sig);
    else if (b === Infinity) mass = probAbove(spot, a, T, r, sig);
    else mass = probAbove(spot, a, T, r, sig) - probAbove(spot, b, T, r, sig);
    profit += Math.max(0, mass);
    labels.push(
      b === Infinity ? `>${a.toFixed(2)}` : a <= 0 ? `<${b.toFixed(2)}` : `${a.toFixed(2)}–${b.toFixed(2)}`
    );
  }
  profit = Math.max(0, Math.min(1, profit));
  return { profitPct: profit * 100, lossPct: (1 - profit) * 100, intervals: labels.length ? labels.join(", ") : "none" };
}

/* ---------------- DOM helper ---------------- */

function el(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k.startsWith("on") && typeof v === "function") n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : String(v));
    }
  }
  for (const kid of kids) {
    if (kid == null) continue;
    n.appendChild(typeof kid === "string" ? document.createTextNode(kid) : kid);
  }
  return n;
}

/* ---------------- state ---------------- */

const state = {
  activeTab: "options",
  nowMs: Date.now(),
  ticker: "DEMO",
  spot: "100",
  rate: "4",
  globalIv: "35",
  rangePct: "25",
  ivShift: "0",
  preset: "sample-calendar",
  legs: presetLegs("sample-calendar"),
  evalFrac: 1,
  hoverIdx: null,
  status: "",
  statusKind: "",
  lastFetchUpdatedMs: null,
  lastCreditsRemaining: null,
  lastDataSource: null,
  lastFallbackNote: "",
};

const fpState = {
  snapshot: null,
  target: 3000000,
  annualReturn: 0.10,
  monthlySavings: 5000,
  horizonYears: 15,
  inflationTaxDrag: 0.025,
  includeCheckingAboveFloor: true,
  includeIra: true,
  hoverYearIdx: null,
};

function themeColors() {
  const light = document.body.classList.contains("theme-light");
  const cs = getComputedStyle(document.body);
  return {
    light,
    bg: cs.getPropertyValue("--bg-input").trim() || (light ? "#f7f8fa" : "#0c1520"),
    text: cs.getPropertyValue("--text").trim(),
    text3: cs.getPropertyValue("--text-3").trim(),
    text2: cs.getPropertyValue("--text-2").trim(),
    border: cs.getPropertyValue("--border-subtle").trim(),
    danger: cs.getPropertyValue("--danger").trim(),
    green: cs.getPropertyValue("--green").trim() || "#7dcea0",
    today: light ? "#1A1A1A" : "#F5F5F5",
    eval: "#E8B84A",
    exp: "#5B9FD4",
    font: '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif',
  };
}

/* ---------------- Options Lab compute & render ---------------- */

function compute() {
  const legs = state.legs;
  const nowMs = state.nowMs;
  const spotN = Number(state.spot) || 0;
  const rateN = (Number(state.rate) || 0) / 100;
  const ivN = (Number(state.globalIv) || 0) / 100;
  const rangeN = Math.max(1, Number(state.rangePct) || 25) / 100;
  const ivShiftN = Number(state.ivShift) || 0;
  const firstExp = firstExpirationMs(legs);
  const lastExp = lastExpirationMs(legs);
  let evalMs = nowMs;
  if (firstExp !== null) {
    const lo = nowMs;
    const hi = firstExp;
    evalMs = hi <= lo ? hi : lo + Math.max(0, Math.min(1, state.evalFrac)) * (hi - lo);
  }
  const xMin = Math.max(0, spotN * (1 - rangeN));
  const xMax = spotN * (1 + rangeN);
  const n = 161;
  const xs = [];
  const todayYs = [];
  const evalYs = [];
  const expYs = [];
  const expAt = firstExp ?? nowMs;
  for (let i = 0; i < n; i++) {
    const S = xMin + ((xMax - xMin) * i) / (n - 1);
    xs.push(S);
    todayYs.push(positionPL(legs, S, nowMs, rateN, ivN, ivShiftN));
    evalYs.push(positionPL(legs, S, evalMs, rateN, ivN, ivShiftN));
    expYs.push(positionPL(legs, S, expAt, rateN, ivN, ivShiftN));
  }
  const net = netDebitCredit(legs);
  let netCash = 0;
  for (const leg of legs) netCash += legSignedQty(leg) * (Number(leg.entry) || 0) * 100;
  const extremes = analyzeExtremes(legs, expAt, rateN, ivN, ivShiftN);
  const beToday = findBreakevens(xs, todayYs);
  const beEval = findBreakevens(xs, evalYs);
  const beExp = findBreakevens(extremes.xs, extremes.ys);

  let best = null;
  for (const leg of legs) {
    const raw = String(leg.iv ?? "").trim();
    if (raw === "") continue;
    const v = Number(raw);
    if (!Number.isFinite(v) || v < 0) continue;
    const dist = Math.abs((Number(leg.strike) || 0) - spotN);
    if (!best || dist < best.dist) best = { dist, iv: v / 100 };
  }
  const volForProb = Math.max(1e-6, (best ? best.iv : ivN) + ivShiftN / 100);

  let probs = { profitPct: 50, lossPct: 50, intervals: "—" };
  if (firstExp && spotN > 0 && volForProb > 0) {
    const T = Math.max(1e-8, yearsBetween(nowMs, firstExp));
    probs = profitProbability(beExp, extremes.xs, extremes.ys, spotN, T, rateN, volForProb);
  }

  let delta = 0, gamma = 0, theta = 0, vega = 0, rho = 0;
  let hasLiveGreeks = false;
  const perLeg = [];
  for (const leg of legs) {
    const signed = legSignedQty(leg);
    const exp = expiryMs(leg.expiration);
    const T = Number.isFinite(exp) ? Math.max(0, yearsBetween(nowMs, exp)) : 0;
    const iv = effectiveIv(leg, ivN, ivShiftN);
    const bs = blackScholes(spotN, Number(leg.strike) || 0, T, rateN, iv, leg.right === "call");
    const useLive = Boolean(leg.quote && ivShiftN === 0 && leg.quote.delta != null);
    if (useLive) hasLiveGreeks = true;
    const g = {
      price: useLive && leg.quote.mid != null ? leg.quote.mid : bs.price,
      delta: useLive && leg.quote.delta != null ? leg.quote.delta : bs.delta,
      gamma: useLive && leg.quote.gamma != null ? leg.quote.gamma : bs.gamma,
      theta: useLive && leg.quote.theta != null ? leg.quote.theta : bs.theta,
      vega: useLive && leg.quote.vega != null ? leg.quote.vega : bs.vega,
      rho: useLive && leg.quote.rho != null ? leg.quote.rho : bs.rho,
    };
    delta += signed * 100 * g.delta;
    gamma += signed * 100 * g.gamma;
    theta += signed * 100 * g.theta;
    vega += signed * 100 * g.vega;
    rho += signed * 100 * g.rho;
    const bidAsk = leg.quote && leg.quote.bid != null && leg.quote.ask != null
      ? `${leg.quote.bid.toFixed(2)}/${leg.quote.ask.toFixed(2)}`
      : "—";
    perLeg.push({
      label: `${leg.side === "buy" ? "+" : "−"}${leg.qty} ${Number(leg.strike)} ${leg.right === "call" ? "C" : "P"} ${leg.expiration}`,
      bidAsk,
      delta: signed * 100 * g.delta,
      gamma: signed * 100 * g.gamma,
      theta: signed * 100 * g.theta,
      vega: signed * 100 * g.vega,
      rho: signed * 100 * g.rho,
      mid: g.price,
      ivPct: iv * 100,
    });
  }

  let longW = 0, shortW = 0, longSum = 0, shortSum = 0;
  for (const leg of legs) {
    const q = Math.abs(legSignedQty(leg));
    if (q === 0) continue;
    const iv = legIvRaw(leg, ivN) * 100;
    if (leg.side === "buy") { longW += q; longSum += q * iv; }
    else { shortW += q; shortSum += q * iv; }
  }
  let skew = null;
  if (longW > 0 && shortW > 0) {
    const longIv = longSum / longW;
    const shortIv = shortSum / shortW;
    skew = { longIv, shortIv, favorable: shortIv > longIv, edge: shortIv - longIv };
  }

  const scenarioRows = [-10, -5, 0, 5, 10].map((pct) => {
    const S = spotN * (1 + pct / 100);
    return { pct, S, pl: positionPL(legs, S, evalMs, rateN, ivN, ivShiftN) };
  });

  const daysToFirst = firstExp !== null ? Math.max(0, (firstExp - nowMs) / MS_DAY) : null;

  return {
    spotN, rateN, ivN, ivShiftN, firstExp, lastExp, evalMs, xMin, xMax,
    xs, todayYs, evalYs, expYs, net, netCash, extremes, beToday, beEval, beExp,
    volForProb, probs, greeks: { delta, gamma, theta, vega, rho, perLeg, hasLiveGreeks }, skew,
    scenarioRows, daysToFirst,
  };
}

function renderChart(model) {
  const theme = themeColors();
  const W = 960, H = 420, padL = 64, padR = 20, padT = 28, padB = 44;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const allY = model.todayYs.concat(model.evalYs, model.expYs);
  let yMin = Math.min(0, ...allY);
  let yMax = Math.max(0, ...allY);
  if (yMin === yMax) { yMin -= 1000; yMax += 1000; }
  const yPad = (yMax - yMin) * 0.08;
  yMin -= yPad; yMax += yPad;
  const xScale = (x) => padL + ((x - model.xMin) / (model.xMax - model.xMin || 1)) * plotW;
  const yScale = (y) => padT + ((yMax - y) / (yMax - yMin || 1)) * plotH;
  const pathFor = (ys) => {
    let d = "";
    for (let i = 0; i < model.xs.length; i++) {
      const x = xScale(model.xs[i]);
      const y = yScale(ys[i]);
      d += i === 0 ? `M${x},${y}` : `L${x},${y}`;
    }
    return d;
  };
  const zeroY = yScale(0);
  const spotX = xScale(model.spotN);
  const xTicks = [];
  const step = (model.xMax - model.xMin) / 5;
  for (let i = 0; i <= 5; i++) xTicks.push(model.xMin + step * i);
  const yTicks = [];
  const yStep = (yMax - yMin) / 4;
  for (let i = 0; i <= 4; i++) yTicks.push(yMin + yStep * i);
  const evalLabel = `Eval ${formatYMD(model.evalMs)}`;
  const hover = state.hoverIdx;

  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("width", "100%");
  svg.style.display = "block";
  svg.style.touchAction = "none";

  const add = (name, attrs, parent) => {
    const n = document.createElementNS(svgNS, name);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    (parent || svg).appendChild(n);
    return n;
  };
  add("rect", { x: 0, y: 0, width: W, height: H, fill: theme.bg, rx: 12 });
  yTicks.forEach((yv) => {
    add("line", { x1: padL, x2: W - padR, y1: yScale(yv), y2: yScale(yv), stroke: theme.border, "stroke-width": 1 });
    const t = add("text", { x: padL - 8, y: yScale(yv) + 4, "text-anchor": "end", fill: theme.text3, "font-size": 11, "font-family": theme.font });
    t.textContent = money(yv);
  });
  xTicks.forEach((xv) => {
    const t = add("text", { x: xScale(xv), y: H - 14, "text-anchor": "middle", fill: theme.text3, "font-size": 11, "font-family": theme.font });
    t.textContent = xv.toFixed(0);
  });
  add("line", { x1: padL, x2: W - padR, y1: zeroY, y2: zeroY, stroke: theme.danger, "stroke-width": 1.5 });
  add("line", { x1: spotX, x2: spotX, y1: padT, y2: H - padB, stroke: theme.danger, "stroke-width": 1, "stroke-dasharray": "4 4" });
  const spotLbl = add("text", { x: spotX + 4, y: padT + 12, fill: theme.danger, "font-size": 11, "font-family": theme.font });
  spotLbl.textContent = `spot ${model.spotN.toFixed(2)}`;
  add("path", { d: pathFor(model.todayYs), fill: "none", stroke: theme.today, "stroke-width": 2.25 });
  add("path", { d: pathFor(model.evalYs), fill: "none", stroke: theme.eval, "stroke-width": 2 });
  add("path", { d: pathFor(model.expYs), fill: "none", stroke: theme.exp, "stroke-width": 2.5 });
  if (hover != null && hover >= 0 && hover < model.xs.length) {
    add("line", { x1: xScale(model.xs[hover]), x2: xScale(model.xs[hover]), y1: padT, y2: H - padB, stroke: theme.text2, "stroke-width": 1, "stroke-dasharray": "3 3" });
    add("circle", { cx: xScale(model.xs[hover]), cy: yScale(model.todayYs[hover]), r: 4, fill: theme.today });
    add("circle", { cx: xScale(model.xs[hover]), cy: yScale(model.evalYs[hover]), r: 4, fill: theme.eval });
    add("circle", { cx: xScale(model.xs[hover]), cy: yScale(model.expYs[hover]), r: 4, fill: theme.exp });
  }
  const t1 = add("text", { x: padL, y: 18, fill: theme.today, "font-size": 12, "font-family": theme.font });
  t1.textContent = "Today";
  const t2 = add("text", { x: padL + 70, y: 18, fill: theme.eval, "font-size": 12, "font-family": theme.font });
  t2.textContent = evalLabel;
  const t3 = add("text", { x: padL + 220, y: 18, fill: theme.exp, "font-size": 12, "font-family": theme.font });
  t3.textContent = "At first expiration";

  const onMove = (e) => {
    const rect = svg.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const t = (px - padL) / plotW;
    if (t < 0 || t > 1) {
      if (state.hoverIdx != null) { state.hoverIdx = null; refreshComputed(); }
      return;
    }
    const price = model.xMin + t * (model.xMax - model.xMin);
    let bestI = 0, bestDist = Infinity;
    for (let i = 0; i < model.xs.length; i++) {
      const dist = Math.abs(model.xs[i] - price);
      if (dist < bestDist) { bestDist = dist; bestI = i; }
    }
    if (state.hoverIdx !== bestI) { state.hoverIdx = bestI; refreshComputed(); }
  };
  svg.addEventListener("pointermove", onMove);
  svg.addEventListener("pointerdown", onMove);
  svg.addEventListener("pointerleave", () => {
    if (state.hoverIdx != null) { state.hoverIdx = null; refreshComputed(); }
  });
  return svg;
}

function setStatus(msg, kind) {
  state.status = msg || "";
  state.statusKind = kind || "";
  const p = document.getElementById("status");
  if (!p) return;
  p.textContent = state.status;
  p.className = "status" + (state.statusKind ? " " + state.statusKind : "");
  p.hidden = !state.status;
}

function activeSourceLabel() {
  if (state.lastDataSource === "cboe") return "CBOE Delayed (Free · No Key)";
  if (state.lastDataSource === "marketdata") return "MarketData.app";
  const token = window.MarketDataLib ? window.MarketDataLib.getToken() : "";
  return token ? "MarketData.app" : "CBOE Delayed (Free · No Key)";
}

function updateMarketDataBanner() {
  const banner = document.getElementById("md-banner");
  const dot = document.getElementById("md-dot");
  const token = window.MarketDataLib ? window.MarketDataLib.getToken() : "";
  if (dot) dot.classList.toggle("connected", true);
  if (!banner) return;

  banner.innerHTML = "";
  if (state.lastFetchUpdatedMs) {
    banner.hidden = false;
    banner.className = "md-banner live";
    const creditTxt = state.lastDataSource === "marketdata" && state.lastCreditsRemaining != null
      ? ` · ${state.lastCreditsRemaining} credits left`
      : "";
    const delayTxt = state.lastDataSource === "cboe"
      ? " · delayed"
      : " (24h delayed on Free / 15m on Starter)";
    const fallbackTxt = state.lastFallbackNote ? ` · ${state.lastFallbackNote}` : "";
    banner.appendChild(el("span", {
      text: `Source: ${activeSourceLabel()} · Data as of ${formatStamp(state.lastFetchUpdatedMs)}${delayTxt}${creditTxt}${fallbackTxt}`,
    }));
  } else if (!token) {
    banner.hidden = false;
    banner.className = "md-banner live";
    banner.appendChild(el("span", {
      text: "Instant Free Backup (No Key Needed) — Source: CBOE Delayed (Free · No Key). Fetch fills spot, bid/ask/mid, IV, and Greeks without a MarketData.app key.",
    }));
    banner.appendChild(el("button", {
      type: "button",
      class: "btn small",
      text: "Data Key",
      onclick: openMdModal,
    }));
  } else {
    banner.hidden = false;
    banner.className = "md-banner";
    banner.appendChild(el("span", {
      text: "Source: MarketData.app key saved. If MarketData.app fails, Fetch falls back to CBOE Delayed (Free · No Key).",
    }));
  }
}

async function fetchLegQuote(leg) {
  const token = window.MarketDataLib ? window.MarketDataLib.getToken() : "";
  const params = {
    ticker: state.ticker,
    expiration: leg.expiration,
    strike: leg.strike,
    side: leg.right,
  };
  if (token && window.MarketDataLib) {
    try {
      const q = await window.MarketDataLib.fetchOptionLeg({ ...params, token });
      q.source = "marketdata";
      q.sourceLabel = "MarketData.app";
      state.lastFallbackNote = "";
      return q;
    } catch (err) {
      if (!window.CboeBackupLib) throw err;
      const q = await window.CboeBackupLib.fetchOptionLeg(params);
      state.lastFallbackNote = "MarketData.app failed, used free backup";
      return q;
    }
  }
  if (!window.CboeBackupLib) {
    throw new Error("Free backup feed is not loaded.");
  }
  state.lastFallbackNote = "";
  return window.CboeBackupLib.fetchOptionLeg(params);
}

function applyLegQuote(leg, q) {
  if (q.underlyingPrice != null && q.underlyingPrice > 0) {
    state.spot = q.underlyingPrice.toFixed(2);
  }
  if (q.mid != null) leg.entry = Number(q.mid.toFixed(2));
  if (q.ivPct != null) leg.iv = q.ivPct.toFixed(2);
  if (q.exactExpiration === false && q.expiration) leg.expiration = q.expiration;
  if (q.exactStrike === false && q.strike != null) leg.strike = q.strike;
  leg.quote = q;
  state.lastFetchUpdatedMs = q.updatedMs || Date.now();
  state.lastDataSource = q.source || "cboe";
  if (q.creditsRemaining != null) state.lastCreditsRemaining = q.creditsRemaining;
  else if (state.lastDataSource === "cboe") state.lastCreditsRemaining = null;
}

function quoteStatusSuffix(q) {
  const bits = [];
  if (q && q.exactExpiration === false && q.expiration) {
    bits.push(`nearest listed expiration ${q.expiration} used`);
  }
  if (q && q.exactStrike === false && q.strike != null) {
    bits.push(`nearest listed strike ${q.strike} used`);
  }
  return bits.length ? " " + bits.join("; ") + "." : "";
}

async function fetchSingleLeg(leg, btnEl) {
  const prevText = btnEl ? btnEl.textContent : "";
  if (btnEl) { btnEl.disabled = true; btnEl.textContent = "…"; }
  try {
    setStatus(`Fetching ${state.ticker.toUpperCase()} ${leg.expiration} ${leg.strike} ${leg.right}...`, "");
    const q = await fetchLegQuote(leg);
    applyLegQuote(leg, q);
    syncMarketInputs();
    renderLegsEditor();
    refreshComputed();
    updateMarketDataBanner();
    setStatus(`Fetched ${q.optionSymbol || leg.strike} from ${q.sourceLabel || activeSourceLabel()}: Mid ${q.mid != null ? q.mid.toFixed(2) : "—"}, IV ${q.ivPct != null ? q.ivPct.toFixed(1) + "%" : "—"}.${quoteStatusSuffix(q)}`, "ok");
  } catch (err) {
    setStatus(err && err.message ? err.message : String(err), "err");
  } finally {
    if (btnEl) { btnEl.disabled = false; btnEl.textContent = prevText || "Fetch"; }
  }
}

async function fetchAllLegs() {
  const btn = document.getElementById("fetch-all-legs");
  if (btn) { btn.disabled = true; btn.textContent = "Fetching..."; }
  let okCount = 0;
  let lastErr = "";
  let nearestNote = "";
  const sources = new Set();
  for (const leg of state.legs) {
    try {
      const q = await fetchLegQuote(leg);
      applyLegQuote(leg, q);
      sources.add(q.sourceLabel || activeSourceLabel());
      if (q.exactStrike === false || q.exactExpiration === false) nearestNote = " Nearest listed expiration or strike used for at least one leg.";
      okCount++;
    } catch (err) {
      lastErr = err && err.message ? err.message : String(err);
    }
  }
  if (btn) { btn.disabled = false; btn.textContent = "Fetch All Legs"; }
  syncMarketInputs();
  renderLegsEditor();
  refreshComputed();
  updateMarketDataBanner();
  const srcTxt = sources.size ? Array.from(sources).join(" + ") : activeSourceLabel();
  if (okCount === state.legs.length) {
    setStatus(`Fetched all ${okCount} leg(s) from ${srcTxt}.${nearestNote}`, "ok");
  } else if (okCount > 0) {
    setStatus(`Fetched ${okCount}/${state.legs.length} legs from ${srcTxt}. Last error: ${lastErr}`, "err");
  } else {
    setStatus(lastErr || "Fetch failed.", "err");
  }
}

function fieldInput(leg, key, type, extra) {
  const input = el("input", { type, value: key === "iv" ? String(leg.iv) : String(leg[key]), ...(extra || {}) });
  if (type === "number") input.setAttribute("inputmode", "decimal");
  input.addEventListener("change", () => {
    if (key === "qty") leg.qty = Math.max(0, Number(input.value) || 0);
    else if (key === "strike" || key === "entry") leg[key] = Number(input.value) || 0;
    else if (key === "iv") leg.iv = input.value;
    else if (key === "expiration") leg.expiration = input.value;
    if (key === "strike" || key === "expiration") leg.quote = null;
    input.value = key === "iv" ? String(leg.iv) : String(leg[key]);
    refreshComputed();
  });
  input.addEventListener("input", () => {
    if (key === "iv") { leg.iv = input.value; refreshComputed(); }
  });
  return input;
}

function sideSelect(leg) {
  const s = el("select", {},
    el("option", { value: "buy", text: "Buy" }),
    el("option", { value: "sell", text: "Sell" })
  );
  s.value = leg.side;
  s.addEventListener("change", () => { leg.side = s.value; refreshComputed(); refreshLegsHeading(); });
  return s;
}

function rightSelect(leg) {
  const s = el("select", {},
    el("option", { value: "call", text: "Call" }),
    el("option", { value: "put", text: "Put" })
  );
  s.value = leg.right;
  s.addEventListener("change", () => { leg.right = s.value; leg.quote = null; refreshComputed(); });
  return s;
}

function fetchLegBtn(leg) {
  const b = el("button", { type: "button", class: "btn small", text: "Fetch", title: "Fetch delayed quote & Greeks (CBOE free backup, or MarketData.app if a key is saved)" });
  b.addEventListener("click", () => fetchSingleLeg(leg, b));
  return b;
}

function removeBtn(leg) {
  return el("button", {
    type: "button",
    class: "btn small remove-leg",
    text: "×",
    disabled: state.legs.length <= 1,
    "aria-label": "Remove leg",
    onclick: () => {
      if (state.legs.length <= 1) return;
      state.legs = state.legs.filter((l) => l.id !== leg.id);
      renderLegsEditor();
      refreshComputed();
    },
  });
}

function refreshLegsHeading() {
  document.getElementById("legs-heading").textContent = `Legs (${state.legs.length})`;
  document.getElementById("add-leg").disabled = state.legs.length >= 8;
}

function renderLegsEditor() {
  refreshLegsHeading();
  const host = document.getElementById("legs-editor");
  host.innerHTML = "";

  const tblWrap = el("div", { class: "table-wrap legs-desktop" });
  const tbl = el("table", { class: "legs-table" });
  tbl.appendChild(el("thead", {}, el("tr", {},
    el("th", { text: "Side" }),
    el("th", { text: "Qty" }),
    el("th", { text: "Type" }),
    el("th", { text: "Strike" }),
    el("th", { text: "Expiration" }),
    el("th", { text: "Entry $" }),
    el("th", { text: "IV %" }),
    el("th", { text: "Quote" }),
    el("th", { text: "" })
  )));
  const tb = el("tbody");
  for (const leg of state.legs) {
    tb.appendChild(el("tr", {},
      el("td", {}, sideSelect(leg)),
      el("td", {}, fieldInput(leg, "qty", "number", { min: 0, step: 1 })),
      el("td", {}, rightSelect(leg)),
      el("td", {}, fieldInput(leg, "strike", "number", { step: 0.5 })),
      el("td", {}, fieldInput(leg, "expiration", "date")),
      el("td", {}, fieldInput(leg, "entry", "number", { step: 0.01 })),
      el("td", {}, fieldInput(leg, "iv", "number", { step: 0.1, placeholder: "global" })),
      el("td", {}, fetchLegBtn(leg)),
      el("td", {}, removeBtn(leg))
    ));
  }
  tbl.appendChild(tb);
  tblWrap.appendChild(tbl);
  host.appendChild(tblWrap);

  const cards = el("div", { class: "leg-cards" });
  state.legs.forEach((leg, idx) => {
    cards.appendChild(el("div", { class: "leg-card" },
      el("div", { class: "leg-card-head" },
        el("span", { text: `Leg ${idx + 1}` }),
        el("div", { class: "leg-card-actions" }, fetchLegBtn(leg), removeBtn(leg))
      ),
      el("div", { class: "grid-2" },
        el("label", {}, "Side", sideSelect(leg)),
        el("label", {}, "Qty", fieldInput(leg, "qty", "number", { min: 0, step: 1 })),
        el("label", {}, "Type", rightSelect(leg)),
        el("label", {}, "Strike", fieldInput(leg, "strike", "number", { step: 0.5 })),
        el("label", {}, "Expiration", fieldInput(leg, "expiration", "date")),
        el("label", {}, "Entry $", fieldInput(leg, "entry", "number", { step: 0.01 })),
        el("label", {}, "IV % (blank = global)", fieldInput(leg, "iv", "number", { step: 0.1, placeholder: "global" }))
      )
    ));
  });
  host.appendChild(cards);
}

function refreshComputed() {
  const model = compute();
  document.getElementById("asof").textContent = `As of ${formatStamp(state.nowMs)}`;

  const skewHost = document.getElementById("skew");
  skewHost.innerHTML = "";
  if (model.skew) {
    skewHost.appendChild(el("span", {
      class: `pill ${model.skew.favorable ? "ok" : "warn"}`,
      text: `Short IV ${model.skew.shortIv.toFixed(1)}% vs Long IV ${model.skew.longIv.toFixed(1)}% (${model.skew.edge >= 0 ? "+" : ""}${model.skew.edge.toFixed(1)} vol pts — ${model.skew.favorable ? "favorable" : "unfavorable"})`,
    }));
  }

  document.getElementById("eval-label").textContent =
    model.daysToFirst !== null
      ? `Evaluation date (${Math.round(model.daysToFirst)}d to first expiration)`
      : "Evaluation date";
  document.getElementById("eval-stamp").textContent = formatStamp(model.evalMs);

  const chartHost = document.getElementById("chart");
  chartHost.innerHTML = "";
  chartHost.appendChild(renderChart(model));

  const readout = document.getElementById("hover-readout");
  if (state.hoverIdx != null && state.hoverIdx < model.xs.length) {
    const i = state.hoverIdx;
    readout.textContent = `Spot $${model.xs[i].toFixed(2)} · Today ${moneySigned(model.todayYs[i])} · Eval ${moneySigned(model.evalYs[i])} · First exp ${moneySigned(model.expYs[i])}`;
  } else {
    readout.textContent = "Hover or tap the chart for a crosshair readout.";
  }

  const fmtBe = (arr) => (arr.length ? arr.map((b) => `$${b.toFixed(2)}`).join(", ") : "none");
  const summaryHost = document.getElementById("summary-props");
  summaryHost.innerHTML = "";
  const rows = [
    ["Underlying", `${state.ticker || "—"} @ $${model.spotN.toFixed(2)}`],
    [model.net >= 0 ? "Net debit" : "Net credit", `$${Math.abs(model.net).toFixed(2)}/sh (${money(Math.abs(model.netCash))})`],
    ["Max profit (first exp)", model.extremes.maxP],
    ["Max loss (first exp)", model.extremes.maxL],
    ["Breakevens (first exp)", fmtBe(model.beExp)],
    ["Breakevens (eval date)", fmtBe(model.beEval)],
    ["Net Delta", fmtNum(model.greeks.delta, 1)],
    ["Net Gamma", fmtNum(model.greeks.gamma, 3)],
    ["Net Theta / day", moneySigned(model.greeks.theta)],
    ["Net Vega / 1 vol pt", moneySigned(model.greeks.vega)],
    ["Net Rho / 1% rate", moneySigned(model.greeks.rho)],
  ];
  for (const [k, v] of rows) {
    summaryHost.appendChild(el("div", {}, el("dt", { text: k }), el("dd", { text: v })));
  }

  document.getElementById("prob-intro").textContent =
    `Estimated P(PROFIT) at first expiration (lognormal, IV ${(model.volForProb * 100).toFixed(1)}%): ${model.probs.profitPct.toFixed(1)}% · Profitable range: ${model.probs.intervals}`;
  const probHost = document.getElementById("prob-bar");
  probHost.innerHTML = "";
  probHost.appendChild(el("div", { class: "prob-track" },
    el("div", { class: "prob-loss", style: `width:${model.probs.lossPct.toFixed(1)}%`, text: model.probs.lossPct >= 14 ? `Loss ${model.probs.lossPct.toFixed(0)}%` : "" }),
    el("div", { class: "prob-win", style: `width:${model.probs.profitPct.toFixed(1)}%`, text: model.probs.profitPct >= 14 ? `Profit ${model.probs.profitPct.toFixed(0)}%` : "" })
  ));

  const scBody = document.querySelector("#scenario-table tbody");
  scBody.innerHTML = "";
  for (const r of model.scenarioRows) {
    scBody.appendChild(el("tr", {},
      el("td", { text: r.pct === 0 ? "0% (spot)" : `${r.pct > 0 ? "+" : ""}${r.pct}%` }),
      el("td", { class: "num", text: `$${r.S.toFixed(2)}` }),
      el("td", { class: "num", text: moneySigned(r.pl) })
    ));
  }

  const gNote = document.getElementById("greeks-source-note");
  if (gNote) {
    gNote.textContent = model.greeks.hasLiveGreeks
      ? `Showing ${activeSourceLabel()} Greeks where fetched. Shift IV to stress with Black-Scholes.`
      : "Computed locally via European Black-Scholes.";
  }

  const gBody = document.querySelector("#greeks-table tbody");
  gBody.innerHTML = "";
  for (const l of model.greeks.perLeg) {
    gBody.appendChild(el("tr", {},
      el("td", { text: l.label }),
      el("td", { class: "num", text: l.bidAsk }),
      el("td", { class: "num", text: `$${l.mid.toFixed(2)}` }),
      el("td", { class: "num", text: `${l.ivPct.toFixed(1)}%` }),
      el("td", { class: "num", text: fmtNum(l.delta, 1) }),
      el("td", { class: "num", text: fmtNum(l.gamma, 3) }),
      el("td", { class: "num", text: moneySigned(l.theta) }),
      el("td", { class: "num", text: moneySigned(l.vega) }),
      el("td", { class: "num", text: moneySigned(l.rho) })
    ));
  }
}

function syncMarketInputs() {
  document.getElementById("ticker").value = state.ticker;
  document.getElementById("spot").value = state.spot;
  document.getElementById("rate").value = state.rate;
  document.getElementById("globalIv").value = state.globalIv;
  document.getElementById("rangePct").value = state.rangePct;
  document.getElementById("preset").value = state.preset;
  document.getElementById("ivShift").value = state.ivShift;
  document.getElementById("ivShiftRange").value = String(Number(state.ivShift) || 0);
}

function applyPreset(id) {
  state.preset = id;
  state.legs = presetLegs(id);
  const sp = presetSpot(id);
  if (sp != null) state.spot = sp;
  const tk = presetTicker(id);
  if (tk != null) state.ticker = tk;
  state.ivShift = "0";
  state.hoverIdx = null;
  state.lastFetchUpdatedMs = null;
  state.lastDataSource = null;
  setStatus("", "");
  syncMarketInputs();
  renderLegsEditor();
  refreshComputed();
  updateMarketDataBanner();
}

function implyAll() {
  const spotN = Number(state.spot) || 0;
  const rateN = (Number(state.rate) || 0) / 100;
  let ok = 0, failed = 0;
  for (const leg of state.legs) {
    const exp = expiryMs(leg.expiration);
    const T = Number.isFinite(exp) ? yearsBetween(state.nowMs, exp) : 0;
    const iv = implyVol(spotN, Number(leg.strike) || 0, T, rateN, leg.right === "call", Number(leg.entry) || 0);
    if (iv != null) { leg.iv = (iv * 100).toFixed(2); ok++; }
    else failed++;
  }
  renderLegsEditor();
  refreshComputed();
  setStatus(
    failed ? `Implied IV on ${ok} leg(s); ${failed} could not be implied (entry below intrinsic or expired).` : `Implied IV updated on ${ok} leg(s).`,
    failed ? "" : "ok"
  );
}

function serializeBook() {
  return {
    ticker: state.ticker,
    spot: Number(state.spot) || 0,
    rate: Number(state.rate) || 0,
    globalIv: Number(state.globalIv) || 0,
    rangePct: Number(state.rangePct) || 25,
    legs: state.legs.map(({ side, qty, right, strike, expiration, entry, iv }) => ({
      side, qty, right, strike, expiration, entry, iv,
    })),
  };
}

function loadBookObject(parsed) {
  if (!parsed || !Array.isArray(parsed.legs) || !parsed.legs.length) {
    throw new Error("Book needs a non-empty legs array.");
  }
  if (parsed.ticker != null) state.ticker = String(parsed.ticker);
  if (parsed.spot != null) state.spot = String(parsed.spot);
  if (parsed.rate != null) state.rate = String(parsed.rate);
  if (parsed.globalIv != null) state.globalIv = String(parsed.globalIv);
  if (parsed.rangePct != null) state.rangePct = String(parsed.rangePct);
  state.legs = parsed.legs.slice(0, 8).map((l) => ({
    id: uid(),
    side: l.side === "sell" ? "sell" : "buy",
    qty: Math.max(0, Number(l.qty) || 0),
    right: l.right === "put" ? "put" : "call",
    strike: Number(l.strike) || 0,
    expiration: String(l.expiration || futureDateYMD(60)),
    entry: Number(l.entry) || 0,
    iv: l.iv == null ? "" : String(l.iv),
    quote: null,
  }));
  state.lastFetchUpdatedMs = null;
  state.lastDataSource = null;
  syncMarketInputs();
  renderLegsEditor();
  refreshComputed();
  updateMarketDataBanner();
}

function exportJson() {
  document.getElementById("jsonBox").value = JSON.stringify(serializeBook(), null, 2);
  setStatus("Exported current book to JSON.", "ok");
}

function importJson() {
  try {
    const parsed = JSON.parse(document.getElementById("jsonBox").value);
    loadBookObject(parsed);
    setStatus(`Imported ${state.legs.length} leg(s).`, "ok");
  } catch (err) {
    setStatus(`Import failed: ${err && err.message ? err.message : "invalid JSON"}`, "err");
  }
}

/* ---------------- Saved Strategies (localStorage) ---------------- */

function readSavedStrategies() {
  try {
    const arr = JSON.parse(localStorage.getItem(STRATEGIES_KEY) || "[]");
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function writeSavedStrategies(list) {
  try {
    localStorage.setItem(STRATEGIES_KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

function renderSavedStrategies() {
  const host = document.getElementById("saved-strategies-list");
  if (!host) return;
  const list = readSavedStrategies();
  host.innerHTML = "";
  if (!list.length) {
    host.appendChild(el("p", { class: "note", text: "No strategies saved on this device yet." }));
    return;
  }
  for (const item of list) {
    host.appendChild(el("div", { class: "saved-item" },
      el("div", { class: "saved-item-meta" },
        el("div", { class: "saved-item-name", text: item.name }),
        el("div", { class: "saved-item-sub", text: `${item.book.ticker || "—"} · ${item.book.legs.length} leg(s) · Saved ${formatYMD(item.savedAt)}` })
      ),
      el("div", { class: "btn-group" },
        el("button", {
          type: "button",
          class: "btn small primary",
          text: "Load",
          onclick: () => {
            loadBookObject(item.book);
            setStatus(`Loaded strategy "${item.name}".`, "ok");
          },
        }),
        el("button", {
          type: "button",
          class: "btn small danger-btn",
          text: "Delete",
          onclick: () => {
            const next = readSavedStrategies().filter((s) => s.id !== item.id);
            writeSavedStrategies(next);
            renderSavedStrategies();
          },
        })
      )
    ));
  }
}

function saveCurrentStrategy() {
  const inp = document.getElementById("strategy-name");
  const name = (inp.value || "").trim() || `${state.ticker || "Setup"} (${state.legs.length} legs)`;
  const list = readSavedStrategies();
  list.unshift({ id: uid(), name, savedAt: Date.now(), book: serializeBook() });
  writeSavedStrategies(list.slice(0, 25));
  inp.value = "";
  renderSavedStrategies();
  setStatus(`Saved "${name}" to this device.`, "ok");
}

/* ---------------- MarketData Settings Modal ---------------- */

function openMdModal() {
  const modal = document.getElementById("md-modal");
  const inp = document.getElementById("md-token-input");
  const st = document.getElementById("md-modal-status");
  if (window.MarketDataLib) inp.value = window.MarketDataLib.getToken();
  inp.type = "password";
  document.getElementById("md-token-toggle").textContent = "Show";
  st.hidden = true;
  modal.hidden = false;
  inp.focus();
}

function closeMdModal() {
  document.getElementById("md-modal").hidden = true;
}

function setMdModalStatus(msg, kind) {
  const st = document.getElementById("md-modal-status");
  st.textContent = msg;
  st.className = "status" + (kind ? " " + kind : "");
  st.hidden = !msg;
}

/* ---------------- Passphrase Modal (AES-GCM) ---------------- */

let cryptoModalResolver = null;

function openCryptoModal(title, desc, submitLabel) {
  return new Promise((resolve) => {
    cryptoModalResolver = resolve;
    document.getElementById("crypto-modal-title").textContent = title;
    document.getElementById("crypto-modal-desc").textContent = desc;
    document.getElementById("crypto-pass-submit").textContent = submitLabel || "Continue";
    const inp = document.getElementById("crypto-pass-input");
    inp.value = "";
    const st = document.getElementById("crypto-modal-status");
    st.hidden = true;
    document.getElementById("crypto-modal").hidden = false;
    inp.focus();
  });
}

function closeCryptoModal(val) {
  document.getElementById("crypto-modal").hidden = true;
  if (cryptoModalResolver) {
    const r = cryptoModalResolver;
    cryptoModalResolver = null;
    r(val);
  }
}

/* ---------------- Family Plan Tab ---------------- */

function setFpStatus(elId, msg, kind) {
  const node = document.getElementById(elId);
  if (!node) return;
  node.textContent = msg || "";
  node.className = "status" + (kind ? " " + kind : "");
  node.hidden = !msg;
}

function initFpControlsFromSnapshot(snap) {
  const defs = snap.projection_defaults || {};
  fpState.target = Number(defs.target || (snap.targets && snap.targets.retirement_target) || 3000000);
  fpState.annualReturn = Number(defs.annual_return != null ? defs.annual_return : 0.10);
  fpState.monthlySavings = Number(defs.monthly_savings != null ? defs.monthly_savings : (snap.savings_windows && snap.savings_windows.trailing_12m) || 5000);
  fpState.horizonYears = Number(defs.horizon_years || 15);
  fpState.inflationTaxDrag = Number(defs.inflation_tax_drag != null ? defs.inflation_tax_drag : 0.025);
  fpState.includeCheckingAboveFloor = defs.include_checking_above_floor !== false;
  fpState.includeIra = defs.include_ira !== false;
  fpState.hoverYearIdx = null;
  syncFpControlInputs();
}

function syncFpControlInputs() {
  document.getElementById("fp-target").value = String(fpState.target);
  document.getElementById("fp-return").value = String((fpState.annualReturn * 100).toFixed(1));
  document.getElementById("fp-savings").value = String(Math.round(fpState.monthlySavings));
  document.getElementById("fp-horizon").value = String(fpState.horizonYears);
  document.getElementById("fp-drag").value = String((fpState.inflationTaxDrag * 100).toFixed(2));
  document.getElementById("fp-inc-floor").checked = fpState.includeCheckingAboveFloor;
  document.getElementById("fp-inc-ira").checked = fpState.includeIra;
  document.getElementById("fp-return-val").textContent = `${(fpState.annualReturn * 100).toFixed(1)}%`;
  document.getElementById("fp-savings-val").textContent = money(fpState.monthlySavings);
  document.getElementById("fp-horizon-val").textContent = `${fpState.horizonYears} yrs`;
  document.getElementById("fp-drag-val").textContent = `${(fpState.inflationTaxDrag * 100).toFixed(2)}%`;
}

function renderProjectionChart(series, target) {
  const theme = themeColors();
  const W = 960, H = 380, padL = 72, padR = 24, padT = 30, padB = 42;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const allVals = [
    ...series.bear.map((p) => p.balance),
    ...series.base.map((p) => p.balance),
    ...series.bull.map((p) => p.balance),
    ...series.realBase.map((p) => p.balance),
    target,
  ];
  const yMin = 0;
  let yMax = Math.max(100000, ...allVals) * 1.08;
  const n = series.base.length;
  const xScale = (i) => padL + (i / Math.max(1, n - 1)) * plotW;
  const yScale = (y) => padT + ((yMax - y) / (yMax - yMin || 1)) * plotH;
  const pathFor = (pts) => pts.map((p, i) => `${i === 0 ? "M" : "L"}${xScale(i)},${yScale(p.balance)}`).join("");

  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("width", "100%");
  svg.style.display = "block";
  svg.style.touchAction = "none";

  const add = (name, attrs) => {
    const node = document.createElementNS(svgNS, name);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    svg.appendChild(node);
    return node;
  };

  add("rect", { x: 0, y: 0, width: W, height: H, fill: theme.bg, rx: 12 });

  for (let i = 0; i <= 4; i++) {
    const yv = (yMax * i) / 4;
    add("line", { x1: padL, x2: W - padR, y1: yScale(yv), y2: yScale(yv), stroke: theme.border, "stroke-width": 1 });
    const t = add("text", { x: padL - 8, y: yScale(yv) + 4, "text-anchor": "end", fill: theme.text3, "font-size": 11, "font-family": theme.font });
    t.textContent = moneyCompact(yv);
  }

  const xStep = Math.max(1, Math.ceil((n - 1) / 6));
  for (let i = 0; i < n; i += xStep) {
    const t = add("text", { x: xScale(i), y: H - 14, "text-anchor": "middle", fill: theme.text3, "font-size": 11, "font-family": theme.font });
    t.textContent = series.base[i].label;
  }

  if (target > 0 && target <= yMax) {
    const ty = yScale(target);
    add("line", { x1: padL, x2: W - padR, y1: ty, y2: ty, stroke: theme.gold, "stroke-width": 1.5, "stroke-dasharray": "6 4" });
    const tl = add("text", { x: W - padR - 4, y: ty - 6, "text-anchor": "end", fill: theme.gold, "font-size": 11, "font-family": theme.font });
    tl.textContent = `Goal ${moneyCompact(target)}`;
  }

  add("path", { d: pathFor(series.bear), fill: "none", stroke: theme.danger, "stroke-width": 2 });
  add("path", { d: pathFor(series.realBase), fill: "none", stroke: theme.text2, "stroke-width": 1.75, "stroke-dasharray": "4 4" });
  add("path", { d: pathFor(series.base), fill: "none", stroke: theme.exp, "stroke-width": 2.75 });
  add("path", { d: pathFor(series.bull), fill: "none", stroke: theme.green, "stroke-width": 2.25 });

  const hi = fpState.hoverYearIdx;
  if (hi != null && hi >= 0 && hi < n) {
    const hx = xScale(hi);
    add("line", { x1: hx, x2: hx, y1: padT, y2: H - padB, stroke: theme.text2, "stroke-width": 1, "stroke-dasharray": "3 3" });
    add("circle", { cx: hx, cy: yScale(series.bear[hi].balance), r: 4, fill: theme.danger });
    add("circle", { cx: hx, cy: yScale(series.base[hi].balance), r: 4.5, fill: theme.exp });
    add("circle", { cx: hx, cy: yScale(series.bull[hi].balance), r: 4, fill: theme.green });
  }

  const l1 = add("text", { x: padL, y: 18, fill: theme.danger, "font-size": 12, "font-family": theme.font });
  l1.textContent = `Bear (${(series.rates.bear * 100).toFixed(1)}%)`;
  const l2 = add("text", { x: padL + 110, y: 18, fill: theme.exp, "font-size": 12, "font-family": theme.font });
  l2.textContent = `Base (${(series.rates.base * 100).toFixed(1)}%)`;
  const l3 = add("text", { x: padL + 220, y: 18, fill: theme.green, "font-size": 12, "font-family": theme.font });
  l3.textContent = `Bull (${(series.rates.bull * 100).toFixed(1)}%)`;
  const l4 = add("text", { x: padL + 330, y: 18, fill: theme.text2, "font-size": 12, "font-family": theme.font });
  l4.textContent = `Real Base (${(series.rates.realBase * 100).toFixed(1)}%)`;

  const onMove = (e) => {
    const rect = svg.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const t = (px - padL) / plotW;
    if (t < 0 || t > 1) {
      if (fpState.hoverYearIdx != null) { fpState.hoverYearIdx = null; renderFamilyProjectionOnly(); }
      return;
    }
    const idx = Math.max(0, Math.min(n - 1, Math.round(t * (n - 1))));
    if (fpState.hoverYearIdx !== idx) { fpState.hoverYearIdx = idx; renderFamilyProjectionOnly(); }
  };
  svg.addEventListener("pointermove", onMove);
  svg.addEventListener("pointerdown", onMove);
  svg.addEventListener("pointerleave", () => {
    if (fpState.hoverYearIdx != null) { fpState.hoverYearIdx = null; renderFamilyProjectionOnly(); }
  });
  return svg;
}

function getFpStartingBalance(summary) {
  let start = summary.taxable;
  if (fpState.includeIra) start += summary.ira;
  if (fpState.includeCheckingAboveFloor) start += summary.aboveFloor;
  return start;
}

function renderFamilyProjectionOnly() {
  const snap = fpState.snapshot;
  if (!snap || !window.FamilyPlanLib) return;
  const FP = window.FamilyPlanLib;
  const summary = FP.computeSummary(snap);
  const startBal = getFpStartingBalance(summary);
  const asOf = FP.parseAsOfDate(snap.as_of);

  const series = FP.buildProjectionSeries({
    startBalance: startBal,
    monthlyAdd: fpState.monthlySavings,
    annualReturn: fpState.annualReturn,
    scenarioSpread: 0.03,
    inflationTaxDrag: fpState.inflationTaxDrag,
    horizonYears: fpState.horizonYears,
    asOf: snap.as_of,
  });

  const last = series.base.length - 1;
  const bearMonths = FP.monthsToTargetInvested(startBal, fpState.monthlySavings, series.rates.bear, fpState.target);
  const baseMonths = FP.monthsToTargetInvested(startBal, fpState.monthlySavings, series.rates.base, fpState.target);
  const bullMonths = FP.monthsToTargetInvested(startBal, fpState.monthlySavings, series.rates.bull, fpState.target);

  const cardsHost = document.getElementById("fp-scenario-cards");
  cardsHost.innerHTML = "";
  const cards = [
    {
      cls: "scenario-card",
      title: `Bear (${(series.rates.bear * 100).toFixed(1)}%/yr)`,
      val: money(series.bear[last].balance),
      sub: `Yr ${fpState.horizonYears} · Goal: ${FP.arrivalInfo(asOf, bearMonths).calendar}`,
    },
    {
      cls: "scenario-card base",
      title: `Base (${(series.rates.base * 100).toFixed(1)}%/yr)`,
      val: money(series.base[last].balance),
      sub: `Real: ${money(series.realBase[last].balance)} · Goal: ${FP.arrivalInfo(asOf, baseMonths).calendar}`,
    },
    {
      cls: "scenario-card",
      title: `Bull (${(series.rates.bull * 100).toFixed(1)}%/yr)`,
      val: money(series.bull[last].balance),
      sub: `Yr ${fpState.horizonYears} · Goal: ${FP.arrivalInfo(asOf, bullMonths).calendar}`,
    },
  ];
  for (const c of cards) {
    cardsHost.appendChild(el("div", { class: c.cls },
      el("div", { class: "scenario-title", text: c.title }),
      el("div", { class: "scenario-val", text: c.val }),
      el("div", { class: "scenario-sub", text: c.sub })
    ));
  }

  const chartHost = document.getElementById("fp-chart");
  chartHost.innerHTML = "";
  chartHost.appendChild(renderProjectionChart(series, fpState.target));

  const readout = document.getElementById("fp-chart-readout");
  const hi = fpState.hoverYearIdx;
  if (hi != null && hi < series.base.length) {
    readout.textContent = `Year ${series.base[hi].label} (+${hi}y): Bear ${money(series.bear[hi].balance)} · Base ${money(series.base[hi].balance)} (Real ${money(series.realBase[hi].balance)}) · Bull ${money(series.bull[hi].balance)}`;
  } else {
    readout.textContent = `Starting invested pile: ${money(startBal)} · Hover or tap the chart to inspect any year.`;
  }

  const sensBody = document.querySelector("#fp-sensitivity-table tbody");
  sensBody.innerHTML = "";
  for (const rate of FP.RETIREMENT_RATES) {
    const m = FP.monthsToTargetInvested(startBal, fpState.monthlySavings, rate, fpState.target);
    const info = FP.arrivalInfo(asOf, m);
    sensBody.appendChild(el("tr", {},
      el("td", { text: `${(rate * 100).toFixed(0)}% / yr` }),
      el("td", { class: "num", text: info.months != null ? String(info.months) : "—" }),
      el("td", { class: "num", text: info.calendar })
    ));
  }
}

function renderFamilyPlan() {
  const emptyCard = document.getElementById("fp-empty-card");
  const dash = document.getElementById("fp-dashboard");
  const snap = fpState.snapshot;

  if (!snap || !window.FamilyPlanLib) {
    emptyCard.hidden = false;
    dash.hidden = true;
    return;
  }

  emptyCard.hidden = true;
  dash.hidden = false;
  document.getElementById("fp-demo-banner").hidden = !snap.is_demo;

  const FP = window.FamilyPlanLib;
  const s = FP.computeSummary(snap);
  document.getElementById("fp-asof-pill").textContent = `As of ${snap.as_of || "local"}`;

  // KPIs
  const kpiHost = document.getElementById("fp-kpi-grid");
  kpiHost.innerHTML = "";
  const kpis = [
    {
      label: "Linked Net Worth",
      val: money(s.linkedNetWorth),
      sub: s.manualTotal > 0 ? `Incl. manual: ${money(s.totalNetWorthWithManual)}` : `Assets ${money(s.linkedAssets)} − Debt ${money(s.linkedLiabilities)}`,
    },
    {
      label: "Household Cash",
      val: money(s.checking),
      sub: s.floorGap >= 0 ? `+${money(s.floorGap)} above ${money(s.floor)} floor` : `${money(s.floorGap)} vs ${money(s.floor)} floor`,
    },
    {
      label: "Invested (IRA + Tax)",
      val: money(s.investedTotal),
      sub: `IRA ${money(s.ira)} · Tax ${money(s.taxable)}`,
    },
    {
      label: "Monthly Card MTD",
      val: money(s.cardSpent),
      sub: s.cardCap > 0 ? `Cap ${money(s.cardCap)} (ex-one-offs ${money(s.cardSpentExOneOffs)})` : "No cap set",
    },
  ];
  for (const k of kpis) {
    kpiHost.appendChild(el("div", { class: "kpi-box" },
      el("div", { class: "kpi-label", text: k.label }),
      el("div", { class: "kpi-val", text: k.val }),
      el("div", { class: "kpi-sub", text: k.sub })
    ));
  }

  // Trackers
  const trHost = document.getElementById("fp-trackers-grid");
  trHost.innerHTML = "";
  const floorPct = Math.min(100, Math.max(0, (s.checking / Math.max(1, s.floor)) * 100));
  trHost.appendChild(el("div", { class: "tracker-box" },
    el("div", { class: "tracker-head" },
      el("span", { class: "tracker-title", text: "Cash Floor / Buffer" }),
      el("span", { class: `pill ${s.floorGap >= 0 ? "ok" : "warn"}`, text: s.floorGap >= 0 ? `+${money(s.floorGap)}` : money(s.floorGap) })
    ),
    el("div", { class: "progress-bar" },
      el("div", { class: `progress-fill ${s.floorGap < 0 ? "warn" : ""}`, style: `width:${floorPct.toFixed(1)}%` })
    ),
    el("p", { class: "note", text: `Checking ${moneyExact(s.checking)} vs Floor ${money(s.floor)}.` })
  ));

  const cardPct = s.cardCap > 0 ? Math.min(100, Math.max(0, (s.cardSpentExOneOffs / s.cardCap) * 100)) : 0;
  const cardOver = s.cardCap > 0 && s.cardSpentExOneOffs > s.cardCap;
  trHost.appendChild(el("div", { class: "tracker-box" },
    el("div", { class: "tracker-head" },
      el("span", { class: "tracker-title", text: "Monthly Card Cap (ex-one-offs)" }),
      el("span", {
        class: `pill ${cardOver ? "warn" : "ok"}`,
        text: s.cardCap > 0 ? (cardOver ? `Over by ${money(Math.abs(s.cardVarianceExOneOffs))}` : `${money(s.cardVarianceExOneOffs)} left`) : "No cap",
      })
    ),
    el("div", { class: "progress-bar" },
      el("div", { class: `progress-fill ${cardOver ? "warn" : ""}`, style: `width:${cardPct.toFixed(1)}%` })
    ),
    el("p", { class: "note", text: `Ex-one-offs ${moneyExact(s.cardSpentExOneOffs)} (total MTD ${moneyExact(s.cardSpent)}) vs Cap ${money(s.cardCap)}.` })
  ));

  // Accounts table
  const accBody = document.querySelector("#fp-accounts-table tbody");
  accBody.innerHTML = "";
  for (const a of (snap.accounts || [])) {
    const excluded = a.include_in_household_net_worth === false;
    accBody.appendChild(el("tr", {},
      el("td", { text: a.label + (excluded ? " (excluded)" : "") }),
      el("td", { text: a.class === "liability" ? "Liability" : (a.account_type || a.class || "Account") }),
      el("td", { class: "num", text: a.class === "liability" ? `-${moneyExact(a.current)}` : moneyExact(a.current) })
    ));
  }

  // Optional Manual Assets (editable locally on phone)
  const manHost = document.getElementById("fp-manual-assets-wrap");
  manHost.innerHTML = "";
  if (Array.isArray(snap.manual_assets) && snap.manual_assets.length) {
    manHost.appendChild(el("h3", { text: "Optional Manual Assets (saved only on this device)" }));
    const grid = el("div", { class: "grid-2" });
    for (const m of snap.manual_assets) {
      const inp = el("input", {
        type: "number",
        inputmode: "decimal",
        step: "1000",
        placeholder: "Not entered",
        value: m.value != null ? String(m.value) : "",
      });
      inp.addEventListener("change", () => {
        m.value = inp.value === "" ? null : Number(inp.value);
        FP.saveStoredSnapshot(snap);
        renderFamilyPlan();
      });
      grid.appendChild(el("label", {}, m.label, inp));
    }
    manHost.appendChild(grid);
  }

  // Sub-ledgers (if present)
  const subCard = document.getElementById("fp-subledger-card");
  if (Array.isArray(snap.sub_ledgers) && snap.sub_ledgers.length) {
    subCard.hidden = false;
    const subBody = document.querySelector("#fp-subledger-table tbody");
    subBody.innerHTML = "";
    for (const row of snap.sub_ledgers) {
      const diff = (Number(row.current) || 0) - (Number(row.principal) || 0);
      const pct = row.pct_vs_principal != null ? ` (${row.pct_vs_principal >= 0 ? "+" : ""}${Number(row.pct_vs_principal).toFixed(1)}%)` : "";
      subBody.appendChild(el("tr", {},
        el("td", { text: row.name }),
        el("td", { class: "num", text: moneyExact(row.principal) }),
        el("td", { class: "num", text: moneyExact(row.current) }),
        el("td", { class: "num", text: `${diff >= 0 ? "+" : ""}${moneyExact(diff)}${pct}` })
      ));
    }
    document.getElementById("fp-subledger-note").textContent = snap.sub_ledger_note || "";
  } else {
    subCard.hidden = true;
  }

  // Savings window quick chips
  const chipsHost = document.getElementById("fp-window-chips");
  chipsHost.innerHTML = "";
  const win = snap.savings_windows || {};
  const winDefs = [
    ["trailing_12m", "12m avg"],
    ["trailing_6m", "6m avg"],
    ["trailing_3m", "3m avg"],
  ];
  for (const [key, lbl] of winDefs) {
    if (win[key] != null && Number.isFinite(Number(win[key]))) {
      chipsHost.appendChild(el("button", {
        type: "button",
        class: "btn small",
        text: `${lbl}: ${money(win[key])}/mo`,
        onclick: () => {
          fpState.monthlySavings = Math.max(0, Math.round(Number(win[key])));
          syncFpControlInputs();
          renderFamilyProjectionOnly();
        },
      }));
    }
  }

  renderFamilyProjectionOnly();
}

async function importFamilyJsonText(rawText, statusElId) {
  try {
    let parsed = JSON.parse(rawText);
    if (window.CryptoStore && window.CryptoStore.isEncryptedEnvelope(parsed)) {
      const pass = await openCryptoModal(
        "Decrypt Private Snapshot",
        "This file is AES-GCM encrypted. Enter the passphrase used when exporting it.",
        "Decrypt & Import"
      );
      if (!pass) {
        setFpStatus(statusElId, "Decryption cancelled.", "");
        return;
      }
      parsed = await window.CryptoStore.decryptPayload(parsed, pass);
    }
    const valid = window.FamilyPlanLib.validateSnapshot(parsed);
    fpState.snapshot = valid;
    window.FamilyPlanLib.saveStoredSnapshot(valid);
    initFpControlsFromSnapshot(valid);
    renderFamilyPlan();
    setFpStatus("fp-data-status", "Snapshot imported to this device's localStorage.", "ok");
    setFpStatus("fp-empty-status", "", "");
  } catch (err) {
    setFpStatus(statusElId, `Import failed: ${err && err.message ? err.message : String(err)}`, "err");
  }
}

function downloadJsonFile(obj, filename) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------------- Tabs & Theme ---------------- */

function setActiveTab(tab) {
  state.activeTab = tab === "family" ? "family" : "options";
  try { localStorage.setItem(TAB_KEY, state.activeTab); } catch { /* ignore */ }
  const isOpt = state.activeTab === "options";
  document.getElementById("tab-options").hidden = !isOpt;
  document.getElementById("tab-family").hidden = isOpt;
  const bOpt = document.getElementById("tab-btn-options");
  const bFam = document.getElementById("tab-btn-family");
  bOpt.classList.toggle("active", isOpt);
  bOpt.setAttribute("aria-selected", String(isOpt));
  bFam.classList.toggle("active", !isOpt);
  bFam.setAttribute("aria-selected", String(!isOpt));
  if (!isOpt) renderFamilyPlan();
}

function initTheme() {
  const saved = localStorage.getItem("oa-theme");
  const prefersLight = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches;
  const mode = saved || (prefersLight ? "light" : "dark");
  applyTheme(mode);
}

function applyTheme(mode) {
  document.body.classList.toggle("theme-light", mode === "light");
  const meta = document.getElementById("theme-color-meta");
  if (meta) meta.setAttribute("content", mode === "light" ? "#f3f5f8" : "#0C1520");
  document.getElementById("theme-toggle").textContent = mode === "light" ? "Dark" : "Light";
}

function cycleTheme() {
  const next = document.body.classList.contains("theme-light") ? "dark" : "light";
  try { localStorage.setItem("oa-theme", next); } catch { /* ignore */ }
  applyTheme(next);
  refreshComputed();
  if (fpState.snapshot) renderFamilyProjectionOnly();
}

/* ---------------- Bindings & Boot ---------------- */

function bind() {
  // Tabs
  document.getElementById("tab-btn-options").addEventListener("click", () => setActiveTab("options"));
  document.getElementById("tab-btn-family").addEventListener("click", () => setActiveTab("family"));

  // Options Lab inputs
  document.getElementById("ticker").addEventListener("input", (e) => {
    state.ticker = e.target.value.toUpperCase();
    refreshComputed();
  });
  document.getElementById("spot").addEventListener("input", (e) => { state.spot = e.target.value; refreshComputed(); });
  document.getElementById("rate").addEventListener("input", (e) => { state.rate = e.target.value; refreshComputed(); });
  document.getElementById("globalIv").addEventListener("input", (e) => { state.globalIv = e.target.value; refreshComputed(); });
  document.getElementById("rangePct").addEventListener("input", (e) => { state.rangePct = e.target.value; refreshComputed(); });
  document.getElementById("preset").addEventListener("change", (e) => applyPreset(e.target.value));
  document.getElementById("ivShiftRange").addEventListener("input", (e) => {
    state.ivShift = e.target.value;
    document.getElementById("ivShift").value = e.target.value;
    refreshComputed();
  });
  document.getElementById("ivShift").addEventListener("input", (e) => {
    state.ivShift = e.target.value;
    document.getElementById("ivShiftRange").value = String(Number(e.target.value) || 0);
    refreshComputed();
  });
  document.getElementById("imply-iv").addEventListener("click", implyAll);
  document.getElementById("fetch-all-legs").addEventListener("click", fetchAllLegs);
  document.getElementById("add-leg").addEventListener("click", () => {
    if (state.legs.length >= 8) return;
    state.legs = [...state.legs, blankLeg()];
    renderLegsEditor();
    refreshComputed();
  });
  document.getElementById("evalFrac").addEventListener("input", (e) => {
    state.evalFrac = Number(e.target.value) / 1000;
    refreshComputed();
  });
  document.getElementById("save-strategy-btn").addEventListener("click", saveCurrentStrategy);
  document.getElementById("export-json").addEventListener("click", exportJson);
  document.getElementById("import-json").addEventListener("click", importJson);
  document.getElementById("theme-toggle").addEventListener("click", cycleTheme);

  // MarketData Settings Modal
  document.getElementById("md-settings-btn").addEventListener("click", openMdModal);
  document.getElementById("md-modal-close").addEventListener("click", closeMdModal);
  document.getElementById("md-modal").addEventListener("click", (e) => {
    if (e.target.id === "md-modal") closeMdModal();
  });
  document.getElementById("md-token-toggle").addEventListener("click", () => {
    const inp = document.getElementById("md-token-input");
    const btn = document.getElementById("md-token-toggle");
    const show = inp.type === "password";
    inp.type = show ? "text" : "password";
    btn.textContent = show ? "Hide" : "Show";
  });
  document.getElementById("md-token-save").addEventListener("click", () => {
    const val = document.getElementById("md-token-input").value.trim();
    window.MarketDataLib.setToken(val);
    updateMarketDataBanner();
    setMdModalStatus(val ? "Token saved locally in this browser." : "Token cleared.", "ok");
  });
  document.getElementById("md-token-clear").addEventListener("click", () => {
    document.getElementById("md-token-input").value = "";
    window.MarketDataLib.clearToken();
    updateMarketDataBanner();
    setMdModalStatus("Token cleared from localStorage.", "");
  });
  document.getElementById("md-token-test").addEventListener("click", async () => {
    const val = document.getElementById("md-token-input").value.trim();
    setMdModalStatus("Testing connection to api.marketdata.app...", "");
    const res = await window.MarketDataLib.testConnection(val);
    setMdModalStatus(res.message, res.ok ? "ok" : "err");
  });

  // Passphrase modal
  document.getElementById("crypto-modal-close").addEventListener("click", () => closeCryptoModal(null));
  document.getElementById("crypto-pass-cancel").addEventListener("click", () => closeCryptoModal(null));
  document.getElementById("crypto-pass-submit").addEventListener("click", () => {
    const val = document.getElementById("crypto-pass-input").value;
    if (!val || val.length < 4) {
      const st = document.getElementById("crypto-modal-status");
      st.textContent = "Passphrase must be at least 4 characters.";
      st.className = "status err";
      st.hidden = false;
      return;
    }
    closeCryptoModal(val);
  });

  // Family Plan onboarding & actions
  const handleFile = (inputEl, statusId) => {
    inputEl.addEventListener("change", () => {
      const f = inputEl.files && inputEl.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        importFamilyJsonText(String(reader.result || ""), statusId);
        inputEl.value = "";
      };
      reader.readAsText(f);
    });
  };
  handleFile(document.getElementById("fp-file-input"), "fp-empty-status");
  handleFile(document.getElementById("fp-replace-file"), "fp-data-status");

  document.getElementById("fp-toggle-paste").addEventListener("click", () => {
    const w = document.getElementById("fp-paste-wrap");
    w.hidden = !w.hidden;
  });
  document.getElementById("fp-paste-import-btn").addEventListener("click", () => {
    importFamilyJsonText(document.getElementById("fp-paste-box").value, "fp-empty-status");
  });
  document.getElementById("fp-load-demo").addEventListener("click", () => {
    const demo = window.FamilyPlanLib.createGenericDemoSnapshot();
    fpState.snapshot = demo;
    window.FamilyPlanLib.saveStoredSnapshot(demo);
    initFpControlsFromSnapshot(demo);
    renderFamilyPlan();
  });
  const clearFp = () => {
    fpState.snapshot = null;
    window.FamilyPlanLib.clearStoredSnapshot();
    setFpStatus("fp-empty-status", "Local Family Plan data cleared.", "ok");
    renderFamilyPlan();
  };
  document.getElementById("fp-exit-demo").addEventListener("click", clearFp);
  document.getElementById("fp-clear-data").addEventListener("click", clearFp);

  // Family Plan projection controls
  document.querySelectorAll(".pill-btn[data-goal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      fpState.target = Number(btn.getAttribute("data-goal")) || 1000000;
      syncFpControlInputs();
      renderFamilyProjectionOnly();
    });
  });
  document.getElementById("fp-target").addEventListener("input", (e) => {
    fpState.target = Math.max(10000, Number(e.target.value) || 1000000);
    renderFamilyProjectionOnly();
  });
  document.getElementById("fp-return").addEventListener("input", (e) => {
    fpState.annualReturn = (Number(e.target.value) || 7) / 100;
    document.getElementById("fp-return-val").textContent = `${(fpState.annualReturn * 100).toFixed(1)}%`;
    renderFamilyProjectionOnly();
  });
  document.getElementById("fp-savings").addEventListener("input", (e) => {
    fpState.monthlySavings = Math.max(0, Number(e.target.value) || 0);
    document.getElementById("fp-savings-val").textContent = money(fpState.monthlySavings);
    renderFamilyProjectionOnly();
  });
  document.getElementById("fp-horizon").addEventListener("input", (e) => {
    fpState.horizonYears = Math.max(1, Number(e.target.value) || 15);
    document.getElementById("fp-horizon-val").textContent = `${fpState.horizonYears} yrs`;
    renderFamilyProjectionOnly();
  });
  document.getElementById("fp-drag").addEventListener("input", (e) => {
    fpState.inflationTaxDrag = Math.max(0, Number(e.target.value) || 0) / 100;
    document.getElementById("fp-drag-val").textContent = `${(fpState.inflationTaxDrag * 100).toFixed(2)}%`;
    renderFamilyProjectionOnly();
  });
  document.getElementById("fp-inc-floor").addEventListener("change", (e) => {
    fpState.includeCheckingAboveFloor = e.target.checked;
    renderFamilyProjectionOnly();
  });
  document.getElementById("fp-inc-ira").addEventListener("change", (e) => {
    fpState.includeIra = e.target.checked;
    renderFamilyProjectionOnly();
  });

  // Export plain & encrypted JSON
  document.getElementById("fp-export-plain").addEventListener("click", () => {
    if (!fpState.snapshot) return;
    downloadJsonFile(fpState.snapshot, `family-plan-${fpState.snapshot.as_of || "snapshot"}.json`);
    setFpStatus("fp-data-status", "Downloaded plain JSON snapshot.", "ok");
  });
  document.getElementById("fp-export-enc").addEventListener("click", async () => {
    if (!fpState.snapshot || !window.CryptoStore) return;
    const pass = await openCryptoModal(
      "Encrypt Snapshot Backup",
      "Choose a passphrase to encrypt this snapshot with AES-GCM (PBKDF2-SHA256) before downloading.",
      "Encrypt & Download"
    );
    if (!pass) return;
    try {
      const env = await window.CryptoStore.encryptPayload(fpState.snapshot, pass);
      downloadJsonFile(env, `family-plan-${fpState.snapshot.as_of || "snapshot"}.encrypted.json`);
      setFpStatus("fp-data-status", "Downloaded AES-GCM encrypted JSON snapshot.", "ok");
    } catch (err) {
      setFpStatus("fp-data-status", `Encryption failed: ${err && err.message ? err.message : String(err)}`, "err");
    }
  });
}

function boot() {
  initTheme();
  const sel = document.getElementById("preset");
  for (const o of PRESET_OPTIONS) sel.appendChild(el("option", { value: o.value, text: o.label }));
  document.getElementById("preset-note").textContent = PRESET_NOTE;
  syncMarketInputs();
  renderLegsEditor();
  renderSavedStrategies();
  updateMarketDataBanner();
  bind();

  // Restore stored Family Plan snapshot if present (always empty on fresh install)
  if (window.FamilyPlanLib) {
    const stored = window.FamilyPlanLib.loadStoredSnapshot();
    if (stored) {
      fpState.snapshot = stored;
      initFpControlsFromSnapshot(stored);
    }
  }

  const params = new URLSearchParams(window.location.search);
  const qp = params.get("preset");
  if (qp && PRESET_OPTIONS.some((o) => o.value === qp)) {
    applyPreset(qp);
  } else {
    refreshComputed();
  }

  const savedTab = localStorage.getItem(TAB_KEY);
  const qTab = params.get("tab");
  setActiveTab(qTab || savedTab || "options");

  setInterval(() => { state.nowMs = Date.now(); refreshComputed(); }, 15000);

  const standalone = window.navigator.standalone === true ||
    window.matchMedia("(display-mode: standalone)").matches;
  const hint = document.getElementById("install-hint");
  if (!standalone) hint.hidden = false;

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => { /* offline cache optional */ });
  }
}

document.addEventListener("DOMContentLoaded", boot);
