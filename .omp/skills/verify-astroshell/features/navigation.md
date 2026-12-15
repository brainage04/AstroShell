# Configured links

The layout exposes the consumer navigation.

## Sub-features

- `navigation-link` opens Work.
- `navigation-content` shows Examples.
- `navigation-drawer` exposes Work in the collapsed header.
- `navigation-pinned` keeps Home in the wide header and Work in the drawer.

## How to get to it (user POV)

Choose **Work** in the wide header. On a narrow screen, choose **Open menu** and then **Work**.

## Driving it with Playwright

Preconditions: Start on the fixture home.

- **Follow.** Click the link named `Work`. Require the heading `Examples` and title `Work | Sample`.
- **Open the drawer.** After returning home from the missing page, use the iPhone 13 viewport. Click **Open menu** and choose **Work** in the dialog. Require the heading `Examples` with the dialog closed.
- **Pin Home.** At 1280 px, check that only Home appears inline and only Work appears in the drawer. At 640 and 320 px and on the 390 px touch screen, expect both links in the drawer. Tab through the header and drawer. Choose Work, reopen the drawer and press Escape. Check focus returns to **Open menu**. Compare `pinned-1280-Home.png` and `pinned-1280-Work.png` for the active mark and the `-drawer` images for the current link.

## Gotchas

The fixture uses the root base path and reduced motion. With the cross-fade enabled, a screenshot can show the previous page after the new heading appears.
