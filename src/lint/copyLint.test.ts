import { readFileSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lintProject, lintText } from './copyLint.mjs';

const SECOND_LINE = 2;
const RULE_PART = 0;
const ONE = 1;
const RECIPE_PAGE_NOTES = 4;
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
    const old =
      '<ol>\n<li><strong>01</strong><h3>Message me</h3></li>\n<li><strong>02</strong><h3>Quote</h3></li>\n</ol>';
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
    expect(
      rules('src/components/SiteFooter.astro', '<p>Made with Astro + WebTUI by <a href="/">kashii</a></p>'),
    ).toEqual([]);
    expect(rules('src/components/Footer.astro', '<p>Made with Astro + WebTUI</p>')).toEqual(['made-with']);
    expect(rules('src/components/SiteFooter.astro', '<p>Made with Astro + WebTUI + Tailwind</p>')).toEqual([
      'made-with',
    ]);
    expect(rules('src/data/recipes.ts', "const note = 'Sweet, made with stevia.';")).toEqual([]);
  });

  it('flags the source-code boilerplate note', () => {
    const old = 'Titles link to the source code on GitHub. Projects without a link are closed source.';
    expect(rules('src/components/ProjectSourceNote.astro', `<p>${old}</p>`)).toEqual(['source-note']);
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

describe('real pre-fix files from the sites', () => {
  const fixture = (path: string) => readFileSync(join(import.meta.dirname, '../../test-fixtures', path), 'utf8');
  const found = (name: string, path: string) => lintText(name, fixture(path)).map((f) => `${f.rule}:${f.line}`);
  const ruleSet = (name: string, path: string) => [
    ...new Set(found(name, path).map((entry) => entry.split(':')[RULE_PART])),
  ];

  it.each([
    [
      'BakingCookingRecipes batch hint and stat notes',
      'src/components/RecipePage.astro',
      'baking/RecipePage.before.astro.txt',
      ['restated-caption'],
    ],
    [
      'BakingCookingRecipes repeated Open calculator',
      'src/pages/index.astro',
      'baking/index.before.astro.txt',
      ['repeated-label'],
    ],
    [
      'GifStudio Using default lines in markup',
      'src/components/GifStudioApp.astro',
      'gifstudio/GifStudioApp.before.astro.txt',
      ['state-narration'],
    ],
    [
      'GifStudio Using default lines in the script',
      'src/scripts/gifStudio.ts',
      'gifstudio/gifStudio.before.ts.txt',
      ['state-narration'],
    ],
    [
      'GifStudio No file selected',
      'src/scripts/gifStudio.ts',
      'gifstudio/gifStudio.noFile.before.ts.txt',
      ['state-narration'],
    ],
    [
      'brainage04 blog card meta row',
      'src/components/BlogCard.astro',
      'brainage04/BlogCard.astro.before.txt',
      ['eyebrow'],
    ],
    [
      'brainage04 post meta row',
      'src/layouts/BlogPostLayout.astro',
      'brainage04/BlogPostLayout.astro.before.txt',
      ['eyebrow'],
    ],
    [
      'brainage04 project source note',
      'src/components/ProjectSourceNote.astro',
      'brainage04/ProjectSourceNote.astro.before.txt',
      ['source-note'],
    ],
    [
      'brainage04 first blog description',
      'src/content/blog/my-first-blog.md',
      'brainage04/my-first-blog.before.md.txt',
      ['restated-caption'],
    ],
    [
      'brainage04 second blog description',
      'src/content/blog/my-second-blog.md',
      'brainage04/my-second-blog.before.md.txt',
      ['restated-caption'],
    ],
    [
      'brainage04 third blog description',
      'src/content/blog/my-third-blog.md',
      'brainage04/my-third-blog.before.md.txt',
      ['restated-caption'],
    ],
    ['kashiilol availability dot', 'src/pages/index.astro', 'kashiilol/pages_index.astro.before.txt', ['glow-dot']],
    [
      'kashiilol commission steps and repeated button',
      'src/pages/commissions/index.astro',
      'kashiilol/pages_commissions_index.astro.before.txt',
      ['numbered-step'],
    ],
    [
      'kashiilol track index',
      'src/components/TrackCard.astro',
      'kashiilol/components_TrackCard.astro.before.txt',
      ['numbered-step'],
    ],
  ] as const)('flags %s', (_title, name, path, rules) => {
    expect(ruleSet(name, path)).toEqual(rules);
  });

  it.each([
    ['src/components/RecipePage.astro', 'baking/RecipePage.after.astro.txt'],
    ['src/pages/index.astro', 'baking/index.after.astro.txt'],
    ['src/components/GifStudioApp.astro', 'gifstudio/GifStudioApp.after.astro.txt'],
    ['src/scripts/gifStudio.ts', 'gifstudio/gifStudio.after.ts.txt'],
    ['src/components/BlogCard.astro', 'brainage04/BlogCard.after.astro.txt'],
    ['src/layouts/BlogPostLayout.astro', 'brainage04/BlogPostLayout.after.astro.txt'],
    ['src/content/blog/my-first-blog.md', 'brainage04/my-first-blog.after.md.txt'],
    ['src/content/blog/my-second-blog.md', 'brainage04/my-second-blog.after.md.txt'],
    ['src/content/blog/my-third-blog.md', 'brainage04/my-third-blog.after.md.txt'],
    ['src/pages/index.astro', 'kashiilol/pages_index.astro.after.txt'],
    ['src/pages/commissions/index.astro', 'kashiilol/pages_commissions_index.astro.after.txt'],
  ])('passes the fixed %s (%s)', (name, path) => {
    expect(found(name, path)).toEqual([]);
  });

  it('keeps the Woolworths pack note, which states a consequence', () => {
    const rounded = '<StatCard label="Basket estimate" note="Rounds up to whole Woolworths packs." />';
    expect(rules('src/pages/a.astro', rounded)).toEqual([]);
  });

  it('allows the real shell footer and flags a linked credit', () => {
    const footer = readFileSync(join(import.meta.dirname, '../components/SiteFooter.astro'), 'utf8');
    expect(rules('src/components/SiteFooter.astro', footer)).toEqual([]);
    expect(rules('src/components/Footer.astro', '<p>Built with <a href="https://astro.build">Astro</a></p>')).toEqual([
      'made-with',
    ]);
    expect(rules('src/components/Footer.astro', '<p>Made with <a href="x">Hugo</a> by me</p>')).toEqual(['made-with']);
  });
});

describe('css values', () => {
  const mono = 'font: 1rem var(--font-mono); text-transform: uppercase;';
  it('reads the letter-spacing value, not its position', () => {
    expect(rules('s.css', `.a { ${mono} letter-spacing: 0; }`)).toEqual([]);
    expect(rules('s.css', `.a { ${mono} letter-spacing: normal; }`)).toEqual([]);
    expect(rules('s.css', `.a{${mono}letter-spacing:0.08em}`)).toEqual(['uppercase-label']);
    expect(rules('s.css', `.a { ${mono} letter-spacing:  0.08em; }`)).toEqual(['uppercase-label']);
  });

  it('leaves uppercase labels for a value alone', () => {
    expect(rules('s.css', `dt { ${mono} letter-spacing: 0.08em; }`)).toEqual([]);
  });
});

describe('captions beyond a bare paragraph under a heading', () => {
  it('reads a paragraph with an expression and a hint under a label', () => {
    expect(rules('a.astro', '<h2>Batches</h2><p>{count} batches</p>')).toEqual(['restated-caption']);
    expect(
      rules(
        'a.astro',
        '<label for="b"><span>Batches</span><input id="b" /></label>\n<small>Enter any unsigned decimal batch count.</small>',
      ),
    ).toEqual(['restated-caption']);
    expect(rules('a.astro', '<h2>Batches</h2><p>{note}</p>')).toEqual([]);
  });
});

describe('round 3', () => {
  it('ignores screen-reader text and repeated buttons in separate forms', () => {
    const links =
      '<a href="a">One<span class="sr-only"> (opens in new tab)</span></a>\n<a href="b">Two<span class="sr-only"> (opens in new tab)</span></a>';
    expect(rules('src/pages/a.astro', links)).toEqual([]);
    const labelled = '<a aria-label="Open the menu">Open project</a>\n<a aria-label="Open the menu">Open project</a>';
    expect(rules('src/pages/a.astro', labelled)).toEqual(['repeated-label']);
    const forms = '<form><button>Save changes</button></form>\n<form><button>Save changes</button></form>';
    expect(rules('src/pages/a.astro', forms)).toEqual([]);
    const cards = '<a><span>Open calculator</span></a>\n<a><span>Open calculator</span></a>';
    expect(rules('src/pages/a.astro', cards)).toEqual(['repeated-label']);
  });

  it('lets a caption add a unit or a reason, and flags one that adds nothing', () => {
    expect(rules('src/pages/a.astro', '<h2>Cost</h2><p>Per batch</p>')).toEqual([]);
    expect(rules('src/pages/a.astro', '<StatCard label="Cost" note="Per batch" />')).toEqual([]);
    expect(rules('src/pages/a.astro', '<h2>Recipe</h2><p>Using the selected recipe</p>')).toEqual([]);
    expect(rules('src/pages/a.astro', '<h2>Cost</h2><p>The cost</p>')).toEqual(['restated-caption']);
  });

  it('flags an input instruction under its label', () => {
    const field = '<label>Batches <input /></label>\n<small>Enter any unsigned decimal batch count.</small>';
    expect(rules('src/pages/a.astro', field)).toEqual(['restated-caption']);
    const range = '<label>Batches <input /></label>\n<small>Enter a value between 1 and 10.</small>';
    expect(rules('src/pages/a.astro', range)).toEqual([]);
    const reason = '<label>Email <input /></label>\n<small>Enter your work email, not a personal one.</small>';
    expect(rules('src/pages/a.astro', reason)).toEqual([]);
  });

  it('reads state narration only in copy, not in code comments or markdown', () => {
    expect(rules('src/scripts/a.ts', '// using default options when none is given\nconst x = 1;')).toEqual([]);
    expect(rules('src/content/blog/a.md', 'I wrote this using default settings.')).toEqual([]);
    expect(rules('src/scripts/a.ts', "setText('Using default overlay image.');")).toEqual(['state-narration']);
  });

  it('sees a glow in any shadow of the list', () => {
    const css = '.dot { border-radius: 50%; box-shadow: 0 1px 2px black, 0 0 8px red; }';
    expect(rules('src/styles/site.css', css)).toEqual(['glow-dot']);
  });
});

describe('the Baking batch hint PR 32 removed', () => {
  it('flags the hint text itself', () => {
    const text = readFileSync(
      join(import.meta.dirname, '../../test-fixtures/baking/RecipePage.before.astro.txt'),
      'utf8',
    );
    const hint = lintText('src/components/RecipePage.astro', text).filter((f) => f.rule === 'restated-caption');
    expect(hint.map((f) => f.text)).toEqual(['Enter any unsigned decimal batch count.']);
  });
});

describe('the Baking stat notes PR 34 removed, one by one', () => {
  const read = (path: string) => readFileSync(join(import.meta.dirname, '../../test-fixtures', path), 'utf8');
  const recipe = lintText('src/components/RecipePage.astro', read('baking/RecipePage.beforeNotes.astro.txt'));
  const shopping = lintText('src/pages/shopping-list.astro', read('baking/shopping-list.beforeNotes.astro.txt'));

  it.each([
    ['servings per batch', recipe, '${recipe.servingsPerBatch} ${recipe.servingPlural} per batch.'],
    ['calories per serving', recipe, 'Calories per batch ÷ ${recipe.servingsPerBatch} ${recipe.servingPlural}.'],
    [
      'macros per serving',
      recipe,
      'Per ${recipe.servingSingular}, using ${recipe.servingsPerBatch} ${recipe.servingPlural} per batch.',
    ],
    ['used cost on the recipe page', recipe, 'Proportional cost for the selected batch count.'],
    ['used cost on the shopping list', shopping, 'Proportional cost across the selected recipes.'],
  ])('flags the %s note', (_title, found, note) => {
    expect(found.filter((f) => f.rule === 'computation-note').map((f) => f.text)).toContain(note);
  });

  it('flags nothing else on those stat cards, and keeps the Woolworths pack notes', () => {
    expect(recipe.filter((f) => f.rule === 'computation-note')).toHaveLength(RECIPE_PAGE_NOTES);
    expect(shopping.filter((f) => f.rule === 'computation-note')).toHaveLength(ONE);
    expect(recipe.map((f) => f.text).join()).not.toContain('Woolworths');
  });

  it('passes the fixed shopping list, and a unit under a label', () => {
    expect(lintText('src/pages/shopping-list.astro', read('baking/shopping-list.afterNotes.astro.txt'))).toEqual([]);
    expect(rules('src/pages/a.astro', '<StatCard label="Cost" note="Per batch" />')).toEqual([]);
  });

  it('reads credits and source notes in component markup only, not in prose or code comments', () => {
    expect(rules('src/content/blog/a.md', 'This site is built with Astro.\n')).toEqual([]);
    expect(rules('src/content/blog/a.mdx', 'Titles link to the source code on GitHub.')).toEqual([]);
    expect(rules('src/scripts/a.ts', '// built with Astro, source code on GitHub\nconst x = 1;')).toEqual([]);
    expect(rules('src/pages/a.astro', '<p>This site is built with Astro</p>')).toEqual(['made-with']);
  });

  it('reads computation notes only on stat tiles', () => {
    const card = (props: string) => rules('src/pages/a.astro', `<Card ${props} />`);
    expect(card('title="Recipes" note="Showing results for the selected category."')).toEqual([]);
    expect(card('title="Rate" hint="Total divided by 4 weeks."')).toEqual([]);
    expect(
      rules('src/pages/a.astro', '<StatCard label="Cost" note="Using Woolworths prices per pack, observed 1 July." />'),
    ).toEqual([]);
    expect(rules('src/pages/a.astro', '<StatCard label="Rate" note="Total divided by 4 weeks." />')).toEqual([
      'computation-note',
    ]);
    expect(rules('src/pages/a.astro', '<Tile label="Rate" value="4" note="Total divided by 4 weeks." />')).toEqual([
      'computation-note',
    ]);
  });

  it('allows the footer credit only in SiteFooter.astro with an owner after by', () => {
    const credit = (owner: string) => `<p>Made with Astro + WebTUI by${owner}</p>`;
    expect(rules('src/components/NotSiteFooter.astro', credit(' kashii'))).toEqual(['made-with']);
    expect(rules('src/components/SiteFooter.astro', credit(''))).toEqual(['made-with']);
    expect(rules('src/components/SiteFooter.astro', credit(' kashii'))).toEqual([]);
  });

  it('allows the shell footer credit only with its by-owner part', () => {
    expect(rules('src/components/SiteFooter.astro', '<p>Made with Astro + WebTUI</p>')).toEqual(['made-with']);
    const real = readFileSync(join(import.meta.dirname, '../components/SiteFooter.astro'), 'utf8');
    expect(rules('src/components/SiteFooter.astro', real)).toEqual([]);
  });
});
