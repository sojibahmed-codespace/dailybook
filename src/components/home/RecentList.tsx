import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { memo, useCallback, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
// The gesture library's Pressable knows when a swipe started, so a swipe never also counts as a tap.
import { Pressable } from 'react-native-gesture-handler';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';

import { AppText } from '@/components/AppText';
import { CategoryIcon } from '@/components/CategoryIcon';
import { Money } from '@/components/Money';
import { showSnackbar } from '@/components/Snackbar';
import { deleteEntry, restoreEntry } from '@/db/entries';
import { useLiveQuery } from '@/db/live';
import { recentEntries } from '@/db/queries';
import { type DayRange, relativeDayLabel, today } from '@/lib/date';
import { useTheme } from '@/theme/ThemeProvider';

type Props = { currency: string; range: DayRange; onEdit: (id: number) => void };

type Row = ReturnType<typeof recentEntries>[number];

function removeWithUndo(id: number) {
  const removed = deleteEntry(id);
  if (removed) showSnackbar('Entry deleted', { label: 'Undo', onPress: () => restoreEntry(removed) });
}

/** Latest entries of the month, grouped by day, with each day's net total. Tap to edit, swipe left to delete. */
export const RecentList = memo(function RecentList({ currency, range, onEdit }: Props) {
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
          {g.items.map((r) => (
            <EntryRow key={r.id} row={r} currency={currency} onEdit={onEdit} />
          ))}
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

const EntryRow = memo(function EntryRow({ row: r, currency, onEdit }: { row: Row; currency: string; onEdit: (id: number) => void }) {
  const t = useTheme();
  const income = r.type === 'INCOME';
  return (
    <Swipeable
      friction={1.5}
      rightThreshold={80}
      overshootRight={false}
      onSwipeableOpen={() => removeWithUndo(r.id)}
      renderRightActions={() => (
        <View style={[styles.deleteAction, { backgroundColor: t.c.expense, borderRadius: t.radius.tile }]}>
          <MaterialCommunityIcons name="trash-can-outline" size={22} color={t.c.onPrimary} />
          <AppText variant="small" color={t.c.onPrimary} style={styles.bold}>
            Delete
          </AppText>
        </View>
      )}
    >
      <Pressable
        onPress={() => onEdit(r.id)}
        accessibilityRole="button"
        accessibilityHint="Opens the entry to edit it. Swipe left to delete."
        accessibilityActions={[{ name: 'delete', label: 'Delete' }]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'delete') removeWithUndo(r.id);
        }}
        android_ripple={{ color: t.c.border }}
        style={[styles.row, { backgroundColor: t.c.surface }]}
      >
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
      </Pressable>
    </Swipeable>
  );
});

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  card: { padding: 16, gap: 6, overflow: 'hidden' },
  dayRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  deleteAction: { width: 96, marginLeft: 8, alignItems: 'center', justifyContent: 'center', gap: 2 },
  grow: { flex: 1 },
  bold: { fontWeight: '700' },
  center: { textAlign: 'center' },
});
