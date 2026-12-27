// settlementBasis surfaced by escrow show/status only as a documented value on a paid-out deal.
import test from "node:test"; import assert from "node:assert/strict";
import { schnorr } from "@noble/curves/secp256k1.js"; import { hex } from "@scure/base";
import * as uc from "../dist/src/core/usecases.js";
import { openCtx } from "../dist/src/core/context.js";
import { tmpHome, mockFetch, arkAddr } from "./mockApi.mjs";

const URL_ = "https://escrow.test";
const other = (() => { const s = schnorr.utils.randomSecretKey(); return { p: hex.encode(schnorr.getPublicKey(s)) }; })();

test("show/status: settlementBasis for every documented value; omitted or dropped otherwise", async () => {
  let d; tmpHome(); await uc.init("mutinynet");
  const c = await openCtx("mutinynet", { escrowUrl: URL_, fetchImpl: mockFetch({ "GET /escrows/e1": async () => [200, d] }), swapFactory: async () => { throw new Error("no swap"); } });
  const base = { id: "e1", state: "funded", amountSats: 1200, deadline: new Date(Date.now() + 3600e3).toISOString(), address: arkAddr(5), buyerPubkey: c.pubkey, sellerPubkey: other.p, arbiterPubkey: "22".repeat(32), rule: { type: "manual" }, arbiterMode: "auto", proposals: [] };
  d = { ...base, settlementBasis: null };
  assert.equal("settlementBasis" in (await uc.show(c, "e1")), false);
  assert.equal((await uc.status(c, "e1")).settlementBasis, null);
  for (const v of ["mutual", "hash_rule", "webhook", "ruling"]) {
    d = { ...base, state: "released", settlementBasis: v };
    assert.equal((await uc.show(c, "e1")).settlementBasis, v); assert.equal((await uc.status(c, "e1")).settlementBasis, v);
  }
  d = { ...base, state: "refunded", settlementBasis: "timeout_refund" };
  assert.equal((await uc.show(c, "e1")).settlementBasis, "timeout_refund"); assert.equal((await uc.status(c, "e1")).settlementBasis, "timeout_refund");
  d = { ...base, state: "released", settlementBasis: null };
  assert.equal("settlementBasis" in (await uc.show(c, "e1")), false); assert.equal((await uc.status(c, "e1")).settlementBasis, null);
  d = { ...base, state: "released" }; // older server
  assert.equal("settlementBasis" in (await uc.show(c, "e1")), false); assert.equal("settlementBasis" in (await uc.status(c, "e1")), false);
  d = { ...base, state: "released", settlementBasis: "<b>weird</b>" };
  assert.equal("settlementBasis" in (await uc.show(c, "e1")), false); assert.equal((await uc.status(c, "e1")).settlementBasis, null);
  d = { ...base, state: "releasing", settlementBasis: "mutual" }; // not paid out yet
  assert.equal("settlementBasis" in (await uc.show(c, "e1")), false); assert.equal((await uc.status(c, "e1")).settlementBasis, null);
});
