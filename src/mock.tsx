import { View } from 'react-native';
import { colors, radius, Text } from './host';

/** Faixa grande das telas de detalhe quando os números são de exemplo. */
export function MockBand() {
  return (
    <View testID="health-mock" style={{ alignItems: 'center', paddingVertical: 10, borderRadius: radius.md, backgroundColor: colors.warn }}>
      <Text style={{ fontSize: 24, fontWeight: '800', letterSpacing: 4, color: '#000' }}>MOCK</Text>
      <Text style={{ fontSize: 12, fontWeight: '600', color: '#000' }}>Sample data, not yours</Text>
    </View>
  );
}
