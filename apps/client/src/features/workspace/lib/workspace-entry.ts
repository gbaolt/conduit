/** Whether the dashboard opens behind the splash (`splash`) or straight onto the page (`instant`). */
export type WorkspaceEntry = 'splash' | 'instant';

const ATTRIBUTE = 'data-workspace-entry';
const BOOTED_KEY = 'conduit:workspace-booted';

/**
 * Runs inline before the dashboard's first paint, so a load that skips the splash never flashes it. Only a
 * reload or a history step in a tab that has opened the dashboard before skips it, and only while its
 * largest stylesheet came from the browser cache: a cache hit transfers nothing and a 304 only headers. A
 * new tab, a typed URL or a link in, and a hard reload all show the splash. splash.css hides the entering
 * splash while `<html>` carries `instant`.
 */
export const WORKSPACE_ENTRY_SCRIPT = `(function(){try{var nav=performance.getEntriesByType('navigation')[0];var css=performance.getEntriesByType('resource').filter(function(e){return /\\.css(\\?|$)/.test(e.name)}).sort(function(a,b){return b.encodedBodySize-a.encodedBodySize})[0];var cold=!!css&&css.transferSize>1024&&css.transferSize>=css.encodedBodySize;var back=!!nav&&(nav.type==='reload'||nav.type==='back_forward');var warm=back&&!cold&&sessionStorage.getItem('${BOOTED_KEY}')==='1';document.documentElement.setAttribute('${ATTRIBUTE}',warm?'instant':'splash')}catch(e){}})()`;

/**
 * This mount's entry. A page load gets the entry script's verdict. After the dashboard has opened once in
 * this tab, `markWorkspaceBooted` leaves `instant`, so an in-app return to the dashboard skips the splash.
 * Without either, as when a tab signs in and then opens the dashboard, it is a first open.
 */
export function readWorkspaceEntry(): WorkspaceEntry {
  if (typeof document === 'undefined') return 'splash';

  return document.documentElement.getAttribute(ATTRIBUTE) === 'instant'
    ? 'instant'
    : 'splash';
}

/** Records that the dashboard opened in this tab, for later reloads and in-app returns. */
export function markWorkspaceBooted() {
  document.documentElement.setAttribute(ATTRIBUTE, 'instant');
  try {
    sessionStorage.setItem(BOOTED_KEY, '1');
  } catch {
    // A tab that blocks storage shows the splash on every reload.
  }
}
