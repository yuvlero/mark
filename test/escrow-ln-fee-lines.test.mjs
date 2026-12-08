// Escrow Lightning funding and payout results carry the swap fee split (Satora / Agent Escrow markup / network).
// CLI (`mark escrow fund|approve`) and MCP (`escrow_fund|escrow_approve`) print the use-case result unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as uc from "../dist/src/core/usecases.js";
import { openCtx } from "../dist/src/core/context.js";
import { withNotice } from "../dist/src/mcp.js";
import { toJson } from "../dist/src/errors.js";
import { tmpHome, mockFetch, arkAddr } from "./mockApi.mjs";

const OTHER = "11".repeat(32); const URL_ = "https://escrow.test"; const INV = "lntbs50090n1testinvoice";
const FEES = { paySats: 4980, receiveSats: 4946, protocolFeeSats: 33, satoraFeeSats: 8, agentEscrowMarkupSats: 25, agentEscrowMarkupBps: 50, networkFeeSats: 1, totalFeeSats: 34 };
const deal = (c) => ({ id: "e1", state: "created", amountSats: 5000, deadline: new Date(Date.now() + 86400e3).toISOString(), address: arkAddr(5), buyerPubkey: c.pubkey, sellerPubkey: OTHER, arbiterPubkey: "22".repeat(32), proposals: [], terms: null });

test("fund result includes swapFees with Satora, Agent Escrow markup and network lines", async () => {
  tmpHome(); await uc.init("mutinynet"); let c0;
  const swaps = { name: "mock", createReceive: async () => ({ id: "sw1", invoice: INV, amountSats: 4946, status: "pending", fees: FEES }), get: async () => ({ id: "sw1", status: "pending" }) };
  const f = mockFetch({ "GET /escrows/e1": async () => [200, deal(c0)] });
  const c = await openCtx("mutinynet", { escrowUrl: URL_, fetchImpl: f, swapFactory: async () => swaps }); c0 = c;
  const r = await uc.fund(c, "e1");
  assert.deepEqual(r.swapFees, FEES);
  const cli = JSON.parse(toJson(r));
  assert.equal(cli.swapFees.satoraFeeSats, 8);
  assert.equal(cli.swapFees.agentEscrowMarkupSats, 25);
  assert.equal(cli.swapFees.networkFeeSats, 1);
  const mcp = withNotice(r, null);
  const body = JSON.parse(mcp.content[0].text);
  assert.deepEqual(body.swapFees, FEES);
});

test("payoutSwapView includes fees; CLI and MCP forward the approve result", () => {
  const view = uc.payoutSwapView({ id: "swp", fundAddress: arkAddr(3), fundAmountSats: 4946, fees: { ...FEES, paySats: 4946, receiveSats: 4886, protocolFeeSats: 40, satoraFeeSats: 15, networkFeeSats: 20, totalFeeSats: 60 } });
  assert.equal(view.fees.satoraFeeSats, 15);
  assert.equal(view.fees.agentEscrowMarkupSats, 25);
  assert.equal(view.fees.networkFeeSats, 20);
  const cli = fs.readFileSync(new URL("../dist/src/main.js", import.meta.url), "utf8");
  const mcp = fs.readFileSync(new URL("../dist/src/mcp.js", import.meta.url), "utf8");
  assert.ok(cli.includes("uc.fund(c, id"));
  assert.ok(cli.includes("out(await uc.approve("));
  assert.match(mcp, /uc\.fund\(/);
  assert.match(mcp, /uc\.approve\(c, id, a\)/);
  const ucsrc = fs.readFileSync(new URL("../dist/src/core/usecases.js", import.meta.url), "utf8");
  assert.match(ucsrc, /payoutSwap: payoutSwapView\(spec\.swap\)/);
});
