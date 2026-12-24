// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

/// @title DeepShaft Gear pictures and metadata
/// @notice Separate from GearNFT so that each contract fits in one deployment transaction.
///         It stores nothing and has no owner.
contract GearArt {
    function tokenURI(uint256 tokenId, uint8 kindId, uint8 tierId, uint32 repairs) external pure returns (string memory) {
        string memory tier = ["Bronze", "Silver", "Gold"][tierId];
        string memory kind = ["Pickaxe", "Miner Suit", "Ore Drone"][kindId];
        string memory title = string.concat(tier, " ", kind, " #", Strings.toString(tokenId));
        string memory json = string.concat(
            '{"name":"', title,
            '","description":"Player-owned gear from DeepShaft, a 2D mining game.","image":"data:image/svg+xml;base64,',
            Base64.encode(bytes(_svg(kindId, tierId, title))),
            '","attributes":[{"trait_type":"Kind","value":"', kind,
            '"},{"trait_type":"Tier","value":"', tier,
            '"},{"trait_type":"Repairs","value":', Strings.toString(repairs), "}]}"
        );
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }

    /// @dev Cut-out card style. The shapes are the same as GEAR_ART in game/src/icons.ts.
    function _svg(uint8 kindId, uint8 tierId, string memory title) private pure returns (string memory) {
        string memory art = _art(kindId, ["#c97b3f", "#cfd8df", "#f0bd55"][tierId]);
        return string.concat(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#4a3a33"/>',
            '<path d="M44 52L250 38L470 50L478 250L466 470L262 476L50 464L36 262Z" fill="#93705a" stroke="#fffdf7" stroke-width="14" stroke-linejoin="round"/>',
            '<g transform="translate(106 56) scale(3)"><g stroke="#fffdf7" stroke-width="10" stroke-linejoin="round">', art, "</g>", art,
            '</g><text x="256" y="425" fill="#fffdf7" font-family="Arial Black,sans-serif" font-weight="900" font-size="32" text-anchor="middle">',
            title, "</text></svg>"
        );
    }

    function _art(uint8 kindId, string memory color) private pure returns (string memory) {
        if (kindId == 0) {
            return string.concat(
                '<path d="M24 84L58 38L68 45L34 91Z" fill="#7a4a2b"/><path d="M16 38Q50 4 90 50L80 56Q54 28 24 46Z" fill="', color, '"/>'
            );
        }
        if (kindId == 1) {
            return string.concat(
                '<path d="M20 62Q18 22 50 22Q82 22 80 62Z" fill="', color,
                '"/><path d="M10 58H90V69Q50 80 10 69Z" fill="#4b372c"/><path d="M38 42A12 12 0 1 0 62 42A12 12 0 1 0 38 42Z" fill="#fff3b8"/>'
            );
        }
        return string.concat(
            '<path d="M10 26H44V34H10ZM56 26H90V34H56ZM24 34H30V44H24ZM70 34H76V44H70Z" fill="#4b372c"/><path d="M26 42H74Q82 42 82 50V68Q82 78 72 78H28Q18 78 18 68V50Q18 42 26 42Z" fill="', color,
            '"/><path d="M39 60A11 11 0 1 0 61 60A11 11 0 1 0 39 60Z" fill="#4fc7bd"/>'
        );
    }
}
