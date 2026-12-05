/* afterhours — three languages: english, deutsch, türkçe.

   This is the first script on every page, in the <head>, and it is
   deliberately a plain blocking one:

     <script src="../i18n.js?v=NN"></script>

   It decides the language, writes it onto <html lang>, and pulls in the
   dictionaries (lang/en.js always — it is the fallback — plus the chosen
   one) before the body is parsed. So by the time any other script runs,
   AH.t() already answers in the right language, and nothing on the page
   has to wait for a fetch. Classic scripts only: the site is also opened
   straight from disk (file://), where modules and fetch() do not work.

   The order the language is decided in:
     1. ?lang=de in the address (also remembered)
     2. what was chosen before (localStorage "afterhours.lang")
     3. the browser's own languages
     4. english

   In the markup:
     data-i18n="key"                 → textContent
     data-i18n-html="key"            → innerHTML (for <br />, <span> …)
     data-i18n-attr="placeholder:key; aria-label:key2"
     data-lang-block="de"            → long pages written out per language;
                                       style.css shows the matching block
     data-lang-pick                  → an empty element that becomes the
                                       en / de / tr switch

   In scripts:
     AH.t("key", { name: "x" })      → "{name}" in the text is filled in
     AH.tn("key", 3, { … })          → picks key.one / key.other, {n} = 3
     AH.i18nApply(element)           → translate markup a script just built
     AH.setLang("tr")                → remember, tell the account, reload

   The words live in lang/src/*.json (all three languages side by side);
   python3 tools-lang.py builds lang/en.js, de.js, tr.js out of them and
   refuses to if a key is missing a language.                            */

