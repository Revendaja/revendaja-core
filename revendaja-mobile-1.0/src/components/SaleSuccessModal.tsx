import React, { useEffect, useRef } from 'react';
import { Animated, Keyboard, Modal, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { PrimaryButton } from './AuthForm';
import type { SaleDetail } from '../api/types';
import { formatCurrency } from '../utils/format';
import { paymentLabel } from '../utils/sales';

type Props = {
  // null = fechado.
  sale: SaleDetail | null;
  onViewSales: () => void;
  onNewSale: () => void;
};

// Confirmação da venda: o momento mais importante do app precisa dizer claramente que deu certo, e com qual valor.
export default function SaleSuccessModal({ sale: current, onViewSales, onNewSale }: Props) {
  // Guarda a última venda para o cartão não sumir antes do fundo terminar o fade de saída.
  const last = useRef(current);
  if (current) last.current = current;
  const sale = last.current;
  const scale = useRef(new Animated.Value(0)).current;
  const visible = current !== null;

  useEffect(() => {
    if (!visible) return;
    Keyboard.dismiss();
    scale.setValue(0.4);
    Animated.spring(scale, { toValue: 1, friction: 5, tension: 90, useNativeDriver: true }).start();
  }, [visible, scale]);

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onNewSale}>
      <View className="flex-1 items-center justify-center px-6" style={{ backgroundColor: 'rgba(26,27,37,0.55)' }}>
        {sale && (
          <View className="bg-white rounded-3xl px-5 py-6 w-full items-center" accessibilityLiveRegion="polite">
            <Animated.View
              className="w-20 h-20 rounded-full bg-success items-center justify-center mb-4"
              style={{ transform: [{ scale }] }}
            >
              <Ionicons name="checkmark" size={44} color="#fff" />
            </Animated.View>

            <Text className="text-xl font-extrabold text-ink-900">Venda registrada!</Text>
            <Text className="text-3xl font-extrabold text-ink-900 mt-2">{formatCurrency(sale.total)}</Text>
            <Text className="text-sm text-ink-500 mt-1 mb-6 text-center" numberOfLines={2}>
              {sale.customerName} · {paymentLabel(sale.paymentMethod, sale.installments)}
              {sale.status === 'pending' ? ' · A receber' : ''}
            </Text>

            <View className="self-stretch">
              <PrimaryButton label="Ver em Finanças" onPress={onViewSales} />
              <Pressable
                onPress={onNewSale}
                accessibilityRole="button"
                className="h-12 items-center justify-center mt-2"
              >
                <Text className="text-sm font-bold text-primary-600">Nova venda</Text>
              </Pressable>
            </View>
          </View>
        )}
      </View>
    </Modal>
  );
}
