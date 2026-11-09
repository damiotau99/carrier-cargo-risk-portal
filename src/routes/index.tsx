import { createFileRoute } from "@tanstack/react-router";
import expressHeroesLogo from "../lib/express-heroes-logo";
import { Children, cloneElement, isValidElement, useEffect, useRef, useState } from "react";
import { checkPolishKrs, checkVatWithVies, downloadRequestDocument, attachTrustedCarrierDocumentsToRequest, findTrustedCarrierByVat, listRequests, saveRequest, updateAdminReviewFields, updateCarrierFields, updateProcessStatus, updateRequestWorkflow, uploadRequestDocument } from "../lib/api/requests.functions";
import { registerPortalUser, loginPortalUser, logoutPortalUser, getPortalUser, listPortalUsers, assignPortalUserRole, removePortalUser } from "../lib/api/users.functions";
import { getPortalSettings, savePortalSettings } from "../lib/api/portal-settings.functions";
import { defaultPortalConfig } from "../lib/portal-config";
import type { CargoRule, PortalConfig } from "../lib/portal-config";
import { PortalEditor } from "../components/PortalEditor";
import { TrustedCarrierManager } from "../components/TrustedCarrierManager";
import { reviewCarrierDocumentsWithOpenAI } from "../lib/api/openai.functions";
import { Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, BadgeCheck, Box, Building2, CheckCircle2, ChevronDown, CircleHelp, ClipboardCheck, Clock3, Database, FileSearch, Filter, Globe2, LayoutDashboard, LockKeyhole, Mail, Menu, Package, Plus, Search, Settings2, ShieldAlert, ShieldCheck, Truck, X } from "lucide-react";

export const Route = createFileRoute("/")({
  head: () => ({ meta: [{ title: "Портал оценки рисков перевозчиков и грузов | Тестовая среда" }, { name: "description", content: "Прототип проверки перевозчиков и грузов. Только демонстрационные данные." }] }),
  component: Portal,
});

type AdminReviewStatus = string;
type DocumentCategory = "license" | "insurance_payment" | "caf";
type DocumentMeta = { id: string; name: string; contentType: string; size: number; category?: DocumentCategory };
const documentCategoryLabels: Record<DocumentCategory, string> = { license: "Лицензия", insurance_payment: "Страховка + Оплата", caf: "CAF" };
type DocumentAiReview = { overall: string; summary: string; carrierRiskScore?: number; cargoRiskScore?: number; riskConfidence?: number; riskRationale?: string; reconciliations?: Array<{ field: string; status: "match" | "mismatch" | "not_present" | "uncertain"; claimedValue: string; documentValues: string[]; references: string[]; details: string; evidence: string }>; caseSnapshot?: { company: string; country: string; vat: string; cargo: string; value: number | string; currency: string; vehicle: string; route: string }; sourceChecks?: Array<{ name: string; status: string; checkedAt: string; details: string; sourceUrl: string }>; nextStep?: string; checks: Array<{ name?: string; status?: string; category?: string; document?: string; page?: string | number; evidence?: string; details?: string }>; missingDocuments: string[]; manualChecks: string[]; unsupportedDocuments: string[]; documents: string[]; generatedAt: string; caveat: string };
type ViesCheckResult = { status: "valid" | "invalid" | "unavailable"; countryCode: string; vatNumber: string; checkedAt: string; requestDate?: string; requestIdentifier?: string; name?: string; address?: string; message?: string };
type KrsCheckResult = { status: "found" | "not_found" | "unavailable"; krs: string; checkedAt: string; name?: string; nip?: string; regon?: string; legalForm?: string; message: string; sourceUrl: string };
type TrustedCarrierDocument = { id: string; name: string; contentType: string; size: number; category: "license" | "insurance" | "payment" };
type TrustedCarrierProfile = { id: string; vat: string; company: string; country: string; address: string; email?: string; liefNr?: string; insurancePolicyNumber?: string; insuranceValidUntil?: string; insuranceCoverage?: string; licenseNumber?: string; licenseValidUntil?: string; documents?: TrustedCarrierDocument[]; updatedAt: string };
type RequestRow = { id: string; company: string; country: string; goods: string; freightExchange?: "Timocom" | "Trans.eu" | "Teleroute"; createdByName?: string; createdByEmail?: string; value: number; currency?: string; risk?: number; cargoRisk?: number; status: string; date: string; email: string; vat: string; vehicle: string; origin: string; destination: string; transportCountry: string; transport?: string; remarks: string; attachments: string[]; abonaStatus?: AbonaStatus; carrierCategory?: CarrierCategory; lafStatus?: string; liefNr?: string; description?: string; createdByRole?: string; approverNote?: string; registeredAddress?: string; trustedCarrierVat?: string; insurancePolicyNumber?: string; insuranceValidUntil?: string; insuranceCoverage?: string; licenseNumber?: string; licenseValidUntil?: string; highValue?: boolean; managerApproval?: boolean; processStatus?: AdminReviewStatus; lafRequested?: boolean; customFields?: Record<string,string>; documents?: DocumentMeta[]; viesCheck?: ViesCheckResult; krs?: string; krsCheck?: KrsCheckResult; documentAiReview?: DocumentAiReview; };
type DemoRole = "Spediteur" | "Approver" | "Admin";
type AuditEntry = { id: number; request_id: string; event_type: string; actor_role: string; details: string; created_at: string };
type PortalUser = { id: string; email: string; display_name: string; role: DemoRole | null; status: "pending" | "active" | "suspended"; email_verified: number; created_at: string; last_seen_at: string };
const initialRows: RequestRow[] = [
  { id: "CR-2026-0148", company: "NordWest Freight GmbH", country: "Германия", goods: "Медная стружка", value: 68000, risk: 24, cargoRisk: 72, status: "Ручная проверка", date: "14 Oct 2026", email: "dispatch@example.invalid", vat: "DE000000000", vehicle: "KR DT 0058 KR 0076 DT", origin: "Ljubljana, Словения", destination: "Munich, Германия", transportCountry: "Словения", remarks: "KR DT 0058 KR 0076 DT", attachments: ["demo-insurance-policy.pdf"] },
  { id: "CR-2026-0147", company: "Atlantic Cargo SAS", country: "Франция", goods: "Туалетная бумага", value: 12500, risk: 18, cargoRisk: 22, status: "Проверено", date: "14 Oct 2026", email: "ops@example.invalid", vat: "FR00000000000", vehicle: "FR AB 204 XY", origin: "Lyon, Франция", destination: "Brussels, Belgium", transportCountry: "Франция", remarks: "FR AB 204 XY", attachments: [] },
  { id: "CR-2026-0146", company: "MetalWorks Transit Sp. z o.o.", country: "Польша", goods: "Металлические трубы", value: 42000, risk: 61, cargoRisk: 49, status: "Требуется проверка", date: "13 Oct 2026", email: "transport@example.invalid", vat: "PL0000000000", vehicle: "WA 0000X", origin: "Katowice, Польша", destination: "Vienna, Austria", transportCountry: "Польша", remarks: "WA 0000X", attachments: [] },
  { id: "CR-2026-0145", company: "Iberia Logistics SL", country: "Испания", goods: "RTV (демо-категория)", value: 91000, risk: 32, cargoRisk: 81, status: "Ручная проверка", date: "13 Oct 2026", email: "traffic@example.invalid", vat: "ES00000000", vehicle: "M 0000 XX", origin: "Madrid, Испания", destination: "Porto, Portugal", transportCountry: "Испания", remarks: "M 0000 XX", attachments: [] },
  { id: "CR-2026-0144", company: "Baltic Маршрут OÜ", country: "Эстония", goods: "Упакованные продукты", value: 8400, risk: 15, cargoRisk: 28, status: "Проверено", date: "12 Oct 2026", email: "fleet@example.invalid", vat: "EE000000000", vehicle: "DEMO 000", origin: "Tallinn, Эстония", destination: "Riga, Latvia", transportCountry: "Эстония", remarks: "DEMO 000", attachments: [] },
];
const money = (n: number, c = "EUR") => new Intl.NumberFormat("en-IE", { style: "currency", currency: c, maximumFractionDigits: 0 }).format(n);
const band = (n: number) => n >= 70 ? "critical" : n >= 45 ? "high" : n >= 25 ? "medium" : "low";
async function fileToBase64(file: File) { const bytes = new Uint8Array(await file.arrayBuffer()); let binary = ""; for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(binary); }
function downloadBase64File(name: string, contentType: string, base64: string) { const binary = atob(base64); const bytes = new Uint8Array(binary.length); for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i); const url = URL.createObjectURL(new Blob([bytes], { type: contentType })); const link = document.createElement("a"); link.href = url; link.download = name; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
const countryCodes = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
const countryNames = new Intl.DisplayNames(["ru"], { type: "region" });
const worldCountries = countryCodes.map(code => ({ code, name: countryNames.of(code) || code })).sort((a, b) => a.name.localeCompare(b.name, "ru"));
const MANAGER_APPROVAL_STATUS = "01.1 Approve - need added to ABONA";

