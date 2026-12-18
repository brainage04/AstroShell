import { assert, choice, expect, host, test, type Choice } from '@anomaly/tear/mbt';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ALLOW_FILE, lintProject, lintText, type Finding } from '../src/lint/copyLint.mjs';

type FileKey = 'index' | 'style' | 'post';
type FileVariant = 'clean' | 'missing' | 'eyebrow' | 'repeatedTwo' | 'sourceTwo' | 'cssTwo' | 'upper' | 'restated';

const FILE_KEYS: readonly FileKey[] = ['index', 'style', 'post'];
const FILE_PATHS: Record<FileKey, string> = {
  index: 'src/pages/index.astro',
  style: 'src/styles/theme.css',
  post: 'src/content/post.md',
};
const FILE_VARIANTS: Record<FileKey, readonly FileVariant[]> = {
  index: ['clean', 'missing', 'eyebrow', 'repeatedTwo', 'sourceTwo', 'cssTwo'],
  style: ['clean', 'missing', 'upper'],
  post: ['clean', 'missing', 'restated'],
};
const FILE_CONTENT: Record<FileKey, Partial<Record<FileVariant, string>>> = {
  index: {
    clean: '<h1>Home</h1>\n',
    eyebrow: '<p class="eyebrow">Projects</p>\n<h2>Projects</h2>\n',
    repeatedTwo:
      '<span>Open calculator</span><span>Open calculator</span><span>Buy now</span><span>Buy now</span>\n',
    sourceTwo: '<p>Titles link to the source code on GitHub. Projects without a link are closed source.</p>\n',
    cssTwo:
      '<style>.a{text-transform:uppercase;letter-spacing:.1em;font-family:monospace}.b{text-transform:uppercase;letter-spacing:.1em;font-family:monospace}</style>\n',
  },
  style: {
    clean: '.card { color: red; }\n',
    upper: '.meta{text-transform:uppercase;letter-spacing:.1em;font-family:monospace}\n',
  },
  post: {
    clean: '# Post\n\nBody\n',
    restated: '---\ntitle: My first blog\ndescription: This is my very first blog!\n---\nBody\n',
  },
};

interface AllowEntry {
  file: string;
  rule: string;
  text: string;
  reason: string;
}

type AllowKey =
  | 'eyebrow'
  | 'repeatedOpen'
  | 'repeatedBuy'
  | 'sourceFirst'
  | 'sourceSecond'
  | 'cssA'
  | 'cssB'
  | 'upper'
  | 'restated';

const ALLOW_DEFS: Record<AllowKey, AllowEntry> = {
  eyebrow: { file: FILE_PATHS.index, rule: 'eyebrow', text: 'eyebrow', reason: 'fixture allow' },
  repeatedOpen: { file: FILE_PATHS.index, rule: 'repeated-label', text: 'Open calculator', reason: 'fixture allow' },
  repeatedBuy: { file: FILE_PATHS.index, rule: 'repeated-label', text: 'Buy now', reason: 'fixture allow' },
  sourceFirst: { file: FILE_PATHS.index, rule: 'source-note', text: 'link to the source', reason: 'fixture allow' },
  sourceSecond: {
    file: FILE_PATHS.index,
    rule: 'source-note',
    text: 'Projects without a link are closed',
    reason: 'fixture allow',
  },
  cssA: { file: FILE_PATHS.index, rule: 'uppercase-label', text: '.a', reason: 'fixture allow' },
  cssB: { file: FILE_PATHS.index, rule: 'uppercase-label', text: '.b', reason: 'fixture allow' },
  upper: { file: FILE_PATHS.style, rule: 'uppercase-label', text: '.meta', reason: 'fixture allow' },
  restated: {
    file: FILE_PATHS.post,
    rule: 'restated-caption',
    text: 'description: This is my very first blog!',
    reason: 'fixture allow',
  },
};
const ALLOW_KEYS = Object.keys(ALLOW_DEFS) as AllowKey[];

