import { CasterConsoleClient } from './CasterConsoleClient';

interface ConsolePageProps {
  params: Promise<{ channelSlug: string }>;
}

export const dynamic = 'force-dynamic';

export default async function GuestCasterConsolePage({ params }: ConsolePageProps) {
  const { channelSlug } = await params;
  return <CasterConsoleClient channelSlug={channelSlug} />;
}
