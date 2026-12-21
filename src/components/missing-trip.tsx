import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { PageTitle } from '@/components/page-title';
import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth, Spacing } from '@/constants/theme';

/** Shown when a trip link points at a trip this device doesn't have. */
export function MissingTrip() {
  const router = useRouter();
  return (
    <View style={styles.content}>
      <PageTitle title="Trip not found" />
      <ThemedText type="title">This trip isn&apos;t on this device.</ThemedText>
      <ThemedText type="body" themeColor="textSecondary">
        It may have been deleted, or planned on another device. If a friend planned it, ask them to
        share an invite link.
      </ThemedText>
      <Button title="Go to my trips" onPress={() => router.dismissTo('/')} />
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingHorizontal: Spacing.three + 4,
    gap: Spacing.four,
  },
});
