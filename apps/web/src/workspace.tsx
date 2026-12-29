import { createContext, useContext } from "react";
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { Api, RequestOptions } from "./api";
import { id } from "./api";
import type { Session, Workspace, Theme, Project } from "./types";
export interface Model {
  api: Api;
  session: Session;
  workspace: Workspace;
  workspaces: Workspace[];
  setWorkspace: (v: string) => void;
  projects: Project[];
  projectError: unknown;
  projectsPending: boolean;
  theme: Theme;
  setTheme: (v: Theme) => void;
  notify: (s: string) => void;
  logout: () => Promise<void>;
  openNewTask: (initial?: string) => void;
}
export const Ctx = createContext<Model | null>(null);
export function useApp() {
  const c = useContext(Ctx);
  if (!c) throw new Error("Workspace unavailable");
  return c;
}
export function useList<T>(path: string, enabled = true) {
  const { api, workspace, session } = useApp();
  return useQuery<T>({
    queryKey: ["tenant", session.user.id, workspace.id, path],
    queryFn: ({ signal }) =>
      api.send<T>("/workspaces/" + id(workspace.id) + path, { signal }),
    enabled: !!workspace.id && enabled,
    retry: false,
  });
}
export function usePages<T>(path: string) {
  const { api, workspace, session } = useApp();
  const q = useInfiniteQuery({
    queryKey: ["tenant", session.user.id, workspace.id, "pages", path],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) =>
      api.send<T[] & { nextCursor?: string }>(
        "/workspaces/" +
          id(workspace.id) +
          path +
          (pageParam
            ? (path.includes("?") ? "&" : "?") + "cursor=" + id(pageParam)
            : ""),
        { signal },
      ),
    getNextPageParam: (last) => last.nextCursor,
    enabled: !!workspace.id,
    retry: false,
  });
  return { ...q, data: q.data?.pages.flatMap((p) => p) };
}
export function useWrite() {
  const { api, workspace } = useApp(),
    qc = useQueryClient();
  return async <T,>(
    path: string,
    body: Record<string, unknown> = {},
    method: RequestOptions["method"] = "POST",
  ) => {
    let data: T;
    try {
      data = await api.send<T>("/workspaces/" + id(workspace.id) + path, {
        method,
        body,
        idem: crypto.randomUUID(),
      });
    } catch (e) {
      if (typeof e === "object" && e && "status" in e && e.status === 409)
        await qc.invalidateQueries({ queryKey: ["tenant"] });
      throw e;
    }
    await qc.invalidateQueries({ queryKey: ["tenant"] });
    return data;
  };
}
export const value = (f: FormData, k: string) => String(f.get(k) || "").trim();
export const label = (s: string) =>
  s.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
export function cleanDrafts() {
  for (const k of Object.keys(sessionStorage))
    if (k.startsWith("orchestra:draft:")) sessionStorage.removeItem(k);
}
export function safeStore(s: Storage, key: string, v: string) {
  try {
    s.setItem(key, v);
  } catch {}
}
