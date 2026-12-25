// Thèmes, couleurs, police et fond. TikTok peint toute son interface avec des variables CSS :
// il suffit de les redéfinir, sans dépendre de ses noms de classe.

const THEMES = {
  original: { name: 'TikTok', background: '#000000', accent: '#fe2c55' },
  graphite: { name: 'Graphite', background: '#17181c', accent: '#8ab4f8' },
  midnight: { name: 'Minuit', background: '#0b1026', accent: '#6c8cff' },
  ocean: { name: 'Océan', background: '#04202c', accent: '#22c7d6' },
  forest: { name: 'Forêt', background: '#0c1f17', accent: '#4ccf86' },
  matrix: { name: 'Matrix', background: '#020a04', accent: '#22ff66' },
  violet: { name: 'Violet', background: '#170d2b', accent: '#a974ff' },
  neon: { name: 'Néon', background: '#0d0221', accent: '#ff2bd6' },
  cherry: { name: 'Cerise', background: '#26060f', accent: '#ff4d6d' },
  sunset: { name: 'Couchant', background: '#2a0f1c', accent: '#ff8a4c' },
  gold: { name: 'Or noir', background: '#12100a', accent: '#e6b84c' },
  coffee: { name: 'Café', background: '#1f1712', accent: '#d9a273' },
  light: { name: 'Clair', background: '#ffffff', accent: '#fe2c55' },
  cream: { name: 'Crème', background: '#f7efe2', accent: '#b4552d' },
  sakura: { name: 'Sakura', background: '#ffeef3', accent: '#d6336c' },
  sky: { name: 'Ciel', background: '#eaf4ff', accent: '#1769d2' },
};

const FONTS = {
  default: ['Celle de TikTok', ''],
  segoe: ['Segoe UI', '"Segoe UI Variable Text", "Segoe UI"'],
  bahnschrift: ['Bahnschrift', 'Bahnschrift'],
  trebuchet: ['Trebuchet', '"Trebuchet MS"'],
  georgia: ['Georgia', 'Georgia'],
  comic: ['Comic Sans', '"Comic Sans MS"'],
  mono: ['Consolas', 'Consolas'],
};

const parseHex = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const isHex = (value) => /^#[0-9a-f]{6}$/i.test(value ?? '');
/** Mélange deux couleurs ; `amount` est la part de la seconde. */
const mixHex = (a, b, amount) => {
  const [from, to] = [parseHex(a), parseHex(b)];
  return `#${from.map((v, i) => Math.round(v + (to[i] - v) * amount).toString(16).padStart(2, '0')).join('')}`;
};
/** Luminance relative, au sens des règles d'accessibilité du web. */
const luminance = (hex) => {
  const [r, g, b] = parseHex(hex).map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};

/** Toutes les couleurs utiles, déduites du fond et de la couleur d'accent. */
function buildPalette(settings) {
  const theme = settings.theme === 'custom'
    ? { background: settings.customBackground, accent: settings.customAccent }
    : THEMES[settings.theme] ?? THEMES.original;
  const background = isHex(theme.background) ? theme.background : THEMES.original.background;
  const accent = isHex(theme.accent) ? theme.accent : THEMES.original.accent;
  const light = luminance(background) > 0.25;
  const ink = light ? '#000000' : '#ffffff';
  const text = mixHex(ink, background, light ? 0.1 : 0.03);
  const surface = (amount) => mixHex(background, light ? (amount > 0.1 ? '#000000' : '#ffffff') : '#ffffff', light ? amount * 0.6 : amount);
  // Un accent trop proche du fond resterait illisible en texte.
  let accentText = accent;
  for (let i = 0; i < 12 && contrast(accentText, background) < 4.5; i++) accentText = mixHex(accentText, ink, 0.15);
  return {
    background, accent, accentText, light, ink, text,
    raised: light ? mixHex(background, '#ffffff', 0.6) : surface(0.11),
    raised2: surface(0.17), raised3: surface(0.23),
    onAccent: contrast(accent, '#ffffff') >= 3 ? '#ffffff' : '#000000',
  };
}

/**
 * TikTok écrit aussi des couleurs en dur dans les styles qu'il crée au fil de l'eau. On y glisse
 * nos variables, avec la couleur d'origine en secours : sans thème, rien ne change.
 */
