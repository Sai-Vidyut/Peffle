// Adapted from Motion Primitives (MIT), see LICENCE-motion-primitives.md.
import { motion, useSpring, useTransform } from "motion/react";
import { useEffect } from "react";

export function AnimatedNumber({ value }: { value: number }) {
  const spring = useSpring(value, { stiffness: 160, damping: 28 });
  const display = useTransform(spring, (current) => Math.round(current).toLocaleString("en-IN"));

  useEffect(() => {
    spring.set(value);
  }, [spring, value]);

  return <motion.span>{display}</motion.span>;
}
