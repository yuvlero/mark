/** CLI usage checks (pure; tested without spawning). */
import { str as s } from "./util.js";
import { MarkError } from "./errors.js";
import { SWAP_FEE_ALL_ROUTES_NOTE, SWAP_FEE_PAID_NOTE, targetList as stableList, SWAP_SOURCES, SWAP_TARGETS, SWAP_STABLES, STABLE_FLAGS, STABLE_OR, PAYOUT_NETWORKS_TEXT, swapTarget, EVM_ADDRESS_RE } from "./swap/stable.js";
/** "usdc|usdt0|usdc-base": every --to payout, for usage text. */
const TARGET_FLAGS = Object.keys(SWAP_TARGETS).join("|");
export function parseArgs(argv: string[]) {
  const pos: string[] = []; const f: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) { const [k, v] = a.slice(2).split("="); if (v !== undefined) f[k] = v; else if (argv[i + 1] && !argv[i + 1].startsWith("--")) f[k] = argv[++i]; else f[k] = true; }
    else pos.push(a);
  }
  return { pos, f };
}
/** Per-subcommand usage, shown on a usage error. */
export const ESCROW_USAGE: Record<string, string> = {
  create: "mark escrow create --role buyer|seller --counterparty <xonly pubkey> --sats N --deadline <seconds|ISO> --title <short> --description <text> [--deliverable <text>] [--acceptance <criteria>] [--deliverable-sha256 <hex>] [--terms-file <json>] [--hash <sha256hex>] [--arbiter auto|manual] [--webhook url]",
  show: "mark escrow show <id> [--warn-hours N]", accept: "mark escrow accept <id> [--allow-counterparty-rule]",
  evidence: "mark escrow evidence <id> [--text \"...\" (alias --note)] [--sha256 <hex> | --file <path> (hashed locally, not uploaded)] [--url <https://...>]",
  fund: `mark escrow fund <id> [--wait] [--timeout <sec>] [--allow-counterparty-rule] [--switch-rail]   (Lightning invoice via a Satora swap) | mark escrow fund <id> --from usdc|usdt0|usdc-base [--wait] [--timeout <sec>] [--allow-counterparty-rule] [--switch-rail]   (fund with stablecoins: Satora swaps them into the deal's sats, paid to the escrow address; Mark shows the deposit address, exact amount and every fee; ${stableList(SWAP_STABLES)}; ${SWAP_FEE_PAID_NOTE}; --wait locks the deposit and claims the sats into the escrow) | mark escrow fund <id> --ark [--wait] [--timeout <sec>] [--switch-rail]   (direct Ark payment, no swap fee: prints the escrow address, the exact sats and the Arkade server; pay it in ONE payment from an Arkade wallet on that server. Bark / Second Ark wallets cannot pay it: use Lightning) | mark escrow fund <id> --resume-claim   (finish or retry the claim of an already paid funding swap into the escrow; never creates an invoice)`, status: "mark escrow status <id>", limits: "mark escrow limits [--sats N]   (also shows arkade: the Arkade server URL and key this escrow runs on)",
  quote: "mark escrow quote <id> [--path release|refund] [--dest <bolt11|lightning address> | --payout-stable usdc|usdt0|usdc-base]   (--payout-stable: preview a stablecoin payout: payee leg, swap and bridge fees, what arrives; nothing is created)", pending: "mark escrow pending [<id>]   (no id: all my deals)",
  approve: `mark escrow approve <id> [--payout-invoice <bolt11> | --payout-lnaddr <user@domain> | --payout-ark <ark address from an Arkade wallet on this escrow's Arkade server; NOT Bark/Second> | --payout-stable usdc|usdt0|usdc-base --payout-address <your 0x address>] [--kind release|refund] [--with counterparty|arbiter] [--preimage <hex>] [--wait] [--timeout <sec>]   (--payout-stable: paid out in stablecoins through a Satora swap (${stableList(SWAP_STABLES)}); claim them with mark escrow claim-payout <id> once the payout tx is out, or add --wait). --wait (any payout, including a co-sign) waits until the deal is released/refunded and the payout settles: Lightning invoice paid or Ark complete. For a stablecoin payout, only the Mark home that proposed it also claims the stablecoins; a co-signer is told to have the payee run claim-payout. A buyer who passes a payout and omits --kind is refused (KIND_REQUIRED). To refund, pass --kind refund (or mark escrow refund). To release, the seller proposes with a payout and the buyer co-signs with mark escrow approve <id> (no payout)`,
  dispute: "mark escrow dispute <id> [--reason \"...\"]", refund: "mark escrow refund <id> --payout-invoice <bolt11> | --payout-lnaddr <user@domain> | --payout-ark <Arkade address on this escrow's Arkade server; NOT Bark/Second> | --payout-stable usdc|usdt0|usdc-base --payout-address <your 0x address> [--with arbiter|counterparty] [--wait] [--timeout <sec>]",
  "refund-payout": "mark escrow refund-payout <id> [--to <ark address from an Arkade wallet on this escrow's Arkade server>]   (a Lightning or stablecoin payout swap that did not pay out, after its timelock)",
  "claim-payout": "mark escrow claim-payout <id> [--wait] [--timeout <sec>]   (stablecoin payout: claim the stablecoins to your --payout-address, gasless; --wait waits for the payout tx and Satora's side; safe to repeat)",
  messages: "mark escrow messages <id> [--since <cursor>]",
  message: "mark escrow message <id> --text \"...\" [--kind question|dispute|evidence|info] [--reply-to <messageId>]",
  inbox: "mark escrow inbox",
  invites: "mark escrow invites [--all] [--needs accept|fund|sign|any] [--state <state>] [--warn-hours N]",
};
/** `mark demo` (house-seller demo deal). */
export const DEMO_USAGE = "mark demo [--offer summary|research] [--url <https://...> | --text \"...\"] [--words N] [--focus ...] [--language ...] [--question \"...\"] [--scope ...] [--topic ...] [--yes] [--expect-sats N] [--wait] [--timeout <sec>] [--new]   (no --yes: preview only, nothing is created)";
export function checkDemoArgs(f: Record<string, string | boolean>) {
  const usage = (msg: string) => new MarkError("USAGE", `${msg}. usage: ${DEMO_USAGE}`, { usage: DEMO_USAGE });
  for (const k of ["yes", "wait", "new"]) if (f[k] !== undefined && f[k] !== true) return usage(`--${k} takes no value`);
  for (const [k, v] of Object.entries(f)) if (v === true && !["yes", "wait", "new", "json"].includes(k)) return usage(`--${k} needs a value`);
  for (const k of ["expect-sats", "timeout"]) if (f[k] !== undefined && !/^\d+$/.test(String(f[k]))) return usage(`--${k} must be a whole number`);
  return null;
}
/** `mark swap` (BTC <-> USDC / USDT0 on Arbitrum One or USDC on Base, via Satora; standalone, not tied to a deal). Key "create" is plain `mark swap` (`mark swap create` is the same). */
export const SWAP_USAGE: Record<string, string> = {
  quote: `mark swap quote [--from lightning|arkade] [--to ${TARGET_FLAGS}] --sats N | mark swap quote --from lightning --to arkade --sats N | mark swap quote --from arkade --to lightning (--sats N | --invoice <bolt11>) | mark swap quote --from ${STABLE_FLAGS} --to lightning|arkade (--amount <tokens> | --invoice <bolt11>)   (rate, fees: ${SWAP_FEE_ALL_ROUTES_NOTE}; live rates are in the quote; nothing is created)`,
  create: `mark swap [--from lightning|arkade] [--to ${TARGET_FLAGS}] --sats N --address <0x... on the payout network: ${PAYOUT_NETWORKS_TEXT}> [--yes] [--wait] [--timeout <sec>] | mark swap --from lightning --to arkade --sats N --address <ark address on https://arkade.computer> [--yes] [--wait] | mark swap --from arkade --to lightning --invoice <bolt11 with an amount> [--yes] [--wait] | mark swap --from ${STABLE_FLAGS} --to lightning --invoice <bolt11 with an amount> [--yes] [--wait] | mark swap --from ${STABLE_FLAGS} --to arkade --address <ark address on https://arkade.computer> --amount <tokens> [--yes] [--wait]   (no --yes: preview only, nothing is created. usdc and usdt0 pay out on Arbitrum One; usdc-base pays USDC on Base (bridged over Circle CCTP at claim). From a stablecoin: Mark shows a deposit address, the exact amount and the token; usdc and usdt0 are gasless, usdc-base also needs a little ETH on Base at the deposit address for gas (approve + CCTP burn; Mark checks it before signing). ${SWAP_FEE_ALL_ROUTES_NOTE}; live rates are in the quote)`,
  status: "mark swap status <id>",
  claim: "mark swap claim <id> [--wait] [--timeout <sec>]   (claim a paid swap's stablecoins to its address, or a Lightning-to-Arkade swap's Ark payout; --wait first waits for Satora to fund its side; Arkade-to-Lightning has nothing to claim (Satora pays the invoice); never funds a swap from a stablecoin (that is mark swap fund); safe to repeat)",
  fund: "mark swap fund <id> [--wait] [--timeout <sec>]   (swap from a stablecoin: once the deposit is at the deposit address, lock it into the swap, once; gasless from Arbitrum One; from USDC on Base Mark signs approve + CCTP burn on Base, paid in ETH on Base by the deposit address, and refuses with how much ETH is missing; run again after a burn to resume (no new burn); --wait waits for the deposit, then the payout)",
  routes: `mark swap routes   (every route Mark supports, including Lightning ↔ Arkade, with Satora's live min/max sats; read-only, nothing is created. ${SWAP_FEE_ALL_ROUTES_NOTE}; live pair rates are shown when Satora can be reached)`,
  refund: "mark swap refund <id> --to <ark address from an Arkade wallet on https://arkade.computer>   (Arkade-funded swap that did not pay out, after its timelock) | mark swap refund <id>   (swap from a stablecoin whose locked deposit did not pay out: back to the deposit address, gasless)",
  recover: "mark swap recover <id> --to <your 0x address>   (swap from a stablecoin: send the stablecoins at the deposit address to your address; needs a little ETH there for gas on the deposit network. USDC on Base after its burn: received as USDC on Arbitrum One at the same address, sponsored, no ETH)",
};
const SWAP_SUBS = ["quote", "create", "status", "claim", "fund", "refund", "recover", "routes"];
const SWAP_BTC = Object.keys(SWAP_SOURCES), SWAP_STABLE = [...SWAP_STABLES, "usdt"], SWAP_PAYOUT = [...Object.keys(SWAP_TARGETS), "usdt"];
/** `mark swap ...` usage checks before any key or network access. */
export function checkSwapArgs(sub: string | undefined, id: string | undefined, f: Record<string, string | boolean>) {
  const key = sub ?? "create";
  const usage = (msg: string) => new MarkError("USAGE", `${msg}. usage: ${SWAP_USAGE[key] ?? Object.values(SWAP_USAGE).join(" | ")}`, { usage: SWAP_USAGE[key] ?? SWAP_USAGE });
  if (sub !== undefined && !SWAP_SUBS.includes(sub)) return usage(`unknown swap subcommand '${sub}' (one of: ${SWAP_SUBS.join(", ")}; none = create)`);
  const waits = ["create", "claim", "fund"];
  for (const k of ["yes", "wait"]) { if (f[k] !== undefined && f[k] !== true) return usage(`--${k} takes no value`); if (f[k] !== undefined && !(key === "create" || (k === "wait" && waits.includes(key)))) return usage(k === "wait" ? "--wait is only for mark swap (create), mark swap claim and mark swap fund" : "--yes is only for mark swap (create)"); }
  for (const [k, v] of Object.entries(f)) if (v === true && !["yes", "wait", "json"].includes(k)) return usage(`--${k} needs a value`);
  if (f.timeout !== undefined && !/^\d+$/.test(String(f.timeout))) return usage("--timeout must be a whole number of seconds");
  if (f.timeout !== undefined && !waits.includes(key)) return usage("--timeout is only for mark swap (create), mark swap claim and mark swap fund");
  const priced = key === "create" || key === "quote";
  const lc = (k: string) => f[k] !== undefined ? String(f[k]).toLowerCase() : "";
  const from = lc("from"), to = lc("to");
  if (!priced) for (const k of ["from", "address", "sats", "amount", "invoice", ...(key === "refund" || key === "recover" ? [] : ["to"])]) if (f[k] !== undefined) return usage(`--${k} is only for mark swap and mark swap quote`);
  if (f.from !== undefined && ![...SWAP_BTC, ...SWAP_STABLE].includes(from)) return usage(`--from must be ${[...SWAP_BTC, ...SWAP_STABLES].join(", ")}`);
  const rev = priced && SWAP_STABLE.includes(from);
  if (priced && rev) {
    if (f.to !== undefined && !SWAP_BTC.includes(to)) return usage(`--to must be ${SWAP_BTC.join(" or ")} when --from is a stablecoin`);
    if (f.sats !== undefined) return usage("--sats is for swaps from BTC; from a stablecoin use --amount <tokens> (or --invoice for a Lightning payout)");
    if (f.amount !== undefined && !/^\d+(\.\d+)?$/.test(String(f.amount))) return usage("--amount must be a token amount like 1.5");
    const ln = (to || "lightning") === "lightning";
    if (f.invoice !== undefined && !ln) return usage("--invoice is only for --to lightning");
    if (ln && f.address !== undefined) return usage("--to lightning takes --invoice <bolt11>, not --address (Lightning addresses are not supported for this direction)");
    if (f.invoice !== undefined && f.amount !== undefined) return usage("--invoice fixes the payout: do not add --amount");
    if (f.invoice === undefined && f.amount === undefined) return usage(ln ? (key === "create" ? "--invoice <bolt11> is required" : "--invoice <bolt11> or --amount <tokens> is required") : "--amount <tokens> is required");
    if (key === "create" && ln && f.invoice === undefined) return usage("--invoice <bolt11 with an amount> is required (Satora pays exactly that invoice)");
    if (key === "create" && !ln && !s(f.address)) return usage("--address <ark address> is required");
  } else if (priced) {
    if (!from && SWAP_BTC.includes(to)) {
      return usage(`--to ${to} needs --from lightning or arkade (a Lightning ↔ Arkade swap) or --from ${STABLE_OR}`);
    }
    if (SWAP_BTC.includes(from) && SWAP_BTC.includes(to)) {
      if (from === to) return usage(`--from and --to cannot both be ${from}`);
      if (f.amount !== undefined) return usage(`--amount is only for swaps from a stablecoin (--from ${STABLE_FLAGS})`);
      if (to === "lightning") {
        if (f.address !== undefined) return usage("--to lightning takes --invoice <bolt11>, not --address (Lightning addresses are not supported for this direction)");
        if (f.invoice !== undefined && f.sats !== undefined) return usage("--invoice pins the Lightning payout: do not add --sats (the quote shows how many sats to send)");
        if (f.invoice === undefined && f.sats === undefined) return usage(key === "create" ? "--invoice <bolt11 with an amount> is required" : "--sats N or --invoice <bolt11> is required");
        if (key === "create" && f.invoice === undefined) return usage("--invoice <bolt11 with an amount> is required (Satora pays exactly that invoice)");
        if (f.sats !== undefined && !/^\d+$/.test(String(f.sats))) return usage("--sats must be a whole number of sats");
      } else {
        if (f.invoice !== undefined) return usage("--invoice is only for --to lightning");
        if (f.sats === undefined) return usage("--sats is required");
        if (!/^\d+$/.test(String(f.sats))) return usage("--sats must be a whole number of sats");
        if (key === "create" && !s(f.address)) return usage("--address <ark address from an Arkade wallet on https://arkade.computer> is required");
      }
    } else {
      if (f.to !== undefined && !SWAP_PAYOUT.includes(to)) return usage(SWAP_BTC.includes(to) ? `--to ${to} needs --from lightning or arkade (a Lightning ↔ Arkade swap) or --from ${STABLE_OR}` : `--to must be ${Object.keys(SWAP_TARGETS).join(", ")}`);
      for (const k of ["amount", "invoice"]) if (f[k] !== undefined) return usage(`--${k} is only for swaps from a stablecoin (--from ${STABLE_FLAGS}) or, for --invoice, --from arkade --to lightning`);
      if (f.sats === undefined) return usage("--sats is required");
      if (!/^\d+$/.test(String(f.sats))) return usage("--sats must be a whole number of sats");
      if (key === "create" && !s(f.address)) return usage(`--address <your 0x address on ${SWAP_TARGETS[swapTarget(to || undefined)].network}> is required`);
    }
  }
  if (["status", "claim", "fund", "refund", "recover"].includes(key) && !id) return usage("swap id required");
  if (key === "recover" && !s(f.to)) return usage("--to <your 0x address> is required");
  return null;
}
const NEEDS_ID = new Set(["show", "accept", "evidence", "fund", "status", "quote", "approve", "dispute", "refund", "refund-payout", "claim-payout", "messages", "message"]);
/** Usage checks before any network/keystore access: unknown subcommand, missing id, missing/ambiguous flags. */
export function checkEscrowArgs(sub: string | undefined, id: string | undefined, f: Record<string, string | boolean>) {
  const usage = (msg: string) => new MarkError("USAGE", `${msg}. usage: ${ESCROW_USAGE[sub!] ?? Object.values(ESCROW_USAGE).join(" | ")}`, { usage: sub && ESCROW_USAGE[sub] ? ESCROW_USAGE[sub] : ESCROW_USAGE });
  if (!sub || !ESCROW_USAGE[sub]) return usage(sub ? `unknown escrow subcommand '${sub}' (one of: ${Object.keys(ESCROW_USAGE).join(", ")})` : "escrow subcommand required");
  if (NEEDS_ID.has(sub) && !id) return usage("escrow id required");
  for (const [k, v] of Object.entries(f)) if (v === true && !["wait", "json", "all", "allow-counterparty-rule", "resume-claim", "ark", "switch-rail"].includes(k)) return usage(`--${k} needs a value`);
  if (sub === "create") { const miss = ["role", "counterparty", "sats", "deadline"].filter((k) => !s(f[k])); if (miss.length) return usage(`missing ${miss.map((k) => "--" + k).join(", ")}`); if (!/^\d+$/.test(s(f.sats)!)) return usage("--sats must be a whole number of sats"); }
  if (sub === "limits" && f.sats !== undefined && !/^\d+$/.test(String(f.sats))) return usage("--sats must be a whole number of sats");
  if (sub === "evidence") { if (s(f.text) && s(f.note) && s(f.text) !== s(f.note)) return usage("pass --text or --note, not both"); if (!s(f.text) && !s(f.note) && !s(f.file)) return usage("evidence text required (--text or --note), or --file <path>"); }
  if (sub === "message" && !s(f.text) && !s(f.note)) return usage("message text required (--text)");
  if (sub === "message" && f.kind !== undefined && !["question", "dispute", "evidence", "info"].includes(String(f.kind))) return usage("--kind must be question|dispute|evidence|info");
  if (sub === "invites" && f.needs !== undefined && !["accept", "fund", "sign", "any"].includes(String(f.needs))) return usage("--needs must be accept|fund|sign|any");
  if (f["warn-hours"] !== undefined) {
    if (sub !== "invites" && sub !== "show") return usage("--warn-hours is only for escrow invites and escrow show");
    const n = Number(f["warn-hours"]); if (!Number.isFinite(n) || n <= 0) return usage("--warn-hours must be a positive number of hours");
  }
  if (sub === "messages" && f.since !== undefined && !/^\d+$/.test(String(f.since))) return usage("--since must be a cursor (integer)");
  if (f["resume-claim"] !== undefined && sub !== "fund") return usage("--resume-claim is only for escrow fund");
  if (sub === "fund" && f["resume-claim"] !== undefined && f["resume-claim"] !== true) return usage("--resume-claim takes no value");
  if (sub === "fund" && f["resume-claim"] === true && f.wait !== undefined) return usage("--resume-claim does not wait: run it without --wait");
  for (const k of ["ark", "switch-rail"]) {
    if (f[k] !== undefined && sub !== "fund") return usage(`--${k} is only for escrow fund`);
    if (sub === "fund" && f[k] !== undefined && f[k] !== true) return usage(`--${k} takes no value (put the escrow id before it: mark escrow fund <id> --${k})`);
  }
  if (sub === "fund" && f.ark === true && f["resume-claim"] !== undefined) return usage("--resume-claim is for a Lightning funding swap, not --ark");
  if (sub === "quote" && f.path !== undefined && f.path !== "release" && f.path !== "refund") return usage("--path must be release or refund");
  // stablecoins at the escrow's edges (fund --from, approve/refund --payout-stable, quote --payout-stable, claim-payout)
  const lc = (k: string) => String(f[k]).toLowerCase();
  if (f.from !== undefined) {
    if (sub !== "fund") return usage("--from is only for escrow fund (fund with stablecoins)");
    if (!SWAP_STABLE.includes(lc("from"))) return usage(`--from must be ${STABLE_FLAGS}`);
    if (f.ark !== undefined) return usage("--from (stablecoins) and --ark are two different funding rails: pick one");
    if (f["resume-claim"] !== undefined) return usage("--resume-claim is for a Lightning funding swap; with --from run --wait to claim");
  }
  if (f["payout-stable"] !== undefined) {
    if (!["approve", "refund", "quote"].includes(sub)) return usage("--payout-stable is only for escrow approve, refund and quote");
    if (!SWAP_STABLE.includes(lc("payout-stable"))) return usage(`--payout-stable must be ${STABLE_FLAGS}`);
    const other = ["payout-invoice", "payout-lnaddr", "payout-ark", "dest"].find((k) => f[k] !== undefined);
    if (other) return usage(`--payout-stable and --${other} are two different payouts: pick one`);
    if (sub !== "quote" && !s(f["payout-address"])) return usage("--payout-stable needs --payout-address <your 0x address>");
  }
  if (f["payout-address"] !== undefined) {
    if (sub !== "approve" && sub !== "refund") return usage("--payout-address is only for escrow approve and refund, with --payout-stable");
    if (f["payout-stable"] === undefined) return usage("--payout-address goes with --payout-stable usdc|usdt0|usdc-base");
    if (!EVM_ADDRESS_RE.test(String(f["payout-address"]).trim())) return usage("--payout-address must be an EVM address (0x followed by 40 hex characters)");
  }
  if (f.timeout !== undefined && !/^\d+$/.test(String(f.timeout))) return usage("--timeout must be a whole number of seconds");
  if (sub === "claim-payout") for (const k of Object.keys(f)) if (!["wait", "timeout", "json", "network", "escrow-url", "arbiter-pubkey"].includes(k)) return usage(`--${k} is not an option of escrow claim-payout`);
  return null;
}