function openHardcodedColors() {
  const NUMBER = '\\s*,\\s*';
  const rgb = (r, g, b) => `rgba?\\(\\s*${r}${NUMBER}${g}${NUMBER}${b}(?:${NUMBER}1(?:\\.0)?)?\\s*\\)`;
  const PINK = new RegExp(`#fe2c55\\b|#ff3b5c\\b|${rgb(254, 44, 85)}|${rgb(255, 59, 92)}`, 'gi');
  const VEIL = /rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*(0?\.\d+)\s*\)/gi;
  const PANEL = new RegExp(`(background(?:-color)?\\s*:\\s*)(#121212\\b|#1e1e1e\\b|#252525\\b|${rgb(18, 18, 18)}|${rgb(30, 30, 30)}|${rgb(37, 37, 37)})`, 'gi');

  const rewrite = (rule) => rule
    .replace(PINK, (color) => `var(--ttr-accent, ${color})`)
    .replace(VEIL, (_, a) => `color-mix(in srgb, var(--ttr-ink, #fff) ${+(a * 100).toFixed(1)}%, transparent)`)
    .replace(PANEL, (_, property, color) => `${property}var(--ttr-panel, ${color})`);

  const { insertRule } = CSSStyleSheet.prototype;
  CSSStyleSheet.prototype.insertRule = function (rule, index) {
    try {
      return insertRule.call(this, rewrite(String(rule)), index);
    } catch {
      return insertRule.call(this, rule, index);
    }
  };

  // Ceux déjà présents dans la page à son arrivée.
  function rewriteSheets() {
    for (const sheet of document.styleSheets) {
      if (sheet.href || !sheet.ownerNode) continue;
      try {
        [...sheet.cssRules].forEach(({ cssText }, i) => {
          const next = rewrite(cssText);
          if (next === cssText || cssText.includes('--ttr-')) return;
          insertRule.call(sheet, next, i);
          sheet.deleteRule(i + 1);
        });
      } catch {}
    }
  }
  addEventListener('DOMContentLoaded', rewriteSheets);
  addEventListener('load', rewriteSheets);
}

