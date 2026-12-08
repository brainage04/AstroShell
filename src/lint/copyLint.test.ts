import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lintProject, lintText } from './copyLint.mjs';

const SECOND_LINE = 2;
const rules = (file: string, text: string) => lintText(file, text).map((finding) => finding.rule);

describe('restated captions', () => {
  const post = (title: string, description: string) => `---\ntitle: ${title}\ndescription: ${description}\n---\nBody\n`;

  it.each([
    ['My first blog', 'This is my very first blog!'],
    ['My second blog - an update!', 'An update to my first blog after several months.'],
    ['My third blog - another update!', 'An update to my second blog after several more months.'],
  ])('flags the old description of "%s"', (title, description) => {
    expect(rules('src/content/blog/post.md', post(title, description))).toEqual(['restated-caption']);
  });

  it('passes a description that adds something', () => {
    expect(rules('src/content/blog/post.md', post('My first blog', 'Why I moved this site to Astro.'))).toEqual([]);
  });

  it('flags the 404 paragraph under its own heading and passes the heading alone', () => {
    const old = '<h1>Page not found</h1>\n<p>The requested page could not be found.</p>';
    expect(rules('src/pages/404.astro', old)).toEqual(['restated-caption']);
    expect(rules('src/pages/404.astro', '<h1>Page not found</h1>\n<a href="/">Return home</a>')).toEqual([]);
  });

  it('passes a paragraph that says something the heading does not', () => {
    expect(rules('src/pages/a.astro', '<h2>Batches</h2><p>Rounds up to whole Woolworths packs.</p>')).toEqual([]);
  });
});

describe('eyebrows and numbered labels', () => {
  it('flags an eyebrow class, a // row and the uppercase tracked mono style behind it', () => {
    expect(rules('src/pages/a.astro', '<p class="eyebrow">Projects</p><h2>Projects</h2>')).toEqual(['eyebrow']);
    expect(rules('src/pages/a.astro', '<span>// SYSTEM STATUS</span><h2>Status</h2>')).toEqual(['eyebrow']);
    expect(rules('src/pages/a.astro', '<span>01 - FUNCTION</span><h2>Function</h2>')).toEqual(['eyebrow']);
    const css = '.meta { font: 700 0.7rem var(--font-mono); letter-spacing: 0.08em; text-transform: uppercase; }';
    expect(rules('src/styles/site.css', css)).toEqual(['uppercase-label']);
  });

  it('names the selector, not the comment above it', () => {
    const css =
      '/* contrast note */\n.meta { font: 1rem var(--font-mono); letter-spacing: 0.1em; text-transform: uppercase; }';
    expect(lintText('src/styles/site.css', css).map((f) => [f.text, f.line])).toEqual([['.meta', SECOND_LINE]]);
  });

  it('passes uppercase on a plain label', () => {
    expect(rules('src/styles/site.css', 'th { text-transform: uppercase; }')).toEqual([]);
  });

  it('flags the 01-04 labels inside an ordered list and passes the list without them', () => {
    const old = '<ol><li><strong>01</strong><h3>Message me</h3></li><li><strong>02</strong><h3>Quote</h3></li></ol>';
    expect(rules('src/pages/commissions.astro', old)).toEqual(['numbered-step', 'numbered-step']);
    expect(rules('src/pages/commissions.astro', '<ol><li><h3>Message me</h3></li></ol>')).toEqual([]);
    expect(rules('src/components/TrackCard.astro', '<span class="track-index">01</span>')).toEqual(['numbered-step']);
  });
});

describe('glowing status dots', () => {
  const old = `<p class="availability"><span aria-hidden="true"></span> Open for commissions</p>
<style>
  .availability span {
    width: 0.55rem;
    border-radius: 50%;
    background: var(--accent-primary);
    box-shadow: 0 0 0.8rem color-mix(in srgb, var(--accent-primary) 72%, transparent);
  }
</style>`;

  it('flags a round element with a glow and a pulse animation', () => {
    expect(rules('src/pages/index.astro', old)).toEqual(['glow-dot']);
    expect(rules('src/styles/site.css', '.live { animation: pulse 2s infinite; }')).toEqual(['glow-dot']);
    expect(rules('src/styles/site.css', '@keyframes pulse { to { opacity: 0.4; } }')).toEqual(['glow-dot']);
  });

  it('passes the plain accent text and an ordinary raised card shadow', () => {
    const plain =
      '<p class="availability">Open for commissions</p><style>.availability { color: var(--accent-primary); }</style>';
    expect(rules('src/pages/index.astro', plain)).toEqual([]);
    expect(rules('src/styles/site.css', '.card { border-radius: 4px; box-shadow: 0 0 0 1px red; }')).toEqual([]);
  });
});

describe('credits and source notes', () => {
  it('flags a made-with credit, but not the shell footer or a recipe', () => {
    expect(rules('src/components/Footer.astro', '<p>Built with Astro</p>')).toEqual(['made-with']);
    expect(rules('src/components/Footer.astro', '<p>Powered by Hugo</p>')).toEqual(['made-with']);
    expect(rules('src/components/Footer.astro', '<p>Made with Astro + WebTUI by <a href="/">kashii</a></p>')).toEqual(
      [],
    );
    expect(rules('src/data/recipes.ts', "const note = 'Sweet, made with stevia.';")).toEqual([]);
  });

  it('flags the source-code boilerplate note', () => {
    const old = 'Titles link to the source code on GitHub. Projects without a link are closed source.';
    expect(rules('src/components/ProjectSourceNote.astro', `<p>${old}</p>`)).toEqual(['source-note', 'source-note']);
    expect(rules('src/pages/index.astro', '<h2>Projects</h2>')).toEqual([]);
  });
});

describe('lintProject', () => {
  async function project(files: Record<string, string>) {
    const root = await mkdtemp(join(tmpdir(), 'copy-lint-'));
    for (const [name, text] of Object.entries(files)) {
      await mkdir(join(root, name, '..'), { recursive: true });
      await writeFile(join(root, name), text);
    }
    return root;
  }

  it('reports findings with their file and line, and skips test files', async () => {
    const root = await project({
      'src/pages/a.astro': '<h1>Hi</h1>\n<p class="eyebrow">x</p>',
      'src/pages/a.test.ts': '<p class="eyebrow">x</p>',
    });
    const found = await lintProject(root);
    expect(found.map((f) => [f.file, f.line, f.rule])).toEqual([['src/pages/a.astro', SECOND_LINE, 'eyebrow']]);
  });

  it('drops an allowed finding and reports an entry that matches nothing', async () => {
    const css = '.m { font: 1rem var(--font-mono); letter-spacing: 0.1em; text-transform: uppercase; }';
    const entry = { file: 'src/a.css', rule: 'uppercase-label', text: '.m', reason: 'matches the profile design' };
    const allowed = await project({ 'src/a.css': css, 'copy-lint.allow.json': JSON.stringify([entry]) });
    expect(await lintProject(allowed)).toEqual([]);
    const stale = await project({ 'src/a.css': '.m { color: red; }', 'copy-lint.allow.json': JSON.stringify([entry]) });
    expect((await lintProject(stale)).map((f) => f.rule)).toEqual(['stale-allow']);
  });

  it('rejects an allow entry without a reason', async () => {
    const root = await project({
      'src/a.css': '.m { color: red; }',
      'copy-lint.allow.json': JSON.stringify([{ file: 'src/a.css', rule: 'x', text: '.m' }]),
    });
    await expect(lintProject(root)).rejects.toThrow('"reason"');
  });
});
