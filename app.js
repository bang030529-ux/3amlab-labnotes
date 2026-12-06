/**
 * 3AM LAB — 실험노트 001 발행 페이지
 *
 * 이 파일이 하는 일
 *   1. 지갑(MetaMask) 연결 — 키는 받지 않는다
 *   2. 컨트랙트 배포 트랜잭션 1건 (발행자 모드에서만)
 *   3. mint() 트랜잭션 1건
 *
 * 읽기(발행 수량·기간·내 발행 여부)는 지갑 없이 공개 RPC로 한다.
 * 그래서 지갑을 연결하지 않은 방문자도 컬렉션 상태를 볼 수 있다.
 *
 * 공식 주소는 config.js 의 official[chainId] 에 고정한다.
 * 방문자가 임의 주소로 민팅하지 않도록, URL 파라미터(?c=)는 발행자 모드에서만 인정한다.
 */
import {
  encodeDeployData,
  encodeMint,
  encodeHasMinted,
  decodeUint,
  decodeBool,
  decodeString,
  shortAddress,
  formatEth,
  SELECTORS,
} from "./lib/encoding.js";

const CFG = window.APP_CONFIG;
const STORE_KEY = "3amlab.labnotes.v1";
const OWNER_KEY = "3amlab.labnotes.owner";
const CHAIN_IDS = Object.keys(CFG.chains).map(Number);

const $ = (id) => document.getElementById(id);
const els = {
  netChip: $("netChip"),
  connectBtn: $("connectBtn"),
  heroCta: $("heroCta"),
  refreshBtn: $("refreshBtn"),
  stNetwork: $("stNetwork"),
  stContract: $("stContract"),
  stSupply: $("stSupply"),
  stMine: $("stMine"),
  statusMsg: $("statusMsg"),
  walletDisconnected: $("walletDisconnected"),
  walletConnected: $("walletConnected"),
  accountLabel: $("accountLabel"),
  walletChainNote: $("walletChainNote"),
  copyAccountBtn: $("copyAccountBtn"),
  disconnectBtn: $("disconnectBtn"),
  mmConnectBtn: $("mmConnectBtn"),
  qrToggleBtn: $("qrToggleBtn"),
  qrBox: $("qrBox"),
  qrTarget: $("qrTarget"),
  deepLink: $("deepLink"),
  networkNote: $("networkNote"),
  deployNote: $("deployNote"),
  deployBtn: $("deployBtn"),
  useExistingBtn: $("useExistingBtn"),
  existingRow: $("existingRow"),
  existingInput: $("existingInput"),
  existingSave: $("existingSave"),
  durationSelect: $("durationSelect"),
  deployConfirm: $("deployConfirm"),
  deployChain: $("deployChain"),
  deployGas: $("deployGas"),
  deployStart: $("deployStart"),
  deployEnd: $("deployEnd"),
  deployBaseUri: $("deployBaseUri"),
  deployConfirmBtn: $("deployConfirmBtn"),
  deployCancelBtn: $("deployCancelBtn"),
  ownerTest: $("ownerTest"),
  releaseRow: $("releaseRow"),
  releasePendingBtn: $("releasePendingBtn"),
  releaseNote: $("releaseNote"),
  ownerMintBtn: $("ownerMintBtn"),
  signBox: $("signBox"),
  signChain: $("signChain"),
  signContract: $("signContract"),
  signExplorer: $("signExplorer"),
  introMintBtn: $("introMintBtn"),
  mintBtn: $("mintBtn"),
  mintHint: $("mintHint"),
  windowNote: $("windowNote"),
  txList: $("txList"),
  bytecodeHash: $("bytecodeHash"),
  ctorPreview: $("ctorPreview"),
  compilerLabel: $("compilerLabel"),
  stepWallet: $("step-wallet"),
  stepNetwork: $("step-network"),
  stepDeploy: $("step-deploy"),
  stepMint: $("step-mint"),
};

const S = {
  mode: "visitor",
  account: null,
  walletChain: null,
  targetChain: 84532,
  addresses: {}, // 발행자 모드에서 이 브라우저가 배포·입력한 주소(표시용)
  receipts: {}, // 배포 영수증으로 확인된 주소 — 발행자 시험 민팅은 이 주소로만
  plan: null, // 확인 화면에서 고정한 배포 계획
  pendingDeploy: null, // 전송했지만 아직 확정 전인 배포 {chain, hash}
  stats: null,
  readError: false,
  busy: false,
  txs: [],
};

/* ------------------------------ 시간 ------------------------------ */

const nowSec = () => Math.floor(Date.now() / 1000);

const KST_FMT = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** 초 → "2026.12.07 04:30 KST" */
function fmtKST(sec) {
  const parts = Object.fromEntries(KST_FMT.formatToParts(new Date(sec * 1000)).map((p) => [p.type, p.value]));
  return `${parts.year}.${parts.month}.${parts.day} ${parts.hour}:${parts.minute} KST`;
}

/* ------------------------------ 저장소 ------------------------------ */

