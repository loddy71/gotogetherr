import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Sheet } from '@/components/sheet';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';

type ConfirmSheetProps = {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
};

/** Asks before something that can't be undone. Dismissing it is always a no. */
export function ConfirmSheet({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: ConfirmSheetProps) {
  return (
    <Sheet
      visible={visible}
      onClose={onCancel}
      heightRatio={0.5}
      header={
        <ThemedText type="heading" numberOfLines={1}>
          {title}
        </ThemedText>
      }>
      <View style={styles.body}>
        <ThemedText type="default" themeColor="textSecondary">
          {message}
        </ThemedText>
        <View style={styles.actions}>
          <Button title={confirmLabel} variant="destructive" onPress={onConfirm} />
          <Button title={cancelLabel} variant="secondary" onPress={onCancel} />
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: Spacing.four, gap: Spacing.four },
  actions: { gap: Spacing.two },
});
