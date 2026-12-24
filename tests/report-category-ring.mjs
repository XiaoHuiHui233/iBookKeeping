// Real compiled category ring, with only size and font measurements simulated.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse, compileScript, compileStyle } from "@vue/compiler-sfc";
import { transformSync } from "esbuild";
import { createRenderer, h, nextTick, reactive } from "vue";

const filename = "ui/ReportCategoryRing.vue";
const { descriptor, errors } = parse(readFileSync(new URL(`../${filename}`, import.meta.url), "utf8"), {filename});
assert.equal(errors.length, 0);
const id = "data-v-ring-fixture";
const compiled = compileScript(descriptor, {id, inlineTemplate:true});
const { code } = transformSync(compiled.content, {loader:"ts", format:"cjs"});
const output = {exports:{}};
const Vue = await import("vue");
new Function("require", "module", "exports", code)(name => {
  assert.equal(name, "vue");
  return Vue;
}, output, output.exports);
const Ring = Object.assign(output.exports.default, {__scopeId:id});
const {code: css, errors: styleErrors} = compileStyle({source:descriptor.styles[0].content, filename, id, scoped:true});
assert.equal(styleErrors.length, 0);

const node = (type, text = "") => ({type, text, parent:null, children:[], props:{}, getBoundingClientRect:() => ({width:337})});
const renderer = createRenderer({
  createElement:node, createText:text=>node("#text", text), createComment:text=>node("#comment", text),
  setText:(n,t)=>{ n.text=t; }, setElementText:(n,t)=>{ n.text=t; n.children=[]; },
  parentNode:n=>n.parent, nextSibling:n=>n.parent?.children[n.parent.children.indexOf(n)+1] ?? null,
  patchProp:(n,k,_p,v)=>{ n.props[k]=v; }, setScopeId:(n,scope)=>{ n.props[scope]=""; },
  remove(n) { if (n.parent) n.parent.children.splice(n.parent.children.indexOf(n), 1); },
  insert(n,p,b) {
    if (n.parent) n.parent.children.splice(n.parent.children.indexOf(n), 1);
    n.parent=p;
    p.children.splice(b ? p.children.indexOf(b) : p.children.length, 0, n);
  },
});
const glyphs = text => [...text].reduce((s, c) => s + (/\p{ASCII}/u.test(c) ? (c === " " ? .30 : .57) : .98), 0);
const canvas = {
  font:"10px sans-serif",
  measureText(text) { return {width:glyphs(text) * Number(this.font.match(/([\d.]+)px/)?.[1] ?? 10)}; },
};
let resize;
globalThis.ResizeObserver = class {
  constructor(callback) { this.resized = width=>callback([{contentRect:{width}}]); }
  observe() { resize=this.resized; }
  disconnect() { resize=undefined; }
};
globalThis.document = {createElement:tag=>{
  assert.equal(tag, "canvas");
  return {getContext:() => canvas};
}};
globalThis.window = {getComputedStyle:n=>({fontWeight:n.type === "b" ? "700" : "400", fontSize:"10px", fontFamily:"sans-serif"})};
const make = (amounts, name=i=>`示${i+1}`) => amounts.map((amount,i)=>({id:`s${i}`, label:name(i), amount, color:`#${(i+256).toString(16).padStart(6,"0")}`}));
const props = reactive({sectors:make([301, 193, ...Array(30).fill(10)]), metric:"expense", total:"¥246,801.35", currency:undefined});
const root = node("#root");
const app = renderer.createApp({render:()=>h(Ring, {...props, onToggle:()=>{props.metric=props.metric === "expense" ? "income" : "expense";}})});
app.mount(root);
await nextTick();
const descend = n=>[n, ...n.children.flatMap(descend)];
const all = ()=>descend(root);
const classes = (n,key)=>String(n.props.class).split(/\s+/).includes(key);
const findClass = cls=>all().find(n=>classes(n,cls));
const text = n => descend(n).filter(c=>c.type!=="#comment").map(c=>c.text).join("");
const disc = () => findClass("donut");
const center = () => findClass("ring-center");
const diameter = () => parseFloat(disc().parent.props.style["--ring-diameter"] ?? disc().parent.props.style["--diameter"]);
const within = (x,y,eps=.1) => assert.ok(Math.abs(x-y)<=eps, `${x} is not within ${eps} of ${y}`);
async function size(width) { resize(width); await nextTick(); }

