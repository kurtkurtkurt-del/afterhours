/* afterhours — host an event (owner, 04.11.2026): the poster on the left, the facts on
   the right, publish at the bottom. A night goes to the database as a submission
   (event_submit: staff look at it, then it is on the wall and in the app). The poster
   goes to the public posters bucket first, under the person's own id. */

(function () {
  const AH = (window.AH = window.AH || {});
  const t = (k, v) => (AH.t ? AH.t(k, v) : k);
  const $ = (id) => document.getElementById(id);

  /* 117_poster_uploads.sql takes jpeg or png up to 3 MB */
  const POSTER_MAX = 3 * 1024 * 1024;
  /* the posters bucket is public: the picked file itself never goes up. It is drawn
     again on a canvas and a fresh jpeg is made from that, so whatever the camera wrote
     into the file (the place it was taken, the phone, the time) stays behind. Like the
     app: at most 1440 wide, jpeg at 0.82; a little lower if that is still over 3 MB.
     A file the browser cannot draw is refused. Kept on AH for tools-poster-test.py. */
  const POSTER_WIDE = 1440, POSTER_QUALITY = [0.82, 0.7, 0.6];
  function cleanPoster(f) {
    return new Promise((done, fail) => {
      const url = URL.createObjectURL(f);
      const img = new Image();
      img.onerror = () => { URL.revokeObjectURL(url); fail(new Error("poster")); };
      img.onload = () => {
        URL.revokeObjectURL(url);
        const w = Math.min(img.naturalWidth, POSTER_WIDE);
        const h = Math.round((img.naturalHeight * w) / (img.naturalWidth || 1));
        if (!w || !h) return fail(new Error("poster"));
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        const g = c.getContext("2d");
        g.fillStyle = "#fff"; /* a see-through png lands on white, not black */
        g.fillRect(0, 0, w, h);
        g.drawImage(img, 0, 0, w, h);
        const at = (i) => c.toBlob((b) => {
          if (b && b.size <= POSTER_MAX) return done(b);
          if (b && i + 1 < POSTER_QUALITY.length) return at(i + 1);
          fail(new Error(b ? "size" : "poster"));
        }, "image/jpeg", POSTER_QUALITY[i]);
        at(0);
      };
      img.src = url;
    });
  }
  AH.cleanPoster = cleanPoster;

  const form = $("host-form");
  if (!form) return;
  const file = $("host-file"), preview = $("host-preview"), words = $("host-poster-words"), poster = $("host-poster");
  const said = $("host-said"), publish = $("host-publish");
  let kind = "", who = "tickets";

  /* --- the poster: pick or drop, then show it in the frame --- */
  /* jpeg or png up to 3 MB; anything else is refused here, not silently dropped at the
     bucket. file.chosen holds the redrawn jpeg on its way (a promise), never the file */
  function showFile(f) {
    if (!f || !/^image\/(jpeg|png)$/.test(f.type)) { if (f) say("host.err.poster.type", true); return; }
    if (f.size > POSTER_MAX) return say("host.err.poster.size", true);
    const pick = (file.chosen = cleanPoster(f));
    pick
      .then((clean) => {
        if (file.chosen !== pick) return;
        preview.src = URL.createObjectURL(clean);
        preview.hidden = false;
        words.hidden = true;
        poster.classList.add("has");
      })
      .catch(() => {
        if (file.chosen !== pick) return;
        file.chosen = null;
        say("host.err.poster.type", true);
      });
  }
  file.addEventListener("change", () => showFile(file.files[0]));
  ["dragenter", "dragover"].forEach((ev) => poster.addEventListener(ev, (e) => { e.preventDefault(); poster.classList.add("over"); }));
  ["dragleave", "drop"].forEach((ev) => poster.addEventListener(ev, (e) => { e.preventDefault(); poster.classList.remove("over"); }));
  poster.addEventListener("drop", (e) => showFile(e.dataTransfer.files[0]));

  /* --- the pills: one kind, one audience --- */
  function pills(box, attr, set) {
    box.addEventListener("click", (e) => {
      const b = e.target.closest(".host-pill");
      if (!b) return;
      [...box.children].forEach((x) => x.classList.toggle("on", x === b));
      set(b.dataset[attr]);
    });
  }
  pills($("host-kind"), "kind", (v) => { kind = v; });
  pills($("host-for"), "for", (v) => { who = v; });

  /* --- the cities, from the database --- */
  const citySel = $("host-city");
  const fillCities = () => AH.request("/cities?select=slug,name&status=eq.live&order=name")
    .then((rows) => rows.forEach((c) => {
      const o = document.createElement("option");
      o.value = c.slug; o.textContent = c.name.toLowerCase();
      citySel.appendChild(o);
    }))
    .catch(() => {});
  if (AH.request) fillCities();

  /* --- say something under the fields --- */
  function say(key, bad) {
    said.textContent = t(key);
    said.hidden = false;
    said.classList.toggle("bad", Boolean(bad));
  }

  /* --- the poster goes to storage: posters/<user>/<time>.jpg, the redrawn one only --- */
  function uploadPoster(chosen) {
    const me = AH.session && AH.session.user && AH.session.user.id;
    const path = (me || "anon") + "/" + Date.now() + ".jpg";
    const base = (window.AH_CONFIG && AH_CONFIG.url || "").replace(/\/$/, "");
    return chosen.then((clean) => fetch(base + "/storage/v1/object/posters/" + path, {
      method: "POST",
      headers: { apikey: AH_CONFIG.anonKey, Authorization: "Bearer " + AH.token, "Content-Type": "image/jpeg", "x-upsert": "false" },
      body: clean,
    })).then((r) => { if (!r.ok) throw new Error("upload " + r.status); uploaded = path; return base + "/storage/v1/object/public/posters/" + path; });
  }
  /* a poster whose night never went in is taken down again (ten per person at most) */
  let uploaded = "";
  function dropPoster() {
    if (!uploaded) return;
    const base = (window.AH_CONFIG && AH_CONFIG.url || "").replace(/\/$/, "");
    fetch(base + "/storage/v1/object/posters/" + uploaded, { method: "DELETE", headers: { apikey: AH_CONFIG.anonKey, Authorization: "Bearer " + AH.token } }).catch(() => {});
    uploaded = "";
  }

  /* --- publish --- */
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!(AH.signedIn && AH.signedIn())) return say("host.err.signin", true);
    const name = $("host-name").value.trim(), city = citySel.value, date = $("host-date").value, link = $("host-link").value.trim();
    if (!name || !kind || !city || !date || !link) return say("host.err.fill", true);
    /* a night for your own people is not a listing: on the wall everyone would see it.
       That lives in the app as a spark (make → among friends); nothing is sent from here */
    if (who === "friends") return say("host.friends.app", true);

    const venue = $("host-venue").value.trim();
    const line = $("host-body").value.trim();
    /* the venue by name and who the night is for travel in the body for now: the
       submission takes a venue id and a ticket link, nothing else (the reviewer reads it) */
    const body = [venue ? "@ " + venue : "", who !== "tickets" ? "[" + who + "]" : "", line].filter(Boolean).join("\n");

    publish.disabled = true;
    say("host.sending");
    const withPoster = file.chosen
      ? uploadPoster(file.chosen).catch(() => { say("host.err.poster", true); return ""; })
      : Promise.resolve("");
    withPoster
      .then((image) => AH.request("/rpc/event_submit", {
        method: "POST",
        body: JSON.stringify({
          p_title: name, p_city: city, p_type: kind, p_venue: null,
          p_date: date, p_time: $("host-time").value || "23:00",
          p_body: body, p_ticket_url: link, p_image_url: image || "",
        }),
      }))
      .then(() => {
        uploaded = "";
        say("host.done");
        form.reset();
        preview.hidden = true; words.hidden = false; poster.classList.remove("has"); file.chosen = null;
        [...$("host-kind").children].forEach((x) => x.classList.remove("on")); kind = "";
      })
      .catch((err) => { dropPoster(); said.textContent = String(err && err.message || err).toLowerCase(); said.hidden = false; said.classList.add("bad"); })
      .then(() => { publish.disabled = false; });
  });
})();
