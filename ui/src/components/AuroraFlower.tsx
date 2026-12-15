// The petal flower from the merged aurora mockup (style "flower").
//
// Markup only: every petal's angle, delay and colour come from its nth-child
// rule in aurora.css, so the component stays a fixed 10 + 9 petal fan and the
// stylesheet owns the geometry. The same rig paints the real background (in
// the main panel) and the small live preview inside the style button.
export function AuroraFlower() {
  return (
    <span class="aurora-flower-scene">
      <span class="aurora-halo" />
      <span class="aurora-flower">
        <span class="aurora-petal-layer aurora-petal-layer-1" aria-hidden="true">
          {Array.from({ length: 10 }, () => (
            <span class="aurora-petal"><span class="aurora-blade" /></span>
          ))}
        </span>
        <span class="aurora-petal-layer aurora-petal-layer-2" aria-hidden="true">
          {Array.from({ length: 9 }, () => (
            <span class="aurora-petal"><span class="aurora-blade" /></span>
          ))}
        </span>
      </span>
      <span class="aurora-core" aria-hidden="true" />
    </span>
  );
}