assert.ok(id in center().props, "test mounts the real scoped component");
within(diameter(), 185);
assert.match(css, /\.ring-center\[data-v-ring-fixture\][^}]*inset:\s*20%[^}]*width:\s*60%[^}]*height:\s*60%/);
assert.match(css, /\.ring-center\[data-v-ring-fixture\][^}]*box-shadow:\s*0 0 0 5px/);
await size(240);
assert.ok(diameter() < 185 && diameter() >= 135, "responsive but not starved by text");
await size(780);
within(diameter(), 185);

const amount = () => center().children.find(n=>n.type === "b");
const amountSize = () => parseFloat(amount().props.style?.fontSize);
const header = () => center().children.find(n=>n.type === "span");
assert.equal(text(amount()), "¥246,801.35");
assert.match(css, /\.ring-center b\[data-v-ring-fixture\][^}]*white-space:\s*nowrap/);
assert.ok(amountSize() > 13 && glyphs(text(amount())) * amountSize() <= 111 * .90);
const wideSize = amountSize();
await size(240);
props.total = "246,801.35";
props.currency = "CNY";
await nextTick();
assert.equal(text(amount()), "246,801.35 CNY", "both amount and currency share one fitted line");
assert.ok(amountSize() < wideSize && glyphs(text(amount())) * amountSize() <= diameter() * .60 * .90);
assert.equal(text(header()), "总支出 ⇄");
function tap(n) {
  for (let target=n; target; target=target.parent) target.props.onClick?.({target:n, currentTarget:target});
}
tap(amount());
await nextTick();
assert.equal(text(header()), "总收入 ⇄");
assert.match(center().props["aria-label"], /246,801\.35 CNY，切换为支出/);
tap(center()); // padding / blank inner circle uses the same native button
await nextTick();
assert.equal(text(header()), "总支出 ⇄");
const annotations = () => all().filter(n=>classes(n, "ring-annotation"));
const leaders = () => all().filter(n=>n.type === "polyline");
const parts = n => n.children.filter(c=>c.type === "span").map(text);
const gradient = () => disc().props.style.background;
const byAmount = () => [...props.sectors].filter(x=>x.amount>0).sort((a,b)=>b.amount-a.amount);
function geometry(width) {
  const r = diameter() / 2, height = parseFloat(disc().parent.props.style.height);
  const cx = width / 2, cy = height / 2, rows = annotations(), traces = leaders();
  const ranked = byAmount(), sum = ranked.reduce((n,row)=>n + row.amount, 0);
  let used = 0;
  const angles = new Map();
  const stops = [...gradient().matchAll(/(#[a-f0-9]{6}) ([\d.e-]+)% ([\d.e-]+)%/gi)];
  assert.equal(stops.length, ranked.length, "every positive sector including the thinnest is drawn");
  for (const [i,row] of ranked.entries()) {
    const start = used; used += row.amount;
    const [,color,from,to] = stops[i];
    assert.equal(color, row.color);
    assert.ok(+to > +from);
    within(+from, start / sum * 100, 1e-10);
    within(+to, used / sum * 100, 1e-10);
    if (i) assert.equal(from, stops[i-1][3], "sector boundaries are seamless");
    angles.set(color, (start + used) / sum * Math.PI);
  }
  assert.equal(rows.length, traces.length);
  const boxes = rows.map(row=>{
    const x = parseFloat(row.props.style.left), y = parseFloat(row.props.style.top);
    const labels = parts(row);
    const w = Math.max(...labels.map(s=>glyphs(s)*10));
    return [row.props["data-side"] === "left" ? x-w : x, y,
      row.props["data-side"] === "left" ? x : x+w, y+labels.length*11];
  });
  for (const [i, [x1,y1,x2,y2]] of boxes.entries()) {
    assert.ok(x1 >= 0 && y1 >= 0 && x2 <= width && y2 <= height, "the full label fits");
    assert.ok(Math.hypot(Math.max(x1-cx, cx-x2, 0), Math.max(y1-cy, cy-y2, 0)) > r, "outer labels do not overlap the ring");
    for (const [a,b,c,d] of boxes.slice(0,i)) assert.ok(x2 <= a || x1 >= c || y2 <= b || y1 >= d, "label rectangles don't overlap");
  }
  const points = traces.map((line,i)=>{
    const p = line.props.points.split(" ").map(s=>s.split(",").map(Number));
    const theta = angles.get(line.props.stroke);
    within(p[0][0], cx + Math.sin(theta)*r);
    within(p[0][1], cy - Math.cos(theta)*r);
    const lead = Math.hypot(p[1][0]-p[0][0], p[1][1]-p[0][1]);
    assert.ok(lead >= 3 && lead <= 9, "short radial start");
    within(p[1][0]-p[0][0], Math.sin(theta)*lead);
    within(p[1][1]-p[0][1], -Math.cos(theta)*lead);
    assert.equal(p.at(-1)[1], p.at(-2)[1], "horizontal tail");
    assert.ok(Math.abs(p.at(-1)[0]-p.at(-2)[0]) <= 9);
    assert.ok(Math.hypot(p.at(-1)[0]-p[0][0], p.at(-1)[1]-p[0][1]) < 65, "routing stays near the sector");
    const row = rows[i], end = p.at(-1);
    within(end[1], parseFloat(row.props.style.top) + parts(row).length*11/2);
    assert.ok(Math.abs(end[0]-parseFloat(row.props.style.left)) <= 5, "line ends next to its label");
    assert.ok(text(row).includes(ranked.find(s=>s.color === line.props.stroke).label));
    return p;
  });
  function distanceToLine(p,a,b) {
    const vx = b[0]-a[0], vy = b[1]-a[1];
    const t = Math.max(0, Math.min(1, ((p[0]-a[0])*vx+(p[1]-a[1])*vy)/(vx*vx+vy*vy) || 0));
    return Math.hypot(p[0]-a[0]-t*vx,p[1]-a[1]-t*vy);
  }
  for (const [i,p] of points.entries()) for (const [j,b] of p.slice(1).entries()) {
    const a = p[j], segmentLength = Math.hypot(a[0]-b[0], a[1]-b[1]);
    assert.ok(distanceToLine([cx,cy],a,b) >= r-.05, "leader remains outside the disc");
    // Sub-pixel probes independently check the computed line/label clearances.
    for (let step=0; step<=segmentLength*4; step++) {
      const t=step/(segmentLength*4 || 1), x=a[0]+(b[0]-a[0])*t, y=a[1]+(b[1]-a[1])*t;
      assert.ok(x>=0 && y>=0 && x<=width && y<=height, "leader stays within the chart");
      assert.ok(boxes.every(([x1,y1,x2,y2])=>x<x1 || x>x2 || y<y1 || y>y2), "no leader touches any label");
      for (const q of points.slice(0,i)) for (const [k,end] of q.slice(1).entries()) {
        assert.ok(distanceToLine([x,y],q[k],end) > .25, "leaders do not cross one another");
      }
    }
  }
  return rows.length;
}

await size(337);
const dense = [...props.sectors];
props.sectors = [dense[2], ...dense.slice(0,2), ...dense.slice(3), ...make([0,-10],i=>`不画${i}`).map(s=>({...s,id:`z${s.id}`}))];
await nextTick();
const visible = geometry(337);
assert.ok(visible >= 12 && visible < dense.length, `layout should place a useful subset, got ${visible}`);
assert.deepEqual(annotations().slice(0,2).map(parts), [["37.91%","示1"],["24.31%","示2"]]);
assert.ok(annotations().slice(2).every(n=>parts(n).length === 1 && /^示\d+ 1\.26%$/.test(text(n))));
assert.ok(new Set(annotations().filter(n=>n.props["data-side"]==="left").map(n=>n.props.style.left)).size>=3, "labels do not share a fixed rail");

props.sectors = make([350,216,162,135,64,43,30]);
await nextTick();
assert.equal(geometry(337), 7);
assert.deepEqual(annotations().slice(0,4).map(n=>parts(n)[0]), ["35%","21.6%","16.2%","13.5%"]);
assert.deepEqual(annotations().slice(4).map(text), ["示5 6.4%","示6 4.3%","示7 3%"]);

const long = "测试宽屏完整分类名".repeat(3);
props.sectors = make([350,216,162,135,64,43,30,.00001],i=>i===0 ? long : `示${i+1}`);
await size(240);
assert.ok(geometry(240) >= 3);
assert.ok(!annotations().some(n=>text(n).includes(long)), "only the cramped annotation is omitted, not its sector");
await size(780);
geometry(780);
assert.ok(annotations().some(n=>text(n).includes(long)), "full name is restored when it fits");

props.sectors = make([0,-5]);
await nextTick();
assert.equal(annotations().length + leaders().length, 0);
assert.doesNotMatch(gradient(), /NaN|conic-gradient/);
props.sectors = make([0,4]);
await nextTick();
assert.equal(geometry(780), 1);
assert.deepEqual(parts(annotations()[0]), ["100%","示2"]);
assert.match(css, /\.ring-annotation\[data-v-ring-fixture\][^}]*font-size:\s*10px/);
assert.match(css, /\.ring-leaders\[data-v-ring-fixture\][^}]*pointer-events:\s*none/);
app.unmount();
assert.equal(resize, undefined);
console.log(`Category ring: dimensions, center fitting/toggle, ${visible}/${dense.length} local labels with all sectors, narrow/wide, long/zero/single passed`);
