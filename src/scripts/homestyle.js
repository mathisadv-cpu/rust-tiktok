// Apparence de la nouvelle interface. Tout ce qui bouge sans arrêt ne joue que sur `transform`
// et `opacity`, que la carte graphique anime sans recalculer la page.
const HOME_CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; font-family: var(--font); -webkit-tap-highlight-color: transparent; }
  button, input { font: inherit; color: inherit; }
  button { border: 0; padding: 0; background: none; cursor: pointer; text-align: left; }
  h1, h2, h3, p { margin: 0; }
  svg { display: block; width: 22px; height: 22px; fill: currentColor; }
  img { display: block; }
  [hidden] { display: none !important; }
  :focus-visible { outline: 2px solid var(--b); outline-offset: 3px; }

  .home { position: fixed; inset: 0; z-index: 2147483000; display: grid; grid-template-rows: auto minmax(0, 1fr) auto;
    overflow: hidden; background: var(--bg); color: var(--text); font-size: 14px; line-height: 1.4;
    transition: opacity .38s ease, transform .5s cubic-bezier(.3, 0, .1, 1); }
  .home.away { opacity: 0; transform: scale(1.07); pointer-events: none; }
  .home.coming { opacity: 0; transform: scale(.95); transition: none; }

  /* --- Fond --- */
  .sky { position: absolute; inset: 0; overflow: hidden; }
  .blob { position: absolute; width: 90vmax; height: 90vmax; border-radius: 50%; will-change: transform; }
  .blob:nth-child(1) { left: -38vmax; top: -48vmax; background: radial-gradient(closest-side, color-mix(in srgb, var(--a) 62%, transparent), transparent);
    animation: drift1 19s ease-in-out infinite alternate; }
  .blob:nth-child(2) { right: -40vmax; top: -22vmax; background: radial-gradient(closest-side, color-mix(in srgb, var(--b) 46%, transparent), transparent);
    animation: drift2 23s ease-in-out infinite alternate; }
  .blob:nth-child(3) { left: 8vmax; bottom: -66vmax; background: radial-gradient(closest-side, color-mix(in srgb, color-mix(in srgb, var(--a), var(--b)) 48%, transparent), transparent);
    animation: drift3 27s ease-in-out infinite alternate; }
  @keyframes drift1 { to { transform: translate(24vmax, 16vmax) scale(1.18); } }
  @keyframes drift2 { to { transform: translate(-22vmax, 20vmax) scale(.86); } }
  @keyframes drift3 { to { transform: translate(16vmax, -20vmax) scale(1.2); } }
  .scene { position: absolute; inset: calc(var(--sky-blur) * -2); }
  .scene > * { display: block; width: 100%; height: 100%; object-fit: cover; filter: blur(var(--sky-blur)); }
  .shade { position: absolute; inset: 0; background: var(--bg); opacity: var(--sky-dim); }

  /* --- Verre --- */
  .glass { background: color-mix(in srgb, var(--bg) 42%, color-mix(in srgb, var(--ink) 9%, transparent));
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink) 11%, transparent), inset 0 1px 0 color-mix(in srgb, var(--ink) 14%, transparent); }
  .fx .glass { backdrop-filter: blur(28px) saturate(1.5); }

  /* --- Barre du haut --- */
  .top { position: relative; display: flex; align-items: center; gap: 14px; padding: 18px 22px 12px; }
  .brand { position: relative; margin-right: auto; font-size: 21px; font-weight: 800; letter-spacing: -.5px; white-space: nowrap; }
  .split { position: relative; display: inline-block; }
  .split::before, .split::after { content: attr(data-text); position: absolute; inset: 0; z-index: -1; }
  .split::before { color: var(--b); transform: translate(-1.6px, -1px); }
  .split::after { color: var(--a); transform: translate(1.6px, 1px); }
  .brand { isolation: isolate; }
  .brand:hover .split::before { animation: glitch .45s steps(3) 2; }
  .brand:hover .split::after { animation: glitch .45s steps(3) 2 reverse; }
  @keyframes glitch { 0% { transform: translate(-5px, 1px); } 35% { transform: translate(4px, -2px); } 70% { transform: translate(-3px, 2px); } }
  .tabs { position: relative; display: flex; padding: 4px; border-radius: 999px; }
  .tabs button { position: relative; z-index: 1; padding: 9px 20px; border-radius: 999px; font-weight: 600; color: var(--muted); transition: color .25s; white-space: nowrap; }
  .tabs button:hover, .tabs button[aria-current="true"] { color: var(--text); }
  .tabs i { position: absolute; left: 0; top: 4px; bottom: 4px; width: 1px; border-radius: 999px; transform-origin: left;
    background: color-mix(in srgb, var(--ink) 16%, transparent); transition: transform .45s cubic-bezier(.34, 1.4, .5, 1), width .45s cubic-bezier(.34, 1.4, .5, 1); }
  .tools { display: flex; align-items: center; gap: 8px; margin-left: auto; }
  .find { display: flex; align-items: center; gap: 8px; height: 42px; padding: 0 14px; border-radius: 999px; }
  .find svg { width: 18px; height: 18px; opacity: .7; flex: none; }
  .find input { width: 130px; border: 0; outline: 0; background: none; transition: width .35s cubic-bezier(.3, 0, .1, 1); }
  .find input:focus { width: 210px; }
  .find:focus-within { box-shadow: inset 0 0 0 1.5px var(--b); }
  ::placeholder { color: var(--muted); }
  .round { position: relative; display: grid; place-items: center; flex: none; width: 42px; height: 42px; border-radius: 50%; transition: transform .25s, background .25s; }
  .round:hover { background: color-mix(in srgb, var(--ink) 18%, transparent); transform: translateY(-2px); }
  .round:active { transform: scale(.92); }
  .gear svg { transition: transform .7s cubic-bezier(.3, 0, .1, 1); }
  .gear:hover svg { transform: rotate(120deg); }
  .count { position: absolute; top: -3px; right: -3px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--a); color: var(--on-a);
    font-size: 11px; font-weight: 700; line-height: 18px; text-align: center; box-shadow: 0 0 0 2px var(--bg); animation: pop .4s cubic-bezier(.34, 1.7, .5, 1); }
  .count:empty { min-width: 10px; width: 10px; height: 10px; padding: 0; top: 1px; right: 1px; }
  @keyframes pop { from { transform: scale(0); } }

  /* --- Scène --- */
  .stage { position: relative; display: grid; grid-template-columns: 290px minmax(0, 1fr) 290px; gap: 18px; min-height: 0; padding: 6px 22px 0; }
  .stage.wide { grid-template-columns: minmax(0, 1fr); }
  .stage.wide > .side { display: none; }
  .side { display: flex; flex-direction: column; min-height: 0; border-radius: 24px; overflow: hidden; }
  .side header { display: flex; align-items: center; gap: 9px; padding: 18px 18px 10px; }
  .side h2 { font-size: 16px; font-weight: 700; margin-right: auto; }
  .side .list { flex: 1; min-height: 0; overflow-y: auto; padding: 0 8px 10px; }
  .scroll, .list { scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--ink) 24%, transparent) transparent; }
  .scroll { min-height: 0; overflow: hidden auto; padding: 2px 4px 26px; margin: 0 -4px; }
  .pulse { width: 9px; height: 9px; border-radius: 50%; background: var(--a); position: relative; }
  .pulse::after { content: ""; position: absolute; inset: 0; border-radius: 50%; background: var(--a); animation: wave 1.8s ease-out infinite; }
  @keyframes wave { to { transform: scale(3.2); opacity: 0; } }
  .line { display: flex; align-items: center; gap: 12px; width: 100%; padding: 9px 10px; border-radius: 16px; transition: background .2s, transform .25s; }
  .line:hover { background: color-mix(in srgb, var(--ink) 10%, transparent); transform: translateX(3px); }
  .line > span:not(.face) { flex: 1; min-width: 0; }
  .line b, .line small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .line b { font-weight: 600; }
  .line small { color: var(--muted); font-size: 12.5px; }
  .rank { flex: none; width: 22px; color: var(--muted); font-size: 14px; font-weight: 800; text-align: center; font-variant-numeric: tabular-nums; }
  .rank.first { background: linear-gradient(135deg, var(--a), var(--b)); background-clip: text; color: transparent; font-size: 19px; }
  .post .rank { position: absolute; z-index: 1; top: 4px; right: 12px; width: auto; color: #fff; font-size: 30px; text-shadow: 0 2px 12px rgba(0,0,0,.7); }
  .post .rank.first { background: none; color: var(--a); font-size: 44px; }
  .switch { display: flex; gap: 2px; padding: 3px; border-radius: 999px; background: color-mix(in srgb, var(--ink) 9%, transparent); }
  .switch button { padding: 6px 13px; border-radius: 999px; color: var(--muted); font-size: 13.5px; font-weight: 700; white-space: nowrap; transition: background .25s, color .25s; }
  .switch button:hover { color: var(--text); }
  .switch button[aria-pressed="true"] { background: var(--a); color: var(--on-a); }
  .line.new small { color: var(--text); font-weight: 600; }
  .line em { flex: none; align-self: flex-start; margin-top: 3px; color: var(--muted); font-size: 11.5px; font-style: normal; text-align: right; }
  .line em u { display: block; margin: 4px 0 0 auto; width: fit-content; min-width: 18px; padding: 0 5px; border-radius: 9px; background: var(--a); color: var(--on-a);
    font-size: 11px; font-weight: 700; line-height: 18px; text-align: center; text-decoration: none; }
  .face { position: relative; flex: none; width: 44px; height: 44px; border-radius: 50%; background: color-mix(in srgb, var(--ink) 12%, transparent); }
  .face img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; }
  .face.live::before, .face.story::before { content: ""; position: absolute; inset: -3.5px; border-radius: 50%; padding: 2px;
    background: conic-gradient(var(--a), var(--b), var(--a)); mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); }
  .face.live::before { animation: spin 3.5s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .empty { grid-column: 1 / -1; flex: 1; padding: 26px 16px; color: var(--muted); text-align: center; }
  .empty button { display: block; margin: 14px auto 0; }

  /* --- Accueil --- */
  .hero { position: relative; display: flex; align-items: flex-end; gap: 20px; min-height: 212px; padding: 24px; border-radius: 28px; overflow: hidden; isolation: isolate; }
  .hero .cover { position: absolute; inset: 0; z-index: -2; background: linear-gradient(120deg, color-mix(in srgb, var(--a) 75%, transparent), color-mix(in srgb, var(--b) 60%, transparent)); background-size: 200% 200%;
    animation: sheen 9s ease-in-out infinite alternate; }
  .hero.own .cover { animation: none; }
  @keyframes sheen { to { background-position: 100% 100%; } }
  .hero .cover > * { width: 100%; height: 100%; object-fit: cover; }
  .hero::after { content: ""; position: absolute; inset: 0; z-index: -1; background: linear-gradient(transparent 5%, rgba(0,0,0,.66)); }
  .hero, .hero .ghost { color: #fff; }
  .hero h1 { font-size: clamp(24px, 2.7vw, 38px); font-weight: 800; letter-spacing: -.8px; line-height: 1.12; text-shadow: 0 2px 20px rgba(0,0,0,.45); overflow-wrap: anywhere; }
  .hero p { margin-top: 4px; opacity: .9; text-shadow: 0 1px 8px rgba(0,0,0,.6); overflow-wrap: anywhere; }
  .hero .who { flex: 1; min-width: 0; }
  .stats { display: flex; flex-wrap: wrap; gap: 4px 18px; margin-top: 10px; text-shadow: 0 1px 8px rgba(0,0,0,.6); }
  .stats b { font-size: 17px; font-variant-numeric: tabular-nums; }
  .portrait { position: relative; flex: none; width: 104px; height: 104px; border-radius: 50%; }
  .portrait > :is(img, video) { position: relative; width: 100%; height: 100%; border-radius: 50%; object-fit: cover; background: rgba(0,0,0,.4); }
  .nobody { position: relative; display: grid; place-items: center; width: 100%; height: 100%; border-radius: 50%; background: #26262b; }
  .nobody svg { width: 46%; height: 46%; }
  .portrait[data-frame="ring"]::before { content: ""; position: absolute; inset: -5px; border-radius: 50%; background: conic-gradient(var(--a), var(--b), #fff, var(--a)); animation: spin 5s linear infinite; }
  .portrait[data-frame="glow"]::before { content: ""; position: absolute; inset: -4px; border-radius: 50%; background: var(--a); box-shadow: 0 0 34px 8px var(--a); animation: breathe 2.6s ease-in-out infinite alternate; }
  @keyframes breathe { from { opacity: .45; } to { opacity: 1; } }
  .portrait[data-frame="glitch"]::before, .portrait[data-frame="glitch"]::after { content: ""; position: absolute; inset: 0; border-radius: 50%; background: var(--b); transform: translate(-5px, -3px); animation: glitch 2.8s steps(4) infinite; }
  .portrait[data-frame="glitch"]::after { background: var(--a); transform: translate(5px, 3px); z-index: 0; animation-direction: reverse; }
  .portrait[data-frame="glitch"] > :is(img, video) { z-index: 1; }

  .tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin-top: 16px; }
  .tile { position: relative; display: flex; flex-direction: column; justify-content: space-between; min-height: 124px; padding: 16px; border-radius: 22px; overflow: hidden;
    transform: perspective(700px) rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg)); transition: transform .35s cubic-bezier(.2, .8, .3, 1); }
  .tile:hover { transition-duration: .08s; }
  .tile:active { transform: scale(.96); }
  .tile::before { content: ""; position: absolute; left: var(--x, 50%); top: var(--y, 50%); width: 280px; height: 280px; margin: -140px; border-radius: 50%; opacity: 0; transition: opacity .3s;
    background: radial-gradient(closest-side, color-mix(in srgb, var(--tint, var(--a)) 65%, transparent), transparent); pointer-events: none; }
  .tile:hover::before { opacity: 1; }
  .tile > * { position: relative; }
  .tile .sign { display: grid; place-items: center; width: 42px; height: 42px; border-radius: 14px; color: #fff; background: linear-gradient(135deg, var(--tint, var(--a)), color-mix(in srgb, var(--tint, var(--a)) 55%, #000));
    transition: transform .4s cubic-bezier(.34, 1.7, .5, 1); }
  .tile:hover .sign { transform: scale(1.12) rotate(-7deg); }
  .tile b { display: block; font-size: 16px; font-weight: 700; }
  .tile small { display: block; color: var(--muted); font-size: 12.5px; }
  .tile.main { grid-column: span 2; }
  .tile.main b { font-size: 22px; }

  .title { display: flex; align-items: baseline; gap: 10px; margin: 26px 4px 12px; font-size: 18px; font-weight: 700; }
  .title small { color: var(--muted); font-size: 13px; font-weight: 400; }
  .row { display: flex; gap: 14px; overflow-x: auto; padding: 6px 4px 10px; margin: 0 -4px; scrollbar-width: none; scroll-snap-type: x proximity; }
  .row > * { flex: none; scroll-snap-align: start; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 14px; }
  .grid.big { grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); }
  .row .post { width: 148px; }
  .post { position: relative; display: block; aspect-ratio: 9 / 14; border-radius: 20px; overflow: hidden; color: #fff; background: color-mix(in srgb, var(--ink) 9%, transparent);
    transition: transform .4s cubic-bezier(.2, .9, .3, 1.15), box-shadow .4s; }
  .post:hover { transform: translateY(-6px) scale(1.025); box-shadow: -5px -3px 0 -1px var(--b), 5px 3px 0 -1px var(--a), 0 18px 40px rgba(0,0,0,.4); }
  .post:active { transform: scale(.97); }
  .post img { width: 100%; height: 100%; object-fit: cover; transition: scale .6s; }
  .post:hover img { scale: 1.07; }
  .post > span:not(.tag) { position: absolute; inset: auto 0 0; padding: 44px 12px 11px; background: linear-gradient(transparent, rgba(0,0,0,.82)); font-size: 12.5px; }
  .post :is(b, small) { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .post small { opacity: .8; }
  .post .tag { position: absolute; top: 10px; left: 10px; display: flex; align-items: center; gap: 7px; padding: 4px 10px; border-radius: 999px; background: rgba(0,0,0,.6); font-size: 12px; font-weight: 600; }
  .post .tag .pulse { width: 7px; height: 7px; }
  .pal { display: flex; flex-direction: column; align-items: center; gap: 9px; width: 78px; font-size: 12.5px; text-align: center; transition: transform .3s cubic-bezier(.34, 1.7, .5, 1); }
  .pal:hover { transform: translateY(-4px); }
  .pal .face { width: 62px; height: 62px; }
  .pal > span:last-child { width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .friend { display: flex; align-items: center; gap: 12px; padding: 11px; border-radius: 20px; }
  .friends { display: grid; grid-template-columns: repeat(auto-fill, minmax(225px, 1fr)); gap: 12px; }
  .friend > span { flex: 1; min-width: 0; }
  .friend :is(b, small) { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .friend small { color: var(--muted); font-size: 12.5px; }
  .friend .round { width: 36px; height: 36px; background: color-mix(in srgb, var(--ink) 9%, transparent); }
  .friend .round svg { width: 18px; height: 18px; }
  .wait { position: relative; overflow: hidden; background: color-mix(in srgb, var(--ink) 8%, transparent); }
  .wait::after { content: ""; position: absolute; inset: 0; background: linear-gradient(100deg, transparent 20%, color-mix(in srgb, var(--ink) 13%, transparent), transparent 80%); transform: translateX(-100%); animation: shimmer 1.3s infinite; }
  @keyframes shimmer { to { transform: translateX(100%); } }
  div.wait.bar { height: 62px; margin: 0 4px 8px; border-radius: 16px; }

  /* --- Mon espace --- */
  .studio { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(300px, 1fr); gap: 22px; max-width: 1180px; margin: 0 auto; align-items: start; }
  .studio .hero { min-height: 330px; }
  .studio .portrait { width: 132px; height: 132px; }
  .grid.small { grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); }
  .lists { flex-wrap: wrap; margin: 22px 0 14px; }
  .next { display: flex; justify-content: center; padding: 20px; }
  .next .empty button { margin-top: 10px; }
  .note { margin: 12px 6px; color: var(--muted); font-size: 13px; }
  .form { padding: 8px 20px 18px; border-radius: 26px; }
  .field { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 56px; padding: 8px 0; }
  .field + .field { border-top: 1px solid color-mix(in srgb, var(--ink) 9%, transparent); }
  .field > span:first-child { font-weight: 600; }
  .field small { display: block; color: var(--muted); font-weight: 400; font-size: 12.5px; }
  .field input[type="text"] { width: 190px; padding: 9px 13px; border: 0; border-radius: 12px; background: color-mix(in srgb, var(--ink) 10%, transparent); }
  .field input[type="range"] { width: 150px; accent-color: var(--a); }
  .field input[type="color"] { width: 42px; height: 32px; padding: 0; border: 0; background: none; cursor: pointer; }
  .field input::-webkit-color-swatch-wrapper { padding: 0; }
  .field input::-webkit-color-swatch { border: 1px solid color-mix(in srgb, var(--ink) 30%, transparent); border-radius: 10px; }
  .pair { display: flex; flex: none; gap: 8px; align-items: center; }
  .pill { padding: 9px 16px; border-radius: 999px; background: color-mix(in srgb, var(--ink) 12%, transparent); font-weight: 600; transition: background .2s, transform .2s; white-space: nowrap; }
  .pill:hover { background: color-mix(in srgb, var(--ink) 20%, transparent); transform: translateY(-1px); }
  .pill:active { transform: scale(.95); }
  .pill.strong, .pill[aria-pressed="true"] { background: var(--a); color: var(--on-a); }
  .frames { flex-wrap: wrap; justify-content: flex-end; }
  .frames .pill { padding: 7px 12px; font-size: 13px; }

  .foot { position: relative; display: flex; align-items: center; gap: 14px; padding: 12px 22px 16px; color: var(--muted); font-size: 12.5px; }
  .swap { display: flex; align-items: center; gap: 8px; padding: 8px 15px 8px 11px; border-radius: 999px; color: var(--text); font-weight: 600; transition: transform .25s; }
  .swap:hover { transform: translateY(-2px); }
  .swap svg { width: 18px; height: 18px; }
  .foot .back { margin-left: auto; }

  /* --- Entrées en scène --- */
  .rise { animation: rise .6s cubic-bezier(.2, .9, .25, 1) both; animation-delay: calc(var(--i, 0) * 38ms + 40ms); }
  @keyframes rise { from { opacity: 0; transform: translateY(26px) scale(.97); } }
  .ring { position: fixed; z-index: 2147483001; width: 60px; height: 60px; margin: -30px; border-radius: 50%; border: 3px solid var(--a); pointer-events: none; animation: ring .65s cubic-bezier(.1, .7, .3, 1) both; }
  .ring + .ring { border-color: var(--b); animation-delay: .07s; }
  @keyframes ring { to { transform: scale(34); opacity: 0; } }
  .intro { position: absolute; inset: 0; z-index: 5; display: grid; place-items: center; background: #000; color: #fff; font-size: clamp(38px, 7vw, 92px); font-weight: 900; letter-spacing: -.05em;
    isolation: isolate; animation: curtain .5s .85s ease both; pointer-events: none; }
  .intro .split { animation: introIn .8s cubic-bezier(.2, 1.3, .4, 1) both; }
  .intro .split::before { animation: left .8s cubic-bezier(.2, .9, .3, 1) both; }
  .intro .split::after { animation: right .8s cubic-bezier(.2, .9, .3, 1) both; }
  @keyframes introIn { from { opacity: 0; transform: scale(.72); } }
  @keyframes left { from { transform: translate(-70px, -12px); } to { transform: translate(-4px, -2.5px); } }
  @keyframes right { from { transform: translate(70px, 12px); } to { transform: translate(4px, 2.5px); } }
  @keyframes curtain { to { opacity: 0; transform: scale(1.25); visibility: hidden; } }

  /* --- Barre pendant les vidéos --- */
  .dock { position: fixed; left: 12px; top: 50%; z-index: 2147482000; display: flex; flex-direction: column; gap: 4px; padding: 7px; border-radius: 30px; color: var(--text);
    transform: translateY(-50%); transition: transform .5s cubic-bezier(.3, 1.3, .5, 1), opacity .3s; }
  .dock.away { transform: translate(-90px, -50%); opacity: 0; pointer-events: none; }
  /* Là où TikTok ne laisse pas de place à la barre, elle attend au bord gauche. */
  .edge { position: fixed; left: 0; top: 0; bottom: 0; width: 18px; z-index: 2147481999; }
  .edge::after { content: ""; position: absolute; left: 5px; top: 50%; width: 4px; height: 76px; margin-top: -38px; border-radius: 4px; background: linear-gradient(var(--a), var(--b)); opacity: .75; transition: opacity .3s, transform .3s; }
  .edge.out::after { opacity: 0; transform: translateX(-14px); }
  .rooms { position: fixed; left: 84px; top: 50%; z-index: 2147482000; display: flex; flex-direction: column; width: 290px; max-height: min(620px, 82vh); padding: 14px 8px 8px; border-radius: 26px; color: var(--text);
    transform: translateY(-50%); transition: transform .55s cubic-bezier(.3, 1.2, .5, 1) .05s, opacity .3s; }
  .rooms.away { transform: translate(-400px, -50%); opacity: 0; pointer-events: none; }
  .rooms header { display: flex; align-items: center; gap: 10px; margin: 0 10px 10px; }
  .rooms .list { overflow: hidden auto; }
  .livebar { position: fixed; top: 20px; left: calc(50% - var(--chat, 0px) / 2); z-index: 2147481000; display: flex; gap: 4px; padding: 5px; border-radius: 26px; color: var(--text);
    transform: translateX(-50%); transition: transform .45s cubic-bezier(.3, 1.3, .5, 1), opacity .25s, left .35s; }
  .livebar.away { transform: translate(-50%, -80px); opacity: 0; pointer-events: none; }
  .livebar button { display: flex; align-items: center; gap: 8px; height: 38px; padding: 0 15px; border: 0; border-radius: 20px; background: transparent; color: inherit; font: 600 13px var(--font); cursor: pointer; transition: background .2s, transform .2s; }
  .livebar button:hover { background: color-mix(in srgb, var(--ink) 14%, transparent); transform: translateY(-1px); }
  .livebar button[aria-pressed="false"] { opacity: .55; }
  .livebar svg { width: 18px; height: 18px; fill: currentColor; }
  @media (max-width: 1250px) { .livebar button { padding: 0 10px; font-size: 0; gap: 0; } }
  .dock .round { width: 46px; height: 46px; }
  .dock .round[aria-current="true"] { background: linear-gradient(135deg, var(--a), color-mix(in srgb, var(--a) 55%, var(--b))); color: #fff; }
  .dock .round::after { content: attr(aria-label); position: absolute; left: 58px; padding: 6px 12px; border-radius: 10px; background: #18181b; color: #fff; font-size: 13px; font-weight: 600; white-space: nowrap;
    opacity: 0; transform: translateX(-8px); transition: opacity .15s, transform .2s; pointer-events: none; }
  .dock .round:is(:hover, :focus-visible)::after { opacity: 1; transform: none; }
  .dock hr { width: 26px; height: 1px; margin: 4px auto; border: 0; background: color-mix(in srgb, var(--ink) 18%, transparent); }
  @media (max-height: 700px) { .dock .round { width: 38px; height: 38px; } .dock { gap: 2px; } .dock hr { margin: 2px auto; } }
  @media (max-height: 560px) { .dock .extra { display: none; } }

  @media (max-width: 1180px) {
    .stage { grid-template-columns: 250px minmax(0, 1fr); }
    .stage > .side.right { display: none; }
    .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .tabs button { padding: 9px 14px; }
    .brand { display: none; }
    .tabs { margin-right: auto; }
  }
  @media (max-width: 820px) {
    .top { flex-wrap: wrap; padding: 12px; }
    .stage { grid-template-columns: minmax(0, 1fr); padding: 4px 12px 0; }
    .stage > .side { display: none; }
    .studio { grid-template-columns: minmax(0, 1fr); }
    .hero { flex-wrap: wrap; }
    .find input { width: 90px; }
    .foot span { display: none; }
  }
  .home:not(.fx), .home:not(.fx) *, .home:not(.fx) *::before, .home:not(.fx) *::after { animation-duration: 1ms !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; transition-duration: 1ms !important; }
  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: 1ms !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; transition-duration: 1ms !important; } }
`;

/** Ce qui change dans la page de TikTok elle-même quand la nouvelle interface est active. */
const HOME_PAGE_CSS = `
  html.ttr-beta:not(.ttr-clean) [data-ttr="nav-space"] { width: 84px !important; min-width: 84px !important; flex-basis: 84px !important; }
  html.ttr-beta [data-ttr="nav"] { visibility: hidden !important; }
  html.ttr-beta [data-ttr="nav"] [class*="drawer-enter"] { visibility: visible; left: 84px !important; }
  /* Bulles promotionnelles accrochées au menu de TikTok, qui n'est plus affiché. */
  html.ttr-beta .TUXTooltip-tooltip--primary { display: none !important; }
  html.ttr-beta.ttr-home body > * { visibility: hidden !important; }
  html.ttr-beta.ttr-home body > .ttr-stack { visibility: visible !important; }
  html.ttr-home { overflow: hidden !important; }

  /* --- Lives --- */
  html.ttr-live { background: var(--ttr-live-bg, #08080c) !important; }
  html.ttr-live body, html.ttr-live #tiktok-live-main-container-id > div { background: transparent !important; }
  html.ttr-live [data-ttr="live-nav"] { display: none !important; }
  html.ttr-live .live-room-container { width: 100% !important; }
  html.ttr-live #tiktok-live-main-container-id [class*="min-w-[960px]"] { min-width: 0 !important; }
  html.ttr-live .ttr-ambient { position: fixed; z-index: -1; left: 50%; top: 50%; width: 96px; height: 54px; margin: -27px 0 0 -48px; pointer-events: none;
    filter: blur(7px) saturate(1.5) brightness(.55); transform: scale(calc(max(100vw / 84px, 100vh / 44px))); }
  html:not(.ttr-live) .ttr-ambient { display: none; }
  html.ttr-live [data-e2e="live-room-content"], html.ttr-live [data-e2e="player-area"] .bg-UIPageFlat2 { background: transparent !important; }
  html.ttr-live [data-e2e="player-area"] { border-radius: 26px !important; background: rgba(0, 0, 0, .28) !important; box-shadow: 0 24px 70px rgba(0, 0, 0, .4), inset 0 0 0 1px rgba(255, 255, 255, .07);
    animation: ttr-live-in .7s cubic-bezier(.2, .9, .3, 1) both; }
  html.ttr-live [data-e2e="public-screen-container"] { border-radius: 26px !important; background: var(--ttr-live-glass, rgba(18, 18, 24, .6)) !important; box-shadow: 0 24px 70px rgba(0, 0, 0, .4), inset 0 0 0 1px rgba(255, 255, 255, .08);
    transition: margin-right .45s cubic-bezier(.3, .9, .3, 1), opacity .3s; animation: ttr-chat-in .7s .1s cubic-bezier(.2, .9, .3, 1) backwards; }
  html.ttr-live [data-e2e="public-screen-container"] .bg-UIPageFlat2 { background: transparent !important; }
  /* Dégradés prévus pour un fond uni. */
  html.ttr-live [data-e2e="live-chat-container"] :is(.pointer-events-none.h-40, [class*="w-[92px]"] > .w-56) { display: none !important; }
  html.ttr-live [data-e2e="live-chat-container"] [class*="w-[92px]"] > :not(.w-56) { border-radius: 50%; background: var(--ttr-live-glass) !important; }
  html.ttr-live [data-e2e="chat-message"] { border-radius: 14px; transition: background .2s; }
  html.ttr-live [data-e2e="chat-message"]:hover { background: rgba(127, 127, 127, .16); }
  html.ttr-live.ttr-no-chat [data-e2e="public-screen-container"] { margin-right: calc(-1 * var(--ttr-chat, 315px)) !important; opacity: 0; pointer-events: none; }
  html.ttr-live.ttr-no-chat .live-room-container { overflow: hidden; }
  html.ttr-live.ttr-no-chat [data-e2e="live-content-container"] { flex: 0 0 100% !important; width: 100% !important; max-width: none !important; }
  html.ttr-live [data-e2e="live-second-screen-container"] [class*="h-[100px]"] { display: none !important; }
  html.ttr-live.ttr-no-gifts :is([data-e2e="gift-container"], [data-e2e="gift-tray"], [data-e2e="gift-horizontal-list"]),
  html.ttr-live.ttr-no-gifts [data-e2e="player-area"] > :not([data-e2e="live-room-content"]):has([data-e2e^="gift-"]) { display: none !important; }
  @keyframes ttr-live-in { from { opacity: 0; transform: scale(.97); } }
  @keyframes ttr-chat-in { from { opacity: 0; transform: translateX(40px); } }
  html.ttr-live.ttr-calm [data-e2e] { animation: none !important; transition: none !important; }
  @media (prefers-reduced-motion: reduce) { html.ttr-live [data-e2e] { animation: none !important; transition: none !important; } }

  html.ttr-own-cover [data-e2e="user-page"]::before { filter: none !important; top: 0 !important; left: 0 !important; right: 0 !important; height: 290px !important; clip-path: none !important; }
`;
