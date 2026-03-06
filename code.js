// ─────────────────────────────────────────────────────────────
//  Table Builder — code.js
// ─────────────────────────────────────────────────────────────

figma.showUI(__html__, { width: 800, height: 600, title: "Table Builder" });

var STORAGE_KEY_COMP = "tb_componentKey";
var STORAGE_KEY_DATA = "tb_appdata_v1";

var LAYER_VALUE    = "Value";
var LAYER_SUBVALUE = "Subvalue";
var PROP_SHOW_SUB  = "Show Subvalue";
var PROP_TYPE      = "Type";
var PROP_VARIANT   = "Variant";

var TYPE_TITLE  = "Title";
var TYPE_BODY   = "Body";
var TYPE_FOOTER = "Footer";

var VAR_DEFAULT  = "Default";
var VAR_VALUES   = "Values";
var VAR_SLOT     = "Slot";
var VAR_CHECKBOX = "Checkbox";
var VAR_NUMBER   = "Number";
var VAR_TEXT     = "Text";

// ── storage ───────────────────────────────────────────────────
async function storageGet(key) {
  try { return await figma.clientStorage.getAsync(key); } catch(e) { return null; }
}
async function storageSet(key, value) {
  try { await figma.clientStorage.setAsync(key, value); } catch(e) {}
}

// ── component resolution ──────────────────────────────────────
async function resolveComponentSet(nameHint) {
  var savedKey = await storageGet(STORAGE_KEY_COMP);
  if (savedKey) {
    try {
      var imp = await figma.importComponentByKeyAsync(savedKey);
      if (imp) {
        var par = imp.parent;
        if (par && par.type === "COMPONENT_SET") return par;
        if (imp.type === "COMPONENT") return imp;
      }
    } catch(e) {
      await storageSet(STORAGE_KEY_COMP, null);
    }
  }
  var name = nameHint || "Table-cell";
  var sets = figma.currentPage.findAllWithCriteria({ types: ["COMPONENT_SET"] });
  for (var i = 0; i < sets.length; i++) {
    if (sets[i].name === name) {
      if (sets[i].children && sets[i].children.length) {
        await storageSet(STORAGE_KEY_COMP, sets[i].children[0].key);
      }
      return sets[i];
    }
  }
  return null;
}

function scanCurrentPage() {
  var sets = figma.currentPage.findAllWithCriteria({ types: ["COMPONENT_SET"] });
  var list = sets.map(function(s) {
    return { name: s.name, id: s.id, key: s.children && s.children.length ? s.children[0].key : null };
  });
  figma.ui.postMessage({ type: "componentList", list: list });
}

async function selectComponent(key, name) {
  await storageSet(STORAGE_KEY_COMP, key);
  figma.ui.postMessage({ type: "componentSelected", name: name, key: key });
}

async function checkSavedComponent() {
  var savedKey = await storageGet(STORAGE_KEY_COMP);
  if (!savedKey) { figma.ui.postMessage({ type: "componentStatus", found: false, name: null }); return; }
  try {
    var imp = await figma.importComponentByKeyAsync(savedKey);
    if (imp) {
      var setName = imp.parent && imp.parent.type === "COMPONENT_SET" ? imp.parent.name : imp.name;
      figma.ui.postMessage({ type: "componentStatus", found: true, name: setName, key: savedKey });
    }
  } catch(e) {
    await storageSet(STORAGE_KEY_COMP, null);
    figma.ui.postMessage({ type: "componentStatus", found: false, name: null });
  }
}

// ── font loader ───────────────────────────────────────────────
async function loadFont(node) {
  try {
    var fn = node.fontName;
    if (fn && fn !== figma.mixed) { await figma.loadFontAsync(fn); }
    else { await figma.loadFontAsync({ family: "Inter", style: "Regular" }); }
  } catch(e) {
    await figma.loadFontAsync({ family: "Inter", style: "Regular" });
  }
}

