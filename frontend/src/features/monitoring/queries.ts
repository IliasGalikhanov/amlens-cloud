import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { monitoringApi, type MonitoringRange } from '../../shared/api/monitoring.ts';

/** Prometheus collects every 15 seconds, so asking more often shows nothing new. */
export function useMonitoring(range: MonitoringRange) {
  return useQuery({
    queryKey: ['monitoring', range],
    queryFn: ({ signal }) => monitoringApi.overview(range, signal),
    refetchInterval: 15_000,
    staleTime: 10_000,
    placeholderData: keepPreviousData,
  });
}
