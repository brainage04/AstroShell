# 404 recovery

The injected missing page links back to the home page.

## Sub-features

- `missing-heading` identifies the error.
- `missing-return` restores Welcome.

## How to get to it (user POV)

Request `/missing/` and choose **Return home**.

## Driving it with Playwright

Preconditions: Use the generated `dist/404.html`.

- **Recover.** Require the heading `Page not found` and click **Return home**. Check the heading `Welcome`.

## Gotchas

The local route supplies HTTP 404. The check covers the generated page, not host configuration.