// ── variant resolver ──────────────────────────────────────────
function resolveVariant(componentSet, typeVal, variantVal) {
  if (!componentSet) return null;
  if (componentSet.type === "COMPONENT") return componentSet;
  var children = componentSet.children;
  for (var i = 0; i < children.length; i++) {
    var p = children[i].variantProperties;
    if (p && p[PROP_TYPE] === typeVal && p[PROP_VARIANT] === variantVal) return children[i];
  }
  return null;
}

// ── set text layer ────────────────────────────────────────────
async function setText(instance, layerName, value) {
  var strVal = String(value !== undefined && value !== null ? value : "");
  var nodes = instance.findAll(function(n) { return n.type === "TEXT" && n.name === layerName; });
  if (!nodes.length) nodes = instance.findAll(function(n) { return n.type === "TEXT"; });
  if (!nodes.length) return;
  for (var i = 0; i < nodes.length; i++) {
    try { await loadFont(nodes[i]); nodes[i].characters = strVal; } catch(e) {}
  }
}

// ── set boolean prop ──────────────────────────────────────────
function setBoolProp(instance, propName, value) {
  try {
    var props = instance.componentProperties;
    if (!props) return;
    var keys = Object.keys(props);
    var matchKey = null;
    for (var i = 0; i < keys.length; i++) {
      if (keys[i] === propName || keys[i].indexOf(propName + "#") === 0) {
        matchKey = keys[i]; break;
      }
    }
    if (matchKey) {
      var obj = {}; obj[matchKey] = value;
      instance.setProperties(obj);
    }
  } catch(e) {}
}

// ── auto layout ───────────────────────────────────────────────
function applyAutoLayout(frame, direction, spacing, padding) {
  frame.layoutMode            = direction;
  frame.itemSpacing           = spacing || 0;
  frame.paddingTop            = padding || 0;
  frame.paddingBottom         = padding || 0;
  frame.paddingLeft           = padding || 0;
  frame.paddingRight          = padding || 0;
  frame.primaryAxisSizingMode = "AUTO";
  frame.counterAxisSizingMode = "AUTO";
  frame.primaryAxisAlignItems = "MIN";
  frame.counterAxisAlignItems = "MIN";
  frame.fills                 = [];
  frame.clipsContent          = false;
}

// ── apply column sizing (call AFTER column is inside table) ───
function applyColSizing(colFrame, sizing) {
  var isFill = (sizing || "hug") === "fill";
  colFrame.layoutSizingHorizontal = isFill ? "FILL" : "HUG";
  colFrame.layoutSizingVertical   = "FILL";
  if (isFill) {
    // Force all cells to FILL so column can stretch freely
    var cells = colFrame.children;
    for (var k = 0; k < cells.length; k++) {
      cells[k].layoutSizingHorizontal = "FILL";
    }
  }
}

