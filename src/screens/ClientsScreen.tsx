import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  ActivityIndicator, StatusBar, RefreshControl, Platform,
  TextInput, Alert, KeyboardAvoidingView,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { supabase } from '../lib/supabaseClient';

// ─── Design tokens ────────────────────────────────────────────────────────────
const C = {
  bg: '#18191F', surface: '#21222A', surfaceHi: '#272830',
  border: '#2C2D3A', borderActive: '#C8A96E',
  gold: '#C8A96E', goldDim: '#9A8052', goldBg: '#2A2216',
  textPrimary: '#F2EDE6', textSecondary: '#7C7C8E', textMuted: '#52525F',
  green: '#4CAF80', greenBg: '#182A20',
  amber: '#E8A838', amberBg: '#2C2010',
  red: '#E05252', redBg: '#2E1414',
  blue: '#6B9FD4', blueBg: '#182230',
  purple: '#9B7FD4', purpleBg: '#1E1A2E',
};

// ─── Types ────────────────────────────────────────────────────────────────────
type LoanType   = 'short_term' | 'annual' | 'installment';
type LoanStatus = 'active' | 'completed' | 'overdue' | 'pending' | 'returned' | 'approved' | 'rejected';
type Loan = {
  id: string;
  loan_type?: LoanType;
  client_id?: string | null;
  borrower_name?: string;
  amount: number;
  purpose?: string;
  interest_rate?: number;
  outstanding_principal?: number;
  installment_period?: 'daily' | 'monthly';
  installment_count?: number;
  installment_amount?: number;
  installments_paid?: number;
  start_date?: string;
  due_date?: string;
  return_date?: string;
  status: LoanStatus;
  created_at: string;
};
type ClientRecord = {
  id: string;
  user_id: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  id_number?: string | null;
  notes?: string | null;
  created_at: string;
};
type ClientWithStats = ClientRecord & {
  loans: Loan[];
  totalPrincipal: number;
  totalInterest: number;
  outstanding: number;
  activeCount: number;
  completedCount: number;
  overdueCount: number;
};
type Mode = 'list' | 'create' | 'edit' | 'detail';

// ─── Helpers ──────────────────────────────────────────────────────────────────
function localDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function todayStr() { return localDateStr(new Date()); }
function fmtDate(s?: string | null) {
  if (!s) return '—';
  try { return new Date(s + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); }
  catch { return s; }
}
function getRate(loan: Loan) { return loan.interest_rate ?? 0.05; }
function calcInterest(loan: Loan): number {
  const rate = getRate(loan);
  if (loan.loan_type === 'short_term') {
    const start = loan.start_date ?? loan.created_at.split('T')[0];
    const end   = loan.return_date ?? loan.due_date ?? todayStr();
    const days  = Math.max(1, Math.round(
      (new Date(end + 'T00:00:00').getTime() - new Date(start + 'T00:00:00').getTime()) / 86_400_000
    ));
    return loan.amount * (rate / 30) * days;
  }
  if (loan.loan_type === 'installment') {
    const paid  = loan.installments_paid ?? 0;
    const count = loan.installment_count ?? 1;
    const totalInt = loan.amount * rate * count;
    return paid > 0 ? (totalInt / count) * paid : 0;
  }
  const outstanding = loan.outstanding_principal ?? loan.amount;
  const start   = loan.start_date ?? loan.created_at.split('T')[0];
  const startDt = new Date(start + 'T00:00:00');
  const nowDt   = new Date();
  const months  = Math.max(1,
    (nowDt.getFullYear() - startDt.getFullYear()) * 12 + nowDt.getMonth() - startDt.getMonth()
  );
  return outstanding * rate * months;
}
function buildStats(client: ClientRecord, loans: Loan[]): ClientWithStats {
  const cl = loans.filter((l) =>
    l.client_id === client.id ||
    (!l.client_id && (l.borrower_name ?? '').toLowerCase() === client.name.toLowerCase())
  ).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const outstanding = cl.reduce(
    (s, l) => s + ((l.status === 'active' || l.status === 'approved')
      ? (l.outstanding_principal ?? l.amount) : 0), 0
  );
  return {
    ...client,
    loans: cl,
    totalPrincipal:  cl.reduce((s, l) => s + l.amount, 0),
    totalInterest:   cl.reduce((s, l) => s + calcInterest(l), 0),
    outstanding,
    activeCount:     cl.filter((l) => l.status === 'active' || l.status === 'approved').length,
    completedCount:  cl.filter((l) => l.status === 'completed' || l.status === 'returned').length,
    overdueCount:    cl.filter((l) => l.status === 'overdue').length,
  };
}

function initials(name: string) {
  const parts = name.trim().split(' ').filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}