type PortalLanguage = "ru" | "en" | "pl";
const countryLocalizerCache = new Map<PortalLanguage, { byCode: Map<string, string>; byName: Map<string, string>; replace: (value: string) => string }>();
function getCountryLocalizer(language: PortalLanguage) {
  const cached = countryLocalizerCache.get(language);
  if (cached) return cached;
  const displayNames = new Intl.DisplayNames([language], { type: "region" });
  const byCode = new Map(countryCodes.map(code => [code, displayNames.of(code) || countryNames.of(code) || code] as const));
  const byName = new Map<string, string>();
  for (const code of countryCodes) {
    const source = countryNames.of(code) || code;
    const translated = byCode.get(code) || source;
    if (source !== translated) byName.set(source, translated);
  }
  const entries = [...byName.entries()].sort(([a], [b]) => b.length - a.length);
  type CountryTrieNode = { children: Map<string, CountryTrieNode>; replacement?: string };
  const trie: CountryTrieNode = { children: new Map() };
  for (const [name, replacement] of entries) {
    let node = trie;
    for (const character of name) {
      if (!node.children.has(character)) node.children.set(character, { children: new Map() });
      node = node.children.get(character)!;
    }
    node.replacement = replacement;
  }
  const isWordCharacter = (value: string | undefined) => value !== undefined && /[\p{L}\p{N}]/u.test(value);
  const replaceCountryNames = (value: string) => {
    let result = "";
    let index = 0;
    while (index < value.length) {
      let node = trie;
      let cursor = index;
      let bestReplacement: string | undefined;
      let bestEnd = index;
      while (cursor < value.length) {
        const next = node.children.get(value[cursor]);
        if (!next) break;
        node = next;
        cursor += 1;
        if (node.replacement && !isWordCharacter(value[index - 1]) && !isWordCharacter(value[cursor])) {
          bestReplacement = node.replacement;
          bestEnd = cursor;
        }
      }
      if (bestReplacement) { result += bestReplacement; index = bestEnd; }
      else { result += value[index]; index += 1; }
    }
    return result;
  };
  const cache = new Map<string, string>();
  const localizer = {
    byCode,
    byName,
    replace(value: string) {
      const previous = cache.get(value);
      if (previous !== undefined) return previous;
      const translated = replaceCountryNames(value);
      if (cache.size < 5000) cache.set(value, translated);
      return translated;
    },
  };
  countryLocalizerCache.set(language, localizer);
  return localizer;
}
function formatRequestDate(value: string | undefined, language: PortalLanguage) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const locale = language === "en" ? "en-GB" : language === "pl" ? "pl-PL" : "ru-RU";
  return new Intl.DateTimeFormat(locale, { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(date);
}
const interfaceTranslations: Record<Exclude<PortalLanguage, "ru">, Record<string, string>> = {
  en: {
    "Обзор":"Overview","Заявки":"Requests","Проверки":"Checks","Управление ролями":"Role management","Журнал действий":"Activity log","Редактор портала":"Portal editor","Настройки":"Settings","Постоянные перевозчики":"Regular carriers","МОИ СТРАНИЦЫ":"MY PAGES","Портал оценки рисков":"Carrier risk portal","ТЕСТОВАЯ СРЕДА":"PREVIEW ENVIRONMENT","Роль аккаунта":"Account role","Язык":"Language","Подождите…":"Please wait…","Выйти":"Sign out",
    "Команда проверки перевозчиков":"Carrier review team","Заявка добавлена:":"Request added:","Тестовая среда":"Preview environment","Демо-среда":"Demo environment","Нет активных интеграций":"No active integrations","Всего заявок":"Total requests","Требуют проверки":"Needs review","Высокий риск груза":"High cargo risk","Новая заявка":"New request","Все заявки":"All requests","Поиск компании, груза или номера заявки":"Search company, cargo, or request number",
    "Данные перевозчика":"Carrier details","Название компании":"Company name","Страна":"Country","Номер НДС (VAT)":"VAT number","Контактный e-mail":"Contact email","ABONA и категория перевозчика":"ABONA and carrier category","Категория перевозчика":"Carrier category","Данные перевозки":"Shipment details","Регистрационные номера ТС":"Vehicle registration numbers","Транспорт":"Transport","Откуда":"From","Куда":"To","Примечания / номера ТС":"Notes / vehicle numbers",
    "Документы перевозчика":"Carrier documents","Добавьте файлы по разделам. Approver/Admin получат документы с указанной категорией, а AI получит все поддерживаемые файлы одним отчётом.":"Add files by category. Approver/Admin will see each category, and AI will review all supported files in one report.","Лицензия":"License","Страховка + Оплата":"Insurance + Payment","Страхование CMR/ответственности и подтверждение оплаты":"CMR/liability insurance and proof of payment","Лицензия перевозчика и транспортные разрешения":"Carrier license and transport permits","CAF-документ":"CAF document","AI-анализ запускает Approver отдельно после получения заявки.":"Approver starts AI review separately after receiving the request.","Удалить файл":"Remove file",
    "Данные груза":"Cargo details","Тип груза":"Cargo type","Биржа груза":"Freight exchange","Стоимость груза":"Cargo value","Валюта":"Currency","Описание груза":"Cargo description","Комментарий Spediteur / описание груза":"Spediteur comment / cargo description","Отмена":"Cancel","Сохранить изменения":"Save changes","Создать заявку":"Create request","Город и страна погрузки":"Loading city and country","Город и страна доставки":"Delivery city and country","Ликвидность по каталогу":"Catalog liquidity","Правило высокого риска":"High-risk rule","Режим проверки":"Review mode","Демо-режим":"Demo mode","Не указано":"Not specified","Скачать документ":"Download document","Файл в демо-хранилище":"File in demo storage","Нет файла":"No file","Доступ к порталу":"Portal access","Создать аккаунт":"Create account","Войти в портал":"Sign in to portal","Имя":"Name","Пароль":"Password","Зарегистрироваться":"Register","Войти":"Sign in","Ожидает назначения роли":"Waiting for role assignment","Проверка НДС через VIES":"VAT check via VIES","Проверить VAT в VIES":"Check VAT in VIES","Войдите под email и паролем своего аккаунта.":"Sign in with your account email and password.","Укажите рабочий email и придумайте пароль. После регистрации Admin назначит роль.":"Enter your work email and choose a password. Admin will assign your role after registration.","Письмо для подтверждения email пока не отправляется. Адрес появится в списке пользователей Admin, роль будет назначена после проверки.":"Email confirmation is not sent yet. Admin can review your account and assign a role from the users list.","Ваш пароль":"Your password","Имя и фамилия":"First and last name","Не менее 10 символов":"At least 10 characters","Код первого Admin (только для первоначального администратора)":"First Admin code (initial administrator only)","Не нужен обычным пользователям":"Regular users do not need this","Уже есть аккаунт? Войти":"Already have an account? Sign in","Нет аккаунта? Зарегистрироваться":"No account? Register","Закрыть":"Close",
    "Не удалось загрузить настройки портала из D1.":"Could not load portal settings from D1.",
    "Не удалось загрузить пользователей.":"Could not load users.",
    "Редактор доступен только администратору изолированной demo-среды.":"The editor is available only to an administrator in the isolated demo environment.",
    "Черновик сохранён в общей D1. Он виден только в редакторе.":"Draft saved to shared D1. It is visible only in the editor.",
    "Не удалось сохранить настройки.":"Could not save settings.",
    "Регистрация доступна только в изолированной demo-среде.":"Registration is available only in the isolated demo environment.",
    "Аккаунт создан. Дождитесь назначения роли Admin.":"Account created. Wait for Admin to assign a role.",
    "Не удалось отправить запрос доступа.":"Could not submit access request.",
    "Роль сохранена в D1. Пользователь увидит её при следующем обновлении.":"Role saved in D1. The user will see it after the next refresh.",
    "Не удалось сохранить заявку в D1.":"Could not save request to D1.",
    "KRS не дал результата. Это не считается отрицательной проверкой.":"KRS returned no result. This is not a negative result.",
    "VIES не дал результата. Это не считается отрицательной проверкой.":"VIES returned no result. This is not a negative result.",
    "Оценка рисков":"Risk assessment",
    "Каталог грузов":"Cargo catalog",
    "Автоматизация регламента":"Procedure automation",
    "Язык интерфейса":"Interface language",
    "Помощь":"Help",
    "Наличие в ABONA":"ABONA status",
    "Экспедитор вручную выбирает «Есть в ABONA» или «Нет в ABONA». В рабочей версии фиксируются пользователь и время.":"The dispatcher manually selects “In ABONA” or “Not in ABONA”. The production version records the user and time.",
    "Правило + согласование":"Rule + approval",
    "По правилам":"Rules-based",
    "Планируемая автоматизация":"Planned automation",
    "Заявка сохранена. Изменения доступны команде проверки.":"Request saved. Changes are available to the review team.",
    "Статус ABONA записан вручную: ":"ABONA status entered manually: ",
    "Груз":"Cargo",
    "Статус проверки":"Review status",
    "Информация":"Information",
    "Действия":"Actions",
    "Фильтры":"Filters",
    "Поиск":"Search",
    "Сбросить":"Reset",
    "Назад":"Back",
    "Далее":"Next",
    "Выберите страну":"Select a country",
    "Сохранить":"Save",
    "Добавить":"Add",
    "Удалить":"Delete",
    "Редактировать":"Edit",
    "Проверить":"Check",
    "Обновить":"Refresh",
    "Все":"All",
    "Статус не указан":"Status not specified",
    "Заявка создана":"Request created",
    "В обработке":"In progress",
    "Документы":"Documents",
    "Проверка документов":"Document review",
    "Дата проверки":"Review date",
    "Источник":"Source",
    "Результат":"Result",
    "Комментарий":"Comment",
    "Комментарии":"Comments",
    "Нет данных":"No data",
    "Загрузка…":"Loading…",
    "Выберите файл":"Choose file",
    "Файл не выбран":"No file selected",
    "Загрузить документ":"Upload document",
    "Удалить документ":"Remove document",
    "Компания не указана":"Company not specified",
    "Не удалось выполнить проверку.":"The check could not be completed.",
    "Сведения сохранены.":"Information saved.",
    "Страница автоматически обновит статус. Пока роль не назначена, доступ к заявкам закрыт.":"This page will refresh automatically. Request access is unavailable until a role is assigned.",
    "Интеграции":"Integrations",
    "Каталог":"Catalog",
    "Информационная страница":"Information page",
    "Название и главная страница":"Name and home page",
    "Эти тексты увидят все участники после публикации.":"All users will see this text after publication.",
    "Редактор портала недоступен":"Portal editor unavailable",
    "Информация из демонстрационной заявки":"Demo request information",
    "Риск перевозчика":"Carrier risk",
    "Статус":"Status",
    "Ожидается":"Pending",
    "не указан":"not specified",
    "нет результата":"no result",
    "Не запрашивался":"Not requested",
    "Официальный открытый API Министерства юстиции Польши; доступен Approver/Admin по номеру KRS":"Official open API of the Polish Ministry of Justice; available to Approver/Admin by KRS number",
    "KREPTD · лицензии перевозчика":"KREPTD · carrier licenses",
    "Проверка санкционных списков":"Sanctions screening",
    "Проверка по официальным базам ЕС и OFAC":"Screen against official EU and OFAC databases",
    "Транспортная лицензия и страховка":"Transport license and insurance",
    "Кто и когда создал заявку, запросил сведения или вынес решение. Реальные внешние проверки не выполняются.":"Who created a request, asked for information, or made a decision, and when. No live external checks are performed.",
    "Демонстрационные заявки и история сохраняются в изолированной D1. Переключение ролей не является корпоративной авторизацией.":"Demo requests and history are stored in isolated D1. Switching roles is not enterprise authentication.",
    "Не вводите на тестовом сайте реальные персональные, банковские данные, сведения о перевозчиках или грузах.":"Do not enter real personal, banking, carrier, or cargo data on this test site.",
    "Правила оценки риска":"Risk assessment rules",
    "Перед рабочим использованием веса и категории необходимо утвердить и откалибровать.":"Weights and categories must be approved and calibrated before production use.",
    "Например, Example Transport GmbH":"For example, Example Transport GmbH",
    "Вход выполнен. Дождитесь назначения роли Admin.":"Signed in. Wait for Admin to assign a role.",
    "Не удалось войти.":"Could not sign in.",
    "Вы вышли из портала.":"You signed out of the portal.",
    "Назначать роли может Admin в демо-режиме.":"Only Admin can assign roles in demo mode.",
    "Не удалось назначить роль.":"Could not assign role.",
    "Удалять участников может только Admin.":"Only Admin can remove members.",
    "Нельзя удалить собственную учётную запись.":"You cannot delete your own account.",
    "Не удалось удалить участника.":"Could not remove member.",
    "Достигнут лимит файлов для этого раздела.":"This section has reached its file limit.",
    "Сохранение доступно в локальном демонстрационном режиме с включённой базой D1.":"Saving is available in demo mode with D1 enabled.",
    "Заявки создаёт Spediteur. Approver рассматривает отправленные заявки.":"Spediteur creates requests. Approver reviews submitted requests.",
    "Файлы должны быть непустыми и не больше 10 МБ каждый.":"Files must not be empty and no larger than 10 MB each.",
    "Порог высокого риска не достигнут":"High-risk threshold not reached",
    "Не выбран":"Not selected",
    "VIES не ответил.":"VIES did not respond.",
    "KRS не ответил.":"KRS did not respond.",
    "ошибка загрузки":"upload error",
    "Manager Approval может менять только Admin / Manager.":"Only Admin / Manager can change Manager Approval.",
    "Manager Approval снят и сохранён в D1 и журнале действий.":"Manager Approval removed and saved to D1 and activity log.",
    "Не удалось сохранить Manager Approval.":"Could not save Manager Approval.",
    "Статус проверки сохранён в D1 и журнале действий.":"Review status saved in D1 and the activity log.",
    "Не удалось сохранить статус проверки.":"Could not save review status.",
    "Изменения доступны только в демо-среде.":"Changes are available only in the demo environment.",
    "Статус ABONA и категория перевозчика сохранены. Изменение записано в журнал.":"ABONA status and carrier category saved. Change recorded in the activity log.",
    "Не удалось сохранить ABONA и категорию.":"Could not save ABONA and category.",
    "Не удалось выполнить запрос KRS.":"Could not query KRS.",
    "Не удалось выполнить запрос VIES.":"Could not query VIES.",
    "Скачивать документы для ручной проверки могут Approver и Manager.":"Only Approver and Manager can download documents for manual review.",
    "Не удалось скачать документ.":"Could not download document.",
    "Только Approver может принимать решения по заявке.":"Only Approver can decide on a request.",
    "Запрос недостающих сведений записан в журнал.":"Request for missing information recorded in the activity log.",
    "Не удалось обновить статус заявки.":"Could not update request status.",
    "Каталог грузов и оценка риска":"Cargo catalog and risk assessment",
"Журнал доказательств":"Evidence log",
"ЛОГИСТИЧЕСКИЙ ПОРТАЛ":"LOGISTICS PORTAL",
"УПРАВЛЕНИЕ ЗАЯВКАМИ":"REQUEST MANAGEMENT",
"АДМИНИСТРИРОВАНИЕ":"ADMINISTRATION",
"СОГЛАСОВАНИЕ":"APPROVAL",
"РАБОЧАЯ ОБЛАСТЬ":"WORKSPACE",
"ПРОВЕРКИ И АНАЛИТИКА":"CHECKS AND ANALYTICS",
"РАБОЧЕЕ МЕСТО SPEDITEUR":"SPEDITEUR WORKSPACE",
"РАБОЧЕЕ МЕСТО APPROVER":"APPROVER WORKSPACE",
"РАБОЧЕЕ МЕСТО ADMIN / MANAGER":"ADMIN / MANAGER WORKSPACE",
"Заявки и статусы загружаются из общей D1 preview-базы":"Requests and statuses are loaded from the shared preview D1 database",
"Эта версия показывает только доступные демонстрационные записи":"This version shows only available demo records",
"Последнее обновление не удалось":"The latest refresh failed",
"Устанавливается соединение с общей базой":"Connecting to the shared database",
"Общие данные · синхронизация 7 сек":"Shared data · sync every 7 sec",
"Только чтение":"Read only",
"Нет связи с базой":"Database connection unavailable",
"Подключение…":"Connecting…",
"Прототип использует вымышленные данные. Реальные проверки не подключены.":"This prototype uses fictional data. Live checks are not connected.",
"Мои заявки и перевозки":"My requests and shipments",
"Очередь согласования":"Approval queue",
"Панель Admin / Manager":"Admin / Manager dashboard",
"Создавайте заявки, проверяйте данные перевозчика и отвечайте на запросы Approver.":"Create requests, review carrier information, and respond to Approver requests.",
"Проверяйте документы и риски, запрашивайте сведения и фиксируйте решение.":"Review documents and risks, request information, and record a decision.",
"Управляйте демонстрационными ролями, настройками и журналом действий.":"Manage demo roles, settings, and the activity log.",
"Последние заявки":"Recent requests",
"Последние проверки перевозчиков и грузов":"Recent carrier and cargo reviews",
"Риск груза":"Cargo risk",
"По демонстрационным правилам каталога":"Based on demo catalog rules",
"Высокая ликвидность":"High liquidity",
"Средний уровень риска":"Medium risk",
"Низкий уровень риска":"Low risk",
"Ликвидность определяется внутренними правилами, а не рыночной оценкой стоимости.":"Liquidity is determined by internal rules, not a market valuation.",
"Активные интеграции":"Active integrations",
"Не настроены":"Not configured",
"Требуется настройка":"Setup required",
"Источники проверки":"Verification sources",
"Настроить источники":"Configure sources",
"НДС / VIES":"VAT / VIES",
"Официальная проверка EU VAT номера":"Official EU VAT number check",
"Реестры компаний":"Company registers",
"Юридический статус компании":"Company legal status",
"Проверка домена":"Domain check",
"Санкционные списки":"Sanctions lists",
"Проверка по спискам ЕС и OFAC":"Screen against EU and OFAC lists",
"Лицензии и страховка":"Licenses and insurance",
"Транспортные документы":"Transport documents",
"Подключено":"Connected",
"Запланировано":"Planned",
"Матрица автоматизации регламента":"Procedure automation matrix",
"Сопоставление требований HEG 01-2017 и предложенных изменений с функциями портала.":"Mapping HEG 01-2017 requirements and proposed changes to portal features.",
"Требование регламента и функция портала":"Procedure requirement and portal feature",
"Черновая карта автоматизации. Эта страница не выполняет реальные проверки.":"Draft automation map. This page does not perform live checks.",
"Черновик":"Draft",
"Требование":"Requirement",
"Как работает портал":"How the portal works",
"Режим":"Mode",
"Действия сотрудника":"Staff action",
"Доверенные транспортные биржи":"Trusted freight exchanges",
"Доверенными считаются только TimoCom, Trans.eu и Teleroute.":"Only TimoCom, Trans.eu, and Teleroute are considered trusted.",
"Правило + подтверждение":"Rule + confirmation",
"Категории перевозчиков A1–A3 / B1–B3":"Carrier categories A1–A3 / B1–B3",
"Выбрать категорию и показать соответствующий список проверок.":"Select a category and show the matching checklist.",
"При поддержке правил":"Rule-supported",
"Критерии крупного перевозчика":"Large carrier criteria",
"Проверить возраст профиля, число сотрудников, отзывы, автопарк и финансовую отчётность по утверждённым порогам.":"Check profile age, staff count, reviews, fleet, and financial statements against approved thresholds.",
"Частично автоматически":"Partially automated",
"Основной пакет документов":"Core document pack",
"Транспортная лицензия, страховка CMR, подтверждение оплаты страховой премии, подписанный и заверенный CAF.":"Transport license, CMR insurance, proof of premium payment, and signed and stamped CAF.",
"Распознавание документов запланировано":"Document recognition planned",
"Страховой лимит":"Insurance limit",
"Стандартный минимум — €300 000. Меньший лимит требует отдельного согласования и фиксации причины.":"The standard minimum is €300,000. A lower limit requires separate approval and a recorded reason.",
"Сверка регистрационных номеров ТС":"Vehicle registration cross-check",
"Сопоставить номера тягача и прицепа в регистрационных документах со страховым полисом.":"Compare tractor and trailer registration numbers in vehicle records with the insurance policy.",
"Распознавание + проверка":"Recognition + review",
"Страны повышенного риска":"High-risk countries",
"Применить согласованный список стран и назначить расширенную проверку.":"Apply the approved country list and require enhanced review.",
"Груз повышенного риска ≥ €100 000":"High-risk cargo threshold ≥ €100,000",
"Запустить дополнительные проверки. Для других валют нужен настроенный курс пересчёта.":"Run additional checks. Other currencies require a configured exchange rate.",
"Контрольный звонок, сайт и отзывы":"Verification call, website, and reviews",
"Создавать задачи и требовать результат или подтверждение. Не выдумывать итоги проверки.":"Create tasks and require a result or evidence. Do not invent check outcomes.",
"Проверка сотрудником":"Staff review",
"Окончательное решение":"Final decision",
"Руководитель отдела или заместитель одобряет, отклоняет либо возвращает заявку с указанием причины.":"The department head or deputy approves, rejects, or returns the request with a reason.",
"Решение сотрудника":"Staff decision",
"Срок действия и повторная проверка":"Expiry and re-check",
"Напоминать об истечении документов и повторно запускать проверку после существенных изменений.":"Notify when documents expire and repeat checks after material changes.",
"Мои заявки":"My requests",
"Заявки на согласование":"Requests for approval",
"Создавайте и сопровождайте свои заявки.":"Create and manage your requests.",
"Здесь показаны заявки, ожидающие проверки и решения.":"Requests awaiting review and a decision are shown here.",
"Администратор видит все демонстрационные заявки и журнал.":"The administrator can see all demo requests and the activity log.",
"Справочник перевозчиков":"Carrier directory",
"Демо-профили перевозчиков сформированы из вымышленных заявок.":"Demo carrier profiles are based on fictional requests.",
"Оценки ниже приведены для демонстрации и не являются вероятностью мошенничества.":"The scores below are for demonstration and are not fraud probabilities.",
"Идентификация и соответствие требованиям":"Identity and compliance",
"Стоимость и возможность перепродажи":"Value and resale potential",
"Уверенность оценки":"Assessment confidence",
"Требуется калибровка":"Calibration required",
"Проверки в реальном времени":"Real-time checks",
"Источники не подключены":"Sources are not connected",
"Реестр проверок":"Check register",
"Выберите строку, чтобы посмотреть демонстрационные показатели.":"Select a row to see demo indicators.",
"Официальные источники и состояние реальных подключений. Проверки сохраняют источник, дату и результат в заявке.":"Official sources and live connection status. Checks save the source, date, and result to the request.",
"Проверка статуса номера НДС в ЕС":"Check EU VAT number status",
"Официальный сервис VIES / согласованный API-адаптер":"Official VIES service / approved API adapter",
"Не подключено":"Not connected",
"Сверка польского номера KRS с записью компании":"Cross-check a Polish KRS number against the company record",
"Поиск польского перевозчика и транспортных разрешений":"Search Polish carriers and transport permits",
"Официальный сервис GITD. Для автоматического доступа нужен выданный GITD сертификат; до получения результата не имитируем.":"Official GITD service. Automated access requires a GITD-issued certificate; no result is simulated before access is granted.",
"Ожидает сертификат GITD":"Waiting for GITD certificate",
"NorthData · поиск компании":"NorthData · company search",
"Публичный поиск по названию или VAT доступен для ручной проверки":"Public name or VAT search is available for manual review",
"Открывает веб-поиск NorthData. Автоматический запрос в приложении требует официального API-доступа и ключа.":"Opens NorthData web search. Automated searches from the app require official API access and a key.",
"Дата регистрации домена, регистратор, DNS, MX, SPF и DMARC":"Domain registration date, registrar, DNS, MX, SPF, and DMARC",
"RDAP, DNS-резолвер и разрешённые провайдеры":"RDAP, DNS resolver, and approved providers",
"Официальные наборы данных или согласованный провайдер проверки":"Official data sets or an approved screening provider",
"Проверка разрешений и срока действия полиса":"Verify permits and policy validity",
"Национальные транспортные реестры и подтверждение страховщика":"National transport registers and insurer confirmation",
"Сводка подтверждённых данных и объяснение противоречий":"Summary of verified data and explanation of discrepancies",
"Согласованный корпоративный API ИИ, только на серверной стороне":"Approved corporate AI API, server-side only",
"Изменять настройки может только Admin в отдельной демонстрационной среде.":"Only Admin can change settings in the isolated demo environment.",
"Пользователи и роли":"Users and roles",
"Покажите руководству, какие действия доступны каждой стороне процесса.":"Show managers which actions are available to each role.",
"Сохранить роль":"Save role",
"Назначить роль":"Assign role",
"Нельзя удалить собственный аккаунт":"You cannot delete your own account",
"Активен":"Active",
"Ожидает":"Pending",
"Настройки рабочей области":"Workspace settings",
"Настройки прототипа и заметки по реализации.":"Prototype settings and implementation notes.",
"Аутентификация":"Authentication",
"Корпоративный вход через Microsoft Entra ID не подключён.":"Microsoft Entra ID sign-in is not connected.",
"Хранение данных":"Data storage",
"Контроль доступа":"Access control",
"ИЗМЕНЕНИЕ ЗАЯВКИ":"EDIT REQUEST",
"НОВАЯ ЗАЯВКА":"NEW REQUEST",
"Редактировать заявку":"Edit request",
"Код страны и номер":"Country code and number",
"Демо-номер клиента":"Demo client number",
"Например, KR DT 0058 / KR 0076 DT":"For example, KR DT 0058 / KR 0076 DT",
"ВЫСОКИЙ РИСК — нужны дополнительные проверки":"HIGH RISK — additional checks required",
"Не сработало":"Not triggered",
"Порог применяется к EUR":"Threshold applies to EUR",
"Сохранение…":"Saving…",
"Создание…":"Creating…",
"Выбран LAF: перед утверждением Admin / Manager должен поставить Manager Approval.":"LAF selected: Admin / Manager must set Manager Approval before approval.",
"Manager Approval подтверждён — можно вынести решение.":"Manager Approval confirmed — a decision can be made.",
"Обычная заявка: Approver может принять решение после проверки. Для LAF потребуется подтверждение Manager.":"Standard request: Approver can decide after review. LAF requires Manager confirmation.",
"Комментарий или недостающие сведения":"Comment or missing information",
"Сохранить ABONA и категорию":"Save ABONA and category",
"Сохранить Manager Approval":"Save Manager Approval",
"Проверка VIES…":"Checking VIES…",
"Действителен":"Valid",
"Не зарегистрирован":"Not registered",
"Нет результата":"No result",
"Поиск по VAT/NIP…":"Searching VAT/NIP…",
"Повторить поиск KRS по VAT/NIP":"Search KRS by VAT/NIP again",
"Запись найдена":"Record found",
"Номер не найден":"Number not found",
"Сохранить статус":"Save status",
"Компания / заявка":"Company / request",
"Номера ТС":"Vehicle numbers",
"Груз value":"Cargo value",
"Не указана":"Not specified",
"Отправление не указано":"Origin not specified",
"Назначение не указано":"Destination not specified",
"Отклонено":"Rejected",
"Manager Approval не подтверждён":"Manager Approval not confirmed",
"Подтверждено":"Confirmed",
"Критичных расхождений не найдено":"No critical discrepancies found",
"Обнаружены серьёзные несоответствия":"Serious discrepancies found",
"Найдены пункты для проверки":"Items requiring review found",
"Нужна ручная проверка":"Manual review required",
"Пункт проверки":"Check item",
"Действителен по VIES":"Valid according to VIES",
"Недействителен по VIES":"Invalid according to VIES",
"Запись не найдена":"Record not found",
"Нет ответа источника":"No response from source",
"Не проверялось":"Not checked",
"Проверка ещё не запускалась":"Check has not been started",
"Не удалось проверить документы.":"Document review failed.",
"Закрыть (Esc)":"Close (Esc)",
"AI проверяет документы…":"AI is reviewing documents…",
"Запустить AI-проверку документов":"Run AI document review",
"Статус LAF":"LAF status",
"Подтверждено на свой страх и риск":"Confirmed at own risk",
"Не указано в демо-записи":"Not specified in demo record",
"Сработало (EUR ≥ 100 000)":"Triggered (EUR ≥ 100,000)",
"Загруженных файлов пока нет. Выбранные в демо-документы сохраняются после сохранения заявки.":"No files uploaded yet. Files selected in the demo are saved when you save the request.",
"Демонстрационные правила; реальная проверка не выполнялась.":"Demo rules; no live verification was performed.",
"Возраст домена и DNS":"Domain age and DNS",
"Классификация груза":"Cargo classification",
"Только демонстрационное правило":"Demo rule only",
"Ручная проверка":"Manual review",
"Проверено":"Checked",
"Требуется проверка":"Review required",
"На согласовании":"Awaiting approval",
"Утверждено":"Approved",
"Недостающие сведения":"Information required",
"Ещё не проверено":"Not checked yet",
"Есть в ABONA":"Listed in ABONA",
"Нет в ABONA":"Not listed in ABONA",
"Не определена":"Not classified",
"A1 — постоянный партнёр":"A1 — regular partner",
"A2 — действующий нерегулярный перевозчик":"A2 — active occasional carrier",
"A3 — заблокирован / долго не работал":"A3 — blocked / inactive for a long time",
"B1 — крупный новый перевозчик":"B1 — large new carrier",
"B2 — средний стабильный перевозчик":"B2 — stable medium-sized carrier",
"B3 — небольшой / недавно созданный перевозчик":"B3 — small / recently established carrier",
"Автомобильный":"Road transport",
"Ещё не проверен":"Not checked yet",
"НДС (VAT) / VIES":"VAT / VIES",
"VIES: действителен":"VIES: valid",
"VIES: недействителен":"VIES: invalid",
"VIES: нет результата":"VIES: no result",
"Не проверено":"Not checked",
"Пользовательские вкладки":"Custom tabs",
"Добавьте до 12 вкладок из готовых безопасных шаблонов.":"Add up to 12 tabs from ready-made safe templates.",
"Название новой вкладки":"New tab name",
"Переместить выше":"Move up",
"Переместить ниже":"Move down",
"Скрыть":"Hide",
"Показать":"Show",
"Колонки заявок":"Request columns",
"Выберите столбцы для таблицы заявок. Минимум три колонки остаются включены.":"Choose the columns shown in the request table. At least three columns must remain enabled.",
"Дополнительные поля формы":"Additional form fields",
"Пользовательские поля будут сохраняться в данных заявки отдельно от системных значений.":"Custom fields are saved separately from system values in each request.",
"Новое поле":"New field",
"Страны перевозчиков":"Carrier countries",
"Все страны можно добавлять и убирать из формы заявки.":"Countries can be added to or removed from the request form.",
"Найти страну":"Find a country",
"Статусы проверки":"Review statuses",
"Изменения списка сохраняются для всей команды. Системные статусы первого этапа, Manager Approval и LAF защищены.":"Status changes are saved for the whole team. Core workflow, Manager Approval, and LAF statuses are protected.",
"Название нового статуса":"New status name",
"Меняйте список в форме Spediteur, уровень ликвидности и отметку дорогого груза.":"Edit the list shown to Spediteur, liquidity levels, and high-risk flags.",
"Новый товар":"New cargo item",
"Требуется оценка":"Assessment required",
"Закрыть предпросмотр":"Close preview",
"Предпросмотр":"Preview",
"Сохраняю…":"Saving…",
"Опубликовать изменения":"Publish changes",
"Стоимость":"Value",
"Компания":"Company",
"Отправление":"Origin",
"Назначение":"Destination",
"Дата":"Date",
"Документы для ручной проверки":"Documents for manual review",
"Решение Approver":"Approver decision",
"Запросить сведения":"Request information",
"Утвердить":"Approve",
"Отклонить":"Reject",
    "ДОСТУП К ПОРТАЛУ":"PORTAL ACCESS",
    "АККАУНТ СОЗДАН":"ACCOUNT CREATED",
    "EU НДС (VAT) Information Exchange System (VIES)":"EU VAT Information Exchange System (VIES)",
    "Проверки:":"Checks:"
  },
  pl: {
    "Обзор":"Przegląd","Заявки":"Wnioski","Проверки":"Kontrole","Управление ролями":"Zarządzanie rolami","Журнал действий":"Dziennik aktywności","Редактор портала":"Edytor portalu","Настройки":"Ustawienia","Постоянные перевозчики":"Stali przewoźnicy","МОИ СТРАНИЦЫ":"MOJE STRONY","Портал оценки рисков":"Portal oceny ryzyka","ТЕСТОВАЯ СРЕДА":"ŚRODOWISKO TESTOWE","Роль аккаунта":"Rola konta","Язык":"Język","Подождите…":"Proszę czekać…","Выйти":"Wyloguj",
    "Команда проверки перевозчиков":"Zespół weryfikacji przewoźników","Заявка добавлена:":"Wniosek dodano:","Тестовая среда":"Środowisko testowe","Демо-среда":"Środowisko demo","Нет активных интеграций":"Brak aktywnych integracji","Всего заявок":"Wszystkie wnioski","Требуют проверки":"Wymagają weryfikacji","Высокий риск груза":"Wysokie ryzyko ładunku","Новая заявка":"Nowy wniosek","Все заявки":"Wszystkie wnioski","Поиск компании, груза или номера заявки":"Szukaj firmy, ładunku lub numeru wniosku",
    "Данные перевозчика":"Dane przewoźnika","Название компании":"Nazwa firmy","Страна":"Kraj","Номер НДС (VAT)":"Numer VAT","Контактный e-mail":"Kontaktowy e-mail","ABONA и категория перевозчика":"ABONA i kategoria przewoźnika","Категория перевозчика":"Kategoria przewoźnika","Данные перевозки":"Dane przewozu","Регистрационные номера ТС":"Numery rejestracyjne pojazdów","Транспорт":"Transport","Откуда":"Skąd","Куда":"Dokąd","Примечания / номера ТС":"Uwagi / numery pojazdów",
    "Документы перевозчика":"Dokumenty przewoźnika","Добавьте файлы по разделам. Approver/Admin получат документы с указанной категорией, а AI получит все поддерживаемые файлы одним отчётом.":"Dodaj pliki według kategorii. Approver/Admin zobaczą kategorie, a AI sprawdzi wszystkie obsługiwane pliki w jednym raporcie.","Лицензия":"Licencja","Страховка + Оплата":"Ubezpieczenie + płatność","Страхование CMR/ответственности и подтверждение оплаты":"Ubezpieczenie CMR/OC i potwierdzenie płatności","Лицензия перевозчика и транспортные разрешения":"Licencja przewoźnika i zezwolenia transportowe","CAF-документ":"Dokument CAF","AI-анализ запускает Approver отдельно после получения заявки.":"Approver uruchamia analizę AI po otrzymaniu wniosku.","Удалить файл":"Usuń plik",
    "Данные груза":"Dane ładunku","Тип груза":"Rodzaj ładunku","Биржа груза":"Giełda transportowa","Стоимость груза":"Wartość ładunku","Валюта":"Waluta","Описание груза":"Opis ładunku","Комментарий Spediteur / описание груза":"Komentarz Spediteura / opis ładunku","Отмена":"Anuluj","Сохранить изменения":"Zapisz zmiany","Создать заявку":"Utwórz wniosek","Город и страна погрузки":"Miasto i kraj załadunku","Город и страна доставки":"Miasto i kraj dostawy","Ликвидность по каталогу":"Płynność według katalogu","Правило высокого риска":"Zasada wysokiego ryzyka","Режим проверки":"Tryb weryfikacji","Демо-режим":"Tryb demo","Не указано":"Nie podano","Скачать документ":"Pobierz dokument","Файл в демо-хранилище":"Plik w magazynie demo","Нет файла":"Brak pliku","Доступ к порталу":"Dostęp do portalu","Создать аккаунт":"Utwórz konto","Войти в портал":"Zaloguj się do portalu","Имя":"Imię i nazwisko","Пароль":"Hasło","Зарегистрироваться":"Zarejestruj się","Войти":"Zaloguj się","Ожидает назначения роли":"Oczekuje na przypisanie roli","Проверка НДС через VIES":"Weryfikacja VAT przez VIES","Проверить VAT в VIES":"Sprawdź VAT w VIES","Войдите под email и паролем своего аккаунта.":"Zaloguj się przy użyciu adresu e-mail i hasła.","Укажите рабочий email и придумайте пароль. После регистрации Admin назначит роль.":"Podaj służbowy adres e-mail i ustaw hasło. Admin przypisze rolę po rejestracji.","Письмо для подтверждения email пока не отправляется. Адрес появится в списке пользователей Admin, роль будет назначена после проверки.":"Wiadomość potwierdzająca e-mail nie jest jeszcze wysyłana. Admin może sprawdzić konto i przypisać rolę na liście użytkowników.","Ваш пароль":"Twoje hasło","Имя и фамилия":"Imię i nazwisko","Не менее 10 символов":"Co najmniej 10 znaków","Код первого Admin (только для первоначального администратора)":"Kod pierwszego Admina (tylko dla początkowego administratora)","Не нужен обычным пользователям":"Zwykli użytkownicy go nie potrzebują","Уже есть аккаунт? Войти":"Masz konto? Zaloguj się","Нет аккаунта? Зарегистрироваться":"Nie masz konta? Zarejestruj się","Закрыть":"Zamknij",
    "Не удалось загрузить настройки портала из D1.":"Nie udało się pobrać ustawień portalu z D1.",
    "Не удалось загрузить пользователей.":"Nie udało się pobrać użytkowników.",
    "Редактор доступен только администратору изолированной demo-среды.":"Edytor jest dostępny tylko dla administratora w odizolowanym środowisku demo.",
    "Черновик сохранён в общей D1. Он виден только в редакторе.":"Projekt zapisano we wspólnej bazie D1. Jest widoczny tylko w edytorze.",
    "Не удалось сохранить настройки.":"Nie udało się zapisać ustawień.",
    "Регистрация доступна только в изолированной demo-среде.":"Rejestracja jest dostępna tylko w odizolowanym środowisku demo.",
    "Аккаунт создан. Дождитесь назначения роли Admin.":"Konto utworzone. Poczekaj na przypisanie roli przez Admin.",
    "Не удалось отправить запрос доступа.":"Nie udało się wysłać prośby o dostęp.",
    "Роль сохранена в D1. Пользователь увидит её при следующем обновлении.":"Rola zapisana w D1. Użytkownik zobaczy ją po odświeżeniu.",
    "Не удалось сохранить заявку в D1.":"Nie udało się zapisać wniosku w D1.",
    "KRS не дал результата. Это не считается отрицательной проверкой.":"KRS nie zwrócił wyniku. Nie oznacza to negatywnej weryfikacji.",
    "VIES не дал результата. Это не считается отрицательной проверкой.":"VIES nie zwrócił wyniku. Nie oznacza to negatywnej weryfikacji.",
    "Оценка рисков":"Ocena ryzyka",
    "Каталог грузов":"Katalog ładunków",
    "Автоматизация регламента":"Automatyzacja procedur",
    "Язык интерфейса":"Język interfejsu",
    "Помощь":"Pomoc",
    "Наличие в ABONA":"Status w ABONA",
    "Экспедитор вручную выбирает «Есть в ABONA» или «Нет в ABONA». В рабочей версии фиксируются пользователь и время.":"Spedytor ręcznie wybiera „Jest w ABONA” lub „Brak w ABONA”. W wersji produkcyjnej zapisywany jest użytkownik i czas.",
    "Правило + согласование":"Zasada + akceptacja",
    "По правилам":"Według reguł",
    "Планируемая автоматизация":"Planowana automatyzacja",
    "Заявка сохранена. Изменения доступны команде проверки.":"Wniosek zapisano. Zmiany są dostępne dla zespołu weryfikacji.",
    "Статус ABONA записан вручную: ":"Status ABONA wpisany ręcznie: ",
    "Груз":"Ładunek",
    "Статус проверки":"Status kontroli",
    "Информация":"Informacje",
    "Действия":"Działania",
    "Фильтры":"Filtry",
    "Поиск":"Szukaj",
    "Сбросить":"Wyczyść",
    "Назад":"Wstecz",
    "Далее":"Dalej",
    "Выберите страну":"Wybierz kraj",
    "Сохранить":"Zapisz",
    "Добавить":"Dodaj",
    "Удалить":"Usuń",
    "Редактировать":"Edytuj",
    "Проверить":"Sprawdź",
    "Обновить":"Odśwież",
    "Все":"Wszystkie",
    "Статус не указан":"Nie podano statusu",
    "Заявка создана":"Wniosek utworzono",
    "В обработке":"W trakcie",
    "Документы":"Dokumenty",
    "Проверка документов":"Kontrola dokumentów",
    "Дата проверки":"Data kontroli",
    "Источник":"Źródło",
    "Результат":"Wynik",
    "Комментарий":"Komentarz",
    "Комментарии":"Komentarze",
    "Нет данных":"Brak danych",
    "Загрузка…":"Ładowanie…",
    "Выберите файл":"Wybierz plik",
    "Файл не выбран":"Nie wybrano pliku",
    "Загрузить документ":"Prześlij dokument",
    "Удалить документ":"Usuń dokument",
    "Компания не указана":"Nie podano firmy",
    "Не удалось выполнить проверку.":"Nie udało się wykonać kontroli.",
    "Сведения сохранены.":"Zapisano informacje.",
    "Страница автоматически обновит статус. Пока роль не назначена, доступ к заявкам закрыт.":"Strona odświeży się automatycznie. Dostęp do wniosków będzie dostępny po przypisaniu roli.",
    "Интеграции":"Integracje",
    "Каталог":"Katalog",
    "Информационная страница":"Strona informacyjna",
    "Название и главная страница":"Nazwa i strona główna",
    "Эти тексты увидят все участники после публикации.":"Wszyscy użytkownicy zobaczą ten tekst po publikacji.",
    "Редактор портала недоступен":"Edytor portalu jest niedostępny",
    "Информация из демонстрационной заявки":"Informacje z wniosku demo",
    "Риск перевозчика":"Ryzyko przewoźnika",
    "Статус":"Status",
    "Ожидается":"Oczekuje",
    "не указан":"nie podano",
    "нет результата":"brak wyniku",
    "Не запрашивался":"Nie żądano",
    "Официальный открытый API Министерства юстиции Польши; доступен Approver/Admin по номеру KRS":"Oficjalne otwarte API Ministerstwa Sprawiedliwości; dostępne dla Approver/Admin po numerze KRS",
    "KREPTD · лицензии перевозчика":"KREPTD · licencje przewoźnika",
    "Проверка санкционных списков":"Kontrola list sankcyjnych",
    "Проверка по официальным базам ЕС и OFAC":"Weryfikacja w oficjalnych bazach UE i OFAC",
    "Транспортная лицензия и страховка":"Licencja transportowa i ubezpieczenie",
    "Кто и когда создал заявку, запросил сведения или вынес решение. Реальные внешние проверки не выполняются.":"Kto i kiedy utworzył wniosek, poprosił o informacje lub podjął decyzję. Zewnętrzne kontrole nie są wykonywane.",
    "Демонстрационные заявки и история сохраняются в изолированной D1. Переключение ролей не является корпоративной авторизацией.":"Wnioski demo i historia są przechowywane w odizolowanej bazie D1. Zmiana roli nie jest uwierzytelnianiem firmowym.",
    "Не вводите на тестовом сайте реальные персональные, банковские данные, сведения о перевозчиках или грузах.":"Nie wpisuj prawdziwych danych osobowych, bankowych, przewoźników ani ładunków na stronie testowej.",
    "Правила оценки риска":"Zasady oceny ryzyka",
    "Перед рабочим использованием веса и категории необходимо утвердить и откалибровать.":"Wagi i kategorie należy zatwierdzić i skalibrować przed użyciem produkcyjnym.",
    "Например, Example Transport GmbH":"Na przykład Example Transport GmbH",
    "Вход выполнен. Дождитесь назначения роли Admin.":"Zalogowano. Poczekaj na przypisanie roli przez Admin.",
    "Не удалось войти.":"Nie udało się zalogować.",
    "Вы вышли из портала.":"Wylogowano z portalu.",
    "Назначать роли может Admin в демо-режиме.":"Tylko Admin może przypisywać role w trybie demo.",
    "Не удалось назначить роль.":"Nie udało się przypisać roli.",
    "Удалять участников может только Admin.":"Tylko Admin może usuwać członków.",
    "Нельзя удалить собственную учётную запись.":"Nie można usunąć własnego konta.",
    "Не удалось удалить участника.":"Nie udało się usunąć użytkownika.",
    "Достигнут лимит файлов для этого раздела.":"Osiągnięto limit plików w tej sekcji.",
    "Сохранение доступно в локальном демонстрационном режиме с включённой базой D1.":"Zapisywanie jest dostępne w trybie demo z włączoną bazą D1.",
    "Заявки создаёт Spediteur. Approver рассматривает отправленные заявки.":"Spediteur tworzy wnioski. Approver rozpatruje przesłane wnioski.",
    "Файлы должны быть непустыми и не больше 10 МБ каждый.":"Pliki nie mogą być puste ani większe niż 10 MB.",
    "Порог высокого риска не достигнут":"Nie osiągnięto progu wysokiej wartości",
    "Не выбран":"Nie wybrano",
    "VIES не ответил.":"Brak odpowiedzi z VIES.",
    "KRS не ответил.":"Brak odpowiedzi z KRS.",
    "ошибка загрузки":"błąd przesyłania",
    "Manager Approval может менять только Admin / Manager.":"Tylko Admin / Manager może zmieniać Manager Approval.",
    "Manager Approval снят и сохранён в D1 и журнале действий.":"Usunięto Manager Approval i zapisano zmianę w D1 oraz dzienniku aktywności.",
    "Не удалось сохранить Manager Approval.":"Nie udało się zapisać Manager Approval.",
    "Статус проверки сохранён в D1 и журнале действий.":"Status kontroli zapisano w D1 i dzienniku aktywności.",
    "Не удалось сохранить статус проверки.":"Nie udało się zapisać statusu kontroli.",
    "Изменения доступны только в демо-среде.":"Zmiany są dostępne tylko w środowisku demo.",
    "Статус ABONA и категория перевозчика сохранены. Изменение записано в журнал.":"Zapisano status ABONA i kategorię przewoźnika. Zmianę odnotowano w dzienniku.",
    "Не удалось сохранить ABONA и категорию.":"Nie udało się zapisać statusu ABONA i kategorii.",
    "Не удалось выполнить запрос KRS.":"Nie udało się wysłać zapytania do KRS.",
    "Не удалось выполнить запрос VIES.":"Nie udało się wysłać zapytania do VIES.",
    "Скачивать документы для ручной проверки могут Approver и Manager.":"Dokumenty do kontroli ręcznej mogą pobierać Approver i Manager.",
    "Не удалось скачать документ.":"Nie udało się pobrać dokumentu.",
    "Только Approver может принимать решения по заявке.":"Tylko Approver może podejmować decyzje dotyczące wniosku.",
    "Запрос недостающих сведений записан в журнал.":"Prośbę o brakujące informacje zapisano w dzienniku aktywności.",
    "Не удалось обновить статус заявки.":"Nie udało się zaktualizować statusu wniosku.",
    "Каталог грузов и оценка риска":"Katalog ładunków i ocena ryzyka",
"Журнал доказательств":"Dziennik dowodów",
"ЛОГИСТИЧЕСКИЙ ПОРТАЛ":"PORTAL LOGISTYCZNY",
"УПРАВЛЕНИЕ ЗАЯВКАМИ":"ZARZĄDZANIE WNIOSKAMI",
"АДМИНИСТРИРОВАНИЕ":"ADMINISTRACJA",
"СОГЛАСОВАНИЕ":"AKCEPTACJA",
"РАБОЧАЯ ОБЛАСТЬ":"OBSZAR ROBOCZY",
"ПРОВЕРКИ И АНАЛИТИКА":"KONTROLE I ANALITYKA",
"РАБОЧЕЕ МЕСТО SPEDITEUR":"OBSZAR PRACY SPEDITEUR",
"РАБОЧЕЕ МЕСТО APPROVER":"OBSZAR PRACY APPROVER",
"РАБОЧЕЕ МЕСТО ADMIN / MANAGER":"OBSZAR PRACY ADMIN / MANAGER",
"Заявки и статусы загружаются из общей D1 preview-базы":"Wnioski i statusy są pobierane ze wspólnej bazy preview D1",
"Эта версия показывает только доступные демонстрационные записи":"Ta wersja pokazuje tylko dostępne dane demonstracyjne",
"Последнее обновление не удалось":"Nie udało się odświeżyć danych",
"Устанавливается соединение с общей базой":"Łączenie ze wspólną bazą danych",
"Общие данные · синхронизация 7 сек":"Wspólne dane · synchronizacja co 7 s",
"Только чтение":"Tylko do odczytu",
"Нет связи с базой":"Brak połączenia z bazą",
"Подключение…":"Łączenie…",
"Прототип использует вымышленные данные. Реальные проверки не подключены.":"Prototyp używa fikcyjnych danych. Kontrole rzeczywiste nie są podłączone.",
"Мои заявки и перевозки":"Moje wnioski i przewozy",
"Очередь согласования":"Kolejka do zatwierdzenia",
"Панель Admin / Manager":"Panel Admin / Manager",
"Создавайте заявки, проверяйте данные перевозчика и отвечайте на запросы Approver.":"Twórz wnioski, sprawdzaj dane przewoźnika i odpowiadaj na prośby Approver.",
"Проверяйте документы и риски, запрашивайте сведения и фиксируйте решение.":"Sprawdzaj dokumenty i ryzyko, proś o informacje i zapisuj decyzje.",
"Управляйте демонстрационными ролями, настройками и журналом действий.":"Zarządzaj rolami demo, ustawieniami i dziennikiem aktywności.",
"Последние заявки":"Ostatnie wnioski",
"Последние проверки перевозчиков и грузов":"Ostatnie kontrole przewoźników i ładunków",
"Риск груза":"Ryzyko ładunku",
"По демонстрационным правилам каталога":"Według demonstracyjnych zasad katalogu",
"Высокая ликвидность":"Wysoka płynność",
"Средний уровень риска":"Średni poziom ryzyka",
"Низкий уровень риска":"Niski poziom ryzyka",
"Ликвидность определяется внутренними правилами, а не рыночной оценкой стоимости.":"Płynność określają zasady wewnętrzne, a nie wycena rynkowa.",
"Активные интеграции":"Aktywne integracje",
"Не настроены":"Nie skonfigurowano",
"Требуется настройка":"Wymagana konfiguracja",
"Источники проверки":"Źródła weryfikacji",
"Настроить источники":"Konfiguruj źródła",
"НДС / VIES":"VAT / VIES",
"Официальная проверка EU VAT номера":"Oficjalna weryfikacja numeru VAT UE",
"Реестры компаний":"Rejestry firm",
"Юридический статус компании":"Status prawny firmy",
"Проверка домена":"Kontrola domeny",
"Санкционные списки":"Listy sankcyjne",
"Проверка по спискам ЕС и OFAC":"Weryfikacja na listach UE i OFAC",
"Лицензии и страховка":"Licencje i ubezpieczenie",
"Транспортные документы":"Dokumenty transportowe",
"Подключено":"Połączono",
"Запланировано":"Planowane",
"Матрица автоматизации регламента":"Macierz automatyzacji procedur",
"Сопоставление требований HEG 01-2017 и предложенных изменений с функциями портала.":"Mapowanie wymagań HEG 01-2017 i proponowanych zmian na funkcje portalu.",
"Требование регламента и функция портала":"Wymagania procedury i funkcje portalu",
"Черновая карта автоматизации. Эта страница не выполняет реальные проверки.":"Projekt mapy automatyzacji. Ta strona nie wykonuje rzeczywistych kontroli.",
"Черновик":"Projekt",
"Требование":"Wymaganie",
"Как работает портал":"Jak działa portal",
"Режим":"Tryb",
"Действия сотрудника":"Działanie pracownika",
"Доверенные транспортные биржи":"Zaufane giełdy transportowe",
"Доверенными считаются только TimoCom, Trans.eu и Teleroute.":"Za zaufane uznaje się wyłącznie TimoCom, Trans.eu i Teleroute.",
"Правило + подтверждение":"Zasada + potwierdzenie",
"Категории перевозчиков A1–A3 / B1–B3":"Kategorie przewoźników A1–A3 / B1–B3",
"Выбрать категорию и показать соответствующий список проверок.":"Wybierz kategorię i wyświetl odpowiednią listę kontroli.",
"При поддержке правил":"Obsługa reguł",
"Критерии крупного перевозчика":"Kryteria dużego przewoźnika",
"Проверить возраст профиля, число сотрудников, отзывы, автопарк и финансовую отчётность по утверждённым порогам.":"Sprawdź wiek profilu, liczbę pracowników, opinie, flotę i sprawozdania finansowe według zatwierdzonych progów.",
"Частично автоматически":"Częściowo automatycznie",
"Основной пакет документов":"Podstawowy zestaw dokumentów",
"Транспортная лицензия, страховка CMR, подтверждение оплаты страховой премии, подписанный и заверенный CAF.":"Licencja transportowa, ubezpieczenie CMR, potwierdzenie opłacenia składki, podpisany i opieczętowany CAF.",
"Распознавание документов запланировано":"Rozpoznawanie dokumentów w planach",
"Страховой лимит":"Limit ubezpieczenia",
"Стандартный минимум — €300 000. Меньший лимит требует отдельного согласования и фиксации причины.":"Standardowe minimum to 300 000 €. Niższy limit wymaga osobnej akceptacji i zapisania uzasadnienia.",
"Сверка регистрационных номеров ТС":"Weryfikacja numerów rejestracyjnych pojazdów",
"Сопоставить номера тягача и прицепа в регистрационных документах со страховым полисом.":"Porównaj numery ciągnika i naczepy w dokumentach rejestracyjnych z polisą ubezpieczeniową.",
"Распознавание + проверка":"Rozpoznawanie + kontrola",
"Страны повышенного риска":"Kraje podwyższonego ryzyka",
"Применить согласованный список стран и назначить расширенную проверку.":"Zastosuj zatwierdzoną listę krajów i wymagaj rozszerzonej kontroli.",
"Груз повышенного риска ≥ €100 000":"Ładunek o wysokiej wartości ≥ 100 000 €",
"Запустить дополнительные проверки. Для других валют нужен настроенный курс пересчёта.":"Uruchom dodatkowe kontrole. Inne waluty wymagają skonfigurowanego kursu wymiany.",
"Контрольный звонок, сайт и отзывы":"Telefon weryfikacyjny, strona i opinie",
"Создавать задачи и требовать результат или подтверждение. Не выдумывать итоги проверки.":"Twórz zadania i wymagaj wyniku lub potwierdzenia. Nie wymyślaj wyników kontroli.",
"Проверка сотрудником":"Kontrola pracownika",
"Окончательное решение":"Decyzja końcowa",
"Руководитель отдела или заместитель одобряет, отклоняет либо возвращает заявку с указанием причины.":"Kierownik działu lub zastępca zatwierdza, odrzuca albo zwraca wniosek z podaniem przyczyny.",
"Решение сотрудника":"Decyzja pracownika",
"Срок действия и повторная проверка":"Termin ważności i ponowna kontrola",
"Напоминать об истечении документов и повторно запускать проверку после существенных изменений.":"Przypominaj o wygaśnięciu dokumentów i ponawiaj kontrolę po istotnych zmianach.",
"Мои заявки":"Moje wnioski",
"Заявки на согласование":"Wnioski do zatwierdzenia",
"Создавайте и сопровождайте свои заявки.":"Twórz i obsługuj swoje wnioski.",
"Здесь показаны заявки, ожидающие проверки и решения.":"Tutaj znajdują się wnioski oczekujące na kontrolę i decyzję.",
"Администратор видит все демонстрационные заявки и журнал.":"Administrator widzi wszystkie wnioski demo i dziennik aktywności.",
"Справочник перевозчиков":"Katalog przewoźników",
"Демо-профили перевозчиков сформированы из вымышленных заявок.":"Profile przewoźników demo utworzono na podstawie fikcyjnych wniosków.",
"Оценки ниже приведены для демонстрации и не являются вероятностью мошенничества.":"Poniższe oceny są demonstracyjne i nie określają prawdopodobieństwa oszustwa.",
"Идентификация и соответствие требованиям":"Identyfikacja i zgodność z wymaganiami",
"Стоимость и возможность перепродажи":"Wartość i możliwość odsprzedaży",
"Уверенность оценки":"Pewność oceny",
"Требуется калибровка":"Wymaga kalibracji",
"Проверки в реальном времени":"Kontrole w czasie rzeczywistym",
"Источники не подключены":"Źródła nie są podłączone",
"Реестр проверок":"Rejestr kontroli",
"Выберите строку, чтобы посмотреть демонстрационные показатели.":"Wybierz wiersz, aby zobaczyć wskaźniki demo.",
"Официальные источники и состояние реальных подключений. Проверки сохраняют источник, дату и результат в заявке.":"Oficjalne źródła i stan połączeń. Kontrole zapisują źródło, datę i wynik we wniosku.",
"Проверка статуса номера НДС в ЕС":"Sprawdzenie statusu numeru VAT UE",
"Официальный сервис VIES / согласованный API-адаптер":"Oficjalna usługa VIES / zatwierdzony adapter API",
"Не подключено":"Nie podłączono",
"Сверка польского номера KRS с записью компании":"Porównanie polskiego numeru KRS z wpisem firmy",
"Поиск польского перевозчика и транспортных разрешений":"Wyszukiwanie polskich przewoźników i zezwoleń transportowych",
"Официальный сервис GITD. Для автоматического доступа нужен выданный GITD сертификат; до получения результата не имитируем.":"Oficjalna usługa GITD. Dostęp automatyczny wymaga certyfikatu GITD; do tego czasu nie symulujemy wyników.",
"Ожидает сертификат GITD":"Oczekuje na certyfikat GITD",
"NorthData · поиск компании":"NorthData · wyszukiwanie firmy",
"Публичный поиск по названию или VAT доступен для ручной проверки":"Publiczne wyszukiwanie po nazwie lub VAT dostępne do ręcznej kontroli",
"Открывает веб-поиск NorthData. Автоматический запрос в приложении требует официального API-доступа и ключа.":"Otwiera wyszukiwarkę NorthData. Automatyczne wyszukiwanie w aplikacji wymaga oficjalnego dostępu API i klucza.",
"Дата регистрации домена, регистратор, DNS, MX, SPF и DMARC":"Data rejestracji domeny, rejestrator, DNS, MX, SPF i DMARC",
"RDAP, DNS-резолвер и разрешённые провайдеры":"RDAP, resolver DNS i zatwierdzeni dostawcy",
"Официальные наборы данных или согласованный провайдер проверки":"Oficjalne zestawy danych lub zatwierdzony dostawca weryfikacji",
"Проверка разрешений и срока действия полиса":"Weryfikacja zezwoleń i ważności polisy",
"Национальные транспортные реестры и подтверждение страховщика":"Krajowe rejestry transportowe i potwierdzenie ubezpieczyciela",
"Сводка подтверждённых данных и объяснение противоречий":"Podsumowanie potwierdzonych danych i wyjaśnienie rozbieżności",
"Согласованный корпоративный API ИИ, только на серверной стороне":"Zatwierdzone firmowe API AI, wyłącznie po stronie serwera",
"Изменять настройки может только Admin в отдельной демонстрационной среде.":"Ustawienia może zmieniać tylko Admin w odizolowanym środowisku demo.",
"Пользователи и роли":"Użytkownicy i role",
"Покажите руководству, какие действия доступны каждой стороне процесса.":"Pokaż kierownictwu, jakie działania są dostępne dla każdej roli.",
"Сохранить роль":"Zapisz rolę",
"Назначить роль":"Przypisz rolę",
"Нельзя удалить собственный аккаунт":"Nie można usunąć własnego konta",
"Активен":"Aktywny",
"Ожидает":"Oczekuje",
"Настройки рабочей области":"Ustawienia obszaru roboczego",
"Настройки прототипа и заметки по реализации.":"Ustawienia prototypu i uwagi dotyczące wdrożenia.",
"Аутентификация":"Uwierzytelnianie",
"Корпоративный вход через Microsoft Entra ID не подключён.":"Logowanie firmowe przez Microsoft Entra ID nie jest podłączone.",
"Хранение данных":"Przechowywanie danych",
"Контроль доступа":"Kontrola dostępu",
"ИЗМЕНЕНИЕ ЗАЯВКИ":"EDYCJA WNIOSKU",
"НОВАЯ ЗАЯВКА":"NOWY WNIOSEK",
"Редактировать заявку":"Edytuj wniosek",
"Код страны и номер":"Kod kraju i numer",
"Демо-номер клиента":"Demonstracyjny numer klienta",
"Например, KR DT 0058 / KR 0076 DT":"Na przykład KR DT 0058 / KR 0076 DT",
"ВЫСОКИЙ РИСК — нужны дополнительные проверки":"WYSOKIE RYZYKO — wymagane dodatkowe kontrole",
"Не сработало":"Nie uruchomiono",
"Порог применяется к EUR":"Próg dotyczy EUR",
"Сохранение…":"Zapisywanie…",
"Создание…":"Tworzenie…",
"Выбран LAF: перед утверждением Admin / Manager должен поставить Manager Approval.":"Wybrano LAF: przed zatwierdzeniem Admin / Manager musi ustawić Manager Approval.",
"Manager Approval подтверждён — можно вынести решение.":"Manager Approval potwierdzono — można podjąć decyzję.",
"Обычная заявка: Approver может принять решение после проверки. Для LAF потребуется подтверждение Manager.":"Zwykły wniosek: Approver może zdecydować po weryfikacji. LAF wymaga potwierdzenia Managera.",
"Комментарий или недостающие сведения":"Komentarz lub brakujące informacje",
"Сохранить ABONA и категорию":"Zapisz status ABONA i kategorię",
"Сохранить Manager Approval":"Zapisz Manager Approval",
"Проверка VIES…":"Sprawdzanie VIES…",
"Действителен":"Ważny",
"Не зарегистрирован":"Niezarejestrowany",
"Нет результата":"Brak wyniku",
"Поиск по VAT/NIP…":"Wyszukiwanie VAT/NIP…",
"Повторить поиск KRS по VAT/NIP":"Ponów wyszukiwanie KRS po VAT/NIP",
"Запись найдена":"Znaleziono wpis",
"Номер не найден":"Nie znaleziono numeru",
"Сохранить статус":"Zapisz status",
"Компания / заявка":"Firma / wniosek",
"Номера ТС":"Numery pojazdów",
"Груз value":"Wartość ładunku",
"Не указана":"Nie podano",
"Отправление не указано":"Nie podano miejsca odbioru",
"Назначение не указано":"Nie podano miejsca dostawy",
"Отклонено":"Odrzucono",
"Manager Approval не подтверждён":"Nie potwierdzono Manager Approval",
"Подтверждено":"Potwierdzono",
"Критичных расхождений не найдено":"Nie znaleziono krytycznych rozbieżności",
"Обнаружены серьёзные несоответствия":"Wykryto poważne niezgodności",
"Найдены пункты для проверки":"Znaleziono elementy do sprawdzenia",
"Нужна ручная проверка":"Wymagana kontrola ręczna",
"Пункт проверки":"Element kontroli",
"Действителен по VIES":"Ważny według VIES",
"Недействителен по VIES":"Nieważny według VIES",
"Запись не найдена":"Nie znaleziono wpisu",
"Нет ответа источника":"Brak odpowiedzi ze źródła",
"Не проверялось":"Nie sprawdzono",
"Проверка ещё не запускалась":"Kontrola nie została jeszcze uruchomiona",
"Не удалось проверить документы.":"Nie udało się sprawdzić dokumentów.",
"Закрыть (Esc)":"Zamknij (Esc)",
"AI проверяет документы…":"AI sprawdza dokumenty…",
"Запустить AI-проверку документов":"Uruchom kontrolę dokumentów przez AI",
"Статус LAF":"Status LAF",
"Подтверждено на свой страх и риск":"Potwierdzono na własne ryzyko",
"Не указано в демо-записи":"Nie podano w danych demo",
"Сработало (EUR ≥ 100 000)":"Uruchomiono (EUR ≥ 100 000)",
"Загруженных файлов пока нет. Выбранные в демо-документы сохраняются после сохранения заявки.":"Nie przesłano jeszcze plików. Pliki wybrane w wersji demo są zapisywane razem z wnioskiem.",
"Демонстрационные правила; реальная проверка не выполнялась.":"Zasady demonstracyjne; nie wykonano rzeczywistej kontroli.",
"Возраст домена и DNS":"Wiek domeny i DNS",
"Классификация груза":"Klasyfikacja ładunku",
"Только демонстрационное правило":"Tylko reguła demonstracyjna",
"Ручная проверка":"Kontrola ręczna",
"Проверено":"Sprawdzono",
"Требуется проверка":"Wymaga kontroli",
"На согласовании":"Oczekuje na zatwierdzenie",
"Утверждено":"Zatwierdzono",
"Недостающие сведения":"Brakujące informacje",
"Ещё не проверено":"Jeszcze nie sprawdzono",
"Есть в ABONA":"Jest w ABONA",
"Нет в ABONA":"Brak w ABONA",
"Не определена":"Nie określono",
"A1 — постоянный партнёр":"A1 — stały partner",
"A2 — действующий нерегулярный перевозчик":"A2 — aktywny przewoźnik okazjonalny",
"A3 — заблокирован / долго не работал":"A3 — zablokowany / długo nieaktywny",
"B1 — крупный новый перевозчик":"B1 — duży nowy przewoźnik",
"B2 — средний стабильный перевозчик":"B2 — stabilny przewoźnik średniej wielkości",
"B3 — небольшой / недавно созданный перевозчик":"B3 — mały / niedawno założony przewoźnik",
"Автомобильный":"Drogowy",
"Ещё не проверен":"Jeszcze nie sprawdzono",
"НДС (VAT) / VIES":"VAT / VIES",
"VIES: действителен":"VIES: ważny",
"VIES: недействителен":"VIES: nieważny",
"VIES: нет результата":"VIES: brak wyniku",
"Не проверено":"Nie sprawdzono",
"Пользовательские вкладки":"Niestandardowe karty",
"Добавьте до 12 вкладок из готовых безопасных шаблонов.":"Dodaj maksymalnie 12 kart z gotowych, bezpiecznych szablonów.",
"Название новой вкладки":"Nazwa nowej karty",
"Переместить выше":"Przenieś wyżej",
"Переместить ниже":"Przenieś niżej",
"Скрыть":"Ukryj",
"Показать":"Pokaż",
"Колонки заявок":"Kolumny wniosków",
"Выберите столбцы для таблицы заявок. Минимум три колонки остаются включены.":"Wybierz kolumny tabeli wniosków. Co najmniej trzy kolumny muszą pozostać włączone.",
"Дополнительные поля формы":"Dodatkowe pola formularza",
"Пользовательские поля будут сохраняться в данных заявки отдельно от системных значений.":"Pola niestandardowe są zapisywane w danych wniosku oddzielnie od pól systemowych.",
"Новое поле":"Nowe pole",
"Страны перевозчиков":"Kraje przewoźników",
"Все страны можно добавлять и убирать из формы заявки.":"Kraje można dodawać do formularza i z niego usuwać.",
"Найти страну":"Znajdź kraj",
"Статусы проверки":"Statusy kontroli",
"Изменения списка сохраняются для всей команды. Системные статусы первого этапа, Manager Approval и LAF защищены.":"Zmiany listy są zapisywane dla całego zespołu. Podstawowe statusy, Manager Approval i LAF są chronione.",
"Название нового статуса":"Nazwa nowego statusu",
"Меняйте список в форме Spediteur, уровень ликвидности и отметку дорогого груза.":"Edytuj listę w formularzu Spediteur, poziom płynności i oznaczenie wysokiej wartości.",
"Новый товар":"Nowy towar",
"Требуется оценка":"Wymaga oceny",
"Закрыть предпросмотр":"Zamknij podgląd",
"Предпросмотр":"Podgląd",
"Сохраняю…":"Zapisywanie…",
"Опубликовать изменения":"Opublikuj zmiany",
"Стоимость":"Wartość",
"Компания":"Firma",
"Отправление":"Miejsce odbioru",
"Назначение":"Miejsce dostawy",
"Дата":"Data",
"Документы для ручной проверки":"Dokumenty do kontroli ręcznej",
"Решение Approver":"Decyzja Approver",
"Запросить сведения":"Poproś o informacje",
"Утвердить":"Zatwierdź",
"Отклонить":"Odrzuć",
    "ДОСТУП К ПОРТАЛУ":"DOSTĘP DO PORTALU",
    "АККАУНТ СОЗДАН":"KONTO UTWORZONE",
    "EU НДС (VAT) Information Exchange System (VIES)":"Unijny System Wymiany Informacji o VAT (VIES)",
    "Проверки:":"Kontrole:"
  }
};
function translateDictionaryText(text: string, dictionary: Record<string, string>): string | undefined {
  if (dictionary[text]) return dictionary[text];
  let translated = text;
  const entries = Object.entries(dictionary).filter(([source]) => source.length >= 3).sort((a,b) => b[0].length-a[0].length);
  for (const [source, target] of entries) {
    const escaped = source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    translated = translated.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "giu"), target);
  }
  return translated === text ? undefined : translated;
}
function translateDynamicText(text: string, language: PortalLanguage): string | undefined {
  const patterns: Array<[RegExp, (match: RegExpMatchArray) => string]> = language === "en" ? [
    [/^Admin назначил вам роль (.+)\. Роль сохранена в D1\.$/, m => `Admin assigned you the role ${m[1]}. Role saved in D1.`],
    [/^Аккаунт создан\. Вы вошли как (.+)\.$/, m => `Account created. You are signed in as ${m[1]}.`],
    [/^Вы вошли как (.+)\.$/, m => `You are signed in as ${m[1]}.`],
    [/^Удалить участника (.+)\? Его сеансы завершатся\. Связанные заявки и журнал действий сохранятся\.$/, m => `Remove member ${m[1]}? Their sessions will end. Related requests and activity history will be retained.`],
    [/^Аккаунт (.+) удалён\. Связанные заявки и журнал действий сохранены\.$/, m => `Account ${m[1]} removed. Related requests and activity history were retained.`],
    [/^Статус ABONA записан вручную: (.+)$/, m => `ABONA status entered manually: ${m[1]}`],
    [/^Документ «(.+)» скачан для ручной проверки\.$/, m => `Document “${m[1]}” downloaded for manual review.`],
    [/^Детали заявки (.+)$/, m => `Request details: ${m[1]}`],
    [/^Демо-роль для (.+)$/, m => `Demo role for ${m[1]}`],
    [/^Заявка сохранена\. Изменения доступны команде проверки\.(.*)$/, m => `Request saved. Changes are available to the review team.${m[1].replace("Проверки:", "Checks:")}`]
  ] : [
    [/^Admin назначил вам роль (.+)\. Роль сохранена в D1\.$/, m => `Admin przypisał Ci rolę ${m[1]}. Rolę zapisano w D1.`],
    [/^Аккаунт создан\. Вы вошли как (.+)\.$/, m => `Konto utworzone. Zalogowano jako ${m[1]}.`],
    [/^Вы вошли как (.+)\.$/, m => `Zalogowano jako ${m[1]}.`],
    [/^Удалить участника (.+)\? Его сеансы завершатся\. Связанные заявки и журнал действий сохранятся\.$/, m => `Usunąć użytkownika ${m[1]}? Jego sesje zostaną zakończone. Powiązane wnioski i historia aktywności pozostaną.`],
    [/^Аккаунт (.+) удалён\. Связанные заявки и журнал действий сохранены\.$/, m => `Konto ${m[1]} usunięto. Powiązane wnioski i historia aktywności zostały zachowane.`],
    [/^Статус ABONA записан вручную: (.+)$/, m => `Status ABONA wpisany ręcznie: ${m[1]}`],
    [/^Документ «(.+)» скачан для ручной проверки\.$/, m => `Dokument „${m[1]}” pobrano do kontroli ręcznej.`],
    [/^Детали заявки (.+)$/, m => `Szczegóły wniosku: ${m[1]}`],
    [/^Демо-роль для (.+)$/, m => `Rola demo dla ${m[1]}`],
    [/^Заявка сохранена\. Изменения доступны команде проверки\.(.*)$/, m => `Wniosek zapisano. Zmiany są dostępne dla zespołu weryfikacji.${m[1].replace("Проверки:", "Kontrole:")}`]
  ];
  for (const [pattern, render] of patterns) {
    const match = text.match(pattern);
    if (match) return render(match);
  }
  return undefined;
}

