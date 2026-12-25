"use client";

import { useEffect, useState } from "react";

type UserProfile = { id: string; email: string; role: "admin" | "sales" };

export default function SuperAdminPage() {
  const [users, setUsers] = useState<UserProfile[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/settings/users")
      .then(async (r) => {
        if (!r.ok) throw new Error("Failed to load users");
        return r.json();
      })
      .then(setUsers)
      .catch((err: Error) => setError(err.message));
  }, []);

  async function updateUserRole(id: string, role: UserProfile["role"]) {
    const previous = users;
    setError(null);
    setUsers((prev) => prev?.map((u) => (u.id === id ? { ...u, role } : u)) ?? prev);
    const res = await fetch("/api/settings/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, role }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setError(body.error ?? "Failed to change the role");
      setUsers(previous);
    }
  }

  return (
    <main className="p-10 font-sans max-w-3xl w-full mx-auto flex flex-col gap-10">
      <h1 className="text-2xl font-semibold">Super admin settings</h1>

      <section>
        <h2 className="text-lg font-semibold mb-1">Users & roles</h2>
        <p className="text-xs text-zinc-500 mb-3">
          Admins see everything. Sales see the weekly business line view and Market study without Settlements.
        </p>
        {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
        {!users ? (
          !error && <p className="text-sm">Loading…</p>
        ) : (
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="text-left border-b">
                <th className="py-1">Email</th>
                <th className="py-1">Role</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b">
                  <td className="py-1">{u.email}</td>
                  <td className="py-1">
                    <select
                      aria-label={`Role for ${u.email}`}
                      className="border rounded px-1 py-0.5"
                      value={u.role}
                      onChange={(e) => updateUserRole(u.id, e.target.value as UserProfile["role"])}
                    >
                      <option value="admin">admin</option>
                      <option value="sales">sales</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-1">Fortnox connection</h2>
        <p className="text-xs text-zinc-500 mb-3">
          Only needed for the first setup, or if syncing stops working because the connection has expired.
        </p>
        {/* A plain link: this leaves the app for Fortnox's sign-in page. */}
        <a className="inline-block rounded border px-3 py-1.5 text-sm" href="/api/fortnox/connect">
          Connect to Fortnox
        </a>
      </section>
    </main>
  );
}
