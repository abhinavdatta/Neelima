// Chat-event and timer sounds. Built-in tones are synthesized with the Web Audio API, so
// the app ships no audio files. A user can drop .wav/.mp3/.ogg/.m4a/.flac/.aac/
// .opus files into the sound-effects folder in app data and pick one per event
// in Settings → Sound effects.
//
// Playback never uses a URL: Rust returns the file as base64, the bytes are
// decoded in memory and played through the same gain node as the built-in
// tones. That keeps the CSP unchanged and gives one volume control.
import { getState } from "./store";
import { cmd } from "./tauri";
import type { SoundEffectsSettings, SoundEventId } from "./types";

export interface SoundEventDefinition {
  id: SoundEventId;
  label: string;
  description: string;
}

/** The chat events that can play a sound, in Settings order. `timer_alarm`
 *  fires when a Study countdown expires; it must stay listed here and in the
 *  Rust validator's SOUND_EVENT_IDS, otherwise every settings save is
 *  rejected (BUG-0039). */
export const SOUND_EVENTS: SoundEventDefinition[] = [
  { id: "task_complete", label: "Task completed", description: "The assistant finished the task." },
  { id: "task_failed", label: "Task failed", description: "The task ended with an error." },
  { id: "task_stopped", label: "Task stopped", description: "You stopped the task or it was interrupted." },
  { id: "approval_required", label: "Permission required", description: "A tool action is waiting for your decision." },
  { id: "timer_alarm", label: "Timer alarm", description: "A Study countdown or stopwatch timer finished." },
];

export const SOUND_TONES = [
  { id: "chime", label: "Chime" },
  { id: "double", label: "Double note" },
  { id: "single", label: "Single note" },
  { id: "low", label: "Low tone" },
  { id: "alarm", label: "Alarm ring" },
] as const;

export const DEFAULT_SOUND_EFFECTS: SoundEffectsSettings = {
  enabled: true,
  volume: 70,
  // Factory defaults are the bundled WAVs that startup seeds into the
  // sound-effects folder. Settings saved by an older build keep their own
  // stored choices; the built-in synthesized tones remain available here.
  events: {
    task_complete: "Bright chime.wav",
    task_failed: "Gentle alert.wav",
    task_stopped: "Soft note.wav",
    approval_required: "Doorbell.wav",
    timer_alarm: "Wake up alarm.wav",
  },
};

/** Fill missing fields from the defaults. Older settings files (and test
 *  fixtures) have no `sound_effects` object at all. */
export function normalizeSoundEffects(value?: Partial<SoundEffectsSettings> | null): SoundEffectsSettings {
  const volume = Number(value?.volume);
  return {
    enabled: value?.enabled !== false,
    volume: Number.isFinite(volume) ? Math.min(100, Math.max(0, Math.round(volume))) : DEFAULT_SOUND_EFFECTS.volume,
    events: { ...DEFAULT_SOUND_EFFECTS.events, ...(value?.events ?? {}) },
  };
}

/** A readable name for a stored choice, used in Settings. */
export function soundChoiceLabel(choice: string): string {
  if (choice === "off") return "Off";
  if (choice.startsWith("builtin:")) {
    const tone = choice.slice("builtin:".length);
    return SOUND_TONES.find((item) => item.id === tone)?.label ?? tone;
  }
  return choice;
}

/** The event for a new agent state, or null when the state is not a sound trigger. */
export function soundForAgentState(state: string): SoundEventId | null {
  if (state === "done") return "task_complete";
  if (state === "error") return "task_failed";
  if (state === "cancelled") return "task_stopped";
  return null;
}

let context: AudioContext | null = null;
let unlockAttached = false;
const decoded = new Map<string, AudioBuffer>();
const lastPlayed = new Map<string, number>();

function audioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!context) {
    try { context = new Ctor(); } catch { return null; }
  }
  if (context.state === "suspended") void context.resume().catch(() => {});
  return context;
}

/** WebView2 may keep the audio context suspended until the user interacts.
 *  Resume it on the first pointer or key press, once. */
