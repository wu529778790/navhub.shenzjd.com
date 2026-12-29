// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { resolveMock } = vi.hoisted(() => ({ resolveMock: vi.fn() }));

vi.mock("@/lib/server/category-status", () => ({ resolveCategoryStatus: resolveMock }));

import { proxy } from "@/proxy";

function makeRequest(
  path: string,
  method = "GET",
  headers: Record<string, string> = {}
): NextRequest {
  return new NextRequest(new URL(path, "https://navhub.shenzjd.com"), { method, headers });
}

describe("proxy /c/[id] 410 Gone", () => {
  beforeEach(() => {
    resolveMock.mockReset();
  });

  it("永久删除分类返回 410，带安全头与缓存头", async () => {
    resolveMock.mockResolvedValue({ status: "gone" });

    const response = await proxy(makeRequest("/c/cat-gone0001"));

    expect(response.status).toBe(410);
    expect(await response.text()).toContain("已永久删除");
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("cache-control")).toContain("s-maxage=86400");
    expect(response.headers.get("content-security-policy")).toBeTruthy();
    expect(response.headers.get("x-frame-options")).toBe("DENY");
  });

  it("HEAD 请求同样返回 410 且无响应体", async () => {
    resolveMock.mockResolvedValue({ status: "gone" });

    const response = await proxy(makeRequest("/c/cat-gone0001", "HEAD"));

    expect(response.status).toBe(410);
    expect(await response.text()).toBe("");
  });

  it("存活分类正常放行（交给页面渲染）", async () => {
    resolveMock.mockResolvedValue({
      status: "live",
      node: { id: "cat-live0001", name: "存活", sort: 0, sites: [] },
    });

    const response = await proxy(makeRequest("/c/cat-live0001"));

    expect(response.status).toBe(200);
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(response.headers.get("cache-control")).toContain("s-maxage=86400");
  });

  it("非分类形态的未知 id 放行（由页面返回 404）", async () => {
    resolveMock.mockResolvedValue({ status: "missing" });

    const response = await proxy(makeRequest("/c/default"));

    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("数据不可用（null）或解析异常时放行，不误判 410", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    resolveMock.mockResolvedValueOnce(null);
    const r1 = await proxy(makeRequest("/c/cat-live0001"));
    expect(r1.headers.get("x-middleware-next")).toBe("1");

    resolveMock.mockRejectedValueOnce(new Error("boom"));
    const r2 = await proxy(makeRequest("/c/cat-live0001"));
    expect(r2.headers.get("x-middleware-next")).toBe("1");
    errorSpy.mockRestore();
  });

  it("非分类路径不查询分类状态", async () => {
    const response = await proxy(makeRequest("/"));

    expect(resolveMock).not.toHaveBeenCalled();
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(response.headers.get("cache-control")).toContain("s-maxage=86400");
  });
});

describe("proxy 扫描器拦截", () => {
  beforeEach(() => {
    resolveMock.mockReset();
  });

  it("探测路径返回 403，不进入渲染且不回查分类状态", async () => {
    const response = await proxy(makeRequest("/.env"));

    expect(response.status).toBe(403);
    expect(response.headers.get("x-middleware-next")).toBeNull();
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-security-policy")).toBeTruthy();
    expect(resolveMock).not.toHaveBeenCalled();
  });

  it("HEAD 探测请求返回 403 且无响应体", async () => {
    const response = await proxy(makeRequest("/wp-login.php", "HEAD"));

    expect(response.status).toBe(403);
    expect(await response.text()).toBe("");
  });

  it("伪造 Next-Action 的 POST 请求返回 403（不再触发 Server Action 报错）", async () => {
    const response = await proxy(makeRequest("/", "POST", { "next-action": "x" }));

    expect(response.status).toBe(403);
    expect(response.headers.get("x-middleware-next")).toBeNull();
  });

  it("已拉黑的扫描 IP 访问合法路径也返回 403", async () => {
    const response = await proxy(
      makeRequest("/", "GET", { "x-forwarded-for": "91.92.47.248, 43.152.27.162" })
    );

    expect(response.status).toBe(403);
  });

  it("普通客户端访问合法路径正常放行", async () => {
    const response = await proxy(
      makeRequest("/", "GET", { "x-forwarded-for": "223.104.1.2, 43.152.27.162" })
    );

    expect(response.headers.get("x-middleware-next")).toBe("1");
  });
});
