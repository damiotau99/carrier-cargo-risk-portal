import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { D1Database } from "@cloudflare/workers-types";

import { bindings } from "../bindings.server";
import { getPortalSessionUser, requirePortalActor } from "../auth.server";

type DocumentMeta = { id: string; name: string; contentType: string; size: number; category?: "license" | "insurance_payment" | "caf" };
type DemoActor = "Spediteur" | "Approver" | "Admin";
type VatCheck = { status: "valid" | "invalid" | "unavailable"; countryCode: string; vatNumber: string; checkedAt: string; requestDate?: string; requestIdentifier?: string; name?: string; address?: string; message?: string };
type KrsCheck = { status: "found" | "not_found" | "unavailable"; krs: string; checkedAt: string; name?: string; nip?: string; regon?: string; legalForm?: string; message: string; sourceUrl: string };
type RequestValue = string | number | boolean | string[] | DocumentMeta[] | VatCheck | KrsCheck | undefined;
type RequestData = { id: string; status?: string; approverNote?: string; [key: string]: RequestValue };
type AuditEntry = { id: number; request_id: string; event_type: string; actor_role: string; details: string; created_at: string };
const demoSeed: RequestData[] = [
  { id: "DEMO-CR-001", company: "Fiktiv Rhein Cargo GmbH", country: "Германия", goods: "Медная стружка", value: 42000, currency: "EUR", risk: 24, cargoRisk: 63, status: "На согласовании", date: "2026-10-18", email: "dispatch@example.invalid", vat: "DE000000001", vehicle: "DEMO-RC-001 / DEMO-RC-002", origin: "Лейпциг, Германия", destination: "Прага, Чехия", transportCountry: "Германия", transport: "Автомобильный", remarks: "Только вымышленные данные", attachments: ["demo-insurance-policy.pdf"], abonaStatus: "Есть в ABONA", carrierCategory: "A1 — постоянный партнёр", lafStatus: "Документ действителен", liefNr: "DEMO-1001", description: "Демо-партия медной стружки в паллетной упаковке", createdByRole: "Spediteur", approverNote: "", riskReasons: ["Ликвидность груза по внутреннему демо-каталогу", "Стоимость и ручной статус ABONA учтены в оценке"] },
  { id: "DEMO-CR-002", company: "Fiktiv Baltic Transport OÜ", country: "Эстония", goods: "Упакованные продукты", value: 18600, currency: "EUR", risk: 42, cargoRisk: 28, status: "Недостающие сведения", date: "2026-10-17", email: "ops@example.invalid", vat: "EE000000002", vehicle: "DEMO-BT-003", origin: "Таллин, Эстония", destination: "Рига, Латвия", transportCountry: "Эстония", transport: "Автомобильный", remarks: "Нужна копия страхового документа", attachments: [], abonaStatus: "Ещё не проверено", carrierCategory: "B2 — средний стабильный перевозчик", lafStatus: "Не предоставлен", liefNr: "DEMO-1002", description: "Фиктивный груз упакованных продуктов", createdByRole: "Spediteur", approverNote: "Добавьте страховой документ и подтвердите номера транспорта.", riskReasons: ["Статус ABONA не подтверждён вручную", "Запрошен дополнительный документ"] }
];

function demoWritesEnabled() {
  const { DB, APP_ENV, HF_ENV, LOCAL_DEMO_WRITES } = bindings();
  return Boolean(DB && APP_ENV === "demo" && HF_ENV === "dev" && LOCAL_DEMO_WRITES === "true");
}
function requireDemoWrites() {
  const { DB } = bindings();
  if (!demoWritesEnabled() || !DB) throw new Error("Изменения доступны только в локальном демонстрационном режиме с D1.");
  return DB;
}

export const listRequests = createServerFn({ method: "GET" }).handler(async () => {
  const { DB } = bindings();
  if (!demoWritesEnabled() || !DB) { const events: AuditEntry[] = []; return { requests: demoSeed, events, canWrite: false }; }
  const actor = await getPortalSessionUser();
  if (!actor || actor.status !== "active" || !actor.role) return { requests: [], events: [], canWrite: true };
  const rows = await DB.prepare("SELECT data_json FROM cargo_requests ORDER BY updated_at DESC").all<{ data_json: string }>();
  if (!rows.results.length) {
    const statements = demoSeed.map((row) => DB.prepare("INSERT OR IGNORE INTO cargo_requests (id, data_json) VALUES (?, ?)").bind(row.id, JSON.stringify(row)));
    await DB.batch(statements);
  }
  const saved = await DB.prepare("SELECT data_json FROM cargo_requests ORDER BY updated_at DESC").all<{ data_json: string }>();
  const events = await DB.prepare("SELECT id, request_id, event_type, actor_role, details, created_at FROM request_events ORDER BY id DESC LIMIT 200").all<AuditEntry>();
  return { requests: saved.results.map((row) => JSON.parse(row.data_json) as RequestData), events: events.results, canWrite: true };
});

