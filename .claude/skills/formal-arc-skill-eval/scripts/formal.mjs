#!/usr/bin/env node
// Formal checks: runs TLA+ models, Lean proofs and other verifiers against claims about this repo's code.
// Copied from arc-formal-verification/assets/formal.mjs. No dependencies. Node 20 or later.
//
//   formal.mjs setup [tla|lean]     fetch the pinned tools (checked by SHA-256) into ~/.cache/arc-formal
//   formal.mjs verify [claim ...]   everything below for each claim; the one command to run on a change
//   formal.mjs check  [claim ...]   the claim is well formed, and the code it describes has not changed. Needs no tools
//   formal.mjs run    [claim ...]   the checker, and the bridge to the real code
//   formal.mjs break  [claim ...]   each listed break must be caught
//   formal.mjs sync   <claim>       record that the claim describes the code as it is now, after you confirmed it
//   formal.mjs show   [claim ...]   the claim in plain words
//   formal.mjs chart  <claim>       the claim as Mermaid, in the words of its chart.mjs: states and steps, or what rests on what
//   formal.mjs edges  <claim>       a TLA+ claim's whole state graph as JSON lines, as the bridge gets it in $EDGES
//   formal.mjs walks  <claim>       paths from a first state that together take every edge, as the bridge gets them in $WALKS
//
//   --skill <dir>  the formal skill's folder (default: above this script)   --root <dir>  the repo
//
// Exit 0: every result is as the claim records it. Read the verdict line: a claim can record that the code breaks its
// promise (FINDING), or that nothing ties it to the code (MODEL). 1: a property, the bridge or a break failed, or the
// claim is stale or unfinished. 2: the claim, the bridge or a tool is wrong, so nothing was shown.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, createWriteStream, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const die = (message) => { console.error(message); process.exit(2); };
const argv = process.argv.slice(2);
const options = {};
const args = [];
for (let i = 0; i < argv.length; i++) {
  const [, flag, joined] = /^--(skill|root)(?:=(.*))?$/.exec(argv[i]) ?? [];
  if (!flag) { if (argv[i].startsWith('--') && argv[i] !== '--help') die(`unknown option ${argv[i]}`); args.push(argv[i]); continue; }
  options[flag] = joined ?? argv[++i] ?? die(`--${flag} needs a value`);
}
const [command, ...rest] = args;
const skillDir = realpathSync(options.skill ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const git = (cwd, ...params) => { try { return execFileSync('git', ['-C', cwd, ...params], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 28 }).trim(); } catch { return null; } };
const root = realpathSync(options.root ?? git(skillDir, 'rev-parse', '--show-toplevel') ?? die('not in a git repository: pass --root <repo>'));
const sha = (data) => createHash('sha256').update(data).digest('hex');
const scratch = join(root, '.verify', 'formal');
const tempDir = (name) => { mkdirSync(scratch, { recursive: true }); const g = join(root, '.verify', '.gitignore'); if (!existsSync(g)) writeFileSync(g, '*\n'); return mkdtempSync(join(scratch, `${name}-`)); };
const temps = [];
const temp = (name) => { const d = tempDir(name); temps.push(d); return d; };
const clean = () => { for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true }); };
process.on('exit', clean);
process.on('uncaughtException', (error) => { console.error(`formal.mjs itself failed, so nothing was shown: ${error.stack}`); process.exit(2); });
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(2));

// Pinned tools ----------------------------------------------------------------------------

const cache = process.env.ARC_FORMAL_CACHE ?? join(homedir(), '.cache', 'arc-formal');
const platform = `${process.platform}-${process.arch}`;
const JRE = 'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.5%2B11/OpenJDK21U-jre_';
const LEAN = 'https://github.com/leanprover/lean4/releases/download/v4.36.0/lean-4.36.0-';
const TOOLS = {
  tlc: { name: 'tla2tools-1.7.4.jar', url: 'https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar', sha: '936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88' },
  jre: {
    'linux-x64': { name: 'jre-21.0.5', url: `${JRE}x64_linux_hotspot_21.0.5_11.tar.gz`, sha: '553dda64b3b1c3c16f8afe402377ffebe64fb4a1721a46ed426a91fd18185e62' },
    'linux-arm64': { name: 'jre-21.0.5', url: `${JRE}aarch64_linux_hotspot_21.0.5_11.tar.gz`, sha: 'e4d02c33aeaf8e1148c1c505e129a709c5bc1889e855d4fb4f001b1780db42b4' },
    'darwin-x64': { name: 'jre-21.0.5', url: `${JRE}x64_mac_hotspot_21.0.5_11.tar.gz`, sha: '0e0dcb571f7bf7786c111fe066932066d9eab080c9f86d8178da3e564324ee81' },
    'darwin-arm64': { name: 'jre-21.0.5', url: `${JRE}aarch64_mac_hotspot_21.0.5_11.tar.gz`, sha: '12249a1c5386957c93fc372260c483ae921b1ec6248a5136725eabd0abc07f93' },
  },
  lean: {
    'linux-x64': { name: 'lean-4.36.0', url: `${LEAN}linux.tar.zst`, sha: '2b7ab1ed8b92d2e6abfaf41344823b510064dbc9c0260cac73eb496ab2dea6eb' },
    'linux-arm64': { name: 'lean-4.36.0', url: `${LEAN}linux_aarch64.tar.zst`, sha: '35471998152191ef809418ce5bf61f8fc5f209e5e3be05b48bdc4949fdb3e726' },
    'darwin-x64': { name: 'lean-4.36.0', url: `${LEAN}darwin.tar.zst`, sha: '476f9dcf7bee6a070e39a6b15cab7ada48b0086bd91d6e61aa1a454d3da409ce' },
    'darwin-arm64': { name: 'lean-4.36.0', url: `${LEAN}darwin_aarch64.tar.zst`, sha: '49acada8749ad1343eff1224a3d2510ac61ed53363d37b5e738e8c587e7deabd' },
  },
};
const tool = (kind) => (kind === 'tlc' ? TOOLS.tlc : TOOLS[kind][platform] ?? die(`no pinned ${kind} for ${platform}`));
const hashFile = async (path) => { const h = createHash('sha256'); await pipeline(createReadStream(path), h); return h.digest('hex'); };
async function fetchTool(kind) {
  const t = tool(kind), at = join(cache, t.name);
  if (existsSync(at)) return console.log(`have ${t.name}`);
  mkdirSync(cache, { recursive: true });
  const file = `${at}.part-${process.pid}`, dir = `${at}.unpack-${process.pid}`;
  try {
    console.log(`fetching ${t.url}`);
    const r = await fetch(t.url);
    if (!r.ok) die(`${t.url} answered ${r.status}`);
    await pipeline(Readable.fromWeb(r.body), createWriteStream(file));
    const got = await hashFile(file);
    if (got !== t.sha) die(`${t.url} has SHA-256 ${got}, not the pinned ${t.sha}. Not used`);
    if (kind === 'tlc') renameSync(file, at);
    else {
      mkdirSync(dir);
      const u = spawnSync('tar', [...(t.url.endsWith('.zst') ? ['--zstd'] : []), '-xf', file, '--strip-components=1', '-C', dir], { stdio: 'inherit' });
      if (u.status !== 0) die(`could not unpack ${t.name}${t.url.endsWith('.zst') ? ' (tar needs zstd)' : ''}`);
      renameSync(dir, at);
    }
    console.log(`ready ${t.name}`);
  } finally { rmSync(file, { force: true }); rmSync(dir, { recursive: true, force: true }); }
}
const java = () => [join(cache, tool('jre').name, 'bin', 'java'), join(cache, tool('jre').name, 'Contents', 'Home', 'bin', 'java')].find(existsSync) ?? die('Java is not set up: run formal.mjs setup tla');
const jar = () => { const p = join(cache, TOOLS.tlc.name); return existsSync(p) ? p : die('TLC is not set up: run formal.mjs setup tla'); };
const leanBin = () => { const p = join(cache, tool('lean').name, 'bin', 'lean'); return existsSync(p) ? p : die('Lean is not set up: run formal.mjs setup lean'); };

// Claims ----------------------------------------------------------------------------------

const claimsDir = join(skillDir, 'claims');
const KINDS = ['tla', 'lean', 'command'];
const textField = (v) => typeof v === 'string' && v.trim() !== '' && !/\b(TODO|TBD|FIXME)\b/.test(v);
const occurrences = (text, part) => text.split(part).length - 1;
const properties = (c) => (c.kind === 'tla' ? [...(c.invariants ?? []), ...(c.temporal ?? [])] : c.kind === 'lean' ? c.theorems ?? [] : c.properties ?? ['run']);
const claimFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? claimFiles(join(dir, f.name)) : f.name === 'sync.json' || f.name === 'chart.mjs' ? [] : [join(dir, f.name)])).sort();
const claimSha = (dir) => sha(claimFiles(dir).map((f) => `${relative(dir, f)} ${sha(readFileSync(f))}`).join('\n'));
const inRoot = (path) => { const full = resolve(root, path); return relative(root, full).startsWith('..') ? null : full; };

