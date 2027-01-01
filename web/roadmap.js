"use strict";

const $ = selector => document.querySelector(selector);
const results = $("#results");
const details = $("#details");
const content = $("#content");
const preview = $("#preview");
const jump = $("#jump");
const filters = ["release", "area", "type", "status", "agent"];
const stages = ["Planned", "Developing", "Testing", "Review", "Blocked", "Held", "Merged", "Live", "Closed"];
const fields = {
  id: "ID", title: "Item", status: "Status", area: "Area", type: "Type",
  targets: "Release", agents: "Agent", eta: "ETA", progress: "Progress", updated: "Updated",
};
const order = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const shortDate = new Intl.DateTimeFormat("en-AU", { dateStyle: "medium" });
const dateTime = new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeStyle: "short" });
const unknown = "Not recorded";
const unassigned = "unassigned";

let rows = [];
let byId = new Map();
let releases = new Map();
let snapshot;
let lastData;
let failed = false;
let selected = null;
let restoreOpener;
let state = readState();
let columns = [];
const collapsed = new Set();
let collapseNew = false;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function button(label, className, key, click) {
  const node = element("button", className, label);
  node.dataset.key = key;
  node.onclick = click;
  return node;
}

function external(url, label) {
  if (!/^https:\/\/github\.com\/Nado306\/paydirt\/(?:issues\/\d+|pull\/\d+|releases\/tag\/v\d+\.\d+\.\d+)$/.test(url)) return null;
  const link = element("a", "external", label + " · private ↗");
  link.title = "Requires access to the private game repository";
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.dataset.key = url;
  return link;
}

function media(path) {
  return typeof path === "string" && /^\/roadmap\/media\/[\w./-]+$/.test(path) && !path.includes("..");
}

// Only use an unambiguous one-to-one PR as the cover for an issue.
// Shared PRs and multiple samples are shown individually in issue details.
function cover(row) {
  if (row.kind === "pr") return sample(row);
  if (row.related.length !== 1) return null;
  const pr = byId.get(row.related[0]);
  if (pr?.kind !== "pr" || pr.related.length !== 1 || pr.related[0] !== row.id) return null;
  return sample(pr, row.id);
}

function sample(row, owner = row.id) {
  if (!media(row.image?.thumb) || !media(row.image?.full)) return null;
  const open = button("", "sample", "sample-" + owner, () => {
    $("#caption").textContent = identifier(row) + " · " + row.title;
    const image = $("#preview img");
    image.alt = "Sample for " + row.title;
    image.src = row.image.full;
    preview.showModal();
  });
  open.title = "Enlarge sample from " + identifier(row) + " · " + row.title;
  open.setAttribute("aria-label", open.title);
  const image = element("img");
  image.alt = "";
  image.loading = "lazy";
  image.src = row.image.thumb;
  image.onerror = () => open.hidden = true;
  open.append(image);
  return open;
}

function date(value, format = shortDate) {
  return value && Number.isFinite(Date.parse(value)) ? format.format(new Date(value)) : unknown;
}

function identifier(row) {
  return (row.kind === "pr" ? "PR #" : "Issue #") + row.id;
}

function stageLabel(value) {
  const label = element("span", "status", value);
  label.dataset.stage = value;
  return label;
}

function commitmentLabel(value) {
  if (value !== "Commitment" && value !== "Candidate") return null;
  const label = element("span", "commitment", value);
  label.dataset.commitment = value;
  return label;
}

function progress(value) {
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value + "%" : unknown;
}

function readState() {
  const query = new URLSearchParams(location.search);
  const get = key => query.get(key) || "";
  return {
    view: ["kanban", "tracker"].includes(get("view")) ? get("view") : "releases",
    q: get("q"),
    ...Object.fromEntries(filters.map(key => [key, get(key)])),
    sort: Object.hasOwn(fields, get("sort")) ? get("sort") : "updated",
    order: get("order") === "asc" ? "asc" : "desc",
    item: /^\d+$/.test(get("item")) ? Number(get("item")) : null,
    column: get("column"),
  };
}

function url(changes = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...state, ...changes })) {
    if (value && !(key === "sort" && value === "updated") && !(key === "order" && value === "desc")) {
      query.set(key, value);
    }
  }
  return location.pathname + "?" + query;
}

