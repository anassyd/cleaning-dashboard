import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { Services } from '@/lib/services';
import { ServicesProvider } from '@/lib/services';

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

/** Renders a screen with the providers it expects. `services` holds only what the test uses. */
export function Providers({ services, children }: { services: Partial<Services>; children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return (
    <SafeAreaProvider initialMetrics={METRICS}>
      <ServicesProvider services={services as Services}>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </ServicesProvider>
    </SafeAreaProvider>
  );
}