// ── build one column ──────────────────────────────────────────
async function buildColumn(componentSet, colConfig, rows, options) {
  var label      = colConfig.label;
  var kind       = colConfig.kind;
  var showSub    = colConfig.showSub;
  var footer     = colConfig.footer;
  var showFooter = options.showFooter;
  var rowCount   = options.rowCount;

  var colFrame = figma.createFrame();
  applyAutoLayout(colFrame, "VERTICAL", 0, 0);
  colFrame.name = "Col \u2014 " + label;

  // ── Title ──
  var titleNode = kind === "checkbox"
    ? resolveVariant(componentSet, TYPE_TITLE, VAR_CHECKBOX)
    : resolveVariant(componentSet, TYPE_TITLE, VAR_DEFAULT);
  if (titleNode) {
    var titleInst = titleNode.createInstance();
    colFrame.appendChild(titleInst);
    titleInst.layoutSizingHorizontal = "FILL";
    if (kind !== "checkbox") await setText(titleInst, LAYER_VALUE, label);
  }

  // ── Body rows ──
  var totalRows = Math.max(rowCount, rows ? rows.length : 0);
  for (var r = 0; r < totalRows; r++) {
    var bodyNode;
    if (kind === "slot")         bodyNode = resolveVariant(componentSet, TYPE_BODY, VAR_SLOT);
    else if (kind === "number")  bodyNode = resolveVariant(componentSet, TYPE_BODY, VAR_VALUES);
    else if (kind === "checkbox")bodyNode = resolveVariant(componentSet, TYPE_BODY, VAR_CHECKBOX);
    else                         bodyNode = resolveVariant(componentSet, TYPE_BODY, VAR_DEFAULT);

    if (bodyNode) {
      var bodyInst = bodyNode.createInstance();
      colFrame.appendChild(bodyInst);
      bodyInst.layoutSizingHorizontal = "FILL";

      if (kind !== "slot") {
        var rowData = rows && rows[r] ? rows[r] : null;
        var cellVal = "";
        if (rowData) {
          if (colConfig.typeId && rowData[colConfig.typeId] !== undefined) cellVal = rowData[colConfig.typeId];
          else if (rowData[colConfig.id] !== undefined) cellVal = rowData[colConfig.id];
        }
        await setText(bodyInst, LAYER_VALUE, cellVal);
        setBoolProp(bodyInst, PROP_SHOW_SUB, showSub === true);
        var subVal = "";
        if (rowData && colConfig.subTypeId && rowData[colConfig.subTypeId] !== undefined) {
          subVal = rowData[colConfig.subTypeId];
        }
        await setText(bodyInst, LAYER_SUBVALUE, subVal);
      }
    }
  }

  // ── Footer ──
  if (showFooter && footer !== "hidden") {
    var footerNode = resolveVariant(componentSet, TYPE_FOOTER, footer === "number" ? VAR_NUMBER : VAR_TEXT);
    if (footerNode) {
      var footerInst = footerNode.createInstance();
      colFrame.appendChild(footerInst);
      footerInst.layoutSizingHorizontal = "FILL";
      await setText(footerInst, LAYER_VALUE, footer === "number" ? "0" : "\u2014");
    }
  }

  // ── HUG columns: find widest cell, keep it HUG, rest FILL ──
  // This ensures shorter cells fill to match the widest
  var allCells = colFrame.children;
  for (var ci = 0; ci < allCells.length; ci++) {
    allCells[ci].layoutSizingHorizontal = "HUG";
  }
  var maxW = 0; var maxIdx = 0;
  for (var ci2 = 0; ci2 < allCells.length; ci2++) {
    if (allCells[ci2].width > maxW) { maxW = allCells[ci2].width; maxIdx = ci2; }
  }
  for (var ci3 = 0; ci3 < allCells.length; ci3++) {
    allCells[ci3].layoutSizingHorizontal = (ci3 === maxIdx) ? "HUG" : "FILL";
  }

  return colFrame;
}

// ── build table (new frame) ───────────────────────────────────
async function buildTable(payload) {
  if (payload.layerValue) LAYER_VALUE    = payload.layerValue;
  if (payload.layerSub)   LAYER_SUBVALUE = payload.layerSub;
  if (payload.boolProp)   PROP_SHOW_SUB  = payload.boolProp;

  var componentSet = await resolveComponentSet(payload.componentName);
  if (!componentSet) {
    figma.ui.postMessage({ type: "error", message: "Component not found. Use Settings > Re-scan." });
    return;
  }

  var tableFrame = figma.createFrame();
  figma.currentPage.appendChild(tableFrame);
  applyAutoLayout(tableFrame, "HORIZONTAL", 0, 0);
  tableFrame.name   = payload.tableName || "Table";
  tableFrame.fills  = [];
  // Set FIXED before resize so Figma respects the width
  tableFrame.primaryAxisSizingMode = "FIXED";
  tableFrame.counterAxisSizingMode = "AUTO";
  tableFrame.resize(1440, 100);

  var columns = payload.columns;
  var rows    = payload.rows;
  var options = payload.options;

  for (var i = 0; i < columns.length; i++) {
    var colFrame = await buildColumn(componentSet, columns[i], rows, options);
    tableFrame.appendChild(colFrame);
    applyColSizing(colFrame, columns[i].sizing);
  }

  figma.currentPage.selection = [tableFrame];
  figma.viewport.scrollAndZoomIntoView([tableFrame]);
  figma.ui.postMessage({ type: "success", message: "Table generated!" });
}