function localizeNode(node: React.ReactNode, language: PortalLanguage): React.ReactNode {
  if (language === "ru") return node;
  const dictionary = interfaceTranslations[language];
  const countries = getCountryLocalizer(language);
  return Children.map(node, child => {
    if (typeof child === "string") {
      const trimmed = child.trim();
      const required = trimmed.endsWith(" *");
      const key = required ? trimmed.slice(0, -2) : trimmed;
      let translated = translateDictionaryText(key, dictionary) || translateDynamicText(key, language) || "";
      if (!translated) translated = countries.byName.get(trimmed) || countries.replace(child);
      const leading = child.slice(0, child.length - child.trimStart().length);
      const trailing = child.slice(child.trimEnd().length);
      return translated === child ? child : leading + translated + (required ? " *" : "") + trailing;
    }
    if (!isValidElement(child)) return child;
    const props = child.props as { children?: React.ReactNode; placeholder?: string; title?: string; "aria-label"?: string; value?: unknown };
    const translatedProps: Record<string, string> = {};
    for (const key of ["placeholder", "title", "aria-label"] as const) {
      const value = props[key];
      if (value && dictionary[value]) translatedProps[key] = dictionary[value];
    }
    let localizedChildren = localizeNode(props.children, language);
    if (child.type === "option" && typeof props.value === "string" && /^[A-Z]{2}$/.test(props.value)) {
      localizedChildren = countries.byCode.get(props.value) || localizedChildren;
    } else if (child.type === "option" && typeof props.value === "string") {
      const code = countryCodes.find(code => countryNames.of(code) === props.value);
      if (code) localizedChildren = countries.byCode.get(code) || localizedChildren;
    }
    return cloneElement(child, translatedProps, localizedChildren);
  });
}


