import { readFileSync, writeFileSync } from "node:fs";

const template = readFileSync("/home/ubuntu/.cursor/projects/agent-repos-BastropCtygop-com/uploads/template_e227.html", "utf8");
const style = template.match(/<style>([\s\S]*?)<\/style>/)[1];
let script = template.match(/<script>\n\{([\s\S]*)\}\n<\/script>/)[1];

script = script.replace(
  "const D = JSON.parse(document.getElementById('data').textContent), GEO = D.geo, TOWNS = D.towns;\ndocument.getElementById('data').textContent = '';",
  "const D = window.VOTER_DATA, GEO = D.geo, TOWNS = D.towns;",
);
script = script.replace(
  `<div class="pop"><div style="grid-template-columns:repeat(\${c},auto)">`,
  `<div class="pop"><div class="cols-\${c}">`,
);
script = script.replace(
  'function dot(s) { return `<i class="dot" style="background:${COLOR[s][0]}"></i>`; }',
  'function dot(s) { return `<i class="dot dot-${s}"></i>`; }',
);
script = script.replace(
  `const row = (c, ring, t) => \`<div><i class="dot" style="background:\${c}\${ring ? ';border:3px solid ' + ring : ''}\${this.pm ? ';border-radius:2px' : ''}"></i>\${t}</div>\`;`,
  `const row = (c, ring, t) => { const el = document.createElement('div'); const mark = document.createElement('i'); mark.className = 'dot' + (this.pm ? ' sq' : ''); mark.style.background = c; if (ring) { mark.style.border = '3px solid ' + ring; } el.append(mark, t); return el; };`,
);
script = script.replace(
  "$('legend').innerHTML = o.join(''); $('legend').style.display = o.length ? '' : 'none';",
  "$('legend').replaceChildren(...o); $('legend').style.display = o.length ? '' : 'none';",
);
script = script.replace(
  "function save() { window.claude?.hot?.snapshot?.(() => ({ f: S.f, q: S.q, sort: S.sort, race: S.race, page: S.page })); }",
  "function save() {}",
);
script = script.replace(
  "window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data);",
  `if (!D || !D.n) {
  document.getElementById('mnote').textContent = 'No voters in this precinct.';
  document.getElementById('lists').innerHTML = '<p class="empty">No voters in this precinct.</p>';
  document.getElementById('foot').textContent = 'This precinct has no voter records in the current file.';
} else start();`,
);

const css = `${style}
.cols-1,.cols-2,.cols-3{display:grid;gap:0 10px}
.cols-1{grid-template-columns:auto}
.cols-2{grid-template-columns:repeat(2,auto)}
.cols-3{grid-template-columns:repeat(3,auto)}
.dot-4R{background:#7F0000}.dot-3R{background:#B91C1C}.dot-2R{background:#E2574C}.dot-1R{background:#F4A6A0}
.dot-Swing{background:#7B2CBF}.dot-1D{background:#A6CCEE}.dot-2D{background:#4F93D2}.dot-3D{background:#1D5FA8}.dot-4D{background:#08306B}.dot-None{background:#9AA0A6}
.dot.sq{border-radius:2px}
.staffbar{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;padding:8px 20px;background:#0D3B66;color:#fff}
.staffbar a,.staffbar button,.staffbar select{color:#fff}
.staffbar a{font-weight:600}
.staffbar select,.staffbar button{background:#fff;color:#14161a;border:0;border-radius:4px;height:36px;padding:0 10px}
`;

writeFileSync("/agent/repos/BastropCtygop.com/worker/admin/voter-map-style.txt", css);
writeFileSync("/agent/repos/BastropCtygop.com/worker/admin/voter-map-client.txt", `${script}\n`);
console.log("wrote assets", css.length, script.length);
if (script.includes("style=") || script.includes("window.claude") || css.includes("__VOTER")) {
  throw new Error("asset transform left a forbidden pattern");
}
