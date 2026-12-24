// Raw useTimerStore actions skip syncToServer(), which caused paused timers to auto-resume (#70).

const RAW_ACTIONS = new Set(["start", "pause", "stop", "cancel"]);

function isGetStateCall(node) {
  return (
    node &&
    node.type === "CallExpression" &&
    node.callee.type === "MemberExpression" &&
    !node.callee.computed &&
    node.callee.object.type === "Identifier" &&
    node.callee.object.name === "useTimerStore" &&
    node.callee.property.type === "Identifier" &&
    node.callee.property.name === "getState"
  );
}

function getReturnedExpression(fn) {
  if (!fn) return null;
  if (
    fn.type === "ArrowFunctionExpression" &&
    fn.body.type !== "BlockStatement"
  ) {
    return fn.body;
  }
  if (
    (fn.type === "ArrowFunctionExpression" ||
      fn.type === "FunctionExpression") &&
    fn.body.type === "BlockStatement"
  ) {
    for (const stmt of fn.body.body) {
      if (stmt.type === "ReturnStatement" && stmt.argument) {
        return stmt.argument;
      }
    }
  }
  return null;
}

/** @type {import("eslint").Rule.RuleModule} */
const rule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow raw useTimerStore start/pause/stop/cancel actions outside useFocusTimer.ts so timer mutations stay server-synced.",
    },
    schema: [],
    messages: {
      rawAction:
        "Avoid raw useTimerStore action '{{action}}' — it skips server sync (#70). Use useTimer() or useTimerActions() from '@/components/TimerProvider' instead.",
    },
  },

  create(context) {
    return {
      CallExpression(node) {
        if (
          node.callee.type !== "Identifier" ||
          node.callee.name !== "useTimerStore"
        ) {
          return;
        }
        const selector = node.arguments[0];
        const returned = getReturnedExpression(selector);
        if (
          returned?.type === "MemberExpression" &&
          !returned.computed &&
          returned.property.type === "Identifier" &&
          RAW_ACTIONS.has(returned.property.name)
        ) {
          context.report({
            node: returned.property,
            messageId: "rawAction",
            data: { action: returned.property.name },
          });
        }
      },

      MemberExpression(node) {
        if (
          !node.computed &&
          node.property.type === "Identifier" &&
          RAW_ACTIONS.has(node.property.name) &&
          isGetStateCall(node.object)
        ) {
          context.report({
            node: node.property,
            messageId: "rawAction",
            data: { action: node.property.name },
          });
        }
      },

      VariableDeclarator(node) {
        if (node.id.type !== "ObjectPattern" || !isGetStateCall(node.init)) {
          return;
        }
        for (const prop of node.id.properties) {
          if (
            prop.type === "Property" &&
            !prop.computed &&
            prop.key.type === "Identifier" &&
            RAW_ACTIONS.has(prop.key.name)
          ) {
            context.report({
              node: prop.key,
              messageId: "rawAction",
              data: { action: prop.key.name },
            });
          }
        }
      },
    };
  },
};

export default rule;
