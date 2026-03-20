import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView,
  ActivityIndicator, StatusBar, RefreshControl, Platform, Alert, Animated,
  KeyboardAvoidingView, Linking,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { supabase } from '../lib/supabaseClient';

// ─── Design tokens ────────────────────────────────────────────────────────────
const C = {
  bg: '#18191F', surface: '#21222A', surfaceHi: '#272830',
  border: '#2C2D3A', borderActive: '#C8A96E',
  gold: '#C8A96E', goldDim: '#9A8052', goldBg: '#2A2216',
  textPrimary: '#F2EDE6', textSecondary: '#7C7C8E', textMuted: '#52525F',
  green: '#4CAF80', greenBg: '#182A20',
  amber: '#C8A96E', amberBg: '#2C2212',
  red: '#E05252', redBg: '#2E1414',
  blue: '#6B9FD4', blueBg: '#182230',
};

// ─── Types ────────────────────────────────────────────────────────────────────
type LoanType   = 'short_term' | 'annual' | 'installment';
type LoanStatus = 'active' | 'completed' | 'overdue' | 'pending';
type Loan = {
  id: string;
  loan_type?: LoanType;
  client_id?: string | null;
  borrower_name?: string;
  amount: number;
  purpose: string;
  interest_rate?: number;
  outstanding_principal?: number;
  start_date?: string;
  due_date?: string;
  return_date?: string;
  notes?: string;
  status: LoanStatus;
  // installment fields
  installment_period?: 'daily' | 'monthly';
  installment_count?: number;
  installment_amount?: number;
  installments_paid?: number;
  created_at: string;
};
type Mode = 'list' | 'create' | 'edit' | 'backfill';
type FilterKey = 'all' | 'short_term' | 'annual' | 'installment' | 'active' | 'completed';
type Payment = {
  id: string;
  loan_id: string;
  payment_date: string;
  payment_type: 'interest' | 'principal' | 'installment';
  amount: number;
  principal_balance_after?: number | null;
  installment_number?: number | null;
  is_late: boolean;
  notes?: string | null;
  created_at: string;
};
type ClientRecord = {
  id: string;
  name: string;
  phone?: string | null;
  email?: string | null;
};
type DocType = 'collateral' | 'contract' | 'id' | 'photo' | 'other';
type LoanDocument = {
  id: string;
  loan_id: string;
  user_id: string;
  file_name: string;
  file_path: string;
  file_type?: string | null;
  file_size?: number | null;
  doc_type: DocType;
  notes?: string | null;
  created_at: string;
};
const DOC_TYPES: { key: DocType; label: string; icon: string }[] = [
  { key: 'collateral', label: 'Collateral', icon: 'home'       },
  { key: 'contract',  label: 'Contract',   icon: 'file-text'  },
  { key: 'id',        label: 'ID / KYC',   icon: 'credit-card'},
  { key: 'photo',     label: 'Photo',      icon: 'camera'     },
  { key: 'other',     label: 'Other',      icon: 'paperclip'  },
];

// ─── Date helpers ─────────────────────────────────────────────────────────────
function localDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function todayStr() { return localDateStr(new Date()); }
function addDays(s: string, d: number) {
  const dt = new Date(s + 'T00:00:00'); dt.setDate(dt.getDate() + d);
  return localDateStr(dt);
}
function fmtDate(s?: string) {
  if (!s) return '—';
  try { return new Date(s + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); }
  catch { return s; }
}
function daysBetween(a: string, b: string) {
  return Math.ceil((new Date(b + 'T00:00:00').getTime() - new Date(a + 'T00:00:00').getTime()) / 86400000);
}
function daysFromToday(s: string) { return daysBetween(todayStr(), s); }
function addMonths(dateStr: string, n: number): string {
  const d = new Date(dateStr + 'T00:00:00');
  d.setMonth(d.getMonth() + n);
  return localDateStr(d);
}

function generateMonths(startDate: string): { n: number; dueDate: string; label: string }[] {
  const result: { n: number; dueDate: string; label: string }[] = [];
  const today = new Date();
  let n = 1;
  while (true) {
    const due = new Date(startDate + 'T00:00:00');
    due.setMonth(due.getMonth() + n);
    if (due > today) break;
    result.push({
      n,
      dueDate: localDateStr(due),
      label: due.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
    });
    n++;
    if (n > 120) break; // safety cap at 10 years
  }
  return result;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function getRate(loan: Loan) { return loan.interest_rate ?? 0.05; }   // flat rate for short-term; monthly for annual
function getShortTermInterest(loan: Loan) {
  // Flat interest on principal: principal × rate (not daily accrual)
  return loan.amount * getRate(loan);
}
function getShortTermTotal(loan: Loan) {
  return loan.amount + getShortTermInterest(loan);
}
function getMonthlyInterest(loan: Loan) {
  const outstanding = loan.outstanding_principal ?? loan.amount;
  return outstanding * getRate(loan);   // rate IS monthly, no /12
}
function nextInstallmentDue(loan: Loan): string | undefined {
  const paid  = loan.installments_paid ?? 0;
  const count = loan.installment_count ?? 0;
  const per   = loan.installment_period ?? 'monthly';
  const start = loan.start_date ?? loan.created_at.split('T')[0];
  if (paid >= count) return undefined;
  const next = paid + 1;
  return per === 'monthly' ? addMonths(start, next) : addDays(start, next);
}

// ─── Status badge ─────────────────────────────────────────────────────────────
function StatusBadge({ status }: { status: string }) {
  const m: Record<string, { bg: string; color: string }> = {
    active:    { bg: C.greenBg,  color: C.green },
    completed: { bg: C.blueBg,   color: C.blue  },
    overdue:   { bg: C.redBg,    color: C.red   },
    pending:   { bg: C.amberBg,  color: C.amber },
  };
  const t = m[status] ?? m.pending;
  return (
    <View style={[bd.wrap, { backgroundColor: t.bg }]}>
      <Text style={[bd.txt, { color: t.color }]}>{status.toUpperCase()}</Text>
    </View>
  );
}
const bd = StyleSheet.create({
  wrap: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 2 },
  txt: { fontSize: 9, fontWeight: '700', letterSpacing: 1.5 },
});

// ─── Type badge ───────────────────────────────────────────────────────────────
function TypeBadge({ type }: { type?: LoanType }) {
  const cfg = type === 'short_term'
    ? { bg: C.blueBg,   color: C.blue,   label: 'SHORT-TERM'   }
    : type === 'installment'
    ? { bg: '#1E1A2E',  color: '#9B7FD4', label: 'INSTALLMENT'  }
    : { bg: '#2A2216',  color: C.gold,    label: 'ANNUAL'       };
  return (
    <View style={[tb.wrap, { backgroundColor: cfg.bg }]}>
      <Text style={[tb.txt, { color: cfg.color }]}>{cfg.label}</Text>
    </View>
  );
}
const tb = StyleSheet.create({
  wrap: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 2 },
  txt: { fontSize: 8, fontWeight: '700', letterSpacing: 1.2 },
});

// ─── Small inline input ───────────────────────────────────────────────────────
function InlineInput({
  label, value, onChange, placeholder, numeric, suffix, multiline,
}: {
  label: string; value: string; onChange: (v: string) => void;
  placeholder?: string; numeric?: boolean; suffix?: string; multiline?: boolean;
}) {
  return (
    <View style={ii.wrap}>
      <Text style={ii.label}>{label}</Text>
      <View style={ii.row}>
        <TextInput
          style={[ii.input, multiline && ii.multi]}
          value={value} onChangeText={onChange}
          placeholder={placeholder} placeholderTextColor={C.textMuted}
          keyboardType={numeric ? 'decimal-pad' : 'default'}
          selectionColor={C.gold} multiline={multiline}
          textAlignVertical={multiline ? 'top' : 'auto'}
        />
        {suffix ? <Text style={ii.suffix}>{suffix}</Text> : null}
      </View>
    </View>
  );
}
const ii = StyleSheet.create({
  wrap: { marginBottom: 16 },
  label: { fontSize: 9, letterSpacing: 2, color: C.textMuted, fontWeight: '700', marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: C.border, paddingBottom: 8 },
  input: { flex: 1, fontSize: 15, color: C.textPrimary, padding: 0 },
  multi: { minHeight: 60, paddingTop: 4 },
  suffix: { fontSize: 12, color: C.goldDim, marginLeft: 6 },
});

// ─── FILTERS ──────────────────────────────────────────────────────────────────
const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all',         label: 'All'         },
  { key: 'short_term',  label: 'Short-term'  },
  { key: 'annual',      label: 'Annual'      },
  { key: 'installment', label: 'Installment' },
  { key: 'active',      label: 'Active'      },
  { key: 'completed',   label: 'Closed'      },
];

const PURPOSES = ['Personal','Business','Medical','Education','Home','Vehicle'];
const SHORT_DAY_PICKS = [1, 3, 7, 14, 30];

