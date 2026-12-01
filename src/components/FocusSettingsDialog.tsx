"use client";

import { useState, useEffect, useRef } from "react";
import * as m from "motion/react-m";
import {
  Settings,
  Timer,
  Coffee,
  Moon,
  Repeat,
  Play,
  Zap,
  ListRestart,
  Save,
  RotateCcw,
  MonitorSmartphone,
} from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { useHaptic } from "@/lib/hooks/useHaptic";
import { cn } from "@/lib/utils";
import { IconCell } from "@/components/ui/IconCell";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
  useIsDrawer,
} from "@/components/ui/responsive-dialog";
import { DrawerFooter } from "@/components/ui/drawer";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SEIJAKU_SPRING_FAST } from "@/lib/motion";
import { useTimer } from "@/components/TimerProvider";
import { useTimerStore } from "@/lib/store/timerStore";
import {
  TimerSettings,
  TaskSwitchBehavior,
  getDurationForMode,
} from "@/lib/types/timer";

import {
  useForm,
  FormProvider,
  useFormContext,
  useWatch,
} from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { FocusSettingsSchema } from "@/lib/schemas/settings";

const rowCls =
  "flex items-start gap-3 px-3 py-2.5 rounded-md mx-2 hover:bg-muted/40 transition-seijaku-fast";

const numberInputCls =
  "h-8 w-14 tabular-nums bg-transparent border border-border/60 rounded px-2 text-right text-sm text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring [-moz-appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none";

const resetBtnCls =
  "h-9 w-9 p-0 [&_svg]:size-5! rounded-lg transition-seijaku-fast";
const saveBtnCls =
  "h-9 w-9 p-0 rounded-lg bg-brand hover:bg-brand/90 text-brand-foreground shadow-sm shadow-brand/10 transition-seijaku flex items-center justify-center";

const TASK_SWITCH_TO_TAB: Record<TaskSwitchBehavior, string> = {
  keepRunning: "keep",
  pauseOnSwitch: "pause",
  resetOnSwitch: "reset",
};

const TAB_TO_TASK_SWITCH: Record<string, TaskSwitchBehavior> = {
  keep: "keepRunning",
  pause: "pauseOnSwitch",
  reset: "resetOnSwitch",
};