function loadStore() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
    S.addresses = raw.addresses || {};
    S.pendingDeploy = raw.pendingDeploy && raw.pendingDeploy.hash ? raw.pendingDeploy : null;
    S.receipts = raw.receipts || {};
    const t = Number(raw.targetChain);
    S.targetChain = CHAIN_IDS.includes(t) ? t : 84532;
    S.chainChosen = raw.chainChosen === true;
  } catch {
    S.addresses = {};
    S.targetChain = 84532;
    S.chainChosen = false;
  }
}

function saveStore() {
  try {
    localStorage.setItem(
      STORE_KEY,
      JSON.stringify({
        addresses: S.addresses,
        targetChain: S.targetChain,
        chainChosen: S.chainChosen === true,
        pendingDeploy: S.pendingDeploy,
        receipts: S.receipts,
      })
    );
  } catch {
    /* 저장이 막힌 브라우저에서도 페이지는 동작해야 한다 */
  }
}

/* ------------------------------ 주소 ------------------------------ */

/** 공개 민팅 대상. 발행자 모드에서도 이 값만 쓴다(임의 컨트랙트로 유도되지 않게). */
const officialAddress = (chain = S.targetChain) => CFG.official?.[chain] || null;

/** 발행자 모드에서 이 브라우저가 배포했거나 입력한 주소. 표시·시험 민팅 전용. */
const ownerAddress = (chain = S.targetChain) => S.addresses[chain] || null;

/** 상태 표시용 주소(공식 우선, 없으면 발행자 자신의 주소) */
function displayAddress(chain = S.targetChain) {
  return officialAddress(chain) || (S.mode === "owner" ? ownerAddress(chain) : null);
}

/* ------------------------------ 지갑 ------------------------------ */

function getEth() {
  const eth = window.ethereum;
  if (!eth) return null;
  const list = eth.providers;
  if (Array.isArray(list) && list.length) {
    const mm = list.find((p) => p.isMetaMask);
    if (mm) return mm;
  }
  return eth;
}

const hasProvider = () => Boolean(getEth());

async function walletRpc(method, params = []) {
  const eth = getEth();
  if (!eth) throw new Error("NO_PROVIDER");
  return eth.request({ method, params });
}

async function connect() {
  if (!hasProvider()) {
    openQr();
    setMsg("이 브라우저에는 지갑이 없습니다. MetaMask 앱에서 이 페이지를 열거나 QR을 찍어 주세요.", "warn");
    return;
  }
  try {
    setBusy(true);
    const accounts = await walletRpc("eth_requestAccounts");
    S.account = accounts && accounts[0] ? accounts[0] : null;
    S.walletChain = parseInt(await walletRpc("eth_chainId"), 16);
    if (!S.chainChosen && CHAIN_IDS.includes(S.walletChain)) {
      S.targetChain = S.walletChain;
      S.chainChosen = true;
      saveStore();
    }
    await loadStats();
    setMsg("지갑이 연결됐습니다.");
  } catch (err) {
    handleError(err, "지갑 연결");
  } finally {
    setBusy(false);
    render();
  }
}

function disconnect() {
  S.account = null;
  S.walletChain = null;
  if (S.stats) delete S.stats.mine;
  render();
  setMsg("연결을 해제했습니다. 지갑 앱의 연결 권한은 앱에서 직접 해제할 수 있습니다.");
}

/* ------------------------------ 읽기 (공개 RPC) ------------------------------ */

async function rpcRead(chain, method, params = []) {
  const url = CFG.chains[chain].rpcUrls[0];
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(json.error.message || "RPC error");
  return json.result;
}

const call = (chain, to, data) => rpcRead(chain, "eth_call", [{ to, data }, "latest"]);

async function loadStats() {
  const chain = S.targetChain;
  const address = displayAddress(chain);
  S.stats = null;
  S.readError = false;
  if (!address) {
    render();
    return;
  }
  try {
    const [mintedHex, maxHex, openHex, startHex, endHex] = await Promise.all([
      call(chain, address, SELECTORS.totalMinted),
      call(chain, address, SELECTORS.maxSupply),
      call(chain, address, SELECTORS.isMintOpen),
      call(chain, address, SELECTORS.mintStart),
      call(chain, address, SELECTORS.mintEnd),
    ]);
    const minted = decodeUint(mintedHex);
    const max = decodeUint(maxHex);
    if (minted === null || max === null) throw new Error("빈 응답");
    S.stats = {
      minted: Number(minted),
      max: Number(max),
      remaining: Math.max(0, Number(max) - Number(minted)),
      open: decodeBool(openHex),
      start: Number(decodeUint(startHex) ?? 0),
      end: Number(decodeUint(endHex) ?? 0),
    };
    if (S.account) {
      const mineHex = await call(chain, address, encodeHasMinted(S.account)).catch(() => "0x");
      S.stats.mine = decodeBool(mineHex);
    }
  } catch (err) {
    console.error(err);
    S.readError = true;
  }
  render();
}

/** 주소가 정말 이 컬렉션인지 확인한다(이름·심볼 일치). */
async function verifyContract(chain, address) {
  try {
    const [nameHex, symbolHex] = await Promise.all([
      call(chain, address, SELECTORS.name),
      call(chain, address, SELECTORS.symbol),
    ]);
    return decodeString(nameHex) === CFG.contract.name && decodeString(symbolHex) === CFG.contract.symbol;
  } catch {
    return false;
  }
}