const viesMemberStates = new Set(["AT","BE","BG","CY","CZ","DE","DK","EE","EL","ES","FI","FR","HR","HU","IE","IT","LT","LU","LV","MT","NL","PL","PT","RO","SE","SI","SK","XI"]);
export const checkVatWithVies = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1), actorRole: z.enum(["Spediteur", "Approver", "Admin"]) }))
  .handler(async ({ data }) => {
    const DB = requireDemoWrites();
    await requirePortalActor(data.actorRole);
    const found = await DB.prepare("SELECT data_json FROM cargo_requests WHERE id = ?").bind(data.id).first<{ data_json: string }>();
    if (!found) throw new Error("Заявка не найдена.");
    const request = JSON.parse(found.data_json) as RequestData;
    const normalized = String(request.vat || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const enteredCode = normalized.slice(0, 2);
    const countryCode = enteredCode === "GR" ? "EL" : enteredCode;
    const vatNumber = normalized.slice(2);
    const checkedAt = new Date().toISOString();
    let check: VatCheck;
    if (!viesMemberStates.has(countryCode) || !vatNumber) {
      check = { status: "unavailable", countryCode, vatNumber, checkedAt, message: "Введите номер с кодом страны ЕС (например, PL1234567890). Проверка не отправлялась." };
    } else {
      try {
        const response = await fetch("https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number", {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ countryCode, vatNumber }),
          signal: AbortSignal.timeout(12000),
        });
        const payload = await response.json() as { valid?: unknown; requestDate?: unknown; requestIdentifier?: unknown; name?: unknown; address?: unknown; errorWrappers?: Array<{ error?: string; message?: string }> } | null;
        if (!response.ok || !payload || typeof payload.valid !== "boolean") {
          const detail = payload?.errorWrappers?.map(item => item.message || item.error).filter(Boolean).join("; ");
          check = { status: "unavailable", countryCode, vatNumber, checkedAt, message: detail || "VIES сейчас не вернул результат. Повторите проверку позже." };
        } else {
          check = {
            status: payload.valid ? "valid" : "invalid",
            countryCode,
            vatNumber,
            checkedAt,
            requestDate: typeof payload.requestDate === "string" ? payload.requestDate : undefined,
            requestIdentifier: typeof payload.requestIdentifier === "string" ? payload.requestIdentifier : undefined,
            name: typeof payload.name === "string" && payload.name !== "---" ? payload.name : undefined,
            address: typeof payload.address === "string" && payload.address !== "---" ? payload.address : undefined,
            message: payload.valid ? "Номер действителен по ответу VIES." : "VIES вернул, что номер не зарегистрирован.",
          };
        }
      } catch {
        check = { status: "unavailable", countryCode, vatNumber, checkedAt, message: "Не удалось связаться с VIES. Это не означает, что номер недействителен." };
      }
    }
    const updated = { ...request, viesCheck: check };
    const details = JSON.stringify({ countryCode, vatNumber, status: check.status, checkedAt: check.checkedAt, requestIdentifier: check.requestIdentifier, message: check.message });
    await DB.batch([
      DB.prepare("UPDATE cargo_requests SET data_json = ?, updated_at = datetime('now') WHERE id = ?").bind(JSON.stringify(updated), data.id),
      DB.prepare("INSERT INTO request_events (request_id, event_type, actor_role, details) VALUES (?, ?, ?, ?)").bind(data.id, "Проверка VAT через VIES", data.actorRole, details),
    ]);
    const event = await DB.prepare("SELECT id, request_id, event_type, actor_role, details, created_at FROM request_events WHERE request_id = ? ORDER BY id DESC LIMIT 1").bind(data.id).first<AuditEntry>();
    return { request: updated, event };
  });

export const checkPolishKrs = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1), actorRole: z.enum(["Spediteur", "Approver", "Admin"]) }))
  .handler(async ({ data }) => {
    const DB = requireDemoWrites();
    await requirePortalActor(data.actorRole);
    const found = await DB.prepare("SELECT data_json FROM cargo_requests WHERE id = ?").bind(data.id).first<{ data_json: string }>();
    if (!found) throw new Error("Заявка не найдена.");
    const request = JSON.parse(found.data_json) as RequestData;
    if (!String(request.country || "").toLowerCase().includes("польш")) throw new Error("Открытый поиск KRS предназначен для компаний, зарегистрированных в Польше.");

    const checkedAt = new Date().toISOString();
    const rawVat = String(request.vat || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const nip = rawVat.startsWith("PL") ? rawVat.slice(2) : rawVat;
    let krs = "";
    let whitelistUrl: string | undefined;
    let check: KrsCheck | undefined;

    try {
      if (!krs && /^\d{10}$/.test(nip)) {
        const date = checkedAt.slice(0, 10);
        whitelistUrl = `https://wl-api.mf.gov.pl/api/search/nip/${nip}?date=${date}`;
        const whitelistResponse = await fetch(whitelistUrl, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(12000) });
        if (whitelistResponse.ok) {
          const whitelistPayload = await whitelistResponse.json() as { result?: { subject?: { krs?: string | null; name?: string; nip?: string; regon?: string } } };
          const subject = whitelistPayload?.result?.subject;
          if (subject?.krs) krs = String(subject.krs).replace(/\D/g, "");
          else check = { status: "unavailable", krs: "", checkedAt, nip, name: subject?.name, regon: subject?.regon, message: "Официальный реестр VAT не вернул номер KRS для этого NIP. Это не отрицательный результат: компания может быть зарегистрирована в CEIDG или не иметь записи KRS. Проверьте вручную.", sourceUrl: whitelistUrl };
        } else {
          check = { status: "unavailable", krs: "", checkedAt, nip, message: `Реестр VAT временно вернул HTTP ${whitelistResponse.status}; KRS не проверен.`, sourceUrl: whitelistUrl };
        }
      }
      if (!krs && !check) check = { status: "unavailable", krs: "", checkedAt, nip: /^\d{10}$/.test(nip) ? nip : undefined, message: "Для автоматического поиска KRS нужен польский VAT/NIP из 10 цифр. Результат не отрицательный.", sourceUrl: "https://wl-api.mf.gov.pl/" };
      if (krs) {
        const sourceUrl = `https://api-krs.ms.gov.pl/api/krs/OdpisAktualny/${krs}?rejestr=P&format=json`;
        const response = await fetch(sourceUrl, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(12000) });
        if (response.status === 404) {
          check = { status: "not_found", krs, checkedAt, nip: /^\d{10}$/.test(nip) ? nip : undefined, message: "Официальный API KRS не нашёл запись по этому номеру. Проверьте KRS вручную.", sourceUrl };
        } else if (!response.ok) {
          check = { status: "unavailable", krs, checkedAt, message: `Официальный API KRS временно вернул HTTP ${response.status}. Это не отрицательный результат.`, sourceUrl };
        } else {
          const payload = await response.json() as { odpis?: { dane?: { dzial1?: { danePodmiotu?: Record<string, unknown> } } } };
          const entity = payload?.odpis?.dane?.dzial1?.danePodmiotu;
          if (!entity || typeof entity !== "object") check = { status: "unavailable", krs, checkedAt, message: "Ответ API KRS получен, но его структура не распознана. Результат нужно проверить вручную.", sourceUrl };
          else {
            const identifiers = (entity.identyfikatory && typeof entity.identyfikatory === "object" ? entity.identyfikatory : {}) as Record<string, unknown>;
            const textValue = (value: unknown) => typeof value === "string" || typeof value === "number" ? String(value) : undefined;
            check = { status: "found", krs, checkedAt, name: textValue(entity.nazwa), nip: textValue(identifiers.nip || identifiers.NIP), regon: textValue(identifiers.regon || identifiers.REGON), legalForm: textValue(entity.formaPrawna), message: "Запись найдена в официальном KRS. Это подтверждает наличие записи с указанным номером, но не само по себе действующий статус или полномочия перевозчика.", sourceUrl };
          }
        }
      }
    } catch {
      check = { status: "unavailable", krs, checkedAt, nip: /^\d{10}$/.test(nip) ? nip : undefined, message: "Не удалось связаться с официальным реестром VAT/KRS. Это не отрицательный результат.", sourceUrl: krs ? `https://api-krs.ms.gov.pl/api/krs/OdpisAktualny/${krs}?rejestr=P&format=json` : "https://wl-api.mf.gov.pl/" };
    }
    const finalCheck = check || { status: "unavailable" as const, krs, checkedAt, message: "Проверка завершилась без ответа. Проверьте вручную.", sourceUrl: "https://wl-api.mf.gov.pl/" };
    const updated = { ...request, ...(krs ? { krs } : {}), krsCheck: finalCheck };
    const details = JSON.stringify({ krs: finalCheck.krs, nip: finalCheck.nip, status: finalCheck.status, checkedAt, name: finalCheck.name, sourceUrl: finalCheck.sourceUrl, whitelistUrl, message: finalCheck.message });
    await DB.batch([
      DB.prepare("UPDATE cargo_requests SET data_json = ?, updated_at = datetime('now') WHERE id = ?").bind(JSON.stringify(updated), data.id),
      DB.prepare("INSERT INTO request_events (request_id, event_type, actor_role, details) VALUES (?, ?, ?, ?)").bind(data.id, "Автоматическая проверка польского KRS", data.actorRole, details),
    ]);
    const event = await DB.prepare("SELECT id, request_id, event_type, actor_role, details, created_at FROM request_events WHERE request_id = ? ORDER BY id DESC LIMIT 1").bind(data.id).first<AuditEntry>();
    return { request: updated, event };
  });


