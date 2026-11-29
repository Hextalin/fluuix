// Compara el bytecode desplegado en Fuji con el que compila este repo.
// Uso, desde contracts/:  forge build && node script/verificar-bytecode.mjs
//
// Se excluyen dos partes que no dependen de la lógica del contrato:
// - la metadata CBOR del final (incluye el hash de la ruta y del texto de la fuente);
// - los valores `immutable` (la dirección del token), que se escriben al desplegar.
import { readFile } from "node:fs/promises";

const rpc = process.env.FUJI_RPC_URL || "https://api.avax-test.network/ext/bc/C/rpc";
const contratos = [
  { nombre: "TreasuryVault", direccion: "0xa0BA81F704C74b0607628e91771dA7AC5B4B11EE" },
  { nombre: "MockARGt", direccion: "0x41bA39113a01B623779C3956F5852Dc9953bfF91" },
];

async function codigoEnFuji(direccion) {
  const respuesta = await fetch(rpc, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getCode", params: [direccion, "latest"] }),
  });
  const { result, error } = await respuesta.json();
  if (error || !result || result === "0x") throw new Error(`No se pudo leer el código de ${direccion} en Fuji.`);
  return Buffer.from(result.slice(2), "hex");
}

async function artefacto(nombre) {
  const ruta = new URL(`../out/${nombre}.sol/${nombre}.json`, import.meta.url);
  try {
    return JSON.parse(await readFile(ruta, "utf8"));
  } catch {
    throw new Error(`Falta ${ruta.pathname}. Corré "forge build" antes.`);
  }
}

function ponerEnCero(codigo, referencias = {}) {
  const copia = Buffer.from(codigo);
  for (const rangos of Object.values(referencias)) {
    for (const { start, length } of rangos) copia.fill(0, start, start + length);
  }
  return copia;
}

// Los últimos 2 bytes indican el largo de la metadata CBOR que los precede.
function sinMetadata(codigo) {
  const largo = codigo.readUInt16BE(codigo.length - 2);
  return codigo.subarray(0, codigo.length - largo - 2);
}

let fallas = 0;
for (const { nombre, direccion } of contratos) {
  const { deployedBytecode } = await artefacto(nombre);
  const local = Buffer.from(deployedBytecode.object.replace(/^0x/, ""), "hex");
  const desplegado = await codigoEnFuji(direccion);
  const referencias = deployedBytecode.immutableReferences;
  const a = sinMetadata(ponerEnCero(local, referencias));
  const b = sinMetadata(ponerEnCero(desplegado, referencias));
  if (a.equals(b)) {
    console.log(`OK    ${nombre} coincide con ${direccion} (${b.length} bytes, sin metadata ni immutables)`);
  } else {
    fallas++;
    console.log(`FALLA ${nombre} no coincide con ${direccion}: local ${a.length} bytes, Fuji ${b.length} bytes`);
  }
}
process.exitCode = fallas ? 1 : 0;
