import React from 'react';
import { Platform, Pressable, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

// Alvo mínimo de toque: 48dp no Android, 44pt no iOS. Precisa ser tamanho real, e não `hitSlop`: no Android o
// hitSlop não passa dos limites da view pai.
export const TOUCH_SIZE = Platform.OS === 'android' ? 48 : 44;

type Props = {
  kind: 'add' | 'remove';
  onPress: (event: GestureResponderEvent) => void;
  disabled?: boolean;
  // Visual apagado (ex.: chegou no limite), mesmo quando o botão continua clicável.
  dimmed?: boolean;
  accessibilityLabel: string;
};

// Botão de + / − de quantidade: o círculo continua pequeno, a área que recebe o toque é grande.
export default function StepperButton({ kind, onPress, disabled, dimmed = disabled, accessibilityLabel }: Props) {
  const add = kind === 'add';

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={{ width: TOUCH_SIZE, height: TOUCH_SIZE, alignItems: 'center', justifyContent: 'center' }}
    >
      {({ pressed }) => (
        <View
          className={`w-9 h-9 rounded-full items-center justify-center ${add ? 'bg-primary-500' : ''} ${
            !add && pressed ? 'bg-ink-100' : ''
          }`}
          style={{ opacity: dimmed ? 0.4 : pressed ? 0.75 : 1 }}
        >
          <Ionicons name={kind} size={18} color={add ? '#fff' : '#3A3D4D'} />
        </View>
      )}
    </Pressable>
  );
}
