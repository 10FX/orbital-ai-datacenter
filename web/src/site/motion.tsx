// Motion helpers for the landing page: text that rises word by word, numbers that count up,
// statements that light up with the scroll, images that open as they enter the screen.
// All of them respect "reduce motion" through the MotionConfig at the page root.
import { Children, useEffect, useRef, type ReactNode } from "react";
import { animate, motion, useInView, useMotionValue, useReducedMotion, useScroll, useTransform, type MotionValue } from "motion/react";

export const ease = [0.22, 1, 0.36, 1] as const;

/** Splits a string into words that rise out of a mask, one after the other. */
export function Words({ text, delay = 0, stagger = 0.045, now = false, show = true, className }: { text: string; delay?: number; stagger?: number; now?: boolean; show?: boolean; className?: string }) {
  const words = text.split(/(\s+)/);
  let i = 0;
  return (
    <span className={`words ${className ?? ""}`} aria-label={text}>
      {words.map((w, k) =>
        /^\s+$/.test(w) ? (
          w
        ) : (
          <span className="word" key={k} aria-hidden>
            <motion.span
              className="word-in"
              initial={{ y: "105%" }}
              {...(now ? { animate: { y: show ? "0%" : "105%" } } : { whileInView: { y: "0%" }, viewport: { once: true, margin: "-8% 0px" } })}
              transition={{ duration: 0.9, ease, delay: delay + stagger * i++ }}
            >
              {w}
            </motion.span>
          </span>
        ),
      )}
    </span>
  );
}

/** A number that counts up from zero the first time it is seen. */
export function CountUp({ value, format, duration = 1.6, delay = 0, hold = false }: { value: number; format: (v: number) => string; duration?: number; delay?: number; hold?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true, margin: "-5% 0px" });
  const reduce = useReducedMotion();
  const mv = useMotionValue(reduce ? value : 0);
  const text = useTransform(mv, (v) => format(v));
  useEffect(() => {
    if (!seen || hold || !Number.isFinite(value)) return;
    if (reduce) return void mv.set(value);
    const c = animate(mv, value, { duration, ease, delay });
    return () => c.stop();
  }, [seen, hold, value, duration, delay, reduce, mv]);
  return (
    <motion.span ref={ref} className="num">
      {Number.isFinite(value) ? text : "–"}
    </motion.span>
  );
}

/** A large statement whose words brighten one by one as it scrolls through the screen. */
export function ScrollText({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.85", "end 0.45"] });
  // Children: strings (dim until reached) and elements (kept, then brightened as one word).
  const parts: { node: ReactNode; key: number }[] = [];
  let k = 0;
  Children.forEach(children, (c) => {
    if (typeof c === "string") c.split(/(\s+)/).forEach((w) => parts.push({ node: w, key: k++ }));
    else parts.push({ node: c, key: k++ });
  });
  const words = parts.filter((p) => typeof p.node !== "string" || !/^\s*$/.test(p.node as string));
  let i = 0;
  return (
    <p className={className} ref={ref}>
      {parts.map((p) => {
        if (typeof p.node === "string" && /^\s*$/.test(p.node)) return p.node;
        const at = i++ / words.length;
        return <Lit key={p.key} p={scrollYProgress} at={at} span={1.6 / words.length}>{p.node}</Lit>;
      })}
    </p>
  );
}

function Lit({ p, at, span, children }: { p: MotionValue<number>; at: number; span: number; children: ReactNode }) {
  const o = useTransform(p, [at, at + span], [0.18, 1]);
  return <motion.span style={{ opacity: o }}>{children}</motion.span>;
}

/** An image that opens from a rounded inset and settles from a slight zoom, then drifts with the scroll. */
export function RevealImg({ src, alt, className, ratio, parallax = 6, eager }: { src: string; alt: string; className?: string; ratio?: string; parallax?: number; eager?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const y = useTransform(scrollYProgress, [0, 1], [`-${parallax}%`, `${parallax}%`]);
  return (
    <motion.div
      ref={ref}
      className={`rimg ${className ?? ""}`}
      style={ratio ? { aspectRatio: ratio } : undefined}
      initial={{ clipPath: "inset(10% 8% 10% 8% round 28px)", opacity: 0.2 }}
      whileInView={{ clipPath: "inset(0% 0% 0% 0% round 22px)", opacity: 1 }}
      viewport={{ once: true, margin: "-10% 0px" }}
      transition={{ duration: 1.3, ease }}
    >
      <motion.img
        src={src}
        alt={alt}
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        style={{ y, scale: 1 + (2 * parallax) / 100 }}
        initial={{ filter: "blur(10px)" }}
        whileInView={{ filter: "blur(0px)" }}
        viewport={{ once: true }}
        transition={{ duration: 1.2, ease }}
      />
    </motion.div>
  );
}

/** An endless horizontal ribbon. Hovering pauses it. */
export function Marquee({ children, seconds = 40 }: { children: ReactNode; seconds?: number }) {
  return (
    <div className="marquee" style={{ ["--dur" as string]: `${seconds}s` }}>
      <div className="marquee-track">
        <div className="marquee-set">{children}</div>
        <div className="marquee-set" aria-hidden>
          {children}
        </div>
      </div>
    </div>
  );
}

/** Rises into place when it enters the screen. */
export function Reveal({ children, delay = 0, className, y = 28 }: { children: ReactNode; delay?: number; className?: string; y?: number }) {
  return (
    <motion.div className={className} initial={{ opacity: 0, y }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-12% 0px" }} transition={{ duration: 0.9, ease, delay }}>
      {children}
    </motion.div>
  );
}
