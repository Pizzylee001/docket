// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @notice Verified interface for QoreChain Diana precompile 0x0000000000000000000000000000000000000a01.
interface IQorePqcVerify {
    function pqcVerify(
        bytes calldata pubkey,
        bytes calldata signature,
        bytes calldata message
    ) external view returns (bool valid);
}

/// @notice Verified 4-tuple interface for QoreChain Diana precompile 0x0000000000000000000000000000000000000a02.
/// Diana returns (registered, algorithmId, pubkey, possessionProven) = 4 outputs.
interface IQorePqcKeyStatus {
    function pqcKeyStatus(address account)
        external
        view
        returns (
            bool registered,
            uint8 algorithmId,
            bytes memory pubkey,
            bool possessionProven
        );
}
