import { memo, useCallback, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { CategoryIcon } from '@/components/CategoryIcon';
import { Money } from '@/components/Money';
import { useLiveQuery } from '@/db/live';
import { recentEntries } from '@/db/queries';
import { type DayRange, relativeDayLabel, today } from '@/lib/date';
import { useTheme } from '@/theme/ThemeProvider';

type Props = { currency: string; range: DayRange };

/** Latest entries of the month, grouped by day, with each day's net total. */
export const RecentList = memo(function RecentList({ currency, range }: Props) {
  const t = useTheme();
  const load = useCallback(() => recentEntries(currency, range, 60), [currency, range]);
  const rows = useLiveQuery(['entries', 'categories'], load);

  const days = useMemo(() => {
    const groups: { day: number; net: number; items: typeof rows }[] = [];
    for (const r of rows) {
      let g = groups.at(-1);
      if (!g || g.day !== r.epochDay) groups.push((g = { day: r.epochDay, net: 0, items: [] }));
      g.items.push(r);
      g.net += r.type === 'INCOME' ? r.amount : -r.amount;
    }
    return groups;
  }, [rows]);

  if (rows.length === 0) return null;
  const now = today();

  return (
    <View style={styles.wrap}>
      <AppText variant="heading">Recent</AppText>
      {days.map((g) => (
        <View key={g.day} style={[styles.card, { backgroundColor: t.c.surface, borderRadius: t.radius.card }]}>
          <View style={styles.dayRow}>
            <AppText variant="label" color={t.c.textMuted}>
              {relativeDayLabel(g.day, now)}
            </AppText>
            <Money minor={g.net} currency={currency} variant="small" sign="always" color={t.c.textMuted} />
          </View>
          {g.items.map((r) => {
            const income = r.type === 'INCOME';
            return (
              <View key={r.id} style={styles.row}>
                <CategoryIcon icon={r.icon} isEmoji={r.isEmoji} color={r.color} size={40} />
                <View style={styles.grow}>
                  <AppText variant="label" numberOfLines={1}>
                    {r.categoryName}
                  </AppText>
                  {r.note ? (
                    <AppText variant="small" color={t.c.textMuted} numberOfLines={1}>
                      {r.note}
                    </AppText>
                  ) : null}
                </View>
                <Money
                  minor={income ? r.amount : -r.amount}
                  currency={currency}
                  variant="label"
                  sign="always"
                  color={income ? t.c.income : t.c.text}
                  style={styles.bold}
                />
              </View>
            );
          })}
        </View>
      ))}
      {rows.length === 60 ? (
        <AppText variant="small" color={t.c.textMuted} style={styles.center}>
          Showing the latest 60 entries of this month.
        </AppText>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  card: { padding: 16, gap: 12 },
  dayRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  grow: { flex: 1 },
  bold: { fontWeight: '700' },
  center: { textAlign: 'center' },
});
