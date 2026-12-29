export type User = {
  id: string;
  email: string;
  displayName: string;
  picture?: string;
};
export type Session = { user: User; csrfToken: string; theme?: Theme };
export type Theme = "system" | "light" | "dark";
export type Workspace = { id: string; name: string; role: string };
export type Project = {
  id: string;
  name: string;
  description?: string;
  archivedAt?: string;
};
export type Assignee = {
  type: "employee" | "agent";
  id: string;
  name: string;
  avatar?: string;
};
export type Task = {
  id: string;
  projectId: string;
  title: string;
  description?: string;
  status: string;
  priority?: string;
  version: number;
  dueDate?: string | null;
  departmentId?: string | null;
  departmentName?: string | null;
  assignee?: Assignee | null;
  reviewerId?: string | null;
};
export type Person = {
  id: string;
  userId?: string;
  active?: boolean;
  name?: string;
  displayName?: string;
  fullName?: string;
  departmentId?: string;
  departmentName?: string;
  title?: string;
  jobTitle?: string;
  status?: string;
  avatar?: string;
  purpose?: string;
  model?: string;
  role?: string;
  employeeCode?: string;
};
export const personName = (p: Person) =>
  p.name || p.displayName || p.fullName || "Unnamed";
export type Department = { id: string; name: string; managerName?: string };
export type Message = {
  id: string;
  content: string;
  authorType?: string;
  authorAgentId?: string;
  authorName?: string;
  createdAt?: string;
  deliverableVersionId?: string;
  subject?: string;
  role?: string;
};
export type EventRow = {
  id: string;
  kind?: string;
  type?: string;
  description?: string;
  createdAt?: string;
  actorName?: string;
};
export type SearchHit = {
  id: string;
  type: string;
  name?: string;
  title?: string;
  projectId?: string;
};
export type Review = {
  id: string;
  status: string;
  versionId?: string;
  title?: string;
  taskId?: string;
  deliverableVersionId?: string;
};
export type Run = {
  id: string;
  status: string;
  taskId?: string;
  error?: string;
  errorCode?: string;
  proposals?: {
    title: string;
    requestedName: string;
    resolution: string;
    dependsOnIndices: number[];
  }[];
  handoffPlan?: {
    requiresConfirmation: boolean;
    steps: { index: number; brief: string; dependsOnIndices: number[] }[];
  } | null;
};
