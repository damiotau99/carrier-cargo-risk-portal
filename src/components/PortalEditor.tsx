import { useState } from "react";
import type { ReactNode } from "react";
import { defaultCountryCodes } from "../lib/portal-config";
import type { PortalConfig } from "../lib/portal-config";


function EditorAccordion({title,description,children}:{title:string;description:string;children:ReactNode}) {
  const [open,setOpen]=useState(false);
  return <section className="panel editor-section editor-accordion"><button type="button" className="editor-accordion-toggle" aria-expanded={open} onClick={()=>setOpen(value=>!value)}><span><strong>{title}</strong><small>{description}</small></span><span className="editor-accordion-icon" aria-hidden="true">{open?"−":"+"}</span></button>{open&&<div className="editor-accordion-content">{children}</div>}</section>;
}

const columnLabels: Record<PortalConfig["tableColumns"][number], string> = {
  company: "Компания / заявка", country: "Страна", vehicle: "Номера ТС", freightExchange: "Биржа груза", cargo: "Cargo",
  value: "Стоимость", carrierRisk: "Риск перевозчика", cargoRisk: "Риск груза",
  status: "Статус", managerApproval: "Manager Approval",
};
const templateLabels = { overview: "Обзор", catalog: "Каталог", info: "Информационная страница" } as const;

