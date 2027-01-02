import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { recommended as tailwindRecommended } from "@poupe/eslint-plugin-tailwindcss";
import reactCompiler from "eslint-plugin-react-compiler";
import { plugin as shadcnPlugin } from "@shadcn/lint";
import noUnboundedSupabaseSelect from "./eslint-rules/no-unbounded-supabase-select.mjs";
import noElevatedMatteTokens from "./eslint-rules/no-elevated-matte-tokens.mjs";
import noGhostDestructiveButton from "./eslint-rules/no-ghost-destructive-button.mjs";
import lucideStrokeWidth from "./eslint-rules/lucide-stroke-width.mjs";
import noRawTimerStoreActions from "./eslint-rules/no-raw-timer-store-actions.mjs";
import noUnguardedAnimatePulse from "./eslint-rules/no-unguarded-animate-pulse.mjs";
import noRawNumberInput from "./eslint-rules/no-raw-number-input.mjs";
import noDirectSupabaseFrom from "./eslint-rules/no-direct-supabase-from.mjs";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  tailwindRecommended,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "next-env.d.ts",
    // Ignore generated service worker
    "public/sw.js",
  ]),
  // CJS files: require() is expected in CommonJS
  {
    files: ["**/*.cjs"],
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  // Deno entrypoints are unreachable by tsc, so lint is their only gate.
  // (_shared modules are checked — tests/unit pulls them into the program.)
  {
    files: ["supabase/**/*.ts"],
    rules: {
      "@typescript-eslint/no-use-before-define": [
        "error",
        { functions: false, classes: false, variables: true },
      ],
    },
  },
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
        },
      ],
      "react-compiler/react-compiler": "error",
      "react-hooks/set-state-in-effect": "off",
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "sonner",
              message:
                "Import notify from '@/lib/notify' instead — see docs/adr/0008-toasts-behind-owned-notify-interface.md.",
            },
            {
              name: "framer-motion",
              message:
                "Import from 'motion/react' or 'motion/react-m' instead.",
            },
            {
              name: "motion/react",
              importNames: ["motion"],
              message:
                "Import 'm' from 'motion/react-m' under <LazyMotion> instead of eager 'motion'.",
            },
          ],
        },
      ],
      "local/no-unbounded-supabase-select": "error",
      "shadcn/no-restyle": [
        "error",
        {
          allow: [
            "layout",
            "spacing",
            "shape",
            "color",
            "typography",
            "effects",
            "motion",
            "transition-seijaku",
            "transition-seijaku-*",
            "type-*",
            "sumi-red-action",
            "tabular-nums",
            "truncate",
            "break-words",
          ],
          deny: [
            "backdrop-blur*",
            "blur-*",
            "shadow-md",
            "shadow-md-*",
            "shadow-lg",
            "shadow-lg-*",
            "shadow-xl",
            "shadow-xl-*",
            "shadow-2xl",
            "shadow-2xl-*",
            "rounded-2xl",
            "rounded-2xl-*",
            "rounded-3xl",
            "rounded-3xl-*",
          ],
          message: {
            effects:
              "Effects that violate DESIGN.md (such as glassmorphism, blurs, and fuzzy elevation shadows shadow-md+) are forbidden. Surfaces must be opaque matte with hairline borders or crisp shadow-xs/shadow-sm.",
            shape:
              "Card and surface radii top out at rounded-xl (10px) per DESIGN.md. rounded-2xl+ is forbidden on workspace components.",
          },
        },
      ],
      "shadcn/no-unknown-classes": [
        "error",
        {
          allow: ["pb-safe"],
        },
      ],
      "shadcn/no-raw-colors": [
        "error",
        {
          allow: [
            "text-green-500",
            "text-red-500",
            "text-emerald-*",
            "dark:text-emerald-*",
            "bg-emerald-*",
            "dark:bg-emerald-*",
          ],
        },
      ],
      "no-restricted-syntax": [
        "warn",
        {
          selector:
            "CatchClause > BlockStatement[body.length=1] > ExpressionStatement > CallExpression[callee.object.name='console']",
          message:
            "Catch block only logs to console — the error is silently absorbed. Rethrow, surface it to the caller/UI, or record a diagnostic error.",
        },
      ],
    },
    plugins: {
      "react-compiler": reactCompiler,
      shadcn: shadcnPlugin,
      local: {
        rules: {
          "no-unbounded-supabase-select": noUnboundedSupabaseSelect,
          "no-elevated-matte-tokens": noElevatedMatteTokens,
          "no-ghost-destructive-button": noGhostDestructiveButton,
          "lucide-stroke-width": lucideStrokeWidth,
          "no-raw-timer-store-actions": noRawTimerStoreActions,
          "no-unguarded-animate-pulse": noUnguardedAnimatePulse,
          "no-raw-number-input": noRawNumberInput,
          "no-direct-supabase-from": noDirectSupabaseFrom,
        },
      },
    },
    settings: {
      shadcn: {
        ui: "@/components/ui",
        note: "Refer to DESIGN.md for Kagelin design rules, tokens, and constraints.",
      },
    },
  },
  // Ink & Matte guardrails enforced deterministically across app & source code.
  {
    files: ["src/**/*.{ts,tsx}", "app/**/*.{ts,tsx}"],
    rules: {
      "local/no-elevated-matte-tokens": "error",
      "local/no-ghost-destructive-button": "error",
      "local/lucide-stroke-width": "error",
      "local/no-raw-timer-store-actions": "error",
      "local/no-unguarded-animate-pulse": "error",
    },
  },
  {
    files: ["src/**/*.tsx", "app/**/*.tsx"],
    ignores: [
      "src/components/ui/number-field.tsx",
      "src/components/FocusSettingsDialog.tsx",
      "src/components/settings/SettingsClient.tsx",
    ],
    rules: {
      "local/no-raw-number-input": "error",
    },
  },
  {
    files: ["src/components/**/*.{ts,tsx}", "app/**/*.{ts,tsx}"],
    ignores: ["app/api/**"],
    rules: {
      "local/no-direct-supabase-from": "warn",
    },
  },
  // useFocusTimer.ts owns the synced wrapper around raw timerStore actions.
  {
    files: ["src/lib/hooks/useFocusTimer.ts"],
    rules: {
      "local/no-raw-timer-store-actions": "off",
    },
  },
  // src/components/ui contains primitives (Radix wrappers) which own base styling.
  {
    files: ["src/components/ui/**/*.{ts,tsx}"],
    rules: {
      "shadcn/no-restyle": "off",
      "shadcn/no-raw-colors": "off",
      "local/no-ghost-destructive-button": "off",
    },
  },
  // Third-party brand and OAuth provider icons retain precise brand colors.
  {
    files: [
      "src/components/calendar/ConnectCalendarDialog.tsx",
      "src/components/settings/MigrationIcons.tsx",
      "src/components/auth/ProviderIcons.tsx",
    ],
    rules: {
      "shadcn/no-raw-colors": "off",
    },
  },
  // notify.ts and toaster.tsx are the only files allowed to import sonner
  // directly — everywhere else routes through notify.
  {
    files: ["src/lib/notify.ts", "src/components/ui/toaster.tsx"],
    rules: {
      "no-restricted-imports": "off",
    },
  },
  // Client code must not call crypto.randomUUID() directly because browsers
  // omit it in non-secure HTTP contexts (e.g. self-hosted Docker over LAN IP).
  {
    files: ["src/**/*.{ts,tsx}", "app/**/*.{ts,tsx}"],
    ignores: ["src/server/**", "app/api/**", "src/lib/utils/uuid.ts"],
    rules: {
      "no-restricted-properties": [
        "error",
        {
          object: "crypto",
          property: "randomUUID",
          message:
            "Use randomUuid() from '@/lib/utils/uuid' instead — crypto.randomUUID() is unavailable in non-secure HTTP contexts (#342).",
        },
      ],
    },
  },
]);

export default eslintConfig;
