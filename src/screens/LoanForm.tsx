import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  ScrollView, Alert, ActivityIndicator, StatusBar,
  Animated, Platform, KeyboardAvoidingView,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { supabase } from '../lib/supabaseClient';

// ─── Design tokens ────────────────────────────────────────────────────────────
const C = {
  bg: '#18191F', surface: '#21222A', border: '#2C2D3A',
  borderActive: '#C8A96E', gold: '#C8A96E', goldDim: '#9A8052',
  textPrimary: '#F2EDE6', textSecondary: '#7C7C8E', textMuted: '#52525F',
  green: '#4CAF80', greenBg: '#182A20', blue: '#6B9FD4', blueBg: '#182230',
  purple: '#9B7FD4', purpleBg: '#1E1A2E',
  error: '#E05252',
};

type LoanType = 'short_term' | 'annual' | 'installment';

// ─── Date helpers ─────────────────────────────────────────────────────────────
function localDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function todayStr(): string { return localDateStr(new Date()); }
function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return localDateStr(d);
}
function addMonths(dateStr: string, n: number): string {
  const d = new Date(dateStr + 'T00:00:00');
  d.setMonth(d.getMonth() + n);
  return localDateStr(d);
}
function fmtDate(s: string): string {
  try { return new Date(s + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); }
  catch { return s; }
}

const PURPOSES = ['Personal', 'Business', 'Medical', 'Education', 'Home', 'Vehicle'];
const SHORT_DAY_PICKS = [1, 3, 7, 14, 30];

// ─── Reusable label ───────────────────────────────────────────────────────────
function Label({ children }: { children: string }) {
  return <Text style={ls.label}>{children}</Text>;
}
const ls = StyleSheet.create({
  label: { fontSize: 9, letterSpacing: 2.5, color: C.textMuted, fontWeight: '700', marginBottom: 12 },
});

// ─── Animated underline input ─────────────────────────────────────────────────
function LineInput({ value, onChange, placeholder, numeric, prefix, suffix, large, error }: {
  value: string; onChange: (v: string) => void; placeholder?: string;
  numeric?: boolean; prefix?: string; suffix?: string; large?: boolean; error?: string;
}) {
  const anim = useRef(new Animated.Value(0)).current;
  const border = anim.interpolate({ inputRange: [0,1], outputRange: [C.border, C.borderActive] });
  return (
    <View style={{ marginBottom: error ? 6 : 20 }}>
      <Animated.View style={[li.row, { borderBottomColor: border }]}>
        {prefix ? <Text style={[li.affix, { fontSize: large ? 28 : 18 }]}>{prefix}</Text> : null}
        <TextInput
          style={[li.input, large && li.large]}
          value={value} onChangeText={onChange} placeholder={placeholder}
          placeholderTextColor={C.textMuted}
          keyboardType={numeric ? 'decimal-pad' : 'default'}
          onFocus={() => Animated.timing(anim, { toValue: 1, duration: 200, useNativeDriver: false }).start()}
          onBlur={() => Animated.timing(anim, { toValue: 0, duration: 180, useNativeDriver: false }).start()}
          selectionColor={C.gold}
        />
        {suffix ? <Text style={li.suffix}>{suffix}</Text> : null}
      </Animated.View>
      {error ? <Text style={li.error}>{error}</Text> : null}
    </View>
  );
}
const li = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, paddingBottom: 10 },
  affix: { color: C.textMuted, marginRight: 4, fontWeight: '300' },
  input: { flex: 1, fontSize: 16, color: C.textPrimary, letterSpacing: 0.3, padding: 0 },
  large: { fontSize: 30, fontWeight: '300', letterSpacing: 0.5 },
  suffix: { fontSize: 14, color: C.goldDim, fontWeight: '500', marginLeft: 6 },
  error: { marginTop: 4, fontSize: 11, color: C.error, letterSpacing: 0.2 },
});

