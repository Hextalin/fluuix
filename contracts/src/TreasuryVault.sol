// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title TreasuryVault (Fluuix - Treasury Rail)
/// @notice Una sola caja en ARGt para todo el grupo, con subcuentas por operativa
///         (razon social / sucursal). La operativa 0 es la caja central (holding).
///         Los movimientos internos son solo contabilidad dentro del contrato:
///         instantaneos y sin pasar por un banco.
contract TreasuryVault is AccessControl, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant TESORERO = keccak256("TESORERO");
    uint256 public constant CAJA_CENTRAL = 0;
    uint256 public constant MAX_LOTE = 100;

    struct Operativa {
        string nombre;
        uint256 saldo;
        uint256 minimo;    // si el saldo cae debajo de esto, se rebalancea
        uint256 objetivo;  // hasta cuanto se repone desde la caja central
        bool activa;
    }

    IERC20 public immutable token;          // ARGt (o MockARGt en testnet)
    Operativa[] private operativas;
    uint256 public totalMovidoInterno;       // para el contador de "impuesto al cheque evitado"
    uint256 public totalPagado;

    event OperativaCreada(uint256 indexed id, string nombre, uint256 minimo, uint256 objetivo);
    event UmbralesActualizados(uint256 indexed id, uint256 minimo, uint256 objetivo);
    event Deposito(uint256 indexed operativa, address indexed de, uint256 monto);
    event Retiro(uint256 indexed operativa, address indexed para, uint256 monto);
    event TransferenciaInterna(uint256 indexed desde, uint256 indexed hacia, uint256 monto, string concepto);
    event Rebalanceo(uint256 indexed hacia, uint256 monto, uint256 saldoFinal);
    event Pago(uint256 indexed desde, address indexed para, uint256 monto, string concepto);
    event PagoLote(uint256 indexed desde, uint256 cantidad, uint256 total, string concepto);

    error OperativaInvalida(uint256 id);
    error SaldoInsuficiente(uint256 id, uint256 pedido, uint256 disponible);
    error ParametrosInvalidos();

    constructor(IERC20 _token, string memory nombreCajaCentral) {
        if (address(_token) == address(0)) revert ParametrosInvalidos();
        token = _token;
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(TESORERO, msg.sender);
        operativas.push(Operativa(nombreCajaCentral, 0, 0, 0, true));
        emit OperativaCreada(CAJA_CENTRAL, nombreCajaCentral, 0, 0);
    }

    // ------------------------------------------------------------ operativas

    function crearOperativa(string calldata nombre, uint256 minimo, uint256 objetivo)
        external
        onlyRole(TESORERO)
        returns (uint256 id)
    {
        if (objetivo < minimo) revert ParametrosInvalidos();
        id = operativas.length;
        operativas.push(Operativa(nombre, 0, minimo, objetivo, true));
        emit OperativaCreada(id, nombre, minimo, objetivo);
    }

    function configurarUmbrales(uint256 id, uint256 minimo, uint256 objetivo) external onlyRole(TESORERO) {
        _validar(id);
        if (id == CAJA_CENTRAL || objetivo < minimo) revert ParametrosInvalidos();
        operativas[id].minimo = minimo;
        operativas[id].objetivo = objetivo;
        emit UmbralesActualizados(id, minimo, objetivo);
    }

    // ------------------------------------------------------------ entrada / salida

    /// @notice Antes: token.approve(direccionDelVault, monto)
    function depositar(uint256 id, uint256 monto) external nonReentrant {
        _validar(id);
        if (monto == 0) revert ParametrosInvalidos();
        token.safeTransferFrom(msg.sender, address(this), monto);
        operativas[id].saldo += monto;
        emit Deposito(id, msg.sender, monto);
    }

    function retirar(uint256 id, address para, uint256 monto) external onlyRole(TESORERO) nonReentrant {
        _debitar(id, monto);
        token.safeTransfer(para, monto);
        emit Retiro(id, para, monto);
    }

    // ------------------------------------------------------------ movimientos internos

    /// @notice Mueve caja entre operativas del grupo. No sale del contrato: instantaneo y sin banco.
    function transferirInterno(uint256 desde, uint256 hacia, uint256 monto, string calldata concepto)
        external
        onlyRole(TESORERO)
    {
        _validar(hacia);
        if (desde == hacia) revert ParametrosInvalidos();
        _debitar(desde, monto);
        operativas[hacia].saldo += monto;
        totalMovidoInterno += monto;
        emit TransferenciaInterna(desde, hacia, monto, concepto);
    }

    /// @notice Si la operativa esta por debajo del minimo, la repone hasta el objetivo desde la caja central.
    ///         Cualquiera puede llamarla (un bot/keeper): las reglas son fijas.
    function rebalancear(uint256 id) public returns (uint256 movido) {
        _validar(id);
        movido = _rebalancear(id);
    }

    function rebalancearTodas() external returns (uint256 total) {
        for (uint256 i = 1; i < operativas.length; i++) {
            total += _rebalancear(i);
        }
    }

    // ------------------------------------------------------------ pagos

    /// @notice Paga a un tercero (proveedor, empleado). Despues repone la operativa si quedo bajo el minimo.
    function pagar(uint256 desde, address para, uint256 monto, string calldata concepto)
        external
        onlyRole(TESORERO)
        nonReentrant
    {
        if (para == address(0)) revert ParametrosInvalidos();
        _debitar(desde, monto);
        totalPagado += monto;
        token.safeTransfer(para, monto);
        emit Pago(desde, para, monto, concepto);
        if (desde != CAJA_CENTRAL) _rebalancear(desde);
    }

    /// @notice Pago en lote de sueldos o proveedores desde una operativa.
    function pagarLote(uint256 desde, address[] calldata para, uint256[] calldata montos, string calldata concepto)
        external
        onlyRole(TESORERO)
        nonReentrant
    {
        uint256 n = para.length;
        if (n == 0 || n != montos.length || n > MAX_LOTE) revert ParametrosInvalidos();

        uint256 total;
        for (uint256 i = 0; i < n; i++) total += montos[i];
        _debitar(desde, total);
        totalPagado += total;

        for (uint256 i = 0; i < n; i++) {
            if (para[i] == address(0)) revert ParametrosInvalidos();
            token.safeTransfer(para[i], montos[i]);
            emit Pago(desde, para[i], montos[i], concepto);
        }
        emit PagoLote(desde, n, total, concepto);
        if (desde != CAJA_CENTRAL) _rebalancear(desde);
    }

    // ------------------------------------------------------------ lecturas para el dashboard

    function cantidadOperativas() external view returns (uint256) {
        return operativas.length;
    }

    function verOperativa(uint256 id) external view returns (Operativa memory) {
        _validar(id);
        return operativas[id];
    }

    function verOperativas() external view returns (Operativa[] memory) {
        return operativas;
    }

    function saldoTotal() external view returns (uint256) {
        return token.balanceOf(address(this));
    }

    // ------------------------------------------------------------ internas

    function _validar(uint256 id) internal view {
        if (id >= operativas.length || !operativas[id].activa) revert OperativaInvalida(id);
    }

    function _debitar(uint256 id, uint256 monto) internal {
        _validar(id);
        if (monto == 0) revert ParametrosInvalidos();
        uint256 disponible = operativas[id].saldo;
        if (monto > disponible) revert SaldoInsuficiente(id, monto, disponible);
        operativas[id].saldo = disponible - monto;
    }

    function _rebalancear(uint256 id) internal returns (uint256 movido) {
        if (id == CAJA_CENTRAL) return 0;
        Operativa storage op = operativas[id];
        if (!op.activa || op.saldo >= op.minimo) return 0;
        uint256 falta = op.objetivo - op.saldo;
        uint256 central = operativas[CAJA_CENTRAL].saldo;
        movido = falta < central ? falta : central;
        if (movido == 0) return 0;
        operativas[CAJA_CENTRAL].saldo = central - movido;
        op.saldo += movido;
        totalMovidoInterno += movido;
        emit Rebalanceo(id, movido, op.saldo);
    }
}