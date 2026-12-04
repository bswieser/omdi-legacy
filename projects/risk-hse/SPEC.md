# WRSSI Risk Matrix & EnCana ITS7 HSE Workbench — Technical Specification

## 1. Provenance & Modernization Scope

This project unifies and modernizes two complementary legacy EHS/Sustainability systems archived under `D:\legacy\turf` (read-only):

| Legacy Source | Artifact | Extracted Content |
|---|---|---|
| `Risk Analysis Toolkit\risk_matrix_design.docx` | WRSSI Design Spec | Use Cases **UC1–UC10**, subscription tiers, 100-UTF8-char access list, CRUD/clone rules, audit log, shareable URI, stateless XML REST service |
| `Risk Analysis Toolkit\risk templates.xlsx` | `Matrix 2` & `Matrix 1` | **General Aviation Risk Matrix** (5×5 Transport Canada SMS) & **New Policy - Implementation Planning** (5×5 `www.dpmc.gov.au`) |
| `Risk Analysis Toolkit\water quality risk scenario.docx` | WRSSI Scenario | **Boiler Feed-Water Quality Risk Assessment** (8 criteria × A–E impact × 5 likelihoods + 7 External Treatments) |
| `Risk Analysis Toolkit\more risk.xlsx` | `ISO26000` & `Transport` | **ISO 26000 Seven Core Subjects** (A–E scale) & **Transport** 5-level severity scale variant |
| `Risk Analysis Toolkit\OHSReportables.rtf` | Alberta OHS Note | Distinction between **Recordable** (internal) and **Reportable** (WCB, Alberta OHS, Local Police) incidents; provincial reporting jurisdiction |
| `Risk Analysis Toolkit\risk.rtf` | PMBOK Ch. 11 | Risk response strategies: **Avoid**, **Mitigate**, **Transfer**, **Accept** |
| `Risk Analysis Toolkit\Risk_Matrix_Market_Plan.docx`, `Terms of Use.docx` | Product & PIPEDA | Subscription tiers, PIPEDA privacy principles, public-domain release confirmation |
| `Work\XYPlot\src\classifications.xml` | EnCana ITS7 | All **15 HSE Incident Classifications** and **51 Subtypes** with exact legacy integer IDs |
| `Work\XYPlot\src\com\octavian\its\model\location\` & `resources\incident\edit\general.jsp` | ITS7 Locations | `LSD.java`, `NTS.java`, `PLS.java`, `LATLON.java`, `OTHER.java` field structures & UI grammars |
| `Work\XYPlot\src\com\octavian\its\model\` & `sql\migrate.sql`, `sql\views.sql` | ITS7 Schema | `I7_GENERAL`, `I7_RISK`, `I7_ACTION_ITEM`, `CAUSE_VW` (Direct/Indirect/Systemic), `next_incident_id` (`YYYY00001`) |

---

## 2. WRSSI Risk Matrix Functional Requirements (UC1–UC10)

| Use Case | Title | Modernized Implementation (`web/risk_engine.js` & `web/app.js`) |
|---|---|---|
| **UC1** | Registration & Subscription | Profile stores public `username`, private `realName`/`email`, `title`, `company`, and `tier`: `free` (max **3** private calculators), `individual` ($50/yr, unlimited), `corporate` ($300/yr, unlimited). Enforced by `canAddCalculator()`. |
| **UC2** | Access Configuration | Private calculator access list accepts usernames up to **100 UTF-8 characters/bytes** (`validateAccessUsername()`), not publicly searchable. |
| **UC3A** | Create Calculator | `createEmptyMatrix()` & interactive designer: metadata (`name`, `industry`, `description`, `visibility` with public-domain release confirmation), Impact Table, Likelihood Table, Exposure Table, and Heat Map. |
| **UC3B** | Selection / Browse | `browseMatrices()` organizes calculators **A–Z by Name** or **by Industry**. Cloning via `cloneMatrix()` creates a private copy while recording `sourceId` lineage. |
| **UC4** | Authenticated Home Dashboard | Top KPI ribbon + Library sidebar + Audit Log + Profile/Access modal. |
| **UC5** | Deletion of Calculator | `canDeleteMatrix()`: private calculators are deleted from both list and system (`delete_system`); public calculators are only removed from the user's list (`remove_from_list`) unless `isSuperuser === true`. |
| **UC6** | Edit Calculator | `canEditMatrix()`: published public calculators are read-only unless `isSuperuser === true`; private copies are editable with an **integrity warning** when historical assessments already reference the calculator. |
| **UC7** | Use Calculator (Web) | Interactive Assessment Runner captures `name`, `notes`, `assessor`, PMBOK `responseStrategy`, `mitigation`, Likelihood level, and per-criterion Impact selections; computes live heat map position and maximum exposure. |
| **UC8** | View & Close Audit Log | Filterable log displaying `createdAt`, `closedAt`, `assessor`, `name`, `overallExposureCode`, and `status`. Detail view shows per-criterion selections, notes, XML export, and `closeAssessment()`. |
| **UC9** | Share a Calculator | `encodeShareHash()` / `decodeShareHash()` generates a unique self-contained `#share=<base64url>` URI that opens directly into the Assessment Runner without requiring server state. |
| **UC10** | Stateless Service (XML/JSON) | `matrixToXML()` / `xmlToMatrix()` and `assessmentToXML()` / `xmlToAssessment()` provide stateless XML interchange including `<service username="..." responseUri="..." />` for mobile/offline clients. |

