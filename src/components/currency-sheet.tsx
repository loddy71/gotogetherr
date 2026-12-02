import { useMemo, useState } from 'react';
import { SectionList, StyleSheet, TextInput, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { PressableScale } from '@/components/pressable-scale';
import { Sheet } from '@/components/sheet';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  type Currency,
  CURRENCIES,
  currencyForCountry,
  deviceCurrency,
  fxDateLabel,
  getCurrency,
} from '@/lib/currency';
import { getCity } from '@/lib/data/cities';
import { useMoney } from '@/lib/money';
import type { Traveler } from '@/lib/types';

/**
 * Small outlined button that shows the current display currency ("EUR")
 * and opens the currency sheet. Lives next to Refine on the results screen.
 */
export function CurrencyButton({ travelers }: { travelers?: Traveler[] }) {
  const { code, currency } = useMoney();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        title={code}
        variant="secondary"
        size="small"
        accessibilityLabel={`Prices in ${currency.name}. Change currency`}
        testID="currency-button"
        onPress={() => setOpen(true)}
      />
      <CurrencySheet visible={open} onClose={() => setOpen(false)} travelers={travelers} />
    </>
  );
}

/**
 * Pick the currency prices are shown in. The group's own currencies come
 * first, so switching to a friend's money to compare is one tap.
 */
export function CurrencySheet({
  visible,
  onClose,
  travelers = [],
}: {
  visible: boolean;
  onClose: () => void;
  travelers?: Traveler[];
}) {
  const theme = useTheme();
  const { code: selected, setCurrency } = useMoney();
  const [search, setSearch] = useState('');

  const sections = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matches = (c: Currency) =>
      !q ||
      c.code.toLowerCase().includes(q) ||
      c.name.toLowerCase().includes(q) ||
      (c.label ?? '').toLowerCase().includes(q) ||
      (c.countries ?? []).some((n) => n.toLowerCase().includes(q));

    // Yours, then each friend's home currency, in trip order.
    const suggestedCodes = [
      deviceCurrency(),
      ...travelers.map((t) => currencyForCountry(getCity(t.originCode).country)?.code),
    ].filter((c): c is string => !!c);
    const suggested = [...new Set(suggestedCodes)].map(getCurrency).filter(matches);
    const rest = CURRENCIES.filter((c) => !suggested.includes(c) && matches(c));
    return [
      { title: travelers.length ? 'You and the group' : 'Suggested', data: suggested },
      { title: 'All currencies', data: rest },
    ].filter((s) => s.data.length > 0);
  }, [search, travelers]);

  const pick = (c: Currency) => {
    setCurrency(c.code);
    setSearch('');
    onClose();
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      heightRatio={0.78}
      header={
        <View style={{ gap: Spacing.three }}>
          <View style={styles.titleRow}>
            <ThemedText type="heading" style={{ flex: 1 }}>
              Show prices in
            </ThemedText>
            <Button title="Done" variant="ghost" size="small" onPress={onClose} />
          </View>
          <View style={[styles.search, { backgroundColor: theme.backgroundSelected }]}>
            <Icon name="search" size={18} color={theme.textSecondary} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search currencies or countries…"
              placeholderTextColor={theme.textSecondary}
              style={[styles.searchInput, { color: theme.text }]}
            />
          </View>
        </View>
      }>
      <SectionList
        sections={sections}
        keyExtractor={(c) => c.code}
        keyboardShouldPersistTaps="handled"
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingHorizontal: Spacing.three, paddingBottom: Spacing.five }}
        renderSectionHeader={({ section }) => (
          <ThemedText type="label" themeColor="textSecondary" style={styles.sectionHeader}>
            {section.title}
          </ThemedText>
        )}
        ListEmptyComponent={
          <ThemedText type="default" themeColor="textSecondary" style={{ padding: Spacing.three }}>
            No currency matches “{search}”.
          </ThemedText>
        }
        ListFooterComponent={
          <ThemedText type="caption" themeColor="textSecondary" style={styles.footnote}>
            Estimates are worked out in US dollars and converted at European Central Bank
            reference rates from {fxDateLabel()}, rounded so they don’t look more exact than
            they are.
          </ThemedText>
        }
        renderItem={({ item }) => {
          const isSelected = item.code === selected;
          return (
            <PressableScale
              testID={`currency-option-${item.code}`}
              feedback="selection"
              scaleTo={0.98}
              accessibilityRole="button"
              accessibilityLabel={`${item.code}, ${item.label ?? item.name}`}
              accessibilityState={{ selected: isSelected }}
              onPress={() => pick(item)}
              style={[styles.row, isSelected && { backgroundColor: theme.backgroundSelected }]}>
              {/* Code-led, like a departure board. */}
              <ThemedText type="numeral" style={styles.code}>
                {item.code}
              </ThemedText>
              <ThemedText type="default" style={{ flex: 1 }} numberOfLines={1}>
                {item.label ?? capitalize(item.name)}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary" style={styles.sample}>
                {item.symbol}
              </ThemedText>
            </PressableScale>
          );
        }}
      />
    </Sheet>
  );
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.md,
    minHeight: 46,
  },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: Spacing.two },
  sectionHeader: {
    paddingHorizontal: Spacing.two,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.two + 2,
    minHeight: 48,
    paddingVertical: 11,
    borderRadius: Radius.sm + 2,
  },
  code: { width: 48 },
  sample: { fontVariant: ['tabular-nums'] },
  footnote: { paddingHorizontal: Spacing.two, paddingTop: Spacing.four },
});
