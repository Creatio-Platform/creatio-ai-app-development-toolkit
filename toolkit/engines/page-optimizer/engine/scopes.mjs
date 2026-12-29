// The scopes of a page body and the names each one binds, read from its syntax tree: what a name written at one place of the body
// stands for. Nothing is evaluated.
import { childNodesOf, getAcornParse, isFunction } from "../../_page-quality/engine/ast.mjs";
import { bindingNames } from "../../_page-quality/engine/nearcopy.mjs";

// The whole body as a program whose offsets are the body's own, or null when it does not parse.
export function programOf(body) {
  const parse = getAcornParse();
  try { return parse(String(body ?? ""), { ecmaVersion: "latest", sourceType: "script", allowReturnOutsideFunction: true }); } catch { return null; }
}

// The names a function (or the program) binds for its own body, one entry per declaration: its parameters, its own name when it is
// an expression, and what its body declares outside the functions it holds (whose names it binds, but not their insides).
export function declaredNames(scope) {
  const names = [];
  const bind = (pattern) => names.push(...bindingNames(pattern));
  if (scope.type !== "FunctionDeclaration") bind(scope.id);
  (scope.params || []).forEach(bind);
  const stack = [scope.body].flat();
  while (stack.length) {
    const n = stack.pop();
    if (n.type === "VariableDeclarator") bind(n.id);
    else if (n.type === "CatchClause") bind(n.param);
    else if (n.type === "FunctionDeclaration" || n.type === "ClassDeclaration") bind(n.id);
    if (!isFunction(n)) for (const child of childNodesOf(n)) stack.push(child);
  }
  return names;
}

// The program and the functions that hold `offset`, outermost first.
export function scopesAt(program, offset) {
  const scopes = [program];
  let node = program;
  while (node) {
    node = childNodesOf(node).find((n) => n.start <= offset && offset < n.end);
    if (isFunction(node)) scopes.push(node);
  }
  return scopes;
}

// The statements written directly in a scope, not in a block or a function inside it.
export const statementsOf = (scope) => [scope.body?.body ?? scope.body].flat();