const AVATAR_COLORS = [
  { bg: '#2A2216', color: C.gold    },
  { bg: '#182A20', color: C.green   },
  { bg: '#182230', color: C.blue    },
  { bg: '#2E1414', color: C.red     },
  { bg: '#1E1A2E', color: C.purple  },
];
function avatarColor(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) & 0xffff;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

// ─── Sub-components ───────────────────────────────────────────────────────────
function StatusBadge({ status }: { status: string }) {
  const m: Record<string, { bg: string; color: string }> = {
    active:    { bg: C.greenBg,  color: C.green  },
    approved:  { bg: C.greenBg,  color: C.green  },
    completed: { bg: C.blueBg,   color: C.blue   },
    returned:  { bg: C.blueBg,   color: C.blue   },
    overdue:   { bg: C.redBg,    color: C.red    },
    pending:   { bg: C.amberBg,  color: C.amber  },
  };
  const t = m[status] ?? m.pending;
  return (
    <View style={[bd.wrap, { backgroundColor: t.bg }]}>
      <Text style={[bd.txt, { color: t.color }]}>{status.toUpperCase()}</Text>
    </View>
  );
}
const bd = StyleSheet.create({
  wrap: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 2 },
  txt:  { fontSize: 8, fontWeight: '700', letterSpacing: 1.2 },
});

function FieldInput({
  label, value, onChange, placeholder, numeric, multiline, icon,
}: {
  label: string; value: string; onChange: (v: string) => void;
  placeholder?: string; numeric?: boolean; multiline?: boolean; icon?: string;
}) {
  return (
    <View style={fi.wrap}>
      <Text style={fi.label}>{label}</Text>
      <View style={fi.row}>
        {icon ? <Feather name={icon as any} size={14} color={C.textMuted} style={fi.icon} /> : null}
        <TextInput
          style={[fi.input, multiline && fi.multi]}
          value={value} onChangeText={onChange}
          placeholder={placeholder} placeholderTextColor={C.textMuted}
          keyboardType={numeric ? 'decimal-pad' : 'default'}
          selectionColor={C.gold} multiline={multiline}
          textAlignVertical={multiline ? 'top' : 'auto'}
          autoCapitalize={numeric ? 'none' : 'words'}
        />
      </View>
    </View>
  );
}
const fi = StyleSheet.create({
  wrap:  { marginBottom: 18 },
  label: { fontSize: 9, letterSpacing: 2, color: C.textMuted, fontWeight: '700', marginBottom: 8 },
  row:   { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: C.border, paddingBottom: 8 },
  icon:  { marginRight: 8 },
  input: { flex: 1, fontSize: 15, color: C.textPrimary, padding: 0 },
  multi: { minHeight: 70, paddingTop: 4 },
});

