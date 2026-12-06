/**
 * 3AM LAB — 실험노트 001 발행 페이지
 *
 * 이 파일이 하는 일은 세 가지뿐입니다.
 *   1. 지갑(MetaMask) 연결  2. 컨트랙트 배포 트랜잭션 1건  3. mint() 트랜잭션 1건
 * 개인키·시드 구문은 어디에서도 다루지 않습니다. 모든 서명은 사용자 지갑 앱에서 일어납니다.
 */
import {
  encodeDeployData,
  encodeConstructorArgs,
  encodeMint,
  encodeHasMinted,
  decodeUint,
  decodeBool,
  shortAddress,
  formatEth,
  SELECTORS,
} from "./lib/encoding.js";

const CFG = window.APP_CONFIG;
const STORE_KEY = "3amlab.labnotes.v1";
const CHAIN_IDS = Object.keys(CFG.chains).map(Number);

const els = {
  netChip: document.getElementById("netChip"),
  connectBtn: document.getElementById("connectBtn"),
  heroCta: document.getElementById("heroCta"),
  refreshBtn: document.getElementById("refreshBtn"),
  stNetwork: document.getElementById("stNetwork"),
  stContract: document.getElementById("stContract"),
  stSupply: document.getElementById("stSupply"),
  stMine: document.getElementById("stMine"),
  statusMsg: document.getElementById("statusMsg"),
  walletDisconnected: document.getElementById("walletDisconnected"),
  walletConnected: document.getElementById("walletConnected"),
  accountLabel: document.getElementById("accountLabel"),
  disconnectBtn: document.getElementById("disconnectBtn"),
  mmConnectBtn: document.getElementById("mmConnectBtn"),
  qrToggleBtn: document.getElementById("qrToggleBtn"),
  qrBox: document.getElementById("qrBox"),
  qrTarget: document.getElementById("qrTarget"),
  deepLink: document.getElementById("deepLink"),
  networkNote: document.getElementById("networkNote"),
  deployBtn: document.getElementById("deployBtn"),
  useExistingBtn: document.getElementById("useExistingBtn"),
  existingRow: document.getElementById("existingRow"),
  existingInput: document.getElementById("existingInput"),
  existingSave: document.getElementById("existingSave"),
  durationSelect: document.getElementById("durationSelect"),
  deployConfirm: document.getElementById("deployConfirm"),
  deployGas: document.getElementById("deployGas"),
  deployWindow: document.getElementById("deployWindow"),
  deployBaseUri: document.getElementById("deployBaseUri"),
  deployConfirmBtn: document.getElementById("deployConfirmBtn"),
  deployCancelBtn: document.getElementById("deployCancelBtn"),
  mintBtn: document.getElementById("mintBtn"),
  mintHint: document.getElementById("mintHint"),
  txList: document.getElementById("txList"),
  deployNote: document.getElementById("deployNote"),
  bytecodeHash: document.getElementById("bytecodeHash"),
  ctorPreview: document.getElementById("ctorPreview"),
  compilerLabel: document.getElementById("compilerLabel"),
  stepWallet: document.getElementById("step-wallet"),
  stepNetwork: document.getElementById("step-network"),
  stepDeploy: document.getElementById("step-deploy"),
  stepMint: document.getElementById("step-mint"),
};

const state = {
  account: null,
  walletChain: null, // 숫자 chainId
  targetChain: 84532,
  addresses: {}, // { "8453": "0x…" }
  busy: false,
  stats: null,
};

/* ------------------------------ 저장소 ------------------------------ */

function loadStore() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
    state.addresses = raw.addresses || {};
    const t = Number(raw.targetChain);
    state.targetChain = CHAIN_IDS.includes(t) ? t : 84532;
  } catch {
    state.addresses = {};
    state.targetChain = 84532;
  }
}

function saveStore() {
  try {
    localStorage.setItem(
      STORE_KEY,
      JSON.stringify({ addresses: state.addresses, targetChain: state.targetChain })
    );
  } catch {
    /* 저장이 막힌 브라우저(사생활 보호 모드)에서도 페이지는 동작해야 한다 */
  }
}

/* ------------------------------ 지갑 ------------------------------ */

const hasProvider = () => typeof window.ethereum !== "undefined";

