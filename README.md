# Options & Plan (Unified Finance & Options PWA)

Installable iPhone Home Screen Progressive Web App combining:

1. **Options Lab** — Multi-leg option risk profile analyzer (European Black-Scholes) with optional direct browser auto-fetch of spot price, bid/ask/mid, implied volatility, and Greeks via a user-supplied **MarketData.app** API token (stored strictly in `localStorage`), plus local strategy save/load.
2. **Family Plan** — Zero-data public shell for household net worth, cash floor, monthly card cap, sub-ledger tracking, and interactive multi-year Bear/Base/Bull wealth projections. Supports local JSON import/export and native Web Crypto **AES-GCM** passphrase encryption.

## Privacy
- **Zero personal financial data or API keys are stored in this repository.**
- All imported snapshots, saved option strategies, and API tokens live strictly in the user's browser `localStorage`.
