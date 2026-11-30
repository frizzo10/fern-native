// Lets App.js (and the Find tab) ask Home to open one of its tools (e.g. after a feature tour ends)
// without going through navigation params. A request made before Home has mounted is kept until
// Home subscribes. `opts.returnTo` names the tab to go back to when the tool is closed.
let listener = null;
let pending = null;

export function subscribeOpenTool(fn) {
  listener = fn;
  if (pending) { const p = pending; pending = null; setTimeout(() => fn(p.key, p.opts), 300); }
  return () => { if (listener === fn) listener = null; };
}

export function requestOpenTool(key, opts) {
  if (listener) listener(key, opts); else pending = { key, opts };
}
