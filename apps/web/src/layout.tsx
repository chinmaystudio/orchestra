import { useState, useEffect, useRef, type ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useApp, useList, label } from "./workspace";
import { Logo, IconBtn, Icon, Dialog, Avatar, Field, Notice } from "./ui";
import { personName, type Person, type SearchHit, type Theme } from "./types";
import { friendly, id } from "./api";
const sections = [
  ["my-work", "My work", "work"],
  ["projects", "Projects", "projects"],
  ["calendar", "Calendar", "calendar"],
  ["employees", "Employees", "employees"],
  ["agents", "AI agents", "agents"],
  ["departments", "Departments", "departments"],
];
function Navigation({ close }: { close?: () => void }) {
  const loc = useLocation();
  return (
    <nav aria-label="Workspace navigation">
      {sections.map(([url, title, icon], i) => (
        <div key={url}>
          {i === 3 && <hr />}
          <NavLink
            to={"/" + url}
            className={({ isActive }) =>
              isActive ||
              (url === "projects" && loc.pathname.startsWith("/tasks/"))
                ? "navItem selected"
                : "navItem"
            }
            onClick={close}
          >
            <Icon name={icon} />
            <span>{title}</span>
          </NavLink>
        </div>
      ))}
      <NavLink
        to="/settings"
        className={({ isActive }) =>
          "navItem settings " + (isActive ? "selected" : "")
        }
        onClick={close}
      >
        <Icon name="settings" />
        <span>Settings</span>
      </NavLink>
    </nav>
  );
}
export function Layout({ children }: { children: ReactNode }) {
  const {
    session,
    theme,
    setTheme,
    logout,
    workspace,
    workspaces,
    setWorkspace,
    openNewTask,
  } = useApp();
  const [menu, M] = useState(false),
    [search, S] = useState(false),
    [profile, P] = useState(false),
    [offline, O] = useState(!navigator.onLine);
  const loc = useLocation();
  useEffect(() => {
    const on = () => O(!navigator.onLine),
      key = (e: KeyboardEvent) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
          e.preventDefault();
          S((x) => !x);
        }
      };
    window.addEventListener("online", on);
    window.addEventListener("offline", on);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", on);
      window.removeEventListener("keydown", key);
    };
  }, []);
  return (
    <div
      className={
        "shell " + (loc.pathname.startsWith("/tasks/") ? "onTask" : "")
      }
    >
      <a className="skip" href="#content">
        Skip to content
      </a>
      <header className="topbar">
        <IconBtn
          kind="mobile"
          name="menu"
          label="Open navigation"
          onClick={() => M(true)}
        />
        <Logo />
        <button className="searchBox" onClick={() => S(true)}>
          <Icon name="search" />
          <span>Search tasks and people</span>
        </button>
        <div className="topActions">
          <IconBtn
            name={
              document.documentElement.dataset.theme === "dark" ? "sun" : "moon"
            }
            label="Toggle color theme"
            onClick={() =>
              setTheme(
                document.documentElement.dataset.theme === "dark"
                  ? "light"
                  : "dark",
              )
            }
          />
          <button
            className="profileBtn"
            onClick={() => P(true)}
            aria-label="Account and session menu"
          >
            <Avatar
              name={session.user.displayName}
              src={session.user.picture}
            />
          </button>
        </div>
        <IconBtn
          kind="mobile"
          name="compose"
          label="New task"
          onClick={() => openNewTask()}
        />
      </header>
      <aside className="sidebar">
        <Navigation />
      </aside>
      <main id="content" tabIndex={-1} className="content">
        {offline && (
          <Notice>You’re offline. Unsent text stays in this tab.</Notice>
        )}
        {children}
      </main>
      {menu && (
        <Dialog title="Orchestra" close={() => M(false)}>
          <Navigation close={() => M(false)} />
          <button
            className="menuExtra"
            onClick={() => {
              M(false);
              S(true);
            }}
          >
            <Icon name="search" /> Search tasks and people
          </button>
          <button
            className="menuExtra"
            onClick={() => {
              M(false);
              P(true);
            }}
          >
            Account and appearance
          </button>
        </Dialog>
      )}
      {profile && (
        <Dialog title="Account" close={() => P(false)}>
          <p>
            {session.user.displayName}
            <br />
            <small>{session.user.email}</small>
          </p>
          <Field label="Workspace">
            <select
              value={workspace.id}
              onChange={(e) => {
                setWorkspace(e.target.value);
                P(false);
              }}
            >
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Color theme">
            <select
              value={theme}
              onChange={(e) => setTheme(e.target.value as Theme)}
            >
              {["system", "light", "dark"].map((v) => (
                <option key={v} value={v}>
                  {label(v)}
                </option>
              ))}
            </select>
          </Field>
          <button onClick={() => void logout()}>Sign out</button>
        </Dialog>
      )}
      {search && <Search close={() => S(false)} />}
    </div>
  );
}
function Search({ close }: { close: () => void }) {
  const [term, T] = useState(""),
    [q, Q] = useState("");
  const nav = useNavigate();
  useEffect(() => {
    const t = setTimeout(() => Q(term.trim()), 250);
    return () => clearTimeout(t);
  }, [term]);
  const hits = useList<SearchHit[]>(
    "/search?q=" + encodeURIComponent(q),
    q.length >= 2,
  );
  const emps = useList<Person[]>("/employees", q.length >= 2),
    agents = useList<Person[]>("/agents", q.length >= 2);
  const candidates = [
    ...(hits.data || []).map((x) => ({ ...x, type: x.type || "task" })),
    ...(emps.data || []).map((x) => ({
      id: x.id,
      type: "employee",
      name: personName(x),
      title: personName(x),
    })),
    ...(agents.data || []).map((x) => ({
      id: x.id,
      type: "agent",
      name: personName(x),
      title: personName(x),
    })),
  ].filter((x) =>
    (x.name || x.title || "").toLowerCase().includes(q.toLowerCase()),
  );
  const items = [
    ...new Map(candidates.map((x) => [x.type + ":" + x.id, x])).values(),
  ].slice(0, 70);
  return (
    <Dialog title="Search tasks and people" close={close} wide>
      <Field label="Search">
        <input
          autoFocus
          placeholder="Enter a task, person, project or agent"
          maxLength={120}
          value={term}
          onChange={(e) => T(e.target.value)}
        />
      </Field>
      {q.length < 2 ? (
        <Notice>Type at least two characters.</Notice>
      ) : hits.isPending ? (
        <Notice>Searching…</Notice>
      ) : hits.isError ? (
        <p role="alert">{friendly(hits.error)}</p>
      ) : (
        <ul className="results">
          {items.map((x) => (
            <li key={x.type + x.id}>
              <button
                onClick={() => {
                  const path =
                    x.type === "task"
                      ? "/tasks/" + id(x.id)
                      : x.type === "project"
                        ? "/projects/" + id(x.id)
                        : x.type === "agent"
                          ? "/agents?item=" + id(x.id)
                          : "/employees?item=" + id(x.id);
                  nav(path);
                  close();
                }}
              >
                <span>{x.name || x.title}</span>
                <small>{label(x.type)}</small>
              </button>
            </li>
          ))}
          {!items.length && <li>No matches in this workspace.</li>}
        </ul>
      )}
    </Dialog>
  );
}
