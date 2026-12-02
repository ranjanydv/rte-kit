// jsdom lacks layout, popovers and a few events; these stubs keep state and command tests running. Layout is checked in a real browser.
const zeroRect = (): DOMRect => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) });
const noRects = Object.assign([] as DOMRect[], { item: () => null }) as unknown as DOMRectList;

Range.prototype.getClientRects = () => noRects;
Range.prototype.getBoundingClientRect = zeroRect;
document.elementFromPoint = () => null;

HTMLElement.prototype.showPopover = function showPopover() {
  this.setAttribute('data-test-popover', '');
};
HTMLElement.prototype.hidePopover = function hidePopover() {
  this.removeAttribute('data-test-popover');
};
HTMLElement.prototype.togglePopover = function togglePopover() {
  if (this.hasAttribute('data-test-popover')) this.hidePopover();
  else this.showPopover();
  return this.hasAttribute('data-test-popover');
};

if (!window.visualViewport) {
  const vv = new EventTarget() as unknown as VisualViewport;
  Object.defineProperties(vv, {
    width: { get: () => window.innerWidth },
    height: { get: () => window.innerHeight },
    offsetTop: { value: 0 },
    offsetLeft: { value: 0 },
  });
  Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
}
if (!window.requestAnimationFrame) {
  window.requestAnimationFrame = (cb) => window.setTimeout(() => cb(performance.now()), 16);
  window.cancelAnimationFrame = (id) => window.clearTimeout(id);
}