function provider(label) {
  const list = window.ethereum && window.ethereum.providers;
  if (Array.isArray(list) && list.length) {
    const mm = list.find((p) => p.isMetaMask);
    if (mm) return mm;
  }
  return window.ethereum;
}

async function rpc(method, params = []) {
  const eth = provider();
  if (!eth) throw new Error("NO_PROVIDER");
  return eth.request({ method, params });
}

async function connect() {
  if (!hasProvider()) {
    openQr();
    setMsg("이 브라우저에는 지갑이 없습니다. QR로 연결하거나 MetaMask 앱에서 이 페이지를 열어 주세요.", "warn");
    return;
  }
  try {
    setBusy(true);
    const accounts = await rpc("eth_requestAccounts");
    const chainHex = await rpc("eth_chainId");
    state.account = accounts && accounts[0] ? accounts[0] : null;
    state.walletChain = parseInt(chainHex, 16);
    if (!CHAIN_IDS.includes(state.targetChain)) state.targetChain = state.walletChain;
    render();
    await refreshStats();
    setMsg("지갑이 연결됐습니다.");
  } catch (err) {
    handleError(err, "지갑 연결");
  } finally {
    setBusy(false);
  }
}

function disconnect() {
  state.account = null;
  state.walletChain = null;
  state.stats = null;
  render();
  setMsg("연결을 해제했습니다. (지갑 앱의 연결 권한은 앱에서 직접 해제할 수 있습니다.)");
}

/* ------------------------------ 네트워크 ------------------------------ */

async function switchTo(chainId) {
  state.targetChain = chainId;
  saveStore();
  render();
  if (!state.account) {
    await refreshStats();
    return;
  }
  const hex = "0x" + chainId.toString(16);
  try {
    await rpc("wallet_switchEthereumChain", [{ chainId: hex }]);
    state.walletChain = chainId;
    await refreshStats();
    render();
  } catch (err) {
    if (err && (err.code === 4902 || (err.data && err.data.originalError && err.data.originalError.code === 4902))) {
      await addChain(chainId);
    } else if (err && err.code === 4001) {
      setMsg("네트워크 전환을 취소했습니다. 지갑의 네트워크를 직접 바꿔도 됩니다.", "warn");
      render();
    } else {
      handleError(err, "네트워크 전환");
    }
  }
}

async function addChain(chainId) {
  const c = CFG.chains[chainId];
  try {
    await rpc("wallet_addEthereumChain", [
      {
        chainId: "0x" + chainId.toString(16),
        chainName: c.name,
        nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
        rpcUrls: c.rpcUrls,
        blockExplorerUrls: [c.explorer],
      },
    ]);
    state.walletChain = chainId;
    await refreshStats();
    render();
  } catch (err) {
    handleError(err, "네트워크 추가");
  }
}

/* ------------------------------ 읽기 ------------------------------ */

async function readCall(address, data) {
  return rpc("eth_call", [{ to: address, data }, "latest"]);
}

async function readSupply(address) {
  const [mintedHex, maxHex, openHex] = await Promise.all([
    readCall(address, SELECTORS.totalMinted).catch(() => null),
    readCall(address, SELECTORS.maxSupply).catch(() => null),
    readCall(address, SELECTORS.isMintOpen).catch(() => null),
  ]);
  const minted = decodeUint(mintedHex);
  const max = decodeUint(maxHex);
  if (minted === null || max === null) return null;
  const remaining = Math.max(0, Number(max) - Number(minted));
  return { minted: Number(minted), max: Number(max), remaining, open: decodeBool(openHex) };
}

async function verifyContract(address) {
  try {
    const name = decodeString(await readCall(address, SELECTORS.name).catch(() => "0x"));
    const symbol = decodeString(await readCall(address, SELECTORS.symbol).catch(() => "0x"));
    return name === CFG.contract.name && symbol === CFG.contract.symbol;
  } catch {
    return false;
  }
}

/* ------------------------------ 상태 갱신 ------------------------------ */

async function refreshStats() {
  const address = currentAddress();
  state.stats = null;
  if (address && hasProvider()) {
    state.stats = await readSupply(address).catch(() => null);
    if (state.account) {
      state.stats.mine = decodeBool(await readCall(address, encodeHasMinted(state.account)).catch(() => "0x"));
    }
  }
  render();
}

