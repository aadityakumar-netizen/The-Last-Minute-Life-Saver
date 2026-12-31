import { useEffect, useRef, useState } from "react";
import type { User } from "../types";
import { safeLocalStorage } from "./safeStorage";
import { workspaceDefaults } from "./workspaceDefaults";
import { sections, validRevision, validSectionItems, type SectionItems, type WorkspaceData, type WorkspaceRecord, type WorkspaceSection } from "./workspaceSchema";

type Entry = { items: SectionItems; revision: number | null; dirty: boolean; conflict?: WorkspaceRecord };
type Entries = Record<WorkspaceSection, Entry>;
type Status = "loading" | "saving" | "saved" | "offline" | "conflict" | "guest";
type Controller = { id: string; guest: boolean; entries: Entries; active: boolean; running: boolean; connected: boolean; ready: boolean };
const empty: WorkspaceData = { tasks: [], habits: [], timeBlocks: [], reminders: [] };
const legacyKey: Record<WorkspaceSection, string> = {
  tasks: "saved_planner_tasks__v1_", habits: "saved_planner_habits__v1_",
  timeBlocks: "saved_time_blocks__v1_", reminders: "saved_planner_reminders__v1_",
};
const cacheKey = (id: string) => "vibe_workspace_v2_" + id;
const equal = (a: SectionItems, b: SectionItems) => JSON.stringify(a) === JSON.stringify(b);
function parse(raw: string | null): any { try { return raw ? JSON.parse(raw) : null; } catch { return null; } }
function cachedEntries(id: string): Entries {
  const saved = parse(safeLocalStorage.getItem(cacheKey(id)));
  const defaults = workspaceDefaults();
  const entries = {} as Entries;
  for (const section of sections) {
    const entry = saved?.[section];
    const legacy = parse(safeLocalStorage.getItem(legacyKey[section] + id));
    if (entry && validSectionItems(section, entry.items) && (entry.revision === null || validRevision(entry.revision)) && typeof entry.dirty === "boolean") {
      entries[section] = { items: entry.items, revision: entry.revision, dirty: entry.dirty };
    } else if (validSectionItems(section, legacy)) {
      entries[section] = { items: legacy, revision: null, dirty: true };
    } else {
      entries[section] = { items: defaults[section], revision: null, dirty: false };
    }
  }
  return entries;
}
export function reconcile(local: Entry, remote: WorkspaceRecord): Entry {
  if (equal(local.items, remote.items) && remote.revision > 0) return { items: remote.items, revision: remote.revision, dirty: false };
  if (remote.revision === 0 && (local.revision === null || local.revision === 0)) return { ...local, revision: 0, dirty: true, conflict: undefined };
  if (!local.dirty && remote.revision > 0) return { items: remote.items, revision: remote.revision, dirty: false };
  if (local.revision === remote.revision) return { ...local, conflict: undefined };
  return { ...local, dirty: true, conflict: remote };
}
function validateRemote(section: WorkspaceSection, record: any): WorkspaceRecord {
  if (!record || !validRevision(record.revision) || !validSectionItems(section, record.items)) throw new Error("Invalid workspace response");
  return { items: record.items, revision: record.revision };
}
function displayData(entries: Entries): WorkspaceData {
  return Object.fromEntries(sections.map(section => [section, entries[section].items])) as unknown as WorkspaceData;
}
async function request(body?: object) {
  const res = await fetch("/api/auth/workspace", {
    credentials: "same-origin", cache: "no-store",
    ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, result: await res.json() };
}
export function useWorkspace(user: User | null) {
  const current = useRef<Controller | null>(null);
  const [view, setView] = useState<{ id: string; data: WorkspaceData; status: Status; ready: boolean }>({ id: "", data: empty, status: "loading", ready: false });
  const valid = (c: Controller) => c.active && current.current === c;
  function publish(c: Controller) {
    if (!valid(c)) return;
    // Save pending edits and their base revisions together, so refreshing cannot
    // turn an unsaved local edit into an unintentional overwrite.
    safeLocalStorage.setItem(cacheKey(c.id), JSON.stringify(c.entries));
    const conflict = sections.some(s => c.entries[s].conflict);
    const status: Status = c.guest ? "guest" : !c.ready ? "loading" : conflict ? "conflict" :
      !c.connected ? "offline" : c.running || sections.some(s => c.entries[s].dirty) ? "saving" : "saved";
    setView({ id: c.id, data: displayData(c.entries), status, ready: c.ready });
  }
  async function sync(c: Controller, pull: boolean) {
    if (!valid(c) || c.guest || c.running) return;
    c.running = true;
    publish(c);
    try {
      if (pull) {
        const { status, result } = await request();
        if (!valid(c)) return;
        if (status !== 200 || result.accountId !== c.id || !result.sections || typeof result.sections !== "object") throw new Error("Workspace unavailable");
        for (const section of sections) {
          const remote = result.sections[section] === undefined ? { revision: 0, items: [] } : validateRemote(section, result.sections[section]);
          c.entries[section] = reconcile(c.entries[section], remote);
        }
        c.connected = true;
        c.ready = true;
        publish(c);
      }
      // Only one writer at a time. Changes made during a save remain dirty
      // and are sent using the revision acknowledged by that save.
      while (valid(c) && c.connected) {
        const section = sections.find(s => c.entries[s].dirty && !c.entries[s].conflict);
        if (!section) break;
        const before = c.entries[section];
        const { status, result } = await request({ accountId: c.id, section, items: before.items, expectedRevision: before.revision ?? 0 });
        if (!valid(c)) return;
        const latest = c.entries[section];
        if (status === 409) {
          const remote = validateRemote(section, result.current);
          c.entries[section] = reconcile(latest, remote);
          // A server reset or same revision should not cause a retry loop.
          if (c.entries[section].dirty && !c.entries[section].conflict) c.entries[section].conflict = remote;
        } else if (status === 200 && validRevision(result.revision) && result.revision === (before.revision ?? 0) + 1) {
          c.entries[section] = { ...latest, revision: result.revision, dirty: !equal(latest.items, before.items) };
        } else {
          throw new Error("Workspace save failed");
        }
        publish(c);
      }
    } catch {
      if (valid(c)) { c.connected = false; c.ready = true; }
    } finally {
      if (valid(c)) { c.running = false; publish(c); }
    }
  }
  useEffect(() => {
    if (!user) {
      current.current = null;
      setView({ id: "", data: empty, status: "loading", ready: false });
      return;
    }
    const c: Controller = { id: user.id, guest: !!user.guest, entries: cachedEntries(user.id), active: true, running: false, connected: false, ready: !!user.guest };
    current.current = c;
    publish(c);
    if (!c.guest) void sync(c, true);
    const handleOnline = () => { if (!c.guest && !c.connected) void sync(c, true); };
    window.addEventListener("online", handleOnline);
    return () => { c.active = false; window.removeEventListener("online", handleOnline); };
  }, [user?.id]);
  function update<K extends WorkspaceSection>(section: K, items: WorkspaceData[K]) {
    const c = current.current;
    if (!c || c.id !== user?.id || !valid(c) || !c.ready) return;
    // Invalid AI results and oversized input must not corrupt the saved copy.
    if (!validSectionItems(section, items)) {
      window.alert("This change could not be saved. Please check the item format or reduce its length.");
      return;
    }
    c.entries[section] = { ...c.entries[section], items, dirty: true };
    publish(c);
    if (!c.guest && c.connected) void sync(c, false);
  }
  function retry() {
    const c = current.current;
    if (c && c.id === user?.id && valid(c)) void sync(c, true);
  }
  function resolve(choice: "local" | "cloud") {
    const c = current.current;
    if (!c || c.id !== user?.id || !valid(c) || c.running) return;
    if (!window.confirm(choice === "local" ? "Keep this device’s conflicting changes and replace those cloud sections?" : "Replace the conflicting local sections with their cloud versions?")) return;
    for (const section of sections) {
      const entry = c.entries[section];
      if (entry.conflict) {
        c.entries[section] = choice === "local" ?
          { items: entry.items, revision: entry.conflict.revision, dirty: true } :
          { items: entry.conflict.items, revision: entry.conflict.revision, dirty: false };
      }
    }
    publish(c);
    void sync(c, !c.connected);
  }
  const ready = view.id === user?.id && view.ready;
  return { data: ready ? view.data : empty, ready, status: view.status, update, retry, resolve };
}