/** Where the spec states a property. */
function span(kind, text, p) {
  const at = text.search(new RegExp(kind === 'tla' ? `^${p}\\s*==` : `^\\s*(theorem|lemma)\\s+${p}\\b`, 'm'));
  if (at < 0) return [-1, -1];
  const rest = text.slice(at + 1).search(kind === 'tla' ? /\n\s*\n|\n\w+(\([^)]*\))?\s*==|\n\\\*|\n={4}/ : /\n\s*(@\[.*\]\s*)?((private|protected|partial|noncomputable)\s+)*(def|theorem|lemma|structure|inductive|abbrev|instance|class|\/--|end|namespace|section)\b/);
  return [at, rest < 0 ? text.length : at + 1 + rest];
}

function readClaim(id) {
  const dir = join(claimsDir, id);
  const file = join(dir, 'claim.json');
  const todo = []; // what `run` can do without, and `break` and `sync` cannot
  const problems = [], drift = []; // drift: the code moved on and the claim did not. The checks still run
  let c;
  try { c = JSON.parse(readFileSync(file, 'utf8')); } catch (error) { return { id, dir, c: null, problems: [`claim.json: ${error.message}`], todo, covers: [], stale: [], drift: [] }; }
  for (const k of ['promise', 'harm', 'bounds']) if (!textField(c[k])) problems.push(`"${k}" must be a plain sentence, with nothing left to do`);
  for (const k of ['assumptions', 'notCovered']) if (!Array.isArray(c[k]) || c[k].length === 0 || !c[k].every(textField)) todo.push(`"${k}" must list at least one sentence: nothing verified covers everything`);
  if (!KINDS.includes(c.kind)) problems.push(`"kind" must be one of ${KINDS.join(', ')}`);
  if (c.kind === 'command' && c.properties !== undefined && (!Array.isArray(c.properties) || !c.properties.every((p) => typeof p === 'string'))) return { id, dir, c, problems: ['"properties" must list the names the program checks'], todo, covers: [], stale: [], drift: [] };
  const props = properties(c);
  for (const p of props) if (!/^[\w.']+$/.test(p)) problems.push(`${JSON.stringify(p)} is not a name`);
  // Only values for constants: a CONSTRAINT would hide states and still say that all were checked.
  for (const l of c.constants ?? []) if (typeof l !== 'string' || !/^\w+ *(=|<-) *[^\n\r]+$/.test(l)) problems.push(`"constants" takes lines like "Keys = {k1, k2}", not ${JSON.stringify(l)}`);
  if (props.length === 0) problems.push(`no ${c.kind === 'lean' ? '"theorems"' : c.kind === 'command' ? '"properties"' : '"invariants" or "temporal"'}`);
  const spec = textField(c.spec) ? join(dir, c.spec) : null;
  const specText = spec && existsSync(spec) ? readFileSync(spec, 'utf8') : '';
  if (c.kind === 'command') { if (!Array.isArray(c.run) || c.run.length === 0) problems.push('"run" must be a command and its arguments'); } else if (!specText) problems.push('"spec" must name a file in the claim');
  if (c.kind === 'tla' && specText && !new RegExp(`MODULE\\s+${basename(c.spec, '.tla')}\\b`).test(specText)) problems.push(`${c.spec} must hold MODULE ${basename(c.spec, '.tla')}`);
  for (const p of c.kind === 'command' ? [] : props) if (specText && !new RegExp(`(^|\\n)\\s*(theorem\\s+)?${p}\\b`).test(specText)) problems.push(`${c.spec} does not define ${p}`);
  if (c.kind !== 'command' && (!Array.isArray(c.reaches) || c.reaches.length === 0)) todo.push(c.kind === 'tla' ? '"reaches" must name at least one interesting state the model can get to, so that a pass is not empty' : '"reaches" must hold at least one Lean example that meets the theorems\' conditions, so that a pass is not empty');

  // Each part of the model points at code, by text that is in one place in one file.
  const covers = new Set();
  const cover = (f) => { // a file, or every file in a folder
    const full = inRoot(f);
    if (!full || !existsSync(full)) return false;
    if (!statSync(full).isDirectory()) covers.add(f);
    else for (const x of git(root, 'ls-files', '-co', '--exclude-standard', '-z', '--', f)?.split('\0').filter(Boolean) ?? []) if (existsSync(join(root, x)) && statSync(join(root, x)).isFile()) covers.add(x);
    return true;
  };
  const map = Array.isArray(c.map) ? c.map : [];
  if (map.length === 0) problems.push('"map" is empty: no part of the claim points at code');
  for (const m of map) {
    if (!textField(m.model)) { problems.push('a "map" line has no "model"'); continue; }
    if (textField(m.outside)) continue;
    const full = textField(m.code) ? inRoot(m.code) : null;
    if (!full || !existsSync(full)) { (full ? drift : problems).push(`map ${m.model}: no such code file: ${m.code}`); continue; }
    covers.add(m.code);
    const n = textField(m.anchor) ? occurrences(readFileSync(full, 'utf8'), m.anchor) : 0;
    if (n !== 1) drift.push(`map ${m.model}: the anchor is in ${m.code} ${n} times, and must be there once: ${m.anchor}`);
  }
  if (covers.size === 0 && drift.length === 0) problems.push('the map names no code at all');
  for (const f of c.covers ?? []) if (!cover(f)) drift.push(`"covers": no such file: ${f}`);
  for (const [f, why] of Object.entries(c.ignores ?? {})) if (!textField(why)) problems.push(`"ignores" must say why changes in ${f} cannot matter`);
  const mapped = new Set(map.map((m) => m.model));
  if (c.kind === 'lean') {
    const helpers = c.helpers ?? {};
    for (const [, name] of specText.replace(/--.*$/gm, '').replace(/\/-[\s\S]*?-\//g, '').matchAll(/^\s*(?:@\[[^\]]*\]\s*)?(?:(?:partial|private|protected|noncomputable|nonrec|local|scoped)\s+)*(?:def|abbrev|structure|inductive|class|instance)\s+([\w.']+|:)/gm)) if (!mapped.has(name) && !textField(helpers[name]) && name !== 'main') problems.push(`${c.spec} defines ${name}, which "map" does not point at code. If it stands for no code, say what it is for in "helpers"`);
  }
  if (c.kind !== 'command') {
    if (c.bridge !== undefined) { const b = textField(c.bridge) ? join(dir, c.bridge) : null; if (!b || !existsSync(b)) problems.push('"bridge" must name an executable in the claim'); else if (!(statSync(b).mode & 0o111)) problems.push(`${c.bridge} is not executable`); }
    else if (!textField(c.noBridge)) todo.push('no "bridge" runs the real code beside the model. Write one, or say in "noBridge" why that cannot be done');
  }
  const findings = c.findings ?? [];
  for (const f of findings) { if (!props.includes(f.property)) problems.push(`a finding names ${f.property}, which is not a property of the claim`); if (!textField(f.says)) problems.push(`the finding on ${f.property} must say what happens, in plain words`); }
  const breaks = Array.isArray(c.breaks) ? c.breaks : [];
  for (const b of breaks) {
    if (!textField(b.name)) problems.push('a break has no "name"');
    const target = b.in === 'spec' ? spec : textField(b.in) ? inRoot(b.in) : null;
    if (!target || (b.in === 'spec' && !existsSync(target))) { problems.push(`break "${b.name}": "in" must be "spec" or a file in the repo`); continue; }
    if (!existsSync(target)) { drift.push(`break "${b.name}": no such file: ${b.in}`); continue; }
    if (b.in !== 'spec') { covers.add(b.in); if (b.fails !== 'bridge' && b.fails !== 'run') problems.push(`break "${b.name}": a break in the code must be caught by "bridge"${c.kind === 'command' ? ' or "run"' : ''}`); } else if (!props.includes(b.fails)) problems.push(`break "${b.name}": "fails" must name a property`);
    if (b.in === 'spec') for (const p of c.kind === 'command' ? [] : props) { const [from, to] = span(c.kind, specText, p), at = specText.indexOf(b.find); if (at >= 0 && at < to && at + b.find.length > from) problems.push(`break "${b.name}" changes ${p} itself: break the model, not the promise`); }
    const n = typeof b.find === 'string' && b.find ? occurrences(readFileSync(target, 'utf8'), b.find) : 0;
    if (n !== 1) drift.push(`break "${b.name}": "find" is in ${b.in} ${n} times, and must be there once`);
    if (typeof b.replace !== 'string' || b.replace === b.find) problems.push(`break "${b.name}": "replace" must change something`);
    if (c.kind === 'lean' && b.in === 'spec' && !textField(b.disproof)) problems.push(`break "${b.name}": a proof can stop compiling for many reasons, so "disproof" must be a Lean proof of the opposite of ${b.fails}`);
  }
  const found = new Set(findings.map((f) => f.property));
  // A command claim's breaks are all caught by "run": the next line asks for one.
  if (c.kind !== 'command') for (const p of props) if (!found.has(p) && !breaks.some((b) => b.fails === p)) todo.push(`no break shows that ${p} can fail`);
  if (c.bridge && !breaks.some((b) => b.in !== 'spec' && b.fails === 'bridge')) todo.push('no break in the real code shows that the bridge can fail');
  if (c.kind === 'command' && !breaks.some((b) => b.in !== 'spec')) todo.push('no break in the real code');

  const stale = [...drift];
  const syncFile = join(dir, 'sync.json');
  if (!existsSync(syncFile)) stale.push('never synced: nobody has confirmed that it describes the code');
  else {
    const s = JSON.parse(readFileSync(syncFile, 'utf8'));
    const now = Object.fromEntries([...covers].map((f) => [f, sha(readFileSync(inRoot(f)))]));
    for (const f of new Set([...Object.keys(s.covered), ...covers])) if (s.covered[f] !== now[f]) stale.push(`${f} ${now[f] === undefined ? 'is gone or no longer covered' : s.covered[f] === undefined ? 'is newly covered' : 'changed'} since ${s.commit}: git diff ${s.commit} -- ${f}`);
    if (s.claim !== claimSha(dir)) stale.push(`the claim itself changed since ${s.commit}`);
  }
  return { id, dir, c, props, spec, specText, problems, todo, drift, covers: [...covers].sort(), stale, findings, breaks, mapped };
}
if (!existsSync(claimsDir) && !['setup', undefined, '--help'].includes(command)) die(`no claims: ${claimsDir} is missing`);
const allIds = existsSync(claimsDir) ? readdirSync(claimsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort() : [];
function pick(names) {
  for (const n of names) if (!allIds.includes(n)) die(`no claim "${n}". There are: ${allIds.join(', ') || 'none'}`);
  const ids = names.length === 0 ? allIds : names;
  if (ids.length === 0) die('no claims yet');
  return ids.map(readClaim);
}
/** What a result was seen on. */
const subject = (k) => sha([claimSha(k.dir), ...k.covers.map((f) => `${f} ${sha(readFileSync(inRoot(f)))}`), sha(readFileSync(fileURLToPath(import.meta.url)))].join('\n'));

// TLA+ ------------------------------------------------------------------------------------

/** Parses the values TLC prints: numbers, strings, booleans, model values, sets, sequences, records, functions. */
function tlaValue(text) {
  let i = 0;
  const ws = () => { while (/\s/.test(text[i] ?? '')) i++; };
  const eat = (s) => { ws(); if (!text.startsWith(s, i)) throw new Error(`expected ${s} at ${text.slice(i, i + 30)}`); i += s.length; };
  const at = (s) => { ws(); return text.startsWith(s, i); };
  const list = (close) => { const out = []; if (at(close)) { eat(close); return out; } for (;;) { out.push(value()); if (at(',')) eat(','); else { eat(close); return out; } } };
  const key = (v) => (typeof v === 'object' ? JSON.stringify(v) : String(v));
  function value() {
    ws();
    if (at('<<')) { eat('<<'); return list('>>'); }
    if (at('{')) { eat('{'); return { set: list('}') }; }
    if (at('[')) {
      eat('['); const out = {};
      if (at(']')) { eat(']'); return out; }
      for (;;) { ws(); const m = /^\w+/.exec(text.slice(i)); i += m[0].length; eat('|->'); out[m[0]] = value(); if (at(',')) eat(','); else { eat(']'); return out; } }
    }
    if (at('(')) { eat('('); const out = {}; for (;;) { const k = value(); eat(':>'); out[key(k)] = value(); if (at('@@')) eat('@@'); else { eat(')'); return out; } } }
    if (at('"')) { const m = /^"((?:[^"\\]|\\.)*)"/.exec(text.slice(i)); i += m[0].length; return m[1].replace(/\\(.)/g, '$1'); }
    const m = /^-?\w+/.exec(text.slice(i));
    if (!m) throw new Error(`cannot read the value ${text.slice(i, i + 40)}`);
    i += m[0].length;
    if (/^-?\d+$/.test(m[0])) { if (at('..')) { eat('..'); const to = value(); const out = []; for (let n = Number(m[0]); n <= to; n++) out.push(n); return { set: out }; } return Number(m[0]); }
    return m[0] === 'TRUE' ? true : m[0] === 'FALSE' ? false : m[0];
  }
  const v = value(); ws();
  if (i < text.length) throw new Error(`left over: ${text.slice(i, i + 40)}`);
  return v;
}
const tlaState = (text) => Object.fromEntries(text.trim().split(/(?:^|\n)\/\\ /).filter((p) => p.trim()).map((p) => { const [, name, v] = /^(\w+)\s*=\s*([\s\S]*)$/.exec(p.trim()); return [name, tlaValue(v)]; }));

function tlc(k, { text = k.specText, module = basename(k.c.spec, '.tla'), invariants = [], temporal = [], extra = [], dump = null, workers = 4, prints = null }) {
  const dir = temp('tlc');
  for (const f of claimFiles(k.dir)) if (f.endsWith('.tla')) copyFileSync(f, join(dir, basename(f)));
  writeFileSync(join(dir, k.c.spec), text);
  for (const [name, body] of extra) writeFileSync(join(dir, name), body);
  writeFileSync(join(dir, 'run.cfg'), ['SPECIFICATION Spec', ...(k.c.constants ?? []).map((l) => `CONSTANT ${l}`), ...invariants.map((l) => `INVARIANT ${l}`), ...temporal.map((l) => `PROPERTY ${l}`), `CHECK_DEADLOCK ${k.c.deadlock ? 'TRUE' : 'FALSE'}`, ''].join('\n'));
  const seconds = k.c.timeout ?? 300;
  const r = spawnSync(java(), ['-XX:+UseParallelGC', `-Xmx${k.c.memory ?? '2g'}`, `-Djava.io.tmpdir=${dir}`, '-cp', jar(), 'tlc2.TLC', '-tool', '-workers', temporal.length || dump ? '1' : String(workers), '-coverage', '1', '-metadir', join(dir, 'meta'), ...(dump ? ['-dump', 'dot,actionlabels', dump] : []), '-config', 'run.cfg', `${module}.tla`], { cwd: dir, encoding: 'utf8', timeout: seconds * 1000, maxBuffer: 1 << 29 });
  if (r.error?.code === 'ETIMEDOUT') return { status: 'ERROR', why: `TLC did not finish in ${seconds} s. Make the bounds smaller, or set "timeout"` };
  const messages = [...(r.stdout ?? '').matchAll(/@!@!@STARTMSG (\d+):(\d+) @!@!@\n([\s\S]*?)\n?@!@!@ENDMSG \1 @!@!@/g)].map((m) => ({ code: Number(m[1]), severe: m[2] === '1', body: m[3] }));
  const all = (code) => messages.filter((m) => m.code === code).map((m) => m.body);
  const trace = all(2217).map((b) => { const [head, ...lines] = b.split('\n'); return { action: /^\d+: <(\w+)/.exec(head)?.[1] ?? head, line: /line (\d+)/.exec(head)?.[1], state: tlaState(lines.join('\n')) }; });
  const loop = [...all(2122), ...all(2218)].map((b) => (/Stuttering/.test(b) ? 'and then nothing more happens' : `and then back to step ${/(\d+):/.exec(b)?.[1]}`))[0];
  const counts = /(\d+) states generated.*?(\d+) distinct states found.*?(\d+) states left/s.exec(all(2199).at(-1) ?? '');
  const taken = {};
  for (const m of (r.stdout ?? '').matchAll(/^<(\w+) line \d+, col \d+ to line \d+, col \d+ of module (\w+)(?: \([^)]*\))?>: (\d+):(\d+)/gm)) if (m[1] !== 'Init') taken[m[1]] = Number(m[4]);
  if (prints) prints.push(...(r.stdout ?? '').split('\n').filter((l) => l.startsWith('"[') && l.includes('chartBroken')));
  const out = { distinct: Number(counts?.[2] ?? 0), taken, trace, loop };
  if (r.status === 0 && all(2193).length > 0 && Number(counts?.[3]) === 0) return { status: 'PASS', ...out };
  if ([11, 12, 13].includes(r.status)) {
    // Several workers find a counterexample sooner, and one finds the shortest.
    if (workers > 1 && !temporal.length) return tlc(k, { text, module, invariants, temporal, extra, dump, workers: 1 });
    return { status: 'FAIL', property: r.status === 11 ? 'deadlock' : r.status === 13 ? temporal.join(', ') : /Invariant (\w+) is violated/.exec([...all(2110), ...all(2107)].join('\n'))?.[1], ...out };
  }
  const said = (list) => list.map((m) => m.body).join('\n').trim();
  return { status: 'ERROR', why: (said(messages.filter((m) => m.severe)) || said(messages.filter((m) => [1000, 2171].includes(m.code))) || r.stderr || String(r.error ?? r.stdout)).slice(0, 2500) };
}
const plain = (v) => (Array.isArray(v) ? `<<${v.map(plain).join(', ')}>>` : v && typeof v === 'object' ? (Array.isArray(v.set) && Object.keys(v).length === 1 ? `{${v.set.map(plain).join(', ')}}` : `[${Object.entries(v).map(([a, b]) => `${a}: ${plain(b)}`).join(', ')}]`) : String(v));
function story(k, r) {
  const where = (action) => { const all = (k.c.map ?? []).filter((x) => x.model === action).map((m) => m.outside ?? `${m.code}: ${m.anchor.trim()}`); return all.length ? `  (${all.join('; ')})` : ''; };
  const lines = r.trace.map((s, i) => {
    if (i === 0) return `  1. at the start: ${Object.entries(s.state).map(([n, v]) => `${n} = ${plain(v)}`).join('; ')}`;
    const before = r.trace[i - 1].state;
    const changed = Object.entries(s.state).filter(([n, v]) => JSON.stringify(v) !== JSON.stringify(before[n])).map(([n, v]) => `${n}: ${plain(before[n])} -> ${plain(v)}`);
    return `  ${i + 1}. ${s.action}${where(s.action)}\n       ${changed.join('\n       ') || 'nothing changes'}`;
  });
  return [...lines, ...(r.loop ? [`  ${r.loop}`] : [])].join('\n');
}
function edges(k) {
  const dir = temp('dump');
  const r = tlc(k, { dump: join(dir, 'graph.dot') });
  if (r.status !== 'PASS') return { status: 'ERROR', why: `the state graph could not be made: ${r.why ?? r.status}` };
  const dot = readFileSync(join(dir, 'graph.dot'), 'utf8');
  const states = new Map(), starts = new Set(), graph = [], actions = [], lines = [];
  const unescape = (s) => s.replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c));
  for (const [, id, text, style] of dot.matchAll(/^(-?\d+) \[label="((?:[^"\\]|\\.)*)"(,style = filled)?/gm)) { states.set(id, tlaState(unescape(text))); if (style) starts.add(id); }
  for (const [, from, to, action] of dot.matchAll(/^(-?\d+) -> (-?\d+) \[label="([^"]*)"/gm)) { graph.push([from, to]); actions.push(action); lines.push(JSON.stringify({ action, from: states.get(from), to: states.get(to) })); }
  if (lines.length === 0 || states.size !== r.distinct) return { status: 'ERROR', why: `read ${states.size} of ${r.distinct} states and ${lines.length} edges from TLC's graph` };
  return { status: 'PASS', lines, walks: () => walks(starts, graph), states: states.size, graph: { states, starts, edges: graph, actions } };
}
/** Paths from a first state that together take every edge. Each is a list of line numbers in the edges, from 0. */
function walks(starts, graph) {
  const out = new Map();
  graph.forEach(([from], i) => (out.get(from) ?? out.set(from, []).get(from)).push(i));
  const into = new Map(), queue = [...starts]; // the edge that first reached each state
  const seen = new Set(starts);
  for (let q = 0; q < queue.length; q++) for (const e of out.get(queue[q]) ?? []) if (!seen.has(graph[e][1])) { seen.add(graph[e][1]); into.set(graph[e][1], e); queue.push(graph[e][1]); }
  const left = new Set(graph.keys()), paths = [];
  // The farthest states first: the way to them takes many edges of the nearer ones.
  for (const s of queue.reverse()) for (const first of out.get(s) ?? []) {
    if (!left.has(first)) continue;
    const path = [first];
    for (let at = s; into.has(at); at = graph[path[0]][0]) path.unshift(into.get(at));
    for (const e of path) left.delete(e);
    for (;;) { const next = (out.get(graph[path.at(-1)][1]) ?? []).find((e) => left.has(e)); if (next === undefined) break; left.delete(next); path.push(next); }
    paths.push(path);
  }
  return paths.map((p) => JSON.stringify(p));
}
function runTla(k) {
  const found = new Set(k.findings.map((f) => f.property));
  const out = [];
  const invariants = (k.c.invariants ?? []).filter((p) => !found.has(p));
  const main = tlc(k, { invariants });
  if (main.status === 'ERROR') return [{ status: 'ERROR', text: main.why }];
  if (main.status === 'FAIL') return [{ status: 'FAIL', text: `${main.property} does not hold:\n${story(k, main)}` }];
  for (const p of invariants) out.push({ status: 'PASS', text: `${p} holds in all ${main.distinct} states` });
  for (const [action, n] of Object.entries(main.taken)) {
    if (n === 0) out.push({ status: 'FAIL', text: `${action} can never happen in the model, so nothing was checked about it` });
    if (!k.mapped.has(action)) out.push({ status: 'ERROR', text: `the model has the step ${action}, which "map" does not point at code or "outside"` });
  }
  if (Object.keys(main.taken).length === 0) out.push({ status: 'ERROR', text: 'TLC named no steps: write Next as named actions' });
  for (const m of k.mapped) if (!(m in main.taken)) out.push({ status: 'ERROR', text: `"map" has ${m}, which is not a step of the model` });
  for (const p of (k.c.temporal ?? []).filter((x) => !found.has(x))) {
    const r = tlc(k, { temporal: [p] });
    out.push(r.status === 'PASS' ? { status: 'PASS', text: `${p} holds on every run` } : { status: r.status, text: r.why ?? `${p} does not hold:\n${story(k, r)}` });
  }
  const module = basename(k.c.spec, '.tla');
  for (const p of k.c.reaches) {
    const r = tlc(k, { module: 'ReachCheck', invariants: ['NeverReached'], extra: [['ReachCheck.tla', `---- MODULE ReachCheck ----\nEXTENDS ${module}\nNeverReached == ~(${p})\n====\n`]] });
    out.push(r.status === 'FAIL' && r.trace.length < 2 ? { status: 'FAIL', text: `already true at the start, so it shows nothing: ${p}` } : r.status === 'FAIL' ? { status: 'PASS', text: `the model does get to: ${p} (${r.trace.length} states)` } : r.status === 'PASS' ? { status: 'FAIL', text: `the model never gets to: ${p}. A pass on states that cannot happen is empty` } : { status: 'ERROR', text: r.why });
  }
  for (const f of k.findings) {
    const r = tlc(k, (k.c.temporal ?? []).includes(f.property) ? { temporal: [f.property] } : { invariants: [f.property] });
    out.push(r.status === 'FAIL' ? { status: 'FINDING', text: `${f.property}: ${f.says}\n${story(k, r)}` } : r.status === 'PASS' ? { status: 'FAIL', text: `${f.property} is listed as a finding and now holds. If the code was fixed, remove the finding and add a break` } : { status: 'ERROR', text: r.why });
  }
  return out;
}

// Lean ------------------------------------------------------------------------------------

/** A spec without its comments and strings. */
const leanCode = (text) => text.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/--.*$/gm, '').replace(/\/-[\s\S]*?-\//g, '');
const AXIOMS = ['propext', 'Classical.choice', 'Quot.sound'];
function lean(text, seconds = 300) {
  const dir = temp('lean');
  const file = join(dir, 'Claim.lean');
  writeFileSync(file, text);
  const r = spawnSync(leanBin(), ['--json', file], { cwd: dir, encoding: 'utf8', timeout: seconds * 1000, maxBuffer: 1 << 28 });
  if (r.error) return { error: r.error.code === 'ETIMEDOUT' ? `Lean did not finish in ${seconds} s` : r.error.message };
  const messages = r.stdout.split('\n').filter((l) => l.startsWith('{')).map((l) => JSON.parse(l)).map((m) => ({ severity: m.severity, line: m.pos?.line ?? 0, text: m.data }));
  if (r.status !== 0 && !messages.some((m) => m.severity === 'error')) return { error: (r.stderr || r.stdout).slice(-1500) };
  return { messages };
}
function runLean(k) {
  // Nothing unproved, nothing that writes messages of its own, and nothing that changes what the text means.
  const cheat = /\b(sorry|sorryAx|admit)\b|^\s*(?:(?:private|protected|local|scoped|noncomputable)\s+)*(axiom|unsafe|opaque|run_cmd|run_elab|run_meta|elab|elab_rules|macro|macro_rules|syntax|initialize|builtin_initialize|import\s+Lean)\b|\b(implemented_by|extern|csimp)\b|\bset_option\s+(debug|warn)|#(eval|exit|reduce)\b/m.exec(leanCode(k.specText));
  if (cheat) return [{ status: 'ERROR', text: `${k.c.spec} uses ${cheat[0].trim()}: the result would rest on something Lean did not prove` }];
  const base = k.specText.split('\n').length;
  const reach = k.c.reaches.join('\n');
  const head = `${k.specText}\n${reach}\n`;
  const text = `${head}${k.props.map((p) => `#check @${p}\n#print axioms ${p}`).join('\n')}\n`;
  const r = lean(text, k.c.timeout);
  if (r.error) return [{ status: 'ERROR', text: r.error }];
  const errors = r.messages.filter((m) => m.severity === 'error');
  if (errors.length > 0) return errors.map((m) => ({ status: 'FAIL', text: m.line <= base ? `${k.c.spec}:${m.line}: ${m.text}` : `an example in "reaches" does not hold: ${m.text}` }));
  const first = head.split('\n').length;
  return k.props.map((p, i) => {
    const at = (line) => r.messages.find((m) => m.line === line)?.text; // by line: a spec can print anything
    const axioms = at(first + 2 * i + 1);
    const used = /axioms: \[([\s\S]*)\]/.exec(axioms ?? '')?.[1].split(',').map((s) => s.trim()) ?? [];
    if (!axioms?.startsWith(`'${p}' `)) return { status: 'ERROR', text: `Lean did not say what ${p} rests on` };
    const other = used.filter((a) => !AXIOMS.includes(a));
    if (other.length > 0) return { status: 'ERROR', text: `${p} rests on ${other.join(', ')}, which Lean did not prove` };
    const statement = at(first + 2 * i);
    const finding = k.findings.find((f) => f.property === p);
    return { status: finding ? 'FINDING' : 'PASS', text: `${finding ? `${finding.says} ` : ''}${p} is proved of the model, for every size${statement ? `: ${statement.replace(/^@?\S+ :\s*/, '').replace(/\s+/g, ' ')}` : ''}` };
  });
}

// Bridge and other verifiers --------------------------------------------------------------

/** The repo as it is on disk, for a break to be made in. Installed packages are linked, not copied. */
function codeCopy() {
  const dir = temp('code');
  const files = git(root, 'ls-files', '-co', '--exclude-standard', '-z')?.split('\0').filter(Boolean) ?? die('cannot list the repo files');
  for (const f of files) {
    const from = join(root, f), to = join(dir, f), kind = lstatSync(from, { throwIfNoEntry: false });
    if (!kind || kind.isDirectory()) continue;
    mkdirSync(dirname(to), { recursive: true });
    if (kind.isSymbolicLink()) symlinkSync(readlinkSync(from), to); else copyFileSync(from, to);
  }
  for (const d of new Set(['.', ...files.flatMap((f) => { const up = []; for (let x = dirname(f); x !== '.'; x = dirname(x)) up.push(x); return up; })])) for (const name of ['node_modules', '.venv', 'vendor']) {
    const from = join(root, d, name);
    if (existsSync(from) && !existsSync(join(dir, d, name))) packages(from, join(dir, d, name), dir);
  }
  return dir;
}
/** Links each installed package. One that is a link to another folder of this repo (a workspace) gets the copy of that folder. */
function packages(from, to, dir) {
  mkdirSync(to, { recursive: true });
  for (const e of readdirSync(from, { withFileTypes: true })) {
    const src = join(from, e.name);
    if (e.isDirectory() && e.name.startsWith('@')) { packages(src, join(to, e.name), dir); continue; }
    const real = existsSync(src) ? realpathSync(src) : src, inside = relative(root, real);
    const ours = e.isSymbolicLink() && !inside.startsWith('..') && !inside.split('/').includes('node_modules') && existsSync(join(dir, inside));
    symlinkSync(ours ? join(dir, inside) : real, join(to, e.name));
  }
}
function external(k, file, params, codeRoot, graph, loads = null) {
  const seconds = k.c.timeout ?? 300;
  const env = { ...process.env, CODE_ROOT: codeRoot, CLAIM_DIR: k.dir, SPEC: k.spec ?? '', EDGES: graph?.edges ?? '', WALKS: graph?.walks ?? '', FINDINGS: k.findings.map((f) => f.property).join(' '), ...(loads ? { NODE_V8_COVERAGE: loads } : {}) };
  if (k.c.kind === 'lean') env.LEAN = leanBin();
  const r = spawnSync(file, params, { cwd: codeRoot, env, encoding: 'utf8', timeout: seconds * 1000, maxBuffer: 1 << 28 });
  const said = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  if (r.error) return { status: 'ERROR', text: r.error.code === 'ETIMEDOUT' ? `did not finish in ${seconds} s` : r.error.message };
  const compared = Number(/^compared (\d+)/m.exec(said)?.[1] ?? 0);
  if (r.status === 0) return compared > 0 ? { status: 'PASS', text: `${compared} cases of the real code`, compared, said } : { status: 'ERROR', text: 'it passed without printing "compared <n>", so it is not known to have run the code' };
  // A crash also exits 1, and shows nothing: a real difference says how many cases differ.
  const differ = Number(/^differ (\d+)/m.exec(said)?.[1] ?? 0);
  if (r.status === 1 && differ > 0) return { status: 'FAIL', text: said.slice(0, 1500), said };
  return { status: 'ERROR', text: `exit ${r.status ?? r.signal} without "differ <n>", so it crashed and compared nothing${k.c.needs ? `. It needs: ${k.c.needs.join('; ')}` : ''}:\n${said.slice(-1500)}` };
}
function runBridge(k, codeRoot, graph, loads) { return external(k, join(k.dir, k.c.bridge), [], codeRoot, graph, loads); }
const runCommand = (k, codeRoot, loads) => external(k, k.c.run[0].includes('/') ? join(k.dir, k.c.run[0]) : k.c.run[0], k.c.run.slice(1), codeRoot, null, loads);
/** Code that the bridge ran in Node, and whose change would not make the claim stale. Node's coverage says what was loaded. */
function uncovered(k, loads) {
  const seen = new Set();
  for (const f of readdirSync(loads)) for (const { url } of JSON.parse(readFileSync(join(loads, f), 'utf8')).result) {
    if (!url.startsWith('file://')) continue;
    const full = fileURLToPath(url.split(/[?#]/)[0]);
    const path = relative(root, existsSync(full) ? realpathSync(full) : full);
    if (!path.startsWith('..') && !path.split('/').includes('node_modules') && relative(skillDir, join(root, path)).startsWith('..')) seen.add(path);
  }
  return [...seen].filter((f) => !k.covers.includes(f) && !Object.keys(k.c.ignores ?? {}).includes(f)).sort().map((f) => ({ status: 'TODO', text: `the bridge runs ${f}, and a change to it would not make the claim stale: add it to "covers", or to "ignores" with the reason` }));
}
/** A command claim's known findings: with $FINDINGS set, the program checks each apart and says `finding <name>` or `holds <name>`. */
function commandFindings(k, said) {
  const lines = said.split('\n');
  return k.findings.map((f) => {
    const at = lines.findIndex((l) => new RegExp(`^(finding|holds) ${f.property}\\b`).test(l));
    if (at < 0) return { status: 'ERROR', text: `the program did not report on ${f.property}: with ${f.property} in $FINDINGS it must print "finding ${f.property}" or "holds ${f.property}"` };
    if (lines[at].startsWith('holds')) return { status: 'FAIL', text: `${f.property} is listed as a finding and now holds. If the code was fixed, remove the finding and add a break` };
    const end = lines.findIndex((l, i) => i > at && /^(finding|holds|compared|differ) /.test(l));
    return { status: 'FINDING', text: `${f.property}: ${f.says}\n${lines.slice(at + 1, end < 0 ? at + 12 : Math.min(end, at + 12)).join('\n')}`.trimEnd() };
  });
}
function graphFor(k) {
  if (k.c.kind !== 'tla') return { file: null };
  const e = edges(k);
  if (e.status !== 'PASS') return { error: e.why };
  const file = join(temp('edges'), 'edges.jsonl');
  writeFileSync(file, `${e.lines.join('\n')}\n`);
  const paths = join(dirname(file), 'walks.jsonl');
  writeFileSync(paths, `${e.walks().join('\n')}\n`);
  return { file: { edges: file, walks: paths } };
}

function run(k) {
  if (k.c.kind === 'command') { const loads = temp('loads'), r = runCommand(k, root, loads); return [{ status: r.status, text: r.status === 'PASS' ? `the code was checked on ${r.text}` : r.text }, ...(r.status === 'ERROR' ? [] : commandFindings(k, r.said)), ...uncovered(k, loads)]; }
  const out = k.c.kind === 'tla' ? runTla(k) : runLean(k);
  if (!k.c.bridge) out.push({ status: 'MODEL', text: `nothing runs the real code beside this: ${k.c.noBridge}` });
  else if (k.c.kind === 'lean' && bad(out)) out.push({ status: 'FAIL', text: 'bridge: not run, because the spec does not compile' });
  else if (!out.some((r) => r.status === 'ERROR')) {
    const g = graphFor(k);
    const loads = temp('loads');
    const r = g.error ? { status: bad(out) ? 'SKIP' : 'ERROR', text: g.error } : runBridge(k, root, g.file, loads);
    out.push({ status: r.status, text: r.status === 'PASS' ? `bridge: the model agrees with ${r.text}` : `${r.status === 'FAIL' ? 'bridge: the model and the real code differ, so nothing above says anything about the code' : 'bridge'}: ${r.text}` }, ...uncovered(k, loads));
  }
  return out;
}
function* breakAll(k) {
  let graph;
  if (k.todo.length > 0) { yield { status: 'SKIP', text: 'the breaks were not tried: the claim is unfinished' }; return; }
  if (!passed(k)) { yield { status: 'SKIP', text: 'the breaks were not tried: the claim does not pass unbroken, so a break that fails would show nothing' }; return; }
  for (const b of k.breaks) yield one(b);
  function one(b) {
    const caught = (text) => ({ status: 'PASS', text: `caught: ${b.name} (${text})` });
    const missed = (text) => ({ status: 'FAIL', text: `not caught: ${b.name}. ${text}` });
    if (b.in !== 'spec') {
      const from = join(root, b.in);
      if (!existsSync(from) || occurrences(readFileSync(from, 'utf8'), b.find) !== 1) return { status: 'ERROR', text: `break "${b.name}" no longer fits the code: write it again` };
      const dir = codeCopy();
      const file = join(dir, b.in);
      writeFileSync(file, readFileSync(file, 'utf8').replace(b.find, () => b.replace));
      let r;
      if (b.fails === 'run') r = runCommand(k, dir);
      else { graph ??= graphFor(k); if (graph.error) return { status: 'ERROR', text: graph.error }; r = runBridge(k, dir, graph.file); }
      return r.status === 'FAIL' ? caught(`${b.fails}: ${r.text.split('\n').filter((l) => l.trim()).slice(0, 5).join('\n')}`.slice(0, 600)) : r.status === 'PASS' ? missed(`The ${b.fails} still passes on broken code`) : { status: 'ERROR', text: `break "${b.name}": the ${b.fails} broke instead of failing: ${r.text}` };
    }
    if (occurrences(k.specText, b.find) !== 1) return { status: 'ERROR', text: `break "${b.name}" no longer fits the spec: write it again` };
    const text = k.specText.replace(b.find, () => b.replace);
    if (k.c.kind === 'tla') {
      const r = tlc(k, { text, ...((k.c.temporal ?? []).includes(b.fails) ? { temporal: [b.fails] } : { invariants: [b.fails] }) });
      return r.status === 'FAIL' && r.property === b.fails && r.trace.length < 2 ? missed(`${b.fails} fails before any step: break a step, not the start`) : r.status === 'FAIL' && r.property === b.fails ? caught(`${b.fails} fails in ${r.trace.length} steps`) : r.status === 'PASS' ? missed(`${b.fails} still holds`) : { status: 'ERROR', text: `break "${b.name}": ${r.why ?? `${r.property} failed, not ${b.fails}`}` };
    }
    // A proof can stop compiling for reasons of style. The disproof is of the theorem's own statement, as the broken version has it.
    const base = text.split('\n').length;
    const r = lean(`${text}\ntheorem brokenVersionIsWrong : ¬ (type_of% @${b.fails}) := ${b.disproof}\n#print axioms brokenVersionIsWrong\n#print axioms ${b.fails}\n`, k.c.timeout);
    if (r.error) return { status: 'ERROR', text: r.error };
    const says = (name) => r.messages.map((m) => m.text).find((t) => t.startsWith(`'${name}' `)) ?? '';
    const wrong = r.messages.find((m) => m.line > base && m.severity === 'error');
    if (wrong || !says('brokenVersionIsWrong') || /sorryAx|ofReduceBool/.test(says('brokenVersionIsWrong'))) return { status: 'ERROR', text: `break "${b.name}": the disproof of ${b.fails} does not hold, so it is not shown that the broken version is wrong: ${wrong?.text ?? says('brokenVersionIsWrong')}` };
    return /sorryAx/.test(says(b.fails)) ? caught(`${b.fails} no longer proves, and its opposite does`) : missed(`${b.fails} still proves`);
  }
}

// Charts ----------------------------------------------------------------------------------

const COLORS = { blue: '#c3e0ff', orange: '#f0d3bf', purple: '#e0d0f5', yellow: '#f5e9a8', teal: '#bfe6df', tan: '#e6dcc8', pink: '#f6d0e0' };
/** Text that is safe in a Mermaid label. */
const mm = (text) => String(text).replace(/\s+/g, ' ').replace(/"/g, "'").replace(/[#;]/g, ',').replace(/:/g, ' -').replace(/[{}<>]/g, (c) => ({ '{': '(', '}': ')', '<': '‹', '>': '›' })[c]).trim();
const same = (v) => JSON.stringify(v, (key, x) => (key === 'set' && Array.isArray(x) ? x.map((y) => same(y)).sort() : x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

/** The states that break each invariant, and the shortest way to the first. Reads it from TLC, not from the claim's findings. */
function broken(k, graph) {
  const byValue = new Map([...graph.states].map(([id, v]) => [same(v), id]));
  const variables = Object.keys(graph.states.values().next().value);
  const all = k.c.invariants ?? [], found = new Map();
  if (all.length > 0) {
    const prints = [];
    const record = `[${variables.map((v) => `${v} |-> ${v}`).join(', ')}]`;
    const module = `---- MODULE ChartCheck ----\nEXTENDS ${basename(k.c.spec, '.tla')}\nChartTLC == INSTANCE TLC\n${all.map((p) => `Broken${p} == ${p} \\/ ChartTLC!PrintT(ChartTLC!ToString([chartBroken |-> "${p}", chartState |-> ${record}]))`).join('\n')}\n====\n`;
    const r = tlc(k, { module: 'ChartCheck', invariants: all.map((p) => `Broken${p}`), extra: [['ChartCheck.tla', module]], workers: 1, prints });
    if (r.status !== 'PASS') die(`the states that break a promise could not be found: ${r.why ?? r.status}`);
    for (const line of new Set(prints)) {
      const { chartBroken: p, chartState: value } = tlaValue(line.slice(1, -1).replace(/\\(["\\])/g, '$1'));
      const id = byValue.get(same(value)) ?? die(`TLC named a state that is not in the graph: ${line}`);
      (found.get(p) ?? found.set(p, new Set()).get(p)).add(id);
    }
  }
  const paths = new Map();
  for (const p of found.keys()) paths.set(p, tlc(k, { invariants: [p], workers: 1 }));
  for (const p of k.c.temporal ?? []) { const r = tlc(k, { temporal: [p] }); if (r.status === 'FAIL') paths.set(p, r); else if (r.status === 'ERROR') die(r.why); }
  return { found, paths };
}

async function chartTla(k) {
  const file = join(k.dir, 'chart.mjs');
  if (!existsSync(file)) die(`${k.id} has no chart.mjs. Write one that says what a reader sees: export const charts = [{ title, state: (vars) => 'Saving', step: (action, from, to) => 'the server answers' }]`);
  const { charts } = await import(pathToFileURL(file));
  if (!Array.isArray(charts) || charts.length === 0) die('chart.mjs must export "charts", a list of { title, state, step }');
  const e = edges(k);
  if (e.status !== 'PASS') die(e.why);
  const { states, starts, edges: list, actions } = e.graph;
  const { found, paths } = broken(k, e.graph);
  // The comment above a property is its sentence.
  const promise = (p) => (new RegExp(`((?:^[ \\t]*\\\\\\*.*\\n)+)${p}[ \\t]*==`, 'm').exec(k.specText)?.[1].replace(/^.*-{4}.*\n/gm, '').replace(/^[ \t]*\\\*+ ?/gm, '').replace(/\s+/g, ' ').trim().replace(/\.$/, '') || p);
  // Breaks that some chart has a name for, so that the others need not mark every state.
  const named = new Set();
  for (const [p, ids] of found) for (const c of charts) {
    if (typeof c.state !== 'function') continue;
    const total = new Map(), hit = new Map();
    for (const [id, v] of states) { const l = c.state(v); total.set(l, (total.get(l) ?? 0) + 1); if (ids.has(id)) hit.set(l, (hit.get(l) ?? 0) + 1); }
    if ([...hit].some(([l, n]) => n === total.get(l))) named.add(p);
  }
  const quoted = (xs) => xs.map((x) => `"${x}"`).join(', ');
  const told = []; // for each chart, the words for a step of a bug path
  for (const c of charts) {
    if (typeof c.state !== 'function' || typeof c.step !== 'function' || !textField(c.title)) die('each chart needs a "title", a "state" and a "step"');
    const label = new Map(), names = new Map(), phase = new Map();
    for (const [id, v] of states) {
      const l = c.state(v);
      if (typeof l !== 'string' || l.trim() === '') die(`state() must name every state, and gave ${JSON.stringify(l)} for ${plain(v)}`);
      label.set(id, l);
      if (!names.has(l)) names.set(l, `s${names.size}`);
      const g = c.group?.(v);
      if (g !== undefined && g !== null) phase.set(l, phase.has(l) && phase.get(l) !== g ? null : g);
    }
    if (names.size > 60) die(`"${c.title}" has ${names.size} states, which nobody can read: give like states one name in state()`);
    const arrows = new Map(), hidden = new Map(), quiet = new Map();
    list.forEach(([from, to], i) => {
      const a = label.get(from), b = label.get(to), l = c.step(actions[i], states.get(from), states.get(to));
      if (l !== null && (typeof l !== 'string' || l.trim() === '')) die(`step() must name ${actions[i]}, or give null to hide it, and gave ${JSON.stringify(l)}`);
      if (a === b) { quiet.set(actions[i], (quiet.get(actions[i]) ?? 0) + 1); return; }
      const key = JSON.stringify([a, b, l]);
      if (l === null) hidden.set(JSON.stringify([a, b, actions[i]]), [a, b, actions[i]]); else arrows.set(key, [a, b, l]);
    });
    const start = new Set([...starts].map((id) => label.get(id)));
    const reached = new Set(start), queue = [...start];
    for (const at of queue) for (const [a, b] of arrows.values()) if (a === at && !reached.has(b)) { reached.add(b); queue.push(b); }
    const lost = [...names.keys()].filter((l) => !reached.has(l));
    if (lost.length > 0) die(`"${c.title}" hides the only way to ${lost.join(', ')}: name the step that leads there`);
    const stuck = [...new Set([...hidden.values()].map(([a]) => a))].filter((a) => ![...arrows.values()].some(([x]) => x === a));
    if (stuck.length > 0) die(`"${c.title}" hides every step out of ${stuck.join(', ')}, so it looks like an end: name one`);
    // A name that stands only for broken states is the break. Without one, the names that hold some are marked as such.
    const size = new Map();
    for (const l of label.values()) size.set(l, (size.get(l) ?? 0) + 1);
    const marks = new Map(), notes = [];
    for (const [p, ids] of found) {
      const count = new Map();
      for (const id of ids) count.set(label.get(id), (count.get(label.get(id)) ?? 0) + 1);
      const all = [...count.keys()].filter((l) => count.get(l) === size.get(l)), some = [...count.keys()].filter((l) => !all.includes(l));
      for (const l of all) marks.set(l, 'breaks');
      if (!named.has(p)) for (const l of some) if (!marks.has(l)) marks.set(l, 'mayBreak');
      notes.push(`- Broken rule: ${promise(p)} (${p}). ${all.length > 0 ? `Always in: ${quoted(all)}. ` : ''}${some.length > 0 ? `In some cases of: ${quoted(some)}.` : ''}${!named.has(p) ? ' No name in any chart stands for the break itself: give it one in state()' : ''}`);
    }
    const byValue = new Map([...states].map(([id, v]) => [same(v), id]));
    const onPath = new Set([...paths.values()].flatMap((r) => r.trace.map((t) => label.get(byValue.get(same(t.state))))));
    const groups = [...new Set([...phase.values()].filter(Boolean))];
    const lines = ['stateDiagram-v2', ...[...names].map(([l, n]) => `  state "${mm(l)}" as ${n}`), ...[...start].map((l) => `  [*] --> ${names.get(l)}`), ...[...arrows.values()].map(([a, b, l]) => `  ${names.get(a)} --> ${names.get(b)} : ${mm(l)}`)];
    lines.push(...groups.map((g, i) => `  classDef g${i} fill:${COLORS[c.colors?.[g]] ?? Object.values(COLORS)[i % 7]},color:#1c1c1c`), ...[...phase].filter(([l, g]) => g && !marks.has(l)).map(([l, g]) => `  class ${names.get(l)} g${groups.indexOf(g)}`));
    if (onPath.size > 0) lines.push('  classDef bugPath stroke:#b3261e,stroke-width:2px', ...[...onPath].filter((l) => l !== undefined && !marks.has(l)).map((l) => `  class ${names.get(l)} bugPath`));
    if (marks.size > 0) lines.push('  classDef breaks fill:#b3261e,color:#ffffff', '  classDef mayBreak fill:#f9c9c5,color:#5c100b,stroke:#b3261e,stroke-dasharray:4 3', ...[...marks].map(([l, m]) => `  class ${names.get(l)} ${m}`));
    console.log([`## ${c.title}`, '', '```mermaid', ...lines, '```', ''].join('\n'));
    for (const n of notes) console.log(n);
    if (groups.length > 0) console.log(`- Colors: ${groups.map((g, i) => `${g} (${c.colors?.[g] ?? Object.keys(COLORS)[i % 7]})`).join(', ')}`);
    console.log(`- ${names.size} states and ${arrows.size} arrows stand for ${states.size} states and ${list.length} steps of the model${arrows.size > 20 ? '. Over 20 arrows is hard to read: give like states one name' : ''}`);
    if (quiet.size > 0) console.log(`- Steps that change nothing here: ${[...quiet.keys()].join(', ')}`);
    if (hidden.size > 0) console.log(`- Hidden steps: ${[...hidden.values()].map(([a, b, x]) => `${x} from "${a}" to "${b}"`).join('; ')}`);
    const split = new Map();
    for (const [a, b, l] of arrows.values()) { const key = JSON.stringify([a, l]); split.set(key, [...(split.get(key) ?? []), b]); }
    for (const [key, to] of split) if (to.length > 1) { const [a, l] = JSON.parse(key); console.log(`- Unclear: from "${a}", "${l}" leads to ${to.map((x) => `"${x}"`).join(' and ')}. Name what decides it in step()`); }
    console.log('');
    told.push((r) => ({ seen: new Set(r.trace.map((t) => label.get(byValue.get(same(t.state))))).size, lines: r.trace.map((t, n) => { const now = label.get(byValue.get(same(t.state))); return n === 0 ? `1. ${now}` : `${n + 1}. ${c.step(t.action, r.trace[n - 1].state, t.state) ?? t.action}. Now: ${now}`; }) }));
  }
  // Each bug path once, in the words of the chart that shows the most of it.
  for (const [p, r] of paths) { const best = told.map((f) => f(r)).sort((a, b) => b.seen - a.seen)[0]; console.log([`### Broken: ${promise(p)}`, '', ...best.lines, ...(r.loop ? [`   ${r.loop}`] : []), ''].join('\n')); }
  return paths.size > 0 ? 1 : 0;
}

/** What each theorem rests on, as Lean has it: the lemmas and definitions it uses, down to the code. */
function chartLean(k) {
  const names = [...leanCode(k.specText).matchAll(/^\s*(?:@\[[^\]]*\]\s*)?(?:(?:private|protected|partial|noncomputable|nonrec)\s+)*(def|abbrev|structure|inductive|class|theorem|lemma)\s+([\w.']+)/gm)].map(([, kind, name]) => ({ kind, name }));
  const list = names.map(({ name }) => `\`${name}`).join(', ');
  const tail = `\nopen Lean Elab Command in\nrun_cmd do\n  let env ← getEnv\n  let mut todo : List (Name × Name) := [${names.map(({ name }) => `(\`${name}, \`${name})`).join(', ')}]\n  let mut seen : List (Name × Name) := []\n  while !todo.isEmpty do\n    let (owner, n) := todo.head!\n    todo := todo.tail!\n    if seen.contains (owner, n) then continue\n    seen := (owner, n) :: seen\n    let some c := env.find? n | continue\n    for u in c.getUsedConstantsAsSet.toList do\n      if [${list}].contains u then\n        if u != owner then logInfo m!"@uses {owner} {u}"\n      else if [${list}].any (fun o => o.isPrefixOf u) then\n        let o := ([${list}].filter (fun o => o.isPrefixOf u)).head!\n        if o != owner then logInfo m!"@uses {owner} {o}"\n        else todo := (owner, u) :: todo\n`;
  const r = lean(`import Lean\n${k.specText}\n${tail}`, k.c.timeout);
  if (r.error) die(r.error);
  const wrong = r.messages.find((m) => m.severity === 'error' && m.line > k.specText.split('\n').length + 1);
  if (wrong) die(`Lean could not say what rests on what: ${wrong.text}`);
  const status = runLeanOnly(k);
  const uses = [...new Set(r.messages.map((m) => /^@uses (\S+) (\S+)/.exec(m.text)?.slice(1).join(' ')).filter(Boolean))].map((l) => l.split(' '));
  const keep = new Set(k.props), queue = [...k.props];
  for (const at of queue) for (const [a, b] of uses) if (a === at && !keep.has(b)) { keep.add(b); queue.push(b); }
  const id = new Map([...keep].map((n, i) => [n, `n${i}`]));
  // An arrow that a longer way already says is left out.
  const next = (a) => uses.filter(([x]) => x === a).map(([, b]) => b);
  const reaches = (a, b) => { const seen = new Set(), todo = next(a); for (const x of todo) { if (x === b) return true; if (!seen.has(x)) { seen.add(x); todo.push(...next(x)); } } return false; };
  const shown = uses.filter(([a, b]) => id.has(a) && id.has(b) && !next(a).some((x) => x !== b && x !== a && reaches(x, b) && !reaches(b, x)));
  const doc = (name) => new RegExp(`/--((?:(?!-/)[\\s\\S])*)-/\\s*(?:@\\[[^\\]]*\\]\\s*)?(?:theorem|lemma|def|abbrev|structure|inductive)\\s+${name.replace(/[.']/g, '\\$&')}(?![\\w'])`).exec(k.specText)?.[1].trim();
  const code = new Map();
  for (const m of k.c.map) if (id.has(m.model)) { const key = m.code ?? m.outside; if (!code.has(key)) code.set(key, `c${code.size}`); }
  const lines = ['flowchart TD', `  P["${mm(k.c.promise)}"]`, ...[...keep].map((n) => `  ${id.get(n)}["${mm(doc(n) ?? k.c.helpers?.[n] ?? n)}<br/><i>${mm(n)}</i>"]`), ...[...code].map(([f, n]) => `  ${n}[("${mm(f)}")]`),
    ...k.props.map((p) => `  P --> ${id.get(p)}`), ...shown.map(([a, b]) => `  ${id.get(a)} --> ${id.get(b)}`), ...[...new Set(k.c.map.filter((m) => id.has(m.model)).map((m) => `  ${id.get(m.model)} -. ${k.c.bridge ? 'compared by the bridge' : 'not compared'} .-> ${code.get(m.code ?? m.outside)}`))],
    '  classDef proved fill:#bfe6df,color:#1c1c1c', '  classDef failed fill:#b3261e,color:#ffffff'];
  for (const p of k.props) lines.push(`  class ${id.get(p)} ${status.get(p) && !k.findings.some((f) => f.property === p) ? 'proved' : 'failed'}`);
  console.log([`## ${k.id}`, '', '```mermaid', ...lines, '```', '', 'Arrows mean "uses". A dotted arrow is a comparison on cases, not a proof.', ...k.props.filter((p) => !status.get(p)).map((p) => `- Not proved: ${doc(p) ?? p}`), ...k.findings.map((f) => `- FINDING, red because it proves that the code breaks the promise: ${f.says}`)].join('\n'));
  return k.props.every((p) => status.get(p)) ? 0 : 1;
}
/** Which theorems hold, by the same rules as run. */
function runLeanOnly(k) {
  const results = runLean(k);
  return new Map(k.props.map((p) => [p, results.some((r) => ['PASS', 'FINDING'].includes(r.status) && r.text.includes(`${p} is proved`))]));
}

// Commands --------------------------------------------------------------------------------

const lastOf = (k) => { const f = join(scratch, `${k.id}.json`); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {}; };
const save = (k, subjectBefore, step, ok) => {
  mkdirSync(scratch, { recursive: true });
  const old = lastOf(k);
  const last = { ...(old.subject === subjectBefore ? old : {}), subject: subject(k) === subjectBefore ? subjectBefore : 'the code changed during the run', [step]: ok, at: new Date().toISOString() };
  writeFileSync(join(scratch, `${k.id}.json`), JSON.stringify(last));
};
/** The unbroken claim passed on exactly these files. Runs it if that is not known. */
function passed(k) {
  const last = lastOf(k), now = subject(k);
  if (last.subject === now && last.run !== undefined) return last.run;
  const ok = !bad(run(k));
  clean();
  save(k, now, 'run', ok);
  return ok;
}
const print = (results) => { for (const r of results) console.log(`  ${r.status.padEnd(8)}${r.text.replace(/\n/g, '\n          ')}`); };
const bad = (results) => results.some((r) => ['FAIL', 'ERROR', 'TODO', 'SKIP'].includes(r.status));
let code = 0;
const worst = (results) => { code = Math.max(code, results.some((r) => r.status === 'ERROR') ? 2 : bad(results) ? 1 : 0); };
function each(names, steps) {
  for (const k of pick(names)) {
    console.log(`${k.id}: ${k.c?.promise ?? ''}`);
    if (k.problems.length > 0) { const r = k.problems.map((text) => ({ status: 'ERROR', text })); print(r); worst(r); continue; }
    const before = subject(k);
    const all = [...k.todo.map((text) => ({ status: 'TODO', text }))];
    print(all); worst(all);
    for (const step of steps) {
      const results = [];
      for (const r of step === 'check' ? k.stale.map((text) => ({ status: 'STALE', text })) : step === 'run' ? run(k) : breakAll(k)) { print([r]); results.push(r); }
      if (step !== 'check') save(k, before, step, !bad(results));
      worst(results); clean(); all.push(...results);
      if (step === 'check') { if (results.length > 0) code = Math.max(code, 1); else if (steps.length === 1 && k.todo.length === 0) console.log('  PASS    well formed, and the code it describes has not changed'); }
    }
    if (steps.length > 1) console.log(`  verdict: ${all.some((r) => r.status === 'ERROR') ? 'nothing established, something in the claim or a tool is wrong' : bad(all) ? 'not established, see above' : all.some((r) => r.status === 'FINDING') ? `the code breaks the promise: ${all.filter((r) => r.status === 'FINDING').length} known finding(s)` : all.some((r) => r.status === 'MODEL') ? 'holds in the model only, nothing is shown about the code' : k.c.kind === 'command' ? 'holds on what was checked' : 'holds, within the bounds and assumptions'}${k.stale.length > 0 ? ', and stale' : ''}`);
    if (steps.length > 1 && k.stale.length > 0) console.log('  STALE   the results above are for a description nobody has confirmed against the code as it is now');
    for (const f of k.c.notCovered ?? []) if (steps.length > 1) console.log(`  not covered: ${f}`);
  }
}
const commands = {
  async setup() {
    const what = rest[0] ?? 'all';
    if (!['all', 'tla', 'lean'].includes(what)) die('setup takes tla or lean');
    if (what !== 'lean') { await fetchTool('jre'); await fetchTool('tlc'); }
    if (what !== 'tla') await fetchTool('lean');
  },
  check: () => each(rest, ['check']),
  run: () => each(rest, ['run']),
  break: () => each(rest, ['break']),
  verify: () => each(rest, ['check', 'run', 'break']),
  sync() {
    if (rest.length !== 1) die('sync takes one claim: confirm each one by itself');
    const [k] = pick(rest);
    if (k.problems.length + k.todo.length + k.drift.length > 0) die([...k.problems, ...k.todo, ...k.drift].join('\n'));
    const last = lastOf(k);
    if (last.subject !== subject(k)) die(`run formal.mjs verify ${k.id} first: there is no result for the claim and the code as they are now`);
    if (!last.run || !last.break) die(`${k.id} has not passed both run and break, or does not pass verify, so it cannot be synced`);
    const dirty = git(root, 'status', '--porcelain', '--', ...k.covers);
    if (dirty === null) die('git status failed');
    const commit = git(root, 'rev-parse', '--short', 'HEAD') ?? die('the repo has no commit');
    writeFileSync(join(k.dir, 'sync.json'), `${JSON.stringify({ commit, uncommitted: dirty !== '', covered: Object.fromEntries(k.covers.map((f) => [f, sha(readFileSync(inRoot(f)))])), claim: claimSha(k.dir) }, null, 2)}\n`);
    console.log(`synced ${k.id} at ${commit}${dirty ? ' with uncommitted changes to the covered code' : ''}`);
  },
  show() {
    for (const k of pick(rest)) {
      if (!k.c) { console.log(`${k.id}: ${k.problems.join('; ')}`); continue; }
      console.log([`${k.id} (${k.c.kind})`, `  Promise: ${k.c.promise}`, `  If broken: ${k.c.harm}`, `  Properties: ${k.props.join(', ')}`, `  Bounds: ${k.c.bounds}`, ...(k.c.needs ?? []).map((a) => `  Needs: ${a}`), ...(k.c.assumptions ?? []).map((a) => `  Assumes: ${a}`), ...(k.c.notCovered ?? []).map((a) => `  Not covered: ${a}`), `  Code: ${k.covers.join(', ')}`, ...(k.c.map ?? []).map((m) => `    ${m.model}: ${m.outside ?? `${m.code}: ${m.anchor.trim()}`}`), `  Bridge: ${k.c.kind === 'command' ? 'runs on the code itself' : k.c.bridge ?? `none. ${k.c.noBridge}`}`, ...k.findings.map((f) => `  FINDING ${f.property}: ${f.says}`), ...k.stale.map((s) => `  STALE ${s}`)].join('\n'));
    }
  },
  edges() {
    const [k] = pick(rest.slice(0, 1));
    if (k.problems.length > 0) die(k.problems.join('\n'));
    if (k.c.kind !== 'tla') die(`${k.id} is not a TLA+ claim`);
    const e = edges(k);
    if (e.status !== 'PASS') die(e.why);
    process.stdout.write(`${(command === 'walks' ? e.walks() : e.lines).join('\n')}\n`);
  },
};
commands.walks = commands.edges;
commands.chart = async () => {
  if (rest.length !== 1) die('chart takes one claim');
  const [k] = pick(rest);
  if (k.problems.length > 0) die(k.problems.join('\n'));
  if (k.c.kind === 'command') die(`${k.id} is checked on the code itself and has no states to draw`);
  code = k.c.kind === 'tla' ? await chartTla(k) : chartLean(k);
};
if (!Object.hasOwn(commands, command ?? '')) die('usage: formal.mjs setup [tla|lean] | verify | check | run | break [claim ...] | sync <claim> | show [claim ...] | chart <claim> | edges <claim> | walks <claim>');
await commands[command]();
process.exitCode = code;
