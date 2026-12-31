import { test } from "node:test";
import assert from "node:assert/strict";
import { reconcile } from "../src/utils/useWorkspace.js";
import { validSectionItems } from "../src/utils/workspaceSchema.js";
import { workspaceDefaults } from "../src/utils/workspaceDefaults.js";
const data = workspaceDefaults();
test("workspace validation accepts real defaults and rejects invalid or oversized values", () => {
  for (const [section, items] of Object.entries(data)) assert.equal(validSectionItems(section as any, items), true);
  assert.equal(validSectionItems("tasks", [{ ...data.tasks[0], unexpected: true }]), false);
  assert.equal(validSectionItems("tasks", [{ ...data.tasks[0], notes: "a".repeat(12001) }]), false);
  assert.equal(validSectionItems("tasks", Array(501).fill(data.tasks[0])), false);
  assert.equal(validSectionItems("timeBlocks", [{ time: "99:00", duration: 45, taskId: "rest", activityName: "Rest", type: "rest" }]), false);
});
test("first run imports local data only if cloud is empty", () => {
  const local = { items: data.tasks, revision: null, dirty: true };
  assert.deepEqual(reconcile(local, { revision: 0, items: [] }), { ...local, revision: 0, conflict: undefined });
  assert.equal(reconcile(local, { revision: 1, items: [] }).conflict?.revision, 1);
  assert.deepEqual(reconcile({ ...local, dirty: false }, { revision: 1, items: [] }), { revision: 1, items: [], dirty: false });
});
test("offline changes retain a base revision and conflicts never overwrite local edits", () => {
  const local = { items: data.tasks, revision: 1, dirty: true };
  const changed = { revision: 2, items: [] };
  assert.deepEqual(reconcile(local, { revision: 1, items: [] }), { ...local, conflict: undefined });
  assert.deepEqual(reconcile(local, changed), { ...local, conflict: changed });
  assert.deepEqual(reconcile(local, { revision: 2, items: data.tasks }), { revision: 2, items: data.tasks, dirty: false });
});
