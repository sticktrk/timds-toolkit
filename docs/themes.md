# Website themes

A brand kit can offer three website downloads made from its own data: a
**Shopify** theme (Online Store 2.0) and a **WordPress** block theme (full
site editing), each uploaded as a theme, and a **Squarespace** style kit,
which the owner applies by hand because Squarespace 7.1 has no theme upload.
They are generated, not authored: the colors, type scale, radii, spacing,
logo, photos and words come from the kit's slots, so each download matches
the brand without a designer rebuilding it by hand.

The generator is `@dtconcepts/timds/themes`. It is pure and deterministic
(Node built-ins only, no network, no clock): equal input gives byte-identical
zip files.

## Inputs

`themeBrand({tokens, copy, media, fontStylesheet})` normalizes the kit's slots
into one brand object that every download reads.

- **tokens**: the `tokens` groups the viewer reads (`color`, `font`, `type`,
  `radius`, `line`, `shadow`, `space`, `motion`). Both `{palette.brand.primary}`
  and `var(--palette-brand-primary)` resolve against the same token groups as
  the viewer, including nested groups. CSS variable fallbacks are honored.
  Any value that is missing, `initial`, or a color
  that is not hex, `rgb()` or `hsl()` falls back to the stock sample in the
  slot contract (`brand-kit.mjs`).
- **copy**: `name`, `tagline`, `url`, `headlines`, `ctas`, `topics`, `contact`.
  The name sets the theme name and the file slug (`<slug>-shopify-theme.zip`,
  `<slug>-wordpress-theme.zip`, `<slug>-squarespace-style-kit.zip`).
- **media**: `logo`, `logo-on-dark`, `mark`, `favicon`, `photo-1` to `photo-6`,
  each `{path, bytes}`. A slot without bytes is left out; the favicon falls
  back to the mark.
- **fontStylesheet**: an optional `https` URL of a web-font stylesheet. The
  kit's viewer does not load web fonts today (its pages rely on the font
  stacks), so the build passes none. A system that has one can call
  `websiteThemes` itself, or set it later in the Shopify theme settings and
  `functions.php`.

## Build and CLI

In a system whose `.timds/starter.json` names the `brand-kit` starter, `build`
writes the archives to `dist/downloads/`. The `{{themes}}` block shows a link
and size for each available download. Each published archive must fit the
12,000,000-byte file limit. If the artifact exceeds its total size or file
count limit, the toolkit omits the largest generated download first and
updates the links, and keeps omitting the next largest until the artifact
fits. The build and check report each omission.
`timds themes` still produces all three full archives locally. In any other
starter the placeholder renders nothing.

```
timds themes [--root PATH] [--out DIR]
```

writes the three zips for the system at the root (default `./themes`) and
prints each path and size. It works on any system and falls back to the stock
samples for slots the system does not fill.

API: `themeBrand`, `shopifyThemeFiles(brand)`, `wordpressThemeFiles(brand)` and
`squarespaceThemeFiles(brand)` (`{[path]: string | Uint8Array}`), `zipFiles(files)` and `websiteThemes(input)`
(`[{platform, filename, bytes, files}]`).

## Shopify theme

Files sit at the zip root.

