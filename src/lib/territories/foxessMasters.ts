import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetchAll";

// A FoxESS "system" is one Master: either a Master module sold on its own (CQ6,6-M, CQ7-M,
// EQ6000-M, CM2900), or a ready-made package / all-in-one unit (…-L2 to -L8, Battery Package,
// EP5/6/11/12), which contains one. Slave modules, cables and the commercial G-Max cabinets
// are not counted.
export type FoxessKind = "master" | "system" | "slave" | "other";

/** null = not a FoxESS battery article. */
export function classifyFoxess(description: string): FoxessKind | null {
  if (!/fox(ess|wss)|\b(CQ6|CQ7|EQ3300|EQ4800|EQ5000|EQ6000)|\bEP[- ]?(5|6|11|12)\b/i.test(description)) return null;
  if (/g[- ]?max|cable|kabel|dekal|replacement/i.test(description)) return "other";
  if (/-\s?S\b|\bCS\s?\d{4}/i.test(description)) return "slave";
  if (/-\s?M\b|\bCM\s?\d{4}/i.test(description)) return "master";
  if (/\bL[2-8]\b|package|\bEP[- ]?(5|6|11|12)\b/i.test(description)) return "system";
  return "other";
}

export type FoxessArticle = { articleNumber: string; description: string; kind: FoxessKind; quantity: number };

export type FoxessMasters = {
  byMonth: Record<string, number>; // "YYYY-MM" (invoice date) -> systems sold
  articles: FoxessArticle[];
};

export async function loadFoxessMasters(): Promise<FoxessMasters> {
  const supabase = createAdminClient();
  const lines = await fetchAllRows<{
    article_number: string;
    article_description: string | null;
    quantity: number;
    invoice_date: string;
  }>((from, to) =>
    supabase
      .from("battery_sale_lines")
      .select("article_number, article_description, quantity, invoice_date")
      .order("id")
      .range(from, to),
  );

  const byMonth: Record<string, number> = {};
  const articles = new Map<string, FoxessArticle>();
  for (const line of lines) {
    const description = line.article_description ?? "";
    const kind = classifyFoxess(description);
    if (!kind) continue;
    const quantity = Number(line.quantity);
    const article = articles.get(line.article_number) ?? { articleNumber: line.article_number, description, kind, quantity: 0 };
    article.quantity += quantity;
    articles.set(line.article_number, article);
    if (kind === "master" || kind === "system") {
      const month = line.invoice_date.slice(0, 7);
      byMonth[month] = (byMonth[month] ?? 0) + quantity;
    }
  }
  return { byMonth, articles: [...articles.values()].sort((a, b) => b.quantity - a.quantity) };
}