/* ------------------------------ 트랜잭션 ------------------------------ */

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

function planDeploy() {
  const days = Number(els.durationSelect.value);
  const start = nowSec();
  const end = start + days * 86400;
  const baseURI = CFG.metadataBaseUri;
  const data = encodeDeployData(CFG.contract.bytecode, baseURI, start, end);
  return { start, end, days, baseURI, data };
}

function fmtDate(sec) {
  const d = new Date(sec * 1000);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

async function prepareDeploy() {
  if (!(await ensureReady("deploy"))) return;
  try {
    setBusy(true);
    const plan = planDeploy();
    const gasHex = await rpc("eth_estimateGas", [{ from: state.account, data: plan.data }]);
    const priceHex = await rpc("eth_gasPrice");
    const gas = BigInt(gasHex);
    const price = BigInt(priceHex);
    els.deployGas.textContent = `${gas.toString()} gas · 최대 ${formatEth(gas * price)} ETH`;
    els.deployWindow.textContent = `${fmtDate(plan.start)} ~ ${fmtDate(plan.end)} (${plan.days}일)`;
    els.deployBaseUri.textContent = plan.baseURI;
    els.deployConfirm.hidden = false;
    els.deployConfirm.scrollIntoView({ block: "nearest" });
  } catch (err) {
    handleError(err, "배포 준비");
  } finally {
    setBusy(false);
  }
}

async function runDeploy() {
  if (!(await ensureReady("deploy"))) return;
  try {
    setBusy(true);
    const plan = planDeploy();
    const txHash = await rpc("eth_sendTransaction", [{ from: state.account, data: plan.data }]);
    addTx({ kind: "deploy", hash: txHash, status: "pending", chain: state.targetChain });
    setMsg("배포 트랜잭션을 보냈습니다. 확정을 기다리는 중…");
    const receipt = await waitForReceipt(txHash);
    if (receipt && receipt.status === "0x1" && receipt.contractAddress) {
      state.addresses[state.targetChain] = receipt.contractAddress;
      saveStore();
      addTx({ kind: "deploy", hash: txHash, status: "ok", address: receipt.contractAddress, chain: state.targetChain });
      els.deployConfirm.hidden = true;
      setMsg(`배포 완료 — ${receipt.contractAddress}`, "ok");
      await refreshStats();
    } else {
      addTx({ kind: "deploy", hash: txHash, status: "err", chain: state.targetChain });
      setMsg("배포가 확정되지 않았습니다. Basescan에서 트랜잭션 상태를 확인해 주세요.", "err");
    }
  } catch (err) {
    handleError(err, "배포");
  } finally {
    setBusy(false);
    render();
  }
}

async function runMint() {
  if (!(await ensureReady("mint"))) return;
  const address = currentAddress();
  try {
    setBusy(true);
    const data = encodeMint();
    const txHash = await rpc("eth_sendTransaction", [{ from: state.account, to: address, data }]);
    addTx({ kind: "mint", hash: txHash, status: "pending", chain: state.targetChain });
    setMsg("민팅 트랜잭션을 보냈습니다. 확정을 기다리는 중…");
    const receipt = await waitForReceipt(txHash);
    if (receipt && receipt.status === "0x1") {
      addTx({ kind: "mint", hash: txHash, status: "ok", chain: state.targetChain });
      setMsg("카드 1장을 받았습니다.", "ok");
    } else {
      addTx({ kind: "mint", hash: txHash, status: "err", chain: state.targetChain });
      setMsg("민팅이 확정되지 않았습니다. 이미 발행했거나 발행 기간이 끝났을 수 있습니다.", "err");
    }
    await refreshStats();
  } catch (err) {
    handleError(err, "민팅");
  } finally {
    setBusy(false);
    render();
  }
}

async function waitForReceipt(hash, timeoutMs = 180000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const receipt = await rpc("eth_getTransactionReceipt", [hash]).catch(() => null);
    if (receipt) return receipt;
    await new Promise((r) => setTimeout(r, 2500));
  }
  return null;
}

