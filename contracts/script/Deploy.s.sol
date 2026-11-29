// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {TreasuryVault} from "../src/TreasuryVault.sol";
import {MockARGt} from "../src/MockARGt.sol";

/// @notice Despliega TreasuryVault (y MockARGt si no se indica un token) con las operativas de la demo.
/// @dev Uso en Fuji (ver contracts/README.md):
///        forge script script/Deploy.s.sol --rpc-url fuji --account <cuenta> --broadcast
///      Variables opcionales:
///        TOKEN_ADDRESS  ERC-20 existente con 18 decimales. Si falta, se despliega MockARGt.
///        SEED_DEMO      true para dejar 9,5 tokens en Caja central y 0,5 en Local Palermo,
///                       el estado inicial de la demo de automatización. La cuenta tiene que tener 10 tokens.
contract Deploy is Script {
    function run() external returns (TreasuryVault vault, IERC20 token) {
        address tokenExistente = vm.envOr("TOKEN_ADDRESS", address(0));
        bool sembrarDemo = vm.envOr("SEED_DEMO", false);

        vm.startBroadcast();
        token = tokenExistente == address(0) ? IERC20(address(new MockARGt())) : IERC20(tokenExistente);
        vault = new TreasuryVault(token, "Caja central");
        // Caja central es el ID 0. La app espera Local Palermo en el ID 1.
        vault.crearOperativa("Local Palermo", 0, 0);
        vault.crearOperativa("Local Belgrano", 0, 0);
        vault.crearOperativa("Distribuidora SA", 0, 0);
        if (sembrarDemo) {
            token.approve(address(vault), 10 ether);
            vault.depositar(0, 9.5 ether);
            vault.depositar(1, 0.5 ether);
        }
        vm.stopBroadcast();

        console.log("NEXT_PUBLIC_TOKEN_ADDRESS:", address(token));
        console.log("NEXT_PUBLIC_VAULT_ADDRESS:", address(vault));
        // Bloque de la simulación: es una cota inferior válida. El bloque exacto está en
        // broadcast/Deploy.s.sol/43113/run-latest.json.
        console.log("NEXT_PUBLIC_VAULT_DEPLOY_BLOCK (minimo):", block.number);
    }
}