type TrustedCarrierDocumentMeta = { id: string; name: string; contentType: string; size: number; category: "license" | "insurance" | "payment" };
type TrustedCarrierProfile = { id: string; vat: string; company: string; country: string; address: string; email?: string; liefNr?: string; insurancePolicyNumber?: string; insuranceValidUntil?: string; insuranceCoverage?: string; licenseNumber?: string; licenseValidUntil?: string; documents?: TrustedCarrierDocumentMeta[]; updatedAt: string };
function normalizeCarrierVat(value: string, countryCode?: string) { const normalized = value.toUpperCase().replace(/[^A-Z0-9]/g, ""); const hasVatCountryPrefix = /^[A-Z]{2}/.test(normalized); return countryCode?.toUpperCase() === "PL" && !hasVatCountryPrefix ? `PL${normalized}` : normalized; }
async function ensureTrustedCarriersTable(DB: D1Database) {
  await DB.prepare(`CREATE TABLE IF NOT EXISTS trusted_carriers (
    vat_normalized TEXT PRIMARY KEY,
    data_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`).run();
  await DB.prepare(`CREATE TABLE IF NOT EXISTS trusted_carrier_document_chunks (
    document_id TEXT NOT NULL,
    vat_normalized TEXT NOT NULL,
    chunk_index INTEGER NOT NULL,
    chunk_data TEXT NOT NULL,
    PRIMARY KEY (document_id, chunk_index)
  )`).run();
  await DB.prepare(`CREATE INDEX IF NOT EXISTS trusted_carrier_document_chunks_vat_idx ON trusted_carrier_document_chunks(vat_normalized, document_id, chunk_index)`).run();
  await DB.prepare(`CREATE TABLE IF NOT EXISTS trusted_carrier_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    carrier_vat TEXT NOT NULL,
    event_type TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    details TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`).run();
}
export const listTrustedCarriers = createServerFn({ method: "GET" })
  .validator(z.object({ actorRole: z.literal("Admin") }))
  .handler(async ({ data }) => {
    const DB = requireDemoWrites();
    await requirePortalActor(data.actorRole, ["Admin"]);
    await ensureTrustedCarriersTable(DB);
    const rows = await DB.prepare("SELECT data_json FROM trusted_carriers ORDER BY updated_at DESC").all<{ data_json: string }>();
    return { carriers: rows.results.map(row => JSON.parse(row.data_json) as TrustedCarrierProfile) };
  });
export const findTrustedCarrierByVat = createServerFn({ method: "GET" })
  .validator(z.object({ vat: z.string().min(1).max(40), countryCode: z.string().length(2).optional(), actorRole: z.enum(["Spediteur", "Admin"]) }))
  .handler(async ({ data }) => {
    const DB = requireDemoWrites();
    await requirePortalActor(data.actorRole, ["Spediteur", "Admin"]);
    await ensureTrustedCarriersTable(DB);
    const normalized = normalizeCarrierVat(data.vat, data.countryCode);
    const row = await DB.prepare("SELECT data_json FROM trusted_carriers WHERE vat_normalized = ?").bind(normalized).first<{ data_json: string }>();
    return { carrier: row ? JSON.parse(row.data_json) as TrustedCarrierProfile : null };
  });
