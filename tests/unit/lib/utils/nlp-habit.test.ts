import { describe, it, expect } from "vitest";
import { parseHabitInput } from "@/lib/utils/nlp-habit";
import { MAX_FREQUENCY_DAYS } from "@/lib/types/habit";

describe("parseHabitInput", () => {
  it("returns empty defaults for blank input", () => {
    const result = parseHabitInput("   ");
    expect(result).toEqual({
      name: "",
      habit_type: "boolean",
      tokens: [],
    });
  });

  describe("frequency parsing", () => {
    it("parses daily and every day", () => {
      const a = parseHabitInput("Meditate daily");
      expect(a.name).toBe("Meditate");
      expect(a.frequency_count).toBe(1);
      expect(a.frequency_period).toBe("day");
      expect(a.frequency_days).toBeUndefined();
      expect(a.tokens.map((t) => t.label)).toContain("Freq: Daily");

      const b = parseHabitInput("Stretch every day");
      expect(b.name).toBe("Stretch");
      expect(b.frequency_count).toBe(1);
      expect(b.frequency_period).toBe("day");
      expect(b.frequency_days).toBeUndefined();
    });

    it("parses Nx/week, Nx a week, and N times a week / per week", () => {
      for (const input of [
        "Run 3x/week",
        "Run 3x a week",
        "Run 3 times a week",
        "Run 3 times/week",
      ]) {
        const res = parseHabitInput(input);
        expect(res.name).toBe("Run");
        expect(res.frequency_count).toBe(3);
        expect(res.frequency_period).toBe("week");
        expect(res.frequency_days).toBeUndefined();
        expect(res.tokens.map((t) => t.label)).toContain("Freq: 3x/week");
      }
    });

    it("parses Nx/month and N times a month", () => {
      for (const input of [
        "Deep clean 2x/month",
        "Deep clean 2 times a month",
        "Deep clean 2x a month",
      ]) {
        const res = parseHabitInput(input);
        expect(res.name).toBe("Deep clean");
        expect(res.frequency_count).toBe(2);
        expect(res.frequency_period).toBe("month");
        expect(res.frequency_days).toBeUndefined();
        expect(res.tokens.map((t) => t.label)).toContain("Freq: 2x/month");
      }
    });

    it("parses every N days with frequency_period undefined and clamps to MAX_FREQUENCY_DAYS", () => {
      const res = parseHabitInput("Water plants every 3 days");
      expect(res.name).toBe("Water plants");
      expect(res.frequency_count).toBe(1);
      expect(res.frequency_days).toBe(3);
      expect(res.frequency_period).toBeUndefined();
      expect(res.tokens.map((t) => t.label)).toContain("Freq: Every 3 days");

      const clamped = parseHabitInput("Audit every 999 days");
      expect(clamped.frequency_days).toBe(MAX_FREQUENCY_DAYS);
      expect(clamped.frequency_period).toBeUndefined();
    });

    it("parses weekdays as 5x/week AND reminder_days 62 with two distinct chips", () => {
      const withoutTime = parseHabitInput("Journal weekdays");
      expect(withoutTime.name).toBe("Journal");
      expect(withoutTime.frequency_count).toBe(5);
      expect(withoutTime.frequency_period).toBe("week");
      expect(withoutTime.frequency_days).toBeUndefined();
      expect(withoutTime.reminder_days).toBe(62);
      expect(withoutTime.reminder_time).toBeUndefined();
      expect(withoutTime.tokens.map((t) => t.label)).toEqual([
        "Freq: 5x/week",
        "Remind days: Mon–Fri (no time set)",
      ]);

      const withTime = parseHabitInput("Journal on weekdays at 8am");
      expect(withTime.name).toBe("Journal");
      expect(withTime.frequency_count).toBe(5);
      expect(withTime.frequency_period).toBe("week");
      expect(withTime.reminder_days).toBe(62);
      expect(withTime.reminder_time).toBe("08:00");
      expect(withTime.tokens.map((t) => t.label)).toEqual([
        "Freq: 5x/week",
        "Remind: Weekdays 8:00 AM",
      ]);
    });
  });

  describe("reminder time parsing", () => {
    it("parses reminder time in 12h and 24h formats", () => {
      const am = parseHabitInput("Vitamins at 8am");
      expect(am.name).toBe("Vitamins");
      expect(am.reminder_time).toBe("08:00");
      expect(am.tokens.map((t) => t.label)).toContain("Remind: 8:00 AM");

      const pm = parseHabitInput("Floss 8:30pm");
      expect(pm.name).toBe("Floss");
      expect(pm.reminder_time).toBe("20:30");
      expect(pm.tokens.map((t) => t.label)).toContain("Remind: 8:30 PM");

      const h24 = parseHabitInput("Shutdown 17:45");
      expect(h24.name).toBe("Shutdown");
      expect(h24.reminder_time).toBe("17:45");
      expect(h24.tokens.map((t) => t.label)).toContain("Remind: 5:45 PM");
    });

    it("appends (needs account) to reminder chips in guest mode", () => {
      const res = parseHabitInput("Vitamins at 8am", { isGuestMode: true });
      expect(res.tokens.map((t) => t.label)).toContain(
        "Remind: 8:00 AM (needs account)",
      );

      const wd = parseHabitInput("Standup weekdays at 9am", {
        isGuestMode: true,
      });
      expect(wd.tokens.map((t) => t.label)).toContain(
        "Remind: Weekdays 9:00 AM (needs account)",
      );

      const wdNoTime = parseHabitInput("Standup weekdays", {
        isGuestMode: true,
      });
      expect(wdNoTime.tokens.map((t) => t.label)).toContain(
        "Remind days: Mon–Fri (no time set) (needs account)",
      );
    });
  });

  describe("measurable targets", () => {
    it("normalizes compact time units and enables allow_focus_timer for at_least targets", () => {
      const m = parseHabitInput("Read 20m daily");
      expect(m.name).toBe("Read");
      expect(m.habit_type).toBe("measurable");
      expect(m.target_type).toBe("at_least");
      expect(m.target_value).toBe(20);
      expect(m.unit).toBe("min");
      expect(m.allow_focus_timer).toBe(true);

      const spaced = parseHabitInput("Meditate 20 min");
      expect(spaced.unit).toBe("min");
      expect(spaced.allow_focus_timer).toBe(true);

      const hr = parseHabitInput("Deep work 1h");
      expect(hr.unit).toBe("hr");
      expect(hr.target_value).toBe(1);
      expect(hr.allow_focus_timer).toBe(true);

      const decHr = parseHabitInput("Study 1.5hr");
      expect(decHr.unit).toBe("hr");
      expect(decHr.target_value).toBe(1.5);
      expect(decHr.allow_focus_timer).toBe(true);
    });

    it("parses compact and spaced non-time units without enabling focus timer", () => {
      const water = parseHabitInput("Drink water 2L daily");
      expect(water.name).toBe("Drink water");
      expect(water.habit_type).toBe("measurable");
      expect(water.target_type).toBe("at_least");
      expect(water.target_value).toBe(2);
      expect(water.unit).toBe("L");
      expect(water.allow_focus_timer).toBeUndefined();

      const pages = parseHabitInput("Read 10 pages");
      expect(pages.name).toBe("Read");
      expect(pages.target_value).toBe(10);
      expect(pages.unit).toBe("pages");
      expect(pages.allow_focus_timer).toBeUndefined();

      const km = parseHabitInput("Run 5km 3x/week");
      expect(km.name).toBe("Run");
      expect(km.target_value).toBe(5);
      expect(km.unit).toBe("km");
      expect(km.frequency_count).toBe(3);
      expect(km.frequency_period).toBe("week");
    });

    it("parses at_most prefixes and does not enable focus timer even for time units", () => {
      const coffee = parseHabitInput("≤ 1 coffee daily");
      expect(coffee.name).toBe("≤ 1 coffee daily");
      expect(coffee.habit_type).toBe("measurable");
      expect(coffee.target_type).toBe("at_most");
      expect(coffee.target_value).toBe(1);
      expect(coffee.unit).toBe("coffee");
      expect(coffee.allow_focus_timer).toBeUndefined();

      const cups = parseHabitInput("Caffeine at most 2 cups");
      expect(cups.name).toBe("Caffeine");
      expect(cups.target_type).toBe("at_most");
      expect(cups.target_value).toBe(2);
      expect(cups.unit).toBe("cups");

      const screen = parseHabitInput("Social media max 30m");
      expect(screen.name).toBe("Social media");
      expect(screen.target_type).toBe("at_most");
      expect(screen.target_value).toBe(30);
      expect(screen.unit).toBe("min");
      expect(screen.allow_focus_timer).toBeUndefined();

      const under = parseHabitInput("Scrolling under 20 min");
      expect(under.target_type).toBe("at_most");
      expect(under.target_value).toBe(20);
      expect(under.unit).toBe("min");
    });

    it("keeps bare numbers without units as boolean habits", () => {
      const res = parseHabitInput("Read 1984 daily");
      expect(res.name).toBe("Read 1984");
      expect(res.habit_type).toBe("boolean");
      expect(res.target_value).toBeUndefined();
      expect(res.unit).toBeUndefined();
      expect(res.frequency_count).toBe(1);
      expect(res.frequency_period).toBe("day");
    });
  });

  describe("terminology, escaping, and dismissal", () => {
    it("never uses 'goal' or 'due' in any habit chip label", () => {
      const samples = [
        "Meditate daily at 8am",
        "Journal weekdays at 8am",
        "Journal weekdays",
        "Run 3x/week 5km",
        "Read 20m daily",
        "Caffeine at most 2 cups",
        "Water plants every 3 days",
      ];
      for (const sample of samples) {
        const res = parseHabitInput(sample, { isGuestMode: true });
        for (const token of res.tokens) {
          expect(token.label.toLowerCase()).not.toContain("goal");
          expect(token.label.toLowerCase()).not.toContain("due");
        }
      }
    });

    it("respects backslash escaping and strips backslashes from final name", () => {
      const res = parseHabitInput("Read \\daily \\20m \\at 8am");
      expect(res.frequency_count).toBeUndefined();
      expect(res.habit_type).toBe("boolean");
      expect(res.reminder_time).toBe("08:00");
      expect(res.name).toBe("Read daily 20m at");
    });

    it("omits dismissed tokens and preserves empty-name fallback", () => {
      const first = parseHabitInput("Read 20m daily");
      const targetKey = first.tokens.find((t) => t.kind === "target")!.key;
      const dismissed = parseHabitInput("Read 20m daily", {
        dismissedKeys: [targetKey],
      });
      expect(dismissed.habit_type).toBe("boolean");
      expect(dismissed.target_value).toBeUndefined();
      expect(dismissed.frequency_count).toBe(1);
      expect(dismissed.frequency_period).toBe("day");

      const onlyToken = parseHabitInput("daily");
      expect(onlyToken.name).toBe("daily");
    });

    it("suppresses both reminder and reminder_days chips on weekdays + time when suppressedKinds includes them", () => {
      const res = parseHabitInput("Run weekdays at 8am", {
        suppressedKinds: ["reminder", "reminder_days"],
      });
      expect(res.frequency_count).toBe(5);
      expect(res.frequency_period).toBe("week");
      expect(res.reminder_time).toBeUndefined();
      expect(res.reminder_days).toBeUndefined();
      expect(res.tokens.map((t) => t.label)).toEqual(["Freq: 5x/week"]);
    });
  });
});
