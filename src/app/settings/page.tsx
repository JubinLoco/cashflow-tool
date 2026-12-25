import { redirect } from "next/navigation";

// Settings is now a sub-tab of Economy; old links and bookmarks still work.
export default function OldSettingsPage() {
  redirect("/dashboard/settings");
}
