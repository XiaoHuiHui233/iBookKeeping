// Field sheets edit the selection. The entry pad appends to its bill expression.
export function editExpression(
  value: string,
  key: string,
  start = value.length,
  end = start,
) {
  const deleting = key === "删除";
  const left = value.slice(
    0,
    deleting && start === end ? Math.max(0, start - 1) : start,
  );
  const right = value.slice(end);
  const operand = left.split(/[+×−÷*/-]/).at(-1)! + right.split(/[+×−÷*/-]/)[0];
  if (key === "." && operand.includes(".")) return { value, caret: start };
  const insert = deleting ? "" : key === "." && !/\d$/.test(left) ? "0." : key;
  const next = left + insert + right;
  return next.length <= 96
    ? { value: next, caret: left.length + insert.length }
    : { value, caret: start };
}

const aliases: Record<string, string> = {
  Backspace: "删除",
  Delete: "删除",
  "*": "×",
  "-": "−",
  "/": "÷",
};
export function acceptsNumericInput(event: KeyboardEvent) {
  return !event.isComposing && event.keyCode !== 229 && !event.ctrlKey && !event.metaKey && !event.altKey;
}
export function numericKey(event: KeyboardEvent) {
  if (!acceptsNumericInput(event)) return;
  return (
    aliases[event.key] ||
    (/^[0-9.+×−÷]$/.test(event.key) ? event.key : undefined)
  );
}