export const saveTrustedCarrier = createServerFn({ method: "POST" })
  .validator(z.object({
    actorRole: z.literal("Admin"),
    vat: z.string().trim().min(1).max(40),
    company: z.string().trim().min(2).max(200),
    country: z.string().trim().regex(/^[A-Za-z]{2}$/, "Укажите двухбуквенный код страны ISO, например PL."),
    address: z.string().trim().min(3).max(300),
    email: z.string().trim().max(200).optional().default(""),
    liefNr: z.string().trim().max(100).optional().default(""),
    insurancePolicyNumber: z.string().trim().max(100).optional().default(""),
    insuranceValidUntil: z.string().trim().max(20).optional().default(""),
    insuranceCoverage: z.string().trim().max(100).optional().default(""),
    licenseNumber: z.string().trim().max(100).optional().default(""),
    licenseValidUntil: z.string().trim().max(20).optional().default(""),
  }))
  .handler(async ({ data }) => {
    const DB = requireDemoWrites();
    await requirePortalActor(data.actorRole, ["Admin"]);
    await ensureTrustedCarriersTable(DB);
    const normalized = normalizeCarrierVat(data.vat, data.country);
    if (!normalized) throw new Error("Укажите корректный VAT/NIP.");
    const existing = await DB.prepare("SELECT data_json FROM trusted_carriers WHERE vat_normalized = ?").bind(normalized).first<{ data_json: string }>();
    const previous = existing ? JSON.parse(existing.data_json) as TrustedCarrierProfile : null;
    const carrier: TrustedCarrierProfile = {
      id: previous?.id || crypto.randomUUID(),
      vat: data.vat.trim().toUpperCase(),
      company: data.company.trim(),
      country: data.country.trim(),
      address: data.address.trim(),
      email: data.email || "",
      liefNr: data.liefNr || "",
      documents: previous?.documents || [],
      insurancePolicyNumber: data.insurancePolicyNumber || "",
      insuranceValidUntil: data.insuranceValidUntil || "",
      insuranceCoverage: data.insuranceCoverage || "",
      licenseNumber: data.licenseNumber || "",
      licenseValidUntil: data.licenseValidUntil || "",
      updatedAt: new Date().toISOString(),
    };
    await DB.batch([
      DB.prepare("INSERT INTO trusted_carriers (vat_normalized, data_json, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(vat_normalized) DO UPDATE SET data_json = excluded.data_json, updated_at = datetime('now')").bind(normalized, JSON.stringify(carrier)),
      DB.prepare("INSERT INTO trusted_carrier_events (carrier_vat, event_type, actor_role, details) VALUES (?, ?, ?, ?)").bind(carrier.vat, previous ? "Постоянный перевозчик обновлён" : "Постоянный перевозчик добавлен", data.actorRole, JSON.stringify({ company: carrier.company })),
    ]);
    return { carrier };
  });
export const deleteTrustedCarrier = createServerFn({ method: "POST" })
  .validator(z.object({ actorRole: z.literal("Admin"), vat: z.string().min(1).max(40), countryCode: z.string().length(2) }))
  .handler(async ({ data }) => {
    const DB = requireDemoWrites();
    await requirePortalActor(data.actorRole, ["Admin"]);
    await ensureTrustedCarriersTable(DB);
    const normalized = normalizeCarrierVat(data.vat, data.countryCode);
    const row = await DB.prepare("SELECT data_json FROM trusted_carriers WHERE vat_normalized = ?").bind(normalized).first<{ data_json: string }>();
    if (!row) return { deleted: false };
    const carrier = JSON.parse(row.data_json) as TrustedCarrierProfile;
    await DB.batch([
      DB.prepare("DELETE FROM trusted_carrier_document_chunks WHERE vat_normalized = ?").bind(normalized),
      DB.prepare("DELETE FROM trusted_carriers WHERE vat_normalized = ?").bind(normalized),
      DB.prepare("INSERT INTO trusted_carrier_events (carrier_vat, event_type, actor_role, details) VALUES (?, ?, ?, ?)").bind(carrier.vat, "Постоянный перевозчик удалён", data.actorRole, JSON.stringify({ company: carrier.company })),
    ]);
    return { deleted: true };
  });


export const uploadTrustedCarrierDocument = createServerFn({ method: "POST" })
  .validator(z.object({ actorRole: z.literal("Admin"), vat: z.string().min(1).max(40), countryCode: z.string().length(2), category: z.enum(["license", "insurance", "payment"]), name: z.string().min(1).max(255), base64: z.string().max(13_981_016) }))
  .handler(async ({ data }) => {
    const DB = requireDemoWrites();
    await requirePortalActor(data.actorRole, ["Admin"]);
    await ensureTrustedCarriersTable(DB);
    const normalized = normalizeCarrierVat(data.vat, data.countryCode);
    const found = await DB.prepare("SELECT data_json FROM trusted_carriers WHERE vat_normalized = ?").bind(normalized).first<{ data_json: string }>();
    if (!found) throw new Error("Сначала сохраните карточку постоянного перевозчика.");
    const carrier = JSON.parse(found.data_json) as TrustedCarrierProfile;
    const safeName = data.name.replace(/[\\/]/g, "_").replace(/[\\x00-\\x1f\\x7f]/g, "");
    const extension = safeName.split(".").pop()?.toLowerCase() || "";
    const contentType = documentTypes[extension];
    if (!contentType) throw new Error("Поддерживаются PDF, PNG, JPG, DOC и DOCX.");
    const bytes = decodeBase64(data.base64);
    if (!bytes.length || bytes.byteLength > maxDocumentBytes) throw new Error("Файл должен быть непустым и не больше 10 МБ.");
    const id = crypto.randomUUID();
    const document: TrustedCarrierDocumentMeta = { id, name: safeName, contentType, size: bytes.byteLength, category: data.category };
    const documents = [...(carrier.documents || []).filter(item => item.category !== data.category), document];
    const updated = { ...carrier, documents, updatedAt: new Date().toISOString() };
    const base64Data = encodeBase64(bytes);
    const chunkSize = 1_000_000;
    const replaced = (carrier.documents || []).filter(item => item.category === data.category);
    const statements = [
      ...replaced.flatMap(item => [
        DB.prepare("DELETE FROM trusted_carrier_document_chunks WHERE document_id = ? AND vat_normalized = ?").bind(item.id, normalized),
      ]),
      ...Array.from({ length: Math.ceil(base64Data.length / chunkSize) }, (_, index) =>
        DB.prepare("INSERT INTO trusted_carrier_document_chunks (document_id, vat_normalized, chunk_index, chunk_data) VALUES (?, ?, ?, ?)")
          .bind(id, normalized, index, base64Data.slice(index * chunkSize, (index + 1) * chunkSize))
      ),
      DB.prepare("UPDATE trusted_carriers SET data_json = ?, updated_at = datetime('now') WHERE vat_normalized = ?").bind(JSON.stringify(updated), normalized),
      DB.prepare("INSERT INTO trusted_carrier_events (carrier_vat, event_type, actor_role, details) VALUES (?, ?, ?, ?)").bind(carrier.vat, "Документ постоянного перевозчика добавлен", data.actorRole, JSON.stringify({ name: safeName, category: data.category, size: bytes.byteLength })),
    ];
    await DB.batch(statements);
    return { carrier: updated, document };
  });

