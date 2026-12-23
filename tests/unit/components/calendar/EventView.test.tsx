import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
} from "@testing-library/react";
import { EventView } from "@/components/calendar/EventView";
import { parseEventInput } from "@/lib/utils/nlp-event";

vi.mock("@/lib/hooks/useHaptic", () => ({
  useHaptic: () => ({
    trigger: vi.fn(),
    isPhone: false,
    hapticsEnabled: false,
  }),
}));

vi.mock("@/lib/hooks/useMediaQuery", () => ({
  useMediaQuery: vi.fn(() => true),
}));

vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => ({ isGuestMode: false }),
}));

vi.mock("@/lib/hooks/useProfile", () => ({
  useProfile: () => ({ profile: null }),
}));

const mockCreateMutate = vi.fn();
const mockUpdateMutate = vi.fn();
const mockDeleteMutate = vi.fn();

vi.mock("@/lib/hooks/useCalendarEventMutations", () => ({
  useCreateCalendarEvent: () => ({
    mutate: mockCreateMutate,
    isPending: false,
  }),
  useUpdateCalendarEvent: () => ({
    mutate: mockUpdateMutate,
    isPending: false,
  }),
  useDeleteCalendarEvent: () => ({
    mutate: mockDeleteMutate,
    isPending: false,
  }),
}));

vi.mock("@/lib/utils/nlp-event", () => ({
  parseEventInput: vi.fn((input: string) => ({
    title: input,
    start: undefined,
    end: undefined,
    allDay: false,
    tokens: [],
  })),
}));

vi.mock("@/lib/calendar/store", () => ({
  useCalendarStore: vi.fn((selector: (s: { events: never[] }) => unknown) =>
    selector({ events: [] }),
  ),
}));

const defaultDate = new Date("2026-11-10T10:00:00");

const sampleEvent = {
  id: "evt-789",
  title: "Sprint Planning",
  description: "Quarterly sprint backlog review",
  location: "Zoom",
  start: new Date("2026-11-10T10:00:00"),
  end: new Date("2026-11-10T11:00:00"),
  allDay: false,
  color: "#4B6CB7",
  calendarId: "cal-main",
};

async function flushResetTimer() {
  await act(async () => {
    vi.runAllTimers();
  });
}

