import { Buffer } from "buffer";
import { clusterFor } from "../cluster.mjs";
import { displayAmount, formatUsdc } from "../usdc.mjs";
import { Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { BorshInstructionCoder } from "@anchor-lang/core/dist/esm/coder/borsh/instruction.js";
import { BorshAccountsCoder } from "@anchor-lang/core/dist/esm/coder/borsh/accounts.js";
import { convertIdlToCamelCase } from "@anchor-lang/core/dist/esm/idl.js";
import { actionTemplate, checkMessage, operationInstruction, operationTransaction, refundTransaction, simulateRefund, squadsActions, walletActions } from "./actions.mjs";
import { formatProtection, formatVault } from "./state.mjs";
import { evidenceFor, matchDeposit } from "./receipt.mjs";

const el = id => document.getElementById(id);
const securityView = document.body.dataset.console === "security";
const evidence = el("evidence").querySelector("details");
evidence.open = securityView || location.hash === "#evidence";
document.querySelector('nav a[href="#evidence"]').addEventListener("click", () => { evidence.open = true; });
const securityActions = new Set(["pause","extend_pause","resume","propose_payee","cancel_payee","propose_rotation","confirm_rotation","cancel_rotation"]);
function workspaceLinks(address) {
  const query = address ? "?" + new URLSearchParams({pair:address}) : "";
  el("settlementLink").href = "/admin/settlements" + query;
  el("securityLink").href = "/admin/security" + query;
}
el(securityView ? "securityLink" : "settlementLink").setAttribute("aria-current","page");
const config = await (await fetch("/admin/config")).json();
const conn = new Connection(config.rpc, "finalized");
const coder = new BorshAccountsCoder(convertIdlToCamelCase(config.idl));
const instructionCoder = new BorshInstructionCoder(config.idl);
const approvedProgram = "BLVrLLxUTJPiJJtvHMp4FSrfXGrX3rrRk8Sd9HdMd9Rx";
let reviewed = null;
let defaults = {};
let developmentKey = null;
let countdown;
let network;

function reset() {
  reviewed = null;
  el("sign").disabled = true;
  el("details").textContent = "";
}
async function pairState() {
  const address = new PublicKey(el("pair").value.trim());
  const owner = new PublicKey(approvedProgram);
  const info = await conn.getAccountInfo(address);
  if (!info?.owner.equals(owner)) throw new Error("프로그램 소유 거래 쌍을 확인하세요.");
  const pair = coder.decode("pair", info.data);
  const rows = await conn.getProgramAccounts(owner, { filters: [
    { memcmp: coder.memcmp("unidentified") }, { memcmp: { offset: 8, bytes: address.toBase58() } }
  ] });
  const records = rows.map(row => ({ publicKey: row.pubkey, account: coder.decode("unidentified", row.account.data) }));
  return { address, pair, records };
}
function option(value, label) {
  return new Option(label, value);
}
function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
function showAlerts(rows) {
  el("alertCount").textContent = rows.length + "건";
  el("securityAlertCount").textContent = rows.length + "건";
  const items = rows.map(row => {
    const item = element("article", "");
    item.className = "alert-row";
    const rule = element("span", row.rules?.join(", ") || "실행 결과");
    rule.className = "counter";
    const time = element("time", new Date(row.time).toLocaleString("ko-KR"));
    time.dateTime = row.time;
    const actions = { none: "추가 조치 없음", alert: "알림", pause: "정지", cancel_payee: "수취 변경 취소", cancel_rotation: "키 교체 취소" };
    item.append(rule, time, element("p", [actions[row.action] ?? row.action, row.result].filter(Boolean).join(" · ")));
    if (network === "devnet" && /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(row.signature)) {
      const link = element("a", "거래 보기 ↗");
      link.href = "https://explorer.solana.com/tx/" + row.signature + "?cluster=devnet";
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.title = row.signature;
      item.append(link);
    } else if (row.signature) item.append(element("small", row.signature));
    return item;
  });
  el("alerts").replaceChildren(...(items.length ? items : [element("p", "기록된 알림이 없습니다.")]));
}
function showSettlements(accounts, address, versions) {
  const rows = accounts.map((s, index) => {
    const row = element("tr", "");
    const link = element("a", "상세 보기 ↗");
    link.href = "/?" + new URLSearchParams({ pair: address, period: s.period });
    link.target = "_blank";
    link.rel = "noopener";
    const cell = element("td", "");
    cell.append(link);
    const version = versions[index];
    row.append(element("td", s.period), element("td", s.currentVersion ? "v" + s.currentVersion : "서명 대기"));
    for (const amount of [version?.approvedTotal, s.paidTotal, version?.heldTotal]) {
      const value = element("td", amount == null ? "—" : formatUsdc(amount));
      value.className = "amount";
      row.append(value);
    }
    row.append(cell);
    return row;
  });
  if (!rows.length) {
    const row = element("tr", "");
    const cell = element("td", "등록된 정산 건이 없습니다.");
    cell.colSpan = 6;
    row.append(cell);
    rows.push(row);
  }
  el("summaryRows").replaceChildren(...rows);
  el("periodMetric").textContent = accounts.length + "건";
  el("periodRange").textContent = accounts.length ? accounts.at(-1).period + " – " + accounts[0].period : "등록된 기간 없음";
  el("paidMetric").textContent = formatUsdc(accounts.reduce((total, s) => total + BigInt(s.paidTotal.toString()), 0n));
}
async function load() {
  clearInterval(countdown);
  for (const id of ["paidMetric","vaultMetric","pauseMetric","changeMetric","alertCount","periodMetric","periodRange","securityAlertCount","pauseTime"]) el(id).textContent = "—";
  el("alerts").textContent = "조회 중…";
  el("summaryRows").replaceChildren();
  el("period").closest("details").ontoggle = null;
  el("period").onchange = null;
  el("period").replaceChildren();
  el("settlements").hidden = true;
  el("settlements").removeAttribute("src");
  el("ledger").removeAttribute("href");
  el("status").textContent = "체인에서 계정 상태를 조회하고 있습니다.";
  el("wire").value = "";
  el("record").replaceChildren();
  el("creditor").replaceChildren();
  el("state").textContent = "";
  el("vaultBreakdown").textContent = "";
  el("roleRows").replaceChildren();
  const { pair, records } = await pairState();
  const pairAddress = el("pair").value.trim();
  workspaceLinks(pairAddress);
  const url = new URL(location.href);
  url.searchParams.set("pair",pairAddress);
  history.replaceState(null,"",url);
  defaults = { pair: el("pair").value.trim(), mint: String(pair.mint), vault: String(pair.vault), debtor: String(pair.debtor), creditor: String(pair.creditor),
    payer:String(pair.debtorRoles.payer), approver:String(pair.debtorRoles.approver), debtor_signer:String(pair.debtorRoles.signer),
    signer_one:String(pair.creditorRoles.signerA), signer_two:String(pair.creditorRoles.signerB), creditor_signer:String(pair.creditorRoles.signerA),
    debtor_refund:String(pair.debtorRefund) };
  template();
  if (securityView) {
    const response = await fetch("/admin/alerts?pair=" + encodeURIComponent(pairAddress));
    if (response.ok) showAlerts(await response.json());
    else el("alerts").textContent = "감시자 로그 조회 실패";
    await showSecurity(pair);
  } else {
    const balance = (await conn.getTokenAccountBalance(pair.vault)).value.amount;
    el("vaultMetric").textContent = formatUsdc(balance);
    el("vaultBreakdown").textContent = formatVault(pair,balance,records.filter(r=>!r.account.returned).length);
    await loadSettlements(pairAddress);
  }
  for (const r of records.filter(r => !r.account.returned)) {
    el("record").add(option(r.publicKey, "#" + r.account.index + " · " + displayAmount(r.account.amount) + " · " + r.account.source));
  }
  for (const [name, key] of Object.entries(pair.creditorRoles)) el("creditor").add(option(key, name + " · " + key));
  el("status").textContent = "최근 조회 " + new Date().toLocaleTimeString("ko-KR");
}

async function showSecurity(pair) {
  const changes = [pair.pendingPayee, pair.pendingDebtorRotation, pair.pendingCreditorRotation].filter(Boolean).length;
  el("changeMetric").textContent = changes + "건";
  const clock = await conn.getAccountInfo(new PublicKey("SysvarC1ock11111111111111111111111111111111"));
  const now = Number(clock.data.readBigInt64LE(32));
  const wallet = window.phantom?.solana ?? window.solana;
  const sampledAt = performance.now();
  const roles = [
    ["채무자","회사 권한자",pair.debtor],["채무자","명세 서명",pair.debtorRoles.signer],
    ["채무자","지시 생성",pair.debtorRoles.instructor],["채무자","결재",pair.debtorRoles.approver],
    ["채무자","송금",pair.debtorRoles.payer],["채권자","회사 권한자",pair.creditor],
    ["채권자","서명자 A",pair.creditorRoles.signerA],["채권자","서명자 B",pair.creditorRoles.signerB],
    ["보관업자","감시자",pair.custodian]
  ];
  const roleRows = roles.map(([group,label,key])=>{
    const row = element("tr","");
    row.append(element("td",group),element("td",label),element("td",String(key)));
    el("roleRows").append(row);
    return row;
  });
  const renderState = () => {
    const elapsed = Math.floor((performance.now() - sampledAt) / 1000);
    const secondsLeft = Math.max(0, Number(pair.pauseUntil) - now - elapsed);
    el("pauseTime").textContent = secondsLeft ? "정지 종료까지 " + secondsLeft + "초" : "현재 정지 시간 없음";
    el("pauseMetric").textContent = Number(pair.pauseUntil) > now + elapsed ? "정지 중" : Number(pair.pausedAt) ? "해제 대기" : pair.active ? "활성" : "수락 대기";
    el("state").textContent = formatProtection(pair,now + elapsed);
    const connected = String(developmentKey?.publicKey ?? wallet?.publicKey);
    roles.forEach(([,label,key],i)=>{
      const text = String(key) === connected ? label + " · 연결한 지갑" : label;
      if (roleRows[i].cells[1].textContent !== text) roleRows[i].cells[1].textContent = text;
    });
  };
  renderState();
  countdown = setInterval(renderState, 1000);
}

async function loadSettlements(pairAddress) {
  const settlements = await conn.getProgramAccounts(new PublicKey(approvedProgram), { filters: [
    { memcmp: coder.memcmp("settlement") }, { memcmp: { offset:8, bytes:pairAddress } }
  ] });
  const entries = settlements.map(row => ({key:row.pubkey, account:coder.decode("settlement",row.account.data)})).sort((a,b)=>b.account.period-a.account.period);
  const accounts = entries.map(row=>row.account);
  const versions = new Array(entries.length);
  const active = entries.flatMap(({key,account},index) => {
    if (!account.currentVersion) return [];
    const number = Buffer.alloc(2);
    number.writeUInt16LE(account.currentVersion);
    const [address] = PublicKey.findProgramAddressSync([Buffer.from("version"),key.toBuffer(),number],new PublicKey(approvedProgram));
    return [{index,address}];
  });
  for (let i=0;i<active.length;i+=100) {
    const batch = active.slice(i,i+100);
    const infos = await conn.getMultipleAccountsInfo(batch.map(row=>row.address));
    infos.forEach((info,n)=>{
      if (!info || String(info.owner)!==approvedProgram) throw new Error("현재 명세 계정을 확인할 수 없습니다.");
      versions[batch[n].index] = coder.decode("version",info.data);
    });
  }
  showSettlements(accounts, pairAddress, versions);
  const periods = accounts.map(s => s.period);
  el("period").replaceChildren(...periods.map(p=>option(String(p),String(p))));
  const requested = Number(new URLSearchParams(location.search).get("period"));
  if (periods.includes(requested)) el("period").value = String(requested);
  const drill = el("period").closest("details");
  const showPeriod = () => {
    el("settlements").hidden = !periods.length || !drill.open;
    if (periods.length) el("ledger").href = "/?pair=" + encodeURIComponent(pairAddress) + "&period=" + encodeURIComponent(el("period").value);
    else el("ledger").removeAttribute("href");
    if (!el("settlements").hidden) el("settlements").src = el("ledger").href;
    else el("settlements").removeAttribute("src");
  };
  el("period").onchange = showPeriod;
  drill.ontoggle = showPeriod;
  showPeriod();
}

async function allowedNetwork() {
  if (config.idl.address !== approvedProgram) throw new Error("프로그램 ID가 다릅니다.");
  const genesis = await conn.getGenesisHash();
  network = clusterFor(genesis, config.rpc);
  el("network").textContent = "Solana · " + network;
  if (!["local","devnet"].includes(network)) throw new Error("로컬 체인과 devnet에서 사용할 수 있습니다.");
}

async function prepare(previousBlockhash) {
  await allowedNetwork();
  if (el("operation").value !== "return_unidentified") return prepareOperation(previousBlockhash);
  const { address, pair, records } = await pairState();
  const r = records.find(r => String(r.publicKey) === el("record").value);
  if (!r || r.account.returned) throw new Error("유효한 미반환 기록을 선택하세요.");
  if (records.filter(other => Buffer.from(other.account.evidence).equals(Buffer.from(r.account.evidence))).length !== 1) throw new Error("같은 증빙을 쓴 기록이 여러 개입니다.");
  const signature = el("receipt").value.trim();
  const original = await conn.getParsedTransaction(signature, { commitment: "finalized", maxSupportedTransactionVersion: 0 });
  const verified = await matchDeposit(original, signature, { source: String(r.account.source), vault: String(pair.vault), mint: String(pair.mint), amount: r.account.amount.toString(), evidence: r.account.evidence });
  const creditor = el("creditor").value;
  if (![pair.creditorRoles.signerA, pair.creditorRoles.signerB].some(key => String(key) === creditor)) throw new Error("현재 채권자 서명자를 선택하세요.");
  const accounts = { debtor_signer: pair.debtorRoles.signer, creditor_signer: creditor, pair: address, record: r.publicKey, mint: pair.mint, vault: pair.vault, destination: r.account.source };
  const wire = el("wire").value.trim();
  if (wire.length > 1644) throw new Error("내보낸 거래 크기를 확인하세요.");
  const imported = wire ? Transaction.from(Buffer.from(wire, "base64")) : null;
  const blockhash = previousBlockhash ?? imported?.recentBlockhash ?? (await conn.getLatestBlockhash("confirmed")).blockhash;
  if (!(await conn.isBlockhashValid(blockhash, "confirmed")).value) throw new Error("블록해시가 만료됐습니다. 거래 입력란을 비우고 처음부터 서명하세요.");
  const expected = refundTransaction(config.idl, accounts, blockhash);
  const tx = imported ?? expected;
  checkMessage(tx, expected);
  if (imported && (!tx.signature || tx.signatures[1]?.signature)) throw new Error("채무자의 첫 서명이 있는 거래를 넣으세요.");
  await simulateRefund(conn, tx, config.idl);
  const detail = ["return_unidentified", "프로그램  " + approvedProgram, "거래 쌍  " + address, "기록  " + r.publicKey,
    "원거래  " + signature, "입금 출발 = 기록 출처 = 반환 목적지  " + verified.source,
    "등록 수취 목록  " + (pair.payees.some(k => String(k) === verified.source) ? "포함" : "미포함 (기록 출처 반환)"),
    "입금 금고  " + verified.vault, "mint  " + verified.mint, "반환 수량 (최소 단위)  " + verified.amount,
    "명세 버전  해당 없음", "채무자 서명 및 수수료  " + accounts.debtor_signer, "채권자 서명  " + creditor].join("\n");
  return { tx, detail, signer: String(imported ? creditor : accounts.debtor_signer), last: !!imported };
}

async function review() {
  reviewed = await prepare();
  el("details").textContent = reviewed.detail + (reviewed.signer ? "\n이번 서명자  " + reviewed.signer : "");
  if (reviewed.exportOnly) { reviewed = null; el("status").textContent = "scripts/squads.mjs의 방식으로 금고 거래에 넣으세요."; return; }
  el("status").textContent = reviewed.last ? "서명하면 거래를 전송합니다." : "서명하면 다음 서명자에게 전달할 거래가 표시됩니다.";
}
async function sign() {
  const wallet = developmentKey ? { connect: async () => developmentKey, signTransaction: async tx => { tx.partialSign(developmentKey); return tx; } } : window.phantom?.solana ?? window.solana;
  if (!wallet?.signTransaction) throw new Error("브라우저 지갑을 연결하세요.");
  const { publicKey } = await wallet.connect();
  const checked = await prepare(reviewed.tx.recentBlockhash);
  checkMessage(checked.tx, reviewed.tx);
  if (checked.detail !== reviewed.detail || String(publicKey) !== checked.signer) throw new Error("현재 지갑과 확인 내용을 다시 확인하세요.");
  const message = checked.tx.serializeMessage();
  const signed = await wallet.signTransaction(checked.tx);
  if (!signed.serializeMessage().equals(message) || !signed.verifySignatures(false) || !signed.signatures.find(s => String(s.publicKey) === checked.signer)?.signature) throw new Error("지갑 서명을 확인할 수 없습니다.");
  if (checked.last) {
    el("status").textContent = "제출한 거래  " + await conn.sendRawTransaction(signed.serialize());
  } else {
    el("wire").value = signed.serialize({ requireAllSignatures: false }).toString("base64");
    el("status").textContent = "base64와 확인에 사용한 입력을 다음 서명자에게 전달하세요.";
  }
  reviewed = null;
}
function bind(id, run) {
  el(id).onclick = async () => {
    if (id !== "sign") reset();
    el("fields").disabled = true;
    el("sign").disabled = true;
    try { await run(); }
    catch (e) { reset(); el("status").textContent = e.message; }
    finally { el("fields").disabled = false; el("sign").disabled = !reviewed; }
  };
}
function template() {
  const name = el("operation").value;
  const generic = name !== "return_unidentified";
  el("formLabel").hidden = !generic;
  if (generic) el("form").value = JSON.stringify(actionTemplate(name, config.idl, defaults), null, 2);
  el("wire").value = "";
  reset();
}

async function fetchAccount(type, address) {
  const info = await conn.getAccountInfo(new PublicKey(address));
  if (!info?.owner.equals(new PublicKey(approvedProgram))) throw new Error("프로그램 소유 계정을 확인하세요.");
  return coder.decode(type, info.data);
}

async function prepareOperation(previousBlockhash) {
  const name = el("operation").value;
  const form = JSON.parse(el("form").value);
  const a = form.accounts;
  if (a.pair !== el("pair").value.trim()) throw new Error("선택한 거래 쌍과 명령의 거래 쌍이 다릅니다.");
  const pair = name === "create_pair" ? null : await fetchAccount("pair", a.pair);
  const extraNotes = [];
  let versionNumber = null;
  let amount = form.args.amount ?? null;
  let destination = a.destination || a.payee || form.args.account || null;
  if (a.instruction && name !== "create_instruction") {
    const instruction = await fetchAccount("payInstruction", a.instruction);
    amount = instruction.amount.toString();
    versionNumber = instruction.version;
  }
  if (a.version) {
    const version = await fetchAccount("version", a.version);
    versionNumber = version.number;
    destination ??= String(version.payee);
    if (name === "sign_statement") {
      extraNotes.push(...version.lines.map(l => l.note));
      amount = version.approvedTotal.toString();
    }
  }
  if (name === "record_unidentified") {
    const signature = el("receipt").value.trim();
    const evidence = await evidenceFor(signature);
    const { records } = await pairState();
    if (records.some(r => Buffer.from(r.account.evidence).equals(Buffer.from(evidence)))) throw new Error("이미 기록된 입금 증빙입니다.");
    await matchDeposit(await conn.getParsedTransaction(signature,{commitment:"finalized",maxSupportedTransactionVersion:0}), signature, {
      evidence, source:form.args.source, amount, mint:String(pair.mint), vault:String(pair.vault)
    });
    form.args.evidence = evidence;
    const index = Buffer.alloc(4);
    index.writeUInt32LE(pair.unidentifiedCount);
    a.record = String(PublicKey.findProgramAddressSync([Buffer.from("unidentified"),new PublicKey(a.pair).toBuffer(),index],new PublicKey(approvedProgram))[0]);
  }
  const ix = operationInstruction(name, config.idl, instructionCoder, form, extraNotes);
  const signers = ix.keys.filter(k=>k.isSigner).map(k=>String(k.pubkey));
  const detail = [name, "프로그램  " + approvedProgram, "금액 (최소 단위)  " + (amount ?? "해당 없음"),
    "수취 계정  " + (destination ?? "해당 없음"), "등록 여부  " + (destination && pair ? (pair.payees.some(k=>String(k)===destination) ? "등록" : "미등록") : "해당 없음"),
    "명세 버전  " + (versionNumber ?? "해당 없음"), "필요 서명  " + signers.join(", "),
    name === "record_unidentified" ? "원거래  " + el("receipt").value.trim() : "",
    JSON.stringify(form,null,2)].filter(Boolean).join("\n");
  if (squadsActions.includes(name)) return { exportOnly:true, detail:detail+"\nSquads 명령\n"+JSON.stringify({programId:approvedProgram,keys:ix.keys.map(k=>({...k,pubkey:String(k.pubkey)})),data:ix.data.toString("base64")},null,2) };
  const wire = el("wire").value.trim();
  if (wire.length > 1644) throw new Error("거래 크기를 확인하세요.");
  const imported = wire ? Transaction.from(Buffer.from(wire,"base64")) : null;
  const hash = previousBlockhash ?? imported?.recentBlockhash ?? (await conn.getLatestBlockhash("confirmed")).blockhash;
  if (!(await conn.isBlockhashValid(hash,{commitment:"confirmed"})).value) throw new Error("블록해시가 만료됐습니다. 처음부터 서명하세요.");
  const expected = operationTransaction(name,ix,hash);
  const tx = imported ?? expected;
  checkMessage(tx,expected);
  if (imported && !tx.signature) throw new Error("첫 서명이 없습니다.");
  const missing = tx.signatures.filter(s=>!s.signature);
  if (!missing.length) throw new Error("모든 서명이 이미 있습니다.");
  await simulateRefund(conn,tx,config.idl);
  return { tx, detail, signer:String(missing[0].publicKey), last:missing.length===1 };
}

for (const name of ["return_unidentified",...walletActions,...squadsActions]) {
  if (securityActions.has(name) === securityView) el("operation").add(option(name,name));
}
el("operation").onchange = template;
template();
el("keyFile").onchange = async () => {
  reset();
  developmentKey = null;
  try {
    await allowedNetwork();
    const file = el("keyFile").files[0];
    if (file) {
      if (file.size > 2048) throw new Error("키 파일 크기를 확인하세요.");
      developmentKey = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(await file.text())));
      el("status").textContent = "개발용 서명자  " + developmentKey.publicKey;
    }
  } catch(e) { el("status").textContent=e.message; }
  el("keyFile").value = "";
};
allowedNetwork().then(()=>{el("keyLabel").hidden=false;}).catch(()=>{if(el("network").textContent==="네트워크 확인 중") el("network").textContent="네트워크 확인 실패";});

function selectSection() {
  if (location.hash === "#evidence") evidence.open = true;
  const links = document.querySelectorAll("nav a");
  for (const link of links) {
    if (link.hash === (location.hash || "#overview")) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
}
window.addEventListener("hashchange", selectSection);
selectSection();

el("fields").oninput = reset;
el("pair").value = new URLSearchParams(location.search).get("pair") ?? "";
workspaceLinks(el("pair").value);
bind("load", load);
bind("connect", async () => {
  const wallet = window.phantom?.solana ?? window.solana;
  if (!wallet?.connect) throw new Error("브라우저 지갑을 확인하세요.");
  const {publicKey} = await wallet.connect();
  el("status").textContent = "연결한 지갑  " + publicKey;
});
bind("review", review);
bind("sign", sign);
if (el("pair").value) el("load").click();
