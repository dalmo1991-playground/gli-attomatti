import crypto from "crypto";

export type SecretSantaKeyMode = "dedicated" | "derived" | "dev-fallback";

export interface EncryptionKeyInfo {
  mode: SecretSantaKeyMode;
  label: string;
}

const AES_PREFIX = "v1";
const SCRYPT_PREFIX = "s1";

function cleanEnvValue(raw?: string): string {
  if (!raw) return "";
  return raw.trim().replace(/^["']|["']$/g, "").trim();
}

function deriveEncryptionKey(): { key: Buffer; mode: SecretSantaKeyMode } {
  const dedicated = cleanEnvValue(process.env.SECRET_SANTA_KEY);
  if (dedicated) {
    return {
      key: crypto.scryptSync(dedicated, "attomatti-secret-santa-dedicated-salt", 32),
      mode: "dedicated"
    };
  }

  const adminSecret =
    cleanEnvValue(process.env.ADMIN_SECRET) || cleanEnvValue(process.env.EMAIL_API_SECRET);
  if (adminSecret) {
    return {
      key: crypto.scryptSync(adminSecret, "attomatti-secret-santa-derived-salt", 32),
      mode: "derived"
    };
  }

  if (process.env.NODE_ENV !== "production") {
    return {
      key: crypto.scryptSync("attomatti-dev-secret-santa-key", "attomatti-dev-salt", 32),
      mode: "dev-fallback"
    };
  }

  throw new Error(
    "Chiave di cifratura Secret Santa mancante: imposta SECRET_SANTA_KEY (o ADMIN_SECRET) su Vercel."
  );
}

export function getEncryptionKeyInfo(): EncryptionKeyInfo {
  try {
    const { mode } = deriveEncryptionKey();
    if (mode === "dedicated") {
      return { mode, label: "Chiave dedicata (SECRET_SANTA_KEY)" };
    }
    if (mode === "derived") {
      return {
        mode,
        label: "Chiave derivata da ADMIN_SECRET (consigliato impostare SECRET_SANTA_KEY)"
      };
    }
    return { mode, label: "Chiave locale di sviluppo" };
  } catch {
    return { mode: "dev-fallback", label: "Chiave non configurata" };
  }
}

/**
 * Encrypts any JSON-serializable payload with AES-256-GCM.
 * Format: v1:<ivHex>:<authTagHex>:<ciphertextHex>
 */
export function encryptJson<T>(data: T): string {
  const { key } = deriveEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(data), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${AES_PREFIX}:${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`;
}

/**
 * Decrypts a payload produced by encryptJson.
 */
export function decryptJson<T>(payload: string): T {
  const parts = (payload || "").split(":");
  if (parts.length !== 4 || parts[0] !== AES_PREFIX) {
    throw new Error("Formato dati cifrati non valido.");
  }

  const [, ivHex, authTagHex, ciphertextHex] = parts;
  const { key } = deriveEncryptionKey();
  const iv = Buffer.from(ivHex, "hex");
  const authTag = Buffer.from(authTagHex, "hex");
  const ciphertext = Buffer.from(ciphertextHex, "hex");

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(decrypted.toString("utf8")) as T;
}

export function normalizeEmail(email: string): string {
  return (email || "").trim().toLowerCase();
}

export function isValidEmailFormat(email: string): boolean {
  const clean = normalizeEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
}

/**
 * Hashes a secret (email or recovery token) with scrypt and random 16-byte salt.
 */
export function hashSecret(raw: string, normalize: boolean = false): string {
  const value = normalize ? normalizeEmail(raw) : (raw || "").trim();
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(value, salt, 32).toString("hex");
  return `${SCRYPT_PREFIX}:${salt}:${derived}`;
}

/**
 * Verifies a secret against a scrypt hash in constant time.
 */
export function verifySecret(
  raw: string,
  storedHash?: string,
  normalize: boolean = false
): boolean {
  if (!storedHash || !raw) return false;
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== SCRYPT_PREFIX) return false;

  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  const value = normalize ? normalizeEmail(raw) : (raw || "").trim();
  const derived = crypto.scryptSync(value, salt, 32);
  const expected = Buffer.from(expectedHex, "hex");

  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

/**
 * Generates a high-entropy URL-safe recovery token (256-bit).
 */
export function generateRecoveryToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}
