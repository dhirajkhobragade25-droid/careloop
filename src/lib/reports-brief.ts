import type {
  Patient,
  Medicine,
  LabTest,
  MedicalReport,
  ReportsBriefData,
  FlaggedLabPanelGroup,
  FlaggedLabPanelItem,
  ImagingProcedurePathologyBriefItem,
  RepeatedTestItem,
  PrescriptionCheckItem,
  TimelineReportItem,
} from "@/types/careloop";

/**
 * Standard date formatter for Indian medical briefs: e.g. "5 Nov" or "3 Sep"
 */
export function formatBriefDate(dateStr: string): string {
  if (!dateStr) return "";
  try {
    const d = new Date(dateStr.length === 10 ? `${dateStr}T00:00:00Z` : dateStr);
    if (isNaN(d.getTime())) return dateStr;
    const day = d.getUTCDate();
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const month = months[d.getUTCMonth()];
    return `${day} ${month}`;
  } catch {
    return dateStr;
  }
}

/**
 * Generates the Doctor's 1-Page "Reports Brief" strictly adhering to:
 * 1. AT A GLANCE (3 to 5 lines of facts with numbers and dates since last visit. Never a diagnosis)
 * 2. FLAGGED LAB VALUES (only abnormal values, grouped by panel, with normal range, previous value and trend)
 * 3. IMAGING, PROCEDURES AND PATHOLOGY (one entry each with report name, date and full quoted impression or final diagnosis)
 * 4. REPEATED TESTS (tests done more than once in short time, with dates/values and change; exact duplicates hidden with count)
 * 5. PRESCRIPTION CHECK (any medicine or dose different from current list flagged for doctor to confirm; never change on own)
 * 6. TIMELINE (all reports by date, each opening original on tap)
 * Top disclaimer: "Extracted by AI. Please check against the original report."
 */
export function generateReportsBrief(params: {
  patient: Patient;
  reports: MedicalReport[];
  tests: LabTest[];
  medicines: Medicine[];
}): ReportsBriefData {
  const { patient, reports, tests, medicines } = params;

  // Filter out exact duplicate uploads and calculate hiddenDuplicatesCount
  const { uniqueReports, duplicateCount } = detectAndDeduplicateReports(reports);

  // 1. AT A GLANCE
  const atAGlance = buildAtAGlance(patient, uniqueReports, tests, medicines);

  // 2. FLAGGED LAB VALUES
  const flaggedLabPanels = buildFlaggedLabPanels(uniqueReports, tests);

  // 3. IMAGING, PROCEDURES AND PATHOLOGY
  const imagingProceduresPathology = buildImagingProceduresPathology(uniqueReports);

  // 4. REPEATED TESTS
  const repeatedTests = buildRepeatedTests(uniqueReports, tests);

  // 5. PRESCRIPTION CHECK
  const prescriptionCheck = buildPrescriptionCheck(uniqueReports, medicines);

  // 6. TIMELINE
  const timeline = buildTimeline(uniqueReports);

  return {
    patientId: patient.id,
    generatedDate: new Date().toISOString().split("T")[0],
    lastVisitDate: patient.lastVisitDate,
    atAGlance,
    flaggedLabPanels,
    imagingProceduresPathology,
    repeatedTests,
    hiddenDuplicatesCount: duplicateCount,
    prescriptionCheck,
    timeline,
  };
}

/**
 * Detects exact duplicate uploads (same title/type, same date, same parameter values).
 */
