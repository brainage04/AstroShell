import { describe, expect, it } from 'vitest';
import { withBase } from './withBase';

describe('withBase', () => {
  it.each([
    { href: 'about', base: '/', expected: '/about' },
    { href: '/about', base: '/portfolio/', expected: '/portfolio/about' },
    { href: 'assets/logo.svg', base: '/portfolio', expected: '/portfolio/assets/logo.svg' },
    { href: '/', base: '/portfolio/', expected: '/portfolio/' },
    { href: '', base: '/portfolio/', expected: '' },
    { href: '/about', base: '/portfolio//', expected: '/portfolio/about' },
    { href: '/about', base: '//', expected: '/about' },
  ])('resolves "$href" against "$base"', ({ href, base, expected }) => {
    expect(withBase(href, base)).toBe(expected);
  });

  it('keeps a query-only link on the current nested page instead of the project root', () => {
    const current = new URL('https://example.com/sub/catalogue/?page=1');
    const next = new URL(withBase('?page=2#results', '/sub/'), current);
    expect(next.href).toBe('https://example.com/sub/catalogue/?page=2#results');
    expect(withBase('search?q=astro#results', '/sub/')).toBe('/sub/search?q=astro#results');
  });

  it.each(['https://example.com/docs', 'mailto:hello@example.com', '//cdn.example.com/app.js', '#content'])(
    'leaves non-local hrefs unchanged: %s',
    (href) => {
      expect(withBase(href, '/portfolio/')).toBe(href);
    },
  );
});
