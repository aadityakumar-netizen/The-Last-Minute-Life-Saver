import { localRescuePlan, rescueBudget, RESCUE_TIMEOUT_MS, validateRescueSteps, type RescuePlan } from "../src/utils/rescuePlan.js";
import type { Task } from "../src/types.js";

type RescueTask = Pick<Task, "title" | "estimatedTime"> & Partial<Task>;
export async function generateRescue(task: RescueTask, generate: ((signal: AbortSignal) => Promise<unknown>) | null, timeoutMs = RESCUE_TIMEOUT_MS): Promise<RescuePlan> {
  if (!generate) return localRescuePlan(task, "AI is not configured. Using a local rescue plan.");
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  let stage = "provider";
  try {
    const result = await Promise.race([
      generate(controller.signal),
      new Promise<never>((_, reject) => { timer = setTimeout(() => { timedOut = true; controller.abort(); reject(new Error("Rescue generation timed out")); }, timeoutMs); })
    ]);
    stage = "response-validation";
    const parsed = typeof result === "string" ? JSON.parse(result.trim()) : result;
    const steps = validateRescueSteps(parsed?.steps, rescueBudget(task));
    if (!steps) throw new Error("Invalid rescue plan");
    return {steps, source:"ai"};
  } catch (error) {
    // Log only a bounded status and category; never task contents, keys or provider bodies.
    const status = typeof error === "object" && error !== null && "status" in error && typeof error.status === "number" && Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? error.status : undefined;
    console.warn("Rescue AI fallback", {reason: timedOut ? "timeout" : stage, ...(status ? {status} : {})});
    return localRescuePlan(task);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
