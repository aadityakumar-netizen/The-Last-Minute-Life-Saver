import type { ActiveRescue, RescueStep, Task } from "../types.js";

export type RescuePlan = { steps: RescueStep[]; source: "ai" | "local"; notice?: string };
export const RESCUE_TIMEOUT_MS = 18000;
export const CLIENT_RESCUE_TIMEOUT_MS = 24000;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const validText = (v: unknown, max: number): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= max;
export function validRescueTask(task: unknown): task is Pick<Task, "title" | "estimatedTime"> & Partial<Task> {
  return record(task) && validText(task.title, 1000) && typeof task.estimatedTime === "number" &&
    Number.isFinite(task.estimatedTime) && task.estimatedTime >= 1 && task.estimatedTime <= 100000;
}
export function rescueBudget(task: Pick<Task, "estimatedTime">): number {
  return Math.max(1, Math.min(1440, Math.floor(task.estimatedTime)));
}
export function validateRescueSteps(value: unknown, budget: number): RescueStep[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 5) return null;
  const seen = new Set<string>();
  const steps: RescueStep[] = [];
  for (const v of value) {
    if (!record(v) || !validText(v.id, 100) || seen.has(v.id) || !validText(v.title, 300) ||
      !validText(v.description, 2000) || !validText(v.mentalFocus, 200) ||
      typeof v.duration !== "number" || !Number.isInteger(v.duration) || v.duration < 1 || v.duration > budget) return null;
    seen.add(v.id);
    steps.push({id:v.id, title:v.title, duration:v.duration, description:v.description, mentalFocus:v.mentalFocus});
  }
  if (steps.reduce((sum, step) => sum + step.duration, 0) > budget) return null;
  return steps;
}
export function localRescuePlan(task: Pick<Task, "title" | "estimatedTime"> & Partial<Task>, notice = "AI unavailable. Using a local rescue plan."): RescuePlan {
  const budget = rescueBudget(task);
  const title = task.title.slice(0, 160);
  const action = task.category === "bill" ? "Open the bill, verify the amount and due date, and complete the required payment." :
    task.category === "meeting" ? "Open the invitation, confirm the agenda and prepare the essential talking points." :
    task.category === "interview" ? "Review the role and prepare the most relevant examples and answers." :
    task.category === "assignment" ? "Read the requirements, then complete the highest-value part of the assignment." :
    "Identify the essential outcome and start the highest-value action.";
  const specs = [
    {title:"Prepare and focus", description:"Open the materials you need, mute distractions and identify the required outcome.", mentalFocus:"Start with one action."},
    {title:"Complete the core work", description:action + " Work on: " + title, mentalFocus:"Progress over perfection."},
    {title:"Check and finish", description:"Check the required outcome, fix missing essentials and submit or save your work when ready.", mentalFocus:"Close the loop."}
  ];
  if (budget === 1) return {source:"local", notice, steps:[{id:"local-1", duration:1, ...specs[1]}]};
  if (budget === 2) return {source:"local", notice, steps:[{id:"local-1",duration:1,...specs[1]}, {id:"local-2",duration:1,...specs[2]}]};
  const prep = Math.max(1, Math.min(5, Math.floor(budget * .15)));
  const review = Math.max(1, Math.min(15, Math.floor(budget * .2)));
  const durations = [prep, budget - prep - review, review];
  return {source:"local", notice, steps:specs.map((spec,i) => ({id:"local-"+(i+1), duration:durations[i], ...spec}))};
}

export function beginRescue(task: Task, plan: RescuePlan, now = Date.now()): ActiveRescue {
  const seconds = plan.steps[0].duration * 60;
  return {task, steps:plan.steps, source:plan.source, notice:plan.notice, currentStepIndex:0, timeRemaining:seconds, isRunning:true, endsAt:now + seconds*1000};
}
export function nextRescueStep(rescue: ActiveRescue, now = Date.now()): ActiveRescue {
  const index = rescue.currentStepIndex + 1;
  if (index >= rescue.steps.length) return {...rescue, isRunning:false, timeRemaining:0, endsAt:undefined, finished:true};
  const seconds = rescue.steps[index].duration * 60;
  return {...rescue, currentStepIndex:index, timeRemaining:seconds, endsAt:rescue.isRunning ? now+seconds*1000 : undefined};
}
export function tickRescue(rescue: ActiveRescue, now = Date.now()): ActiveRescue {
  if (!rescue.isRunning || rescue.finished || rescue.endsAt === undefined) return rescue;
  const seconds = Math.max(0, Math.ceil((rescue.endsAt - now)/1000));
  if (!seconds) return nextRescueStep(rescue, now);
  return seconds === rescue.timeRemaining ? rescue : {...rescue,timeRemaining:seconds};
}
export function toggleRescueTimer(rescue: ActiveRescue, now = Date.now()): ActiveRescue {
  if (rescue.finished) return rescue;
  if (rescue.isRunning) {
    const latest = tickRescue(rescue, now);
    if (latest.finished) return latest;
    return {...latest,isRunning:false,endsAt:undefined};
  }
  return {...rescue,isRunning:true,endsAt:now+rescue.timeRemaining*1000};
}
