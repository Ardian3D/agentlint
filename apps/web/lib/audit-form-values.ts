/** Shared audit form values used by free and paid modes. */

export type AuditFormValues = {
  targetUrl: string;
  serviceName: string;
  serviceDescription: string;
  consent: boolean;
};

export type AuditMode = "free" | "paid";

export const EMPTY_AUDIT_FORM_VALUES: AuditFormValues = {
  targetUrl: "",
  serviceName: "",
  serviceDescription: "",
  consent: false,
};
