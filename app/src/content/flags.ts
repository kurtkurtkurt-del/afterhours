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
// the agent's sparks of the day and of the week per city (98, 99); the 31 plain kinds stay.
export const CITY_SPARKS_ON = false;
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
