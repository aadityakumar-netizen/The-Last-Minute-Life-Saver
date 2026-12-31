import { localRescuePlan, rescueBudget, RESCUE_TIMEOUT_MS, validateRescueSteps, type RescuePlan } from "../src/utils/rescuePlan.js";
import type { Task } from "../src/types.js";

type RescueTask = Pick<Task, "title" | "estimatedTime"> & Partial<Task>;
export async function generateRescue(task: RescueTask, generate: ((signal: AbortSignal) => Promise<unknown>) | null, timeoutMs = RESCUE_TIMEOUT_MS): Promise<RescuePlan> {
  if (!generate) return localRescuePlan(task, "AI is not configured. Using a local rescue plan.");
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      generate(controller.signal),
      new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error("Rescue generation timed out")); }, timeoutMs); })
    ]);
    const parsed = typeof result === "string" ? JSON.parse(result.trim()) : result;
    const steps = validateRescueSteps(parsed?.steps, rescueBudget(task));
    if (!steps) throw new Error("Invalid rescue plan");
    return {steps, source:"ai"};
  } catch {
    // Avoid logging task contents, credentials or provider response bodies.
    console.warn("Rescue AI unavailable or invalid; using local plan.");
    return localRescuePlan(task);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
