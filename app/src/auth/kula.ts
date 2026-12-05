// "Sign in with kula" (content/flags.ts KULA_DOOR_ON / KULA_DOOR_LIVE, 121_kula_door.sql).
// The door is shut: there is no way yet for the sister app to say who someone is, so nothing
// is behind it. Same shape as signInWithGoogle so signup.tsx's provider() takes it as it is:
// true · signed in, false · cancelled, throws with a message on error.
// When it opens: get the sister app's proof here, hand it to the server (kula_link, through
// a server function that checks it), then sign in as the person the server names.
export async function signInWithKula(): Promise<boolean> {
  throw new Error('kula sign-in is not open yet');
}
