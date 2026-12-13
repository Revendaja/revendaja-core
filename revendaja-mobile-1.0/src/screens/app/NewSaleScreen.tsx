import React, { useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, Pressable, TextInput, Alert, Animated, Modal,ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import BarcodeScannerModal from '../../components/BarcodeScannerModal';
import ProductImage from '../../components/ProductImage';
import SaleSuccessModal from '../../components/SaleSuccessModal';
import StepperButton from '../../components/StepperButton';
import { Banner, PrimaryButton } from '../../components/AuthForm';
import { createSale } from '../../api/sales';
import { listStoreProducts } from '../../api/storeProducts';
import { listCatalogProducts } from '../../api/catalog';
import { getErrorMessage, isApiError } from '../../api/errors';
import { queryKeys } from '../../api/queryKeys';
import type { CatalogProduct, CreateSaleInput, NewSalePaymentMethod, SaleDetail, StoreProduct } from '../../api/types';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useSubmitting } from '../../hooks/useSubmitting';
import { useStoreAccessGuard } from '../../products/useStoreAccessGuard';
import { useStoreProducts } from '../../products/StoreProductsContext';
import { formatCurrency } from '../../utils/format';
import { createSaleAttemptTracker, isDefinitiveRejection, saleContentKey } from '../../utils/saleAttempt';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { parseSaleDate, PAYMENT_ICON, roundMoney } from '../../utils/sales';
import { newRequestId } from '../../utils/uuid';
import type { RootTabParamList } from '../../navigation/types';

type Props = BottomTabScreenProps<RootTabParamList, 'NovaVenda'>;

type CartLine = { item: StoreProduct; quantity: number };

// Cartão de crédito e de débito: ambos viram `card` na API (o débito vai à vista, 1x).
const SALE_PAYMENT_CHIPS: {
  key: string;
  method: NewSalePaymentMethod;
  kind?: 'credit' | 'debit';
  full: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { key: 'pix', method: 'pix', full: 'Pix', icon: PAYMENT_ICON.pix },
  { key: 'credit', method: 'card', kind: 'credit', full: 'Cartão de crédito', icon: 'card' },
  { key: 'debit', method: 'card', kind: 'debit', full: 'Cartão de débito', icon: 'card-outline' },
  { key: 'cash', method: 'cash', full: 'Dinheiro', icon: PAYMENT_ICON.cash },
];

const CUSTOMER_NAME_MAX = 120;
const MAX_CART_ITEMS = 50;
const SEARCH_DEBOUNCE_MS = 400;
const RESULTS_LIMIT = 5;

// Código de barras: só dígitos (8 a 14). A API também busca por nome, então o mesmo campo serve para os dois.
const BARCODE_PATTERN = /^\d{8,14}$/;
const stripLeadingZeros = (code: string) => code.replace(/^0+/, '');