const abonaStatuses = ["Ещё не проверено", "Есть в ABONA", "Нет в ABONA"] as const;
type AbonaStatus = typeof abonaStatuses[number];
const carrierCategories = ["Не определена", "A1 — постоянный партнёр", "A2 — действующий нерегулярный перевозчик", "A3 — заблокирован / долго не работал", "B1 — крупный новый перевозчик", "B2 — средний стабильный перевозчик", "B3 — небольшой / недавно созданный перевозчик"] as const;
type CarrierCategory = typeof carrierCategories[number];

function Pill({ children, tone = "neutral" }: { children: React.ReactNode; tone?: string }) { return <span className={`pill ${tone}`}>{children}</span>; }
function RiskBar({ score }: { score: number }) { return <div className="riskbar"><span className={band(score)} style={{ width: `${score}%` }} /></div>; }
function Portal() {
  const [rows, setRows] = useState(initialRows);
  const [role, setRole] = useState<DemoRole>("Spediteur");
  const [language, setLanguage] = useState<PortalLanguage>("ru");
  const [canWrite, setCanWrite] = useState(false);
  const [auditEvents, setAuditEvents] = useState<AuditEntry[]>([]);
  const [teamUsers, setTeamUsers] = useState<Array<{ id: string; name: string; email: string; role: DemoRole }>>([
    { id: "demo-spediteur", name: "Demo Spediteur", email: "spediteur@example.invalid", role: "Spediteur" },
    { id: "demo-approver", name: "Demo Approver", email: "approver@example.invalid", role: "Approver" },
    { id: "demo-admin", name: "Demo Admin", email: "admin@example.invalid", role: "Admin" },
  ]);
  const [portalUsers, setPortalUsers] = useState<PortalUser[]>([]);
  const [portalIdentity, setPortalIdentity] = useState<PortalUser | null>(null);
  const [joinName, setJoinName] = useState("");
  const [joinEmail, setJoinEmail] = useState("");
  const [joinPassword, setJoinPassword] = useState("");
  const [joinBootstrapSecret, setJoinBootstrapSecret] = useState("");
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [joining, setJoining] = useState(false);
  const [roleDrafts, setRoleDrafts] = useState<Record<string, DemoRole>>({});
  const [page, setPage] = useState("Обзор");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("Все заявки");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selected, setSelected] = useState<RequestRow | null>(null);
  const [aiCheckingIds, setAiCheckingIds] = useState<Set<string>>(() => new Set());
  const updateAiChecking = (requestId: string, checking: boolean) => setAiCheckingIds(current => { const next = new Set(current); if (checking) next.add(requestId); else next.delete(requestId); return next; });
  const [notice, setNotice] = useState("");
  const [company, setCompany] = useState("");
  const [vat, setVat] = useState("");
  const [email, setEmail] = useState("");
  const [registeredAddress, setRegisteredAddress] = useState("");
  const [insurancePolicyNumber, setInsurancePolicyNumber] = useState("");
  const [insuranceValidUntil, setInsuranceValidUntil] = useState("");
  const [insuranceCoverage, setInsuranceCoverage] = useState("");
  const [licenseNumber, setLicenseNumber] = useState("");
  const [licenseValidUntil, setLicenseValidUntil] = useState("");
  const [trustedCarrierNotice, setTrustedCarrierNotice] = useState("");
  const [trustedCarrierMatchedVat, setTrustedCarrierMatchedVat] = useState("");
  const [trustedCarrierCountryCode, setTrustedCarrierCountryCode] = useState("");
  const [trustedCarrierProfile, setTrustedCarrierProfile] = useState<TrustedCarrierProfile | null>(null);
  const trustedCarrierLookupSequence = useRef(0);
  const [country, setCountry] = useState("Польша");
  const [goods, setGoods] = useState("Медная стружка");
  const [freightExchange, setFreightExchange] = useState<"Timocom" | "Trans.eu" | "Teleroute">("Timocom");
  const [description, setDescription] = useState("");
  const [vehicle, setVehicle] = useState("");
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [transportCountry, setTransportCountry] = useState("Словения");
  const [transport, setTransport] = useState("Автомобильный");
  const [liefNr, setLiefNr] = useState("");
  const [lafStatus, setLafStatus] = useState("Ещё не проверен");
  const [remarks, setRemarks] = useState("");
  const [attachments, setAttachments] = useState<string[]>([]);
  const [files, setFiles] = useState<Array<{ file: File; category: DocumentCategory }>>([]);
  const [lafRequested, setLafRequested] = useState(false);
  const [abonaStatus, setAbonaStatus] = useState<AbonaStatus>("Ещё не проверено");
  const [carrierCategory, setCarrierCategory] = useState<CarrierCategory>("Не определена");
  const [value, setValue] = useState("50000");
  const [currency, setCurrency] = useState("EUR");
  const [busy, setBusy] = useState(false);
  const [checkedRow, setCheckedRow] = useState("CR-2026-0148");
  const [syncState, setSyncState] = useState<"connecting" | "connected" | "readonly" | "error">("connecting");
  const [portalConfig, setPortalConfig] = useState<PortalConfig>(defaultPortalConfig);
  const [portalConfigDraft, setPortalConfigDraft] = useState<PortalConfig>(defaultPortalConfig);
  const [portalSettingsBusy, setPortalSettingsBusy] = useState(false);
  const [portalSettingsNotice, setPortalSettingsNotice] = useState("");
  const [customFormValues, setCustomFormValues] = useState<Record<string,string>>({});
  useEffect(() => { const saved = window.localStorage.getItem("portal-language"); if (saved === "ru" || saved === "en" || saved === "pl") setLanguage(saved); }, []);
  useEffect(() => { document.documentElement.lang = language; document.title = language === "en" ? "Carrier and cargo risk portal | Preview" : language === "pl" ? "Portal oceny ryzyka przewoźników i ładunków | Podgląd" : "Портал оценки рисков перевозчиков и грузов | Тестовая среда"; }, [language]);
  useEffect(() => {
    if (language === "ru") return;
    const dictionary = interfaceTranslations[language];
    const countries = getCountryLocalizer(language);
    const localizeText = (raw: string) => {
      const leading = raw.slice(0, raw.length - raw.trimStart().length);
      const trailing = raw.slice(raw.trimEnd().length);
      const trimmed = raw.trim();
      if (!trimmed) return raw;
      const required = trimmed.endsWith(" *");
      const key = required ? trimmed.slice(0, -2) : trimmed;
      const direct = translateDictionaryText(key, dictionary) || translateDynamicText(key, language);
      const translated = direct ? direct + (required ? " *" : "") : countries.byName.get(trimmed) || countries.replace(raw);
      return direct || translated !== raw ? leading + translated + trailing : raw;
    };
    const translate = (root: Node) => {
      if (root.nodeType === Node.TEXT_NODE) {
        const value = root.nodeValue;
        if (value) {
          const next = localizeText(value);
          if (next !== value) root.nodeValue = next;
        }
        return;
      }
      if (root.nodeType === Node.ELEMENT_NODE) {
        const element = root as Element;
        for (const attribute of ["placeholder", "title", "aria-label", "alt"]) {
          const value = element.getAttribute(attribute);
          if (value) {
            const next = localizeText(value);
            if (next !== value) element.setAttribute(attribute, next);
          }
        }
      }
      for (const child of root.childNodes) translate(child);
    };
    translate(document.body);
    const pending = new Set<Node>();
    let scheduled = false;
    const observer = new MutationObserver(records => {
      for (const record of records) {
        if (record.type === "attributes" || record.type === "characterData") pending.add(record.target);
        else for (const added of record.addedNodes) pending.add(added);
      }
      if (scheduled || !pending.size) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        const nodes = [...pending];
        pending.clear();
        for (const node of nodes) if (node.isConnected) translate(node);
      });
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["placeholder", "title", "aria-label", "alt"] });
    return () => { observer.disconnect(); pending.clear(); };
  }, [language]);
  function changeLanguage(next: PortalLanguage) { setLanguage(next); window.localStorage.setItem("portal-language", next); }
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const result = await listRequests();
        if (!active) return;
        const sharedRows = result.requests as unknown as RequestRow[];
        setCanWrite(result.canWrite);
        setRows(sharedRows);
        setAuditEvents(result.events as AuditEntry[]);
        setSelected(current => current ? sharedRows.find(row => row.id === current.id) || current : current);
        setSyncState(result.canWrite ? "connected" : "readonly");
      } catch {
        if (active) setSyncState("error");
      }
    };
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 7000);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [portalIdentity?.id, portalIdentity?.role]);
  useEffect(() => {
    if (!canWrite) return;
    let active = true;
    const refreshSettings = async () => {
      try {
        const settings = await getPortalSettings();
        if (active) {
          setPortalConfig(settings.published as PortalConfig);
          if (page !== "Редактор портала") setPortalConfigDraft(settings.draft as PortalConfig);
        }
      } catch { if (active) setPortalSettingsNotice("Не удалось загрузить настройки портала из D1."); }
    };
    void refreshSettings();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refreshSettings(); }, 7000);
    return () => { active = false; window.clearInterval(timer); };
  }, [canWrite, page]);
  useEffect(() => {
    if (!canWrite) return;
    void getPortalUser().then(result => {
      if (result.user) {
        const user = result.user as PortalUser;
        setPortalIdentity(user);
        if (user.role) setRole(user.role);
      }
    }).catch(() => undefined);
  }, [canWrite]);
  useEffect(() => {
    if (!canWrite || role !== "Admin" || page !== "Управление ролями") return;
    void listPortalUsers({ data: { actorRole: "Admin" } }).then(result => setPortalUsers(result.users as PortalUser[])).catch(error => setNotice(error instanceof Error ? error.message : "Не удалось загрузить пользователей."));
  }, [canWrite, role, page]);
  useEffect(() => {
    if (!canWrite || !portalIdentity || portalIdentity.status !== "pending") return;
    const timer = window.setInterval(() => {
      void getPortalUser().then(result => {
        if (result.user) {
          const updated = result.user as PortalUser;
          setPortalIdentity(updated);
          if (updated.status === "active" && updated.role) {
            setRole(updated.role);
            setNotice(`Admin назначил вам роль ${updated.role}. Роль сохранена в D1.`);
          }
        }
      }).catch(() => undefined);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [canWrite, portalIdentity?.id, portalIdentity?.status, portalIdentity?.role]);
  const selectedCargoRule = portalConfig.cargoRules.find(rule => rule.name === goods);
  const liquidity = selectedCargoRule?.liquidity || "Unknown";
  const roleRows = role === "Spediteur" ? rows.filter(r => !r.createdByRole || r.createdByRole === "Spediteur") : role === "Approver" ? rows.filter(r => ["На согласовании", "Утверждено"].includes(r.status)) : rows;
  const visible = roleRows.filter(r => `${r.company} ${r.goods} ${r.id} ${r.country}`.toLowerCase().includes(query.toLowerCase()) && (filter === "Все заявки" || r.status === filter));
  async function handlePortalSettingsSave(action: "draft" | "publish") {
    if (role !== "Admin" || !canWrite) { setPortalSettingsNotice("Редактор доступен только администратору изолированной demo-среды."); return; }
    setPortalSettingsBusy(true); setPortalSettingsNotice("");
    try {
      await savePortalSettings({ data: { actorRole: "Admin", action, config: portalConfigDraft } });
      if (action === "publish") setPortalConfig(portalConfigDraft);
      setPortalSettingsNotice(action === "publish" ? "Изменения опубликованы и сохранены в общей D1. Пересобирать сайт не нужно." : "Черновик сохранён в общей D1. Он виден только в редакторе.");
    } catch (error) { setPortalSettingsNotice(error instanceof Error ? error.message : "Не удалось сохранить настройки."); }
    finally { setPortalSettingsBusy(false); }
  }
  async function handleJoinPortal(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canWrite) { setNotice("Регистрация доступна только в изолированной demo-среде."); return; }
    setJoining(true);
    try {
      const result = await registerPortalUser({ data: { name: joinName, email: joinEmail, password: joinPassword, bootstrapSecret: joinBootstrapSecret || undefined } });
      const user = result.user as PortalUser;
      setPortalIdentity(user);
      if (user.role) setRole(user.role);
      setJoinName(""); setJoinEmail(""); setJoinPassword(""); setJoinBootstrapSecret("");
      setNotice(user.status === "active" && user.role ? `Аккаунт создан. Вы вошли как ${user.role}.` : "Аккаунт создан. Дождитесь назначения роли Admin.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Не удалось отправить запрос доступа."); }
    finally { setJoining(false); }
  }
  async function handleLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setJoining(true);
    try {
      const result = await loginPortalUser({ data: { email: joinEmail, password: joinPassword } });
      const user = result.user as PortalUser;
      setPortalIdentity(user);
      if (user.role) setRole(user.role);
      setJoinPassword("");
      setNotice(user.role ? `Вы вошли как ${user.role}.` : "Вход выполнен. Дождитесь назначения роли Admin.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Не удалось войти.");
    } finally { setJoining(false); }
  }
  async function handleLogout() {
    try { await logoutPortalUser(); } catch { /* Session cookie may already be expired. */ }
    setPortalIdentity(null);
    setRole("Spediteur");
    setPortalUsers([]);
    setNotice("Вы вышли из портала.");
  }
  async function handleRoleAssignment(userId: string) {
    if (role !== "Admin") { setNotice("Назначать роли может Admin в демо-режиме."); return; }
    try {
      const result = await assignPortalUserRole({ data: { actorRole: "Admin", userId, role: roleDrafts[userId] || "Spediteur" } });
      setPortalUsers(current => current.map(user => user.id === userId ? result.user as PortalUser : user));
      setNotice("Роль сохранена в D1. Пользователь увидит её при следующем обновлении.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Не удалось назначить роль."); }
  }
  async function handlePortalUserRemoval(user: PortalUser) {
    if (role !== "Admin") { setNotice("Удалять участников может только Admin."); return; }
    if (user.id === portalIdentity?.id) { setNotice("Нельзя удалить собственную учётную запись."); return; }
    const confirmed = window.confirm(`Удалить участника ${user.display_name} (${user.email})? Его сеансы завершатся. Связанные заявки и журнал действий сохранятся.`);
    if (!confirmed) return;
    try {
      await removePortalUser({ data: { actorRole: "Admin", userId: user.id } });
      setPortalUsers(current => current.filter(item => item.id !== user.id));
      setRoleDrafts(current => { const next = { ...current }; delete next[user.id]; return next; });
      setNotice(`Аккаунт ${user.email} удалён. Связанные заявки и журнал действий сохранены.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Не удалось удалить участника.");
    }
  }
  function setFilesForCategory(category: DocumentCategory, selectedFiles: FileList | null) {
    const selected = Array.from(selectedFiles || []);
    const currentCount = files.filter(item => item.category === category).length;
    const limit = category === "insurance_payment" ? 2 : 9;
    const accepted = selected.slice(0, Math.max(0, limit - currentCount));
    if (accepted.length < selected.length) setNotice(category === "insurance_payment" ? "В разделе «Страховка + Оплата» можно прикрепить не более 2 документов." : "Достигнут лимит файлов для этого раздела.");
    if (accepted.length) setFiles(current => [...current, ...accepted.map(file => ({ file, category }))]);
  }
  function startEdit(row: RequestRow) {
    setCustomFormValues(row.customFields || {}); setEditingId(row.id); setCompany(row.company); setFreightExchange(row.freightExchange || "Timocom"); setVat(row.vat); setEmail(row.email); setRegisteredAddress(row.registeredAddress || ""); setInsurancePolicyNumber(row.insurancePolicyNumber || ""); setInsuranceValidUntil(row.insuranceValidUntil || ""); setInsuranceCoverage(row.insuranceCoverage || ""); setLicenseNumber(row.licenseNumber || ""); setLicenseValidUntil(row.licenseValidUntil || ""); setTrustedCarrierNotice(""); setCountry(row.country); setGoods(row.goods); setVehicle(row.vehicle); setOrigin(row.origin); setDestination(row.destination); setRemarks(row.remarks); setAttachments(row.attachments || []); setValue(String(row.value)); setCurrency(row.currency || "EUR"); setTransport(row.transport || "Автомобильный"); setLiefNr(row.liefNr || ""); setLafStatus(row.lafStatus || "Ещё не проверен"); setLafRequested(row.lafRequested === true); setFiles([]); setDescription(row.description || row.goods); setAbonaStatus(row.abonaStatus || "Ещё не проверено"); setCarrierCategory(row.carrierCategory || "Не определена"); setTrustedCarrierMatchedVat(row.trustedCarrierVat || ""); setTrustedCarrierCountryCode(""); setTrustedCarrierProfile(null); setSelected(row); setShowForm(true);
  }
  async function lookupTrustedCarrier() {
    if (!canWrite || (role !== "Spediteur" && role !== "Admin") || !vat.trim()) return;
    const lookupSequence = ++trustedCarrierLookupSequence.current;
    setTrustedCarrierNotice(language === "ru" ? "Ищу в справочнике постоянных перевозчиков…" : language === "pl" ? "Wyszukiwanie w katalogu stałych przewoźników…" : "Looking up the regular carrier directory…");
    try {
      const countryCode = worldCountries.find(item => item.name === country)?.code;
      const result = await findTrustedCarrierByVat({ data: { vat, countryCode, actorRole: role } });
      if (lookupSequence !== trustedCarrierLookupSequence.current) return;
      const carrier = result.carrier as TrustedCarrierProfile | null;
      if (!carrier) { setTrustedCarrierProfile(null); setTrustedCarrierCountryCode(""); setTrustedCarrierNotice(language === "ru" ? "В справочнике нет совпадения. Продолжайте заполнение вручную." : language === "pl" ? "Brak dopasowania w katalogu. Uzupełnij dane ręcznie." : "No directory match. Continue entering the details manually."); return; }
      setCompany(carrier.company); setRegisteredAddress(carrier.address); setEmail(carrier.email || ""); setLiefNr(carrier.liefNr || ""); setTrustedCarrierMatchedVat(vat.toUpperCase().replace(/[^A-Z0-9]/g, "")); setTrustedCarrierCountryCode(carrier.country.trim().toUpperCase()); setTrustedCarrierProfile(carrier);
      setInsurancePolicyNumber(carrier.insurancePolicyNumber || ""); setInsuranceValidUntil(carrier.insuranceValidUntil || ""); setInsuranceCoverage(carrier.insuranceCoverage || "");
      setLicenseNumber(carrier.licenseNumber || ""); setLicenseValidUntil(carrier.licenseValidUntil || "");
      // Map a saved ISO country code back to the portal country label.
      const carrierCountryCode = carrier.country.trim().toUpperCase();
      if (/^[A-Z]{2}$/.test(carrierCountryCode)) { const matchedCountry = worldCountries.find(item => item.code === carrierCountryCode); if (matchedCountry) setCountry(matchedCountry.name); }
      setTrustedCarrierNotice(language === "ru" ? "Постоянный перевозчик найден: реквизиты, страховка и лицензия подставлены из справочника Admin." : language === "pl" ? "Znaleziono stałego przewoźnika: dane, ubezpieczenie i licencja zostały uzupełnione z katalogu Admina." : "Regular carrier found: company, insurance and licence details were filled from the Admin directory.");
    } catch (error) {
      if (lookupSequence === trustedCarrierLookupSequence.current) setTrustedCarrierNotice(error instanceof Error ? error.message : (language === "ru" ? "Не удалось проверить справочник." : language === "pl" ? "Nie udało się sprawdzić katalogu." : "Could not check the directory."));
    }
  }
  async function runDemoCheck(e: React.FormEvent) {
    e.preventDefault();
    if (!canWrite) { setNotice("Сохранение доступно в локальном демонстрационном режиме с включённой базой D1."); return; }
    if (role !== "Spediteur" && role !== "Admin") { setNotice("Создавать и редактировать заявки может Spediteur или Admin."); return; }
    if (files.some(({file}) => file.size === 0 || file.size > 10 * 1024 * 1024)) { setNotice("Файлы должны быть непустыми и не больше 10 МБ каждый."); return; }
    setBusy(true); setNotice("");
    const amount = Number(value);
    const highValue = selectedCargoRule?.highValue === true || (currency === "EUR" && amount >= portalConfig.highValueThreshold);
    const previous = editingId ? rows.find(r => r.id === editingId) : undefined;
    const row: RequestRow = { ...(previous || {} as RequestRow), id: editingId || `DEMO-${crypto.randomUUID().slice(0, 8).toUpperCase()}`, company, country, goods, freightExchange, registeredAddress, trustedCarrierVat: trustedCarrierMatchedVat || undefined, insurancePolicyNumber, insuranceValidUntil, insuranceCoverage, licenseNumber, licenseValidUntil, createdByName: previous?.createdByName || portalIdentity?.display_name || "Demo Spediteur", createdByEmail: previous?.createdByEmail || portalIdentity?.email || "", value: amount, currency, risk: undefined, cargoRisk: undefined, status: previous?.status === "Недостающие сведения" ? "На согласовании" : previous?.status || "На согласовании", date: new Date().toISOString(), email, vat, vehicle, origin, destination, transportCountry, transport, remarks, attachments, documents: previous?.documents || [], abonaStatus, carrierCategory, lafRequested, lafStatus: lafRequested ? "08.5 LAF for Manager approval!" : "Не выбран", liefNr, description, createdByRole: previous?.createdByRole || "Spediteur", approverNote: previous?.approverNote || "", highValue, customFields: customFormValues };
    let savedRow: RequestRow | undefined;
    try {
      const saved = await saveRequest({ data: { request: row, actorRole: role } });
      savedRow = saved.request as unknown as RequestRow;
      setRows(prev => previous ? prev.map(r => r.id === savedRow!.id ? savedRow! : r) : [savedRow!, ...prev]);
      setSelected(savedRow); setCheckedRow(savedRow.id); setEditingId(savedRow.id);
      for (const {file,category} of files) {
        const uploaded = await uploadRequestDocument({ data: { requestId: savedRow.id, actorRole: role, name: file.name, category, base64: await fileToBase64(file) } });
        savedRow = uploaded.request as unknown as RequestRow;
        setRows(prev => prev.map(r => r.id === savedRow!.id ? savedRow! : r));
        setSelected(savedRow);
        setFiles(current => current.filter(item => item.file !== file));
      }
      if (trustedCarrierMatchedVat && trustedCarrierCountryCode && role !== "Approver") {
        const attached = await attachTrustedCarrierDocumentsToRequest({ data: { requestId: savedRow.id, actorRole: role as "Spediteur" | "Admin", vat: trustedCarrierMatchedVat, countryCode: trustedCarrierCountryCode } });
        savedRow = attached.request as unknown as RequestRow;
        setRows(prev => prev.map(r => r.id === savedRow!.id ? savedRow! : r));
        setSelected(savedRow);
      }
      const checkNotices: string[] = [];
      if (!previous) {
        try { const result = await checkVatWithVies({ data: { id: savedRow.id, actorRole: role } }); savedRow = result.request as unknown as RequestRow; setAuditEvents(current => [result.event as AuditEntry, ...current]); }
        catch (error) { checkNotices.push(error instanceof Error ? error.message : "VIES не ответил."); }
        if (country.toLowerCase().includes("польш")) {
          try { const result = await checkPolishKrs({ data: { id: savedRow.id, actorRole: role } }); savedRow = result.request as unknown as RequestRow; setAuditEvents(current => [result.event as AuditEntry, ...current]); }
          catch (error) { checkNotices.push(error instanceof Error ? error.message : "KRS не ответил."); }
        }
      }
      setRows(current => current.map(item => item.id === savedRow!.id ? savedRow! : item)); setSelected(savedRow);
      setNotice(previous
        ? `Заявка сохранена. Изменения доступны команде проверки.${checkNotices.length ? ` Проверки: ${checkNotices.join(" ") }` : ""}`
        : `Заявка создана и сохранена. VIES${country.toLowerCase().includes("польш") ? " и поиск в польском KRS" : ""} запущены автоматически. AI-проверку документов Approver запускает отдельно.${checkNotices.length ? ` Проверки: ${checkNotices.join(" ") }` : ""}`);
      const loaded = await listRequests(); setAuditEvents(loaded.events as AuditEntry[]);
      setBusy(false); setShowForm(false); setEditingId(null); setFiles([]); setPage("Заявки");
    } catch (error) {
      setBusy(false);
      if (savedRow) {
        setRows(prev => prev.map(r => r.id === savedRow!.id ? savedRow! : r)); setSelected(savedRow); setShowForm(true);
        setNotice(`Заявка сохранена, но не все документы загрузились: ${error instanceof Error ? error.message : "ошибка загрузки"}`);
      } else setNotice(error instanceof Error ? error.message : "Не удалось сохранить заявку в D1.");
    }
  }
  async function handleAdminReview(id: string, managerApproval: boolean) {
    if (role !== "Admin") { setNotice("Manager Approval может менять только Admin / Manager."); return; }
    const current = rows.find(row => row.id === id);
    const processStatus = managerApproval ? MANAGER_APPROVAL_STATUS : (current?.processStatus as AdminReviewStatus) || "01. For verification";
    try {
      const result = await updateAdminReviewFields({ data: { id, actorRole: role, managerApproval, processStatus } });
      const updated = result.request as unknown as RequestRow;
      setRows(prev => prev.map(r => r.id === id ? updated : r)); setSelected(updated);
      setAuditEvents(prev => [result.event as AuditEntry, ...prev]);
      setNotice(managerApproval ? "Manager Approval сохранён. Статус автоматически изменён на 01.1 Approve - need added to ABONA." : "Manager Approval снят и сохранён в D1 и журнале действий.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Не удалось сохранить Manager Approval."); }
  }
  async function handleProcessStatus(id: string, processStatus: AdminReviewStatus) {
    try {
      const result = await updateProcessStatus({ data: { id, actorRole: role, processStatus } });
      const updated = result.request as unknown as RequestRow;
      setRows(prev => prev.map(r => r.id === id ? updated : r)); setSelected(updated);
      setAuditEvents(prev => [result.event as AuditEntry, ...prev]);
      setNotice("Статус проверки сохранён в D1 и журнале действий.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Не удалось сохранить статус проверки."); }
  }
  async function handleCarrierFields(id: string, nextAbona: AbonaStatus, nextCategory: CarrierCategory) {
    if (!canWrite) { setNotice("Изменения доступны только в демо-среде."); return; }
    try {
      const result = await updateCarrierFields({ data: { id, actorRole: role, abonaStatus: nextAbona, carrierCategory: nextCategory } });
      const updated = result.request as unknown as RequestRow;
      setRows(prev => prev.map(r => r.id === id ? updated : r)); setSelected(updated);
      setAuditEvents(prev => [result.event as AuditEntry, ...prev]);
      setNotice("Статус ABONA и категория перевозчика сохранены. Изменение записано в журнал.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Не удалось сохранить ABONA и категорию."); }
  }
  async function handlePolishKrsCheck(id: string) {
    try {
      const result = await checkPolishKrs({ data: { id, actorRole: role } });
      const updated = result.request as unknown as RequestRow;
      setRows(prev => prev.map(r => r.id === id ? updated : r)); setSelected(updated);
      setAuditEvents(prev => [result.event as AuditEntry, ...prev]);
      setNotice(updated.krsCheck?.status === "found" ? "Официальная запись найдена в польском KRS. Сверьте данные компании вручную." : updated.krsCheck?.status === "not_found" ? "KRS не нашёл запись по номеру. Требуется ручная проверка." : "KRS не дал результата. Это не считается отрицательной проверкой.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Не удалось выполнить запрос KRS."); }
  }
  async function handleViesCheck(id: string) {
    try {
      const result = await checkVatWithVies({ data: { id, actorRole: role } });
      const updated = result.request as unknown as RequestRow;
      setRows(prev => prev.map(r => r.id === id ? updated : r)); setSelected(updated);
      setAuditEvents(prev => [result.event as AuditEntry, ...prev]);
      setNotice(updated.viesCheck?.status === "valid" ? "VIES подтвердил действительность VAT номера." : updated.viesCheck?.status === "invalid" ? "VIES сообщил, что VAT номер не зарегистрирован." : "VIES не дал результата. Это не считается отрицательной проверкой.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Не удалось выполнить запрос VIES."); }
  }
  async function handleDownloadDocument(requestId: string, documentId: string, name: string) {
    if (role === "Spediteur") { setNotice("Скачивать документы для ручной проверки могут Approver и Manager."); return; }
    try {
      const result = await downloadRequestDocument({ data: { requestId, documentId, actorRole: role } });
      downloadBase64File(result.file.name || name, result.file.contentType, result.file.base64);
      setNotice(`Документ «${name}» скачан для ручной проверки.`);
    } catch (error) { setNotice(error instanceof Error ? error.message : "Не удалось скачать документ."); }
  }
  async function handleWorkflow(id: string, action: "request_info" | "approve" | "reject", note: string) {
    if (role !== "Approver" && role !== "Admin") { setNotice("Принимать решения по заявкам может Approver или Admin."); return; }
    try {
      const result = await updateRequestWorkflow({ data: { id, action, actorRole: role, note } });
      const updated = result.request as unknown as RequestRow;
      setRows(prev => prev.map(r => r.id === id ? updated : r)); setSelected(updated);
      setAuditEvents(prev => [result.event as AuditEntry, ...prev]);
      setNotice(action === "approve" ? `Заявка утверждена ${role === "Admin" ? "Admin / Manager" : "Approver"} и сохранена в D1.` : action === "reject" ? `Заявка отклонена ${role === "Admin" ? "Admin / Manager" : "Approver"} и сохранена в D1.` : "Запрос недостающих сведений записан в журнал.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Не удалось обновить статус заявки."); }
  }
  const nav = role === "Admin"
    ? [{ label: "АДМИНИСТРИРОВАНИЕ", items: [{ name: "Обзор", icon: LayoutDashboard }, { name: "Заявки", icon: ClipboardCheck }, { name: "Постоянные перевозчики", icon: Truck }, { name: "Управление ролями", icon: LockKeyhole }, { name: "Редактор портала", icon: Settings2 }, { name: "Настройки", icon: Settings2 }, { name: "Журнал доказательств", icon: FileSearch }, { name: "Интеграции", icon: Globe2 }] }]
    : role === "Approver"
      ? [{ label: "СОГЛАСОВАНИЕ", items: [{ name: "Обзор", icon: LayoutDashboard }, { name: "Заявки", icon: ClipboardCheck }, { name: "Справочник перевозчиков", icon: Truck }, { name: "Оценка рисков", icon: ShieldAlert }, { name: "Журнал доказательств", icon: FileSearch }] }]
      : [{ label: "РАБОЧАЯ ОБЛАСТЬ", items: [{ name: "Обзор", icon: LayoutDashboard }, { name: "Заявки", icon: ClipboardCheck }, { name: "Справочник перевозчиков", icon: Truck }, { name: "Каталог грузов", icon: Package }, { name: "Автоматизация регламента", icon: ClipboardCheck }] }, { label: "ПРОВЕРКИ И АНАЛИТИКА", items: [{ name: "Оценка рисков", icon: ShieldAlert }, { name: "Журнал доказательств", icon: FileSearch }] }];
  const customPages = portalConfig.pages.filter(item => item.visible);
  const customPage = customPages.find(item => item.title === page);
  if (canWrite && !portalIdentity) {
    const registering = authMode === "register";
    return localizeNode(<main className="auth-screen"><section className="panel access-request-panel">
      <label className="role-switch language-switch auth-language-switch"><Globe2 size={14}/><span>Язык</span><select aria-label="Язык интерфейса" value={language} onChange={event=>changeLanguage(event.target.value as PortalLanguage)}><option value="ru">Русский</option><option value="pl">Polski</option><option value="en">English</option></select></label><div className="panel-heading"><div><div className="eyebrow">ДОСТУП К ПОРТАЛУ</div><h1>{registering ? "Создать аккаунт" : "Войти в портал"}</h1><p>{registering ? "Укажите рабочий email и придумайте пароль. После регистрации Admin назначит роль." : "Войдите под email и паролем своего аккаунта."}</p></div><Pill tone="warning">PREVIEW</Pill></div>
      <form className="access-request-form" onSubmit={registering ? handleJoinPortal : handleLogin}>
        {registering && <label>Имя<input required minLength={2} maxLength={100} autoComplete="name" value={joinName} onChange={event=>setJoinName(event.target.value)} placeholder="Имя и фамилия"/></label>}
        <label>Email<input required type="email" maxLength={254} autoComplete="email" value={joinEmail} onChange={event=>setJoinEmail(event.target.value)} placeholder="name@company.com"/></label>
        {registering && <label>Код первого Admin (только для первоначального администратора)<input type="password" maxLength={256} autoComplete="off" value={joinBootstrapSecret} onChange={event=>setJoinBootstrapSecret(event.target.value)} placeholder="Не нужен обычным пользователям"/></label>}
        <label>Пароль<input required type="password" minLength={registering ? 10 : 1} maxLength={128} autoComplete={registering ? "new-password" : "current-password"} value={joinPassword} onChange={event=>setJoinPassword(event.target.value)} placeholder={registering ? "Не менее 10 символов" : "Ваш пароль"}/></label>
        <button className="primary-btn" disabled={joining}>{joining ? "Подождите…" : registering ? "Зарегистрироваться" : "Войти"}</button>
      </form>
      <button className="text-btn" type="button" onClick={()=>{setAuthMode(registering ? "login" : "register");setNotice("");}}>{registering ? "Уже есть аккаунт? Войти" : "Нет аккаунта? Зарегистрироваться"}</button>
      <small>Письмо для подтверждения email пока не отправляется. Адрес появится в списке пользователей Admin, роль будет назначена после проверки.</small>
      {notice && <div className="notice">{notice}<button onClick={() => setNotice("")} aria-label="Закрыть"><X size={15}/></button></div>}
    </section></main>, language);
  }
  if (canWrite && portalIdentity && (portalIdentity.status !== "active" || !portalIdentity.role)) return localizeNode(<main className="auth-screen"><section className="panel access-request-panel"><label className="role-switch language-switch auth-language-switch"><Globe2 size={14}/><span>Язык</span><select aria-label="Язык интерфейса" value={language} onChange={event=>changeLanguage(event.target.value as PortalLanguage)}><option value="ru">Русский</option><option value="pl">Polski</option><option value="en">English</option></select></label><div className="eyebrow">АККАУНТ СОЗДАН</div><h1>Ожидает назначения роли</h1><p>{portalIdentity.display_name}, ваш аккаунт {portalIdentity.email} сохранён. Admin назначит роль Spediteur, Approver или Admin.</p><small>Страница автоматически обновит статус. Пока роль не назначена, доступ к заявкам закрыт.</small><button className="primary-btn" onClick={()=>void handleLogout()}>Выйти</button></section></main>, language);
  return localizeNode(<div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-logo-frame"><img className="brand-logo" src={expressHeroesLogo} alt="Express Heroes"/></div><div className="brand-copy"><strong>{portalConfig.portalName}</strong><small>ЛОГИСТИЧЕСКИЙ ПОРТАЛ</small></div></div>
      <div className="workspace-switch"><div className="workspace-icon">CR</div><div><strong>Команда проверки перевозчиков</strong><small>Тестовая среда</small></div><ChevronDown size={15}/></div>
      {[...nav, ...(customPages.length ? [{ label: "МОИ СТРАНИЦЫ", items: customPages.map(item => ({ name: item.title, icon: LayoutDashboard })) }] : [])].map(group => <div className="nav-group" key={group.label}><div className="nav-label">{group.label}</div>{group.items.map(item => <button key={item.name} onClick={() => {setPage(item.name); setSelected(null);}} className={`nav-item ${page === item.name ? "active" : ""}`}><item.icon size={17}/><span>{item.name}</span>{item.name === "Заявки" && <span className="nav-count">{rows.length}</span>}</button>)}</div>)}
      <div className="sidebar-bottom"><div className="connection"><span className="status-dot"/><div><strong>Демо-среда</strong><small>Нет активных интеграций</small></div></div><button className="nav-item" onClick={() => setPage("Настройки")}><Settings2 size={17}/>Настройки</button><div className="profile"><div className="avatar">{role === "Spediteur" ? "SP" : role === "Approver" ? "AP" : "AD"}</div><div><strong>{role === "Admin" ? "Demo Admin / Manager" : `Demo ${role}`}</strong><small>Тестовое представление роли</small></div><ChevronDown size={14}/></div></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div className="crumb"><span>Портал оценки рисков</span><span className="slash">/</span><strong>{page}</strong></div><div className="top-actions"><label className="role-switch language-switch"><Globe2 size={14}/><span>Язык</span><select aria-label="Язык интерфейса" value={language} onChange={event=>changeLanguage(event.target.value as PortalLanguage)}><option value="ru">Русский</option><option value="pl">Polski</option><option value="en">English</option></select></label><label className="role-switch">Роль аккаунта<select value={role} onChange={e=>{setRole(e.target.value as DemoRole);setPage("Обзор");setSelected(null);}} disabled={!canWrite || Boolean(portalIdentity)}><option>Spediteur</option><option>Approver</option><option value="Admin">Admin / Manager</option></select></label><span className="env-tag"><span className="status-dot"/> ТЕСТОВАЯ СРЕДА</span><span className={`sync-badge ${syncState}`} title={syncState === "connected" ? "Заявки и статусы загружаются из общей D1 preview-базы" : syncState === "readonly" ? "Эта версия показывает только доступные демонстрационные записи" : syncState === "error" ? "Последнее обновление не удалось" : "Устанавливается соединение с общей базой"}><span className="status-dot"/>{syncState === "connected" ? "Общие данные · синхронизация 7 сек" : syncState === "readonly" ? "Только чтение" : syncState === "error" ? "Нет связи с базой" : "Подключение…"}</span><button className="icon-button" aria-label="Помощь" onClick={() => setNotice("Прототип использует вымышленные данные. Реальные проверки не подключены.")}><CircleHelp size={18}/></button><div className="avatar small">{role === "Spediteur" ? "SP" : role === "Approver" ? "AP" : "AD"}</div></div></header>
      <div className="page-content">
        <div className="demo-banner"><AlertTriangle size={16}/><div><strong>Демонстрационный режим</strong><span>All records are fictional. VIES VAT checks run only when requested; carrier, sanctions, domain and insurance checks are not connected.</span></div><Pill tone="warning">НЕ ДЛЯ РАБОТЫ С РЕАЛЬНЫМИ ДАННЫМИ</Pill></div>
        {portalIdentity && <div className="portal-identity-banner"><strong>{portalIdentity.display_name}</strong><span>{portalIdentity.email}</span><Pill tone={portalIdentity.role ? "success" : "warning"}>{portalIdentity.role || "Ожидает назначения роли"}</Pill><button className="text-btn" onClick={()=>void handleLogout()}>Выйти</button></div>}
        {notice && <div className="notice"><CheckCircle2 size={16}/>{notice}<button onClick={() => setNotice("")} aria-label="Закрыть"><X size={15}/></button></div>}
        {page === "Обзор" && <>
          <div className="page-heading"><div><div className="eyebrow">{role === "Spediteur" ? "РАБОЧЕЕ МЕСТО SPEDITEUR" : role === "Approver" ? "РАБОЧЕЕ МЕСТО APPROVER" : "РАБОЧЕЕ МЕСТО ADMIN / MANAGER"}</div><h1>{role === "Spediteur" ? "Мои заявки и перевозки" : role === "Approver" ? "Очередь согласования" : "Панель Admin / Manager"}</h1><p>{role === "Spediteur" ? "Создавайте заявки, проверяйте данные перевозчика и отвечайте на запросы Approver." : role === "Approver" ? "Проверяйте документы и риски, запрашивайте сведения и фиксируйте решение." : "Управляйте ролями и настройками, создавайте заявки и рассматривайте их как Approver."}</p></div>{(role === "Spediteur" || role === "Admin") && <button className="primary-btn" onClick={() => {setEditingId(null);setCompany("");setVat("");setEmail("");setRegisteredAddress("");setInsurancePolicyNumber("");setInsuranceValidUntil("");setInsuranceCoverage("");setLicenseNumber("");setLicenseValidUntil("");setTrustedCarrierNotice("");setTrustedCarrierMatchedVat("");setTrustedCarrierCountryCode("");setTrustedCarrierProfile(null);setFiles([]);setCustomFormValues({});setLafRequested(false);setFreightExchange("Timocom");setVehicle("");setOrigin("");setDestination("");setRemarks("");setAttachments([]);setDescription("");setLiefNr("");setLafStatus("Ещё не проверен");setTransport("Автомобильный");setShowForm(true);}}><Plus size={17}/> Новая заявка</button>}</div>
          <div className="metrics-grid">
            <div className="metric-card"><div className="metric-top"><span>Всего заявок</span><ClipboardCheck size={17}/></div><div className="metric-value">{rows.length.toString().padStart(2,"0")}</div><div className="metric-foot"><span className="metric-neutral">Демо-записи</span><span>За всё время</span></div></div>
            <div className="metric-card"><div className="metric-top"><span>Требуют проверки</span><AlertTriangle size={17}/></div><div className="metric-value">{rows.filter(r => r.status.toLowerCase().includes("review") || r.status === "Ручная проверка").length.toString().padStart(2,"0")}</div><div className="metric-foot"><span className="metric-warning">Решение сотрудника</span><span>Только пример</span></div></div>
            <div className="metric-card"><div className="metric-top"><span>AI: пункты внимания</span><Package size={17}/></div><div className="metric-value">{rows.filter(r => isAssessmentFinalized(r) && r.documentAiReview?.overall !== "pass").length.toString().padStart(2,"0")}</div><div className="metric-foot"><span className="metric-neutral">По завершённым проверкам</span><span>Документы</span></div></div>
            <div className="metric-card"><div className="metric-top"><span>Активные интеграции</span><Activity size={17}/></div><div className="metric-value">0<span className="metric-total"> / 5</span></div><div className="metric-foot"><span className="metric-muted">Не настроены</span><span>Требуется настройка</span></div></div>
          </div>
          <div className="overview-grid"><section className="panel requests-panel"><div className="panel-heading"><div><h2>Последние заявки</h2><p>Последние проверки перевозчиков и грузов</p></div><button className="text-btn" onClick={() => setPage("Заявки")}>Все заявки <ArrowUpRight size={15}/></button></div><RequestTable columns={portalConfig.tableColumns} processStatuses={portalConfig.processStatuses} language={language} aiCheckingIds={aiCheckingIds} showReviewDigest={role!=="Spediteur"} cargoRules={portalConfig.cargoRules} highValueThreshold={portalConfig.highValueThreshold} rows={(role === "Approver" ? roleRows.filter(r => r.status === "На согласовании") : roleRows).slice(0,5)} onSelect={r => {setSelected(r);setCheckedRow(r.id);setPage("Заявки");}} compact/></section>
            <section className="panel exposure-panel"><div className="panel-heading"><div><h2>Результаты AI-проверки документов</h2><p>Только заявки с AI-отчётом и решением Approver</p></div><Package size={18}/></div><div className="exposure-list">{[{label:"Без явных расхождений",count:rows.filter(r=>isAssessmentFinalized(r)&&r.documentAiReview?.overall==="pass").length,color:"green"},{label:"Требуют внимания",count:rows.filter(r=>isAssessmentFinalized(r)&&["review","manual_check"].includes(r.documentAiReview?.overall||"")).length,color:"violet"},{label:"Есть несоответствия",count:rows.filter(r=>isAssessmentFinalized(r)&&r.documentAiReview?.overall==="fail").length,color:"blue"}].map(x=><div className="exposure-row" key={x.label}><div className="exposure-label"><span className={`legend ${x.color}`}/>{x.label}<strong>{x.count}</strong></div><div className="exposure-track"><span className={x.color} style={{width:`${rows.filter(isAssessmentFinalized).length?x.count/rows.filter(isAssessmentFinalized).length*100:0}%`}}/></div></div>)}</div><div className="note-box"><CircleHelp size={16}/><span>Оценка перевозчика появится после AI-проверки и решения Approver. HIGH RISK / LOW RISK для груза задаётся каталогом Admin и порогом стоимости. AI не подтверждает подлинность документов.</span></div></section></div>
          <section className="panel integration-panel"><div className="panel-heading"><div><h2>Источники проверки</h2><p>VIES доступен вручную из карточки заявки; остальные источники пока не подключены.</p></div><button className="text-btn" onClick={() => setPage("Интеграции")}>Настроить источники <ArrowUpRight size={15}/></button></div><div className="integration-grid">{[{name:"НДС / VIES",desc:"Официальная проверка EU VAT номера",icon:Building2},{name:"Реестры компаний",desc:"Юридический статус компании",icon:Database},{name:"Проверка домена",desc:"RDAP, DNS, SPF, DMARC",icon:Globe2},{name:"Санкционные списки",desc:"Проверка по спискам ЕС и OFAC",icon:ShieldCheck},{name:"Лицензии и страховка",desc:"Транспортные документы",icon:FileSearch}].map(x=><div className="integration-item" key={x.name}><div className="integration-icon"><x.icon size={18}/></div><div><strong>{x.name}</strong><small>{x.desc}</small></div><Pill tone={x.name === "НДС / VIES" ? "success" : undefined}>{x.name === "НДС / VIES" ? "Подключено" : "Запланировано"}</Pill></div>)}</div></section>
        </>}
        {page === 'Автоматизация регламента' && <><PageTitle title='Матрица автоматизации регламента' subtitle='Сопоставление требований HEG 01-2017 и предложенных изменений с функциями портала.'/><div className='metrics-grid'><div className='metric-card'><div className='metric-top'><span>Проверка ABONA</span><Database size={17}/></div><div className='metric-value'>Вручную</div><div className='metric-foot'><span className='metric-warning'>Экспедитор указывает результат</span></div></div><div className='metric-card'><div className='metric-top'><span>Доверенные транспортные биржи</span><Globe2 size={17}/></div><div className='metric-value'>3</div><div className='metric-foot'><span className='metric-neutral'>TimoCom · Trans.eu · Teleroute</span></div></div><div className='metric-card'><div className='metric-top'><span>Порог высокого риска</span><Package size={17}/></div><div className='metric-value'>€100k</div><div className='metric-foot'><span className='metric-warning'>Нужны дополнительные проверки</span></div></div><div className='metric-card'><div className='metric-top'><span>Кто утверждает</span><BadgeCheck size={17}/></div><div className='metric-value'>2 роли</div><div className='metric-foot'><span className='metric-neutral'>Руководитель отдела / заместители</span></div></div></div><section className='panel'><div className='panel-heading'><div><h2>Требование регламента и функция портала</h2><p>Черновая карта автоматизации. Эта страница не выполняет реальные проверки.</p></div><Pill tone='warning'>Черновик</Pill></div><div className='catalog-table'><div className='catalog-head' style={{gridTemplateColumns:'1.1fr 1.7fr 1fr'}}><span>Требование</span><span>Как работает портал</span><span>Режим</span></div>{[{a:'Наличие в ABONA',b:'Экспедитор вручную выбирает «Есть в ABONA» или «Нет в ABONA». В рабочей версии фиксируются пользователь и время.',c:'Действия сотрудника'},{a:'Доверенные транспортные биржи',b:'Доверенными считаются только TimoCom, Trans.eu и Teleroute.',c:'Правило + подтверждение'},{a:'Категории перевозчиков A1–A3 / B1–B3',b:'Выбрать категорию и показать соответствующий список проверок.',c:'При поддержке правил'},{a:'Критерии крупного перевозчика',b:'Проверить возраст профиля, число сотрудников, отзывы, автопарк и финансовую отчётность по утверждённым порогам.',c:'Частично автоматически'},{a:'Основной пакет документов',b:'Транспортная лицензия, страховка CMR, подтверждение оплаты страховой премии, подписанный и заверенный CAF.',c:'Распознавание документов запланировано'},{a:'Страховой лимит',b:'Стандартный минимум — €300 000. Меньший лимит требует отдельного согласования и фиксации причины.',c:'Правило + согласование'},{a:'Сверка регистрационных номеров ТС',b:'Сопоставить номера тягача и прицепа в регистрационных документах со страховым полисом.',c:'Распознавание + проверка'},{a:'Страны повышенного риска',b:'Применить согласованный список стран и назначить расширенную проверку.',c:'По правилам'},{a:'Груз повышенного риска ≥ €100 000',b:'Запустить дополнительные проверки. Для других валют нужен настроенный курс пересчёта.',c:'Правило + согласование'},{a:'Контрольный звонок, сайт и отзывы',b:'Создавать задачи и требовать результат или подтверждение. Не выдумывать итоги проверки.',c:'Проверка сотрудником'},{a:'Окончательное решение',b:'Руководитель отдела или заместитель одобряет, отклоняет либо возвращает заявку с указанием причины.',c:'Решение сотрудника'},{a:'Срок действия и повторная проверка',b:'Напоминать об истечении документов и повторно запускать проверку после существенных изменений.',c:'Планируемая автоматизация'}].map(x=><div className='catalog-row' key={x.a} style={{gridTemplateColumns:'1.1fr 1.7fr 1fr'}}><strong>{x.a}</strong><span className='catalog-note'>{x.b}</span><span><Pill tone={x.c.includes('Human')?'warning':'neutral'}>{x.c}</Pill></span></div>)}</div><div className='note-box'><LockKeyhole size={16}/><span>Public demo only. Do not enter real carrier records, driver ID details, insurance policies, bank information or confidential data. SSO, secure document storage, production database and audit controls are not active.</span></div></section></>}
        {page === "Заявки" && <><div className="page-heading"><div><div className="eyebrow">УПРАВЛЕНИЕ ЗАЯВКАМИ</div><h1>{role === "Spediteur" ? "Мои заявки" : role === "Approver" ? "Заявки на согласование" : "Все заявки"}</h1><p>{role === "Spediteur" ? "Создавайте и сопровождайте свои заявки." : role === "Approver" ? "Здесь показаны заявки, ожидающие проверки и решения." : "Администратор видит все заявки, может создавать их и принимать решения Approver."}</p></div>{(role === "Spediteur" || role === "Admin") && <button className="primary-btn" onClick={() => {setEditingId(null);setCompany("");setVat("");setEmail("");setRegisteredAddress("");setInsurancePolicyNumber("");setInsuranceValidUntil("");setInsuranceCoverage("");setLicenseNumber("");setLicenseValidUntil("");setTrustedCarrierNotice("");setTrustedCarrierMatchedVat("");setFiles([]);setLafRequested(false);setVehicle("");setOrigin("");setDestination("");setRemarks("");setAttachments([]);setDescription("");setLiefNr("");setLafStatus("Ещё не проверен");setTransport("Автомобильный");setShowForm(true);}}><Plus size={17}/> Новая заявка</button>}</div><section className="panel"><div className="table-toolbar"><div className="search-box"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Поиск компании, груза или номера заявки"/></div><div className="filter-select"><Filter size={15}/><select value={filter} onChange={e=>setFilter(e.target.value)}><option>Все заявки</option><option>Проверено</option><option>Ручная проверка</option><option>Требуется проверка</option><option>Демо-режим</option><option>На согласовании</option><option>Недостающие сведения</option><option>Утверждено</option><option>Отклонено</option></select></div></div><RequestTable columns={portalConfig.tableColumns} processStatuses={portalConfig.processStatuses} language={language} aiCheckingIds={aiCheckingIds} showReviewDigest={role!=="Spediteur"} cargoRules={portalConfig.cargoRules} highValueThreshold={portalConfig.highValueThreshold} rows={visible} onSelect={r=>{setSelected(r);setCheckedRow(r.id);}}/></section>{selected && <AssessmentDetail row={selected} language={language} processStatuses={portalConfig.processStatuses} onClose={()=>setSelected(null)} onReviewActivity={checking=>updateAiChecking(selected.id,checking)} onReviewComplete={review=>{setRows(current=>current.map(item=>item.id===selected.id?{...item,documentAiReview:review}:item));setSelected(current=>current?.id===selected.id?{...current,documentAiReview:review}:current);}} cargoRules={portalConfig.cargoRules} highValueThreshold={portalConfig.highValueThreshold} onEdit={startEdit} role={role} canWrite={canWrite} onWorkflow={(action,note)=>handleWorkflow(selected.id,action,note)} onAdminUpdate={managerApproval=>handleAdminReview(selected.id,managerApproval)} onProcessStatus={status=>handleProcessStatus(selected.id,status)} onCarrierUpdate={(nextAbona,nextCategory)=>handleCarrierFields(selected.id,nextAbona,nextCategory)} onDownload={(documentId,name)=>handleDownloadDocument(selected.id,documentId,name)} onViesCheck={()=>handleViesCheck(selected.id)} onKrsCheck={()=>handlePolishKrsCheck(selected.id)}/>}</>}
        {page === "Справочник перевозчиков" && <><PageTitle title="Справочник перевозчиков" subtitle="Демо-профили перевозчиков сформированы из вымышленных заявок."/><section className="panel"><RequestTable columns={portalConfig.tableColumns} processStatuses={portalConfig.processStatuses} language={language} aiCheckingIds={aiCheckingIds} showReviewDigest={role!=="Spediteur"} cargoRules={portalConfig.cargoRules} highValueThreshold={portalConfig.highValueThreshold} rows={rows} onSelect={r=>setSelected(r)}/></section>{selected&&<AssessmentDetail row={selected} language={language} processStatuses={portalConfig.processStatuses} onClose={()=>setSelected(null)} onReviewActivity={checking=>updateAiChecking(selected.id,checking)} onReviewComplete={review=>{setRows(current=>current.map(item=>item.id===selected.id?{...item,documentAiReview:review}:item));setSelected(current=>current?.id===selected.id?{...current,documentAiReview:review}:current);}} cargoRules={portalConfig.cargoRules} highValueThreshold={portalConfig.highValueThreshold} onEdit={startEdit} role={role} canWrite={canWrite} onWorkflow={(action,note)=>handleWorkflow(selected.id,action,note)} onAdminUpdate={managerApproval=>handleAdminReview(selected.id,managerApproval)} onProcessStatus={status=>handleProcessStatus(selected.id,status)} onCarrierUpdate={(nextAbona,nextCategory)=>handleCarrierFields(selected.id,nextAbona,nextCategory)} onDownload={(documentId,name)=>handleDownloadDocument(selected.id,documentId,name)} onViesCheck={()=>handleViesCheck(selected.id)} onKrsCheck={()=>handlePolishKrsCheck(selected.id)}/>}</>}
        {page === "Каталог грузов" && <><PageTitle title="Каталог грузов" subtitle="Editable rules should be approved by your logistics risk owner."/><section className="panel"><div className="panel-heading"><div><h2>Ликвидность classification</h2><p>Initial examples based on your stated internal preferences</p></div><Pill tone="warning">Черновик rules</Pill></div><div className="catalog-table"><div className="catalog-head"><span>Категория товара</span><span>Ликвидность</span><span>Комментарий к правилу</span></div>{portalConfig.cargoRules.map(rule=><div className="catalog-row" key={rule.id}><strong>{rule.name}</strong><span><Pill tone={rule.liquidity==="High"?"high":rule.liquidity==="Low"?"low":rule.liquidity==="Unknown"?"warning":"neutral"}>{rule.liquidity}{rule.highValue?" · HIGH RISK":""}</Pill></span><span className="catalog-note">{rule.note}</span></div>)}</div><div className="note-box"><CircleHelp size={16}/><span>* Пример внутреннего правила. Не используйте как универсальную оценку ликвидности товара.</span></div></section></>}
        {page === "Оценка рисков" && <><PageTitle title="Оценка рисков" subtitle="Оценки ниже приведены для демонстрации и не являются вероятностью мошенничества."/><div className="metrics-grid"><div className="metric-card"><div className="metric-top"><span>Риск перевозчика</span><Truck size={17}/></div><div className="metric-value">0–100</div><div className="metric-foot"><span className="metric-neutral">Идентификация и соответствие требованиям</span></div></div><div className="metric-card"><div className="metric-top"><span>Риск груза</span><Package size={17}/></div><div className="metric-value">0–100</div><div className="metric-foot"><span className="metric-neutral">Стоимость и возможность перепродажи</span></div></div><div className="metric-card"><div className="metric-top"><span>Уверенность оценки</span><Activity size={17}/></div><div className="metric-value">N/A</div><div className="metric-foot"><span className="metric-muted">Требуется калибровка</span></div></div><div className="metric-card"><div className="metric-top"><span>Проверки в реальном времени</span><Globe2 size={17}/></div><div className="metric-value">0</div><div className="metric-foot"><span className="metric-muted">Источники не подключены</span></div></div></div><section className="panel"><div className="panel-heading"><div><h2>Реестр проверок</h2><p>Выберите строку, чтобы посмотреть демонстрационные показатели.</p></div></div><RequestTable columns={portalConfig.tableColumns} processStatuses={portalConfig.processStatuses} language={language} aiCheckingIds={aiCheckingIds} showReviewDigest={role!=="Spediteur"} cargoRules={portalConfig.cargoRules} highValueThreshold={portalConfig.highValueThreshold} rows={rows} onSelect={setSelected}/></section>{selected&&<AssessmentDetail row={selected} language={language} processStatuses={portalConfig.processStatuses} onClose={()=>setSelected(null)} onReviewActivity={checking=>updateAiChecking(selected.id,checking)} onReviewComplete={review=>{setRows(current=>current.map(item=>item.id===selected.id?{...item,documentAiReview:review}:item));setSelected(current=>current?.id===selected.id?{...current,documentAiReview:review}:current);}} cargoRules={portalConfig.cargoRules} highValueThreshold={portalConfig.highValueThreshold} onEdit={startEdit} role={role} canWrite={canWrite} onWorkflow={(action,note)=>handleWorkflow(selected.id,action,note)} onAdminUpdate={managerApproval=>handleAdminReview(selected.id,managerApproval)} onProcessStatus={status=>handleProcessStatus(selected.id,status)} onCarrierUpdate={(nextAbona,nextCategory)=>handleCarrierFields(selected.id,nextAbona,nextCategory)} onDownload={(documentId,name)=>handleDownloadDocument(selected.id,documentId,name)} onViesCheck={()=>handleViesCheck(selected.id)} onKrsCheck={()=>handlePolishKrsCheck(selected.id)}/>}</>}
        {page === "Журнал доказательств" && <><PageTitle title="Журнал действий" subtitle="Кто и когда создал заявку, запросил сведения или вынес решение. Реальные внешние проверки не выполняются."/><section className="panel"><div className="panel-heading"><div><h2>История демонстрационных заявок</h2><p>Записи журнала сохраняются в D1 вместе с изменениями заявки.</p></div><Pill tone="warning">Только демо</Pill></div>{auditEvents.length ? auditEvents.map(event=><div className="event-row" key={event.id}><time>{new Date(event.created_at).toLocaleString("ru-RU")}</time><div><strong>{event.event_type}</strong><small>{event.request_id} · {event.actor_role}{event.details ? ` · ${event.details}` : ""}</small></div></div>) : <div className="empty-state"><FileSearch size={28}/><h2>Пока нет действий</h2><p>Создайте демо-заявку или рассмотрите существующую, чтобы увидеть журнал.</p></div>}</section></>}
        {page === "Интеграции" && <><PageTitle title="Интеграции" subtitle="Официальные источники и состояние реальных подключений. Проверки сохраняют источник, дату и результат в заявке."/><div className="integration-detail-list">{[{name:"EU НДС (VAT) Information Exchange System (VIES)",purpose:"Проверка статуса номера НДС в ЕС",method:"Официальный сервис VIES / согласованный API-адаптер",state:"Не подключено"},{name:"Company registers · Poland",purpose:"Сверка польского номера KRS с записью компании",method:"Официальный открытый API Министерства юстиции Польши; доступен Approver/Admin по номеру KRS",state:"Подключено"}, {name:"KREPTD · лицензии перевозчика",purpose:"Поиск польского перевозчика и транспортных разрешений",method:"Официальный сервис GITD. Для автоматического доступа нужен выданный GITD сертификат; до получения результата не имитируем.",state:"Ожидает сертификат GITD"}, {name:"NorthData · поиск компании",purpose:"Публичный поиск по названию или VAT доступен для ручной проверки",method:"Открывает веб-поиск NorthData. Автоматический запрос в приложении требует официального API-доступа и ключа.",state:"Ручная проверка"},{name:"Проверка домена",purpose:"Дата регистрации домена, регистратор, DNS, MX, SPF и DMARC",method:"RDAP, DNS-резолвер и разрешённые провайдеры",state:"Не подключено"},{name:"Проверка санкционных списков",purpose:"Проверка по официальным базам ЕС и OFAC",method:"Официальные наборы данных или согласованный провайдер проверки",state:"Не подключено"},{name:"Транспортная лицензия и страховка",purpose:"Проверка разрешений и срока действия полиса",method:"Национальные транспортные реестры и подтверждение страховщика",state:"Не подключено"},{name:"AI report generation",purpose:"Сводка подтверждённых данных и объяснение противоречий",method:"Согласованный корпоративный API ИИ, только на серверной стороне",state:"Не подключено"}].map((x,i)=><section className="panel integration-detail" key={x.name}><div className="integration-icon large">{i===0?<Building2 size={19}/>:i===1?<Database size={19}/>:i===2?<Globe2 size={19}/>:i===3?<ShieldCheck size={19}/>:i===4?<Truck size={19}/>:<Activity size={19}/>}</div><div className="integration-copy"><h3>{x.name}</h3><p>{x.purpose}</p><small>{x.method}</small></div><Pill tone="warning">{x.state}</Pill></section>)}</div><div className="note-box"><LockKeyhole size={16}/><span>Храните API-ключи только в серверных секретах и не раскрывайте их в браузере. До добавления реальных данных необходимо настроить корпоративный вход Microsoft и разграничение доступа.</span></div></>}
        {page === "Редактор портала" && (role === "Admin" && canWrite ? <PortalEditor config={portalConfigDraft} onChange={setPortalConfigDraft} onSave={handlePortalSettingsSave} saving={portalSettingsBusy} notice={portalSettingsNotice}/> : <><PageTitle title="Редактор портала недоступен" subtitle="Изменять настройки может только Admin в отдельной демонстрационной среде."/><div className="editor-notice">Эта функция закрыта вне preview-среды.</div></>)}
        {customPage && <><PageTitle title={customPage.heading} subtitle={customPage.description}/>{customPage.template === "catalog" ? <section className="panel"><div className="catalog-head"><span>Груз</span><span>Риск</span><span>Пояснение</span></div>{rows.slice(0,8).map(row=><div className="catalog-row" key={row.id}><strong>{row.goods}</strong><span>{isAssessmentFinalized(row)?documentReviewOutcome(row):"Ожидает проверки"}</span><span className="catalog-note">Числовая оценка риска груза не подключена.</span></div>)}</section> : customPage.template === "overview" ? <section className="panel editor-preview"><h2>{customPage.heading}</h2><p>{customPage.description}</p><div className="metrics-grid"><div className="metric-card"><span>Заявки</span><strong>{rows.length}</strong></div><div className="metric-card"><span>Источник</span><strong>Общая D1</strong></div></div></section> : <section className="panel editor-preview"><p>{customPage.body || customPage.description}</p></section>}</>}
        {page === "Постоянные перевозчики" && role === "Admin" && canWrite && <TrustedCarrierManager language={language} canWrite={canWrite}/>}
         {page === "Управление ролями" && <><PageTitle title="Пользователи и роли" subtitle="Покажите руководству, какие действия доступны каждой стороне процесса."/><section className="panel"><div className="panel-heading"><div><h2>Демо-команда</h2><p>Вымышленные пользователи для показа распределения обязанностей.</p></div><Pill tone="warning">Только демонстрация</Pill></div>{teamUsers.map(user=><div className="setting-row" key={user.id}><div className="avatar">{user.role.slice(0,2).toUpperCase()}</div><div><strong>{user.name}</strong><p>{user.email}</p></div><select aria-label={`Демо-роль для ${user.name}`} value={user.role} onChange={e=>setTeamUsers(current=>current.map(item=>item.id===user.id?{...item,role:e.target.value as DemoRole}:item))}><option>Spediteur</option><option>Approver</option><option value="Admin">Admin / Manager</option></select></div>)}</section><section className="panel"><div className="panel-heading"><div><h2>Запросы доступа по ссылке</h2><p>Пользователи из общей preview-ссылки. Назначение роли активирует её в их браузере.</p></div><Pill tone="warning">Только fictional demo</Pill></div>{portalUsers.length ? portalUsers.map(user=><div className="setting-row" key={user.id}><div className="avatar">{user.role?.slice(0,2).toUpperCase() || "?"}</div><div><strong>{user.display_name}</strong><p>{user.email} · {user.email_verified ? "email проверен" : "email не проверен"} · был активен {new Date(user.last_seen_at + "Z").toLocaleString("ru-RU")}</p></div><select aria-label={`Назначить роль для ${user.display_name}`} value={roleDrafts[user.id] || user.role || "Spediteur"} onChange={event=>setRoleDrafts(current=>({...current,[user.id]:event.target.value as DemoRole}))}><option>Spediteur</option><option>Approver</option><option value="Admin">Admin / Manager</option></select><button className="secondary-btn" onClick={()=>void handleRoleAssignment(user.id)}>{user.status === "active" ? "Сохранить роль" : "Назначить роль"}</button><button className="secondary-btn" disabled={user.id===portalIdentity?.id} title={user.id===portalIdentity?.id?"Нельзя удалить собственный аккаунт":undefined} onClick={()=>void handlePortalUserRemoval(user)}>Удалить</button><Pill tone={user.status === "active" ? "success" : "warning"}>{user.status === "active" ? "Активен" : "Ожидает"}</Pill></div>) : <p>Новых запросов доступа пока нет.</p>}</section><section className="panel settings-list"><div className="panel-heading"><div><h2>Разделение обязанностей</h2><p>Роль инициатора заявки отделена от роли, принимающей решение.</p></div></div><div className="setting-row"><Truck size={20}/><div><strong>Spediteur</strong><p>Создаёт и редактирует заявку, прикладывает сведения и отвечает на запросы.</p></div><Pill>Инициатор</Pill></div><div className="setting-row"><ClipboardCheck size={20}/><div><strong>Approver</strong><p>Проверяет документы и риски, запрашивает сведения, утверждает или отклоняет.</p></div><Pill tone="warning">Решение</Pill></div><div className="setting-row"><LockKeyhole size={20}/><div><strong>Admin</strong><p>Настраивает пользователей и правила, просматривает журнал; не утверждает заявки.</p></div><Pill tone="neutral">Администрирование</Pill></div></section><div className="note-box"><LockKeyhole size={16}/><span>Переключатель ролей и назначения здесь предназначены только для просмотра демо. Это не вход и не защита доступа; перед production нужны корпоративная авторизация и проверка роли на сервере.</span></div></>}
        {page === "Настройки" && <><PageTitle title="Настройки рабочей области" subtitle="Настройки прототипа и заметки по реализации."/><section className="panel settings-list">{[{icon:LockKeyhole,title:"Аутентификация",desc:"Корпоративный вход через Microsoft Entra ID не подключён."},{icon:Database,title:"Хранение данных",desc:"Демонстрационные заявки и история сохраняются в изолированной D1. Переключение ролей не является корпоративной авторизацией."},{icon:ShieldCheck,title:"Контроль доступа",desc:"Не вводите на тестовом сайте реальные персональные, банковские данные, сведения о перевозчиках или грузах."},{icon:Settings2,title:"Правила оценки риска",desc:"Перед рабочим использованием веса и категории необходимо утвердить и откалибровать."}].map(x=><div className="setting-row" key={x.title}><x.icon size={20}/><div><strong>{x.title}</strong><p>{x.desc}</p></div><Pill tone="warning">Требуется настройка</Pill></div>)}</section></>}
      </div>
      <footer className="footer"><span>Carrier & Cargo Портал оценки рисков</span><span>Прототип · Только вымышленные данные</span><span><LockKeyhole size={13}/> Нет подключения к корпоративным системам</span></footer>
    </main>
    {showForm && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowForm(false)}}><section className="modal"><div className="modal-head"><div><div className="eyebrow">{editingId ? "ИЗМЕНЕНИЕ ЗАЯВКИ" : "НОВАЯ ЗАЯВКА"}</div><h2>{editingId ? "Редактировать заявку" : "Создать заявку"}</h2><p>Обязательные поля отмечены звёздочкой.</p></div><button className="icon-button" onClick={()=>setShowForm(false)} aria-label="Закрыть"><X size={19}/></button></div><form onSubmit={runDemoCheck}><div className="form-section-title">Данные перевозчика</div><div className="form-grid"><label>Название компании *<input required minLength={2} value={company} onChange={e=>setCompany(e.target.value)} placeholder="Например, Example Transport GmbH"/></label><label>Страна *<select required value={country} onChange={e=>{if(trustedCarrierMatchedVat){setCompany("");setRegisteredAddress("");setEmail("");setInsurancePolicyNumber("");setInsuranceValidUntil("");setInsuranceCoverage("");setLicenseNumber("");setLicenseValidUntil("");setTrustedCarrierMatchedVat("");setTrustedCarrierCountryCode("");setTrustedCarrierProfile(null);setLiefNr("");}setCountry(e.target.value);}}><option value="" disabled>Выберите страну</option>{worldCountries.filter(item=>portalConfig.countryCodes.includes(item.code)).map(item=><option key={item.code} value={item.name}>{item.name}</option>)}</select><small className="field-help">Полный список стран и территорий по кодам ISO 3166-1.</small></label><label>Номер НДС (VAT) *<input required value={vat} onChange={e=>{const nextVat=e.target.value;trustedCarrierLookupSequence.current++;if(trustedCarrierMatchedVat&&nextVat.toUpperCase().replace(/[^A-Z0-9]/g,"")!==trustedCarrierMatchedVat){setCompany("");setRegisteredAddress("");setEmail("");setInsurancePolicyNumber("");setInsuranceValidUntil("");setInsuranceCoverage("");setLicenseNumber("");setLicenseValidUntil("");setTrustedCarrierMatchedVat("");setTrustedCarrierCountryCode("");setTrustedCarrierProfile(null);setLiefNr("");}setVat(nextVat);setTrustedCarrierNotice("");}} onBlur={()=>void lookupTrustedCarrier()} placeholder="Код страны и номер"/>{trustedCarrierNotice && <small className="field-help" role="status">{trustedCarrierNotice}</small>}</label>{country.toLowerCase().includes("польш") && <small className="field-help">Номер KRS найдём автоматически по польскому VAT/NIP после отправки заявки.</small>}<label>Контактный e-mail<input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="dispatch@example.com"/></label>{trustedCarrierProfile && <div className="full-field workflow-actions"><strong>{language==="ru"?"Данные постоянного перевозчика":language==="pl"?"Dane stałego przewoźnika":"Regular carrier details"}</strong><p>{trustedCarrierProfile.address}</p><p>Lief.Nr.: {trustedCarrierProfile.liefNr || "—"} · {language==="ru"?"Страховка до":"Insurance until"}: {trustedCarrierProfile.insuranceValidUntil || "—"} · {language==="ru"?"Лицензия до":"Licence until"}: {trustedCarrierProfile.licenseValidUntil || "—"}</p><p>{trustedCarrierProfile.documents?.length ? trustedCarrierProfile.documents.map(document=>document.name).join(" · ") : (language==="ru"?"Документы не загружены в справочник":"No documents in directory")}</p></div>}</div><div className="form-section-title cargo-title">ABONA и категория перевозчика</div><div className="form-grid"><label>Наличие в ABONA — статус по ручной проверке *<select required value={abonaStatus} onChange={e=>setAbonaStatus(e.target.value as AbonaStatus)}>{abonaStatuses.map(status=><option key={status}>{status}</option>)}</select><small className="field-help">Результат не запрашивается автоматически. Статус ABONA можно обновлять из карточки заявки всем ролям.</small></label><label>Категория перевозчика *<select required value={carrierCategory} onChange={e=>setCarrierCategory(e.target.value as CarrierCategory)}>{carrierCategories.map(category=><option key={category}>{category}</option>)}</select><small className="field-help">Категорию можно обновить в карточке заявки Spediteur, Approver или Admin.</small></label><label>Взять перевозку на LAF?<select value={lafRequested ? "Да" : "Нет"} onChange={e=>setLafRequested(e.target.value === "Да")}><option value="Нет">Нет</option><option value="Да">Да, под собственную ответственность</option></select><small className="field-help">Если выбрать LAF, заявка получит статус 08.5 и метку LAF. Для утверждения потребуется Manager Approval. Внешняя проверка LAF не подключена.</small></label></div><div className="form-section-title cargo-title">Данные перевозки</div><div className="form-grid"><label>Регистрационные номера ТС *<input required value={vehicle} onChange={e=>{setVehicle(e.target.value); if (!remarks) setRemarks(e.target.value)}} placeholder="Например, KR DT 0058 / KR 0076 DT"/><small className="field-help">Сверка номеров ТС со страховым документом запланирована, но пока не работает.</small></label><label>Транспорт<select value={transport} onChange={e=>setTransport(e.target.value)}><option>Автомобильный</option><option>Железнодорожный</option><option>Морской</option><option>Воздушный</option></select></label><label>Откуда *<input required value={origin} onChange={e=>setOrigin(e.target.value)} placeholder="Город и страна погрузки"/></label><label>Куда *<input required value={destination} onChange={e=>setDestination(e.target.value)} placeholder="Город и страна доставки"/></label>{portalConfig.formFields.filter(field=>field.enabled).map(field=><label key={field.id}>{field.label}{field.required?" *":""}<input type={field.type} required={field.required} value={customFormValues[field.id]||""} onChange={e=>setCustomFormValues(current=>({...current,[field.id]:e.target.value}))}/></label>)}<label className="full-field">Примечания / номера ТС<textarea value={remarks} onChange={e=>setRemarks(e.target.value)} placeholder="Номера тягача и прицепа, примечания для сверки со страховкой…" rows={2}/></label><div className="document-upload-sections full-field"><strong>Документы перевозчика</strong><p className="field-help">Добавьте файлы по разделам. Approver/Admin получат документы с указанной категорией, а AI получит все поддерживаемые файлы одним отчётом.</p>{([["license","Лицензия"],["insurance_payment","Страховка + Оплата"],["caf","CAF"]] as const).map(([category,label])=><div className="document-upload-category" key={category}><span>{label}</span><input type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.doc,.docx" aria-label={label} onChange={e=>{setFilesForCategory(category,e.target.files);e.currentTarget.value="";}}/><small className="field-help">{category==="license"?"Лицензия перевозчика и транспортные разрешения":category==="insurance_payment"?"Страхование CMR/ответственности и подтверждение оплаты":"CAF-документ"} · до 10 МБ на файл</small>{category==="insurance_payment"&&<small className="field-help">{files.filter(item=>item.category===category).length} / 2 документа</small>}<div className="document-file-list">{files.filter(item=>item.category===category).map(({file},index)=><span className="document-file-chip" key={file.name+index}>📎 {file.name}<button type="button" aria-label="Удалить файл" title="Удалить файл" onClick={()=>setFiles(current=>current.filter(item=>item.file!==file))}>×</button></span>)}</div></div>)}<small className="field-help">AI-анализ запускает Approver отдельно после получения заявки.</small>{attachments.length>0&&<span className="selected-files">{attachments.map((name,index)=><span key={name+index}>📎 Уже в заявке: {name}</span>)}</span>}</div></div><div className="form-section-title cargo-title">Данные груза</div><div className="form-grid"><label>Тип груза *<select required value={goods} onChange={e=>setGoods(e.target.value)}>{portalConfig.cargoRules.map(rule=><option key={rule.id} value={rule.name}>{rule.name}</option>)}</select></label><label>Биржа груза *<select required value={freightExchange} onChange={e=>setFreightExchange(e.target.value as typeof freightExchange)}><option>Timocom</option><option>Trans.eu</option><option>Teleroute</option></select><small className="field-help">Источник выбран вручную; подключение API бирж пока не настроено.</small></label><label>Стоимость груза *<div className="money-input"><input required type="number" min="1" max="1000000000" step="0.01" value={value} onChange={e=>setValue(e.target.value)} /><select aria-label="Валюта" value={currency} onChange={e=>setCurrency(e.target.value)}><option>EUR</option><option>PLN</option><option>USD</option><option>GBP</option></select></div></label><label className="full-field">Описание груза<textarea value={description} onChange={e=>setDescription(e.target.value)} placeholder="Материал, упаковка, сорт, количество, маркировка…" rows={3}/></label></div><div className="classification-preview"><div><span>Ликвидность по каталогу</span><strong>{liquidity}</strong></div><div><span>ABONA</span><strong>{abonaStatus}</strong></div><div><span>Правило высокого риска</span><strong>{selectedCargoRule?.highValue || (currency === "EUR" && Number(value) >= portalConfig.highValueThreshold) ? "HIGH RISK — требуются дополнительные проверки" : currency === "EUR" ? "Не сработало" : "Порог применяется к EUR"}</strong></div><div><span>Режим проверки</span><strong>Демо-режим</strong></div><p>Создаётся заявка без итогового риска. Оценка появится только после проверки документов AI и решения Approver. Текущие правила груза используются как предварительные сигналы, а не как результат проверки.</p></div><div className="modal-actions"><button type="button" className="secondary-btn" onClick={()=>{setShowForm(false);setEditingId(null);}}>Отмена</button><button type="submit" disabled={busy} className="primary-btn">{busy?(editingId?"Сохранение…":"Создание…"):(editingId?"Сохранить изменения":"Создать заявку")}</button></div></form></section></div>}
  </div>, language);
}
function PageTitle({title,subtitle}:{title:string;subtitle:string}) { return <div className="page-heading"><div><div className="eyebrow">РАБОЧАЯ ОБЛАСТЬ</div><h1>{title}</h1><p>{subtitle}</p></div></div>; }
function WorkflowActions({note,managerApproval,requiresManagerApproval,onAction}:{note:string;managerApproval:boolean;requiresManagerApproval:boolean;onAction:(action:"request_info"|"approve"|"reject",note:string)=>void}) { const [message,setMessage]=useState(note); const approvalBlocked=requiresManagerApproval&&!managerApproval; return <section className="workflow-actions"><strong>Решение Approver</strong><p>{approvalBlocked ? "Выбран LAF: перед утверждением Admin / Manager должен поставить Manager Approval." : requiresManagerApproval ? "Manager Approval подтверждён — можно вынести решение." : "Обычная заявка: Approver может принять решение после проверки. Для LAF потребуется подтверждение Manager."}</p><textarea value={message} onChange={e=>setMessage(e.target.value)} placeholder="Комментарий или недостающие сведения"/><div><button className="secondary-btn" onClick={()=>onAction("request_info",message)}>Запросить сведения</button><button className="secondary-btn" onClick={()=>onAction("reject",message)}>Отклонить</button><button className="primary-btn" disabled={approvalBlocked} onClick={()=>onAction("approve",message)}>Утвердить</button></div></section>; }
function SharedCarrierControls({abonaStatus,carrierCategory,onSave}:{abonaStatus:AbonaStatus;carrierCategory:CarrierCategory;onSave:(abonaStatus:AbonaStatus,carrierCategory:CarrierCategory)=>void}) {
  const [abona,setAbona]=useState(abonaStatus); const [category,setCategory]=useState(carrierCategory); const [saving,setSaving]=useState(false);
  useEffect(()=>{setAbona(abonaStatus);setCategory(carrierCategory)},[abonaStatus,carrierCategory]);
  return <section className="workflow-actions"><strong>ABONA и категория перевозчика</strong><p>Ручные статусы можно обновлять всем ролям. Внешний реестр не запрашивается.</p><div className="shared-carrier-controls"><label>ABONA<select value={abona} onChange={e=>setAbona(e.target.value as AbonaStatus)}>{abonaStatuses.map(value=><option key={value}>{value}</option>)}</select></label><label>Категория<select value={category} onChange={e=>setCategory(e.target.value as CarrierCategory)}>{carrierCategories.map(value=><option key={value}>{value}</option>)}</select></label></div><button className="primary-btn" disabled={saving} onClick={async()=>{setSaving(true);try{await onSave(abona,category)}finally{setSaving(false)}}}>{saving?"Сохранение…":"Сохранить ABONA и категорию"}</button></section>;
}
function AdminReviewControls({managerApproval,onSave}:{managerApproval:boolean;onSave:(managerApproval:boolean)=>void}) {
  const [approved,setApproved]=useState(managerApproval); const [saving,setSaving]=useState(false);
  useEffect(()=>{setApproved(managerApproval)},[managerApproval]);
  return <section className="workflow-actions"><strong>Подтверждение Manager / Admin</strong><p>Отметка фиксирует подтверждение на собственный страх и риск. При подтверждении статус автоматически станет 01.1 Approve - need added to ABONA.</p><label className="admin-manager-approval"><input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)}/> Manager Approval · подтверждаю на свой страх и риск</label><button className="primary-btn" disabled={saving} onClick={async()=>{setSaving(true);try{await onSave(approved)}finally{setSaving(false)}}}>{saving?"Сохранение…":"Сохранить Manager Approval"}</button></section>;
}
function ViesCheckPanel({result,onCheck,canWrite}:{result?:ViesCheckResult;onCheck:()=>Promise<void>;canWrite:boolean}) {
  const [checking,setChecking]=useState(false);
  const tone=result?.status==="valid"?"success":result?.status==="invalid"?"critical":"warning";
  return <section className="workflow-actions vies-check-panel"><strong>Проверка НДС через VIES</strong><p>Запрос отправляется в официальный сервис ЕС по действию пользователя. VIES подтверждает регистрацию номера, но не является полной проверкой компании.</p>{canWrite && <button className="secondary-btn" disabled={checking} onClick={async()=>{setChecking(true);try{await onCheck()}finally{setChecking(false)}}}>{checking?"Проверка VIES…":"Проверить VAT в VIES"}</button>}{result && <div className="vies-result"><Pill tone={tone}>{result.status==="valid"?"Действителен":result.status==="invalid"?"Не зарегистрирован":"Нет результата"}</Pill><span>{result.message}</span>{result.name && <span>Название: {result.name}</span>}{result.address && <span>Адрес: {result.address}</span>}<small>Ответ VIES: {result.requestDate || result.checkedAt}{result.requestIdentifier ? ` · ID ${result.requestIdentifier}` : ""}</small></div>}{!canWrite && <small className="field-help">Проверка доступна в изолированной demo-среде.</small>}</section>;
}
function KrsCheckPanel({result,vat,onCheck,canWrite}:{result?:KrsCheckResult;vat:string;onCheck:()=>Promise<void>;canWrite:boolean}) {
  const [checking,setChecking]=useState(false);
  const tone=result?.status==="found"?"success":result?.status==="not_found"?"critical":"warning";
  return <section className="workflow-actions vies-check-panel"><strong>Польский реестр компаний · KRS</strong><p>Портал автоматически получает NIP из VAT, находит связанный номер KRS в официальном реестре VAT и запрашивает актуальную запись Министерства юстиции. Ручной ввод номера KRS не требуется.</p>{canWrite && <button className="secondary-btn" disabled={checking||!vat} onClick={async()=>{setChecking(true);try{await onCheck()}finally{setChecking(false)}}}>{checking?"Поиск по VAT/NIP…":"Повторить поиск KRS по VAT/NIP"}</button>}{result&&<div className="vies-result"><Pill tone={tone}>{result.status==="found"?"Запись найдена":result.status==="not_found"?"Номер не найден":"Нет результата"}</Pill>{result.name&&<span>Название: {result.name}</span>}{result.legalForm&&<span>Правовая форма: {result.legalForm}</span>}{result.nip&&<span>NIP: {result.nip}</span>}{result.regon&&<span>REGON: {result.regon}</span>}<span>{result.message}</span><small>Проверено: {new Date(result.checkedAt).toLocaleString("ru-RU")} · <a href={result.sourceUrl} target="_blank" rel="noreferrer">Источник: официальный API KRS</a></small></div>}{!canWrite&&<small className="field-help">Проверка доступна в изолированной demo-среде.</small>}</section>;
}
function ProcessStatusControl({processStatus,statuses,onSave}:{processStatus:AdminReviewStatus;statuses:PortalConfig["processStatuses"];onSave:(status:AdminReviewStatus)=>void}) {
  const [status,setStatus]=useState(processStatus); const [saving,setSaving]=useState(false);
  useEffect(()=>{setStatus(processStatus)},[processStatus]);
  return <section className="workflow-actions"><strong>Статус проверки</strong><p>Spediteur, Approver и Admin могут менять статус. Изменение записывается в журнал.</p><label className="admin-status-label">Статус<select value={status} onChange={e=>setStatus(e.target.value as AdminReviewStatus)}>{[...statuses,...(statuses.some(item=>item.value===status)?[]:[{value:status,label:status,color:"#dbeafe"}])].map(item=><option key={item.value} value={item.value} style={{backgroundColor:item.color}}>{item.label}</option>)}</select></label><button className="primary-btn" disabled={saving||status===processStatus} onClick={async()=>{setSaving(true);try{await onSave(status)}finally{setSaving(false)}}}>{saving?"Сохранение…":"Сохранить статус"}</button></section>;
}
function isAssessmentFinalized(row: RequestRow) {
  return ["Утверждено", "Отклонено"].includes(row.status) && Boolean(row.documentAiReview);
}
function documentReviewOutcome(row: RequestRow) {
  if (!row.documentAiReview) return "Ожидает AI-проверки";
  const outcome: Record<string,string> = { pass: "AI не выявил явных расхождений", review: "AI отметил пункты для проверки", fail: "AI обнаружил несоответствия", manual_check: "Нужна ручная проверка" };
  return outcome[row.documentAiReview.overall] || "AI-проверка завершена";
}
function riskBandLabel(score: number, language: PortalLanguage) {
  if (language === "en") return score > 75 ? "CRITICAL" : score > 50 ? "HIGH" : score > 25 ? "MEDIUM" : "LOW";
  if (language === "pl") return score > 75 ? "KRYTYCZNE" : score > 50 ? "WYSOKIE" : score > 25 ? "ŚREDNIE" : "NISKIE";
  return score > 75 ? "КРИТИЧЕСКИЙ" : score > 50 ? "ВЫСОКИЙ" : score > 25 ? "СРЕДНИЙ" : "НИЗКИЙ";
}
function reviewDigest(row: RequestRow, language: PortalLanguage) {
  const review = row.documentAiReview;
  const copy = language === "en"
    ? { pending: "AI: not checked", passed: "passed", attention: "attention", manual: "manual", vies: "VAT/VIES", krs: "KRS" }
    : language === "pl"
      ? { pending: "AI: nie sprawdzono", passed: "zgodne", attention: "uwaga", manual: "ręcznie", vies: "VAT/VIES", krs: "KRS" }
      : { pending: "AI: не проверено", passed: "совпало", attention: "внимание", manual: "вручную", vies: "VAT/VIES", krs: "KRS" };
  if (!review) return copy.pending;
  const checks = Array.isArray(review.checks) ? review.checks : [];
  const passed = checks.filter(item => ["pass", "passed", "match", "valid", "ok"].includes(String(item.status || "").toLowerCase())).length;
  const attention = checks.length - passed;
  const manual = (review.manualChecks?.length || 0) + (review.missingDocuments?.length || 0) + (review.unsupportedDocuments?.length || 0);
  const parts = [`AI: ${passed} ${copy.passed}`];
  if (attention) parts.push(`${attention} ${copy.attention}`);
  if (manual) parts.push(`${manual} ${copy.manual}`);
  if (row.viesCheck) parts.push(`${copy.vies}: ${row.viesCheck.status === "valid" ? "✓" : row.viesCheck.status === "invalid" ? "!" : "?"}`);
  if (row.krsCheck) parts.push(`${copy.krs}: ${row.krsCheck.status === "found" ? "✓" : row.krsCheck.status === "not_found" ? "!" : "?"}`);
  return parts.join(" · ");
}
function getCargoRisk(row: RequestRow, cargoRules: CargoRule[], highValueThreshold: number) {
  const rule = cargoRules.find(item => item.name.trim().toLocaleLowerCase() === row.goods.trim().toLocaleLowerCase());
  const exceedsThreshold = (row.currency || "EUR") === "EUR" && Number(row.value) >= highValueThreshold;
  const high = rule ? rule.highValue || exceedsThreshold : row.highValue === true || exceedsThreshold;
  return { rule, high, classified: Boolean(rule) || high };
}
function cargoRiskLabel(high: boolean, classified: boolean, language: PortalLanguage) {
  return language === "en" ? (high ? "HIGH RISK" : classified ? "LOW RISK" : "NOT CLASSIFIED")
    : language === "pl" ? (high ? "WYSOKIE RYZYKO" : classified ? "NISKIE RYZYKO" : "NIESKLASYFIKOWANE")
      : (high ? "HIGH RISK" : classified ? "LOW RISK" : "НЕ КЛАССИФИЦИРОВАН");
}
function RequestTable({rows,onSelect,compact=false,columns=defaultPortalConfig.tableColumns,processStatuses=defaultPortalConfig.processStatuses,language="ru",aiCheckingIds,showReviewDigest=true,cargoRules=defaultPortalConfig.cargoRules,highValueThreshold=defaultPortalConfig.highValueThreshold}:{rows:RequestRow[];onSelect:(r:RequestRow)=>void;compact?:boolean;columns:PortalConfig["tableColumns"];processStatuses:PortalConfig["processStatuses"];language?:PortalLanguage;aiCheckingIds?:Set<string>;showReviewDigest?:boolean;cargoRules:CargoRule[];highValueThreshold:number}) {
  const labels: Record<PortalConfig["tableColumns"][number],string> = { company:"Компания / заявка", country:"Страна", vehicle:"Номера ТС", freightExchange:"Биржа груза", cargo:"Cargo", value:"Груз value", carrierRisk:"Риск перевозчика", cargoRisk:"Риск груза", status:"Статус", managerApproval:"Manager Approval" };
  return <div className="table-wrap"><table><thead><tr>{columns.map(key=><th key={key}>{labels[key]}</th>)}<th></th></tr></thead><tbody>{rows.map(r=>{
    const finalized = isAssessmentFinalized(r);
    const cargoAssessment = getCargoRisk(r,cargoRules,highValueThreshold);
    const cargoIsHighRisk = cargoAssessment.high;
    const cargoRiskText = cargoRiskLabel(cargoAssessment.high,cargoAssessment.classified,language);
    const pending = language === "en" ? "Awaiting AI + Approver" : language === "pl" ? "Oczekuje na AI + Approver" : "Ожидает AI + Approver";
    const cells: Record<PortalConfig["tableColumns"][number],React.ReactNode> = {
      company:<div className="company-cell"><div className="company-icon"><Building2 size={16}/></div><div><strong>{r.company}</strong><small>{r.id} · {r.country}</small>{aiCheckingIds?.has(r.id)&&<small className="pill warning">AI проверяет документы…</small>}{r.createdByName && <small>Заявку добавил: {r.createdByName}</small>}<small><span>Заявка добавлена:</span> {formatRequestDate(r.date, language)}</small>{r.lafRequested&&<small className="route-subline"><Pill tone="high">LAF · собственная ответственность</Pill></small>}</div></div>,
      country:<Pill tone="neutral">{r.country}</Pill>,
      vehicle:<span className="vehicle-number">{r.vehicle||"Не указано"}</span>,
      freightExchange:<Pill tone="neutral">{r.freightExchange||"Не указана"}</Pill>,
      cargo:<><span className="cargo-name">{r.goods}</span><small className="route-subline">{r.origin||"Отправление не указано"} → {r.destination||"Назначение не указано"}</small>{r.description&&<small className="route-subline">Комментарий Spediteur: {r.description}</small>}{r.remarks&&r.remarks!==r.vehicle&&<small className="route-subline">Примечания: {r.remarks}</small>}</>,
      value:<span className="amount">{money(r.value,r.currency||"EUR")}</span>,
      carrierRisk:finalized&&typeof r.documentAiReview?.carrierRiskScore==="number"?<small className="score-pending">{r.documentAiReview.carrierRiskScore}/100 · {riskBandLabel(r.documentAiReview.carrierRiskScore,language)}</small>:<small className="score-pending">{finalized&&r.documentAiReview?(language==="en"?"AI: rerun review for score":language==="pl"?"AI: ponów kontrolę, aby uzyskać ocenę":"AI: повторите проверку для оценки"):pending}</small>,
      cargoRisk:<div className="cargo-risk-cell"><Pill tone={cargoIsHighRisk?"high":cargoAssessment.classified?"success":"warning"}>{cargoRiskText}</Pill>{finalized&&typeof r.documentAiReview?.cargoRiskScore==="number"&&<small className="score-pending">AI: {r.documentAiReview.cargoRiskScore}/100 · {riskBandLabel(r.documentAiReview.cargoRiskScore,language)}</small>}</div>,
      status:<><Pill tone={["Проверено","Утверждено"].includes(r.status)?"success":r.status==="Отклонено"?"critical":r.status==="Демо-режим"?"neutral":"warning"}>{r.status}</Pill><small className="route-subline">{processStatuses.find(item=>item.value===(r.processStatus||"01. For verification"))?.label||r.processStatus||"01. For verification"}</small>{showReviewDigest&&<small className="route-subline review-digest">{reviewDigest(r,language)}</small>}{r.lafRequested&&<small className="route-subline"><Pill tone="high">LAF · Manager Approval</Pill></small>}</>,
      managerApproval:<span className={"manager-approval-indicator "+(r.managerApproval?"confirmed":"")} title={r.managerApproval?"Manager подтвердил":"Ожидается подтверждение Manager"} aria-label={r.managerApproval?"Manager подтвердил":"Ожидается подтверждение Manager"}>{r.managerApproval?"✓":""}</span>,
    };
    return <tr key={r.id} onClick={()=>onSelect(r)} className="click-row">{columns.map(key=><td key={key}>{cells[key]}</td>)}<td><button className="row-arrow" aria-label={"Open "+r.id} onClick={e=>{e.stopPropagation();onSelect(r)}}>↗</button></td></tr>;
  })}{rows.length===0&&<tr><td colSpan={columns.length+1} className="empty-table">No requests match your search.</td></tr>}</tbody></table></div>;
}
function DocumentAiReport({review}:{review:DocumentAiReview}) {
  const tone=review.overall==="pass"?"success":review.overall==="fail"?"critical":"warning";
  const label=review.overall==="pass"?"Критичных расхождений не найдено":review.overall==="fail"?"Обнаружены серьёзные несоответствия":review.overall==="review"?"Найдены пункты для проверки":"Нужна ручная проверка";
  const attention=review.checks.filter(check=>check.status!=="pass");
  const clean=review.checks.filter(check=>check.status==="pass");
  const checkCard=(check:DocumentAiReview["checks"][number],index:number)=><article className="document-ai-check" key={index}><div><strong>{check.name||"Пункт проверки"}</strong><Pill tone={check.status==="pass"?"success":check.status==="mismatch"||check.status==="expired"?"critical":"warning"}>{check.status||"manual_check"}</Pill></div><small>{check.category ? `${documentCategoryLabels[check.category as DocumentCategory] || check.category} · ` : ""}{check.document||"Документ не определён"}{check.page ? ` · стр. ${check.page}` : ""}</small>{check.details&&<p>{check.details}</p>}{check.evidence&&<blockquote>«{check.evidence}»</blockquote>}</article>;
  const sourceLabel=(status:string)=>({valid:"Действителен по VIES",invalid:"Недействителен по VIES",found:"Запись найдена",not_found:"Запись не найдена",unavailable:"Нет ответа источника",not_checked:"Не проверялось"} as Record<string,string>)[status]||status;
  const sourceTone=(status:string)=>status==="valid"||status==="found"?"success":status==="invalid"||status==="not_found"?"critical":"warning";
  return <div className="document-ai-report">
    <div className="document-ai-heading"><strong>Отчёт проверки перевозчика</strong><Pill tone={tone}>{label}</Pill></div>
    {review.caseSnapshot&&<section className="ai-case-snapshot"><h4>Данные заявки</h4><div><span>Компания</span><strong>{review.caseSnapshot.company} · {review.caseSnapshot.country}</strong><span>VAT</span><strong>{review.caseSnapshot.vat}</strong><span>Груз</span><strong>{review.caseSnapshot.cargo} · {money(Number(review.caseSnapshot.value)||0,review.caseSnapshot.currency)}</strong><span>Маршрут</span><strong>{review.caseSnapshot.route}</strong><span>Транспорт</span><strong>{review.caseSnapshot.vehicle}</strong></div></section>}
    {(typeof review.carrierRiskScore === "number" || typeof review.cargoRiskScore === "number") ? <section className="ai-risk-summary"><h4>Оценка AI · 0–100, не вероятность мошенничества</h4><div className="ai-risk-scores">{typeof review.carrierRiskScore === "number" && <div><span>Риск перевозчика</span><strong>{review.carrierRiskScore}/100 · {riskBandLabel(review.carrierRiskScore,"ru")}</strong></div>}{typeof review.cargoRiskScore === "number" && <div><span>AI-риск груза</span><strong>{review.cargoRiskScore}/100 · {riskBandLabel(review.cargoRiskScore,"ru")}</strong></div>}<div><span>Уверенность</span><strong>{review.riskConfidence ?? 0}%</strong></div></div>{review.riskRationale&&<p>{review.riskRationale}</p>}</section> : <div className="notice">В сохранённом AI-отчёте нет оценки риска. Запустите AI-проверку ещё раз, чтобы получить оценку перевозчика.</div>}
    <p>{review.summary}</p>
    {review.reconciliations&&review.reconciliations.length>0&&<section className="ai-reconciliation"><h4>Сверка заявки, реестров и документов</h4><p className="ai-reconciliation-intro">Сопоставление по доступным источникам. Совпадение данных не подтверждает подлинность документов.</p><div className="ai-reconciliation-list">{review.reconciliations.map((item,index)=>{
      const labels:Record<string,string>={match:"Совпадает",mismatch:"Расхождение",not_present:"Нет в документе",uncertain:"Не удалось сопоставить"};
      const tone=item.status==="match"?"success":item.status==="mismatch"?"critical":"warning";
      return <article className={"ai-reconciliation-item "+item.status} key={item.field+"-"+index}><div className="ai-reconciliation-top"><strong>{item.field}</strong><Pill tone={tone}>{labels[item.status]||labels.uncertain}</Pill></div>{item.claimedValue&&<p><b>В заявке / реестре:</b> {item.claimedValue}</p>}{item.documentValues.length>0&&<p><b>В документах:</b> {item.documentValues.join(" · ")}</p>}{item.details&&<p>{item.details}</p>}{item.references.length>0&&<small>С чем сверяли: {item.references.join(" · ")}</small>}{item.evidence&&<blockquote>«{item.evidence}»</blockquote>}</article>;
    })}</div></section>}
    {review.nextStep&&<section className="ai-next-step"><h4>Следующий шаг</h4><p>{review.nextStep}</p></section>}
    {review.sourceChecks&&review.sourceChecks.length>0&&<section><h4>Проверки по внешним источникам</h4>{review.sourceChecks.map((check,index)=><article className="document-ai-check" key={index}><div><strong>{check.name}</strong><Pill tone={sourceTone(check.status)}>{sourceLabel(check.status)}</Pill></div><p>{check.details}</p><small>{check.checkedAt?new Date(check.checkedAt).toLocaleString("ru-RU"):"Проверка ещё не запускалась"} · <a href={check.sourceUrl} target="_blank" rel="noreferrer">Источник</a></small></article>)}</section>}
    {attention.length>0&&<section><h4>Что требует внимания</h4><div className="document-ai-checks">{attention.map(checkCard)}</div></section>}
    {clean.length>0&&<section><h4>Что прошло проверку по документам</h4><div className="document-ai-checks">{clean.map(checkCard)}</div></section>}
    {review.checks.length===0&&<p>По документам нет распознанных пунктов проверки. Нужна ручная оценка.</p>}
    {review.missingDocuments.length>0&&<section><h4>Не приложено</h4><ul>{review.missingDocuments.map((item,index)=><li key={index}>{item}</li>)}</ul></section>}
    {review.manualChecks.length>0&&<section><h4>Что не удалось проверить автоматически</h4><ul>{review.manualChecks.map((item,index)=><li key={index}>{item}</li>)}</ul></section>}
    {review.unsupportedDocuments.length>0&&<section><h4>Не анализировались (формат DOC/DOCX)</h4><ul>{review.unsupportedDocuments.map((item,index)=><li key={index}>{item}</li>)}</ul></section>}
    <small>{review.documents.join(", ")} · Проверено {new Date(review.generatedAt).toLocaleString("ru-RU")}</small>
    <div className="document-ai-caveat">{review.caveat}</div>
  </div>;
}
function AssessmentDetail({row,onClose,onReviewActivity,onReviewComplete,cargoRules,highValueThreshold,onEdit,role,canWrite,language,processStatuses,onWorkflow,onAdminUpdate,onProcessStatus,onCarrierUpdate,onDownload,onViesCheck,onKrsCheck}:{row:RequestRow;onClose:()=>void;onReviewActivity?:(checking:boolean)=>void;onReviewComplete?:(review:DocumentAiReview)=>void;cargoRules:CargoRule[];highValueThreshold:number;onEdit:(row:RequestRow)=>void;role:DemoRole;canWrite:boolean;language:PortalLanguage;processStatuses:PortalConfig["processStatuses"];onWorkflow:(action:"request_info"|"approve"|"reject",note:string)=>void;onAdminUpdate:(managerApproval:boolean)=>void;onProcessStatus:(status:AdminReviewStatus)=>void;onCarrierUpdate:(abonaStatus:AbonaStatus,carrierCategory:CarrierCategory)=>void;onDownload:(documentId:string,name:string)=>void;onViesCheck:()=>Promise<void>;onKrsCheck:()=>Promise<void>}) {
  const [documentReview, setDocumentReview] = useState<DocumentAiReview | undefined>(row.documentAiReview);
  const [documentReviewError, setDocumentReviewError] = useState("");
  const [documentReviewLoading, setDocumentReviewLoading] = useState(false);
  const [documentConsent, setDocumentConsent] = useState(false);
  useEffect(() => { const onEscape = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); onClose(); } }; window.addEventListener("keydown", onEscape); return () => window.removeEventListener("keydown", onEscape); }, [onClose]);
  useEffect(() => { setDocumentReview(row.documentAiReview); setDocumentReviewError(""); setDocumentConsent(false); }, [row.id, row.documentAiReview]);
  async function runDocumentReview() {
    setDocumentReviewLoading(true);
    onReviewActivity?.(true);
    setDocumentReviewError("");
    try {
      const result = await reviewCarrierDocumentsWithOpenAI({ data: {
        requestId: row.id,
        actorRole: role === "Admin" ? "Admin" : "Approver",
        consent: true,
      }});
      const reviewed = result.review as DocumentAiReview;
      setDocumentReview(reviewed);
      onReviewComplete?.(reviewed);
    } catch (error) {
      setDocumentReviewError(error instanceof Error ? error.message : "Не удалось проверить документы.");
    } finally {
      onReviewActivity?.(false);
      setDocumentReviewLoading(false);
    }
  }
  return <div className="detail-backdrop" onClick={event=>{if(event.target===event.currentTarget) onClose();}}><div className="detail-drawer" role="dialog" aria-modal="true" aria-label={`Детали заявки ${row.company}`}><div className="detail-header"><div><div className="eyebrow">ДЕТАЛИ ПРОВЕРКИ</div><h2>{row.company}</h2><p>{row.id} · {row.date}</p></div><div style={{display:"flex",gap:7}}>{(role === "Spediteur" || role === "Admin") && canWrite && !["Утверждено","Отклонено"].includes(row.status) && <button className="secondary-btn" onClick={()=>onEdit(row)}>Редактировать заявку</button>}<button className="icon-button" onClick={onClose} aria-label="Закрыть (Esc)" title="Закрыть (Esc)"><X size={18}/></button></div></div><div className="detail-warning"><AlertTriangle size={17}/><span>Только демонстрационные данные. VIES выполняется автоматически при создании заявки; KRS автоматически проверяется для польского VAT/NIP. Повторная проверка доступна вручную. KREPTD ожидает официальный сертификат GITD.</span></div>{(role === "Approver" || role === "Admin") && canWrite && <section className="workflow-actions document-ai-panel"><strong>AI-проверка документов · Approver и Admin</strong><p>AI не запускается при создании заявки. Admin или Approver может отдельно запустить анализ после просмотра документов и подтверждения передачи файлов в OpenAI. Проверяются приложенные документы: читаемость, тип документа, компанию, номера ТС, страховку и срок её действия, лицензии и расхождения с данными заявки. Результат содержит выводы, доказательства и пункты для ручной проверки. Поддерживаются PDF, PNG и JPG.</p>{row.documents?.length ? <><label className="document-ai-consent"><input type="checkbox" checked={documentConsent} onChange={event=>setDocumentConsent(event.target.checked)}/><span>Я разрешаю передать PDF/PNG/JPG из этой заявки в OpenAI для анализа. В документах могут быть данные компании и персональные данные.</span></label><button className="secondary-btn" disabled={documentReviewLoading||!documentConsent} onClick={()=>void runDocumentReview()}>{documentReviewLoading ? "AI проверяет документы…" : "Запустить AI-проверку документов"}</button>{documentReviewLoading&&<><button className="text-btn" onClick={onClose}>Свернуть и открыть другую заявку</button><small>Проверка продолжится в фоне; результат сохранится в этой заявке.</small></>}</> : <p>Сначала Spediteur должен загрузить документы в заявку.</p>}{documentReviewError && <p role="alert">{documentReviewError}</p>}{documentReview && <DocumentAiReport review={documentReview}/>}</section>}
{role !== "Spediteur" && <><ViesCheckPanel result={row.viesCheck} onCheck={onViesCheck} canWrite={canWrite}/>{row.country.toLowerCase().includes("польш")&&<><KrsCheckPanel result={row.krsCheck} vat={row.vat} onCheck={onKrsCheck} canWrite={canWrite}/><section className="workflow-actions"><strong>KREPTD · реестр транспортных разрешений Польши</strong><p>Автоматический доступ GITD ещё не включён: для него требуется официальный сертификат. Пока используйте реестр вручную; портал не записывает ручной просмотр как успешную проверку.</p><a className="secondary-btn" href="https://kreptd.gitd.gov.pl/" target="_blank" rel="noreferrer">Открыть официальный реестр KREPTD</a> <a href="https://www.gov.pl/web/gitd/api-publiczne" target="_blank" rel="noreferrer">Как запросить сертификат API у GITD</a></section><section className="workflow-actions"><strong>NorthData · европейский поиск компаний</strong><p>Поиск в открытом сайте доступен вручную. Компания: {row.company} · VAT: {row.vat || "не указан"}. Вставьте один из этих идентификаторов в поиск NorthData и сверяйте сведения с официальным реестром страны.</p><a className="secondary-btn" href="https://www.northdata.com/" target="_blank" rel="noreferrer">Открыть поиск NorthData</a><small>Портал не выполняет скрытый браузерный сбор страниц и не отмечает ручной поиск как автоматическую проверку.</small></section></>}</>}{row.status === "На согласовании" && (role === "Approver" || role === "Admin") && canWrite && <WorkflowActions note={row.approverNote || ""} managerApproval={row.managerApproval === true} requiresManagerApproval={row.lafRequested === true} onAction={(action,note)=>onWorkflow(action,note)}/>}{role === "Admin" && canWrite && <AdminReviewControls managerApproval={row.managerApproval === true} onSave={onAdminUpdate}/>}{canWrite && <ProcessStatusControl processStatus={row.processStatus || "01. For verification"} statuses={processStatuses} onSave={onProcessStatus}/>}{canWrite && <SharedCarrierControls abonaStatus={row.abonaStatus || abonaStatuses[0]} carrierCategory={row.carrierCategory || carrierCategories[0]} onSave={onCarrierUpdate}/>}<div className="note-box"><CircleHelp size={16}/><span>{isAssessmentFinalized(row) ? `Проверка завершена: ${documentReviewOutcome(row)}. Оценка перевозчика рассчитывается AI после проверки документов и решения Approver; категория груза берётся из каталога Admin.` : "Оценка ожидает проверки документов AI и решения Approver. До этого этапа числовой риск не показывается."}</span></div><div className="detail-fields"><div><span>Заявку добавил</span><strong>{row.createdByName || row.createdByRole || "Не указано"}{row.createdByEmail ? ` · ${row.createdByEmail}` : ""}</strong></div><div><span>Наличие в ABONA</span><strong>{row.abonaStatus || "Не указано в демо-записи"}</strong></div><div><span>Статус LAF</span><strong>{row.lafRequested ? "08.5 LAF for Manager approval!" : "LAF не выбран"}</strong></div><div><span>Manager Approval</span><label className={`detail-manager-approval ${row.managerApproval ? "confirmed" : ""}`}><input type="checkbox" checked={row.managerApproval === true} disabled aria-label="Manager Approval"/><strong>{row.managerApproval ? "Подтверждено на свой страх и риск" : "Ожидается"}</strong></label></div><div><span>Статус проверки (Admin)</span><strong>{processStatuses.find(item=>item.value===(row.processStatus||"01. For verification"))?.label||row.processStatus||"01. For verification"}</strong></div><div><span>Lief.Nr.</span><strong>{row.liefNr || "Не указано"}</strong></div><div><span>Транспорт</span><strong>{row.transport || "Автомобильный"}</strong></div><div><span>Категория перевозчика</span><strong>{row.carrierCategory || "Не указано в демо-записи"}</strong></div><div><span>Груз повышенного риска</span><strong>{row.highValue === undefined ? "Не определена" : row.highValue ? "Сработало (EUR ≥ 100 000)" : "Не сработало"}</strong></div><div><span>НДС (VAT)</span><strong>{row.vat}</strong></div><div><span>{language==="ru"?"Адрес компании":language==="pl"?"Adres firmy":"Company address"}</span><strong>{row.registeredAddress || "Не указано"}</strong></div><div><span>{language==="ru"?"Страховка":language==="pl"?"Ubezpieczenie":"Insurance policy"}</span><strong>{row.insurancePolicyNumber || "Не указано"}{row.insuranceCoverage ? ` · ${row.insuranceCoverage}` : ""}</strong></div><div><span>{language==="ru"?"Страховка до":language==="pl"?"Ubezpieczenie do":"Insurance until"}</span><strong>{row.insuranceValidUntil || "Не указано"}</strong></div><div><span>{language==="ru"?"Лицензия":language==="pl"?"Licencja":"Licence"}</span><strong>{row.licenseNumber || "Не указано"}</strong></div><div><span>{language==="ru"?"Лицензия до":language==="pl"?"Licencja do":"Licence until"}</span><strong>{row.licenseValidUntil || "Не указано"}</strong></div><div><span>E-mail</span><strong>{row.email}</strong></div><div><span>Груз</span><strong>{row.goods}</strong></div><div><span>Регистрационные номера ТС</span><strong>{row.vehicle || "Не указано"}</strong></div><div><span>Маршрут</span><strong>{row.origin || "Не указано"} → {row.destination || "Не указано"}</strong></div><div><span>Комментарий Spediteur / описание груза</span><strong>{row.description || "Нет"}</strong></div><div><span>Примечания</span><strong>{row.remarks || "Нет"}</strong></div><div><span>Вложения</span><strong>{row.attachments?.length ? row.attachments.join(", ") : "Нет"}</strong></div><div><span>Стоимость</span><strong>{money(row.value,row.currency || "EUR")}</strong></div><div><span>Решение</span><strong>{row.status}</strong></div><div><span>Комментарий Approver</span><strong>{row.approverNote || "Нет"}</strong></div><div><span>Статус источника</span><strong>{row.viesCheck ? "VIES · " + (row.viesCheck.status === "valid" ? "действителен" : row.viesCheck.status === "invalid" ? "недействителен" : "нет результата") : "Не запрашивался"}</strong></div></div><h3 className="evidence-title">Документы для ручной проверки</h3>{row.documents?.length ? row.documents.map(document=><div className="evidence-row" key={document.id}><FileSearch size={16}/><span>{document.category ? `${documentCategoryLabels[document.category] || document.category} · ` : ""}{document.name} · {(document.size/1024).toFixed(0)} КБ</span>{role !== "Spediteur" && canWrite && <button className="secondary-btn" onClick={()=>onDownload(document.id,document.name)}>Скачать документ</button>}<Pill tone="success">Файл в демо-хранилище</Pill></div>) : <div className="evidence-row"><FileSearch size={16}/><span>Загруженных файлов пока нет. Выбранные в демо-документы сохраняются после сохранения заявки.</span><Pill tone="neutral">Нет файла</Pill></div>}<div className="note-box"><LockKeyhole size={16}/><span>AI-проверка оценивает содержимое приложенных документов, но не подтверждает их подлинность и не заменяет официальный реестр.</span></div><h3 className="evidence-title">Список проверок</h3>{[{name:"НДС (VAT) / VIES",status:row.viesCheck ? (row.viesCheck.status === "valid" ? "Действителен по ответу VIES" : row.viesCheck.status === "invalid" ? "Недействителен по ответу VIES" : "Источник не ответил") : "Не проверено",tone:row.viesCheck?.status==="valid"?"success":row.viesCheck?.status==="invalid"?"critical":"warning"},{name:"Польский реестр KRS",status:!["польш","poland","polska"].some(part=>row.country.toLowerCase().includes(part))?"Не применимо к стране заявки":row.krsCheck?(row.krsCheck.status==="found"?"Запись найдена":row.krsCheck.status==="not_found"?"Запись не найдена":"Источник не ответил"):"Не проверено",tone:row.krsCheck?.status==="found"?"success":row.krsCheck?.status==="not_found"?"critical":"warning"},{name:"Возраст домена и DNS",status:"Не подключено",tone:"neutral"},{name:"Проверка санкционных списков",status:"Не подключено",tone:"neutral"},...(row.documentAiReview?.checks||[]).map((check,index)=>({name:`AI · ${check.name||"Проверка документа"}${check.document?` · ${check.document}`:""} · ${index+1}`,status:check.status==="pass"?"Совпало":check.status==="mismatch"?"Расхождение":check.status==="expired"?"Срок истёк":check.status==="missing"?"Не найдено":check.status==="unreadable"?"Не удалось прочитать":"Нужна ручная проверка",tone:check.status==="pass"?"success":check.status==="mismatch"||check.status==="expired"?"critical":"warning"})),...(row.documentAiReview?.missingDocuments||[]).map((item,index)=>({name:`Документ не покрыт AI · ${item} · ${index+1}`,status:"Не проверен AI",tone:"warning"})),...(row.documentAiReview?.manualChecks||[]).map((item,index)=>({name:`Ручная проверка · ${index+1}`,status:item,tone:"warning"})),...(row.documentAiReview?.unsupportedDocuments||[]).map((item,index)=>({name:`Формат не анализировался · ${index+1}`,status:item,tone:"warning"})),{name:"Риск груза",status:cargoRiskLabel(getCargoRisk(row,cargoRules,highValueThreshold).high,getCargoRisk(row,cargoRules,highValueThreshold).classified,"ru"),tone:getCargoRisk(row,cargoRules,highValueThreshold).high?"critical":getCargoRisk(row,cargoRules,highValueThreshold).classified?"success":"warning"}].map((item,index)=><div className="evidence-row" key={`${item.name}-${index}`}><CircleHelp size={16}/><span>{item.name}</span><Pill tone={item.tone}>{item.status}</Pill></div>)}</div></div>; }
