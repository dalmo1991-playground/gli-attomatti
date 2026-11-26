"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Copy,
  EyeOff,
  Gift,
  History,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users
} from "lucide-react";
import { useAdmin } from "../context/AdminContext";
import { AdminSection } from "../components/ui/AdminSection";
import { FormField } from "../components/ui/FormField";
import { DEFAULT_MEMBERS, memberNameToSlug } from "@/types/absence";
import { AdminEditionView, SecretSantaExclusion } from "@/types/secretSanta";

interface KeyInfoState {
  mode: "dedicated" | "derived" | "dev-fallback";
  label: string;
}

interface FeasibilityState {
  feasible: boolean;
  reason?: string;
  withoutHistoryFeasible?: boolean;
}

export function SecretSantaTab() {
  const { content, adminSecret } = useAdmin();
  const companyMembers: string[] = useMemo(() => {
    const configured = content?.pages?.attori?.assenze_members;
    const base = Array.isArray(configured) && configured.length > 0 ? configured : DEFAULT_MEMBERS;
    return base.slice().sort((a: string, b: string) => a.localeCompare(b, "it"));
  }, [content]);

  const [editions, setEditions] = useState<AdminEditionView[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [keyInfo, setKeyInfo] = useState<KeyInfoState | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isDrawing, setIsDrawing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // New edition form
  const [showNewForm, setShowNewForm] = useState(false);
  const [newTitle, setNewTitle] = useState(`Secret Santa ${new Date().getFullYear()}`);
  const [newYear, setNewYear] = useState<number>(new Date().getFullYear());
  const [newBudget, setNewBudget] = useState("20 CHF");

  // Add guest input
  const [guestName, setGuestName] = useState("");
  const [memberNameInput, setMemberNameInput] = useState("");

  // New exclusion form
  const [exFrom, setExFrom] = useState("");
  const [exTo, setExTo] = useState("");
  const [exBidirectional, setExBidirectional] = useState(true);

  // Feasibility
  const [feasibility, setFeasibility] = useState<FeasibilityState | null>(null);
  const [isCheckingFeasibility, setIsCheckingFeasibility] = useState(false);

  // Copy feedback
  const [copiedGuestLink, setCopiedGuestLink] = useState(false);

  const authHeaders = useMemo(
    () => ({
      "Content-Type": "application/json",
      "x-admin-secret": adminSecret || ""
    }),
    [adminSecret]
  );

  const loadEditions = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/secret-santa", {
        headers: { "x-admin-secret": adminSecret || "" }
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Errore durante il caricamento Secret Santa.");
      }
      const list: AdminEditionView[] = json.editions || [];
      setEditions(list);
      setKeyInfo(json.keyInfo || null);
      setSelectedId((prev) => {
        if (prev && list.some((e) => e.id === prev)) return prev;
        const drawn = list.find((e) => e.status === "drawn");
        return drawn?.id || list[0]?.id || "";
      });
    } catch (err: unknown) {
      setErrorMsg((err as Error)?.message || "Errore di connessione.");
    } finally {
      setIsLoading(false);
    }
  }, [adminSecret]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/admin/secret-santa", {
      headers: { "x-admin-secret": adminSecret || "" }
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || "Errore durante il caricamento Secret Santa.");
        }
        if (cancelled) return;
        const list: AdminEditionView[] = json.editions || [];
        setEditions(list);
        setKeyInfo(json.keyInfo || null);
        setSelectedId((prev) => {
          if (prev && list.some((e) => e.id === prev)) return prev;
          const drawn = list.find((e) => e.status === "drawn");
          return drawn?.id || list[0]?.id || "";
        });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setErrorMsg((err as Error)?.message || "Errore di connessione.");
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [adminSecret]);

  const currentEdition = useMemo(
    () => editions.find((e) => e.id === selectedId) || null,
    [editions, selectedId]
  );

  const archivedEditions = useMemo(
    () => editions.filter((e) => e.id !== currentEdition?.id && e.hasPairings),
    [editions, currentEdition?.id]
  );

  const editionIdForCheck = currentEdition?.id;
  const editionStatusForCheck = currentEdition?.status;
  const participantsLenForCheck = currentEdition?.participants.length ?? 0;
  const exclusionsLenForCheck = currentEdition?.exclusions.length ?? 0;
  const historyLenForCheck = currentEdition?.avoidHistoryEditionIds.length ?? 0;

  useEffect(() => {
    if (!editionIdForCheck || editionStatusForCheck !== "draft") {
      return;
    }

    let cancelled = false;
    fetch("/api/admin/secret-santa", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ action: "dry-run", id: editionIdForCheck })
    })
      .then(async (res) => {
        const json = await res.json();
        if (!cancelled && res.ok && json.success) {
          setFeasibility({
            feasible: Boolean(json.feasible),
            reason: json.reason,
            withoutHistoryFeasible: json.withoutHistoryFeasible
          });
        }
      })
      .catch(() => {
        // Ignore silent dry-run errors
      })
      .finally(() => {
        if (!cancelled) setIsCheckingFeasibility(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    editionIdForCheck,
    editionStatusForCheck,
    participantsLenForCheck,
    exclusionsLenForCheck,
    historyLenForCheck,
    authHeaders
  ]);

  const showToastSuccess = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(null), 4000);
  };

  const patchEdition = async (
    editionId: string,
    payload: Record<string, unknown>,
    successText?: string
  ) => {
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/secret-santa", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ action: "update", id: editionId, ...payload })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Errore durante il salvataggio.");
      }
      setEditions((prev) => prev.map((e) => (e.id === editionId ? json.edition : e)));
      if (successText) showToastSuccess(successText);
    } catch (err: unknown) {
      setErrorMsg((err as Error)?.message || "Errore durante il salvataggio.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateEdition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const lastArchived = editions
        .filter((ed) => ed.hasPairings)
        .sort((a, b) => b.year - a.year)[0];

      const res = await fetch("/api/admin/secret-santa", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          action: "create",
          title: newTitle.trim(),
          year: Number(newYear) || new Date().getFullYear(),
          budget: newBudget.trim(),
          initialMembers: companyMembers,
          avoidHistoryEditionIds: lastArchived ? [lastArchived.id] : []
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Impossibile creare l'edizione.");
      }
      setEditions((prev) => [json.edition, ...prev]);
      setSelectedId(json.edition.id);
      setShowNewForm(false);
      showToastSuccess("Nuova edizione creata con i membri della compagnia!");
    } catch (err: unknown) {
      setErrorMsg((err as Error)?.message || "Errore durante la creazione.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleImportCompanyMembers = () => {
    if (!currentEdition) return;
    const existingIds = new Set(currentEdition.participants.map((p) => p.id));
    const merged = [
      ...currentEdition.participants.map((p) => ({ name: p.name, isGuest: p.isGuest })),
      ...companyMembers
        .filter((name) => !existingIds.has(memberNameToSlug(name)))
        .map((name) => ({ name, isGuest: false }))
    ];
    patchEdition(
      currentEdition.id,
      { participants: merged },
      "Membri della compagnia importati nella lista."
    );
  };

  const handleAddParticipant = (name: string, isGuest: boolean) => {
    if (!currentEdition) return;
    const clean = name.trim();
    if (!clean) return;
    const pid = memberNameToSlug(clean);
    if (!pid) return;
    if (currentEdition.participants.some((p) => p.id === pid)) {
      setErrorMsg(`"${clean}" è già presente nella lista partecipanti.`);
      return;
    }
    const next = [
      ...currentEdition.participants.map((p) => ({ name: p.name, isGuest: p.isGuest })),
      { name: clean, isGuest }
    ];
    if (isGuest) setGuestName("");
    else setMemberNameInput("");
    patchEdition(currentEdition.id, { participants: next }, `"${clean}" aggiunto.`);
  };

  const handleRemoveParticipant = (participantId: string) => {
    if (!currentEdition) return;
    const next = currentEdition.participants
      .filter((p) => p.id !== participantId)
      .map((p) => ({ name: p.name, isGuest: p.isGuest }));
    patchEdition(currentEdition.id, { participants: next });
  };

  const handleAddExclusion = () => {
    if (!currentEdition || !exFrom || !exTo || exFrom === exTo) return;
    const exists = currentEdition.exclusions.some(
      (ex) =>
        (ex.fromId === exFrom && ex.toId === exTo) ||
        (ex.bidirectional && ex.fromId === exTo && ex.toId === exFrom)
    );
    if (exists) {
      setErrorMsg("Questa esclusione è già presente.");
      return;
    }
    const next: SecretSantaExclusion[] = [
      ...currentEdition.exclusions,
      {
        id: `ex_${Date.now()}`,
        fromId: exFrom,
        toId: exTo,
        bidirectional: exBidirectional
      }
    ];
    setExFrom("");
    setExTo("");
    patchEdition(currentEdition.id, { exclusions: next }, "Esclusione aggiunta.");
  };

  const handleRemoveExclusion = (exId: string) => {
    if (!currentEdition) return;
    const next = currentEdition.exclusions.filter((e) => e.id !== exId);
    patchEdition(currentEdition.id, { exclusions: next });
  };

  const handleToggleHistory = (histId: string) => {
    if (!currentEdition) return;
    const current = currentEdition.avoidHistoryEditionIds || [];
    const next = current.includes(histId)
      ? current.filter((x) => x !== histId)
      : [...current, histId];
    patchEdition(currentEdition.id, { avoidHistoryEditionIds: next });
  };

  const handleDraw = async () => {
    if (!currentEdition) return;
    if (
      !window.confirm(
        `Vuoi eseguire l'estrazione cieca per "${currentEdition.title}"? Nessuno (incluso te) vedrà gli abbinamenti e l'edizione diventerà subito attiva.`
      )
    ) {
      return;
    }

    setIsDrawing(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/secret-santa", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ action: "draw", id: currentEdition.id })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Errore durante l'estrazione.");
      }
      setEditions((prev) => prev.map((e) => (e.id === currentEdition.id ? json.edition : e)));
      showToastSuccess("Estrazione cieca completata! Gli abbinamenti sono cifrati e attivi.");
    } catch (err: unknown) {
      setErrorMsg((err as Error)?.message || "Errore durante l'estrazione.");
    } finally {
      setIsDrawing(false);
    }
  };

  const handleResetDraw = async () => {
    if (!currentEdition) return;
    const claimed = currentEdition.claimedCount;
    const confirmText =
      claimed > 0
        ? `ATTENZIONE: ${claimed} partecipante/i hanno già visualizzato il proprio abbinamento! Annullando l'estrazione tutti i vecchi biglietti verranno cancellati. Confermi?`
        : `Vuoi annullare l'estrazione di "${currentEdition.title}" per modificare partecipanti o esclusioni?`;
    if (!window.confirm(confirmText)) return;

    setIsDrawing(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/secret-santa", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ action: "reset-draw", id: currentEdition.id, force: claimed > 0 })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Errore durante l'annullamento.");
      }
      setEditions((prev) => prev.map((e) => (e.id === currentEdition.id ? json.edition : e)));
      showToastSuccess("Estrazione annullata: l'edizione è tornata in bozza.");
    } catch (err: unknown) {
      setErrorMsg((err as Error)?.message || "Errore durante l'annullamento.");
    } finally {
      setIsDrawing(false);
    }
  };

  const handleResetParticipantEmail = async (participantId: string, participantName: string) => {
    if (!currentEdition) return;
    if (
      !window.confirm(
        `Vuoi azzerare l'email di recupero per "${participantName}"? Questa azione lascia una traccia visibile sul biglietto del partecipante.`
      )
    ) {
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/secret-santa", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ action: "reset-claim", id: currentEdition.id, participantId })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Errore durante lo sblocco.");
      }
      setEditions((prev) => prev.map((e) => (e.id === currentEdition.id ? json.edition : e)));
      showToastSuccess(`Email di ${participantName} resettata (azione tracciata).`);
    } catch (err: unknown) {
      setErrorMsg((err as Error)?.message || "Errore durante lo sblocco.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteEdition = async () => {
    if (!currentEdition) return;
    if (
      !window.confirm(
        `Vuoi eliminare definitivamente "${currentEdition.title}"? Se la elimini non potrà più essere usata nello storico.`
      )
    ) {
      return;
    }
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/admin/secret-santa", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ action: "delete", id: currentEdition.id })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Errore durante l'eliminazione.");
      }
      const remaining = editions.filter((e) => e.id !== currentEdition.id);
      setEditions(remaining);
      setSelectedId(remaining[0]?.id || "");
      showToastSuccess("Edizione eliminata.");
    } catch (err: unknown) {
      setErrorMsg((err as Error)?.message || "Errore durante l'eliminazione.");
    } finally {
      setIsSaving(false);
    }
  };

  const copyGuestLink = () => {
    const url = `${window.location.origin}/secret-santa`;
    navigator.clipboard.writeText(url);
    setCopiedGuestLink(true);
    setTimeout(() => setCopiedGuestLink(false), 2500);
  };

  const statusBadge = (status: string) => {
    if (status === "drawn") {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-primary/15 text-primary border border-primary/25">
          Estratto & Attivo
        </span>
      );
    }
    if (status === "archived") {
      return (
        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-muted text-foreground/60 border border-foreground/10">
          Archiviato
        </span>
      );
    }
    return (
      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-secondary/15 text-secondary border border-secondary/25">
        Bozza
      </span>
    );
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-7 h-7 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Blind Admin Banner */}
      <div className="rounded-3xl border border-primary/25 bg-primary/5 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
            <EyeOff className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-bold text-sm text-foreground">
                Modalità Organizzatore Cieco Attiva
              </h4>
              {keyInfo && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-background border border-foreground/10 text-foreground/70">
                  <KeyRound className="w-3 h-3 text-primary" />
                  {keyInfo.label}
                </span>
              )}
            </div>
            <p className="text-xs text-foreground/65 leading-relaxed">
              Gli abbinamenti e le email dei partecipanti sono cifrati in AES-256-GCM su Blob privato. Le email di recupero inviano solo un link diretto senza nomi: nessuno può sbirciare chi ha pescato chi.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={loadEditions}
          className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-xl bg-background border border-foreground/10 hover:border-primary/40 text-foreground transition-all shrink-0 self-start sm:self-center"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Aggiorna stato
        </button>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-primary/10 border border-primary/30 text-primary text-sm font-medium flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-2xl bg-secondary/15 border border-secondary/30 text-foreground text-sm font-medium flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-secondary shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Edition Selector & Creation */}
      <AdminSection
        title="Secret Santa"
        description="Gestisci le edizioni annuali, i vincoli di esclusione e lo storico anti-ripetizione."
        icon={Gift}
        action={
          <button
            type="button"
            onClick={() => setShowNewForm((prev) => !prev)}
            className="inline-flex items-center gap-2 bg-primary text-primary-foreground font-bold text-xs px-4 py-2.5 rounded-xl shadow-md hover:bg-primary/90 transition-all"
          >
            <Plus className="w-4 h-4" />
            Nuova Edizione
          </button>
        }
      >
        {showNewForm && (
          <form
            onSubmit={handleCreateEdition}
            className="p-5 rounded-2xl bg-background/80 border border-primary/25 space-y-4"
          >
            <h4 className="text-sm font-bold text-foreground">Crea una nuova edizione</h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <FormField
                label="Titolo edizione"
                value={newTitle}
                onChange={setNewTitle}
                placeholder="Es. Secret Santa Natale 2026"
                required
              />
              <FormField
                label="Anno"
                type="number"
                value={newYear}
                onChange={(v) => setNewYear(Number(v))}
                required
              />
              <FormField
                label="Budget indicativo"
                value={newBudget}
                onChange={setNewBudget}
                placeholder="Es. 20 CHF"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewForm(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-foreground/60 hover:text-foreground"
              >
                Annulla
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 bg-primary text-primary-foreground font-bold text-xs px-4 py-2 rounded-xl hover:bg-primary/90 disabled:opacity-50"
              >
                {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Crea con membri compagnia
              </button>
            </div>
          </form>
        )}

        {editions.length === 0 ? (
          <div className="text-center py-10 space-y-3 bg-background/50 rounded-2xl border border-foreground/5">
            <Gift className="w-10 h-10 text-primary/50 mx-auto" />
            <p className="text-sm text-foreground/70 font-medium">
              Nessuna edizione Secret Santa creata finora.
            </p>
            <button
              type="button"
              onClick={() => setShowNewForm(true)}
              className="inline-flex items-center gap-1.5 bg-primary text-primary-foreground font-bold text-xs px-4 py-2 rounded-xl"
            >
              <Plus className="w-4 h-4" />
              Crea prima edizione
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {editions.map((ed) => (
              <button
                key={ed.id}
                type="button"
                onClick={() => setSelectedId(ed.id)}
                className={`px-4 py-2.5 rounded-2xl text-xs font-bold border transition-all flex items-center gap-2 ${
                  ed.id === currentEdition?.id
                    ? "bg-primary/15 border-primary text-foreground shadow-sm"
                    : "bg-background/70 border-foreground/10 text-foreground/70 hover:border-foreground/25"
                }`}
              >
                <span>{ed.title}</span>
                {statusBadge(ed.status)}
              </button>
            ))}
          </div>
        )}
      </AdminSection>

      {currentEdition && (
        <>
          {/* Details & Guest Code */}
          <AdminSection
            title="Dettagli Evento & Ospiti"
            description="Informazioni mostrate ai partecipanti sul biglietto e accesso opzionale per ospiti esterni."
            action={statusBadge(currentEdition.status)}
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField
                label="Titolo"
                value={currentEdition.title}
                onChange={(v) =>
                  setEditions((prev) =>
                    prev.map((e) => (e.id === currentEdition.id ? { ...e, title: v } : e))
                  )
                }
              />
              <FormField
                label="Budget"
                value={currentEdition.budget || ""}
                onChange={(v) =>
                  setEditions((prev) =>
                    prev.map((e) => (e.id === currentEdition.id ? { ...e, budget: v } : e))
                  )
                }
                placeholder="Es. 20 CHF"
              />
              <FormField
                label="Data scambio regali"
                type="date"
                value={currentEdition.exchangeDate || ""}
                onChange={(v) =>
                  setEditions((prev) =>
                    prev.map((e) => (e.id === currentEdition.id ? { ...e, exchangeDate: v } : e))
                  )
                }
              />
              <FormField
                label="Ora scambio regali"
                type="time"
                value={currentEdition.exchangeTime || ""}
                onChange={(v) =>
                  setEditions((prev) =>
                    prev.map((e) => (e.id === currentEdition.id ? { ...e, exchangeTime: v } : e))
                  )
                }
              />
              <FormField
                label="Luogo"
                value={currentEdition.location || ""}
                onChange={(v) =>
                  setEditions((prev) =>
                    prev.map((e) => (e.id === currentEdition.id ? { ...e, location: v } : e))
                  )
                }
                placeholder="Es. Cena di Natale Gli Attomatti"
              />
              <div className="space-y-2">
                <FormField
                  label="Codice accesso ospiti (/secret-santa)"
                  value={currentEdition.guestAccessCode || ""}
                  onChange={(v) =>
                    setEditions((prev) =>
                      prev.map((e) =>
                        e.id === currentEdition.id ? { ...e, guestAccessCode: v } : e
                      )
                    )
                  }
                  placeholder="Lascia vuoto se non ci sono ospiti esterni"
                  helpText="Gli ospiti usano questo codice su /secret-santa senza vedere Assenze o Check-in."
                />
                <button
                  type="button"
                  onClick={copyGuestLink}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copiedGuestLink ? "Link /secret-santa copiato!" : "Copia link ospiti (/secret-santa)"}
                </button>
              </div>
            </div>

            <FormField
              label="Note o regole dell'edizione"
              type="textarea"
              rows={3}
              value={currentEdition.notes || ""}
              onChange={(v) =>
                setEditions((prev) =>
                  prev.map((e) => (e.id === currentEdition.id ? { ...e, notes: v } : e))
                )
              }
              placeholder="Es. Biglietto anonimo allegato al pacchetto, niente regali riciclati..."
            />

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2 border-t border-foreground/5">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={currentEdition.allowAdminEmailReset}
                  onChange={(e) =>
                    patchEdition(
                      currentEdition.id,
                      { allowAdminEmailReset: e.target.checked },
                      "Impostazione sicurezza aggiornata."
                    )
                  }
                  className="mt-1 rounded border-foreground/30 accent-primary"
                />
                <span className="text-xs text-foreground/75">
                  <strong className="text-foreground">
                    Consenti sblocco email d&apos;emergenza da Admin
                  </strong>{" "}
                  (disattivo di default per massima garanzia Blind Admin: se attivato e usato su un partecipante, lascia sempre una traccia visibile sul biglietto).
                </span>
              </label>

              <button
                type="button"
                disabled={isSaving}
                onClick={() =>
                  patchEdition(
                    currentEdition.id,
                    {
                      title: currentEdition.title,
                      budget: currentEdition.budget || "",
                      exchangeDate: currentEdition.exchangeDate || "",
                      exchangeTime: currentEdition.exchangeTime || "",
                      location: currentEdition.location || "",
                      notes: currentEdition.notes || "",
                      guestAccessCode: currentEdition.guestAccessCode || ""
                    },
                    "Dettagli evento salvati."
                  )
                }
                className="inline-flex items-center gap-2 bg-primary text-primary-foreground font-bold text-xs px-5 py-2.5 rounded-xl hover:bg-primary/90 disabled:opacity-50 shrink-0"
              >
                {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Salva Dettagli
              </button>
            </div>
          </AdminSection>

          {/* Participants */}
          <AdminSection
            title={`Partecipanti (${currentEdition.participants.length})`}
            description={
              currentEdition.status === "draft"
                ? "Aggiungi o rimuovi partecipanti prima di eseguire l'estrazione."
                : `Stato aperture: ${currentEdition.claimedCount}/${currentEdition.participants.length} hanno già scoperto il proprio abbinamento.`
            }
            icon={Users}
            action={
              currentEdition.status === "draft" ? (
                <button
                  type="button"
                  onClick={handleImportCompanyMembers}
                  className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-2 rounded-xl bg-secondary/15 text-foreground border border-secondary/30 hover:bg-secondary/25"
                >
                  <Users className="w-3.5 h-3.5 text-secondary" />
                  Importa tutta la compagnia
                </button>
              ) : undefined
            }
          >
            {currentEdition.status === "draft" && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={memberNameInput}
                    onChange={(e) => setMemberNameInput(e.target.value)}
                    placeholder="Aggiungi membro compagnia..."
                    className="flex-1 bg-background border border-foreground/10 rounded-xl px-3.5 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddParticipant(memberNameInput, false)}
                    disabled={!memberNameInput.trim() || isSaving}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold disabled:opacity-50"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Aggiungi
                  </button>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="Aggiungi ospite esterno (es. Giulia)..."
                    className="flex-1 bg-background border border-foreground/10 rounded-xl px-3.5 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                  <button
                    type="button"
                    onClick={() => handleAddParticipant(guestName, true)}
                    disabled={!guestName.trim() || isSaving}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-secondary text-secondary-foreground text-xs font-bold disabled:opacity-50"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Ospite
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {currentEdition.participants.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 p-3 rounded-2xl bg-background/80 border border-foreground/10"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-xs text-foreground truncate">{p.name}</span>
                      {p.isGuest && (
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-secondary/15 text-secondary">
                          Ospite
                        </span>
                      )}
                    </div>
                    {currentEdition.status !== "draft" && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px]">
                        <span
                          className={`font-semibold ${
                            p.hasClaimed ? "text-primary" : "text-foreground/45"
                          }`}
                        >
                          {p.hasClaimed ? "Estratto ✓" : "Non ancora aperto"}
                        </span>
                        {p.recoveryCount > 0 && (
                          <span className="text-foreground/50">• Recuperi: {p.recoveryCount}</span>
                        )}
                        {p.adminResetCount > 0 && (
                          <span className="text-primary font-semibold">
                            • Reset admin: {p.adminResetCount}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {currentEdition.status === "draft" ? (
                    <button
                      type="button"
                      onClick={() => handleRemoveParticipant(p.id)}
                      title="Rimuovi partecipante"
                      className="p-1.5 rounded-lg text-foreground/40 hover:text-primary hover:bg-primary/10 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    currentEdition.status === "drawn" &&
                    currentEdition.allowAdminEmailReset &&
                    p.hasClaimed && (
                      <button
                        type="button"
                        onClick={() => handleResetParticipantEmail(p.id, p.name)}
                        title="Sblocca email d'emergenza (lascia traccia)"
                        className="text-[10px] font-bold px-2 py-1 rounded-lg bg-muted hover:bg-primary/15 hover:text-primary transition-colors shrink-0"
                      >
                        Resetta email
                      </button>
                    )
                  )}
                </div>
              ))}
            </div>
          </AdminSection>

          {/* Exclusions & History */}
          <AdminSection
            title="Esclusioni & Storico Anti-Ripetizione"
            description="Impedisci a coppie o familiari di pescarsi a vicenda ed evita abbinamenti già usciti negli anni scorsi."
            icon={History}
          >
            <div className="space-y-4">
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-foreground/60">
                  Vincoli di esclusione ({currentEdition.exclusions.length})
                </h4>

                {currentEdition.status === "draft" && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={exFrom}
                      onChange={(e) => setExFrom(e.target.value)}
                      className="bg-background border border-foreground/10 rounded-xl px-3 py-2 text-xs text-foreground"
                    >
                      <option value="">Da chi...</option>
                      {currentEdition.participants.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>

                    <select
                      value={exTo}
                      onChange={(e) => setExTo(e.target.value)}
                      className="bg-background border border-foreground/10 rounded-xl px-3 py-2 text-xs text-foreground"
                    >
                      <option value="">Non può pescare...</option>
                      {currentEdition.participants
                        .filter((p) => p.id !== exFrom)
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                    </select>

                    <label className="inline-flex items-center gap-1.5 text-xs text-foreground/75 px-2">
                      <input
                        type="checkbox"
                        checked={exBidirectional}
                        onChange={(e) => setExBidirectional(e.target.checked)}
                        className="accent-primary"
                      />
                      Reciproca (A ↔ B)
                    </label>

                    <button
                      type="button"
                      onClick={handleAddExclusion}
                      disabled={!exFrom || !exTo || isSaving}
                      className="px-3.5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold disabled:opacity-50"
                    >
                      Aggiungi vincolo
                    </button>
                  </div>
                )}

                {currentEdition.exclusions.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {currentEdition.exclusions.map((ex) => {
                      const fromName =
                        currentEdition.participants.find((p) => p.id === ex.fromId)?.name ||
                        ex.fromId;
                      const toName =
                        currentEdition.participants.find((p) => p.id === ex.toId)?.name || ex.toId;
                      return (
                        <span
                          key={ex.id}
                          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-background border border-foreground/10 text-xs font-semibold"
                        >
                          <span>
                            {fromName} {ex.bidirectional ? "↔" : "↛"} {toName}
                          </span>
                          {currentEdition.status === "draft" && (
                            <button
                              type="button"
                              onClick={() => handleRemoveExclusion(ex.id)}
                              className="text-foreground/40 hover:text-primary"
                            >
                              ×
                            </button>
                          )}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-3 border-t border-foreground/5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-foreground/60">
                  Evita stessi abbinamenti delle edizioni passate
                </h4>
                {archivedEditions.length === 0 ? (
                  <p className="text-xs text-foreground/50">
                    Nessun&apos;altra edizione con estrazione salvata disponibile per lo storico.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {archivedEditions.map((ed) => {
                      const selected = currentEdition.avoidHistoryEditionIds.includes(ed.id);
                      return (
                        <label
                          key={ed.id}
                          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-semibold cursor-pointer transition-all ${
                            selected
                              ? "bg-primary/10 border-primary/40 text-foreground"
                              : "bg-background/60 border-foreground/10 text-foreground/70"
                          } ${currentEdition.status !== "draft" ? "opacity-60 pointer-events-none" : ""}`}
                        >
                          <input
                            type="checkbox"
                            checked={selected}
                            disabled={currentEdition.status !== "draft"}
                            onChange={() => handleToggleHistory(ed.id)}
                            className="accent-primary"
                          />
                          <span>{ed.title}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </AdminSection>

          {/* Draw & Lifecycle */}
          <AdminSection
            title="Estrazione Cieca & Stato"
            description="Verifica i vincoli, avvia l'estrazione cifrata oppure archivia l'edizione al termine delle feste."
            icon={Sparkles}
          >
            {currentEdition.status === "draft" && (
              <div className="space-y-4">
                <div
                  className={`p-4 rounded-2xl border flex items-start gap-3 ${
                    isCheckingFeasibility
                      ? "bg-muted/40 border-foreground/10"
                      : feasibility?.feasible
                        ? "bg-secondary/10 border-secondary/30"
                        : "bg-primary/10 border-primary/30"
                  }`}
                >
                  {isCheckingFeasibility ? (
                    <Loader2 className="w-4 h-4 animate-spin text-foreground/60 mt-0.5" />
                  ) : feasibility?.feasible ? (
                    <ShieldCheck className="w-5 h-5 text-secondary shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                  )}
                  <div className="text-xs space-y-1">
                    <p className="font-bold text-foreground">
                      {isCheckingFeasibility
                        ? "Verifica fattibilità in corso..."
                        : feasibility?.feasible
                          ? "Vincoli validi: esiste almeno un abbinamento segreto possibile!"
                          : "Impossibile eseguire l'estrazione con i vincoli attuali"}
                    </p>
                    {!isCheckingFeasibility && feasibility?.reason && (
                      <p className="text-foreground/70">{feasibility.reason}</p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={handleDeleteEdition}
                    disabled={isSaving}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground/50 hover:text-primary px-3 py-2 rounded-xl"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Elimina bozza
                  </button>

                  <button
                    type="button"
                    onClick={handleDraw}
                    disabled={isDrawing || isCheckingFeasibility || !feasibility?.feasible}
                    className="inline-flex items-center gap-2 bg-primary text-primary-foreground font-bold text-sm px-6 py-3 rounded-xl shadow-lg shadow-primary/20 hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isDrawing ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )}
                    Esegui Estrazione Cieca & Attiva
                  </button>
                </div>
              </div>
            )}

            {currentEdition.status === "drawn" && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleResetDraw}
                  disabled={isDrawing}
                  className="inline-flex items-center gap-1.5 text-xs font-bold px-4 py-2.5 rounded-xl border border-primary/30 text-primary hover:bg-primary/10 disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Annulla estrazione
                </button>

                <button
                  type="button"
                  onClick={() =>
                    patchEdition(
                      currentEdition.id,
                      { status: "archived" },
                      "Edizione archiviata! La card è stata rimossa dall'Area Riservata e lo storico è conservato."
                    )
                  }
                  disabled={isSaving}
                  className="inline-flex items-center gap-2 bg-secondary text-secondary-foreground font-bold text-xs px-5 py-2.5 rounded-xl hover:bg-secondary/90 disabled:opacity-50"
                >
                  <Archive className="w-4 h-4" />
                  Archivia Edizione (fine evento)
                </button>
              </div>
            )}

            {currentEdition.status === "archived" && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-foreground/65">
                  Questa edizione è archiviata: resta disponibile come storico anti-ripetizione per le future edizioni.
                </p>
                <button
                  type="button"
                  onClick={handleDeleteEdition}
                  disabled={isSaving}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground/50 hover:text-primary px-3 py-2 rounded-xl"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Elimina definitivamente
                </button>
              </div>
            )}
          </AdminSection>
        </>
      )}
    </div>
  );
}
