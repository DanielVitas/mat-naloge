// Per-problem state in localStorage. Key = `prob-NNN`.
// Stored fields: latex (string), bbox ([x1,y1,x2,y2]), outdated (bool),
//                topics (array of strings), approved_by (string|null).

// ---------------------------------------------------------------------------
// SPA Phase 1: data bootstrap loader.
// ---------------------------------------------------------------------------
// Each page sets window.DATA_URL = "data.<hash>.json". The first init
// function awaits bootstrapData(), which fetches the JSON, sets
// window.PROBLEMS + window.PROBLEMS_LATEX, and resolves a singleton
// promise so subsequent callers reuse the result. Pages that still
// inline PROBLEMS (old behaviour) work too — if PROBLEMS is already
// set and no DATA_URL is given, bootstrapData is a no-op.
// SPA Phase 5: register the service worker for offline + aggressive
// caching. Registered at module-load time on every page so subsequent
// visits become near-instant (all versioned assets + the data bundle
// are served from cache; HTML pages use stale-while-revalidate so
// updates still propagate but the first paint is from cache).
if ('serviceWorker' in navigator) {
  // Defer until after the page settles so the SW registration doesn't
  // compete with the page's own resource loads on first paint.
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((err) => {
      console.warn('service worker registration failed:', err);
    });
  });
}

// ---------------------------------------------------------------------------
// SPA Phase 3: client-side router (soft SPA).
// ---------------------------------------------------------------------------
// Each existing HTML file stays addressable as a direct entry point —
// /search.html, /problem-337.html, etc. still work via GitHub Pages
// and the service worker caches them. What changes: when the user
// clicks a same-origin link, we intercept, fetch the target HTML,
// parse it, swap the .container element in place, and re-run any
// inline page-init scripts. No full reload → no MathJax re-bootstrap,
// no app.js re-execute, no service-worker re-register, no flash of
// blank page. The data bundle stays in memory across navigations.
//
// Each inline script we re-run is wrapped in an IIFE so const/let
// identifiers (e.g. `const PROBLEM = …` on problem pages) don't
// collide with the previous page's. Scripts we DON'T re-run: the
// MathJax config (already loaded), the DATA_URL setter (already set),
// the PROBLEMS_LATEX pre-seed (would clobber the full bundle merged
// in by bootstrapData), and any external <script src> (app.js itself).
let _spaInFlight = null;
async function spaNavigate(url, push = true) {
  let target;
  try { target = new URL(url, window.location.href); } catch (_e) { return false; }
  if (target.origin !== window.location.origin) return false;
  if (target.pathname === window.location.pathname &&
      target.search === window.location.search) {
    if (target.hash) {
      window.location.hash = target.hash;
    }
    return true;
  }
  _spaInFlight = target.href;
  try {
    const resp = await fetch(target.href);
    if (!resp.ok) { window.location.href = target.href; return true; }
    if (_spaInFlight !== target.href) return true;
    const html = await resp.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const newContainer = doc.querySelector('.container');
    const curContainer = document.querySelector('.container');
    if (!newContainer || !curContainer) {
      // Couldn't find the swap target — fall back to a real navigation.
      window.location.href = target.href;
      return true;
    }
    // CRITICAL: snapshot the parsed doc's inline scripts BEFORE the
    // replaceWith. The new container's `<script>initIndexPage();</script>`
    // is implicitly INSIDE .container (no explicit </div> closes the
    // container — the browser auto-closes at </body>). replaceWith() moves
    // newContainer (and its child scripts) out of `doc` into the live
    // document, so by the time we'd query `doc.querySelectorAll(...)`
    // afterward, the body scripts are gone — only the <head> ones remain,
    // and those are all SKIP_PATTERNS-matched. Result: initIndexPage()
    // never executes, leaving the new page completely un-initialised
    // (cards blank, clicks dead). Grabbing the script text first and
    // re-executing it via document.createElement('script') is the only
    // way to make body-positioned init code run on SPA-swap.
    const scriptTexts = Array.from(
      doc.querySelectorAll('script:not([src])')
    ).map(s => (s.textContent || '').trim()).filter(Boolean);
    curContainer.replaceWith(newContainer);
    if (doc.title) document.title = doc.title;
    // ── Sync body classes from the new page. Page-scoped classes
    // (`page-exam`, `page-problem`, etc.) live on the static <body> of
    // each HTML file, and CSS rules like
    //     body.page-exam .finishing-right { display: none; }
    // depend on them. Without this sync, navigating away from a problem
    // page (body had `show-latex`) to Izpit leaves the live body without
    // `page-exam` (so the default-hide rule for the LaTeX pane doesn't
    // apply) AND with the stale `show-latex` — both add up to the LaTeX
    // pane showing on Izpit even though the user toggled it off.
    //
    // We preserve auth/state classes that are JS-managed (set by
    // applySigninState, not by the static HTML), so signing-in survives
    // an SPA swap. Everything else comes from the new doc's <body>.
    const PRESERVE_CLASSES = ['signed-in', 'export-only'];
    const preserved = PRESERVE_CLASSES.filter(c => document.body.classList.contains(c));
    const newBodyClasses = Array.from((doc.body && doc.body.classList) || []);
    document.body.className = '';
    newBodyClasses.forEach(c => document.body.classList.add(c));
    preserved.forEach(c => document.body.classList.add(c));
    // ── Purge body-level overlays that the previous page may have appended
    // ── outside .container. The search/exam pages create a #add-problem-modal
    // ── element (and topic-picker pop-ups) directly on document.body. After
    // ── an SPA swap those DOM nodes persist, and if one is left visible (or
    // ── has stale event listeners that swallow clicks) the new page becomes
    // ── unclickable end-to-end. Just nuke them — the next page will
    // ── recreate whatever it needs lazily.
    document.querySelectorAll(
      'body > #add-problem-modal,' +
      'body > .topic-picker,' +
      'body > .exam-modal,' +
      'body > .crop-modal-backdrop,' +
      'body > [data-spa-overlay]'
    ).forEach(el => el.remove());
    // Also clear any `.modal-open` / `.no-scroll` body classes that a
    // dismissed modal may have left behind.
    document.body.classList.remove('modal-open', 'no-scroll');
    document.body.style.overflow = '';
    // ── MathJax: clear its internal document state so subsequent
    // ── typesetPromise calls on the freshly-swapped container actually
    // ── render math. Without this MathJax keeps a reference to the
    // ── pre-swap document tree and silently no-ops on the new bodies,
    // ── leaving raw `$...$` text in every card.
    try {
      if (window.MathJax && MathJax.startup && MathJax.startup.document) {
        if (typeof MathJax.typesetClear === 'function') MathJax.typesetClear();
        if (typeof MathJax.startup.document.state === 'function') {
          MathJax.startup.document.state(0);
        }
      }
    } catch (_e) { /* best-effort reset, swallow */ }
    // Re-run page-specific inline scripts. Skip anything that's
    // already-running infrastructure on the parent shell.
    const SKIP_PATTERNS = [
      /window\s*\.\s*MathJax\s*=/,           // MathJax config (already loaded)
      /window\s*\.\s*DATA_URL\s*=/,          // already set
      /window\s*\.\s*PROBLEMS_LATEX\s*=/,    // would clobber merged map
      /window\s*\.\s*glueOrphanPunctuation/, // defined globally already
    ];
    for (const txt of scriptTexts) {
      if (SKIP_PATTERNS.some(re => re.test(txt))) continue;
      // IIFE-wrap so `const`/`let` identifiers stay scoped.
      const exec = document.createElement('script');
      exec.textContent = '(function(){\n' + txt + '\n})();';
      document.body.appendChild(exec);
      document.body.removeChild(exec);
    }
    if (push) {
      window.history.pushState({ spaUrl: target.href }, '', target.href);
    }
    // Scroll to top on a real navigation, or to the anchor if any.
    if (target.hash) {
      const el = document.querySelector(target.hash);
      if (el) el.scrollIntoView();
    } else {
      window.scrollTo(0, 0);
    }
    return true;
  } catch (err) {
    console.warn('SPA navigation failed, falling back to reload:', err);
    window.location.href = target.href;
    return true;
  }
}

// Paths that should ALWAYS do a full reload, never SPA-swap. The
// problem-NNN.html pages each have their own inline `const PROBLEM =
// {...}; initProblemPage(PROBLEM);` bootstrap, and that state machine
// is fragile when re-run inside an IIFE on a swapped-in container —
// the new container's textarea/preview/crop-canvas references end up
// pointing to elements that exist but never get populated, leaving
// the page visually empty until a manual reload. Full reload is
// ~12 KB shell + cached data bundle, so the perceived delay is
// negligible and the page lands deterministically every time.
function _isProblemPagePath(pathname) {
  return /\/problems\/\d+\.html?$/.test(pathname);
}

// Intercept clicks on internal links. Skip modifier-clicks (which open
// in new tabs), target="_blank", non-http URLs, and the user's special
// data-no-spa opt-out.
document.addEventListener('click', (e) => {
  if (e.defaultPrevented) return;
  if (e.button !== 0) return;
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest('a[href]');
  if (!a) return;
  if (a.hasAttribute('data-no-spa')) return;
  if (a.target && a.target !== '' && a.target !== '_self') return;
  const href = a.getAttribute('href');
  if (!href) return;
  if (href.startsWith('mailto:') || href.startsWith('tel:') ||
      href.startsWith('javascript:')) return;
  let target;
  try { target = new URL(href, window.location.href); } catch (_e) { return; }
  if (target.origin !== window.location.origin) return;
  // Hash-only clicks: let the browser handle the scroll, no fetch.
  if (target.pathname === window.location.pathname &&
      target.search === window.location.search && target.hash) {
    return;
  }
  // **Problem pages**: always full-reload (never SPA-swap). See
  // _isProblemPagePath for the rationale.
  if (_isProblemPagePath(target.pathname) ||
      _isProblemPagePath(window.location.pathname)) {
    return;  // let the browser navigate normally
  }
  e.preventDefault();
  spaNavigate(target.href);
});

window.addEventListener('popstate', () => {
  spaNavigate(window.location.href, /*push*/ false);
});

window.spaNavigate = spaNavigate;


// SPA Phase 2: split data into meta + lazy bodies. Pages emit
//   window.META_URL   = "meta.<hash>.json"    — slim problem index
//   window.BODIES_URL = "bodies.<hash>.json"  — LaTeX/figure data
// bootstrapData() resolves once META is loaded so the shell + filter
// UI can render immediately on the small metadata payload (~17% of the
// old combined fetch). bootstrapBodies() runs in parallel and is what
// lazy-hydrated cards await before actually rendering their content.
//
// Legacy fallback: if a page emits only window.DATA_URL (combined
// bundle), bootstrapData fetches that and fills both globals from it.
window.__metaPromise   = null;
window.__bodiesPromise = null;

function bootstrapData() {
  if (window.__metaPromise) return window.__metaPromise;
  // Kick off bodies fetch in parallel — we don't await it here, but
  // it's ready by the time the user starts scrolling past the fold.
  bootstrapBodies();
  if (window.META_URL) {
    window.__metaPromise = fetch(window.META_URL, { cache: 'force-cache' })
      .then(r => {
        if (!r.ok) throw new Error('meta fetch failed: ' + r.status);
        return r.json();
      })
      .then(d => {
        window.PROBLEMS = (d && d.problems) || (Array.isArray(d) ? d : []);
        if (!window.PROBLEMS_LATEX) window.PROBLEMS_LATEX = {};
      })
      .catch(err => {
        console.error('meta fetch failed:', err);
        if (!Array.isArray(window.PROBLEMS)) window.PROBLEMS = [];
        if (!window.PROBLEMS_LATEX) window.PROBLEMS_LATEX = {};
      });
  } else if (window.DATA_URL) {
    // Legacy: combined fetch. Sets PROBLEMS + PROBLEMS_LATEX from one
    // file. The bodies promise is treated as already-resolved.
    window.__metaPromise = fetch(window.DATA_URL, { cache: 'force-cache' })
      .then(r => {
        if (!r.ok) throw new Error('data fetch failed: ' + r.status);
        return r.json();
      })
      .then(d => {
        window.PROBLEMS = d.problems || [];
        const existing = window.PROBLEMS_LATEX || {};
        window.PROBLEMS_LATEX = Object.assign({}, d.bodies || {}, existing);
      })
      .catch(err => {
        console.error('data fetch failed:', err);
        if (!Array.isArray(window.PROBLEMS)) window.PROBLEMS = [];
        if (!window.PROBLEMS_LATEX) window.PROBLEMS_LATEX = {};
      });
    // No separate bodies URL → bodies arrive with the combined fetch.
    window.__bodiesPromise = window.__metaPromise;
  } else {
    if (!Array.isArray(window.PROBLEMS)) window.PROBLEMS = [];
    if (!window.PROBLEMS_LATEX) window.PROBLEMS_LATEX = {};
    window.__metaPromise = Promise.resolve();
  }
  return window.__metaPromise;
}

function bootstrapBodies() {
  if (window.__bodiesPromise) return window.__bodiesPromise;
  if (!window.BODIES_URL) {
    // Legacy or no bodies URL → bootstrapData() either fills bodies
    // via the combined fetch or leaves PROBLEMS_LATEX as whatever was
    // pre-seeded.
    window.__bodiesPromise = Promise.resolve();
    return window.__bodiesPromise;
  }
  window.__bodiesPromise = fetch(window.BODIES_URL, { cache: 'force-cache' })
    .then(r => {
      if (!r.ok) throw new Error('bodies fetch failed: ' + r.status);
      return r.json();
    })
    .then(d => {
      // Keep any pre-seeded entry (problem pages inline the current
      // problem's body for fast first paint); fetched bodies fill the
      // rest.
      const existing = window.PROBLEMS_LATEX || {};
      window.PROBLEMS_LATEX = Object.assign({}, d || {}, existing);
      // Notify lazy hydrators that bodies are ready.
      window.dispatchEvent(new CustomEvent('bodies-loaded'));
    })
    .catch(err => {
      console.error('bodies fetch failed:', err);
      if (!window.PROBLEMS_LATEX) window.PROBLEMS_LATEX = {};
    });
  return window.__bodiesPromise;
}

// Master topic vocabulary — the RIC search-tool "Vsebina" hierarchy
// (17 main topics, numbered "N Name"; subtopics "N.M Name"). VR markers
// from the RIC original are stripped (the site has a separate level
// filter); long RIC names are shortened for tag readability. Each
// subtopic's parent main is stored in TOPIC_PARENT and is enforced
// whenever a sub is added (and removed when its parent is removed).
const TOPIC_MAIN = [
  "1 Osnove logike",
  "2 Množice",
  "3 Številske množice",
  "4 Algebrski izrazi, enačbe in neenačbe",
  "5 Potence in koreni",
  "6 Geometrija v ravnini in prostoru",
  "7 Geometrijski liki in telesa",
  "8 Vektorji",
  "9 Koordinatni sistem v ravnini",
  "10 Funkcije",
  "11 Stožnice",
  "12 Zaporedja in vrste",
  "13 Diferencialni račun",
  "14 Integralski račun",
  "15 Kombinatorika",
  "16 Verjetnostni račun",
  "17 Statistika",
];
const TOPIC_PARENT = {
  "1.1 Izjave in povezave":                  "1 Osnove logike",
  "1.2 Sestavljene izjave":                  "1 Osnove logike",
  "2.1 Osnovni pojmi o množicah":            "2 Množice",
  "2.2 Simbolni zapisi":                     "2 Množice",
  "2.3 Vennov diagram":                      "2 Množice",
  "2.4 Presek, unija, razlika, komplement":  "2 Množice",
  "2.5 Potenčna množica":                    "2 Množice",
  "2.6 Kartezični produkt":                  "2 Množice",
  "3.1 Naravna in cela števila":             "3 Številske množice",
  "3.2 Racionalna števila":                  "3 Številske množice",
  "3.3 Realna števila":                      "3 Številske množice",
  "3.4 Kompleksna števila":                  "3 Številske množice",
  "4.1 Računske operacije z izrazi":         "4 Algebrski izrazi, enačbe in neenačbe",
  "4.2 Potenciranje izrazov":                "4 Algebrski izrazi, enačbe in neenačbe",
  "4.3 Razstavljanje izrazov":               "4 Algebrski izrazi, enačbe in neenačbe",
  "4.4 Računanje z ulomki":                  "4 Algebrski izrazi, enačbe in neenačbe",
  "4.5 Enačbe in neenačbe":                  "4 Algebrski izrazi, enačbe in neenačbe",
  "4.6 Linearna enačba":                     "4 Algebrski izrazi, enačbe in neenačbe",
  "4.7 Linearna enačba s parametrom":        "4 Algebrski izrazi, enačbe in neenačbe",
  "4.8 Linearna neenačba":                   "4 Algebrski izrazi, enačbe in neenačbe",
  "5.1 Potence s celim eksponentom":         "5 Potence in koreni",
  "5.2 n-ti koreni":                         "5 Potence in koreni",
  "5.3 Potence z racionalnim eksponentom":   "5 Potence in koreni",
  "5.4 Iracionalne enačbe":                  "5 Potence in koreni",
  "6.1 Točke, premice in krožnice":          "6 Geometrija v ravnini in prostoru",
  "6.2 Razdalja, daljica, simetrala, kot":   "6 Geometrija v ravnini in prostoru",
  "6.3 Vrste kotov":                         "6 Geometrija v ravnini in prostoru",
  "6.4 Trikotnik, večkotnik":                "6 Geometrija v ravnini in prostoru",
  "6.5 Pravokotna projekcija":               "6 Geometrija v ravnini in prostoru",
  "6.6 Središčni in obodni koti":            "6 Geometrija v ravnini in prostoru",
  "6.7 Kot v polkrogu":                      "6 Geometrija v ravnini in prostoru",
  "6.8 Središčni razteg, podobnost":         "6 Geometrija v ravnini in prostoru",
  "6.9 Izreki v pravokotnem trikotniku":     "6 Geometrija v ravnini in prostoru",
  "6.10 Paralelogram, romb, trapez":         "6 Geometrija v ravnini in prostoru",
  "6.11 Kosinusni in sinusni izrek":         "6 Geometrija v ravnini in prostoru",
  "6.12 Premice in ravnine v prostoru":      "6 Geometrija v ravnini in prostoru",
  "7.1 Ploščine likov, Heronova formula":    "7 Geometrijski liki in telesa",
  "7.2 Včrtani in očrtani krog trikotnika":  "7 Geometrijski liki in telesa",
  "7.3 Geometrijska telesa":                 "7 Geometrijski liki in telesa",
  "7.4 Površina in prostornina teles":       "7 Geometrijski liki in telesa",
  "7.5 Vrtenine":                            "7 Geometrijski liki in telesa",
  "7.6 Geometrijski problemi":               "7 Geometrijski liki in telesa",
  "8.1 Seštevanje in množenje s skalarjem":  "8 Vektorji",
  "8.2 Kolinearnost, koplanarnost":          "8 Vektorji",
  "8.3 Razvoj po bazi, pravokotna projekcija": "8 Vektorji",
  "8.4 Linearna kombinacija vektorjev":      "8 Vektorji",
  "8.5 Linearna neodvisnost vektorjev":      "8 Vektorji",
  "8.6 Baza v ravnini in prostoru":          "8 Vektorji",
  "8.7 Koordinatni sistem, krajevni vektor": "8 Vektorji",
  "8.8 Zapis vektorja s komponentami":       "8 Vektorji",
  "8.9 Računanje s komponentami":            "8 Vektorji",
  "8.10 Skalarni produkt, kot, dolžina":     "8 Vektorji",
  "8.11 Vektorji v trikotniku, težišče":     "8 Vektorji",
  "9.1 Množice točk v ravnini":              "9 Koordinatni sistem v ravnini",
  "9.2 Razdalja med točkama":                "9 Koordinatni sistem v ravnini",
  "9.3 Ploščina trikotnika":                 "9 Koordinatni sistem v ravnini",
  "10.1 Definicija funkcije":                "10 Funkcije",
  "10.2 Lastnosti realnih funkcij":          "10 Funkcije",
  "10.3 Kompozitum funkcij":                 "10 Funkcije",
  "10.4 Inverzna funkcija":                  "10 Funkcije",
  "10.5 Transformacije v ravnini":           "10 Funkcije",
  "10.6 Limita funkcije":                    "10 Funkcije",
  "10.7 Posebni primeri limit":              "10 Funkcije",
  "10.8 Zveznost funkcije":                  "10 Funkcije",
  "10.9 Linearna funkcija":                  "10 Funkcije",
  "10.10 Potenčna funkcija":                 "10 Funkcije",
  "10.11 Korenska funkcija":                 "10 Funkcije",
  "10.12 Kvadratna funkcija":                "10 Funkcije",
  "10.13 Eksponentna funkcija":              "10 Funkcije",
  "10.14 Logaritemska funkcija":             "10 Funkcije",
  "10.15 Polinomske funkcije":               "10 Funkcije",
  "10.16 Racionalne funkcije":               "10 Funkcije",
  "10.17 Kotne funkcije":                    "10 Funkcije",
  "11.1 Krivulje II. reda":                  "11 Stožnice",
  "11.2 Krožnica":                           "11 Stožnice",
  "11.3 Elipsa":                             "11 Stožnice",
  "11.4 Hiperbola":                          "11 Stožnice",
  "11.5 Parabola":                           "11 Stožnice",
  "11.6 Premaknjena hiperbola in parabola":  "11 Stožnice",
  "11.7 Tangente stožnic":                   "11 Stožnice",
  "12.1 Definicija zaporedja":               "12 Zaporedja in vrste",
  "12.2 Lastnosti zaporedij":                "12 Zaporedja in vrste",
  "12.3 Aritmetično zaporedje":              "12 Zaporedja in vrste",
  "12.4 Geometrijsko zaporedje":             "12 Zaporedja in vrste",
  "12.5 Vsota členov zaporedja":             "12 Zaporedja in vrste",
  "12.6 Limita zaporedja":                   "12 Zaporedja in vrste",
  "12.7 Vrste":                              "12 Zaporedja in vrste",
  "12.8 Geometrijska vrsta":                 "12 Zaporedja in vrste",
  "12.9 Obrestni račun":                     "12 Zaporedja in vrste",
  "12.10 Anuitete":                          "12 Zaporedja in vrste",
  "13.1 Odvod in geometrijski pomen":        "13 Diferencialni račun",
  "13.2 Pravila za odvajanje":               "13 Diferencialni račun",
  "13.3 Uporaba odvoda":                     "13 Diferencialni račun",
  "13.4 Ekstremi, naraščanje in padanje":    "13 Diferencialni račun",
  "13.5 Drugi odvod":                        "13 Diferencialni račun",
  "13.6 Prevoj, konveksnost in konkavnost":  "13 Diferencialni račun",
  "13.7 Ekstremalni problemi":               "13 Diferencialni račun",
  "14.1 Nedoločeni integral":                "14 Integralski račun",
  "14.2 Lastnosti nedoločenega integrala":   "14 Integralski račun",
  "14.3 Uvedba nove spremenljivke":          "14 Integralski račun",
  "14.4 Integracija per partes":             "14 Integralski račun",
  "14.5 Integracija racionalnih funkcij":    "14 Integralski račun",
  "14.6 Določeni integral":                  "14 Integralski račun",
  "14.7 Lastnosti določenega integrala":     "14 Integralski račun",
  "14.8 Zveza določeni–nedoločeni integral": "14 Integralski račun",
  "14.9 Uporaba določenega integrala":       "14 Integralski račun",
  "15.1 Osnovni izrek kombinatorike":        "15 Kombinatorika",
  "15.2 Pravilo vsote":                      "15 Kombinatorika",
  "15.3 Permutacije":                        "15 Kombinatorika",
  "15.4 Permutacije s ponavljanjem":         "15 Kombinatorika",
  "15.5 Variacije":                          "15 Kombinatorika",
  "15.6 Variacije s ponavljanjem":           "15 Kombinatorika",
  "15.7 Kombinacije":                        "15 Kombinatorika",
  "15.8 Binomski izrek":                     "15 Kombinatorika",
  "16.1 Računanje z dogodki":                "16 Verjetnostni račun",
  "16.2 Verjetnost dogodka":                 "16 Verjetnostni račun",
  "16.3 Nasprotni dogodki, vsota dogodkov":  "16 Verjetnostni račun",
  "16.4 Pogojna verjetnost":                 "16 Verjetnostni račun",
  "16.5 Verjetnost produkta, neodvisnost":   "16 Verjetnostni račun",
  "16.6 Zaporedje neodvisnih poskusov":      "16 Verjetnostni račun",
  "17.1 Prikazovanje podatkov":              "17 Statistika",
  "17.2 Aritmetična sredina, mediana, modus": "17 Statistika",
};
const TOPIC_MAIN_SET = new Set(TOPIC_MAIN);
const ALL_TOPICS = [...TOPIC_MAIN, ...Object.keys(TOPIC_PARENT)];

function isMainTopic(t) { return TOPIC_MAIN_SET.has(t); }
function topicKindClass(t) { return isMainTopic(t) ? 'topic-main' : 'topic-sub'; }

// "N" / "N.M" numeric prefix (RIC numbering: mains "10 Funkcije",
// subs "10.12 Kvadratna funkcija"). After stripping the prefix, also
// trim trailing " funkcija/e", " števila", or " vektorji"
// (e.g. "10.13 Eksponentna funkcija" → "Eksponentna").
const _PREFIX_RE = /^\d+(?:\.\d+)?\s+/;
const _FUNKCIJA_SUFFIX_RE = /\s+funkcij[ae]$/i;
const _STEVILA_SUFFIX_RE  = /\s+števila$/i;
const _VEKTORJI_SUFFIX_RE = /\s+vektorji$/i;
function displayTopicName(t) {
  return (t || '').replace(_PREFIX_RE, '')
                  .replace(_FUNKCIJA_SUFFIX_RE, '')
                  .replace(_STEVILA_SUFFIX_RE, '')
                  .replace(_VEKTORJI_SUFFIX_RE, '');
}

// Group topics so subs sit under their parent main: returns
// [{main, subs:[]}, ...]. Orphan subs (no parent in list) get { main:null }.
function buildTopicGroups(topics) {
  const sorted = sortTopics(topics);
  const groups = [];
  const mainIdx = {};
  for (const t of sorted) {
    if (isMainTopic(t)) {
      mainIdx[t] = groups.length;
      groups.push({ main: t, subs: [] });
    } else {
      const parent = TOPIC_PARENT[t];
      if (parent in mainIdx) {
        groups[mainIdx[parent]].subs.push(t);
      } else {
        groups.push({ main: null, subs: [t] });
      }
    }
  }
  return groups;
}

// Render topic chip groups into a container. Mains become rectangular boxes
// containing their sub pills. When `editable` is true each chip + the main
// label gets a × button. Orphan subs render as bare pills.
function renderTopicChipGroups(container, topics, editable) {
  container.innerHTML = '';
  function makeRemove(t) {
    const x = document.createElement('button');
    x.className = 'topic-remove';
    x.dataset.topic = t;
    x.setAttribute('aria-label', 'remove topic');
    x.textContent = '×';
    return x;
  }
  function makeSubPill(t) {
    const span = document.createElement('span');
    span.className = 'tag topic topic-sub' + (editable ? ' editable' : '');
    span.appendChild(document.createTextNode(displayTopicName(t)));
    if (editable) span.appendChild(makeRemove(t));
    return span;
  }
  for (const g of buildTopicGroups(topics)) {
    if (g.main === null) {
      for (const s of g.subs) container.appendChild(makeSubPill(s));
      continue;
    }
    const div = document.createElement('div');
    div.className = 'topic-group' + (editable ? ' editable' : '');
    const mainSpan = document.createElement('span');
    mainSpan.className = 'topic-group-main';
    const label = displayTopicName(g.main) + (g.subs.length > 0 ? ':' : '');
    mainSpan.appendChild(document.createTextNode(label));
    if (editable) mainSpan.appendChild(makeRemove(g.main));
    div.appendChild(mainSpan);
    for (const s of g.subs) div.appendChild(makeSubPill(s));
    container.appendChild(div);
  }
}

// Sort topics so mains appear in master order, with each main's subs
// immediately following in their declared order.
function sortTopics(topics) {
  const mainIdx = {};
  TOPIC_MAIN.forEach((t, i) => { mainIdx[t] = i; });
  const subList = Object.keys(TOPIC_PARENT);
  const subIdx = {};
  subList.forEach((t, i) => { subIdx[t] = i; });
  const seen = new Set(topics);
  return [...seen].sort((a, b) => {
    const aMain = isMainTopic(a) ? a : TOPIC_PARENT[a];
    const bMain = isMainTopic(b) ? b : TOPIC_PARENT[b];
    const am = mainIdx[aMain] ?? 99;
    const bm = mainIdx[bMain] ?? 99;
    if (am !== bm) return am - bm;
    // same main bucket: main first, then subs by sub-index
    const ai = isMainTopic(a) ? -1 : (subIdx[a] ?? 999);
    const bi = isMainTopic(b) ? -1 : (subIdx[b] ?? 999);
    return ai - bi;
  });
}

// Enforce parent-child constraint: every sub must have its parent.
function ensureParents(topics) {
  const out = new Set(topics);
  for (const t of [...out]) {
    const parent = TOPIC_PARENT[t];
    if (parent) out.add(parent);
  }
  return sortTopics([...out]);
}

// When removing a topic, also drop any of its currently-present children
// (so the "sub always has parent" invariant holds).
function removeTopicWithChildren(topics, toRemove) {
  return topics.filter(t => {
    if (t === toRemove) return false;
    if (TOPIC_PARENT[t] === toRemove) return false;
    return true;
  });
}

// ---------- Exam: selection + exam-list state -----------------------------
// Two browser-local lists, keyed by problem n:
//   exam-selected: Set<number>   (problems the user has gathered)
//   exam-current:  number[]      (the actual draft of the exam)
const SELECTED_KEY = 'exam-selected';
const EXAM_KEY     = 'exam-current';

function getSelected() {
  try {
    const v = JSON.parse(localStorage.getItem(SELECTED_KEY) || '[]');
    return new Set(v.map(Number));
  } catch { return new Set(); }
}
function setSelected(set) {
  localStorage.setItem(SELECTED_KEY, JSON.stringify([...set].map(Number)));
  window.dispatchEvent(new CustomEvent('selection-changed'));
}
function isSelected(n) { return getSelected().has(Number(n)); }
function addSelected(n) { const s = getSelected(); s.add(Number(n)); setSelected(s); }
function removeSelected(n) { const s = getSelected(); s.delete(Number(n)); setSelected(s); }
function toggleSelected(n) { isSelected(n) ? removeSelected(n) : addSelected(n); }

function getExam() {
  try { return JSON.parse(localStorage.getItem(EXAM_KEY) || '[]').map(Number); }
  catch { return []; }
}
function setExam(arr) {
  localStorage.setItem(EXAM_KEY, JSON.stringify(arr.map(Number)));
  window.dispatchEvent(new CustomEvent('exam-changed'));
}

// Top-bar Collection dropdown (folder icon + selected-problem count).
function initCollectionBar() {}

// Bump this number every time the build-side bbox computation changes
// (frame-stripping, header detection, anything that moves the default
// crop). On the very next client visit we wipe every prob-N.bbox(es)
// override out of localStorage so the freshly-rebuilt defaults take
// effect — even on pages where the user previously dragged the crop by
// hand. This lets us re-crop the entire matura corpus and have every
// visitor see the new crops automatically.
const BBOX_MIGRATION_VERSION = 6;
const BBOX_MIGRATION_KEY     = 'bbox-migration-version';

function migrateLocalBboxes() {}

// Drop any topics from localStorage that aren't in the current vocabulary.
// Runs once on init for every prob-N entry so legacy entries (e.g. an old
// "Complex numbers" string) disappear without manual intervention.
function migrateLocalTopics() {}

const GH = {
  owner: 'DanielVitas',
  repo:  'mat-naloge',
  branch: 'main',
  path: 'data.json',
  api() { return `https://api.github.com/repos/${this.owner}/${this.repo}/contents/${this.path}`; },
};


