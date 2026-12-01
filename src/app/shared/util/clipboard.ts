// SPDX-License-Identifier: AGPL-3.0-or-later
/** Copies text to the clipboard; false when the browser refuses (insecure context, permissions). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
