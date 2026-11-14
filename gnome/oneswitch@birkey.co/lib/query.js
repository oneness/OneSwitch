// Pure. Detect command mode ("> …") vs search mode. There is no web-search prefix:
// a query that matches nothing turns into the web search itself (model.js
// composeResults), so reaching the browser costs no keystroke of its own.
export function parseQuery(text) {
  const t = text || '';
  if (t.startsWith('>')) return { mode: 'command', value: t.slice(1).replace(/^\s+/, '') };
  return { mode: 'search', value: t };
}
