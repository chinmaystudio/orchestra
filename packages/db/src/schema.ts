// Typed Drizzle projections for common queries. Reviewed SQL migrations remain authoritative
// for all tables, RLS, composite foreign keys, grants and constraints. Do not run drizzle-kit push.
import { pgTable, uuid, text, date, timestamp, integer, boolean } from 'drizzle-orm/pg-core';
const pk=()=>uuid('id').primaryKey().defaultRandom();
const tenant=()=>uuid('workspace_id').notNull();
const created=()=>timestamp('created_at',{withTimezone:true}).notNull().defaultNow();
export const workspaces=pgTable('workspaces',{id:pk(),name:text('name').notNull(),timeZone:text('time_zone').notNull(),createdAt:created()});
export const memberships=pgTable('memberships',{id:pk(),workspaceId:tenant(),userId:uuid('user_id').notNull(),role:text('role').notNull(),status:text('status').notNull(),hrAccess:boolean('hr_access').notNull(),createdAt:created()});
export const departments=pgTable('departments',{id:pk(),workspaceId:tenant(),name:text('name').notNull(),archivedAt:timestamp('archived_at',{withTimezone:true}),createdAt:created()});
export const projects=pgTable('projects',{id:pk(),workspaceId:tenant(),name:text('name').notNull(),description:text('description').notNull(),createdBy:uuid('created_by').notNull(),archivedAt:timestamp('archived_at',{withTimezone:true}),createdAt:created()});
export const tasks=pgTable('tasks',{id:pk(),workspaceId:tenant(),projectId:uuid('project_id').notNull(),departmentId:uuid('department_id'),parentId:uuid('parent_id'),reviewerId:uuid('reviewer_id'),title:text('title').notNull(),description:text('description').notNull(),status:text('status').notNull(),priority:text('priority').notNull(),dueDate:date('due_date'),version:integer('version').notNull(),createdBy:uuid('created_by').notNull(),updatedAt:timestamp('updated_at',{withTimezone:true}).notNull(),createdAt:created()});
export const taskAssignments=pgTable('task_assignments',{id:pk(),workspaceId:tenant(),taskId:uuid('task_id').notNull(),employeeId:uuid('employee_id'),agentId:uuid('agent_id'),assignedBy:uuid('assigned_by').notNull(),startedAt:timestamp('started_at',{withTimezone:true}).notNull(),endedAt:timestamp('ended_at',{withTimezone:true}),createdAt:created()});
