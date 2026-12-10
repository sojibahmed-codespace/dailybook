import { memo, useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { CategoryIcon } from '@/components/CategoryIcon';
import { Donut, type DonutSlice } from '@/components/Donut';
import { Money } from '@/components/Money';
import { useLiveQuery } from '@/db/live';
import { loanBalances, totalsByCategory } from '@/db/queries';
import type { DayRange } from '@/lib/date';
import { formatMoney, percentOf } from '@/lib/money';
import { useTheme } from '@/theme/ThemeProvider';

import { Tabs } from './Tabs';

type Tab = 'EXPENSE' | 'INCOME' | 'LOANS';
const TABS: { key: Tab; label: string }[] = [
  { key: 'EXPENSE', label: 'Expenses' },
  { key: 'INCOME', label: 'Income' },
  { key: 'LOANS', label: 'Loans' },
];

/** The donut shows the 5 biggest categories; the rest share one grey slice. */
const MAX_SLICES = 5;

type Props = { currency: string; range: DayRange; monthName: string };

export const BreakdownCard = memo(function BreakdownCard({ currency, range, monthName }: Props) {
  const t = useTheme();
  const [tab, setTab] = useState<Tab>('EXPENSE');
  return (
    <View style={[styles.card, { backgroundColor: t.c.surface, borderRadius: t.radius.card }]}>
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'LOANS' ? (
        <LoansPanel currency={currency} />
      ) : (
        <CategoryPanel type={tab} currency={currency} range={range} monthName={monthName} />
      )}
    </View>
  );
});

function CategoryPanel({ type, currency, range, monthName }: { type: 'EXPENSE' | 'INCOME'; currency: string; range: DayRange; monthName: string }) {
  const t = useTheme();
  const load = useCallback(() => totalsByCategory(type, currency, range), [type, currency, range]);
  const rows = useLiveQuery(['entries', 'categories'], load);
  const total = rows.reduce((s, r) => s + r.total, 0);

  const slices = useMemo<DonutSlice[]>(() => {
    const top = rows.slice(0, MAX_SLICES).map((r) => ({ key: r.categoryId, value: r.total, color: r.color }));
    const rest = rows.slice(MAX_SLICES).reduce((s, r) => s + r.total, 0);
    return rest > 0 ? [...top, { key: 'other', value: rest, color: t.c.textFaint }] : top;
  }, [rows, t.c.textFaint]);

  const label = type === 'EXPENSE' ? `Spent in ${monthName}` : `Income in ${monthName}`;
  const spoken = `${label}: ${formatMoney(total, currency)}. ` + rows.map((r) => `${r.name} ${percentOf(r.total, total)} percent`).join(', ');

  return (
    <View style={styles.panel}>
      <View style={styles.donut}>
        <Donut slices={slices} accessibilityLabel={spoken}>
          <AppText variant="small" color={t.c.textMuted} style={styles.center}>
            {label}
          </AppText>
          <Money minor={total} currency={currency} variant="amountXL" fit style={styles.center} />
        </Donut>
      </View>
      {rows.length === 0 ? (
        <AppText color={t.c.textMuted} style={styles.center}>
          {type === 'EXPENSE' ? `No expenses in ${monthName}.` : `No income in ${monthName}.`}
        </AppText>
      ) : (
        rows.map((r) => (
          <View key={r.categoryId} style={styles.row}>
            <CategoryIcon icon={r.icon} isEmoji={r.isEmoji} color={r.color} size={44} />
            <View style={styles.grow}>
              <AppText variant="label" numberOfLines={1}>
                {r.name}
              </AppText>
              <AppText variant="small" color={t.c.textMuted}>
                {percentOf(r.total, total)}%
              </AppText>
            </View>
            <Money minor={r.total} currency={currency} variant="label" style={styles.bold} />
          </View>
        ))
      )}
    </View>
  );
}

function LoansPanel({ currency }: { currency: string }) {
  const t = useTheme();
  const load = useCallback(() => loanBalances(currency), [currency]);
  const rows = useLiveQuery(['loan_entries', 'people'], load);
  const get = rows.filter((r) => r.balance > 0).reduce((s, r) => s + r.balance, 0);
  const give = rows.filter((r) => r.balance < 0).reduce((s, r) => s - r.balance, 0);

  return (
    <View style={styles.panel}>
      <View style={styles.loanTotals}>
        <View style={styles.grow}>
          <AppText variant="small" color={t.c.textMuted}>
            You&apos;ll get
          </AppText>
          <Money minor={get} currency={currency} variant="amount" color={t.c.income} fit />
        </View>
        <View style={styles.grow}>
          <AppText variant="small" color={t.c.textMuted}>
            You&apos;ll give
          </AppText>
          <Money minor={give} currency={currency} variant="amount" color={t.c.expense} fit />
        </View>
      </View>
      {rows.length === 0 ? (
        <AppText color={t.c.textMuted}>No open loans.</AppText>
      ) : (
        rows.map((r) => {
          const owesYou = r.balance > 0;
          const color = owesYou ? t.c.income : t.c.expense;
          return (
            <View key={r.personId} style={styles.row}>
              <View style={[styles.avatar, { backgroundColor: color }]}>
                <AppText variant="heading" color="#FFFFFF">
                  {r.name.trim().charAt(0).toUpperCase() || '?'}
                </AppText>
              </View>
              <View style={styles.grow}>
                <AppText variant="label" numberOfLines={1}>
                  {r.name}
                </AppText>
                <AppText variant="small" color={t.c.textMuted}>
                  {owesYou ? 'Owes you' : 'You owe'}
                </AppText>
              </View>
              <Money minor={Math.abs(r.balance)} currency={currency} variant="label" color={color} style={styles.bold} />
            </View>
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { paddingHorizontal: 18, paddingBottom: 18 },
  panel: { gap: 14, paddingTop: 18 },
  donut: { alignItems: 'center', paddingVertical: 4 },
  center: { textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  grow: { flex: 1 },
  bold: { fontWeight: '700' },
  loanTotals: { flexDirection: 'row', gap: 12 },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
