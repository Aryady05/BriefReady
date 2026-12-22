export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const [{ checkLlmConfiguration }, { readCheckerMode }] = await Promise.all([
    import("./lib/llm"),
    import("./lib/analysis/checker-config"),
  ]);
  checkLlmConfiguration();
  readCheckerMode();
}
