import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Animated,
  StatusBar,
  Platform,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { supabase } from '../lib/supabaseClient';

// ─── Design tokens ─────────────────────────────────────────────────────────
const C = {
  bg: '#18191F',
  surface: '#21222A',
  border: '#2C2D3A',
  gold: '#C8A96E',
  goldDim: '#9A8052',
  textPrimary: '#F2EDE6',
  textSecondary: '#7C7C8E',
  textMuted: '#52525F',
  red: '#E05252',
  redBg: '#2A1414',
};

// ─── Menu row ───────────────────────────────────────────────────────────────
function MenuRow({
  icon,
  label,
  value,
  onPress,
  danger,
}: {
  icon: string;
  label: string;
  value?: string;
  onPress?: () => void;
  danger?: boolean;
}) {
  return (
    <TouchableOpacity
      style={[row.wrap, danger && row.dangerWrap]}
      onPress={onPress}
      activeOpacity={onPress ? 0.7 : 1}
      disabled={!onPress}
    >
      <View style={[row.iconWrap, danger && row.dangerIconWrap]}>
        <Feather name={icon as any} size={15} color={danger ? C.red : C.gold} />
      </View>
      <Text style={[row.label, danger && row.dangerLabel]}>{label}</Text>
      <View style={row.right}>
        {value ? <Text style={row.value}>{value}</Text> : null}
        {onPress && !danger ? (
          <Feather name="chevron-right" size={14} color={C.textMuted} />
        ) : null}
      </View>
    </TouchableOpacity>
  );
}

const row = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 18,
    borderBottomWidth: 1,
    borderBottomColor: '#272830',
  },
  dangerWrap: {
    borderBottomWidth: 0,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 2,
    backgroundColor: '#2A2216',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  dangerIconWrap: {
    backgroundColor: C.redBg,
  },
  label: {
    flex: 1,
    fontSize: 14,
    color: C.textPrimary,
    letterSpacing: 0.2,
  },
  dangerLabel: {
    color: C.red,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  value: {
    fontSize: 12,
    color: C.textSecondary,
    letterSpacing: 0.2,
  },
});

