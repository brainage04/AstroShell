import { readFileSync } from 'node:fs';
import { mkdtemp, mkdir, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lintProject, lintText } from './copyLint.mjs';

const SECOND_LINE = 2;
const MARKUP_LINE = 7;
const ONE = 1;
const RECIPE_PAGE_NOTES = 4;
// The old pattern took about 4 s on 28 variables and doubles with each one more.
const MANY_VARIABLES = 28;
const LINEAR_TIME_MS = 1000;
const DOT_CSS = `  .availability span {
    width: 0.55rem;
    border-radius: 50%;
    background: var(--accent-primary);
    box-shadow: 0 0 0.8rem color-mix(in srgb, var(--accent-primary) 72%, transparent);
  }
`;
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
  const old = `<p class="availability"><span aria-hidden="true"></span> Open for commissions</p>\n<style>\n${DOT_CSS}</style>`;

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

  it.each([
    ['a non-array allow file', '{}'],
    ['a null entry', '[null]'],
    ['a blank reason', JSON.stringify([{ file: 'src/a.css', rule: 'x', text: '.m', reason: ' ' }])],
    ['invalid JSON', '{'],
  ])('rejects %s with the allow file named', async (_label, allow) => {
    const root = await project({ 'src/a.css': '.m { color: red; }', 'copy-lint.allow.json': allow });
    await expect(lintProject(root)).rejects.toThrow('copy-lint.allow.json');
  });

  it('uses duplicate allow entries one finding each, so neither is stale', async () => {
    const css = '.m { font: 1rem var(--font-mono); letter-spacing: 0.1em; text-transform: uppercase; }';
    const entry = { file: 'src/a.css', rule: 'uppercase-label', text: '.m', reason: 'matches the profile design' };
    const root = await project({
      'src/a.css': `${css}\n${css}`,
      'copy-lint.allow.json': JSON.stringify([entry, entry]),
    });
    expect(await lintProject(root)).toEqual([]);
  });

  it('skips spec files as well as test files', async () => {
    const root = await project({
      'src/a.spec.ts': "setText('Using default base');",
      'src/a.test.ts': "setText('Using default base');",
    });
    expect(await lintProject(root)).toEqual([]);
  });

  it('scans a file whose extension is uppercase', async () => {
    const root = await project({ 'src/pages/a.ASTRO': '<p class="eyebrow">x</p>' });
    expect((await lintProject(root)).map((f) => [f.file, f.rule])).toEqual([['src/pages/a.ASTRO', 'eyebrow']]);
  });

  it('scans files reached through a symlinked directory and survives a symlink cycle', async () => {
    const root = await project({
      'shared/bad.ts': "setText('Using default base');",
      'src/pages/ok.astro': '<h1>Hi</h1>',
    });
    await symlink(join(root, 'shared'), join(root, 'src/shared-link'), 'dir');
    await symlink(join(root, 'src'), join(root, 'src/self'), 'dir');
    const found = await lintProject(root);
    expect(found.map((f) => [f.file, f.rule])).toEqual([['src/shared-link/bad.ts', 'state-narration']]);
  });
});

