import { AuditVerifier } from "@/components/AuditVerifier";

export const metadata = {
  title: "Independent Audit Verifier | Docket",
  description:
    "Independently verify QoreSeal envelopes, ballot commitments, ML-DSA-87 signatures, and deterministic tallies against QoreChain Diana.",
};

export default function VerifyPage() {
  return <AuditVerifier />;
}
