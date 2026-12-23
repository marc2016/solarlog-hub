import { parse, type Expression, type Node, type Statement } from "acorn";

/**
 * Extracts the variables of a Solar-Log `base_vars.js` without executing it.
 *
 * Supported statements (everything else is ignored):
 *   var X = <value>
 *   X[i] = <value>, X[i][j] = <value>, X[i][j][k] = <value>, ...
 * where <value> is a literal, `true`/`false`/`null`, a negative number,
 * `new Array(...)`, an array literal, or the name of a variable read before.
 */
export type JsValue = string | number | boolean | null | JsValue[];
export type BaseVars = Record<string, JsValue>;

const UNSUPPORTED = Symbol("unsupported");
type Evaluated = JsValue | typeof UNSUPPORTED;

export function parseBaseVars(source: string): BaseVars {
  const vars: BaseVars = Object.create(null);
  let statements: Statement[];
  try {
    statements = parse(source, { ecmaVersion: 5, sourceType: "script" }).body as Statement[];
  } catch {
    // Fall back to one statement per line so a single broken line is skipped.
    statements = [];
    for (const line of source.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        statements.push(...(parse(line, { ecmaVersion: 5, sourceType: "script" }).body as Statement[]));
      } catch {
        // skip unparsable line
      }
    }
  }
  for (const statement of statements) applyStatement(statement, vars);
  return vars;
}

function applyStatement(node: Statement, vars: BaseVars): void {
  if (node.type === "VariableDeclaration") {
    for (const decl of node.declarations) {
      if (decl.id.type !== "Identifier") continue;
      const value = decl.init ? evaluate(decl.init, vars) : null;
      if (value !== UNSUPPORTED) vars[decl.id.name] = value;
    }
    return;
  }
  if (node.type === "ExpressionStatement" && node.expression.type === "AssignmentExpression") {
    const { left, right, operator } = node.expression;
    if (operator !== "=") return;
    const value = evaluate(right, vars);
    if (value === UNSUPPORTED) return;
    if (left.type === "Identifier") {
      vars[left.name] = value;
      return;
    }
    if (left.type !== "MemberExpression") return;
    const path = memberPath(left);
    if (!path) return;
    assign(vars, path.root, path.indexes, value);
  }
}

/** `WRInfo[0][6]` -> { root: "WRInfo", indexes: [0, 6] } */
function memberPath(node: Node): { root: string; indexes: number[] } | null {
  const indexes: number[] = [];
  let current: Node = node;
  while (current.type === "MemberExpression") {
    const member = current as Extract<Expression, { type: "MemberExpression" }>;
    if (!member.computed || member.property.type !== "Literal") return null;
    const index = member.property.value;
    if (typeof index !== "number" || !Number.isInteger(index) || index < 0) return null;
    indexes.unshift(index);
    current = member.object;
  }
  if (current.type !== "Identifier") return null;
  return { root: (current as Extract<Expression, { type: "Identifier" }>).name, indexes };
}

function assign(vars: BaseVars, root: string, indexes: number[], value: JsValue): void {
  if (!Array.isArray(vars[root])) vars[root] = [];
  let target = vars[root] as JsValue[];
  for (let i = 0; i < indexes.length - 1; i++) {
    const index = indexes[i]!;
    if (!Array.isArray(target[index])) target[index] = [];
    target = target[index] as JsValue[];
  }
  target[indexes[indexes.length - 1]!] = value;
}

function evaluate(node: Expression, vars: BaseVars): Evaluated {
  switch (node.type) {
    case "Literal":
      if (node.value === null || ["string", "number", "boolean"].includes(typeof node.value)) {
        return node.value as JsValue;
      }
      return UNSUPPORTED; // regex / bigint
    case "Identifier":
      if (node.name === "undefined") return null;
      return node.name in vars ? structuredClone(vars[node.name]!) : UNSUPPORTED;
    case "UnaryExpression": {
      const arg = evaluate(node.argument, vars);
      if (typeof arg !== "number") return UNSUPPORTED;
      if (node.operator === "-") return -arg;
      if (node.operator === "+") return arg;
      return UNSUPPORTED;
    }
    case "ArrayExpression":
      return node.elements.map((e) => (e && e.type !== "SpreadElement" ? orNull(evaluate(e, vars)) : null));
    case "NewExpression": {
      if (node.callee.type !== "Identifier" || node.callee.name !== "Array") return UNSUPPORTED;
      const args = node.arguments.map((a) => (a.type === "SpreadElement" ? UNSUPPORTED : evaluate(a, vars)));
      // new Array(n) creates an empty array of length n, as in JavaScript.
      if (args.length === 1 && typeof args[0] === "number") return [];
      return args.map(orNull);
    }
    default:
      return UNSUPPORTED;
  }
}

const orNull = (v: Evaluated): JsValue => (v === UNSUPPORTED ? null : v);