/* ------------------------------ 네트워크 ------------------------------ */

async function switchTo(chain) {
  S.targetChain = chain;
  S.chainChosen = true;
  S.plan = null;
  setMsg("");
  els.deployConfirm.hidden = true;
  saveStore();
  render();
  if (!S.account) {
    await loadStats();
    return;
  }
  if (!(await ensureChain(chain))) {
    await loadStats();
    return;
  }
  await loadStats();
}

/** 지갑의 실제 활성 체인을 매번 다시 읽는다(캐시된 값을 신뢰하지 않는다). */
async function readWalletChain() {
  const hex = await walletRpc("eth_chainId");
  S.walletChain = parseInt(hex, 16);
  render();
  return S.walletChain;
}

async function ensureChain(chain) {
  if (!S.account) return false;
  if ((await readWalletChain().catch(() => null)) === chain) return true;
  const hex = "0x" + chain.toString(16);
  try {
    await walletRpc("wallet_switchEthereumChain", [{ chainId: hex }]);
  } catch (err) {
    if (err && err.code === 4001) {
      setMsg("네트워크 전환을 취소했습니다. 지갑에서 직접 " + CFG.chains[chain].name + "로 바꿔도 됩니다.", "warn");
      return false;
    }
    const unknown =
      err && (err.code === 4902 || (err.data && err.data.originalError && err.data.originalError.code === 4902));
    if (!unknown) {
      handleError(err, "네트워크 전환");
      return false;
    }
    // 체인이 지갑에 없으면 추가 → 추가만으로 활성 체인이 바뀌지는 않으므로 다시 전환한다
    try {
      const c = CFG.chains[chain];
      await walletRpc("wallet_addEthereumChain", [
        {
          chainId: hex,
          chainName: c.name,
          nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
          rpcUrls: c.rpcUrls,
          blockExplorerUrls: [c.explorer],
        },
      ]);
      await walletRpc("wallet_switchEthereumChain", [{ chainId: hex }]);
    } catch (e2) {
      handleError(e2, "네트워크 추가");
      return false;
    }
  }
  const after = await readWalletChain().catch(() => null);
  if (after !== chain) {
    setMsg(`지갑 네트워크를 ${CFG.chains[chain].name}로 바꾸지 못했습니다. 지갑 앱에서 직접 바꿔 주세요.`, "warn");
    return false;
  }
  return true;
}

/* ------------------------------ 배포 (발행자) ------------------------------ */

function buildPlan() {
  const days = Number(els.durationSelect.value);
  const start = nowSec();
  const end = start + days * 86400;
  return {
    chain: S.targetChain,
    account: S.account,
    days,
    start,
    end,
    baseURI: CFG.metadataBaseUri,
    data: encodeDeployData(CFG.contract.bytecode, CFG.metadataBaseUri, start, end),
  };
}

async function prepareDeploy() {
  if (S.mode !== "owner") return;
  if (!(await requireWallet())) return;
  // 가스 추정과 서명이 같은 체인에서 일어나도록 먼저 지갑 네트워크를 맞춘다
  if (!(await ensureChain(S.targetChain))) return;
  if (ownerAddress()) {
    els.existingRow.hidden = false;
    els.existingInput.focus();
    setMsg("이 네트워크에는 이미 컨트랙트가 있습니다. 주소를 바꾸려면 아래 입력창을 쓰세요.", "warn");
    return;
  }
  try {
    setBusy(true);
    const plan = buildPlan();
    const [gasHex, priceHex] = await Promise.all([
      walletRpc("eth_estimateGas", [{ from: plan.account, data: plan.data }]),
      walletRpc("eth_gasPrice"),
    ]);
    plan.gas = BigInt(gasHex);
    plan.price = BigInt(priceHex);
    S.plan = plan;
    els.deployChain.textContent = `${CFG.chains[plan.chain].name} (chainId ${plan.chain})`;
    els.deployGas.textContent = `${plan.gas} gas · 예상 L2 실행분 약 ${formatEth(plan.gas * plan.price)} ETH (L1 데이터 비용 별도, 최종 금액은 지갑 확인 화면 기준)`;
    els.deployStart.textContent = fmtKST(plan.start);
    els.deployEnd.textContent = fmtKST(plan.end);
    els.deployBaseUri.textContent = plan.baseURI;
    els.deployConfirm.hidden = false;
    els.deployConfirm.scrollIntoView({ block: "nearest" });
  } catch (err) {
    handleError(err, "배포 준비");
  } finally {
    setBusy(false);
    render();
  }
}

