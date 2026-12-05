/* afterhours — the poster wall (placeholder content) */

// 10 posters: 2 columns x 5 rows (owner, 04.11.2026: twenty took too long to scroll past).
const SHOWN = POSTERS.slice(0, 10);

const grid = document.getElementById("posters");
const info = document.getElementById("info");
const side = document.getElementById("side");
const fieldIndex = info.querySelector(".info-index");
const fieldKind = info.querySelector(".info-type");
const fieldTitle = info.querySelector(".info-title");
const fieldMeta = info.querySelector(".info-meta");
const fieldBody = info.querySelector(".info-body");

/* The kind of night arrives as a display name ("Club Night", "Konzert");
   its dictionary key is the same words as a slug. An unknown kind is
   shown as it came. */
function kindText(kind) {
  const key = "type." + String(kind || "").trim().toLowerCase().replace(/\s+/g, "-");
  return kind && AH.has(key) ? AH.t(key) : (kind || "");
}

/* A hand-picked night speaks its own line (featured.js); the dictionary
   holds that line in all three languages, the record's own is the fallback. */
function bodyText(p) {
  const key = "featured." + p.slug + ".body";
  return p.slug && AH.has(key) ? AH.t(key) : AH.bodyText(p.body);
}

// A short delay so the text does not flicker while the pointer crosses
// the gap between two posters
let hideTimer;

/* The wall is twenty separate SVG documents, each parsing its own fonts —
   the heaviest thing on the page, and on a phone most of them start below
   the fold. Only the frames near the viewport load; scrolling brings the
   rest. The first rows load eagerly so the opening paint is instant. */
const EAGER = 6;
const lazyPosters = "IntersectionObserver" in window
  ? new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const image = entry.target.querySelector("object, img");
        if (image && image.dataset.src) {
          if (image.tagName === "IMG") image.src = image.dataset.src;
          else image.data = image.dataset.src;
          delete image.dataset.src;
        }
        lazyPosters.unobserve(entry.target);
      });
    }, { rootMargin: "600px" })
  : null;

SHOWN.forEach((p, i) => {
  // The poster number comes from the record itself, not from its position
  const no = String(p.poster || i + 1).padStart(2, "0");

  // The frame: clickable, opens the event's own page in THIS tab.
  // A synced night has no folder; the shared shell reads its slug.
  // index.html is written out, as everywhere on this site: a bare
  // folder address only resolves on a server, not opened as a file.
  const box = document.createElement("a");
  box.className = "poster";
  box.href = p.image
    ? "explore/event/index.html?slug=" + encodeURIComponent(p.slug)
    : "explore/" + p.slug + "/index.html";
  /* An internal page: stay in this tab. Only the OUTWARD links
     (the ticket page, the store) may open a new one. */

  /* The image. A synced night is a photograph in an <img>, cropped to
     the frame; a drawn night stays an <object> (the SVG needs its own
     webfonts, which an <img> cannot fetch). */
  let image;
  let path;
  if (p.image) {
    image = document.createElement("img");
    image.alt = "";
    image.decoding = "async";
    path = AH.wallImage ? AH.wallImage(p.image) : p.image;
  } else {
    image = document.createElement("object");
    image.type = "image/svg+xml";
    path = p.posterPath || "posters/" + no + ".svg";
  }
  image.className = "poster-image";
  /* A hand-picked cover may carry its own crop position (featured.js) */
  if (p.pos) image.style.objectPosition = p.pos;
  if (lazyPosters && i >= EAGER) {
    image.dataset.src = path;
    lazyPosters.observe(box);
  } else if (image.tagName === "IMG") {
    image.src = path;
  } else {
    image.data = path;
  }
  box.appendChild(image);
  box.addEventListener("mouseenter", () => {
    clearTimeout(hideTimer);
    fieldIndex.textContent = String(i + 1).padStart(2, "0") + " / " + SHOWN.length;
    fieldKind.textContent = kindText(p.kind);
    fieldTitle.textContent = p.title;
    fieldMeta.textContent = p.meta;
    fieldBody.textContent = bodyText(p);
    side.classList.add("poster-hover");
  });

  // Leaving the poster takes the text away again
  box.addEventListener("mouseleave", () => {
    hideTimer = setTimeout(() => side.classList.remove("poster-hover"), 80);
  });
  grid.appendChild(box);
});

