export type SecretSantaStatus = "draft" | "drawn" | "archived";

export interface SecretSantaParticipant {
  id: string; // slug stabile (memberNameToSlug) per matching storico multi-edizione
  name: string;
  isGuest: boolean;
  emailEncrypted?: string; // AES-256-GCM; MAI esposto in API Admin/Pubbliche
  emailHash?: string; // scrypt hash normalizzato (lowercase+trim) per verifica recupero
  claimedAt?: string; // ISO timestamp della prima apertura (blocca future selezioni dirette)
  lastAccessAt?: string;
  accessCount?: number;
  recoveryTokenHash?: string; // hash scrypt del token monouso (1h)
  recoveryTokenExpiresAt?: string;
  recoveryCount?: number;
  adminResetCount?: number; // traccia trasparente di eventuali reset da admin
}

export interface SecretSantaExclusion {
  id: string;
  fromId: string;
  toId: string;
  bidirectional: boolean; // true = A <-> B, false = A -/> B
}

export interface SecretSantaEdition {
  id: string;
  title: string;
  year: number;
  status: SecretSantaStatus;
  budget?: string;
  exchangeDate?: string; // YYYY-MM-DD
  exchangeTime?: string; // HH:mm
  location?: string;
  notes?: string;
  guestAccessCode?: string; // usato solo per accesso ospiti su /secret-santa
  allowAdminEmailReset?: boolean; // false di default per massima sicurezza Blind Admin
  avoidHistoryEditionIds: string[];
  participants: SecretSantaParticipant[];
  exclusions: SecretSantaExclusion[];
  pairingsEncrypted?: string; // AES-256-GCM; MAI esposto in API Admin/Pubbliche
  drawnAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SecretSantaEditionIndexEntry {
  id: string;
  title: string;
  year: number;
  status: SecretSantaStatus;
  drawnAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SecretSantaIndex {
  activeEditionId: string | null;
  editions: SecretSantaEditionIndexEntry[];
}

export interface AdminParticipantView {
  id: string;
  name: string;
  isGuest: boolean;
  hasClaimed: boolean;
  claimedAt?: string;
  lastAccessAt?: string;
  accessCount: number;
  hasRecoveryPending: boolean;
  recoveryCount: number;
  adminResetCount: number;
}

export interface AdminEditionView {
  id: string;
  title: string;
  year: number;
  status: SecretSantaStatus;
  budget?: string;
  exchangeDate?: string;
  exchangeTime?: string;
  location?: string;
  notes?: string;
  guestAccessCode?: string;
  allowAdminEmailReset: boolean;
  avoidHistoryEditionIds: string[];
  participants: AdminParticipantView[];
  exclusions: SecretSantaExclusion[];
  hasPairings: boolean;
  claimedCount: number;
  drawnAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ParticipantPublicRow {
  id: string;
  name: string;
  isGuest: boolean;
  hasClaimed: boolean;
}

export interface ParticipantEditionView {
  id: string;
  title: string;
  year: number;
  status: SecretSantaStatus;
  budget?: string;
  exchangeDate?: string;
  exchangeTime?: string;
  location?: string;
  notes?: string;
  hasGuestAccessCode: boolean;
  participants: ParticipantPublicRow[];
  drawnAt?: string;
}

export interface ActiveSecretSantaSummary {
  id: string;
  title: string;
  year: number;
  status: SecretSantaStatus;
  budget?: string;
  exchangeDate?: string;
  claimedCount: number;
  totalParticipants: number;
}
