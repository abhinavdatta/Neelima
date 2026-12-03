let definition: Promise<unknown> | null = null;

/** Load the small HTML refraction engine only when Liquid Glass is selected. */
export function loadLiquidGlassElement(): Promise<unknown> {
  if (typeof customElements === "undefined") return Promise.resolve();
  if (customElements.get("liquid-glass")) return Promise.resolve();
  if (!definition) {
    definition = import("@shayxo.dev/liquidglass/element").then(({ define }) => define());
  }
  return definition;
}

export function liquidGlassScheme(theme: unknown): "light" | "dark" {
  if (theme === "light") return "light";
  if (theme === "system" && typeof window !== "undefined") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "dark";
}