type Action =
  | { op: 'setFile'; file: FileKey; variant: FileVariant }
  | { op: 'addAllow'; key: AllowKey }
  | { op: 'removeAllow'; key: AllowKey };

interface AllowSnapshot extends AllowEntry {
  key: AllowKey;
}

interface CopySnapshot {
  files: Record<FileKey, FileVariant>;
  allow: AllowSnapshot[];
  findings: Finding[];
  direct: Finding[];
  error: string | null;
}

class CopyProjectHost {
  root = '';
  readonly files: Record<FileKey, FileVariant> = { index: 'clean', style: 'clean', post: 'clean' };
  readonly allowKeys: AllowKey[] = [];
  findings: Finding[] = [];
  direct: Finding[] = [];
  error: string | null = null;

  async init(): Promise<void> {
    this.root = await mkdtemp(join(tmpdir(), 'astro-shell-copy-tear-'));
    await this.syncFiles();
    await this.syncAllow();
    await this.lint();
  }

  async close(): Promise<void> {
    if (this.root) await rm(this.root, { recursive: true, force: true });
  }

  async syncFiles(): Promise<void> {
    for (const key of FILE_KEYS) {
      const path = join(this.root, FILE_PATHS[key]);
      const variant = this.files[key];
      const content = FILE_CONTENT[key][variant];
      if (content === undefined) {
        await rm(path, { force: true });
        continue;
      }
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content);
    }
  }

  async syncAllow(): Promise<void> {
    const path = join(this.root, ALLOW_FILE);
    if (this.allowKeys.length === 0) {
      await rm(path, { force: true });
      return;
    }
    const entries = this.allowKeys.map((key) => ALLOW_DEFS[key]);
    await writeFile(path, JSON.stringify(entries));
  }

  directFindings(): Finding[] {
    const found: Finding[] = [];
    for (const key of FILE_KEYS) {
      const content = FILE_CONTENT[key][this.files[key]];
      if (content === undefined) continue;
      found.push(...lintText(FILE_PATHS[key], content));
    }
    return found;
  }

  async lint(): Promise<void> {
    this.direct = this.directFindings();
    try {
      this.findings = await lintProject(this.root);
      this.error = null;
    } catch (error) {
      this.findings = [];
      this.error = error instanceof Error ? error.message : String(error);
    }
  }

  async act(action: Action): Promise<void> {
    if (action.op === 'setFile') {
      this.files[action.file] = action.variant;
      await this.syncFiles();
    } else if (action.op === 'addAllow') {
      if (!this.allowKeys.includes(action.key)) this.allowKeys.push(action.key);
      await this.syncAllow();
    } else {
      const at = this.allowKeys.indexOf(action.key);
      if (at !== -1) this.allowKeys.splice(at, 1);
      await this.syncAllow();
    }
    await this.lint();
  }

  snapshot(): CopySnapshot {
    return {
      files: { ...this.files },
      allow: this.allowKeys.map((key) => ({ key, ...ALLOW_DEFS[key] })),
      findings: this.findings.map((finding) => ({ ...finding })),
      direct: this.direct.map((finding) => ({ ...finding })),
      error: this.error,
    };
  }
}

const copyHost = host<CopyProjectHost, Action, CopySnapshot, CopySnapshot>({
  async open() {
    const project = new CopyProjectHost();
    await project.init();
    return project;
  },
  async act(project, action) {
    await project.act(action);
    return project.snapshot();
  },
  observe(project) {
    return project.snapshot();
  },
  async close(project) {
    await project.close();
  },
});

function sameFinding(a: Finding, b: Finding): boolean {
  return (
    a.file === b.file &&
    a.line === b.line &&
    a.rule === b.rule &&
    a.text === b.text &&
    a.message === b.message
  );
}

function allowed(allow: readonly AllowEntry[], file: string, rule: string, text: string): boolean {
  return allow.some((entry) => entry.file === file && entry.rule === rule && entry.text === text);
}

