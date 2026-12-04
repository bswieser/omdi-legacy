// Auto-synced from ../data/templates.json — do not diverge.
export const DEFAULT_TEMPLATES = {
  "schemaVersion": "1.0.0",
  "source": "WRSSI Risk Analysis Toolkit & EnCana ITS7 Legacy Archive",
  "industries": [
    "Aviation & Transportation",
    "Government & Public Policy",
    "Oil & Gas / Industrial Operations",
    "Corporate Sustainability & ESG",
    "Mining & Metals",
    "Chemical & Manufacturing",
    "Construction & Engineering",
    "Healthcare & Utilities"
  ],
  "pmbokResponses": [
    {
      "code": "AVOID",
      "label": "Avoid",
      "description": "Eliminate the threat or protect the project/operation from its impact by changing scope, design, or process."
    },
    {
      "code": "MITIGATE",
      "label": "Mitigate",
      "description": "Reduce the probability and/or impact of an adverse risk event to within acceptable threshold limits."
    },
    {
      "code": "TRANSFER",
      "label": "Transfer",
      "description": "Shift some or all of the negative impact of a threat, along with ownership of the response, to a third party (e.g., insurance, contract)."
    },
    {
      "code": "ACCEPT",
      "label": "Accept",
      "description": "Acknowledge the risk and take no proactive action unless it occurs (passive) or establish a contingency reserve (active)."
    }
  ],
  "matrices": [
    {
      "uid": "wrssi-general-aviation-5x5",
      "name": "General Aviation Risk Matrix",
      "industry": "Aviation & Transportation",
      "source": "www.tc.gc.ca/eng/civilaviation/standards/general-flttrain-sms-toolkit-partiii-matrix-467.htm",
      "description": "Transport Canada Safety Management System (SMS) 5x5 General Aviation Risk Matrix (legacy risk templates.xlsx \u2014 Matrix 2). Evaluates Severity across Personnel, Public, Environment, and Equipment against 5 Probability/Frequency tiers.",
      "visibility": "public",
      "author": "WRSSI",
      "sourceId": null,
      "createdAt": "2012-01-15T00:00:00Z",
      "updatedAt": "2012-01-15T00:00:00Z",
      "impactCriteria": [
        {
          "id": "personnel",
          "name": "Personnel",
          "category": "Safety"
        },
        {
          "id": "public",
          "name": "Public",
          "category": "Community"
        },
        {
          "id": "environment",
          "name": "Environment",
          "category": "Environment"
        },
        {
          "id": "equipment",
          "name": "Equipment",
          "category": "Asset"
        }
      ],
      "impactLevels": [
        {
          "code": "1",
          "label": "Level 1 Risk",
          "rank": 1,
          "descriptions": {
            "personnel": "no injury",
            "public": "no adverse consequence",
            "environment": "no impact",
            "equipment": "no damage"
          }
        },
        {
          "code": "2",
          "label": "Level 2 Risk",
          "rank": 2,
          "descriptions": {
            "personnel": "first aid injury, no disability or lost time",
            "public": "minor impact",
            "environment": "contained release",
            "equipment": "minor damage, potential organizational slowdown/potential downtime"
          }
        },
        {
          "code": "3",
          "label": "Level 3 Risk",
          "rank": 3,
          "descriptions": {
            "personnel": "lost time injury, no disability",
            "public": "greater than minor impact, loss of confidence, some injury potential",
            "environment": "small uncontained release",
            "equipment": "minor damage, leads to organizational slowdown/minor downtime"
          }
        },
        {
          "code": "4",
          "label": "Level 4 Risk",
          "rank": 4,
          "descriptions": {
            "personnel": "disability/severe injury",
            "public": "exposed to hazard that could or will produce injuries",
            "environment": "moderate uncontained release",
            "equipment": "major damage, results in major slowdown/downtime"
          }
        },
        {
          "code": "5",
          "label": "Level 5 Risk",
          "rank": 5,
          "descriptions": {
            "personnel": "fatal, life threatening",
            "public": "exposed to life threatening hazard",
            "environment": "large uncontained release",
            "equipment": "loss of critical equipment, or shutdown of organization"
          }
        }
      ],
      "likelihoodLevels": [
        {
          "code": "5",
          "label": "Level 5 Risk",
          "rank": 5,
          "probability": "Has occurred frequently.",
          "frequency": "occurs on order of one or more per year and likely to reoccur in within one year"
        },
        {
          "code": "4",
          "label": "Level 4 Risk",
          "rank": 4,
          "probability": "Has occurred infrequently.",
          "frequency": "occurs on order of less than once per year and is likely to reoccur within 5 years"
        },
        {
          "code": "3",
          "label": "Level 3 Risk",
          "rank": 3,
          "probability": "Has occurred rarely.",
          "frequency": "known to have happened, but a statistically credible frequency cannot be determined"
        },
        {
          "code": "2",
          "label": "Level 2 Risk",
          "rank": 2,
          "probability": "Postulated event.",
          "frequency": "has been planned for, and may be possible, but not known to have occurred"
        },
        {
          "code": "1",
          "label": "Level 1 Risk",
          "rank": 1,
          "probability": "Almost impossible.",
          "frequency": "highly improbable"
        }
      ],
      "exposureLevels": [
        {
          "code": "(L)",
          "name": "Low",
          "rank": 1,
          "color": "#22c55e",
          "action": "Acceptable under routine operational procedures and monitoring."
        },
        {
          "code": "(M)",
          "name": "Medium",
          "rank": 2,
          "color": "#eab308",
          "action": "Mitigate to ALARP; assign operational supervisor review and controls."
        },
        {
          "code": "(H)",
          "name": "High",
          "rank": 3,
          "color": "#ef4444",
          "action": "Unacceptable without immediate risk reduction and accountable executive sign-off."
        }
      ],
      "heatMap": {
        "5": {
          "1": "(L)",
          "2": "(H)",
          "3": "(H)",
          "4": "(H)",
          "5": "(H)"
        },
        "4": {
          "1": "(L)",
          "2": "(M)",
          "3": "(H)",
          "4": "(H)",
          "5": "(H)"
        },
        "3": {
          "1": "(L)",
          "2": "(M)",
          "3": "(M)",
          "4": "(H)",
          "5": "(H)"
        },
        "2": {
          "1": "(L)",
          "2": "(M)",
          "3": "(M)",
          "4": "(M)",
          "5": "(H)"
        },
        "1": {
          "1": "(L)",
          "2": "(L)",
          "3": "(L)",
          "4": "(L)",
          "5": "(L)"
        }
      },
      "transportVariantNote": "Legacy more risk.xlsx (Transport sheet) refines Environment Level 1 as 'contained release, non-reportable' and Level 2 as 'contained release, reportable'."
    },
    {
      "uid": "wrssi-policy-implementation-5x5",
      "name": "New Policy - Implementation Planning",
      "industry": "Government & Public Policy",
      "source": "www.dpmc.gov.au",
      "description": "Australian Department of the Prime Minister and Cabinet (DPMC) 5x5 policy implementation risk matrix (legacy risk templates.xlsx \u2014 Matrix 1). Uses numeric Consequence (1-5) vs alphabetic Likelihood (A-E) and 4-tier Exposure rating.",
      "visibility": "public",
      "author": "WRSSI",
      "sourceId": null,
      "createdAt": "2012-01-15T00:00:00Z",
      "updatedAt": "2012-01-15T00:00:00Z",
      "impactCriteria": [
        {
          "id": "consequence",
          "name": "Consequence",
          "category": "Policy & Program"
        }
      ],
      "impactLevels": [
        {
          "code": "1",
          "label": "Insignificant",
          "rank": 1,
          "descriptions": {
            "consequence": "lower consequence"
          }
        },
        {
          "code": "2",
          "label": "Minor",
          "rank": 2,
          "descriptions": {
            "consequence": "would threaten an element of the function"
          }
        },
        {
          "code": "3",
          "label": "Moderate",
          "rank": 3,
          "descriptions": {
            "consequence": "necessitating significant adjustment to overall function"
          }
        },
        {
          "code": "4",
          "label": "Major",
          "rank": 4,
          "descriptions": {
            "consequence": "would threaten functional goals / objectives"
          }
        },
        {
          "code": "5",
          "label": "Severe",
          "rank": 5,
          "descriptions": {
            "consequence": "would stop achievement of functional goals / objectives"
          }
        }
      ],
      "likelihoodLevels": [
        {
          "code": "A",
          "label": "Almost certain",
          "rank": 5,
          "probability": "expected in most circumstances",
          "frequency": "Expected in most circumstances"
        },
        {
          "code": "B",
          "label": "Likely",
          "rank": 4,
          "probability": "will probably occur in most circumstances",
          "frequency": "Will probably occur in most circumstances"
        },
        {
          "code": "C",
          "label": "Possible",
          "rank": 3,
          "probability": "could occur at some time",
          "frequency": "Could occur at some time"
        },
        {
          "code": "D",
          "label": "Unlikely",
          "rank": 2,
          "probability": "not expected to occur",
          "frequency": "Not expected to occur"
        },
        {
          "code": "E",
          "label": "Rare",
          "rank": 1,
          "probability": "exceptional circumstances only",
          "frequency": "Exceptional circumstances only"
        }
      ],
      "exposureLevels": [
        {
          "code": "(L)",
          "name": "Low risk",
          "rank": 1,
          "color": "#22c55e",
          "action": "manage by routine procedures"
        },
        {
          "code": "(M)",
          "name": "Moderate risk",
          "rank": 2,
          "color": "#eab308",
          "action": "specify management responsibility"
        },
        {
          "code": "(H)",
          "name": "High risk",
          "rank": 3,
          "color": "#f97316",
          "action": "needs senior management attention"
        },
        {
          "code": "(E)",
          "name": "Extreme risk",
          "rank": 4,
          "color": "#ef4444",
          "action": "detailed action/plan required"
        }
      ],
      "heatMap": {
        "A": {
          "1": "(M)",
          "2": "(H)",
          "3": "(H)",
          "4": "(E)",
          "5": "(E)"
        },
        "B": {
          "1": "(M)",
          "2": "(M)",
          "3": "(H)",
          "4": "(H)",
          "5": "(E)"
        },
        "C": {
          "1": "(L)",
          "2": "(M)",
          "3": "(M)",
          "4": "(H)",
          "5": "(E)"
        },
        "D": {
          "1": "(L)",
          "2": "(M)",
          "3": "(M)",
          "4": "(M)",
          "5": "(H)"
        },
        "E": {
          "1": "(L)",
          "2": "(L)",
          "3": "(M)",
          "4": "(M)",
          "5": "(H)"
        }
      }
    },
    {
      "uid": "wrssi-boiler-feed-water-quality",
      "name": "Boiler Feed-Water Quality Risk Assessment",
      "industry": "Oil & Gas / Industrial Operations",
      "source": "WRSSI Steam-Assisted Boiler Operations (water quality risk scenario.docx)",
      "description": "Monthly feed-water quality assessment for steam-assisted industrial boilers supplied by a licensed local stream, reserve well, and recycling/treatment loop. Evaluates 8 Regulatory, Environmental, and Water Chemistry parameters (E=Optimal to A=Critical) against 5 recurrence frequencies.",
      "visibility": "public",
      "author": "WRSSI",
      "sourceId": null,
      "createdAt": "2012-03-01T00:00:00Z",
      "updatedAt": "2012-03-01T00:00:00Z",
      "scenarioNotes": "Water quality directly affects boiler maintenance, steam conduit integrity, and upstream environmental compliance. Seasonal runoff and agricultural activity cause intake variance. External treatment controls: (1) Clarification, (2) Filtration, (3) Softening, (4) Dealkalization, (5) Demineralization, (6) Deaeration, (7) Heating.",
      "externalTreatments": [
        "Clarification",
        "Filtration",
        "Softening",
        "Dealkalization",
        "Demineralization",
        "Deaeration",
        "Heating"
      ],
      "impactCriteria": [
        {
          "id": "feed_water_license",
          "name": "Feed Water License",
          "category": "Regulatory"
        },
        {
          "id": "well_tank_level",
          "name": "Well/Tank Level",
          "category": "Environmental"
        },
        {
          "id": "recycled",
          "name": "Recycled",
          "category": "Environmental"
        },
        {
          "id": "turbidity_tds",
          "name": "Turbidity/TDS (Visual)",
          "category": "Quality"
        },
        {
          "id": "ph",
          "name": "pH (Base/Acidity)",
          "category": "Quality"
        },
        {
          "id": "alkalinity",
          "name": "Alkalinity",
          "category": "Quality"
        },
        {
          "id": "oxygen_aeration",
          "name": "Oxygen/Aeration",
          "category": "Quality"
        },
        {
          "id": "hardness",
          "name": "Hardness",
          "category": "Quality"
        }
      ],
      "impactLevels": [
        {
          "code": "E",
          "label": "E - Optimal / Nominal",
          "rank": 1,
          "descriptions": {
            "feed_water_license": "10%",
            "well_tank_level": "Full",
            "recycled": "75%-90%",
            "turbidity_tds": "Under 100 ppm (clear)",
            "ph": "7",
            "alkalinity": "100 ppm",
            "oxygen_aeration": "Under 0.005 mg/L",
            "hardness": "Under 1 ppm"
          }
        },
        {
          "code": "D",
          "label": "D - Minor Deviation",
          "rank": 2,
          "descriptions": {
            "feed_water_license": "25%",
            "well_tank_level": "High",
            "recycled": "50%-75%",
            "turbidity_tds": "100-200 ppm (tinted)",
            "ph": "5-6, 8-9",
            "alkalinity": "250 ppm",
            "oxygen_aeration": "0.005 to 0.01 mg/L",
            "hardness": "1-5 ppm"
          }
        },
        {
          "code": "C",
          "label": "C - Moderate Degradation",
          "rank": 3,
          "descriptions": {
            "feed_water_license": "50%",
            "well_tank_level": "Medium",
            "recycled": "30%-50%",
            "turbidity_tds": "200-750 ppm (cloudy)",
            "ph": "3-4, 10-12",
            "alkalinity": "500 ppm",
            "oxygen_aeration": "0.01 to 0.05 mg/L",
            "hardness": "5-10 ppm"
          }
        },
        {
          "code": "B",
          "label": "B - High Stress / Scaling Risk",
          "rank": 4,
          "descriptions": {
            "feed_water_license": "75%",
            "well_tank_level": "Low",
            "recycled": "20%-30%",
            "turbidity_tds": "750-1500 ppm (dirty)",
            "ph": "1-2, 13-14",
            "alkalinity": "600 ppm",
            "oxygen_aeration": "0.05 to 0.1 mg/L",
            "hardness": "10-20 ppm"
          }
        },
        {
          "code": "A",
          "label": "A - Critical / License Breach",
          "rank": 5,
          "descriptions": {
            "feed_water_license": "Over Limit",
            "well_tank_level": "Very Low",
            "recycled": "Less than 20%",
            "turbidity_tds": "Over 1500 ppm (very dirty)",
            "ph": "0, 14",
            "alkalinity": "700 ppm",
            "oxygen_aeration": "Over 0.1 mg/L",
            "hardness": "Over 20 ppm"
          }
        }
      ],
      "likelihoodLevels": [
        {
          "code": "1",
          "label": "Continuous",
          "rank": 5,
          "probability": "Observed continuously during steam operations",
          "frequency": "Continuous"
        },
        {
          "code": "2",
          "label": "Monthly",
          "rank": 4,
          "probability": "Observed during monthly treatment center sampling",
          "frequency": "Monthly"
        },
        {
          "code": "3",
          "label": "Six times a year",
          "rank": 3,
          "probability": "Bi-monthly or seasonal intake shifts",
          "frequency": "Six times a year"
        },
        {
          "code": "4",
          "label": "Twice a year",
          "rank": 2,
          "probability": "Spring runoff / autumn low-flow events",
          "frequency": "Twice a year"
        },
        {
          "code": "5",
          "label": "Less than once a year",
          "rank": 1,
          "probability": "Rare upset or drought/spill anomaly",
          "frequency": "Less than once a year"
        }
      ],
      "exposureLevels": [
        {
          "code": "(L)",
          "name": "Low Exposure",
          "rank": 1,
          "color": "#22c55e",
          "action": "Continue routine monthly WRSSI water quality monitoring and log readings."
        },
        {
          "code": "(M)",
          "name": "Moderate Exposure",
          "rank": 2,
          "color": "#eab308",
          "action": "Adjust external treatment dosing (Filtration, Softening, Dealkalization) and re-sample within 7 days."
        },
        {
          "code": "(H)",
          "name": "High Exposure",
          "rank": 3,
          "color": "#f97316",
          "action": "Engage full external treatment train (Clarification, Demineralization, Deaeration, Heating) and notify Plant Operations."
        },
        {
          "code": "(E)",
          "name": "Extreme Exposure",
          "rank": 4,
          "color": "#ef4444",
          "action": "Switch to reserve treated supply / curtail boiler intake immediately; notify Environmental & Regulatory Lead."
        }
      ],
      "heatMap": {
        "1": {
          "E": "(L)",
          "D": "(M)",
          "C": "(H)",
          "B": "(E)",
          "A": "(E)"
        },
        "2": {
          "E": "(L)",
          "D": "(M)",
          "C": "(H)",
          "B": "(H)",
          "A": "(E)"
        },
        "3": {
          "E": "(L)",
          "D": "(L)",
          "C": "(M)",
          "B": "(H)",
          "A": "(E)"
        },
        "4": {
          "E": "(L)",
          "D": "(L)",
          "C": "(M)",
          "B": "(M)",
          "A": "(H)"
        },
        "5": {
          "E": "(L)",
          "D": "(L)",
          "C": "(L)",
          "B": "(M)",
          "A": "(H)"
        }
      }
    },
    {
      "uid": "wrssi-iso-26000-sr",
      "name": "ISO 26000 Social Responsibility Risk Matrix",
      "industry": "Corporate Sustainability & ESG",
      "source": "ISO 26000:2010 Guidance on Social Responsibility (legacy more risk.xlsx \u2014 ISO26000)",
      "description": "Evaluates corporate sustainability and social responsibility exposure across all Seven Core Subjects of ISO 26000 (legacy more risk.xlsx \u2014 ISO26000 sheet) on an E-to-A severity scale.",
      "visibility": "public",
      "author": "WRSSI",
      "sourceId": null,
      "createdAt": "2012-02-01T00:00:00Z",
      "updatedAt": "2012-02-01T00:00:00Z",
      "impactCriteria": [
        {
          "id": "human_rights",
          "name": "Human Rights",
          "category": "Core Subject 1"
        },
        {
          "id": "labour_practices",
          "name": "Labour Practices",
          "category": "Core Subject 2"
        },
        {
          "id": "the_environment",
          "name": "The Environment",
          "category": "Core Subject 3"
        },
        {
          "id": "fair_operating_practices",
          "name": "Fair Operating Practices",
          "category": "Core Subject 4"
        },
        {
          "id": "consumer_issues",
          "name": "Consumer Issues",
          "category": "Core Subject 5"
        },
        {
          "id": "community_involvement",
          "name": "Community Involvement and Development",
          "category": "Core Subject 6"
        },
        {
          "id": "organization_governance",
          "name": "Organization Governance",
          "category": "Core Subject 7"
        }
      ],
      "impactLevels": [
        {
          "code": "E",
          "label": "E - Negligible",
          "rank": 1,
          "descriptions": {
            "human_rights": "Isolated administrative inquiry; zero rights infringement",
            "labour_practices": "Minor internal HR/scheduling clarification; fully compliant",
            "the_environment": "Negligible resource use variance within permit thresholds",
            "fair_operating_practices": "Minor procurement documentation discrepancy; no bias",
            "consumer_issues": "Isolated customer inquiry resolved at first contact",
            "community_involvement": "Routine stakeholder question; strong local alignment",
            "organization_governance": "Internal process note; full policy and audit conformance"
          }
        },
        {
          "code": "D",
          "label": "D - Minor",
          "rank": 2,
          "descriptions": {
            "human_rights": "Localized grievance requiring due-diligence review",
            "labour_practices": "Minor workplace condition or contractor standards gap",
            "the_environment": "Contained operational spill or minor exceedance, self-remediated",
            "fair_operating_practices": "Supplier code-of-conduct minor non-conformance",
            "consumer_issues": "Localized product/service disclosure correction required",
            "community_involvement": "Local noise/odour complaint addressed via community liaison",
            "organization_governance": "Minor internal control deficiency remediated in-quarter"
          }
        },
        {
          "code": "C",
          "label": "C - Moderate",
          "rank": 3,
          "descriptions": {
            "human_rights": "Confirmed supplier or site rights gap requiring remediation plan",
            "labour_practices": "Recurring OHS or collective-bargaining compliance dispute",
            "the_environment": "Reportable environmental release with short-term ecosystem impact",
            "fair_operating_practices": "Conflict-of-interest or anti-competitive allegation under review",
            "consumer_issues": "Privacy breach or safety advisory affecting regional customers",
            "community_involvement": "Sustained local opposition delaying site permitting",
            "organization_governance": "Material audit finding requiring board committee oversight"
          }
        },
        {
          "code": "B",
          "label": "B - Major",
          "rank": 4,
          "descriptions": {
            "human_rights": "Systemic rights violation in direct operations or tier-1 supply chain",
            "labour_practices": "Severe workplace injury, forced overtime, or regulatory work stoppage",
            "the_environment": "Major uncontained release causing off-site remediation & fines",
            "fair_operating_practices": "Regulatory investigation for bribery, corruption, or cartel conduct",
            "consumer_issues": "Widespread consumer harm, product recall, or PIPEDA enforcement",
            "community_involvement": "Loss of social license to operate; formal Indigenous/public dispute",
            "organization_governance": "Governance breakdown triggering executive turnover or restatement"
          }
        },
        {
          "code": "A",
          "label": "A - Critical / Severe",
          "rank": 5,
          "descriptions": {
            "human_rights": "Gross human rights abuse, fatality, or international sanctions",
            "labour_practices": "Workplace fatality or systemic unlawful labour practices",
            "the_environment": "Catastrophic irreversible ecological damage and license revocation",
            "fair_operating_practices": "Criminal conviction for corruption, fraud, or market manipulation",
            "consumer_issues": "Severe consumer injury/fatality or national class-action liability",
            "community_involvement": "Permanent project cancellation or displacement crisis",
            "organization_governance": "Systemic board/fiduciary failure threatening enterprise viability"
          }
        }
      ],
      "likelihoodLevels": [
        {
          "code": "1",
          "label": "Almost Certain",
          "rank": 5,
          "probability": "Expected to occur across operations annually",
          "frequency": ">1 per year"
        },
        {
          "code": "2",
          "label": "Likely",
          "rank": 4,
          "probability": "Likely to occur within 1-3 years",
          "frequency": "1 per 1-3 years"
        },
        {
          "code": "3",
          "label": "Possible",
          "rank": 3,
          "probability": "Could occur within 3-5 years",
          "frequency": "1 per 3-5 years"
        },
        {
          "code": "4",
          "label": "Unlikely",
          "rank": 2,
          "probability": "Unlikely within 5-10 years",
          "frequency": "1 per 5-10 years"
        },
        {
          "code": "5",
          "label": "Rare",
          "rank": 1,
          "probability": "Exceptional circumstances only",
          "frequency": "<1 per 10 years"
        }
      ],
      "exposureLevels": [
        {
          "code": "(L)",
          "name": "Low",
          "rank": 1,
          "color": "#22c55e",
          "action": "Monitor via standard ESG/CSR reporting cycle."
        },
        {
          "code": "(M)",
          "name": "Moderate",
          "rank": 2,
          "color": "#eab308",
          "action": "Assign subject-matter owner and stakeholder engagement plan."
        },
        {
          "code": "(H)",
          "name": "High",
          "rank": 3,
          "color": "#f97316",
          "action": "Escalate to Sustainability Committee; institute corrective action program."
        },
        {
          "code": "(E)",
          "name": "Extreme",
          "rank": 4,
          "color": "#ef4444",
          "action": "Board-level intervention, immediate operational halt/remediation, and external disclosure."
        }
      ],
      "heatMap": {
        "1": {
          "E": "(M)",
          "D": "(H)",
          "C": "(H)",
          "B": "(E)",
          "A": "(E)"
        },
        "2": {
          "E": "(M)",
          "D": "(M)",
          "C": "(H)",
          "B": "(H)",
          "A": "(E)"
        },
        "3": {
          "E": "(L)",
          "D": "(M)",
          "C": "(M)",
          "B": "(H)",
          "A": "(E)"
        },
        "4": {
          "E": "(L)",
          "D": "(M)",
          "C": "(M)",
          "B": "(M)",
          "A": "(H)"
        },
        "5": {
          "E": "(L)",
          "D": "(L)",
          "C": "(M)",
          "B": "(M)",
          "A": "(H)"
        }
      }
    }
  ],
  "transportSeverityScale": [
    {
      "level": 1,
      "personnel": "no injury",
      "public": "no impact",
      "environment": "contained release, non-reportable",
      "equipment": "no impact"
    },
    {
      "level": 2,
      "personnel": "first aid, no disability or lost time",
      "public": "minor impact",
      "environment": "contained release, reportable",
      "equipment": "minor damage, potential downtime"
    },
    {
      "level": 3,
      "personnel": "lost time, no disability",
      "public": "loss of confidence",
      "environment": "small uncontained release",
      "equipment": "minor damage, downtime"
    },
    {
      "level": 4,
      "personnel": "disability, severe injury",
      "public": "hazard exposure, liability",
      "environment": "moderate uncontained release",
      "equipment": "major damage, major downtime"
    },
    {
      "level": 5,
      "personnel": "fatality",
      "public": "life threatening",
      "environment": "large uncontained release",
      "equipment": "loss of critical equipment, shutdown"
    }
  ],
  "its7Classifications": [
    {
      "id": "1",
      "code": "APPROVAL_VIOLATION",
      "label": "Approval Violation",
      "subtypes": []
    },
    {
      "id": "2",
      "code": "EMERGENCY_RESPONSE",
      "label": "Emergency Response",
      "subtypes": [
        {
          "id": "3",
          "label": "Bomb Threat"
        },
        {
          "id": "4",
          "label": "Crisis Simulation"
        },
        {
          "id": "5",
          "label": "Emergency Services"
        },
        {
          "id": "6",
          "label": "Natural Disasters"
        },
        {
          "id": "7",
          "label": "Power Failure"
        },
        {
          "id": "8",
          "label": "Train Derailment"
        },
        {
          "id": "9",
          "label": "Other"
        }
      ]
    },
    {
      "id": "11",
      "code": "FIRE_EXPLOSION",
      "label": "Fire/Explosion",
      "subtypes": []
    },
    {
      "id": "13",
      "code": "GROUND_DISTURBANCE",
      "label": "Ground Disturbance",
      "subtypes": []
    },
    {
      "id": "14",
      "code": "INJURY_ILLNESS",
      "label": "Injury/Illness",
      "subtypes": [
        {
          "id": "15",
          "label": "First Aid"
        },
        {
          "id": "16",
          "label": "Medical Aid"
        },
        {
          "id": "17",
          "label": "Restricted Duty"
        },
        {
          "id": "18",
          "label": "Aggravation Injury"
        },
        {
          "id": "19",
          "label": "Fatality"
        },
        {
          "id": "21",
          "label": "Lost Time"
        }
      ]
    },
    {
      "id": "22",
      "code": "MATERIAL_LOSS",
      "label": "Material Loss",
      "subtypes": []
    },
    {
      "id": "23",
      "code": "MECHANICAL_FAILURE",
      "label": "Mechanical Failure",
      "subtypes": [
        {
          "id": "24",
          "label": "Electrical"
        },
        {
          "id": "25",
          "label": "Elevator/Escalator"
        },
        {
          "id": "26",
          "label": "Mechanical"
        },
        {
          "id": "27",
          "label": "Pressure Vessel"
        },
        {
          "id": "28",
          "label": "Other"
        }
      ]
    },
    {
      "id": "29",
      "code": "MOTOR_VEHICLE",
      "label": "Motor Vehicle",
      "subtypes": []
    },
    {
      "id": "31",
      "code": "NEAR_MISS",
      "label": "Near Miss",
      "subtypes": []
    },
    {
      "id": "32",
      "code": "PRODUCTION_LOSS",
      "label": "Production Loss",
      "subtypes": []
    },
    {
      "id": "33",
      "code": "PROPERTY_DAMAGE",
      "label": "Property Damage",
      "subtypes": []
    },
    {
      "id": "34",
      "code": "PUBLIC_COMPLAINT",
      "label": "Public Complaint",
      "subtypes": [
        {
          "id": "35",
          "label": "Dust"
        },
        {
          "id": "36",
          "label": "Electrical"
        },
        {
          "id": "37",
          "label": "Noise"
        },
        {
          "id": "38",
          "label": "Odour"
        },
        {
          "id": "39",
          "label": "Water"
        },
        {
          "id": "41",
          "label": "Weeds"
        },
        {
          "id": "42",
          "label": "Other"
        }
      ]
    },
    {
      "id": "43",
      "code": "REGULATORY_VIOLATION",
      "label": "Regulatory Violation",
      "subtypes": []
    },
    {
      "id": "44",
      "code": "SECURITY",
      "label": "Security",
      "subtypes": [
        {
          "id": "45",
          "label": "Alarms"
        },
        {
          "id": "46",
          "label": "Break and Enter"
        },
        {
          "id": "47",
          "label": "Civil Unrest"
        },
        {
          "id": "48",
          "label": "Drug and Alcohol"
        },
        {
          "id": "49",
          "label": "Executive Protection"
        },
        {
          "id": "51",
          "label": "Fraud"
        },
        {
          "id": "52",
          "label": "Infractions"
        },
        {
          "id": "53",
          "label": "Kidnapping"
        },
        {
          "id": "54",
          "label": "Petty Crime"
        },
        {
          "id": "55",
          "label": "Policy Violation"
        },
        {
          "id": "56",
          "label": "Property"
        },
        {
          "id": "57",
          "label": "Robbery"
        },
        {
          "id": "58",
          "label": "Services"
        },
        {
          "id": "59",
          "label": "Site/Facility"
        },
        {
          "id": "61",
          "label": "Suspicious Person/Activity/Package"
        },
        {
          "id": "62",
          "label": "Terrorism"
        },
        {
          "id": "63",
          "label": "Theft"
        },
        {
          "id": "64",
          "label": "Threats"
        },
        {
          "id": "65",
          "label": "Vandalism"
        },
        {
          "id": "66",
          "label": "Weapons Related"
        },
        {
          "id": "67",
          "label": "Workplace Security Hazards"
        },
        {
          "id": "68",
          "label": "Workplace Violence"
        },
        {
          "id": "69",
          "label": "Other"
        }
      ]
    },
    {
      "id": "70",
      "code": "SPILLS_ENVIRONMENTAL",
      "label": "Spills/Environmental",
      "subtypes": [
        {
          "id": "60",
          "label": "Release"
        },
        {
          "id": "50",
          "label": "Spill"
        },
        {
          "id": "40",
          "label": "Other"
        }
      ]
    }
  ],
  "rootCauseTaxonomy": [
    {
      "typeId": 1,
      "type": "Direct",
      "hasSubtype": true,
      "subtypes": [
        {
          "id": "SUBSTANDARD_ACTS",
          "label": "Substandard Acts",
          "causes": [
            "Operating equipment without authority",
            "Failure to warn or secure",
            "Operating at improper speed",
            "Making safety devices inoperable",
            "Using defective equipment or tools",
            "Failure to use PPE properly",
            "Improper lockout/tagout or isolation",
            "Failure to follow safe work procedure"
          ]
        },
        {
          "id": "SUBSTANDARD_CONDITIONS",
          "label": "Substandard Conditions",
          "causes": [
            "Inadequate guards or barriers",
            "Defective tools, equipment, or piping",
            "Congestion or restricted workspace",
            "Inadequate warning or gas-detection system",
            "Fire, explosion, or H2S exposure hazard",
            "Poor housekeeping or slip/trip hazard",
            "Hazardous atmospheric or environmental condition",
            "Inadequate illumination or ventilation"
          ]
        }
      ]
    },
    {
      "typeId": 2,
      "type": "Indirect",
      "hasSubtype": true,
      "subtypes": [
        {
          "id": "PERSONAL_FACTORS",
          "label": "Personal Factors",
          "causes": [
            "Inadequate physical/physiological capability",
            "Fatigue or shift-schedule stress",
            "Lack of task-specific knowledge or competency",
            "Lack of skill or recency",
            "Improper hazard perception or risk tolerance",
            "Communication breakdown between crew members"
          ]
        },
        {
          "id": "JOB_FACTORS",
          "label": "Job / Work Factors",
          "causes": [
            "Inadequate leadership or field supervision",
            "Inadequate engineering or design change review",
            "Inadequate purchasing or contractor vetting",
            "Inadequate preventive maintenance / inspection",
            "Inadequate tools, equipment, or materials",
            "Inadequate work standards or JSA",
            "Excessive wear and tear / corrosion"
          ]
        }
      ]
    },
    {
      "typeId": 3,
      "type": "Systemic",
      "hasSubtype": false,
      "subtypes": [],
      "causes": [
        "Management of Change (MOC) deficiency",
        "HSE Management System / IMS standard gap",
        "Contractor Safety Management deficiency",
        "Training & Competency Assurance system gap",
        "Preventive Integrity / Asset Management gap",
        "Emergency Preparedness & Response planning gap",
        "Audit, inspection, or corrective-action closure gap",
        "Regulatory compliance tracking deficiency"
      ]
    }
  ],
  "albertaOHS": {
    "source": "OHSReportables.rtf (WRSSI / Alberta OHS Guidelines)",
    "summary": "A recordable incident requires an internal company record (used for internal HSE tracking and voluntary statistical reporting). A reportable incident MUST be reported externally to mandated provincial/local agencies. In Canada, OHS reporting occurs provincially (federal statistics are compiled from provincial WCB data).",
    "agencies": [
      {
        "id": "AB_WCB",
        "name": "Alberta Workers' Compensation Board (WCB)",
        "scope": "Work-related injuries/illnesses resulting in Medical Aid, Restricted Duty, Lost Time, or Fatality (72-hour employer reporting obligation)."
      },
      {
        "id": "AB_OHS",
        "name": "Alberta OHS (Human Services / Jobs, Economy & Trade)",
        "scope": "Fatalities, hospital admissions (>2 days or serious injury), unplanned explosions/fires, crane/derrick/hoist/pressure vessel failures, mine/excavation collapses, and potentially serious incidents under the Alberta OHS Act & Regulation."
      },
      {
        "id": "LOCAL_POLICE",
        "name": "Local Police Enforcement (RCMP / Municipal Police)",
        "scope": "Fatalities, criminal acts (robbery, theft, vandalism, threats, weapons, kidnapping, bomb threats, terrorism, workplace violence), and reportable motor vehicle collisions."
      },
      {
        "id": "AB_AER",
        "name": "Alberta Energy Regulator (AER) / Alberta Environment",
        "scope": "Uncontained spills, sour gas (H2S) releases, pipeline line-strikes/ground disturbance contacts, and license/regulatory limit exceedances."
      }
    ]
  },
  "actionItemPriorities": [
    {
      "id": 1,
      "label": "High",
      "slaDays": 7
    },
    {
      "id": 2,
      "label": "Medium",
      "slaDays": 30
    },
    {
      "id": 3,
      "label": "Low",
      "slaDays": 90
    }
  ],
  "sampleAssessments": [
    {
      "id": "ASM-2025-001",
      "matrixUid": "wrssi-boiler-feed-water-quality",
      "matrixName": "Boiler Feed-Water Quality Risk Assessment",
      "name": "Monthly Steam Plant Intake Check \u2014 Spring Runoff",
      "assessor": "bwieser",
      "notes": "Spring snowmelt raised local stream turbidity to 420 ppm and alkalinity to 500 ppm; feed water license usage at 50% capacity. Softening and clarification rates increased.",
      "responseStrategy": "MITIGATE",
      "mitigation": "Increased clarifier coagulant dosing and switched secondary boiler to treated reserve well until turbidity drops below 200 ppm.",
      "likelihoodCode": "2",
      "criteriaSelections": {
        "feed_water_license": "C",
        "well_tank_level": "D",
        "recycled": "D",
        "turbidity_tds": "C",
        "ph": "D",
        "alkalinity": "C",
        "oxygen_aeration": "E",
        "hardness": "C"
      },
      "overallImpactCode": "C",
      "overallExposureCode": "(H)",
      "status": "open",
      "createdAt": "2025-04-14T15:30:00Z",
      "closedAt": null
    },
    {
      "id": "ASM-2025-002",
      "matrixUid": "wrssi-general-aviation-5x5",
      "matrixName": "General Aviation Risk Matrix",
      "name": "Charter Field Crew Strip \u2014 Crosswind Operations",
      "assessor": "hse_lead",
      "notes": "Unpaved northern lease airstrip experiencing recurring seasonal crosswinds above 20 kt.",
      "responseStrategy": "MITIGATE",
      "mitigation": "Updated dispatch wind-limit SOP and installed dual windsocks with remote anemometer telemetry.",
      "likelihoodCode": "4",
      "criteriaSelections": {
        "personnel": "3",
        "public": "1",
        "environment": "2",
        "equipment": "3"
      },
      "overallImpactCode": "3",
      "overallExposureCode": "(H)",
      "status": "closed",
      "createdAt": "2025-03-20T09:15:00Z",
      "closedAt": "2025-04-02T16:40:00Z"
    }
  ],
  "sampleIncidents": [
    {
      "id": "202500001",
      "occurredAt": "2025-04-10T14:25",
      "title": "Produced Water Transfer Line Flange Weep \u2014 Pad 04-12",
      "description": "Routine operator round identified a weeping 3-inch flange gasket on the produced water transfer header inside secondary containment. Approximately 0.4 m3 recovered via vacuum truck; zero off-lease migration.",
      "locationType": "LSD",
      "locationRaw": "100/04-12-052-24W4/00",
      "locationFormatted": "100/04-12-052-24W4/00",
      "reportingPerson": {
        "type": "Employee",
        "name": "J. Kowalski",
        "company": "WRSSI Operations"
      },
      "affectedPerson": {
        "type": "Employee",
        "name": "None",
        "company": "WRSSI Operations"
      },
      "supervisor": "C. Henderson",
      "coordinator": "B. Wieser",
      "classifications": [
        "70",
        "23"
      ],
      "subtypes": [
        "50",
        "26"
      ],
      "details": {
        "spilledVolumeM3": 0.4,
        "recoveredVolumeM3": 0.4,
        "uncontained": false,
        "sourGas": false,
        "daysLost": 0
      },
      "rootCauses": [
        {
          "typeId": 1,
          "type": "Direct",
          "subtype": "Substandard Conditions",
          "cause": "Defective tools, equipment, or piping"
        },
        {
          "typeId": 2,
          "type": "Indirect",
          "subtype": "Job / Work Factors",
          "cause": "Inadequate preventive maintenance / inspection"
        },
        {
          "typeId": 3,
          "type": "Systemic",
          "subtype": null,
          "cause": "Preventive Integrity / Asset Management gap"
        }
      ],
      "actionItems": [
        {
          "id": "AI-101",
          "description": "Replace spiral-wound gasket and torque-verify all header flanges on Pad 04-12",
          "responsible": "M. Tremblay",
          "priorityId": 1,
          "targetDate": "2025-04-17",
          "completionDate": "2025-04-15"
        },
        {
          "id": "AI-102",
          "description": "Add thermal-cycling flange inspection to quarterly PM checklist for steam/water headers",
          "responsible": "B. Wieser",
          "priorityId": 2,
          "targetDate": "2025-05-10",
          "completionDate": ""
        }
      ],
      "status": "open",
      "createdAt": "2025-04-10T15:00:00Z",
      "closedAt": null
    }
  ]
};
