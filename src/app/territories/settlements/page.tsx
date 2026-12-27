"use client";

import { useEffect, useMemo, useState } from "react";
import provincesGeojson from "@/data/territories/provinces.geojson.json";
import competitorsData from "@/data/territories/competitors.json";
import { classifyAllSettlements, type ClassifiedSettlement, type MonthlyHistoryMap } from "@/lib/territories/classifySettlements";
import { DEFAULT_GAME_CONFIG, tierLabel, type GameConfig, type Prospect, type TierRule } from "@/lib/territories/tiers";
import type { CompetitorRoster, ProvincesGeoJSON, Settlement } from "@/lib/territories/types";
import type { SettlementsResult } from "@/lib/territories/settlementFinancials";
import type { MarketSizeResult } from "@/lib/territories/marketSize";

const provinces = (provincesGeojson as ProvincesGeoJSON).features.map((f) => f.properties.name).sort();
const roster = competitorsData as CompetitorRoster;

function formatSEK(n: number) {
  return `${Math.round(n).toLocaleString("sv-SE")} SEK`;
}

const SETTLEMENT_COLUMNS = [
  { key: "name", label: "Name" },
  { key: "province", label: "Province" },
  { key: "turnover", label: "Turnover (12mo)" },
  { key: "monthly", label: "Current monthly" },
  { key: "margin", label: "Margin" },
  { key: "tier", label: "Tier" },
] as const;

type SortKey = (typeof SETTLEMENT_COLUMNS)[number]["key"];

/** Returns a sorted copy. Rows with no value in the sorted column stay at the bottom in both directions. */
function sortSettlements(rows: ClassifiedSettlement[], key: SortKey, ascending: boolean, tierRules: TierRule[]) {
  // A lower rule order means a bigger tier, so negate it: ascending then runs small to big, like the numbers.
  const tierSize = new Map(tierRules.map((r) => [r.id, -r.order]));
  const valueOf = (s: ClassifiedSettlement): string | number | null => {
    switch (key) {
      case "name":
        return s.name.trim(); // some Fortnox names start with a space
      case "province":
        return s.province || null; // blank for some customers
      case "turnover":
        return s.trailing12moTurnover;
      case "monthly":
        return s.currentMonthlyTurnover;
      case "margin":
        return s.marginPct ?? null;
      case "tier":
        return tierSize.get(s.classification.tier) ?? null;
    }
  };
  return [...rows].sort((a, b) => {
    const x = valueOf(a);
    const y = valueOf(b);
    if (x == null || y == null) return Number(x == null) - Number(y == null);
    const diff = typeof x === "string" ? x.localeCompare(String(y), "sv") : x - Number(y);
    // Ties (same province or tier) read best biggest-first.
    return (ascending ? diff : -diff) || b.trailing12moTurnover - a.trailing12moTurnover;
  });
}