(function () {
  var SUPPORTED = ["en", "de", "tr"];
  var NAMES = { en: "english", de: "deutsch", tr: "türkçe" };
  var KEY = "afterhours.lang";

  var AH = (window.AH = window.AH || {});
  var me = document.currentScript;
  var src = (me && me.getAttribute("src")) || "i18n.js";
  var root = src.replace(/i18n\.js.*$/, "");
  var version = (src.match(/\?v=\d+/) || [""])[0];

  function known(code) {
    code = String(code || "").toLowerCase().slice(0, 2);
    return SUPPORTED.indexOf(code) >= 0 ? code : null;
  }

  function remembered() {
    try { return known(localStorage.getItem(KEY)); } catch (_) { return null; }
  }

  function remember(code) {
    try { localStorage.setItem(KEY, code); } catch (_) {}
  }

  function fromAddress() {
    try { return known(new URLSearchParams(location.search).get("lang")); }
    catch (_) { return null; }
  }

  function fromBrowser() {
    var list = navigator.languages || [navigator.language || ""];
    for (var i = 0; i < list.length; i++) {
      var code = known(list[i]);
      if (code) return code;
    }
    return null;
  }

  var asked = fromAddress();
  if (asked) remember(asked);
  var chosen = asked || remembered();
  var lang = chosen || fromBrowser() || "en";

  AH.lang = lang;
  AH.langs = SUPPORTED.slice();
  AH.langNames = NAMES;
  document.documentElement.lang = lang;

  /* The page is written in english. Until the words have been swapped
     the body stays hidden, so nobody watches it change language. */
  if (lang !== "en") document.documentElement.classList.add("i18n-wait");

  window.AH_LANG = window.AH_LANG || {};
  function pull(code) {
    document.write('<script src="' + root + "lang/" + code + ".js" + version + '"><\/script>');
  }
  pull("en");
  if (lang !== "en") pull(lang);

  /* ------------------------------------------------------------ words */

  function lookup(key) {
    var own = window.AH_LANG[lang];
    if (own && own[key] != null) return own[key];
    var en = window.AH_LANG.en;
    if (en && en[key] != null) return en[key];
    return undefined;
  }

  function fill(text, vars) {
    if (!vars || typeof text !== "string") return text;
    return text.replace(/\{(\w+)\}/g, function (whole, name) {
      return vars[name] == null ? whole : String(vars[name]);
    });
  }

  AH.t = function (key, vars) {
    var found = lookup(key);
    if (found === undefined) return key;
    return fill(found, vars);
  };

  AH.has = function (key) { return lookup(key) !== undefined; };

  /* One night, three nights. Turkish keeps the singular after a number,
     so its two forms are simply the same sentence. */
  AH.tn = function (key, n, vars) {
    var all = { n: n };
    for (var k in vars || {}) all[k] = vars[k];
    var form = Number(n) === 1 ? ".one" : ".other";
    var found = lookup(key + form);
    if (found === undefined) found = lookup(key + ".other");
    if (found === undefined) return key;
    return fill(found, all);
  };

  /* A synced night without a description of its own carries one stock
     sentence, written in english by the sync (sync-ticketmaster.mjs,
     bodyFor). It is ours, not data, so it is said in the page's language.
     Anything else is the organiser's text and stays as it came. */
  var SYNCED = /^A real night, straight off the listings for (.+?)\. What it turns into is decided at the door, same as always\.$/;
  AH.bodyText = function (body) {
    var found = SYNCED.exec(String(body || "").trim());
    return found ? AH.t("synced.body", { city: found[1] }) : body;
  };

  /* ----------------------------------------------------------- markup */

  function each(rootEl, selector, fn) {
    if (rootEl.matches && rootEl.matches(selector)) fn(rootEl);
    var list = rootEl.querySelectorAll(selector);
    for (var i = 0; i < list.length; i++) fn(list[i]);
  }

  function apply(rootEl) {
    rootEl = rootEl || document;

    each(rootEl, "[data-i18n]", function (el) {
      var found = lookup(el.getAttribute("data-i18n"));
      if (typeof found === "string") el.textContent = found;
    });

    each(rootEl, "[data-i18n-html]", function (el) {
      var found = lookup(el.getAttribute("data-i18n-html"));
      if (typeof found === "string") el.innerHTML = found;
    });

    each(rootEl, "[data-i18n-attr]", function (el) {
      el.getAttribute("data-i18n-attr").split(";").forEach(function (pair) {
        var at = pair.indexOf(":");
        if (at < 0) return;
        var name = pair.slice(0, at).trim();
        var found = lookup(pair.slice(at + 1).trim());
        if (name && typeof found === "string") el.setAttribute(name, found);
      });
    });

    each(rootEl, "[data-lang-pick]", buildPicker);
  }
  AH.i18nApply = apply;

  /* ------------------------------------------------------- the switch */

  function buildPicker(box) {
    if (box.dataset.langBuilt) return;
    box.dataset.langBuilt = "1";
    box.classList.add("lang");
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", AH.t("lang.label"));

    SUPPORTED.forEach(function (code) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "lang-code";
      b.textContent = box.hasAttribute("data-lang-names") ? NAMES[code] : code;
      b.lang = code;
      b.title = NAMES[code];
      b.setAttribute("aria-label", NAMES[code]);
      b.setAttribute("aria-pressed", code === lang ? "true" : "false");
      b.addEventListener("click", function () { AH.setLang(code); });
      box.appendChild(b);
    });
  }

  function addToMenu() {
    var nav = document.querySelector(".header .header-links");
    if (!nav || nav.parentNode.querySelector("[data-lang-pick]")) return;
    var wrap = document.createElement("span");
    wrap.className = "lang-menu";
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lang-globe";
    btn.setAttribute("aria-haspopup", "true");
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-label", AH.t("lang.label"));
    btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19M12 2.5c3 3.2 3 15.8 0 19M12 2.5c-3 3.2-3 15.8 0 19"/></svg><span class="lang-now">' + lang + "</span>";
    var box = document.createElement("span");
    box.setAttribute("data-lang-pick", "");
    wrap.appendChild(btn);
    wrap.appendChild(box);
    /* right of the pills (owner, 04.11.2026): the header's right cell holds the pills and the globe */
    var header = nav.parentNode;
    var right = header.querySelector(".header-right");
    if (!right) { right = document.createElement("span"); right.className = "header-right"; header.appendChild(right); }
    right.appendChild(wrap);
    buildPicker(box);
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      var open = wrap.classList.toggle("open");
      btn.setAttribute("aria-expanded", open ? "true" : "false");
    });
    document.addEventListener("click", function () { wrap.classList.remove("open"); btn.setAttribute("aria-expanded", "false"); });
  }

  /* ------------------------------------------------------ the account */

  function userId() {
    return AH.session && AH.session.user && AH.session.user.id;
  }

  function canAsk() {
    return Boolean(AH.request && AH.signedIn && AH.signedIn() && AH.mode === "live" && userId());
  }

  function tellAccount(code) {
    if (!canAsk()) return Promise.resolve();
    return AH.request("/profile_settings?user_id=eq." + userId(), {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ locale: code }),
    }).catch(function () {});
  }

  function reload() {
    /* A ?lang= left in the address would win over the new choice */
    try {
      var url = new URL(location.href);
      if (url.searchParams.has("lang")) {
        url.searchParams.delete("lang");
        location.replace(url.toString());
        return;
      }
    } catch (_) {}
    location.reload();
  }

  AH.setLang = function (code) {
    code = known(code);
    if (!code) return;
    remember(code);
    if (code === lang && !fromAddress()) return;

    var left = false;
    function go() { if (!left) { left = true; reload(); } }
    /* The account is told first, but a slow network must not hold the
       page: after 900 ms it changes anyway. */
    setTimeout(go, 900);
    tellAccount(code).then(go);
  };

  /* Somebody who signs in on a new device and has never chosen here gets
     the language their account remembers. A choice made on this device
     always wins over it. */
  function adoptFromAccount() {
    if (chosen || !canAsk()) return;
    AH.request("/profile_settings?user_id=eq." + userId() + "&select=locale")
      .then(function (rows) {
        var theirs = known(rows && rows[0] && rows[0].locale);
        if (!theirs) return;
        chosen = theirs;
        remember(theirs);
        if (theirs !== lang) reload();
      })
      .catch(function () {});
  }

  /* ------------------------------------------------------------ start */

  function show() {
    document.documentElement.classList.remove("i18n-wait");
  }

  /* The minimum viable product (owner, 02.12.2026): the same switches as the app's
     app/src/content/flags.ts. What is switched off here is not shown on the site; the
     pages and their scripts stay in the repository and come back by setting the line
     to false (or AH.cities to null). This file is the one script every page loads,
     which is why the switches sit here and not in a file of their own.
       host   — a member listing a public night with a poster (host/, djs/)
       listen — the 30 second preview on a night's page
       about  — the "who is this" lines on a night's page
       apple  — "continue with apple" on login/ and register/ (no iOS app yet, and the
                provider is not set up; the legal pages name Google sign-in only)
       music  — the landing's sound switch and the radio on the knob screen (CC BY tracks
                that need their artists named; the knob itself still turns)
       cards  — the afterhours cards: cards/ sends home and leaves the menus, the night
                page has no card band, a profile no shelf, help no card section
       rooms  — the room after check-in (help loses its room section)
       kula   — "sign in with kula" on login/ and register/ (05.12.2026, owner: the door is
                built now, empty). Shown: a tap says it opens soon (login.js, register.js).
                It carries data-door, never data-provider: session.js sends every
                [data-provider] to Supabase, which knows no such provider.
     AH.kulaLive — false while the door is empty (backend 121: kula_door() answers open =
                false). Only when the sign-in behind it exists does this turn true. */
  AH.off = { host: true, listen: true, about: true, apple: true, music: true, cards: true, rooms: true, kula: false };
  AH.kulaLive = false;
  AH.cities = ["berlin", "istanbul", "munchen"];
  AH.offers = function (slug) { return !AH.cities || AH.cities.indexOf(slug) !== -1; };

  function mvp() {
    if (AH.off.music) {
      var sound = document.getElementById("sound");
      if (sound) sound.parentNode.removeChild(sound);
    }
    if (AH.off.apple) {
      var apple = document.querySelectorAll('[data-provider="apple"]');
      for (var a = 0; a < apple.length; a++) apple[a].parentNode.removeChild(apple[a]);
    }
    if (AH.off.kula) {
      var kula = document.querySelectorAll('[data-door="kula"]');
      for (var k = 0; k < kula.length; k++) kula[k].parentNode.removeChild(kula[k]);
    }
    /* the closed pages send whoever lands on them home; every link to them leaves the menus */
    var closed = [];
    if (AH.off.host) closed.push("host", "djs");
    if (AH.off.cards) closed.push("cards");
    if (!closed.length) return;
    if (new RegExp("/(" + closed.join("|") + ")/(index\\.html)?$").test(location.pathname)) { location.replace("../index.html"); return; }
    for (var c = 0; c < closed.length; c++) {
      var links = document.querySelectorAll('a[href$="' + closed[c] + '/index.html"]');
      for (var i = 0; i < links.length; i++) links[i].parentNode.removeChild(links[i]);
    }
    var gone = [];
    if (AH.off.cards) gone.push("help.card.title");
    if (AH.off.rooms) gone.push("help.room.title");
    for (var g = 0; g < gone.length; g++) {
      var help = document.querySelector('[data-i18n="' + gone[g] + '"]');
      if (help && help.closest("section")) help.closest("section").remove();
    }
  }

  function start() {
    try { mvp(); apply(document); addToMenu(); } finally { show(); }

    var waits = [];
    if (AH.sessionReady) waits.push(AH.sessionReady);
    if (AH.ready) waits.push(AH.ready);
    if (waits.length) {
      Promise.all(waits).then(adoptFromAccount).catch(function () {});
      if (AH.onSessionChange) AH.onSessionChange(adoptFromAccount);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }

  /* Whatever happens, the page is never left hidden */
  setTimeout(show, 1500);
})();
