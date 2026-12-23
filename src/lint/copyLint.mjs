import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

const SCANNED_EXTENSIONS = new Set(['.astro', '.css', '.md', '.mdx', '.ts', '.js', '.mjs']);
const SKIPPED_DIRECTORIES = new Set(['node_modules', 'dist', '.astro', '.git']);
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]s$/;
const MIN_STEMMABLE_LENGTH = 4;
const MIN_REPEATED_WORDS = 2;
const FIRST_LINE = 1;
const NONE = 0;
const NEWLINE_CODE = '\n'.charCodeAt(NONE);
const WHOLE_MATCH = 0;
const FIRST_GROUP = 1;
const SECOND_GROUP = 2;
const THIRD_GROUP = 3;
const FOURTH_GROUP = 4;
const FIFTH_GROUP = 5;
const TRAILING_S_LENGTH = 1;
const ES_LENGTH = 2;
const SIBILANT_PLURAL = /(?:ch|sh|x|ss|z)es$/;
const NOT_FOUND = -1;
const FIRST_OCCURRENCE = 1;

/** The one credit that stays: the shell footer's `Made with Astro + WebTUI`, compared on the rendered text. */
const MAX_CREDIT_GAP = 200;
const ALLOWED_FOOTER = new RegExp(
  `Made with\\s+Astro\\s+\\+\\s+WebTUI\\b(?!\\s*\\+)(?:\\s+by\\b|\\s*\\{[\\s\\S]{0,${MAX_CREDIT_GAP}}?\\bby\\b)(?:\\{'\\s*'\\}|\\s)*(?:\\w|\\{\\s*\\w)`,
  'y',
);
const FOOTER_FILE = 'SiteFooter.astro';
const MADE_WITH =
  /\b(?:made with|built with|crafted with|powered by)\s+(?:astro|webtui|hugo|next\.?js|react|vue|svelte|tailwind|vite|ai|claude|chatgpt|gpt|love)\b/gi;
