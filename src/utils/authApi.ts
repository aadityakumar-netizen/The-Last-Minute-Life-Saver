import type { User } from "../types";

export async function authRequest(action: "me" | "register" | "login" | "logout" | "guest", payload?: Record<string, string>): Promise<{ user: User; ok?: boolean }> {
  const response = await fetch("/api/auth/" + action, {
    method: action === "me" ? "GET" : "POST",
    credentials: "same-origin",
    cache: "no-store",
    ...(action !== "me" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload ?? {}) } : {}),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Account service unavailable. Please try again.");
  if (action !== "logout" && (!result.user?.id || typeof result.user.name !== "string")) throw new Error("Invalid account response.");
  return result;
}
