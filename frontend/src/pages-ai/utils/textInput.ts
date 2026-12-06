/** @description 按 Unicode 码点限制助手文字输入。 */
const MAX_TEXT_INPUT_CODE_POINTS = 10_000;

export const textInputLimitMessage = `输入不能超过${MAX_TEXT_INPUT_CODE_POINTS}个 Unicode 码点，请分段处理`;

/** 按 Unicode 码点而非 UTF-16 代码单元计数，避免表情符号被算作两个字符。 */
export function exceedsTextInputLimit(text: string): boolean {
  if (text.length <= MAX_TEXT_INPUT_CODE_POINTS) return false;
  let count = 0;
  for (const _ of text) {
    if (++count > MAX_TEXT_INPUT_CODE_POINTS) return true;
  }
  return false;
}