// ─── ProfileScreen ──────────────────────────────────────────────────────────
export default function ProfileScreen() {
  const [email, setEmail] = useState('');
  const [createdAt, setCreatedAt] = useState('');
  const [signOutLoading, setSignOutLoading] = useState(false);

  const fadeIn = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(fadeIn, { toValue: 1, duration: 500, useNativeDriver: true }).start();

    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) {
        setEmail(user.email ?? '');
        setCreatedAt(
          user.created_at
            ? new Date(user.created_at).toLocaleDateString('en-US', {
                month: 'long',
                year: 'numeric',
              })
            : ''
        );
      }
    });
  }, []);

  async function handleSignOut() {
    Alert.alert(
      'Sign out',
      'Are you sure you want to sign out?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign out',
          style: 'destructive',
          onPress: async () => {
            setSignOutLoading(true);
            await supabase.auth.signOut();
            // App.tsx onAuthStateChange fires → session cleared → auth screen shown
          },
        },
      ]
    );
  }

  const initials = email.slice(0, 2).toUpperCase() || '??';
  const username = email.split('@')[0];

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.scroll}
      showsVerticalScrollIndicator={false}
    >
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />

      {/* Page header */}
      <View style={styles.pageHeader}>
        <Text style={styles.pageTitle}>Profile</Text>
        <Text style={styles.pageSubtitle}>Account & settings</Text>
      </View>

      <Animated.View style={{ opacity: fadeIn }}>
        {/* Avatar section */}
        <View style={styles.avatarSection}>
          <View style={styles.avatarRing}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{initials}</Text>
            </View>
          </View>
          <Text style={styles.username}>{username}</Text>
          <Text style={styles.emailText}>{email}</Text>
          {createdAt ? (
            <View style={styles.memberBadge}>
              <Text style={styles.memberBadgeText}>Member since {createdAt}</Text>
            </View>
          ) : null}
        </View>

        {/* Account section */}
        <View style={styles.sectionLabel}>
          <Text style={styles.sectionLabelText}>ACCOUNT</Text>
        </View>
        <View style={styles.menuCard}>
          <MenuRow icon="mail"        label="Email address"  value={email.split('@')[0] + '@...'} />
          <MenuRow icon="shield"      label="Password"       value="••••••••" />
          <MenuRow icon="bell"        label="Notifications"  value="On" />
        </View>

        {/* Loan section */}
        <View style={styles.sectionLabel}>
          <Text style={styles.sectionLabelText}>LOAN</Text>
        </View>
        <View style={styles.menuCard}>
          <MenuRow icon="info"        label="About Komjey" />
          <MenuRow icon="percent"     label="Interest rates"  value="Fixed" />
          <MenuRow icon="file-text"   label="Terms & Conditions" />
        </View>

        {/* Rate info card */}
        <View style={styles.rateCard}>
          <View style={styles.rateCardHeader}>
            <View style={styles.rateCardDot} />
            <Text style={styles.rateCardTitle}>FIXED RATE SCHEDULE</Text>
          </View>
          {[
            { term: '6 months',  rate: '8% p.a.' },
            { term: '12 months', rate: '10% p.a.' },
            { term: '24 months', rate: '12% p.a.' },
            { term: '36 months', rate: '14% p.a.' },
          ].map((r, i, arr) => (
            <View
              key={r.term}
              style={[
                styles.rateRow,
                i === arr.length - 1 && { borderBottomWidth: 0 },
              ]}
            >
              <Text style={styles.rateRowTerm}>{r.term}</Text>
              <Text style={styles.rateRowRate}>{r.rate}</Text>
            </View>
          ))}
        </View>

        {/* Sign out */}
        <View style={styles.sectionLabel}>
          <Text style={styles.sectionLabelText}>SESSION</Text>
        </View>
        <View style={[styles.menuCard, { overflow: 'hidden' }]}>
          <MenuRow
            icon="log-out"
            label={signOutLoading ? 'Signing out…' : 'Sign out'}
            onPress={handleSignOut}
            danger
          />
        </View>

        <Text style={styles.version}>Komjey v1.0.0</Text>
      </Animated.View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  scroll: { paddingBottom: 40 },
  pageHeader: {
    paddingHorizontal: 24,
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
  // Avatar
  avatarSection: {
    alignItems: 'center',
    paddingVertical: 28,
    marginHorizontal: 20,
    marginBottom: 24,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 2,
  },
  avatarRing: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 1.5,
    borderColor: C.gold,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  avatar: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: '#2A2216',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    fontSize: 22,
    fontWeight: '700',
    color: C.gold,
    letterSpacing: 2,
  },
  username: {
    fontSize: 18,
    fontWeight: '400',
    color: C.textPrimary,
    textTransform: 'capitalize',
    letterSpacing: 0.4,
    marginBottom: 4,
  },
  emailText: {
    fontSize: 12,
    color: C.textSecondary,
    letterSpacing: 0.3,
    marginBottom: 12,
  },
  memberBadge: {
    borderWidth: 1,
    borderColor: C.border,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 20,
  },
  memberBadgeText: {
    fontSize: 10,
    color: C.textMuted,
    letterSpacing: 0.5,
  },
  // Section label
  sectionLabel: {
    paddingHorizontal: 24,
    marginBottom: 8,
  },
  sectionLabelText: {
    fontSize: 9,
    letterSpacing: 2.5,
    color: C.textMuted,
    fontWeight: '700',
  },
  // Menu card
  menuCard: {
    marginHorizontal: 20,
    marginBottom: 20,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 2,
    overflow: 'hidden',
  },
  // Rate card
  rateCard: {
    marginHorizontal: 20,
    marginBottom: 24,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 2,
    padding: 18,
  },
  rateCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  rateCardDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: C.gold,
    marginRight: 8,
  },
  rateCardTitle: {
    fontSize: 9,
    letterSpacing: 2,
    color: C.goldDim,
    fontWeight: '700',
  },
  rateRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#272830',
  },
  rateRowTerm: {
    fontSize: 13,
    color: C.textSecondary,
    letterSpacing: 0.3,
  },
  rateRowRate: {
    fontSize: 13,
    fontWeight: '600',
    color: C.gold,
    letterSpacing: 0.3,
  },
  version: {
    textAlign: 'center',
    fontSize: 10,
    color: C.textMuted,
    letterSpacing: 1.5,
    marginTop: 8,
    marginBottom: 20,
  },
});
