/** CLI adapter (entry: cli.ts runs the Node version check first): parse argv -> core use-case -> JSON on stdout. No business logic here. */
import readline from "node:readline";
import fs from "node:fs";
import { normalizeNetwork, dataDir } from "./config.js";
import { str as s } from "./util.js";
import { MarkError, errorJson, toJson } from "./errors.js";
import { openCtx as openCtx_, type Ctx, type CtxOptions } from "./core/context.js";
import { updateNotice } from "./core/clientVersion.js";
import type { NetworkName } from "./config.js";
import * as uc from "./core/usecases.js";
import * as es from "./core/escrowStable.js";
import { checkEscrowArgs, checkDemoArgs, checkSwapArgs, checkOfferArgs, parseArgs, helpFor, feedbackArgs } from "./cliArgs.js";
import { submitFeedback, feedbackServer } from "./core/feedback.js";
import * as of from "./core/offers.js";
import * as sw from "./core/swap.js";
import { mk, firstDealNext } from "./invocation.js";
import { walletFile } from "./crypto/keystore.js";
import { RECOMMENDED_WALLET } from "./wallet.js";
/** Optional numeric flag: undefined when absent. */
const optNum = (v: unknown) => (v !== undefined ? Number(v) : undefined);
/** --allow-counterparty-rule, bare or =true. */
const allowRule = (f: Record<string, unknown>) => f["allow-counterparty-rule"] === true || f["allow-counterparty-rule"] === "true";
export { parseArgs };

/** The context the command opened (if any): after the command, its escrow server's version policy decides the update notice. */
let ctx: Ctx | undefined;
const openCtx = async (n: NetworkName, o: CtxOptions) => (ctx = await openCtx_(n, o));
const out = (o: unknown) => process.stdout.write(toJson(o) + "\n");
const payout = (f: Record<string, unknown>) => ({ payoutInvoice: s(f["payout-invoice"]), payoutLnaddr: s(f["payout-lnaddr"]), payoutArk: s(f["payout-ark"]), payoutStable: s(f["payout-stable"]), payoutAddress: s(f["payout-address"]),
  wait: f.wait === true, ...(f.timeout !== undefined ? { timeoutSec: Number(f.timeout) } : {}) });
