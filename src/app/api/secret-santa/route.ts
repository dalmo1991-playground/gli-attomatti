import { NextRequest, NextResponse } from "next/server";
import { isAreaRiservataAuthenticated } from "@/app/actions/areaRiservataAuth";
import { isSecretSantaGuestAuthenticated } from "@/app/actions/secretSantaGuestAuth";
import { sendTransactionalEmail } from "@/lib/email/resend";
import { checkRateLimit, getClientIp } from "@/lib/security";
import {
  decryptJson,
  encryptJson,
  generateRecoveryToken,
  hashSecret,
  isValidEmailFormat,
  normalizeEmail,
  verifySecret
} from "@/lib/secretSantaCrypto";
import {
  getActiveSecretSantaEdition,
  saveEdition,
  toParticipantEditionView
} from "@/lib/secretSantaStorage";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const RECOVERY_TTL_MS = 60 * 60 * 1000;

function jsonErr(error: string, status = 400, extra?: Record<string, unknown>) {
  return NextResponse.json({ success: false, error, ...extra }, { status, headers: NO_STORE });
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function GET() {
  try {
    const edition = await getActiveSecretSantaEdition();
    const isMember = await isAreaRiservataAuthenticated();
    const isGuest = await isSecretSantaGuestAuthenticated(edition);
    if (!isMember && !isGuest) return jsonErr("Accesso non autorizzato.", 401);

    return NextResponse.json(
      { success: true, edition: edition ? toParticipantEditionView(edition) : null },
      { headers: NO_STORE }
    );
  } catch (err: unknown) {
    return jsonErr((err as Error)?.message || "Errore di caricamento.", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIp(req);
    const edition = await getActiveSecretSantaEdition();
    const isMember = await isAreaRiservataAuthenticated();
    const isGuest = await isSecretSantaGuestAuthenticated(edition);

    if (!isMember && !isGuest) return jsonErr("Sessione non autorizzata.", 401);
    if (!edition || edition.status !== "drawn" || !edition.pairingsEncrypted) {
      return jsonErr("Nessuna estrazione attiva disponibile al momento.", 404);
    }

    const body = await req.json();
    const action = String(body?.action || "");
    const participantId = String(body?.participantId || "").trim();

    if (action === "claim") {
      if (!checkRateLimit(`ss-claim:${ip}`, 15, 60_000).allowed) {
        return jsonErr("Troppe richieste ravvicinate. Riprova tra un minuto.", 429);
      }
      const cleanEmail = normalizeEmail(String(body?.email || ""));
      if (!participantId) return jsonErr("Seleziona il tuo nome.");
      if (!isValidEmailFormat(cleanEmail)) return jsonErr("Inserisci un indirizzo email valido.");

      const idx = edition.participants.findIndex((p) => p.id === participantId);
      if (idx === -1) return jsonErr("Partecipante non trovato.", 404);

      const participant = edition.participants[idx];
      if (participant.claimedAt) {
        return jsonErr(
          "Questo nome ha già effettuato l'estrazione. Se hai dimenticato chi hai pescato, usa il recupero via email.",
          409,
          { alreadyClaimed: true }
        );
      }

      const pairings = decryptJson<Record<string, string>>(edition.pairingsEncrypted);
      const recipient = edition.participants.find((p) => p.id === pairings[participantId]);
      if (!recipient) return jsonErr("Abbinamento non trovato. Contatta l'organizzatore.", 500);

      const now = new Date().toISOString();
      const participants = edition.participants.slice();
      participants[idx] = {
        ...participant,
        emailEncrypted: encryptJson({ email: cleanEmail }),
        emailHash: hashSecret(cleanEmail, true),
        claimedAt: now,
        lastAccessAt: now,
        accessCount: 1
      };

      const saved = await saveEdition({ ...edition, participants });
      return NextResponse.json(
        {
          success: true,
          recipientName: recipient.name,
          adminResetCount: participant.adminResetCount || 0,
          edition: toParticipantEditionView(saved)
        },
        { headers: NO_STORE }
      );
    }

    if (action === "request-recovery") {
      if (!checkRateLimit(`ss-recover-ip:${ip}`, 10, 10 * 60_000).allowed) {
        return jsonErr("Hai effettuato troppe richieste di recupero. Riprova tra qualche minuto.", 429);
      }
      const cleanEmail = normalizeEmail(String(body?.email || ""));
      if (!participantId || !isValidEmailFormat(cleanEmail)) {
        return jsonErr("Inserisci il tuo nome e un indirizzo email valido.");
      }
      if (!checkRateLimit(`ss-recover-user:${edition.id}:${participantId}`, 3, 10 * 60_000).allowed) {
        return jsonErr("Troppe richieste per questo partecipante. Attendi 10 minuti prima di riprovare.", 429);
      }

      const neutralRes = NextResponse.json(
        {
          success: true,
          message:
            "Se l'indirizzo email corrisponde a quello registrato al momento dell'estrazione, riceverai entro pochi istanti un link diretto valido 1 ora."
        },
        { headers: NO_STORE }
      );

      const idx = edition.participants.findIndex((p) => p.id === participantId);
      const participant = idx !== -1 ? edition.participants[idx] : null;
      if (!participant || !participant.claimedAt || !participant.emailHash) {
        await new Promise((r) => setTimeout(r, 350));
        return neutralRes;
      }

      if (!verifySecret(cleanEmail, participant.emailHash, true)) return neutralRes;

      const token = generateRecoveryToken();
      const participants = edition.participants.slice();
      participants[idx] = {
        ...participant,
        recoveryTokenHash: hashSecret(token, false),
        recoveryTokenExpiresAt: new Date(Date.now() + RECOVERY_TTL_MS).toISOString()
      };
      await saveEdition({ ...edition, participants });

      const targetPath = participant.isGuest ? "/secret-santa" : "/area-riservata/secret-santa";
      const recoveryUrl = `${req.nextUrl.origin}${targetPath}?recover=${encodeURIComponent(token)}&p=${encodeURIComponent(participant.id)}`;

      // Blind Admin: NEVER include the recipient name in this email
      const safeTitle = escapeHtml(edition.title);
      const safeName = escapeHtml(participant.name);
      const safeUrl = escapeHtml(recoveryUrl);

      await sendTransactionalEmail({
        to: cleanEmail,
        subject: `Link di recupero — ${edition.title} (valido 1 ora)`,
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #18181b; background-color: #ffffff; border: 1px solid #e4e4e7; border-radius: 16px;">
            <p style="font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #b91c1c; margin: 0 0 8px;">Gli Attomatti — Secret Santa</p>
            <h1 style="font-size: 20px; font-weight: 800; margin: 0 0 12px;">Recupero abbinamento (${safeTitle})</h1>
            <p style="font-size: 14px; line-height: 1.6; color: #3f3f46; margin: 0 0 16px;">
              Ciao <strong>${safeName}</strong>,<br/>
              hai richiesto di rivedere il tuo abbinamento per <strong>${safeTitle}</strong>. Clicca il pulsante qui sotto per riaprire il tuo biglietto:
            </p>
            <div style="margin: 24px 0; text-align: center;">
              <a href="${safeUrl}" style="display: inline-block; background-color: #b91c1c; color: #ffffff; text-decoration: none; font-weight: 700; font-size: 14px; padding: 12px 24px; border-radius: 10px;">Rivedi il mio abbinamento</a>
            </div>
            <p style="font-size: 12px; color: #71717a; margin: 0 0 8px;">Link personale, <strong>valido 1 ora</strong> e <strong>monouso</strong>.</p>
            <p style="font-size: 11px; color: #a1a1aa; word-break: break-all; margin: 0;">${safeUrl}</p>
          </div>
        `,
        text: `Ciao ${participant.name},\n\nEcco il link diretto (valido 1 ora, monouso) per rivedere il tuo abbinamento per ${edition.title}:\n${recoveryUrl}`
      });

      return neutralRes;
    }

    if (action === "recover") {
      if (!checkRateLimit(`ss-recover-consume:${ip}`, 15, 60_000).allowed) {
        return jsonErr("Troppi tentativi. Riprova tra un minuto.", 429);
      }
      const token = String(body?.token || "").trim();
      if (!participantId || !token) return jsonErr("Link di recupero incompleto o non valido.");

      const idx = edition.participants.findIndex((p) => p.id === participantId);
      if (idx === -1) return jsonErr("Partecipante non trovato.", 404);

      const participant = edition.participants[idx];
      if (!participant.recoveryTokenHash || !participant.recoveryTokenExpiresAt) {
        return jsonErr("Questo link di recupero è già stato utilizzato oppure è scaduto. Richiedine uno nuovo.", 401);
      }

      const expiresAtMs = new Date(participant.recoveryTokenExpiresAt).getTime();
      if (Number.isNaN(expiresAtMs) || Date.now() > expiresAtMs) {
        return jsonErr("Il link di recupero è scaduto (validità massima 1 ora). Richiedine uno nuovo.", 401);
      }

      if (!verifySecret(token, participant.recoveryTokenHash, false)) {
        await new Promise((r) => setTimeout(r, 400));
        return jsonErr("Link di recupero non valido. Richiedine uno nuovo.", 401);
      }

      const pairings = decryptJson<Record<string, string>>(edition.pairingsEncrypted);
      const recipient = edition.participants.find((p) => p.id === pairings[participantId]);
      if (!recipient) return jsonErr("Abbinamento non trovato. Contatta l'organizzatore.", 500);

      const previousAccessAt = participant.lastAccessAt;
      const participants = edition.participants.slice();
      participants[idx] = {
        ...participant,
        recoveryTokenHash: undefined,
        recoveryTokenExpiresAt: undefined,
        lastAccessAt: new Date().toISOString(),
        accessCount: (participant.accessCount || 0) + 1,
        recoveryCount: (participant.recoveryCount || 0) + 1
      };
      await saveEdition({ ...edition, participants });

      return NextResponse.json(
        {
          success: true,
          participantName: participant.name,
          recipientName: recipient.name,
          previousAccessAt,
          recoveryCount: participants[idx].recoveryCount,
          adminResetCount: participant.adminResetCount || 0
        },
        { headers: NO_STORE }
      );
    }

    return jsonErr("Azione non valida.");
  } catch (err: unknown) {
    return jsonErr((err as Error)?.message || "Errore durante l'operazione.", 500);
  }
}
