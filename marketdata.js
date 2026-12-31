/* MarketData.app browser client & response parser.
 * Token is stored ONLY in localStorage and sent ONLY to https://api.marketdata.app.
 */
(function (root) {
  "use strict";

  const TOKEN_KEY = "op_marketdata_token_v1";
  const BASE_URL = "https://api.marketdata.app/v1";

  function getToken() {
    try {
      return (localStorage.getItem(TOKEN_KEY) || "").trim();
    } catch {
      return "";
    }
  }

  function setToken(token) {
    try {
      const clean = String(token || "").trim();
      if (clean) localStorage.setItem(TOKEN_KEY, clean);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore storage quota errors */
    }
  }

  function clearToken() {
    setToken("");
  }

  function pickFirst(arr, idx) {
    if (!Array.isArray(arr)) return null;
    const v = arr[idx];
    return v === undefined ? null : v;
  }

  function numOrNull(v) {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  /**
   * Parse a MarketData.app /v1/options/chain/{SYMBOL}/ response.
   * Returns normalized quote object or throws Error with a clear message.
   */
  function parseOptionChainResponse(json, opts) {
    if (!json || typeof json !== "object") {
      throw new Error("Empty or invalid response from MarketData.app.");
    }
    if (json.s === "no_data") {
      throw new Error("No option contract found for that ticker, expiration, strike, and side.");
    }
    if (json.s !== "ok") {
      throw new Error(json.errmsg || ("MarketData.app returned status: " + String(json.s || "error")));
    }

    const strikes = Array.isArray(json.strike) ? json.strike : [];
    const symbols = Array.isArray(json.optionSymbol) ? json.optionSymbol : [];
    const len = Math.max(strikes.length, symbols.length);
    if (len === 0) {
      throw new Error("Option chain returned zero contracts.");
    }

    let idx = 0;
    const targetStrike = opts && opts.strike != null ? Number(opts.strike) : null;
    const targetSide = opts && opts.side ? String(opts.side).toLowerCase() : null;
    if (targetStrike != null && Number.isFinite(targetStrike)) {
      let bestDist = Infinity;
      for (let i = 0; i < len; i++) {
        const s = numOrNull(strikes[i]);
        const side = json.side ? String(json.side[i] || "").toLowerCase() : null;
        if (targetSide && side && side !== targetSide) continue;
        if (s != null) {
          const dist = Math.abs(s - targetStrike);
          if (dist < bestDist) {
            bestDist = dist;
            idx = i;
          }
        }
      }
    }

    const bid = numOrNull(pickFirst(json.bid, idx));
    const ask = numOrNull(pickFirst(json.ask, idx));
    let mid = numOrNull(pickFirst(json.mid, idx));
    const last = numOrNull(pickFirst(json.last, idx));
    if (mid === null) {
      if (bid !== null && ask !== null) mid = (bid + ask) / 2;
      else if (last !== null) mid = last;
    }

    const rawIv = numOrNull(pickFirst(json.iv, idx));
    // MarketData.app returns IV as a decimal (e.g. 0.542 -> 54.2%).
    const ivPct = rawIv === null ? null : (rawIv <= 5 ? rawIv * 100 : rawIv);

    const updatedSec = numOrNull(pickFirst(json.updated, idx));
    const updatedMs = updatedSec !== null ? (updatedSec > 1e12 ? updatedSec : updatedSec * 1000) : null;

    return {
      optionSymbol: pickFirst(json.optionSymbol, idx),
      underlying: pickFirst(json.underlying, idx),
      underlyingPrice: numOrNull(pickFirst(json.underlyingPrice, idx)),
      strike: numOrNull(pickFirst(json.strike, idx)),
      side: pickFirst(json.side, idx),
      dte: numOrNull(pickFirst(json.dte, idx)),
      bid,
      ask,
      mid,
      last,
      ivPct,
      delta: numOrNull(pickFirst(json.delta, idx)),
      gamma: numOrNull(pickFirst(json.gamma, idx)),
      theta: numOrNull(pickFirst(json.theta, idx)),
      vega: numOrNull(pickFirst(json.vega, idx)),
      rho: numOrNull(pickFirst(json.rho, idx)),
      openInterest: numOrNull(pickFirst(json.openInterest, idx)),
      volume: numOrNull(pickFirst(json.volume, idx)),
      updatedMs,
    };
  }

  async function fetchOptionLeg(params) {
    const token = (params.token || getToken() || "").trim();
    if (!token) {
      throw new Error("NO_TOKEN");
    }
    const ticker = String(params.ticker || "").trim().toUpperCase();
    const expiration = String(params.expiration || "").trim();
    const strike = Number(params.strike);
    const side = String(params.side || "call").toLowerCase();

    if (!ticker) throw new Error("Enter a ticker symbol first.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiration)) throw new Error("Enter expiration as YYYY-MM-DD.");
    if (!(strike > 0)) throw new Error("Enter a positive strike price.");
    if (side !== "call" && side !== "put") throw new Error("Side must be call or put.");

    const url =
      BASE_URL +
      "/options/chain/" +
      encodeURIComponent(ticker) +
      "/?expiration=" +
      encodeURIComponent(expiration) +
      "&strike=" +
      encodeURIComponent(String(strike)) +
      "&side=" +
      encodeURIComponent(side);

    const res = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/json",
      },
    });

    const remaining = res.headers ? res.headers.get("x-api-ratelimit-remaining") : null;

    if (res.status === 401 || res.status === 403) {
      throw new Error("MarketData.app rejected the API token (HTTP " + res.status + "). Check Settings.");
    }
    if (res.status === 402 || res.status === 429) {
      throw new Error("MarketData.app daily credit limit reached (HTTP " + res.status + ").");
    }
    if (res.status === 404) {
      throw new Error("No option contract found for " + ticker + " " + expiration + " " + strike + " " + side + ".");
    }
    if (!res.ok && res.status !== 203) {
      let detail = "";
      try {
        const body = await res.json();
        if (body && body.errmsg) detail = ": " + body.errmsg;
      } catch {
        /* ignore */
      }
      throw new Error("MarketData.app HTTP " + res.status + detail);
    }

    const json = await res.json();
    const parsed = parseOptionChainResponse(json, { strike, side });
    return {
      ...parsed,
      creditsRemaining: remaining !== null ? Number(remaining) : null,
      httpStatus: res.status,
    };
  }

  async function testConnection(token) {
    const clean = String(token || getToken() || "").trim();
    if (!clean) {
      return { ok: false, message: "Paste your MarketData.app API token first." };
    }
    try {
      const res = await fetch(BASE_URL + "/stocks/quotes/AAPL/", {
        method: "GET",
        headers: {
          Authorization: "Bearer " + clean,
          Accept: "application/json",
        },
      });
      const remaining = res.headers ? res.headers.get("x-api-ratelimit-remaining") : null;
      if (res.status === 401 || res.status === 403) {
        return { ok: false, message: "Invalid token (HTTP " + res.status + ")." };
      }
      if (res.status === 402 || res.status === 429) {
        return { ok: false, message: "Token recognized, but daily credits are exhausted (HTTP " + res.status + ")." };
      }
      if (!res.ok && res.status !== 203) {
        return { ok: false, message: "Unexpected HTTP " + res.status + " from MarketData.app." };
      }
      const data = await res.json();
      if (data && data.s === "ok") {
        const extra = remaining !== null ? " (" + remaining + " credits left today)" : "";
        const delayedNote = res.status === 203 ? " · cached/delayed feed" : "";
        return { ok: true, message: "Connected to MarketData.app" + delayedNote + extra + "." };
      }
      return { ok: false, message: (data && data.errmsg) || "Connection test did not return ok." };
    } catch (err) {
      return { ok: false, message: "Network error: " + (err && err.message ? err.message : String(err)) };
    }
  }

  const api = {
    TOKEN_KEY,
    getToken,
    setToken,
    clearToken,
    parseOptionChainResponse,
    fetchOptionLeg,
    testConnection,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.MarketDataLib = api;
})(typeof window !== "undefined" ? window : globalThis);
