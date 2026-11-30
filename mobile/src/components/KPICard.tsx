import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useMobileTheme } from '../context/MobileThemeContext';

interface KPICardProps {
  label: string;
  value: string;
  subtext?: string;
  accent?: 'primary' | 'amber' | 'blue' | 'crimson' | 'navy';
}

export const KPICard: React.FC<KPICardProps> = ({
  label,
  value,
  subtext,
  accent = 'primary',
}) => {
  const { colors } = useMobileTheme();

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: colors.line,
        },
      ]}
    >
      <Text
        style={[styles.label, { color: colors.inkSoft }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.75}
      >
        {label.toUpperCase()}
      </Text>
      <Text
        style={[
          styles.value,
          {
            color: accent === 'primary' ? colors.navy : (colors as any)[accent] || colors.navy,
          },
        ]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.65}
      >
        {value}
      </Text>
      {subtext ? (
        <Text
          style={[styles.subtext, { color: colors.inkSoft }]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
        >
          {subtext}
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    flex: 1,
    minWidth: 0,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  value: {
    fontSize: 20,
    fontWeight: '800',
    marginTop: 4,
    letterSpacing: -0.3,
  },
  subtext: {
    fontSize: 12,
    marginTop: 4,
  },
});