/* ---------- Moving between screens ----------
   Once the posters run out, a little more scrolling takes you to the next
   screen; scrolling back up returns you. The number of screens is read
   from the HTML, so adding a <section class="screen"> is enough. */

const screens = document.getElementById("screens");
const SCREEN_COUNT = screens.querySelectorAll(".screen").length;
const THRESHOLD = 240;        // extra scrolling needed before a screen changes (px)
let screen = 0;
let scrolled = 0;
let direction = 0;             // 1 down, -1 up
let moving = false;

// The walnut knob (three.js, ~130 KB zipped) loads only once the visitor
// leaves the first screen, so the landing page opens as fast as before.
let knobLoaded = false;
function loadKnob() {
  if (knobLoaded || !document.getElementById("knob")) return;
  knobLoaded = true;
  // A classic script, not a module: modules are blocked on file:// pages
  /* the mvp has no music (i18n.js AH.off.music): the knob turns, the radio stays silent */
  const music = !(window.AH && AH.off && AH.off.music);
  for (const src of music ? ["knob.js?v=209", "radio.js?v=209"] : ["knob.js?v=209"]) {
    const s = document.createElement("script");
    s.src = src;
    s.async = false;            // radio.js runs after knob.js
    document.body.appendChild(s);
  }
}

function goToScreen(target) {
  if (target === screen || target < 0 || target >= SCREEN_COUNT) return;

  // You cannot pass the second screen without swiping a card; the deck jumps
  if (screen === 1 && target > screen && deck.querySelector(".card2")) {
    nudgeDeck();
    return;
  }
  screen = target;
  scrolled = 0;
  if (target >= 1) loadKnob();
  moving = true;
  screens.style.setProperty("--screen", String(target));
  document.body.dataset.screen = String(target);
  setTimeout(() => { moving = false; }, 760);
}

// The first screen's button takes you one screen down instead of leaving
document.getElementById("show-me").addEventListener("click", (e) => {
  e.preventDefault();
  goToScreen(1);
});

window.addEventListener("wheel", (e) => {
  if (moving) return;

  const down = e.deltaY > 0;

  // On the first screen the wheel scrolls the poster column first
  if (screen === 0) {
    const target = e.target instanceof Node ? e.target : null;
    if (!target || !grid.contains(target)) grid.scrollTop += e.deltaY;

    const atEnd = grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 2;
    if (!down || !atEnd) {
      scrolled = 0;
      return;
    }
  }

  // If the direction changed, the scroll total resets
  if ((down ? 1 : -1) !== direction) {
    direction = down ? 1 : -1;
    scrolled = 0;
  }

  scrolled += Math.abs(e.deltaY);
  if (scrolled >= THRESHOLD) goToScreen(screen + (down ? 1 : -1));
}, { passive: true });

/* Touch has no wheel event: do the same move with a swipe */
const TOUCH_THRESHOLD = 70;   // px
let touchY = null;
let touchOnCard = false;
let touchAtEnd = false;

window.addEventListener("touchstart", (e) => {
  touchY = e.touches[0].clientY;
  const h = e.target;
  touchOnCard = !!(h && h.closest && h.closest(".card2, .sd-knob"));
  touchAtEnd = grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 4;
}, { passive: true });

window.addEventListener("touchend", (e) => {
  const start = touchY;
  touchY = null;
  if (start === null || touchOnCard || moving) return;

  const gap = start - e.changedTouches[0].clientY;   // swiping up is positive
  if (Math.abs(gap) < TOUCH_THRESHOLD) return;

  const down = gap > 0;
  // On the first screen you only move on at the end of the poster list
  if (screen === 0 && (!down || !touchAtEnd)) return;

  goToScreen(screen + (down ? 1 : -1));
}, { passive: true });

/* ---------- The second screen: a deck of 2 cards ----------
   Pull it right and it is kept and gone. Pull too little and it returns. */

