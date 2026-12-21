import { useEffect, useLayoutEffect, useRef, useState, type HTMLAttributes } from "react";
import "./controls.css";

/** A row of choices with one pill that slides to the child carrying the class "on". */
export default function Slide({ as: As = "div", className = "", children, ...rest }: HTMLAttributes<HTMLElement> & { as?: "div" | "nav" }) {
  const box = useRef<HTMLElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const last = useRef("");
  const watched = useRef<{ ro: ResizeObserver; el: Element | null } | null>(null);

  const place = useRef((slide: boolean) => {
    const c = box.current, p = pill.current;
    if (!c || !p) return;
    const on = c.querySelector<HTMLElement>(":scope > .on");
    if (!on || !on.offsetWidth) {
      last.current = "";
      p.removeAttribute("data-on");
      return;
    }
    const l = on.offsetLeft, t = on.offsetTop;
    const at = [l, c.clientWidth - l - on.offsetWidth, t, c.clientHeight - t - on.offsetHeight];
    const key = at.join();
    if (key === last.current) return;
    if (slide && last.current) p.dataset.dir = l >= Number(last.current.split(",")[0]) ? "right" : "left";
    else p.removeAttribute("data-dir");
    last.current = key;
    [p.style.left, p.style.right, p.style.top, p.style.bottom] = at.map((v) => `${v}px`);
    p.dataset.on = "";
  }).current;

  // After every render the pill joins the chosen item; a resize only puts it back in place.
  useLayoutEffect(() => {
    place(true);
    const w = watched.current, on = box.current?.querySelector(":scope > .on") ?? null;
    if (!w || w.el === on) return;
    if (w.el) w.ro.unobserve(w.el);
    if (on) w.ro.observe(on);
    w.el = on;
  });
  useEffect(() => {
    const ro = new ResizeObserver(() => place(false));
    const el = box.current!.querySelector(":scope > .on");
    ro.observe(box.current!);
    if (el) ro.observe(el);
    watched.current = { ro, el };
    return () => {
      ro.disconnect();
      watched.current = null;
    };
  }, [place]);

  return (
    <As ref={box as React.RefObject<HTMLDivElement>} className={`slide ${className}`} {...rest}>
      <span ref={pill} className="slide-pill" aria-hidden />
      {children}
    </As>
  );
}

/**
 * The choice to highlight, when choosing reloads or remounts the page: the first render shows the
 * previous choice (kept for this browser tab), so the pill still slides to the new one.
 */
export function useCarried<T extends string>(id: string, value: T | null): T | null {
  const key = `orbital.slide.${id}`;
  const [shown, setShown] = useState<T | null>(() => {
    try {
      return (sessionStorage.getItem(key) as T | null) ?? value;
    } catch {
      return value;
    }
  });
  useEffect(() => {
    setShown(value);
    try {
      if (value) sessionStorage.setItem(key, value);
      else sessionStorage.removeItem(key);
    } catch {
      /* blocked storage: the pill starts in place */
    }
  }, [key, value]);
  return shown;
}
