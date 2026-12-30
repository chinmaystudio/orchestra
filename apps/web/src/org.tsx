import { AgentTools, AGENT_TOOLS } from "./agent-tools";
import { SecuritySettings } from "./security-settings";
import { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useApp,
  useList,
  useWrite,
  value,
  label,
  cleanDrafts,
} from "./workspace";
import { personName, type Person, type Department, type Theme } from "./types";
import { Dialog, Form, Field, Icon, Notice, Avatar, Logo } from "./ui";
import { id, friendly, type Api } from "./api";
type Section = "employees" | "agents" | "departments";
type RecordData = Person & {
  active?: boolean;
  archivedAt?: string;
  supervisorId?: string;
  userId?: string;
  dailyTokenLimit?: number;
  startDate?: string;
};
const title = {
    employees: "Employees",
    agents: "AI agents",
    departments: "Departments",
  },
  singular = {
    employees: "employee",
    agents: "AI agent",
    departments: "department",
  };
const tools = AGENT_TOOLS;
export function Directory({ section }: { section: Section }) {
  const list = useList<RecordData[]>("/" + section),
    [q, Q] = useState(""),
    [params, SP] = useSearchParams(),
    [newItem, N] = useState(false);
  const { workspace } = useApp(),
    can = ["owner", "admin"].includes(workspace.role.toLowerCase()),
    selected = list.data?.find((x) => x.id === params.get("item"));
  useEffect(() => {
    Q("");
    N(false);
  }, [section]);
  return (
    <section className="page">
      <div className="sectionHead">
        <h1>{title[section]}</h1>
        {can && (
          <button className="primary" onClick={() => N(true)}>
            New {singular[section]}
          </button>
        )}
      </div>
      <input
        className="inlineSearch"
        placeholder={"Find " + title[section].toLowerCase()}
        aria-label={"Find " + title[section].toLowerCase()}
        value={q}
        onChange={(e) => Q(e.target.value)}
      />
      {list.isPending ? (
        <Notice>Loading directory…</Notice>
      ) : list.error ? (
        <p className="error" role="alert">
          {friendly(list.error)}
        </p>
      ) : (
        <div className="recordList">
          {(list.data || [])
            .filter((x) =>
              [personName(x), x.departmentName, x.title, x.employeeCode]
                .filter(Boolean)
                .join(" ")
                .toLowerCase()
                .includes(q.toLowerCase()),
            )
            .map((x) => (
              <button
                className="record"
                key={x.id}
                onClick={() => SP({ item: x.id })}
              >
                {section !== "departments" && (
                  <Avatar
                    name={personName(x)}
                    src={x.avatar}
                    agent={section === "agents"}
                  />
                )}
                <div>
                  <strong>{personName(x)}</strong>
                  <small>{x.departmentName || x.title || x.purpose}</small>
                </div>
                <small>
                  {x.archivedAt
                    ? "Archived"
                    : x.active === false
                      ? "Inactive"
                      : label(x.status || "")}
                </small>
              </button>
            ))}
          {!list.data?.length && (
            <Notice>Nothing in this directory yet.</Notice>
          )}
        </div>
      )}
      {(selected || newItem) && (
        <RecordEditor
          section={section}
          can={can}
          current={selected}
          close={() => {
            N(false);
            SP({}, { replace: true });
          }}
        />
      )}
    </section>
  );
}
function RecordEditor({
  section,
  can,
  current: c,
  close,
}: {
  section: Section;
  can: boolean;
  current?: RecordData;
  close: () => void;
}) {
  const write = useWrite(),
    depts = useList<Department[]>("/departments"),
    people = useList<RecordData[]>("/employees");
  const [action, A] = useState("edit");
  const heading = (c ? (can ? "Edit " : "") : "New ") + singular[section];
  const path = "/" + section + (c ? "/" + id(c.id) : "");
  const deptSelect = (name: string, required = true) => (
    <select
      name={name}
      required={required}
      defaultValue={c?.departmentId || ""}
    >
      <option value="">{required ? "Choose department" : "Unspecified"}</option>
      {(depts.data || []).map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}
        </option>
      ))}
    </select>
  );
  const personSelect = (
    name: string,
    required = true,
    options = people.data || [],
  ) => (
    <select name={name} required={required}>
      <option value="">{required ? "Choose employee" : "None"}</option>
      {options.map((p) => (
        <option key={p.id} value={p.id}>
          {personName(p)}
        </option>
      ))}
    </select>
  );
  return (
    <Dialog title={heading} close={close}>
      {!can && c ? (
        <>
          <h3>{personName(c)}</h3>
          <p>
            {c.departmentName} {c.title} {c.purpose}
          </p>
        </>
      ) : action === "transfer" && c ? (
        <Form
          onClose={close}
          save="Transfer employee"
          onSave={async (f) => {
            await write(path + "/transfers", {
              departmentId: value(f, "department"),
              effectiveDate: value(f, "date"),
            });
          }}
        >
          <Field label="New department">{deptSelect("department")}</Field>
          <Field label="Effective date">
            <input
              type="date"
              name="date"
              required
              max={new Date().toISOString().slice(0, 10)}
            />
          </Field>
        </Form>
      ) : action === "manager" && c ? (
        <Form
          onClose={close}
          save="Assign manager"
          onSave={async (f) => {
            await write(path + "/managers", {
              employeeId: value(f, "employee"),
            });
          }}
        >
          <Field label="Department employee">
            {personSelect(
              "employee",
              true,
              (people.data || []).filter((p) => p.departmentId === c.id),
            )}
          </Field>
        </Form>
      ) : (
        <>
          <Form
            onClose={close}
            save={c ? "Save changes" : "Create " + singular[section]}
            onSave={async (f) => {
              let b: Record<string, unknown> = {};
              if (section === "departments") {
                b = {
                  name: value(f, "name"),
                  ...(c ? { archived: value(f, "archived") === "yes" } : {}),
                };
              } else if (section === "employees") {
                b = {
                  displayName: value(f, "name"),
                  ...(value(f, "title") ? { title: value(f, "title") } : {}),
                  ...(c
                    ? { active: value(f, "active") === "yes" }
                    : {
                        employeeCode: value(f, "code"),
                        ...(value(f, "department")
                          ? { departmentId: value(f, "department") }
                          : {}),
                        ...(value(f, "start")
                          ? { startDate: value(f, "start") }
                          : {}),
                        ...(value(f, "manager")
                          ? { managerId: value(f, "manager") }
                          : {}),
                        ...(value(f, "userId")
                          ? { userId: value(f, "userId") }
                          : {}),
                      }),
                };
              } else {
                b = {
                  name: value(f, "name"),
                  purpose: value(f, "purpose"),
                  ...(c
                    ? { status: value(f, "status") }
                    : {
                        departmentId: value(f, "department"),
                        supervisorId: value(f, "supervisor"),
                        instructions: value(f, "instructions"),
                        model: value(f, "model"),
                        dailyTokenLimit: Number(value(f, "budget")),
                        tools: f.getAll("tools"),
                      }),
                };
              }
              await write(path, b, c ? "PATCH" : "POST");
            }}
          >
            <Field label="Name">
              <input
                name="name"
                defaultValue={c ? personName(c) : ""}
                autoFocus
                required
                maxLength={160}
              />
            </Field>
            {section === "departments" && c && (
              <Field label="State">
                <select
                  name="archived"
                  defaultValue={c.archivedAt ? "yes" : "no"}
                >
                  <option value="no">Active</option>
                  <option value="yes">Archived</option>
                </select>
              </Field>
            )}
            {section === "employees" && (
              <>
                <Field label="Job title">
                  <input
                    name="title"
                    defaultValue={c?.title || ""}
                    maxLength={160}
                  />
                </Field>
                {!c ? (
                  <>
                    <Field label="Employee code">
                      <input name="code" required maxLength={80} />
                    </Field>
                    <Field label="Department">
                      {deptSelect("department", false)}
                    </Field>
                    <Field label="Start date">
                      <input name="start" type="date" />
                    </Field>
                    <Field label="Reports to">
                      {personSelect("manager", false)}
                    </Field>
                    <Field label="Workspace member ID (optional)">
                      <input
                        name="userId"
                        placeholder="Linked login account UUID"
                      />
                    </Field>
                  </>
                ) : (
                  <Field label="Employment status">
                    <select
                      defaultValue={c.active === false ? "no" : "yes"}
                      name="active"
                    >
                      <option value="yes">Active</option>
                      <option value="no">Inactive</option>
                    </select>
                  </Field>
                )}
              </>
            )}
            {section === "agents" && (
              <>
                <Field label="Purpose">
                  <textarea
                    name="purpose"
                    required
                    maxLength={1000}
                    defaultValue={c?.purpose}
                  />
                </Field>
                {c ? (
                  <Field label="Status">
                    <select name="status" defaultValue={c.status || "active"}>
                      {["active", "paused", "archived"].map((s) => (
                        <option key={s} value={s}>
                          {label(s)}
                        </option>
                      ))}
                    </select>
                  </Field>
                ) : (
                  <>
                    <Field label="Department">{deptSelect("department")}</Field>
                    <Field label="Human supervisor">
                      {personSelect("supervisor")}
                    </Field>
                    <Field label="Instructions">
                      <textarea name="instructions" required maxLength={2000} />
                    </Field>
                    <Field label="Inference model">
                      <select name="model" defaultValue="z-ai/glm-5.3:free">
                        <option value="qwen3:8b">
                          Qwen3 8B · local Ollama
                        </option>
                        <option value="z-ai/glm-5.3:free">GLM 5.3 (OpenRouter free)</option>
                        <option value="@cf/mistralai/mistral-small-3.1-24b-instruct">
                          Mistral Small · Workers AI
                        </option>
                      </select>
                    </Field>
                    <Field label="Daily token ceiling">
                      <input
                        type="number"
                        name="budget"
                        min="0"
                        max="100000"
                        required
                        defaultValue="0"
                      />
                    </Field>
                    <fieldset>
                      <legend>Allowed tools</legend>
                      {tools.map((t) => (
                        <label className="checkLine" key={t}>
                          <input type="checkbox" name="tools" value={t} />
                          {label(t)}
                        </label>
                      ))}
                    </fieldset>
                  </>
                )}
              </>
            )}
          </Form>
          {c && section === "agents" && <AgentTools aid={c.id} />}{" "}
          {c && section === "employees" && (
            <button onClick={() => A("transfer")}>Transfer department</button>
          )}
          {c && section === "departments" && (
            <button onClick={() => A("manager")}>
              Assign department manager
            </button>
          )}
        </>
      )}
    </Dialog>
  );
}
type Invite = {
  id: string;
  email: string;
  role: string;
  expiresAt: string;
  acceptedAt?: string;
  revokedAt?: string;
};
type Device = {
  id: string;
  current: boolean;
  createdAt: string;
  lastSeenAt: string;
};
export function Settings() {
  const { workspace, session, api, notify, theme, setTheme } = useApp(),
    write = useWrite(),
    qc = useQueryClient(),
    admin = ["owner", "admin"].includes(workspace.role.toLowerCase());
  const [modal, M] = useState(""),
    [inviteLink, L] = useState(""),
    [selected, Sel] = useState<Invite | null>(null);
  const invites = useList<Invite[]>("/invitations", admin),
    devices = useQuery({
      queryKey: ["sessions", session.user.id],
      queryFn: () => api.send<Device[]>("/sessions"),
    });
  return (
    <section className="page">
      <h1>Settings</h1>
      <div className="settingLine">
        <div>
          <strong>Workspace</strong>
          <small>{label(workspace.role)}</small>
        </div>
        <span>{workspace.name}</span>
      </div>
      <div className="settingLine">
        <label htmlFor="appearance">Appearance</label>
        <select
          id="appearance"
          value={theme}
          onChange={(e) => setTheme(e.target.value as Theme)}
        >
          {["system", "light", "dark"].map((x) => (
            <option key={x} value={x}>
              {label(x)}
            </option>
          ))}
        </select>
      </div>
      <h2>Sessions</h2>
      {devices.isError ? (
        <p role="alert">{friendly(devices.error)}</p>
      ) : (
        <div>
          {(devices.data || []).map((d) => (
            <div className="settingLine" key={d.id}>
              <span>
                {d.current ? "This session" : "Other session"}
                <small>
                  Last seen {new Date(d.lastSeenAt).toLocaleString()}
                </small>
              </span>
              {!d.current && (
                <button
                  onClick={async () => {
                    try {
                      await api.send("/sessions/" + id(d.id), {
                        method: "DELETE",
                      });
                      await devices.refetch();
                    } catch (e) {
                      notify(friendly(e));
                    }
                  }}
                >
                  Revoke
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <p>
        <button onClick={() => M("revoke")}>Sign out all sessions</button>
      </p>
      {admin && (
        <>
          <div className="sectionHead">
            <h2>Invitations</h2>
            <button onClick={() => M("invite")}>Invite employee</button>
          </div>
          {invites.error ? (
            <p role="alert">{friendly(invites.error)}</p>
          ) : (
            <div>
              {(invites.data || []).map((i) => (
                <div className="settingLine" key={i.id}>
                  <span>
                    {i.email}
                    <small>
                      {i.role} ·{" "}
                      {i.revokedAt
                        ? "Revoked"
                        : i.acceptedAt
                          ? "Accepted"
                          : new Date(i.expiresAt) < new Date()
                            ? "Expired"
                            : "Expires " +
                              new Date(i.expiresAt).toLocaleDateString()}
                    </small>
                  </span>
                  {!i.revokedAt && !i.acceptedAt && (
                    <button onClick={() => Sel(i)}>Revoke</button>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
      <SecuritySettings />
      {modal === "invite" && (
        <Dialog
          title={inviteLink ? "Invitation link" : "Invite employee"}
          close={() => {
            M("");
            L("");
          }}
        >
          {inviteLink ? (
            <>
              <p>
                Share this link privately with the intended recipient. It
                expires in 24 hours.
              </p>
              <Field label="Private invite link">
                <input
                  readOnly
                  value={inviteLink}
                  onFocus={(e) => e.currentTarget.select()}
                />
              </Field>
              <button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(inviteLink);
                    notify("Link copied");
                  } catch {
                    notify("Select and copy the link above.");
                  }
                }}
              >
                Copy link
              </button>
            </>
          ) : (
            <Form
              save="Create invitation"
              onSave={async (f) => {
                const r = await write<{ invitationToken: string }>(
                  "/invitations",
                  { email: value(f, "email"), role: "employee" },
                );
                L(
                  window.location.origin +
                    "/invite#" +
                    encodeURIComponent(r.invitationToken),
                );
              }}
            >
              <Field label="Recipient’s email">
                <input type="email" name="email" required />
              </Field>
              <p>
                The recipient will be invited as an employee. No email is sent.
              </p>
            </Form>
          )}
        </Dialog>
      )}
      {selected && (
        <Dialog title="Revoke invitation?" close={() => Sel(null)}>
          <p>{selected.email} will no longer be able to use this invitation.</p>
          <Form
            save="Revoke invitation"
            onClose={() => Sel(null)}
            onSave={async () => {
              await write("/invitations/" + id(selected.id), {}, "DELETE");
            }}
          >
            {null}
          </Form>
        </Dialog>
      )}
      {modal === "revoke" && (
        <Dialog title="Sign out everywhere?" close={() => M("")}>
          <p>All active sessions, including this one, will end.</p>
          <Form
            save="Sign out everywhere"
            onSave={async () => {
              await api.send("/sessions/revoke-all", {
                method: "POST",
                body: {},
              });
              cleanDrafts();
              api.setCsrf("");
              qc.clear();
              location.assign("/");
            }}
          >
            {null}
          </Form>
        </Dialog>
      )}
    </section>
  );
}
export function Invitations({
  api,
  onSaved,
}: {
  api: Api;
  onSaved: () => void;
}) {
  const qc = useQueryClient();
  const [token] = useState(() => location.hash.slice(1));
  return (
    <main className="welcome">
      <Logo />
      <section>
        <h1>Workspace invitation</h1>
        {!token ? (
          <Notice>
            Reopen your original invitation link after signing in.
          </Notice>
        ) : (
          <Form
            save="Accept invitation"
            onSave={async () => {
              const r = await api.send<{ csrfToken: string }>(
                "/invitations/accept",
                { method: "POST", body: { invitationToken: token } },
              );
              api.setCsrf(r.csrfToken);
              history.replaceState(null, "", location.pathname);
              await qc.invalidateQueries({ queryKey: ["session"] });
              onSaved();
            }}
          >
            <p>
              Accept this single-use invitation with your signed-in account?
            </p>
          </Form>
        )}
      </section>
    </main>
  );
}
