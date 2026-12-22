/** Matches a dialog or menu that is open, so Escape closes it before the panel underneath. */
export const OPEN_OVERLAY_SELECTOR =
  '[role="dialog"]:not([hidden]):not([data-closed]), [role="alertdialog"]:not([hidden]):not([data-closed]), [role="menu"]:not([hidden]):not([data-closed])';
