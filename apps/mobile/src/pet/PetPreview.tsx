import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { PET_ANIMATIONS } from '@testwise/shared';
import { AppText } from '../components/ui';
import { light, palette } from '../theme/tokens';
import { PetAnimation } from './PetAnimation';

export function PetPreview() {
  const [index, setIndex] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [paused, setPaused] = useState(false);
  const [replay, setReplay] = useState(0);
  if (!__DEV__) return null;
  return (
    <View style={{ padding: 12, backgroundColor: light.surfaceAlt, borderRadius: 12 }}>
      <AppText color={palette.ink} weight="bold">
        Animation lab · {PET_ANIMATIONS[index]}
      </AppText>
      <PetAnimation name={PET_ANIMATIONS[index]} token={replay} size={96} speed={speed} paused={paused} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {[
          ['Next', () => setIndex((index + 1) % 10)],
          ['Replay', () => setReplay(replay + 1)],
          [paused ? 'Play' : 'Pause', () => setPaused(!paused)],
          [`${speed}×`, () => setSpeed(speed === 2 ? 0.5 : speed + 0.5)],
        ].map(([label, action]) => (
          <Pressable key={String(label)} onPress={action as () => void} style={{ padding: 12, minHeight: 44 }}>
            <AppText color={palette.ink}>{String(label)}</AppText>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
