import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cva, type VariantProps } from "class-variance-authority";
import { LayoutGroup } from "motion/react";
import * as m from "motion/react-m";

import { SEIJAKU_SPRING_FAST } from "@/lib/motion";
import { cn } from "@/lib/utils";

const TabsValueContext = React.createContext<string | undefined>(undefined);

interface TabsContentRegistryContextValue {
  hasContent: (value: string) => boolean;
  registerContent: (value: string) => () => void;
}

const TabsContentRegistryContext =
  React.createContext<TabsContentRegistryContextValue>({
    hasContent: () => false,
    registerContent: () => () => {},
  });

const Tabs = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Root>
>(({ value, defaultValue, onValueChange, ...props }, ref) => {
  const [internalValue, setInternalValue] = React.useState(defaultValue);
  const [contentValues, setContentValues] = React.useState<Set<string>>(
    () => new Set(),
  );
  const activeValue = value !== undefined ? value : internalValue;

  const handleValueChange = (next: string) => {
    if (value === undefined) {
      setInternalValue(next);
    }
    onValueChange?.(next);
  };

  const registerContent = React.useCallback((contentValue: string) => {
    setContentValues((prev) => {
      if (prev.has(contentValue)) return prev;
      const next = new Set(prev);
      next.add(contentValue);
      return next;
    });
    return () => {
      setContentValues((prev) => {
        if (!prev.has(contentValue)) return prev;
        const next = new Set(prev);
        next.delete(contentValue);
        return next;
      });
    };
  }, []);

  const hasContent = React.useCallback(
    (contentValue: string) => contentValues.has(contentValue),
    [contentValues],
  );

  const registryValue = React.useMemo(
    () => ({ hasContent, registerContent }),
    [hasContent, registerContent],
  );

  return (
    <TabsValueContext.Provider value={activeValue}>
      <TabsContentRegistryContext.Provider value={registryValue}>
        <TabsPrimitive.Root
          ref={ref}
          value={value}
          defaultValue={defaultValue}
          onValueChange={handleValueChange}
          {...props}
        />
      </TabsContentRegistryContext.Provider>
    </TabsValueContext.Provider>
  );
});
Tabs.displayName = TabsPrimitive.Root.displayName;

const tabsListVariants = cva(
  "inline-flex items-center justify-center rounded-lg p-1 transition-colors",
  {
    variants: {
      variant: {
        brand: "bg-secondary border border-border text-muted-foreground",
        card: "bg-secondary border border-border text-muted-foreground",
      },
      size: {
        default: "h-10",
        sm: "h-9",
        xs: "h-7 sm:h-8 p-0.5",
        lg: "h-11",
      },
    },
    defaultVariants: {
      variant: "card",
      size: "default",
    },
  },
);

const tabsTriggerVariants = cva(
  "inline-flex items-center justify-center whitespace-nowrap rounded-md font-medium tracking-tight border border-transparent transition-seijaku-fast focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 gap-1.5 [&_svg]:size-3.5 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        brand:
          "text-muted-foreground hover:text-foreground hover:bg-accent data-[state=active]:bg-brand data-[state=active]:text-brand-foreground data-[state=active]:border-brand/20 data-[state=active]:shadow-none",
        card: "text-muted-foreground hover:text-foreground data-[state=active]:bg-card data-[state=active]:border-border data-[state=active]:text-foreground data-[state=active]:shadow-xs [&_svg]:transition-colors data-[state=active]:[&_svg]:text-brand-text",
      },
      size: {
        default: "h-8 px-3 text-[13px]",
        sm: "h-7 px-2 text-xs [&_svg]:size-3",
        xs: "h-6 sm:h-7 px-2.5 text-xs sm:text-[13px]",
        lg: "h-9 px-2.5 sm:px-3 text-[13px]",
      },
    },
    defaultVariants: {
      variant: "card",
      size: "default",
    },
  },
);