// ─── ClientsScreen ────────────────────────────────────────────────────────────
export default function ClientsScreen() {
  const [mode,       setMode]       = useState<Mode>('list');
  const [clients,    setClients]    = useState<ClientRecord[]>([]);
  const [loans,      setLoans]      = useState<Loan[]>([]);
  const [loading,    setLoading]    = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving,     setSaving]     = useState(false);
  const [query,      setQuery]      = useState('');
  const [selected,   setSelected]   = useState<ClientWithStats | null>(null);
  const [editTarget, setEditTarget] = useState<ClientRecord | null>(null);

  // Form state
  const [fName,     setFName]     = useState('');
  const [fPhone,    setFPhone]    = useState('');
  const [fEmail,    setFEmail]    = useState('');
  const [fAddress,  setFAddress]  = useState('');
  const [fIdNum,    setFIdNum]    = useState('');
  const [fNotes,    setFNotes]    = useState('');
  const [fErrors,   setFErrors]   = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const [{ data: cl }, { data: lo }, { data: pays }] = await Promise.all([
      supabase.from('clients').select('*').order('name'),
      supabase.from('loans').select('*').order('created_at', { ascending: false }),
      supabase.from('loan_payments').select('loan_id, amount').eq('payment_type', 'principal'),
    ]);
    // Compute outstanding from principal payment history
    const deductedMap: Record<string, number> = {};
    ((pays ?? []) as { loan_id: string; amount: number }[]).forEach((p) => {
      deductedMap[p.loan_id] = (deductedMap[p.loan_id] ?? 0) + p.amount;
    });
    const loans = ((lo as Loan[]) ?? []).map((loan) => {
      const totalDeducted = deductedMap[loan.id] ?? 0;
      if (totalDeducted > 0) {
        return { ...loan, outstanding_principal: Math.max(0, loan.amount - totalDeducted) };
      }
      return loan;
    });
    setClients((cl as ClientRecord[]) ?? []);
    setLoans(loans);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => { load(); }, [load]);
  const onRefresh = () => { setRefreshing(true); load(); };

  const clientsWithStats = clients.map((c) => buildStats(c, loans));
  const filtered = query.trim()
    ? clientsWithStats.filter((c) => c.name.toLowerCase().includes(query.toLowerCase()))
    : clientsWithStats;

  function openCreate() {
    setFName(''); setFPhone(''); setFEmail(''); setFAddress(''); setFIdNum(''); setFNotes('');
    setFErrors({});
    setEditTarget(null);
    setMode('create');
  }

  function openEdit(client: ClientWithStats) {
    setFName(client.name);
    setFPhone(client.phone ?? '');
    setFEmail(client.email ?? '');
    setFAddress(client.address ?? '');
    setFIdNum(client.id_number ?? '');
    setFNotes(client.notes ?? '');
    setFErrors({});
    setEditTarget(client);
    setMode('edit');
  }

  async function handleSave() {
    const e: Record<string, string> = {};
    if (!fName.trim()) e.name = 'Name is required';
    setFErrors(e);
    if (Object.keys(e).length) return;

    setSaving(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setSaving(false); return; }

    const payload = {
      name:       fName.trim(),
      phone:      fPhone.trim() || null,
      email:      fEmail.trim() || null,
      address:    fAddress.trim() || null,
      id_number:  fIdNum.trim() || null,
      notes:      fNotes.trim() || null,
    };

    if (mode === 'create') {
      const { error } = await supabase.from('clients').insert([{ ...payload, user_id: user.id }]);
      if (error) { Alert.alert('Error', error.message); }
      else { await load(); setMode('list'); }
    } else if (editTarget) {
      const { error } = await supabase.from('clients').update(payload).eq('id', editTarget.id);
      if (error) { Alert.alert('Error', error.message); }
      else {
        await load();
        // refresh detail view if open
        if (selected?.id === editTarget.id) {
          const updated = buildStats({ ...editTarget, ...payload }, loans);
          setSelected(updated);
        }
        setMode(selected ? 'detail' : 'list');
      }
    }
    setSaving(false);
  }

  async function handleDeleteClient(client: ClientWithStats) {
    if (client.loans.length > 0) {
      Alert.alert(
        'Cannot delete',
        `This client has ${client.loans.length} loan record(s). Remove all their loans first.`
      );
      return;
    }
    Alert.alert(
      'Delete client',
      `Remove "${client.name}" permanently?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete', style: 'destructive',
          onPress: async () => {
            await supabase.from('clients').delete().eq('id', client.id);
            setSelected(null);
            setMode('list');
            await load();
          },
        },
      ]
    );
  }

  // ════════════════════════════════════════════════════════════════════════
  // CREATE / EDIT FORM
  // ════════════════════════════════════════════════════════════════════════
  if (mode === 'create' || mode === 'edit') {
    return (
      <KeyboardAvoidingView style={s.root} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <StatusBar barStyle="light-content" />
        <ScrollView
          contentContainerStyle={s.scroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Header */}
          <View style={s.subHeader}>
            <TouchableOpacity style={s.backBtn} onPress={() => setMode(mode === 'edit' && selected ? 'detail' : 'list')}>
              <Feather name="arrow-left" size={18} color={C.textSecondary} />
              <Text style={s.backTxt}>{mode === 'edit' && selected ? selected.name : 'Clients'}</Text>
            </TouchableOpacity>
            <Text style={s.subHeaderTitle}>{mode === 'create' ? 'New Client' : 'Edit Client'}</Text>
          </View>

          {/* Form */}
          <View style={s.card}>
            <Text style={s.cardSectionLbl}>BASIC INFO</Text>
            <FieldInput
              label="FULL NAME" value={fName} onChange={setFName}
              placeholder="e.g. John Smith" icon="user"
            />
            {fErrors.name ? <Text style={s.err}>{fErrors.name}</Text> : null}

            <FieldInput
              label="PHONE NUMBER" value={fPhone} onChange={setFPhone}
              placeholder="+1 555 000 0000" icon="phone"
            />
            <FieldInput
              label="EMAIL" value={fEmail} onChange={setFEmail}
              placeholder="example@email.com" icon="mail"
            />
          </View>

          <View style={s.card}>
            <Text style={s.cardSectionLbl}>IDENTITY & ADDRESS</Text>
            <FieldInput
              label="ID NUMBER / PASSPORT" value={fIdNum} onChange={setFIdNum}
              placeholder="National ID or passport number" icon="credit-card"
            />
            <FieldInput
              label="ADDRESS" value={fAddress} onChange={setFAddress}
              placeholder="Home or work address" icon="map-pin" multiline
            />
          </View>

          <View style={s.card}>
            <Text style={s.cardSectionLbl}>NOTES</Text>
            <FieldInput
              label="NOTES (OPTIONAL)" value={fNotes} onChange={setFNotes}
              placeholder="Any additional information..." multiline
            />
          </View>

          <TouchableOpacity style={[s.btn, saving && s.btnOff]} onPress={handleSave} disabled={saving}>
            {saving
              ? <ActivityIndicator color={C.bg} size="small" />
              : <><Feather name="check" size={14} color={C.bg} /><Text style={s.btnTxt}>
                  {mode === 'create' ? 'CREATE CLIENT' : 'SAVE CHANGES'}
                </Text></>}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // ════════════════════════════════════════════════════════════════════════
  // DETAIL VIEW
  // ════════════════════════════════════════════════════════════════════════
  if (mode === 'detail' && selected) {
    const ac = avatarColor(selected.name);
    return (
      <View style={s.root}>
        <StatusBar barStyle="light-content" />
        <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>

          {/* Header */}
          <View style={s.subHeader}>
            <TouchableOpacity style={s.backBtn} onPress={() => { setMode('list'); setSelected(null); }}>
              <Feather name="arrow-left" size={18} color={C.textSecondary} />
              <Text style={s.backTxt}>Clients</Text>
            </TouchableOpacity>
            <View style={s.detailHeaderActions}>
              <TouchableOpacity style={s.detailActionBtn} onPress={() => openEdit(selected)}>
                <Feather name="edit-2" size={14} color={C.gold} />
                <Text style={s.detailActionTxt}>Edit</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.detailActionBtn, { borderColor: C.redBg }]} onPress={() => handleDeleteClient(selected)}>
                <Feather name="trash-2" size={14} color={C.red} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Hero card */}
          <View style={s.heroCard}>
            <View style={[s.heroAvatar, { backgroundColor: ac.bg, borderColor: ac.color + '60' }]}>
              <Text style={[s.heroAvatarTxt, { color: ac.color }]}>{initials(selected.name)}</Text>
            </View>
            <Text style={s.heroName}>{selected.name}</Text>
            <Text style={s.heroSub}>
              {selected.loans.length} loan{selected.loans.length !== 1 ? 's' : ''} · Since {fmtDate(selected.loans[selected.loans.length - 1]?.created_at.split('T')[0])}
            </Text>

            <View style={s.heroStats}>
              <View style={s.heroStat}>
                <Text style={s.heroStatVal}>${selected.totalPrincipal.toLocaleString()}</Text>
                <Text style={s.heroStatLbl}>TOTAL BORROWED</Text>
              </View>
              <View style={s.heroStatDiv} />
              <View style={s.heroStat}>
                <Text style={[s.heroStatVal, { color: C.green }]}>${selected.totalInterest.toFixed(2)}</Text>
                <Text style={s.heroStatLbl}>INT. EARNED</Text>
              </View>
              <View style={s.heroStatDiv} />
              <View style={s.heroStat}>
                <Text style={[s.heroStatVal, { color: selected.outstanding > 0 ? C.amber : C.green }]}>
                  ${selected.outstanding.toLocaleString()}
                </Text>
                <Text style={s.heroStatLbl}>OUTSTANDING</Text>
              </View>
            </View>

            <View style={s.statusPills}>
              {selected.activeCount > 0 && (
                <View style={[s.statusPill, { backgroundColor: C.greenBg }]}>
                  <View style={[s.statusDot, { backgroundColor: C.green }]} />
                  <Text style={[s.statusPillTxt, { color: C.green }]}>{selected.activeCount} Active</Text>
                </View>
              )}
              {selected.overdueCount > 0 && (
                <View style={[s.statusPill, { backgroundColor: C.redBg }]}>
                  <View style={[s.statusDot, { backgroundColor: C.red }]} />
                  <Text style={[s.statusPillTxt, { color: C.red }]}>{selected.overdueCount} Overdue</Text>
                </View>
              )}
              {selected.completedCount > 0 && (
                <View style={[s.statusPill, { backgroundColor: C.blueBg }]}>
                  <View style={[s.statusDot, { backgroundColor: C.blue }]} />
                  <Text style={[s.statusPillTxt, { color: C.blue }]}>{selected.completedCount} Closed</Text>
                </View>
              )}
            </View>
          </View>

          {/* Contact info */}
          {(selected.phone || selected.email || selected.id_number || selected.address) && (
            <View style={s.card}>
              <Text style={s.cardSectionLbl}>CONTACT INFO</Text>
              {selected.phone ? (
                <View style={s.infoRow}>
                  <Feather name="phone" size={13} color={C.textMuted} />
                  <Text style={s.infoTxt}>{selected.phone}</Text>
                </View>
              ) : null}
              {selected.email ? (
                <View style={s.infoRow}>
                  <Feather name="mail" size={13} color={C.textMuted} />
                  <Text style={s.infoTxt}>{selected.email}</Text>
                </View>
              ) : null}
              {selected.id_number ? (
                <View style={s.infoRow}>
                  <Feather name="credit-card" size={13} color={C.textMuted} />
                  <Text style={s.infoTxt}>{selected.id_number}</Text>
                </View>
              ) : null}
              {selected.address ? (
                <View style={s.infoRow}>
                  <Feather name="map-pin" size={13} color={C.textMuted} />
                  <Text style={s.infoTxt}>{selected.address}</Text>
                </View>
              ) : null}
              {selected.notes ? (
                <View style={[s.infoRow, { alignItems: 'flex-start' }]}>
                  <Feather name="file-text" size={13} color={C.textMuted} style={{ marginTop: 2 }} />
                  <Text style={[s.infoTxt, { fontStyle: 'italic' }]}>{selected.notes}</Text>
                </View>
              ) : null}
            </View>
          )}

          {/* Loan history */}
          <View style={s.sectionHead}>
            <Text style={s.sectionTitle}>LOAN HISTORY</Text>
            <View style={s.sectionCountBadge}>
              <Text style={s.sectionCountTxt}>{selected.loans.length}</Text>
            </View>
          </View>

          {selected.loans.length === 0 ? (
            <View style={s.empty}>
              <Feather name="inbox" size={24} color={C.textMuted} />
              <Text style={s.emptyTitle}>No loans yet</Text>
            </View>
          ) : (
            selected.loans.map((loan) => {
              const isShort = loan.loan_type === 'short_term';
              const isInst  = loan.loan_type === 'installment';
              const rate    = getRate(loan);
              const interest = calcInterest(loan);
              const outstanding = loan.outstanding_principal ?? loan.amount;
              const typeCfg = isShort
                ? { bg: C.blueBg,   color: C.blue,   label: 'SHORT' }
                : isInst
                ? { bg: C.purpleBg, color: C.purple,  label: 'INST.' }
                : { bg: C.goldBg,   color: C.gold,    label: 'ANNUAL' };

              return (
                <View key={loan.id} style={s.loanCard}>
                  <View style={s.loanCardTop}>
                    <View style={s.loanCardLeft}>
                      <Text style={s.loanCardPurpose}>{loan.purpose || '—'}</Text>
                      <Text style={s.loanCardDate}>{fmtDate(loan.start_date ?? loan.created_at.split('T')[0])}</Text>
                    </View>
                    <View style={s.loanCardBadges}>
                      <View style={[s.typePill, { backgroundColor: typeCfg.bg }]}>
                        <Text style={[s.typePillTxt, { color: typeCfg.color }]}>{typeCfg.label}</Text>
                      </View>
                      <StatusBadge status={loan.status} />
                    </View>
                  </View>

                  <Text style={s.loanCardAmount}>
                    ${loan.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </Text>

                  <View style={s.loanCardStats}>
                    {isShort ? (
                      <>
                        <View style={s.loanStat}>
                          <Text style={s.loanStatLbl}>RATE</Text>
                          <Text style={s.loanStatVal}>{(rate * 100).toFixed(1)}%/mo</Text>
                        </View>
                        <View style={s.loanStat}>
                          <Text style={s.loanStatLbl}>DUE DATE</Text>
                          <Text style={[s.loanStatVal, loan.status === 'overdue' && { color: C.red }]}>
                            {fmtDate(loan.due_date)}
                          </Text>
                        </View>
                        <View style={s.loanStat}>
                          <Text style={s.loanStatLbl}>INT. EARNED</Text>
                          <Text style={[s.loanStatVal, { color: C.gold }]}>${interest.toFixed(2)}</Text>
                        </View>
                      </>
                    ) : isInst ? (
                      <>
                        <View style={s.loanStat}>
                          <Text style={s.loanStatLbl}>INSTALLMENT</Text>
                          <Text style={[s.loanStatVal, { color: C.gold }]}>${(loan.installment_amount ?? 0).toFixed(2)}</Text>
                        </View>
                        <View style={s.loanStat}>
                          <Text style={s.loanStatLbl}>PROGRESS</Text>
                          <Text style={s.loanStatVal}>{loan.installments_paid ?? 0}/{loan.installment_count ?? 0}</Text>
                        </View>
                        <View style={s.loanStat}>
                          <Text style={s.loanStatLbl}>INT. EARNED</Text>
                          <Text style={[s.loanStatVal, { color: C.gold }]}>${interest.toFixed(2)}</Text>
                        </View>
                      </>
                    ) : (
                      <>
                        <View style={s.loanStat}>
                          <Text style={s.loanStatLbl}>RATE</Text>
                          <Text style={s.loanStatVal}>{(rate * 100).toFixed(1)}%/mo</Text>
                        </View>
                        <View style={s.loanStat}>
                          <Text style={s.loanStatLbl}>OUTSTANDING</Text>
                          <Text style={[s.loanStatVal, { color: outstanding > 0 ? C.amber : C.green }]}>
                            ${outstanding.toLocaleString()}
                          </Text>
                        </View>
                        <View style={s.loanStat}>
                          <Text style={s.loanStatLbl}>MONTHLY INT.</Text>
                          <Text style={[s.loanStatVal, { color: C.gold }]}>${(outstanding * rate).toFixed(2)}</Text>
                        </View>
                      </>
                    )}
                  </View>

                  {loan.return_date && (
                    <View style={s.returnRow}>
                      <Feather name="check-circle" size={11} color={C.green} />
                      <Text style={s.returnTxt}>Returned {fmtDate(loan.return_date)}</Text>
                    </View>
                  )}
                </View>
              );
            })
          )}
        </ScrollView>
      </View>
    );
  }

  // ════════════════════════════════════════════════════════════════════════
  // LIST VIEW
  // ════════════════════════════════════════════════════════════════════════
  const totalLent     = clientsWithStats.reduce((s, c) => s + c.totalPrincipal, 0);
  const totalInterest = clientsWithStats.reduce((s, c) => s + c.totalInterest, 0);

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" />

      {/* Header */}
      <View style={s.pageHeader}>
        <View>
          <Text style={s.pageTitle}>Clients</Text>
          <Text style={s.pageSub}>{clients.length} borrower{clients.length !== 1 ? 's' : ''}</Text>
        </View>
        <TouchableOpacity style={s.addBtn} onPress={openCreate} activeOpacity={0.8}>
          <Feather name="plus" size={18} color={C.bg} />
        </TouchableOpacity>
      </View>

      {/* Search */}
      <View style={s.searchWrap}>
        <Feather name="search" size={14} color={C.textMuted} />
        <TextInput
          style={s.searchInput} value={query} onChangeText={setQuery}
          placeholder="Search clients..." placeholderTextColor={C.textMuted} selectionColor={C.gold}
        />
        {query.length > 0 && (
          <TouchableOpacity onPress={() => setQuery('')}>
            <Feather name="x" size={14} color={C.textMuted} />
          </TouchableOpacity>
        )}
      </View>

      {/* Summary banner */}
      {!loading && clients.length > 0 && (
        <View style={s.summaryBanner}>
          <View style={s.summaryItem}>
            <Text style={s.summaryVal}>${totalLent.toLocaleString()}</Text>
            <Text style={s.summaryLbl}>TOTAL LENT</Text>
          </View>
          <View style={s.summaryDiv} />
          <View style={s.summaryItem}>
            <Text style={[s.summaryVal, { color: C.green }]}>${totalInterest.toFixed(2)}</Text>
            <Text style={s.summaryLbl}>INT. EARNED</Text>
          </View>
          <View style={s.summaryDiv} />
          <View style={s.summaryItem}>
            <Text style={s.summaryVal}>{clients.length}</Text>
            <Text style={s.summaryLbl}>CLIENTS</Text>
          </View>
        </View>
      )}

      {/* List */}
      <ScrollView
        contentContainerStyle={s.list}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.gold} colors={[C.gold]} />}
      >
        {loading ? (
          <ActivityIndicator color={C.gold} style={{ marginTop: 60 }} />
        ) : filtered.length === 0 ? (
          <View style={s.empty}>
            <Feather name="users" size={28} color={C.textMuted} />
            <Text style={s.emptyTitle}>{query ? 'No results' : 'No clients yet'}</Text>
            <Text style={s.emptySub}>
              {query ? `No clients matching "${query}"` : 'Tap + to add your first client'}
            </Text>
          </View>
        ) : (
          filtered.map((client, idx) => {
            const ac = avatarColor(client.name);
            return (
              <TouchableOpacity
                key={client.id}
                style={s.clientCard}
                onPress={() => { setSelected(client); setMode('detail'); }}
                activeOpacity={0.75}
              >
                <Text style={s.rank}>#{idx + 1}</Text>

                <View style={[s.avatar, { backgroundColor: ac.bg, borderColor: ac.color + '50' }]}>
                  <Text style={[s.avatarTxt, { color: ac.color }]}>{initials(client.name)}</Text>
                </View>

                <View style={s.clientInfo}>
                  <View style={s.clientNameRow}>
                    <Text style={s.clientName}>{client.name}</Text>
                    <Text style={s.clientTotal}>${client.totalPrincipal.toLocaleString()}</Text>
                  </View>

                  <View style={s.clientSubRow}>
                    <Text style={s.clientLoanCount}>
                      {client.loans.length} loan{client.loans.length !== 1 ? 's' : ''}
                    </Text>
                    {client.phone ? (
                      <View style={s.clientMeta}>
                        <Feather name="phone" size={9} color={C.textMuted} />
                        <Text style={s.clientMetaTxt}>{client.phone}</Text>
                      </View>
                    ) : null}
                    <View style={s.clientDots}>
                      {client.activeCount > 0 && <View style={[s.dot, { backgroundColor: C.green }]} />}
                      {client.overdueCount > 0 && <View style={[s.dot, { backgroundColor: C.red }]} />}
                      {client.completedCount > 0 && <View style={[s.dot, { backgroundColor: C.blue }]} />}
                    </View>
                  </View>

                  {client.loans.length > 0 && filtered.length > 0 && (
                    <View style={s.barTrack}>
                      <View style={[s.barFill, { width: `${(client.totalPrincipal / filtered[0].totalPrincipal) * 100}%` }]} />
                    </View>
                  )}
                </View>

                <Feather name="chevron-right" size={14} color={C.textMuted} />
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  scroll: { paddingHorizontal: 20, paddingBottom: 48 },
  // Page header
  pageHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 20, paddingTop: Platform.OS === 'ios' ? 60 : 44,
    paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: C.border,
  },
  pageTitle: { fontSize: 26, fontWeight: '300', color: C.textPrimary, letterSpacing: 0.3, marginBottom: 2 },
  pageSub:   { fontSize: 12, color: C.textSecondary },
  addBtn: {
    width: 40, height: 40, borderRadius: 2,
    backgroundColor: C.gold, justifyContent: 'center', alignItems: 'center',
  },
  // Sub header
  subHeader: {
    paddingTop: Platform.OS === 'ios' ? 60 : 44,
    paddingBottom: 20, borderBottomWidth: 1, borderBottomColor: C.border, marginBottom: 24,
  },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 },
  backTxt: { fontSize: 13, color: C.textSecondary },
  subHeaderTitle: { fontSize: 24, fontWeight: '300', color: C.textPrimary, letterSpacing: 0.3 },
  detailHeaderActions: { flexDirection: 'row', gap: 8, position: 'absolute', right: 0, bottom: 20 },
  detailActionBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 12, paddingVertical: 7,
    borderWidth: 1, borderColor: C.border, borderRadius: 2, backgroundColor: C.surface,
  },
  detailActionTxt: { fontSize: 11, fontWeight: '600', color: C.gold },
  // Search
  searchWrap: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    marginHorizontal: 20, marginTop: 12, marginBottom: 4,
    backgroundColor: C.surface, borderWidth: 1, borderColor: C.border,
    borderRadius: 2, paddingHorizontal: 12, paddingVertical: 10,
  },
  searchInput: { flex: 1, fontSize: 14, color: C.textPrimary, padding: 0 },
  // Summary banner
  summaryBanner: {
    flexDirection: 'row', marginHorizontal: 20, marginTop: 10, marginBottom: 2,
    backgroundColor: C.surface, borderWidth: 1, borderColor: C.border,
    borderRadius: 2, paddingVertical: 12,
  },
  summaryItem: { flex: 1, alignItems: 'center' },
  summaryVal:  { fontSize: 15, fontWeight: '600', color: C.textPrimary, letterSpacing: 0.3, marginBottom: 2 },
  summaryLbl:  { fontSize: 7, letterSpacing: 2, color: C.textMuted, fontWeight: '700' },
  summaryDiv:  { width: 1, backgroundColor: C.border, marginVertical: 4 },
  // List
  list: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 32 },
  // Client card
  clientCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: C.surface, borderWidth: 1, borderColor: C.border,
    borderRadius: 2, padding: 14, marginBottom: 8,
  },
  rank: { fontSize: 10, fontWeight: '700', color: C.textMuted, width: 18, textAlign: 'center' },
  avatar: { width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, justifyContent: 'center', alignItems: 'center' },
  avatarTxt: { fontSize: 14, fontWeight: '700', letterSpacing: 0.5 },
  clientInfo: { flex: 1 },
  clientNameRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  clientName:  { fontSize: 15, fontWeight: '500', color: C.textPrimary, letterSpacing: 0.2, flex: 1, marginRight: 8 },
  clientTotal: { fontSize: 14, fontWeight: '600', color: C.gold, letterSpacing: 0.3 },
  clientSubRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  clientLoanCount: { fontSize: 10, color: C.textMuted },
  clientMeta: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  clientMetaTxt: { fontSize: 10, color: C.textMuted },
  clientDots: { flexDirection: 'row', gap: 3, marginLeft: 'auto' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  barTrack: { height: 3, backgroundColor: C.surfaceHi, borderRadius: 2, overflow: 'hidden' },
  barFill:  { height: 3, backgroundColor: C.goldDim, borderRadius: 2 },
  // Empty
  empty: {
    alignItems: 'center', paddingVertical: 60,
    borderWidth: 1, borderColor: C.border, borderStyle: 'dashed', borderRadius: 2, marginTop: 10,
  },
  emptyTitle: { fontSize: 15, color: C.textSecondary, marginTop: 12, fontWeight: '400' },
  emptySub: { fontSize: 12, color: C.textMuted, marginTop: 6, textAlign: 'center', paddingHorizontal: 32 },
  // Form card
  card: {
    backgroundColor: C.surface, borderWidth: 1, borderColor: C.border,
    borderRadius: 2, padding: 20, marginBottom: 14,
  },
  cardSectionLbl: { fontSize: 9, letterSpacing: 2.5, color: C.goldDim, fontWeight: '700', marginBottom: 18 },
  err: { fontSize: 11, color: C.red, marginTop: -12, marginBottom: 14, letterSpacing: 0.2 },
  btn: {
    backgroundColor: C.gold, paddingVertical: 16, borderRadius: 2,
    alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 10, marginBottom: 12,
  },
  btnOff: { opacity: 0.6 },
  btnTxt: { color: C.bg, fontSize: 12, fontWeight: '800', letterSpacing: 3 },
  // Detail — hero
  heroCard: {
    backgroundColor: C.surface, borderWidth: 1, borderColor: C.border,
    borderRadius: 2, padding: 22, alignItems: 'center', marginBottom: 14,
  },
  heroAvatar: { width: 64, height: 64, borderRadius: 32, borderWidth: 2, justifyContent: 'center', alignItems: 'center', marginBottom: 12 },
  heroAvatarTxt: { fontSize: 22, fontWeight: '700', letterSpacing: 1 },
  heroName: { fontSize: 20, fontWeight: '400', color: C.textPrimary, letterSpacing: 0.3, marginBottom: 4 },
  heroSub:  { fontSize: 11, color: C.textMuted, letterSpacing: 0.3, marginBottom: 18 },
  heroStats: { flexDirection: 'row', width: '100%', marginBottom: 14 },
  heroStat:  { flex: 1, alignItems: 'center' },
  heroStatDiv: { width: 1, backgroundColor: C.border, marginVertical: 4 },
  heroStatVal: { fontSize: 16, fontWeight: '500', color: C.textPrimary, letterSpacing: 0.3, marginBottom: 3 },
  heroStatLbl: { fontSize: 7, letterSpacing: 1.8, color: C.textMuted, fontWeight: '700' },
  statusPills: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'center' },
  statusPill:  { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 2 },
  statusDot:   { width: 6, height: 6, borderRadius: 3 },
  statusPillTxt: { fontSize: 11, fontWeight: '600' },
  // Detail — contact info
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  infoTxt: { fontSize: 13, color: C.textSecondary, flex: 1 },
  // Section heading
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  sectionTitle: { fontSize: 9, letterSpacing: 2.5, color: C.textMuted, fontWeight: '700' },
  sectionCountBadge: {
    minWidth: 20, height: 20, borderRadius: 10, backgroundColor: C.surface,
    borderWidth: 1, borderColor: C.border, paddingHorizontal: 6,
    justifyContent: 'center', alignItems: 'center',
  },
  sectionCountTxt: { fontSize: 9, fontWeight: '700', color: C.textMuted },
  // Loan cards (in detail)
  loanCard: {
    backgroundColor: C.surface, borderWidth: 1, borderColor: C.border,
    borderRadius: 2, padding: 16, marginBottom: 10,
  },
  loanCardTop:    { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 },
  loanCardLeft:   { flex: 1, marginRight: 10 },
  loanCardPurpose: { fontSize: 13, fontWeight: '500', color: C.textPrimary },
  loanCardDate:   { fontSize: 10, color: C.textMuted, marginTop: 2 },
  loanCardBadges: { gap: 4, alignItems: 'flex-end' },
  loanCardAmount: { fontSize: 24, fontWeight: '300', color: C.textPrimary, letterSpacing: 0.5, marginBottom: 12 },
  loanCardStats:  { flexDirection: 'row', justifyContent: 'space-between' },
  loanStat:    { alignItems: 'center', flex: 1 },
  loanStatLbl: { fontSize: 7, letterSpacing: 1.5, color: C.textMuted, fontWeight: '600', marginBottom: 3 },
  loanStatVal: { fontSize: 12, fontWeight: '500', color: C.textPrimary },
  returnRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: C.border },
  returnTxt: { fontSize: 11, color: C.green },
  typePill:    { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 2 },
  typePillTxt: { fontSize: 7, fontWeight: '700', letterSpacing: 1.2 },
});