async function runDeploy() {
  const plan = S.plan;
  if (!plan) return;
  // 확인 화면에 보여 준 값과 실제 전송이 달라지지 않게 고정값을 검사한다
  if (plan.chain !== S.targetChain || plan.account !== S.account) {
    S.plan = null;
    els.deployConfirm.hidden = true;
    setMsg("네트워크나 지갑이 바뀌었습니다. '배포 준비'를 다시 눌러 주세요.", "warn");
    return;
  }
  if (!(await requireWallet()) || !(await ensureChain(plan.chain))) return;
  try {
    setBusy(true);
    if (!(await confirmStillValid(plan))) return;
    if (S.plan !== plan) {
      setMsg("배포 계획이 취소되어 전송을 중단했습니다. 필요하면 '배포 준비'를 다시 눌러 주세요.", "warn");
      return;
    }
    const hash = await walletRpc("eth_sendTransaction", [{ from: plan.account, data: plan.data }]);
    S.pendingDeploy = { chain: plan.chain, hash, sentAt: Date.now() };
    saveStore();
    els.deployConfirm.hidden = true;
    S.plan = null;
    addTx({ kind: "deploy", hash, chain: plan.chain, status: "pending" });
    setMsg("배포 트랜잭션을 보냈습니다. 확정을 기다리는 중…");
    const receipt = await waitReceipt(plan.chain, hash);
    if (!receipt) {
      addTx({ hash, status: "waiting" });
      setMsg(
        "아직 확정되지 않았습니다. 트랜잭션이 살아 있으므로 다시 배포하지 마세요. '새로고침'을 누르면 확정을 이어서 확인합니다.",
        "warn"
      );
    } else if (receipt.status === "0x1" && receipt.contractAddress) {
      S.addresses[plan.chain] = receipt.contractAddress;
      S.receipts[plan.chain] = receipt.contractAddress;
      S.pendingDeploy = null;
      saveStore();
      addTx({ hash, status: "ok", address: receipt.contractAddress });
      setMsg(`배포 완료 — ${receipt.contractAddress}`, "ok");
      await loadStats();
    } else {
      addTx({ hash, status: "err" });
      setMsg("배포가 확정되지 않았습니다(status≠1). Basescan에서 트랜잭션을 확인해 주세요.", "err");
    }
  } catch (err) {
    handleError(err, "배포");
  } finally {
    setBusy(false);
    render();
  }
}

/* ------------------------------ 민팅 ------------------------------ */

async function runMint() {
  const chain = S.targetChain;
  const address = officialAddress(chain);
  if (!address) {
    setMsg("이 네트워크에는 아직 공식 컨트랙트가 등록되지 않았습니다. 발행 준비 중입니다.", "warn");
    return;
  }
  if (!(await requireWallet()) || !(await ensureChain(chain))) return;
  try {
    setBusy(true);
    const plan = { chain, account: S.account };
    if (!(await confirmStillValid(plan))) return;
    const hash = await walletRpc("eth_sendTransaction", [{ from: S.account, to: address, data: encodeMint() }]);
    addTx({ kind: "mint", hash, chain, status: "pending" });
    setMsg("민팅 트랜잭션을 보냈습니다. 확정을 기다리는 중…");
    const receipt = await waitReceipt(chain, hash);
    if (!receipt) {
      addTx({ hash, status: "waiting" });
      setMsg("아직 확정되지 않았습니다. Basescan에서 상태를 확인해 주세요.", "warn");
    } else if (receipt.status === "0x1") {
      addTx({ hash, status: "ok" });
      setMsg("카드 1장을 받았습니다.", "ok");
    } else {
      addTx({ hash, status: "err" });
      setMsg("민팅이 확정되지 않았습니다. 이미 받았거나 발행 기간이 끝났을 수 있습니다.", "err");
    }
    await loadStats();
  } catch (err) {
    handleError(err, "민팅");
  } finally {
    setBusy(false);
    render();
  }
}

async function waitReceipt(chain, hash, timeoutMs = 120000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const receipt = await rpcRead(chain, "eth_getTransactionReceipt", [hash]).catch(() => null);
    if (receipt) return receipt;
    await new Promise((r) => setTimeout(r, 2500));
  }
  return null;
}

/** 이전에 보낸 배포 트랜잭션의 결과를 이어서 확인한다. (중복 배포 방지) */
async function resumePendingDeploy() {
  const p = S.pendingDeploy;
  if (!p) return false;
  const receipt = await rpcRead(p.chain, "eth_getTransactionReceipt", [p.hash]).catch(() => null);
  if (!receipt) {
    setMsg(
      "보낸 배포 트랜잭션의 결과를 아직 찾지 못했습니다. 다시 배포하지 말고 Basescan에서 상태를 확인해 주세요. (잠금은 직접 해제할 수 있습니다.)",
      "warn"
    );
    render();
    return true;
  }
  if (receipt.status === "0x1" && receipt.contractAddress) {
    S.addresses[p.chain] = receipt.contractAddress;
    S.receipts[p.chain] = receipt.contractAddress;
    addTx({ kind: "deploy", hash: p.hash, chain: p.chain, status: "ok", address: receipt.contractAddress });
    setMsg(`배포 확정 — ${receipt.contractAddress}`, "ok");
  } else {
    addTx({ kind: "deploy", hash: p.hash, chain: p.chain, status: "err" });
    setMsg("이전 배포 트랜잭션이 실패했습니다(status≠1). Basescan에서 확인해 주세요.", "err");
  }
  S.pendingDeploy = null;
  saveStore();
  await loadStats();
  return true;
}

