// Development-only synthetic fixtures; imported exclusively under import.meta.env.DEV.
import { ApiError, type Api, type RequestOptions } from "./api";
import {
  personName,
  type User,
  type Project,
  type Message,
  type Task,
  type Person,
  type Workspace,
  type Department,
  type Review,
  type Theme,
} from "./types";
const D = "orchestra:synthetic-demo:v1";
// Original local vector portraits drawn for the screenshot seed. No real people or external asset requests.
function portrait(female: boolean, color: string) {
  const skin = female ? "#c59273" : "#b9815d",
    hair = female ? "#32241e" : "#30221a";
  return (
    "data:image/svg+xml," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#e1dbd5"/><path d="M5 64q2-21 22-23h9q17 1 23 23" fill="' +
        color +
        '"/>' +
        (female
          ? '<path d="M14 52q-2-15-2-22C12 1 48-2 51 28l2 25-11-8-19 1z" fill="' +
            hair +
            '"/>'
          : "") +
        '<path d="M26 39v9l6 5 7-5-2-10" fill="' +
        skin +
        '"/><path d="M18 24c0-17 29-16 29 0l-2 10q-3 12-13 12-9 0-13-12z" fill="' +
        skin +
        '"/><path d="M17 27C10 10 24 5 30 7c15-4 23 6 17 22l-4-10c-5 0-11-5-12-6-2 4-7 6-12 8z" fill="' +
        hair +
        '"/><path d="M22 26q3-2 6 0m7 0q3-2 6 0m-13 9q4 3 8 0" stroke="#50372d" stroke-width="1.4" fill="none"/><path d="M32 26l-1.5 6 3 .3" stroke="#98684f" fill="none"/><circle cx="25" cy="27" r="1.1"/><circle cx="38" cy="27" r="1.1"/>' +
        (female
          ? ""
          : '<path d="M19 31q5 11 13 11 9 0 13-12-1 16-13 16-10 0-13-15" fill="' +
            hair +
            '"/>') +
        "</svg>",
    )
  );
}
const portraits = [
  portrait(false, "#262a31"),
  portrait(true, "#3e3636"),
  portrait(true, "#2e292c"),
];
const user: User = {
  id: "demo-owner",
  displayName: "Elena Moreno",
  email: "elena@example.test",
  picture: portrait(true, "#242427"),
};
const ws: Workspace = {
  id: "brightdesk-workspace",
  name: "BrightDesk",
  role: "owner",
};
const deptNames = [
  "Marketing",
  "Research",
  "HR",
  "Public Relations",
  "Social Media",
];
const seedDept: Department[] = deptNames.map((name, i) => ({
  id: "d" + i,
  name,
}));
const emps: Person[] = [
  ["Aarav Shah", "d1", "Research analyst"],
  ["Nisha Rao", "d2", "People lead"],
  ["Kavya Sen", "d4", "Social editor"],
].map(([name, departmentId, title], i) => ({
  id: "e" + i,
  name,
  displayName: name,
  departmentId,
  title,
  departmentName: deptNames[Number(departmentId.slice(1))],
  avatar: portraits[i],
  employeeCode: "EMP-00" + (i + 1),
  userId: "demo-u" + i,
}));
const ags: Person[] = [
  ["Mira AI", "d0"],
  ["Ellis AI", "d3"],
  ["Atlas AI", "d1"],
  ["Sage AI", "d2"],
  ["Echo AI", "d4"],
].map(([name, departmentId], i) => ({
  id: "a" + i,
  name,
  departmentId,
  departmentName: deptNames[Number(departmentId.slice(1))],
  status: "active",
  purpose: [
    "Draft marketing copy",
    "Draft press releases",
    "Compare approved sources",
    "Draft onboarding checklists",
    "Propose channel posts",
  ][i],
}));
const rows = [
  ["launch-email", "Draft the launch email", "a0", "2027-01-05"],
  ["faculty-feedback", "Review faculty feedback", "e0", "2027-01-05"],
  ["onboarding", "Prepare onboarding guide", "e1", "2027-01-06"],
  ["press-release", "Write the press release", "a1", "2027-01-07"],
  ["instagram", "Plan Instagram posts", "e2", "2027-01-08"],
  ["pilots", "Compare campus pilots", "a2", "2027-01-09"],
];
function assignee(v: Person) {
  return {
    type: (v.id.startsWith("a") ? "agent" : "employee") as "agent" | "employee",
    id: v.id,
    name: personName(v),
    avatar: v.avatar,
  };
}
const tasks: Task[] = rows.map(([id, title, who, dueDate]) => {
  const a = [...emps, ...ags].find((v) => v.id === who)!;
  return {
    id,
    title,
    projectId: "brightdesk",
    status: "todo",
    priority: "normal",
    version: 1,
    assignee: assignee(a),
    dueDate,
    departmentId: a.departmentId,
    departmentName: a.departmentName,
  };
});
interface State {
  user: User;
  theme: Theme;
  projects: Project[];
  employees: Person[];
  agents: Person[];
  departments: Department[];
  tasks: Task[];
  messages: Record<string, Message[]>;
  deliverables: Record<
    string,
    {
      id: string;
      title: string;
      body: string;
      version: number;
      versionId: string;
    }[]
  >;
  attachments: Record<
    string,
    { id: string; filename: string; content: string }[]
  >;
  reviews: Review[];
  events: {
    id: string;
    projectId: string;
    type: string;
    createdAt: string;
    description: string;
  }[];
  team: Record<string, { employees: string[]; agents: string[] }>;
  dependencies: Record<string, string[]>;
  invitations: {
    id: string;
    email: string;
    role: string;
    expiresAt: string;
    revokedAt?: string;
  }[];
}
const seed = (): State => ({
  user,
  theme: "system",
  projects: [{ id: "brightdesk", name: "BrightDesk launch" }],
  employees: emps,
  agents: ags,
  departments: seedDept,
  tasks,
  messages: {
    "launch-email": [
      {
        id: "brief-1",
        content: "Invite faculty to a 20-minute demo on 8 January.",
        authorType: "employee",
      },
    ],
  },
  deliverables: {
    "launch-email": [
      {
        id: "draft-1",
        versionId: "v-1",
        version: 1,
        title: "See BrightDesk in action",
        body: "Dear faculty,\n\nJoin us on 8 January for a 20-minute walkthrough of attendance, assignments and feedback in BrightDesk.\n\nBest,\nThe BrightDesk team",
      },
    ],
  },
  attachments: {},
  reviews: [],
  events: [],
  team: {
    brightdesk: {
      employees: emps.map((x) => x.id),
      agents: ags.map((x) => x.id),
    },
  },
  dependencies: {},
  invitations: [],
});
function load(): State {
  try {
    const s = localStorage.getItem(D);
    return s ? JSON.parse(s) : seed();
  } catch {
    return seed();
  }
}
const newId = () => crypto.randomUUID();
function fail(status: number, message: string): never {
  throw new ApiError(status, "DEMO", message);
}
async function fixture(path: string, o: RequestOptions = {}) {
  const state = load(),
    method = o.method || "GET",
    data = o.body || {},
    u = new URL(path, "https://example.test"),
    parts = u.pathname.split("/").filter(Boolean);
  let out: unknown;
  const save = () => localStorage.setItem(D, JSON.stringify(state));
  if (path === "/session")
    return { user: state.user, csrfToken: "dev-only", theme: state.theme };
  if (path === "/workspaces") return [ws];
  if (["/session/theme", "/session/preferences"].includes(path)) {
    state.theme = data.theme as Theme;
    save();
    return { theme: data.theme };
  }
  if (path === "/sessions")
    return [
      {
        id: "fixture",
        current: true,
        createdAt: new Date().toISOString(),
        lastSeenAt: new Date().toISOString(),
      },
    ];
  if (path === "/auth/logout" || path === "/sessions/revoke-all")
    return fail(
      400,
      "This is an explicit development fixture, not a signed-in account.",
    );
  if (parts[0] !== "workspaces" || parts[1] !== ws.id)
    return fail(404, "Resource unavailable.");
  const [a, r, s] = parts.slice(2),
    key = r || "",
    task = state.tasks.find((t) => t.id === r);
  const act = (pid: string, msg: string) =>
    state.events.unshift({
      id: newId(),
      projectId: pid,
      type: "updated",
      createdAt: new Date().toISOString(),
      description: msg,
    });
  if (a === "projects") {
    if (!r && method === "GET") return state.projects;
    if (!r && method === "POST") {
      const v = {
        id: newId(),
        name: String(data.name),
        description: String(data.description || ""),
      };
      state.projects.push(v);
      state.team[v.id] = { employees: [], agents: [] };
      out = v;
    } else if (r && !s && method === "PATCH") {
      const p = state.projects.find((v) => v.id === r);
      if (!p) return fail(404, "Project not found.");
      Object.assign(p, data);
      out = p;
    } else if (s === "tasks" && method === "GET")
      return state.tasks.filter((t) => t.projectId === r);
    else if (s === "team") {
      const t = state.team[key];
      return {
        employees: state.employees.filter((e) => t?.employees.includes(e.id)),
        agents: state.agents.filter((e) => t?.agents.includes(e.id)),
      };
    } else if (s === "activity")
      return state.events.filter((e) => e.projectId === r);
    else if (s === "tasks" && method === "POST") {
      const who = [...state.employees, ...state.agents].find(
          (e) =>
            e.id === data.assigneeEmployeeId || e.id === data.assigneeAgentId,
        ),
        dep = state.departments.find((e) => e.id === data.departmentId);
      const v: Task = {
        id: newId(),
        projectId: key,
        title: String(data.title),
        description: String(data.description || ""),
        status: "todo",
        version: 1,
        priority: String(data.priority || "normal"),
        dueDate: data.dueDate as string,
        departmentId: dep?.id,
        departmentName: dep?.name,
        assignee: who ? assignee(who) : null,
      };
      state.tasks.push(v);
      act(key, "Created " + v.title);
      out = v;
    } else if (["members", "agents"].includes(s || "") && method === "POST") {
      const t = state.team[key];
      if (!t) return fail(404, "Project not found.");
      if (s === "agents") {
        if (!t.agents.includes(String(data.agentId)))
          t.agents.push(String(data.agentId));
      } else {
        const e = state.employees.find(
          (e) => (e as Person & { userId?: string }).userId === data.userId,
        );
        if (e && !t.employees.includes(e.id)) t.employees.push(e.id);
      }
      out = { added: true };
    }
  } else if (a === "tasks") {
    if (!task) return fail(404, "Task not found.");
    if (!s && method === "GET") return task;
    if (method === "PATCH" || s === "assignments" || s === "dependencies") {
      if (data.expectedVersion !== task.version)
        return fail(409, "Task changed.");
      if (!s) {
        if (data.status === "done" && task.status === "in_review")
          return fail(403, "Review is required.");
        for (const k of [
          "title",
          "status",
          "description",
          "dueDate",
          "priority",
        ] as const)
          if (k in data) Object.assign(task, { [k]: data[k] });
      } else if (s === "assignments") {
        const who = [...state.employees, ...state.agents].find(
          (e) => e.id === data.employeeId || e.id === data.agentId,
        );
        task.assignee = who ? assignee(who) : null;
      } else {
        state.dependencies[key] = [
          ...(state.dependencies[key] || []),
          String(data.dependsOnId),
        ];
      }
      task.version++;
      act(task.projectId, "Updated " + task.title);
      out = task;
    } else if (s === "messages") {
      if (method === "GET") return state.messages[key] || [];
      const m = {
        id: newId(),
        authorType: "employee",
        content: String(data.content),
      };
      (state.messages[key] ||= []).push(m);
      out = m;
    } else if (s === "deliverables") return state.deliverables[key] || [];
    else if (s === "attachments") {
      if (method === "GET")
        return (state.attachments[key] || []).map(({ id, filename }) => ({
          id,
          filename,
        }));
      const v = {
        id: newId(),
        filename: String(data.filename),
        content: String(data.content),
      };
      (state.attachments[key] ||= []).push(v);
      out = v;
    } else if (s === "runs")
      return fail(
        503,
        "No live model is configured in the development demo. Your brief is saved; no AI output has been generated.",
      );
  } else if (["employees", "agents", "departments"].includes(a)) {
    const group = state[
      a as "employees" | "agents" | "departments"
    ] as Person[];
    if (!r && method === "GET") return group;
    if (!r && method === "POST") {
      const v = {
        ...data,
        id: (a === "agents" ? "agent-" : "") + newId(),
        name: String(data.name || data.displayName),
        departmentName: state.departments.find(
          (d) => d.id === data.departmentId,
        )?.name,
      };
      group.push(v as Person);
      out = v;
    } else if (r && method === "PATCH") {
      const p = group.find((v) => v.id === r);
      if (!p) return fail(404, "Record not found.");
      Object.assign(
        p,
        data,
        data.displayName ? { name: data.displayName } : {},
      );
      out = p;
    } else if (s === "transfers") {
      const p = group.find((v) => v.id === r);
      if (!p) return fail(404, "Record not found.");
      p.departmentId = String(data.departmentId);
      p.departmentName = state.departments.find(
        (d) => d.id === data.departmentId,
      )?.name;
      out = { transferred: true };
    } else if (s === "managers") {
      out = { assigned: true };
    }
  } else if (a === "my-work")
    return state.tasks.filter((t) => t.status !== "done");
  else if (a === "calendar") return state.tasks.filter((t) => t.dueDate);
  else if (a === "search") {
    const q = (u.searchParams.get("q") || "").toLowerCase();
    return [
      ...state.tasks.map((t) => ({ id: t.id, type: "task", title: t.title })),
      ...state.employees.map((p) => ({
        id: p.id,
        type: "employee",
        title: personName(p),
      })),
      ...state.agents.map((p) => ({
        id: p.id,
        type: "agent",
        title: personName(p),
      })),
      ...state.projects.map((p) => ({
        id: p.id,
        type: "project",
        title: p.name,
      })),
    ].filter((v) => v.title.toLowerCase().includes(q));
  } else if (
    a === "deliverable-versions" &&
    s === "reviews" &&
    method === "POST"
  ) {
    const item = Object.entries(state.deliverables).find(([, v]) =>
      v.some((i) => i.versionId === r),
    );
    if (!item) return fail(404, "Version not found.");
    const existing = state.reviews.find(
      (v) => v.deliverableVersionId === r && v.status === "pending",
    );
    if (existing) return existing;
    const v: Review = {
      id: newId(),
      taskId: item[0],
      deliverableVersionId: r,
      status: "pending",
      title: item[1].find((v) => v.versionId === r)?.title,
    };
    state.reviews.push(v);
    const t = state.tasks.find((t) => t.id === v.taskId);
    if (t) {
      t.status = "in_review";
      t.version++;
      act(t.projectId, "Requested review for " + t.title);
    }
    out = v;
  } else if (a === "reviews") {
    if (!r) return state.reviews;
    const v = state.reviews.find((v) => v.id === r);
    if (!v) return fail(404, "Review not found.");
    if (v.status !== "pending") return fail(409, "Review already decided.");
    v.status = String(data.decision);
    out = v;
  } else if (a === "invitations") {
    if (method === "GET") return state.invitations;
    if (method === "POST")
      return fail(
        400,
        "Demo invitations are disabled. Invitations require a real signed-in workspace.",
      );
    if (method === "DELETE") {
      state.invitations = state.invitations.filter((i) => i.id !== r);
      out = { revoked: true };
    }
  }
  if (out === undefined)
    return fail(404, "This action is unavailable in the synthetic demo.");
  if (method !== "GET") save();
  return out;
}
export const demoApi: Api = {
  isDemo: true,
  setCsrf() {},
  send: async <T>(p: string, o?: RequestOptions) => (await fixture(p, o)) as T,
};
