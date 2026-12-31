import type { Task, Habit, SmartReminder, TimeBlock } from "../types.js";

export interface WorkspaceData {
  tasks: Task[];
  habits: Habit[];
  timeBlocks: TimeBlock[];
  reminders: SmartReminder[];
}
export const sections = ["tasks", "habits", "timeBlocks", "reminders"] as const;
export type WorkspaceSection = typeof sections[number];
export type SectionItems = WorkspaceData[WorkspaceSection];
export type WorkspaceRecord = { revision: number; items: SectionItems };
export type WorkspaceRecords = Partial<Record<WorkspaceSection, WorkspaceRecord>>;

export const isSection = (value: unknown): value is WorkspaceSection =>
  typeof value === "string" && (sections as readonly string[]).includes(value);
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, max: number, min = 0) => typeof v === "string" && v.length >= min && v.length <= max;
const id = (v: unknown) => str(v, 160, 1);
const num = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const one = (v: unknown, values: string[]) => typeof v === "string" && values.includes(v);
const optional = (v: unknown, check: (v: unknown) => boolean) => v === undefined || check(v);
const keys = (v: Record<string, unknown>, allowed: string[]) => Object.keys(v).every(k => allowed.includes(k));
const date = (v: unknown) => typeof v === "string" && v.length <= 40 && Number.isFinite(Date.parse(v));

const validators: Record<WorkspaceSection, (v: Record<string, unknown>) => boolean> = {
  tasks: v => keys(v, ["id","title","dueDate","importance","estimatedTime","notes","completed","category","priorityScore","quadrant","explanation","delayRisk","delayReasoning"]) &&
    id(v.id) && str(v.title, 1000, 1) && date(v.dueDate) && one(v.importance, ["high","normal"]) &&
    num(v.estimatedTime, 1, 100000) && str(v.notes, 12000) && typeof v.completed === "boolean" &&
    one(v.category, ["assignment","meeting","bill","interview","other"]) &&
    optional(v.priorityScore, x => num(x, 0, 100)) && optional(v.quadrant, x => [1,2,3,4].includes(x as number)) &&
    optional(v.explanation, x => str(x, 12000)) && optional(v.delayRisk, x => num(x, 0, 100)) &&
    optional(v.delayReasoning, x => str(x, 12000)),
  habits: v => keys(v, ["id","title","frequency","completedDates","streak","category","aiCoachingTip"]) &&
    id(v.id) && str(v.title, 1000, 1) && one(v.frequency, ["daily","weekly"]) &&
    Array.isArray(v.completedDates) && v.completedDates.length <= 4000 &&
    v.completedDates.every(d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && date(d)) &&
    num(v.streak, 0, 4000) && Number.isInteger(v.streak) && one(v.category, ["study","health","organization","mindset"]) &&
    optional(v.aiCoachingTip, x => str(x, 12000)),
  timeBlocks: v => keys(v, ["time","duration","taskId","activityName","type"]) &&
    typeof v.time === "string" && /^([01]?\d|2[0-3]):[0-5]\d$/.test(v.time) &&
    num(v.duration, 1, 1440) && id(v.taskId) && str(v.activityName, 1000, 1) && one(v.type, ["task","rest","admin"]),
  reminders: v => keys(v, ["id","taskId","habitId","title","message","type","timestamp","isRead","actionLabel"]) &&
    id(v.id) && optional(v.taskId, id) && optional(v.habitId, id) &&
    str(v.title, 1000, 1) && str(v.message, 12000) && one(v.type, ["warning","nudge","celebration","delay_alert"]) &&
    str(v.timestamp, 100, 1) && typeof v.isRead === "boolean" && optional(v.actionLabel, x => str(x, 1000)),
};
export function validSectionItems(section: WorkspaceSection, items: unknown): items is SectionItems {
  if (!Array.isArray(items) || items.length > 500 || !items.every(v => object(v) && validators[section](v))) return false;
  return new TextEncoder().encode(JSON.stringify(items)).length <= 180000;
}
export function validRevision(revision: unknown): revision is number {
  return Number.isSafeInteger(revision) && (revision as number) >= 0;
}
