// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { readNavDataMock } = vi.hoisted(() => ({ readNavDataMock: vi.fn() }));

vi.mock("@/lib/server/turso", () => ({ readNavData: readNavDataMock }));

import sitemap from "@/app/sitemap";
import type { Category, NavData } from "@/types";

function navData(categories: Category[]): NavData {
  return { version: "1.0", lastModified: 0, categories };
}

describe("sitemap", () => {
  beforeEach(() => {
    readNavDataMock.mockReset();
  });

  it("只输出首页与现存分类（递归剔除墓碑分类与已删祖先下的节点）", async () => {
    readNavDataMock.mockResolvedValue(
      navData([
        {
          id: "cat-live0001",
          name: "存活",
          sort: 0,
          sites: [],
          children: [
            { id: "cat-live0002", name: "存活子类", sort: 0, sites: [] },
            {
              id: "cat-dead0001",
              name: "已删子类",
              sort: 1,
              sites: [],
              _deleted: true,
              children: [{ id: "cat-under001", name: "已删下的子类", sort: 0, sites: [] }],
            },
          ],
        },
        { id: "cat-live0003", name: "存活顶级", sort: 1, sites: [] },
        { id: "cat-dead0002", name: "已删顶级", sort: 2, sites: [], _deleted: true },
      ])
    );

    const entries = await sitemap();
    const urls = entries.map((e) => e.url);

    expect(urls[0]).toBe("https://navhub.shenzjd.com");
    expect(urls).toContain("https://navhub.shenzjd.com/c/cat-live0001");
    expect(urls).toContain("https://navhub.shenzjd.com/c/cat-live0002");
    expect(urls).toContain("https://navhub.shenzjd.com/c/cat-live0003");
    expect(urls.some((u) => u.includes("cat-dead"))).toBe(false);
    expect(urls.some((u) => u.includes("cat-under001"))).toBe(false);
    expect(urls).toHaveLength(4);
  });

  it("数据库读取失败时只保留首页，不降级输出可能不存在的 seed 分类", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    readNavDataMock.mockRejectedValue(new Error("db down"));

    const entries = await sitemap();

    expect(entries.map((e) => e.url)).toEqual(["https://navhub.shenzjd.com"]);
    errorSpy.mockRestore();
  });

  it("空库时只输出首页", async () => {
    readNavDataMock.mockResolvedValue(null);
    const entries = await sitemap();
    expect(entries.map((e) => e.url)).toEqual(["https://navhub.shenzjd.com"]);
  });
});
