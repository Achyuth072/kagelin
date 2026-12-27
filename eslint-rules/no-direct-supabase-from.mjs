const rule = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Disallow direct supabase.from() calls outside src/lib/hooks or src/lib/mutations",
    },
    schema: [],
    messages: {
      directSupabaseFrom:
        "Don't call supabase.from() directly outside src/lib/hooks or src/lib/mutations. Add or extend a React Query hook/mutation instead.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const { callee } = node;
        if (
          callee.type === "MemberExpression" &&
          !callee.computed &&
          callee.object.type === "Identifier" &&
          callee.object.name === "supabase" &&
          callee.property.type === "Identifier" &&
          callee.property.name === "from"
        ) {
          context.report({ node, messageId: "directSupabaseFrom" });
        }
      },
    };
  },
};

export default rule;
