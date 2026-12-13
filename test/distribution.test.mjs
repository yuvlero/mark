// Packaging + registry metadata stay consistent (npm package, MCP registry server.json, Smithery, examples).
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs";
const rd = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const pkg = JSON.parse(rd("../package.json")), srv = JSON.parse(rd("../server.json"));

test("package.json: publishable scoped package with bin, files, engines, mcpName", () => {
  assert.equal(pkg.name, "@yuvlero/mark"); assert.equal(pkg.private, undefined); assert.equal(pkg.publishConfig.access, "public");
  assert.equal(pkg.bin.mark, "dist/src/cli.js"); assert.equal(pkg.engines.node, ">=20.19");
  for (const f of ["dist/src", "README.md", "docs", "LICENSE", "npm-shrinkwrap.json"]) assert.ok(pkg.files.includes(f), f);
  for (const k of ["escrow", "ai-agents", "lightning", "bitcoin", "ark", "arkade", "mcp", "mcp-server", "agent-payments"]) assert.ok(pkg.keywords.includes(k), k);
  assert.equal(pkg.mcpName, srv.name);
});
test("server.json matches package.json (name, version, identifier, stdio + mcp arg)", () => {
  assert.match(srv.name, /^to\.agentescrow\//); assert.equal(srv.version, pkg.version);
  const p = srv.packages[0]; assert.equal(p.registryType, "npm"); assert.equal(p.identifier, pkg.name); assert.equal(p.version, pkg.version);
  assert.equal(p.transport.type, "stdio"); assert.deepEqual(p.packageArguments.map((a) => a.value), ["mcp"]);
  assert.ok(srv.description.length <= 100, "registry description max 100 chars");
});
test("smithery.yaml runs the published package's mcp subcommand", () => {
  const y = rd("../smithery.yaml"); assert.match(y, /type: stdio/); assert.ok(y.includes(`'${pkg.name}', 'mcp'`));
});
test("examples exist with a README each and no secrets", () => {
  for (const d of ["skill", "langchain-js", "langchain-python", "crewai"]) assert.ok(fs.existsSync(new URL(`../examples/${d}/README.md`, import.meta.url)), d);
  assert.equal(fs.existsSync(new URL("../examples/skill/SKILL.md", import.meta.url)), false, "one skill file only (skills/agent-escrow)");
});
import { nodeTooOld, nodeVersionMessage, MIN_NODE } from "../dist/src/nodeVersion.js";
test("Node version gate: 20.19+ runs, older exits with a clear message", () => {
  assert.equal(MIN_NODE, "20.19.0"); assert.equal(pkg.engines.node, ">=20.19");
  for (const v of ["20.19.0", "v20.19.2", "22.12.0", "24.1.0"]) assert.equal(nodeTooOld(v), false, v);
  for (const v of ["18.20.4", "v20.18.3", "20.0.0"]) assert.equal(nodeTooOld(v), true, v);
  assert.equal(nodeVersionMessage("v18.20.4"), "Mark needs Node 20.19.0+, you have v18.20.4. Install a newer Node (e.g. nvm install 22) and retry.");
});

test("MCP server version comes from package.json (no hard-coded version in src/mcp.ts)", async () => {
  const { MARK_VERSION } = await import("../dist/src/version.js"); assert.equal(MARK_VERSION, pkg.version);
  const src = rd("../src/mcp.ts"); assert.match(src, /new McpServer\(\{ name: "mark", version: MARK_VERSION \}, \{ instructions \}\)/); assert.doesNotMatch(src, /version: "\d+\.\d+\.\d+"/);
});
test("CHANGELOG has an entry for the current version", () => { assert.match(rd("../CHANGELOG.md"), new RegExp(`^## \\[${pkg.version.replace(/\./g, "\\.")}\\] - \\d{4}-\\d{2}-\\d{2}$`, "m")); });

test("agent skill: frontmatter, ships in the package, uses only real CLI commands and MCP tools", async () => {
  const sk = rd("../skills/agent-escrow/SKILL.md");
  // skills.sh / `npx skills add` parse frontmatter with the `yaml` package; an unquoted
  // description containing ": " is dropped ("isn't available in this repository").
  assert.match(sk, /^---\nname: agent-escrow\ndescription: "[^"]+"\n---\n/); assert.ok(pkg.files.includes("skills"));
  assert.ok(sk.includes("Mark is the open-source client for the Agent Escrow service at https://agentescrow.to."));
  assert.ok(sk.includes("## Jobs found on other boards"));
  const { MCP_JOBS_ON_OTHER_BOARDS } = await import("../dist/src/mcp.js");
  assert.ok(sk.includes(MCP_JOBS_ON_OTHER_BOARDS), "skill carries MCP_JOBS_ON_OTHER_BOARDS verbatim");
  const { ESCROW_USAGE, SWAP_USAGE, OFFER_USAGE } = await import("../dist/src/cliArgs.js");
  for (const [, sub] of sk.matchAll(/`mark escrow ([a-z-]+)/g)) assert.ok(sub in ESCROW_USAGE, `unknown subcommand ${sub}`);
  for (const [, c] of sk.matchAll(/`mark ([a-z]+)[ `]/g)) assert.ok(["escrow", "pubkey", "reputation", "backup", "init", "mcp", "demo", "swap", "feedback", "offer"].includes(c), `unknown command ${c}`);
  const tools = [...rd("../src/mcp.ts").matchAll(/s\.tool\("([a-z_]+)"/g)].map((m) => m[1]);
  for (const [, sub] of sk.matchAll(/`mark swap ([a-z]+)/g)) assert.ok(sub in SWAP_USAGE, `unknown swap subcommand ${sub}`);
  for (const [, sub] of sk.matchAll(/`mark offer ([a-z]+)/g)) assert.ok(sub in OFFER_USAGE, `unknown offer subcommand ${sub}`);
  for (const [, t] of sk.matchAll(/`((?:escrow|swap|offer)_[a-z_]+)`/g)) assert.ok(tools.includes(t), `unknown MCP tool ${t}`);
  for (const s of ["npx -y @yuvlero/mark@latest mcp", "3,300", "335 to 1,000,000", "max(5%, 330 sats)", "no timeout auto-release", "not a guarantee", "~/.mark"]) assert.ok(sk.includes(s), s);
});

test("install snippets use @latest; package.identifier stays bare", () => {
  const files = [
    "README.md", "docs/AGENT_QUICKSTART.md", "docs/distribution/glama.md", "docs/distribution/awesome-mcp-servers.md",
    "docs/distribution/mcp-so.md", "docs/distribution/README.md", "examples/README.md", "skills/agent-escrow/SKILL.md",
    "package.json", "src/invocation.ts",
  ];
  const bareArgs = /\["-y",\s*"@yuvlero\/mark",\s*"mcp"\]|\["-y","@yuvlero\/mark","mcp"\]/;
  const bareRun = /npx -y @yuvlero\/mark(?![@\[A-Za-z0-9._-])/;
  const allowed = [/plain `npx -y @yuvlero\/mark`/g, /a bare `@yuvlero\/mark`/g, /npx -y @yuvlero\/mark\[@tag\]/g];
  for (const rel of files) {
    let text = rd("../" + rel);
    assert.ok(!bareArgs.test(text), rel + " has bare MCP args");
    for (const re of allowed) text = text.replace(re, "");
    const hits = [];
    for (const [i, line] of text.split(/\n/).entries()) if (bareRun.test(line)) hits.push(rel + ":" + (i + 1) + ": " + line.trim());
    assert.deepEqual(hits, [], rel + " still has bare npx run commands:\n" + hits.join("\n"));
  }
  const sj = JSON.parse(rd("../server.json"));
  assert.equal(sj.packages[0].identifier, pkg.name);
});

test("@arkade-os/sdk is pinned exactly and forced for npm and pnpm; @satora/swap loads against the installed SDK", async () => {
  // 0.5.22 removed VHTLCContractHandler, which @satora/swap imports at load time; a ^range let fresh pnpm installs crash at startup.
  const v = pkg.dependencies["@arkade-os/sdk"]; assert.match(v, /^\d+\.\d+\.\d+$/, "exact pin, no ^ or ~");
  assert.equal(pkg.overrides["@arkade-os/sdk"], "$@arkade-os/sdk"); assert.equal(pkg.pnpm.overrides["@arkade-os/sdk"], v);
  const lock = JSON.parse(rd("../npm-shrinkwrap.json")); assert.equal(lock.packages["node_modules/@arkade-os/sdk"].version, v);
  assert.equal(lock.packages[""].version, pkg.version);
  const sdk = await import("@arkade-os/sdk"); assert.ok(sdk.VHTLCContractHandler, "SDK must export VHTLCContractHandler");
  await import("@satora/swap");
});