describe('pre-fix copy from the sites, and its fix', () => {
  const card = (title: string) => `<a class="recipe-card"><h3>${title}</h3><span>Open calculator</span></a>`;
  const batchHint = {
    title: 'BakingCookingRecipes batch hint',
    file: 'src/components/RecipePage.astro',
    before:
      '<label for="b"><span>Batches</span><input id="b" /></label>\n<small id="h">Enter any unsigned decimal batch count.</small>',
    after: '<label for="b"><span>Batches</span><input id="b" /></label>',
    rules: ['restated-caption'],
  };
  const cases = [
    batchHint,
    {
      title: 'BakingCookingRecipes repeated Open calculator',
      file: 'src/pages/index.astro',
      before: `${card('Bakes')}\n${card('Meals')}`,
      after: '<a class="recipe-card"><h3>Bakes</h3></a>\n<a class="recipe-card"><h3>Meals</h3></a>',
      rules: ['repeated-label'],
    },
    {
      title: 'GifStudio Using default lines in markup',
      file: 'src/components/GifStudioApp.astro',
      before:
        '<p id="base" aria-live="polite">Using default base GIF.</p>\n<p id="over" aria-live="polite">Using default overlay image.</p>',
      after: '<p id="base" aria-live="polite"></p>\n<p id="over" aria-live="polite"></p>',
      rules: ['state-narration'],
    },
    {
      title: 'GifStudio Using default lines in the script',
      file: 'src/scripts/gifStudio.ts',
      before:
        "setSelectedFileText(baseSelectedFile, 'Using default base GIF.');\nsetOverlayFile(file, 'Using default overlay image.');",
      after: "setSelectedFileText(baseSelectedFile, '');\nsetOverlayFile(file, '');",
      rules: ['state-narration'],
    },
    {
      title: 'GifStudio No file selected',
      file: 'src/scripts/gifStudio.ts',
      before: "setSelectedFileText(selectedFile, 'No file selected.');",
      after: "setSelectedFileText(selectedFile, '');",
      rules: ['state-narration'],
    },
    {
      title: 'brainage04 blog card meta row',
      file: 'src/components/BlogCard.astro',
      before: '<div class="meta-row post-meta">\n  <span>{post.data.topic}</span>\n  <span>{date}</span>\n</div>',
      after: '<p class="post-meta">{date} &middot; {readingMinutes(post.body)} min read</p>',
      rules: ['eyebrow'],
    },
    {
      title: 'brainage04 post meta row',
      file: 'src/layouts/BlogPostLayout.astro',
      before:
        '<div class="meta-row post-meta">\n  <span>{topic}</span>\n  <span>{date}</span>\n</div>\n<h1>{title}</h1>',
      after: '<h1>{title}</h1>\n<p class="post-meta">{date} &middot; {readingMinutes} min read</p>',
      rules: ['eyebrow'],
    },
    {
      title: 'brainage04 project source note',
      file: 'src/components/ProjectSourceNote.astro',
      before: '<p>Titles link to the source code on GitHub. Projects without a link are closed source.</p>',
      after: '<p>Projects</p>',
      rules: ['source-note'],
    },
    ...[
      ['first', 'My first blog', 'This is my very first blog!'],
      ['second', 'My second blog - an update!', 'An update to my first blog after several months.'],
      ['third', 'My third blog - another update!', 'An update to my second blog after several more months.'],
    ].map(([n, title, description]) => ({
      title: `brainage04 ${n} blog description`,
      file: `src/content/blog/my-${n}-blog.md`,
      before: `---\ntitle: '${title}'\ndescription: '${description}'\ntopic: 'Project update'\n---\n`,
      after: `---\ntitle: '${title}'\n---\n`,
      rules: ['restated-caption'],
    })),
    {
      title: 'kashiilol availability dot',
      file: 'src/pages/index.astro',
      before: `<p class="availability"><span aria-hidden="true"></span> Open for commissions</p>\n<style>\n${DOT_CSS}</style>`,
      after:
        '<p class="availability">Open for commissions</p>\n<style>\n.availability { color: var(--accent-primary); }\n</style>',
      rules: ['glow-dot'],
    },
    {
      title: 'kashiilol commission steps',
      file: 'src/pages/commissions/index.astro',
      before:
        '<ol>\n<li><strong>01</strong><div><h3>Send</h3></div></li>\n<li><strong>04</strong><div><h3>Finish</h3></div></li>\n</ol>',
      after: '<ol>\n<li><div><h3>Send</h3></div></li>\n<li><div><h3>Finish</h3></div></li>\n</ol>',
      rules: ['numbered-step'],
    },
    {
      title: 'kashiilol track index',
      file: 'src/components/TrackCard.astro',
      before: '<span class="track-index" aria-hidden="true">\n  {String(index + 1).padStart(2, "0")}\n</span>',
      after: undefined,
      rules: ['numbered-step'],
    },
  ];

  const ruleSet = (file: string, text: string) => [...new Set(rules(file, text))];

  it.each(cases)('flags $title', ({ file, before, rules }) => {
    expect(ruleSet(file, before)).toEqual(rules);
  });

  it.each(cases.filter((c) => c.after !== undefined))('passes the fixed $title', ({ file, after }) => {
    expect(rules(file, after!)).toEqual([]);
  });

  it('flags the batch hint text itself', () => {
    const hint = lintText(batchHint.file, batchHint.before).filter((f) => f.rule === 'restated-caption');
    expect(hint.map((f) => f.text)).toEqual(['Enter any unsigned decimal batch count.']);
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

describe('the Baking stat notes PR 34 removed, one by one', () => {
  const card = (label: string, note?: string) =>
    `<StatCard label="${label}" valueId="v"${note === undefined ? '' : ` note=${note}`} />`;
  const kept = [
    card('{massLabel}', '{recipe.massDescription}'),
    card('Calories / batch', '{recipe.unavailableNutritionNote}'),
    card('Macros / batch', '{`Protein / carbs / fat. ${recipe.unavailableNutritionNote}`}'),
    card('Basket estimate', '"Rounds up to whole Woolworths packs."'),
  ];
  const removed = [
    card('Servings', '{`${recipe.servingsPerBatch} ${recipe.servingPlural} per batch.`}'),
    card('Calories', '{`Calories per batch ÷ ${recipe.servingsPerBatch} ${recipe.servingPlural}.`}'),
    card(
      'Macros',
      '{`Per ${recipe.servingSingular}, using ${recipe.servingsPerBatch} ${recipe.servingPlural} per batch.`}',
    ),
    card('Used ingredient cost', '"Proportional cost for the selected batch count."'),
  ];
  const recipePage = [...kept, ...removed].join('\n');
  const fixedRecipePage = [...kept, ...removed.map((c) => c.replace(/ note=.*? \/>$/, ' />'))].join('\n');
  const shoppingList = `<StatCard label="Used ingredient cost" valueId="used" note="Proportional cost across the selected recipes." />
<StatCard label="Basket estimate" valueId="basket" note="Rounds combined quantities up to whole Woolworths packs." />`;
  const recipe = lintText('src/components/RecipePage.astro', recipePage);
  const shopping = lintText('src/pages/shopping-list.astro', shoppingList);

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

  it.each([
    ['a per inside a later variable', '{`using ${count} ${per} batch`}'],
    ['a per after a dotted variable', '{`using ${count} ${recipe.unit} per batch`}'],
  ])('flags a using note with %s, as before', (_title, note) => {
    expect(rules('src/pages/a.astro', card('Cost', note))).toEqual(['computation-note']);
  });

  it('does not flag a using note whose per comes after a full stop', () => {
    expect(rules('src/pages/a.astro', card('Cost', '{`using ${count}. Then per batch`}'))).toEqual([]);
  });

  it('reads a note with many template variables and no "per" in linear time', () => {
    const note = `{\`using \${a}${'${a}'.repeat(MANY_VARIABLES)}.\`}`;
    const started = performance.now();
    expect(rules('src/pages/a.astro', card('Cost', note))).toEqual([]);
    expect(performance.now() - started).toBeLessThan(LINEAR_TIME_MS);
  });

  it('passes the cleaned recipe page with the kept notes, whatever the rule', () => {
    expect(rules('src/components/RecipePage.astro', fixedRecipePage)).toEqual([]);
  });

  it('flags nothing else on those stat cards, and keeps the Woolworths pack notes', () => {
    expect(recipe.filter((f) => f.rule === 'computation-note')).toHaveLength(RECIPE_PAGE_NOTES);
    expect(shopping.filter((f) => f.rule === 'computation-note')).toHaveLength(ONE);
    expect(recipe.map((f) => f.text).join()).not.toContain('Woolworths');
  });

  it('passes the fixed shopping list', () => {
    const fixed =
      '<StatCard label="Used ingredient cost" valueId="used" />\n<StatCard label="Basket estimate" valueId="basket" note="Rounds combined quantities up to whole Woolworths packs." />';
    expect(rules('src/pages/shopping-list.astro', fixed)).toEqual([]);
  });

  it('reads credits and source notes in component markup only, not in prose or code comments', () => {
    expect(rules('src/content/blog/a.md', 'This site is built with Astro.\n')).toEqual([]);
    expect(rules('src/content/blog/a.mdx', 'Titles link to the source code on GitHub.')).toEqual([]);
    expect(rules('src/scripts/a.ts', '// built with Astro, source code on GitHub\nconst x = 1;')).toEqual([]);
    expect(rules('src/pages/a.astro', '<p>This site is built with Astro</p>')).toEqual(['made-with']);
  });

  it('flags a component note that restates its label', () => {
    expect(rules('src/pages/a.astro', '<StatCard label="Cost" note="The cost" />')).toEqual(['restated-caption']);
  });

  it('numbers lines after frontmatter and ignores script and frontmatter text', () => {
    const trigger = "'<span>// STATUS</span>'";
    const page = `---\nconst html = ${trigger};\n---\n<script>\nel.innerHTML = ${trigger};\n</script>\n<p class="eyebrow">x</p>`;
    expect(lintText('src/pages/a.astro', page).map((f) => [f.rule, f.line])).toEqual([['eyebrow', MARKUP_LINE]]);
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
});

describe('audit regressions', () => {
  it('reads a file whatever the case of its extension', () => {
    expect(rules('src/pages/a.ASTRO', '<p class="eyebrow">x</p>')).toEqual(['eyebrow']);
    const post = '---\ntitle: My first blog\ndescription: This is my very first blog!\n---\nBody\n';
    expect(rules('src/content/blog/post.MD', post)).toEqual(['restated-caption']);
  });

  it('allows the footer credit when the path uses Windows separators', () => {
    expect(rules('src\\components\\SiteFooter.astro', '<p>Made with Astro + WebTUI by kashii</p>')).toEqual([]);
  });

  it('does not read hyphenated attributes as props or classes', () => {
    expect(rules('a.astro', '<Card label="Cost" data-note="The cost" />')).toEqual([]);
    expect(rules('a.astro', '<Card aria-label="Cost" note="The cost" />')).toEqual([]);
    expect(rules('a.astro', '<p data-class="eyebrow">x</p>')).toEqual([]);
    expect(rules('a.astro', '<Card label="Rate" data-value="4" note="Total divided by 4 weeks." />')).toEqual([]);
  });

  it('ignores a // comment that starts right after punctuation', () => {
    expect(rules('src/scripts/a.ts', "const x = 1;// using default base\nconst y = 'Using default base';")).toEqual([
      'state-narration',
    ]);
  });

  it('reads uppercase and letter-spacing values carrying !important', () => {
    const mono = 'font: 1rem var(--font-mono);';
    expect(rules('s.css', `.a { ${mono} letter-spacing: 0.08em; text-transform: uppercase !important; }`)).toEqual([
      'uppercase-label',
    ]);
    expect(rules('s.css', `.a { ${mono} letter-spacing: 0 !important; text-transform: uppercase; }`)).toEqual([]);
    expect(rules('s.css', `.a { ${mono} letter-spacing: 0.08em; text-transform: UPPERCASE; }`)).toEqual([
      'uppercase-label',
    ]);
    expect(rules('s.css', `.a { ${mono} letter-spacing: NORMAL; text-transform: uppercase; }`)).toEqual([]);
  });
});
