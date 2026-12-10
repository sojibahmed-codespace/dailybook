import {
  BottomSheetBackdrop,
  type BottomSheetBackdropProps,
  BottomSheetModal as JsSheetModal,
  BottomSheetView as JsSheetView,
} from '@gorhom/bottom-sheet';
import {
  BottomSheetModal as NativeSheetModal,
  BottomSheetView as NativeSheetView,
} from '@expo/ui/community/bottom-sheet';
import { router } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AddSheetPrototype } from '@/components/AddSheetPrototype';
import { AppText } from '@/components/AppText';
import { useLiveQuery } from '@/db/live';
import { deleteTestEntries, entryCount, insertTestEntries, totalsByCategory } from '@/db/queries';
import { monthRange, today } from '@/lib/date';
import { getStartupReport } from '@/perf/startup';
import { type ThemeMode, useSetting } from '@/storage/settings';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * Developer lab for Phase 0 spikes. Run it on the Vivo Y11 with a release
 * build and note the numbers in PLAN.md. Removed before release.
 */
export default function Lab() {
  const t = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <ScrollView
      style={{ backgroundColor: t.c.bg }}
      contentContainerStyle={{ padding: 20, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 32, gap: 16 }}
    >
      <View style={styles.header}>
        <Button label="← Back" onPress={() => router.back()} subtle />
        <AppText variant="title">Lab</AppText>
      </View>
      <StartupSection />
      <DatabaseSection />
      <SheetSection />
      <ThemeSection />
    </ScrollView>
  );
}

/* ---------------------------------------------------------------- S3 */

function StartupSection() {
  const t = useTheme();
  const report = getStartupReport();
  return (
    <Card title="S3 · Startup">
      <Row label="JS start → Home drawn" value={report.firstFrameMs === null ? '—' : `${report.firstFrameMs.toFixed(0)} ms`} />
      {report.marks.map((m) => (
        <Row key={m.name} label={m.name} value={`${m.at.toFixed(0)} ms`} />
      ))}
      <AppText variant="small" color={t.c.textMuted}>
        Full cold start (including native): force-stop the app, then run{'\n'}
        adb shell am start -W -n app.daybook/.MainActivity{'\n'}
        and read TotalTime. Use a release build; dev builds are much slower.
      </AppText>
    </Card>
  );
}

/* ---------------------------------------------------------------- S2 */

function DatabaseSection() {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const writeStartedAt = useRef<number | null>(null);
  const [liveMs, setLiveMs] = useState<number | null>(null);

  // Live query under test: must refresh by itself after the writes below.
  const count = useLiveQuery(['entries'], entryCount);

  useEffect(() => {
    if (writeStartedAt.current !== null) {
      setLiveMs(performance.now() - writeStartedAt.current);
      writeStartedAt.current = null;
    }
  }, [count]);

  const add = (line: string) => setLog((l) => [line, ...l].slice(0, 6));

  const run = (label: string, fn: () => void) => {
    setBusy(true);
    // Let the button press render before blocking the JS thread.
    requestAnimationFrame(() => {
      writeStartedAt.current = performance.now();
      const start = performance.now();
      fn();
      add(`${label}: ${(performance.now() - start).toFixed(0)} ms`);
      setBusy(false);
    });
  };

  const timeQuery = () => {
    const { start, end } = monthRange(2026, 12);
    const runs = 20;
    const t0 = performance.now();
    for (let i = 0; i < runs; i++) totalsByCategory('EXPENSE', 'BDT', { start, end });
    add(`Month totals query: ${((performance.now() - t0) / runs).toFixed(1)} ms avg (${count} rows)`);
  };

  return (
    <Card title="S2 · Database & live queries">
      <Row label="Entries (live)" value={String(count)} />
      <Row label="Write → screen updated" value={liveMs === null ? '—' : `${liveMs.toFixed(0)} ms`} />
      <View style={styles.buttons}>
        <Button label="+5,000 test rows" disabled={busy} onPress={() => run('Insert 5,000', () => insertTestEntries(5000, today()))} />
        <Button label="Delete test rows" disabled={busy} onPress={() => run('Delete test rows', deleteTestEntries)} />
        <Button label="Time month query" disabled={busy} onPress={timeQuery} />
      </View>
      {log.map((l, i) => (
        <AppText key={i} variant="small" color={t.c.textMuted}>
          {l}
        </AppText>
      ))}
    </Card>
  );
}

/* ---------------------------------------------------------------- S1 */

type SheetKind = 'native' | 'js';

