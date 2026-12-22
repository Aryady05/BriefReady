import "server-only";
import type { CheckerMode } from "./protocol";

export function readCheckerMode(): CheckerMode {
  const flag = process.env.ANALYZE_CHECKER?.trim();
  if (flag === "off") return "off";
  if (!flag || flag === "on") return "required";
  throw new Error("ANALYZE_CHECKER must be on or off.");
}
