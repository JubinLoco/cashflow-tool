"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { Role } from "@/lib/auth/role";

export default function NavBar({ role }: { role: Role }) {
  const router = useRouter();
  const pathname = usePathname();

  async function handleSignOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  // `section` is the path prefix that marks a tab as the current one.
  const tabs = [
    { href: role === "admin" ? "/dashboard/cashflow" : "/dashboard/weekly", section: "/dashboard", label: "Economy" },
    { href: "/territories", section: "/territories", label: "Market study" },
    ...(role === "admin" ? [{ href: "/super-admin", section: "/super-admin", label: "Super admin settings" }] : []),
  ];

  return (
    <nav className="flex gap-6 items-center px-4 border-b text-sm">
      {tabs.map((tab) => {
        const active = pathname.startsWith(tab.section);
        return (
          <Link
            key={tab.section}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={`py-4 -mb-px border-b-2 ${active ? "border-foreground font-semibold" : "border-transparent text-zinc-500"}`}
          >
            {tab.label}
          </Link>
        );
      })}
      <button onClick={handleSignOut} className="underline ml-auto">
        Sign out
      </button>
    </nav>
  );
}