function $(id) { return document.getElementById(id); }
function loadState(id) {
  try { return JSON.parse(localStorage.getItem('prob-' + id) || '{}'); }
  catch { return {}; }
}
function saveState(id, s) {
  localStorage.setItem('prob-' + id, JSON.stringify(s));
}
// Window-global cache so each page sees the same fetched remote data.
let REMOTE_DATA = null;       // {id: {latex, bbox, outdated}, ...}
let REMOTE_DATA_SHA = null;

function getToken() { return localStorage.getItem('gh-token') || ''; }
function setToken(t) {
  if (t) localStorage.setItem('gh-token', t);
  else   localStorage.removeItem('gh-token');
}
function getName() { return localStorage.getItem('gh-name') || ''; }
function setName(n) {
  if (n) localStorage.setItem('gh-name', n);
  else   localStorage.removeItem('gh-name');
}
// Export-only sign-in: user signed in BY NAME only (no GitHub PAT). They
// get all editing features but get an Export (JSON) button instead of Push.
function isExportOnlyMode() { return localStorage.getItem('gh-export-only') === '1'; }
function setExportOnlyMode(on) {
  if (on) localStorage.setItem('gh-export-only', '1');
  else    localStorage.removeItem('gh-export-only');
}
// Anyone is "signed in" if they have a GitHub token OR are in export-only mode
// with a saved name.
function isSignedIn() { return false; }
function setDisplayNamesLocal(map) {
  if (map && Object.keys(map).length) {
    localStorage.setItem('gh-display-names', JSON.stringify(map));
  } else {
    localStorage.removeItem('gh-display-names');
  }
}
function getDisplayNamesRemote() {
  return (REMOTE_DATA && REMOTE_DATA.display_names) || {};
}
// Effective merged map: remote then local-overrides.
function effectiveDisplayNames() {
  return { ...getDisplayNamesRemote(), ...getDisplayNamesLocal() };
}
// Normalize an `approved_by` field to a deduplicated array. Old data
// stored a single login string; new data stores an array. Either shape
// (or null/undefined) is accepted; the return is always a fresh array.
function approverList(approvedBy) {
  if (!approvedBy) return [];
  const arr = Array.isArray(approvedBy) ? approvedBy : [approvedBy];
  const out = [];
  const seen = new Set();
  for (const x of arr) {
    if (typeof x !== 'string') continue;
    const t = x.trim();
    if (!t || seen.has(t)) continue;
    seen.add(t); out.push(t);
  }
  return out;
}

// Look up the display name for a GitHub login; falls back to login itself.
function displayNameFor(login) {
  if (!login) return '';
  const map = effectiveDisplayNames();
  return map[login] || login;
}
function setMyDisplayName(name) {
  const me = getName();
  if (!me) return;
  const local = getDisplayNamesLocal();
  const remote = getDisplayNamesRemote();
  const trimmed = (name || '').trim();
  // If the new name equals the remote value (or is empty and there's no
  // remote value), drop the local override so we don't generate a phantom diff.
  if (trimmed === (remote[me] || '') || (!trimmed && !remote[me])) {
    delete local[me];
  } else {
    local[me] = trimmed;
  }
  setDisplayNamesLocal(local);
}

async function fetchRemoteData() { REMOTE_DATA = {}; return REMOTE_DATA; }

async function fetchRemoteSha() {
  // Use authenticated API to learn the file sha (needed for an update).
  const tok = getToken();
  if (!tok) return null;
  try {
    const r = await fetch(GH.api() + `?ref=${GH.branch}`, {
      headers: { 'Accept': 'application/vnd.github+json',
                 'Authorization': `Bearer ${tok}` },
    });
    if (!r.ok) return null;
    const j = await r.json();
    REMOTE_DATA_SHA = j.sha;
    return j.sha;
  } catch { return null; }
}

// Merge layers: remote -> local. Returns the effective state for problem id.
function effectiveState(id) { return {}; }

// ---------- Approval-only filter for signed-out viewers --------------------
// Signed-out viewers see ONLY problems that have at least one approver, so
// random visitors get a clean "verified" corpus. They can flip a toggle in
// the top-right (next to where the Sign in button used to live) to opt back
// into the full set. Signed-in viewers always see everything — they're the
// curators.
function isApproved(id) {
  const s = effectiveState(id);
  return approverList(s.approved_by).length > 0;
}
// Approval-filter flag — INVERTED from earlier semantics. The default
// (no key set) now means "show everything"; setting the flag opts the
// viewer into the "approved only" filter. We keep the old storage key
// name so existing users who had explicitly toggled "show all" don't
// flip semantics under them — but the toggle button's aria-pressed
// state is now read as "approved-only filter ON" when SHOW_ONLY_APPROVED
// === '1' (a new key), and we leave the old `show-unapproved` key alone.
const SHOW_ONLY_APPROVED_KEY = 'show-only-approved';
function showOnlyApprovedFlag() {
  return localStorage.getItem(SHOW_ONLY_APPROVED_KEY) === '1';
}
function setShowOnlyApprovedFlag(v) {
  if (v) localStorage.setItem(SHOW_ONLY_APPROVED_KEY, '1');
  else   localStorage.removeItem(SHOW_ONLY_APPROVED_KEY);
}
// Legacy aliases so callsites elsewhere that still use the old names
// keep working (e.g. `showUnapprovedFlag()` is true exactly when the
// new filter is OFF, i.e. everything is shown).
function showUnapprovedFlag()      { return !showOnlyApprovedFlag(); }
function setShowUnapprovedFlag(v)  { setShowOnlyApprovedFlag(!v); }
// Effective check used everywhere a card is filtered. Signed-in users
// (either with token OR export-only name) skip the filter entirely;
// signed-out viewers see everything by default and only see the
// approved subset when they've opted in via the toggle.
function shouldShowProblem(id) { return true; }

// Apply the filter to every pre-rendered card on the current page, then
// recompute the visible-count badges on <details> summaries and the page
// tabs. Idempotent — safe to call after every relevant state change
// (sign-in, sign-out, toggle flip, approval-chip click).
function applyApprovalFilter() {}

// Return the effective topics for a problem given build-time defaults.
// Priority: localStorage.topics > remote.topics > meta.topics (defaults).
// Unknown topics (e.g. an outdated id from an old build) are filtered out.
// If filtering empties the override, fall through to defaults so the
// build-time list takes over.
function effectiveTopics(id, defaults) {
  const s = effectiveState(id);
  if (Array.isArray(s.topics)) {
    const known = new Set(ALL_TOPICS);
    const cleaned = s.topics.filter(t => known.has(t));
    if (cleaned.length > 0) return cleaned.slice();
  }
  return Array.isArray(defaults) ? defaults.slice() : [];
}

// Persist a new topics list for a problem to localStorage. Always normalizes
// (auto-includes parent main sections for any sub) and sorts.
function setTopics(id, topics) {
  const s = loadState(id);
  s.topics = ensureParents(topics || []);
  saveState(id, s);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => (
    {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]
  ));
}

// What the user has in localStorage that's different from the remote state.
function pendingChanges() {
  const remote = REMOTE_DATA || {};
  const out = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !k.startsWith('prob-')) continue;
    const id = k.replace('prob-', '');
    let local;
    try { local = JSON.parse(localStorage.getItem(k)); } catch { continue; }
    if (!local) continue;
    const r = remote[id] || {};
    // A local entry is "pending" only if at least one of the fields the user
    // actually touched differs from remote. Fields not present in `local`
    // stay in sync with remote by definition, so we don't compare them.
    // This means toggling a field back to its remote value cancels out the
    // pending-change indicator (e.g. ⚠ → ✓ → no change).
    const norm = {
      latex:       v => JSON.stringify(v),
      bbox:        v => JSON.stringify(v),
      bboxes:      v => JSON.stringify(v || null),
      outdated:    v => JSON.stringify(!!v),
      approved_by: v => JSON.stringify(v || null),
      topics:      v => JSON.stringify(v || null),
      tikz_orig:   v => JSON.stringify(v || null),
      comments:    v => JSON.stringify(v || null),
    };
    let differs = false;
    for (const f of Object.keys(norm)) {
      if (!(f in local)) continue;
      if (norm[f](local[f]) !== norm[f](r[f])) { differs = true; break; }
    }
    if (differs) out[id] = local;
  }
  // Display-name overrides count as pending changes too.
  const localNames  = getDisplayNamesLocal();
  const remoteNames = getDisplayNamesRemote();
  for (const login of Object.keys(localNames)) {
    if (localNames[login] !== (remoteNames[login] || '')) {
      out['__display_name__:' + login] = { display_name: localNames[login] };
    }
  }
  return out;
}

// Export-only mode: dump pendingChanges() to a downloadable JSON file
// that Claude (or a sync script) can apply later. Shape mirrors the
// pendingChanges() output, plus an `author` field with the reviewer name
// so server-side merge knows who made the edits.
function exportChangesAsJSON() {
  const changes = pendingChanges();
  const author  = getName() || 'anonymous';
  const payload = {
    exported_at: new Date().toISOString(),
    author: author,
    changes: changes,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)],
                         { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  a.href = url;
  a.download = `mat-naloge-changes-${author}-${ts}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function pushChanges() {}

// Validate a token by fetching /user; returns the GitHub login on success.
async function fetchGithubLogin(token) {
  try {
    const r = await fetch('https://api.github.com/user', {
      headers: { 'Accept': 'application/vnd.github+json',
                 'Authorization': `Bearer ${token}` },
    });
    if (!r.ok) return null;
    const j = await r.json();
    return j.login || null;
  } catch { return null; }
}

// Always (re)fetch the reviewer name from GitHub /user. This ensures the
// name shown in the UI and used for approvals is the authoritative GitHub
// login, even if a stale value is cached from a previous version of the app.
async function ensureNameFromToken() {}

// Top-left hamburger menu (shared between index and problem pages).
function initMenuBar() {
  const bar = document.getElementById('menu-bar');
  if (!bar) return;
  const btn = bar.querySelector('#menu-btn');
  const dd  = bar.querySelector('#menu-dropdown');
  if (!btn || !dd) return;
  // Mark the menu link that matches the current page so CSS can gray
  // it out + disable pointer events. Per-problem pages (.../problems/N.html)
  // are sub-pages, NOT one of the top-level menu destinations, so no
  // item should be marked current there — all three (Naloge, Iskalnik,
  // Test) remain live affordances.
  (function markCurrent() {
    const path = location.pathname.split('/').pop() || 'index.html';
    const isProblemPage = location.pathname.includes('/problems/');
    bar.querySelectorAll('.menu-link.l1').forEach(a => {
      const href = a.getAttribute('href') || '';
      a.classList.remove('is-current');
      if (a.id === 'menu-signin') return;
      if (isProblemPage) return;            // problem pages: no item current
      if (href === path) a.classList.add('is-current');
    });
  })();
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    dd.hidden = !dd.hidden;
  });
  document.addEventListener('click', (e) => {
    // Don't auto-close the menu while interacting with the sign-in
    // dropdown — the dropdown opens next to the menu item and the user
    // expects both panels to stay visible together.
    if (bar.contains(e.target)) return;
    const signin = document.getElementById('gh-signin-dropdown');
    if (signin && !signin.hidden && signin.contains(e.target)) return;
    dd.hidden = true;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') dd.hidden = true;
  });
  refreshMenuBranches();
  window.addEventListener('hashchange', refreshMenuBranches);

  // Hide-or-show the trailing "Sign in" menu item based on auth state.
  // Clicking it opens the sync bar's existing sign-in dropdown so we don't
  // have to duplicate the token-input UX.
  const signinItem = bar.querySelector('#menu-signin');
  function refreshMenuSignin() {
    if (!signinItem) return;
    // Hide the Prijava menu item when the user is signed in via EITHER
    // a token OR export-only (name) — not just token presence, otherwise
    // the menu still advertises Prijava after a name-only sign-in.
    signinItem.hidden = (typeof isSignedIn === 'function')
      ? isSignedIn()
      : !!getToken();
  }
  refreshMenuSignin();
  window.addEventListener('storage', refreshMenuSignin);
  // Other parts of the app (the sign-in flow in initSyncBar) trigger
  // 'signin-changed' after applying state — keep this menu item in sync.
  window.addEventListener('signin-changed', refreshMenuSignin);
  if (signinItem) {
    signinItem.addEventListener('click', (e) => {
      e.stopPropagation();
      // Anchor the sign-in dropdown to THIS menu item, not its default
      // top-right position. Compute the position from the menu item's
      // bounding rect before we close the menu (otherwise the item is
      // detached from layout and its rect goes to 0,0).
      const rect = signinItem.getBoundingClientRect();
      const dropdown = document.getElementById('gh-signin-dropdown');
      if (dropdown) {
        // Use position: fixed so the dropdown is viewport-anchored and
        // doesn't get clipped by any positioned ancestor. We position
        // it to the right of the menu item, vertically aligned with it.
        // If it would overflow past the viewport's right edge, clamp
        // back so it stays fully on-screen.
        const W = 300;
        let left = rect.right + 8;
        if (left + W + 8 > window.innerWidth) {
          left = Math.max(8, window.innerWidth - W - 8);
        }
        dropdown.style.position = 'fixed';
        dropdown.style.left = left + 'px';
        dropdown.style.top  = rect.top + 'px';
        dropdown.style.right = 'auto';
      }
      // Note: we intentionally do NOT close the hamburger menu here.
      // The dropdown opens next to the menu item, so leaving the menu
      // visible gives a clearer visual anchor.
      const syncBtn = document.getElementById('gh-signin-btn');
      if (syncBtn) syncBtn.click();
    });
  }
  // Expose so the sync bar's refresh() can re-evaluate after sign-in/out.
  window.refreshMenuSignin = refreshMenuSignin;
}

// Show only menu branches that are part of the current context — the URL
// hash on the index/exam pages, or the path of the current problem on a
// problem page (detected via the .menu-current span server-rendered into
// the matching branch).
function refreshMenuBranches() {
  const hash = (location.hash || '').replace('#', '').trim();
  document.querySelectorAll('.menu-bar .menu-branch').forEach(el => {
    const branch = el.dataset.branch;
    let active = false;
    if (hash && (hash === branch || hash.startsWith(branch + '/'))) active = true;
    if (!active && el.querySelector('.menu-current')) active = true;
    if (active) el.dataset.active = 'true';
    else        delete el.dataset.active;
  });
}

// Generic page-level tab switcher. Updates aria/state on .page-tab buttons
// and shows the matching .page-panel section.
function switchTab(name) {
  if (!name) return false;
  // Scope to elements that carry the `data-tab` / `data-panel` attribute
  // so the (separate) browse-mode-tabs — which use `data-mode` — aren't
  // accidentally caught by this selector and have their active state
  // toggled off.
  const tabs   = document.querySelectorAll('.page-tab[data-tab], .exam-tab[data-tab]');
  const panels = document.querySelectorAll('.page-panel[data-panel], .exam-panel[data-panel]');
  let any = false;
  tabs.forEach(t => {
    const matches = t.dataset.tab === name;
    t.classList.toggle('active', matches);
    if (matches) any = true;
  });
  if (!any) return false;
  panels.forEach(p => { p.hidden = p.dataset.panel !== name; });
  return true;
}

// On the index page, if the URL has a hash like #matura, #textbook or
// #matura/2025/spomladanski-rok/or, switch to the matching tab and open
// any nested year/season/level <details>.
function handleSectionHash() {
  const hash = (location.hash || '').replace('#', '').trim();
  if (!hash) return;
  const parts = hash.split('/');
  // First segment also selects the BROWSE MODE so a deep link from a
  // problem page lands the user in the right tab on the Naloge index.
  // `#topic/...`  → by-topic
  // `#matura/...` → by-source (Po letih)
  if (parts[0] === 'ustni') applySuper('ustni');
  if (parts[0] === 'topic' || parts[0] === 'matura' || parts[0] === 'by-topic' || parts[0] === 'by-source') applySuper('matura', { keepMode: true });
  if (parts[0] === 'by-topic' || parts[0] === 'by-source') switchBrowseMode(parts[0]);
  if (parts[0] === 'topic')  switchBrowseMode('by-topic');
  if (parts[0] === 'matura') switchBrowseMode('by-source');
  if (parts[0] === 'zaporedno' && document.body.dataset.super !== 'ustni') switchBrowseMode('zaporedno');
  // First segment selects the tab.
  switchTab(parts[0]);
  // Walk deeper segments to open nested details (year/season/level).
  if (parts.length > 1) {
    const sub = parts.slice();
    let target = null;
    while (sub.length > 1 && !target) {
      const path = sub.join('/');
      target = document.querySelector(`details.collection[data-target="${path}"]`);
      if (!target) sub.pop();
    }
    if (target) {
      let cur = target;
      while (cur) {
        if (cur.tagName === 'DETAILS') cur.open = true;
        cur = cur.parentElement;
      }
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
}

// Switch the top-level Problems-page browse mode (by-source / by-topic /
// by-year). Operates on `.browse-mode-tab` buttons + `.browse-mode-panel`
// sections, scoped to the index page only — separate from `switchTab`
// which targets the Matura/Textbook sub-tabs inside the by-source panel.
function switchBrowseMode(name) {
  if (!name) return false;
  const tabs   = document.querySelectorAll('.browse-mode-tab');
  const panels = document.querySelectorAll('.browse-mode-panel');
  if (!tabs.length) return false;
  let any = false;
  tabs.forEach(t => {
    const matches = t.dataset.mode === name;
    t.classList.toggle('active', matches);
    if (matches) any = true;
  });
  if (!any) return false;
  panels.forEach(p => { p.hidden = p.dataset.mode !== name; });
  return true;
}

// Remember the user's last-selected browse-mode (Year / Topic / All)
// so the Problems page reopens in the same tab on revisits. URL hash
// still wins for deep links — saved state is only consulted when no
// explicit hash is present.
const BROWSE_MODE_KEY = 'problems-browse-mode-v1';
function readSavedBrowseMode() {
  try { return localStorage.getItem(BROWSE_MODE_KEY) || ''; }
  catch { return ''; }
}
function writeSavedBrowseMode(mode) {
  try { localStorage.setItem(BROWSE_MODE_KEY, mode); }
  catch {}
}

function bindBrowseModeTabs(defaultMode) {
  const tabs = document.querySelectorAll('.browse-mode-tab');
  if (!tabs.length) return;
  // Build the valid set from the tabs ACTUALLY present in the DOM, not a
  // hard-coded list. The Year tab used to be in this list but was removed
  // — if a user still has 'by-year' in localStorage, the old code would
  // pick it, call switchBrowseMode('by-year') which finds no matching tab
  // and returns false WITHOUT un-hiding any panel, leaving every section
  // hidden and the whole page empty (= unclickable).
  const valid = new Set();
  tabs.forEach(t => { if (t.dataset.mode) valid.add(t.dataset.mode); });
  tabs.forEach(t => {
    t.addEventListener('click', (e) => {
      e.preventDefault();
      const name = t.dataset.mode;
      if (document.body.dataset.super === 'ustni') return;
      if (switchBrowseMode(name)) {
        // Use hash to deep-link the mode. We don't include source-side
        // sub-tab state here — that's still owned by bindPageTabs.
        history.replaceState(null, '', '#' + name);
        // Persist for the next visit when no hash is supplied.
        if (valid.has(name)) writeSavedBrowseMode(name);
      }
    });
  });
  // Priority: URL hash > localStorage > argument default.
  const initial = (location.hash || '').replace('#', '').split('/')[0];
  const saved   = readSavedBrowseMode();
  const pick = valid.has(initial) ? initial
             : valid.has(saved)   ? saved
             :                      defaultMode;
  // Safety net: if for any reason switchBrowseMode fails on `pick`, retry
  // with the argument default so a stale localStorage / hash value can
  // never leave every panel hidden.
  if (!switchBrowseMode(pick) && pick !== defaultMode) {
    switchBrowseMode(defaultMode);
  }
}

// Wire up tab click → switch + update hash. `defaultName` is used when
// there's no hash on initial load.
function bindPageTabs(defaultName) {
  const tabs = document.querySelectorAll('.page-tab, .exam-tab');
  tabs.forEach(t => {
    t.addEventListener('click', (e) => {
      e.preventDefault();
      const name = t.dataset.tab;
      if (switchTab(name)) {
        // Update hash (without scrolling jump)
        history.replaceState(null, '', '#' + name);
      }
    });
  });
  const initial = (location.hash || '').replace('#', '').split('/')[0];
  // If the hash names a browse-mode (handled separately), switchTab will
  // fail to match and leave every page-tab inactive. Fall back to the
  // default so the inner Matura/Textbook tabs always have one active.
  if (!switchTab(initial)) switchTab(defaultName);
}

// Wire up the GitHub-sync UI block (shared between index and problem pages).
function initSyncBar() {}

// ---------------- LaTeX -> HTML (with TikZ SVG substitution) ---------------
// `hydrateTikz` (default false): pass true when the caller will follow up by
// fetching fresh SVGs from the backend. In that mode we omit the stale
// build-time <img src="…"> placeholder so the user never sees the old image
// flash through during edits. The hydrator either fills the slot from its
// per-index last-render cache (synchronously) or shows a "rendering TikZ…"
// label until the new SVG arrives.
// `tikzOriginals` (optional): array of URLs, the i-th entry is the path to
// the original cropped figure for the i-th tikzpicture block. When set,
// the resulting .tex-tikz div carries a `data-tikz-orig` attribute that
// the per-figure toggle wired by installTikzOrigToggles can swap to.
function latexToHtml(src, problemId, tikzCount, hydrateTikz, tikzOriginals) {
  if (!src) return '';
  const padded = (problemId == null) ? null : String(problemId).padStart(3, '0');
  let tikzIdx = 0;

  const stash = [];
  const stashIt = (s) => { stash.push(s); return `MJXSTASH${stash.length - 1}MJXSTASH`; };

  // Defensive sanitize: strip the optional vertical-spacing argument
  // to a LaTeX line break (`\\[2pt]`, `\\[6pt]`, …). MathJax chokes on
  // this inside `cases`/`align*` — the `[2pt]` gets read as a nested
  // display-math start and leaves the whole math block rendered as raw
  // source. The Python build strips this before emit, but stale state
  // from localStorage or remote data.json (saved before the build-side
  // fix) can still ship the broken form to the renderer, so we re-apply
  // the scrub here. The optional spacing is purely cosmetic — a bare
  // `\\` produces identical math.
  src = src.replace(/\\\\\[\s*\d+(?:\.\d+)?\s*(?:pt|em|ex|cm|mm)\s*\]/g, '\\\\');

  // Never let a line break put a comma/dot/semicolon/colon at the start
  // of the next line. Replace the space (or other whitespace) that
  // precedes one with a non-breaking space.
  src = src.replace(/[ \t]+([,.;:!?])/g, ' $1');
  src = src.replace(/\$\$([\s\S]+?)\$\$/g, (_, i) => stashIt('$$' + i + '$$'));
  src = src.replace(/\$([^\$\n]+?)\$/g,    (_, i) => stashIt('$'  + i + '$'));
  src = src.replace(/\\\[([\s\S]+?)\\\]/g, (_, i) => stashIt('\\[' + i + '\\]'));
  src = src.replace(/\\begin\{align\*?\}([\s\S]*?)\\end\{align\*?\}/g,
    (_, i) => stashIt('$$\\begin{aligned}' + i + '\\end{aligned}$$'));

  // Per-figure "show original instead of TikZ render" state for THIS
  // problem, keyed by 1-indexed figure number. Stored under prob-N
  // localStorage by the toggle button on the problem page; also
  // persisted to data.json via pendingChanges.
  const tikzOrigState = (problemId != null
                         ? (effectiveState(problemId).tikz_orig || {})
                         : {});
  src = src.replace(/\\begin\{tikzpicture\}[\s\S]*?\\end\{tikzpicture\}/g, (match) => {
    tikzIdx++;
    // Encode the source so the live-preview hydrator can ship it to the
    // pdflatex backend on demand. encodeURIComponent keeps this UTF-8 safe
    // and embeddable as an attribute value.
    const enc = encodeURIComponent(match);
    const origUrl = (tikzOriginals && tikzOriginals[tikzIdx - 1]) || '';
    const showOrig = !!(origUrl && tikzOrigState[tikzIdx]);
    let initial;
    if (showOrig) {
      // User toggled THIS figure to its original cropped image. The
      // hydrator skips elements with .using-orig and the toggle button
      // shows the "TikZ render" label.
      initial = `<img class="tikz-orig-img" src="${origUrl}" alt="original figure ${tikzIdx}">`;
    } else if (hydrateTikz) {
      // Hydrator will replace this synchronously (from cache / lastSvg) or
      // asynchronously (from the backend). Showing the build-time SVG here
      // would just flash the *previous* render before the new one arrives.
      initial = `<span class="tikz-loading">rendering TikZ…</span>`;
    } else if (padded && tikzIdx <= (tikzCount || 0)) {
      const url = `tikz/prob-${padded}-fig${tikzIdx}.svg`;
      initial = `<img src="${url}" alt="TikZ figure ${tikzIdx}">`;
    } else {
      initial = `<span class="tikz-loading">rendering TikZ…</span>`;
    }
    const origAttr = origUrl ? ` data-tikz-orig="${origUrl}"` : '';
    // Optional size marker inside the TikZ source: `% @size w=0.42 x=0.31`
    // = figure width and left offset as fractions of the text-column width
    // of the original exam page. Figures carrying it are shown at the same
    // relative size and horizontal position as in the original.
    const sz = match.match(/%\s*@size\s+w=([\d.]+)\s+x=([\d.]+)/);
    const sizeAttr = sz
      ? ` style="--fig-w:${(Math.min(1, +sz[1]) * 100).toFixed(1)}%;--fig-x:${(Math.max(0, Math.min(1 - Math.min(1, +sz[1]), +sz[2])) * 100).toFixed(1)}%"`
      : '';
    const cls = 'tex-tikz' + (showOrig ? ' using-orig' : '') + (sz ? ' tex-tikz-sized' : '');
    return `<div class="${cls}" data-tikz-idx="${tikzIdx}" data-tikz-src="${enc}"${origAttr}${sizeAttr}>${initial}</div>`;
  });

  // Track the most-recent \arraystretch value so a fill-in table (e.g.
  // \renewcommand{\arraystretch}{1.6}\begin{tabular}...) gets tall rows
  // with writing space; reset to 1 after each tabular block consumes it.
  // The combined alternation lets us strip the renewcommand AND apply its
  // value to the next tabular block in a single pass.
  {
    let pendingStretch = 1.0;
    src = src.replace(
      // The tabular spec can contain nested braces (`p{8cm}`, `m{5cm}`,
      // `b{3cm}`), so use a balanced-brace pattern instead of `[^}]+`.
      // Without this, the spec capture stops at the first `}` and the
      // remainder of the spec (e.g. `|c|c|}`) leaks into the rendered
      // body as literal text.
      /\\renewcommand\{\\arraystretch\}\{(\d+\.?\d*)\}|\\begin\{tabular\}\{((?:[^{}]|\{[^{}]*\})*)\}([\s\S]*?)\\end\{tabular\}/g,
      (_, stretchVal, _spec, body) => {
        if (stretchVal !== undefined) {
          pendingStretch = parseFloat(stretchVal) || 1.0;
          return '';
        }
        const stretch = pendingStretch;
        pendingStretch = 1.0;
        // Horizontal rules: hl[i] = a \hline stands above row i (hl[n] = below the
        // last row). Rows without a rule between them are drawn without one.
        const hl = [];
        const dbl = [];   // dbl[i] = a double rule (\hline\hline) stands above row i
        {
          const segs = body.split(/\\\\/);
          let k = 0;
          segs.forEach(seg => {
            const t = seg.trim();
            const lead = /^\\hline/.test(t);
            const rest = t.replace(/\\hline/g, '').trim();
            if (/^\\hline\s*\\hline/.test(t)) dbl[k] = true;
            if (rest) { hl[k] = lead; k++; } else if (lead) { hl[k] = true; }
          });
          if (hl[k] === undefined) hl[k] = false;
          for (let i = 0; i < k; i++) if (hl[i] === undefined) hl[i] = false;
        }
        body = body.replace(/\\hline/g, '');
        const rows = body.split(/\\\\/).map(r => r.trim()).filter(Boolean);
        const fillin = stretch >= 1.5;
        // Respect the LaTeX column-spec: only show cell borders when the
        // spec contains `|` (e.g. `|c|c|`). Specs without bars (e.g.
        // `ccc`) render borderless, matching the source.
        const hasBorders = _spec && _spec.indexOf('|') !== -1;
        let cls = 'tex-tabular' + (fillin ? ' tex-tabular-fillin' : '');
        if (!hasBorders) cls += ' tex-tabular-borderless';
        if (hasBorders && hl.slice(1, -1).some(v => v === false) && stretch === 1.0) cls += ' tex-tabular-compact';
        const style = (stretch !== 1.0)
          ? ` style="--stretch:${stretch}"`
          : '';
        // Parse the column spec to extract per-column metadata:
        //   `p{8cm}` → fixed-width paragraph column (wraps text)
        //   `m{5cm}`, `b{3cm}` → vertically-aligned paragraph columns
        //   plain `c`, `l`, `r` → unconstrained widths
        // We strip pipes (border-tracking is already handled above).
        const colSpec = (_spec || '').replace(/\|/g, '');
        const colMeta = [];
        {
          // Capture an optional >{\centering\arraybackslash} / >{\raggedleft…}
          // prefix per column so centered p-columns honour their alignment.
          const re = /(?:>\{([^}]*)\})?\s*(?:([pmb])\{([^}]+)\}|([clr]))/g;
          let mm;
          while ((mm = re.exec(colSpec)) !== null) {
            const pre = mm[1] || '';
            const palign = /\\centering/.test(pre) ? 'center'
                         : /\\raggedleft/.test(pre) ? 'right' : null;
            if (mm[2]) {
              colMeta.push({ kind: mm[2], width: mm[3], align: palign || 'left' });
            } else {
              const k = mm[4];
              colMeta.push({ kind: k, width: null,
                align: palign || (k === 'c' ? 'center' : k === 'r' ? 'right' : 'left') });
            }
          }
        }
        // Per-boundary vertical bars: bars[k] = a `|` exists before column k
        // (bars[0] = left edge, bars[ncol] = right edge). Lets a colspec like
        // `|c|ccc|` keep the line after col 1 but drop the lines between options.
        const bars = [];
        {
          let pend = false;
          const re2 = /\||(?:>\{[^}]*\}\s*)?(?:[pmb]\{[^}]+\}|[clr])/g;
          let mm2;
          while ((mm2 = re2.exec(_spec || '')) !== null) {
            if (mm2[0] === '|') pend = true;
            else { bars.push(pend); pend = false; }
          }
          bars.push(pend);
        }
        // Proportional full-width: if every column is p{...cm}, convert the
        // fixed widths to percentages of their sum so the table fills the
        // panel at the original's column proportions (with table-layout:fixed).
        let pct = null;
        if (colMeta.length && colMeta.every(m => (m.kind === 'p' || m.kind === 'm') && m.width && /cm$/.test(m.width))) {
          const cms = colMeta.map(m => parseFloat(m.width));
          const tot = cms.reduce((a, b) => a + b, 0) || 1;
          // Only go full-width when the widths sum to near a full text line
          // (~13cm+). Small totals are compact data tables → keep absolute cm.
          if (tot >= 13) {
            pct = cms.map(c => +(c / tot * 100).toFixed(2));
            cls += ' tex-tabular-prop';
          }
        }
        // Fractional widths: every column `p{0.3\textwidth}` / `m{0.5\linewidth}`
        // → the table is as wide as the sum of the fractions of its container
        // (the text column or a minipage) and the columns split it in proportion.
        const fracW = (w) => { const fm = /^([\d.]*)\\(?:text|line)width$/.exec((w || '').trim()); return fm ? parseFloat(fm[1] || '1') : null; };
        let frac = null, fracTot = 0;
        if (colMeta.length && colMeta.every(m => m.width && fracW(m.width) !== null)) {
          frac = colMeta.map(m => fracW(m.width));
          fracTot = frac.reduce((a, c) => a + c, 0) || 1;
          cls += ' tex-tabular-frac';
          cls = cls.replace(' tex-tabular-fillin', '');
        }
        const styleAll = (() => {
          const parts = [];
          if (stretch !== 1.0 || frac) parts.push(`--stretch:${stretch}`);
          if (frac) parts.push(`width:${Math.min(100, fracTot * 100).toFixed(2)}%`);
          return parts.length ? ` style="${parts.join(';')}"` : '';
        })();
        // Header row = first row whose cells are bold (\textbf): rendered
        // compact while the answer rows below stay tall for fill-in.
        const headerRow = (!frac && /\\textbf/.test(rows[0] || '')) ? 0 : -1;
        const out = [`<table class="${cls}"${styleAll}>`];
        rows.forEach((r, ri) => {
          // A strut at the start of a row sets the row's height (so wrapped text
          // in a tall row stays one block instead of a tall first line).
          let rowH = null;
          r = r.replace(/^\\rule\[-?[\d.]+em\]\{0pt\}\{([\d.]+)em\}/, (_m, h) => { rowH = h; return ''; });
          if (!rowH && frac) r = r.replace(/\\rule\{0pt\}\{([\d.]+)em\}/, (_m, h) => { rowH = h; return ''; });
          const cells = r.split('&').map(c => c.trim());
          // Recognise `\multicolumn{N}{spec}{content}` cells and emit
          // them as <td colspan="N">content</td>. Without this the cell
          // renders verbatim as raw LaTeX in the rendered HTML.
          let colIdx = 0;
          out.push('<tr' + (ri === headerRow ? ' class="tex-row-head"' : '') + '>' + cells.map((c) => {
            const mc = c.match(/^\\multicolumn\{(\d+)\}\{([^{}]*)\}\{(.*)\}$/);
            const span = mc ? parseInt(mc[1], 10) : 1;
            const startCol = colIdx;
            colIdx += span;
            const styles = [];
            if (rowH) styles.push('height:calc(' + (parseFloat(rowH) + 0.2).toFixed(2) + 'em - 1px)');
            // Per-boundary vertical rules: drop a cell's left/right border
            // where the colspec has no `|` at that edge (bars[]). Lets
            // `|c|ccc|` keep the line after col 1 but none between options.
            if (hasBorders) {
              if (bars[startCol] === false) styles.push('border-left:none');
              if (bars[startCol + span] === false) styles.push('border-right:none');
              if (hl[ri] === false) styles.push('border-top:none');
              if (dbl[ri]) styles.push('border-top:3px double #333');
              if (hl[ri + 1] === false) styles.push('border-bottom:none');
            }
            if (mc) {
              const mal = /c/.test(mc[2]) ? 'center' : /r/.test(mc[2]) ? 'right' : null;
              if (mal) styles.push('text-align:' + mal);
              styles.push('vertical-align:middle');
              const sa = styles.length ? ` style="${styles.join(';')}"` : '';
              return `<td colspan="${mc[1]}"${sa}>${mc[3]}</td>`;
            }
            // `\centering` is a column-level alignment directive in real
            // LaTeX (used like `>{\centering\arraybackslash}p{w}`). When
            // a transcript writes it directly inside a cell we strip the
            // token and apply text-align:center to that cell instead.
            let centered = false;
            const cleaned = c.replace(/\\centering\s*\\arraybackslash\s*/g, '')
                             .replace(/\\centering\s*/g, () => { centered = true; return ''; })
                             .trim();
            const meta = colMeta[startCol];
            if (meta && (meta.kind === 'p' || meta.kind === 'm') && meta.width) {
              // Paragraph column. In proportional mode the % fills the panel
              // while min-width keeps the column from collapsing or squishing
              // its content (the .tex-tabular-scroll wrapper handles overflow).
              if (frac) { styles.push(`width:${(frac[startCol] / fracTot * 100).toFixed(2)}%`); }
              else if (pct) { styles.push(`width:${pct[startCol]}%`); styles.push(`min-width:${meta.width}`); }
              else { styles.push(`width:${meta.width}`); }
              styles.push('white-space:normal');
            }
            // `m{w}` = vertically centred paragraph column (array package).
            if (meta && meta.kind === 'm') styles.push('vertical-align:middle');
            if (frac && meta && meta.kind === 'p') styles.push('vertical-align:top');
            // Keep a label + its write-in box on one line (e.g. `d=` box in
            // #267) — don't let the box wrap below the label when the table
            // is squeezed. The cell auto-expands to fit them side by side.
            if (/\\ansbox/.test(cleaned)) styles.push('white-space:nowrap');
            const align = centered ? 'center' : (meta && meta.align);
            if (align && align !== 'left') styles.push('text-align:' + align);
            const styleAttr = styles.length ? ` style="${styles.join(';')}"` : '';
            return `<td${styleAttr}>${cleaned}</td>`;
          }).join('') + '</tr>');
        });
        out.push('</table>');
        // Wrap in a horizontal-scroll container so tables wider than
        // the problem panel get a scroll bar instead of overflowing the
        // surrounding chrome.
        return `<div class="tex-tabular-scroll">${out.join('')}</div>`;
      });
  }

  // `\hspace*{0.06\textwidth}` directly before a tabular = left offset of the table.
  src = src.replace(/\\hspace\*?\{([\d.]+)\\textwidth\}\s*<div class="tex-tabular-scroll">/g,
    (_, f) => `<div class="tex-tabular-scroll tex-tabx" style="--tabx:${(parseFloat(f) * 100).toFixed(2)}%">`);

  // Shared handler for itemize / enumerate (the only difference is the
  // wrapping element, <ul> vs <ol>). Without an enumerate branch the
  // `\begin{enumerate} ... \end{enumerate}` blocks leak through as raw
  // LaTeX (broke e.g. problem 347).
  const _listHandler = (tag) => (_, _opt, body) => {
      // Split on \item, accepting (a) plain \item followed by whitespace,
      // (b) \item[label]... with no whitespace, and (c) \item[label] with
      // whitespace after. The bracketed label, if present, becomes the
      // visible item prefix (rendered bold so a)/b)/c) markers stand out).
      // Tolerate one level of balanced {} inside the label (e.g.
      // \textbf{a)} ).
      const itemRe = /\\item(?:\[((?:[^\[\]{}]|\{[^{}]*\})*)\])?\s*/g;
      const matches = [];
      let mm;
      while ((mm = itemRe.exec(body)) !== null) {
        matches.push({ start: mm.index, end: mm.index + mm[0].length, label: mm[1] || '', bare: /^\\item\[\]/.test(mm[0]) });
      }
      const items = [];
      for (let i = 0; i < matches.length; i++) {
        const a = matches[i];
        const b = (i + 1 < matches.length) ? matches[i + 1].start : body.length;
        const content = body.slice(a.end, b).trim();
        if (!content && !a.label) continue;
        // `\item[]` = explicitly unlabelled item: no bullet / number, no hanging indent.
        const prefix = a.label
          ? `<span class="tex-item-label${a.label.replace(/<[^>]*>|\\[a-z]+|[{}$]/g, '').length <= 2 ? ' tex-item-short' : ''}">${a.label}</span> `
          : (a.bare ? '<span class="tex-item-label tex-item-nolabel"></span>' : '');
        items.push(prefix + content);
      }
      const cls = (tag === 'ol') ? 'tex-list tex-list-ordered' : 'tex-list';
      return `<${tag} class="${cls}">` + items.map(i => `<li>${i}</li>`).join('') + `</${tag}>`;
    };

  src = src.replace(/\\begin\{itemize\}(\[[^\]]*\])?([\s\S]*?)\\end\{itemize\}/g, _listHandler('ul'));
  src = src.replace(/\\begin\{enumerate\}(\[[^\]]*\])?([\s\S]*?)\\end\{enumerate\}/g, _listHandler('ol'));

  src = src.replace(/\\begin\{center\}([\s\S]*?)\\end\{center\}/g,
    (_, inner) => `<div class="tex-center">${inner.trim()}</div>`);

  // flushleft / flushright — left/right-aligned blocks. `\\` row
  // separators inside them (answer-line lists like "α = ___") become
  // <br> line breaks; MathJax would otherwise choke on `\\` outside
  // cases/align (and the env name would show up as literal text).
  src = src.replace(/\\begin\{flushleft\}([\s\S]*?)\\end\{flushleft\}/g,
    (_, inner) => `<div class="tex-flushleft">${inner.trim().replace(/\\\\/g, '<br>')}</div>`);
  src = src.replace(/\\begin\{flushright\}([\s\S]*?)\\end\{flushright\}/g,
    (_, inner) => `<div class="tex-flushright">${inner.trim().replace(/\\\\/g, '<br>')}</div>`);

  // minipage — consecutive `\begin{minipage}[t]{0.45\textwidth}…\end{minipage}`
  // blocks sit side by side (text beside a figure, figure beside a table),
  // each as wide as its fraction of the text width; [t]/[c]/[b] = vertical
  // alignment of the row.
  // A problem with two or more figures (figure grids, figures side by side
  // with labels / answer lines): its figures are drawn without the card
  // frame, as on the exam sheet.
  if ((src.match(/data-tikz-idx=/g) || []).length >= 2) src = src.replace(/<div class="tex-tikz/g, '<div class="tex-tikz tex-tikz-plain');
  src = src.replace(/(?:\\begin\{minipage\}(?:\[[tcb]\])?\{[^{}]*\}[\s\S]*?\\end\{minipage\}[ \t]*(?:\\hfill)?[ \t]*%?[ \t]*\n?)+/g, (run) => {
    const cells = [];
    const re = /\\begin\{minipage\}(?:\[([tcb])\])?\{([\d.]*)\\(?:text|line)width\}([\s\S]*?)\\end\{minipage\}/g;
    let m, al = 't';
    while ((m = re.exec(run)) !== null) {
      al = m[1] || 'c';
      const w = (parseFloat(m[2] || '1') * 100).toFixed(1);
      const inner = m[3].trim().split(/\n{2,}/).map(p => p.trim()).filter(Boolean)
        .map(p => /^<(div|table|ul|ol|p)\b/i.test(p) ? p : `<p>${p}</p>`).join('\n');
      cells.push(`<div class="tex-mp" style="width:${w}%">${inner}</div>`);
    }
    return `<div class="tex-cols tex-cols-${al}">${cells.join('')}</div>\n\n`;
  });

  // \namigsplit{<left>}{<right>}  -> two-column dashed "Namig:" callout
  // (the textbook scans put a stacked proportion on the left and the
  // resolved formula on the right). Allows two levels of brace nesting.
  {
    const BAL = '(?:[^{}]|\\{(?:[^{}]|\\{[^{}]*\\})*\\})*';
    src = src.replace(new RegExp('\\\\namigsplit\\{(' + BAL + ')\\}\\s*\\{(' + BAL + ')\\}', 'g'),
      (_, l, r) =>
        `<div class="tex-namig tex-namig-split">` +
          `<span class="tex-namig-label">Namig:</span>` +
          `<div class="tex-namig-left">${l}</div>` +
          `<div class="tex-namig-right">${r}</div>` +
        `</div>`);
    src = src.replace(new RegExp('\\\\namig\\{(' + BAL + ')\\}', 'g'),
      (_, c) =>
        `<div class="tex-namig">` +
          `<span class="tex-namig-label">Namig:</span> ${c}` +
        `</div>`);
  }
  src = src.replace(/\\textbf\{([^{}]*)\}/g, '<strong>$1</strong>');
  // {\Large ...} / {\large ...} — larger text (e.g. a worked-example letter in a table).
  src = src.replace(/\{\\Large\s*([^{}]*)\}/g, '<span style="font-size:1.4em">$1</span>');
  src = src.replace(/\{\\large\s*([^{}]*)\}/g, '<span style="font-size:1.2em">$1</span>');
  src = src.replace(/\{\\small\s*([^{}]*)\}/g, '<span style="font-size:0.88em">$1</span>');
  src = src.replace(/\\textit\{([^{}]*)\}/g, '<em>$1</em>');
  src = src.replace(/\\emph\{([^{}]*)\}/g, '<em>$1</em>');
  src = src.replace(/\\textnormal\{([^{}]*)\}/g, '$1');
  src = src.replace(/\\fbox\{([^{}]*)\}/g, '<span class="tex-fbox">$1</span>');
  // \ansbox{W}{H} — an empty write-in answer box W×H cm (matches the blank
  // rectangles/squares the exam prints for handwritten answers, e.g. #243 the
  // d=/a_100 boxes, #267 the missing-term squares). Sized, not content-driven.
  // \ansfrac{W}{H} — a fraction whose numerator and denominator are empty answer boxes.
  src = src.replace(/\\ansfrac\{([\d.]+)\}\{([\d.]+)\}/g,
    '<span class="tex-ansfrac"><span class="tex-ansbox" style="width:$1cm;height:$2cm"></span><span class="tex-ansfrac-bar"></span><span class="tex-ansbox" style="width:$1cm;height:$2cm"></span></span>');
  src = src.replace(/\\ansbox\{([\d.]+)\}\{([\d.]+)\}/g,
    '<span class="tex-ansbox" style="width:$1cm;height:$2cm"></span>');
  // \encircle{...} — oval ring around a worked-example answer (matches the
  // hand-drawn circle the exam uses to mark the solved row in a table).
  src = src.replace(/\\encircle\{([^{}]*)\}/g, '<span class="tex-circled">$1</span>');
  // \hspace*{f\textwidth} elsewhere — horizontal indent.
  src = src.replace(/\\hspace\*?\{([\d.]+)\\textwidth\}/g, (_, f) => `<span style="display:inline-block;width:${(parseFloat(f) * 100).toFixed(2)}%"></span>`);
  // \vspace{H} — vertical gap (answer space between lines, as in the original).
  // negative \vspace pulls the next block up (used where the site's fixed margins exceed the original gap)
  src = src.replace(/\\vspace\*?\{-([\d.]+(?:em|cm|mm))\}/g, '<span class="tex-vspace" style="height:0;margin-top:-$1"></span>');
  src = src.replace(/\\vspace\*?\{([\d.]+(?:em|cm|mm))\}/g, '<span class="tex-vspace" style="height:$1"></span>');
  // \rule[-D]{0pt}{H} — strut centred on the text line (row height H, text in the middle).
  src = src.replace(/\\rule\[-?[\d.]+(?:pt|cm|mm|em|ex)\]\{0(?:pt|cm|mm|em)?\}\{([\d.]+(?:cm|mm|pt|em|ex))\}/g,
    '<span class="tex-strut" style="height:$1;vertical-align:middle"></span>');
  // \rule{0pt}{H} — invisible strut: gives a table row / line the height H
  // (answer rows that are taller than the others in the original).
  src = src.replace(/\\rule\{0(?:pt|cm|mm|em)?\}\{([\d.]+(?:cm|mm|pt|em|ex))\}/g,
    '<span class="tex-strut" style="height:$1"></span>');
  // \rule{W}{thin} — an answer line of the given length.
  src = src.replace(/\\rule\{([\d.]+(?:cm|mm|em))\}\{[\d.]+pt\}/g,
    '<span class="tex-rule-line" style="width:$1"></span>');
  src = src.replace(/\\rule\{[^{}]+\}\{[^{}]+\}/g, '<span class="tex-rule">_____</span>');
  src = src.replace(/\\renewcommand\{[^{}]+\}\{[^{}]+\}/g, '');
  // \newline — line break that is safe inside table cells (where `\\` ends the row).
  src = src.replace(/\\newline\b\s*/g, '<br>');
  src = src.replace(/\\hfill/g, ' ');
  // \qquad MUST be replaced BEFORE \quad, otherwise the \quad rule
  // doesn't actually match (since \qquad starts with \q not \quad — the
  // regex can't tell — but order keeps intent clear and is fail-safe).
  // Both are text-mode horizontal spaces; \qquad is 2em, \quad is 1em.
  src = src.replace(/\\qquad/g, '&emsp;&emsp;');
  src = src.replace(/\\quad/g, '&nbsp;&nbsp;');
  src = src.replace(/\\,/g, '&nbsp;');
  src = src.replace(/~/g, '&nbsp;');
  src = src.replace(/\\\\/g, '<br>');

  const paras = src.split(/\n{2,}/).map(p => p.trim()).filter(Boolean);
  src = paras.map(p => /^<(div|table|ul|ol|p)\b/i.test(p) ? p : `<p>${p}</p>`).join('\n');

  // Unstash math. HTML-escape `<` and `>` inside the math content
  // because the result is set via innerHTML — without escaping, a
  // fragment like `$\dfrac{3\pi}{2}<x<2\pi$` would have its `<x<`
  // parsed as an HTML start-tag and corrupt the surrounding DOM,
  // leaving the math block rendered as raw LaTeX source. MathJax
  // decodes `&lt;`/`&gt;` from text nodes back to `<`/`>` before
  // parsing, so this is safe for the rendered math.
  src = src.replace(/MJXSTASH(\d+)MJXSTASH/g, (_, i) =>
    stash[Number(i)].replace(/</g, '&lt;').replace(/>/g, '&gt;'));
  return src;
}

