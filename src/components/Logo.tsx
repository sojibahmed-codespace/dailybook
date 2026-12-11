import { memo } from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

/** The Daybook logo (same drawing as the app icon, assets/brand/daybook-logo.svg). */
export const Logo = memo(function Logo({ size = 72 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Rect width={100} height={100} rx={26} fill="#FF5A1F" />
      <Rect x={27} y={19} width={46} height={62} rx={7} fill="#FFFCF8" />
      <Circle cx={32.5} cy={33} r={2.6} fill="#FF5A1F" />
      <Circle cx={32.5} cy={50} r={2.6} fill="#FF5A1F" />
      <Circle cx={32.5} cy={67} r={2.6} fill="#FF5A1F" />
      <Rect x={40} y={50} width={25} height={4.5} rx={2.25} fill="#141210" opacity={0.16} />
      <Rect x={40} y={59.5} width={18} height={4.5} rx={2.25} fill="#141210" opacity={0.16} />
      <Rect x={40} y={69} width={22} height={4.5} rx={2.25} fill="#141210" opacity={0.16} />
      <Path d="M57 19h9v22l-4.5-4.2L57 41z" fill="#141210" />
    </Svg>
  );
});
