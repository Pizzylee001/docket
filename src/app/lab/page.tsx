import { AttackLab } from "@/components/AttackLab";

export const metadata = {
  title: "Q-Day & Bias Attack Lab | Docket",
  description:
    "Fire 5 real adversarial attacks against deployed DocketDesk.sol on QoreChain Diana and ML-KEM-1024 QoreSeal envelopes.",
};

export default function LabPage() {
  return <AttackLab />;
}
