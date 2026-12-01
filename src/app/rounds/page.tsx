import { RoundsDirectory } from "@/components/RoundsDirectory";

export const metadata = {
  title: "Evaluation Rounds | Docket",
  description:
    "Inspect live QoreChain Diana evaluation rounds, check juror ML-DSA-87 Proof-of-Possession keys, and run interactive double-blind PQ rounds.",
};

export default function RoundsPage() {
  return <RoundsDirectory />;
}