/** 발행자 시험 민팅 — 이 브라우저가 배포한 주소로만 보낸다(공개 민팅 대상과 별개). */
async function runOwnerMint() {
  const chain = S.targetChain;
  const address = S.receipts[chain];
  if (!address) {
    setMsg("시험 민팅은 이 브라우저에서 배포해 영수증으로 확인된 컨트랙트에서만 됩니다.", "warn");
    return;
  }
  if (!(await requireWallet()) || !(await ensureChain(chain))) return;
  try {
    setBusy(true);
    if (!(await confirmStillValid({ chain, account: S.account }))) return;
    const hash = await walletRpc("eth_sendTransaction", [{ from: S.account, to: address, data: encodeMint() }]);
    addTx({ kind: "mint", hash, chain, status: "pending" });
    setMsg("시험 민팅을 보냈습니다. 확정을 기다리는 중…");
    const receipt = await waitReceipt(chain, hash);
    if (!receipt) {
      addTx({ hash, status: "waiting" });
      setMsg("아직 확정되지 않았습니다. Basescan에서 상태를 확인해 주세요.", "warn");
    } else if (receipt.status === "0x1") {
      addTx({ hash, status: "ok" });
      setMsg(`시험 민팅 완료 — ${address}`, "ok");
    } else {
      addTx({ hash, status: "err" });
      setMsg("시험 민팅이 확정되지 않았습니다.", "err");
    }
    await loadStats();
  } catch (err) {
    handleError(err, "시험 민팅");
  } finally {
    setBusy(false);
    render();
  }
}

/* ------------------------------ 공통 ------------------------------ */

/** 전송 직전 가드: 확인 화면의 계획과 지갑의 실제 상태가 같은지 다시 읽어 확인한다. */
async function confirmStillValid(plan) {
  const chainNow = await readWalletChain().catch(() => null);
  if (chainNow !== plan.chain) {
    setMsg("지갑 네트워크가 바뀌어 전송을 중단했습니다. '배포 준비'부터 다시 해 주세요.", "warn");
    S.plan = null;
    els.deployConfirm.hidden = true;
    return false;
  }
  const accounts = await walletRpc("eth_accounts").catch(() => []);
  const current = (accounts && accounts[0]) || "";
  if (current.toLowerCase() !== plan.account.toLowerCase()) {
    setMsg("지갑 계정이 바뀌어 전송을 중단했습니다. 다시 확인해 주세요.", "warn");
    S.plan = null;
    els.deployConfirm.hidden = true;
    return false;
  }
  return true;
}

async function requireWallet() {
  if (!hasProvider()) {
    openQr();
    setMsg("먼저 지갑을 연결해 주세요.", "warn");
    return false;
  }
  if (!S.account) {
    await connect();
    if (!S.account) return false;
  }
  return true;
}

function handleError(err, label) {
  console.error(err);
  const code = err && err.code;
  if (code === 4001) {
    setMsg(`${label} 서명을 취소했습니다.`, "");
    return;
  }
  if (err && err.message === "NO_PROVIDER") {
    openQr();
    setMsg("지갑을 찾지 못했습니다. MetaMask 앱에서 이 페이지를 열거나 QR을 찍어 주세요.", "warn");
    return;
  }
  const msg = (err && (err.data?.message || err.message)) || "알 수 없는 오류";
  if (/insufficient funds/i.test(msg)) {
    const native =
      S.targetChain === 84532
        ? "Base Sepolia 테스트 ETH(무료 파우셋)가 필요합니다."
        : "Base 네트워크의 ETH(가스비용)가 필요합니다.";
    setMsg(`가스비로 쓸 ETH가 부족합니다. ${native}`, "err");
    return;
  }
  if (/already minted|AlreadyMinted/i.test(msg)) {
    setMsg("이 지갑은 이미 1장을 받았습니다. 지갑당 1장입니다.", "warn");
    return;
  }
  if (/MintNotOpen|not open/i.test(msg)) {
    const s = S.stats;
    setMsg(
      s && s.start && s.end ? `지금은 발행 기간이 아닙니다(${fmtKST(s.start)} ~ ${fmtKST(s.end)}).` : "지금은 발행 기간이 아닙니다.",
      "warn"
    );
    return;
  }
  setMsg(`${label} 중 오류: ${msg}`, "err");
}

function setMsg(text, kind = "") {
  els.statusMsg.textContent = text;
  els.statusMsg.className = "status-msg" + (kind ? " " + kind : "");
}

function setBusy(b) {
  S.busy = b;
  [els.deployBtn, els.deployConfirmBtn, els.mintBtn, els.introMintBtn, els.connectBtn, els.mmConnectBtn].forEach((el) => {
    if (el) el.disabled = b;
  });
}

/* ------------------------------ 렌더 ------------------------------ */

function mintState() {
  const address = officialAddress();
  if (!address) return { key: "no-contract", text: "발행 준비 중", hint: "이 네트워크에는 아직 공식 컨트랙트가 등록되지 않았습니다." };
  if (S.readError) {
    return { key: "read-error", text: "상태 확인 실패", hint: "컨트랙트 상태를 읽지 못했습니다. '새로고침'을 눌러 주세요." };
  }
  if (!S.stats) return { key: "loading", text: "확인 중", hint: "" };
  if (S.account && S.stats.mine) {
    return { key: "minted", text: "이미 받음", hint: "이 지갑은 이미 카드 1장을 받았습니다. 지갑당 1장입니다." };
  }
  if (S.stats.remaining === 0) {
    return { key: "sold-out", text: "매진", hint: `${S.stats.max}장이 모두 발행됐습니다.` };
  }
  if (S.stats.open === false) {
    return {
      key: "closed",
      text: "발행 기간 아님",
      hint: S.stats.start && S.stats.end ? `발행 기간은 ${fmtKST(S.stats.start)} ~ ${fmtKST(S.stats.end)}입니다.` : "지금은 발행 기간이 아닙니다.",
    };
  }
  if (!S.account) return { key: "need-wallet", text: "지갑 연결 필요", hint: "지갑을 연결하면 1장 받을 수 있습니다." };
  return { key: "ready", text: "받을 수 있음", hint: "" };
}

