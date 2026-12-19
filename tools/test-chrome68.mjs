import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSS_DIR = path.join(ROOT, 'app', 'css');
const JS_DIR = path.join(ROOT, 'app', 'js');

// Pre-existing Chromium 68 CSS exceptions from before the redesign.
// Each owner removes its entries when replacing those rules; this list must be
// empty at integration. The test fails on any new hit and on any listed
// exception that no longer exists.
const CSS_EXCEPTIONS = [
  { file: 'shell.css', check: 'gap', selector: '.rail-foot', owner: 'A' },
  { file: 'browse-2.css', check: 'gap', selector: '.hero-meta', owner: 'B' },
  { file: 'browse-2.css', check: 'gap', selector: '.hero-actions', owner: 'B' },
  { file: 'browse-2.css', check: 'gap', selector: '.lib-letters', owner: 'B' },
  { file: 'title-2.css', check: 'gap', selector: '.detail-meta', owner: 'C' },
  { file: 'player.css', check: 'mask-image', selector: '.tracks-list.more-down', owner: 'C' },
  { file: 'player.css', check: 'mask-image', selector: '.tracks-list.more-up', owner: 'C' },
  { file: 'player.css', check: 'mask-image', selector: '.tracks-list.more-up.more-down', owner: 'C' },
];

