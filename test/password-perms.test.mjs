import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolvePassword, resetWindowsPasswordPermsWarning } from "../dist/src/crypto/keystore.js";

function withIsolatedEnv(fn) {
  const saved = {
    MARK_PASSWORD: process.env.MARK_PASSWORD,
    MARK_PASSWORD_FILE: process.env.MARK_PASSWORD_FILE,
  };
  delete process.env.MARK_PASSWORD;
  delete process.env.MARK_PASSWORD_FILE;
  try { return fn(); }
  finally {
    if (saved.MARK_PASSWORD === undefined) delete process.env.MARK_PASSWORD;
    else process.env.MARK_PASSWORD = saved.MARK_PASSWORD;
    if (saved.MARK_PASSWORD_FILE === undefined) delete process.env.MARK_PASSWORD_FILE;
    else process.env.MARK_PASSWORD_FILE = saved.MARK_PASSWORD_FILE;
  }
}

function tmpDir() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "mark-pw-"));
  return d;
}

function writePw(file, mode) {
  // Dummy test password only; never a real secret.
  fs.writeFileSync(file, "test-password-not-a-secret\n", { mode });
  fs.chmodSync(file, mode);
}

function captureStderr(fn) {
  const writes = [];
  const orig = process.stderr.write.bind(process.stderr);
  process.stderr.write = (s) => { writes.push(String(s)); return true; };
  try { return { result: fn(), log: writes.join("") }; }
  finally { process.stderr.write = orig; }
}

test("POSIX: mode 0600 is accepted; group/other bits throw INSECURE_PASSWORD_FILE", () => {
  withIsolatedEnv(() => {
    const dir = tmpDir();
    const f = path.join(dir, "password");
    writePw(f, 0o600);
    assert.equal(resolvePassword(dir, false, "MARK_PASSWORD", "linux"), "test-password-not-a-secret");
    assert.equal(resolvePassword(dir, false, "MARK_PASSWORD", "darwin"), "test-password-not-a-secret");

    for (const mode of [0o666, 0o644, 0o640, 0o604, 0o444]) {
      fs.chmodSync(f, mode);
      assert.throws(
        () => resolvePassword(dir, false, "MARK_PASSWORD", "linux"),
        (e) => e.code === "INSECURE_PASSWORD_FILE" && /must be mode 0600/.test(e.message),
        `linux should reject mode ${mode.toString(8)}`,
      );
    }
  });
});

test("win32: group/other bits are ignored (NTFS stat is typically 0666/0444) and POSIX stays strict", () => {
  withIsolatedEnv(() => {
    const dir = tmpDir();
    const f = path.join(dir, "password");
    writePw(f, 0o666); // what Windows fs.stat commonly reports
    resetWindowsPasswordPermsWarning();
    const { result, log } = captureStderr(() => resolvePassword(dir, false, "MARK_PASSWORD", "win32"));
    assert.equal(result, "test-password-not-a-secret");
    assert.match(log, /Windows does not support POSIX file modes/);
    assert.ok(log.includes(f));
    assert.match(log, /user profile/);

    // one-time warning
    const second = captureStderr(() => resolvePassword(dir, false, "MARK_PASSWORD", "win32"));
    assert.equal(second.result, "test-password-not-a-secret");
    assert.equal(second.log, "");

    for (const mode of [0o666, 0o444, 0o644, 0o600]) {
      fs.chmodSync(f, mode);
      assert.equal(resolvePassword(dir, false, "MARK_PASSWORD", "win32"), "test-password-not-a-secret");
    }

    // same world-readable file still rejected on POSIX
    fs.chmodSync(f, 0o666);
    assert.throws(() => resolvePassword(dir, false, "MARK_PASSWORD", "linux"), (e) => e.code === "INSECURE_PASSWORD_FILE");
  });
});

test("MARK_PASSWORD env wins on every platform and skips the file mode check", () => {
  const dir = tmpDir();
  const f = path.join(dir, "password");
  writePw(f, 0o666);
  const saved = process.env.MARK_PASSWORD;
  process.env.MARK_PASSWORD = "env-password-not-a-secret";
  try {
    assert.equal(resolvePassword(dir, false, "MARK_PASSWORD", "linux"), "env-password-not-a-secret");
    assert.equal(resolvePassword(dir, false, "MARK_PASSWORD", "win32"), "env-password-not-a-secret");
  } finally {
    if (saved === undefined) delete process.env.MARK_PASSWORD;
    else process.env.MARK_PASSWORD = saved;
  }
});

test("default platform on this host keeps the POSIX check", () => {
  if (process.platform === "win32") return; // this suite runs on Linux; skip if ever run on Windows
  withIsolatedEnv(() => {
    const dir = tmpDir();
    writePw(path.join(dir, "password"), 0o666);
    assert.throws(() => resolvePassword(dir, false), (e) => e.code === "INSECURE_PASSWORD_FILE");
    fs.chmodSync(path.join(dir, "password"), 0o600);
    assert.equal(resolvePassword(dir, false), "test-password-not-a-secret");
  });
});
