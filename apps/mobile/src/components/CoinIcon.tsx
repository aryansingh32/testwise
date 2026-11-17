import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

interface CoinIconProps {
  size?: number;
}

/**
 * Polished, high-production 3D vector gold coin emblem.
 * Features an outer milled rim, metallic beveling, specular highlights,
 * and an embossed Testwise lightning-crest / medallion core.
 */
export function CoinIcon({ size = 20 }: { size?: number }) {
  const rimWidth = Math.max(1.5, Math.round(size * 0.08));
  const innerSize = Math.max(8, size - rimWidth * 2 - 2);

  return (
    <View
      style={[
        styles.outerRing,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: rimWidth,
        },
      ]}
      accessible
      accessibilityLabel="Testwise Coin"
    >
      {/* Specular top-left light sheen */}
      <View
        style={[
          styles.specularShine,
          {
            width: size * 0.35,
            height: size * 0.22,
            top: rimWidth,
            left: rimWidth + 1,
            borderRadius: size * 0.15,
          },
        ]}
      />

      {/* Inner Minted Medallion Core */}
      <View
        style={[
          styles.innerDisc,
          {
            width: innerSize,
            height: innerSize,
            borderRadius: innerSize / 2,
          },
        ]}
      >
        <Ionicons
          name="flash"
          size={Math.max(8, Math.round(innerSize * 0.65))}
          color="#78350F"
          style={styles.symbol}
        />
        {/* Subtle foreground highlight on the emblem */}
        <Ionicons
          name="flash"
          size={Math.max(7, Math.round(innerSize * 0.6))}
          color="#FEF3C7"
          style={[styles.symbolHighlight, { transform: [{ translateX: -0.5 }, { translateY: -0.5 }] }]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outerRing: {
    backgroundColor: '#F59E0B',
    borderColor: '#D97706',
    borderTopColor: '#FDE68A',
    borderLeftColor: '#FCD34D',
    borderBottomColor: '#B45309',
    borderRightColor: '#92400E',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#78350F',
    shadowOffset: { width: 0, height: 1.5 },
    shadowOpacity: 0.35,
    shadowRadius: 2,
    elevation: 3,
  },
  specularShine: {
    position: 'absolute',
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
    transform: [{ rotate: '-35deg' }],
  },
  innerDisc: {
    backgroundColor: '#FBBF24',
    borderWidth: 1,
    borderColor: '#D97706',
    borderTopColor: '#B45309',
    borderLeftColor: '#B45309',
    borderBottomColor: '#FDE68A',
    borderRightColor: '#FDE68A',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  symbol: {
    position: 'absolute',
  },
  symbolHighlight: {
    position: 'absolute',
  },
});

