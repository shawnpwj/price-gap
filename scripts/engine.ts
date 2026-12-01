// PRICE GAP ENGINE — shared core.
//
// Extracted from price-gap.ts on 2026-09-09 so the single-project CLI and the
// all-developments batch run cannot drift apart. price-gap.ts is now a thin CLI
// over this module; price-gap-all.ts is the batch.
//
// METHOD (Shawn's, 2026-07-19/20) is unchanged and documented at each step below.
// Adjustments are applied TO THE COMPARABLE, never to the subject — the subject is
// the fixed reference line and every comparable is restated as "what this project
// would be worth if it had the subject's lease, tenure, MRT access and rule regime".
// A comparable landing ABOVE the subject's PSF implies the subject is UNDERVALUED.
//
// TWO CONSTANT SETS run side by side (Shawn, 2026-09-09). `judgement` is the set the
// engine has always used, each figure set by judgement. `measured` is the set the
// calibration study fitted against the market (price-gap/calibration/). Neither is
// written into the other: the constants are a parameter, so the whole 1,845-development
// run IS the audit surface for the measured set rather than something that waits on it.

import { promises as fs, readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const UPSTREAM = path.resolve(ROOT, "..", "property-analyzer");
export const D = (f: string) => path.join(UPSTREAM, "data", f);

// ── Structural screens — shared by BOTH constant sets ────────────────────────
// These are "is this even a comparable building", not "what is a year of lease worth",
// so calibrating a constant never moves them.
export const AGE_EXCLUDE_YEARS = 15;
// The LEASEHOLD twin of the age screen above, and it closes the hole that screen left.
// A freehold comparable more than 15 years older than the subject was already dropped; a
// LEASEHOLD one 30 years older was not, so distance-ranked selection kept handing the
// ladder projects it had to rebuild rather than adjust. AMO RESIDENCE is the case that
// found it: BISHAN PARK CONDOMINIUM (lease 1991 vs 2021) sat 390 m away and needed 83% of
// its own price added to stand in for a 2021 launch, while THE PANORAMA (2013, 757 m) and
// LENTORIA (2022, 1,448 m) needed 15% and 2% and were never reached. The old comparables
// were also manufacturing most of the apparent disagreement between the two constant sets:
// vintage-matched, the two sets agree on Amo. Same 15 years, same "only while MIN_COMPS
// survive" guard, same disclosure. Constant-set INDEPENDENT by design, so both columns
// still see the identical pool. (Shawn, 2026-09-09.)
export const LEASE_GAP_EXCLUDE_YEARS = 15;
export const MIN_COMPS = 2;
export const OUTLIER_BAND = 0.20;
export const CONSTRUCTION_YEARS = 6;
export const MIN_UNITS = 200;
export const MIN_MONTHS_IN_WINDOW = 2;
// EXPANDING RADIUS. A fixed 1.5 km treats a dense stretch of D15 and a thin pocket of D20
// the same way: in the dense one it reaches past every good comparable, in the thin one it
// runs out. Start tight, widen only while short of comparables, and report which ring was
// used. Shawn's instinct, 2026-09-09 — he reached for "1 km from Mayflower, or 1 km from
// Ai Tong" when Amo's own surroundings looked thin. Measured, neither of those catchments
// adds a single project the 1.5 km ring did not already contain (they sit INSIDE it, Amo
// being 562 m from the station), so the honest form of the idea is not a different anchor
// but a wider ring when the tight one is short.
// SHAWN'S SELECTION RULE, 2026-09-13: "DISTANCE > LEASE TYPE > EXTEND DISTANCE > LEASE TYPE".
// Distance still wins — but WITHIN a rung, a same-tenure comparable is taken ahead of an
// opposite-tenure one, and only when the rung cannot fill up does it widen. The 500 m rung is
// new and is what makes the rule bite: at the old first rung of 1,000 m almost everything was
// already in the net, so a tenure preference inside it would have been a re-rank of the whole
// pool rather than the tight next-door read he is describing. This does NOT reinstate the
// comparability ranking retired on 2026-09-10 — inside a tenure class the order is still pure
// distance, and tenure never overrides a nearer rung.
export const RADIUS_LADDER = [500, 1000, 1500, 2000];
export const MAX_RADIUS_M = RADIUS_LADDER[RADIUS_LADDER.length - 1];
// How many comparables the ladder is trying to reach before it stops widening.
export const TARGET_COMPS = 3;

// RANKING IS BY DISTANCE. Shawn, 2026-09-10: "I want the closest match to be based on
// distance, not tenure. because tenure is already filtered to <15 years, so that is fine."
//
// The reasoning is that the SCREENS already do the comparability work — a leasehold more
// than 15 years apart in lease start is excluded outright, as is a freehold more than 15
// years older — so everything that survives is acceptable on vintage, and among acceptable
// candidates the nearest building is the truest comparable. Location is the dominant term
// in what a home is worth, and the screens mean distance can no longer surface the 1991
// lease that started this.
//
// This REPLACES a weighted comparability score (vintage 2.0 / distance 1.0 / station 0.6 /
// tenure 0.8) that ran from 2026-09-09 to 2026-09-10. That score is gone rather than
// retired-in-place: a second ordering nothing calls is a trap, not a record. What it cost
// is measured — median adjustment load rises from 7.7% to 11.3% under distance, because a
// nearer building can be further apart in vintage.
export const PSF_WINDOW_MONTHS = 12;
// THE WORKUP WINDOW LADDER. Shawn, 2026-09-10: "can we use the last 6 - MAXIMUM 12 months
// average psf as the gauge?" It was already 12, never 24 — but 12 flat, so a development
// with plenty of recent trade was still being averaged over a year.
//
// ONE window per workup, never a mix: the subject and all three comparables are read over
// the SAME months, because comparing a subject's last 6 months against a comparable's last
// 12 prices whatever the market did in between. The ladder takes the freshest window that
// yields a full set, and the window travels with the figures.
//
// 6 alone was measured and rejected: on the 3BR view a hard 6-month window leaves 411
// developments with no workup at all against 74 at twelve. 6 -> 9 -> 12 keeps the freshness
// where the data supports it and the coverage where it does not.
export const WORKUP_WINDOW_LADDER = [6, 9, 12];

// The LRT line codes. Punggol/Sengkang East-West-Central, and Bukit Panjang.
export const LRT_LINES = new Set(["PE", "PW", "PTC", "SE", "SW", "STC", "BP"]);
// TWELVE MONTHS IS A HARD CEILING. Shawn, 2026-09-10, choosing it over the rescue with the
// cost stated: nothing is ever averaged over more than a year.
//
// This REVERSES his 2026-09-09 ruling that every development should carry a workup even
// before it transacts. That rescue reached back 24, 36 and 60 months and covered 285
// bedroom views across roughly 60 developments; they now carry no workup at all rather than
// a figure built on caveats up to five years old. He was shown that trade and took it.
//
// The subject walks the SAME ladder as the workup, never past it — see WORKUP_WINDOW_LADDER.
export const SUBJECT_WINDOW_LADDER = WORKUP_WINDOW_LADDER;
export const HARMONISATION_FROM = 2023;   // lease starts from this year are post-rule
// ...EXCEPT a development whose plans were filed before 1 Jun 2023 although its lease starts later —
// en blocs above all, whose new lease is granted after the plans (Chuan Park: lease 2024, plans
// pre-rule). Read off each one's floor plans into ../harmonisation-overrides.json (Shawn, 2026-10-27).
export const PRE_HARMONISED: Set<string> = new Set(
  JSON.parse(readFileSync(new URL("../harmonisation-overrides.json", import.meta.url), "utf8")).pre
    .map((e: { name: string }) => e.name.toUpperCase()));
export const preOverride = (d: any) => PRE_HARMONISED.has(String(d?.name ?? "").toUpperCase().trim());
// Post-rule = measured under the harmonised area definition. One test, used for both sides.
export const isPostRule = (d: any) =>
  d?.tenure?.leaseStart != null && d.tenure.leaseStart >= HARMONISATION_FROM && !preOverride(d);
export const BEDS = ["All", "1BR", "2BR", "3BR", "4BR+"];

// Straight-line metres -> walking minutes, for the judgement set's walk-minute bands.
const CIRCUITY = 1.3;
const METRES_PER_MIN = 80;

export type Band = "near" | "mid" | "far";

// One leg of a vintage adjustment: a run of years all priced at the same rate.
// A gap wholly inside one band has a single part, which is the ordinary case and renders
// exactly as the old single-rate step did. Only a gap that SPANS the boundary has two.
export interface VintagePart { years: number; rate: number; from: number; to: number }
export interface VintageAdj { total: number; parts: VintagePart[]; yrs: number }

// Price a year range piecewise across one boundary, signed from `from` to `to`.
// DIRECTION IS THE WHOLE POINT OF THE SIGN: the engine adjusts a comparable TO the subject,
// so a comparable NEWER than the subject must come DOWN. Integrate over the span either way
// and flip once, rather than trying to carry the sign through the split.
export const piecewise = (from: number, to: number, bound: number,
                          pre: number, post: number): VintageAdj => {
  const lo = Math.min(from, to), hi = Math.max(from, to), sign = to >= from ? 1 : -1;
  const parts: VintagePart[] = [];
  const preYrs = Math.max(0, Math.min(hi, bound) - lo);
  const postYrs = Math.max(0, hi - Math.max(lo, bound));
  if (preYrs > 0) parts.push({ years: preYrs, rate: pre, from: lo, to: Math.min(hi, bound) });
  if (postYrs > 0) parts.push({ years: postYrs, rate: post, from: Math.max(lo, bound), to: hi });
  const total = sign * parts.reduce((a, p) => a + p.years * p.rate, 0);
  return { total, parts, yrs: to - from };
};

export interface Constants {
  key: "judgement" | "measured";
  label: string;
  blurb: string;
  // Vintage. `leaseAdj(from, to)` is the TOTAL psf for moving from the comparable's lease
  // start to the subject's, signed. It is a function of the two years and not of one rate,
  // because the measured set SPLITS a gap that spans the band boundary and prices each side
  // at its own rate (Shawn, 2026-09-13).
  //
  // WHY THIS REPLACED `leaseRate(midpoint)`. The old form assigned the whole gap to one band
  // by where the pair was centred, which put a CLIFF in the middle of the rule: lease starts
  // 2001-vs-2020 are centred 2010.5 and took $24.7 across all 19 years ($469); shift both ends
  // one year and they are centred 2011.5 and took $42.3 across all 19 ($804). Same gap, same
  // stock, 1.7x apart. Splitting the gap removes the edge and wins on 92% of held-out folds.
  //
  // THE BOUNDARY IS HAND-SET AND STAYS THAT WAY. A knot fitted to this cut lands on 2012 with
  // 82% bootstrap confidence and lands on 2006 three years earlier with none — it does not
  // replicate, so it is not fitted. See lease-pairs.py's standing warning about the dead knee.
  leaseAdj: (fromYear: number, toYear: number) => VintageAdj;
  leaseRateLabel: string;
  // Freehold-vs-freehold age — the same split form on the TOP clock.
  // MEASURED SEPARATELY FROM THE LEASE RATE (age-pairs.json, 2026-09-13) because between two
  // freeholds there is no lease to lengthen: what is left is the price of a newer building
  // alone. That is roughly HALF the lease rate on older stock and nearly the same on new —
  // the signature of lease decay, present in one and absent in the other, and it is why the
  // lease rate must not be borrowed for this case.
  // ERA-MATCHED the two agree: freehold pairs completed 2015+ read $41.2/yr against the
  // leasehold band's $42.3, and the gap the lease curve predicts at 85 years left is ~$3.
  ageAdjFH: (fromTopYear: number, toTopYear: number) => VintageAdj;
  ageRateFHLabel: string;
  // Tenure, applied AFTER vintage, as a proportion of the running subtotal.
  // `leaseLeft` is the leasehold side's remaining years where it is known.
  tenurePremium: (leaseLeft: number | null) => number;
  tenureLabel: string;
  // MRT. The band CUTS differ between the sets and must travel with the magnitudes:
  // the judgement set bands on walk minutes (5/10 min), the measured study banded on
  // straight-line metres (400/800 m) and its figures are only valid on those cuts.
  mrtBandOf: (metres: number) => Band;
  mrtBandCutLabel: string;
  mrtBandPsf: Record<string, number>;
  harmonisationUplift: number;
  integratedPremium: number;
}

const roundTo = (x: number, n: number) => Math.round(x * 10 ** n) / 10 ** n;

// RETIRED 2026-09-09 on Shawn's audit. Kept, not deleted: it is the record of what the
// engine used to charge, it is what the calibration page compares against, and the reasoning
// behind each figure is worth more than the figure. It is no longer a live option — nothing
// runs against it, and the workup no longer offers it as a second column.
//
// Why it was retired: on held-out pairs of real neighbouring projects the measured form is
// 26% closer to the market (error 289 against this set's 389; no adjustment at all is 412).
// Its $200 mid-to-far rail band sits OUTSIDE the measured 95% range of $120-194; the rest of
// its figures are inside their ranges but centred wrong.
export const JUDGEMENT: Constants = {
  key: "judgement",
  label: "Engine constants (retired)",
  blurb: "What the engine charged before the calibration study. Retired 2026-09-09; kept as the record of what was replaced.",
  leaseAdj: (f, t) => piecewise(f, t, Infinity, 40, 40),
  leaseRateLabel: "$40 psf per year, flat",
  ageAdjFH: (f, t) => piecewise(f, t, Infinity, 10, 10),
  ageRateFHLabel: "$10 psf per year, flat",
  tenurePremium: () => 0.15,
  tenureLabel: "divide by 1.15",
  mrtBandOf: (m) => {
    const mins = (m * CIRCUITY) / METRES_PER_MIN;
    return mins < 5 ? "near" : mins <= 10 ? "mid" : "far";
  },
  mrtBandCutLabel: "walk minutes — under 5 / 5–10 / over 10",
  mrtBandPsf: { "near|mid": 50, "mid|far": 200, "near|far": 250 },
  harmonisationUplift: 0.07,
  integratedPremium: 0.05,
};

// Every measured figure below is READ FROM the calibration JSONs at load time by
// loadMeasured(), never hardcoded — an earlier calibration script copied 25/44 in as
// literals and they went stale the moment the fit was re-run. These are the shapes only.
// THE constants. Measured against the market by the calibration study and adopted on
// Shawn's audit, 2026-09-09 — the ruling the study had been waiting on since it opened.
// Read from the calibration JSONs at load time and never hardcoded here: an earlier script
// copied 25/44 in as literals and they went stale the moment the fit was re-run.
export const loadConstants = () => loadMeasured();

// Where each tenure band was measured: the average lease left of its pairs (tenure-pairs.py's
// MIXED rows, re-read 2026-10-22), keyed by the band's floor. tenure-pairs.json does not carry
// it yet; layout-gap/build.py holds the same three numbers.
const TENURE_AT: Record<number, number> = { 90: 91.0, 75: 84.3, 60: 68.5 };
// Measured build time, lease start to TOP (tenure-pairs.json construction_years) — sets the lease a
// leasehold completed in the freehold's TOP year would have started. Read at load time.
let TENURE_BUILD_YEARS = 4;

export async function loadMeasured(): Promise<Constants> {
  const C = (f: string) => path.join(ROOT, "calibration", f);
  const [lease, mrt, tenure, integ, age] = await Promise.all(
    ["lease-pairs.json", "mrt-pairs.json", "tenure-pairs.json", "integrated-pairs.json",
     "age-pairs.json"]
      .map(async (f) => JSON.parse(await fs.readFile(C(f), "utf8")))
  );
  // Lease: two bands, and the gap SPLIT at the boundary rather than read at its midpoint
  // (calibration §3, changed 2026-09-13). lease-pairs.py publishes the piecewise fit as `pw`;
  // tenure-pairs.json's midpoint bands are the fallback for an older JSON that predates it,
  // and they are a DIFFERENT FIT — $24.7/$42.3 against the piecewise $21.9/$46.5 — so a
  // fallback is a visibly different answer, not a rounding difference.
  const pw = lease.pw as { bound: number; pre: number; post: number } | undefined;
  const bands = pw ? { old: pw.pre, new: pw.post }
                   : (tenure.bands as { old: number; new: number });
  const bound = pw ? pw.bound : (tenure.band_bound as number);
  // Tenure: the headline is the "vintage, then % premium" fit, which is the order the
  // engine applies. Where the leasehold side's remaining lease is known, the measured
  // gradient is used instead — the freehold premium is not one number, it widens as
  // the lease shortens (11% at 90+ years left, 22% at 60–74).
  // The study fitted three lease-left bands and marked the remaining two THIN, with no
  // figure at all — under-60-left has 4 pairs. Those are dropped, not filled in, and a
  // shorter lease than the last measured band CLAMPS to it rather than extrapolating
  // the widening past where anything was observed.
  // Shawn, 2026-11-07: the premium is read at the lease the leasehold would have AT THE FREEHOLD'S
  // TOP ("if i convert Skyline from Freehold to Leasehold, i have to put it in the 75-89 years of
  // lease left category"). gradient_aged is keyed that way and carries its own `at`; the older
  // as-it-stands gradient is the fallback for a JSON that predates it.
  const aged = Array.isArray(tenure.slices.gradient_aged);
  if (typeof tenure.construction_years === "number") TENURE_BUILD_YEARS = tenure.construction_years;
  const grad = ((aged ? tenure.slices.gradient_aged : tenure.slices.gradient) as any[])
    .filter((g) => !g.thin && typeof g.pct === "number" && typeof g.min_left === "number")
    .map((g) => ({ minLeft: g.min_left as number, pct: g.pct as number, label: g.label as string,
                   at: (aged ? g.at : TENURE_AT[g.min_left]) as number | undefined }))
    .sort((a, b) => b.minLeft - a.minLeft);
  const headline = tenure.headline.percent.p as number;
  // MRT: bands on the study's own 400 m / 800 m cuts, with its own fitted magnitudes.
  const nearM = mrt.near_m as number, farM = mrt.far_m as number;
  const mrtBandPsf: Record<string, number> = {};
  for (const b of mrt.bands as any[]) mrtBandPsf[b.key] = roundTo(b.adj, 0);
  // Integrated: the cut the study FLAGS as its headline. This used to be cuts.slice(-1)[0] —
  // selecting a published constant by array position, and build-page.py did the same thing
  // independently. Appending a sixth cut would have silently re-headlined both with no error.
  // integrated-pairs.py now sets `headline` on exactly one cut; falling back to the last is
  // kept only so an older JSON still loads.
  const cut = (integ.cuts as any[]).find((c) => c.headline) ?? (integ.cuts as any[]).slice(-1)[0];
  // Age: the 24-month window is the headline, exactly as it is on lease. `best_band` is the
  // split the held-out race picked; if a future re-cut cannot identify one, fall back to the
  // flat rate rather than inventing a boundary.
  const A24 = age["24"];
  // `pw` is the adopted piecewise fit; `best_band` is the midpoint fit that IDENTIFIED the
  // boundary and is kept as the fallback. If a future re-cut can identify neither, fall back
  // to the flat rate rather than inventing a boundary.
  const ageBound = A24?.pw?.bound ?? A24?.best_band?.bound ?? Infinity;
  const ageBands = A24?.pw
    ? { pre: A24.pw.pre as number, post: A24.pw.post as number }
    : { pre: A24?.best_band?.pre ?? A24.rate, post: A24?.best_band?.post ?? A24.rate };

  return {
    key: "measured",
    label: "Measured constants",
    blurb: "Each figure fitted against matched pairs of real neighbouring projects. Adopted on Shawn's audit, 2026-09-09.",
    leaseAdj: (f, t) => piecewise(f, t, bound, bands.old, bands.new),
    leaseRateLabel: `$${Math.round(bands.old)} / $${Math.round(bands.new)} psf per year, each year of the gap priced at its own band (${bound} boundary)`,
    // Freehold-vs-freehold age — the two bands from age-pairs.json, SPLIT at the boundary
    // rather than read at the midpoint (Shawn, 2026-09-13; the calibration page carries the
    // reasoning and the cliff that decided it). Adopted 2026-09-13, replacing the flat $19.5
    // that tenure-pairs.py fitted as a by-product of its placebo.
    // THE POST-BAND IS THIN: 15 pairs, and it moves $34.5-$39.2 on leave-one-pair-out, so the
    // page carries that caveat. The PRE-band is the robust half.
    ageAdjFH: (f, t) => piecewise(f, t, ageBound, ageBands.pre, ageBands.post),
    ageRateFHLabel: `$${Math.round(ageBands.pre)} / $${Math.round(ageBands.post)} psf per year, `
      + `each year of the gap priced at its own band (${ageBound} boundary)`,
    // Shawn, 2026-10-22: "we shouldnt cliff, we should do a gradual adjustment through
    // intra-polation." The bands stepped 18.2% -> 9.7% between 89 and 90 years left. Each band's
    // figure now sits at the average lease left of the pairs it was measured on (TENURE_AT) and
    // the premium runs in a straight line between them, flat beyond the first and last — the
    // same clamp as before, never extrapolated. The Layout Price Gap page does the same.
    tenurePremium: (leaseLeft) => {
      if (leaseLeft == null) return headline;
      const G = grad.filter((g) => g.at != null).map((g) => ({ at: g.at as number, pct: g.pct }));
      if (G.length < 2) {
        for (const g of grad) if (leaseLeft >= g.minLeft) return g.pct;
        return grad[grad.length - 1].pct;
      }
      if (leaseLeft >= G[0].at) return G[0].pct;
      if (leaseLeft <= G[G.length - 1].at) return G[G.length - 1].pct;
      for (let i = 0; i < G.length - 1; i++) {
        const a = G[i], b = G[i + 1];
        if (leaseLeft <= a.at && leaseLeft >= b.at) return a.pct + (b.pct - a.pct) * (a.at - leaseLeft) / (a.at - b.at);
      }
      return headline;
    },
    tenureLabel: `+${(grad[0].pct * 100).toFixed(0)}% at ${grad[0].at ?? grad[0].minLeft} years left, rising in a straight line to +${(grad[grad.length - 1].pct * 100).toFixed(0)}% at ${grad[grad.length - 1].at ?? grad[grad.length - 1].minLeft} as the lease shortens — lease left read as the leasehold would stand at the freehold's TOP`,
    mrtBandOf: (m) => (m < nearM ? "near" : m <= farM ? "mid" : "far"),
    mrtBandCutLabel: `straight-line metres — under ${nearM} / ${nearM}–${farM} / over ${farM}`,
    mrtBandPsf,
    // NOT measured. Shawn dropped GFA harmonisation from the calibration study on
    // 2026-09-06, so the engine's +7% stands unchanged in BOTH sets and any difference
    // between the two columns is never coming from this line.
    harmonisationUplift: 0.07,
    integratedPremium: roundTo(cut.pct / 100, 4),
  };
}

// ── Geo ──────────────────────────────────────────────────────────────────────
const R = 6371000, rad = (x: number) => (x * Math.PI) / 180;
export function haversine(aLat: number, aLng: number, bLat: number, bLng: number) {
  const dLat = rad(bLat - aLat), dLng = rad(bLng - aLng);
  const q = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(q));
}
export const walkMinutes = (m: number) => (m * CIRCUITY) / METRES_PER_MIN;

