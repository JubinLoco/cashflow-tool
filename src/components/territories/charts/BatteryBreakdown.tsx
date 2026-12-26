"use client";

import { useMemo, useState } from "react";
import { batteryBreakdown, DEFAULT_ASSUMPTIONS, type BatteryMonth, type MonthInstalls } from "@/lib/territories/batteryBreakdown";
import type { FoxessMasters } from "@/lib/territories/foxessMasters";

const WIDTH = 780;
const HEIGHT = 260;
const SHARE_HEIGHT = 150;
const MARGIN = { top: 12, right: 16, bottom: 24, left: 48 };
const PLOT_W = WIDTH - MARGIN.left - MARGIN.right;

// Stack order, bottom to top. Colours are categorical slots, validated for both themes.
const SERIES = [
  { key: "newWithSolar", label: "New solar + battery", color: "var(--bb-1)" },
  { key: "retrofit", label: "Added to existing solar", color: "var(--bb-2)" },
  { key: "extension", label: "Battery extension", color: "var(--bb-3)" },
] as const;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthLabel = (month: string) => `${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;
const num = (n: number) => Math.round(n).toLocaleString("sv-SE");
const pct = (n: number | null) => (n == null ? "—" : `${(n * 100).toFixed(1)}%`);

// Smallest round number (1, 2, 4 or 8 × a power of ten) at or above v, so that the axis
// quarters and halves are round too.
function roundUp(v: number): number {
  const power = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 4, 8, 10].find((m) => m * power >= v)! * power;
}

export default function BatteryBreakdown({
  installs,
  masters,
  currentMonth,
}: {
  installs: MonthInstalls[];
  masters: FoxessMasters | null; // null when a county is selected: DSEG sales aren't split by county
  currentMonth: string;
}) {
  const [retrofitPct, setRetrofitPct] = useState(DEFAULT_ASSUMPTIONS.retrofitShare * 100);
  const [incompatiblePct, setIncompatiblePct] = useState(DEFAULT_ASSUMPTIONS.incompatibleShare * 100);
  const [picked, setPicked] = useState<string | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);

  const rows = useMemo(
    () =>
      batteryBreakdown(
        installs,
        { retrofitShare: retrofitPct / 100, incompatibleShare: incompatiblePct / 100 },
        masters?.byMonth ?? null,
      ),
    [installs, masters, retrofitPct, incompatiblePct],
  );

  if (rows.length === 0) return <p className="text-xs text-[var(--text-secondary)]">No battery data uploaded yet.</p>;

  // Default to the latest month that has ended.
  const lastComplete = [...rows].reverse().find((r) => r.month < currentMonth) ?? rows[rows.length - 1];
  const selected = rows.find((r) => r.month === picked) ?? lastComplete;
  const selectedIndex = rows.indexOf(selected);
  const incomplete = selected.month >= currentMonth;

  const last12 = rows.slice(Math.max(0, selectedIndex - 11), selectedIndex + 1).filter((r) => r.masters != null);
  const share12 =
    last12.length === 12 ? last12.reduce((s, r) => s + r.masters!, 0) / last12.reduce((s, r) => s + r.addressable, 0) : null;

  const step = PLOT_W / rows.length;
  const max = roundUp(Math.max(1, ...rows.map((r) => r.battery)));
  const plotH = HEIGHT - MARGIN.top - MARGIN.bottom;
  const y = (v: number) => MARGIN.top + plotH - (v / max) * plotH;
  const x = (i: number) => MARGIN.left + i * step;
  const hovered = hover != null ? rows[hover] : null;

  const shareRows = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.share != null && r.month < currentMonth);
  const shareMax = roundUp(Math.max(0.01, ...shareRows.map(({ r }) => r.share!)));
  const sharePlotH = SHARE_HEIGHT - MARGIN.top - MARGIN.bottom;
  const shareY = (v: number) => MARGIN.top + sharePlotH - (v / shareMax) * sharePlotH;

  function indexAt(e: React.MouseEvent<SVGSVGElement>): number {
    const rect = e.currentTarget.getBoundingClientRect();
    const localX = ((e.clientX - rect.left) / rect.width) * WIDTH;
    return Math.max(0, Math.min(rows.length - 1, Math.floor((localX - MARGIN.left) / step)));
  }

  const yearTicks = (height: number) =>
    rows.map((r, i) =>
      r.month.endsWith("-01") || i === 0 ? (
        <text key={r.month} x={x(i) + step / 2} y={height - MARGIN.bottom + 14} textAnchor="middle" fontSize={10} fill="var(--text-secondary)">
          {r.month.slice(0, 4)}
        </text>
      ) : null,
    );

  return (
    <div className="bb-root space-y-6">
      <style>{`
        .bb-root { --bb-1: #2a78d6; --bb-2: #1baf7a; --bb-3: #eda100; }
        @media (prefers-color-scheme: dark) { .bb-root { --bb-1: #3987e5; --bb-2: #199e70; --bb-3: #c98500; } }
      `}</style>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[var(--text-secondary)]">
        <label className="flex items-center gap-1.5">
          Month
          <select
            value={selected.month}
            onChange={(e) => setPicked(e.target.value)}
            className="bg-transparent border border-[var(--panel-border)] rounded-md px-2 py-1 text-[var(--text-primary)]"
          >
            {[...rows].reverse().map((r) => (
              <option key={r.month} value={r.month}>
                {monthLabel(r.month)}
                {r.month >= currentMonth ? " (not complete)" : ""}
              </option>
            ))}
          </select>
        </label>
        <PercentInput label="Assumed: batteries beyond new solar that go to existing solar" value={retrofitPct} onChange={setRetrofitPct} />
        <PercentInput label="Assumed: solar homes with a Huawei/Growatt inverter" value={incompatiblePct} onChange={setIncompatiblePct} />
      </div>

      <div className="space-y-3">
        <Group title={`Battery installations, ${monthLabel(selected.month)}${incomplete ? " (month not complete)" : ""}`}>
          <Stat label="Total" value={num(selected.battery)} />
          {SERIES.map((s) => (
            <Stat key={s.key} label={s.label} value={num(selected[s.key])} swatch={s.color} />
          ))}
        </Group>
        <Group title="FoxESS market share">
          <Stat
            label="Installs FoxESS could win"
            value={num(selected.addressable)}
            note={`${num(selected.newWithSolar)} new + ${num(selected.addressable - selected.newWithSolar)} existing solar`}
          />
          <Stat label="DSEG Masters sold" value={selected.masters == null ? "—" : num(selected.masters)} />
          <Stat
            label="Market share, this month"
            value={incomplete ? "—" : pct(selected.share)}
            note={selected.masters != null && !incomplete ? `${num(selected.masters)} / ${num(selected.addressable)}` : undefined}
          />
          <Stat label="Market share, last 12 months" value={incomplete ? "—" : pct(share12)} />
        </Group>
        <Group title={`Solar homes without a battery, at the end of ${monthLabel(selected.month)}`}>
          <Stat label="Without a battery" value={num(selected.withoutBattery)} note="counted from January 2021" />
          <Stat label="Where FoxESS is possible" value={num(selected.foxessPossible)} />
        </Group>
        {!masters && (
          <p className="text-xs text-[var(--text-secondary)]">
            Market share is shown for all of Sweden only: DSEG sales aren&apos;t split by county.
          </p>
        )}
      </div>

      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div className="flex flex-wrap gap-4 text-xs text-[var(--text-secondary)]">
            {SERIES.map((s) => (
              <span key={s.key} className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
                {s.label}
              </span>
            ))}
          </div>
          <button onClick={() => setShowTable((v) => !v)} className="text-xs underline text-[var(--text-secondary)]">
            {showTable ? "Show charts" : "Show table"}
          </button>
        </div>

        {showTable ? (
          <BreakdownTable rows={rows} currentMonth={currentMonth} />
        ) : (
          <>
            <svg
              viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
              className="w-full h-auto cursor-pointer"
              role="img"
              aria-label="Monthly battery installations by type"
              onMouseMove={(e) => setHover(indexAt(e))}
              onMouseLeave={() => setHover(null)}
              onClick={(e) => setPicked(rows[indexAt(e)].month)}
            >
              <rect x={x(selectedIndex)} y={MARGIN.top} width={step} height={plotH} fill="var(--text-secondary)" opacity={0.18} />
              {[0, 0.25, 0.5, 0.75, 1].map((f) => (
                <g key={f}>
                  <line x1={MARGIN.left} x2={WIDTH - MARGIN.right} y1={y(max * f)} y2={y(max * f)} stroke="var(--map-border)" strokeWidth={1} />
                  <text x={MARGIN.left - 6} y={y(max * f)} textAnchor="end" dominantBaseline="middle" fontSize={10} fill="var(--text-secondary)">
                    {num(max * f)}
                  </text>
                </g>
              ))}
              {rows.map((r, i) => {
                let base = 0;
                return (
                  <g key={r.month} opacity={r.month >= currentMonth ? 0.45 : 1}>
                    {SERIES.map((s) => {
                      const value = r[s.key];
                      const top = y(base + value);
                      const height = y(base) - top;
                      base += value;
                      // 1px of surface left between stacked segments.
                      return height > 0.5 ? (
                        <rect key={s.key} x={x(i) + 1} y={top} width={Math.max(1, step - 2)} height={Math.max(0.5, height - 1)} fill={s.color} />
                      ) : null;
                    })}
                  </g>
                );
              })}
              {yearTicks(HEIGHT)}
            </svg>
            <div className="text-xs text-[var(--text-secondary)] min-h-4">
              {hovered
                ? `${monthLabel(hovered.month)}: ${num(hovered.battery)} total — ${num(hovered.newWithSolar)} new, ${num(hovered.retrofit)} added to solar, ${num(hovered.extension)} extensions`
                : "Hover for a month's figures; click to select it."}
            </div>

            {masters && shareRows.length > 1 && (
              <div className="mt-4">
                <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-1">DSEG market share by month</h3>
                <svg
                  viewBox={`0 0 ${WIDTH} ${SHARE_HEIGHT}`}
                  className="w-full h-auto cursor-pointer"
                  role="img"
                  aria-label="DSEG FoxESS market share by month"
                  onMouseMove={(e) => setHover(indexAt(e))}
                  onMouseLeave={() => setHover(null)}
                  onClick={(e) => setPicked(rows[indexAt(e)].month)}
                >
                  {[0, 0.5, 1].map((f) => (
                    <g key={f}>
                      <line x1={MARGIN.left} x2={WIDTH - MARGIN.right} y1={shareY(shareMax * f)} y2={shareY(shareMax * f)} stroke="var(--map-border)" strokeWidth={1} />
                      <text x={MARGIN.left - 6} y={shareY(shareMax * f)} textAnchor="end" dominantBaseline="middle" fontSize={10} fill="var(--text-secondary)">
                        {(shareMax * f * 100).toFixed(0)}%
                      </text>
                    </g>
                  ))}
                  <path
                    d={shareRows.map(({ r, i }, n) => `${n === 0 ? "M" : "L"} ${x(i) + step / 2} ${shareY(r.share!)}`).join(" ")}
                    fill="none"
                    stroke="var(--bb-1)"
                    strokeWidth={2}
                    strokeLinejoin="round"
                  />
                  {shareRows
                    .filter(({ i }) => i === selectedIndex || i === hover)
                    .map(({ r, i }) => (
                      <circle key={r.month} cx={x(i) + step / 2} cy={shareY(r.share!)} r={4} fill="var(--bb-1)" stroke="var(--panel-surface)" strokeWidth={2} />
                    ))}
                  {yearTicks(SHARE_HEIGHT)}
                </svg>
                <div className="text-xs text-[var(--text-secondary)] min-h-4">
                  {hovered?.share != null && hovered.month < currentMonth
                    ? `${monthLabel(hovered.month)}: ${pct(hovered.share)} (${num(hovered.masters!)} of ${num(hovered.addressable)})`
                    : ""}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <div className="text-xs text-[var(--text-secondary)] space-y-1">
        <p>
          Every new solar installation is assumed to include a battery. In months with more solar than battery installations
          (mostly 2021–2023), all batteries count as new systems and the other solar homes as without a battery.
        </p>
        <p>
          Skatteverket counts households claiming the deduction, by payment month, and recent months still grow as claims
          arrive. DSEG sales are counted by invoice date, so a single month is noisy; the 12-month share is steadier. Solar
          installed before 2021 is not included.
        </p>
      </div>

      {masters && (
        <details className="text-xs text-[var(--text-secondary)]">
          <summary className="cursor-pointer text-[var(--text-primary)]">Which DSEG sales count as a Master</summary>
          <div className="mt-2 grid gap-4 sm:grid-cols-2">
            <ArticleList
              title="Counted (one Master each)"
              articles={masters.articles.filter((a) => a.kind === "master" || a.kind === "system")}
            />
            <ArticleList
              title="Not counted (slaves, accessories, commercial)"
              articles={masters.articles.filter((a) => a.kind === "slave" || a.kind === "other")}
            />
          </div>
        </details>
      )}
    </div>
  );
}

function PercentInput({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex items-center gap-1.5">
      {label}
      <input
        type="number"
        min={0}
        max={100}
        step={5}
        value={value}
        onChange={(e) => onChange(Math.max(0, Math.min(100, Number(e.target.value))))}
        className="w-16 bg-transparent border border-[var(--panel-border)] rounded-md px-1.5 py-1 text-[var(--text-primary)]"
      />
      %
    </label>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-[var(--text-primary)] mb-1.5">{title}</h3>
      <div className="grid gap-2 grid-cols-2 md:grid-cols-4">{children}</div>
    </div>
  );
}

function Stat({ label, value, note, swatch }: { label: string; value: string; note?: string; swatch?: string }) {
  return (
    <div className="rounded-lg border border-[var(--panel-border)] p-3">
      <p className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
        {swatch && <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: swatch }} />}
        {label}
      </p>
      <p className="text-xl font-semibold text-[var(--text-primary)]">{value}</p>
      {note && <p className="text-xs text-[var(--text-secondary)]">{note}</p>}
    </div>
  );
}

function BreakdownTable({ rows, currentMonth }: { rows: BatteryMonth[]; currentMonth: string }) {
  const headers = ["Month", "Solar", "Battery", "New", "Added to solar", "Extension", "Masters", "Share", "Without battery"];
  return (
    <div className="max-h-96 overflow-auto text-xs">
      <table className="w-full border-collapse">
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h} className="sticky top-0 bg-background border-b border-[var(--panel-border)] py-1 px-2 text-right first:text-left">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...rows].reverse().map((r) => (
            <tr key={r.month} className="border-b border-[var(--panel-border)] text-right tabular-nums">
              <td className="py-1 px-2 text-left whitespace-nowrap">
                {monthLabel(r.month)}
                {r.month >= currentMonth ? " *" : ""}
              </td>
              <td className="py-1 px-2">{num(r.solar)}</td>
              <td className="py-1 px-2">{num(r.battery)}</td>
              <td className="py-1 px-2">{num(r.newWithSolar)}</td>
              <td className="py-1 px-2">{num(r.retrofit)}</td>
              <td className="py-1 px-2">{num(r.extension)}</td>
              <td className="py-1 px-2">{r.masters == null ? "—" : num(r.masters)}</td>
              <td className="py-1 px-2">{r.month >= currentMonth ? "—" : pct(r.share)}</td>
              <td className="py-1 px-2">{num(r.withoutBattery)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ArticleList({ title, articles }: { title: string; articles: FoxessMasters["articles"] }) {
  return (
    <div>
      <p className="font-medium text-[var(--text-primary)] mb-1">{title}</p>
      <ul className="max-h-64 overflow-y-auto space-y-0.5">
        {articles.map((a) => (
          <li key={a.articleNumber} className="flex justify-between gap-2">
            <span>{a.description}</span>
            <span className="tabular-nums">{num(a.quantity)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
