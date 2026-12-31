import type { Task, TimeBlock } from "../src/types.js";
import { validSectionItems } from "../src/utils/workspaceSchema.js";

const categories = ["assignment", "meeting", "bill", "interview", "other"];
export const isText = (v: unknown, max = 12000): v is string =>
  typeof v === "string" && !!v.trim() && v.length <= max;
export const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const isScore = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100;
export function planningTasks(value: unknown): Task[] | null {
  if (!Array.isArray(value) || value.length > 500) return null;
  if (value.some(v => !v || typeof v !== "object" || Array.isArray(v))) return null;
  const normalized = value.map(({id,title,dueDate,importance,estimatedTime,notes="",completed=false,category="other"}) =>
    ({id,title,dueDate,importance,estimatedTime,notes,completed,category}));
  if (!validSectionItems("tasks", normalized) || normalized.some(t => !isInt(t.estimatedTime, 1, 100000)) ||
      new Set(normalized.map(t => t.id)).size !== normalized.length) return null;
  return normalized.filter(t => !t.completed);
}

export function localPriorities(tasks: Task[], now = Date.now()) {
  const prioritizedTasks = tasks.map(t => {
    const dueHours = (Date.parse(t.dueDate) - now) / 3600000;
    const high = t.importance === "high";
    const urgent = dueHours < 48;
    const priorityScore = Math.min(100, 30 + (dueHours < 24 ? 45 : dueHours < 72 ? 25 : 0) + (high ? 20 : 0));
    const delayRisk = Math.min(100, Math.max(5, Math.round(85 - Math.max(0, dueHours) * 1.2 + (t.estimatedTime > 60 ? 10 : 0))));
    const deadline = dueHours <= 0 ? "The due date has passed" : dueHours < 24 ? "Due within 24 hours" : "Deadline is more than a day away";
    return { id: t.id, priorityScore, quadrant: high ? urgent ? 1 : 2 : urgent ? 3 : 4,
      explanation: deadline + (high ? "; marked high importance." : "."),
      delayRisk, delayReasoning: "A planning risk score based on deadline proximity and task duration, not a measured probability." };
  }).sort((a,b) => b.priorityScore - a.priorityScore);
  return {prioritizedTasks, coachInsight: "Local prioritization: start with the highest-scoring task, then work in manageable blocks.", estimatedFrustrationFactor: prioritizedTasks[0]?.priorityScore ?? 0, isFallback:true};
}
export function validPriorities(data: any, tasks: Task[]) {
  if (!data || !isText(data.coachInsight) || !isScore(data.estimatedFrustrationFactor) ||
      !Array.isArray(data.prioritizedTasks) || data.prioritizedTasks.length !== tasks.length) return false;
  const ids = new Set(tasks.map(t => t.id));
  return data.prioritizedTasks.every((p: any) => p && ids.delete(p.id) && isScore(p.priorityScore) &&
    isInt(p.quadrant, 1, 4) && isText(p.explanation) && isScore(p.delayRisk) && isText(p.delayReasoning));
}
export const blockMinute = (time: string) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(time) ? Number(time.split(":")[0])*60 + Number(time.split(":")[1]) : NaN;
const clock = (m: number) => String(Math.floor(m/60)).padStart(2,"0")+":"+String(m%60).padStart(2,"0");
export function localSchedule(tasks: Task[], start: number, end: number) {
  const blocks: TimeBlock[] = [];
  let cursor = start * 60;
  const finish = end * 60;
  const ranks = localPriorities(tasks).prioritizedTasks;
  const ordered = ranks.map(rank => tasks.find(t=>t.id === rank.id)!);
  let remaining = ordered.reduce((sum,t)=>sum+t.estimatedTime,0);
  let work = 0;
  for (const task of ordered) {
    let left = task.estimatedTime;
    while (left > 0 && cursor < finish) {
      if (work >= 60) {
        const duration = Math.min(15, finish-cursor);
        if (finish-cursor <= 15) break;
        blocks.push({time:clock(cursor), duration, taskId:"rest", activityName:"Rest & hydration", type:"rest"});
        cursor += duration; work=0;
      }
      const duration = Math.min(left, 60-work, finish-cursor);
      if (!duration) break;
      blocks.push({time:clock(cursor),duration,taskId:task.id,activityName:task.title,type:"task"});
      cursor += duration; work += duration; left -= duration; remaining -= duration;
    }
    if (cursor >= finish || (work >= 60 && finish-cursor <= 15)) break;
  }
  return {timeBlocks:blocks, scheduleInsight:"Local schedule: prioritized tasks with short breaks." + (remaining ? ` ${remaining} task minutes still need a later slot.` : " All pending task minutes fit."), isFallback:true};
}
export function validSchedule(data: any, tasks: Task[], start: number, end: number) {
  if (!data || !isText(data.scheduleInsight) || !validSectionItems("timeBlocks", data.timeBlocks) ||
      (tasks.length && !data.timeBlocks.length)) return false;
  const remaining = new Map(tasks.map(t=>[t.id,t.estimatedTime]));
  let cursor = start*60;
  for (const b of data.timeBlocks as TimeBlock[]) {
    const minute = blockMinute(b.time);
    if (!Number.isFinite(minute) || minute < cursor || !isInt(b.duration,1,1440) || minute+b.duration > end*60) return false;
    if (b.type === "task") {
      const left = remaining.get(b.taskId);
      if (left === undefined || left < b.duration) return false;
      remaining.set(b.taskId,left-b.duration);
    } else if (b.taskId !== b.type) return false;
    cursor=minute+b.duration;
  }
  // Reject empty/insufficient AI schedules when the local allocator can use more of the window.
  const assigned = data.timeBlocks.filter(b=>b.type==="task").reduce((n,b)=>n+b.duration,0);
  const local = localSchedule(tasks,start,end).timeBlocks.filter(b=>b.type==="task").reduce((n,b)=>n+b.duration,0);
  return assigned >= local;
}
export function validBlueprint(data: any, multi: boolean, days: number, minutes: number) {
  if (!data || !isText(data.subjectName,1000) || !isText(data.styleOverview) ||
      !Array.isArray(data.milestones) || !data.milestones.length || data.milestones.length>20 ||
      !data.milestones.every(m=>isText(m))) return false;
  if (multi) return Array.isArray(data.multiDayPlan) && data.multiDayPlan.length===days &&
    data.multiDayPlan.every((d,i)=>d && d.dayNumber===i+1 && isText(d.title,1000) && isText(d.technique) &&
      isInt(d.durationMinutes,1,1440) && Array.isArray(d.topics) && d.topics.length>0 && d.topics.length<=20 && d.topics.every(t=>isText(t)));
  return Array.isArray(data.sessions) && data.sessions.length>0 && data.sessions.length<=minutes &&
    data.sessions.every(s=>s && ["study","break"].includes(s.type) && isInt(s.duration,1,minutes) && isText(s.time,100) &&
      isText(s.focusTopic,1000) && isText(s.activeTechnique)) &&
    data.sessions.some(s=>s.type==="study") && data.sessions.reduce((sum,s)=>sum+s.duration,0)===minutes;
}
export function validChat(data: any, tasks: Task[]) {
  if (!data || !isText(data.reply) || ![null,"add_task","focus_task"].includes(data.action)) return false;
  if (data.action === "focus_task") return tasks.some(t=>t.id===data.taskId);
  if (data.action !== "add_task") return true;
  const t=data.taskData;
  return t && isText(t.title,1000) && isInt(t.estimatedTime,1,100000) &&
    ["high","normal"].includes(t.importance) && (t.category===undefined || categories.includes(t.category)) &&
    (t.dueDate===undefined || t.dueDate===null || (isText(t.dueDate,40) && Number.isFinite(Date.parse(t.dueDate)))) &&
    (t.notes===undefined || (typeof t.notes==="string" && t.notes.length<=12000));
}
export async function boundedJson(request: (signal: AbortSignal)=>Promise<string|undefined>, timeoutMs=12000) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  try {
    return await Promise.race([
      Promise.resolve().then(()=>request(controller.signal)).then(text=>JSON.parse(text || "")),
      new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort(); reject(new Error("AI timeout"));},timeoutMs);})
    ]);
  } finally { clearTimeout(timer!); }
}
