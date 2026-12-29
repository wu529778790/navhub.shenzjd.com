/**
 * 扫描器/探测请求前置拦截（由 src/proxy.ts 在入口调用）。
 *
 * 背景（2026-12-29 线上日志复盘）：
 * - 站点只暴露极少量路由，但 8 天内有 5000+ 次对 `/.env`、`/.git/config`、`/wp-login.php`、
 *   `/api/config`、`/doc/*.html` 等路径的扫描探测，全部被 Next 返回 404（浪费渲染与日志）。
 * - 扫描器伪造 `Next-Action` 头对 `/`、`/login`、`/api` 发起 POST，触发 Next 记录
 *   "Failed to find Server Action" 错误日志；站点未使用 Server Actions，可整体拦截。
 * - 日志真实客户端 IP 在 X-Forwarded-For 链中（`remote_addr` 是 EdgeOne 边缘节点），
 *   命中的长期扫描 IP 直接拒绝。
 */

/** 站点合法路径白名单；不匹配的一律按探测请求拦截 */
const ALLOWED_PATH_PATTERNS: readonly RegExp[] = [
  /^\/$/,
  /^\/c\/[^/]+\/?$/,
  /^\/api\/sites\/(?:dead-report-state|like-state)$/,
  /^\/api\/sites\/[^/]+\/(?:dead-report|like)$/,
  /^\/api\/favicon$/,
  /^\/api\/revalidate-nav$/,
  /^\/robots\.txt$/,
  /^\/sitemap\.xml$/,
  /^\/favicon\.ico$/,
  /^\/_next\//,
];

/**
 * 线上日志确认的长期扫描源（2026-12-22 ~ 2026-12-29，99% 以上请求为 404/308 探测）。
 * 新扫描源靠路径白名单兜底；这里只额外屏蔽已确认的惯犯。
 */
const BLOCKED_CLIENT_IPS: ReadonlySet<string> = new Set([
  "91.92.47.248",
  "34.53.164.103",
  "45.138.12.74",
  "34.21.222.52",
  "96.62.217.2",
  "141.98.11.91",
  "34.17.60.69",
  "34.130.139.186",
  "34.147.67.214",
  "34.65.53.13",
  "35.214.68.57",
  "34.95.255.69",
  "45.138.12.215",
  "46.19.138.202",
  "172.232.112.48",
]);

/** 从 X-Forwarded-For / X-Real-IP 提取客户端 IP 链（首段是真实客户端，末段是边缘节点） */
export function getClientIps(headers: Headers): string[] {
  const xff = headers.get("x-forwarded-for");
  const ips = xff
    ? xff
        .split(",")
        .map((ip) => ip.trim())
        .filter(Boolean)
    : [];
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp && !ips.includes(realIp)) ips.push(realIp);
  return ips;
}

/** 请求是否来自已拉黑的扫描 IP */
export function isBlockedClientIp(headers: Headers): boolean {
  return getClientIps(headers).some((ip) => BLOCKED_CLIENT_IPS.has(ip));
}

/** 路径是否属于站点公开路由 */
export function isAllowedSitePath(pathname: string): boolean {
  return ALLOWED_PATH_PATTERNS.some((pattern) => pattern.test(pathname));
}

/**
 * 是否需要拦截：扫描 IP / 伪造 Server Action 探测 / 非白名单路径。
 * 方法（GET/POST/HEAD…）由下游路由自行校验，这里只做入口过滤。
 */
export function isBlockedScannerRequest(pathname: string, headers: Headers): boolean {
  // 站点未使用 Server Actions，携带 Next-Action 头的一律视为扫描探测
  if (headers.has("next-action")) return true;
  if (isBlockedClientIp(headers)) return true;
  return !isAllowedSitePath(pathname);
}