const CSS_RULES = [
  { check: 'gap', re: /(?:^|[\s;{])(?:row-|column-)?gap\s*:/ },
  { check: 'inset', re: /(?:^|[\s;{])inset\s*:/ },
  { check: 'aspect-ratio', re: /(?:^|[\s;{])aspect-ratio\s*:/ },
  { check: 'clamp/min/max', re: /\b(?:clamp|min|max)\s*\(/ },
  { check: ':is/:where/:focus-visible', re: /:(?:is|where|focus-visible)\b/ },
  { check: 'backdrop-filter', re: /(?:^|[\s;{])(?:-webkit-)?backdrop-filter\s*:/ },
  { check: 'filter:blur', re: /(?:^|[\s;{])(?:-webkit-)?filter\s*:[^;}]*\bblur\s*\(/ },
  { check: 'mask-image', re: /(?:^|[\s;{])(?:-webkit-)?mask-image\s*:/ },
  { check: 'outline', re: /(?:^|[\s;{])outline\s*:(?!\s*(?:none|0)\s*(?:;|!|\}|$))/ },
];

const BAD_MOTION_PROPS = new Set(['box-shadow', 'width', 'height', 'top', 'left']);

function stripCssComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '));
}

function selectorAt(src, offset) {
  const before = src.slice(0, offset);
  const open = before.lastIndexOf('{');
  if (open < 0) return '';
  const prevClose = before.lastIndexOf('}', open);
  const prevSemi = before.lastIndexOf(';', open);
  const start = Math.max(prevClose, prevSemi) + 1;
  return before.slice(start, open).replace(/\s+/g, ' ').trim();
}

function lineAt(src, offset) {
  return src.slice(0, offset).split('\n').length;
}

function scanCssFile(file, src) {
  const clean = stripCssComments(src);
  const hits = [];
  for (const { check, re } of CSS_RULES) {
    const g = new RegExp(re.source, 'g');
    let m;
    while ((m = g.exec(clean)) !== null) {
      hits.push({
        file,
        check,
        selector: selectorAt(clean, m.index),
        line: lineAt(clean, m.index),
      });
    }
  }
  // Check transition / transition-property for layout/shadow props.
  const transRe = /(?:^|[\s;{])transition(?:-property)?\s*:([^;}]*)/g;
  let tm;
  while ((tm = transRe.exec(clean)) !== null) {
    const props = tm[1].split(',').map(p => p.trim().split(/\s+/)[0]);
    for (const p of props) {
      if (BAD_MOTION_PROPS.has(p)) {
        hits.push({
          file,
          check: 'animated-' + p,
          selector: selectorAt(clean, tm.index),
          line: lineAt(clean, tm.index),
        });
      }
    }
  }
  // Check @keyframes blocks for layout/shadow props.
  const kfRe = /@keyframes\s+([^{\s]+)\s*\{/g;
  let km;
  while ((km = kfRe.exec(clean)) !== null) {
    let depth = 1;
    let i = km.index + km[0].length;
    while (i < clean.length && depth > 0) {
      if (clean[i] === '{') depth++;
      else if (clean[i] === '}') depth--;
      i++;
    }
    const body = clean.slice(km.index + km[0].length, i - 1);
    const propRe = /(?:^|[\s;{])(box-shadow|width|height|top|left)\s*:/g;
    let pm;
    while ((pm = propRe.exec(body)) !== null) {
      hits.push({
        file,
        check: 'animated-' + pm[1],
        selector: '@keyframes ' + km[1],
        line: lineAt(clean, km.index + km[0].length + pm.index),
      });
    }
  }
  return hits;
}

function walkJs(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'vendor') continue;
      out.push(...walkJs(full));
    } else if (entry.name.endsWith('.js')) {
      out.push(full);
    }
  }
  return out.sort();
}

// Replace comments and string/template contents with spaces while keeping newlines
// and outer quotes, so regex scans don't match text inside comments or literals.
function blankCommentsAndStrings(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    const next = src[i + 1];
    if (ch === '/' && next === '/') {
      while (i < n && src[i] !== '\n') { out += ' '; i++; }
    } else if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        out += src[i] === '\n' ? '\n' : ' ';
        i++;
      }
      if (i < n) { out += '  '; i += 2; }
    } else if (ch === "'" || ch === '"') {
      const q = ch;
      out += q;
      i++;
      while (i < n && src[i] !== q) {
        if (src[i] === '\\') {
          out += src[i + 1] === '\n' ? '\n' : '  ';
          i += 2;
        } else {
          out += src[i] === '\n' ? '\n' : ' ';
          i++;
        }
      }
      if (i < n) { out += q; i++; }
    } else if (ch === '`') {
      out += '`';
      i++;
      while (i < n && src[i] !== '`') {
        if (src[i] === '\\') {
          out += src[i + 1] === '\n' ? '\n' : '  ';
          i += 2;
        } else if (src[i] === '$' && src[i + 1] === '{') {
          out += '${';
          i += 2;
          let depth = 1;
          while (i < n && depth > 0) {
            if (src[i] === '{') depth++;
            else if (src[i] === '}') depth--;
            out += src[i];
            i++;
          }
        } else {
          out += src[i] === '\n' ? '\n' : ' ';
          i++;
        }
      }
      if (i < n) { out += '`'; i++; }
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

const JS_CHECKS = [
  { name: 'optional chaining (?.)', re: /\?\.(?!\d)/ },
  { name: 'nullish coalescing (??)', re: /\?\?/ },
  { name: 'Array.prototype.flat', re: /\.flat\s*\(/ },
  { name: 'Array.prototype.flatMap', re: /\.flatMap\s*\(/ },
  { name: 'Object.fromEntries', re: /\bObject\.fromEntries\b/ },
  { name: 'String.prototype.matchAll', re: /\.matchAll\s*\(/ },
  { name: 'Promise.allSettled', re: /\bPromise\.allSettled\b/ },
  { name: 'globalThis', re: /\bglobalThis\b/ },
  { name: 'String.prototype.replaceAll', re: /\.replaceAll\s*\(/ },
];

function scanJsFile(rel, src) {
  const clean = blankCommentsAndStrings(src);
  const lines = clean.split('\n');
  const hits = [];
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    for (const { name, re } of JS_CHECKS) {
      if (re.test(line)) {
        hits.push({ file: rel, check: name, line: idx + 1 });
      }
    }
  }
  // Class fields (public or private) at class body depth 1.
  let classDepth = -1;
  let depth = 0;
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    if (classDepth < 0 && /\bclass\b/.test(line) && /\{/.test(line)) {
      classDepth = depth;
    }
    for (const ch of line) {
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (classDepth >= 0 && depth <= classDepth) classDepth = -1;
      }
    }
    if (classDepth >= 0 && depth === classDepth + 1) {
      if (/^\s*(?:static\s+)?(?:#?[A-Za-z_$][\w$]*)\s*(?:=|;)/.test(line)) {
        hits.push({ file: rel, check: 'class field', line: idx + 1 });
      }
    }
  }
  return hits;
}

test('CSS passes Chromium 68 checklist with only tracked exceptions', () => {
  const cssFiles = readdirSync(CSS_DIR).filter(f => f.endsWith('.css')).sort();
  assert.ok(cssFiles.includes('app.css'));

  // app.css must only contain @import lines (plus whitespace/comments).
  const appCss = stripCssComments(readFileSync(path.join(CSS_DIR, 'app.css'), 'utf8'));
  const nonImport = appCss
    .split('\n')
    .map(l => l.trim())
    .filter(l => l && !/^@import\s+['"][^'"]+['"]\s*;$/.test(l));
  assert.deepEqual(nonImport, [], 'app.css must only contain @import statements');

  const allHits = [];
  for (const file of cssFiles) {
    allHits.push(...scanCssFile(file, readFileSync(path.join(CSS_DIR, file), 'utf8')));
  }

  const remaining = CSS_EXCEPTIONS.map((e, i) => ({ ...e, idx: i, matched: false }));
  const unexpected = [];
  for (const hit of allHits) {
    const ex = remaining.find(e => !e.matched && e.file === hit.file && e.check === hit.check && e.selector === hit.selector);
    if (ex) ex.matched = true;
    else unexpected.push(hit);
  }
  const stale = remaining.filter(e => !e.matched);

  assert.deepEqual(
    unexpected,
    [],
    'Unexpected Chromium 68 CSS hits:\n' + unexpected.map(h => `  ${h.file}:${h.line} [${h.check}] in "${h.selector}"`).join('\n'),
  );
  assert.deepEqual(
    stale,
    [],
    'Tracked CSS exceptions no longer exist (remove them from CSS_EXCEPTIONS):\n' + stale.map(e => `  ${e.file} [${e.check}] "${e.selector}" (${e.owner})`).join('\n'),
  );
});

test('JS (excluding vendor/) passes Chromium 68 syntax and API checklist', () => {
  const hits = [];
  for (const full of walkJs(JS_DIR)) {
    const rel = path.relative(ROOT, full);
    hits.push(...scanJsFile(rel, readFileSync(full, 'utf8')));
  }
  assert.deepEqual(
    hits,
    [],
    'Disallowed Chromium 68 JS features:\n' + hits.map(h => `  ${h.file}:${h.line} [${h.check}]`).join('\n'),
  );
});