const deck = document.getElementById("deck2");
const phone = document.getElementById("phone");
const lastLine = document.getElementById("last-line");
const swipeHint = document.getElementById("swipe-hint");

// The small nudge the card gives when you try to pass without swiping
let jumpTimer;
function nudgeDeck() {
  const card = deck.querySelector(".card2");
  if (!card) return;
  card.classList.remove("jump");
  void card.offsetWidth;               // restart the animation
  card.classList.add("jump");
  clearTimeout(jumpTimer);
  jumpTimer = setTimeout(() => card.classList.remove("jump"), 520);
}
const PULL_THRESHOLD = 120;              // px

/* The demo card is the FIRST night on the wall — live, that is the top
   hand-picked cover; offline, the old drawn poster stands in. The phone
   mock inside speaks about the same night, so the demo never lies. */
const demoNight = (window.POSTERS || [])[0];

if (demoNight && demoNight.image) {
  const oldPoster = document.querySelector(".phone-poster");
  if (oldPoster) {
    const img = document.createElement("img");
    img.className = "phone-poster";
    img.src = demoNight.image;
    img.alt = "";
    oldPoster.replaceWith(img);
  }
  const phoneTitle = document.querySelector(".phone-title");
  if (phoneTitle) phoneTitle.textContent = demoNight.title;
  const phoneMeta = document.querySelector(".phone-meta");
  if (phoneMeta) phoneMeta.textContent = (demoNight.meta || "").toUpperCase();
}

(function buildDemoCard() {
  const card = document.createElement("div");
  card.className = "card2";

  let image;
  if (demoNight && demoNight.image) {
    image = document.createElement("img");
    image.src = demoNight.image;
    image.alt = "";
  } else {
    image = document.createElement("object");
    image.type = "image/svg+xml";
    image.data = "posters/01.svg";
  }
  card.appendChild(image);

  let startX = null;
  let dx = 0;

  card.addEventListener("pointerdown", (e) => {
    // Only the top card can be dragged
    if (card !== deck.lastElementChild) return;
    startX = e.clientX;
    dx = 0;
    try { card.setPointerCapture(e.pointerId); } catch (_) {}
    card.classList.add("dragging");
    card.classList.remove("soft");
  });

  card.addEventListener("pointermove", (e) => {
    if (startX === null) return;
    dx = e.clientX - startX;
    card.style.transform = "translateX(" + dx + "px) rotate(" + (dx / 26) + "deg)";
  });

  function release() {
    if (startX === null) return;
    startX = null;
    card.classList.remove("dragging");
    card.classList.add("soft");

    if (dx > PULL_THRESHOLD) {
      // Kept: it flies off to the right
      card.style.transform = "translateX(120vw) rotate(18deg)";
      card.style.opacity = "0";
      // Drop it when the transition ends; if the transition never fires, the
      // timeout is the safety net
      let removed = false;
      const drop = () => {
        if (removed) return;
        removed = true;
        card.remove();
        // The deck is done: the phone screen opens
        if (!deck.querySelector(".card2")) {
          swipeHint.classList.add("hidden");
          phone.classList.add("open");
          // The phone holds for 1.6s, fades, and the closing line takes its place.
          // After 2s the text slides up and the phone returns beneath it.
          setTimeout(() => {
            phone.classList.remove("open");
            setTimeout(() => {
              lastLine.classList.add("open");
              setTimeout(() => {
                deck.classList.add("last-state");
                // On a phone the line rises to where the heading stands;
                // the heading steps aside (style.css, .screen2.closing)
                const screen2 = deck.closest(".screen2");
                if (screen2) screen2.classList.add("closing");
                phone.classList.add("open");
              }, 2000);
            }, 300);
          }, 1600);
        }
      };
      card.addEventListener("transitionend", drop, { once: true });
      setTimeout(drop, 400);
    } else {
      card.style.transform = "";
    }
  }

  card.addEventListener("pointerup", release);
  card.addEventListener("pointercancel", release);

  deck.appendChild(card);
})();


