import { motion, useAnimationControls, useMotionValue, useReducedMotion, useSpring, type TargetAndTransition } from "motion/react";
import { useEffect, useRef, useState } from "react";

export type Mood = "hello" | "happy" | "thinking" | "firm" | "asleep";

const INK = "#152447";
const PAPER = "#fff";
const BLUE = "#5e6ad2";
const BEAK = "#e8d25a";

const SOFT = { type: "spring", stiffness: 110, damping: 14 } as const;

// Every pose names rotate and y, so moving between moods never snaps.
const HEAD: Record<Mood, TargetAndTransition> = {
  hello: { rotate: 0, y: 0, transition: SOFT },
  happy: { rotate: [0, -4, 4, 0], y: [0, -10, 0, -4, 0], transition: { duration: 0.9, ease: "easeInOut" } },
  thinking: { rotate: -11, y: 0, transition: SOFT },
  firm: { rotate: [0, -9, 8, -6, 4, 0], y: 0, transition: { duration: 0.9, ease: "easeInOut" } },
  asleep: { rotate: 9, y: 8, transition: { type: "spring", stiffness: 40, damping: 12 } },
};

/** How far the upper eyelid is lowered: 0 is open, 1 is shut. */
const LID: Record<Mood, number> = { hello: 0, happy: 0, thinking: 0.2, firm: 0.45, asleep: 1 };

/** Peffy the penguin, drawn in code so there are no image assets to load. */
export function Peffy({ mood, beat }: { mood: Mood; beat: number }) {
  const still = useReducedMotion();
  const svg = useRef<SVGSVGElement>(null);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const eyeX = useSpring(x, { stiffness: 200, damping: 18 });
  const eyeY = useSpring(y, { stiffness: 200, damping: 18 });

  const head = useAnimationControls();
  const [blink, setBlink] = useState(false);

  // beat changes on every decision, so a second refusal shakes his head again.
  useEffect(() => {
    void head.start(HEAD[mood]);
  }, [head, mood, beat]);

  useEffect(() => {
    if (still) return;
    let timer: number;
    const wait = () => {
      timer = window.setTimeout(() => {
        setBlink(true);
        timer = window.setTimeout(() => {
          setBlink(false);
          wait();
        }, 130);
      }, 2500 + Math.random() * 3000);
    };
    wait();
    return () => window.clearTimeout(timer);
  }, [still]);

  useEffect(() => {
    if (still) return;
    const look = (e: PointerEvent) => {
      const box = svg.current?.getBoundingClientRect();
      if (!box) return;
      const dx = e.clientX - (box.left + box.width / 2);
      const dy = e.clientY - (box.top + box.height * 0.35);
      const reach = Math.min(1, Math.hypot(dx, dy) / 200) * 1.6;
      const angle = Math.atan2(dy, dx);
      x.set(Math.cos(angle) * reach);
      y.set(Math.sin(angle) * reach);
    };
    window.addEventListener("pointermove", look);
    return () => window.removeEventListener("pointermove", look);
  }, [still, x, y]);

  // Each stroke draws itself on first load, like a marker on paper.
  const ink = (d: string, delay = 0, width = 6, fill = "none") => (
    <motion.path
      d={d}
      fill={fill}
      stroke={INK}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      initial={still || beat > 0 ? false : { pathLength: 0 }}
      animate={{ pathLength: 1 }}
      transition={{ duration: 0.7, delay }}
    />
  );

  return (
    <svg ref={svg} className="mascot" viewBox="55 0 135 148" role="img" aria-label={`Peffy the penguin looks ${mood === "hello" ? "calm" : mood}`}>
        <motion.g animate={still ? undefined : { y: [0, -2.5, 0] }} transition={{ duration: 3.8, repeat: Infinity, ease: "easeInOut" }}>
        <motion.g animate={head} style={{ originX: 0.5, originY: 0.9 }}>
          <path d="M75 112c-5 17-16 31-28 56h149c-9-18-19-32-25-57-14 14-82 14-96 1Z" fill={BLUE} />
          <path d="M102 122c-12 12-17 28-18 48h77c-1-20-6-36-18-48Z" fill={PAPER} />
          {ink("M75 112c7-13 2-31 6-48 5-27 21-43 42-43 24 1 41 20 40 49-1 18 1 30 8 41", 0, 6, BLUE)}
          <path d="M121 45c9-17 39-12 40 17 1 14-2 24 3 40-6 20-24 27-43 27s-35-8-41-26c5-14 3-28 4-41 2-29 29-34 37-17Z" fill={PAPER} />
          {ink("M75 112c-5 17-16 31-27 52M171 111c5 18 15 32 24 50", 0.35, 6)}
          {ink("M101 126c-10 12-14 27-15 44M143 126c11 11 16 27 17 44", 0.55, 3.5)}
          {ink("M113 22c-2-7 1-12 7-15M123 21c3-5 7-7 12-7", 1, 3.5)}
          {[97, 143].map((cx) =>
            mood === "happy" ? (
              <path key={cx} d={`M${cx - 8} 65q8 -11 16 0`} stroke={INK} strokeWidth="5" fill="none" strokeLinecap="round" />
            ) : (
              <g key={cx}>
                <motion.g style={{ x: eyeX, y: eyeY }}>
                  <circle cx={cx} cy="62" r="5.5" fill={INK} />
                </motion.g>
                <motion.rect x={cx - 9} y="53" width="18" height="17" fill={PAPER} initial={false} animate={{ scaleY: blink ? 1 : LID[mood] }} transition={{ duration: 0.1 }} style={{ originY: 0 }} />
                {LID[mood] > 0 && ink(`M${cx - 8} ${54 + LID[mood] * 14}q8 2 16-1`, 0, 4)}
              </g>
            ),
          )}
          {ink("M106 76c9-6 20-5 29 0-5 9-9 19-15 25-5-6-10-16-14-25M108 79c8 4 17 3 25-1", 0.6, 4.5, BEAK)}
        </motion.g>
      </motion.g>
    </svg>
  );
}