---

## 3. Stateless XML & JSON Interchange Schema (UC10)

### 3.1 Risk Calculator XML (`<riskCalculator>`)

```xml
<?xml version="1.0" encoding="UTF-8"?>
<riskCalculator uid="wrssi-policy-implementation-5x5"
                name="New Policy - Implementation Planning"
                industry="Government &amp; Public Policy"
                visibility="public"
                author="WRSSI"
                source="www.dpmc.gov.au">
  <description>...</description>
  <service username="bwieser" responseUri="https://host/api/assessments/wrssi-policy-implementation-5x5" />
  <impactTable>
    <criteria>
      <criterion id="consequence" name="Consequence" category="Policy &amp; Program" />
    </criteria>
    <levels>
      <level code="1" label="Insignificant" rank="1">
        <cell criterionId="consequence">lower consequence</cell>
      </level>
      <!-- ... levels 2..5 ... -->
    </levels>
  </impactTable>
  <likelihoodTable>
    <level code="A" label="Almost certain" rank="5">
      <probability>expected in most circumstances</probability>
      <frequency>Expected in most circumstances</frequency>
    </level>
    <!-- ... levels B..E ... -->
  </likelihoodTable>
  <exposureTable>
    <exposure code="(L)" name="Low risk" rank="1" color="#22c55e">
      <action>manage by routine procedures</action>
    </exposure>
    <!-- ... (M), (H), (E) ... -->
  </exposureTable>
  <heatMap>
    <row likelihoodCode="A">
      <cell impactCode="1" exposureCode="(M)" />
      <!-- ... -->
    </row>
  </heatMap>
</riskCalculator>
```

### 3.2 Assessment Submission XML (`<riskAssessment>`)

```xml
<?xml version="1.0" encoding="UTF-8"?>
<riskAssessment id="ASM-2025-001" matrixUid="wrssi-boiler-feed-water-quality"
                assessor="bwieser" status="open" createdAt="2025-04-14T15:30:00Z">
  <name>Monthly Steam Plant Intake Check</name>
  <notes>...</notes>
  <responseStrategy>MITIGATE</responseStrategy>
  <mitigation>...</mitigation>
  <result likelihoodCode="2" overallImpactCode="C" overallExposureCode="(H)" />
  <selections>
    <selection criterionId="turbidity_tds" impactCode="C" />
    <!-- ... -->
  </selections>
</riskAssessment>
```

### 3.3 Heat Map Evaluation Rules

1. Every `(likelihoodCode, impactCode)` pair in `heatMap` MUST resolve to a defined code in `exposureLevels` (`validateMatrix()`).
2. For single-criterion matrices, exposure is `heatMap[likelihoodCode][impactCode]`.
3. For multi-criterion matrices (e.g., Boiler Feed-Water Quality with 8 criteria, General Aviation with 4 criteria, ISO 26000 with 7 core subjects):
   - Each selected criterion `c` is evaluated independently: `exp(c) = heatMap[likelihoodCode][selection[c]]`.
   - The **overall risk exposure** is the **worst-case maximum** across all evaluated criteria, ordered by `exposure.rank` (breaking ties by `impactLevel.rank`).
   - Composite numeric score is `overallImpactRank × likelihoodLevel.rank` out of `maxImpactRank × maxLikelihoodRank`.
   - For the Boiler Feed-Water Quality matrix, any quality criterion at `rank >= 3` (`C`, `B`, or `A`) automatically recommends matching **External Treatment** steps from the legacy scenario (Clarification, Filtration, Softening, Dealkalization, Demineralization, Deaeration, Heating).

---

## 4. Embedded Domain Templates (`data/templates.json`)

