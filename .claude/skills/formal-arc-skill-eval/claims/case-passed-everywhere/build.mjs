// Compiles src/ to <out>/dist file by file, without type checking: the
// property test needs the code to run, and `npm run build` checks the types.
// Usage: node build.mjs <out>
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';

const out = join(process.argv[2], 'dist');
const require = createRequire(join(process.cwd(), 'package.json'));
const ts = require('typescript');
const config = ts.readConfigFile('tsconfig.json', ts.sys.readFile);
const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd());
// The package is ESM; file by file, the compiler cannot see that from package.json.
const compilerOptions = { ...options, module: ts.ModuleKind.ESNext, declaration: false, declarationMap: false, sourceMap: false, noEmit: false };

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
let n = 0;
for (const file of walk('src')) {
  if (!/\.tsx?$/.test(file) || file.endsWith('.d.ts')) continue;
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions, fileName: file });
  const target = join(out, relative('src', file)).replace(/\.tsx?$/, '.js');
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, outputText);
  n += 1;
}
console.error(`built ${n} files`);
