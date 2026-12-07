/** What `on(...)` and `onFrameEnd(...)` return: `dispose()` stops the listener. Calling it again does nothing. */
export interface OFDisposable {
  dispose(): void;
}