- `layout/` `theme.liquid`, `password.liquid`
- `config/` `settings_schema.json` (theme info, Colors, Typography, Layout),
  `settings_data.json` (the brand's values)
- `sections/` header, footer and their groups; `hero`, `rich-text`,
  `image-with-text`, `featured-collection` (homepage presets); `main-product`,
  `main-collection`, `main-list-collections`, `main-cart`, `main-page`,
  `main-blog`, `main-article`, `main-search`, `main-404`, `main-password`;
  and the customer sections for login, register, account, order, addresses,
  account activation and password reset
- `templates/` JSON templates for every page type, `gift_card.liquid`, and
  `customers/*.json`; the homepage is pre-filled with the first headline, the
  tagline and the first call to action
- `snippets/` `css-variables`, `meta-tags`, `price`, `product-card`, `logo`
- `assets/` `base.css`, `theme.js`, and the brand's logo, mark and photos
- `locales/` `en.default.json` and `en.default.schema.json`

All styling reads CSS custom properties set from the theme settings, so a
setting change restyles the whole theme. Storefront strings go through the
`t` filter and schema labels through `t:` keys. The generated theme passes
Shopify Theme Check with no offenses.

## WordPress theme

The zip holds one folder named for the theme.

- `style.css` (theme header), `readme.txt`, `functions.php` (editor support, the
  pattern category, and the optional font stylesheet)
- `theme.json` (version 3): the palette, font families, type scale, spacing
  scale, layout widths, radii and shadow, and styles for body, headings, links
  and buttons
- `templates/` index, front-page, home, single, page, archive, search, 404
- `parts/` header and footer
- `patterns/` hero, call-to-action, features (pre-filled from the brand's
  words, escaped and translatable) and a hidden header-brand pattern
- `assets/` the brand's logo and photos

It needs WordPress 6.6 or newer and PHP 7.4 or newer.

## Squarespace style kit

Squarespace 7.1, the version every site created since 2020 runs on, has no
theme or template upload: all 7.1 sites share one set of features, there is
no template switching, and a site is styled through Site Styles (a
five-color palette that drives ten section color themes, plus fonts and
buttons) and Custom CSS. Only 7.0 sites take template files, through the
Developer Platform's Developer Mode, which has to be turned off before a
site can move to 7.1. So the Squarespace download is not a theme. It is a
kit the owner applies by hand, and it is named
`<slug>-squarespace-style-kit.zip` to say so.

Files sit at the zip root.

- `START-HERE.txt`: plain steps with the exact values to enter. Colors: the
  five palette positions, left to right, with the kit role each one takes
  and the contrast of the pairs Squarespace's themes put together. Fonts:
  heading, paragraph, button and miscellaneous families, weights, line
  heights, letter spacing and sizes in rem and pixels, with advice when a
  family is a device font or may not be in Squarespace's library. Buttons:
  style and shape. Then the logo, the browser icon, where to paste the CSS,
  the brand's words, and a review list.
- `custom.css`: what Site Styles cannot express, written against
  Squarespace 7.1's markup and palette variables: exact corner radii for
  buttons, form fields, images and list cards, line width, card shadow,
  field spacing, motion, heading case, the monospace font, a keyboard focus
  ring in the palette accent (`hsla(var(--accent-hsl), 1)`) and reduced
  motion. It names no brand color, so a palette change in Site Styles
  restyles everything. The brand's values are also set as `--brand-*`
  custom properties.
- `images/`: the brand's logo, logo on dark, mark, favicon and photos.

The palette mapping: **Lightest** is the kit's `canvas` (the page background,
and the text on dark sections); **Light accent** is `accent-soft`;
**Accent** is `accent` (buttons and the Bright sections); **Dark accent** is
`ink-ground`; **Darkest** is `ink` (text on light sections and the Darkest
background). When a light or dark candidate repeats another position or
cannot carry readable text (a contrast ratio below 4.5 against the darkest
or lightest color), the next candidate is used: `surface`, then `line` for
the light accent; `accent-2`, then `muted` for the dark accent.

Sources: Squarespace Help Center, [Add custom CSS to your
site](https://support.squarespace.com/hc/en-us/articles/206545567),
[Make style changes to your
site](https://support.squarespace.com/hc/en-us/articles/205815788),
[Fonts](https://support.squarespace.com/hc/en-us/articles/206545327),
[Move from version 7.0 to version
7.1](https://support.squarespace.com/hc/en-us/articles/360038270572) and [Add
a favicon or browser
icon](https://support.squarespace.com/hc/en-us/articles/206542527).

## Review before going live

The themes are a starting point built from sample content.

1. **Sample content.** Headlines, taglines and calls to action come from the
   kit and may be placeholders. Replace them in the Shopify theme editor or the
   WordPress Site Editor, and check every claim.
2. **Fonts.** The themes name the brand's font families but bundle no font
   files. Provide a web-font stylesheet (Shopify: Theme settings, Typography;
   WordPress: `functions.php` or a font plugin) and confirm each family's
   license, or accept the fallback stack.
3. **Photos and logo.** Bundled images are whatever the kit holds. Confirm you
   hold the rights to every photo and the logo before publishing.
4. **Screenshots and store details.** Neither theme ships a preview image.
   Add one if you submit the theme to a marketplace.
5. **Accessibility and checkout.** Test keyboard use, contrast on your real
   content, and the full purchase path on a staging store.

### Squarespace

1. **Plan.** Custom CSS works only on a Squarespace plan that includes it.
   Without it, the Site Styles values still apply; the exact radii, focus
   ring and other `custom.css` rules do not.
2. **Markup changes.** The CSS targets Squarespace's own class names and
   palette variables, which Squarespace can change without notice. Check
   buttons, forms, images and list cards after platform updates.
3. **Fonts.** A family must be in Squarespace's font library (Google and
   Adobe fonts, not all of either) or be added by the owner as a custom font
   with a web license. Device fonts such as Georgia or the system stack are
   not in the library; the sheet says so and asks for a close match.
4. **Version.** The kit is for 7.1. A 7.0 site has different Site Styles
   and markup, and none of the selectors apply.
5. **Images.** Squarespace recommends a square PNG of 100 to 300 pixels
   under 100 KB for the browser icon. An SVG logo may need saving as a PNG
   first.
