import { jsxDEV as baseJsxDEV, Fragment } from "react/jsx-dev-runtime";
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

type JsxDevFn = (
  type: never,
  props: never,
  key: string | number | null | undefined,
  isStaticChildren: boolean,
  source: unknown,
  self: unknown,
) => unknown;

export function jsxDEV(
  type: never,
  props: Record<string, unknown> | null,
  key?: string | number | null,
  isStaticChildren = false,
  source?: unknown,
  self?: unknown,
) {
  return (baseJsxDEV as unknown as JsxDevFn)(
    type,
    (localizeProps(props) ?? null) as never,
    key,
    isStaticChildren,
    source,
    self,
  );
}

export { Fragment };
