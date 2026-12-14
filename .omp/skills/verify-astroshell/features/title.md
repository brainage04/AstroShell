# Page titles

The layout uses the site title on the home page and adds a page name elsewhere.

## Sub-features

- `title-home` uses Sample.
- `title-work` includes Work.

## How to get to it (user POV)

Open the fixture home and follow **Work**.

## Driving it with Playwright

Preconditions: Use the helper’s Sample site.

- **Compare.** Read the tab titles on `/` and `/work/`. Require `Sample` and `Work | Sample`.

## Gotchas

The fixture deliberately omits a home page title prop.
