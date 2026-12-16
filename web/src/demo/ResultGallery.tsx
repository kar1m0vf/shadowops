import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { Maximize2 } from "lucide-react";
import { localize, type DemoLocale } from "./locale";
import "./ResultGallery.css";

type Photo = { src: string; caption: string; alt: string };
type GalleryProps = { photos: [Photo, Photo]; locale: DemoLocale };
type Selection = { index: number; opener: number };
const width = 1440;
const height = 962;

function readSelection(): Selection | null {
  const photo = history.state?.shadowResultPhoto;
  return location.hash === "#replay" && [0, 1].includes(photo?.index) && [0, 1].includes(photo?.opener)
    ? photo : null;
}

export function ResultGallery({ photos, locale }: GalleryProps) {
  const [active, setActive] = useState(readSelection);
  const triggers = [useRef<HTMLButtonElement>(null), useRef<HTMLButtonElement>(null)];
  const closing = useRef(false);

  // One same-URL history entry, even after multiple swipes. Only consume gallery
  // traversals: leave real hash/language changes to ArchivedDemo's router.
  useLayoutEffect(() => {
    const owner = location.href;
    const restore = (event: PopStateEvent) => {
      const next = readSelection();
      if (owner === location.href && (active || next)) event.stopImmediatePropagation();
      closing.current = false;
      setActive(next);
    };
    window.addEventListener("popstate", restore, true);
    return () => window.removeEventListener("popstate", restore, true);
  }, [active, locale]);

  function select(index: number) {
    if (closing.current) return;
    const next = { index, opener: active?.opener ?? index };
    try {
      const state = { ...history.state, shadowResultPhoto: next };
      if (!active) history.pushState(state, "");
      else if (readSelection()) history.replaceState(state, "");
    } catch { /* A restricted embed can still show the viewer. */ }
    setActive(next);
  }

  function close() {
    if (closing.current) return;
    if (readSelection()) {
      try {
        closing.current = true;
        history.back();
        return;
      } catch { closing.current = false; }
    }
    setActive(null);
  }

  return (
    <>
      <div className="panel-body archive-screenshots">
        {photos.map((photo, index) => (
          <button key={photo.src} ref={triggers[index]}
            type="button" className="archive-shot archive-evidence" aria-haspopup="dialog"
            aria-label={photo.caption + ". " + localize(locale, "Открыть в галерее")} onClick={() => select(index)}>
            <img src={photo.src} width={width} height={height} alt={photo.alt} />
            <span className="archive-caption">{photo.caption} <Maximize2 size={16} aria-hidden="true" /></span>
          </button>
        ))}
      </div>
      {active && (
        <ResultLightbox photos={photos} locale={locale} index={active.index}
          opener={triggers[active.opener]} close={close}
          step={(direction) => select((active.index + direction + photos.length) % photos.length)} />
      )}
    </>
  );
}

type ViewerProps = GalleryProps & {
  index: number; opener: RefObject<HTMLButtonElement | null>; close: () => void; step: (direction: -1 | 1) => void;
};

