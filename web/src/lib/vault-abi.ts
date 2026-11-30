// Parte de la ABI de TreasuryVault.sol (contracts/src/TreasuryVault.sol) que usa la app: las funciones del flujo
// intercompany y todos los eventos, para el indexador.
import { parseAbi } from "viem";

export const vaultAbi = parseAbi([
  "function token() view returns (address)",
  "function hasRole(bytes32 role, address account) view returns (bool)",
  "function verOperativas() view returns ((string nombre, uint256 saldo, uint256 minimo, uint256 objetivo, bool activa)[])",
  "function transferirInterno(uint256 desde, uint256 hacia, uint256 monto, string concepto)",
  "event OperativaCreada(uint256 indexed id, string nombre, uint256 minimo, uint256 objetivo)",
  "event UmbralesActualizados(uint256 indexed id, uint256 minimo, uint256 objetivo)",
  "event Deposito(uint256 indexed operativa, address indexed de, uint256 monto)",
  "event Retiro(uint256 indexed operativa, address indexed para, uint256 monto)",
  "event TransferenciaInterna(uint256 indexed desde, uint256 indexed hacia, uint256 monto, string concepto)",
  "event Rebalanceo(uint256 indexed hacia, uint256 monto, uint256 saldoFinal)",
  "event Pago(uint256 indexed desde, address indexed para, uint256 monto, string concepto)",
  "event PagoLote(uint256 indexed desde, uint256 cantidad, uint256 total, string concepto)",
  "event RoleGranted(bytes32 indexed role, address indexed account, address indexed sender)",
  "event RoleRevoked(bytes32 indexed role, address indexed account, address indexed sender)",
  "event RoleAdminChanged(bytes32 indexed role, bytes32 indexed previousAdminRole, bytes32 indexed newAdminRole)",
  "error OperativaInvalida(uint256 id)",
  "error SaldoInsuficiente(uint256 id, uint256 pedido, uint256 disponible)",
  "error ParametrosInvalidos()",
  "error AccessControlUnauthorizedAccount(address account, bytes32 neededRole)",
]);
