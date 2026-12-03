import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  resolvePassword,
  resetWindowsPasswordPermsWarning,
  assertPasswordFilePerms,
} from "../dist/src/crypto/keystore.js";

const PW = "test-password-not-a-secret";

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
  return fs.mkdtempSync(path.join(os.tmpdir(), "mark-pw-"));
}

function writePw(file, mode) {
  // Dummy test password only; never a real secret.
  fs.writeFileSync(file, PW + "\n", { mode });
  try { fs.chmodSync(file, mode); } catch { /* Windows: chmod is best-effort */ }
}

function hostHonorsPosixMode(file, mode) {
  try { return (fs.statSync(file).mode & 0o777) === mode; }
  catch { return false; }
}

function captureStderr(fn) {
  const writes = [];
  const orig = process.stderr.write.bind(process.stderr);
  process.stderr.write = (s) => { writes.push(String(s)); return true; };
  try { return { result: fn(), log: writes.join("") }; }
  finally { process.stderr.write = orig; }
}

test("pure mode check: POSIX rejects group/other bits; win32 skips them", () => {
  // Numeric modes only: no host chmod/stat, so this is safe on Windows CI too.
  // Typical Windows fs.stat values. Capture stderr so the one-time hint is not test noise.
  resetWindowsPasswordPermsWarning();
  const { log } = captureStderr(() => {
  assert.doesNotThrow(() => assertPasswordFilePerms("p", 0o100666, "win32"));
  assert.doesNotThrow(() => assertPasswordFilePerms("p", 0o100444, "win32"));
  assert.doesNotThrow(() => assertPasswordFilePerms("p", 0o100600, "win32"));
  assert.doesNotThrow(() => assertPasswordFilePerms("p", 0o100600, "linux"));
  assert.doesNotThrow(() => assertPasswordFilePerms("p", 0o100600, "darwin"));
  for (const mode of [0o100666, 0o100644, 0o100640, 0o100604, 0o100444]) {
    assert.throws(
      () => assertPasswordFilePerms("p", mode, "linux"),
      (e) => e.code === "INSECURE_PASSWORD_FILE" && /must be mode 0600/.test(e.message),
      `linux should reject mode ${(mode & 0o777).toString(8)}`,
    );
    assert.throws(() => assertPasswordFilePerms("p", mode, "darwin"), (e) => e.code === "INSECURE_PASSWORD_FILE");
    assert.doesNotThrow(() => assertPasswordFilePerms("p", mode, "win32"));
  }
  });
  assert.match(log, /Windows does not support POSIX file modes/);
  resetWindowsPasswordPermsWarning();
});

test("POSIX file: mode 0600 is accepted; group/other bits throw INSECURE_PASSWORD_FILE", () => {
  if (process.platform === "win32") return; // host cannot set or report POSIX 0600
  withIsolatedEnv(() => {
    const dir = tmpDir();
    const f = path.join(dir, "password");
    writePw(f, 0o600);
    assert.ok(hostHonorsPosixMode(f, 0o600));
    assert.equal(resolvePassword(dir, false, "MARK_PASSWORD", "linux"), PW);
    assert.equal(resolvePassword(dir, false, "MARK_PASSWORD", "darwin"), PW);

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

test("win32: a world-mode file is accepted; the same file is still rejected on POSIX", () => {
  withIsolatedEnv(() => {
    const dir = tmpDir();
    const f = path.join(dir, "password");
    writePw(f, 0o666); // what Windows fs.stat commonly reports
    resetWindowsPasswordPermsWarning();
    const { result, log } = captureStderr(() => resolvePassword(dir, false, "MARK_PASSWORD", "win32"));
    assert.equal(result, PW);
    assert.match(log, /Windows does not support POSIX file modes/);
    assert.ok(log.includes(f));
    assert.match(log, /user profile/);

    // same path: warning once
    const second = captureStderr(() => resolvePassword(dir, false, "MARK_PASSWORD", "win32"));
    assert.equal(second.result, PW);
    assert.equal(second.log, "");

    // a second path still gets its own hint
    const dir2 = tmpDir();
    const f2 = path.join(dir2, "password");
    writePw(f2, 0o444);
    const other = captureStderr(() => resolvePassword(dir2, false, "MARK_PASSWORD", "win32"));
    assert.equal(other.result, PW);
    assert.match(other.log, /Windows does not support POSIX file modes/);
    assert.ok(other.log.includes(f2));

    if (process.platform !== "win32") {
      fs.chmodSync(f, 0o666);
      assert.throws(() => resolvePassword(dir, false, "MARK_PASSWORD", "linux"), (e) => e.code === "INSECURE_PASSWORD_FILE");
    }
  });
});

test("MARK_PASSWORD env wins on every platform and skips the file mode check", () => {
  const dir = tmpDir();
  writePw(path.join(dir, "password"), 0o666);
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
  if (process.platform === "win32") return;
  withIsolatedEnv(() => {
    const dir = tmpDir();
    writePw(path.join(dir, "password"), 0o666);
    assert.throws(() => resolvePassword(dir, false), (e) => e.code === "INSECURE_PASSWORD_FILE");
    fs.chmodSync(path.join(dir, "password"), 0o600);
    assert.equal(resolvePassword(dir, false), PW);
  });
});

test("createIfMissing writes a new password and later reads it back on win32", () => {
  withIsolatedEnv(() => {
    const dir = tmpDir();
    resetWindowsPasswordPermsWarning();
    const created = resolvePassword(dir, true, "MARK_PASSWORD", "win32");
    assert.ok(created.length >= 32);
    // First create returns the password without a re-stat; the follow-up read
    // hits the win32 skip (and the one-time hint) even if the new file is 0666.
    const { result, log } = captureStderr(() => resolvePassword(dir, false, "MARK_PASSWORD", "win32"));
    assert.equal(result, created);
    if (process.platform === "win32" || (fs.statSync(path.join(dir, "password")).mode & 0o077) !== 0) {
      assert.match(log, /Windows does not support POSIX file modes/);
    }
  });
});
