import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { bindings } from "../bindings.server";

type RequestValue = string | number | boolean | string[] | undefined;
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
  const rows = await DB.prepare("SELECT data_json FROM cargo_requests ORDER BY updated_at DESC").all<{ data_json: string }>();
  if (!rows.results.length) {
    const statements = demoSeed.map((row) => DB.prepare("INSERT OR IGNORE INTO cargo_requests (id, data_json) VALUES (?, ?)").bind(row.id, JSON.stringify(row)));
    await DB.batch(statements);
  }
  const saved = await DB.prepare("SELECT data_json FROM cargo_requests ORDER BY updated_at DESC").all<{ data_json: string }>();
  const events = await DB.prepare("SELECT id, request_id, event_type, actor_role, details, created_at FROM request_events ORDER BY id DESC LIMIT 200").all<AuditEntry>();
  return { requests: saved.results.map((row) => JSON.parse(row.data_json) as RequestData), events: events.results, canWrite: true };
});

export const saveRequest = createServerFn({ method: "POST" })
  .validator(z.object({ request: z.record(z.string(), z.unknown()), actorRole: z.enum(["Spediteur", "Approver"]) }))
  .handler(async ({ data }) => {
    const DB = requireDemoWrites();
    if (data.actorRole !== "Spediteur") throw new Error("Заявку может создать или изменить только Spediteur.");
    const id = String(data.request.id || "");
    const existing = id ? await DB.prepare("SELECT data_json FROM cargo_requests WHERE id = ?").bind(id).first<{ data_json: string }>() : null;
    const previous = existing ? JSON.parse(existing.data_json) as RequestData : null;
    if (previous && ["Утверждено", "Отклонено"].includes(String(previous.status))) throw new Error("Решённую заявку нельзя редактировать.");
    const request = { ...data.request, id: id || `DEMO-${crypto.randomUUID().slice(0, 8).toUpperCase()}`, status: previous?.status === "Недостающие сведения" ? "На согласовании" : previous?.status || "На согласовании", createdByRole: previous?.createdByRole || "Spediteur", approverNote: previous?.status === "Недостающие сведения" ? "" : previous?.approverNote || "", date: new Date().toISOString() } as RequestData;
    const eventType = previous ? "Заявка изменена" : "Заявка создана и отправлена на согласование";
    await DB.batch([
      DB.prepare("INSERT INTO cargo_requests (id, data_json) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json, updated_at = datetime('now')").bind(request.id, JSON.stringify(request)),
      DB.prepare("INSERT INTO request_events (request_id, event_type, actor_role, details) VALUES (?, ?, ?, ?)").bind(request.id, eventType, data.actorRole, String(request.company || "Демо-заявка")),
    ]);
    return { request };
  });

export const updateRequestWorkflow = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1), action: z.enum(["request_info", "approve", "reject"]), actorRole: z.enum(["Spediteur", "Approver"]), note: z.string().max(2000) }))
  .handler(async ({ data }) => {
    const DB = requireDemoWrites();
    if (data.actorRole !== "Approver") throw new Error("Рассматривать, утверждать и отклонять заявки может только Approver.");
    const found = await DB.prepare("SELECT data_json FROM cargo_requests WHERE id = ?").bind(data.id).first<{ data_json: string }>();
    if (!found) throw new Error("Заявка не найдена.");
    const request = JSON.parse(found.data_json) as RequestData;
    if (request.status !== "На согласовании") throw new Error("Решение доступно только по заявке на согласовании.");
    const status = data.action === "approve" ? "Утверждено" : data.action === "reject" ? "Отклонено" : "Недостающие сведения";
    const eventType = data.action === "approve" ? "Approver утвердил заявку" : data.action === "reject" ? "Approver отклонил заявку" : "Approver запросил недостающие сведения";
    const updated = { ...request, status, approverNote: data.note, decisionByRole: "Approver", decisionAt: new Date().toISOString() };
    await DB.batch([
      DB.prepare("UPDATE cargo_requests SET data_json = ?, updated_at = datetime('now') WHERE id = ?").bind(JSON.stringify(updated), data.id),
      DB.prepare("INSERT INTO request_events (request_id, event_type, actor_role, details) VALUES (?, ?, ?, ?)").bind(data.id, eventType, data.actorRole, data.note),
    ]);
    const event = await DB.prepare("SELECT id, request_id, event_type, actor_role, details, created_at FROM request_events WHERE request_id = ? ORDER BY id DESC LIMIT 1").bind(data.id).first<AuditEntry>();
    return { request: updated, event };
  });

const adminReviewStatuses = ["01. For verification", "02. Positive", "03. Negative (no CAF available)", "04. No CMR Insurance (update and send back)", "05. No License (update and send back)", "06. Missing Info (update and send back)", "07. No email (please update)", "08. Processing", "08.5 LAF for Manager approval!", "09. Added to Abona", "10. Closed", "11. Run HBot", "12. WARNING: FAKE CARRIER", "13. Missing Copy of Payment"] as const;

export const updateAdminReviewFields = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1), actorRole: z.literal("Admin"), managerApproval: z.boolean(), processStatus: z.enum(adminReviewStatuses) }))
  .handler(async ({ data }) => {
    const DB = requireDemoWrites();
    if (data.actorRole !== "Admin") throw new Error("Поля Manager Approval и статус проверки может менять только Admin / Manager Approver.");
    const found = await DB.prepare("SELECT data_json FROM cargo_requests WHERE id = ?").bind(data.id).first<{ data_json: string }>();
    if (!found) throw new Error("Заявка не найдена.");
    const request = JSON.parse(found.data_json) as RequestData;
    const updated = { ...request, managerApproval: data.managerApproval, processStatus: data.processStatus };
    await DB.batch([
      DB.prepare("UPDATE cargo_requests SET data_json = ?, updated_at = datetime('now') WHERE id = ?").bind(JSON.stringify(updated), data.id),
      DB.prepare("INSERT INTO request_events (request_id, event_type, actor_role, details) VALUES (?, ?, ?, ?)")
        .bind(data.id, "Admin обновил Manager Approval и статус проверки", data.actorRole, JSON.stringify({ managerApproval: data.managerApproval, processStatus: data.processStatus })),
    ]);
    const event = await DB.prepare("SELECT id, request_id, event_type, actor_role, details, created_at FROM request_events WHERE request_id = ? ORDER BY id DESC LIMIT 1").bind(data.id).first<AuditEntry>();
    return { request: updated, event };
  });
