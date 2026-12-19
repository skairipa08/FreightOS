import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';

const strictEn = process.argv.includes('--strict-en');

function loadObject(filePath, exportName) {
  let source = readFileSync(filePath, 'utf8');
  source = source.replace(/^import\s+[\s\S]*?;\s*$/gm, '');
  source = source.replace(/^export\s+type\s+[\s\S]*?;\s*$/gm, '');
  source = source.replace(
    new RegExp(`export\\s+const\\s+${exportName}(?:\\s*:\\s*[^=]+)?\\s*=`),
    `module.exports.${exportName} =`,
  );
  const context = { module: { exports: {} } };
  vm.runInNewContext(source, context, { filename: filePath });
  const value = context.module.exports[exportName];
  if (!value || typeof value !== 'object') {
    throw new Error(`Could not load ${exportName} from ${filePath}`);
  }
  return value;
}

function flatten(obj, prefix = '', out = new Map()) {
  if (Array.isArray(obj)) {
    obj.forEach((item, index) => {
      const nextKey = `${prefix}[${index}]`;
      if (item && typeof item === 'object') {
        flatten(item, nextKey, out);
      } else {
        out.set(nextKey, item);
      }
    });
    return out;
  }
  for (const [key, value] of Object.entries(obj)) {
    const nextKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object') {
      flatten(value, nextKey, out);
    } else {
      out.set(nextKey, value);
    }
  }
  return out;
}

function extractPlaceholders(str) {
  if (typeof str !== 'string') return [];
  const matches = str.match(/\{(\w+)\}/g) ?? [];
  return [...new Set(matches)].sort();
}

const root = process.cwd();
const trPath = resolve(root, 'apps/web/src/lib/i18n/tr.ts');
const enPath = resolve(root, 'apps/web/src/lib/i18n/en.ts');

const tr = flatten(loadObject(trPath, 'trMessages'));
const en = flatten(loadObject(enPath, 'enMessages'));

const errors = [];
const pendingEn = [];

for (const [key, value] of tr.entries()) {
  if (typeof value === 'string' && value.trim().length === 0) {
    errors.push(`[tr] Boş çeviri metni: ${key}`);
  }
  if (!en.has(key)) {
    pendingEn.push(key);
  }
}

for (const [key, enVal] of en.entries()) {
  if (!tr.has(key)) {
    errors.push(`[tr] Eksik Türkçe anahtar (en dosyasında mevcut): ${key}`);
    continue;
  }
  if (typeof enVal === 'string' && enVal.trim().length === 0) {
    errors.push(`[en] Boş İngilizce çeviri metni: ${key}`);
    continue;
  }
  const trVal = tr.get(key);
  if (typeof trVal === 'string' && typeof enVal === 'string') {
    const trVars = extractPlaceholders(trVal);
    const enVars = extractPlaceholders(enVal);
    if (trVars.join(',') !== enVars.join(',')) {
      errors.push(
        `[placeholder] Yer tutucu uyuşmazlığı (${key}): tr=[${trVars.join(', ')}] en=[${enVars.join(', ')}]`,
      );
    }
  }
}

const totalTr = tr.size;
const coveredEn = totalTr - pendingEn.length;
const enCoverage = totalTr > 0 ? ((coveredEn / totalTr) * 100).toFixed(1) : '100.0';

console.log(`i18n kontrolü: TR=${totalTr} anahtar, EN=${coveredEn}/${totalTr} (${enCoverage}%)`);

if (pendingEn.length > 0) {
  const message = `Bekleyen İngilizce çeviriler (${pendingEn.length} anahtar): ${pendingEn.slice(0, 10).join(', ')}${pendingEn.length > 10 ? '…' : ''}`;
  if (strictEn) {
    errors.push(`[en-strict] ${message}`);
  } else {
    console.warn(`BİLGİ (Türkçe-öncelikli politika): ${message}`);
  }
}

if (errors.length > 0) {
  console.error('\nYerelleştirme kontrolü başarısız oldu:');
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}

console.log(strictEn ? 'TR ve EN %100 kapsam doğrulandı.' : 'Türkçe kapsam kontrolü geçti.');