export default function NewSaleScreen({ navigation }: Props) {
  const insets = useSafeAreaInsets();
  const guard = useStoreAccessGuard();
  const { findById, applyStockDelta, refresh: refreshStoreProducts } = useStoreProducts();
  const queryClient = useQueryClient();
  const { loading, run } = useSubmitting();

  const [customerName, setCustomerName] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<NewSalePaymentMethod>('pix');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [nameError, setNameError] = useState<string | null>(null);
  const [cardKind, setCardKind] = useState<'credit' | 'debit'>('credit');
  const [paymentPickerVisible, setPaymentPickerVisible] = useState(false);
  const pickerProgress = useRef(new Animated.Value(0)).current;
  function openPaymentPicker() {
    setPaymentPickerVisible(true);
    Animated.timing(pickerProgress, { toValue: 1, duration: 220, useNativeDriver: true }).start();
  }
  function closePaymentPicker() {
    Animated.timing(pickerProgress, { toValue: 0, duration: 180, useNativeDriver: true }).start(({ finished }) => {
      if (finished) setPaymentPickerVisible(false);
    });
  }
  const selectedChip =
    SALE_PAYMENT_CHIPS.find((c) => c.method === paymentMethod && (c.method !== 'card' || c.kind === cardKind)) ??
    SALE_PAYMENT_CHIPS[0];
  const [saleDate, setSaleDate] = useState('');
  const [datePickerVisible, setDatePickerVisible] = useState(false);
  const [dateError, setDateError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  // Venda recém-registrada: enquanto preenchida, mostra a confirmação.
  const [completedSale, setCompletedSale] = useState<SaleDetail | null>(null);

  // Busca de produto (nome ou código de barras): a mesma pesquisa do servidor, com debounce na digitação.
  const [productQuery, setProductQuery] = useState('');
  const [debouncedQuery, commitQuery] = useDebouncedValue(productQuery, SEARCH_DEBOUNCE_MS);
  const [lookingUp, setLookingUp] = useState(false);
  const [scannerVisible, setScannerVisible] = useState(false);

  // clientRequestId da venda: acompanha a tentativa (ver saleAttempt.ts).
  const attempt = useRef(createSaleAttemptTracker(newRequestId)).current;

  const term = debouncedQuery.trim();

  // Respostas de buscas antigas nunca se misturam (o TanStack Query já descarta pela chave).
  const searchQuery = useQuery({
    queryKey: queryKeys.storeProducts.quickSearch(term),
    queryFn: () => guard(() => listStoreProducts(1, RESULTS_LIMIT, term)),
    enabled: term.length > 0,
  });
  const results = term ? (searchQuery.data?.items ?? []) : [];
  const searching = term.length > 0 && searchQuery.isFetching;
  const searchError = searchQuery.isError ? getErrorMessage(searchQuery.error) : null;

  // Produto que a loja não tem: leva para outra tela (escolher no catálogo / só o preço), em vez de
  // mostrar produtos do catálogo aqui no meio da venda. Limpa a busca para a venda voltar limpa.
  function goToCatalog(target: { catalogProduct: CatalogProduct } | { term: string }) {
    setProductQuery('');
    commitQuery('');
    // `initial: false`: se a aba Estoque ainda não foi aberta, a lista dela entra por baixo e o "voltar" funciona.
    navigation.navigate('EstoqueStack', {
      ...('catalogProduct' in target
        ? { screen: 'QuickAddProduct' as const, params: { catalogProduct: target.catalogProduct } }
        : { screen: 'CatalogMatches' as const, params: { term: target.term } }),
      initial: false,
    });
  }

  // Estoque mais recente: a lista de produtos (atualizada por vendas e edições) vale mais que a cópia do carrinho.
  const stockOf = (line: CartLine) => findById(line.item.id)?.stock ?? line.item.stock;

  const total = roundMoney(cart.reduce((sum, line) => sum + line.item.price * line.quantity, 0));

  function addToCart(item: StoreProduct) {
    const available = findById(item.id)?.stock ?? item.stock;
    if (available <= 0) {
      Alert.alert('Sem estoque', `"${item.product.name}" está esgotado.`);
      return;
    }
    const existing = cart.find((line) => line.item.id === item.id);
    if (!existing && cart.length >= MAX_CART_ITEMS) {
      Alert.alert('Carrinho cheio', `Uma venda aceita até ${MAX_CART_ITEMS} produtos diferentes.`);
      return;
    }
    setFormError(null);
    setCart((current) =>
      existing
        ? current.map((line) =>
            line.item.id === item.id ? { ...line, quantity: Math.min(available, line.quantity + 1) } : line
          )
        : [...current, { item, quantity: 1 }]
    );
    setProductQuery('');
    commitQuery('');
  }

  function changeQuantity(line: CartLine, delta: number) {
    setFormError(null);
    setCart((current) =>
      current
        .map((entry) =>
          entry === line ? { ...entry, quantity: Math.min(stockOf(entry), entry.quantity + delta) } : entry
        )
        .filter((entry) => entry.quantity > 0)
    );
  }

  // Leitura da câmera / "ok" no teclado com um código: adiciona direto se achar exatamente esse produto.
  async function addByCode(code: string) {
    const value = code.trim();
    if (!value) return;
    if (!BARCODE_PATTERN.test(value)) {
      // Não é código de barras: deixa a busca por nome mostrar as opções.
      commitQuery(value);
      return;
    }

    setLookingUp(true);
    try {
      const page = await guard(() => listStoreProducts(1, RESULTS_LIMIT, value));
      const exact = page.items.filter(
        (item) => item.product.barCode && stripLeadingZeros(item.product.barCode) === stripLeadingZeros(value)
      );
      const match = exact.length === 1 ? exact[0] : page.items.length === 1 ? page.items[0] : null;
      if (match) {
        addToCart(match);
      } else if (page.items.length === 0) {
        // Não está na loja: se estiver no catálogo, leva para outra tela (direto ao preço quando for um
        // único produto; à lista para escolher quando houver vários); senão, avisa que não existe.
        const catalog = await guard(() => listCatalogProducts({ search: value, pageSize: 5 }));
        const found = catalog.items.filter(
          (item) => item.barCode && stripLeadingZeros(item.barCode) === stripLeadingZeros(value)
        );
        const candidate = found.length === 1 ? found[0] : catalog.items.length === 1 ? catalog.items[0] : null;
        if (candidate) goToCatalog({ catalogProduct: candidate });
        else if (catalog.items.length > 0) goToCatalog({ term: value });
        else {
          Alert.alert('Produto não encontrado', `Nenhum produto da sua loja nem do catálogo tem o código ${value}.`);
          setProductQuery('');
        }
      } else {
        // Mais de um resultado: quem escolhe é o usuário.
        setProductQuery(value);
        commitQuery(value);
      }
    } catch (error) {
      Alert.alert('Ops!', getErrorMessage(error));
    } finally {
      setLookingUp(false);
    }
  }

  function handleScanned(code: string) {
    setScannerVisible(false);
    void addByCode(code);
  }

  // Data atual do campo (DD/MM/AAAA) como Date para abrir o seletor já nela; vazio = hoje.
  function pickerValue(): Date {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(saleDate);
    return m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : new Date();
  }

  function handleDatePicked(event: DateTimePickerEvent, date?: Date) {
    setDatePickerVisible(false);
    if (event.type !== 'set' || !date) return;
    const pad = (n: number) => String(n).padStart(2, '0');
    const picked = `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
    const today = new Date();
    const isToday = date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth() && date.getDate() === today.getDate();
    setSaleDate(isToday ? '' : picked);
    setDateError(null);
  }

  function resetForm() {
    setCustomerName('');
    setPaymentMethod('pix');
    setCardKind('credit');
    setCart([]);
    setProductQuery('');
    commitQuery('');
    setNameError(null);
    setSaleDate('');
    setDateError(null);
    setFormError(null);
  }

  function handleSubmit() {
    setFormError(null);
    const name = customerName.trim();
    if (!name || name.length > CUSTOMER_NAME_MAX) {
      setNameError(`Informe o nome do cliente (até ${CUSTOMER_NAME_MAX} caracteres).`);
      return;
    }
    setNameError(null);
    const parsedDate = parseSaleDate(saleDate);
    if (parsedDate.error) {
      setDateError(parsedDate.error);
      return;
    }
    setDateError(null);
    if (cart.length === 0) {
      setFormError('Adicione ao menos um produto à venda.');
      return;
    }
    const overStock = cart.find((line) => line.quantity > stockOf(line));
    if (overStock) {
      setFormError(`Estoque insuficiente para "${overStock.item.product.name}": disponível ${stockOf(overStock)}.`);
      return;
    }

    // O app não envia preço nem status: o servidor usa o preço atual do produto e define o status pelo pagamento.
    const content: Omit<CreateSaleInput, 'clientRequestId'> = {
      customerName: name,
      paymentMethod,
      // Débito é sempre à vista; o crédito segue como o cartão já era (1x).
      ...(paymentMethod === 'card' && cardKind === 'debit' ? { installments: 1 } : {}),
      ...(parsedDate.iso ? { soldAt: parsedDate.iso } : {}),
      items: cart.map((line) => ({ storeProductId: line.item.id, quantity: line.quantity })),
    };
    const sold = content.items;

    void run(async () => {
      try {
        // Mesma venda, nova tentativa (rede/timeout/toque duplo) → mesmo id; venda diferente → id novo.
        const clientRequestId = attempt.idFor(saleContentKey(content));
        const { sale, replayed } = await guard(() => createSale({ clientRequestId, ...content }));
        attempt.reset();

        // 201: o servidor baixou o estoque agora → desconta localmente. 200 (mesma venda repetida): a baixa já
        // tinha acontecido na primeira tentativa, então recarrega o estoque em vez de descontar de novo.
        if (replayed) void refreshStoreProducts();
        else applyStockDelta(sold);

        // Finanças e Início mostram números que essa venda muda (faturamento, a receber...).
        void queryClient.invalidateQueries({ queryKey: queryKeys.sales.all() });
        void queryClient.invalidateQueries({ queryKey: queryKeys.home() });
        resetForm();
        setCompletedSale(sale);
      } catch (error) {
        // 400/404/409: o servidor recusou (nada foi gravado) e o usuário vai ajustar → id novo no reenvio.
        // Sem resposta (rede/timeout) ou 5xx: pode ter gravado → o retry reaproveita o mesmo id.
        if (isDefinitiveRejection(error)) attempt.reset();
        // 409 "Estoque insuficiente ... disponível N": o `message` já traz o N real; atualiza o estoque local.
        if (isApiError(error) && error.status === 409) void refreshStoreProducts();
        setFormError(getErrorMessage(error));
      }
    });
  }

  const showResults = term.length > 0 && !lookingUp;
  const cartTotalLabel = useMemo(() => formatCurrency(total), [total]);

  return (
    <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View className="flex-1 bg-ink-50" style={{ paddingTop: insets.top }}>
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 20, paddingBottom: 20 }}
          keyboardShouldPersistTaps="handled"
        >
          <View className="flex-row items-center justify-between mb-4">
            <Text className="text-2xl font-extrabold text-ink-900">Nova Venda</Text>
            <View className="flex-row items-center" style={{ gap: 8 }}>
              {!!saleDate && (
                <Pressable
                  onPress={() => {
                    setSaleDate('');
                    setDateError(null);
                  }}
                  disabled={loading}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Voltar a data da venda para hoje"
                  className="flex-row items-center gap-1 bg-primary-500/10 rounded-full px-2.5 py-1.5"
                >
                  <Text className="text-xs font-bold text-primary-500">{saleDate}</Text>
                  <Ionicons name="close-circle" size={14} color="#FF6B00" />
                </Pressable>
              )}
              <Pressable
                onPress={() => setDatePickerVisible(true)}
                disabled={loading}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Alterar a data da venda"
                className="w-10 h-10 rounded-full bg-white items-center justify-center"
              >
                <Ionicons name="calendar-outline" size={20} color="#FF6B00" />
              </Pressable>
            </View>
          </View>

          {/* iOS: calendário em popup (não ocupa espaço no layout). Android: diálogo nativo. */}
          {datePickerVisible && Platform.OS === 'ios' && (
            <Modal transparent animationType="fade" onRequestClose={() => setDatePickerVisible(false)}>
              <Pressable
                className="flex-1 items-center justify-center px-5"
                style={{ backgroundColor: 'rgba(0,0,0,0.35)' }}
                onPress={() => setDatePickerVisible(false)}
              >
                <Pressable className="bg-white rounded-3xl p-3 w-full" onPress={() => {}}>
                  <DateTimePicker
                    value={pickerValue()}
                    mode="date"
                    display="inline"
                    accentColor="#FF6B00"
                    themeVariant="light"
                    locale="pt-BR"
                    maximumDate={new Date()}
                    onChange={handleDatePicked}
                  />
                </Pressable>
              </Pressable>
            </Modal>
          )}
          {datePickerVisible && Platform.OS !== 'ios' && (
            <DateTimePicker value={pickerValue()} mode="date" maximumDate={new Date()} onChange={handleDatePicked} />
          )}
          {!!dateError && (
            <Text className="text-xs text-danger mb-3" accessibilityLiveRegion="polite">
              {dateError}
            </Text>
          )}

          {formError && <Banner type="error" message={formError} />}

          <Text className="text-xs font-bold text-ink-500 mb-1.5">Nome do cliente</Text>
          <TextInput
            value={customerName}
            onChangeText={(text) => {
              setCustomerName(text);
              if (nameError) setNameError(null);
            }}
            placeholder="Ex: Ana Souza"
            placeholderTextColor="#8B8FA3"
            autoCapitalize="words"
            maxLength={CUSTOMER_NAME_MAX}
            editable={!loading}
            accessibilityLabel="Nome do cliente"
            className="bg-white rounded-xl px-4 h-12 text-sm text-ink-900"
            style={{ borderWidth: 1.5, borderColor: nameError ? '#E0453F' : 'transparent' }}
          />
          {!!nameError && (
            <Text className="text-xs text-danger mt-1.5" accessibilityLiveRegion="polite">
              {nameError}
            </Text>
          )}

          <Text className="text-xs font-bold text-ink-500 mb-1.5 mt-4">Forma de pagamento</Text>
          <Pressable
            onPress={() => openPaymentPicker()}
            disabled={loading}
            accessibilityRole="button"
            accessibilityLabel={`Forma de pagamento: ${selectedChip.full}. Toque para alterar`}
            className="flex-row items-center bg-white rounded-xl px-3 h-12"
            style={{ gap: 10 }}
          >
            <Ionicons name={selectedChip.icon} size={18} color="#FF6B00" />
            <Text className="flex-1 text-sm text-ink-900">{selectedChip.full}</Text>
            <Ionicons name="chevron-down" size={18} color="#8B8FA3" />
          </Pressable>

          <Modal
            visible={paymentPickerVisible}
            transparent
            animationType="none"
            onRequestClose={() => closePaymentPicker()}
          >
            <View className="flex-1 justify-end">
              {/* O fundo escuro só faz fade; apenas a folha sobe. */}
              <Animated.View
                pointerEvents="none"
                style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(0,0,0,0.35)', opacity: pickerProgress }}
              />
              <Pressable style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }} onPress={() => closePaymentPicker()} />
              <Animated.View
                style={{
                  transform: [{ translateY: pickerProgress.interpolate({ inputRange: [0, 1], outputRange: [420, 0] }) }],
                }}
              >
              <Pressable
                className="bg-white rounded-t-3xl px-5 pt-5"
                style={{ paddingBottom: insets.bottom + 16 }}
                onPress={() => {}}
              >
                <Text className="text-base font-extrabold text-ink-900 mb-2">Forma de pagamento</Text>
                {SALE_PAYMENT_CHIPS.map(({ key, method, kind, full, icon }) => {
                  const active = method === paymentMethod && (method !== 'card' || kind === cardKind);
                  return (
                    <Pressable
                      key={key}
                      onPress={() => {
                        setPaymentMethod(method);
                        if (kind) setCardKind(kind);
                        closePaymentPicker();
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      className="flex-row items-center py-3.5"
                      style={{ gap: 12 }}
                    >
                      <Ionicons name={icon} size={20} color={active ? '#FF6B00' : '#8B8FA3'} />
                      <Text className={`flex-1 text-sm ${active ? 'font-bold text-ink-900' : 'text-ink-700'}`}>{full}</Text>
                      {active && <Ionicons name="checkmark" size={20} color="#FF6B00" />}
                    </Pressable>
                  );
                })}
              </Pressable>
              </Animated.View>
            </View>
          </Modal>

          <Text className="text-xs font-bold text-ink-500 mb-1.5 mt-4">Adicionar produto</Text>
          <View className="flex-row items-center gap-2 mb-1">
            <View className="flex-1 flex-row items-center bg-white rounded-xl px-3 h-11 gap-2">
              <Ionicons name="barcode-outline" size={18} color="#8B8FA3" />
              <TextInput
                value={productQuery}
                onChangeText={setProductQuery}
                onSubmitEditing={() => void addByCode(productQuery)}
                placeholder="Nome ou código de barras"
                placeholderTextColor="#8B8FA3"
                returnKeyType="search"
                autoCorrect={false}
                editable={!loading}
                accessibilityLabel="Buscar produto por nome ou código de barras"
                className="flex-1 text-sm text-ink-900"
              />
              {(searching || lookingUp) && <ActivityIndicator size="small" color="#FF6B00" />}
              {productQuery.length > 0 && !searching && !lookingUp && (
                <Pressable
                  onPress={() => {
                    setProductQuery('');
                    commitQuery('');
                  }}
                  hitSlop={8}
                  accessibilityLabel="Limpar busca"
                >
                  <Ionicons name="close-circle" size={18} color="#C7C9D9" />
                </Pressable>
              )}
            </View>
            <Pressable
              onPress={() => setScannerVisible(true)}
              disabled={loading}
              accessibilityRole="button"
              accessibilityLabel="Escanear código de barras"
              className="w-11 h-11 rounded-xl bg-primary-500 items-center justify-center"
            >
              <Ionicons name="barcode-outline" size={20} color="#fff" />
            </Pressable>
          </View>

          {showResults && (
            <View className="bg-white rounded-xl mt-1.5 overflow-hidden">
              {searchError ? (
                <Text className="text-xs text-ink-400 px-4 py-3">{searchError}</Text>
              ) : results.length === 0 && !searching ? (
                <Text className="text-xs text-ink-400 px-4 py-3">Nenhum produto da sua loja encontrado.</Text>
              ) : (
                results.map((item, index) => {
                  const outOfStock = item.stock <= 0;
                  return (
                    <Pressable
                      key={item.id}
                      onPress={() => addToCart(item)}
                      accessibilityRole="button"
                      accessibilityLabel={`Adicionar ${item.product.name}`}
                      className="flex-row items-center px-3 py-2.5"
                      style={[
                        index > 0 ? { borderTopWidth: 1, borderTopColor: '#F5F6FA' } : undefined,
                        outOfStock ? { opacity: 0.5 } : undefined,
                      ]}
                    >
                      <ProductImage
                        uri={item.product.productImageSm}
                        resizeMode="cover"
                        iconName="cube"
                        iconSize={16}
                        iconColor="#FF6B00"
                        style={{ width: 36, height: 36, borderRadius: 10, marginRight: 10 }}
                      />
                      <View className="flex-1 pr-2">
                        <Text className="text-sm font-semibold text-ink-900" numberOfLines={1}>
                          {item.product.name}
                        </Text>
                        <Text className="text-xs text-ink-400 mt-0.5">
                          {formatCurrency(item.price)} · {outOfStock ? 'Esgotado' : `Estoque: ${item.stock}`}
                        </Text>
                      </View>
                      <Ionicons name="add-circle" size={22} color="#FF6B00" />
                    </Pressable>
                  );
                })
              )}

              {!searching && !searchError && results.length === 0 && (
                <Pressable
                  onPress={() => goToCatalog({ term })}
                  accessibilityRole="button"
                  accessibilityLabel="Procurar no catálogo e adicionar à minha loja"
                  className="flex-row items-center px-3 py-3"
                  style={{ borderTopWidth: 1, borderTopColor: '#F5F6FA' }}
                >
                  <Ionicons name="add-circle" size={22} color="#FF6B00" />
                  <Text className="flex-1 text-sm font-semibold text-primary-600 ml-2">
                    Procurar no catálogo e adicionar
                  </Text>
                  <Ionicons name="chevron-forward" size={18} color="#C7C9D9" />
                </Pressable>
              )}
            </View>
          )}

          {cart.length === 0 ? (
            <View className="items-center py-12">
              <Ionicons name="basket-outline" size={40} color="#C7C9D9" />
              <Text className="text-sm font-semibold text-ink-500 mt-3">Carrinho vazio</Text>
              <Text className="text-xs text-ink-400 mt-1 text-center">
                Busque pelo nome ou escaneie o código de barras para adicionar produtos
              </Text>
            </View>
          ) : (
            <View className="mt-3">
              {cart.map((line) => {
                const available = stockOf(line);
                return (
                  <View key={line.item.id} className="flex-row items-center bg-white rounded-2xl p-3 mb-2.5">
                    <ProductImage
                      uri={line.item.product.productImageSm}
                      resizeMode="cover"
                      iconName="cube"
                      iconSize={20}
                      iconColor="#FF6B00"
                      style={{ width: 44, height: 44, borderRadius: 12, marginRight: 12 }}
                    />
                    <View className="flex-1 pr-2">
                      <Text className="text-sm font-bold text-ink-900" numberOfLines={1}>
                        {line.item.product.name}
                      </Text>
                      <Text className="text-xs text-ink-500 mt-0.5">
                        {formatCurrency(line.item.price)} · Estoque: {available}
                      </Text>
                    </View>
                    <View className="flex-row items-center bg-ink-50 rounded-full">
                      <StepperButton
                        kind="remove"
                        onPress={() => changeQuantity(line, -1)}
                        disabled={loading}
                        dimmed={false}
                        accessibilityLabel={`Diminuir ${line.item.product.name}`}
                      />
                      <Text className="text-sm font-bold text-ink-900 text-center" style={{ minWidth: 24, paddingHorizontal: 2 }}>
                        {line.quantity}
                      </Text>
                      <StepperButton
                        kind="add"
                        onPress={() => changeQuantity(line, 1)}
                        disabled={loading || line.quantity >= available}
                        dimmed={line.quantity >= available}
                        accessibilityLabel={`Aumentar ${line.item.product.name}`}
                      />
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </ScrollView>

        <View className="bg-white px-5 pt-3 pb-4" style={{ elevation: 8 }}>
          {cart.length > 0 && (
            <View className="flex-row items-center justify-between mb-3">
              <Text className="text-sm text-ink-500">Total da venda</Text>
              <Text className="text-xl font-extrabold text-ink-900">{cartTotalLabel}</Text>
            </View>
          )}
          <PrimaryButton label="Finalizar Venda" onPress={handleSubmit} loading={loading} />
        </View>

        <SaleSuccessModal
          sale={completedSale}
          onViewSales={() => {
            setCompletedSale(null);
            navigation.navigate('FinancasStack');
          }}
          onNewSale={() => setCompletedSale(null)}
        />

        <BarcodeScannerModal
          visible={scannerVisible}
          onClose={() => setScannerVisible(false)}
          onScanned={handleScanned}
        />
      </View>
    </KeyboardAvoidingView>
  );
}
