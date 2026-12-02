/* afterhours — the explore filter.
   Our own list instead of a native <select>: a white panel that opens on
   click, the chosen row marked, empty cities left faint while still
   saying how many nights they have.

   This also retired an old trick: because a select is as wide as its
   longest option, we used to measure the text and set the width by hand
   just to keep the arrow next to the label. Our own button is already
   only as wide as its contents. */

(function () {
  const area = document.querySelector(".ex-filter");
  if (!area) return;

  const AH = (window.AH = window.AH || {});
  const live = () => AH.mode === "live";

  /* The chosen state. The wall reads this. A null country and city mean
     everywhere. The page may have set it before this file ran (the wall
     opens on the home city, any night); only then is nothing set here. */
  AH.filter = AH.filter || { country: null, city: null, kind: null, date: "tonight" };

  /* explore/?kind=<kind> — a shared address may point straight at one
     kind. Only a kind the list below knows is accepted. */
  const wantedKind = new URLSearchParams(location.search).get("kind");

  /* The values are what the database and the wall compare; only the
     names are words, and they come from the dictionary. */
  const KINDS = [
    { value: null, name: AH.t("type.all") },
    { value: "rave", name: AH.t("type.rave") },
    { value: "club-night", name: AH.t("type.club-night") },
    { value: "konzert", name: AH.t("type.konzert") },
    { value: "festival", name: AH.t("type.festival") },
    { value: "meetup", name: AH.t("type.meetup") },
    { value: "hausparty", name: AH.t("type.hausparty") },
  ];

  const DATES = [
    ["tonight", "when.tonight"], ["tomorrow", "when.tomorrow"],
    ["this weekend", "when.weekend"], ["this week", "when.week"],
    ["this month", "when.month"], ["any night", "when.any"],
  ].map(([value, key]) => ({ value: value, name: AH.t(key) }));

  const nights = (n) => AH.tn("filter.nights", n);

  /* A continent has a stable code, so it can be said in the visitor's
     language; one the dictionary does not know keeps the database's name.
     Countries stay as the database writes them — in their own language. */
  function continentName(slug, name) {
    const key = "filter.continent." + slug;
    return slug && AH.has(key) ? AH.t(key) : name;
  }

  /* With the backend off we have exactly one city; we do not invent more. */
  const LOCAL_CITIES = [
    { slug: "munchen", name: "münchen", country: "Deutschland",
      country_slug: "de", n: (window.POSTERS || []).length },
  ];

  let cities = LOCAL_CITIES;

  /* ---------- the drop-down ---------- */

  const openOnes = [];

  function list(box, options, currentValue, onPick) {
    const button = box.querySelector(".fl-button");
    const value = box.querySelector(".fl-value");
    const panel = box.querySelector(".fl-list");

    const chosen = options.find((s) => s.value === currentValue) ||
      options.find((s) => !s.title);
    value.textContent = chosen ? chosen.name : "—";

    panel.textContent = "";
    options.forEach((s) => {
      /* A group heading: not clickable, it only separates */
      if (s.title) {
        const b = document.createElement("p");
        b.className = "fl-group";
        b.textContent = s.title;
        panel.appendChild(b);
        return;
      }

      const item = document.createElement("button");
      item.type = "button";
      item.className = "fl-item" + (s.value === currentValue ? " selected" : "") +
        (s.empty ? " empty" : "");

      const name = document.createElement("span");
      name.textContent = s.name;
      item.appendChild(name);

      if (s.note) {
        const note = document.createElement("em");
        note.className = "fl-note";
        note.textContent = s.note;
        item.appendChild(note);
      }

      item.addEventListener("click", () => {
        close(box);
        if (s.value !== currentValue) onPick(s.value);
      });
      panel.appendChild(item);
    });

    button.onclick = (e) => {
      e.stopPropagation();
      const wasOpen = box.classList.contains("open");
      closeAll();
      if (!wasOpen) open(box);
    };

    /* The arrows drive the list the way they would a native select:
       down/up from the button opens it on the first or last row, the
       same keys walk the rows, Escape hands the focus back. */
    button.onkeydown = (e) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      closeAll();
      open(box);
      const items = panel.querySelectorAll(".fl-item");
      const first = e.key === "ArrowDown" ? items[0] : items[items.length - 1];
      if (first) first.focus();
    };

    panel.onkeydown = (e) => {
      const items = [...panel.querySelectorAll(".fl-item")];
      const at = items.indexOf(document.activeElement);
      if (e.key === "ArrowDown") {
        e.preventDefault();
        (items[at + 1] || items[0]).focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        (items[at - 1] || items[items.length - 1]).focus();
      } else if (e.key === "Home" && items.length) {
        e.preventDefault();
        items[0].focus();
      } else if (e.key === "End" && items.length) {
        e.preventDefault();
        items[items.length - 1].focus();
      } else if (e.key === "Escape") {
        close(box);
        button.focus();
      }
    };
  }

  function open(box) {
    box.classList.add("open");
    box.querySelector(".fl-button").setAttribute("aria-expanded", "true");
    box.querySelector(".fl-list").hidden = false;
    openOnes.push(box);
  }

  function close(box) {
    box.classList.remove("open");
    box.querySelector(".fl-button").setAttribute("aria-expanded", "false");
    box.querySelector(".fl-list").hidden = true;
  }

  function closeAll() {
    document.querySelectorAll(".fl.open").forEach(close);
  }

  document.addEventListener("click", closeAll);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeAll(); });

  /* ---------- the filters ---------- */

  const boxes = {
    country: area.querySelector('[data-field="country"]'),
    city: area.querySelector('[data-field="city"]'),
    kind: area.querySelector('[data-field="kind"]'),
    date: area.querySelector('[data-field="date"]'),
  };

  /* Countries are grouped by continent: 18 countries do not read as one
     flat list. Continents that have nights come first, and the whole
     world sits above all of them. */
  function countryOptions() {
    const seen = new Map();
    let total = 0;
    cities.forEach((s) => {
      if (!s.country_slug) return;
      const o = seen.get(s.country_slug) ||
        { value: s.country_slug, name: s.country, continent: s.continent || "",
          continentSlug: s.continent_slug || "", n: 0 };
      o.n += Number(s.n || 0);
      total += Number(s.n || 0);
      seen.set(s.country_slug, o);
    });

    const countries = [...seen.values()];
    const everywhere = [{
      value: null, name: AH.t("filter.everywhere"),
      note: total ? nights(total) : "", empty: !total,
    }];
    const continents = new Map();
    countries.forEach((c) => {
      const g = continents.get(c.continent) || { name: c.continent, slug: c.continentSlug, n: 0, countries: [] };
      g.n += c.n;
      g.countries.push(c);
      continents.set(c.continent, g);
    });

    const ordered = [];
    [...continents.values()]
      .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))
      .forEach((k) => {
        if (k.name) ordered.push({ title: continentName(k.slug, k.name) });
        k.countries
          .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))
          .forEach((c) => ordered.push({
            value: c.value, name: c.name, empty: !c.n,
            note: c.n ? nights(c.n) : AH.t("filter.nothing"),
          }));
      });
    return everywhere.concat(ordered);
  }

  /* No country picked: the one honest answer is everywhere. */
  function cityOptions() {
    if (!AH.filter.country) {
      return [{ value: null, name: AH.t("filter.everywhere") }];
    }
    return cities
      .filter((s) => s.country_slug === AH.filter.country)
      .map((s) => ({
        value: s.slug,
        name: s.name,
        empty: !Number(s.n),
        note: Number(s.n) ? nights(Number(s.n)) : AH.t("filter.nothing"),
      }));
  }

  function draw() {
    list(boxes.country, countryOptions(), AH.filter.country, (v) => {
      AH.filter.country = v;
      /* When the country changes, move to its first city that has nights */
      const o = cityOptions();
      const full = o.find((x) => !x.empty) || o[0];
      AH.filter.city = full ? full.value : null;
      draw();
      redeal();
    });

    list(boxes.city, cityOptions(), AH.filter.city, (v) => {
      AH.filter.city = v;
      draw();
      redeal();
    });

    list(boxes.kind, KINDS, AH.filter.kind, (v) => {
      AH.filter.kind = v;
      draw();
      redeal();
    });

    /* The date filters for real now — every synced night carries a true
       date. (It sat inert while the invented nights had guessed ones.) */
    list(boxes.date, DATES, AH.filter.date, (v) => {
      AH.filter.date = v;
      draw();
      redeal();
    });
  }

  function redeal() {
    if (AH.redeal) AH.redeal("global deck");
  }

  /* "i feel lucky": throws you at a random city that has nights. It never
     picks the one you are in — staying put does not feel lucky. The kind
     is cleared too, so everything is open where you land. */
  AH.randomCity = function () {
    const full = cities.filter(
      (s) => Number(s.n) > 0 && s.slug !== AH.filter.city);
    if (!full.length) return null;

    const choice = full[Math.floor(Math.random() * full.length)];
    AH.filter.country = choice.country_slug;
    AH.filter.city = choice.slug;
    AH.filter.kind = null;
    draw();
    return choice;
  };

  /* ---------- start ---------- */

  function fetchCities() {
    if (!live()) return Promise.resolve(LOCAL_CITIES);
    return AH.request("/rpc/city_counts", { method: "POST", body: "{}" })
      .then((rows) => (rows || []).filter((c) => !AH.offers || AH.offers(c.slug))) /* the mvp's cities, i18n.js */
      .catch(() => LOCAL_CITIES);
  }

  Promise.resolve(AH.ready)
    .then(fetchCities)
    .then((rows) => {
      if (rows && rows.length) cities = rows;
      const mine = cities.find((s) => s.slug === AH.filter.city);
      if (mine) AH.filter.country = mine.country_slug || AH.filter.country;

      /* The address asked for one kind: set it and deal again — the
         first deal ran unfiltered before this file had a say. */
      if (wantedKind && KINDS.some((k) => k.value === wantedKind)) {
        AH.filter.kind = wantedKind;
        draw();
        redeal();
        return;
      }
      draw();
    });
})();
