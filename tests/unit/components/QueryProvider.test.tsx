import { useEffect } from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  onlineManager,
  QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { dehydrate } from "@tanstack/react-query";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import QueryProvider, {
  getStartupSession,
  setMutationNetworkMode,
} from "@/components/QueryProvider";
import { createClient } from "@/lib/supabase/client";

vi.mock("@/lib/supabase/client", () => ({
  createClient: vi.fn(),
}));

const idbStore = new Map<string, unknown>();
vi.mock("idb-keyval", () => ({
  get: vi.fn(async (key: string) => idbStore.get(key)),
  set: vi.fn(async (key: string, value: unknown) => {
    idbStore.set(key, value);
  }),
  del: vi.fn(async (key: string) => {
    idbStore.delete(key);
  }),
}));

// Matches the shape @tanstack/react-query-persist-client persists and
// restores — a hand-rolled object without a `timestamp` is treated as
// corrupt and discarded regardless of guest/session state.
function seedPersistedCache() {
  const seedClient = new QueryClient();
  seedClient.setQueryData(["tasks"], [{ id: "1", content: "Buy milk" }]);
  idbStore.set("REACT_QUERY_OFFLINE_CACHE", {
    buster: "",
    timestamp: Date.now(),
    clientState: dehydrate(seedClient),
  });
}

function mockSupabase(session: { user: { id: string } } | null) {
  return {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session } }),
    },
  };
}

function TaskContent() {
  const { data } = useQuery({
    queryKey: ["tasks"],
    queryFn: () => Promise.resolve("Buy milk"),
    initialData: "Buy milk",
  });
  return <div data-testid="task-content">{data}</div>;
}

