import { deleteCookie, getCookie, setCookie } from "@tanstack/react-start/server";
import { bindings } from "./bindings.server";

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

const SESSION_COOKIE = "__Host-carrier-portal";
const SESSION_SECONDS = 14 * 24 * 60 * 60;
const PASSWORD_ITERATIONS = 100_000;
const encoder = new TextEncoder();

export function portalDb() {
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

export async function hashPortalPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: PASSWORD_ITERATIONS, hash: "SHA-256" },
    key,
    256,
  );
  return `pbkdf2$${PASSWORD_ITERATIONS}$${encodeBase64(salt)}$${encodeBase64(new Uint8Array(bits))}`;
}

export async function verifyPortalPassword(password: string, stored: string | null) {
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

export async function createPortalSession(userId: string) {
  const DB = portalDb();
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

async function sessionUser(DB: ReturnType<typeof portalDb>) {
  const token = getCookie(SESSION_COOKIE);
  if (!token) return null;
  const tokenHash = await digest(token);
  const user = await DB.prepare(
    "SELECT u.id, u.email, u.display_name, u.role, u.status, u.email_verified, u.created_at, u.last_seen_at FROM portal_sessions s JOIN portal_users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > datetime('now')",
  ).bind(tokenHash).first<PortalUser>();
  if (user?.status === "suspended") return null;
  // Keep the configured bootstrap administrator's privileges stable across preview sessions.
  const adminEmail = bindings().PORTAL_ADMIN_EMAIL?.trim().toLowerCase();
  if (user && adminEmail && user.email.toLowerCase() === adminEmail && user.role !== "Admin") {
    await DB.batch([
      DB.prepare("UPDATE portal_users SET role = 'Admin', status = 'active', updated_at = datetime('now') WHERE id = ?").bind(user.id),
      DB.prepare("INSERT INTO portal_user_events (user_id, event_type, details) VALUES (?, ?, ?)")
        .bind(user.id, "Восстановлена роль первоначального Admin", "Роль восстановлена по PORTAL_ADMIN_EMAIL при проверке сессии"),
    ]);
    user.role = "Admin";
    user.status = "active";
  }
  return user;
}

/** Verify the caller's D1 role before any privileged server action. */
export async function getPortalSessionUser() {
  return sessionUser(portalDb());
}

export async function signOutPortalUser() {
  const DB = portalDb();
  const token = getCookie(SESSION_COOKIE);
  if (token) await DB.prepare("DELETE FROM portal_sessions WHERE token_hash = ?").bind(await digest(token)).run();
  deleteCookie(SESSION_COOKIE, { path: "/", secure: true, sameSite: "lax" });
}

export async function requirePortalActor(actorRole: string, allowedRoles: PortalRole[] = ["Spediteur", "Approver", "Admin"]) {
  const user = await getPortalSessionUser();
  if (!user) throw new Error("Войдите в портал, чтобы продолжить.");
  if (user.status !== "active" || !user.role) throw new Error("Дождитесь назначения роли администратором.");
  if (actorRole !== user.role || !allowedRoles.includes(user.role)) throw new Error("Недостаточно прав для этого действия.");
  return user;
}