function detectAndDeduplicateReports(reports: MedicalReport[]): {
  uniqueReports: MedicalReport[];
  duplicateCount: number;
} {
  const seenSignatures = new Set<string>();
  const uniqueReports: MedicalReport[] = [];
  let duplicateCount = 0;

  // Sort by date descending
  const sorted = [...reports].sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  for (const r of sorted) {
    // Generate signature based on content
    let signature = `${r.type}|${r.title}|${r.date}`;
    if (r.labParameters && r.labParameters.length > 0) {
      signature += `|${r.labParameters.map((p) => `${p.parameter}:${p.value}`).join(";")}`;
    } else if (r.imaging) {
      signature += `|${r.imaging.impression}`;
    } else if (r.procedure) {
      signature += `|${r.procedure.impression}`;
    } else if (r.pathology) {
      signature += `|${r.pathology.finalDiagnosis}`;
    } else if (r.prescription) {
      signature += `|${r.prescription.medicines.map((m) => `${m.name}:${m.dose}`).join(";")}`;
    }

    if (seenSignatures.has(signature)) {
      duplicateCount++;
    } else {
      seenSignatures.add(signature);
      uniqueReports.push(r);
    }
  }

  return { uniqueReports, duplicateCount };
}

/**
 * Section 1: AT A GLANCE
 * 3 to 5 lines of facts with numbers and dates covering everything new since the last visit.
 * Strict Clinical Safety Rule: NEVER a diagnosis.
 */
function buildAtAGlance(
  patient: Patient,
  reports: MedicalReport[],
  tests: LabTest[],
  medicines: Medicine[]
): string[] {
  const lines: string[] = [];
  const cutoff = patient.lastVisitDate || getDaysAgoISO(30);

  // New reports since last visit
  const newReports = reports.filter((r) => (r.date || "") >= cutoff);
  const reportCount = newReports.length;

  if (reportCount > 0) {
    const types = Array.from(new Set(newReports.map((r) => r.title || r.type))).join(", ");
    lines.push(
      `${reportCount} new report${reportCount > 1 ? "s" : ""} recorded since last visit (${formatBriefDate(cutoff)}): ${types}.`
    );
  } else {
    lines.push(`No new external reports uploaded since last visit on ${formatBriefDate(cutoff)}.`);
  }

  // Look for any abnormal lab parameters in recent reports or tests
  const recentAbnormals: Array<{ name: string; val: string; unit: string; date: string; ref: string }> = [];
  for (const r of newReports) {
    if (r.labParameters) {
      for (const p of r.labParameters) {
        if (p.isAbnormal) {
          recentAbnormals.push({
            name: p.parameter,
            val: p.value,
            unit: p.unit || "",
            date: p.date,
            ref: p.normalRange,
          });
        }
      }
    }
  }

  if (recentAbnormals.length > 0) {
    const firstTwo = recentAbnormals.slice(0, 2);
    const summaryStr = firstTwo
      .map((a) => `${a.name} ${a.val} ${a.unit} (reference: ${a.ref}) on ${formatBriefDate(a.date)}`)
      .join("; ");
    lines.push(`Lab results outside reference range: ${summaryStr}.`);
  } else {
    lines.push(`Recent laboratory parameters are all within normal reference ranges.`);
  }

  // Look for imaging / procedure / pathology impressions
  const recentImaging = newReports.find((r) => r.imaging || r.procedure || r.pathology);
  if (recentImaging) {
    if (recentImaging.imaging) {
      lines.push(
        `${recentImaging.imaging.modality} ${recentImaging.imaging.bodyPart} on ${formatBriefDate(recentImaging.date)} noted: "${recentImaging.imaging.impression.slice(0, 100)}${recentImaging.imaging.impression.length > 100 ? "..." : ""}".`
      );
    } else if (recentImaging.procedure) {
      lines.push(
        `${recentImaging.procedure.procedureName} on ${formatBriefDate(recentImaging.date)} noted: "${recentImaging.procedure.impression.slice(0, 100)}${recentImaging.procedure.impression.length > 100 ? "..." : ""}".`
      );
    } else if (recentImaging.pathology) {
      lines.push(
        `${recentImaging.pathology.testType} on ${formatBriefDate(recentImaging.date)} noted: "${recentImaging.pathology.finalDiagnosis.slice(0, 100)}${recentImaging.pathology.finalDiagnosis.length > 100 ? "..." : ""}".`
      );
    }
  }

  // Check for any prescription uploaded
  const recentRx = newReports.find((r) => r.type === "PRESCRIPTIONS" && r.prescription);
  if (recentRx && recentRx.prescription) {
    lines.push(
      `Prescription uploaded on ${formatBriefDate(recentRx.date)} containing ${recentRx.prescription.medicines.length} medicines.`
    );
  }

  // Ensure 3 to 5 lines maximum
  if (lines.length < 3) {
    lines.push(`Current active prescription covers ${medicines.length} medications as prescribed.`);
  }
  if (lines.length < 3) {
    lines.push(`Target monitoring bands: BP < ${patient.targets.bp_systolic || 130}/${patient.targets.bp_diastolic || 80} mmHg.`);
  }

  return lines.slice(0, 5);
}

