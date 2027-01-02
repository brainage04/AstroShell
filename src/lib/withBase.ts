const ABSOLUTE_OR_SAME_PAGE_URL = /^(?:[a-z][a-z\d+.-]*:|\/\/|[?#])/i;

export function withBase(href: string, base = import.meta.env.BASE_URL): string {
  if (!href || ABSOLUTE_OR_SAME_PAGE_URL.test(href)) return href;

  const normalizedBase = base.replace(/\/+$/, '');
  const normalizedHref = href.startsWith('/') ? href : `/${href}`;
  return `${normalizedBase}${normalizedHref}` || '/';
}