/* ---------- Sound: short recordings from last night (3 cities) ---------- */

/* ---------- Background music: the app's sound control ----------
   Tap: on / off with a soft fade. Hold: pick house, techno or rap; picking
   one also turns it on. Ten tracks per genre, played in order, looping.
   The genre is remembered; the music itself always starts off, because
   browsers do not let a page start sound on its own. radio.js turns it
   down while the knob plays a channel (window.ambient.duck). */

const ambient = (() => {
  const toggle = document.getElementById("sound-toggle");
  const list = document.getElementById("sound-genres");
  if (!toggle || !list || (window.AH && AH.off && AH.off.music)) return null; /* mvp: no music (i18n.js) */

  const GENRES = ["house", "techno", "rap"];
  const VOLUME = 0.7, FADE_MS = 600, HOLD_MS = 350;
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (err) { return null; } };

  let genre = GENRES.includes(store("ambient.genre")) ? store("ambient.genre") : "house";
  let index = 0;
  let on = false;
  let ducked = false;
  let fader = null;
  const audio = new Audio();
  audio.preload = "none";

  const src = () => "app/sound/" + genre + "/" + String(index + 1).padStart(2, "0") + ".m4a";
  const level = () => (on && !ducked ? VOLUME : 0);

  function fade() {
    clearInterval(fader);
    const target = level(), from = audio.volume, t0 = performance.now();
    if (target > 0 && audio.paused) {
      if (!audio.src) audio.src = src();
      audio.play().catch(() => {});
    }
    fader = setInterval(() => {
      const t = Math.min(1, (performance.now() - t0) / FADE_MS);
      try { audio.volume = from + (target - from) * t; } catch (err) { /* iOS */ }
      if (t >= 1) {
        clearInterval(fader);
        if (target === 0) audio.pause();
      }
    }, 40);
  }

  audio.addEventListener("ended", () => {
    index = (index + 1) % 10;
    audio.src = src();
    audio.play().catch(() => {});
  });

  function paint() {
    toggle.classList.toggle("on", on);
    toggle.setAttribute("aria-checked", String(on));
    toggle.querySelector(".sound-label").textContent = on ? AH.t("sound.on") : AH.t("sound.label");
    list.querySelectorAll("[data-genre]").forEach((b) => b.classList.toggle("on", b.dataset.genre === genre));
  }

  function setOn(v) { on = v; paint(); fade(); }
  function setGenre(g) {
    store("ambient.genre", g);
    if (g !== genre) {
      genre = g;
      index = 0;
      audio.pause();
      audio.volume = 0;
      audio.src = src();
    }
    setOn(true);
  }

  const openList = () => { list.hidden = false; paint(); };
  const closeList = () => { list.hidden = true; };

  // tap vs hold
  let holdTimer = null, held = false;
  toggle.addEventListener("pointerdown", () => {
    held = false;
    holdTimer = setTimeout(() => { held = true; openList(); }, HOLD_MS);
  });
  const cancelHold = () => clearTimeout(holdTimer);
  toggle.addEventListener("pointerup", cancelHold);
  toggle.addEventListener("pointerleave", cancelHold);
  toggle.addEventListener("contextmenu", (e) => { e.preventDefault(); openList(); });
  toggle.addEventListener("click", () => {
    if (held) { held = false; return; }
    closeList();
    setOn(!on);
  });
  // keyboard: the arrow opens the genres
  toggle.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); openList(); list.querySelector(".on, [data-genre]").focus(); }
  });

  list.addEventListener("click", (e) => {
    const b = e.target.closest("[data-genre]");
    if (!b) return;
    setGenre(b.dataset.genre);
    closeList();
    toggle.focus();
  });
  document.addEventListener("pointerdown", (e) => {
    if (!list.hidden && !e.target.closest("#sound")) closeList();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeList(); });

  paint();
  return window.ambient = {
    get on() { return on; },
    duck(v) { ducked = !!v; fade(); },
  };
})();


/* ---------- The third screen: afterhours cards running along a strip ---------- */

const s3Rail = document.getElementById("s3-rail");

