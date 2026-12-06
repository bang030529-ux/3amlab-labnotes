/**
 * ABI 인코딩 유틸 — 라이브러리 없이 브라우저와 Node가 같은 코드를 쓴다.
 *
 * 대상 컨트랙트: LabPassNFT (ERC-721)
 *   constructor(string baseTokenURI_, uint64 start_, uint64 end_)
 *   mint() / totalMinted() / remaining() / hasMinted(address) ...
 *
 * 왜 직접 인코딩하는가:
 *   페이지가 ethers 같은 외부 CDN 라이브러리에 의존하지 않게 하고, 지갑에 보내는
 *   calldata를 사람이 읽고 검증할 수 있게 하기 위해서다. 페이지가 보내는 트랜잭션은
 *   정확히 두 가지뿐이다 — 배포(바이트코드 + 생성자 인자)와 mint()(4바이트 셀렉터).
 */

export const SELECTORS = {
  mint: "0x1249c58b",
  totalMinted: "0xa2309ff8",
  totalSupply: "0x18160ddd",
  remaining: "0x55234ec0",
  isMintOpen: "0x19908016",
  hasMinted: "0x38e21cce",
  name: "0x06fdde03",
  symbol: "0x95d89b41",
  tokenURI: "0xc87b56dd",
  contractURI: "0xe8a3d485",
  mintStart: "0x255e4685",
  mintEnd: "0xea2b4ab2",
  maxSupply: "0x32cb6b0c",
  ownerOf: "0x6352211e",
};

/** uint256 워드(64 hex)로 변환 */
export function word(value) {
  let hex;
  if (typeof value === "string" && value.startsWith("0x")) {
    hex = value.slice(2).toLowerCase();
    if (!/^[0-9a-f]*$/.test(hex) || hex.length > 64) throw new Error(`invalid hex: ${value}`);
  } else {
    let n;
    if (typeof value === "bigint") n = value;
    else if (typeof value === "number" && Number.isSafeInteger(value)) n = BigInt(value);
    else throw new Error(`invalid integer: ${value}`);
    if (n < 0n) throw new Error("negative value");
    hex = n.toString(16);
  }
  return hex.padStart(64, "0");
}

/** UTF-8 문자열 → hex (BOM 없이) */
export function utf8Hex(text) {
  const bytes = new TextEncoder().encode(text);
  let hex = "";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return hex;
}

/** bytes → ABI tail (길이 워드 + 32바이트 패딩) */
export function encodeBytesTail(hex) {
  const len = hex.length / 2;
  const padded = hex.padEnd(Math.ceil(len / 32) * 64, "0");
  return word(len) + padded;
}

/**
 * 생성자 인자 인코딩: (string baseTokenURI_, uint64 start_, uint64 end_)
 * 헤드는 3워드 — 문자열 오프셋(0x60), start, end.
 */
export function encodeConstructorArgs(baseTokenURI, startSec, endSec) {
  if (typeof baseTokenURI !== "string" || baseTokenURI.length === 0) throw new Error("baseTokenURI is empty");
  if (!baseTokenURI.endsWith("/")) throw new Error("baseTokenURI must end with '/'");
  const s = BigInt(startSec);
  const e = BigInt(endSec);
  if (s >= e) throw new Error("mintStart must be before mintEnd");
  if (s < 0n || e >= 1n << 64n) throw new Error("timestamp out of uint64 range");
  return word(96) + word(s) + word(e) + encodeBytesTail(utf8Hex(baseTokenURI));
}

/**
 * 배포 트랜잭션의 data: creation bytecode + 인자.
 * @param {string} bytecode 0x로 시작하는 배포 바이트코드
 */
export function encodeDeployData(bytecode, baseTokenURI, startSec, endSec) {
  if (typeof bytecode !== "string" || !/^0x[0-9a-fA-F]+$/.test(bytecode)) throw new Error("invalid bytecode");
  return bytecode + encodeConstructorArgs(baseTokenURI, startSec, endSec);
}

/** mint() 호출 data */
export function encodeMint() {
  return SELECTORS.mint;
}

/** hasMinted(address) 호출 data */
export function encodeHasMinted(address) {
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) throw new Error(`invalid address: ${address}`);
  return SELECTORS.hasMinted + address.slice(2).toLowerCase().padStart(64, "0");
}

/** tokenURI(uint256) 호출 data */
export function encodeTokenURI(tokenId) {
  return SELECTORS.tokenURI + word(BigInt(tokenId));
}

/** hex 반환값 → uint256 문자열 */
export function decodeUint(hex) {
  if (!hex || hex === "0x") return null;
  return BigInt(hex).toString();
}

/** hex 반환값 → bool */
export function decodeBool(hex) {
  if (!hex || hex === "0x") return null;
  return BigInt(hex) !== 0n;
}

/** hex 반환값 → 동적 string (offset + length + bytes) */
export function decodeString(hex) {
  if (!hex || hex === "0x") return null;
  const body = hex.slice(2);
  const offset = Number(BigInt("0x" + body.slice(0, 64))) * 2;
  const len = Number(BigInt("0x" + body.slice(offset, offset + 64))) * 2;
  const data = body.slice(offset + 64, offset + 64 + len);
  const bytes = new Uint8Array(data.length / 2);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(data.slice(i * 2, i * 2 + 2), 16);
  return new TextDecoder().decode(bytes);
}

/** 짧은 주소 표기 */
export function shortAddress(address) {
  if (!address) return "";
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/** wei(10진 문자열/hex) → ETH 표기 */
export function formatEth(wei) {
  const v = BigInt(wei);
  const whole = v / 10n ** 18n;
  const frac = (v % 10n ** 18n).toString().padStart(18, "0").slice(0, 8).replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}