/** 실행 전 조건을 확인하고, 부족하면 무엇을 먼저 해야 하는지 알려 준다 */
async function ensureReady(kind) {
  if (state.busy) return false;
  if (!hasProvider()) {
    openQr();
    setMsg("먼저 지갑을 연결해 주세요.", "warn");
    return false;
  }
  if (!state.account) {
    await connect();
    if (!state.account) return false;
  }
  if (state.walletChain !== state.targetChain) {
    await switchTo(state.targetChain);
    if (state.walletChain !== state.targetChain) {
      setMsg("지갑의 네트워크를 " + CFG.chains[state.targetChain].name + "로 바꿔 주세요.", "warn");
      return false;
    }
  }
  if (kind === "mint" && !currentAddress()) {
    setMsg("이 네트워크에는 아직 컨트랙트가 없습니다. 3단계에서 배포하거나 주소를 입력해 주세요.", "warn");
    els.stepDeploy.scrollIntoView({ block: "center" });
    return false;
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
    setMsg("지갑을 찾지 못했습니다. QR로 연결하거나 MetaMask 앱에서 이 페이지를 열어 주세요.", "warn");
    return;
  }
  const msg = (err && (err.data?.message || err.message)) || "알 수 없는 오류";
  if (/insufficient funds/i.test(msg)) {
    setMsg("가스비로 쓸 ETH가 부족합니다. 지갑에 소액의 ETH를 충전한 뒤 다시 시도해 주세요.", "err");
    return;
  }
  if (/already minted|AlreadyMinted/i.test(msg)) {
    setMsg("이 지갑은 이미 1장을 받았습니다. 지갑당 평생 1장입니다.", "warn");
    return;
  }
  if (/MintNotOpen|not open/i.test(msg)) {
    setMsg("지금은 발행 기간이 아닙니다.", "warn");
    return;
  }
  setMsg(`${label} 중 오류: ${msg}`, "err");
}

/* ------------------------------ 렌더 ------------------------------ */

function currentAddress() {
  return state.addresses[state.targetChain] || null;
}

function setMsg(text, kind = "") {
  els.statusMsg.textContent = text;
  els.statusMsg.className = "status-msg" + (kind ? " " + kind : "");
}

function setBusy(b) {
  state.busy = b;
  [els.deployBtn, els.deployConfirmBtn, els.mintBtn, els.connectBtn, els.mmConnectBtn].forEach((el) => {
    if (el) el.disabled = b;
  });
}

