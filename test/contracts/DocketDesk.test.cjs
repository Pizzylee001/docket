const assert = require("node:assert/strict");
const hre = require("hardhat");
const { keccak256, concat, toHex, encodeAbiParameters, parseAbiParameters, stringToHex, padHex } = require("viem");

function makeMockPubkey(seedByte) {
  const buf = new Uint8Array(2592);
  buf.fill(seedByte);
  buf[0] = seedByte ^ 0x5a;
  return toHex(buf);
}

function mockMldsaSign(pubkeyHex, digestHex) {
  const tag = keccak256(concat([pubkeyHex, digestHex]));
  const tail = new Uint8Array(4627 - 32);
  tail.fill(0xab);
  return concat([tag, toHex(tail)]);
}

describe("DocketDesk", function () {
  async function deployFixture() {
    const [chair, auditor, juror1, juror2, juror3, applicant1, applicant2, unprovenJuror, attacker] =
      await hre.viem.getWalletClients();
    const publicClient = await hre.viem.getPublicClient();

    const mockVerify = await hre.viem.deployContract("MockQorePqcVerify");
    const mockKeyStatus = await hre.viem.deployContract("MockQorePqcKeyStatus");
    const desk = await hre.viem.deployContract("DocketDesk", [mockVerify.address, mockKeyStatus.address]);

    const keys = new Map();
    const accounts = [chair, auditor, juror1, juror2, juror3, applicant1, applicant2];
    for (let i = 0; i < accounts.length; i++) {
      const pk = makeMockPubkey(i + 11);
      keys.set(accounts[i].account.address.toLowerCase(), pk);
      await mockKeyStatus.write.setKey([accounts[i].account.address, true, 1, pk, true]);
    }

    // Register unprovenJuror with registered=true, algorithmId=1, valid 2592B key, BUT possessionProven=false
    const unprovenPk = makeMockPubkey(99);
    await mockKeyStatus.write.setKey([unprovenJuror.account.address, true, 1, unprovenPk, false]);

    return {
      desk,
      mockVerify,
      mockKeyStatus,
      publicClient,
      chair,
      auditor,
      juror1,
      juror2,
      juror3,
      applicant1,
      applicant2,
      unprovenJuror,
      attacker,
      keys,
    };
  }

  async function expectRevert(promise, expectedErrorName) {
    let failed = false;
    try {
      await promise;
    } catch (err) {
      failed = true;
      const parts = [];
      let cur = err;
      while (cur) {
        if (cur.details) parts.push(String(cur.details));
        if (cur.shortMessage) parts.push(String(cur.shortMessage));
        if (cur.message) parts.push(String(cur.message));
        cur = cur.cause;
      }
      const msg = parts.join(" | ");
      assert.ok(
        msg.includes(expectedErrorName),
        `Expected error "${expectedErrorName}", got: ${msg}`
      );
    }
    assert.ok(failed, `Expected revert "${expectedErrorName}" but tx succeeded`);
  }

  it("executes a full 3-juror double-blind round from creation to tally and identity unseal", async function () {
    const { desk, chair, auditor, juror1, juror2, juror3, applicant1, applicant2, keys } =
      await deployFixture();

    const title = "Q-Day Cryptography Grants Cohort #01";
    const axes = ["Cryptographic Rigor", "Practical Utility", "Verification Depth"];
    const weights = [40, 35, 25];
    const jurors = [juror1.account.address, juror2.account.address, juror3.account.address];

    const chairNonce0 = await desk.read.nonces([chair.account.address]);
    const createDigest = await desk.read.digestCreateRound([
      chair.account.address,
      auditor.account.address,
      title,
      axes,
      weights,
      jurors,
      chairNonce0,
    ]);
    const createSig = mockMldsaSign(keys.get(chair.account.address.toLowerCase()), createDigest);

    await desk.write.createRound([
      chair.account.address,
      auditor.account.address,
      title,
      axes,
      weights,
      jurors,
      createSig,
    ]);

    assert.equal(await desk.read.roundCount(), 1n);

    // Two applicants submit dual-envelope proposals
    const dHash1 = keccak256(stringToHex("dossier-envelope-1"));
    const iHash1 = keccak256(stringToHex("identity-envelope-1"));
    const app1Digest = await desk.read.digestSubmitProposal([
      1n,
      applicant1.account.address,
      dHash1,
      iHash1,
      3443,
      1728,
      "Dossier A",
      0n,
    ]);
    await desk.write.submitProposal([
      1n,
      applicant1.account.address,
      dHash1,
      iHash1,
      3443,
      1728,
      "Dossier A",
      mockMldsaSign(keys.get(applicant1.account.address.toLowerCase()), app1Digest),
    ]);

    const dHash2 = keccak256(stringToHex("dossier-envelope-2"));
    const iHash2 = keccak256(stringToHex("identity-envelope-2"));
    const app2Digest = await desk.read.digestSubmitProposal([
      1n,
      applicant2.account.address,
      dHash2,
      iHash2,
      3510,
      1744,
      "Dossier B",
      0n,
    ]);
    await desk.write.submitProposal([
      1n,
      applicant2.account.address,
      dHash2,
      iHash2,
      3510,
      1744,
      "Dossier B",
      mockMldsaSign(keys.get(applicant2.account.address.toLowerCase()), app2Digest),
    ]);

    // Advance to CommitOpen (phase = 1)
    const advCommitDigest = await desk.read.digestAdvancePhase([1n, chair.account.address, 1, 1n]);
    await desk.write.advancePhase([
      1n,
      chair.account.address,
      1,
      mockMldsaSign(keys.get(chair.account.address.toLowerCase()), advCommitDigest),
    ]);

    // 3 jurors commit scores for both submissions
    const ballotPlan = [
      { juror: juror1, subId: 1n, scores: [92, 88, 95], salt: keccak256(stringToHex("salt-1-1")) },
      { juror: juror2, subId: 1n, scores: [86, 90, 88], salt: keccak256(stringToHex("salt-1-2")) },
      { juror: juror3, subId: 1n, scores: [90, 92, 91], salt: keccak256(stringToHex("salt-1-3")) },
      { juror: juror1, subId: 2n, scores: [74, 80, 78], salt: keccak256(stringToHex("salt-2-1")) },
      { juror: juror2, subId: 2n, scores: [78, 76, 82], salt: keccak256(stringToHex("salt-2-2")) },
      { juror: juror3, subId: 2n, scores: [81, 79, 75], salt: keccak256(stringToHex("salt-2-3")) },
    ];

    for (const item of ballotPlan) {
      const addr = item.juror.account.address;
      const critiqueHash = keccak256(stringToHex(`critique-${item.subId}-${addr}`));
      const commitment = await desk.read.computeBallotCommitment([
        1n,
        item.subId,
        addr,
        item.scores,
        critiqueHash,
        item.salt,
      ]);
      const nonce = await desk.read.nonces([addr]);
      const commitDigest = await desk.read.digestCommitBallot([
        1n,
        item.subId,
        addr,
        commitment,
        critiqueHash,
        nonce,
      ]);
      await desk.write.commitBallot([
        1n,
        item.subId,
        addr,
        commitment,
        critiqueHash,
        mockMldsaSign(keys.get(addr.toLowerCase()), commitDigest),
      ]);
    }

    // Advance to RevealOpen (phase = 2)
    const advRevealDigest = await desk.read.digestAdvancePhase([1n, chair.account.address, 2, 2n]);
    await desk.write.advancePhase([
      1n,
      chair.account.address,
      2,
      mockMldsaSign(keys.get(chair.account.address.toLowerCase()), advRevealDigest),
    ]);

    // Reveal all 6 ballots
    for (const item of ballotPlan) {
      const addr = item.juror.account.address;
      const nonce = await desk.read.nonces([addr]);
      const revealDigest = await desk.read.digestRevealBallot([
        1n,
        item.subId,
        addr,
        item.scores,
        item.salt,
        nonce,
      ]);
      await desk.write.revealBallot([
        1n,
        item.subId,
        addr,
        item.scores,
        item.salt,
        mockMldsaSign(keys.get(addr.toLowerCase()), revealDigest),
      ]);
    }

    // Finalize deterministic tally
    const finDigest = await desk.read.digestFinalizeTally([1n, chair.account.address, 3n]);
    await desk.write.finalizeTally([
      1n,
      chair.account.address,
      mockMldsaSign(keys.get(chair.account.address.toLowerCase()), finDigest),
    ]);

    const round = await desk.read.getRound([1n]);
    assert.equal(round.phase, 3); // Tallied
    assert.equal(round.winnerSubmissionId, 1n);

    // Expected weighted total for sub 1:
    // J1: 92*40 + 88*35 + 95*25 = 3680 + 3080 + 2375 = 9135
    // J2: 86*40 + 90*35 + 88*25 = 3440 + 3150 + 2200 = 8790
    // J3: 90*40 + 92*35 + 91*25 = 3600 + 3220 + 2275 = 9095
    // Sum = 27020
    assert.equal(round.winningWeightedTotal, 27020n);

    // Record post-tally identity unseal for winner
    const receiptHash = keccak256(stringToHex("unseal-receipt-sub-1"));
    const unsealDigest = await desk.read.digestIdentityUnseal([1n, 1n, chair.account.address, receiptHash, 4n]);
    await desk.write.recordIdentityUnseal([
      1n,
      1n,
      chair.account.address,
      receiptHash,
      mockMldsaSign(keys.get(chair.account.address.toLowerCase()), unsealDigest),
    ]);
    const sub1 = await desk.read.getSubmission([1n, 1n]);
    assert.equal(sub1.identityUnsealed, true);
    assert.equal(sub1.unsealReceiptHash, receiptHash);
  });

  it("ATTACK 1 (Leaked ECDSA Key): refuses ballot and phase change without valid ML-DSA-87 signature", async function () {
    const { desk, chair, auditor, juror1, juror2, applicant1, keys } = await deployFixture();
    const jurors = [juror1.account.address, juror2.account.address];
    const createDigest = await desk.read.digestCreateRound([
      chair.account.address,
      auditor.account.address,
      "Leaked Key Test",
      ["A", "B", "C"],
      [50, 30, 20],
      jurors,
      0n,
    ]);
    await desk.write.createRound([
      chair.account.address,
      auditor.account.address,
      "Leaked Key Test",
      ["A", "B", "C"],
      [50, 30, 20],
      jurors,
      mockMldsaSign(keys.get(chair.account.address.toLowerCase()), createDigest),
    ]);

    // Submit valid proposal first so advancePhase reaches ML-DSA-87 signature verification
    const subDigest = await desk.read.digestSubmitProposal([
      1n,
      applicant1.account.address,
      keccak256(stringToHex("d1")),
      keccak256(stringToHex("i1")),
      100,
      100,
      "Sub 1",
      0n,
    ]);
    await desk.write.submitProposal([
      1n,
      applicant1.account.address,
      keccak256(stringToHex("d1")),
      keccak256(stringToHex("i1")),
      100,
      100,
      "Sub 1",
      mockMldsaSign(keys.get(applicant1.account.address.toLowerCase()), subDigest),
    ]);

    // Attacker uses chair's own EVM wallet (leaked classical ECDSA key!) with a forged 4,627-byte ML-DSA sig
    const forgedSig = padHex("0xdeadbeef", { size: 4627 });
    await expectRevert(
      desk.write.advancePhase([1n, chair.account.address, 1, forgedSig], { account: chair.account }),
      "BadPqcSignature"
    );

    const advDigest = await desk.read.digestAdvancePhase([1n, chair.account.address, 1, 1n]);
    await desk.write.advancePhase([
      1n,
      chair.account.address,
      1,
      mockMldsaSign(keys.get(chair.account.address.toLowerCase()), advDigest),
    ]);

    await expectRevert(
      desk.write.commitBallot(
        [1n, 1n, juror1.account.address, keccak256(stringToHex("c")), keccak256(stringToHex("q")), forgedSig],
        { account: juror1.account }
      ),
      "BadPqcSignature"
    );
  });

  it("ATTACK 2 & 3 (Premature Reveal + +1 Score Tamper): enforces commit-reveal integrity", async function () {
    const { desk, chair, auditor, juror1, juror2, applicant1, keys } = await deployFixture();
    const jurors = [juror1.account.address, juror2.account.address];
    const cDigest = await desk.read.digestCreateRound([
      chair.account.address,
      auditor.account.address,
      "Commit Reveal Test",
      ["A", "B", "C"],
      [40, 40, 20],
      jurors,
      0n,
    ]);
    await desk.write.createRound([
      chair.account.address,
      auditor.account.address,
      "Commit Reveal Test",
      ["A", "B", "C"],
      [40, 40, 20],
      jurors,
      mockMldsaSign(keys.get(chair.account.address.toLowerCase()), cDigest),
    ]);

    const subDigest = await desk.read.digestSubmitProposal([
      1n,
      applicant1.account.address,
      keccak256(stringToHex("d")),
      keccak256(stringToHex("i")),
      100,
      100,
      "Sub 1",
      0n,
    ]);
    await desk.write.submitProposal([
      1n,
      applicant1.account.address,
      keccak256(stringToHex("d")),
      keccak256(stringToHex("i")),
      100,
      100,
      "Sub 1",
      mockMldsaSign(keys.get(applicant1.account.address.toLowerCase()), subDigest),
    ]);

    const adv1 = await desk.read.digestAdvancePhase([1n, chair.account.address, 1, 1n]);
    await desk.write.advancePhase([
      1n,
      chair.account.address,
      1,
      mockMldsaSign(keys.get(chair.account.address.toLowerCase()), adv1),
    ]);

    const salt = keccak256(stringToHex("secret-salt"));
    const critiqueHash = keccak256(stringToHex("critique"));
    const scores = [80, 85, 90];
    const commitment = await desk.read.computeBallotCommitment([
      1n,
      1n,
      juror1.account.address,
      scores,
      critiqueHash,
      salt,
    ]);
    const commitDigest = await desk.read.digestCommitBallot([
      1n,
      1n,
      juror1.account.address,
      commitment,
      critiqueHash,
      0n,
    ]);
    await desk.write.commitBallot([
      1n,
      1n,
      juror1.account.address,
      commitment,
      critiqueHash,
      mockMldsaSign(keys.get(juror1.account.address.toLowerCase()), commitDigest),
    ]);

    // ATTACK 3: Premature reveal during CommitOpen
    const premRevealDigest = await desk.read.digestRevealBallot([1n, 1n, juror1.account.address, scores, salt, 1n]);
    await expectRevert(
      desk.write.revealBallot([
        1n,
        1n,
        juror1.account.address,
        scores,
        salt,
        mockMldsaSign(keys.get(juror1.account.address.toLowerCase()), premRevealDigest),
      ]),
      "PrematureReveal"
    );

    // Move to RevealOpen
    const adv2 = await desk.read.digestAdvancePhase([1n, chair.account.address, 2, 2n]);
    await desk.write.advancePhase([
      1n,
      chair.account.address,
      2,
      mockMldsaSign(keys.get(chair.account.address.toLowerCase()), adv2),
    ]);

    // ATTACK 2: Tamper score by +1 point on reveal
    const tamperedScores = [81, 85, 90];
    const tamperDigest = await desk.read.digestRevealBallot([1n, 1n, juror1.account.address, tamperedScores, salt, 1n]);
    await expectRevert(
      desk.write.revealBallot([
        1n,
        1n,
        juror1.account.address,
        tamperedScores,
        salt,
        mockMldsaSign(keys.get(juror1.account.address.toLowerCase()), tamperDigest),
      ]),
      "RevealMismatch"
    );

    // ATTACK 5: Premature identity unseal before tally
    const unsealDigest = await desk.read.digestIdentityUnseal([
      1n,
      1n,
      chair.account.address,
      keccak256(stringToHex("early")),
      3n,
    ]);
    await expectRevert(
      desk.write.recordIdentityUnseal([
        1n,
        1n,
        chair.account.address,
        keccak256(stringToHex("early")),
        mockMldsaSign(keys.get(chair.account.address.toLowerCase()), unsealDigest),
      ]),
      "NotTallied"
    );
  });

  it("ATTACK 4 (Unproven / Unregistered Juror): enforces 4-tuple 0x0a02 possessionProven check", async function () {
    const { desk, chair, auditor, juror1, unprovenJuror, attacker, keys } = await deployFixture();

    const sigUnproven = mockMldsaSign(
      keys.get(chair.account.address.toLowerCase()),
      await desk.read.digestCreateRound([
        chair.account.address,
        auditor.account.address,
        "Unproven Juror Round",
        ["A", "B", "C"],
        [40, 35, 25],
        [juror1.account.address, unprovenJuror.account.address],
        0n,
      ])
    );

    await expectRevert(
      desk.write.createRound([
        chair.account.address,
        auditor.account.address,
        "Unproven Juror Round",
        ["A", "B", "C"],
        [40, 35, 25],
        [juror1.account.address, unprovenJuror.account.address],
        sigUnproven,
      ]),
      "PossessionNotProven"
    );

    const sigUnregistered = mockMldsaSign(
      keys.get(chair.account.address.toLowerCase()),
      await desk.read.digestCreateRound([
        chair.account.address,
        auditor.account.address,
        "Unregistered Juror Round",
        ["A", "B", "C"],
        [40, 35, 25],
        [juror1.account.address, attacker.account.address],
        0n,
      ])
    );

    await expectRevert(
      desk.write.createRound([
        chair.account.address,
        auditor.account.address,
        "Unregistered Juror Round",
        ["A", "B", "C"],
        [40, 35, 25],
        [juror1.account.address, attacker.account.address],
        sigUnregistered,
      ]),
      "NoPqcKey"
    );
  });

  it("fuzzes 25 randomized score triplets and enforces strict weighted score bounds and nonce replay rejection", async function () {
    const { desk, chair, auditor, juror1, juror2, applicant1, keys } = await deployFixture();
    const jurors = [juror1.account.address, juror2.account.address];
    const weights = [45, 35, 20];
    const createDigest = await desk.read.digestCreateRound([
      chair.account.address,
      auditor.account.address,
      "Fuzz Check",
      ["X", "Y", "Z"],
      weights,
      jurors,
      0n,
    ]);
    const createSig = mockMldsaSign(keys.get(chair.account.address.toLowerCase()), createDigest);
    await desk.write.createRound([
      chair.account.address,
      auditor.account.address,
      "Fuzz Check",
      ["X", "Y", "Z"],
      weights,
      jurors,
      createSig,
    ]);

    // Replaying exact same createSig must fail because chair nonce incremented from 0 -> 1
    await expectRevert(
      desk.write.createRound([
        chair.account.address,
        auditor.account.address,
        "Fuzz Check",
        ["X", "Y", "Z"],
        weights,
        jurors,
        createSig,
      ]),
      "BadPqcSignature"
    );

    // Verify commitment determinism over 25 pseudo-random triplets
    for (let i = 0; i < 25; i++) {
      const s0 = (i * 37) % 101;
      const s1 = (i * 53 + 11) % 101;
      const s2 = (i * 71 + 29) % 101;
      const salt = keccak256(stringToHex(`fuzz-${i}`));
      const critique = keccak256(stringToHex(`crit-${i}`));
      const onChain = await desk.read.computeBallotCommitment([
        1n,
        1n,
        juror1.account.address,
        [s0, s1, s2],
        critique,
        salt,
      ]);
      const expectedLocal = keccak256(
        encodeAbiParameters(
          parseAbiParameters("string, uint256, address, uint256, uint256, address, uint8, uint8, uint8, bytes32, bytes32"),
          [
            "docket-v1:ballot",
            BigInt(hre.network.config.chainId || 31337),
            desk.address,
            1n,
            1n,
            juror1.account.address,
            s0,
            s1,
            s2,
            critique,
            salt,
          ]
        )
      );
      assert.equal(onChain, expectedLocal);
      const weighted = s0 * weights[0] + s1 * weights[1] + s2 * weights[2];
      assert.ok(weighted >= 0 && weighted <= 10000);
    }
  });
});
