import { useState } from "react";
import { useList, useWrite, useApp, value } from "./workspace";
import { id, friendly } from "./api";
import { Dialog, Field, Form, Notice } from "./ui";
import { personName, type Person } from "./types";
export function TeamTools({ pid }: { pid: string }) {
  const [mode, M] = useState(""),
    [steps, S] = useState([{ agentId: "", instructions: "" }]);
  const { workspace, notify } = useApp();
  const write = useWrite(),
    team = useList<{ employees: Person[]; agents: Person[] }>(
      "/projects/" + id(pid) + "/team",
    ),
    people = useList<Person[]>("/employees", mode === "add"),
    agents = useList<Person[]>("/agents", mode === "add"),
    workflows = useList<{ id: string; name: string }[]>(
      "/projects/" + id(pid) + "/workflows",
    );
  const admin = ["admin", "owner"].includes(workspace.role.toLowerCase());
  if (!admin) return null;
  const availableUsers = (people.data || []).filter(
      (p) => p.userId && !team.data?.employees.some((x) => x.id === p.id),
    ),
    availableAgents = (agents.data || []).filter(
      (p) =>
        p.status === "active" && !team.data?.agents.some((x) => x.id === p.id),
    );
  return (
    <>
      <div className="toolRow">
        <button onClick={() => M("add")}>Add to team</button>
        <button onClick={() => M("workflow")}>New workflow</button>
      </div>
      {workflows.data?.length ? (
        <p className="subtle">
          Workflows: {workflows.data.map((w) => w.name).join(", ")}
        </p>
      ) : null}
      {mode === "add" && (
        <Dialog title="Add to project" close={() => M("")}>
          <Form
            save="Add to team"
            onClose={() => M("")}
            onSave={async (f) => {
              const [k, i] = value(f, "who").split(":");
              await write(
                "/projects/" +
                  id(pid) +
                  (k === "user" ? "/members" : "/agents"),
                k === "user" ? { userId: i } : { agentId: i },
              );
              notify("Team updated");
            }}
          >
            <Field label="Person or AI agent">
              <select name="who" required>
                <option value="">Choose a member</option>
                {availableUsers.map((p) => (
                  <option key={p.id} value={"user:" + p.userId}>
                    {personName(p)}
                  </option>
                ))}
                {availableAgents.map((p) => (
                  <option key={p.id} value={"agent:" + p.id}>
                    {personName(p)}
                  </option>
                ))}
              </select>
            </Field>
            {!availableUsers.length && !availableAgents.length && (
              <Notice>No unassigned workspace members are available.</Notice>
            )}
          </Form>
        </Dialog>
      )}
      {mode === "workflow" && (
        <Dialog title="New workflow" close={() => M("")}>
          <Form
            save="Create workflow"
            onClose={() => M("")}
            onSave={async (f) => {
              await write("/projects/" + id(pid) + "/workflows", {
                name: value(f, "name"),
                steps: steps.map((s) => ({ ...s, requiresReview: true })),
              });
              S([{ agentId: "", instructions: "" }]);
              notify("Workflow created");
            }}
          >
            <Field label="Workflow name">
              <input name="name" required maxLength={120} />
            </Field>
            {steps.map((step, i) => (
              <fieldset key={i}>
                <legend>Step {i + 1}</legend>
                <Field label="AI agent">
                  <select
                    required
                    value={step.agentId}
                    onChange={(e) =>
                      S((all) =>
                        all.map((v, j) =>
                          j === i ? { ...v, agentId: e.target.value } : v,
                        ),
                      )
                    }
                  >
                    <option value="">Choose a project agent</option>
                    {(team.data?.agents || [])
                      .filter((a) => a.status === "active")
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {personName(a)}
                        </option>
                      ))}
                  </select>
                </Field>
                <Field label="Instructions for this step">
                  <textarea
                    required
                    maxLength={1500}
                    value={step.instructions}
                    onChange={(e) =>
                      S((all) =>
                        all.map((v, j) =>
                          j === i ? { ...v, instructions: e.target.value } : v,
                        ),
                      )
                    }
                  />
                </Field>
                {steps.length > 1 && (
                  <button
                    type="button"
                    onClick={() => S((all) => all.filter((_, j) => j !== i))}
                  >
                    Remove step
                  </button>
                )}
              </fieldset>
            ))}
            <p>Each step pauses for human review.</p>
            {steps.length < 8 && (
              <button
                type="button"
                onClick={() =>
                  S((all) => [...all, { agentId: "", instructions: "" }])
                }
              >
                Add step
              </button>
            )}
          </Form>
        </Dialog>
      )}
    </>
  );
}
