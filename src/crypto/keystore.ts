/**
 * Encrypted-at-rest key store (scrypt + AES-256-GCM). Reusable: exposes the
 * mnemonic only to in-process signers (Arkade identity, swap provider, and
 * later an escrow co-signer). Never logs or prints secrets.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { generateMnemonic, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { MarkError } from "../errors.js";

const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export interface Keystore { mnemonic: string; key: Buffer }

function deriveKey(pw: string, salt: Buffer) {
  return crypto.scryptSync(pw, salt, 32, SCRYPT);
}

export function encryptWith(key: Buffer, plaintext: string) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(plaintext, "utf8"), c.final()]);
  return { iv: iv.toString("hex"), tag: c.getAuthTag().toString("hex"), ct: ct.toString("base64") };
}
export function decryptWith(key: Buffer, blob: { iv: string; tag: string; ct: string }) {
  const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(blob.iv, "hex"));
  d.setAuthTag(Buffer.from(blob.tag, "hex"));
  return Buffer.concat([d.update(Buffer.from(blob.ct, "base64")), d.final()]).toString("utf8");
}

/** Password: MARK_PASSWORD env, else MARK_PASSWORD_FILE, else <dir>/password (0600 on POSIX). */
const windowsPasswordPermsWarned = new Set<string>();
/** Tests only: allow a later Windows read of the same path to emit the ACL hint again. */
export function resetWindowsPasswordPermsWarning(): void { windowsPasswordPermsWarned.clear(); }

/**
 * On Windows, NTFS does not implement POSIX permission bits: fs.stat typically reports
 * 0o666 (writable) or 0o444 (read-only), so a 0600 check would always fail, including
 * for a file Mark just created. Skip the group/other check there (bits are meaningless)
 * and warn once per path to keep the file in the user profile with default ACLs. POSIX unchanged.
 * Exported for tests so mode checks can be simulated without host chmod/stat behaviour.
 */
export function assertPasswordFilePerms(file: string, mode: number, platform: NodeJS.Platform): void {
  if (platform === "win32") {
    if (!windowsPasswordPermsWarned.has(file)) {
      windowsPasswordPermsWarned.add(file);
      process.stderr.write(`mark: Windows does not support POSIX file modes, so the 0600 password-file check is skipped for ${file}. Keep that file in your user profile so default NTFS ACLs restrict it to your account.\n`);
    }
    return;
  }
  if ((mode & 0o077) !== 0) throw new MarkError("INSECURE_PASSWORD_FILE", `password file ${file} must be mode 0600`);
}

export function resolvePassword(dir: string, createIfMissing: boolean, envName = "MARK_PASSWORD", platform: NodeJS.Platform = process.platform): string {
  if (process.env[envName]) return process.env[envName]!;
  const f = process.env[envName + "_FILE"] || path.join(dir, "password");
  if (fs.existsSync(f)) {
    const st = fs.statSync(f);
    assertPasswordFilePerms(f, st.mode, platform);
    return fs.readFileSync(f, "utf8").trim();
  }
  if (!createIfMissing) throw new MarkError("LOCKED", `no password: set ${envName} or ${envName}_FILE`);
  const pw = crypto.randomBytes(32).toString("base64url");
  if (!writeExclusive(f, pw + "\n")) return resolvePassword(dir, false, envName, platform); // lost a race: use the winner's password
  return pw;
}

/**
 * Atomic exclusive create: write a private temp file (open 'wx', 0600), then hard-link it into place.
 * link() fails with EEXIST if the target exists, so an existing file is never overwritten and a
 * concurrent reader never sees a half-written file. Returns false if the target already existed.
 */
export function writeExclusive(f: string, data: string): boolean {
  const tmp = `${f}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  const fd = fs.openSync(tmp, "wx", 0o600);
  try { fs.writeSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  try { fs.linkSync(tmp, f); return true; }
  catch (e: any) { if (e?.code === "EEXIST") return false; throw e; }
  finally { fs.rmSync(tmp, { force: true }); }
}

export function walletFile(dir: string) { return path.join(dir, "wallet.enc.json"); }

export function createKeystore(dir: string, password: string, importMnemonic?: string): Keystore {
  const f = walletFile(dir);
  if (fs.existsSync(f)) throw new MarkError("EXISTS", "wallet already exists");
  const mnemonic = importMnemonic ?? generateMnemonic(wordlist, 128);
  if (!validateMnemonic(mnemonic, wordlist)) throw new MarkError("BAD_MNEMONIC", "invalid mnemonic");
  const salt = crypto.randomBytes(16);
  const key = deriveKey(password, salt);
  const blob = { version: 1, kdf: "scrypt", salt: salt.toString("hex"), ...encryptWith(key, mnemonic) };
  if (!writeExclusive(f, JSON.stringify(blob) + "\n")) throw new MarkError("EXISTS", "wallet already exists");
  return { mnemonic, key };
}

export function openKeystore(dir: string, password: string): Keystore {
  const f = walletFile(dir);
  if (!fs.existsSync(f)) throw new MarkError("NOT_INITIALIZED", "no wallet; run mark init");
  const blob = JSON.parse(fs.readFileSync(f, "utf8"));
  const key = deriveKey(password, Buffer.from(blob.salt, "hex"));
  try { return { mnemonic: decryptWith(key, blob), key }; }
  catch { throw new MarkError("BAD_PASSWORD", "could not decrypt wallet"); }
}

/**
 * Open the wallet, creating it ONLY if no wallet file exists yet. Never overwrites an existing
 * key; if another process creates it concurrently, the winner's key is loaded. Never returns or
 * logs the private key beyond the in-process Keystore.
 */
export function openOrCreateKeystore(dir: string): Keystore & { created: boolean } {
  if (!fs.existsSync(walletFile(dir))) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    try { return { ...createKeystore(dir, resolvePassword(dir, true)), created: true }; }
    catch (e: any) { if (e?.code !== "EXISTS") throw e; }
  }
  return { ...openKeystore(dir, resolvePassword(dir, false)), created: false };
}
