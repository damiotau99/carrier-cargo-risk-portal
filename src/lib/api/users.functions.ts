import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { bindings } from "../bindings.server";
import {
  createPortalSession,
  getPortalSessionUser,
  hashPortalPassword,
  portalDb,
  requirePortalActor,
  signOutPortalUser,
  verifyPortalPassword,
} from "../auth.server";
import type { PortalRole, PortalUser } from "../auth.server";

type StoredUser = PortalUser & { password_hash: string | null };

export const registerPortalUser = createServerFn({ method: "POST" })
  .validator(z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(254),
    password: z.string().min(10).max(128),
    bootstrapSecret: z.string().max(256).optional(),
  }))
  .handler(async ({ data }) => {
    const DB = portalDb();
    const email = data.email.toLowerCase();
    const existing = await DB.prepare(
      "SELECT id, email, display_name, role, status, email_verified, created_at, last_seen_at, password_hash FROM portal_users WHERE email = ?",
    ).bind(email).first<StoredUser>();
    const adminEmail = bindings().PORTAL_ADMIN_EMAIL?.trim().toLowerCase();
    const bootstrapSecret = bindings().PORTAL_ADMIN_BOOTSTRAP_SECRET;
    const isBootstrapAdmin = Boolean(adminEmail && email === adminEmail);
    if (isBootstrapAdmin) {
      if (!bootstrapSecret) throw new Error("Первоначальная настройка Admin ещё не защищена. Admin должен добавить секрет PORTAL_ADMIN_BOOTSTRAP_SECRET в настройках preview.");
      const providedHash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data.bootstrapSecret || ""));
      const expectedHash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(bootstrapSecret));
      const provided = new Uint8Array(providedHash);
      const expected = new Uint8Array(expectedHash);
      let difference = 0;
      for (let index = 0; index < expected.length; index++) difference |= expected[index] ^ provided[index];
      if (difference !== 0) throw new Error("Неверный одноразовый код первого Admin.");
    }
    const hash = await hashPortalPassword(data.password);
    let id: string;

    if (existing) {
      // Permit the configured initial Admin to claim the old passwordless preview record.
      if (!(isBootstrapAdmin && !existing.password_hash)) {
        throw new Error("Аккаунт с этим email уже существует. Войдите с паролем или обратитесь к Admin.");
      }
      id = existing.id;
      await DB.batch([
        DB.prepare("UPDATE portal_users SET display_name = ?, password_hash = ?, role = 'Admin', status = 'active', updated_at = datetime('now') WHERE id = ?")
          .bind(data.name.trim(), hash, id),
        DB.prepare("INSERT INTO portal_user_events (user_id, event_type, details) VALUES (?, ?, ?)")
          .bind(id, "Начальная настройка Admin", "Первый администратор задан через PORTAL_ADMIN_EMAIL"),
      ]);
    } else {
      id = crypto.randomUUID();
      const role: PortalRole | null = isBootstrapAdmin ? "Admin" : null;
      await DB.batch([
        DB.prepare("INSERT INTO portal_users (id, email, display_name, password_hash, role, status) VALUES (?, ?, ?, ?, ?, ?)")
          .bind(id, email, data.name.trim(), hash, role, role ? "active" : "pending"),
        DB.prepare("INSERT INTO portal_user_events (user_id, event_type, details) VALUES (?, ?, ?)")
          .bind(id, "Создан аккаунт по email", role ? "Первый Admin" : "Ожидает назначения роли Admin"),
      ]);
    }
    await createPortalSession(id);
    const user = await DB.prepare(
      "SELECT id, email, display_name, role, status, email_verified, created_at, last_seen_at FROM portal_users WHERE id = ?",
    ).bind(id).first<PortalUser>();
    if (!user) throw new Error("Не удалось сохранить аккаунт.");
    return { user };
  });

