import { liquidGlassScheme } from "../liquidGlass";

const LiquidGlass = "liquid-glass" as any;

/** Decorative refraction material; the actual controls remain normal DOM. */
export function LiquidGlassLayer({ theme }: { theme: unknown }) {
  const scheme = liquidGlassScheme(theme);
  const tint = scheme === "light" ? "rgb(255 255 255 / .05)" : "rgb(18 26 39 / .07)";
  return <LiquidGlass class="liquid-glass-layer" engine="html" variant="clear" shape="rect" radius="18" scheme={scheme} tint={tint} lensing="auto" aria-hidden="true" tabindex="-1" />;
}
