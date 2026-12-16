import SignUpClient from '@/components/SignUpClient';
import { logAuthEnvStartupCheck } from '@/lib/env';

export const dynamic = 'force-dynamic';

export default function SignUpPage() {
  const envStatus = logAuthEnvStartupCheck();
  return <SignUpClient googleConfigured={envStatus.googleConfigured} />;
}