function store(push = false) {
  history[push ? "pushState" : "replaceState"](null, "", url());
  for (const tab of document.querySelectorAll("nav a")) {
    const view = tab.dataset.view;
    tab.href = url({ view, column: "", item: null });
    if (view === state.view) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }
}

function options(select, entries, placeholder, selectedValue) {
  const nodes = placeholder ? [new Option(placeholder, "")] : [];
  for (const [value, name] of entries) nodes.push(new Option(name, value));
  // Keep a shared filter visible even when its last match disappears.
  if (selectedValue && !entries.has(selectedValue)) nodes.push(new Option(selectedValue, selectedValue));
  select.replaceChildren(...nodes);
  select.value = selectedValue || "";
}

function prepare(data) {
  const current = data.releases.find(release => release.status === "Live");
  releases = new Map(data.releases.map(release => {
    const edition = release.id === "next" ? "Next release" :
      release.id === "following" ? "Following" :
      release === current ? "Current" :
      release.id === unassigned ? "" : "Archive";
    return [release.id, { ...release, edition }];
  }));
  for (const item of data.items) {
    for (const id of item.releases) {
      if (!releases.has(id)) releases.set(id, { id, name: id, status: unknown });
    }
  }
  if (!releases.has(unassigned)) {
    releases.set(unassigned, { id: unassigned, name: "Unassigned", status: "No target",
      summary: "Work without a release target." });
  }
  rows = data.items.map(item => ({
    ...item, area: item.area || unknown, type: item.type || unknown, status: item.status || unknown,
    release: item.releases.length ? item.releases : [unassigned],
  }));
  byId = new Map(rows.map(row => [row.id, row]));
  for (const row of rows) {
    row.targets = row.release.map(id => releases.get(id).name).join(", ");
    const linked = row.related.map(id => byId.get(id)).filter(other => other?.kind === "pr");
    row.agent = [...new Set([row.model, ...linked.map(other => other.model)].filter(Boolean))];
    if (!row.agent.length || linked.some(other => !other.model)) row.agent.push(unknown);
    row.agents = row.agent.join(", ");
    row.search = [identifier(row), row.title, row.summary, row.area, row.type, row.status, row.commitment,
      row.targets, row.agents, row.eta, ...row.related.map(id => "#" + id)].join(" ").toLowerCase();
  }
}

function populateFilters() {
  $("#q").value = state.q;
  options($("#release"), new Map([...releases].map(([id, r]) => [id, r.name])), "All releases", state.release);
  for (const key of filters.slice(1)) {
    const values = new Set(rows.flatMap(row => row[key]));
    const sorted = [...values].sort(order.compare);
    const choices = key === "status" ? [...stages, ...sorted.filter(s => !stages.includes(s))] : sorted;
    const select = $("#" + key);
    options(select, new Map(choices.map(v => [v, v])), select.options[0].text, state[key]);
  }
}

function matches(row, words) {
  return words.every(word => row.search.includes(word)) && filters.every(key => {
    if (!state[key]) return true;
    const value = row[key];
    return Array.isArray(value) ? value.includes(state[key]) : value === state[key];
  });
}

function card(row, column) {
  const article = element("article", "card");
  const open = button("", "open", column + "-" + row.id, () => showItem(row.id));
  const meta = element("span", "meta");
  const badges = element("span", "badges");
  const badge = commitmentLabel(row.commitment);
  if (badge) badges.append(badge);
  badges.append(stageLabel(row.status));
  meta.append(element("span", "ref", identifier(row)), badges);
  open.append(meta, element("span", "title", row.title));
  const sub = [state.view === "kanban" ? row.area : row.type];
  if (row.eta) sub.push("ETA " + row.eta);
  if (row.progress != null) sub.push(progress(row.progress));
  sub.push(date(row.updated));
  open.append(element("span", "sub", sub.join("  ·  ")));
  article.append(open);
  const thumb = cover(row);
  if (thumb) article.append(thumb);
  return article;
}

