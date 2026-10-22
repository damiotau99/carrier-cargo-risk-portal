export type PortalTemplate = "overview" | "catalog" | "info";
export type PortalColumn = "company" | "country" | "vehicle" | "freightExchange" | "cargo" | "value" | "carrierRisk" | "cargoRisk" | "status" | "managerApproval";
export type PortalField = { id: string; label: string; type: "text" | "number" | "date"; enabled: boolean; required: boolean };
export type PortalPage = { id: string; title: string; template: PortalTemplate; visible: boolean; heading: string; description: string; body: string };
export type CargoRule = { id: string; name: string; liquidity: "High" | "Medium" | "Low" | "Unknown"; note: string; highValue: boolean };
export type PortalConfig = {
  pages: PortalPage[];
  tableColumns: PortalColumn[];
  formFields: PortalField[];
  portalName: string;
  overviewHeading: string;
  overviewDescription: string;
  countryCodes: string[];
  cargoRules: CargoRule[];
  highValueThreshold: number;
};
export const defaultCountryCodes = ["AD","AE","AF","AG","AI","AL","AM","AO","AQ","AR","AS","AT","AU","AW","AX","AZ","BA","BB","BD","BE","BF","BG","BH","BI","BJ","BL","BM","BN","BO","BQ","BR","BS","BT","BV","BW","BY","BZ","CA","CC","CD","CF","CG","CH","CI","CK","CL","CM","CN","CO","CR","CU","CV","CW","CX","CY","CZ","DE","DJ","DK","DM","DO","DZ","EC","EE","EG","EH","ER","ES","ET","FI","FJ","FK","FM","FO","FR","GA","GB","GD","GE","GF","GG","GI","GL","GM","GN","GP","GQ","GR","GS","GT","GU","GW","GY","HK","HM","HN","HR","HT","HU","ID","IE","IL","IM","IN","IO","IQ","IR","IS","IT","JE","JM","JO","JP","KE","KG","KH","KI","KN","KP","KR","KW","KY","KZ","LA","LB","LC","LI","LK","LR","LS","LT","LU","LV","LY","MA","MC","MD","ME","MF","MG","MH","MK","ML","MM","MN","MO","MP","MQ","MR","MS","MT","MU","MV","MW","MX","MY","MZ","NA","NC","NE","NF","NG","NI","NL","NO","NP","NR","NU","NZ","OM","PA","PE","PF","PG","PH","PK","PL","PM","PN","PR","PS","PT","PW","PY","QA","RE","RO","RS","RU","RW","SA","SB","SC","SD","SE","SG","SH","SI","SJ","SK","SL","SM","SN","SO","SR","SS","ST","SV","SX","SY","SZ","TC","TD","TF","TG","TH","TJ","TK","TL","TM","TN","TO","TR","TT","TV","TW","TZ","UA","UG","UM","US","UY","UZ","VA","VC","VE","VG","VI","VN","VU","WF","WS","YE","YT","ZA","ZM","ZW"];
export const defaultPortalConfig: PortalConfig = {
  pages: [],
  tableColumns: ["company", "country", "vehicle", "freightExchange", "cargo", "value", "carrierRisk", "cargoRisk", "status", "managerApproval"],
  formFields: [],
  portalName: "Портал оценки рисков",
  overviewHeading: "Рабочее пространство перевозок",
  overviewDescription: "Общие заявки, статусы и сведения команды.",
  countryCodes: defaultCountryCodes,
  highValueThreshold: 100000,
  cargoRules: [
    { id: "copper-scrap", name: "Медная стружка", liquidity: "High", note: "Потенциальная стоимость перепродажи как металлолома", highValue: false },
    { id: "metal-pipes", name: "Металлические трубы", liquidity: "Low", note: "Внутренний пример. Важны материал и спецификация", highValue: false },
    { id: "unspecified-scrap", name: "Металлолом (не уточнён)", liquidity: "Unknown", note: "Укажите тип металла и сорт", highValue: false },
    { id: "toilet-paper", name: "Туалетная бумага", liquidity: "Low", note: "Внутренний пример, не универсальная рыночная оценка", highValue: false },
    { id: "rtv-demo", name: "RTV (демо-категория)", liquidity: "High", note: "Уточните точное значение RTV", highValue: false },
    { id: "packaged-food", name: "Упакованные продукты", liquidity: "Medium", note: "Внутренний пример, не универсальная рыночная оценка", highValue: false },
    { id: "mixed-cargo", name: "Другое / смешанный груз", liquidity: "Unknown", note: "Требуется ручная классификация", highValue: false },
  ],
};