function render() {
  const chain = CFG.chains[S.targetChain];
  const official = officialAddress();
  const owner = ownerAddress();
  const display = displayAddress();
  const mint = mintState();

  document.body.dataset.mode = S.mode;

  // 단계 번호: 발행자 모드는 4단계, 방문자는 배포 단계를 빼고 3단계
  const numbers = S.mode === "owner" ? [1, 2, 3, 4] : [1, 2, 3];
  const heads = [els.stepWallet, els.stepNetwork, els.stepMint];
  if (S.mode === "owner") heads.splice(2, 0, els.stepDeploy);
  heads.forEach((el, i) => {
    const n = el.querySelector("[data-step-no]");
    if (n) n.textContent = String(numbers[i]);
  });

  // 상단
  els.netChip.textContent = chain ? chain.short : "네트워크 확인 중";
  const chainOk = S.account ? S.walletChain === S.targetChain : true;
  els.netChip.className = "chip" + (S.account ? (chainOk ? " ok" : " warn") : "");
  els.connectBtn.textContent = S.account ? shortAddress(S.account) : "지갑 연결";
  els.connectBtn.setAttribute("aria-label", S.account ? `연결된 지갑 ${S.account}` : "지갑 연결");

  // 지갑 패널
  els.walletDisconnected.hidden = Boolean(S.account);
  els.walletConnected.hidden = !S.account;
  if (S.account) {
    els.accountLabel.textContent = S.account;
    els.walletChainNote.textContent = chainOk
      ? `지갑 네트워크: ${CFG.chains[S.walletChain]?.name ?? S.walletChain}`
      : `지갑은 ${CFG.chains[S.walletChain]?.name ?? S.walletChain}에 연결돼 있습니다. 아래 네트워크 버튼에서 ${chain.name}를 고르면 지갑 전환을 요청합니다.`;
  }

  // 네트워크
  document.querySelectorAll(".seg").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(Number(btn.dataset.chain) === S.targetChain));
  });
  els.networkNote.textContent =
    S.targetChain === 84532
      ? "테스트넷에서는 가스비도 무료 테스트 ETH로 냅니다. 주소·수량은 연습용이고 실제 가치는 없습니다."
      : S.targetChain === 8453
        ? "메인넷에서는 배포·민팅에 실제 ETH 가스비가 듭니다. 금액은 지갑 확인 화면에 표시됩니다."
        : "";

  // 상태
  els.stNetwork.textContent = chain ? chain.name : "—";
  if (official && chain) {
    els.stContract.innerHTML = `<a class="link mono" href="${chain.explorer}/address/${official}#code" target="_blank" rel="noopener">${shortAddress(official)}</a>`;
  } else if (S.mode === "owner" && owner) {
    els.stContract.innerHTML = `<span class="mono">${shortAddress(owner)}</span><br><span class="muted small">발행자 로컬 · 공개 전</span>`;
  } else {
    els.stContract.textContent = "발행 준비 중";
  }
  els.stSupply.textContent = S.stats ? `${S.stats.minted} / ${S.stats.max} (남은 ${S.stats.remaining})` : display ? "확인 중" : "—";
  els.stMine.textContent = !S.account ? "지갑 미연결" : mint.text;

  // 배포 단계 (발행자 모드 전용)
  if (S.mode === "owner") {
    if (S.pendingDeploy) {
      els.deployNote.textContent = "배포 트랜잭션이 확정을 기다리고 있습니다. '새로고침'으로 결과를 확인해 주세요.";
    } else if (owner) {
      els.deployNote.textContent = "이 네트워크에 이 브라우저로 배포한 컨트랙트가 있습니다. 주소를 바꾸려면 아래 입력창을 쓰세요.";
    } else {
      els.deployNote.textContent = "이 네트워크에 아직 배포된 컨트랙트가 없습니다. 평생 한 번만 보내면 됩니다.";
    }
    els.deployBtn.disabled = S.busy || Boolean(owner) || Boolean(S.pendingDeploy);
    els.ownerTest.hidden = !S.receipts[S.targetChain] || Boolean(S.pendingDeploy);
    els.releaseRow.hidden = !S.pendingDeploy;
    if (S.pendingDeploy) {
      const c = CFG.chains[S.pendingDeploy.chain];
      els.releaseNote.innerHTML = c
        ? `보낸 트랜잭션 <a class="link" href="${c.explorer}/tx/${S.pendingDeploy.hash}" target="_blank" rel="noopener">${S.pendingDeploy.hash.slice(0, 12)}…</a>`
        : "";
    }
  }

  // 민팅 영역 — 대상은 언제나 공식 주소
  els.signChain.textContent = chain ? `${chain.name} (chainId ${S.targetChain})` : "—";
  if (official) {
    els.signContract.textContent = official;
    els.signExplorer.innerHTML = `<a class="link" href="${chain.explorer}/address/${official}#code" target="_blank" rel="noopener">Basescan에서 컨트랙트 보기</a>`;
  } else {
    els.signContract.textContent = "공식 주소 등록 전(발행 준비 중)";
    els.signExplorer.textContent = "—";
  }

  const needsWallet = !S.account;
  els.introMintBtn.hidden = !needsWallet;
  els.mintBtn.hidden = needsWallet;

  const blocked = S.busy || mint.key !== "ready";
  els.mintBtn.disabled = Boolean(blocked);
  els.mintBtn.textContent =
    mint.key === "minted"
      ? "이미 받았습니다"
      : mint.key === "sold-out"
        ? "매진"
        : mint.key === "closed"
          ? "발행 기간이 아닙니다"
          : mint.key === "no-contract"
            ? "발행 준비 중"
            : mint.key === "read-error"
              ? "상태를 다시 확인해 주세요"
              : "1장 무료로 받기";
  els.mintHint.textContent =
    mint.hint ||
    (S.targetChain === 84532
      ? "가스비는 무료 테스트 ETH로 나갑니다. 발행자에게 가는 금액은 0원입니다."
      : "가스비만 사용자 지갑에서 나갑니다. 발행자에게 가는 금액은 0원입니다.");
  els.windowNote.textContent =
    S.stats && S.stats.start && S.stats.end ? `발행 기간: ${fmtKST(S.stats.start)} ~ ${fmtKST(S.stats.end)}` : "";

  renderTxs();
}

