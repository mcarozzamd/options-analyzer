/* Family Plan — Interactive Financial Planning & Projection Calculator.
 * ZERO real household numbers exist in this public file.
 * Ships 100% empty; data loads only from user's localStorage, local JSON import, or explicit Generic Demo button.
 */
(function (root) {
  "use strict";

  const STORAGE_KEY = "op_family_plan_snapshot_v1";
  const MONTHS_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const RETIREMENT_RATES = [0.07, 0.10, 0.15, 0.20, 0.30, 0.40];

  function round2(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  }

  function addMonths(year, month, n) {
    const i = year * 12 + (month - 1) + n;
    return [Math.floor(i / 12), (i % 12) + 1];
  }

  function monthLabel(year, month) {
    return MONTHS_ABBR[month - 1] + " " + year;
  }

  function parseAsOfDate(asOfStr) {
    if (typeof asOfStr === "string" && /^\d{4}-\d{2}-\d{2}/.test(asOfStr)) {
      return { year: Number(asOfStr.slice(0, 4)), month: Number(asOfStr.slice(5, 7)) };
    }
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  }

  /**
   * Faithful port of projections.py months_to_invested:
   * Each month balance compounds at monthly equivalent of annual rate, then monthlyAdd is added.
   */
  function monthsToTargetInvested(startBalance, monthlyAdd, annualReturn, target, capMonths) {
    const cap = capMonths || 600;
    const rm = Math.pow(1 + annualReturn, 1 / 12) - 1;
    let bal = Number(startBalance) || 0;
    if (bal >= target) return 0;
    for (let t = 1; t <= cap; t++) {
      bal = bal * (1 + rm) + monthlyAdd;
      if (bal >= target - 0.005) return t;
    }
    return null;
  }

  /**
   * Faithful port of projections.py months_to_target (cash accumulates surplus, invested compounds).
   */
  function monthsToTargetLiquid(cash0, invested0, monthlySurplus, annualReturn, target, capMonths) {
    const cap = capMonths || 600;
    const rm = Math.pow(1 + annualReturn, 1 / 12) - 1;
    let cash = Number(cash0) || 0;
    let inv = Number(invested0) || 0;
    if (cash + inv >= target) return 0;
    for (let t = 1; t <= cap; t++) {
      inv = inv * (1 + rm);
      cash = cash + monthlySurplus;
      if (cash + inv >= target - 0.005) return t;
    }
    return null;
  }

  function arrivalInfo(asOf, months, targetLabel) {
    if (months === null) {
      return { months: null, calendar: "Not reached in 50 yrs" };
    }
    const [y, m] = addMonths(asOf.year, asOf.month, months);
    return { months, calendar: monthLabel(y, m) };
  }

  /**
   * Project multi-year balance path (yearly points 0..horizonYears) for Bear / Base / Bull + Real Base.
   * Supports investing monthly savings (retirement/wealth mode) and optional inflation/tax drag.
   */
  function buildProjectionSeries(opts) {
    const startBalance = Math.max(0, Number(opts.startBalance) || 0);
    const monthlyAdd = Number(opts.monthlyAdd) || 0;
    const baseReturn = Number(opts.annualReturn) || 0.07;
    const spread = Number(opts.scenarioSpread) || 0.03;
    const drag = Math.max(0, Number(opts.inflationTaxDrag) || 0);
    const years = Math.max(1, Math.min(40, Math.round(Number(opts.horizonYears) || 15)));
    const asOf = parseAsOfDate(opts.asOf);

    const bearRate = Math.max(-0.05, baseReturn - spread);
    const bullRate = Math.min(0.45, baseReturn + spread);
    const realBaseRate = (1 + baseReturn) / (1 + drag) - 1;

    function runCurve(annual) {
      const rm = Math.pow(1 + annual, 1 / 12) - 1;
      let bal = startBalance;
      const pts = [{ yearOffset: 0, label: String(asOf.year), balance: round2(bal) }];
      for (let y = 1; y <= years; y++) {
        for (let m = 0; m < 12; m++) {
          bal = Math.max(0, bal * (1 + rm) + monthlyAdd);
        }
        pts.push({ yearOffset: y, label: String(asOf.year + y), balance: round2(bal) });
      }
      return pts;
    }

    const bear = runCurve(bearRate);
    const base = runCurve(baseReturn);
    const bull = runCurve(bullRate);
    const realBase = runCurve(realBaseRate);

    return {
      years,
      startYear: asOf.year,
      rates: { bear: bearRate, base: baseReturn, bull: bullRate, realBase: realBaseRate },
      bear,
      base,
      bull,
      realBase,
    };
  }

  /**
   * Compute full household summary from a snapshot object.
   */
  function computeSummary(snap) {
    const accounts = Array.isArray(snap.accounts) ? snap.accounts : [];
    const manualAssets = Array.isArray(snap.manual_assets) ? snap.manual_assets : [];

    let checking = 0;
    let ira = 0;
    let taxable = 0;
    let cardBalance = 0;
    let locBalance = 0;
    let otherAssets = 0;
    let otherLiabilities = 0;
    let excludedCash = 0;

    for (const a of accounts) {
      const val = Number(a.current) || 0;
      const include = a.include_in_household_net_worth !== false;
      if (!include) {
        if (a.class === "cash" || a.class === "investment") excludedCash += val;
        continue;
      }
      if (a.role === "main_checking" || a.account_type === "checking") checking += val;
      else if (a.role === "rollover_ira" || a.account_type === "ira" || a.account_type === "retirement") ira += val;
      else if (a.role === "taxable_brokerage" || a.account_type === "brokerage") taxable += val;
      else if (a.account_type === "credit_card") cardBalance += val;
      else if (a.account_type === "line_of_credit") locBalance += val;
      else if (a.class === "liability") otherLiabilities += val;
      else otherAssets += val;
    }

    let manualTotal = 0;
    for (const m of manualAssets) {
      const v = Number(m.value);
      if (Number.isFinite(v) && v > 0) manualTotal += v;
    }

    const linkedAssets = round2(checking + ira + taxable + otherAssets);
    const linkedLiabilities = round2(cardBalance + locBalance + otherLiabilities);
    const linkedNetWorth = round2(linkedAssets - linkedLiabilities);
    const totalNetWorthWithManual = round2(linkedNetWorth + manualTotal);
    const floor = Number(snap.targets && snap.targets.checking_floor) || 20000;
    const floorGap = round2(checking - floor);
    const aboveFloor = round2(Math.max(0, floorGap));
    const investedTotal = round2(ira + taxable);

    const cardMtd = snap.card_mtd || {};
    const cardCap = Number(cardMtd.cap || (snap.targets && snap.targets.card_cap)) || 0;
    const cardSpent = Number(cardMtd.net_incl_pending) || 0;
    const cardSpentExOneOffs = cardMtd.net_incl_pending_ex_one_offs != null
      ? Number(cardMtd.net_incl_pending_ex_one_offs)
      : cardSpent;
    const cardVariance = round2(cardCap - cardSpent);
    const cardVarianceExOneOffs = round2(cardCap - cardSpentExOneOffs);

    return {
      checking: round2(checking),
      ira: round2(ira),
      taxable: round2(taxable),
      investedTotal,
      cardBalance: round2(cardBalance),
      locBalance: round2(locBalance),
      excludedCash: round2(excludedCash),
      linkedAssets,
      linkedLiabilities,
      linkedNetWorth,
      manualTotal: round2(manualTotal),
      totalNetWorthWithManual,
      floor,
      floorGap,
      aboveFloor,
      cardCap,
      cardSpent: round2(cardSpent),
      cardSpentExOneOffs: round2(cardSpentExOneOffs),
      cardVariance,
      cardVarianceExOneOffs,
    };
  }

  /**
   * Generic educational demo data using clearly fake round numbers.
   */
  function createGenericDemoSnapshot() {
    return {
      schema: "family-plan-snapshot-v1",
      is_demo: true,
      label: "Generic Demo Household (Fake Round Numbers)",
      as_of: "2026-12-31",
      accounts: [
        { id: "demo_checking", role: "main_checking", label: "Household Checking", class: "cash", account_type: "checking", current: 28000, include_in_household_net_worth: true },
        { id: "demo_ira", role: "rollover_ira", label: "Retirement IRA", class: "investment", account_type: "ira", current: 100000, include_in_household_net_worth: true },
        { id: "demo_taxable", role: "taxable_brokerage", label: "Taxable Brokerage", class: "investment", account_type: "brokerage", current: 25000, include_in_household_net_worth: true },
        { id: "demo_card", role: "primary_card", label: "Primary Credit Card", class: "liability", account_type: "credit_card", current: 1500, include_in_household_net_worth: true },
        { id: "demo_student", role: "student_checking", label: "Student Checking (Excluded)", class: "cash", account_type: "student_checking", current: 2000, include_in_household_net_worth: false },
      ],
      manual_assets: [
        { id: "home", label: "Home Equity (Optional)", value: null, note: "Enter your estimate locally if desired." },
        { id: "vehicles", label: "Vehicles (Optional)", value: null, note: "" },
      ],
      targets: {
        checking_floor: 20000,
        ira_target: 200000,
        liquid_target: 1000000,
        retirement_target: 3000000,
        card_cap: 6000,
      },
      card_mtd: {
        period: "2026-12-01 / 2026-12-31",
        net_incl_pending: 4800,
        net_incl_pending_ex_one_offs: 4200,
        one_offs_excluded: 600,
        cap: 6000,
        note: "Demo month-to-date card spend.",
      },
      sub_ledgers: [
        { name: "Child A Sub-Ledger", principal: 1000, current: 1120, pct_vs_principal: 12.0, note: "Demo proportional unit tracker" },
        { name: "Child B Sub-Ledger", principal: 500, current: 560, pct_vs_principal: 12.0, note: "Demo proportional unit tracker" },
      ],
      savings_windows: {
        trailing_12m: 5000,
        trailing_6m: 4200,
        trailing_3m: 5500,
      },
      projection_defaults: {
        monthly_savings: 5000,
        annual_return: 0.08,
        horizon_years: 15,
        inflation_tax_drag: 0.025,
        target: 3000000,
        include_checking_above_floor: true,
        include_ira: true,
      },
    };
  }

  function validateSnapshot(obj) {
    if (!obj || typeof obj !== "object") {
      throw new Error("Snapshot must be a JSON object.");
    }
    if (!Array.isArray(obj.accounts) || obj.accounts.length === 0) {
      throw new Error("Snapshot must include an 'accounts' array with at least one account.");
    }
    return obj;
  }

  function loadStoredSnapshot() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return validateSnapshot(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  function saveStoredSnapshot(snap) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snap));
    } catch {
      /* ignore */
    }
  }

  function clearStoredSnapshot() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }

  const api = {
    STORAGE_KEY,
    RETIREMENT_RATES,
    monthsToTargetInvested,
    monthsToTargetLiquid,
    arrivalInfo,
    parseAsOfDate,
    buildProjectionSeries,
    computeSummary,
    createGenericDemoSnapshot,
    validateSnapshot,
    loadStoredSnapshot,
    saveStoredSnapshot,
    clearStoredSnapshot,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.FamilyPlanLib = api;
})(typeof window !== "undefined" ? window : globalThis);
