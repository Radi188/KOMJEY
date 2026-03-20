import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  ActivityIndicator, StatusBar, RefreshControl, Platform,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { supabase } from '../lib/supabaseClient';

// ─── Design tokens ───────────────────────────────────────────────────────────
const C = {
  bg: '#18191F', surface: '#21222A', surfaceHi: '#272830',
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
type LoanType   = 'short_term' | 'annual';
type LoanStatus = 'active' | 'completed' | 'overdue' | 'pending' | 'returned' | 'approved' | 'rejected';
type Loan = {
  id: string;
  loan_type?: LoanType;
  borrower_name?: string;
  amount: number;
  purpose?: string;
  interest_rate?: number;
  outstanding_principal?: number;
  start_date?: string;
  due_date?: string;
  return_date?: string;
  status: LoanStatus;
  created_at: string;
};

// ─── Date helpers ─────────────────────────────────────────────────────────────
function localDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function todayStr() { return localDateStr(new Date()); }
function daysBetween(a: string, b: string) {
  return Math.round((new Date(b + 'T00:00:00').getTime() - new Date(a + 'T00:00:00').getTime()) / 86_400_000);
}
function fmtDate(s?: string) {
  if (!s) return '—';
  try { return new Date(s + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); }
  catch { return s; }
}
function monthKey(dateStr: string) { return dateStr.slice(0, 7); }   // "YYYY-MM"
function monthLabel(key: string) {
  const [y, m] = key.split('-');
  return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
}
function getLastNMonthKeys(n: number): string[] {
  const keys: string[] = [];
  const now = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    keys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return keys;
}

// ─── Interest helpers ─────────────────────────────────────────────────────────
function getRate(loan: Loan) { return loan.interest_rate ?? 0.05; }
function calcInterestEarned(loan: Loan): number {
  const rate = getRate(loan);
  if (loan.loan_type === 'short_term') {
    // Flat interest on principal (not daily accrual)
    return loan.amount * rate;
  }
  // Annual
  const outstanding = loan.outstanding_principal ?? loan.amount;
  const start = loan.start_date ?? loan.created_at.split('T')[0];
  const endDate = new Date();
  const startDate = new Date(start);
  const months = Math.max(1,
    (endDate.getFullYear() - startDate.getFullYear()) * 12 + endDate.getMonth() - startDate.getMonth()
  );
  return outstanding * rate * months;
}

// ─── Bar chart component ──────────────────────────────────────────────────────
function MonthlyChart({ data }: {
  data: { key: string; principal: number; count: number }[];
}) {
  const maxPrincipal = Math.max(...data.map((d) => d.principal), 1);
  const [selected, setSelected] = useState<string | null>(null);
  const sel = data.find((d) => d.key === selected);

  return (
    <View>
      {/* Selected tooltip */}
      {sel ? (
        <View style={chart.tooltip}>
          <Text style={chart.tooltipMonth}>{monthLabel(sel.key)}</Text>
          <Text style={chart.tooltipPrincipal}>
            ${sel.principal.toLocaleString('en-US', { minimumFractionDigits: 0 })}
          </Text>
          <Text style={chart.tooltipCount}>{sel.count} loan{sel.count !== 1 ? 's' : ''}</Text>
        </View>
      ) : (
        <Text style={chart.tapHint}>Tap a bar for details</Text>
      )}

      {/* Bars */}
      <View style={chart.barsWrap}>
        {data.map((d) => {
          const ratio = d.principal / maxPrincipal;
          const isSel = selected === d.key;
          return (
            <TouchableOpacity
              key={d.key}
              style={chart.barCol}
              onPress={() => setSelected(isSel ? null : d.key)}
              activeOpacity={0.7}
            >
              <View style={chart.barTrack}>
                <View style={[
                  chart.barFill,
                  {
                    height: `${Math.max(ratio * 100, d.principal > 0 ? 4 : 0)}%`,
                    backgroundColor: isSel ? C.gold : (d.principal > 0 ? C.goldDim : C.border),
                  },
                ]} />
              </View>
              <Text style={[chart.barLabel, isSel && { color: C.gold }]}>
                {monthLabel(d.key).split(' ')[0]}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Y-axis labels */}
      <View style={chart.yLabels}>
        <Text style={chart.yLabel}>${(maxPrincipal / 1000).toFixed(0)}k</Text>
        <Text style={chart.yLabel}>${(maxPrincipal / 2000).toFixed(0)}k</Text>
        <Text style={chart.yLabel}>$0</Text>
      </View>
    </View>
  );
}
const chart = StyleSheet.create({
  tapHint: { fontSize: 10, color: C.textMuted, textAlign: 'center', marginBottom: 10, letterSpacing: 0.3 },
  tooltip: {
    alignItems: 'center', marginBottom: 12,
    backgroundColor: C.surfaceHi, borderRadius: 2,
    paddingVertical: 8, paddingHorizontal: 16,
    alignSelf: 'center',
  },
  tooltipMonth: { fontSize: 9, letterSpacing: 2, color: C.textMuted, fontWeight: '700' },
  tooltipPrincipal: { fontSize: 20, fontWeight: '300', color: C.textPrimary, letterSpacing: 0.4, marginTop: 2 },
  tooltipCount: { fontSize: 10, color: C.textSecondary, marginTop: 2 },
  barsWrap: { flexDirection: 'row', height: 130, alignItems: 'flex-end', gap: 4 },
  barCol: { flex: 1, alignItems: 'center', height: '100%', justifyContent: 'flex-end' },
  barTrack: {
    flex: 1, width: '80%', justifyContent: 'flex-end',
    backgroundColor: C.surfaceHi, borderRadius: 2, overflow: 'hidden',
  },
  barFill: { width: '100%', borderRadius: 2, minHeight: 2 },
  barLabel: { fontSize: 8, color: C.textMuted, marginTop: 5, letterSpacing: 0.3, fontWeight: '600' },
  yLabels: {
    position: 'absolute', right: 0, top: 24, bottom: 22,
    justifyContent: 'space-between', alignItems: 'flex-end',
  },
  yLabel: { fontSize: 8, color: C.textMuted, letterSpacing: 0.3 },
});

// ─── Horizontal stat bar (for performance breakdown) ─────────────────────────
function PerfBar({ late, onTime, early, total }: {
  late: number; onTime: number; early: number; total: number;
}) {
  if (total === 0) return <View style={pb.track}><View style={[pb.seg, { flex: 1, backgroundColor: C.border }]} /></View>;
  return (
    <View style={pb.track}>
      {late   > 0 && <View style={[pb.seg, { flex: late,   backgroundColor: C.red    }]} />}
      {onTime > 0 && <View style={[pb.seg, { flex: onTime, backgroundColor: C.green  }]} />}
      {early  > 0 && <View style={[pb.seg, { flex: early,  backgroundColor: C.blue   }]} />}
    </View>
  );
}
const pb = StyleSheet.create({
  track: { flexDirection: 'row', height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: C.border },
  seg: { height: 6 },
});

// ─── Loan row (used in late/early lists) ──────────────────────────────────────
function LoanRow({
  loan, accentColor, badge,
}: {
  loan: Loan; accentColor: string; badge: string;
}) {
  return (
    <View style={lr.wrap}>
      <View style={lr.left}>
        <Text style={lr.name}>{loan.borrower_name || 'Unknown'}</Text>
        <Text style={lr.sub}>
          ${loan.amount.toLocaleString()} · {fmtDate(loan.due_date)}
        </Text>
      </View>
      <View style={[lr.badge, { backgroundColor: accentColor + '20' }]}>
        <Text style={[lr.badgeTxt, { color: accentColor }]}>{badge}</Text>
      </View>
    </View>
  );
}
const lr = StyleSheet.create({
  wrap: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.border,
  },
  left: { flex: 1, marginRight: 12 },
  name: { fontSize: 13, fontWeight: '500', color: C.textPrimary },
  sub: { fontSize: 10, color: C.textMuted, marginTop: 2 },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 2 },
  badgeTxt: { fontSize: 10, fontWeight: '700', letterSpacing: 0.5 },
});

// ─── Section header ───────────────────────────────────────────────────────────
function SectionHead({ icon, title, count }: { icon: string; title: string; count?: number }) {
  return (
    <View style={sh.row}>
      <Feather name={icon as any} size={12} color={C.goldDim} />
      <Text style={sh.title}>{title}</Text>
      {count !== undefined && (
        <View style={sh.pill}>
          <Text style={sh.pillTxt}>{count}</Text>
        </View>
      )}
    </View>
  );
}
const sh = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 14 },
  title: { fontSize: 9, letterSpacing: 2.5, color: C.goldDim, fontWeight: '700', flex: 1 },
  pill: {
    backgroundColor: C.surfaceHi, borderWidth: 1, borderColor: C.border,
    paddingHorizontal: 7, paddingVertical: 2, borderRadius: 10,
  },
  pillTxt: { fontSize: 9, fontWeight: '700', color: C.textMuted },
});

