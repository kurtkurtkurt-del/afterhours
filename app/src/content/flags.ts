// Posts (the yours tab, post/new, the past feed) are off in what ships: the tab has
// been hidden since 12.10.2026 and the owner decided on 20.10.2026 (F26) to take the
// rest down with it rather than find it a new home. The code stays; the two screens
// redirect, the setting is not shown, and 81_posts_off.sql keeps the pushes from
// leaving. Flip to true to bring it all back.
export const POSTS_ON = false;

// Every city's record under cities on the owner's account while the records are new
// (22.10.2026): development builds only; what ships lists the cities you have been to.
export const ALL_CITY_RECORDS = __DEV__;

// ---------------------------------------------------------------------------------
// The minimum viable product (owner, 02.12.2026): what ships is one sentence — swipe
// your city's nights, keep them, your friends see, go together. Everything below is
// switched off for that first release and comes back by flipping its line to true.
// Nothing was deleted: the screens, the data files and the SQL all stay where they are.
// A closed screen redirects to the flow (lib/closed.tsx); a closed data call answers
// empty, so the buttons that hang on it never draw.
// ---------------------------------------------------------------------------------

// listen: the 30 second preview of the act (63_previews.sql, Apple / Deezer). Off because
// neither provider's terms clearly cover an app playing previews (promotional use only,
// a store badge beside each one, Deezer by approval).
export const LISTEN_ON = false;
// who is this: the written lines about the act (40_event_about.sql, Wikipedia + a model).
export const ABOUT_ON = false;
// the agent's sparks of the day and of the week per city (98, 99); the plain kinds stay.
export const CITY_SPARKS_ON = false;
// a city's own spark words (LOCAL in content/sparks.ts: munich and berlin titles, lines and
// real places). Off since 03.12.2026: one generic list of 92 for every city.
export const CITY_SPARK_TEXT_ON = false;
// the venue desk, community managers, featured nights and the "runs X" badge (97).
export const DESK_ON = false;
// dj pages, following a dj, dj stories, the staff's dj forms (20, 83).
export const DJS_ON = false;
// a member sending in a public night with a poster (43, 76, 117). Staff still add nights.
export const HOST_ON = false;
// a group's travel legs (61), its photo album and its memories page (44, 47).
export const TRAVEL_ON = false;
export const ALBUM_ON = false;
// the map of your people (101–103). Stays ON in the mvp: since 28.10.2026 it is the one
// place where a friend is added and a waiting request is answered.
export const PEOPLE_MAP_ON = true;
// specialties: the themed decks on connect (halloween, oktoberfest …).
export const SPECIALS_ON = false;
// the intro film and its buttons.
export const FILM_ON = false;
// the tap / NFC card that hands your handle to a phone held against yours.
export const TAP_ON = false;
// the cities the place picker offers; null lists every city that has nights.
export const MVP_CITIES: readonly string[] | null = ['berlin', 'istanbul', 'munchen'];

// The second cut (owner, 02.12.2026): what was left of the strangers' side and the extras.
// the AI-written first lines when asking a friend for an intro (backend/functions/intro-lines):
// a call to a model provider the privacy notice does not name, and a cost per use. The ask
// itself stays, with the reason and what the circle shows.
export const INTRO_LINES_ON = false;
// looking around without an account (an anonymous session). Off: the sign-up form needs an
// email; a guest session made before stays. Comes back with the iOS app (Apple asks for it).
export const GUEST_ON = false;
// a night's room after check-in and beforehours, the public comments under a night: the one
// place where strangers write to each other. Messages and group chats stay.
export const ROOMS_ON = false;
export const COMMENTS_ON = false;
// the background music (app/sound, CC BY tracks that need their artists named).
export const AMBIENT_ON = false;
// the waves: nights kept by friends of friends and one step further, and a spark sent past
// your friends. Your friends' deck stays.
export const WAVES_ON = false;
// the tips that open over a page the first time it is seen (components/Tips.tsx), and the
// "show the tips again" row in settings.
export const TIPS_ON = false;
// every intro film: the logo film when the app opens and the walk-through on the first visit
// to explore (the /film replay is FILM_ON above). Off: the app opens on a plain ground.
export const INTRO_FILMS_ON = false;
// the afterhours cards: the collection on your page and on a person's page, and the card
// that comes up after a check-in. Check-in itself stays (who is there, the undo).
export const CARDS_ON = false;
// stories: a photo post seen as a ring on top of messages for a day (and the + that adds
// one). Off: no ring, no +, and /post/new?story=1 sends to the flow like any post.
export const STORIES_ON = false;

// Connect, third cut (owner, 03.12.2026): the gallery under "with your people" shows only the
// nights your friends are going to. Off: the deck viewer (friends · yours · waves) never opens;
// the card button on a gallery card goes to that night's page instead; no deck samples in the
// gallery, and no "coming up in your city" nights filling it while friends had kept nothing.
export const FRIENDS_DECK_ON = false;
export const GALLERY_FILLER_ON = false;
// groups (owner, 03.12.2026): the groups section on connect, the groups' plans and votes in
// its gallery, the group chats in messages, and the invitation links (they open connect).
// The /groups screens stay in the code, with no way in.
export const GROUPS_ON = false;

// The kula door (owner, 05.12.2026; backend 121_kula_door.sql): "sign in with kula" on the
// sign-up screen, under google and apple. KULA_DOOR_ON shows the button; KULA_DOOR_LIVE says
// whether there is anything behind it. Today the door is shut: the button only says it opens
// soon (auth/kula.ts throws "not open yet", and kula_link() refuses on the server too). When
// the sister app can prove who someone is, auth/kula.ts is filled in and only the second
// line flips; google, apple, reauth.ts and safety.ts learn the 'kula' provider then.
export const KULA_DOOR_ON = true;
export const KULA_DOOR_LIVE = false;
