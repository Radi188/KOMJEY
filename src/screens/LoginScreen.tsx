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
  wrap: { marginBottom: 30 },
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

// ─── LoginScreen ──────────────────────────────────────────────────────────────
export default function LoginScreen({ onToggleRegister }: { onToggleRegister: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});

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
    setErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function handleSignIn() {
    if (!validate()) return;
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      // Surface meaningful messages
      if (error.message.includes('Invalid login')) {
        Alert.alert('Sign in failed', 'Incorrect email or password.');
      } else {
        Alert.alert('Sign in failed', error.message);
      }
    }
    // On success, App.tsx onAuthStateChange fires → session set → authenticated view rendered
    setLoading(false);
  }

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
          <Text style={styles.heading}>Welcome back</Text>
          <Text style={styles.subheading}>Sign in to your account</Text>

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
              placeholder="••••••••"
              secure
              error={errors.password}
            />
          </View>

          <TouchableOpacity
            style={[styles.btn, loading && styles.btnLoading]}
            onPress={handleSignIn}
            disabled={loading}
            activeOpacity={0.82}
          >
            {loading ? (
              <ActivityIndicator color={C.bg} size="small" />
            ) : (
              <Text style={styles.btnText}>SIGN IN</Text>
            )}
          </TouchableOpacity>

          <View style={styles.divider}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>or</Text>
            <View style={styles.dividerLine} />
          </View>

          <View style={styles.footer}>
            <Text style={styles.footerText}>Don't have an account? </Text>
            <TouchableOpacity onPress={onToggleRegister} activeOpacity={0.7}>
              <Text style={styles.footerLink}>Create one</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>

        {/* Bottom note */}
        <Text style={styles.legalNote}>
          By signing in, you agree to our Terms of Service and Privacy Policy.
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
});
