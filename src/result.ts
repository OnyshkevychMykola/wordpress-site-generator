export type CheckResult = {
  service: "Cloudflare" | "cPanel" | "SSH";
  status: "ok" | "fail";
  reason?: string;
};
