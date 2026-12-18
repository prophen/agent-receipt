import { build } from "vite";
import { createHash } from "node:crypto";
import { mkdir, writeFile, mkdtemp, symlink } from "node:fs/promises";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { readFileSync } from "node:fs";

// Generate a standalone Convex project outside the private app. Never copy the
// original convex directory, local environment, or generated client into it.
const { output } = await build({
  configFile: false, envDir: false, oxc: { jsx: { runtime: "automatic" } }, publicDir: false, logLevel: "error",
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
  "Content-Security-Policy": `default-src 'none'; script-src ${hash(js.code)}; style-src ${hash(css.source)}; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "public, max-age=300",
};
const dir = await mkdtemp(join(tmpdir(), "agent-receipt-replay-"));
await mkdir(join(dir, "convex"));
await symlink(resolve("node_modules"), join(dir, "node_modules"), "dir");
const { version } = JSON.parse(readFileSync("node_modules/convex/package.json", "utf8"));
await writeFile(join(dir, "package.json"), JSON.stringify({ private: true, type: "module", dependencies: { convex: version } }));
await writeFile(join(dir, "convex", "http.js"), `import { httpActionGeneric, httpRouter } from "convex/server";
const http = httpRouter();
const html = ${JSON.stringify(html)};
http.route({ path: "/", method: "GET", handler: httpActionGeneric(async () =>
  new Response(html, { headers: ${JSON.stringify(headers)} })) });
export default http;
`);
console.log(dir);
