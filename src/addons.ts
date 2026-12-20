export async function loadAddon(name: "embeddings" | "mcp") {
  const specifier = "@internet-kid/codeatlas-" + name;
  try {
    import.meta.resolve(specifier);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ERR_MODULE_NOT_FOUND") {
      throw new Error(
        `Optional package missing. Install ${specifier} 0.2.x alongside CodeAtlas. See https://github.com/internet-kid/CodeAtlas#packages-in-020`,
      );
    }
    throw error;
  }
  return import(specifier);
}
