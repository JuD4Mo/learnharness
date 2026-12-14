import { mkdir, copyFile } from "node:fs/promises";

await mkdir(new URL("./dist/", import.meta.url), { recursive: true });
for (const file of ["manifest.json", "main.js", "backend.cjs", "bridge.cjs", "styles.css"]) {
  await copyFile(new URL(`./src/${file}`, import.meta.url), new URL(`./dist/${file}`, import.meta.url));
}
