"use client";

import { useEffect, useState } from "react";
import {
  getDataAdapter,
  isSelfHostedMode,
  type DeploymentCapabilities,
} from "@/lib/data";

let cachedCapabilities: DeploymentCapabilities | null = null;
let inflightPromise: Promise<DeploymentCapabilities> | null = null;

function fetchCapabilitiesOnce(): Promise<DeploymentCapabilities> {
  if (cachedCapabilities) return Promise.resolve(cachedCapabilities);
  if (!inflightPromise) {
    inflightPromise = getDataAdapter()
      .getCapabilities()
      .then((data) => {
        cachedCapabilities = data;
        return data;
      })
      .finally(() => {
        inflightPromise = null;
      });
  }
  return inflightPromise;
}

export function useCapabilities() {
  const isSelfHosted = isSelfHostedMode();
  const [capabilities, setCapabilities] =
    useState<DeploymentCapabilities | null>(() =>
      isSelfHosted ? cachedCapabilities : null,
    );
  const [isLoading, setIsLoading] = useState<boolean>(
    () => isSelfHosted && !cachedCapabilities,
  );

  useEffect(() => {
    if (!isSelfHosted) return;
    if (cachedCapabilities) {
      setCapabilities(cachedCapabilities);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    fetchCapabilitiesOnce()
      .then((data) => {
        if (!cancelled) {
          setCapabilities(data);
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isSelfHosted]);

  return {
    capabilities,
    isLoading,
    isSelfHosted,
  };
}
