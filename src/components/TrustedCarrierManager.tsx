import { useEffect, useState, type FormEvent } from "react";
import { deleteTrustedCarrier, listTrustedCarriers, saveTrustedCarrier } from "../lib/api/requests.functions";

type PortalLanguage = "ru" | "en" | "pl";
type Carrier = {
  id: string;
  vat: string;
  company: string;
  country: string;
  address: string;
  email?: string;
  insurancePolicyNumber?: string;
  insuranceValidUntil?: string;
  insuranceCoverage?: string;
  licenseNumber?: string;
  licenseValidUntil?: string;
  updatedAt: string;
};
const copy = {
  ru: {
    title: "Постоянные перевозчики",
    subtitle: "Добавляйте проверенных перевозчиков один раз. При вводе их VAT в заявке данные подставятся автоматически.",
    add: "Добавить перевозчика",
    edit: "Редактировать",
    remove: "Удалить",
    save: "Сохранить",
    cancel: "Отмена",
    vat: "VAT / NIP",
    company: "Название компании",
    country: "Страна (код ISO)",
    address: "Юридический адрес",
    email: "Контактный e-mail",
    insuranceNumber: "Номер страховки",
    insuranceUntil: "Страховка действительна до",
    insuranceCoverage: "Страховое покрытие",
    licenseNumber: "Номер лицензии",
    licenseUntil: "Лицензия действительна до",
    list: "Сохранённые перевозчики",
    empty: "Пока нет постоянных перевозчиков.",
    hint: "Совпадение выполняется по точному VAT/NIP. Данные профиля подставляются в форму заявки; AI и VIES продолжают работать отдельно.",
    loading: "Загрузка…",
    saved: "Карточка перевозчика сохранена.",
    deleted: "Перевозчик удалён.",
    error: "Не удалось сохранить изменения.",
    match: "совпадение",
  },
  en: {
    title: "Regular carriers",
    subtitle: "Save recurring carriers once. Their details will be filled automatically when their VAT is entered in a request.",
    add: "Add carrier",
    edit: "Edit",
    remove: "Delete",
    save: "Save",
    cancel: "Cancel",
    vat: "VAT / NIP",
    company: "Company name",
    country: "Country (ISO code)",
    address: "Registered address",
    email: "Contact email",
    insuranceNumber: "Insurance policy number",
    insuranceUntil: "Insurance valid until",
    insuranceCoverage: "Insurance coverage",
    licenseNumber: "Licence number",
    licenseUntil: "Licence valid until",
    list: "Saved carriers",
    empty: "No regular carriers saved yet.",
    hint: "Matching uses the exact VAT/NIP. Profile details are filled into the request form; AI and VIES checks continue separately.",
    loading: "Loading…",
    saved: "Carrier profile saved.",
    deleted: "Carrier deleted.",
    error: "Could not save the changes.",
    match: "match",
  },
  pl: {
    title: "Stali przewoźnicy",
    subtitle: "Zapisz stałych przewoźników raz. Ich dane zostaną automatycznie uzupełnione po wpisaniu VAT we wniosku.",
    add: "Dodaj przewoźnika",
    edit: "Edytuj",
    remove: "Usuń",
    save: "Zapisz",
    cancel: "Anuluj",
    vat: "VAT / NIP",
    company: "Nazwa firmy",
    country: "Kraj (kod ISO)",
    address: "Adres siedziby",
    email: "Kontaktowy e-mail",
    insuranceNumber: "Numer polisy",
    insuranceUntil: "Ubezpieczenie ważne do",
    insuranceCoverage: "Zakres ubezpieczenia",
    licenseNumber: "Numer licencji",
    licenseUntil: "Licencja ważna do",
    list: "Zapisani przewoźnicy",
    empty: "Nie zapisano jeszcze stałych przewoźników.",
    hint: "Dopasowanie odbywa się po dokładnym numerze VAT/NIP. Dane profilu są uzupełniane we wniosku; AI i VIES działają niezależnie.",
    loading: "Ładowanie…",
    saved: "Zapisano profil przewoźnika.",
    deleted: "Usunięto przewoźnika.",
    error: "Nie udało się zapisać zmian.",
    match: "dopasowanie",
  },
} satisfies Record<PortalLanguage, Record<string, string>>;

