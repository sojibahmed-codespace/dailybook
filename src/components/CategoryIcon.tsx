import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { memo } from 'react';
import { Text, View } from 'react-native';

import { withAlpha } from '@/lib/color';
import { useTheme } from '@/theme/ThemeProvider';

type Props = { icon: string; isEmoji: boolean; color: string; size?: number };

export const CategoryIcon = memo(function CategoryIcon({ icon, isEmoji, color, size = 48 }: Props) {
  const t = useTheme();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: t.radius.tile,
        // Emoji sit on a soft tint of the colour; icons on the solid colour.
        backgroundColor: isEmoji ? withAlpha(color, 0.18) : color,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {isEmoji ? (
        <Text style={{ fontSize: size * 0.5 }}>{icon}</Text>
      ) : (
        <MaterialCommunityIcons
          name={icon as keyof typeof MaterialCommunityIcons.glyphMap}
          size={size * 0.5}
          color="#FFFFFF"
        />
      )}
    </View>
  );
});
