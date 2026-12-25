// Which colour a payment gets in the cashflow calendar. Actual (Fortnox) payments are solid;
// forecasts use the lighter tint of the same colour with a dotted border.
export type PaymentCategory =
  | "foxess"
  | "aprilice"
  | "salary"
  | "investor"
  | "tax"
  | "swedala"
  | "wattnord"
  | "skanesol"
  | "other";

type Style = { label: string; solid: { bg: string; fg: string }; light: { bg: string; fg: string; border: string } };

export const CATEGORY_STYLES: Record<PaymentCategory, Style> = {
  foxess: { label: "FoxESS", solid: { bg: "#7c3aed", fg: "#ffffff" }, light: { bg: "#ede9fe", fg: "#4c1d95", border: "#8b5cf6" } },
  aprilice: { label: "Aprilice", solid: { bg: "#dc2626", fg: "#ffffff" }, light: { bg: "#fee2e2", fg: "#7f1d1d", border: "#dc2626" } },
  salary: { label: "Salary", solid: { bg: "#f97316", fg: "#1f1300" }, light: { bg: "#ffedd5", fg: "#7c2d12", border: "#f97316" } },
  investor: { label: "Investor", solid: { bg: "#15803d", fg: "#ffffff" }, light: { bg: "#dcfce7", fg: "#14532d", border: "#15803d" } },
  tax: { label: "Tax", solid: { bg: "#2563eb", fg: "#ffffff" }, light: { bg: "#dbeafe", fg: "#1e3a8a", border: "#2563eb" } },
  swedala: { label: "Swedala Tak", solid: { bg: "#8b5a2b", fg: "#ffffff" }, light: { bg: "#f1e4d8", fg: "#5c3a1a", border: "#8b5a2b" } },
  wattnord: { label: "WattNord Installation", solid: { bg: "#bbf7d0", fg: "#14532d" }, light: { bg: "#f0fdf4", fg: "#14532d", border: "#4ade80" } },
  skanesol: { label: "SkåneSol", solid: { bg: "#f9a8d4", fg: "#831843" }, light: { bg: "#fdf2f8", fg: "#831843", border: "#ec4899" } },
  other: { label: "Other", solid: { bg: "#d4d4d8", fg: "#18181b" }, light: { bg: "#f4f4f5", fg: "#27272a", border: "#71717a" } },
};

export const OUT_CATEGORIES: PaymentCategory[] = ["foxess", "aprilice", "salary", "investor", "tax", "other"];
export const IN_CATEGORIES: PaymentCategory[] = ["swedala", "wattnord", "skanesol", "other"];

export function paymentCategory(p: { side: "in" | "out"; name: string; forecastCategory?: string | null }): PaymentCategory {
  const name = (p.name ?? "").toLowerCase();
  if (p.side === "in") {
    if (name.includes("swedala tak")) return "swedala";
    if (name.includes("wattnord")) return "wattnord";
    if (name.includes("skånesol") || name.includes("skanesol")) return "skanesol";
    return "other";
  }
  if (name.includes("foxess")) return "foxess";
  if (name.includes("aprilice")) return "aprilice";
  if (p.forecastCategory === "salaries" || /(^|\s)(lön|salary|salaries)/.test(name)) return "salary";
  // "D2-Return" is the recurring investor repayment in the purchase forecast.
  if (p.forecastCategory === "investor" || /investor|d2[- ]?return/.test(name)) return "investor";
  if (p.forecastCategory === "tax" || /skatteverket|moms|skatt/.test(name)) return "tax";
  return "other";
}
