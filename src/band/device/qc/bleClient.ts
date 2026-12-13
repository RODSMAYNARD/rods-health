/**
 * Ponte com o módulo nativo `react-native-ble-plx` + permissões do Android.
 * Carregado com try/require: no Expo Go, na web ou em build sem o módulo, `createBleManager()` devolve null.
 */
import { PermissionsAndroid, Platform } from 'react-native';
import type { BleManagerLike } from './driver';

let manager: BleManagerLike | null | undefined;

export function createBleManager(): BleManagerLike | null {
  if (manager !== undefined) return manager;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-ble-plx');
    manager = new mod.BleManager() as BleManagerLike;
  } catch {
    manager = null;
  }
  return manager;
}

export const bleAvailable = () => createBleManager() !== null;

/** Pede BLUETOOTH_SCAN e BLUETOOTH_CONNECT (Android 12+). iOS: o sistema pergunta sozinho ao usar. */
export async function ensureBlePermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  if (Number(Platform.Version) < 31) {
    const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
    return r === PermissionsAndroid.RESULTS.GRANTED;
  }
  const r = await PermissionsAndroid.requestMultiple([
    PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
    PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
  ]);
  return Object.values(r).every((v) => v === PermissionsAndroid.RESULTS.GRANTED);
}