// ---------- Topic editor (problem page) ------------------------------------
// Renders the editable topic chips into #topics-tags: each chip has an inline
// × that removes it; a + button at the end opens a topic picker.
// When not signed in (no GitHub token AND no export-only mode), topic editing
// is disabled — chips render read-only, no × buttons, no + button.
function renderTopicsEditor(meta) {
  const row = document.getElementById('topics-tags');
  if (!row) return;
  const current = effectiveTopics(meta.n, meta.topics);
  const canEdit = (typeof isSignedIn === 'function') ? isSignedIn() : !!getToken();
  renderTopicChipGroups(row, current, /*editable*/ canEdit);
  if (!canEdit) return;
  // Append the + button at the end of the row (only when signed in).
  const addBtn = document.createElement('button');
  addBtn.className = 'topic-add';
  addBtn.id = 'topic-add';
  addBtn.setAttribute('aria-label', 'add topic');
  addBtn.title = 'Add a topic';
  addBtn.textContent = '+';
  row.appendChild(addBtn);
  // Wire × buttons.
  row.querySelectorAll('.topic-remove').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const t = btn.dataset.topic;
      // Removing a main section also drops all of its currently-present subs
      // so the "sub always has parent" invariant holds.
      const next = removeTopicWithChildren(
        effectiveTopics(meta.n, meta.topics), t);
      setTopics(meta.n, next);
      renderTopicsEditor(meta);
      const bar = document.getElementById('gh-sync');
      if (bar && typeof bar._refresh === 'function') bar._refresh();
    });
  });
  addBtn.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    openTopicPicker(meta, addBtn);
  });
}

// Add tooltips + click-to-jump behaviour to the meta-row on a problem
// page. Year chip → index.html#matura/YYYY (Po letih + that year open).
// Topic chip → index.html#topic/<main-slug> (Po temah + that topic
// expanded). Sub-topic chips resolve to their main parent via
// TOPIC_PARENT. OR / VR level chips get full Slovenian tooltips.
function wireMetaRowInteractivity(meta) {
  // Both the (signed-in) top meta-row AND the (signed-out) sidebar
  // boxes are wired — they show the same chips and should behave the
  // same way.
  const roots = Array.from(document.querySelectorAll('.meta-row, .problem-sidebar'));
  if (!roots.length) return;
  // ---- Level tooltips
  const levelText = { 'OR': 'Osnovna raven', 'VR': 'Višja raven' };
  roots.forEach(root => root.querySelectorAll('.tag.level').forEach(el => {
    const t = (el.textContent || '').trim();
    if (levelText[t]) el.title = levelText[t];
  }));
  // ---- Year tag → #matura/YYYY. Sidebar tags carry "Leto 2011"; meta
  // row carries just "2011". Extract the year either way.
  roots.forEach(root => root.querySelectorAll('.tag.year').forEach(el => {
    const m = (el.textContent || '').match(/(\d{4})/);
    if (!m) return;
    const y = m[1];
    el.classList.add('is-clickable');
    el.addEventListener('click', () => {
      location.href = `index.html#matura/${y}`;
    });
  }));
  // ---- Topic chips → #topic/<slug>. Sub-topics resolve to their main.
  function slug(name) {
    // "10 Funkcije" → "10-funkcije"
    return name.toLowerCase()
      .replace(/[\.\s]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
  }
  const topicsArr = (meta && meta.topics) || [];
  // Resolve a displayed chip text to the original topic id (with the
  // numeric prefix) using meta.topics. Display strips the prefix; we
  // recover it by matching the post-prefix portion.
  function findOriginal(displayText) {
    const clean = displayText.replace(/[×:]/g, '').trim();
    for (const t of topicsArr) {
      const display = t.replace(/^\d+(?:\.\d+)?\s+/, '').trim();
      if (display === clean) return t;
    }
    return null;
  }
  function resolveMain(original) {
    if (typeof TOPIC_PARENT !== 'undefined' && TOPIC_PARENT[original]) {
      return TOPIC_PARENT[original];
    }
    return original;
  }
  roots.forEach(root => root.querySelectorAll(
      '.topic-group-main, .tag.topic.topic-sub')
    .forEach(el => {
      // Skip the "× remove" button text by reading textContent EXCLUDING
      // child buttons. Clone, drop buttons, read text.
      const clone = el.cloneNode(true);
      clone.querySelectorAll('button').forEach(b => b.remove());
      const txt = clone.textContent || '';
      const original = findOriginal(txt);
      if (!original) return;
      const main = resolveMain(original);
      el.classList.add('is-clickable');
      el.style.cursor = 'pointer';
      el.addEventListener('click', (e) => {
        // Ignore clicks on the ×-remove button inside.
        if (e.target.closest('button')) return;
        location.href = `index.html#topic/${slug(main)}`;
      });
    }));
}

// Build the stacked sidebar (topics box + tags box) that signed-out users
// see in place of the matura-crop element. CSS hides it for signed-in
// users so we can build it once unconditionally and let presence flip
// with the body.signed-in class.
//
// IMPORTANT: the inline PROBLEM constant passed to initProblemPage is a
// SLIM record — it carries n, latex, topics, instances, tikz_*, body_image —
// but NOT the rich metadata (year, polas_n, section_letters, levels,
// points_list, source) that the .meta-row up top is built from at build
// time. To get the same tags here we either look them up in window.PROBLEMS
// (the full meta array, populated by bootstrapData) or derive them from
// `meta.instances` as a fallback.
function buildSignedOutSidebar(meta) {
  const grid = document.querySelector('.compact-grid');
  if (!grid) return;
  if (grid.querySelector('.problem-sidebar')) return;          // idempotent

  // Resolve the full meta entry so we have the rich tag fields. PROBLEMS
  // is populated by bootstrapData(), which is awaited before this call.
  let fullMeta = null;
  if (Array.isArray(window.PROBLEMS)) {
    fullMeta = window.PROBLEMS.find(p => p && p.n === meta.n) || null;
  }
  const M = Object.assign({}, meta, fullMeta || {});

  const sidebar = document.createElement('aside');
  sidebar.className = 'problem-sidebar';

  // ---- topics box (top) ----
  const topicsBox = document.createElement('div');
  topicsBox.className = 'sidebar-box sidebar-topics';
  const topicsH = document.createElement('h3');
  topicsH.textContent = 'Vsebina';
  topicsBox.appendChild(topicsH);
  const topicsTags = document.createElement('div');
  topicsTags.className = 'tags';
  const currentTopics = (typeof effectiveTopics === 'function')
    ? effectiveTopics(M.n, M.topics)
    : (M.topics || []);
  renderTopicChipGroups(topicsTags, currentTopics, /*editable*/ false);
  if (M.ustni_tema) {
    // oral question: the topic it is listed under on the oral question list
    const ut = document.createElement('div');
    ut.className = 'ustni-tema-row';
    const c = document.createElement('span');
    c.className = 'tag ustni-tema is-clickable';
    c.textContent = M.ustni_tema;
    c.style.cursor = 'pointer';
    c.addEventListener('click', () => { location.href = 'index.html#ustni'; });
    ut.appendChild(c);
    topicsBox.appendChild(ut);
  }
  topicsBox.appendChild(topicsTags);
  sidebar.appendChild(topicsBox);

  // ---- tags box (bottom) ----
  const tagsBox = document.createElement('div');
  tagsBox.className = 'sidebar-box sidebar-tags';
  const tagsH = document.createElement('h3');
  tagsH.textContent = 'Oznake';
  tagsBox.appendChild(tagsH);
  const tags = document.createElement('div');
  tags.className = 'tags';

  function chip(cls, text, title) {
    const t = document.createElement('span');
    t.className = 'tag ' + cls;
    t.textContent = text;
    if (title) t.title = title;
    tags.appendChild(t);
  }

  // Fallback: derive multi-valued tag arrays from `instances` when the
  // rich meta isn't available (e.g. PROBLEMS hasn't loaded yet for some
  // reason). `instances` is always present on the inline PROBLEM.
  function uniq(arr) {
    const seen = new Set(); const out = [];
    for (const x of arr) {
      if (x == null || x === '') continue;
      const k = String(x);
      if (seen.has(k)) continue;
      seen.add(k); out.push(x);
    }
    return out;
  }
  const insts = Array.isArray(M.instances) ? M.instances : [];
  const polaNum = (p) => {
    const m = String(p || '').match(/(\d+)/);
    return m ? m[1] : null;
  };
  const yearOf = (inst) => {
    const m = String(inst.paper_id || '').match(/^(\d{4})/);
    return m ? m[1] : null;
  };

  // Year(s) — prefer multi-valued meta.years (merged problems), else single
  // year, else derive from each instance's paper_id.
  let years = (Array.isArray(M.years) && M.years.length) ? M.years.slice()
            : (M.year ? [M.year] : []);
  if (!years.length) years = uniq(insts.map(yearOf));
  years.forEach(y => chip('year', 'Leto ' + y));

  // Pola number(s).
  let polasN = (Array.isArray(M.polas_n) && M.polas_n.length) ? M.polas_n.slice() : [];
  if (!polasN.length) polasN = uniq(insts.map(i => polaNum(i.pola)));
  polasN.forEach(p => chip('pola', p + '. pola'));

  // Section letter(s) — prefix with "Del" ONLY for matura-style single-letter
  // sections (A/B/C/D/Č/E/F). Textbook entries store chapter names here
  // ("Kotne funkcije poljubnih kotov"), and "Del Kotne funkcije…" reads
  // weird — render those as-is.
  let sections = (Array.isArray(M.section_letters) && M.section_letters.length)
    ? M.section_letters.slice() : [];
  if (!sections.length) sections = uniq(insts.map(i => i.section).filter(Boolean));
  sections.forEach(s => {
    const isLetterSection = typeof s === 'string' && /^[A-Ža-ž]$/.test(s);
    chip('section', isLetterSection ? ('Del ' + s) : s);
  });

  // Levels (OR / VR) with explanatory title attribute.
  const levelTitle = { 'OR': 'Osnovna raven', 'VR': 'Višja raven' };
  let levels = (Array.isArray(M.levels) && M.levels.length) ? M.levels.slice() : [];
  if (!levels.length) levels = uniq(insts.map(i => i.level).filter(Boolean));
  levels.forEach(l => chip('level', l, levelTitle[l] || ''));

  // Points (e.g. "6 točk").
  let pts = (Array.isArray(M.points_list) && M.points_list.length) ? M.points_list.slice() : [];
  if (!pts.length) pts = uniq(insts.map(i => i.points).filter(Boolean));
  pts.forEach(p => chip('points', p));

  // Source (Matura / Učbenik). Localised for the Slovenian UI.
  const sourceLabel = { 'Textbook': 'Učbenik', 'Matura': 'Matura' };
  const sourceVals = Array.isArray(M.sources) && M.sources.length
    ? M.sources
    : (M.source ? [M.source] : []);
  sourceVals.forEach(s => chip('source', sourceLabel[s] || s));

  tagsBox.appendChild(tags);
  sidebar.appendChild(tagsBox);

  grid.appendChild(sidebar);
}

function openTopicPicker(meta, anchorBtn) {
  // Close any existing picker
  const existing = document.querySelector('.topic-picker');
  if (existing) { existing.remove(); return; }
  const current = new Set(effectiveTopics(meta.n, meta.topics));
  const picker = document.createElement('div');
  picker.className = 'topic-picker';
  const search = document.createElement('input');
  search.className = 'topic-picker-search';
  search.type = 'text';
  search.placeholder = 'Poišči temo…';
  picker.appendChild(search);
  const list = document.createElement('div');
  list.className = 'topic-picker-list';
  picker.appendChild(list);

  function addTopic(t) {
    t = (t || '').trim();
    if (!t) return;
    const next = effectiveTopics(meta.n, meta.topics);
    if (!next.includes(t)) next.push(t);
    setTopics(meta.n, next);
    closePicker();
    renderTopicsEditor(meta);
    const bar = document.getElementById('gh-sync');
    if (bar && typeof bar._refresh === 'function') bar._refresh();
  }

  function renderList(filter) {
    list.innerHTML = '';
    const f = filter.toLowerCase();
    function matches(t) {
      return t.toLowerCase().includes(f) ||
             displayTopicName(t).toLowerCase().includes(f);
    }
    let any = false;
    // Build groups: every main + its subs (only those not yet selected).
    for (const main of TOPIC_MAIN) {
      const subs = Object.keys(TOPIC_PARENT)
                         .filter(s => TOPIC_PARENT[s] === main);
      const mainOpen = !current.has(main) && matches(main);
      const subsOpen = subs.filter(s => !current.has(s) && matches(s));
      // Skip if both the main is already chosen and all matching subs are.
      if (!mainOpen && subsOpen.length === 0) continue;
      any = true;
      const div = document.createElement('div');
      div.className = 'picker-group';
      // The main label: clickable when not yet picked, otherwise a static
      // header (visually muted) so the user knows the group context.
      if (mainOpen) {
        const mb = document.createElement('button');
        mb.type = 'button';
        mb.className = 'picker-main';
        mb.dataset.topic = main;
        mb.textContent = displayTopicName(main)
                       + (subsOpen.length > 0 ? ':' : '');
        mb.addEventListener('click', (e) => {
          e.preventDefault(); e.stopPropagation();
          addTopic(main);
        });
        div.appendChild(mb);
      } else {
        const hdr = document.createElement('span');
        hdr.className = 'picker-main-static';
        hdr.textContent = displayTopicName(main)
                        + (subsOpen.length > 0 ? ':' : '');
        div.appendChild(hdr);
      }
      // Sub pills (only ones still unselected and matching the filter).
      if (subsOpen.length > 0) {
        const wrap = document.createElement('span');
        wrap.className = 'picker-subs';
        for (const s of subsOpen) {
          const sb = document.createElement('button');
          sb.type = 'button';
          sb.className = 'picker-sub';
          sb.dataset.topic = s;
          sb.textContent = displayTopicName(s);
          sb.addEventListener('click', (e) => {
            e.preventDefault(); e.stopPropagation();
            addTopic(s);
          });
          wrap.appendChild(sb);
        }
        div.appendChild(wrap);
      }
      list.appendChild(div);
    }
    if (!any) {
      const empty = document.createElement('div');
      empty.className = 'topic-picker-empty';
      empty.textContent = 'No matches.';
      list.appendChild(empty);
    }
  }
  renderList('');
  search.addEventListener('input', () => renderList(search.value));
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closePicker(); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      const q = search.value.trim();
      if (!q) return;
      // Add only if the query exactly matches an existing topic (display
      // name or full id). Creating brand-new topics from the webpage is
      // intentionally not supported — request additions in chat.
      const match = ALL_TOPICS.find(t =>
        !current.has(t) &&
        (t.toLowerCase() === q.toLowerCase() ||
         displayTopicName(t).toLowerCase() === q.toLowerCase()));
      if (match) addTopic(match);
    }
  });

  // Anchor + position
  document.body.appendChild(picker);
  const r = anchorBtn.getBoundingClientRect();
  picker.style.left = Math.max(8, r.left + window.scrollX) + 'px';
  picker.style.top  = (r.bottom + window.scrollY + 6) + 'px';
  setTimeout(() => search.focus(), 0);

  function closePicker() {
    picker.remove();
    document.removeEventListener('click', onDocClick, true);
  }
  function onDocClick(e) {
    if (!picker.contains(e.target) && e.target !== anchorBtn) {
      closePicker();
    }
  }
  setTimeout(() => document.addEventListener('click', onDocClick, true), 0);
}