export const downloadTrustedCarrierDocument = createServerFn({ method: "POST" })
  .validator(z.object({ actorRole: z.literal("Admin"), vat: z.string().min(1).max(40), countryCode: z.string().length(2), documentId: z.string().uuid() }))
  .handler(async ({ data }) => {
    const DB = requireDemoWrites();
    await requirePortalActor(data.actorRole, ["Admin"]);
    await ensureTrustedCarriersTable(DB);
    const normalized = normalizeCarrierVat(data.vat, data.countryCode);
    const found = await DB.prepare("SELECT data_json FROM trusted_carriers WHERE vat_normalized = ?").bind(normalized).first<{ data_json: string }>();
    if (!found) throw new Error("Перевозчик не найден.");
    const carrier = JSON.parse(found.data_json) as TrustedCarrierProfile;
    const document = (carrier.documents || []).find(item => item.id === data.documentId);
    if (!document) throw new Error("Документ не найден.");
    const chunks = await DB.prepare("SELECT chunk_data FROM trusted_carrier_document_chunks WHERE document_id = ? AND vat_normalized = ? ORDER BY chunk_index")
      .bind(document.id, normalized).all<{ chunk_data: string }>();
    const base64 = chunks.results.map(item => item.chunk_data).join("");
    if (!base64) throw new Error("Файл отсутствует в хранилище.");
    return { file: { name: document.name, contentType: document.contentType, base64 } };
  });

