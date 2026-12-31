/**
 * jsdom has no scrollIntoView. A test that wants to see the calls spies on this one. It answers
 * with a promise, as Chrome's does, although its type says that it answers nothing: an effect that
 * passed it on would take its part of the page down.
 */
if (typeof Element !== "undefined")
  Element.prototype.scrollIntoView = () => Promise.resolve() as unknown as void;
