/* Options Analyzer — standalone port of the Page analyzer. Same math, same presets. */
"use strict";

const MS_DAY = 86400000;
const YEAR_MS = MS_DAY * 365;
const PRESET_OPTIONS = [
  { value: "live", label: "0 · Live IRA calendars (Nov 6)" },
  { value: "iren", label: "IREN Dec/Feb 30C calendar" },
  { value: "irendiag", label: "IREN Jan27 20C / Dec26 30C diagonal" },
  { value: "tslacal20", label: "THEORETICAL TSLA Dec/Feb 445C calendar" },
  { value: "tslacalatm", label: "THEORETICAL TSLA Dec/Feb 370C ATM calendar" },
  { value: "tsladiag", label: "THEORETICAL TSLA Feb 370C / Dec 445C diagonal" },
  { value: "tsla410jan", label: "THEORETICAL TSLA Dec11/Jan15 410C calendar" },
  { value: "tsla410feb", label: "THEORETICAL TSLA Dec11/Feb19 410C calendar" },
  { value: "tsla370jan", label: "THEORETICAL TSLA Dec11/Jan15 370C ATM calendar" },
  { value: "theta8", label: "4 · Theta 8-leg what-if 340–370" },
  { value: "theta2", label: "5 · Theta 340/350 only (Schwab check)" },
  { value: "vertical", label: "1 · Vertical 350/370 Nov13" },
  { value: "calendar", label: "2 · Calendar 350 Dec4/Jan15" },
  { value: "combined", label: "3 · Combined (4 legs)" },
  { value: "blank", label: "Blank leg" },
];

const PRESET_NOTE =
  "Live IRA (default) is the Fri Nov 6 book: Dec4/Jan15 calendars 340×30, 350×35, 360×35, 370×30 with market marks and IVs implied at spot 359.34. IREN Dec/Feb 30C calendar is a look-only 50-lot from the Tue Nov 10 2026 ~7:07 AM CT ticket: mid debit 1.47 ($7,350), IVs implied from last prints 0.80 / 2.35 at spot 20.97 (r=4%, no dividend); long entry 2.27 so the net matches the mid limit. IREN Jan27 20C / Dec26 30C diagonal is a look-only 50-lot from the Tue Nov 10 2026 ~7:40 AM CT ticket: mid debit 3.87 ($19,350), IVs implied from last prints (Dec 30C 0.80, Jan 20C 4.70) at spot 20.63; long entry 4.67 so the net matches the mid limit. Theta 8-leg / 340/350 presets keep the prior what-if at spot 340.98. THEORETICAL TSLA presets are look-only CBOE delayed marks from Tue Nov 10 2026 8:00 AM CT at premarket spot 371.41 (r=4%, no dividend); entries use mid when within 10% of CBOE theo, otherwise theo, with IVs implied from those entries. Sized near $20k: 20-lot Dec/Feb 445C calendar debit 9.59 ($19,189); 13-lot Dec/Feb 370C ATM calendar debit 15.30 ($19,890); 5-lot Feb 370C / Dec 445C diagonal debit 35.82 ($17,910). Later THEORETICAL TSLA calendars use CBOE delayed marks from Tue Nov 10 2026 8:25 AM CT at premarket spot 371.42: 27-lot Dec11/Jan15 410C (30/60, 10% OTM, before earnings) debit 7.38 ($19,926); 12-lot Dec11/Feb19 410C (30/90, brackets earnings) debit 15.51 ($18,606); 22-lot Dec11/Jan15 370C ATM (30/60, before earnings) debit 8.82 ($19,415). Not a live ticket. Older presets: vertical debit 6.13; single calendar debit 9.35. Use Implied IV from entry / IV-shift to stress vol.";

