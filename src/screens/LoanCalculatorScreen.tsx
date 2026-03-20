import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Animated,
  StatusBar,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import { Feather } from '@expo/vector-icons';

// ─── Design tokens ─────────────────────────────────────────────────────────
const C = {
  bg: '#18191F',
  surface: '#21222A',
  border: '#2C2D3A',
  borderActive: '#C8A96E',
  gold: '#C8A96E',
  goldDim: '#9A8052',
  textPrimary: '#F2EDE6',
  textSecondary: '#7C7C8E',
  textMuted: '#52525F',
  green: '#4CAF80',
};

// ─── Fixed-rate tiers ──────────────────────────────────────────────────────
const RATE_TIERS: { months: number; label: string; rate: number }[] = [
  { months: 6,  label: '6 mo',  rate: 0.08 },
  { months: 12, label: '12 mo', rate: 0.10 },
  { months: 24, label: '24 mo', rate: 0.12 },
  { months: 36, label: '36 mo', rate: 0.14 },
];

// ─── PMT + amortization helpers ─────────────────────────────────────────────
function calcMonthly(principal: number, annualRate: number, months: number): number {
  const r = annualRate / 12;
  if (r === 0) return principal / months;
  return (principal * r * Math.pow(1 + r, months)) / (Math.pow(1 + r, months) - 1);
}

interface AmortRow {
  month: number;
  payment: number;
  principal: number;
  interest: number;
  balance: number;
}

function buildAmortization(principal: number, annualRate: number, months: number): AmortRow[] {
  const r = annualRate / 12;
  const payment = calcMonthly(principal, annualRate, months);
  const rows: AmortRow[] = [];
  let balance = principal;

  for (let m = 1; m <= months; m++) {
    const interestPaid  = balance * r;
    const principalPaid = payment - interestPaid;
    balance = Math.max(0, balance - principalPaid);
    rows.push({
      month:     m,
      payment,
      principal: principalPaid,
      interest:  interestPaid,
      balance,
    });
  }
  return rows;
}

// ─── Amount input ──────────────────────────────────────────────────────────
function AmountInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [focused, setFocused] = useState(false);
  const anim = useRef(new Animated.Value(0)).current;

  const borderColor = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [C.border, C.borderActive],
  });

  return (
    <Animated.View style={[ainput.row, { borderBottomColor: borderColor }]}>
      <Text style={[ainput.prefix, focused && ainput.prefixFocused]}>$</Text>
      <TextInput
        style={ainput.input}
        value={value}
        onChangeText={onChange}
        keyboardType="numeric"
        placeholder="Enter amount"
        placeholderTextColor={C.textMuted}
        onFocus={() => {
          setFocused(true);
          Animated.timing(anim, { toValue: 1, duration: 200, useNativeDriver: false }).start();
        }}
        onBlur={() => {
          setFocused(false);
          Animated.timing(anim, { toValue: 0, duration: 180, useNativeDriver: false }).start();
        }}
        selectionColor={C.gold}
      />
    </Animated.View>
  );
}
const ainput = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    paddingBottom: 10,
    marginBottom: 28,
  },
  prefix: {
    fontSize: 28,
    fontWeight: '300',
    color: C.textMuted,
    marginRight: 6,
    lineHeight: 38,
  },
  prefixFocused: { color: C.goldDim },
  input: {
    flex: 1,
    fontSize: 32,
    fontWeight: '300',
    color: C.textPrimary,
    letterSpacing: 0.5,
    padding: 0,
  },
});

// ─── Result row ─────────────────────────────────────────────────────────────
function ResultRow({
  label,
  value,
  accent,
  large,
}: {
  label: string;
  value: string;
  accent?: boolean;
  large?: boolean;
}) {
  return (
    <View style={rrow.wrap}>
      <Text style={rrow.label}>{label}</Text>
      <Text style={[rrow.value, accent && rrow.accent, large && rrow.large]}>{value}</Text>
    </View>
  );
}
const rrow = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#282938',
  },
  label: {
    fontSize: 12,
    color: C.textSecondary,
    letterSpacing: 0.3,
  },
  value: {
    fontSize: 14,
    fontWeight: '500',
    color: C.textPrimary,
    letterSpacing: 0.3,
  },
  accent: { color: C.gold },
  large: { fontSize: 22, fontWeight: '300', letterSpacing: 0.5 },
});

