import { f, keyframes, linearEasing, segments, type Curve, type GenOptions } from "./easing";
import type { FxProp } from "./FxDemos";

const MOTION_PATH_D = "M 28 122 C 108 14, 232 170, 312 58";
const STAR_PATH_D =
  "M 110 32 L 123 79 L 165 55 L 141 97 L 188 110 L 141 123 L 165 165 L 123 141 L 110 188 L 97 141 L 55 165 L 79 123 L 32 110 L 79 97 L 55 55 L 97 79 Z";
const CIRCLE_PATH_D =
  "M 110 42 C 148 42 178 72 178 110 C 178 148 148 178 110 178 C 72 178 42 148 42 110 C 42 72 72 42 110 42 Z";

function motionEaseBlock(c: Curve, sec: string): { transitionLines: string[]; count: number } {
  const segs = segments(c);
  if (c.length === 2) {
    const [, b, cc] = segs[0];
    return {
      count: 1,
      transitionLines: [
        `duration: ${sec},`,
        `ease: [${f(b.x)}, ${f(b.y)}, ${f(cc.x)}, ${f(cc.y)}],`,
      ],
    };
  }
  const ks = keyframes(c);
  const times = ks.map((k) => f(k.x));
  const eases = segs.map(([a, b, cc, d]) => {
    const dx = d.x - a.x;
    const dy = d.y - a.y;
    if (Math.abs(dy) < 1e-3) return '"linear"';
    return `[${[(b.x - a.x) / dx, (b.y - a.y) / dy, (cc.x - a.x) / dx, (cc.y - a.y) / dy].map(f).join(", ")}]`;
  });
  return {
    count: segs.length,
    transitionLines: [
      `duration: ${sec},`,
      `times: [${times.join(", ")}],`,
      `ease: [${eases.join(", ")}],`,
    ],
  };
}

export function generateFxMotion(
  prop: FxProp,
  c: Curve,
  o: GenOptions,
): { code: string; count: number } {
  const sec = f(o.duration / 1000);
  const { transitionLines, count } = motionEaseBlock(c, sec);
  const tIndented = transitionLines.map((l) => `          ${l}`).join("\n");

  switch (prop) {
    case "splitText":
      return {
        count,
        code: [
          'import { motion } from "motion/react";',
          "",
          'const CHARS = "EASING STUDIO".split("");',
          "",
          "export function SplitTextDemo() {",
          "  return (",
          '    <div className="flex overflow-hidden">',
          "      {CHARS.map((ch, i) => (",
          "        <motion.span",
          "          key={i}",
          '          initial={{ y: "115%", opacity: 0 }}',
          '          animate={{ y: "0%", opacity: 1 }}',
          "          transition={{",
          "            delay: i * 0.03,",
          tIndented,
          "          }}",
          "        >",
          '          {ch === " " ? "\\u00A0" : ch}',
          "        </motion.span>",
          "      ))}",
          "    </div>",
          "  );",
          "}",
        ].join("\n"),
      };

    case "scrambleText":
      return {
        count,
        code: [
          'import { animate, useMotionValue } from "motion/react";',
          'import { useEffect, useState } from "react";',
          "",
          'const TARGET = "EASING STUDIO";',
          'const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#@%&*";',
          "",
          "export function ScrambleTextDemo() {",
          "  const progress = useMotionValue(0);",
          '  const [text, setText] = useState("");',
          "",
          "  useEffect(() => {",
          "    const controls = animate(progress, 1, {",
          ...transitionLines.map((l) => `      ${l}`),
          "      onUpdate: (v) => {",
          "        const locked = Math.round(v * TARGET.length);",
          "        setText(",
          '          TARGET.split("").map((ch, i) =>',
          '            ch === " " || i < locked ? ch : CHARS[Math.floor(Math.random() * CHARS.length)]',
          '          ).join("")',
          "        );",
          "      },",
          "    });",
          "    return () => controls.stop();",
          "  }, [progress]);",
          "",
          "  return <span>{text}</span>;",
          "}",
        ].join("\n"),
      };

    case "morphSvg":
      return {
        count,
        code: [
          'import { motion } from "motion/react";',
          "",
          `const STAR = "${STAR_PATH_D}";`,
          `const CIRCLE = "${CIRCLE_PATH_D}";`,
          "",
          "export function MorphSvgDemo() {",
          "  return (",
          '    <svg width="220" height="220" viewBox="0 0 220 220">',
          "      <motion.path",
          "        initial={{ d: STAR }}",
          "        animate={{ d: CIRCLE }}",
          "        transition={{",
          tIndented,
          "        }}",
          "      />",
          "    </svg>",
          "  );",
          "}",
        ].join("\n"),
      };

    case "drawSvg":
      return {
        count,
        code: [
          'import { motion } from "motion/react";',
          "",
          "export function DrawSvgDemo() {",
          "  return (",
          '    <svg width="340" height="160" viewBox="0 0 340 160">',
          "      <motion.path",
          '        d="M 28 112 C 62 24, 114 24, 140 88 C 166 152, 214 152, 246 72 C 266 22, 294 34, 312 88"',
          '        fill="none"',
          '        stroke="currentColor"',
          "        strokeWidth={4}",
          "        initial={{ pathLength: 0 }}",
          "        animate={{ pathLength: 1 }}",
          "        transition={{",
          tIndented,
          "        }}",
          "      />",
          "    </svg>",
          "  );",
          "}",
        ].join("\n"),
      };

    case "motionPath":
      return {
        count,
        code: [
          'import { motion } from "motion/react";',
          "",
          "export function MotionPathDemo() {",
          "  return (",
          "    <motion.div",
          "      style={{",
          `        offsetPath: 'path("${MOTION_PATH_D}")',`,
          '        offsetRotate: "auto",',
          "      }}",
          '      initial={{ offsetDistance: "0%" }}',
          '      animate={{ offsetDistance: "100%" }}',
          "      transition={{",
          tIndented,
          "      }}",
          "    />",
          "  );",
          "}",
        ].join("\n"),
      };
  }
}

