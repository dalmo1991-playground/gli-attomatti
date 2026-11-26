import { Metadata } from "next";
import { getActiveSecretSantaEdition, toParticipantEditionView } from "@/lib/secretSantaStorage";
import SecretSantaClient from "@/components/secret-santa/SecretSantaClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Secret Santa — Area Riservata Gli Attomatti",
  description: "Scopri o recupera il tuo abbinamento segreto per il Secret Santa di compagnia.",
  robots: {
    index: false,
    follow: false
  }
};

export default async function AreaRiservataSecretSantaPage() {
  const edition = await getActiveSecretSantaEdition();
  const view = edition ? toParticipantEditionView(edition) : null;

  return <SecretSantaClient initialEdition={view} mode="area-riservata" />;
}
