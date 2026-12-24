import { RuleTester } from "eslint";
import rule from "../../../eslint-rules/no-raw-timer-store-actions.mjs";

const ruleTester = new RuleTester({
  languageOptions: { ecmaVersion: "latest", sourceType: "module" },
});

ruleTester.run("no-raw-timer-store-actions", rule, {
  valid: [
    `const isRunning = useTimerStore((s) => s.state.isRunning);`,
    `const setActiveTaskId = useTimerStore((s) => s.setActiveTaskId);`,
    `const { state } = useTimerStore.getState();`,
    `useTimerStore.getState().requestFocusStart();`,
    `const { stop } = useTimerActions(); stop();`,
    `const { pause } = useTimer(); pause();`,
  ],
  invalid: [
    {
      code: `const pause = useTimerStore((s) => s.pause);`,
      errors: [{ messageId: "rawAction", data: { action: "pause" } }],
    },
    {
      code: `const start = useTimerStore((s) => { return s.start; });`,
      errors: [{ messageId: "rawAction", data: { action: "start" } }],
    },
    {
      code: `useTimerStore.getState().stop();`,
      errors: [{ messageId: "rawAction", data: { action: "stop" } }],
    },
    {
      code: `const { cancel } = useTimerStore.getState();`,
      errors: [{ messageId: "rawAction", data: { action: "cancel" } }],
    },
  ],
});