export const attachTrustedCarrierDocumentsToRequest = createServerFn({ method: "POST" })
  .validator(z.object({ requestId: z.string().min(1).max(100), actorRole: z.enum(["Spediteur", "Admin"]), vat: z.string().min(1).max(40), countryCode: z.string().length(2) }))
  .handler(async ({ data }) => {
    const DB = requireDemoWrites();
    await requirePortalActor(data.actorRole);
    await ensureTrustedCarriersTable(DB);
    await ensureDocumentChunkTable(DB);
    const normalized = normalizeCarrierVat(data.vat, data.countryCode);
    const [requestRow, carrierRow] = await Promise.all([
      DB.prepare("SELECT data_json FROM cargo_requests WHERE id = ?").bind(data.requestId).first<{ data_json: string }>(),
      DB.prepare("SELECT data_json FROM trusted_carriers WHERE vat_normalized = ?").bind(normalized).first<{ data_json: string }>(),
    ]);
    if (!requestRow) throw new Error("Заявка не найдена.");
    if (!carrierRow) return { request: JSON.parse(requestRow.data_json) as RequestData, attached: 0 };
    const request = JSON.parse(requestRow.data_json) as RequestData;
    const carrier = JSON.parse(carrierRow.data_json) as TrustedCarrierProfile;
    const currentDocuments = Array.isArray(request.documents) ? request.documents as unknown as DocumentMeta[] : [];
    const knownIds = new Set(currentDocuments.map(item => item.id));
    const newDocuments = (carrier.documents || []).filter(item => !knownIds.has(item.id));
    const statements: Array<ReturnType<D1Database["prepare"]>> = [];
    for (const document of newDocuments) {
      const chunks = await DB.prepare("SELECT chunk_index, chunk_data FROM trusted_carrier_document_chunks WHERE document_id = ? AND vat_normalized = ? ORDER BY chunk_index")
        .bind(document.id, normalized).all<{ chunk_index: number; chunk_data: string }>();
      if (!chunks.results.length) continue;
      const category = document.category === "license" ? "license" : "insurance_payment";
      currentDocuments.push({ id: document.id, name: document.name, contentType: document.contentType, size: document.size, category });
      statements.push(DB.prepare("INSERT INTO cargo_documents (id, request_id, original_name, content_type, size_bytes, base64_data) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(document.id, data.requestId, document.name, document.contentType, document.size, ""));
      for (const chunk of chunks.results) statements.push(DB.prepare("INSERT INTO cargo_document_chunks (document_id, request_id, chunk_index, chunk_data) VALUES (?, ?, ?, ?)")
        .bind(document.id, data.requestId, chunk.chunk_index, chunk.chunk_data));
    }
    const updated = { ...request, company: carrier.company, country: carrier.country, registeredAddress: carrier.address, email: carrier.email || request.email, liefNr: carrier.liefNr || request.liefNr, insurancePolicyNumber: carrier.insurancePolicyNumber || request.insurancePolicyNumber, insuranceValidUntil: carrier.insuranceValidUntil || request.insuranceValidUntil, insuranceCoverage: carrier.insuranceCoverage || request.insuranceCoverage, licenseNumber: carrier.licenseNumber || request.licenseNumber, licenseValidUntil: carrier.licenseValidUntil || request.licenseValidUntil, trustedCarrierVat: carrier.vat, documents: currentDocuments, attachments: [...new Set([...(Array.isArray(request.attachments) ? request.attachments as string[] : []), ...newDocuments.map(item => item.name)])] } as RequestData;
    statements.push(DB.prepare("UPDATE cargo_requests SET data_json = ?, updated_at = datetime('now') WHERE id = ?").bind(JSON.stringify(updated), data.requestId));
    if (newDocuments.length) statements.push(DB.prepare("INSERT INTO request_events (request_id, event_type, actor_role, details) VALUES (?, ?, ?, ?)").bind(data.requestId, "Документы постоянного перевозчика прикреплены", data.actorRole, JSON.stringify({ documents: newDocuments.map(item => item.name) })));
    await DB.batch(statements);
    return { request: updated, attached: newDocuments.length };
  });

export const saveRequest = createServerFn({ method: "POST" })
  .validator(z.object({ request: z.record(z.string(), z.unknown()), actorRole: z.enum(["Spediteur", "Approver", "Admin"]) }))
  .handler(async ({ data }) => {
    const DB = requireDemoWrites();
    await requirePortalActor(data.actorRole);
    if (data.actorRole !== "Spediteur" && data.actorRole !== "Admin") throw new Error("Заявку может создать или изменить только Spediteur или Admin.");
    const id = String(data.request.id || "");
    const existing = id ? await DB.prepare("SELECT data_json FROM cargo_requests WHERE id = ?").bind(id).first<{ data_json: string }>() : null;
    const previous = existing ? JSON.parse(existing.data_json) as RequestData : null;
    if (previous && ["Утверждено", "Отклонено"].includes(String(previous.status))) throw new Error("Решённую заявку нельзя редактировать.");
    const lafRequested = data.request.lafRequested === true;
    const processStatus = lafRequested ? "08.5 LAF for Manager approval!" : "01. For verification";
    const request = { ...data.request, documentAiReview: undefined, id: id || `DEMO-${crypto.randomUUID().slice(0, 8).toUpperCase()}`, status: previous?.status === "Недостающие сведения" ? "На согласовании" : previous?.status || "На согласовании", createdByRole: previous?.createdByRole || "Spediteur", createdByName: String(previous?.createdByName || data.request.createdByName || "Demo Spediteur"), createdByEmail: String(previous?.createdByEmail || data.request.createdByEmail || ""), approverNote: previous?.status === "Недостающие сведения" ? "" : previous?.approverNote || "", managerApproval: false, processStatus, lafRequested, documents: previous?.documents || [], date: previous?.date || new Date().toISOString() } as RequestData;
    const eventType = previous ? "Заявка изменена" : "Заявка создана и отправлена на согласование";
    await DB.batch([
      DB.prepare("INSERT INTO cargo_requests (id, data_json) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json, updated_at = datetime('now')").bind(request.id, JSON.stringify(request)),
      DB.prepare("INSERT INTO request_events (request_id, event_type, actor_role, details) VALUES (?, ?, ?, ?)").bind(request.id, eventType, data.actorRole, String(request.company || "Демо-заявка")),
    ]);
    return { request };
  });

export const updateRequestWorkflow = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1), action: z.enum(["request_info", "approve", "reject"]), actorRole: z.enum(["Spediteur", "Approver", "Admin"]), note: z.string().max(2000) }))
  .handler(async ({ data }) => {
    const DB = requireDemoWrites();
    await requirePortalActor(data.actorRole, ["Approver", "Admin"]);
    if (data.actorRole !== "Approver" && data.actorRole !== "Admin") throw new Error("Рассматривать, утверждать и отклонять заявки может Approver или Admin.");
    const found = await DB.prepare("SELECT data_json FROM cargo_requests WHERE id = ?").bind(data.id).first<{ data_json: string }>();
    if (!found) throw new Error("Заявка не найдена.");
    const request = JSON.parse(found.data_json) as RequestData;
    if (request.status !== "На согласовании") throw new Error("Решение доступно только по заявке на согласовании.");
    if (data.action === "approve" && request.lafRequested === true && request.managerApproval !== true) throw new Error("Для заявки с LAF перед решением Approver Admin / Manager должен подтвердить Manager Approval.");
    const status = data.action === "approve" ? "Утверждено" : data.action === "reject" ? "Отклонено" : "Недостающие сведения";
    const actorLabel = data.actorRole === "Admin" ? "Admin / Manager (Approver)" : "Approver";
    const eventType = data.action === "approve" ? `${actorLabel} утвердил заявку` : data.action === "reject" ? `${actorLabel} отклонил заявку` : `${actorLabel} запросил недостающие сведения`;
    const updated = { ...request, status, ...(data.action === "approve" ? { processStatus: "01.1 Approve - need added to ABONA" } : {}), approverNote: data.note, decisionByRole: "Approver", decisionAt: new Date().toISOString() };
    await DB.batch([
      DB.prepare("UPDATE cargo_requests SET data_json = ?, updated_at = datetime('now') WHERE id = ?").bind(JSON.stringify(updated), data.id),
      DB.prepare("INSERT INTO request_events (request_id, event_type, actor_role, details) VALUES (?, ?, ?, ?)").bind(data.id, eventType, data.actorRole, data.note),
    ]);
    const event = await DB.prepare("SELECT id, request_id, event_type, actor_role, details, created_at FROM request_events WHERE request_id = ? ORDER BY id DESC LIMIT 1").bind(data.id).first<AuditEntry>();
    return { request: updated, event };
  });

async function assertConfiguredProcessStatus(DB: D1Database, processStatus: string) {
  let allowed: string[] = [];
  try {
    const saved = await DB.prepare("SELECT published_json FROM portal_settings WHERE id = 1").first<{ published_json: string }>();
    if (saved?.published_json) {
      const config = JSON.parse(saved.published_json) as { processStatuses?: Array<{ value?: unknown }> };
      allowed = Array.isArray(config.processStatuses) ? config.processStatuses.map(item => item.value).filter((value): value is string => typeof value === "string") : [];
    }
  } catch { /* Older preview databases may not have the settings table yet. */ }
  if (!allowed.length) allowed = ["01. For verification", "01.1 Approve - need added to ABONA", "02. Positive", "03. Negative (no CAF available)", "04. No CMR Insurance (update and send back)", "05. No License (update and send back)", "06. Missing Info (update and send back)", "07. No email (please update)", "08. Processing", "08.5 LAF for Manager approval!", "09. Added to Abona", "10. Closed", "11. Run HBot", "12. WARNING: FAKE CARRIER", "13. Missing Copy of Payment"];
  if (!allowed.includes(processStatus)) throw new Error("Выбранный статус больше не доступен. Обновите список и выберите активный статус.");
}