function addTx(tx) {
  const found = S.txs.findIndex((t) => t.hash === tx.hash);
  if (found >= 0) S.txs[found] = { ...S.txs[found], ...tx };
  else S.txs.unshift(tx);
  renderTxs();
}

function renderTxs() {
  els.txList.innerHTML = "";
  for (const tx of S.txs) {
    const chain = CFG.chains[tx.chain || S.targetChain];
    const div = document.createElement("div");
    const state = tx.status;
    div.className = "tx " + (state === "ok" ? "ok" : state === "err" ? "err" : state === "waiting" ? "waiting" : "");
    const label =
      state === "ok"
        ? tx.kind === "deploy"
          ? "컨트랙트 배포 완료"
          : "카드 민팅 완료"
        : state === "err"
          ? tx.kind === "deploy"
            ? "컨트랙트 배포 실패"
            : "카드 민팅 실패"
          : state === "waiting"
            ? "확정 대기 중"
            : tx.kind === "deploy"
              ? "컨트랙트 배포 전송됨"
              : "카드 민팅 전송됨";
    div.innerHTML = `<div class="tx-title">${label}</div>
      <a href="${chain ? `${chain.explorer}/tx/${tx.hash}` : "#"}" target="_blank" rel="noopener">${tx.hash}</a>
      ${tx.address ? `<div class="muted small">컨트랙트 ${tx.address}</div>` : ""}`;
    els.txList.appendChild(div);
  }
}

/* ------------------------------ QR ------------------------------ */

function metaMaskDeepLink() {
  const u = new URL(window.location.href);
  u.hash = "";
  u.searchParams.delete("c");
  u.searchParams.delete("owner");
  const path = (u.pathname || "/") + (u.search || "");
  return `https://metamask.app.link/dapp/${u.host}${path}`;
}

function openQr() {
  els.qrBox.hidden = false;
  els.qrToggleBtn.setAttribute("aria-expanded", "true");
  const link = metaMaskDeepLink();
  els.deepLink.href = link;
  const qrUrl = document.getElementById("qrUrl");
  if (qrUrl) qrUrl.textContent = link;
  drawQr(link);
}

function drawQr(text) {
  if (!els.qrTarget || typeof window.qrcode !== "function") return;
  try {
    const qr = window.qrcode(0, "M");
    qr.addData(text);
    qr.make();
    els.qrTarget.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  } catch (err) {
    console.error(err);
  }
}

/* ------------------------------ 이벤트 ------------------------------ */

