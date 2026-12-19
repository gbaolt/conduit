/**
 * Opens `/` with a full page load after the user gains a workspace. Next keeps the dashboard mounted while it is
 * hidden, so a visit to `/` made while the user had no workspace keeps its redirect to onboarding, and a client
 * navigation back to `/` would run that redirect again.
 */
export function enterWorkspace() {
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- router.push would replay that redirect.
  window.location.assign('/');
}