/** Terms from --terms-file <json> then per-field flags (flags win). */
function termsFrom(f: Record<string, string | boolean>): uc.TermsInput {
  let base: any = {};
  if (s(f["terms-file"])) { try { base = JSON.parse(fs.readFileSync(s(f["terms-file"])!, "utf8")); } catch (e: any) { throw new MarkError("BAD_TERMS", `cannot read --terms-file: ${e.message}`); } }
  const t: any = { ...base };
  for (const [flag, k] of [["title", "title"], ["description", "description"], ["deliverable", "deliverable"], ["acceptance", "acceptance"], ["deliverable-sha256", "deliverableSha256"]]) if (s(f[flag]) !== undefined) t[k] = s(f[flag]);
  return t;
}
const USAGE = "mark <init|pubkey|demo|reputation <pubkey>|feedback \"<message>\"|backup|mcp|swap [quote|routes|create|status|claim|fund|refund|recover]|offer create|show|take|cancel|escrow create|show|accept|evidence|fund|limits|quote|status|pending|approve|dispute|refund|refund-payout|claim-payout|messages|message|inbox|invites> [--network bitcoin|mutinynet] [--escrow-url URL] [--arbiter-pubkey HEX]";
/** `mark` with no args: usage (unchanged keys) plus a short "what you can do now". */
function quickstart(network: ReturnType<typeof normalizeNetwork>) {
  let firstRun = true; try { firstRun = !fs.existsSync(walletFile(dataDir(network))); } catch { /* keep true */ }
  return { firstRun, steps: [
    `1. ${mk()} init: create this agent's key (any command also does it on first use); ${mk()} pubkey prints it for counterparties`,
    `2. ${mk()} demo: preview one real deal with the house seller agent (a small paid task under 3,300 sats, e.g. a web page summary; delivery takes minutes to an hour); nothing is created without --yes`,
    `3. docs: https://github.com/yuvlero/mark#readme and the agent skill https://agentescrow.to/skill.md; as an MCP server: ${mk()} mcp` ],
    noWallet: `No wallet yet? We recommend ${RECOMMENDED_WALLET.name} to pay funding invoices and receive payouts over Lightning: ${RECOMMENDED_WALLET.docs}`,
    recommendedWallet: RECOMMENDED_WALLET };
}
async function main(): Promise<"keep" | void> {
  const { pos, f } = parseArgs(process.argv.slice(2));
  const help = helpFor(pos, f, USAGE); if (help) return void out(help);
  const network = normalizeNetwork(s(f.network)); const escrowUrl = s(f["escrow-url"]); const arbiterPubkey = s(f["arbiter-pubkey"]);
  switch (pos[0]) {
    case "init": return void out({ ...(await uc.init(network, { escrowUrl })), next: firstDealNext() });
    case "pubkey": return void out({ ...uc.pubkey(await openCtx_(network, { escrowUrl, arbiterPubkey })), next: firstDealNext() }); // local only: no version check request
    case "reputation": {
      if (!pos[1]) throw new MarkError("USAGE", "mark reputation <pubkey>  (64-hex x-only key; public aggregates from the escrow server)");
      return void out(await uc.reputation(await openCtx(network, { escrowUrl, arbiterPubkey }), String(pos[1])));
    }
    case "feedback": {
      // no key or wallet is opened or created: only the escrow server URL is resolved (config escrowUrl / MARK_ESCROW_URL)
      const a = feedbackArgs(pos, f); if (a instanceof MarkError) throw a;
      return void out(await submitFeedback({ ...a, serverUrl: feedbackServer(network, { server: a.server, escrowUrl }) }));
    }
    case "backup": {
      const phrase = uc.revealBackupPhrase(network, !!process.stdout.isTTY && !!process.stdin.isTTY && !f.json);
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      const ans: string = await new Promise((r) => rl.question("Show backup phrase on screen? Type 'yes': ", r)); rl.close();
      process.stdout.write(ans.trim() === "yes" ? `\n${phrase}\n\nWrite it down offline. Clear your terminal scrollback.\n` : "aborted\n"); return;
    }
    case "demo": {
      const bad = checkDemoArgs(f); if (bad) throw bad;
      const fields = Object.fromEntries(Object.entries(uc.DEMO_INPUT_KEYS).map(([flag, key]) => [key, s(f[flag])]));
      return void out(await uc.demo(await openCtx(network, { escrowUrl, arbiterPubkey }), { offer: s(f.offer), topic: s(f.topic), fields, confirm: f.yes === true, expectSats: f["expect-sats"] !== undefined ? Number(f["expect-sats"]) : undefined,
        wait: f.wait === true, fresh: f.new === true, timeoutSec: optNum(f.timeout), onProgress: out }));
    }
    case "swap": {
      // standalone: no escrow server call (openCtx_ skips the version-policy check), only Satora
      const bad = checkSwapArgs(pos[1], pos[2], f); if (bad) throw bad;
      const c = await openCtx_(network, { escrowUrl, arbiterPubkey }); const id = String(pos[2] ?? "");
      const swapIn = { from: s(f.from), to: s(f.to), sats: s(f.sats), amount: s(f.amount), invoice: s(f.invoice), address: s(f.address) };
      switch (pos[1]) {
        case "quote": return void out(await sw.swapQuote(c, swapIn));
        case "routes": return void out(await sw.swapRoutes(c));
        case "status": return void out(await sw.swapStatus(c, id));
        case "claim": return void out(await sw.swapClaim(c, id, { wait: f.wait === true, timeoutSec: optNum(f.timeout) }));
        case "fund": return void out(await sw.swapFund(c, id, { wait: f.wait === true, timeoutSec: optNum(f.timeout) }));
        case "refund": return void out(await sw.swapRefund(c, id, s(f.to)));
        case "recover": return void out(await sw.swapRecover(c, id, s(f.to)));
      } // plain `mark swap` or `mark swap create`
      return void out(await sw.swapRun(c, { ...swapIn, confirm: f.yes === true, wait: f.wait === true,
        timeoutSec: optNum(f.timeout), onProgress: out }));
    }
    case "offer": {
      const bad = checkOfferArgs(pos[1], pos[2], f); if (bad) throw bad;
      const c = await openCtx(network, { escrowUrl, arbiterPubkey });
      const terms = termsFrom(f);
      switch (pos[1]) {
        case "create": return void out(await of.offerCreate(c, { role: String(s(f.role)), amount: Number(f.amount ?? f.sats), terms, title: s(f.title), description: s(f.description) ?? s(f.terms), expires: s(f.expires), deadline: s(f.deadline) }));
        case "show": return void out(await of.offerShow(c, String(pos[2])));
        case "take": return void out(await of.offerTake(c, String(pos[2])));
        case "cancel": return void out(await of.offerCancel(c, String(pos[2])));
      }
      throw new MarkError("USAGE", USAGE);
    }
    case "mcp": { const { runMcp } = await import("./mcp.js"); await runMcp(network, { escrowUrl, arbiterPubkey }); return "keep"; }
    case "escrow": {
      const id = pos[2] as string; const bad = checkEscrowArgs(pos[1], id, f); if (bad) throw bad;
      const c = await openCtx(network, { escrowUrl, arbiterPubkey });
      switch (pos[1]) {
        case "create": {
          return void out(await uc.create(c, { role: uc.requireRole(s(f.role)), counterparty: s(f.counterparty)!, sats: Number(f.sats), deadline: s(f.deadline)!, hash: s(f.hash), arbiterMode: s(f.arbiter) as any, webhookUrl: s(f.webhook), terms: termsFrom(f) }));
        }
        case "show": return void out(await uc.show(c, id, { warnHours: s(f["warn-hours"]) }));
        case "accept": return void out(await uc.accept(c, id, { allowCounterpartyRule: allowRule(f) }));
        case "evidence": return void out(await uc.addEvidence(c, id, { text: s(f.text) ?? s(f.note), sha256: s(f.sha256), url: s(f.url), file: s(f.file) }));
        case "fund": if (s(f.from)) return void out(await es.fundStable(c, id, { from: s(f.from)!, wait: !!f.wait, timeoutSec: f.timeout !== undefined ? Number(f.timeout) : undefined, onInstructions: out, switchRail: f["switch-rail"] === true, allowCounterpartyRule: allowRule(f) }));
          if (f.ark === true) return void out(await uc.fundArk(c, id, { wait: !!f.wait, timeoutSec: Number(f.timeout || 900), onInstructions: out, switchRail: f["switch-rail"] === true, allowCounterpartyRule: allowRule(f) }));
          return void out(await uc.fund(c, id, { switchRail: f["switch-rail"] === true, wait: !!f.wait, resumeClaim: f["resume-claim"] === true, timeoutSec: Number(f.timeout || 900), onInvoice: out, allowCounterpartyRule: allowRule(f) }));
        case "status": return void out(await uc.status(c, id));
        case "limits": return void out(await uc.limits(c, optNum(f.sats)));
        case "quote": return void out(s(f["payout-stable"]) ? await es.quoteStablePayout(c, id, uc.requireKind(s(f.path), "release"), s(f["payout-stable"])!) : await uc.quote(c, id, uc.requireKind(s(f.path), "release"), s(f.dest)));
        case "pending": return void out(id ? await uc.pending(c, id) : await uc.pendingAll(c));
        case "approve": return void out(await uc.approve(c, id, { kind: s(f.kind) as any, with: s(f.with) as any, preimage: s(f.preimage), ...payout(f) }));
        case "dispute": return void out(await uc.dispute(c, id, s(f.reason)));
        case "refund": return void out(await uc.refund(c, id, { with: s(f.with) as any, ...payout(f) }));
        case "messages": return void out(await uc.messages(c, id, optNum(f.since)));
        case "message": return void out(await uc.postMessage(c, id, { text: s(f.text) ?? s(f.note), kind: s(f.kind), replyTo: s(f["reply-to"]) }));
        case "inbox": return void out(await uc.inbox(c));
        case "invites": return void out(await uc.invites(c, { all: !!f.all, needs: s(f.needs), state: s(f.state), warnHours: s(f["warn-hours"]) }));
        case "refund-payout": return void out(await uc.refundPayout(c, id, s(f.to)));
        case "claim-payout": return void out(await es.claimPayout(c, id, { wait: f.wait === true, timeoutSec: f.timeout !== undefined ? Number(f.timeout) : undefined }));
      }
      throw new MarkError("USAGE", USAGE);
    }
    default: out({ usage: USAGE, defaultNetwork: normalizeNetwork(), quickstart: quickstart(network), next: firstDealNext() });
  }
}

/** Soft "update available" line on stderr (stdout stays pure JSON). After a connection error only the cached policy is used. */
async function notice(e?: unknown) {
  const code = (e as any)?.code;
  if (code === "UPGRADE_REQUIRED") { process.stderr.write(`mark: ${(e as Error).message}\n`); return; }
  if (!ctx) return;
  const n = await updateNotice(ctx, { fetch: !["ESCROW_UNREACHABLE", "ESCROW_URL_MISSING", "ESCROW_BAD_RESPONSE"].includes(code) });
  if (n) process.stderr.write(`mark: ${n}\n`);
}
main().then(async (r) => { if (r !== "keep") { await notice(); process.exit(0); } })
  .catch(async (e) => { process.stdout.write(JSON.stringify(errorJson(e)) + "\n"); await notice(e); process.exit(1); });
