import { describe, expect, it } from "vitest";
import { mldsa87 } from "@qorechain/pqc";
import { bytesToHex, keccak256, stringToHex, type Address } from "viem";
import {
  computeBallotCommitmentLocal,
  DIANA_CHAIN_ID_COSMOS,
  DIANA_EVM_CHAIN_ID,
  digestCommitBallotLocal,
  digestRevealBallotLocal,
} from "../../src/lib/chain";
import {
  generateSealKeys,
  openCritiqueEnvelope,
  openDossierEnvelope,
  openIdentityEnvelope,
  recipientOf,
  sealCritiqueEnvelope,
  sealDualSubmission,
  signDigestMldsa87,
  verifyAuditBundle,
  type AuditBundle,
} from "../../src/lib/qoreseal";

describe("Docket QoreSeal dual-envelope & Audit Bundle crypto", () => {
  it("isolates blinded dossier (jurors only) from applicant identity (chair + auditor only) with real ML-KEM-1024 + X25519", () => {
    const juror1 = generateSealKeys();
    const juror2 = generateSealKeys();
    const juror3 = generateSealKeys();
    const chair = generateSealKeys();
    const auditor = generateSealKeys();
    const outsider = generateSealKeys();

    const sealed = sealDualSubmission({
      roundId: 1,
      submissionId: 1,
      dossier: {
        title: "Lattice-Hardened Treasury Guard",
        summary: "ML-DSA-87 multisig enforcement on Diana 9800.",
        methodology: "Direct precompile verification via 0x0a01 and 4-tuple 0x0a02.",
        budgetOrScope: "12 weeks, open source MIT",
      },
      identity: {
        authorName: "Dr. Elena Vance",
        organization: "Zurich Cryptography Lab",
        contactOrHandle: "@elenavance",
        applicantQorAddress: "qor1j9gj92ffkmud24p4uzszexhqnuy0dq9sf5ymwp",
      },
      jurorRecipients: [recipientOf(juror1), recipientOf(juror2), recipientOf(juror3)],
      custodyRecipients: [recipientOf(chair), recipientOf(auditor)],
    });

    // All 3 jurors decrypt the blinded dossier cleanly
    const openedJ1 = openDossierEnvelope({
      roundId: 1,
      submissionId: 1,
      envelopeText: sealed.dossierEnvelopeText,
      keys: juror1,
    });
    expect(openedJ1.title).toBe("Lattice-Hardened Treasury Guard");

    // Jurors CANNOT open Envelope B (Identity Custody)
    expect(() =>
      openIdentityEnvelope({
        roundId: 1,
        submissionId: 1,
        envelopeText: sealed.identityEnvelopeText,
        keys: juror1,
      })
    ).toThrow();

    // Chair and Auditor decrypt Envelope B cleanly
    const openedChair = openIdentityEnvelope({
      roundId: 1,
      submissionId: 1,
      envelopeText: sealed.identityEnvelopeText,
      keys: chair,
    });
    expect(openedChair.authorName).toBe("Dr. Elena Vance");

    const openedAuditor = openIdentityEnvelope({
      roundId: 1,
      submissionId: 1,
      envelopeText: sealed.identityEnvelopeText,
      keys: auditor,
    });
    expect(openedAuditor.organization).toBe("Zurich Cryptography Lab");

    // Outsider cannot decrypt either envelope
    expect(() =>
      openDossierEnvelope({
        roundId: 1,
        submissionId: 1,
        envelopeText: sealed.dossierEnvelopeText,
        keys: outsider,
      })
    ).toThrow();

    // Cross-submission AAD replay attack (wrong submissionId = 2) fails closed
    expect(() =>
      openDossierEnvelope({
        roundId: 1,
        submissionId: 2,
        envelopeText: sealed.dossierEnvelopeText,
        keys: juror1,
      })
    ).toThrow();
  });

  it("verifies a complete real ML-DSA-87 Audit Bundle and catches both +1 score tamper and forged signatures", () => {
    const chairSeal = generateSealKeys();
    const auditorSeal = generateSealKeys();
    const juror1Seal = generateSealKeys();
    const juror2Seal = generateSealKeys();

    const j1Pq = mldsa87.keygen();
    const j2Pq = mldsa87.keygen();

    const contractAddress: Address = "0x1111111111111111111111111111111111111111";
    const chairAddr: Address = "0x2222222222222222222222222222222222222222";
    const auditorAddr: Address = "0x3333333333333333333333333333333333333333";
    const j1Addr: Address = "0x4444444444444444444444444444444444444444";
    const j2Addr: Address = "0x5555555555555555555555555555555555555555";
    const appAddr: Address = "0x6666666666666666666666666666666666666666";

    const sealed = sealDualSubmission({
      roundId: 1,
      submissionId: 1,
      dossier: {
        title: "Threshold KEM Bridge",
        summary: "Hybrid post-quantum bridge proof",
        methodology: "ML-KEM-1024 + ML-DSA-87",
        budgetOrScope: "8 weeks",
      },
      identity: {
        authorName: "Kenji Sato",
        organization: "Kyoto Lattice",
        contactOrHandle: "@kenjisato",
        applicantQorAddress: "qor1applicant000000000000000000000000000000",
      },
      jurorRecipients: [recipientOf(juror1Seal), recipientOf(juror2Seal)],
      custodyRecipients: [recipientOf(chairSeal), recipientOf(auditorSeal)],
    });

    const critique1 = sealCritiqueEnvelope({
      roundId: 1,
      submissionId: 1,
      critiqueText: "Sound proof structure and clean threat model.",
      recipients: [recipientOf(chairSeal), recipientOf(auditorSeal), recipientOf(juror1Seal)],
    });
    expect(
      openCritiqueEnvelope({
        roundId: 1,
        submissionId: 1,
        envelopeText: critique1.envelopeText,
        keys: chairSeal,
      })
    ).toBe("Sound proof structure and clean threat model.");

    const salt1 = keccak256(stringToHex("salt-juror-1"));
    const scores1: [number, number, number] = [90, 88, 92];
    const commit1 = computeBallotCommitmentLocal({
      chainId: BigInt(DIANA_EVM_CHAIN_ID),
      contractAddress,
      roundId: 1n,
      submissionId: 1n,
      juror: j1Addr,
      scores: scores1,
      critiqueEnvelopeHash: critique1.envelopeHash,
      salt: salt1,
    });
    const cDigest1 = digestCommitBallotLocal({
      chainId: BigInt(DIANA_EVM_CHAIN_ID),
      contractAddress,
      roundId: 1n,
      submissionId: 1n,
      juror: j1Addr,
      commitmentHash: commit1,
      critiqueEnvelopeHash: critique1.envelopeHash,
      nonce: 0n,
    });
    const rDigest1 = digestRevealBallotLocal({
      chainId: BigInt(DIANA_EVM_CHAIN_ID),
      contractAddress,
      roundId: 1n,
      submissionId: 1n,
      juror: j1Addr,
      scores: scores1,
      salt: salt1,
      nonce: 1n,
    });

    const bundle: AuditBundle = {
      version: "docket-audit-v1",
      network: DIANA_CHAIN_ID_COSMOS,
      evmChainId: DIANA_EVM_CHAIN_ID,
      contractAddress,
      roundId: 1,
      title: "PQ Research Cohort",
      rubricAxes: ["Security", "Utility", "Verification"],
      rubricWeights: [40, 35, 25],
      chairAddress: chairAddr,
      auditorAddress: auditorAddr,
      jurorAddresses: [j1Addr, j2Addr],
      submissions: [
        {
          submissionId: 1,
          label: "Dossier A",
          applicantAddress: appAddr,
          dossierEnvelopeText: sealed.dossierEnvelopeText,
          identityEnvelopeText: sealed.identityEnvelopeText,
          dossierHash: sealed.dossierHash,
          identityHash: sealed.identityHash,
          dossierBytesLen: sealed.dossierBytesLen,
          identityBytesLen: sealed.identityBytesLen,
        },
      ],
      ballots: [
        {
          submissionId: 1,
          jurorAddress: j1Addr,
          jurorQorAddress: "qor1juror100000000000000000000000000000000",
          jurorMldsaPubkeyHex: bytesToHex(j1Pq.publicKey),
          scores: scores1,
          salt: salt1,
          critiqueEnvelopeText: critique1.envelopeText,
          critiqueEnvelopeHash: critique1.envelopeHash,
          commitmentHash: commit1,
          commitNonce: 0,
          commitMldsaSigHex: signDigestMldsa87(j1Pq.secretKey, cDigest1),
          revealNonce: 1,
          revealMldsaSigHex: signDigestMldsa87(j1Pq.secretKey, rDigest1),
        },
      ],
      winnerSubmissionId: 1,
      winningWeightedTotal: 90 * 40 + 88 * 35 + 92 * 25,
      exportedAt: new Date().toISOString(),
    };

    const validReport = verifyAuditBundle(bundle);
    expect(validReport.valid).toBe(true);
    expect(validReport.recomputedWinnerId).toBe(1);

    // Tamper score by +1 -> must fail verification
    const tamperedBundle: AuditBundle = structuredClone(bundle);
    tamperedBundle.ballots[0].scores[0] = 91;
    const tamperedReport = verifyAuditBundle(tamperedBundle);
    expect(tamperedReport.valid).toBe(false);

    // Swap juror pubkey to j2Pq -> ML-DSA-87 verification must fail
    const wrongKeyBundle: AuditBundle = structuredClone(bundle);
    wrongKeyBundle.ballots[0].jurorMldsaPubkeyHex = bytesToHex(j2Pq.publicKey);
    const wrongKeyReport = verifyAuditBundle(wrongKeyBundle);
    expect(wrongKeyReport.valid).toBe(false);
  });
});
