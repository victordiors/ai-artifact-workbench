import { EN_RAW } from "./en-raw";
import { EN_OVERRIDES } from "./en-overrides";

/** 英文界面词典：人工校对词条覆盖机器翻译初稿，键为界面中文原文。 */
export const EN_DICT: Record<string, string> = {
  ...EN_RAW,
  ...EN_OVERRIDES,
};
