import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { bindings } from "../bindings.server";

const reviewInput = z.object({
  requestId: z.string().min(1).max(100),
  actorRole: z.enum(["Approver", "Admin"]),
  cargoType: z.string().max(100),
  country: z.string().max(80),
  carrierRisk: z.number().int().min(0).max(100),
  cargoRisk: z.number().int().min(0).max(100),
  riskReasons: z.array(z.string().max(160)).max(8),
  abonaStatus: z.string().max(80),
  carrierCategory: z.string().max(80),
  managerApproval: z.boolean(),
  lafSelected: z.boolean(),
  vatStatus: z.enum(["valid", "invalid", "unavailable", "not_checked"]),
});

export const reviewRiskWithGemini = createServerFn({ method: "POST" })
  .validator(reviewInput)
  .handler(async ({ data }) => {
    const { DB, APP_ENV, HF_ENV, LOCAL_DEMO_WRITES, GEMINI_API_KEY } = bindings();

    // This endpoint is intentionally limited to the isolated demo environment.
    if (!DB || APP_ENV !== "demo" || HF_ENV !== "dev" || LOCAL_DEMO_WRITES !== "true") {
      throw new Error("Подсказка Gemini доступна только в изолированной demo-среде.");
    }
    if (!GEMINI_API_KEY) {
      throw new Error("Для Gemini ещё не задан секрет GEMINI_API_KEY в Cloudflare Preview.");
    }
    if (!["Approver", "Admin"].includes(data.actorRole)) {
      throw new Error("Подсказка доступна только Approver и Admin.");
    }

    const requestExists = await DB.prepare("SELECT id FROM cargo_requests WHERE id = ?")
      .bind(data.requestId)
      .first<{ id: string }>();
    if (!requestExists) throw new Error("Демо-заявка не найдена.");

    // A small shared demo cap prevents an accidentally public preview from
    // consuming the API quota. Reserve the event before calling Google.
    const usage = await DB.prepare(
      "SELECT COUNT(*) AS count FROM request_events WHERE event_type = ? AND created_at >= datetime('now', '-1 day')",
    )
      .bind("Gemini AI review")
      .first<{ count: number }>();
    if ((usage?.count ?? 0) >= 20) {
      throw new Error("Достигнут демонстрационный лимит Gemini: 20 запросов за 24 часа.");
    }
    await DB.prepare(
      "INSERT INTO request_events (request_id, event_type, actor_role, details) VALUES (?, ?, ?, ?)",
    )
      .bind(data.requestId, "Gemini AI review", data.actorRole, "Запрос отправлен без имени компании, контактов, VAT, номера заявки и файлов.")
      .run();

    // Only fictional, minimal review facts are sent. No carrier identity,
    // email, VAT number, exact value, free-form notes, document names or files.
    const facts = {
      cargoType: data.cargoType,
      country: data.country,
      carrierRisk: data.carrierRisk,
      cargoRisk: data.cargoRisk,
      internalRiskReasons: data.riskReasons,
      abonaStatus: data.abonaStatus,
      carrierCategory: data.carrierCategory,
      managerApproval: data.managerApproval,
      lafSelected: data.lafSelected,
      vatStatus: data.vatStatus,
    };

    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": GEMINI_API_KEY,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{
              text: "Ты помощник Approver в демонстрационном портале перевозок. Составь краткую аналитическую подсказку на русском языке по переданным фактам. Не выноси решение и не утверждай перевозчика. Отделяй известные факты от вопросов для ручной проверки. Не выдумывай результаты внешних проверок. Статус ABONA является ручным, а не API-проверкой. Manager Approval фиксирует решение менеджера на его риск. LAF означает ответственность Spediteur. Заверши фразой, что решение принимает человек.",
            }],
          },
          contents: [{
            role: "user",
            parts: [{ text: JSON.stringify(facts) }],
          }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 500 },
        }),
      },
    );

    if (!response.ok) {
      // Do not return Google's raw error body: it may disclose configuration details.
      if (response.status === 429) throw new Error("Gemini временно достиг лимита запросов. Попробуйте позже.");
      throw new Error("Gemini не смог сформировать подсказку. Проверьте ключ и доступность модели.");
    }

    const payload = await response.json() as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const summary = payload.candidates?.[0]?.content?.parts
      ?.map((part) => part.text ?? "")
      .join("")
      .trim()
      .slice(0, 4000);
    if (!summary) throw new Error("Gemini вернул пустой ответ.");

    return {
      summary,
      model: "gemini-3.8-flash",
      generatedAt: new Date().toISOString(),
    };
  });
