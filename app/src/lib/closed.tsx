import type { ComponentType } from 'react';
import { Redirect } from 'expo-router';

// A screen behind a switch in content/flags.ts: on, it is the screen; off, whoever lands
// on its address (an old link, a push, a typed url on the web) is sent to the flow. The
// screen's own hooks never run while it is closed.
export function closedUnless<P extends object>(on: boolean, Screen: ComponentType<P>) {
  function Gate(props: P) {
    return on ? <Screen {...props} /> : <Redirect href="/flow" />;
  }
  Gate.displayName = `Gate(${Screen.displayName ?? Screen.name ?? 'Screen'})`;
  return Gate;
}
