import { memo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/AppText';
import { withAlpha } from '@/lib/color';
import { formatMoney } from '@/lib/money';
import type { Bucket } from '@/lib/period';
import { useTheme } from '@/theme/ThemeProvider';

type Props = {
  buckets: Bucket[];
  values: number[];
  currency: string;
  color: string;
  /** Average per bar, drawn as a thin line (null to leave it out). */
  average: number | null;
  selected: number | null;
  onSelect: (index: number | null) => void;
  height?: number;
};

/**
 * Simple bars drawn with plain views (no chart library: light and fast on
 * the Y11). Tap a bar to see its amount; tap it again to clear.
 */
export const BarChart = memo(function BarChart({ buckets, values, currency, color, average, selected, onSelect, height = 140 }: Props) {
  const t = useTheme();
  const max = Math.max(0, ...values);
  const scale = max > 0 ? height / max : 0;
  const gap = buckets.length > 20 ? 2 : buckets.length > 10 ? 4 : 8;
  const [width, setWidth] = useState(0);
  const n = buckets.length;
  const colWidth = n > 0 ? (width - gap * (n - 1)) / n : 0;

  // The line above the chart: the picked bar, or the biggest one.
  const top = selected ?? (max > 0 ? values.indexOf(max) : null);
  const caption =
    top === null
      ? 'Nothing here yet'
      : `${selected === null ? 'Highest: ' : ''}${buckets[top]!.longLabel} · ${formatMoney(values[top]!, currency)}`;

  return (
    <View style={styles.wrap}>
      <AppText variant="small" color={selected === null ? t.c.textMuted : t.c.text} numberOfLines={1} style={selected === null ? null : styles.bold}>
        {caption}
      </AppText>
      <View style={[styles.plot, { height, gap }]}>
        {average !== null && max > 0 ? (
          <View pointerEvents="none" style={[styles.avg, { bottom: Math.min(height, average * scale), borderTopColor: t.c.textMuted }]}>
            <AppText variant="small" color={t.c.textMuted} style={[styles.avgLabel, { backgroundColor: t.c.surface }]}>
              avg
            </AppText>
          </View>
        ) : null}
        {buckets.map((b, i) => {
          const v = values[i] ?? 0;
          const on = selected === i;
          const faded = selected !== null && !on;
          return (
            <Pressable
              key={b.key}
              onPress={() => onSelect(on ? null : i)}
              accessibilityRole="button"
              accessibilityLabel={`${b.longLabel}: ${formatMoney(v, currency)}`}
              accessibilityState={{ selected: on }}
              style={[styles.col, { height }]}
            >
              <View
                style={[
                  styles.bar,
                  v > 0
                    ? { height: Math.max(3, v * scale), backgroundColor: faded ? withAlpha(color, 0.3) : color }
                    : { height: 2, backgroundColor: t.c.border },
                ]}
              />
            </Pressable>
          );
        })}
      </View>
      {/* Labels sit centred under their bar but may be wider than it ("15" under a thin day bar). */}
      <View style={styles.labels} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} importantForAccessibility="no-hide-descendants">
        {width > 0
          ? buckets.map((b, i) =>
              b.label ? (
                <AppText
                  key={b.key}
                  variant="small"
                  color={t.c.textMuted}
                  numberOfLines={1}
                  style={[styles.label, { left: i * (colWidth + gap) + colWidth / 2 - LABEL_WIDTH / 2 }]}
                >
                  {b.label}
                </AppText>
              ) : null,
            )
          : null}
      </View>
    </View>
  );
});

const LABEL_WIDTH = 40;

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  bold: { fontWeight: '700' },
  plot: { flexDirection: 'row', alignItems: 'flex-end' },
  col: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  bar: { alignSelf: 'stretch', borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  avg: { position: 'absolute', left: 0, right: 0, borderTopWidth: StyleSheet.hairlineWidth * 2, zIndex: 1 },
  avgLabel: { position: 'absolute', right: 0, top: -9, fontSize: 11, lineHeight: 16, paddingHorizontal: 4 },
  labels: { height: 18 },
  label: { position: 'absolute', top: 0, width: LABEL_WIDTH, textAlign: 'center', fontSize: 11 },
});