export const loginPortalUser = createServerFn({ method: "POST" })
  .validator(z.object({ email: z.string().trim().email().max(254), password: z.string().min(1).max(128) }))
  .handler(async ({ data }) => {
    const DB = portalDb();
    const user = await DB.prepare(
      "SELECT id, email, display_name, role, status, email_verified, created_at, last_seen_at, password_hash FROM portal_users WHERE email = ?",
    ).bind(data.email.toLowerCase()).first<StoredUser>();
    const valid = await verifyPortalPassword(data.password, user?.password_hash || null);
    if (!user || !valid || user.status === "suspended") throw new Error("Неверный email или пароль.");
    await createPortalSession(user.id);
    await DB.prepare("UPDATE portal_users SET last_seen_at = datetime('now') WHERE id = ?").bind(user.id).run();
    const { password_hash: _passwordHash, ...safeUser } = user;
    return { user: safeUser };
  });

export const logoutPortalUser = createServerFn({ method: "POST" })
  .handler(async () => {
    await signOutPortalUser();
    return { ok: true };
  });

export const getPortalUser = createServerFn({ method: "GET" })
  .handler(async () => {
    const DB = portalDb();
    const user = await getPortalSessionUser();
    if (user) await DB.prepare("UPDATE portal_users SET last_seen_at = datetime('now') WHERE id = ?").bind(user.id).run();
    return { user };
  });

export const listPortalUsers = createServerFn({ method: "GET" })
  .validator(z.object({ actorRole: z.literal("Admin") }))
  .handler(async ({ data }) => {
    await requirePortalActor(data.actorRole, ["Admin"]);
    const DB = portalDb();
    const users = await DB.prepare(
      "SELECT id, email, display_name, role, status, email_verified, created_at, last_seen_at FROM portal_users ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC",
    ).all<PortalUser>();
    return { users: users.results };
  });

export const assignPortalUserRole = createServerFn({ method: "POST" })
  .validator(z.object({ actorRole: z.literal("Admin"), userId: z.string().uuid(), role: z.enum(["Spediteur", "Approver", "Admin"]) }))
  .handler(async ({ data }) => {
    await requirePortalActor(data.actorRole, ["Admin"]);
    const DB = portalDb();
    const user = await DB.prepare("SELECT id FROM portal_users WHERE id = ?").bind(data.userId).first<{ id: string }>();
    if (!user) throw new Error("Пользователь не найден.");
    await DB.batch([
      DB.prepare("UPDATE portal_users SET role = ?, status = 'active', updated_at = datetime('now') WHERE id = ?").bind(data.role, data.userId),
      DB.prepare("INSERT INTO portal_user_events (user_id, event_type, details) VALUES (?, ?, ?)").bind(data.userId, "Администратор назначил роль", data.role),
    ]);
    const updated = await DB.prepare(
      "SELECT id, email, display_name, role, status, email_verified, created_at, last_seen_at FROM portal_users WHERE id = ?",
    ).bind(data.userId).first<PortalUser>();
    return { user: updated };
  });

export const removePortalUser = createServerFn({ method: "POST" })
  .validator(z.object({ actorRole: z.literal("Admin"), userId: z.string().uuid() }))
  .handler(async ({ data }) => {
    const actor = await requirePortalActor(data.actorRole, ["Admin"]);
    if (actor.id === data.userId) throw new Error("Нельзя удалить собственную учётную запись.");

    const DB = portalDb();
    const target = await DB.prepare(
      "SELECT id, role, status FROM portal_users WHERE id = ?",
    ).bind(data.userId).first<{ id: string; role: PortalRole | null; status: PortalUser["status"] }>();
    if (!target) throw new Error("Пользователь не найден.");

    if (target.role === "Admin" && target.status === "active") {
      const activeAdmins = await DB.prepare(
        "SELECT COUNT(*) AS count FROM portal_users WHERE role = 'Admin' AND status = 'active'",
      ).first<{ count: number }>();
      if ((activeAdmins?.count ?? 0) <= 1) {
        throw new Error("Нельзя удалить последнего активного Admin.");
      }
    }

    await DB.batch([
      DB.prepare("INSERT INTO portal_user_events (user_id, actor_id, event_type, details) VALUES (?, ?, ?, ?)")
        .bind(data.userId, actor.id, "Удалён участник", "Аккаунт удалён администратором; связанные заявки и журнал сохранены."),
      DB.prepare("DELETE FROM portal_sessions WHERE user_id = ?").bind(data.userId),
      DB.prepare("DELETE FROM portal_users WHERE id = ?").bind(data.userId),
    ]);
    return { ok: true, userId: data.userId };
  });
