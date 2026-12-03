// Near-expiry warning on unfunded deals waiting on this agent (invites / show, MCP same use-cases).
import test from "node:test"; import assert from "node:assert/strict";
import * as uc from "../dist/src/core/usecases.js";
import { openCtx } from "../dist/src/core/context.js";
import { checkEscrowArgs, parseArgs, ESCROW_USAGE } from "../dist/src/cliArgs.js";
import { tmpHome, mockFetch, arkAddr } from "./mockApi.mjs";
import fs from "node:fs";
import { schnorr } from "@noble/curves/secp256k1.js"; import { hex } from "@scure/base";
import { normalizeTerms, termsDocument, termsHash } from "../dist/src/core/terms.js";

const OTHER = "11".repeat(32);
const noSwap = async () => { throw new Error("swap must not be used"); };
const iso = (ms) => new Date(ms).toISOString();

test("formatExpiresIn and expiryWarnHours", () => {
  assert.equal(uc.formatExpiresIn(0), "expired");
  assert.equal(uc.formatExpiresIn(-1000), "expired");
  assert.equal(uc.formatExpiresIn(30 * 1000), "expires in 1m");
  assert.equal(uc.formatExpiresIn(20 * 60 * 1000), "expires in 20m");
  assert.equal(uc.formatExpiresIn(59 * 60 * 1000), "expires in 59m");
  assert.equal(uc.formatExpiresIn(90 * 60 * 1000), "expires in 2h");
  assert.equal(uc.formatExpiresIn(5 * 3600 * 1000), "expires in 5h");
  assert.equal(uc.DEFAULT_EXPIRY_WARN_HOURS, 24);
  const prev = process.env.MARK_EXPIRY_WARN_HOURS;
  try {
    delete process.env.MARK_EXPIRY_WARN_HOURS;
    assert.equal(uc.expiryWarnHours(), 24);
    assert.equal(uc.expiryWarnHours(6), 6);
    assert.equal(uc.expiryWarnHours("12"), 12);
    process.env.MARK_EXPIRY_WARN_HOURS = "8"; assert.equal(uc.expiryWarnHours(), 8);
    assert.equal(uc.expiryWarnHours(3), 3, "explicit option wins over env");
    process.env.MARK_EXPIRY_WARN_HOURS = "nope";
    assert.throws(() => uc.expiryWarnHours(), (e) => e.code === "USAGE");
  } finally { if (prev === undefined) delete process.env.MARK_EXPIRY_WARN_HOURS; else process.env.MARK_EXPIRY_WARN_HOURS = prev; }
});

test("nearExpiryWarning: only when waiting on this agent and within the window", () => {
  const now = Date.parse("2026-12-03T10:00:00Z");
  const in5h = iso(now + 5 * 3600 * 1000);
  const in30h = iso(now + 30 * 3600 * 1000);
  const base = { state: "created", awaiting: "seller_accept", action_required_for: "seller", nextStep: { text: "Review the terms, then accept them.", command: "mark escrow accept e1" } };
  assert.equal(uc.nearExpiryWarning({ ...base, expiresAt: in5h }, "seller", { nowMs: now }), "expires in 5h, next step: Review the terms, then accept them.");
  assert.equal(uc.nearExpiryWarning({ ...base, expiresAt: in5h }, "buyer", { nowMs: now }), null, "not waiting on the buyer");
  assert.equal(uc.nearExpiryWarning({ ...base, expiresAt: in30h }, "seller", { nowMs: now }), null, "outside 24h");
  assert.equal(uc.nearExpiryWarning({ ...base, expiresAt: in30h }, "seller", { nowMs: now, warnHours: 48 }), "expires in 30h, next step: Review the terms, then accept them.");
  assert.equal(uc.nearExpiryWarning({ ...base, state: "funded", expiresAt: in5h }, "seller", { nowMs: now }), null, "funded deals use the refund clock, not unfunded expiry");
  // list item: needs + deadline, no expiresAt → deadline + 1 h default grace
  const deadline = iso(now + 4 * 3600 * 1000); // expires in 5h after +1h grace
  const list = { state: "created", needs: ["accept"], deadline, nextStep: { text: "accept the deal" } };
  assert.equal(uc.nearExpiryWarning(list, "seller", { nowMs: now }), "expires in 5h, next step: accept the deal");
  assert.equal(uc.nearExpiryWarning({ state: "created", needs: ["accept"] }, "seller", { nowMs: now }), null, "no expiry fields: no warning");
  const past = iso(now - 60 * 1000);
  assert.equal(uc.nearExpiryWarning({ ...base, expiresAt: past }, "seller", { nowMs: now }), "expired, next step: do not accept or fund this deal; create a new one if you still want it");
  const pastFund = { state: "created", awaiting: "buyer_funding", action_required_for: "buyer", expiresAt: past, nextStep: { text: "fund the escrow over Lightning." } };
  assert.equal(uc.nearExpiryWarning(pastFund, "buyer", { nowMs: now }), "expired, next step: do not accept or fund this deal; create a new one if you still want it");
  assert.equal(uc.nearExpiryWarning({ ...base, state: "expired", expiresAt: past }, "seller", { nowMs: now }), null, "server-expired deals are not warned here");
  const fund = { state: "created", awaiting: "buyer_funding", action_required_for: "buyer", expiresAt: iso(now + 20 * 60 * 1000), nextStep: { text: "fund the escrow over Lightning." } };
  assert.equal(uc.nearExpiryWarning(fund, "buyer", { nowMs: now }), "expires in 20m, next step: fund the escrow over Lightning.");
  assert.equal(uc.nearExpiryWarning(fund, "seller", { nowMs: now }), null);
});

