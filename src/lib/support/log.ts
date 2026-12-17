// The support inbox's one log line per refusal or fault (spec 4.9): a route
// and a code, never an id, an address, a key or text.

export function logCode(route: string, code: string): void {
  console.warn(JSON.stringify({ source: 'inbox', route, code }));
}
