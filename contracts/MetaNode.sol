// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract MetaNode is ERC20{
    constructor() ERC20("MateNodeToken", "MNT"){
        _mint(msg.sender, 10 * 10**8 * 10 ** decimals());
    }
}
