import { readFileSync, writeFileSync } from "node:fs";

const labelC = (x) =>
  x.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
const emailStrip = (x) => {
  const s = x.trim().toLowerCase();
  const at = s.indexOf("@");
  if (at < 0) return s;
  const local = s.slice(0, at).split("+")[0].replaceAll(".", "");
  return `${local}@${s.slice(at + 1)}`;
};

const battery = JSON.parse(readFileSync(new URL("./battery.json", import.meta.url), "utf8"));
const out = {
  labels: battery.labels.map(({ id, input }) => ({ id, a: input.trim().toLowerCase(), c: labelC(input) })),
  emails: battery.emails.map(({ id, input }) => ({ id, lower: input.trim().toLowerCase(), strip: emailStrip(input) })),
  node_version: process.version,
};
writeFileSync(new URL("./results_js.json", import.meta.url), JSON.stringify(out, null, 1));
console.log("js done", out.node_version);
