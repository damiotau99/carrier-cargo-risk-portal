import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { bindings } from "../bindings.server";

const pageSchema = z.object({
  id: z.string().min(1).max(48),
  title: z.string().trim().min(1).max(40),
  template: z.enum(["overview", "catalog", "info"]),
  visible: z.boolean(),
  heading: z.string().trim().min(1).max(80),
  description: z.string().trim().max(240),
  body: z.string().trim().max(2000),
});
const formFieldSchema = z.object({
  id: z.string().min(1).max(48),
  label: z.string().trim().min(1).max(60),
  type: z.enum(["text", "number", "date"]),
  enabled: z.boolean(),
  required: z.boolean(),
});
export const portalConfigSchema = z.object({
  pages: z.array(pageSchema).max(12),
  tableColumns: z.array(z.enum(["company", "country", "vehicle", "cargo", "value", "carrierRisk", "cargoRisk", "status", "managerApproval"])).min(3).max(9),
  formFields: z.array(formFieldSchema).max(12),
  portalName: z.string().trim().min(1).max(60),
  overviewHeading: z.string().trim().min(1).max(80),
  overviewDescription: z.string().trim().max(240),
});
export type PortalConfig = z.infer<typeof portalConfigSchema>;
export const defaultPortalConfig: PortalConfig = {
  pages: [],
  tableColumns: ["company", "country", "vehicle", "cargo", "value", "carrierRisk", "cargoRisk", "status", "managerApproval"],
  formFields: [],
  portalName: "Портал оценки рисков",
  overviewHeading: "Рабочее пространство перевозок",
  overviewDescription: "Общие заявки, статусы и сведения команды.",
};

function demoDb() {
  const { DB, APP_ENV, HF_ENV, LOCAL_DEMO_WRITES } = bindings();
  if (!DB || APP_ENV !== "demo" || HF_ENV !== "dev" || LOCAL_DEMO_WRITES !== "true") {
    throw new Error("Редактор доступен только в отдельной демонстрационной preview-среде.");
  }
  return DB;
}
async function ensureSettingsTable(DB: D1Database) {
  await DB.prepare("CREATE TABLE IF NOT EXISTS portal_settings (id INTEGER PRIMARY KEY CHECK (id = 1), draft_json TEXT NOT NULL, published_json TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')))").run();
}
export const getPortalSettings = createServerFn({ method: "GET" }).handler(async () => {
  const { DB, APP_ENV, HF_ENV, LOCAL_DEMO_WRITES } = bindings();
  if (!DB || APP_ENV !== "demo" || HF_ENV !== "dev" || LOCAL_DEMO_WRITES !== "true") {
    return { draft: defaultPortalConfig, published: defaultPortalConfig, canEdit: false };
  }
  await ensureSettingsTable(DB);
  const saved = await DB.prepare("SELECT draft_json, published_json FROM portal_settings WHERE id = 1")
    .first<{ draft_json: string; published_json: string }>();
  if (!saved) {
    const json = JSON.stringify(defaultPortalConfig);
    await DB.prepare("INSERT OR IGNORE INTO portal_settings (id, draft_json, published_json) VALUES (1, ?, ?)").bind(json, json).run();
    return { draft: defaultPortalConfig, published: defaultPortalConfig, canEdit: true };
  }
  try {
    return {
      draft: portalConfigSchema.parse(JSON.parse(saved.draft_json)),
      published: portalConfigSchema.parse(JSON.parse(saved.published_json)),
      canEdit: true,
    };
  } catch {
    return { draft: defaultPortalConfig, published: defaultPortalConfig, canEdit: true };
  }
});
export const savePortalSettings = createServerFn({ method: "POST" })
  .validator(z.object({ actorRole: z.literal("Admin"), action: z.enum(["draft", "publish"]), config: portalConfigSchema }))
  .handler(async ({ data }) => {
    if (data.actorRole !== "Admin") throw new Error("Редактор доступен только Admin.");
    const DB = demoDb();
    await ensureSettingsTable(DB);
    const json = JSON.stringify(data.config);
    if (data.action === "publish") {
      await DB.prepare("INSERT INTO portal_settings (id, draft_json, published_json, updated_at) VALUES (1, ?, ?, datetime('now')) ON CONFLICT(id) DO UPDATE SET draft_json = excluded.draft_json, published_json = excluded.published_json, updated_at = datetime('now')")
        .bind(json, json).run();
    } else {
      await DB.prepare("INSERT INTO portal_settings (id, draft_json, published_json, updated_at) VALUES (1, ?, ?, datetime('now')) ON CONFLICT(id) DO UPDATE SET draft_json = excluded.draft_json, updated_at = datetime('now')")
        .bind(json, JSON.stringify(defaultPortalConfig)).run();
      // Keep an existing published version when saving a draft.
      await DB.prepare("UPDATE portal_settings SET published_json = COALESCE((SELECT published_json FROM portal_settings WHERE id = 1), ?) WHERE id = 1").bind(JSON.stringify(defaultPortalConfig)).run();
    }
    return { config: data.config, action: data.action };
  });
