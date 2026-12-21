/**
 * 分类页状态解析（服务端）
 *
 * proxy.ts（410 Gone 判定）与 /c/[id] 页面共用，读取走 readNavData 进程内缓存。
 */

import { readNavData } from "@/lib/server/turso";
import { classifyCategoryId, type CategoryStatus } from "@/lib/nav-tree";
import type { NavData } from "@/types";

/**
 * 解析 /c/[id] 的分类状态；数据不可用（空库/读库失败）返回 null。
 * 返回 null 时调用方应沿用原逻辑降级，不要据此判 410——避免数据库故障
 * 把现存分类误标成永久删除。
 */
export async function resolveCategoryStatus(id: string): Promise<CategoryStatus | null> {
  let data: NavData | null;
  try {
    data = await readNavData();
  } catch (error) {
    console.error("解析分类状态读取数据库失败:", error);
    return null;
  }
  if (!data) return null;
  return classifyCategoryId(data.categories, id);
}
