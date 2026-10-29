import { parse } from "yaml";
import type { ExistingDnsPolicy } from "./dns.js";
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
  if (template !== "business-card" && template !== "wedding") return { hostname, ipv4, onExisting };

  const selected = language ?? "uk";
  if (selected === "custom") {
    if (typeof locale !== "string" || !isLocale(locale)) {
      throw new SiteFileError("A custom language needs a locale such as de_DE.");
    }
    return { hostname, ipv4, onExisting, template, language: "custom", locale };
  }
  return {
    hostname,
    ipv4,
    onExisting,
    template,
    language: selected,
    locale: selected === "en" ? "en_US" : "uk",
  };
}
