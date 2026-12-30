import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const ts = createRequire(new URL('../apps/web/package.json', import.meta.url))('typescript');
function flatten(node, key, entries) {
  if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return flatten(node.expression, key, entries);
  if (ts.isObjectLiteralExpression(node)) {
    for (const prop of node.properties) {
      assert(ts.isPropertyAssignment(prop), 'Static translation expected at ' + key);
      flatten(prop.initializer, key + '.' + prop.name.text, entries);
    }
  } else if (ts.isArrayLiteralExpression(node)) {
    node.elements.forEach((item, index) => flatten(item, key + '.' + index, entries));
  } else {
    assert(ts.isStringLiteralLike(node) && node.text.trim(), 'Empty translation at ' + key);
    assert(!entries.has(key), 'Duplicate key ' + key);
    entries.set(key, (node.text.match(/\{\w+\}/g) ?? []).sort());
  }
}

for (const [file, name, languages] of [
  ['accounts/i18n.tsx', 'messages', ['en', 'de']],
  ['accounts/presentation-copy.ts', 'presentationCopy', ['en', 'de']],
  ['marketing/home-copy.ts', 'homeCopy', ['en', 'de']],
  ['marketing/interior-page.tsx', 'contentByLocale', ['en']],
]) {
  const source = ts.createSourceFile(file, readFileSync('apps/web/src/features/' + file, 'utf8'), ts.ScriptTarget.Latest);
  const declaration = source.statements.filter(ts.isVariableStatement).flatMap(s => s.declarationList.declarations)
    .find(d => d.name.getText(source) === name);
  const entries = new Map();
  flatten(declaration.initializer, '', entries);
  const keys = locale => new Map([...entries].filter(([k]) => k.startsWith('.' + locale + '.'))
    .map(([k, v]) => [k.slice(4), v]));
  const tr = keys('tr');
  assert(tr.size > 0);
  for (const lang of languages) assert.deepEqual(keys(lang), tr, name + ' ' + lang + ' key or placeholder mismatch');
  console.log(name, tr.size, 'TR', languages.join('/'));
}