function uid() {
  return Math.random().toString(36).slice(2, 10);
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

/** European Black-Scholes. Theta $/calendar-day; vega $ per 1 vol point. */
function blackScholes(S, K, T, r, sigma, isCall) {
  if (!(S > 0) || !(K > 0) || !(sigma >= 0) || !Number.isFinite(T)) {
    return { price: 0, delta: 0, gamma: 0, theta: 0, vega: 0 };
  }
  if (T <= 1e-10 || sigma < 1e-8) {
    const intrinsic = isCall ? Math.max(S - K, 0) : Math.max(K - S, 0);
    let delta = 0;
    if (isCall) delta = S > K ? 1 : S < K ? 0 : 0.5;
    else delta = S < K ? -1 : S > K ? 0 : -0.5;
    return { price: intrinsic, delta, gamma: 0, theta: 0, vega: 0 };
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
  return { price, delta, gamma, theta, vega };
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
  const abs = Math.abs(n);
  const core = abs.toLocaleString("en-US", {
    maximumFractionDigits: 0,
    minimumFractionDigits: 0,
  });
  if (n < 0) return `(\$${core})`;
  if (n > 0) return `\$${core}`;
  return "$0";
}

function moneySigned(n) {
  const sign = n > 0 ? "+" : n < 0 ? "−" : "";
  return `${sign}\$${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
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
    strike: 350,
    expiration: "2026-11-13",
    entry: 1,
    iv: "",
  };
}

function presetSpot(id) {
  if (id === "tslacal20" || id === "tslacalatm" || id === "tsladiag") return "371.41";
  if (id === "tsla410jan" || id === "tsla410feb" || id === "tsla370jan") return "371.42";
  if (id === "irendiag") return "20.63";
  if (id === "iren") return "20.97";
  if (id === "live") return "359.34";
  if (id === "theta8" || id === "theta2") return "340.98";
  if (id === "vertical" || id === "calendar" || id === "combined") return "362";
  return null;
}

function presetTicker(id) {
  if (id === "iren" || id === "irendiag") return "IREN";
  if (id === "blank") return null;
  return "TSLA";
}

function presetLegs(id) {
  if (id === "blank") return [blankLeg()];
  if (id === "vertical") {
    return [
      { id: uid(), side: "buy", qty: 10, right: "call", strike: 350, expiration: "2026-11-13", entry: 9.73, iv: "" },
      { id: uid(), side: "sell", qty: 10, right: "call", strike: 370, expiration: "2026-11-13", entry: 3.6, iv: "" },
    ];
  }
  if (id === "calendar") {
    return [
      { id: uid(), side: "buy", qty: 10, right: "call", strike: 350, expiration: "2027-01-15", entry: 27.1, iv: "" },
      { id: uid(), side: "sell", qty: 10, right: "call", strike: 350, expiration: "2026-12-04", entry: 17.75, iv: "" },
    ];
  }
  if (id === "theta2") {
    return [
      { id: uid(), side: "sell", qty: 30, right: "call", strike: 340, expiration: "2026-12-04", entry: 22.6, iv: "56.4" },
      { id: uid(), side: "sell", qty: 30, right: "call", strike: 350, expiration: "2026-12-04", entry: 17.625, iv: "55.1" },
      { id: uid(), side: "buy", qty: 30, right: "call", strike: 340, expiration: "2027-01-15", entry: 32.075, iv: "50.8" },
      { id: uid(), side: "buy", qty: 30, right: "call", strike: 350, expiration: "2027-01-15", entry: 27.075, iv: "49.8" },
    ];
  }
  if (id === "live") {
    return [
      { id: uid(), side: "sell", qty: 30, right: "call", strike: 340, expiration: "2026-12-04", entry: 30.57, iv: "48.16" },
      { id: uid(), side: "sell", qty: 35, right: "call", strike: 350, expiration: "2026-12-04", entry: 20.83, iv: "38.34" },
      { id: uid(), side: "sell", qty: 35, right: "call", strike: 360, expiration: "2026-12-04", entry: 15.59, iv: "38.59" },
      { id: uid(), side: "sell", qty: 30, right: "call", strike: 370, expiration: "2026-12-04", entry: 10.81, iv: "37.40" },
      { id: uid(), side: "buy", qty: 30, right: "call", strike: 340, expiration: "2027-01-15", entry: 40.23, iv: "45.86" },
      { id: uid(), side: "buy", qty: 35, right: "call", strike: 350, expiration: "2027-01-15", entry: 30.78, iv: "39.36" },
      { id: uid(), side: "buy", qty: 35, right: "call", strike: 360, expiration: "2027-01-15", entry: 25.58, iv: "39.16" },
      { id: uid(), side: "buy", qty: 30, right: "call", strike: 370, expiration: "2027-01-15", entry: 20.28, iv: "37.79" },
    ];
  }
  if (id === "iren") {
    return [
      { id: uid(), side: "buy", qty: 50, right: "call", strike: 30, expiration: "2027-02-19", entry: 2.27, iv: "109.07" },
      { id: uid(), side: "sell", qty: 50, right: "call", strike: 30, expiration: "2026-12-18", entry: 0.80, iv: "112.74" },
    ];
  }
  if (id === "irendiag") {
    // Schwab ticket Tue Nov 10 2026 ~7:40 AM CT. Mid debit 3.87 ($19,350).
    // IVs implied from last prints (Dec 30C 0.80, Jan 20C 4.70) at spot 20.63, r=4%, no dividend.
    // Long entry 4.67 = last short 0.80 + mid debit 3.87 so the net matches the limit.
    return [
      { id: uid(), side: "buy", qty: 50, right: "call", strike: 20, expiration: "2027-01-15", entry: 4.67, iv: "126.50" },
      { id: uid(), side: "sell", qty: 50, right: "call", strike: 30, expiration: "2026-12-18", entry: 0.80, iv: "116.49" },
    ];
  }
  if (id === "tslacal20") {
    // THEORETICAL look-only. CBOE delayed marks Tue Nov 10 2026 8:00 AM CT, spot 371.41.
    // 20-lot Dec/Feb 445C calendar, mid/theo entries, IVs implied from entry. Debit 9.59 ($19,189).
    return [
      { id: uid(), side: "buy", qty: 20, right: "call", strike: 445, expiration: "2027-02-19", entry: 12.5, iv: "43.80" },
      { id: uid(), side: "sell", qty: 20, right: "call", strike: 445, expiration: "2026-12-18", entry: 2.91, iv: "43.66" },
    ];
  }
  if (id === "tslacalatm") {
    // THEORETICAL look-only. CBOE delayed marks Tue Nov 10 2026 8:00 AM CT, spot 371.41.
    // 13-lot Dec/Feb 370C ATM calendar. Debit 15.30 ($19,890).
    return [
      { id: uid(), side: "buy", qty: 13, right: "call", strike: 370, expiration: "2027-02-19", entry: 38.73, iv: "46.47" },
      { id: uid(), side: "sell", qty: 13, right: "call", strike: 370, expiration: "2026-12-18", entry: 23.42, iv: "45.89" },
    ];
  }
  if (id === "tsladiag") {
    // THEORETICAL look-only. CBOE delayed marks Tue Nov 10 2026 8:00 AM CT, spot 371.41.
    // 5-lot Feb 370C / Dec 445C diagonal. Debit 35.82 ($17,910).
    return [
      { id: uid(), side: "buy", qty: 5, right: "call", strike: 370, expiration: "2027-02-19", entry: 38.73, iv: "46.47" },
      { id: uid(), side: "sell", qty: 5, right: "call", strike: 445, expiration: "2026-12-18", entry: 2.91, iv: "43.66" },
    ];
  }
  if (id === "tsla410jan") {
    // THEORETICAL look-only. CBOE delayed marks Tue Nov 10 2026 8:25 AM CT, spot 371.42.
    // 27-lot Dec11/Jan15 410C calendar (30/60, 10.4% OTM, both legs before earnings). Debit 7.38 ($19,926).
    return [
      { id: uid(), side: "buy", qty: 27, right: "call", strike: 410, expiration: "2027-01-15", entry: 13.8, iv: "42.54" },
      { id: uid(), side: "sell", qty: 27, right: "call", strike: 410, expiration: "2026-12-11", entry: 6.42, iv: "43.24" },
    ];
  }
  if (id === "tsla410feb") {
    // THEORETICAL look-only. CBOE delayed marks Tue Nov 10 2026 8:25 AM CT, spot 371.42.
    // 12-lot Dec11/Feb19 410C calendar (30/90, brackets est. earnings). Debit 15.51 ($18,606).
    return [
      { id: uid(), side: "buy", qty: 12, right: "call", strike: 410, expiration: "2027-02-19", entry: 21.93, iv: "44.78" },
      { id: uid(), side: "sell", qty: 12, right: "call", strike: 410, expiration: "2026-12-11", entry: 6.42, iv: "43.24" },
    ];
  }
  if (id === "tsla370jan") {
    // THEORETICAL look-only. CBOE delayed marks Tue Nov 10 2026 8:25 AM CT, spot 371.42.
    // 22-lot Dec11/Jan15 370C ATM calendar (30/60, before earnings) — daily theta / delta-reset core. Debit 8.82 ($19,415).
    return [
      { id: uid(), side: "buy", qty: 22, right: "call", strike: 370, expiration: "2027-01-15", entry: 30.17, iv: "44.79" },
      { id: uid(), side: "sell", qty: 22, right: "call", strike: 370, expiration: "2026-12-11", entry: 21.35, iv: "46.26" },
    ];
  }
  if (id === "theta8") {
    return [
      { id: uid(), side: "sell", qty: 30, right: "call", strike: 340, expiration: "2026-12-04", entry: 22.6, iv: "56.4" },
      { id: uid(), side: "sell", qty: 30, right: "call", strike: 350, expiration: "2026-12-04", entry: 17.625, iv: "55.1" },
      { id: uid(), side: "sell", qty: 30, right: "call", strike: 360, expiration: "2026-12-04", entry: 13.45, iv: "53.9" },
      { id: uid(), side: "sell", qty: 30, right: "call", strike: 370, expiration: "2026-12-04", entry: 10.05, iv: "53.0" },
      { id: uid(), side: "buy", qty: 30, right: "call", strike: 340, expiration: "2027-01-15", entry: 32.075, iv: "50.8" },
      { id: uid(), side: "buy", qty: 30, right: "call", strike: 350, expiration: "2027-01-15", entry: 27.075, iv: "49.8" },
      { id: uid(), side: "buy", qty: 30, right: "call", strike: 360, expiration: "2027-01-15", entry: 22.575, iv: "48.9" },
      { id: uid(), side: "buy", qty: 30, right: "call", strike: 370, expiration: "2027-01-15", entry: 18.775, iv: "48.4" },
    ];
  }
  return [
    { id: uid(), side: "buy", qty: 10, right: "call", strike: 350, expiration: "2026-11-13", entry: 9.73, iv: "" },
    { id: uid(), side: "sell", qty: 10, right: "call", strike: 370, expiration: "2026-11-13", entry: 3.6, iv: "" },
    { id: uid(), side: "buy", qty: 10, right: "call", strike: 350, expiration: "2027-01-15", entry: 27.1, iv: "" },
    { id: uid(), side: "sell", qty: 10, right: "call", strike: 350, expiration: "2026-12-04", entry: 17.75, iv: "" },
  ];
}

function probAbove(S, K, T, r, sig) {
  if (!(S > 0) || !(K > 0) || !(sig > 0) || !(T > 0)) return K < S ? 1 : 0;
  const d2 = (Math.log(S / K) + (r - 0.5 * sig * sig) * T) / (sig * Math.sqrt(T));
  return normCdf(d2);
}

function analyzeExtremes(legs, evalMs, r, globalIv, ivShiftPts) {
  const strikes = legs.map((l) => Number(l.strike) || 0);
  const maxK = Math.max(1, ...strikes);
  const hi = Math.max(maxK * 5, maxK + 500);
  const nCall = netCallQty(legs);
  const unlimitedProfit = nCall > 0;
  const unlimitedLoss = nCall < 0;
  const xs = [];
  const ys = [];
  const steps = 800;
  for (let i = 0; i <= steps; i++) {
    const S = (hi * i) / steps;
    xs.push(S);
    ys.push(positionPL(legs, S, evalMs, r, globalIv, ivShiftPts));
  }
  for (const k of strikes) {
    for (let d = -20; d <= 20; d += 0.25) {
      const S = Math.max(0, k + d);
      xs.push(S);
      ys.push(positionPL(legs, S, evalMs, r, globalIv, ivShiftPts));
    }
  }
  const order = xs.map((_, i) => i).sort((a, b) => xs[a] - xs[b]);
  const xsS = order.map((i) => xs[i]);
  const ysS = order.map((i) => ys[i]);
  const maxPnum = Math.max(...ysS);
  const maxLnum = Math.min(...ysS);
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
      if (dist < best) {
        best = dist;
        pl = sampleYs[j];
      }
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

/* ---------------- state ---------------- */

const state = {
  nowMs: Date.now(),
  ticker: "TSLA",
  spot: "359.34",
  rate: "4",
  globalIv: "40",
  rangePct: "30",
  ivShift: "0",
  preset: "live",
  legs: presetLegs("live"),
  evalFrac: 1,
  hoverIdx: null,
  status: "",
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
    today: light ? "#1A1A1A" : "#F5F5F5",
    eval: "#E8B84A",
    exp: "#5B9FD4",
    font: '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif',
  };
}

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

  let delta = 0, gamma = 0, theta = 0, vega = 0;
  const perLeg = [];
  for (const leg of legs) {
    const signed = legSignedQty(leg);
    const exp = expiryMs(leg.expiration);
    const T = Number.isFinite(exp) ? Math.max(0, yearsBetween(nowMs, exp)) : 0;
    const iv = effectiveIv(leg, ivN, ivShiftN);
    const g = blackScholes(spotN, Number(leg.strike) || 0, T, rateN, iv, leg.right === "call");
    delta += signed * 100 * g.delta;
    gamma += signed * 100 * g.gamma;
    theta += signed * 100 * g.theta;
    vega += signed * 100 * g.vega;
    perLeg.push({
      label: `${leg.side === "buy" ? "+" : "−"}${leg.qty} ${Number(leg.strike)} ${leg.right === "call" ? "C" : "P"} ${leg.expiration}`,
      delta: signed * 100 * g.delta,
      gamma: signed * 100 * g.gamma,
      theta: signed * 100 * g.theta,
      vega: signed * 100 * g.vega,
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
    volForProb, probs, greeks: { delta, gamma, theta, vega, perLeg }, skew,
    scenarioRows, daysToFirst,
  };
}

/* ---------------- render ---------------- */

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
  svg.style.maxWidth = "100%";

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

function fieldInput(leg, key, type, extra) {
  const input = el("input", { type, value: key === "iv" ? String(leg.iv) : String(leg[key]), ...(extra || {}) });
  if (type === "number") input.setAttribute("inputmode", "decimal");
  input.addEventListener("change", () => {
    if (key === "qty") leg.qty = Math.max(0, Number(input.value) || 0);
    else if (key === "strike" || key === "entry") leg[key] = Number(input.value) || 0;
    else if (key === "iv") leg.iv = input.value;
    else if (key === "expiration") leg.expiration = input.value;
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
  s.addEventListener("change", () => { leg.right = s.value; refreshComputed(); });
  return s;
}

function removeBtn(leg) {
  const b = el("button", { type: "button", class: "btn remove-leg", "aria-label": "Remove leg", text: "−" });
  b.disabled = state.legs.length <= 1;
  b.addEventListener("click", () => {
    if (state.legs.length <= 1) return;
    state.legs = state.legs.filter((l) => l.id !== leg.id);
    renderLegsEditor();
    refreshComputed();
  });
  return b;
}

function renderLegsEditor() {
  const host = document.getElementById("legs-editor");
  host.innerHTML = "";
  const tableWrap = el("div", { class: "table-wrap legs-desktop" });
  const table = el("table", { class: "legs-table" });
  const thead = el("thead", {}, el("tr", {},
    el("th", { text: "Side" }), el("th", { text: "Qty" }), el("th", { text: "CP" }),
    el("th", { text: "Strike" }), el("th", { text: "Expiration" }), el("th", { text: "Entry" }),
    el("th", { text: "IV%" }), el("th", { text: "" })
  ));
  const tbody = el("tbody");
  for (const leg of state.legs) {
    tbody.appendChild(el("tr", {},
      el("td", {}, sideSelect(leg)),
      el("td", { style: "width:64px" }, fieldInput(leg, "qty", "number", { min: "0", step: "1" })),
      el("td", { style: "width:72px" }, rightSelect(leg)),
      el("td", { style: "width:80px" }, fieldInput(leg, "strike", "number", { step: "0.5" })),
      el("td", { style: "width:130px" }, fieldInput(leg, "expiration", "date")),
      el("td", { style: "width:80px" }, fieldInput(leg, "entry", "number", { step: "0.01" })),
      el("td", { style: "width:72px" }, fieldInput(leg, "iv", "number", { step: "0.1", placeholder: "glob" })),
      el("td", { style: "width:40px" }, removeBtn(leg))
    ));
  }
  table.append(thead, tbody);
  tableWrap.appendChild(table);

  const cards = el("div", { class: "leg-cards" });
  state.legs.forEach((leg, i) => {
    const card = el("div", { class: "leg-card" },
      el("div", { class: "leg-card-head" },
        el("span", { text: `Leg ${i + 1}` }),
        removeBtn(leg)
      ),
      el("div", { class: "grid-2" },
        el("label", {}, "Side", sideSelect(leg)),
        el("label", {}, "Qty", fieldInput(leg, "qty", "number", { min: "0", step: "1" })),
        el("label", {}, "CP", rightSelect(leg)),
        el("label", {}, "Strike", fieldInput(leg, "strike", "number", { step: "0.5" })),
        el("label", {}, "Expiration", fieldInput(leg, "expiration", "date")),
        el("label", {}, "Entry", fieldInput(leg, "entry", "number", { step: "0.01" })),
        el("label", {}, "IV%", fieldInput(leg, "iv", "number", { step: "0.1", placeholder: "glob" }))
      )
    );
    cards.appendChild(card);
  });
  host.append(tableWrap, cards);
  refreshLegsHeading();
}

function refreshLegsHeading() {
  const h = document.getElementById("legs-heading");
  h.textContent = `Legs · ${state.ticker || "—"} (${state.legs.length}/8)`;
  document.getElementById("add-leg").disabled = state.legs.length >= 8;
}

function fmtBes(arr) {
  return arr.length === 0 ? "none in range" : arr.map((b) => b.toFixed(2)).join(", ");
}

function refreshComputed() {
  const m = compute();
  document.getElementById("asof").textContent = `As of ${formatStamp(state.nowMs)}`;

  const skewHost = document.getElementById("skew");
  skewHost.innerHTML = "";
  if (m.skew) {
    const flag = el("span", {
      class: `pill ${m.skew.favorable ? "ok" : "warn"}`,
      text: m.skew.favorable ? "FAVORABLE — short IV > long IV" : "UNFAVORABLE — short IV ≤ long IV",
    });
    const dl = el("dl", { class: "props" },
      el("div", {}, el("dt", { text: "Skew (short IV vs long IV)" }),
        el("dd", { text: `Short ${fmtNum(m.skew.shortIv, 2)}% · Long ${fmtNum(m.skew.longIv, 2)}% · edge ${fmtNum(m.skew.edge, 2)} vol pts` })),
      el("div", {}, el("dt", { text: "Skew flag" }), el("dd", {}, flag))
    );
    skewHost.appendChild(dl);
  } else {
    skewHost.appendChild(el("p", { class: "note", text: "Skew readout needs at least one long and one short leg (uses per-leg IV or global)." }));
  }

  const daysBit = m.daysToFirst != null ? ` · ${m.daysToFirst.toFixed(1)}d` : "";
  document.getElementById("eval-label").textContent = `Evaluation date (now → first expiration${daysBit}):`;
  document.getElementById("eval-stamp").textContent = formatStamp(m.evalMs);
  const evalSlider = document.getElementById("evalFrac");
  if (document.activeElement !== evalSlider) evalSlider.value = String(Math.round(state.evalFrac * 1000));

  const chartHost = document.getElementById("chart");
  chartHost.innerHTML = "";
  chartHost.appendChild(renderChart(m));

  const hoverEl = document.getElementById("hover-readout");
  if (state.hoverIdx != null && state.hoverIdx >= 0 && state.hoverIdx < m.xs.length) {
    const i = state.hoverIdx;
    hoverEl.innerHTML = `Price ${m.xs[i].toFixed(2)} &nbsp; <span style="color:var(--text)">Today ${moneySigned(m.todayYs[i])}</span> &nbsp; <span style="color:var(--gold)">Eval ${moneySigned(m.evalYs[i])}</span> &nbsp; <span style="color:var(--accent)">1st exp ${moneySigned(m.expYs[i])}</span>`;
  } else {
    hoverEl.textContent = "Hover or tap the chart for a crosshair readout.";
  }

  const netVal = m.netCash > 0
    ? `Debit ${money(m.netCash)} (${fmtNum(m.net, 2)}/sh)`
    : m.netCash < 0
      ? `Credit ${money(-m.netCash)} (${fmtNum(-m.net, 2)}/sh)`
      : "$0 even";
  const firstVal = m.firstExp != null
    ? `${formatYMD(m.firstExp)}${m.daysToFirst != null ? ` (${m.daysToFirst.toFixed(1)}d)` : ""}`
    : "—";
  const items = [
    ["Net debit / credit", netVal],
    ["First expiration (4pm ET)", firstVal],
    ["Last expiration", m.lastExp != null ? formatYMD(m.lastExp) : "—"],
    ["Breakevens · today", fmtBes(m.beToday)],
    ["Breakevens · eval date", fmtBes(m.beEval)],
    ["Breakevens · 1st expiration", fmtBes(m.beExp)],
    ["Max profit · 1st exp", m.extremes.maxP],
    ["Max loss · 1st exp", m.extremes.maxL],
    ["Net delta", fmtNum(m.greeks.delta, 2)],
    ["Net gamma", fmtNum(m.greeks.gamma, 4)],
    ["Net theta / day", moneySigned(m.greeks.theta)],
    ["Net vega (per 1 vol pt)", moneySigned(m.greeks.vega)],
  ];
  const props = document.getElementById("summary-props");
  props.innerHTML = "";
  for (const [k, v] of items) props.appendChild(el("div", {}, el("dt", { text: k }), el("dd", { text: v })));

  document.getElementById("prob-intro").innerHTML =
    `P(PROFIT) at first expiration (estimate) — lognormal mass where 1st-exp P/L &gt; 0, using ${m.volForProb ? `${(m.volForProb * 100).toFixed(1)}%` : "—"} IV (ATM leg if implied, else global, plus IV shift):`;
  const profit = Math.max(0, Math.min(100, m.probs.profitPct));
  const loss = Math.max(0, 100 - profit);
  const bar = document.getElementById("prob-bar");
  bar.innerHTML = "";
  const track = el("div", { class: "prob-track" },
    el("div", { class: "prob-loss", style: `width:${loss}%`, text: loss >= 10 ? `${loss.toFixed(0)}% loss` : "" }),
    el("div", { class: "prob-win", style: `width:${profit}%`, text: profit >= 10 ? `${profit.toFixed(0)}% profit` : "" })
  );
  bar.append(track, el("p", { class: "note", text: `P(PROFIT) ${profit.toFixed(1)}% · P(loss) ${loss.toFixed(1)}% · profitable region(s): ${m.probs.intervals}` }));

  const scBody = document.querySelector("#scenario-table tbody");
  scBody.innerHTML = "";
  for (const row of m.scenarioRows) {
    scBody.appendChild(el("tr", {},
      el("td", { text: `${row.pct >= 0 ? "+" : ""}${row.pct}%` }),
      el("td", { class: "num", text: row.S.toFixed(2) }),
      el("td", { class: "num", text: moneySigned(row.pl) })
    ));
  }

  const gBody = document.querySelector("#greeks-table tbody");
  gBody.innerHTML = "";
  for (const g of m.greeks.perLeg) {
    gBody.appendChild(el("tr", {},
      el("td", { text: g.label }),
      el("td", { class: "num", text: fmtNum(g.mid, 2) }),
      el("td", { class: "num", text: fmtNum(g.ivPct, 2) }),
      el("td", { class: "num", text: fmtNum(g.delta, 2) }),
      el("td", { class: "num", text: fmtNum(g.gamma, 4) }),
      el("td", { class: "num", text: fmtNum(g.theta, 2) }),
      el("td", { class: "num", text: fmtNum(g.vega, 2) })
    ));
  }

  const st = document.getElementById("status");
  if (state.status) { st.hidden = false; st.textContent = state.status; }
  else { st.hidden = true; st.textContent = ""; }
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
  const s = presetSpot(id);
  if (s != null) state.spot = s;
  const tkr = presetTicker(id);
  if (tkr != null) state.ticker = tkr;
  if (id === "live" || id === "theta8" || id === "theta2") state.rangePct = "30";
  if (id === "iren") { state.rangePct = "130"; state.globalIv = "109"; }
  if (id === "irendiag") { state.rangePct = "130"; state.globalIv = "126"; }
  if (id === "tslacal20") { state.rangePct = "60"; state.globalIv = "44"; }
  if (id === "tslacalatm") { state.rangePct = "40"; state.globalIv = "46"; }
  if (id === "tsladiag") { state.rangePct = "50"; state.globalIv = "46"; }
  if (id === "tsla410jan") { state.rangePct = "40"; state.globalIv = "43"; }
  if (id === "tsla410feb") { state.rangePct = "40"; state.globalIv = "45"; }
  if (id === "tsla370jan") { state.rangePct = "30"; state.globalIv = "45"; }
  if (id === "live") state.globalIv = "40";
  state.evalFrac = 1;
  state.ivShift = "0";
  state.hoverIdx = null;
  state.status = `Loaded preset: ${id}`;
  syncMarketInputs();
  renderLegsEditor();
  refreshComputed();
}

function implyAll() {
  const spotN = Number(state.spot) || 0;
  const rateN = (Number(state.rate) || 0) / 100;
  let ok = 0, fail = 0;
  state.legs = state.legs.map((leg) => {
    const exp = expiryMs(leg.expiration);
    const T = Number.isFinite(exp) ? Math.max(0, yearsBetween(state.nowMs, exp)) : 0;
    const target = Number(leg.entry) || 0;
    const vol = implyVol(spotN, Number(leg.strike) || 0, T, rateN, leg.right === "call", target);
    if (vol === null) { fail += 1; return { ...leg, iv: "0" }; }
    ok += 1;
    return { ...leg, iv: (vol * 100).toFixed(2) };
  });
  state.ivShift = "0";
  state.status = fail
    ? `Implied IV on ${ok} leg(s); ${fail} at/below intrinsic → IV set 0 (today P/L may not be flat).`
    : `Implied IV filled on ${ok} leg(s). Today P/L at spot should be ~$0 before an IV shift.`;
  syncMarketInputs();
  renderLegsEditor();
  refreshComputed();
}

function exportJson() {
  const payload = {
    ticker: state.ticker,
    spot: Number(state.spot) || 0,
    rate: Number(state.rate) || 0,
    globalIv: Number(state.globalIv) || 0,
    rangePct: Number(state.rangePct) || 25,
    ivShift: Number(state.ivShift) || 0,
    legs: state.legs.map(({ id, ...rest }) => rest),
  };
  document.getElementById("jsonBox").value = JSON.stringify(payload, null, 2);
  state.status = "Exported JSON below — copy to save.";
  refreshComputed();
}

function importJson() {
  try {
    const data = JSON.parse(document.getElementById("jsonBox").value);
    if (data.ticker) state.ticker = String(data.ticker);
    if (data.spot != null) state.spot = String(data.spot);
    if (data.rate != null) state.rate = String(data.rate);
    if (data.globalIv != null) state.globalIv = String(data.globalIv);
    if (data.rangePct != null) state.rangePct = String(data.rangePct);
    if (data.ivShift != null) state.ivShift = String(data.ivShift);
    if (Array.isArray(data.legs) && data.legs.length > 0) {
      state.legs = data.legs.slice(0, 8).map((l) => ({
        id: uid(),
        side: l.side === "sell" ? "sell" : "buy",
        qty: Number(l.qty) || 0,
        right: l.right === "put" ? "put" : "call",
        strike: Number(l.strike) || 0,
        expiration: String(l.expiration || "2026-11-13"),
        entry: Number(l.entry) || 0,
        iv: l.iv != null ? String(l.iv) : "",
      }));
    }
    state.status = "Imported JSON.";
    syncMarketInputs();
    renderLegsEditor();
    refreshComputed();
  } catch {
    state.status = "Import failed — check JSON.";
    refreshComputed();
  }
}

function applyTheme(mode) {
  document.body.classList.remove("theme-light", "theme-dark");
  if (mode === "light") document.body.classList.add("theme-light");
  if (mode === "dark") document.body.classList.add("theme-dark");
  const light = document.body.classList.contains("theme-light") ||
    (!document.body.classList.contains("theme-dark") && window.matchMedia("(prefers-color-scheme: light)").matches);
  document.getElementById("theme-color-meta").setAttribute("content", light ? "#f3f5f8" : "#0C1520");
  try { localStorage.setItem("oa-theme", mode); } catch { /* ignore */ }
}

function initTheme() {
  let mode = "system";
  try { mode = localStorage.getItem("oa-theme") || "system"; } catch { /* ignore */ }
  applyTheme(mode);
}

function cycleTheme() {
  const hasL = document.body.classList.contains("theme-light");
  const hasD = document.body.classList.contains("theme-dark");
  if (!hasL && !hasD) applyTheme("dark");
  else if (hasD) applyTheme("light");
  else applyTheme("system");
  refreshComputed();
}

function bind() {
  const bindVal = (id, key) => {
    const n = document.getElementById(id);
    n.addEventListener("input", () => { state[key] = n.value; if (key === "ticker") refreshLegsHeading(); refreshComputed(); });
  };
  bindVal("ticker", "ticker");
  bindVal("spot", "spot");
  bindVal("rate", "rate");
  bindVal("globalIv", "globalIv");
  bindVal("rangePct", "rangePct");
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
  document.getElementById("export-json").addEventListener("click", exportJson);
  document.getElementById("import-json").addEventListener("click", importJson);
  document.getElementById("theme-toggle").addEventListener("click", cycleTheme);
}

function boot() {
  initTheme();
  const sel = document.getElementById("preset");
  for (const o of PRESET_OPTIONS) sel.appendChild(el("option", { value: o.value, text: o.label }));
  document.getElementById("preset-note").textContent = PRESET_NOTE;
  syncMarketInputs();
  renderLegsEditor();
  bind();
  const params = new URLSearchParams(window.location.search);
  const qp = params.get("preset");
  if (qp && PRESET_OPTIONS.some((o) => o.value === qp)) {
    applyPreset(qp);
  } else {
    refreshComputed();
  }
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
