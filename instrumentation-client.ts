import { z } from "zod";

// Disable Zod v4's Function("") JIT capability probe before any client module
// evaluates a schema so strict CSP (without 'unsafe-eval') does not emit
// spurious securitypolicyviolation events.
z.config({ jitless: true });