export function initSoundEffects(): void {
  if (unlockAttached || typeof window === "undefined") return;
  unlockAttached = true;
  const unlock = () => {
    if (context && context.state === "suspended") void context.resume().catch(() => {});
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const TONE_NOTES: Record<string, Array<{ hz: number; at: number; dur: number }>> = {
  chime: [
    { hz: 659.25, at: 0, dur: 0.5 },
    { hz: 830.61, at: 0.08, dur: 0.5 },
    { hz: 987.77, at: 0.16, dur: 0.6 },
  ],
  double: [
    { hz: 880, at: 0, dur: 0.28 },
    { hz: 1046.5, at: 0.2, dur: 0.4 },
  ],
  single: [{ hz: 523.25, at: 0, dur: 0.38 }],
  low: [
    { hz: 392, at: 0, dur: 0.32 },
    { hz: 311.13, at: 0.16, dur: 0.5 },
  ],
  alarm: [
    { hz: 880, at: 0, dur: 0.16 },
    { hz: 880, at: 0.22, dur: 0.16 },
    { hz: 880, at: 0.44, dur: 0.16 },
    { hz: 660, at: 0.72, dur: 0.16 },
    { hz: 660, at: 0.94, dur: 0.16 },
    { hz: 660, at: 1.16, dur: 0.16 },
    { hz: 880, at: 1.44, dur: 0.34 },
  ],
};

function playTone(tone: string, volume: number): void {
  const ctx = audioContext();
  if (!ctx) return;
  const notes = TONE_NOTES[tone] ?? TONE_NOTES.chime;
  const master = ctx.createGain();
  master.gain.value = Math.min(1, Math.max(0, volume / 100)) * 0.22;
  master.connect(ctx.destination);
  const started = ctx.currentTime + 0.01;
  for (const note of notes) {
    const oscillator = ctx.createOscillator();
    const envelope = ctx.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = note.hz;
    const from = started + note.at;
    const peak = Math.max(0.0001, master.gain.value);
    // Short attack, smooth decay: a chime, not a beep.
    envelope.gain.setValueAtTime(0.0001, from);
    envelope.gain.exponentialRampToValueAtTime(peak, from + 0.02);
    envelope.gain.exponentialRampToValueAtTime(0.0001, from + note.dur);
    oscillator.connect(envelope);
    envelope.connect(master);
    oscillator.start(from);
    oscillator.stop(from + note.dur + 0.05);
  }
}

async function playFile(file: string, volume: number): Promise<void> {
  const ctx = audioContext();
  if (!ctx) return;
  let buffer = decoded.get(file);
  if (!buffer) {
    const data = await cmd.soundEffectData(file);
    const bytes = base64ToBytes(data);
    buffer = await ctx.decodeAudioData(bytes.buffer as ArrayBuffer);
    // Bounded cache: the folder holds a handful of short sounds.
    if (decoded.size > 24) decoded.clear();
    decoded.set(file, buffer);
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const gain = ctx.createGain();
  gain.gain.value = Math.min(1, Math.max(0, volume / 100));
  source.connect(gain);
  gain.connect(ctx.destination);
  source.start(0);
}

/** Play one stored choice. Never throws into the caller: a missing file or a
 *  blocked audio context must not break the chat event that triggered it. */
export async function playSoundChoice(choice: string, volume: number): Promise<void> {
  try {
    if (!choice || choice === "off") return;
    if (choice.startsWith("builtin:")) {
      playTone(choice.slice("builtin:".length), volume);
      return;
    }
    await playFile(choice, volume);
  } catch {
    // Sound is feedback only. A failed decode or read stays silent.
  }
}

/**
 * Play the configured sound for one event.
 * `choice`/`volume` override the saved settings (the Settings preview uses
 * this to hear an unsaved selection).
 */
export async function playSoundEvent(
  event: SoundEventId,
  choice?: string,
  volume?: number,
): Promise<void> {
  const saved = normalizeSoundEffects(getState().settings?.sound_effects);
  if (choice === undefined && !saved.enabled) return;
  const resolved = choice ?? saved.events[event] ?? DEFAULT_SOUND_EFFECTS.events[event] ?? "off";
  const level = volume ?? saved.volume;
  if (resolved === "off") return;
  const now = Date.now();
  const key = `${event}:${resolved}`;
  // A duplicated event (a transition, a retry, a re-render) must not double-play.
  if (choice === undefined && now - (lastPlayed.get(key) ?? 0) < 400) return;
  lastPlayed.set(key, now);
  await playSoundChoice(resolved, level);
}

/** Play the sound for a real agent-state transition. */
export function playTaskStateSound(previous: string, next: string): void {
  if (previous === next) return;
  const event = soundForAgentState(next);
  if (event) void playSoundEvent(event);
}

/** The Settings folder scan replaces files on disk, so its cache goes too. */
export function clearSoundCache(): void {
  decoded.clear();
}
