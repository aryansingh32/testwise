import { useReducedMotion } from '../components/Motion';
import { useSyncExternalStore } from 'react';
import { Alert as NativeAlert, Modal, Platform, Pressable, StyleSheet, View, type AlertButton, type AlertOptions } from 'react-native';
import { AppText } from '../components/ui';

interface Dialog { title: string; message?: string; buttons: AlertButton[]; options?: AlertOptions }
let queue: Dialog[] = [];
const empty: Dialog[] = [];
const listeners = new Set<() => void>();
function emit() { for (const listener of listeners) listener(); }
function subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }

/** Native alerts are not implemented by React Native Web. Keep confirmations functional on every platform. */
export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) {
    if (Platform.OS !== 'web') return NativeAlert.alert(title, message, buttons, options);
    queue = [...queue, { title, message, buttons: buttons?.length ? buttons : [{ text: 'OK' }], options }];
    emit();
  },
};

function finishDialog(dialog: Dialog, button?: AlertButton) {
  if (queue[0] !== dialog) return;
  queue = queue.slice(1);
  emit();
  if (button) button.onPress?.();
  else dialog.options?.onDismiss?.();
}

export function AlertHost() {
  const reduced = useReducedMotion();
  const dialogs = useSyncExternalStore(subscribe, () => queue, () => empty);
  const dialog = dialogs[0];
  if (Platform.OS !== 'web' || !dialog) return null;
  return (
    <Modal visible transparent animationType={reduced ? 'none' : 'fade'} onRequestClose={() => { if (dialog.options?.cancelable) finishDialog(dialog); }}>
      <View style={styles.backdrop}>
        <View accessibilityViewIsModal accessibilityRole="alert" style={styles.card}>
          <AppText weight="extrabold" size={20}>{dialog.title}</AppText>
          {!!dialog.message && <AppText style={{ marginTop: 12 }}>{dialog.message}</AppText>}
          <View style={styles.buttons}>
            {dialog.buttons.map((button, index) => (
              <Pressable key={index} accessibilityRole="button" onPress={() => finishDialog(dialog, button)} style={styles.button}>
                <AppText weight="bold" color={button.style === 'destructive' ? '#B91C1C' : '#92400E'}>{button.text ?? 'OK'}</AppText>
              </Pressable>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 440, padding: 24, borderRadius: 20, backgroundColor: '#FFFFFF' },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, marginTop: 20 },
  button: { minHeight: 48, paddingHorizontal: 16, justifyContent: 'center', borderRadius: 12, backgroundColor: '#FFF7ED' },
});
