/* afterhours — the settings page.
   The whole job is in database functions: the profile is read with
   profile_me(), its fields are written in one request with
   profile_setup(), and the three settings that are switches are written
   straight onto profile_settings (the rule already allows nothing but
   your own row).

   Signed out, or with the backend off, the page is honest: the form
   does not appear at all, and it says why.  */

(function () {
  const AH = (window.AH = window.AH || {});

  const outside = document.getElementById("set-out");
  const inside = document.getElementById("set-in");
  if (!outside || !inside) return;

  const el = (id) => document.getElementById(id);
  const handleField = el("set-handle");
  const handleStatus = el("set-handle-status");
  const nameField = el("set-name");
  const bioField = el("set-bio");
  const cityBox = el("set-city");
  const status = el("set-status");

  let profile = null;      /* the row from profile_me() */
  let city = null;         /* the chosen city slug */

  const call = (fn, body) =>
    AH.request("/rpc/" + fn, { method: "POST", body: JSON.stringify(body || {}) });

  const scalar = (c) => (Array.isArray(c) ? c[0] : c);

  function say(box, text, kind) {
    box.textContent = text || "";
    box.className = "account-status" + (kind ? " " + kind : "");
  }

  /* --- two-option rows: the chosen one dark, the other faint --- */

  function buildChoice(box, value, save) {
    [...box.querySelectorAll("button")].forEach((d) => {
      d.classList.toggle("selected", d.dataset.value === String(value));
      d.onclick = () => {
        if (d.classList.contains("selected")) return;
        save(d.dataset.value).then(() => buildChoice(box, d.dataset.value, save));
      };
    });
  }

  function writeSetting(field, value) {
    const id = AH.session && AH.session.user && AH.session.user.id;
    const body = {};
    body[field] = value === "true" ? true : value === "false" ? false : value;
    return AH.request("/profile_settings?user_id=eq." + id, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify(body),
    })
      .then(() => say(status, AH.t("word.saved"), "ok"))
      .catch((h) => say(status, AH.errorText(h, AH.t("settings.save.failed")), "error"));
  }

  /* --- cities ---
     It grew to fifty-four; a flat list would not read. We grouped them by
     country inside a scrolling box — the country→city order from explore,
     folded into one box. Only cities that have a night appear. */

  function buildCities(chosen) {
    return call("city_counts")
      .then((list) => {
        cityBox.textContent = "";
        city = chosen;

        const groups = [];
        (list || []).filter((c) => Number(c.n) > 0).forEach((c) => {
          const last = groups[groups.length - 1];
          if (last && last.country === c.country) last.cities.push(c);
          else groups.push({ country: c.country, cities: [c] });
        });

        const mark = () => [...cityBox.querySelectorAll("button")]
          .forEach((x) => x.classList.toggle("selected", x.dataset.value === city));

        groups.forEach((g) => {
          const name = document.createElement("p");
          name.className = "set-country";
          name.textContent = (g.country || "").toLowerCase();
          cityBox.appendChild(name);

          const row = document.createElement("div");
          row.className = "set-choice";
          g.cities.forEach((c) => {
            const d = document.createElement("button");
            d.type = "button";
            d.dataset.value = c.slug;
            d.textContent = c.name.toLowerCase();
            d.onclick = () => { city = c.slug; mark(); };
            row.appendChild(d);
          });
          cityBox.appendChild(row);
        });

        mark();

        /* If the chosen city is mid-list, scroll the box to it */
        const open = cityBox.querySelector("button.selected");
        if (open) cityBox.scrollTop = Math.max(0, open.offsetTop - 40);
      })
      .catch(() => { cityBox.textContent = ""; });
  }

  /* --- the handle: ask whether it is free as you type --- */

  const HANDLE_WORDS = {
    ok: AH.t("settings.handle.ok"), yours: AH.t("settings.handle.yours"),
    taken: AH.t("settings.handle.taken"),
    format: AH.t("settings.handle.format"), empty: "",
  };

  /* checkNo keeps a slow answer for an old spelling from overwriting the
     verdict already shown for the current one. */
  let pending = null, checkNo = 0;
  handleField && handleField.addEventListener("input", () => {
    clearTimeout(pending);
    const mine = ++checkNo;
    const h = handleField.value.trim();
    if (!h) { say(handleStatus, ""); return; }
    pending = setTimeout(() => {
      call("handle_status", { p_handle: h })
        .then((c) => {
          if (mine !== checkNo) return;
          say(handleStatus, HANDLE_WORDS[scalar(c)] || "",
            scalar(c) === "taken" || scalar(c) === "format" ? "error" : "ok");
        })
        .catch(() => { if (mine === checkNo) say(handleStatus, ""); });
    }, 300);
  });

  /* --- the four profile fields: in one request --- */

  const ANSWERS = {
    ok: AH.t("word.saved"), taken: AH.t("settings.answer.taken"),
    format: AH.t("settings.answer.format"), empty: AH.t("settings.answer.empty"),
    nocity: AH.t("settings.answer.nocity"), signedout: AH.t("settings.answer.signedout"),
    /* the name rule of 122 (an older database never gives these) */
    "name:long": AH.t("settings.answer.name.long"),
    "name:reserved": AH.t("settings.answer.name.reserved"),
    "name:character": AH.t("settings.answer.name.character"),
  };

  el("set-save").onclick = function () {
    say(status, AH.t("settings.saving"));
    call("profile_setup", {
      p_handle: handleField.value.trim(),
      p_display_name: nameField.value.trim(),
      p_city_slug: city,
      p_bio: bioField.value.trim(),
    })
      .then((c) => {
        const s = scalar(c);
        say(status, ANSWERS[s] || String(s), s === "ok" ? "ok" : "error");
        if (s === "ok") load();
      })
      .catch((h) => say(status, AH.errorText(h, AH.t("settings.save.failed")), "error"));
  };

  /* --- signing out --- */

  /* This browser only (S29): the session ends on the server too, not just here. */
  el("set-signout").onclick = function () {
    AH.signOut().then(() => { location.href = "../login/index.html"; });
  };

  /* Every phone and browser on this account loses its session (scope=global).
     First, while the session still works, every phone of the account leaves the
     push list (push_unregister_all, 136); an older server without the call
     answers with an error, a call that hangs is let go after five seconds, and
     the sign-out goes on either way. */
  el("set-signout-all").onclick = function () {
    const phones = AH.token
      ? Promise.race([call("push_unregister_all").catch(() => {}), new Promise((done) => setTimeout(done, 5000))])
      : Promise.resolve();
    phones.then(() => {
      const token = AH.token;   /* the call may have renewed it */
      AH.dropSession();
      return token
        ? AH.auth("/logout?scope=global", { method: "POST", headers: { Authorization: "Bearer " + token } }).catch(() => {})
        : null;
    }).then(() => { location.href = "../login/index.html"; });
  };

  /* A new email: Supabase mails the new address (and the old, when "secure email
     change" is on); the change happens when the link is opened. The password lives
     on reset/, which works signed in as a plain "change my password". */
  el("set-email-save").onclick = function () {
    const box = el("set-email-status");
    const email = el("set-email").value.trim();
    if (!email || email.indexOf("@") < 1) { say(box, AH.t("login.bad.email"), "error"); return; }
    say(box, AH.t("reset.sending"));
    AH.auth("/user?redirect_to=" + encodeURIComponent(location.origin + location.pathname.replace(/settings\/.*$/, "login/")), {
      method: "PUT",
      headers: { Authorization: "Bearer " + AH.token },
      body: JSON.stringify({ email: email }),
    })
      .then(() => say(box, AH.t("settings.email.sent"), "ok"))
      .catch((h) => say(box, AH.errorText(h, AH.t("settings.email.failed")), "error"));
  };

  /* --- taking your data with you ---
     The GDPR right of access, and the one page a person would look for it
     on. One call, one file; the browser saves it without anything leaving
     for a third party. */

  const exportStatus = el("set-export-status");
  el("set-export").onclick = function () {
    say(exportStatus, AH.t("settings.export.working"));
    call("export_me")
      .then((data) => {
        if (!data) throw new Error("nothing came back");
        const name = "afterhours-" + (profile && profile.handle ? profile.handle : "me")
          + "-" + new Date().toISOString().slice(0, 10) + ".json";
        const file = new Blob([JSON.stringify(data, null, 2)],
                              { type: "application/json" });
        const url = URL.createObjectURL(file);
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        /* Let the download start before the address is thrown away. */
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        say(exportStatus, AH.t("settings.export.done", { name: name }), "ok");
      })
      .catch((h) => say(exportStatus,
        AH.errorText(h, AH.t("settings.export.failed")), "error"));
  };

  /* --- the people you blocked (50_blocks.sql): a button each to unblock.
     Blocking itself happens in the app, on the person's page. --- */
  function loadBlocked() {
    const box = el("set-blocked");
    call("my_blocks")
      .then((rows) => {
        box.textContent = "";
        if (!rows || !rows.length) {
          const none = document.createElement("p");
          none.className = "account-about";
          none.textContent = AH.t("settings.blocked.none");
          box.appendChild(none);
          return;
        }
        rows.forEach((r) => {
          const b = document.createElement("button");
          b.type = "button";
          /* since 124 the list keeps the name seen at the moment of the block (their
             display name, or their handle then) and gives no handle; a database from
             before 124 gives the handle of now, shown as @handle, as in the app */
          b.textContent = (r.display_name || (r.handle ? "@" + r.handle : "") || AH.t("settings.blocked.someone")) + " · " + AH.t("settings.blocked.undo");
          b.onclick = () => call("unblock_user", { p_other: r.id }).then(loadBlocked, () => {});
          box.appendChild(b);
        });
      })
      .catch(() => { box.textContent = ""; });
  }

  /* --- deleting the account: two steps, the second asks you to type your own handle --- */

  /* Every file in your folder of the photos bucket goes first (profile photo, posts,
     group photos), as in the app: storage cannot be emptied from SQL, and after the
     account is gone nobody may touch them (24_photos.sql, 51_safety.sql). */
  const storage = (path, body, method) =>
    fetch((window.AH_CONFIG || {}).url.replace(/\/$/, "") + "/storage/v1/object" + path, {
      method: method || "POST",
      headers: { apikey: (window.AH_CONFIG || {}).anonKey, Authorization: "Bearer " + AH.token, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then((res) => {
      if (!res.ok) throw new Error("storage " + res.status);
      return res.json().catch(() => null);
    });
  async function listAll(dir) {
    const out = [];
    for (let offset = 0; ; offset += 100) {
      const page = (await storage("/list/photos", { prefix: dir, limit: 100, offset: offset })) || [];
      for (const f of page) {
        if (f.id) out.push(dir + "/" + f.name);
        else out.push(...(await listAll(dir + "/" + f.name)));
      }
      if (page.length < 100) return out;
    }
  }
  async function removeFiles() {
    const uid = AH.session && AH.session.user && AH.session.user.id;
    if (!uid) return;
    const files = await listAll(uid);
    for (let i = 0; i < files.length; i += 100) {
      await storage("/photos", { prefixes: files.slice(i, i + 100) }, "DELETE");
    }
  }

  const deleteStatus = el("set-delete-status");
  el("set-delete").onclick = function () {
    el("set-confirm").hidden = false;
    el("set-confirm-field").focus();
  };

  el("set-confirm-button").onclick = function () {
    const written = el("set-confirm-field").value.trim().toLowerCase();
    /* an account that never picked a handle (Apple or Google, sign-up unfinished)
       confirms with the word instead; it could not delete at all before (F7) */
    const want = profile && profile.handle ? profile.handle : AH.t("del.word").toLowerCase();
    if (!profile || written !== want) {
      say(deleteStatus, AH.t("settings.delete.exact"), "error");
      return;
    }
    say(deleteStatus, AH.t("settings.delete.working"));
    /* the server deletes only for a sign-in from the last ten minutes (111); an older
       session goes to delete/, which sends the email link first, before any file goes */
    call("signed_in_recently")
      .then((fresh) => {
        if (fresh !== true) { location.href = "../delete/index.html"; throw null; }
      })
      .then(() => removeFiles())
      .then(() => call("delete_account"))
      .then(() => {
        AH.dropSession();
        location.href = "../index.html";
      })
      .catch((h) => { if (h) say(deleteStatus, AH.errorText(h, AH.t("settings.delete.failed")), "error"); });
  };

  /* --- start --- */

  function fill(p) {
    profile = p;
    handleField.value = p.handle || "";
    nameField.value = p.display_name || "";
    bioField.value = p.bio || "";

    el("set-who").textContent = (AH.session && AH.session.user && AH.session.user.email)
      ? AH.t("login.in.as", { email: AH.session.user.email }) : AH.t("login.in");

    const day = p.created_at ? String(p.created_at).slice(0, 10) : "";
    el("set-numbers").textContent =
      [AH.tn("settings.numbers.kept", p.kept_count),
       AH.tn("settings.numbers.friends", p.friend_count),
       AH.tn("settings.numbers.comments", p.comment_count)]
        .join(" · ") + (day ? " · " + AH.t("settings.numbers.since", { day: day }) : "");

    buildChoice(el("set-kept"), p.kept_visibility, (v) => writeSetting("kept_visibility", v));
    buildChoice(el("set-found"), p.discoverable, (v) => writeSetting("discoverable", v));
    loadBlocked();

    return buildCities(p.city_slug);
  }

  function load() {
    return call("profile_me").then((r) => {
      const p = Array.isArray(r) ? r[0] : r;
      if (p) fill(p);
      return p;
    });
  }

  function render() {
    const CONFIG = window.AH_CONFIG || {};
    if (!(CONFIG.url && CONFIG.anonKey)) {
      outside.hidden = false;
      inside.hidden = true;
      /* The note carries data-i18n for its signed-out sentence; this can
         run before i18n.js stamps the page, which would write it back. */
      el("set-out-note").removeAttribute("data-i18n");
      el("set-out-note").textContent = AH.t("settings.closed");
      outside.querySelector(".page-button").hidden = true;
      return;
    }
    const signedIn = Boolean(AH.signedIn && AH.signedIn());
    outside.hidden = signedIn;
    inside.hidden = !signedIn;
    if (signedIn) {
      load().catch((h) => say(status, AH.errorText(h, AH.t("settings.load.failed")), "error"));
    }
  }

  AH.sessionReady.then(render);
  AH.onSessionChange(render);
})();
