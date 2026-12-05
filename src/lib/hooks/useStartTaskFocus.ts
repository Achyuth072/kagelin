"use client";

import { useRouter } from "next/navigation";
import { useTimerStore } from "@/lib/store/timerStore";
import { useHaptic } from "@/lib/hooks/useHaptic";

export function useStartTaskFocus() {
  const router = useRouter();
  const { trigger } = useHaptic();

  return (taskId?: string) => {
    trigger("thud");
    const store = useTimerStore.getState();
    if (taskId) {
      store.setActiveTaskId(taskId);
    }
    store.requestFocusStart();
    router.push("/focus");
  };
}
