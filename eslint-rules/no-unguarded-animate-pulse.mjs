const ANIMATE_PULSE_RE = /\banimate-pulse\b/;
const REDUCED_MOTION_GUARD_RE = /\bmotion-reduce:animate-none\b/;

const rule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require animate-pulse to be paired with motion-reduce:animate-none",
    },
    schema: [],
    messages: {
      unguardedPulse:
        "animate-pulse must always be paired with motion-reduce:animate-none to honor reduced-motion preferences per DESIGN.md.",
    },
  },
  create(context) {
    function checkText(text, node) {
      if (ANIMATE_PULSE_RE.test(text) && !REDUCED_MOTION_GUARD_RE.test(text)) {
        context.report({ node, messageId: "unguardedPulse" });
      }
    }

    return {
      Literal(node) {
        if (typeof node.value === "string") {
          checkText(node.value, node);
        }
      },
      TemplateElement(node) {
        checkText(node.value.cooked ?? node.value.raw, node);
      },
    };
  },
};

export default rule;
