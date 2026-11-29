# Contratos · Fluuix Treasury Rail

Proyecto Foundry con los contratos que usa la app en Avalanche Fuji.

| Contrato | Fuji | Qué hace |
| --- | --- | --- |
| [`TreasuryVault`](src/TreasuryVault.sol) | [`0xa0BA81F704C74b0607628e91771dA7AC5B4B11EE`](https://testnet.snowtrace.io/address/0xa0BA81F704C74b0607628e91771dA7AC5B4B11EE#code) | Una caja en un ERC-20 con saldos por operativa: depósitos, retiros, transferencias internas, rebalanceo por umbrales y pagos (también en lote) |
| [`MockARGt`](src/MockARGt.sol) | [`0x41bA39113a01B623779C3956F5852Dc9953bfF91`](https://testnet.snowtrace.io/address/0x41bA39113a01B623779C3956F5852Dc9953bfF91#code) | ERC-20 de prueba (mARGt, 18 decimales) con faucet. Solo para testnet: en producción se usa el ARGt de Twin |

La fuente de `src/` es la misma que está verificada en el explorador. Se comparó archivo por archivo, incluidas las dependencias de OpenZeppelin, que coinciden con la versión `5.6.1`. La configuración de compilación también es la del despliegue: solc `0.8.34`, optimizer desactivado y EVM `cancun`. Para comprobar que el bytecode coincide, ver [Comparar con Fuji](#comparar-con-fuji).

> Los contratos se escribieron y desplegaron durante HackaTwin. Este proyecto Foundry (tests, script de deploy y verificación) se agregó después del evento.

## Requisitos

- [Foundry](https://book.getfoundry.sh/getting-started/installation). En Windows, desde Git Bash o WSL:
  ```sh
  curl -L https://foundry.paradigm.xyz | bash
  foundryup
  ```
- Node.js 22 y npm, para las dependencias (OpenZeppelin y forge-std se instalan con npm, sin submódulos de git).

## Compilar y testear

```sh
cd contracts
npm ci
forge build
forge test
```

Los tests están en `test/`:

- `TreasuryVault.t.sol`: tests unitarios y de fuzz de cada función, con roles, eventos y errores.
- `TreasuryVault.invariant.t.sol`: secuencias aleatorias de depósitos, transferencias, pagos, retiros y rebalanceos. Comprueba que la suma de los saldos internos siempre es igual al token que tiene el vault y que lo que entra menos lo que sale es lo que queda.

Los tests `test_LimitacionActual_*` documentan comportamientos de esta versión que conviene cambiar (ver [Limitaciones conocidas](#limitaciones-conocidas)).

## Comparar con Fuji

```sh
forge build
node script/verificar-bytecode.mjs
```

El script lee el código desplegado con `eth_getCode` y lo compara con el que compila este repo. Deja afuera la metadata CBOR del final (depende de la ruta y del texto de la fuente) y los valores `immutable` (la dirección del token, que se escribe al desplegar). Para usar otro RPC, definí `FUJI_RPC_URL`.

## Desplegar en Fuji

1. Importá la cuenta que va a desplegar en un keystore cifrado (no hace falta guardar la clave privada en un `.env`):
   ```sh
   cast wallet import fluuix-deployer --interactive
   ```
   La cuenta necesita AVAX de Fuji para el gas ([faucet de Avalanche](https://build.avax.network/console/primary-network/faucet)).
2. Desplegá. Sin `TOKEN_ADDRESS` se despliega un MockARGt nuevo; con `SEED_DEMO=true` se deja el vault en el estado inicial de la demo de automatización (9,5 en Caja central y 0,5 en Local Palermo):
   ```sh
   SEED_DEMO=true forge script script/Deploy.s.sol --rpc-url fuji --account fluuix-deployer --broadcast
   ```
3. Verificá los contratos en el explorador de Fuji (Routescan acepta cualquier valor como API key):
   ```sh
   forge verify-contract <VAULT> src/TreasuryVault.sol:TreasuryVault \
     --chain-id 43113 \
     --verifier-url "https://api.routescan.io/v2/network/testnet/evm/43113/etherscan" \
     --etherscan-api-key verifyContract \
     --constructor-args $(cast abi-encode "constructor(address,string)" <TOKEN> "Caja central")
   ```
   Para MockARGt, lo mismo con `src/MockARGt.sol:MockARGt` y sin `--constructor-args`.
4. Copiá en `web/.env.local` (o en Vercel) las direcciones y el bloque que imprime el script. El bloque exacto del despliegue está en `broadcast/Deploy.s.sol/43113/run-latest.json`.

La cuenta que despliega recibe `DEFAULT_ADMIN_ROLE` y `TESORERO`. Para dar el rol `TESORERO` a otra wallet:

```sh
cast send <VAULT> "grantRole(bytes32,address)" $(cast keccak "TESORERO") <WALLET> --rpc-url fuji --account fluuix-deployer
```

## Limitaciones conocidas

Esta versión es un prototipo de hackathon. Antes de manejar fondos reales hay que resolver:

- **Un solo rol con todos los permisos.** `TESORERO` puede mover, pagar y retirar hacia cualquier dirección, sin límites. Faltan roles separados, límites por operación y por día, pausa y un multisig como admin.
- **Referencias repetidas.** Dos transferencias pueden llevar el mismo concepto `FLX:`. La conciliación de la app las distingue, pero el contrato debería rechazarlas.
- **Rebalanceo sin registro.** `rebalancear` y `rebalancearTodas` los puede llamar cualquiera, y junto con la reposición después de un pago mueven saldo entre operativas sin registrarlo como préstamo o aporte.
- **Préstamos sin ciclo de vida on-chain.** La tasa y la nota viven en la base de la app; el contrato no registra el vencimiento, las devoluciones ni el interés.
- **Saldos públicos.** Cualquiera puede leer los saldos y los pagos de cada operativa.
- No se pueden desactivar ni renombrar operativas, y los tokens enviados directo al contrato quedan sin asignar.
- No está auditado.
