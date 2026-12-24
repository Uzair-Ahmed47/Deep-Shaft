// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @notice Fixed-price gear sales in ORE. Direct NFT transfers are not taxed.
contract GearMarketplace is ReentrancyGuard {
    using SafeERC20 for IERC20;
    IERC20 public immutable ore;
    IERC721 public immutable gear;
    address public immutable treasury;
    uint256 public constant FEE_BPS = 250;
    struct Listing { address seller; uint256 price; }
    mapping(uint256 => Listing) public listings;
    mapping(uint256 => uint256) private listedVersion;
    event Listed(uint256 indexed tokenId, address indexed seller, uint256 price);
    event Cancelled(uint256 indexed tokenId);
    event Sold(uint256 indexed tokenId, address indexed seller, address indexed buyer, uint256 price, uint256 fee);
    error InvalidAddress();
    error NotSeller();
    error InvalidPrice();
    error NotApproved();
    error InvalidListing();
    error PriceChanged();

    constructor(IERC20 ore_, IERC721 gear_, address treasury_) {
        if (address(ore_) == address(0) || address(gear_) == address(0) || treasury_ == address(0) || treasury_ == address(this)) revert InvalidAddress();
        ore = ore_; gear = gear_; treasury = treasury_;
    }
    function transferVersion(uint256 tokenId) private view returns (uint256) {
        return IGearVersion(address(gear)).transferVersion(tokenId);
    }
    function list(uint256 tokenId, uint256 price) external nonReentrant {
        if (gear.ownerOf(tokenId) != msg.sender) revert NotSeller();
        if (price == 0) revert InvalidPrice();
        if (gear.getApproved(tokenId) != address(this) && !gear.isApprovedForAll(msg.sender, address(this))) revert NotApproved();
        listings[tokenId] = Listing(msg.sender, price);
        listedVersion[tokenId] = transferVersion(tokenId);
        emit Listed(tokenId, msg.sender, price);
    }
    function cancel(uint256 tokenId) external nonReentrant {
        if (listings[tokenId].seller != msg.sender) revert NotSeller();
        delete listings[tokenId];
        emit Cancelled(tokenId);
    }
    function active(uint256 tokenId) public view returns (bool) {
        Listing memory l = listings[tokenId];
        if (l.seller == address(0)) return false;
        return gear.ownerOf(tokenId) == l.seller && transferVersion(tokenId) == listedVersion[tokenId]
            && (gear.getApproved(tokenId) == address(this) || gear.isApprovedForAll(l.seller, address(this)));
    }
    /// @notice Price and seller are pinned to the offer the buyer reviewed.
    function buy(uint256 tokenId, uint256 expectedPrice, address expectedSeller) external nonReentrant {
        Listing memory l = listings[tokenId];
        if (!active(tokenId) || l.seller == msg.sender) revert InvalidListing();
        if (l.price != expectedPrice || l.seller != expectedSeller) revert PriceChanged();
        delete listings[tokenId];
        uint256 fee = l.price / 10000 * FEE_BPS + (l.price % 10000) * FEE_BPS / 10000;
        ore.safeTransferFrom(msg.sender, treasury, fee);
        ore.safeTransferFrom(msg.sender, l.seller, l.price - fee);
        gear.safeTransferFrom(l.seller, msg.sender, tokenId);
        emit Sold(tokenId, l.seller, msg.sender, l.price, fee);
    }
}

interface IGearVersion { function transferVersion(uint256 tokenId) external view returns (uint256); }
