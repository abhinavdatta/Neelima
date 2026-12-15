// Small damped-spring sampler for the animation lab and any future JS-driven
// indicator that needs a spring rather than a fixed cubic bezier.
//
// It is intentionally not a physics engine: one degree of freedom, fixed time
// step, sampled into keyframes. The CSS moving indicators keep using the shared
// easing curve, which is cheaper for layout-driven geometry.

export interface SpringSampleOptions {
  stiffness?: number;
  damping?: number;
  mass?: number;
  from?: number;
  to?: number;
  duration?: number;
  samples?: number;
}

export interface SpringFrame {
  offset: number;
  value: number;
}

export function springFrames(options: SpringSampleOptions = {}): SpringFrame[] {
  const stiffness = Math.max(1, options.stiffness ?? 280);
  const damping = Math.max(0, options.damping ?? 28);
  const mass = Math.max(0.1, options.mass ?? 1);
  const from = options.from ?? 0;
  const to = options.to ?? 1;
  const duration = Math.max(60, Math.min(2000, options.duration ?? 320));
  const samples = Math.max(6, Math.min(120, options.samples ?? 32));

  const omega = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  const frames: SpringFrame[] = [];

  for (let index = 0; index <= samples; index += 1) {
    const t = (index / samples) * (duration / 1000);
    // x(t) = 1 - e^(-zeta*omega*t) * (cos(wd t) + ...); the critically damped
    // branch avoids a divide-by-zero when zeta is exactly 1.
    let progress: number;
    if (zeta < 1) {
      const wd = omega * Math.sqrt(1 - zeta * zeta);
      progress = 1 - Math.exp(-zeta * omega * t) * (Math.cos(wd * t) + (zeta * omega / wd) * Math.sin(wd * t));
    } else if (zeta > 1) {
      const root = Math.sqrt(zeta * zeta - 1);
      const r1 = -omega * (zeta - root);
      const r2 = -omega * (zeta + root);
      progress = 1 - (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r2 - r1);
    } else {
      progress = 1 - Math.exp(-omega * t) * (1 + omega * t);
    }
    frames.push({
      offset: index / samples,
      value: from + (to - from) * progress,
    });
  }
  return frames;
}

/** Convert samples into WAAPI keyframes moving an element on the X axis. */
export function springKeyframes(options: SpringSampleOptions): Keyframe[] {
  return springFrames(options).map((frame) => ({
    offset: frame.offset,
    transform: `translate3d(${frame.value}px, 0, 0)`,
  }));
}