function tally(items) {
  const prs = items.filter(row => row.kind === "pr");
  const done = prs.filter(row => ["Merged", "Live"].includes(row.status)).length;
  const committed = items.filter(row => row.commitment === "Commitment").length;
  const candidates = items.filter(row => row.commitment === "Candidate").length;
  const box = element("div", "tally");
  const line = element("div", "line");
  line.append(element("span", "", count(items.length)),
    element("span", "", prs.length ? done + " / " + prs.length + " PRs merged or live" : "No PR data"));
  box.append(line);
  if (committed || candidates) {
    const split = element("div", "line plan-split");
    split.append(
      element("span", "", committed + " committed"),
      element("span", "", candidates + (candidates === 1 ? " candidate" : " candidates")),
    );
    box.append(split);
  }
  if (prs.length) {
    const meter = element("progress");
    meter.max = prs.length;
    meter.value = done;
    meter.setAttribute("aria-label", "Merged or live PRs");
    box.append(meter);
  }
  return box;
}

function releaseHeader(release, items, index) {
  const head = element("div", "release-head");
  const banner = button("", "banner", "release-" + release.id, () => showInfo(release.id));
  const scene = element("img");
  scene.src = "/roadmap/assets/prints/" + ["road", "river", "dusk", "ford"][index % 4] + ".jpg";
  scene.alt = "";
  scene.loading = "lazy";
  const line = element("span", "line");
  const edition = release.edition ? release.edition + " · " + release.status : release.status;
  line.append(element("span", "edition", edition), element("span", "", release.date ? date(release.date) : "No date yet"));
  const title = element("span", "version", release.name);
  banner.append(scene, line, title, element("span", "summary", release.summary || "No summary available."));
  banner.setAttribute("aria-label", "Release details for " + release.name);
  const heading = element("h2");
  heading.append(banner);
  head.append(heading, tally(items));
  const label = release.id === "next" ? "Release plan" : release.id === "following" ? "Fleet plan" :
    release.status === "Tag only" ? "Git tag" : "Release notes";
  const link = external(release.url, label);
  if (link) head.append(link);
  return head;
}

function areaGroup(id, area, items) {
  const key = JSON.stringify([id, area]);
  const group = element("section", "group");
  const list = element("div", "cards");
  const toggle = button("", "toggle", key, () => {
    if (collapsed.has(key)) collapsed.delete(key);
    else collapsed.add(key);
    display();
  });
  toggle.append(element("span", "", area), element("span", "number", items.length));
  function display() {
    list.hidden = collapsed.has(key);
    toggle.setAttribute("aria-expanded", String(!list.hidden));
    if (!list.hidden && !list.childElementCount) list.append(...items.map(row => card(row, id)));
  }
  if (collapseNew) collapsed.add(key);
  display();
  group.append(toggle, list);
  return group;
}

function groupBy(items, field) {
  const groups = new Map();
  for (const row of items) {
    for (const value of [].concat(row[field])) {
      if (!groups.has(value)) groups.set(value, []);
      groups.get(value).push(row);
    }
  }
  return groups;
}

function board(items, filtering) {
  const isRelease = state.view === "releases";
  const groups = groupBy(items, isRelease ? "release" : "status");
  const ids = isRelease ? [...releases.keys()].filter(id =>
    (!state.release || state.release === id) && (!filtering || groups.has(id))) :
    [...new Set([...stages, ...groups.keys()])];
  const entries = new Map();
  const fragment = document.createDocumentFragment();
  for (const id of ids) {
    const list = groups.get(id) || [];
    const release = isRelease ? releases.get(id) : null;
    const name = release ? release.name : id;
    const column = element("section", "column");
    column.dataset.column = id;
    column.setAttribute("aria-label", name);
    const body = element("div", "stack");
    body.tabIndex = 0;
    body.setAttribute("role", "region");
    body.setAttribute("aria-label", name + " items");
    body.dataset.key = "stack-" + id;
    if (release) {
      column.append(releaseHeader(release, list, [...releases.keys()].indexOf(id)));
      const areas = [...groupBy(list, "area")].sort(([a], [b]) =>
        id === "following"
          ? Number(b === "Utes & machinery") - Number(a === "Utes & machinery") || order.compare(a, b)
          : order.compare(a, b));
      for (const [area, members] of areas) body.append(areaGroup(id, area, members));
    } else {
      const head = element("h2", "stage");
      head.append(stageLabel(id), element("span", "number", list.length));
      column.append(head);
      body.append(...list.map(row => card(row, id)));
    }
    if (!list.length) {
      body.append(element("p", "empty", release ? "No reviewed entries for this release." : "No items in this stage."));
      if (id === "next" && ids.includes(unassigned) && groups.has(unassigned)) {
        body.append(button("Browse unassigned work →", "browse", "browse", () => goTo(unassigned, true)));
      }
    }
    column.append(body);
    fragment.append(column);
    entries.set(id, name + " (" + list.length + ")");
  }
  results.append(fragment);
  columns = [...results.children];
  options(jump, entries, isRelease ? "Jump to release" : "Jump to stage", "");
  $("#navigation").hidden = ids.length < 2;
  $("#groups").hidden = !isRelease || !items.length;
  collapseNew = false;
}

