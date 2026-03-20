import React, { useState, useEffect } from 'react';
import { View, StyleSheet, ActivityIndicator } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Session } from '@supabase/supabase-js';
import { supabase } from './src/lib/supabaseClient';

// Auth screens
import LoginScreen from './src/screens/LoginScreen';
import RegisterScreen from './src/screens/RegisterScreen';

// Main app (authenticated)
import TabNavigator from './src/navigation/TabNavigator';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [isRegistering, setIsRegistering] = useState(false);

  useEffect(() => {
    // Restore existing session from AsyncStorage (JWT persisted by supabase client)
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setLoading(false);
    });

    // Listen for auth state changes (login, logout, token refresh)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  // ── Loading splash ────────────────────────────────────────────────────────
  if (loading) {
    return (
      <View style={styles.splash}>
        <ActivityIndicator size="large" color="#C8A96E" />
      </View>
    );
  }

  // ── Unauthenticated ───────────────────────────────────────────────────────
  if (!session) {
    return (
      <View style={styles.root}>
        {isRegistering ? (
          <RegisterScreen onToggleLogin={() => setIsRegistering(false)} />
        ) : (
          <LoginScreen onToggleRegister={() => setIsRegistering(true)} />
        )}
        <StatusBar style="light" />
      </View>
    );
  }

  // ── Authenticated — render main app with tab navigation ──────────────────
  return (
    <View style={styles.root}>
      <TabNavigator />
      <StatusBar style="light" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#18191F',
  },
  splash: {
    flex: 1,
    backgroundColor: '#18191F',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
