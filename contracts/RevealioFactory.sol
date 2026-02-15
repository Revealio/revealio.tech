// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/Address.sol";

interface IRevealioFactory {
    function recordPaid(bytes32 secretId) external;
}

contract RevealioForwarder is ReentrancyGuard {
    bytes32 public immutable secretId;
    address public immutable creator;
    address public immutable platformWallet;
    IRevealioFactory public immutable factory;
    uint256 public constant CREATOR_BPS = 9000;   // 90% creator
    uint256 public constant PLATFORM_BPS = 1000;  // 10% platform
    uint256 public constant BPS = 10000;

    constructor(address _creator, address _platformWallet, address _factory, bytes32 _secretId) {
        creator = _creator;
        platformWallet = _platformWallet;
        factory = IRevealioFactory(_factory);
        secretId = _secretId;
    }

    receive() external payable nonReentrant {
        if (msg.value == 0) return;
        uint256 toPlatform = (msg.value * PLATFORM_BPS) / BPS;
        uint256 toCreator = msg.value - toPlatform;
        if (toCreator > 0 && creator != address(0)) {
            Address.sendValue(payable(creator), toCreator);
        }
        if (toPlatform > 0 && platformWallet != address(0)) {
            Address.sendValue(payable(platformWallet), toPlatform);
        }
        factory.recordPaid(secretId);
    }
}

/// @title RevealioFactory — deploys one forwarder per secret; 90% creator / 10% platform
contract RevealioFactory {
    address public immutable platformWallet;
    address public owner;
    mapping(bytes32 => address) public forwarderOf;
    mapping(address => bool) public isForwarder;

    event ForwarderDeployed(bytes32 indexed secretId, address indexed forwarder, address creator);
    event Paid(bytes32 indexed secretId);

    error OnlyForwarder();
    error ForwarderAlreadyExists();

    constructor(address _platformWallet) {
        platformWallet = _platformWallet;
        owner = msg.sender;
    }

    /// @dev Anyone can call; caller pays gas (typically the secret creator).
    function deployForwarder(bytes32 secretId, address creator) external returns (address) {
        if (forwarderOf[secretId] != address(0)) revert ForwarderAlreadyExists();
        RevealioForwarder f = new RevealioForwarder(creator, platformWallet, address(this), secretId);
        address a = address(f);
        forwarderOf[secretId] = a;
        isForwarder[a] = true;
        emit ForwarderDeployed(secretId, a, creator);
        return a;
    }

    function recordPaid(bytes32 secretId) external {
        if (!isForwarder[msg.sender]) revert OnlyForwarder();
        emit Paid(secretId);
    }
}
