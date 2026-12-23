import process from 'node:process';
import { URL, fileURLToPath } from 'node:url';

const CONFIG_ID = 'virtual:astro-shell/config';
const STYLES_ID = 'virtual:astro-shell/styles';
const RESOLVED_PREFIX = '\0';

/**
 * @param {import('./integration').AstroShellOptions} options
 * @returns {import('astro').AstroIntegration}
 */
export default function astroShell(options) {
  const { config, styles = [], notFound = true } = options ?? {};
  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    throw new Error('@brainage04/astro-shell: the `config` option is required and must be a SiteConfig object.');
  }
  if (!Array.isArray(styles)) {
    throw new Error('@brainage04/astro-shell: the `styles` option must be an array of stylesheet paths.');
  }
  if (styles.some((entry) => typeof entry !== 'string' || entry === '')) {
    throw new Error('@brainage04/astro-shell: every `styles` entry must be a non-empty stylesheet path.');
  }
  return {
    name: '@brainage04/astro-shell',
    hooks: {
      'astro:config:setup': ({ config: astroConfig, updateConfig, injectRoute }) => {
        const site = process.env.PUBLIC_SITE_URL;
        const base = process.env.PUBLIC_BASE_PATH;
        const resolvedStyles = styles.map((entry) =>
          entry.startsWith('./') || entry.startsWith('../') ? fileURLToPath(new URL(entry, astroConfig.root)) : entry,
        );
        const modules = new Map([
          [CONFIG_ID, `export default ${JSON.stringify(config)};`],
          [STYLES_ID, resolvedStyles.map((entry) => `import ${JSON.stringify(entry)};`).join('\n')],
        ]);

        updateConfig({
          ...(site ? { site } : {}),
          ...(base ? { base } : {}),
          vite: {
            plugins: [
              {
                name: 'astro-shell:virtual-modules',
                resolveId(id) {
                  return modules.has(id) ? `${RESOLVED_PREFIX}${id}` : undefined;
                },
                load(id) {
                  return id.startsWith(RESOLVED_PREFIX) ? modules.get(id.slice(RESOLVED_PREFIX.length)) : undefined;
                },
              },
            ],
          },
        });

        if (notFound) {
          injectRoute({ pattern: '/404', entrypoint: '@brainage04/astro-shell/pages/404.astro' });
        }
      },
    },
  };
}
