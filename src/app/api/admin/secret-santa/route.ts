import { NextRequest, NextResponse } from "next/server";
import { checkAdminAuth } from "@/lib/adminAuth";
import { encryptJson, getEncryptionKeyInfo } from "@/lib/secretSantaCrypto";
import { checkDrawFeasibility, computeSecretSantaDraw } from "@/lib/secretSantaDraw";
import {
  deleteEdition,
  getAllEditions,
  getEditionById,
  loadHistoricalPairingsMap,
  sanitizeEditionId,
  saveEdition,
  toAdminEditionView
} from "@/lib/secretSantaStorage";
import { memberNameToSlug } from "@/types/absence";
import {
  SecretSantaEdition,
  SecretSantaExclusion,
  SecretSantaParticipant
} from "@/types/secretSanta";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

function jsonErr(error: string, status = 400, extra?: Record<string, unknown>) {
  return NextResponse.json({ success: false, error, ...extra }, { status, headers: NO_STORE });
}

export async function GET(req: NextRequest) {
  const auth = checkAdminAuth(req);
  if (!auth.authorized) return jsonErr(auth.error || "Non autorizzato.", auth.status || 401);

  try {
    const editions = await getAllEditions();
    return NextResponse.json(
      { success: true, keyInfo: getEncryptionKeyInfo(), editions: editions.map(toAdminEditionView) },
      { headers: NO_STORE }
    );
  } catch (err: unknown) {
    return jsonErr((err as Error)?.message || "Errore nel caricamento delle edizioni.", 500);
  }
}

