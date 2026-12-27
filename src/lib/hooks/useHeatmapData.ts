import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { getDataAdapter } from "@/lib/data";
import { useAuth } from "@/components/AuthProvider";
import { mockStore } from "@/lib/mock/mock-store";
import { subDays, eachDayOfInterval, format } from "date-fns";

export type MetricType = "combined" | "focus" | "tasks";

export interface HeatmapDataPoint {
  date: string; // ISO date 'YYYY-MM-DD'
  combined: number;
  focus: number; // in hours
  tasks: number; // count
}

export interface UseHeatmapDataReturn {
  data: HeatmapDataPoint[];
  isLoading: boolean;
  maxValue: Record<MetricType, number>;
  totalDays: number;
  activeDays: number;
}

/**
 * Hook to fetch and process data for the Visual Activity Heatmap.
 * Returns activity data for the past 365 days.
 */
export function useHeatmapData(): UseHeatmapDataReturn {
  const { isGuestMode } = useAuth();

  const { data: rawData, isLoading } = useQuery({
    queryKey: ["heatmap-data", isGuestMode],
    staleTime: 300000,
    queryFn: async () => {
      const yearAgoIso = subDays(new Date(), 365).toISOString();

      if (isGuestMode) {
        return {
          focusLogs: mockStore
            .getFocusLogs()
            .filter((log) => log.start_time >= yearAgoIso),
          tasks: mockStore
            .getTasks()
            .filter(
              (task) =>
                task.is_completed &&
                task.completed_at &&
                task.completed_at >= yearAgoIso,
            ),
        };
      }

      const adapter = getDataAdapter();
      const [focusLogs, tasks] = await Promise.all([
        adapter.focus.listFocusLogs({
          startIso: yearAgoIso,
          ascending: true,
        }),
        adapter.focus.listCompletedTaskTimestamps({
          startIso: yearAgoIso,
        }),
      ]);

      return { focusLogs, tasks };
    },
  });

  const processedData = useMemo(() => {
    if (!rawData) return [];

    const endDate = new Date();
    const startDate = subDays(endDate, 364);
    const days = eachDayOfInterval({ start: startDate, end: endDate });

    const dailyStats: Record<string, { focusSeconds: number; tasks: number }> =
      {};

    rawData.focusLogs.forEach((log) => {
      const d = new Date(log.start_time);
      if (Number.isNaN(d.getTime())) return;
      const dateStr = format(d, "yyyy-MM-dd");
      if (!dailyStats[dateStr]) {
        dailyStats[dateStr] = { focusSeconds: 0, tasks: 0 };
      }
      dailyStats[dateStr].focusSeconds += log.duration_seconds || 0;
    });

    rawData.tasks.forEach((task) => {
      if (!task.completed_at) return;
      const d = new Date(task.completed_at);
      if (Number.isNaN(d.getTime())) return;
      const dateStr = format(d, "yyyy-MM-dd");
      if (!dailyStats[dateStr]) {
        dailyStats[dateStr] = { focusSeconds: 0, tasks: 0 };
      }
      dailyStats[dateStr].tasks += 1;
    });

    return days.map((day) => {
      const dateStr = format(day, "yyyy-MM-dd");
      const stats = dailyStats[dateStr] || { focusSeconds: 0, tasks: 0 };

      const focusHours = parseFloat((stats.focusSeconds / 3600).toFixed(2));
      const dayTasks = stats.tasks;
      const combined = parseFloat((focusHours + dayTasks * 0.5).toFixed(2));

      return {
        date: dateStr,
        combined,
        focus: focusHours,
        tasks: dayTasks,
      };
    });
  }, [rawData]);

  const { maxValue, activeDays } = useMemo(() => {
    const initialMax: Record<MetricType, number> = {
      combined: 1,
      focus: 1,
      tasks: 1,
    };

    if (processedData.length === 0) {
      return { maxValue: initialMax, activeDays: 0 };
    }

    let activeCount = 0;
    const max = { ...initialMax };

    processedData.forEach((d) => {
      if (d.combined > 0) activeCount++;
      if (d.combined > max.combined) max.combined = d.combined;
      if (d.focus > max.focus) max.focus = d.focus;
      if (d.tasks > max.tasks) max.tasks = d.tasks;
    });

    return { maxValue: max, activeDays: activeCount };
  }, [processedData]);

  return {
    data: processedData,
    isLoading,
    maxValue,
    totalDays: 365,
    activeDays,
  };
}