const buyer = (() => { const s = schnorr.utils.randomSecretKey(); return { s, p: hex.encode(schnorr.getPublicKey(s)) }; })();
const T = { title: "Logo", description: "A logo" };
const deal = (c, o = {}) => {
  const d = { id: "e1", state: "created", amountSats: 5000, deadline: iso(Date.now() + 86400e3), address: arkAddr(5),
    buyerPubkey: buyer.p, sellerPubkey: c.pubkey, arbiterPubkey: "22".repeat(32), rule: { type: "manual" }, arbiterMode: "auto", proposals: [],
    terms: T, acceptances: { buyer: { sig: "00".repeat(64), at: "t" } }, ...o };
  d.termsHash ??= termsHash(termsDocument(normalizeTerms(d.terms), { network: "mutinynet", amountSats: d.amountSats, buyerPubkey: d.buyerPubkey, sellerPubkey: d.sellerPubkey }));
  return d;
};

test("show: expiryWarning when the seller must accept and expiresAt is within 24h", async () => {
  tmpHome(); await uc.init("mutinynet");
  let d;
  const c = await openCtx("mutinynet", { escrowUrl: "https://escrow.test", fetchImpl: mockFetch({ "GET /escrows/e1": async () => [200, d] }), swapFactory: noSwap });
  const in5h = iso(Date.now() + 5 * 3600 * 1000);
  d = deal(c, { expiresAt: in5h });
  const s = await uc.show(c, "e1");
  assert.equal(s.myRole, "seller"); assert.equal(s.awaiting, "seller_accept");
  assert.equal(s.expiresAt, in5h);
  assert.match(s.expiryWarning, /^expires in 5h, next step: /);
  assert.match(s.expiryWarning, /accept/);
  d = deal(c, { expiresAt: iso(Date.now() + 48 * 3600 * 1000) });
  assert.equal((await uc.show(c, "e1")).expiryWarning, undefined);
  d = deal(c, { expiresAt: in5h });
  assert.equal((await uc.show(c, "e1", { warnHours: 1 })).expiryWarning, undefined);
});

test("invites: tags near-expiry items; list deadline + grace when expiresAt is absent", async () => {
  tmpHome(); await uc.init("mutinynet");
  const now = Date.now();
  const item = (id, extra) => ({ id, role: "seller", counterpartyPubkey: OTHER, sats: 5000, state: "created", createdAt: "2026-10-15T00:00:00Z",
    terms: { title: "Logo", deliverable: null, acceptance: null, termsHash: "aa".repeat(32) }, termsAccepted: { mine: false, theirs: true },
    needs: ["accept"], nextStep: { text: "Review the terms, then accept them.", command: `mark escrow show ${id} && mark escrow accept ${id}` },
    awaiting: "seller_accept", action_required_for: "seller", ...extra });
  const rows = [
    item("soon", { expiresAt: iso(now + 3 * 3600 * 1000) }),
    item("later", { expiresAt: iso(now + 40 * 3600 * 1000) }),
    item("grace", { deadline: iso(now + 2 * 3600 * 1000) }), // + 1 h grace = 3 h
  ];
  const f = async (url) => new Response(JSON.stringify({ party: new URL(url).searchParams.get("party"), count: rows.length, escrows: rows, nextCursor: null }));
  const c = await openCtx("mutinynet", { escrowUrl: "https://escrow.test", fetchImpl: f, swapFactory: noSwap });
  const r = await uc.invites(c);
  assert.equal(r.count, 3); assert.equal(r.nearExpiry, 2);
  assert.match(r.escrows[0].expiryWarning, /^expires in 3h, next step: Review the terms/);
  assert.equal(r.escrows[1].expiryWarning, undefined);
  assert.match(r.escrows[2].expiryWarning, /^expires in 3h, next step: Review the terms/);
  const tight = await uc.invites(c, { warnHours: 1 });
  assert.equal(tight.nearExpiry, undefined); assert.ok(tight.escrows.every((x) => !x.expiryWarning));
});

test("CLI: --warn-hours usage; MCP tools accept warnHours", () => {
  assert.equal(checkEscrowArgs("invites", undefined, parseArgs(["--warn-hours", "6"]).f), null);
  assert.equal(checkEscrowArgs("show", "e1", parseArgs(["--warn-hours", "6"]).f), null);
  assert.equal(checkEscrowArgs("invites", undefined, parseArgs(["--warn-hours", "0"]).f).code, "USAGE");
  assert.equal(checkEscrowArgs("fund", "e1", parseArgs(["--warn-hours", "6"]).f).code, "USAGE");
  assert.match(ESCROW_USAGE.invites, /--warn-hours N/);
  assert.match(ESCROW_USAGE.show, /--warn-hours N/);
  const mcp = fs.readFileSync(new URL("../dist/src/mcp.js", import.meta.url), "utf8");
  const show = mcp.slice(mcp.indexOf('s.tool("escrow_show"'), mcp.indexOf('s.tool("escrow_accept"'));
  const invites = mcp.slice(mcp.indexOf('s.tool("escrow_invites"'), mcp.indexOf('s.tool("escrow_inbox"'));
  assert.match(show, /warnHours/); assert.match(show, /expiryWarning/);
  assert.match(invites, /warnHours/); assert.match(invites, /expiryWarning/);
  const readme = fs.readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.match(readme, /escrow_show` \(id, warnHours\?\)/);
  assert.match(readme, /escrow_invites` \(all\?, needs\?, state\?, warnHours\?\)/);
});
