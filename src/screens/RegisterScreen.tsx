import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Animated,
  StatusBar,
  ScrollView,
} from 'react-native';
import { supabase } from '../lib/supabaseClient';

// ─── Design tokens ────────────────────────────────────────────────────────────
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
  success: '#4CAF80',
  error: '#E05252',
};

// ─── Logo mark ────────────────────────────────────────────────────────────────
function LogoMark() {
  return (
    <View style={logo.wrap}>
      <View style={logo.diamond}>
        <View style={logo.inner} />
      </View>
    </View>
  );
}

const logo = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center' },
  diamond: {
    width: 44,
    height: 44,
    borderWidth: 1.5,
    borderColor: C.gold,
    transform: [{ rotate: '45deg' }],
    justifyContent: 'center',
    alignItems: 'center',
  },
  inner: {
    width: 16,
    height: 16,
    backgroundColor: C.gold,
  },
});

// ─── Input field ──────────────────────────────────────────────────────────────
interface FieldProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  secure?: boolean;
  keyboardType?: 'default' | 'email-address';
  error?: string;
}

function Field({ label, value, onChange, placeholder, secure, keyboardType, error }: FieldProps) {
  const [focused, setFocused] = useState(false);
  const line = useRef(new Animated.Value(0)).current;

  const onFocus = () => {
    setFocused(true);
    Animated.timing(line, { toValue: 1, duration: 220, useNativeDriver: false }).start();
  };
  const onBlur = () => {
    setFocused(false);
    Animated.timing(line, { toValue: 0, duration: 200, useNativeDriver: false }).start();
  };

  const borderColor = line.interpolate({
    inputRange: [0, 1],
    outputRange: [C.border, C.borderActive],
  });

  return (
    <View style={field.wrap}>
      <Text style={[field.label, (focused || value) && field.labelActive]}>{label}</Text>
      <Animated.View style={[field.underline, { borderBottomColor: borderColor }]}>
        <TextInput
          style={field.input}
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={C.textMuted}
          secureTextEntry={secure}
          autoCapitalize="none"
          keyboardType={keyboardType}
          onFocus={onFocus}
          onBlur={onBlur}
          selectionColor={C.gold}
        />
      </Animated.View>
      {error ? <Text style={field.error}>{error}</Text> : null}
    </View>
  );
}

const field = StyleSheet.create({
  wrap: { marginBottom: 26 },
  label: {
    fontSize: 10,
    letterSpacing: 2.5,
    color: C.textMuted,
    fontWeight: '600',
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  labelActive: { color: C.goldDim },
  underline: {
    borderBottomWidth: 1,
    paddingBottom: 10,
  },
  input: {
    fontSize: 16,
    color: C.textPrimary,
    letterSpacing: 0.4,
    padding: 0,
  },
  error: {
    marginTop: 6,
    fontSize: 11,
    color: C.error,
    letterSpacing: 0.3,
  },
});

// ─── Password strength indicator ─────────────────────────────────────────────
function PasswordStrength({ password }: { password: string }) {
  if (!password) return null;

  const checks = [
    password.length >= 8,
    /[A-Z]/.test(password),
    /[0-9]/.test(password),
    /[^A-Za-z0-9]/.test(password),
  ];
  const score = checks.filter(Boolean).length;
  const labels = ['', 'Weak', 'Fair', 'Good', 'Strong'];
  const colors = ['', C.error, '#E0A052', '#8AB4F8', C.success];

  return (
    <View style={strength.wrap}>
      <View style={strength.bars}>
        {[1, 2, 3, 4].map((i) => (
          <View
            key={i}
            style={[
              strength.bar,
              { backgroundColor: i <= score ? colors[score] : C.border },
            ]}
          />
        ))}
      </View>
      <Text style={[strength.label, { color: colors[score] }]}>{labels[score]}</Text>
    </View>
  );
}

const strength = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: -18,
    marginBottom: 22,
  },
  bars: { flexDirection: 'row', flex: 1, gap: 4 },
  bar: {
    flex: 1,
    height: 2,
    borderRadius: 1,
  },
  label: {
    fontSize: 10,
    letterSpacing: 1.5,
    fontWeight: '600',
    marginLeft: 10,
    width: 44,
    textAlign: 'right',
  },
});