1. **General Aviation Risk Matrix** (`wrssi-general-aviation-5x5`, from `risk templates.xlsx` `Matrix 2`, Transport Canada SMS):
   - 4 Impact Criteria (`Personnel`, `Public`, `Environment`, `Equipment`) × 5 Levels (`1`..`5`) × 5 Likelihoods (`5`..`1`) × 3 Exposure Tiers `(L)`, `(M)`, `(H)`.
   - Companion `transportSeverityScale` preserved from `more risk.xlsx` (`Transport` sheet).
2. **New Policy - Implementation Planning** (`wrssi-policy-implementation-5x5`, from `risk templates.xlsx` `Matrix 1`, `www.dpmc.gov.au`):
   - `Consequence` (`1` Insignificant .. `5` Severe) × `Likelihood` (`A` Almost certain .. `E` Rare) × 4 Exposure Tiers `(L)`, `(M)`, `(H)`, `(E)`.
3. **Boiler Feed-Water Quality Risk Assessment** (`wrssi-boiler-feed-water-quality`, from `water quality risk scenario.docx`):
   - **8 Criteria** across Regulatory (`Feed Water License`), Environmental (`Well/Tank Level`, `Recycled`), and Quality (`Turbidity/TDS (Visual)`, `pH (Base/Acidity)`, `Alkalinity`, `Oxygen/Aeration`, `Hardness`) × 5 Impact Levels (`E` Optimal to `A` Critical) × 5 Likelihood Levels (`1` Continuous .. `5` Less than once a year).
4. **ISO 26000 Social Responsibility Risk Matrix** (`wrssi-iso-26000-sr`, from `more risk.xlsx` `ISO26000`):
   - **7 Core Subjects**: `Human Rights`, `Labour Practices`, `The Environment`, `Fair Operating Practices`, `Consumer Issues`, `Community Involvement and Development`, `Organization Governance` × `E`–`A` severity levels.

---

## 5. EnCana ITS7 Incident Schema & Alberta OHS Reportability

### 5.1 15 Incident Classifications (`src/classifications.xml`)

| ID | Classification | Subtype Count | Subtype IDs |
|---:|---|---:|---|
| 1 | Approval Violation | 0 | — |
| 2 | Emergency Response | 7 | 3 Bomb Threat, 4 Crisis Simulation, 5 Emergency Services, 6 Natural Disasters, 7 Power Failure, 8 Train Derailment, 9 Other |
| 11 | Fire/Explosion | 0 | — |
| 13 | Ground Disturbance | 0 | — |
| 14 | Injury/Illness | 6 | 15 First Aid, 16 Medical Aid, 17 Restricted Duty, 18 Aggravation Injury, 19 Fatality, 21 Lost Time |
| 22 | Material Loss | 0 | — |
| 23 | Mechanical Failure | 5 | 24 Electrical, 25 Elevator/Escalator, 26 Mechanical, 27 Pressure Vessel, 28 Other |
| 29 | Motor Vehicle | 0 | — |
| 31 | Near Miss | 0 | — |
| 32 | Production Loss | 0 | — |
| 33 | Property Damage | 0 | — |
| 34 | Public Complaint | 7 | 35 Dust, 36 Electrical, 37 Noise, 38 Odour, 39 Water, 41 Weeds, 42 Other |
| 43 | Regulatory Violation | 0 | — |
| 44 | Security | 23 | 45 Alarms, 46 Break and Enter, 47 Civil Unrest, 48 Drug and Alcohol, 49 Executive Protection, 51 Fraud, 52 Infractions, 53 Kidnapping, 54 Petty Crime, 55 Policy Violation, 56 Property, 57 Robbery, 58 Services, 59 Site/Facility, 61 Suspicious Person/Activity/Package, 62 Terrorism, 63 Theft, 64 Threats, 65 Vandalism, 66 Weapons Related, 67 Workplace Security Hazards, 68 Workplace Violence, 69 Other |
| 70 | Spills/Environmental | 3 | 60 Release, 50 Spill, 40 Other |

### 5.2 Root-Cause Matrix & Action Items

- **Root Causes** (`Globals.K_DIRECT=1`, `K_INDIRECT=2`, `K_SYSTEMIC=3`, `CAUSE_VW`):
  - `Direct (1)` → Subtype (`Substandard Acts`, `Substandard Conditions`) → Cause
  - `Indirect (2)` → Subtype (`Personal Factors`, `Job / Work Factors`) → Cause
  - `Systemic (3)` → Top-level management system Cause (no subtype, matching `analysis.jsp`)
