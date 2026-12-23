import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { appSettings, auditLogs, erpRecords, syncEvents, users } from './schema.ts';

export async function getOrCreateUser(uid: string, email: string, displayName?: string) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: displayName || email.split('@')[0],
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database user sync failed. Please try again later.', { cause: error });
  }
}

export async function getErpSettingsFromPg() {
  try {
    const rows = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.id, 'config'));
    return rows[0] || null;
  } catch (error) {
    console.error('Database settings fetch failed:', error);
    throw new Error('Failed to load settings from PostgreSQL.', { cause: error });
  }
}

export async function saveErpSettingsToPg(payload: Record<string, unknown>, updatedBy: string) {
  try {
    const result = await db
      .insert(appSettings)
      .values({
        id: 'config',
        payload,
        updatedBy,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: appSettings.id,
        set: {
          payload,
          updatedBy,
          updatedAt: new Date(),
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database settings save failed:', error);
    throw new Error('Failed to save settings to PostgreSQL.', { cause: error });
  }
}

export async function recordSyncEventToPg(params: {
  siteKey: string;
  collectionName: string;
  recordId: string;
  direction?: string;
  userId?: number;
}) {
  try {
    const result = await db
      .insert(syncEvents)
      .values({
        siteKey: params.siteKey,
        collectionName: params.collectionName,
        recordId: params.recordId,
        direction: params.direction || 'PG_TO_FIREBASE',
        status: 'SYNCED',
        userId: params.userId,
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database sync event insert failed:', error);
    throw new Error('Failed to log inter-site sync event.', { cause: error });
  }
}

export async function getRecentSyncEventsFromPg() {
  try {
    return await db
      .select()
      .from(syncEvents)
      .orderBy(desc(syncEvents.syncedAt))
      .limit(20);
  } catch (error) {
    console.error('Database sync events query failed:', error);
    throw new Error('Failed to query inter-site sync status.', { cause: error });
  }
}

export async function listErpRecords(siteKey: string, collectionName: string) {
  try {
    const rows = await db
      .select()
      .from(erpRecords)
      .where(and(eq(erpRecords.siteKey, siteKey), eq(erpRecords.collectionName, collectionName)))
      .orderBy(desc(erpRecords.updatedAt), desc(erpRecords.id));

    return rows.map((row) => ({
      ...(typeof row.payload === 'object' && row.payload !== null ? (row.payload as Record<string, unknown>) : {}),
      id: row.docId,
    }));
  } catch (error) {
    console.error(`Failed to list ${collectionName}:`, error);
    throw new Error(`Failed to fetch ${collectionName} from PostgreSQL.`, { cause: error });
  }
}

export async function getErpRecord(
  siteKey: string,
  collectionName: string,
  docId: string
): Promise<Record<string, unknown> | null> {
  try {
    const rows = await db
      .select()
      .from(erpRecords)
      .where(
        and(
          eq(erpRecords.siteKey, siteKey),
          eq(erpRecords.collectionName, collectionName),
          eq(erpRecords.docId, docId)
        )
      )
      .limit(1);
    if (!rows[0]) return null;
    const payload =
      typeof rows[0].payload === 'object' && rows[0].payload !== null
        ? (rows[0].payload as Record<string, unknown>)
        : {};
    return { ...payload, id: rows[0].docId };
  } catch (error) {
    console.error(`Failed to fetch ${collectionName}/${docId}:`, error);
    throw new Error(`Failed to fetch record from ${collectionName}.`, { cause: error });
  }
}

export async function upsertErpRecord(
  siteKey: string,
  collectionName: string,
  docId: string,
  payload: Record<string, unknown>
) {
  try {
    const cleanPayload = { ...payload };
    delete cleanPayload.id;
    const nowIso = new Date().toISOString();
    const enriched: Record<string, unknown> = {
      ...cleanPayload,
      updatedAt: cleanPayload.updatedAt || nowIso,
      createdAt: cleanPayload.createdAt || nowIso,
    };

    const result = await db
      .insert(erpRecords)
      .values({
        siteKey,
        collectionName,
        docId,
        payload: enriched,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [erpRecords.siteKey, erpRecords.collectionName, erpRecords.docId],
        set: {
          payload: enriched,
          updatedAt: new Date(),
        },
      })
      .returning();

    if (collectionName === 'auditlogs') {
      await db.insert(auditLogs).values({
        siteKey,
        userId: String(enriched.userId || 'Opérateur'),
        action: String(enriched.action || 'Action ERP'),
      });
    }

    return {
      ...enriched,
      id: result[0].docId,
    };
  } catch (error) {
    console.error(`Failed to upsert ${collectionName}/${docId}:`, error);
    throw new Error(`Failed to save record in ${collectionName}.`, { cause: error });
  }
}

export async function updateErpRecord(
  siteKey: string,
  collectionName: string,
  docId: string,
  patch: Record<string, unknown>
) {
  try {
    const existing = await db
      .select()
      .from(erpRecords)
      .where(
        and(
          eq(erpRecords.siteKey, siteKey),
          eq(erpRecords.collectionName, collectionName),
          eq(erpRecords.docId, docId)
        )
      )
      .limit(1);

    const prevPayload =
      existing[0] && typeof existing[0].payload === 'object' && existing[0].payload !== null
        ? (existing[0].payload as Record<string, unknown>)
        : {};

    const cleanPatch = { ...patch };
    delete cleanPatch.id;

    const merged = {
      ...prevPayload,
      ...cleanPatch,
      updatedAt: new Date().toISOString(),
    };

    return await upsertErpRecord(siteKey, collectionName, docId, merged);
  } catch (error) {
    console.error(`Failed to update ${collectionName}/${docId}:`, error);
    throw new Error(`Failed to update record in ${collectionName}.`, { cause: error });
  }
}

export async function incrementErpRecordField(
  siteKey: string,
  collectionName: string,
  docId: string,
  field: string,
  delta: number
) {
  try {
    const existing = await db
      .select()
      .from(erpRecords)
      .where(
        and(
          eq(erpRecords.siteKey, siteKey),
          eq(erpRecords.collectionName, collectionName),
          eq(erpRecords.docId, docId)
        )
      )
      .limit(1);

    const prevPayload =
      existing[0] && typeof existing[0].payload === 'object' && existing[0].payload !== null
        ? (existing[0].payload as Record<string, unknown>)
        : {};

    const currentVal = Number(prevPayload[field] ?? 0);
    const nextVal = Math.max(0, currentVal + delta);

    return await upsertErpRecord(siteKey, collectionName, docId, {
      ...prevPayload,
      [field]: nextVal,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error(`Failed to increment ${field} on ${collectionName}/${docId}:`, error);
    throw new Error(`Failed to adjust ${field} in ${collectionName}.`, { cause: error });
  }
}

export async function deleteErpRecord(siteKey: string, collectionName: string, docId: string) {
  try {
    await db
      .delete(erpRecords)
      .where(
        and(
          eq(erpRecords.siteKey, siteKey),
          eq(erpRecords.collectionName, collectionName),
          eq(erpRecords.docId, docId)
        )
      );
    return { ok: true, id: docId };
  } catch (error) {
    console.error(`Failed to delete ${collectionName}/${docId}:`, error);
    throw new Error(`Failed to delete record from ${collectionName}.`, { cause: error });
  }
}
