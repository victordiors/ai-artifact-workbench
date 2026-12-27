import { jsx as baseJsx, jsxs as baseJsxs, Fragment } from "react/jsx-runtime";
import { translate } from "./index";

const DISPLAY_PROPS = new Set([
  "children",
  "title",
  "aria-label",
  "aria-description",
  "aria-valuetext",
  "placeholder",
  "alt",
  "label",
  "data-tip",
]);

function localizeValue(value: unknown): unknown {
  if (typeof value === "string") return translate(value);
  if (Array.isArray(value)) return value.map(localizeValue);
  return value;
}

function localizeProps(props: Record<string, unknown> | null | undefined): Record<string, unknown> | null | undefined {
  if (!props) return props;
  if (props.translate === "no") return props;
  let changed = false;
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props)) {
    if (DISPLAY_PROPS.has(key)) {
      const localized = localizeValue(value);
      next[key] = localized;
      if (localized !== value) changed = true;
    } else {
      next[key] = value;
    }
  }
  return changed ? next : props;
}

type JsxFn = (type: never, props: never, key?: string | number | null) => unknown;

export function jsx(type: never, props: Record<string, unknown> | null, key?: string | number | null) {
  return (baseJsx as unknown as JsxFn)(type, (localizeProps(props) ?? null) as never, key);
}

export function jsxs(type: never, props: Record<string, unknown> | null, key?: string | number | null) {
  return (baseJsxs as unknown as JsxFn)(type, (localizeProps(props) ?? null) as never, key);
}

export { Fragment };
