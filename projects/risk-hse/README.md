# WRSSI Risk Matrix & EnCana ITS7 HSE Workbench

A modernized, zero-dependency HTML/JS Environment, Health & Safety (EHS) and Sustainability workbench built from the legacy **Wild Rose Sustainability Services Inc. (WRSSI) Risk Analysis Toolkit** and **EnCana ITS7 (XYPlot)** incident tracking archive.

## Features

1. **Risk Matrix Designer & Heat Map (UC1–UC6, UC9–UC10)**
   - Preloaded with all **4 authentic WRSSI domain templates** extracted directly from the legacy spreadsheets and documents:
     - **General Aviation Risk Matrix** (5×5 Transport Canada SMS, `risk templates.xlsx` — `Matrix 2`, plus `Transport` severity reference)
     - **New Policy - Implementation Planning** (5×5 `www.dpmc.gov.au`, `risk templates.xlsx` — `Matrix 1`)
     - **Boiler Feed-Water Quality Risk Assessment** (8 A–E criteria × 5 likelihoods + 7 External Treatments, `water quality risk scenario.docx`)
     - **ISO 26000 Social Responsibility Risk Matrix** (7 Core Subjects, `more risk.xlsx` — `ISO26000`)
   - Interactive color-coded **Impact × Likelihood Heat Map** (click cells to inspect or cycle exposures when editing).
   - Browse A–Z or by Industry, clone public templates with `sourceId` lineage, enforce UC5/UC6 public-protection & integrity warnings, manage UC1/UC2 subscription tiers & 100-UTF8-char access lists.
   - **Stateless XML & JSON Export/Import (UC10)** and **Shareable URI (`#share=...`) Generator (UC9)**.

2. **Assessment Runner & Audit Log (UC7–UC8)**
   - Step-by-step single- or multi-criterion risk scoring (including a one-click **Boiler Feed-Water Quality** 8-parameter monthly check preset).
   - Live Heat Map crosshair, maximum exposure rollup, composite score, PMBOK response strategy (`Avoid`/`Mitigate`/`Transfer`/`Accept`), and auto-recommended Boiler External Treatments.
   - Filterable audit log with assessment closure (`closedAt`), CSV export, JSON export, and UC10 XML download.

3. **ITS7 HSE Incident & Root-Cause Logger**
   - Full **15-classification / 51-subtype** EnCana ITS7 incident tree (`classifications.xml`) with `YYYY00001` ID generation.
   - Live **Alberta OHS Recordable vs Reportable Advisor** (`OHSReportables.rtf`) flagging external reporting obligations to **Alberta WCB**, **Alberta OHS**, **Local Police**, and **AER**.
   - Structured **Root-Cause Matrix** (`Direct` / `Indirect` / `Systemic`) and **Corrective Action Items** tracker.

4. **Oilfield Location Coordinate Tool**
   - Interactive parser, validator, and normalizer for **Western Canadian LSD / UWI (DLS)**, **Canadian NTS**, **US PLS**, and **Lat/Lon (DMS ↔ Decimal)**.
   - Approximate **DLS ↔ WGS84 Lat/Lon** centroid converter with live **SVG 6×6 Township Section & 4×4 LSD serpentine grid** diagrams.

## Project Structure

```text
projects/risk-hse/
├── SPEC.md                 # Full technical specification & legacy mapping
├── README.md               # Project overview & quickstart
├── data/
│   └── templates.json      # Extracted WRSSI templates, ITS7 classifications & OHS rules
├── web/
│   ├── index.html          # 4-view EHS/Sustainability workbench UI
│   ├── styles.css          # Executive EHS stylesheet
│   ├── app.js              # Interactive UI controller & localStorage state
│   ├── risk_engine.js      # Zero-dependency ES module (core logic, XML/JSON, ITS7, GIS)
│   └── default_data.js     # Browser-ready module synced from data/templates.json
└── tests/
    └── risk_hse.test.mjs   # Node automated test suite
```

## Quick Start

### Open the Web App
Serve `D:\legacy` over any local static HTTP server (required for ES modules), for example:

```powershell
py -m http.server 8080 --directory D:\legacy
```

Then open: `http://localhost:8080/projects/risk-hse/web/index.html`

### Run the Automated Test Suite (Node v22+)

```powershell
node --test D:\legacy\projects\risk-hse\tests\risk_hse.test.mjs
```
