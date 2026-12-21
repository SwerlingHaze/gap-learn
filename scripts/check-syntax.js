'use strict';
/**
 * 零依赖语法与仓库卫生检查脚本（供 npm run lint 与 GitHub Actions CI 使用）
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DIRS = ['src', 'renderer', 'test', 'scripts'];

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, out);
    else if (ent.isFile() && ent.name.endsWith('.js')) out.push(full);
  }
  return out;
}

const files = DIRS.flatMap((d) => walk(path.join(ROOT, d)));
let checked = 0;
for (const file of files) {
  execFileSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  checked++;
}

// 校验 JSON 内置词库与 package.json 可正常解析
for (const jf of ['package.json', path.join('src', 'decks', 'cet4-full.json')]) {
  JSON.parse(fs.readFileSync(path.join(ROOT, jf), 'utf8'));
}

console.log(`Syntax check passed: ${checked} JS files + 2 JSON files.`);
