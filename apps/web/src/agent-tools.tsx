import { useState } from "react";
import { Link } from "react-router-dom";
import { useApp, useList, useWrite, label, value } from "./workspace";
import { Dialog, Field, Form, Notice } from "./ui";
import { id, friendly } from "./api";
export const AGENT_TOOLS = [
  "read_project_context",
  "read_approved_sources",
  "propose_subtasks",
  "write_draft",
  "save_version",
  "request_review",
];
type Version = {
  id: string;
  version: number;
  instructions: string;
  model: string;
  approvalPolicy: string;
  dailyTokenLimit: number;
  tools?: string[];
  createdAt: string;
};
type History = {
  id: string;
  taskId: string;
  status: string;
  createdAt: string;
};
export function AgentTools({ aid }: { aid: string }) {
  const { api, notify } = useApp(),
    write = useWrite(),
    [panel, P] = useState("");
  const versions = useList<Version[]>(
      "/agents/" + id(aid) + "/versions",
      panel === "versions" && !api.isDemo,
    ),
    runs = useList<History[]>(
      "/agents/" + id(aid) + "/runs",
      panel === "history" && !api.isDemo,
    );
  const v = versions.data?.[0];
  if (api.isDemo)
    return (
      <Notice>
        Demo agent. Live inference and version administration require the
        signed-in API.
      </Notice>
    );
  return (
    <>
      <div className="toolRow">
        <button type="button" onClick={() => P("versions")}>
          Configuration versions
        </button>
        <button type="button" onClick={() => P("history")}>
          Run history
        </button>
      </div>
      {panel === "versions" && (
        <Dialog title="New configuration version" close={() => P("")}>
          {versions.isPending ? (
            <Notice>Loading versions…</Notice>
          ) : versions.error ? (
            <p role="alert">{friendly(versions.error)}</p>
          ) : v ? (
            <Form
              save="Create new version"
              onClose={() => P("")}
              onSave={async (f) => {
                await write("/agents/" + id(aid) + "/versions", {
                  expectedVersion: v.version,
                  instructions: value(f, "instructions"),
                  model: value(f, "model"),
                  tools: f.getAll("tools"),
                  dailyTokenLimit: Number(value(f, "budget")),
                  approvalPolicy: value(f, "approval"),
                });
                notify("New agent version saved");
              }}
            >
              <p>
                Current version {v.version}. The next version applies only to
                future runs.
              </p>
              <Field label="Instructions">
                <textarea
                  required
                  name="instructions"
                  defaultValue={v.instructions}
                  maxLength={2000}
                />
              </Field>
              <Field label="Model">
                <select name="model" defaultValue={v.model}>
                  <option value="qwen3:8b">Qwen3 8B · local Ollama</option>
                  <option value="z-ai/glm-5.3:free">GLM 5.3 (OpenRouter free)</option>
                  <option value="@cf/mistralai/mistral-small-3.1-24b-instruct">
                    Mistral Small · Workers AI
                  </option>
                </select>
              </Field>
              <Field label="Review policy">
                <select name="approval" defaultValue={v.approvalPolicy}>
                  <option value="human_review">Human review</option>
                  <option value="internal_handoff">Internal handoffs</option>
                </select>
              </Field>
              <Field label="Daily token ceiling">
                <input
                  type="number"
                  name="budget"
                  min="0"
                  max="100000"
                  defaultValue={v.dailyTokenLimit}
                  required
                />
              </Field>
              <fieldset>
                <legend>Tools permitted in the new version</legend>
                {AGENT_TOOLS.map((t) => (
                  <label key={t} className="checkLine">
                    <input
                      type="checkbox"
                      name="tools"
                      value={t}
                      defaultChecked={v.tools?.includes(t) || false}
                    />
                    {label(t)}
                  </label>
                ))}
              </fieldset>
              <p>Only explicitly selected tools will be enabled.</p>
            </Form>
          ) : (
            <Notice>No configuration version is available.</Notice>
          )}
        </Dialog>
      )}
      {panel === "history" && (
        <Dialog title="Agent run history" close={() => P("")}>
          {runs.isPending ? (
            <Notice>Loading runs…</Notice>
          ) : runs.error ? (
            <p role="alert">{friendly(runs.error)}</p>
          ) : runs.data?.length ? (
            <div>
              {runs.data.map((r) => (
                <div key={r.id} className="settingLine">
                  <span>
                    {label(r.status)}
                    <small>{new Date(r.createdAt).toLocaleString()}</small>
                  </span>
                  {r.taskId && (
                    <Link to={"/tasks/" + id(r.taskId)}>Open task</Link>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <Notice>No runs to show.</Notice>
          )}
        </Dialog>
      )}
    </>
  );
}