function tracker(items) {
  const table = element("table");
  const head = table.createTHead().insertRow();
  for (const [key, label] of Object.entries(fields)) {
    const cell = element("th");
    cell.scope = "col";
    const active = state.sort === key;
    if (active) cell.setAttribute("aria-sort", state.order === "asc" ? "ascending" : "descending");
    const sort = button(label, "", "sort-" + key, () => {
      state.order = active && state.order === "asc" ? "desc" : "asc";
      state.sort = key;
      store();
      render(true);
      results.scrollTop = 0;
    });
    if (active) sort.append(element("span", "", state.order === "asc" ? " ↑" : " ↓"));
    cell.append(sort);
    head.append(cell);
  }
  const body = table.createTBody();
  const direction = state.order === "asc" ? 1 : -1;
  items.sort((a, b) => {
    const x = a[state.sort], y = b[state.sort];
    if (x == null || y == null) return Number(x == null) - Number(y == null);
    return direction * order.compare(x, y) || b.id - a.id;
  });
  for (const row of items) {
    const tr = body.insertRow();
    const link = button(row.title, "item-link", "item-" + row.id, () => showItem(row.id));
    tr.insertCell().textContent = identifier(row);
    const title = tr.insertCell();
    const thumb = cover(row);
    if (thumb) title.append(thumb);
    title.append(link);
    const statusCell = tr.insertCell();
    const badges = element("span", "badges");
    badges.append(stageLabel(row.status));
    const badge = commitmentLabel(row.commitment);
    if (badge) badges.append(badge);
    statusCell.append(badges);
    for (const value of [row.area, row.type, row.targets, row.agents, row.eta, progress(row.progress), date(row.updated)]) {
      tr.insertCell().textContent = value || unknown;
    }
  }
  results.append(table);
}

function count(number) {
  return number.toLocaleString("en") + (number === 1 ? " item" : " items");
}

function preserveFocus(root) {
  const active = document.activeElement;
  if (!root.contains(active) || !active.dataset.key) return () => {};
  const column = active.closest(".column")?.dataset.column;
  return () => {
    const target = [...root.querySelectorAll("[data-key]")].find(node =>
      node.dataset.key === active.dataset.key && node.closest(".column")?.dataset.column === column);
    (target || root).focus({ preventScroll: true });
  };
}

function render(preserve = false) {
  const focus = preserveFocus(results);
  const positions = new Map(columns.map(column => [column.dataset.column, column.lastElementChild.scrollTop]));
  const { scrollTop, scrollLeft } = results;
  const words = state.q.trim().toLowerCase().split(/\s+/);
  const items = rows.filter(row => matches(row, words));
  const active = filters.filter(key => state[key]);
  $("#open-filters span").textContent = active.length ? "Filters (" + active.length + ")" : "Filters";
  $("#clear").disabled = !active.length && !state.q;
  $("#total").textContent = count(items.length);
  $("#groups").hidden = true;
  $("#navigation").hidden = true;
  results.className = state.view;
  results.replaceChildren();
  columns = [];
  if (state.view === "tracker") tracker(items);
  else board(items, !!state.q.trim() || active.some(key => key !== "release"));
  if (!items.length && !columns.length) {
    results.append(element("p", "empty", active.length || state.q ? "No matches. Try clearing your filters." : "No items yet."));
  }
  results.scrollTop = preserve ? scrollTop : 0;
  results.scrollLeft = preserve ? scrollLeft : 0;
  if (preserve) {
    for (const column of columns) column.lastElementChild.scrollTop = positions.get(column.dataset.column) || 0;
  }
  if (!preserve) {
    if (state.column) goTo(state.column);
    else if (state.view === "kanban" && (active.length || state.q)) {
      // A filter can leave all the visible stages empty on a narrow screen.
      const first = columns.find(column => column.querySelector(".card"));
      if (state.status || first) goTo(state.status || first.dataset.column);
    }
  }
  updateArrows();
  focus();
}

