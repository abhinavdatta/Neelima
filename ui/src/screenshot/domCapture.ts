// Rendered-DOM capture for non-PDF Study documents (DOCX, ODT, RTF, text,
// Markdown, images, slides and workbooks) and rendered pages where a source
// canvas is not available. The element is cloned with its computed styles
// inlined, inlined images are converted to data URLs, and the clone is drawn
// through an SVG foreignObject into a canvas. The resulting canvas feeds the
// same screenshot editor as PDF page captures.

// Same ceiling as capture.ts — see the rationale there. DOM captures snap to
// this bound so a very tall element cannot allocate a 64 MiB canvas.
const MAX_CAPTURE_DIMENSION = 2048;

async function inlineImages(source: HTMLElement, clone: HTMLElement): Promise<void> {
  const sourceImages = Array.from(source.querySelectorAll("img"));
  const cloneImages = Array.from(clone.querySelectorAll("img"));
  for (let index = 0; index < sourceImages.length && index < cloneImages.length; index += 1) {
    const original = sourceImages[index];
    const target = cloneImages[index];
    const src = original.currentSrc || original.src || target.getAttribute("src") || "";
    target.removeAttribute("srcset");
    if (src.startsWith("data:")) {
      target.setAttribute("src", src);
      continue;
    }
    try {
      const response = await fetch(src);
      const blob = await response.blob();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(reader.error ?? new Error("Could not read the image."));
        reader.readAsDataURL(blob);
      });
      if (dataUrl) target.setAttribute("src", dataUrl);
    } catch {
      // Leave the original src; the snapshot still tries to draw it.
    }
  }
}

function inlineComputedStyles(source: HTMLElement, clone: HTMLElement, width: number, height: number): void {
  const sourceNodes = [source, ...Array.from(source.querySelectorAll("*"))];
  const cloneNodes = [clone, ...Array.from(clone.querySelectorAll("*"))];
  const view = globalThis.getComputedStyle;
  if (typeof view !== "function") return;
  for (let index = 0; index < sourceNodes.length && index < cloneNodes.length; index += 1) {
    const from = sourceNodes[index];
    const to = cloneNodes[index] as HTMLElement;
    const computed = view(from as Element);
    for (const property of Array.from(computed)) {
      const value = computed.getPropertyValue(property);
      if (value) to.style.setProperty(property, value);
    }
    // Animation and sticky positioning are meaningless inside the snapshot.
    to.style.animation = "none";
    to.style.transition = "none";
    if (index === 0) {
      to.style.position = "relative";
      to.style.left = "0";
      to.style.top = "0";
      to.style.width = `${width}px`;
      to.style.height = `${height}px`;
      to.style.maxWidth = "none";
      to.style.maxHeight = "none";
      to.style.overflow = "visible";
      to.style.transform = "none";
      to.style.margin = "0";
      to.style.boxSizing = "border-box";
    }
  }
}

export interface DomCaptureOptions {
  maxDimension?: number;
  /** Background painted before the element (defaults to opaque white). */
  background?: string;
}

/** Render one visible DOM element to a canvas at up to 4096 px per side. */
export async function elementToCanvas(element: HTMLElement, options: DomCaptureOptions = {}): Promise<HTMLCanvasElement> {
  if (!element) throw new Error("The document is not visible, so it cannot be captured.");
  const maxDimension = options.maxDimension ?? MAX_CAPTURE_DIMENSION;
  const rect = element.getBoundingClientRect();
  const width = Math.max(1, Math.ceil(Math.max(element.scrollWidth, rect.width, element.offsetWidth, 1)));
  const height = Math.max(1, Math.ceil(Math.max(element.scrollHeight, rect.height, element.offsetHeight, 1)));
  const scale = Math.min(1, maxDimension / Math.max(width, height));
  const outputWidth = Math.max(1, Math.floor(width * scale));
  const outputHeight = Math.max(1, Math.floor(height * scale));

  const clone = element.cloneNode(true) as HTMLElement;
  await inlineImages(element, clone);
  inlineComputedStyles(element, clone, width, height);
  clone.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");

  const markup = new XMLSerializer().serializeToString(clone);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<foreignObject x="0" y="0" width="${width}" height="${height}">${markup}</foreignObject></svg>`;
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = new Image();
    image.decoding = "sync";
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("The document view could not be drawn for capture."));
      image.src = url;
    });
    const canvas = globalThis.document.createElement("canvas");
    canvas.width = outputWidth;
    canvas.height = outputHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The screenshot canvas is not available in this window.");
    context.fillStyle = options.background || "#ffffff";
    context.fillRect(0, 0, outputWidth, outputHeight);
    context.drawImage(image, 0, 0, outputWidth, outputHeight);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}