// ─── LoanCalculatorScreen ──────────────────────────────────────────────────
const SUGGESTED_RATES: Record<number, string> = {
  6: '8', 12: '10', 24: '12', 36: '14',
};

export default function LoanCalculatorScreen() {
  const [amount, setAmount] = useState('');
  const [selectedMonths, setSelectedMonths] = useState(12);
  const [rateInput, setRateInput] = useState('10');
  const [showSchedule, setShowSchedule] = useState(false);

  // Entrance animation
  const fadeIn = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fadeIn, { toValue: 1, duration: 500, useNativeDriver: true }).start();
  }, []);

  // Pre-fill suggested rate on duration change
  useEffect(() => {
    setRateInput(SUGGESTED_RATES[selectedMonths] ?? '10');
  }, [selectedMonths]);

  const principal  = parseFloat(amount.replace(/,/g, '')) || 0;
  const annualRate = (parseFloat(rateInput) || 0) / 100;
  const hasResult  = principal > 0 && annualRate > 0;

  const monthly  = hasResult ? calcMonthly(principal, annualRate, selectedMonths) : 0;
  const total    = monthly * selectedMonths;
  const interest = total - principal;
  const schedule = hasResult && showSchedule
    ? buildAmortization(principal, annualRate, selectedMonths)
    : [];

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />
      <Animated.ScrollView
        style={{ opacity: fadeIn }}
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Page header */}
        <View style={styles.pageHeader}>
          <Text style={styles.pageTitle}>Loan Calculator</Text>
          <Text style={styles.pageSubtitle}>Amortizing loan calculator</Text>
        </View>

        {/* Amount */}
        <View style={styles.block}>
          <Text style={styles.sectionLabel}>LOAN AMOUNT</Text>
          <AmountInput value={amount} onChange={setAmount} />
        </View>

        {/* Duration */}
        <View style={styles.block}>
          <Text style={styles.sectionLabel}>LOAN TERM</Text>
          <View style={styles.tierRow}>
            {RATE_TIERS.map((tier) => (
              <TouchableOpacity
                key={tier.months}
                style={[styles.tier, selectedMonths === tier.months && styles.tierActive]}
                onPress={() => setSelectedMonths(tier.months)}
                activeOpacity={0.7}
              >
                <Text style={[styles.tierMonths, selectedMonths === tier.months && styles.tierMonthsActive]}>
                  {tier.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Interest rate input */}
        <View style={styles.block}>
          <Text style={styles.sectionLabel}>ANNUAL INTEREST RATE</Text>
          <View style={styles.rateRow}>
            <TextInput
              style={styles.rateInput}
              value={rateInput}
              onChangeText={setRateInput}
              keyboardType="decimal-pad"
              placeholder="e.g. 10"
              placeholderTextColor={C.textMuted}
              selectionColor={C.gold}
            />
            <Text style={styles.rateUnit}>% p.a.</Text>
          </View>
          <Text style={styles.rateHint}>
            Suggested for {selectedMonths}mo: {SUGGESTED_RATES[selectedMonths]}%
          </Text>
        </View>

        {/* Results */}
        {hasResult && (
          <>
            {/* Summary card */}
            <View style={styles.resultCard}>
              <View style={styles.resultCardHeader}>
                <View style={styles.resultDot} />
                <Text style={styles.resultCardTitle}>CALCULATION RESULT</Text>
              </View>

              <View style={styles.resultHero}>
                <Text style={styles.resultHeroLabel}>MONTHLY PAYMENT</Text>
                <Text style={styles.resultHeroValue}>${monthly.toFixed(2)}</Text>
                <View style={styles.resultHeroMeta}>
                  <Feather name="lock" size={10} color={C.goldDim} />
                  <Text style={styles.resultHeroMetaText}>
                    {selectedMonths} months at {rateInput}% p.a.
                  </Text>
                </View>
              </View>

              <View style={styles.resultCardDivider} />

              <ResultRow label="Principal"        value={`$${principal.toLocaleString()}`} />
              <ResultRow label="Total Interest"   value={`$${interest.toFixed(2)}`}  accent />
              <ResultRow label="Total Repayment"  value={`$${total.toFixed(2)}`} />
              <ResultRow label="Interest Rate"    value={`${rateInput}% p.a.`} />

              {/* Cost efficiency indicator */}
              <View style={styles.interestBar}>
                <Text style={styles.interestBarLabel}>
                  Interest cost: {((interest / total) * 100).toFixed(1)}% of total repayment
                </Text>
                <View style={styles.interestBarTrack}>
                  <View
                    style={[
                      styles.interestBarFill,
                      { width: `${Math.min((interest / total) * 100, 100)}%` as any },
                    ]}
                  />
                </View>
              </View>
            </View>

            {/* Amortization schedule toggle */}
            <TouchableOpacity
              style={styles.scheduleToggle}
              onPress={() => setShowSchedule((v) => !v)}
              activeOpacity={0.7}
            >
              <Text style={styles.scheduleToggleText}>
                {showSchedule ? 'HIDE' : 'VIEW'} AMORTIZATION SCHEDULE
              </Text>
              <Feather
                name={showSchedule ? 'chevron-up' : 'chevron-down'}
                size={14}
                color={C.gold}
              />
            </TouchableOpacity>

            {/* Schedule table */}
            {showSchedule && (
              <View style={styles.scheduleTable}>
                {/* Table header */}
                <View style={[styles.scheduleRow, styles.scheduleHeader]}>
                  {['MO', 'PAYMENT', 'PRINCIPAL', 'INTEREST', 'BALANCE'].map((h) => (
                    <Text key={h} style={[styles.scheduleCell, styles.scheduleHeaderText, h === 'MO' && { flex: 0.5 }]}>
                      {h}
                    </Text>
                  ))}
                </View>
                {schedule.map((row) => (
                  <View key={row.month} style={styles.scheduleRow}>
                    <Text style={[styles.scheduleCell, styles.scheduleCellMuted, { flex: 0.5 }]}>
                      {row.month}
                    </Text>
                    <Text style={styles.scheduleCell}>${row.payment.toFixed(0)}</Text>
                    <Text style={[styles.scheduleCell, { color: C.green ?? C.textPrimary }]}>
                      ${row.principal.toFixed(0)}
                    </Text>
                    <Text style={[styles.scheduleCell, { color: C.gold }]}>
                      ${row.interest.toFixed(0)}
                    </Text>
                    <Text style={[styles.scheduleCell, styles.scheduleCellMuted]}>
                      ${row.balance.toFixed(0)}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </>
        )}

        {/* Placeholder when empty */}
        {!hasResult && (
          <View style={styles.placeholder}>
            <Feather name="percent" size={28} color={C.textMuted} />
            <Text style={styles.placeholderText}>Enter an amount to calculate</Text>
          </View>
        )}
      </Animated.ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  scroll: {
    paddingHorizontal: 24,
    paddingBottom: 40,
  },
  pageHeader: {
    paddingTop: Platform.OS === 'ios' ? 60 : 44,
    paddingBottom: 28,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
    marginBottom: 28,
  },
  pageTitle: {
    fontSize: 26,
    fontWeight: '300',
    color: C.textPrimary,
    letterSpacing: 0.3,
    marginBottom: 4,
  },
  pageSubtitle: {
    fontSize: 12,
    color: C.textSecondary,
    letterSpacing: 0.3,
  },
  block: { marginBottom: 28 },
  sectionLabel: {
    fontSize: 9,
    letterSpacing: 2.5,
    color: C.textMuted,
    fontWeight: '700',
    marginBottom: 16,
  },
  // Tier selector
  tierRow: {
    flexDirection: 'row',
    gap: 8,
  },
  tier: {
    flex: 1,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 2,
    alignItems: 'center',
    backgroundColor: C.surface,
  },
  tierActive: {
    borderColor: C.gold,
    backgroundColor: '#2A2216',
  },
  tierMonths: {
    fontSize: 13,
    fontWeight: '600',
    color: C.textSecondary,
    letterSpacing: 0.3,
  },
  tierMonthsActive: { color: C.gold },
  // Rate input
  rateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: C.border,
    paddingBottom: 10,
    marginBottom: 6,
  },
  rateInput: {
    flex: 1,
    fontSize: 26,
    fontWeight: '300',
    color: C.textPrimary,
    letterSpacing: 0.5,
    padding: 0,
  },
  rateUnit: {
    fontSize: 14,
    fontWeight: '500',
    color: C.goldDim,
    letterSpacing: 0.5,
    marginLeft: 6,
  },
  rateHint: {
    fontSize: 10,
    color: C.textMuted,
    letterSpacing: 0.3,
  },
  // Result card
  resultCard: {
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 2,
    padding: 20,
    marginBottom: 12,
  },
  resultCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
  },
  resultDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: C.gold,
    marginRight: 8,
  },
  resultCardTitle: {
    fontSize: 9,
    letterSpacing: 2,
    color: C.goldDim,
    fontWeight: '700',
  },
  resultHero: {
    alignItems: 'center',
    paddingBottom: 20,
  },
  resultHeroLabel: {
    fontSize: 9,
    letterSpacing: 2.5,
    color: C.textMuted,
    fontWeight: '600',
    marginBottom: 8,
  },
  resultHeroValue: {
    fontSize: 44,
    fontWeight: '300',
    color: C.textPrimary,
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  resultHeroMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  resultHeroMetaText: {
    fontSize: 10,
    color: C.goldDim,
    letterSpacing: 0.5,
  },
  resultCardDivider: {
    height: 1,
    backgroundColor: C.border,
    marginBottom: 0,
  },
  // Interest cost bar
  interestBar: {
    marginTop: 16,
  },
  interestBarLabel: {
    fontSize: 10,
    color: C.textMuted,
    letterSpacing: 0.3,
    marginBottom: 8,
  },
  interestBarTrack: {
    height: 2,
    backgroundColor: C.border,
    borderRadius: 1,
    overflow: 'hidden',
  },
  interestBarFill: {
    height: '100%',
    backgroundColor: C.gold,
    borderRadius: 1,
  },
  // Schedule
  scheduleToggle: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 2,
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginBottom: 10,
    backgroundColor: C.surface,
  },
  scheduleToggleText: {
    fontSize: 10,
    letterSpacing: 2,
    color: C.gold,
    fontWeight: '700',
  },
  scheduleTable: {
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 2,
    overflow: 'hidden',
    marginBottom: 12,
  },
  scheduleRow: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#272830',
  },
  scheduleHeader: {
    backgroundColor: '#1E1F28',
  },
  scheduleHeaderText: {
    fontSize: 8,
    letterSpacing: 1.5,
    color: C.textMuted,
    fontWeight: '700',
  },
  scheduleCell: {
    flex: 1,
    fontSize: 11,
    color: C.textPrimary,
    letterSpacing: 0.2,
  },
  scheduleCellMuted: {
    color: C.textSecondary,
  },
  // Placeholder
  placeholder: {
    alignItems: 'center',
    paddingVertical: 64,
    borderWidth: 1,
    borderColor: C.border,
    borderStyle: 'dashed',
    borderRadius: 2,
  },
  placeholderText: {
    fontSize: 13,
    color: C.textMuted,
    marginTop: 12,
    letterSpacing: 0.3,
  },
});
