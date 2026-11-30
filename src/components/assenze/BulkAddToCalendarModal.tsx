"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Briefcase,
  Calendar,
  Check,
  CheckSquare,
  Clock,
  Download,
  ExternalLink,
  Mail,
  MapPin,
  Square,
  X
} from "lucide-react";
import { SpecialDate } from "@/types/absence";
import {
  generateGoogleCalendarUrl,
  generateMultiIcsCalendarContent,
  generateOffice365CalendarUrl,
  generateOutlookCalendarUrl,
  specialDateToCalendarEvent
} from "@/lib/email/calendar";

interface BulkAddToCalendarModalProps {
  isOpen: boolean;
  onClose: () => void;
  upcomingEvents: SpecialDate[];
  pastEvents?: SpecialDate[];
}

type MultiPlatformGuide = "google" | "outlook" | "office365" | null;

interface SelectableEvent {
  key: string;
  spec: SpecialDate;
  isPast: boolean;
}

export default function BulkAddToCalendarModal({
  isOpen,
  onClose,
  upcomingEvents,
  pastEvents = []
}: BulkAddToCalendarModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const allItems = useMemo<SelectableEvent[]>(() => {
    const up = upcomingEvents.map((spec, index) => ({
      key: `up-${index}-${spec.id}-${spec.date}-${spec.startTime || ""}`,
      spec,
      isPast: false
    }));
    const past = pastEvents.map((spec, index) => ({
      key: `past-${index}-${spec.id}-${spec.date}-${spec.startTime || ""}`,
      spec,
      isPast: true
    }));
    return [...up, ...past];
  }, [upcomingEvents, pastEvents]);

  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(
    () => new Set(allItems.filter((item) => !item.isPast).map((item) => item.key))
  );
  const [showPast, setShowPast] = useState(false);
  const [downloadedNotice, setDownloadedNotice] = useState<string | null>(null);
  const [multiGuide, setMultiGuide] = useState<MultiPlatformGuide>(null);

  // Sync React state with native <dialog> showModal() / close()
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  // Fallback light-dismiss for browsers without native closedby="any" (e.g. Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if ("closedBy" in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", onPointerDown);
    dialog.addEventListener("pointerup", onPointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", onPointerDown);
      dialog.removeEventListener("pointerup", onPointerUp);
    };
  }, []);

  const visibleItems = useMemo(() => {
    return showPast ? allItems : allItems.filter((item) => !item.isPast);
  }, [allItems, showPast]);

  const selectedItems = useMemo(() => {
    return allItems.filter((item) => selectedKeys.has(item.key));
  }, [allItems, selectedKeys]);

  const allVisibleSelected =
    visibleItems.length > 0 && visibleItems.every((item) => selectedKeys.has(item.key));

  const hasShows = visibleItems.some((item) => item.spec.type === "show");
  const hasRehearsals = visibleItems.some((item) => item.spec.type === "rehearsal");

  const toggleEvent = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const toggleAllVisible = () => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const item of visibleItems) next.delete(item.key);
      } else {
        for (const item of visibleItems) next.add(item.key);
      }
      return next;
    });
  };

  const selectByType = (type: SpecialDate["type"]) => {
    setSelectedKeys(
      new Set(visibleItems.filter((item) => item.spec.type === type).map((item) => item.key))
    );
  };

  const handleDownloadIcs = () => {
    if (selectedItems.length === 0) return;

    const calendarEvents = selectedItems.map((item) => specialDateToCalendarEvent(item.spec));
    const icsContent = generateMultiIcsCalendarContent(calendarEvents);
    const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);

    const filename =
      selectedItems.length === 1
        ? `${(selectedItems[0].spec.title || "evento").toLowerCase().replace(/[^a-z0-9_-]/g, "_")}.ics`
        : "appuntamenti-gli-attomatti.ics";

    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    setDownloadedNotice(
      selectedItems.length === 1
        ? "File .ics scaricato per 1 appuntamento."
        : `File .ics scaricato con ${selectedItems.length} appuntamenti.`
    );
  };

  const handlePlatformClick = (platform: "google" | "outlook" | "office365") => {
    if (selectedItems.length === 0) return;

    if (selectedItems.length === 1) {
      const details = specialDateToCalendarEvent(selectedItems[0].spec);
      const targetUrl =
        platform === "google"
          ? generateGoogleCalendarUrl(details)
          : platform === "outlook"
          ? generateOutlookCalendarUrl(details)
          : generateOffice365CalendarUrl(details);

      window.open(targetUrl, "_blank", "noopener,noreferrer");
      return;
    }

    setMultiGuide((prev) => (prev === platform ? null : platform));
  };

  const getSingleEventPlatformUrl = (
    event: SpecialDate,
    platform: Exclude<MultiPlatformGuide, null>
  ) => {
    const details = specialDateToCalendarEvent(event);
    if (platform === "google") return generateGoogleCalendarUrl(details);
    if (platform === "outlook") return generateOutlookCalendarUrl(details);
    return generateOffice365CalendarUrl(details);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      {...({ closedby: "any" } as Record<string, string>)}
      className="m-auto w-[calc(100%-1.5rem)] max-w-2xl rounded-3xl border border-muted-foreground/20 bg-background p-0 text-foreground shadow-2xl"
    >
      <div className="flex flex-col max-h-[88dvh]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-muted">
          <div className="space-y-1">
            <h1 id={titleId} className="text-base sm:text-lg font-black text-foreground flex items-center gap-2">
              <Calendar className="w-5 h-5 text-primary shrink-0" />
              <span>Esporta appuntamenti nel calendario</span>
            </h1>
            <p className="text-xs text-muted-foreground">
              Scegli gli appuntamenti da includere e poi seleziona la tua piattaforma.
            </p>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Chiudi"
            autoFocus
            className="w-8 h-8 rounded-xl bg-muted/50 hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center border border-muted transition-all shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Selection toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 bg-muted/20 border-b border-muted">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={toggleAllVisible}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-background border border-muted hover:border-primary/40 text-xs font-semibold text-foreground transition-all"
            >
              {allVisibleSelected ? (
                <CheckSquare className="w-3.5 h-3.5 text-primary" />
              ) : (
                <Square className="w-3.5 h-3.5 text-muted-foreground" />
              )}
              <span>{allVisibleSelected ? "Deseleziona tutti" : "Seleziona tutti"}</span>
            </button>

            {hasShows && (
              <button
                type="button"
                onClick={() => selectByType("show")}
                className="px-2.5 py-1.5 rounded-xl bg-primary/10 hover:bg-primary/20 border border-primary/25 text-xs font-semibold text-primary transition-all"
              >
                Solo Spettacoli
              </button>
            )}

            {hasRehearsals && (
              <button
                type="button"
                onClick={() => selectByType("rehearsal")}
                className="px-2.5 py-1.5 rounded-xl bg-secondary/10 hover:bg-secondary/20 border border-secondary/25 text-xs font-semibold text-secondary transition-all"
              >
                Solo Prove
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {pastEvents.length > 0 && (
              <button
                type="button"
                onClick={() => setShowPast((prev) => !prev)}
                className="text-xs font-medium text-muted-foreground hover:text-foreground underline underline-offset-2"
              >
                {showPast ? "Nascondi passate" : `Mostra passate (${pastEvents.length})`}
              </button>
            )}
            <span className="text-xs font-bold text-foreground bg-muted/60 border border-muted px-2.5 py-1 rounded-full">
              {selectedItems.length} selezionati
            </span>
          </div>
        </div>

        {/* Event checklist */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-5 space-y-2">
          {visibleItems.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground bg-muted/15 border border-muted rounded-2xl">
              Nessun appuntamento disponibile per la selezione.
            </div>
          ) : (
            visibleItems.map(({ key, spec, isPast }) => {
              const checked = selectedKeys.has(key);
              const parts = (spec.date || "").split("-");
              const day = parts[2] || "--";
              const month = parts[1] || "--";

              return (
                <label
                  key={key}
                  className={`flex items-center gap-3 p-3 rounded-2xl border cursor-pointer transition-all select-none ${
                    checked
                      ? "bg-primary/5 border-primary/40 shadow-sm"
                      : "bg-muted/15 border-muted hover:border-muted-foreground/30"
                  } ${isPast ? "opacity-75" : ""}`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleEvent(key)}
                    className="sr-only"
                  />

                  <span
                    className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                      checked
                        ? "bg-primary border-primary text-primary-foreground"
                        : "bg-background border-muted-foreground/40 text-transparent"
                    }`}
                  >
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </span>

                  <div
                    className={`w-10 h-10 rounded-xl flex flex-col items-center justify-center font-black text-[11px] shrink-0 ${
                      spec.type === "show"
                        ? "bg-primary text-primary-foreground"
                        : spec.type === "rehearsal"
                        ? "bg-secondary text-secondary-foreground"
                        : "bg-accent text-accent-foreground"
                    }`}
                  >
                    <span>{day}</span>
                    <span className="text-[9px] font-bold uppercase">{month}</span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-foreground truncate">
                        {spec.title}
                      </span>
                      <span
                        className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                          spec.type === "show"
                            ? "bg-primary/20 text-primary border border-primary/30"
                            : spec.type === "rehearsal"
                            ? "bg-secondary/20 text-secondary border border-secondary/30"
                            : "bg-accent/20 text-accent border border-accent/30"
                        }`}
                      >
                        {spec.type === "show"
                          ? "Spettacolo"
                          : spec.type === "rehearsal"
                          ? "Prova"
                          : "Evento"}
                      </span>
                      {isPast && (
                        <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground">
                          Passato
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground mt-0.5">
                      <span className="font-medium text-foreground/80">{spec.date}</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3 text-accent" />
                        {spec.startTime
                          ? `Ore ${spec.startTime}${spec.endTime ? ` - ${spec.endTime}` : ""}`
                          : "Giorno intero"}
                      </span>
                      {spec.location && (
                        <span className="inline-flex items-center gap-1 truncate max-w-[220px]">
                          <MapPin className="w-3 h-3 text-secondary shrink-0" />
                          <span className="truncate">{spec.location}</span>
                        </span>
                      )}
                    </div>
                  </div>
                </label>
              );
            })
          )}
        </div>

        {/* Footer: Export platforms */}
        <div className="px-5 py-4 border-t border-muted bg-muted/20 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Esporta per la tua piattaforma
            </span>
            {downloadedNotice && (
              <span className="text-xs font-semibold text-primary">{downloadedNotice}</span>
            )}
          </div>

          {selectedItems.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Seleziona almeno un appuntamento dalla lista per abilitare l&apos;esportazione.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleDownloadIcs}
                  className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-primary text-primary-foreground hover:opacity-90 text-xs font-bold transition-all shadow-sm active:scale-[0.99]"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span className="flex-1 text-left">
                    Apple Calendar / iCal (.ics)
                  </span>
                  <span className="text-[10px] opacity-80 font-semibold">
                    {selectedItems.length} {selectedItems.length === 1 ? "evento" : "eventi"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handlePlatformClick("google")}
                  className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-background border border-muted hover:border-primary/50 text-xs font-semibold text-foreground transition-all active:scale-[0.99]"
                >
                  <Calendar className="w-4 h-4 text-primary shrink-0" />
                  <span className="flex-1 text-left">Google Calendar</span>
                  <ExternalLink className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => handlePlatformClick("outlook")}
                  className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-background border border-muted hover:border-primary/50 text-xs font-semibold text-foreground transition-all active:scale-[0.99]"
                >
                  <Mail className="w-4 h-4 text-accent shrink-0" />
                  <span className="flex-1 text-left">Outlook</span>
                  <ExternalLink className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => handlePlatformClick("office365")}
                  className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-background border border-muted hover:border-primary/50 text-xs font-semibold text-foreground transition-all active:scale-[0.99]"
                >
                  <Briefcase className="w-4 h-4 text-muted-foreground shrink-0" />
                  <span className="flex-1 text-left">Office 365</span>
                  <ExternalLink className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                </button>
              </div>

              {multiGuide && selectedItems.length > 1 && (
                <div className="p-3 rounded-2xl bg-background border border-muted space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-muted-foreground leading-relaxed">
                      <strong className="text-foreground">
                        {multiGuide === "google"
                          ? "Google Calendar"
                          : multiGuide === "outlook"
                          ? "Outlook"
                          : "Office 365"}
                      </strong>{" "}
                      non supporta l&apos;aggiunta multipla con un solo link web. Scarica il file{" "}
                      <code className="font-mono text-foreground">.ics</code> per importarli tutti in un colpo solo
                      {multiGuide === "google"
                        ? " (Impostazioni → Importa ed esporta)"
                        : " (Aggiungi calendario → Carica da file)"}
                      , oppure aprili singolarmente:
                    </p>
                    <button
                      type="button"
                      onClick={() => setMultiGuide(null)}
                      aria-label="Chiudi dettaglio piattaforma"
                      className="text-muted-foreground hover:text-foreground shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadIcs}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-secondary text-secondary-foreground font-bold text-xs hover:opacity-90 transition-all"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Scarica .ics ({selectedItems.length} eventi)</span>
                    </button>
                  </div>

                  <div className="max-h-32 overflow-y-auto custom-scrollbar space-y-1 pt-1 border-t border-muted">
                    {selectedItems.map(({ key, spec }) => (
                      <a
                        key={key}
                        href={getSingleEventPlatformUrl(spec, multiGuide)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-muted/40 text-foreground transition-colors"
                      >
                        <span className="truncate">
                          <span className="font-semibold text-muted-foreground mr-2">{spec.date}</span>
                          <span className="font-medium">{spec.title}</span>
                        </span>
                        <ExternalLink className="w-3 h-3 text-muted-foreground shrink-0" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