function expectedFindings(files: Record<FileKey, FileVariant>): { file: string; rule: string; text: string }[] {
  const expected: { file: string; rule: string; text: string }[] = [];
  if (files.index === 'eyebrow') {
    expected.push({ file: FILE_PATHS.index, rule: 'eyebrow', text: 'eyebrow' });
  }
  if (files.index === 'repeatedTwo') {
    expected.push({ file: FILE_PATHS.index, rule: 'repeated-label', text: 'Buy now' });
  }
  if (files.index === 'sourceTwo') {
    expected.push({ file: FILE_PATHS.index, rule: 'source-note', text: 'Projects without a link are closed' });
  }
  if (files.index === 'cssTwo') {
    expected.push({ file: FILE_PATHS.index, rule: 'uppercase-label', text: '.b' });
  }
  if (files.style === 'upper') {
    expected.push({ file: FILE_PATHS.style, rule: 'uppercase-label', text: '.meta' });
  }
  if (files.post === 'restated') {
    expected.push({
      file: FILE_PATHS.post,
      rule: 'restated-caption',
      text: 'description: This is my very first blog!',
    });
  }
  return expected;
}

export const suite = test<Action, undefined, { copy: typeof copyHost }>({
  id: 'astro-shell-copy-allowlist-reconciliation',
  maxSteps: 24,
  hosts: { copy: copyHost },
  choices(w): Choice<Action>[] {
    const snapshot = w.snapshots.copy;
    const actions: Choice<Action>[] = [];
    for (const file of FILE_KEYS) {
      for (const variant of FILE_VARIANTS[file]) {
        if (snapshot?.files[file] === variant) continue;
        actions.push(choice<Action>({ op: 'setFile', file, variant }, variant === 'clean' ? 1 : 2));
      }
    }
    for (const key of ALLOW_KEYS) {
      const present = snapshot?.allow.some((entry) => entry.key === key) ?? false;
      if (present) actions.push(choice<Action>({ op: 'removeAllow', key }, 1));
      else actions.push(choice<Action>({ op: 'addAllow', key }, 2));
    }
    return actions;
  },
  act(w, action) {
    w.hosts.copy.send(action);
  },
  check(w) {
    const snapshot = w.snapshots.copy;
    assert(snapshot.error === null, 'lint-project-succeeds-on-fixture-project');
    const reported = snapshot.findings.filter((finding) => finding.rule !== 'stale-allow');
    const stale = snapshot.findings.filter((finding) => finding.rule === 'stale-allow');

    for (const finding of snapshot.direct) {
      const isAllowed = allowed(snapshot.allow, finding.file, finding.rule, finding.text);
      const isReported = reported.some((candidate) => sameFinding(candidate, finding));
      if (isAllowed) assert(!isReported, 'allowed-finding-is-dropped');
      else assert(isReported, 'unallowed-finding-is-reported');
    }

    for (const finding of reported) {
      assert(
        snapshot.direct.some((candidate) => sameFinding(candidate, finding)),
        'reported-finding-matches-direct-lint',
      );
      assert(
        !allowed(snapshot.allow, finding.file, finding.rule, finding.text),
        'reported-finding-is-not-allowed',
      );
    }

    for (const entry of snapshot.allow) {
      const matched = snapshot.direct.some(
        (finding) => finding.file === entry.file && finding.rule === entry.rule && finding.text === entry.text,
      );
      const isStale = stale.some(
        (finding) =>
          finding.text === entry.text &&
          finding.message.includes(entry.file) &&
          finding.message.includes(entry.rule),
      );
      if (matched) assert(!isStale, 'used-allow-entry-is-not-stale');
      else assert(isStale, 'unused-allow-entry-is-stale');
    }

    for (const expected of expectedFindings(snapshot.files)) {
      const isAllowed = allowed(snapshot.allow, expected.file, expected.rule, expected.text);
      const isReported = reported.some(
        (finding) =>
          finding.file === expected.file && finding.rule === expected.rule && finding.text === expected.text,
      );
      expect(isReported, 'fixture-finding-visibility-matches-allowlist').toEqual(!isAllowed);
    }
  },
});
