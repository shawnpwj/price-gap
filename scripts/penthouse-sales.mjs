// PENTHOUSE SALES — the list the Price Gap engine leaves out of a development's average psf.
// Shawn, 2026-12-01: "Take penthouses out." The verdict reads each development's average resale psf per
// bedroom. A penthouse sale sits in that average at its strata psf, and its extra area (void, roof terrace,
// private roof) makes that psf read low although the home is not worth less: Forett@Bukit Timah's November
// 3BR month was ONE sale, a penthouse at $1,848 psf. Penthouses are a different market, so the average is
// now the normal units only. This extends the 2026-07-24 guard, which already kept out a penthouse bigger
// than anything on the developer's schedule (the classifier's demandBand returns null for those).
//
// WHAT A PENTHOUSE IS. URA caveats carry a floor range, not a unit number, so the list comes from the
// REALIS unit-level pull (the one the void calibration used): same project + block + stack, the stack's
// TOP floor, and an area 10-55% larger than the floor plate (the median of 3+ lower-floor sales within 3%
// of it). Above 55% is a duplex — a second floor plate — and is not a penthouse in this sense.
// THE PLAN BEATS THE SIZE: where the developer's schedule (layout-gap/plans.json) covers the stack, a top
// unit that draws different bedrooms from the floor plate is another unit type, not a penthouse (Park
// Colonial stack 28: a 2BR + study over 1-bedroom floors), and stays in.
//
// Each entry carries the bucket the URA classifier put the sale in and its psf, so the engine can take it
// out of that month's mean using the month's sale count (quantum-history.json, same scope row for row).
// Re-run after each REALIS refresh:   node scripts/penthouse-sales.mjs build
// Flip list between two engine runs:   node scripts/penthouse-sales.mjs diff <base.json> <new.json> <out.md>
import { promises as fs, readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const WS = path.resolve(ROOT, "..");
const DATA = path.join(WS, "property-analyzer", "data");
const REALIS = path.join(WS, "launch-picker", "floor-study", "data");
const OUT = path.join(ROOT, "penthouse-sales.json");
const SQM_PER_SQFT = 0.092903;
const EXTRA_LO = 0.10, EXTRA_HI = 0.55, SIZE_TOL = 0.03, MIN_BASE = 3;

const median = (xs) => { const s = [...xs].sort((a, b) => a - b), i = s.length >> 1; return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2; };
const ymOf = (n) => `${String(n).slice(0, 4)}-${String(n).slice(4, 6)}`;
const title = (s) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

function loadRealis(file, sale) {
  const d = JSON.parse(readFileSync(path.join(REALIS, file), "utf8"));
  return d.rows.map((r) => ({ proj: d.projects[r[0]], price: r[1], sqft: r[2], ymd: r[4], blk: d.blocks[r[5]], fl: r[6], stk: r[7], sale }));
}

async function build() {
  // new sales are read only to learn each stack's floor plate; the list itself is resale + sub-sale, the
  // scope of the average it is taken out of
  const rows = [...loadRealis("realis-resale-all-sg.json", "resale"), ...loadRealis("realis-subsale-all-sg.json", "subsale"),
                ...loadRealis("realis-newsale-all-sg.json", "new sale")];
  const stacks = new Map();
  for (const r of rows) { if (!r.fl || !r.stk) continue; const k = `${r.proj}|${r.blk}|${r.stk}`; (stacks.get(k) || stacks.set(k, []).get(k)).push(r); }
  const { loadBedroomClassifier } = await import(path.join(WS, "property-analyzer", "shared", "bedroom-classifier.js"));
  const C = await loadBedroomClassifier(fs, path, DATA, { log: () => {} });
  const PL = JSON.parse(readFileSync(path.join(WS, "kya-maps-calculator", "layout-gap", "plans.json"), "utf8"));
  const layAt = (pj, fl, stk) => { const d = PL[pj.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")]; if (!d) return null;
    const st = String(+stk || stk).toUpperCase();
    const hit = d.sched.filter((x) => x[0] === st && fl >= x[1] && fl <= x[2]).sort((a, b) => (a[2] - a[1]) - (b[2] - b[1]))[0];
    return hit && d.layouts[hit[3]] ? d.layouts[hit[3]] : null; };

  const sales = []; let extraRoom = 0, planChecked = 0;
  for (const v of stacks.values()) {
    const top = Math.max(...v.map((x) => x.fl)), low = v.filter((x) => x.fl < top);
    if (low.length < MIN_BASE) continue;
    const F = median(low.map((x) => x.sqft));
    if (low.filter((x) => Math.abs(x.sqft - F) / F <= SIZE_TOL).length < MIN_BASE) continue;   // not one floor plate
    for (const p of v) {
      if (p.fl !== top || p.sale === "new sale") continue;
      const xr = (p.sqft - F) / F; if (xr < EXTRA_LO || xr > EXTRA_HI) continue;
      const pj = p.proj.toUpperCase().trim();
      const lt = layAt(pj, p.fl, p.stk), lb = layAt(pj, median(low.map((x) => x.fl)) | 0, p.stk);
      const plan = lt?.bed != null && lb?.bed != null;
      if (plan) { if (lt.bed !== lb.bed) { extraRoom++; continue; } planChecked++; }
      sales.push({ p: pj, ym: ymOf(p.ymd), b: C.demandBand(p.sqft * SQM_PER_SQFT, pj), psf: Math.round(p.price / p.sqft * 100) / 100,
                   blk: p.blk, stk: p.stk, fl: p.fl, sqft: p.sqft, fp: Math.round(F), plan: plan ? 1 : 0 });
    }
  }
  sales.sort((a, b) => a.p.localeCompare(b.p) || a.ym.localeCompare(b.ym));
  await fs.writeFile(OUT, JSON.stringify({
    built: new Date().toISOString().slice(0, 10),
    rule: "Shawn 2026-12-01: penthouse resales are left out of the Price Gap average psf. Top floor of a stack, 10-55% over the floor plate; a top unit with different bedrooms on the developer's plans is not a penthouse.",
    counts: { sales: sales.length, developments: new Set(sales.map((s) => s.p)).size, planChecked, extraRoomKeptIn: extraRoom },
    cols: "p project, ym month, b bucket the URA classifier puts it in (null = already outside every bedroom bucket), psf as sold",
    sales }, null, 0).replace(/\},\{/g, "},\n{"));
  console.log(`${sales.length} penthouse resales in ${new Set(sales.map((s) => s.p)).size} developments -> ${OUT} ` +
              `(${planChecked} checked against the plans; ${extraRoom} top units with a different bedroom count kept in)`);
}

// ── the flip list between two engine runs ───────────────────────────────────
const V = { "undervalued": "Undervalued", "overvalued": "Overvalued", "fairly valued": "Fair" };
function diff(baseF, newF, outF) {
  const A = JSON.parse(readFileSync(baseF, "utf8")), B = JSON.parse(readFileSync(newF, "utf8"));
  const ph = JSON.parse(readFileSync(OUT, "utf8"));
  const phBy = new Map(); for (const s of ph.sales) (phBy.get(s.p) || phBy.set(s.p, []).get(s.p)).push(s);
  const bMap = new Map(B.developments.map((d) => [d.n, d]));
  const flips = {}, moved = { n: 0, pts: [] }; let workups = 0;
  for (const a of A.developments) {
    const b = bMap.get(a.n); if (!b) continue;
    for (const [bed, x] of Object.entries(a.beds)) {
      const y = b.beds[bed]; if (!x?.pg || !y?.pg) continue; workups++;
      if (x.pg.pct !== y.pg.pct) { moved.n++; if (x.pg.pct != null && y.pg.pct != null) moved.pts.push(Math.abs(y.pg.pct - x.pg.pct)); }
      if (x.pg.v === y.pg.v) continue;
      const why = [];
      if (x.psf !== y.psf) why.push(`own ${bed} average $${x.psf?.toLocaleString()} → $${y.psf?.toLocaleString()} psf`);
      const cx = new Map(x.pg.c.map((c) => [c.n, c])), cy = new Map(y.pg.c.map((c) => [c.n, c]));
      const inn = [...cy.keys()].filter((k) => !cx.has(k)), out = [...cx.keys()].filter((k) => !cy.has(k));
      if (inn.length || out.length) why.push(`comparables changed: ${[inn.length ? "now counts " + inn.map(title).join(", ") : "", out.length ? "drops " + out.map(title).join(", ") : ""].filter(Boolean).join("; ")}`);
      const moves = [...cy.keys()].filter((k) => cx.has(k) && cx.get(k).b !== cy.get(k).b).map((k) => `${title(k)} $${cx.get(k).b.toLocaleString()} → $${cy.get(k).b.toLocaleString()}`);
      if (moves.length) why.push(`comparable average: ${moves.join(", ")}`);
      (flips[bed] = flips[bed] || []).push({ n: title(a.n), r: a.r, from: V[x.pg.v] || x.pg.v, to: V[y.pg.v] || y.pg.v,
        g0: x.pg.pct, g1: y.pg.pct, why: why.join(" · ") || "—" });
    }
  }
  const all = Object.values(flips).flat(), sg = (v) => v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(1)}%`;
  let md = `# Penthouses out of the Price Gap average — which verdicts flip\n\n`
    + `Run ${new Date().toISOString().slice(0, 10)} on today's data, twice: the engine as published (penthouse sales inside each development's average psf) and with penthouse resales left out. Same data, same day, so every row below is that change alone. **Nothing has been published.**\n\n`
    + `* **${ph.counts.sales} penthouse resales** in **${ph.counts.developments} developments** found (REALIS: top floor of a stack, 10–55% larger than the floor plate; ${ph.counts.extraRoomKeptIn} top units with more bedrooms on the developer's plans kept in as normal units).\n`
    + `* **${all.length} of ${workups.toLocaleString()} workups flip (${(100 * all.length / workups).toFixed(1)}%)**; ${moved.n.toLocaleString()} move their gap at all${moved.pts.length ? `, median ${median(moved.pts).toFixed(1)} points` : ""}.\n\n`;
  for (const bed of ["2BR", "3BR", "4BR+", "All", "1BR"]) {
    const L = (flips[bed] || []).sort((p, q) => p.n.localeCompare(q.n)); if (!L.length) continue;
    md += `## ${bed} — ${L.length} flip${L.length === 1 ? "" : "s"}\n\n| Development | Region | Verdict | Gap | Why |\n|---|---|---|---|---|\n`
      + L.map((f) => `| ${f.n} | ${f.r} | ${f.from} → **${f.to}** | ${sg(f.g0)} → ${sg(f.g1)} | ${f.why} |`).join("\n") + "\n\n";
  }
  return fs.writeFile(outF, md).then(() => console.log(`${all.length} flips of ${workups} workups -> ${outF}`));
}

const [cmd, ...a] = process.argv.slice(2);
if (cmd === "build") await build();
else if (cmd === "diff") await diff(a[0], a[1], a[2]);
else { console.error("usage: build | diff <base.json> <new.json> <out.md>"); process.exit(1); }