export const updateAdminReviewFields = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1), actorRole: z.literal("Admin"), managerApproval: z.boolean(), processStatus: z.string().trim().min(1).max(80) }))
  .handler(async ({ data }) => {
    const DB = requireDemoWrites();
    await requirePortalActor(data.actorRole);
    if (data.actorRole !== "Admin") throw new Error("Поля Manager Approval и статус проверки может менять только Admin / Manager Approver.");
    const found = await DB.prepare("SELECT data_json FROM cargo_requests WHERE id = ?").bind(data.id).first<{ data_json: string }>();
    if (!found) throw new Error("Заявка не найдена.");
    const request = JSON.parse(found.data_json) as RequestData;
    const processStatus = data.managerApproval ? "01.1 Approve - need added to ABONA" : data.processStatus;
    await assertConfiguredProcessStatus(DB, processStatus);
    const updated = { ...request, managerApproval: data.managerApproval, processStatus };
    await DB.batch([
      DB.prepare("UPDATE cargo_requests SET data_json = ?, updated_at = datetime('now') WHERE id = ?").bind(JSON.stringify(updated), data.id),
      DB.prepare("INSERT INTO request_events (request_id, event_type, actor_role, details) VALUES (?, ?, ?, ?)")
        .bind(data.id, "Admin обновил Manager Approval и статус проверки", data.actorRole, JSON.stringify({ managerApproval: data.managerApproval, processStatus })),
    ]);
    const event = await DB.prepare("SELECT id, request_id, event_type, actor_role, details, created_at FROM request_events WHERE request_id = ? ORDER BY id DESC LIMIT 1").bind(data.id).first<AuditEntry>();
    return { request: updated, event };
  });

export const updateProcessStatus = createServerFn({ method: "POST" })
  .validator(z.object({
    id: z.string().min(1),
    actorRole: z.enum(["Spediteur", "Approver", "Admin"]),
    processStatus: z.string().trim().min(1).max(80),
  }))
  .handler(async ({ data }) => {
    const DB = requireDemoWrites();
    await requirePortalActor(data.actorRole);
    const found = await DB.prepare("SELECT data_json FROM cargo_requests WHERE id = ?").bind(data.id).first<{ data_json: string }>();
    if (!found) throw new Error("Заявка не найдена.");
    const request = JSON.parse(found.data_json) as RequestData;
    await assertConfiguredProcessStatus(DB, data.processStatus);
    const updated = { ...request, processStatus: data.processStatus };
    await DB.batch([
      DB.prepare("UPDATE cargo_requests SET data_json = ?, updated_at = datetime('now') WHERE id = ?").bind(JSON.stringify(updated), data.id),
      DB.prepare("INSERT INTO request_events (request_id, event_type, actor_role, details) VALUES (?, ?, ?, ?)")
        .bind(data.id, "Участник обновил статус проверки", data.actorRole, data.processStatus),
    ]);
    const event = await DB.prepare("SELECT id, request_id, event_type, actor_role, details, created_at FROM request_events WHERE request_id = ? ORDER BY id DESC LIMIT 1").bind(data.id).first<AuditEntry>();
    return { request: updated, event };
  });

const allowedCarrierCategories = ["Не определена", "A1 — постоянный партнёр", "A2 — действующий нерегулярный перевозчик", "A3 — заблокирован / долго не работал", "B1 — крупный новый перевозчик", "B2 — средний стабильный перевозчик", "B3 — небольшой / недавно созданный перевозчик"] as const;
const allowedAbonaStatuses = ["Ещё не проверено", "Есть в ABONA", "Нет в ABONA"] as const;

export const updateCarrierFields = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1), actorRole: z.enum(["Spediteur", "Approver", "Admin"]), abonaStatus: z.enum(allowedAbonaStatuses), carrierCategory: z.enum(allowedCarrierCategories) }))
  .handler(async ({ data }) => {
    const DB = requireDemoWrites();
    await requirePortalActor(data.actorRole);
    const found = await DB.prepare("SELECT data_json FROM cargo_requests WHERE id = ?").bind(data.id).first<{ data_json: string }>();
    if (!found) throw new Error("Заявка не найдена.");
    const request = JSON.parse(found.data_json) as RequestData;
    const changed = request.abonaStatus !== data.abonaStatus || request.carrierCategory !== data.carrierCategory;
    const updated = { ...request, abonaStatus: data.abonaStatus, carrierCategory: data.carrierCategory, managerApproval: changed ? false : request.managerApproval === true, processStatus: changed ? (request.lafRequested === true ? "08.5 LAF for Manager approval!" : "01. For verification") : request.processStatus };
    await DB.batch([
      DB.prepare("UPDATE cargo_requests SET data_json = ?, updated_at = datetime('now') WHERE id = ?").bind(JSON.stringify(updated), data.id),
      DB.prepare("INSERT INTO request_events (request_id, event_type, actor_role, details) VALUES (?, ?, ?, ?)")
        .bind(data.id, "Изменены ABONA и категория перевозчика", data.actorRole, JSON.stringify({ abonaStatus: data.abonaStatus, carrierCategory: data.carrierCategory, managerApprovalReset: changed })),
    ]);
    const event = await DB.prepare("SELECT id, request_id, event_type, actor_role, details, created_at FROM request_events WHERE request_id = ? ORDER BY id DESC LIMIT 1").bind(data.id).first<AuditEntry>();
    return { request: updated, event };
  });