function render() {
  const chain = CFG.chains[state.targetChain];
  const address = currentAddress();

  // 상단 칩·버튼
  els.netChip.textContent = chain ? chain.short : "네트워크 확인 중";
  els.netChip.className = "chip" + (state.account ? (state.walletChain === state.targetChain ? " ok" : " warn") : "");
  els.connectBtn.textContent = state.account ? shortAddress(state.account) : "지갑 연결";
  els.connectBtn.setAttribute("aria-label", state.account ? `연결된 지갑 ${state.account}` : "지갑 연결");

  // 지갑 패널
  els.walletDisconnected.hidden = Boolean(state.account);
  els.walletConnected.hidden = !state.account;
  if (state.account) els.accountLabel.textContent = state.account;

  // 네트워크 세그먼트
  document.querySelectorAll(".seg").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(Number(btn.dataset.chain) === state.targetChain));
  });

  // 상태 그리드
  els.stNetwork.textContent = chain ? `${chain.name}` : "—";
  if (address && chain) {
    els.stContract.innerHTML = `<a class="link mono" href="${chain.explorer}/address/${address}" target="_blank" rel="noopener">${shortAddress(address)}</a>`;
  } else {
    els.stContract.textContent = "아직 배포 안 됨";
  }
  if (state.stats) {
    els.stSupply.textContent = `${state.stats.minted} / ${state.stats.max} (남은 ${state.stats.remaining})`;
  } else {
    els.stSupply.textContent = address ? "확인 중" : "—";
  }
  if (!state.account) {
    els.stMine.textContent = "지갑 미연결";
  } else if (!address) {
    els.stMine.textContent = "컨트랙트 미배포";
  } else if (!state.stats) {
    els.stMine.textContent = "확인 중";
  } else if (state.stats.mine) {
    els.stMine.textContent = "이미 받음";
  } else if (state.stats.open === false) {
    els.stMine.textContent = "발행 기간 아님";
  } else if (state.stats.remaining === 0) {
    els.stMine.textContent = "매진";
  } else {
    els.stMine.textContent = "받을 수 있음";
  }

  // 단계 상태 표시
  els.stepWallet.dataset.state = state.account ? "done" : "active";
  els.stepNetwork.dataset.state =
    state.account && state.walletChain === state.targetChain ? "done" : "active";
  els.stepDeploy.dataset.state = address ? "done" : "active";
  els.stepMint.dataset.state = address ? "active" : "locked";

  // 3단계 안내 문구
  if (address) {
    els.deployNote.textContent = "이 네트워크에는 이미 배포된 컨트랙트가 있습니다. 아래 주소로 바로 민팅할 수 있어요.";
  } else {
    els.deployNote.textContent = "아직 이 네트워크에 배포된 컨트랙트가 없습니다. 지갑에서 한 번만 보내면 됩니다.";
  }

  // 배포/민팅 버튼 문구
  els.deployBtn.textContent = address ? "이미 배포됨 (주소 입력으로 변경)" : "배포 준비";
  els.deployBtn.disabled = state.busy || Boolean(address);
  els.mintBtn.textContent = !state.account
    ? "지갑 연결하고 받기"
    : !address
      ? "먼저 컨트랙트를 배포해 주세요"
      : state.stats && state.stats.mine
        ? "이미 받았습니다"
        : "무료로 1장 받기";
  const blocked =
    state.busy || (state.stats && (state.stats.mine || state.stats.remaining === 0 || state.stats.open === false));
  els.mintBtn.disabled = Boolean(blocked);

  if (state.stats && state.stats.mine) {
    els.mintHint.textContent = "이 지갑은 이미 카드 1장을 받았습니다. 지갑당 평생 1장입니다.";
  } else if (state.stats && state.stats.open === false) {
    els.mintHint.textContent = "지금은 발행 기간이 아닙니다.";
  } else if (state.stats && state.stats.remaining === 0) {
    els.mintHint.textContent = "100장이 모두 발행됐습니다.";
  } else {
    els.mintHint.textContent = "가스비만 사용자 지갑에서 나갑니다. 발행자에게 가는 금액은 0원입니다.";
  }

  // 네트워크 안내 문구
  if (state.targetChain === 84532) {
    els.networkNote.textContent = "테스트넷에서는 가스비도 무료 테스트 ETH로 냅니다. 주소·수량은 연습용이고 실제 가치는 없습니다.";
  } else if (state.targetChain === 8453) {
    els.networkNote.textContent = "메인넷에서는 배포에 실제 ETH 가스비가 듭니다(보통 15~30원 수준, 네트워크 상황에 따라 달라짐).";
  } else {
    els.networkNote.textContent = "";
  }
}

/* ------------------------------ 트랜잭션 기록 ------------------------------ */

const txs = [];

function addTx(tx) {
  const idx = txs.findIndex((t) => t.hash === tx.hash);
  if (idx >= 0) txs[idx] = { ...txs[idx], ...tx };
  else txs.unshift(tx);
  renderTxs();
}

function renderTxs() {
  els.txList.innerHTML = "";
  for (const tx of txs) {
    const div = document.createElement("div");
    div.className = "tx " + (tx.status === "ok" ? "ok" : tx.status === "err" ? "err" : "");
    const title =
      tx.kind === "deploy"
        ? tx.status === "ok"
          ? "컨트랙트 배포 완료"
          : tx.status === "err"
            ? "컨트랙트 배포 실패"
            : "컨트랙트 배포 전송됨"
        : tx.status === "ok"
          ? "카드 민팅 완료"
          : tx.status === "err"
            ? "카드 민팅 실패"
            : "카드 민팅 전송됨";
    const chain = CFG.chains[tx.chain || state.targetChain];
    const link = chain ? `${chain.explorer}/tx/${tx.hash}` : "#";
    div.innerHTML = `<div class="tx-title">${title}</div>
      <a href="${link}" target="_blank" rel="noopener">${tx.hash}</a>
      ${tx.address ? `<div class="muted small">컨트랙트 ${tx.address}</div>` : ""}`;
    els.txList.appendChild(div);
  }
}

/* ------------------------------ QR 연결 ------------------------------ */

