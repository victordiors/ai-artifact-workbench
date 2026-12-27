/**
 * 禁用页面缩放相关手势与快捷键，把界面锁定为 100%。
 * 与 WebView2 的 ZoomControlEnabled=false 配合，覆盖触摸板捏合、Ctrl+滚轮与 Ctrl+加减/0。
 */
export function installZoomGuards(target: Document = document): () => void {
  const preventWheel = (event: Event) => {
    const wheel = event as WheelEvent;
    if (wheel.ctrlKey || wheel.metaKey || wheel.altKey) {
      event.preventDefault();
    }
  };
  const preventKey = (event: Event) => {
    const keyEvent = event as KeyboardEvent;
    if (!keyEvent.ctrlKey && !keyEvent.metaKey) return;
    const key = keyEvent.key;
    const code = keyEvent.code;
    const isZoomKey =
      key === "+" ||
      key === "-" ||
      key === "=" ||
      key === "_" ||
      key === "0" ||
      code === "NumpadAdd" ||
      code === "NumpadSubtract" ||
      code === "Numpad0" ||
      code === "Equal" ||
      code === "Minus" ||
      code === "Digit0";
    if (isZoomKey) event.preventDefault();
  };
  const preventGesture = (event: Event) => {
    event.preventDefault();
  };

  target.addEventListener("wheel", preventWheel, { passive: false, capture: true });
  target.addEventListener("keydown", preventKey, true);
  target.addEventListener("gesturestart", preventGesture, { passive: false });
  target.addEventListener("gesturechange", preventGesture, { passive: false });
  return () => {
    target.removeEventListener("wheel", preventWheel, true);
    target.removeEventListener("keydown", preventKey, true);
    target.removeEventListener("gesturestart", preventGesture);
    target.removeEventListener("gesturechange", preventGesture);
  };
}
