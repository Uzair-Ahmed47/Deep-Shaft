// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {GearArt} from "./GearArt.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title DeepShaft Gear: tools, suits and drones that players own
/// @notice Crafting sends 5 ORE to treasury and burns the rest. Upgrades and repairs burn their full price.
///         Players must approve() this contract on the $ORE token first.
contract GearNFT is ERC721, Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;
    address public immutable treasury;
    uint256 public constant CRAFT_FEE = 5 ether;
    enum Kind { Tool, Suit, Drone }
    enum Tier { Bronze, Silver, Gold }

    struct Gear {
        Kind kind;
        Tier tier;
        uint32 repairs;
    }

    ERC20Burnable public immutable ore;
    GearArt public immutable art;
    uint256 public nextTokenId;

    uint256 public craftCost = 50 ether;
    uint256 public silverCost = 250 ether;
    uint256 public goldCost = 1000 ether;
    /// @notice Repair price for Bronze, Silver and Gold gear. Better gear costs more to keep.
    uint256[3] public repairCost = [uint256(15 ether), 30 ether, 60 ether];

    mapping(uint256 tokenId => Gear) private _gear;
    mapping(uint256 tokenId => uint256) public transferVersion;

    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        address from = super._update(to, tokenId, auth);
        transferVersion[tokenId]++;
        return from;
    }

    event Crafted(address indexed player, uint256 indexed tokenId, Kind kind, Tier tier);
    event Upgraded(uint256 indexed tokenId, Tier tier);
    event Repaired(uint256 indexed tokenId, uint32 repairs);
    event CostsChanged(uint256 craft, uint256 silver, uint256 gold, uint256[3] repair);

    error NotGearOwner();
    error AlreadyMaxTier();
    error InvalidTreasury();
    error CraftCostBelowFee();
    event CraftFeePaid(address indexed player, address indexed treasury, uint256 amount);

    constructor(ERC20Burnable oreToken, GearArt gearArt, address treasury_) ERC721("DeepShaft Gear", "GEAR") Ownable(msg.sender) {
        if (treasury_ == address(0) || treasury_ == address(this)) revert InvalidTreasury();
        treasury = treasury_;
        ore = oreToken;
        art = gearArt;
    }

    /// @notice Admin mint for prototypes, giveaways and demos.
    function mintTo(address to, Kind kind, Tier tier) external onlyOwner returns (uint256) {
        return _mintGear(to, kind, tier);
    }

    function craft(Kind kind) external nonReentrant returns (uint256) {
        ore.burnFrom(msg.sender, craftCost - CRAFT_FEE);
        IERC20(address(ore)).safeTransferFrom(msg.sender, treasury, CRAFT_FEE);
        emit CraftFeePaid(msg.sender, treasury, CRAFT_FEE);
        return _mintGear(msg.sender, kind, Tier.Bronze);
    }

    function upgrade(uint256 tokenId) external {
        if (ownerOf(tokenId) != msg.sender) revert NotGearOwner();
        Gear storage g = _gear[tokenId];
        if (g.tier == Tier.Gold) revert AlreadyMaxTier();
        ore.burnFrom(msg.sender, g.tier == Tier.Bronze ? silverCost : goldCost);
        g.tier = Tier(uint8(g.tier) + 1);
        emit Upgraded(tokenId, g.tier);
    }

    function repair(uint256 tokenId) external {
        if (ownerOf(tokenId) != msg.sender) revert NotGearOwner();
        ore.burnFrom(msg.sender, repairCost[uint8(_gear[tokenId].tier)]);
        emit Repaired(tokenId, ++_gear[tokenId].repairs);
    }

    function setCosts(uint256 craft_, uint256 silver, uint256 gold, uint256[3] calldata repair_) external onlyOwner {
        if (craft_ < CRAFT_FEE) revert CraftCostBelowFee();
        (craftCost, silverCost, goldCost, repairCost) = (craft_, silver, gold, repair_);
        emit CostsChanged(craft_, silver, gold, repair_);
    }

    function gearOf(uint256 tokenId) external view returns (Gear memory) {
        _requireOwned(tokenId);
        return _gear[tokenId];
    }

    /// @notice Everything one wallet owns, so the game can read it in one call.
    function ownedGear(address player) external view returns (uint256[] memory ids, Gear[] memory gear) {
        uint256 left = balanceOf(player);
        ids = new uint256[](left);
        gear = new Gear[](left);
        // Gear can't be destroyed, so this always finds all of it.
        for (uint256 id = 0; left > 0; ++id) {
            if (_ownerOf(id) != player) continue;
            --left;
            ids[left] = id;
            gear[left] = _gear[id];
        }
    }

    /// @notice Metadata lives fully on-chain, so upgrades show up without re-uploading any file.
    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        Gear memory g = _gear[tokenId];
        return art.tokenURI(tokenId, uint8(g.kind), uint8(g.tier), g.repairs);
    }

    function _mintGear(address to, Kind kind, Tier tier) private returns (uint256 tokenId) {
        tokenId = nextTokenId++;
        _gear[tokenId] = Gear(kind, tier, 0);
        _safeMint(to, tokenId);
        emit Crafted(to, tokenId, kind, tier);
    }
}