const maxDocumentBytes = 10 * 1024 * 1024;
const documentTypes: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
function decodeBase64(value: string) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
function encodeBase64(bytes: Uint8Array) {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

async function ensureDocumentChunkTable(DB: D1Database) {
  // Preview deploys do not consistently auto-apply D1 migrations. Keep uploads
  // functional by creating the additive chunk storage schema on first use.
  await DB.prepare(`CREATE TABLE IF NOT EXISTS cargo_document_chunks (
    document_id TEXT NOT NULL,
    request_id TEXT NOT NULL,
    chunk_index INTEGER NOT NULL,
    chunk_data TEXT NOT NULL,
    PRIMARY KEY (document_id, chunk_index),
    FOREIGN KEY (document_id) REFERENCES cargo_documents(id) ON DELETE CASCADE
  )`).run();
  await DB.prepare(`CREATE INDEX IF NOT EXISTS cargo_document_chunks_request_id_idx
    ON cargo_document_chunks(request_id, document_id, chunk_index)`).run();
}

export const uploadRequestDocument = createServerFn({ method: "POST" })
  .validator(z.object({ requestId: z.string().min(1).max(100), actorRole: z.enum(["Spediteur", "Admin"]), name: z.string().min(1).max(255), category: z.enum(["license", "insurance_payment", "caf"]), base64: z.string().max(13_981_016) }))
  .handler(async ({ data }) => {
    const DB = requireDemoWrites();
    await requirePortalActor(data.actorRole);
    const found = await DB.prepare("SELECT data_json FROM cargo_requests WHERE id = ?").bind(data.requestId).first<{ data_json: string }>();
    if (!found) throw new Error("Сначала сохраните заявку, затем прикрепите документы.");
    const request = JSON.parse(found.data_json) as RequestData;
    if (["Утверждено", "Отклонено"].includes(String(request.status))) throw new Error("К решённой заявке нельзя добавлять документы.");
    await ensureDocumentChunkTable(DB);
    const safeName = data.name.replace(/[\\/]/g, "_").replace(/[\x00-\x1f\x7f]/g, "");
    const extension = safeName.split(".").pop()?.toLowerCase() || "";
    const contentType = documentTypes[extension];
    if (!contentType) throw new Error("Поддерживаются только PDF, PNG, JPG, DOC и DOCX.");
    const bytes = decodeBase64(data.base64);
    if (!bytes.length || bytes.byteLength > maxDocumentBytes) throw new Error("Каждый файл должен быть не пустым и не больше 10 МБ.");
    const id = crypto.randomUUID();
    const document: DocumentMeta = { id, name: safeName, contentType, size: bytes.byteLength, category: data.category };
    const documents = [...(Array.isArray(request.documents) ? request.documents as unknown as DocumentMeta[] : []), document];
    const attachments = [...(Array.isArray(request.attachments) ? request.attachments as unknown as string[] : []), safeName];
    const updated = { ...request, documentAiReview: undefined, documents, attachments, managerApproval: false, processStatus: request.lafRequested === true ? "08.5 LAF for Manager approval!" : "01. For verification" } as RequestData;
    const base64Data = encodeBase64(bytes);
    const chunkSize = 1_000_000;
    const statements = [
      DB.prepare("INSERT INTO cargo_documents (id, request_id, original_name, content_type, size_bytes, base64_data) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(id, data.requestId, safeName, contentType, bytes.byteLength, ""),
      ...Array.from({ length: Math.ceil(base64Data.length / chunkSize) }, (_, index) =>
        DB.prepare("INSERT INTO cargo_document_chunks (document_id, request_id, chunk_index, chunk_data) VALUES (?, ?, ?, ?)")
          .bind(id, data.requestId, index, base64Data.slice(index * chunkSize, (index + 1) * chunkSize))
      ),
      DB.prepare("UPDATE cargo_requests SET data_json = ?, updated_at = datetime('now') WHERE id = ?").bind(JSON.stringify(updated), data.requestId),
      DB.prepare("INSERT INTO request_events (request_id, event_type, actor_role, details) VALUES (?, ?, ?, ?)")
        .bind(data.requestId, "Загружен документ", data.actorRole, JSON.stringify({ name: safeName, size: bytes.byteLength, contentType })),
    ];
    await DB.batch(statements);
    return { request: updated, document };
  });

export const downloadRequestDocument = createServerFn({ method: "POST" })
  .validator(z.object({ requestId: z.string().min(1).max(100), documentId: z.string().uuid(), actorRole: z.enum(["Approver", "Admin"]) }))
  .handler(async ({ data }) => {
    const DB = requireDemoWrites();
    await requirePortalActor(data.actorRole);
    if (!["Approver", "Admin"].includes(data.actorRole)) throw new Error("Скачивать документы для ручной проверки могут только Approver и Manager.");
    const found = await DB.prepare("SELECT data_json FROM cargo_requests WHERE id = ?").bind(data.requestId).first<{ data_json: string }>();
    if (!found) throw new Error("Заявка не найдена.");
    const request = JSON.parse(found.data_json) as RequestData;
    const documents = Array.isArray(request.documents) ? request.documents as unknown as DocumentMeta[] : [];
    const document = documents.find(item => item.id === data.documentId);
    if (!document) throw new Error("Документ не найден в этой заявке.");
    const stored = await DB.prepare("SELECT base64_data FROM cargo_documents WHERE id = ? AND request_id = ?").bind(document.id, data.requestId).first<{ base64_data: string }>();
    let base64 = stored?.base64_data || "";
    if (!base64) {
      const chunks = await DB.prepare("SELECT chunk_data FROM cargo_document_chunks WHERE document_id = ? AND request_id = ? ORDER BY chunk_index")
        .bind(document.id, data.requestId).all<{ chunk_data: string }>();
      base64 = chunks.results.map(chunk => chunk.chunk_data).join("");
    }
    if (!base64) throw new Error("Файл отсутствует в демонстрационном хранилище.");
    return { file: { name: document.name, contentType: document.contentType, base64 } };
  });
