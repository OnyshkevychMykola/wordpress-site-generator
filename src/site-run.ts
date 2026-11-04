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

export function siteStepPlan(input: { template?: string; content?: "client" } = {}): { runTheme: boolean; runLayout: boolean; runContent: boolean } {
  const client = input.content === "client";
  return {
    runTheme: !client && input.template === undefined,
    runLayout: !client,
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