// ─── RegisterScreen ───────────────────────────────────────────────────────────
export default function RegisterScreen({ onToggleLogin }: { onToggleLogin: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string; confirm?: string }>({});

  // Entrance animations
  const fadeIn = useRef(new Animated.Value(0)).current;
  const slideUp = useRef(new Animated.Value(24)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeIn, { toValue: 1, duration: 600, useNativeDriver: true }),
      Animated.timing(slideUp, { toValue: 0, duration: 600, useNativeDriver: true }),
    ]).start();
  }, []);

  function validate() {
    const errs: typeof errors = {};
    if (!email.trim()) errs.email = 'Email is required';
    else if (!/\S+@\S+\.\S+/.test(email)) errs.email = 'Enter a valid email';
    if (!password) errs.password = 'Password is required';
    else if (password.length < 6) errs.password = 'Password must be at least 6 characters';
    if (!confirm) errs.confirm = 'Please confirm your password';
    else if (confirm !== password) errs.confirm = 'Passwords do not match';
    setErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function handleRegister() {
    if (!validate()) return;
    setLoading(true);

    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
    });

    if (error) {
      Alert.alert('Registration failed', error.message);
      setLoading(false);
      return;
    }

    // If email confirmation is required (no session returned), show success state
    // If auto-confirm is on, App.tsx onAuthStateChange fires and navigates automatically
    if (!data.session) {
      setDone(true);
    }
    // session case: App.tsx listener handles navigation
    setLoading(false);
  }

  // ── Email verification sent state ─────────────────────────────────────────
  if (done) {
    return (
      <View style={styles.root}>
        <StatusBar barStyle="light-content" backgroundColor={C.bg} />
        <Animated.View style={[styles.doneWrap, { opacity: fadeIn }]}>
          <View style={styles.doneIcon}>
            <Text style={styles.doneCheck}>✓</Text>
          </View>
          <Text style={styles.doneTitle}>Check your inbox</Text>
          <Text style={styles.doneBody}>
            We sent a verification link to{'\n'}
            <Text style={styles.doneEmail}>{email}</Text>
          </Text>
          <TouchableOpacity style={styles.doneBtn} onPress={onToggleLogin} activeOpacity={0.82}>
            <Text style={styles.doneBtnText}>BACK TO SIGN IN</Text>
          </TouchableOpacity>
        </Animated.View>
      </View>
    );
  }

  // ── Registration form ─────────────────────────────────────────────────────
  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Brand */}
        <Animated.View style={[styles.brand, { opacity: fadeIn, transform: [{ translateY: slideUp }] }]}>
          <LogoMark />
          <Text style={styles.brandName}>KOMJEY</Text>
          <Text style={styles.brandSub}>Loan Management</Text>
        </Animated.View>

        {/* Form card */}
        <Animated.View style={[styles.card, { opacity: fadeIn, transform: [{ translateY: slideUp }] }]}>
          <Text style={styles.heading}>Create account</Text>
          <Text style={styles.subheading}>Start managing your loans today</Text>

          <View style={styles.fields}>
            <Field
              label="Email"
              value={email}
              onChange={setEmail}
              placeholder="you@example.com"
              keyboardType="email-address"
              error={errors.email}
            />
            <Field
              label="Password"
              value={password}
              onChange={setPassword}
              placeholder="Min. 6 characters"
              secure
              error={errors.password}
            />
            <PasswordStrength password={password} />
            <Field
              label="Confirm Password"
              value={confirm}
              onChange={setConfirm}
              placeholder="Repeat your password"
              secure
              error={errors.confirm}
            />
          </View>

          <TouchableOpacity
            style={[styles.btn, loading && styles.btnLoading]}
            onPress={handleRegister}
            disabled={loading}
            activeOpacity={0.82}
          >
            {loading ? (
              <ActivityIndicator color={C.bg} size="small" />
            ) : (
              <Text style={styles.btnText}>CREATE ACCOUNT</Text>
            )}
          </TouchableOpacity>

          <View style={styles.divider}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>or</Text>
            <View style={styles.dividerLine} />
          </View>

          <View style={styles.footer}>
            <Text style={styles.footerText}>Already have an account? </Text>
            <TouchableOpacity onPress={onToggleLogin} activeOpacity={0.7}>
              <Text style={styles.footerLink}>Sign in</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>

        <Text style={styles.legalNote}>
          By creating an account, you agree to our Terms of Service and Privacy Policy.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.bg,
  },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 28,
    paddingVertical: 60,
  },
  brand: {
    alignItems: 'center',
    marginBottom: 44,
  },
  brandName: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: 8,
    color: C.textPrimary,
    marginTop: 20,
    marginBottom: 4,
  },
  brandSub: {
    fontSize: 11,
    letterSpacing: 2.5,
    color: C.textSecondary,
    textTransform: 'uppercase',
  },
  card: {
    backgroundColor: C.surface,
    borderRadius: 2,
    borderWidth: 1,
    borderColor: C.border,
    padding: 32,
  },
  heading: {
    fontSize: 26,
    fontWeight: '300',
    color: C.textPrimary,
    letterSpacing: 0.3,
    marginBottom: 6,
  },
  subheading: {
    fontSize: 13,
    color: C.textSecondary,
    letterSpacing: 0.3,
    marginBottom: 36,
  },
  fields: {
    marginBottom: 4,
  },
  btn: {
    backgroundColor: C.gold,
    paddingVertical: 16,
    borderRadius: 2,
    alignItems: 'center',
    marginTop: 12,
  },
  btnLoading: {
    opacity: 0.65,
  },
  btnText: {
    color: C.bg,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 3,
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 28,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: C.border,
  },
  dividerText: {
    color: C.textMuted,
    fontSize: 12,
    marginHorizontal: 12,
    letterSpacing: 1,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  footerText: {
    color: C.textSecondary,
    fontSize: 14,
  },
  footerLink: {
    color: C.gold,
    fontSize: 14,
    fontWeight: '600',
  },
  legalNote: {
    textAlign: 'center',
    fontSize: 11,
    color: C.textMuted,
    marginTop: 32,
    lineHeight: 16,
    letterSpacing: 0.2,
  },
  // Done / email verification state
  doneWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 40,
  },
  doneIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 1.5,
    borderColor: C.success,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 28,
  },
  doneCheck: {
    fontSize: 28,
    color: C.success,
    fontWeight: '300',
  },
  doneTitle: {
    fontSize: 24,
    fontWeight: '300',
    color: C.textPrimary,
    marginBottom: 14,
    letterSpacing: 0.3,
  },
  doneBody: {
    fontSize: 14,
    color: C.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 40,
  },
  doneEmail: {
    color: C.gold,
    fontWeight: '600',
  },
  doneBtn: {
    borderWidth: 1,
    borderColor: C.border,
    paddingVertical: 14,
    paddingHorizontal: 32,
    borderRadius: 2,
  },
  doneBtnText: {
    color: C.textSecondary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 2.5,
  },
});
