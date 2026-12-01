// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @notice Local Hardhat test mock mirroring Diana 0x0a01 and 4-tuple 0x0a02 behavior.
/// Production deployments bind the real Diana precompiles directly.
contract MockQorePqcKeyStatus {
    struct Entry {
        bool registered;
        uint8 algorithmId;
        bytes pubkey;
        bool possessionProven;
    }

    mapping(address => Entry) private entries;

    function setKey(
        address account,
        bool registered,
        uint8 algorithmId,
        bytes calldata pubkey,
        bool possessionProven
    ) external {
        entries[account] = Entry(registered, algorithmId, pubkey, possessionProven);
    }

    function pqcKeyStatus(address account)
        external
        view
        returns (
            bool registered,
            uint8 algorithmId,
            bytes memory pubkey,
            bool possessionProven
        )
    {
        Entry storage e = entries[account];
        return (e.registered, e.algorithmId, e.pubkey, e.possessionProven);
    }
}

contract MockQorePqcVerify {
    uint256 public constant ML_DSA_87_PK_LEN = 2592;
    uint256 public constant ML_DSA_87_SIG_LEN = 4627;

    /// @dev Deterministic mock verification: requires exact NIST FIPS 204 byte lengths
    /// and checks that the first 32 bytes of signature equal keccak256(pubkey, message).
    function pqcVerify(
        bytes calldata pubkey,
        bytes calldata signature,
        bytes calldata message
    ) external pure returns (bool valid) {
        if (pubkey.length != ML_DSA_87_PK_LEN || signature.length != ML_DSA_87_SIG_LEN) {
            return false;
        }
        bytes32 expected = keccak256(abi.encodePacked(pubkey, message));
        bytes32 tag;
        assembly {
            tag := calldataload(signature.offset)
        }
        return tag == expected;
    }
}