// The portfolio's MediaLightbox, adapted for two identically sized screenshots.
// A native modal handles the top layer and makes the rest of the bank inert.
function ResultLightbox({ photos, locale, index, opener, close, step }: ViewerProps) {
  const t = (key: Parameters<typeof localize>[1]) => localize(locale, key);
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const capture = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ x: number; y: number; rect?: DOMRect } | null>(null);
  const gesture = useRef<{
    id: number; x: number; y: number; moved: boolean; drag?: { left: number; top: number };
  } | null>(null);
  const suppressUntil = useRef(0);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [dragging, setDragging] = useState(false);
  const [failed, setFailed] = useState<number[]>([]);
  const imageWidth = Math.min(size.width, size.height * width / height, width) * zoom;
  const imageHeight = imageWidth * height / width;

  useLayoutEffect(() => {
    const modal = dialog.current!;
    const view = viewport.current!;
    const root = document.documentElement;
    const body = document.body;
    const previous = [root.style.overflow, body.style.overflow];
    root.style.overflow = body.style.overflow = "hidden";
    modal.showModal();
    closeButton.current?.focus({ preventScroll: true });
    const measure = () => setSize({ width: view.clientWidth, height: view.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(view);
    return () => {
      observer.disconnect();
      modal.close();
      [root.style.overflow, body.style.overflow] = previous;
      opener.current?.focus({ preventScroll: true });
    };
  }, [opener]);

  useLayoutEffect(() => {
    capture.current?.getAnimations?.().forEach((animation) => animation.cancel());
    anchor.current = gesture.current = null;
    setDragging(false);
    setZoom(1);
    viewport.current?.scrollTo(0, 0);
  }, [index]);

  // Keep the viewed point centered across zoom steps. Animate pixels only;
  // native scrolling and its bounds already match the final magnification.
  useLayoutEffect(() => {
    const view = viewport.current!;
    const target = capture.current!;
    const point = anchor.current;
    if (!point) return;
    anchor.current = null;
    view.scrollLeft = point.x * imageWidth - size.width / 2;
    view.scrollTop = point.y * imageHeight - size.height / 2;
    if (!point.rect || !target.animate) return;
    target.getAnimations().forEach((animation) => animation.cancel());
    const next = target.getBoundingClientRect();
    const from = point.rect;
    if (next.width) target.animate([
      { transform: `translate(${from.left - next.left}px,${from.top - next.top}px) scale(${from.width / next.width})` },
      { transform: "none" },
    ], { duration: 280, easing: "cubic-bezier(.22,1,.36,1)" });
  }, [imageWidth, imageHeight, size]);

  function changeZoom(next: number) {
    const view = viewport.current!;
    if (!imageWidth || next < 1 || next > 4 || next === zoom) return;
    anchor.current = {
      x: imageWidth > size.width ? (view.scrollLeft + size.width / 2) / imageWidth : .5,
      y: imageHeight > size.height ? (view.scrollTop + size.height / 2) / imageHeight : .5,
      rect: matchMedia("(prefers-reduced-motion: reduce)").matches ? undefined : capture.current?.getBoundingClientRect(),
    };
    setZoom(next);
    if (next === 1 || next === 4) view.focus({ preventScroll: true });
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary) {
      gesture.current = null;
      suppressUntil.current = performance.now() + 350;
      return;
    }
    if (event.button !== 0) return;
    const view = event.currentTarget;
    const drag = zoom > 1 && event.pointerType !== "touch";
    gesture.current = {
      id: event.pointerId, x: event.clientX, y: event.clientY, moved: false,
      drag: drag ? { left: view.scrollLeft, top: view.scrollTop } : undefined,
    };
    if (zoom === 1 || drag) view.setPointerCapture(event.pointerId);
    if (drag) {
      event.preventDefault();
      view.focus({ preventScroll: true });
      setDragging(true);
    }
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const origin = gesture.current;
    if (origin?.id !== event.pointerId) return;
    const dx = event.clientX - origin.x, dy = event.clientY - origin.y;
    if (Math.hypot(dx, dy) > 8) origin.moved = true;
    if (!origin.drag) return; // Touch panning keeps native momentum when zoomed.
    event.currentTarget.scrollLeft = origin.drag.left - dx;
    event.currentTarget.scrollTop = origin.drag.top - dy;
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const origin = gesture.current;
    if (origin?.id !== event.pointerId) return;
    gesture.current = null;
    setDragging(false);
    const dx = event.clientX - origin.x, dy = event.clientY - origin.y;
    const cancelled = event.type !== "pointerup";
    if (cancelled || origin.moved || Math.hypot(dx, dy) > 8) suppressUntil.current = performance.now() + 350;
    const threshold = Math.max(40, Math.min(80, size.width * .15));
    if (!cancelled && zoom === 1 && Math.abs(dx) >= threshold && Math.abs(dx) > Math.abs(dy) * 1.25) {
      step(dx < 0 ? 1 : -1);
    }
  }

  function keyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (zoom === 1 && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      step(event.key === "ArrowLeft" ? -1 : 1);
    }
    if (event.key === "Tab") {
      const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled");
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (event.target === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }
  }

  return (
    <dialog className="media-lightbox" ref={dialog} aria-modal="true" aria-label={t("До и после подтверждения")}
      onCancel={(event) => { event.preventDefault(); close(); }} onKeyDown={keyDown}
      onClick={(event) => {
        if (performance.now() < suppressUntil.current || !(event.target instanceof Element)
          || event.target.closest("button, .media-lightbox__zoom, strong, span")) return;
        const bounds = capture.current!.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right ||
            event.clientY < bounds.top || event.clientY > bounds.bottom) close();
      }}>
      <div className="media-lightbox__header">
        <div className="media-lightbox__zoom">
          <button type="button" aria-label={t("Уменьшить")} disabled={zoom === 1} onClick={() => changeZoom(zoom - .5)}>−</button>
          <output aria-label={t("Масштаб")} aria-live="polite">{Math.round(zoom * 100)}%</output>
          <button type="button" aria-label={t("Увеличить")} disabled={zoom === 4} onClick={() => changeZoom(zoom + .5)}>+</button>
          <button type="button" disabled={zoom === 1} onClick={() => changeZoom(1)}>{t("Вписать")}</button>
        </div>
        <button type="button" ref={closeButton} className="media-lightbox__close" onClick={close}>{t("Закрыть")}</button>
      </div>
      <div className="media-lightbox__image" ref={viewport} data-zoom={zoom} data-dragging={dragging}
        tabIndex={zoom > 1 ? 0 : -1} role="region"
        aria-label={zoom === 1 ? t("Листайте снимки влево или вправо.") : t("Увеличенный снимок. Прокручивайте или перетаскивайте его.")}
        onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish}
        onLostPointerCapture={finish} onDoubleClick={() => changeZoom(zoom === 1 ? 2.5 : 1)}>
        <div className="media-lightbox__canvas" style={{ width: Math.max(size.width, imageWidth), height: Math.max(size.height, imageHeight) }}>
          <div ref={capture} className="media-lightbox__capture" style={{ width: imageWidth, height: imageHeight }}>
            {photos.map((photo, i) => (
              <div key={photo.src} aria-hidden={index !== i} className="media-lightbox__frame" data-current={index === i}>
                {failed.includes(i) ? <span>{t("Не удалось загрузить снимок.")}</span> :
                  <img src={photo.src} alt={photo.alt} width={width} height={height}
                    onError={() => setFailed((previous) => [...previous, i])} />}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="media-lightbox__footer">
        <span>{String(index + 1).padStart(2, "0")} / {String(photos.length).padStart(2, "0")}</span>
        <strong aria-live="polite" aria-atomic="true">{photos[index].caption}</strong>
        <div>
          <button type="button" onClick={() => step(-1)}>{t("Назад")}</button>
          <button type="button" onClick={() => step(1)}>{t("Далее")}</button>
        </div>
      </div>
    </dialog>
  );
}
