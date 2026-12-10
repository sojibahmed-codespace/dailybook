import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useCallback } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/AppText';
import { CategoryIcon } from '@/components/CategoryIcon';
import { useLiveQuery } from '@/db/live';
import { totalsByCategory } from '@/db/queries';
import { fromEpochDay, MONTHS_LONG, monthRange, relativeDayLabel, today } from '@/lib/date';
import { formatMoney, percentOf } from '@/lib/money';
import { markFirstFrame } from '@/perf/startup';
import { useSetting } from '@/storage/settings';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * Phase 0 placeholder for Home: proves the pipeline (database → live query →
 * themed UI) works end to end. Phase 1 replaces it with the real design.
 */
export default function Home() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [currency] = useSetting('mainCurrency');
  const day = today();
  const { month } = fromEpochDay(day);

  const load = useCallback(() => {
    const { year, month: m } = fromEpochDay(day);
    return totalsByCategory('EXPENSE', currency, monthRange(year, m));
  }, [currency, day]);
  const rows = useLiveQuery(['entries', 'categories'], load);
  const total = rows.reduce((s, r) => s + r.total, 0);

  const onLayout = useCallback(() => {
    markFirstFrame();
    SplashScreen.hide();
  }, []);

  return (
    <ScrollView
      style={{ backgroundColor: t.c.bg }}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 }]}
      onLayout={onLayout}
    >
      <View style={styles.header}>
        <AppText variant="title">
          Day<AppText variant="title" color={t.c.primary}>book</AppText>
        </AppText>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Developer lab"
          onPress={() => router.push('/lab')}
          style={[styles.iconBtn, { backgroundColor: t.c.surface }]}
        >
          <MaterialCommunityIcons name="flask-outline" size={22} color={t.c.text} />
        </Pressable>
      </View>

      <AppText variant="label" color={t.c.textMuted}>
        {relativeDayLabel(day, day)} · {MONTHS_LONG[month - 1]} overview
      </AppText>

      <View style={[styles.card, { backgroundColor: t.c.surface, borderRadius: t.radius.card }]}>
        <AppText variant="small" color={t.c.textMuted}>
          Spent in {MONTHS_LONG[month - 1]}
        </AppText>
        <AppText variant="amountXL">{formatMoney(total, currency)}</AppText>
        {rows.length === 0 ? (
          <AppText color={t.c.textMuted}>No expenses yet. Phase 1 adds the real Home screen and backup import.</AppText>
        ) : (
          rows.map((r) => (
            <View key={r.categoryId} style={styles.row}>
              <CategoryIcon icon={r.icon} isEmoji={r.isEmoji} color={r.color} size={40} />
              <View style={{ flex: 1 }}>
                <AppText variant="label">{r.name}</AppText>
                <AppText variant="small" color={t.c.textMuted}>
                  {percentOf(r.total, total)}%
                </AppText>
              </View>
              <AppText variant="label">{formatMoney(r.total, currency)}</AppText>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, gap: 16 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  iconBtn: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  card: { padding: 20, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
