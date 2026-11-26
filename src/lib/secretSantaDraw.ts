import crypto from "crypto";
import type { SecretSantaExclusion } from "@/types/secretSanta";

export interface DrawFeasibilityResult {
  feasible: boolean;
  reason?: string;
  withoutHistoryFeasible?: boolean;
}

export interface DrawComputeResult {
  ok: true;
  pairings: Record<string, string>;
}

export interface DrawComputeError {
  ok: false;
  error: string;
}

function cryptoShuffle<T>(items: T[]): T[] {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function buildBlockedMap(
  participantIds: string[],
  exclusions: SecretSantaExclusion[],
  historicalPairs: Array<Record<string, string>>
): Map<string, Set<string>> {
  const idSet = new Set(participantIds);
  const blocked = new Map<string, Set<string>>();

  for (const id of participantIds) {
    // Rule 1: Nobody can draw themselves
    blocked.set(id, new Set([id]));
  }

  for (const ex of exclusions || []) {
    if (!idSet.has(ex.fromId) || !idSet.has(ex.toId)) continue;
    blocked.get(ex.fromId)?.add(ex.toId);
    if (ex.bidirectional) {
      blocked.get(ex.toId)?.add(ex.fromId);
    }
  }

  // Historical pairings are directional (pastGiver -> pastRecipient)
  for (const pastMap of historicalPairs || []) {
    if (!pastMap) continue;
    for (const [giverId, recipientId] of Object.entries(pastMap)) {
      if (idSet.has(giverId) && idSet.has(recipientId)) {
        blocked.get(giverId)?.add(recipientId);
      }
    }
  }

  return blocked;
}

function solveMatching(
  participantIds: string[],
  blocked: Map<string, Set<string>>,
  randomize: boolean
): Record<string, string> | null {
  const n = participantIds.length;
  if (n < 3) return null;

  const idSet = new Set(participantIds);
  if (idSet.size !== n) return null;

  // Build candidate lists
  const candidates = new Map<string, string[]>();
  for (const giverId of participantIds) {
    const blk = blocked.get(giverId) || new Set([giverId]);
    const allowed = participantIds.filter((rid) => !blk.has(rid));
    if (allowed.length === 0) return null;
    candidates.set(giverId, randomize ? cryptoShuffle(allowed) : allowed);
  }

  // Check reverse degree: every recipient must be reachable by at least 1 giver
  const incomingCount = new Map<string, number>();
  for (const id of participantIds) incomingCount.set(id, 0);
  for (const allowed of candidates.values()) {
    for (const rid of allowed) {
      incomingCount.set(rid, (incomingCount.get(rid) || 0) + 1);
    }
  }
  for (const id of participantIds) {
    if ((incomingCount.get(id) || 0) === 0) return null;
  }

  const assignment = new Map<string, string>();
  const usedRecipients = new Set<string>();
  const unassigned = new Set<string>(participantIds);

  // Backtracking with MRV (Minimum Remaining Values) heuristic
  let steps = 0;
  const MAX_STEPS = 250_000;

  function backtrack(): boolean {
    if (unassigned.size === 0) return true;
    steps += 1;
    if (steps > MAX_STEPS) return false;

    // Pick the unassigned giver with the fewest remaining valid recipients
    let bestGiver: string | null = null;
    let bestOptions: string[] = [];

    for (const giverId of unassigned) {
      const options = (candidates.get(giverId) || []).filter((r) => !usedRecipients.has(r));
      if (options.length === 0) return false; // Forward check failure
      if (bestGiver === null || options.length < bestOptions.length) {
        bestGiver = giverId;
        bestOptions = options;
        if (bestOptions.length === 1) break;
      }
    }

    if (!bestGiver) return false;

    unassigned.delete(bestGiver);
    for (const recipientId of bestOptions) {
      assignment.set(bestGiver, recipientId);
      usedRecipients.add(recipientId);

      if (backtrack()) return true;

      usedRecipients.delete(recipientId);
      assignment.delete(bestGiver);
    }
    unassigned.add(bestGiver);
    return false;
  }

  if (!backtrack()) return null;

  const result: Record<string, string> = {};
  for (const [giver, recipient] of assignment.entries()) {
    result[giver] = recipient;
  }
  return result;
}

function validatePairings(
  pairings: Record<string, string>,
  participantIds: string[],
  blocked: Map<string, Set<string>>
): boolean {
  const keys = Object.keys(pairings);
  if (keys.length !== participantIds.length) return false;

  const idSet = new Set(participantIds);
  const recipientsSeen = new Set<string>();

  for (const giverId of participantIds) {
    const recipientId = pairings[giverId];
    if (!recipientId || !idSet.has(recipientId)) return false;
    if (giverId === recipientId) return false;
    if (blocked.get(giverId)?.has(recipientId)) return false;
    if (recipientsSeen.has(recipientId)) return false;
    recipientsSeen.add(recipientId);
  }

  return recipientsSeen.size === participantIds.length;
}

/**
 * Checks whether a valid Secret Santa draw exists under current rules,
 * exclusions, and historical anti-repetition constraints.
 */
export function checkDrawFeasibility(
  participantIds: string[],
  exclusions: SecretSantaExclusion[],
  historicalPairs: Array<Record<string, string>> = []
): DrawFeasibilityResult {
  const uniqueIds = Array.from(new Set(participantIds));
  if (uniqueIds.length !== participantIds.length) {
    return {
      feasible: false,
      reason: "Sono presenti partecipanti duplicati nella lista."
    };
  }

  if (uniqueIds.length < 3) {
    return {
      feasible: false,
      reason:
        "Servono almeno 3 partecipanti per eseguire un'estrazione segreta (con 2 persone l'abbinamento sarebbe scontato)."
    };
  }

  const blockedWithHistory = buildBlockedMap(uniqueIds, exclusions, historicalPairs);
  const solutionWithHistory = solveMatching(uniqueIds, blockedWithHistory, false);

  if (solutionWithHistory && validatePairings(solutionWithHistory, uniqueIds, blockedWithHistory)) {
    return { feasible: true };
  }

  if (historicalPairs.length > 0) {
    const blockedNoHistory = buildBlockedMap(uniqueIds, exclusions, []);
    const solutionNoHistory = solveMatching(uniqueIds, blockedNoHistory, false);
    if (solutionNoHistory && validatePairings(solutionNoHistory, uniqueIds, blockedNoHistory)) {
      return {
        feasible: false,
        withoutHistoryFeasible: true,
        reason:
          "I vincoli combinati con lo storico delle edizioni precedenti non lasciano soluzioni possibili. Rimuovi un'edizione dallo storico o allenta qualche esclusione."
      };
    }
  }

  return {
    feasible: false,
    withoutHistoryFeasible: false,
    reason:
      "Le esclusioni impostate rendono impossibile trovare un abbinamento valido per tutti. Riduci i vincoli di esclusione."
  };
}

/**
 * Computes a cryptographically randomized, constraint-valid Secret Santa draw.
 */
export function computeSecretSantaDraw(
  participantIds: string[],
  exclusions: SecretSantaExclusion[],
  historicalPairs: Array<Record<string, string>> = []
): DrawComputeResult | DrawComputeError {
  const feasibility = checkDrawFeasibility(participantIds, exclusions, historicalPairs);
  if (!feasibility.feasible) {
    return {
      ok: false,
      error: feasibility.reason || "Impossibile calcolare un'estrazione valida."
    };
  }

  const blocked = buildBlockedMap(participantIds, exclusions, historicalPairs);
  const shuffledGivers = cryptoShuffle(participantIds);
  const pairings = solveMatching(shuffledGivers, blocked, true);

  if (!pairings || !validatePairings(pairings, participantIds, blocked)) {
    return {
      ok: false,
      error: "Errore interno durante la validazione dell'estrazione. Riprova."
    };
  }

  return { ok: true, pairings };
}
