// The Squarespace download. Squarespace 7.1, the version every site made since
// 2020 runs on, takes no theme upload: a site is styled through Site Styles (a
// five-color palette, fonts and buttons) and Custom CSS. Only 7.0 sites on the
// Developer Platform take template files. So this is a paste-in style kit:
// a sheet of the exact Site Styles values to enter, a Custom CSS file for what
// Site Styles cannot express, and the brand's images. It reads the same brand
// object as the other themes and stays pure and deterministic.
import { primaryFamily, px } from './themes-util.mjs';

/** Text safe inside a CSS declaration or comment: no braces, semicolons, angle brackets or comment ends. */
const cssValue = value => String(value ?? '').replace(/\*\//g, '').replace(/[{};<>\r\n]+/g, ' ').trim();
const plain = value => String(value ?? '').replace(/[\r\n]+/g, ' ').trim();

// WCAG relative luminance and contrast ratio for #rrggbb colors.
function luminance(hex) {
  const channels = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255);
  const [r, g, b] = channels.map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(first, second) {
  const [high, low] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return Math.round(((high + 0.05) / (low + 0.05)) * 10) / 10;
}

/**
 * The brand's color roles in Squarespace's five palette positions, left to
 * right. Squarespace builds its ten section color themes from these: the
 * lightest color is the background of the Lightest themes and the text on dark
 * ones, the darkest is the text on light themes and the Darkest background,
 * the accent fills buttons and the Bright themes, and the light and dark
 * accents give the Light and Dark themes their grounds.
 */
function squarespacePalette(colors) {
  const lightest = { role: 'canvas', color: colors.canvas };
  const darkest = { role: 'ink', color: colors.ink };
  const accent = { role: 'accent', color: colors.accent };
  const pick = (candidates, reader) => {
    const used = new Set([lightest.color, darkest.color, accent.color]);
    const found = candidates.find(role => !used.has(colors[role]) && contrast(colors[role], reader) >= 4.5);
    return { role: found ?? candidates[0], color: colors[found ?? candidates[0]] };
  };
  // A light ground still has to carry dark text; a dark ground light text.
  const light = pick(['accent-soft', 'surface', 'line'], darkest.color);
  const dark = pick(['ink-ground', 'accent-2', 'muted'], lightest.color);
  return [
    { position: 'Lightest', variable: '--white-hsl', ...lightest },
    { position: 'Light accent', variable: '--lightAccent-hsl', ...light },
    { position: 'Accent', variable: '--accent-hsl', ...accent },
    { position: 'Dark accent', variable: '--darkAccent-hsl', ...dark },
    { position: 'Darkest', variable: '--black-hsl', ...darkest },
  ];
}

const roleNames = {
  canvas: 'page background', surface: 'surface', ink: 'text', muted: 'muted text', line: 'line', accent: 'accent',
  'accent-ink': 'text on accent', 'accent-soft': 'soft accent', 'accent-2': 'second accent', 'ink-ground': 'dark ground', 'ink-ground-text': 'text on dark ground',
};

// System font stacks name no family a Squarespace library could hold.
const systemFamilies = new Set(['ui-sans-serif', 'ui-serif', 'ui-monospace', 'system-ui', '-apple-system', 'blinkmacsystemfont', 'segoe ui', 'sans-serif', 'serif', 'monospace', 'georgia', 'times new roman', 'arial', 'helvetica', 'helvetica neue', 'sfmono-regular', 'consolas']);

function fontAdvice(stack) {
  const family = primaryFamily(stack);
  const kind = /\bserif\b/i.test(stack) && !/sans-serif/i.test(stack) ? 'serif' : /monospace/i.test(stack) ? 'monospace' : 'sans-serif';
  if (systemFamilies.has(family.toLowerCase())) {
    return { family, line: `The kit uses ${family}, a device font rather than a web font, so it is not in Squarespace's list. Pick a ${kind} font from the list that looks close.` };
  }
  return { family, line: `Choose ${family}. If it is not in the list, add it as a custom font (you need a license that allows web use) or pick the closest ${kind} font.` };
}

const rem = value => {
  const number = px(value, null);
  return number === null ? null : `${Math.round((number / 16) * 1000) / 1000}rem`;
};
const sizeLine = (label, value) => {
  const size = rem(value);
  return size ? `    ${label}: ${size} (${px(value, 0)}px)` : `    ${label}: the kit gives ${plain(value)}; pick the closest size`;
};
/** Wrap prose at 74 columns under an indent. */
const wrap = (text, indent) => {
  const out = [];
  let line = '';
  for (const word of plain(text).split(/\s+/)) {
    if (line && indent.length + line.length + 1 + word.length > 74) { out.push(indent + line); line = word; }
    else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(indent + line);
  return out;
};
const verdict = ratio => (ratio >= 4.5 ? 'fine for all text' : ratio >= 3 ? 'large text only' : 'too low for text');

function buttonShape(radius) {
  const text = String(radius ?? '').trim();
  const number = px(text, null);
  if (number === 0) return { shape: 'Square', note: 'The Custom CSS keeps the corners square.' };
  if ((number !== null && number >= 999) || /^(?:[5-9]\d|\d{3,})%$/.test(text)) return { shape: 'Pill', note: 'The Custom CSS keeps the pill ends.' };
  return { shape: 'Rounded', note: `The Custom CSS sets the exact corner radius (${plain(text)}).` };
}

function customCss(brand, palette) {
  const { fonts, type, radius, space, lineWidth, shadow, motion } = brand;
  const hasShadow = shadow && shadow.trim() !== 'none';
  const headingCase = type.displayCase && type.displayCase !== 'none' ? cssValue(type.displayCase) : '';
  const variables = [
    ['font-display', fonts.display.family], ['font-body', fonts.body.family], ['font-mono', fonts.mono.family],
    ['radius-control', radius.control], ['radius-card', radius.card], ['radius-media', radius.media],
    ...Object.entries(space).map(([step, value]) => [`space-${step}`, value]),
    ['line-width', lineWidth], ['shadow-card', shadow], ['motion', motion],
  ];
  const buttons = ['.sqs-block-button-element', '.sqs-button-element--primary', '.sqs-button-element--secondary', '.sqs-button-element--tertiary', '.header-actions-action--cta .btn', '.sqs-add-to-cart-button', '.newsletter-form-button'];
  const media = ['.sqs-block-image .image-block-wrapper', '.sqs-block-image .fluid-image-container', '.summary-thumbnail-container', '.list-item-media-inner', '.grid-image-wrapper'];
  const cards = ['.user-items-list-simple .list-item', '.user-items-list-carousel__slide'];
  const fields = ['.form-item .field-element', '.newsletter-form-field-element'];
  const focus = ['a:focus-visible', 'button:focus-visible', '.sqs-block-button-element:focus-visible', 'input:focus-visible', 'select:focus-visible', 'textarea:focus-visible'];
  return `/*
  ${cssValue(brand.name)}: Custom CSS for Squarespace 7.1
  Generated by TimDS from the brand kit for ${cssValue(brand.name)}.

  Enter the Site Styles values in START-HERE.txt first, then paste this
  whole file into Custom CSS and save.

  This file names no brand color. Colors come from your Site Styles palette:
${palette.map(entry => `    ${entry.position.padEnd(12)} ${entry.color}  (${roleNames[entry.role]})`).join('\n')}
  Change the palette and every rule below follows it.

  It carries what Site Styles cannot set: exact corner radii, line width,
  shadow, field spacing, motion and keyboard focus. The selectors target
  Squarespace 7.1 markup; check the site after Squarespace updates.
*/
${fonts.stylesheet ? `\n/* The brand's web fonts. */\n@import url("${cssValue(fonts.stylesheet).replaceAll('"', '%22')}");\n` : ''}
/* The brand's values, for these rules and any you add later. */
:root {
${variables.map(([name, value]) => `  --brand-${name}: ${cssValue(value)};`).join('\n')}
}

/* Buttons: corner shape and motion. */
${buttons.join(',\n')} {
  border-radius: var(--brand-radius-control) !important;
  transition-duration: var(--brand-motion);
}
.sqs-button-element--secondary {
  border-width: var(--brand-line-width);
}

/* Form fields: corners, line width and inner spacing. */
${fields.join(',\n')} {
  border-radius: var(--brand-radius-control) !important;
  border-width: var(--brand-line-width) !important;
  padding: var(--brand-space-3) var(--brand-space-4);
}

/* Images: rounded to the brand's media radius. */
${media.join(',\n')} {
  border-radius: var(--brand-radius-media);
  overflow: hidden;
}

/* Cards in list sections. */
${cards.join(',\n')} {
  border-radius: var(--brand-radius-card);
  overflow: hidden;${hasShadow ? '\n  box-shadow: var(--brand-shadow-card);' : ''}
}
${headingCase ? `
/* Headings: letter case. */
h1,
h2,
h3,
h4 {
  text-transform: ${headingCase};
}
` : ''}
/* Code samples in the brand's monospace font. */
code,
pre {
  font-family: var(--brand-font-mono);
}

/* A visible keyboard focus ring in the palette's accent. */
${focus.join(',\n')} {
  outline: 3px solid hsla(var(--accent-hsl), 1);
  outline-offset: 3px;
}

@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
`;
}

function sheet(brand, palette) {
  const name = plain(brand.name);
  const display = fontAdvice(brand.fonts.display.family);
  const body = fontAdvice(brand.fonts.body.family);
  const button = buttonShape(brand.radius.control);
  const color = position => palette.find(entry => entry.position === position).color;
  const onAccent = contrast(color('Lightest'), color('Accent')) >= contrast(color('Darkest'), color('Accent')) ? 'Lightest' : 'Darkest';
  const pairs = [
    ['Darkest text on Lightest', 'Darkest', 'Lightest'],
    ['Darkest text on Light accent', 'Darkest', 'Light accent'],
    ['Lightest text on Dark accent', 'Lightest', 'Dark accent'],
    ['Lightest text on Darkest', 'Lightest', 'Darkest'],
    [`${onAccent} text on Accent`, onAccent, 'Accent'],
  ];
  const images = Object.values(brand.media).map(entry => entry.path).sort();
  const has = key => Boolean(brand.media[key]);
  const svgNote = path => (path.endsWith('.svg') ? ' If Squarespace does not accept the .svg file, save it as a PNG first.' : '');
  const tracking = plain(brand.type.displayTracking);
  const lines = [
    `${name}: Squarespace style kit`,
    '='.repeat(`${name}: Squarespace style kit`.length),
    '',
    'This kit styles a Squarespace 7.1 website in your brand. It is not a',
    'theme you upload: Squarespace 7.1 has no theme upload. You enter the',
    'values below in Site Styles, paste one file into Custom CSS, and add your',
    'logo and browser icon.',
    '',
    'What is in this folder',
    '  START-HERE.txt   these steps',
    '  custom.css       the file you paste into Custom CSS (step 5)',
    ...(images.length ? [`  images/          ${images.join(', ')}`] : ['  (no images: the kit has no logo or photos yet)']),
    '',
    'Before you start',
    '  - Your site must be on Squarespace version 7.1. Sites made since 2020',
    '    are. On a 7.0 site, these steps and the CSS selectors do not apply.',
    '  - Custom CSS needs a Squarespace plan that includes it. Check your',
    '    plan before step 5; steps 1 to 4 and 6 work on any plan.',
    '  - Open Site Styles from the paintbrush icon in the top right corner of',
    '    the page editor. Squarespace can rename menus; if a label below does',
    '    not match, search the Squarespace help for it.',
    '',
    'Step 1. Colors',
    '  Site Styles > Colors > Edit palette. Enter these five colors in order,',
    '  left to right:',
    '',
    ...palette.map((entry, index) => `  ${index + 1}. ${entry.position.padEnd(13)} ${entry.color}   the kit's ${roleNames[entry.role]} (${entry.role})`),
    '',
    '  Why this order: Squarespace builds its ten section color themes from',
    '  these five. The lightest color is the page background and the text on',
    '  dark sections; the darkest is the text on light sections; the accent',
    '  fills buttons and the Bright sections; the light and dark accents give',
    '  the Light and Dark sections their backgrounds.',
    '',
    '  How the pairs read (contrast ratio; 4.5 or more suits body text):',
    ...pairs.map(([label, text, ground]) => `    ${label.padEnd(30)} ${contrast(color(text), color(ground)).toFixed(1).padStart(4)}  ${verdict(contrast(color(text), color(ground)))}`),
    '',
    '  Suggested section themes, matching the kit:',
    '    Most sections            Lightest 1',
    '    Hero or highlight        Light 1',
    '    Closing band and footer  Darkest 1',
    ...wrap(`On the Bright themes, use ${onAccent} for text: it reads better on the accent.`, '  '),
    '',
    'Step 2. Fonts',
    '  Site Styles > Fonts. Open each group and set:',
    '',
    `  Headings: ${display.family}, weight ${brand.fonts.display.weight}`,
    ...wrap(display.line, '    '),
    `    Line height: ${plain(brand.type.displayLeading)}`,
    `    Letter spacing: ${tracking === '0' || !tracking ? '0' : tracking}`,
    sizeLine('Heading 1', brand.type.display),
    sizeLine('Heading 2', brand.type.title),
    sizeLine('Heading 3', brand.type.lead),
    sizeLine('Heading 4', brand.type.body),
    ...(brand.type.displayCase && brand.type.displayCase !== 'none' ? [`    Text transform: ${plain(brand.type.displayCase)} (the Custom CSS also sets it)`] : []),
    '',
    `  Paragraphs: ${body.family}, weight ${brand.fonts.body.weight}`,
    ...wrap(body.line, '    '),
    `    Line height: ${plain(brand.type.bodyLeading)}`,
    sizeLine('Paragraph 1 (large)', brand.type.lead),
    sizeLine('Paragraph 2 (medium)', brand.type.body),
    sizeLine('Paragraph 3 (small)', brand.type.small),
    '',
    `  Buttons: ${body.family}, weight 700`,
    sizeLine('Size', brand.type.body),
    '',
    `  Miscellaneous (dates, labels): ${body.family}`,
    sizeLine('Size', brand.type.label),
    '',
    '  If the size fields use a different unit, use the pixel figure.',
    '',
    'Step 3. Buttons',
    '  Site Styles > Buttons.',
    `    Primary:   Style Solid (fill), Shape ${button.shape}`,
    `    Secondary: Style Outline, Shape ${button.shape}`,
    '    Tertiary:  Style No fill (text link)',
    ...wrap(button.note, '  '),
    '',
    'Step 4. Logo and browser icon',
    ...wrap(has('logo')
      ? `Logo: edit the site header, open Site Title & Logo, and upload images/${brand.media.logo.path}.${svgNote(brand.media.logo.path)}`
      : `Logo: the kit has no logo yet. Set the site title to "${name}" in the site header instead.`, '  '),
    ...(has('logo-on-dark') ? wrap(`For a dark header, use images/${brand.media['logo-on-dark'].path}.`, '  ') : []),
    ...wrap(has('favicon')
      ? `Browser icon: open the Favicon panel and upload images/${brand.media.favicon.path}. Squarespace recommends a square PNG of 100 to 300 pixels under 100 KB.${svgNote(brand.media.favicon.path)}`
      : 'Browser icon: the kit has no mark or favicon yet; Squarespace shows its default icon until you add one.', '  '),
    ...(images.some(file => file.startsWith('photo-')) ? wrap('Photos: add the photo files in images/ to your pages with image blocks.', '  ') : []),
    '',
    'Step 5. Custom CSS',
    '  Open Custom CSS (Design > Custom CSS in the editor; newer editors list',
    '  it under Website Tools). Paste the whole of custom.css and save.',
    '  If the panel already holds CSS, paste this below it.',
    '',
    'Step 6. Words',
    `  Site title: ${name}`,
    `  Tagline: ${plain(brand.copy.tagline)}`,
    `  First headline: ${plain(brand.copy.headlines[0])}`,
    `  Button label: ${plain(brand.copy.ctas[0])}`,
    '  These come from the kit and may be samples. Replace them with your own',
    '  and check every claim before you publish.',
    '',
    'Review before going live',
    '  - Custom CSS works only on plans that include it.',
    '  - Squarespace can change its page markup. Check buttons, forms, images',
    '    and list cards after Squarespace updates; a changed class name stops',
    '    a rule from applying.',
    '  - Fonts must be in the Squarespace font list or added by you as custom',
    '    fonts with a web license.',
    '  - Confirm you hold the rights to the logo and every photo.',
    '  - Test the site with a keyboard and check text contrast on your real',
    '    content, on a phone and a computer.',
    '',
  ];
  return lines.join('\n');
}

export function squarespaceThemeFiles(brand) {
  const palette = squarespacePalette(brand.colors);
  const files = {
    'START-HERE.txt': sheet(brand, palette),
    'custom.css': customCss(brand, palette),
  };
  for (const entry of Object.values(brand.media)) files[`images/${entry.path}`] = entry.bytes;
  return files;
}
