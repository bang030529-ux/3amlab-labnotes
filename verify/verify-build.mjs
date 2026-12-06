#!/usr/bin/env node
/**
 * 재현 검증 — 이 저장소에 실린 바이트코드가 contracts/standard-json-input.json 에서 나온 것인지 확인한다.
 *
 * 실행: cd verify && npm install && npm start
 *  - standard-json-input.json 을 solc 0.8.39+commit.ce47f2c8.Emscripten.clang 로 재컴파일
 *  - 루트 config.js 의 contract.bytecode 와 바이트 단위 비교
 *  - 생성 바이트코드(생성자 인자 제외) SHA-256 출력
 */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import solc from "solc";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..");
const input = readFileSync(join(repo, "contracts", "standard-json-input.json"), "utf8");
const out = JSON.parse(solc.compile(input));
const errors = (out.errors ?? []).filter((e) => e.severity === "error");
for (const e of errors) console.log(e.formattedMessage.trim());
if (errors.length) {
  console.log("FAIL · 재컴파일 오류");
  process.exit(1);
}
const built = "0x" + out.contracts["contracts/LabPassNFT.sol"].LabPassNFT.evm.bytecode.object;

const win = {};
new Function("window", readFileSync(join(repo, "config.js"), "utf8"))(win);
const shipped = win.APP_CONFIG.contract.bytecode;

const same = built.toLowerCase() === shipped.toLowerCase();
const sha = createHash("sha256").update(Buffer.from(built.slice(2), "hex")).digest("hex");
console.log(`solc ${solc.version()}`);
console.log(`재컴파일 ${(built.length - 2) / 2} bytes`);
console.log(`${same ? "PASS" : "FAIL"} · config.js 바이트코드와 일치`);
console.log(`SHA-256 ${sha}`);
process.exit(same ? 0 : 1);