// ── sync selection (info only) ────────────────────────────────
function syncSelection() {
  var sel = figma.currentPage.selection;
  if (!sel.length) { figma.ui.postMessage({ type: "selection", data: null }); return; }
  var node = sel[0];
  figma.ui.postMessage({ type: "selection", data: { id: node.id, name: node.name, type: node.type } });
}

// ── walk up to find top-level table frame ─────────────────────
function findTableFrame() {
  var sel = figma.currentPage.selection;
  if (!sel.length) sel = _lastSelection;
  if (!sel.length) return null;
  var node = sel[0];
  // If selected node itself is a top-level frame, return it
  if (node.type === "FRAME" && node.parent && node.parent.type === "PAGE") return node;
  // Walk up — accept any FRAME that sits directly on the page
  var cur = node.parent;
  while (cur && cur.type !== "PAGE") {
    if (cur.type === "FRAME" && cur.parent && cur.parent.type === "PAGE") return cur;
    cur = cur.parent;
  }
  // Fallback: just return the topmost non-page ancestor
  var top = node;
  while (top.parent && top.parent.type !== "PAGE") top = top.parent;
  if (top.type === "FRAME") return top;
  return null;
}

// ── update existing table (sync data only) ────────────────────
async function updateTable(payload) {
  var tableFrame = findTableFrame();
  if (!tableFrame) {
    figma.ui.postMessage({ type: "error", message: "Select the table frame first." });
    return;
  }

  if (payload.layerValue) LAYER_VALUE    = payload.layerValue;
  if (payload.layerSub)   LAYER_SUBVALUE = payload.layerSub;
  if (payload.boolProp)   PROP_SHOW_SUB  = payload.boolProp;

  var componentSet = await resolveComponentSet(payload.componentName);
  if (!componentSet) {
    figma.ui.postMessage({ type: "error", message: "Component not found. Check Settings." });
    return;
  }

  var x = tableFrame.x; var y = tableFrame.y;
  var toRemove = tableFrame.children.slice();
  for (var i = 0; i < toRemove.length; i++) toRemove[i].remove();

  applyAutoLayout(tableFrame, "HORIZONTAL", 0, 0);
  tableFrame.fills = [];
  tableFrame.primaryAxisSizingMode = "FIXED";
  tableFrame.counterAxisSizingMode = "AUTO";

  var columns = payload.columns;
  var rows    = payload.rows;
  var options = payload.options;

  for (var j = 0; j < columns.length; j++) {
    var colFrame = await buildColumn(componentSet, columns[j], rows, options);
    tableFrame.appendChild(colFrame);
    applyColSizing(colFrame, columns[j].sizing);
  }

  tableFrame.x = x; tableFrame.y = y;
  figma.currentPage.selection = [tableFrame];
  figma.viewport.scrollAndZoomIntoView([tableFrame]);
  figma.ui.postMessage({ type: "success", message: "Table updated: " + tableFrame.name });
}


