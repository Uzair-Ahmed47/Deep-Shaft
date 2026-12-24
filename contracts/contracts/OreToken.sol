// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @title $ORE, the DeepShaft utility token
/// @notice Faucet: claim() pays for a mining run that the game server checked and signed.
///         Sinks: GearNFT burns $ORE for crafting, upgrades and repairs.
contract OreToken is ERC20, ERC20Burnable, Ownable, EIP712 {
    bytes32 private constant CLAIM_TYPEHASH =
        keccak256("Claim(address player,uint256 amount,bytes32 runId,uint256 deadline)");

    /// @notice Address of the game server key that approves runs.
    address public signer;
    /// @notice The most $ORE one wallet can claim per UTC day (limits inflation).
    uint256 public dailyCap;

    mapping(bytes32 runId => bool) public runClaimed;
    mapping(address player => mapping(uint256 day => uint256)) public claimedOnDay;

    event RunClaimed(address indexed player, bytes32 indexed runId, uint256 amount);
    event SignerChanged(address signer);
    event DailyCapChanged(uint256 dailyCap);

    error ClaimExpired();
    error RunAlreadyClaimed();
    error BadSignature();
    error DailyCapReached();
    error ZeroSigner();

    constructor(address initialSigner, uint256 initialDailyCap)
        ERC20("DeepShaft Ore", "ORE")
        Ownable(msg.sender)
        EIP712("DeepShaft", "1")
    {
        if (initialSigner == address(0)) revert ZeroSigner();
        signer = initialSigner;
        dailyCap = initialDailyCap;
    }

    function claim(uint256 amount, bytes32 runId, uint256 deadline, bytes calldata signature) external {
        if (block.timestamp > deadline) revert ClaimExpired();
        if (runClaimed[runId]) revert RunAlreadyClaimed();

        bytes32 digest =
            _hashTypedDataV4(keccak256(abi.encode(CLAIM_TYPEHASH, msg.sender, amount, runId, deadline)));
        if (ECDSA.recover(digest, signature) != signer) revert BadSignature();

        uint256 day = block.timestamp / 1 days;
        if (claimedOnDay[msg.sender][day] + amount > dailyCap) revert DailyCapReached();

        runClaimed[runId] = true;
        claimedOnDay[msg.sender][day] += amount;
        _mint(msg.sender, amount);
        emit RunClaimed(msg.sender, runId, amount);
    }

    function setSigner(address newSigner) external onlyOwner {
        if (newSigner == address(0)) revert ZeroSigner();
        signer = newSigner;
        emit SignerChanged(newSigner);
    }

    function setDailyCap(uint256 newCap) external onlyOwner {
        dailyCap = newCap;
        emit DailyCapChanged(newCap);
    }
}
