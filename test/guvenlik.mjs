// Security guard (no network, a few seconds). Fails the run if the repository contains:
//  1) leaked secrets (private keys, wallet keys, seed phrases, bot/API tokens),
//  2) code that could send real orders or sign transactions (metyu is paper money only),
//  3) files that must never be committed (.env, keys, runtime state, Telegram settings),
//  4) risky GitHub Actions patterns (unpinned actions, pull_request_target, untrusted input in run:).
//  5) install scripts or dependencies in package.json (supply-chain risk; metyu has none).
// Usage: node test/guvenlik.mjs            (current files)
//        node test/guvenlik.mjs --gecmis   (also every line ever added in git history; needs a full clone)
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SELF = 'test/guvenlik.mjs';
const files = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
const problems = [];
const seen = new Set();
const add = (kind, file, line, what) => { const k = kind + file + line + what; if (!seen.has(k)) { seen.add(k); problems.push({ kind, file, line, what }); } };

// --- 3) Forbidden files -------------------------------------------------------------------------
const BAD_FILE = [/(^|\/)\.env(\..*)?$/, /\.(pem|key|p12|pfx|keystore)$/i, /(^|\/)id_(rsa|ed25519|ecdsa)$/,
  /(^|\/)metyu-telegram\.json$/, /(^|\/)metyu-state.*\.json$/, /(^|\/)(wallet|keystore|mnemonic|seed)[^/]*\.(json|txt)$/i];
for (const f of files) if (BAD_FILE.some((r) => r.test(f))) add('Yasak dosya', f, 0, 'depoya eklenmemeli');

