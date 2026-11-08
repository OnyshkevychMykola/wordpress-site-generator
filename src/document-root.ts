export class DocumentRootError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DocumentRootError";
  }
}

const labelPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function isDocumentRoot(value: string): boolean {
  if (value === "public_html") return true;
  const match = /^public_html\/([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)$/.exec(value);
  return match !== null && labelPattern.test(match[1] ?? "");
}

export function isMainDomainRoot(documentRoot: string | undefined): boolean {
  return documentRoot === "public_html";
}

export function resolveDocumentRoot(hostname: string, documentRoot?: string): string {
  if (documentRoot !== undefined) {
    if (!isDocumentRoot(documentRoot)) {
      throw new DocumentRootError("documentRoot must be public_html or public_html/<name>.");
    }
    return documentRoot;
  }
  const labels = hostname.toLowerCase().split(".");
  const label = labels[0] ?? "";
  if (labels.length < 3) throw new DocumentRootError("Set documentRoot to public_html for the main domain.");
  if (label === "www" || !labelPattern.test(label)) throw new DocumentRootError("The hostname is not a direct subdomain.");
  return `public_html/${label}`;
}