describe("QueryProvider", () => {
  beforeEach(() => {
    idbStore.clear();
    localStorage.clear();
    onlineManager.setOnline(true);
  });

  afterEach(() => {
    onlineManager.setOnline(true);
  });

  it("purges the persisted query cache on reload when no valid session and no guest flag are found", async () => {
    localStorage.removeItem("kanso_guest_mode");
    seedPersistedCache();
    vi.mocked(createClient).mockReturnValue(
      mockSupabase(null) as unknown as ReturnType<typeof createClient>,
    );

    render(
      <QueryProvider>
        <TaskContent />
      </QueryProvider>,
    );

    await waitFor(() => {
      expect(idbStore.has("REACT_QUERY_OFFLINE_CACHE")).toBe(false);
    });
  });

  it("leaves the persisted cache alone when offline getSession throws a network error", async () => {
    localStorage.removeItem("kanso_guest_mode");
    seedPersistedCache();
    const originalOnLine = navigator.onLine;
    Object.defineProperty(navigator, "onLine", {
      value: false,
      configurable: true,
    });
    vi.mocked(createClient).mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: null },
          error: new Error("Failed to fetch"),
        }),
      },
    } as unknown as ReturnType<typeof createClient>);

    render(
      <QueryProvider>
        <TaskContent />
      </QueryProvider>,
    );

    await waitFor(() => {
      expect(createClient).toHaveBeenCalled();
    });
    expect(idbStore.has("REACT_QUERY_OFFLINE_CACHE")).toBe(true);

    Object.defineProperty(navigator, "onLine", {
      value: originalOnLine,
      configurable: true,
    });
  });

  it("leaves the persisted cache alone in guest mode", async () => {
    localStorage.setItem("kanso_guest_mode", "true");
    seedPersistedCache();
    vi.mocked(createClient).mockReturnValue(
      mockSupabase(null) as unknown as ReturnType<typeof createClient>,
    );

    render(
      <QueryProvider>
        <TaskContent />
      </QueryProvider>,
    );

    await waitFor(() => {
      expect(createClient).toHaveBeenCalled();
    });
    expect(idbStore.has("REACT_QUERY_OFFLINE_CACHE")).toBe(true);
  });

  it("executes Guest mutations immediately when offline with zero paused mutations", async () => {
    localStorage.setItem("kanso_guest_mode", "true");
    vi.mocked(createClient).mockReturnValue(
      mockSupabase(null) as unknown as ReturnType<typeof createClient>,
    );
    onlineManager.setOnline(false);

    const mutationFn = vi.fn().mockResolvedValue("saved-locally");
    const clientRef: { current?: QueryClient } = {};

    function GuestMutator({
      onClient,
    }: {
      onClient: (c: QueryClient) => void;
    }) {
      const client = useQueryClient();
      useEffect(() => {
        onClient(client);
      }, [client, onClient]);
      const { mutate } = useMutation({
        mutationKey: ["guestTest"],
        mutationFn,
      });
      return (
        <button type="button" onClick={() => mutate()}>
          Mutate
        </button>
      );
    }

    render(
      <QueryProvider>
        <GuestMutator
          onClient={(c) => {
            clientRef.current = c;
          }}
        />
      </QueryProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Mutate" }));

    await waitFor(() => {
      expect(mutationFn).toHaveBeenCalledTimes(1);
    });

    const pendingMutations = clientRef.current
      ?.getMutationCache()
      .findAll({ status: "pending" });
    expect(pendingMutations).toHaveLength(0);
  });

  it("pauses Registered mutations in the MutationCache when offline", async () => {
    localStorage.removeItem("kanso_guest_mode");
    vi.mocked(createClient).mockReturnValue(
      mockSupabase({ user: { id: "user-1" } }) as unknown as ReturnType<
        typeof createClient
      >,
    );
    onlineManager.setOnline(false);

    const mutationFn = vi.fn().mockResolvedValue("saved-remotely");
    const clientRef: { current?: QueryClient } = {};

    function RegisteredMutator({
      onClient,
    }: {
      onClient: (c: QueryClient) => void;
    }) {
      const client = useQueryClient();
      useEffect(() => {
        onClient(client);
      }, [client, onClient]);
      const { mutate } = useMutation({
        mutationKey: ["registeredTest"],
        mutationFn,
      });
      return (
        <button type="button" onClick={() => mutate()}>
          Mutate
        </button>
      );
    }

    render(
      <QueryProvider>
        <RegisteredMutator
          onClient={(c) => {
            clientRef.current = c;
          }}
        />
      </QueryProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Mutate" }));

    await waitFor(() => {
      const pending = clientRef.current
        ?.getMutationCache()
        .findAll({ status: "pending" });
      expect(pending).toHaveLength(1);
      expect(pending?.[0]?.state.isPaused).toBe(true);
    });

    expect(mutationFn).not.toHaveBeenCalled();
  });

  it("updates mutation networkMode immediately when switching between Guest and Registered", async () => {
    localStorage.removeItem("kanso_guest_mode");
    vi.mocked(createClient).mockReturnValue(
      mockSupabase({ user: { id: "user-1" } }) as unknown as ReturnType<
        typeof createClient
      >,
    );
    onlineManager.setOnline(false);

    const mutationFn = vi.fn().mockResolvedValue("ok");
    const clientRef: { current?: QueryClient } = {};

    function DynamicMutator({
      onClient,
    }: {
      onClient: (c: QueryClient) => void;
    }) {
      const client = useQueryClient();
      useEffect(() => {
        onClient(client);
      }, [client, onClient]);
      const { mutate } = useMutation({
        mutationKey: ["switchTest"],
        mutationFn,
      });
      return (
        <button type="button" onClick={() => mutate()}>
          Mutate
        </button>
      );
    }

    const handleClient = (c: QueryClient) => {
      clientRef.current = c;
    };

    const { rerender } = render(
      <QueryProvider>
        <DynamicMutator onClient={handleClient} />
      </QueryProvider>,
    );

    await waitFor(() => {
      expect(clientRef.current).toBeDefined();
    });

    // Switch to Guest mode without reloading: offline mutation should now run immediately
    act(() => {
      setMutationNetworkMode(clientRef.current!, true);
    });
    rerender(
      <QueryProvider>
        <DynamicMutator onClient={handleClient} />
      </QueryProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Mutate" }));

    await waitFor(() => {
      expect(mutationFn).toHaveBeenCalledTimes(1);
    });

    // Switch back to Registered mode: next offline mutation should pause
    act(() => {
      setMutationNetworkMode(clientRef.current!, false);
    });
    rerender(
      <QueryProvider>
        <DynamicMutator onClient={handleClient} />
      </QueryProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Mutate" }));

    await waitFor(() => {
      const pending = clientRef.current
        ?.getMutationCache()
        .findAll({ status: "pending" });
      expect(pending).toHaveLength(1);
      expect(pending?.[0]?.state.isPaused).toBe(true);
    });
    expect(mutationFn).toHaveBeenCalledTimes(1);
  });

  it("shares a single startup auth.getSession() call per QueryClient", async () => {
    const getSession = vi.fn().mockResolvedValue({ data: { session: null } });
    vi.mocked(createClient).mockReturnValue({
      auth: { getSession },
    } as unknown as ReturnType<typeof createClient>);

    const client = new QueryClient();
    const [first, second] = await Promise.all([
      getStartupSession(client),
      getStartupSession(client),
    ]);

    expect(first).toBeNull();
    expect(second).toBeNull();
    expect(getSession).toHaveBeenCalledTimes(1);
  });

  it("keeps global refetchOnWindowFocus set to true so non-entity queries stay cached", async () => {
    localStorage.removeItem("kanso_guest_mode");
    vi.mocked(createClient).mockReturnValue(
      mockSupabase({ user: { id: "user-1" } }) as unknown as ReturnType<
        typeof createClient
      >,
    );

    const clientRef: { current?: QueryClient } = {};

    function ClientProbe({ onClient }: { onClient: (c: QueryClient) => void }) {
      const client = useQueryClient();
      useEffect(() => {
        onClient(client);
      }, [client, onClient]);
      return null;
    }

    render(
      <QueryProvider>
        <ClientProbe
          onClient={(c) => {
            clientRef.current = c;
          }}
        />
      </QueryProvider>,
    );

    await waitFor(() => {
      expect(clientRef.current).toBeDefined();
    });

    expect(
      clientRef.current?.getDefaultOptions().queries?.refetchOnWindowFocus,
    ).toBe(true);
  });

  it("excludes ['vault', ...] queries from REACT_QUERY_OFFLINE_CACHE persistence", async () => {
    vi.useFakeTimers();
    localStorage.setItem("kanso_guest_mode", "true");
    vi.mocked(createClient).mockReturnValue(
      mockSupabase(null) as unknown as ReturnType<typeof createClient>,
    );

    const clientRef: { current?: QueryClient } = {};

    function VaultAndTaskProbe({
      onClient,
    }: {
      onClient: (c: QueryClient) => void;
    }) {
      const client = useQueryClient();
      useEffect(() => {
        onClient(client);
      }, [client, onClient]);
      return null;
    }

    render(
      <QueryProvider>
        <VaultAndTaskProbe
          onClient={(c) => {
            clientRef.current = c;
          }}
        />
      </QueryProvider>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    act(() => {
      clientRef.current?.setQueryData(
        ["tasks"],
        [{ id: "t-1", content: "ok" }],
      );
      clientRef.current?.setQueryData(
        ["vault", "note", "Journal/2026/2026-12-27.md"],
        {
          content: "Private local note",
        },
      );
    });

    await act(async () => {
      vi.advanceTimersByTime(1500);
      await Promise.resolve();
    });

    vi.useRealTimers();

    const persisted = idbStore.get("REACT_QUERY_OFFLINE_CACHE") as
      | { clientState?: { queries?: Array<{ queryKey: unknown[] }> } }
      | undefined;
    const keys = (persisted?.clientState?.queries ?? []).map((q) => q.queryKey);
    expect(keys).toContainEqual(["tasks"]);
    expect(keys.some((key) => Array.isArray(key) && key[0] === "vault")).toBe(
      false,
    );
  });
});
