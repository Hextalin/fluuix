// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/// @title MockARGt: stablecoin de mentira en pesos, SOLO para testnet/demo
/// @notice En produccion se usaria el ARGt real emitido por Twin
contract MockARGt is ERC20, Ownable {
    uint256 public constant MONTO_FAUCET = 100_000 ether;   // 100.000 "pesos" (18 decimales)
    uint256 public constant ESPERA_FAUCET = 1 hours;

    mapping(address => uint256) public ultimoReclamo;

    constructor() ERC20("Peso Argentino de Prueba", "mARGt") Ownable(msg.sender) {
        _mint(msg.sender, 10_000_000 ether);   // 10 millones para el que deploya
    }

    /// @notice Cualquiera puede pedir pesos de juguete cada 1 hora
    function faucet() external {
        require(
            block.timestamp >= ultimoReclamo[msg.sender] + ESPERA_FAUCET,
            "Espera un rato antes de pedir de nuevo"
        );
        ultimoReclamo[msg.sender] = block.timestamp;
        _mint(msg.sender, MONTO_FAUCET);
    }

    /// @notice El dueno puede crear pesos para quien quiera (simula al emisor)
    function mint(address para, uint256 monto) external onlyOwner {
        _mint(para, monto);
    }
}