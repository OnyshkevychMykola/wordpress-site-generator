import { parse } from "yaml";
import type { ExistingDnsPolicy } from "./dns.js";
import { isDocumentRoot } from "./document-root.js";
import { isHost, isIpv4 } from "./validate.js";

export class SiteFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SiteFileError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export type SiteTemplate = "business-card" | "wedding";
export type SiteLanguageName = "uk" | "en" | "custom";

export type SiteFile = {
  hostname: string;
  ipv4: string;
  onExisting: ExistingDnsPolicy;
  template?: SiteTemplate;
  language?: SiteLanguageName;
  locale?: string;
  documentRoot?: string;
  content?: "client";
  source?: string;
  proxied?: boolean;
  www?: boolean;
};

function isLocale(value: string): boolean {
  return /^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(value);
}

export function parseSiteFile(content: string): SiteFile {
  let document: unknown;
  try {
    document = parse(content);
  } catch {
    throw new SiteFileError("Site file must contain site.hostname and site.ipv4.");
  }
  if (!isRecord(document) || !isRecord(document.site)) {
    throw new SiteFileError("Site file must contain site.hostname and site.ipv4.");
  }

  const { hostname, ipv4, onExisting = "update" } = document.site;
  if (typeof hostname !== "string" || !isHost(hostname) || isIpv4(hostname)) {
    throw new SiteFileError("Enter a hostname.");
  }
  if (typeof ipv4 !== "string" || !isIpv4(ipv4)) {
    throw new SiteFileError("Enter an IPv4 address.");
  }
  if (onExisting !== "update" && onExisting !== "skip") {
    throw new SiteFileError("onExisting must be update or skip.");
  }

  const { template, language, locale } = document.site;
  if (template !== undefined && template !== "business-card" && template !== "wedding") {
    throw new SiteFileError("template must be business-card or wedding.");
  }
  if (language !== undefined && language !== "uk" && language !== "en" && language !== "custom") {
    throw new SiteFileError("language must be uk, en, or custom.");
  }
  const contentFields = { ...readContentFields(document.site), ...readDnsFields(document.site) };
  if (template !== "business-card" && template !== "wedding") return { hostname, ipv4, onExisting, ...contentFields };
  if (contentFields.www) throw new SiteFileError("www cannot be combined with a template.");

  const selected = language ?? "uk";
  if (selected === "custom") {
    if (typeof locale !== "string" || !isLocale(locale)) {
      throw new SiteFileError("A custom language needs a locale such as de_DE.");
    }
    return { hostname, ipv4, onExisting, template, language: "custom", locale, ...contentFields };
  }
  return {
    hostname,
    ipv4,
    onExisting,
    template,
    language: selected,
    locale: selected === "en" ? "en_US" : "uk",
    ...contentFields,
  };
}

function readDnsFields(site: Record<string, unknown>): Pick<SiteFile, "proxied" | "www"> {
  const fields: Pick<SiteFile, "proxied" | "www"> = {};
  const { proxied, www, documentRoot } = site;
  if (proxied !== undefined) {
    if (typeof proxied !== "boolean") throw new SiteFileError("proxied must be true or false.");
    fields.proxied = proxied;
  }
  if (www !== undefined) {
    if (typeof www !== "boolean") throw new SiteFileError("www must be true or false.");
    if (www && documentRoot !== "public_html") throw new SiteFileError("www is only for the main domain (documentRoot: public_html).");
    fields.www = www;
  }
  return fields;
}

function readContentFields(site: Record<string, unknown>): Pick<SiteFile, "documentRoot" | "content" | "source"> {
  const fields: Pick<SiteFile, "documentRoot" | "content" | "source"> = {};
  const { documentRoot, content, source, template } = site;
  if (documentRoot !== undefined) {
    if (typeof documentRoot !== "string" || !isDocumentRoot(documentRoot)) {
      throw new SiteFileError("documentRoot must be public_html or public_html/<name>.");
    }
    fields.documentRoot = documentRoot;
  }
  if (content !== undefined && content !== "client") throw new SiteFileError("content must be client.");
  if (content === "client") {
    if (template !== undefined) throw new SiteFileError("content: client cannot be combined with a template.");
    if (typeof source !== "string" || source.trim() === "") throw new SiteFileError("A client site needs source.");
    fields.content = "client";
    fields.source = source;
  }
  return fields;
}
