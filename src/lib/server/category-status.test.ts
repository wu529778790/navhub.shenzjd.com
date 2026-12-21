// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { readNavDataMock } = vi.hoisted(() => ({ readNavDataMock: vi.fn() }));

vi.mock("@/lib/server/turso", () => ({ readNavData: readNavDataMock }));

import { resolveCategoryStatus } from "@/lib/server/category-status";
import type { NavData } from "@/types";

function navData(): NavData {
  return {
    version: "1.0",
    lastModified: 0,
    categories: [
      {
        id: "cat-live0001",
        name: "存活",
        sort: 0,
        sites: [],
        children: [{ id: "cat-dead0001", name: "墓碑", sort: 0, sites: [], _deleted: true }],
      },
    ],
  };
}

describe("resolveCategoryStatus", () => {
  beforeEach(() => {
    readNavDataMock.mockReset();
  });

  it("按导航树返回 live / gone / missing", async () => {
    readNavDataMock.mockResolvedValue(navData());
    expect((await resolveCategoryStatus("cat-live0001"))?.status).toBe("live");
    expect((await resolveCategoryStatus("cat-dead0001"))?.status).toBe("gone");
    expect((await resolveCategoryStatus("cat-gone0001"))?.status).toBe("gone");
    expect((await resolveCategoryStatus("default"))?.status).toBe("missing");
  });

  it("数据为空或读库异常返回 null（不得据此判 410）", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    readNavDataMock.mockResolvedValueOnce(null);
    expect(await resolveCategoryStatus("cat-live0001")).toBeNull();

    readNavDataMock.mockRejectedValueOnce(new Error("db down"));
    expect(await resolveCategoryStatus("cat-live0001")).toBeNull();
    errorSpy.mockRestore();
  });
});
