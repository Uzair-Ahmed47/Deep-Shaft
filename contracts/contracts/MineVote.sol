// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title DeepShaft weekly vote
/// @notice $ORE holders choose how much of a lost bag its finder keeps in NEXT week's mine: 60, 70 or 80%.
///         Votes are locked $ORE, one vote per $ORE. The lock ends when that mine opens, and everyone gets
///         everything back. Locking stops people from voting, moving their $ORE and voting again.
///         There is no owner, so nobody can change a result.
contract MineVote {
    struct Lock {
        uint128 amount;
        uint64 mine; // the mine this $ORE voted on
    }

    uint256 public constant DEFAULT_SHARE = 70;

    /// @dev Must be OreToken. Its transfers revert when they fail.
    IERC20 public immutable ore;

    mapping(address player => Lock) public lockOf;
    mapping(uint256 mine => uint256[3]) private _votes;

    event Voted(address indexed player, uint256 indexed mine, uint256 share, uint256 amount);
    event TakenBack(address indexed player, uint256 amount);

    error BadOption();
    error NothingLocked();
    error StillLocked();
    error VoteStillOpen();

    constructor(IERC20 oreToken) {
        ore = oreToken;
    }

    /// @notice Same number as the mine's seed in the game: weeks since 1970.
    function currentMine() public view returns (uint256) {
        return block.timestamp / 7 days;
    }

    /// @param option 0 = 60%, 1 = 70%, 2 = 80%. Voting again adds to your earlier votes.
    function vote(uint8 option, uint128 amount) external {
        if (option > 2) revert BadOption();
        if (amount == 0) revert NothingLocked();
        uint64 next = uint64(currentMine() + 1);
        Lock storage mine = lockOf[msg.sender];
        if (mine.amount > 0 && mine.mine != next) _release(mine); // hand back last week's lock first

        mine.mine = next;
        mine.amount += amount;
        _votes[next][option] += amount;
        ore.transferFrom(msg.sender, address(this), amount);
        emit Voted(msg.sender, next, _share(option), amount);
    }

    /// @notice Get your $ORE back once voting has ended.
    function withdraw() external {
        Lock storage mine = lockOf[msg.sender];
        if (mine.amount == 0) revert NothingLocked();
        if (mine.mine > currentMine()) revert StillLocked();
        _release(mine);
    }

    /// @notice The finder's share in percent. It is final once a mine opens. A tie or no votes means 70%.
    function finderShare(uint256 mine) public view returns (uint256) {
        if (mine > currentMine()) revert VoteStillOpen();
        uint256[3] storage v = _votes[mine];
        if (v[0] > v[1] && v[0] > v[2]) return _share(0);
        if (v[2] > v[0] && v[2] > v[1]) return _share(2);
        return DEFAULT_SHARE;
    }

    /// @notice Everything the game's Vote screen shows, in one call.
    function overview(address player)
        external
        view
        returns (uint256 mine, uint256[3] memory votes, uint256 shareNow, uint256 locked, bool canTakeBack)
    {
        mine = currentMine() + 1;
        votes = _votes[mine];
        shareNow = finderShare(mine - 1);
        locked = lockOf[player].amount;
        canTakeBack = locked > 0 && lockOf[player].mine < mine;
    }

    function _share(uint256 option) private pure returns (uint256) {
        return 60 + option * 10;
    }

    function _release(Lock storage mine) private {
        uint256 amount = mine.amount;
        mine.amount = 0;
        ore.transfer(msg.sender, amount);
        emit TakenBack(msg.sender, amount);
    }
}