function metaMaskDeepLink() {
  const u = new URL(window.location.href);
  u.hash = "";
  u.searchParams.delete("c");
  const path = (u.pathname || "/") + (u.search || "");
  return `https://metamask.app.link/dapp/${u.host}${path}`;
}

function openQr() {
  els.qrBox.hidden = false;
  els.qrToggleBtn.setAttribute("aria-expanded", "true");
  const link = metaMaskDeepLink();
  els.deepLink.href = link;
  drawQr(link);
}

function drawQr(text) {
  if (!els.qrTarget || typeof window.qrcode !== "function") return;
  try {
    const qr = window.qrcode(0, "M");
    qr.addData(text);
    qr.make();
    els.qrTarget.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  } catch (e) {
    console.error(e);
  }
}

/* ------------------------------ 이벤트 ------------------------------ */

els.connectBtn.addEventListener("click", () => {
  if (state.account) {
    document.getElementById("step-wallet").scrollIntoView({ block: "center" });
  } else {
    connect();
  }
});
els.heroCta.addEventListener("click", () => {
  document.getElementById("step-wallet").scrollIntoView({ block: "center" });
  if (!state.account) connect();
  else document.getElementById("step-mint").scrollIntoView({ block: "center" });
});
els.mmConnectBtn.addEventListener("click", connect);
els.disconnectBtn.addEventListener("click", disconnect);
els.refreshBtn.addEventListener("click", refreshStats);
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
els.deployBtn.addEventListener("click", () => {
  if (currentAddress()) {
    els.existingRow.hidden = false;
    els.existingInput.focus();
    return;
  }
  prepareDeploy();
});
els.deployCancelBtn.addEventListener("click", () => (els.deployConfirm.hidden = true));
els.deployConfirmBtn.addEventListener("click", runDeploy);
els.mintBtn.addEventListener("click", runMint);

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
  const ok = await verifyContract(addr);
  if (!ok) {
    setMsg("이 주소에서 LabPassNFT를 읽지 못했습니다. 네트워크와 주소를 다시 확인해 주세요.", "err");
    return;
  }
  state.addresses[state.targetChain] = addr;
  saveStore();
  els.existingRow.hidden = true;
  els.existingInput.value = "";
  setMsg(`컨트랙트 주소를 저장했습니다 — ${addr}`, "ok");
  await refreshStats();
});

if (hasProvider()) {
  const eth = provider();
  eth.on?.("accountsChanged", (accounts) => {
    state.account = accounts && accounts[0] ? accounts[0] : null;
    if (!state.account) state.stats = null;
    refreshStats();
  });
  eth.on?.("chainChanged", (hex) => {
    state.walletChain = parseInt(hex, 16);
    if (CHAIN_IDS.includes(state.walletChain)) state.targetChain = state.walletChain;
    refreshStats();
  });
}

/* ------------------------------ 시작 ------------------------------ */

async function init() {
  loadStore();

  // 공유 링크: ?c=0x… 로 컨트랙트 주소를 바로 받을 수 있다
  const param = new URLSearchParams(window.location.search).get("c");
  if (param && /^0x[0-9a-fA-F]{40}$/.test(param)) {
    state.addresses[state.targetChain] = param;
    saveStore();
  }

  // 검증 정보 섹션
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
  els.ctorPreview.textContent =
    "constructor(\"" + CFG.metadataBaseUri + "\", 지금, 지금+기간) · " +
    encodeConstructorArgs(CFG.metadataBaseUri, nowSec(), nowSec() + 86400).slice(0, 64) +
    "…";
  if (CFG.contract.compiler) els.compilerLabel.textContent = CFG.contract.compiler;

  render();

  if (hasProvider()) {
    try {
      const accounts = await rpc("eth_accounts");
      if (accounts && accounts[0]) {
        state.account = accounts[0];
        state.walletChain = parseInt(await rpc("eth_chainId"), 16);
        if (CHAIN_IDS.includes(state.walletChain)) state.targetChain = state.walletChain;
        render();
      }
    } catch {
      /* 연결 권한이 없으면 그냥 미연결 상태로 둔다 */
    }
  }

  await refreshStats();
  render();

  if (currentAddress()) setMsg(`이 네트워크에는 이미 컨트랙트가 있습니다 — ${currentAddress()}`);
}

init();
