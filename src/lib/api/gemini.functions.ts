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
              text: "Ты помощник Approver в демонстрационном портале перевозок. Ответь только по-русски, конкретно и полезно на основе переданных полей. Не ограничивайся повтором страны и категории. Дай 5–8 коротких предложений с разделами «Оценка», «Что известно», «Что проверить вручную», «Следующий шаг». Кратко прокомментируй числовые риски без выдуманных порогов; перечисли, какие факты подтверждены, а какие неизвестны; предложи 2–4 конкретные проверки, используя только переданные данные. Не выдумывай результаты внешних проверок: ABONA — ручной статус, VAT может быть не проверен, Manager Approval — подтверждение менеджера на его риск, LAF — ответственность Spediteur. Не утверждай перевозчика, не отклоняй заявку и не меняй её статус. В конце укажи, что решение принимает человек.",
            }],
          },
          contents: [{
            role: "user",
            parts: [{ text: JSON.stringify(facts) }],
          }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 700 },
        }),
      },
    );

    if (!response.ok) {
      // Keep the API key and Google's raw error payload out of the browser response.
      if (response.status === 400 || response.status === 404) {
        throw new Error("Google Gemini отклонил формат запроса или модель (HTTP " + response.status + ").");
      }
      if (response.status === 401) {
        throw new Error("Google Gemini не принял API-ключ (HTTP 401). Проверьте значение секрета GEMINI_API_KEY.");
      }
      if (response.status === 403) {
        throw new Error("Google Gemini запретил доступ (HTTP 403). Проверьте ограничения ключа и включён ли Gemini API в проекте Google.");
      }
      if (response.status === 429) {
        throw new Error("Gemini временно достиг лимита запросов или квоты (HTTP 429). Попробуйте позже.");
      }
      if (response.status >= 500) {
        throw new Error("Сервис Google Gemini временно недоступен (HTTP " + response.status + ").");
      }
      throw new Error("Запрос к Google Gemini завершился ошибкой (HTTP " + response.status + ").");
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
