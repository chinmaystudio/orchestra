import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useApp,
  cleanDrafts,
  useList,
  useWrite,
  label,
  value,
} from "./workspace";
import { Dialog, Field, Form, Notice } from "./ui";
import { friendly, id } from "./api";
type KeyRow = { id: string; createdAt: string };
type Member = {
  id?: string;
  userId: string;
  displayName?: string;
  name?: string;
  email?: string;
  role: string;
  status?: string;
};
type Audit = {
  id: string;
  type?: string;
  eventType?: string;
  createdAt: string;
};
type Usage = {
  day?: string;
  tokens?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  activeRuns?: number;
  dailyTokenLimit?: number;
};
export function SecuritySettings() {
  const { api, session, notify, workspace, projects } = useApp(),
    qc = useQueryClient(),
    write = useWrite(),
    [action, A] = useState(""),
    [codes, C] = useState<string[]>([]),
    [err, E] = useState(""),
    [member, M] = useState<Member | null>(null);
  const admin = ["admin", "owner"].includes(workspace.role.toLowerCase()),
    [panel, P] = useState("");
  const keys = useQuery({
    queryKey: ["keys", session.user.id],
    queryFn: () => api.send<KeyRow[]>("/passkeys"),
    enabled: !api.isDemo,
  });
  const members = useList<Member[]>(
      "/memberships",
      admin && panel === "members" && !api.isDemo,
    ),
    audit = useList<Audit[]>(
      "/audit",
      admin && panel === "audit" && !api.isDemo,
    ),
    usage = useList<Usage | Usage[]>(
      "/usage",
      admin && panel === "usage" && !api.isDemo,
    );
  const supported =
    typeof PublicKeyCredential !== "undefined" &&
    typeof PublicKeyCredential.parseCreationOptionsFromJSON === "function" &&
    typeof PublicKeyCredential.parseRequestOptionsFromJSON === "function" &&
    typeof PublicKeyCredential.prototype.toJSON === "function" &&
    isSecureContext;
  async function passkey(kind: "register" | "authenticate") {
    E("");
    if (!supported)
      throw new Error("Use a current browser with passkey support over HTTPS.");
    const prefix = "/passkeys/" + kind;
    let credential: Credential | null = null;
    if (kind === "register") {
      const options = await api.send<PublicKeyCredentialCreationOptionsJSON>(
        prefix + "/options",
        { method: "POST", body: {} },
      );
      credential = await navigator.credentials.create({
        publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options),
      });
    } else {
      const options = await api.send<PublicKeyCredentialRequestOptionsJSON>(
        prefix + "/options",
        { method: "POST", body: {} },
      );
      credential = await navigator.credentials.get({
        publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options),
      });
    }
    if (!(credential instanceof PublicKeyCredential))
      throw new Error("Passkey action was not completed.");
    await api.send(prefix + "/verify", {
      method: "POST",
      body: { response: credential.toJSON() },
    });
    await keys.refetch();
    notify(
      kind === "register"
        ? "Passkey registered"
        : "Recent verification confirmed",
    );
  }
  if (api.isDemo)
    return (
      <>
        <h2>Development data</h2>
        <p>
          This local preview uses synthetic fixtures only. Live sign-in,
          security administration and model inference are not simulated.
        </p>
      </>
    );
  return (
    <>
      <h2>Security</h2>
      {keys.error ? (
        <p role="alert">{friendly(keys.error)}</p>
      ) : (
        <p>
          {keys.isPending
            ? "Checking passkeys…"
            : keys.data?.length
              ? keys.data.length + " passkey(s) enrolled."
              : "No passkey enrolled."}
        </p>
      )}
      <div className="toolRow wrap">
        <button onClick={() => A("register")}>Add passkey</button>
        <button onClick={() => A("authenticate")}>Verify with passkey</button>
        <button onClick={() => A("rotate")}>Replace recovery codes</button>
        <button onClick={() => A("recover")}>Recover account access</button>
      </div>
      {err && (
        <p className="error" role="alert">
          {err}
        </p>
      )}
      {admin && (
        <>
          <h2>Workspace administration</h2>
          <div className="toolRow wrap">
            {[
              ["members", "Members"],
              ["audit", "Audit history"],
              ["usage", "Usage"],
              ["export", "Export tasks"],
            ].map(([k, name]) => (
              <button
                key={k}
                aria-pressed={panel === k}
                onClick={() => P(panel === k ? "" : k)}
              >
                {name}
              </button>
            ))}
          </div>
          {panel === "export" && (
            <Form
              save="Download private CSV"
              onSave={async (f) => {
                const pid = value(f, "project");
                const response = await fetch(
                  "/api/v1/workspaces/" + id(workspace.id) + "/exports/tasks",
                  {
                    method: "POST",
                    credentials: "same-origin",
                    redirect: "error",
                    cache: "no-store",
                    headers: {
                      "Content-Type": "application/json",
                      "X-CSRF-Token": session.csrfToken,
                    },
                    body: JSON.stringify({ projectId: pid }),
                  },
                );
                if (
                  !response.ok ||
                  !response.headers.get("content-type")?.startsWith("text/csv")
                )
                  throw new Error(
                    "Export unavailable. Verify with your passkey and check your project permissions.",
                  );
                const url = URL.createObjectURL(await response.blob());
                const a = document.createElement("a");
                a.href = url;
                a.download = "orchestra-tasks.csv";
                document.body.append(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 2000);
                notify("CSV downloaded");
              }}
            >
              <p>
                Downloads up to 1,000 authorized task records to this device.
                Verify with a passkey first.
              </p>
              <Field label="Project to export">
                <select name="project" required>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
            </Form>
          )}
          {panel === "members" && (
            <div>
              {members.error ? (
                <p role="alert">{friendly(members.error)}</p>
              ) : (
                (members.data || []).map((m) => (
                  <div key={m.userId} className="settingLine">
                    <span>
                      {m.displayName || m.name || m.email || m.userId}
                      <small>{label(m.role)}</small>
                    </span>
                    {workspace.role === "owner" &&
                      m.userId !== session.user.id && (
                        <button onClick={() => M(m)}>Manage access</button>
                      )}
                  </div>
                ))
              )}
            </div>
          )}
          {panel === "audit" && (
            <div>
              {audit.error ? (
                <p role="alert">{friendly(audit.error)}</p>
              ) : (
                (audit.data || []).map((a) => (
                  <div className="settingLine" key={a.id}>
                    <span>{a.eventType || a.type || "Workspace event"}</span>
                    <small>{new Date(a.createdAt).toLocaleString()}</small>
                  </div>
                ))
              )}
            </div>
          )}
          {panel === "usage" && (
            <div>
              {usage.error ? (
                <p role="alert">{friendly(usage.error)}</p>
              ) : usage.isPending ? (
                <Notice>Loading usage…</Notice>
              ) : Array.isArray(usage.data) ? (
                <div>
                  {usage.data.length === 0 ? (
                    <Notice>No recorded usage.</Notice>
                  ) : (
                    usage.data.map((r, i) => (
                      <div className="settingLine" key={i}>
                        <span>{r.day || "Recorded usage"}</span>
                        <span>
                          {r.totalTokens ??
                            r.tokens ??
                            (r.inputTokens || 0) + (r.outputTokens || 0)}{" "}
                          tokens
                        </span>
                      </div>
                    ))
                  )}
                </div>
              ) : (
                <div>
                  {Object.entries(usage.data || {})
                    .filter(
                      ([, v]) => typeof v === "number" || typeof v === "string",
                    )
                    .map(([k, v]) => (
                      <div className="settingLine" key={k}>
                        <span>{label(k.replace(/([A-Z])/g, " $1"))}</span>
                        <span>{String(v)}</span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
      {member && (
        <Dialog title="Manage member access" close={() => M(null)}>
          <p>
            This changes the member’s permissions. Recent passkey verification
            is required.
          </p>
          <Form
            save="Confirm role change"
            onClose={() => M(null)}
            onSave={async (f) => {
              await write(
                "/memberships/" + id(member.userId) + "/role",
                { role: value(f, "role") },
                "PATCH",
              );
            }}
          >
            <Field label="Role">
              <select defaultValue={member.role} name="role">
                {["employee", "manager", "admin"].map((k) => (
                  <option key={k} value={k}>
                    {label(k)}
                  </option>
                ))}
              </select>
            </Field>
          </Form>
          <hr />
          <Form
            save={
              member.status === "suspended"
                ? "Restore access"
                : "Suspend access"
            }
            onClose={() => M(null)}
            onSave={async (f) => {
              if (value(f, "confirm") !== "CONFIRM")
                throw new Error(
                  "Enter CONFIRM to change this member’s access.",
                );
              await write(
                "/memberships/" + id(member.userId) + "/status",
                {
                  status:
                    member.status === "suspended" ? "active" : "suspended",
                },
                "PATCH",
              );
            }}
          >
            <Field label="Type CONFIRM to change access">
              <input name="confirm" required autoComplete="off" />
            </Field>
          </Form>
          {workspace.role === "owner" &&
            member.status === "active" &&
            member.role !== "owner" && (
              <>
                <hr />
                <Form
                  save="Transfer ownership"
                  onSave={async (f) => {
                    if (value(f, "confirm") !== "transfer ownership")
                      throw new Error("Type transfer ownership exactly.");
                    await write("/ownership/transfer", {
                      targetUserId: member.userId,
                      confirmation: "transfer ownership",
                    });
                    cleanDrafts();
                    api.setCsrf("");
                    qc.clear();
                    location.assign("/");
                  }}
                >
                  <p>
                    This transfers ownership to{" "}
                    {member.displayName || member.userId} and signs both
                    accounts out.
                  </p>
                  <Field label="Type transfer ownership to confirm">
                    <input required name="confirm" autoComplete="off" />
                  </Field>
                </Form>
              </>
            )}
        </Dialog>
      )}
      {action && (
        <Dialog
          title={
            action === "register"
              ? "Add a passkey"
              : action === "authenticate"
                ? "Verify with passkey"
                : action === "recover"
                  ? "Recover account access"
                  : "Replace recovery codes"
          }
          close={() => {
            C([]);
            A("");
          }}
        >
          {codes.length ? (
            <>
              <p>Save these codes offline. They won’t be shown here again.</p>
              <ul>
                {codes.map((c, i) => (
                  <li key={i}>
                    <code>{c}</code>
                  </li>
                ))}
              </ul>
              <button
                onClick={() => {
                  C([]);
                  A("");
                }}
              >
                I saved the codes
              </button>
            </>
          ) : (
            <Form
              save={
                action === "rotate"
                  ? "Replace existing codes"
                  : action === "recover"
                    ? "Invalidate credentials and sign out"
                    : "Continue"
              }
              onSave={async (f) => {
                if (action === "register" || action === "authenticate") {
                  await passkey(action);
                  A("");
                }
                if (action === "rotate") {
                  const r = await api.send<{ codes: string[] }>(
                    "/passkeys/recovery/rotate",
                    { method: "POST", body: {} },
                  );
                  C(r.codes);
                }
                if (action === "recover") {
                  await api.send("/passkeys/recovery/recover", {
                    method: "POST",
                    body: { code: value(f, "code") },
                  });
                  cleanDrafts();
                  api.setCsrf("");
                  qc.clear();
                  location.assign("/");
                }
              }}
            >
              {action === "register" ? (
                <p>
                  Your browser will ask for a passkey. Orchestra never receives
                  your biometric data.
                </p>
              ) : action === "authenticate" ? (
                <p>Use a registered passkey to verify a privileged action.</p>
              ) : action === "rotate" ? (
                <p>
                  All older recovery codes will stop working. Verify with a
                  passkey before continuing.
                </p>
              ) : (
                <>
                  <p>
                    Using a recovery code invalidates old passkeys and recovery
                    codes and signs out every session.
                  </p>
                  <Field label="One-time recovery code">
                    <input
                      name="code"
                      type="password"
                      autoComplete="off"
                      required
                    />
                  </Field>
                </>
              )}
            </Form>
          )}
        </Dialog>
      )}
    </>
  );
}