export function generateFxGsap(
  prop: FxProp,
  c: Curve,
  o: GenOptions,
  slug: string,
): { code: string; count: number } {
  const segs = segments(c);
  const svgPath =
    `M${f(c[0].x)},${f(c[0].y)} ` +
    segs
      .map(([, b, cc, e]) => `C${f(b.x)},${f(b.y)} ${f(cc.x)},${f(cc.y)} ${f(e.x)},${f(e.y)}`)
      .join(" ");
  const sec = f(o.duration / 1000);

  const pluginMap: Record<FxProp, { pkg: string; sym: string; call: string[] }> = {
    splitText: {
      pkg: "gsap/SplitText",
      sym: "SplitText",
      call: [
        `const split = SplitText.create(".${slug}", { type: "chars" });`,
        "gsap.from(split.chars, {",
        '  yPercent: 115,',
        "  opacity: 0,",
        "  stagger: 0.03,",
        `  duration: ${sec},`,
        `  ease: "${slug}",`,
        "});",
      ],
    },
    scrambleText: {
      pkg: "gsap/ScrambleTextPlugin",
      sym: "ScrambleTextPlugin",
      call: [
        `gsap.to(".${slug}", {`,
        '  scrambleText: { text: "EASING STUDIO", chars: "upperCase" },',
        `  duration: ${sec},`,
        `  ease: "${slug}",`,
        "});",
      ],
    },
    morphSvg: {
      pkg: "gsap/MorphSVGPlugin",
      sym: "MorphSVGPlugin",
      call: [
        `gsap.to("#source-shape", {`,
        '  morphSVG: "#target-shape",',
        `  duration: ${sec},`,
        `  ease: "${slug}",`,
        "});",
      ],
    },
    drawSvg: {
      pkg: "gsap/DrawSVGPlugin",
      sym: "DrawSVGPlugin",
      call: [
        `gsap.fromTo(".${slug} path",`,
        '  { drawSVG: "0% 0%" },',
        "  {",
        '    drawSVG: "0% 100%",',
        `    duration: ${sec},`,
        `    ease: "${slug}",`,
        "  }",
        ");",
      ],
    },
    motionPath: {
      pkg: "gsap/MotionPathPlugin",
      sym: "MotionPathPlugin",
      call: [
        `gsap.to(".${slug}", {`,
        '  motionPath: { path: "#motion-track", align: "#motion-track", autoRotate: true },',
        `  duration: ${sec},`,
        `  ease: "${slug}",`,
        "});",
      ],
    },
  };

  const spec = pluginMap[prop];
  const code = [
    'import gsap from "gsap";',
    'import { CustomEase } from "gsap/CustomEase";',
    `import { ${spec.sym} } from "${spec.pkg}";`,
    "",
    `gsap.registerPlugin(CustomEase, ${spec.sym});`,
    `CustomEase.create("${slug}", "${svgPath}");`,
    "",
    ...spec.call,
  ].join("\n");

  return { code, count: segs.length };
}