export function TrustedCarrierManager({ language, canWrite }: { language: PortalLanguage; canWrite: boolean }) {
  const t = copy[language];
  const [carriers, setCarriers] = useState<Carrier[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [editingVat, setEditingVat] = useState<string | null>(null);
  const [vat, setVat] = useState("");
  const [company, setCompany] = useState("");
  const [country, setCountry] = useState("");
  const [address, setAddress] = useState("");
  const [email, setEmail] = useState("");
  const [insurancePolicyNumber, setInsurancePolicyNumber] = useState("");
  const [insuranceValidUntil, setInsuranceValidUntil] = useState("");
  const [insuranceCoverage, setInsuranceCoverage] = useState("");
  const [licenseNumber, setLicenseNumber] = useState("");
  const [licenseValidUntil, setLicenseValidUntil] = useState("");
  const reset = () => {
    setEditingVat(null); setVat(""); setCompany(""); setCountry(""); setAddress(""); setEmail("");
    setInsurancePolicyNumber(""); setInsuranceValidUntil(""); setInsuranceCoverage(""); setLicenseNumber(""); setLicenseValidUntil("");
  };
  async function refresh() {
    setBusy(true);
    try {
      const result = await listTrustedCarriers({ data: { actorRole: "Admin" } });
      setCarriers(result.carriers as Carrier[]);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : t.error);
    } finally { setBusy(false); }
  }
  useEffect(() => { void refresh(); }, []);
  function beginEdit(item: Carrier) {
    setEditingVat(item.vat); setVat(item.vat); setCompany(item.company); setCountry(item.country); setAddress(item.address);
    setEmail(item.email || ""); setInsurancePolicyNumber(item.insurancePolicyNumber || "");
    setInsuranceValidUntil(item.insuranceValidUntil || ""); setInsuranceCoverage(item.insuranceCoverage || "");
    setLicenseNumber(item.licenseNumber || ""); setLicenseValidUntil(item.licenseValidUntil || ""); setNotice("");
  }
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setNotice("");
    try {
      await saveTrustedCarrier({ data: { actorRole: "Admin", vat, company, country, address, email, insurancePolicyNumber, insuranceValidUntil, insuranceCoverage, licenseNumber, licenseValidUntil } });
      await refresh(); reset(); setNotice(t.saved);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : t.error);
    } finally { setBusy(false); }
  }
  async function remove(item: Carrier) {
    if (!window.confirm(`${t.remove} ${item.company} (${item.vat})?`)) return;
    setBusy(true); setNotice("");
    try {
      await deleteTrustedCarrier({ data: { actorRole: "Admin", vat: item.vat, countryCode: item.country } });
      await refresh(); if (editingVat === item.vat) reset(); setNotice(t.deleted);
    } catch (error) { setNotice(error instanceof Error ? error.message : t.error); }
    finally { setBusy(false); }
  }
  return <><div className="page-heading"><div><div className="eyebrow">ADMIN / MANAGER</div><h1>{t.title}</h1><p>{t.subtitle}</p></div><button className="secondary-btn" onClick={() => { reset(); setNotice(""); }}>{t.add}</button></div>
    <section className="panel">
      <div className="panel-heading"><div><h2>{editingVat ? t.edit : t.add}</h2><p>{t.hint}</p></div></div>
      {!canWrite && <div className="editor-notice">Изменения доступны только в preview-среде.</div>}
      <form className="form-grid" onSubmit={save}>
        <label>{t.vat} *<input required value={vat} onChange={event => setVat(event.target.value)} placeholder="PL1234567890" disabled={!canWrite || busy}/></label>
        <label>{t.company} *<input required minLength={2} value={company} onChange={event => setCompany(event.target.value)} disabled={!canWrite || busy}/></label>
        <label>{t.country} *<input required value={country} onChange={event => setCountry(event.target.value)} placeholder="PL" disabled={!canWrite || busy}/></label>
        <label className="full-field">{t.address} *<input required value={address} onChange={event => setAddress(event.target.value)} disabled={!canWrite || busy}/></label>
        <label>{t.email}<input type="email" value={email} onChange={event => setEmail(event.target.value)} disabled={!canWrite || busy}/></label>
        <label>{t.insuranceNumber}<input value={insurancePolicyNumber} onChange={event => setInsurancePolicyNumber(event.target.value)} disabled={!canWrite || busy}/></label>
        <label>{t.insuranceUntil}<input type="date" value={insuranceValidUntil} onChange={event => setInsuranceValidUntil(event.target.value)} disabled={!canWrite || busy}/></label>
        <label>{t.insuranceCoverage}<input value={insuranceCoverage} onChange={event => setInsuranceCoverage(event.target.value)} disabled={!canWrite || busy}/></label>
        <label>{t.licenseNumber}<input value={licenseNumber} onChange={event => setLicenseNumber(event.target.value)} disabled={!canWrite || busy}/></label>
        <label>{t.licenseUntil}<input type="date" value={licenseValidUntil} onChange={event => setLicenseValidUntil(event.target.value)} disabled={!canWrite || busy}/></label>
        <div className="full-field"><button className="primary-btn" type="submit" disabled={!canWrite || busy}>{busy ? t.loading : t.save}</button>{editingVat && <button className="secondary-btn" type="button" onClick={reset} disabled={busy}>{t.cancel}</button>}{notice && <p className="field-help" role="status">{notice}</p>}</div>
      </form>
    </section>
    <section className="panel">
      <div className="panel-heading"><div><h2>{t.list}</h2><p>{carriers.length}</p></div></div>
      {busy && !carriers.length ? <div className="setting-row">{t.loading}</div> : carriers.length ? carriers.map(item => <div className="setting-row" key={item.id}>
        <div><strong>{item.company}</strong><p>{item.vat} · {item.country} · {item.address}</p><p>{t.insuranceUntil}: {item.insuranceValidUntil || "—"} · {t.licenseUntil}: {item.licenseValidUntil || "—"}</p></div>
        <div><button type="button" className="secondary-btn" onClick={() => beginEdit(item)} disabled={busy}>{t.edit}</button> <button type="button" className="secondary-btn" style={{ color: "#b42318" }} onClick={() => void remove(item)} disabled={busy}>{t.remove}</button></div>
      </div>) : <div className="setting-row">{t.empty}</div>}
    </section>
  </>;
}