// ── add missing columns to existing table ─────────────────────
async function addColumns(payload) {
  var tableFrame = findTableFrame();
  if (!tableFrame) {
    figma.ui.postMessage({ type: "error", message: "Select the table frame first." });
    return;
  }

  if (payload.layerValue) LAYER_VALUE    = payload.layerValue;
  if (payload.layerSub)   LAYER_SUBVALUE = payload.layerSub;
  if (payload.boolProp)   PROP_SHOW_SUB  = payload.boolProp;

  var componentSet = await resolveComponentSet(payload.componentName);
  if (!componentSet) {
    figma.ui.postMessage({ type: "error", message: "Component not found. Check Settings." });
    return;
  }

  // Map existing column labels
  var existing = {};
  for (var ei = 0; ei < tableFrame.children.length; ei++) {
    var ch = tableFrame.children[ei];
    if (ch.type !== "FRAME") continue;
    var n = ch.name || "";
    var lbl = n.indexOf("\u2014") >= 0 ? n.split("\u2014").slice(1).join("\u2014").trim() : n;
    existing[lbl.toLowerCase()] = true;
  }

  var columns = payload.columns;
  var rows    = payload.rows;
  var options = payload.options;
  var added   = 0;

  for (var i = 0; i < columns.length; i++) {
    var col = columns[i];
    if (existing[(col.label || "").toLowerCase()]) continue;
    var colFrame = await buildColumn(componentSet, col, rows, options);
    tableFrame.appendChild(colFrame);
    applyColSizing(colFrame, col.sizing);
    added++;
  }

  tableFrame.primaryAxisSizingMode = "FIXED";
  if (!added) {
    figma.ui.postMessage({ type: "error", message: "No new columns to add — all already exist." });
    return;
  }
  figma.currentPage.selection = [tableFrame];
  figma.viewport.scrollAndZoomIntoView([tableFrame]);
  figma.ui.postMessage({ type: "success", message: "Added " + added + " column" + (added > 1 ? "s" : "") + "." });
}

