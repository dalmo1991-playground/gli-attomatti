import { put, get, del } from "@vercel/blob";
import fs from "fs";
import path from "path";
import {
  ActiveSecretSantaSummary,
  AdminEditionView,
  AdminParticipantView,
  ParticipantEditionView,
  ParticipantPublicRow,
  SecretSantaEdition,
  SecretSantaEditionIndexEntry,
  SecretSantaIndex
} from "@/types/secretSanta";
import { decryptJson } from "@/lib/secretSantaCrypto";

const isVercel = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const LOCAL_DIR = isVercel
  ? path.join("/tmp", ".data", "secret-santa")
  : path.join(process.cwd(), ".data", "secret-santa");

const INDEX_KEY = "secret-santa/index.json";

function getBlobToken(): string | undefined {
  const raw = process.env.BLOB_READ_WRITE_TOKEN;
  if (!raw) return undefined;
  const clean = raw.trim().replace(/^["']|["']$/g, "").trim();
  return clean || undefined;
}

export function sanitizeEditionId(raw: string): string {
  return (raw || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function getEditionBlobPath(id: string): string {
  return `secret-santa/editions/${sanitizeEditionId(id)}.json`;
}

function getLocalFilePath(relativePath: string): string {
  return path.join(LOCAL_DIR, relativePath);
}

function ensureLocalDirForFile(filePath: string) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

async function readPrivateJson<T>(blobPath: string): Promise<T | null> {
  const token = getBlobToken();

  if (token) {
    try {
      const res = await get(blobPath, { access: "private", token, useCache: false });
      if (res?.statusCode === 200 && res.stream) {
        const text = await new Response(res.stream).text();
        return JSON.parse(text) as T;
      }
    } catch {
      // Not found or unreadable
    }
    return null;
  }

  // Local file fallback
  try {
    const localPath = getLocalFilePath(blobPath.replace(/^secret-santa\//, ""));
    if (fs.existsSync(localPath)) {
      const content = fs.readFileSync(localPath, "utf-8");
      return JSON.parse(content) as T;
    }
  } catch {
    // Ignore local read error
  }
  return null;
}

async function writePrivateJson<T>(blobPath: string, payload: T): Promise<void> {
  const token = getBlobToken();
  const serialized = JSON.stringify(payload);

  if (token) {
    await put(blobPath, serialized, {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
      token
    });
    return;
  }

  const localPath = getLocalFilePath(blobPath.replace(/^secret-santa\//, ""));
  ensureLocalDirForFile(localPath);
  fs.writeFileSync(localPath, JSON.stringify(payload, null, 2), "utf-8");
}

async function deletePrivateJson(blobPath: string): Promise<void> {
  const token = getBlobToken();

  if (token) {
    try {
      await del(blobPath, { token });
    } catch {
      // Ignore if missing
    }
    return;
  }

  const localPath = getLocalFilePath(blobPath.replace(/^secret-santa\//, ""));
  if (fs.existsSync(localPath)) {
    fs.unlinkSync(localPath);
  }
}

export async function getSecretSantaIndex(): Promise<SecretSantaIndex> {
  const existing = await readPrivateJson<SecretSantaIndex>(INDEX_KEY);
  if (existing && Array.isArray(existing.editions)) {
    return existing;
  }
  return { activeEditionId: null, editions: [] };
}

export async function saveSecretSantaIndex(index: SecretSantaIndex): Promise<void> {
  await writePrivateJson(INDEX_KEY, index);
}

export async function getEditionById(id: string): Promise<SecretSantaEdition | null> {
  const cleanId = sanitizeEditionId(id);
  if (!cleanId) return null;
  return await readPrivateJson<SecretSantaEdition>(getEditionBlobPath(cleanId));
}

export async function saveEdition(edition: SecretSantaEdition): Promise<SecretSantaEdition> {
  const cleanId = sanitizeEditionId(edition.id);
  if (!cleanId) {
    throw new Error("ID edizione non valido.");
  }

  const normalized: SecretSantaEdition = {
    ...edition,
    id: cleanId,
    updatedAt: new Date().toISOString()
  };

  await writePrivateJson(getEditionBlobPath(cleanId), normalized);

  const index = await getSecretSantaIndex();
  const entry: SecretSantaEditionIndexEntry = {
    id: cleanId,
    title: normalized.title,
    year: normalized.year,
    status: normalized.status,
    drawnAt: normalized.drawnAt,
    createdAt: normalized.createdAt,
    updatedAt: normalized.updatedAt
  };

  const otherEditions = index.editions.filter((e) => e.id !== cleanId);
  const nextEditions = [entry, ...otherEditions].sort((a, b) => {
    if (b.year !== a.year) return b.year - a.year;
    return b.updatedAt.localeCompare(a.updatedAt);
  });

  // Determine active edition: only "drawn" editions are active for participants
  let nextActiveId = index.activeEditionId;
  if (normalized.status === "drawn") {
    nextActiveId = cleanId;
  } else if (nextActiveId === cleanId) {
    const fallbackDrawn = nextEditions.find((e) => e.status === "drawn");
    nextActiveId = fallbackDrawn ? fallbackDrawn.id : null;
  }

  await saveSecretSantaIndex({
    activeEditionId: nextActiveId,
    editions: nextEditions
  });

  return normalized;
}

export async function deleteEdition(id: string): Promise<void> {
  const cleanId = sanitizeEditionId(id);
  if (!cleanId) return;

  await deletePrivateJson(getEditionBlobPath(cleanId));

  const index = await getSecretSantaIndex();
  const nextEditions = index.editions.filter((e) => e.id !== cleanId);
  let nextActiveId = index.activeEditionId === cleanId ? null : index.activeEditionId;
  if (!nextActiveId) {
    const fallbackDrawn = nextEditions.find((e) => e.status === "drawn");
    nextActiveId = fallbackDrawn ? fallbackDrawn.id : null;
  }

  await saveSecretSantaIndex({
    activeEditionId: nextActiveId,
    editions: nextEditions
  });
}

export async function getAllEditions(): Promise<SecretSantaEdition[]> {
  const index = await getSecretSantaIndex();
  const results = await Promise.all(index.editions.map((entry) => getEditionById(entry.id)));
  return results.filter((e): e is SecretSantaEdition => e !== null);
}

/**
 * Returns the currently active edition (only if status === "drawn").
 */
export async function getActiveSecretSantaEdition(): Promise<SecretSantaEdition | null> {
  const index = await getSecretSantaIndex();
  if (index.activeEditionId) {
    const edition = await getEditionById(index.activeEditionId);
    if (edition && edition.status === "drawn") {
      return edition;
    }
  }

  const drawnEntry = index.editions.find((e) => e.status === "drawn");
  if (!drawnEntry) return null;

  const edition = await getEditionById(drawnEntry.id);
  return edition && edition.status === "drawn" ? edition : null;
}

export async function getActiveSecretSantaSummary(): Promise<ActiveSecretSantaSummary | null> {
  try {
    const edition = await getActiveSecretSantaEdition();
    if (!edition) return null;

    return {
      id: edition.id,
      title: edition.title,
      year: edition.year,
      status: edition.status,
      budget: edition.budget,
      exchangeDate: edition.exchangeDate,
      claimedCount: edition.participants.filter((p) => Boolean(p.claimedAt)).length,
      totalParticipants: edition.participants.length
    };
  } catch {
    return null;
  }
}

/**
 * Decrypts historical pairings maps in memory ONLY for draw / feasibility checks.
 * Never exposed to any API response or log.
 */
export async function loadHistoricalPairingsMap(
  editionIds: string[]
): Promise<Array<Record<string, string>>> {
  const maps: Array<Record<string, string>> = [];
  for (const rawId of editionIds || []) {
    const ed = await getEditionById(rawId);
    if (!ed || !ed.pairingsEncrypted) continue;
    try {
      const parsed = decryptJson<Record<string, string>>(ed.pairingsEncrypted);
      if (parsed && typeof parsed === "object") {
        maps.push(parsed);
      }
    } catch {
      // Skip unreadable historical file without failing
    }
  }
  return maps;
}

/**
 * Strictly sanitized DTO for Admin UI (Blind Admin: no pairings, no emails, no hashes).
 */
export function toAdminEditionView(edition: SecretSantaEdition): AdminEditionView {
  const now = Date.now();
  const participants: AdminParticipantView[] = (edition.participants || []).map((p) => ({
    id: p.id,
    name: p.name,
    isGuest: Boolean(p.isGuest),
    hasClaimed: Boolean(p.claimedAt),
    claimedAt: p.claimedAt,
    lastAccessAt: p.lastAccessAt,
    accessCount: p.accessCount || 0,
    hasRecoveryPending: Boolean(
      p.recoveryTokenHash &&
        p.recoveryTokenExpiresAt &&
        new Date(p.recoveryTokenExpiresAt).getTime() > now
    ),
    recoveryCount: p.recoveryCount || 0,
    adminResetCount: p.adminResetCount || 0
  }));

  return {
    id: edition.id,
    title: edition.title,
    year: edition.year,
    status: edition.status,
    budget: edition.budget,
    exchangeDate: edition.exchangeDate,
    exchangeTime: edition.exchangeTime,
    location: edition.location,
    notes: edition.notes,
    guestAccessCode: edition.guestAccessCode,
    allowAdminEmailReset: Boolean(edition.allowAdminEmailReset),
    avoidHistoryEditionIds: edition.avoidHistoryEditionIds || [],
    participants,
    exclusions: edition.exclusions || [],
    hasPairings: Boolean(edition.pairingsEncrypted),
    claimedCount: participants.filter((p) => p.hasClaimed).length,
    drawnAt: edition.drawnAt,
    createdAt: edition.createdAt,
    updatedAt: edition.updatedAt
  };
}

/**
 * Strictly sanitized DTO for Participant UI (no pairings, no exclusions, no emails, no guest code).
 */
export function toParticipantEditionView(edition: SecretSantaEdition): ParticipantEditionView {
  const participants: ParticipantPublicRow[] = (edition.participants || [])
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, "it"))
    .map((p) => ({
      id: p.id,
      name: p.name,
      isGuest: Boolean(p.isGuest),
      hasClaimed: Boolean(p.claimedAt)
    }));

  return {
    id: edition.id,
    title: edition.title,
    year: edition.year,
    status: edition.status,
    budget: edition.budget,
    exchangeDate: edition.exchangeDate,
    exchangeTime: edition.exchangeTime,
    location: edition.location,
    notes: edition.notes,
    hasGuestAccessCode: Boolean(edition.guestAccessCode && edition.guestAccessCode.trim()),
    participants,
    drawnAt: edition.drawnAt
  };
}