/** `--help` / `-h` / `help` after a command: that command's usage (the CLI prints it, exit 0) before any check, key or network
 *  access. `mark escrow --help fund` (the flag took the word as its value) also works. null: not a help request, or no command
 *  (plain `mark` / `mark --help` print the full usage and quickstart). */

/** mark offer create|show|take|cancel: shareable one-deal links (auto-bind, single taker). */
export const OFFER_USAGE: Record<string, string> = {
  create: 'mark offer create --role buyer|seller --amount <sats> --terms "<text>" [--title T] [--expires 24h|7d] [--deadline 7d]   (share the returned url; the first taker binds a normal 2-of-3 escrow. --sats is an alias of --amount; --description is an alias of --terms)',
  show: "mark offer show <code|url>   (bare 10-character code or a full https://agentescrow.to/o/<code> link)",
  take: "mark offer take <code|url>   (first valid taker wins; you cannot take your own offer; prints the new escrowId)",
  cancel: "mark offer cancel <code|url>   (creator only; open offers only)",
};
const OFFER_CREATE_FLAGS = new Set(["role", "amount", "sats", "terms", "title", "description", "deliverable", "acceptance", "terms-file", "expires", "deadline", "json", "network", "escrow-url", "arbiter-pubkey"]);
const OFFER_SHOW_FLAGS = new Set(["json", "network", "escrow-url", "arbiter-pubkey"]);
export function checkOfferArgs(sub: string | undefined, ref: string | undefined, f: Record<string, string | boolean>): MarkError | null {
  const usage = (msg: string) => new MarkError("USAGE", `${msg}. usage: ${OFFER_USAGE[sub!] ?? Object.values(OFFER_USAGE).join(" | ")}`, { usage: sub && OFFER_USAGE[sub] ? OFFER_USAGE[sub] : OFFER_USAGE });
  if (!sub || !OFFER_USAGE[sub]) return usage(sub ? `unknown offer subcommand '${sub}' (one of: ${Object.keys(OFFER_USAGE).join(", ")})` : "offer subcommand required");
  if (sub === "create") {
    for (const k of Object.keys(f)) if (!OFFER_CREATE_FLAGS.has(k)) return usage(`--${k} is not an option of offer create`);
    for (const k of ["role", "amount", "sats", "terms", "title", "description", "deliverable", "acceptance", "terms-file", "expires", "deadline"]) if (f[k] === true) return usage(`--${k} needs a value`);
    if (!f.role) return usage("--role buyer or --role seller is required");
    if (f.amount === undefined && f.sats === undefined) return usage("--amount <sats> is required (--sats is an alias)");
    if (f.amount !== undefined && f.sats !== undefined && String(f.amount) !== String(f.sats)) return usage("give the amount once: --amount or --sats, not both");
    if (f.terms !== undefined && f.description !== undefined && String(f.terms) !== String(f.description)) return usage("give the terms once: --terms or --description, not both");
    if (f.terms === undefined && f.description === undefined && f["terms-file"] === undefined) return usage('--terms "<text>" is required');
    return null;
  }
  for (const k of Object.keys(f)) if (!OFFER_SHOW_FLAGS.has(k)) return usage(`--${k} is not an option of offer ${sub}`);
  if (!ref) return usage("offer code or https://agentescrow.to/o/<code> URL required");
  return null;
}

