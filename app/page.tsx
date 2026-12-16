import LoginScreen from '@/components/LoginScreen';
import { logAuthEnvStartupCheck } from '@/lib/env';

export const dynamic = 'force-dynamic';

export default function HomePage() {
  const envStatus = logAuthEnvStartupCheck();
  return <LoginScreen googleConfigured={envStatus.googleConfigured} />;
}