// One card per night (a card has one face since 04.11.2026), then a gap.
// The list is printed twice; the counter keeps running so the SVG ids
  // never collide.
for (let again = 0; again < 2; again++) {
  CARDS.nights.forEach((night, i) => {
    const index = again * CARDS.nights.length + i;
    const pair = document.createElement("div");
    pair.className = "s3-pair";
    pair.innerHTML = CARDS.front(night, index);
    s3Rail.appendChild(pair);
  });
}

/* VENUES lives in venues.js — the landing page and maps both use it */


/* ---------- The sixth screen: the footer ----------
   The ground is always black. The clock is the visitor's own; the counter
   is worked out from the venues open at that moment. */

const clockField = document.getElementById("s6-clock");
const counterField = document.getElementById("s6-counter");


function updateFooter() {
  const now = new Date();
  const h = now.getHours();
  const min = now.getMinutes();

  clockField.textContent =
    String(h).padStart(2, "0") + ":" + String(min).padStart(2, "0") + " · münchen";

  // The venues open right now (night hours are written past 24)
  const hour = h + min / 60;
  const open = VENUES.filter((m) => {
    const from = m.opensAt;
    const until = m.opensAt + m.hours;
    return (hour >= from && hour < until) || (hour + 24 >= from && hour + 24 < until);
  }).length;

  counterField.textContent = open
    ? AH.tn("home.rooms", open)
    : AH.t("home.rooms.none");
}

updateFooter();
setInterval(updateFooter, 20000);

/* ---------- The honest city list, honestly derived ---------- */

/* The footer named six cities by hand while the coverage grew to
   ninety-odd; now the six brightest come from the database itself and
   the rest are counted, not promised. The hand-written list stays in
   the HTML as the offline answer. */
(function liveCityList() {
  const box = document.querySelector(".s6-cities");
  if (!box || !window.AH || !AH.request || AH.mode !== "live") return;
  AH.request("/rpc/city_counts", { method: "POST", body: "{}" })
    .then((rows) => {
      const full = (rows || []).filter((c) => Number(c.n) > 0 && (!AH.offers || AH.offers(c.slug))) /* the mvp's cities, i18n.js */
        .sort((a, b) => Number(b.n) - Number(a.n));
      if (full.length < (AH.cities ? 1 : 4)) return;   /* thin data: keep the old words (with the mvp's short list, any city will do) */
      box.textContent = "";
      full.slice(0, 6).forEach((c) => {
        const li = document.createElement("li");
        li.className = "open";
        li.textContent = c.name;
        box.appendChild(li);
      });
      if (full.length > 6) {
        const li = document.createElement("li");
        li.textContent = AH.tn("home.cities.more", full.length - 6);
        box.appendChild(li);
      }
    })
    .catch(() => {});
})();


/* ---------- The big heading of screen two has to FIT ----------
   Its size was measured for the english sentence (six lines at
   min(8.6vw, 14.5vh)). A translation has other words: the german one
   ran to seven lines and lost "stadt." under the edge of the screen, a
   long turkish word ran out of the column sideways. So the size in the
   stylesheet is only where we start; from there it shrinks until the
   last line stands clear of the bottom and no word leaves the column. */
(function () {
  const title = document.querySelector(".screen2-title");
  const screen2 = document.querySelector(".screen2");
  if (!title || !screen2) return;

  function fit() {
    title.style.fontSize = "";
    if (window.innerWidth <= 720) return;          // on a phone it is a normal heading
    const height = screen2.clientHeight || window.innerHeight;
    if (!height || !title.clientWidth) return;     // hidden tab: nothing to measure
    // rects, not offsetTop: the offset parent is the whole strip of screens
    const room = screen2.getBoundingClientRect().bottom - title.getBoundingClientRect().top - 40;
    let size = parseFloat(getComputedStyle(title).fontSize);
    for (let i = 0; i < 60 && size > 40; i++) {
      if (title.scrollHeight <= room && title.scrollWidth <= title.clientWidth + 1) break;
      size -= 2;
      title.style.fontSize = size + "px";
    }
  }

  fit();
  window.addEventListener("resize", fit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
})();
