// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {TreasuryVault} from "../src/TreasuryVault.sol";
import {MockARGt} from "../src/MockARGt.sol";

/// @notice Documenta el comportamiento de TreasuryVault tal como está desplegado en Fuji
///         (0xa0BA81F704C74b0607628e91771dA7AC5B4B11EE).
/// @dev Los tests `test_LimitacionActual_*` fijan comportamientos que la próxima versión tiene que
///      cambiar. Cuando cambie el contrato, esos tests se invierten (deben pasar a revertir).
contract TreasuryVaultTest is Test {
    event OperativaCreada(uint256 indexed id, string nombre, uint256 minimo, uint256 objetivo);
    event UmbralesActualizados(uint256 indexed id, uint256 minimo, uint256 objetivo);
    event Deposito(uint256 indexed operativa, address indexed de, uint256 monto);
    event Retiro(uint256 indexed operativa, address indexed para, uint256 monto);
    event TransferenciaInterna(uint256 indexed desde, uint256 indexed hacia, uint256 monto, string concepto);
    event Rebalanceo(uint256 indexed hacia, uint256 monto, uint256 saldoFinal);
    event Pago(uint256 indexed desde, address indexed para, uint256 monto, string concepto);
    event PagoLote(uint256 indexed desde, uint256 cantidad, uint256 total, string concepto);

    uint256 internal constant CENTRAL = 0;
    uint256 internal constant PALERMO = 1;
    uint256 internal constant BELGRANO = 2;
    uint256 internal constant DEPOSITO_INICIAL = 10_000_000 ether;

    MockARGt internal token;
    TreasuryVault internal vault;
    bytes32 internal rolTesorero;

    address internal admin = makeAddr("admin");
    address internal tesorero = makeAddr("tesorero");
    address internal extrano = makeAddr("extrano");
    address internal proveedor = makeAddr("proveedor");

    /// Caja central con 10.000.000; Palermo (mín. 1M, obj. 3M) y Belgrano (mín. 750k, obj. 2M) en cero.
    function setUp() public {
        vm.startPrank(admin);
        token = new MockARGt();
        vault = new TreasuryVault(IERC20(address(token)), "Caja central");
        rolTesorero = vault.TESORERO();
        vault.grantRole(rolTesorero, tesorero);
        vault.crearOperativa("Local Palermo", 1_000_000 ether, 3_000_000 ether);
        vault.crearOperativa("Local Belgrano", 750_000 ether, 2_000_000 ether);
        token.approve(address(vault), DEPOSITO_INICIAL);
        vault.depositar(CENTRAL, DEPOSITO_INICIAL);
        vm.stopPrank();
    }

    // ------------------------------------------------------------ helpers

    function _saldo(uint256 id) internal view returns (uint256) {
        return vault.verOperativa(id).saldo;
    }

    function _sumaSaldos() internal view returns (uint256 suma) {
        TreasuryVault.Operativa[] memory ops = vault.verOperativas();
        for (uint256 i = 0; i < ops.length; i++) {
            suma += ops[i].saldo;
        }
    }

    function _lote(uint256 n, uint256 monto) internal returns (address[] memory para, uint256[] memory montos) {
        para = new address[](n);
        montos = new uint256[](n);
        for (uint256 i = 0; i < n; i++) {
            para[i] = makeAddr(string.concat("proveedor-", vm.toString(i)));
            montos[i] = monto;
        }
    }

    // ------------------------------------------------------------ despliegue y roles

    function test_Constructor_CreaCajaCentralYRoles() public view {
        assertEq(address(vault.token()), address(token));
        assertEq(vault.cantidadOperativas(), 3);
        TreasuryVault.Operativa memory central = vault.verOperativa(CENTRAL);
        assertEq(central.nombre, "Caja central");
        assertTrue(central.activa);
        assertEq(rolTesorero, keccak256("TESORERO"));
        assertTrue(vault.hasRole(vault.DEFAULT_ADMIN_ROLE(), admin));
        assertTrue(vault.hasRole(rolTesorero, admin));
        assertTrue(vault.hasRole(rolTesorero, tesorero));
    }

    function test_Constructor_RevierteConTokenCero() public {
        vm.expectRevert(TreasuryVault.ParametrosInvalidos.selector);
        new TreasuryVault(IERC20(address(0)), "Caja central");
    }

    function test_SoloTesoreroPuedeOperar() public {
        bytes memory noAutorizado =
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, extrano, rolTesorero);
        (address[] memory para, uint256[] memory montos) = _lote(1, 1 ether);

        vm.startPrank(extrano);
        vm.expectRevert(noAutorizado);
        vault.crearOperativa("Intruso", 0, 0);
        vm.expectRevert(noAutorizado);
        vault.configurarUmbrales(PALERMO, 0, 0);
        vm.expectRevert(noAutorizado);
        vault.retirar(CENTRAL, extrano, 1 ether);
        vm.expectRevert(noAutorizado);
        vault.transferirInterno(CENTRAL, PALERMO, 1 ether, "FLX:intruso");
        vm.expectRevert(noAutorizado);
        vault.pagar(CENTRAL, extrano, 1 ether, "intruso");
        vm.expectRevert(noAutorizado);
        vault.pagarLote(CENTRAL, para, montos, "intruso");
        vm.stopPrank();
    }

    // ------------------------------------------------------------ operativas

    function test_CrearOperativa_AsignaIdsCorrelativos() public {
        vm.expectEmit(true, false, false, true, address(vault));
        emit OperativaCreada(3, "Distribuidora SA", 500_000 ether, 1_000_000 ether);
        vm.prank(tesorero);
        uint256 id = vault.crearOperativa("Distribuidora SA", 500_000 ether, 1_000_000 ether);

        assertEq(id, 3);
        assertEq(vault.cantidadOperativas(), 4);
        assertEq(vault.verOperativa(3).nombre, "Distribuidora SA");
    }

    function test_CrearOperativa_RevierteSiObjetivoMenorAlMinimo() public {
        vm.prank(tesorero);
        vm.expectRevert(TreasuryVault.ParametrosInvalidos.selector);
        vault.crearOperativa("Mal configurada", 2 ether, 1 ether);
    }

    function test_ConfigurarUmbrales() public {
        vm.expectEmit(true, false, false, true, address(vault));
        emit UmbralesActualizados(PALERMO, 2 ether, 5 ether);
        vm.prank(tesorero);
        vault.configurarUmbrales(PALERMO, 2 ether, 5 ether);

        TreasuryVault.Operativa memory palermo = vault.verOperativa(PALERMO);
        assertEq(palermo.minimo, 2 ether);
        assertEq(palermo.objetivo, 5 ether);
    }

    function test_ConfigurarUmbrales_RevierteEnCentralIdInvalidoObjetivoMenor() public {
        vm.startPrank(tesorero);
        vm.expectRevert(TreasuryVault.ParametrosInvalidos.selector);
        vault.configurarUmbrales(CENTRAL, 0, 1 ether);
        vm.expectRevert(abi.encodeWithSelector(TreasuryVault.OperativaInvalida.selector, uint256(99)));
        vault.configurarUmbrales(99, 0, 1 ether);
        vm.expectRevert(TreasuryVault.ParametrosInvalidos.selector);
        vault.configurarUmbrales(PALERMO, 2 ether, 1 ether);
        vm.stopPrank();
    }

    // ------------------------------------------------------------ depósitos y retiros

    function test_Depositar_CualquieraPuedeDepositar() public {
        vm.prank(admin);
        token.mint(extrano, 1_000 ether);

        vm.startPrank(extrano);
        token.approve(address(vault), 1_000 ether);
        vm.expectEmit(true, true, false, true, address(vault));
        emit Deposito(PALERMO, extrano, 1_000 ether);
        vault.depositar(PALERMO, 1_000 ether);
        vm.stopPrank();

        assertEq(_saldo(PALERMO), 1_000 ether);
        assertEq(token.balanceOf(address(vault)), DEPOSITO_INICIAL + 1_000 ether);
    }

    function test_Depositar_RevierteConMontoCeroUOperativaInvalida() public {
        vm.startPrank(admin);
        token.mint(admin, 1 ether);
        token.approve(address(vault), 1 ether);
        vm.expectRevert(TreasuryVault.ParametrosInvalidos.selector);
        vault.depositar(CENTRAL, 0);
        vm.expectRevert(abi.encodeWithSelector(TreasuryVault.OperativaInvalida.selector, uint256(7)));
        vault.depositar(7, 1 ether);
        vm.stopPrank();
    }

    function test_Depositar_RevierteSinAprobacion() public {
        vm.prank(admin);
        token.mint(extrano, 1 ether);

        vm.prank(extrano);
        vm.expectRevert();
        vault.depositar(CENTRAL, 1 ether);
    }

    function test_Retirar() public {
        vm.expectEmit(true, true, false, true, address(vault));
        emit Retiro(CENTRAL, tesorero, 1_000 ether);
        vm.prank(tesorero);
        vault.retirar(CENTRAL, tesorero, 1_000 ether);

        assertEq(token.balanceOf(tesorero), 1_000 ether);
        assertEq(_saldo(CENTRAL), DEPOSITO_INICIAL - 1_000 ether);
    }

    // ------------------------------------------------------------ movimientos internos

    function test_TransferirInterno_MueveSaldoSinSacarFondosDelVault() public {
        string memory referencia = "FLX:7b0d2c9e-0000-4000-8000-000000000001";
        vm.expectEmit(true, true, false, true, address(vault));
        emit TransferenciaInterna(CENTRAL, PALERMO, 500_000 ether, referencia);
        vm.prank(tesorero);
        vault.transferirInterno(CENTRAL, PALERMO, 500_000 ether, referencia);

        assertEq(_saldo(CENTRAL), DEPOSITO_INICIAL - 500_000 ether);
        assertEq(_saldo(PALERMO), 500_000 ether);
        assertEq(vault.totalMovidoInterno(), 500_000 ether);
        assertEq(token.balanceOf(address(vault)), DEPOSITO_INICIAL);
        assertEq(_sumaSaldos(), DEPOSITO_INICIAL);
    }

    function test_TransferirInterno_NoDisparaReposicion() public {
        vm.startPrank(tesorero);
        vault.transferirInterno(CENTRAL, PALERMO, 3_000_000 ether, "FLX:a");
        vault.transferirInterno(PALERMO, BELGRANO, 2_500_000 ether, "FLX:b");
        vm.stopPrank();

        // Palermo queda bajo su mínimo y la central no repone.
        assertEq(_saldo(PALERMO), 500_000 ether);
        assertEq(_saldo(CENTRAL), 7_000_000 ether);
    }

    function test_TransferirInterno_Reverts() public {
        vm.startPrank(tesorero);
        vm.expectRevert(TreasuryVault.ParametrosInvalidos.selector);
        vault.transferirInterno(PALERMO, PALERMO, 1 ether, "FLX:x");
        vm.expectRevert(TreasuryVault.ParametrosInvalidos.selector);
        vault.transferirInterno(CENTRAL, PALERMO, 0, "FLX:x");
        vm.expectRevert(
            abi.encodeWithSelector(TreasuryVault.SaldoInsuficiente.selector, PALERMO, uint256(1 ether), uint256(0))
        );
        vault.transferirInterno(PALERMO, CENTRAL, 1 ether, "FLX:x");
        vm.expectRevert(abi.encodeWithSelector(TreasuryVault.OperativaInvalida.selector, uint256(9)));
        vault.transferirInterno(CENTRAL, 9, 1 ether, "FLX:x");
        vm.stopPrank();
    }

    // ------------------------------------------------------------ rebalanceo

    function test_Rebalancear_ReponeHastaElObjetivo() public {
        vm.expectEmit(true, false, false, true, address(vault));
        emit Rebalanceo(PALERMO, 3_000_000 ether, 3_000_000 ether);
        uint256 movido = vault.rebalancear(PALERMO);

        assertEq(movido, 3_000_000 ether);
        assertEq(_saldo(PALERMO), 3_000_000 ether);
        assertEq(_saldo(CENTRAL), 7_000_000 ether);
        assertEq(vault.totalMovidoInterno(), 3_000_000 ether);
    }

    function test_RebalancearTodas_RespetaElOrdenDeIds() public {
        uint256 total = vault.rebalancearTodas();

        assertEq(total, 5_000_000 ether);
        assertEq(_saldo(CENTRAL), 5_000_000 ether);
        assertEq(_saldo(PALERMO), 3_000_000 ether);
        assertEq(_saldo(BELGRANO), 2_000_000 ether);
        assertEq(_sumaSaldos(), DEPOSITO_INICIAL);
    }

    function test_Rebalancear_ParcialCuandoLaCentralNoAlcanza() public {
        vm.prank(tesorero);
        vault.retirar(CENTRAL, tesorero, 9_000_000 ether); // quedan 1.000.000 en la central

        uint256 total = vault.rebalancearTodas();

        assertEq(total, 1_000_000 ether);
        assertEq(_saldo(PALERMO), 1_000_000 ether);
        assertEq(_saldo(BELGRANO), 0);
        assertEq(_saldo(CENTRAL), 0);
    }

    function test_Rebalancear_NoReponeSiEstaEnElMinimo() public {
        vm.prank(tesorero);
        vault.transferirInterno(CENTRAL, PALERMO, 1_000_000 ether, "FLX:minimo");

        assertEq(vault.rebalancear(PALERMO), 0);
        assertEq(_saldo(PALERMO), 1_000_000 ether);
    }

    function test_Rebalancear_LaCentralNoSeRebalancea() public {
        assertEq(vault.rebalancear(CENTRAL), 0);
        assertEq(_saldo(CENTRAL), DEPOSITO_INICIAL);
    }

    // ------------------------------------------------------------ pagos

    function test_Pagar_TransfiereYReponeLaOperativa() public {
        vault.rebalancear(PALERMO); // Palermo 3M, central 7M

        vm.expectEmit(true, true, false, true, address(vault));
        emit Pago(PALERMO, proveedor, 2_500_000 ether, "Factura A-0001");
        vm.prank(tesorero);
        vault.pagar(PALERMO, proveedor, 2_500_000 ether, "Factura A-0001");

        assertEq(token.balanceOf(proveedor), 2_500_000 ether);
        assertEq(vault.totalPagado(), 2_500_000 ether);
        // Palermo quedó en 500k, bajo el mínimo de 1M: se repone hasta el objetivo de 3M.
        assertEq(_saldo(PALERMO), 3_000_000 ether);
        assertEq(_saldo(CENTRAL), 4_500_000 ether);
        assertEq(_sumaSaldos(), token.balanceOf(address(vault)));
    }

    function test_Pagar_DesdeLaCentralNoRepone() public {
        vm.prank(tesorero);
        vault.pagar(CENTRAL, proveedor, 1 ether, "Factura A-0002");

        assertEq(_saldo(CENTRAL), DEPOSITO_INICIAL - 1 ether);
        assertEq(vault.totalMovidoInterno(), 0);
    }

    function test_Pagar_RevierteADireccionCeroOSinSaldo() public {
        vm.startPrank(tesorero);
        vm.expectRevert(TreasuryVault.ParametrosInvalidos.selector);
        vault.pagar(CENTRAL, address(0), 1 ether, "Factura A-0003");
        vm.expectRevert(
            abi.encodeWithSelector(TreasuryVault.SaldoInsuficiente.selector, PALERMO, uint256(1 ether), uint256(0))
        );
        vault.pagar(PALERMO, proveedor, 1 ether, "Factura A-0003");
        vm.stopPrank();
    }

    function test_PagarLote_PagaATodosSinReponerSiQuedaSobreElMinimo() public {
        vault.rebalancear(PALERMO); // Palermo 3M
        (address[] memory para, uint256[] memory montos) = _lote(3, 600_000 ether);

        vm.expectEmit(true, false, false, true, address(vault));
        emit PagoLote(PALERMO, 3, 1_800_000 ether, "Facturas de noviembre");
        vm.prank(tesorero);
        vault.pagarLote(PALERMO, para, montos, "Facturas de noviembre");

        for (uint256 i = 0; i < para.length; i++) {
            assertEq(token.balanceOf(para[i]), 600_000 ether);
        }
        assertEq(vault.totalPagado(), 1_800_000 ether);
        assertEq(_saldo(PALERMO), 1_200_000 ether);
    }

    function test_PagarLote_ReponeAlFinalDelLote() public {
        vault.rebalancear(PALERMO); // Palermo 3M, central 7M
        (address[] memory para, uint256[] memory montos) = _lote(3, 900_000 ether); // quedan 300k

        vm.prank(tesorero);
        vault.pagarLote(PALERMO, para, montos, "Facturas de noviembre");

        assertEq(_saldo(PALERMO), 3_000_000 ether);
        assertEq(_saldo(CENTRAL), 4_300_000 ether);
    }

    function test_PagarLote_ValidaParametros() public {
        (address[] memory para, uint256[] memory montos) = _lote(2, 1 ether);
        (address[] memory demasiados, uint256[] memory montosDemasiados) = _lote(101, 1 ether);
        uint256[] memory unMonto = new uint256[](1);
        unMonto[0] = 1 ether;

        vm.startPrank(tesorero);
        vm.expectRevert(TreasuryVault.ParametrosInvalidos.selector);
        vault.pagarLote(CENTRAL, new address[](0), new uint256[](0), "vacio");
        vm.expectRevert(TreasuryVault.ParametrosInvalidos.selector);
        vault.pagarLote(CENTRAL, para, unMonto, "longitudes distintas");
        vm.expectRevert(TreasuryVault.ParametrosInvalidos.selector);
        vault.pagarLote(CENTRAL, demasiados, montosDemasiados, "mas de 100");
        // El mismo lote con parámetros correctos sí se paga.
        vault.pagarLote(CENTRAL, para, montos, "valido");
        vm.stopPrank();

        assertEq(vault.totalPagado(), 2 ether);
    }

    function test_PagarLote_DireccionCeroRevierteTodoElLote() public {
        (address[] memory para, uint256[] memory montos) = _lote(3, 1 ether);
        para[2] = address(0);

        vm.prank(tesorero);
        vm.expectRevert(TreasuryVault.ParametrosInvalidos.selector);
        vault.pagarLote(CENTRAL, para, montos, "con error");

        assertEq(token.balanceOf(para[0]), 0);
        assertEq(_saldo(CENTRAL), DEPOSITO_INICIAL);
        assertEq(vault.totalPagado(), 0);
    }

    // ------------------------------------------------------------ limitaciones conocidas (v1)

    /// La v2 tiene que rechazar referencias repetidas para que cada movimiento sea único.
    function test_LimitacionActual_ReferenciaRepetidaNoRevierte() public {
        vm.startPrank(tesorero);
        vault.transferirInterno(CENTRAL, PALERMO, 1 ether, "FLX:misma-referencia");
        vault.transferirInterno(CENTRAL, PALERMO, 1 ether, "FLX:misma-referencia");
        vm.stopPrank();

        assertEq(_saldo(PALERMO), 2 ether);
    }

    /// Cualquiera mueve caja de la central a otra sociedad y no queda registrado como préstamo.
    function test_LimitacionActual_CualquieraRebalanceaSinRegistrarPrestamo() public {
        vm.prank(extrano);
        uint256 movido = vault.rebalancear(PALERMO);

        assertEq(movido, 3_000_000 ether);
        assertEq(_saldo(PALERMO), 3_000_000 ether);
    }

    /// Un solo rol mueve, paga y retira hacia cualquier dirección, sin límites.
    function test_LimitacionActual_TesoreroRetiraTodoACualquierDireccion() public {
        vm.prank(tesorero);
        vault.retirar(CENTRAL, extrano, DEPOSITO_INICIAL);

        assertEq(token.balanceOf(extrano), DEPOSITO_INICIAL);
        assertEq(token.balanceOf(address(vault)), 0);
    }

    /// Los tokens que llegan sin pasar por depositar() no se asignan a ninguna operativa.
    function test_LimitacionActual_TokensEnviadosDirectoQuedanSinAsignar() public {
        vm.prank(admin);
        token.mint(address(vault), 5 ether);

        assertEq(vault.saldoTotal(), DEPOSITO_INICIAL + 5 ether);
        assertEq(_sumaSaldos(), DEPOSITO_INICIAL);
    }

    // ------------------------------------------------------------ fuzz

    function testFuzz_TransferirInternoConservaElTotal(uint256 monto, uint256 haciaSeed) public {
        monto = bound(monto, 1, DEPOSITO_INICIAL);
        uint256 hacia = bound(haciaSeed, PALERMO, BELGRANO);

        vm.prank(tesorero);
        vault.transferirInterno(CENTRAL, hacia, monto, "FLX:fuzz");

        assertEq(_saldo(hacia), monto);
        assertEq(_sumaSaldos(), DEPOSITO_INICIAL);
    }

    function testFuzz_PagarDescuentaExactoDelVault(uint256 monto) public {
        monto = bound(monto, 1, DEPOSITO_INICIAL);

        vm.prank(tesorero);
        vault.pagar(CENTRAL, proveedor, monto, "Factura fuzz");

        assertEq(token.balanceOf(proveedor), monto);
        assertEq(_sumaSaldos(), DEPOSITO_INICIAL - monto);
        assertEq(_sumaSaldos(), token.balanceOf(address(vault)));
    }
}
