import type { Db } from "mongodb";
import { sections, isSection, validRevision, validSectionItems, type WorkspaceRecord, type WorkspaceRecords, type WorkspaceSection } from "../src/utils/workspaceSchema.js";

interface StoredSection extends WorkspaceRecord {
  _id: string;
  accountId: string;
  section: WorkspaceSection;
  updatedAt: Date;
}

export async function readWorkspace(db: Db, accountId: string): Promise<WorkspaceRecords> {
  const result: WorkspaceRecords = {};
  const records = await db.collection<StoredSection>("workspace").find({
    _id: { $in: sections.map(section => accountId + ":" + section) }, accountId,
  }).toArray();
  for (const record of records) {
    if (isSection(record.section)) result[record.section] = { revision: record.revision, items: record.items };
  }
  return result;
}

export async function writeWorkspace(db: Db, accountId: string, body: unknown):
  Promise<{ status: number; data: Record<string, unknown> }> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { status: 400, data: { error: "Invalid workspace request." } };
  const { section, items, expectedRevision, accountId: intendedAccount } = body as Record<string, unknown>;
  if (intendedAccount !== accountId) return { status: 403, data: { error: "Workspace account has changed." } };
  if (!isSection(section) || !validRevision(expectedRevision) || !validSectionItems(section, items)) {
    return { status: 400, data: { error: "Workspace data is invalid or exceeds the size limit." } };
  }
  const collection = db.collection<StoredSection>("workspace");
  const _id = accountId + ":" + section;
  const record: StoredSection = { _id, accountId, section, revision: expectedRevision + 1, items, updatedAt: new Date() };
  try {
    if (expectedRevision === 0) {
      await collection.insertOne(record);
      return { status: 200, data: { revision: 1 } };
    }
    const result = await collection.replaceOne({ _id, accountId, revision: expectedRevision }, record);
    if (result.matchedCount === 1) return { status: 200, data: { revision: record.revision } };
  } catch (error: any) {
    if (error?.code !== 11000) throw error;
  }
  const current = await collection.findOne({ _id, accountId });
  return { status: 409, data: {
    error: "This workspace changed on another device.",
    current: current ? { revision: current.revision, items: current.items } : { revision: 0, items: [] },
  } };
}