function SettingsForm() {
  const { trigger } = useHaptic();
  const {
    register,
    control,
    setValue,
    formState: { errors },
  } = useFormContext<TimerSettings>();

  // useWatch (not watch()) so React Compiler can track re-renders — watch()'s
  // pub/sub isn't compiler-visible and leaves sliders/switches stuck.
  const focusDuration = useWatch({ control, name: "focusDuration" });
  const shortBreak = useWatch({ control, name: "shortBreakDuration" });
  const longBreak = useWatch({ control, name: "longBreakDuration" });
  const sessions = useWatch({ control, name: "sessionsBeforeLongBreak" });
  const autoStartBreak = useWatch({ control, name: "autoStartBreak" });
  const autoStartFocus = useWatch({ control, name: "autoStartFocus" });
  const taskSwitchBehavior = useWatch({ control, name: "taskSwitchBehavior" });
  const keepScreenAwake = useWatch({ control, name: "keepScreenAwake" });

  const isRunning = useTimerStore((s) => s.state.isRunning);
  const remainingSeconds = useTimerStore((s) => s.state.remainingSeconds);
  const sessionDurationSeconds = useTimerStore(
    (s) => s.state.sessionDurationSeconds,
  );
  const mode = useTimerStore((s) => s.state.mode);
  const storeSettings = useTimerStore((s) => s.settings);
  const totalSeconds =
    sessionDurationSeconds ?? getDurationForMode(mode, storeSettings);
  const isActiveOrPaused =
    isRunning ||
    sessionDurationSeconds != null ||
    remainingSeconds < totalSeconds;

  return (
    <div className="py-2">
      {isActiveOrPaused && (
        <p className="px-3 pb-2 text-xs text-muted-foreground">
          Duration changes apply to your next session
        </p>
      )}
      <div className={rowCls}>
        <IconCell>
          <Timer className="h-4 w-4 text-muted-foreground" strokeWidth={2.25} />
        </IconCell>
        <div className="flex-1 min-w-0 space-y-3">
          <div className="flex items-center justify-between">
            <label
              htmlFor="focus-duration-input"
              className="text-sm font-medium text-foreground cursor-pointer"
            >
              Focus Duration
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="focus-duration-input"
                aria-label="Focus Duration"
                type="number"
                {...register("focusDuration", { valueAsNumber: true })}
                className={cn(
                  numberInputCls,
                  errors.focusDuration && "text-destructive",
                )}
                aria-invalid={!!errors.focusDuration}
                aria-describedby={
                  errors.focusDuration ? "focus-duration-error" : undefined
                }
              />
              <span className="text-sm text-muted-foreground">min</span>
            </div>
          </div>
          <Slider
            aria-label="Focus duration slider"
            value={[focusDuration]}
            onValueChange={([value]) =>
              setValue("focusDuration", value, { shouldValidate: true })
            }
            min={1}
            max={120}
            step={1}
            className="w-full"
          />
          {errors.focusDuration && (
            <p
              id="focus-duration-error"
              className="text-xs text-destructive font-medium"
            >
              {errors.focusDuration.message}
            </p>
          )}
        </div>
      </div>

      <div className={rowCls}>
        <IconCell>
          <Coffee
            className="h-4 w-4 text-muted-foreground"
            strokeWidth={2.25}
          />
        </IconCell>
        <div className="flex-1 min-w-0 space-y-3">
          <div className="flex items-center justify-between">
            <label
              htmlFor="short-break-input"
              className="text-sm font-medium text-foreground cursor-pointer"
            >
              Short Break
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="short-break-input"
                aria-label="Short Break"
                type="number"
                {...register("shortBreakDuration", { valueAsNumber: true })}
                className={cn(
                  numberInputCls,
                  errors.shortBreakDuration && "text-destructive",
                )}
                aria-invalid={!!errors.shortBreakDuration}
                aria-describedby={
                  errors.shortBreakDuration ? "short-break-error" : undefined
                }
              />
              <span className="text-sm text-muted-foreground">min</span>
            </div>
          </div>
          <Slider
            aria-label="Short break duration slider"
            value={[shortBreak]}
            onValueChange={([value]) =>
              setValue("shortBreakDuration", value, { shouldValidate: true })
            }
            min={1}
            max={30}
            step={1}
            className="w-full"
          />
          {errors.shortBreakDuration && (
            <p
              id="short-break-error"
              className="text-xs text-destructive font-medium"
            >
              {errors.shortBreakDuration.message}
            </p>
          )}
        </div>
      </div>

      <div className={rowCls}>
        <IconCell>
          <Moon className="h-4 w-4 text-muted-foreground" strokeWidth={2.25} />
        </IconCell>
        <div className="flex-1 min-w-0 space-y-3">
          <div className="flex items-center justify-between">
            <label
              htmlFor="long-break-input"
              className="text-sm font-medium text-foreground cursor-pointer"
            >
              Long Break
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="long-break-input"
                aria-label="Long Break"
                type="number"
                {...register("longBreakDuration", { valueAsNumber: true })}
                className={cn(
                  numberInputCls,
                  errors.longBreakDuration && "text-destructive",
                )}
                aria-invalid={!!errors.longBreakDuration}
                aria-describedby={
                  errors.longBreakDuration ? "long-break-error" : undefined
                }
              />
              <span className="text-sm text-muted-foreground">min</span>
            </div>
          </div>
          <Slider
            aria-label="Long break duration slider"
            value={[longBreak]}
            onValueChange={([value]) =>
              setValue("longBreakDuration", value, { shouldValidate: true })
            }
            min={5}
            max={60}
            step={1}
            className="w-full"
          />
          {errors.longBreakDuration && (
            <p
              id="long-break-error"
              className="text-xs text-destructive font-medium"
            >
              {errors.longBreakDuration.message}
            </p>
          )}
        </div>
      </div>

      <div className={rowCls}>
        <IconCell>
          <Repeat
            className="h-4 w-4 text-muted-foreground"
            strokeWidth={2.25}
          />
        </IconCell>
        <div className="flex-1 min-w-0 space-y-3">
          <div className="flex items-center justify-between">
            <label
              htmlFor="sessions-input"
              className="text-sm font-medium text-foreground cursor-pointer"
            >
              Sessions Until Long Break
            </label>
            <input
              id="sessions-input"
              aria-label="Sessions Until Long Break"
              type="number"
              {...register("sessionsBeforeLongBreak", { valueAsNumber: true })}
              className={cn(
                numberInputCls,
                errors.sessionsBeforeLongBreak && "text-destructive",
              )}
              aria-invalid={!!errors.sessionsBeforeLongBreak}
              aria-describedby={
                errors.sessionsBeforeLongBreak ? "sessions-error" : undefined
              }
            />
          </div>
          <Slider
            aria-label="Sessions until long break slider"
            value={[sessions]}
            onValueChange={([value]) =>
              setValue("sessionsBeforeLongBreak", value, {
                shouldValidate: true,
              })
            }
            min={2}
            max={10}
            step={1}
            className="w-full"
          />
          {errors.sessionsBeforeLongBreak && (
            <p
              id="sessions-error"
              className="text-xs text-destructive font-medium"
            >
              {errors.sessionsBeforeLongBreak.message}
            </p>
          )}
        </div>
      </div>

      <div className="h-1" />

      <div className={cn(rowCls, "items-center")}>
        <IconCell>
          <Play className="h-4 w-4 text-muted-foreground" strokeWidth={2.25} />
        </IconCell>
        <div className="flex-1 min-w-0">
          <label
            htmlFor="auto-start-break-switch"
            className="text-sm font-medium text-foreground cursor-pointer block"
          >
            Auto-start Breaks
          </label>
          <p className="text-xs text-muted-foreground">
            Automatically start break timer after focus session
          </p>
        </div>
        <Switch
          id="auto-start-break-switch"
          aria-label="Auto-start Breaks"
          checked={autoStartBreak}
          onCheckedChange={(checked) =>
            setValue("autoStartBreak", checked, { shouldValidate: true })
          }
        />
      </div>

      <div className={cn(rowCls, "items-center")}>
        <IconCell>
          <Zap className="h-4 w-4 text-muted-foreground" strokeWidth={2.25} />
        </IconCell>
        <div className="flex-1 min-w-0">
          <label
            htmlFor="auto-start-focus-switch"
            className="text-sm font-medium text-foreground cursor-pointer block"
          >
            Auto-start Focus
          </label>
          <p className="text-xs text-muted-foreground">
            Automatically start focus timer after break
          </p>
        </div>
        <Switch
          id="auto-start-focus-switch"
          aria-label="Auto-start Focus"
          checked={autoStartFocus}
          onCheckedChange={(checked) =>
            setValue("autoStartFocus", checked, { shouldValidate: true })
          }
        />
      </div>

      <div className="h-1" />

      <div className={rowCls}>
        <IconCell>
          <ListRestart
            className="h-4 w-4 text-muted-foreground"
            strokeWidth={2.25}
          />
        </IconCell>
        <div className="flex-1 min-w-0 space-y-2">
          <div>
            <div className="text-sm font-medium text-foreground">
              On task switch
            </div>
            <p className="text-xs text-muted-foreground">
              What happens when you change tasks during a session
            </p>
          </div>
          <Tabs
            value={TASK_SWITCH_TO_TAB[taskSwitchBehavior]}
            onValueChange={(v) => {
              if (v) {
                trigger("tick");
                setValue("taskSwitchBehavior", TAB_TO_TASK_SWITCH[v], {
                  shouldValidate: true,
                });
              }
            }}
            className="w-full"
          >
            <TabsList size="sm" className="grid grid-cols-3 w-full">
              {(
                [
                  { value: "keep", label: "Keep" },
                  { value: "pause", label: "Pause" },
                  { value: "reset", label: "Reset" },
                ] as const
              ).map((tab) => {
                const isActive =
                  TASK_SWITCH_TO_TAB[taskSwitchBehavior] === tab.value;
                return (
                  <TabsTrigger
                    key={tab.value}
                    value={tab.value}
                    className="relative data-[state=active]:bg-transparent data-[state=active]:border-transparent data-[state=active]:shadow-none"
                  >
                    {isActive && (
                      <m.span
                        layoutId="focus-task-switch-pill"
                        transition={SEIJAKU_SPRING_FAST}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-md bg-card border border-border/80 shadow-xs"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </Tabs>
        </div>
      </div>

      <div className={cn(rowCls, "items-center")}>
        <IconCell>
          <MonitorSmartphone
            className="h-4 w-4 text-muted-foreground"
            strokeWidth={2.25}
          />
        </IconCell>
        <div className="flex-1 min-w-0">
          <label
            htmlFor="keep-screen-awake-switch"
            className="text-sm font-medium text-foreground cursor-pointer block"
          >
            Keep Screen Awake
          </label>
          <p className="text-xs text-muted-foreground">
            Prevent screen from dimming during focus sessions
          </p>
        </div>
        <Switch
          id="keep-screen-awake-switch"
          aria-label="Keep Screen Awake"
          checked={keepScreenAwake}
          onCheckedChange={(checked) =>
            setValue("keepScreenAwake", checked, { shouldValidate: true })
          }
        />
      </div>

      <div className="h-1" />
    </div>
  );
}

function FocusSettingsBody({
  isValid,
  onReset,
  onFormSubmit,
}: {
  isValid: boolean;
  onReset: () => void;
  onFormSubmit: () => void;
}) {
  const isDrawer = useIsDrawer();

  if (isDrawer) {
    return (
      <>
        <div className="p-4 sm:p-6 pt-2 overflow-y-auto flex-1 min-h-0 scrollbar-hide">
          <SettingsForm />
        </div>
        <DrawerFooter className="flex-row items-center gap-3 pt-3 shrink-0 border-t border-border/80 bg-background pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <Button
            type="button"
            variant="outline"
            className={resetBtnCls}
            onClick={onReset}
            aria-label="Reset to saved settings"
          >
            <RotateCcw strokeWidth={2.25} />
          </Button>
          <div className="flex-1" />
          <Button
            type="button"
            onClick={onFormSubmit}
            disabled={!isValid}
            className={saveBtnCls}
            aria-label="Save changes"
          >
            <Save className="h-5 w-5" strokeWidth={2.25} />
          </Button>
        </DrawerFooter>
      </>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onFormSubmit();
      }}
      className="flex-1 min-h-0 overflow-y-auto flex flex-col p-4 sm:p-6 pt-2"
    >
      <div className="flex-1">
        <SettingsForm />
      </div>
      <div className="flex items-center gap-3 -mx-4 sm:-mx-6 -mb-4 sm:-mb-6 px-4 sm:px-6 py-4 border-t border-border/80 bg-background mt-4 shrink-0">
        <div className="flex-1" />
        <Button
          type="button"
          variant="outline"
          className={resetBtnCls}
          onClick={onReset}
          aria-label="Reset to saved settings"
        >
          <RotateCcw strokeWidth={2.25} />
        </Button>
        <Button
          type="submit"
          disabled={!isValid}
          className={saveBtnCls}
          aria-label="Save changes"
        >
          <Save className="h-5 w-5" strokeWidth={2.25} />
        </Button>
      </div>
    </form>
  );
}

export function FocusSettingsDialog({
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
} = {}) {
  const { settings, updateSettings } = useTimer();
  const { trigger, isPhone } = useHaptic();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = controlledOnOpenChange ?? setUncontrolledOpen;

  const methods = useForm<TimerSettings>({
    resolver: zodResolver(FocusSettingsSchema),
    mode: "all",
    defaultValues: {
      focusDuration: settings.focusDuration,
      shortBreakDuration: settings.shortBreakDuration,
      longBreakDuration: settings.longBreakDuration,
      sessionsBeforeLongBreak: settings.sessionsBeforeLongBreak,
      autoStartBreak: settings.autoStartBreak,
      autoStartFocus: settings.autoStartFocus,
      taskSwitchBehavior: settings.taskSwitchBehavior,
      keepScreenAwake: settings.keepScreenAwake,
    },
  });

  const {
    handleSubmit,
    reset,
    watch,
    formState: { isValid },
  } = methods;

  // Ref keeps this stable across TimerProvider's per-tick context recreation,
  // which would otherwise resubscribe the effect below every second.
  const updateSettingsRef = useRef(updateSettings);
  useEffect(() => {
    updateSettingsRef.current = updateSettings;
  }, [updateSettings]);

  // defaultValues snapshots settings at mount, but hydration can land after
  // that — resync now, and again once hydration finishes, unless the user
  // has already started editing.
  useEffect(() => {
    const resync = () => {
      if (!methods.formState.isDirty) reset(useTimerStore.getState().settings);
    };
    resync();
    if (useTimerStore.persist.hasHydrated()) return;
    return useTimerStore.persist.onFinishHydration(resync);
  }, [methods, reset]);

  // Persist on every form change so edits apply even while the dialog is open.
  useEffect(() => {
    // eslint-disable-next-line
    const subscription = watch((value) => {
      // setValue() (sliders/switches) fires with type: undefined, so we can't
      // gate on type === "change" — safeParse is the safety net instead.
      if (value) {
        const parsed = FocusSettingsSchema.safeParse(value);
        if (parsed.success) {
          updateSettingsRef.current(parsed.data);
        }
      }
    });
    return () => subscription.unsubscribe();
  }, [watch]);

  const onFormSubmit = () => {
    trigger("thud");
    setOpen(false);
  };

  const handleReset = () => {
    trigger("tick");
    // Bare reset() reverts to the defaultValues snapshot captured once at
    // mount, which goes stale (or is zeroed pre-hydration) — pass the live
    // saved settings explicitly so this always restores the true saved state.
    reset(settings);
  };

  const triggerButton = (
    <m.button
      className={cn(
        buttonVariants({ variant: "ghost" }),
        "text-muted-foreground hover:text-foreground hover:bg-accent active:scale-95 active:bg-accent/50 transition-seijaku cursor-pointer",
      )}
      onTapStart={() => trigger("thud")}
      whileTap={isPhone ? { scale: 0.95 } : {}}
    >
      <Settings className="h-4 w-4 mr-2" strokeWidth={2.25} />
      Adjust Settings
    </m.button>
  );

  return (
    <ResponsiveDialog open={open} onOpenChange={setOpen}>
      <ResponsiveDialogTrigger asChild>{triggerButton}</ResponsiveDialogTrigger>
      <ResponsiveDialogContent className="sm:max-w-[425px] max-h-[85dvh] sm:max-h-[90dvh] flex flex-col p-0 overflow-hidden border-border/80 shadow-none">
        <ResponsiveDialogHeader className="p-4 sm:p-6 pb-2 shrink-0 text-left">
          <ResponsiveDialogTitle>Timer Settings</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Customize your focus and break durations
            <span id="settings-desc" className="sr-only">
              Form to update timer durations and transitions
            </span>
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <FormProvider {...methods}>
          <FocusSettingsBody
            isValid={isValid}
            onReset={handleReset}
            onFormSubmit={handleSubmit(onFormSubmit)}
          />
        </FormProvider>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
