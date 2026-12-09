import { DayBar } from './kit';
import { setSelDay, type HealthView } from './health';
import { addDays } from './core/time';
import { dayKey, todayKey } from './health';

/** Seletor de dia das telas da Saúde: anda um dia por vez, do 1º dia com dado até hoje; vale para a tela toda (setSelDay). */
export function DayNav({ h }: { h: HealthView }) {
  const today = todayKey(), sel = h.selDate;
  const first = h.days[0]?.date ?? today;
  const shift = (n: number) => dayKey(new Date(addDays(new Date(`${sel}T12:00:00`).getTime(), n)));
  const prev = sel > first ? shift(-1) : undefined, next = sel < today ? shift(1) : undefined;
  const sub = sel === today ? 'Today' : shift(1) === today ? 'Yesterday' : undefined;
  return <DayBar date={sel} sub={sub} onPrev={prev ? () => setSelDay(prev) : undefined} onNext={next ? () => setSelDay(next === today ? null : next) : undefined} />;
}
