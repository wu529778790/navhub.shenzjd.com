import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { buildContentSecurityPolicy } from "@/lib/runtime-policies";
import { isBlockedScannerRequest } from "@/lib/scanner-guard";
import { resolveCategoryStatus } from "@/lib/server/category-status";

const PAGE_CACHE_CONTROL = "public, s-maxage=86400, stale-while-revalidate=86400";

/** 410 Gone 极简页面（无需客户端 JS，样式内联；CSP style-src 允许 unsafe-inline） */
const GONE_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>分类已永久删除 | 导航森林</title>
<style>
:root{color-scheme:light dark}
body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;background:#fafafa;color:#171717}
main{max-width:420px;padding:32px;text-align:center}
h1{font-size:22px;margin:0 0 12px}
p{margin:0;font-size:14px;line-height:1.7;color:#71717a}
a{color:#171717}
@media (prefers-color-scheme:dark){body{background:#0e0e10;color:#ededee}p{color:#a1a1aa}a{color:#ededee}}
</style>
</head>
<body>
<main>
<h1>该分类已永久删除</h1>
<p>你访问的分类已不存在，<a href="/">返回首页</a> 继续浏览。</p>
</main>
</body>
</html>`;

/** 注入统一安全响应头 */
function applySecurityHeaders(response: NextResponse): void {
  response.headers.set("Content-Security-Policy", buildContentSecurityPolicy());
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-XSS-Protection", "1; mode=block");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
}

/** 从 /c/[id] 路径取分类 id；非分类页或编码非法返回 null */
function categoryIdFromPath(pathname: string): string | null {
  const match = /^\/c\/([^/]+)\/?$/.exec(pathname);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

/** 410 Gone 响应（永久删除的分类，让搜索引擎尽快移除历史 /c/[id] URL） */
function goneResponse(isHead: boolean): NextResponse {
  const response = new NextResponse(isHead ? null : GONE_HTML, {
    status: 410,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": PAGE_CACHE_CONTROL,
    },
  });
  applySecurityHeaders(response);
  return response;
}

/** 扫描探测/白名单外路径的 403 响应（不进入页面渲染，避免刷 404 与错误日志） */
function forbiddenResponse(isHead: boolean): NextResponse {
  const response = new NextResponse(isHead ? null : "Forbidden", {
    status: 403,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
  applySecurityHeaders(response);
  return response;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 入口拦截：扫描 IP / 伪造 Next-Action 探测 / 非白名单路径（见 scanner-guard.ts）
  if (isBlockedScannerRequest(pathname, request.headers)) {
    return forbiddenResponse(request.method === "HEAD");
  }

  // 永久删除的分类返回 410 而非 404。数据不可用（null）时不拦截，交给页面按原逻辑处理，
  // 避免数据库故障误伤现存分类。仅 GET/HEAD 需要判定。
  if (request.method === "GET" || request.method === "HEAD") {
    const categoryId = categoryIdFromPath(pathname);
    if (categoryId) {
      try {
        const status = await resolveCategoryStatus(categoryId);
        if (status?.status === "gone") {
          return goneResponse(request.method === "HEAD");
        }
      } catch (error) {
        console.error("分类状态判定失败，交由页面处理:", error);
      }
    }
  }

  const response = NextResponse.next();
  applySecurityHeaders(response);

  // Cache-Control 不再由 next.config headers 管理 — HTML 由 proxy 统一写，API 由各 handler 自控。
  // HTML 页面缓存（2026-09-26，站点已接入腾讯 EdgeOne）：数据低频变更 + 报失效已客户端化
  // → 允许 CDN 缓存 1 天。首页走 Next ISR 产物缓存；分类页为动态路由（build 期无 Turso，
  // 无法 generateStaticParams，Next 不产出 ISR 缓存），由这里统一补 CDN 缓存头。
  // EdgeOne 侧需将缓存模式设为「遵循源站 Cache-Control」s-maxage 才会生效。
  // s-maxage 只作用于共享缓存（CDN），浏览器不缓存（无 max-age），刷新始终看到最新报告数。
  // 导入新数据后在 EdgeOne 控制台/Purge API 刷新缓存可立即生效，否则边缘最长 1 天回源。
  if (pathname === "/" || pathname.startsWith("/c/")) {
    response.headers.set("Cache-Control", PAGE_CACHE_CONTROL);
  }

  if (request.nextUrl.protocol === "https:") {
    response.headers.set(
      "Strict-Transport-Security",
      "max-age=63072000; includeSubDomains; preload"
    );
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|sw\\.js).*)"],
};
