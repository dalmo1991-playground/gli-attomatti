"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Coins,
  Eye,
  EyeOff,
  Gift,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Sparkles,
  User as UserIcon,
  X
} from "lucide-react";
import { ParticipantEditionView, ParticipantPublicRow } from "@/types/secretSanta";
import { SpecialDate } from "@/types/absence";
import AddToCalendarButton from "@/components/assenze/AddToCalendarButton";
import { logoutSecretSantaGuest } from "@/app/actions/secretSantaGuestAuth";

interface SecretSantaClientProps {
  initialEdition: ParticipantEditionView | null;
  mode: "area-riservata" | "guest";
}

interface RevealedMatchState {
  participantName: string;
  recipientName: string;
  isHiddenOnScreen: boolean;
  isFromRecovery: boolean;
  previousAccessAt?: string;
  recoveryCount?: number;
  adminResetCount?: number;
}

export default function SecretSantaClient({
  initialEdition,
  mode
}: SecretSantaClientProps) {
  const [edition, setEdition] = useState<ParticipantEditionView | null>(initialEdition);
  const [activeMember, setActiveMember] = useState<string>("");
  const [selectedParticipant, setSelectedParticipant] = useState<ParticipantPublicRow | null>(null);

  // Claim / Recovery form states
  const [email, setEmail] = useState("");
  const [emailConfirm, setEmailConfirm] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [recoveryFeedback, setRecoveryFeedback] = useState<string | null>(null);

  // Revealed match state (kept only in client memory during active view)
  const [revealedMatch, setRevealedMatch] = useState<RevealedMatchState | null>(null);
  const [recoveryLinkStatus, setRecoveryLinkStatus] = useState<{
    loading: boolean;
    error?: string;
  } | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = localStorage.getItem("attomatti_active_member");
        if (saved) setActiveMember(saved);
      } catch {
        // Ignore storage errors
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  // Handle direct recovery link (?recover=...&p=...)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const token = params.get("recover");
    const participantId = params.get("p");
    if (!token || !participantId) return;

    // Clean URL immediately so refresh doesn't re-submit an invalidated token
    window.history.replaceState({}, "", window.location.pathname);

    let cancelled = false;
    fetch("/api/secret-santa", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "recover", participantId, token })
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error || "Link di recupero non valido o scaduto.");
        }
        if (cancelled) return;
        setRevealedMatch({
          participantName: json.participantName,
          recipientName: json.recipientName,
          isHiddenOnScreen: false,
          isFromRecovery: true,
          previousAccessAt: json.previousAccessAt,
          recoveryCount: json.recoveryCount,
          adminResetCount: json.adminResetCount
        });
        setRecoveryLinkStatus(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setRecoveryLinkStatus({
            loading: false,
            error: (err as Error)?.message || "Impossibile completare il recupero."
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const calendarEvent: SpecialDate | null = useMemo(() => {
    if (!edition?.exchangeDate) return null;
    return {
      id: `ss_${edition.id}`,
      date: edition.exchangeDate,
      title: edition.title,
      type: "event",
      note: edition.notes || (edition.budget ? `Budget: ${edition.budget}` : undefined),
      isAllDay: !edition.exchangeTime,
      startTime: edition.exchangeTime || undefined,
      location: edition.location || undefined
    };
  }, [edition]);

  const formatDateIt = (dateStr?: string) => {
    if (!dateStr) return "";
    try {
      const [y, m, d] = dateStr.split("-").map(Number);
      return new Date(y, m - 1, d).toLocaleDateString("it-IT", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric"
      });
    } catch {
      return dateStr;
    }
  };

  const formatDateTimeIt = (iso?: string) => {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleString("it-IT", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch {
      return iso;
    }
  };

  const openParticipantModal = (p: ParticipantPublicRow) => {
    setSelectedParticipant(p);
    setEmail("");
    setEmailConfirm("");
    setFormError(null);
    setRecoveryFeedback(null);
  };

  const closeModal = () => {
    setSelectedParticipant(null);
    setEmail("");
    setEmailConfirm("");
    setFormError(null);
    setRecoveryFeedback(null);
  };

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedParticipant || isSubmitting) return;

    const clean1 = email.trim().toLowerCase();
    const clean2 = emailConfirm.trim().toLowerCase();
    if (!clean1 || !clean2) {
      setFormError("Inserisci e conferma il tuo indirizzo email.");
      return;
    }
    if (clean1 !== clean2) {
      setFormError("Le due email non coincidono. Controlla di aver scritto correttamente.");
      return;
    }

    setIsSubmitting(true);
    setFormError(null);
    try {
      const res = await fetch("/api/secret-santa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "claim",
          participantId: selectedParticipant.id,
          email: clean1
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        if (json.alreadyClaimed && edition) {
          setEdition({
            ...edition,
            participants: edition.participants.map((row) =>
              row.id === selectedParticipant.id ? { ...row, hasClaimed: true } : row
            )
          });
          setSelectedParticipant({ ...selectedParticipant, hasClaimed: true });
        }
        throw new Error(json.error || "Errore durante l'estrazione.");
      }

      if (json.edition) {
        setEdition(json.edition);
      }
      setRevealedMatch({
        participantName: selectedParticipant.name,
        recipientName: json.recipientName,
        isHiddenOnScreen: false,
        isFromRecovery: false,
        adminResetCount: json.adminResetCount || 0
      });
      closeModal();
    } catch (err: unknown) {
      setFormError((err as Error)?.message || "Errore durante il svelamento.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRequestRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedParticipant || isSubmitting) return;

    const clean = email.trim().toLowerCase();
    if (!clean) {
      setFormError("Inserisci il tuo indirizzo email.");
      return;
    }

    setIsSubmitting(true);
    setFormError(null);
    try {
      const res = await fetch("/api/secret-santa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "request-recovery",
          participantId: selectedParticipant.id,
          email: clean
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Errore durante la richiesta di recupero.");
      }
      setRecoveryFeedback(
        json.message ||
          "Se l'indirizzo email corrisponde a quello registrato, riceverai un link diretto valido 1 ora."
      );
    } catch (err: unknown) {
      setFormError((err as Error)?.message || "Errore durante la richiesta.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGuestLogout = async () => {
    await logoutSecretSantaGuest();
    window.location.reload();
  };

  if (!edition) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <div className="w-16 h-16 rounded-3xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center mx-auto">
          <Gift className="w-8 h-8" />
        </div>
        <h1 className="text-2xl font-black text-foreground">Nessun Secret Santa attivo</h1>
        <p className="text-sm text-muted-foreground max-w-md mx-auto">
          Al momento non c&apos;è alcuna estrazione Secret Santa aperta. Torna qui quando l&apos;organizzatore avrà avviato la prossima edizione!
        </p>
        {mode === "area-riservata" && (
          <Link
            href="/area-riservata"
            className="inline-flex items-center gap-2 text-xs font-bold text-primary hover:underline pt-2"
          >
            <ArrowLeft className="w-4 h-4" />
            Torna all&apos;Area Riservata
          </Link>
        )}
      </div>
    );
  }

  const claimedCount = edition.participants.filter((p) => p.hasClaimed).length;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-8 pb-16">
      {/* Top navigation */}
      <div className="flex items-center justify-between gap-3 border-b border-muted pb-4">
        {mode === "area-riservata" ? (
          <Link
            href="/area-riservata"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Torna all&apos;Area Riservata
          </Link>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-primary">
            <Gift className="w-4 h-4" />
            Secret Santa — Accesso Ospiti
          </span>
        )}

        {mode === "guest" && (
          <button
            type="button"
            onClick={handleGuestLogout}
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground px-3 py-1.5 rounded-xl bg-muted/40 border border-muted transition-all"
          >
            <LogOut className="w-3.5 h-3.5" />
            Esci
          </button>
        )}
      </div>

      {/* Hero / Event details */}
      <div className="bg-gradient-to-br from-primary/10 via-background to-secondary/10 border border-primary/20 rounded-3xl p-6 sm:p-8 space-y-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/15 border border-primary/25 text-primary text-xs font-bold uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Estrazione Segreta Attiva</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-black text-foreground tracking-tight">
              {edition.title}
            </h1>
          </div>

          {calendarEvent && (
            <div className="shrink-0">
              <AddToCalendarButton event={calendarEvent} />
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-3 text-xs sm:text-sm">
          {edition.budget && (
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-background/80 border border-muted font-semibold text-foreground">
              <Coins className="w-4 h-4 text-primary" />
              <span>Budget: {edition.budget}</span>
            </div>
          )}
          {edition.exchangeDate && (
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-background/80 border border-muted font-semibold text-foreground capitalize">
              <Calendar className="w-4 h-4 text-primary" />
              <span>
                {formatDateIt(edition.exchangeDate)}
                {edition.exchangeTime ? ` alle ${edition.exchangeTime}` : ""}
              </span>
            </div>
          )}
          {edition.location && (
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-background/80 border border-muted font-semibold text-foreground">
              <MapPin className="w-4 h-4 text-primary" />
              <span>{edition.location}</span>
            </div>
          )}
        </div>

        {edition.notes && (
          <p className="text-xs sm:text-sm text-muted-foreground bg-background/60 border border-muted rounded-2xl p-4 leading-relaxed">
            {edition.notes}
          </p>
        )}
      </div>

      {/* Recovery link loading/error banner */}
      {recoveryLinkStatus && (
        <div
          className={`p-4 rounded-2xl border flex items-center gap-3 text-sm ${
            recoveryLinkStatus.loading
              ? "bg-muted/40 border-muted text-foreground"
              : "bg-primary/10 border-primary/30 text-primary"
          }`}
        >
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>
            {recoveryLinkStatus.loading
              ? "Verifica del link di recupero in corso..."
              : recoveryLinkStatus.error}
          </span>
        </div>
      )}

      {/* Revealed Match Card */}
      <AnimatePresence>
        {revealedMatch && (
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96 }}
            className="relative overflow-hidden rounded-3xl border-2 border-primary bg-gradient-to-br from-primary/15 via-background to-secondary/15 p-6 sm:p-8 shadow-2xl space-y-5"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-primary">
                  {revealedMatch.isFromRecovery
                    ? "Biglietto recuperato"
                    : "Il tuo abbinamento segreto"}
                </p>
                <p className="text-sm text-muted-foreground mt-0.5">
                  Ciao <strong className="text-foreground">{revealedMatch.participantName}</strong>, dovrai fare un regalo a:
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRevealedMatch(null)}
                className="p-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/60"
                title="Chiudi biglietto"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="py-6 px-4 rounded-2xl bg-background/90 border border-primary/25 text-center space-y-3">
              {revealedMatch.isHiddenOnScreen ? (
                <div className="space-y-2 py-2">
                  <Lock className="w-7 h-7 text-muted-foreground mx-auto" />
                  <p className="text-sm font-semibold text-muted-foreground">
                    Nome nascosto per privacy
                  </p>
                </div>
              ) : (
                <motion.p
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="text-3xl sm:text-5xl font-black text-primary tracking-tight"
                >
                  {revealedMatch.recipientName}
                </motion.p>
              )}

              <button
                type="button"
                onClick={() =>
                  setRevealedMatch((prev) =>
                    prev ? { ...prev, isHiddenOnScreen: !prev.isHiddenOnScreen } : null
                  )
                }
                className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-1.5 rounded-full bg-muted hover:bg-muted/80 text-foreground transition-colors"
              >
                {revealedMatch.isHiddenOnScreen ? (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    Mostra di nuovo
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3.5 h-3.5" />
                    Nascondi dallo schermo
                  </>
                )}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span>
                Acqua in bocca! Se dimentichi questo nome, potrai recuperarlo con la tua email.
              </span>
              {(revealedMatch.previousAccessAt || (revealedMatch.adminResetCount || 0) > 0) && (
                <span>
                  {revealedMatch.previousAccessAt &&
                    `Ultimo accesso: ${formatDateTimeIt(revealedMatch.previousAccessAt)}`}
                  {(revealedMatch.adminResetCount || 0) > 0 &&
                    ` • Reset admin: ${revealedMatch.adminResetCount}`}
                </span>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Participants Grid */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-foreground">Seleziona il tuo nome</h2>
            <p className="text-xs text-muted-foreground">
              Clicca sul tuo nome per scoprire il tuo abbinamento (una sola volta) o per recuperarlo via email.
            </p>
          </div>
          <span className="text-xs font-semibold text-muted-foreground">
            {claimedCount}/{edition.participants.length} biglietti già aperti
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
          {edition.participants.map((p) => {
            const isHighlighted =
              activeMember && p.name.toLowerCase() === activeMember.toLowerCase();
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => openParticipantModal(p)}
                className={`p-4 rounded-2xl border text-left transition-all flex items-center justify-between gap-3 hover:-translate-y-0.5 hover:shadow-md active:scale-[0.99] ${
                  isHighlighted
                    ? "bg-primary/10 border-primary/50"
                    : "bg-muted/35 hover:bg-muted/60 border-muted"
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      p.hasClaimed
                        ? "bg-muted text-muted-foreground"
                        : "bg-primary/15 text-primary"
                    }`}
                  >
                    {p.hasClaimed ? <Lock className="w-4 h-4" /> : <UserIcon className="w-4 h-4" />}
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-foreground truncate">{p.name}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {p.hasClaimed ? "Già aperto • Recupera" : "Tocca per estrarre"}
                    </p>
                  </div>
                </div>

                {isHighlighted && (
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-primary text-primary-foreground shrink-0">
                    Tu
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Modal: First Claim OR Email Recovery */}
      {selectedParticipant && (
        <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-background border border-muted rounded-3xl p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-primary">
                  {selectedParticipant.hasClaimed
                    ? "Recupero abbinamento"
                    : "Prima apertura biglietto"}
                </span>
                <h3 className="text-xl font-black text-foreground">{selectedParticipant.name}</h3>
              </div>
              <button
                type="button"
                onClick={closeModal}
                className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!selectedParticipant.hasClaimed ? (
              <form onSubmit={handleClaim} className="space-y-4">
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Inserisci la tua email per svelare il tuo abbinamento.{" "}
                  <strong className="text-foreground">
                    Dopo questo passaggio il tuo nome verrà bloccato
                  </strong>{" "}
                  così nessuno potrà sbirciare; l&apos;email servirà solo se dovessi dimenticare chi hai pescato.
                </p>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                      La tua Email
                    </label>
                    <div className="relative">
                      <input
                        type="email"
                        required
                        autoFocus
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          setFormError(null);
                        }}
                        placeholder="nome@esempio.ch"
                        className="w-full bg-muted/40 border border-muted rounded-xl px-4 py-2.5 pl-10 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                      />
                      <Mail className="w-4 h-4 text-muted-foreground absolute left-3.5 top-3" />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                      Conferma Email
                    </label>
                    <div className="relative">
                      <input
                        type="email"
                        required
                        value={emailConfirm}
                        onChange={(e) => {
                          setEmailConfirm(e.target.value);
                          setFormError(null);
                        }}
                        placeholder="Ripeti la tua email..."
                        className="w-full bg-muted/40 border border-muted rounded-xl px-4 py-2.5 pl-10 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                      />
                      <Mail className="w-4 h-4 text-muted-foreground absolute left-3.5 top-3" />
                    </div>
                  </div>
                </div>

                {formError && (
                  <div className="flex items-center gap-2 p-3 rounded-xl bg-primary/10 border border-primary/30 text-primary text-xs font-medium">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-bold py-3 px-4 rounded-xl shadow-lg shadow-primary/20 transition-all disabled:opacity-50 flex items-center justify-center gap-2 text-sm"
                >
                  <Gift className="w-4 h-4" />
                  <span>{isSubmitting ? "Apertura in corso..." : "Scopri chi hai pescato"}</span>
                </button>
              </form>
            ) : recoveryFeedback ? (
              <div className="space-y-4 py-2">
                <div className="p-4 rounded-2xl bg-secondary/15 border border-secondary/30 flex items-start gap-3 text-xs sm:text-sm text-foreground">
                  <CheckCircle2 className="w-5 h-5 text-secondary shrink-0 mt-0.5" />
                  <p className="leading-relaxed">{recoveryFeedback}</p>
                </div>
                <button
                  type="button"
                  onClick={closeModal}
                  className="w-full bg-muted hover:bg-muted/80 text-foreground font-bold py-2.5 rounded-xl text-sm"
                >
                  Chiudi
                </button>
              </div>
            ) : (
              <form onSubmit={handleRequestRecovery} className="space-y-4">
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Questo biglietto è già stato aperto. Inserisci l&apos;email che avevi registrato: ti invieremo un link diretto valido <strong>1 ora</strong> per rivedere il tuo abbinamento.
                </p>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-muted-foreground mb-1">
                    Email di recupero
                  </label>
                  <div className="relative">
                    <input
                      type="email"
                      required
                      autoFocus
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setFormError(null);
                      }}
                      placeholder="nome@esempio.ch"
                      className="w-full bg-muted/40 border border-muted rounded-xl px-4 py-2.5 pl-10 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                    <Mail className="w-4 h-4 text-muted-foreground absolute left-3.5 top-3" />
                  </div>
                </div>

                {formError && (
                  <div className="flex items-center gap-2 p-3 rounded-xl bg-primary/10 border border-primary/30 text-primary text-xs font-medium">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-bold py-3 px-4 rounded-xl shadow-lg shadow-primary/20 transition-all disabled:opacity-50 flex items-center justify-center gap-2 text-sm"
                >
                  <Mail className="w-4 h-4" />
                  <span>{isSubmitting ? "Invio in corso..." : "Invia link di recupero"}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