function mrtDelta(K: Constants, subject: Band, comp: Band): number {
  if (subject === comp) return 0;
  const order = { near: 0, mid: 1, far: 2 };
  const key = order[subject] < order[comp] ? `${subject}|${comp}` : `${comp}|${subject}`;
  const mag = K.mrtBandPsf[key] ?? 0;
  // Comparable is FURTHER from the station than the subject -> mark it UP toward the
  // subject's better access. Closer -> mark it down.
  return order[comp] > order[subject] ? mag : -mag;
}

// A month key N months back from today, in the "YYYY-MM" form the psf series is keyed on.
export function monthsAgoFrom(n: number): string {
  const d = new Date(); d.setMonth(d.getMonth() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// ── Bedroom-bucket PSF over the trailing window ───────────────────────────────
export interface PsfPick { psf: number; months: number; bucket: string; fellBack: boolean; window: string[] }

export function avgPsf(series: Record<string, Record<string, number>> | undefined, bucket: string, cutoff: string): PsfPick | null {
  if (!series) return null;
  const pick = (b: string) => {
    const byMonth = series[b];
    if (!byMonth) return null;
    const months = Object.keys(byMonth).filter((m) => m >= cutoff).sort();
    if (!months.length) return null;
    // Unweighted mean of monthly means: the stored series is already collapsed to a
    // monthly average and does not retain caveat counts, so a heavy month cannot be
    // weighted up. Flagged in the output caveats.
    const psf = months.reduce((s, m) => s + byMonth[m], 0) / months.length;
    return { psf: Math.round(psf), months: months.length, bucket: b, fellBack: false, window: months };
  };
  const want = pick(bucket);
  if (want && want.months >= MIN_MONTHS_IN_WINDOW) return want;
  if (bucket === "All") return want;
  const all = pick("All");
  if (all) return { ...all, bucket: "All", fellBack: true };
  return want;
}

// Typical unit size for a bedroom bucket. Prefers the median of ACTUAL transacted floor
// areas; falls back to the midpoint of the crawled unit-mix range. The two are NOT the
// same quality of number -- a range midpoint can sit far from anything real (KATONG
// REGENCY has no transacted 3BR at all, and its range midpoint reads 2,121 sqft against
// a 947-1,561 sqft band) -- so the source travels with the value and is shown in the UI.
export function midSize(facts: any, bed: string): { sqft: number; source: "transacted" | "range"; n?: number } | null {
  const t = facts?.sizes?.[bed];
  if (t?.medianSqft) return { sqft: t.medianSqft, source: "transacted", n: t.n };
  const b = facts?.mixSizes?.[bed];
  if (!b || !b.sizeMinSqft || !b.sizeMaxSqft) return null;
  return { sqft: Math.round((b.sizeMinSqft + b.sizeMaxSqft) / 2), source: "range" };
}

// ── Data ─────────────────────────────────────────────────────────────────────
// Read ONCE and reused across every subject, bedroom and constant set. The original
// CLI re-read ~4 MB of JSON per invocation, which is the whole reason a single project
// took a minute; the batch loads this once and runs 1,845 of them.
export interface Data {
  dsi: any[]; byName: Map<string, any>;
  psfHist: Record<string, any>; base: Record<string, any>; mix: Record<string, any>;
  units: Record<string, { units: number; source: string | null }>;
  stations: any[]; overrides: Record<string, any>; details: Record<string, any>;
  gls: Map<string, any>; glsArr: any[]; cutoff: string; cutoffs: Record<number, string>;
}

// ── PENTHOUSES OUT OF THE AVERAGE (Shawn, 2026-12-01: "Take penthouses out.") ─────────────
// A development's psf is the mean of its monthly resale means. A penthouse sale sits in that mean at
// its strata psf, and its extra area (void, roof terrace, private roof) makes that psf read low while
// the home is not worth less: Forett@Bukit Timah's November 3BR month was ONE sale, a penthouse at
// $1,848 psf. penthouse-sales.json (scripts/penthouse-sales.mjs, off the REALIS unit-level pull) lists
// them; each is taken out of its month's mean — in its bedroom bucket and in "All" — using that
// month's sale count from quantum-history.json (same scope, same buckets, row for row). A month left
// with no sale goes. This extends the 2026-07-24 guard that already kept the biggest penthouses out.
// ON since Shawn approved the flip list, 2026-12-01 ("i approve them all"). PRICE_GAP_PENTHOUSES_IN=1
// runs the engine with them kept in, for a before/after flip list (scripts/penthouse-sales.mjs diff).
function withoutPenthouses(P: Record<string, any>): Record<string, any> {
  if (process.env.PRICE_GAP_PENTHOUSES_IN === "1") return P;
  let list: any[] = [], qh: Record<string, any> = {};
  try {
    list = JSON.parse(readFileSync(path.join(ROOT, "penthouse-sales.json"), "utf8")).sales;
    qh = JSON.parse(readFileSync(D("quantum-history.json"), "utf8")).projects;
  } catch { return P; }
  const n = new Map<string, number>();
  for (const s of list) for (const b of [s.b, "All"]) {
    if (!b) continue;
    const row = P[s.p]?.[b], m = row?.[s.ym]; if (m == null) continue;
    const k = `${s.p}|${b}|${s.ym}`, c = n.get(k) ?? qh[s.p]?.[b]?.[s.ym]?.[2]; if (!c) continue;
    if (c <= 1) { delete row[s.ym]; n.set(k, 0); continue; }
    row[s.ym] = (m * c - s.psf) / (c - 1); n.set(k, c - 1);
  }
  return P;
}

export async function loadData(): Promise<Data> {
  const [dsiRaw, psfRaw, baseRaw, mixRaw, mrtRaw, detailRaw, glsRaw, overrideRaw, unitsRaw] = await Promise.all([
    fs.readFile(D("dsi-index.json"), "utf8"),
    fs.readFile(D("psf-history.json"), "utf8"),
    fs.readFile(D("pricegap-base.json"), "utf8"),
    fs.readFile(D("unit-mix-db.json"), "utf8"),
    fs.readFile(D("mrt-stations.json"), "utf8"),
    // completionYear (TOP) for 1734/1740 crawled projects — the age yardstick for
    // freehold, which carries no lease-start date to difference against.
    fs.readFile(D("pg-project-details.json"), "utf8"),
    // projectedPsf — the launch-pricing fallback when a project has not sold a unit yet.
    fs.readFile(D("gls-forward.json"), "utf8"),
    fs.readFile(D("pricegap-overrides.json"), "utf8").catch(() => "{}"),
    // THE UNIT COUNT OF RECORD, written by property-analyzer's maps:build (shared/units-of-record.js).
    // Read FIRST so a comparable's size and the <200-unit screen quote the same total the MAPS
    // page does. unit-mix-db's totalUnits is a RealSmart schedule sum and undercounts — it had
    // D'Leedon at 1,553 (1,715 built) and Wing Fong Court at 88 (218), and 88 is below the screen,
    // so a real 218-unit comparable was being rejected as too small. (2026-09-29)
    fs.readFile(D("units-of-record.json"), "utf8").catch(() => '{"units":{}}'),
  ]);
  const dsi = JSON.parse(dsiRaw).projects as any[];
  const mrtAll = JSON.parse(mrtRaw);
  const glsRaw2 = JSON.parse(glsRaw);
  const unitsOfRecord = JSON.parse(unitsRaw).units || {};
  // A GLS row carries the sheet's TENDER yield; the unit count of record wins wherever it knows
  // the development. Thomson Reserve's panel said 1,240 (the sheet) while the MAPS card and the
  // Launch Day Strategy tab said the developer's 1,268 (2026-09-29).
  const glsArr = ((Array.isArray(glsRaw2) ? glsRaw2 : glsRaw2.sites || []) as any[]).map((g) => {
    const rec = unitsOfRecord[String(g.devName || g.displayName || "").toUpperCase().trim()]?.units;
    return rec > 0 ? { ...g, units: rec } : g;
  });
  const cutoffs: Record<number, string> = {};
  for (const m of [...new Set([...SUBJECT_WINDOW_LADDER, ...WORKUP_WINDOW_LADDER])]) cutoffs[m] = monthsAgoFrom(m);
  return {
    dsi,
    byName: new Map(dsi.filter((p) => p.lat).map((p) => [p.project.toUpperCase().trim(), p])),
    psfHist: withoutPenthouses(JSON.parse(psfRaw).projects),
    base: JSON.parse(baseRaw).projects,
    mix: JSON.parse(mixRaw).developments,
    units: unitsOfRecord,
    // MRT ONLY — an LRT halt is not rail access for this purpose. Shawn, 2026-09-10: "i want
    // you to look at MRT only dont consider LRT an MRT at all."
    //
    // It was taking the nearest station of ANY kind, so PRIVE was credited with 183 m to Cove
    // LRT and read as having the same rail access as WATERTOWN, which sits on the Punggol
    // MRT interchange. 53 developments (3%) had an LRT halt as their nearest station, and
    // they cluster in Punggol and Sengkang — exactly where that comparison is made.
    //
    // A station counts as LRT only when EVERY one of its codes is an LRT line, so an
    // interchange keeps its MRT identity: Bukit Panjang is ["DT1","BP6"] and stays MRT,
    // while Cove is ["PE1"] and drops out.
    stations: (Array.isArray(mrtAll) ? mrtAll : mrtAll.stations)
      .filter((s: any) => s.lat && s.lng)
      .filter((s: any) => {
        const codes: string[] = s.codes || [];
        if (!codes.length) return true;          // no codes recorded — keep it rather than guess
        return !codes.every((c) => LRT_LINES.has(String(c).replace(/[^A-Za-z]/g, "").toUpperCase()));
      }),
    // CASE-INSENSITIVE (2026-09-13). Entries are keyed as they appear in dsi-index, which is
    // UPPERCASE — but a GLS-only subject is keyed on the sheet's displayName ("The Serra
    // Residences"), so an override written either way silently missed. Both spellings now
    // resolve, and the same entry keeps working when a launch starts transacting and its
    // dsi-index name takes over. Later duplicates lose to the first, so a stray second casing
    // cannot quietly replace a real entry.
    overrides: new Proxy(JSON.parse(overrideRaw), {
      get(t, k) {
        if (typeof k !== "string" || k in t) return (t as any)[k];
        const want = k.toUpperCase();
        for (const kk of Object.keys(t)) if (kk.toUpperCase() === want) return (t as any)[kk];
        return undefined;
      },
      has(t, k) { return typeof k === "string"
        ? Object.keys(t).some((kk) => kk.toUpperCase() === k.toUpperCase()) : k in t; },
    }),
    details: JSON.parse(detailRaw).projects,
    // KEYED ON devName OR displayName (Shawn, 2026-09-10). 41 of the sheet's 83 sites carry
    // devName: "" — the parcel is awarded but the developer has not named the project yet —
    // and keying on devName alone deleted every one of them from Price Gap: not a subject, not
    // in `skipped`, nowhere. CHUAN GROVE GLS was the case he found. It is the same defect as
    // THOMSON RESERVE (2026-09-09): that fix added the GLS-only subject path but left this key
    // untouched, so it only ever reached the 42 sites that happen to have a devName. 26 awarded
    // parcels with a land price and a projected psf come back with this one word.
    gls: new Map(glsArr.filter((g) => g.devName || g.displayName)
      .map((g) => [String(g.devName || g.displayName).toUpperCase().trim(), g])),
    // The RAW array as well as the name-keyed Map. The Map drops any site without a devName or
    // displayName and is keyed for lookup-by-name; the upcoming-launches panel needs to scan
    // every awarded parcel by DISTANCE, which is a different question.
    glsArr,
    cutoff: cutoffs[PSF_WINDOW_MONTHS], cutoffs,
  };
}

// Nearest station is a property of the SITE, not of a constant set or a bedroom, so it
// is memoised across the whole batch — it is an O(stations) scan per development and
// the batch would otherwise repeat it 10 times per project.
const nearestCache = new Map<string, { name: string; m: number }>();
function nearestStation(data: Data, name: string, node: any) {
  let hit = nearestCache.get(name);
  if (!hit) {
    hit = data.stations
      .map((s: any) => ({ name: s.name, m: Math.round(haversine(node.lat, node.lng, s.lat, s.lng)) }))
      .sort((a: any, z: any) => a.m - z.m)[0];
    nearestCache.set(name, hit!);
  }
  return hit!;
}

// Facts for any development: tenure, units, MRT, integrated flag, psf series.
// Constant-set-independent by design — the MRT BAND is applied later, because the two
// sets cut the bands differently and the underlying metres are the same either way.
export function factsFor(data: Data, name: string, node: any, bed: string, widen = false, windowMonths = PSF_WINDOW_MONTHS) {
  const ov = data.overrides[name] || {};
  const b = data.base[name] || {};
  const nearest = nearestStation(data, name, node);
  // A still-selling launch has no resale history, so its own primary-market psf is
  // the only honest read of what it costs today. Resale is preferred when it exists.
  // Widening applies to the SUBJECT only, and stops at the first window that finds a price.
  // `window` is the workup's own window; the widening ladder is the deeper rescue beyond it.
  // The subject starts on the workup's own window and only reaches past it as a rescue —
  // filtering the ladder alone would have read the subject at 12 while its comparables sat
  // at 6, which is exactly the mixed-period comparison the single window exists to prevent.
  const windows = widen
    ? [windowMonths, ...SUBJECT_WINDOW_LADDER.filter((w) => w > windowMonths)]
    : [windowMonths];
  let psf: PsfPick | null = null, psfSource = "", psfWindow = PSF_WINDOW_MONTHS;
  for (const w of windows) {
    const cut = data.cutoffs[w] ?? monthsAgoFrom(w);
    const resale = avgPsf(data.psfHist[name], bed, cut);
    const newSale = avgPsf(b.newSale, bed, cut);
    const pick = resale && resale.months >= MIN_MONTHS_IN_WINDOW ? resale : (newSale || resale);
    if (pick) { psf = pick; psfSource = pick === resale ? "resale+subsale" : "new sale"; psfWindow = w; break; }
  }
  // Last resort for a launch that has not transacted at all: the GLS projected price.
  // This is a FORECAST, not a transaction, and is caveated loudly downstream.
  if (!psf) {
    const proj = data.gls.get(name)?.projectedPsf?.avg;
    if (proj) { psf = { psf: Math.round(proj), months: 0, bucket: bed, fellBack: false, window: [] }; psfSource = "projected (GLS forecast)"; }
  }

  // TOP: crawled completionYear first; for a project still under construction fall
  // back to lease commencement + typical build time, flagged as an estimate.
  const det = data.details[name] || data.details[ov.pgName] || null;
  const tenure = ov.tenure || b.tenure || null;
  let top: any = null;
  if (ov.top) top = { year: ov.top, estimated: false, source: "override" };
  else if (det?.completionYear) top = { year: det.completionYear, estimated: false, source: "propertyguru" };
  else if (tenure?.leaseStart) top = { year: tenure.leaseStart + CONSTRUCTION_YEARS, estimated: true, source: `lease start ${tenure.leaseStart} + ${CONSTRUCTION_YEARS}yr build` };

  return {
    top, name, lat: node.lat, lng: node.lng,
    district: node.district, region: node.region,
    tenure,
    units: ov.units ?? data.units[String(name).toUpperCase().trim()]?.units ?? data.mix[name]?.totalUnits ?? det?.totalUnits ?? null,
    // Transacted medians first (measured, and complete for anything that has traded),
    // crawled unit-mix ranges as the fallback.
    sizes: b.sizes || null,
    mixSizes: data.mix[name]?.bedrooms || null,
    mrt: { station: nearest.name, metres: nearest.m, minutes: Math.round(walkMinutes(nearest.m) * 10) / 10 },
    integrated: ov.integrated ?? false,
    psf, psfSource, psfWindow,
    // Set by the batch for a site that exists only in the GLS pipeline, so the caveats can
    // say that the lease start is an estimate off the award date rather than a fact.
    _glsOnly: ov._glsOnly ?? false, _awardEstimated: ov._awardEstimated ?? false,
    _tenureFromGls: ov._tenureFromGls ?? false,
    // With neither a tenure nor a TOP there is no clock to difference against, so the
    // vintage term — the largest adjustment on the ladder — cannot run at all and every
    // comparable passes through untouched. A gap computed that way is not a weak reading,
    // it is not a reading: it compares a 2026 launch to a 2002 lease as if they were the
    // same thing. Flagged here and the verdict is suppressed downstream.
    // The real test is not "has a tenure" but "has a CLOCK to difference against". A
    // freehold with no completion year has a tenure and still cannot be restated: the
    // vintage term reads off TOP for anything involving a freehold, and there is no TOP.
    // MANDALAY MANSION reported +29.9% that way, off comparables nothing had touched.
    _unadjustable: !top && !(tenure?.type === "LH" && tenure.leaseStart != null),
  };
}

// ── Comparable screening — INDEPENDENT of the constant set ───────────────────
// Screens ask "is this even a comparable building", not "what is a year of lease
// worth", so both constant sets see the identical pool and any difference between
// the two columns is an adjustment difference, never a selection difference.
// `candidates` may be supplied precomputed: which developments are within the radius
// is a property of the SITE and does not change with the bedroom, so the batch builds
// the neighbour index once instead of 1,845 x 1,845 haversines per bedroom view.
export function neighbours(data: Data, S: any, radius = MAX_RADIUS_M) {
  return data.dsi
    .filter((p) => p.lat && p.project.toUpperCase().trim() !== S.name)
    .map((p) => ({ node: p, name: p.project.toUpperCase().trim(), dist: Math.round(haversine(S.lat, S.lng, p.lat, p.lng)) }))
    .filter((c) => c.dist <= radius)
    .sort((a, b) => a.dist - b.dist);
}

// Vintage distance in years between two developments, on whichever clock they share — the
// same rule the vintage ADJUSTMENT uses, so ranking and adjusting agree about what "far
// apart" means. Null where neither clock is readable.
export function vintageGap(S: any, c: any): number | null {
  if (S.tenure?.type === "LH" && c.tenure?.type === "LH" &&
      S.tenure.leaseStart != null && c.tenure.leaseStart != null)
    return Math.abs(S.tenure.leaseStart - c.tenure.leaseStart);
  if (S.top && c.top) return Math.abs(S.top.year - c.top.year);
  return null;
}

// How comparable this candidate is, once the screens have had their say. Lower is better,
// and it is simply the distance: the screens decide WHETHER a candidate is comparable, and
// among those that are, the nearest wins. Kept as a function rather than inlining `dist` so
// the ordering has one definition and the panel can name what it sorted on.
export function comparability(S: any, c: any): number {
  return c.dist;
}

// Screen at ONE radius. `screen()` below drives this up the ladder.
function screenAt(data: Data, S: any, bed: string, candidates: ReturnType<typeof neighbours>, radius: number, windowMonths: number) {
  const rejected: any[] = [];

  // Pass 1 — hard screens (data quality and "is this a real cross-shopped condo").
  // The whole eligible set is built rather than stopping at nComps, because the age
  // filter below needs to know how many alternatives exist before it may drop anything.
  const eligible: any[] = [];
  for (const c of candidates) {
    const f = factsFor(data, c.name, c.node, bed, false, windowMonths);
    const why: string[] = [];
    if (!f.psf) why.push("no transactions in window");
    else if (f.psf.months < MIN_MONTHS_IN_WINDOW) why.push(`only ${f.psf.months} month(s) with caveats`);
    if (f.units != null && f.units < MIN_UNITS) why.push(`${f.units} units (< ${MIN_UNITS})`);
    if (f.units == null) why.push("unit count unknown");
    if (!f.tenure) why.push("tenure unknown");
    if (why.length) { rejected.push({ name: c.name, dist: c.dist, why }); continue; }
    eligible.push({ ...f, dist: c.dist });
  }

  // Pass 2 — age screen. A freehold comparable far older than the subject is a poor
  // like-for-like even after the age adjustment: at a 30-year gap the adjustment is
  // doing more work than the underlying observation can support. Drop those, but ONLY
  // while at least MIN_COMPS survive — an imperfect comparable beats none.
  const tooOld = (c: any) =>
    c.tenure?.type === "FH" && c.top && S.top && (S.top.year - c.top.year) > AGE_EXCLUDE_YEARS;
  // Pass 2b — the same idea on the leasehold side, priced off lease start rather than TOP.
  // Symmetric: a comparable far NEWER than the subject is as poor a like-for-like as one
  // far older, and the ladder is doing just as much work either way.
  const tooFarLease = (c: any) =>
    S.tenure?.type === "LH" && c.tenure?.type === "LH" &&
    S.tenure.leaseStart != null && c.tenure.leaseStart != null &&
    Math.abs(S.tenure.leaseStart - c.tenure.leaseStart) > LEASE_GAP_EXCLUDE_YEARS;
  // Pass 2c — THE MIXED PAIR, which had no screen at all until 2026-09-13. `tooOld` needs the
  // COMPARABLE to be freehold and `tooFarLease` needs the SUBJECT to be leasehold, so a
  // FREEHOLD subject with LEASEHOLD comparables fell between them and was screened on nothing.
  // THE SERRA RESIDENCES is the case that found it: a 2030 freehold kept OLEANDER TOWERS, TOP
  // 1998, thirty-two years older, needing $1,355 psf added to a $1,597 base — 85% of the
  // comparable's own price manufactured by the ladder. This is the AMO RESIDENCE defect of
  // 2026-09-09 with the tenures swapped; it was fixed on one diagonal and left open on the
  // other. TOP is the clock because it is the only one a mixed pair shares — the same reason
  // the vintage ADJUSTMENT uses it, so screening and adjusting agree. Same 15 years, same
  // MIN_COMPS guard, same disclosure. (Shawn ruled the fix, 2026-09-13.)
  const tooFarMixed = (c: any) =>
    S.tenure && c.tenure && S.tenure.type !== c.tenure.type &&
    S.top && c.top && Math.abs(S.top.year - c.top.year) > AGE_EXCLUDE_YEARS;

  const ageExcluded: any[] = [];
  const leaseExcluded: any[] = [];
  // Both screens together where the pool can afford it; the age screen alone where it
  // cannot; everything where even that is too thin. An imperfect comparable beats none,
  // and the tighter screen is the first thing to give way rather than the last.
  const both = eligible.filter((c) => !tooOld(c) && !tooFarLease(c) && !tooFarMixed(c));
  const ageOnly = eligible.filter((c) => !tooOld(c));
  const pool = both.length >= MIN_COMPS ? both : ageOnly.length >= MIN_COMPS ? ageOnly : eligible;

  for (const c of eligible) {
    if (pool.includes(c)) continue;
    if (tooOld(c) && ageExcluded.length < 8)
      ageExcluded.push({ name: c.name, dist: c.dist, top: c.top.year,
        why: [`freehold, TOP ${c.top.year} — ${S.top.year - c.top.year} yrs older than subject (limit ${AGE_EXCLUDE_YEARS})`] });
    else if (tooFarLease(c) && leaseExcluded.length < 8) {
      const d = S.tenure.leaseStart - c.tenure.leaseStart;
      leaseExcluded.push({ name: c.name, dist: c.dist, leaseStart: c.tenure.leaseStart,
        why: [`lease starts ${c.tenure.leaseStart} — ${Math.abs(d)} yrs ${d > 0 ? "older" : "newer"} than subject's ${S.tenure.leaseStart} (limit ${LEASE_GAP_EXCLUDE_YEARS})`] });
    }
  }
  // RANK BY DISTANCE. Everything above decides who is ELIGIBLE; this decides which three of
  // the eligible a development is judged against, and among candidates the screens have
  // already accepted, the nearest is the truest. (Shawn, 2026-09-10.)
  const byDistance = [...pool].sort((a, b) => comparability(S, a) - comparability(S, b));
  // TENURE PREFERENCE, INSIDE THE RING ONLY (Shawn, 2026-09-13). "DISTANCE > LEASE TYPE >
  // EXTEND DISTANCE > LEASE TYPE": a like-for-like tenure is worth more than a few hundred
  // metres, but never worth widening the ring for. So the same-tenure candidates in THIS ring
  // are offered first, opposite-tenure ones fall in behind them, and each group stays in pure
  // distance order. The ring only widens when the two groups together cannot fill it, which is
  // what keeps this from re-opening the comparability ranking retired on 2026-09-10.
  //
  // It changes which comparables are USED, never which are eligible, and the cross-tenure
  // adjustment is untouched — it simply fires less often, which is the point: the tenure
  // premium is the largest single restatement the engine makes, so a workup that can avoid
  // needing it is standing on less machinery. `sameTenureFirst` travels in the result so the
  // page can say whether a workup got a like-for-like read or fell back.
  const sameT = byDistance.filter((c) => c.tenure?.type && c.tenure.type === S.tenure?.type);
  const otherT = byDistance.filter((c) => !(c.tenure?.type && c.tenure.type === S.tenure?.type));
  const ranked = S.tenure?.type ? [...sameT, ...otherT] : byDistance;
  return { rejected, eligible, pool: ranked, ageExcluded, leaseExcluded, radius, windowMonths,
           sameTenure: sameT.length, crossTenure: otherT.length };
}

// Walk the radius ladder: take the tightest ring that yields TARGET_COMPS, and if none does,
// keep the widest attempt — a comparable 1.8 km away beats no comparable at all. The ring
// actually used travels with the result, because "we had to go to 2 km to find three" is
// itself information about how unusual the development is.
// Walk the radius ladder, and inside each ring the WINDOW ladder. Radius is the outer loop
// because distance is what makes a comparable comparable (Shawn, 2026-09-10) — a nearer
// building read over 12 months beats a further one read over 6. Inside a ring, the freshest
// window that yields a full set wins, so most workups land on 6 months and only the thin
// ones reach for 12. Everything a workup shows is read over the SAME window.
export function screen(data: Data, S: any, bed: string, precomputed?: ReturnType<typeof neighbours>,
                       subjectNode?: any) {
  let last: ReturnType<typeof screenAt> | null = null;
  // A window only qualifies if the SUBJECT can be priced in it too. Without this the ring
  // could settle on 6 months off its comparables while the subject had nothing until 12,
  // and the workup would compare two different periods — the exact thing one window per
  // workup exists to prevent.
  const subjectPriced = (windowMonths: number) =>
    !subjectNode || !!factsFor(data, S.name, subjectNode, bed, false, windowMonths).psf;
  for (const radius of RADIUS_LADDER) {
    const cands = (precomputed ?? neighbours(data, S, MAX_RADIUS_M)).filter((c) => c.dist <= radius);
    for (const windowMonths of WORKUP_WINDOW_LADDER) {
      const got = screenAt(data, S, bed, cands, radius, windowMonths);
      last = got;
      if (got.pool.length >= TARGET_COMPS && subjectPriced(windowMonths)) return got;
    }
  }
  return last!;
}

// Remaining lease of the LEASEHOLD side of a mixed pair — the input to the measured
// tenure gradient. The freehold premium is not one number: it widens as the lease
// shortens, because at the far end of a lease the freehold gap IS the lease gap.
// The lease the leasehold side would have left had it completed in the FREEHOLD's TOP year —
// the key the tenure gradient is measured on (gradient_aged, Shawn 2026-11-07): its lease would
// have started TENURE_BUILD_YEARS before that TOP, and run its own term from there. A new
// leasehold set against an older freehold reads shorter than its own lease, because the vintage
// step has already priced the run-off between the two TOPs. Without the freehold's TOP it falls
// back to the lease as it stands.
function leaseLeftOf(S: any, c: any): number | null {
  const sLH = S.tenure?.type === "LH", lhD = sLH ? S : c.tenure?.type === "LH" ? c : null;
  const lh = lhD?.tenure;
  if (!lh?.leaseStart || !lh.years) return null;
  const fhD = lhD === S ? c : S;
  const now = new Date().getFullYear();
  if (fhD?.tenure?.type === "FH" && fhD.top?.year) return fhD.top.year - TENURE_BUILD_YEARS + lh.years - now;
  return lh.leaseStart + lh.years - now;
}

// ── The adjustment stack ─────────────────────────────────────────────────────
// Percentage adjustments compound on the running subtotal rather than all being taken
// on the raw base, so the order below is the order applied. Each step is emitted as its
// own delta so the chart can stack them.
export function adjust(K: Constants, S: any, pool: any[]) {
  const subjPost = isPostRule(S);
  const sBand = K.mrtBandOf(S.mrt.metres);

  return pool.map((c0) => {
    const c = { ...c0 };
    const steps: any[] = [];
    let running = c.psf.psf;
    // `calc` is the arithmetic in structured form — how many years at what rate, or what
    // percentage of which subtotal — so the panel can print the working instead of asking
    // the reader to take the delta on trust. Shawn, 2026-09-09: "show the calculation for
    // each Like Lease 429 is based on how many years etc."
    // `base` is the running subtotal the step was applied TO, which is what a percentage
    // step needs: they compound on the subtotal, not on the raw transacted price.
    const add = (label: string, delta: number, note: string, calc?: any) => {
      if (!Math.round(delta)) return;
      steps.push({ label, delta: Math.round(delta), note, base: Math.round(running), calc });
      running += delta;
    };

    // 1. Vintage — ONE term, priced off LEASE START when both sides are leasehold and
    // off TOP whenever a freehold is involved (a freehold has no lease start to
    // difference, so TOP is the only clock it has; in a mixed comparison it stands in
    // for lease decay as well as age). Freehold-vs-freehold uses the pure age rate,
    // which has no lease decay to price. Without this term a 1985 freehold read like a
    // 2023 one, which is what let THE SUNNY SPRING flip the first Grand Dunman run.
    const bothLH = S.tenure?.type === "LH" && c.tenure?.type === "LH";
    const bothFH = S.tenure?.type === "FH" && c.tenure?.type === "FH";
    if (bothLH && S.tenure.leaseStart != null && c.tenure.leaseStart != null) {
      const yrs = S.tenure.leaseStart - c.tenure.leaseStart;
      // SPLIT at the band boundary: each calendar year of the gap is priced at its own band
      // and the legs are summed. A gap wholly inside one band yields a single leg and reads
      // exactly as the old single-rate step did.
      const v = K.leaseAdj(c.tenure.leaseStart, S.tenure.leaseStart);
      add("Lease", v.total,
        `${yrs > 0 ? "+" : ""}${yrs} yrs lease vs subject (${c.tenure.leaseStart} vs ${S.tenure.leaseStart}) — `
        + v.parts.map((pt) => `${pt.years} x $${Math.round(pt.rate)}/yr`).join(" + "),
        { kind: "rate", yrs, rate: v.parts.length === 1 ? v.parts[0].rate : null,
          parts: v.parts, from: c.tenure.leaseStart, to: S.tenure.leaseStart,
          clock: "lease start" });
    } else if (S.top && c.top) {
      const v = bothFH ? K.ageAdjFH(c.top.year, S.top.year)
                       : K.leaseAdj(c.top.year, S.top.year);
      const yrs = S.top.year - c.top.year;
      add("Age (TOP)", v.total,
        `TOP ${c.top.year} vs subject ${S.top.year} — ${Math.abs(yrs)} yrs ${yrs > 0 ? "older" : "newer"}, `
        + v.parts.map((pt) => `${pt.years} x $${Math.round(pt.rate)}/yr`).join(" + ") +
        (bothFH ? " (freehold vs freehold)" : "") +
        (c.top.estimated || S.top.estimated ? " (estimated TOP)" : ""),
        { kind: "rate", yrs, rate: v.parts.length === 1 ? v.parts[0].rate : null,
          parts: v.parts, from: c.top.year, to: S.top.year, clock: "TOP",
          estimated: !!(c.top.estimated || S.top.estimated) });
    }

    // 2. Tenure — applied AFTER vintage, and as a DIVISION rather than a haircut. A
    // freehold price is treated as (1+p) of its leasehold equivalent, so recovering
    // that equivalent divides; multiplying by (1-p) is a different, larger cut.
    if (S.tenure && c.tenure && S.tenure.type !== c.tenure.type) {
      const left = leaseLeftOf(S, c);
      const p = K.tenurePremium(left);
      const target = c.tenure.type === "FH" ? running / (1 + p) : running * (1 + p);
      const leftNote = left != null && K.key === "measured" ? `, ${left} yrs of lease left at the freehold's TOP` : "";
      // LABELLED "Freehold", not "Tenure" (Shawn, 2026-09-10). The step only ever exists
      // because one side of the pair is freehold, and "Tenure +$324" left the reader to
      // work out which way it ran; "Freehold" names the thing being priced.
      add("Freehold", target - running,
        c.tenure.type === "FH"
          ? `comparable is freehold, subject is leasehold — divide by ${(1 + p).toFixed(3)}${leftNote}`
          : `comparable is leasehold, subject is freehold — multiply by ${(1 + p).toFixed(3)}${leftNote}`,
        { kind: c.tenure.type === "FH" ? "divide" : "multiply", factor: 1 + p, pct: p, leaseLeft: left });
    }

    // 3. MRT walk band. Labelled MRT and only MRT: an LRT halt is no longer counted as rail
    // access at all, so the station named here is always an MRT one. This supersedes the
    // both-rails labelling of 2026-08-04. (Shawn, 2026-09-10.)
    const cBand = K.mrtBandOf(c.mrt.metres);
    add("MRT access", mrtDelta(K, sBand, cBand),
      `${c.mrt.metres}m (${c.mrt.minutes}min) to ${c.mrt.station} vs subject ${S.mrt.metres}m (${S.mrt.minutes}min) to ${S.mrt.station}`,
      { kind: "band", compBand: cBand, subjBand: sBand, compM: c.mrt.metres, subjM: S.mrt.metres,
        compStation: c.mrt.station, subjStation: S.mrt.station, cuts: K.mrtBandCutLabel });

    // 4. Harmonisation. Keyed on LEASE START, not launch or transaction date. Pre-rule
    // projects quote a larger strata area (voids counted in GFA), which understates
    // their PSF against a post-rule project. IDENTICAL in both constant sets — Shawn
    // dropped harmonisation from the calibration study on 2026-09-06, so no difference
    // between the two columns is ever coming from this line.
    const compPre = c.tenure?.leaseStart != null && !isPostRule(c);
    if (subjPost && compPre) {
      const why = preOverride(c) && c.tenure.leaseStart >= HARMONISATION_FROM
        ? `plans filed before Jun-2023 (lease start ${c.tenure.leaseStart}), so areas include the AC ledge`
        : `lease start ${c.tenure.leaseStart} is pre-Jun-2023`;
      add("Harmonisation", K.harmonisationUplift * running,
        `${why} — +${(K.harmonisationUplift * 100).toFixed(0)}%`,
        { kind: "pct", pct: K.harmonisationUplift, why });
    }
    // THE OTHER DIRECTION (Shawn, 2026-10-27): a pre-rule SUBJECT against a post-rule comparable.
    // The comparable's smaller harmonised area inflates its psf against this development's, so it
    // comes DOWN by the exact inverse of the uplift (÷1.07, i.e. -6.5%), never a flat -7%. Both sides
    // need a lease start, as the uplift does — a freehold has no clock to read either way.
    const subjPre = S.tenure?.leaseStart != null && !subjPost;
    if (subjPre && isPostRule(c)) {
      const pct = 1 / (1 + K.harmonisationUplift) - 1;
      const why = `the comparable is measured under the Jun-2023 harmonisation (lease start ${c.tenure.leaseStart}) and this development is not`
        + (preOverride(S) ? " (its plans were filed before Jun-2023)" : "");
      add("Harmonisation", pct * running, `${why} — ${(pct * 100).toFixed(1)}%`,
        { kind: "pct", pct, why });
    }

    // 5. Integrated.
    if (S.integrated !== c.integrated) {
      const dir = c.integrated ? -1 : 1;
      add("Integrated", dir * K.integratedPremium * running,
        c.integrated
          ? `comparable is integrated, subject is not — discount ${(K.integratedPremium * 100).toFixed(1)}%`
          : `subject is integrated, comparable is not — uplift ${(K.integratedPremium * 100).toFixed(1)}%`,
        { kind: "pct", pct: dir * K.integratedPremium,
          why: c.integrated ? "the comparable is integrated and this is not" : "this is integrated and the comparable is not" });
    }

    c.steps = steps;
    c.adjusted = Math.round(running);
    c.gap = c.adjusted - S.psf.psf;
    c.gapPct = c.adjusted ? (c.adjusted - S.psf.psf) / c.adjusted : 0;
    c.band = cBand;
    return c;
  });
}

// ── One subject, one bedroom, one constant set ───────────────────────────────
// `screened` is passed in so a batch can screen once and run both constant sets
// against the identical pool.


// The lease start of a GLS parcel is the DEVELOPER'S PURCHASE YEAR, not the launch year.
// awardDate is free text ("17 Jul 2025", "Dec 2024"), so take the trailing 4-digit year.
export function glsLeaseStart(g: any): number | null {
  const m = String(g?.awardDate ?? "").match(/(\d{4})\s*$/);
  if (m) return parseInt(m[1], 10);
  const ly = parseInt(String(g?.launchYear ?? ""), 10);
  return Number.isFinite(ly) ? ly - 1 : null;   // launch is estimated as award + 1
}

// ── A GLS PARCEL AS A COMPARABLE (Shawn, 2026-09-11) ─────────────────────────
// "I want these adjusted like how the others are adjusted." An un-launched parcel has no
// transaction, so it can never be in `pool` and never reaches the gap. It is restated
// SEPARATELY, through the identical ladder, purely so its bar can stand on the same basis
// as the three beside it.
//
// What it needs, and where each field comes from:
//   psf         the GLS sheet's PROJECTED average; low/high travel alongside as the bracket
//   leaseStart  the AWARD YEAR — the developer's purchase date, which is when the 99-yr lease
//               starts. Shawn, 2026-09-11: "the developer purchase year is the lease start",
//               and the sheet's own launchYear is an estimate of award + 1. An earlier version
//               used launchYear and so aged every parcel a year too young, which on the newer
//               band is ~$42 psf of lease adjustment that should not have been there.
//               Where awardDate is blank — the en-bloc sites, which were never awarded at a
//               GLS tender — fall back to launchYear - 1, which is that same rule inverted.
//   top         launch year + CONSTRUCTION_YEARS, the same invention the engine already makes
//               anywhere it has to guess a completion year
//   mrt         measured from the parcel's own coordinates against the same station roster
//   integrated  left FALSE rather than guessed — the sheet does not carry it
export function glsAsComparable(data: Data, K: Constants, S: any, g: any) {
  if (!g?.projectedPsf?.avg || g.lat == null || g.lng == null) return null;
  const ls = glsLeaseStart(g);
  if (ls == null) return null;
  const nearest = data.stations
    .map((s: any) => ({ name: s.name, m: Math.round(haversine(g.lat, g.lng, s.lat, s.lng)) }))
    .sort((a: any, z: any) => a.m - z.m)[0];
  if (!nearest) return null;
  const nodeAt = (psf: number): any => ({
    name: g.devName || g.displayName,
    dist: Math.round(haversine(S.lat, S.lng, g.lat, g.lng)),
    psf: { psf: Math.round(psf) },
    tenure: { type: "LH", leaseStart: ls, years: 99,
              raw: `99 yrs from ${ls} — ${g.awardDate ? `awarded ${g.awardDate}` : "award date not carried; taken as launch year less one"}` },
    top: { year: ls + CONSTRUCTION_YEARS, estimated: true },
    mrt: { station: nearest.name, metres: nearest.m, minutes: Math.round(walkMinutes(nearest.m) * 10) / 10 },
    integrated: false,
    units: g.units ?? null,
    lo: Math.round(g.projectedPsf.low), hi: Math.round(g.projectedPsf.high),
    launchYear: g.launchYear ?? null,
    awardDate: g.awardDate ?? null,
  });
  const out = adjust(K, S, [nodeAt(g.projectedPsf.avg)])?.[0];
  if (!out) return null;
  // THE WHOLE BRACKET GOES THROUGH THE SAME LADDER, not just the average. Adjusting the
  // midpoint and leaving low/high at face value would print a restated headline over an
  // unrestated range, and the two would not be on the same basis — which is the exact
  // complaint (Shawn, 2026-09-11): "not just take it as face value". Percentage steps
  // compound on their running subtotal, so the bracket cannot be scaled by the average's
  // delta; each end is re-run.
  out.adjLo = adjust(K, S, [nodeAt(g.projectedPsf.low)])?.[0]?.adjusted ?? null;
  out.adjHi = adjust(K, S, [nodeAt(g.projectedPsf.high)])?.[0]?.adjusted ?? null;
  return out;
}

export function runOne(data: Data, K: Constants, S: any, bed: string, screened: ReturnType<typeof screen>, nComps = 3) {
  const { rejected, ageExcluded, leaseExcluded } = screened;
  // Every survivor of the age screen is adjusted, not just the nComps nearest, because
  // the outlier band below can only judge a comparable AFTER it has been restated.
  const pool = adjust(K, S, screened.pool);

  // ── Outlier band ───────────────────────────────────────────────────────────
  // A comparable still more than 20% away from the subject AFTER every adjustment was
  // probably never comparable — the adjustments are not bridging a real difference,
  // they are papering over a different submarket. GUILLEMARD EDGE is the case in point:
  // right distance, right size, wrong market, and it lands 26% low even fully restated.
  // Applied POST-adjustment and set wide: real gaps run ~5%, so anything this screen
  // removes was never a near-miss. Every exclusion is disclosed. (Shawn, 2026-07-20.)
  const offBand = (c: any) => Math.abs(c.adjusted - S.psf.psf) / S.psf.psf > OUTLIER_BAND;
  const inBand = pool.filter((c) => !offBand(c));
  const bandExcluded: any[] = [];
  let finalPool = pool;
  if (inBand.length >= MIN_COMPS) {
    finalPool = inBand;
    for (const c of pool) {
      if (offBand(c) && bandExcluded.length < 8) {
        const pct = Math.round(((c.adjusted - S.psf.psf) / S.psf.psf) * 100);
        bandExcluded.push({ name: c.name, dist: c.dist, adjusted: c.adjusted,
          why: [`adjusted $${c.adjusted} is ${pct > 0 ? "+" : ""}${pct}% vs subject — beyond the ${Math.round(OUTLIER_BAND * 100)}% comparability band`] });
      }
    }
  }
  const comps = finalPool.slice(0, nComps);

  // ── Verdict ────────────────────────────────────────────────────────────────
  // Positive gap = comparables restated on the subject's terms are worth MORE than the
  // subject transacts at = the subject is cheap for what it is. MEDIAN, not mean
  // (Shawn, 2026-07-20): with a handful of comparables one atypical project should not
  // be able to drag the verdict across the line on its own.
  const sortedAdj = comps.map((c) => c.adjusted).sort((a, b) => a - b);
  const mid = Math.floor(sortedAdj.length / 2);
  const medianAdj = !sortedAdj.length ? 0
    : sortedAdj.length % 2 ? sortedAdj[mid] : (sortedAdj[mid - 1] + sortedAdj[mid]) / 2;
  const meanAdj = comps.length ? comps.reduce((s, c) => s + c.adjusted, 0) / comps.length : 0;
  const gap = Math.round(medianAdj - S.psf.psf);
  const gapPct = medianAdj ? gap / medianAdj : 0;
  const noComps = comps.length === 0;
  const verdict = noComps ? "no comparables"
    : S._unadjustable ? "not assessable"
    : Math.abs(gapPct) < 0.03 ? "fairly valued" : gapPct > 0 ? "undervalued" : "overvalued";

  // ── Caveats — these travel WITH the numbers, not as a footnote ─────────────
  const caveats: string[] = [];
  if (S.psf.fellBack) caveats.push(`Subject ${S.name} had too few ${bed} caveats in the last ${PSF_WINDOW_MONTHS} months — its figure uses ALL bedroom types instead.`);
  for (const c of comps) {
    if (c.psf.fellBack) caveats.push(`${c.name} had too few ${bed} caveats — its figure uses ALL bedroom types instead, so unit-mix differences are baked into it.`);
    if (c.psf.months < 4) caveats.push(`${c.name} priced off only ${c.psf.months} month(s) of caveats — a thin sample that one atypical unit can move.`);
  }
  if (noComps) caveats.push(`NO COMPARABLE DEVELOPMENT cleared screening for ${S.name} — not one, so there is nothing to restate and NO VERDICT is given. The gap, the adjusted median and the percentage are all undefined here, not zero. See the rejected candidates below for which screen each nearby development failed; this is usually a development with no similarly-sized neighbour that has transacted recently.`);
  if (S._unadjustable) caveats.push(`${S.name} has no date to difference against — no completion year on record, and no lease start either — so the vintage adjustment — the largest term on the ladder — could not run and the comparables below are UNRESTATED. No verdict is given: the figures show what the neighbours transact at, not what this is worth.`);
  if (S.psfWindow > PSF_WINDOW_MONTHS) caveats.push(`${S.name} has no transactions in the last ${PSF_WINDOW_MONTHS} months — its figure reaches back ${S.psfWindow} months. The comparables are all priced off the last ${PSF_WINDOW_MONTHS}, so the subject's side of this comparison is older than theirs and the gap carries whatever the market did in between.`);
  if (S.psfSource === "new sale") caveats.push(`${S.name} is priced off DEVELOPER (new sale) transactions; comparables are priced off the RESALE market. Developer pricing carries a primary-market premium that resale does not.`);
  if (S.psfSource.startsWith("projected")) caveats.push(`${S.name} has NOT transacted — its figure is a PROJECTED launch price (GLS forecast), not an observed one. Every number downstream of it is a forecast, and the gap should be treated as indicative only until real caveats appear.`);
  if (S.top?.estimated) caveats.push(`${S.name} has no completion year on record — TOP estimated as ${S.top.year} (${S.top.source}). Any age adjustment against a freehold comparable inherits that estimate.`);
  if (comps.some((c) => c.steps.some((s: any) => s.label === "Age (TOP)")))
    caveats.push(`For freehold comparisons, age is adjusted on the TOP clock at ${K.ageRateFHLabel} — a condition/obsolescence proxy only. It cannot see renovation state, en-bloc potential, or how well a specific building has been maintained.`);
  if (leaseExcluded.length) caveats.push(`${leaseExcluded.length} leasehold comparable(s) were EXCLUDED for a lease start more than ${LEASE_GAP_EXCLUDE_YEARS} years from the subject's (${leaseExcluded.map((l: any) => `${l.name}, lease ${l.leaseStart}`).join("; ")}). Restating a lease that far apart is the constant doing the valuation rather than the market.`);
  if (ageExcluded.length) caveats.push(`${ageExcluded.length} freehold comparable(s) were EXCLUDED for being more than ${AGE_EXCLUDE_YEARS} years older than the subject (${ageExcluded.map((a: any) => `${a.name}, TOP ${a.top}`).join("; ")}). They are listed under comparable selection.`);
  if (bandExcluded.length) caveats.push(`${bandExcluded.length} comparable(s) were EXCLUDED for landing more than ${Math.round(OUTLIER_BAND * 100)}% from the subject even after adjustment (${bandExcluded.map((b) => `${b.name} $${b.adjusted}`).join("; ")}) — the adjustments could not bridge them, which usually means a different submarket. Note this screen is applied to the same quantity being measured; the exclusions are listed so you can overrule them.`);
  if (comps.length < MIN_COMPS) caveats.push(`Only ${comps.length} comparable(s) cleared screening — too few for a stable median. Treat the verdict as directional.`);
  const nearBand = comps.filter((c) => Math.abs(c.gapPct) > OUTLIER_BAND * 0.75);
  if (nearBand.length) caveats.push(`${nearBand.map((c) => c.name).join(", ")} sits close to the ${Math.round(OUTLIER_BAND * 100)}% comparability limit — a borderline comparable that a small change in any single adjustment would exclude.`);
  caveats.push("Monthly averages are unweighted — a month with one caveat counts as much as a month with twenty.");
  caveats.push("These are DEVELOPMENT AVERAGES across whole projects.");

  // The layout/quantum caveat, made concrete from the unit-mix size ranges rather than
  // asserted: a cheaper PSF on a larger unit can still be the bigger cheque.
  const layout: any[] = [];
  const bedForSize = bed === "All" ? "3BR" : bed;
  const sMid = midSize(S, bedForSize);
  for (const c of comps) {
    const cMid = midSize(c, bedForSize);
    if (sMid && cMid) {
      const sQ = Math.round(S.psf.psf * sMid.sqft), cQ = Math.round(c.adjusted * cMid.sqft);
      layout.push({
        name: c.name, bed: bedForSize,
        subjectSqft: sMid.sqft, subjectSizeSource: sMid.source, subjectSizeN: sMid.n ?? null,
        compSqft: cMid.sqft, compSizeSource: cMid.source, compSizeN: cMid.n ?? null,
        subjectQuantum: sQ, compQuantum: cQ, deltaSqft: cMid.sqft - sMid.sqft,
        note: `${bedForSize}: subject ~${sMid.sqft} sqft vs ${c.name} ~${cMid.sqft} sqft. On adjusted PSF that is ~$${(sQ / 1e6).toFixed(2)}M vs ~$${(cQ / 1e6).toFixed(2)}M — a ${Math.abs(cMid.sqft - sMid.sqft)} sqft difference in what you are actually buying.`,
      });
    }
  }
  const rangeSized = layout.filter((l) => l.compSizeSource === "range");
  if (rangeSized.length) caveats.push(`${rangeSized.map((l) => l.name).join(", ")} has no transacted ${bedForSize} in the window — its size is the MIDPOINT OF A PUBLISHED RANGE, not a median of real sales, so the implied quantum for it is indicative only.`);

  return {
    generatedAt: new Date().toISOString(),
    subject: S, bedroom: bed, constants: K.key,
    window: `${PSF_WINDOW_MONTHS} months from ${data.cutoff}`,
    radius: screened.radius,
    comps, rejected: rejected.slice(0, 12), ageExcluded, leaseExcluded, bandExcluded,
    result: { medianAdjusted: noComps ? null : Math.round(medianAdj),
               meanAdjusted: noComps ? null : Math.round(meanAdj),
               basis: "median",
               gap: noComps ? null : gap, gapPct: noComps ? null : gapPct, verdict },
    layout, caveats,
    assumptions: {
      set: K.key, setLabel: K.label,
      lease: K.leaseRateLabel, ageFH: K.ageRateFHLabel, tenure: K.tenureLabel,
      mrtCuts: K.mrtBandCutLabel, mrtBands: K.mrtBandPsf,
      integratedPremium: K.integratedPremium, harmonisationUplift: K.harmonisationUplift,
      minUnits: MIN_UNITS, maxRadiusM: MAX_RADIUS_M,
      ageExcludeYears: AGE_EXCLUDE_YEARS, leaseGapExcludeYears: LEASE_GAP_EXCLUDE_YEARS,
      minComps: MIN_COMPS, outlierBand: OUTLIER_BAND,
    },
  };
}

// ── GLS-sheet overrides, shared by the batch and the single-project CLI ─────────
// Moved out of price-gap-all.ts on 2026-11-07: the CLI never ran it, so a subject with no
// caveats of its own (Thomson Reserve, Amberwood at Holland) was worked up with no lease,
// no vintage term, and read NOT ASSESSABLE. Mutates data.overrides; returns the GLS-only
// sites as subject nodes.
export function applyGlsOverrides(data: Data): any[] {
  // ── Sites that exist ONLY in the GLS pipeline ──────────────────────────────
  // Shawn, 2026-09-09: "why is thomson reserve not having ANY form of comparable? all
  // development should have even if there is no transaction for the specific development
  // yet (not launch yet)." He is right, and the cause was narrow: the batch iterates
  // dsi-index, and an un-launched site is not in it. THOMSON RESERVE (the Thomson View
  // en-bloc, 1,240 units, launching 2026) lives only in gls-forward.json.
  //
  // Only TWO sites are genuinely in this class. Six other unmatched GLS names — Continuum,
  // The Botany, Parktown Residences, Upperhouse, RiverGreen, Rivelle — are just the sheet's
  // short forms of developments that ARE in dsi-index and already have workups under their
  // real names, so they are matched here rather than duplicated.
  //
  // The subject price is the sheet's PROJECTED psf, at Shawn's call. Note this is NOT what
  // the New Launches table shows: that cell prefers breakeven x margin, which puts Thomson
  // Reserve at $2,753 (2,202 x 1.25) against the sheet's projected $2,532. Left alone here —
  // the discrepancy is real and is his to rule on, not something to quietly reconcile.
  const dsiNames = new Set(data.dsi.map((p) => p.project.toUpperCase().trim()));
  // The same canonical form the calculator's New Launches table uses to match a sheet name
  // to a scored development: drop a leading "The", drop a trailing " at <location>" or
  // " @ <x>", fold Residences/Residence together, then strip punctuation. Without the last
  // two, "Parktown Residences" and "Rivelle" read as brand-new sites when PARKTOWN RESIDENCE
  // and RIVELLE TAMPINES are already in dsi-index with workups of their own.
  const canon = (n: string) => n.toUpperCase().trim()
    .replace(/^THE\s+/, "")
    .replace(/\s+(?:AT|@)\s+.*$/, "")
    .replace(/RESIDENCES\b/, "RESIDENCE")
    .replace(/[^A-Z0-9]/g, "");
  const dsiByCanon = new Map<string, string>();
  for (const p of data.dsi) {
    const full = p.project.toUpperCase().trim();
    for (const k of new Set([canon(p.project), canon(full.replace(/\s+(?:AT|@)\s+.*$/, ""))])) {
      if (!dsiByCanon.has(k)) dsiByCanon.set(k, full);
    }
  }
  // A sheet name that is a PREFIX of exactly one dsi name is that development —
  // "Rivelle" -> RIVELLE TAMPINES, "Upperhouse" -> UPPERHOUSE AT ORCHARD BOULEVARD.
  const prefixMatch = (c: string) => {
    const hits = [...dsiByCanon.keys()].filter((k) => k.startsWith(c) && c.length >= 6);
    return hits.length === 1 ? dsiByCanon.get(hits[0]) : null;
  };
  // A 99-year lease on a fresh site commences at award; the sheet's award date is the only
  // record of it for a project that has never transacted.
  const awardYearOf = (site: any) =>
    Number(String(site.awardDate || "").match(/\b(20\d{2})\b/)?.[1])
    || (Number(site.launchYear) ? Number(site.launchYear) - 1 : null);

  // ── The integrated / mixed-use flag ───────────────────────────────────────
  // Shawn, 2026-09-10: "for example Pinery Residences, why are you not adding the
  // integrated premium?" Because the flag was never set. `integrated` read only from
  // pricegap-overrides.json, which carries one hand-written entry for GRAND DUNMAN and no
  // integrated flag at all — so across 1,831 developments the term fired ZERO times. The
  // measured +6.7% has never once reached a number.
  //
  // The signal was already in the pipeline: the GLS sheet's zoning column types a parcel
  // "Mixed Development" or "Resi with 1st Storey Commercial", and sync-gls-forward carries
  // that through as type "mixed". PINERY RESIDENCES is one of the three.
  //
  // NOTE this only reaches developments the GLS sheet knows about. An integrated project
  // already standing — Watertown, Bedok Residences, Lentor Modern and the rest — has no
  // flag in any dataset here, so it stays false until the list is given. Raised with Shawn.
  for (const [gname, site] of data.gls) {
    if (site.type !== "mixed") continue;
    const target = dsiNames.has(gname) ? gname
      : dsiByCanon.get(canon(gname)) ?? prefixMatch(canon(gname)) ?? gname;
    data.overrides[target] = { ...(data.overrides[target] || {}), integrated: true };
    process.stderr.write(`  ~ ${target}: integrated (mixed-use zoning on the GLS sheet)\n`);
  }

  // ── Subjects in dsi-index that have NO tenure of their own ────────────────
  // pricegap-base derives tenure from CAVEATS, so a development that has never transacted
  // has none — and without a tenure or a TOP the vintage term cannot run at all. Every
  // comparable then passes through completely unadjusted and the gap is nonsense: LUCERNE
  // GRAND read -55.3% against 2002-2010 leases that were never restated, and the lease-gap
  // screen could not fire either because it needs the subject's own lease start.
  // Where the GLS sheet knows the award date, that is the missing lease start. Found while
  // tracing the sheet's margin change, 2026-09-09.
  for (const [gname, site] of data.gls) {
    const target = dsiNames.has(gname) ? gname
      : dsiByCanon.get(canon(gname)) ?? prefixMatch(canon(gname));
    if (!target) continue;
    if (data.base[target]?.tenure?.type || data.overrides[target]?.tenure) continue;
    const y = awardYearOf(site);
    if (!y) continue;
    data.overrides[target] = {
      ...(data.overrides[target] || {}),
      tenure: { raw: `99 yrs lease commencing from ${y}`, type: "LH", years: 99, leaseStart: y },
      // The GLS sheet holds a tender estimate (One Chuan Grove: 1,055); the
      // hand-verified unit count of record (1,056) must win here too. This is
      // written into an override, which factsFor reads before data.units.
      units: data.overrides[target]?.units ?? data.units[target]?.units ?? site.units ?? undefined,
      _tenureFromGls: true, _awardEstimated: !String(site.awardDate || "").match(/\b20\d{2}\b/),
    };
    process.stderr.write(`  ~ ${target}: no tenure of its own, taking lease start ${y} from the GLS award date\n`);
  }

  const glsOnly: any[] = [];
  for (const [gname, site] of data.gls) {
    if (dsiNames.has(gname) || !site.lat || !site.lng) continue;
    // A name the sheet writes differently is not a missing development.
    const c = canon(gname);
    if (dsiByCanon.has(c) || prefixMatch(c)) continue;
    if (!(site.projectedPsf?.avg)) continue;
    // A 99-year lease on a fresh site commences at award. Where the sheet carries no award
    // date, launch year minus one is the working estimate and is flagged as one — it moves
    // the vintage term by a single year, which is $43 psf at the measured rate.
    const awardYear = awardYearOf(site);
    // AN EXPLICIT TENURE BEATS THE INFERRED ONE (2026-09-13). "99 years from award" is a sound
    // default for GOVERNMENT land and wrong for everything else, and the sheet now carries
    // collective-sale rows — The Serra Residences is FREEHOLD on land bought en bloc in 2010, so
    // the default booked it as a 16-year-old leasehold and put ~$677 psf of vintage adjustment
    // on every comparable in the wrong direction. The second override block above already
    // deferred to a hand-set tenure; this one overwrote it unconditionally, which is why an
    // override alone could not rescue such a site. gls-forward has no tenure field of its own
    // (the sheet has no tenure column), so pricegap-overrides.json is the only place to say it.
    const ovTenure = data.overrides[gname]?.tenure;
    if (!awardYear && !ovTenure) continue;
    data.overrides[gname] = {
      ...(data.overrides[gname] || {}),
      tenure: ovTenure
        ?? { raw: `99 yrs lease commencing from ${awardYear}`, type: "LH", years: 99, leaseStart: awardYear },
      units: data.overrides[gname]?.units ?? data.units[gname]?.units ?? site.units ?? null,
      top: data.overrides[gname]?.top,
      _glsOnly: true,
      _awardEstimated: !ovTenure && !String(site.awardDate || "").match(/\b20\d{2}\b/),
    };
    glsOnly.push({ project: gname, street: site.siteName || site.location || "", district: "",
                   region: site.region || "", lat: site.lat, lng: site.lng, _gls: true });
  }
  if (glsOnly.length) process.stderr.write(`  + ${glsOnly.length} GLS-only site(s): ${glsOnly.map((g) => g.project).join(", ")}\n`);
  return glsOnly;
}
