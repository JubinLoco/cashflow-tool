"use client";

import { useEffect, useState } from "react";
import BalanceChart from "../BalanceChart";
import ComparisonChart from "../ComparisonChart";
import { formatSEK } from "@/lib/format";
import SyncButton from "../../forecast/SyncButton";
import CashflowCalendar from "./CashflowCalendar";
import ForecastLists from "./ForecastLists";
import { addDays, dayLabel, mondayOf } from "./calendarShared";

type LineItem = { amount: number; description: string };
type ProjectionPoint = {
  date: string;
  balance: number;
  inflow: number;
  outflow: number;
  inflowItems: LineItem[];
  outflowItems: LineItem[];
  level: string;
};
type Projection = {
  points: ProjectionPoint[];
  thresholds: { taxBuffer: number; warning: number; bankruptcy: number };
  startingBalance: number;
};
type MonthlyComparison = { month: string; forecast: number; actual: number };

const LEVEL_LABEL: Record<string, string> = {
  ok: "Healthy",
  tax_buffer: "Below tax buffer",
  warning: "Warning",
  bankruptcy: "Bankruptcy risk",
};

export default function CashflowDashboardPage() {
  const [granularity, setGranularity] = useState<"day" | "week">("day");
  const [projection, setProjection] = useState<Projection | null>(null);
  const [sales, setSales] = useState<MonthlyComparison[]>([]);
  const [purchases, setPurchases] = useState<MonthlyComparison[]>([]);
  const [view, setView] = useState<"calendar" | "list">("calendar");
  // Bumped after any edit so the chart, tiles and calendar all reload.
  const [version, setVersion] = useState(0);
  const changed = () => setVersion((v) => v + 1);
  const [weekStart, setWeekStart] = useState(() => mondayOf(new Date().toISOString().slice(0, 10)));
  const weekEnd = addDays(weekStart, 6);

  useEffect(() => {
    fetch(`/api/dashboard/projection?granularity=${granularity}`)
      .then((r) => r.json())
      .then(setProjection);
  }, [granularity, version]);

  useEffect(() => {
    fetch("/api/dashboard/forecast-vs-actual")
      .then((r) => r.json())
      .then((d) => {
        setSales(d.sales);
        setPurchases(d.purchases);
      });
  }, []);

  const firstDanger = projection?.points.find((p) => p.level !== "ok");

  return (
    <>
      <SyncButton />
      <div className="grid grid-cols-3 gap-4 mb-8">
        <StatTile label="Starting balance" value={projection ? `${formatSEK(projection.startingBalance)} SEK` : "…"} />
        <StatTile
          label="Projected balance (end of horizon)"
          value={projection ? `${formatSEK(projection.points.at(-1)?.balance ?? 0)} SEK` : "…"}
        />
        <StatTile
          label="First danger date"
          value={firstDanger ? `${firstDanger.date} (${LEVEL_LABEL[firstDanger.level]})` : projection ? "None in horizon" : "…"}
        />
      </div>

      <section className="mb-10">
        <div className="flex justify-between items-center mb-3">
          <h2 className="text-lg font-semibold">Cash balance projection</h2>
          <div className="flex gap-1 text-sm">
            <button
              className={`px-2 py-1 rounded ${granularity === "day" ? "bg-foreground text-background" : "underline"}`}
              onClick={() => setGranularity("day")}
            >
              90 days
            </button>
            <button
              className={`px-2 py-1 rounded ${granularity === "week" ? "bg-foreground text-background" : "underline"}`}
              onClick={() => setGranularity("week")}
            >
              12 months
            </button>
          </div>
        </div>
        {projection ? <BalanceChart
            points={projection.points}
            thresholds={projection.thresholds}
            highlight={view === "calendar" ? { from: weekStart, to: weekEnd, label: `${dayLabel(weekStart)} – ${dayLabel(weekEnd)}` } : undefined}
          /> : <p>Loading…</p>}
      </section>

      <section className="mb-10">
        <div className="flex justify-between items-center mb-3">
          <h2 className="text-lg font-semibold">Payments</h2>
          <div className="flex gap-1 text-sm">
            {(["calendar", "list"] as const).map((v) => (
              <button
                key={v}
                className={`px-2 py-1 rounded ${view === v ? "bg-foreground text-background" : "underline"}`}
                onClick={() => {
                  setView(v);
                  changed();
                }}
              >
                {v === "calendar" ? "Calendar" : "List"}
              </button>
            ))}
          </div>
        </div>
        {view === "calendar" ? <CashflowCalendar start={weekStart} onStartChange={setWeekStart} version={version} onChanged={changed} /> : <ForecastLists onChanged={changed} />}
      </section>

      <section className="grid md:grid-cols-2 gap-8">
        <ComparisonChart title="Sales: forecast vs. actual" data={sales} />
        <ComparisonChart title="Purchases: forecast vs. actual" data={purchases} />
      </section>
    </>
  );
}

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="border rounded p-4">
      <p className="text-xs text-zinc-500 mb-1">{label}</p>
      <p className="text-lg font-semibold">{value}</p>
    </div>
  );
}
