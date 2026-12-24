function isNumberTypeAttribute(attr) {
  if (
    attr.type !== "JSXAttribute" ||
    attr.name.type !== "JSXIdentifier" ||
    attr.name.name !== "type" ||
    !attr.value
  ) {
    return false;
  }
  if (attr.value.type === "Literal") {
    return attr.value.value === "number";
  }
  if (attr.value.type === "JSXExpressionContainer") {
    const expr = attr.value.expression;
    return expr.type === "Literal" && expr.value === "number";
  }
  return false;
}

const rule = {
  meta: {
    type: "problem",
    docs: {
      description:
        'Disallow raw <input type="number"> in favor of <NumberField>',
    },
    schema: [],
    messages: {
      rawNumberInput:
        "Use <NumberField> from '@/components/ui/number-field' instead of raw <input type=\"number\"> per DESIGN.md.",
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name.type !== "JSXIdentifier" || node.name.name !== "input") {
          return;
        }
        if (node.attributes.some(isNumberTypeAttribute)) {
          context.report({ node, messageId: "rawNumberInput" });
        }
      },
    };
  },
};

export default rule;
