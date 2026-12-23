import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { SiteConfig } from './config';
import astroShell from './integration.mjs';

const config: SiteConfig = {
  siteName: 'Site',
  navItems: [],
  sourceHref: 'https://github.com/example/site',
  description: 'A site',
  ownerHref: '/',
  ownerName: 'Owner',
};

const siteDirectory = resolve('site');

interface SetupContext {
  config: { root: URL };
  updateConfig: (patch: Record<string, unknown>) => void;
  injectRoute: (route: Record<string, string>) => void;
}

type SetupHook = (context: SetupContext) => void;

interface VirtualPlugin {
  resolveId: (id: string) => string | undefined;
  load: (id: string) => string | undefined;
}

function runSetup(...options: Parameters<typeof astroShell>) {
  const patches: Record<string, unknown>[] = [];
  const routes: Record<string, string>[] = [];
  const integration = astroShell(...options);
  const hook = integration.hooks?.['astro:config:setup'] as unknown as SetupHook;
  hook({
    config: { root: pathToFileURL(`${siteDirectory}/`) },
    updateConfig: (patch) => patches.push(patch),
    injectRoute: (route) => routes.push(route),
  });
  const [patch] = patches;
  return { patch: patch!, routes };
}

function virtualPlugin(patch: Record<string, unknown>): VirtualPlugin {
  const vite = patch['vite'] as { plugins: VirtualPlugin[] };
  const [plugin] = vite.plugins;
  return plugin!;
}

const ENV_KEYS = ['PUBLIC_BASE_PATH', 'PUBLIC_SITE_URL'];
const savedEnv = new Map(ENV_KEYS.map((key) => [key, process.env[key]]));

beforeEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = savedEnv.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe('astroShell config setup', () => {
  it('leaves the site base alone when PUBLIC_BASE_PATH is not set', () => {
    const { patch } = runSetup({ config });
    expect('base' in patch).toBe(false);
    expect('site' in patch).toBe(false);
  });

  it('treats an empty PUBLIC_BASE_PATH as unset', () => {
    process.env.PUBLIC_BASE_PATH = '';
    const { patch } = runSetup({ config });
    expect('base' in patch).toBe(false);
  });

  it('applies PUBLIC_BASE_PATH and PUBLIC_SITE_URL when set', () => {
    process.env.PUBLIC_BASE_PATH = '/portfolio/';
    process.env.PUBLIC_SITE_URL = 'https://example.com';
    const { patch } = runSetup({ config });
    expect(patch['base']).toBe('/portfolio/');
    expect(patch['site']).toBe('https://example.com');
  });

  it('injects the 404 route by default and not when disabled', () => {
    expect(runSetup({ config }).routes).toEqual([
      { pattern: '/404', entrypoint: '@brainage04/astro-shell/pages/404.astro' },
    ]);
    expect(runSetup({ config, notFound: false }).routes).toEqual([]);
  });

  it('exposes the config and resolves relative styles against the project root', () => {
    const { patch } = runSetup({ config, styles: ['./custom.css', 'pkg.css'] });
    const plugin = virtualPlugin(patch);
    expect(plugin.resolveId('virtual:astro-shell/config')?.startsWith('\0')).toBe(true);
    expect(plugin.load('\0virtual:astro-shell/config')).toContain('"siteName":"Site"');
    const customCss = JSON.stringify(resolve(siteDirectory, 'custom.css'));
    expect(plugin.load('\0virtual:astro-shell/styles')).toBe(`import ${customCss};\nimport "pkg.css";`);
    expect(plugin.resolveId('unrelated')).toBeUndefined();
  });

  it('rejects a missing or malformed config instead of emitting an undefined module', () => {
    expect(() => astroShell({} as never)).toThrow(/config/);
    expect(() => astroShell({ config: null } as never)).toThrow(/config/);
    expect(() => astroShell({ config, styles: 'x.css' } as never)).toThrow(/styles/);
    expect(() => astroShell({ config, styles: [''] } as never)).toThrow(/styles/);
    expect(() => astroShell({ config, styles: ['./ok.css', null] } as never)).toThrow(/styles/);
  });
});
