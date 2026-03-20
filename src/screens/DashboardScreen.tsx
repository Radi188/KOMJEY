import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  ActivityIndicator, StatusBar, RefreshControl, Platform, TextInput,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { supabase } from '../lib/supabaseClient';

// ─── Design tokens ─────────────────────────────────────────────────────────
const C = {
  bg: '#18191F', surface: '#21222A', surfaceHigh: '#282930',
  border: '#2C2D3A',
  gold: '#C8A96E', goldDim: '#9A8052', goldBg: '#2A2216',
  textPrimary: '#F2EDE6', textSecondary: '#7C7C8E', textMuted: '#52525F',
  green: '#4CAF80', greenBg: '#182A20',
  amber: '#E8A838', amberBg: '#2C2010',
  red: '#E05252', redBg: '#2E1414',
  blue: '#6B9FD4', blueBg: '#182230',
  purple: '#9B7FD4', purpleBg: '#1E1A2E',
};

// ─── Types ───────────────────────────────────────────────────────────────────
type LoanStatus = 'pending' | 'active' | 'approved' | 'rejected' | 'completed' | 'returned' | 'overdue';
type LoanType   = 'short_term' | 'annual' | 'installment';
type Loan = {
  id: string; amount: number; purpose: string; duration_months: number;
  status: LoanStatus; loan_type?: LoanType; borrower_name?: string;
  outstanding_principal?: number; start_date?: string; due_date?: string;
  return_date?: string; interest_rate?: number;
  installment_period?: 'daily' | 'monthly'; installment_count?: number;
  installment_amount?: number; installments_paid?: number;
  created_at: string;
};
type CollectionItem = {
  loan: Loan;
  dueDate: string;
  amount: number;
  label: string;
  urgency: 'late' | 'this_month' | 'upcoming';
  daysOverdue?: number;
  daysUntil?: number;
};
type PaymentRaw = {
  loan_id: string;
  payment_date: string;
  payment_type: 'interest' | 'principal' | 'installment';
  amount: number;
  is_late: boolean;
  installment_number?: number | null;
};
type ReportRange = 'this_month' | 'last_month' | '3_months' | 'this_year' | 'all_time' | 'custom';
type ReportTab   = 'interest' | 'disbursement' | 'clients' | 'principal';

const RANGE_OPTS: { key: ReportRange; label: string }[] = [
  { key: 'this_month',  label: 'This Month'  },
  { key: 'last_month',  label: 'Last Month'  },
  { key: '3_months',    label: '3 Months'    },
  { key: 'this_year',   label: 'This Year'   },
  { key: 'all_time',    label: 'All Time'    },
  { key: 'custom',      label: 'Custom ✎'   },
];

