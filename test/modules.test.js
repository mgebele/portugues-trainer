// Die Ansichten brauchen einen Browser, deshalb laedt sie kein anderer Test. Hier faellt wenigstens auf, wenn ein
// Import ins Leere geht oder der Offline-Speicher eine Datei vergisst.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const app = new URL('../app/', import.meta.url);
const read = (path) => readFileSync(new URL(path, app), 'utf8');
const files = readdirSync(new URL('js/', app)).filter((name) => name.endsWith('.js'));
const imports = (name) => [...read(`js/${name}`).matchAll(/^import\s+([^;]*?)\s+from\s+'\.\/([\w-]+\.js)'/gm)]
  .map(([, what, from]) => ({ from, names: (/\{([^}]*)\}/.exec(what)?.[1] ?? '').split(',').map((n) => n.trim().split(/\s+as\s+/)[0]).filter(Boolean) }));

test('Jeder Import zwischen den Modulen der App hat einen passenden Export', () => {
  const exported = new Map(files.map((name) => {
    const text = read(`js/${name}`);
    return [name, new Set([
      ...[...text.matchAll(/^export\s+(?:async\s+)?(?:const|let|function\*?|class)\s+([\w$]+)/gm)].map((m) => m[1]),
      ...[...text.matchAll(/^export\s+\{([^}]*)\}/gm)].flatMap((m) => m[1].split(',').map((n) => n.trim().split(/\s+as\s+/).at(-1))),
    ])];
  }));
  let checked = 0;
  for (const name of files) {
    for (const { from, names } of imports(name)) {
      for (const wanted of names) {
        assert.ok(exported.get(from)?.has(wanted), `${name} holt ${wanted} aus ${from}`);
        checked += 1;
      }
    }
  }
  assert.ok(checked > 100, `nur ${checked} Importe gefunden`);
});

test('Offline-Speicher: jede Datei gibt es, und alles, was die App beim Start laedt, ist dabei', () => {
  const shell = [...(/SHELL = \[([^\]]*)\]/.exec(read('sw.js'))[1]).matchAll(/'([^']+)'/g)].map((m) => m[1]);
  for (const path of shell.filter((p) => p !== './')) assert.ok(existsSync(new URL(path, app)), path);
  const needed = new Set();
  const visit = (name) => {
    if (needed.has(name)) return;
    needed.add(name);
    imports(name).forEach(({ from }) => visit(from));
  };
  visit('app.js');
  visit('placement-view.js'); // laedt erst auf Wunsch, geht aber auch offline
  for (const [, name] of read('index.html').matchAll(/src="js\/([\w-]+\.js)"/g)) needed.add(name);
  for (const name of needed) assert.ok(shell.includes(`js/${name}`), `js/${name} fehlt in sw.js`);
});

test('Jedes benutzte Bild fuer Knoepfe gibt es', () => {
  const known = new Set([...read('js/dom.js').match(/const ICONS = \{([\s\S]*?)\n\};/)[1].matchAll(/^  (\w+): '/gm)].map(([, name]) => name));
  const used = readdirSync(new URL('js/', app)).flatMap((file) => [...read(`js/${file}`).matchAll(/\b(?:icon|iconButton)\(((?:'\w+'(?:, )?)+)/g)]
    .flatMap(([call, names]) => (call.startsWith('iconButton') ? [names.match(/'(\w+)'/)[1]] : [...names.matchAll(/'(\w+)'/g)].map(([, name]) => name))));
  const rows = [...read('js/app.js').matchAll(/\b(?:settingRow\(|activity\('\w+', )'(\w+)'/g)].map(([, name]) => name);
  assert.ok(used.length > 10 && rows.length >= 5);
  for (const name of [...used, ...rows]) assert.ok(known.has(name), name);
});