function updateArrows() {
  $("#previous").disabled = results.scrollLeft < 2;
  $("#next").disabled = results.scrollLeft + results.clientWidth >= results.scrollWidth - 2;
}

function goTo(id, focus = false) {
  const target = columns.find(column => column.dataset.column === id);
  if (!target) return;
  results.scrollLeft = target.offsetLeft - columns[0].offsetLeft;
  if (focus) target.lastElementChild.focus({ preventScroll: true });
  state.column = id;
  jump.value = "";
  updateArrows();
  store();
}

function step(direction) {
  const edge = columns[0].offsetLeft + results.scrollLeft;
  const ordered = direction < 0 ? [...columns].reverse() : columns;
  const target = ordered.find(column => (column.offsetLeft - edge) * direction > 2);
  if (target) goTo(target.dataset.column);
}

function fact(list, label, value) {
  const entry = element("div");
  entry.append(element("dt", "", label), element("dd", "", value || unknown));
  list.append(entry);
}

function itemDetails(row) {
  const meta = element("div", "meta");
  meta.append(stageLabel(row.status));
  const badge = commitmentLabel(row.commitment);
  if (badge) meta.append(badge);
  meta.append(element("span", "", row.area + "  ·  " + row.type));
  content.append(meta, element("p", "description", row.summary || "No summary available."));
  const thumb = sample(row);
  if (thumb) content.append(thumb);
  const facts = element("dl");
  fact(facts, "Release target", row.targets);
  if (row.commitment) {
    fact(facts, "Plan status", row.commitment === "Commitment" ? "Committed to release" : "Candidate (not yet committed)");
  }
  fact(facts, "ETA", row.eta);
  fact(facts, "Progress", progress(row.progress));
  fact(facts, "Updated", date(row.updated, dateTime));
  fact(facts, "Agent model", row.agents);
  content.append(facts);
  const github = external(row.url, "View " + identifier(row) + " on GitHub");
  if (github) content.append(github);

  content.append(element("h3", "", "Related issues and PRs"));
  if (!row.related.length) content.append(element("p", "empty", "No public links recorded."));
  for (const id of row.related) {
    const other = byId.get(id);
    if (!other) {
      content.append(element("p", "", "#" + id + " · Details unavailable"));
      continue;
    }
    const block = element("div", "related");
    const open = button(identifier(other) + " · " + other.title, "item-link", "related-" + id, () => showItem(id));
    const line = [other.status, other.targets, "ETA " + (other.eta || unknown)];
    if (other.kind === "pr") line.push("Agent " + other.agents);
    block.append(open, element("p", "sub", line.join("  ·  ")));
    const link = external(other.url, "GitHub");
    if (link) block.append(link);
    content.append(block);
    if (row.kind === "issue" && other.kind === "pr" && other.related.includes(row.id)) {
      const linkedSample = sample(other);
      if (linkedSample) content.append(linkedSample);
    }
  }
}

function syncInfo() {
  const facts = element("dl");
  fact(facts, "Public feed prepared", date(snapshot?.synced, dateTime));
  fact(facts, "Last successful check", date(lastCheck, dateTime));
  content.append(facts);
  if (failed) content.append(element("p", "warning", "Public update failed. Retrying automatically."));
  if (snapshot?.error) content.append(element("p", "warning", snapshot.error));
  content.append(element("p", "", "Only reviewed entries appear here. Counts and bars cover those entries. Merged work is live only after a confirmed release. GitHub links require private repository access. This page checks for updates every 15 seconds."));
}