// ─── Helpers ─────────────────────────────────────────────────────────────────
function localDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function todayStr() { return localDateStr(new Date()); }
function daysBetween(a: string, b: string) {
  return Math.round((new Date(b + 'T00:00:00').getTime() - new Date(a + 'T00:00:00').getTime()) / 86_400_000);
}
function monthsBetween(a: string, b: string) {
  const da = new Date(a + 'T00:00:00'), db = new Date(b + 'T00:00:00');
  return Math.max(0, (db.getFullYear() - da.getFullYear()) * 12 + db.getMonth() - da.getMonth());
}
function addMonths(dateStr: string, n: number) {
  const d = new Date(dateStr + 'T00:00:00'); d.setMonth(d.getMonth() + n);
  return localDateStr(d);
}
function addDays(s: string, d: number) {
  const dt = new Date(s + 'T00:00:00'); dt.setDate(dt.getDate() + d);
  return localDateStr(dt);
}
function fmtDate(s?: string) {
  if (!s) return '—';
  try { return new Date(s + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); }
  catch { return s; }
}
function fmtDateShort(s?: string) {
  if (!s) return '—';
  try { return new Date(s + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
  catch { return s; }
}
function monthLabel(s: string) {
  return new Date(s + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}
function monthLabelShort(s: string) {
  return new Date(s + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
}
function endOfMonth(dateStr: string) {
  const d = new Date(dateStr + 'T00:00:00');
  return localDateStr(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}
function getRate(loan: Loan) { return loan.interest_rate ?? 0.05; }
function getLoanInterest(loan: Loan): number {
  const rate = getRate(loan);
  if (loan.loan_type === 'short_term') {
    return loan.amount * rate;
  }
  if (loan.loan_type === 'installment') {
    const paid = loan.installments_paid ?? 0;
    const count = loan.installment_count ?? 1;
    const totalInt = loan.amount * rate * count;
    return paid > 0 ? (totalInt / count) * paid : 0;
  }
  const outstanding = loan.outstanding_principal ?? loan.amount;
  const start = loan.start_date ?? loan.created_at.split('T')[0];
  const months = Math.max(1, monthsBetween(start, todayStr()));
  return outstanding * rate * months;
}
function getDateRange(range: ReportRange, customFrom: string, customTo: string): { from: string; to: string } {
  const today = todayStr();
  const monthStart = today.slice(0, 7) + '-01';
  if (range === 'this_month')  return { from: monthStart, to: today };
  if (range === 'last_month') {
    const lm = addMonths(monthStart, -1);
    return { from: lm, to: endOfMonth(lm) };
  }
  if (range === '3_months')   return { from: addMonths(monthStart, -2), to: today };
  if (range === 'this_year')  return { from: today.slice(0, 4) + '-01-01', to: today };
  if (range === 'custom')     return { from: customFrom || monthStart, to: customTo || today };
  return { from: '2000-01-01', to: today };
}
function getMonthlyBuckets(payments: PaymentRaw[], from: string, to: string, types: PaymentRaw['payment_type'][]) {
  const buckets: { key: string; label: string; amount: number }[] = [];
  let cur = from.slice(0, 7) + '-01';
  const toM = to.slice(0, 7);
  while (cur.slice(0, 7) <= toM) {
    const key = cur.slice(0, 7);
    const amount = payments
      .filter(p => p.payment_date.startsWith(key) && types.includes(p.payment_type))
      .reduce((s, p) => s + p.amount, 0);
    buckets.push({ key, label: monthLabelShort(cur), amount });
    cur = addMonths(cur, 1);
  }
  return buckets;
}

// ─── Build collections ────────────────────────────────────────────────────────
function buildCollections(
  loans: Loan[],
  paidThisMonthIds: Set<string>,
  paidInstallmentNums: Map<string, Set<number>>,
): CollectionItem[] {
  const today = todayStr();
  const eom   = endOfMonth(today);
  const items: CollectionItem[] = [];

  for (const loan of loans) {
    if (loan.status === 'completed' || loan.status === 'returned' || loan.status === 'rejected') continue;
    const lType = loan.loan_type ?? 'annual';
    const rate  = getRate(loan);

    if (lType === 'short_term') {
      if (!loan.due_date) continue;
      const dueDate = loan.due_date;
      const interest = getLoanInterest(loan);
      const total = loan.amount + interest;
      let urgency: CollectionItem['urgency'];
      let daysOverdue: number | undefined;
      let daysUntil: number | undefined;
      if (dueDate < today) {
        urgency = 'late'; daysOverdue = daysBetween(dueDate, today);
      } else if (dueDate <= eom) {
        urgency = 'this_month'; daysUntil = daysBetween(today, dueDate);
      } else {
        urgency = 'upcoming'; daysUntil = daysBetween(today, dueDate);
      }
      items.push({ loan, dueDate, amount: total, label: 'Principal + Interest', urgency, daysOverdue, daysUntil });

    } else if (lType === 'annual') {
      const outstanding = loan.outstanding_principal ?? loan.amount;
      const monthlyInt  = outstanding * rate;
      const start       = loan.start_date ?? loan.created_at.split('T')[0];
      const monthsElapsed = monthsBetween(start, today);
      for (let n = 1; n <= monthsElapsed; n++) {
        const dueDate = addMonths(start, n);
        if (dueDate > today) break;
        const paidNums = paidInstallmentNums.get(loan.id);
        if (paidNums?.has(n)) continue;
        const daysOverdue = daysBetween(dueDate, today);
        items.push({ loan, dueDate, amount: monthlyInt, label: `Month ${n} Interest (${monthLabel(dueDate)})`, urgency: 'late', daysOverdue });
      }
      const nextN = monthsElapsed + 1;
      const nextDue = addMonths(start, nextN);
      const paidNums = paidInstallmentNums.get(loan.id);
      if (!paidNums?.has(nextN)) {
        const daysUntil = daysBetween(today, nextDue);
        items.push({ loan, dueDate: nextDue, amount: monthlyInt, label: `Month ${nextN} Interest (${monthLabel(nextDue)})`, urgency: nextDue <= eom ? 'this_month' : 'upcoming', daysUntil: daysUntil > 0 ? daysUntil : undefined });
      }

    } else if (lType === 'installment') {
      const instPaid  = loan.installments_paid ?? 0;
      const instTotal = loan.installment_count ?? 0;
      const instAmt   = loan.installment_amount ?? 0;
      const instPer   = loan.installment_period ?? 'monthly';
      const start     = loan.start_date ?? loan.created_at.split('T')[0];
      if (instPaid >= instTotal) continue;
      const paidNums = paidInstallmentNums.get(loan.id);
      for (let n = 1; n <= instPaid + 1 && n <= instTotal; n++) {
        const dueDate = instPer === 'monthly' ? addMonths(start, n) : addDays(start, n);
        if (paidNums?.has(n)) continue;
        if (dueDate > eom) break;
        if (dueDate < today) {
          items.push({ loan, dueDate, amount: instAmt, label: `Installment ${n} of ${instTotal}`, urgency: 'late', daysOverdue: daysBetween(dueDate, today) });
        } else {
          items.push({ loan, dueDate, amount: instAmt, label: `Installment ${n} of ${instTotal}`, urgency: 'this_month', daysUntil: daysBetween(today, dueDate) });
        }
      }
      const nextN = instPaid + 1;
      const nextDue = instPer === 'monthly' ? addMonths(start, nextN) : addDays(start, nextN);
      if (nextDue > eom && !paidNums?.has(nextN)) {
        items.push({ loan, dueDate: nextDue, amount: instAmt, label: `Installment ${nextN} of ${instTotal}`, urgency: 'upcoming', daysUntil: daysBetween(today, nextDue) });
      }
    }
  }
  items.sort((a, b) => {
    if (a.urgency !== b.urgency) {
      const order = { late: 0, this_month: 1, upcoming: 2 };
      return order[a.urgency] - order[b.urgency];
    }
    return a.dueDate.localeCompare(b.dueDate);
  });
  return items;
}

// ─── Sub-components ───────────────────────────────────────────────────────────
function StatPill({ value, label }: { value: string | number; label: string }) {
  return (
    <View style={pill.wrap}>
      <Text style={pill.value}>{value}</Text>
      <Text style={pill.label}>{label}</Text>
    </View>
  );
}
const pill = StyleSheet.create({
  wrap:  { alignItems: 'center', flex: 1 },
  value: { fontSize: 20, fontWeight: '300', color: C.textPrimary, letterSpacing: 0.5 },
  label: { fontSize: 9, letterSpacing: 1.5, color: C.textMuted, marginTop: 3, textTransform: 'uppercase' },
});

function TypeBadge({ type }: { type?: LoanType }) {
  const cfg = type === 'short_term'
    ? { bg: C.blueBg,   color: C.blue,   label: 'SHORT' }
    : type === 'installment'
    ? { bg: C.purpleBg, color: C.purple, label: 'INST.' }
    : { bg: C.goldBg,   color: C.gold,   label: 'ANNUAL' };
  return (
    <View style={[tb.wrap, { backgroundColor: cfg.bg }]}>
      <Text style={[tb.txt, { color: cfg.color }]}>{cfg.label}</Text>
    </View>
  );
}
const tb = StyleSheet.create({
  wrap: { paddingHorizontal: 5, paddingVertical: 2, borderRadius: 2 },
  txt:  { fontSize: 7, fontWeight: '700', letterSpacing: 1 },
});

// ─── MiniBar chart ────────────────────────────────────────────────────────────
function MiniBarChart({ buckets, color }: { buckets: { key: string; label: string; amount: number }[]; color: string }) {
  const max = Math.max(...buckets.map(b => b.amount), 1);
  if (buckets.length === 0) return null;
  return (
    <View style={bc.wrap}>
      {buckets.map(b => (
        <View key={b.key} style={bc.col}>
          <Text style={bc.amt} numberOfLines={1}>
            {b.amount >= 1000 ? `$${(b.amount / 1000).toFixed(1)}k` : b.amount > 0 ? `$${b.amount.toFixed(0)}` : ''}
          </Text>
          <View style={bc.barBg}>
            <View style={[bc.barFill, { height: `${Math.max(4, (b.amount / max) * 100)}%` as any, backgroundColor: color }]} />
          </View>
          <Text style={bc.lbl} numberOfLines={1}>{b.label}</Text>
        </View>
      ))}
    </View>
  );
}
const bc = StyleSheet.create({
  wrap:   { flexDirection: 'row', alignItems: 'flex-end', gap: 4, marginTop: 12, marginBottom: 4 },
  col:    { flex: 1, alignItems: 'center' },
  barBg:  { width: '100%', height: 60, backgroundColor: C.surfaceHigh, borderRadius: 2, justifyContent: 'flex-end', overflow: 'hidden' },
  barFill:{ width: '100%', borderRadius: 2 },
  lbl:    { fontSize: 7, color: C.textMuted, marginTop: 4, textAlign: 'center' },
  amt:    { fontSize: 7, color: C.textSecondary, marginBottom: 2 },
});

// ─── DashboardScreen ──────────────────────────────────────────────────────────
export default function DashboardScreen({ onApply, onCalculate }: { onApply: () => void; onCalculate: () => void }) {
  const [loans,        setLoans]        = useState<Loan[]>([]);
  const [loading,      setLoading]      = useState(true);
  const [refreshing,   setRefreshing]   = useState(false);
  const [userEmail,    setUserEmail]    = useState('');
  const [collections,  setCollections]  = useState<CollectionItem[]>([]);
  const [collTab,      setCollTab]      = useState<'late' | 'this_month' | 'upcoming'>('this_month');
  const [allPayments,  setAllPayments]  = useState<PaymentRaw[]>([]);
  // Report state
  const [view,         setView]         = useState<'dashboard' | 'reports'>('dashboard');
  const [reportRange,  setReportRange]  = useState<ReportRange>('this_month');
  const [rFrom,        setRFrom]        = useState('');
  const [rTo,          setRTo]          = useState('');
  const [reportTab,    setReportTab]    = useState<ReportTab>('interest');

  const loadData = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) setUserEmail(user.email ?? '');

    const today = todayStr();
    const firstOfMonth = today.slice(0, 7) + '-01';

    const [{ data: loanData }, { data: payData }] = await Promise.all([
      supabase.from('loans').select('*').order('created_at', { ascending: false }),
      supabase.from('loan_payments')
        .select('loan_id, payment_type, installment_number, payment_date, amount, is_late')
        .gte('payment_date', '2000-01-01'),
    ]);

    const allPays = (payData as (PaymentRaw & { installment_number: number | null })[]) ?? [];

    // Compute outstanding from principal payments
    const deductedMap: Record<string, number> = {};
    allPays.filter(p => p.payment_type === 'principal').forEach(p => {
      deductedMap[p.loan_id] = (deductedMap[p.loan_id] ?? 0) + p.amount;
    });
    const allLoans = ((loanData as Loan[]) ?? []).map(loan => {
      const d = deductedMap[loan.id] ?? 0;
      return d > 0 ? { ...loan, outstanding_principal: Math.max(0, loan.amount - d) } : loan;
    });

    // Build paid-installment map
    const paidInstMap = new Map<string, Set<number>>();
    const paidThisMonth = new Set<string>();
    for (const p of allPays) {
      if (p.payment_type === 'interest' || p.payment_type === 'installment') {
        if (!paidInstMap.has(p.loan_id)) paidInstMap.set(p.loan_id, new Set());
        if (p.installment_number != null) paidInstMap.get(p.loan_id)!.add(p.installment_number);
        if (p.payment_date >= firstOfMonth) paidThisMonth.add(p.loan_id);
      }
    }

    setLoans(allLoans);
    setCollections(buildCollections(allLoans, paidThisMonth, paidInstMap));
    setAllPayments(allPays);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => { loadData(); }, [loadData]);
  const onRefresh = () => { setRefreshing(true); loadData(); };

  // ── Derived dashboard stats ──────────────────────────────────────────────
  const approved       = loans.filter(l => l.status === 'active' || l.status === 'approved');
  const pending        = loans.filter(l => l.status === 'pending');
  const disbursedSt: LoanStatus[] = ['active','approved','completed','returned','overdue'];
  const totalPrincipal = loans.filter(l => disbursedSt.includes(l.status)).reduce((s, l) => s + (l.outstanding_principal ?? l.amount), 0);
  const totalInterest  = loans.filter(l => disbursedSt.includes(l.status)).reduce((s, l) => s + getLoanInterest(l), 0);
  const lateItems      = collections.filter(c => c.urgency === 'late');
  const thisMonthItems = collections.filter(c => c.urgency === 'this_month');
  const upcomingItems  = collections.filter(c => c.urgency === 'upcoming');
  const thisMonthTotal = thisMonthItems.reduce((s, c) => s + c.amount, 0);
  const lateTotal      = lateItems.reduce((s, c) => s + c.amount, 0);
  const tabItems       = collTab === 'late' ? lateItems : collTab === 'this_month' ? thisMonthItems : upcomingItems;

  const greeting = () => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 17) return 'Good afternoon';
    return 'Good evening';
  };
  const initials  = userEmail.slice(0, 2).toUpperCase() || '??';
  const firstName = userEmail.split('@')[0];

  // ── Report computed values ──────────────────────────────────────────────
  const { from: rFromComputed, to: rToComputed } = getDateRange(reportRange, rFrom, rTo);
  const loanMap = Object.fromEntries(loans.map(l => [l.id, l]));

  const filteredPays = allPayments.filter(p =>
    p.payment_date >= rFromComputed && p.payment_date <= rToComputed
  );
  const filteredLoans = loans.filter(l => {
    const d = (l.start_date ?? l.created_at.split('T')[0]);
    return d >= rFromComputed && d <= rToComputed;
  });

  const intPays   = filteredPays.filter(p => p.payment_type === 'interest' || p.payment_type === 'installment');
  const prinPays  = filteredPays.filter(p => p.payment_type === 'principal');
  const totalIntCollected  = intPays.reduce((s, p) => s + p.amount, 0);
  const totalPrinCollected = prinPays.reduce((s, p) => s + p.amount, 0);
  const totalDisbursed     = filteredLoans.reduce((s, l) => s + l.amount, 0);
  const onTimeCount        = intPays.filter(p => !p.is_late).length;
  const lateCount          = intPays.filter(p => p.is_late).length;

  // Monthly trend buckets
  const intBuckets  = getMonthlyBuckets(filteredPays, rFromComputed, rToComputed, ['interest', 'installment']);
  const disbBuckets = getMonthlyBuckets(
    filteredLoans.map(l => ({ loan_id: l.id, payment_date: l.start_date ?? l.created_at.split('T')[0], payment_type: 'interest' as const, amount: l.amount, is_late: false })),
    rFromComputed, rToComputed, ['interest']
  );
  const prinBuckets = getMonthlyBuckets(filteredPays, rFromComputed, rToComputed, ['principal']);

  // By-client aggregation for interest
  type ClientStat = { name: string; interestPaid: number; principalPaid: number; loanCount: number; lateCount: number };
  const clientMap: Record<string, ClientStat> = {};
  for (const p of intPays) {
    const loan = loanMap[p.loan_id];
    const name = loan?.borrower_name ?? 'Unknown';
    if (!clientMap[name]) clientMap[name] = { name, interestPaid: 0, principalPaid: 0, loanCount: 0, lateCount: 0 };
    clientMap[name].interestPaid += p.amount;
    if (p.is_late) clientMap[name].lateCount++;
  }
  for (const p of prinPays) {
    const loan = loanMap[p.loan_id];
    const name = loan?.borrower_name ?? 'Unknown';
    if (!clientMap[name]) clientMap[name] = { name, interestPaid: 0, principalPaid: 0, loanCount: 0, lateCount: 0 };
    clientMap[name].principalPaid += p.amount;
  }
  // Count unique loans per client in range
  const loanClientSeen = new Set<string>();
  for (const p of filteredPays) {
    const loan = loanMap[p.loan_id];
    if (!loan) continue;
    const key = `${loan.borrower_name}-${p.loan_id}`;
    if (!loanClientSeen.has(key)) {
      loanClientSeen.add(key);
      const name = loan.borrower_name ?? 'Unknown';
      if (clientMap[name]) clientMap[name].loanCount++;
    }
  }
  const clientStats = Object.values(clientMap).sort((a, b) => b.interestPaid - a.interestPaid);

  // Loan type breakdown for disbursement tab
  const shortLoans = filteredLoans.filter(l => l.loan_type === 'short_term');
  const annualLoans = filteredLoans.filter(l => (l.loan_type ?? 'annual') === 'annual');
  const instLoans = filteredLoans.filter(l => l.loan_type === 'installment');

  const REPORT_TABS: { key: ReportTab; label: string; icon: string }[] = [
    { key: 'interest',     label: 'Interest',     icon: 'dollar-sign'   },
    { key: 'disbursement', label: 'Disburse',     icon: 'trending-up'   },
    { key: 'clients',      label: 'By Client',    icon: 'users'         },
    { key: 'principal',    label: 'Principal',    icon: 'trending-down'  },
  ];

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.scroll}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.gold} colors={[C.gold]} />}
    >
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />

      {/* ── Header ───────────────────────────────────────────────────────── */}
      <View style={styles.header}>
        <View>
          <Text style={styles.greetingText}>{greeting()},</Text>
          <Text style={styles.nameText}>{firstName}</Text>
        </View>
        <View style={styles.headerRight}>
          <TouchableOpacity
            style={[styles.reportToggle, view === 'reports' && styles.reportToggleOn]}
            onPress={() => setView(v => v === 'dashboard' ? 'reports' : 'dashboard')}
          >
            <Feather name="bar-chart-2" size={13} color={view === 'reports' ? C.bg : C.gold} />
            <Text style={[styles.reportToggleTxt, view === 'reports' && styles.reportToggleTxtOn]}>
              {view === 'reports' ? 'DASHBOARD' : 'REPORTS'}
            </Text>
          </TouchableOpacity>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initials}</Text>
          </View>
        </View>
      </View>

      {/* ══════════════════════════ DASHBOARD VIEW ══════════════════════════ */}
      {view === 'dashboard' && (
        <>
          {/* Portfolio card */}
          <View style={styles.hero}>
            <View style={styles.heroBadge}>
              <View style={styles.heroBadgeDot} />
              <Text style={styles.heroBadgeText}>PORTFOLIO OVERVIEW</Text>
            </View>
            <View style={styles.statsRow}>
              <StatPill value={approved.length} label="Active" />
              <View style={styles.statsDivider} />
              <StatPill value={pending.length} label="Pending" />
              <View style={styles.statsDivider} />
              <StatPill value={loans.length} label="Total" />
            </View>
          </View>

          {/* Financial summary */}
          <View style={styles.summaryRow}>
            <View style={[styles.summaryCard, { marginRight: 5 }]}>
              <View style={styles.summaryIconWrap}>
                <Feather name="trending-up" size={13} color={C.gold} />
              </View>
              <Text style={styles.summaryLabel}>TOTAL PRINCIPAL</Text>
              <Text style={styles.summaryValue}>
                ${totalPrincipal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </Text>
              <Text style={styles.summaryCaption}>Disbursed loans</Text>
            </View>
            <View style={[styles.summaryCard, { marginLeft: 5 }]}>
              <View style={[styles.summaryIconWrap, { backgroundColor: C.greenBg }]}>
                <Feather name="dollar-sign" size={13} color={C.green} />
              </View>
              <Text style={styles.summaryLabel}>TOTAL INTEREST</Text>
              <Text style={[styles.summaryValue, { color: C.green }]}>
                ${totalInterest.toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </Text>
              <Text style={styles.summaryCaption}>Revenue earned</Text>
            </View>
          </View>

          {/* Quick actions */}
          <View style={styles.actions}>
            <TouchableOpacity style={styles.actionPrimary} onPress={onApply} activeOpacity={0.82}>
              <Feather name="plus-circle" size={16} color={C.bg} />
              <Text style={styles.actionPrimaryText}>New Loan</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionSecondary} onPress={onCalculate} activeOpacity={0.82}>
              <Feather name="users" size={16} color={C.gold} />
              <Text style={styles.actionSecondaryText}>Clients</Text>
            </TouchableOpacity>
          </View>

          {/* Collections section */}
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>COLLECTIONS</Text>
              {lateItems.length > 0 && (
                <View style={styles.lateAlertBadge}>
                  <Feather name="alert-circle" size={10} color={C.red} />
                  <Text style={styles.lateAlertTxt}>{lateItems.length} overdue</Text>
                </View>
              )}
            </View>
            {!loading && (lateTotal > 0 || thisMonthTotal > 0) && (
              <View style={styles.collSummaryStrip}>
                {lateTotal > 0 && (
                  <View style={[styles.collSummaryItem, { borderRightWidth: 1, borderRightColor: C.border }]}>
                    <Text style={[styles.collSummaryAmt, { color: C.red }]}>${lateTotal.toFixed(2)}</Text>
                    <Text style={styles.collSummaryLbl}>OVERDUE</Text>
                  </View>
                )}
                <View style={styles.collSummaryItem}>
                  <Text style={[styles.collSummaryAmt, { color: C.amber }]}>${thisMonthTotal.toFixed(2)}</Text>
                  <Text style={styles.collSummaryLbl}>THIS MONTH</Text>
                </View>
              </View>
            )}
            <View style={styles.collTabs}>
              {([
                { key: 'late',       label: 'Late',       count: lateItems.length,      color: C.red   },
                { key: 'this_month', label: 'This Month', count: thisMonthItems.length, color: C.amber },
                { key: 'upcoming',   label: 'Upcoming',   count: upcomingItems.length,  color: C.blue  },
              ] as { key: typeof collTab; label: string; count: number; color: string }[]).map(tab => (
                <TouchableOpacity
                  key={tab.key}
                  style={[styles.collTab, collTab === tab.key && { borderColor: tab.color, backgroundColor: tab.color + '15' }]}
                  onPress={() => setCollTab(tab.key)}
                >
                  <Text style={[styles.collTabTxt, collTab === tab.key && { color: tab.color }]}>{tab.label}</Text>
                  <View style={[styles.collTabBadge, collTab === tab.key && { backgroundColor: tab.color + '30' }]}>
                    <Text style={[styles.collTabBadgeTxt, collTab === tab.key && { color: tab.color }]}>{tab.count}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
            {loading ? (
              <ActivityIndicator color={C.gold} style={{ marginTop: 32 }} />
            ) : tabItems.length === 0 ? (
              <View style={styles.collEmpty}>
                <Feather name={collTab === 'late' ? 'check-circle' : collTab === 'this_month' ? 'calendar' : 'clock'} size={24} color={C.textMuted} />
                <Text style={styles.collEmptyTxt}>
                  {collTab === 'late' ? 'No overdue payments' : collTab === 'this_month' ? 'Nothing to collect this month' : 'No upcoming payments'}
                </Text>
              </View>
            ) : (
              tabItems.map((item, idx) => {
                const isLate    = item.urgency === 'late';
                const isMonth   = item.urgency === 'this_month';
                const accentCol = isLate ? C.red : isMonth ? C.amber : C.blue;
                const accentBg  = isLate ? C.redBg : isMonth ? C.amberBg : C.blueBg;
                return (
                  <View key={`${item.loan.id}-${idx}`} style={[styles.collCard, { borderLeftColor: accentCol }]}>
                    <View style={styles.collCardTop}>
                      <View style={styles.collCardLeft}>
                        <Text style={styles.collBorrower}>{item.loan.borrower_name || 'Unknown'}</Text>
                        <Text style={styles.collLabel}>{item.label}</Text>
                      </View>
                      <View style={styles.collCardRight}>
                        <TypeBadge type={item.loan.loan_type} />
                        <View style={[styles.collUrgencyBadge, { backgroundColor: accentBg }]}>
                          {isLate ? (
                            <><Feather name="alert-circle" size={9} color={C.red} /><Text style={[styles.collUrgencyTxt, { color: C.red }]}>{item.daysOverdue}d LATE</Text></>
                          ) : isMonth ? (
                            <><Feather name="calendar" size={9} color={C.amber} /><Text style={[styles.collUrgencyTxt, { color: C.amber }]}>{item.daysUntil === 0 ? 'TODAY' : `${item.daysUntil}d LEFT`}</Text></>
                          ) : (
                            <><Feather name="clock" size={9} color={C.blue} /><Text style={[styles.collUrgencyTxt, { color: C.blue }]}>{item.daysUntil != null ? `${item.daysUntil}d` : fmtDate(item.dueDate)}</Text></>
                          )}
                        </View>
                      </View>
                    </View>
                    <View style={styles.collCardBottom}>
                      <Text style={[styles.collAmount, { color: accentCol }]}>${item.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}</Text>
                      <Text style={styles.collDueDate}>Due {fmtDate(item.dueDate)}</Text>
                    </View>
                  </View>
                );
              })
            )}
          </View>

          {/* Recent loans */}
          <View style={[styles.section, { marginTop: 24 }]}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>RECENT LOANS</Text>
              <Text style={styles.sectionCount}>{loans.length}</Text>
            </View>
            {loading ? (
              <ActivityIndicator color={C.gold} style={{ marginTop: 32 }} />
            ) : loans.length === 0 ? (
              <View style={styles.empty}>
                <Feather name="inbox" size={28} color={C.textMuted} />
                <Text style={styles.emptyTitle}>No loans yet</Text>
                <Text style={styles.emptyBody}>Tap "New Loan" to record your first loan</Text>
              </View>
            ) : (
              loans.slice(0, 5).map(loan => {
                const rate        = getRate(loan);
                const isShort     = loan.loan_type === 'short_term';
                const isInst      = loan.loan_type === 'installment';
                const outstanding = loan.outstanding_principal ?? loan.amount;
                const interest    = getLoanInterest(loan);
                const date        = new Date(loan.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
                return (
                  <View key={loan.id} style={styles.card}>
                    <View style={styles.cardTop}>
                      <View style={styles.cardNameWrap}>
                        <View style={styles.cardDot} />
                        <Text style={styles.cardName}>{loan.borrower_name ?? loan.purpose}</Text>
                        <TypeBadge type={loan.loan_type} />
                      </View>
                      <View style={[styles.statusBadge, {
                        backgroundColor: loan.status === 'active' || loan.status === 'approved' ? C.greenBg : loan.status === 'overdue' ? C.redBg : '#182230',
                      }]}>
                        <Text style={[styles.statusBadgeTxt, {
                          color: loan.status === 'active' || loan.status === 'approved' ? C.green : loan.status === 'overdue' ? C.red : C.blue,
                        }]}>{loan.status.toUpperCase()}</Text>
                      </View>
                    </View>
                    <Text style={styles.cardPurposeSub}>{loan.purpose}</Text>
                    <View style={styles.cardDivider} />
                    <View style={styles.cardStats}>
                      <View style={styles.cardStat}>
                        <Text style={styles.cardStatLabel}>PRINCIPAL</Text>
                        <Text style={styles.cardStatValue}>${loan.amount.toLocaleString()}</Text>
                      </View>
                      <View style={styles.cardStat}>
                        <Text style={styles.cardStatLabel}>RATE</Text>
                        <Text style={styles.cardStatValue}>{(rate * 100).toFixed(1)}%</Text>
                      </View>
                      {isShort ? (
                        <>
                          <View style={styles.cardStat}>
                            <Text style={styles.cardStatLabel}>DUE DATE</Text>
                            <Text style={[styles.cardStatValue, loan.status === 'overdue' && { color: C.red }]}>
                              {loan.due_date ? new Date(loan.due_date + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—'}
                            </Text>
                          </View>
                          <View style={[styles.cardStat, { alignItems: 'flex-end' }]}>
                            <Text style={styles.cardStatLabel}>INTEREST</Text>
                            <Text style={[styles.cardStatValue, { color: C.gold }]}>${interest.toFixed(2)}</Text>
                          </View>
                        </>
                      ) : isInst ? (
                        <>
                          <View style={styles.cardStat}>
                            <Text style={styles.cardStatLabel}>PROGRESS</Text>
                            <Text style={styles.cardStatValue}>{loan.installments_paid ?? 0}/{loan.installment_count ?? 0}</Text>
                          </View>
                          <View style={[styles.cardStat, { alignItems: 'flex-end' }]}>
                            <Text style={styles.cardStatLabel}>INSTALLMENT</Text>
                            <Text style={[styles.cardStatValue, { color: C.gold }]}>${(loan.installment_amount ?? 0).toFixed(2)}</Text>
                          </View>
                        </>
                      ) : (
                        <>
                          <View style={styles.cardStat}>
                            <Text style={styles.cardStatLabel}>OUTSTANDING</Text>
                            <Text style={[styles.cardStatValue, { color: outstanding > 0 ? C.amber : C.green }]}>${outstanding.toLocaleString()}</Text>
                          </View>
                          <View style={[styles.cardStat, { alignItems: 'flex-end' }]}>
                            <Text style={styles.cardStatLabel}>MONTHLY INT.</Text>
                            <Text style={[styles.cardStatValue, { color: C.gold }]}>${(outstanding * rate).toFixed(2)}</Text>
                          </View>
                        </>
                      )}
                    </View>
                    <Text style={styles.cardDate}>{date}</Text>
                  </View>
                );
              })
            )}
          </View>
        </>
      )}

      {/* ══════════════════════════ REPORTS VIEW ════════════════════════════ */}
      {view === 'reports' && (
        <View style={styles.reportsRoot}>
          {/* Date range selector */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.rangeScroll} contentContainerStyle={styles.rangeScrollContent}>
            {RANGE_OPTS.map(opt => (
              <TouchableOpacity
                key={opt.key}
                style={[styles.rangeChip, reportRange === opt.key && styles.rangeChipOn]}
                onPress={() => setReportRange(opt.key)}
              >
                <Text style={[styles.rangeChipTxt, reportRange === opt.key && styles.rangeChipTxtOn]}>{opt.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {/* Custom date inputs */}
          {reportRange === 'custom' && (
            <View style={styles.customDateRow}>
              <View style={styles.customDateField}>
                <Text style={styles.customDateLbl}>FROM</Text>
                <TextInput
                  style={styles.customDateInput}
                  value={rFrom}
                  onChangeText={setRFrom}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={C.textMuted}
                  selectionColor={C.gold}
                />
              </View>
              <View style={styles.customDateSep}><Text style={{ color: C.textMuted }}>→</Text></View>
              <View style={styles.customDateField}>
                <Text style={styles.customDateLbl}>TO</Text>
                <TextInput
                  style={styles.customDateInput}
                  value={rTo}
                  onChangeText={setRTo}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={C.textMuted}
                  selectionColor={C.gold}
                />
              </View>
            </View>
          )}

          {/* Range label */}
          <Text style={styles.rangePeriodTxt}>
            {fmtDate(rFromComputed)} — {fmtDate(rToComputed)}
          </Text>

          {/* KPI summary strip */}
          <View style={styles.kpiRow}>
            <View style={[styles.kpiCard, { borderLeftColor: C.green }]}>
              <Text style={styles.kpiLbl}>INT. COLLECTED</Text>
              <Text style={[styles.kpiVal, { color: C.green }]}>${totalIntCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}</Text>
              <Text style={styles.kpiSub}>{intPays.length} payments</Text>
            </View>
            <View style={[styles.kpiCard, { borderLeftColor: C.blue }]}>
              <Text style={styles.kpiLbl}>DISBURSED</Text>
              <Text style={[styles.kpiVal, { color: C.blue }]}>${totalDisbursed.toLocaleString('en-US', { minimumFractionDigits: 2 })}</Text>
              <Text style={styles.kpiSub}>{filteredLoans.length} loans</Text>
            </View>
            <View style={[styles.kpiCard, { borderLeftColor: C.amber }]}>
              <Text style={styles.kpiLbl}>PRINCIPAL IN</Text>
              <Text style={[styles.kpiVal, { color: C.amber }]}>${totalPrinCollected.toLocaleString('en-US', { minimumFractionDigits: 2 })}</Text>
              <Text style={styles.kpiSub}>{prinPays.length} payments</Text>
            </View>
          </View>

          {/* Report tab switcher */}
          <View style={styles.reportTabs}>
            {REPORT_TABS.map(t => (
              <TouchableOpacity
                key={t.key}
                style={[styles.reportTab, reportTab === t.key && styles.reportTabOn]}
                onPress={() => setReportTab(t.key)}
              >
                <Feather name={t.icon as any} size={11} color={reportTab === t.key ? C.gold : C.textMuted} />
                <Text style={[styles.reportTabTxt, reportTab === t.key && styles.reportTabTxtOn]}>{t.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* ── Interest Collected tab ───────────────────────────────────── */}
          {reportTab === 'interest' && (
            <View style={styles.reportContent}>
              {/* On-time vs late */}
              <View style={styles.reportStatRow}>
                <View style={styles.reportStatCell}>
                  <Text style={[styles.reportStatVal, { color: C.green }]}>{onTimeCount}</Text>
                  <Text style={styles.reportStatLbl}>ON TIME</Text>
                </View>
                <View style={styles.reportStatDivider} />
                <View style={styles.reportStatCell}>
                  <Text style={[styles.reportStatVal, { color: C.red }]}>{lateCount}</Text>
                  <Text style={styles.reportStatLbl}>LATE</Text>
                </View>
                <View style={styles.reportStatDivider} />
                <View style={styles.reportStatCell}>
                  <Text style={[styles.reportStatVal, { color: C.gold }]}>
                    {intPays.length > 0 ? Math.round((onTimeCount / intPays.length) * 100) : 0}%
                  </Text>
                  <Text style={styles.reportStatLbl}>ON-TIME RATE</Text>
                </View>
              </View>

              {/* Monthly bar chart */}
              {intBuckets.length > 0 && (
                <View style={styles.chartCard}>
                  <Text style={styles.chartTitle}>MONTHLY INTEREST TREND</Text>
                  <MiniBarChart buckets={intBuckets} color={C.green} />
                </View>
              )}

              {/* Payment list */}
              <Text style={styles.listTitle}>RECENT PAYMENTS</Text>
              {intPays.length === 0 ? (
                <View style={styles.emptySmall}>
                  <Text style={styles.emptySmallTxt}>No interest payments in this period</Text>
                </View>
              ) : (
                intPays.slice().reverse().slice(0, 20).map((p, i) => {
                  const loan = loanMap[p.loan_id];
                  return (
                    <View key={i} style={styles.payRow}>
                      <View style={styles.payRowLeft}>
                        <Text style={styles.payBorrower}>{loan?.borrower_name ?? 'Unknown'}</Text>
                        <Text style={styles.payDate}>{fmtDate(p.payment_date)}</Text>
                      </View>
                      <View style={styles.payRowRight}>
                        {p.is_late && (
                          <View style={styles.lateBadge}><Text style={styles.lateBadgeTxt}>LATE</Text></View>
                        )}
                        <Text style={[styles.payAmt, { color: C.green }]}>+${p.amount.toFixed(2)}</Text>
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          )}

          {/* ── Disbursement tab ─────────────────────────────────────────── */}
          {reportTab === 'disbursement' && (
            <View style={styles.reportContent}>
              {/* Type breakdown */}
              <View style={styles.reportStatRow}>
                <View style={styles.reportStatCell}>
                  <Text style={[styles.reportStatVal, { color: C.blue }]}>{shortLoans.length}</Text>
                  <Text style={styles.reportStatLbl}>SHORT-TERM</Text>
                </View>
                <View style={styles.reportStatDivider} />
                <View style={styles.reportStatCell}>
                  <Text style={[styles.reportStatVal, { color: C.gold }]}>{annualLoans.length}</Text>
                  <Text style={styles.reportStatLbl}>ANNUAL</Text>
                </View>
                <View style={styles.reportStatDivider} />
                <View style={styles.reportStatCell}>
                  <Text style={[styles.reportStatVal, { color: C.purple }]}>{instLoans.length}</Text>
                  <Text style={styles.reportStatLbl}>INSTALLMENT</Text>
                </View>
              </View>

              {/* Monthly disbursement chart */}
              {disbBuckets.length > 0 && (
                <View style={styles.chartCard}>
                  <Text style={styles.chartTitle}>MONTHLY DISBURSEMENT</Text>
                  <MiniBarChart buckets={disbBuckets} color={C.blue} />
                </View>
              )}

              {/* Avg loan size */}
              {filteredLoans.length > 0 && (
                <View style={styles.avgRow}>
                  <Text style={styles.avgLbl}>AVG LOAN SIZE</Text>
                  <Text style={[styles.avgVal, { color: C.blue }]}>
                    ${(totalDisbursed / filteredLoans.length).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </Text>
                </View>
              )}

              {/* Loan list */}
              <Text style={styles.listTitle}>LOANS DISBURSED</Text>
              {filteredLoans.length === 0 ? (
                <View style={styles.emptySmall}>
                  <Text style={styles.emptySmallTxt}>No loans disbursed in this period</Text>
                </View>
              ) : (
                filteredLoans.map(loan => (
                  <View key={loan.id} style={styles.payRow}>
                    <View style={styles.payRowLeft}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={styles.payBorrower}>{loan.borrower_name ?? '—'}</Text>
                        <TypeBadge type={loan.loan_type} />
                      </View>
                      <Text style={styles.payDate}>{fmtDate(loan.start_date ?? loan.created_at.split('T')[0])}</Text>
                    </View>
                    <View style={styles.payRowRight}>
                      <Text style={[styles.payAmt, { color: C.blue }]}>${loan.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}</Text>
                      <Text style={styles.payRate}>{(getRate(loan) * 100).toFixed(1)}%</Text>
                    </View>
                  </View>
                ))
              )}
            </View>
          )}

          {/* ── By Client tab ────────────────────────────────────────────── */}
          {reportTab === 'clients' && (
            <View style={styles.reportContent}>
              {clientStats.length === 0 ? (
                <View style={styles.emptySmall}>
                  <Text style={styles.emptySmallTxt}>No payment activity in this period</Text>
                </View>
              ) : (
                <>
                  <Text style={styles.listTitle}>INTEREST BY BORROWER</Text>
                  {(() => {
                    const maxInt = clientStats[0]?.interestPaid ?? 1;
                    return clientStats.map((cs, i) => (
                      <View key={cs.name} style={styles.clientStatCard}>
                        <View style={styles.clientStatTop}>
                          <View style={styles.clientStatRank}>
                            <Text style={styles.clientStatRankTxt}>{i + 1}</Text>
                          </View>
                          <View style={styles.clientStatInfo}>
                            <Text style={styles.clientStatName}>{cs.name}</Text>
                            <Text style={styles.clientStatSub}>
                              {cs.loanCount} loan{cs.loanCount !== 1 ? 's' : ''}
                              {cs.lateCount > 0 ? ` · ${cs.lateCount} late` : ''}
                            </Text>
                          </View>
                          <View style={styles.clientStatAmts}>
                            <Text style={[styles.clientStatInt, { color: C.green }]}>${cs.interestPaid.toFixed(2)}</Text>
                            {cs.principalPaid > 0 && (
                              <Text style={styles.clientStatPrin}>+${cs.principalPaid.toFixed(2)} prin.</Text>
                            )}
                          </View>
                        </View>
                        {/* Progress bar relative to top client */}
                        <View style={styles.clientBarBg}>
                          <View style={[styles.clientBarFill, { width: `${(cs.interestPaid / maxInt) * 100}%` as any }]} />
                        </View>
                      </View>
                    ));
                  })()}
                </>
              )}
            </View>
          )}

          {/* ── Principal Recovered tab ──────────────────────────────────── */}
          {reportTab === 'principal' && (
            <View style={styles.reportContent}>
              {/* Outstanding across active loans */}
              <View style={styles.reportStatRow}>
                <View style={styles.reportStatCell}>
                  <Text style={[styles.reportStatVal, { color: C.amber }]}>
                    ${loans.filter(l => l.status === 'active' || l.status === 'approved')
                      .reduce((s, l) => s + (l.outstanding_principal ?? l.amount), 0)
                      .toLocaleString('en-US', { minimumFractionDigits: 0 })}
                  </Text>
                  <Text style={styles.reportStatLbl}>STILL OUTSTANDING</Text>
                </View>
                <View style={styles.reportStatDivider} />
                <View style={styles.reportStatCell}>
                  <Text style={[styles.reportStatVal, { color: C.green }]}>
                    {loans.filter(l => l.status === 'completed' || l.status === 'returned').length}
                  </Text>
                  <Text style={styles.reportStatLbl}>FULLY REPAID</Text>
                </View>
              </View>

              {/* Monthly principal chart */}
              {prinBuckets.length > 0 && (
                <View style={styles.chartCard}>
                  <Text style={styles.chartTitle}>MONTHLY PRINCIPAL RECOVERED</Text>
                  <MiniBarChart buckets={prinBuckets} color={C.amber} />
                </View>
              )}

              {/* Principal payment list */}
              <Text style={styles.listTitle}>PRINCIPAL PAYMENTS</Text>
              {prinPays.length === 0 ? (
                <View style={styles.emptySmall}>
                  <Text style={styles.emptySmallTxt}>No principal payments in this period</Text>
                </View>
              ) : (
                prinPays.slice().reverse().map((p, i) => {
                  const loan = loanMap[p.loan_id];
                  return (
                    <View key={i} style={styles.payRow}>
                      <View style={styles.payRowLeft}>
                        <Text style={styles.payBorrower}>{loan?.borrower_name ?? 'Unknown'}</Text>
                        <Text style={styles.payDate}>{fmtDate(p.payment_date)}</Text>
                      </View>
                      <Text style={[styles.payAmt, { color: C.amber }]}>+${p.amount.toFixed(2)}</Text>
                    </View>
                  );
                })
              )}

              {/* Active loans outstanding breakdown */}
              <Text style={[styles.listTitle, { marginTop: 20 }]}>OUTSTANDING BY LOAN</Text>
              {loans
                .filter(l => (l.status === 'active' || l.status === 'approved') && (l.loan_type ?? 'annual') !== 'short_term')
                .map(loan => {
                  const outstanding = loan.outstanding_principal ?? loan.amount;
                  const pct = loan.amount > 0 ? ((loan.amount - outstanding) / loan.amount) * 100 : 0;
                  return (
                    <View key={loan.id} style={styles.outstandingRow}>
                      <View style={styles.outstandingInfo}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={styles.outstandingName}>{loan.borrower_name ?? '—'}</Text>
                          <TypeBadge type={loan.loan_type} />
                        </View>
                        <View style={styles.outstandingBarBg}>
                          <View style={[styles.outstandingBarFill, { width: `${pct}%` as any }]} />
                        </View>
                      </View>
                      <View style={styles.outstandingAmts}>
                        <Text style={[styles.outstandingAmt, { color: outstanding > 0 ? C.amber : C.green }]}>
                          ${outstanding.toLocaleString('en-US', { minimumFractionDigits: 0 })}
                        </Text>
                        <Text style={styles.outstandingOrig}>of ${loan.amount.toLocaleString()}</Text>
                      </View>
                    </View>
                  );
                })}
            </View>
          )}
        </View>
      )}
    </ScrollView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root:   { flex: 1, backgroundColor: C.bg },
  scroll: { paddingBottom: 40 },
  // Header
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 24, paddingTop: Platform.OS === 'ios' ? 60 : 44, paddingBottom: 20,
  },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  greetingText: { fontSize: 13, color: C.textSecondary, letterSpacing: 0.3 },
  nameText: { fontSize: 22, fontWeight: '300', color: C.textPrimary, textTransform: 'capitalize', letterSpacing: 0.4, marginTop: 2 },
  avatar: { width: 40, height: 40, borderRadius: 20, borderWidth: 1.5, borderColor: C.gold, justifyContent: 'center', alignItems: 'center', backgroundColor: C.surface },
  avatarText: { fontSize: 13, fontWeight: '700', color: C.gold, letterSpacing: 1 },
  reportToggle: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 10, paddingVertical: 7, borderRadius: 2,
    borderWidth: 1, borderColor: C.gold,
  },
  reportToggleOn: { backgroundColor: C.gold },
  reportToggleTxt: { fontSize: 9, fontWeight: '700', letterSpacing: 1.5, color: C.gold },
  reportToggleTxtOn: { color: C.bg },
  // Hero
  hero: { marginHorizontal: 20, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, borderRadius: 2, padding: 20, marginBottom: 10 },
  heroBadge: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
  heroBadgeDot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: C.gold, marginRight: 8 },
  heroBadgeText: { fontSize: 9, letterSpacing: 2, color: C.goldDim, fontWeight: '700' },
  statsRow: { flexDirection: 'row' },
  statsDivider: { width: 1, height: 36, backgroundColor: C.border, alignSelf: 'center' },
  // Summary
  summaryRow: { flexDirection: 'row', marginHorizontal: 20, marginBottom: 16 },
  summaryCard: { flex: 1, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, borderRadius: 2, padding: 16 },
  summaryIconWrap: { width: 28, height: 28, borderRadius: 2, backgroundColor: C.goldBg, justifyContent: 'center', alignItems: 'center', marginBottom: 10 },
  summaryLabel: { fontSize: 8, letterSpacing: 2, color: C.textMuted, fontWeight: '700', marginBottom: 4 },
  summaryValue: { fontSize: 16, fontWeight: '600', color: C.textPrimary, letterSpacing: 0.3, marginBottom: 4 },
  summaryCaption: { fontSize: 10, color: C.textMuted, letterSpacing: 0.3 },
  // Actions
  actions: { flexDirection: 'row', marginHorizontal: 20, marginBottom: 24, gap: 10 },
  actionPrimary: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: C.gold, paddingVertical: 14, borderRadius: 2 },
  actionPrimaryText: { fontSize: 12, fontWeight: '700', letterSpacing: 1.5, color: C.bg },
  actionSecondary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: C.border, paddingVertical: 14, paddingHorizontal: 20, borderRadius: 2 },
  actionSecondaryText: { fontSize: 12, fontWeight: '600', letterSpacing: 1.5, color: C.gold },
  // Section
  section: { paddingHorizontal: 20 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  sectionTitle: { fontSize: 9, letterSpacing: 2.5, color: C.textMuted, fontWeight: '700' },
  sectionCount: { fontSize: 9, letterSpacing: 1, color: C.textMuted, fontWeight: '600', backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  lateAlertBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.redBg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 2 },
  lateAlertTxt: { fontSize: 9, fontWeight: '700', color: C.red, letterSpacing: 1 },
  collSummaryStrip: { flexDirection: 'row', backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, borderRadius: 2, marginBottom: 10 },
  collSummaryItem: { flex: 1, alignItems: 'center', paddingVertical: 10 },
  collSummaryAmt:  { fontSize: 16, fontWeight: '600', letterSpacing: 0.3, marginBottom: 2 },
  collSummaryLbl:  { fontSize: 7, letterSpacing: 2, color: C.textMuted, fontWeight: '700' },
  collTabs: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  collTab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 8, borderWidth: 1, borderColor: C.border, borderRadius: 2, backgroundColor: C.surface },
  collTabTxt: { fontSize: 10, fontWeight: '600', color: C.textSecondary },
  collTabBadge: { minWidth: 16, height: 16, borderRadius: 8, backgroundColor: C.border, paddingHorizontal: 4, justifyContent: 'center', alignItems: 'center' },
  collTabBadgeTxt: { fontSize: 9, fontWeight: '700', color: C.textMuted },
  collEmpty: { alignItems: 'center', paddingVertical: 36, gap: 10 },
  collEmptyTxt: { fontSize: 13, color: C.textMuted },
  collCard: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, borderLeftWidth: 3, borderRadius: 2, padding: 14, marginBottom: 8 },
  collCardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 },
  collCardLeft: { flex: 1, marginRight: 10 },
  collBorrower: { fontSize: 14, fontWeight: '500', color: C.textPrimary, marginBottom: 3 },
  collLabel: { fontSize: 11, color: C.textSecondary },
  collCardRight: { alignItems: 'flex-end', gap: 4 },
  collUrgencyBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 2 },
  collUrgencyTxt: { fontSize: 8, fontWeight: '700', letterSpacing: 1 },
  collCardBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  collAmount: { fontSize: 20, fontWeight: '600', letterSpacing: 0.3 },
  collDueDate: { fontSize: 11, color: C.textMuted },
  // Recent loan cards
  card: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, borderRadius: 2, padding: 18, marginBottom: 10 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  cardNameWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  cardDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: C.gold },
  cardName: { fontSize: 14, fontWeight: '500', color: C.textPrimary, flex: 1 },
  statusBadge: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 2 },
  statusBadgeTxt: { fontSize: 8, fontWeight: '700', letterSpacing: 1.2 },
  cardPurposeSub: { fontSize: 10, color: C.textMuted, marginBottom: 12, marginLeft: 12 },
  cardDivider: { height: 1, backgroundColor: C.border, marginBottom: 12 },
  cardStats: { flexDirection: 'row', justifyContent: 'space-between' },
  cardStat: { alignItems: 'flex-start' },
  cardStatLabel: { fontSize: 8, letterSpacing: 1.5, color: C.textMuted, fontWeight: '600', marginBottom: 4 },
  cardStatValue: { fontSize: 13, fontWeight: '500', color: C.textPrimary, letterSpacing: 0.3 },
  cardDate: { marginTop: 10, fontSize: 10, color: C.textMuted },
  // Empty
  empty: { alignItems: 'center', paddingVertical: 48, borderWidth: 1, borderColor: C.border, borderStyle: 'dashed', borderRadius: 2 },
  emptyTitle: { fontSize: 15, fontWeight: '400', color: C.textSecondary, marginTop: 12 },
  emptyBody: { fontSize: 12, color: C.textMuted, textAlign: 'center', marginTop: 6, lineHeight: 18, paddingHorizontal: 32 },
  // ── Reports ────────────────────────────────────────────────────────────────
  reportsRoot: { paddingHorizontal: 20 },
  // Date range chips
  rangeScroll: { marginBottom: 8 },
  rangeScrollContent: { paddingRight: 20, gap: 8, flexDirection: 'row' },
  rangeChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 2, borderWidth: 1, borderColor: C.border, backgroundColor: C.surface },
  rangeChipOn: { borderColor: C.gold, backgroundColor: C.goldBg },
  rangeChipTxt: { fontSize: 11, fontWeight: '600', color: C.textSecondary, letterSpacing: 0.5 },
  rangeChipTxtOn: { color: C.gold },
  // Custom date row
  customDateRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  customDateField: { flex: 1, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, borderRadius: 2, padding: 10 },
  customDateLbl: { fontSize: 7, letterSpacing: 2, color: C.textMuted, fontWeight: '700', marginBottom: 4 },
  customDateInput: { fontSize: 13, color: C.textPrimary, padding: 0 },
  customDateSep: { paddingHorizontal: 4 },
  rangePeriodTxt: { fontSize: 10, color: C.textMuted, marginBottom: 14, letterSpacing: 0.3 },
  // KPI row
  kpiRow: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  kpiCard: { flex: 1, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, borderLeftWidth: 3, borderRadius: 2, padding: 10 },
  kpiLbl: { fontSize: 7, letterSpacing: 1.5, color: C.textMuted, fontWeight: '700', marginBottom: 4 },
  kpiVal: { fontSize: 14, fontWeight: '600', letterSpacing: 0.3, marginBottom: 2 },
  kpiSub: { fontSize: 9, color: C.textMuted },
  // Report tabs
  reportTabs: { flexDirection: 'row', gap: 6, marginBottom: 16 },
  reportTab: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 8, borderWidth: 1, borderColor: C.border, borderRadius: 2, backgroundColor: C.surface },
  reportTabOn: { borderColor: C.gold, backgroundColor: C.goldBg },
  reportTabTxt: { fontSize: 8, fontWeight: '600', color: C.textMuted, letterSpacing: 0.8 },
  reportTabTxtOn: { color: C.gold },
  // Report content
  reportContent: {},
  reportStatRow: { flexDirection: 'row', backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, borderRadius: 2, marginBottom: 12 },
  reportStatCell: { flex: 1, alignItems: 'center', paddingVertical: 14 },
  reportStatDivider: { width: 1, backgroundColor: C.border, marginVertical: 12 },
  reportStatVal: { fontSize: 22, fontWeight: '300', letterSpacing: 0.5, marginBottom: 4 },
  reportStatLbl: { fontSize: 7, letterSpacing: 1.5, color: C.textMuted, fontWeight: '700' },
  // Chart card
  chartCard: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, borderRadius: 2, padding: 14, marginBottom: 12 },
  chartTitle: { fontSize: 8, letterSpacing: 2, color: C.textMuted, fontWeight: '700' },
  // List
  listTitle: { fontSize: 8, letterSpacing: 2, color: C.textMuted, fontWeight: '700', marginBottom: 8 },
  payRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.border },
  payRowLeft: { flex: 1, marginRight: 12 },
  payRowRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  payBorrower: { fontSize: 13, fontWeight: '500', color: C.textPrimary, marginBottom: 2 },
  payDate: { fontSize: 10, color: C.textMuted },
  payAmt: { fontSize: 14, fontWeight: '600', letterSpacing: 0.3 },
  payRate: { fontSize: 10, color: C.textMuted, marginTop: 2 },
  lateBadge: { backgroundColor: C.redBg, paddingHorizontal: 5, paddingVertical: 2, borderRadius: 2 },
  lateBadgeTxt: { fontSize: 7, fontWeight: '700', color: C.red, letterSpacing: 1 },
  // Avg row
  avgRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, borderRadius: 2, padding: 12, marginBottom: 12 },
  avgLbl: { fontSize: 9, letterSpacing: 2, color: C.textMuted, fontWeight: '700' },
  avgVal: { fontSize: 18, fontWeight: '300', letterSpacing: 0.5 },
  // Client stats
  clientStatCard: { backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, borderRadius: 2, padding: 12, marginBottom: 8 },
  clientStatTop: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  clientStatRank: { width: 22, height: 22, borderRadius: 11, backgroundColor: C.goldBg, justifyContent: 'center', alignItems: 'center', marginRight: 10 },
  clientStatRankTxt: { fontSize: 10, fontWeight: '700', color: C.gold },
  clientStatInfo: { flex: 1 },
  clientStatName: { fontSize: 13, fontWeight: '500', color: C.textPrimary, marginBottom: 2 },
  clientStatSub: { fontSize: 10, color: C.textMuted },
  clientStatAmts: { alignItems: 'flex-end' },
  clientStatInt: { fontSize: 15, fontWeight: '600', letterSpacing: 0.3 },
  clientStatPrin: { fontSize: 9, color: C.textMuted, marginTop: 2 },
  clientBarBg: { height: 3, backgroundColor: C.surfaceHigh, borderRadius: 2, overflow: 'hidden' },
  clientBarFill: { height: '100%' as any, backgroundColor: C.green, borderRadius: 2 },
  // Outstanding
  outstandingRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.border },
  outstandingInfo: { flex: 1, marginRight: 12 },
  outstandingName: { fontSize: 13, fontWeight: '500', color: C.textPrimary, marginBottom: 6 },
  outstandingBarBg: { height: 3, backgroundColor: C.surfaceHigh, borderRadius: 2, overflow: 'hidden' },
  outstandingBarFill: { height: '100%' as any, backgroundColor: C.green, borderRadius: 2 },
  outstandingAmts: { alignItems: 'flex-end' },
  outstandingAmt: { fontSize: 14, fontWeight: '600', letterSpacing: 0.3 },
  outstandingOrig: { fontSize: 9, color: C.textMuted, marginTop: 2 },
  emptySmall: { paddingVertical: 28, alignItems: 'center' },
  emptySmallTxt: { fontSize: 12, color: C.textMuted },
});