function createTheme() {
  openHardcodedColors();
  const CACHE_KEY = 'ttr-theme';
  const KEYS = ['theme', 'customBackground', 'customAccent', 'backdrop', 'backdropBlur', 'backdropDim', 'menuTransparency', 'font', 'corners'];
  let root = document.documentElement; // Absente au tout début du chargement.
  let waiting = null;
  const sheet = new CSSStyleSheet();
  const alpha = (hex, percent) => `color-mix(in srgb, ${hex} ${percent}%, transparent)`;
  let settings = null;
  let palette = null;
  let picture = null;
  let layer, canvas, veil, timer;

  function variables(p, clear) {
    // Avec un fond, la page laisse voir au travers ; les fenêtres restent lisibles.
    const page = (hex) => (clear ? alpha(hex, 100 - clear) : hex);
    const values = {
      'ui-page-flat-1': page(p.background), 'ui-page-grouped-1': page(p.background),
      'ui-page-flat-2': page(p.raised), 'ui-page-grouped-2': page(p.raised),
      'ui-page-flat-3': p.raised2, 'ui-page-grouped-3': p.raised2,
      'ui-sheet-flat-1': p.raised, 'ui-sheet-grouped-1': p.raised,
      'ui-sheet-flat-2': p.raised2, 'ui-sheet-grouped-2': p.raised2,
      'ui-sheet-flat-3': p.raised3, 'ui-sheet-grouped-3': p.raised3,
      'ui-text-1': p.text, 'ui-text-1-display': p.text,
      'ui-text-2': alpha(p.ink, 82), 'ui-text-3': alpha(p.ink, 62), 'ui-text-placeholder': alpha(p.ink, 48),
      'ui-shape-neutral': p.text, 'ui-shape-neutral-2': alpha(p.ink, 32),
      'ui-shape-neutral-3': alpha(p.ink, p.light ? 12 : 19), 'ui-shape-neutral-4': alpha(p.ink, p.light ? 7 : 13),
      'ui-shape-text-1-on-neutral': p.background,
      'ui-shape-primary': p.accent, 'ui-shape-primary-2': alpha(p.accent, 60),
      'ui-shape-primary-3': alpha(p.accent, 43), 'ui-shape-primary-4': alpha(p.accent, 27),
      'ui-shape-text-1-on-primary': p.onAccent, 'ui-shape-text-2-on-primary': alpha(p.onAccent, 82),
      'ui-text-primary': p.accentText, 'ui-text-primary-display': p.accentText,
      'tux-colorPrimary': p.accent, 'tux-colorLink': p.accentText, 'tux-colorBGBrand': alpha(p.accent, 34),
      'tux-colorPrimary-tint-4': mixHex(p.accent, '#ffffff', 0.04), 'tux-colorPrimary-tint-8': mixHex(p.accent, '#ffffff', 0.08),
      'tux-colorPrimary-tint-12': mixHex(p.accent, '#ffffff', 0.12),
      'tux-colorTextPrimary': p.text, 'tux-colorTextSecondary': alpha(p.ink, 75),
      'tux-colorTextTertiary': alpha(p.ink, 58), 'tux-colorTextQuaternary': alpha(p.ink, 42),
      'tux-colorBGPrimary': page(p.background), 'tux-colorBGSecondary': p.raised,
      'tux-colorBGTertiary': p.raised2, 'tux-colorBGQuaternary': p.raised3,
      'tux-colorBGInput': alpha(p.ink, 10), 'tux-colorBGInput2': alpha(p.ink, 7), 'tux-colorLineSecondary': alpha(p.ink, 12),
    };
    // Les composants récents lisent les mêmes couleurs sous un autre nom.
    for (const [name, value] of Object.entries(values)) if (name.startsWith('ui-')) values[`tux-v2-color-${name}`] = value;
    Object.assign(values, { 'ttr-accent': p.accent, 'ttr-ink': p.ink, 'ttr-panel': p.raised });
    const write = (entries) => entries.map(([name, value]) => `--${name}: ${value} !important;`).join('\n');
    // Certains blocs, comme le lecteur, redéfinissent les couleurs pour eux : là, seul l'accent change.
    const accents = Object.entries(values).filter(([name]) => /primary(?!-?flat)/.test(name) && !/Text|BG/.test(name));
    return `html[data-ttr-theme] { ${write(Object.entries(values))} }
      html[data-ttr-theme] :is([data-theme], [data-tux-color-scheme], [data-tux-theme]) { ${write(accents)} }`;
  }

  function buildSheet() {
    const backdrop = settings.backdrop !== 'none';
    const clear = backdrop ? Math.min(100, Math.max(0, settings.menuTransparency)) : 0;
    const themed = settings.theme !== 'original';
    const font = FONTS[settings.font]?.[1];
    const radius = { square: 0, round: 32 }[settings.corners];
    const p = palette;
    return `
      ${themed || backdrop ? variables(p, clear) : ''}
      ${themed || backdrop ? `html[data-ttr-theme], html[data-ttr-theme] body { background: ${p.background} !important; }
      html[data-ttr-theme] body { background: transparent !important; color: ${p.text}; }
      html[data-ttr-theme] { scrollbar-color: ${alpha(p.ink, 35)} transparent; }
      ::selection { background: ${alpha(p.accent, 45)}; }` : ''}
      /* Sur une vidéo ou une vignette, le texte reste blanc même avec un thème clair. */
      ${p.light ? `#column-list-container, [data-e2e*="anchoring"], [data-e2e*="cinema"], [data-e2e*="card-like"], [data-e2e*="card-info-left"], [data-e2e*="video"], [data-e2e*="live-"] {
        --ttr-ink: #ffffff !important; }
      a:is([href*="/tag/"], [href^="/@"]), a:is([href*="/tag/"], [href^="/@"]) :is(span, strong, p, h3) {
        color: color-mix(in srgb, var(--ttr-ink) 88%, transparent) !important; }` : ''}
      ${themed && !p.light ? `[data-e2e="anchoring-ambient"], #column-list-container { background-color: ${p.raised} !important; }` : ''}
      ${themed || backdrop ? `html.ttr-cover [data-e2e="user-page"]::before { mask-image: linear-gradient(#000 50%, transparent 74%); }
      html.ttr-cover [data-e2e="user-page"]::after { display: none; }` : ''}
      ${backdrop ? `#column-list-container { background: transparent !important; }
      [data-e2e="anchoring-ambient"] { background: ${p.light ? 'rgba(0, 0, 0, .38)' : 'transparent'} !important; }` : ''}
      ${font ? `html body *:not(code, svg, svg *), .ttr-banner { font-family: ${font}, "Segoe UI", sans-serif !important; }` : ''}
      ${radius === undefined ? '' : `#column-list-container, [data-e2e="recommend-list-item-container"] { border-radius: ${radius}px !important; }
      [data-e2e="recommend-list-item-container"] :is(video, video + canvas) { border-radius: ${radius}px !important; }`}
    `;
  }

  function buildLayer() {
    // Dans un shadow DOM fermé : l'image choisie ne concerne pas TikTok.
    layer = document.createElement('div');
    layer.setAttribute('aria-hidden', 'true');
    layer.style.cssText = 'position:fixed;inset:0;z-index:-1;overflow:hidden;pointer-events:none;';
    const shadow = layer.attachShadow({ mode: 'closed' });
    canvas = document.createElement('canvas');
    veil = document.createElement('div');
    shadow.append(canvas, veil);
  }

  /** Remplit la fenêtre avec l'image, sans la déformer. */
  function cover(source, width, height) {
    const context = canvas.getContext('2d', { alpha: false });
    const scale = Math.max(canvas.width / width, canvas.height / height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, (canvas.width - width * scale) / 2, (canvas.height - height * scale) / 2, width * scale, height * scale);
  }

  function drawBackdrop() {
    if (!layer || !settings) return;
    const { backdrop } = settings;
    const p = palette;
    // Un flou étale les bords : l'image dépasse donc un peu de la fenêtre.
    const blur = backdrop === 'video' ? 60 : backdrop === 'image' ? settings.backdropBlur : 0;
    canvas.style.cssText = `position:absolute;left:${-blur * 2}px;top:${-blur * 2}px;width:calc(100% + ${blur * 4}px);` +
      `height:calc(100% + ${blur * 4}px);filter:${blur ? `blur(${blur}px)` : 'none'}${backdrop === 'video' ? ' saturate(1.4)' : ''};`;
    const dim = backdrop === 'gradient' ? 0 : Math.min(90, settings.backdropDim);
    veil.style.cssText = `position:absolute;inset:0;background:${p.background};opacity:${dim / 100};`;
    layer.style.background = p.background;
    if (backdrop === 'gradient') {
      canvas.style.display = 'none';
      layer.style.background = `radial-gradient(120% 90% at 85% 0%, ${alpha(p.accent, 55)}, transparent 60%),
        radial-gradient(110% 90% at 0% 100%, ${alpha(mixHex(p.accent, p.light ? '#ffffff' : '#3b2bff', 0.55), 45)}, transparent 62%), ${p.background}`;
    } else if (backdrop === 'image') {
      canvas.style.display = picture ? 'block' : 'none';
      if (picture) {
        const ratio = blur > 8 ? 0.5 : devicePixelRatio;
        Object.assign(canvas, { width: Math.ceil(innerWidth * ratio), height: Math.ceil(innerHeight * ratio) });
        cover(picture, picture.width, picture.height);
      }
    } else if (canvas.width !== 48) Object.assign(canvas, { width: 48, height: 32 });
  }

  /** Lumière d'ambiance : la vidéo, en tout petit et très floue, derrière l'interface. */
  function followVideo() {
    if (document.hidden) return;
    const video = [...document.querySelectorAll('video')].find((v) => !v.paused && v.readyState > 1 && v.clientHeight > 200);
    if (video) cover(video, video.videoWidth, video.videoHeight);
  }

  let applied = '';

  function apply(next) {
    if (!root) {
      waiting = next;
      return;
    }
    const key = JSON.stringify(KEYS.map((name) => next[name]));
    if (key === applied) return;
    applied = key;
    settings = next;
    palette = buildPalette(settings);
    const wanted = settings.theme !== 'original' || settings.backdrop !== 'none';
    root.toggleAttribute('data-ttr-theme', wanted);
    sheet.replaceSync(buildSheet());
    if (!document.adoptedStyleSheets.includes(sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    applyScheme();
    clearInterval(timer);
    if (settings.backdrop === 'none') layer?.remove();
    else {
      if (!layer) buildLayer();
      if (!layer.isConnected) root.append(layer);
      drawBackdrop();
      if (settings.backdrop === 'video') timer = setInterval(followVideo, 80);
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(KEYS.map((name) => [name, settings[name]]))));
  }

  // Un thème clair s'appuie sur la version claire de TikTok, pour ce que nos variables ne couvrent pas.
  let original = null;
  function applyScheme() {
    const names = ['data-theme', 'data-tux-color-scheme'];
    const themed = settings.theme !== 'original';
    if (!themed && !original) return;
    original ??= root.getAttribute('data-theme') ?? 'dark';
    const scheme = themed ? (palette.light ? 'light' : 'dark') : original;
    for (const name of names) if (root.getAttribute(name) !== scheme) root.setAttribute(name, scheme);
    if (!themed) original = null;
  }

  function start() {
    root = document.documentElement;
    new MutationObserver(() => settings && settings.theme !== 'original' && applyScheme())
      .observe(root, { attributeFilter: ['data-theme', 'data-tux-color-scheme'] });
    if (waiting) apply(waiting);
  }
  addEventListener('resize', () => settings?.backdrop === 'image' && drawBackdrop());

  // Les réglages arrivent après le début de la page : le dernier thème évite un éclair noir.
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY));
    if (cached) apply(cached);
  } catch {}
  if (root) start();
  else {
    new MutationObserver((_, observer) => {
      if (!document.documentElement) return;
      observer.disconnect();
      start();
    }).observe(document, { childList: true });
  }

  return {
    apply,
    palette: () => palette,
    /** `data` : image en base64, ou null s'il n'y en a pas. */
    async setPicture(data) {
      picture?.close();
      picture = null;
      if (data) {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        picture = await createImageBitmap(new Blob([bytes])).catch(() => null);
      }
      drawBackdrop();
    },
  };
}

/** Réduit l'image choisie à la taille d'un écran, et la rend en base64. */
async function preparePicture(file) {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 2560 / Math.max(image.width, image.height));
  const canvas = new OffscreenCanvas(Math.round(image.width * scale), Math.round(image.height * scale));
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: 0.86 })).arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
}