/**
 * Section 2: FLAGGED LAB VALUES
 * Only abnormal values, grouped by panel, with normal range, previous value and trend (up, down, same).
 * Normal panels show one line: "LFT: all within range."
 */
function buildFlaggedLabPanels(
  reports: MedicalReport[],
  historicalTests: LabTest[]
): FlaggedLabPanelGroup[] {
  // Map of all historical tests for trend lookups: paramName -> array sorted by date asc
  const historyMap = new Map<string, Array<{ date: string; value: string; numVal: number }>>();

  // Populate from historical tests
  for (const t of historicalTests) {
    const key = normalizeParamName(t.name);
    const num = parseFloat(t.value);
    const list = historyMap.get(key) || [];
    list.push({ date: t.date, value: t.value, numVal: isNaN(num) ? 0 : num });
    historyMap.set(key, list);
  }

  // Also collect parameters from reports
  const panelMap = new Map<string, { total: number; abnormals: FlaggedLabPanelItem[] }>();

  // Track standard panels
  const standardPanels = ["CBC", "LFT", "KFT", "Lipid Profile", "HbA1c", "ANA", "Iron Profile"];

  for (const r of reports) {
    if (r.labParameters && r.labParameters.length > 0) {
      for (const p of r.labParameters) {
        const panel = p.panelName || "General Lab";
        const entry = panelMap.get(panel) || { total: 0, abnormals: [] };
        entry.total += 1;

        const normKey = normalizeParamName(p.parameter);
        const prevList = (historyMap.get(normKey) || [])
          .filter((h) => h.date < p.date)
          .sort((a, b) => b.date.localeCompare(a.date));

        const prev = prevList[0];

        let trend: "up" | "down" | "same" | undefined;
        const curNum = parseFloat(p.value);
        if (prev && !isNaN(curNum) && !isNaN(prev.numVal)) {
          if (curNum > prev.numVal * 1.05) trend = "up";
          else if (curNum < prev.numVal * 0.95) trend = "down";
          else trend = "same";
        }

        if (p.isAbnormal) {
          const direction: "low" | "high" | "abnormal" =
            p.status === "low" ? "low" : p.status === "high" ? "high" : "abnormal";

          entry.abnormals.push({
            parameter: p.parameter,
            value: p.value,
            unit: p.unit || "",
            normalRange: p.normalRange || "",
            direction,
            previousValue: prev?.value,
            previousDate: prev ? formatBriefDate(prev.date) : undefined,
            trend,
          });
        }

        panelMap.set(panel, entry);

        // Add to history map for subsequent lookups
        const allHist = historyMap.get(normKey) || [];
        allHist.push({ date: p.date, value: p.value, numVal: isNaN(curNum) ? 0 : curNum });
        historyMap.set(normKey, allHist);
      }
    }
  }

  const result: FlaggedLabPanelGroup[] = [];

  for (const [panelName, data] of panelMap.entries()) {
    const isNormal = data.abnormals.length === 0;

    let lineText = "";
    if (isNormal) {
      lineText = `${panelName}: all within range.`;
    } else {
      const abnormalDetails = data.abnormals
        .map((a) => {
          if (a.previousValue && a.previousDate) {
            return `${a.parameter} ${a.value} ${a.unit} (${a.direction}, was ${a.previousValue} on ${a.previousDate})`;
          }
          return `${a.parameter} ${a.value} ${a.unit} (${a.direction})`;
        })
        .join(", ");

      lineText = `${panelName}: ${data.abnormals.length} of ${data.total} abnormal. ${abnormalDetails}.`;
    }

    result.push({
      panelName,
      totalParameters: data.total,
      abnormalCount: data.abnormals.length,
      abnormalItems: data.abnormals,
      allWithinRange: isNormal,
      lineText,
    });
  }

  // Sort: panels with abnormalities first
  result.sort((a, b) => b.abnormalCount - a.abnormalCount);

  return result;
}