// ─── LoanFormScreen ───────────────────────────────────────────────────────────
export default function LoanFormScreen() {
  const [loanType,    setLoanType]    = useState<LoanType>('annual');
  const [borrower,    setBorrower]    = useState('');
  const [amount,      setAmount]      = useState('');
  const [purpose,     setPurpose]     = useState('');
  const [rateInput,   setRateInput]   = useState('5');
  const [durationDays,setDurationDays]= useState(7);
  const [customDays,  setCustomDays]  = useState('');
  const [startDate,   setStartDate]   = useState(todayStr());
  const [notes,       setNotes]       = useState('');
  const [instPeriod,  setInstPeriod]  = useState<'daily'|'monthly'>('monthly');
  const [instCount,   setInstCount]   = useState('12');
  const [loading,  setLoading]  = useState(false);
  const [submitted,setSubmitted]= useState(false);
  const [errors,   setErrors]   = useState<Record<string, string>>({});

  const fadeIn = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fadeIn, { toValue: 1, duration: 400, useNativeDriver: true }).start();
  }, []);

  useEffect(() => {
    if (submitted) {
      const t = setTimeout(() => {
        setLoanType('annual'); setBorrower(''); setAmount(''); setPurpose('');
        setRateInput('5'); setDurationDays(7); setCustomDays(''); setStartDate(todayStr());
        setNotes(''); setInstPeriod('monthly'); setInstCount('12'); setSubmitted(false);
      }, 3000);
      return () => clearTimeout(t);
    }
  }, [submitted]);

  // ── Derived values ────────────────────────────────────────────────────────
  const principal   = parseFloat(amount) || 0;
  const monthlyRate = (parseFloat(rateInput) || 0) / 100;

  // Short-term
  const dailyInterest   = principal * monthlyRate / 30;
  const stTotalInterest = dailyInterest * durationDays;
  const dueDate         = startDate ? addDays(startDate, durationDays) : '';

  // Annual
  const monthlyInterest = principal * monthlyRate;

  // Installment
  const instPeriods       = parseInt(instCount) || 0;
  const ratePerPeriod     = instPeriod === 'monthly' ? monthlyRate : monthlyRate / 30;
  const instTotalInterest = principal * ratePerPeriod * instPeriods;
  const installmentAmt    = instPeriods > 0 ? (principal + instTotalInterest) / instPeriods : 0;
  const instEndDate       = startDate && instPeriods > 0
    ? (instPeriod === 'monthly' ? addMonths(startDate, instPeriods) : addDays(startDate, instPeriods))
    : '';

  // Schedule preview (show first 5 and last)
  const schedulePreview = (() => {
    if (!startDate || instPeriods <= 0 || installmentAmt <= 0) return [];
    const all = Array.from({ length: instPeriods }, (_, i) => {
      const n   = i + 1;
      const due = instPeriod === 'monthly' ? addMonths(startDate, n) : addDays(startDate, n);
      return { n, due, amt: installmentAmt };
    });
    if (all.length <= 7) return all;
    return [...all.slice(0, 5), { n: -1, due: '', amt: 0 }, all[all.length - 1]];
  })();

  // ── Validation ────────────────────────────────────────────────────────────
  function validate() {
    const e: Record<string, string> = {};
    if (!borrower.trim())            e.borrower  = 'Borrower name is required';
    if (!principal || principal <= 0) e.amount   = 'Enter a valid amount';
    if (principal > 1_000_000)       e.amount    = 'Maximum $1,000,000';
    if (!purpose)                    e.purpose   = 'Select a purpose';
    const r = parseFloat(rateInput);
    if (!rateInput || isNaN(r) || r <= 0) e.rate = 'Enter a valid rate';
    if (r > 200)                     e.rate      = 'Rate seems too high';
    if (loanType === 'short_term' && durationDays < 1) e.duration = 'Enter duration in days';
    if (loanType === 'installment') {
      if (instPeriods < 1)   e.instCount = 'Enter number of installments';
      if (instPeriods > 3650) e.instCount = 'Too many periods';
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  // ── Submit ────────────────────────────────────────────────────────────────
  async function handleSubmit() {
    if (!validate()) return;
    setLoading(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { Alert.alert('Session expired', 'Please sign in again.'); setLoading(false); return; }

    const base = {
      user_id:              user.id,
      loan_type:            loanType,
      borrower_name:        borrower.trim(),
      amount:               principal,
      purpose,
      interest_rate:        monthlyRate,
      outstanding_principal: principal,
      start_date:           startDate || todayStr(),
      notes:                notes.trim() || null,
      status:               'active',
    };

    let payload: any = base;
    if (loanType === 'short_term') {
      payload = { ...base, due_date: dueDate };
    } else if (loanType === 'installment') {
      payload = {
        ...base,
        installment_period:  instPeriod,
        installment_count:   instPeriods,
        installment_amount:  installmentAmt,
        installments_paid:   0,
        due_date:            instEndDate || null,
      };
    }

    const { error } = await supabase.from('loans').insert([payload]);
    if (error) { Alert.alert('Failed to save', error.message); }
    else { setSubmitted(true); }
    setLoading(false);
  }

  // ── Success screen ────────────────────────────────────────────────────────
  if (submitted) {
    return (
      <View style={s.root}>
        <StatusBar barStyle="light-content" />
        <View style={s.successWrap}>
          <View style={s.successIcon}>
            <Feather name="check" size={28} color={C.green} />
          </View>
          <Text style={s.successTitle}>Loan Recorded</Text>
          <Text style={s.successBody}>
            {loanType === 'short_term'
              ? `$${principal.toLocaleString()} short-term loan for ${borrower} is now active.`
              : loanType === 'installment'
              ? `$${principal.toLocaleString()} installment loan for ${borrower}.\n${instPeriods} payments of $${installmentAmt.toFixed(2)}/${instPeriod === 'monthly' ? 'mo' : 'day'}`
              : `$${principal.toLocaleString()} annual loan for ${borrower}.\nMonthly interest: $${monthlyInterest.toFixed(2)}`}
          </Text>
        </View>
      </View>
    );
  }

  // ── Form ──────────────────────────────────────────────────────────────────
  return (
    <KeyboardAvoidingView style={s.root} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <StatusBar barStyle="light-content" />
      <Animated.ScrollView
        style={{ opacity: fadeIn }}
        contentContainerStyle={s.scroll}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Header */}
        <View style={s.header}>
          <Text style={s.headerTitle}>New Loan</Text>
          <Text style={s.headerSub}>Record a loan you are giving out</Text>
        </View>

        {/* ── Loan type toggle ─────────────────────────────────────────── */}
        <View style={s.block}>
          <Label>LOAN TYPE</Label>
          <View style={s.typeRow}>
            <TouchableOpacity style={[s.typeBtn, loanType === 'short_term' && s.typeBtnActive]}
              onPress={() => setLoanType('short_term')} activeOpacity={0.7}>
              <Feather name="clock" size={13} color={loanType === 'short_term' ? C.gold : C.textSecondary} />
              <Text style={[s.typeBtnText, loanType === 'short_term' && s.typeBtnTextActive]}>Short-term</Text>
              <Text style={[s.typeBtnSub, loanType === 'short_term' && { color: C.goldDim }]}>Days based</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.typeBtn, loanType === 'annual' && s.typeBtnActive]}
              onPress={() => setLoanType('annual')} activeOpacity={0.7}>
              <Feather name="calendar" size={13} color={loanType === 'annual' ? C.gold : C.textSecondary} />
              <Text style={[s.typeBtnText, loanType === 'annual' && s.typeBtnTextActive]}>Annual</Text>
              <Text style={[s.typeBtnSub, loanType === 'annual' && { color: C.goldDim }]}>Monthly interest</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[s.typeBtn, loanType === 'installment' && s.typeBtnActive]}
              onPress={() => setLoanType('installment')} activeOpacity={0.7}>
              <Feather name="grid" size={13} color={loanType === 'installment' ? C.gold : C.textSecondary} />
              <Text style={[s.typeBtnText, loanType === 'installment' && s.typeBtnTextActive]}>Installment</Text>
              <Text style={[s.typeBtnSub, loanType === 'installment' && { color: C.goldDim }]}>Fixed payments</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* ── Borrower name ─────────────────────────────────────────────── */}
        <View style={s.block}>
          <Label>BORROWER NAME</Label>
          <LineInput value={borrower} onChange={setBorrower} placeholder="Full name" error={errors.borrower} />
        </View>

        {/* ── Amount ────────────────────────────────────────────────────── */}
        <View style={s.block}>
          <Label>LOAN AMOUNT</Label>
          <LineInput value={amount} onChange={setAmount} placeholder="0.00" numeric prefix="$" large error={errors.amount} />
        </View>

        {/* ── Purpose ───────────────────────────────────────────────────── */}
        <View style={s.block}>
          <Label>PURPOSE</Label>
          {errors.purpose ? <Text style={s.fieldErr}>{errors.purpose}</Text> : null}
          <View style={s.chipGrid}>
            {PURPOSES.map((p) => (
              <TouchableOpacity key={p} style={[s.chip, purpose === p && s.chipOn]} onPress={() => setPurpose(p)} activeOpacity={0.7}>
                <Text style={[s.chipTxt, purpose === p && s.chipTxtOn]}>{p}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* ── Short-term: duration + start ──────────────────────────────── */}
        {loanType === 'short_term' && (
          <>
            <View style={s.block}>
              <Label>DURATION (DAYS)</Label>
              <View style={s.dayPicks}>
                {SHORT_DAY_PICKS.map((d) => (
                  <TouchableOpacity key={d} style={[s.dayPill, durationDays === d && !customDays && s.dayPillOn]}
                    onPress={() => { setDurationDays(d); setCustomDays(''); }} activeOpacity={0.7}>
                    <Text style={[s.dayPillTxt, durationDays === d && !customDays && s.dayPillTxtOn]}>{d}d</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={s.customDayRow}>
                <TextInput
                  style={s.customDayInput}
                  value={customDays}
                  onChangeText={(v) => { setCustomDays(v); const n = parseInt(v); if (!isNaN(n) && n > 0) setDurationDays(n); }}
                  placeholder="Custom days" placeholderTextColor={C.textMuted}
                  keyboardType="number-pad" selectionColor={C.gold}
                />
                <Text style={s.customDaySuffix}>days</Text>
              </View>
              {errors.duration ? <Text style={s.fieldErr}>{errors.duration}</Text> : null}
            </View>
            <View style={s.block}>
              <Label>START DATE</Label>
              <LineInput value={startDate} onChange={setStartDate} placeholder="YYYY-MM-DD" />
              {dueDate ? <Text style={s.hint}>Due: {fmtDate(dueDate)}</Text> : null}
            </View>
          </>
        )}

        {/* ── Annual: start date ────────────────────────────────────────── */}
        {loanType === 'annual' && (
          <View style={s.block}>
            <Label>START DATE</Label>
            <LineInput value={startDate} onChange={setStartDate} placeholder="YYYY-MM-DD" />
            <Text style={s.hint}>Interest collected monthly until principal is fully returned</Text>
          </View>
        )}

        {/* ── Installment: period + count + start ──────────────────────── */}
        {loanType === 'installment' && (
          <>
            <View style={s.block}>
              <Label>PAYMENT PERIOD</Label>
              <View style={s.typeRow}>
                <TouchableOpacity style={[s.typeBtn, instPeriod === 'monthly' && s.typeBtnActive]}
                  onPress={() => setInstPeriod('monthly')} activeOpacity={0.7}>
                  <Feather name="calendar" size={13} color={instPeriod === 'monthly' ? C.gold : C.textSecondary} />
                  <Text style={[s.typeBtnText, instPeriod === 'monthly' && s.typeBtnTextActive]}>Monthly</Text>
                  <Text style={[s.typeBtnSub, instPeriod === 'monthly' && { color: C.goldDim }]}>Pay each month</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[s.typeBtn, instPeriod === 'daily' && s.typeBtnActive]}
                  onPress={() => setInstPeriod('daily')} activeOpacity={0.7}>
                  <Feather name="sun" size={13} color={instPeriod === 'daily' ? C.gold : C.textSecondary} />
                  <Text style={[s.typeBtnText, instPeriod === 'daily' && s.typeBtnTextActive]}>Daily</Text>
                  <Text style={[s.typeBtnSub, instPeriod === 'daily' && { color: C.goldDim }]}>Pay each day</Text>
                </TouchableOpacity>
              </View>
            </View>
            <View style={s.block}>
              <Label>NUMBER OF {instPeriod === 'monthly' ? 'MONTHS' : 'DAYS'}</Label>
              <LineInput
                value={instCount} onChange={setInstCount} placeholder="12" numeric
                suffix={instPeriod === 'monthly' ? 'months' : 'days'}
                error={errors.instCount}
              />
            </View>
            <View style={s.block}>
              <Label>START DATE</Label>
              <LineInput value={startDate} onChange={setStartDate} placeholder="YYYY-MM-DD" />
              {instEndDate ? <Text style={s.hint}>Final payment: {fmtDate(instEndDate)}</Text> : null}
            </View>
          </>
        )}

        {/* ── Monthly interest rate ─────────────────────────────────────── */}
        <View style={s.block}>
          <Label>MONTHLY INTEREST RATE</Label>
          <LineInput
            value={rateInput} onChange={setRateInput}
            placeholder="5" numeric suffix="% / mo"
            error={errors.rate}
          />
          {!errors.rate && (
            <Text style={s.hint}>
              {loanType === 'short_term'
                ? `Daily: $${dailyInterest.toFixed(4)}/day`
                : loanType === 'installment'
                ? `Per period: $${(principal * ratePerPeriod).toFixed(2)} interest`
                : `Monthly: $${monthlyInterest.toFixed(2)}/mo`}
            </Text>
          )}
        </View>

        {/* ── Notes ────────────────────────────────────────────────────── */}
        <View style={s.block}>
          <Label>NOTES (OPTIONAL)</Label>
          <TextInput
            style={s.notesInput}
            value={notes} onChangeText={setNotes}
            placeholder="Any additional notes..."
            placeholderTextColor={C.textMuted}
            multiline numberOfLines={3}
            selectionColor={C.gold}
          />
        </View>

        {/* ── Preview card ──────────────────────────────────────────────── */}
        {principal > 0 && monthlyRate > 0 && (
          <View style={s.preview}>
            <View style={s.previewHeader}>
              <View style={s.dot} />
              <Text style={s.previewTitle}>PREVIEW</Text>
              <View style={[s.typePill,
                loanType === 'short_term' ? s.typePillBlue
                : loanType === 'installment' ? s.typePillPurple
                : s.typePillGold]}>
                <Text style={[s.typePillTxt, {
                  color: loanType === 'short_term' ? C.blue
                    : loanType === 'installment' ? C.purple
                    : C.gold,
                }]}>
                  {loanType === 'short_term' ? 'SHORT-TERM' : loanType === 'installment' ? 'INSTALLMENT' : 'ANNUAL'}
                </Text>
              </View>
            </View>

            {/* Short-term preview */}
            {loanType === 'short_term' && (
              <>
                <View style={s.previewBig}>
                  <Text style={s.previewBigLabel}>TOTAL INTEREST ({durationDays}d)</Text>
                  <Text style={s.previewBigVal}>${stTotalInterest.toFixed(2)}</Text>
                </View>
                <View style={s.previewDivider} />
                <View style={s.previewRow}>
                  <View style={s.previewCell}>
                    <Text style={s.previewCellLbl}>PRINCIPAL</Text>
                    <Text style={s.previewCellVal}>${principal.toLocaleString()}</Text>
                  </View>
                  <View style={s.previewCell}>
                    <Text style={s.previewCellLbl}>DAILY INTEREST</Text>
                    <Text style={[s.previewCellVal, { color: C.gold }]}>${dailyInterest.toFixed(4)}</Text>
                  </View>
                  <View style={s.previewCell}>
                    <Text style={s.previewCellLbl}>TOTAL REPAY</Text>
                    <Text style={s.previewCellVal}>${(principal + stTotalInterest).toFixed(2)}</Text>
                  </View>
                  {dueDate ? (
                    <View style={s.previewCell}>
                      <Text style={s.previewCellLbl}>DUE DATE</Text>
                      <Text style={s.previewCellVal}>{fmtDate(dueDate)}</Text>
                    </View>
                  ) : null}
                </View>
              </>
            )}

            {/* Annual preview */}
            {loanType === 'annual' && (
              <>
                <View style={s.previewBig}>
                  <Text style={s.previewBigLabel}>MONTHLY INTEREST</Text>
                  <Text style={s.previewBigVal}>${monthlyInterest.toFixed(2)}</Text>
                </View>
                <View style={s.previewDivider} />
                <View style={s.previewRow}>
                  <View style={s.previewCell}>
                    <Text style={s.previewCellLbl}>PRINCIPAL</Text>
                    <Text style={s.previewCellVal}>${principal.toLocaleString()}</Text>
                  </View>
                  <View style={s.previewCell}>
                    <Text style={s.previewCellLbl}>RATE</Text>
                    <Text style={[s.previewCellVal, { color: C.gold }]}>{rateInput}% / mo</Text>
                  </View>
                  <View style={s.previewCell}>
                    <Text style={s.previewCellLbl}>MONTHLY INT.</Text>
                    <Text style={[s.previewCellVal, { color: C.gold }]}>${monthlyInterest.toFixed(2)}</Text>
                  </View>
                  <View style={s.previewCell}>
                    <Text style={s.previewCellLbl}>YEARLY INT.</Text>
                    <Text style={s.previewCellVal}>${(monthlyInterest * 12).toFixed(2)}</Text>
                  </View>
                </View>
              </>
            )}

            {/* Installment preview */}
            {loanType === 'installment' && instPeriods > 0 && (
              <>
                <View style={s.previewBig}>
                  <Text style={s.previewBigLabel}>EACH INSTALLMENT</Text>
                  <Text style={s.previewBigVal}>${installmentAmt.toFixed(2)}</Text>
                  <Text style={s.previewBigSub}>per {instPeriod === 'monthly' ? 'month' : 'day'}</Text>
                </View>
                <View style={s.previewDivider} />
                <View style={s.previewRow}>
                  <View style={s.previewCell}>
                    <Text style={s.previewCellLbl}>PERIODS</Text>
                    <Text style={s.previewCellVal}>{instPeriods} {instPeriod === 'monthly' ? 'mo' : 'd'}</Text>
                  </View>
                  <View style={s.previewCell}>
                    <Text style={s.previewCellLbl}>TOTAL INTEREST</Text>
                    <Text style={[s.previewCellVal, { color: C.gold }]}>${instTotalInterest.toFixed(2)}</Text>
                  </View>
                  <View style={s.previewCell}>
                    <Text style={s.previewCellLbl}>TOTAL REPAY</Text>
                    <Text style={s.previewCellVal}>${(principal + instTotalInterest).toFixed(2)}</Text>
                  </View>
                  <View style={s.previewCell}>
                    <Text style={s.previewCellLbl}>RATE/PERIOD</Text>
                    <Text style={s.previewCellVal}>{(ratePerPeriod * 100).toFixed(3)}%</Text>
                  </View>
                </View>

                {/* Schedule preview */}
                {schedulePreview.length > 0 && (
                  <View style={s.schedPreview}>
                    <Text style={s.schedPreviewTitle}>PAYMENT SCHEDULE</Text>
                    {schedulePreview.map((item, idx) => (
                      item.n === -1 ? (
                        <Text key="dots" style={s.schedDots}>· · ·</Text>
                      ) : (
                        <View key={item.n} style={[s.schedRow, idx === 0 && { borderTopWidth: 0 }]}>
                          <Text style={s.schedRowNum}>#{item.n}</Text>
                          <Text style={s.schedRowDate}>{fmtDate(item.due)}</Text>
                          <Text style={[s.schedRowAmt, { color: C.gold }]}>${item.amt.toFixed(2)}</Text>
                        </View>
                      )
                    ))}
                  </View>
                )}
              </>
            )}
          </View>
        )}

        {/* ── Submit button ──────────────────────────────────────────────── */}
        <TouchableOpacity style={[s.btn, loading && s.btnOff]} onPress={handleSubmit} disabled={loading} activeOpacity={0.82}>
          {loading
            ? <ActivityIndicator color={C.bg} size="small" />
            : <><Feather name="save" size={14} color={C.bg} /><Text style={s.btnTxt}>RECORD LOAN</Text></>}
        </TouchableOpacity>

        <Text style={s.legal}>
          This record is for tracking purposes. Interest terms are as agreed with the borrower.
        </Text>
      </Animated.ScrollView>
    </KeyboardAvoidingView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  scroll: { paddingHorizontal: 24, paddingBottom: 48 },
  header: {
    paddingTop: Platform.OS === 'ios' ? 60 : 44,
    paddingBottom: 24, borderBottomWidth: 1, borderBottomColor: C.border, marginBottom: 28,
  },
  headerTitle: { fontSize: 26, fontWeight: '300', color: C.textPrimary, letterSpacing: 0.3, marginBottom: 4 },
  headerSub: { fontSize: 12, color: C.textSecondary, letterSpacing: 0.3 },
  block: { marginBottom: 24 },
  fieldErr: { fontSize: 11, color: C.error, marginBottom: 8, letterSpacing: 0.2 },
  hint: { fontSize: 10, color: C.textMuted, letterSpacing: 0.3, marginTop: 6 },
  // Type toggle
  typeRow: { flexDirection: 'row', gap: 8 },
  typeBtn: {
    flex: 1, alignItems: 'center', paddingVertical: 12,
    borderWidth: 1, borderColor: C.border, borderRadius: 2, backgroundColor: C.surface, gap: 3,
  },
  typeBtnActive: { borderColor: C.gold, backgroundColor: '#2A2216' },
  typeBtnText: { fontSize: 11, fontWeight: '600', color: C.textSecondary },
  typeBtnTextActive: { color: C.gold },
  typeBtnSub: { fontSize: 8, color: C.textMuted, letterSpacing: 0.5, textAlign: 'center' },
  // Purpose chips
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1, borderColor: C.border, borderRadius: 2, backgroundColor: C.surface },
  chipOn: { borderColor: C.gold, backgroundColor: '#2A2216' },
  chipTxt: { fontSize: 12, color: C.textSecondary, fontWeight: '500' },
  chipTxtOn: { color: C.gold, fontWeight: '600' },
  // Day picker
  dayPicks: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  dayPill: { flex: 1, paddingVertical: 10, borderWidth: 1, borderColor: C.border, borderRadius: 2, alignItems: 'center', backgroundColor: C.surface },
  dayPillOn: { borderColor: C.gold, backgroundColor: '#2A2216' },
  dayPillTxt: { fontSize: 12, fontWeight: '600', color: C.textSecondary },
  dayPillTxtOn: { color: C.gold },
  customDayRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: C.border, paddingBottom: 8 },
  customDayInput: { flex: 1, fontSize: 16, color: C.textPrimary, padding: 0 },
  customDaySuffix: { fontSize: 13, color: C.textMuted, marginLeft: 6 },
  // Notes
  notesInput: {
    borderWidth: 1, borderColor: C.border, borderRadius: 2,
    padding: 12, color: C.textPrimary, fontSize: 14,
    textAlignVertical: 'top', minHeight: 72, backgroundColor: C.surface,
  },
  // Preview
  preview: {
    backgroundColor: C.surface, borderWidth: 1, borderColor: C.border,
    borderRadius: 2, padding: 20, marginBottom: 24,
  },
  previewHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
  dot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: C.gold, marginRight: 8 },
  previewTitle: { fontSize: 9, letterSpacing: 2, color: C.goldDim, fontWeight: '700', flex: 1 },
  typePill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 2 },
  typePillGold: { backgroundColor: '#2A2216' },
  typePillBlue: { backgroundColor: '#182230' },
  typePillPurple: { backgroundColor: '#1E1A2E' },
  typePillTxt: { fontSize: 8, fontWeight: '700', letterSpacing: 1.5 },
  previewBig: { alignItems: 'center', paddingVertical: 8 },
  previewBigLabel: { fontSize: 9, letterSpacing: 2.5, color: C.textMuted, fontWeight: '600', marginBottom: 6 },
  previewBigVal: { fontSize: 38, fontWeight: '300', color: C.textPrimary, letterSpacing: 0.5 },
  previewBigSub: { fontSize: 11, color: C.textMuted, marginTop: 3 },
  previewDivider: { height: 1, backgroundColor: C.border, marginVertical: 14 },
  previewRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  previewCell: { minWidth: '40%', flex: 1 },
  previewCellLbl: { fontSize: 8, letterSpacing: 1.5, color: C.textMuted, fontWeight: '600', marginBottom: 3 },
  previewCellVal: { fontSize: 13, fontWeight: '500', color: C.textPrimary, letterSpacing: 0.3 },
  // Installment schedule preview
  schedPreview: { marginTop: 16, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 14 },
  schedPreviewTitle: { fontSize: 8, letterSpacing: 2, color: C.textMuted, fontWeight: '700', marginBottom: 10 },
  schedDots: { fontSize: 14, color: C.textMuted, textAlign: 'center', paddingVertical: 4 },
  schedRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.border,
  },
  schedRowNum: { fontSize: 10, fontWeight: '700', color: C.textMuted, width: 28 },
  schedRowDate: { flex: 1, fontSize: 12, color: C.textSecondary },
  schedRowAmt: { fontSize: 13, fontWeight: '600' },
  // Submit
  btn: {
    backgroundColor: C.gold, paddingVertical: 16, borderRadius: 2,
    alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 10, marginBottom: 14,
  },
  btnOff: { opacity: 0.6 },
  btnTxt: { color: C.bg, fontSize: 12, fontWeight: '800', letterSpacing: 3 },
  legal: { fontSize: 10, color: C.textMuted, textAlign: 'center', lineHeight: 16, letterSpacing: 0.2 },
  // Success
  successWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 40 },
  successIcon: {
    width: 72, height: 72, borderRadius: 36, borderWidth: 1.5,
    borderColor: C.green, justifyContent: 'center', alignItems: 'center', marginBottom: 24,
  },
  successTitle: { fontSize: 22, fontWeight: '300', color: C.textPrimary, marginBottom: 12, letterSpacing: 0.3 },
  successBody: { fontSize: 14, color: C.textSecondary, textAlign: 'center', lineHeight: 22 },
});
