"use server";

import { cookies } from "next/headers";
import crypto from "crypto";
import { constantTimeCompare } from "@/lib/security";
import { getActiveSecretSantaEdition } from "@/lib/secretSantaStorage";
import { SecretSantaEdition } from "@/types/secretSanta";

const GUEST_COOKIE_NAME = "attomatti_ss_guest";

function generateGuestToken(editionId: string, guestCode: string): string {
  const secretKey =
    process.env.SECRET_SANTA_KEY?.trim() ||
    process.env.ADMIN_SECRET?.trim() ||
    process.env.AREA_RISERVATA_PIN?.trim() ||
    "attomatti_ss_guest_fallback";

  return crypto
    .createHmac("sha256", secretKey)
    .update(`ss_guest:${editionId}:${guestCode.trim().toLowerCase()}`)
    .digest("hex");
}

export async function verifySecretSantaGuestCode(
  code: string
): Promise<{ success: boolean; error?: string }> {
  const edition = await getActiveSecretSantaEdition();
  if (!edition) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    return {
      success: false,
      error: "Nessuna edizione Secret Santa attiva al momento."
    };
  }

  const configuredCode = (edition.guestAccessCode || "").trim();
  if (!configuredCode) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    return {
      success: false,
      error: "L'accesso ospiti non è abilitato per questa edizione."
    };
  }

  const cleanInput = (code || "").trim().toLowerCase();
  const cleanConfig = configuredCode.toLowerCase();

  if (constantTimeCompare(cleanInput, cleanConfig)) {
    const token = generateGuestToken(edition.id, configuredCode);
    const cookieStore = await cookies();

    cookieStore.set(GUEST_COOKIE_NAME, token, {
      path: "/",
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax"
    });

    return { success: true };
  }

  await new Promise((resolve) => setTimeout(resolve, 600));
  return { success: false, error: "Codice evento non valido. Riprova." };
}

export async function isSecretSantaGuestAuthenticated(
  edition?: SecretSantaEdition | null
): Promise<boolean> {
  try {
    const target = edition ?? (await getActiveSecretSantaEdition());
    if (!target) return false;
    const configuredCode = (target.guestAccessCode || "").trim();
    if (!configuredCode) return false;

    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get(GUEST_COOKIE_NAME)?.value;
    if (!sessionCookie) return false;

    const expectedToken = generateGuestToken(target.id, configuredCode);
    return constantTimeCompare(sessionCookie, expectedToken);
  } catch {
    return false;
  }
}

export async function logoutSecretSantaGuest(): Promise<{ success: boolean }> {
  try {
    const cookieStore = await cookies();
    cookieStore.delete(GUEST_COOKIE_NAME);
  } catch {
    // Ignore
  }
  return { success: true };
}