/**
 * Section 3: IMAGING, PROCEDURES AND PATHOLOGY
 * One entry each with the report name, date and the full quoted impression or final diagnosis.
 */
function buildImagingProceduresPathology(
  reports: MedicalReport[]
): ImagingProcedurePathologyBriefItem[] {
  const items: ImagingProcedurePathologyBriefItem[] = [];

  for (const r of reports) {
    if (r.imaging) {
      items.push({
        id: r.id,
        reportName: `${r.imaging.modality} ${r.imaging.bodyPart}`,
        date: r.date,
        bodyPartOrSpecimen: r.imaging.bodyPart,
        quotedImpressionOrDiagnosis: r.imaging.impression,
        type: "IMAGING",
      });
    } else if (r.procedure) {
      items.push({
        id: r.id,
        reportName: r.procedure.procedureName,
        date: r.date,
        quotedImpressionOrDiagnosis: r.procedure.impression,
        type: "PROCEDURES",
      });
    } else if (r.pathology) {
      items.push({
        id: r.id,
        reportName: `${r.pathology.testType} (${r.pathology.specimen})`,
        date: r.date,
        bodyPartOrSpecimen: r.pathology.specimen,
        quotedImpressionOrDiagnosis: r.pathology.finalDiagnosis,
        type: "PATHOLOGY",
      });
    }
  }

  // Sort by date descending
  items.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  return items;
}

/**
 * Section 4: REPEATED TESTS
 * Tests done more than once in a short time, with each date and value and whether the result changed.
 * Example: "HbA1c on 2 Oct and 28 Oct: 7.9 and 7.8, no real change."
 */
function buildRepeatedTests(
  reports: MedicalReport[],
  tests: LabTest[]
): RepeatedTestItem[] {
  // Group tests by normalized name
  const occurrences = new Map<string, Array<{ date: string; value: string; unit?: string }>>();

  // From lab tests
  for (const t of tests) {
    const key = normalizeParamName(t.name);
    const list = occurrences.get(key) || [];
    if (!list.some((item) => item.date === t.date)) {
      list.push({ date: t.date, value: t.value, unit: t.unit });
    }
    occurrences.set(key, list);
  }

  // From uploaded reports
  for (const r of reports) {
    if (r.labParameters) {
      for (const p of r.labParameters) {
        const key = normalizeParamName(p.parameter);
        const list = occurrences.get(key) || [];
        if (!list.some((item) => item.date === p.date)) {
          list.push({ date: p.date, value: p.value, unit: p.unit });
        }
        occurrences.set(key, list);
      }
    }
  }

  const repeated: RepeatedTestItem[] = [];

  for (const [testName, runs] of occurrences.entries()) {
    // Only tests done more than once
    if (runs.length >= 2) {
      runs.sort((a, b) => a.date.localeCompare(b.date));

      // Take latest 2 runs for comparison
      const r1 = runs[runs.length - 2];
      const r2 = runs[runs.length - 1];

      const n1 = parseFloat(r1.value);
      const n2 = parseFloat(r2.value);

      let changeDesc = "no real change";
      if (!isNaN(n1) && !isNaN(n2)) {
        const diff = Math.abs(n2 - n1);
        if (diff > 0.3) {
          changeDesc = n2 > n1 ? `increased from ${n1} to ${n2}` : `decreased from ${n1} to ${n2}`;
        }
      }

      const comparisonText = `${testName} on ${formatBriefDate(r1.date)} and ${formatBriefDate(r2.date)}: ${r1.value} and ${r2.value}, ${changeDesc}.`;

      repeated.push({
        testName,
        runs,
        comparisonText,
      });
    }
  }

  return repeated;
}

