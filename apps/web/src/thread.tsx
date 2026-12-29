import { useState, useEffect, useRef } from "react";
import { Link, useParams, useNavigate, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  useApp,
  useWrite,
  useList,
  label,
  safeStore,
  value,
} from "./workspace";
import { id, attachmentText, formatDate, friendly, isDone } from "./api";
import { Icon, IconBtn, Notice, Field, Dialog, Form } from "./ui";
import {
  personName,
  type Task,
  type Project,
  type Message,
  type Run,
  type Person,
} from "./types";
type Output = {
  id: string;
  title: string;
  versionId: string;
  version: number;
  body: string;
  sourceRefs?: unknown[];
  createdAt?: string;
};
type Attachment = {
  id: string;
  filename: string;
  sizeBytes?: number;
  approvedAt?: string;
};
function OutputBody({ s }: { s: string }) {
  return (
    <div className="messageText">
      {s.split(/\n\s*\n/).map((p, i) => (
        <p key={i}>{p}</p>
      ))}
    </div>
  );
}
import { TaskEditor } from "./work";
function Evidence({ items }: { items: unknown[] }) {
  const ok = items.filter(
    (
      v,
    ): v is {
      claim: string;
      citations: { sourceId: string; quote: string }[];
    } =>
      typeof v === "object" &&
      v !== null &&
      "claim" in v &&
      typeof v.claim === "string" &&
      "citations" in v &&
      Array.isArray(v.citations) &&
      v.citations.every(
        (c) =>
          typeof c === "object" &&
          c !== null &&
          typeof c.sourceId === "string" &&
          typeof c.quote === "string",
      ),
  );
  return ok.length ? (
    <details className="evidence">
      <summary>Source evidence</summary>
      {ok.map((f, i) => (
        <section key={i}>
          <h4>{f.claim}</h4>
          {f.citations.map((c, j) => (
            <blockquote key={j}>
              {c.quote}
              <cite>Source {c.sourceId}</cite>
            </blockquote>
          ))}
        </section>
      ))}
    </details>
  ) : null;
}
export function TaskThread() {
  const [proposedTask, Propose] = useState("");
  const loc = useLocation();
  const from =
    typeof loc.state?.from === "string" &&
    /^\/projects(?:\/[^/?#]*)?(?:\?[^#]*)?$/.test(loc.state.from)
      ? loc.state.from
      : null;
  const { tid = "" } = useParams(),
    { projects, api, notify, session, workspace } = useApp(),
    nav = useNavigate(),
    write = useWrite();
  const path = "/tasks/" + id(tid),
    q = useList<Task>(path),
    messages = useList<Message[]>(path + "/messages"),
    versions = useList<Output[]>(path + "/deliverables");
  const t = q.data,
    outputs = versions.data || [];
  const p = projects.find((x) => x.id === t?.projectId),
    [modal, M] = useState(""),
    [review, R] = useState<Output | null>(null),
    [draft, D] = useState(""),
    [file, F] = useState<File | null>(null),
    [busy, B] = useState(false),
    [err, E] = useState(""),
    [runId, RunId] = useState("");
  const [brief, Brief] = useState(""),
    [sourceIds, Sources] = useState<string[]>([]),
    [workflowId, Workflow] = useState("");
  const attachmentOptions = useList<(Attachment & { approvedAt?: string })[]>(
    path + "/attachments",
    modal === "run",
  );
  const workflowOptions = useList<{ id: string; name: string }[]>(
    "/projects/" + id(t?.projectId || "") + "/workflows",
    modal === "run" && !!t,
  );
  const [pendingReview, PR] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null),
    bottom = useRef<HTMLDivElement>(null),
    scroll = useRef<HTMLDivElement>(null),
    nearBottom = useRef(true),
    idem = useRef("");
  const dkey =
    "orchestra:draft:" + session.user.id + ":" + workspace.id + ":" + tid;
  useEffect(() => {
    D(sessionStorage.getItem(dkey) || "");
    RunId(sessionStorage.getItem(dkey + ":run") || "");
    M("");
    F(null);
    E("");
    PR([]);
    idem.current = "";
    nearBottom.current = true;
  }, [dkey]);
  const run = useQuery({
    queryKey: ["tenant", session.user.id, workspace.id, "run", runId],
    enabled: !!runId,
    queryFn: () =>
      api.send<Run>("/workspaces/" + id(workspace.id) + "/runs/" + id(runId)),
    refetchInterval: (query) =>
      ["queued", "running"].includes(query.state.data?.status || "queued")
        ? 4000
        : false,
    retry: false,
  });
  useEffect(() => {
    if (run.data && !["queued", "running"].includes(run.data.status)) {
      void versions.refetch();
      void messages.refetch();
    }
  }, [run.data?.status]);
  useEffect(() => {
    if (nearBottom.current)
      bottom.current?.scrollIntoView({ block: "nearest" });
  }, [messages.data?.length, outputs.length]);
  if (!t)
    return (
      <Notice>
        {q.isPending
          ? "Opening task…"
          : q.error
            ? friendly(q.error)
            : "Task unavailable."}
      </Notice>
    );
  async function send() {
    if (busy || (!draft.trim() && !file)) return;
    B(true);
    E("");
    try {
      if (file) {
        await write(path + "/attachments", {
          filename: file.name,
          content: await attachmentText(file),
        });
        F(null);
      }
      if (draft.trim()) {
        if (!idem.current) idem.current = crypto.randomUUID();
        await api.send("/workspaces/" + id(workspace.id) + path + "/messages", {
          method: "POST",
          body: { content: draft.trim() },
          idem: idem.current,
        });
        idem.current = "";
        D("");
        sessionStorage.removeItem(dkey);
        nearBottom.current = true;
        await messages.refetch();
      }
      if (t?.assignee?.type === "agent" && draft.trim()) {
        Brief(draft.trim());
        M("run");
      }
    } catch (e) {
      E(friendly(e));
    } finally {
      B(false);
    }
  }
  async function start() {
    if (busy) return;
    B(true);
    E("");
    try {
      if (!idem.current) idem.current = crypto.randomUUID();
      const v = await api.send<{ id?: string; runId?: string }>(
        "/workspaces/" + id(workspace.id) + path + "/runs",
        {
          method: "POST",
          body: {
            brief: brief.trim(),
            sourceIds,
            ...(workflowId ? { workflowId } : {}),
          },
          idem: idem.current,
        },
      );
      const rid = v.runId || v.id;
      if (!rid)
        throw new Error("No run ID returned. Check activity before retrying.");
      idem.current = "";
      RunId(rid);
      safeStore(sessionStorage, dkey + ":run", rid);
      M("");
    } catch (e) {
      E(friendly(e));
    } finally {
      B(false);
    }
  }
  const assignee = t.assignee?.name || "team",
    short = assignee.replace(/\s+AI$/i, "");
  return (
    <section className="thread">
      <div
        className="threadScroll"
        ref={scroll}
        onScroll={(e) => {
          const n = e.currentTarget;
          nearBottom.current =
            n.scrollHeight - n.scrollTop - n.clientHeight < 96;
        }}
      >
        <Link className="backLink" to={from || "/projects/" + id(t.projectId)}>
          <Icon name="back" size={18} />
          {p?.name || "Project"}
        </Link>
        <div className="threadHeading">
          <h1>
            <button
              className="titleBtn"
              title="Task details and actions"
              onClick={() => M("details")}
            >
              {t.title}
            </button>
          </h1>
          <button className="desktopOnly" onClick={() => M("details")}>
            Task details
          </button>
        </div>
        {t.description && <p className="taskDesc">{t.description}</p>}
        <div
          className="conversation"
          role="region"
          aria-label="Task conversation"
        >
          {messages.isPending ? (
            <Notice>Loading conversation…</Notice>
          ) : messages.error ? (
            <p role="alert">{friendly(messages.error)}</p>
          ) : (
            (messages.data || [])
              .filter(
                (m) =>
                  !(
                    m.authorType === "agent" &&
                    outputs.some((o) => o.body === m.content)
                  ),
              )
              .map((m) => (
                <div
                  key={m.id}
                  className={
                    m.authorType === "agent" ||
                    m.role === "assistant" ||
                    !!m.authorAgentId
                      ? "fromAgent"
                      : "fromPerson"
                  }
                >
                  {(m.authorType === "agent" ||
                    m.role === "assistant" ||
                    !!m.authorAgentId) && (
                    <div className="agentByline">
                      <Icon name="bird" size={34} />
                      <strong>{m.authorName || assignee}</strong>
                    </div>
                  )}
                  <OutputBody s={m.content} />
                </div>
              ))
          )}
          {versions.error && <p role="alert">{friendly(versions.error)}</p>}
          {outputs.map((o) => (
            <article className="fromAgent" key={o.versionId}>
              <div className="agentByline">
                <Icon name="bird" size={34} />
                <strong>{assignee}</strong>
              </div>
              <h3>{o.title}</h3>
              <OutputBody s={o.body} />
              <Evidence items={o.sourceRefs || []} />
              <button
                className="reviewLink"
                disabled={pendingReview.includes(o.versionId)}
                onClick={() => R(o)}
              >
                {pendingReview.includes(o.versionId)
                  ? "Sent for review"
                  : "Send for review"}{" "}
                <Icon name="arrow" size={21} />
              </button>
            </article>
          ))}
          {messages.isSuccess &&
            versions.isSuccess &&
            !messages.data?.length &&
            !outputs.length && (
              <Notice>No messages yet. Add a brief or a comment below.</Notice>
            )}
          {runId && (
            <div className="runStatus" aria-live="polite">
              Run:{" "}
              {run.error
                ? friendly(run.error)
                : label(run.data?.status || "loading")}
              {(run.data?.error || run.data?.errorCode) && (
                <p>{label(run.data.error || run.data.errorCode || "")}</p>
              )}
              {run.data?.proposals?.map((p, i) => (
                <div key={i} className="settingLine">
                  <span>
                    {p.title}
                    <small>
                      Suggested assignee: {p.requestedName} (
                      {label(p.resolution)})
                      {p.dependsOnIndices?.length
                        ? " · Depends on suggestion " +
                          p.dependsOnIndices.map((v) => v + 1).join(", ")
                        : ""}
                    </small>
                  </span>
                  <button
                    onClick={() =>
                      Propose("Assign " + p.title + " to " + p.requestedName)
                    }
                  >
                    Review proposal
                  </button>
                </div>
              ))}
              {run.data?.handoffPlan?.steps?.length ? (
                <p>
                  Suggested handoff order:{" "}
                  {run.data.handoffPlan.steps.map((s) => s.brief).join(" → ")}.
                  Nothing has been assigned automatically.
                </p>
              ) : null}
              {run.data && ["running", "queued"].includes(run.data.status) && (
                <button
                  onClick={async () => {
                    try {
                      await write("/runs/" + id(runId) + "/cancel");
                      await run.refetch();
                    } catch (x) {
                      E(friendly(x));
                    }
                  }}
                >
                  Cancel run
                </button>
              )}
              {run.data?.status === "failed" && (
                <button
                  onClick={async () => {
                    try {
                      await write("/runs/" + id(runId) + "/retry");
                      await run.refetch();
                    } catch (x) {
                      E(friendly(x));
                    }
                  }}
                >
                  Retry run
                </button>
              )}
            </div>
          )}
          {proposedTask && (
            <TaskEditor
              initial={proposedTask}
              projectId={t.projectId}
              close={() => Propose("")}
            />
          )}
          <div ref={bottom} />
        </div>
      </div>
      <div className="threadComposer">
        {err && (
          <p role="alert" className="error">
            {err}
          </p>
        )}
        {file && (
          <div className="attachmentChip">
            {file.name}
            <IconBtn
              label="Remove attachment"
              name="x"
              onClick={() => F(null)}
            />
          </div>
        )}
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <IconBtn
            label="Attach context file"
            name="plus"
            onClick={() => fileRef.current?.click()}
          />
          <input
            hidden
            ref={fileRef}
            type="file"
            accept=".md,.txt"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f)
                try {
                  await attachmentText(f);
                  F(f);
                } catch (x) {
                  E(friendly(x));
                }
            }}
          />
          <textarea
            rows={1}
            value={draft}
            maxLength={8000}
            onChange={(e) => {
              D(e.target.value);
              idem.current = "";
              safeStore(sessionStorage, dkey, e.target.value);
              e.target.style.height = "auto";
              e.target.style.height =
                Math.min(120, e.target.scrollHeight) + "px";
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder={"Message " + short}
            aria-label={"Message " + short}
          />
          <button
            type="submit"
            className="iconBtn"
            aria-label="Send message"
            disabled={busy || (!draft.trim() && !file)}
          >
            <Icon name="send" />
          </button>
        </form>
      </div>
      {modal === "details" && (
        <TaskDetail
          t={t}
          close={() => M("")}
          run={() => {
            Brief(t.description || t.title);
            M("run");
          }}
        />
      )}{" "}
      {modal === "run" && (
        <Dialog
          title={"Start a run with " + assignee + "?"}
          close={() => M("")}
        >
          <Field label="Run brief">
            <textarea
              value={brief}
              maxLength={4000}
              onChange={(e) => {
                Brief(e.target.value);
                idem.current = "";
              }}
            />
          </Field>
          <Field label="Workflow">
            <select
              value={workflowId}
              onChange={(e) => {
                Workflow(e.target.value);
                idem.current = "";
              }}
            >
              <option value="">Single agent</option>
              {(workflowOptions.data || []).map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </Field>
          {!!attachmentOptions.data?.some((s) => s.approvedAt) && (
            <fieldset>
              <legend>Approved sources</legend>
              {attachmentOptions.data
                .filter((s) => s.approvedAt)
                .map((s) => (
                  <label className="checkLine" key={s.id}>
                    <input
                      type="checkbox"
                      checked={sourceIds.includes(s.id)}
                      onChange={(e) => {
                        Sources((old) =>
                          e.target.checked
                            ? [...old, s.id]
                            : old.filter((v) => v !== s.id),
                        );
                        idem.current = "";
                      }}
                    />
                    {s.filename}
                  </label>
                ))}
            </fieldset>
          )}
          <p>
            This uses the agent’s configured model and budget. Outputs remain
            internal until reviewed.
          </p>
          {err && <p role="alert">{err}</p>}
          <div className="formActions">
            <button onClick={() => M("")}>Not now</button>
            <button
              className="primary"
              onClick={start}
              disabled={busy || !brief.trim()}
            >
              Start run
            </button>
          </div>
        </Dialog>
      )}
      {review && (
        <ReviewDialog
          out={review}
          pid={t.projectId}
          close={() => R(null)}
          success={() => {
            PR((a) => [...a, review.versionId]);
            notify("Sent for review");
          }}
        />
      )}
    </section>
  );
}
function ReviewDialog({
  out,
  pid,
  close,
  success,
}: {
  out: Output;
  pid: string;
  close: () => void;
  success: () => void;
}) {
  const write = useWrite();
  const team = useList<{ employees: Person[]; agents: Person[] }>(
    "/projects/" + id(pid) + "/team",
  );
  return (
    <Dialog title="Send for review" close={close}>
      <p>
        {out.title}, version {out.version}. This creates an internal review, not
        an email.
      </p>
      <Form
        save="Request review"
        onClose={close}
        onSave={async (f) => {
          const rid = value(f, "reviewerId");
          await write(
            "/deliverable-versions/" + id(out.versionId) + "/reviews",
            rid ? { reviewerId: rid } : {},
          );
          success();
        }}
      >
        <Field label="Reviewer">
          <select name="reviewerId">
            <option value="">Assigned reviewer</option>
            {(team.data?.employees || []).map((e) => (
              <option key={e.id} value={e.userId || ""} disabled={!e.userId}>
                {personName(e)}
              </option>
            ))}
          </select>
        </Field>
      </Form>
    </Dialog>
  );
}
function TaskDetail({
  t,
  close,
  run,
}: {
  t: Task;
  close: () => void;
  run: () => void;
}) {
  const write = useWrite(),
    team = useList<{ employees: Person[]; agents: Person[] }>(
      "/projects/" + id(t.projectId) + "/team",
    ),
    attachments = useList<Attachment[]>("/tasks/" + id(t.id) + "/attachments"),
    { workspace } = useApp();
  const [expectedVersion] = useState(t.version);
  const [mode, M] = useState("details");
  const other = useList<Task[]>(
    "/projects/" + id(t.projectId) + "/tasks",
    mode === "dependency",
  );
  return (
    <Dialog
      title={mode === "assign" ? "Reassign task" : "Task details"}
      close={close}
    >
      {mode === "assign" ? (
        <Form
          onClose={close}
          save="Confirm assignment"
          onSave={async (f) => {
            const [kind, i] = value(f, "who").split(":");
            await write("/tasks/" + id(t.id) + "/assignments", {
              expectedVersion,
              ...(i
                ? { [kind === "agent" ? "agentId" : "employeeId"]: i }
                : {}),
            });
          }}
        >
          <Field label="New assignee">
            <select
              name="who"
              defaultValue={
                t.assignee ? t.assignee.type + ":" + t.assignee.id : ""
              }
            >
              <option value="">Unassigned</option>
              {(team.data?.employees || []).map((p) => (
                <option key={p.id} value={"employee:" + p.id}>
                  {personName(p)}
                </option>
              ))}
              {(team.data?.agents || []).map((p) => (
                <option key={p.id} value={"agent:" + p.id}>
                  {personName(p)}
                </option>
              ))}
            </select>
          </Field>
        </Form>
      ) : mode === "dependency" ? (
        <Form
          onClose={close}
          save="Add dependency"
          onSave={async (f) => {
            await write("/tasks/" + id(t.id) + "/dependencies", {
              dependsOnId: value(f, "dependency"),
              expectedVersion,
            });
          }}
        >
          <Field label="Must be completed first">
            <select required name="dependency">
              <option value="">Choose a project task</option>
              {(other.data || [])
                .filter((x) => x.id !== t.id)
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.title}
                  </option>
                ))}
            </select>
          </Field>
        </Form>
      ) : (
        <>
          <Form
            onClose={close}
            save="Save changes"
            onSave={async (f) => {
              const edited: Record<string, unknown> = {};
              const original: Record<string, string> = {
                title: t.title,
                description: t.description || "",
                dueDate: t.dueDate?.slice(0, 10) || "",
                priority: t.priority || "normal",
                status: t.status,
              };
              for (const key of Object.keys(original)) {
                const next = value(f, key);
                if (next !== original[key])
                  edited[key] = key === "dueDate" && !next ? null : next;
              }
              const reviewer = value(f, "reviewerId");
              if (reviewer && reviewer !== t.reviewerId)
                edited.reviewerId = reviewer;
              if (Object.keys(edited).length)
                await write(
                  "/tasks/" + id(t.id),
                  { expectedVersion, ...edited },
                  "PATCH",
                );
            }}
          >
            <Field label="Task title">
              <input
                defaultValue={t.title}
                name="title"
                required
                maxLength={200}
              />
            </Field>
            <Field label="Description">
              <textarea
                defaultValue={t.description || ""}
                name="description"
                maxLength={8000}
              />
            </Field>
            {!t.reviewerId && (
              <Field label="Human reviewer">
                <select name="reviewerId">
                  <option value="">No reviewer</option>
                  {(team.data?.employees || [])
                    .filter((e) => e.userId)
                    .map((e) => (
                      <option key={e.id} value={e.userId}>
                        {personName(e)}
                      </option>
                    ))}
                </select>
              </Field>
            )}
            <Field label="Due date">
              <input
                type="date"
                name="dueDate"
                defaultValue={t.dueDate?.slice(0, 10) || ""}
              />
            </Field>
            <div className="cols2">
              <Field label="Status">
                <select name="status" defaultValue={t.status}>
                  {["todo", "in_progress", "blocked", "in_review", "done"].map(
                    (x) => (
                      <option value={x} key={x}>
                        {label(x)}
                      </option>
                    ),
                  )}
                </select>
              </Field>
              <Field label="Priority">
                <select name="priority" defaultValue={t.priority || "normal"}>
                  {["low", "normal", "high", "urgent"].map((x) => (
                    <option key={x} value={x}>
                      {label(x)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </Form>
          <div className="choiceList">
            <button onClick={() => M("dependency")}>Add dependency</button>
            <button onClick={() => M("assign")}>
              Reassign {t.assignee?.name || "task"}
            </button>
            {t.assignee?.type === "agent" && (
              <button onClick={run}>Run {t.assignee.name}</button>
            )}
          </div>
          {!!attachments.data?.length && (
            <>
              <h3>Attachments</h3>
              {attachments.data.map((a) => (
                <p key={a.id}>
                  {!a.approvedAt && (
                    <button
                      onClick={async () => {
                        try {
                          await write("/attachments/" + id(a.id) + "/approve");
                          await attachments.refetch();
                        } catch (e) {
                          alert(friendly(e));
                        }
                      }}
                    >
                      Approve as source
                    </button>
                  )}{" "}
                  <a
                    href={
                      "/api/v1/workspaces/" +
                      id(workspace.id) +
                      "/attachments/" +
                      id(a.id)
                    }
                    download
                  >
                    {a.filename}
                  </a>
                </p>
              ))}
            </>
          )}
        </>
      )}
    </Dialog>
  );
}
