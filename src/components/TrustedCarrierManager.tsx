import { useEffect, useState, type FormEvent } from "react";
import { deleteTrustedCarrier, downloadTrustedCarrierDocument, listTrustedCarriers, saveTrustedCarrier, uploadTrustedCarrierDocument } from "../lib/api/requests.functions";

type PortalLanguage = "ru" | "en" | "pl";
type CarrierDocument = { id: string; name: string; contentType: string; size: number; category: "license" | "insurance" | "payment" };
type Carrier = {
  id: string;
  vat: string;
  company: string;
  country: string;
  address: string;
  email?: string;
  liefNr?: string;
  documents?: CarrierDocument[];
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
    subtitle: "Сохраните перевозчика один раз: Lief.Nr., реквизиты и документы страховки, оплаты и лицензии. При вводе VAT данные подставятся в заявку.",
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
    liefNr: "Lief.Nr.",
    insuranceDocument: "Документ страховки",
    paymentDocument: "Подтверждение оплаты",
    licenseDocument: "Документ лицензии",
    documents: "Прикреплённые документы",
    fileLimit: "PDF, PNG, JPG, DOC или DOCX · до 10 МБ на файл",
    documentError: "Файл пустой или превышает 10 МБ.",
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
    subtitle: "Save the carrier’s Lief.Nr., details, and insurance, payment, and licence documents once. Entering their VAT fills the request automatically.",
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
    liefNr: "Lief.Nr.",
    insuranceDocument: "Insurance document",
    paymentDocument: "Payment confirmation",
    licenseDocument: "Transport licence",
    documents: "Attached documents",
    fileLimit: "PDF, PNG, JPG, DOC or DOCX · up to 10 MB per file",
    documentError: "The file is empty or exceeds 10 MB.",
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
    subtitle: "Zapisz Lief.Nr., dane oraz dokumenty ubezpieczenia, płatności i licencji przewoźnika. Po wpisaniu VAT dane uzupełnią się we wniosku.",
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
    liefNr: "Lief.Nr.",
    insuranceDocument: "Dokument ubezpieczenia",
    paymentDocument: "Potwierdzenie płatności",
    licenseDocument: "Licencja transportowa",
    documents: "Załączone dokumenty",
    fileLimit: "PDF, PNG, JPG, DOC lub DOCX · do 10 MB na plik",
    documentError: "Plik jest pusty lub przekracza 10 MB.",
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

const documentAccept = ".pdf,.png,.jpg,.jpeg,.doc,.docx";
async function fileToBase64(file: File) { const bytes = new Uint8Array(await file.arrayBuffer()); let binary = ""; for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(binary); }
function downloadFile(name: string, contentType: string, base64: string) { const binary = atob(base64); const bytes = new Uint8Array(binary.length); for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i); const url = URL.createObjectURL(new Blob([bytes], { type: contentType })); const link = document.createElement("a"); link.href = url; link.download = name; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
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
  const [liefNr, setLiefNr] = useState("");
  const [documentFiles, setDocumentFiles] = useState<Partial<Record<CarrierDocument["category"], File>>>({});
  const [insurancePolicyNumber, setInsurancePolicyNumber] = useState("");
  const [insuranceValidUntil, setInsuranceValidUntil] = useState("");
  const [insuranceCoverage, setInsuranceCoverage] = useState("");
  const [licenseNumber, setLicenseNumber] = useState("");
  const [licenseValidUntil, setLicenseValidUntil] = useState("");
  const reset = () => {
    setEditingVat(null); setVat(""); setCompany(""); setCountry(""); setAddress(""); setEmail("");
    setInsurancePolicyNumber(""); setInsuranceValidUntil(""); setInsuranceCoverage(""); setLicenseNumber(""); setLicenseValidUntil(""); setLiefNr(""); setDocumentFiles({});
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
    setLicenseNumber(item.licenseNumber || ""); setLicenseValidUntil(item.licenseValidUntil || ""); setLiefNr(item.liefNr || ""); setDocumentFiles({}); setNotice("");
  }
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setNotice("");
    try {
      const saved = await saveTrustedCarrier({ data: { actorRole: "Admin", vat, company, country, address, email, liefNr, insurancePolicyNumber, insuranceValidUntil, insuranceCoverage, licenseNumber, licenseValidUntil } });
      const carrier = saved.carrier as Carrier;
      for (const [category, file] of Object.entries(documentFiles) as Array<[CarrierDocument["category"], File]>) {
        await uploadTrustedCarrierDocument({ data: { actorRole: "Admin", vat: carrier.vat, countryCode: carrier.country, category, name: file.name, base64: await fileToBase64(file) } });
      }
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
        <label>{t.liefNr}<input value={liefNr} onChange={event => setLiefNr(event.target.value)} disabled={!canWrite || busy}/></label>
        <label>{t.insuranceNumber}<input value={insurancePolicyNumber} onChange={event => setInsurancePolicyNumber(event.target.value)} disabled={!canWrite || busy}/></label>
        <label>{t.insuranceUntil}<input type="date" value={insuranceValidUntil} onChange={event => setInsuranceValidUntil(event.target.value)} disabled={!canWrite || busy}/></label>
        <label>{t.insuranceCoverage}<input value={insuranceCoverage} onChange={event => setInsuranceCoverage(event.target.value)} disabled={!canWrite || busy}/></label>
        <label>{t.licenseNumber}<input value={licenseNumber} onChange={event => setLicenseNumber(event.target.value)} disabled={!canWrite || busy}/></label>
        <label>{t.licenseUntil}<input type="date" value={licenseValidUntil} onChange={event => setLicenseValidUntil(event.target.value)} disabled={!canWrite || busy}/></label>
        <div className="full-field"><strong>{t.documents}</strong><p className="field-help">{t.fileLimit}</p>
          {([["insurance", t.insuranceDocument], ["payment", t.paymentDocument], ["license", t.licenseDocument]] as Array<[CarrierDocument["category"], string]>).map(([category, label]) => <label key={category}>{label}<input type="file" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx" disabled={!canWrite || busy} onChange={event => { const file = event.target.files?.[0]; if (file && (!file.size || file.size > 10 * 1024 * 1024)) { setNotice(t.documentError); event.target.value = ""; return; } setDocumentFiles(current => ({ ...current, [category]: file || undefined })); }}/></label>)}
        </div>
        <div className="full-field"><button className="primary-btn" type="submit" disabled={!canWrite || busy}>{busy ? t.loading : t.save}</button>{editingVat && <button className="secondary-btn" type="button" onClick={reset} disabled={busy}>{t.cancel}</button>}{notice && <p className="field-help" role="status">{notice}</p>}</div>
      </form>
    </section>
    <section className="panel">
      <div className="panel-heading"><div><h2>{t.list}</h2><p>{carriers.length}</p></div></div>
      {busy && !carriers.length ? <div className="setting-row">{t.loading}</div> : carriers.length ? carriers.map(item => <div className="setting-row" key={item.id}>
        <div><strong>{item.company}</strong><p>{item.vat} · {item.country} · {item.address}</p><p>{t.liefNr}: {item.liefNr || "—"} · {t.insuranceUntil}: {item.insuranceValidUntil || "—"} · {t.licenseUntil}: {item.licenseValidUntil || "—"}</p>{item.documents?.length ? <div><small>{t.documents}: </small>{item.documents.map(document => <button key={document.id} type="button" className="text-btn" disabled={busy} onClick={async () => { try { const result = await downloadTrustedCarrierDocument({ data: { actorRole: "Admin", vat: item.vat, countryCode: item.country, documentId: document.id } }); downloadFile(result.file.name, result.file.contentType, result.file.base64); } catch (error) { setNotice(error instanceof Error ? error.message : t.error); } }}>{document.name}</button>)}</div> : null}</div>
        <div><button type="button" className="secondary-btn" onClick={() => beginEdit(item)} disabled={busy}>{t.edit}</button> <button type="button" className="secondary-btn" style={{ color: "#b42318" }} onClick={() => void remove(item)} disabled={busy}>{t.remove}</button></div>
      </div>) : <div className="setting-row">{t.empty}</div>}
    </section>
  </>;
}
