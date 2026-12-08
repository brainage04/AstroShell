import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

const SCANNED_EXTENSIONS = new Set(['.astro', '.css', '.md', '.mdx', '.ts', '.js', '.mjs']);
const SKIPPED_DIRECTORIES = new Set(['node_modules', 'dist', '.astro', '.git']);
const TEST_FILE = /\.test\.[cm]?[jt]s$/;
const MIN_STEMMABLE_LENGTH = 4;
const FIRST_LINE = 1;
const NONE = 0;
const NEWLINE_CODE = '\n'.charCodeAt(NONE);
const WHOLE_MATCH = 0;
const FIRST_GROUP = 1;
const SECOND_GROUP = 2;
const TRAILING_S_LENGTH = 1;
const NOT_FOUND = -1;

/** The one footer credit that stays: the shell's `Made with Astro + WebTUI by <owner>`. */
const ALLOWED_FOOTER = /Made with Astro \+ WebTUI by\b/y;

const MADE_WITH =
  /\b(?:made with|built with|crafted with|powered by)\s+(?:astro|webtui|hugo|next\.?js|react|vue|svelte|tailwind|vite|ai|claude|chatgpt|gpt|love)\b/i;
const SOURCE_NOTE = /\b(?:links? to the source|projects? without a link are closed|source code on github)\b/i;
const EYEBROW_CLASS = /\bclass(?:Name)?=["'][^"']*\b(?:eyebrow|kicker|overline|section-kicker)\b/;
const EYEBROW_TEXT = />\s*(?:\/\/\s*\S|\d{1,2}\s*[-–./]\s*[A-Z][A-Z ]{2,}\b)/;
const STEP_LABEL =
  /<(?:strong|span|b|small|em|div)\b[^>]*>\s*0\d\s*<\/|\bclass=["'][^"']*\b(?:step-number|step-num|track-index)\b/;
const HEADING_THEN_PARAGRAPH = /<h[1-6]\b[^>]*>([^<{}]+)<\/h[1-6]>\s*<p\b[^>]*>([^<{}]+)<\/p>/g;
const CSS_RULE = /([^{}]+)\{([^{}]*)\}/g;
const UPPERCASE = /text-transform:\s*uppercase/;
const TRACKING = /letter-spacing:\s*(?!0\b|normal)/;
const MONO = /monospace|--font-mono/;
const GLOW = /box-shadow:\s*0(?:px)?\s+0(?:px)?\s+(?!0(?:px|rem|em)?(?![\d.]))[\d.]+(?:px|rem|em)/;
const ROUND = /border-radius:\s*(?:50%|100%|999\d*px)/;
const PULSE = /animation[^;]*\b(?:pulse|blink|glow)\b|@keyframes\s+(?:pulse|blink|glow)\b/;

/**
 * Words that carry no meaning beyond the heading they sit under. A paragraph made only of these and the
 * heading's own words restates the heading.
 */
const GENERIC_WORDS = new Set(
  (
    'a an the this that these those is are be was it its of to in on for and or my your our very ' +
    'could would should please requested found update another several more after first second third ' +
    'months blog post page'
  ).split(' '),
);

/**
 * @typedef {{ file: string, line: number, rule: string, text: string, message: string }} Finding
 */

/** @param {string} text */
function words(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/** @param {string} word */
function stem(word) {
  return word.length >= MIN_STEMMABLE_LENGTH && word.endsWith('s') ? word.slice(NONE, -TRAILING_S_LENGTH) : word;
}

/**
 * True when every word of `caption` is a word of `label` or a generic word.
 * @param {string} label
 * @param {string} caption
 */
export function restates(label, caption) {
  const labelWords = new Set(words(label).map(stem));
  const captionWords = words(caption);
  return (
    captionWords.length > NONE && captionWords.every((word) => GENERIC_WORDS.has(word) || labelWords.has(stem(word)))
  );
}

/**
 * @param {string} text
 * @param {number} index
 */
function lineAt(text, index) {
  let line = FIRST_LINE;
  for (let i = NONE; i < index; i++) if (text.charCodeAt(i) === NEWLINE_CODE) line++;
  return line;
}

/**
 * @param {string} file
 * @param {string} text
 * @param {string} rule
 * @param {RegExp} pattern global or sticky-free; every match is reported
 * @param {string} message
 * @param {(match: RegExpExecArray) => boolean} [skip]
 * @returns {Finding[]}
 */
function matchAll(file, text, rule, pattern, message, skip = () => false) {
  const global = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  const found = [];
  for (const match of text.matchAll(global)) {
    if (skip(match)) continue;
    found.push({ file, line: lineAt(text, match.index), rule, text: match[WHOLE_MATCH].trim(), message });
  }
  return found;
}

/**
 * @param {string} file
 * @param {string} source
 * @param {number} offset index of `css` inside the file text
 * @param {string} fileText
 * @returns {Finding[]}
 */
function lintCss(file, source, offset, fileText) {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));
  const found = [];
  for (const match of css.matchAll(CSS_RULE)) {
    const selector = match[FIRST_GROUP].trim();
    const body = match[SECOND_GROUP];
    const line = lineAt(fileText, offset + match.index + match[WHOLE_MATCH].indexOf(selector));
    if (UPPERCASE.test(body) && TRACKING.test(body) && MONO.test(body)) {
      found.push({
        file,
        line,
        rule: 'uppercase-label',
        text: selector,
        message:
          'Uppercase, tracked, monospace label styling is eyebrow furniture. Delete the element or use plain text.',
      });
    }
    if (GLOW.test(body) && ROUND.test(body)) {
      found.push({
        file,
        line,
        rule: 'glow-dot',
        text: selector,
        message: 'A round element with a glow is a status dot. Show a state only when it is exceptional, as text.',
      });
    }
    if (PULSE.test(body)) {
      found.push({
        file,
        line,
        rule: 'glow-dot',
        text: selector,
        message: 'Pulsing or blinking animation on a status element.',
      });
    }
  }
  for (const match of css.matchAll(new RegExp(PULSE.source, 'g'))) {
    if (match[WHOLE_MATCH].startsWith('@keyframes')) {
      found.push({
        file,
        line: lineAt(fileText, offset + match.index),
        rule: 'glow-dot',
        text: match[WHOLE_MATCH],
        message: 'Pulsing or blinking animation on a status element.',
      });
    }
  }
  return found;
}

/**
 * @param {string} file
 * @param {string} text
 * @returns {Finding[]}
 */
function lintContentFrontMatter(file, text) {
  const block = /^---\n([\s\S]*?)\n---/.exec(text);
  if (!block) return [];
  const field = (name) => new RegExp(`^${name}:\\s*(.+)$`, 'm').exec(block[FIRST_GROUP]);
  const title = field('title');
  const description = field('description');
  if (!title || !description) return [];
  const clean = (value) => value.replace(/^["']|["']$/g, '');
  if (!restates(clean(title[FIRST_GROUP]), clean(description[FIRST_GROUP]))) return [];
  return [
    {
      file,
      line: lineAt(text, text.indexOf(description[WHOLE_MATCH])),
      rule: 'restated-caption',
      text: description[WHOLE_MATCH],
      message: `The description only repeats the title "${clean(title[FIRST_GROUP])}". Delete it.`,
    },
  ];
}

/**
 * Lint one file's text. `file` selects the rules by extension and appears in each finding.
 * @param {string} file
 * @param {string} text
 * @returns {Finding[]}
 */
export function lintText(file, text) {
  const found = [];
  const extension = file.slice(file.lastIndexOf('.'));
  if (extension === '.css') return lintCss(file, text, NONE, text);

  found.push(
    ...matchAll(
      file,
      text,
      'made-with',
      new RegExp(MADE_WITH.source, 'gi'),
      'A "made with" credit names the build stack. Only the shell footer credit is allowed.',
      (match) => {
        ALLOWED_FOOTER.lastIndex = match.index;
        return ALLOWED_FOOTER.test(text);
      },
    ),
    ...matchAll(file, text, 'source-note', SOURCE_NOTE, 'Boilerplate that explains the page to itself. Delete it.'),
  );

  if (extension === '.md' || extension === '.mdx') found.push(...lintContentFrontMatter(file, text));
  if (extension !== '.astro') return found;

  for (const style of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)) {
    found.push(
      ...lintCss(file, style[FIRST_GROUP], style.index + style[WHOLE_MATCH].indexOf(style[FIRST_GROUP]), text),
    );
  }
  const markup = text.replace(/<(style|script)\b[\s\S]*?<\/\1>/g, (block) => block.replace(/[^\n]/g, ' '));
  found.push(
    ...matchAll(file, markup, 'eyebrow', EYEBROW_CLASS, 'An eyebrow or kicker above a heading. Delete it.'),
    ...matchAll(file, markup, 'eyebrow', EYEBROW_TEXT, 'Numbered or "//" furniture above a heading. Delete it.'),
    ...matchAll(
      file,
      markup,
      'numbered-step',
      STEP_LABEL,
      'A step number inside a list that already numbers its items.',
    ),
  );
  for (const match of markup.matchAll(HEADING_THEN_PARAGRAPH)) {
    if (restates(match[FIRST_GROUP], match[SECOND_GROUP])) {
      found.push({
        file,
        line: lineAt(markup, match.index),
        rule: 'restated-caption',
        text: match[SECOND_GROUP].trim(),
        message: `The paragraph only repeats its heading "${match[FIRST_GROUP].trim()}". Delete it.`,
      });
    }
  }
  return found;
}

/** @param {string} directory @returns {AsyncGenerator<string>} */
async function* walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name)) yield* walk(join(directory, entry.name));
    } else if (SCANNED_EXTENSIONS.has(entry.name.slice(entry.name.lastIndexOf('.'))) && !TEST_FILE.test(entry.name)) {
      yield join(directory, entry.name);
    }
  }
}