describe("EventView standalone component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders in create mode without requiring an enclosing dialog", async () => {
    render(<EventView defaultDate={defaultDate} onClose={vi.fn()} />);
    await flushResetTimer();

    expect(screen.getByTestId("event-header-badge")).toHaveTextContent(
      "EVENT-NEW",
    );
    expect(
      screen.getByRole("button", { name: "Start date and time" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "End date and time" }),
    ).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/add title/i)).toBeInTheDocument();
    expect(screen.getByTestId("property-strip")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /create event/i }),
    ).toBeDisabled();
  });

  it("renders in edit mode and populates existing event data", async () => {
    render(<EventView event={sampleEvent} onClose={vi.fn()} />);
    await flushResetTimer();

    expect(screen.getByTestId("event-header-badge")).toHaveTextContent(
      "EVENT-789",
    );
    expect(screen.getByPlaceholderText(/add title/i)).toHaveValue(
      "Sprint Planning",
    );
    expect(
      screen.getByRole("button", { name: /save changes/i }),
    ).not.toBeDisabled();
    expect(
      screen.getByRole("button", { name: /delete event/i }),
    ).toBeInTheDocument();
  });

  it("triggers onClose upon successful form submission", async () => {
    const onClose = vi.fn();
    render(<EventView defaultDate={defaultDate} onClose={onClose} />);
    await flushResetTimer();

    const titleInput = screen.getByPlaceholderText(/add title/i);
    fireEvent.change(titleInput, { target: { value: "New Design Sync" } });

    const submitBtn = screen.getByRole("button", { name: /create event/i });
    await waitFor(() => {
      expect(submitBtn).not.toBeDisabled();
    });

    await act(async () => {
      fireEvent.click(submitBtn);
    });

    await waitFor(() => {
      expect(mockCreateMutate).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "New Design Sync",
        }),
      );
      expect(onClose).toHaveBeenCalled();
    });
  });

  it("auto-shifts endDate to preserve duration when startDate changes", async () => {
    const futureEvent = {
      ...sampleEvent,
      start: new Date(2027, 10, 10, 10, 0, 0),
      end: new Date(2027, 10, 10, 11, 0, 0),
    };
    render(<EventView event={futureEvent} onClose={vi.fn()} />);
    await flushResetTimer();

    const startBtn = screen.getByRole("button", {
      name: "Start date and time",
    });
    const endBtn = screen.getByRole("button", { name: "End date and time" });
    expect(endBtn).toHaveTextContent(/November 10th, 2027/i);

    fireEvent.click(startBtn);

    const nov12Btn = await screen.findByRole("button", {
      name: /november 12/i,
    });
    fireEvent.click(nov12Btn);

    // Desktop popover commits live without Done; Nov 12 preserves 10:00 AM and 1h duration -> 11:00 AM
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Start date and time" }),
      ).toHaveTextContent(/November 12th, 2027.*10:00 AM/i);
      expect(
        screen.getByRole("button", { name: "End date and time" }),
      ).toHaveTextContent(/November 12th, 2027.*11:00 AM/i);
    });
  });

  it("does not run NLP parsing in edit mode", async () => {
    render(<EventView event={sampleEvent} onClose={vi.fn()} />);
    await flushResetTimer();

    expect(parseEventInput).not.toHaveBeenCalled();
  });

  it("resets all_day back to false when transitioning from all-day NLP text to timed NLP text", async () => {
    const mockParse = vi.mocked(parseEventInput);
    mockParse.mockImplementation((input: string) => {
      if (input.includes("March 15") && !input.includes("2pm")) {
        return {
          title: "Conference",
          start: new Date(2027, 2, 15, 0, 0, 0),
          end: new Date(2027, 2, 15, 1, 0, 0),
          allDay: true,
          tokens: [],
        };
      }
      return {
        title: "Conference",
        start: new Date(2027, 2, 15, 14, 0, 0),
        end: new Date(2027, 2, 15, 15, 0, 0),
        allDay: false,
        tokens: [],
      };
    });

    render(<EventView defaultDate={defaultDate} onClose={vi.fn()} />);
    await flushResetTimer();

    const titleInput = screen.getByPlaceholderText(/add title/i);
    const allDaySwitch = screen.getByRole("switch", { name: "All day" });

    fireEvent.change(titleInput, { target: { value: "Conference March 15" } });
    await flushResetTimer();
    expect(allDaySwitch).toBeChecked();

    fireEvent.change(titleInput, {
      target: { value: "Conference March 15 2pm" },
    });
    await flushResetTimer();
    expect(allDaySwitch).not.toBeChecked();
  });

  it("does not overwrite manually toggled all_day with NLP parsing", async () => {
    const mockParse = vi.mocked(parseEventInput);
    mockParse.mockReturnValue({
      title: "Lunch",
      start: new Date(2027, 2, 15, 12, 0, 0),
      end: new Date(2027, 2, 15, 13, 0, 0),
      allDay: false,
      tokens: [],
    });

    render(<EventView defaultDate={defaultDate} onClose={vi.fn()} />);
    await flushResetTimer();

    const allDaySwitch = screen.getByRole("switch", { name: "All day" });
    fireEvent.click(allDaySwitch);
    expect(allDaySwitch).toBeChecked();

    fireEvent.change(screen.getByPlaceholderText(/add title/i), {
      target: { value: "Lunch tomorrow 12pm" },
    });
    await flushResetTimer();
    expect(allDaySwitch).toBeChecked();
  });

  it("renders inline recurrence chip, supports Backspace-at-0 dismissal, and submits recurrence_rule", async () => {
    const mockParse = vi.mocked(parseEventInput);
    mockParse.mockImplementation((input: string, _refDate, options) => {
      const dismissed = new Set(options?.dismissedKeys ?? []);
      const key = "recurrence:weekly";
      const active = !dismissed.has(key);
      return {
        title: active ? "Standup" : input,
        start: new Date(2027, 2, 15, 9, 0, 0),
        end: new Date(2027, 2, 15, 10, 0, 0),
        allDay: false,
        recurrenceRule: active ? "RRULE:FREQ=WEEKLY" : undefined,
        recurrenceLabel: active ? "Weekly" : undefined,
        tokens: active
          ? [
              {
                key,
                kind: "recurrence" as const,
                label: "Repeats: Weekly · rule saved",
                matchedText: "weekly",
                start: 8,
                end: 14,
              },
            ]
          : [],
      };
    });

    const onClose = vi.fn();
    render(<EventView defaultDate={defaultDate} onClose={onClose} />);
    await flushResetTimer();

    const titleInput = screen.getByPlaceholderText(
      /add title/i,
    ) as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: "Standup weekly" } });
    await flushResetTimer();

    expect(screen.getByTestId("event-nlp-chip-recurrence")).toHaveTextContent(
      "Repeats: Weekly · rule saved",
    );

    // Submit preserves recurrence_rule and stripped title
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /create event/i }));
    });
    await waitFor(() => {
      expect(mockCreateMutate).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Standup",
          recurrence_rule: "RRULE:FREQ=WEEKLY",
        }),
      );
    });

    // Backspace at cursor position 0 dismisses the chip
    titleInput.setSelectionRange(0, 0);
    fireEvent.keyDown(titleInput, { key: "Backspace" });
    await waitFor(() => {
      expect(
        screen.queryByTestId("event-nlp-chip-recurrence"),
      ).not.toBeInTheDocument();
    });
  });
});
