/** O Painel foi juntado à tela Hoje (2026-12-07). A rota fica só para quem ainda aponta para ela (apps e links antigos). */
import { Redirect, type Href } from 'expo-router';

export default function HealthDashboard() {
  return <Redirect href={'/health' as Href} />;
}
