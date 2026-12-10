import { memo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { useTheme } from '@/theme/ThemeProvider';

export type DonutSlice = { key: string | number; value: number; color: string };

type Props = {
  slices: DonutSlice[];
  size?: number;
  thickness?: number;
  /** Shown in the hole, e.g. the total. */
  children?: ReactNode;
  accessibilityLabel?: string;
};

/** Ring chart drawn with plain SVG circles: no chart library. */
export const Donut = memo(function Donut({ slices, size = 232, thickness = 34, children, accessibilityLabel }: Props) {
  const t = useTheme();
  const r = (size - thickness) / 2;
  const circumference = 2 * Math.PI * r;
  const total = slices.reduce((s, x) => s + x.value, 0);
  const gap = slices.length > 1 ? 3 : 0; // px of background between slices
  const center = size / 2;

  let offset = 0;
  return (
    <View style={{ width: size, height: size }} accessible accessibilityLabel={accessibilityLabel}>
      {/* Rotated so the first slice starts at 12 o'clock. A View transform works the
          same on Android and web (SVG's own rotation prints a warning on web). */}
      <Svg width={size} height={size} style={styles.rotate}>
        {total === 0 ? (
          <Circle cx={center} cy={center} r={r} fill="none" stroke={t.c.surfaceSunken} strokeWidth={thickness} />
        ) : (
          slices.map((s) => {
            const length = (s.value / total) * circumference;
            const dash = Math.max(length - gap, 0.5);
            const el = (
              <Circle
                key={s.key}
                cx={center}
                cy={center}
                r={r}
                fill="none"
                stroke={s.color}
                strokeWidth={thickness}
                strokeDasharray={`${dash} ${circumference}`}
                strokeDashoffset={-offset}
              />
            );
            offset += length;
            return el;
          })
        )}
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.hole, { padding: thickness + 8 }]}>{children}</View>
    </View>
  );
});

const styles = StyleSheet.create({
  rotate: { transform: [{ rotate: '-90deg' }] },
  hole: { alignItems: 'center', justifyContent: 'center' },
});