// ─── ApplicationsScreen ───────────────────────────────────────────────────────
export default function ApplicationsScreen() {
  const [mode,  setMode]  = useState<Mode>('list');
  const [loans, setLoans] = useState<Loan[]>([]);
  const [loading,    setLoading]    = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [editTarget, setEditTarget] = useState<Loan | null>(null);
  const [saving, setSaving] = useState(false);

  // ── Create form state ──────────────────────────────────────────────────
  const [cType,       setCType]       = useState<LoanType>('annual');
  const [cBorrower,   setCBorrower]   = useState('');
  const [cAmount,     setCAmount]     = useState('');
  const [cPurpose,    setCPurpose]    = useState('');
  const [cRate,       setCRate]       = useState('5');
  const [cDays,       setCDays]       = useState(7);
  const [cCustomD,    setCCustomD]    = useState('');
  const [cStart,      setCStart]      = useState(todayStr());
  const [cNotes,      setCNotes]      = useState('');
  const [cErrors,     setCErrors]     = useState<Record<string,string>>({});
  const [cInstPeriod, setCInstPeriod] = useState<'daily'|'monthly'>('monthly');
  const [cInstCount,  setCInstCount]  = useState('12');
  // Client picker
  const [clients,          setClients]          = useState<ClientRecord[]>([]);
  const [cClientId,        setCClientId]        = useState<string | null>(null);
  const [showClientPicker, setShowClientPicker] = useState(false);
  const [clientSearch,     setClientSearch]     = useState('');

  // ── Edit form state ────────────────────────────────────────────────────
  // Short-term edit
  const [eStatus,       setEStatus]       = useState('active');
  const [eReturnDate,   setEReturnDate]   = useState(todayStr());
  const [eReturnAmount, setEReturnAmount] = useState('');
  const [eDueDate,      setEDueDate]      = useState('');
  const [eNotes,        setENotes]        = useState('');
  // Annual payment tracking
  const [payments,        setPayments]        = useState<Payment[]>([]);
  const [loadingPay,      setLoadingPay]      = useState(false);
  const [showAddPayment,  setShowAddPayment]  = useState(false);
  const [pType,           setPType]           = useState<'interest' | 'principal'>('interest');
  const [pDate,           setPDate]           = useState(todayStr());
  const [pAmount,         setPAmount]         = useState('');
  const [pNotes,          setPNotes]          = useState('');
  const [savingPayment,   setSavingPayment]   = useState(false);
  // Installment marking
  const [markingInst,     setMarkingInst]     = useState<number | null>(null);
  const [markDate,        setMarkDate]        = useState(todayStr());
  const [markNotes,       setMarkNotes]       = useState('');
  // Backfill history mode
  const [backfillTarget,   setBackfillTarget]   = useState<Loan | null>(null);
  const [backfillPayments, setBackfillPayments] = useState<Payment[]>([]);
  const [backfillOutstanding, setBackfillOutstanding] = useState(0);
  const [expandedMonth,    setExpandedMonth]    = useState<number | null>(null);
  const [bDate,            setBDate]            = useState('');
  const [bAmount,          setBAmount]          = useState('');
  const [bNotes,           setBNotes]           = useState('');
  const [bSaving,          setBSaving]          = useState(false);
  const [showBfPrincipal,  setShowBfPrincipal]  = useState(false);
  const [bpDate,           setBpDate]           = useState(todayStr());
  const [bpAmount,         setBpAmount]         = useState('');
  const [bpNotes,          setBpNotes]          = useState('');
  // Document attachments
  const [documents,       setDocuments]       = useState<LoanDocument[]>([]);
  const [loadingDocs,     setLoadingDocs]     = useState(false);
  const [uploadingDoc,    setUploadingDoc]    = useState(false);
  const [showDocForm,     setShowDocForm]     = useState(false);
  const [docType,         setDocType]         = useState<DocType>('other');
  const [docNotes,        setDocNotes]        = useState('');

  const fadeIn = useRef(new Animated.Value(0)).current;

  const loadLoans = useCallback(async () => {
    const [{ data: loanData }, { data: clientData }, { data: principalPays }] = await Promise.all([
      supabase.from('loans').select('*').order('created_at', { ascending: false }),
      supabase.from('clients').select('id, name, phone, email').order('name'),
      supabase.from('loan_payments').select('loan_id, amount').eq('payment_type', 'principal'),
    ]);

    // Compute actual outstanding from payment history so it's always accurate
    const deductedMap: Record<string, number> = {};
    ((principalPays ?? []) as { loan_id: string; amount: number }[]).forEach((p) => {
      deductedMap[p.loan_id] = (deductedMap[p.loan_id] ?? 0) + p.amount;
    });
    const loans = ((loanData as Loan[]) ?? []).map((loan) => {
      const totalDeducted = deductedMap[loan.id] ?? 0;
      if (totalDeducted > 0) {
        return { ...loan, outstanding_principal: Math.max(0, loan.amount - totalDeducted) };
      }
      return loan;
    });

    setLoans(loans);
    setClients((clientData as ClientRecord[]) ?? []);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => { loadLoans(); }, [loadLoans]);
  useEffect(() => {
    fadeIn.setValue(0);
    Animated.timing(fadeIn, { toValue: 1, duration: 300, useNativeDriver: true }).start();
  }, [mode]);

  const onRefresh = () => { setRefreshing(true); loadLoans(); };

  // ── Open edit ────────────────────────────────────────────────────────
  function openEdit(loan: Loan) {
    setEditTarget(loan);
    setEStatus(loan.status);
    setEReturnDate(loan.return_date ?? todayStr());
    setEReturnAmount(getShortTermTotal(loan).toFixed(2));
    setEDueDate(loan.due_date ?? '');
    setENotes(loan.notes ?? '');
    setPayments([]);
    setPType('interest');
    setPDate(todayStr());
    setPAmount('');
    setPNotes('');
    setShowAddPayment(false);
    setDocuments([]);
    setShowDocForm(false);
    setDocType('other');
    setDocNotes('');
    if (loan.loan_type === 'annual' || loan.loan_type === 'installment' || !loan.loan_type) {
      loadPaymentsForLoan(loan.id);
    }
    loadDocumentsForLoan(loan.id);
    setMode('edit');
  }

  async function loadPaymentsForLoan(loanId: string) {
    setLoadingPay(true);
    const { data } = await supabase
      .from('loan_payments')
      .select('*')
      .eq('loan_id', loanId)
      .order('payment_date', { ascending: true });
    setPayments((data as Payment[]) ?? []);
    setLoadingPay(false);
  }

  async function handleAddPayment() {
    if (!editTarget) return;
    const amount = parseFloat(pAmount);
    if (!amount || amount <= 0) { Alert.alert('Invalid amount', 'Enter a valid payment amount.'); return; }
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    setSavingPayment(true);
    const rate        = getRate(editTarget);
    const outstanding = editTarget.outstanding_principal ?? editTarget.amount;
    let isLate = false;
    let principalBalanceAfter: number | null = null;

    if (pType === 'interest') {
      // Determine which month's payment this is (1-based)
      const intCount   = payments.filter((p) => p.payment_type === 'interest').length;
      const monthNum   = intCount + 1;
      const start      = editTarget.start_date ?? editTarget.created_at.split('T')[0];
      const expectedDue = addMonths(start, monthNum);
      isLate = pDate > expectedDue;
    } else {
      // Principal: update outstanding in loans table
      const newOutstanding = Math.max(0, outstanding - amount);
      principalBalanceAfter = newOutstanding;
      const newStatus = newOutstanding === 0 ? 'completed' : (editTarget.status as string);
      await supabase.from('loans').update({
        outstanding_principal: newOutstanding,
        status: newStatus,
      }).eq('id', editTarget.id);
      setEditTarget({ ...editTarget, outstanding_principal: newOutstanding, status: newStatus as LoanStatus });
      loadLoans();
    }

    const intCount = payments.filter((p) => p.payment_type === 'interest').length;
    const { error } = await supabase.from('loan_payments').insert([{
      loan_id:                editTarget.id,
      user_id:                user.id,
      payment_date:           pDate,
      payment_type:           pType,
      amount,
      installment_number:     pType === 'interest' ? intCount + 1 : null,
      principal_balance_after: principalBalanceAfter,
      is_late:                isLate,
      notes:                  pNotes.trim() || null,
    }]);

    if (error) { Alert.alert('Error', error.message); }
    else {
      await loadPaymentsForLoan(editTarget.id);
      setPAmount('');
      setPNotes('');
      setPDate(todayStr());
      setShowAddPayment(false);
    }
    setSavingPayment(false);
  }

  async function handleSaveAnnualStatus() {
    if (!editTarget) return;
    setSaving(true);
    const { error } = await supabase.from('loans').update({
      status: eStatus,
      notes:  eNotes.trim() || null,
    }).eq('id', editTarget.id);
    if (error) { Alert.alert('Error', error.message); }
    else { setMode('list'); loadLoans(); }
    setSaving(false);
  }

  function openBackfill(loan: Loan) {
    setBackfillTarget(loan);
    setBackfillOutstanding(loan.outstanding_principal ?? loan.amount);
    setExpandedMonth(null);
    setBDate(''); setBAmount(''); setBNotes('');
    setShowBfPrincipal(false); setBpDate(todayStr()); setBpAmount(''); setBpNotes('');
    loadPaymentsForBackfill(loan.id);
    setMode('backfill');
  }

  async function loadPaymentsForBackfill(loanId: string) {
    setLoadingPay(true);
    const { data } = await supabase
      .from('loan_payments').select('*').eq('loan_id', loanId)
      .order('payment_date', { ascending: true });
    const pays = (data as Payment[]) ?? [];
    setBackfillPayments(pays);
    setLoadingPay(false);
  }

  async function handleBackfillInterest(monthN: number, dueDate: string) {
    if (!backfillTarget) return;
    const amount = parseFloat(bAmount);
    if (!amount || amount <= 0) { Alert.alert('Invalid amount', 'Enter a valid interest amount.'); return; }
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    setBSaving(true);
    const isLate = bDate > dueDate;

    const { error } = await supabase.from('loan_payments').insert([{
      loan_id:            backfillTarget.id,
      user_id:            user.id,
      payment_date:       bDate,
      payment_type:       'interest',
      amount,
      installment_number: monthN,   // reuse field to track month#
      is_late:            isLate,
      notes:              bNotes.trim() || null,
    }]);

    if (error) { Alert.alert('Error', error.message); }
    else {
      await loadPaymentsForBackfill(backfillTarget.id);
      setExpandedMonth(null);
      setBDate(''); setBAmount(''); setBNotes('');
    }
    setBSaving(false);
  }

  async function handleBackfillPrincipal() {
    if (!backfillTarget) return;
    const amount = parseFloat(bpAmount);
    if (!amount || amount <= 0) { Alert.alert('Invalid amount', 'Enter a valid principal amount.'); return; }
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    setBSaving(true);
    const newOutstanding = Math.max(0, backfillOutstanding - amount);

    const { error: payErr } = await supabase.from('loan_payments').insert([{
      loan_id:                 backfillTarget.id,
      user_id:                 user.id,
      payment_date:            bpDate,
      payment_type:            'principal',
      amount,
      principal_balance_after: newOutstanding,
      is_late:                 false,
      notes:                   bpNotes.trim() || null,
    }]);

    if (!payErr) {
      await supabase.from('loans').update({
        outstanding_principal: newOutstanding,
        status: newOutstanding === 0 ? 'completed' : backfillTarget.status,
      }).eq('id', backfillTarget.id);
      setBackfillTarget({ ...backfillTarget, outstanding_principal: newOutstanding });
      setBackfillOutstanding(newOutstanding);
      await loadPaymentsForBackfill(backfillTarget.id);
      setShowBfPrincipal(false);
      setBpDate(todayStr()); setBpAmount(''); setBpNotes('');
      loadLoans();
    } else {
      Alert.alert('Error', payErr.message);
    }
    setBSaving(false);
  }

  async function handleMarkInstallmentPaid() {
    if (!editTarget || !markingInst) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    setSavingPayment(true);
    const instPer   = editTarget.installment_period ?? 'monthly';
    const instTotal = editTarget.installment_count ?? 0;
    const instAmt   = editTarget.installment_amount ?? 0;
    const start     = editTarget.start_date ?? editTarget.created_at.split('T')[0];
    const expectedDue = instPer === 'monthly' ? addMonths(start, markingInst) : addDays(start, markingInst);
    const isLate    = markDate > expectedDue;
    const newPaid   = (editTarget.installments_paid ?? 0) + 1;
    const isComplete = newPaid >= instTotal;

    const { error } = await supabase.from('loan_payments').insert([{
      loan_id:             editTarget.id,
      user_id:             user.id,
      payment_date:        markDate,
      payment_type:        'installment',
      amount:              instAmt,
      installment_number:  markingInst,
      is_late:             isLate,
      notes:               markNotes.trim() || null,
    }]);

    if (!error) {
      await supabase.from('loans').update({
        installments_paid: newPaid,
        status: isComplete ? 'completed' : editTarget.status,
      }).eq('id', editTarget.id);
      setEditTarget({
        ...editTarget,
        installments_paid: newPaid,
        status: isComplete ? 'completed' : editTarget.status,
      });
      await loadPaymentsForLoan(editTarget.id);
      setMarkingInst(null);
      setMarkNotes('');
      if (isComplete) {
        Alert.alert('Loan Complete!', 'All installments have been paid.');
        setMode('list');
        loadLoans();
      }
    } else {
      Alert.alert('Error', error.message);
    }
    setSavingPayment(false);
  }

  // ── Document functions ───────────────────────────────────────────────
  async function loadDocumentsForLoan(loanId: string) {
    setLoadingDocs(true);
    const { data } = await supabase
      .from('loan_documents')
      .select('*')
      .eq('loan_id', loanId)
      .order('created_at', { ascending: false });
    setDocuments((data as LoanDocument[]) ?? []);
    setLoadingDocs(false);
  }

  async function uploadFile(uri: string, fileName: string, mimeType: string) {
    if (!editTarget) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    setUploadingDoc(true);
    try {
      const response = await fetch(uri);
      const blob = await response.blob();
      const ext = fileName.split('.').pop() ?? 'bin';
      const path = `${user.id}/${editTarget.id}/${Date.now()}_${fileName}`;

      const { error: upErr } = await supabase.storage
        .from('loan-documents')
        .upload(path, blob, { contentType: mimeType, upsert: false });

      if (upErr) { Alert.alert('Upload failed', upErr.message); return; }

      const { error: dbErr } = await supabase.from('loan_documents').insert([{
        loan_id:   editTarget.id,
        user_id:   user.id,
        file_name: fileName,
        file_path: path,
        file_type: mimeType,
        file_size: blob.size,
        doc_type:  docType,
        notes:     docNotes.trim() || null,
      }]);

      if (dbErr) { Alert.alert('Error saving document info', dbErr.message); }
      else {
        await loadDocumentsForLoan(editTarget.id);
        setShowDocForm(false);
        setDocNotes('');
        setDocType('other');
      }
    } catch (e: any) {
      Alert.alert('Error', e.message ?? 'Failed to upload file');
    } finally {
      setUploadingDoc(false);
    }
  }

  async function handlePickDocument() {
    const result = await DocumentPicker.getDocumentAsync({
      type: '*/*',
      copyToCacheDirectory: true,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    await uploadFile(asset.uri, asset.name, asset.mimeType ?? 'application/octet-stream');
  }

  async function handlePickImage() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission required', 'Allow photo library access to attach images.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
      allowsEditing: false,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    const name  = asset.fileName ?? `photo_${Date.now()}.jpg`;
    await uploadFile(asset.uri, name, asset.mimeType ?? 'image/jpeg');
  }

  async function handleTakePhoto() {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission required', 'Allow camera access to take photos.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      quality: 0.85,
      allowsEditing: false,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    const name  = `photo_${Date.now()}.jpg`;
    await uploadFile(asset.uri, name, asset.mimeType ?? 'image/jpeg');
  }

  async function handleViewDocument(doc: LoanDocument) {
    const { data, error } = await supabase.storage
      .from('loan-documents')
      .createSignedUrl(doc.file_path, 60 * 60); // 1 hour
    if (error || !data?.signedUrl) {
      Alert.alert('Error', 'Could not open document.');
      return;
    }
    const supported = await Linking.canOpenURL(data.signedUrl);
    if (supported) Linking.openURL(data.signedUrl);
    else Alert.alert('Cannot open', 'No app available to open this file type.');
  }

  async function handleDeleteDocument(doc: LoanDocument) {
    Alert.alert(
      'Delete document',
      `Remove "${doc.file_name}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete', style: 'destructive',
          onPress: async () => {
            const { error: stErr } = await supabase.storage
              .from('loan-documents')
              .remove([doc.file_path]);
            if (stErr) { Alert.alert('Storage error', stErr.message); return; }
            await supabase.from('loan_documents').delete().eq('id', doc.id);
            setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
          },
        },
      ]
    );
  }

  function resetCreate() {
    setCType('annual'); setCBorrower(''); setCAmount(''); setCPurpose('');
    setCRate('5'); setCDays(7); setCCustomD(''); setCStart(todayStr()); setCNotes('');
    setCInstPeriod('monthly'); setCInstCount('12'); setCErrors({});
    setCClientId(null); setClientSearch(''); setShowClientPicker(false);
  }

  // ── Create submit ────────────────────────────────────────────────────
  async function handleCreate() {
    const e: Record<string,string> = {};
    if (!cBorrower.trim())        e.borrower = 'Required';
    const p = parseFloat(cAmount);
    if (!p || p <= 0)             e.amount   = 'Enter a valid amount';
    if (!cPurpose)                e.purpose  = 'Select a purpose';
    const r = parseFloat(cRate);
    if (!r || r <= 0)             e.rate     = 'Enter a valid rate';
    // Date validation
    if (!cStart) {
      e.start = 'Start date is required';
    } else if (!/^\d{4}-\d{2}-\d{2}$/.test(cStart)) {
      e.start = 'Use format YYYY-MM-DD (e.g. 2025-03-10)';
    } else {
      const d = new Date(cStart + 'T00:00:00');
      if (isNaN(d.getTime()) || d.getFullYear() < 2000 || d.getFullYear() > 2100) {
        e.start = 'Invalid date — use YYYY-MM-DD';
      }
    }
    if (cType === 'installment') {
      const n = parseInt(cInstCount);
      if (!n || n <= 0) e.instCount = 'Enter number of installments';
    }
    setCErrors(e);
    if (Object.keys(e).length) return;

    setSaving(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setSaving(false); return; }

    const monthlyRate  = r / 100;
    const instPeriods  = parseInt(cInstCount) || 0;
    const ratePerPer   = cInstPeriod === 'monthly' ? monthlyRate : monthlyRate / 30;
    const instTotInt   = p * ratePerPer * instPeriods;
    const instAmt      = instPeriods > 0 ? (p + instTotInt) / instPeriods : 0;
    const instEndDate  = cStart && instPeriods > 0
      ? (cInstPeriod === 'monthly' ? addMonths(cStart, instPeriods) : addDays(cStart, instPeriods))
      : null;

    const base = {
      user_id: user.id,
      loan_type: cType,
      client_id: cClientId ?? null,
      borrower_name: cBorrower.trim(),
      amount: p,
      purpose: cPurpose,
      interest_rate: monthlyRate,
      outstanding_principal: p,
      start_date: cStart,
      duration_months: 0,          // required by DB schema; not used for new loan types
      notes: cNotes.trim() || null,
      status: 'active',
    };
    let payload: any = base;
    if (cType === 'short_term') {
      payload = { ...base, due_date: cStart ? addDays(cStart, cDays) : null };
    } else if (cType === 'installment') {
      payload = {
        ...base,
        installment_period:  cInstPeriod,
        installment_count:   instPeriods,
        installment_amount:  instAmt,
        installments_paid:   0,
        due_date:            instEndDate,
      };
    }

    const { error } = await supabase.from('loans').insert([payload]);
    if (error) { Alert.alert('Error', error.message); }
    else { resetCreate(); setMode('list'); loadLoans(); }
    setSaving(false);
  }

  // ── Edit submit (short-term) ────────────────────────────────────────
  async function handleUpdateShortTerm() {
    if (!editTarget) return;
    setSaving(true);

    const updates: Record<string,any> = {
      status: eStatus,
      notes:  eNotes.trim() || null,
    };

    if (eStatus === 'completed' || eStatus === 'overdue') {
      updates.return_date = eReturnDate;
      updates.outstanding_principal = 0;

      // Record the actual amount received as a payment
      const received = parseFloat(eReturnAmount);
      if (received > 0) {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const expectedTotal = getShortTermTotal(editTarget);
          const isLate = eReturnDate > (editTarget.due_date ?? eReturnDate);
          await supabase.from('loan_payments').insert([{
            loan_id:                 editTarget.id,
            user_id:                 user.id,
            payment_date:            eReturnDate,
            payment_type:            'principal',
            amount:                  received,
            principal_balance_after: 0,
            is_late:                 isLate,
            notes: received !== expectedTotal
              ? `Expected $${expectedTotal.toFixed(2)} · Actual $${received.toFixed(2)}`
              : null,
          }]);
        }
      }
    }

    if (eDueDate) updates.due_date = eDueDate;

    const { error } = await supabase.from('loans').update(updates).eq('id', editTarget.id);
    if (error) { Alert.alert('Error', error.message); }
    else { setMode('list'); loadLoans(); }
    setSaving(false);
  }


  // ── Filtered loans ────────────────────────────────────────────────────
  const filtered = loans.filter((l) => {
    if (filter === 'all')         return true;
    if (filter === 'short_term')  return l.loan_type === 'short_term';
    if (filter === 'annual')      return (l.loan_type ?? 'annual') === 'annual';
    if (filter === 'installment') return l.loan_type === 'installment';
    if (filter === 'active')      return l.status === 'active' || l.status === 'pending';
    if (filter === 'completed')   return l.status === 'completed' || l.status === 'overdue';
    return true;
  });

  const counts: Record<FilterKey, number> = {
    all:         loans.length,
    short_term:  loans.filter((l) => l.loan_type === 'short_term').length,
    annual:      loans.filter((l) => (l.loan_type ?? 'annual') === 'annual').length,
    installment: loans.filter((l) => l.loan_type === 'installment').length,
    active:      loans.filter((l) => l.status === 'active' || l.status === 'pending').length,
    completed:   loans.filter((l) => l.status === 'completed' || l.status === 'overdue').length,
  };

  // ════════════════════════════════════════════════════════════════════════
  // BACKFILL HISTORY MODE
  // ════════════════════════════════════════════════════════════════════════
  if (mode === 'backfill' && backfillTarget) {
    const loan    = backfillTarget;
    const start   = loan.start_date ?? loan.created_at.split('T')[0];
    const rate    = getRate(loan);
    const months  = generateMonths(start);
    const intPays = backfillPayments.filter((p) => p.payment_type === 'interest');
    const priPays = backfillPayments.filter((p) => p.payment_type === 'principal');

    // Build a lookup: month# → payment record (use installment_number stored when recording)
    const paidMap: Record<number, Payment> = {};
    intPays.forEach((p) => { if (p.installment_number) paidMap[p.installment_number] = p; });

    const totalIntPaid  = intPays.reduce((s, p) => s + p.amount, 0);
    const totalPrinPaid = priPays.reduce((s, p) => s + p.amount, 0);
    const onTimeCount   = intPays.filter((p) => !p.is_late).length;
    const recordedCount = Object.keys(paidMap).length;

    return (
      <KeyboardAvoidingView style={s.root} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <StatusBar barStyle="light-content" />
        <Animated.ScrollView
          style={{ opacity: fadeIn }}
          contentContainerStyle={[s.scroll, { paddingBottom: 64 }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Header */}
          <View style={s.subHeader}>
            <TouchableOpacity style={s.backBtn} onPress={() => { setMode('edit'); setExpandedMonth(null); }}>
              <Feather name="arrow-left" size={18} color={C.textSecondary} />
              <Text style={s.backTxt}>Back to Edit</Text>
            </TouchableOpacity>
            <Text style={s.subHeaderTitle}>Payment History</Text>
            <Text style={[s.hint, { marginTop: 4 }]}>{loan.borrower_name} · Since {fmtDate(start)}</Text>
          </View>

          {/* Progress summary */}
          <View style={s.bfSummaryRow}>
            <View style={s.bfSumCell}>
              <Text style={[s.bfSumVal, { color: C.green }]}>${totalIntPaid.toFixed(2)}</Text>
              <Text style={s.bfSumLbl}>INT. COLLECTED</Text>
            </View>
            <View style={s.bfSumCell}>
              <Text style={[s.bfSumVal, { color: C.blue }]}>${totalPrinPaid.toFixed(2)}</Text>
              <Text style={s.bfSumLbl}>PRINCIPAL PAID</Text>
            </View>
            <View style={s.bfSumCell}>
              <Text style={[s.bfSumVal, {
                color: recordedCount === months.length ? C.green : C.amber,
              }]}>
                {recordedCount}/{months.length}
              </Text>
              <Text style={s.bfSumLbl}>MONTHS RECORDED</Text>
            </View>
            <View style={s.bfSumCell}>
              <Text style={[s.bfSumVal, {
                color: onTimeCount === intPays.length && intPays.length > 0 ? C.green : C.red,
              }]}>
                {onTimeCount}/{intPays.length}
              </Text>
              <Text style={s.bfSumLbl}>ON TIME</Text>
            </View>
          </View>

          {/* Outstanding tracker */}
          <View style={s.bfOutstandingRow}>
            <Feather name="trending-down" size={13} color={C.textSecondary} />
            <Text style={s.bfOutstandingTxt}>
              Outstanding principal: <Text style={{ color: backfillOutstanding > 0 ? C.amber : C.green, fontWeight: '600' }}>
                ${backfillOutstanding.toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </Text>
            </Text>
            <Text style={s.bfOutstandingInt}>
              → ${(backfillOutstanding * rate).toFixed(2)}/mo interest
            </Text>
          </View>

          {/* Loading */}
          {loadingPay && <ActivityIndicator color={C.gold} style={{ marginVertical: 24 }} />}

          {/* Month rows */}
          {!loadingPay && months.map(({ n, dueDate, label }) => {
            const paid    = paidMap[n];
            const isOpen  = expandedMonth === n;
            const expAmt  = (backfillOutstanding * rate).toFixed(2);

            return (
              <View key={n} style={[s.bfMonthRow, paid && s.bfMonthRowPaid]}>
                {/* Main row */}
                <View style={s.bfMonthMain}>
                  {/* Month number */}
                  <View style={[s.bfMonthNum, paid && { backgroundColor: C.greenBg }]}>
                    {paid
                      ? <Feather name="check" size={11} color={C.green} />
                      : <Text style={s.bfMonthNumTxt}>{n}</Text>}
                  </View>

                  {/* Info */}
                  <View style={s.bfMonthInfo}>
                    <Text style={s.bfMonthLabel}>{label}</Text>
                    <Text style={s.bfMonthDue}>Due {fmtDate(dueDate)}</Text>
                  </View>

                  {/* Right side */}
                  {paid ? (
                    <View style={s.bfMonthRight}>
                      <Text style={[s.bfPaidAmt, { color: C.green }]}>${paid.amount.toFixed(2)}</Text>
                      <View style={[s.bfLateBadge, { backgroundColor: paid.is_late ? C.redBg : C.greenBg }]}>
                        <Text style={[s.bfLateTxt, { color: paid.is_late ? C.red : C.green }]}>
                          {paid.is_late ? 'LATE' : 'ON TIME'}
                        </Text>
                      </View>
                    </View>
                  ) : (
                    <TouchableOpacity
                      style={s.bfRecordBtn}
                      onPress={() => {
                        setExpandedMonth(isOpen ? null : n);
                        setBDate(dueDate);
                        setBAmount(expAmt);
                        setBNotes('');
                      }}
                    >
                      <Feather name={isOpen ? 'chevron-up' : 'plus'} size={13} color={C.gold} />
                      <Text style={s.bfRecordBtnTxt}>{isOpen ? 'CLOSE' : 'RECORD'}</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {/* Expanded form */}
                {isOpen && !paid && (
                  <View style={s.bfForm}>
                    <View style={s.bfFormDivider} />

                    {/* Late warning */}
                    {bDate > dueDate && (
                      <View style={s.lateWarning}>
                        <Feather name="alert-triangle" size={11} color={C.red} />
                        <Text style={s.lateWarningTxt}>
                          Payment is {daysBetween(dueDate, bDate)} day(s) late (due {fmtDate(dueDate)})
                        </Text>
                      </View>
                    )}
                    {bDate <= dueDate && bDate.length === 10 && (
                      <View style={[s.lateWarning, { gap: 5 }]}>
                        <Feather name="check-circle" size={11} color={C.green} />
                        <Text style={[s.lateWarningTxt, { color: C.green }]}>On time</Text>
                      </View>
                    )}

                    <View style={s.bfFormRow}>
                      <View style={{ flex: 1 }}>
                        <InlineInput label="DATE RECEIVED" value={bDate} onChange={setBDate} placeholder="YYYY-MM-DD" />
                      </View>
                      <View style={{ flex: 1, marginLeft: 12 }}>
                        <InlineInput label="AMOUNT ($)" value={bAmount} onChange={setBAmount} placeholder="0.00" numeric />
                      </View>
                    </View>

                    <InlineInput
                      label="NOTES (OPTIONAL)" value={bNotes} onChange={setBNotes}
                      placeholder="e.g. Cash, transfer..." multiline
                    />

                    <View style={s.addPayActions}>
                      <TouchableOpacity style={s.addPayCancel} onPress={() => setExpandedMonth(null)}>
                        <Text style={s.addPayCancelTxt}>Cancel</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[s.addPaySave, bSaving && s.btnOff]}
                        onPress={() => handleBackfillInterest(n, dueDate)}
                        disabled={bSaving}
                      >
                        {bSaving
                          ? <ActivityIndicator color={C.bg} size="small" />
                          : <><Feather name="check" size={13} color={C.bg} /><Text style={s.addPaySaveTxt}>SAVE MONTH {n}</Text></>}
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
              </View>
            );
          })}

          {!loadingPay && months.length === 0 && (
            <View style={s.empty}>
              <Feather name="calendar" size={24} color={C.textMuted} />
              <Text style={s.emptyTitle}>No months to record</Text>
              <Text style={s.emptySub}>Loan started this month — check back next month.</Text>
            </View>
          )}

          {/* Principal deduction section */}
          <View style={s.updateCard}>
            <Text style={s.updateCardTitle}>PRINCIPAL DEDUCTIONS</Text>

            {/* List existing principal payments */}
            {priPays.length === 0 && !showBfPrincipal && (
              <Text style={s.emptyPayTxt}>No principal deductions recorded</Text>
            )}
            {priPays.map((p) => (
              <View key={p.id} style={s.payRow}>
                <View style={[s.payTypeDot, { backgroundColor: C.blue }]} />
                <View style={s.payInfo}>
                  <View style={s.payInfoTop}>
                    <Text style={s.payDate}>{fmtDate(p.payment_date)}</Text>
                    <View style={[s.payBadge, { backgroundColor: C.blueBg }]}>
                      <Text style={[s.payBadgeTxt, { color: C.blue }]}>PRINCIPAL</Text>
                    </View>
                  </View>
                  <View style={s.payAmtRow}>
                    <Text style={s.payAmt}>${p.amount.toFixed(2)} paid</Text>
                    {p.principal_balance_after != null && (
                      <Text style={s.payBalance}>→ ${p.principal_balance_after.toFixed(2)} left</Text>
                    )}
                  </View>
                  {p.notes ? <Text style={s.payNotes}>{p.notes}</Text> : null}
                </View>
              </View>
            ))}

            {/* Add deduction form */}
            {!showBfPrincipal ? (
              <TouchableOpacity style={s.addPayBtn} onPress={() => setShowBfPrincipal(true)}>
                <Feather name="trending-down" size={14} color={C.blue} />
                <Text style={[s.addPayBtnTxt, { color: C.blue }]}>ADD PRINCIPAL DEDUCTION</Text>
              </TouchableOpacity>
            ) : (
              <View style={s.addPayForm}>
                <View style={s.addPayDivider} />
                <Text style={[s.hint, { marginBottom: 12 }]}>
                  Current outstanding: ${backfillOutstanding.toLocaleString()}
                  {parseFloat(bpAmount) > 0
                    ? ` → $${Math.max(0, backfillOutstanding - parseFloat(bpAmount)).toLocaleString()} after`
                    : ''}
                </Text>
                <InlineInput label="DEDUCTION DATE" value={bpDate} onChange={setBpDate} placeholder="YYYY-MM-DD" />
                <InlineInput label="AMOUNT DEDUCTED ($)" value={bpAmount} onChange={setBpAmount} placeholder="0.00" numeric />
                <InlineInput label="NOTES (OPTIONAL)" value={bpNotes} onChange={setBpNotes} placeholder="e.g. Partial return..." multiline />
                <View style={s.addPayActions}>
                  <TouchableOpacity style={s.addPayCancel} onPress={() => setShowBfPrincipal(false)}>
                    <Text style={s.addPayCancelTxt}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[s.addPaySave, bSaving && s.btnOff]}
                    onPress={handleBackfillPrincipal}
                    disabled={bSaving}
                  >
                    {bSaving
                      ? <ActivityIndicator color={C.bg} size="small" />
                      : <><Feather name="check" size={13} color={C.bg} /><Text style={s.addPaySaveTxt}>SAVE DEDUCTION</Text></>}
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>

        </Animated.ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // ════════════════════════════════════════════════════════════════════════
  // CREATE MODE
  // ════════════════════════════════════════════════════════════════════════
  if (mode === 'create') {
    const p = parseFloat(cAmount) || 0;
    const r = (parseFloat(cRate) || 0) / 100;    // monthly rate
    const dailyInt   = p * r / 30;
    const monthlyInt = p * r;
    const dueDate    = cStart ? addDays(cStart, cDays) : '';

    return (
      <KeyboardAvoidingView style={s.root} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <StatusBar barStyle="light-content" />
        <Animated.ScrollView
          style={{ opacity: fadeIn }}
          contentContainerStyle={s.scroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Back header */}
          <View style={s.subHeader}>
            <TouchableOpacity style={s.backBtn} onPress={() => { resetCreate(); setMode('list'); }}>
              <Feather name="arrow-left" size={18} color={C.textSecondary} />
              <Text style={s.backTxt}>Applications</Text>
            </TouchableOpacity>
            <Text style={s.subHeaderTitle}>New Loan</Text>
          </View>

          {/* Loan type */}
          <View style={s.block}>
            <Text style={s.lbl}>LOAN TYPE</Text>
            <View style={s.typeRow}>
              {([
                { key: 'short_term',  icon: 'clock',    label: 'Short-term',  sub: 'Days based'      },
                { key: 'annual',      icon: 'calendar',  label: 'Annual',      sub: 'Monthly interest' },
                { key: 'installment', icon: 'grid',      label: 'Installment', sub: 'Fixed payments'  },
              ] as { key: LoanType; icon: string; label: string; sub: string }[]).map((t) => (
                <TouchableOpacity key={t.key} style={[s.typeBtn, cType===t.key && s.typeBtnOn]} onPress={() => setCType(t.key)}>
                  <Feather name={t.icon as any} size={13} color={cType===t.key ? C.gold : C.textSecondary} />
                  <Text style={[s.typeBtnTxt, cType===t.key && s.typeBtnTxtOn]}>{t.label}</Text>
                  <Text style={[s.typeBtnSub, cType===t.key && { color: C.goldDim }]}>{t.sub}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Borrower — client picker */}
          <View style={s.block}>
            <Text style={s.lbl}>BORROWER</Text>
            {/* Selected client display / picker trigger */}
            <TouchableOpacity
              style={[s.clientPickerBtn, showClientPicker && { borderColor: C.gold }]}
              onPress={() => { setShowClientPicker((v) => !v); setClientSearch(''); }}
              activeOpacity={0.7}
            >
              {cClientId ? (
                <>
                  <View style={s.clientPickerAvatar}>
                    <Text style={s.clientPickerAvatarTxt}>
                      {(clients.find((c) => c.id === cClientId)?.name ?? '?').slice(0, 2).toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.clientPickerName}>{clients.find((c) => c.id === cClientId)?.name}</Text>
                    {clients.find((c) => c.id === cClientId)?.phone
                      ? <Text style={s.clientPickerSub}>{clients.find((c) => c.id === cClientId)?.phone}</Text>
                      : null}
                  </View>
                  <TouchableOpacity onPress={() => { setCClientId(null); setCBorrower(''); setShowClientPicker(false); }}>
                    <Feather name="x" size={16} color={C.textMuted} />
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  <Feather name="user" size={16} color={C.textMuted} />
                  <Text style={s.clientPickerPlaceholder}>Select client...</Text>
                  <Feather name={showClientPicker ? 'chevron-up' : 'chevron-down'} size={14} color={C.textMuted} />
                </>
              )}
            </TouchableOpacity>

            {/* Dropdown */}
            {showClientPicker && (
              <View style={s.clientDropdown}>
                {/* Search */}
                <View style={s.clientDropdownSearch}>
                  <Feather name="search" size={13} color={C.textMuted} />
                  <TextInput
                    style={s.clientDropdownInput}
                    value={clientSearch} onChangeText={setClientSearch}
                    placeholder="Search..." placeholderTextColor={C.textMuted}
                    selectionColor={C.gold} autoFocus
                  />
                </View>
                {/* List */}
                <ScrollView style={{ maxHeight: 220 }} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
                  {clients
                    .filter((c) => !clientSearch || c.name.toLowerCase().includes(clientSearch.toLowerCase()))
                    .map((c) => (
                      <TouchableOpacity
                        key={c.id}
                        style={[s.clientDropdownItem, cClientId === c.id && s.clientDropdownItemOn]}
                        onPress={() => {
                          setCClientId(c.id);
                          setCBorrower(c.name);
                          setShowClientPicker(false);
                          setClientSearch('');
                        }}
                      >
                        <View style={s.clientDropdownAvatar}>
                          <Text style={s.clientDropdownAvatarTxt}>{c.name.slice(0, 2).toUpperCase()}</Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[s.clientDropdownName, cClientId === c.id && { color: C.gold }]}>{c.name}</Text>
                          {c.phone ? <Text style={s.clientDropdownSub}>{c.phone}</Text> : null}
                        </View>
                        {cClientId === c.id && <Feather name="check" size={14} color={C.gold} />}
                      </TouchableOpacity>
                    ))}
                  {clients.filter((c) => !clientSearch || c.name.toLowerCase().includes(clientSearch.toLowerCase())).length === 0 && (
                    <Text style={s.clientDropdownEmpty}>No clients found</Text>
                  )}
                </ScrollView>
                {/* Enter name manually option */}
                <View style={s.clientDropdownDivider} />
                <View style={s.clientManualRow}>
                  <Text style={s.clientManualLbl}>OR ENTER NAME MANUALLY</Text>
                  <TextInput
                    style={s.clientManualInput}
                    value={cClientId ? '' : cBorrower}
                    onChangeText={(v) => { setCClientId(null); setCBorrower(v); }}
                    placeholder="Full name"
                    placeholderTextColor={C.textMuted}
                    selectionColor={C.gold}
                    onFocus={() => setCClientId(null)}
                  />
                </View>
              </View>
            )}

            {/* Manual name input when picker is closed and no client selected */}
            {!showClientPicker && !cClientId && (
              <View style={[s.block, { marginTop: 8, marginBottom: 0 }]}>
                <InlineInput label="OR TYPE NAME" value={cBorrower} onChange={setCBorrower} placeholder="Borrower full name" />
              </View>
            )}
            {cErrors.borrower ? <Text style={s.err}>{cErrors.borrower}</Text> : null}
          </View>

          {/* Amount */}
          <View style={s.block}>
            <Text style={s.lbl}>LOAN AMOUNT</Text>
            <View style={s.amtRow}>
              <Text style={s.amtPrefix}>$</Text>
              <TextInput
                style={s.amtInput} value={cAmount} onChangeText={setCAmount}
                placeholder="0.00" placeholderTextColor={C.textMuted}
                keyboardType="decimal-pad" selectionColor={C.gold}
              />
            </View>
            {cErrors.amount ? <Text style={s.err}>{cErrors.amount}</Text> : null}
          </View>

          {/* Purpose */}
          <View style={s.block}>
            <Text style={s.lbl}>PURPOSE</Text>
            {cErrors.purpose ? <Text style={s.err}>{cErrors.purpose}</Text> : null}
            <View style={s.chipGrid}>
              {PURPOSES.map((p2) => (
                <TouchableOpacity key={p2} style={[s.chip, cPurpose===p2 && s.chipOn]} onPress={() => setCPurpose(p2)}>
                  <Text style={[s.chipTxt, cPurpose===p2 && s.chipTxtOn]}>{p2}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Short-term: duration */}
          {cType === 'short_term' && (
            <View style={s.block}>
              <Text style={s.lbl}>DURATION (DAYS)</Text>
              <View style={s.dayRow}>
                {SHORT_DAY_PICKS.map((d) => (
                  <TouchableOpacity key={d} style={[s.dayPill, cDays===d && !cCustomD && s.dayPillOn]}
                    onPress={() => { setCDays(d); setCCustomD(''); }}>
                    <Text style={[s.dayPillTxt, cDays===d && !cCustomD && s.dayPillTxtOn]}>{d}d</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={[ii.row, { marginTop: 4 }]}>
                <TextInput style={ii.input} value={cCustomD}
                  onChangeText={(v) => { setCCustomD(v); const n=parseInt(v); if(!isNaN(n)&&n>0) setCDays(n); }}
                  placeholder="Custom" placeholderTextColor={C.textMuted} keyboardType="number-pad" selectionColor={C.gold} />
                <Text style={ii.suffix}>days</Text>
              </View>
            </View>
          )}

          {/* Installment: period + count */}
          {cType === 'installment' && (
            <>
              <View style={s.block}>
                <Text style={s.lbl}>PAYMENT PERIOD</Text>
                <View style={s.typeRow}>
                  {([
                    { key: 'monthly', icon: 'calendar', label: 'Monthly', sub: 'Pay each month' },
                    { key: 'daily',   icon: 'sun',      label: 'Daily',   sub: 'Pay each day'   },
                  ] as { key: 'monthly'|'daily'; icon: string; label: string; sub: string }[]).map((t) => (
                    <TouchableOpacity key={t.key} style={[s.typeBtn, cInstPeriod===t.key && s.typeBtnOn]}
                      onPress={() => setCInstPeriod(t.key)}>
                      <Feather name={t.icon as any} size={13} color={cInstPeriod===t.key ? C.gold : C.textSecondary} />
                      <Text style={[s.typeBtnTxt, cInstPeriod===t.key && s.typeBtnTxtOn]}>{t.label}</Text>
                      <Text style={[s.typeBtnSub, cInstPeriod===t.key && { color: C.goldDim }]}>{t.sub}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
              <View style={s.block}>
                <InlineInput
                  label={`NUMBER OF ${cInstPeriod === 'monthly' ? 'MONTHS' : 'DAYS'}`}
                  value={cInstCount} onChange={setCInstCount} placeholder="12" numeric
                  suffix={cInstPeriod === 'monthly' ? 'months' : 'days'}
                />
                {cErrors.instCount ? <Text style={s.err}>{cErrors.instCount}</Text> : null}
              </View>
            </>
          )}

          {/* Start date */}
          <View style={s.block}>
            <InlineInput label="START DATE" value={cStart} onChange={setCStart} placeholder="YYYY-MM-DD" />
            {cErrors.start
              ? <Text style={s.err}>{cErrors.start}</Text>
              : cType === 'short_term' && dueDate
              ? <Text style={s.hint}>Due: {fmtDate(dueDate)}</Text>
              : cType === 'installment' && p > 0 && r > 0
              ? <Text style={s.hint}>
                  Each installment: ${((p + p * (cInstPeriod==='monthly' ? r/100 : r/3000) * (parseInt(cInstCount)||0)) / (parseInt(cInstCount)||1)).toFixed(2)}
                </Text>
              : <Text style={s.hint}>Interest collected monthly until principal returned</Text>}
          </View>

          {/* Rate */}
          <View style={s.block}>
            <InlineInput label="MONTHLY RATE" value={cRate} onChange={setCRate} placeholder="5" numeric suffix="% / mo" />
            {cErrors.rate ? <Text style={s.err}>{cErrors.rate}</Text> : null}
            {p > 0 && r > 0 && (
              <Text style={s.hint}>
                {cType === 'short_term'
                  ? `Daily: $${dailyInt.toFixed(4)} · Total for ${cDays}d: $${(dailyInt * cDays).toFixed(2)}`
                  : cType === 'installment'
                  ? `${parseInt(cInstCount)||0} payments of $${((p + p*(r/100)*(parseInt(cInstCount)||0))/(parseInt(cInstCount)||1)).toFixed(2)}`
                  : `Monthly: $${monthlyInt.toFixed(2)}`}
              </Text>
            )}
          </View>

          {/* Notes */}
          <View style={s.block}>
            <InlineInput label="NOTES (OPTIONAL)" value={cNotes} onChange={setCNotes} placeholder="Additional notes..." multiline />
          </View>

          <TouchableOpacity style={[s.btn, saving && s.btnOff]} onPress={handleCreate} disabled={saving}>
            {saving ? <ActivityIndicator color={C.bg} size="small" />
              : <><Feather name="save" size={14} color={C.bg} /><Text style={s.btnTxt}>RECORD LOAN</Text></>}
          </TouchableOpacity>
        </Animated.ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // ════════════════════════════════════════════════════════════════════════
  // EDIT MODE
  // ════════════════════════════════════════════════════════════════════════
  if (mode === 'edit' && editTarget) {
    const loan = editTarget;
    const lType = loan.loan_type ?? 'annual';
    const rate  = getRate(loan);
    const outstanding = loan.outstanding_principal ?? loan.amount;
    const monthlyInt  = outstanding * rate;   // rate IS monthly

    return (
      <KeyboardAvoidingView style={s.root} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <StatusBar barStyle="light-content" />
        <Animated.ScrollView
          style={{ opacity: fadeIn }}
          contentContainerStyle={s.scroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Back header */}
          <View style={s.subHeader}>
            <TouchableOpacity style={s.backBtn} onPress={() => setMode('list')}>
              <Feather name="arrow-left" size={18} color={C.textSecondary} />
              <Text style={s.backTxt}>Applications</Text>
            </TouchableOpacity>
            <Text style={s.subHeaderTitle}>Edit Loan</Text>
          </View>

          {/* ── Read-only loan details ─────────────────────────────────── */}
          <View style={s.detailCard}>
            <View style={s.detailTop}>
              <View>
                <Text style={s.detailBorrower}>{loan.borrower_name || 'Unknown'}</Text>
                <Text style={s.detailPurpose}>{loan.purpose}</Text>
              </View>
              <View style={s.detailBadges}>
                <TypeBadge type={lType} />
                <StatusBadge status={loan.status} />
              </View>
            </View>
            <Text style={s.detailAmount}>
              ${loan.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </Text>
            <View style={s.detailGrid}>
              <View style={s.detailCell}>
                <Text style={s.detailCellLbl}>RATE</Text>
                <Text style={s.detailCellVal}>{(rate * 100).toFixed(1)}% / mo</Text>
              </View>
              {lType === 'short_term' ? (
                <>
                  <View style={s.detailCell}>
                    <Text style={s.detailCellLbl}>START DATE</Text>
                    <Text style={s.detailCellVal}>{fmtDate(loan.start_date)}</Text>
                  </View>
                  <View style={s.detailCell}>
                    <Text style={s.detailCellLbl}>DUE DATE</Text>
                    <Text style={[s.detailCellVal, { color: C.amber }]}>{fmtDate(loan.due_date)}</Text>
                  </View>
                  <View style={s.detailCell}>
                    <Text style={s.detailCellLbl}>INTEREST</Text>
                    <Text style={[s.detailCellVal, { color: C.gold }]}>${getShortTermInterest(loan).toFixed(2)}</Text>
                  </View>
                  <View style={s.detailCell}>
                    <Text style={s.detailCellLbl}>TOTAL DUE</Text>
                    <Text style={[s.detailCellVal, { color: C.textPrimary }]}>${getShortTermTotal(loan).toFixed(2)}</Text>
                  </View>
                </>
              ) : lType === 'installment' ? (
                <>
                  <View style={s.detailCell}>
                    <Text style={s.detailCellLbl}>INSTALLMENT AMT</Text>
                    <Text style={[s.detailCellVal, { color: C.gold }]}>${(loan.installment_amount ?? 0).toFixed(2)}</Text>
                  </View>
                  <View style={s.detailCell}>
                    <Text style={s.detailCellLbl}>PAID / TOTAL</Text>
                    <Text style={[s.detailCellVal, { color: C.textPrimary }]}>
                      {loan.installments_paid ?? 0} / {loan.installment_count ?? 0}
                    </Text>
                  </View>
                  <View style={s.detailCell}>
                    <Text style={s.detailCellLbl}>PERIOD</Text>
                    <Text style={s.detailCellVal}>{loan.installment_period === 'daily' ? 'Daily' : 'Monthly'}</Text>
                  </View>
                  <View style={s.detailCell}>
                    <Text style={s.detailCellLbl}>START DATE</Text>
                    <Text style={s.detailCellVal}>{fmtDate(loan.start_date)}</Text>
                  </View>
                </>
              ) : (
                <>
                  <View style={s.detailCell}>
                    <Text style={s.detailCellLbl}>OUTSTANDING</Text>
                    <Text style={[s.detailCellVal, { color: C.amber }]}>${outstanding.toLocaleString()}</Text>
                  </View>
                  <View style={s.detailCell}>
                    <Text style={s.detailCellLbl}>MONTHLY INT.</Text>
                    <Text style={[s.detailCellVal, { color: C.gold }]}>${monthlyInt.toFixed(2)}</Text>
                  </View>
                  <View style={s.detailCell}>
                    <Text style={s.detailCellLbl}>START DATE</Text>
                    <Text style={s.detailCellVal}>{fmtDate(loan.start_date)}</Text>
                  </View>
                </>
              )}
            </View>
          </View>

          {/* ── Short-term update fields ─────────────────────────────────── */}
          {lType === 'short_term' && (
            <View style={s.updateCard}>
              <Text style={s.updateCardTitle}>UPDATE STATUS</Text>

              {/* Status chips */}
              <View style={s.statusChips}>
                {(['active','completed','overdue'] as LoanStatus[]).map((st) => (
                  <TouchableOpacity key={st} style={[s.statusChip, eStatus===st && s.statusChipOn(st)]}
                    onPress={() => setEStatus(st)}>
                    <Text style={[s.statusChipTxt, eStatus===st && s.statusChipTxtOn(st)]}>
                      {st.charAt(0).toUpperCase() + st.slice(1)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Return date + amount — shown when completed or overdue */}
              {(eStatus === 'completed' || eStatus === 'overdue') && (() => {
                const flatInterest  = getShortTermInterest(loan);
                const expectedTotal = getShortTermTotal(loan);
                const actualReceived = parseFloat(eReturnAmount) || 0;
                const diff = actualReceived - expectedTotal;
                const isLate = eReturnDate > (loan.due_date ?? eReturnDate);
                return (
                  <View style={s.block}>
                    <InlineInput label="RETURN DATE" value={eReturnDate} onChange={setEReturnDate} placeholder="YYYY-MM-DD" />
                    {isLate && loan.due_date && (
                      <View style={s.lateWarning}>
                        <Feather name="alert-triangle" size={11} color={C.red} />
                        <Text style={s.lateWarningTxt}>
                          Returned {daysBetween(loan.due_date, eReturnDate)} day(s) late
                        </Text>
                      </View>
                    )}
                    {/* Actual amount received */}
                    <View style={{ marginTop: 12 }}>
                      <InlineInput
                        label="AMOUNT RECEIVED"
                        value={eReturnAmount}
                        onChange={setEReturnAmount}
                        numeric
                        placeholder={expectedTotal.toFixed(2)}
                      />
                      <View style={s.returnBreakdown}>
                        <Text style={s.returnBreakdownTxt}>
                          Principal <Text style={{ color: C.textPrimary }}>${loan.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}</Text>
                          {'  +  '}
                          Interest <Text style={{ color: C.gold }}>${flatInterest.toFixed(2)}</Text>
                          {'  =  '}
                          Expected <Text style={{ color: C.textPrimary }}>${expectedTotal.toFixed(2)}</Text>
                        </Text>
                        {actualReceived > 0 && Math.abs(diff) > 0.001 && (
                          <Text style={[s.returnBreakdownTxt, { marginTop: 4, color: diff > 0 ? C.green : C.red }]}>
                            {diff > 0 ? `+$${diff.toFixed(2)} extra (penalty/fee)` : `-$${Math.abs(diff).toFixed(2)} short`}
                          </Text>
                        )}
                      </View>
                    </View>
                  </View>
                );
              })()}

              {/* Extend due date */}
              <View style={s.block}>
                <InlineInput label="EXTEND DUE DATE (OPTIONAL)" value={eDueDate} onChange={setEDueDate} placeholder="YYYY-MM-DD" />
                <Text style={s.hint}>Leave blank to keep original due date</Text>
              </View>

              <InlineInput label="NOTES" value={eNotes} onChange={setENotes} placeholder="Any remarks..." multiline />
            </View>
          )}

          {/* ── Annual payment tracking ────────────────────────────────── */}
          {lType === 'annual' && (() => {
            const intPays  = payments.filter((p) => p.payment_type === 'interest');
            const prinPays = payments.filter((p) => p.payment_type === 'principal');
            const onTimeCount = intPays.filter((p) => !p.is_late).length;
            const totalIntPaid  = intPays.reduce((s, p) => s + p.amount, 0);
            const totalPrinPaid = prinPays.reduce((s, p) => s + p.amount, 0);

            return (
              <>
                {/* Payment summary */}
                {payments.length > 0 && (
                  <View style={s.updateCard}>
                    <Text style={s.updateCardTitle}>PAYMENT SUMMARY</Text>
                    <View style={s.paySummaryRow}>
                      <View style={s.paySumCell}>
                        <Text style={[s.paySumVal, { color: C.green }]}>${totalIntPaid.toFixed(2)}</Text>
                        <Text style={s.paySumLbl}>INTEREST PAID</Text>
                      </View>
                      <View style={[s.paySumCell, { borderLeftWidth: 1, borderRightWidth: 1, borderColor: C.border }]}>
                        <Text style={[s.paySumVal, { color: C.blue }]}>${totalPrinPaid.toFixed(2)}</Text>
                        <Text style={s.paySumLbl}>PRINCIPAL PAID</Text>
                      </View>
                      <View style={s.paySumCell}>
                        <Text style={[s.paySumVal, {
                          color: intPays.length > 0 && onTimeCount === intPays.length ? C.green : C.amber,
                        }]}>
                          {onTimeCount}/{intPays.length}
                        </Text>
                        <Text style={s.paySumLbl}>ON TIME</Text>
                      </View>
                    </View>
                  </View>
                )}

                {/* Payment history */}
                <View style={s.updateCard}>
                  <Text style={s.updateCardTitle}>PAYMENT HISTORY</Text>

                  {loadingPay ? (
                    <ActivityIndicator color={C.gold} style={{ marginVertical: 16 }} />
                  ) : payments.length === 0 ? (
                    <Text style={s.emptyPayTxt}>No payments recorded yet</Text>
                  ) : (
                    payments.map((p) => (
                      <View key={p.id} style={s.payRow}>
                        <View style={[s.payTypeDot, {
                          backgroundColor: p.payment_type === 'interest' ? C.gold : C.blue,
                        }]} />
                        <View style={s.payInfo}>
                          <View style={s.payInfoTop}>
                            <Text style={s.payDate}>{fmtDate(p.payment_date)}</Text>
                            {p.payment_type === 'interest' ? (
                              <View style={[s.payBadge, { backgroundColor: p.is_late ? C.redBg : C.greenBg }]}>
                                <Text style={[s.payBadgeTxt, { color: p.is_late ? C.red : C.green }]}>
                                  {p.is_late ? 'LATE' : 'ON TIME'}
                                </Text>
                              </View>
                            ) : (
                              <View style={[s.payBadge, { backgroundColor: C.blueBg }]}>
                                <Text style={[s.payBadgeTxt, { color: C.blue }]}>PRINCIPAL</Text>
                              </View>
                            )}
                          </View>
                          <View style={s.payAmtRow}>
                            <Text style={s.payAmt}>
                              {p.payment_type === 'interest'
                                ? `$${p.amount.toFixed(2)} interest`
                                : `$${p.amount.toFixed(2)} principal`}
                            </Text>
                            {p.principal_balance_after != null && (
                              <Text style={s.payBalance}>
                                → ${p.principal_balance_after.toFixed(2)} left
                              </Text>
                            )}
                          </View>
                          {p.notes ? <Text style={s.payNotes}>{p.notes}</Text> : null}
                        </View>
                      </View>
                    ))
                  )}

                  {/* Add payment toggle */}
                  {!showAddPayment ? (
                    <TouchableOpacity
                      style={s.addPayBtn}
                      onPress={() => {
                        const cur = editTarget!.outstanding_principal ?? editTarget!.amount;
                        setPAmount((cur * getRate(editTarget!)).toFixed(2));
                        setPType('interest');
                        setPDate(todayStr());
                        setShowAddPayment(true);
                      }}
                    >
                      <Feather name="plus" size={14} color={C.gold} />
                      <Text style={s.addPayBtnTxt}>RECORD PAYMENT</Text>
                    </TouchableOpacity>
                  ) : (
                    <View style={s.addPayForm}>
                      <View style={s.addPayDivider} />

                      {/* Type toggle */}
                      <Text style={[s.lbl, { marginBottom: 8 }]}>PAYMENT TYPE</Text>
                      <View style={[s.typeRow, { marginBottom: 16 }]}>
                        {(['interest', 'principal'] as const).map((t) => (
                          <TouchableOpacity
                            key={t}
                            style={[s.typeBtn, pType === t && s.typeBtnOn]}
                            onPress={() => {
                              setPType(t);
                              const cur = editTarget!.outstanding_principal ?? editTarget!.amount;
                              if (t === 'interest') setPAmount((cur * getRate(editTarget!)).toFixed(2));
                              else setPAmount('');
                            }}
                          >
                            <Feather
                              name={t === 'interest' ? 'dollar-sign' : 'trending-down'}
                              size={13}
                              color={pType === t ? C.gold : C.textSecondary}
                            />
                            <Text style={[s.typeBtnTxt, pType === t && s.typeBtnTxtOn]}>
                              {t === 'interest' ? 'Interest' : 'Principal'}
                            </Text>
                            <Text style={[s.typeBtnSub, pType === t && { color: C.goldDim }]}>
                              {t === 'interest' ? 'Monthly collect' : 'Pay back loan'}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>

                      <InlineInput label="PAYMENT DATE" value={pDate} onChange={setPDate} placeholder="YYYY-MM-DD" />

                      <View style={s.block}>
                        <InlineInput
                          label={pType === 'interest' ? 'INTEREST AMOUNT ($)' : 'PRINCIPAL AMOUNT ($)'}
                          value={pAmount} onChange={setPAmount} placeholder="0.00" numeric
                        />
                        {pType === 'interest' && (() => {
                          const cur = editTarget!.outstanding_principal ?? editTarget!.amount;
                          return (
                            <Text style={s.hint}>
                              Expected this month: ${(cur * getRate(editTarget!)).toFixed(2)}
                            </Text>
                          );
                        })()}
                        {pType === 'principal' && parseFloat(pAmount) > 0 && (() => {
                          const cur  = editTarget!.outstanding_principal ?? editTarget!.amount;
                          const newB = Math.max(0, cur - parseFloat(pAmount));
                          const r    = getRate(editTarget!);
                          return (
                            <View style={s.paymentPreview}>
                              <View style={s.paymentPreviewRow}>
                                <Text style={s.paymentPreviewLbl}>Outstanding after payment</Text>
                                <Text style={[s.paymentPreviewVal, { color: newB === 0 ? C.green : C.gold }]}>
                                  ${newB.toFixed(2)}{newB === 0 ? ' · COMPLETED' : ''}
                                </Text>
                              </View>
                              {newB > 0 && (
                                <View style={s.paymentPreviewRow}>
                                  <Text style={s.paymentPreviewLbl}>New monthly interest</Text>
                                  <Text style={s.paymentPreviewVal}>${(newB * r).toFixed(2)}</Text>
                                </View>
                              )}
                            </View>
                          );
                        })()}
                      </View>

                      <InlineInput
                        label="NOTES (OPTIONAL)" value={pNotes} onChange={setPNotes}
                        placeholder="e.g. Cash, bank transfer..." multiline
                      />

                      <View style={s.addPayActions}>
                        <TouchableOpacity style={s.addPayCancel} onPress={() => setShowAddPayment(false)}>
                          <Text style={s.addPayCancelTxt}>Cancel</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[s.addPaySave, savingPayment && s.btnOff]}
                          onPress={handleAddPayment}
                          disabled={savingPayment}
                        >
                          {savingPayment
                            ? <ActivityIndicator color={C.bg} size="small" />
                            : <><Feather name="check" size={13} color={C.bg} /><Text style={s.addPaySaveTxt}>SAVE</Text></>}
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                </View>

                {/* Record history shortcut */}
                <TouchableOpacity style={s.backfillBtn} onPress={() => openBackfill(loan)}>
                  <Feather name="clock" size={15} color={C.gold} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.backfillBtnTitle}>RECORD PAYMENT HISTORY</Text>
                    <Text style={s.backfillBtnSub}>Bulk-enter all monthly payments since start date</Text>
                  </View>
                  <Feather name="chevron-right" size={15} color={C.gold} />
                </TouchableOpacity>

                {/* Status override */}
                <View style={s.updateCard}>
                  <Text style={s.updateCardTitle}>STATUS OVERRIDE</Text>
                  <View style={s.statusChips}>
                    {(['active','completed'] as LoanStatus[]).map((st) => (
                      <TouchableOpacity key={st} style={[s.statusChip, eStatus===st && s.statusChipOn(st)]}
                        onPress={() => setEStatus(st)}>
                        <Text style={[s.statusChipTxt, eStatus===st && s.statusChipTxtOn(st)]}>
                          {st.charAt(0).toUpperCase() + st.slice(1)}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <InlineInput label="NOTES" value={eNotes} onChange={setENotes} placeholder="Any remarks..." multiline />
                </View>
              </>
            );
          })()}

          {/* ── Installment payment schedule ─────────────────────────── */}
          {lType === 'installment' && (() => {
            const instCount = loan.installment_count ?? 0;
            const instPaid  = loan.installments_paid ?? 0;
            const instPer   = loan.installment_period ?? 'monthly';
            const instAmt   = loan.installment_amount ?? 0;
            const start     = loan.start_date ?? loan.created_at.split('T')[0];
            const schedule  = Array.from({ length: instCount }, (_, i) => {
              const n       = i + 1;
              const dueDate = instPer === 'monthly' ? addMonths(start, n) : addDays(start, n);
              const paid    = payments.find((p) => p.installment_number === n);
              return { n, dueDate, paid };
            });
            const nextUnpaid = schedule.find((item) => !item.paid);
            const pct = instCount > 0 ? (instPaid / instCount) : 0;

            return (
              <View style={s.updateCard}>
                <Text style={s.updateCardTitle}>PAYMENT SCHEDULE</Text>

                {/* Progress bar */}
                <View style={s.schedProgressRow}>
                  <Text style={s.schedProgressTxt}>{instPaid} of {instCount} paid</Text>
                  <Text style={[s.schedProgressTxt, { color: C.gold }]}>
                    ${(instAmt * instPaid).toFixed(2)} collected
                  </Text>
                </View>
                <View style={s.schedBar}>
                  <View style={[s.schedBarFill, { flex: pct }]} />
                  <View style={{ flex: 1 - pct }} />
                </View>

                {loadingPay ? (
                  <ActivityIndicator color={C.gold} style={{ marginVertical: 16 }} />
                ) : (
                  schedule.map(({ n, dueDate, paid: paidEntry }) => (
                    <View key={n} style={[s.schedItem, !!paidEntry && s.schedItemPaid]}>
                      <View style={[s.schedNum, !!paidEntry && { backgroundColor: C.greenBg }]}>
                        {paidEntry
                          ? <Feather name="check" size={10} color={C.green} />
                          : <Text style={s.schedNumTxt}>{n}</Text>}
                      </View>
                      <View style={s.schedInfo}>
                        <Text style={s.schedDate}>
                          {n === nextUnpaid?.n && !paidEntry ? '→ ' : ''}Due {fmtDate(dueDate)}
                        </Text>
                        {paidEntry ? (
                          <Text style={[s.schedPaidDate, { color: paidEntry.is_late ? C.red : C.green }]}>
                            Paid {fmtDate(paidEntry.payment_date)} · {paidEntry.is_late ? 'LATE' : 'ON TIME'}
                          </Text>
                        ) : null}
                      </View>
                      <Text style={[s.schedAmt, !!paidEntry && { color: C.green }]}>
                        ${instAmt.toFixed(2)}
                      </Text>
                      {!paidEntry && n === nextUnpaid?.n ? (
                        <TouchableOpacity
                          style={s.markPaidBtn}
                          onPress={() => { setMarkingInst(n); setMarkDate(todayStr()); setMarkNotes(''); }}
                        >
                          <Text style={s.markPaidBtnTxt}>PAY</Text>
                        </TouchableOpacity>
                      ) : paidEntry ? null : (
                        <View style={s.schedPending} />
                      )}
                    </View>
                  ))
                )}

                {/* Mark paid form */}
                {markingInst !== null && (
                  <View style={s.addPayForm}>
                    <View style={s.addPayDivider} />
                    <Text style={[s.lbl, { marginBottom: 12 }]}>
                      CONFIRM INSTALLMENT {markingInst} PAYMENT
                    </Text>
                    <InlineInput
                      label="PAYMENT DATE" value={markDate} onChange={setMarkDate}
                      placeholder="YYYY-MM-DD"
                    />
                    <InlineInput
                      label="NOTES (OPTIONAL)" value={markNotes} onChange={setMarkNotes}
                      placeholder="e.g. Cash, bank transfer..." multiline
                    />
                    <View style={s.addPayActions}>
                      <TouchableOpacity style={s.addPayCancel} onPress={() => setMarkingInst(null)}>
                        <Text style={s.addPayCancelTxt}>Cancel</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[s.addPaySave, savingPayment && s.btnOff]}
                        onPress={handleMarkInstallmentPaid}
                        disabled={savingPayment}
                      >
                        {savingPayment
                          ? <ActivityIndicator color={C.bg} size="small" />
                          : <><Feather name="check" size={13} color={C.bg} /><Text style={s.addPaySaveTxt}>CONFIRM</Text></>}
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
              </View>
            );
          })()}

          {/* ── Documents ───────────────────────────────────────────── */}
          <View style={s.updateCard}>
            <View style={s.docHeader}>
              <Text style={s.updateCardTitle}>DOCUMENTS</Text>
              {documents.length > 0 && (
                <View style={s.docCountBadge}>
                  <Text style={s.docCountTxt}>{documents.length}</Text>
                </View>
              )}
            </View>

            {loadingDocs ? (
              <ActivityIndicator color={C.gold} style={{ marginVertical: 12 }} />
            ) : documents.length === 0 && !showDocForm ? (
              <Text style={s.emptyPayTxt}>No documents attached</Text>
            ) : (
              documents.map((doc) => {
                const dtCfg = DOC_TYPES.find((d) => d.key === doc.doc_type) ?? DOC_TYPES[4];
                const isImage = doc.file_type?.startsWith('image/');
                return (
                  <View key={doc.id} style={s.docRow}>
                    <View style={s.docIcon}>
                      <Feather name={dtCfg.icon as any} size={14} color={C.gold} />
                    </View>
                    <View style={s.docInfo}>
                      <Text style={s.docName} numberOfLines={1}>{doc.file_name}</Text>
                      <View style={s.docMeta}>
                        <View style={[s.docTypeBadge, { backgroundColor: '#2A2216' }]}>
                          <Text style={[s.docTypeTxt, { color: C.gold }]}>{dtCfg.label.toUpperCase()}</Text>
                        </View>
                        {doc.file_size ? (
                          <Text style={s.docSize}>
                            {doc.file_size > 1024 * 1024
                              ? `${(doc.file_size / 1024 / 1024).toFixed(1)} MB`
                              : `${Math.round(doc.file_size / 1024)} KB`}
                          </Text>
                        ) : null}
                      </View>
                      {doc.notes ? <Text style={s.docNotesTxt}>{doc.notes}</Text> : null}
                    </View>
                    <View style={s.docActions}>
                      <TouchableOpacity style={s.docActionBtn} onPress={() => handleViewDocument(doc)}>
                        <Feather name={isImage ? 'image' : 'external-link'} size={14} color={C.blue} />
                      </TouchableOpacity>
                      <TouchableOpacity style={s.docActionBtn} onPress={() => handleDeleteDocument(doc)}>
                        <Feather name="trash-2" size={14} color={C.red} />
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}

            {/* Add document form */}
            {showDocForm ? (
              <View style={s.addPayForm}>
                <View style={s.addPayDivider} />

                {/* Doc type selector */}
                <Text style={[s.lbl, { marginBottom: 10 }]}>DOCUMENT TYPE</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8, paddingBottom: 14 }}>
                  {DOC_TYPES.map((dt) => (
                    <TouchableOpacity
                      key={dt.key}
                      style={[s.docTypeChip, docType === dt.key && s.docTypeChipOn]}
                      onPress={() => setDocType(dt.key)}
                    >
                      <Feather name={dt.icon as any} size={12}
                        color={docType === dt.key ? C.gold : C.textSecondary} />
                      <Text style={[s.docTypeChipTxt, docType === dt.key && s.docTypeChipTxtOn]}>
                        {dt.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>

                <InlineInput
                  label="NOTES (OPTIONAL)" value={docNotes} onChange={setDocNotes}
                  placeholder="e.g. Land title, vehicle registration..." multiline
                />

                {/* Pick source */}
                <Text style={[s.lbl, { marginBottom: 10 }]}>ATTACH FROM</Text>
                <View style={s.docPickRow}>
                  <TouchableOpacity
                    style={[s.docPickBtn, uploadingDoc && s.btnOff]}
                    onPress={handlePickDocument}
                    disabled={uploadingDoc}
                  >
                    <Feather name="file" size={14} color={C.textSecondary} />
                    <Text style={s.docPickBtnTxt}>Files</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[s.docPickBtn, uploadingDoc && s.btnOff]}
                    onPress={handlePickImage}
                    disabled={uploadingDoc}
                  >
                    <Feather name="image" size={14} color={C.textSecondary} />
                    <Text style={s.docPickBtnTxt}>Gallery</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[s.docPickBtn, uploadingDoc && s.btnOff]}
                    onPress={handleTakePhoto}
                    disabled={uploadingDoc}
                  >
                    <Feather name="camera" size={14} color={C.textSecondary} />
                    <Text style={s.docPickBtnTxt}>Camera</Text>
                  </TouchableOpacity>
                </View>

                {uploadingDoc && (
                  <View style={s.uploadingRow}>
                    <ActivityIndicator color={C.gold} size="small" />
                    <Text style={s.uploadingTxt}>Uploading...</Text>
                  </View>
                )}

                <TouchableOpacity style={s.addPayCancel} onPress={() => setShowDocForm(false)}>
                  <Text style={s.addPayCancelTxt}>Cancel</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity style={s.addPayBtn} onPress={() => setShowDocForm(true)}>
                <Feather name="paperclip" size={14} color={C.gold} />
                <Text style={s.addPayBtnTxt}>ATTACH DOCUMENT</Text>
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            style={[s.btn, saving && s.btnOff]}
            onPress={lType === 'short_term' ? handleUpdateShortTerm : handleSaveAnnualStatus}
            disabled={saving}
          >
            {saving ? <ActivityIndicator color={C.bg} size="small" />
              : <><Feather name="check" size={14} color={C.bg} /><Text style={s.btnTxt}>SAVE CHANGES</Text></>}
          </TouchableOpacity>
        </Animated.ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // ════════════════════════════════════════════════════════════════════════
  // LIST MODE
  // ════════════════════════════════════════════════════════════════════════
  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" />

      {/* Page header */}
      <View style={s.pageHeader}>
        <View>
          <Text style={s.pageTitle}>Applications</Text>
          <Text style={s.pageSub}>{loans.length} total records</Text>
        </View>
        <TouchableOpacity style={s.addBtn} onPress={() => { resetCreate(); setMode('create'); }} activeOpacity={0.8}>
          <Feather name="plus" size={18} color={C.bg} />
        </TouchableOpacity>
      </View>

      {/* Filter chips */}
      <View style={s.filterBar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.filterScroll}>
          {FILTERS.map((f) => (
            <TouchableOpacity
              key={f.key}
              style={[s.filterTab, filter===f.key && s.filterTabOn]}
              onPress={() => setFilter(f.key)}
            >
              <Text style={[s.filterTxt, filter===f.key && s.filterTxtOn]}>{f.label}</Text>
              <View style={[s.filterCount, filter===f.key && s.filterCountOn]}>
                <Text style={[s.filterCountTxt, filter===f.key && s.filterCountTxtOn]}>{counts[f.key]}</Text>
              </View>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Loan list */}
      <ScrollView
        contentContainerStyle={s.list}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.gold} colors={[C.gold]} />}
      >
        {loading ? (
          <ActivityIndicator color={C.gold} style={{ marginTop: 48 }} />
        ) : filtered.length === 0 ? (
          <View style={s.empty}>
            <Feather name="inbox" size={28} color={C.textMuted} />
            <Text style={s.emptyTitle}>No loans found</Text>
            <Text style={s.emptySub}>Tap + to record a new loan</Text>
          </View>
        ) : (
          filtered.map((loan) => {
            const lType = loan.loan_type ?? 'annual';
            const rate  = getRate(loan);
            const outstanding = loan.outstanding_principal ?? loan.amount;

            return (
              <View key={loan.id} style={s.card}>
                {/* Card header */}
                <View style={s.cardHeader}>
                  <View style={s.cardHeaderLeft}>
                    <Text style={s.cardBorrower}>{loan.borrower_name || 'Unknown'}</Text>
                    <Text style={s.cardPurpose}>{loan.purpose}</Text>
                  </View>
                  <View style={s.cardHeaderRight}>
                    <TypeBadge type={lType} />
                    <StatusBadge status={loan.status} />
                  </View>
                </View>

                {lType === 'annual' ? (() => {
                  const deducted = loan.amount - outstanding;
                  const hasDeduction = deducted > 0.001;
                  return (
                    <View style={s.cardAmountBlock}>
                      <Text style={s.cardAmount}>
                        ${outstanding.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        <Text style={s.cardAmountSub}> left</Text>
                      </Text>
                      {hasDeduction && (
                        <Text style={s.cardAmountOriginal}>
                          of ${loan.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} original
                          {' · '}
                          <Text style={{ color: C.green }}>${deducted.toLocaleString('en-US', { minimumFractionDigits: 2 })} paid off</Text>
                        </Text>
                      )}
                    </View>
                  );
                })() : (
                  <Text style={s.cardAmount}>
                    ${loan.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </Text>
                )}

                <View style={s.cardDivider} />

                {/* Stats per type */}
                {lType === 'short_term' ? (
                  <View style={s.statsRow}>
                    <View style={s.statCell}>
                      <Text style={s.statLbl}>RATE</Text>
                      <Text style={s.statVal}>{(rate*100).toFixed(1)}%</Text>
                    </View>
                    <View style={s.statCell}>
                      <Text style={s.statLbl}>DUE DATE</Text>
                      <Text style={[s.statVal, loan.status==='overdue' && { color: C.red }]}>
                        {fmtDate(loan.due_date)}
                      </Text>
                    </View>
                    <View style={s.statCell}>
                      <Text style={s.statLbl}>INTEREST</Text>
                      <Text style={[s.statVal, { color: C.gold }]}>${getShortTermInterest(loan).toFixed(2)}</Text>
                    </View>
                    <View style={s.statCell}>
                      <Text style={s.statLbl}>TOTAL DUE</Text>
                      <Text style={[s.statVal, { color: C.textPrimary }]}>${getShortTermTotal(loan).toFixed(2)}</Text>
                    </View>
                  </View>
                ) : lType === 'installment' ? (
                  <View style={s.statsRow}>
                    <View style={s.statCell}>
                      <Text style={s.statLbl}>INSTALLMENT</Text>
                      <Text style={[s.statVal, { color: C.gold }]}>${(loan.installment_amount ?? 0).toFixed(2)}</Text>
                    </View>
                    <View style={s.statCell}>
                      <Text style={s.statLbl}>PROGRESS</Text>
                      <Text style={[s.statVal, {
                        color: (loan.installments_paid ?? 0) >= (loan.installment_count ?? 1) ? C.green : C.textPrimary,
                      }]}>
                        {loan.installments_paid ?? 0}/{loan.installment_count ?? 0}
                      </Text>
                    </View>
                    <View style={s.statCell}>
                      <Text style={s.statLbl}>PERIOD</Text>
                      <Text style={s.statVal}>{loan.installment_period === 'daily' ? 'Daily' : 'Monthly'}</Text>
                    </View>
                    <View style={s.statCell}>
                      <Text style={s.statLbl}>NEXT DUE</Text>
                      <Text style={[s.statVal, { color: C.amber }]}>
                        {loan.status === 'completed' ? 'Done' : fmtDate(nextInstallmentDue(loan))}
                      </Text>
                    </View>
                  </View>
                ) : (
                  <View style={s.statsRow}>
                    <View style={s.statCell}>
                      <Text style={s.statLbl}>RATE</Text>
                      <Text style={s.statVal}>{(rate*100).toFixed(1)}%/mo</Text>
                    </View>
                    <View style={s.statCell}>
                      <Text style={s.statLbl}>PRINCIPAL</Text>
                      <Text style={[s.statVal, { color: outstanding > 0 ? C.amber : C.green }]}>
                        ${outstanding.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </Text>
                    </View>
                    <View style={s.statCell}>
                      <Text style={s.statLbl}>MONTHLY INT.</Text>
                      <Text style={[s.statVal, { color: C.gold }]}>${getMonthlyInterest(loan).toFixed(2)}</Text>
                    </View>
                    <View style={s.statCell}>
                      <Text style={s.statLbl}>START</Text>
                      <Text style={s.statVal}>{fmtDate(loan.start_date)}</Text>
                    </View>
                  </View>
                )}

                {/* Edit button */}
                <TouchableOpacity style={s.editBtn} onPress={() => openEdit(loan)} activeOpacity={0.7}>
                  <Feather name="edit-2" size={12} color={C.gold} />
                  <Text style={s.editBtnTxt}>EDIT</Text>
                </TouchableOpacity>
              </View>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
function statusColor(st: string) {
  if (st === 'completed') return C.green;
  if (st === 'overdue') return C.red;
  return C.gold;
}
function statusBg(st: string) {
  if (st === 'completed') return C.greenBg;
  if (st === 'overdue') return C.redBg;
  return '#2A2216';
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  scroll: { paddingHorizontal: 22, paddingBottom: 48 },
  // Page header
  pageHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 22, paddingTop: Platform.OS==='ios' ? 60 : 44,
    paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: C.border,
  },
  pageTitle: { fontSize: 26, fontWeight: '300', color: C.textPrimary, letterSpacing: 0.3, marginBottom: 2 },
  pageSub: { fontSize: 12, color: C.textSecondary },
  addBtn: {
    width: 40, height: 40, borderRadius: 2,
    backgroundColor: C.gold, justifyContent: 'center', alignItems: 'center',
  },
  // Sub header (create/edit)
  subHeader: {
    paddingTop: Platform.OS==='ios' ? 60 : 44,
    paddingBottom: 20, borderBottomWidth: 1, borderBottomColor: C.border, marginBottom: 24,
  },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 },
  backTxt: { fontSize: 13, color: C.textSecondary },
  subHeaderTitle: { fontSize: 24, fontWeight: '300', color: C.textPrimary, letterSpacing: 0.3 },
  // Filter bar
  filterBar: { borderBottomWidth: 1, borderBottomColor: C.border },
  filterScroll: { paddingHorizontal: 18, paddingVertical: 10, gap: 8, flexDirection: 'row' },
  filterTab: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 12, paddingVertical: 6,
    borderRadius: 2, borderWidth: 1, borderColor: C.border, backgroundColor: C.surface,
  },
  filterTabOn: { borderColor: C.gold, backgroundColor: '#2A2216' },
  filterTxt: { fontSize: 11, fontWeight: '600', color: C.textSecondary },
  filterTxtOn: { color: C.gold },
  filterCount: { minWidth: 16, height: 16, borderRadius: 8, backgroundColor: C.border, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 3 },
  filterCountOn: { backgroundColor: '#3A2E18' },
  filterCountTxt: { fontSize: 9, fontWeight: '700', color: C.textMuted },
  filterCountTxtOn: { color: C.gold },
  // List
  list: { padding: 18, paddingBottom: 32 },
  // Card
  card: {
    backgroundColor: C.surface, borderWidth: 1, borderColor: C.border,
    borderRadius: 2, padding: 18, marginBottom: 12,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 },
  cardHeaderLeft: { flex: 1, marginRight: 10 },
  cardHeaderRight: { gap: 4, alignItems: 'flex-end' },
  cardBorrower: { fontSize: 15, fontWeight: '600', color: C.textPrimary, letterSpacing: 0.2 },
  cardPurpose: { fontSize: 11, color: C.textSecondary, marginTop: 2 },
  cardAmountBlock: { marginBottom: 14 },
  cardAmount: { fontSize: 26, fontWeight: '300', color: C.textPrimary, letterSpacing: 0.5 },
  cardAmountSub: { fontSize: 13, fontWeight: '400', color: C.textSecondary, letterSpacing: 0 },
  cardAmountOriginal: { fontSize: 11, color: C.textMuted, marginTop: 3 },
  cardDivider: { height: 1, backgroundColor: C.border, marginBottom: 14 },
  statsRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 14 },
  statCell: { alignItems: 'center', flex: 1 },
  statLbl: { fontSize: 8, letterSpacing: 1.5, color: C.textMuted, fontWeight: '600', marginBottom: 3 },
  statVal: { fontSize: 12, fontWeight: '500', color: C.textPrimary },
  editBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    borderWidth: 1, borderColor: C.border, paddingVertical: 8, borderRadius: 2,
  },
  editBtnTxt: { fontSize: 10, fontWeight: '700', letterSpacing: 2, color: C.gold },
  // Detail card (edit mode)
  detailCard: {
    backgroundColor: C.surface, borderWidth: 1, borderColor: C.border,
    borderRadius: 2, padding: 20, marginBottom: 16,
  },
  detailTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 },
  detailBorrower: { fontSize: 18, fontWeight: '500', color: C.textPrimary, letterSpacing: 0.2 },
  detailPurpose: { fontSize: 12, color: C.textSecondary, marginTop: 2 },
  detailBadges: { gap: 4, alignItems: 'flex-end' },
  detailAmount: { fontSize: 32, fontWeight: '300', color: C.textPrimary, letterSpacing: 0.5, marginBottom: 14 },
  detailGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  detailCell: { minWidth: '40%', flex: 1 },
  detailCellLbl: { fontSize: 8, letterSpacing: 1.5, color: C.textMuted, fontWeight: '600', marginBottom: 3 },
  detailCellVal: { fontSize: 13, fontWeight: '500', color: C.textPrimary },
  // Update card
  updateCard: {
    backgroundColor: C.surface, borderWidth: 1, borderColor: C.border,
    borderRadius: 2, padding: 20, marginBottom: 16,
  },
  updateCardTitle: { fontSize: 9, letterSpacing: 2, color: C.goldDim, fontWeight: '700', marginBottom: 6 },
  updateCardSub: { fontSize: 12, color: C.textSecondary, lineHeight: 18, marginBottom: 16 },
  statusChips: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  statusChip: {
    flex: 1, paddingVertical: 10, borderWidth: 1, borderColor: C.border,
    borderRadius: 2, alignItems: 'center', backgroundColor: C.surfaceHi,
  },
  statusChipOn: (st: string) => ({ borderColor: statusColor(st), backgroundColor: statusBg(st) }),
  statusChipTxt: { fontSize: 11, fontWeight: '600', color: C.textSecondary },
  statusChipTxtOn: (st: string) => ({ color: statusColor(st) }),
  lateWarning: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    marginTop: 4, marginBottom: 6,
  },
  lateWarningTxt: { fontSize: 11, color: C.red },
  returnBreakdown: { marginTop: 6, padding: 10, backgroundColor: C.surfaceHi, borderRadius: 6 },
  returnBreakdownTxt: { fontSize: 11, color: C.textSecondary, lineHeight: 18 },
  // Payment preview
  paymentPreview: {
    backgroundColor: C.surfaceHi, borderRadius: 2, padding: 14,
    marginTop: 6, marginBottom: 4,
  },
  paymentPreviewRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5 },
  paymentPreviewLbl: { fontSize: 12, color: C.textSecondary },
  paymentPreviewVal: { fontSize: 13, fontWeight: '600', color: C.textPrimary },
  // Loan type toggle
  typeRow: { flexDirection: 'row', gap: 10 },
  typeBtn: {
    flex: 1, alignItems: 'center', paddingVertical: 14, gap: 4,
    borderWidth: 1, borderColor: C.border, borderRadius: 2, backgroundColor: C.surface,
  },
  typeBtnOn: { borderColor: C.gold, backgroundColor: '#2A2216' },
  typeBtnTxt: { fontSize: 13, fontWeight: '600', color: C.textSecondary },
  typeBtnTxtOn: { color: C.gold },
  typeBtnSub: { fontSize: 9, color: C.textMuted },
  // Amount input
  amtRow: {
    flexDirection: 'row', alignItems: 'center',
    borderBottomWidth: 1, borderBottomColor: C.border, paddingBottom: 8, marginBottom: 4,
  },
  amtPrefix: { fontSize: 28, fontWeight: '300', color: C.textMuted, marginRight: 4 },
  amtInput: { flex: 1, fontSize: 30, fontWeight: '300', color: C.textPrimary, padding: 0 },
  // Day picker
  dayRow: { flexDirection: 'row', gap: 6, marginBottom: 10 },
  dayPill: { flex: 1, paddingVertical: 9, borderWidth: 1, borderColor: C.border, borderRadius: 2, alignItems: 'center', backgroundColor: C.surface },
  dayPillOn: { borderColor: C.gold, backgroundColor: '#2A2216' },
  dayPillTxt: { fontSize: 11, fontWeight: '600', color: C.textSecondary },
  dayPillTxtOn: { color: C.gold },
  // Purpose chips
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderWidth: 1, borderColor: C.border, borderRadius: 2, backgroundColor: C.surface },
  chipOn: { borderColor: C.gold, backgroundColor: '#2A2216' },
  chipTxt: { fontSize: 11, color: C.textSecondary, fontWeight: '500' },
  chipTxtOn: { color: C.gold, fontWeight: '600' },
  // Misc
  block: { marginBottom: 16 },
  lbl: { fontSize: 9, letterSpacing: 2.5, color: C.textMuted, fontWeight: '700', marginBottom: 10 },
  err: { fontSize: 11, color: C.red, marginTop: 4, letterSpacing: 0.2 },
  hint: { fontSize: 10, color: C.textMuted, marginTop: 4, letterSpacing: 0.3 },
  btn: {
    backgroundColor: C.gold, paddingVertical: 16, borderRadius: 2,
    alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 10, marginBottom: 12,
  },
  btnOff: { opacity: 0.6 },
  btnTxt: { color: C.bg, fontSize: 12, fontWeight: '800', letterSpacing: 3 },
  empty: {
    alignItems: 'center', paddingVertical: 60,
    borderWidth: 1, borderColor: C.border, borderStyle: 'dashed', borderRadius: 2,
  },
  emptyTitle: { fontSize: 15, color: C.textSecondary, marginTop: 12 },
  emptySub: { fontSize: 12, color: C.textMuted, marginTop: 6 },
  // ── Payment summary ──────────────────────────────────────────────────────
  paySummaryRow: { flexDirection: 'row' },
  paySumCell: { flex: 1, alignItems: 'center', paddingVertical: 6 },
  paySumVal: { fontSize: 16, fontWeight: '500', color: C.textPrimary, letterSpacing: 0.3, marginBottom: 3 },
  paySumLbl: { fontSize: 7, letterSpacing: 1.8, color: C.textMuted, fontWeight: '700' },
  // ── Payment history rows ─────────────────────────────────────────────────
  emptyPayTxt: { fontSize: 12, color: C.textMuted, textAlign: 'center', paddingVertical: 14 },
  payRow: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10,
    paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.border,
  },
  payTypeDot: { width: 8, height: 8, borderRadius: 4, marginTop: 4 },
  payInfo: { flex: 1 },
  payInfoTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  payDate: { fontSize: 12, fontWeight: '500', color: C.textPrimary },
  payBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 2 },
  payBadgeTxt: { fontSize: 8, fontWeight: '700', letterSpacing: 1.2 },
  payAmtRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  payAmt: { fontSize: 13, color: C.textSecondary },
  payBalance: { fontSize: 11, color: C.gold, fontWeight: '600' },
  payNotes: { fontSize: 10, color: C.textMuted, marginTop: 3, fontStyle: 'italic' },
  // ── Add payment form ─────────────────────────────────────────────────────
  addPayBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7,
    marginTop: 14, paddingVertical: 10,
    borderWidth: 1, borderColor: C.border, borderStyle: 'dashed', borderRadius: 2,
  },
  addPayBtnTxt: { fontSize: 11, fontWeight: '700', letterSpacing: 2, color: C.gold },
  addPayForm: { marginTop: 4 },
  addPayDivider: { height: 1, backgroundColor: C.border, marginBottom: 16 },
  addPayActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  addPayCancel: {
    flex: 1, paddingVertical: 12, borderRadius: 2,
    borderWidth: 1, borderColor: C.border, alignItems: 'center',
  },
  addPayCancelTxt: { fontSize: 12, fontWeight: '600', color: C.textSecondary },
  addPaySave: {
    flex: 2, paddingVertical: 12, borderRadius: 2,
    backgroundColor: C.gold, flexDirection: 'row',
    justifyContent: 'center', alignItems: 'center', gap: 8,
  },
  addPaySaveTxt: { fontSize: 12, fontWeight: '800', letterSpacing: 2, color: C.bg },
  // ── Installment schedule ─────────────────────────────────────────────────
  schedProgressRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  schedProgressTxt: { fontSize: 11, color: C.textSecondary, fontWeight: '600' },
  schedBar: {
    height: 4, borderRadius: 2, backgroundColor: C.border,
    flexDirection: 'row', overflow: 'hidden', marginBottom: 16,
  },
  schedBarFill: { backgroundColor: C.gold, borderRadius: 2 },
  schedItem: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: C.border,
  },
  schedItemPaid: { opacity: 0.7 },
  schedNum: {
    width: 24, height: 24, borderRadius: 12,
    backgroundColor: C.surfaceHi, alignItems: 'center', justifyContent: 'center',
  },
  schedNumTxt: { fontSize: 10, fontWeight: '700', color: C.textSecondary },
  schedInfo: { flex: 1 },
  schedDate: { fontSize: 12, color: C.textPrimary, fontWeight: '500' },
  schedPaidDate: { fontSize: 10, color: C.textMuted, marginTop: 2 },
  schedAmt: { fontSize: 13, fontWeight: '600', color: C.textPrimary },
  schedPending: { width: 24, height: 24 },
  markPaidBtn: {
    paddingHorizontal: 10, paddingVertical: 5,
    backgroundColor: C.gold, borderRadius: 2,
  },
  markPaidBtnTxt: { fontSize: 9, fontWeight: '800', letterSpacing: 1.5, color: C.bg },
  // ── Documents ────────────────────────────────────────────────────────────
  docHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  docCountBadge: {
    minWidth: 18, height: 18, borderRadius: 9, backgroundColor: '#2A2216',
    paddingHorizontal: 5, justifyContent: 'center', alignItems: 'center',
  },
  docCountTxt: { fontSize: 9, fontWeight: '700', color: C.gold },
  docRow: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10,
    paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.border,
  },
  docIcon: {
    width: 32, height: 32, borderRadius: 2, backgroundColor: '#2A2216',
    alignItems: 'center', justifyContent: 'center',
  },
  docInfo: { flex: 1 },
  docName: { fontSize: 13, fontWeight: '500', color: C.textPrimary, marginBottom: 5 },
  docMeta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  docTypeBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 2 },
  docTypeTxt: { fontSize: 7, fontWeight: '700', letterSpacing: 1.2 },
  docSize: { fontSize: 10, color: C.textMuted },
  docNotesTxt: { fontSize: 11, color: C.textMuted, marginTop: 4, fontStyle: 'italic' },
  docActions: { flexDirection: 'row', gap: 4 },
  docActionBtn: {
    width: 32, height: 32, borderRadius: 2, backgroundColor: C.surfaceHi,
    alignItems: 'center', justifyContent: 'center',
  },
  docPickRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  docPickBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 12, borderWidth: 1, borderColor: C.border,
    borderRadius: 2, backgroundColor: C.surfaceHi,
  },
  docPickBtnTxt: { fontSize: 12, fontWeight: '600', color: C.textSecondary },
  docTypeChip: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 12, paddingVertical: 8,
    borderWidth: 1, borderColor: C.border, borderRadius: 2, backgroundColor: C.surface,
  },
  docTypeChipOn: { borderColor: C.gold, backgroundColor: '#2A2216' },
  docTypeChipTxt: { fontSize: 11, fontWeight: '600', color: C.textSecondary },
  docTypeChipTxtOn: { color: C.gold },
  uploadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  uploadingTxt: { fontSize: 12, color: C.textSecondary },
  // ── Client picker ────────────────────────────────────────────────────────
  clientPickerBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    borderWidth: 1, borderColor: C.border, borderRadius: 2,
    backgroundColor: C.surface, padding: 12, marginTop: 4,
  },
  clientPickerAvatar: {
    width: 32, height: 32, borderRadius: 16,
    backgroundColor: C.goldBg, justifyContent: 'center', alignItems: 'center',
  },
  clientPickerAvatarTxt: { fontSize: 11, fontWeight: '700', color: C.gold },
  clientPickerName: { fontSize: 14, fontWeight: '500', color: C.textPrimary },
  clientPickerSub:  { fontSize: 11, color: C.textMuted, marginTop: 1 },
  clientPickerPlaceholder: { flex: 1, fontSize: 14, color: C.textMuted },
  clientDropdown: {
    borderWidth: 1, borderColor: C.gold, borderRadius: 2,
    backgroundColor: C.surface, marginTop: 4, overflow: 'hidden',
  },
  clientDropdownSearch: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    padding: 10, borderBottomWidth: 1, borderBottomColor: C.border,
  },
  clientDropdownInput: { flex: 1, fontSize: 13, color: C.textPrimary, padding: 0 },
  clientDropdownItem: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 10, paddingHorizontal: 12,
    borderBottomWidth: 1, borderBottomColor: C.border,
  },
  clientDropdownItemOn: { backgroundColor: C.goldBg },
  clientDropdownAvatar: {
    width: 30, height: 30, borderRadius: 15,
    backgroundColor: C.surfaceHi, justifyContent: 'center', alignItems: 'center',
  },
  clientDropdownAvatarTxt: { fontSize: 10, fontWeight: '700', color: C.textSecondary },
  clientDropdownName: { fontSize: 13, fontWeight: '500', color: C.textPrimary },
  clientDropdownSub:  { fontSize: 10, color: C.textMuted, marginTop: 1 },
  clientDropdownEmpty: { fontSize: 12, color: C.textMuted, textAlign: 'center', padding: 16 },
  clientDropdownDivider: { height: 1, backgroundColor: C.border },
  clientManualRow: { padding: 12 },
  clientManualLbl: { fontSize: 8, letterSpacing: 2, color: C.textMuted, fontWeight: '700', marginBottom: 8 },
  clientManualInput: {
    fontSize: 14, color: C.textPrimary,
    borderBottomWidth: 1, borderBottomColor: C.border, paddingBottom: 6, padding: 0,
  },
  // ── Backfill history ─────────────────────────────────────────────────────
  backfillBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: C.goldBg, borderWidth: 1, borderColor: C.gold + '50',
    borderRadius: 2, padding: 14, marginBottom: 16,
  },
  backfillBtnTitle: { fontSize: 11, fontWeight: '700', letterSpacing: 1.5, color: C.gold, marginBottom: 2 },
  backfillBtnSub:   { fontSize: 11, color: C.goldDim },
  bfSummaryRow: {
    flexDirection: 'row', backgroundColor: C.surface,
    borderWidth: 1, borderColor: C.border, borderRadius: 2,
    marginBottom: 10, paddingVertical: 12,
  },
  bfSumCell: { flex: 1, alignItems: 'center' },
  bfSumVal:  { fontSize: 14, fontWeight: '600', color: C.textPrimary, marginBottom: 3 },
  bfSumLbl:  { fontSize: 7, letterSpacing: 1.5, color: C.textMuted, fontWeight: '700' },
  bfOutstandingRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: C.surfaceHi, borderRadius: 2, padding: 10, marginBottom: 12,
  },
  bfOutstandingTxt: { fontSize: 12, color: C.textSecondary, flex: 1 },
  bfOutstandingInt: { fontSize: 11, color: C.gold, fontWeight: '600' },
  bfMonthRow: {
    backgroundColor: C.surface, borderWidth: 1, borderColor: C.border,
    borderRadius: 2, marginBottom: 6, overflow: 'hidden',
  },
  bfMonthRowPaid: { borderColor: C.greenBg, opacity: 0.85 },
  bfMonthMain: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 },
  bfMonthNum: {
    width: 28, height: 28, borderRadius: 14,
    backgroundColor: C.surfaceHi, alignItems: 'center', justifyContent: 'center',
    flexShrink: 0,
  },
  bfMonthNumTxt: { fontSize: 11, fontWeight: '700', color: C.textMuted },
  bfMonthInfo:   { flex: 1 },
  bfMonthLabel:  { fontSize: 13, fontWeight: '500', color: C.textPrimary },
  bfMonthDue:    { fontSize: 10, color: C.textMuted, marginTop: 2 },
  bfMonthRight:  { alignItems: 'flex-end', gap: 4 },
  bfPaidAmt:     { fontSize: 13, fontWeight: '600' },
  bfLateBadge:   { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 2 },
  bfLateTxt:     { fontSize: 7, fontWeight: '700', letterSpacing: 1.2 },
  bfRecordBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 10, paddingVertical: 6,
    borderWidth: 1, borderColor: C.gold, borderRadius: 2,
  },
  bfRecordBtnTxt: { fontSize: 9, fontWeight: '800', letterSpacing: 1.5, color: C.gold },
  bfForm: { paddingHorizontal: 12, paddingBottom: 14 },
  bfFormDivider: { height: 1, backgroundColor: C.border, marginBottom: 12 },
  bfFormRow: { flexDirection: 'row', gap: 0 },
});