// On the index page, rebuild each card's topic chips from effective state
// (so edits made on a problem page are reflected after navigation/push).
function applyIndexTopics() {
  document.querySelectorAll('.problem-card').forEach(card => {
    const id = card.dataset.id;
    let defaults = [];
    try { defaults = JSON.parse(card.dataset.topics || '[]'); } catch {}
    const eff = effectiveTopics(id, defaults);
    const topicsEl = card.querySelector('.tags-topics');
    if (!topicsEl) return;
    renderTopicChipGroups(topicsEl, eff, /*editable*/ false);
  });
}

// Global state for the index-card collapsible sections. Both Oznake (tags)
// and Vsebina (topics) start collapsed. Clicking any card's toggle flips
// the corresponding flag for ALL cards at once.
const cardSectionsState = { tags: false, topics: false };
function applyCardSectionsState() {
  document.querySelectorAll('.problem-card .card-section').forEach(sec => {
    const which = sec.querySelector('.card-toggle')?.dataset.section;
    if (!which) return;
    sec.dataset.expanded = String(!!cardSectionsState[which]);
  });
}
function bindCardSectionToggles() {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.problem-card .card-toggle');
    if (!btn) return;
    e.preventDefault(); e.stopPropagation();
    const section = btn.dataset.section;
    if (!(section in cardSectionsState)) return;
    cardSectionsState[section] = !cardSectionsState[section];
    applyCardSectionsState();
  });
}

// Apply status-driven background colours to every card on the index page,
// based on the merged remote+local state and the current reviewer name.
// Cards may have both an "outdated" and an "approved" class — the CSS handles
// that combination with a half/half gradient.
function applyIndexStatuses() {}

// Hovering a card in a .search-results grid can expand the card downward
// past its row. When the card is in the LAST visible row of the grid, the
// expansion has nowhere to overflow into (the grid's bounds are determined
// by `grid-auto-rows: 18em`), so the bottom of the card gets clipped or
// runs off the page. This helper pads the grid bottom dynamically so the
// expanded card has room — and so the document scrollHeight grows when an
// expanded card extends below the viewport.
function adjustHoverOverflowGuard(wrap, isHovered) {
  const grid = wrap && wrap.closest('.search-results');
  const card = wrap && wrap.querySelector('.search-result');
  if (!grid || !card) return;
  if (!isHovered) {
    grid.style.paddingBottom = '';
    return;
  }
  // Measure after the next paint so the .is-hovered styles have applied.
  requestAnimationFrame(() => {
    const cardRect = card.getBoundingClientRect();
    const gridRect = grid.getBoundingClientRect();
    const overflow = cardRect.bottom - gridRect.bottom;
    // (gridRect.bottom is the bottom edge ignoring our temporary padding,
    // because padding-bottom was just cleared on enter.)
    if (overflow > 0) {
      grid.style.paddingBottom = (overflow + 12) + 'px';
    } else {
      grid.style.paddingBottom = '';
    }
  });
}

// Index-page card hydration: render LaTeX previews from window.PROBLEMS_LATEX,
// wire hover-to-expand on each .search-result-wrap, and route hot-zone
// clicks to the corresponding problem page.
//
// Phase 4 applied to the index page: card bodies are LAZY-hydrated as
// they scroll into view via IntersectionObserver. The old version
// type-set every body on every browse-mode tab on load, which made
// the Problems page block the main thread for several seconds. Now
// only the visible window pays the MathJax cost.
let _indexHydrateObserver = null;
function _hydrateOneIndexCard(body) {
  const data = window.PROBLEMS_LATEX || {};
  const n = body.dataset.id;
  const entry = data[n];
  if (!entry) return null;
  const ed = effectiveState(n);
  const latex = (ed.latex !== undefined) ? ed.latex : entry.latex;
  renderProblemBody(body, {
    n: n, latex: latex, tikzCount: entry.tikz_count || 0,
    bodyImage: entry.body_image,
    tikzOriginals: entry.tikz_originals || [],
  });
  return body;
}
function hydrateIndexCards() {
  // Tear down a previous observer if a re-hydrate is requested
  // (initIndexPage can be called twice via the SPA router).
  if (_indexHydrateObserver) { _indexHydrateObserver.disconnect(); _indexHydrateObserver = null; }
  _indexHydrateObserver = new IntersectionObserver((entries) => {
    if (!entries.some(e => e.isIntersecting)) return;
    const toRender = [];
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const body = entry.target;
      if (body.dataset.hydrated === '1') continue;
      body.dataset.hydrated = '1';
      _indexHydrateObserver.unobserve(body);
      toRender.push(body);
    }
    if (toRender.length === 0) return;
    bootstrapBodies().then(() => {
      const newBodies = [];
      for (const body of toRender) {
        const ok = _hydrateOneIndexCard(body);
        if (ok) newBodies.push(ok);
      }
      if (newBodies.length && window.MathJax && window.MathJax.typesetPromise) {
        window.MathJax.typesetPromise(newBodies).catch(() => {});
      }
    });
  }, {
    root: null,
    rootMargin: '600px 0px 600px 0px',
    threshold: 0,
  });
  document.querySelectorAll('.search-result-wrap[data-id] .result-body').forEach(body => {
    _indexHydrateObserver.observe(body);
  });
  // Per-card hover + click listeners. These are idempotent — we tag
  // each wrap with data-card-wired so re-running hydrateIndexCards
  // after an SPA navigation doesn't double-bind.
  document.querySelectorAll('.search-result-wrap[data-id]').forEach(wrap => {
    if (wrap.dataset.cardWired === '1') return;
    const hot = wrap.querySelector('.search-result-hot-zone');
    if (!hot) return;
    wrap.dataset.cardWired = '1';
    const enter = () => {
      wrap.classList.add('is-hovered');
      adjustHoverOverflowGuard(wrap, true);
    };
    const leave = () => {
      setTimeout(() => {
        if (!hot.matches(':hover')) {
          wrap.classList.remove('is-hovered');
          adjustHoverOverflowGuard(wrap, false);
        }
      }, 0);
    };
    hot.addEventListener('mouseenter', enter);
    hot.addEventListener('mouseleave', leave);
    hot.addEventListener('click', () => {
      // Before navigating, capture the navigation context so the per-
      // problem page can wire its prev/next arrows to cycle within the
      // same list (topic / year-rok-level / search results) instead of
      // by global problem number.
      captureNavContextFromCard(wrap);
      if (hot.dataset.href) window.location.href = hot.dataset.href;
    });
  });
}

// Save the ordered list of problem IDs that surround `wrap` in the
// nearest "context container" — used by the per-problem page to scope
// its prev/next arrows. We pick the deepest matching container so the
// list is as tight as possible (e.g. on Po letih, the OR/VR/level group
// is preferred over the year box).
function captureNavContextFromCard(wrap) {
  if (!wrap || !wrap.dataset || !wrap.dataset.id) return;
  const id = parseInt(wrap.dataset.id, 10);
  if (!Number.isFinite(id)) return;
  let container = null;
  let kind = null;
  // 1. Po letih → deepest collection-l3 (OR/VR group inside season).
  //    Falls back to l2 (season) then l1 (year) if for some reason a
  //    deeper level isn't present.
  const yearScope = wrap.closest('.browse-mode-panel[data-mode="by-source"]');
  if (yearScope) {
    container = wrap.closest('.collection-l3') || wrap.closest('.collection-l2') || wrap.closest('.collection-l1');
    if (container) kind = 'year';
  }
  // 2. Po temah → the main topic collection-l1 within by-topic panel.
  const topicScope = wrap.closest('.browse-mode-panel[data-mode="by-topic"]');
  if (!container && topicScope) {
    container = wrap.closest('.collection-l1');
    if (container) kind = 'topic';
  }
  // 2b. Zaporedno → the textbook section (or "Drugi problemi").
  const zapScope = wrap.closest('.browse-mode-panel[data-mode="zaporedno"]');
  if (!container && zapScope) {
    container = wrap.closest('.collection-l2') || wrap.closest('.collection-l1');
    if (container) kind = 'topic';
  }
  // 3. Search page → the results list (no .collection wrap).
  if (!container) {
    const searchRoot = wrap.closest('#search-results, .search-results-list, body.page-search .search-results, .browse-mode-panel');
    if (searchRoot) {
      container = searchRoot;
      kind = 'search';
    }
  }
  if (!container) return;
  // Collect ALL data-id cards in DOM order INSIDE this container,
  // skipping those hidden by the approval filter or subtopic filter.
  const list = [];
  container.querySelectorAll('.search-result-wrap[data-id]').forEach(w => {
    if (w.classList.contains('unapproved-hidden')) return;
    if (w.classList.contains('subtopic-filter-hidden')) return;
    if (w.classList.contains('source-hidden')) return;
    const n = parseInt(w.dataset.id, 10);
    if (Number.isFinite(n) && !list.includes(n)) list.push(n);
  });
  if (list.length === 0) return;
  try {
    sessionStorage.setItem('prev-next-context', JSON.stringify({
      kind: kind,
      key: container.getAttribute('data-target') || container.id || '',
      list: list,
    }));
  } catch (_e) {}
}

// Pick between the body-image fallback (used when no LaTeX is available)
// and the normal LaTeX-to-HTML render. Per-figure original-image toggles
// inside the LaTeX are handled by latexToHtml + installTikzOrigToggles,
// scoped to individual tikzpicture blocks rather than the whole body.
function renderProblemBody(target, opts) {
  opts = opts || {};
  const bodyImg = opts.bodyImage;
  const latex   = opts.latex || '';
  const cropMeta = opts.cropMeta;   // {page_image, page_size, bbox}
  if (!latex && cropMeta && cropMeta.page_image && cropMeta.bbox &&
      cropMeta.page_size) {
    // Live-rendered crop from page_image + bbox. This lets the preview
    // update IMMEDIATELY when the user drags the crop editor — the bbox
    // is the EFFECTIVE one (local override > remote > build default),
    // so the displayed image and the editor's selection always match.
    target.innerHTML = '<canvas class="textbook-body-img dyn-crop"></canvas>';
    const canvas = target.querySelector('canvas');
    const img = new Image();
    img.onload = () => drawCropFromImage(canvas, img, cropMeta.bbox,
                                          cropMeta.page_size);
    img.src = cropMeta.page_image;
    return;
  }
  if (bodyImg && !latex) {
    target.innerHTML = '<img class="textbook-body-img" src="'
      + bodyImg + '" alt="Exercise ' + (opts.n != null ? opts.n : '') + '">';
    return;
  }
  target.innerHTML = latexToHtml(latex, opts.n,
                                 opts.tikzCount || 0,
                                 !!opts.hydrateTikz,
                                 opts.tikzOriginals || []);
}

function renderTeXPreview(srcText, target, problemId, tikzCount, hydrateTikz,
                          tikzOriginals) {
  // Snapshot the rendered box size of every existing .tex-tikz before we
  // wipe the DOM. Saved into target._tikzLocks so the freshly-emitted
  // placeholder divs inherit the same dimensions on the very next paint —
  // otherwise the box collapses to the width of "rendering TikZ…" text.
  // We only carry forward locks taken from a real img/svg — measuring an
  // empty "rendering…" placeholder would freeze later renders at the CSS
  // min-size fallback (200×100), making the next good SVG render tiny.
  if (hydrateTikz) {
    if (!target._tikzLocks) target._tikzLocks = new Map();
    const locks = target._tikzLocks;
    target.querySelectorAll('.tex-tikz[data-tikz-idx]').forEach(el => {
      const idx = el.getAttribute('data-tikz-idx');
      if (idx == null) return;
      const inner = el.firstElementChild;
      if (!inner) return;
      const t = inner.tagName;
      if (t !== 'IMG' && t !== 'SVG' && t !== 'svg') return;
      const r = el.getBoundingClientRect();
      if (r.width > 1 && r.height > 1) locks.set(idx, { w: r.width, h: r.height });
    });
  }
  target.innerHTML = latexToHtml(srcText, problemId, tikzCount, hydrateTikz,
                                 tikzOriginals || []);
  if (window.MathJax && window.MathJax.typesetPromise) {
    MathJax.typesetPromise([target]).catch(() => {});
  }
  if (hydrateTikz) hydrateTikzInPreview(target);
}

// ---------- Live TikZ preview ----------------------------------------------
// When the user edits LaTeX containing a tikzpicture, ship the block to the
// pdflatex backend (Fly.io) and replace the placeholder/IMG with the freshly
// compiled SVG. Cached by source string so repeated renders of the same
// figure (e.g. typing in the prose around it) don't re-fetch.
const TIKZ_COMPILE_URL = 'https://mat-naloge-latex.fly.dev/tikz';
const _tikzCache = new Map();   // src -> Promise<string|null>

function fetchTikzSvg(src) {
  if (_tikzCache.has(src)) return _tikzCache.get(src);
  const p = (async () => {
    try {
      const r = await fetch(TIKZ_COMPILE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/x-latex; charset=utf-8' },
        body: src,
      });
      if (!r.ok) return null;
      return await r.text();
    } catch (_e) {
      return null;
    }
  })();
  _tikzCache.set(src, p);
  return p;
}

// Once the build-time TikZ <img>s finish loading, capture both their box
// dimensions (as locks) and their SVG text (as lastSvg). The first edit's
// hydrate then has a same-size box AND a synchronous placeholder image —
// no flicker, no collapse, no "rendering…" gap.
async function primeTikzCacheFromBuildTime(target) {
  if (!target._tikzLastSvg) target._tikzLastSvg = new Map();
  if (!target._tikzLocks)   target._tikzLocks   = new Map();
  const lastSvg = target._tikzLastSvg;
  const locks   = target._tikzLocks;
  const imgs = Array.from(target.querySelectorAll('.tex-tikz[data-tikz-idx] img[src]'));
  await Promise.all(imgs.map(async (img) => {
    const el = img.closest('.tex-tikz');
    if (!el) return;
    const idx = el.getAttribute('data-tikz-idx');
    if (idx == null) return;
    // Wait for the <img> to load so we measure the real rendered dimensions.
    if (!img.complete) {
      await new Promise(r => {
        img.addEventListener('load',  r, { once: true });
        img.addEventListener('error', r, { once: true });
      });
    }
    if (!locks.has(idx)) {
      const r = el.getBoundingClientRect();
      if (r.width > 1 && r.height > 1) locks.set(idx, { w: r.width, h: r.height });
    }
    if (!lastSvg.has(idx)) {
      try {
        const r = await fetch(img.getAttribute('src'));
        if (!r.ok) return;
        const text = await r.text();
        const head = text.trimStart().slice(0, 5).toLowerCase();
        if (head.startsWith('<?xml') || head.startsWith('<svg')) {
          lastSvg.set(idx, text);
        }
      } catch (_e) { /* offline / 404 — fine, we'll fall back to the loading
                       placeholder if/when the user edits */ }
    }
  }));
}

// Per-(preview node) state:
//   _tikzLocks:   idx -> {w, h}     (lock the figure box to a stable size)
//   _tikzLastSvg: idx -> svgString  (last successfully fetched SVG, used as
//                                    a flicker-free placeholder while the
//                                    next fetch is in flight)
// For every .tex-tikz block inside `target` that carries a
// `data-tikz-orig` attribute (i.e. a companion original cropped figure
// exists), add a small "TikZ"/"Original" toggle button pinned to the
// top-right of the figure. Clicking it flips state.tikz_orig[idx] for
// the given problem and calls refreshFn (typically the preview's own
// updatePreview) so the figure re-renders in the new mode.
// Lightweight regex-based LaTeX syntax highlighter overlay. The
// textarea is made transparent and absolutely-positioned over a <pre>
// that holds the same content with coloured <span>s wrapping math
// regions, environments, commands, and comments. As long as the two
// elements share font / size / padding / line-height, the spans align
// pixel-perfectly with the live cursor underneath.
function installLatexHighlighter(ta) {
  if (!ta || ta.dataset.hlWired === '1') return;
  ta.dataset.hlWired = '1';
  // Wrap.
  const wrap = document.createElement('div');
  wrap.className = 'tex-editor-wrap';
  const pre = document.createElement('pre');
  pre.className = 'tex-highlight';
  pre.setAttribute('aria-hidden', 'true');
  ta.parentNode.insertBefore(wrap, ta);
  wrap.appendChild(pre);
  wrap.appendChild(ta);
  function update() {
    pre.innerHTML = highlightTex(ta.value || '') + '\n';
  }
  function syncScroll() {
    pre.scrollTop  = ta.scrollTop;
    pre.scrollLeft = ta.scrollLeft;
  }
  ta.addEventListener('input',  () => { update(); syncScroll(); });
  ta.addEventListener('scroll', syncScroll);
  // Refresh on every external setter (initial load, SPA navigation),
  // not just user input. A MutationObserver on `value` isn't a thing,
  // so we poll on the next animation frame after each render hook.
  const valGetter = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype, 'value').get;
  let last = '';
  function poll() {
    const v = valGetter.call(ta);
    if (v !== last) { last = v; update(); syncScroll(); }
    requestAnimationFrame(poll);
  }
  update();
  requestAnimationFrame(poll);
}

function highlightTex(src) {
  // Escape HTML.
  let s = src.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // Sentinel-stash approach: each pass replaces matches with sentinels
  // (`\x00ID\x00`) that won't match later passes, so we don't double-
  // wrap and don't have to worry about ordering interactions.
  const stash = [];
  const stashIt = (tok, cls) => {
    const id = stash.length;
    stash.push(`<span class="${cls}">${tok}</span>`);
    return '\x00' + id + '\x00';
  };
  // Order matters here — comments must come first so % inside a $...$
  // doesn't get treated as a comment, but math must come after to
  // capture the % case where we don't want to (rare).
  s = s.replace(/%[^\n]*/g, m => stashIt(m, 'tex-cmt'));
  s = s.replace(/\$\$[\s\S]+?\$\$/g,    m => stashIt(m, 'tex-math'));
  s = s.replace(/\\\[[\s\S]+?\\\]/g,    m => stashIt(m, 'tex-math'));
  s = s.replace(/\$[^$\n]+?\$/g,        m => stashIt(m, 'tex-math'));
  s = s.replace(/\\(?:begin|end)\{[^}]+\}/g, m => stashIt(m, 'tex-env'));
  s = s.replace(/\\[a-zA-Z@]+\*?/g,     m => stashIt(m, 'tex-cmd'));
  // Unstash.
  s = s.replace(/\x00(\d+)\x00/g, (_, id) => stash[parseInt(id, 10)]);
  return s;
}

// When the user copies text from a problem preview that contains
// typeset math, MathJax's rendered DOM (mjx-container) doesn't
// flatten back to readable text — by default the clipboard captures
// something like "x 2 + y 2" with mangled spacing. Intercept `copy`
// events and replace every selected mjx-container with its original
// LaTeX source (stored in `data-original-src` or recoverable via the
// internal MathJax getJaxFor API). The result: copying gives the user
// the source TeX they expect (e.g. "$x^2 + y^2$").
function installMathCopyHandler() {
  if (window.__mathCopyWired) return;
  window.__mathCopyWired = true;
  document.addEventListener('copy', (e) => {
    const sel = window.getSelection && window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const frag = range.cloneContents();
    // Replace every mjx-container clone with a text node holding the
    // original TeX. MathJax keeps the source on a child
    // `<mjx-assistive-mml>` is not the source; instead, the original
    // TeX is on the container itself as the `data-tex` attribute when
    // set, otherwise we look for a `<script type="math/tex">` sibling.
    let touched = false;
    frag.querySelectorAll('mjx-container').forEach(mjx => {
      // Try several known locations for the source:
      let tex = mjx.getAttribute('data-original-src')
             || mjx.getAttribute('data-tex')
             || (mjx.querySelector('script[type^="math/tex"]')
                  ? mjx.querySelector('script[type^="math/tex"]').textContent
                  : null);
      if (!tex) {
        // Fall back to MathJax's API on the LIVE node (not the cloned
        // one). Find the matching live container by index among all.
        // Cheap heuristic: match by rendered text content.
        const txt = (mjx.textContent || '').trim();
        const live = Array.from(document.querySelectorAll('mjx-container'))
          .find(n => (n.textContent || '').trim() === txt);
        if (live && window.MathJax && MathJax.startup &&
            typeof MathJax.startup.document.getMathItemsWithin === 'function') {
          try {
            const items = MathJax.startup.document.getMathItemsWithin(live);
            if (items && items.length) tex = items[0].math;
          } catch (_e) {}
        }
      }
      if (!tex) return;
      const isDisplay = mjx.getAttribute('display') === 'true';
      const wrapped = isDisplay ? `$$${tex}$$` : `$${tex}$`;
      mjx.replaceWith(document.createTextNode(wrapped));
      touched = true;
    });
    if (!touched) return;
    const container = document.createElement('div');
    container.appendChild(frag);
    const text = container.textContent || '';
    e.preventDefault();
    e.clipboardData.setData('text/plain', text);
  });
}

// Stash the source TeX onto each mjx-container right after MathJax
// typesets so the copy handler can recover it. Patched into the
// existing typesetPromise wrapper via a MutationObserver instead of
// modifying the inline MathJax startup config (which lives in every
// per-problem HTML and would require a bulk edit).
function installMathSourceStash() {
  if (window.__mathSourceStashWired) return;
  window.__mathSourceStashWired = true;
  const tagContainer = (container) => {
    if (!container || container.dataset.originalSrc) return;
    if (!window.MathJax || !MathJax.startup) return;
    try {
      const items = MathJax.startup.document.getMathItemsWithin(container);
      if (items && items.length) {
        container.dataset.originalSrc = items[0].math;
      }
    } catch (_e) {}
  };
  // Tag everything already typeset.
  document.querySelectorAll('mjx-container').forEach(tagContainer);
  // Watch for newly-added containers (the preview re-renders on LaTeX
  // edits / SPA navigation) and tag them too.
  const mo = new MutationObserver((muts) => {
    muts.forEach(m => {
      m.addedNodes && m.addedNodes.forEach(n => {
        if (n.nodeType !== 1) return;
        if (n.tagName === 'MJX-CONTAINER') tagContainer(n);
        n.querySelectorAll && n.querySelectorAll('mjx-container').forEach(tagContainer);
      });
    });
  });
  mo.observe(document.body, { childList: true, subtree: true });
}

// Wire click-to-enlarge on every .tex-tikz figure inside the preview.
// First call attaches a single document-level click listener; subsequent
// calls (after preview re-renders) are no-ops. Clicking a figure opens a
// fixed-position lightbox with a clone of the figure's content rendered
// at viewport-scale for max sharpness (SVG re-rasterised at the new
// size). Click anywhere — even the overlay's content area — to dismiss.
function installFigureLightbox() {
  if (window.__figLightboxWired) return;
  window.__figLightboxWired = true;

  function closeLightbox() {
    document.querySelectorAll('.figure-lightbox').forEach(el => el.remove());
  }

  document.addEventListener('click', (e) => {
    // Already-open lightbox? Any click dismisses it.
    if (document.querySelector('.figure-lightbox')) {
      closeLightbox();
      e.preventDefault();
      return;
    }
    // Click landed on the per-figure original/tikz toggle — let that
    // button handle its own work; do NOT enlarge.
    if (e.target.closest('.tikz-toggle')) return;
    // Find a tex-tikz figure inside a preview-box that was clicked.
    const fig = e.target.closest('.preview-box .tex-tikz');
    if (!fig) return;
    const inner = fig.querySelector('svg, img');
    if (!inner) return;
    // Clone deeply so the original keeps its locked layout. Strip the
    // fixed width/height so the browser is free to scale up — for SVG
    // this re-renders cleanly; for raster .tikz-orig-img it'll upscale
    // to its natural max.
    const clone = inner.cloneNode(true);
    clone.removeAttribute('width');
    clone.removeAttribute('height');
    clone.style.width = '';
    clone.style.height = '';
    clone.style.maxWidth = '';
    clone.style.maxHeight = '';
    const overlay = document.createElement('div');
    overlay.className = 'figure-lightbox';
    const content = document.createElement('div');
    content.className = 'figure-lightbox-content';
    content.appendChild(clone);
    overlay.appendChild(content);
    document.body.appendChild(overlay);
  });

  // Pressing Escape also dismisses, even if focus is on a control.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeLightbox();
  });
}

function installTikzOrigToggles(target, problemId, refreshFn) {
  if (!target || problemId == null) return;
  // Side-channel: ensure the click-lightbox wiring is in place. Cheap
  // and idempotent; called every preview render alongside the toggles.
  installFigureLightbox();
  const wraps = target.querySelectorAll('.tex-tikz[data-tikz-orig]');
  // Re-apply any captured TikZ-size lock to .using-orig wrappers so the
  // original image gets the same on-screen footprint as the compiled
  // TikZ figure. Without this the original tends to display bigger,
  // making the toggle jump between two visibly different boxes. If no
  // lock exists yet (page first loads in "original" mode), snapshot the
  // original image's rendered size once it's loaded — that becomes the
  // shared lock for both states.
  if (!target._tikzLocks) target._tikzLocks = new Map();
  const locks = target._tikzLocks;
  wraps.forEach(el => {
    if (!el.classList.contains('using-orig')) return;
    if (el.classList.contains('is-locked')) return;
    const idx = el.getAttribute('data-tikz-idx');
    if (idx == null) return;
    const lock = locks.get(idx);
    if (lock && lock.w > 1 && lock.h > 1) {
      el.style.width  = lock.w + 'px';
      el.style.height = lock.h + 'px';
      el.classList.add('is-locked');
    } else {
      const innerImg = el.querySelector(':scope > img.tikz-orig-img');
      if (!innerImg) return;
      const capture = () => {
        const r = innerImg.getBoundingClientRect();
        if (r.width > 1 && r.height > 1 && !locks.has(idx)) {
          locks.set(idx, { w: r.width, h: r.height });
          el.style.width  = r.width  + 'px';
          el.style.height = r.height + 'px';
          el.classList.add('is-locked');
        }
      };
      if (innerImg.complete) capture();
      else innerImg.addEventListener('load', capture, { once: true });
    }
  });
  wraps.forEach(el => {
    if (el.querySelector(':scope > .tikz-toggle')) return;  // already wired
    const idx    = parseInt(el.getAttribute('data-tikz-idx') || '0', 10);
    const orig   = el.getAttribute('data-tikz-orig') || '';
    if (!idx || !orig) return;
    // Read from EFFECTIVE state so a pushed default ('tikz_orig' in
    // REMOTE_DATA) shows up correctly on a fresh visit — without this
    // the toggle button would mis-label itself any time a curator had
    // already set a default.
    const cur    = !!(effectiveState(problemId).tikz_orig || {})[idx];
    const btn    = document.createElement('button');
    btn.type     = 'button';
    btn.className = 'tikz-toggle';
    btn.textContent = cur ? 'TikZ render' : 'Original';
    btn.title    = cur ? 'Show the compiled TikZ figure'
                       : 'Show the original cropped figure from the textbook';
    btn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      // Flip relative to the *effective* current state (which already
      // accounts for any remote-pushed default).
      const effNow = !!(effectiveState(problemId).tikz_orig || {})[idx];
      const newVal = !effNow;
      const remoteTikz = ((REMOTE_DATA && REMOTE_DATA[problemId]
                           && REMOTE_DATA[problemId].tikz_orig) || {});
      const s = loadState(problemId);
      // effectiveState merges shallowly — `local.tikz_orig` replaces
      // `remote.tikz_orig` wholesale rather than per-key. So the local
      // override must carry the FULL desired map (remote's entries +
      // every prior local override + this click) or remote's other
      // figures' defaults would silently disappear.
      const desired = { ...remoteTikz, ...(s.tikz_orig || {}) };
      desired[idx] = newVal;
      // Drop entries that match remote (treating missing as false).
      // This keeps the JSON small without affecting effective state — a
      // missing key in `desired` falls through to remote's value via
      // the shallow merge.
      for (const k of Object.keys(desired)) {
        if (!!desired[k] === !!remoteTikz[k]) delete desired[k];
      }
      // After pruning, if `desired` is empty there are no overrides at
      // all; drop the local key entirely so pendingChanges() sees no
      // tikz_orig diff and the push counter stays clean. If non-empty,
      // store it — note we still need to include any remote entries
      // that aren't being overridden so a future curator session
      // re-pushes the same complete map (see normalizer below).
      const finalLocal = (Object.keys(desired).length === 0)
                          ? null
                          : { ...remoteTikz, ...desired };
      if (finalLocal === null) {
        delete s.tikz_orig;
      } else {
        s.tikz_orig = finalLocal;
      }
      saveState(problemId, s);
      if (typeof refreshFn === 'function') refreshFn();
      const bar = document.getElementById('gh-sync');
      if (bar && typeof bar._refresh === 'function') bar._refresh();
    });
    el.appendChild(btn);
  });
}

async function hydrateTikzInPreview(target) {
  if (!target._tikzLocks)   target._tikzLocks   = new Map();
  if (!target._tikzLastSvg) target._tikzLastSvg = new Map();
  const locks   = target._tikzLocks;
  const lastSvg = target._tikzLastSvg;

  // Skip .tex-tikz blocks the user has explicitly switched to the
  // original cropped figure — there's no TikZ to compile in those.
  const els = Array.from(target.querySelectorAll(
    '.tex-tikz[data-tikz-src]:not(.using-orig)'));

  // Step 1 (fully synchronous, runs before the browser paints): apply locks
  // and inject the previous render's SVG. This is what stops the build-time
  // figure from flickering through during edits — the user sees the most
  // recent good render until the new one arrives.
  for (const el of els) {
    const idx = el.getAttribute('data-tikz-idx');
    const lock = idx != null && locks.get(idx);
    if (lock) {
      el.style.width  = lock.w + 'px';
      el.style.height = lock.h + 'px';
      el.classList.add('is-locked');
    }
    const last = idx != null && lastSvg.get(idx);
    if (last) {
      el.innerHTML = last;
      const svgEl = el.querySelector('svg');
      if (svgEl) {
        svgEl.removeAttribute('width');
        svgEl.removeAttribute('height');
      }
    }
  }

  // Step 2 (async): fetch each SVG, replace, capture lock if needed.
  await Promise.all(els.map(async (el) => {
    const enc = el.getAttribute('data-tikz-src');
    if (!enc) return;
    let src;
    try { src = decodeURIComponent(enc); } catch { return; }
    const idx = el.getAttribute('data-tikz-idx');

    // If lock not set yet AND the inner is a real figure (img / svg, not
    // the loading placeholder), snapshot its rendered size now.
    if (idx != null && !locks.has(idx)) {
      const inner = el.firstElementChild;
      if (inner && (inner.tagName === 'IMG' || inner.tagName === 'svg' || inner.tagName === 'SVG')) {
        if (inner.tagName === 'IMG' && !inner.complete) {
          await new Promise(r => {
            inner.addEventListener('load',  r, { once: true });
            inner.addEventListener('error', r, { once: true });
          });
        }
        const r = inner.getBoundingClientRect();
        if (r.width > 1 && r.height > 1) {
          locks.set(idx, { w: r.width, h: r.height });
          el.style.width  = r.width  + 'px';
          el.style.height = r.height + 'px';
          el.classList.add('is-locked');
        }
      }
    }

    const svg = await fetchTikzSvg(src);
    // Bail out if the preview was re-rendered while we waited (the el is
    // detached) or its source attribute changed mid-flight.
    if (!target.contains(el)) return;
    if (el.getAttribute('data-tikz-src') !== enc) return;
    if (!svg) {
      // Compile failed. Two display modes:
      //   • If we have a previous good render to keep visible, leave it
      //     in place (already painted by step 1's lastSvg replay) and pin
      //     a corner badge to flag that the latest source didn't compile.
      //   • If we have nothing previous to fall back on, replace the body
      //     with an explicit "TikZ failed to compile" message — and skip
      //     the badge so we don't say it twice.
      if (idx != null && lastSvg.has(idx)) {
        el.classList.add('tikz-compile-error');
      } else {
        el.classList.remove('tikz-compile-error');
        el.innerHTML = '<span class="tikz-error-msg">TikZ failed to compile</span>';
      }
      return;
    }
    el.classList.remove('tikz-compile-error');
    el.innerHTML = svg;
    if (idx != null) lastSvg.set(idx, svg);
    const svgEl = el.querySelector('svg');
    if (svgEl) {
      // If we still don't have a lock for this idx, capture the natural
      // size of the just-arrived SVG and lock to it (only happens on the
      // very first hydrate of a freshly typed tikz block).
      if (idx != null && !locks.has(idx)) {
        const r = svgEl.getBoundingClientRect();
        if (r.width > 1 && r.height > 1) {
          locks.set(idx, { w: r.width, h: r.height });
          el.style.width  = r.width  + 'px';
          el.style.height = r.height + 'px';
          el.classList.add('is-locked');
        }
      }
      // Strip the SVG's own width/height so the .is-locked CSS rule can
      // size it 100%/100% within the locked container. preserveAspectRatio
      // (default xMidYMid meet) letterboxes content if its aspect ratio
      // differs from the locked box.
      svgEl.removeAttribute('width');
      svgEl.removeAttribute('height');
    }
  }));
}

