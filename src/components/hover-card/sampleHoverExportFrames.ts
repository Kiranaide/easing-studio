export interface HoverExportValues {
  width: number;
  height: number;
  opacity: number;
  offsetY: number;
  heightFraction: number;
  gap: number;
}

export interface HoverExportFrame extends HoverExportValues {
  at: number;
}

const FRAME_TOLERANCE: HoverExportValues = {
  width: 0.25,
  height: 0.25,
  opacity: 0.001,
  offsetY: 0.25,
  heightFraction: 0.001,
  gap: 0.25,
};

const properties = Object.keys(FRAME_TOLERANCE) as (keyof HoverExportValues)[];
const MAX_REFINEMENTS = 14;

export function sampleHoverExportFrames(
  sample: (at: number) => HoverExportValues,
  requiredTimes: readonly number[],
): HoverExportFrame[] {
  const interior = requiredTimes.filter((time) => time > 0 && time < 1);
  const times = [...new Set([0, ...interior, 1])].sort((a, b) => a - b);
  const frames: HoverExportFrame[] = [];
  const atTime = (at: number): HoverExportFrame => ({ ...sample(at), at });

  function appendInterval(start: HoverExportFrame, end: HoverExportFrame, depth: number) {
    const span = end.at - start.at;
    const middle = atTime(start.at + span * 0.5);
    if (middle.at === start.at || middle.at === end.at) {
      frames.push(end);
      return;
    }
    const samples = [atTime(start.at + span * 0.25), middle, atTime(start.at + span * 0.75)];
    const needsRefinement = samples.some((point) => {
      const fraction = (point.at - start.at) / span;
      return properties.some((property) => {
        const linear = start[property] + (end[property] - start[property]) * fraction;
        return Math.abs(point[property] - linear) > FRAME_TOLERANCE[property];
      });
    });

    if (needsRefinement && depth < MAX_REFINEMENTS) {
      appendInterval(start, middle, depth + 1);
      appendInterval(middle, end, depth + 1);
    } else {
      frames.push(end);
    }
  }

  let start = atTime(0);
  frames.push(start);
  for (const at of times.slice(1)) {
    const end = atTime(at);
    appendInterval(start, end, 0);
    start = end;
  }
  return frames;
}
