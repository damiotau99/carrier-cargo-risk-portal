import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { D1Database } from "@cloudflare/workers-types";
import { bindings } from "../bindings.server";
import { requirePortalActor } from "../auth.server";
import { defaultPortalConfig } from "../portal-config";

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
  tableColumns: z.array(z.enum(["company", "country", "vehicle", "freightExchange", "cargo", "value", "carrierRisk", "cargoRisk", "status", "managerApproval"])).min(3).max(10),
  formFields: z.array(formFieldSchema).max(12),
  portalName: z.string().trim().min(1).max(60),
  overviewHeading: z.string().trim().min(1).max(80),
  overviewDescription: z.string().trim().max(240),
  countryCodes: z.array(z.string().regex(/^[A-Z]{2}$/)).min(1).max(300).default(defaultPortalConfig.countryCodes),
  highValueThreshold: z.number().int().min(1).max(100000000).default(defaultPortalConfig.highValueThreshold),
  processStatuses: z.array(z.object({ value: z.string().min(1).max(80), label: z.string().trim().min(1).max(80), color: z.string().regex(/^#[0-9a-fA-F]{6}$/) })).min(1).max(30).default(defaultPortalConfig.processStatuses),
  cargoRules: z.array(z.object({
    id: z.string().min(1).max(48),
    name: z.string().trim().min(1).max(80),
    liquidity: z.enum(["High", "Medium", "Low", "Unknown"]),
    note: z.string().trim().max(300),
    highValue: z.boolean(),
  })).min(1).max(200).default(defaultPortalConfig.cargoRules),
}).superRefine((config, context) => {
  const protectedPages = new Set(["Обзор", "Заявки", "Управление ролями", "Редактор портала", "Настройки", "Журнал доказательств", "Интеграции", "Оценка рисков", "Справочник перевозчиков", "Каталог грузов", "Автоматизация регламента"]);
  const titles = new Set<string>();
  for (const [index, page] of config.pages.entries()) {
    const normalized = page.title.trim().toLocaleLowerCase("ru");
    if ([...protectedPages].some(name => name.toLocaleLowerCase("ru") === normalized)) {
      context.addIssue({ code: "custom", path: ["pages", index, "title"], message: "Название защищённой системной страницы использовать нельзя." });
    }
    if (titles.has(normalized)) context.addIssue({ code: "custom", path: ["pages", index, "title"], message: "Названия пользовательских вкладок должны быть уникальными." });
    titles.add(normalized);
  }
  if (new Set(config.tableColumns).size !== config.tableColumns.length) {
    context.addIssue({ code: "custom", path: ["tableColumns"], message: "Столбец нельзя выбрать дважды." });
  }
  if (new Set(config.processStatuses.map(status => status.value)).size !== config.processStatuses.length || new Set(config.processStatuses.map(status => status.label.toLocaleLowerCase("ru"))).size !== config.processStatuses.length) {
    context.addIssue({ code: "custom", path: ["processStatuses"], message: "Статусы должны иметь уникальные значения и названия." });
  }
  const requiredStatuses = ["01. For verification", "01.1 Approve - need added to ABONA", "08.5 LAF for Manager approval!"];
  for (const value of requiredStatuses) {
    if (!config.processStatuses.some(status => status.value === value)) context.addIssue({ code: "custom", path: ["processStatuses"], message: "Нельзя удалить системный статус: " + value });
  }
  if (new Set(config.countryCodes).size !== config.countryCodes.length) {
    context.addIssue({ code: "custom", path: ["countryCodes"], message: "Страна не может быть включена дважды." });
  }
  if (new Set(config.cargoRules.map(rule => rule.id)).size !== config.cargoRules.length || new Set(config.cargoRules.map(rule => rule.name.toLocaleLowerCase("ru"))).size !== config.cargoRules.length) {
    context.addIssue({ code: "custom", path: ["cargoRules"], message: "Названия товаров и идентификаторы должны быть уникальными." });
  }
  if (new Set(config.formFields.map(field => field.id)).size !== config.formFields.length) {
    context.addIssue({ code: "custom", path: ["formFields"], message: "Идентификаторы полей формы должны быть уникальными." });
  }
});
export type PortalConfig = z.infer<typeof portalConfigSchema>;

function parseSavedPortalConfig(json: string): PortalConfig {
  const saved = JSON.parse(json) as Partial<PortalConfig>;
  const config = portalConfigSchema.parse({ ...saved, processStatuses: saved.processStatuses ?? defaultPortalConfig.processStatuses });
  if (config.tableColumns.includes("freightExchange") || config.tableColumns.length >= 10) return config;
  return {
    ...config,
    tableColumns: [...config.tableColumns.slice(0, 3), "freightExchange", ...config.tableColumns.slice(3)],
  };
}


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
      draft: parseSavedPortalConfig(saved.draft_json),
      published: parseSavedPortalConfig(saved.published_json),
      canEdit: true,
    };
  } catch {
    return { draft: defaultPortalConfig, published: defaultPortalConfig, canEdit: true };
  }
});
export const savePortalSettings = createServerFn({ method: "POST" })
  .validator(z.object({ actorRole: z.literal("Admin"), action: z.enum(["draft", "publish"]), config: portalConfigSchema }))
  .handler(async ({ data }) => {
    await requirePortalActor(data.actorRole, ["Admin"]);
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
