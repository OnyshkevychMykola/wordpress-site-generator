export type SiteSteps = {
  dns: () => Promise<number>;
  subdomain: () => Promise<number>;
  database: () => Promise<number>;
  wordpress: () => Promise<number>;
  theme: () => Promise<number>;
  layout: () => Promise<number>;
  https: () => Promise<number>;
};

const ORDER = ["dns", "subdomain", "database", "wordpress", "theme", "layout", "https"] as const;

export function siteStepPlan(template?: string): { runTheme: boolean } {
  return { runTheme: template === undefined };
}

export async function runSiteSteps(steps: SiteSteps): Promise<number> {
  for (const name of ORDER) {
    const code = await steps[name]();
    if (code !== 0) return code;
  }
  return 0;
}
