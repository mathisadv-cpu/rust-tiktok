// Panneau de paramètres. Vit dans un shadow DOM : ni le style ni le code de TikTok ne l'atteignent.
function createSettingsPanel(post, getVideo, theme, testCard, past) {
  const GROUPS = [
    ['Mises à jour', [
      ['autoUpdate', 'Mise à jour automatique', 'Téléchargée en arrière-plan, installée quand tu fermes l’app.'],
      ['update'],
      ['news'],
    ]],
    ['Interface', [
      ['interface', 'Interface', 'La nouvelle est en bêta : elle s’ouvre sur un menu avec tes amis, tes messages et les lives.', { classic: 'Classique', beta: 'Nouvelle (bêta)' }],
      ['homeEffects', 'Animations et flous de la nouvelle interface', 'À couper si ton PC a du mal à suivre.'],
    ]],
    ['Comptes', [
      ['accounts'],
    ]],
    ['Fil', [
      ['filterWords', 'Masquer les vidéos contenant', 'Mots, #hashtags ou @comptes, séparés par des virgules. Vaut pour les prochaines vidéos chargées.', 'text'],
      ['filterPhotos', 'Masquer les diaporamas photo'],
      ['filterLives', 'Masquer les lives'],
    ]],
    ['Historique', [
      ['history', 'Retenir les vidéos regardées', 'Dès 3 secondes. La liste reste sur ton PC, séparée pour chaque compte.'],
      ['past'],
    ]],
    ['Apparence', [
      ['themes'],
      ['customBackground', 'Couleur du fond', '', 'color'],
      ['customAccent', 'Couleur des boutons', '', 'color'],
      ['backdrop', 'Fond de l’app', '', { none: 'Uni', gradient: 'Dégradé', video: 'Lumière de la vidéo', image: 'Mon image' }],
      ['picture'],
      ['backdropDim', 'Atténuer le fond', 'Plus c’est haut, plus le texte reste lisible.', [0, 90, 5]],
      ['backdropBlur', 'Flou de l’image', '', [0, 60, 2]],
      ['menuTransparency', 'Transparence des menus', '', [0, 100, 5]],
      ['font', 'Police', '', Object.fromEntries(Object.entries(FONTS).map(([key, [name]]) => [key, name]))],
      ['corners', 'Coins de la vidéo', '', { default: 'Normaux', square: 'Carrés', round: 'Très arrondis' }],
    ]],
    ['Démarrage et fenêtre', [
      ['startPage', 'Page d’ouverture', '', { foryou: 'Pour toi', following: 'Suivis', friends: 'Amis', messages: 'Messages' }],
      ['autostart', 'Lancer au démarrage de Windows'],
      ['alwaysOnTop', 'Toujours au premier plan', 'La fenêtre reste visible par-dessus les autres.'],
      ['pauseMinimized', 'Mettre en pause quand la fenêtre est réduite', 'La lecture reprend quand tu la rouvres. Libère aussi de la mémoire.'],
      ['mini'],
    ]],
    ['Qualité vidéo', [
      ['bestSource', 'Toujours la meilleure qualité', 'Prend la version 1080p quand elle existe. Utilise plus de données. Vaut pour les prochaines vidéos chargées.'],
      ['enhance', 'Rendu haute précision', 'Image plus nette et dégradés sans bandes. Utilise la carte graphique, et s’arrête seul si le PC ne suit pas.'],
      ['sharpness', 'Netteté', '', { 0: 'Aucune', 25: 'Légère', 50: 'Normale', 80: 'Forte' }],
      ['vividColors', 'Couleurs plus vives', 'Sinon, les couleurs sont celles de la vidéo d’origine.'],
      ['localContrast', 'Contraste local', 'Donne du relief sans délaver les noirs ni forcer les couleurs.', { 0: 'Aucun', 35: 'Léger', 65: 'Moyen', 100: 'Fort' }],
      ['aiClean', 'Nettoyage par IA', '', { off: 'Désactivé', auto: 'Automatique', fast: 'Rapide', quality: 'Qualité', ultra: 'Ultra' }],
      ['aiContent', 'Type de vidéo', 'Anime et vidéos filmées ont chacun leur IA. En automatique, l’app se fie à la description et à l’image.',
        { auto: 'Automatique', anime: 'Anime', real: 'Filmée' }],
      ['aiMulti', 'S’aider de l’image précédente', 'Compare chaque image à la précédente pour calmer les fourmillements dans les zones calmes.'],
      ['cardTest'],
      ['aiUpscale', 'Agrandissement par IA', '', { off: 'Désactivé', auto: 'Quand c’est utile', always: 'Toujours' }],
      ['frameGen', 'Génération d’images', '', { off: 'Désactivée',
        'Multiplier': { x2: 'x2', x4: 'x4', x6: 'x6', x8: 'x8' },
        'Images par seconde': { f60: '60', f90: '90', f120: '120', f144: '144', f165: '165', f240: '240', screen: 'Max. écran' } }],
      ['videoStatus'],
    ]],
    ['Lecture', [
      ['fastMotion', 'Navigation rapide', 'Un cran de molette change de vidéo, et les animations de TikTok sont raccourcies.'],
      ['cleanMode', 'Mode épuré', 'Masque le menu et la description pendant les vidéos.'],
      ['hideComments', 'Masquer les commentaires des vidéos de profil', 'Pour voir en grand les vidéos aimées, republiées ou ouvertes depuis un profil. Un bouton sur la vidéo les remet.'],
      ['fillScreen', 'Remplir l’écran', 'La vidéo prend toute la place, même si ses bords sont coupés. En plein écran (F11), le menu et la description se masquent aussi.'],
      ['keepSpeed', 'Garder la vitesse de lecture', 'Celle que tu choisis dans le lecteur s’applique aussi aux vidéos suivantes.'],
      ['hideProgress', 'Masquer la barre de progression', 'Elle revient quand la souris passe en bas de la vidéo. Allège la carte graphique.'],
      ['breakReminder', 'Rappel de pause', '', { 0: 'Jamais', 30: '30 min', 60: '1 h', 120: '2 h' }],
    ]],
    ['Messages', [
      ['messageBanners', 'Bannières dans l’app'],
      ['windowsNotifications', 'Notifications Windows', 'Quand l’app n’est pas au premier plan.'],
      ['notificationSound', 'Son des notifications Windows'],
      ['taskbarBadge', 'Pastille sur l’icône de la barre des tâches', 'Quand il reste des messages non lus.'],
      ['messagePreview', 'Afficher le contenu des messages', 'Sinon, seul le nom apparaît.'],
    ]],
    ['Affichage et stockage', [
      ['zoom', 'Taille de l’affichage', '', { 80: '80 %', 90: '90 %', 100: '100 %', 110: '110 %', 125: '125 %', 150: '150 %' }],
      ['profileCover', 'Bandeau flouté sur les profils'],
      ['cache'],
    ]],
  ];
  const SHORTCUTS = [['Ctrl + ,', 'Paramètres'], ['Ctrl + B', 'Menu (bêta)'], ['Ctrl + M', 'Messages'], ['Ctrl + E', 'Commentaires'], ['Ctrl + H', 'Mode épuré'],
    ['Ctrl + O', 'Tourner la vidéo'], ['Ctrl + L', 'Remplir l’écran'], ['Ctrl + S', 'Capturer l’image'], ['Ctrl + Y', 'Historique'],
    ['Ctrl + D', 'Mini-fenêtre'], ['Ctrl + J', 'Comparer le rendu'], ['F11', 'Plein écran']];

  const CLEAN_HINTS = {
    off: 'Une IA efface les défauts de compression de TikTok : petits carrés, contours baveux, aplats sales.',
    auto: 'Efface les défauts de compression, au niveau que ta carte graphique tient sans ralentir.',
    fast: 'Efface les défauts les plus visibles. Pour les petites cartes graphiques.',
    quality: 'Bon équilibre entre l’image et l’effort demandé à la carte graphique.',
    ultra: 'Le meilleur résultat. Demande une bonne carte graphique ; descend d’un niveau si elle ne suit pas.',
  };
  const LEVEL_NAMES = { off: 'Désactivé', fast: 'Rapide', quality: 'Qualité', ultra: 'Ultra' };
  const AI_HINTS = {
    off: 'Un réseau de neurones redessine les détails des vidéos en basse qualité.',
    auto: 'S’active si la vidéo est plus petite que sa taille à l’écran. En 1080p, ça n’arrive guère qu’en 4K.',
    always: 'Contours plus marqués même en 1080p, mais un peu moins fidèles à la vidéo d’origine.',
  };
  const FRAME_HINTS = {
    off: 'Ajoute des images calculées entre celles de la vidéo, pour des mouvements plus fluides.',
    low: 'Une image sur deux est calculée. C’est le réglage le plus fidèle.',
    middle: 'Plus fluide. Les gestes rapides peuvent se déformer un peu, surtout les mains et les contours.',
    high: 'La plupart des images sont calculées : plus il y en a, plus les défauts se voient sur les gestes rapides. ' +
      'Inutile de dépasser la fréquence de ton écran.',
  };

  /** `video` vient du rendu vidéo ; il manque quand rien ne joue. */
  function describeVideo(video) {
    if (!state.settings.enhance) return 'Active le rendu haute précision pour utiliser l’IA, le contraste local et la génération d’images.';
    if (!video) return 'Aucune vidéo en cours.';
    const parts = [`${video.from.join(' × ')} affichée en ${video.to.join(' × ')}`];
    if (video.cleaning) parts.push(`nettoyage ${LEVEL_NAMES[video.cleaning.level]}, ${video.cleaning.type === 'anime' ? 'anime' : 'vidéo filmée'}`);
    if (video.shed.clean) parts.push('nettoyage allégé, le PC ne suit pas');
    if (video.ai) parts.push('agrandissement actif');
    else if (video.shed.ai) parts.push('agrandissement coupé, le PC ne suit pas');
    else if (state.settings.aiUpscale === 'auto') parts.push('agrandissement inutile ici');
    if (video.shed.frames) parts.push('génération coupée, le PC ne suit pas');
    else if (video.running && video.rate) {
      parts.push(`${Math.round(video.source)} → ${Math.round(video.rate)} images/s (écran : ${Math.round(video.hertz)} Hz)`);
    }
    return `${parts.join(' · ')}.`;
  }

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: "Segoe UI Variable Text", "Segoe UI", sans-serif; }
    .gear { position: fixed; left: 16px; bottom: 56px; z-index: 2147483645; width: 36px; height: 36px; padding: 8px;
      border: 0; border-radius: 50%; background: var(--control); color: var(--text); cursor: pointer; opacity: .75; }
    .gear:hover, .gear:focus-visible { opacity: 1; background: var(--hover); }
    .gear[hidden] { display: none; }
    .gear.quiet:not(:hover, :focus-visible) { opacity: .35; }
    .beta-button { left: 104px; display: flex; align-items: center; gap: 6px; width: auto; padding: 0 14px 0 10px; border-radius: 18px; font-size: 13px; font-weight: 600; opacity: 1;
      box-shadow: -1.5px -1px 0 #25f4ee, 1.5px 1px 0 #fe2c55; transition: transform .2s; }
    .beta-button:hover { transform: translateY(-2px); }
    @media (max-width: 1100px) { .beta-button { left: 16px; bottom: 144px; width: 36px; padding: 8px; font-size: 0; gap: 0; } }
    :host(.beta) dialog { border-radius: 26px; background: color-mix(in srgb, var(--bg) 78%, transparent); backdrop-filter: blur(36px) saturate(1.5);
      box-shadow: 0 30px 90px rgba(0,0,0,.55), inset 0 0 0 1px var(--hover); }
    :host(.beta) dialog[open] { animation: open .4s cubic-bezier(.2, 1.1, .3, 1); }
    :host(.beta) dialog::backdrop { background: rgba(0,0,0,.35); backdrop-filter: blur(10px); animation: fade .3s; }
    :host(.beta) :is(select, button.action) { border-radius: 999px; }
    :host(.plain) dialog, :host(.plain) dialog::backdrop { backdrop-filter: none; animation: none !important; }
    :host(.plain) dialog { background: var(--bg); }
    @keyframes open { from { opacity: 0; transform: translateY(24px) scale(.95); } }
    @keyframes fade { from { opacity: 0; } }
    .restore { left: auto; bottom: auto; top: 14px; right: 14px; width: 48px; height: 48px; padding: 12px; }
    .restore svg { width: 24px; height: 24px; }
    .gear.dot::after { content: ""; position: absolute; top: 1px; right: 1px; width: 10px; height: 10px;
      border-radius: 50%; background: var(--accent); }
    .update { position: fixed; top: 14px; left: 50%; translate: -50%; z-index: 2147483646; display: flex; align-items: center; gap: 10px;
      max-width: calc(100vw - 24px); padding: 8px 8px 8px 18px; border-radius: 14px; background: var(--bg); color: var(--text);
      font-size: 14px; line-height: 1.3; box-shadow: 0 10px 36px rgba(0,0,0,.55), 0 0 0 1px var(--control); }
    .update[hidden] { display: none; }
    .update b { font-weight: 600; margin-right: 6px; }
    .update .action { flex: none; }
    svg { display: block; width: 20px; height: 20px; }
    dialog { width: min(540px, calc(100vw - 32px)); max-height: min(760px, calc(100vh - 32px)); padding: 0; border: 0;
      border-radius: 14px; background: var(--bg); color: var(--text); font-size: 14px; line-height: 1.4; overflow: hidden;
      box-shadow: 0 24px 70px rgba(0,0,0,.6); }
    dialog[open] { display: flex; flex-direction: column; }
    dialog::backdrop { background: rgba(0,0,0,.6); }
    header { display: flex; align-items: center; justify-content: space-between; padding: 16px 12px 10px 24px; }
    h2 { margin: 0; font-size: 20px; font-weight: 600; }
    main:focus-visible { outline: none; }
    main { padding: 0 24px 22px; overflow-y: auto; scrollbar-color: var(--off) transparent; }
    h3 { margin: 20px 0 4px; font-size: 13px; font-weight: 600; color: var(--muted); }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 20px; min-height: 48px; padding: 7px 0; }
    .row + .row { border-top: 1px solid var(--line); }
    label.row { cursor: pointer; }
    input:is([type="text"], [type="search"]) { width: 210px; padding: 8px 12px; border: 0; border-radius: 8px; background: var(--control); color: var(--text); font-size: 14px; }
    ::placeholder { color: var(--muted); }
    .row .pair { display: flex; flex: none; gap: 8px; }
    .hint { display: block; color: var(--muted); font-size: 12.5px; }
    .themes { display: grid; grid-template-columns: repeat(auto-fill, minmax(74px, 1fr)); gap: 8px; padding: 8px 0 12px; }
    .theme { padding: 0; border: 0; border-radius: 10px; background: none; color: var(--muted); font-size: 12px; cursor: pointer; }
    .theme span { display: block; height: 44px; margin-bottom: 5px; border-radius: 10px; box-shadow: inset 0 0 0 1px var(--line); }
    .theme:hover { color: var(--text); }
    .theme[aria-pressed="true"] { color: var(--text); font-weight: 600; }
    .theme[aria-pressed="true"] span { box-shadow: 0 0 0 2px var(--bg), 0 0 0 4px var(--accent); }
    .row[hidden] { display: none; }
    input[type="color"] { width: 48px; height: 30px; padding: 0; border: 0; border-radius: 8px; background: none; cursor: pointer; }
    input[type="color"]::-webkit-color-swatch-wrapper { padding: 0; }
    input[type="color"]::-webkit-color-swatch { border: 1px solid var(--off); border-radius: 8px; }
    input[type="range"] { flex: none; width: 170px; accent-color: var(--accent); cursor: pointer; }
    input[type="checkbox"] { appearance: none; flex: none; position: relative; width: 42px; height: 24px; margin: 0; border-radius: 12px;
      background: var(--off); cursor: pointer; transition: background .15s; }
    input[type="checkbox"]::after { content: ""; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%;
      background: #fff; transition: transform .15s; }
    :is(input, select):disabled { opacity: .45; cursor: default; }
    input[type="checkbox"]:checked { background: var(--accent); }
    input[type="checkbox"]:checked::after { transform: translateX(18px); }
    optgroup { color: var(--muted); font-style: normal; font-weight: 600; }
    option { color: var(--text); }
    select, button.action { flex: none; padding: 7px 14px; border: 0; border-radius: 8px; background: var(--control); color: var(--text);
      font-size: 14px; cursor: pointer; }
    select { max-width: 150px; }
    select:hover, button.action:hover:enabled { background: var(--hover); }
    button.action:disabled { opacity: .55; cursor: default; }
    button.primary { background: var(--accent); color: var(--on-accent); }
    button.primary:hover:enabled { background: color-mix(in srgb, var(--accent) 88%, #000); }
    .close { width: 36px; height: 36px; padding: 8px; border: 0; border-radius: 8px; background: none; color: var(--text); cursor: pointer; }
    .close:hover { background: var(--control); }
    :focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
    .news { width: min(480px, calc(100vw - 32px)); }
    .news header { padding: 24px 28px 8px; }
    .news main { padding: 0 28px 8px; }
    .news h3:first-child { margin-top: 6px; }
    ul { margin: 0; padding: 0; list-style: none; }
    li { padding: 10px 0; color: var(--muted); }
    li b { display: block; color: var(--text); font-size: 15px; font-weight: 600; }
    footer { padding: 14px 28px 24px; }
    footer button.action { width: 100%; padding: 11px; font-weight: 600; }
    .keys { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 24px; margin-top: 8px; }
    .keys div { display: flex; justify-content: space-between; }
    kbd { color: var(--muted); font-size: 13px; }
    @media (max-width: 480px) { .keys { grid-template-columns: 1fr; } }
    @media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
  `;

  let state = null;
  let host, dialog, pastDialog, pastButton, betaButton, gear, restore, updateText, updateButton, cacheText, cacheButton;
  let statusText, news, newsTitle, newsBody;
  let updateBar, updateBarText;
  // Une nouvelle recherche, même ratée, ne doit pas faire disparaître une version déjà prête.
  let readyVersion = '';
  let postponed = '';
  let newsShown = false;
  const controls = {};
  const lines = {};
  const galleries = [];
  let pictureText;
  const hints = {};

  function element(tag, properties = {}, ...children) {
    const e = Object.assign(document.createElement(tag), properties);
    e.append(...children);
    return e;
  }

  function icon(path) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    shape.setAttribute('d', path);
    shape.setAttribute('fill', 'currentColor');
    svg.append(shape);
    return svg;
  }

  /** Montre l'effet tout de suite, sans encore enregistrer. */
  function preview(changes) {
    state.settings = { ...state.settings, ...changes };
    theme.apply(state.settings);
    render();
  }

  function change(key, value) {
    preview({ [key]: value });
    post({ type: 'settings', settings: state.settings });
  }

  function row(tag, title, hint, control) {
    const label = element('span', {}, title);
    const hintElement = element('span', { className: 'hint', textContent: hint ?? '' });
    if (hint !== undefined) label.append(hintElement);
    return [element(tag, { className: 'row' }, label, control), hintElement];
  }

  const CROSS = 'M18.3 5.7 12 12l6.3 6.3-1.4 1.4L10.6 13.4l-6.3 6.3-1.4-1.4L9.2 12 2.9 5.7l1.4-1.4 6.3 6.3 6.3-6.3z';
  let accountList;

  function buildAccount({ id, name, handle }, index, list) {
    const active = id === state.accounts.active;
    const open = element('button', { type: 'button', className: 'action', textContent: active ? 'Ouvert' : 'Ouvrir', disabled: active });
    open.onclick = () => post({ type: 'switch-account', id });
    const buttons = element('span', { className: 'pair' });
    // Le premier compte et celui qui est ouvert ne se retirent pas.
    if (index && !active) {
      const remove = element('button', { type: 'button', className: 'action', textContent: 'Retirer' });
      let sure = 0;
      remove.onclick = () => {
        if (sure) return post({ type: 'remove-account', id });
        remove.textContent = 'Retirer pour de bon ?';
        remove.classList.add('primary');
        sure = setTimeout(() => {
          sure = 0;
          remove.textContent = 'Retirer';
          remove.classList.remove('primary');
        }, 4000);
      };
      buttons.append(remove);
    }
    buttons.append(open);
    return row('div', name || (handle ? `@${handle}` : `Compte ${index + 1}`), handle ? `@${handle}` : 'Pas encore connecté', buttons)[0];
  }

  let shownAccounts = '';
  function renderAccounts() {
    const key = JSON.stringify(state.accounts);
    if (key === shownAccounts) return; // Ne pas annuler une confirmation en cours.
    shownAccounts = key;
    const { list } = state.accounts;
    const add = element('button', { type: 'button', className: 'action', textContent: 'Ajouter', disabled: list.length >= 8 });
    add.onclick = () => post({ type: 'add-account' });
    accountList.replaceChildren(...list.map(buildAccount),
      row('div', 'Autre compte', 'Chacun garde sa connexion. Les messages ne sont signalés que pour le compte ouvert.', add)[0]);
  }

  function buildRow([key, title, hint, options]) {
    if (key === 'accounts') return (accountList = element('div'));
    if (key === 'past') {
      const button = element('button', { type: 'button', className: 'action', textContent: 'Voir' });
      button.onclick = openPast;
      return row('div', 'Vidéos déjà vues', 'Pour les retrouver, les chercher ou les effacer.', button)[0];
    }
    if (key === 'update') {
      updateButton = element('button', { type: 'button', className: 'action' });
      updateButton.onclick = () => post({ type: state.update.state === 'ready' ? 'install-update' : 'check-update' });
      const [line, text] = row('div', `Rust TikTok ${state.version}`, '', updateButton);
      updateText = text;
      updateText.setAttribute('role', 'status');
      return line;
    }
    if (key === 'news') {
      const button = element('button', { type: 'button', className: 'action', textContent: 'Voir' });
      button.onclick = () => {
        dialog.close();
        showNews();
      };
      return row('div', 'Nouveautés', 'Ce que la dernière version a ajouté.', button)[0];
    }
    if (key === 'mini') {
      const button = element('button', { type: 'button', className: 'action', textContent: 'Ouvrir' });
      button.onclick = () => {
        dialog.close();
        post({ type: 'mini' });
      };
      return row('div', 'Mini-fenêtre', 'La vidéo dans un coin de l’écran, par-dessus le reste.', button)[0];
    }
    if (key === 'cache') {
      cacheButton = element('button', { type: 'button', className: 'action', textContent: 'Vider' });
      cacheButton.onclick = () => {
        cacheButton.disabled = true;
        post({ type: 'clear-cache' });
      };
      const [line, text] = row('div', 'Cache', 'Libère de l’espace disque. Tu restes connecté.', cacheButton);
      cacheText = text;
      cacheText.setAttribute('role', 'status');
      return line;
    }
    if (key === 'themes') return buildGallery();
    if (key === 'picture') {
      const input = element('input', { type: 'file', accept: 'image/*', hidden: true });
      const button = element('button', { type: 'button', className: 'action', textContent: 'Choisir' });
      button.onclick = () => input.click();
      input.onchange = async () => {
        const [file] = input.files;
        input.value = '';
        if (!file) return;
        try {
          const data = await preparePicture(file);
          await theme.setPicture(data);
          post({ type: 'set-backdrop', data });
          pictureText.textContent = 'Image enregistrée sur ton PC, jamais envoyée.';
        } catch {
          pictureText.textContent = 'Cette image est illisible. Essaie en JPG ou en PNG.';
        }
      };
      const [line, text] = row('div', 'Ton image', 'Elle reste sur ton PC.', button);
      line.append(input);
      pictureText = text;
      lines.picture = line;
      return line;
    }
    if (key === 'cardTest') {
      const button = element('button', { type: 'button', className: 'action', textContent: 'Tester' });
      const [line, text] = row('div', 'Tester ma carte graphique', 'Mesure le temps de chaque niveau et conseille le meilleur. Lance d’abord une vidéo.', button);
      text.setAttribute('role', 'status');
      button.onclick = async () => {
        button.disabled = true;
        text.textContent = 'Test en cours…';
        const result = await testCard();
        const times = Object.entries(result?.times ?? {}).map(([level, ms]) => `${LEVEL_NAMES[level]} : ${ms.toFixed(1).replace('.', ',')} ms`);
        text.textContent = times.length
          ? `${times.join(' · ')} par image. ${result.advice === 'off' ? 'Mieux vaut laisser le nettoyage désactivé.' : `Niveau conseillé : ${LEVEL_NAMES[result.advice]}.`}`
          : 'Test impossible. Lance une vidéo, puis réessaie.';
        button.disabled = false;
      };
      return line;
    }
    if (key === 'videoStatus') {
      const [line, text] = row('div', 'Vidéo en cours', '', '');
      statusText = text;
      return line;
    }
    let control;
    if (options === 'text') {
      control = element('input', { type: 'text', placeholder: 'foot, #pub, @compte', spellcheck: false });
      control.onchange = () => change(key, control.value.slice(0, 1000));
    } else if (options === 'color') {
      control = element('input', { type: 'color' });
      control.oninput = () => preview({ [key]: control.value });
      control.onchange = () => change(key, control.value);
    } else if (Array.isArray(options)) {
      const [min, max, step] = options;
      control = element('input', { type: 'range', min, max, step });
      control.oninput = () => preview({ [key]: Number(control.value) });
      control.onchange = () => change(key, Number(control.value));
    } else if (options) {
      const list = (entries) => Object.entries(entries).map(([value, name]) => (typeof name === 'string'
        ? new Option(name, value) : element('optgroup', { label: value }, ...list(name))));
      control = element('select', {}, ...list(options));
      control.onchange = () => change(key, typeof state.settings[key] === 'number' ? Number(control.value) : control.value);
    } else {
      control = element('input', { type: 'checkbox' });
      control.setAttribute('role', 'switch');
      control.onchange = () => change(key, control.checked);
    }
    controls[key] = control;
    const dynamic = ['aiClean', 'aiUpscale', 'frameGen'].includes(key);
    const [line, text] = row('label', title, dynamic ? '' : hint || undefined, control);
    if (dynamic) hints[key] = text;
    lines[key] = line;
    return line;
  }

  function buildGallery() {
    const gallery = element('div', { className: 'themes' });
    gallery.setAttribute('role', 'group');
    gallery.setAttribute('aria-label', 'Thème');
    const add = (key, name) => {
      const button = element('button', { type: 'button', className: 'theme' }, element('span'), name);
      button.dataset.theme = key;
      button.onclick = () => change('theme', key);
      gallery.append(button);
    };
    for (const [key, { name }] of Object.entries(THEMES)) add(key, name);
    add('custom', 'Perso');
    galleries.push(gallery);
    return gallery;
  }

  function renderAppearance() {
    const { settings } = state;
    const p = theme.palette() ?? buildPalette(settings);
    // Le panneau suit le thème ; celui d'origine garde ses gris.
    const plain = settings.theme === 'original';
    const mix = (amount) => mixHex(plain ? '#1b1b1d' : p.raised, p.ink, amount);
    const colors = { bg: mix(0), text: p.text, muted: mix(0.62), line: mix(0.08), control: mix(0.11), hover: mix(0.18), off: mix(0.27),
      accent: p.accent, 'on-accent': p.onAccent };
    for (const [name, value] of Object.entries(colors)) host.style.setProperty(`--${name}`, value);
    for (const button of galleries.flatMap((gallery) => [...gallery.children])) {
      const { theme: key } = button.dataset;
      const { background, accent } = key === 'custom' ? { background: settings.customBackground, accent: settings.customAccent } : THEMES[key];
      button.firstChild.style.background = `linear-gradient(135deg, ${background} 58%, ${accent} 58%)`;
      button.setAttribute('aria-pressed', String(settings.theme === key));
    }
    const shown = {
      customBackground: settings.theme === 'custom', customAccent: settings.theme === 'custom',
      picture: settings.backdrop === 'image', backdropBlur: settings.backdrop === 'image',
      backdropDim: settings.backdrop === 'image' || settings.backdrop === 'video', menuTransparency: settings.backdrop !== 'none',
    };
    for (const [key, visible] of Object.entries(shown)) lines[key].hidden = !visible;
  }

  function build() {
    const root = element('div');
    const shadow = root.attachShadow({ mode: 'closed' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS + past.css);
    shadow.adoptedStyleSheets = [sheet];

    gear = element('button', { type: 'button', className: 'gear', title: 'Paramètres de l’app (Ctrl+,)' },
      icon('M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6a.5.5 0 0 0 .1-.7l-2-3.4a.5.5 0 0 0-.6-.2l-2.5 1a7.3 7.3 0 0 0-1.7-1l-.4-2.7a.5.5 0 0 0-.5-.4h-4a.5.5 0 0 0-.5.4L9 5.1a7.3 7.3 0 0 0-1.7 1l-2.5-1a.5.5 0 0 0-.6.2l-2 3.4a.5.5 0 0 0 .1.7L4.5 11a7.6 7.6 0 0 0 0 2l-2.1 1.6a.5.5 0 0 0-.1.7l2 3.4c.1.2.4.3.6.2l2.5-1a7.3 7.3 0 0 0 1.7 1l.4 2.7c0 .2.2.4.5.4h4c.3 0 .5-.2.5-.4l.4-2.7a7.3 7.3 0 0 0 1.7-1l2.5 1c.2.1.5 0 .6-.2l2-3.4a.5.5 0 0 0-.1-.7zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z'));
    gear.setAttribute('aria-label', 'Paramètres de l’app');
    gear.onclick = toggle;

    pastButton = element('button', { type: 'button', className: 'gear past-button', title: 'Vidéos déjà vues (Ctrl+Y)' },
      icon('M13 3a9 9 0 0 0-9 9H1l4 4 4-4H6a7 7 0 1 1 2 4.9l-1.4 1.4A9 9 0 1 0 13 3zM12 7.5v5l4.2 2.5.8-1.3-3.5-2.1V7.5z'));
    pastButton.setAttribute('aria-label', 'Vidéos déjà vues');
    pastButton.onclick = openPast;

    betaButton = element('button', { type: 'button', className: 'gear beta-button', title: 'Essayer la nouvelle interface (bêta)' },
      icon('M11 2.5 13.2 9l6.5 2.2-6.5 2.2L11 20l-2.2-6.6-6.5-2.2L8.8 9zM19 2l.9 2.6 2.6.9-2.6.9L19 9l-.9-2.6-2.6-.9 2.6-.9z'), 'Bêta');
    betaButton.setAttribute('aria-label', 'Essayer la nouvelle interface (bêta)');
    betaButton.onclick = () => change('interface', 'beta');

    restore = element('button', { type: 'button', className: 'gear restore', title: 'Agrandir (Ctrl+D)' },
      icon('M4 4h7v2H7.4l4.3 4.3-1.4 1.4L6 7.4V11H4zM20 20h-7v-2h3.6l-4.3-4.3 1.4-1.4 4.3 4.3V13h2z'));
    restore.setAttribute('aria-label', 'Agrandir la fenêtre');
    restore.onclick = () => post({ type: 'mini' });

    const buildClose = () => {
      const button = element('button', { type: 'button', className: 'close' }, icon(CROSS));
      button.setAttribute('aria-label', 'Fermer');
      button.onclick = () => button.closest('dialog').close();
      return button;
    };

    dialog = element('dialog', {},
      element('header', {}, element('h2', { textContent: 'Paramètres' }), buildClose()),
      element('main', {},
        ...GROUPS.flatMap(([title, rows]) => [element('h3', { textContent: title }), ...rows.map(buildRow)]),
        element('h3', { textContent: 'Raccourcis' }),
        element('div', { className: 'keys' },
          ...SHORTCUTS.map(([key, name]) => element('div', {}, name, element('kbd', { textContent: key }))))));
    dialog.setAttribute('aria-label', 'Paramètres de Rust TikTok');
    dialog.onmousedown = (e) => {
      if (e.target === dialog) dialog.close();
    };

    newsBody = element('div');
    const done = element('button', { type: 'button', className: 'action primary', textContent: 'C’est parti' });
    done.onclick = () => news.close();
    const gallery = element('section', {}, element('h3', { textContent: 'Choisis ton thème' }), buildGallery(), element('h3', { textContent: 'Les nouveautés' }));
    news = element('dialog', { className: 'news' }, element('header', {}, newsTitle = element('h2')), element('main', {}, gallery, newsBody), element('footer', {}, done));
    news.setAttribute('aria-label', 'Nouveautés de Rust TikTok');
    // Fermée par le bouton ou avec Échap : dans les deux cas, on ne la remontre pas.
    news.onclose = () => state.news.unseen && post({ type: 'news-seen' });

    // Reste affichée jusqu'au choix : une pastille ou une bannière passagère se ratent facilement.
    const later = element('button', { type: 'button', className: 'action', textContent: 'Plus tard' });
    later.onclick = () => {
      postponed = readyVersion;
      render();
    };
    const restart = element('button', { type: 'button', className: 'action primary', textContent: 'Redémarrer maintenant' });
    restart.onclick = () => post({ type: 'install-update' });
    updateBar = element('div', { className: 'update', hidden: true }, updateBarText = element('b'), restart, later);
    updateBar.setAttribute('role', 'status');
    pastDialog = past.build({ element, icon, CROSS }, buildClose());
    shadow.append(gear, pastButton, betaButton, restore, updateBar, dialog, news, pastDialog);
    return root;
  }

  function render() {
    if (!state || !document.body) return;
    host ??= build();
    // TikTok peut reconstruire la page : on se remet en place si besoin.
    if (!host.isConnected) document.documentElement.append(host);
    renderAppearance();
    renderAccounts();
    for (const [key, control] of Object.entries(controls)) {
      // Ne pas effacer ce qui est en train d'être tapé.
      if (control.type === 'text' && control.matches(':focus')) continue;
      if (control.type === 'checkbox') control.checked = state.settings[key];
      else control.value = state.settings[key];
    }
    for (const key of ['sharpness', 'vividColors', 'localContrast', 'aiClean', 'aiContent', 'aiMulti', 'aiUpscale', 'frameGen']) controls[key].disabled = !state.settings.enhance;
    const { aiUpscale, aiClean, frameGen } = state.settings;
    for (const key of ['aiContent', 'aiMulti']) controls[key].disabled ||= aiClean === 'off';
    hints.aiClean.textContent = CLEAN_HINTS[aiClean] ?? '';
    hints.aiUpscale.textContent = AI_HINTS[aiUpscale] ?? '';
    hints.frameGen.textContent = FRAME_HINTS[
      { off: 'off', x2: 'low', f60: 'low', x4: 'middle', f90: 'middle', f120: 'middle' }[frameGen] ?? 'high'];
    renderStatus();
    const { state: update, version } = state.update;
    updateText.textContent = {
      idle: '',
      checking: 'Recherche en cours…',
      current: 'Tu as la dernière version.',
      ready: `La version ${version} est prête.`,
      error: 'Recherche impossible. Vérifie ta connexion, puis réessaie.',
    }[update];
    updateButton.textContent = update === 'ready' ? 'Redémarrer et installer' : 'Rechercher';
    updateButton.disabled = update === 'checking';
    updateButton.classList.toggle('primary', update === 'ready');
    gear.classList.toggle('dot', update === 'ready');
    const fullscreen = state.fullscreen || !!document.fullscreenElement;
    const beta = state.settings.interface === 'beta';
    host.classList.toggle('beta', beta);
    host.classList.toggle('plain', !state.settings.homeEffects);
    lines.homeEffects.hidden = !beta;
    // La nouvelle interface a ses propres boutons.
    gear.hidden = fullscreen || state.mini || beta;
    betaButton.hidden = gear.hidden;
    pastButton.hidden = gear.hidden || !state.settings.history;
    for (const button of [gear, pastButton, betaButton]) button.classList.toggle('quiet', state.settings.cleanMode);
    restore.hidden = fullscreen || !state.mini;
    if (update === 'ready') readyVersion = version;
    updateBar.hidden = readyVersion === postponed || fullscreen || state.mini;
    updateBarText.textContent = `Version ${readyVersion} prête`;
    if (state.news.unseen && !newsShown) {
      newsShown = true;
      showNews();
    }
  }

  function renderStatus() {
    if (statusText) statusText.textContent = describeVideo(getVideo());
  }

  function showNews() {
    const { releases } = state.news;
    newsTitle.textContent = `Quoi de neuf dans la ${state.version}`;
    newsBody.replaceChildren(...releases.flatMap(({ version, items }, i) => [
      ...(i ? [element('h3', { textContent: `Version ${version}` })] : []),
      element('ul', {}, ...items.map(([title, text]) => element('li', {}, element('b', { textContent: title }), text[0].toUpperCase() + text.slice(1)))),
    ]));
    news.showModal();
  }

  function openPast() {
    render();
    if (!dialog || news.open) return;
    dialog.close();
    past.open();
  }

  function toggle() {
    render();
    if (!dialog || news.open) return;
    pastDialog.close();
    if (dialog.open) dialog.close();
    else dialog.showModal();
  }

  addEventListener('DOMContentLoaded', render);
  document.addEventListener('fullscreenchange', render);
  setInterval(() => {
    if (host && !host.isConnected) render();
    if (dialog?.open) renderStatus();
  }, 1000);

  return {
    toggle,
    openPast,
    isPastOpen: () => !!pastDialog?.open,
    isOpen: () => !!(dialog?.open || news?.open || pastDialog?.open),
    get: (key) => state?.settings[key],
    set: (key, value) => state && change(key, value),
    isUpdateReady: () => state?.update.state === 'ready',
    isMini: () => !!state?.mini,
    isFullscreen: () => !!state?.fullscreen || !!document.fullscreenElement,
    setState(next) {
      state = next;
      render();
    },
    cacheCleared(ok) {
      if (!cacheText) return;
      cacheText.textContent = ok ? 'Cache vidé.' : 'Impossible de vider le cache.';
      cacheButton.disabled = false;
    },
  };
}
