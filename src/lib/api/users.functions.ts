import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { bindings } from "../bindings.server";

type PortalRole = "Spediteur" | "Approver" | "Admin";
type PortalUser = {
  id: string;
  email: string;
  display_name: string;
  role: PortalRole | null;
  status: "pending" | "active" | "suspended";
  email_verified: number;
  created_at: string;
  last_seen_at: string;
};

function demoDb() {
  const { DB, APP_ENV, HF_ENV, LOCAL_DEMO_WRITES } = bindings();
  if (!DB || APP_ENV !== "demo" || HF_ENV !== "dev" || LOCAL_DEMO_WRITES !== "true") {
    throw new Error("Пользователи доступны только в изолированной демонстрационной среде.");
  }
  return DB;
}

// This is intentionally a preview-only demo registry. Role assignment is a
// visual workflow until an identity provider such as Microsoft Entra is wired.
export const registerPortalUser = createServerFn({ method: "POST" })
  .validator(z.object({ name: z.string().trim().min(2).max(100), email: z.string().trim().email().max(254) }))
  .handler(async ({ data }) => {
    const DB = demoDb();
    const email = data.email.toLowerCase();
    const existing = await DB.prepare("SELECT id, email, display_name, role, status, email_verified, created_at, last_seen_at FROM portal_users WHERE email = ?")
      .bind(email).first<PortalUser>();
    if (existing) {
      await DB.prepare("UPDATE portal_users SET last_seen_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").bind(existing.id).run();
      return { user: existing, alreadyRegistered: true };
    }
    const id = crypto.randomUUID();
    await DB.batch([
      DB.prepare("INSERT INTO portal_users (id, email, display_name) VALUES (?, ?, ?)").bind(id, email, data.name.trim()),
      DB.prepare("INSERT INTO portal_user_events (user_id, event_type, details) VALUES (?, ?, ?)").bind(id, "Пользователь запросил доступ", "Ожидает назначения роли администратором демо-портала"),
    ]);
    const user = await DB.prepare("SELECT id, email, display_name, role, status, email_verified, created_at, last_seen_at FROM portal_users WHERE id = ?").bind(id).first<PortalUser>();
    if (!user) throw new Error("Не удалось сохранить запрос доступа.");
    return { user, alreadyRegistered: false };
  });

export const getPortalUser = createServerFn({ method: "GET" })
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data }) => {
    const DB = demoDb();
    const user = await DB.prepare("SELECT id, email, display_name, role, status, email_verified, created_at, last_seen_at FROM portal_users WHERE id = ?")
      .bind(data.id).first<PortalUser>();
    if (user) await DB.prepare("UPDATE portal_users SET last_seen_at = datetime('now') WHERE id = ?").bind(user.id).run();
    return { user };
  });

export const listPortalUsers = createServerFn({ method: "GET" })
  .validator(z.object({ actorRole: z.literal("Admin") }))
  .handler(async ({ data }) => {
    if (data.actorRole !== "Admin") throw new Error("Список пользователей доступен Admin.");
    const DB = demoDb();
    const users = await DB.prepare("SELECT id, email, display_name, role, status, email_verified, created_at, last_seen_at FROM portal_users ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC")
      .all<PortalUser>();
    return { users: users.results };
  });

export const assignPortalUserRole = createServerFn({ method: "POST" })
  .validator(z.object({ actorRole: z.literal("Admin"), userId: z.string().uuid(), role: z.enum(["Spediteur", "Approver", "Admin"]) }))
  .handler(async ({ data }) => {
    if (data.actorRole !== "Admin") throw new Error("Назначать роли может только Admin.");
    const DB = demoDb();
    const user = await DB.prepare("SELECT id FROM portal_users WHERE id = ?").bind(data.userId).first<{ id: string }>();
    if (!user) throw new Error("Пользователь не найден.");
    await DB.batch([
      DB.prepare("UPDATE portal_users SET role = ?, status = 'active', updated_at = datetime('now') WHERE id = ?").bind(data.role, data.userId),
      DB.prepare("INSERT INTO portal_user_events (user_id, event_type, details) VALUES (?, ?, ?)").bind(data.userId, "Администратор назначил роль", data.role),
    ]);
    const updated = await DB.prepare("SELECT id, email, display_name, role, status, email_verified, created_at, last_seen_at FROM portal_users WHERE id = ?").bind(data.userId).first<PortalUser>();
    return { user: updated };
  });
