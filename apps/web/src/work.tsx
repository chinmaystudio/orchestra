import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  useParams,
  useNavigate,
  useLocation,
  Link,
  useSearchParams,
} from "react-router-dom";
import {
  useApp,
  useList,
  useWrite,
  usePages,
  label,
  value,
  safeStore,
} from "./workspace";
import { IconBtn, Icon, Field, Form, Notice, Dialog, Avatar } from "./ui";
import { friendly, formatDate, isDone, id, attachmentText } from "./api";
import {
  personName,
  type Task,
  type Project,
  type Person,
  type EventRow,
  type Department,
  type Review,
} from "./types";
export { TaskThread } from "./thread";
import { parseProposal } from "./proposal";
import { TeamTools } from "./team-tools";
function ErrorBox({ e, retry }: { e: unknown; retry?: () => void }) {
  return (
    <div className="error" role="alert">
      {friendly(e)} {retry && <button onClick={retry}>Retry</button>}
    </div>
  );
}
export function TaskTable({
  tasks,
  selected,
  onToggle,
}: {
  tasks: Task[];
  selected?: string;
  onToggle?: (t: Task) => Promise<void>;
}) {
  const nav = useNavigate(),
    loc = useLocation(),
    { notify } = useApp(),
    [busy, B] = useState("");
  async function toggle(t: Task) {
    if (!onToggle || busy) return;
    B(t.id);
    try {
      await onToggle(t);
    } catch (e) {
      notify(friendly(e));
    } finally {
      B("");
    }
  }
  return !tasks.length ? (
    <Notice>No tasks match this view.</Notice>
  ) : (
    <div className="tableWrap">
      <table className="taskTable">
        <colgroup>
          <col className="taskCol" />
          <col className="assigneeCol" />
          <col className="deptCol" />
          <col className="dueCol" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">Task</th>
            <th scope="col">Assignee</th>
            <th scope="col">Department</th>
            <th scope="col">Due</th>
          </tr>
        </thead>
        <tbody>
          {tasks.map((t) => (
            <tr
              key={t.id}
              className={selected === t.id ? "selectedRow" : ""}
              onClick={(e) => {
                if (!(e.target as HTMLElement).closest("button,a,input,label"))
                  nav("/tasks/" + id(t.id), {
                    state: { from: loc.pathname + loc.search },
                  });
              }}
            >
              <td>
                <div className="taskLabel">
                  {onToggle && (
                    <input
                      type="checkbox"
                      checked={isDone(t.status)}
                      disabled={!!busy}
                      aria-label={
                        (isDone(t.status) ? "Reopen " : "Complete ") + t.title
                      }
                      onChange={() => void toggle(t)}
                    />
                  )}
                  <Link
                    to={"/tasks/" + id(t.id)}
                    state={{ from: loc.pathname + loc.search }}
                  >
                    {t.title}
                  </Link>
                </div>
              </td>
              <td>
                {t.assignee ? (
                  <span className="assignee">
                    <Avatar
                      name={t.assignee.name}
                      agent={t.assignee.type === "agent"}
                      src={t.assignee.avatar}
                    />
                    {t.assignee.name}
                  </span>
                ) : (
                  "Unassigned"
                )}
              </td>
              <td>{t.departmentName || "—"}</td>
              <td>{formatDate(t.dueDate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Projects() {
  const { pid } = useParams(),
    { projects, projectsPending, projectError, workspace } = useApp();
  const project = pid ? projects.find((x) => x.id === pid) : projects[0];
  const [create, C] = useState(false);
  if (projectsPending) return <Notice>Loading projects…</Notice>;
  if (projectError) return <ErrorBox e={projectError} />;
  if (!project)
    return (
      <section className="page">
        <h1>{pid ? "Project not available" : "Projects"}</h1>
        <p>
          {pid
            ? "You may not have access to this project."
            : "Create the first project in this workspace."}
        </p>
        {pid ? (
          <Link to="/projects">Back to projects</Link>
        ) : (
          workspace.role !== "employee" && (
            <button onClick={() => C(true)} className="primary">
              Create project
            </button>
          )
        )}
        {create && <ProjectEditor close={() => C(false)} />}
      </section>
    );
  return <ProjectView key={project.id} p={project} />;
}
function ProjectEditor({ p, close }: { p?: Project; close: () => void }) {
  const write = useWrite(),
    nav = useNavigate();
  return (
    <Dialog title={p ? "Edit project" : "New project"} close={close}>
      <Form
        save={p ? "Save changes" : "Create project"}
        onClose={close}
        onSave={async (f) => {
          const v = await write<Project>(
            p ? "/projects/" + id(p.id) : "/projects",
            {
              name: value(f, "name"),
              ...(!p
                ? { description: value(f, "description") }
                : { archived: value(f, "archived") === "yes" }),
            },
            p ? "PATCH" : "POST",
          );
          nav("/projects/" + id(v.id));
        }}
      >
        <Field label="Project name">
          <input
            name="name"
            defaultValue={p?.name}
            required
            maxLength={160}
            autoFocus
          />
        </Field>
        {p ? (
          <Field label="Project status">
            <select defaultValue={p.archivedAt ? "yes" : "no"} name="archived">
              <option value="no">Active</option>
              <option value="yes">Archived</option>
            </select>
          </Field>
        ) : (
          <Field label="Description">
            <textarea name="description" maxLength={2000} />
          </Field>
        )}
      </Form>
    </Dialog>
  );
}
function ProjectView({ p }: { p: Project }) {
  const { projects, workspace, session, notify, openNewTask } = useApp(),
    nav = useNavigate(),
    write = useWrite();
  const [search, params] = useSearchParams(),
    tab = search.get("tab") || "tasks",
    dept = search.get("department") || "",
    sort = search.get("sort") || "default",
    status = search.get("status") || "";
  const [modal, M] = useState(""),
    [draft, D] = useState(""),
    [material, A] = useState<File | null>(null),
    [compose, C] = useState(false);
  const tasks = usePages<Task>("/projects/" + id(p.id) + "/tasks"),
    team = useList<{ employees: Person[]; agents: Person[] }>(
      "/projects/" + id(p.id) + "/team",
      tab === "team",
    ),
    activity = useList<EventRow[]>(
      "/projects/" + id(p.id) + "/activity",
      tab === "activity",
    );
  const input = useRef<HTMLInputElement>(null),
    scroll = useRef<HTMLDivElement>(null),
    key =
      "orchestra:draft:" +
      session.user.id +
      ":" +
      workspace.id +
      ":project:" +
      p.id,
    pos = key + ":scroll";
  useEffect(() => {
    D(sessionStorage.getItem(key) || "");
    if (scroll.current)
      scroll.current.scrollTop = Number(sessionStorage.getItem(pos) || 0);
  }, [key, pos, tasks.isSuccess]);
  const canManage = workspace.role.toLowerCase() !== "employee";
  const all = tasks.data || [],
    filtered = [...all].filter(
      (t) =>
        (!dept || t.departmentId === dept) && (!status || t.status === status),
    );
  if (sort === "title") filtered.sort((a, b) => a.title.localeCompare(b.title));
  else if (sort === "due")
    filtered.sort((a, b) =>
      (a.dueDate || "9999").localeCompare(b.dueDate || "9999"),
    );
  function setParam(k: string, v: string) {
    params(
      (prev) => {
        const x = new URLSearchParams(prev);
        if (v) x.set(k, v);
        else x.delete(k);
        return x;
      },
      { replace: true },
    );
  }
  async function toggle(t: Task) {
    await write(
      "/tasks/" + id(t.id),
      {
        expectedVersion: t.version,
        status: isDone(t.status) ? "todo" : "done",
      },
      "PATCH",
    );
  }
  return (
    <section className="projectPage">
      <div
        className="projectScroll"
        ref={scroll}
        onScroll={(e) =>
          safeStore(sessionStorage, pos, String(e.currentTarget.scrollTop))
        }
      >
        <div className="pageHead">
          <h1>
            <button
              className="titleBtn"
              onClick={() => M("switch")}
              aria-label={"Switch project: " + p.name}
            >
              {p.name}
              <Icon name="chevron" size={31} />
            </button>
          </h1>
          <button className="primary newTask" onClick={() => openNewTask()}>
            <Icon name="plus" />
            <span>New task</span>
          </button>
        </div>
        <div className="tabs">
          <div aria-label="Project sections" className="tabGroup">
            {["tasks", "team", "activity"].map((t) => (
              <button
                key={t}
                aria-current={tab === t ? "page" : undefined}
                className={tab === t ? "active" : ""}
                onClick={() => setParam("tab", t === "tasks" ? "" : t)}
              >
                {label(t)}
              </button>
            ))}
          </div>
          {tab === "tasks" && (
            <button className="filter" onClick={() => M("filter")}>
              <Icon name="filter" />
              {dept || status || sort !== "default" ? "Filtered" : "Filter"}
            </button>
          )}
        </div>
        {tab === "tasks" ? (
          tasks.isPending ? (
            <Notice>Loading tasks…</Notice>
          ) : tasks.isError ? (
            <ErrorBox e={tasks.error} retry={() => void tasks.refetch()} />
          ) : (
            <>
              <TaskTable
                tasks={filtered}
                selected={filtered[0]?.id}
                onToggle={toggle}
              />
              {tasks.hasNextPage && (
                <button
                  disabled={tasks.isFetchingNextPage}
                  onClick={() => void tasks.fetchNextPage()}
                >
                  Load more tasks
                </button>
              )}
            </>
          )
        ) : tab === "team" ? (
          team.isPending ? (
            <Notice>Loading team…</Notice>
          ) : team.isError ? (
            <ErrorBox e={team.error} />
          ) : (
            <div className="recordList">
              <TeamTools pid={p.id} />
              {[
                ...(team.data?.employees || []),
                ...(team.data?.agents || []),
              ].map((m) => (
                <div className="record" key={m.id}>
                  <Avatar
                    name={personName(m)}
                    src={m.avatar}
                    agent={team.data?.agents.some((a) => a.id === m.id)}
                  />
                  <div>
                    <strong>{personName(m)}</strong>
                    <small>{m.departmentName || m.title || m.role || ""}</small>
                  </div>
                </div>
              ))}
              {!team.data?.employees.length && !team.data?.agents.length && (
                <Notice>No team members yet.</Notice>
              )}
            </div>
          )
        ) : activity.isPending ? (
          <Notice>Loading activity…</Notice>
        ) : activity.isError ? (
          <ErrorBox e={activity.error} />
        ) : (
          <div className="recordList">
            {(activity.data || []).map((e) => (
              <div className="record" key={e.id}>
                <strong>
                  {e.description || label(e.type || e.kind || "Update")}
                </strong>
                <small>
                  {e.actorName}{" "}
                  {e.createdAt && new Date(e.createdAt).toLocaleString()}
                </small>
              </div>
            ))}
            {!activity.data?.length && (
              <Notice>No project activity yet.</Notice>
            )}
          </div>
        )}
      </div>
      <div className="composerWrap">
        {material && (
          <div className="attachmentChip">
            {material.name}
            <IconBtn
              name="x"
              label="Remove attachment"
              onClick={() => A(null)}
            />
          </div>
        )}
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim()) C(true);
          }}
        >
          <IconBtn
            label="Attach context file"
            name="plus"
            onClick={() => input.current?.click()}
          />
          <input
            type="file"
            hidden
            ref={input}
            accept=".txt,.md,text/plain,text/markdown"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f)
                try {
                  await attachmentText(f);
                  A(f);
                } catch (x) {
                  notify(friendly(x));
                }
            }}
          />
          <input
            value={draft}
            onChange={(e) => {
              D(e.target.value);
              safeStore(sessionStorage, key, e.target.value);
            }}
            placeholder="Ask Orchestra or assign a task"
            aria-label="Ask Orchestra or assign a task"
            maxLength={2000}
          />
          <button
            className="iconBtn"
            type="submit"
            aria-label="Preview task"
            disabled={!draft.trim()}
          >
            <Icon name="up" />
          </button>
        </form>
      </div>
      {compose && (
        <TaskEditor
          initial={draft}
          projectId={p.id}
          file={material}
          close={() => C(false)}
          onCreated={() => {
            D("");
            A(null);
            sessionStorage.removeItem(key);
          }}
        />
      )}
      {modal === "switch" && (
        <Dialog title="Projects" close={() => M("")}>
          <div className="choiceList">
            {projects.map((x) => (
              <button
                key={x.id}
                onClick={() => {
                  nav("/projects/" + id(x.id));
                  M("");
                }}
              >
                {x.name}
                {x.id === p.id && <Icon name="check" />}
              </button>
            ))}
          </div>
          {canManage && (
            <div className="formActions">
              <button onClick={() => M("edit")}>Edit project</button>
              <button className="primary" onClick={() => M("create")}>
                New project
              </button>
            </div>
          )}
        </Dialog>
      )}
      {(modal === "create" || modal === "edit") && (
        <ProjectEditor
          p={modal === "edit" ? p : undefined}
          close={() => M("")}
        />
      )}{" "}
      {modal === "filter" && (
        <Dialog title="Filter tasks" close={() => M("")}>
          <Form
            save="Apply filters"
            onClose={() => M("")}
            onSave={async (f) => {
              params(
                (old) => {
                  const x = new URLSearchParams(old);
                  for (const k of ["department", "status", "sort"]) {
                    const v = value(f, k);
                    v ? x.set(k, v) : x.delete(k);
                  }
                  return x;
                },
                { replace: true },
              );
            }}
          >
            <Field label="Department">
              <select name="department" defaultValue={dept}>
                <option value="">All departments</option>
                {[
                  ...new Map(
                    all
                      .filter((t) => t.departmentId)
                      .map((t) => [t.departmentId, t.departmentName]),
                  ).entries(),
                ].map(([k, n]) => (
                  <option key={k} value={k || ""}>
                    {n}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Status">
              <select name="status" defaultValue={status}>
                <option value="">All statuses</option>
                {["todo", "in_progress", "blocked", "in_review", "done"].map(
                  (s) => (
                    <option key={s} value={s}>
                      {label(s)}
                    </option>
                  ),
                )}
              </select>
            </Field>
            <Field label="Sort by">
              <select name="sort" defaultValue={sort}>
                <option value="default">Project order</option>
                <option value="due">Due date</option>
                <option value="title">Task title</option>
              </select>
            </Field>
          </Form>
        </Dialog>
      )}
    </section>
  );
}
export function TaskEditor({
  close,
  initial = "",
  projectId,
  file,
  onCreated,
}: {
  close: () => void;
  initial?: string;
  projectId?: string;
  file?: File | null;
  onCreated?: () => void;
}) {
  const { projects, notify } = useApp(),
    write = useWrite(),
    nav = useNavigate(),
    location = useLocation();
  const [p, P] = useState(
    projectId ||
      decodeURIComponent(location.pathname.split("/projects/")[1] || "") ||
      projects[0]?.id ||
      "",
  );
  const depts = useList<Department[]>("/departments"),
    team = useList<{ employees: Person[]; agents: Person[] }>(
      "/projects/" + id(p) + "/team",
      !!p,
    ),
    [created, Created] = useState("");
  const proposed = parseProposal(initial, [
    ...(team.data?.employees || []).map((x) => ({
      type: "employee" as const,
      id: x.id,
      name: personName(x),
    })),
    ...(team.data?.agents || []).map((x) => ({
      type: "agent" as const,
      id: x.id,
      name: personName(x),
    })),
  ]);
  return (
    <Dialog title={initial ? "Review task proposal" : "New task"} close={close}>
      <Form
        save={
          created
            ? "Retry attachment"
            : initial
              ? "Confirm task"
              : "Create task"
        }
        onClose={close}
        onSave={async (f) => {
          const a = value(f, "assignee").split(":");
          let tid = created;
          if (!tid) {
            const v = await write<Task>("/projects/" + id(p) + "/tasks", {
              title: value(f, "title"),
              description: value(f, "description"),
              ...(value(f, "department")
                ? { departmentId: value(f, "department") }
                : {}),
              ...(value(f, "dueDate") ? { dueDate: value(f, "dueDate") } : {}),
              priority: value(f, "priority"),
              ...(value(f, "reviewerId")
                ? { reviewerId: value(f, "reviewerId") }
                : {}),
              ...(a[1]
                ? {
                    [a[0] === "agent"
                      ? "assigneeAgentId"
                      : "assigneeEmployeeId"]: a[1],
                  }
                : {}),
            });
            tid = v.id;
            Created(tid);
          }
          if (file) {
            try {
              await write("/tasks/" + id(tid) + "/attachments", {
                filename: file.name,
                content: await attachmentText(file),
              });
            } catch {
              throw new Error(
                "Task saved, but its attachment did not upload. Retry without duplicating the task.",
              );
            }
          }
          onCreated?.();
          notify("Task created");
          nav("/tasks/" + id(tid));
        }}
      >
        {initial && proposed.hint && <Notice>{proposed.hint}</Notice>}
        <Field label="Project">
          <select
            required
            name="projectId"
            value={p}
            onChange={(e) => P(e.target.value)}
            disabled={!!created}
          >
            {projects.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Task title">
          <input
            autoFocus
            name="title"
            required
            maxLength={200}
            defaultValue={proposed.title.slice(0, 200)}
            disabled={!!created}
          />
        </Field>
        <Field label="Description">
          <textarea
            name="description"
            maxLength={8000}
            defaultValue={initial.length > 200 ? initial : ""}
            disabled={!!created}
          />
        </Field>
        <div className="cols2">
          <Field label="Assignee">
            <select
              key={p + proposed.assignee}
              name="assignee"
              defaultValue={proposed.assignee}
              disabled={!!created}
            >
              <option value="">Unassigned</option>
              {(team.data?.employees || []).map((a) => (
                <option key={a.id} value={"employee:" + a.id}>
                  {personName(a)}
                </option>
              ))}
              {(team.data?.agents || []).map((a) => (
                <option key={a.id} value={"agent:" + a.id}>
                  {personName(a)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Department">
            <select name="department" disabled={!!created}>
              <option value="">Unspecified</option>
              {(depts.data || []).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Due date">
            <input
              name="dueDate"
              type="date"
              defaultValue={proposed.date}
              disabled={!!created}
            />
          </Field>
          <Field label="Priority">
            <select name="priority" defaultValue="normal" disabled={!!created}>
              {["low", "normal", "high", "urgent"].map((x) => (
                <option key={x} value={x}>
                  {label(x)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Human reviewer">
          <select name="reviewerId" disabled={!!created}>
            <option value="">No reviewer</option>
            {(team.data?.employees || [])
              .filter((a) => a.userId)
              .map((a) => (
                <option key={a.id} value={a.userId}>
                  {personName(a)}
                </option>
              ))}
          </select>
        </Field>
        {file && <p>Context: {file.name}</p>}
        {team.error && <ErrorBox e={team.error} />}
      </Form>
    </Dialog>
  );
}
export function MyWork() {
  const tasks = usePages<Task>("/my-work"),
    reviews = useList<Review[]>("/reviews"),
    write = useWrite(),
    [decision, D] = useState<Review | null>(null);
  const packet = useList<
    { versionId: string; version: number; title: string; body: string }[]
  >(
    "/tasks/" + id(decision?.taskId || "") + "/deliverables",
    !!decision?.taskId,
  );
  const exact = packet.data?.find(
    (v) =>
      v.versionId === (decision?.versionId || decision?.deliverableVersionId),
  );
  return (
    <section className="page">
      <h1>My work</h1>
      <h2>Assigned to me</h2>
      {tasks.isPending ? (
        <Notice>Loading assignments…</Notice>
      ) : tasks.error ? (
        <ErrorBox e={tasks.error} />
      ) : (
        <TaskTable
          tasks={tasks.data || []}
          onToggle={async (t) => {
            await write(
              "/tasks/" + id(t.id),
              {
                expectedVersion: t.version,
                status: isDone(t.status) ? "todo" : "done",
              },
              "PATCH",
            );
          }}
        />
      )}
      {tasks.hasNextPage && (
        <button
          disabled={tasks.isFetchingNextPage}
          onClick={() => void tasks.fetchNextPage()}
        >
          Load more assignments
        </button>
      )}
      <h2>Pending reviews</h2>
      {reviews.error ? (
        <ErrorBox e={reviews.error} />
      ) : (
        <div className="choiceList">
          {(reviews.data || [])
            .filter((x) => x.status === "pending")
            .map((r) => (
              <button key={r.id} onClick={() => D(r)}>
                {r.title || "Review output"} <Icon name="arrow" />
              </button>
            ))}
          {reviews.isSuccess &&
            !reviews.data?.some((x) => x.status === "pending") && (
              <Notice>No reviews waiting for you.</Notice>
            )}
        </div>
      )}
      {decision && (
        <Dialog title="Review output" close={() => D(null)}>
          {exact ? (
            <article>
              <h3>{exact.title}</h3>
              <small>Version {exact.version}</small>
              <p className="reviewBody">{exact.body}</p>
            </article>
          ) : (
            <Notice>
              {packet.isPending
                ? "Loading requested version…"
                : packet.error
                  ? friendly(packet.error)
                  : "The requested version is no longer available."}
            </Notice>
          )}
          {decision.taskId && (
            <Link to={"/tasks/" + id(decision.taskId)}>
              Read task and output
            </Link>
          )}
          <Form
            save="Record decision"
            onClose={() => D(null)}
            onSave={async (f) => {
              if (!exact)
                throw new Error(
                  "Wait until the exact requested output version is available.",
                );
              await write("/reviews/" + id(decision.id) + "/decision", {
                decision: value(f, "decision"),
                note: value(f, "reason"),
                versionId: decision.versionId || decision.deliverableVersionId,
              });
            }}
          >
            <Field label="Decision">
              <select name="decision">
                <option value="approved">Approve</option>
                <option value="changes_requested">Request changes</option>
                <option value="rejected">Reject</option>
              </select>
            </Field>
            <Field label="Reason">
              <textarea name="reason" required />
            </Field>
          </Form>
        </Dialog>
      )}
    </section>
  );
}
export function Calendar() {
  const tasks = usePages<Task>("/calendar");
  const [month, M] = useState(
      () => new Date(new Date().getFullYear(), new Date().getMonth(), 1),
    ),
    [mode, V] = useState("Agenda");
  const pref =
    month.getFullYear() + "-" + String(month.getMonth() + 1).padStart(2, "0");
  const list = (tasks.data || [])
    .filter((t) => t.dueDate?.startsWith(pref))
    .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
  return (
    <section className="page">
      <h1>Calendar</h1>
      <div className="calControls">
        <IconBtn
          label="Previous month"
          name="back"
          onClick={() =>
            M(new Date(month.getFullYear(), month.getMonth() - 1, 1))
          }
        />
        <strong>
          {month.toLocaleDateString("en", { month: "long", year: "numeric" })}
        </strong>
        <IconBtn
          label="Next month"
          name="arrow"
          onClick={() =>
            M(new Date(month.getFullYear(), month.getMonth() + 1, 1))
          }
        />
        <select
          aria-label="Calendar view"
          value={mode}
          onChange={(e) => V(e.target.value)}
        >
          <option>Agenda</option>
          <option>Month</option>
        </select>
      </div>
      {tasks.isPending ? (
        <Notice>Loading calendar…</Notice>
      ) : tasks.isError ? (
        <ErrorBox e={tasks.error} />
      ) : mode === "Agenda" ? (
        <TaskTable tasks={list} />
      ) : (
        <div className="month">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((x) => (
            <strong key={x}>{x}</strong>
          ))}
          {Array.from({ length: month.getDay() }, (_, i) => (
            <div key={"blank" + i} />
          ))}
          {Array.from(
            {
              length: new Date(
                month.getFullYear(),
                month.getMonth() + 1,
                0,
              ).getDate(),
            },
            (_, i) => (
              <div key={i}>
                <b>{i + 1}</b>
                {list
                  .filter((t) => Number(t.dueDate?.slice(8, 10)) === i + 1)
                  .map((t) => (
                    <Link key={t.id} to={"/tasks/" + id(t.id)}>
                      {t.title}
                    </Link>
                  ))}
              </div>
            ),
          )}
        </div>
      )}
      {tasks.hasNextPage && (
        <button
          disabled={tasks.isFetchingNextPage}
          onClick={() => void tasks.fetchNextPage()}
        >
          Load more calendar tasks
        </button>
      )}
    </section>
  );
}
