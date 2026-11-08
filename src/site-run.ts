export type SiteSteps = {
  dns: () => Promise<number>;
  subdomain: () => Promise<number>;
  database: () => Promise<number>;
  wordpress: () => Promise<number>;
  theme: () => Promise<number>;
  layout: () => Promise<number>;
  content: () => Promise<number>;
  https: () => Promise<number>;
};

const ORDER = ["dns", "subdomain", "database", "wordpress", "theme", "layout", "content", "https"] as const;

export type SiteStepPlan = {
  runSubdomain: boolean;
  runDatabase: boolean;
  runWordpress: boolean;
  runTheme: boolean;
  runLayout: boolean;
  runContent: boolean;
};

// The main domain already has WordPress in public_html (installed by the hosting), so only DNS,
// content and the HTTPS check apply. Subdomain, database and install steps are for new subdomain sites.
export function siteStepPlan(input: { template?: string; content?: "client"; mainDomain?: boolean } = {}): SiteStepPlan {
  const client = input.content === "client";
  const install = !input.mainDomain;
  return {
    runSubdomain: install,
    runDatabase: install,
    runWordpress: install,
    runTheme: install && !client && input.template === undefined,
    runLayout: install && !client,
    runContent: client,
  };
}

export async function runSiteSteps(steps: SiteSteps): Promise<number> {
  for (const name of ORDER) {
    const code = await steps[name]();
    if (code !== 0) return code;
  }
  return 0;
}
