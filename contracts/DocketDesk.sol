// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IQorePqcVerify, IQorePqcKeyStatus} from "./interfaces/IQorePQC.sol";

/// @title DocketDesk
/// @notice Post-quantum double-blind evaluation desk on QoreChain Diana (EVM 9800).
/// Every authority action is gated by an on-chain ML-DSA-87 signature verified via 0x...0a01
/// against a possessionProven key returned by 0x...0a02. Classical ECDSA keys have zero authority.
contract DocketDesk {
    uint8 public constant ALGORITHM_ML_DSA_87 = 1;
    uint256 public constant ML_DSA_87_PK_LEN = 2592;
    uint256 public constant ML_DSA_87_SIG_LEN = 4627;
    uint8 public constant MAX_AXIS_SCORE = 100;
    uint256 public constant MIN_JURORS = 2;
    uint256 public constant MAX_JURORS = 7;

    address public immutable pqcVerifyPrecompile;
    address public immutable pqcKeyStatusPrecompile;

    enum Phase {
        SubmissionOpen,
        CommitOpen,
        RevealOpen,
        Tallied
    }

    struct Round {
        uint256 id;
        address chair;
        address auditor;
        string title;
        string[3] rubricAxes;
        uint8[3] rubricWeights;
        Phase phase;
        uint256 submissionCount;
        uint256 winnerSubmissionId;
        uint256 winningWeightedTotal;
        uint64 createdAt;
        uint64 talliedAt;
    }

    struct Submission {
        uint256 id;
        address applicant;
        bytes32 dossierHash;
        bytes32 identityHash;
        uint32 dossierBytesLen;
        uint32 identityBytesLen;
        string label;
        uint256 revealedCount;
        uint256 weightedScoreSum;
        bool identityUnsealed;
        bytes32 unsealReceiptHash;
        uint64 submittedAt;
    }

    struct Ballot {
        bytes32 commitmentHash;
        bytes32 critiqueEnvelopeHash;
        bool committed;
        bool revealed;
        uint8[3] scores;
        uint256 weightedScore;
    }

    uint256 public roundCount;
    mapping(address => uint256) public nonces;

    mapping(uint256 => Round) private rounds;
    mapping(uint256 => address[]) private roundJurors;
    mapping(uint256 => mapping(address => bool)) public isJuror;
    mapping(uint256 => mapping(uint256 => Submission)) private submissions;
    mapping(uint256 => mapping(uint256 => mapping(address => Ballot))) private ballots;

    error PrecompileUnavailable();
    error NoPqcKey(address account);
    error PossessionNotProven(address account);
    error BadPqcSignature(address signer);
    error InvalidRubricWeights(uint256 sum);
    error InvalidJurorCount(uint256 count);
    error DuplicateJuror(address juror);
    error RoundNotFound(uint256 roundId);
    error SubmissionNotFound(uint256 roundId, uint256 submissionId);
    error WrongPhase(Phase current, Phase expected);
    error PrematureReveal();
    error NotChair(address caller);
    error NotJuror(address account);
    error AlreadyCommitted(address juror);
    error NotCommitted(address juror);
    error AlreadyRevealed(address juror);
    error ScoreOutOfRange(uint8 score);
    error RevealMismatch(bytes32 computed, bytes32 committed);
    error NoSubmissions();
    error NoRevealedBallots();
    error NotTallied();
    error AlreadyUnsealed();
    error EmptyHash();

    event RoundCreated(
        uint256 indexed roundId,
        address indexed chair,
        address indexed auditor,
        string title,
        uint256 jurorCount
    );
    event PhaseAdvanced(uint256 indexed roundId, Phase indexed nextPhase);
    event ProposalSubmitted(
        uint256 indexed roundId,
        uint256 indexed submissionId,
        address indexed applicant,
        bytes32 dossierHash,
        bytes32 identityHash,
        uint32 dossierBytesLen,
        uint32 identityBytesLen
    );
    event BallotCommitted(
        uint256 indexed roundId,
        uint256 indexed submissionId,
        address indexed juror,
        bytes32 commitmentHash,
        bytes32 critiqueEnvelopeHash
    );
    event BallotRevealed(
        uint256 indexed roundId,
        uint256 indexed submissionId,
        address indexed juror,
        uint8[3] scores,
        uint256 weightedScore
    );
    event RoundTallied(
        uint256 indexed roundId,
        uint256 indexed winnerSubmissionId,
        uint256 winningWeightedTotal
    );
    event IdentityUnsealed(
        uint256 indexed roundId,
        uint256 indexed submissionId,
        bytes32 unsealReceiptHash
    );

    constructor(address _pqcVerify, address _pqcKeyStatus) {
        if (_pqcVerify == address(0) || _pqcKeyStatus == address(0)) {
            revert PrecompileUnavailable();
        }
        pqcVerifyPrecompile = _pqcVerify;
        pqcKeyStatusPrecompile = _pqcKeyStatus;
    }

    /// @notice Queries Diana 0x0a02 and requires a registered ML-DSA-87 key with possessionProven == true.
    function requireProvenPqcKey(address account) public view returns (bytes memory pubkey) {
        (bool ok, bytes memory ret) = pqcKeyStatusPrecompile.staticcall(
            abi.encodeWithSelector(IQorePqcKeyStatus.pqcKeyStatus.selector, account)
        );
        if (!ok || ret.length == 0) {
            revert PrecompileUnavailable();
        }
        (bool registered, uint8 algorithmId, bytes memory pk, bool possessionProven) =
            abi.decode(ret, (bool, uint8, bytes, bool));

        if (!registered || algorithmId != ALGORITHM_ML_DSA_87 || pk.length != ML_DSA_87_PK_LEN) {
            revert NoPqcKey(account);
        }
        if (!possessionProven) {
            revert PossessionNotProven(account);
        }
        return pk;
    }

    function _verifyMldsa(address signer, bytes32 digest, bytes calldata signature) internal view {
        bytes memory pubkey = requireProvenPqcKey(signer);
        if (signature.length != ML_DSA_87_SIG_LEN) {
            revert BadPqcSignature(signer);
        }
        (bool ok, bytes memory ret) = pqcVerifyPrecompile.staticcall(
            abi.encodeWithSelector(
                IQorePqcVerify.pqcVerify.selector,
                pubkey,
                signature,
                abi.encodePacked(digest)
            )
        );
        if (!ok || ret.length < 32 || !abi.decode(ret, (bool))) {
            revert BadPqcSignature(signer);
        }
    }

    function digestCreateRound(
        address chair,
        address auditor,
        string memory title,
        string[3] memory rubricAxes,
        uint8[3] memory rubricWeights,
        address[] memory jurors,
        uint256 nonce
    ) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                "docket-v1:createRound",
                block.chainid,
                address(this),
                chair,
                auditor,
                keccak256(bytes(title)),
                keccak256(abi.encode(rubricAxes)),
                rubricWeights,
                keccak256(abi.encode(jurors)),
                nonce
            )
        );
    }

    function digestSubmitProposal(
        uint256 roundId,
        address applicant,
        bytes32 dossierHash,
        bytes32 identityHash,
        uint32 dossierBytesLen,
        uint32 identityBytesLen,
        string memory label,
        uint256 nonce
    ) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                "docket-v1:submitProposal",
                block.chainid,
                address(this),
                roundId,
                applicant,
                dossierHash,
                identityHash,
                dossierBytesLen,
                identityBytesLen,
                keccak256(bytes(label)),
                nonce
            )
        );
    }

    function digestAdvancePhase(
        uint256 roundId,
        address chair,
        Phase nextPhase,
        uint256 nonce
    ) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                "docket-v1:advancePhase",
                block.chainid,
                address(this),
                roundId,
                chair,
                uint8(nextPhase),
                nonce
            )
        );
    }

    function computeBallotCommitment(
        uint256 roundId,
        uint256 submissionId,
        address juror,
        uint8[3] memory scores,
        bytes32 critiqueEnvelopeHash,
        bytes32 salt
    ) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                "docket-v1:ballot",
                block.chainid,
                address(this),
                roundId,
                submissionId,
                juror,
                scores[0],
                scores[1],
                scores[2],
                critiqueEnvelopeHash,
                salt
            )
        );
    }

    function digestCommitBallot(
        uint256 roundId,
        uint256 submissionId,
        address juror,
        bytes32 commitmentHash,
        bytes32 critiqueEnvelopeHash,
        uint256 nonce
    ) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                "docket-v1:commitBallot",
                block.chainid,
                address(this),
                roundId,
                submissionId,
                juror,
                commitmentHash,
                critiqueEnvelopeHash,
                nonce
            )
        );
    }

    function digestRevealBallot(
        uint256 roundId,
        uint256 submissionId,
        address juror,
        uint8[3] memory scores,
        bytes32 salt,
        uint256 nonce
    ) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                "docket-v1:revealBallot",
                block.chainid,
                address(this),
                roundId,
                submissionId,
                juror,
                scores[0],
                scores[1],
                scores[2],
                salt,
                nonce
            )
        );
    }

    function digestFinalizeTally(
        uint256 roundId,
        address chair,
        uint256 nonce
    ) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                "docket-v1:finalizeTally",
                block.chainid,
                address(this),
                roundId,
                chair,
                nonce
            )
        );
    }

    function digestIdentityUnseal(
        uint256 roundId,
        uint256 submissionId,
        address chair,
        bytes32 unsealReceiptHash,
        uint256 nonce
    ) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                "docket-v1:recordIdentityUnseal",
                block.chainid,
                address(this),
                roundId,
                submissionId,
                chair,
                unsealReceiptHash,
                nonce
            )
        );
    }

    function createRound(
        address chair,
        address auditor,
        string calldata title,
        string[3] calldata rubricAxes,
        uint8[3] calldata rubricWeights,
        address[] calldata jurors,
        bytes calldata mldsaSig
    ) external returns (uint256 roundId) {
        uint256 weightSum = uint256(rubricWeights[0]) + uint256(rubricWeights[1]) + uint256(rubricWeights[2]);
        if (weightSum != 100) {
            revert InvalidRubricWeights(weightSum);
        }
        if (jurors.length < MIN_JURORS || jurors.length > MAX_JURORS) {
            revert InvalidJurorCount(jurors.length);
        }

        // Verify auditor and every juror have registered ML-DSA-87 keys with possessionProven
        requireProvenPqcKey(auditor);
        for (uint256 i = 0; i < jurors.length; i++) {
            requireProvenPqcKey(jurors[i]);
        }

        uint256 nonce = nonces[chair];
        bytes32 digest = digestCreateRound(chair, auditor, title, rubricAxes, rubricWeights, jurors, nonce);
        _verifyMldsa(chair, digest, mldsaSig);
        nonces[chair] = nonce + 1;

        roundId = ++roundCount;
        Round storage r = rounds[roundId];
        r.id = roundId;
        r.chair = chair;
        r.auditor = auditor;
        r.title = title;
        r.rubricAxes = rubricAxes;
        r.rubricWeights = rubricWeights;
        r.phase = Phase.SubmissionOpen;
        r.createdAt = uint64(block.timestamp);

        for (uint256 i = 0; i < jurors.length; i++) {
            address j = jurors[i];
            if (isJuror[roundId][j]) {
                revert DuplicateJuror(j);
            }
            isJuror[roundId][j] = true;
            roundJurors[roundId].push(j);
        }

        emit RoundCreated(roundId, chair, auditor, title, jurors.length);
    }

    function submitProposal(
        uint256 roundId,
        address applicant,
        bytes32 dossierHash,
        bytes32 identityHash,
        uint32 dossierBytesLen,
        uint32 identityBytesLen,
        string calldata label,
        bytes calldata mldsaSig
    ) external returns (uint256 submissionId) {
        Round storage r = _getRound(roundId);
        if (r.phase != Phase.SubmissionOpen) {
            revert WrongPhase(r.phase, Phase.SubmissionOpen);
        }
        if (dossierHash == bytes32(0) || identityHash == bytes32(0)) {
            revert EmptyHash();
        }

        uint256 nonce = nonces[applicant];
        bytes32 digest = digestSubmitProposal(
            roundId,
            applicant,
            dossierHash,
            identityHash,
            dossierBytesLen,
            identityBytesLen,
            label,
            nonce
        );
        _verifyMldsa(applicant, digest, mldsaSig);
        nonces[applicant] = nonce + 1;

        submissionId = ++r.submissionCount;
        Submission storage s = submissions[roundId][submissionId];
        s.id = submissionId;
        s.applicant = applicant;
        s.dossierHash = dossierHash;
        s.identityHash = identityHash;
        s.dossierBytesLen = dossierBytesLen;
        s.identityBytesLen = identityBytesLen;
        s.label = label;
        s.submittedAt = uint64(block.timestamp);

        emit ProposalSubmitted(
            roundId,
            submissionId,
            applicant,
            dossierHash,
            identityHash,
            dossierBytesLen,
            identityBytesLen
        );
    }

    function advancePhase(
        uint256 roundId,
        address chair,
        Phase nextPhase,
        bytes calldata mldsaSig
    ) external {
        Round storage r = _getRound(roundId);
        if (chair != r.chair) {
            revert NotChair(chair);
        }
        if (r.phase == Phase.SubmissionOpen) {
            if (nextPhase != Phase.CommitOpen) revert WrongPhase(r.phase, Phase.CommitOpen);
            if (r.submissionCount == 0) revert NoSubmissions();
        } else if (r.phase == Phase.CommitOpen) {
            if (nextPhase != Phase.RevealOpen) revert WrongPhase(r.phase, Phase.RevealOpen);
        } else {
            revert WrongPhase(r.phase, nextPhase);
        }

        uint256 nonce = nonces[chair];
        bytes32 digest = digestAdvancePhase(roundId, chair, nextPhase, nonce);
        _verifyMldsa(chair, digest, mldsaSig);
        nonces[chair] = nonce + 1;

        r.phase = nextPhase;
        emit PhaseAdvanced(roundId, nextPhase);
    }

    function commitBallot(
        uint256 roundId,
        uint256 submissionId,
        address juror,
        bytes32 commitmentHash,
        bytes32 critiqueEnvelopeHash,
        bytes calldata mldsaSig
    ) external {
        Round storage r = _getRound(roundId);
        if (r.phase != Phase.CommitOpen) {
            revert WrongPhase(r.phase, Phase.CommitOpen);
        }
        if (submissionId == 0 || submissionId > r.submissionCount) {
            revert SubmissionNotFound(roundId, submissionId);
        }
        if (!isJuror[roundId][juror]) {
            revert NotJuror(juror);
        }
        if (commitmentHash == bytes32(0) || critiqueEnvelopeHash == bytes32(0)) {
            revert EmptyHash();
        }
        Ballot storage b = ballots[roundId][submissionId][juror];
        if (b.committed) {
            revert AlreadyCommitted(juror);
        }

        uint256 nonce = nonces[juror];
        bytes32 digest = digestCommitBallot(
            roundId,
            submissionId,
            juror,
            commitmentHash,
            critiqueEnvelopeHash,
            nonce
        );
        _verifyMldsa(juror, digest, mldsaSig);
        nonces[juror] = nonce + 1;

        b.commitmentHash = commitmentHash;
        b.critiqueEnvelopeHash = critiqueEnvelopeHash;
        b.committed = true;

        emit BallotCommitted(roundId, submissionId, juror, commitmentHash, critiqueEnvelopeHash);
    }

    function revealBallot(
        uint256 roundId,
        uint256 submissionId,
        address juror,
        uint8[3] calldata scores,
        bytes32 salt,
        bytes calldata mldsaSig
    ) external {
        Round storage r = _getRound(roundId);
        if (r.phase == Phase.CommitOpen || r.phase == Phase.SubmissionOpen) {
            revert PrematureReveal();
        }
        if (r.phase != Phase.RevealOpen) {
            revert WrongPhase(r.phase, Phase.RevealOpen);
        }
        if (submissionId == 0 || submissionId > r.submissionCount) {
            revert SubmissionNotFound(roundId, submissionId);
        }
        if (!isJuror[roundId][juror]) {
            revert NotJuror(juror);
        }
        for (uint256 i = 0; i < 3; i++) {
            if (scores[i] > MAX_AXIS_SCORE) {
                revert ScoreOutOfRange(scores[i]);
            }
        }

        Ballot storage b = ballots[roundId][submissionId][juror];
        if (!b.committed) {
            revert NotCommitted(juror);
        }
        if (b.revealed) {
            revert AlreadyRevealed(juror);
        }

        bytes32 computed = computeBallotCommitment(
            roundId,
            submissionId,
            juror,
            scores,
            b.critiqueEnvelopeHash,
            salt
        );
        if (computed != b.commitmentHash) {
            revert RevealMismatch(computed, b.commitmentHash);
        }

        uint256 nonce = nonces[juror];
        bytes32 digest = digestRevealBallot(roundId, submissionId, juror, scores, salt, nonce);
        _verifyMldsa(juror, digest, mldsaSig);
        nonces[juror] = nonce + 1;

        uint256 weighted =
            uint256(scores[0]) * uint256(r.rubricWeights[0]) +
            uint256(scores[1]) * uint256(r.rubricWeights[1]) +
            uint256(scores[2]) * uint256(r.rubricWeights[2]);

        b.revealed = true;
        b.scores = scores;
        b.weightedScore = weighted;

        Submission storage s = submissions[roundId][submissionId];
        s.revealedCount += 1;
        s.weightedScoreSum += weighted;

        emit BallotRevealed(roundId, submissionId, juror, scores, weighted);
    }

    function finalizeTally(
        uint256 roundId,
        address chair,
        bytes calldata mldsaSig
    ) external returns (uint256 winnerSubmissionId, uint256 winningWeightedTotal) {
        Round storage r = _getRound(roundId);
        if (chair != r.chair) {
            revert NotChair(chair);
        }
        if (r.phase != Phase.RevealOpen) {
            revert WrongPhase(r.phase, Phase.RevealOpen);
        }

        uint256 nonce = nonces[chair];
        bytes32 digest = digestFinalizeTally(roundId, chair, nonce);
        _verifyMldsa(chair, digest, mldsaSig);
        nonces[chair] = nonce + 1;

        uint256 totalReveals = 0;
        uint256 bestSub = 0;
        uint256 bestScore = 0;

        for (uint256 i = 1; i <= r.submissionCount; i++) {
            Submission storage s = submissions[roundId][i];
            totalReveals += s.revealedCount;
            if (s.revealedCount > 0 && (bestSub == 0 || s.weightedScoreSum > bestScore)) {
                bestSub = i;
                bestScore = s.weightedScoreSum;
            }
        }
        if (totalReveals == 0) {
            revert NoRevealedBallots();
        }

        r.phase = Phase.Tallied;
        r.winnerSubmissionId = bestSub;
        r.winningWeightedTotal = bestScore;
        r.talliedAt = uint64(block.timestamp);

        emit RoundTallied(roundId, bestSub, bestScore);
        return (bestSub, bestScore);
    }

    function recordIdentityUnseal(
        uint256 roundId,
        uint256 submissionId,
        address chair,
        bytes32 unsealReceiptHash,
        bytes calldata mldsaSig
    ) external {
        Round storage r = _getRound(roundId);
        if (chair != r.chair) {
            revert NotChair(chair);
        }
        if (r.phase != Phase.Tallied) {
            revert NotTallied();
        }
        if (submissionId == 0 || submissionId > r.submissionCount) {
            revert SubmissionNotFound(roundId, submissionId);
        }
        if (unsealReceiptHash == bytes32(0)) {
            revert EmptyHash();
        }

        Submission storage s = submissions[roundId][submissionId];
        if (s.identityUnsealed) {
            revert AlreadyUnsealed();
        }

        uint256 nonce = nonces[chair];
        bytes32 digest = digestIdentityUnseal(roundId, submissionId, chair, unsealReceiptHash, nonce);
        _verifyMldsa(chair, digest, mldsaSig);
        nonces[chair] = nonce + 1;

        s.identityUnsealed = true;
        s.unsealReceiptHash = unsealReceiptHash;

        emit IdentityUnsealed(roundId, submissionId, unsealReceiptHash);
    }

    function getRound(uint256 roundId) external view returns (Round memory) {
        return _getRound(roundId);
    }

    function getRoundJurors(uint256 roundId) external view returns (address[] memory) {
        _getRound(roundId);
        return roundJurors[roundId];
    }

    function getSubmission(uint256 roundId, uint256 submissionId) external view returns (Submission memory) {
        Round storage r = _getRound(roundId);
        if (submissionId == 0 || submissionId > r.submissionCount) {
            revert SubmissionNotFound(roundId, submissionId);
        }
        return submissions[roundId][submissionId];
    }

    function getBallot(uint256 roundId, uint256 submissionId, address juror) external view returns (Ballot memory) {
        _getRound(roundId);
        return ballots[roundId][submissionId][juror];
    }

    function _getRound(uint256 roundId) internal view returns (Round storage) {
        if (roundId == 0 || roundId > roundCount) {
            revert RoundNotFound(roundId);
        }
        return rounds[roundId];
    }
}
