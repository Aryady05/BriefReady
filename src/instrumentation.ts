export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { checkLlmConfiguration } = await import("./lib/llm");
  checkLlmConfiguration();
}
