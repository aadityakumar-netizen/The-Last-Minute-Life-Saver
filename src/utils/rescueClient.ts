import type { Task } from "../types.js";
import { CLIENT_RESCUE_TIMEOUT_MS, localRescuePlan, rescueBudget, validateRescueSteps, type RescuePlan } from "./rescuePlan.js";

export async function requestRescuePlan(task: Task, signal: AbortSignal, request = fetch, timeoutMs = CLIENT_RESCUE_TIMEOUT_MS): Promise<RescuePlan> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: (() => void) | undefined;
  try {
    if (signal.aborted) throw new Error("Rescue canceled");
    const result = await Promise.race([
      (async () => {
        const response = await request("/api/gemini/rescue-plan", {method:"POST", credentials:"same-origin",
          headers:{"Content-Type":"application/json"}, body:JSON.stringify({task}), signal:controller.signal});
        if (response.status === 401 || response.status === 403) return localRescuePlan(task,"AI session unavailable. Sign in again to use AI; this local plan is ready now.");
        if (response.status === 429) return localRescuePlan(task,"AI request limit reached. Using a local rescue plan.");
        if (!response.ok) throw new Error("Rescue request failed");
        const data = await response.json();
        const steps = validateRescueSteps(data?.steps, rescueBudget(task));
        if (!steps || (data.source !== "ai" && data.source !== "local")) throw new Error("Invalid rescue plan");
        return {steps, source:data.source, ...(data.source === "local" ? {notice:"AI unavailable. Using a local rescue plan."} : {})} as RescuePlan;
      })(),
      new Promise<never>((_,reject) => {
        cancel = () => {controller.abort(); reject(new Error("Rescue canceled"));};
        signal.addEventListener("abort",cancel,{once:true});
        timer = setTimeout(() => {controller.abort(); reject(new Error("Rescue request timed out"));},timeoutMs);
      })
    ]);
    if (signal.aborted) throw new Error("Rescue canceled");
    return result;
  } catch(error) {
    if (signal.aborted) throw error;
    return localRescuePlan(task,"AI connection unavailable. Using a local rescue plan.");
  } finally {
    if (timer) clearTimeout(timer);
    if (cancel) signal.removeEventListener("abort",cancel);
  }
}
