import * as Clipboard from 'expo-clipboard';
import { Platform } from 'react-native';

/** Copy text reliably on native and web (including plain HTTP LAN/Tailscale origins where navigator.clipboard may be gated). */
export async function copyTextSafely(value: string): Promise<boolean> {
  try {
    await Clipboard.setStringAsync(value);
    return true;
  } catch {
    // Fallback below for HTTP web contexts without Clipboard API permissions.
  }
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    try {
      if (navigator.clipboard?.writeText && window.isSecureContext) {
        await navigator.clipboard.writeText(value);
        return true;
      }
    } catch {
      // Fall through to execCommand copy.
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.setAttribute('readonly', 'true');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.top = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
  return false;
}
