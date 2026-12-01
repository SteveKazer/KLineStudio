/**
 * In-app text / confirm prompts.
 *
 * `window.prompt` does not exist in Electron and returns null in Tauri's
 * WebView, so 新建分组 and 通道数 silently did nothing in the desktop build.
 * These helpers render the same `<dialog id="ask-dialog">` the rest of the
 * settings UI uses, so every platform behaves identically.
 */

export type AskOptions = {
  title: string;
  note?: string;
  /** Prefilled value for the text prompt. */
  value?: string;
  /** Label overrides (already localised by the caller). */
  ok?: string;
  cancel?: string;
  /** Client coordinates to open next to, instead of centring in the viewport. */
  at?: { x: number; y: number };
};

type Resolver = (value: string | null) => void;

let resolver: Resolver | null = null;
let wired = false;

const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

function settle(value: string | null): void {
  const done = resolver;
  resolver = null;
  const dialog = byId<HTMLDialogElement>("ask-dialog");
  if (dialog.open) dialog.close();
  done?.(value);
}

function wire(): void {
  if (wired) return;
  wired = true;
  byId<HTMLButtonElement>("ask-ok").onclick = () => settle(byId<HTMLInputElement>("ask-input").value);
  byId<HTMLButtonElement>("ask-cancel").onclick = () => settle(null);
  const dialog = byId<HTMLDialogElement>("ask-dialog");
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    settle(null);
  });
  byId<HTMLInputElement>("ask-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      settle(byId<HTMLInputElement>("ask-input").value);
    }
  });
}

function open(opts: AskOptions, withInput: boolean): Promise<string | null> {
  wire();
  const dialog = byId<HTMLDialogElement>("ask-dialog");
  const input = byId<HTMLInputElement>("ask-input");
  byId("ask-title").textContent = opts.title;
  const note = byId("ask-note");
  note.textContent = opts.note ?? "";
  note.hidden = !opts.note;
  input.hidden = !withInput;
  input.value = withInput ? opts.value ?? "" : "";
  byId("ask-ok").textContent = opts.ok ?? "";
  byId("ask-cancel").textContent = opts.cancel ?? "";
  if (dialog.open) dialog.close();
  dialog.showModal();
  // A prompt about a button belongs next to that button, not in the middle of
  // the screen where the pointer has to travel to reach it.
  if (opts.at) {
    const rect = dialog.getBoundingClientRect();
    const left = Math.max(8, Math.min(opts.at.x + 6, window.innerWidth - rect.width - 8));
    const top = Math.max(8, Math.min(opts.at.y + 10, window.innerHeight - rect.height - 8));
    dialog.style.position = "fixed";
    dialog.style.margin = "0";
    dialog.style.left = `${left}px`;
    dialog.style.top = `${top}px`;
  } else {
    dialog.style.position = "";
    dialog.style.margin = "";
    dialog.style.left = "";
    dialog.style.top = "";
  }
  if (withInput) {
    requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
  } else {
    requestAnimationFrame(() => byId<HTMLButtonElement>("ask-ok").focus());
  }
  return new Promise<string | null>((resolve) => {
    resolver = resolve;
  });
}

/** Ask for a single line of text. Resolves `null` when cancelled. */
export async function askText(opts: AskOptions): Promise<string | null> {
  const value = await open(opts, true);
  return value == null ? null : value.trim();
}

/** Ask for a yes/no confirmation. */
export async function askConfirm(opts: AskOptions): Promise<boolean> {
  return (await open(opts, false)) !== null;
}