// ── Angular generator ─────────────────────────────────────────
function generateAngular(payload) {
  var cols       = payload.columns;
  var showFooter = payload.showFooter;
  var sel        = payload.componentSelector || "app-table-cell";
  var modelName  = "TableRow";
  var svcName    = "TableDataService";

  function q(s)  { return "\"" + s + "\""; }
  function sq(s) { return "'" + s + "'"; }

  var colDefs = cols.map(function(col) {
    var bodyVariant   = col.kind === "number" ? "values" : col.kind === "slot" ? "slot" : "default";
    var hasFooter     = showFooter && col.footer !== "hidden";
    var footerContent = col.footer === "number" ? "{{ getTotal(" + sq(col.id) + ") }}" : col.footer === "text" ? "{{ '\u2014' }}" : "";
    var subProp       = col.showSub ? "\n        [showSubvalue]=" + q("true") : "";
    var labelProp     = col.kind === "number" ? "[label]=" + q("row." + col.id + " | number") : "[label]=" + q("row." + col.id);

    return [
      "  <!-- " + col.label + " -->",
      "  <ng-container matColumnDef=" + q(col.id) + ">",
      "    <th mat-header-cell *matHeaderCellDef mat-sort-header>" + col.label + "</th>",
      "    <td mat-cell *matCellDef=" + q("let row") + ">",
      "      <" + sel + " type=" + q("body") + " variant=" + q(bodyVariant),
      "        " + labelProp + subProp,
      "      ></" + sel + ">",
      "    </td>",
      "    <td mat-footer-cell *matFooterCellDef>" + footerContent + "</td>",
      "  </ng-container>"
    ].join("\n");
  }).join("\n\n");

  var displayedCols = "[" + cols.map(function(c) { return sq(c.id); }).join(", ") + "]";
  var footerRow = showFooter ? "\n  <tr mat-footer-row *matFooterRowDef=" + q("displayedColumns") + "></tr>" : "";

  var html = [
    "<!-- table.component.html -->",
    "<div class=" + q("table-container") + ">",
    "  <mat-form-field appearance=" + q("outline") + " style=" + q("width:100%") + ">",
    "    <mat-label>Search</mat-label>",
    "    <input matInput (input)=" + q("applyFilter($event)") + " placeholder=" + q("Filter...") + ">",
    "  </mat-form-field>",
    "  <div *ngIf=" + q("isLoading") + "><mat-progress-bar mode=" + q("indeterminate") + "></mat-progress-bar></div>",
    "  <div *ngIf=" + q("error") + " style=" + q("color:red") + ">{{ error }}</div>",
    "  <table mat-table [dataSource]=" + q("dataSource") + " matSort *ngIf=" + q("!isLoading && !error") + ">",
    "",
    colDefs,
    "",
    "    <tr mat-header-row *matHeaderRowDef=" + q("displayedColumns; sticky: true") + "></tr>",
    "    <tr mat-row *matRowDef=" + q("let row; columns: displayedColumns;") + "></tr>" + footerRow,
    "    <tr class=" + q("mat-row") + " *matNoDataRow>",
    "      <td [attr.colspan]=" + q("displayedColumns.length") + " style=" + q("padding:24px;text-align:center") + ">No results</td>",
    "    </tr>",
    "  </table>",
    "  <mat-paginator [pageSizeOptions]=" + q("[10,25,50]") + " showFirstLastButtons></mat-paginator>",
    "</div>"
  ].join("\n");

  var interfaceFields = cols.map(function(c) {
    return "  " + c.id + ": " + (c.kind === "number" ? "number" : "string") + ";";
  }).join("\n");

  var mockFields = cols.map(function(c) {
    return c.kind === "number"
      ? "      " + c.id + ": Math.round(Math.random() * 1000)"
      : "      " + c.id + ": \"Sample " + c.label + " \" + (i + 1)";
  }).join(",\n");

  var service = [
    "// table-data.service.ts",
    "import { Injectable, inject } from '@angular/core';",
    "import { HttpClient } from '@angular/common/http';",
    "import { Observable, of } from 'rxjs';",
    "import { catchError } from 'rxjs/operators';",
    "import { " + modelName + " } from './" + modelName.toLowerCase() + ".model';",
    "",
    "@Injectable({ providedIn: 'root' })",
    "export class " + svcName + " {",
    "  private http = inject(HttpClient);",
    "  private readonly apiUrl = '/api/table-data';",
    "",
    "  getAll(): Observable<" + modelName + "[]> {",
    "    return this.http.get<" + modelName + "[]>(this.apiUrl).pipe(",
    "      catchError(err => { console.error(err); return of(this.mockData()); })",
    "    );",
    "  }",
    "",
    "  private mockData(): " + modelName + "[] {",
    "    return Array.from({ length: 20 }, (_, i) => ({",
    mockFields,
    "    }));",
    "  }",
    "}"
  ].join("\n");

  var numCols = cols.filter(function(c) { return c.footer === "number"; });
  var totalMethod = numCols.length ? [
    "",
    "  getTotal(colId: keyof " + modelName + "): number {",
    "    return this.dataSource.data.reduce(function(sum, row) { return sum + (Number(row[colId]) || 0); }, 0);",
    "  }"
  ].join("\n") : "";

  var ts = [
    "// table.component.ts",
    "import { Component, OnInit, ViewChild, inject } from '@angular/core';",
    "import { MatTableDataSource } from '@angular/material/table';",
    "import { MatSort } from '@angular/material/sort';",
    "import { MatPaginator } from '@angular/material/paginator';",
    "import { " + svcName + " } from './table-data.service';",
    "",
    "export interface " + modelName + " {",
    interfaceFields,
    "}",
    "",
    "@Component({ selector: 'app-table', templateUrl: './table.component.html', standalone: false })",
    "export class TableComponent implements OnInit {",
    "  private svc = inject(" + svcName + ");",
    "  @ViewChild(MatSort, { static: true }) sort!: MatSort;",
    "  @ViewChild(MatPaginator, { static: true }) paginator!: MatPaginator;",
    "  displayedColumns: string[] = " + displayedCols + ";",
    "  dataSource = new MatTableDataSource<" + modelName + ">([]);",
    "  isLoading = false;",
    "  error: string | null = null;",
    "",
    "  ngOnInit(): void {",
    "    this.dataSource.sort = this.sort;",
    "    this.dataSource.paginator = this.paginator;",
    "    this.load();",
    "  }",
    "",
    "  load(): void {",
    "    this.isLoading = true; this.error = null;",
    "    this.svc.getAll().subscribe({",
    "      next: rows => { this.dataSource.data = rows; this.isLoading = false; },",
    "      error: err  => { this.error = err.message; this.isLoading = false; },",
    "    });",
    "  }",
    "",
    "  applyFilter(e: Event): void {",
    "    this.dataSource.filter = (e.target as HTMLInputElement).value.trim().toLowerCase();",
    "    if (this.dataSource.paginator) this.dataSource.paginator.firstPage();",
    "  }" + totalMethod,
    "}"
  ].join("\n");

  var moduleImports = [
    "// NgModule imports",
    "import { MatTableModule }       from '@angular/material/table';",
    "import { MatSortModule }        from '@angular/material/sort';",
    "import { MatPaginatorModule }   from '@angular/material/paginator';",
    "import { MatFormFieldModule }   from '@angular/material/form-field';",
    "import { MatInputModule }       from '@angular/material/input';",
    "import { MatProgressBarModule } from '@angular/material/progress-bar';",
    "import { HttpClientModule }     from '@angular/common/http';",
    "",
    "// imports: [MatTableModule, MatSortModule, MatPaginatorModule,",
    "//   MatFormFieldModule, MatInputModule, MatProgressBarModule, HttpClientModule]",
    "",
    "// table.model.ts",
    "export interface " + modelName + " {",
    interfaceFields,
    "}"
  ].join("\n");

  figma.ui.postMessage({ type: "angularOutput", html: html, ts: ts, service: service, moduleImports: moduleImports });
}

