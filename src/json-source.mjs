// Keep JSON.parse semantics. Build the JSON-path index only for a document
// used for a diagnostic or an editor span, against the same bytes we validated.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { visit } from 'jsonc-parser';

export function sourceLine(text, offset) {
  return text.slice(0, offset).split(/\r\n|[\r\n]/).length;
}

export function findingError(findings) {
  return Object.assign(new Error(findings[0].message), { findings });
}

export function parseJsonSource(text, relativePath) {
  const options = { disallowComments: true, allowTrailingComma: false };
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    let firstLine;
    visit(text, { onError(_code, _offset, _length, line) { firstLine ??= line + 1; } }, options);
    throw findingError([{ message: `${relativePath} is invalid JSON: ${error.message}`, path: relativePath, line: firstLine ?? 1 }]);
  }
  let root;
  function indexedRoot() {
    if (!root) {
      const parents = [];
      function record(offset, length, line, _column, getPath) {
        const node = { line: line + 1, start: offset, end: offset + length };
        if (parents.length) parents.at(-1).children.set(getPath().at(-1), node);
        else root = node;
        return node;
      }
      const begin = (...args) => {
        const node = record(...args);
        node.children = new Map();
        parents.push(node);
      };
      const end = (offset, length) => { parents.pop().end = offset + length; };
      visit(text, {
        onObjectBegin: begin, onArrayBegin: begin,
        onObjectEnd: end, onArrayEnd: end,
        onLiteralValue: (_value, ...args) => { record(...args); },
      }, options);
    }
    return root;
  }
  function location(...keys) {
    let node = indexedRoot();
    // A missing required field belongs to the enclosing record. Repeated
    // object keys take their last value and its children, like JSON.parse.
    for (const key of keys) {
      const child = node.children?.get(key);
      if (!child) break;
      node = child;
    }
    return { path: relativePath, line: node.line };
  }
  function span(...keys) {
    let node = indexedRoot();
    for (const key of keys) {
      node = node.children?.get(key);
      if (!node) return;
    }
    return { path: relativePath, start: node.start, end: node.end };
  }
  return { value, location, span, text };
}

export async function readJsonSource(root, relativePath) {
  return parseJsonSource(await fs.readFile(path.join(root, relativePath), 'utf8'), relativePath);
}
