import { redirect } from "next/navigation";

// Forecast editing now lives on the Cashflow tab; old links and bookmarks still work.
export default function ForecastPage() {
  redirect("/dashboard/cashflow");
}