// ── message router ────────────────────────────────────────────
figma.ui.onmessage = async function(msg) {
  switch (msg.type) {
    case "init":
      await checkSavedComponent();
      syncSelection();
      break;
    case "scanPage":
      scanCurrentPage();
      break;
    case "selectComponent":
      await selectComponent(msg.key, msg.name);
      break;
    case "clearComponent":
      await storageSet(STORAGE_KEY_COMP, null);
      figma.ui.postMessage({ type: "componentStatus", found: false, name: null });
      break;
    case "generateTable":
      try { await buildTable(msg.payload); }
      catch(e) { figma.ui.postMessage({ type: "error", message: e.message }); }
      break;
    case "generateAngular":
      generateAngular(msg.payload);
      break;
    case "saveData":
      try { await storageSet(STORAGE_KEY_DATA, JSON.stringify(msg.payload)); }
      catch(e) { console.error("[TB] save failed:", e.message); }
      break;
    case "loadData":
      try {
        var raw = await storageGet(STORAGE_KEY_DATA);
        figma.ui.postMessage({ type: "dataLoaded", payload: raw ? JSON.parse(raw) : null });
      } catch(e) {
        figma.ui.postMessage({ type: "dataLoaded", payload: null });
      }
      break;
    case "addColumns":
      try { await addColumns(msg.payload); }
      catch(e) { figma.ui.postMessage({ type: "error", message: e.message }); }
      break;
    case "syncSelection":
      syncSelection();
      break;
    case "updateTable":
      try { await updateTable(msg.payload); }
      catch(e) { figma.ui.postMessage({ type: "error", message: e.message }); }
      break;
    case "resize":
      figma.ui.resize(msg.width, msg.height);
      break;
    case "close":
      figma.closePlugin();
      break;
  }
};

var _lastSelection = [];
figma.on("selectionchange", function() {
  _lastSelection = figma.currentPage.selection.slice();
  syncSelection();
});