/** mark feedback: bug reports, feedback and feature requests to the escrow server (POST /feedback). */
export const FEEDBACK_USAGE = 'mark feedback "<message>" [--type bug|feedback|feature] [--command "<the mark command>"] [--error-code <CODE>] [--contact <handle, npub or email for a reply>] [--no-meta] [--server <escrow URL>]   (or --message "<text>"; sends a bug report or feedback to the Agent Escrow team: the message, the fields you give and, unless --no-meta, Mark\'s version, the Node version and the platform. Never keys, wallet, balances or deal data; max 2000 characters)';
const FEEDBACK_FLAGS = new Set(["message", "type", "command", "error-code", "contact", "no-meta", "server", "json", "network", "escrow-url"]);
const FEEDBACK_BOOL = ["no-meta", "json"];
/** Parsed `mark feedback` arguments, or a USAGE error. A boolean flag written before the message (`--no-meta "text"`) keeps the text as the message. */
export function feedbackArgs(pos: string[], f: Record<string, string | boolean>): { message?: string; type?: string; command?: string; errorCode?: string; contact?: string; includeMeta: boolean; server?: string } | MarkError {
  for (const k of Object.keys(f)) if (!FEEDBACK_FLAGS.has(k)) return new MarkError("USAGE", `--${k} is not an option of mark feedback. ${FEEDBACK_USAGE}`);
  const words = pos.slice(1);
  for (const k of FEEDBACK_BOOL) if (typeof f[k] === "string") { if (!["true", "false"].includes(f[k] as string)) words.unshift(f[k] as string); f[k] = f[k] !== "false"; }
  for (const k of ["message", "type", "command", "error-code", "contact", "server"]) if (f[k] === true) return new MarkError("USAGE", `--${k} needs a value. ${FEEDBACK_USAGE}`);
  const positional = words.length ? words.join(" ") : undefined;
  if (positional !== undefined && f.message !== undefined) return new MarkError("USAGE", `give the message once: as text or with --message, not both. ${FEEDBACK_USAGE}`);
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  return { message: positional ?? str(f.message), type: str(f.type), command: str(f.command), errorCode: str(f["error-code"]), contact: str(f.contact), includeMeta: f["no-meta"] !== true, server: str(f.server) };
}
export function helpFor(pos: string[], f: Record<string, string | boolean>, mainUsage: string): { usage: unknown } | null {
  const word = typeof f.help === "string" ? f.help : undefined;
  if (!pos[0] || (f.help === undefined && !pos.includes("-h") && pos[1] !== "help")) return null;
  if (pos[0] === "demo") return { usage: DEMO_USAGE };
  if (pos[0] === "escrow") { const sub = [pos[1], word].find((x) => x && x !== "help" && x !== "-h" && Object.hasOwn(ESCROW_USAGE, x)); return { usage: sub ? ESCROW_USAGE[sub] : ESCROW_USAGE }; }
  if (pos[0] === "swap") { const sub = [pos[1], word].find((x) => x && x !== "help" && x !== "-h" && Object.hasOwn(SWAP_USAGE, x)); return { usage: sub ? SWAP_USAGE[sub] : SWAP_USAGE }; }
  if (pos[0] === "reputation") return { usage: "mark reputation <pubkey>  (64-hex x-only key; public aggregates from the escrow server)" };
  if (pos[0] === "feedback") return { usage: FEEDBACK_USAGE };
  if (pos[0] === "offer") { const sub = [pos[1], word].find((x) => x && x !== "help" && x !== "-h" && Object.hasOwn(OFFER_USAGE, x)); return { usage: sub ? OFFER_USAGE[sub] : OFFER_USAGE }; }
  return { usage: mainUsage };
}
