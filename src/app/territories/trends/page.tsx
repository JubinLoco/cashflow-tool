import MarketSizeChart from "@/components/territories/charts/MarketSizeChart";
import CompetitorFinancialsChart from "@/components/territories/charts/CompetitorFinancialsChart";
import { readMarketSize } from "@/lib/territories/marketSize";
import { loadFoxessMasters } from "@/lib/territories/foxessMasters";
import { splitByTurnoverGap } from "@/lib/territories/competitorFinancials";
import competitorFinancials from "@/data/territories/competitor-financials.json";

const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Ahlsell, Rexel and Solar Sverige (Solar Group) are general electrical wholesalers reporting
// whole-company revenue (solar/EV/battery isn't broken out separately) -- their turnover isn't
// comparable to the rest of the solar-focused competitors here, so they're excluded from this
// chart entirely rather than just visually set aside. Still tracked as competitors everywhere
// else (map, roster, prospects).
const TURNOVER_CHART_EXCLUDED_IDS = new Set(["ahlsell", "rexel", "solar_sverige"]);

export default async function TerritoriesTrendsPage() {
  const [{ monthly }, masters] = await Promise.all([readMarketSize(), loadFoxessMasters()]);
  const currentMonth = new Date().toISOString().slice(0, 7);
  const comparableCompetitors = competitorFinancials.filter((c) => !TURNOVER_CHART_EXCLUDED_IDS.has(c.id));
  const { high: largerCompetitors, low: smallerCompetitors } = splitByTurnoverGap(comparableCompetitors);
  const earliest = monthly.reduce((min, r) => (r.year * 12 + r.month < min.year * 12 + min.month ? r : min), monthly[0]);
  const latest = monthly.reduce((max, r) => (r.year * 12 + r.month > max.year * 12 + max.month ? r : max), monthly[0]);
  const rangeLabel = monthly.length
    ? `${MONTH_ABBR[earliest.month - 1]} ${earliest.year} – ${MONTH_ABBR[latest.month - 1]} ${latest.year}`
    : "no data uploaded yet";

  return (
    <div className="max-w-5xl mx-auto w-full px-6 py-8 space-y-10">
      <header>
        <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Trends</h1>
        <p className="text-sm text-[var(--text-secondary)] mt-2">
          Market growth and competitor financial trajectories over the last several years.
        </p>
      </header>

      <section>
        <h2 className="text-lg font-semibold text-[var(--text-primary)] mb-3">Market size over the years</h2>
        <p className="text-xs text-[var(--text-secondary)] mb-3">
          Monthly new installations claiming the green-tech tax deduction, from Skatteverket data ({rangeLabel}).
        </p>
        <MarketSizeChart data={monthly} masters={masters} currentMonth={currentMonth} />
      </section>

      <section>
        <h2 className="text-lg font-semibold text-[var(--text-primary)] mb-3">Competitor turnover &amp; profit</h2>
        <p className="text-xs text-[var(--text-secondary)] mb-3">
          Competitor figures are turnover and net result from filed annual accounts (result after financial items
          for KP Energy), shown under the calendar year holding most of each fiscal year. DSEG&apos;s latest year
          comes from its own books and is not final. A missing year means no figure was found, not zero. Hover a name
          or line for the source behind each figure. Split into two linear-scale charts at the single
          biggest turnover gap in the data, rather than one log-scaled chart — a log scale is mathematically
          correct for comparing ratios, but visually compresses genuinely large gaps into looking similar.
        </p>

        <div className="space-y-8">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-2">Larger / established competitors</h3>
            <CompetitorFinancialsChart financials={largerCompetitors} />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-2">Smaller / emerging competitors</h3>
            <p className="text-xs text-[var(--text-secondary)] mb-2">Roughly DSEG&apos;s own scale or smaller.</p>
            <CompetitorFinancialsChart financials={smallerCompetitors} />
          </div>
        </div>
      </section>
    </div>
  );
}
