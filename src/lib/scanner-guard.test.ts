// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  getClientIps,
  isAllowedSitePath,
  isBlockedClientIp,
  isBlockedScannerRequest,
} from "@/lib/scanner-guard";

function headers(init: Record<string, string> = {}): Headers {
  return new Headers(init);
}

describe("scanner-guard 白名单", () => {
  it.each([
    "/",
    "/c/cat-01abc",
    "/c/cat-01abc/",
    "/api/favicon",
    "/api/revalidate-nav",
    "/api/sites/dead-report-state",
    "/api/sites/like-state",
    "/api/sites/site-123/dead-report",
    "/api/sites/site-123/like",
    "/robots.txt",
    "/sitemap.xml",
    "/favicon.ico",
    "/_next/static/chunks/a.js",
  ])("放行合法路径 %s", (pathname) => {
    expect(isAllowedSitePath(pathname)).toBe(true);
  });

  it.each([
    "/.env",
    "/.git/config",
    "/api/.env",
    "/config.json",
    "/config.js",
    "/env.js",
    "/wp-login.php",
    "/xmlrpc.php",
    "/api/bash/execute_bash_command",
    "/mcp",
    "/api/config",
    "/doc/tvbox.html",
    "/login",
    "/api",
    "/submit",
    "/index.php",
    "/c/",
    "/api/sites/unknown",
  ])("拦截探测路径 %s", (pathname) => {
    expect(isAllowedSitePath(pathname)).toBe(false);
  });
});

describe("scanner-guard 客户端 IP", () => {
  it("解析 X-Forwarded-For 链与 X-Real-IP", () => {
    const h = headers({ "x-forwarded-for": "1.2.3.4, 5.6.7.8", "x-real-ip": "9.9.9.9" });
    expect(getClientIps(h)).toEqual(["1.2.3.4", "5.6.7.8", "9.9.9.9"]);
  });

  it("命中惯犯扫描 IP（无论位于链中哪一段）", () => {
    expect(isBlockedClientIp(headers({ "x-forwarded-for": "91.92.47.248" }))).toBe(true);
    expect(isBlockedClientIp(headers({ "x-forwarded-for": "91.92.47.248, 43.152.27.162" }))).toBe(
      true
    );
  });

  it("普通客户端 IP 不受影响", () => {
    expect(isBlockedClientIp(headers({ "x-forwarded-for": "223.104.1.2, 43.152.27.162" }))).toBe(
      false
    );
    expect(isBlockedClientIp(headers())).toBe(false);
  });
});

describe("scanner-guard 拦截判定", () => {
  it("伪造 Server Action 探测即使访问合法路径也拦截", () => {
    expect(isBlockedScannerRequest("/", headers({ "next-action": "x" }))).toBe(true);
    expect(isBlockedScannerRequest("/c/cat-01abc", headers({ "next-action": "deadbeef" }))).toBe(
      true
    );
  });

  it("合法路径 + 普通客户端放行", () => {
    expect(
      isBlockedScannerRequest(
        "/c/cat-01abc",
        headers({ "x-forwarded-for": "223.104.1.2, 43.152.27.162" })
      )
    ).toBe(false);
  });

  it("非白名单路径拦截", () => {
    expect(isBlockedScannerRequest("/.env", headers())).toBe(true);
  });
});