- **Action Items** (`I7_ACTION_ITEM`): `description`, `responsible`, `priorityId` (`1`=High/7d, `2`=Medium/30d, `3`=Low/90d), `targetDate`, `completionDate`.
- **Incident ID Sequence** (`next_incident_id` in `migrate.sql`): `YYYY * 100000 + seq` (e.g., `202500001`).

### 5.3 Alberta OHS Recordable vs Reportable Rules (`OHSReportables.rtf`)

- **Recordable (Internal)**: Company-mandated internal record used for HSE trending and voluntary statistical reporting (e.g., First Aid `#15`, Near Miss `#31`, contained minor spills).
- **Reportable (External Mandatory)**: Must be reported to provincial/local authorities (OHS reporting in Canada is provincial; federal statistics are compiled from provincial WCB data):
  1. **Alberta WCB** (`AB_WCB`): Medical Aid (`#16`), Restricted Duty (`#17`), Aggravation Injury (`#18`), Lost Time (`#21` or `daysLost > 0`), Fatality (`#19`).
  2. **Alberta OHS** (`AB_OHS`): Fatality (`#19`), Hospital Admission / serious injury, Fire/Explosion (`#11`), Pressure Vessel failure (`#27`), Ground Disturbance line contact (`#13`).
  3. **Local Police** (`LOCAL_POLICE`): Fatality (`#19`), Bomb Threat (`#3`), criminal/violent/weapon Security subtypes (`#46, 51, 53, 54, 57, 62–66, 68`), reportable Motor Vehicle collisions (`#29`).
  4. **Alberta Energy Regulator (AER) / Environment** (`AB_AER`): Sour gas (H2S) releases, uncontained spills, spills ≥ 2 m³, underground line contacts, or Regulatory Violations (`#43`).

---

## 6. Oilfield Location Coordinate Grammars & Conversion

### 6.1 Western Canadian LSD / UWI (Dominion Land Survey — `LSD.java`)

- **Legacy Fields**: `LOC` (3), `LSD` (2: `01–16`), `SEC` (2: `01–36`), `TWP` (3: `001–126`), `RNG` (2: `01–34`), `MER` (1: `1–6` West of Meridian `W1`–`W6`), `ES` (2).
- **Canonical UWI**: `{LOC}/{LSD}-{SEC}-{TWP}-{RNG}W{MER}/{ES}` (e.g., `100/04-12-052-24W4/00`).
- **ITS7 Legacy Display**: `LOC / LSD - SEC - TWP - RNG - W/ MER / ES`.
- **Approximate DLS Centroid Math**:
  - Latitude originates at `49.0° N`, advancing `0.08735°` north per Township (~6.0375 miles including road allowances).
  - Meridians anchor at: `W1 = -97.45789°`, `W2 = -102°`, `W3 = -106°`, `W4 = -110°`, `W5 = -114°`, `W6 = -118°`.
  - Ranges step west by `6.075 / (69.172 · cos(lat))` degrees.
  - Both the 6×6 Section grid and 4×4 LSD grid use authentic **boustrophedon (serpentine)** numbering (Row 0 south runs East→West: Sec 1..6 / LSD 1..4; Row 1 runs West→East: Sec 7..12 / LSD 5..8, etc.).

### 6.2 Canadian NTS (`NTS.java`)

- **Legacy Fields**: `NTS1` (`a–d` Quarter Unit), `NTS2` (`001–100` Unit), `NTS3` (`A–L` Block), `NTS4` (`001–117` Map Series), `NTS5` (`A–P` Map Area), `NTS6` (`01–16` 1:50k Sheet).
- **Formats**: Standard Slash (`d-094-G/094-A-01`) and ITS7 Dash (`d-094-G-094-A-01`).

### 6.3 US PLS (`PLS.java`)

- **Legacy Fields**: `PLS1` (Quarter-Quarter), `PLS2` (Quarter), `PLS3` (Section `1–36`), `PLS4` (Township `T<n><N|S>`), `PLS5` (Range `R<n><E|W>`), `PLS6` (Principal Meridian), `PLS7` (County), `PLS8` (2-letter US State).
- **Example**: `NW NE Sec 14 T4N R67W 6PM Weld CO`.

### 6.4 Latitude / Longitude (`LATLON.java`)

- **Legacy Fields**: `degrees`, `minutes`, `seconds` (`BigDecimal`), `NS` (`N`/`S`), `EW` (`E`/`W`).
- **Conversion**: `DD = sign * (deg + min/60 + sec/3600)` with bidirectional DMS ↔ Decimal normalization and Western Canadian DLS reverse lookup.
