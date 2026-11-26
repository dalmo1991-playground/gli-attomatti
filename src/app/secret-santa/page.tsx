import { Metadata } from "next";
import { isAreaRiservataAuthenticated } from "@/app/actions/areaRiservataAuth";
import { isSecretSantaGuestAuthenticated } from "@/app/actions/secretSantaGuestAuth";
import { getActiveSecretSantaEdition, toParticipantEditionView } from "@/lib/secretSantaStorage";
import SecretSantaClient from "@/components/secret-santa/SecretSantaClient";
import SecretSantaGuestGate from "@/components/secret-santa/SecretSantaGuestGate";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Secret Santa — Gli Attomatti",
  description: "Accesso partecipanti Secret Santa.",
  robots: {
    index: false,
    follow: false
  }
};

export default async function SecretSantaPublicGuestPage() {
  const edition = await getActiveSecretSantaEdition();
  const isMember = await isAreaRiservataAuthenticated();
  const isGuest = await isSecretSantaGuestAuthenticated(edition);

  if (!edition) {
    return (
      <main className="min-h-screen bg-background text-foreground pt-6 pb-12">
        <SecretSantaClient initialEdition={null} mode="guest" />
      </main>
    );
  }

  if (!isMember && !isGuest) {
    return (
      <main className="min-h-screen bg-background text-foreground pt-6 pb-12">
        <SecretSantaGuestGate />
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background text-foreground pt-6 pb-12">
      <SecretSantaClient
        initialEdition={toParticipantEditionView(edition)}
        mode={isMember ? "area-riservata" : "guest"}
      />
    </main>
  );
}
