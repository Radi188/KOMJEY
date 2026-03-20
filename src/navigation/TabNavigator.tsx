import React, { useState, useRef } from 'react';
import {
  View,
  TouchableOpacity,
  Text,
  StyleSheet,
  Animated,
  Platform,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import DashboardScreen from '../screens/DashboardScreen';
import AnalyticsScreen from '../screens/AnalyticsScreen';
import ApplicationsScreen from '../screens/ApplicationsScreen';
import ClientsScreen from '../screens/ClientsScreen';
import ProfileScreen from '../screens/ProfileScreen';

export type Tab = 'home' | 'analytics' | 'applications' | 'clients' | 'profile';

interface TabDef {
  key: Tab;
  label: string;
  icon: string;
}

const TABS: TabDef[] = [
  { key: 'home',         label: 'Home',      icon: 'home'        },
  { key: 'analytics',    label: 'Stats',     icon: 'bar-chart-2' },
  { key: 'applications', label: 'Loans',     icon: 'list'        },
  { key: 'clients',      label: 'Clients',   icon: 'users'       },
  { key: 'profile',      label: 'Me',        icon: 'user'        },
];

export default function TabNavigator() {
  const [active, setActive] = useState<Tab>('home');

  const indicators = useRef(
    Object.fromEntries(TABS.map((t) => [t.key, new Animated.Value(t.key === 'home' ? 1 : 0)]))
  ).current;

  function switchTab(tab: Tab) {
    Animated.timing(indicators[active], {
      toValue: 0, duration: 150, useNativeDriver: true,
    }).start();
    Animated.timing(indicators[tab], {
      toValue: 1, duration: 200, useNativeDriver: true,
    }).start();
    setActive(tab);
  }

  return (
    <View style={s.root}>
      <View style={s.body}>
        {active === 'home' && (
          <DashboardScreen
            onApply={() => switchTab('applications')}
            onCalculate={() => switchTab('calculator')}
          />
        )}
        {active === 'analytics'    && <AnalyticsScreen />}
        {active === 'applications' && <ApplicationsScreen />}
        {active === 'clients'      && <ClientsScreen />}
        {active === 'profile'      && <ProfileScreen />}
      </View>

      <View style={s.bar}>
        {TABS.map((tab) => {
          const isActive = active === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              style={s.tab}
              onPress={() => switchTab(tab.key)}
              activeOpacity={0.6}
            >
              <Animated.View style={[s.indicator, { opacity: indicators[tab.key] }]} />
              <Feather
                name={tab.icon as any}
                size={19}
                color={isActive ? '#C8A96E' : '#58586A'}
              />
              <Text style={[s.label, isActive && s.labelActive]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#18191F' },
  body: { flex: 1 },
  bar: {
    flexDirection: 'row',
    backgroundColor: '#1C1D25',
    borderTopWidth: 1,
    borderTopColor: '#282938',
    paddingTop: 8,
    paddingBottom: Platform.OS === 'ios' ? 28 : 10,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    paddingTop: 8,
    position: 'relative',
  },
  indicator: {
    position: 'absolute',
    top: 0,
    width: 24,
    height: 1.5,
    backgroundColor: '#C8A96E',
    borderRadius: 1,
  },
  label: {
    fontSize: 9,
    letterSpacing: 1,
    color: '#58586A',
    marginTop: 4,
    textTransform: 'uppercase',
    fontWeight: '600',
  },
  labelActive: { color: '#C8A96E' },
});
