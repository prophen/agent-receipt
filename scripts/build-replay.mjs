import { build } from "vite";
import { createHash } from "node:crypto";
import { copyFile, mkdir, writeFile, mkdtemp, symlink } from "node:fs/promises";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { readFileSync } from "node:fs";

// Keep the owner app out of both releases. Only the explicit sandbox build
// includes the allowlisted count action and rate limiter.
const sandbox = process.argv.includes("--sandbox");
const { output } = await build({
  mode: sandbox ? "sandbox" : "production", configFile: false, envDir: false, oxc: { jsx: { runtime: "automatic" } }, publicDir: false, logLevel: "error",
  build: { write: false, assetsInlineLimit: 100000, modulePreload: false,
    rollupOptions: { input: resolve("replay.html") } },
});
const js = output.find(asset => asset.type === "chunk");
const css = output.find(asset => asset.fileName.endsWith(".css"));
const page = output.find(asset => asset.fileName === "replay.html");
if (output.length !== 3 || !js || !css || !page) throw Error("Unexpected replay assets");
if (Object.keys(js.modules).some(path => /\/(convex|@mastra|@composio)\/|\/(Owner|Replay)\.tsx$/.test(path))) {
  throw Error("Private dependency reached the public bundle");
}
const html = String(page.source)
  .replace(/<script [^>]*src="[^"]+"[^>]*><\/script>/, () => '<script type="module">' + js.code + '</script>')
  .replace(/<link [^>]*href="[^"]+\.css"[^>]*>/, () => '<style>' + css.source + '</style>');
if (!html.includes(js.code) || !html.includes(css.source) || /localhost:|127\.0\.0\.1|receipt\.owner|Run task|RECEIPT_ADMIN_KEY/.test(html)) {
  throw Error("Unsafe or incomplete replay bundle");
}
const hash = value => "'sha256-" + createHash("sha256").update(value).digest("base64") + "'";
const headers = {
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": `default-src 'none'; script-src ${hash(js.code)}; style-src ${hash(css.source)}; font-src data:; connect-src ${sandbox ? "'self'" : "'none'"}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "public, max-age=300",
};
const dir = await mkdtemp(join(tmpdir(), "agent-receipt-replay-"));
await mkdir(join(dir, "convex"));
await symlink(resolve("node_modules"), join(dir, "node_modules"), "dir");
const { version } = JSON.parse(readFileSync("node_modules/convex/package.json", "utf8"));
const dependencies = { convex: version };
if (sandbox) {
  dependencies["@composio/core"] = JSON.parse(readFileSync("node_modules/@composio/core/package.json", "utf8")).version;
  await mkdir(join(dir, "lib"));
  await copyFile("lib/runSandbox.ts", join(dir, "lib/runSandbox.ts"));
  for (const file of ["convex/sandbox.ts", "convex/sandboxLimits.ts", "release/schema.ts", "release/sandboxRoute.ts"]) {
    await copyFile(file, join(dir, "convex", file.split("/")[1]));
  }
}
await writeFile(join(dir, "package.json"), JSON.stringify({ private: true, type: "module", dependencies }));
await writeFile(join(dir, "convex", "http.js"), `import { httpActionGeneric, httpRouter } from "convex/server";
const http = httpRouter();
const html = ${JSON.stringify(html)};
const image = "${readFileSync("public/agent-receipt.png", "base64")}";
http.route({ path: "/agent-receipt.png", method: "GET", handler: httpActionGeneric(async () =>
  new Response(Uint8Array.from(atob(image), c => c.charCodeAt(0)), {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" },
  })) });
http.route({ path: "/", method: "GET", handler: httpActionGeneric(async () =>
  new Response(html, { headers: ${JSON.stringify(headers)} })) });
${sandbox ? 'import { sandboxRoute } from "./sandboxRoute"; http.route({ path: "/sandbox", method: "POST", handler: sandboxRoute });' : ""}
export default http;
`);
console.log(dir);