export async function POST(req: NextRequest) {
  const auth = checkAdminAuth(req);
  if (!auth.authorized) return jsonErr(auth.error || "Non autorizzato.", auth.status || 401);

  try {
    const body = await req.json();
    const action = String(body?.action || "create");

    if (action === "create") {
      const title = String(body?.title || "").trim();
      const year = Number(body?.year) || new Date().getFullYear();
      if (!title) return jsonErr("Il titolo dell'edizione è obbligatorio.");

      let id = sanitizeEditionId(String(body?.id || `${title}-${year}`)) || `secret-santa-${year}-${Date.now()}`;
      if (await getEditionById(id)) id = `${id}-${Date.now().toString().slice(-4)}`;

      const seen = new Set<string>();
      const participants: SecretSantaParticipant[] = [];
      for (const rawName of Array.isArray(body?.initialMembers) ? body.initialMembers : []) {
        const name = String(rawName || "").trim();
        const pid = memberNameToSlug(name);
        if (!name || !pid || seen.has(pid)) continue;
        seen.add(pid);
        participants.push({ id: pid, name, isGuest: false });
      }

      const avoidHistoryEditionIds = Array.isArray(body?.avoidHistoryEditionIds)
        ? body.avoidHistoryEditionIds.map((x: unknown) => sanitizeEditionId(String(x))).filter(Boolean)
        : [];

      const now = new Date().toISOString();
      const saved = await saveEdition({
        id,
        title,
        year,
        status: "draft",
        budget: body?.budget ? String(body.budget).trim() : "",
        exchangeDate: body?.exchangeDate ? String(body.exchangeDate).trim() : "",
        exchangeTime: body?.exchangeTime ? String(body.exchangeTime).trim() : "",
        location: body?.location ? String(body.location).trim() : "",
        notes: body?.notes ? String(body.notes).trim() : "",
        guestAccessCode: body?.guestAccessCode ? String(body.guestAccessCode).trim() : "",
        allowAdminEmailReset: Boolean(body?.allowAdminEmailReset),
        avoidHistoryEditionIds,
        participants,
        exclusions: [],
        createdAt: now,
        updatedAt: now
      });

      return NextResponse.json(
        { success: true, edition: toAdminEditionView(saved) },
        { status: 201, headers: NO_STORE }
      );
    }

    const editionId = String(body?.id || "").trim();
    const edition = await getEditionById(editionId);
    if (!edition) return jsonErr("Edizione non trovata.", 404);

    if (action === "delete") {
      if (edition.status === "drawn") {
        return jsonErr("Archivia o annulla l'estrazione prima di eliminare l'edizione attiva.", 409);
      }
      await deleteEdition(edition.id);
      return NextResponse.json({ success: true }, { headers: NO_STORE });
    }

    if (action === "dry-run") {
      const historicalPairs = await loadHistoricalPairingsMap(edition.avoidHistoryEditionIds || []);
      const result = checkDrawFeasibility(
        edition.participants.map((p) => p.id),
        edition.exclusions || [],
        historicalPairs
      );
      return NextResponse.json({ success: true, ...result }, { headers: NO_STORE });
    }

    if (action === "draw") {
      if (edition.status === "drawn" && edition.pairingsEncrypted) {
        return jsonErr("L'estrazione è già stata eseguita per questa edizione.", 409);
      }
      if (edition.status === "archived") {
        return jsonErr("Non è possibile eseguire l'estrazione su un'edizione archiviata.", 409);
      }
      const otherActive = (await getAllEditions()).find((e) => e.id !== edition.id && e.status === "drawn");
      if (otherActive) {
        return jsonErr(
          `Esiste già un'edizione attiva ("${otherActive.title}"). Archiviala prima di lanciare una nuova estrazione.`,
          409
        );
      }
      const historicalPairs = await loadHistoricalPairingsMap(edition.avoidHistoryEditionIds || []);
      const drawResult = computeSecretSantaDraw(
        edition.participants.map((p) => p.id),
        edition.exclusions || [],
        historicalPairs
      );
      if (!drawResult.ok) return jsonErr(drawResult.error, 400);

      const saved = await saveEdition({
        ...edition,
        status: "drawn",
        pairingsEncrypted: encryptJson(drawResult.pairings),
        drawnAt: new Date().toISOString()
      });
      return NextResponse.json({ success: true, edition: toAdminEditionView(saved) }, { headers: NO_STORE });
    }

    if (action === "reset-draw") {
      const claimedCount = edition.participants.filter((p) => Boolean(p.claimedAt)).length;
      if (claimedCount > 0 && !body?.force) {
        return jsonErr(
          `${claimedCount} partecipante/i hanno già visualizzato il proprio abbinamento. Conferma per annullare comunque l'estrazione.`,
          409,
          { requiresForce: true, claimedCount }
        );
      }
      const saved = await saveEdition({
        ...edition,
        status: "draft",
        pairingsEncrypted: undefined,
        drawnAt: undefined,
        participants: edition.participants.map((p) => ({ id: p.id, name: p.name, isGuest: p.isGuest }))
      });
      return NextResponse.json({ success: true, edition: toAdminEditionView(saved) }, { headers: NO_STORE });
    }

    if (action === "reset-claim") {
      if (!edition.allowAdminEmailReset) {
        return jsonErr("Lo sblocco email da admin è disabilitato per questa edizione (protezione Organizzatore Cieco).", 403);
      }
      const participantId = String(body?.participantId || "").trim();
      const idx = edition.participants.findIndex((p) => p.id === participantId);
      if (idx === -1) return jsonErr("Partecipante non trovato.", 404);

      const target = edition.participants[idx];
      const participants = edition.participants.slice();
      participants[idx] = {
        id: target.id,
        name: target.name,
        isGuest: target.isGuest,
        adminResetCount: (target.adminResetCount || 0) + 1
      };
      const saved = await saveEdition({ ...edition, participants });
      return NextResponse.json({ success: true, edition: toAdminEditionView(saved) }, { headers: NO_STORE });
    }

    if (action === "update") {
      const next: SecretSantaEdition = { ...edition };
      if (typeof body.title === "string" && body.title.trim()) next.title = body.title.trim();
      if (body.year !== undefined && Number(body.year) > 2000) next.year = Number(body.year);
      if (typeof body.budget === "string") next.budget = body.budget.trim();
      if (typeof body.exchangeDate === "string") next.exchangeDate = body.exchangeDate.trim();
      if (typeof body.exchangeTime === "string") next.exchangeTime = body.exchangeTime.trim();
      if (typeof body.location === "string") next.location = body.location.trim();
      if (typeof body.notes === "string") next.notes = body.notes.trim();
      if (typeof body.guestAccessCode === "string") next.guestAccessCode = body.guestAccessCode.trim();
      if (typeof body.allowAdminEmailReset === "boolean") next.allowAdminEmailReset = body.allowAdminEmailReset;

      if (body.status === "archived") next.status = "archived";
      else if (body.status === "draft" && edition.status !== "drawn") next.status = "draft";

      const isLocked = next.status === "drawn" || next.status === "archived";

      if (Array.isArray(body.avoidHistoryEditionIds)) {
        if (isLocked) return jsonErr("Non puoi modificare lo storico dopo l'estrazione.", 409);
        next.avoidHistoryEditionIds = body.avoidHistoryEditionIds
          .map((x: unknown) => sanitizeEditionId(String(x)))
          .filter((hid: string) => Boolean(hid) && hid !== next.id);
      }

      if (Array.isArray(body.participants)) {
        if (isLocked) return jsonErr("La lista partecipanti è bloccata dopo l'estrazione.", 409);
        const prevMap = new Map(edition.participants.map((p) => [p.id, p]));
        const seen = new Set<string>();
        const updated: SecretSantaParticipant[] = [];
        for (const item of body.participants) {
          const name = String(item?.name || "").trim();
          const pid = memberNameToSlug(name);
          if (!name || !pid) continue;
          if (seen.has(pid)) return jsonErr(`Nome partecipante duplicato o ambiguo: "${name}".`);
          seen.add(pid);
          updated.push({ ...(prevMap.get(pid) || {}), id: pid, name, isGuest: Boolean(item?.isGuest) });
        }
        next.participants = updated;
        next.exclusions = (next.exclusions || []).filter(
          (ex) => seen.has(ex.fromId) && seen.has(ex.toId) && ex.fromId !== ex.toId
        );
      }

      if (Array.isArray(body.exclusions)) {
        if (isLocked) return jsonErr("Le esclusioni sono bloccate dopo l'estrazione.", 409);
        const validIds = new Set(next.participants.map((p) => p.id));
        const cleaned: SecretSantaExclusion[] = [];
        for (const ex of body.exclusions) {
          const fromId = String(ex?.fromId || "").trim();
          const toId = String(ex?.toId || "").trim();
          if (!fromId || !toId || fromId === toId || !validIds.has(fromId) || !validIds.has(toId)) continue;
          cleaned.push({
            id: String(ex?.id || `ex_${fromId}_${toId}`),
            fromId,
            toId,
            bidirectional: Boolean(ex?.bidirectional ?? true)
          });
        }
        next.exclusions = cleaned;
      }

      const saved = await saveEdition(next);
      return NextResponse.json({ success: true, edition: toAdminEditionView(saved) }, { headers: NO_STORE });
    }

    return jsonErr("Azione non valida.");
  } catch (err: unknown) {
    return jsonErr((err as Error)?.message || "Errore durante l'operazione.", 500);
  }
}
