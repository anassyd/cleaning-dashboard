import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api/errors';

/** Retries only what can succeed on retry: network failures and 5xx/429, at most twice. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= 2) return false;
  if (error instanceof ApiError) return error.statusCode >= 500 || error.statusCode === 429;
  return error instanceof TypeError;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: shouldRetry, staleTime: 30_000, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });
}