// ---------------- Crop display + editor ------------------------------------
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function drawCropFromImage(canvas, img, bbox, pageSize) {
  // pageSize may be null (image-only matura entries 2011-2016 carry
  // matura_crops/.../prob_NN.png as page_image with no page_size and no
  // bbox_default — they're already pre-cropped to the problem region).
  // In that case use the image's natural dimensions and show the whole
  // image (bbox is irrelevant).
  let imgW, imgH;
  if (Array.isArray(pageSize) && pageSize.length === 2 &&
      pageSize[0] && pageSize[1]) {
    [imgW, imgH] = pageSize;
  } else {
    imgW = img.naturalWidth || img.width || 1;
    imgH = img.naturalHeight || img.height || 1;
  }
  // If bbox is also missing/garbage (e.g. [0,0,100,100] default with no
  // real page_size), draw the full image. We detect "no useful bbox" as
  // a bbox whose extent is wildly smaller than the image — but to keep
  // this simple, just check that bbox values are within the image and
  // non-degenerate. If they aren't, fall back to full-image bounds.
  let x1, y1, x2, y2;
  if (Array.isArray(bbox) && bbox.length === 4) {
    [x1, y1, x2, y2] = bbox.map(Math.round);
    // If bbox is the [0,0,100,100] placeholder we use for missing
    // bbox_default, snap to full image bounds.
    if (x1 === 0 && y1 === 0 && x2 === 100 && y2 === 100 &&
        (imgW > 200 || imgH > 200)) {
      x1 = 0; y1 = 0; x2 = imgW; y2 = imgH;
    }
  } else {
    x1 = 0; y1 = 0; x2 = imgW; y2 = imgH;
  }
  x1 = clamp(x1, 0, imgW); x2 = clamp(x2, 0, imgW);
  y1 = clamp(y1, 0, imgH); y2 = clamp(y2, 0, imgH);
  const w = Math.max(1, x2 - x1), h = Math.max(1, y2 - y1);
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, x1, y1, w, h, 0, 0, w, h);
}