function renderDetails(preserve = false) {
  if (!details.open) restoreOpener = preserveFocus(results);
  const focus = preserveFocus(content);
  const top = content.scrollTop;
  const row = byId.get(state.item);
  const release = releases.get(selected);
  $("#copy").hidden = !state.item;
  $("#context").textContent = state.item ? (row ? identifier(row) : "#" + state.item) :
    release ? release.status : "Public roadmap";
  const title = state.item ? row?.title || "Item unavailable" : release?.name || "Data freshness";
  const heading = element("h2", "", title);
  heading.id = "heading";
  content.replaceChildren(heading);
  if (state.item) {
    if (row) itemDetails(row);
    else content.append(element("p", "", "This item is absent from the current snapshot."));
  } else if (release) {
    content.append(element("p", "sub", date(release.date)),
      element("p", "description", release.summary || "No summary available."),
      tally(rows.filter(item => item.release.includes(release.id))));
    const link = external(release.url, "View on GitHub");
    if (link) content.append(link);
  } else syncInfo();
  if (!details.open) details.showModal();
  content.scrollTop = preserve ? top : 0;
  if (preserve) focus();
  else $("#details .close").focus();
}

function showInfo(id = null) {
  selected = id;
  renderDetails();
}

function showItem(id) {
  state.item = id;
  store(true);
  showInfo();
}

details.onclose = () => {
  selected = null;
  restoreOpener?.();
  restoreOpener = null;
  if (state.item) {
    state.item = null;
    store();
  }
};

$("#copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    $("#copy").textContent = "Link copied";
  } catch {
    $("#copy").textContent = "Copy the address bar";
  }
  setTimeout(() => $("#copy").textContent = "Copy link", 2000);
};

$("#sync").onclick = () => showInfo();
$("#previous").onclick = () => step(-1);
$("#next").onclick = () => step(1);
jump.onchange = () => goTo(jump.value, true);
results.onscroll = updateArrows;
window.addEventListener("resize", updateArrows);
$("#expand").onclick = () => {
  collapsed.clear();
  render(true);
};
$("#collapse").onclick = () => {
  collapseNew = true;
  render(true);
};

function changeFilters() {
  for (const key of ["q", ...filters]) state[key] = $("#" + key).value;
  state.column = "";
  store();
  render();
}

$("#q").oninput = changeFilters;
for (const key of filters) $("#" + key).onchange = changeFilters;
$("#clear").onclick = () => {
  for (const key of ["q", ...filters]) $("#" + key).value = "";
  changeFilters();
  $("#q").focus();
};

const filterDialog = $("#filter-dialog");
$("#open-filters").onclick = () => {
  filterDialog.querySelector("form").before($("#filters"));
  filterDialog.showModal();
};
filterDialog.onclose = () => $("#clear").before($("#filters"));

for (const tab of document.querySelectorAll("nav a")) {
  tab.onclick = event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    state.view = tab.dataset.view;
    state.column = "";
    store(true);
    render();
  };
}

window.onpopstate = () => {
  state = readState();
  store();
  populateFilters();
  if (preview.open) preview.close();
  if (details.open && !state.item) details.close();
  if (snapshot) {
    render();
    if (state.item) showInfo();
  }
};

let lastCheck = null;
function freshness() {
  $("#sync").classList.toggle("warning", failed);
  $("#sync span").textContent = failed ? "Update failed" : "Updated " + date(snapshot?.updated);
  $("#sync").title = "Last public update · " + date(snapshot?.updated, dateTime);
}

async function refresh() {
  try {
    const response = await fetch("/roadmap/data.json?v=" + Math.floor(Date.now() / 15000), { cache: "no-cache", signal: AbortSignal.timeout(9000) });
    if (!response.ok) throw new Error("Public snapshot unavailable");
    const data = await response.json();
    if (!Array.isArray(data.items) || !data.items.length || !Array.isArray(data.releases) || !data.releases.length) throw new Error("Incomplete snapshot");
    lastCheck = Date.now();
    const fingerprint = JSON.stringify([data.releases, data.items]);
    const changed = lastData !== fingerprint;
    if (changed) {
      prepare(data);
      populateFilters();
      render(!!snapshot);
      lastData = fingerprint;
    }
    snapshot = data;
    failed = false;
    if (changed && state.item && !details.open) showInfo();
    else if (details.open && (changed || (!state.item && !selected))) renderDetails(true);
  } catch {
    failed = true;
    if (!snapshot) results.replaceChildren(element("p", "empty", "Cannot load the public roadmap. Retrying automatically…"));
    if (details.open && !state.item && !selected) renderDetails(true);
  }
  freshness();
}

store();
refresh();
setInterval(refresh, 15000);
