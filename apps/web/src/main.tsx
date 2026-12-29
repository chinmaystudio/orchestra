import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useNavigate,
  useLocation,
} from "react-router-dom";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-sans/latin-600.css";
import "@fontsource/ibm-plex-sans/latin-700.css";
import "@fontsource/source-serif-4/latin-700.css";
import "./style.css";
import { ApiError, createApi, friendly, id, type Api } from "./api";
import { Ctx, cleanDrafts, safeStore } from "./workspace";
import { Logo, Notice, Icon } from "./ui";
import type { Session, Workspace, Project, Theme } from "./types";
import { Layout } from "./layout";
import { Projects, TaskThread, TaskEditor, MyWork, Calendar } from "./work";
import { Directory, Settings, Invitations } from "./org";
const qc = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
      staleTime: 8000,
      gcTime: 60000,
    },
    mutations: { retry: false },
  },
});
function Start({ api }: { api: Api }) {
  const client = useQueryClient();
  const sess = useQuery({
    queryKey: ["session"],
    queryFn: () => api.send<Session>("/session"),
  });
  const [error, E] = useState(""),
    [busy, B] = useState(false);
  useEffect(() => {
    const f = () => {
      cleanDrafts();
      api.setCsrf("");
      client.clear();
      window.location.replace("/");
    };
    window.addEventListener("orchestra:unauthorized", f);
    return () => window.removeEventListener("orchestra:unauthorized", f);
  }, [api, client]);
  if (sess.data) {
    api.setCsrf(sess.data.csrfToken);
    return <Signed api={api} session={sess.data} />;
  }
  const login = async () => {
    B(true);
    E("");
    try {
      const { authorizationUrl } = await api.send<{ authorizationUrl: string }>(
        "/auth/google/start",
        { method: "POST", body: {} },
      );
      const url = new URL(authorizationUrl, location.origin);
      if (
        url.origin !== "https://accounts.google.com" &&
        !(import.meta.env.DEV && url.origin === location.origin)
      )
        throw new Error("Unexpected sign-in provider.");
      location.assign(url.href);
    } catch (e) {
      E(friendly(e));
      B(false);
    }
  };
  const signedOut = sess.error instanceof ApiError && sess.error.status === 401;
  return (
    <main className="welcome">
      <Logo />
      <section>
        <h1>Your workspace</h1>
        {sess.isPending ? (
          <Notice>Checking your session…</Notice>
        ) : signedOut ? (
          <>
            <p>
              Sign in with the Google account invited to your workspace. If you
              arrived by invitation, reopen that link after signing in.
            </p>
            <button className="primary" onClick={login} disabled={busy}>
              {busy ? "Opening Google…" : "Continue with Google"}
            </button>
          </>
        ) : (
          <>
            <p role="alert">{friendly(sess.error)}</p>
            <button onClick={() => void sess.refetch()}>Try again</button>
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>
    </main>
  );
}
function Signed({ api, session }: { api: Api; session: Session }) {
  const qc = useQueryClient(),
    nav = useNavigate(),
    location = useLocation();
  const spaces = useQuery({
    queryKey: ["spaces", session.user.id],
    queryFn: () => api.send<Workspace[]>("/workspaces"),
  });
  const [wid, W] = useState(
      () =>
        new URLSearchParams(location.search).get("workspace") ||
        sessionStorage.getItem(
          "orchestra:draft:" + session.user.id + ":activeWorkspace",
        ) ||
        "",
    ),
    [notice, N] = useState(""),
    [editor, T] = useState<null | string>(null);
  const workspace = spaces.data?.find((s) => s.id === wid) || spaces.data?.[0];
  useEffect(() => {
    if (!workspace || api.isDemo) return;
    const key = "orchestra:draft:" + session.user.id + ":activeWorkspace";
    safeStore(sessionStorage, key, workspace.id);
    if (/^\/(projects|tasks)(\/|$)/.test(location.pathname)) {
      const q = new URLSearchParams(location.search);
      if (q.get("workspace") !== workspace.id) {
        q.set("workspace", workspace.id);
        nav(location.pathname + "?" + q.toString(), {
          replace: true,
          state: location.state,
        });
      }
    }
  }, [
    workspace?.id,
    api.isDemo,
    session.user.id,
    location.pathname,
    location.search,
  ]);
  const projectQ = useQuery({
    queryKey: ["tenant", session.user.id, workspace?.id, "/projects"],
    enabled: !!workspace,
    queryFn: () =>
      api.send<Project[]>("/workspaces/" + id(workspace!.id) + "/projects"),
  });
  const [theme, Th] = useState<Theme>(() => {
    const demo = api.isDemo
      ? new URLSearchParams(location.search).get("theme")
      : null;
    return demo === "dark" || demo === "light"
      ? demo
      : (session.theme ??
          ((localStorage.getItem("orchestra:theme") as Theme) || "system"));
  });
  useEffect(() => {
    const m = matchMedia("(prefers-color-scheme:dark)");
    const f = () => {
      document.documentElement.dataset.theme =
        theme === "dark" || theme === "light"
          ? theme
          : m.matches
            ? "dark"
            : "light";
    };
    f();
    m.addEventListener("change", f);
    safeStore(localStorage, "orchestra:theme", theme);
    return () => m.removeEventListener("change", f);
  }, [theme]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => N(""), 5500);
    return () => clearTimeout(t);
  }, [notice]);
  async function changeTheme(v: Theme) {
    const old = theme;
    Th(v);
    try {
      await api.send("/session/theme", { method: "PATCH", body: { theme: v } });
    } catch (e) {
      Th(old);
      N(friendly(e));
    }
  }
  async function logout() {
    try {
      await api.send("/auth/logout", { method: "POST", body: {} });
      api.setCsrf("");
      cleanDrafts();
      qc.clear();
      window.location.replace("/");
    } catch (e) {
      N(friendly(e));
    }
  }
  function switchSpace(s: string) {
    cleanDrafts();
    qc.removeQueries({ queryKey: ["tenant"] });
    W(s);
    nav("/projects");
  }
  if (
    location.pathname === "/invite" ||
    location.pathname === "/invitations/accept"
  )
    return (
      <Invitations
        api={api}
        onSaved={() => {
          void spaces.refetch();
          nav("/projects");
        }}
      />
    );
  if (!workspace)
    return (
      <main className="welcome">
        <Logo />
        <section>
          <h1>
            {spaces.isPending ? "Opening workspace…" : "No workspace available"}
          </h1>
          <p>
            {spaces.error
              ? friendly(spaces.error)
              : !spaces.isPending
                ? "Use an invitation from a workspace administrator."
                : ""}
          </p>
          {!spaces.isPending && (
            <button onClick={() => void spaces.refetch()}>
              Refresh access
            </button>
          )}
          <button onClick={logout}>Sign out</button>
        </section>
      </main>
    );
  const projects = projectQ.data || [];
  return (
    <Ctx.Provider
      value={{
        api,
        session,
        workspace,
        workspaces: spaces.data || [],
        setWorkspace: switchSpace,
        projects,
        projectError: projectQ.error,
        projectsPending: projectQ.isPending,
        theme,
        setTheme: changeTheme,
        notify: N,
        logout,
        openNewTask: (v = "") => T(v),
      }}
    >
      <Layout>
        <Routes>
          <Route index element={<Navigate to="/projects" replace />} />
          <Route path="/projects" element={<Projects />} />
          <Route path="/projects/:pid" element={<Projects />} />
          <Route path="/tasks/:tid" element={<TaskThread />} />
          <Route path="/my-work" element={<MyWork />} />
          <Route path="/calendar" element={<Calendar />} />
          {["employees", "agents", "departments"].map((s) => (
            <Route
              key={s}
              path={"/" + s}
              element={
                <Directory
                  section={s as "employees" | "agents" | "departments"}
                />
              }
            />
          ))}
          <Route path="/settings" element={<Settings />} />
          <Route
            path="*"
            element={
              <section>
                <h1>Page not found</h1>
                <button onClick={() => nav("/projects")}>
                  Back to projects
                </button>
              </section>
            }
          />
        </Routes>
      </Layout>
      {editor !== null && <TaskEditor close={() => T(null)} initial={editor} />}
      <div aria-live="polite" className={"toast " + (!notice ? "empty" : "")}>
        {notice}
      </div>
    </Ctx.Provider>
  );
}
async function boot() {
  let api = createApi(),
    base = "/";
  if (
    import.meta.env.DEV &&
    (window.location.pathname === "/demo" ||
      window.location.pathname.startsWith("/demo/"))
  ) {
    api = (await import("./demo")).demoApi;
    base = "/demo";
  }
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <QueryClientProvider client={qc}>
        <BrowserRouter basename={base}>
          <Start api={api} />
        </BrowserRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
}
void boot();
