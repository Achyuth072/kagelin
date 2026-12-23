import { z } from "zod";
import {
  FREQUENCY_PERIODS,
  MAX_FREQUENCY_DAYS,
  REMINDER_EVERY_DAY,
} from "@/lib/types/habit";

export const CreateHabitSchema = z.object({
  name: z.string().min(1, "Habit name is required").max(100),
  description: z.string().max(500).optional(),
  color: z
    .string()
    .regex(/^#[A-Fa-f0-9]{6}$/, "Invalid color format")
    .optional(),
  icon: z.string().max(50).optional(),
  start_date: z
    .union([z.date(), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)])
    .optional(),
  habit_type: z.enum(["boolean", "measurable"]).optional(),
  frequency_count: z.number().int().positive().optional(),
  frequency_days: z.number().int().min(1).max(MAX_FREQUENCY_DAYS).optional(),
  frequency_period: z.enum(FREQUENCY_PERIODS).optional(),
  target_type: z.enum(["at_least", "at_most"]).optional(),
  target_value: z.number().optional(),
  unit: z.string().max(50).optional(),
  question: z.string().max(200).optional(),
  reminder_time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional()
    .nullable(),
  reminder_days: z.number().int().min(0).max(REMINDER_EVERY_DAY).optional(),
  show_on_calendar: z.boolean().optional(),
  allow_focus_timer: z.boolean().optional(),
  default_duration_minutes: z
    .number()
    .int()
    .min(1)
    .max(1440)
    .optional()
    .nullable(),
});

export type CreateHabitInput = z.infer<typeof CreateHabitSchema>;