// --- 1) Secrets and 2) real-trading code ---------------------------------------------------------
const SECRETS = [
  ['Özel anahtar (PEM)', /-----BEGIN ([A-Z]+ )?PRIVATE KEY-----/],
  ['Telegram bot anahtarı', /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/],
  ['GitHub anahtarı', /\b(ghp|gho|ghs|ghu)_[A-Za-z0-9]{36}\b|\bgithub_pat_[A-Za-z0-9_]{60,}/],
  ['AWS anahtarı', /\bAKIA[0-9A-Z]{16}\b/],
  ['Google anahtarı', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Slack anahtarı', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['Cüzdan özel anahtarı', /(priv|secret|key|wallet)[^\n]{0,40}\b(0x)?[0-9a-fA-F]{64}\b/i],
  ['Borsa API anahtarı', /(api[_-]?key|api[_-]?secret|secret[_-]?key)\s*[:=]\s*['"`][A-Za-z0-9+/=_-]{20,}['"`]/i],
  ['Solana özel anahtarı', /(priv|secret|key|wallet)[^\n]{0,40}\b[1-9A-HJ-NP-Za-km-z]{86,90}\b/i],
  ['npm anahtarı', /\bnpm_[A-Za-z0-9]{36}\b/],
  ['Yapay zekâ API anahtarı', /\bsk-(ant-|proj-)?[A-Za-z0-9_-]{32,}/],
  ['Kurtarma kelimeleri', /['"`]([a-z]{3,8} ){11}[a-z]{3,8}(( [a-z]{3,8}){3}){0,4}['"`]/],
];
const TRADING = [
  ['Binance emir uç noktası', /\/(api\/v3|fapi\/v1|dapi\/v1|sapi\/v1)\/(order|batchOrders|margin\/order)/],
  ['Binance imzalı istek', /X-MBX-APIKEY/],
  ['Hyperliquid emir uç noktası', /api\.hyperliquid\.xyz\/exchange/],
  ['İşlem imzalama', /\b(signTypedData|signTransaction|sendTransaction|eth_sendRawTransaction|Wallet\.fromMnemonic|fromSecretKey)\b/],
  ['İmza (HMAC)', /createHmac\s*\(/],
  ['Cüzdan kütüphanesi', /from\s+['"](ethers|web3|@solana\/web3\.js|viem|ccxt)['"]|require\(\s*['"](ethers|web3|@solana\/web3\.js|viem|ccxt)['"]\s*\)/],
];
for (const f of files) {
  if (f === SELF) continue;
  let text;
  try { text = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { continue; }
  if (text.includes('\u0000')) continue; // binary
  text.split('\n').forEach((ln, i) => {
    for (const [what, re] of SECRETS) if (re.test(ln)) add('Sızıntı', f, i + 1, what);
    for (const [what, re] of TRADING) if (re.test(ln)) add('Gerçek işlem kodu', f, i + 1, what);
  });
}

// --- History: secrets that were committed once and deleted later are still public -----------------
if (process.argv.includes('--gecmis')) {
  let log = '';
  try { log = execSync('git log --all -p --no-color --unified=0 --format="@@commit %h"', { cwd: ROOT, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 }); }
  catch (e) { add('Geçmiş', '-', 0, 'git geçmişi okunamadı: ' + e.message.split('\n')[0]); }
  let commit = '', file = '';
  for (const ln of log.split('\n')) {
    if (ln.startsWith('@@commit ')) { commit = ln.slice(9); continue; }
    if (ln.startsWith('+++ ')) { file = ln.slice(6); continue; }
    if (!ln.startsWith('+') || file === SELF) continue;
    for (const [what, re] of SECRETS) if (re.test(ln)) add('Geçmişte sızıntı', file + ' @' + commit, 0, what + ' (silinse de geçmişte duruyor: anahtarı iptal et)');
  }
}

// --- 5) package.json ----------------------------------------------------------------------------
for (const f of files.filter((x) => /(^|\/)package\.json$/.test(x))) {
  let pkg; try { pkg = JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')); } catch (e) { add('package.json', f, 0, 'okunamadı'); continue; }
  for (const k of ['preinstall', 'install', 'postinstall', 'prepare']) if (pkg.scripts && pkg.scripts[k]) add('Tedarik zinciri', f, 0, 'kurulum betiği: ' + k);
  const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies });
  if (deps.length) add('Tedarik zinciri', f, 0, 'bağımlılık eklendi (gözden geçir): ' + deps.join(', '));
}

// --- 4) GitHub Actions --------------------------------------------------------------------------
for (const f of files.filter((x) => /^\.github\/workflows\/.*\.ya?ml$/.test(x))) {
  const lines = fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n');
  let inRun = false, runIndent = 0;
  lines.forEach((ln, i) => {
    const u = /^\s*-?\s*uses:\s*([^\s#]+)/.exec(ln);
    if (u && !u[1].startsWith('./') && !/@[0-9a-f]{40}$/.test(u[1])) add('İş akışı', f, i + 1, 'sürüm commit ile sabitlenmemiş: ' + u[1]);
    if (/pull_request_target/.test(ln)) add('İş akışı', f, i + 1, 'pull_request_target tehlikeli');
    const ind = ln.search(/\S/);
    if (/^\s*-?\s*run:/.test(ln)) { inRun = true; runIndent = ind; }
    else if (inRun && ind >= 0 && ind <= runIndent && !/^\s*$/.test(ln)) inRun = false;
    if (inRun && /\$\{\{\s*github\.(event|head_ref)/.test(ln)) add('İş akışı', f, i + 1, 'dış girdi doğrudan run: içinde (env ile geçir)');
  });
}

// --- .gitignore must keep secrets out ------------------------------------------------------------
const gi = fs.existsSync(path.join(ROOT, '.gitignore')) ? fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8') : '';
for (const need of ['metyu-telegram.json', '.env', '*.pem']) if (!gi.split('\n').some((l) => l.trim() === need || l.trim() === need + '*')) add('.gitignore', '.gitignore', 0, 'eksik: ' + need);

// --- Result ---------------------------------------------------------------------------------------
if (!problems.length) { console.log('Güvenlik muhafızı: temiz (' + files.length + ' dosya tarandı).'); process.exit(0); }
console.log('Güvenlik muhafızı: ' + problems.length + ' sorun');
for (const p of problems) console.log('- [' + p.kind + '] ' + p.file + (p.line ? ':' + p.line : '') + ' — ' + p.what);
process.exit(1);
