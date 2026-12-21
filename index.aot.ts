/**
 * AOT entry point for `bun build --compile --aot` (spec 012 T099).
 *
 * Bun resolves the `"aot"` export condition when compiling packages for AOT.
 * The entry re-exports the regular core surface so applications compile the
 * exact same API without scanning the filesystem at runtime.
 */
export * from "./source/core/index.ts";
