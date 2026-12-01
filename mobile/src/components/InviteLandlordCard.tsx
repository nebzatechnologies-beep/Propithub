import React from 'react';
import { Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useMobileTheme } from '../context/MobileThemeContext';
import { useMobileAuth } from '../context/MobileAuthContext';
import { buildInviteLink, buildShareMessage, getReferralCode } from '../lib/referral';

export const InviteLandlordCard: React.FC = () => {
  const { colors } = useMobileTheme();
  const { user, role } = useMobileAuth();
  if (!user || role !== 'owner') return null;

  const link = buildInviteLink(getReferralCode(user.id));

  const share = async () => {
    try {
      await Share.share({ message: buildShareMessage(link) });
    } catch {
      /* the user closed the share sheet */
    }
  };

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={share}
      accessibilityRole="button"
      accessibilityLabel="Invite a landlord friend"
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}
    >
      <View style={[styles.icon, { backgroundColor: colors.primaryLight }]}>
        <Feather name="share-2" size={18} color={colors.primaryText} />
      </View>
      <View style={styles.text}>
        <Text style={[styles.title, { color: colors.navy }]}>Invite a landlord friend</Text>
        <Text style={[styles.sub, { color: colors.inkSoft }]} numberOfLines={2}>
          Share your link on WhatsApp or LinkedIn. They get a 14-day free trial.
        </Text>
      </View>
      <Feather name="chevron-right" size={18} color={colors.inkSoft} />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    marginHorizontal: 12,
    marginBottom: 10,
  },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0 },
  title: { fontSize: 15, fontWeight: '700' },
  sub: { fontSize: 12, marginTop: 2 },
});
