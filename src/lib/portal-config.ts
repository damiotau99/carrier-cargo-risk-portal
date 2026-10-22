export type PortalTemplate = "overview" | "catalog" | "info";
export type PortalColumn = "company" | "country" | "vehicle" | "cargo" | "value" | "carrierRisk" | "cargoRisk" | "status" | "managerApproval";
export type PortalField = { id: string; label: string; type: "text" | "number" | "date"; enabled: boolean; required: boolean };
export type PortalPage = { id: string; title: string; template: PortalTemplate; visible: boolean; heading: string; description: string; body: string };
export type PortalConfig = {
  pages: PortalPage[];
  tableColumns: PortalColumn[];
  formFields: PortalField[];
  portalName: string;
  overviewHeading: string;
  overviewDescription: string;
};
export const defaultPortalConfig: PortalConfig = {
  pages: [],
  tableColumns: ["company", "country", "vehicle", "cargo", "value", "carrierRisk", "cargoRisk", "status", "managerApproval"],
  formFields: [],
  portalName: "Портал оценки рисков",
  overviewHeading: "Рабочее пространство перевозок",
  overviewDescription: "Общие заявки, статусы и сведения команды.",
};
