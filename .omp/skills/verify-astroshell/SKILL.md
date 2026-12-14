---
name: verify-astroshell
description: Verify AstroShell layout titles, navigation and recovery from a missing page in a local Astro consumer.
---

# AstroShell verification

## Doctor

Run `nomad-heavy --status` and `test -x .omp/skills/verify-astroshell/drive && test ! -e verify-proof` in a fresh disposable checkout. Require an eligible node with Nix and Node 24. Use a separate checkout for each run. Repeat after errors.

## Launch

```bash
root=~/agent-work/"${TASK:?set TASK to the task name}"/verify/AstroShell
mkdir -p "$root"
proof=$(mktemp -d "$root/title-navigation-missing.XXXXXX")
nomad-heavy --mem 2G --checkout "$PWD" --fetch verify-proof -- nix shell nixpkgs#chromium -c .omp/skills/verify-astroshell/drive >"$proof/run.log" 2>&1
```

Look for `Loaded Sample`. The helper installs Playwright Core in scratch and starts sandboxed headless Chromium with a fresh profile.

## Drive

The helper links this checkout as the consumer package, builds two pages and follows **Work**. It requests a missing route and returns home through the generated 404 page. Playwright serves the built files at `http://127.0.0.1/` without opening a port. External page requests are blocked. Read `skill://verify-astroshell/features/README.md` for individual checks.

## Evidence

Require exit zero and `Verified AstroShell` in the log. Check `Home to Work: Work | Sample`, the `missing` URL and the **Return home** link in `missing.aria` and `missing.png`. Compare `navigation.png` with `title.png` for the open phone menu and the resulting **Examples** page.

## Cleanup

The helper closes Chromium and removes the temporary consumer with its build. Move even partial output with `mv verify-proof "$proof/"`. Check `test -s "$proof"/verify-proof/missing.aria` and inspect `missing.png`. Discard the disposable checkout including its `node_modules`.