export const ALLOW_FILE = 'copy-lint.allow.json';

/**
 * @param {string} root
 * @returns {Promise<{ file: string, rule: string, text: string, reason: string }[]>}
 */
async function readAllowList(root) {
  let raw;
  try {
    raw = await readFile(join(root, ALLOW_FILE), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const entries = JSON.parse(raw);
  for (const entry of entries) {
    for (const key of ['file', 'rule', 'text', 'reason']) {
      if (typeof entry[key] !== 'string' || entry[key] === '') {
        throw new Error(`${ALLOW_FILE}: every entry needs a non-empty "${key}": ${JSON.stringify(entry)}`);
      }
    }
  }
  return entries;
}

/**
 * Lint every source file under `<root>/src`. Findings listed in `<root>/copy-lint.allow.json` (file, rule, text
 * and a reason) are dropped. An entry that matches nothing is itself a finding, so stale entries cannot pile up.
 * @param {string} root
 * @returns {Promise<Finding[]>}
 */
export async function lintProject(root) {
  const allow = await readAllowList(root);
  const used = new Set();
  const found = [];
  for await (const path of walk(join(root, 'src'))) {
    for (const finding of lintText(relative(root, path), await readFile(path, 'utf8'))) {
      const index = allow.findIndex(
        (entry) => entry.file === finding.file && entry.rule === finding.rule && entry.text === finding.text,
      );
      if (index === NOT_FOUND) found.push(finding);
      else used.add(index);
    }
  }
  allow.forEach((entry, index) => {
    if (!used.has(index)) {
      found.push({
        file: ALLOW_FILE,
        line: FIRST_LINE,
        rule: 'stale-allow',
        text: entry.text,
        message: `The entry for ${entry.file} (${entry.rule}) matches no finding. Delete it.`,
      });
    }
  });
  return found;
}
