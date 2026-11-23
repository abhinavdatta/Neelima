// Clipboard helpers for chat copy controls. Success is reported only after the
// platform clipboard promise resolves; an unavailable or rejected clipboard is
// a failure, never a fake success.

export interface CopyResult {
  ok: boolean;
  error?: string;
}

export async function copyText(value: string): Promise<CopyResult> {
  const clipboard =
    typeof navigator !== "undefined" && navigator.clipboard
      ? navigator.clipboard
      : null;
  if (!clipboard || typeof clipboard.writeText !== "function") {
    return { ok: false, error: "Clipboard access is unavailable." };
  }
  try {
    await clipboard.writeText(String(value ?? ""));
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error || "Clipboard write failed."),
    };
  }
}
