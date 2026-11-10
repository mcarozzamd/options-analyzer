# Options Analyzer

A standalone, iPhone-friendly options risk-profile calculator. Open it on the web, or on iPhone in Safari tap **Share → Add to Home Screen**.

**Live:** https://mcarozzamd.github.io/options-analyzer/

This is a public, client-side tool. There is no account, no server, and no live market data. You enter spot, implied volatility, and fills. Pricing is a European Black-Scholes approximation (no dividends, no early exercise). It is an analysis tool only, not trade advice.

## Presets

The Screenshot preset menu includes the Live IRA TSLA calendars (Nov 6, 2026 book), the IREN Dec/Feb 30-call calendar and the IREN Jan 20C / Dec 30C diagonal (look-only, Nov 10, 2026 tickets), THEORETICAL TSLA structures marked from CBOE delayed quotes on Nov 10, 2026 (earlier Dec/Feb 20% OTM calendar, ATM calendar, and ATM/20% OTM diagonal; plus Dec11/Jan15 and Dec11/Feb19 410C calendars and a Dec11/Jan15 370C ATM calendar), and the older theta / vertical / calendar examples. Those entries are strikes, quantities, entry prices, and implied vols only.

## Usage

- Pick a preset, or enter legs yourself (up to 8).
- **Implied IV from entry** fills per-leg volatility from the entry price at the current spot and rate.
- The chart shows P/L today, at a chosen evaluation date, and at the first expiration (longer-dated legs marked to model). Tap or drag the chart for a readout.
- Export / import JSON to save a book.

## Home Screen (iPhone)

1. Open the live URL in **Safari** (not Chrome or an in-app browser).
2. Tap the Share button, then **Add to Home Screen**.
3. The app title is **Options Analyzer**. It can be used offline after the first visit (a small service worker caches the app shell).

## Note

The interactive Page in the chat and this web app are separate copies. Edits on the Page do not sync here automatically, and edits on this site do not write back to the Page.

## Local preview

Serve this folder over HTTP (required for the service worker):

```bash
python3 -m http.server 8765
```

Then open http://127.0.0.1:8765/