export default function TerritoriesSettlementsPage() {
  const [config, setConfig] = useState<GameConfig>(DEFAULT_GAME_CONFIG);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [history, setHistory] = useState<MonthlyHistoryMap>({});
  const [loading, setLoading] = useState(true);
  const [draftRules, setDraftRules] = useState<TierRule[]>(DEFAULT_GAME_CONFIG.tierRules);
  const [rulesDirty, setRulesDirty] = useState(false);
  const [savingRules, setSavingRules] = useState(false);
  const [editingOverrideFor, setEditingOverrideFor] = useState<string | null>(null);
  const [overrideDraft, setOverrideDraft] = useState<{ tier: string; note: string }>({ tier: "", note: "" });
  const [editingPotentialFor, setEditingPotentialFor] = useState<string | null>(null);
  const [potentialDraft, setPotentialDraft] = useState<{ tier: string; note: string }>({ tier: "", note: "" });
  const [prospectDraft, setProspectDraft] = useState<Omit<Prospect, "id" | "createdAt">>({
    name: "",
    province: provinces[0],
    currentCompetitorId: null,
    potentialTier: "",
    note: "",
  });
  const [marketSizeInfo, setMarketSizeInfo] = useState<{ rowCount: number; latestYearMonth: string | null } | null>(null);
  const [uploadingMarketSize, setUploadingMarketSize] = useState(false);
  const [uploadResult, setUploadResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/api/territories/config").then((r) => r.json()) as Promise<GameConfig>,
      fetch("/api/territories/settlements").then((r) => r.json()) as Promise<SettlementsResult>,
      fetch("/api/territories/config/market-size").then((r) => r.json()) as Promise<MarketSizeResult>,
    ]).then(([configData, settlementsData, marketSizeData]) => {
      setConfig(configData);
      setDraftRules(configData.tierRules);
      setSettlements(settlementsData.settlements);
      setHistory(settlementsData.history);
      setMarketSizeInfo({ rowCount: marketSizeData.monthly.length, latestYearMonth: marketSizeData.latestYearMonth });
      setLoading(false);
    });
  }, []);

  async function handleMarketSizeUpload(file: File) {
    setUploadingMarketSize(true);
    setUploadResult(null);
    try {
      const csv = await file.text();
      const res = await fetch("/api/territories/config/market-size", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv }),
      });
      const data = await res.json();
      if (!res.ok) {
        setUploadResult({ ok: false, message: data.error ?? "Upload failed" });
        return;
      }
      const result = data as MarketSizeResult;
      setMarketSizeInfo({ rowCount: result.monthly.length, latestYearMonth: result.latestYearMonth });
      setUploadResult({ ok: true, message: `Replaced with ${result.monthly.length} rows, latest month ${result.latestYearMonth}.` });
    } catch {
      setUploadResult({ ok: false, message: "Upload failed -- check the file and try again." });
    } finally {
      setUploadingMarketSize(false);
    }
  }

  const classified = useMemo(() => classifyAllSettlements(settlements, history, config), [settlements, history, config]);

  const [sort, setSort] = useState<{ key: SortKey; ascending: boolean } | null>(null);
  const sortedSettlements = useMemo(
    () => (sort ? sortSettlements(classified, sort.key, sort.ascending, config.tierRules) : classified),
    [classified, sort, config.tierRules],
  );

  function sortBy(key: SortKey) {
    // First click: text A–Z, numbers and tiers biggest first. Click again to reverse.
    setSort((current) =>
      current?.key === key
        ? { key, ascending: !current.ascending }
        : { key, ascending: key === "name" || key === "province" },
    );
  }

  function updateDraftRule(index: number, patch: Partial<TierRule>) {
    setDraftRules((rules) => rules.map((r, i) => (i === index ? { ...r, ...patch } : r)));
    setRulesDirty(true);
  }

  function addRule() {
    const nextOrder = Math.max(-1, ...draftRules.map((r) => r.order)) + 1;
    setDraftRules((rules) => [
      ...rules,
      { id: `tier_${Date.now()}`, label: "New tier", order: nextOrder, minTurnover: 0, maxTurnover: null, minMarginPct: null, maxMarginPct: null },
    ]);
    setRulesDirty(true);
  }

  function removeRule(index: number) {
    setDraftRules((rules) => rules.filter((_, i) => i !== index));
    setRulesDirty(true);
  }

  async function saveRules() {
    setSavingRules(true);
    const res = await fetch("/api/territories/config/tier-rules", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draftRules),
    });
    const updated = (await res.json()) as GameConfig;
    setConfig(updated);
    setRulesDirty(false);
    setSavingRules(false);
  }

  async function saveOverride(customerNumber: string) {
    const res = await fetch(`/api/territories/config/overrides/${customerNumber}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(overrideDraft),
    });
    const updated = (await res.json()) as GameConfig;
    setConfig(updated);
    setEditingOverrideFor(null);
  }

  async function clearOverride(customerNumber: string) {
    const res = await fetch(`/api/territories/config/overrides/${customerNumber}`, { method: "DELETE" });
    const updated = (await res.json()) as GameConfig;
    setConfig(updated);
  }

  async function savePotential(customerNumber: string) {
    const res = await fetch(`/api/territories/config/potentials/${customerNumber}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(potentialDraft),
    });
    const updated = (await res.json()) as GameConfig;
    setConfig(updated);
    setEditingPotentialFor(null);
  }

  async function clearPotential(customerNumber: string) {
    const res = await fetch(`/api/territories/config/potentials/${customerNumber}`, { method: "DELETE" });
    const updated = (await res.json()) as GameConfig;
    setConfig(updated);
  }

  async function addProspect() {
    if (!prospectDraft.name.trim() || !prospectDraft.potentialTier) return;
    const res = await fetch("/api/territories/config/prospects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(prospectDraft),
    });
    const updated = (await res.json()) as GameConfig;
    setConfig(updated);
    setProspectDraft({ name: "", province: provinces[0], currentCompetitorId: null, potentialTier: "", note: "" });
  }

  async function removeProspect(id: string) {
    const res = await fetch(`/api/territories/config/prospects/${id}`, { method: "DELETE" });
    const updated = (await res.json()) as GameConfig;
    setConfig(updated);
  }

  if (loading) {
    return <div className="max-w-5xl mx-auto w-full px-6 py-8 text-sm text-[var(--text-secondary)]">Loading…</div>;
  }

  return (
    <div className="max-w-5xl mx-auto w-full px-6 py-8 space-y-10">
      <header>
        <h1 className="text-2xl font-semibold text-[var(--text-primary)]">Settlements</h1>
        <p className="text-sm text-[var(--text-secondary)] mt-2">
          Settlement identity, turnover, and margin come from Fortnox (and later HubSpot) — not editable here.
          Tier thresholds and per-settlement classification overrides are game-specific config, stored locally by
          this app.
        </p>
      </header>

      <section>
        <h2 className="text-lg font-semibold text-[var(--text-primary)] mb-2">Market size data</h2>
        <p className="text-xs text-[var(--text-secondary)] mb-3">
          The map and Trends chart&apos;s monthly install counts, from Skatteverket&apos;s &quot;grön teknik&quot; export.
          Uploading a new file replaces the entire dataset (Skatteverket republishes full history each time,
          including revisions to past months).
        </p>
        <div className="text-xs text-[var(--text-secondary)] mb-3 rounded-lg border border-[var(--panel-border)] p-3 space-y-1">
          <div className="font-medium text-[var(--text-primary)]">File requirements</div>
          <ul className="list-disc pl-4 space-y-0.5">
            <li>
              Header row with these columns (names must match exactly): <code>År och månad</code>,{" "}
              <code>Kategorier</code>, <code>Län</code>, <code>Antal, st</code>. Other columns are ignored.
            </li>
            <li>
              <strong>Must be broken down by county (Län).</strong> An export with only national totals has no{" "}
              <code>Län</code> column and is rejected.
            </li>
            <li>
              <code>År och månad</code> like <code>2026M11</code>. <code>Kategorier</code> one of{" "}
              <code>Installation av solceller</code>, <code>Installation av lagring</code>,{" "}
              <code>Installation av laddpunkt</code> (other rows are skipped).
            </li>
            <li>
              <code>Antal, st</code> a whole number; spaces as thousands separators (<code>8 045</code>) are fine.
            </li>
            <li>Comma-, semicolon- or tab-separated, UTF-8 — detected automatically. Rows with Län = &quot;Uppgift saknas&quot; are skipped.</li>
          </ul>
          <div className="pt-1">Example (comma-separated):</div>
          <pre className="overflow-x-auto rounded bg-[var(--panel-surface)] p-2 text-[11px] leading-relaxed">
            {`År och månad,Län,Kategorier,"Antal, st"\n2026M11,Stockholms län,Installation av solceller,"1 064"\n2026M11,Skåne län,Installation av lagring,812`}
          </pre>
        </div>
        <div className="rounded-lg border border-[var(--panel-border)] p-3 flex flex-wrap items-center gap-3">
          <div className="text-sm text-[var(--text-primary)]">
            {marketSizeInfo && marketSizeInfo.rowCount > 0
              ? `${marketSizeInfo.rowCount} monthly rows loaded, latest month ${marketSizeInfo.latestYearMonth}`
              : "No market size data loaded yet"}
          </div>
          <label className="text-xs px-3 py-1.5 rounded-md bg-[#2a78d6] text-white cursor-pointer">
            {uploadingMarketSize ? "Uploading…" : "Upload CSV"}
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              disabled={uploadingMarketSize}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleMarketSizeUpload(file);
                e.target.value = "";
              }}
            />
          </label>
          {uploadResult && (
            <span className={`text-xs ${uploadResult.ok ? "text-[#0ca30c]" : "text-[#d03b3b]"}`}>{uploadResult.message}</span>
          )}
        </div>
      </section>

      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">Tier rules</h2>
          <div className="flex gap-2">
            <button onClick={addRule} className="text-xs px-2.5 py-1 rounded-md border border-[var(--panel-border)] text-[var(--text-primary)] hover:bg-[var(--panel-surface)]">
              + Add rule
            </button>
            <button
              onClick={saveRules}
              disabled={!rulesDirty || savingRules}
              className="text-xs px-2.5 py-1 rounded-md bg-[#2a78d6] text-white disabled:opacity-40"
            >
              {savingRules ? "Saving…" : "Save rules"}
            </button>
          </div>
        </div>
        <p className="text-xs text-[var(--text-secondary)] mb-2">
          Evaluated in order (lowest first); the first rule a settlement matches on both turnover and margin wins.
          Leave a max blank for &quot;no upper bound&quot;. Turnover thresholds are <strong>average monthly</strong>{" "}
          turnover — the last 2 months with actual invoice activity, looking back at most 3 calendar months (so a
          dormant account ages out instead of coasting on old history). A settlement only promotes to a better tier
          after qualifying for 3 straight months, and only demotes after falling short for 2 straight months.
        </p>
        <div className="overflow-x-auto rounded-lg border border-[var(--panel-border)]">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--panel-border)] text-left text-[var(--text-secondary)]">
                <th className="p-2 font-medium">Order</th>
                <th className="p-2 font-medium">Label</th>
                <th className="p-2 font-medium">Min monthly turnover</th>
                <th className="p-2 font-medium">Max monthly turnover</th>
                <th className="p-2 font-medium">Min margin %</th>
                <th className="p-2 font-medium">Max margin %</th>
                <th className="p-2 font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {[...draftRules]
                .map((r, i) => ({ r, i }))
                .sort((a, b) => a.r.order - b.r.order)
                .map(({ r, i }) => (
                  <tr key={r.id} className="border-b border-[var(--panel-border)] last:border-0">
                    <td className="p-1.5">
                      <input
                        type="number"
                        value={r.order}
                        onChange={(e) => updateDraftRule(i, { order: Number(e.target.value) })}
                        className="w-14 bg-transparent border border-[var(--panel-border)] rounded px-1.5 py-0.5"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="text"
                        value={r.label}
                        onChange={(e) => updateDraftRule(i, { label: e.target.value })}
                        className="w-28 bg-transparent border border-[var(--panel-border)] rounded px-1.5 py-0.5"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="number"
                        value={r.minTurnover}
                        onChange={(e) => updateDraftRule(i, { minTurnover: Number(e.target.value) })}
                        className="w-28 bg-transparent border border-[var(--panel-border)] rounded px-1.5 py-0.5"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="number"
                        value={r.maxTurnover ?? ""}
                        placeholder="none"
                        onChange={(e) => updateDraftRule(i, { maxTurnover: e.target.value === "" ? null : Number(e.target.value) })}
                        className="w-28 bg-transparent border border-[var(--panel-border)] rounded px-1.5 py-0.5"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="number"
                        value={r.minMarginPct ?? ""}
                        placeholder="none"
                        onChange={(e) => updateDraftRule(i, { minMarginPct: e.target.value === "" ? null : Number(e.target.value) })}
                        className="w-20 bg-transparent border border-[var(--panel-border)] rounded px-1.5 py-0.5"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="number"
                        value={r.maxMarginPct ?? ""}
                        placeholder="none"
                        onChange={(e) => updateDraftRule(i, { maxMarginPct: e.target.value === "" ? null : Number(e.target.value) })}
                        className="w-20 bg-transparent border border-[var(--panel-border)] rounded px-1.5 py-0.5"
                      />
                    </td>
                    <td className="p-1.5">
                      <button onClick={() => removeRule(i)} className="text-xs text-[var(--text-secondary)] hover:text-[#d03b3b]">
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-[var(--text-primary)] mb-3">
          All settlements ({classified.length})
        </h2>
        <div className="overflow-x-auto rounded-lg border border-[var(--panel-border)]">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--panel-border)] text-left text-[var(--text-secondary)]">
                {SETTLEMENT_COLUMNS.map((column) => {
                  const active = sort?.key === column.key;
                  return (
                    <th
                      key={column.key}
                      className="p-2 font-medium"
                      aria-sort={active ? (sort.ascending ? "ascending" : "descending") : undefined}
                    >
                      <button
                        onClick={() => sortBy(column.key)}
                        className={`flex items-center gap-1 text-left font-medium cursor-pointer hover:text-[var(--text-primary)] ${
                          active ? "text-[var(--text-primary)]" : ""
                        }`}
                      >
                        {column.label}
                        <span aria-hidden className={`text-[10px] ${active ? "" : "opacity-40"}`}>
                          {active ? (sort.ascending ? "▲" : "▼") : "↕"}
                        </span>
                      </button>
                    </th>
                  );
                })}
                <th className="p-2 font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {sortedSettlements.map((s) => (
                <tr key={s.customerNumber} className="border-b border-[var(--panel-border)] last:border-0 align-top">
                  <td className="p-2 text-[var(--text-primary)]">{s.name}</td>
                  <td className="p-2 text-[var(--text-secondary)]">{s.province || "—"}</td>
                  <td className="p-2 text-[var(--text-secondary)]">{formatSEK(s.trailing12moTurnover)}</td>
                  <td className="p-2 text-[var(--text-secondary)]">{formatSEK(s.currentMonthlyTurnover)}</td>
                  <td className="p-2 text-[var(--text-secondary)]">{s.marginPct != null ? `${s.marginPct.toFixed(1)}%` : "—"}</td>
                  <td className="p-2">
                    <span className="text-[var(--text-primary)]">{tierLabel(s.classification.tier, config.tierRules)}</span>
                    {s.classification.isOverridden && (
                      <span className="ml-1.5 text-xs text-[var(--text-secondary)]">
                        (override, current signal says {tierLabel(s.classification.ruleTier, config.tierRules)})
                      </span>
                    )}
                    {!s.classification.isOverridden && s.classification.ruleTier !== s.classification.tier && (
                      <span className="ml-1.5 text-xs text-[var(--text-secondary)]">
                        (trending toward {tierLabel(s.classification.ruleTier, config.tierRules)})
                      </span>
                    )}
                    {config.potentials[s.customerNumber] && (
                      <div className="text-xs text-[#2a78d6] mt-0.5">
                        potential: {tierLabel(config.potentials[s.customerNumber].tier, config.tierRules)}
                        {config.potentials[s.customerNumber].note && ` — ${config.potentials[s.customerNumber].note}`}
                      </div>
                    )}
                  </td>
                  <td className="p-2">
                    {editingOverrideFor === s.customerNumber ? (
                      <div className="flex items-center gap-1.5">
                        <select
                          value={overrideDraft.tier}
                          onChange={(e) => setOverrideDraft((d) => ({ ...d, tier: e.target.value }))}
                          className="bg-transparent border border-[var(--panel-border)] rounded px-1.5 py-0.5 text-xs"
                        >
                          {config.tierRules.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          placeholder="reason"
                          value={overrideDraft.note}
                          onChange={(e) => setOverrideDraft((d) => ({ ...d, note: e.target.value }))}
                          className="w-32 bg-transparent border border-[var(--panel-border)] rounded px-1.5 py-0.5 text-xs"
                        />
                        <button onClick={() => saveOverride(s.customerNumber)} className="text-xs text-[#0ca30c]">
                          Save
                        </button>
                        <button onClick={() => setEditingOverrideFor(null)} className="text-xs text-[var(--text-secondary)]">
                          Cancel
                        </button>
                      </div>
                    ) : editingPotentialFor === s.customerNumber ? (
                      <div className="flex items-center gap-1.5">
                        <select
                          value={potentialDraft.tier}
                          onChange={(e) => setPotentialDraft((d) => ({ ...d, tier: e.target.value }))}
                          className="bg-transparent border border-[var(--panel-border)] rounded px-1.5 py-0.5 text-xs"
                        >
                          {config.tierRules.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          placeholder="reason"
                          value={potentialDraft.note}
                          onChange={(e) => setPotentialDraft((d) => ({ ...d, note: e.target.value }))}
                          className="w-32 bg-transparent border border-[var(--panel-border)] rounded px-1.5 py-0.5 text-xs"
                        />
                        <button onClick={() => savePotential(s.customerNumber)} className="text-xs text-[#0ca30c]">
                          Save
                        </button>
                        <button onClick={() => setEditingPotentialFor(null)} className="text-xs text-[var(--text-secondary)]">
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => {
                            setEditingOverrideFor(s.customerNumber);
                            setOverrideDraft({ tier: s.classification.tier, note: "" });
                          }}
                          className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline"
                        >
                          Reclassify
                        </button>
                        {s.classification.isOverridden && (
                          <button
                            onClick={() => clearOverride(s.customerNumber)}
                            className="text-xs text-[var(--text-secondary)] hover:text-[#d03b3b]"
                          >
                            Clear
                          </button>
                        )}
                        <button
                          onClick={() => {
                            setEditingPotentialFor(s.customerNumber);
                            setPotentialDraft({ tier: s.classification.tier, note: "" });
                          }}
                          className="text-xs text-[#2a78d6] hover:underline"
                        >
                          Set potential
                        </button>
                        {config.potentials[s.customerNumber] && (
                          <button
                            onClick={() => clearPotential(s.customerNumber)}
                            className="text-xs text-[var(--text-secondary)] hover:text-[#d03b3b]"
                          >
                            Clear potential
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-[var(--text-primary)] mb-1">
          Prospects ({config.prospects.length})
        </h2>
        <p className="text-xs text-[var(--text-secondary)] mb-3">
          Settlements DSEG doesn&apos;t hold yet — competitor-held accounts or leads worth targeting. Meant to be fed
          by HubSpot once that&apos;s connected; manually tracked for now.
        </p>
        <div className="rounded-lg border border-[var(--panel-border)] p-3 mb-3 flex flex-wrap items-end gap-2">
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-0.5">Name</label>
            <input
              type="text"
              value={prospectDraft.name}
              onChange={(e) => setProspectDraft((d) => ({ ...d, name: e.target.value }))}
              className="w-40 bg-transparent border border-[var(--panel-border)] rounded px-1.5 py-1 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-0.5">Province</label>
            <select
              value={prospectDraft.province}
              onChange={(e) => setProspectDraft((d) => ({ ...d, province: e.target.value }))}
              className="bg-transparent border border-[var(--panel-border)] rounded px-1.5 py-1 text-sm"
            >
              {provinces.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-0.5">Currently held by</label>
            <select
              value={prospectDraft.currentCompetitorId ?? ""}
              onChange={(e) => setProspectDraft((d) => ({ ...d, currentCompetitorId: e.target.value || null }))}
              className="bg-transparent border border-[var(--panel-border)] rounded px-1.5 py-1 text-sm"
            >
              <option value="">Unknown</option>
              {roster.empires.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.displayName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-0.5">Potential tier</label>
            <select
              value={prospectDraft.potentialTier}
              onChange={(e) => setProspectDraft((d) => ({ ...d, potentialTier: e.target.value }))}
              className="bg-transparent border border-[var(--panel-border)] rounded px-1.5 py-1 text-sm"
            >
              <option value="">Select…</option>
              {config.tierRules.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex-1 min-w-[10rem]">
            <label className="block text-xs text-[var(--text-secondary)] mb-0.5">Note</label>
            <input
              type="text"
              value={prospectDraft.note}
              onChange={(e) => setProspectDraft((d) => ({ ...d, note: e.target.value }))}
              className="w-full bg-transparent border border-[var(--panel-border)] rounded px-1.5 py-1 text-sm"
            />
          </div>
          <button onClick={addProspect} className="text-xs px-3 py-1.5 rounded-md bg-[#2a78d6] text-white">
            Add prospect
          </button>
        </div>

        {config.prospects.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-[var(--panel-border)]">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--panel-border)] text-left text-[var(--text-secondary)]">
                  <th className="p-2 font-medium">Name</th>
                  <th className="p-2 font-medium">Province</th>
                  <th className="p-2 font-medium">Currently held by</th>
                  <th className="p-2 font-medium">Potential tier</th>
                  <th className="p-2 font-medium">Note</th>
                  <th className="p-2 font-medium"></th>
                </tr>
              </thead>
              <tbody>
                {config.prospects.map((p) => {
                  const competitor = roster.empires.find((c) => c.id === p.currentCompetitorId);
                  return (
                    <tr key={p.id} className="border-b border-[var(--panel-border)] last:border-0">
                      <td className="p-2 text-[var(--text-primary)]">{p.name}</td>
                      <td className="p-2 text-[var(--text-secondary)]">{p.province}</td>
                      <td className="p-2 text-[var(--text-secondary)]">{competitor?.displayName ?? "Unknown"}</td>
                      <td className="p-2 text-[var(--text-secondary)]">{tierLabel(p.potentialTier, config.tierRules)}</td>
                      <td className="p-2 text-[var(--text-secondary)]">{p.note || "—"}</td>
                      <td className="p-2">
                        <button onClick={() => removeProspect(p.id)} className="text-xs text-[var(--text-secondary)] hover:text-[#d03b3b]">
                          Remove
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
