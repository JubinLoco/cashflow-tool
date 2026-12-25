import { redirect } from "next/navigation";

// No separate home page: signing in lands on Economy → Cashflow. Sales users are sent on to
// their weekly view by the middleware.
export default function Home() {
  redirect("/dashboard/cashflow");
}
