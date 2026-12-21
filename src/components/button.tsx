import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { PressableScale, type PressableScaleProps } from '@/components/pressable-scale';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, TouchTarget } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type ButtonProps = Omit<PressableScaleProps, 'style' | 'children'> & {
  title: string;
  /** primary: signal-orange slab · secondary: outlined · destructive: red outline · ghost: bare */
  variant?: 'primary' | 'secondary' | 'destructive' | 'ghost';
  icon?: IconName;
  size?: 'large' | 'small';
  style?: StyleProp<ViewStyle>;
};

export function Button({
  title,
  variant = 'primary',
  icon,
  size = 'large',
  style,
  disabled,
  ...rest
}: ButtonProps) {
  const theme = useTheme();

  // The primary path is signal orange; everything else is ink on stock.
  // Disabled goes neutral and stays opaque, because it floats over content.
  const background = disabled
    ? theme.backgroundSelected
    : variant === 'primary'
      ? theme.tint
      : 'transparent';
  const borderColor = disabled
    ? theme.border
    : variant === 'primary'
      ? theme.tint
      : variant === 'destructive'
        ? theme.danger
        : variant === 'ghost'
          ? 'transparent'
          : theme.borderStrong;
  const color = disabled
    ? theme.textSecondary
    : variant === 'primary'
      ? theme.onTint
      : variant === 'destructive'
        ? theme.danger
        : theme.text;

  return (
    <PressableScale
      accessibilityLabel={title}
      disabled={disabled}
      style={[
        styles.base,
        size === 'small' && styles.small,
        { backgroundColor: background, borderColor },
        style,
      ]}
      {...rest}>
      <View style={styles.row}>
        {icon && <Icon name={icon} size={size === 'small' ? 16 : 18} color={color} strokeWidth={2} />}
        <ThemedText type={size === 'small' ? 'smallBold' : 'defaultBold'} style={{ color }}>
          {title}
        </ThemedText>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  small: {
    minHeight: TouchTarget,
    paddingHorizontal: Spacing.three,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
});