// ---------- Comments (chat thread per problem) ---------------------------
// Each comment: {id, author, text, ts}. `author` is the login the
// commenter signed in with (GitHub login for token users, the typed
// name for name-only users). `id` is a stable string so we can target
// individual comments for deletion without indices shifting.
function getEffectiveComments(id) {
  const eff = effectiveState(id);
  const arr = Array.isArray(eff.comments) ? eff.comments : [];
  return arr;
}
// Privileged roles that may delete any comment, not just their own.
const COMMENT_ADMINS = new Set(['DanielVitas', 'Claude']);
function canDeleteComment(comment) {
  const me = getName();
  if (!me) return false;
  if (comment && comment.author === me) return true;
  return COMMENT_ADMINS.has(me);
}
// Comments live in state.comments alongside other per-problem fields.
// Adding/removing rewrites the array as a whole — same merge semantics
// as `approved_by` (last write wins on push).
function addCommentTo(probId, text) {
  const me = getName();
  if (!me) throw new Error('Sign in to comment.');
  const trimmed = (text || '').trim();
  if (!trimmed) return null;
  const s = loadState(probId);
  const list = Array.isArray(s.comments) ? s.comments.slice()
             : (Array.isArray(effectiveState(probId).comments)
                ? effectiveState(probId).comments.slice()
                : []);
  const c = {
    id: `${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    author: me,
    text:   trimmed,
    ts:     new Date().toISOString(),
  };
  list.push(c);
  s.comments = list;
  saveState(probId, s);
  return c;
}
function removeCommentFrom(probId, commentId) {
  const s = loadState(probId);
  const eff = effectiveState(probId);
  const base = Array.isArray(s.comments) ? s.comments
             : (Array.isArray(eff.comments) ? eff.comments : []);
  const list = base.filter(c => c.id !== commentId);
  s.comments = list;
  saveState(probId, s);
}

async function initProblemPage(meta) {
  await bootstrapData();
  await fetchRemoteData();
  migrateLocalTopics();
  migrateLocalBboxes();
  const id    = meta.n;
  const state = effectiveState(id);
  initMenuBar();
  initSyncBar();
  initCollectionBar();

  const ta            = $('latex-source');
  const preview       = $('preview');
  const badge         = $('status-badge');
  const approversEl   = $('approvers');
  const exportBtn     = $('export-changes');

  // Comment dropdown + composer state, declared up-front so the
  // dropdown handlers below don't hit the temporal dead zone when they
  // reference `composerOpen` / `composerDraft` from inside their bodies.
  // (Function declarations are hoisted, but `let` bindings are NOT.)
  let composerOpen  = false;
  let composerDraft = '';

  // Build the split-pill control that replaces the standalone ✓/⚠
  // status badge AND houses the comments-dropdown trigger. Both halves
  // are independently clickable:
  //   • left half  (status chip)  → flips outdated state, same
  //                                  behaviour as the legacy badge
  //   • right half (▾ arrow)      → toggles the comments dropdown
  // Lives inside .status-row alongside the (now-hidden) #status-badge.
  let commentsToggle = document.getElementById('comments-toggle');
  let commentsRoot   = document.getElementById('comments-thread');
  const statusRow    = document.querySelector('.meta-row .status-row');
  if (statusRow && !commentsToggle) {
    commentsToggle = document.createElement('span');
    commentsToggle.id   = 'comments-toggle';
    commentsToggle.className = 'comments-toggle';
    statusRow.appendChild(commentsToggle);
  }
  if (statusRow && !commentsRoot) {
    commentsRoot = document.createElement('div');
    commentsRoot.id = 'comments-thread';
    commentsRoot.className = 'comments-thread';
    commentsRoot.hidden = true;
    statusRow.appendChild(commentsRoot);
    // Stop clicks inside the dropdown from bubbling to the document
    // outside-click handler. Otherwise: button handlers that call
    // renderComments() detach themselves from the DOM, then when the
    // event bubbles up the document handler sees "click target not
    // inside commentsRoot" and closes the dropdown — losing whatever
    // the inner button just did (e.g. "+ Dodaj komentar" never gets
    // to show the composer).
    commentsRoot.addEventListener('click', (e) => e.stopPropagation());
  }
  // Internal flag — true when the dropdown is currently expanded.
  let commentsDropdownOpen = false;
  function openCommentsDropdown() {
    commentsDropdownOpen = true;
    renderComments();
    if (commentsToggle) commentsToggle.setAttribute('aria-expanded', 'true');
  }
  function closeCommentsDropdown() {
    commentsDropdownOpen = false;
    composerOpen = false;
    composerDraft = '';
    renderComments();
    if (commentsToggle) commentsToggle.setAttribute('aria-expanded', 'false');
  }
  // Flip outdated state, mirroring the (now-deprecated) status-badge
  // click behaviour. Used by the left half of the comments-toggle and
  // — for backwards compatibility — the legacy #status-badge if it
  // was somehow left visible.
  function flipOutdated() {
    const eff = effectiveState(id);
    const wasOutdated = !!eff.outdated;
    const hasOpenComments = getEffectiveComments(id).length > 0;
    if (wasOutdated && hasOpenComments) {
      alert('Nalogo lahko označiš kot posodobljeno šele, ko so vsi komentarji odstranjeni.');
      return;
    }
    const s = loadState(id);
    s.outdated = !wasOutdated;
    saveState(id, s);
    if (badge) updateBadge(s.outdated);
    refreshCommentsToggle();
    const bar = document.getElementById('gh-sync');
    if (bar && typeof bar._refresh === 'function') bar._refresh();
    const signedIn_ = (typeof isSignedIn === 'function')
      ? isSignedIn() : !!getToken();
    if (!wasOutdated) {
      // ✓ → ⚠: auto-open the composer for the explanation.
      if (signedIn_ && typeof openComposer === 'function') {
        openComposer('');
      }
    } else {
      // ⚠ → ✓: dismiss any open panel/composer.
      closeCommentsDropdown();
    }
  }

  // Delegate clicks within the split-pill toggle: clicking the
  // status chip (data-role="status") flips outdated; clicking the
  // arrow chip (data-role="arrow") toggles the comments dropdown.
  if (commentsToggle) {
    commentsToggle.addEventListener('click', (e) => {
      e.stopPropagation();
      const role = e.target && e.target.closest
        ? (e.target.closest('[data-role]') || {}).dataset?.role
        : null;
      if (role === 'status') {
        flipOutdated();
        return;
      }
      // Arrow (or any other inner element) → dropdown toggle.
      if (commentsDropdownOpen) { closeCommentsDropdown(); return; }
      if (getEffectiveComments(id).length === 0) {
        openComposer('');
      } else {
        openCommentsDropdown();
      }
    });
  }
  // Click anywhere outside the dropdown (or press Escape) closes it.
  // The badge ⚠/✓ is the *entry point* — clicking it auto-opens the
  // dropdown via the wireExportAndBadge handler. So we must NOT count
  // a badge click as "outside" or we'd close what we just opened.
  document.addEventListener('click', (e) => {
    if (!commentsDropdownOpen) return;
    if (commentsRoot && commentsRoot.contains(e.target)) return;
    if (commentsToggle && commentsToggle.contains(e.target)) return;
    if (badge && badge.contains(e.target)) return;
    closeCommentsDropdown();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && commentsDropdownOpen) closeCommentsDropdown();
  });

  // Expose so the badge click + delete handlers can refresh the toggle
  // count + dropdown state from outside their direct scope.
  function refreshCommentsToggle() {
    if (!commentsToggle) return;
    const list = getEffectiveComments(id);
    const eff  = effectiveState(id);
    const signedIn = (typeof isSignedIn === 'function')
      ? isSignedIn() : !!getToken();
    // Toggle is the sole status/comments control now — show it
    // whenever the viewer is signed in (replaces the standalone
    // status badge). Signed-out viewers never see it.
    commentsToggle.hidden = !signedIn;
    commentsToggle.classList.toggle('has-comments', list.length > 0);
    commentsToggle.classList.toggle('outdated',
      !!eff.outdated && list.length === 0);
    // Status chip content (left half):
    //   • N if there are comments (count overrides everything else)
    //   • ⚠ if outdated, no comments
    //   • ✓ if up-to-date, no comments
    let statusContent;
    let statusTitle;
    if (list.length) {
      statusContent = String(list.length);
      statusTitle   = eff.outdated
        ? 'Naloga potrebuje popravek — klikni za označitev kot posodobljeno (potrebno je najprej odstraniti komentarje)'
        : 'Klikni za označitev kot potrebno popraviti';
    } else if (eff.outdated) {
      statusContent = '⚠';
      statusTitle   = 'Naloga potrebuje popravek — klikni za označitev kot posodobljeno';
    } else {
      statusContent = '✓';
      statusTitle   = 'Posodobljeno — klikni za označitev kot potrebno popraviti';
    }
    // Arrow is only relevant when there's something to drop down to —
    // i.e. the problem is outdated OR has comments. When up-to-date
    // with no comments, the chip alone is enough (an up-to-date
    // problem isn't supposed to have a comment thread).
    const showArrow = !!eff.outdated || list.length > 0;
    commentsToggle.classList.toggle('chip-only', !showArrow);
    const arrowExpanded = commentsDropdownOpen ? 'true' : 'false';
    commentsToggle.innerHTML =
      `<button type="button" class="comments-toggle-status" data-role="status" title="${statusTitle}">${statusContent}</button>` +
      (showArrow
        ? `<button type="button" class="comments-toggle-arrow"  data-role="arrow" aria-label="Komentarji" aria-expanded="${arrowExpanded}">▾</button>`
        : '');
  }

  updateBadge(state.outdated);
  renderApprovers();
  refreshCommentsToggle();
  renderComments();
  renderTopicsEditor(meta);
  // Expose a refresh hook so changes to display names elsewhere (e.g. from
  // the dropdown) update the chip text without a reload.
  window.refreshApprovalChip = renderApprovers;
  wireExportAndBadge();
  // For signed-out users we hide the top meta-row and the matura crop
  // element, and show a stacked topics+tags sidebar in the crop's place.
  // The sidebar reads its values from meta — see buildSignedOutSidebar.
  buildSignedOutSidebar(meta);

  // Textbook problems have a null paper_id / page_image / pola / level /
  // points on instances[0], so the matura crop pane would render as a
  // blank canvas with an empty title. Tag the body with `textbook-problem`
  // so CSS can hide the crop pane and let the preview expand to fill the
  // row. The signed-out sidebar still renders (topics + whatever tags do
  // exist — section letter, source).
  //
  // Use `.toggle(name, force)` rather than `.add()` so SPA navigation from
  // a textbook problem TO a matura problem also clears the class. Without
  // this, the class persists and the matura page's crop pane stays hidden.
  const inst0 = (meta.instances && meta.instances[0]) || {};
  const isTextbook = !!meta.is_textbook || (!inst0.page_image && !inst0.paper_id);
  document.body.classList.toggle('textbook-problem', isTextbook);

  // Make the year tag and topic chips in the .meta-row clickable, and
  // give OR / VR tags their full Slovenian tooltip.
  wireMetaRowInteractivity(meta);
  // Replace MathJax-rendered DOM with the original LaTeX source on
  // `copy` so the user gets a usable TeX string in their clipboard.
  installMathCopyHandler();
  installMathSourceStash();

  // Rewire the prev/next arrows according to navigation context (saved
  // in sessionStorage by the card click handlers). Context kinds:
  //  • search → cycle within search hits
  //  • topic  → cycle within the clicked topic group
  //  • year   → cycle within the same year/season/level group
  // Falls back to the static N±1 hrefs already in HTML if no context
  // or if this problem isn't in the context list.
  try {
    const raw = sessionStorage.getItem('prev-next-context');
    if (raw) {
      const ctx = JSON.parse(raw);
      if (ctx && Array.isArray(ctx.list) && ctx.list.length) {
        const idx = ctx.list.indexOf(meta.n);
        if (idx >= 0) {
          const prev = idx > 0 ? ctx.list[idx - 1] : null;
          const next = idx < ctx.list.length - 1 ? ctx.list[idx + 1] : null;
          const arrows = document.querySelectorAll('.title-row .nav-arrow');
          // The static HTML has prev arrow first then next; we map by
          // aria-label so the order doesn't matter.
          arrows.forEach(a => {
            const lbl = (a.getAttribute('aria-label') || '').toLowerCase();
            const target = lbl.includes('previous') ? prev
                       : lbl.includes('next')     ? next
                       : null;
            if (target == null) {
              // No neighbour in this direction — visually disable.
              a.classList.add('disabled');
              a.removeAttribute('href');
            } else {
              const padded = String(target).padStart(3, '0');
              a.setAttribute('href', `problems/${padded}.html`);
              a.classList.remove('disabled');
            }
          });
        }
      }
    }
  } catch (_e) {}

  // Reparent the "Uredi LaTeX" toggle button so it overlays the preview
  // pane's top-right corner instead of living in the crop-view's header.
  // The HTML across all 665 per-problem pages still has the button inside
  // the crop pane, so we move it here at runtime. CSS in styles.css
  // positions it absolutely once it lives inside .pane.
  const editLatexBtn = document.querySelector('.edit-latex-btn');
  const previewPane  = document.querySelector('.problem-body .pane:not(.latex-pane)');
  if (editLatexBtn && previewPane && !previewPane.contains(editLatexBtn)) {
    previewPane.appendChild(editLatexBtn);
    previewPane.classList.add('has-edit-latex-overlay');
  }

  // -------- LaTeX --------
  // Textbook problems (and any Matura problem that hasn't been transcribed
  // yet) start with empty LaTeX. We still render the same Preview / LaTeX
  // / crop layout — the preview just shows the body crop image until the
  // user types a transcript.
  //
  // If the local override is an empty string but the build-time LaTeX is
  // non-empty, fall through to the build-time value. This happens when a
  // user once cleared the textarea for a problem that later gained a
  // build-time transcript (e.g. problem 19 after _transcripts.json was
  // updated) — without this fall-through, the stale empty override would
  // hide the new transcript forever.
  if (state.latex === '' && meta.latex) {
    ta.value = meta.latex;
  } else {
    ta.value = state.latex !== undefined ? state.latex : meta.latex;
  }
  // Attach the lightweight LaTeX colour-highlighter overlay so the
  // editor is more readable. The textarea content is the source of
  // truth; the highlighter mirrors it onto an aria-hidden <pre>.
  installLatexHighlighter(ta);

  // Render the preview. Two cases:
  //   • No LaTeX yet            → body crop image (textbook fallback).
  //   • LaTeX present (default) → LaTeX → HTML render (with TikZ → SVG).
  // Per-figure original-image toggles live INSIDE each .tex-tikz block and
  // are wired by installTikzOrigToggles() after every preview render.
  // Compose the live cropMeta (page_image + EFFECTIVE bbox + page_size)
  // for the preview canvas. The bbox comes from effectiveState so the
  // preview always reflects the user's current crop selection — even
  // mid-drag in the editor. Callers refresh by re-invoking updatePreview.
  // Source-of-truth is meta.instances[0] (NOT top-level meta.page_image,
  // which isn't populated): every problem-page render builds an
  // `instances` array via the build's normalisation pass even for
  // image-only matura entries.
  function liveCropMeta() {
    const inst = (meta.instances && meta.instances[0]) || null;
    if (!inst || !inst.page_image || !inst.page_size) return null;
    const s = effectiveState(meta.n);
    let bbox = null;
    if (s.bboxes && s.bboxes[0]) bbox = s.bboxes[0].slice();
    else if (Array.isArray(s.bbox)) bbox = s.bbox.slice();
    else if (Array.isArray(inst.bbox_default)) bbox = inst.bbox_default.slice();
    if (!bbox) return null;
    return {
      page_image: inst.page_image,
      page_size:  inst.page_size,
      bbox:       bbox,
    };
  }
  function updatePreview(hydrateTikz) {
    if (!ta.value) {
      // No LaTeX yet — show the body crop. Prefer the live page-image+
      // bbox so the preview re-renders as the user drags the crop;
      // fall back to the pre-baked body_image for problems that don't
      // carry a page_image (textbook flat crops).
      const cropMeta = liveCropMeta();
      if (cropMeta) {
        renderProblemBody(preview, { n: meta.n, cropMeta: cropMeta });
      } else if (meta.body_image) {
        renderProblemBody(preview, { n: meta.n, bodyImage: meta.body_image });
      } else {
        renderTeXPreview(ta.value, preview, meta.n, meta.tikz_count, hydrateTikz,
                         meta.tikz_originals || []);
      }
    } else {
      renderTeXPreview(ta.value, preview, meta.n, meta.tikz_count, hydrateTikz,
                       meta.tikz_originals || []);
    }
    installTikzOrigToggles(preview, meta.n, () => updatePreview(false));
  }

  // On first render, only hit the /tikz backend if the LaTeX has been edited
  // away from the build-time source — otherwise the pre-rendered SVGs that
  // ship with the page are already correct and there's no point waiting for
  // a network round-trip.
  const initialHydrate = !!ta.value && ta.value !== meta.latex;
  updatePreview(initialHydrate);
  if (!initialHydrate && ta.value) {
    // Pre-fetch each build-time SVG as text and stash it as the hydrator's
    // "last successful render" for that figure. So when the user first
    // edits the LaTeX, the placeholder is filled synchronously with the
    // correct figure (instead of flashing "rendering TikZ…").
    primeTikzCacheFromBuildTime(preview);
  }

  let timer;
  ta.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const s = loadState(id);
      // Drop the override when it matches the build-time value, or when
      // the textarea is cleared on a problem that has a build-time
      // transcript. This keeps stale `state.latex = ""` from hiding the
      // baseline (see also the load-side fall-through above).
      if (ta.value === meta.latex || (ta.value === '' && meta.latex)) {
        delete s.latex;
      } else {
        s.latex = ta.value;
      }
      saveState(id, s);
      // Hydrate TikZ live: every keystroke (after debounce) re-fetches a
      // fresh SVG from pdflatex; identical sources are served from cache.
      updatePreview(!!ta.value);
      // Push counter is derived from pendingChanges() — rebuild it now so
      // the badge reflects the new edit without waiting for a page refresh.
      const bar = document.getElementById('gh-sync');
      if (bar && typeof bar._refresh === 'function') bar._refresh();
    }, 250);
  });

  // -------- Crops (one editor per instance) --------
  // localStorage layout for bboxes:
  //   state.bboxes = { "0": [x1,y1,x2,y2], "1": [...] }
  //   Legacy state.bbox migrates to state.bboxes["0"].
  function getBbox(idx, fallback) {
    const s = effectiveState(id);
    if (s.bboxes && s.bboxes[idx]) return s.bboxes[idx].slice();
    if (idx === 0 && Array.isArray(s.bbox)) return s.bbox.slice();
    return fallback ? fallback.slice() : null;
  }
  function setBbox(idx, bbox) {
    const s = loadState(id);
    s.bboxes = s.bboxes || {};
    s.bboxes[idx] = bbox.slice();
    // Drop legacy single-bbox entry once we adopt the map.
    delete s.bbox;
    saveState(id, s);
  }
  function clearBbox(idx) {
    const s = loadState(id);
    if (s.bboxes) {
      delete s.bboxes[idx];
      if (Object.keys(s.bboxes).length === 0) delete s.bboxes;
    }
    if (idx === 0) delete s.bbox;
    saveState(id, s);
  }

  // Single crop section — only one .instance-block lives in the DOM
  // and the dropdown swaps which Matura instance it is reading from in
  // place (no duplicate DOM, no hidden siblings). All the per-button
  // handlers below close over MUTABLE `activeInst` / `activeIdx`
  // variables so they always act on the currently-selected instance.
  const instances = meta.instances || [];
  const cropView    = document.getElementById('crop-view-0');
  const cropCanvas  = document.getElementById('crop-canvas-0');
  const editor      = document.getElementById('crop-editor-0');
  const fullCanvas  = document.getElementById('full-page-canvas-0');
  const selectionBox = document.getElementById('selection-box-0');
  const editBtn     = document.querySelector('.edit-crop-btn[data-instance="0"]');
  const saveBtn     = document.querySelector('.save-crop-btn[data-instance="0"]');
  const cancelBtn   = document.querySelector('.cancel-crop-btn[data-instance="0"]');
  const labelEl     = document.getElementById('instance-label');

  if (cropView && cropCanvas && instances.length > 0) {
    let activeIdx  = 0;
    let activeInst = instances[activeIdx];
    let currentBbox = getBbox(activeIdx, activeInst.bbox_default || [0, 0, 100, 100]);
    let pendingBbox = null;
    let pageLoaded = false;
    let editorScale = 1;
    let dragStart = null;
    let pageImg = new Image();

    function _instLabel(inst) {
      const pid = inst.paper_id || '';
      const yr  = /^\d{4}/.test(pid) ? pid.slice(0, 4) : '';
      // Drop the redundant "Izpitna " prefix — see the Python
      // _inst_label helper for the same shortening.
      let pola = (inst.pola || '').trim();
      if (/^izpitna\s+/i.test(pola)) pola = pola.replace(/^izpitna\s+/i, '');
      // Capitalize "pola N" → "Pola N".
      if (pola && pola[0] >= 'a' && pola[0] <= 'z') {
        pola = pola[0].toUpperCase() + pola.slice(1);
      }
      return [yr, inst.season, pola, inst.level].filter(Boolean).join(' · ');
    }

    // Re-bind everything that depends on the active instance: the page
    // image, the bbox, the label. Called once on initial load and again
    // every time the picker changes.
    function loadActiveInstance(newIdx) {
      activeIdx  = newIdx;
      activeInst = instances[activeIdx];
      currentBbox = getBbox(activeIdx, activeInst.bbox_default || [0, 0, 100, 100]);
      pendingBbox = null;
      pageLoaded = false;
      if (labelEl) labelEl.textContent = _instLabel(activeInst) || 'Original';
      // Hide editor if it was open on the previous instance.
      if (editor) editor.hidden = true;
      cropView.hidden = false;
      // Capture a LOCAL reference to this load so a stale load event
      // from a previous image (e.g. user clicks the picker twice in
      // quick succession) can't overwrite the now-current crop. We
      // also snapshot the bbox + page_size, since `currentBbox` and
      // `activeInst` may be reassigned before this image finishes
      // loading.
      const myImg  = new Image();
      const myBbox = currentBbox;
      const myPageSize = activeInst.page_size;
      const myIdx  = activeIdx;
      pageImg = myImg;
      myImg.addEventListener('load', () => {
        if (pageImg !== myImg) return;          // a newer load supersedes this
        pageLoaded = true;
        drawCropFromImage(cropCanvas, myImg, myBbox, myPageSize);
        // If the user had "Cela stran" (full-page) toggled ON when the
        // page mounted, applyFullPageState ran before the image was
        // ready and fell through to the else branch (which hides the
        // editor). Now that pageLoaded is true, re-apply so the editor
        // actually opens in read-only mode. Without this, body has the
        // full-page-on class (CSS-hiding .crop-view) AND the editor is
        // hidden → the whole crop section disappears after SPA-navigating
        // to another problem while full-page is on.
        if (localStorage.getItem('full-page-on') === '1') {
          applyFullPageState();
        }
      });
      myImg.addEventListener('error', () => {
        if (pageImg !== myImg) return;
        const ctx = cropCanvas.getContext('2d');
        cropCanvas.width = 400; cropCanvas.height = 80;
        ctx.fillStyle = '#fee'; ctx.fillRect(0, 0, 400, 80);
        ctx.fillStyle = '#900';
        ctx.font = '14px sans-serif';
        ctx.fillText('(source page image not available)', 10, 45);
      });
      if (activeInst.page_image) myImg.src = activeInst.page_image;
    }

    function refresh() {
      if (pageLoaded) drawCropFromImage(cropCanvas, pageImg, currentBbox, activeInst.page_size);
    }
    function show() { cropView.hidden = true; editor.hidden = false; }
    function hide() { editor.hidden = true; cropView.hidden = false; }

    if (editBtn) editBtn.addEventListener('click', () => {
      if (!pageLoaded) return;
      pendingBbox = currentBbox.slice();
      // Make sure selection rectangle + Save are visible (in case the user
      // previously opened "Full page" mode which hid them).
      editor.classList.remove('readonly');
      if (saveBtn) saveBtn.style.display = '';
      show();
      setupEditor();
      if (saveBtn) saveBtn.disabled = false;
    });
    // "Full page" — persistent toggle. When ON, the editor shows the
    // whole page image (read-only, no bbox selection, no Save button)
    // and that preference is remembered across all problem pages. The
    // crop-view header is hidden (the editor's own header carries the
    // paper title + Cancel button instead).
    const fullPageBtn = document.querySelector('.full-page-btn[data-instance="0"]');
    function applyFullPageState() {
      const on = localStorage.getItem('full-page-on') === '1';
      document.body.classList.toggle('full-page-on', on);
      if (on && pageLoaded) {
        pendingBbox = null;
        editor.classList.add('readonly');
        if (saveBtn) saveBtn.style.display = 'none';
        // Pull the original instance label into the editor header.
        try {
          const lbl = document.getElementById('instance-label');
          const edH = editor.querySelector('.pane-header');
          if (lbl && edH) {
            let edLbl = edH.querySelector('.full-page-label');
            if (!edLbl) {
              edLbl = document.createElement('h3');
              edLbl.className = 'full-page-label';
              edLbl.style.margin = '0';
              edLbl.style.fontSize = '1rem';
              edLbl.style.fontWeight = '600';
              edH.insertBefore(edLbl, edH.firstChild);
            }
            edLbl.textContent = lbl.textContent;
          }
        } catch (_e) {}
        show();
        setupEditor();
        if (selectionBox) selectionBox.style.display = 'none';
      } else {
        editor.classList.remove('readonly');
        if (saveBtn) saveBtn.style.display = '';
        hide();
        const edLbl = editor.querySelector('.full-page-label');
        if (edLbl) edLbl.remove();
      }
      if (fullPageBtn) {
        fullPageBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
        fullPageBtn.classList.toggle('active', on);
      }
    }
    if (fullPageBtn) fullPageBtn.addEventListener('click', () => {
      const cur = localStorage.getItem('full-page-on') === '1';
      localStorage.setItem('full-page-on', cur ? '0' : '1');
      applyFullPageState();
    });
    // Apply persisted state on init (after a tick so pageImg has a chance
    // to load — if it isn't ready yet, the inline pageLoaded onload also
    // triggers a re-application).
    setTimeout(applyFullPageState, 0);
    if (cancelBtn) cancelBtn.addEventListener('click', () => {
      // In full-page mode, Cancel turns OFF the persistent toggle so the
      // user returns to the normal crop view.
      if (localStorage.getItem('full-page-on') === '1') {
        localStorage.setItem('full-page-on', '0');
        applyFullPageState();
        return;
      }
      pendingBbox = null;
      hide();
    });

    // "Edit LaTeX" — toggle the LaTeX pane back into the layout (signed-in
    // users only; the button is CSS-hidden when signed out).
    const editLatexBtn = document.querySelector('.edit-latex-btn');
    if (editLatexBtn) {
      // Initial state: persisted across page loads
      const showLatex = localStorage.getItem('show-latex') === '1';
      if (showLatex) {
        document.body.classList.add('show-latex');
        editLatexBtn.classList.add('active');
        editLatexBtn.setAttribute('aria-pressed', 'true');
      }
      editLatexBtn.addEventListener('click', () => {
        const on = document.body.classList.toggle('show-latex');
        editLatexBtn.classList.toggle('active', on);
        editLatexBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
        localStorage.setItem('show-latex', on ? '1' : '0');
      });
    }
    if (saveBtn) saveBtn.addEventListener('click', () => {
      if (!pendingBbox) return;
      currentBbox = pendingBbox.slice();
      setBbox(activeIdx, currentBbox);
      const s = loadState(id);
      s.outdated = true;
      saveState(id, s);
      updateBadge(true);
      refresh();
      hide();
      // For image-only matura previews the body pane is drawn from
      // page_image+bbox via canvas — re-render so the new crop shows
      // immediately. Only relevant when the active instance is the
      // first one (which is what the preview is keyed to).
      if (activeIdx === 0 && typeof updatePreview === 'function') {
        updatePreview(false);
      }
      const bar = document.getElementById('gh-sync');
      if (bar && typeof bar._refresh === 'function') bar._refresh();
    });
    function setupEditor() {
      const [imgW, imgH] = activeInst.page_size;
      const isFullPage = document.body.classList.contains('full-page-on');
      // Full page (read-only) mode uses the full viewport width so the
      // page reads at high resolution. Edit-crop mode keeps the smaller
      // working size (so dragging the selection is responsive on a
      // typical desktop layout).
      const viewportW = document.documentElement.clientWidth - 40;
      const viewportH = (window.innerHeight || 900) - 100;
      const maxW = isFullPage
        ? Math.min(imgW, viewportW)
        : Math.min(900, viewportW);
      const maxH = isFullPage
        ? Math.min(imgH, viewportH * 1.5)
        : 700;
      const scale = Math.min(maxW / imgW, maxH / imgH);
      editorScale = scale;
      // Render the canvas with a device-pixel-ratio multiplier so the
      // image is crisp on retina/HiDPI screens. The CSS width/height stay
      // at the layout size; the backing store is dpr× larger.
      const dpr = window.devicePixelRatio || 1;
      const cssW = Math.round(imgW * scale);
      const cssH = Math.round(imgH * scale);
      fullCanvas.style.width  = cssW + 'px';
      fullCanvas.style.height = cssH + 'px';
      fullCanvas.width  = Math.round(cssW * dpr);
      fullCanvas.height = Math.round(cssH * dpr);
      const ctx = fullCanvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, cssW, cssH);
      ctx.drawImage(pageImg, 0, 0, cssW, cssH);
      drawSelection(pendingBbox);
    }
    function drawSelection(bbox) {
      if (!bbox) { selectionBox.style.display = 'none'; return; }
      const [x1, y1, x2, y2] = bbox;
      selectionBox.style.display = 'block';
      selectionBox.style.left   = (x1 * editorScale) + 'px';
      selectionBox.style.top    = (y1 * editorScale) + 'px';
      selectionBox.style.width  = ((x2 - x1) * editorScale) + 'px';
      selectionBox.style.height = ((y2 - y1) * editorScale) + 'px';
    }
    function pointerToImage(e) {
      const rect = fullCanvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      return [
        clamp(Math.round(px / editorScale), 0, activeInst.page_size[0]),
        clamp(Math.round(py / editorScale), 0, activeInst.page_size[1]),
      ];
    }
    fullCanvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      // Read-only "Full page" mode — no bbox dragging allowed
      if (editor.classList.contains('readonly')) return;
      e.preventDefault();
      dragStart = pointerToImage(e);
      pendingBbox = [dragStart[0], dragStart[1], dragStart[0], dragStart[1]];
      drawSelection(pendingBbox);
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragStart) return;
      const [x, y] = pointerToImage(e);
      pendingBbox = [
        Math.min(dragStart[0], x), Math.min(dragStart[1], y),
        Math.max(dragStart[0], x), Math.max(dragStart[1], y),
      ];
      drawSelection(pendingBbox);
    });
    window.addEventListener('mouseup', () => { dragStart = null; });
    fullCanvas.addEventListener('touchstart', (e) => {
      if (!e.touches.length) return;
      if (editor.classList.contains('readonly')) return;
      e.preventDefault();
      dragStart = pointerToImage(e.touches[0]);
      pendingBbox = [dragStart[0], dragStart[1], dragStart[0], dragStart[1]];
      drawSelection(pendingBbox);
    }, { passive: false });
    window.addEventListener('touchmove', (e) => {
      if (!dragStart || !e.touches.length) return;
      const [x, y] = pointerToImage(e.touches[0]);
      pendingBbox = [
        Math.min(dragStart[0], x), Math.min(dragStart[1], y),
        Math.max(dragStart[0], x), Math.max(dragStart[1], y),
      ];
      drawSelection(pendingBbox);
    }, { passive: true });
    window.addEventListener('touchend', () => { dragStart = null; });

    // Initial load.
    loadActiveInstance(0);

    // Picker swaps the source. When the dropdown changes we reload the
    // active instance (image + bbox + label) in place — no DOM swap.
    const picker = document.getElementById('instance-picker');
    if (picker) {
      picker.addEventListener('change', (e) => {
        const newIdx = parseInt(e.target.value, 10);
        if (Number.isInteger(newIdx) && newIdx >= 0 && newIdx < instances.length) {
          loadActiveInstance(newIdx);
        }
      });
    }
  }

  // -------- Approve --------
  // Click the self chip to toggle whether MY login is in approved_by.
  // Other approvers are rendered as read-only chips to the left.
  // Blocked while open comments exist — outstanding feedback must be
  // resolved before anyone can approve.
  async function toggleSelfApproval() {
    let myName = getName();
    if (!myName) {
      if (getToken()) await ensureNameFromToken();
      myName = getName();
    }
    if (!myName) {
      alert('Prijavi se za odobritev (gumb Prijava).');
      return;
    }
    const eff = effectiveState(id);
    // Allow REMOVING own approval even with open comments — useful if
    // the approver retracted because of the comment thread.
    const cur = approverList(eff.approved_by);
    const meIn = cur.includes(myName);
    if (!meIn && getEffectiveComments(id).length > 0) {
      alert('Nalogo lahko odobriš šele, ko so vsi komentarji odstranjeni.');
      return;
    }
    const s = loadState(id);
    const next = meIn ? cur.filter(x => x !== myName) : cur.concat(myName);
    next.sort();
    s.approved_by = next.length > 0 ? next : null;
    saveState(id, s);
    renderApprovers();
    const bar = document.getElementById('gh-sync');
    if (bar && typeof bar._refresh === 'function') bar._refresh();
  }

  // -------- Comments thread --------
  // composerOpen / composerDraft are declared at the top of
  // initProblemPage so that the dropdown handlers above (which run
  // during initial render) can safely reference them.
  function openComposer(draft) {
    composerOpen = true;
    composerDraft = draft || '';
    // The composer lives inside the dropdown — opening the composer
    // forces the dropdown open so the textarea is visible.
    commentsDropdownOpen = true;
    if (commentsToggle) commentsToggle.setAttribute('aria-expanded', 'true');
    renderComments();
    // Focus + place caret at end after the textarea is in the DOM.
    setTimeout(() => {
      const ta = commentsRoot.querySelector('.comment-composer textarea');
      if (ta) {
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
      }
    }, 0);
  }
  function closeComposer() {
    composerOpen = false;
    composerDraft = '';
    renderComments();
  }
  function submitComposer() {
    const text = composerDraft.trim();
    if (!text) { closeComposer(); return; }
    addCommentTo(id, text);
    // Dismiss the whole dropdown after a successful post — user has
    // delivered their feedback, no need to keep the panel open.
    closeCommentsDropdown();
    renderApprovers();           // re-render so the chip reflects gated state
    if (badge) updateBadge(effectiveState(id).outdated);
    const bar = document.getElementById('gh-sync');
    if (bar && typeof bar._refresh === 'function') bar._refresh();
  }
  function deleteCommentById(commentId) {
    removeCommentFrom(id, commentId);
    renderComments();
    renderApprovers();           // gating may have lifted
    if (badge) updateBadge(effectiveState(id).outdated);
    const bar = document.getElementById('gh-sync');
    if (bar && typeof bar._refresh === 'function') bar._refresh();
  }

  function renderComments() {
    refreshCommentsToggle();
    if (!commentsRoot) return;
    const list = getEffectiveComments(id);
    const signedIn = (typeof isSignedIn === 'function')
      ? isSignedIn() : !!getToken();
    // The thread is now a dropdown panel — it's only visible when the
    // user has explicitly opened it (toggle click) AND has anything to
    // see (either existing comments or the composer for signed-in
    // users). Signed-out users never see the panel.
    const haveContent = list.length > 0 || (signedIn && composerOpen);
    const show = commentsDropdownOpen && signedIn && haveContent;
    commentsRoot.hidden = !show;
    commentsRoot.innerHTML = '';
    if (!show) return;

    // Header
    const header = document.createElement('div');
    header.className = 'comments-header';
    header.innerHTML = `<strong>Komentarji</strong>` +
      (list.length ? ` <span class="comments-count">(${list.length})</span>` : '');
    commentsRoot.appendChild(header);

    // Existing comments
    if (list.length) {
      const thread = document.createElement('div');
      thread.className = 'comments-list';
      // Stable chronological order (oldest first, newest at bottom).
      const sorted = list.slice().sort((a, b) =>
        String(a.ts || '').localeCompare(String(b.ts || '')));
      for (const c of sorted) {
        const bubble = document.createElement('div');
        bubble.className = 'comment-bubble';
        const author = (c.author || 'neznan');
        const dn = displayNameFor(author);
        const tsStr = c.ts ? formatRelative(c.ts) : '';
        const head = document.createElement('div');
        head.className = 'comment-head';
        head.innerHTML =
          `<span class="comment-author">${escapeHtml(dn)}</span>` +
          (tsStr ? `<span class="comment-ts">${escapeHtml(tsStr)}</span>` : '');
        if (canDeleteComment(c)) {
          const del = document.createElement('button');
          del.type = 'button';
          del.className = 'comment-delete';
          del.title = 'Odstrani komentar';
          del.textContent = '×';
          del.addEventListener('click', () => deleteCommentById(c.id));
          head.appendChild(del);
        }
        const body = document.createElement('div');
        body.className = 'comment-body';
        body.textContent = c.text || '';
        bubble.appendChild(head);
        bubble.appendChild(body);
        thread.appendChild(bubble);
      }
      commentsRoot.appendChild(thread);
    }

    // Composer / add-button
    if (signedIn) {
      if (composerOpen) {
        const composer = document.createElement('div');
        composer.className = 'comment-composer';
        const ta = document.createElement('textarea');
        ta.placeholder = 'Tvoj komentar…';
        ta.value = composerDraft;
        ta.addEventListener('input', () => { composerDraft = ta.value; });
        ta.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            submitComposer();
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            closeComposer();
          }
        });
        const actions = document.createElement('div');
        actions.className = 'comment-composer-actions';
        const submit = document.createElement('button');
        submit.type = 'button';
        submit.className = 'primary';
        submit.textContent = 'Objavi';
        submit.addEventListener('click', submitComposer);
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.textContent = 'Prekliči';
        cancel.addEventListener('click', closeComposer);
        actions.appendChild(submit);
        actions.appendChild(cancel);
        composer.appendChild(ta);
        composer.appendChild(actions);
        commentsRoot.appendChild(composer);
      } else {
        const add = document.createElement('button');
        add.type = 'button';
        add.className = 'comment-add-btn';
        add.textContent = '+ Dodaj komentar';
        add.addEventListener('click', () => openComposer(''));
        commentsRoot.appendChild(add);
      }
    }
  }

  // Quick & locale-friendly relative timestamp ("pred 3 min", "danes
  // 14:32"). Falls back to ISO if Intl is unavailable.
  function formatRelative(iso) {
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return '';
      const now = new Date();
      const diffMs = now - d;
      const mins = Math.round(diffMs / 60000);
      if (mins < 1)  return 'pravkar';
      if (mins < 60) return `pred ${mins} min`;
      const hrs = Math.round(mins / 60);
      if (hrs < 24)  return `pred ${hrs} h`;
      const days = Math.round(hrs / 24);
      if (days < 7)  return `pred ${days} d`;
      return d.toLocaleDateString('sl-SI', { day: 'numeric', month: 'short', year: 'numeric' });
    } catch { return ''; }
  }

  function renderApprovers() {
    if (!document.getElementById('approvers')) return;
    const eff       = effectiveState(id);
    const list      = approverList(eff.approved_by);
    const me        = getName();
    // Approval requires a name, but not a GitHub token — name-only
    // (export-only) signed-in users can mark themselves as approvers
    // just like token users. Their approvals land in the local pending
    // changes blob that gets serialized by the Export button.
    const signedIn  = (typeof isSignedIn === 'function' ? isSignedIn() : !!getToken()) && !!me;
    const others    = signedIn ? list.filter(x => x !== me) : list.slice();
    const meIn      = signedIn && list.includes(me);

    approversEl.innerHTML = '';
    // Other approvers (read-only chips), in stable display order.
    for (const login of others.slice().sort()) {
      const chip = document.createElement('span');
      chip.className = 'approval-chip approval-chip--other';
      chip.title = login;
      chip.textContent = `${displayNameFor(login)} ✓`;
      approversEl.appendChild(chip);
    }
    // Self chip is only meaningful for signed-in users. When signed out,
    // visitors see other approvers but no toggle / status of their own.
    if (signedIn) {
      const selfChip = document.createElement('button');
      selfChip.type = 'button';
      selfChip.id   = 'self-approval-chip';
      selfChip.className = 'approval-chip approval-chip--self '
                         + (meIn ? 'is-approved' : 'is-unapproved');
      selfChip.title = meIn
        ? 'Click to remove your approval'
        : 'Click to approve';
      const label = displayNameFor(me);
      const mark  = meIn ? '✓' : '×';
      selfChip.innerHTML =
        `<span class="self-name">${escapeHtml(label)}</span>`
      + `<span class="self-mark">${mark}</span>`;
      selfChip.addEventListener('click', toggleSelfApproval);
      approversEl.appendChild(selfChip);
    }
    // The ✓/⚠ outdated badge is also signed-in-only — visitors who can't
    // push shouldn't be able to flip the flag.
    badge.hidden = !signedIn;
  }

  // Common wiring used by both Matura and Textbook problem pages:
  // status-badge toggle (Matura only — Textbook problems aren't outdate-able)
  // and the per-problem JSON export button.
  function wireExportAndBadge() {
    if (badge) {
      // The legacy standalone ✓/⚠ button has been replaced by the
      // status half of the split-pill comments toggle. Hide it from
      // view, but keep the listener wired (delegating to flipOutdated)
      // so any old code that still triggers the badge click — e.g.
      // tests, automation, embedded shells — continues to work.
      badge.hidden = true;
      badge.addEventListener('click', flipOutdated);
    }
    // exportBtn is the per-problem #export-changes button. It was removed
    // from the per-problem HTML in a recent edit, so this element will be
    // null on shipped pages — guard against the null reference so the
    // whole init() doesn't blow up (which would leave Preview + Crop blank).
    if (exportBtn) {
      exportBtn.addEventListener('click', () => {
        const s = loadState(id);
        const blob = new Blob([JSON.stringify({id, ...s}, null, 2)],
          { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `prob-${String(id).padStart(3,'0')}-changes.json`;
        document.body.appendChild(a); a.click(); a.remove();
        URL.revokeObjectURL(url);
      });
    }
  }

  function updateBadge(outdated) {
    if (!badge) return;
    if (outdated) {
      badge.textContent = '⚠';
      badge.title = 'Transcript needs redoing — click to mark up to date';
      badge.className = 'status-badge outdated';
    } else {
      badge.textContent = '✓';
      badge.title = 'Up to date — click to flag as needing redo';
      badge.className = 'status-badge ok';
    }
  }

}

// ---------- Search page ----------------------------------------------------
// Live filter UI over window.PROBLEMS (embedded in search.html). Every filter
// input triggers re-render — there's no submit button.
async function initSearchPage(opts) {
  await bootstrapData();
  // Same function powers (a) the standalone search.html page and (b) the
  // "Add a problem" modal opened from the Finishing tab. The opts object
  // lets the caller swap out the Add-button semantics:
  //   isMarked    : (n) => bool       — show the "in" state for problem n
  //   onAdd       : (n) => void       — clicked the Add button
  //   onAddAll    : (ns) => void      — clicked "Add all"
  //   addLabel    : string            — Add-button text in default state
  //   markedLabel : string            — Add-button text in "in" state
  //   markedDisabled : bool           — disable button when "in"
  //   markedClass : string            — extra CSS class on cards in "in" state
  //   showEditLink: bool              — show the "Edit" link next to Add
  //   stateEvent  : string            — name of event to listen for to refresh
  //   skipPageInit: bool              — skip the page-level init helpers
  opts = opts || {};
  // Default semantics now target the EXAM directly (the Collection
  // concept is gone). Add toggles membership; "Add all" appends every
  // currently-filtered problem to the exam.
  const isMarked        = opts.isMarked   || ((n) => getExam().includes(Number(n)));
  const onAdd           = opts.onAdd      || ((n) => {
    const cur = getExam();
    const has = cur.includes(Number(n));
    setExam(has ? cur.filter(x => x !== Number(n)) : [...cur, Number(n)]);
  });
  const onAddAll        = opts.onAddAll   || ((ns) => {
    const cur = getExam();
    const set = new Set(cur);
    const toAdd = ns.filter(n => !set.has(Number(n))).map(Number);
    if (toAdd.length) setExam([...cur, ...toAdd]);
  });
  const addLabel        = opts.addLabel    || '+';
  const markedLabel     = opts.markedLabel || '×';
  const markedDisabled  = !!opts.markedDisabled;
  const markedClass     = opts.markedClass || '';
  const showEditLink    = opts.showEditLink !== false;
  const stateEvent      = opts.stateEvent  || 'exam-changed';

  if (!opts.skipPageInit) {
    await fetchRemoteData();
    migrateLocalTopics();
    migrateLocalBboxes();
    initMenuBar();
    initSyncBar();
    initCollectionBar();
    await ensureNameFromToken();
  }

  const PROBLEMS = (window.PROBLEMS || []).slice();
  if (PROBLEMS.length === 0) return;

  // Helper: gather unique values across a multi-valued field per problem.
  function gather(arr, field) {
    const out = new Set();
    arr.forEach(p => (p[field] || []).forEach(v => v && out.add(v)));
    return [...out];
  }
  function flatPointsNs() {
    const out = [];
    PROBLEMS.forEach(p => (p.points_ns || []).forEach(n => out.push(n)));
    return out;
  }

  // Compute available ranges/options from data. Textbook problems carry
  // year="" (an empty string), so parseInt → NaN and Math.min over a
  // NaN-containing array returns NaN — which would render the year
  // input as empty and break the range default. Filter to valid ints.
  const yearVals = PROBLEMS.map(p => parseInt(p.year, 10)).filter(n => !isNaN(n));
  const yearMin = yearVals.length ? Math.min(...yearVals) : 0;
  const yearMax = yearVals.length ? Math.max(...yearVals) : 0;
  const ptsArr  = flatPointsNs();
  const pointsMin = ptsArr.length ? Math.min(...ptsArr) : 0;
  const pointsMax = ptsArr.length ? Math.max(...ptsArr) : 0;
  const allSources  = [...new Set(PROBLEMS.map(p => p.source).filter(Boolean))];
  const allPolas    = gather(PROBLEMS, 'polas_n').sort();
  const allLevels   = gather(PROBLEMS, 'levels')
                        .sort((a, b) => (LEVEL_ORDER_JS[a]||9) - (LEVEL_ORDER_JS[b]||9));
  const allSections = gather(PROBLEMS, 'section_letters').sort();
  // Section letters live on both Matura ("A"/"B"/"C") and Textbook
  // ("Kotne", …) problems. Split them so we can put each variant under
  // its own source-coloured panel — and so the Source toggle can hide
  // the irrelevant ones.
  function sectionsBySource(src) {
    const out = new Set();
    PROBLEMS.forEach(p => {
      if (p.source !== src) return;
      (p.section_letters || []).forEach(v => v && out.add(v));
    });
    return [...out].sort();
  }
  const maturaSections   = sectionsBySource('Matura');
  const textbookSections = sectionsBySource('Textbook');
  // Topics vocabulary = union of master + actually-used (incl any custom)
  const usedTopics = new Set();
  PROBLEMS.forEach(p => {
    effectiveTopics(p.n, p.topics).forEach(t => usedTopics.add(t));
  });
  const allTopicsArr = [...new Set([...ALL_TOPICS, ...Array.from(usedTopics)])];

  // Filter state — persisted to localStorage so the page remembers chip
  // choices across refresh. Values stored as plain arrays/numbers and
  // reconstructed into Sets on load. Stale keys (e.g. a renamed topic)
  // are silently dropped.
  const SEARCH_FILTER_KEY = (opts.filterStateKey || 'searchFilterState_v1');
  let savedState = null;
  try {
    const raw = window.localStorage && window.localStorage.getItem(SEARCH_FILTER_KEY);
    if (raw) savedState = JSON.parse(raw);
  } catch (_e) { savedState = null; }
  function pickSet(savedArr, allArr) {
    if (!Array.isArray(savedArr)) return new Set(allArr);
    const allowed = new Set(allArr);
    const out = new Set();
    savedArr.forEach(v => { if (allowed.has(v)) out.add(v); });
    return out;
  }
  function pickNum(saved, fallback) {
    const n = parseInt(saved, 10);
    return isNaN(n) ? fallback : n;
  }
  const state = savedState ? {
    yearMin:   pickNum(savedState.yearMin,   yearMin),
    yearMax:   pickNum(savedState.yearMax,   yearMax),
    pointsMin: pickNum(savedState.pointsMin, pointsMin),
    pointsMax: pickNum(savedState.pointsMax, pointsMax),
    sources:   pickSet(savedState.sources,   allSources),
    polas:     pickSet(savedState.polas,     allPolas),
    levels:    pickSet(savedState.levels,    allLevels),
    sections:  pickSet(savedState.sections,  allSections),
    topics:    pickSet(savedState.topics,    allTopicsArr),
    keyword:   (savedState.keyword || ''),
  } : {
    yearMin, yearMax, pointsMin, pointsMax,
    sources:  new Set(allSources),
    polas:    new Set(allPolas),
    levels:   new Set(allLevels),
    sections: new Set(allSections),
    topics:   new Set(allTopicsArr),
    keyword:  '',
  };
  function persistFilterState() {
    try {
      if (!window.localStorage) return;
      window.localStorage.setItem(SEARCH_FILTER_KEY, JSON.stringify({
        yearMin: state.yearMin, yearMax: state.yearMax,
        pointsMin: state.pointsMin, pointsMax: state.pointsMax,
        sources:  [...state.sources],
        polas:    [...state.polas],
        levels:   [...state.levels],
        sections: [...state.sections],
        topics:   [...state.topics],
        keyword:  state.keyword || '',
      }));
    } catch (_e) { /* private mode etc — skip */ }
  }

  // Build filter UI
  const root = document.getElementById('filters');
  if (!root) return;
  // The Source-aware panel structure: every filter cell that only
  // applies to Matura (or only to Textbook) lives inside its own
  // tinted panel. Toggling the Source chip flips a class on #filters
  // that hides the irrelevant panel — and the (CSS-hidden) cells stop
  // affecting the layout immediately.
  const hasTextbookSecs = textbookSections.length > 0;
  root.innerHTML = `
    <div class="filter-cell filter-keyword-cell">
      <label class="filter-label" for="f-keyword">Ključna beseda</label>
      <input type="search" id="f-keyword" class="filter-keyword-input"
             placeholder="npr. mediana, integral, …"
             autocomplete="off" spellcheck="false">
    </div>
    <div class="filter-cell filter-source-cell">
      <label class="filter-label">Vir</label>
      <div class="filter-chip-group" id="f-sources">
        ${allSources.map(s => {
          // Only Matura and Textbook have a per-source filter panel — any
          // other source value gets a plain chip (no arrow). The label is
          // localised; the underlying data-val keeps the canonical English
          // name so the filter logic still matches.
          const slug = s === 'Matura' ? 'matura'
                      : s === 'Textbook' ? 'textbook' : '';
          const label = s === 'Textbook' ? 'Učbenik' : s;
          const panelId = slug ? `panel-${slug}` : '';
          return `<span class="filter-source-chip-combo">`
            + `<button type="button" class="filter-chip filter-chip-source filter-chip-source-combo${slug ? ' filter-chip-source-' + slug : ''}" `
            +         `data-val="${escapeHtml(s)}" aria-pressed="true">${escapeHtml(label)}</button>`
            + (panelId
                ? `<button type="button" class="filter-source-arrow" `
                  +         `data-target="${panelId}" aria-expanded="false" `
                  +         `aria-label="Toggle ${escapeHtml(label)} filters">▾</button>`
                : '')
            + `</span>`;
        }).join('')}
      </div>
    </div>
    <div class="filter-panel filter-panel-matura" id="panel-matura" hidden>
      <div class="filter-grid">
        <div class="filter-cell">
          <label class="filter-label">Leto</label>
          <div class="range-inputs">
            <input type="number" id="f-year-min" value="${yearMin}" min="${yearMin}" max="${yearMax}">
            <span>–</span>
            <input type="number" id="f-year-max" value="${yearMax}" min="${yearMin}" max="${yearMax}">
          </div>
        </div>
        <div class="filter-cell">
          <label class="filter-label">Točke</label>
          <div class="range-inputs">
            <input type="number" id="f-points-min" value="${pointsMin}" min="${pointsMin}" max="${pointsMax}">
            <span>–</span>
            <input type="number" id="f-points-max" value="${pointsMax}" min="${pointsMin}" max="${pointsMax}">
          </div>
        </div>
        <div class="filter-cell">
          <label class="filter-label">Pola</label>
          <div class="filter-chip-group" id="f-polas">
            ${allPolas.map(p =>
              `<button type="button" class="filter-chip filter-chip-pola" data-val="${escapeHtml(p)}" aria-pressed="true">${escapeHtml(p)}. pola</button>`
            ).join('')}
          </div>
        </div>
        <div class="filter-cell">
          <label class="filter-label">Nivo</label>
          <div class="filter-chip-group" id="f-levels">
            ${allLevels.map(l =>
              `<button type="button" class="filter-chip filter-chip-level" data-val="${escapeHtml(l)}" aria-pressed="true">${escapeHtml(l)}</button>`
            ).join('')}
          </div>
        </div>
        <div class="filter-cell">
          <label class="filter-label">Del</label>
          <div class="filter-chip-group" id="f-sections-matura">
            ${maturaSections.map(s =>
              `<button type="button" class="filter-chip filter-chip-section" data-val="${escapeHtml(s)}" aria-pressed="true">${escapeHtml(s)}</button>`
            ).join('')}
          </div>
        </div>
      </div>
    </div>
    ${hasTextbookSecs ? `
    <div class="filter-panel filter-panel-textbook" id="panel-textbook" hidden>
      <div class="filter-grid">
        <div class="filter-cell">
          <label class="filter-label">Del</label>
          <div class="filter-chip-group" id="f-sections-textbook">
            ${textbookSections.map(s =>
              `<button type="button" class="filter-chip filter-chip-section filter-chip-section-textbook" data-val="${escapeHtml(s)}" aria-pressed="true">${escapeHtml(s)}</button>`
            ).join('')}
          </div>
        </div>
      </div>
    </div>` : ''}
    <div class="filter-cell topics-cell">
      <div class="filter-label-row">
        <label class="filter-label">Teme</label>
        <div class="topics-actions">
          <button type="button" class="link-btn" id="topics-all">Izberi vse</button>
          <button type="button" class="link-btn" id="topics-none">Izberi nič</button>
        </div>
      </div>
      <div class="filter-topic-chips" id="f-topics"></div>
    </div>
  `;

  // Wire up listeners
  function wireChipGroup(containerId, set) {
    document.getElementById(containerId).addEventListener('click', (e) => {
      const btn = e.target.closest('.filter-chip');
      if (!btn) return;
      e.preventDefault();
      const val = btn.dataset.val;
      const next = btn.getAttribute('aria-pressed') !== 'true';
      btn.setAttribute('aria-pressed', String(next));
      if (next) set.add(val); else set.delete(val);
      // Mirror to same-kind chips in other panels (e.g. Section appears
      // in both Matura and Textbook panels backed by state.sections).
      document.querySelectorAll('#filters .filter-chip[data-val="' + CSS.escape(val) + '"]').forEach(b => {
        if (b === btn) return;
        const sameKind = btn.className.split(' ').some(c =>
          c.startsWith('filter-chip-') && b.classList.contains(c));
        if (sameKind) b.setAttribute('aria-pressed', String(next));
      });
      persistFilterState();
      render();
    });
  }

  // Reconcile every chip's aria-pressed with the (possibly-restored) state
  // so a refreshed page shows the user's last chip picks rather than
  // "everything on".
  function reconcileChipsToState() {
    function flip(containerId, set) {
      const root = document.getElementById(containerId);
      if (!root) return;
      root.querySelectorAll('.filter-chip').forEach(btn => {
        btn.setAttribute('aria-pressed', set.has(btn.dataset.val) ? 'true' : 'false');
      });
    }
    flip('f-sources',  state.sources);
    flip('f-polas',    state.polas);
    flip('f-levels',   state.levels);
    flip('f-sections-matura',   state.sections);
    flip('f-sections-textbook', state.sections);
  }
  reconcileChipsToState();
  // Restore numeric range inputs from saved state too.
  ['f-year-min','f-year-max','f-points-min','f-points-max'].forEach((id, i) => {
    const v = [state.yearMin, state.yearMax, state.pointsMin, state.pointsMax][i];
    const el = document.getElementById(id);
    if (el && !isNaN(v)) el.value = v;
  });

  ['f-year-min','f-year-max','f-points-min','f-points-max'].forEach(id => {
    document.getElementById(id).addEventListener('input', () => {
      state.yearMin   = parseInt(document.getElementById('f-year-min').value, 10);
      state.yearMax   = parseInt(document.getElementById('f-year-max').value, 10);
      state.pointsMin = parseInt(document.getElementById('f-points-min').value, 10);
      state.pointsMax = parseInt(document.getElementById('f-points-max').value, 10);
      persistFilterState();
      render();
    });
  });
  // Keyword search input — debounce slightly so render() doesn't fire
  // on every keystroke.
  const kwInput = document.getElementById('f-keyword');
  if (kwInput) {
    if (state.keyword) kwInput.value = state.keyword;
    let kwTimer = null;
    kwInput.addEventListener('input', () => {
      clearTimeout(kwTimer);
      kwTimer = setTimeout(() => {
        state.keyword = kwInput.value.trim();
        persistFilterState();
        render();
      }, 150);
    });
  }
  wireChipGroup('f-sources',  state.sources);
  wireChipGroup('f-polas',    state.polas);
  wireChipGroup('f-levels',   state.levels);
  wireChipGroup('f-sections-matura',   state.sections);
  if (document.getElementById('f-sections-textbook')) {
    wireChipGroup('f-sections-textbook', state.sections);
  }

  // Source-toggle → show/hide the Matura / Textbook filter panels.
  // We add a class on #filters that CSS uses to display:none the
  // corresponding .filter-panel. Hidden cells stop contributing to the
  // visible filter UI; their chip-state survives, so re-enabling the
  // source restores whatever the user had picked before.
  function syncSourcePanels() {
    root.classList.toggle('no-matura',   !state.sources.has('Matura'));
    root.classList.toggle('no-textbook', !state.sources.has('Textbook'));
  }
  syncSourcePanels();
  document.getElementById('f-sources').addEventListener('click', syncSourcePanels);

  // Source-chip dropdown arrow → expand/collapse the matching filter
  // panel. The arrow lives INSIDE the Source row as a sibling of the
  // toggling chip, so we stop propagation to avoid double-triggering
  // the chip-group click handler (which would deselect the source).
  // Only one panel is open at a time — opening one closes the other.
  const allArrows = document.querySelectorAll('.filter-source-arrow');
  allArrows.forEach(arrow => {
    arrow.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const target = document.getElementById(arrow.dataset.target);
      if (!target) return;
      const willOpen = !!target.hidden;   // current is closed → open it
      // Close every panel + reset every arrow first.
      allArrows.forEach(a => {
        const t = document.getElementById(a.dataset.target);
        if (t) t.hidden = true;
        a.setAttribute('aria-expanded', 'false');
      });
      // Then open the requested one (if we were opening, not toggling-off).
      if (willOpen) {
        target.hidden = false;
        arrow.setAttribute('aria-expanded', 'true');
      }
    });
  });
  // Topic filter: hierarchical groups with synced parent/sub toggle.
  // - Parent is "selected" iff every one of its subs is selected (or, for a
  //   parent with no subs, iff the parent itself is in state.topics).
  // - Click parent → if currently all-selected, deselect parent + all subs;
  //   else select parent + all subs.
  // - Click a sub → toggle just that sub. Then recompute parent: if all subs
  //   are now selected the parent becomes selected (and is added to the
  //   filter set); otherwise the parent is removed from the filter set.
  function subsOf(parent) {
    return Object.keys(TOPIC_PARENT).filter(s => TOPIC_PARENT[s] === parent);
  }
  function parentSelected(parent) {
    const subs = subsOf(parent);
    if (subs.length === 0) return state.topics.has(parent);
    return subs.every(s => state.topics.has(s));
  }
  function setParent(parent, selected) {
    const subs = subsOf(parent);
    if (selected) {
      state.topics.add(parent);
      for (const s of subs) state.topics.add(s);
    } else {
      state.topics.delete(parent);
      for (const s of subs) state.topics.delete(s);
    }
  }
  function syncParentForSub(sub) {
    const parent = TOPIC_PARENT[sub];
    if (!parent) return;
    if (parentSelected(parent)) state.topics.add(parent);
    else                        state.topics.delete(parent);
  }

  // Which main-topic groups currently show their subtopic dropdown.
  // Session-only (not persisted) — all closed by default.
  const openTopicGroups = new Set();

  function renderTopicFilters() {
    const root = document.getElementById('f-topics');
    if (!root) return;
    root.innerHTML = '';
    // Vocab groups: every main from TOPIC_MAIN, with its subs from TOPIC_PARENT
    const groups = [];
    const mainIdx = {};
    TOPIC_MAIN.forEach(m => { mainIdx[m] = groups.length; groups.push({main: m, subs: []}); });
    Object.keys(TOPIC_PARENT).forEach(s => {
      const p = TOPIC_PARENT[s];
      if (p in mainIdx) groups[mainIdx[p]].subs.push(s);
    });
    for (const g of groups) {
      const div = document.createElement('div');
      div.className = 'filter-topic-group';
      // Three visual states: 'true' (all subs selected), 'partial' (some
      // but not all — zebra-striped), 'false' (none / deselected).
      const selCount = g.subs.filter(s => state.topics.has(s)).length;
      const allSel = parentSelected(g.main);
      const partial = g.subs.length > 0 && selCount > 0 && !allSel;
      div.dataset.pressed = allSel ? 'true' : (partial ? 'partial' : 'false');
      const mainBtn = document.createElement('button');
      mainBtn.type = 'button';
      mainBtn.className = 'filter-chip-main';
      mainBtn.dataset.topic = g.main;
      mainBtn.setAttribute('aria-pressed', parentSelected(g.main) ? 'true' : 'false');
      mainBtn.textContent = displayTopicName(g.main)
        + (g.subs.length > 0 && openTopicGroups.has(g.main) ? ':' : '');
      mainBtn.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        setParent(g.main, !parentSelected(g.main));
        persistFilterState();
        renderTopicFilters();
        render();
      });
      div.appendChild(mainBtn);
      if (g.subs.length > 0) {
        // Dropdown arrow — subtopic chips stay hidden until opened.
        const arrow = document.createElement('button');
        arrow.type = 'button';
        arrow.className = 'filter-topic-arrow';
        arrow.setAttribute('aria-expanded', openTopicGroups.has(g.main) ? 'true' : 'false');
        arrow.title = 'Podteme';
        arrow.textContent = '▾';
        arrow.addEventListener('click', (e) => {
          e.preventDefault(); e.stopPropagation();
          if (openTopicGroups.has(g.main)) openTopicGroups.delete(g.main);
          else                             openTopicGroups.add(g.main);
          renderTopicFilters();
        });
        div.appendChild(arrow);
        const subsWrap = document.createElement('span');
        subsWrap.className = 'filter-group-subs';
        if (!openTopicGroups.has(g.main)) subsWrap.hidden = true;
        for (const s of g.subs) {
          const sb = document.createElement('button');
          sb.type = 'button';
          sb.className = 'filter-chip-sub';
          sb.dataset.topic = s;
          sb.setAttribute('aria-pressed', state.topics.has(s) ? 'true' : 'false');
          sb.textContent = displayTopicName(s);
          sb.addEventListener('click', (e) => {
            e.preventDefault(); e.stopPropagation();
            if (state.topics.has(s)) state.topics.delete(s);
            else                     state.topics.add(s);
            syncParentForSub(s);
            persistFilterState();
            renderTopicFilters();
            render();
          });
          subsWrap.appendChild(sb);
        }
        div.appendChild(subsWrap);
      }
      root.appendChild(div);
    }
  }
  renderTopicFilters();

  document.getElementById('topics-all').addEventListener('click', () => {
    state.topics = new Set(allTopicsArr);
    persistFilterState();
    renderTopicFilters();
    render();
  });
  document.getElementById('topics-none').addEventListener('click', () => {
    state.topics.clear();
    persistFilterState();
    renderTopicFilters();
    render();
  });

  // Keyword filter helper. Strips common LaTeX wrappers ($...$, \frac{}{},
  // \begin{}/end{}, comments, control sequences) before matching to make
  // results closer to "what the rendered problem says". Case-insensitive,
  // accent-insensitive substring match. Cached per problem.
  const _kwCache = {};
  function kwHaystack(n) {
    if (n in _kwCache) return _kwCache[n];
    const bodies = (window.PROBLEMS_LATEX || {});
    const entry  = bodies[n] || {};
    const ed     = (typeof effectiveState === 'function') ? effectiveState(n) : {};
    let latex    = (ed && ed.latex !== undefined) ? ed.latex : (entry.latex || '');
    // Strip LaTeX control sequences and braces; keep alphanumerics + spaces.
    let plain = latex
      .replace(/\\[a-zA-Z]+\*?/g, ' ')   // \command, \command*
      .replace(/[{}\[\]]/g, ' ')          // braces and brackets
      .replace(/\$+/g, ' ')               // math delimiters
      .replace(/%[^\n]*/g, ' ')           // comments
      .replace(/\s+/g, ' ')
      .toLowerCase()
      // Slovenian diacritics → plain so "mediana" matches "mediano"-style.
      .replace(/[čć]/g, 'c').replace(/š/g, 's').replace(/ž/g, 'z').replace(/đ/g, 'd');
    _kwCache[n] = plain;
    return plain;
  }

  // Filter + render. A problem matches if its scalar fields are in range
  // and at least one value of each multi-valued field is selected.
  function matches(p) {
    // Approval gate: signed-out viewers see only approved problems by
    // default (toggle in the top-right opts back into the full set).
    if (!shouldShowProblem(p.n)) return false;
    if (!state.sources.has(p.source)) return false;
    // Keyword (substring) filter — applies to all sources. Empty = no filter.
    if (state.keyword) {
      const kw = state.keyword.toLowerCase()
                  .replace(/[čć]/g,'c').replace(/š/g,'s').replace(/ž/g,'z').replace(/đ/g,'d')
                  .trim();
      if (kw && !kwHaystack(p.n).includes(kw)) return false;
    }
    // Textbook problems don't carry the Matura-paper fields (year, season,
    // pola, level, section letter, points), so skip those filters and only
    // honour Source + Topic. (Topics will be filterable once they're tagged.)
    if (p.source === 'Textbook') {
      const topics = effectiveTopics(p.n, p.topics);
      if (topics.length === 0) {
        if (state.topics.size !== allTopicsArr.length) return false;
      } else if (!topics.some(t => state.topics.has(t))) {
        return false;
      }
      return true;
    }
    const yr = parseInt(p.year, 10);
    if (!isNaN(yr) && (yr < state.yearMin || yr > state.yearMax)) return false;
    // Empty multi-value arrays mean "no parsed metadata" — fall
    // through rather than exclude (matura_extra image-only problems
    // carry empty section_letters / polas_n / points_ns).
    const pointsNs = p.points_ns || [];
    if (pointsNs.length > 0 &&
        !pointsNs.some(n => n >= state.pointsMin && n <= state.pointsMax))
      return false;
    const polasN = p.polas_n || [];
    if (polasN.length > 0 && !polasN.some(v => state.polas.has(v))) return false;
    const levels = p.levels || [];
    if (levels.length > 0 && !levels.some(v => state.levels.has(v))) return false;
    const secs = p.section_letters || [];
    if (secs.length > 0 && !secs.some(v => state.sections.has(v))) return false;
    const topics = effectiveTopics(p.n, p.topics);
    if (topics.length === 0) {
      // No topics → only matches if every topic is selected (i.e., no filter)
      if (state.topics.size !== allTopicsArr.length) return false;
    } else if (!topics.some(t => state.topics.has(t))) {
      return false;
    }
    return true;
  }

  const resultsEl = document.getElementById('search-results');
  const countEl   = document.getElementById('result-count');

  // Save the most recent filtered set so "Add all" knows what to add.
  let lastMatches = [];

  // ----- SPA Phase 4: lazy hydration ---------------------------------------
  // Render cycle: build ALL card shells (cheap — just <div>s with the
  // number and Add button), but DEFER the heavy work (LaTeX/figure
  // injection + MathJax typeset) until a card actually scrolls into the
  // viewport. An IntersectionObserver hands us a card the moment its
  // wrap-element gets within `rootMargin` of the viewport, we hydrate
  // it once, then unobserve. This is what keeps the search page snappy
  // when the filtered set is hundreds (or eventually thousands) of
  // problems — the DOM is light, MathJax never touches off-screen
  // cards, and the user only pays for what they actually see.
  let _hydrateObserver = null;
  function _ensureHydrateObserver() {
    if (_hydrateObserver) return _hydrateObserver;
    _hydrateObserver = new IntersectionObserver((entries) => {
      const toRender = [];
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const wrap = entry.target;
        if (wrap.dataset.hydrated === '1') continue;
        wrap.dataset.hydrated = '1';
        _hydrateObserver.unobserve(wrap);
        toRender.push(wrap);
      }
      if (toRender.length === 0) return;
      // Wait until the bodies bundle is loaded before rendering. With
      // Phase 4's `rootMargin: 600px`, this is almost always already
      // resolved by the time the user can scroll a card into view —
      // bootstrapBodies() kicks off at page-load — but await guarantees
      // we never render an empty body.
      bootstrapBodies().then(() => {
        const bodies = window.PROBLEMS_LATEX || {};
        const newBodies = [];
        for (const wrap of toRender) {
          const n = Number(wrap.dataset.n);
          const p = window.__problemsByN ? window.__problemsByN[n] : null;
          if (!p) continue;
          const body = wrap.querySelector('.result-body');
          if (!body) continue;
          // Phase 2: body fields (latex, tikz_count, body_image,
          // tikz_originals) live in PROBLEMS_LATEX. Fall back to the
          // problem record itself for older builds where meta still
          // carried them.
          const bd = bodies[String(p.n)] || {};
          const ed = effectiveState(p.n);
          const latex = (ed.latex !== undefined)
            ? ed.latex
            : (bd.latex !== undefined ? bd.latex : p.latex);
          renderProblemBody(body, {
            n: p.n,
            latex: latex,
            tikzCount: (bd.tikz_count != null ? bd.tikz_count : (p.tikz_count || 0)),
            bodyImage: bd.body_image || p.body_image,
            tikzOriginals: bd.tikz_originals || p.tikz_originals || [],
          });
          newBodies.push(body);
        }
        if (newBodies.length && window.MathJax && window.MathJax.typesetPromise) {
          window.MathJax.typesetPromise(newBodies).catch(() => {});
        }
      });
    }, {
      // Pre-load cards up to one viewport-height ahead of the user so
      // scrolling never reveals an un-rendered card.
      root: null,
      rootMargin: '600px 0px 600px 0px',
      threshold: 0,
    });
    return _hydrateObserver;
  }

  function render() {
    // Apply the active filters first, then drop unapproved problems
    // when the signed-out approval-only toggle is on. shouldShowProblem
    // returns true for signed-in users and when the toggle is off, so
    // this is a no-op outside the "Potrjene naloge" mode.
    const out = PROBLEMS.filter(matches)
                        .filter(p => shouldShowProblem(p.n));
    lastMatches = out;
    countEl.textContent = `${out.length} zadetkov`;
    // Index for the observer callback so it can look up problem data
    // by `n` without scanning the array.
    window.__problemsByN = {};
    for (const p of PROBLEMS) window.__problemsByN[p.n] = p;
    // Tear down the previous observer — its targets are about to be
    // detached from the DOM.
    if (_hydrateObserver) { _hydrateObserver.disconnect(); _hydrateObserver = null; }
    resultsEl.innerHTML = out.map(p => {
      const sel = isMarked(p.n);
      const cls = sel ? ('is-selected ' + markedClass).trim() : '';
      const dis = sel && markedDisabled ? 'disabled' : '';
      const href = showEditLink
        ? `problems/${String(p.n).padStart(3,'0')}.html` : '';
      const dataHref = href ? `data-href="${href}"` : '';
      return `<div class="search-result-wrap" data-n="${p.n}">
        <div class="search-result-hot-zone" ${dataHref}></div>
        <div class="search-result ${sel && markedClass ? markedClass : ''}">
          <div class="result-body" data-id="${p.n}" data-tikz="${p.tikz_count || 0}"></div>
        </div>
      </div>`;
    }).join('');
    // Observe every wrap; hydration happens lazily as they scroll in.
    const obs = _ensureHydrateObserver();
    resultsEl.querySelectorAll('.search-result-wrap').forEach(wrap => {
      obs.observe(wrap);
      // Hover state — same JS as before, attaches eagerly so the card
      // expands the moment the cursor enters even before hydration.
      const hot    = wrap.querySelector('.search-result-hot-zone');
      const addBtn = wrap.querySelector('.result-add');
      const targets = [hot, addBtn].filter(Boolean);
      const enter = () => {
        wrap.classList.add('is-hovered');
        adjustHoverOverflowGuard(wrap, true);
      };
      const leave = () => {
        setTimeout(() => {
          const stillIn = targets.some(t => t.matches(':hover'));
          if (!stillIn) {
            wrap.classList.remove('is-hovered');
            adjustHoverOverflowGuard(wrap, false);
          }
        }, 0);
      };
      targets.forEach(t => {
        t.addEventListener('mouseenter', enter);
        t.addEventListener('mouseleave', leave);
      });
    });
    refreshAddAll();
  }

  function refreshAddAll() {
    const btn = document.getElementById('add-all-btn');
    if (btn) {
      const remaining = lastMatches.filter(p => !isMarked(p.n)).length;
      if (remaining === 0 && lastMatches.length > 0) {
        btn.textContent = `Vse že dodane`;
        btn.disabled = true;
      } else {
        btn.textContent = `+ Dodaj vse (${remaining})`;
        btn.disabled = lastMatches.length === 0;
      }
    }
    // Random-add button: the "→" label is static; only its enabled
    // state changes based on whether there's at least one eligible
    // candidate. The N comes from the input embedded in the same
    // control (inline-X style).
    const randBtn = document.getElementById('add-random-btn');
    if (randBtn) {
      const eligible = lastMatches.filter(p => !isMarked(p.n)).length;
      randBtn.disabled = eligible === 0;
    }
  }

  // Event delegation: Add/Remove buttons; otherwise click on the card
  // body navigates to the problem page (when data-href is set).
  resultsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.result-add');
    if (btn) {
      if (btn.disabled) return;
      e.preventDefault();
      e.stopPropagation();
      const n = Number(btn.dataset.n);
      onAdd(n);
      const nowSel = isMarked(n);
      btn.classList.toggle('is-selected', nowSel);
      btn.textContent = nowSel ? markedLabel : addLabel;
      if (markedDisabled) btn.disabled = nowSel;
      if (markedClass) {
        const card = btn.closest('.search-result');
        if (card) card.classList.toggle(markedClass, nowSel);
      }
      refreshAddAll();
      return;
    }
    // Click anywhere on the body (passes through to the hot zone) →
    // navigate to the problem page (search page only — no data-href in
    // modal mode).
    const hot = e.target.closest('.search-result-hot-zone');
    if (hot && hot.dataset.href) {
      // Save the current search-results list so the per-problem page's
      // prev/next arrows cycle within the search hits only. NB: search-
      // page wraps use `data-n` (not the index page's `data-id`), so we
      // probe both attributes.
      try {
        const list = [];
        resultsEl.querySelectorAll('.search-result-wrap').forEach(w => {
          if (w.classList.contains('unapproved-hidden')) return;
          const raw = w.dataset.n || w.dataset.id;
          const id = parseInt(raw, 10);
          if (Number.isFinite(id) && !list.includes(id)) list.push(id);
        });
        if (list.length) {
          sessionStorage.setItem('prev-next-context', JSON.stringify({
            kind: 'search', key: 'search-results', list: list,
          }));
        }
      } catch (_e) {}
      window.location.href = hot.dataset.href;
    }
  });

  // Add N random — picks N random problems from the filtered set that
  // aren't already in the target state.
  const addRandomBtn = document.getElementById('add-random-btn');
  const addRandomN   = document.getElementById('add-random-n');
  if (addRandomN) {
    addRandomN.addEventListener('input', refreshAddAll);
  }
  if (addRandomBtn && addRandomN) {
    addRandomBtn.addEventListener('click', () => {
      const n = Math.max(1, parseInt(addRandomN.value, 10) || 1);
      const eligible = lastMatches.filter(p => !isMarked(p.n));
      if (eligible.length === 0) return;
      const shuffled = eligible.slice();
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      const chosen = shuffled.slice(0, Math.min(n, shuffled.length));
      onAddAll(chosen.map(p => p.n));
      // Update visible buttons that we just acted on
      chosen.forEach(p => {
        const b = resultsEl.querySelector('.result-add[data-n="' + p.n + '"]');
        if (!b) return;
        if (isMarked(p.n)) {
          b.classList.add('is-selected');
          b.textContent = markedLabel;
          if (markedDisabled) b.disabled = true;
          if (markedClass) {
            const card = b.closest('.search-result');
            if (card) card.classList.add(markedClass);
          }
        }
      });
      refreshAddAll();
    });
  }

  // Add-all button
  const addAllBtn = document.getElementById('add-all-btn');
  if (addAllBtn) {
    addAllBtn.addEventListener('click', () => {
      onAddAll(lastMatches.map(p => p.n).filter(n => !isMarked(n)));
      // Update visible buttons
      resultsEl.querySelectorAll('.result-add').forEach(b => {
        const n = Number(b.dataset.n);
        if (isMarked(n)) {
          b.classList.add('is-selected');
          b.textContent = markedLabel;
          if (markedDisabled) b.disabled = true;
          if (markedClass) {
            const card = b.closest('.search-result');
            if (card) card.classList.add(markedClass);
          }
        }
      });
      refreshAddAll();
    });
  }
  // Re-render when the approval filter flips (top-right toggle, or sign-in
  // state changes). The matches() gate above reads the current state, so
  // calling render() is enough to re-filter the list.
  window.addEventListener('approval-filter-changed', () => render());
  // Update Add/Remove button text when state changes anywhere else.
  window.addEventListener(stateEvent, () => {
    resultsEl.querySelectorAll('.result-add').forEach(b => {
      const n = Number(b.dataset.n);
      const sel = isMarked(n);
      b.classList.toggle('is-selected', sel);
      b.textContent = sel ? markedLabel : addLabel;
      if (markedDisabled) b.disabled = sel;
      if (markedClass) {
        const card = b.closest('.search-result');
        if (card) card.classList.toggle(markedClass, sel);
      }
    });
    refreshAddAll();
  });

  render();
}

// JS-side level order for sorting.
const LEVEL_ORDER_JS = { OR: 0, VR: 1 };

// ---------- Exam page -----------------------------------------------------
// Source / year / pola / level / section filter for the Problems index
// page. Shown ONLY in the By-topic / By-year browse modes (the By-source
// mode already has its own Matura/Textbook split, so the filter would be
// redundant there). Mirrors the Search page filter UI 1:1 — same chips
// and dropdown panels — but instead of re-rendering a results list it
// hides cards in-place and rewrites the summary/year/topic counts so
// only matching problems are visible.
function initIndexSourceFilter() {
  const root = document.getElementById('index-source-filter');
  if (!root) return;
  const PROBLEMS = (window.PROBLEMS || []).slice();
  if (PROBLEMS.length === 0) return;

  function gather(arr, field) {
    const out = new Set();
    arr.forEach(p => (p[field] || []).forEach(v => v && out.add(v)));
    return [...out];
  }
  function sectionsBySource(src) {
    const out = new Set();
    PROBLEMS.forEach(p => {
      if (p.source !== src) return;
      (p.section_letters || []).forEach(v => v && out.add(v));
    });
    return [...out].sort();
  }
  const yearVals = PROBLEMS.map(p => parseInt(p.year, 10)).filter(n => !isNaN(n));
  const yearMin = yearVals.length ? Math.min(...yearVals) : 0;
  const yearMax = yearVals.length ? Math.max(...yearVals) : 0;
  const ptsArr = [];
  PROBLEMS.forEach(p => (p.points_ns || []).forEach(n => ptsArr.push(n)));
  const pointsMin = ptsArr.length ? Math.min(...ptsArr) : 0;
  const pointsMax = ptsArr.length ? Math.max(...ptsArr) : 0;
  const allSources = [...new Set(PROBLEMS.map(p => p.source).filter(Boolean))];
  const allPolas   = gather(PROBLEMS, 'polas_n').sort();
  const allLevels  = gather(PROBLEMS, 'levels').sort(
    (a,b) => (LEVEL_ORDER_JS[a]||9) - (LEVEL_ORDER_JS[b]||9));
  const maturaSections   = sectionsBySource('Matura');
  const textbookSections = sectionsBySource('Textbook');

  const state = {
    yearMin, yearMax, pointsMin, pointsMax,
    sources:  new Set(allSources),
    polas:    new Set(allPolas),
    levels:   new Set(allLevels),
    sections: new Set([...maturaSections, ...textbookSections]),
  };

  const hasTextbookSecs = textbookSections.length > 0;
  root.innerHTML = `
    <div class="filter-cell filter-source-cell">
      <label class="filter-label">Vir</label>
      <div class="filter-chip-group" id="ix-sources">
        ${allSources.map(s => {
          const slug = s === 'Matura' ? 'matura'
                      : s === 'Textbook' ? 'textbook' : '';
          const label = s === 'Textbook' ? 'Učbenik' : s;
          const panelId = slug ? `ix-panel-${slug}` : '';
          return `<span class="filter-source-chip-combo">`
            + `<button type="button" class="filter-chip filter-chip-source filter-chip-source-combo${slug ? ' filter-chip-source-' + slug : ''}" `
            +         `data-val="${escapeHtml(s)}" aria-pressed="true">${escapeHtml(label)}</button>`
            + (panelId
                ? `<button type="button" class="filter-source-arrow" `
                  +         `data-target="${panelId}" aria-expanded="false" `
                  +         `aria-label="Toggle ${escapeHtml(label)} filters">▾</button>`
                : '')
            + `</span>`;
        }).join('')}
      </div>
    </div>
    <!-- Reorder topics button + panel have been moved to the top-level
         nav (index.html) so they're siblings of Source ▾ rather than
         children. Nothing renders here. -->
    <div class="filter-panel filter-panel-matura" id="ix-panel-matura" hidden>
      <div class="filter-grid">
        <div class="filter-cell">
          <label class="filter-label">Leto</label>
          <div class="range-inputs">
            <input type="number" id="ix-year-min" value="${yearMin}" min="${yearMin}" max="${yearMax}">
            <span>–</span>
            <input type="number" id="ix-year-max" value="${yearMax}" min="${yearMin}" max="${yearMax}">
          </div>
        </div>
        <div class="filter-cell">
          <label class="filter-label">Točke</label>
          <div class="range-inputs">
            <input type="number" id="ix-points-min" value="${pointsMin}" min="${pointsMin}" max="${pointsMax}">
            <span>–</span>
            <input type="number" id="ix-points-max" value="${pointsMax}" min="${pointsMin}" max="${pointsMax}">
          </div>
        </div>
        <div class="filter-cell">
          <label class="filter-label">Pola</label>
          <div class="filter-chip-group" id="ix-polas">
            ${allPolas.map(p =>
              `<button type="button" class="filter-chip filter-chip-pola" data-val="${escapeHtml(p)}" aria-pressed="true">${escapeHtml(p)}. pola</button>`
            ).join('')}
          </div>
        </div>
        <div class="filter-cell">
          <label class="filter-label">Nivo</label>
          <div class="filter-chip-group" id="ix-levels">
            ${allLevels.map(l =>
              `<button type="button" class="filter-chip filter-chip-level" data-val="${escapeHtml(l)}" aria-pressed="true">${escapeHtml(l)}</button>`
            ).join('')}
          </div>
        </div>
        <div class="filter-cell">
          <label class="filter-label">Del</label>
          <div class="filter-chip-group" id="ix-sections-matura">
            ${maturaSections.map(s =>
              `<button type="button" class="filter-chip filter-chip-section" data-val="${escapeHtml(s)}" aria-pressed="true">${escapeHtml(s)}</button>`
            ).join('')}
          </div>
        </div>
      </div>
    </div>
    ${hasTextbookSecs ? `
    <div class="filter-panel filter-panel-textbook" id="ix-panel-textbook" hidden>
      <div class="filter-grid">
        <div class="filter-cell">
          <label class="filter-label">Del</label>
          <div class="filter-chip-group" id="ix-sections-textbook">
            ${textbookSections.map(s =>
              `<button type="button" class="filter-chip filter-chip-section filter-chip-section-textbook" data-val="${escapeHtml(s)}" aria-pressed="true">${escapeHtml(s)}</button>`
            ).join('')}
          </div>
        </div>
      </div>
    </div>` : ''}
  `;

  // Predicate: a problem passes the filter when at least one of its
  // values is in each multi-valued set. Textbook problems carry no
  // year/points/pola/level/section letter, so they only honour Source.
  function matches(p) {
    if (!state.sources.has(p.source)) return false;
    if (p.source === 'Textbook') return true;
    const yr = parseInt(p.year, 10);
    if (!isNaN(yr) && (yr < state.yearMin || yr > state.yearMax)) return false;
    // Multi-value chip predicates: empty arrays mean "no constraint
    // tagged on this problem" — fall through rather than excluding it
    // (matura_extra image-only problems carry empty section_letters /
    // polas_n / points_ns because they have no parsed metadata).
    const pointsNs = p.points_ns || [];
    if (pointsNs.length > 0 &&
        !pointsNs.some(n => n >= state.pointsMin && n <= state.pointsMax))
      return false;
    const polasN = p.polas_n || [];
    if (polasN.length > 0 && !polasN.some(v => state.polas.has(v))) return false;
    const levels = p.levels || [];
    if (levels.length > 0 && !levels.some(v => state.levels.has(v))) return false;
    const secs = p.section_letters || [];
    if (secs.length > 0 && !secs.some(v => state.sections.has(v))) return false;
    return true;
  }

  // Map id -> matches(). Recomputed on every state change.
  function applyFilter() {
    const pass = new Map();
    PROBLEMS.forEach(p => pass.set(String(p.n), matches(p)));
    // Walk every card on the page, toggling .filter-hidden.
    document.querySelectorAll('.search-result-wrap[data-id]').forEach(w => {
      const ok = pass.get(w.dataset.id) !== false;
      w.classList.toggle('filter-hidden', !ok);
    });
    // Recompute <details> summary counts (skip filter-hidden + already-
    // unapproved cards). Stash the build-time total in data-total so
    // toggling filters doesn't accumulate stale values.
    document.querySelectorAll('details.collection').forEach(d => {
      const span = d.querySelector(':scope > summary .count');
      if (!span) return;
      if (!span.dataset.total) {
        const m = span.textContent.match(/\d+/);
        if (m) span.dataset.total = m[0];
      }
      const seen = new Set();
      d.querySelectorAll('.search-result-wrap[data-id]').forEach(w => {
        if (!w.classList.contains('filter-hidden')
            && !w.classList.contains('unapproved-hidden')) {
          seen.add(w.dataset.id);
        }
      });
      span.textContent = `(${seen.size})`;
    });
  }

  function wireChipGroup(containerId, set) {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.addEventListener('click', (e) => {
      const btn = e.target.closest('.filter-chip');
      if (!btn) return;
      e.preventDefault();
      const val = btn.dataset.val;
      const next = btn.getAttribute('aria-pressed') !== 'true';
      btn.setAttribute('aria-pressed', String(next));
      if (next) set.add(val); else set.delete(val);
      applyFilter();
    });
  }
  ['ix-year-min','ix-year-max','ix-points-min','ix-points-max'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', () => {
      state.yearMin   = parseInt(document.getElementById('ix-year-min').value, 10);
      state.yearMax   = parseInt(document.getElementById('ix-year-max').value, 10);
      state.pointsMin = parseInt(document.getElementById('ix-points-min').value, 10);
      state.pointsMax = parseInt(document.getElementById('ix-points-max').value, 10);
      applyFilter();
    });
  });
  wireChipGroup('ix-sources',          state.sources);
  wireChipGroup('ix-polas',            state.polas);
  wireChipGroup('ix-levels',           state.levels);
  wireChipGroup('ix-sections-matura',  state.sections);
  if (document.getElementById('ix-sections-textbook')) {
    wireChipGroup('ix-sections-textbook', state.sections);
  }

  // Source-toggle → show/hide each Matura / Textbook chip's dropdown
  // arrow + the panel below.
  function syncSourcePanels() {
    root.classList.toggle('no-matura',   !state.sources.has('Matura'));
    root.classList.toggle('no-textbook', !state.sources.has('Textbook'));
  }
  syncSourcePanels();
  document.getElementById('ix-sources').addEventListener('click', syncSourcePanels);

  // Source-chip dropdown arrows AND the standalone "Reorder topics"
  // button → expand/collapse the matching panel. Mutually exclusive —
  // only one panel open at a time.
  const allArrows = document.querySelectorAll('.filter-source-arrow, .reorder-topics-btn');
  allArrows.forEach(arrow => {
    arrow.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const target = document.getElementById(arrow.dataset.target);
      if (!target) return;
      const willOpen = !!target.hidden;
      allArrows.forEach(a => {
        const t = document.getElementById(a.dataset.target);
        if (t) t.hidden = true;
        a.setAttribute('aria-expanded', 'false');
      });
      if (willOpen) {
        target.hidden = false;
        arrow.setAttribute('aria-expanded', 'true');
      }
    });
  });

  // Show the filter wrapper (the small "Source ▾" pill) only when the
  // active browse-mode is by-topic or by-year — the by-source view
  // doesn't need it (Matura/Textbook are already separate sub-panels
  // there).
  const wrap = document.getElementById('index-source-filter-wrap');
  function updateFilterVisibility() {
    if (!wrap) return;
    const activeMode = document.querySelector('.browse-mode-tab.active');
    const name = activeMode ? activeMode.dataset.mode : '';
    const show = (name === 'by-topic' || name === 'by-year');
    wrap.hidden = !show;
  }
  updateFilterVisibility();
  document.querySelectorAll('.browse-mode-tab').forEach(t => {
    t.addEventListener('click', () => setTimeout(updateFilterVisibility, 0));
  });

  applyFilter();
}

// ---------- Source filter on the Naloge page ------------------------------
// Two toggle chips under the tab titles (Matura / Matura - ustni). A card
// whose problem's source is switched off gets .source-hidden; every box
// count and the tab counts are recomputed from the cards still visible.
const SRC_FILTER_KEY = 'src-filter-v1';
function recountAll() {
  const vis = (w) => !w.classList.contains('source-hidden') && !w.classList.contains('subtopic-filter-hidden');
  document.querySelectorAll('details.collection').forEach(d => {
    const span = d.querySelector(':scope > summary > .count');
    if (!span) return;
    const seen = new Set();
    d.querySelectorAll('.search-result-wrap[data-id]').forEach(w => { if (vis(w)) seen.add(w.dataset.id); });
    span.textContent = '(' + seen.size + ')';
  });
  document.querySelectorAll('.browse-mode-tab[data-mode]').forEach(tab => {
    const panel = document.querySelector('.browse-mode-panel[data-mode="' + tab.dataset.mode + '"]');
    const span = tab.querySelector('.count');
    if (!panel || !span) return;
    const seen = new Set();
    panel.querySelectorAll('.search-result-wrap[data-id]').forEach(w => { if (!w.classList.contains('source-hidden')) seen.add(w.dataset.id); });
    span.textContent = '(' + seen.size + ')';
  });
}
// ---------- Super tabs on the Naloge page (Matura / Ustni) ----------------
// "Matura" lists the written matura problems under Po temah / Po letih /
// Zaporedno; "Ustni" lists the oral matura questions grouped by their
// topic on the question list (all groups open).
// A card of the other source gets .source-hidden; counts are recomputed.
const SUPER_KEY = 'naloge-super-v1';
const SUPER_SRC = { matura: 'Matura', ustni: 'Matura - ustni' };
let _superState = null;
function superRefresh() {
  const st = _superState;
  if (!st) return;
  const src = SUPER_SRC[st.name];
  document.querySelectorAll('.browse-mode-panel .search-result-wrap[data-id]').forEach(w => {
    const s = st.srcOf[w.dataset.id];
    w.classList.toggle('source-hidden', s !== undefined && s !== src);
  });
  recountAll();
  // Boxes with no problem of the active source: dimmed in Zaporedno (like
  // the empty textbook sections), removed in Po temah.
  document.querySelectorAll('.browse-mode-panel[data-mode="zaporedno"] details.collection, .browse-mode-panel[data-mode="by-topic"] details.collection').forEach(d => {
    const any = !!d.querySelector('.search-result-wrap[data-id]:not(.source-hidden)');
    d.classList.toggle('src-empty', !any);
    if (!any) d.open = false;
  });
  document.querySelectorAll('.browse-mode-panel[data-mode="by-topic"] .subtopic-chip[data-topic]').forEach(c => {
    const box = c.closest('details.collection');
    if (!box) return;
    let any = false;
    box.querySelectorAll('.search-result-wrap[data-id]:not(.source-hidden)').forEach(w => {
      if (!any && (st.topicsOf[w.dataset.id] || []).includes(c.dataset.topic)) any = true;
    });
    c.hidden = !any;
  });
}
function applySuper(name, opts) {
  const st = _superState;
  if (!st || !SUPER_SRC[name]) return false;
  opts = opts || {};
  const prev = st.name;
  if (name === 'ustni' && prev !== 'ustni') {
    const act = document.querySelector('.browse-mode-tab.active');
    if (act && act.dataset.mode && act.dataset.mode !== 'ustni') st.maturaMode = act.dataset.mode;
  }
  st.name = name;
  document.body.dataset.super = name;
  st.tabs.forEach(t => t.classList.toggle('active', t.dataset.super === name));
  document.querySelectorAll('.browse-mode-tab').forEach(t => { t.hidden = (name === 'ustni' || t.dataset.mode === 'ustni'); });
  if (name === 'ustni') switchBrowseMode('ustni');
  else if (!opts.keepMode && (prev === 'ustni' || (document.querySelector('.browse-mode-tab.active') || {dataset:{}}).dataset.mode === 'ustni')) switchBrowseMode(st.maturaMode || 'by-topic');
  superRefresh();
  try { localStorage.setItem(SUPER_KEY, name); } catch (_e) {}
  return true;
}
function initSuperTabs() {
  const nav = document.getElementById('super-tabs');
  if (!nav || !Array.isArray(window.PROBLEMS)) return;
  const srcOf = {}, topicsOf = {};
  window.PROBLEMS.forEach(p => { srcOf[String(p.n)] = p.source; topicsOf[String(p.n)] = p.topics || []; });
  const act0 = document.querySelector('.browse-mode-tab.active');
  _superState = { name: 'matura', srcOf: srcOf, topicsOf: topicsOf, tabs: Array.from(nav.querySelectorAll('.super-tab')),
                  maturaMode: (act0 && act0.dataset.mode !== 'ustni') ? act0.dataset.mode : ((readSavedBrowseMode() !== 'ustni' && readSavedBrowseMode()) || 'by-topic') };
  _superState.tabs.forEach(t => t.addEventListener('click', (e) => {
    e.preventDefault();
    const name = t.dataset.super;
    if (name === _superState.name) return;
    applySuper(name);
    const m = document.querySelector('.browse-mode-tab.active');
    history.replaceState(null, '', '#' + (name === 'ustni' ? 'ustni' : (m ? m.dataset.mode : 'by-topic')));
  }));
  // Priority: URL hash > localStorage > Matura.
  const h = (location.hash || '').replace('#', '').split('/')[0];
  let saved = '';
  try { saved = localStorage.getItem(SUPER_KEY) || ''; } catch (_e) {}
  let pick = SUPER_SRC[saved] ? saved : 'matura';
  if (h === 'ustni') pick = 'ustni';
  else if (h === 'topic' || h === 'matura' || h === 'by-topic' || h === 'by-source') pick = 'matura';
  applySuper(pick);
}
function initSourceFilter() {
  const row = document.getElementById('src-filter-row');
  if (!row || !Array.isArray(window.PROBLEMS)) return;
  const srcOf = {};
  window.PROBLEMS.forEach(p => { srcOf[String(p.n)] = p.source; });
  const chips = Array.from(row.querySelectorAll('.src-chip'));
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(SRC_FILTER_KEY) || 'null'); } catch (_e) {}
  if (Array.isArray(saved)) chips.forEach(c => c.setAttribute('aria-pressed', saved.includes(c.dataset.src) ? 'true' : 'false'));
  const apply = () => {
    const on = new Set(chips.filter(c => c.getAttribute('aria-pressed') === 'true').map(c => c.dataset.src));
    document.querySelectorAll('.search-result-wrap[data-id]').forEach(w => {
      const src = srcOf[w.dataset.id];
      // "Po letih" lists matura problems only and ignores the source filter.
      const inYears = !!w.closest('.browse-mode-panel[data-mode="by-source"]');
      w.classList.toggle('source-hidden', !inYears && src !== undefined && !on.has(src));
    });
    recountAll();
    try { localStorage.setItem(SRC_FILTER_KEY, JSON.stringify([...on])); } catch (_e) {}
  };
  chips.forEach(c => c.addEventListener('click', () => {
    c.setAttribute('aria-pressed', c.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
    apply();
  }));
  apply();
  // The chips are not shown on "Po letih".
  const syncRow = () => {
    const act = document.querySelector('.browse-mode-tab.active');
    row.hidden = !!act && act.dataset.mode === 'by-source';
  };
  const mo = new MutationObserver(syncRow);
  document.querySelectorAll('.browse-mode-tab').forEach(t => mo.observe(t, { attributes: true, attributeFilter: ['class'] }));
  syncRow();
}

// Persistent open/close state for .collection <details> on the Problems
// page. localStorage keeps a {target -> bool} map; only explicitly OPEN
// entries are stored, so unseen sections stay closed by default.
const COLLAPSE_STATE_KEY = 'collection-open-v1';
function readCollapseState() {
  try {
    const raw = localStorage.getItem(COLLAPSE_STATE_KEY);
    if (!raw) return {};
    const v = JSON.parse(raw);
    return (v && typeof v === 'object') ? v : {};
  } catch { return {}; }
}
function writeCollapseState(map) {
  try {
    localStorage.setItem(COLLAPSE_STATE_KEY, JSON.stringify(map));
  } catch {}
}
function initCollectionPersistence() {
  const state = readCollapseState();
  document.querySelectorAll('details.collection[data-target]').forEach(d => {
    const t = d.dataset.target;
    if (!t) return;
    if (state[t]) d.open = true;
    d.addEventListener('toggle', () => {
      const cur = readCollapseState();
      if (d.open) cur[t] = true; else delete cur[t];
      writeCollapseState(cur);
    });
  });
}

// ---- Year-tab drag-to-reorder topics ---------------------------------------
// Stored shape: { yearIdx: [topicId, topicId, ...], ... } — only the
// year buckets the user has touched appear in the map; untouched ones
// fall back to the build-time order. Saved to localStorage so the
// arrangement persists across reloads.
// ── Main-topic grouping for Year/Topic tabs ─────────────────────────────
// Walks the rendered DOM and:
//  1. Hides sub-topic <details> at the top level (kids of .year-topic-list
//     and direct kids of .browse-mode-panel[data-mode="by-topic"]).
//  2. Inside each main-topic <details>, renders a chip row of subtopic
//     buttons (extracted from TOPIC_PARENT). Clicking chips toggles
//     visibility of cards within the main by their subtopic membership.
//
// Card subtopic membership is read from window.PROBLEMS (the meta list).
// A card belongs to subtopic S if the problem's topics array includes S.
function groupSubtopicsUnderMains() {
  if (!Array.isArray(window.PROBLEMS)) return;
  // Index problem→topics for fast lookup.
  const probTopics = {};
  window.PROBLEMS.forEach(p => { probTopics[String(p.n)] = p.topics || []; });
  // Helper: is a topic-id a main ("N", no dot) vs sub ("N.M").
  const isMain = (tid) => {
    if (!tid) return false;
    const code = tid.split(' ')[0] || '';
    return code.split('.').length === 1;
  };
  const isSubOf = (sub, main) => {
    if (!sub || !main) return false;
    const subCode = sub.split(' ')[0] || '';
    const mainCode = main.split(' ')[0] || '';
    return subCode.startsWith(mainCode + '.');
  };
  // Slug helper matching build_webpage.py's slug() — lowercase, non-alnum
  // collapsed to dashes, leading/trailing dashes stripped. Used to map
  // data-target="topic/10-funkcije" → "10 Funkcije".
  const slugify = (s) => (s || '').toLowerCase()
    .replace(/[čć]/g, 'c').replace(/š/g, 's').replace(/ž/g, 'z')
    .replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const SLUG_TO_TID = {};
  TOPIC_MAIN.forEach(m => { SLUG_TO_TID[slugify(m)] = m; });
  Object.keys(TOPIC_PARENT || {}).forEach(s => { SLUG_TO_TID[slugify(s)] = s; });
  const tidFromDetail = (d) => {
    if (d.dataset.topicId) return d.dataset.topicId;
    const t = d.dataset.target || '';
    // Strip any prefix like "topic/" or "year/N/" and take the last segment.
    const slug = t.split('/').pop();
    return SLUG_TO_TID[slug] || null;
  };
  // For chronological-last-main filtering: each problem appears only under
  // its LAST main topic in the DOM order. Build the order PER container.
  const cardLastMain = new Map(); // (container, cardId) → last main tid

  // Process each container that holds a flat mix of mains + subs.
  // For Year tab: each .year-topic-list. For Topic tab: the panel itself.
  const containers = [];
  document.querySelectorAll('.year-topic-list').forEach(c => containers.push(c));
  const topicPanel = document.querySelector('.browse-mode-panel[data-mode="by-topic"]');
  if (topicPanel) containers.push(topicPanel);
  containers.forEach(container => {
    // Find all direct-child topic <details>. Topic tab details don't carry
    // data-topic-id, so we derive the tid from data-target via SLUG_TO_TID.
    const allTopics = Array.from(container.children).filter(c =>
      c.tagName === 'DETAILS' && (c.dataset.topicId || c.dataset.target));
    // Annotate each detail with its derived tid for later lookups.
    allTopics.forEach(d => { d._tid = tidFromDetail(d); });
    // Hide sub-topic details at this level (they get folded into mains).
    allTopics.forEach(d => {
      const tid = d._tid;
      if (!tid || !isMain(tid)) d.style.display = 'none';
    });
    // Chronological order = DOM order of MAIN details in this container.
    // This already reflects any user reorder via the Year-tab reorder grid.
    const mainsOrdered = allTopics.filter(d => d._tid && isMain(d._tid))
                                  .map(d => d._tid);
    const mainOrderIdx = {};
    mainsOrdered.forEach((m, i) => { mainOrderIdx[m] = i; });
    // For every problem with a card in this container, compute its
    // "relevant mains" set (mains it has directly, plus mains-of-its-subs)
    // and pick the CHRONOLOGICALLY LAST one as the canonical placement.
    // Cards visible only under their last main; cloned/duplicated under
    // earlier mains will be removed below.
    const containerCardIds = new Set();
    container.querySelectorAll('.search-result-wrap[data-id]').forEach(c =>
      containerCardIds.add(c.dataset.id));
    const cardCanonicalMain = {};
    containerCardIds.forEach(id => {
      const ts = probTopics[id] || [];
      const relevantMains = new Set();
      ts.forEach(t => {
        if (isMain(t) && (t in mainOrderIdx)) relevantMains.add(t);
        const parent = TOPIC_PARENT && TOPIC_PARENT[t];
        if (parent && (parent in mainOrderIdx)) relevantMains.add(parent);
      });
      if (relevantMains.size === 0) return;
      // Pick the main with the highest index.
      let best = null, bestIdx = -1;
      relevantMains.forEach(m => {
        if (mainOrderIdx[m] > bestIdx) { bestIdx = mainOrderIdx[m]; best = m; }
      });
      cardCanonicalMain[id] = best;
    });
    // For each main-topic detail, build the subtopic chip row + populate
    // its card grid with only cards whose CANONICAL main is this main.
    allTopics.forEach(mainDetail => {
      const mainTid = mainDetail._tid;
      if (!mainTid || !isMain(mainTid)) return;
      // Find candidate subtopics: from TOPIC_PARENT, those whose parent is
      // this main. We'll filter to those actually represented by problems
      // canonically placed in this main.
      const candidateSubs = new Set();
      Object.keys(TOPIC_PARENT || {}).forEach(s => {
        if (isSubOf(s, mainTid)) candidateSubs.add(s);
      });
      // Cards canonically belonging to this main:
      const canonicalIds = [];
      Object.keys(cardCanonicalMain).forEach(id => {
        if (cardCanonicalMain[id] === mainTid) canonicalIds.push(id);
      });
      // Build presentSubs from canonical cards' topics.
      const presentSubs = new Set();
      canonicalIds.forEach(id => {
        (probTopics[id] || []).forEach(t => {
          if (candidateSubs.has(t)) presentSubs.add(t);
        });
      });
      // Build chip row INLINE in the summary, so chips render on the same
      // height as the main topic name (matching search-page UX).
      let contentArea = mainDetail.querySelector(':scope > div');
      if (!contentArea) return;
      const summary = mainDetail.querySelector(':scope > summary');
      if (summary && presentSubs.size > 0) {
        // Remove any prior chip row (re-running this function shouldn't dupe).
        const old = summary.querySelector('.subtopic-chip-row');
        if (old) old.remove();
        const chipRow = document.createElement('span');
        chipRow.className = 'subtopic-chip-row';
        const subsArr = Array.from(presentSubs).sort();
        subsArr.forEach(sub => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'filter-chip-sub subtopic-chip';
          btn.dataset.topic = sub;
          // Default: all chips PRESSED (all subtopics included), matching
          // search-page convention. Toggling OFF excludes that subtopic.
          btn.setAttribute('aria-pressed', 'true');
          btn.textContent = (typeof displayTopicName === 'function')
            ? displayTopicName(sub)
            : sub.split(' ').slice(1).join(' ');
          btn.addEventListener('click', (e) => {
            // Prevent the click from also toggling the <details> open/close
            // (the summary captures clicks for native details toggling).
            e.preventDefault(); e.stopPropagation();
            const pressed = btn.getAttribute('aria-pressed') === 'true';
            btn.setAttribute('aria-pressed', pressed ? 'false' : 'true');
            applySubtopicFilter(mainDetail, probTopics);
          });
          // Some browsers fire mousedown→summary-toggle before click on
          // buttons inside summary; guard both.
          btn.addEventListener('mousedown', (e) => e.stopPropagation());
          chipRow.appendChild(btn);
        });
        summary.appendChild(chipRow);
      }
      // Reconcile the main-detail's card grid against the canonical set:
      //  - Remove cards whose canonical main is NOT this main (they appear
      //    here from the build-time per-topic render but should now be
      //    shown under their later main).
      //  - Add cards (cloned) whose canonical main IS this main but which
      //    only exist in this container under a different (sub/main) detail.
      const mainGrid = contentArea.querySelector('.search-results');
      if (mainGrid) {
        // Drop cards not canonically here.
        Array.from(mainGrid.querySelectorAll('.search-result-wrap[data-id]')).forEach(c => {
          if (cardCanonicalMain[c.dataset.id] !== mainTid) c.remove();
        });
        const presentIds = new Set();
        mainGrid.querySelectorAll('.search-result-wrap[data-id]').forEach(c =>
          presentIds.add(c.dataset.id));
        // Source nodes anywhere in this container for ids we still need.
        const needed = new Set(canonicalIds.filter(id => !presentIds.has(id)));
        if (needed.size > 0) {
          // Walk every detail (including the hidden subs) for source cards.
          allTopics.forEach(d => {
            d.querySelectorAll('.search-result-wrap[data-id]').forEach(c => {
              const id = c.dataset.id;
              if (!needed.has(id) || presentIds.has(id)) return;
              presentIds.add(id);
              mainGrid.appendChild(c.cloneNode(true));
            });
          });
        }
      }
    });
    // Re-trigger any lazy hydration observers for newly-added cards.
    if (typeof _indexHydrateObserver !== 'undefined' && _indexHydrateObserver) {
      container.querySelectorAll('.search-result-wrap[data-id] .result-body').forEach(body => {
        if (body.dataset.hydrated !== '1') _indexHydrateObserver.observe(body);
      });
    }
    // Update each main detail's count to reflect actual card count.
    allTopics.forEach(d => {
      if (!d._tid || !isMain(d._tid)) return;
      const count = d.querySelectorAll('.search-result-wrap[data-id]').length;
      // Match the build-time .count span (direct child of summary), not the
      // chip labels inside our injected .subtopic-chip-row.
      const span = d.querySelector(':scope > summary > .count');
      if (span) span.textContent = '(' + count + ')';
    });
  });
}

function applySubtopicFilter(mainDetail, probTopics) {
  // Chips default to pressed = subtopic included. Toggle off = exclude.
  // Filter semantics (matching search page):
  //   - Build the set of ALL subtopics covered by this main's chips.
  //   - For each card: if it has at least one sub in pressedSet OR it has
  //     no sub in the chip-set at all (i.e. main-only), show it.
  //   - Hidden only if it has subs in chip-set AND none of those subs are
  //     currently pressed.
  const chips = Array.from(mainDetail.querySelectorAll('.subtopic-chip'));
  const allSubs = new Set(chips.map(c => c.dataset.topic));
  const pressed = new Set(chips.filter(c => c.getAttribute('aria-pressed') === 'true')
                                .map(c => c.dataset.topic));
  const cards = mainDetail.querySelectorAll('.search-result-wrap[data-id]');
  cards.forEach(card => {
    const ts = probTopics[card.dataset.id] || [];
    const subsOnCard = ts.filter(t => allSubs.has(t));
    let show;
    if (subsOnCard.length === 0) {
      // Card has no subtopic from this main — always show.
      show = true;
    } else {
      // Card has at least one sub-chip-eligible topic; show if any are pressed.
      show = subsOnCard.some(s => pressed.has(s));
    }
    card.classList.toggle('subtopic-filter-hidden', !show);
  });
  // Update count.
  const visible = mainDetail.querySelectorAll('.search-result-wrap[data-id]:not(.subtopic-filter-hidden)').length;
  const span = mainDetail.querySelector(':scope > summary > .count');
  if (span) span.textContent = '(' + visible + ')';
  if (document.getElementById('src-filter-row')) recountAll();
  if (_superState) superRefresh();
}

const YEAR_ORDER_KEY = 'year-topic-order-v1';
function readYearOrder() {
  try {
    const raw = localStorage.getItem(YEAR_ORDER_KEY);
    if (!raw) return {};
    const v = JSON.parse(raw);
    return (v && typeof v === 'object') ? v : {};
  } catch { return {}; }
}
function writeYearOrder(map) {
  try {
    localStorage.setItem(YEAR_ORDER_KEY, JSON.stringify(map));
  } catch {}
}
function captureCurrentYearOrder() {
  // Walk the DOM, return {yearIdx: [topicId,...]}.
  const out = {};
  document.querySelectorAll('.year-bucket[data-year-idx]').forEach(b => {
    const yi = b.dataset.yearIdx;
    const ids = Array.from(b.querySelectorAll(':scope > .year-topic-list > .year-topic'))
                     .map(t => t.dataset.topicId)
                     .filter(Boolean);
    out[yi] = ids;
  });
  return out;
}
function applyYearOrder(state) {
  Object.keys(state || {}).forEach(yi => {
    const bucket = document.querySelector(`.year-bucket[data-year-idx="${yi}"]`);
    if (!bucket) return;
    const list = bucket.querySelector(':scope > .year-topic-list');
    if (!list) return;
    const wanted = state[yi];
    if (!Array.isArray(wanted)) return;
    // First, find each topic in the *whole* year panel (it may have
    // been moved between buckets earlier) and move it into this list
    // in the wanted order. Topics not in `wanted` stay where they are.
    wanted.forEach(tid => {
      const all = document.querySelectorAll(
        `.year-topic[data-topic-id="${CSS.escape(tid)}"]`);
      const node = all[0];
      if (!node) return;
      list.appendChild(node);
    });
  });
}
function refreshYearCounts() {
  // After a reorder/move, each year-bucket's summary count and the
  // top-level "Year (N)" tab count must reflect the new groupings.
  // We count UNIQUE problem ids inside each bucket (ignoring filter-
  // hidden cards), mirroring applyApprovalFilter().
  document.querySelectorAll('.year-bucket').forEach(b => {
    const span = b.querySelector(':scope > summary .count');
    if (!span) return;
    const seen = new Set();
    b.querySelectorAll('.search-result-wrap[data-id]').forEach(w => {
      if (!w.classList.contains('unapproved-hidden') &&
          !w.classList.contains('filter-hidden')) {
        seen.add(w.dataset.id);
      }
    });
    span.textContent = `(${seen.size})`;
  });
}
// Build/refresh the topic-reorder grid inside the "Reorder topics"
// pill expansion. Each year is a column of draggable pills; dropping
// a pill onto another pill reorders within / across years and dropping
// on an empty column reassigns the topic to that year. All changes
// persist via writeYearOrder() and re-apply to the Year-tab DOM
// through applyYearOrder() so the Year tab stays in sync.
function initTopicReorderPanel() {
  const yearPanel = document.querySelector('.browse-mode-panel[data-mode="by-year"]');
  const grid      = document.getElementById('reorder-grid');
  const resetBtn  = document.getElementById('topic-reorder-reset');
  if (!yearPanel || !grid) return;

  // First, restore any saved order to the year tab BEFORE we read the
  // current arrangement (otherwise we'd snapshot the build-time order
  // and overwrite the user's saved one on first paint).
  const stored = readYearOrder();
  if (stored && Object.keys(stored).length > 0) {
    applyYearOrder(stored);
    refreshYearCounts();
  }

  // Helper: rebuild the reorder grid from the live Year-tab DOM. This
  // mirrors whatever order the year tab currently has, so the panel
  // is always in sync after a drag (and after a manual reset).
  function rebuildGrid() {
    grid.innerHTML = '';
    yearPanel.querySelectorAll('.year-bucket').forEach(bucket => {
      const yi      = bucket.dataset.yearIdx;
      const label   = bucket.dataset.yearLabel || '';
      const col     = document.createElement('div');
      col.className = 'reorder-year-col';
      col.dataset.yearIdx = yi;
      col.innerHTML = `<div class="reorder-year-label">${label}</div>`;
      bucket.querySelectorAll(':scope > .year-topic-list > .year-topic').forEach(topic => {
        const id    = topic.dataset.topicId || '';
        // Reorder only operates on MAIN topics ("N", no dot in the code).
        // Sub-topics ("N.M") are folded under their parent main and don't
        // get reordered independently.
        const code = id.split(' ')[0] || '';
        if (code.split('.').length !== 1) return;
        // Strip the leading numeric prefix from the display name so the
        // pill matches the year-tab summary label.
        const sum   = topic.querySelector(':scope > summary');
        const txt   = sum ? sum.textContent.trim() : id;
        // Try to extract the count "(N)" suffix that sits at the end
        // of the summary; render it separately on the pill.
        const m     = txt.match(/^(.*?)\s*\(\s*(\d+)\s*\)\s*$/);
        const name  = m ? m[1].trim() : txt;
        const count = m ? parseInt(m[2], 10) : 0;
        const pill  = document.createElement('div');
        pill.className = 'reorder-topic-pill' + (count === 0 ? ' is-empty' : '');
        pill.draggable = true;
        pill.dataset.topicId = id;
        pill.innerHTML =
          `<span class="reorder-pill-name">${escapeHtml(name)}</span>` +
          `<span class="reorder-pill-count">(${count})</span>`;
        col.appendChild(pill);
      });
      grid.appendChild(col);
    });
    wireDrag();
    refreshResetVisibility();
  }

  function refreshResetVisibility() {
    if (!resetBtn) return;
    const stored = readYearOrder();
    resetBtn.hidden = Object.keys(stored).length === 0;
  }

  // Mirror the year-tab DOM to whatever order the reorder grid
  // currently shows. Called after every successful drop in the
  // reorder panel.
  function syncYearTabFromGrid() {
    grid.querySelectorAll('.reorder-year-col').forEach(col => {
      const yi     = col.dataset.yearIdx;
      const bucket = yearPanel.querySelector(`.year-bucket[data-year-idx="${yi}"]`);
      if (!bucket) return;
      const list   = bucket.querySelector(':scope > .year-topic-list');
      if (!list) return;
      col.querySelectorAll('.reorder-topic-pill').forEach(pill => {
        const tid = pill.dataset.topicId;
        const topic = yearPanel.querySelector(
          `.year-topic[data-topic-id="${CSS.escape(tid)}"]`);
        if (topic) list.appendChild(topic);
      });
    });
    refreshYearCounts();
  }

  function snapshotOrderToStorage() {
    const out = {};
    grid.querySelectorAll('.reorder-year-col').forEach(col => {
      const yi = col.dataset.yearIdx;
      out[yi] = Array.from(col.querySelectorAll('.reorder-topic-pill'))
                     .map(p => p.dataset.topicId).filter(Boolean);
    });
    writeYearOrder(out);
  }

  function wireDrag() {
    let dragging = null;
    const clearHints = () => {
      grid.querySelectorAll('.reorder-topic-pill.drop-before, .reorder-topic-pill.drop-after')
          .forEach(p => p.classList.remove('drop-before', 'drop-after'));
      grid.querySelectorAll('.reorder-year-col.drop-into')
          .forEach(c => c.classList.remove('drop-into'));
    };
    grid.querySelectorAll('.reorder-topic-pill').forEach(pill => {
      pill.addEventListener('dragstart', (ev) => {
        dragging = pill;
        pill.classList.add('dragging');
        try {
          ev.dataTransfer.setData('text/plain', pill.dataset.topicId || '');
          ev.dataTransfer.effectAllowed = 'move';
        } catch {}
      });
      pill.addEventListener('dragend', () => {
        if (dragging) dragging.classList.remove('dragging');
        dragging = null;
        clearHints();
      });
      pill.addEventListener('dragover', (ev) => {
        if (!dragging || dragging === pill) return;
        ev.preventDefault();
        ev.dataTransfer.dropEffect = 'move';
        const r = pill.getBoundingClientRect();
        const before = (ev.clientY < r.top + r.height / 2);
        clearHints();
        pill.classList.add(before ? 'drop-before' : 'drop-after');
      });
      pill.addEventListener('drop', (ev) => {
        if (!dragging || dragging === pill) return;
        ev.preventDefault();
        ev.stopPropagation();
        const r = pill.getBoundingClientRect();
        const before = (ev.clientY < r.top + r.height / 2);
        pill.parentNode.insertBefore(dragging, before ? pill : pill.nextSibling);
        clearHints();
        snapshotOrderToStorage();
        syncYearTabFromGrid();
        refreshResetVisibility();
      });
    });
    grid.querySelectorAll('.reorder-year-col').forEach(col => {
      col.addEventListener('dragover', (ev) => {
        if (!dragging) return;
        if (ev.target.closest('.reorder-topic-pill')) return;
        ev.preventDefault();
        ev.dataTransfer.dropEffect = 'move';
        col.classList.add('drop-into');
      });
      col.addEventListener('dragleave', (ev) => {
        if (!col.contains(ev.relatedTarget)) col.classList.remove('drop-into');
      });
      col.addEventListener('drop', (ev) => {
        if (!dragging) return;
        if (ev.target.closest('.reorder-topic-pill')) return;
        ev.preventDefault();
        col.appendChild(dragging);
        clearHints();
        snapshotOrderToStorage();
        syncYearTabFromGrid();
        refreshResetVisibility();
      });
    });
  }

  rebuildGrid();
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      writeYearOrder({});
      // Easiest way to restore the build-time order across both views
      // is a reload — the year tab paints from server-side default and
      // the panel rebuilds from that.
      location.reload();
    });
  }
}

// Show/hide the "Reorder topics" pill based on which browse-mode tab
// is active. Called once on init and again whenever the tabs switch.
function toggleTopicReorderPillVisibility() {
  const btn = document.getElementById('topic-reorder-chip');
  if (!btn) return;
  const activeTab = document.querySelector('.browse-mode-tab.active');
  const isYearMode = activeTab && activeTab.dataset.mode === 'by-year';
  btn.classList.toggle('is-hidden', !isYearMode);
  // Collapsing the panel when the pill becomes irrelevant keeps the
  // expansion from "stranded" under a different tab.
  if (!isYearMode) {
    const panel = document.getElementById('topic-reorder-panel');
    btn.setAttribute('aria-expanded', 'false');
    if (panel) panel.hidden = true;
  }
}

// Toggle chips (rok / raven / pola) in each year box of the "Po letih" view.
// All chips start pressed; a card is shown when, in every chip group, at
// least one of the problem's values is pressed.
function initYearFilters() {
  if (!Array.isArray(window.PROBLEMS)) return;
  const byN = {};
  window.PROBLEMS.forEach(p => { byN[String(p.n)] = p; });
  const GROUPS = [
    { key: 'seasons', vals: [['Spomladanski rok', 'spomladanski'], ['Jesenski rok', 'jesenski']] },
    { key: 'levels',  vals: [['OR', 'OR'], ['VR', 'VR']] },
    { key: 'polas_n', vals: [['1', '1. pola'], ['2', '2. pola']] },
  ];
  document.querySelectorAll('details.year-flat').forEach(d => {
    const summary = d.querySelector(':scope > summary');
    if (!summary || summary.querySelector('.subtopic-chip-row')) return;
    const cards = Array.from(d.querySelectorAll('.search-result-wrap[data-id]'));
    const row = document.createElement('span');
    row.className = 'subtopic-chip-row year-chip-row';
    const apply = () => {
      const pressed = {};
      row.querySelectorAll('.year-chip').forEach(c => {
        (pressed[c.dataset.group] = pressed[c.dataset.group] || new Set());
        if (c.getAttribute('aria-pressed') === 'true') pressed[c.dataset.group].add(c.dataset.val);
      });
      let visible = 0;
      cards.forEach(card => {
        const p = byN[card.dataset.id] || {};
        const show = Object.keys(pressed).every(g => (p[g] || []).some(v => pressed[g].has(v)));
        card.classList.toggle('subtopic-filter-hidden', !show);
        if (show) visible++;
      });
      const span = summary.querySelector(':scope > .count');
      if (span) span.textContent = '(' + visible + ')';
      if (_superState) recountAll();
    };
    GROUPS.forEach((g, gi) => {
      const present = g.vals.filter(([v]) => cards.some(c => ((byN[c.dataset.id] || {})[g.key] || []).includes(v)));
      if (present.length < 2) return;
      present.forEach(([v, label], i) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'filter-chip-sub subtopic-chip year-chip' + (i === 0 && row.children.length ? ' year-chip-gap' : '');
        btn.dataset.group = g.key; btn.dataset.val = v;
        btn.setAttribute('aria-pressed', 'true');
        btn.textContent = label;
        btn.addEventListener('click', (e) => {
          e.preventDefault(); e.stopPropagation();
          btn.setAttribute('aria-pressed', btn.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
          apply();
        });
        btn.addEventListener('mousedown', (e) => e.stopPropagation());
        row.appendChild(btn);
      });
    });
    if (row.children.length) summary.appendChild(row);
  });
}

async function initIndexPage() {
  await bootstrapData();
  await fetchRemoteData();
  migrateLocalTopics();
  migrateLocalBboxes();
  initMenuBar();
  initSyncBar();
  initCollectionBar();
  bindBrowseModeTabs('by-topic');
  bindPageTabs('matura');
  initSuperTabs();
  // Restore previously-opened <details> BEFORE the hash handler (which
  // also opens sections by deep-link) so saved state doesn't fight it.
  initCollectionPersistence();
  handleSectionHash();
  window.addEventListener('hashchange', handleSectionHash);
  // Make sure we have the latest reviewer name from /user before colouring.
  await ensureNameFromToken();
  hydrateIndexCards();
  applyIndexStatuses();
  // Hide unapproved cards for signed-out viewers (default) and refresh
  // the summary/tab counts to reflect what's actually visible.
  // Year boxes: season / level / pola toggle chips in the summary.
  initYearFilters();
  // A closed box opens from a click anywhere inside it (the summary only
  // covers the top part when a neighbour makes the grid row taller).
  document.addEventListener('click', (e) => {
    const d = e.target;
    if (d && d.tagName === 'DETAILS' && !d.open && d.matches('.browse-mode-panel[data-mode="by-topic"] > .collection, .page-panel[data-panel="matura"] > .collection-l1')) d.open = true;
  });
  groupSubtopicsUnderMains();
  initSourceFilter();
  superRefresh();
  const exportAllBtn = document.getElementById('export-all');
  if (exportAllBtn) {
    exportAllBtn.addEventListener('click', () => {
      const data = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('prob-')) {
          try { data[k] = JSON.parse(localStorage.getItem(k)); } catch {}
        }
      }
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'all-changes.json';
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
    });
  }
}
