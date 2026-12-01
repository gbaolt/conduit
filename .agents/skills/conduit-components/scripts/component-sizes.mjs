// Lists the longest React components and hooks under the given paths, longest first.
// Usage: node .agents/skills/conduit-components/scripts/component-sizes.mjs <path>... [--over 150]
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const args = process.argv.slice(2);
const overAt = args.indexOf('--over');
const over = overAt === -1 ? 0 : Number(args.splice(overAt, 2)[1]);

const walk = (entry) =>
  fs.statSync(entry).isDirectory()
    ? fs.readdirSync(entry).flatMap((name) => walk(path.join(entry, name)))
    : [entry];
const files = args
  .flatMap(walk)
  .filter((file) => /\.tsx?$/.test(file) && !/__tests__|\.test\./.test(file));

const rows = [];
for (const file of files) {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const visit = (node) => {
    let name;
    if (ts.isFunctionDeclaration(node) && node.name) name = node.name.text;
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      (ts.isArrowFunction(node.initializer) ||
        ts.isFunctionExpression(node.initializer))
    ) {
      name = node.name.text;
    }
    if (name && /^([A-Z]|use[A-Z])/.test(name)) {
      const line = (pos) => source.getLineAndCharacterOfPosition(pos).line + 1;
      const start = line(node.getStart());
      rows.push({
        lines: line(node.getEnd()) - start + 1,
        at: `${file}:${start}`,
        name,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

for (const row of rows
  .filter((r) => r.lines > over)
  .sort((a, b) => b.lines - a.lines)) {
  console.log(`${String(row.lines).padStart(4)}  ${row.name}  ${row.at}`);
}