els.connectBtn.addEventListener("click", () => {
  if (S.account) els.stepWallet.scrollIntoView({ block: "center" });
  else connect();
});
els.heroCta.addEventListener("click", () => {
  els.stepMint.scrollIntoView({ block: "center" });
  if (!S.account) connect();
});
els.mmConnectBtn.addEventListener("click", connect);
els.introMintBtn.addEventListener("click", connect);
els.disconnectBtn.addEventListener("click", disconnect);
els.copyAccountBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(S.account || "");
    setMsg("지갑 주소를 복사했습니다.", "ok");
  } catch {
    setMsg("복사가 막힌 브라우저입니다. 주소를 길게 눌러 직접 복사해 주세요.", "warn");
  }
});
els.refreshBtn.addEventListener("click", async () => {
  if (await resumePendingDeploy()) return;
  await loadStats();
});
els.qrToggleBtn.addEventListener("click", () => {
  if (els.qrBox.hidden) openQr();
  else {
    els.qrBox.hidden = true;
    els.qrToggleBtn.setAttribute("aria-expanded", "false");
  }
});
document.querySelectorAll(".seg").forEach((btn) => {
  btn.addEventListener("click", () => switchTo(Number(btn.dataset.chain)));
});
els.deployBtn.addEventListener("click", prepareDeploy);
els.deployCancelBtn.addEventListener("click", () => {
  els.deployConfirm.hidden = true;
  S.plan = null;
});
els.deployConfirmBtn.addEventListener("click", runDeploy);
els.mintBtn.addEventListener("click", runMint);
els.ownerMintBtn.addEventListener("click", runOwnerMint);
els.releasePendingBtn.addEventListener("click", () => {
  const p = S.pendingDeploy;
  S.pendingDeploy = null;
  saveStore();
  setMsg(
    p ? `잠금을 해제했습니다. 보냈던 트랜잭션 ${p.hash} 은 Basescan에서 확인할 수 있습니다.` : "잠금을 해제했습니다.",
    "warn"
  );
  render();
});
els.useExistingBtn.addEventListener("click", () => {
  els.existingRow.hidden = !els.existingRow.hidden;
  if (!els.existingRow.hidden) els.existingInput.focus();
});

els.existingSave.addEventListener("click", async () => {
  const addr = els.existingInput.value.trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) {
    setMsg("주소 형식이 아닙니다. 0x로 시작하는 42자리 주소를 넣어 주세요.", "err");
    return;
  }
  const ok = await verifyContract(S.targetChain, addr);
  if (!ok) {
    setMsg("이 주소에서 LabPassNFT의 이름·심볼을 읽지 못했습니다. 네트워크와 주소를 확인해 주세요.", "err");
    return;
  }
  S.addresses[S.targetChain] = addr;
  saveStore();
  els.existingRow.hidden = true;
  els.existingInput.value = "";
  setMsg(`컨트랙트 주소를 저장했습니다 — ${addr}`, "ok");
  await loadStats();
});

// 지갑 이벤트
function bindWalletEvents() {
  const eth = getEth();
  if (!eth || !eth.on) return;
  eth.on("accountsChanged", (accounts) => {
    S.account = accounts && accounts[0] ? accounts[0] : null;
    if (!S.account && S.stats) delete S.stats.mine;
    loadStats();
  });
  eth.on("chainChanged", (hex) => {
    S.walletChain = parseInt(hex, 16);
    render();
    loadStats();
  });
}

/* ------------------------------ 시작 ------------------------------ */

async function init() {
  loadStore();

  // 발행자 모드: ?owner=1 로 들어오면 세션 동안 유지
  const params = new URLSearchParams(window.location.search);
  if (params.get("owner") === "1") sessionStorage.setItem(OWNER_KEY, "1");
  S.mode = sessionStorage.getItem(OWNER_KEY) === "1" ? "owner" : "visitor";

  // ?c= 는 발행자 모드에서만 인정하고, 이름·심볼로 검증한 뒤 저장한다
  const param = params.get("c");
  if (S.mode === "owner" && param && /^0x[0-9a-fA-F]{40}$/.test(param)) {
    if (await verifyContract(S.targetChain, param)) {
      S.addresses[S.targetChain] = param;
      saveStore();
    } else {
      setMsg("URL의 주소가 LabPassNFT와 일치하지 않아 무시했습니다.", "warn");
    }
  }

  // 검증 정보
  try {
    const bytes = CFG.contract.bytecode.replace(/^0x/, "");
    const buf = new Uint8Array(bytes.length / 2);
    for (let i = 0; i < buf.length; i += 1) buf[i] = parseInt(bytes.slice(i * 2, i * 2 + 2), 16);
    const digest = await crypto.subtle.digest("SHA-256", buf);
    const hexArr = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0"));
    els.bytecodeHash.textContent = `0x${hexArr.join("")} (${buf.length} bytes)`;
  } catch {
    els.bytecodeHash.textContent = "—";
  }
  els.ctorPreview.textContent = `constructor("${CFG.metadataBaseUri}", 발행 시작, 발행 종료)`;
  if (CFG.contract.compiler) els.compilerLabel.textContent = CFG.contract.compiler;

  render();

  if (hasProvider()) {
    bindWalletEvents();
    try {
      const accounts = await walletRpc("eth_accounts");
      if (accounts && accounts[0]) {
        S.account = accounts[0];
        S.walletChain = parseInt(await walletRpc("eth_chainId"), 16);
        if (!S.chainChosen && CHAIN_IDS.includes(S.walletChain)) S.targetChain = S.walletChain;
      }
    } catch {
      /* 연결 권한이 없으면 미연결 상태로 둔다 */
    }
  }

  if (S.pendingDeploy) {
    await resumePendingDeploy();
  } else {
    await loadStats();
  }
  render();

  const official = officialAddress();
  if (official) setMsg(`이 네트워크의 공식 컨트랙트는 ${official} 입니다.`);
  else if (S.mode === "owner" && ownerAddress()) setMsg(`발행자 로컬 주소 ${ownerAddress()} — 공개 민팅은 아직 열리지 않았습니다(공식 주소 등록 필요).`);
  else setMsg("이 네트워크에는 아직 공식 컨트랙트가 등록되지 않았습니다. 발행 준비 중입니다.");
}

init();
