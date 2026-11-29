// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {TreasuryVault} from "../src/TreasuryVault.sol";
import {MockARGt} from "../src/MockARGt.sol";

/// @notice Ejecuta secuencias aleatorias de operaciones válidas sobre el vault y lleva la cuenta
///         de lo que entra y sale, para comprobar los invariantes.
contract VaultHandler is Test {
    TreasuryVault internal immutable vault;
    MockARGt internal immutable token;
    address internal constant PROVEEDOR = address(0xBEEF);

    uint256 public depositado;
    uint256 public pagado;
    uint256 public retirado;

    constructor(TreasuryVault _vault, MockARGt _token) {
        vault = _vault;
        token = _token;
        _token.approve(address(_vault), type(uint256).max);
    }

    function _id(uint256 seed) internal view returns (uint256) {
        return bound(seed, 0, vault.cantidadOperativas() - 1);
    }

    function depositar(uint256 idSeed, uint256 monto) external {
        uint256 id = _id(idSeed);
        monto = bound(monto, 1, 1_000_000 ether);
        vault.depositar(id, monto);
        depositado += monto;
    }

    function transferir(uint256 desdeSeed, uint256 haciaSeed, uint256 monto) external {
        uint256 desde = _id(desdeSeed);
        uint256 hacia = _id(haciaSeed);
        uint256 saldo = vault.verOperativa(desde).saldo;
        if (desde == hacia || saldo == 0) return;
        vault.transferirInterno(desde, hacia, bound(monto, 1, saldo), "FLX:invariante");
    }

    function pagar(uint256 desdeSeed, uint256 monto) external {
        uint256 desde = _id(desdeSeed);
        uint256 saldo = vault.verOperativa(desde).saldo;
        if (saldo == 0) return;
        monto = bound(monto, 1, saldo);
        vault.pagar(desde, PROVEEDOR, monto, "Factura invariante");
        pagado += monto;
    }

    function retirar(uint256 idSeed, uint256 monto) external {
        uint256 id = _id(idSeed);
        uint256 saldo = vault.verOperativa(id).saldo;
        if (saldo == 0) return;
        monto = bound(monto, 1, saldo);
        vault.retirar(id, PROVEEDOR, monto);
        retirado += monto;
    }

    function rebalancearTodas() external {
        vault.rebalancearTodas();
    }

    function configurarUmbrales(uint256 idSeed, uint256 minimo, uint256 objetivo) external {
        uint256 id = bound(idSeed, 1, vault.cantidadOperativas() - 1);
        minimo = bound(minimo, 0, 5_000_000 ether);
        objetivo = bound(objetivo, minimo, 10_000_000 ether);
        vault.configurarUmbrales(id, minimo, objetivo);
    }
}

contract TreasuryVaultInvariantTest is Test {
    MockARGt internal token;
    TreasuryVault internal vault;
    VaultHandler internal handler;

    function setUp() public {
        token = new MockARGt();
        vault = new TreasuryVault(IERC20(address(token)), "Caja central");
        vault.crearOperativa("Local Palermo", 1_000_000 ether, 3_000_000 ether);
        vault.crearOperativa("Local Belgrano", 750_000 ether, 2_000_000 ether);
        vault.crearOperativa("Distribuidora SA", 500_000 ether, 1_000_000 ether);

        handler = new VaultHandler(vault, token);
        vault.grantRole(vault.TESORERO(), address(handler));
        token.mint(address(handler), 1_000_000_000 ether);
        targetContract(address(handler));
    }

    /// La suma de los saldos internos es exactamente el token que tiene el vault.
    function invariant_SaldosRespaldadosPorElToken() public view {
        TreasuryVault.Operativa[] memory ops = vault.verOperativas();
        uint256 suma;
        for (uint256 i = 0; i < ops.length; i++) {
            suma += ops[i].saldo;
        }
        assertEq(suma, token.balanceOf(address(vault)));
    }

    /// Lo que entra menos lo que sale es lo que queda: los movimientos internos no crean ni destruyen caja.
    function invariant_ConservacionDeFondos() public view {
        assertEq(token.balanceOf(address(vault)), handler.depositado() - handler.pagado() - handler.retirado());
    }

    function invariant_TotalPagadoCoincide() public view {
        assertEq(vault.totalPagado(), handler.pagado());
    }
}
