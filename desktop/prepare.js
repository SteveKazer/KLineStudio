/* Copy the relative-path demo build into the Electron app before packaging. */
const fs = require("fs");
const path = require("path");

const src = path.resolve(__dirname, "..", "dist-demo");
const dst = path.resolve(__dirname, "app");

if (!fs.existsSync(path.join(src, "index.html"))) {
  console.error(`Missing ${src}/index.html – run "npm run build:demo -- --base ./" first.`);
  process.exit(1);
}
fs.rmSync(dst, { recursive: true, force: true });
fs.mkdirSync(dst, { recursive: true });
fs.cpSync(src, dst, { recursive: true });
console.log(`Prepared ${dst} from ${src}`);