/**
 * Section 5: PRESCRIPTION CHECK
 * Any medicine or dose different from the current list is flagged for the doctor to confirm.
 * Strict Rule: Never change the medicine list on your own.
 */
function buildPrescriptionCheck(
  reports: MedicalReport[],
  currentMedicines: Medicine[]
): PrescriptionCheckItem[] {
  const flags: PrescriptionCheckItem[] = [];

  // Find recent prescription uploads
  const rxReports = reports.filter((r) => r.type === "PRESCRIPTIONS" && r.prescription);

  for (const rx of rxReports) {
    if (!rx.prescription?.medicines) continue;

    for (const med of rx.prescription.medicines) {
      // Find matching medicine in current medicines list
      const curr = currentMedicines.find(
        (c) =>
          c.name.toLowerCase().includes(med.name.toLowerCase()) ||
          med.name.toLowerCase().includes(c.name.toLowerCase())
      );

      if (!curr) {
        // New medicine uploaded not on current list
        flags.push({
          medicineName: med.name,
          reportedDose: med.dose,
          reportedTiming: med.timing,
          status: "new_medicine",
          explanation: `New medicine '${med.name} ${med.dose}' noted in upload on ${formatBriefDate(rx.date)}, but not on current clinic list.`,
          currentPrescription: "Not currently prescribed",
        });
      } else {
        // Medicine exists, compare doses
        const doseCleanMed = cleanDose(med.dose);
        const doseCleanCurr = cleanDose(curr.dose);

        if (doseCleanMed && doseCleanCurr && doseCleanMed !== doseCleanCurr) {
          flags.push({
            medicineName: curr.name,
            reportedDose: med.dose,
            reportedTiming: med.timing || med.frequency,
            status: "different_dose",
            explanation: `Dose discrepancy: Uploaded prescription states '${med.dose}', whereas clinic record prescribes '${curr.dose}'.`,
            currentPrescription: `${curr.name} ${curr.dose} (${curr.frequency})`,
          });
        }
      }
    }
  }

  return flags;
}

/**
 * Section 6: TIMELINE
 * All reports by date, each opening the original on a tap.
 */
function buildTimeline(reports: MedicalReport[]): TimelineReportItem[] {
  const items: TimelineReportItem[] = [];

  for (const r of reports) {
    let summary = "";
    if (r.labParameters && r.labParameters.length > 0) {
      summary = `${r.labParameters.length} parameters extracted (${r.labParameters.filter((p) => p.isAbnormal).length} abnormal)`;
    } else if (r.imaging) {
      summary = `Impression: "${r.imaging.impression.slice(0, 90)}..."`;
    } else if (r.procedure) {
      summary = `Impression: "${r.procedure.impression.slice(0, 90)}..."`;
    } else if (r.pathology) {
      summary = `Diagnosis: "${r.pathology.finalDiagnosis.slice(0, 90)}..."`;
    } else if (r.prescription) {
      summary = `${r.prescription.medicines.length} medicines listed`;
    }

    items.push({
      id: r.id,
      title: r.title,
      date: r.date,
      type: r.type,
      fileName: r.fileName,
      fileDataUrl: r.fileDataUrl,
      fileType: r.fileType,
      summary,
    });
  }

  items.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  return items;
}

// Helpers
function normalizeParamName(name: string): string {
  let clean = name
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\(.*?\)/g, "")
    .replace(/serum\s+/i, "")
    .trim();

  if (clean === "hb" || clean === "hgb" || clean.startsWith("hemoglobin")) clean = "hemoglobin";
  if (clean.includes("potassium") || clean === "k+") clean = "potassium";
  if (clean.includes("creatinine")) clean = "creatinine";
  if (clean.includes("hba1c") || clean.includes("glycated")) clean = "hba1c";
  return clean;
}

function cleanDose(dose: string): string {
  return dose.toLowerCase().replace(/\s+/g, "").trim();
}

function getDaysAgoISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().split("T")[0];
}
