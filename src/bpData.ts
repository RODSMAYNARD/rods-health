/** Pressão arterial de todas as origens: medições do próprio app (pulseira) + o que outros apps gravaram no Health Connect. */
import { readHcBloodPressure } from './health';
import { readBloodPressure, type BpReading } from './host';

export async function readAllBp(): Promise<BpReading[]> {
  const [own, hc] = await Promise.all([readBloodPressure(), readHcBloodPressure()]);
  const seen = new Set<string>();
  const out: BpReading[] = [];
  // a mesma medição pode vir pelos dois caminhos (o app também grava no Health Connect): fica uma só
  for (const r of [...own, ...hc]) {
    const k = `${Math.round(r.at / 60000)}-${r.systolic}-${r.diastolic}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return out.sort((a, b) => a.at - b.at);
}
