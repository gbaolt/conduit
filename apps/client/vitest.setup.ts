// jsdom has no popover API or layout, and ui-sdk opens every popup in the top layer with it.
if (typeof HTMLElement !== 'undefined') {
  const openPopovers = new WeakSet<Element>();
  const matches = Element.prototype.matches;
  Element.prototype.matches = function (this: Element, selector: string) {
    return selector === ':popover-open'
      ? openPopovers.has(this)
      : matches.call(this, selector);
  } as Element['matches'];
  HTMLElement.prototype.showPopover ??= function (this: HTMLElement) {
    openPopovers.add(this);
    this.style.setProperty('display', 'block');
  };
  HTMLElement.prototype.hidePopover ??= function (this: HTMLElement) {
    openPopovers.delete(this);
    this.style.removeProperty('display');
  };
  const isHidden = (node: Element | null): boolean =>
    node !== null &&
    (getComputedStyle(node).display === 'none' || isHidden(node.parentElement));
  HTMLElement.prototype.checkVisibility ??= function (this: HTMLElement) {
    return !isHidden(this);
  };
}
