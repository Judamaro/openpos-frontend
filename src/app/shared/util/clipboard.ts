// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Copies text to the clipboard; false when the browser refuses.
 *
 * `navigator.clipboard` only exists in a secure context (HTTPS or localhost). On a plain-HTTP deployment it is
 * undefined, so the text is copied through a hidden textarea and `document.execCommand('copy')`, which still works
 * there inside the click that asked for the copy.
 */
export async function copyText(text: string): Promise<boolean> {
  if (globalThis.isSecureContext && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Permission refused: try the legacy path below.
    }
  }
  return legacyCopy(text);
}

function legacyCopy(text: string): boolean {
  if (typeof document === 'undefined') return false;
  const previous = document.activeElement as HTMLElement | null;
  // Next to the focused element (the copy button), so a modal's focus trap still lets the textarea take focus.
  const host = previous?.parentElement ?? document.body;
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.setAttribute('aria-hidden', 'true');
  area.style.position = 'fixed';
  area.style.top = '0';
  area.style.left = '0';
  area.style.opacity = '0';
  area.style.pointerEvents = 'none';
  host.appendChild(area);
  try {
    area.focus();
    area.select();
    area.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
    previous?.focus?.();
  }
}