const tabsPillVariants = cva(
  "pointer-events-none absolute inset-0 -z-10 rounded-md border",
  {
    variants: {
      variant: {
        brand: "bg-brand border-brand/20 shadow-none",
        card: "bg-card border-border shadow-xs",
      },
    },
    defaultVariants: {
      variant: "card",
    },
  },
);

type TabsVariant = NonNullable<
  VariantProps<typeof tabsListVariants>["variant"]
>;
type TabsSize = NonNullable<VariantProps<typeof tabsListVariants>["size"]>;

interface TabsListContextValue {
  variant: TabsVariant;
  size: TabsSize;
  pillLayoutId?: string;
}

const TabsListContext = React.createContext<TabsListContextValue>({
  variant: "card",
  size: "default",
});

const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List> &
    VariantProps<typeof tabsListVariants> & {
      pillLayoutId?: string;
    }
>(({ className, variant, size, pillLayoutId, children, ...props }, ref) => {
  const resolvedVariant = variant ?? "card";
  const resolvedSize = size ?? "default";
  const instanceId = React.useId();
  const scopedPillLayoutId = pillLayoutId
    ? `${pillLayoutId}-${instanceId}`
    : undefined;

  return (
    <TabsListContext.Provider
      value={{
        variant: resolvedVariant,
        size: resolvedSize,
        pillLayoutId: scopedPillLayoutId,
      }}
    >
      <TabsPrimitive.List
        ref={ref}
        className={cn(
          tabsListVariants({ variant: resolvedVariant, size: resolvedSize }),
          className,
        )}
        {...props}
      >
        {scopedPillLayoutId ? (
          <LayoutGroup id={scopedPillLayoutId}>{children}</LayoutGroup>
        ) : (
          children
        )}
      </TabsPrimitive.List>
    </TabsListContext.Provider>
  );
});
TabsList.displayName = TabsPrimitive.List.displayName;

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger> &
    VariantProps<typeof tabsTriggerVariants>
>(({ className, variant, size, children, ...props }, ref) => {
  const context = React.useContext(TabsListContext);
  const activeValue = React.useContext(TabsValueContext);
  const { hasContent } = React.useContext(TabsContentRegistryContext);
  const resolvedVariant = variant ?? context.variant;
  const resolvedSize = size ?? context.size;
  const hasPill = Boolean(context.pillLayoutId);
  const isActive = hasPill && activeValue === props.value;
  const controlsOverride =
    props["aria-controls"] !== undefined
      ? { "aria-controls": props["aria-controls"] }
      : hasContent(props.value)
        ? {}
        : { "aria-controls": undefined };

  return (
    <TabsPrimitive.Trigger
      ref={ref}
      className={cn(
        tabsTriggerVariants({
          variant: resolvedVariant,
          size: resolvedSize,
        }),
        hasPill &&
          "relative z-0 data-[state=active]:bg-transparent data-[state=active]:border-transparent data-[state=active]:shadow-none",
        className,
      )}
      {...props}
      {...controlsOverride}
    >
      {children}
      {isActive && context.pillLayoutId && (
        <m.span
          layoutId={context.pillLayoutId}
          transition={SEIJAKU_SPRING_FAST}
          aria-hidden="true"
          data-tab-pill=""
          className={tabsPillVariants({ variant: resolvedVariant })}
        />
      )}
    </TabsPrimitive.Trigger>
  );
});
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, value, ...props }, ref) => {
  const { registerContent } = React.useContext(TabsContentRegistryContext);

  React.useEffect(() => registerContent(value), [registerContent, value]);

  return (
    <TabsPrimitive.Content
      ref={ref}
      value={value}
      className={cn(
        "mt-2 focus:outline-none focus-visible:outline-none",
        className,
      )}
      {...props}
    />
  );
});
TabsContent.displayName = TabsPrimitive.Content.displayName;

export {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
  tabsListVariants,
  tabsTriggerVariants,
};
