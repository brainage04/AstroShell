export interface Finding {
  file: string;
  line: number;
  rule: string;
  text: string;
  message: string;
}
export function restates(label: string, caption: string): boolean;
export function lintText(file: string, text: string): Finding[];
export function lintProject(root: string): Promise<Finding[]>;
export const ALLOW_FILE: string;
