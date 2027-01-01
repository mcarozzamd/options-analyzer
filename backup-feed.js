/* Free backup quote & options-chain client.
 * Source: CBOE delayed quotes (https://www-api.cboe.com/delayed_quote/api/v2/options/{SYMBOL}).
 * No API key and no signup.
 *
 * CBOE returns Access-Control-Allow-Origin only for https://www.cboe.com, so a browser
 * on GitHub Pages cannot read the JSON directly. The free, no-signup relay
 * https://proxy.cors.dev/ forwards the public JSON and adds CORS headers for this origin.
 * Only the ticker symbol is sent. No token or personal data is involved.
 *
 * Returns the same normalized leg shape as MarketDataLib.fetchOptionLeg.
 */
(function (root) {
  "use strict";

  const SOURCE_ID = "cboe";
  const SOURCE_LABEL = "CBOE Delayed (Free · No Key)";
  const CBOE_OPTIONS = "https://www-api.cboe.com/delayed_quote/api/v2/options/";
  const RELAY_PREFIX = "https://proxy.cors.dev/";
  const CACHE_TTL_MS = 5 * 60 * 1000;
  const chainCache = new Map();

  function numOrNull(v) {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  /* OCC-style symbol: ROOT + YYMMDD + C/P + strike*1000 (8 digits).
   * The tail is fixed-width, so roots containing digits (adjusted series like B1SLA) parse cleanly
   * and are excluded later by requiring root === ticker.
   */
  function parseOccSymbol(sym) {
    const s = String(sym || "").trim().toUpperCase();
    if (s.length < 16) return null;
    const tail = s.slice(-15);
    if (!/^\d{6}[CP]\d{8}$/.test(tail)) return null;
    const root = s.slice(0, -15);
    if (!root) return null;
    return {
      root,
      expiration: "20" + tail.slice(0, 2) + "-" + tail.slice(2, 4) + "-" + tail.slice(4, 6),
      side: tail.charAt(6) === "P" ? "put" : "call",
      strike: Number(tail.slice(7)) / 1000,
    };
  }

  /* CBOE payload timestamp "YYYY-MM-DD HH:MM:SS" is UTC (matches the HTTP Date header). */
  function parseCboeUtc(ts) {
    const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(String(ts || ""));
    if (!m) return null;
    const ms = Date.parse(m[1] + "T" + m[2] + "Z");
    return Number.isFinite(ms) ? ms : null;
  }

  /* Underlying last_trade_time "YYYY-MM-DDTHH:MM:SS" has no zone; it is US/Eastern. */
  function easternWallTimeToMs(ts) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(ts || ""));
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3], h = +m[4], mi = +m[5], se = +(m[6] || 0);
    const guess = Date.UTC(y, mo - 1, d, h, mi, se);
    try {
      const fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        hourCycle: "h23",
        year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit",
      });
      const parts = {};
      for (const p of fmt.formatToParts(new Date(guess))) parts[p.type] = p.value;
      const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
      const offset = asUtc - guess; // ET offset at that instant
      return guess - offset;
    } catch {
      return guess + 5 * 3600 * 1000;
    }
  }

  function calendarDte(expiration) {
    const exp = Date.parse(expiration + "T00:00:00Z");
    if (!Number.isFinite(exp)) return null;
    const now = new Date();
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((exp - today) / 86400000);
  }

  function normalizeChain(json, ticker) {
    if (!json || typeof json !== "object" || !json.data || !Array.isArray(json.data.options)) {
      throw new Error("CBOE returned an unexpected response for " + ticker + ".");
    }
    const d = json.data;
    const contracts = [];
    const expirations = new Set();
    for (const row of d.options) {
      const p = parseOccSymbol(row && row.option);
      if (!p || p.root !== ticker) continue; // skip adjusted / non-standard roots
      expirations.add(p.expiration);
      contracts.push({ row, ...p });
    }
    if (!contracts.length) {
      throw new Error("CBOE chain for " + ticker + " has no standard option contracts.");
    }
    const current = numOrNull(d.current_price);
    const close = numOrNull(d.close);
    const spot = current && current > 0 ? current : close;
    const tradeMs = easternWallTimeToMs(d.last_trade_time);
    return {
      ticker,
      spot,
      close,
      contracts,
      expirations: Array.from(expirations).sort(),
      quoteTimeMs: tradeMs,
      snapshotMs: parseCboeUtc(json.timestamp),
      lastTradeTime: d.last_trade_time || null,
    };
  }

  async function fetchJson(url) {
    const res = await fetch(url, { method: "GET", headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  }

  async function loadChain(ticker, opts) {
    const force = opts && opts.force;
    const hit = chainCache.get(ticker);
    if (!force && hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.chain;

    const target = CBOE_OPTIONS + encodeURIComponent(ticker);
    let json = null;
    const via = "relay";
    try {
      json = await fetchJson(RELAY_PREFIX + target);
    } catch (err) {
      throw new Error(
        "Free CBOE backup feed unavailable for " + ticker +
        (err && err.message ? " (" + err.message + ")" : "") + "."
      );
    }
    const chain = normalizeChain(json, ticker);
    chain.via = via;
    chainCache.set(ticker, { at: Date.now(), chain });
    return chain;
  }

  function nearestExpirations(list, wanted, n) {
    const w = Date.parse(wanted + "T00:00:00Z");
    return list
      .slice()
      .sort((a, b) => Math.abs(Date.parse(a + "T00:00:00Z") - w) - Math.abs(Date.parse(b + "T00:00:00Z") - w))
      .slice(0, n || 3);
  }

  function selectContract(chain, expiration, strike, side) {
    let usedExpiration = expiration;
    let exactExpiration = true;
    let sameExp = chain.contracts.filter((c) => c.expiration === expiration && c.side === side);
    if (!sameExp.length) {
      const near = nearestExpirations(chain.expirations, expiration, 1);
      if (!near.length) {
        throw new Error("CBOE has no " + chain.ticker + " " + side + " contracts expiring " + expiration + ".");
      }
      usedExpiration = near[0];
      exactExpiration = false;
      sameExp = chain.contracts.filter((c) => c.expiration === usedExpiration && c.side === side);
    }
    let best = null;
    let bestDist = Infinity;
    for (const c of sameExp) {
      const dist = Math.abs(c.strike - strike);
      if (dist < bestDist) {
        bestDist = dist;
        best = c;
      }
    }
    return { contract: best, exact: bestDist < 0.0005, exactExpiration, requestedExpiration: expiration };
  }

  function quoteFromContract(chain, picked, side) {
    const row = picked.contract.row;
    const bid = numOrNull(row.bid);
    const ask = numOrNull(row.ask);
    const last = numOrNull(row.last_trade_price);
    let mid = null;
    if (bid !== null && ask !== null && (bid > 0 || ask > 0)) mid = (bid + ask) / 2;
    else if (last !== null && last > 0) mid = last;

    const rawIv = numOrNull(row.iv);
    const ivPct = rawIv !== null && rawIv > 0 ? (rawIv <= 5 ? rawIv * 100 : rawIv) : null;

    return {
      optionSymbol: row.option,
      underlying: chain.ticker,
      underlyingPrice: chain.spot,
      strike: picked.contract.strike,
      side,
      dte: calendarDte(picked.contract.expiration),
      bid,
      ask,
      mid,
      last,
      ivPct,
      delta: numOrNull(row.delta),
      gamma: numOrNull(row.gamma),
      theta: numOrNull(row.theta),
      vega: numOrNull(row.vega),
      rho: numOrNull(row.rho),
      openInterest: numOrNull(row.open_interest),
      volume: numOrNull(row.volume),
      updatedMs: chain.quoteTimeMs || chain.snapshotMs || Date.now(),
      snapshotMs: chain.snapshotMs,
      exactStrike: picked.exact,
      exactExpiration: picked.exactExpiration,
      requestedExpiration: picked.requestedExpiration,
      expiration: picked.contract.expiration,
      source: SOURCE_ID,
      sourceLabel: SOURCE_LABEL,
      via: chain.via,
      creditsRemaining: null,
    };
  }

  async function fetchOptionLeg(params) {
    const ticker = String(params.ticker || "").trim().toUpperCase();
    const expiration = String(params.expiration || "").trim();
    const strike = Number(params.strike);
    const side = String(params.side || "call").toLowerCase();

    if (!ticker) throw new Error("Enter a ticker symbol first.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiration)) throw new Error("Enter expiration as YYYY-MM-DD.");
    if (!(strike > 0)) throw new Error("Enter a positive strike price.");
    if (side !== "call" && side !== "put") throw new Error("Side must be call or put.");

    const chain = await loadChain(ticker, { force: params.force });
    const picked = selectContract(chain, expiration, strike, side);
    const q = quoteFromContract(chain, picked, side);
    q.requestedStrike = strike;
    return q;
  }

  async function fetchChain(ticker, opts) {
    const t = String(ticker || "").trim().toUpperCase();
    if (!t) throw new Error("Enter a ticker symbol first.");
    return loadChain(t, opts);
  }

  const api = {
    SOURCE_ID,
    SOURCE_LABEL,
    parseOccSymbol,
    parseCboeUtc,
    easternWallTimeToMs,
    normalizeChain,
    selectContract,
    fetchOptionLeg,
    fetchChain,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.CboeBackupLib = api;
})(typeof window !== "undefined" ? window : globalThis);