export function generateFxAnimeJs(
  prop: FxProp,
  c: Curve,
  o: GenOptions,
  slug: string,
): { code: string; count: number } {
  const isCubic = c.length === 2;
  let easeImport = "";
  let easeExpr: string;
  let count: number;

  if (isCubic) {
    const [, b, cc] = segments(c)[0];
    easeImport = ", cubicBezier";
    easeExpr = `cubicBezier(${f(b.x)}, ${f(b.y)}, ${f(cc.x)}, ${f(cc.y)})`;
    count = 2;
  } else {
    const { css: L, stops } = linearEasing(c, o.tolerance);
    easeExpr = `"${L}"`;
    count = stops;
  }

  switch (prop) {
    case "splitText":
      return {
        count,
        code: [
          `import { animate, splitText, stagger${easeImport} } from "animejs";`,
          "",
          `const { chars } = splitText(".${slug}", { chars: true });`,
          "animate(chars, {",
          '  y: ["115%", "0%"],',
          "  opacity: [0, 1],",
          "  delay: stagger(30),",
          `  duration: ${o.duration},`,
          `  ease: ${easeExpr},`,
          "});",
        ].join("\n"),
      };

    case "scrambleText":
      return {
        count,
        code: [
          `import { animate${easeImport} } from "animejs";`,
          "",
          'const target = "EASING STUDIO";',
          'const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#@%&*";',
          `const el = document.querySelector(".${slug}");`,
          "const state = { p: 0 };",
          "",
          "animate(state, {",
          "  p: 1,",
          `  duration: ${o.duration},`,
          `  ease: ${easeExpr},`,
          "  onUpdate: () => {",
          "    const locked = Math.round(state.p * target.length);",
          '    if (el) el.textContent = target.split("").map((ch, i) =>',
          '      ch === " " || i < locked ? ch : chars[Math.floor(Math.random() * chars.length)]',
          '    ).join("");',
          "  },",
          "});",
        ].join("\n"),
      };

    case "morphSvg":
      return {
        count,
        code: [
          `import { animate, svg${easeImport} } from "animejs";`,
          "",
          'animate("#source-shape", {',
          '  d: svg.morphTo("#target-shape"),',
          `  duration: ${o.duration},`,
          `  ease: ${easeExpr},`,
          "});",
        ].join("\n"),
      };

    case "drawSvg":
      return {
        count,
        code: [
          `import { animate, svg${easeImport} } from "animejs";`,
          "",
          `animate(svg.createDrawable(".${slug} path"), {`,
          '  draw: ["0 0", "0 1"],',
          `  duration: ${o.duration},`,
          `  ease: ${easeExpr},`,
          "});",
        ].join("\n"),
      };

    case "motionPath":
      return {
        count,
        code: [
          `import { animate, svg${easeImport} } from "animejs";`,
          "",
          `animate(".${slug}", {`,
          '  ...svg.createMotionPath("#motion-track"),',
          `  duration: ${o.duration},`,
          `  ease: ${easeExpr},`,
          "});",
        ].join("\n"),
      };
  }
}
