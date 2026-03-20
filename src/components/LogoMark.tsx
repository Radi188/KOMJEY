import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

interface Props {
  size?: number;
}

export default function LogoMark({ size = 48 }: Props) {
  const r = size / 48; // scale ratio

  return (
    <View style={[styles.mark, { width: size, height: size, borderRadius: size * 0.14 }]}>
      {/* Top gold rule */}
      <View style={[styles.rule, { width: size * 0.52, top: size * 0.15 }]} />
      {/* K */}
      <Text style={[styles.letter, { fontSize: size * 0.56, lineHeight: size * 0.66 }]}>K</Text>
      {/* Bottom gold rule */}
      <View style={[styles.rule, { width: size * 0.38, bottom: size * 0.15, opacity: 0.45 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  mark: {
    backgroundColor: '#18191F',
    borderWidth: 1.5,
    borderColor: '#C8A96E',
    justifyContent: 'center',
    alignItems: 'center',
  },
  letter: {
    color: '#C8A96E',
    fontWeight: '800',
    letterSpacing: -1,
    includeFontPadding: false,
  },
  rule: {
    position: 'absolute',
    height: 1.5,
    backgroundColor: '#C8A96E',
    opacity: 0.6,
  },
});