// ─── AnalyticsScreen ─────────────────────────────────────────────────────────
export default function AnalyticsScreen() {
  const [loans, setLoans]         = useState<Loan[]>([]);
  const [loading, setLoading]     = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showAllLate,  setShowAllLate]  = useState(false);
  const [showAllEarly, setShowAllEarly] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from('loans')
      .select('*')
      .order('created_at', { ascending: false });
    setLoans((data as Loan[]) ?? []);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => { load(); }, [load]);
  const onRefresh = () => { setRefreshing(true); load(); };

  // ── Derived data ─────────────────────────────────────────────────────────
  const disbursedStatuses: LoanStatus[] = ['active', 'approved', 'completed', 'returned', 'overdue'];
  const disbursed  = loans.filter((l) => disbursedStatuses.includes(l.status));
  const active     = loans.filter((l) => l.status === 'active' || l.status === 'approved');
  const completed  = loans.filter((l) => l.status === 'completed' || l.status === 'returned');

  const totalPrincipal = disbursed.reduce((s, l) => s + l.amount, 0);
  const totalInterest  = disbursed.reduce((s, l) => s + calcInterestEarned(l), 0);
  const avgLoanSize    = disbursed.length > 0 ? totalPrincipal / disbursed.length : 0;

  // Short-term closed loans for payment performance
  const closedShort = loans.filter(
    (l) => (l.loan_type === 'short_term' || !l.loan_type) &&
           (l.status === 'completed' || l.status === 'returned' || l.status === 'overdue') &&
           l.due_date && l.return_date
  );
  const latePay   = closedShort.filter((l) => l.return_date! > l.due_date!);
  const earlyPay  = closedShort.filter((l) => l.return_date! < l.due_date!);
  const onTimePay = closedShort.filter((l) => l.return_date! === l.due_date!);

  // Loan type split
  const shortTermLoans = loans.filter((l) => l.loan_type === 'short_term');
  const annualLoans    = loans.filter((l) => l.loan_type === 'annual' || !l.loan_type);

  // Monthly disbursement chart (last 8 months)
  const months = getLastNMonthKeys(8);
  const monthlyData = months.map((key) => {
    const inMonth = disbursed.filter((l) => {
      const d = l.start_date ?? l.created_at.split('T')[0];
      return monthKey(d) === key;
    });
    return {
      key,
      principal: inMonth.reduce((s, l) => s + l.amount, 0),
      count: inMonth.length,
    };
  });

  // Interest collected vs outstanding (annual loans)
  const annualActive   = annualLoans.filter((l) => l.status === 'active' || l.status === 'approved');
  const totalOutstanding = annualActive.reduce((s, l) => s + (l.outstanding_principal ?? l.amount), 0);

  // Top borrowers by principal
  const borrowerMap: Record<string, { name: string; total: number; count: number }> = {};
  disbursed.forEach((l) => {
    const name = l.borrower_name || 'Unknown';
    if (!borrowerMap[name]) borrowerMap[name] = { name, total: 0, count: 0 };
    borrowerMap[name].total += l.amount;
    borrowerMap[name].count += 1;
  });
  const topBorrowers = Object.values(borrowerMap)
    .sort((a, b) => b.total - a.total)
    .slice(0, 5);

  const lateToShow  = showAllLate  ? latePay  : latePay.slice(0, 3);
  const earlyToShow = showAllEarly ? earlyPay : earlyPay.slice(0, 3);

  return (
    <ScrollView
      style={s.root}
      contentContainerStyle={s.scroll}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.gold} colors={[C.gold]} />
      }
    >
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />

      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <View style={s.header}>
        <View>
          <Text style={s.headerTitle}>Analytics</Text>
          <Text style={s.headerSub}>{loans.length} total loans tracked</Text>
        </View>
        <View style={s.headerBadge}>
          <Feather name="bar-chart-2" size={16} color={C.gold} />
        </View>
      </View>

      {loading ? (
        <ActivityIndicator color={C.gold} style={{ marginTop: 60 }} />
      ) : (
        <>
          {/* ── Overview stats ──────────────────────────────────────────────── */}
          <View style={s.statsGrid}>
            <View style={[s.statCard, { marginRight: 5 }]}>
              <View style={[s.statIcon, { backgroundColor: C.goldBg }]}>
                <Feather name="trending-up" size={12} color={C.gold} />
              </View>
              <Text style={s.statVal}>
                ${totalPrincipal.toLocaleString('en-US', { minimumFractionDigits: 0 })}
              </Text>
              <Text style={s.statLbl}>TOTAL PRINCIPAL</Text>
            </View>
            <View style={[s.statCard, { marginLeft: 5 }]}>
              <View style={[s.statIcon, { backgroundColor: C.greenBg }]}>
                <Feather name="dollar-sign" size={12} color={C.green} />
              </View>
              <Text style={[s.statVal, { color: C.green }]}>
                ${totalInterest.toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </Text>
              <Text style={s.statLbl}>INTEREST EARNED</Text>
            </View>
          </View>

          <View style={s.statsGrid}>
            <View style={[s.statCard, { marginRight: 5 }]}>
              <View style={[s.statIcon, { backgroundColor: C.blueBg }]}>
                <Feather name="activity" size={12} color={C.blue} />
              </View>
              <Text style={s.statVal}>{active.length}</Text>
              <Text style={s.statLbl}>ACTIVE LOANS</Text>
            </View>
            <View style={[s.statCard, { marginLeft: 5 }]}>
              <View style={[s.statIcon, { backgroundColor: C.purpleBg }]}>
                <Feather name="layers" size={12} color={C.purple} />
              </View>
              <Text style={s.statVal}>
                ${avgLoanSize.toLocaleString('en-US', { minimumFractionDigits: 0 })}
              </Text>
              <Text style={s.statLbl}>AVG LOAN SIZE</Text>
            </View>
          </View>

          {/* ── Monthly disbursement chart ───────────────────────────────────── */}
          <View style={s.card}>
            <SectionHead icon="bar-chart-2" title="MONTHLY DISBURSEMENTS" />
            <MonthlyChart data={monthlyData} />
            <View style={s.chartLegend}>
              <View style={s.legendDot} />
              <Text style={s.legendTxt}>Principal disbursed per month</Text>
            </View>
          </View>

          {/* ── Loan type breakdown ─────────────────────────────────────────── */}
          <View style={s.card}>
            <SectionHead icon="pie-chart" title="LOAN TYPE BREAKDOWN" />
            <View style={s.typeBreakRow}>
              {/* Short-term */}
              <View style={[s.typeBreakCard, { marginRight: 6, borderColor: C.blue + '40' }]}>
                <View style={[s.typeBreakIcon, { backgroundColor: C.blueBg }]}>
                  <Feather name="clock" size={14} color={C.blue} />
                </View>
                <Text style={[s.typeBreakCount, { color: C.blue }]}>{shortTermLoans.length}</Text>
                <Text style={s.typeBreakLabel}>SHORT-TERM</Text>
                <Text style={s.typeBreakSub}>
                  ${shortTermLoans.reduce((s, l) => s + l.amount, 0).toLocaleString()}
                </Text>
              </View>
              {/* Annual */}
              <View style={[s.typeBreakCard, { marginLeft: 6, borderColor: C.gold + '40' }]}>
                <View style={[s.typeBreakIcon, { backgroundColor: C.goldBg }]}>
                  <Feather name="calendar" size={14} color={C.gold} />
                </View>
                <Text style={[s.typeBreakCount, { color: C.gold }]}>{annualLoans.length}</Text>
                <Text style={s.typeBreakLabel}>ANNUAL</Text>
                <Text style={s.typeBreakSub}>
                  ${annualLoans.reduce((s, l) => s + l.amount, 0).toLocaleString()}
                </Text>
              </View>
            </View>
            {totalOutstanding > 0 && (
              <View style={s.outstandingRow}>
                <Feather name="alert-circle" size={11} color={C.amber} />
                <Text style={s.outstandingTxt}>
                  ${totalOutstanding.toLocaleString()} outstanding principal across {annualActive.length} annual loan{annualActive.length !== 1 ? 's' : ''}
                </Text>
              </View>
            )}
          </View>

          {/* ── Payment performance ─────────────────────────────────────────── */}
          <View style={s.card}>
            <SectionHead icon="check-circle" title="PAYMENT PERFORMANCE" count={closedShort.length} />
            {closedShort.length === 0 ? (
              <Text style={s.emptyNote}>No closed short-term loans yet</Text>
            ) : (
              <>
                <PerfBar
                  late={latePay.length}
                  onTime={onTimePay.length}
                  early={earlyPay.length}
                  total={closedShort.length}
                />
                <View style={s.perfLegend}>
                  <View style={s.perfItem}>
                    <View style={[s.perfDot, { backgroundColor: C.red }]} />
                    <Text style={s.perfTxt}>Late</Text>
                    <Text style={s.perfCount}>{latePay.length}</Text>
                  </View>
                  <View style={s.perfItem}>
                    <View style={[s.perfDot, { backgroundColor: C.green }]} />
                    <Text style={s.perfTxt}>On time</Text>
                    <Text style={s.perfCount}>{onTimePay.length}</Text>
                  </View>
                  <View style={s.perfItem}>
                    <View style={[s.perfDot, { backgroundColor: C.blue }]} />
                    <Text style={s.perfTxt}>Early</Text>
                    <Text style={s.perfCount}>{earlyPay.length}</Text>
                  </View>
                </View>

                {/* Rates */}
                <View style={s.rateRow}>
                  <View style={s.rateCell}>
                    <Text style={[s.rateVal, { color: C.red }]}>
                      {Math.round((latePay.length / closedShort.length) * 100)}%
                    </Text>
                    <Text style={s.rateLbl}>LATE RATE</Text>
                  </View>
                  <View style={[s.rateCell, { borderLeftWidth: 1, borderRightWidth: 1, borderColor: C.border }]}>
                    <Text style={[s.rateVal, { color: C.green }]}>
                      {Math.round(((onTimePay.length + earlyPay.length) / closedShort.length) * 100)}%
                    </Text>
                    <Text style={s.rateLbl}>ON-TIME RATE</Text>
                  </View>
                  <View style={s.rateCell}>
                    {latePay.length > 0 ? (
                      <>
                        <Text style={[s.rateVal, { color: C.amber }]}>
                          {Math.round(latePay.reduce((s, l) => s + daysBetween(l.due_date!, l.return_date!), 0) / latePay.length)}d
                        </Text>
                        <Text style={s.rateLbl}>AVG DAYS LATE</Text>
                      </>
                    ) : (
                      <>
                        <Text style={[s.rateVal, { color: C.blue }]}>—</Text>
                        <Text style={s.rateLbl}>AVG DAYS LATE</Text>
                      </>
                    )}
                  </View>
                </View>
              </>
            )}
          </View>

          {/* ── Late payments ───────────────────────────────────────────────── */}
          {latePay.length > 0 && (
            <View style={s.card}>
              <SectionHead icon="alert-triangle" title="LATE PAYMENTS" count={latePay.length} />
              {lateToShow.map((loan) => {
                const daysLate = daysBetween(loan.due_date!, loan.return_date!);
                return (
                  <LoanRow
                    key={loan.id}
                    loan={loan}
                    accentColor={C.red}
                    badge={`${daysLate}d late`}
                  />
                );
              })}
              {latePay.length > 3 && (
                <TouchableOpacity style={s.showMore} onPress={() => setShowAllLate((v) => !v)}>
                  <Text style={s.showMoreTxt}>
                    {showAllLate ? 'Show less' : `Show ${latePay.length - 3} more`}
                  </Text>
                  <Feather name={showAllLate ? 'chevron-up' : 'chevron-down'} size={12} color={C.gold} />
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* ── Early payments ──────────────────────────────────────────────── */}
          {earlyPay.length > 0 && (
            <View style={s.card}>
              <SectionHead icon="zap" title="EARLY PAYMENTS" count={earlyPay.length} />
              {earlyToShow.map((loan) => {
                const daysEarly = daysBetween(loan.return_date!, loan.due_date!);
                return (
                  <LoanRow
                    key={loan.id}
                    loan={loan}
                    accentColor={C.blue}
                    badge={`${daysEarly}d early`}
                  />
                );
              })}
              {earlyPay.length > 3 && (
                <TouchableOpacity style={s.showMore} onPress={() => setShowAllEarly((v) => !v)}>
                  <Text style={s.showMoreTxt}>
                    {showAllEarly ? 'Show less' : `Show ${earlyPay.length - 3} more`}
                  </Text>
                  <Feather name={showAllEarly ? 'chevron-up' : 'chevron-down'} size={12} color={C.gold} />
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* ── Top borrowers ───────────────────────────────────────────────── */}
          {topBorrowers.length > 0 && (
            <View style={s.card}>
              <SectionHead icon="users" title="TOP BORROWERS" />
              {topBorrowers.map((b, i) => {
                const ratio = b.total / topBorrowers[0].total;
                return (
                  <View key={b.name} style={tb2.row}>
                    <Text style={tb2.rank}>#{i + 1}</Text>
                    <View style={tb2.info}>
                      <View style={tb2.nameRow}>
                        <Text style={tb2.name}>{b.name}</Text>
                        <Text style={tb2.count}>{b.count} loan{b.count !== 1 ? 's' : ''}</Text>
                      </View>
                      <View style={tb2.barTrack}>
                        <View style={[tb2.barFill, { width: `${ratio * 100}%` }]} />
                      </View>
                    </View>
                    <Text style={tb2.amount}>${b.total.toLocaleString()}</Text>
                  </View>
                );
              })}
            </View>
          )}

          {/* ── Interest summary ────────────────────────────────────────────── */}
          <View style={s.card}>
            <SectionHead icon="percent" title="INTEREST SUMMARY" />
            <View style={s.intGrid}>
              <View style={s.intCell}>
                <Text style={s.intVal}>${totalInterest.toFixed(2)}</Text>
                <Text style={s.intLbl}>TOTAL EARNED</Text>
              </View>
              <View style={[s.intCell, { borderLeftWidth: 1, borderColor: C.border }]}>
                <Text style={[s.intVal, { color: C.gold }]}>
                  {totalPrincipal > 0 ? ((totalInterest / totalPrincipal) * 100).toFixed(1) : '0.0'}%
                </Text>
                <Text style={s.intLbl}>EFFECTIVE YIELD</Text>
              </View>
            </View>
            <View style={[s.intGrid, { marginTop: 10 }]}>
              <View style={s.intCell}>
                <Text style={s.intVal}>{completed.length}</Text>
                <Text style={s.intLbl}>CLOSED LOANS</Text>
              </View>
              <View style={[s.intCell, { borderLeftWidth: 1, borderColor: C.border }]}>
                <Text style={[s.intVal, { color: C.amber }]}>
                  ${totalOutstanding.toLocaleString()}
                </Text>
                <Text style={s.intLbl}>OUTSTANDING PRINCIPAL</Text>
              </View>
            </View>
          </View>
        </>
      )}
    </ScrollView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const tb2 = StyleSheet.create({
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.border,
  },
  rank: { fontSize: 11, fontWeight: '700', color: C.textMuted, width: 20, textAlign: 'center' },
  info: { flex: 1 },
  nameRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 5 },
  name: { fontSize: 13, fontWeight: '500', color: C.textPrimary },
  count: { fontSize: 10, color: C.textMuted },
  barTrack: { height: 4, backgroundColor: C.surfaceHi, borderRadius: 2, overflow: 'hidden' },
  barFill: { height: 4, backgroundColor: C.goldDim, borderRadius: 2 },
  amount: { fontSize: 13, fontWeight: '600', color: C.gold, minWidth: 60, textAlign: 'right' },
});

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  scroll: { paddingBottom: 40 },
  // Header
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 22,
    paddingTop: Platform.OS === 'ios' ? 60 : 44,
    paddingBottom: 20,
    borderBottomWidth: 1, borderBottomColor: C.border,
    marginBottom: 16,
  },
  headerTitle: { fontSize: 26, fontWeight: '300', color: C.textPrimary, letterSpacing: 0.3, marginBottom: 2 },
  headerSub: { fontSize: 12, color: C.textSecondary },
  headerBadge: {
    width: 36, height: 36, borderRadius: 2,
    backgroundColor: C.goldBg, justifyContent: 'center', alignItems: 'center',
    borderWidth: 1, borderColor: C.border,
  },
  // Stats 2×2 grid
  statsGrid: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginBottom: 8,
  },
  statCard: {
    flex: 1, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border,
    borderRadius: 2, padding: 14,
  },
  statIcon: { width: 26, height: 26, borderRadius: 2, justifyContent: 'center', alignItems: 'center', marginBottom: 8 },
  statVal: { fontSize: 17, fontWeight: '600', color: C.textPrimary, letterSpacing: 0.3, marginBottom: 3 },
  statLbl: { fontSize: 8, letterSpacing: 2, color: C.textMuted, fontWeight: '700' },
  // Cards
  card: {
    marginHorizontal: 16, marginTop: 10,
    backgroundColor: C.surface, borderWidth: 1, borderColor: C.border,
    borderRadius: 2, padding: 18,
  },
  // Chart legend
  chartLegend: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  legendDot: { width: 8, height: 8, borderRadius: 1, backgroundColor: C.goldDim },
  legendTxt: { fontSize: 10, color: C.textMuted, letterSpacing: 0.3 },
  // Type breakdown
  typeBreakRow: { flexDirection: 'row' },
  typeBreakCard: {
    flex: 1, padding: 14, borderRadius: 2, borderWidth: 1,
    backgroundColor: C.surfaceHi, alignItems: 'center',
  },
  typeBreakIcon: { width: 30, height: 30, borderRadius: 2, justifyContent: 'center', alignItems: 'center', marginBottom: 8 },
  typeBreakCount: { fontSize: 22, fontWeight: '300', letterSpacing: 0.4, marginBottom: 4 },
  typeBreakLabel: { fontSize: 8, letterSpacing: 2, color: C.textMuted, fontWeight: '700', marginBottom: 4 },
  typeBreakSub: { fontSize: 11, color: C.textSecondary },
  outstandingRow: {
    flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12,
    backgroundColor: C.amberBg, borderRadius: 2, padding: 10,
  },
  outstandingTxt: { fontSize: 11, color: C.amber, flex: 1, lineHeight: 16 },
  // Performance bar legend
  perfLegend: { flexDirection: 'row', gap: 16, marginTop: 10 },
  perfItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  perfDot: { width: 8, height: 8, borderRadius: 4 },
  perfTxt: { fontSize: 11, color: C.textSecondary },
  perfCount: { fontSize: 11, fontWeight: '700', color: C.textPrimary },
  // Rate row
  rateRow: {
    flexDirection: 'row', marginTop: 14,
    backgroundColor: C.surfaceHi, borderRadius: 2, overflow: 'hidden',
  },
  rateCell: { flex: 1, alignItems: 'center', paddingVertical: 10 },
  rateVal: { fontSize: 18, fontWeight: '300', letterSpacing: 0.4, marginBottom: 2 },
  rateLbl: { fontSize: 7, letterSpacing: 1.5, color: C.textMuted, fontWeight: '700' },
  // Show more
  showMore: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5,
    marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: C.border,
  },
  showMoreTxt: { fontSize: 11, color: C.gold, fontWeight: '600' },
  // Interest summary
  intGrid: { flexDirection: 'row' },
  intCell: { flex: 1, alignItems: 'center', paddingVertical: 6 },
  intVal: { fontSize: 17, fontWeight: '500', color: C.textPrimary, letterSpacing: 0.3, marginBottom: 4 },
  intLbl: { fontSize: 8, letterSpacing: 1.8, color: C.textMuted, fontWeight: '700' },
  // Empty note
  emptyNote: { fontSize: 12, color: C.textMuted, textAlign: 'center', paddingVertical: 10 },
});
