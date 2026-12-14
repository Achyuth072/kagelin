/**
 * Flags non-icon <Button variant="ghost"> elements styled with destructive text
 * classes (e.g. text-destructive / hover:text-destructive). Per DESIGN.md §2
 * Rule 6, destructive actions must use solid variant="destructive" rather than
 * demoted ghost styling.
 */

const DESTRUCTIVE_TEXT_RE = /(?:^|[\s:])text-destructive(?:\/[0-9]+)?(?=$|\s)/;

function getJsxAttr(openingElement, name) {
  return openingElement.attributes.find(
    (attr) => attr.type === "JSXAttribute" && attr.name?.name === name,
  );
}

function getStaticString(attr) {
  if (!attr?.value) return null;
  if (attr.value.type === "Literal" && typeof attr.value.value === "string") {
    return attr.value.value;
  }
  if (
    attr.value.type === "JSXExpressionContainer" &&
    attr.value.expression.type === "Literal" &&
    typeof attr.value.expression.value === "string"
  ) {
    return attr.value.expression.value;
  }
  return null;
}

function hasDestructiveText(node) {
  if (!node) return false;
  switch (node.type) {
    case "Literal":
      return (
        typeof node.value === "string" && DESTRUCTIVE_TEXT_RE.test(node.value)
      );
    case "TemplateLiteral":
      return (
        node.quasis.some((q) =>
          DESTRUCTIVE_TEXT_RE.test(q.value.cooked ?? q.value.raw),
        ) || node.expressions.some(hasDestructiveText)
      );
    case "JSXExpressionContainer":
      return hasDestructiveText(node.expression);
    case "CallExpression":
      return node.arguments.some(hasDestructiveText);
    case "ConditionalExpression":
      return (
        hasDestructiveText(node.consequent) ||
        hasDestructiveText(node.alternate)
      );
    case "LogicalExpression":
      return hasDestructiveText(node.left) || hasDestructiveText(node.right);
    case "ArrayExpression":
      return node.elements.some(hasDestructiveText);
    default:
      return false;
  }
}

const rule = {
  meta: {
    type: "problem",
    docs: {
      description:
        'Disallow demoted <Button variant="ghost"> with destructive text styling; use variant="destructive" per DESIGN.md §2 Rule 6.',
    },
    schema: [],
    messages: {
      demotedDestructive:
        'DESIGN.md §2 Rule 6: Do not demote destructive actions to variant="ghost" with text-destructive. Use variant="destructive" instead.',
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (
          node.name?.type !== "JSXIdentifier" ||
          node.name.name !== "Button"
        ) {
          return;
        }
        const variant = getStaticString(getJsxAttr(node, "variant"));
        if (variant !== "ghost") return;

        // Compact inline row icon buttons (size="icon") are intentionally excluded.
        const size = getStaticString(getJsxAttr(node, "size"));
        if (size === "icon") return;

        const classAttr = getJsxAttr(node, "className");
        if (classAttr?.value && hasDestructiveText(classAttr.value)) {
          context.report({
            node: classAttr,
            messageId: "demotedDestructive",
          });
        }
      },
    };
  },
};

export default rule;