const SOURCE_NOTE = /\b(?:links? to the source|projects? without a link are closed|source code on github)\b/gi;
const CODE_COMMENT = /(?<=^|[\s;{}])\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
const STATE_NARRATION = /\b(?:using default|no file selected)\b/gi;
const CLASS_ATTRIBUTE = /(?<![-\w])class(?::list)?=(?:"([^"]*)"|'([^']*)'|\{([^}]*)\})/g;
const EYEBROW_CLASS = /(?:^|[^\w-])(?:eyebrow|kicker|overline|section-kicker|meta-row)(?![\w-])/;
const STEP_CLASS = /(?:^|[^\w-])(?:step-number|step-num|track-index)(?![\w-])/;
const EYEBROW_TEXT = />\s*(?:\/\/\s*\S|\d{1,2}\s*[-–./]\s*[A-Z][A-Z ]{2,}\b)/g;
const STEP_LABEL = /<(?:strong|span|b|small|em|div)\b[^>]*>\s*0\d\s*<\//g;
const LABEL_THEN_CAPTION = /<(h[1-6]|label|legend)\b[^>]*>([\s\S]*?)<\/\1>\s*<(p|small|span)\b[^>]*>([\s\S]*?)<\/\3>/g;
const FIELD_INSTRUCTION = /^(?:enter|type|input)\s+/i;
/** Stat notes that describe how the number is computed, tested on the raw prop text. */
const COMPUTATION_NOTES = [/÷|\bdivided by\b/i, /\bproportional\b/i, /\b(?:for|across) the selected\b/i];
/** `using ${n} ... per batch`: the note spells out the variables the value is computed from. */
const USING_VARIABLE = /\busing\s+\$\{[^}]*\}/gi;
const PER_WORD = /\bper\b/iy;
const VARIABLE_OPEN = '${';
const ONE_CHARACTER = 1;
const REACHED = 1;
/** Only a stat tile carries a computed number, so only its notes are read as computation notes. */
const STAT_TAG = /^<StatCard\b|(?<![-\w])(?:valueId|value)=/;
/** A note that is only interpolations and a unit, like `${n} ${plural} per batch.` */
const INTERPOLATED_UNIT_NOTE = /^(?:\$\{[^}]*\}\s*)+per\s+\w+\.?$/i;
const COMPONENT_TAG = /<[A-Z][\w.]*\b[^>]*>/g;
const LABEL_PROPS = ['label', 'title'];
const CAPTION_PROPS = ['note', 'hint', 'caption', 'subtitle', 'help', 'subtext'];
const SHORT_ELEMENT = /<(span|a|button|p|small|li|h[1-6])\b([^>]*)>([^<{}]+)<\/\1>/g;
const HIDDEN_FROM_SIGHT = /sr-only|visually-hidden|aria-hidden/;
const FORM_START = /<form\b/g;
const CSS_RULE = /([^{}]+)\{([^{}]*)\}/g;
const LABEL_SELECTOR = /(?:^|[\s>+~])(?:dt|th|legend|label|summary)(?=$|[.:#[])/;
const UNTRACKED = /^(?:normal|0(?:\.0+)?(?:px|rem|em)?)(?:\s*!important)?$/i;
const SHADOW_GLOW = /(?:^|,)\s*(?:inset\s+)?0(?:px)?\s+0(?:px)?\s+([\d.]+)(?:px|rem|em)/g;
const MONO = /monospace|--font-mono/;
const ROUND = /^(?:50%|100%|999\d*px)(?!\w)/;
const PULSE = /animation[^;]*\b(?:pulse|blink|glow)\b|@keyframes\s+(?:pulse|blink|glow)\b/;

/** Words that add nothing to a label: articles, pronouns, auxiliaries and modals. */
const STOP_WORDS = new Set(
  (
    'a an the this that these those is are be was it its of to in on for and or my your our very ' +
    'could would should please requested'
  ).split(' '),
);

/** Words an input instruction uses to say what kind of value the label already names. */
const INPUT_FILLER_WORDS = new Set([...STOP_WORDS, 'any', 'unsigned', 'decimal', 'number', 'count', 'value', 'amount']);
/** Extra filler for a blog description under its title, where it only gives the post's place in a series. */
const BLOG_FILLER_WORDS = new Set([
  ...STOP_WORDS,
  ...'update another several more after first second third months blog post page'.split(' '),
]);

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
  if (word.length < MIN_STEMMABLE_LENGTH) return word;
  if (SIBILANT_PLURAL.test(word)) return word.slice(NONE, -ES_LENGTH);
  return word.endsWith('s') && !word.endsWith('ss') ? word.slice(NONE, -TRAILING_S_LENGTH) : word;
}

/**
 * True when `caption` repeats a word of `label` and every other word is filler, so it adds nothing. A caption
 * with a word the label lacks (a unit, a reason) does not restate it.
 * @param {string} label
 * @param {string} caption
 * @param {Set<string>} [filler]
 */
export function restates(label, caption, filler = STOP_WORDS) {
  const labelWords = new Set(words(label).map(stem));
  const captionWords = words(caption);
  const repeated = captionWords.filter((word) => labelWords.has(stem(word)));
  return repeated.length > NONE && captionWords.every((word) => filler.has(word) || labelWords.has(stem(word)));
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
 * Replace every match with spaces, keeping newlines, so offsets and line numbers stay valid.
 * @param {string} text
 * @param {RegExp} pattern
 */
function blank(text, pattern) {
  return text.replace(pattern, (block) => block.replace(/[^\n]/g, ' '));
}

/**
 * Whether `using ${a}` is followed by a whole word `per`, reached by stepping over any character
 * except `.` or over a whole `${...}`. This is the language of
 * `/\busing\s+\$\{[^}]*\}(?:\$\{[^}]*\}|[^.])*?\bper\b/i`, scanned in linear time: that pattern
 * backtracked exponentially on notes with many variables and no `per`.
 * @param {string} raw
 */
function hasUsingVariablesNote(raw) {
  const reached = new Uint8Array(raw.length + ONE_CHARACTER);
  const pending = [];
  for (const match of raw.matchAll(USING_VARIABLE)) {
    const start = match.index + match[WHOLE_MATCH].length;
    if (!reached[start]) {
      reached[start] = REACHED;
      pending.push(start);
    }
  }
  while (pending.length > NONE) {
    const at = pending.pop();
    PER_WORD.lastIndex = at;
    if (PER_WORD.test(raw)) return true;
    const next = [];
    if (at < raw.length && raw[at] !== '.') next.push(at + ONE_CHARACTER);
    if (raw.startsWith(VARIABLE_OPEN, at)) {
      const close = raw.indexOf('}', at + VARIABLE_OPEN.length);
      if (close !== NOT_FOUND) next.push(close + ONE_CHARACTER);
    }
    for (const position of next) {
      if (!reached[position]) {
        reached[position] = REACHED;
        pending.push(position);
      }
    }
  }
  return false;
}

/** Visible words of an element's inner markup: tags and `{expressions}` removed. @param {string} markup */
function visibleText(markup) {
  return markup
    .replace(/<[^>]*>/g, ' ')
    .replace(/\{[^{}]*\}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * @param {string} file
 * @param {string} text
 * @param {string} rule
 * @param {RegExp} pattern global
 * @param {string} message
 * @param {(match: RegExpExecArray) => boolean} [skip]
 * @returns {Finding[]}
 */
function matchAll(file, text, rule, pattern, message, skip = () => false) {
  const found = [];
  for (const match of text.matchAll(pattern)) {
    if (skip(match)) continue;
    found.push({ file, line: lineAt(text, match.index), rule, text: match[WHOLE_MATCH].trim(), message });
  }
  return found;
}

/**
 * @param {string} body
 * @param {string} name
 * @returns {string | undefined}
 */
function declaration(body, name) {
  const match = new RegExp(`(?:^|[;\\s])${name}\\s*:\\s*([^;]+)`).exec(body);
  return match?.[FIRST_GROUP].trim();
}

/** @param {string} body */
function isGlowing(body) {
  return [...(declaration(body, 'box-shadow') ?? '').matchAll(SHADOW_GLOW)].some(
    (shadow) => Number.parseFloat(shadow[FIRST_GROUP]) > NONE,
  );
}

/** @param {string} body */
function isTracked(body) {
  const value = declaration(body, 'letter-spacing');
  return value !== undefined && !UNTRACKED.test(value);
}

/** @param {string} body */
function isMono(body) {
  return MONO.test(declaration(body, 'font-family') ?? '') || MONO.test(declaration(body, 'font') ?? '');
}

/** A label for an adjacent value (`dt`, `th`, `legend`, `label`, `summary`) is not an eyebrow. @param {string} selector */
function isLabelSelector(selector) {
  return selector.split(',').every((part) => LABEL_SELECTOR.test(part.trim()));
}

/**
 * @param {string} file
 * @param {string} source
 * @param {number} offset index of `source` inside the file text
 * @param {string} fileText
 * @returns {Finding[]}
 */
function lintCss(file, source, offset, fileText) {
  const css = blank(source, /\/\*[\s\S]*?\*\//g);
  const found = [];
  for (const match of css.matchAll(CSS_RULE)) {
    const selector = match[FIRST_GROUP].trim();
    const body = match[SECOND_GROUP];
    const line = lineAt(fileText, offset + match.index + match[WHOLE_MATCH].indexOf(selector));
    const uppercase =
      declaration(body, 'text-transform')
        ?.replace(/\s*!important$/i, '')
        .trim()
        .toLowerCase() === 'uppercase';
    if (uppercase && isTracked(body) && isMono(body) && !isLabelSelector(selector)) {
      found.push({
        file,
        line,
        rule: 'uppercase-label',
        text: selector,
        message:
          'Uppercase, tracked, monospace label styling is eyebrow furniture. Delete the element or use plain text.',
      });
    }
    if (isGlowing(body) && ROUND.test(declaration(body, 'border-radius') ?? '')) {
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
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!block) return [];
  const field = (name) => new RegExp(`^${name}:[ \\t]*(.+?)\\r?$`, 'm').exec(block[FIRST_GROUP]);
  const title = field('title');
  const description = field('description');
  if (!title || !description) return [];
  const clean = (value) => value.replace(/^["']|["']$/g, '');
  if (!restates(clean(title[FIRST_GROUP]), clean(description[FIRST_GROUP]), BLOG_FILLER_WORDS)) return [];
  return [
    {
      file,
      line: lineAt(text, text.indexOf(description[WHOLE_MATCH])),
      rule: 'restated-caption',
      text: description[WHOLE_MATCH].trim(),
      message: `The description only repeats the title "${clean(title[FIRST_GROUP])}". Delete it.`,
    },
  ];
}

/**
 * The literal text of a component prop: `"..."`, `'...'`, `{"..."}` or a template literal with its `${}` removed.
 * An expression-only prop gives an empty string.
 * @param {string} attributes
 * @param {string} name
 * @returns {string | undefined} undefined when the prop is absent
 */
function propRaw(attributes, name) {
  const match = new RegExp(
    `(?<![-\\w])${name}=(?:"([^"]*)"|'([^']*)'|\\{"([^"]*)"\\}|\\{'([^']*)'\\}|\\{\`([^\`]*)\`\\}|\\{[^}]*\\})`,
  ).exec(attributes);
  if (!match) return undefined;
  return match.slice(FIRST_GROUP, FIRST_GROUP + FIFTH_GROUP).find((group) => group !== undefined) ?? '';
}

/**
 * The literal text of a prop with its `${}` parts replaced by spaces.
 * @param {string} attributes
 * @param {string} name
 * @returns {string | undefined}
 */
function propText(attributes, name) {
  return propRaw(attributes, name)?.replace(/\$\{[^}]*\}/g, ' ');
}

/**
 * Markup rules, run on text with front matter, styles and scripts blanked.
 * @param {string} file
 * @param {string} markup
 * @returns {Finding[]}
 */
function lintMarkup(file, markup) {
  const found = [];
  for (const attribute of markup.matchAll(CLASS_ATTRIBUTE)) {
    const value = attribute[FIRST_GROUP] ?? attribute[SECOND_GROUP] ?? attribute[THIRD_GROUP];
    const line = lineAt(markup, attribute.index);
    if (EYEBROW_CLASS.test(value)) {
      found.push({
        file,
        line,
        rule: 'eyebrow',
        text: value.trim(),
        message: 'An eyebrow or meta row above a heading. Delete it.',
      });
    }
    if (STEP_CLASS.test(value)) {
      found.push({
        file,
        line,
        rule: 'numbered-step',
        text: value.trim(),
        message: 'A zero-padded index label on an item. Delete it.',
      });
    }
  }
  found.push(
    ...matchAll(file, markup, 'eyebrow', EYEBROW_TEXT, 'Numbered or "//" furniture above a heading. Delete it.'),
    ...matchAll(file, markup, 'numbered-step', STEP_LABEL, 'A zero-padded index label on an item. Delete it.'),
  );

  for (const match of markup.matchAll(LABEL_THEN_CAPTION)) {
    const label = visibleText(match[SECOND_GROUP]);
    const caption = visibleText(match[FOURTH_GROUP]);
    const asksForInput =
      (match[FIRST_GROUP] === 'label' || match[FIRST_GROUP] === 'legend') &&
      FIELD_INSTRUCTION.test(caption) &&
      restates(label, caption.replace(FIELD_INSTRUCTION, ''), INPUT_FILLER_WORDS);
    if (label !== '' && (restates(label, caption) || asksForInput)) {
      found.push({
        file,
        line: lineAt(markup, match.index),
        rule: 'restated-caption',
        text: caption,
        message: `The text under "${label}" only repeats it. Delete it.`,
      });
    }
  }

  for (const tag of markup.matchAll(COMPONENT_TAG)) {
    const label = LABEL_PROPS.map((name) => propText(tag[WHOLE_MATCH], name)).find((value) => value !== undefined);
    if (label === undefined) continue;
    for (const name of CAPTION_PROPS) {
      const raw = propRaw(tag[WHOLE_MATCH], name)?.trim();
      if (
        raw &&
        STAT_TAG.test(tag[WHOLE_MATCH]) &&
        (INTERPOLATED_UNIT_NOTE.test(raw) ||
          hasUsingVariablesNote(raw) ||
          COMPUTATION_NOTES.some((pattern) => pattern.test(raw.replace(/\$\{[^}]*\}/g, ' '))))
      ) {
        found.push({
          file,
          line: lineAt(markup, tag.index),
          rule: 'computation-note',
          text: raw,
          message: `The ${name} explains how the value is computed. Delete it, or say what the value means.`,
        });
      }
      const caption = propText(tag[WHOLE_MATCH], name)?.trim();
      if (caption && restates(label, caption)) {
        found.push({
          file,
          line: lineAt(markup, tag.index),
          rule: 'restated-caption',
          text: caption,
          message:
            label.trim() === ''
              ? `The ${name} only restates the label. Delete it.`
              : `The ${name} only repeats the label "${label.trim()}". Delete it.`,
        });
      }
    }
  }

  const seen = new Map();
  const formStarts = [...markup.matchAll(FORM_START)].map((form) => form.index);
  for (const match of markup.matchAll(SHORT_ELEMENT)) {
    if (HIDDEN_FROM_SIGHT.test(match[SECOND_GROUP])) continue;
    const text = match[THIRD_GROUP].replace(/\s+/g, ' ').trim();
    if (words(text).length < MIN_REPEATED_WORDS) continue;
    const formNumber = formStarts.filter((start) => start < match.index).length;
    const key = `${formNumber}:${text.toLowerCase()}`;
    const count = (seen.get(key) ?? NONE) + FIRST_OCCURRENCE;
    seen.set(key, count);
    if (count > FIRST_OCCURRENCE) {
      found.push({
        file,
        line: lineAt(markup, match.index),
        rule: 'repeated-label',
        text,
        message: 'The same line repeats on every card. Delete it, the card already says where it goes.',
      });
    }
  }
  return found;
}

/**
 * Lint one file's text. `file` selects the rules by extension and appears in each finding.
 * @param {string} file
 * @param {string} text
 * @returns {Finding[]}
 */
export function lintText(file, text) {
  const extension = file.slice(file.lastIndexOf('.')).toLowerCase();
  if (extension === '.css') return lintCss(file, text, NONE, text);

  const isMarkup = extension === '.astro' || extension === '.md' || extension === '.mdx';
  const rendered = isMarkup ? blank(text, /<[^>]*>/g) : text;
  const found = [];
  if (extension === '.md' || extension === '.mdx') {
    found.push(...lintContentFrontMatter(file, text));
  } else {
    const copy = blank(rendered, CODE_COMMENT);
    found.push(
      ...matchAll(
        file,
        copy,
        'made-with',
        MADE_WITH,
        'A "made with" credit names the build stack. Only the shell footer credit is allowed.',
        (match) => {
          ALLOWED_FOOTER.lastIndex = match.index;
          return file.split(/[\\/]/).pop() === FOOTER_FILE && ALLOWED_FOOTER.test(copy);
        },
      ),
      ...matchAll(file, copy, 'source-note', SOURCE_NOTE, 'Boilerplate that explains the page to itself. Delete it.'),
      ...matchAll(file, copy, 'state-narration', STATE_NARRATION, 'Narrates the app state. Show nothing instead.'),
    );
  }
  if (extension === '.astro') {
    for (const style of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)) {
      found.push(
        ...lintCss(file, style[FIRST_GROUP], style.index + style[WHOLE_MATCH].indexOf(style[FIRST_GROUP]), text),
      );
    }
    const markup = blank(blank(text, /^---\r?\n[\s\S]*?\r?\n---/), /<(style|script)\b[\s\S]*?<\/\1>/g);
    found.push(...lintMarkup(file, markup));
  }
  const unique = new Map(found.map((finding) => [`${finding.line}:${finding.rule}`, finding]));
  return [...unique.values()];
}

/**
 * @param {string} directory
 * @param {Set<string>} [visited] real paths of directories already walked, so a symlink cycle cannot loop
 * @returns {AsyncGenerator<string>}
 */
async function* walk(directory, visited = new Set()) {
  let realDirectory;
  try {
    realDirectory = await realpath(directory);
  } catch {
    return;
  }
  if (visited.has(realDirectory)) return;
  visited.add(realDirectory);
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    let isDirectory = entry.isDirectory();
    let isFile = entry.isFile();
    if (entry.isSymbolicLink()) {
      let target;
      try {
        target = await stat(path);
      } catch {
        continue;
      }
      isDirectory = target.isDirectory();
      isFile = target.isFile();
    }
    if (isDirectory) {
      if (!SKIPPED_DIRECTORIES.has(entry.name)) yield* walk(path, visited);
    } else if (
      isFile &&
      SCANNED_EXTENSIONS.has(entry.name.slice(entry.name.lastIndexOf('.')).toLowerCase()) &&
      !TEST_FILE.test(entry.name)
    ) {
      yield path;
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
  let entries;
  try {
    entries = JSON.parse(raw);
  } catch (error) {
    throw new Error(`${ALLOW_FILE}: invalid JSON: ${error.message}`, { cause: error });
  }
  if (!Array.isArray(entries)) {
    throw new Error(`${ALLOW_FILE}: expected an array of entries: ${JSON.stringify(entries)}`);
  }
  for (const entry of entries) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new Error(`${ALLOW_FILE}: every entry must be an object: ${JSON.stringify(entry)}`);
    }
    for (const key of ['file', 'rule', 'text', 'reason']) {
      if (typeof entry[key] !== 'string' || entry[key].trim() === '') {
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
  const source = join(root, 'src');
  try {
    await readdir(source);
  } catch (error) {
    if (error.code === 'ENOENT')
      throw new Error(`No src directory in ${root}. Run astro-shell-copy-lint from the site root.`, { cause: error });
    throw error;
  }
  for await (const path of walk(source)) {
    for (const finding of lintText(relative(root, path).split(sep).join('/'), await readFile(path, 'utf8'))) {
      const index = allow.findIndex(
        (entry, entryIndex) =>
          !used.has(entryIndex) &&
          entry.file === finding.file &&
          entry.rule === finding.rule &&
          entry.text === finding.text,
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
