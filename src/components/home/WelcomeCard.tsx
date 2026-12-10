import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router } from 'expo-router';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { useTheme } from '@/theme/ThemeProvider';

/** First launch: nothing recorded yet. */
export const WelcomeCard = memo(function WelcomeCard() {
  const t = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: t.c.surface, borderRadius: t.radius.card }]}>
      <MaterialCommunityIcons name="notebook-outline" size={40} color={t.c.primary} />
      <AppText variant="heading">Welcome to Daybook</AppText>
      <AppText color={t.c.textMuted}>
        Add your first expense or income with the buttons below. Already using CoinPie? Bring your history across.
      </AppText>
      <Pressable
        onPress={() => router.push('/import')}
        accessibilityRole="button"
        style={[styles.btn, { borderColor: t.c.border, borderRadius: t.radius.pill }]}
      >
        <MaterialCommunityIcons name="tray-arrow-down" size={20} color={t.c.text} />
        <AppText variant="label" style={{ fontWeight: '700' }}>
          Import CoinPie backup
        </AppText>
      </Pressable>
    </View>
  );
});

const styles = StyleSheet.create({
  card: { padding: 20, gap: 10, alignItems: 'flex-start' },
  btn: { marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, paddingHorizontal: 16, height: 48 },
});