function SheetSection() {
  const t = useTheme();
  const nativeRef = useRef<NativeSheetModal>(null);
  const jsRef = useRef<JsSheetModal>(null);
  const pressedAt = useRef<number | null>(null);
  const openKind = useRef<SheetKind | null>(null);
  const [results, setResults] = useState<Record<SheetKind, number[]>>({ native: [], js: [] });

  const open = (kind: SheetKind) => {
    pressedAt.current = performance.now();
    openKind.current = kind;
    (kind === 'native' ? nativeRef : jsRef).current?.present();
  };

  const onContentLayout = useCallback(() => {
    const started = pressedAt.current;
    const kind = openKind.current;
    if (started === null || kind === null) return;
    pressedAt.current = null;
    requestAnimationFrame(() => {
      const ms = performance.now() - started;
      setResults((r) => ({ ...r, [kind]: [ms, ...r[kind]].slice(0, 5) }));
    });
  }, []);

  const renderBackdrop = useCallback(
    (p: BottomSheetBackdropProps) => <BottomSheetBackdrop {...p} appearsOnIndex={0} disappearsOnIndex={-1} />,
    [],
  );

  const fmt = (xs: number[]) => (xs.length ? xs.map((x) => x.toFixed(0)).join(', ') + ' ms' : '—');

  return (
    <Card title="S1 · Bottom sheet">
      <AppText variant="small" color={t.c.textMuted}>
        Open each sheet 5 times. Check: opens fast, Save button never hidden, swipe down feels natural, keypad taps
        respond instantly. Times are tap → content drawn.
      </AppText>
      <View style={styles.buttons}>
        <Button label="Native sheet (Expo UI)" onPress={() => open('native')} />
        <Button label="JS sheet (gorhom)" onPress={() => open('js')} />
      </View>
      <Row label="Native" value={fmt(results.native)} />
      <Row label="JS" value={fmt(results.js)} />

      <NativeSheetModal ref={nativeRef} enableDynamicSizing backgroundStyle={{ backgroundColor: t.c.bg }}>
        <NativeSheetView>
          <AddSheetPrototype onLayout={onContentLayout} onDone={() => nativeRef.current?.dismiss()} />
        </NativeSheetView>
      </NativeSheetModal>

      <JsSheetModal
        ref={jsRef}
        enableDynamicSizing
        backdropComponent={renderBackdrop}
        backgroundStyle={{ backgroundColor: t.c.bg }}
        handleIndicatorStyle={{ backgroundColor: t.c.textFaint }}
      >
        <JsSheetView style={{ paddingBottom: 16 }}>
          <AddSheetPrototype onLayout={onContentLayout} onDone={() => jsRef.current?.dismiss()} />
        </JsSheetView>
      </JsSheetModal>
    </Card>
  );
}

/* ---------------------------------------------------------------- Theme */

function ThemeSection() {
  const [mode, setMode] = useSetting('themeMode');
  const [scale, setScale] = useSetting('textScale');
  const modes: ThemeMode[] = ['system', 'light', 'dark'];
  const scales = [0.9, 1, 1.15, 1.3];
  return (
    <Card title="Theme check">
      <View style={styles.buttons}>
        {modes.map((m) => (
          <Button key={m} label={m} selected={m === mode} onPress={() => setMode(m)} />
        ))}
      </View>
      <View style={styles.buttons}>
        {scales.map((s) => (
          <Button key={s} label={`${s}×`} selected={s === scale} onPress={() => setScale(s)} />
        ))}
      </View>
    </Card>
  );
}

/* ---------------------------------------------------------------- bits */

function Card({ title, children }: { title: string; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ backgroundColor: t.c.surface, borderRadius: t.radius.card, padding: 16, gap: 10 }}>
      <AppText variant="heading">{title}</AppText>
      {children}
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  const t = useTheme();
  return (
    <View style={styles.row}>
      <AppText variant="label" color={t.c.textMuted} style={{ flex: 1 }}>
        {label}
      </AppText>
      <AppText variant="label">{value}</AppText>
    </View>
  );
}

function Button(props: { label: string; onPress: () => void; disabled?: boolean; selected?: boolean; subtle?: boolean }) {
  const t = useTheme();
  const filled = props.selected || !props.subtle;
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled}
      style={{
        paddingHorizontal: 14,
        height: 40,
        borderRadius: t.radius.full,
        justifyContent: 'center',
        opacity: props.disabled ? 0.4 : 1,
        backgroundColor: props.selected ? t.c.primary : filled ? t.c.ink : 'transparent',
      }}
    >
      <AppText variant="label" color={props.selected ? t.c.onPrimary : filled ? t.c.onInk : t.c.text}>
        {props.label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
