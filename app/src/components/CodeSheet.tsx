import { useState } from 'react';
import { Modal, type KeyboardTypeOptions, StyleSheet, Text, View } from 'react-native';
import Scrim from '@/components/Scrim';
import KeyboardSafe from '@/components/KeyboardSafe';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Button from '@/components/Button';
import Input from '@/components/Input';
import { useLang } from '@/i18n';
import { colors, fonts, radius } from '@/theme/tokens';
import { brand } from '@/theme/layout';

type Props = {
  open: boolean;
  title: string;
  go: string;
  error: string | null;
  onSubmit: (code: string) => void;
  onClose: () => void;
  // a password, an email address
  secure?: boolean;
  keyboardType?: KeyboardTypeOptions;
  // a few lines of words (a report's details, a note to the team) instead of a code
  multiline?: boolean;
  maxLength?: number;
  placeholder?: string;
  // what a screen reader calls the field (R4-11); a placeholder alone is not a name
  label?: string;
};

// Bottom sheet with one field: asks for a code. Same look as PickerSheet.
// Give it a key per request so the field starts empty each time.
export default function CodeSheet({ open, title, go, error, onSubmit, onClose, secure, keyboardType, multiline, maxLength, placeholder, label }: Props) {
  const insets = useSafeAreaInsets();
  const { up } = useLang();
  const [code, setCode] = useState('');
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardSafe style={styles.wrap}>
        <Scrim onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 24 }]}>
          <Text style={styles.head}>{up(title)}</Text>
          {multiline ? (
            <Input value={code} onChangeText={setCode} autoFocus multiline maxLength={maxLength} placeholder={placeholder} accessibilityLabel={label} autoCorrect textAlignVertical="top" style={styles.many} />
          ) : (
            <Input value={code} onChangeText={setCode} autoFocus returnKeyType="done" onSubmitEditing={() => onSubmit(code)} secureTextEntry={secure} keyboardType={keyboardType} maxLength={maxLength} placeholder={placeholder} accessibilityLabel={label} textContentType={secure ? 'newPassword' : keyboardType === 'email-address' ? 'emailAddress' : undefined} />
          )}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.button}>
            <Button label={go} onPress={() => onSubmit(code)} />
          </View>
        </View>
      </KeyboardSafe>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  sheet: { backgroundColor: colors.ink, borderWidth: 1, borderBottomWidth: 0, borderColor: colors.ink3, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, paddingHorizontal: brand.left, paddingTop: 12 },
  head: { fontFamily: fonts.regular, fontSize: 11, letterSpacing: 1.4, color: colors.mute, marginBottom: 6 },
  // the underline field, grown to a few lines
  many: { height: undefined, minHeight: 48, maxHeight: 140, paddingTop: 12, paddingBottom: 10 },
  error: { fontFamily: fonts.regular, fontSize: 12, color: colors.spot, marginTop: 10 },
  button: { marginTop: 20 },
});