export function PortalEditor({ config, onChange, onSave, saving, notice }: {
  config: PortalConfig;
  onChange: (next: PortalConfig) => void;
  onSave: (action: "draft" | "publish") => void;
  saving: boolean;
  notice: string;
}) {
  const [template, setTemplate] = useState<PortalConfig["pages"][number]["template"]>("info");
  const [newTitle, setNewTitle] = useState("");
  const [preview, setPreview] = useState(false);
  const [countryToAdd, setCountryToAdd] = useState("");
  const [newStatusLabel, setNewStatusLabel] = useState("");
  const [countryFilter, setCountryFilter] = useState("");
  const patchPage = (id: string, patch: Partial<PortalConfig["pages"][number]>) =>
    onChange({ ...config, pages: config.pages.map(page => page.id === id ? { ...page, ...patch } : page) });
  function addPage() {
    const title = newTitle.trim();
    if (!title || config.pages.length >= 12) return;
    const id = crypto.randomUUID().slice(0, 12);
    onChange({ ...config, pages: [...config.pages, { id, title, template, visible: true, heading: title, description: "", body: "" }] });
    setNewTitle("");
  }
  function movePage(index: number, offset: number) {
    const next = [...config.pages];
    const target = index + offset;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    onChange({ ...config, pages: next });
  }
  const countryNames = new Intl.DisplayNames(["ru"], { type: "region" });
  const countries = defaultCountryCodes.map(code => ({ code, name: countryNames.of(code) || code })).sort((a,b)=>a.name.localeCompare(b.name,"ru"));
  function addCountry() {
    if (!countryToAdd || config.countryCodes.includes(countryToAdd)) return;
    onChange({ ...config, countryCodes: [...config.countryCodes, countryToAdd].sort() });
    setCountryToAdd("");
  }
  const protectedStatuses = new Set(["01. For verification", "01.1 Approve - need added to ABONA", "08.5 LAF for Manager approval!"]);
  function patchStatus(value: string, label: string) {
    onChange({ ...config, processStatuses: config.processStatuses.map(item => item.value === value ? { ...item, label } : item) });
  }
  function addStatus() {
    const label = newStatusLabel.trim();
    if (!label || config.processStatuses.length >= 30) return;
    onChange({ ...config, processStatuses: [...config.processStatuses, { value: `custom:${crypto.randomUUID()}`, label, color: "#dbeafe" }] });
    setNewStatusLabel("");
  }
  function patchCargoRule(id: string, patch: Partial<PortalConfig["cargoRules"][number]>) {
    onChange({ ...config, cargoRules: config.cargoRules.map(rule => rule.id === id ? { ...rule, ...patch } : rule) });
  }
  function toggleColumn(key: PortalConfig["tableColumns"][number]) {
    const has = config.tableColumns.includes(key);
    if (has && config.tableColumns.length <= 3) return;
    onChange({ ...config, tableColumns: has ? config.tableColumns.filter(item => item !== key) : [...config.tableColumns, key] });
  }
  return <div className="portal-editor">
    <div className="page-heading"><div><div className="eyebrow">ADMIN / MANAGER</div><h1>Редактор портала</h1><p>Изменения сохраняются в общей preview-базе и применяются без сборки сайта.</p></div><span className="pill warning">Только шаблоны и настройки</span></div>
    <div className="editor-notice"><strong>Защищённые функции</strong><span>Системные страницы заявок, согласования, роли, журнал и проверки нельзя удалить или перенастроить через редактор. В preview роль Admin переключаемая и предназначена только для демонстрации.</span></div>
    {notice && <div className="notice">{notice}</div>}
    <EditorAccordion title="Название и главная страница" description="Эти тексты увидят все участники после публикации.">
      <div className="editor-grid"><label>Название портала<input maxLength={60} value={config.portalName} onChange={e=>onChange({...config,portalName:e.target.value})}/></label><label>Заголовок обзора<input maxLength={80} value={config.overviewHeading} onChange={e=>onChange({...config,overviewHeading:e.target.value})}/></label><label className="wide">Описание обзора<textarea maxLength={240} value={config.overviewDescription} onChange={e=>onChange({...config,overviewDescription:e.target.value})}/></label></div>
    </EditorAccordion>
    <EditorAccordion title="Пользовательские вкладки" description="Добавьте до 12 вкладок из готовых безопасных шаблонов.">
      <div className="editor-add-page"><input maxLength={40} value={newTitle} onChange={e=>setNewTitle(e.target.value)} placeholder="Название новой вкладки"/><select value={template} onChange={e=>setTemplate(e.target.value as typeof template)}>{Object.entries(templateLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select><button className="secondary-btn" onClick={addPage} disabled={!newTitle.trim()||config.pages.length>=12}>Добавить вкладку</button></div>
      <div className="editor-page-list">{config.pages.map((page,index)=><article className="editor-page" key={page.id}>
        <div className="editor-page-toolbar"><strong>{templateLabels[page.template]}</strong><div><button className="secondary-btn" onClick={()=>movePage(index,-1)} disabled={index===0} aria-label="Переместить выше">↑</button><button className="secondary-btn" onClick={()=>movePage(index,1)} disabled={index===config.pages.length-1} aria-label="Переместить ниже">↓</button><button className="secondary-btn" onClick={()=>patchPage(page.id,{visible:!page.visible})}>{page.visible?"Скрыть":"Показать"}</button><button className="secondary-btn danger-btn" onClick={()=>onChange({...config,pages:config.pages.filter(item=>item.id!==page.id)})}>Удалить</button></div></div>
        <div className="editor-grid"><label>Название вкладки<input maxLength={40} value={page.title} onChange={e=>patchPage(page.id,{title:e.target.value})}/></label><label>Заголовок страницы<input maxLength={80} value={page.heading} onChange={e=>patchPage(page.id,{heading:e.target.value})}/></label><label className="wide">Описание<textarea maxLength={240} value={page.description} onChange={e=>patchPage(page.id,{description:e.target.value})}/></label>{page.template==="info"&&<label className="wide">Текст страницы<textarea maxLength={2000} value={page.body} onChange={e=>patchPage(page.id,{body:e.target.value})}/></label>}</div>
      </article>)}</div>
    </EditorAccordion>
    <EditorAccordion title="Колонки заявок" description="Выберите столбцы для таблицы заявок. Минимум три колонки остаются включены."><div className="editor-check-list">{Object.entries(columnLabels).map(([key,label])=><label key={key}><input type="checkbox" checked={config.tableColumns.includes(key as PortalConfig["tableColumns"][number])} onChange={()=>toggleColumn(key as PortalConfig["tableColumns"][number])}/>{label}</label>)}</div></EditorAccordion>
    <EditorAccordion title="Дополнительные поля формы" description="Пользовательские поля будут сохраняться в данных заявки отдельно от системных значений."><button className="secondary-btn" onClick={()=>onChange({...config,formFields:[...config.formFields,{id:crypto.randomUUID().slice(0,12),label:"Новое поле",type:"text",enabled:true,required:false}]})} disabled={config.formFields.length>=12}>Добавить поле</button>
      <div className="editor-page-list">{config.formFields.map(field=><article className="editor-form-field" key={field.id}><label>Название<input maxLength={60} value={field.label} onChange={e=>onChange({...config,formFields:config.formFields.map(item=>item.id===field.id?{...item,label:e.target.value}:item)})}/></label><label>Тип<select value={field.type} onChange={e=>onChange({...config,formFields:config.formFields.map(item=>item.id===field.id?{...item,type:e.target.value as typeof field.type}:item)})}><option value="text">Текст</option><option value="number">Число</option><option value="date">Дата</option></select></label><label><input type="checkbox" checked={field.enabled} onChange={e=>onChange({...config,formFields:config.formFields.map(item=>item.id===field.id?{...item,enabled:e.target.checked}:item)})}/>Включено</label><label><input type="checkbox" checked={field.required} onChange={e=>onChange({...config,formFields:config.formFields.map(item=>item.id===field.id?{...item,required:e.target.checked}:item)})}/>Обязательное</label><button className="secondary-btn danger-btn" onClick={()=>onChange({...config,formFields:config.formFields.filter(item=>item.id!==field.id)})}>Удалить</button></article>)}</div>
    </EditorAccordion>
        <EditorAccordion title="Страны перевозчиков" description="Все страны можно добавлять и убирать из формы заявки."><span className="pill neutral">Активно: {config.countryCodes.length}</span>
      <div className="editor-add-page"><select value={countryToAdd} onChange={e=>setCountryToAdd(e.target.value)}><option value="">Выберите страну для добавления</option>{countries.filter(item=>!config.countryCodes.includes(item.code)).map(item=><option key={item.code} value={item.code}>{item.name}</option>)}</select><button className="secondary-btn" onClick={addCountry} disabled={!countryToAdd}>Добавить страну</button><label>Фильтр<input value={countryFilter} onChange={e=>setCountryFilter(e.target.value)} placeholder="Найти страну"/></label></div>
      <div className="editor-check-list">{config.countryCodes.map(code=>countries.find(item=>item.code===code)).filter((item):item is {code:string;name:string}=>item !== undefined && item.name.toLocaleLowerCase("ru").includes(countryFilter.toLocaleLowerCase("ru"))).map(item=><label key={item.code}>{item.name}<button className="secondary-btn danger-btn" onClick={()=>onChange({...config,countryCodes:config.countryCodes.filter(code=>code!==item.code)})} disabled={config.countryCodes.length<=1}>Убрать</button></label>)}</div>
    </EditorAccordion>
    <EditorAccordion title="Статусы проверки" description="Изменения списка сохраняются для всей команды. Системные статусы первого этапа, Manager Approval и LAF защищены."><span className="pill neutral">Статусов: {config.processStatuses.length}</span>
      <div className="editor-add-page"><input maxLength={80} value={newStatusLabel} onChange={e=>setNewStatusLabel(e.target.value)} placeholder="Название нового статуса"/><button className="secondary-btn" onClick={addStatus} disabled={!newStatusLabel.trim()||config.processStatuses.length>=30}>Добавить статус</button></div>
      <div className="editor-page-list">{config.processStatuses.map(status=><article className="editor-form-field" key={status.value}><label>Название<input maxLength={80} value={status.label} onChange={e=>patchStatus(status.value,e.target.value)} disabled={protectedStatuses.has(status.value)}/></label><label>Цвет<input type="color" value={/^#[0-9a-f]{6}$/i.test(status.color)?status.color:"#dbeafe"} onChange={e=>onChange({...config,processStatuses:config.processStatuses.map(item=>item.value===status.value?{...item,color:e.target.value}:item)})}/></label><button className="secondary-btn danger-btn" onClick={()=>onChange({...config,processStatuses:config.processStatuses.filter(item=>item.value!==status.value)})} disabled={config.processStatuses.length<=1||protectedStatuses.has(status.value)}>Удалить</button>{protectedStatuses.has(status.value)&&<small className="field-help">Системный статус — нельзя удалить или переименовать.</small>}</article>)}</div>
    </EditorAccordion>
    <EditorAccordion title="Каталог грузов и оценка риска" description="Меняйте список в форме Spediteur, уровень ликвидности и отметку дорогого груза."><button className="secondary-btn" onClick={()=>onChange({...config,cargoRules:[...config.cargoRules,{id:crypto.randomUUID().slice(0,12),name:"Новый товар",liquidity:"Unknown",note:"Требуется оценка",highValue:false}]})} disabled={config.cargoRules.length>=200}>Добавить товар</button>
      <label>Порог дорогого груза (EUR)<input type="number" min={1} max={100000000} value={config.highValueThreshold} onChange={e=>onChange({...config,highValueThreshold:Number(e.target.value)||1})}/><small className="field-help">Стоимость выше порога или отметка товара ниже добавит HIGH VALUE к заявке.</small></label>
      <div className="editor-page-list">{config.cargoRules.map(rule=><article className="editor-form-field" key={rule.id}><label>Название товара<input maxLength={80} value={rule.name} onChange={e=>patchCargoRule(rule.id,{name:e.target.value})}/></label><label>Ликвидность<select value={rule.liquidity} onChange={e=>patchCargoRule(rule.id,{liquidity:e.target.value as PortalConfig["cargoRules"][number]["liquidity"]})}><option value="High">Высокая</option><option value="Medium">Средняя</option><option value="Low">Низкая</option><option value="Unknown">Не определена</option></select></label><label>Пояснение<input maxLength={300} value={rule.note} onChange={e=>patchCargoRule(rule.id,{note:e.target.value})}/></label><label><input type="checkbox" checked={rule.highValue} onChange={e=>patchCargoRule(rule.id,{highValue:e.target.checked})}/>Всегда дорогой груз</label><button className="secondary-btn danger-btn" onClick={()=>onChange({...config,cargoRules:config.cargoRules.filter(item=>item.id!==rule.id)})} disabled={config.cargoRules.length<=1}>Удалить</button></article>)}</div>
    </EditorAccordion>
<div className="editor-actions"><button className="secondary-btn" onClick={()=>setPreview(v=>!v)}>{preview?"Закрыть предпросмотр":"Предпросмотр"}</button><button className="secondary-btn" onClick={()=>onSave("draft")} disabled={saving}>Сохранить черновик</button><button className="primary-btn" onClick={()=>onSave("publish")} disabled={saving}>{saving?"Сохраняю…":"Опубликовать изменения"}</button></div>
    {preview&&<section className="panel editor-preview"><div className="eyebrow">ПРЕДПРОСМОТР · НЕ ОПУБЛИКОВАНО</div><h2>{config.portalName}</h2><h3>{config.overviewHeading}</h3><p>{config.overviewDescription}</p><div>{config.pages.filter(page=>page.visible).map(page=><span className="pill neutral" key={page.id}>{page.title}</span>)}</div><small>Колонки: {config.tableColumns.map(key=>columnLabels[key]).join(" · ")}</small></section>}
  </div>;
}
