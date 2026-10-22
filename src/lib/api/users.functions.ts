import { createServerFn } from "@tanstack/react-start";
import { deleteCookie, getCookie, setCookie } from "@tanstack/react-start/server";
import { z } from "zod";

import { bindings } from "../bindings.server";

export type PortalRole = "Spediteur" | "Approver" | "Admin";
export type PortalUser = {
  id: string;
  email: string;
  display_name: string;
  role: PortalRole | null;
  status: "pending" | "active" | "suspended";
  email_verified: number;
  created_at: string;
  last_seen_at: string;
};

type StoredUser = PortalUser & { password_hash: string | null };
const SESSION_COOKIE = "__Host-carrier-portal";
const SESSION_SECONDS = 14 * 24 * 60 * 60;
const PASSWORD_ITERATIONS = 210_000;
const encoder = new TextEncoder();

function demoDb() {
  const { DB, APP_ENV, HF_ENV, LOCAL_DEMO_WRITES } = bindings();
  if (!DB || APP_ENV !== "demo" || HF_ENV !== "dev" || LOCAL_DEMO_WRITES !== "true") {
    throw new Error("Регистрация включена только в изолированной демонстрационной среде.");
  }
  return DB;
}

function encodeBase64(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function decodeBase64(value: string) {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}

async function digest(value: string) {
  const result = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return encodeBase64(new Uint8Array(result));
}

async function passwordHash(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: PASSWORD_ITERATIONS, hash: "SHA-256" },
    key,
    256,
  );
  return `pbkdf2$${PASSWORD_ITERATIONS}$${encodeBase64(salt)}$${encodeBase64(new Uint8Array(bits))}`;
}

async function verifyPassword(password: string, stored: string | null) {
  if (!stored) return false;
  const [algorithm, iterationText, saltText, expectedText] = stored.split("$");
  const iterations = Number(iterationText);
  if (algorithm !== "pbkdf2" || !Number.isSafeInteger(iterations) || iterations < 100_000 || iterations > 1_000_000 || !saltText || !expectedText) return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: decodeBase64(saltText), iterations, hash: "SHA-256" },
    key,
    256,
  );
  const actual = new Uint8Array(bits);
  const expected = decodeBase64(expectedText);
  if (actual.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < actual.length; index++) difference |= actual[index] ^ expected[index];
  return difference === 0;
}

async function issueSession(DB: ReturnType<typeof demoDb>, userId: string) {
  const token = encodeBase64(crypto.getRandomValues(new Uint8Array(32))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  const tokenHash = await digest(token);
  await DB.prepare("INSERT INTO portal_sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', '+14 days'))")
    .bind(tokenHash, userId).run();
  setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_SECONDS,
  });
}

async function sessionUser(DB: ReturnType<typeof demoDb>) {
  const token = getCookie(SESSION_COOKIE);
  if (!token) return null;
  const tokenHash = await digest(token);
  const user = await DB.prepare(
    "SELECT u.id, u.email, u.display_name, u.role, u.status, u.email_verified, u.created_at, u.last_seen_at FROM portal_sessions s JOIN portal_users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > datetime('now')",
  ).bind(tokenHash).first<PortalUser>();
  if (user?.status === "suspended") return null;
  return user;
}

/** Require the role recorded in D1; client-provided role labels are never authority. */
export async function requirePortalActor(actorRole: string, allowedRoles: PortalRole[] = ["Spediteur", "Approver", "Admin"]) {
  const DB = demoDb();
  const user = await sessionUser(DB);
  if (!user) throw new Error("Войдите в портал, чтобы продолжить.");
  if (user.status !== "active" || !user.role) throw new Error("Дождитесь назначения роли администратором.");
  if (actorRole !== user.role || !allowedRoles.includes(user.role)) throw new Error("Недостаточно прав для этого действия.");
  return user;
}

export async function getPortalSessionUser() {\n  return sessionUser(demoDb());\n}\n\nexport const registerPortalUser = createServerFn({ method: "POST" })
  .validator(z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(254),
    password: z.string().min(10).max(128),
  }))
  .handler(async ({ data }) => {
    const DB = demoDb();
    const email = data.email.toLowerCase();
    const existing = await DB.prepare(
      "SELECT id, email, display_name, role, status, email_verified, created_at, last_seen_at, password_hash FROM portal_users WHERE email = ?",
    ).bind(email).first<StoredUser>();
    const adminEmail = bindings().PORTAL_ADMIN_EMAIL?.trim().toLowerCase();
    const isBootstrapAdmin = Boolean(adminEmail && email === adminEmail);
    const hash = await passwordHash(data.password);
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
    await issueSession(DB, id);
    const user = await DB.prepare(
      "SELECT id, email, display_name, role, status, email_verified, created_at, last_seen_at FROM portal_users WHERE id = ?",
    ).bind(id).first<PortalUser>();
    if (!user) throw new Error("Не удалось сохранить аккаунт.");
    return { user };
  });

export const loginPortalUser = createServerFn({ method: "POST" })
  .validator(z.object({ email: z.string().trim().email().max(254), password: z.string().min(1).max(128) }))
  .handler(async ({ data }) => {
    const DB = demoDb();
    const user = await DB.prepare(
      "SELECT id, email, display_name, role, status, email_verified, created_at, last_seen_at, password_hash FROM portal_users WHERE email = ?",
    ).bind(data.email.toLowerCase()).first<StoredUser>();
    const valid = await verifyPassword(data.password, user?.password_hash || null);
    if (!user || !valid || user.status === "suspended") throw new Error("Неверный email или пароль.");
    await issueSession(DB, user.id);
    await DB.prepare("UPDATE portal_users SET last_seen_at = datetime('now') WHERE id = ?").bind(user.id).run();
    const { password_hash: _passwordHash, ...safeUser } = user;
    return { user: safeUser };
  });

export const logoutPortalUser = createServerFn({ method: "POST" })
  .handler(async () => {
    const DB = demoDb();
    const token = getCookie(SESSION_COOKIE);
    if (token) await DB.prepare("DELETE FROM portal_sessions WHERE token_hash = ?").bind(await digest(token)).run();
    deleteCookie(SESSION_COOKIE, { path: "/", secure: true, sameSite: "lax" });
    return { ok: true };
  });

export const getPortalUser = createServerFn({ method: "GET" })
  .handler(async () => {
    const DB = demoDb();
    const user = await sessionUser(DB);
    if (user) await DB.prepare("UPDATE portal_users SET last_seen_at = datetime('now') WHERE id = ?").bind(user.id).run();
    return { user };
  });

export const listPortalUsers = createServerFn({ method: "GET" })
  .validator(z.object({ actorRole: z.literal("Admin") }))
  .handler(async ({ data }) => {
    await requirePortalActor(data.actorRole, ["Admin"]);
    const DB = demoDb();
    const users = await DB.prepare(
      "SELECT id, email, display_name, role, status, email_verified, created_at, last_seen_at FROM portal_users ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC",
    ).all<PortalUser>();
    return { users: users.results };
  });

export const assignPortalUserRole = createServerFn({ method: "POST" })
  .validator(z.object({ actorRole: z.literal("Admin"), userId: z.string().uuid(), role: z.enum(["Spediteur", "Approver", "Admin"]) }))
  .handler(async ({ data }) => {
    await requirePortalActor(data.actorRole, ["Admin"]);
    const DB = demoDb();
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
